import { describe, expect, it } from "vitest";
import { KITS, type AbilityDef } from "../data/champions/kits.js";
import { canonicalJSON } from "../sim/canonical.js";
import {
  applyDamage,
  castAbility,
  createInitialState,
  createMobaCheckpoint,
  defaultMobaConfig,
  launchAttack,
  runMoba,
  simulateMoba,
  statsFor,
  stepCombat,
  tickChampion,
  type CombatHooks,
  type MobaChampion,
  type MobaEvent,
  type MobaMinion,
  type MobaState,
} from "../sim/moba/index.js";
import { leadAim } from "../sim/moba/ai/micro/casting.js";
import { resetNav, safeDestination } from "../sim/moba/ai/micro/movement.js";
import { pickMinion } from "../sim/moba/ai/micro/targeting.js";
import { updateSightings } from "../sim/moba/ai/perception.js";
import { hasLineOfSight } from "../sim/moba/map/grid.js";
import { MOBA_MAP } from "../sim/moba/map.js";
import { castPose } from "../sim/moba/replay.js";
import { orderKey } from "../sim/moba/rules.js";

type Skill = "Q" | "W" | "R";
const HP = 100000;
/** Open ground with a clear 11 units eastward, so no wall or brush gets into a case. */
const X = 48;
const Y = 14;

/** A bare field: no structures or minions, and only `ids` alive. Time moves by `run`. */
function arena(...ids: string[]) {
  const state = createInitialState(defaultMobaConfig(7));
  state.structures = [];
  state.camps = [];
  const events: MobaEvent[] = [];
  const hooks: CombatHooks = {
    emit: (type, payload) => events.push({ t: state.t, tick: state.tick, seq: events.length, type, ...payload }),
    onChampionDeath: (victim, killer) => events.push({ t: state.t, tick: state.tick, seq: events.length, type: "died", victim: victim.id, killer: killer?.id ?? null }),
    onMinionDeath: () => undefined,
    onStructureDeath: () => undefined,
    onChampionHitChampion: () => undefined,
    onRecallInterrupted: () => undefined,
  };
  for (const c of state.champions) if (!ids.includes(c.id)) c.alive = false;
  const get = (id: string) => state.champions.find((c) => c.id === id)!;
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      state.tick += 1;
      state.t = state.tick / 10;
      stepCombat(state, hooks);
    }
  };
  const of = (type: string) => events.filter((e) => e.type === type);
  return { state, events, hooks, get, run, of };
}

function put(c: MobaChampion, champ: string, x: number, y: number): MobaChampion {
  const stats = statsFor(champ, 10, []);
  Object.assign(c, { champ, level: 10, x, y, stats, hp: HP, maxHp: HP });
  return c;
}

function minion(n: number, x: number, y: number, over: Partial<MobaMinion> = {}): MobaMinion {
  return {
    kind: "minion", id: `red:m${n}`, team: "red", lane: "mid", minionKind: "melee", wave: 1,
    s: 0.5, off: 0, x, y, hp: HP, maxHp: HP, atk: 1, range: 1.5, speed: 3, attackCd: 0,
    targetId: null, alive: true, goldValue: 1, xpValue: 1, ...over,
  };
}

/** Saelo Q: a 7-long, 0.5-wide line with a windup. */
const Q = KITS.saelo!.Q!;

/** blue:top (saelo) and red:top facing each other `gap` apart on open ground. */
function duel(gap = 5) {
  const a = arena("blue:top", "red:top");
  const caster = put(a.get("blue:top"), "saelo", X, Y);
  const target = put(a.get("red:top"), "torun", X + gap, Y);
  return { ...a, caster, target };
}

