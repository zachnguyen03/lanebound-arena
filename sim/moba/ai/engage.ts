/**
 * Team calls: fight one target together, set up for an objective, and where to
 * stand in a fight. A call is plain JSON the caller keeps; enemies are read
 * only as the team knows them.
 */
import { dist, isStunned } from "../combat.js";
import { FOUNTAIN, inFountain, MOBA_MAP, NEXUS_POS } from "../map.js";
import { hasLineOfSight, isWalkable, nearestWalkable } from "../map/grid.js";
import { clearNavLine, findNavPath } from "../navigation.js";
import { enemyOf, ROLE_HOME_LANE } from "../rules.js";
import { LANES, MOBA_TICK_RATE, type Lane, type MobaCamp, type MobaChampion, type MobaState, type MobaTeam, type Role } from "../types.js";
import { isChampionVisibleTo, visibleEnemyChampions } from "../vision.js";
import { championsAsKnown, knownEnemies, LOCATION_S, locatedEnemies } from "./perception.js";
import { followTicks } from "./skill.js";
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
  /** Members who were already following the call this one took over from: no new delay. */
  followers?: string[];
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
  /** A normal wave is six minions, seven with a siege one: a standing tower holds that alone. */
  siegeWave: 8,
  /** Once besieged, a lane stays so until the wave is this small. */
  clearedWave: 3,
  /** A tower under this health share holds no wave alone. */
  weakTower: 0.35,
  /** An enemy champion this far outside a structure's range is at it; farther, once it is besieged. */
  nearStructure: 2,
  leftStructure: 4,
  /** A member must reach its range this soon, leaving part of the call to fight in. */
  arriveS: 2.5,
  togetherS: 1.5,
  /** Allies under this health share are not asked. */
  minHp: 0.35,
  /** A champion who can be in the fight this soon counts in full, and from `tooLateS` for nothing: a call lasts 4 s. */
  joinS: 3,
  tooLateS: 5,
  /** A sighting this old says nothing more about where an enemy is (as on the danger map). */
  fadeS: 8,
  /** Least share of any other enemy's power expected to turn up: low enough that two can still call on a lone one. */
  missing: 0.12,
  /** moveHero keeps this far outside a tower's range; fights and places do too. */
  towerPad: 0.35,
  /** No call on a target this close outside a tower's range: it would be called and dropped every second. */
  towerMargin: 1,
  /** A target out of sight longer than this is gone: longer than a step through brush. */
  goneS: 1.5,
  setupLeadS: 30,
  setupSize: 3,
  /** Kills behind, a tower counting as `towerKills`, at which a team stops contesting. */
  behind: 7,
  towerKills: 3,
  /** Under this health share a member is let go once the objective is up. */
  stayHp: 0.5,
  /** Visible enemies this near the objective count against staying for it. */
  pitRadius: 12,
  /** The ward goes this far from the pit, towards the enemy. */
  wardReach: 5,
  /** Attack ranges under this are melee (champions have 1.4-1.6 or 4.6 and up). */
  meleeRange: 3,
  /** Room between places: wider than a body, under a sprite, and never less than `minGap`. */
  gap: 1.6,
  minGap: 1.2,
  /** Ranged stand at this share of their range, so a small step back keeps them in it. */
  rangedAt: 0.9,
  /** A given place is kept until it is nearer the target than this: melee a body's width, ranged this share of range. */
  body: 0.9,
  tooNear: 0.6,
} as const;

/** How long a call runs before it is looked at again. */
export const CALL_TICKS = TUNE.lifeS * MOBA_TICK_RATE;

/** Whether the player has taken the call in. */
export const takenIn = (state: MobaState, call: Engage, c: MobaChampion): boolean =>
  !!call.followers?.includes(c.id) || state.tick >= call.startTick + followTicks(c);

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `championPower` keeps a champion's full damage at any health; a hurt one does not stay to deal it. */
const strength = (c: MobaChampion, t: number): number => championPower(c, t) * (0.5 + 0.5 * hpRatio(c));

