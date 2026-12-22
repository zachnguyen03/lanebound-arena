/**
 * What each team honestly knows about the enemy: the last time it saw each
 * champion. Stored on MobaState so checkpoints resume with the same memory.
 */
import { FOUNTAIN } from "../map.js";
import { MOBA_TICK_RATE, type MobaState, type MobaTeam } from "../types.js";
import { isPointVisible } from "../vision.js";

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
        seen[c.id] = { tick: state.tick, x: c.x, y: c.y, hp: c.hp, maxHp: c.maxHp, level: c.level, alive: true };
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
