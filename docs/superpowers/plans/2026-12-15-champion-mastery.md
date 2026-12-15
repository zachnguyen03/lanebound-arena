# Champion Mastery Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the linear, never-decaying champion mastery with grind-with-diminishing-returns, decay, play style, adaptability and a separate stage confidence, so S mastery is rare again.

**Architecture:** One new module `apps/manager/js/mastery.js` owns all mastery math. Every existing gain source (solo queue, tournament, scrims, training focus, dev lab, patch day) calls into it instead of writing `p.prof` directly. Weekly decay and confidence fade run from the existing weekly `develop()` tick.

**Tech Stack:** Plain ES modules (Manager), node `assert` tests run with `npx tsx`.

**Spec:** `docs/superpowers/specs/2026-12-15-champion-mastery-design.md`

## Global Constraints

- Manager only: `apps/manager/js` + its tests. Do not touch Career code, `apps/manager/dist`, or `sim/`.
- All numbers in the spec are guides. Do not retune them to hit the target distribution; Task 6 reports measured variants for the user to pick.
- No age term anywhere in mastery math.
- `adaptability` is 1–20, fixed for a career, excluded from `overall()`.
- Mastery never exceeds `ceiling(p)`; confidence stays within ±0.06.
- `SAVE_VERSION` goes 12 → 13 with a migration in `apps/manager/js/ui/store.js` `MIGRATIONS[12]`.
- Run every Manager test: `for t in apps/manager/test/*.test.mjs; do npx tsx $t || echo FAIL $t; done`. Known pre-existing failures: `agents.test.mjs` (expects `W.v` 10) and `cards.test.mjs` signature lv2 check — leave them, report if they change.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Old saves (v12) with every champion at S: after migration nothing is above the player's ceiling and nothing crashes on missing `conf`/`peak`/`lastPlayed`. → Task 2 test.
2. Players with `prof` below the memory floor (fresh 0.6–0.85 rolls) must not decay *up* to the floor. → Task 1 test.
3. Retired players have `prof = {}` (`club.js:742`); weekly decay and patch hits must skip them without throwing. → Task 3 test.
4. A champion missing from `p.prof` (default 0.7 everywhere) must still grind and decay correctly. → Task 1 test.
5. Confidence must not leak into `p.prof` (draft UI letter grades read `prof`, matches read `prof + conf`). → Task 4 test.

---

### Task 1: Season baseline + `mastery.js` core

**Files:**
- Create: `apps/manager/test/mastery-season.mjs` (measurement script, not a test)
- Create: `apps/manager/js/mastery.js`
- Test: `apps/manager/test/mastery.test.mjs`

**Interfaces:**
- Produces (all in `mastery.js`):
  - `ceiling(p): number` — `clamp(0.90 + (overall(p) − 50) × 0.00625, 0.90, 1.15)`
  - `adaptMult(p): number` — `0.7 + (p.adaptability ?? 10) / 33`
  - `poolSize(p): number` — `3 + Math.floor((p.adaptability ?? 10) / 5)`
  - `playStyle(p): 'aggressive' | 'controlled' | 'team'` and `styleFits(p, id): boolean` (class map in spec §5)
  - `memoryFloor(p, id): number` — `min(0.90, max(0.80, (p.peak?.[id] ?? 0) − 0.15))`
  - `grind(p, id, day, extra = 1): void` — spec §2 including the 0.0008 cost on other champions above floor; updates `peak[id]` and `lastPlayed[id]`
  - `weeklyMastery(p, day): void` — spec §3 decay + §4 pool overflow + confidence fade ×0.9
  - `stageResult(p, id, won, stakes): void` — spec §6; stakes ≥ 0.4 counts double
  - `patchNerf(p, id): void` — spec §7
  - `effMastery(p, id): number` — `(p.prof[id] ?? 0.7) + (p.conf?.[id] ?? 0)`
  - Constants exported as one object `MASTERY_CFG` so Task 6 can vary them.

