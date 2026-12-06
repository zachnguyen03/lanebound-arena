import { describe, expect, it } from "vitest";
import { fakeRatingTables, generateFakeMatch } from "./fake.js";
import { openingWorld, selectStarters } from "./world.js";
import { ratingForPlayer, validateMatchResult, type MatchConfig, type SeriesContext } from "@lanebound/match-contract";

function sample() {
  const world = openingWorld();
  const blue = selectStarters(world.players, world.clubs[0]!.id);
  const red = selectStarters(world.players, world.clubs[1]!.id);
  const picks = (side: typeof blue) => side.map((player) => Object.keys(player.mastery).sort()[0]!);
  const config: MatchConfig = {
    seed: 20261122,
    constants: {},
    draft_mode: "fixed",
    blue: {
      players: blue,
      picks: picks(blue),
      tactics: { primary: "hold", aggression: 0, combo_style: "auto" },
      card_loadout: [],
      club_id: world.clubs[0]!.id,
    },
    red: {
      players: red,
      picks: picks(red),
      tactics: { primary: "hunt", aggression: 0, combo_style: "auto" },
      card_loadout: [],
      club_id: world.clubs[1]!.id,
    },
  };
  const context: SeriesContext = {
    contract_version: "career-match/1",
    competition_id: "bound_circuit",
    season_id: "s1",
    series_id: "series-rating",
    fixture_id: "fx-rating",
    stage: "regular",
    format: "bo3",
    game_index: 1,
    series_score: [0, 0],
    team_ids: [world.clubs[0]!.id, world.clubs[1]!.id],
    used_picks: [[], []],
    source: "fake",
  };
  return { context, config };
}

describe("unified match performance rating", () => {
  it("rewards better box-score work inside the same role", () => {
    const base = { role: "adc", k: 1, d: 1, a: 1, dmg: 8000, heal: 400, obj: 10 };
    const low = ratingForPlayer({ ...base, dmg: 2000 }, 40000, false, 240, fakeRatingTables);
    const high = ratingForPlayer(base, 40000, false, 240, fakeRatingTables);
    const win = ratingForPlayer(base, 40000, true, 240, fakeRatingTables);
    expect(high).toBeGreaterThan(low);
    expect(win).toBeCloseTo(high + 1, 1);
  });

  it("normalizes contract slots and manager roles to the same formula", () => {
    const stats = { k: 2, d: 1, a: 3, dmg: 9000, heal: 300, obj: 20 };
    expect(ratingForPlayer({ role: "adc", ...stats }, 40000, false, 240, fakeRatingTables)).toBe(
      ratingForPlayer({ role: "Carry", ...stats }, 40000, false, 240, fakeRatingTables),
    );
  });

  it("uses the shared role-relative formula for fake matches and keeps ratings valid", () => {
    const { context, config } = sample();
    const game = generateFakeMatch(context, config);
    for (const side of ["blue", "red"] as const) {
      const players = game.players.filter((player) => player.side === side);
      const teamDamage = players.reduce((sum, player) => sum + player.dmg, 0);
      const won = game.winner === side;
      for (const player of players) {
        const expected = ratingForPlayer(
          {
            role: player.slot,
            k: player.k,
            d: player.d,
            a: player.a,
            dmg: player.dmg,
            heal: player.heals,
            obj: player.zone_seconds,
          },
          teamDamage,
          won,
          game.duration_s,
          fakeRatingTables,
        );
        expect(player.rating).toBe(expected);
      }
    }
    expect(() => validateMatchResult(game)).not.toThrow();
    const bad = structuredClone(game);
    bad.players[0]!.rating = 10.1;
    expect(() => validateMatchResult(bad)).toThrow(/rating/);
  });
});
