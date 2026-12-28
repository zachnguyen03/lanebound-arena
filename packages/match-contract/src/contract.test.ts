import { describe, expect, it } from "vitest";
import {
  FAKE_CONSTANTS_HASH,
  SLOTS,
  assertAcceptableSimReplay,
  canonicalString,
  fakeDigest,
  sha256Hex,
  validateMatchResult,
  validateSeriesContext,
  validateSeriesResult,
} from "@lanebound/match-contract";
import type { MatchResult, PlayerMatchStats, SeriesContext, SeriesResult } from "@lanebound/match-contract";

function sampleContext(): SeriesContext {
  return {
    contract_version: "career-match/1",
    competition_id: "bound_circuit",
    season_id: "s1",
    series_id: "series-sample",
    fixture_id: "fx-sample",
    stage: "regular",
    format: "bo3",
    game_index: 1,
    series_score: [0, 0],
    team_ids: ["club-blue", "club-red"],
    used_picks: [[], []],
    source: "fake",
  };
}

function sampleMatchResult(gameIndex = 1): MatchResult {
  const players: PlayerMatchStats[] = [
    ...SLOTS.map((slot, i) => ({
      player_id: `blue-${i + 1}`,
      slot,
      champ_id: `champ-b-${i + 1}`,
      side: "blue" as const,
      k: 2,
      d: 1,
      a: 3,
      dmg: 4200,
      heals: slot === "support" ? 1200 : 0,
      zone_seconds: 18,
      orbs: 2,
      peels: slot === "support" ? 3 : 0,
      claim_denies: 0,
      rating: 6.5,
      z: 0.4,
    })),
    ...SLOTS.map((slot, i) => ({
      player_id: `red-${i + 1}`,
      slot,
      champ_id: `champ-r-${i + 1}`,
      side: "red" as const,
      k: 1,
      d: 2,
      a: 2,
      dmg: 3500,
      heals: slot === "support" ? 900 : 0,
      zone_seconds: 12,
      orbs: 1,
      peels: slot === "support" ? 1 : 0,
      claim_denies: 0,
      rating: 5.2,
      z: -0.3,
    })),
  ];

  const base: MatchResult = {
    contract_version: "career-match/1",
    source: "fake",
    competition_id: "bound_circuit",
    season_id: "s1",
    series_id: "series-sample",
    game_index: gameIndex,
    seed: 20261122 + gameIndex,
    digest: "",
    winner: "blue",
    reason: "first_to_10",
    duration_s: 150,
    score_blue: 10,
    score_red: 6,
    score_parts: [
      { kills: 6, ticks: 3, claims: 1 },
      { kills: 4, ticks: 2, claims: 0 },
    ],
    archetypes: { blue: "Balanced", red: "Dive" },
    tactics: { blue: "hold", red: "hunt" },
    champ_ids: players.map((p) => p.champ_id),
    peel_fired: 4,
    peel_eligible: 6,
    sanctuary_violations: 0,
    claim_opened: 2,
    claim_denied: 1,
    claim_paid: 1,
    t_first_R: 48,
    t_L7: 112,
    kda: players.map((p) => ({ k: p.k, d: p.d, a: p.a, dmg: p.dmg })),
    constants_hash: FAKE_CONSTANTS_HASH,
    players,
    cards: [],
    mvp_player_id: "blue-1",
  };
  base.digest = fakeDigest(base);
  return base;
}

function sampleSeriesResult(): SeriesResult {
  const g1 = sampleMatchResult(1);
  const g2 = sampleMatchResult(2);
  return {
    contract_version: "career-match/1",
    competition_id: "bound_circuit",
    season_id: "s1",
    series_id: "series-sample",
    fixture_id: "mix-source",
    stage: "regular",
    format: "bo3",
    team_ids: ["club-blue", "club-red"],
    winner_team_id: "club-blue",
    series_score: [2, 0],
    games: [g1, g2],
    mvp_player_id: "blue-1",
    duration_s: g1.duration_s + g2.duration_s,
    source: "fake",
  };
}

describe("career-match/1", () => {
  it("rejects a fake: digest as a sim replay", () => {
    expect(() => assertAcceptableSimReplay("fake:abcd")).toThrow(/sim replay/);
    expect(() => assertAcceptableSimReplay("deadbeef")).not.toThrow();
  });

  it("fake constants_hash is the canonical stand-in object", () => {
    const expected = sha256Hex(
      canonicalString({ contract_version: "career-match/1", source: "fake" }),
    );
    expect(FAKE_CONSTANTS_HASH).toBe(expected);
    expect(canonicalString({ source: "fake", contract_version: "career-match/1" })).toBe(
      '{"contract_version":"career-match/1","source":"fake"}',
    );
  });

  it("missing claim_denies is 0", () => {
    const raw = structuredClone(sampleMatchResult());
    for (const player of raw.players) player.claim_denies = 0;
    raw.digest = fakeDigest(raw);
    for (const player of raw.players) delete player.claim_denies;
    const parsed = validateMatchResult(raw);
    expect(parsed.players.every((player) => player.claim_denies === 0)).toBe(true);
  });

  it("a sim result cannot carry a fake digest", () => {
    const raw = structuredClone(sampleMatchResult());
    raw.source = "sim";
    expect(() => validateMatchResult(raw)).toThrow(/sim replay/);
  });

  it("rejects a series that mixes sim and fake sources", () => {
    const series = sampleSeriesResult();
    const mixed = {
      ...series,
      games: series.games.map((game, index) => (index === 0 ? { ...game, source: "sim" as const, digest: "simdigest" } : game)),
    };
    expect(() => validateSeriesResult(mixed)).toThrow(/series mixes sim and fake/);
  });

  it("validates a series context", () => {
    const context = sampleContext();
    expect(validateSeriesContext(context).source).toBe("fake");
    expect(() => validateSeriesContext({ ...context, contract_version: "career-match/2" })).toThrow();
  });

  it("requires player ratings to stay between 1 and 10", () => {
    const raw = structuredClone(sampleMatchResult());
    const setRating = (rating: number) => {
      const changed = structuredClone(raw);
      changed.players[0]!.rating = rating;
      changed.digest = fakeDigest(changed);
      return changed;
    };
    expect(validateMatchResult(setRating(1)).players[0]!.rating).toBe(1);
    expect(validateMatchResult(setRating(10)).players[0]!.rating).toBe(10);
    expect(() => validateMatchResult(setRating(0.9))).toThrow(/rating must be between 1 and 10/);
    expect(() => validateMatchResult(setRating(10.1))).toThrow(/rating must be between 1 and 10/);
  });

  it("requires z to be finite", () => {
    const raw = structuredClone(sampleMatchResult());
    raw.players[0]!.z = Number.NaN;
    expect(() => validateMatchResult(raw)).toThrow(/z must be a finite number/);
  });
});
