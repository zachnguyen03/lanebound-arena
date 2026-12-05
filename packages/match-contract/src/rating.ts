/** Shared, role-relative performance rating used by every match source. */

export interface RatingRoleMeans {
  k: number;
  d: number;
  a: number;
  /** Expected damage weight. Manager uses per-minute damage; Career uses a team-share weight. */
  dmg: number;
  heal: number;
  obj: number;
  deny?: number;
}

export interface RatingInput<Role extends string = string> {
  role: Role;
  k: number;
  d: number;
  a: number;
  dmg: number;
  heal: number;
  obj: number;
  deny?: number;
  won: boolean;
  /** Sum of actual damage for the player's team in the same match. */
  team_damage_total: number;
}

export interface RatingWeights {
  kills: number;
  assists: number;
  deaths: number;
  damage_share: number;
  healing: number;
  objective: number;
  denies: number;
}

export interface RatingOptions<Role extends string = string> {
  role_means: Record<Role, RatingRoleMeans>;
  role_adjustments?: Partial<Record<Role, number>>;
  duration_minutes?: number;
  min?: number;
  max?: number;
  precision?: number;
  weights?: Partial<RatingWeights>;
}

export interface RatingResult {
  rating: number;
  share: number;
}

const DEFAULT_WEIGHTS: RatingWeights = {
  kills: 0.3,
  assists: 0.12,
  deaths: 0.3,
  damage_share: 6,
  healing: 1 / 900,
  objective: 2,
  denies: 0,
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * Rates one player against their role's expected line.
 *
 * Means and inputs use the same units: Manager supplies per-minute means and
 * match duration, while Career supplies per-map fake-runner means with a
 * one-minute normalization window.
 */
export function rateMatchPlayer<Role extends string>(
  input: RatingInput<Role>,
  options: RatingOptions<Role>,
): RatingResult {
  const means = options.role_means[input.role] as RatingRoleMeans | undefined;
  if (!means) throw new Error(`rating role missing mean: ${input.role}`);

  const minutes = Math.max(1, options.duration_minutes ?? 1);
  const weights = { ...DEFAULT_WEIGHTS, ...options.weights };
  const damageTotal = input.team_damage_total || 1;
  const share = +(input.dmg / damageTotal).toFixed(3);
  const damageMeanSum = (Object.values(options.role_means) as RatingRoleMeans[]).reduce(
    (sum, mean) => sum + mean.dmg,
    0,
  ) || 1;
  const adjustment = options.role_adjustments?.[input.role] ?? 0;
  const raw =
    6 +
    adjustment +
    (input.k - means.k * minutes) * weights.kills +
    (input.a - means.a * minutes) * weights.assists -
    (input.d - means.d * minutes) * weights.deaths +
    (share - means.dmg / damageMeanSum) * weights.damage_share +
    (input.heal - means.heal * minutes) * weights.healing +
    ((input.obj - means.obj * minutes) / 60) * weights.objective +
    ((input.deny ?? 0) - (means.deny ?? 0) * minutes) * weights.denies +
    (input.won ? 0.5 : -0.5);
  const min = options.min ?? 1;
  const max = options.max ?? 10;
  const precision = options.precision ?? 1;
  return {
    rating: +(clamp(raw, min, max).toFixed(precision)),
    share,
  };
}
