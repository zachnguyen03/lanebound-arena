# Lanebound real-LoL dataset (2026 season, Worlds 2026 rosters)

Research output only. No repo code was changed. Built 2026-11-30 from Leaguepedia (primary), with one Liquipedia cross-check.

## Files
| file | contents |
|---|---|
| `leagues.json` | region → real league mapping, team count per tier, the source for each lower tier |
| `teams.json` | 120 clubs: name, Leaguepedia page, official short tag, league, tier, colour (always null, see gaps), reputation 1-100 with its parts, 2026 standing, Worlds/MSI 2026 place, roster source, and the `filler` slots that need generated players |
| `players.json` | 589 real players: ign, real name, nationality, birth year, age in 2027, role, team, starter/sub, rating 30-97, a one-line basis, source URL |
| `gaps.json` | every gap (missing starter roles, filler slots, missing tags or player records), every mid-season roster conflict and how it was resolved, real teams left unused, Worlds teams left out |
| `sources.md` | URLs per league |
| `validation.txt` | output of `python3 validate.py` |
| `cq.py`, `fetch*.py`, `assemble.py`, `score.py`, `build.py`, `validate.py` | the reproducible pipeline. Raw API responses are cached in `raw/`, so a rerun is offline. |

Rebuild with `python3 assemble.py >/dev/null && python3 build.py && python3 validate.py`.

## Region mapping
| game region | real league | 2026 top-league teams | game's current size |
|---|---|---|---|
| Eastern Crown | LCK (League of Legends Champions Korea) | 10 | 10 |
| Jade Delta | LPL (Tencent LoL Pro League) | 14 (Splits 1-2; only 12 played Split 3) | 14 |
| Westmark | LEC (LoL EMEA Championship) | 10 | 10 |
| Frontier | LCS (League of Legends Championship Series; in 2026 the name LCS replaced "LTA North") | 8 | 8 |
| Sunward | LCP (League of Legends Championship Pacific) | 8 | 8 |

All five real team counts match the game's current sizes, so no change is needed. For the LPL: Oh My God and Ultra Prime played Splits 1-2 but are not on the Split 3 or Grand Finals rosters, so their Split 2 roster is used as their "final 2026 split". Leaguepedia doesn't say why they missed Split 3.

Lower tiers (tier 1 = 8 clubs, tier 2 = 6 clubs):
- **LCK.** Tier 1 is the LCK CL top 8 (Season Playoffs, then the Rounds 3-4 record). Tier 2 is LCK CL places 9-10 plus the top 4 of the LCK Academy Series 2026 2nd Championship.
- **LPL.** China held no LDL in 2026; Leaguepedia lists no Chinese secondary league for 2026. Tier 1 is the 6 squads of the LPL Youth Academy 2026 (Nov 2026) plus 2 generated clubs. Tier 2 is 6 generated clubs. The WBG, OMG, LNG and UP youth squads shared players with their main LPL rosters. Those players stay on the main team, so the youth squads are thin.
- **LEC.** Tier 1 is EMEA Masters 2026 Summer Main Event places 1-8. Tier 2 is places 9-14, chosen from the 9-16 group by group-stage record. Real academies included: MKOI Fénix, KC Blue, G2 NORD, Team Heretics Academy.
- **LCS.** Tier 1 is the 8 NACL 2026 Summer playoff teams. Tier 2 is NACL Summer places 9-10 (CCG, Blue Otter) plus the 4 Summer Promotion non-qualifiers. Three of those four lost most of their players to NACL clubs and are mostly filler.
- **LCP.** Tier 1 is PCS 2026 Summer (8 teams, Taiwan/HK/Macao, including CFO Academy and GZ Academy). Tier 2 is VCS 2026 Summer (6 teams, including MVK Academy). LJL and the LCP Wildcard League are not used. Swapping VCS into tier 1 is a reasonable alternative.

