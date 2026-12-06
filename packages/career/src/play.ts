import {
  validateSeriesResult,
  type MatchConfig,
  type MatchResult,
  type SeriesContext,
  type SeriesResult,
  type TacticPreset,
} from "@lanebound/match-contract";
import { arenaCard, assertLoadout, roleLockAllows } from "./cards.js";
import { generateFakeMatch } from "./fake.js";
import { selectPicks, tacticsFor, toContractPlayer } from "./lineup.js";
import { gameSeed, seriesSeed } from "./rng.js";
import { seriesDuration, seriesGameScore, seriesMvp, winsTarget } from "./series.js";
import {
  decisionsOf,
  defaultLoadout,
  seasonSchedule,
  withDecisions,
  type CareerSession,
  type CardSlot,
  type SignatureChoice,
} from "./session.js";
import { openingWorld, selectStarters, type CareerPlayer } from "./world.js";

function locked(session: CareerSession): void {
  if (session.open_games.length > 0) throw new Error("career save rejected: series is locked");
}

/** Assign holders with role-lock OR semantics. Prefer an unlocked starter; fall back by pick order. */
export function assignHolders(cardIds: readonly string[], starters: readonly CareerPlayer[]): CardSlot[] {
  const used = new Set<string>();
  return cardIds.map((id, index) => {
    const card = arenaCard(id);
    const eligible = starters.filter((player) => roleLockAllows(card?.role, player.primary_slot) && !used.has(player.id));
    const pick = eligible[0] ?? starters.find((player) => !used.has(player.id)) ?? starters[index] ?? starters[0]!;
    used.add(pick.id);
    return { id, holder_id: pick.id };
  });
}

export function setPreset(session: CareerSession, preset: TacticPreset): CareerSession {
  locked(session);
  if (preset !== "hold" && preset !== "hunt" && preset !== "starve") throw new Error("career save rejected: human_preset");
  return withDecisions(session, session.series, { ...decisionsOf(session), human_preset: preset });
}

export function setLoadout(
  session: CareerSession,
  cardIds: readonly string[],
  holderIds?: readonly string[],
): CareerSession {
  locked(session);
  assertLoadout(cardIds);
  const starters = selectStarters(openingWorld().players, session.player_club_id);
  if (holderIds && holderIds.length !== cardIds.length) {
    throw new Error("career save rejected: loadout holders");
  }
  // No explicit holders: PR #18 role-lock-aware assignment. Explicit holders (phone UI): keep
  // 08d0f99 validation and also enforce the PR #18 role lock on each chosen holder.
  const loadout: CardSlot[] = !holderIds
    ? assignHolders(cardIds, starters)
    : cardIds.map((id, index) => {
        const holder = starters.find((s) => s.id === holderIds[index]);
        if (!holder) throw new Error("career save rejected: loadout holder");
        if (!roleLockAllows(arenaCard(id)?.role, holder.primary_slot)) {
          throw new Error("career save rejected: loadout holder role");
        }
        return { id, holder_id: holder.id };
      });
  return withDecisions(session, session.series, { ...decisionsOf(session), loadout });
}

/** Lock a full 5-champ human draft (slot order: top→support). Null clears back to AI picks. */
export function setHumanPicks(session: CareerSession, picks: readonly string[] | null): CareerSession {
  locked(session);
  if (picks === null) {
    return withDecisions(session, session.series, { ...decisionsOf(session), human_picks: null });
  }
  if (picks.length !== 5) throw new Error("career save rejected: human_picks length");
  const starters = selectStarters(openingWorld().players, session.player_club_id);
  for (let i = 0; i < 5; i++) {
    const champ = picks[i]!;
    if (!champ) throw new Error("career save rejected: human_picks empty");
    const slot = starters[i]?.primary_slot;
    // Soft check: prefer in-slot; off-slot still allowed when fearless forces it.
    void slot;
  }
  return withDecisions(session, session.series, {
    ...decisionsOf(session),
    human_picks: [...picks],
  });
}

export interface DraftSlot {
  player_id: string;
  name: string;
  slot: string;
  champion: string;
}