- [ ] **Step 1: Baseline script.** `mastery-season.mjs`: `createWorld()`, `newSeason()`, set a user team, `simTo(W, fast, { until: 'season', autoUser: true })` with the fast engine (copy the setup from `career.test.mjs:1-45`). Print, for tier-0 starters: mean count of S/A/B/C champions per player, split into top-20% overall vs the rest. Run it on current HEAD and save the output to the plan workspace as `baseline.txt`. Expected: most players with several S (confirms the bug).
- [ ] **Step 2: Write failing tests** in `mastery.test.mjs`:
  - `grind` 300 times on one champion never exceeds `ceiling(p)`, and gains shrink (gain of game 1 > gain of game 100).
  - `grind` on champion A lowers champion B (at 1.0, peak 1.0) by 0.0008 and leaves champion C at 0.7 (below floor) unchanged.
  - Champion absent from `p.prof` grinds from 0.7.
  - `weeklyMastery` with `lastPlayed[id]` 30 days ago lowers 1.0 → 0.985; repeated 52 weeks it stops at `memoryFloor` (0.85 for peak 1.0); a 0.7 champion stays 0.7.
  - Pool overflow: adaptability 1 (pool 3) with 5 champions at 1.0 all played yesterday → the 2 weakest lose 0.045 in one week, the top 3 lose nothing.
  - `adaptMult` adaptability 20 > adaptability 1; `poolSize` 3 at 1, 7 at 20.
  - `stageResult` win then clamp: 5 playoff wins → `conf` = 0.06; weekly fade ×0.9.
  - `patchNerf` with adaptability 1 removes 20% of `prof − floor`, adaptability 20 removes 8%.
- [ ] **Step 3: Run** `npx tsx apps/manager/test/mastery.test.mjs` — FAIL (module missing).
- [ ] **Step 4: Implement `mastery.js`** to the interfaces above, numbers from the spec.
- [ ] **Step 5: Run** the test — PASS.
- [ ] **Step 6: Commit** `feat(manager): mastery module (grind, decay, pool, style, confidence)`.

### Task 2: Player fields, generation, save migration

**Files:**
- Modify: `apps/manager/js/world.js:108-112` (`fillProfAndTraits`), `:160-192` (`makePlayer` and the seeded variant), `:9` (`SAVE_VERSION`)
- Modify: `apps/manager/js/soloq.js:86-91` (amateur pocket picks)
- Modify: `apps/manager/js/ui/store.js` (`MIGRATIONS[12]`)
- Test: `apps/manager/test/mastery.test.mjs`

**Interfaces:**
- Consumes: `ceiling(p)` from Task 1.
- Produces: every player has `adaptability` (int 4–18 for new players), `conf: {}`, `peak: { ...prof }`, `lastPlayed: {}`.

- [ ] **Step 1: Failing tests:** a `createWorld()` world has every player with `adaptability` in 1–20, every `prof` ≤ `ceiling(p)`, and `peak` equal to `prof`. A hand-built v12 save (one player, all `prof` 1.2, no new fields) migrated through `MIGRATIONS[12]` has `v === 13`, all `prof ≤ ceiling`, `conf`/`peak`/`lastPlayed` present.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Roll adaptability as `4 + randInt(0,7) + randInt(0,7)` (bell around 10–11); use the seeded `rng` in the seeded generator. Clamp generated mastery (including the 1.08–1.18 amateur pockets) to the ceiling *after* attributes exist. Migration clamps and fills.
- [ ] **Step 4: Run** the mastery test plus `recruitment`, `soloq`, `real-rosters`, `people` tests — PASS.
- [ ] **Step 5: Commit** `feat(manager): adaptability attribute and v13 mastery save migration`.

### Task 3: Route every source through `mastery.js`

**Files:**
- Modify: `apps/manager/js/soloq.js:221-240` (pick score), `:492-494` (gain)
- Modify: `apps/manager/js/calendar.js:699` (tournament game)
- Modify: `apps/manager/js/scrims.js:20-24`
- Modify: `apps/manager/js/club.js:103-140` (`develop`: focus, AI patch practice, weekly tick)
- Modify: `apps/manager/js/devlab.js:115-123`
- Modify: `apps/manager/js/meta.js` `patchDay` (nerf notes)
- Test: `apps/manager/test/mastery.test.mjs`, existing `soloq`, `training`, `patch-day`, `coach` tests

**Interfaces:**
- Consumes: `grind`, `weeklyMastery`, `patchNerf`, `styleFits`, `ceiling` from Task 1.

