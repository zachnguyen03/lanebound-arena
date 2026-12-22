/**
 * Team calls: fight one target together, set up for an objective, and where to
 * stand in a fight. A call is plain JSON the caller keeps; enemies are read
 * only as the team knows them.
 */
import { dist, isStunned, towerSafety } from "../combat.js";
import { FOUNTAIN, inFountain, MOBA_MAP, NEXUS_POS } from "../map.js";
import { hasLineOfSight, isWalkable, nearestWalkable } from "../map/grid.js";
import { clearNavLine, findNavPath } from "../navigation.js";
import { enemyOf } from "../rules.js";
import { MOBA_TICK_RATE, type Lane, type MobaCamp, type MobaChampion, type MobaState, type MobaTeam, type Role } from "../types.js";
import { isChampionVisibleTo, visibleEnemyChampions } from "../vision.js";
import { championsAsKnown, knownEnemies, LOCATION_S } from "./perception.js";
import { championPower, hpRatio, isArmed, structureRange } from "./valuations.js";

interface Point {
  x: number;
  y: number;
}

export interface Engage {
  targetId: string;
  /** Where the target is, as the team knows it. */
  x: number;
  y: number;
  /** Unit vector from the target to the side the attackers came from, fixed for the call. */
  dirX: number;
  dirY: number;
  startTick: number;
  expiresTick: number;
  members: string[];
}

export interface Setup {
  campId: string;
  arriveByTick: number;
  members: string[];
  wardAt: Point;
}

const TUNE = {
  /** Our combat power over theirs: needed to call, and to keep calling. The gap stops a call flickering. */
  odds: 1.3,
  keepOdds: 1,
  lifeS: 4,
  /** A member must reach its range this soon, leaving part of the call to fight in. */
  arriveS: 2.5,
  togetherS: 1.5,
  /** Allies under this health share are not asked. */
  minHp: 0.35,
  /** Enemies this close to the target join the fight: their champion vision radius. */
  joinRadius: 9,
  /** Share of an unseen enemy's power expected to turn up: less than one in five, or no one-man pick would ever be called early. */
  missing: 0.15,
  /** No call on a target this close outside a tower's range: it would be called and dropped every second. */
  towerMargin: 1,
  /** A target out of sight longer than this is gone: longer than a step through brush. */
  goneS: 1.5,
  setupLeadS: 30,
  setupSize: 3,
  /** Kills behind, a tower counting as `towerKills`, at which a team stops contesting. */
  behind: 7,
  towerKills: 3,
  /** The ward goes this far from the pit, towards the enemy. */
  wardReach: 5,
  /** Attack ranges under this are melee (champions have 1.4-1.6 or 4.6 and up). */
  meleeRange: 3,
  /** Room between places: wider than a body, under a sprite, and never less than `minGap`. */
  gap: 1.6,
  minGap: 1.2,
  /** Ranged stand at this share of their range, so a small step back keeps them in it. */
  rangedAt: 0.9,
} as const;

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `championPower` keeps a champion's full damage at any health; a hurt one does not stay to deal it. */
const strength = (c: MobaChampion, t: number): number => championPower(c, t) * (0.5 + 0.5 * hpRatio(c));

/** A champion with its abilities ready, for judging a fight already under way. */
const rested = (c: MobaChampion): MobaChampion => ({ ...c, cds: { Q: 0, W: 0, R: 0 }, castLockUntil: 0 });

/** Our members' combat power over that of the enemies expected at the fight. Cooldowns of unseen enemies count as ready. */
function odds(
  state: MobaState,
  team: MobaTeam,
  members: readonly MobaChampion[],
  targetId: string,
  at: Point,
  ready: (c: MobaChampion) => MobaChampion = (c) => c,
): number {
  const located = new Set(knownEnemies(state, team, LOCATION_S).map((e) => e.id));
  const ours = members.slice().sort(byId).reduce((n, c) => n + strength(ready(c), state.t), 0);
  let theirs = 0;
  for (const e of championsAsKnown(state, team).filter((c) => c.alive && c.team !== team).sort(byId)) {
    const near = e.id === targetId || (located.has(e.id) && dist(e.x, e.y, at.x, at.y) <= TUNE.joinRadius);
    if (near) theirs += strength(ready(e), state.t);
    else if (!located.has(e.id)) theirs += strength(ready(e), state.t) * TUNE.missing;
  }
  return ours / Math.max(1, theirs);
}

/** Seconds until `c` has `at` in attack range. The walk round walls is only searched for those near enough to matter. */
function arrival(c: MobaChampion, at: Point): number {
  const speed = Math.max(0.1, c.stats.ms);
  const seconds = (way: number): number => Math.max(0, way - c.stats.range) / speed;
  const straight = seconds(dist(c.x, c.y, at.x, at.y));
  if (straight > TUNE.arriveS || clearNavLine(c.x, c.y, at.x, at.y)) return straight;
  let from: Point = c;
  let way = 0;
  for (const p of findNavPath(c, at)) {
    way += dist(from.x, from.y, p.x, p.y);
    from = p;
  }
  return seconds(way);
}

