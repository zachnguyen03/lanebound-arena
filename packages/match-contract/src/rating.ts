/** Shared, role + champion-class relative performance rating used by every match source. */

/** The 1-10 rating scale is centred here (FM-style ~6.6 average, 7.5+ good, 8.5+ elite). */
export const RATING_CENTER = 6.6;
/** Default empirical-Bayes pseudocount toward RATING_CENTER for aggregate/series/award ratings. */
export const DEFAULT_RATING_SHRINK_K = 6;
/** Component z-scores are clamped so one noisy facet cannot dominate a rating. */
export const RATING_Z_CLAMP = 3.0;
/** Threshold (in scaled rating units above RATING_CENTER) where standout upside curve begins (~7.6). */
export const RATING_UPSIDE_START = 1.0;
/** Quadratic upside above RATING_UPSIDE_START so truly dominant games (e.g. 16-0-6) reach 9.5–10.0 without shifting averages. */
export const RATING_UPSIDE_CURVE = 0.85;

/**
 * Legacy role baseline kept for callers that have not moved to RatingProfile yet.
 * New callers should provide RatingProfile definitions through `profiles`.
 */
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

/** Centre and spread of one facet in transformed space (log1p or logit). */
export interface RatingFacetProfile {
  center: number;
  spread: number;
}

/**
 * A role/class baseline. Each facet is transformed (log1p/logit), standardised
 * against its own spread, clamped, then averaged with equal weight.
 */
export interface RatingProfile {
  facets: {
    /** log1p((k + a) / minute) */
    combat: RatingFacetProfile;
    /** log1p((kw*k + aw*a) / (d + 1)): KDA efficiency, rewards high-impact deathless games. */
    kda?: RatingFacetProfile;
    /** -log1p(deaths / minute): fewer deaths score higher. */
    survival: RatingFacetProfile;
    /** logit(clamped damage share of the player's team). */
    damage_share: RatingFacetProfile;
    /** log1p(objective seconds / minute). */
    objective: RatingFacetProfile;
    /** log1p(healing / minute). Present only for sustain-capable classes. */
    healing?: RatingFacetProfile;
  };
  /** Output multiplier calibrated per role/class to bring the rating SD to ~1.0. */
  output_scale: number;
  /** Optional centring correction calibrated to pin the class mean at RATING_CENTER. */
  offset?: number;
  /** Optional per-profile facet weights (equal weight by default). */
  weights?: Partial<RatingWeights>;
  /** Optional kill/assist weighting inside combat = log1p((kw*k + aw*a) / min). Defaults to 1 / 1. */
  kill_weight?: number;
  assist_weight?: number;
}

export interface RatingWeights {
  combat: number;
  kda: number;
  survival: number;
  damage_share: number;
  objective: number;
  healing: number;
}

export interface RatingInput<Role extends string = string> {
  role: Role;
  /** Optional champion class used to select a `${role}/${class}` profile. */
  champion_class?: string;
  k: number;
  d: number;
  a: number;
  dmg: number;
  heal: number;
  obj: number;
  /** Kept for input compatibility; not part of the active facet set. */
  deny?: number;
  /** Outcome is deliberately ignored by individual ratings. */
  won?: boolean;
  /** Sum of actual damage for the player's team in the same match. */
  team_damage_total: number;
}

export interface RatingOptions<Role extends string = string> {
  /** Profiles keyed by `${role}/${class}` (preferred) or role. */
  profiles?: Record<string, RatingProfile>;
  /** Convenience role-only profile map. */
  role_profiles?: Partial<Record<Role, RatingProfile>>;
  /** Legacy fallback when no profile matches; converted to a default-facet profile. */
  role_means?: Partial<Record<Role, RatingRoleMeans>>;
  role_adjustments?: Partial<Record<Role, number>>;
  duration_minutes?: number;
  min?: number;
  max?: number;
  precision?: number;
  weights?: Partial<RatingWeights>;
  z_clamp?: number;
}

export interface RatingResult {
  rating: number;
  share: number;
}

const DEFAULT_WEIGHTS: RatingWeights = {
  combat: 1,
  kda: 1,
  survival: 1,
  damage_share: 1,
  objective: 1,
  healing: 1,
};

const SHARE_EPS = 0.005;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const log1p = (value: number) => Math.log1p(Math.max(0, value));
const logitShare = (share: number) => {
  const p = clamp(share, SHARE_EPS, 1 - SHARE_EPS);
  return Math.log(p / (1 - p));
};

function legacyProfile(means: RatingRoleMeans, roleMeans: Partial<Record<string, RatingRoleMeans>>): RatingProfile {
  const damageMeanSum =
    Object.values(roleMeans).reduce((sum, mean) => sum + (mean?.dmg ?? 0), 0) || 1;
  const share = means.dmg / damageMeanSum;
  const heal = Math.max(0, means.heal);
  return {
    facets: {
      combat: { center: log1p(means.k + means.a), spread: 0.25 },
      survival: { center: -log1p(means.d), spread: 0.25 },
      damage_share: { center: logitShare(share), spread: 0.3 },
      objective: { center: log1p(means.obj), spread: 0.45 },
      ...(heal >= 40 ? { healing: { center: log1p(heal), spread: 0.8 } } : {}),
    },
    output_scale: 1.5,
  };
}

