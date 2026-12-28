import { describe, expect, it } from "vitest";
import {
  RATING_CENTER,
  rateMatchPlayer,
  shrinkRating,
  shrinkRatingSum,
  type RatingProfile,
  type RatingRoleMeans,
} from "./rating.js";

const logit = (p: number) => Math.log(p / (1 - p));

/** A profile whose baseline is an average line: k+a=2, d=1, share=0.5, obj=0. */
function baseProfile(extra: Partial<RatingProfile> = {}): RatingProfile {
  return {
    facets: {
      combat: { center: Math.log1p(2), spread: 1 },
      survival: { center: -Math.log1p(1), spread: 1 },
      damage_share: { center: logit(0.5), spread: 1 },
      objective: { center: Math.log1p(0), spread: 1 },
    },
    output_scale: 1,
    ...extra,
  };
}

const baseInput = {
  k: 1,
  d: 1,
  a: 1,
  dmg: 500,
  heal: 0,
  obj: 0,
  team_damage_total: 1000,
  won: true,
};

const profiles: Record<string, RatingProfile> = {
  Top: baseProfile(),
  "Top/Fighter": baseProfile(),
  "Mid/Mage": baseProfile({ offset: 0 }),
  "Support/Enchanter": baseProfile({
    facets: {
      combat: { center: Math.log1p(1), spread: 1 },
      survival: { center: -Math.log1p(1), spread: 1 },
      damage_share: { center: logit(0.25), spread: 1 },
      objective: { center: Math.log1p(1), spread: 1 },
      healing: { center: Math.log1p(200), spread: 1 },
    },
  }),
};

function rate(overrides: Partial<typeof baseInput> & { role?: string; champion_class?: string } = {}) {
  return rateMatchPlayer(
    {
      role: overrides.role ?? "Top",
      champion_class: overrides.champion_class,
      k: overrides.k ?? baseInput.k,
      d: overrides.d ?? baseInput.d,
      a: overrides.a ?? baseInput.a,
      dmg: overrides.dmg ?? baseInput.dmg,
      heal: overrides.heal ?? baseInput.heal,
      obj: overrides.obj ?? baseInput.obj,
      won: overrides.won ?? baseInput.won,
      team_damage_total: overrides.team_damage_total ?? baseInput.team_damage_total,
    },
    { profiles },
  );
}

