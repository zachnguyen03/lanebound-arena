import { describe, expect, it } from "vitest";
import {
  afterAttackS,
  aimOffset,
  castGapS,
  decisionHoldS,
  diveRiskSlack,
  dodgePlan,
  followDelayS,
  misjudge,
  playerAttrs,
  reactionTick,
  spacingError,
  type ShotCast,
  type ShotProjectile,
  type SkillKey,
} from "../sim/moba/ai/skill.js";
import { createInitialState, defaultMobaConfig, isNavWalkable, lanePoint, type MobaChampion, type MobaState } from "../sim/moba/index.js";
import { clearNavLine } from "../sim/moba/navigation.js";
import { towerThreatAt } from "../sim/moba/ai/micro/movement.js";
import type { PlayerAttrs } from "../sim/types.js";

type Point = { x: number; y: number };
type Team = "blue" | "red";
type State = MobaState & { projectiles: ShotProjectile[]; pendingCasts: ShotCast[] };
type Player = MobaChampion & { attrs?: PlayerAttrs };

const mirror = (p: Point): Point => ({ x: p.y, y: p.x });
const gap = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const other = (team: Team): Team => (team === "blue" ? "red" : "blue");
const attrs = (value: number): PlayerAttrs => playerAttrs([{ aim: value, reflexes: value, execution: value, decision: value, positioning: value, teamwork: value }], 0);

/** Open ground on the blue side of the river, and the way a shot from the red side flies there. */
const HOME = lanePoint("mid", 0.4);
const DOWN = { x: -Math.SQRT1_2, y: Math.SQRT1_2 };

interface Setup {
  team?: Team;
  at?: Point;
  u?: Point;
  reflexes?: number;
  /** Units the victim stands to the left of the shot's line. */
  off?: number;
  /** Distance from the shot's origin, and how far it has flown. */
  from?: number;
  flown?: number;
}

/** A victim at `at` and an enemy caster `from` units up the line, at tick 100. */
function scene(o: Setup = {}) {
  const team = o.team ?? "blue";
  const at = o.at ?? HOME;
  const u = o.u ?? DOWN;
  const state = createInitialState(defaultMobaConfig(7)) as State;
  state.tick = 100;
  state.t = 10;
  state.projectiles = [];
  state.pendingCasts = [];
  const find = (id: string): Player => state.champions.find((c) => c.id === id)!;
  const victim = find(`${team}:mid`);
  const caster = find(`${other(team)}:adc`);
  victim.x = at.x;
  victim.y = at.y;
  victim.attrs = attrs(o.reflexes ?? 90);
  // Left of `u` is (-u.y, u.x): the victim stands `off` to that side.
  const off = o.off ?? 0;
  const from = o.from ?? 7;
  caster.x = at.x - u.x * from + u.y * off;
  caster.y = at.y - u.y * from - u.x * off;
  return { state, victim, caster, u, from };
}

/** Huntress Q: a 0.5-wide, 8-long line with a 0.33 s windup. */
function flying(o: Setup = {}) {
  const s = scene(o);
  const flown = o.flown ?? 3.2;
  s.state.projectiles.push({
    team: s.caster.team,
    sourceId: s.caster.id,
    champ: "huntress",
    kind: "skill",
    skill: "Q",
    x: s.caster.x + s.u.x * flown,
    y: s.caster.y + s.u.y * flown,
    dx: s.u.x,
    dy: s.u.y,
    speed: 16,
    width: 0.5,
    remaining: 8 - flown,
    targetId: null,
  });
  return s;
}

/** Isra's circle on `centre`: radius 1.4, lands 1 s after release. */
function circle(o: Setup & { releaseIn?: number; champ?: string; skill?: "Q" | "W" } = {}) {
  const s = scene({ from: 6, ...o });
  s.caster.champ = o.champ ?? "isra";
  const centre = { x: s.caster.x + s.u.x * s.from, y: s.caster.y + s.u.y * s.from };
  s.state.pendingCasts.push({ sourceId: s.caster.id, skill: o.skill ?? "Q", aimX: centre.x, aimY: centre.y, releaseAt: 10 + (o.releaseIn ?? -0.3) });
  return { ...s, centre };
}