export function draftPreview(session: CareerSession): {
  fixture_id: string | null;
  game_index: number;
  fearless: boolean;
  blue: DraftSlot[];
  locked_champions: string[];
} {
  const fixture = nextFixture(session);
  const starters = starterMap();
  const gameIndex = session.open_games.length + 1;
  const fearless = gameIndex <= 2;
  if (!fixture) {
    return { fixture_id: null, game_index: gameIndex, fearless, blue: [], locked_champions: [] };
  }
  const blue = starters.get(fixture.team_ids[0]);
  if (!blue) throw new Error("career save rejected: starters");
  const used = fearless ? usedPicks(session.open_games, 0) : [];
  const humanBlue = fixture.team_ids[0] === session.player_club_id;
  const humanRed = fixture.team_ids[1] === session.player_club_id;
  const aiPicks = selectPicks(blue, used);
  const picks =
    ((humanBlue || humanRed) && session.human_picks && session.human_picks.length === 5
      ? session.human_picks
      : aiPicks);
  return {
    fixture_id: fixture.id,
    game_index: gameIndex,
    fearless,
    blue: blue.map((player, index) => ({
      player_id: player.id,
      name: player.name,
      slot: player.primary_slot,
      champion: picks[index]!,
    })),
    locked_champions: used,
  };
}

export function playNextMap(session: CareerSession): CareerSession {
  const fixture = nextFixture(session);
  if (!fixture) throw new Error("career save rejected: season is complete");
  const world = openingWorld();
  const starters = starterMap();
  const blueStarters = starters.get(fixture.team_ids[0]);
  const redStarters = starters.get(fixture.team_ids[1]);
  const blueClub = world.clubs.find((club) => club.id === fixture.team_ids[0]);
  const redClub = world.clubs.find((club) => club.id === fixture.team_ids[1]);
  if (!blueStarters || !redStarters || !blueClub || !redClub) throw new Error("career save rejected: fixture");
  const games = [...session.open_games];
  const gameIndex = games.length + 1;
  const fearless = gameIndex <= 2;
  const usedNow: [string[], string[]] = fearless ? [usedPicks(games, 0), usedPicks(games, 1)] : [[], []];
  const humanBlue = fixture.team_ids[0] === session.player_club_id;
  const humanRed = fixture.team_ids[1] === session.player_club_id;
  const lockedHuman =
    session.human_picks && session.human_picks.length === 5 ? session.human_picks : null;
  const bluePicks =
    humanBlue && lockedHuman ? [...lockedHuman] : selectPicks(blueStarters, usedNow[0]);
  const redPicks =
    humanRed && lockedHuman ? [...lockedHuman] : selectPicks(redStarters, usedNow[1]);
  const context: SeriesContext = {
    contract_version: "career-match/1",
    competition_id: world.competition_id,
    season_id: world.season_id,
    series_id: `series-${fixture.id}`,
    fixture_id: fixture.id,
    stage: fixture.stage,
    format: fixture.format,
    game_index: gameIndex,
    series_score: seriesGameScore(games),
    team_ids: fixture.team_ids,
    used_picks: usedNow,
    source: "fake",
  };
  const config: MatchConfig = {
    seed: gameSeed(seriesSeed(session.career_seed, fixture.ordinal), gameIndex),
    constants: {},
    draft_mode: "fixed",
    notes: "NON-SHIPPABLE STAND-IN",
    blue: side(blueStarters, bluePicks, tacticsFor(blueClub, session.player_club_id, session.human_preset), humanBlue ? session.loadout : defaultLoadout(world.players, blueClub.id), blueClub.id),
    red: side(redStarters, redPicks, tacticsFor(redClub, session.player_club_id, session.human_preset), humanRed ? session.loadout : defaultLoadout(world.players, redClub.id), redClub.id),
  };
  games.push(generateFakeMatch(context, config));
  const target = winsTarget(fixture.format);
  const score = seriesGameScore(games);
  if (score[0] < target && score[1] < target) {
    return withDecisions(session, session.series, { ...decisionsOf(session), open_fixture_id: fixture.id, open_games: games });
  }
  const result: SeriesResult = {
    contract_version: "career-match/1",
    competition_id: world.competition_id,
    season_id: world.season_id,
    series_id: `series-${fixture.id}`,
    fixture_id: fixture.id,
    stage: fixture.stage,
    format: fixture.format,
    team_ids: fixture.team_ids,
    winner_team_id: score[0] > score[1] ? fixture.team_ids[0] : fixture.team_ids[1],
    series_score: score,
    games,
    mvp_player_id: seriesMvp(games),
    duration_s: seriesDuration(games),
    source: "fake",
  };
  return withDecisions(session, [...session.series, validateSeriesResult(result)], {
    ...decisionsOf(session),
    open_fixture_id: null,
    open_games: [],
  });
}

