/**
 * Generate short Watch demo logs for Wave-1 champions (scripted Q/W/R).
 * Writes apps/watch/public/samples/wave1/*.jsonl plus a cast index.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import type { MatchConfig, UnitId } from "../sim/types.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "apps/watch/public/samples/wave1");

type Slot = "top" | "jungle" | "mid" | "adc" | "support";

const CHAMPS: Array<{
  id: string;
  slot: Slot;
  foe: string;
  special?: "ivo-faces" | "hobb-decoy" | "wenna-root" | "status-stack";
}> = [
  { id: "vashti", slot: "top", foe: "rhedan" },
  { id: "ivo", slot: "top", foe: "rhedan", special: "ivo-faces" },
  { id: "mott", slot: "jungle", foe: "tolle" },
  { id: "pell", slot: "adc", foe: "huntress" },
  { id: "hobb", slot: "support", foe: "ysol", special: "hobb-decoy" },
  { id: "wenna", slot: "support", foe: "saelo", special: "wenna-root" },
];

const SLOT_OF: Record<Slot, number> = { top: 0, jungle: 1, mid: 2, adc: 3, support: 4 };

function unitId(team: "blue" | "red", slot: Slot): UnitId {
  return `${team}:${slot}` as UnitId;
}

function baseCfg(seed: number): MatchConfig {
  return {
    ...defaultEvenConfig(seed),
    constants: { MATCH_T: 8.0 },
    ai_enabled: false,
    forced_clock_end: true,
    // Watch needs the pos stream — lineup spawn poses ignore unit_overrides.
    debug_pos: true,
  };
}

function kitCasts(
  champ: string,
  caster: UnitId,
  foe: UnitId,
  ally: UnitId,
  aim: [number, number],
): MatchConfig["scripted_casts"] {
  // Ally-shaped ults (Wenna R) must target an ally; self/aoe can omit foe.
  const rTarget = champ === "wenna" ? ally : champ === "hobb" || champ === "vashti" || champ === "pell" ? undefined : foe;
  const wTarget = champ === "wenna" ? ally : champ === "hobb" || champ === "pell" ? undefined : foe;
  return [
    { tick: 5, source_id: caster, skill: "Q", target_id: foe, aim_x: aim[0], aim_y: aim[1], force_hit: true },
    {
      tick: 25,
      source_id: caster,
      skill: "W",
      ...(wTarget ? { target_id: wTarget } : {}),
      aim_x: aim[0],
      aim_y: aim[1],
      force_hit: true,
    },
    {
      tick: 45,
      source_id: caster,
      skill: "R",
      ...(rTarget ? { target_id: rTarget } : {}),
      aim_x: aim[0],
      aim_y: aim[1],
      force_hit: true,
    },
  ];
}

function place(
  champ: string,
  slot: Slot,
  foeChamp: string,
  team: "blue" | "red",
  seed: number,
): { cfg: MatchConfig; casts: { Q: number; W: number; R: number } } {
  const me = unitId(team, slot);
  const foeTeam = team === "blue" ? "red" : "blue";
  const foe = unitId(foeTeam, slot);
  const allySlot: Slot = slot === "support" ? "adc" : "support";
  const ally = unitId(team, allySlot);
  const mx = team === "blue" ? 10 : 12;
  const fx = team === "blue" ? 13 : 9;
  const y = 8;
  const cfg: MatchConfig = {
    ...baseCfg(seed),
    unit_overrides: {
      [me]: {
        x: mx,
        y,
        level: 7,
        champ,
        spawn_shield_until: 0,
        auto_next_start_t: 999,
        hp: 4000,
      },
      [foe]: {
        x: fx,
        y,
        level: 7,
        champ: foeChamp,
        spawn_shield_until: 0,
        auto_next_start_t: 999,
        hp: 8000,
      },
      [ally]: {
        x: mx + (team === "blue" ? 0.8 : -0.8),
        y,
        level: 7,
        spawn_shield_until: 0,
        auto_next_start_t: 999,
        hp: 4000,
      },
    },
    scripted_casts: kitCasts(champ, me, foe, ally, [fx, y]),
  };
  // Fill remaining slots so lineup is valid — park far away (keep ally near caster).
  for (const s of ["top", "jungle", "mid", "adc", "support"] as Slot[]) {
    if (s === slot) continue;
    for (const t of ["blue", "red"] as const) {
      const id = unitId(t, s);
      if (id === ally || id === foe) continue;
      cfg.unit_overrides![id] = {
        x: t === "blue" ? 2 : 22,
        y: 2 + SLOT_OF[s],
        level: 1,
        spawn_shield_until: 0,
        auto_next_start_t: 999,
      };
    }
  }
  // Lineup picks so champ art resolves.
  const picks = (c: string, s: Slot): string[] => {
    const base = ["brannoch", "sedge", "kerrig", "huntress", "ysol"];
    base[SLOT_OF[s]] = c;
    return base;
  };
  cfg.blue = {
    ...cfg.blue,
    picks: team === "blue" ? picks(champ, slot) : picks(foeChamp, slot),
  };
  cfg.red = {
    ...cfg.red,
    picks: team === "red" ? picks(champ, slot) : picks(foeChamp, slot),
  };

  const r = simulate(cfg);
  const castTicks: { Q: number; W: number; R: number } = { Q: 5, W: 25, R: 45 };
  // Cast order matches scripted Q → W → R.
  const starts = r.events.filter((e) => e.type === "cast_start" && e.unit_id === me);
  if (starts[0]) castTicks.Q = starts[0].tick;
  if (starts[1]) castTicks.W = starts[1].tick;
  if (starts[2]) castTicks.R = starts[2].tick;

  const jsonl = r.events.map((e) => JSON.stringify(e)).join("\n") + "\n";
  const name = `${champ}-${team}`;
  fs.writeFileSync(path.join(outDir, `${name}.jsonl`), jsonl);
  return { cfg, casts: castTicks };
}

function ivoFacesFixture(): { ticks: Record<string, number> } {
  const ivo = unitId("blue", "top");
  const victim = unitId("red", "adc");
  const cfg: MatchConfig = {
    ...baseCfg(20270101),
    blue: { ...baseCfg(20270101).blue, picks: ["ivo", "sedge", "kerrig", "huntress", "ysol"] },
    red: { ...baseCfg(20270101).red, picks: ["rhedan", "tolle", "helvar", "huntress", "saelo"] },
    unit_overrides: {
      [ivo]: { x: 10, y: 8, level: 7, champ: "ivo", spawn_shield_until: 0, auto_next_start_t: 999, hp: 4000 },
      [victim]: { x: 13, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 8000 },
    },
    scripted_casts: [
      { tick: 5, source_id: ivo, skill: "R", target_id: victim, force_hit: true },
    ],
  };
  const r = simulate(cfg);
  fs.writeFileSync(
    path.join(outDir, "ivo-twofaces.jsonl"),
    r.events.map((e) => JSON.stringify(e)).join("\n") + "\n",
  );
  const swap = r.events.find((e) => e.type === "swap" || e.type === "twofaces_start");
  const cast = r.events.find((e) => e.type === "cast_start" && e.unit_id === ivo);
  return { ticks: { R: cast?.tick ?? 5, faces: swap?.tick ?? (cast?.tick ?? 5) + 3 } };
}

function statusStackFixture(): { ticks: Record<string, number> } {
  // Stack on Ivo: Lock → Silence → +N (slow overflow) → Two Faces (never dropped).
  const ivo = unitId("blue", "top");
  const victim = unitId("red", "adc");
  const cfg: MatchConfig = {
    ...baseCfg(20270102),
    blue: { ...baseCfg(20270102).blue, picks: ["ivo", "sedge", "kerrig", "huntress", "ysol"] },
    red: { ...baseCfg(20270102).red, picks: ["rhedan", "tolle", "helvar", "huntress", "saelo"] },
    unit_overrides: {
      [ivo]: { x: 10, y: 8, level: 7, champ: "ivo", spawn_shield_until: 0, auto_next_start_t: 999, hp: 4000 },
      [victim]: { x: 13, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 12000 },
    },
    scripted_casts: [
      { tick: 5, source_id: ivo, skill: "R", target_id: victim, force_hit: true },
    ],
    scripted_cc: [
      { tick: 11, target_id: ivo, kind: "slow", duration: 1.5, source_id: victim },
      { tick: 12, target_id: ivo, kind: "stun", duration: 1.2, source_id: victim },
      { tick: 13, target_id: ivo, kind: "silence", duration: 1.2, source_id: victim },
    ],
  };
  const r = simulate(cfg);
  fs.writeFileSync(
    path.join(outDir, "status-stack.jsonl"),
    r.events.map((e) => JSON.stringify(e)).join("\n") + "\n",
  );
  return { ticks: { stack: 14 } };
}

function hobbDecoyFixture(): { ticks: Record<string, number> } {
  const hobb = unitId("blue", "support");
  const foe = unitId("red", "adc");
  const cfg: MatchConfig = {
    ...baseCfg(20270103),
    blue: { ...baseCfg(20270103).blue, picks: ["brannoch", "sedge", "kerrig", "huntress", "hobb"] },
    red: { ...baseCfg(20270103).red, picks: ["rhedan", "tolle", "helvar", "huntress", "saelo"] },
    unit_overrides: {
      [hobb]: { x: 10, y: 8, level: 7, champ: "hobb", spawn_shield_until: 0, auto_next_start_t: 999, hp: 4000 },
      [foe]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 8000 },
    },
    scripted_casts: [
      { tick: 5, source_id: hobb, skill: "W", aim_x: 14, aim_y: 8, force_hit: true },
      { tick: 25, source_id: hobb, skill: "R", force_hit: true },
    ],
  };
  const r = simulate(cfg);
  fs.writeFileSync(
    path.join(outDir, "hobb-decoy.jsonl"),
    r.events.map((e) => JSON.stringify(e)).join("\n") + "\n",
  );
  const decoy = r.events.find((e) => e.type === "decoy_spawn");
  const starts = r.events.filter((e) => e.type === "cast_start" && e.unit_id === hobb);
  return { ticks: { W: starts[0]?.tick ?? 5, R: starts[1]?.tick ?? 25, decoy: decoy?.tick ?? 5 } };
}

function wennaRootFixture(): { ticks: Record<string, number> } {
  const wenna = unitId("blue", "support");
  const ally = unitId("blue", "adc");
  const foe = unitId("red", "adc");
  const cfg: MatchConfig = {
    ...baseCfg(20270104),
    blue: { ...baseCfg(20270104).blue, picks: ["brannoch", "sedge", "kerrig", "huntress", "wenna"] },
    red: { ...baseCfg(20270104).red, picks: ["rhedan", "tolle", "helvar", "huntress", "saelo"] },
    unit_overrides: {
      [wenna]: { x: 10, y: 8, level: 7, champ: "wenna", spawn_shield_until: 0, auto_next_start_t: 999, hp: 4000 },
      [ally]: { x: 11, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 4000 },
      [foe]: { x: 12, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 8000 },
    },
    scripted_casts: [
      // Bramble Sanctuary is circle_ally — needs an ally target_id.
      { tick: 5, source_id: wenna, skill: "R", target_id: ally, aim_x: 11, aim_y: 8, force_hit: true },
      { tick: 20, source_id: wenna, skill: "Q", target_id: foe, aim_x: 12, aim_y: 8, force_hit: true },
    ],
  };
  const r = simulate(cfg);
  fs.writeFileSync(
    path.join(outDir, "wenna-root.jsonl"),
    r.events.map((e) => JSON.stringify(e)).join("\n") + "\n",
  );
  const castR = r.events.find((e) => e.type === "cast_start" && e.unit_id === wenna);
  const castQ = r.events.find(
    (e) => e.type === "cast_start" && e.unit_id === wenna && e.skill_id === "Thornlash",
  );
  const root = r.events.find(
    (e) => e.type === "status_apply" && e.kind === "root" && e.source_id === wenna,
  );
  return {
    ticks: {
      R: castR?.tick ?? 5,
      Q: castQ?.tick ?? 20,
      root: root?.tick ?? (castQ?.tick ?? 20) + 3,
    },
  };
}

fs.mkdirSync(outDir, { recursive: true });
const index: Record<string, unknown> = {};

for (const c of CHAMPS) {
  for (const team of ["blue", "red"] as const) {
    const { casts } = place(c.id, c.slot, c.foe, team, 20270000 + c.id.charCodeAt(0) + (team === "blue" ? 0 : 100));
    index[`${c.id}-${team}`] = { file: `${c.id}-${team}.jsonl`, casts };
    console.log(c.id, team, casts);
  }
}

index["ivo-twofaces"] = { file: "ivo-twofaces.jsonl", ...ivoFacesFixture() };
index["status-stack"] = { file: "status-stack.jsonl", ...statusStackFixture() };
index["hobb-decoy"] = { file: "hobb-decoy.jsonl", ...hobbDecoyFixture() };
index["wenna-root"] = { file: "wenna-root.jsonl", ...wennaRootFixture() };

fs.writeFileSync(path.join(outDir, "index.json"), JSON.stringify(index, null, 2) + "\n");
console.log("wrote", outDir);
