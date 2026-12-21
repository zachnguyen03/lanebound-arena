import { afterEach, describe, expect, it } from "vitest";
import { canonicalJSON } from "../sim/canonical.js";
import { defaultEvenConfig, simulate } from "../sim/simulate.js";
import { mergeConstants, type Constants } from "../sim/constants.js";
import { collectHits } from "../sim/cast.js";
import { ArenaCombatWorld } from "../sim/combat/arena_world.js";
import { MobaCombatWorld } from "../sim/combat/moba_world.js";
import {
  PILOT_KIT_ABILITIES,
  isPilotKitAbility,
  isPilotShape,
  planPilotShape,
  setArenaPilotWorldEnabled,
  type CombatSkill,
  type PilotShape,
} from "../sim/combat/world.js";
import { KITS } from "../data/champions/kits.js";
import { createInitialState, simulateMoba, type MobaConfig, type MobaState } from "../sim/moba/index.js";
import type { MatchState } from "../sim/types.js";

/** Existing Arena golden digest for defaultEvenConfig(20261122) — must never change. */
const ARENA_GOLDEN_DIGEST = "01c817a03a2a4ef592872c819fa20730713a6c6f70c9ef4fd449de92347c5ff8";

/**
 * Remaining bespoke abilities (not in PILOT_KIT_ABILITIES):
 * - target / ally_target / self / self_dash / streak (30 abilities): the "shape"
 *   selects one unit or moves the caster; there is no area hit set to share, and
 *   each mode's cast script owns target legality, dashes and landing payloads.
 * - tavi Q: field_form swaps the authored cone for a circle_self ring at cast
 *   start; the plan only sees the base ability.
 * - garrow R, tarq R: dash_to_point moves the caster before the AoE resolves.
 * - hobb R: teleport_to_decoy re-collects hits at the decoy before resolving.
 * - quill R: phased hit window returns before the shared resolve.
 * - vashti R: tidal_wave launches a travelling wave entity.
 * - pell R: ricochet_gallery owns its Lock-Key line + bounce fusillade.
 * - ysol Q: the cone also heals allies via a separate ally re-collect; MOBA's
 *   cone pilot branch has no ally list, so routing it would change support.
 */

interface Placement {
  id: string;
  x: number;
  y: number;
  team?: "blue" | "red";
}

interface ShapeScenario {
  placements: Placement[];
  aimX: number;
  aimY: number;
  targetId: string | null;
}

const CASTER_X = 12;
const CASTER_Y = 8;

let arenaBaseline: MatchState | null = null;

function arenaBaseState(): MatchState {
  arenaBaseline ??= simulate(defaultEvenConfig(20261122)).state;
  return JSON.parse(JSON.stringify(arenaBaseline)) as MatchState;
}

function arenaScenario(casterChamp: string): { state: MatchState; world: ArenaCombatWorld; constants: Constants } {
  const state = arenaBaseState();
  for (const u of state.units) {
    u.alive = false;
    u.x = -50;
    u.y = -50;
  }
  const caster = state.units.find((u) => u.id === "blue:top")!;
  caster.champ = casterChamp;
  caster.team = "blue";
  caster.alive = true;
  caster.x = CASTER_X;
  caster.y = CASTER_Y;
  // Authored kit only: no card/strategy/leap modifiers from the baseline match.
  caster.card = undefined;
  caster.milestone = undefined;
  caster.strategy = undefined;
  caster.leap_boost = undefined;
  caster.stolen_r = undefined;
  caster.cast_form = undefined;
  caster.cast_snapshot_ids = null;
  state.t = 0;
  state.tick = 0;
  const constants = mergeConstants();
  return { state, world: new ArenaCombatWorld(state, constants), constants };
}

function placeArena(state: MatchState, placements: Placement[]): void {
  for (const p of placements) {
    const u = state.units.find((x) => x.id === p.id)!;
    u.champ = "huntress";
    u.team = p.team ?? "red";
    u.alive = true;
    u.x = p.x;
    u.y = p.y;
  }
}

