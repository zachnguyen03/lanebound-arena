# Lanebreak Manager — Game Design Document

**Version:** v1.0 (2026-12-05)  
**Scope:** Lanebreak Manager (`apps/manager`) running on the deterministic Lanebound Arena simulation (`sim/`), with embedded Watch live-match rendering (`apps/watch`).

---

## 1. Overview & Pillars

Lanebreak Manager is a browser esports-management game in the Football Manager / Teamfight Manager mould. You run a 5v5 MOBA club across a multi-region pyramid, shaping outcomes through roster building, training, coach hiring, tactic card loadouts, draft, pre-game blueprints, and live mid-game coaching calls.

- **Decisions, not reflexes.** You never pilot a champion. Every lever is a manager's or coach's lever: roster, draft, cards, training, blueprint, and live calls.
- **High-impact, readable strategy.** Match outcomes trace directly to player skill, champion draft, tactic cards, coach identity, and in-game strategy — every bonus and tradeoff is surfaced with real numbers in the UI.
- **Deterministic & replayable.** Every full-engine match is seeded and deterministic. Live mid-game calls branch from the exact tick they are issued and are preserved in saved replays.
- **Zero install.** Runs in any modern browser (Vite bundle + Web Worker) and saves locally in compressed IndexedDB slots.

---

## 2. Core Loop

1. **Between matches (Calendar & Club):** Advance day by day or sim to the next fixture. Weekdays run your 10-session training week (building attribute growth, champion mastery, and match-day sharpness); Mondays resolve wages, sponsors, scrims, development, and weekly news.
2. **Pre-match (Tactics → Cards → Draft):**
   - Set your **Game Plan Blueprint** (Doctrine, Posture, Focus, Carry Peel, Ult Discipline, Per-Role Map Duties, and up to 3 Conditional Auto-Pivot Rules).
   - Secretly load up to **3 Tactic Cards** (within the 6 Focus budget, respecting series Fearless & post-match Rest).
   - Execute the **12-step Draft** with live **Comp Fit %**, card trigger status, strategy coach suggestions, opponent scouting intel, and a pre-game **Team Talk**.
3. **Live Match (Watch Stage + Live Strategy Console):** Watch the 5v5 match unfold live on the embedded Watch arena canvas at 1×/2×/4× or pause. React to the opponent's doctrine and game state with **Live Plan Pivots** and **Tactical Shouts**.
4. **Post-match & Season Progression:** Review class-relative player ratings, MVP, card reveals, strategy breakdown, and click any event to replay that moment. Compete across Spring Split, Vernal Invitational, Summer Split, Playoffs, and the Grand Convergence.

---

## 3. Match Engine

Every full-engine match runs on `sim/simulate.ts` via `apps/manager/js/engine.ts` (`runFull` / `resummarizeConfig`).

- **Points Mode (`objectives: points`):** Three capture points (North, Centre, South) with Round-3 teamfight AI (`TEAMFIGHT_R3`), sandbox constants, and kit balance patches.
  - **Scoring:** +1 per kill, +1 every 15 s while holding majority (2+ points), +1 per fight claim, +1 for a shutdown bounty, +1 for a 3-point sweep.
  - **Win condition:** First to **28 points**, or leader at the **4:00** clock (tiebreakers: point control time, takedowns).
- **Milestones (`sim/milestones.ts`):**
  - **Kill Streaks:** 3+ kills without dying puts a unit on fire (`+5%` damage; `spree` at 3 & 5).
  - **Shutdowns:** Killing an on-fire enemy awards `+1` bonus kill point.
  - **Anchor:** Holding an owned point for 20 s straight grants `−10%` damage taken while remaining on it.
  - **Sweep:** Holding all 3 points simultaneously for 10 s awards `+1` objective point.
- **Attribute Scaling (`attr_scaling: true`):**
  - Six core attributes (`Aim`, `Reflexes`, `Execution`, `Decision Making`, `Positioning`, `Teamwork`) map from career 1–99 to sim scale (`+10`, so career 60 = sim 70), modified by traits, morale, condition, off-role penalty, team chemistry, coach rating (`Decision`), and daily form roll (`Resilience` narrows variance; `Clutch` boosts high-stakes series).
  - `attrDamageMult` scales combat damage dealt and taken around 70 so roster skill gaps strongly drive win rates (~61% at gap 4, ~68–70% at gap 8, ~84–87% at gap 16).
