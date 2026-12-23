/**
 * Player skill as pure rules: what a player's 1-99 attributes change about
 * decisions and hands. Never damage, HP, cooldowns or any `stats` field.
 *
 * Nothing here is stored: every answer follows from the state, the shot and a
 * key, so checkpoints need no new field and calls never depend on their order.
 */
import { msMult } from "../passives.js";
import { autoResetS, comboFollowS, decisionLagS, diveSlack, mistakeBand } from "../../ai/attributes.js";
import type { PlayerAttrs } from "../../types.js";
import { abilityForChampion, BODY_REACH, isRooted, LINE_SPEED, slowFraction, speedBonus } from "../combat.js";
import { FOUNTAIN } from "../map.js";
import { hasLineOfSight } from "../map/grid.js";
import { clearNavLine } from "../navigation.js";
import { hash01 } from "../rules.js";
import { MOBA_DT, type MobaChampion, type MobaPendingCast, type MobaProjectile, type MobaState, type MobaTeam } from "../types.js";
import { isPointVisible } from "../vision.js";
import { towerThreatAt } from "./micro/movement.js";

/** [value at attribute 1, at 50, at 99]; linear in between. */
type Curve = readonly [number, number, number];

const TUNE = {
  /** Aim-point spread in units before the aim factor: base, per unit of distance, per unit/s of target speed. About 1.7 at 6 units on a walking target, against a half-width of 0.65: wide enough that aim still shows at 85. */
  aimSpread: { base: 0.22, perUnit: 0.13, perSpeed: 0.26 },
  /** How aim scales that spread: ((100 - aim) / 50) ^ this. 1 at 50, 0.16 at 85, 1.5 at 35. */
  aimPower: 1.5,
  /** Seconds from seeing a shot to moving. Measured on 0.5-wide, 7-to-8-long line skills that would hit: 20 dodges about 4%, 50 about 25%, 85 about 66%, 99 about 84%. */
  reactS: [0.78, 0.58, 0.39] as Curve,
  /** Seconds before following a group, engage or peel call: from "one fight late" to almost at once. */
  followS: [2.0, 1.0, 0.2] as Curve,
  /** Largest spacing misjudgement in units: about one melee reach at worst, a body width at 50. */
  spacingU: [1.2, 0.6, 0.05] as Curve,
  /** How far past the edge a sidestep ends, so it does not stop exactly on it. */
  exitMargin: 0.1,
  /** Radius of a circle skill the kit gives none, as combat.ts has it today. */
  circleRadius: { circle_self: 2.5, other: 2 },
};

type Point = { x: number; y: number };
type Skill = "Q" | "W" | "R";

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
/** Whether the hands are still busy with the last cast, `early` seconds short of the full gap. Before a first cast they never are. */
export const afterCast = (c: MobaChampion, t: number, early = 0): boolean => c.castLockUntil > 0 && t < c.castLockUntil + castGapS(c.attrs.execution) - early;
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

/** Units the player misplaces themselves by. Each use applies it in the harmful direction. Hold `key.tick` for a while, or it jitters. */
export function spacingError(positioning: number, key: SkillKey): number {
  return curve(TUNE.spacingU, positioning) * roll(key, 4);
}

/** Seconds before following a group, engage or peel call. */
export function followDelayS(teamwork: number): number {
  return curve(TUNE.followS, teamwork);
}

/** Ticks a judgement stands: half Arena's lag, as a MOBA fight is shorter. 4 at 50, 5 at 40, 2 at 80. */
export const holdTicks = (decision: number): number => Math.max(1, Math.round(decisionHoldS(decision) / 2 / MOBA_DT));

/** True on the ticks this player looks again. The offset is rolled by role, so mirrored champions look alike. */
export function judgeDue(state: MobaState, c: MobaChampion, salt: number): boolean {
  const n = holdTicks(c.attrs.decision);
  return (state.tick + Math.floor(hash01(state.seed, roleIndex(c.id), salt) * n)) % n === 0;
}

const JUDGEMENT_TICKS = 10;

/** A roll key that stands still for `ticks`, so an error is not re-made every tick. */
const heldKey = (state: MobaState, c: MobaChampion, ticks: number): SkillKey => ({ seed: state.seed, id: c.id, tick: state.tick - (state.tick % ticks) });

/**
 * How far this player reads a fight in their own favour (above 1) or against it. Multiply our side by it, theirs by 2 minus it.
 * Held as long for everyone, so a better player's error is the same misreading, only smaller.
 */