describe("windup", () => {
  it("announces the cast, then releases it at cast_s", () => {
    const d = duel();
    expect(castAbility(d.state, d.caster, "Q", d.target.id, d.hooks)).toBe(true);
    const [cast] = d.of("ability_cast");
    expect(cast!.release_t).toBeCloseTo(d.state.t + Q.cast_s);
    expect(d.state.pendingCasts).toHaveLength(1);
    d.run(Q.cast_s - 0.1);
    expect(d.state.projectiles).toHaveLength(0);
    d.run(0.1);
    expect(d.state.pendingCasts).toHaveLength(0);
    expect(d.of("projectile_spawn")[0]).toMatchObject({ kind: "skill", skill: "Q", speed: 16, x: X, y: Y, dx: 1, dy: 0 });
    expect(d.target.hp).toBe(HP);
    d.run(1);
    expect(d.target.hp).toBeLessThan(HP);
    expect(d.of("ability_hit")[0]!.t).toBeGreaterThan(cast!.release_t as number);
  });

  it("is missed by a champion that walks 2 units sideways while the shot flies", () => {
    const d = duel();
    castAbility(d.state, d.caster, "Q", d.target.id, d.hooks);
    d.run(Q.cast_s);
    d.target.y += 2;
    d.run(1);
    expect(d.target.hp).toBe(HP);
    expect(d.of("projectile_end")[0]!.reason).toBe("expired");
  });

  it.each([["a stun", "tolle"], ["a silence", "ysol"], ["death", null]] as const)("is interrupted by %s, and the cooldown stays spent", (_how, champ) => {
    const d = duel();
    const red = put(d.get("red:top"), champ ?? "torun", X + 2, Y);
    castAbility(d.state, d.caster, "Q", red.id, d.hooks);
    const cast = d.state.pendingCasts[0]!;
    // Long enough for the other side's skill to arrive during it.
    cast.releaseAt += 1;
    cast.landAt += 1;
    const cd = d.caster.cds.Q;
    // A real skill, so the interruption goes through the path play uses.
    if (champ) expect(castAbility(d.state, red, "Q", d.caster.id, d.hooks)).toBe(true);
    else applyDamage(d.state, red.id, d.caster.id, HP * 10, "true", d.hooks);
    d.run(2);
    expect(d.of("cast_interrupted")).toMatchObject([{ unit_id: d.caster.id, skill: "Q", by: red.id }]);
    expect(d.of("projectile_spawn")).toEqual([]);
    expect(d.state.pendingCasts).toEqual([]);
    expect(red.hp).toBe(HP);
    expect(d.caster.cds.Q).toBe(cd);
  });

  it("does not stop a delayed landing once released", () => {
    const a = arena("blue:top", "red:top");
    const caster = put(a.get("blue:top"), "isra", X, Y);
    const target = put(a.get("red:top"), "torun", X + 5, Y);
    castAbility(a.state, caster, "Q", target.id, a.hooks);
    a.run(KITS.isra!.Q!.cast_s);
    expect(a.state.pendingCasts).toHaveLength(1);
    applyDamage(a.state, target.id, caster.id, HP * 10, "true", a.hooks);
    a.run(KITS.isra!.Q!.land_delay_s! - 0.1);
    expect(target.hp).toBe(HP);
    a.run(0.2);
    expect(target.hp).toBeLessThan(HP);
    expect(a.of("cast_interrupted")).toEqual([]);
  });

  it("resolves a self circle where the caster stood when the windup began", () => {
    const a = arena("blue:top", "red:top");
    const [champ, skill] = Object.entries(KITS).flatMap(([id, kit]) =>
      (["Q", "W", "R"] as const).flatMap((s) => (kit[s]!.shape === "circle_self" && kit[s]!.damage !== "none" && kit[s]!.cast_s > 0 ? [[id, s] as const] : [])),
    )[0]!;
    const caster = put(a.get("blue:top"), champ, X, Y);
    const target = put(a.get("red:top"), "torun", X + 1, Y);
    castAbility(a.state, caster, skill, target.id, a.hooks);
    caster.x = X + 10;
    a.run(2);
    expect(target.hp).toBeLessThan(HP);
  });

  it("moves a dash at release, not before", () => {
    const a = arena("blue:top", "red:top");
    const caster = put(a.get("blue:top"), "isra", X, Y);
    const target = put(a.get("red:top"), "torun", X + 6, Y);
    castAbility(a.state, caster, "W", target.id, a.hooks);
    expect(caster.x).toBe(X);
    a.run(KITS.isra!.W!.cast_s + 0.1);
    expect(caster.x).toBeGreaterThan(X + 1);
  });
});

