# Club depth implementation plan — P8 baseline through P9/P10/P11/P15/P16

> **Status:** draft implementation plan for review. Follow the design in
> `docs/superpowers/specs/2026-12-06-club-depth-systems-design.md`. Do not begin a later
> phase until the previous phase’s tests and UI check pass.

## Current baseline

- Branch: `feature/club-depth-p8-p16`.
- P8 has uncommitted helpers in `apps/manager/js/dynamics.js` and a career export.
- P8 now also has a Squad page dynamics panel and `apps/manager/test/dynamics.test.mjs`.
- No v10 migration or P9/P10/P11/P15/P16 implementation exists yet.

## Definition of done for this branch

1. `npm run manager:build` succeeds.
2. Every new system has deterministic Node tests in `apps/manager/test/`.
3. Existing save fixtures load through the v9 -> v10 migration without loss.
4. No UI string renders `undefined`, `NaN`, or an unexplained hidden number.
5. The manager app still works with the existing save and can show empty states for the
   new systems.

---

## Phase 0 — finish P8 squad dynamics

**Files**

- `apps/manager/js/dynamics.js`
- `apps/manager/js/ui/screens.js`
- `apps/manager/test/dynamics.test.mjs`

**Tasks**

1. Keep `dynamicsData(W, t)` pure and derived from existing chemistry/persona/tenure data.
2. Show squad leader, shared-region groups, top three tensions and benched regulars on the
   Squad page.
3. Add the visible test above to the normal manager test list.
4. Verify the panel works with a fresh world, after games, and when tensions/unhappy lists
   are empty.

**Acceptance**

- Build passes.
- The panel shows useful empty states and links players to their profiles.
- No simulation behavior changes in this phase.

---

## Phase 1 — P9 agents and save v10

**Files**

- New `apps/manager/js/agents.js`
- `apps/manager/js/world.js`
- `apps/manager/js/people.js`
- `apps/manager/js/club.js`
- `apps/manager/js/transfers.js`
- `apps/manager/js/ui/screens.js`
- New `apps/manager/test/agents.test.mjs`
- `apps/manager/js/ui/store.js`

**Tasks**

1. Add `SAVE_VERSION = 10` and a small `migrateV10(W)` that initializes:
   - `W.agents`
   - `player.agentId`
   - `team.agentRels`
2. Assign 2–8 clients per agent deterministically during world generation and migration.
3. Add relationship helpers:
   - `agentOf(W, p)`
   - `agentRel(W, t, agentId)`
   - `recordAgentDeal(W, t, agentId, accepted)`
   - `agentBurn(W, t, agentId, reason)`
   - `agentHeadsUpWeekly(W)`
   - `agentMediate(W, t, pid)`
4. Hook accepted renewals, transfers and broken promises to the relationship helpers.
5. Show the relationship modifier in renewal/negotiation previews and the player profile.
6. Add the listed-player heads-up and mediation actions.

**Tests**

- Assignment bounds and determinism.
- Accepted deals, rejected lowballs, and broken promises update trust.
- Closed agents cannot mediate or help until the next season.
- v9 save migration preserves players, teams, chemistry and finance.
- UI strings do not break for a player without an agent after a failed migration path.

---

## Phase 2 — P10 Recruitment Focus and Data Hub

**Files**

- New `apps/manager/js/recruitment.js`
- New `apps/manager/js/datahub.js`
- `apps/manager/js/club.js`
- `apps/manager/js/ui/screens.js`
- `apps/manager/js/ui/comps.js` if the Data Hub reuses the existing stats route
- New `apps/manager/test/recruitment.test.mjs`
- New `apps/manager/test/datahub.test.mjs`

**Tasks**

1. Add brief CRUD helpers and the five-brief limit.
2. Add `recruitmentFocusTick(W)` with deterministic recommendations and near matches.
3. Add auto-scouting only if the open question approves it; otherwise return manual actions.
4. Add Data Hub aggregation functions:
   - first-objective rate
   - ban/pick clusters
   - card style
   - blue/red preference
   - own split performance
   - league baselines