- **Career Balance Layer (`engine.ts`):** Layers `BASE_MODS`, class damage/heal multipliers (`CLASS_DMG`), per-champion trims (`CHAMP_DMG`), `KIT_OVERRIDES`, and 3 seasonal patches on top of `SANDBOX_KIT_PATCH`.
- **Class-Relative Match Ratings (`CLASS_MEANS`, `CLASS_RATING_PROFILES`, `rate()`):** Every player receives an outcome-independent 1–10 rating benchmarked against their specific `Role/Class` baseline (e.g. `Warden/Tank` vs `Warden/Enchanter`, `Rover/Assassin` vs `Rover/Tank`). Separate log/logit-standardised facets — combat participation `(K+A)/min`, inverted deaths/min, damage share, objective/min, and healing/min only for sustain-capable classes (`CLASS_MEANS.heal >= 100`, currently Jungle/Tank, Support/Enchanter, Support/Mage) — are z-clamped to ±2.5 and equally weighted, then scaled per class so every class sits at mean 6.0 / SD ~1.0. Single-game ratings are unshrunk and ignore match result; game MVP is still picked from the winning team. Aggregate/season/series/award ratings use empirical-Bayes shrinkage `n/(n+k)` toward 6.0 (`shrinkRating`, shared `DEFAULT_RATING_SHRINK_K = 6`). Regenerate baselines with `npx tsx apps/manager/test/rating-fit.mjs all 150` (full engine) and `... fast 150` (fast engine).
- **Fast Statistical Engine (`js/fastsim.js`):** Used for bulk lower-tier / background matches (configurable in Settings: *Fast*, *Top leagues* [default], or *Every game*). Models win probability via calibrated logistic regression over lineup strength, patch value, Tactic Cards, training/coach passives, and **strategy matchup + comp fit**. Your own matches always run on the full sim.

---

## 4. In-Game Strategy

*New in v1.0 (`sim/strategy.ts`, `js/strategy.js`, `MatchConfig.strategy`).* Strategy is a first-class, high-impact system spanning pre-game planning, draft synergy, automated conditional pivots, and live mid-game coaching.

### 4.1 Four Tactical Doctrines & Counterplay Triangle

| Doctrine | ID | Map Shape & Behavior | Base Tradeoffs | Beats | Loses To |
|---|---|---|---|---|---|
| **Pit Fortress** | `hold_the_pit` | Stack & fortify Centre point | `−7%` dmg taken · `+18%` cap · `−4%` MS | Skirmish Hunt | Map Starve |
| **Skirmish Hunt** | `hunt` | Roaming kill-squad hunting picks & enemy points | `+9%` dmg · `+8%` MS · `+6%` dmg taken | Map Starve | Pit Fortress |
| **Map Starve** | `starve` | 2-1-2 cross-map split avoiding outnumbered fights | `+35%` cap · `+10%` MS | Pit Fortress | Skirmish Hunt |
| **Siege & Scale** | `siege` | Backline protection & ult combo discipline (`Hold R`) | `+20%` CD recovery · `−10%` Carry/Striker taken · `−10%` cap · `−4%` MS | Neutral | Neutral |

- **Counter-Matchup Edge:** When your active doctrine counters the opponent's (`Fortress > Hunt > Starve > Fortress`), you gain **`+6%` damage, `−5%` damage taken, and `+18%` capture speed**, while the countered side takes **`−2%` damage and `+2%` damage taken**.

### 4.2 Draft-to-Doctrine Comp Synergy (0–100%)

Each drafted champion's class is scored against the active doctrine:
- **Pit Fortress:** Loves `Tank`, `Fighter`, `Enchanter`
- **Skirmish Hunt:** Loves `Assassin`, `Fighter`
- **Map Starve:** Loves `Fighter`, `Assassin`, `Marksman`
- **Siege & Scale:** Loves `Mage`, `Marksman`, `Enchanter`