describe("authored shapes", () => {
  /** `champ`'s R aimed 4 east; which of the minions at these offsets from the caster it damaged. */
  function struckBy(champ: string, offsets: Array<[number, number]>): boolean[] {
    const a = arena("blue:top", "red:top");
    const caster = put(a.get("blue:top"), champ, X, Y);
    const target = put(a.get("red:top"), "torun", X + 4, Y);
    a.state.minions = offsets.map(([dx, dy], n) => minion(n, X + dx, Y + dy));
    expect(castAbility(a.state, caster, "R", target.id, a.hooks)).toBe(true);
    a.run(1);
    expect(target.hp).toBeLessThan(HP);
    return a.state.minions.map((m) => m.hp < HP);
  }

  it("hits the 5 by 1.6 path of garrow R and nothing beside it", () => {
    const inside: Array<[number, number]> = [[0.5, 0.75], [2, -0.75], [4.9, 0.75], [0.05, 0]];
    const outside: Array<[number, number]> = [[2, 0.85], [2, -0.85], [5.1, 0], [-0.1, 0], [4, 1.5]];
    expect(struckBy("garrow", [...inside, ...outside])).toEqual([...inside.map(() => true), ...outside.map(() => false)]);
  });

  it("hits the 6 by 0.5 wall of fenwick R, across the aim", () => {
    const inside: Array<[number, number]> = [[4, 2.9], [4, -2.9], [4.2, 2.9], [3.8, -1]];
    const outside: Array<[number, number]> = [[4, 3.1], [4, -3.1], [4.35, 1], [3.65, -1], [2, 0]];
    expect(struckBy("fenwick", [...inside, ...outside])).toEqual([...inside.map(() => true), ...outside.map(() => false)]);
  });

  it("heals the caster of a circle_ally skill only when it stands in the circle", () => {
    for (const [gap, healed] of [[KITS.wenna!.R!.radius! - 0.2, true], [KITS.wenna!.R!.radius! + 0.2, false]] as const) {
      const a = arena("blue:top", "blue:mid");
      const caster = put(a.get("blue:top"), "wenna", X, Y);
      const ally = put(a.get("blue:mid"), "torun", X + gap, Y);
      caster.hp = ally.hp = 100;
      castAbility(a.state, caster, "R", ally.id, a.hooks);
      a.run(1);
      expect(ally.hp).toBeGreaterThan(100);
      expect(caster.hp > 100).toBe(healed);
    }
  });

  it("casts a circle_ally skill on the ally who gains most, and not when nobody gains", () => {
    for (const hurt of [true, false]) {
      const a = arena("blue:support", "blue:mid", "blue:adc", "red:mid");
      const caster = put(a.get("blue:support"), "wenna", X, Y);
      const lightly = put(a.get("blue:mid"), "torun", X + 2, Y + 2);
      const badly = put(a.get("blue:adc"), "torun", X + 6, Y);
      put(a.get("red:mid"), "torun", X + 8, Y);
      caster.level = 10;
      caster.cds = { Q: 999, W: 999, R: 0 };
      if (hurt) {
        lightly.hp = HP * 0.8;
        badly.hp = HP * 0.3;
      }
      updateSightings(a.state);
      tickChampion(a.state, caster, a.hooks);
      expect(a.of("ability_cast").map((e) => e.target_id)).toEqual(hurt ? [badly.id] : []);
    }
  });
});