/** A champion with its abilities ready, for judging a fight already under way. */
const rested = (c: MobaChampion): MobaChampion => ({ ...c, cds: { Q: 0, W: 0, R: 0 }, castLockUntil: 0 });

/** Share of a champion's power that reaches a fight it is `s` seconds from. */
const inTime = (s: number): number => Math.max(0, Math.min(1, (TUNE.tooLateS - s) / (TUNE.tooLateS - TUNE.joinS)));

/**
 * Our members' combat power over that of the enemies expected at the fight.
 * Cooldowns of unseen enemies count as ready. An enemy counts by how soon it
 * could get there from where it was seen, trusted less as the sighting ages,
 * and never for less than a missing one. A fight under way (`keeping`) counts
 * cast abilities as ready and members by what they can still bring.
 */
function odds(state: MobaState, team: MobaTeam, members: readonly MobaChampion[], targetId: string, at: Point, keeping = false): number {
  const ready = keeping ? rested : (c: MobaChampion) => c;
  const seen = new Map(knownEnemies(state, team, TUNE.fadeS).map((e) => [e.id, e]));
  const ours = members
    .slice()
    .sort(byId)
    .reduce((n, c) => n + strength(ready(c), state.t) * (keeping ? inTime(arrival(c, at, TUNE.tooLateS)) : 1), 0);
  let theirs = 0;
  for (const e of championsAsKnown(state, team).filter((c) => c.alive && c.team !== team).sort(byId)) {
    let share = e.id === targetId ? 1 : TUNE.missing;
    const last = seen.get(e.id);
    if (share < 1 && last) {
      const fresh = 1 - last.ageS / TUNE.fadeS;
      const there = inTime(Math.max(0, dist(last.x, last.y, at.x, at.y) - e.stats.range) / Math.max(0.1, e.stats.ms));
      share = Math.max(share, there * fresh + TUNE.missing * (1 - fresh));
    }
    theirs += strength(ready(e), state.t) * share;
  }
  return ours / Math.max(1, theirs);
}

/** Seconds until `c` has `at` in attack range. The walk round walls is only searched for those near enough to matter. */
function arrival(c: MobaChampion, at: Point, within: number = TUNE.arriveS): number {
  const speed = Math.max(0.1, c.stats.ms);
  const seconds = (way: number): number => Math.max(0, way - c.stats.range) / speed;
  const straight = seconds(dist(c.x, c.y, at.x, at.y));
  if (straight > within || clearNavLine(c.x, c.y, at.x, at.y)) return straight;
  let from: Point = c;
  let way = 0;
  for (const p of findNavPath(c, at)) {
    way += dist(from.x, from.y, p.x, p.y);
    from = p;
  }
  return seconds(way);
}

const recalling = (c: MobaChampion): boolean => c.job === "recall" || c.recallStartTick !== null;

/** On the way out: a runaway, one going home, or one a team reset sends back without either yet. */
const leaving = (c: MobaChampion): boolean => c.retreating || c.job === "retreat" || recalling(c);

const free = (state: MobaState, c: MobaChampion): boolean =>
  c.alive && !leaving(c) && !isStunned(c, state.t) && hpRatio(c) >= TUNE.minHp;

/** Within `pad` of an enemy tower's range. Minions do not count: hitting a champion there draws the tower. */
const byTower = (state: MobaState, team: MobaTeam, at: Point, pad: number): boolean =>
  state.structures.some(
    (s) =>
      s.alive && s.team !== team && isArmed(s) && (s.structureKind !== "nexus" || s.exposed) &&
      dist(at.x, at.y, s.x, s.y) <= structureRange(state, s) + pad,
  );