Centered at 70%, comp fit scales combat modifiers from **`−9%` dmg / `+6%` taken** (mismatched draft) up to **`+9%` dmg / `−6%` taken** (high synergy). Comp Fit % is displayed live on the Tactics screen (using starters' comfort picks), during Draft, in the Live Match HUD, and in the Post-Game breakdown.

### 4.3 Blueprint Controls & Conditional Auto-Pivots

On the **Tactics** screen, managers configure their opening blueprint:
- **Core levers:** Doctrine, Posture (`Aggressive` / `Balanced` / `Defensive`, nudged up to ±1 step by team mean `Aggression`), Target Focus (`Auto` or any enemy role), Protect the Carry (`On` / `Off`), and **Ult Discipline** (`Auto` vs `Hold R` for combo windows).
- **Per-Role Map Duties:** Override any starter's out-of-fight assignment (`Auto`, `North`, `Centre`, `South`, `Roam`) directly in `sim/ai/planner.ts`.
- **Conditional Auto-Pivot Rules (up to 3):** Evaluated every 1 s in-game from 8 templates (`behind 4+`, `ahead 4+`, `after 1:30`, `after 2:00`, `enemy holds 2+ points`, `close late`). Firing emits a `strategy_shift` event and updates the active plan immediately.

### 4.4 Live Mid-Game Coaching & AI Adaptation

While watching a live match (`ui/matchday.js` + `ui/watch.jsx`), the **Live Strategy Console** shows your active doctrine & Comp Fit %, the opponent's live doctrine, and your real-time counter status (`COUNTERING` / `COUNTERED` / `Neutral`).

- **Live Plan Pivots (15 s CD):** Change Doctrine, Posture, Focus, or Carry Peel mid-game to counter-adapt or shift tempo.
- **Four Timed Tactical Shouts (20 s duration, 40 s shared CD, max 4/game):**
  - **All-In Pit:** 5-man Centre convergence, `+20%` dmg, `+45%` cap speed, capture through contest — *tradeoff:* `+12%` dmg taken, no carry peel.
  - **Dive Focus:** Hard-focus target (`×2.0` target priority), `+25%` dmg vs target, `+15%` MS — *tradeoff:* `+10%` dmg taken, `−25%` cap speed.
  - **Split & Bleed:** Forced 2-1-2 map split, `+60%` cap speed, `+18%` MS — *tradeoff:* `−12%` fight dmg.
  - **Fortify & Peel:** Full carry peel, `−20%` dmg taken, `+25%` CD recovery, `Hold R` — *tradeoff:* `−10%` dmg, `−10%` MS.
- **Deterministic Branching:** Issuing a pivot or shout appends a `LiveOrder` to `MatchConfig.strategy.live_orders` at `currentTick + 1` and re-simulates instantly (~20 ms). All past ticks `[0..currentTick]` remain byte-identical while the future branches immediately, and every call is preserved in saved replays.
- **AI Mid-Game Adaptation:** AI opponents run style-matched default rules and can counter-pivot mid-game (at 1:10 and 2:20, probability scaled by coach rating) when countered or trailing by 4+.
- **Pre-Game Scouting:** Once one doctrine fills 60% of your last 8 games this season (at least 3), opponents may open with its counter if their draft reaches 58% Comp Fit for it. The chance runs from 33% to 100% with the better analytics rating of their head coach and analyst. The draft room's scouting panel warns you. Mixing doctrines hides your habit, and Siege has no counter.

### 4.5 Measured Impact (`apps/manager/test/strategy.test.mjs`)

On even teams (identical player attributes):
- **Counter-doctrine win rate:** **80%** overall across the triangle (72/90 games).
- **Comp synergy swing:** **97%** for a 90%-fit Siege comp vs the same picks mismatched on Hunt at 60% fit (29/30 games).

---

## 5. Champions, Roles & Meta Patches

- **30 Champions** across 5 roles (`Vanguard`, `Rover`, `Striker`, `Carry`, `Warden`) and 6 classes (`6 Marksmen`, `7 Mages`, `6 Tanks`, `3 Assassins`, `5 Fighters`, `3 Enchanters`), spanning the core roster plus Wave 1 and Wave 2 additions.
- Playing a champion outside its natural role incurs an 85% mastery penalty.
- **Seasonal Patches:** Three patches per season (pre-season, Summer Split, pre-Grand Convergence) nerfing top-performing meta picks and buffing underperformers (±5–12% HP/ATK/CD, capped at ±25%, decaying ×0.7). Tracked in the inbox and Meta tier list.

---

## 6. Draft

- **12-Step Order:** 1 ban each (B, R), then picks `B R R B B R R B B R`. Higher seed starts Blue; sides alternate in Bo3/Bo5 series.
- **Draft HUD:** Displays your loaded Tactic Cards (`Live` / `Dead` / `Likely %`), live **Comp Fit %** for your doctrine, Strategy Coach pick/ban suggestions, opponent scouting intel (recent picks, coach style, resting cards, comfort pools), slot swapping after draft, and a pre-game **Team Talk**.
- **AI Drafting:** AI clubs weigh patch strength, player mastery, team shape and how well each champion's class suits their game plan. Opponents answering your habit draft for the counter plan, and the Strategy Coach's suggestions account for your own plan.

---

## 7. Tactic Cards (51 Cards)

*`js/cards.js`, `sim/cards.ts`.* Before each game, both coaches secretly load up to **3 cards** (budget ≤ **6 Focus**, max 2 from one player, max 1 Signature). Cards stay hidden until triggered, are **Fearless** within a series, and **rest** for 1 (Common), 2 (Rare), or 3 (Epic/Signature) subsequent games. Classic mode disables cards.

- **Card Pools:**
  - **Role & Trait/Attribute Cards:** Derived from each starter's role, traits, top attributes, and overall rating (rarity scales Common ×1, Rare ×1.3, Epic ×1.6).
  - **Personal Cards (5):** Holder-only effects (`Executioner`, `Bloodthirst`, `Momentum`, `Unshakeable`, `Giant Slayer`).
  - **Gamble Cards (8):** Fixed-reward, high-variance 3-Focus cards with fail penalties or upfront drawbacks (`Untouchable`, `Bounty on Your Head`, `Kingslayer`, `Lone Wolf`, `Gatekeeper`, `Clean Sweep`, `Duelist's Wager`, `Glass Cannon`).
  - **Wave-2 Cards (18):** Condition-rich macro, teamfight, and comeback triggers (`Cold Water`, `Dig In`, `Late Bloom`, `Clean Sheet`, `Pit Sitter`, `Bell Lap`, `First In`, `Blow for Blow`, `Shell Cracker`, `Under the Arc`, `Flip the Pit`, `Old Grudge`, `Bodyguard's Oath`, `Not a Scratch`, `Tempo`, `Mixed Company`, `Backs to the Wall`, `Highest Rung`).
  - **Award Signatures (4):** Earned by winning Split MVP (`Pillar of the Split`), Finals MVP (`Finals Poise`), Split/Vernal Title (`Crown of the Split`), or Grand Convergence (`Convergence Crown`).

---

## 8. Coach Identity & Training Sharpness

*`js/coach.js`, `js/club.js`.*
- **Head Coach Identity:** Every head coach has a deterministic style defining their preferred **Game Plan**, **Mental Style** (morale/development cadence), **Draft Style**, and **Card Risk/Tags** (driving AI loadouts).
- **Coach Fit Passive:** Running your head coach's preferred plan grants a match-day team damage bonus scaled by their rating (`coachFit`), shown on Tactics and Post-Game.
- **Training Sharpness:** Your weekly 10-session training plan (`teamfight`, `aim`, `mechanics`, `aggression`, `macro`, `vod`, `champion`, `mental`, `rest`) grants small match-day passive bonuses (`dmg`, `ms`, `cap`, `taken`) visible in the post-game summary.
- **AI Coaching Carousel:** AI clubs adopt their head coach's plan and training week, and can sack underperforming coaches during losing streaks.

---

## 9. Career Mode, People & Club Management

- **World & Calendar:** 5 regions (`Eastern Crown`, `Jade Delta`, `Westmark`, `Frontier`, `Sunward`) × 3 tiers (120 clubs total, supporting both generated and real-world rosters), dated calendar starting Jan 2027, Spring & Summer Splits, double-elimination Playoffs, Vernal Invitational, Grand Convergence, promotion/relegation play-ins, and Season Review rollover.
- **People & Dynamics (`js/people.js`):** Hidden personalities (`Ambitious`, `Loyal`, `Volatile`, `Mentor`, `Lazy`, `Leader`), pair chemistry feeding `Teamwork` and `Decision Making`, expected squad status, contract promises, inbox conversations, team talks, and club rivalries.
- **Club, Transfers & Scouting (`js/club.js`, `js/scrims.js`):** Wage caps by tier, 10+10 first-team/academy squads, two-step transfer negotiation with player trades, progressive scouting reports, weekly scrim partners (mastery + comfort pick intel), 4 upgradable facilities (levels 1–5), 4 staff roles, sponsors, board confidence/targets, and manager reputation/job market.
- **News, Stats & Replays (`js/news.js`, `js/stats.js`, `js/highlights.js`):** Automated weekly news feed across 10 story types, Stats Centre with CSV export and multi-season scopes, weekly Top 5 highlights digest, and full Match Reports with interactive Watch replay scrubbing.

---

## 10. Technical Architecture & Verification

- **Stack:** Vite + ES Modules (`apps/manager/js/*`) + TypeScript simulation (`sim/*`) + React Watch stage (`apps/manager/js/ui/watch.jsx` consuming `apps/watch/src/components/*`).
- **Saves:** Compressed IndexedDB (`CompressionStream` gzip) with 3 manual slots, autosave, `.bak` backups, and JSON export/import.
- **Key Modules:**
  - `sim/strategy.ts` — Doctrines, counterplay, comp synergy, role duties, conditional rules, live orders, AI adaptation
  - `apps/manager/js/strategy.js` — Shared strategy definitions, comp fit, rule templates, AI rule defaults
  - `apps/manager/js/engine.ts` — Full sim adapter (`matchConfig`, `runFull`, `summarizeSim`, `resummarizeConfig`, `rate`)
  - `apps/manager/js/fastsim.js` — Calibrated statistical match engine
  - `apps/manager/js/cards.js` / `sim/cards.ts` — 51 Tactic Cards
  - `apps/manager/js/coach.js` — Coach identity, fit, and training sharpness
  - `apps/manager/js/ui/screens.js`, `matchday.js`, `watch.jsx` — Tactics blueprint, Draft, Live Strategy Console, Watch stage, Post-game & Replays
- **Tests:** `npm run typecheck`, `npm run manager:build`, `npm run manager:test` (including `test/strategy.test.mjs`, `test/cards.test.mjs`, `test/engine.test.mjs`, `test/fastsim.test.mjs`, `test/stats.test.mjs`, `test/people.test.mjs`, `test/news.test.mjs`), and `vitest run` for `sim/` & `packages/`.

---

## 11. Version Changelog (Recent)

| Date | Version | Highlights |
|---|---|---|
| 2026-12-05 | **v1.0** | **Deep In-Game Strategy:** 4 doctrines with RPS counterplay, 0–100% draft comp synergy, per-role map duties, ult discipline, conditional auto-pivot rules, live mid-game plan pivots & 4 tactical shouts with deterministic re-simulation, AI mid-game adaptation, strategy banners & post-game breakdown; class-relative performance ratings (`CLASS_MEANS`). |
| 2026-12-03 | **v0.9.5** | **Coach Identity & Sharpness:** Deterministic head coach styles (mental, plan fit, draft, card risk/tags), training sharpness passives, AI coach habits & sacking. |
| 2026-12-02 | **v0.9.2** | **Wave 1 + Wave 2 & Gamble Cards:** Expanded to 30 champions across 6 classes, 51 Tactic Cards (8 Gamble cards, 18 Wave-2 cards, 4 Award Signatures), class damage/heal tuning. |
| 2026-11-26 | **v0.9** | **Milestones & Refit:** Streaks, shutdowns, anchor, sweeps; personal cards; rarity-scaled card rest; calibrated fast engine. |
| 2026-11-25 | **v0.8** | **Tactic Cards & Lanebound Sim:** Migrated Manager onto `sim/simulate.ts` (points mode) and embedded Watch live view. |