describe("shots", () => {
  it.each([["mirren", "R", 14], ["corvan", "R", 18]] as const)("%s %s homes at %d", (champ, skill, speed) => {
    const a = arena("blue:top", "red:top");
    const caster = put(a.get("blue:top"), champ, X, Y);
    const target = put(a.get("red:top"), "torun", X + 4, Y);
    castAbility(a.state, caster, skill, target.id, a.hooks);
    a.run(1.5);
    expect(a.of("projectile_spawn")[0]).toMatchObject({ kind: "skill", speed });
    // Homing: walking off does not help.
    expect(target.hp).toBeLessThan(HP);
  });

  it("follows a target that steps aside, and expires when the target dies first", () => {
    const d = duel();
    const archer = put(d.caster, "huntress", X, Y);
    launchAttack(d.state, archer, d.target, 100, d.hooks);
    d.run(0.1);
    d.target.y += 2;
    d.run(1);
    expect(d.target.hp).toBeLessThan(HP);

    const before = d.target.hp;
    launchAttack(d.state, archer, d.target, 100, d.hooks);
    d.target.alive = false;
    d.run(1);
    expect(d.target.hp).toBe(before);
    expect(d.of("projectile_end").at(-1)!.reason).toBe("expired");
    expect(d.state.projectiles).toEqual([]);
  });

  it("gives ranged attacks, towers and ranged minions a shot, and hits at once in melee", () => {
    const d = duel(4);
    const melee = put(d.caster, "torun", X, Y);
    launchAttack(d.state, melee, d.target, 100, d.hooks);
    expect(d.target.hp).toBeLessThan(HP);
    expect(d.state.projectiles).toEqual([]);

    const before = d.target.hp;
    launchAttack(d.state, put(melee, "huntress", X, Y), d.target, 100, d.hooks);
    launchAttack(d.state, minion(1, X, Y - 2, { team: "blue", id: "blue:m1", minionKind: "caster", range: 5 }), d.target, 10, d.hooks);
    const tower = createInitialState(defaultMobaConfig(7)).structures.find((s) => s.id.startsWith("blue") && s.structureKind === "tower")!;
    Object.assign(tower, { x: X, y: Y + 2 });
    d.state.structures = [tower];
    launchAttack(d.state, tower, d.target, 50, d.hooks);
    expect(d.state.projectiles.map((p) => [p.kind, p.speed])).toEqual([["attack", 18], ["minion", 10], ["tower", 13]]);
    expect(d.target.hp).toBe(before);
    d.run(1);
    expect(d.of("projectile_end").map((e) => e.reason)).toEqual(["hit", "hit", "hit"]);
  });

  it("still credits a source that dies while its shot flies", () => {
    const d = duel();
    castAbility(d.state, d.caster, "Q", d.target.id, d.hooks);
    d.run(Q.cast_s);
    d.target.hp = 1;
    applyDamage(d.state, d.target.id, d.caster.id, HP * 10, "true", d.hooks);
    d.run(1);
    expect(d.of("died").at(-1)).toMatchObject({ victim: d.target.id, killer: d.caster.id });
  });

  it("lets two shots of one tick kill both casters", () => {
    for (const first of ["blue:top", "red:top"]) {
      const a = arena("blue:top", "red:top");
      const blue = put(a.get("blue:top"), "saelo", X, Y);
      const red = put(a.get("red:top"), "saelo", X + 4, Y);
      blue.hp = red.hp = 1;
      for (const c of first === blue.id ? [blue, red] : [red, blue]) castAbility(a.state, c, "Q", (c === blue ? red : blue).id, a.hooks);
      a.run(1.5);
      expect([blue.alive, red.alive], first).toEqual([false, false]);
    }
  });

  it("skips nobody between two ticks", () => {
    for (let gap = 1; gap <= 6.9; gap += 0.1) {
      const d = duel(gap);
      castAbility(d.state, d.caster, "Q", d.target.id, d.hooks);
      d.run(1.5);
      expect(d.target.hp, `at ${gap.toFixed(1)}`).toBeLessThan(HP);
    }
  });

  it("is stopped by a wall when it is a line, and flies over it when it follows a unit", () => {
    // Two open points a short shot apart with a wall between them.
    let at: { x: number; y: number } | undefined;
    for (let y = 8; y < 56 && !at; y += 0.5) {
      for (let x = 8; x < 52 && !at; x += 0.5) {
        if (hasLineOfSight(x, y, x, y) && hasLineOfSight(x + 5, y, x + 5, y) && !hasLineOfSight(x, y, x + 5, y)) at = { x, y };
      }
    }
    expect(at).toBeDefined();
    const a = arena("blue:top", "blue:mid", "red:top");
    const caster = put(a.get("blue:top"), "saelo", at!.x, at!.y);
    const target = put(a.get("red:top"), "torun", at!.x + 5, at!.y);
    // An ally beside the target sees it over the wall.
    put(a.get("blue:mid"), "torun", at!.x + 5, at!.y);
    castAbility(a.state, caster, "Q", target.id, a.hooks);
    a.run(1.5);
    expect(target.hp).toBe(HP);
    expect(a.of("projectile_end")[0]!.reason).toBe("wall");
    launchAttack(a.state, put(caster, "huntress", at!.x, at!.y), target, 100, a.hooks);
    a.run(1.5);
    expect(target.hp).toBeLessThan(HP);
  });
});

describe("at the release", () => {
  it("gives garrow R's speed buff to the allies around the aim", () => {
    const a = arena("blue:top", "blue:mid", "blue:adc", "red:top");
    const caster = put(a.get("blue:top"), "garrow", X, Y);
    const near = put(a.get("blue:mid"), "torun", X + 4, Y + 1);
    const far = put(a.get("blue:adc"), "torun", X + 4, Y + 3.5);
    const target = put(a.get("red:top"), "torun", X + 4, Y);
    castAbility(a.state, caster, "R", target.id, a.hooks);
    a.run(1);
    expect([near, far].map((c) => c.statuses.some((st) => st.kind === "speed"))).toEqual([true, false]);
  });

  /** A skill cast at a torun `gap` east, which then moves to `to` before the release. */
  function released(champ: string, skill: Skill, gap: number, to: [number, number][], sight = 9) {
    const a = arena("blue:top", "red:top");
    const caster = put(a.get("blue:top"), champ, X, Y);
    const target = put(a.get("red:top"), "torun", X + gap, Y);
    a.state.rules.championVision = sight;
    expect(castAbility(a.state, caster, skill, target.id, a.hooks)).toBe(true);
    for (const [dx, dy] of to) {
      Object.assign(target, { x: X + dx, y: Y + dy });
      a.run(0.1);
    }
    a.run(1.5);
    return { ...a, caster, target, hit: target.hp < HP };
  }

  it("throws a homing skill at the last place its target was seen, and misses an empty one", () => {
    // Seen at (4, 1), gone to (7, 0) before the release.
    const d = released("mirren", "R", 4, [[4, 1], [7, 0]], 5);
    expect(d.hit).toBe(false);
    expect(d.of("projectile_spawn")).toHaveLength(1);
    // The direction shown is toward the seen place, not the hidden target.
    expect(d.of("projectile_spawn")[0]).toMatchObject({ dx: 0.97, dy: 0.243 });
    expect(d.of("projectile_end")[0]).toMatchObject({ reason: "expired", x: X + 4, y: Y + 1, target_id: null });
    expect(released("mirren", "R", 4, [[4, 1]], 5).hit).toBe(true);
  });

  it("hits an unseen target that still stands where it was seen", () => {
    const d = duel(4);
    put(d.caster, "mirren", X, Y);
    castAbility(d.state, d.caster, "R", d.target.id, d.hooks);
    d.run(0.1);
    d.state.rules.championVision = 2;
    d.run(1.5);
    expect(d.target.hp).toBeLessThan(HP);
  });

  it("does not follow an unseen target with a melee skill or a streak", () => {
    for (const [champ, skill] of [["teodric", "Q"], ["kerrig", "R"]] as const) {
      expect(released(champ, skill, 2, [[2, 2.5]], 2.5).hit, champ).toBe(false);
    }
    const streak = released("kerrig", "R", 4, [[4, 0], [7, 3]], 5);
    // The dash still goes where the target was seen.
    expect(streak.caster.x).toBeCloseTo(X + 4 - 1.2);
    expect(streak.caster.y).toBeCloseTo(Y);
    expect(streak.hit).toBe(false);
  });

  it("needs a melee skill's or a streak's target within its range and 1", () => {
    for (const [champ, skill] of [["teodric", "Q"], ["kerrig", "R"]] as const) {
      const reach = KITS[champ]![skill].range + 1;
      expect(released(champ, skill, 2, [[reach - 0.1, 0]]).hit, `${champ} inside`).toBe(true);
      expect(released(champ, skill, 2, [[reach + 0.1, 0]]).hit, `${champ} outside`).toBe(false);
    }
  });
});

