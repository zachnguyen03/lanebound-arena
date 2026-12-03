# Coaches, staff and training that matter (Manager) — design

Date: 2026-12-03. Scope: Manager game only (`apps/manager`, shared `sim/` read-only). Career (`apps/career`, `packages/career`, `arena-manifest.json`) is out of scope and must not be touched.

## Intent

Today staff and training barely touch the game, and nothing shows what they do. A head coach is a name, a 3-20 rating and a wage; the coach rating (round((2×head + strategy)/3)) shifts each starter's Decision by (rating − 10) × 0.6, i.e. −4.2 to +6, in matches. That shift stays as is. A development coach changes growth by ±25%. An analyst shortens scouting by a few days. Each training drill adds about +0.015 a week to its attributes. AI clubs get a random game plan at world creation and keep it forever, so they have no identity.

The head coach becomes what makes a club itself: how it drafts, which cards it loads, its game plan and how it handles morale. A coaching change at an AI club changes how that club plays. For the user, the head coach's style gives a bonus when the user plays in that style, so hiring is a real choice. Training becomes a weekly decision that prepares for this week's matches.

This is issue #2 of five raised by the user (2026-12-03). The others (AI transfers and scrims, finance, rankings and invitationals, card stats page) are separate projects; this one also delivers the "team identity" part of #1.

## Goals

- Every head coach has a style: draft style, card style, preferred plan, mental style. AI clubs play by their coach's style.
- The user's head coach gives a **fit bonus** when the user's game plan matches the coach's preferred plan. The coach's mental style always applies.
- AI clubs sack and hire coaches; identity can change mid-season; the news reports it.
- Strategy coach, development coach and analyst have bigger, visible effects.
- Training gives **short-term sharpness**: this week's drills give specific match bonuses for this week's matches. Long-term drill growth stays, larger.
- A Staff panel states each staff member's effect in plain numbers.

## Non-goals

- AI-to-AI transfers, AI scrims, finance rework, rankings and invitationals, card stats page (other projects).
- In-match manager decisions (the plan stays fixed for the game).
- Changes to the shared sim (`sim/`). Changes to how existing Tactic Cards behave.

## Anti-goals

- A coach style or plan that wins far more than the others at equal strength (target: no style above 53% win rate head-to-head at equal strength).
- A fit bonus so large the user must always play their coach's plan. Target: +2 to +4 points of win chance, measured.
- A training week that dominates all others, so the "decision" is always the same plan.
- Effects that are real but invisible again. Every effect in this doc is shown somewhere in the UI with a number.
- Passive bonuses cluttering the reveal feed or being mistaken for loaded Tactic Cards.
- Breaking existing saves.

## Approaches considered

How the match-time bonuses (fit bonus, training sharpness) reach the engine:

- **A. Attribute multipliers**, like morale and condition today (`calendar.js` enginePlayer). Least code, but every bonus becomes a generic stat bump; fight drills and objective drills feel the same. Rejected.
- **B. Hidden passive cards (chosen by the user).** Each bonus is an invisible, always-on team card using the existing `upfront` trigger (applies at tick 1, emits no `card_fire`) and existing card stats with `target: 'team'` (`dmg`, `taken`, `cap`, `ms`). Specific flavour per drill, no new sim code, and `coach-fit.mjs` can measure each one. Cost: passive cards must sit outside the loadout rules (3 cards, 6 Focus, per-player, rest, Fearless) and need measured rows for the fast engine.
- **C. New team modifiers in `sim/`.** Most precise, but changes shared combat code and its tests for nothing B cannot do. Rejected.

The AI-side identity (draft weights, card choice, plan, morale, coach market) is Manager logic in every approach.

## Design

### Coach style (head coach only)

`makeStaff` (`world.js`) gives a head coach `style`:

