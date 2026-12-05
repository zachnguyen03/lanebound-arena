import type { RatingRoleMeans, Slot } from "@lanebound/match-contract";

/**
 * Calibration for the deterministic fake runner.
 *
 * Fake means describe a whole generated map rather than a minute of a live
 * sim match, so the shared formula is evaluated with a one-minute window.
 * Damage values are expected team shares and therefore sum to one.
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

export const FAKE_RATING_OPTIONS = {
  role_means: FAKE_ROLE_MEANS,
  role_adjustments: FAKE_ROLE_ADJUSTMENTS,
  duration_minutes: 1,
  min: 3,
  max: 10,
  weights: { denies: 0.35 },
};
