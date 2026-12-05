import { describe, expect, it } from "vitest";
import { rateMatchPlayer, type RatingRoleMeans } from "./rating.js";

const means: Record<string, RatingRoleMeans> = {
  Top: { k: 1, d: 1, a: 1, dmg: 0.5, heal: 0, obj: 0 },
  Mid: { k: 1, d: 1, a: 1, dmg: 0.5, heal: 0, obj: 0 },
};

const options = {
  role_means: means,
  role_adjustments: { Top: 0, Mid: 0.2 },
};

describe("shared match rating", () => {
  it("produces the expected role-relative rating", () => {
    const result = rateMatchPlayer(
      {
        role: "Top",
        k: 2,
        d: 0,
        a: 2,
        dmg: 1000,
        heal: 0,
        obj: 0,
        won: true,
        team_damage_total: 2000,
      },
      options,
    );
    expect(result).toEqual({ rating: 7.2, share: 0.5 });
  });

  it("rewards stronger performance and penalizes deaths", () => {
    const base = {
      role: "Top",
      k: 1,
      d: 1,
      a: 1,
      dmg: 1000,
      heal: 0,
      obj: 0,
      won: true,
      team_damage_total: 2000,
    };
    const strong = rateMatchPlayer(
      { ...base, k: 3, d: 0, a: 3, obj: 30, deny: 2 },
      { ...options, weights: { denies: 0.5 } },
    );
    const weak = rateMatchPlayer({ ...base, k: 0, d: 3, a: 0, obj: 0 }, options);
    expect(strong.rating).toBeGreaterThan(weak.rating);
  });

  it("uses caller-supplied role means and clamps to the requested range", () => {
    const lowDamage = rateMatchPlayer(
      {
        role: "Mid",
        k: 1,
        d: 1,
        a: 1,
        dmg: 0,
        heal: 0,
        obj: 0,
        won: true,
        team_damage_total: 2000,
      },
      options,
    );
    expect(lowDamage.rating).toBe(3.7);
    expect(
      rateMatchPlayer(
        {
          role: "Top",
          k: 0,
          d: 0,
          a: 0,
          dmg: 0,
          heal: 0,
          obj: 0,
          won: false,
          team_damage_total: 1,
        },
        { ...options, min: 3, max: 10 },
      ).rating,
    ).toBe(3);
  });
});