| Field | Values | Effect |
|---|---|---|
| `draft` | `comfort`, `meta`, `counter`, `wildcard` | AI draft weights (below) |
| `cards` | `tags` (1-2 of the card tags: fight, objective, comeback, early, scale), `risk`: `safe` / `balanced` / `gambler` | AI loadout choice (below) |
| `plan` | a `PLAN_PRESETS` key (`standard`, `early`, `scale`, `split`, `objective`) | AI club plan; user fit bonus |
| `mental` | `motivator`, `disciplinarian`, `players` | morale for any club, user included |

The rating (3-20) stays as quality: it scales how strongly the style shows (fit bonus size, mental effect size, draft sharpness). Only the head coach has a style; other staff keep rating only.

**Draft** (`draft.js` `aiChoice` prefs; strategy coach rating sharpens it):
- `comfort`: weight on player comfort (`effProf`) up, meta down.
- `meta`: weight on patch strength (`meta`) up.
- `counter`: bans weight the opponent's comfort picks more; picks prefer denying the opponent's comfort champions when close in value.
- `wildcard`: higher random noise, so the club surprises.
- Noise shrinks as the strategy coach's rating rises; a club without a strategy coach uses its head coach's rating instead (lower tiers have only a head coach). Today's noise (0.03 picks, 0.04 bans) is the midpoint. Draft prefs become per club (today `draftPrefs(W)` is world-level; both `gameJob` and `matchday.js` call it).

**Cards** (`cards.js` `cardValue` / `bestLoadout`): today's plan-tag nudge (+0.005) is replaced by the coach's `tags` nudge. `gambler` adds +0.01 to gamble cards (enough to prefer near-neutral gambles, not to load clearly losing ones like Glass Cannon). `safe` skips gamble cards unless their measured gain is +3 points or more. AI clubs use it; the user's Auto button keeps using the plan nudge.

**Plan**: an AI club's `t.plan` is its head coach's `plan`. A new coach brings a new plan.

**Mental style** (morale, any club):
- `motivator`: series-loss morale drop halved; weekly morale drifts up toward 75 after a losing week.
- `disciplinarian`: win and loss swings ×1.5; `demand` team talks gain +3.
- `players`: swings ×0.6; morale never drops below 45 and never rises above 85; promises break less often (one extra grace week).
- Size scales with rating (rating 20 = full effect above, rating 3 = about a third).

### Fit bonus (user and AI alike)

When a club's plan matches its head coach's `plan` (match = same `preset` and `posture` as that `PLAN_PRESETS` entry; the five presets are unique on those two fields, so tweaking focus or protect keeps the fit; do not reuse `cards.js` `planKey`, which can never return `objective`), the club fields a hidden passive card for the game: team `dmg` +x from the start, x scaled by coach rating, tuned so the measured win gain is +2 to +4 points at rating 14. AI clubs always match; the user matches only if they choose the coach's plan. The Tactics screen shows "Coach fit: +N% (Aggressive plan)" or "No fit: your coach prefers Scale and teamfight".

### Training sharpness

Sharpness at a match = the last 10 completed sessions (a rolling window, so a Wednesday match counts Mon-Tue of this week plus Wed-Fri of last week). Editing the plan changes future sessions only. Each drill maps to one passive card stat (starting values, to be measured and tuned):

| Drill | Sharpness effect (team, whole game) |
|---|---|
| Teamfight scrim | `dmg` +1% per session |
| Skirmish drills | `ms` +1% per session |
| Macro rotations | `cap` (capture speed) +2% per session |
| VOD review | `taken` −1% per session |
| Mental coaching | no card; +1 morale per session for starters (applied when the session runs) |
| Aim drills, Mechanics | `dmg` +0.5% per session |
| Champion practice | unchanged (comfort) |
| Rest | no sharpness; restores condition as today |

Each effect caps at 3 sessions' worth, so spreading drills matters and stacking one drill does not dominate. Fatigue per drill stays as today, so heavy weeks still cost condition. Long-term growth from drills rises from 0.015 to 0.06 per session per attribute (4×), for every club, but drill growth stops once the player's overall reaches their potential (no league-wide inflation past potential).

