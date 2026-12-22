/**
 * Player skill as pure rules: what a player's 1-99 attributes change about
 * decisions and hands. Never damage, HP, cooldowns or any `stats` field.
 *
 * Nothing here is stored: every answer follows from the state, the shot and a
 * key, so checkpoints need no new field and calls never depend on their order.
 */
import { autoResetS, comboFollowS, decisionLagS, diveSlack, mistakeBand } from "../../ai/attributes.js";
import type { PlayerAttrs } from "../../types.js";
import { abilityForChampion, isRooted, slowFraction, speedBonus } from "../combat.js";
import { FOUNTAIN } from "../map.js";
import { hasLineOfSight } from "../map/grid.js";
import { clearNavLine } from "../navigation.js";
import { hash01 } from "../rules.js";
import { MOBA_DT, type MobaChampion, type MobaState, type MobaTeam } from "../types.js";
import { isPointVisible } from "../vision.js";
import { towerThreatAt } from "./micro/movement.js";

/** [value at attribute 1, at 50, at 99]; linear in between. */
type Curve = readonly [number, number, number];

const TUNE = {
  /** Aim-point spread in units before the aim factor: base, per unit of distance, per unit/s of target speed. On a 0.5-wide line from 3 to 8 units at a target that does not dodge, 35 lands about half, 50 three in four, 60 nine in ten, 70 and up all. */
  aimSpread: { base: 0.15, perUnit: 0.09, perSpeed: 0.17 },
  /** How aim scales that spread: ((100 - aim) / 50) ^ this. 1 at 50, 0.16 at 85, 1.5 at 35. */
  aimPower: 1.5,
  /** Seconds from seeing a shot to moving. Measured on 0.5-wide, 7-to-8-long line skills that would hit: 20 dodges about 4%, 50 about 25%, 85 about 66%, 99 about 84%. */
  reactS: [0.78, 0.58, 0.39] as Curve,
  /** Seconds before following a group, engage or peel call: from "one fight late" to almost at once. */
  followS: [2.0, 1.0, 0.2] as Curve,
  /** Largest spacing misjudgement in units: about one melee reach at worst, a body width at 50. */
  spacingU: [1.2, 0.6, 0.05] as Curve,
  /** Half-width a line shot hits at least, as combat.ts `inLine` has it today. */
  minHitHalfWidth: 0.65,
  /** How far past the edge a sidestep ends, so it does not stop exactly on it. */
  exitMargin: 0.1,
  /** Radius of a circle skill the kit gives none, as combat.ts has it today. */
  circleRadius: { circle_self: 2.5, other: 2 },
  /** Line skill speed when the kit names none (task 8). */
  lineSpeed: 16,
};

/** A shot in flight, as far as these rules read it. 10b replaces this with the real type. */
export interface ShotProjectile {
  team: MobaTeam;
  sourceId: string;
  champ: string | null;
  kind: "skill" | "attack" | "tower" | "minion";
  skill: "Q" | "W" | "R" | null;
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  width: number;
  remaining: number;
  targetId: string | null;
}

/** A cast in windup (or a circle waiting to land). 10b replaces this with the real type. */
export interface ShotCast {
  sourceId: string;
  skill: "Q" | "W" | "R";
  aimX: number;
  aimY: number;
  releaseAt: number;
}

type Point = { x: number; y: number };
type Skill = "Q" | "W" | "R";
type ShotState = MobaState & { projectiles?: ShotProjectile[]; pendingCasts?: ShotCast[] };
type Player = MobaChampion & { attrs?: PlayerAttrs };

export interface SkillKey {
  seed: number;
  /** Champion id. Only the role part is hashed, so mirrored champions roll alike. */
  id: string;
  tick: number;
  /** Left out for rolls that belong to no skill: spacing and misjudgement. */
  skill?: Skill;
}

const ATTRS = ["aim", "reflexes", "execution", "decision", "positioning", "teamwork"] as const;
const SKILLS: readonly string[] = ["Q", "W", "R"];
const ROLES: readonly string[] = ["top", "jungle", "mid", "adc", "support"];