export function judgement(state: MobaState, c: MobaChampion): number {
  return 1 + misjudge(c.attrs.decision, heldKey(state, c, JUDGEMENT_TICKS));
}

/** Units this player currently lets an enemy closer than they should. */
export function spacingShortfall(state: MobaState, c: MobaChampion): number {
  return spacingError(c.attrs.positioning, heldKey(state, c, 30));
}

/** Ticks before this player acts on a team call. */
export const followTicks = (c: MobaChampion): number => Math.round(followDelayS(c.attrs.teamwork) / MOBA_DT);

/** A shot that can hurt, reduced to what a sidestep needs. */
interface Shot {
  /** Whether it would hit a champion standing at `p`. */
  covers(p: Point): boolean;
  /** Seconds until it arrives abreast of `p`. */
  when(p: Point): number;
  /** Ways out for a champion it covers, best first. */
  exits(): Point[];
  /** First tick the team could see it, or null while it cannot. */
  seen(): number | null;
  dither(): number;
  /** Equal arrival times must not fall back to array order. */
  order(): string;
}

const tickAt = (t: number): number => Math.ceil(t / MOBA_DT - 1e-6);

/** Per victim, caster, skill and aim (line direction or circle centre): the same from windup to impact. x + y survives the mirror. */
function ditherFor(state: MobaState, c: MobaChampion, sourceId: string, skill: Skill, v: Point): number {
  const who = roleIndex(c.id) * 32 + roleIndex(sourceId) * 4 + SKILLS.indexOf(skill);
  return hash01(state.seed, who, Math.round((v.x + v.y) * 50));
}

/** A straight shot from `o` along the unit vector `u`, `delay` seconds from setting off. */
function lineShape(c: MobaChampion, o: Point, u: Point, length: number, halfWidth: number, speed: number, delay: number): Pick<Shot, "covers" | "when" | "exits"> {
  const clear = halfWidth + TUNE.exitMargin;
  const along = (p: Point): number => (p.x - o.x) * u.x + (p.y - o.y) * u.y;
  const perp = (p: Point): number => (p.y - o.y) * u.x - (p.x - o.x) * u.y;
  return {
    covers(p: Point): boolean {
      const a = along(p);
      // The last test is the wall that stops the shot short.
      return a >= 0 && a <= length && Math.abs(perp(p)) < clear - 1e-6 && hasLineOfSight(o.x, o.y, o.x + u.x * a, o.y + u.y * a);
    },
    when: (p: Point): number => delay + along(p) / speed,
    /** Both sidesteps, the shorter first. */
    exits(): Point[] {
      // Stepping out only widens `perp` on the chosen side, so the next tick picks it again.
      const off = perp(c);
      const near = Math.abs(off) > 1e-6 ? Math.sign(off) : turnOf(c.team);
      return [near, -near].map((side) => {
        const step = side * (clear - side * off);
        return { x: c.x - u.y * step, y: c.y + u.x * step };
      });
    },
  };
}

/** Ways out of a circle: straight out, then fixed points on the rim, nearest first. */
function circleExits(c: MobaChampion, centre: Point, radius: number): Point[] {
  const out = radius + TUNE.exitMargin;
  const d = Math.hypot(c.x - centre.x, c.y - centre.y);
  // The rim starts toward the own fountain: known to the team, and it moves with nobody, so a detour keeps its side.
  const base = Math.atan2(FOUNTAIN[c.team].y - centre.y, FOUNTAIN[c.team].x - centre.x);
  const rim = [0, 1, -1, 2, -2, 3, -3, 4].map((k) => {
    const a = base + (k * turnOf(c.team) * Math.PI) / 4;
    return { x: centre.x + Math.cos(a) * out, y: centre.y + Math.sin(a) * out };
  });
  const gap = (p: Point) => Math.round(Math.hypot(p.x - c.x, p.y - c.y) * 1e6);
  rim.sort((a, b) => gap(a) - gap(b));
  if (d < 1e-6) return rim;
  return [{ x: centre.x + ((c.x - centre.x) / d) * out, y: centre.y + ((c.y - centre.y) / d) * out }, ...rim];
}