describe("damage, walls and order", () => {
  it.each([["homing skill", "mirren", "R"], ["line shot", "saelo", "Q"]] as const)("fixes a %s's damage at the release", (_what, champ, skill) => {
    const lost = (change: (c: MobaChampion) => void) => {
      const d = duel(4);
      put(d.caster, champ, X, Y);
      castAbility(d.state, d.caster, skill, d.target.id, d.hooks);
      d.run(KITS[champ]![skill].cast_s);
      expect(d.state.projectiles).toHaveLength(1);
      change(d.caster);
      d.run(1.5);
      return HP - d.target.hp;
    };
    const plain = lost(() => {});
    expect(plain).toBeGreaterThan(0);
    expect(lost((c) => Object.assign(c.stats, { atk: c.stats.atk * 10, pow: c.stats.pow * 10 }))).toBe(plain);
    expect(lost((c) => c.statuses.push({ kind: "weaken", until: 99, value: 0.3 }))).toBe(plain);
  });

  it("weakens an attack shot once", () => {
    const lost = (weaken: number) => {
      const d = duel(4);
      put(d.caster, "huntress", X, Y).statuses.push({ kind: "weaken", until: 99, value: weaken });
      launchAttack(d.state, d.caster, d.target, 100, d.hooks);
      d.run(1);
      return HP - d.target.hp;
    };
    expect(lost(0.3) / lost(0)).toBeCloseTo(0.7);
  });

  it("does not let a line shot hit through a wall within one step", () => {
    // Open at both ends, a wall between, all inside the first tick of flight.
    const [x, y] = [44, 17];
    expect([hasLineOfSight(x, y, x, y), hasLineOfSight(x + 1.2, y, x + 1.2, y), hasLineOfSight(x, y, x + 1.2, y)]).toEqual([true, true, false]);
    const a = arena("blue:top", "red:top");
    const caster = put(a.get("blue:top"), "saelo", x, y);
    const target = put(a.get("red:top"), "torun", x + 1.2, y);
    castAbility(a.state, caster, "Q", null, a.hooks, { x: x + 1.2, y });
    a.run(1);
    expect(target.hp).toBe(HP);
    expect(a.of("projectile_end")[0]!.reason).toBe("wall");
  });

  it("casts no line skill past its length or into a wall", () => {
    const tries = (from: [number, number], gap: number) => {
      const a = arena("blue:top", "blue:mid", "red:top");
      const caster = put(a.get("blue:top"), "saelo", ...from);
      put(a.get("red:top"), "torun", from[0] + gap, from[1]);
      // An ally beside the target sees it over a wall.
      put(a.get("blue:mid"), "torun", from[0] + gap, from[1]);
      caster.cds.W = caster.cds.R = 1e9;
      tickChampion(a.state, caster, a.hooks);
      return a.of("ability_cast").length;
    };
    expect(tries([X, Y], 6.5)).toBe(1);
    expect(tries([X, Y], Q.length! + 0.5)).toBe(0);
    expect(tries([18, 8], 5)).toBe(0);
  });

  it("lets the seeded order, not the launch order, say who kills", () => {
    const killer = (ids: string[]) => {
      const a = arena("blue:top", "blue:mid", "red:top");
      const target = put(a.get("red:top"), "torun", X + 4, Y);
      target.hp = 1;
      for (const id of ids) launchAttack(a.state, put(a.get(id), "huntress", X, Y), target, 100, a.hooks);
      a.run(1);
      return a.of("died")[0]!.killer;
    };
    expect(killer(["blue:top", "blue:mid"])).toBe(killer(["blue:mid", "blue:top"]));
    // Both ways round must happen over seeds and ticks, or the case above proves nothing.
    const first = new Set(Array.from({ length: 20 }, (_, tick) => orderKey(7, tick, "blue:top") < orderKey(7, tick, "blue:mid")));
    expect(first.size).toBe(2);
  });

  it("flies a shot at its own speed where the kit gives one", () => {
    const d = duel(4);
    put(d.caster, "vashti", X, Y);
    castAbility(d.state, d.caster, "R", d.target.id, d.hooks);
    d.run(KITS.vashti!.R!.cast_s);
    expect(d.state.projectiles.map((p) => p.speed)).toEqual([8]);
  });

  it("knocks back away from where the shot set off, not from where the caster went", () => {
    const d = duel(4);
    put(d.caster, "helvar", X, Y);
    castAbility(d.state, d.caster, "R", d.target.id, d.hooks);
    d.run(KITS.helvar!.R!.cast_s);
    d.caster.x = X + 8;
    d.run(1);
    expect(d.target.x).toBeGreaterThan(X + 5);
  });

  it("drops the cast pose once released, though the skill has not landed", () => {
    const d = duel(5);
    put(d.caster, "isra", X, Y);
    castAbility(d.state, d.caster, "Q", d.target.id, d.hooks);
    expect(castPose(d.state, d.caster.id)).toBeDefined();
    d.run(KITS.isra!.Q!.cast_s);
    expect(d.state.pendingCasts).toHaveLength(1);
    expect(castPose(d.state, d.caster.id)).toBeUndefined();
  });

  it("forgets the old path at a respawn", () => {
    const config = defaultMobaConfig();
    const checkpoint = createMobaCheckpoint(config, 100);
    const stale = { x: 1, y: 1 };
    Object.assign(checkpoint.state.champions[0]!, {
      alive: false, respawnAt: 0, navPath: [stale], navRepathTick: 1e9, moveX: 1, moveY: 1, moveUntil: 1e9,
    });
    const c = runMoba(config, { startFrom: checkpoint, untilTick: 101, noFrames: true }).state.champions[0]!;
    expect(c.alive).toBe(true);
    expect(c.moveUntil).toBeLessThan(1e9);
    expect(c.navPath).not.toContainEqual(stale);
  });
});

