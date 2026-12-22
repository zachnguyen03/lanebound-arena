import { describe, expect, it } from "vitest";
import { KITS, type AbilityDef } from "../data/champions/kits.js";
import {
  attackCampWithBasic,
  castAbility,
  createInitialState,
  defaultMobaConfig,
  runMoba,
  stepCombat,
  tickMobaAi,
  type CombatHooks,
  type MobaChampion,
  type MobaEvent,
  type MobaMinion,
  type MobaState,
} from "../sim/moba/index.js";

type Skill = "Q" | "W" | "R";

const HP = 100000;

const damaging = Object.entries(KITS).flatMap(([champ, kit]) =>
  (["Q", "W", "R"] as const).flatMap((skill) => {
    const ab: AbilityDef = kit[skill];
    return ab.damage && ab.damage !== "none" ? [{ label: `${champ}.${skill}`, champ, skill, ab }] : [];
  }),
);

function minion(n: number, x: number, y: number): MobaMinion {
  return {
    kind: "minion", id: `red:m${n}`, team: "red", lane: "mid", minionKind: "melee", wave: 1,
    s: 0.5, off: 0, x, y, hp: HP, maxHp: HP, atk: 1, range: 1.5, speed: 3, attackCd: 0,
    targetId: null, alive: true, goldValue: 1, xpValue: 1,
  };
}

function recorder() {
  const events: MobaEvent[] = [];
  const hooks: CombatHooks = {
    emit: (type, payload) => events.push({ t: 0, tick: 0, seq: events.length, type, ...payload }),
    onChampionDeath: () => undefined,
    onMinionDeath: () => undefined,
    onStructureDeath: () => undefined,
    onChampionHitChampion: () => undefined,
    onRecallInterrupted: () => undefined,
  };
  return { events, hooks };
}

/** Let windups release and shots land: three seconds of combat with nobody acting. */
function land(state: MobaState, hooks: CombatHooks): void {
  for (let i = 0; i < 30; i++) {
    state.tick += 1;
    state.t = state.tick / 10;
    stepCombat(state, hooks);
  }
}

/** A level-10 `champ` at mid-map casting `skill` at `targetId`; everyone else is still in fountain. */
function cast(champ: string, skill: Skill, targetId: string, setup: (state: MobaState) => void) {
  const state = createInitialState(defaultMobaConfig(7));
  const caster = state.champions.find((c) => c.id === "blue:top")!;
  Object.assign(caster, { champ, level: 10, x: 32, y: 32 });
  setup(state);
  const { events, hooks } = recorder();
  expect(castAbility(state, caster, skill, targetId, hooks)).toBe(true);
  land(state, hooks);
  return { state, hits: events.filter((e) => e.type === "ability_hit") };
}

function reach(ab: AbilityDef): number {
  if (ab.shape === "circle_self") return 1;
  return Math.min(2, ab.length ?? ab.range);
}