/** No vision beyond `range`: the team's own towers would otherwise see for the victim. */
function dim(state: State, range: number): void {
  state.rules.championVision = range;
  state.rules.structureVision = 0;
}

/** Distance of a point from the shot's line, positive on the left. */
const across = (s: { caster: Point; u: Point }, p: Point): number => (p.y - s.caster.y) * s.u.x - (p.x - s.caster.x) * s.u.y;

describe("dodging a line shot", () => {
  it("sidesteps with 90 reflexes and not with 10, from the same state", () => {
    const s = flying({ off: 0.2 });
    const step = dodgePlan(s.state, s.victim)!;
    expect(across(s, step)).toBeCloseTo(0.75, 6);
    // Straight sideways, the shorter way.
    expect(gap(step, s.victim)).toBeCloseTo(0.55, 6);
    s.victim.attrs = attrs(10);
    expect(dodgePlan(s.state, s.victim)).toBeNull();
  });

  it("is null when nothing threatens or nothing can be done", () => {
    const planWith = (change: (s: ReturnType<typeof flying>) => void, o: Setup = {}) => {
      const s = flying(o);
      change(s);
      return dodgePlan(s.state, s.victim);
    };
    expect(planWith(() => undefined)).not.toBeNull();
    expect(planWith((s) => (s.state.projectiles = []))).toBeNull();
    expect(planWith((s) => (s.state.projectiles[0]!.team = s.victim.team))).toBeNull();
    expect(planWith((s) => (s.state.projectiles[0]!.targetId = s.victim.id))).toBeNull();
    expect(planWith((s) => (s.state.projectiles[0]!.kind = "attack"))).toBeNull();
    // Passing wide, already past, and out of range.
    expect(planWith(() => undefined, { off: 0.8 })).toBeNull();
    expect(planWith(() => undefined, { flown: 7.5 })).toBeNull();
    expect(planWith((s) => (s.state.projectiles[0]!.remaining = 2))).toBeNull();
    // No time to get out.
    expect(planWith(() => undefined, { flown: 5.5 })).toBeNull();
    expect(planWith((s) => (s.victim.castLockUntil = s.state.t + 1))).toBeNull();
    expect(planWith((s) => s.victim.statuses.push({ kind: "slow", until: 11, value: 0.6 }))).toBeNull();
    expect(planWith((s) => s.victim.statuses.push({ kind: "root", until: 11, value: 0 }))).toBeNull();
    expect(planWith((s) => s.victim.statuses.push({ kind: "stun", until: 11, value: 0 }))).toBeNull();
    expect(planWith((s) => (s.victim.alive = false))).toBeNull();
    // Its team cannot see the shot.
    expect(planWith((s) => dim(s.state, 2))).toBeNull();
  });

  it("ignores a shot it cannot see, even with the caster in view", () => {
    const s = flying({ reflexes: 99 });
    const scout = s.state.champions.find((c) => c.id === "blue:top")!;
    scout.x = s.caster.x;
    scout.y = s.caster.y;
    expect(dodgePlan(s.state, s.victim)).not.toBeNull();
    dim(s.state, 2);
    expect(dodgePlan(s.state, s.victim)).toBeNull();
  });

  it("ignores a shot still in windup that points away", () => {
    const s = scene({ off: 0.2, reflexes: 99 });
    s.caster.champ = "huntress";
    // Long since reacted, so only the geometry can say no.
    s.state.tick = 200;
    const cast = (sign: number) => ({
      sourceId: s.caster.id,
      skill: "Q" as const,
      aimX: s.caster.x + sign * s.u.x * 7,
      aimY: s.caster.y + sign * s.u.y * 7,
      releaseAt: 10.3,
    });
    s.state.pendingCasts = [cast(1)];
    expect(dodgePlan(s.state, s.victim)).not.toBeNull();
    s.state.pendingCasts = [cast(-1)];
    s.victim.x = s.caster.x + s.u.x;
    s.victim.y = s.caster.y + s.u.y;
    expect(dodgePlan(s.state, s.victim)).toBeNull();
  });

  it("counts a shot from fog only from when it came into view", () => {
    const s = flying({ reflexes: 99 });
    expect(dodgePlan(s.state, s.victim)).not.toBeNull();
    // The shot is in view now, its caster and the path behind it are not.
    dim(s.state, 4.5);
    expect(dodgePlan(s.state, s.victim)).toBeNull();
    s.state.tick += 1;
    expect(dodgePlan(s.state, s.victim)).toBeNull();
  });

  it("takes the longer way round a wall", () => {
    // The first open spot whose short sidestep runs into a wall while the long one does not.
    const offset = (p: Point, d: number): Point => ({ x: p.x - DOWN.y * d, y: p.y + DOWN.x * d });
    let spot: Point | undefined;
    for (let x = 8; x < 56 && !spot; x += 0.25) {
      for (let y = 8; y < 56 && !spot; y += 0.25) {
        const p = { x, y };
        if (!isNavWalkable(x, y) || clearNavLine(x, y, offset(p, 0.55).x, offset(p, 0.55).y)) continue;
        const long = offset(p, -0.95);
        if (!clearNavLine(x, y, long.x, long.y)) continue;
        const s = flying({ at: p, off: 0.2, flown: 1.6, reflexes: 99 });
        const step = dodgePlan(s.state, s.victim);
        if (step) spot = p;
      }
    }
    expect(spot).toBeDefined();
    const s = flying({ at: spot, off: 0.2, flown: 1.6, reflexes: 99 });
    const step = dodgePlan(s.state, s.victim)!;
    expect(across(s, step)).toBeCloseTo(-0.75, 6);
    expect(clearNavLine(s.victim.x, s.victim.y, step.x, step.y)).toBe(true);
  });

  it("keeps out of an enemy tower's range when the other side is open", () => {
    const tower = { x: 42.496, y: 21.504 };
    // 8 units out from the red mid inner tower, with the short side toward it.
    const toTower = { x: -Math.sqrt(0.75), y: 0.5 };
    const at = { x: tower.x - toTower.x * 8, y: tower.y - toTower.y * 8 };
    const u = { x: toTower.y, y: -toTower.x };
    const o: Setup = { at, u, off: 0.2, flown: 1.6, from: 7.8, reflexes: 99 };
    const s = flying(o);
    const step = dodgePlan(s.state, s.victim)!;
    expect(across(s, step)).toBeCloseTo(-0.75, 6);
    expect(towerThreatAt(s.state, "blue", step.x, step.y).unsafe).toBe(false);
    // Without the tower the short side is taken.
    s.state.structures = s.state.structures.filter((t) => t.team === "blue");
    expect(across(s, dodgePlan(s.state, s.victim)!)).toBeCloseTo(0.75, 6);
    // Too late for the safe side: it takes the hit rather than the tower.
    const late = flying({ ...o, flown: 3.2 });
    expect(dodgePlan(late.state, late.victim)).toBeNull();
  });

  it("holds its side from the windup to the end of the flight", () => {
    for (const off of [0, 0.15, -0.15]) {
      const s = scene({ off, reflexes: 85 });
      s.state.pendingCasts.push({ sourceId: s.caster.id, skill: "Q", aimX: s.victim.x + s.u.y * off, aimY: s.victim.y - s.u.x * off, releaseAt: 10.33 });
      s.caster.champ = "huntress";
      const sides: number[] = [];
      let flown = 0;
      for (let k = 0; k < 14; k++) {
        s.state.tick = 100 + k;
        s.state.t = s.state.tick / 10;
        if (s.state.t >= 10.33) {
          s.state.pendingCasts = [];
          flown += 1.6;
          const p = flying({ off, reflexes: 85, flown }).state.projectiles[0]!;
          s.state.projectiles = flown < 8 ? [p] : [];
        }
        const step = dodgePlan(s.state, s.victim);
        if (!step) continue;
        sides.push(Math.sign(across(s, step)));
        const d = gap(step, s.victim);
        const move = Math.min(d, s.victim.stats.ms * 0.1);
        s.victim.x += ((step.x - s.victim.x) / d) * move;
        s.victim.y += ((step.y - s.victim.y) / d) * move;
      }
      expect(sides.length).toBeGreaterThan(1);
      expect(new Set(sides).size).toBe(1);
      expect(Math.abs(across(s, s.victim))).toBeGreaterThan(0.65);
      // A dead-centre shot is broken by team, anything else by the near side.
      expect(sides[0]).toBe(off === 0 ? 1 : Math.sign(off));
    }
  });

  it("answers the same whatever order the shots are listed in", () => {
    const s = circle();
    s.state.champions.find((c) => c.id === "red:mid")!.champ = "isra";
    const first = s.state.pendingCasts[0]!;
    s.victim.x += 0.5;
    s.state.pendingCasts.push({ ...first, sourceId: "red:mid", aimX: first.aimX + 1 });
    const step = dodgePlan(s.state, s.victim);
    s.state.pendingCasts.reverse();
    expect(dodgePlan(s.state, s.victim)).toEqual(step);
    expect(step).not.toBeNull();
  });
});

