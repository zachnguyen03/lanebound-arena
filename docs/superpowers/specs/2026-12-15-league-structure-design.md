# League structure rework (Manager) — design

Status: draft for approval · 2026-12-15 · Manager only (`apps/manager`), not Career.

## Intent

Every region gets a full three-tier pyramid with real movement between tiers twice a year:
bigger leagues, single round robins, playoffs in every tier, and promotion/relegation after
each split. Academy *teams* leave the pyramid; academy *players* get stage time through loans
to lower-tier clubs in their region instead.

## Decided by the user

1. **Tier sizes, every region:** Top league 16, Challengers 10, Amateur 10.
2. **Regular season, Spring and Summer:** single round robin (top league 15 series per team,
   lower tiers 9).
3. **Playoffs:** top 8 of every tier enter a double-elimination bracket.
4. **Promotion/relegation after every split (Spring and Summer):**
   - Top league 16th → Challengers (auto). Challengers champion → Top league (auto).
   - Challengers 10th → Amateur (auto). Amateur champion → Challengers (auto).
   - Promotion series: Top league 15th v Challengers 2nd; Challengers 9th v Amateur 2nd.
     Winner plays in the higher tier next split.
5. **Academy teams removed from the leagues.** Their real players are distributed to the
   region's Challengers and Amateur clubs (not to parent-club academies).
6. **Academy loans:** academy players may be loaned to Challengers and Amateur clubs of the
   same region; they are marked "Academy" in Solo queue.
7. **Filler clubs** take names from real esports organizations (LoL and other titles).
8. **New games only.** Existing saves keep the current format.

## Calls made by Claude (user may correct)

- **"Champion" / "2nd"** of Challengers and Amateur = playoff winner / playoff runner-up
  (grand-final loser). 15th, 16th, 9th, 10th = final regular-season table position.
- **Schedule:** regular season stays 9 weeks. Top league: 15 Bo1 rounds, 2 per week
  (existing `roundRobin(ids, false)` + `k` packing). Lower tiers: 9 Bo1 rounds, 1 per week.
- **Playoff bracket:** the existing `DOUBLE_ELIM_8` (all Bo5) for every tier, same dates
  for all three tiers. Top-league playoffs keep their current prize table, extended to 8
  places; lower tiers pay a scaled-down table (Challengers ~25%, Amateur ~8% of top league).
- **Promotion series:** Bo5. Spring series are played after Spring playoffs end and before
  the Summer Split begins; Summer series after Summer playoffs end and before season review
  (they move later than today's day, since they now need lower-tier playoff results).
  Tier moves apply right before the next split's leagues are drawn.
- **Real academy squads** are recognised by the existing data (name contains Academy /
  Challengers / Youth / Rookies, or is an affiliate like Movistar KOI Fénix, Karmine Corp Blue,
  G2 NORD, LYA-A/B, and unnamed LPL Youth slots). Their real players are spread over the
  region's Challengers and Amateur clubs, filling first-team slots before filler players are
  generated.
- **Real clubs keep their tier** (top league clubs stay top; real non-academy lower-tier clubs
  stay in their tier). Remaining slots are filled with generated clubs. Filler top-league
  clubs get reputation just below the region's weakest real top-league club.
- **Name pool:** `ESPORTS_CLUBS` grows by ~40 real orgs so ~95 filler slots can be named,
  weighted towards Korea and China. Shortfall falls back to other regions' names (existing
  behaviour), then the generated-name fallback.
- **Tier names:** tier names containing "Academy" are renamed so they no longer clash with the
  academy concept (e.g. LCK `LCK CL` / `LCK Amateur`; LPL `LDL` / `LPL Amateur`); generic label
  `TIERS[2]` becomes `Amateur`.
