/**
 * What each team honestly knows about the enemy: the last time it saw each
 * champion. Stored on MobaState so checkpoints resume with the same memory.
 */
import { atkMult } from "../passives.js";
import { FOUNTAIN } from "../map.js";
import { statsFor } from "../rules.js";
import { MOBA_TICK_RATE, type MobaChampion, type MobaState, type MobaTeam } from "../types.js";
import { isChampionVisibleTo, isPointVisible } from "../vision.js";

/** Seconds a sighting still says something about an enemy's level, items and HP. */
const MEMORY_S = 60;
/** Seconds a sighting still says where an enemy is. */
export const LOCATION_S = 3;

export interface KnownEnemy {
  id: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  level: number;
  ageS: number;
}

/** Refresh both teams' memory. Call once per tick, before the AI reads it. */
export function updateSightings(state: MobaState): void {
  for (const team of ["blue", "red"] as const) {
    const seen = state.sightings[team];
    for (const c of state.champions) {
      if (c.team === team) continue;
      const known = seen[c.id];
      // Deaths and respawn timers are public, so they update through fog.
      if (!c.alive) {
        if (known) known.alive = false;
      } else if (isPointVisible(state, team, c.x, c.y)) {
        const { x, y, hp, maxHp, level } = c;
        seen[c.id] = { tick: state.tick, x, y, hp, maxHp, level, alive: true, items: c.items.slice(), trophies: c.passive.trophies ?? 0 };
      } else if (known && !known.alive) {
        Object.assign(known, { alive: true, hp: known.maxHp, ...FOUNTAIN[c.team] });
      }
    }
  }
}

/** Living enemies `team` saw at most `maxAgeS` seconds ago, where it saw them, in id order. */
export function knownEnemies(state: MobaState, team: MobaTeam, maxAgeS: number): KnownEnemy[] {
  const out: KnownEnemy[] = [];
  for (const c of state.champions) {
    const s = state.sightings[team][c.id];
    if (c.team === team || !c.alive || !s) continue;
    const ageS = (state.tick - s.tick) / MOBA_TICK_RATE;
    if (ageS > maxAgeS) continue;
    out.push({ id: c.id, x: s.x, y: s.y, hp: s.hp, maxHp: s.maxHp, level: s.level, ageS });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * An enemy as `team` knows it: the live champion while in sight, else a stand-in
 * built only from public facts and the last sighting. Without a recent one it is
 * full HP at our average level with its opening item. Its abilities count as ready.
 */
function asKnown(state: MobaState, team: MobaTeam, c: MobaChampion): MobaChampion {
  if (isChampionVisibleTo(state, team, c)) return c;
  const last = state.sightings[team][c.id];
  const recent = last && (state.tick - last.tick) / MOBA_TICK_RATE <= MEMORY_S ? last : undefined;
  const ours = state.champions.filter((a) => a.team === team);
  const level = recent?.level ?? Math.round(ours.reduce((n, a) => n + a.level, 0) / ours.length);
  const items = recent?.items ?? c.build.slice(0, 1);
  const stats = statsFor(c.champ, level, items);
  // Only the trophies the team has seen: `...c` would carry the unseen enemy's passive state.
  const passive = { trophies: last?.trophies ?? 0 };
  stats.atk *= atkMult({ ...c, level, passive });
  return {
    ...c,
    level,
    items,
    stats,
    passive,
    hp: c.alive ? (recent?.hp ?? stats.hp) : 0,
    maxHp: recent?.maxHp ?? stats.hp,
    x: last?.x ?? FOUNTAIN[c.team].x,
    y: last?.y ?? FOUNTAIN[c.team].y,
    gold: 0,
    goldEarned: 0,
    statuses: [],
    buffs: [],
    cds: { Q: 0, W: 0, R: 0 },
    castLockUntil: 0,
  };
}

/** Every champion, with enemies as `team` knows them. For counts and comparisons, not positions. */
export function championsAsKnown(state: MobaState, team: MobaTeam): MobaChampion[] {
  return state.champions.map((c) => (c.team === team ? c : asKnown(state, team, c)));
}

/** Living enemies `team` can put on the map: in sight, or seen in the last few seconds, where it saw them. */
export function locatedEnemies(state: MobaState, team: MobaTeam): MobaChampion[] {
  const recent = new Set(knownEnemies(state, team, LOCATION_S).map((e) => e.id));
  return state.champions
    .filter((c) => c.alive && c.team !== team && (recent.has(c.id) || isChampionVisibleTo(state, team, c)))
    .map((c) => asKnown(state, team, c));
}