describe("dodging a telegraphed circle", () => {
  it("walks straight out of it", () => {
    const s = circle({ off: 0 });
    s.victim.x += 0.6;
    const step = dodgePlan(s.state, s.victim)!;
    expect(step.x).toBeCloseTo(s.centre.x + 1.5, 6);
    expect(step.y).toBeCloseTo(s.centre.y, 6);
  });

  it("is null before the reaction, too late, unseen, outside, or for a circle that only helps", () => {
    const plan = (s: ReturnType<typeof circle>) => dodgePlan(s.state, s.victim);
    expect(plan(circle())).not.toBeNull();
    // Just begun.
    expect(plan(circle({ releaseIn: 0.3 }))).toBeNull();
    // About to land.
    expect(plan(circle({ releaseIn: -0.9 }))).toBeNull();
    const unseen = circle();
    unseen.victim.x += 1.2;
    dim(unseen.state, 1);
    expect(plan(unseen)).toBeNull();
    const outside = circle();
    outside.victim.x += 2;
    expect(plan(outside)).toBeNull();
    // Torun W shields allies and hurts nobody. Long since reacted, so only that can say no.
    const late = (o: Parameters<typeof circle>[0]) => {
      const s = circle({ releaseIn: 0.8, ...o });
      s.state.tick = 200;
      return plan(s);
    };
    expect(late({})).not.toBeNull();
    expect(late({ champ: "torun", skill: "W" })).toBeNull();
  });

  it("goes another way when straight out is a wall, and holds it", () => {
    // Search for a spot where the straight way out of the circle is blocked.
    let found: Point | undefined;
    for (let x = 8; x < 56 && !found; x += 0.25) {
      for (let y = 8; y < 56 && !found; y += 0.25) {
        if (!isNavWalkable(x, y) || !isNavWalkable(x + 0.5, y)) continue;
        if (clearNavLine(x + 0.5, y, x + 1.5, y)) continue;
        const s = circle({ at: { x, y } });
        s.victim.x += 0.5;
        const step = dodgePlan(s.state, s.victim);
        if (step && Math.abs(step.y - y) > 0.3) found = { x, y };
      }
    }
    expect(found).toBeDefined();
    const s = circle({ at: found });
    s.victim.x += 0.5;
    const goals: Point[] = [];
    for (let k = 0; k < 8; k++) {
      s.state.tick = 100 + k;
      s.state.t = s.state.tick / 10;
      const step = dodgePlan(s.state, s.victim);
      if (!step) break;
      expect(clearNavLine(s.victim.x, s.victim.y, step.x, step.y)).toBe(true);
      goals.push(step);
      const d = gap(step, s.victim);
      const move = Math.min(d, s.victim.stats.ms * 0.1);
      s.victim.x += ((step.x - s.victim.x) / d) * move;
      s.victim.y += ((step.y - s.victim.y) / d) * move;
    }
    expect(gap(s.victim, s.centre)).toBeGreaterThan(1.4);
    // Every goal is on the same side of the blocked straight way out, which runs east.
    expect(goals.length).toBeGreaterThan(1);
    expect(new Set(goals.map((g) => Math.sign(g.y - s.centre.y))).size).toBe(1);
  });
});