- [ ] **Step 1: Failing tests:** after one `soloqDaily` call a player who played gains less than 0.006 when already near ceiling; no player in a simulated 4-week AI club gains on a patch-buffed champion they never played (AI patch practice gone); a retired player (`prof = {}`) passes through `develop` and `patchDay` untouched.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
  - Solo queue: replace the +0.006 with `grind(p, champ, W.day, p.focus === champ ? 1.25 + 0.05 * champSessions : 1)`; add `+0.08` to `pickSoloqChamp` score when `styleFits(p, id)`.
  - Tournament: `grind(p, pl.champ, W.day, 0.5)`.
  - Scrims: `grind(p, c, W.day, 0.5)` for each of the top 3 instead of the flat gain.
  - `develop`: delete the focus flat gain (`club.js:136`) and the AI patch practice line (`club.js:138`); call `weeklyMastery(p, W.day)`. Pass the week's champion-session count to solo queue via `p.champSessions` set here.
  - Dev lab: keep the flat add, clamp to `ceiling(p)`.
  - `patchDay`: for each nerf note, `patchNerf(p, id)` for every non-retired player.
- [ ] **Step 4: Run** all Manager tests — PASS except the two known pre-existing failures. Update pinned mastery values in existing tests only where the change is the intended one; list each in the commit body.
- [ ] **Step 5: Commit** `feat(manager): route mastery gains through grind, add weekly decay and patch nerf hits`.

### Task 4: Confidence in matches and drafts

**Files:**
- Modify: `apps/manager/js/draft.js:16` (`effProf`), `:31-43` (`formThreat`)
- Modify: `apps/manager/js/calendar.js:660-700` (`recordGame`: call `stageResult` with `stakesOf(W, s)`)
- Test: `apps/manager/test/mastery.test.mjs`, `coach.test.mjs`

**Interfaces:**
- Consumes: `effMastery`, `stageResult` from Task 1.

- [ ] **Step 1: Failing tests:** `effProf` for a player with `prof 1.0, conf 0.05` on-role = 1.05, off-role = 1.05 × 0.85; `formThreat`'s champion term for `conf 0.06` = 0.18; after `recordGame` of a final win, `conf[champ]` = 0.04 and `prof` changed only by the ×0.5 grind.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `effProf` uses `effMastery`; `formThreat` champion term becomes `conf[id] × 3` (replaces the `champStats` win-rate term).
- [ ] **Step 4: Run** all Manager tests — PASS (known exceptions aside).
- [ ] **Step 5: Commit** `feat(manager): stage confidence feeds match mastery and draft form reads`.

### Task 5: Profile UI

**Files:**
- Modify: `apps/manager/js/ui/screens.js:300` (traits header: add `Adapt N/20`), `:1300-1320` (champion pool card: confidence ± next to the letter; profile kv row for adaptability)

- [ ] **Step 1: Implement.** Show `Adapt ${p.adaptability}/20` beside `Prof`. In the champion pool card, show confidence as a small `+`/`−` tag when `|conf| ≥ 0.02`, with a title like "Stage confidence +4%".
- [ ] **Step 2: Check in the browser** (`npm run manager:dev` or the existing preview): open a player profile, confirm both appear and nothing else moved. Screenshot to the scratchpad.
- [ ] **Step 3: Commit** `feat(manager): show adaptability and stage confidence on player profile`.

### Task 6: Measure and report

**Files:**
- Modify: `apps/manager/test/mastery-season.mjs` (accept `MASTERY_CFG` overrides from argv JSON)
- Create: `docs/superpowers/reports/2026-12-15-champion-mastery.md`

- [ ] **Step 1: Run** the season script on the new code (3 worlds, 1 season each). Record mean S/A/B/C per player for average pros vs top 20%, plus mean number of champions above the memory floor.
- [ ] **Step 2: Run two variants** around the most influential knobs (grind rate 0.012 → 0.008 / 0.016; ceiling slope 0.00625 → 0.005 / 0.0075). Don't pick one.
- [ ] **Step 3: Write the report:** baseline vs new vs variants table against the target (average pro 0–1 S, 2–3 A; elite 1–3 S). Commit `docs: champion mastery measurements`.
- [ ] **Step 4: Hand the table to the user** and let them choose numbers.
