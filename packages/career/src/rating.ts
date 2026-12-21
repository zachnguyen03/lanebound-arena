import type { RatingProfile, RatingRoleMeans, Slot } from "@lanebound/match-contract";

/**
 * Calibration for the deterministic fake runner.
 *
 * Fake means describe a whole generated map rather than a minute of a live
 * sim match, so the shared formula is evaluated with a one-minute window.
 * The legacy role means remain exported for compatibility; the fake runner
 * now uses the facet profiles below (calibrated over 3,000 deterministic
 * fake maps, 2026-12-21). Healing is active only for support, whose expected
 * healing per map is non-trivial; other slots ignore their tiny heal rolls.
 */
export const FAKE_ROLE_MEANS: Record<Slot, RatingRoleMeans> = {
  top: { k: 0.64, d: 0.64, a: 0.88, dmg: 0.169, heal: 850, obj: 50, deny: 0.6 },
  jungle: { k: 0.72, d: 0.72, a: 0.72, dmg: 0.197, heal: 700, obj: 22.5, deny: 0.3 },
  mid: { k: 0.96, d: 0.96, a: 0.72, dmg: 0.254, heal: 850, obj: 17.5, deny: 0.2 },
  adc: { k: 1.04, d: 1.04, a: 0.64, dmg: 0.282, heal: 450, obj: 15, deny: 0.2 },
  support: { k: 0.64, d: 0.64, a: 1.04, dmg: 0.098, heal: 4500, obj: 45, deny: 0.7 },
};

export const FAKE_ROLE_ADJUSTMENTS: Record<Slot, number> = {
  top: 0,
  jungle: 0,
  mid: 0,
  adc: 0,
  support: 0,
};

export const FAKE_RATING_PROFILES: Record<Slot, RatingProfile> = {
  top: { facets: { combat: { center: 0.8243, spread: 0.2505 }, survival: { center: -0.2536, spread: 0.3339 }, damage_share: { center: -1.6155, spread: 0.2127 }, objective: { center: 3.8704, spread: 0.3778 } }, output_scale: 1.885, offset: -0.012 },
  jungle: { facets: { combat: { center: 0.9856, spread: 0.2383 }, survival: { center: -0.5368, spread: 0.2897 }, damage_share: { center: -1.4155, spread: 0.1852 }, objective: { center: 3.0373, spread: 0.5327 } }, output_scale: 1.997, offset: -0.025 },
  mid: { facets: { combat: { center: 0.9856, spread: 0.2383 }, survival: { center: -0.6715, spread: 0.15 }, damage_share: { center: -1.0825, spread: 0.1527 }, objective: { center: 2.8328, spread: 0.4656 } }, output_scale: 2.336, offset: 0.006 },
  adc: { facets: { combat: { center: 0.8415, spread: 0.1953 }, survival: { center: -0.6931, spread: 0.15 }, damage_share: { center: -0.9366, spread: 0.15 }, objective: { center: 2.687, spread: 0.4246 } }, output_scale: 2.298, offset: 0 },
  support: { facets: { combat: { center: 0.8459, spread: 0.2041 }, survival: { center: -0.0106, spread: 0.15 }, damage_share: { center: -2.2435, spread: 0.2708 }, objective: { center: 3.7682, spread: 0.3424 }, healing: { center: 8.3924, spread: 0.1972 } }, output_scale: 2.46, offset: -0.014 },
};

export const FAKE_RATING_OPTIONS = {
  profiles: FAKE_RATING_PROFILES,
  duration_minutes: 1,
  min: 3,
  max: 10,
};