export function playerAttrs(input: readonly PlayerAttrs[] | undefined, slot: number): PlayerAttrs {
  const out = {} as PlayerAttrs;
  for (const key of ATTRS) {
    const v = input?.[slot]?.[key];
    out[key] = typeof v === "number" && !Number.isNaN(v) ? Math.max(1, Math.min(99, v)) : 50;
  }
  return out;
}

function curve([low, mid, high]: Curve, attr: number): number {
  return attr < 50 ? low + ((mid - low) * (attr - 1)) / 49 : mid + ((high - mid) * (attr - 50)) / 49;
}

const roleIndex = (id: string): number => ROLES.indexOf(id.slice(id.indexOf(":") + 1));

/** Which way "left" is for a team: the map mirror flips handedness and swaps the teams. */
const turnOf = (team: MobaTeam): number => (team === "blue" ? 1 : -1);

function roll(key: SkillKey, salt: number): number {
  return hash01(key.seed, key.tick, roleIndex(key.id) * 4 + SKILLS.indexOf(key.skill ?? ""), salt);
}

/** Offset to add to a skillshot's aim point. `targetSpeed` is units per second. */
export function aimOffset(aim: number, from: Point, to: Point, targetSpeed: number, key: SkillKey): Point {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const turn = turnOf(key.id.startsWith("red") ? "red" : "blue");
  const ux = dist > 1e-9 ? (to.x - from.x) / dist : turn;
  const uy = dist > 1e-9 ? (to.y - from.y) / dist : 0;
  const { base, perUnit, perSpeed } = TUNE.aimSpread;
  const spread = (base + perUnit * dist + perSpeed * targetSpeed) * ((100 - aim) / 50) ** TUNE.aimPower;
  // Uniform over a disc, so no direction is preferred.
  const r = spread * Math.sqrt(roll(key, 1));
  const angle = 2 * Math.PI * roll(key, 2);
  const along = r * Math.cos(angle);
  const across = r * Math.sin(angle) * turn;
  return { x: ux * along - uy * across, y: uy * along + ux * across };
}

/**
 * The tick from which a player may act on something first visible at `seenTick`.
 * Not Arena's `reactionDelayS`: its 0.7 s at 50 outlasts a whole MOBA shot.
 * `dither` in [0,1) spreads the delay between whole ticks; 0.5 rounds.
 */
export function reactionTick(seenTick: number, reflexes: number, dither = 0.5): number {
  return seenTick + Math.max(1, Math.floor(curve(TUNE.reactS, reflexes) / MOBA_DT + dither));
}

/** Seconds between two casts of a sequence (Arena's combo follow-up). */
export const castGapS: (execution: number) => number = comboFollowS;
/** Seconds after an attack before the next action (Arena's attack reset). */
export const afterAttackS: (execution: number) => number = autoResetS;
/** Seconds a decision stands before it is judged again. */
export const decisionHoldS: (decision: number) => number = decisionLagS;
/** How much extra risk a dive is allowed on a poorly placed player's read (Arena's). */
export const diveRiskSlack: (positioning: number) => number = diveSlack;

/** Relative error on a trade or dive estimate: multiply the estimate by 1 + this. */
export function misjudge(decision: number, key: SkillKey): number {
  return mistakeBand(decision) * (2 * roll(key, 3) - 1);
}

/** Units to add to the intended spacing distance. Hold `key.tick` for a while, or it jitters. */
export function spacingError(positioning: number, key: SkillKey): number {
  return curve(TUNE.spacingU, positioning) * (2 * roll(key, 4) - 1);
}

/** Seconds before following a group, engage or peel call. */
export function followDelayS(teamwork: number): number {
  return curve(TUNE.followS, teamwork);
}

interface Threat {
  /** Seconds until it hits. */
  eta: number;
  /** Ways out, best first. */
  exits: Point[];
  /** First tick the team could see it. */
  seenTick: number;
  dither: number;
  /** Equal arrival times must not fall back to array order. */
  order: string;
}

const tickAt = (t: number): number => Math.ceil(t / MOBA_DT - 1e-6);

