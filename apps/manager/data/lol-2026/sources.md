# Sources

All team, roster, standing and player facts come from Leaguepedia (lol.fandom.com), read through its Cargo API (`https://lol.fandom.com/api.php?action=cargoquery`, tables Tournaments, TournamentRosters, TournamentResults, Standings, ScoreboardPlayers, TournamentPlayers, Players, Teams). Every raw API response is cached with its exact request URL in `raw/*.json` (field `url`).

## International (all regions)

- Worlds 2026 Main Event: https://lol.fandom.com/wiki/2026_Season_World_Championship/Main_Event
- Worlds 2026 Play-In: https://lol.fandom.com/wiki/2026_Season_World_Championship/Play-In
- Worlds 2026 overall results: https://lol.fandom.com/wiki/2026_Season_World_Championship
- MSI 2026: https://lol.fandom.com/wiki/2026_Mid-Season_Invitational
- Career accolades: TournamentPlayers + TournamentResults for every World Championship and Mid-Season Invitational page on Leaguepedia, and domestic playoff/finals winners (TournamentResults Place=1 joined with TournamentPlayers) for LCK, LPL, LEC, EU LCS, LCS, NA LCS, LCP, LMS, PCS, VCS, LJL, CBLOL, LTA.
- Cross-check: Liquipedia `World_Championship/2026` wikitext (via its api.php parse endpoint), which lists Knight as Worlds 2026 Finals MVP, matching Leaguepedia's BLG #1. Liquipedia's web page returns 403 to the fetch tool; the API worked.

## LCK — Eastern Crown

- https://lol.fandom.com/wiki/LCK_Academy_Series/2026_Season/2nd_Championship
- https://lol.fandom.com/wiki/LCK_CL/2026_Season/Rounds_3-4
- https://lol.fandom.com/wiki/LCK_CL/2026_Season/Season_Playoffs
- https://lol.fandom.com/wiki/LCK/2026_Season/Rounds_3-4
- https://lol.fandom.com/wiki/LCK/2026_Season/Season_Play-In
- https://lol.fandom.com/wiki/LCK/2026_Season/Season_Playoffs

## LPL — Jade Delta

- https://lol.fandom.com/wiki/LPL_Youth_Academy_2026
- https://lol.fandom.com/wiki/LPL/2026_Season/Grand_Finals
- https://lol.fandom.com/wiki/LPL/2026_Season/Regional_Finals
- https://lol.fandom.com/wiki/LPL/2026_Season/Split_1
- https://lol.fandom.com/wiki/LPL/2026_Season/Split_2
- https://lol.fandom.com/wiki/LPL/2026_Season/Split_3

## LEC — Westmark

- https://lol.fandom.com/wiki/EMEA_Masters/2026_Season/Summer_Main_Event
- https://lol.fandom.com/wiki/LEC/2026_Season/Summer_Playoffs
- https://lol.fandom.com/wiki/LEC/2026_Season/Summer_Season

## LCS — Frontier

- https://lol.fandom.com/wiki/LCS/2026_Season/Summer_Playoffs
- https://lol.fandom.com/wiki/LCS/2026_Season/Summer_Season
- https://lol.fandom.com/wiki/North_American_Challengers_League/2026_Season/Summer_Playoffs
- https://lol.fandom.com/wiki/North_American_Challengers_League/2026_Season/Summer_Promotion
- https://lol.fandom.com/wiki/North_American_Challengers_League/2026_Season/Summer_Season

## LCP — Sunward

- https://lol.fandom.com/wiki/LCP/2026_Season/Split_2_Playoffs
- https://lol.fandom.com/wiki/LCP/2026_Season/Split_3
- https://lol.fandom.com/wiki/PCS/2026_Season/Summer_Season
- https://lol.fandom.com/wiki/VCS/2026_Season/Summer_Season

## Player pages

Each entry in `players.json` has a `source` URL: the player's Leaguepedia page or, for the 29 players who have no Leaguepedia Players record, the tournament page whose roster lists them.