AI clubs train by coach style: an `early` coach runs skirmish-heavy weeks, `objective` runs macro-heavy weeks, and so on (one fixed week per plan, plus rest).

### Passive cards (the mechanism)

- Built per game in `engineTeam` (`calendar.js`) from the club's fit and training state; passed to the sim with the loaded cards but flagged `passive: true`.
- Not part of the pool, loadout rules, Focus, per-player limit, rest or Fearless bookkeeping; never drawn by `bestLoadout`.
- Reveal feed: passive cards do not emit visible card reveals in the live feed; the post-game report shows them in one line ("Training: +3% damage, +6% capture speed. Coach fit: +3% damage.").
- Fast engine: `fastsim.js` adds their measured win gain like loaded cards, from measured rows (same rule as `CARD_STATS`: no invented numbers; measure with `coach-fit.mjs` before shipping).

### Other staff

- **Strategy coach**: sharpens the club's draft (less noise, see above). For the user, a draft hint: on the user's pick turn, the strategy coach suggests one counter-pick with a one-line reason; rating sets how often the hint is the best available pick.
- **Development coach**: growth effect widened from ±25% to ±50% (`develop`). The squad screen shows each player's growth over the last 4 weeks and the development coach's share of it.
- **Analyst**: the opponent scouting report (`scrims.js` `scoutReport`) adds the opponent coach's style (draft, cards, plan, mental) and their two likeliest bans; analyst rating 12+ adds the opponent's likely card tags. Faster scouting stays.

### Coach market

- AI clubs sack their head coach after 6 straight league series losses (cup and playoff series do not count), or when they finish a split in the bottom two of a top-tier league. A coach is safe for their first 26 weeks, and a club sacks at most once per season. The replacement is generated at the club's reputation level (`makeStaff(W, rep)`), not taken from the user's `staffMarket` pool, so AI hires never drain the user's candidates and no AI staff budget is needed.
- Staff pool candidates show their style. Wage keeps rating-based pricing, plus +20% for coaches rated 15+.
- News story on every AI coaching change ("X sacks coach; new coach brings an aggressive, gamble-heavy style").
- The user's board is not involved in coach hiring (unchanged).

### Visibility

- **Staff panel** (Club screen): each staff member with role, rating and effect in numbers, e.g. "Head coach — Motivator, Early aggression, 14: morale loss after defeats −50%, fit bonus +3% damage with Early aggression."
- **Tactics screen**: coach fit line (above).
- **Training screen**: this week's sharpness totals next to the schedule.
- **Team pages** (AI clubs): coach name and style, so the user can see a club's identity.

### Saves

`SAVE_VERSION` 7 → 8. On load, give every existing head coach a style (seeded from the coach id, so it is stable); set each AI club's plan to its coach's plan; existing user plans are kept.

## Measurement and ship bar

- `coach-fit.mjs` measures each passive card: fit bonus at ratings 6, 14, 20; each sharpness stat at 1 and 3 sessions.
- Fit bonus at rating 14: +2 to +4 win points. Any single sharpness stat at cap: no more than +3 points. A full "best" training week: no more than +5 points.
- Plans head-to-head at equal strength, and each draft style against the others: no more than 53%, measured with paired seeds (same seeds, sides swapped) and at least 3200 games per pairing so the error is about ±0.9 points. If a plan is outside the bar, retune that plan's fit bonus or sharpness, not the plan presets.
- Measured rows go into the fast engine's table; until measured, no row (no invented numbers).

### Measured results (Task 10, `apps/manager/test/coach-fit.mjs`)

Full engine, even lineups on a random balance patch, paired seeds (each seed played twice, sides swapped). 95% CI is over seeds; because the two games of a seed are correlated it is about +-1.5 points at 3200 games (+-1.0 at 6400), wider than the +-0.9 of independent games.

