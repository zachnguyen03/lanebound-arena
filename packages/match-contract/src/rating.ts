/** Shared, role-relative match performance rating.
 *
 * The Manager engine and fake Career runner use different stat scales, so the
 * tables are supplied by the caller. The formula is shared so both sources rate
 * the same things: K/D/A, damage share, healing, objective time and result.
 */
export interface RoleRatingMean {
  k: number;
  d: number;
  a: number;
  dmg: number;
  heal: number;
  obj: number;
}

export interface RoleRatingTables {
  means: Record<string, RoleRatingMean>;
  /** Role-relative centring, e.g. { Top: 0, Support: -0.02 }. Missing is 0. */
  adjustments?: Record<string, number>;
}

export interface RatingStats {
  /** Manager role name (Carry) or contract slot (adc). */
  role: string;
  k: number;
  d: number;
  a: number;
  dmg: number;
  heal?: number;
  /** Optional pre-rounded damage share; otherwise calculated from teamDamage. */
  share?: number;
  obj?: number;
}

const ROLE_ALIASES: Record<string, string> = {
  top: "Top",
  jungle: "Jungle",
  mid: "Mid",
  adc: "Carry",
  carry: "Carry",
  support: "Support",
};

function normalizeRole(role: string): string {
  return ROLE_ALIASES[role] ?? role;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Rate one player from 1-10. `teamDamage` is ignored when stats.share is set. */
export function ratingForPlayer(
  stats: RatingStats,
  teamDamage: number,
  won: boolean,
  duration: number,
  tables: RoleRatingTables,
): number {
  const role = normalizeRole(stats.role);
  const mean = tables.means[role];
  if (!mean) throw new Error(`No rating mean for role ${role}`);
  const mins = Math.max(1, duration / 60);
  const team = stats.share == null && teamDamage > 0 ? teamDamage : 1;
  const share = stats.share ?? stats.dmg / team;
  const totalMeanDamage = Object.values(tables.means).reduce((sum, row) => sum + row.dmg, 0);
  const raw =
    6 +
    (tables.adjustments?.[role] ?? 0) +
    (stats.k - mean.k * mins) * 0.3 +
    (stats.a - mean.a * mins) * 0.12 -
    (stats.d - mean.d * mins) * 0.3 +
    (share - mean.dmg / totalMeanDamage) * 6 +
    (stats.heal ? (stats.heal - mean.heal * mins) / 900 : 0) +
    (((stats.obj ?? 0) - mean.obj * mins) / 60) * 2 +
    (won ? 0.5 : -0.5);
  return +clamp(raw, 1, 10).toFixed(1);
}