export function skipSeries(session: CareerSession): CareerSession {
  const fixture = nextFixture(session);
  if (!fixture) throw new Error("career save rejected: season is complete");
  let current = session.open_fixture_id === fixture.id ? session : withDecisions(session, session.series, { ...decisionsOf(session), open_fixture_id: fixture.id, open_games: session.open_games });
  let guard = 0;
  while (current.open_fixture_id !== null || nextFixture(current)?.id === fixture.id) {
    current = playNextMap(current);
    guard += 1;
    if (guard > 9) throw new Error("career save rejected: series did not end");
    if (current.series.some((item) => item.fixture_id === fixture.id)) break;
  }
  return current;
}

export function dismissCoach(session: CareerSession, step: number): CareerSession {
  if (session.coach_dismissed.includes(step)) return session;
  return withDecisions(session, session.series, {
    ...decisionsOf(session),
    coach_dismissed: [...session.coach_dismissed, step],
  });
}

export function chooseSignature(session: CareerSession, choice: "keep" | "replace"): CareerSession {
  const pending = session.pending_signature;
  if (!pending) throw new Error("career save rejected: no signature choice");
  const choices: SignatureChoice[] = [
    ...session.signature_choices,
    { player_id: pending.player_id, incoming: pending.incoming, choice },
  ];
  if (choice === "keep") {
    // A "keep" decision covers every later award for the same held signature in
    // this season; otherwise a Split/Finals double can open a second prompt.
    for (const grant of session.signature_grants) {
      if (grant.player_id === pending.player_id && grant.signature !== pending.incoming) {
        choices.push({ player_id: grant.player_id, incoming: grant.signature, choice });
      }
    }
  }
  return withDecisions(session, session.series, {
    ...decisionsOf(session),
    signature_choices: choices,
  });
}

export function advanceSeason(session: CareerSession): CareerSession {
  if (session.pending_signature) throw new Error("career save rejected: signature choice is open");
  if (!session.series.some((item) => item.stage === "final")) throw new Error("career save rejected: season is not over");
  if (nextFixture(session)) throw new Error("career save rejected: season is not over");
  return withDecisions(session, session.series, { ...decisionsOf(session), advanced: true });
}

export function latestMap(session: CareerSession): MatchResult | null {
  const open = session.open_games[session.open_games.length - 1];
  if (open) return open;
  const last = session.series[session.series.length - 1];
  return last?.games[last.games.length - 1] ?? null;
}

function nextFixture(session: CareerSession): CareerSession["schedule"][number] | null {
  const done = new Set(session.series.map((item) => item.fixture_id));
  if (session.open_fixture_id) {
    return seasonSchedule(session.player_club_id, session.series).find((fixture) => fixture.id === session.open_fixture_id) ?? null;
  }
  return session.schedule.find((fixture) => fixture.id && !done.has(fixture.id)) ?? null;
}

function usedPicks(games: readonly MatchResult[], side: 0 | 1): string[] {
  const used: string[] = [];
  for (const game of games) {
    if (game.game_index > 2) continue;
    const champs = side === 0 ? game.champ_ids.slice(0, 5) : game.champ_ids.slice(5);
    used.push(...champs);
  }
  return used;
}

function starterMap(): Map<string, CareerPlayer[]> {
  const world = openingWorld();
  return new Map(world.clubs.map((club) => [club.id, selectStarters(world.players, club.id)]));
}

function side(
  starters: CareerPlayer[],
  picks: string[],
  tactics: ReturnType<typeof tacticsFor>,
  loadout: CardSlot[],
  clubId: string,
): MatchConfig["blue"] {
  return {
    players: starters.map(toContractPlayer),
    picks,
    tactics,
    card_loadout: loadout,
    club_id: clubId,
  };
}