function mobaScenario(casterChamp: string): { state: MobaState; world: MobaCombatWorld } {
  const config: MobaConfig = {
    seed: 1,
    blue: { picks: ["rhedan", "mott", "helvar", "huntress", "ysol"] },
    red: { picks: ["rhedan", "mott", "helvar", "huntress", "ysol"] },
  };
  const state = createInitialState(config);
  for (const c of state.champions) {
    c.alive = false;
    c.x = -50;
    c.y = -50;
  }
  const caster = state.champions.find((c) => c.id === "blue:top")!;
  caster.champ = casterChamp;
  caster.team = "blue";
  caster.alive = true;
  caster.x = CASTER_X;
  caster.y = CASTER_Y;
  state.t = 0;
  state.tick = 0;
  return { state, world: new MobaCombatWorld(state) };
}

function placeMoba(state: MobaState, placements: Placement[]): void {
  for (const p of placements) {
    const c = state.champions.find((x) => x.id === p.id)!;
    c.champ = "huntress";
    c.team = p.team ?? "red";
    c.alive = true;
    c.x = p.x;
    c.y = p.y;
  }
}

/**
 * Boundary-safe layouts: distances from the queried centre are chosen so the
 * Arena body-radius-inclusive queries and the MOBA exact-radius queries agree
 * (never inside the (r, r + BODY_RADIUS] shell of any authored radius).
 */
function shapeScenario(shape: PilotShape): ShapeScenario {
  const cx = CASTER_X;
  const cy = CASTER_Y;
  switch (shape) {
    case "line":
      return {
        placements: [
          { id: "red:top", x: cx + 1, y: cy },
          { id: "red:jungle", x: cx + 3, y: cy + 0.3 },
          { id: "red:mid", x: cx + 2, y: cy },
          { id: "red:adc", x: cx + 2, y: cy + 2.5 },
          { id: "red:support", x: cx - 1, y: cy },
        ],
        aimX: cx + 10,
        aimY: cy,
        targetId: "red:top",
      };
    case "cone":
    case "cone_target":
      return {
        placements: [
          { id: "red:top", x: cx + 1, y: cy },
          // d ~= 2.03: inside every authored cone range, so the arena
          // body-radius overhang past range cannot disagree with MOBA.
          { id: "red:jungle", x: cx + 2, y: cy + 0.35 },
          { id: "red:mid", x: cx + 2, y: cy },
          { id: "red:adc", x: cx + 2, y: cy + 2.5 },
          { id: "red:support", x: cx - 1, y: cy },
        ],
        aimX: shape === "cone" ? cx + 10 : cx + 1,
        aimY: cy,
        targetId: "red:top",
      };
    case "circle_point": {
      const px = cx + 1;
      return {
        placements: [
          { id: "red:top", x: px, y: cy },
          { id: "red:jungle", x: px + 1, y: cy },
          { id: "red:mid", x: px + 2, y: cy },
          { id: "red:adc", x: px + 4.3, y: cy },
          { id: "red:support", x: px + 5, y: cy },
        ],
        aimX: px,
        aimY: cy,
        targetId: null,
      };
    }
    case "circle_target": {
      const tx = cx + 1;
      return {
        placements: [
          { id: "red:top", x: tx, y: cy },
          { id: "red:jungle", x: tx + 1, y: cy },
          { id: "red:mid", x: tx + 2.2, y: cy },
          { id: "red:adc", x: tx + 3.2, y: cy },
          { id: "red:support", x: tx + 6, y: cy },
        ],
        aimX: tx,
        aimY: cy,
        targetId: "red:top",
      };
    }
    case "circle_self":
      return {
        placements: [
          { id: "red:top", x: cx + 1, y: cy },
          { id: "red:jungle", x: cx + 2.5, y: cy },
          { id: "red:mid", x: cx + 3.5, y: cy },
          { id: "red:adc", x: cx + 5, y: cy },
          { id: "red:support", x: cx + 0.5, y: cy },
        ],
        aimX: cx,
        aimY: cy,
        targetId: null,
      };
    case "circle_ally": {
      const tx = cx + 1;
      return {
        placements: [
          { id: "red:mid", x: tx, y: cy, team: "blue" },
          { id: "red:jungle", x: tx + 1, y: cy, team: "blue" },
          // Beyond every ally radius + BODY_RADIUS, so both adapters agree.
          { id: "red:adc", x: tx + 3.5, y: cy, team: "blue" },
          { id: "red:support", x: tx + 5, y: cy, team: "blue" },
          { id: "red:top", x: tx + 1.5, y: cy, team: "red" },
        ],
        aimX: tx,
        aimY: cy,
        targetId: "red:mid",
      };
    }
  }
}