## Roster method
1. **Defining roster.** For each team I used its Worlds 2026 roster (Main Event, else Play-In). Teams that weren't at Worlds use the last event of their final 2026 split (playoffs, then play-in, then regular season). Subs come from the same final split's tournament rosters.
2. **Starters.** The starter for each role is the player with the most games (Leaguepedia ScoreboardPlayers) in the defining event, then across the split, then by roster order.
3. **Players listed on two teams** (mid-season moves). Each player goes to exactly one team: a top-league team beats a lower tier, and then the team they last played a game for wins. All 39 resolved conflicts are listed in `gaps.json → roster_moves_resolved`. Examples: Jiejie ended at EDG and Xiaohao at WBG (they swapped during Split 3); Breathe ended at AL; Flandre is a BLG sub.
4. **Squad sizes.** Top-league squads are 8 and lower tiers 7. Real 2026 tournament rosters list only 5-7 players, so empty slots are listed in each team's `filler` array (role given for missing starters, `null` for subs) for the game to generate. No names were invented. Lower-tier teams that listed more than 7 players kept their starters plus the subs with the most games; the dropped names are in gaps.
5. **Coaches are excluded.** Roles map Bot → Carry.
6. **Rosters are as of Worlds 2026 or the end of the final split.** Off-season moves for 2027 are not applied.

## Team reputation formula (1-100)
- **Top league:** `rep = floor[league] + mult[league] × 32 × (N − rank)/(N − 1) + worlds26 + msi26`, capped at 100.
  - floor: LCK 36, LPL 34, LEC 28, LCS 24, LCP 22.
  - mult: LCK 1.0, LPL 1.0, LEC 0.8, LCS 0.65, LCP 0.6.
  - rank is the final 2026 domestic standing: playoffs place first, then play-in, then regular season. For the LPL it is the LPL 2026 Grand Finals place, then Split 3, then Split 2.
  - worlds26: 1st 30, 2nd 26, 3-4 22, 5-8 17, 9-11 13, 12-14 10, 15-16 7, 17-19 5.
  - msi26: 1st 8, 2nd 6, 3rd 5, 4th 4, 5-6 3, 7-8 2, other 1.
- **Tier 1:** `14 + m × 24 × (8 − pos)/7`. **Tier 2:** `6 + m × 14 × (6 − pos)/5`. m: LCK 1.0, LPL 0.9, LEC 0.9, LCS 0.75, LCP 0.7.
- Each team's `reputation_parts` shows the terms.
- Results: BLG 100, GEN 94, T1 86, HLE 85, IG 83 … Dignitas 24, Fukuoka SoftBank HAWKS 22.

## Player rating formula (30-97)
- **Top league:** `50 + 0.36 × team_rep + career_bonus − 6 if sub`, capped at 95.
- **Tier 1:** `38 + 0.6 × team_rep + 0.5 × bonus − 4 if sub`. **Tier 2:** `36 + 0.6 × team_rep + 0.5 × bonus − 4 if sub`. Both are capped at 65.
- **career_bonus** (capped at 10). Each placement is scaled by 0.88^(2026 − year), so recent results count more.
  - Worlds: win 3.0, final 1.6, semis 0.8.
  - MSI: win 1.6, final 0.8, top 4 0.3.
  - Domestic playoff titles: LCK/LPL 0.6, LEC/EU LCS 0.4, LCS/NA LCS 0.3, others 0.2, with this part capped at 3.
- Resulting averages for starters: top league 68.8, tier 1 52.5, tier 2 43.3. Stars land at 89-95.
- Each player's `basis` line gives the team context and the accolades used.