/** Per victim, caster, skill and aim (line direction or circle centre): the same from windup to impact. x + y survives the mirror. */
function ditherFor(state: MobaState, c: Player, sourceId: string, skill: Skill, v: Point): number {
  const who = roleIndex(c.id) * 32 + roleIndex(sourceId) * 4 + SKILLS.indexOf(skill);
  return hash01(state.seed, who, Math.round((v.x + v.y) * 50));
}

/** Both sidesteps out of a straight shot from `o` along the unit vector `u`, the shorter first. */
function lineExits(c: Player, o: Point, u: Point, reach: number, halfWidth: number): { along: number; exits: Point[] } | null {
  const along = (c.x - o.x) * u.x + (c.y - o.y) * u.y;
  const perp = (c.y - o.y) * u.x - (c.x - o.x) * u.y;
  const clear = halfWidth + TUNE.exitMargin;
  if (along < 0 || along > reach || Math.abs(perp) >= clear) return null;
  // Stepping out only widens `perp` on the chosen side, so the next tick picks it again.
  const near = Math.abs(perp) > 1e-6 ? Math.sign(perp) : turnOf(c.team);
  const exits = [near, -near].map((side) => {
    const step = side * (clear - side * perp);
    return { x: c.x - u.y * step, y: c.y + u.x * step };
  });
  return { along, exits };
}

/** Ways out of a circle: straight out, then fixed points on the rim, nearest first. */
function circleExits(c: Player, centre: Point, caster: Point, radius: number): Point[] {
  const out = radius + TUNE.exitMargin;
  const d = Math.hypot(c.x - centre.x, c.y - centre.y);
  let ax = centre.x - caster.x;
  let ay = centre.y - caster.y;
  if (Math.hypot(ax, ay) < 1e-6) {
    ax = FOUNTAIN[c.team].x - centre.x;
    ay = FOUNTAIN[c.team].y - centre.y;
  }
  // The rim points do not move with the champion, so a detour round a wall keeps its side.
  const base = Math.atan2(ay, ax);
  const rim = [0, 1, -1, 2, -2, 3, -3, 4].map((k) => {
    const a = base + (k * turnOf(c.team) * Math.PI) / 4;
    return { x: centre.x + Math.cos(a) * out, y: centre.y + Math.sin(a) * out };
  });
  const gap = (p: Point) => Math.round(Math.hypot(p.x - c.x, p.y - c.y) * 1e6);
  rim.sort((a, b) => gap(a) - gap(b));
  if (d < 1e-6) return rim;
  return [{ x: centre.x + ((c.x - centre.x) / d) * out, y: centre.y + ((c.y - centre.y) / d) * out }, ...rim];
}

function projectileThreat(state: MobaState, c: Player, p: ShotProjectile): Threat | null {
  if (p.team === c.team || p.kind !== "skill" || p.targetId !== null || !p.skill || !p.champ) return null;
  const ab = abilityForChampion(p.champ, p.skill);
  const line = lineExits(c, p, { x: p.dx, y: p.dy }, p.remaining, Math.max(TUNE.minHitHalfWidth, p.width / 2));
  if (!ab || !line) return null;
  if (!isPointVisible(state, c.team, p.x, p.y) || !hasLineOfSight(p.x, p.y, c.x, c.y)) return null;
  const travelled = Math.max(0, (ab.length ?? ab.range) - p.remaining);
  const releaseT = state.t - travelled / p.speed;
  const source = state.champions.find((s) => s.id === p.sourceId);
  let seenT = releaseT - ab.cast_s;
  if (!source?.alive || !isPointVisible(state, c.team, source.x, source.y)) {
    // Fired from fog: seen from the first point of its path the team can see now.
    let d = 0;
    while (d < travelled && !isPointVisible(state, c.team, p.x - p.dx * (travelled - d), p.y - p.dy * (travelled - d))) {
      d += p.speed * MOBA_DT;
    }
    seenT = releaseT + Math.min(d, travelled) / p.speed;
  }
  return {
    eta: line.along / p.speed,
    exits: line.exits,
    seenTick: tickAt(seenT),
    dither: ditherFor(state, c, p.sourceId, p.skill, { x: p.dx, y: p.dy }),
    order: `${p.sourceId}${p.skill}`,
  };
}