- **Loans:** user academy players can be loaned only to Challengers/Amateur clubs of the same
  region (first-team loans keep today's rules). AI clubs loan academy prospects
  only when interested (no fixed quota): a judgement per prospect, e.g. a prospect who would
  get stage time at a same-region lower-tier club with an open slot. Unloaned academy players
  stay in the parent academy, keep developing and can be called up, until their contract
  ends (today's academy behaviour, unchanged). A loan ends when the
  host club is promoted into the top league (player returns to the parent academy).
- **Solo queue tag:** every academy player (in a parent academy or on an academy loan) shows
  `Academy · <parent tag>` next to their name on the ladder; loaned academy players still count
  as youth/amateur for games-per-day.
- **Format flag:** new worlds set `W.leagueFormat = 2`. Old saves (no flag) keep today's
  6-team top-league playoffs, summer-only promotion, double round robin. No save migration.
- **Mid-year tier change (after Spring):** handled by one shared "apply tier moves" step.
  Wage cap follows `t.tier` automatically; the club's board target is recomputed for the new
  tier and the user gets a mail. The year-end board review counts a promotion from either
  split as "promoted". League keys stay `${year}-${split}-${r}-${tier}`, so Spring and Summer
  tables of different tiers never collide.
- **Loan duration:** academy loans (user and AI) run to the end of the current split and are
  returned at each tier-move point (after Spring and Summer); AI re-decides each split.
  Loan targets must be a same-region Challengers/Amateur club other than the parent.
  Existing non-academy loans keep today's season-long rule.
- **Calendar:** no fixed event moves. Spring: lower-tier playoffs share the top-league
  playoff dates (ends late March); Spring promotion series early April, before Vernal
  (May). Summer: playoffs end ~26 Sep; promotion series 27–29 Sep, before Convergence
  (1 Oct). Vernal/Convergence gates keep checking only top-league playoffs.
- **Tie-breaks:** existing `sortedTable` order (wins, game diff, kill diff).
- **Size:** ~180 clubs per world (from ~128). Lower tiers already store results only; builder
  measures save size and new-season time before/after and reports them.
- **Old format** is frozen as-is (no new behaviour behind the flag for old saves); tests cover
  the new format plus one smoke test that an old-format world still runs a season.
- **Playable clubs:** unchanged — whatever the new-game screen allows today.
- **International qualification, board targets, wage caps:** qualification unchanged (still
  from top-league playoffs). Board targets and UI copy updated to the new numbers (e.g. home
  card "Top 8 to playoffs", standings legend marks top 8 / 15th play-in / 16th relegation).

## Goals

- Real-looking pyramid: 36 clubs per region, all named after real orgs.
- Each split matters at every tier: playoffs and a chance to move up or down.
- Academy prospects develop through loans rather than as standalone league teams.

## Non-goals

- No change to international events, World Cup, or match engines.
- No migration of existing saves.
- No new loan UI beyond restricting/labelling the existing one.

## Anti-goals

- Old saves must not break or silently change format.
- No league may be left with an odd/short team count (every tier exactly 16/10/10 at all
  times; promotion swaps are always one-for-one).
- No player ends up owned by two clubs or in a removed team.

## Affected code (current state)

- `js/world.js` `createWorld`, `makeClub`, `makeRealClub`: builds clubs from
  `data/lol-2026/teams.json` (10–14 / 8 / 6 per region today).
- `js/data.js` `REGION_INFO.tiers`, `TIERS`, `TIER_SIZE`, `ESPORTS_CLUBS`.
- `js/calendar.js` `newSeason`, `startLeagues` (double RR), `startPlayoffs` (top 6,
  `DOUBLE_ELIM`), `startPromotion` / `applyPromotion` (summer only, one Bo5), `PRIZES`.
- `js/transfers.js` `loanTargets`, `loanOutPlayer`, AI loan logic.
- `js/soloq.js` ladder display and games-per-day classification.
- `js/club.js` board targets; `js/ui/comps.js`, `js/ui/screens.js`, `js/ui/app.js` copy.

## Left to the builder

Exact rep/level values for filler clubs, exact extra org names, exact prize scaling, and the
precise day numbers for lower-tier playoffs and promotion series within the windows above.