5. Add the Focus panel to Transfers and the Data Hub panel/route.
6. Always include sample size and scouting uncertainty.

**Tests**

- Brief filtering and deterministic ordering.
- Weekly capacity and budget limits.
- Data Hub calculations match hand-built game summaries.
- Data Hub functions are read-only.
- Low-sample states render as empty rather than confident percentages.

---

## Phase 3 — P11 Development Lab and loan reporting

**Files**

- New `apps/manager/js/devlab.js`
- `apps/manager/js/club.js`
- `apps/manager/js/transfers.js`
- `apps/manager/js/calendar.js`
- `apps/manager/js/ui/screens.js`
- New `apps/manager/test/devlab.test.mjs`

**Tasks**

1. Add offseason program selection for players aged <= 21.
2. Add controlled/standard/intensive growth multipliers and condition/morale costs.
3. Apply growth only to selected skills, clamped by potential.
4. Add bounded burnout risk and show it before the user commits.
5. Add weekly loan report data and recall preview.
6. Give regular lower-tier playing time a small development bonus; unused loans get none.

**Tests**

- Skill targeting, growth bounds and burnout bounds.
- Offseason-only execution.
- Loan reports derive from saved games.
- Recall does not duplicate a player or corrupt starters.
- AI rosters remain playable if the user does not touch the lab.

---

## Phase 4 — P16 fan base and viewership

**Files**

- New `apps/manager/js/fans.js`
- `apps/manager/js/finance.js`
- `apps/manager/js/news.js`
- `apps/manager/js/calendar.js`
- `apps/manager/js/ui/screens.js`
- `apps/manager/js/ui/matchday.js`
- New `apps/manager/test/fans.test.mjs`

**Tasks**

1. Add `t.fanState` with sentiment 55 on new and migrated saves.
2. Add `fansWeekly(W)` updates from results, style, rivalries and stars.
3. Add deterministic weekly viewership estimates from saved matches.
4. Add up to three trending fan lines to the existing news flow.
5. Add the bounded home-crowd morale nudge on matchday.
6. Add fan widgets to Club and team pages.

**Tests**

- Sentiment updates and bounds.
- Fan-count changes feed `weeklyRevenues` without changing wages.
- Viewership determinism and match-result neutrality.
- Home-crowd nudge is small and respects morale bounds.
- v9 clubs without `fanState` load cleanly.

---

## Phase 5 — P15 sponsorship packages and engagement events

**Files**

- `apps/manager/js/club.js`
- New `apps/manager/js/sponsor-events.js`
- `apps/manager/js/finance.js`
- `apps/manager/js/calendar.js`
- `apps/manager/js/ui/screens.js`
- New `apps/manager/test/sponsor-packages.test.mjs`

**Tasks**

1. Upgrade sponsor objects to packages with upfront and placements while preserving old
   sponsor fields.
2. Pay upfront once on signing; pay placements weekly according to requirements.
3. Add package comparison to sponsor offers.
4. Generate 1–2 engagement events per active sponsor per split.
5. Add event acceptance/declining with the specified costs, gains and risks.
6. Show active package status and event outcomes on the Club page.

**Tests**

- Upfront/payment timing.
- Placement requirement behavior.
- Active sponsor cap and event frequency.
- Event effects stay in the stated systems.
- Old sponsors survive migration and still pay weekly.

---

## Test command progression

Run after each phase:

```bash
npx tsx apps/manager/test/<new-test>.mjs
npm run manager:build
```

Run after all phases:

```bash
npm run manager:test
npm run typecheck
```

## Manual QA

For each phase, open a saved career and check:

- Squad/Transfers/Club pages render the new panels.
- Empty states are useful before the first games or sponsors.
- The v9 save loads and plays at least one week.
- The UI has no layout break on the current desktop width.
- Every new number has either a tooltip or a small explanatory line.

## Sequencing note

P15 is placed after P16 because engagement events become more meaningful once fan sentiment
exists. P10 can move before P9 if the next build should prioritize read-only scouting work
first; the designs are otherwise independent.