describe("mirrored dodges", () => {
  it("breaks a tie between two ways round a circle by team", () => {
    // From the centre, caster to the west, east blocked and both diagonals open. The traced walls are
    // not exact mirrors everywhere, so the spot has to be one where they are.
    const d = 1.5 * Math.SQRT1_2;
    const open = (p: Point, dx: number, dy: number): boolean => clearNavLine(p.x, p.y, p.x + dx, p.y + dy);
    let spot: Point | undefined;
    for (let x = 8; x < 56 && !spot; x += 0.25) {
      for (let y = 8; y < 56 && !spot; y += 0.25) {
        const p = { x, y };
        const q = mirror(p);
        if (!isNavWalkable(x, y) || !isNavWalkable(q.x, q.y) || open(p, 1.5, 0) || open(q, 0, 1.5)) continue;
        if (!open(p, d, d) || !open(p, d, -d) || !open(q, d, d) || !open(q, -d, d)) continue;
        const s = circle({ at: p, u: { x: 1, y: 0 } });
        if (dodgePlan(s.state, s.victim)) spot = p;
      }
    }
    expect(spot).toBeDefined();
    const blue = circle({ at: spot, u: { x: 1, y: 0 } });
    const red = circle({ team: "red", at: mirror(spot!), u: { x: 0, y: 1 } });
    const a = dodgePlan(blue.state, blue.victim)!;
    const b = dodgePlan(red.state, red.victim)!;
    expect(Math.abs(a.y - spot!.y)).toBeCloseTo(d, 6);
    expect(b.x).toBeCloseTo(a.y, 6);
    expect(b.y).toBeCloseTo(a.x, 6);
  });

  it("gives the mirrored answer for the mirrored state", () => {
    for (const make of [flying, circle]) {
      for (const off of [0, 0.2, -0.2]) {
        const blue = make({ off, reflexes: 99 });
        const red = make({ team: "red", at: mirror(HOME), u: mirror(DOWN), off: -off, reflexes: 99 });
        if (make === circle) {
          blue.victim.x += off;
          red.victim.y += off;
        }
        const a = dodgePlan(blue.state, blue.victim)!;
        const b = dodgePlan(red.state, red.victim)!;
        expect(a).not.toBeNull();
        expect(b.x).toBeCloseTo(a.y, 6);
        expect(b.y).toBeCloseTo(a.x, 6);
      }
    }
  });
});