describe("leading a target", () => {
  /** A target that walked 0.3 towards the caster over the last tick, `gap` away now. */
  function walked(champ: string, gap: number, sight = 9) {
    const d = duel(gap + 0.3);
    put(d.caster, champ, X, Y);
    d.state.rules.championVision = sight;
    d.run(0.1);
    d.target.x -= 0.3;
    d.run(0.1);
    return d;
  }

  it("aims no further than 0.8 s ahead", () => {
    // Vashti R: 0.4 s windup and 7 units at speed 8.
    const d = walked("vashti", 7);
    expect(leadAim(d.state, d.caster, KITS.vashti!.R!, d.target)!.x).toBeCloseTo(d.target.x - 3 * 0.8);
  });

  it("does not lead a target that was out of sight on the tick before", () => {
    // 5.6 away a tick ago, 5.3 now.
    const seen = walked("saelo", 5.3, 5.8);
    expect(leadAim(seen.state, seen.caster, Q, seen.target)!.x).toBeLessThan(seen.target.x - 1);
    const unseen = walked("saelo", 5.3, 5.4);
    expect(leadAim(unseen.state, unseen.caster, Q, unseen.target)).toBeUndefined();
  });
});

describe("last hits", () => {
  /** A minion 6 east of blue:adc with 50 HP, and a shot of `from` at it from `gap` away. */
  function picks(champ: string, from: string, gap: number, damage: number) {
    const a = arena("blue:adc", "blue:mid", "red:top");
    const x = champ === "huntress" ? X + 6 : X + 1.5;
    const low = minion(1, x, Y, { hp: 50 });
    a.state.minions = [low];
    const c = put(a.get("blue:adc"), champ, X, Y);
    const other = put(a.get(from), "huntress", x - gap, Y);
    launchAttack(a.state, other, low, damage, a.hooks);
    return pickMinion(a.state, c, 8, false)?.id ?? null;
  }

  it("leaves a minion that a shot of its own team will kill first", () => {
    expect(picks("huntress", "blue:mid", 3, 60)).toBeNull();
    // Too weak to kill, arrives after ours would, or an enemy's.
    expect(picks("huntress", "blue:mid", 3, 40)).toBe("red:m1");
    expect(picks("huntress", "blue:mid", 9, 60)).toBe("red:m1");
    expect(picks("huntress", "red:top", 3, 60)).toBe("red:m1");
    // A blow lands before any shot in the air.
    expect(picks("torun", "blue:mid", 1, 60)).toBe("red:m1");
  });
});