function resolveProfile<Role extends string>(
  input: RatingInput<Role>,
  options: RatingOptions<Role>,
): RatingProfile {
  const classKey = input.champion_class;
  if (options.profiles) {
    const keys = classKey ? [`${input.role}/${classKey}`, `${input.role}/${classKey.toLowerCase()}`] : [];
    keys.push(input.role);
    for (const key of keys) {
      const hit = options.profiles[key];
      if (hit) return hit;
    }
  }
  const roleProfile = options.role_profiles?.[input.role];
  if (roleProfile) return roleProfile;
  const legacy = options.role_means?.[input.role];
  if (legacy) return legacyProfile(legacy, options.role_means ?? {});
  throw new Error(`rating profile missing: ${input.role}${classKey ? `/${classKey}` : ""}`);
}

function facetZ(profile: RatingFacetProfile, score: number, zClamp: number): number {
  const spread = Math.max(1e-6, profile.spread);
  return clamp((score - profile.center) / spread, -zClamp, zClamp);
}

/**
 * Rates one player against their role/class expected facet profile.
 *
 * Combat participation, deaths, damage share, objective time, and (for
 * sustain-capable classes only) healing are transformed separately, z-scored
 * against the baseline, clamped, and equally weighted. The result is
 * outcome-independent and centred on RATING_CENTER (6.6); a 1-10 output scale is enforced.
 */
export function rateMatchPlayer<Role extends string>(
  input: RatingInput<Role>,
  options: RatingOptions<Role>,
): RatingResult {
  const profile = resolveProfile(input, options);
  const minutes = Math.max(1, options.duration_minutes ?? 1);
  const weights = { ...DEFAULT_WEIGHTS, ...profile.weights, ...options.weights };
  const damageTotal = input.team_damage_total || 1;
  const rawShare = input.dmg / damageTotal;
  const share = +rawShare.toFixed(3);
  const zClamp = options.z_clamp ?? RATING_Z_CLAMP;

  let zSum = 0;
  let wSum = 0;
  const add = (key: keyof RatingWeights, z: number) => {
    const weight = weights[key];
    if (!(weight > 0)) return;
    zSum += weight * z;
    wSum += weight;
  };

  const facets = profile.facets;
  const kw = profile.kill_weight ?? 1;
  const aw = profile.assist_weight ?? 1;
  const weightedKA = kw * input.k + aw * input.a;
  add("combat", facetZ(facets.combat, log1p(weightedKA / minutes), zClamp));
  if (facets.kda) {
    add("kda", facetZ(facets.kda, log1p(weightedKA / (Math.max(0, input.d) + 0.25 * minutes)), zClamp));
  }
  add("survival", facetZ(facets.survival, -log1p(input.d / minutes), zClamp));
  add("damage_share", facetZ(facets.damage_share, logitShare(rawShare), zClamp));
  add("objective", facetZ(facets.objective, log1p(input.obj / minutes), zClamp));
  if (facets.healing) {
    add("healing", facetZ(facets.healing, log1p(input.heal / minutes), zClamp));
  }

  const meanZ = wSum > 0 ? zSum / wSum : 0;
  const adjustment = options.role_adjustments?.[input.role] ?? 0;
  const outputScale = Number.isFinite(profile.output_scale) ? profile.output_scale : 1;
  const centered = outputScale * meanZ + (profile.offset ?? 0);
  const excess = Math.max(0, centered - RATING_UPSIDE_START);
  const upside = RATING_UPSIDE_CURVE * excess * excess;
  const raw =
    RATING_CENTER +
    centered +
    upside +
    adjustment;
  const min = options.min ?? 1;
  const max = options.max ?? 10;
  const precision = options.precision ?? 1;
  return {
    rating: +(clamp(raw, min, max).toFixed(precision)),
    share,
  };
}

/**
 * Empirical-Bayes shrinkage for an aggregate rating (mean over n games/maps):
 * n/(n+k) weight on the observed mean, the rest on the RATING_CENTER prior. Single-game
 * ratings are already on the 1-10 scale and do not call this helper.
 */
export function shrinkRating(
  mean: number,
  n: number,
  k: number = DEFAULT_RATING_SHRINK_K,
  prior: number = RATING_CENTER,
): number {
  if (!Number.isFinite(mean) || !(n > 0)) return prior;
  const pseudo = Math.max(0, k);
  const weight = n / (n + pseudo);
  return prior + (mean - prior) * weight;
}

/** Convenience wrapper for a rating total across n games/maps. */
export function shrinkRatingSum(
  total: number,
  n: number,
  k: number = DEFAULT_RATING_SHRINK_K,
  prior: number = RATING_CENTER,
): number {
  if (!(n > 0)) return prior;
  return shrinkRating(total / n, n, k, prior);
}