/** A call to fight one visible target, or null when none is worth it. Meant to run about once a second. */
export function planEngage(state: MobaState, team: MobaTeam): Engage | null {
  let best: Engage | null = null;
  let bestScore = 0;
  for (const target of visibleEnemyChampions(state, team)) {
    if (byTower(state, team, target, TUNE.towerMargin) || inFountain(enemyOf(team), target.x, target.y)) continue;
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
      expiresTick: state.tick + CALL_TICKS,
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
  if (byTower(state, team, at, TUNE.towerPad) || inFountain(enemyOf(team), at.x, at.y)) return null;
  const left = state.champions.filter(
    (c) => engage.members.includes(c.id) && c.alive && !leaving(c) && inTime(arrival(c, at, TUNE.tooLateS)) > 0,
  );
  // What has been cast went into this fight: counted as lost, it would call the fight off as it starts.
  if (left.length < 2 || odds(state, team, left, target.id, at, true) < TUNE.keepOdds) return null;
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
export function farBehind(state: MobaState, team: MobaTeam): boolean {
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

/**
 * Whether one of our towers or inhibitors in `lane` needs a champion: an enemy one is at it, or a
 * wave is there that neither it nor any ally can hold. `was` widens both, so the answer settles.
 */
function besieged(state: MobaState, team: MobaTeam, lane: Lane, was: boolean): boolean {
  const enemies = locatedEnemies(state, team);
  return state.structures.some((s) => {
    if (!s.alive || s.team !== team || s.lane !== lane) return false;
    const range = state.rules.towerRange;
    const near = (o: Point, pad = 0): boolean => dist(o.x, o.y, s.x, s.y) <= range + pad;
    if (enemies.some((e) => near(e, was ? TUNE.leftStructure : TUNE.nearStructure))) return true;
    const wave = state.minions.filter((m) => m.alive && m.team !== team && near(m)).length;
    const holds = isArmed(s) && s.hp >= s.maxHp * TUNE.weakTower ? TUNE.siegeWave : 1;
    // Never a higher bar to stay on than to come on, or a lone minion at an inhibitor flickers.
    if (was) return wave >= Math.min(TUNE.clearedWave, holds);
    return wave >= holds && !state.champions.some((c) => c.alive && c.team === team && !c.retreating && near(c));
  });
}

/** Brings the team's besieged lanes up to date. Run about once a second. */
export function updateSieges(state: MobaState, team: MobaTeam): void {
  const before = state.teams[team].besieged ?? [];
  state.teams[team].besieged = LANES.filter((lane) => besieged(state, team, lane, before.includes(lane)));
}

export function underAttack(state: MobaState, team: MobaTeam, lane: Lane | null): boolean {
  return !!lane && !!state.teams[team].besieged?.includes(lane);
}

/** How long after it spawns the members stay to take an objective. */
const STAY_S = 45;

/**
 * The setup to keep: the plan while one is coming, then the same members until the objective
 * is taken or `STAY_S` has passed. A coach call or an open nexus comes first.
 */
export function keepSetup(state: MobaState, team: MobaTeam, setup: Setup | null = null): Setup | null {
  if (state.activeCalls.some((c) => c.team === team) || state.structures.some((s) => s.structureKind === "nexus" && s.exposed)) return null;
  const next = planSetup(state, team);
  if (next || !setup) return next;
  const pit = state.camps.find((c) => c.id === setup.campId && c.alive);
  if (!pit || farBehind(state, team) || state.tick >= setup.arriveByTick + STAY_S * MOBA_TICK_RATE) return null;
  const staying = state.champions.filter(
    (c) =>
      setup.members.includes(c.id) && c.alive && !c.retreating && !recalling(c) && hpRatio(c) >= TUNE.stayHp &&
      !underAttack(state, team, ROLE_HOME_LANE[c.slot]),
  );
  const ours = staying.reduce((n, c) => n + strength(c, state.t), 0);
  const theirs = visibleEnemyChampions(state, team)
    .filter((e) => dist(e.x, e.y, pit.x, pit.y) <= TUNE.pitRadius)
    .reduce((n, e) => n + strength(e, state.t), 0);
  return staying.length > 0 && ours >= theirs * TUNE.keepOdds ? { ...setup, members: staying.map((c) => c.id).sort() } : null;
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
 * from: melee at the target, ranged behind at their own range. Hand back the
 * last answer as `previous`: a place is kept while it is walkable, in sight of
 * the target, apart, in the band it is fought from and out of towers, and is
 * otherwise replaced by the good one nearest to it.
 */
export function fightSlots(state: MobaState, engage: Engage, previous: Readonly<Record<string, Point>> = {}): Record<string, Point> {
  const members = state.champions.filter((c) => engage.members.includes(c.id) && c.alive && !c.retreating).sort(byId);
  const team = members[0]?.team;
  if (!team) return {};
  // Red turns the other way first, as the mirrored map does.
  const side = team === "blue" ? 1 : -1;
  const melee = (c: MobaChampion): boolean => c.stats.range < TUNE.meleeRange;
  const order = [...members.filter(melee), ...members.filter((m) => !melee(m))];
  const slots = new Map<string, Point>();
  const usable = (x: number, y: number, gap: number, towers: boolean): boolean =>
    isWalkable(x, y) &&
    hasLineOfSight(x, y, engage.x, engage.y) &&
    !inFountain(enemyOf(team), x, y) &&
    ![...slots.values()].some((p) => dist(p.x, p.y, x, y) < gap) &&
    !(towers && byTower(state, team, { x, y }, TUNE.towerPad));
  // Places still good are taken first, so that newcomers go round them.
  for (const c of order) {
    const old = previous[c.id];
    if (!old) continue;
    const away = dist(old.x, old.y, engage.x, engage.y);
    const nearest = melee(c) ? TUNE.body : c.stats.range * TUNE.tooNear - 1e-6;
    if (away >= nearest && away <= Math.max(TUNE.minGap, c.stats.range) && usable(old.x, old.y, TUNE.minGap, true)) slots.set(c.id, old);
  }
  for (const c of order) {
    if (slots.has(c.id)) continue;
    const old = previous[c.id];
    const range = melee(c) ? Math.max(TUNE.minGap, c.stats.range * TUNE.rangedAt) : c.stats.range * TUNE.rangedAt;
    const near = Math.max(TUNE.minGap, range * 0.6);
    /** The first usable spot going round from straight ahead; with a `toward`, the usable one nearest it. */
    const find = (gap: number, radii: readonly number[], towers: boolean, toward?: Point): Point | null => {
      const spots = radii.flatMap((radius) =>
        TURNS.map((turn) => {
          const cos = Math.cos(turn);
          const sin = Math.sin(turn) * side;
          return {
            x: engage.x + (engage.dirX * cos - engage.dirY * sin) * radius,
            y: engage.y + (engage.dirY * cos + engage.dirX * sin) * radius,
          };
        }),
      );
      // Rounded, so that a tie keeps the order above on both sides of the mirror.
      const away = (p: Point): number => Math.round(dist(p.x, p.y, toward!.x, toward!.y) * 1e6);
      if (toward) spots.sort((a, b) => away(a) - away(b));
      return spots.find((p) => usable(p.x, p.y, gap, towers)) ?? null;
    };
    // Give up room first, then distance, and only then stand in a tower's range.
    const place = old
      ? (find(TUNE.minGap, [range, near], true, old) ?? find(TUNE.minGap, [range, near], false, old))
      : (find(TUNE.gap, [range], true) ??
        find(TUNE.minGap, [range], true) ??
        find(TUNE.minGap, [near], true) ??
        find(TUNE.minGap, [range], false) ??
        find(TUNE.minGap, [near], false));
    // No room at all: share a spot, and in the last resort the target's own, but never behind a wall.
    slots.set(c.id, place ?? find(0, [range, near], false) ?? { x: engage.x, y: engage.y });
  }
  return Object.fromEntries(members.map((c) => [c.id, slots.get(c.id)!]));
}