describe("where a shot ends", () => {
  /** The one `projectile_end` of the run, its point rounded past float noise. */
  const ended = (a: ReturnType<typeof arena>) => {
    expect(a.of("projectile_end")).toHaveLength(1);
    const { reason, x, y, target_id } = a.of("projectile_end")[0]!;
    return { reason, x: Number((x as number).toFixed(4)), y: Number((y as number).toFixed(4)), target_id };
  };

  it("is the struck unit for a homing hit", () => {
    const d = duel(4);
    launchAttack(d.state, put(d.caster, "huntress", X, Y), d.target, 100, d.hooks);
    d.run(1);
    expect(ended(d)).toEqual({ reason: "hit", x: X + 4, y: Y, target_id: "red:top" });
  });

  it("is the struck unit's centre, not the head of a line shot", () => {
    const d = duel(4);
    put(d.caster, "tarq", X, Y);
    castAbility(d.state, d.caster, "Q", d.target.id, d.hooks);
    d.target.y += 0.3;
    d.run(1.5);
    expect(ended(d)).toEqual({ reason: "hit", x: X + 4, y: Y + 0.3, target_id: "red:top" });
  });

  it("is the wall's open side", () => {
    // The wall of the case below: cells are closed from x = 22 on this row.
    const a = arena("blue:top", "blue:mid", "red:top");
    const caster = put(a.get("blue:top"), "saelo", 18, 8);
    const target = put(a.get("red:top"), "torun", 23, 8);
    put(a.get("blue:mid"), "torun", 23, 8);
    castAbility(a.state, caster, "Q", target.id, a.hooks);
    a.run(1.5);
    expect(ended(a)).toEqual({ reason: "wall", x: 22, y: 8, target_id: null });
    const x = a.of("projectile_end")[0]!.x as number;
    expect(hasLineOfSight(x, 8, x, 8)).toBe(true);
  });

  it("is the end of its range for a line shot, through any units on the way", () => {
    const d = duel(4);
    castAbility(d.state, d.caster, "Q", d.target.id, d.hooks);
    d.run(1.5);
    expect(d.of("ability_hit")).toHaveLength(1);
    expect(ended(d)).toEqual({ reason: "expired", x: X + Q.range, y: Y, target_id: null });
  });

  it("is the shot's own place when a homing target is gone", () => {
    const d = duel(4);
    launchAttack(d.state, put(d.caster, "huntress", X, Y), d.target, 100, d.hooks);
    d.run(0.1);
    d.target.alive = false;
    d.run(0.1);
    expect(ended(d)).toEqual({ reason: "expired", x: X + 1.8, y: Y, target_id: null });
  });

  it("is on the map and within a step of the shot's last place, over a whole match", () => {
    const { events, renderFrames } = runMoba(defaultMobaConfig());
    const speed = new Map<unknown, number>();
    /** The widest line shot's reach to the side; a body's is less. */
    const reach = Math.max(0.65, ...Object.values(KITS).flatMap((kit) => Object.values(kit).map((a) => (a.width ?? 0) / 2)));
    const bad: unknown[] = [];
    let seen = 0;
    for (const e of events) {
      if (e.type === "projectile_spawn") speed.set(e.proj_id, e.speed as number);
      if (e.type !== "projectile_end") continue;
      seen++;
      const [x, y] = [e.x as number, e.y as number];
      const last = renderFrames[e.tick - 1]!.projectiles!.find((p) => p.id === e.proj_id)!;
      const far = Math.hypot(x - last.x, y - last.y);
      // Written as what must hold, so a missing number fails too.
      const inside = x >= 0 && y >= 0 && x <= MOBA_MAP.width && y <= MOBA_MAP.height;
      if (!(inside && far <= speed.get(e.proj_id)! * 0.1 + reach)) bad.push({ seq: e.seq, reason: e.reason, x, y, far });
    }
    expect(seen).toBeGreaterThan(1000);
    expect(bad.slice(0, 8), `${bad.length} ends out of place`).toEqual([]);
  });
});