describe("aim", () => {
  const from = { x: 20, y: 40 };
  const to = { x: 25, y: 35 };
  const keys: SkillKey[] = Array.from({ length: 200 }, (_, i) => ({ seed: 3, id: "blue:mid", tick: i * 7, skill: "Q" }));
  const errors = (aim: number, range = 1, speed = 2.8) =>
    keys.map((k) => aimOffset(aim, from, { x: from.x + (to.x - from.x) * range, y: from.y + (to.y - from.y) * range }, speed, k));
  const mean = (list: Point[]) => list.reduce((sum, e) => sum + Math.hypot(e.x, e.y), 0) / list.length;

  it("misses by less the better the aim, the closer the target and the slower it walks", () => {
    expect(mean(errors(20))).toBeGreaterThan(mean(errors(50)) * 1.5);
    expect(mean(errors(50))).toBeGreaterThan(mean(errors(80)) * 2);
    expect(mean(errors(35))).toBeGreaterThan(mean(errors(50)) * 1.3);
    expect(mean(errors(85))).toBeLessThan(0.15);
    expect(mean(errors(99))).toBeLessThan(0.01);
    expect(mean(errors(1))).toBeLessThan(3);
    expect(mean(errors(50, 1.5))).toBeGreaterThan(mean(errors(50)));
    expect(mean(errors(50, 1, 5))).toBeGreaterThan(mean(errors(50)));
  });

  it("leans no way and repeats for the same key", () => {
    const list = errors(50);
    const sum = list.reduce((s, e) => ({ x: s.x + e.x, y: s.y + e.y }), { x: 0, y: 0 });
    expect(Math.hypot(sum.x, sum.y) / list.length).toBeLessThan(mean(list) * 0.15);
    expect(errors(50)).toEqual(list);
  });

  it("is mirrored for the mirrored shot", () => {
    for (const k of keys.slice(0, 20)) {
      const a = aimOffset(40, from, to, 2.8, k);
      const b = aimOffset(40, mirror(from), mirror(to), 2.8, { ...k, id: "red:mid" });
      expect(b.x).toBeCloseTo(a.y, 9);
      expect(b.y).toBeCloseTo(a.x, 9);
    }
  });
});