// ponytail: a windup or telegraph now in view counts as seen since the cast began; a seen-at field on the cast if that shows.
function castThreat(state: MobaState, c: Player, cast: ShotCast): Threat | null {
  const source = state.champions.find((s) => s.id === cast.sourceId);
  if (!source || source.team === c.team) return null;
  const ab = abilityForChampion(source.champ, cast.skill);
  if (!ab) return null;
  // A heal or shield circle is nothing to step out of.
  if (!(ab.damage && ab.damage !== "none") && !ab.cc && !ab.slow) return null;
  const shared = {
    seenTick: tickAt(cast.releaseAt - ab.cast_s),
    order: `${cast.sourceId}${cast.skill}`,
  };
  const aim = { x: cast.aimX, y: cast.aimY };

  if (ab.shape === "line") {
    const d = Math.hypot(aim.x - source.x, aim.y - source.y);
    if (d < 1e-6) return null;
    const u = { x: (aim.x - source.x) / d, y: (aim.y - source.y) / d };
    const speed = ab.ballistic_missile?.speed ?? ab.tidal_wave?.speed ?? TUNE.lineSpeed;
    const line = lineExits(c, source, u, ab.length ?? ab.range, Math.max(TUNE.minHitHalfWidth, (ab.width ?? 1) / 2));
    if (!line || !isPointVisible(state, c.team, source.x, source.y)) return null;
    if (!hasLineOfSight(source.x, source.y, c.x, c.y)) return null;
    return {
      ...shared,
      eta: cast.releaseAt - state.t + line.along / speed,
      exits: line.exits,
      dither: ditherFor(state, c, cast.sourceId, cast.skill, u),
    };
  }

  if (ab.shape !== "circle_point" && ab.shape !== "circle_target" && ab.shape !== "circle_self" && ab.shape !== "circle_ally") return null;
  const centre = ab.shape === "circle_self" ? source : aim;
  const radius = ab.radius || (ab.shape === "circle_self" ? TUNE.circleRadius.circle_self : TUNE.circleRadius.other);
  if (Math.hypot(c.x - centre.x, c.y - centre.y) >= radius + TUNE.exitMargin) return null;
  if (!isPointVisible(state, c.team, centre.x, centre.y)) return null;
  return {
    ...shared,
    eta: cast.releaseAt + (ab.land_delay_s ?? 0) - state.t,
    exits: circleExits(c, centre, source, radius),
    dither: ditherFor(state, c, cast.sourceId, cast.skill, centre),
  };
}

/** Where to step to avoid the most urgent shot that can still be avoided, or null. */
export function dodgePlan(state: ShotState, c: Player): Point | null {
  if (!c.alive || isRooted(c, state.t)) return null;
  const threats: Threat[] = [];
  for (const p of state.projectiles ?? []) {
    const threat = projectileThreat(state, c, p);
    if (threat) threats.push(threat);
  }
  for (const cast of state.pendingCasts ?? []) {
    const threat = castThreat(state, c, cast);
    if (threat) threats.push(threat);
  }
  if (threats.length === 0) return null;
  threats.sort((a, b) => a.eta - b.eta || (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));

  const speed = c.stats.ms * (1 - slowFraction(c, state.t)) * (1 + speedBonus(c, state.t));
  // A champion still casting cannot step until the cast ends.
  const locked = Math.max(0, c.castLockUntil - state.t);
  const reflexes = c.attrs?.reflexes ?? 50;
  // ponytail: one shot at a time, so a step may end inside a second one; score exits against all threats if that shows.
  for (const threat of threats) {
    if (state.tick < reactionTick(threat.seenTick, reflexes, threat.dither)) continue;
    const reach = tickAt(threat.eta - locked) * speed * MOBA_DT;
    const open = threat.exits.filter((p) => clearNavLine(c.x, c.y, p.x, p.y));
    // An enemy tower's range only when no open way avoids it.
    const safe = open.filter((p) => !towerThreatAt(state, c.team, p.x, p.y).unsafe);
    const exit = (safe.length > 0 ? safe : open).find((p) => Math.hypot(p.x - c.x, p.y - c.y) <= reach + 1e-9);
    if (exit) return exit;
  }
  return null;
}