const free = (state: MobaState, c: MobaChampion): boolean =>
  c.alive && !c.retreating && c.job !== "recall" && c.recallStartTick === null && !isStunned(c, state.t) && hpRatio(c) >= TUNE.minHp;

const byTower = (state: MobaState, team: MobaTeam, at: Point): boolean =>
  state.structures.some(
    (s) =>
      s.alive && s.team !== team && isArmed(s) && (s.structureKind !== "nexus" || s.exposed) &&
      dist(at.x, at.y, s.x, s.y) <= structureRange(state, s) + TUNE.towerMargin,
  );

/** A call to fight one visible target, or null when none is worth it. Meant to run about once a second. */
export function planEngage(state: MobaState, team: MobaTeam): Engage | null {
  let best: Engage | null = null;
  let bestScore = 0;
  for (const target of visibleEnemyChampions(state, team)) {
    if (byTower(state, team, target) || inFountain(enemyOf(team), target.x, target.y)) continue;
    const coming = state.champions
      .filter((c) => c.team === team && free(state, c))
      .map((c) => ({ c, s: arrival(c, target) }))
      .filter((m) => m.s <= TUNE.arriveS)
      .sort((a, b) => a.s - b.s || byId(a.c, b.c));
    // Of the groups who get there within `togetherS` of each other, the strongest: the odds are best with it.
    let group: MobaChampion[] = [];
    let power = 0;
    for (let i = 0; i < coming.length; i++) {
      const window = coming.slice(i).filter((m) => m.s - coming[i]!.s <= TUNE.togetherS).map((m) => m.c);
      const sum = window.reduce((n, c) => n + strength(c, state.t), 0);
      if (window.length > 1 && sum > power) [group, power] = [window, sum];
    }
    if (group.length < 2) continue;
    const chance = odds(state, team, group, target.id, target);
    // Of the targets worth calling, the one that dies soonest for the odds.
    const score = chance / (0.5 + hpRatio(target));
    if (chance < TUNE.odds || score <= bestScore) continue;
    group.sort(byId);
    let dx = group.reduce((n, c) => n + c.x, 0) / group.length - target.x;
    let dy = group.reduce((n, c) => n + c.y, 0) / group.length - target.y;
    if (Math.hypot(dx, dy) < 1e-6) [dx, dy] = [FOUNTAIN[team].x - target.x, FOUNTAIN[team].y - target.y];
    const d = Math.hypot(dx, dy);
    bestScore = score;
    best = {
      targetId: target.id,
      x: target.x,
      y: target.y,
      dirX: dx / d,
      dirY: dy / d,
      startTick: state.tick,
      expiresTick: state.tick + TUNE.lifeS * MOBA_TICK_RATE,
      members: group.map((c) => c.id),
    };
  }
  return best;
}

/**
 * The call brought up to date, or null when it is over. Cheap enough for every
 * tick. `members` stays as called, so places do not shuffle: skip the dead.
 */
export function keepEngage(state: MobaState, team: MobaTeam, engage: Engage | null): Engage | null {
  if (!engage || state.tick >= engage.expiresTick) return null;
  const target = state.champions.find((c) => c.id === engage.targetId);
  if (!target?.alive) return null;
  const last = state.sightings[team][target.id];
  const seen = isChampionVisibleTo(state, team, target);
  if (!seen && (!last || state.tick - last.tick > TUNE.goneS * MOBA_TICK_RATE)) return null;
  const at = seen ? target : last!;
  if (towerSafety(state, team, at.x, at.y).inEnemyTowerRange) return null;
  const left = state.champions.filter((c) => engage.members.includes(c.id) && c.alive && !c.retreating);
  // What has been cast went into this fight: counted as lost, it would call the fight off as it starts.
  if (left.length < 2 || odds(state, team, left, target.id, at, rested) < TUNE.keepOdds) return null;
  return { ...engage, x: at.x, y: at.y };
}

/** The river objective about to spawn: the soonest within the lead time. */
function spawningObjective(state: MobaState): MobaCamp | null {
  let best: MobaCamp | null = null;
  for (const camp of state.camps) {
    const inS = camp.respawnAt - state.t;
    if (camp.kind !== "objective" || camp.alive || inS <= 0 || inS > TUNE.setupLeadS + 1e-9) continue;
    if (!best || camp.respawnAt < best.respawnAt || (camp.respawnAt === best.respawnAt && camp.id < best.id)) best = camp;
  }
  return best;
}

