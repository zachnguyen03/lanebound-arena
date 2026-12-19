/**
 * Local threat detection: a unit recently damaged by a legal enemy is "under
 * fire" and should not stay parked in a planner/hold branch.
 */
import type { Constants } from "../constants.js";
import { inOwnSanctuary } from "../map.js";
import { isBanished } from "../status.js";
import type { MatchState, UnitState } from "../types.js";
import { smokeBlocks } from "../wave2.js";

/** How long after taking damage the attacker remains considered a threat. */
export const UNDER_FIRE_WINDOW_S = 1.5;

/** True when the unit has taken damage from any source inside the window. */
export function isRecentlyDamaged(u: UnitState, now: number): boolean {
  return Number.isFinite(u.last_damage_t) && now - u.last_damage_t <= UNDER_FIRE_WINDOW_S + 1e-9;
}

/**
 * The most recent attacker if it is still a legal target: alive, enemy,
 * non-banished, non-decoy, outside its own sanctuary, and not hidden by smoke.
 */
export function recentAttacker(
  state: MatchState,
  u: UnitState,
  c: Constants,
): UnitState | null {
  if (!u.last_hit_by || !isRecentlyDamaged(u, state.t)) return null;
  const e = state.units.find((x) => x.id === u.last_hit_by);
  if (!e) return null;
  if (!e.alive || e.team === u.team || isBanished(e.status) || e.is_decoy) return null;
  if (inOwnSanctuary(e.team, e.x, e.y, c)) return null;
  if (smokeBlocks(state, u, e)) return null;
  return e;
}