describe("in a match", () => {
  const config = defaultMobaConfig();

  it("resumes a checkpoint with casts and shots in flight byte-identically", () => {
    const full = simulateMoba(config, { noFrames: true });
    let tick = 600;
    let checkpoint = createMobaCheckpoint(config, tick);
    while (checkpoint.state.pendingCasts.length === 0 || checkpoint.state.projectiles.length === 0) {
      checkpoint = createMobaCheckpoint(config, (tick += 1));
      expect(tick).toBeLessThan(2000);
    }
    const resumed = runMoba(config, { startFrom: JSON.parse(JSON.stringify(checkpoint)), noFrames: true });
    expect(canonicalJSON(resumed.events)).toBe(canonicalJSON(full.events.filter((e) => e.seq >= checkpoint.state.eventSeq)));
    expect(canonicalJSON(resumed.state)).toBe(canonicalJSON(full.state));
  });

  it("records shots, cast poses and wards every tick", () => {
    const run = runMoba(config, { untilTick: 3000 });
    const frames = Array.from(run.renderFrames);
    let shots = 0;
    let casts = 0;
    for (const key of run.frames) {
      const tick = frames[key.tick]!;
      expect(tick.projectiles).toEqual(key.projectiles);
      expect(tick.wards).toEqual(key.wards);
      expect(tick.champions.map((c) => c.cast)).toEqual(key.champions.map((c) => c.cast));
      shots += key.projectiles!.length;
      casts += key.champions.filter((c) => c.cast).length;
    }
    expect(shots).toBeGreaterThan(0);
    expect(casts).toBeGreaterThan(0);
    // A ward shows from the tick it is placed, not from the next half second.
    const placed = run.events.find((e) => e.type === "ward_placed" && e.tick % 5 !== 0)!;
    expect(frames[placed.tick]!.wards!.map((w) => w.id)).toContain(placed.ward_id);
  });

  it("leads a walking target with a line shot", () => {
    const d = duel();
    put(d.target, "torun", X + 5, Y - 2);
    d.run(0.1);
    d.target.y += 0.25;
    d.run(0.1);
    d.caster.cds.W = d.caster.cds.R = 1e9;
    tickChampion(d.state, d.caster, d.hooks);
    const [cast] = d.of("ability_cast");
    expect(cast!.skill).toBe("Q");
    // Walking +y at 2.5 units a second.
    expect(cast!.y as number).toBeGreaterThan(d.target.y + 0.5);
  });

  it("forgets the backing-off heading on recall and respawn, and waits where it stands when nowhere is safe", () => {
    const state = createInitialState(config);
    const c = state.champions[0]!;
    Object.assign(c, { moveX: 1, moveY: 1, moveUntil: 9 });
    resetNav(c);
    expect([c.moveX, c.moveY, c.moveUntil]).toEqual([0, 0, 0]);

    // A range so wide that no cell outside it is left.
    state.rules.towerRange = 200;
    state.minions = [];
    Object.assign(c, { x: 20, y: 40 });
    expect(safeDestination(state, c, { x: 32, y: 32 })).toEqual({ x: 20, y: 40 });
  });
});

describe("all 90 skills", () => {
  /** Do nothing to a healthy unit, windup or not: buffs and decoys the MOBA does not model, and a bare dispel. */
  const INERT = ["tolle.W", "pell.W", "hobb.W", "wenna.W", "yarrow.R"];

  it("still damage, heal, shield or move something within 3 s", () => {
    const nothing: string[] = [];
    for (const [champ, kit] of Object.entries(KITS)) {
      for (const skill of ["Q", "W", "R"] as Skill[]) {
        const ab: AbilityDef = kit[skill]!;
        const onAlly = ab.shape === "ally_target" || ab.shape === "circle_ally";
        const d = Math.min(2, ab.length ?? (ab.range || 1));
        const a = arena("blue:top", "blue:mid", "red:top");
        const caster = put(a.get("blue:top"), champ, X, Y);
        const enemy = put(a.get("red:top"), "torun", onAlly ? X + 8 : X + d, onAlly ? Y + 8 : Y);
        const ally = put(a.get("blue:mid"), "torun", X + d, onAlly ? Y : Y + 8);
        caster.hp = ally.hp = 200;
        const snap = () => JSON.stringify([caster, enemy, ally].map((u) => [u.x, u.y, u.hp, u.statuses]));
        const before = snap();
        expect(castAbility(a.state, caster, skill, onAlly ? ally.id : enemy.id, a.hooks), `${champ}.${skill}`).toBe(true);
        a.run(3);
        if (snap() === before) nothing.push(`${champ}.${skill}`);
      }
    }
    expect(nothing.filter((s) => !INERT.includes(s))).toEqual([]);
  });
});