describe("attributes", () => {
  it("clamps to 1-99 and reads anything missing as 50", () => {
    const flat = attrs(50);
    expect(playerAttrs(undefined, 0)).toEqual(flat);
    expect(playerAttrs([], 2)).toEqual(flat);
    expect(playerAttrs([flat], 4)).toEqual(flat);
    expect(playerAttrs([{ aim: 0, reflexes: 250, execution: Number.NaN, decision: -Infinity, positioning: 70 } as PlayerAttrs], 0)).toEqual({
      aim: 1,
      reflexes: 99,
      execution: 50,
      decision: 1,
      positioning: 70,
      teamwork: 50,
    });
  });

  it("improves every rule as the attribute rises, within sensible bounds", () => {
    const key: SkillKey = { seed: 3, id: "blue:mid", tick: 40, skill: "Q" };
    const rules: Array<[(v: number) => number, [number, number], [number, number], [number, number]]> = [
      // rule, bounds at 1, at 50, at 99
      [(v) => reactionTick(100, v) - 100, [7, 9], [5, 7], [3, 5]],
      [castGapS, [0.4, 0.5], [0.3, 0.4], [0.1, 0.15]],
      [afterAttackS, [0.25, 0.3], [0.15, 0.25], [0.05, 0.12]],
      [decisionHoldS, [1, 1.2], [0.6, 1], [0.2, 0.3]],
      [(v) => Math.abs(misjudge(v, key)), [0, 0.12], [0, 0.08], [0, 0.02]],
      [(v) => Math.abs(spacingError(v, key)), [0, 1.2], [0, 0.6], [0, 0.05]],
      [diveRiskSlack, [0.1, 0.12], [0.05, 0.1], [0, 0.02]],
      [followDelayS, [1.5, 2.5], [0.8, 1.2], [0, 0.3]],
    ];
    for (const [rule, ...bounds] of rules) {
      let last = Infinity;
      for (let v = 1; v <= 99; v++) {
        expect(rule(v)).toBeLessThanOrEqual(last);
        last = rule(v);
      }
      expect(rule(99)).toBeLessThan(rule(1));
      [1, 50, 99].forEach((v, i) => {
        expect(rule(v)).toBeGreaterThanOrEqual(bounds[i]![0]);
        expect(rule(v)).toBeLessThanOrEqual(bounds[i]![1]);
      });
    }
    // The signed errors go both ways.
    const signs = (f: (k: SkillKey) => number) => new Set(Array.from({ length: 40 }, (_, i) => Math.sign(f({ ...key, tick: i }))));
    expect(signs((k) => misjudge(50, k)).size).toBe(2);
    expect(signs((k) => spacingError(50, k)).size).toBe(2);
  });

  it("changes nothing it is given", () => {
    const s = flying({ off: 0.2 });
    s.state.pendingCasts.push(circle().state.pendingCasts[0]!);
    const input = [{ aim: 200, reflexes: 1, execution: 2, decision: 3, positioning: 4, teamwork: 5 }];
    const before = JSON.stringify([s.state, input]);
    dodgePlan(s.state, s.victim);
    playerAttrs(input, 0);
    aimOffset(50, s.caster, s.victim, 2.8, { seed: 7, id: s.caster.id, tick: 100, skill: "Q" });
    expect(JSON.stringify([s.state, input])).toBe(before);
  });
});