### Top 15
| # | player | role | team | rating | basis |
|---|---|---|---|---|---|
| 1 | Bin | Top | Bilibili Gaming | 95 | Bilibili Gaming LPL 2026 #2/14, Worlds 2026 #1, MSI 2026 #2; Worlds champion 2026; Worlds finalist 2020, 2024; MSI champion 2022; 6 domestic playoff title(s) |
| 2 | Knight | Mid | Bilibili Gaming | 95 | Bilibili Gaming LPL 2026 #2/14, Worlds 2026 #1, MSI 2026 #2; Worlds champion 2026; Worlds finalist 2024; MSI champion 2023; 8 domestic playoff title(s); Worlds 2026 Finals MVP (Liquipedia) |
| 3 | ON | Support | Bilibili Gaming | 95 | Bilibili Gaming LPL 2026 #2/14, Worlds 2026 #1, MSI 2026 #2; Worlds champion 2026; Worlds finalist 2024; 5 domestic playoff title(s) |
| 4 | Canyon | Jungle | Gen.G | 94 | Gen.G LCK 2026 #1/10, Worlds 2026 #2; Worlds champion 2020; Worlds finalist 2021, 2026; MSI champion 2024, 2025; 7 domestic playoff title(s) |
| 5 | Ruler | Carry | Gen.G | 94 | Gen.G LCK 2026 #1/10, Worlds 2026 #2; Worlds champion 2017; Worlds finalist 2016, 2026; MSI champion 2023, 2025; 6 domestic playoff title(s) |
| 6 | Viper | Carry | Bilibili Gaming | 94 | Bilibili Gaming LPL 2026 #2/14, Worlds 2026 #1, MSI 2026 #2; Worlds champion 2021, 2026; 5 domestic playoff title(s) |
| 7 | Chovy | Mid | Gen.G | 93 | Gen.G LCK 2026 #1/10, Worlds 2026 #2; Worlds finalist 2026; MSI champion 2024, 2025; 7 domestic playoff title(s) |
| 8 | Kiin | Top | Gen.G | 92 | Gen.G LCK 2026 #1/10, Worlds 2026 #2; Worlds finalist 2026; MSI champion 2024, 2025; 4 domestic playoff title(s) |
| 9 | Xun | Jungle | Bilibili Gaming | 92 | Bilibili Gaming LPL 2026 #2/14, Worlds 2026 #1, MSI 2026 #2; Worlds champion 2026; 3 domestic playoff title(s) |
| 10 | Faker | Mid | T1 | 91 | T1 LCK 2026 #3/10, Worlds 2026 #3, MSI 2026 #5; Worlds champion 2015, 2016, 2023, 2024, 2025; Worlds finalist 2017, 2022; MSI champion 2016, 2017; 6 domestic playoff title(s) |
| 11 | Gumayusi | Carry | Hanwha Life Esports | 91 | Hanwha Life Esports LCK 2026 #2/10, Worlds 2026 #9, MSI 2026 #1; Worlds champion 2023, 2024, 2025; Worlds finalist 2022; MSI champion 2026; 1 domestic playoff title(s) |
| 12 | Keria | Support | T1 | 91 | T1 LCK 2026 #3/10, Worlds 2026 #3, MSI 2026 #5; Worlds champion 2023, 2024, 2025; Worlds finalist 2022; 1 domestic playoff title(s) |
| 13 | Oner | Jungle | T1 | 91 | T1 LCK 2026 #3/10, Worlds 2026 #3, MSI 2026 #5; Worlds champion 2023, 2024, 2025; Worlds finalist 2022; 1 domestic playoff title(s) |
| 14 | Duro | Support | Gen.G | 89 | Gen.G LCK 2026 #1/10, Worlds 2026 #2; Worlds finalist 2026; MSI champion 2025; 3 domestic playoff title(s) |
| 15 | Zeus | Top | Hanwha Life Esports | 89 | Hanwha Life Esports LCK 2026 #2/10, Worlds 2026 #9, MSI 2026 #1; Worlds champion 2023, 2024; Worlds finalist 2022; MSI champion 2026; 2 domestic playoff title(s) |