/** Judged on the public score, which does not swing with who happens to be hurt or out of sight. */
function farBehind(state: MobaState, team: MobaTeam): boolean {
  let score = 0;
  for (const c of state.champions) score += c.team === team ? -c.kills : c.kills;
  for (const s of state.structures) {
    if (s.structureKind === "tower" && !s.alive) score += s.team === team ? TUNE.towerKills : -TUNE.towerKills;
  }
  return score >= TUNE.behind;
}

/** The lane on the objective's side of the map: objectives sit on the mirror line, one at each end. */
const sideOf = (camp: MobaCamp): "top" | "bot" => (camp.x + camp.y < MOBA_MAP.width ? "top" : "bot");

/** Who goes, and who else by role when they cannot: by role, so members do not change as champions walk. */
function setupRoles(lane: "top" | "bot"): Role[] {
  return ["jungle", "mid", "support", lane === "top" ? "top" : "adc", lane === "top" ? "adc" : "top"];
}

/** From 30 s before an objective spawns: who goes to its side and where to ward. Run about once a second. */
export function planSetup(state: MobaState, team: MobaTeam): Setup | null {
  const camp = spawningObjective(state);
  if (!camp || farBehind(state, team)) return null;
  const home = FOUNTAIN[team];
  const members: string[] = [];
  for (const role of setupRoles(sideOf(camp))) {
    const c = state.champions.find((x) => x.team === team && x.slot === role);
    // Respawn timers are public and ours: a member must be back in time to walk over.
    if (!c || (!c.alive && c.respawnAt + dist(home.x, home.y, camp.x, camp.y) / c.stats.ms > camp.respawnAt)) continue;
    if (members.push(c.id) === TUNE.setupSize) break;
  }
  if (members.length < TUNE.setupSize) return null;
  const nexus = NEXUS_POS[enemyOf(team)];
  const d = dist(camp.x, camp.y, nexus.x, nexus.y);
  const wardAt = nearestWalkable(
    camp.x + ((nexus.x - camp.x) / d) * TUNE.wardReach,
    camp.y + ((nexus.y - camp.y) / d) * TUNE.wardReach,
  );
  return { campId: camp.id, arriveByTick: Math.round(camp.respawnAt * MOBA_TICK_RATE), members: members.sort(), wardAt };
}

/** When too far behind to contest the coming objective: the lane to defend or farm instead. */
export function giveUpSide(state: MobaState, team: MobaTeam): Lane | null {
  const camp = spawningObjective(state);
  return camp && farBehind(state, team) ? (sideOf(camp) === "top" ? "bot" : "top") : null;
}

/** Angles from straight ahead, nearest first, both ways round. */
const TURNS = [0, ...Array.from({ length: 12 }, (_, i) => [i + 1, -i - 1]).flat()].map((k) => (k * Math.PI) / 12);

/**
 * A place around the target for each member, fanned out on the side they came
 * from: melee at the target, ranged behind at their own range. Depends only on
 * the call and the members' ranges, so it holds still until the target moves.
 */
export function fightSlots(state: MobaState, engage: Engage): Map<string, Point> {
  const members = state.champions.filter((c) => engage.members.includes(c.id)).sort(byId);
  const slots = new Map<string, Point>();
  const team = members[0]?.team;
  if (!team) return slots;
  // Red turns the other way first, as the mirrored map does.
  const side = team === "blue" ? 1 : -1;
  const melee = (c: MobaChampion): boolean => c.stats.range < TUNE.meleeRange;
  const placed: Point[] = [];
  for (const c of [...members.filter(melee), ...members.filter((m) => !melee(m))]) {
    const range = melee(c) ? Math.max(TUNE.minGap, c.stats.range * TUNE.rangedAt) : c.stats.range * TUNE.rangedAt;
    const find = (gap: number, radius: number, towers: boolean): Point | null => {
      for (const turn of TURNS) {
        const cos = Math.cos(turn);
        const sin = Math.sin(turn) * side;
        const x = engage.x + (engage.dirX * cos - engage.dirY * sin) * radius;
        const y = engage.y + (engage.dirY * cos + engage.dirX * sin) * radius;
        if (!isWalkable(x, y) || !hasLineOfSight(x, y, engage.x, engage.y)) continue;
        if (placed.some((p) => dist(p.x, p.y, x, y) < gap)) continue;
        if (towers && towerSafety(state, team, x, y).inEnemyTowerRange) continue;
        return { x, y };
      }
      return null;
    };
    const near = Math.max(TUNE.minGap, range * 0.6);
    // Give up room first, then distance, and only then stand in a tower's range.
    const place =
      find(TUNE.gap, range, true) ??
      find(TUNE.minGap, range, true) ??
      find(TUNE.minGap, near, true) ??
      find(TUNE.minGap, range, false) ??
      find(TUNE.minGap, near, false) ??
      nearestWalkable(engage.x + engage.dirX * range, engage.y + engage.dirY * range);
    placed.push(place);
    slots.set(c.id, place);
  }
  return slots;
}