interface MigratedAbility {
  champ: string;
  skill: CombatSkill;
}

function migratedAbilities(): MigratedAbility[] {
  const out: MigratedAbility[] = [];
  for (const [champ, skills] of Object.entries(PILOT_KIT_ABILITIES)) {
    for (const skill of ["Q", "W", "R"] as const) {
      if (skills[skill]) out.push({ champ, skill });
    }
  }
  return out.sort((a, b) => `${a.champ} ${a.skill}`.localeCompare(`${b.champ} ${b.skill}`));
}

function shapeOf(champ: string, skill: CombatSkill): PilotShape {
  return KITS[champ]![skill]!.shape as PilotShape;
}

afterEach(() => {
  setArenaPilotWorldEnabled(true);
});

describe("CombatWorld pilot migration", () => {
  it("keeps the existing Arena golden digest unchanged", () => {
    const r = simulate(defaultEvenConfig(20261122));
    expect(r.digest).toBe(ARENA_GOLDEN_DIGEST);
  });

  it("enumerates the migrated set and only migrates supported shapes", () => {
    const migrated = migratedAbilities();
    expect(migrated).toHaveLength(52);
    expect(new Set(migrated.map((m) => `${m.champ} ${m.skill}`)).size).toBe(52);
    for (const { champ, skill } of migrated) {
      const ab = KITS[champ]![skill]!;
      expect(isPilotShape(ab.shape), `${champ} ${skill} shape`).toBe(true);
      // The plan reads the base ability, so field-form kits stay bespoke.
      expect(ab.field_form, `${champ} ${skill} field_form`).toBeUndefined();
    }
    // Existing members must remain (no migration regressions).
    for (const [champ, skill] of [
      ["maelis", "Q"],
      ["isra", "Q"],
      ["isra", "R"],
      ["sedge", "W"],
      ["tolle", "R"],
      ["helvar", "Q"],
      ["helvar", "W"],
      ["calder", "Q"],
      ["calder", "R"],
      ["brannoch", "Q"],
      ["saelo", "Q"],
      ["hobb", "Q"],
      ["yarrow", "Q"],
    ] as Array<[string, CombatSkill]>) {
      expect(isPilotKitAbility(champ, skill), `${champ} ${skill}`).toBe(true);
    }
  });

  it("reproduces Arena collectHits exactly for every migrated ability", () => {
    const constants = mergeConstants();
    for (const { champ, skill } of migratedAbilities()) {
      const shape = shapeOf(champ, skill);
      const sc = shapeScenario(shape);
      const { state, world } = arenaScenario(champ);
      placeArena(state, sc.placements);
      const caster = state.units.find((u) => u.id === "blue:top")!;
      const ab = world.getAbility("blue:top", skill)!;
      const target = sc.targetId ? state.units.find((u) => u.id === sc.targetId) ?? null : null;
      const legacy = collectHits(state, caster, ab, sc.aimX, sc.aimY, target, constants);
      const plan = planPilotShape(world, {
        actorId: "blue:top",
        skill,
        aimX: sc.aimX,
        aimY: sc.aimY,
        targetId: sc.targetId,
      });
      const label = `${champ} ${skill} (${shape})`;
      expect(plan, label).not.toBeNull();
      expect(plan!.shape, label).toBe(shape);
      expect(plan!.ids, label).toEqual(legacy.units.map((u) => u.id));
      expect(plan!.primaryId, label).toBe(legacy.primary?.id ?? null);
      expect(plan!.landX, label).toBe(legacy.land_x);
      expect(plan!.landY, label).toBe(legacy.land_y);
    }
  });

  it("plans identical pilot hit sets and landing points through Arena and MOBA CombatWorld adapters", () => {
    let withHits = 0;
    for (const { champ, skill } of migratedAbilities()) {
      const shape = shapeOf(champ, skill);
      const sc = shapeScenario(shape);
      const arena = arenaScenario(champ);
      placeArena(arena.state, sc.placements);
      const moba = mobaScenario(champ);
      placeMoba(moba.state, sc.placements);
      const req = { actorId: "blue:top", skill, aimX: sc.aimX, aimY: sc.aimY, targetId: sc.targetId };
      const a = planPilotShape(arena.world, req);
      const m = planPilotShape(moba.world, req);
      const label = `${champ} ${skill} (${shape})`;
      expect(a, `arena plan ${label}`).not.toBeNull();
      expect(m, `moba plan ${label}`).not.toBeNull();
      expect(a!.shape, label).toBe(m!.shape);
      expect(a!.ids.slice().sort(), label).toEqual(m!.ids.slice().sort());
      expect(a!.primaryId, label).toBe(m!.primaryId);
      expect(a!.landX, label).toBeCloseTo(m!.landX, 9);
      expect(a!.landY, label).toBeCloseTo(m!.landY, 9);
      if (a!.ids.length > 0) withHits += 1;
      expect(arena.world.mode).toBe("arena");
      expect(moba.world.mode).toBe("moba");
    }
    expect(withHits).toBeGreaterThan(40);
  });

  it("preserves full Arena AI match events/digest with the shared pilot path vs legacy collectHits", () => {
    // Three lineups cover all 30 champions between them.
    const configs = [
      (() => {
        const cfg = defaultEvenConfig(20261122);
        cfg.ai_enabled = true;
        return cfg;
      })(),
      (() => {
        const cfg = defaultEvenConfig(20261122);
        cfg.blue.picks = ["calder", "isra", "hobb", "yarrow", "torun"];
        cfg.red.picks = ["teodric", "ves", "tavi", "fenwick", "garrow"];
        cfg.ai_enabled = true;
        return cfg;
      })(),
      (() => {
        const cfg = defaultEvenConfig(20261122);
        cfg.blue.picks = ["ivo", "corvan", "pell", "tarq", "wenna"];
        cfg.red.picks = ["mirren", "mott", "ostra", "vashti", "quill"];
        cfg.ai_enabled = true;
        return cfg;
      })(),
    ];
    for (const cfg of configs) {
      let legacy: ReturnType<typeof simulate>;
      try {
        setArenaPilotWorldEnabled(false);
        legacy = simulate(cfg);
      } finally {
        setArenaPilotWorldEnabled(true);
      }
      const shared = simulate(cfg);
      expect(shared.digest).toBe(legacy.digest);
      expect(canonicalJSON(shared.events)).toBe(canonicalJSON(legacy.events));
    }
    // The default match must actually invoke pilot kit scripts.
    const shared = simulate(configs[0]!);
    const castStarts = shared.events.filter((e) => e.type === "cast_start");
    expect(castStarts.length).toBeGreaterThan(20);
    const pilotChamps = new Set(Object.keys(PILOT_KIT_ABILITIES));
    const pilotUnits = shared.state.units.filter((u) => pilotChamps.has(u.champ)).map((u) => u.id as string);
    expect(castStarts.some((e) => pilotUnits.includes(String(e.unit_id)))).toBe(true);
  });

  it("keeps non-migrated abilities on their dedicated scripts", () => {
    // Single-unit / dash shapes are not area queries.
    expect(isPilotKitAbility("huntress", "W")).toBe(false);
    const arena = arenaScenario("huntress");
    expect(
      planPilotShape(arena.world, { actorId: "blue:top", skill: "W", aimX: 15, aimY: 8 }),
    ).toBeNull();
    // Supported shapes can still be excluded for bespoke resolution.
    for (const [champ, skill] of [
      ["ysol", "Q"],
      ["pell", "R"],
      ["tavi", "Q"],
      ["hobb", "R"],
      ["quill", "R"],
      ["vashti", "R"],
      ["garrow", "R"],
      ["tarq", "R"],
    ] as Array<[string, CombatSkill]>) {
      expect(isPilotKitAbility(champ, skill), `${champ} ${skill}`).toBe(false);
    }
  });

  it("routes the MOBA Helvar Q/W bridge through the shared planner during real matches", () => {
    const r = simulateMoba(
      { seed: 20261221, blue: { picks: ["rhedan", "mott", "helvar", "huntress", "ysol"] }, red: { picks: ["rhedan", "mott", "helvar", "huntress", "ysol"] }, ai_trace: true },
      { noFrames: true, untilTick: 1600 },
    );
    const helvarCasts = r.events.filter(
      (e) => e.type === "ability_cast" && (e.champ === "helvar") && (e.skill === "Q" || e.skill === "W"),
    );
    expect(helvarCasts.length).toBeGreaterThan(0);
    expect(helvarCasts.every((e) => typeof e.cast_ms === "number")).toBe(true);
  });
});