describe("MOBA combat rules", () => {
  it("damages a targeted minion exactly once", () => {
    const skills = damaging.filter((s) => s.ab.shape === "target");
    expect(skills.length).toBeGreaterThan(0);
    for (const { label, champ, skill } of skills) {
      const { state, hits } = cast(champ, skill, "red:m1", (s) => s.minions.push(minion(1, 34, 32)));
      expect(hits, label).toHaveLength(1);
      expect(HP - state.minions[0]!.hp, label).toBeCloseTo(hits[0]!.damage as number, 1);
    }
  });

  it("damages every minion stacked inside an area shape", () => {
    const area = new Set(["cone", "cone_target", "circle_point", "circle_target", "circle_self", "circle_ally", "self_dash"]);
    const skills = damaging.filter(
      (s) => area.has(s.ab.shape) || (s.ab.shape === "line" && s.ab.pierce !== "first"),
    );
    expect(skills.length).toBeGreaterThanOrEqual(50);
    const missed: string[] = [];
    for (const { label, champ, skill, ab } of skills) {
      const onAlly = ab.shape === "circle_ally";
      const { state, hits } = cast(champ, skill, onAlly ? "blue:mid" : "red:m1", (s) => {
        if (onAlly) Object.assign(s.champions.find((c) => c.id === "blue:mid")!, { x: 37, y: 32 });
        for (let n = 1; n <= 4; n++) s.minions.push(minion(n, (onAlly ? 37 : 32) + reach(ab), 32));
      });
      const ok = state.minions.every((m) => {
        const own = hits.filter((h) => h.target_id === m.id);
        return own.length === 1 && m.hp < HP && Math.abs(HP - m.hp - (own[0]!.damage as number)) < 0.01;
      });
      if (!ok) missed.push(label);
    }
    expect(missed).toEqual([]);
  });

  it("stops a first-pierce line on whichever unit is nearest", () => {
    const skills = damaging.filter((s) => s.ab.shape === "line" && s.ab.pierce === "first");
    expect(skills.length).toBeGreaterThan(0);
    for (const { label, champ, skill } of skills) {
      for (const [championX, minionX, expected] of [[35, 34, "red:m1"], [34, 35, "red:top"]] as const) {
        const { hits } = cast(champ, skill, "red:top", (s) => {
          Object.assign(s.champions.find((c) => c.id === "red:top")!, { x: championX, y: 32, hp: HP, maxHp: HP });
          s.minions.push(minion(1, minionX, 32));
        });
        expect(hits.map((h) => h.target_id), `${label} ${expected}`).toEqual([expected]);
      }
    }
  });

  it("damages, roots and knocks back enemies around the ally a circle_ally skill lands on", () => {
    const { state, hits } = cast("wenna", "R", "blue:mid", (s) => {
      Object.assign(s.champions.find((c) => c.id === "blue:mid")!, { x: 37, y: 32, hp: 1 });
      Object.assign(s.champions.find((c) => c.id === "red:top")!, { x: 38, y: 32, hp: HP, maxHp: HP });
    });
    const enemy = state.champions.find((c) => c.id === "red:top")!;
    expect(hits.map((h) => h.target_id)).toEqual(["red:top"]);
    expect(enemy.hp).toBeLessThan(HP);
    expect(enemy.statuses.map((s) => s.kind)).toContain("root");
    expect(enemy.x).toBeCloseTo(40);
    expect(state.champions.find((c) => c.id === "blue:mid")!.hp).toBeGreaterThan(1);
  });

  it("emits structure_attack events that only ever cross teams", () => {
    const shots = runMoba(defaultMobaConfig(), { noFrames: true }).events.filter((e) => e.type === "structure_attack");
    expect(shots.length).toBeGreaterThan(0);
    for (const e of shots) {
      expect((e.structure_id as string).startsWith(`${e.team}:`)).toBe(true);
      expect((e.target_id as string).startsWith(e.team === "blue" ? "red:" : "blue:")).toBe(true);
      expect(["champion", "minion"]).toContain(e.target_kind);
      expect(["tower", "nexus"]).toContain(e.structure_kind);
      for (const key of ["damage", "x", "y", "tx", "ty"]) expect(Number.isFinite(e[key])).toBe(true);
    }
  });

  it("carries minion attack time and target in keyframes and tick frames alike", () => {
    const run = runMoba(defaultMobaConfig(), { untilTick: 600 });
    let attacking = 0;
    for (const key of run.frames) {
      const tickFrame = run.renderFrames[key.tick]!;
      const pick = (f: typeof key) =>
        f.minions.map((m) => [m.id, m.targetId, m.attackT]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      expect(pick(tickFrame)).toEqual(pick(key));
      attacking += key.minions.filter((m) => m.attackT !== undefined && m.targetId).length;
    }
    expect(attacking).toBeGreaterThan(0);
  });

  it("does not share crit rolls between champions with equal-length ids", () => {
    const config = defaultMobaConfig(7);
    /** Crit results of `id` attacking alone on each of 200 ticks, same seed and same target for every id. */
    const rolls = (id: string, act: (state: MobaState, c: MobaChampion, hooks: CombatHooks) => void) => {
      const state = createInitialState(config);
      const c = state.champions.find((x) => x.id === id)!;
      c.stats.crit = 0.5;
      return Array.from({ length: 200 }, (_, i) => {
        state.tick = i + 1;
        state.t = state.tick / 10;
        const { events, hooks } = recorder();
        c.autoCd = 0;
        // Nothing flies them here, and a shot still in the air would keep the champion off its minion.
        state.projectiles = [];
        act(state, c, hooks);
        const attack = events.find((e) => e.type === "basic_attack" && e.unit_id === id);
        expect(attack, `${id} tick ${state.tick}`).toBeDefined();
        return attack!.crit as boolean;
      });
    };

    // Lane units: the AI's own basic attack, last-hitting a 1 HP minion.
    const lane = (state: MobaState, c: MobaChampion, hooks: CombatHooks) => {
      Object.assign(c, { x: 32, y: 32, hp: c.maxHp, cds: { Q: 1e9, W: 1e9, R: 1e9 } });
      state.minions = [{ ...minion(1, 33, 32), hp: 1 }];
      for (const other of state.champions) if (other !== c) other.alive = false; // no ally to steal the last hit
      tickMobaAi(state, config, hooks);
    };
    expect(rolls("blue:top", lane)).not.toEqual(rolls("blue:mid", lane));

    // Neutral camps.
    const jungle = (state: MobaState, c: MobaChampion, hooks: CombatHooks) => {
      const camp = state.camps[0]!;
      Object.assign(camp, { alive: true, hp: HP, maxHp: HP });
      Object.assign(c, { x: camp.x, y: camp.y });
      attackCampWithBasic(state, c, camp.id, hooks);
    };
    expect(rolls("blue:top", jungle)).not.toEqual(rolls("blue:mid", jungle));
  });
});