Slopes (one passive team card on one side, 6400 games each): dmg +0.06 -> +13.7 points; ms +0.06 -> +1.1; cap +0.12 -> +1.0; taken -0.06 -> +14.5. `PASSIVE_STATS` = gain / amplitude: dmg 2.276, ms 0.185, cap 0.082, taken -2.424. Damage and damage taken are about 12 times as strong as move speed and capture per unit, so the first guesses (FIT_DMG 0.04, vod -0.01) were far above the bar (fit at 14 would have been +7.0, dmg cap +13.7, best week +18.7). Retuned: `FIT_DMG` 0.017; per session teamfight dmg +0.002, aim and mechanics dmg +0.001, aggression ms +0.015, macro cap +0.03, vod taken -0.003.

| Measure (after tuning) | Derived from slopes | Direct run (3200 games) | Bar |
|---|---|---|---|
| Fit at rating 6 (dmg 0.0077) | +1.8 | | |
| Fit at rating 14 (dmg 0.0130) | +3.0 | +3.1 +- 1.4 | +2 to +4 |
| Fit at rating 20 (dmg 0.0170) | +3.9 | +2.7 +- 1.5 | |
| dmg at cap (9 sessions, 0.012) | +2.7 | | <= +3 |
| taken at cap (3 vod, -0.009) | +2.2 | | <= +3 |
| ms at cap (3 aggression, 0.045) | +0.8 | | <= +3 |
| cap at cap (3 macro, 0.09) | +0.7 | | <= +3 |
| Best week (3 vod, 3 teamfight, 3 aggression, 1 macro) | +4.6 | +4.3 +- 1.4 | <= +5 |

Sharpness at 1 session is the per-session value times the slope (vod -0.003 -> +0.7, teamfight +0.002 -> +0.5, aim/mechanics +0.001 -> +0.2, aggression +0.015 -> +0.3, macro +0.03 -> +0.2 points).

Plans vs `standard`, equal strength, 3200 games each (no fit / both sides with a rating-14 fit card; these ran at FIT_DMG 0.04 on both sides, so the fit is symmetrical): early 38.7% / 38.4%, scale 52.3% / 52.9%, split 39.3% / 40.1%, objective 43.8% / 43.7%. No plan above 53%, but early, split and objective lose 6 to 11 points to standard; one fit card (+3) does not make them competitive. Plan presets are out of scope for tuning here.

Draft styles vs neutral weights (rating-14 head, same strategy coach on both sides), 3200 games each: comfort 49.7%, counter 50.5%, meta 52.6%, wildcard 49.8%. All within the bar.

## Tests

- Coach style generation, seeded migration, and AI plan following the coach.
- `aiChoice` with each draft style picks differently on the same draft state (comfort vs meta vs counter); noise shrinks with strategy rating.
- `bestLoadout` with `safe` never includes gamble cards; `gambler` prefers them when legal.
- Mental style morale changes after a series loss and win, per style.
- Fit: matching preset + posture gives the bonus; changing focus or protect keeps it.
- Passive cards: excluded from `loadoutError`, pool, rest and Fearless; present in the sim payload; no live-feed reveal.
- Sharpness cap at 3 sessions; rolling window of the last 10 completed sessions.
- Coach sacking after 6 straight league series losses; news story queued.
- Determinism: same seed and inputs give the same summary.

## Decisions I made (the user can override)

- Fit is judged on the game plan only (preset + posture), so it is easy to understand and to show.
- Sharpness uses a rolling window of the last 10 sessions.
- 4× drill growth applies to every club, capped at potential.
- AI replacement coaches are generated, not drawn from the user's pool.
- Mental coaching gives morale instead of tenacity (tenacity is a CC-duration cut and +2% would not be measurable).
- `safe` and `gambler` card styles are bounded so neither loads clearly losing cards or skips clearly winning ones.
- Only the head coach has a style; strategy coach, development coach and analyst stay rating-only.
- Mental style applies to the user's club too (the user does not override it).
- All numbers in this doc are starting values; measurement sets the final ones within the ship bar.

## Left to the builder

- Exact draft weights per style and the noise curve, within the intent.
- How passive cards are flagged and filtered in the existing card runtime and feed.
- Exact AI training weeks per plan.
- Staff panel layout.
