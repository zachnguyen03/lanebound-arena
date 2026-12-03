# Coach Identity, Staff and Training Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Head coaches give every club an identity (draft, cards, plan, morale), staff and training have visible match effects, and AI clubs change coaches.

**Architecture:** A new `apps/manager/js/coach.js` holds coach styles, fit, morale rules, draft weights, AI training weeks, the coach market and staff effect text. Match bonuses (coach fit, training sharpness) reach the sim as hidden passive team cards (`upfront` effects, a trigger that never fires) built in `engineTeam`. No `sim/` changes.

**Tech Stack:** Plain JS ES modules + `engine.ts` (TypeScript), run with `tsx`; tests are assert scripts (`apps/manager/test/*.test.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-03-coach-identity-design.md`

## Global Constraints

- Manager only: touch `apps/manager/**` and docs. Never edit `sim/`, `apps/career`, `packages/career`, `arena-manifest.json`.
- Never commit `node_modules` (an untracked symlink in this worktree). Stage files by name.
- Git has no identity configured here: commit with `git -c user.name="$(git log -1 --format=%an)" -c user.email="$(git log -1 --format=%ae)" commit ...`. End messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Run one test: `npx tsx apps/manager/test/<name>.test.mjs`. Full suite: `npm run manager:test` (all 11+ files must pass before each commit; it takes ~3 min).
- No invented measurements: fast-engine gain rows for passive cards stay empty (gain 0) until Task 10 measures them, same rule as `CARD_STATS`.
- `SAVE_VERSION` 7 → 8 with a migration in `apps/manager/js/ui/store.js` `MIGRATIONS`.
- Style scale from rating: `styleScale(r) = 1/3 + (2/3) * clamp((r - 3) / 17, 0, 1)` (rating 3 → 1/3, 20 → 1). Every rating-scaled effect uses it.
- Coach-rating Decision shift (`engine.ts simPlayer`, `calendar.js coachRating`) stays unchanged.
- `apps/manager/test/engine.test.mjs` pins the seed-42 winner score; if a task changes it, update the pin in that task and say so in the commit.

## Review Focus

1. **v7 save loaded after the update** — every head coach gets a stable style, AI clubs take their coach's plan, the user's plan is untouched. Test in Task 1.
2. **Club with no head coach** (user fired them; `staff.head === null`) — no fit bonus, neutral morale rules, default draft noise, Staff panel says "No head coach"; nothing throws. Tests in Tasks 1, 2, 4, 6.
3. **User changes focus / protect after picking a preset** — plan name becomes "Custom" but fit still holds (preset + posture match). Test in Task 6.
4. **Empty or all-Rest training log** (new season, new save) — sharpness is all zero, no NaN in passive cards. Test in Task 5.
5. **Classic mode (`W.classic`)** — no Tactic Cards, but passive cards still apply (they are staff/training, not Tactic Cards); loadout code never sees them. Test in Task 6.

---

### Task 1: Coach styles, AI plan from coach, save v8

**Files:**
- Create: `apps/manager/js/coach.js`
- Modify: `apps/manager/js/world.js` (`makeStaff`, `emptyClub`, `SAVE_VERSION`)
- Modify: `apps/manager/js/ui/store.js` (`MIGRATIONS[7]`)
- Modify: `apps/manager/js/career.js` (re-export `coach.js` if `career.js` is the barrel the UI imports from)
- Test: `apps/manager/test/coach.test.mjs` (new)

**Interfaces:**
- Produces (in `coach.js`):
  - `PLAN_KEYS = ['standard','early','scale','split','objective']`, `DRAFT_STYLES = ['comfort','meta','counter','wildcard']`, `RISKS = ['safe','balanced','gambler']`, `MENTAL = ['motivator','disciplinarian','players']`, `STYLE_TAGS = ['fight','objective','comeback','early','scale']`.
  - `coachStyle(id: string) -> { draft, cards: { tags: string[1..2], risk }, plan: PlanKey, mental }` — deterministic from `id` (FNV hash like `cards.js` `hash`).
  - `styleScale(rating: number) -> number` (formula in Global Constraints).
  - `planKeyOf(plan) -> PlanKey | null` — the `PLAN_PRESETS` key whose `preset` and `posture` both equal the plan's.
  - `headOf(t) -> coach | null` (`t.staff.head ?? null`).
- `makeStaff(W, level, role)` adds `style: coachStyle(id)` when `role === 'head'`.

- [ ] **Step 1: Write failing tests** in `coach.test.mjs`:
  - `coachStyle('c42')` deep-equals itself on a second call; every field is in its allowed list; `tags.length` is 1 or 2.
  - Over 200 ids, every `DRAFT_STYLES`, `RISKS`, `MENTAL` and `PLAN_KEYS` value appears at least once.
  - `planKeyOf(PLAN_PRESETS.scale) === 'scale'`; `planKeyOf({ ...PLAN_PRESETS.scale, focus: 'Mid', protect: false, name: 'Custom' }) === 'scale'`; `planKeyOf({ preset: 'hunt', posture: 'defensive' }) === null`.
  - `styleScale(3) ≈ 1/3`, `styleScale(20) === 1`, `styleScale(30) === 1`.
  - After `createWorld` + `newSeason`, every AI club with a head coach has `planKeyOf(t.plan) === t.staff.head.style.plan`.
  - Migration: take a fresh world, delete every `staff.head.style`, set `W.v = 7`, randomise AI plans; `migrate(W)` gives `v === 8`, styles equal `coachStyle(head.id)`, AI plans match coach plans, the user club's plan object is unchanged (deep-equal to before).
- [ ] **Step 2: Run** `npx tsx apps/manager/test/coach.test.mjs` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `coach.js` exports above; `makeStaff` gets a `role` param (update its callers: `emptyClub`, `staffMarket` passes the role only when generating head candidates — staff pool candidates get a style too so the market can show it; simplest: every generated staff has `style`, only head's is used). `emptyClub` sets `plan: clonePlan(PLAN_PRESETS[head.style.plan])`. `SAVE_VERSION = 8` with a comment; `MIGRATIONS[7]` fills missing styles and sets AI plans.
- [ ] **Step 4: Run** the test — PASS. Run `npm run manager:test` — all pass.
- [ ] **Step 5: Commit** `feat(manager): head coach styles; AI plan follows coach; save v8`.

### Task 2: Per-club draft styles

**Files:**
- Modify: `apps/manager/js/draft.js` (`aiChoice` weights)
- Modify: `apps/manager/js/calendar.js` (`draftPrefs(W, t)`, `gameJob`)
- Modify: `apps/manager/js/ui/matchday.js` (both `draftPrefs` calls pass the club)
- Modify: `apps/manager/js/coach.js` (`draftWeights`)
- Test: `apps/manager/test/coach.test.mjs`

**Interfaces:**
- Produces: `draftWeights(t) -> { comfort, meta, counter, noise }`. Neutral (no head coach) = `{ comfort: 1, meta: 1, counter: 0, noise: 1 }`, which must reproduce today's `aiChoice` exactly. Style deltas, scaled by `styleScale(head.rating)`: comfort `{ comfort: 1.5, meta: 0.5 }`, meta `{ meta: 2.5 }`, counter `{ counter: 1 }`, wildcard `{ noise: 4 }`. Then `noise *= 1.5 - styleScale(strategy?.rating ?? head?.rating ?? 6)` (so sharper staff → less noise; strategy coach missing → head rating used).
- `draftPrefs(W, t) -> { meta, w: draftWeights(t) }`. `aiChoice` reads `prefs.w` (default neutral): pick score `comfort·effProf + noise·rng()·0.03 + meta·metaV`; ban threat `effProf·(1 + 0.5·counter) + 0.5·meta·metaV + noise·rng()·0.04`; with `counter > 0`, a pick also adds `0.3·counter·max(effProf(opponent open slot, id))` (denial).
- Consumes: `headOf`, `styleScale` (Task 1).

- [ ] **Step 1: Failing tests:** on one fixed draft state with a seeded rng, `aiChoice` with neutral weights equals today's result (call with `prefs = { meta }` and with `prefs.w` neutral — same id); comfort vs meta weights give different picks on a state built so the meta-strongest champion is not the comfort pick; counter bans the opponent's top-comfort champion; with `noise: 4`, 50 seeded runs give at least 3 distinct first picks while neutral gives at most 2.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** as above. `gameJob` passes `[draftPrefs(W, blue), draftPrefs(W, red)]`; `matchday.js` passes the user club for the suggestion and the AI club for its turns.
- [ ] **Step 4: Run** test + full suite — PASS.
- [ ] **Step 5: Commit** `feat(manager): coach draft styles, per-club draft prefs`.

### Task 3: Coach card style in AI loadouts

**Files:**
- Modify: `apps/manager/js/cards.js` (`cardValue`, `bestLoadout` take an optional `style`)
- Modify: `apps/manager/js/calendar.js` (`aiLoadout` passes `headOf(t)?.style`)
- Test: `apps/manager/test/coach.test.mjs`

**Interfaces:**
- `cardValue(c, plan, style?)`: with `style`, tag nudge +0.005 when the card has one of `style.cards.tags` (replaces the plan-tag nudge); gamble card: `gambler` +0.01, `safe` → `-Infinity` unless `winGain(c) >= 0.03`. Without `style`: unchanged (user Auto button).
- `bestLoadout(pool, used, plan, style?)`.

- [ ] **Step 1: Failing tests:** build a pool holding glass-cannon, clean-sweep and normal cards; `safe` loadout never contains glass-cannon and does contain clean-sweep when legal (its measured gain ≥ 0.03 — read it from `CARD_STATS`; if it is below, assert it is excluded instead); `gambler` never loads glass-cannon (negative gain outweighs +0.01); without `style` the result equals today's `bestLoadout`.
- [ ] **Step 2–4:** run (FAIL), implement, run test + suite (PASS).
- [ ] **Step 5: Commit** `feat(manager): coach card style for AI loadouts`.

### Task 4: Mental style and morale

**Files:**
- Modify: `apps/manager/js/coach.js` (`moraleRules`)
- Modify: `apps/manager/js/calendar.js` (`seriesDone` morale loop)
- Modify: `apps/manager/js/people.js` (`teamTalk` demand bonus, `peopleWeekly` motivator drift and players'-coach promise grace)
- Test: `apps/manager/test/coach.test.mjs`

**Interfaces:**
- `moraleRules(t) -> { win, loss, lo, hi, demand, drift, grace }`, with `s = styleScale(rating)`:
  - neutral / no head: `{ win: 1, loss: 1, lo: 20, hi: 100, demand: 0, drift: 0, grace: 0 }`
  - motivator: `loss: 1 - 0.5·s`, `drift: 2·s` (weekly, after a week with a series loss, toward 75, never past it)
  - disciplinarian: `win: 1 + 0.5·s`, `loss: 1 + 0.5·s`, `demand: 3·s`
  - players: `win: 1 - 0.4·s`, `loss: 1 - 0.4·s`, `lo: 45`, `hi: 85`, `grace: 1` (promise breaks at 5 bench weeks, not 4)
- `seriesDone` multiplies the existing swing by `win`/`loss` and clamps to `[lo, hi]` (keep leader, volatile and rivalry factors).

- [ ] **Step 1: Failing tests:** for a club with each style (set `t.staff.head.style.mental`, rating 20), a series loss changes a non-volatile, non-leader starter's morale from 70 by −1.5 (motivator), −4.5 (disciplinarian), −1.8 (players), −3 (no head); a players'-coach club never goes below 45 after 10 losses; `teamTalk(W, t, 'demand')` with disciplinarian 20 is 3 higher than neutral for the same player.
- [ ] **Step 2–4:** run (FAIL), implement, run test + suite (PASS).
- [ ] **Step 5: Commit** `feat(manager): coach mental styles drive morale`.

### Task 5: Training sharpness, growth, AI training weeks

**Files:**
- Modify: `apps/manager/js/club.js` (`dailyCondition` logs sessions; `develop` growth; `trainingPlan` for AI)
- Modify: `apps/manager/js/coach.js` (`AI_WEEKS`, `sharpness`)
- Test: `apps/manager/test/training.test.mjs` (new)

**Interfaces:**
- `t.training.log: string[]` — drill ids of completed sessions, newest last, max 10 (rolling). `dailyCondition` pushes each weekday session as it runs. Missing log = `[]`.
- `sharpness(t) -> { dmg, ms, cap, taken }` from the log, each drill's count capped at 3: teamfight `dmg +0.01`, aim and mechanics `dmg +0.005`, aggression (Skirmish) `ms +0.01`, macro `cap +0.02`, vod `taken -0.01`. Mental, champion, rest: none.
- Mental coaching session: starters `morale +1` (clamped by `moraleRules` bounds) when it runs.
- `develop`: drill growth `0.015 → 0.06` per session per attribute, only while `overall(p) < p.potential`; development coach factor `(rating - 10) / 40 → (rating - 10) / 20` (±50%). Keep a 4-week growth record: `p.growth = [{ week, delta, dev }]` (dev = share from the development coach) — max 4 entries.
- `AI_WEEKS[planKey]`: a fixed 10-session week per plan (builder picks drills fitting the plan: early → skirmish-heavy, objective/split → macro-heavy, scale → teamfight-heavy, standard → mixed; each includes 1 rest). `trainingPlan(t)`: user club → `t.training.plan ?? DEFAULT_PLAN`; AI club → `AI_WEEKS[planKeyOf(t.plan)] ?? DEFAULT_PLAN`.

- [ ] **Step 1: Failing tests:** empty log → all zeros; log of 10 `teamfight` → `dmg === 0.03` (capped); mixed log of 3 teamfight + 2 macro + 1 vod + 4 rest → `{ dmg: 0.03, ms: 0, cap: 0.04, taken: -0.01 }`; log never exceeds 10 after 3 simulated weeks of `dailyCondition`; a player at potential gains nothing from drills over 4 weeks (only the random age term); AI club `trainingPlan` equals its `AI_WEEKS` entry; each `AI_WEEKS` entry has exactly 10 valid drill ids.
- [ ] **Step 2–4:** run (FAIL), implement, run test + suite (PASS). League-wide check: over one simulated season the mean starter overall rises by no more than 2 points more than before this task (run the same seeded season on this commit and on the previous one).
- [ ] **Step 5: Commit** `feat(manager): training sharpness, stronger drill growth, AI training weeks`.

### Task 6: Passive cards (coach fit + sharpness) in matches

**Files:**
- Modify: `apps/manager/js/coach.js` (`coachFit`, `passiveCards`, `PASSIVE_STATS`)
- Modify: `apps/manager/js/calendar.js` (`engineTeam` appends passive cards)
- Modify: `apps/manager/js/engine.ts` (`TeamCard` allows `passive?: true`)
- Modify: `apps/manager/js/fastsim.js` (`cardEdge` uses `PASSIVE_STATS` for passive cards, never schedules a reveal event)
- Modify: `apps/manager/js/ui/matchday.js` (post-game one-line "Training … · Coach fit …")
- Test: `apps/manager/test/training.test.mjs`

**Interfaces:**
- `FIT_DMG = 0.04` (starting value; Task 10 tunes it). `coachFit(t, plan = t.plan) -> { fit: boolean, want: PlanKey | null, dmg: number }`; `dmg = fit ? FIT_DMG · styleScale(head.rating) : 0`; no head → `{ fit: false, want: null, dmg: 0 }`.
- `passiveCards(t, plan) -> CardSpec[]`: at most two specs, `{ id: 'passive:fit' | 'passive:training', owner: 'mid', trigger: { on: 'time', t: 1e9 }, effects: [], upfront: [{ stat, v, target: 'team' }...], passive: true, rarity: 'common', pid: null }`, omitting zero effects and empty specs. Before relying on it, confirm in `sim/cards.ts` that an upfront effect without `dur` lasts the whole game; if not, give each effect `dur: 1e9`.
- `PASSIVE_STATS = { dmg: 0, ms: 0, cap: 0, taken: 0 }` — win-chance gain per +1.0 of each stat (filled in Task 10). Fast engine gain of a passive card = Σ `PASSIVE_STATS[stat] · v`.
- `engineTeam(W, t, picks, plan, cards)` returns `cards: [...cards.map(cardSpec), ...passiveCards(t, plan)]`. Passive cards never enter `poolOf`, `loadoutError`, `loadCards`, `usedCards`, rest, or the live feed.

- [ ] **Step 1: Failing tests:**
  - User club with head `style.plan = 'early'` and plan `PLAN_PRESETS.early` → `coachFit.fit`; after setting `focus: 'Mid', protect: true, name: 'Custom'` still fit; with `PLAN_PRESETS.scale` → not fit, `want === 'early'`.
  - `staff.head = null` → no fit, `passiveCards` contains no `passive:fit`.
  - Empty training log and no fit → `passiveCards` is `[]`; no value is NaN for any log.
  - `engineTeam` output for a club with fit contains exactly one `passive:fit` spec; `loadoutError` on the loaded cards ignores it (loaded cards list is unchanged).
  - With `W.classic = true`, `engineTeam(...).cards` still contains the passive specs and no Tactic Cards.
  - A full-engine `runFull` with passive cards completes, and its `events` contain no `card` event for a `passive:` id.
- [ ] **Step 2–4:** run (FAIL), implement, run test + suite (PASS). If `engine.test` seed-42 pin changes, update it.
- [ ] **Step 5: Commit** `feat(manager): coach fit and training sharpness as passive match cards`.

### Task 7: Strategy, development and analyst effects

**Files:**
- Modify: `apps/manager/js/ui/matchday.js` (strategy hint on the user's pick turn)
- Modify: `apps/manager/js/scrims.js` (`scoutReport` adds `coach` and `bans`, `tags` at analyst 12+)
- Modify: `apps/manager/js/ui/screens.js` (squad view: 4-week growth with development share)
- Test: `apps/manager/test/coach.test.mjs`

**Interfaces:**
- Strategy hint: the existing draft suggestion (`aiChoice(..., steady, draftPrefs(W, u))`) is shown only when the user has a strategy coach, labelled "Strategy coach: <why>". Hint quality: with probability `styleScale(strategy.rating)` show the best `aiChoice` pick, else the second best. No strategy coach → no hint.
- `scoutReport(W, t)` adds `coach: { name, style } | null`, `bans: [id, id]` (the two champions the opponent's draft style would ban first against the user's starters — run `aiChoice` ban step with `draftPrefs(W, t)` and a steady rng), and `tags` (their card style tags) only when the user's analyst rating ≥ 12.
- Development share shown from `p.growth` (Task 5).

- [ ] **Step 1: Failing tests:** `scoutReport` for a club with a head coach has `coach.style.draft` and 2 distinct `bans`; `tags` present only with analyst rating ≥ 12; club without head → `coach === null`.
- [ ] **Step 2–4:** run (FAIL), implement, run test + suite (PASS). Check the UI in the dev server (http://127.0.0.1:5174/): draft hint label, scouting card shows coach style and bans.
- [ ] **Step 5: Commit** `feat(manager): strategy hint, analyst report detail, growth view`.

### Task 8: Coach market for AI clubs

**Files:**
- Modify: `apps/manager/js/coach.js` (`sackCheck`, `replaceCoach`)
- Modify: `apps/manager/js/calendar.js` (`seriesDone` streak; league end bottom-two)
- Modify: `apps/manager/js/club.js` (`makeStaff` wage +20% at rating ≥ 15 via `world.js`; staff pool shows style)
- Modify: `apps/manager/js/news.js` (`newsCoach(W, t, old, neu, reason)`)
- Test: `apps/manager/test/coach.test.mjs`

**Interfaces:**
- `t.coachSince` (day key, `W.year * 400 + W.day`) set on hire; `t.seriesLossStreak` updated in `seriesDone`.
- `sackCheck(W, t, reason: 'streak' | 'table')`: AI clubs only; skip if hired < 8 weeks ago; `streak` fires at 4 straight series losses (any tier); `table` fires when a top-tier (`t.tier === 0`) league ends with the club in its bottom two.
- `replaceCoach(W, t)`: `t.staff.head = makeStaff(W, t.rep, 'head')`, `t.plan = clonePlan(PLAN_PRESETS[style.plan])`, reset streak, set `coachSince`, queue `newsCoach`. Never touches `W.staffPool`.
- User club: never auto-sacked; firing/hiring keeps the user's plan.
- `makeStaff` wage: `20000 + r * 5000`, ×1.2 when `r >= 15`.

- [ ] **Step 1: Failing tests:** AI club with 4 recorded series losses and coach hired 10 weeks ago → new head id, plan follows new style, a news item queued; same with coach hired 3 weeks ago → unchanged; user club after 6 losses → unchanged; `W.staffPool.list` length unchanged by AI hires; bottom-two at league end in tier 0 sacks, tier 1 does not; user `hireStaff('head', …)` leaves `u.plan` deep-equal.
- [ ] **Step 2–4:** run (FAIL), implement, run test + suite (PASS). Run one simulated season and print the number of AI coach changes; expect 2–10 across all clubs (adjust nothing in code if outside; report it to the controller).
- [ ] **Step 5: Commit** `feat(manager): AI clubs sack and hire coaches`.

### Task 9: Visibility — Staff panel, fit line, sharpness, team identity

**Files:**
- Modify: `apps/manager/js/coach.js` (`staffLines(W, t)`)
- Modify: `apps/manager/js/ui/screens.js` (`club`: Staff panel; `tactics`: fit line; `training`: sharpness totals; `teamView`: coach and style)
- Test: `apps/manager/test/coach.test.mjs`

**Interfaces:**
- `staffLines(W, t) -> [{ role, name, rating, text }]` for head, strategy, development, analyst; empty role → `{ role, name: null, text: 'No <role>' }`. Texts give numbers, e.g. head: `Motivator · Early aggression · comfort drafts · fight cards: morale loss after defeats −50%, fit +4% damage with Early aggression`; development: `growth ±N%`; analyst: `scouting N days, report shows card style` (at 12+); strategy: `draft noise −N%, pick hints`.
- Tactics: `Coach fit: +N% damage (Early aggression)` or `No fit: your coach prefers Scale and teamfight`.
- Staff market (Club screen hire list): head-coach candidates show their style in one line.
- Training: `This week's sharpness: +3% damage · +4% capture · −1% damage taken` from `sharpness(u)`.

- [ ] **Step 1: Failing tests:** `staffLines` text for each mental style contains its number and no `undefined`/`NaN`; empty roles render "No …".
- [ ] **Step 2–4:** run (FAIL), implement, run test + suite (PASS). Check each screen in the dev server.
- [ ] **Step 5: Commit** `feat(manager): staff panel, coach fit and sharpness in the UI`.

### Task 10: Measure and tune

**Files:**
- Create: `apps/manager/test/coach-fit.mjs` (harness, not a test; modes `probe <what> <n> <offset>` and `table`, like `dmg-fit.mjs`)
- Modify: `apps/manager/js/coach.js` (`FIT_DMG`, sharpness values, `PASSIVE_STATS`)
- Modify: `docs/superpowers/specs/2026-12-03-coach-identity-design.md` (record measured values)

**Interfaces:**
- Harness uses `game(0, i)` even lineups from `fit.mjs`, paired seeds (each seed played twice with sides swapped), ≥3200 games per measurement, 16 parallel shards.
- Measures: win gain of `passive:fit` at ratings 6/14/20; each sharpness stat at 1 and 3 sessions; a full "best" week; plan vs plan; draft style vs draft style (via `autoDraft` with `draftPrefs` per side).

- [ ] **Step 1:** Run the measurements; write a results table into the spec's "Measurement and ship bar" section.
- [ ] **Step 2:** Tune within the ship bar: fit at rating 14 = +2 to +4 points; any one sharpness stat at cap ≤ +3; best week ≤ +5; no plan or draft style > 53%. Adjust `FIT_DMG`, sharpness per-session values, or draft weights — not plan presets.
- [ ] **Step 3:** Fill `PASSIVE_STATS` (gain per +1.0 of each stat) from the measurements; add a `fastsim.test.mjs` assertion that a club with a fit card gets a higher fast-engine win chance than without.
- [ ] **Step 4:** Run full suite — PASS.
- [ ] **Step 5: Commit** `tune(manager): measured coach fit, sharpness and style balance`.