describe("shared match rating", () => {
  it("centres a baseline performance at RATING_CENTER and returns damage share", () => {
    expect(rate()).toEqual({ rating: RATING_CENTER, share: 0.5 });
  });

  it("removes the win/loss bonus from individual ratings", () => {
    const won = rate({ won: true });
    const lost = rate({ won: false });
    expect(lost).toEqual(won);
    expect(lost.rating).toBe(RATING_CENTER);
  });

  it("rewards stronger performance and penalizes deaths", () => {
    const strong = rate({ k: 3, d: 0, a: 3, obj: 30, dmg: 800 });
    const weak = rate({ k: 0, d: 3, a: 0, dmg: 200 });
    expect(strong.rating).toBeGreaterThan(RATING_CENTER);
    expect(weak.rating).toBeLessThan(RATING_CENTER);
    expect(strong.rating).toBeGreaterThan(weak.rating);
  });

  it("uses role + champion-class baselines so equal relative lines rate the same", () => {
    const top = rate({ role: "Top", champion_class: "Fighter" });
    const support = rate({
      role: "Support",
      champion_class: "Enchanter",
      k: 0,
      a: 1,
      dmg: 250,
      heal: 200,
      obj: 1,
    });
    expect(top.rating).toBe(RATING_CENTER);
    expect(support.rating).toBe(RATING_CENTER);
  });

  it("ignores healing for non-heal classes and includes it for sustain classes", () => {
    expect(rate({ role: "Top", champion_class: "Fighter", heal: 5000 }).rating).toBe(RATING_CENTER);
    const sustainBase = rate({ role: "Support", champion_class: "Enchanter", k: 0, a: 1, dmg: 250, heal: 200, obj: 1 });
    const sustainBoost = rate({ role: "Support", champion_class: "Enchanter", k: 0, a: 1, dmg: 250, heal: 2000, obj: 1 });
    expect(sustainBase.rating).toBe(RATING_CENTER);
    expect(sustainBoost.rating).toBeGreaterThan(sustainBase.rating);
  });

  it("clamps component z-scores and keeps ratings within the 1-10 scale", () => {
    const huge = rate({ k: 500, a: 500, d: 0, dmg: 999_999, obj: 5000, heal: 999_999 });
    const clamped = rate({ k: 100, a: 100, d: 0, dmg: 999_999, obj: 5000, heal: 999_999 });
    expect(huge.rating).toBe(clamped.rating);
    expect(huge.rating).toBeLessThanOrEqual(10);
    expect(rate({ k: 0, d: 500, a: 0, dmg: 0, obj: 0 }).rating).toBeGreaterThanOrEqual(1);
    const extreme = rateMatchPlayer(
      {
        role: "Top",
        k: 500,
        d: 0,
        a: 500,
        dmg: 1_000_000,
        heal: 0,
        obj: 5000,
        team_damage_total: 1_000_000,
      },
      { profiles: { Top: baseProfile({ output_scale: 100 }) } },
    );
    expect(extreme.rating).toBe(10);
  });

  it("supports per-profile facet weights and kill/assist combat weights", () => {
    const weighted = baseProfile({
      output_scale: 2,
      weights: { combat: 1.25, survival: 1, damage_share: 1.25, objective: 0.45 },
      kill_weight: 1.2,
      assist_weight: 0.8,
    });
    const killer = rateMatchPlayer(
      { ...baseInput, role: "Carry", k: 5, a: 0 },
      { profiles: { Carry: weighted } },
    );
    const assister = rateMatchPlayer(
      { ...baseInput, role: "Carry", k: 0, a: 5 },
      { profiles: { Carry: weighted } },
    );
    expect(killer.rating).toBeGreaterThan(assister.rating);
  });

  it("accepts caller-supplied range and legacy role means", () => {
    const roleMeans: Record<string, RatingRoleMeans> = {
      Top: { k: 1, d: 1, a: 1, dmg: 0.5, heal: 0, obj: 0 },
      Mid: { k: 1, d: 1, a: 1, dmg: 0.5, heal: 0, obj: 0 },
    };
    const quiet = rateMatchPlayer(
      {
        role: "Top",
        k: 0,
        d: 0,
        a: 0,
        dmg: 0,
        heal: 0,
        obj: 0,
        team_damage_total: 1,
      },
      { profiles: { Top: baseProfile({ output_scale: 100 }) }, min: 3, max: 10 },
    );
    expect(quiet.rating).toBe(3);
    const legacy = rateMatchPlayer(
      { ...baseInput, role: "Top" },
      { role_means: roleMeans },
    );
    expect(legacy.rating).toBeGreaterThanOrEqual(1);
    expect(legacy.rating).toBeLessThanOrEqual(10);
    const boosted = rateMatchPlayer(
      { ...baseInput, role: "Mid" },
      { profiles: { Mid: baseProfile() }, role_adjustments: { Mid: 0.2 } },
    );
    expect(boosted.rating).toBe(+(RATING_CENTER + 0.2).toFixed(1));
  });
});

describe("empirical-Bayes rating shrinkage", () => {
  it("shrinks aggregate ratings toward RATING_CENTER by n/(n+k)", () => {
    expect(shrinkRating(RATING_CENTER + 2, 6, 6)).toBeCloseTo(RATING_CENTER + 1);
    expect(shrinkRating(RATING_CENTER - 2, 2, 2)).toBeCloseTo(RATING_CENTER - 1);
    expect(shrinkRatingSum((RATING_CENTER + 2) * 6, 6, 6)).toBeCloseTo(RATING_CENTER + 1);
  });

  it("returns the prior for empty samples and supports configured k", () => {
    expect(shrinkRating(9, 0)).toBe(RATING_CENTER);
    expect(shrinkRatingSum(0, 0)).toBe(RATING_CENTER);
    expect(shrinkRating(8, 6, 0)).toBe(8);
    expect(shrinkRating(RATING_CENTER + 2, 6, 12)).toBeCloseTo(RATING_CENTER + 2 * (6 / 18));
  });
});