function projectileShot(state: MobaState, c: MobaChampion, p: MobaProjectile): Shot | null {
  if (p.team === c.team || p.kind !== "skill" || p.targetId !== null || !p.skill || !p.champ || p.hitIds.includes(c.id)) return null;
  const { champ, skill } = p;
  const u = { x: p.dx, y: p.dy };
  // Named one by one: spreading the shape costs more than every other test on a shot that misses.
  const { covers, when, exits } = lineShape(c, p, u, p.remaining, Math.max(BODY_REACH, p.width / 2), p.speed, 0);
  return {
    covers,
    when,
    exits,
    seen() {
      const ab = abilityForChampion(champ, skill);
      const sees = (back: number): boolean => isPointVisible(state, c.team, p.x - u.x * back, p.y - u.y * back);
      if (!ab || !sees(0)) return null;
      const travelled = Math.max(0, (ab.length ?? ab.range) - p.remaining);
      // Seen from the first point of its path the team can see now. Where it set off stands for the windup.
      // Not the caster's place today: dying or walking off must not make the player forget the shot.
      let d = 0;
      while (d < travelled && !sees(travelled - d)) d += p.speed * MOBA_DT;
      const releaseT = state.t - travelled / p.speed;
      return tickAt(d === 0 ? releaseT - ab.cast_s : releaseT + Math.min(d, travelled) / p.speed);
    },
    dither: () => ditherFor(state, c, p.sourceId, skill, u),
    order: () => `${p.sourceId}${skill}`,
  };
}

// ponytail: a windup or telegraph now in view counts as seen since the cast began; a seen-at field on the cast if that shows.
function castShot(state: MobaState, c: MobaChampion, cast: MobaPendingCast): Shot | null {
  if (cast.team === c.team) return null;
  const ab = abilityForChampion(cast.champ, cast.skill);
  // A heal or shield circle is nothing to step out of.
  if (!ab || (!(ab.damage && ab.damage !== "none") && !ab.cc && !ab.slow)) return null;
  const seenAt = (p: Point): number | null => (isPointVisible(state, c.team, p.x, p.y) ? tickAt(cast.startedAt) : null);
  const order = (): string => `${cast.sourceId}${cast.skill}`;
  const aim = { x: cast.aimX, y: cast.aimY };

  if (ab.shape === "line") {
    const source = state.champions.find((s) => s.id === cast.sourceId);
    if (!source) return null;
    const d = Math.hypot(aim.x - source.x, aim.y - source.y);
    if (d < 1e-6) return null;
    const u = { x: (aim.x - source.x) / d, y: (aim.y - source.y) / d };
    const speed = ab.ballistic_missile?.speed ?? ab.tidal_wave?.speed ?? LINE_SPEED;
    const halfWidth = Math.max(BODY_REACH, (ab.width ?? 1) / 2);
    const { covers, when, exits } = lineShape(c, source, u, ab.length ?? ab.range, halfWidth, speed, cast.releaseAt - state.t);
    return {
      covers,
      when,
      exits,
      seen: () => seenAt(source),
      dither: () => ditherFor(state, c, cast.sourceId, cast.skill, u),
      order,
    };
  }

  if (ab.shape !== "circle_point" && ab.shape !== "circle_target" && ab.shape !== "circle_self" && ab.shape !== "circle_ally") return null;
  // Every circle, a self circle too, sits on the aim point stored at windup start.
  const radius = ab.radius || (ab.shape === "circle_self" ? TUNE.circleRadius.circle_self : TUNE.circleRadius.other);
  return {
    covers: (p) => Math.hypot(p.x - aim.x, p.y - aim.y) < radius + TUNE.exitMargin - 1e-6,
    when: () => cast.landAt - state.t,
    exits: () => circleExits(c, aim, radius),
    seen: () => seenAt(aim),
    dither: () => ditherFor(state, c, cast.sourceId, cast.skill, aim),
    order,
  };
}

/** Every enemy shot in flight or winding up that could hurt `c`. */
function threats(state: MobaState, c: MobaChampion): Shot[] {
  const shots: Shot[] = [];
  for (const p of state.projectiles) {
    const shot = projectileShot(state, c, p);
    if (shot) shots.push(shot);
  }
  for (const cast of state.pendingCasts) {
    const shot = castShot(state, c, cast);
    if (shot) shots.push(shot);
  }
  return shots;
}

/** Whether the player has seen the shot long enough ago to act on it. */
function hasNoticed(state: MobaState, c: MobaChampion, shot: Shot): boolean {
  const seen = shot.seen();
  return seen !== null && state.tick >= reactionTick(seen, c.attrs.reflexes, shot.dither());
}

/** Whether repeating the step to `p`, no farther than the goal is, leaves the shot's path again before the shot is there. */
function through(c: MobaChampion, p: Point, s: Shot, goal: Point): boolean {
  const last = Math.hypot(goal.x - c.x, goal.y - c.y) / (Math.hypot(p.x - c.x, p.y - c.y) || 1);
  for (let k = 2; k * MOBA_DT < s.when(p); k++) {
    const n = Math.min(k, last);
    if (!s.covers({ x: c.x + (p.x - c.x) * n, y: c.y + (p.y - c.y) * n })) return true;
    if (k >= last) break;
  }
  return false;
}