## Gaps (full list in gaps.json)
- **Generated clubs (8):** LPL tier 1 slots 7-8 and all 6 LPL tier 2 slots. No real 2026 Chinese tier-2/3 league exists on Leaguepedia.
- **Teams missing a sourced starter** (filler starter needed): 11 teams, including Oh My God (LPL, Support), Kiwoom DRX Challengers (Support), the UP/LNG/WBG/OMG youth squads, Apex Mission Impossible, Lotus, Nine Lives, CFO Academy (Jungle) and MVK Academy (Jungle).
- **Filler slots:** 301 in total. Most top-league teams have only 5-6 real players for 8 slots.
- **Colours:** null for every team. Neither Leaguepedia's Teams table nor the roster tables record a team colour.
- **Tags:** missing for the 4 LPL youth squads, LYA-A, LYA-B and Saigon Dino.
- **Player records:** 28 players have no Leaguepedia Players record. Their real name and birth year are null and nationality comes from the roster flag.
- **Birth year:** null for 83 players in total.
- **Worlds 2026 teams left out:** FURIA (#18) and LØS (#9-11) are Brazilian CBLOL teams, and Brazil has no game region.

## Uncertain points
- **Starter picks.** Starters are picked by games played. KDRX (Aiming over LazyFeel) and MVK (Gury over SanSan) were close calls.
- **LPL ranking.** The LPL "domestic rank" uses the LPL 2026 Grand Finals: AL 1st, BLG 2nd. BLG won Split 3 and Worlds, so they still get rep 100.
- **Missing early titles.** The domestic-title count misses pre-2016 OGN Champions titles (pages not named LCK/). This only matters for Faker-era veterans, who already hit the bonus cap.
- **MSI 2026 showmatch.** The "Team Baron/Team Dragon" showmatch rows were ignored.
- **Off-season.** Today is 30 Nov 2026, mid off-season. Rosters reflect 2026 as played, not announced 2027 moves.
- **Liquipedia cross-check.** Only Worlds 2026 was cross-checked (Knight Finals MVP for BLG); everything else is Leaguepedia only.

## Validation
`python3 validate.py` (exit 0):
```
teams=120 players=589 (starters=538, subs=51) filler slots=301
  Eastern Crown LCK: tier0=10 tier1=8 tier2=6 (game top-league size 10)
  Jade Delta    LPL: tier0=14 tier1=8 tier2=6 (game top-league size 14)
  Westmark      LEC: tier0=10 tier1=8 tier2=6 (game top-league size 10)
  Frontier      LCS: tier0=8 tier1=8 tier2=6 (game top-league size 8)
  Sunward       LCP: tier0=8 tier1=8 tier2=6 (game top-league size 8)
CHECK 5 starters covering all roles (sourced + flagged filler): PASS
CHECK no player on two teams: PASS
CHECK tier counts match leagues.json: PASS
STRICT (sourced players only) teams lacking 5 real starters: 19
   - Oh My God (4 sourced starters; filler roles ['Support'])
   - Kiwoom DRX Challengers (4 sourced starters; filler roles ['Support'])
   - Ultra Prime (Youth Academy squad) (1 sourced starters; filler roles ['Top', 'Jungle', 'Mid', 'Support'])
   - LNG Esports (Youth Academy squad) (1 sourced starters; filler roles ['Top', 'Mid', 'Carry', 'Support'])
   - Weibo Gaming (Youth Academy squad) (4 sourced starters; filler roles ['Mid'])
   - Oh My God (Youth Academy squad) (4 sourced starters; filler roles ['Jungle'])
   - Apex Mission Impossible (2 sourced starters; filler roles ['Top', 'Mid', 'Support'])
   - Lotus (3 sourced starters; filler roles ['Carry', 'Support'])
   - Nine Lives Esports (2 sourced starters; filler roles ['Top', 'Jungle', 'Mid'])
   - CTBC Flying Oyster Academy (4 sourced starters; filler roles ['Jungle'])
   - MVK Esports Academy (4 sourced starters; filler roles ['Jungle'])
   - lpl-t1-generated-7 [generated club] (0 sourced starters; filler roles ['Top', 'Jungle', 'Mid', 'Carry', 'Support'])
   - lpl-t1-generated-8 [generated club] (0 sourced starters; filler roles ['Top', 'Jungle', 'Mid', 'Carry', 'Support'])
   - lpl-t2-generated-1 [generated club] (0 sourced starters; filler roles ['Top', 'Jungle', 'Mid', 'Carry', 'Support'])
   - lpl-t2-generated-2 [generated club] (0 sourced starters; filler roles ['Top', 'Jungle', 'Mid', 'Carry', 'Support'])
   - lpl-t2-generated-3 [generated club] (0 sourced starters; filler roles ['Top', 'Jungle', 'Mid', 'Carry', 'Support'])
   - lpl-t2-generated-4 [generated club] (0 sourced starters; filler roles ['Top', 'Jungle', 'Mid', 'Carry', 'Support'])
   - lpl-t2-generated-5 [generated club] (0 sourced starters; filler roles ['Top', 'Jungle', 'Mid', 'Carry', 'Support'])
   - lpl-t2-generated-6 [generated club] (0 sourced starters; filler roles ['Top', 'Jungle', 'Mid', 'Carry', 'Support'])
ERRORS 0
WARNINGS 0
```