/**
 * Whether a step to `p` would walk into a shot the player has noticed and is not in now; null when nothing is coming.
 * A shot the champion, walking on that way, is through before it arrives does not count.
 */
export function entersShot(state: MobaState, c: MobaChampion): ((p: Point, goal: Point) => boolean) | null {
  const shots = threats(state, c);
  if (shots.length === 0) return null;
  return (p, goal) => shots.some((s) => s.covers(p) && !s.covers(c) && !through(c, p, s, goal) && hasNoticed(state, c, s));
}

/** Where to step to avoid the most urgent shot that can still be avoided, or null. */
export function dodgePlan(state: MobaState, c: MobaChampion): Point | null {
  if (!c.alive || isRooted(c, state.t)) return null;
  const shots = threats(state, c);
  // Geometry first: sight costs far more, and most ticks nothing is coming.
  if (!shots.some((s) => s.covers(c))) return null;

  // Soonest first. Shots not yet noticed stay in the list and are passed over below.
  shots.sort((a, b) => tickAt(a.when(c)) - tickAt(b.when(c)) || (a.order() < b.order() ? -1 : a.order() > b.order() ? 1 : 0));

  const speed = c.stats.ms * msMult(state, c) * (1 - slowFraction(c, state.t)) * (1 + speedBonus(c, state.t));
  // A champion still casting cannot step until the cast ends.
  const locked = Math.max(0, c.castLockUntil - state.t);
  /** How far the champion gets before this shot arrives. */
  const reach = shots.map((s) => Math.max(0, tickAt(s.when(c) - locked)) * speed * MOBA_DT);
  const noticedBy: (boolean | undefined)[] = [];
  /** Sight is looked up only for a shot that covers the champion or a way under consideration, and once. */
  const noticed = (i: number): boolean => (noticedBy[i] ??= hasNoticed(state, c, shots[i]!));
  const open = (p: Point): boolean => clearNavLine(c.x, c.y, p.x, p.y);
  const far = (p: Point): number => Math.hypot(p.x - c.x, p.y - c.y);
  const exitsOf: (Point[] | undefined)[] = [];
  const exits = (i: number): Point[] => (exitsOf[i] ??= shots[i]!.exits());
  const lostAt: (boolean | undefined)[] = [];
  /** The champion is in it and no way out is near enough: it hits whatever they do, so it rules nothing out. */
  const lost = (i: number): boolean =>
    (lostAt[i] ??= shots[i]!.covers(c) && !exits(i).some((p) => far(p) <= reach[i]! + 1e-9 && open(p)));

  const ways = shots.flatMap((s, urgency) =>
    s.covers(c) && noticed(urgency) ? exits(urgency).map((p) => ({ p, urgency, far: far(p) })) : [],
  );
  type Way = (typeof ways)[number];
  /** The way neither ends in one of the first `count` shots nor has the champion in it on arrival. */
  const free = (w: Way, count: number): boolean =>
    shots.every((s, i) => {
      if (i >= count) return true;
      const k = w.far > 0 ? Math.min(1, reach[i]! / w.far) : 1;
      const clear = !s.covers(w.p) && !s.covers({ x: c.x + (w.p.x - c.x) * k, y: c.y + (w.p.y - c.y) * k });
      return clear || !noticed(i) || lost(i);
    });
  const offTower = (p: Point): boolean => !towerThreatAt(state, c.team, p.x, p.y).unsafe;
  const pick = (allowed: (p: Point) => boolean): Point | null => {
    // The wall and tower tests come last: they cost the most, and most ways fail on the shots first.
    const fits = (w: Way, count: number): boolean =>
      w.far <= reach[w.urgency]! + 1e-9 && free(w, count) && open(w.p) && allowed(w.p);
    // Clear of every shot; failing that, out of this one without entering a sooner one. Never back into
    // a sooner one, which is what keeps two shots from passing the champion back and forth.
    const way = ways.find((w) => fits(w, shots.length)) ?? ways.find((w) => fits(w, w.urgency));
    return way?.p ?? null;
  };
  // An enemy tower's range only when no open way avoids it.
  return pick(offTower) ?? (ways.some((w) => !lost(w.urgency) && open(w.p) && offTower(w.p)) ? null : pick(() => true));
}
