# AI-to-AI Transfer Market Revamp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `aiTransfers`/`aiMarket` with a plan-driven transfer engine: need slots, shared interest scoring, buyer/seller valuations, competitive bid rounds, free-agency-first off-season churn, squad repair, guardrails, telemetry and long-run balance tests.

**Architecture:** New `apps/manager/js/transfer-ai.js` owns plans, slots, valuation, talks, free agency and metrics. `apps/manager/js/transfers.js` keeps the public market helpers (valuation, loans, pre-contracts, interest wrapper). `club.js` keeps the weekly tick, user offer handling and AI bids for user players, delegating the AI-AI market to `runTransferAI`. `finance.js` budgets are consumed, not changed. New state (`W.transferLog`, `W.transferTalks`, `t.plan`) is lazily initialised; no `SAVE_VERSION` bump.

**Tech Stack:** plain ES modules (`apps/manager/js`); node test scripts with `node:assert/strict`, run via `npx tsx` from `apps/manager`.

**Spec:** `docs/superpowers/specs/2026-12-16-transfer-ai-design.md`

## Global Constraints

- Manager only (`apps/manager`). Do not touch Career code, `sim/`, or `apps/manager/dist`.
- No `SAVE_VERSION` bump. Old saves lazily initialise `W.transferLog`, `W.transferTalks` and `t.marketPlan`.
- No `Math.random()` in `transfer-ai.js`. Use the seeded RNG.
- Free agency dominates: off-season AI moves should be mostly free transfers; paid deals remain for upgrades and buyouts.
- All tuning constants live in `TRANSFER_TUNING`.
- Roster minimum/maximum, five starters, salary cap and cash floor always hold.
- AI never buys a user player without an offer the user can accept, reject or counter.
- Existing `apps/manager/test/transfers.test.mjs` keeps passing.
- Stage only files changed, by path; never `git add -A`; never bare `git stash`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A club sells a starter and ends the window unable to field five starters — repair must run or the sale is blocked.
2. Two clubs sign the same free agent — exactly one winner, committed atomically.
3. AI poaches a user player without an offer — never.
4. Same seed produces the same transfer log.
5. An old save (no plan/log/talks) runs a full season without crashing.
6. AI spends beyond transfer room or wage budget — never.

---

### Task 1: Transfer state, tuning, seeded RNG, event log

**Files:**
- Create: `apps/manager/js/transfer-ai.js`
- Modify: `apps/manager/js/world.js` (export `hashStr`, `mulberry32`; add lazy fields in `createWorld`)
- Modify: `apps/manager/js/career.js` (re-export `./transfer-ai.js`)
- Modify: `apps/manager/js/club.js` (`weekly`: `ensureTransferState(W)` before market steps)
- Test: `apps/manager/test/transfer-ai.test.mjs` (create)

**Interfaces:**
- Produces: `ensureTransferState(W)`, `TRANSFER_TUNING`, `transferRng(W)`, `logTransfer(W, event)`, `transferMetrics(W)`.

- [ ] **Step 1: Write the failing test** `test/transfer-ai.test.mjs`:

```js
import assert from 'node:assert/strict';
import { createWorld, ensureTransferState, TRANSFER_TUNING, transferRng, logTransfer } from '../js/career.js';
const W = createWorld();
ensureTransferState(W);
assert.ok(Array.isArray(W.transferLog) && W.transferLog.length === 0);
assert.equal(typeof TRANSFER_TUNING.activity, 'number');
const a = transferRng({ ...W, rngSalt: 7 });
const b = transferRng({ ...W, rngSalt: 7 });
assert.equal(a(), b(), 'same seed must give the same first draw');
logTransfer(W, { kind: 'test' });
assert.equal(W.transferLog.length, 1);
console.log('transfer-ai state ok');
```

- [ ] **Step 2:** `cd apps/manager && npx tsx test/transfer-ai.test.mjs` → FAIL (missing exports).
- [ ] **Step 3: Implement.**
  - In `world.js`, export the existing `hashStr` and `mulberry32` helpers (no behaviour change).
  - In `transfer-ai.js`: `ensureTransferState` lazily sets `W.transferLog ??= []`, `W.transferTalks ??= {}`; `transferRng(W)` seeds `mulberry32(hashStr([W.userTeamId, W.year, W.day, W.rngSalt ?? 0].join(':')))`; `logTransfer` pushes and trims to the latest 5000 entries; `TRANSFER_TUNING` exactly as the spec.
  - In `career.js`, add `export * from './transfer-ai.js';`.
  - In `club.js` `weekly`, call `ensureTransferState(W)` before `aiBids`/`aiMarket`/`aiTransfers`.
- [ ] **Step 4:** re-run → `transfer-ai state ok`.
- [ ] **Step 5: Commit** `git add apps/manager/js/transfer-ai.js apps/manager/js/world.js apps/manager/js/career.js apps/manager/js/club.js apps/manager/test/transfer-ai.test.mjs && git commit -m "feat(manager): transfer AI foundation (state, tuning, seeded rng, log)"` (+ trailer).

---

### Task 2: Club plans and identity

**Files:**
- Modify: `apps/manager/js/transfer-ai.js`
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Produces: `clubPlan(W, t)`, `refreshPlans(W)`.
- Consumes: `overall`, `teamPlayers`, `payroll`, `wageCap` from `data.js`/`world.js`/`finance.js`.

- [ ] **Step 1: Failing test** (append):

```js
import { clubPlan, refreshPlans } from '../js/career.js';
const top = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId);
const low = W.teams.find(t => t.tier === 2 && t.id !== W.userTeamId);
const pTop = clubPlan(W, top), pLow = clubPlan(W, low);
assert.ok(['win-now', 'balanced', 'develop', 'rebuild'].includes(pTop.direction));
assert.equal(clubPlan(W, top), pTop, 'plan is stable within a window');
assert.deepEqual(clubPlan(W, top).identity, pTop.identity, 'identity is stable');
assert.ok(pTop.direction !== 'rebuild' || pLow.direction !== 'win-now');
```

- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement.** Identity from `hashStr(String(t.id))` into five 0–1 values (`youthBias`, `starBias`, `regionBias`, `wageDiscipline`, `risk`). Direction from tier, `t.target`, cash, average starter age, and squad quality vs a tier target. Store on `t.plan`; refresh at season start and after tier moves via `refreshPlans`.
- [ ] **Step 4:** run → pass.
- [ ] **Step 5: Commit** `feat(manager): AI club plans and identity`.

---

### Task 3: Need slots and market index

**Files:**
- Modify: `apps/manager/js/transfer-ai.js`
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Produces: `squadQuality(W, t)`, `clubNeeds(W, t)`, `buildMarketIndex(W)`, `shortlistSlot(W, t, slot, index)`.

- [ ] **Step 1: Failing test:**

```js
import { squadQuality, clubNeeds, buildMarketIndex, shortlistSlot } from '../js/career.js';
const q = squadQuality(W, top);
assert.ok(q > 0 && q <= 99);
const needs = clubNeeds(W, top);
assert.ok(needs.length <= 3, 'at most 3 open slots');
const index = buildMarketIndex(W);
assert.ok(index instanceof Map && index.size > 0);
const slot = { role: 'Mid', level: 'starter', minQuality: q * 0.96, maxAge: 30, status: 'open' };
const cands = shortlistSlot(W, top, slot, index);
assert.ok(cands.every(c => c.pid !== top.players[0]), 'never shortlists own player');
assert.ok(cands.every(c => c.score >= 0));
```

- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement.** `Q` = mean overall of the best 12 players of the club. Slot levels from the spec. Open slots on weak/leaving/injured holders, thin roster, thin academy (prospect) or a win-now club below tier strength; cap 3. Index = `Map<role, pid[]>` sorted by overall, built once per call. Candidate band 0.8–1.2× the slot requirement; filters per the spec; score per the spec.
- [ ] **Step 4:** run → pass.
- [ ] **Step 5: Commit** `feat(manager): AI need slots and market index`.

---

### Task 4: Shared interest scoring

**Files:**
- Modify: `apps/manager/js/transfers.js` (`interestedClubs` → thin wrapper)
- Modify: `apps/manager/js/transfer-ai.js`
- Test: `apps/manager/test/transfers.test.mjs` (must keep passing), `transfer-ai.test.mjs`

**Interfaces:**
- Produces: `interestScore(W, p, t, slot?)` from `transfers.js`.
- `interestedClubs(W, p, limit)` keeps its current signature and output shape.

- [ ] **Step 1:** Add a test that `interestScore` ranks a same-region, cash-rich, needful club above a cross-region, capped, full club for the same player.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** by moving the body of `interestedClubs`'s per-club loop into `interestScore`; keep the early active-bid/pre-contract entries in the wrapper. No behaviour change for the existing test.
- [ ] **Step 4:** run `transfers.test.mjs` and `transfer-ai.test.mjs` → both pass.
- [ ] **Step 5: Commit** `refactor(manager): shared AI interest scoring`.

---

### Task 5: Buyer and seller valuation

**Files:**
- Modify: `apps/manager/js/transfer-ai.js`
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Produces: `buyerValuation(W, buyer, p, slot)`, `sellerReservation(W, seller, p, buyer)`.

- [ ] **Step 1: Failing test:**

```js
import { buyerValuation, sellerReservation } from '../js/career.js';
const seller = W.teams.find(t => t.tier === 1 && t.id !== W.userTeamId);
const buyer = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId && t.id !== seller.id);
const target = W.players[seller.players[0]];
const base = marketValue(W, target);
const ask = sellerReservation(W, seller, target, buyer);
target.listed = true;
const listed = sellerReservation(W, seller, target, buyer);
assert.ok(listed < ask, 'listed seller asks less');
delete target.listed;
target.contractEnd = W.year;
assert.ok(sellerReservation(W, seller, target, buyer) < ask, 'expiring asks less');
assert.ok(buyerValuation(W, buyer, target, { level: 'starter', minQuality: 60 }) > 0);
```

- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** the two formulas from the spec, reusing `marketValue`, `smartAskingPrice`, `isRivalry`, `metaFit` and `chemistryFit` (a small local helper: shared language/personality/traits). Apply the club's `risk` as a bounded ±10–15% variance using `transferRng(W)`.
- [ ] **Step 4:** run → pass.
- [ ] **Step 5: Commit** `feat(manager): AI buyer ceiling and seller reservation valuation`.

---

### Task 6: Talks, bid rounds, negotiation

**Files:**
- Modify: `apps/manager/js/transfer-ai.js`
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Produces: `openTalks(W, p, suitors)`, `advanceTalks(W, hooks)`, `resolveTalks(W, hooks)`.

- [ ] **Step 1: Failing test:** two AI suitors for one listed player → after `advanceTalks`, exactly one `winnerClubId`, `fee >= sellerReservation`, both suitors in `offers`, and the loser's need slot is `open` again.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** rounds per the spec: opener `valueTo × openerFactor`, seller accept at reservation, counter within 15%, buyers improve up to their ceiling for at most 3 rounds, loser pivot. `hooks = { money, join, removeFromClub }` keeps the module free of `club.js` imports.
- [ ] **Step 4:** run → pass.
- [ ] **Step 5: Commit** `feat(manager): AI transfer talks with bid rounds`.

---

### Task 7: Player willingness and terms

**Files:**
- Modify: `apps/manager/js/transfer-ai.js`, `apps/manager/js/club.js` (`termsLikelihood` reuse)
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Produces: `willingnessScore(W, p, t, terms)`, `negotiateTerms(W, p, t, terms)`.

- [ ] **Step 1: Failing test:** a higher wage or a starter role raises the score; a rival club lowers it; a player who just joined a club gets a large penalty; a below-threshold offer returns `{ ok: false }` and the next bidder is tried.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** by combining `termsLikelihood` terms with club-level, league/region, role and chemistry terms. Keep the user's flow unchanged.
- [ ] **Step 4:** run → pass.
- [ ] **Step 5: Commit** `feat(manager): shared player willingness for AI transfer terms`.

---

### Task 8: Seller shop list and squad repair

**Files:**
- Modify: `apps/manager/js/transfer-ai.js`
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Produces: `chooseShopList(W, t)`, `repairSquad(W, t, role, hooks)`.

- [ ] **Step 1: Failing test:** after a starter sale, `clubNeeds` contains a starter slot for that role; `repairSquad` either promotes an academy player or starts a shortlist/talks; a protected star is not sold below `1.4 × marketValue`; near the deadline with no replacement, the sale is blocked.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** shop-list rules and the protection/repair checks. Set `t.plan.protectedIds` from the plan (best player, highest value, or home-grown franchise star).
- [ ] **Step 4:** run → pass.
- [ ] **Step 5: Commit** `feat(manager): AI seller policy and squad repair`.

---

### Task 9: Free agency, renewals, pre-contracts

**Files:**
- Modify: `apps/manager/js/transfer-ai.js`, `apps/manager/js/club.js` (`offseasonPlayers` renewal branch)
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Produces: `runContractWave(W, hooks)`, `runFreeAgency(W, hooks)`, `aiPreContracts(W, hooks)`.

- [ ] **Step 1: Failing test:** in an off-season window, run the contract wave + free agency and assert (a) more than half of completed AI moves are free transfers, (b) a contested free agent has exactly one winner, (c) an AI pre-contract joins its club at rollover, (d) renewals never push a club over its wage cap, (e) in-season emergency signing only happens when a club is below roster minimum.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement.** Replace the flat 70% AI renewal with plan + willingness. AI pre-contracts use `canPreContract` rules after day 180. Free-agent competition: all interested clubs submit packages, the player chooses by willingness + money.
- [ ] **Step 4:** run → pass.
- [ ] **Step 5: Commit** `feat(manager): AI free agency, renewals and pre-contracts`.

---

### Task 10: AI loans and trades

**Files:**
- Modify: `apps/manager/js/transfer-ai.js`
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Produces: `runAiLoans(W)`, `tryAiTrade(W, a, b, hooks)`.

- [ ] **Step 1: Failing test:** a prospect only loans to a club where they'd start; a loan returns at split/season end via `returnExpiredLoans`/`returnAcademyLoans`; a swap only happens when values are within 15% and both rosters stay legal.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** by extending the existing academy-loan logic and adding a rare 1-for-1 + cash swap path.
- [ ] **Step 4:** run → pass.
- [ ] **Step 5: Commit** `feat(manager): AI loans and player trades`.

---

### Task 11: User interplay (hybrid offers, fairness floor, identity)

**Files:**
- Modify: `apps/manager/js/club.js` (`aiBids`), `apps/manager/js/transfer-ai.js`
- Test: `apps/manager/test/transfer-ai.test.mjs`, `transfers.test.mjs`

**Interfaces:**
- Produces: `inboundOfferChance(W, p)`, `fairnessFloor(W, p)`; offer objects gain `fromPlan`.

- [ ] **Step 1: Failing test:** over many seeded trials, offer counts ordered listed > unhappy/expiring > happy unlisted; a 0.5× market-value bid is never created; `notForSale` lowers the count; an offer for a user player carries `fromPlan`; `aiTransfers` never moves a user player.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** the tiered chance, the 0.75× floor (below it: no formal offer), the toggle, and the plan tag. Keep accept/reject/counter untouched.
- [ ] **Step 4:** run both test files → pass.
- [ ] **Step 5: Commit** `feat(manager): hybrid AI offers for user players`.

---

### Task 12: Orchestration, caps and performance

**Files:**
- Modify: `apps/manager/js/transfer-ai.js`, `apps/manager/js/club.js` (`weekly` calls `runTransferAI`)
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Produces: `runTransferAI(W, hooks)`; `weekly` becomes `ensureTransferState → aiBids → agentHeadsUpWeekly → sponsorOffer → runTransferAI → peopleWeekly ...` (no separate `aiMarket`/`aiTransfers` calls).

- [ ] **Step 1: Failing test:** run a full `weekly(W)` over an open window; assert every club was evaluated (log counter = team count), caps hold (≤3 deals/club, ≤3 suitors/player, ≤3 rounds), and the same seed gives the same log twice.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** the cheap-pass/expensive-pass loop and caps. Keep `aiMarket` only for non-transfer squad maintenance (academy stocking) or fold it in; no free-agent preemption.
- [ ] **Step 4:** run → pass; log the tick time.
- [ ] **Step 5: Commit** `feat(manager): plan-driven transfer AI orchestration`.

---

### Task 13: Telemetry and long-run balance harness

**Files:**
- Modify: `apps/manager/js/transfer-ai.js` (`transferMetrics`)
- Test: `apps/manager/test/transfer-balance.test.mjs` (create, slow test)

**Interfaces:**
- Produces: `transferMetrics(W)` returning `{ deals, freeShare, netSpendByTier, feeOverValue, unfilledSlots, capViolations, crisisClubs }`.

- [ ] **Step 1: Failing test:** simulate 10 seasons with `weekly` (or a fast loop), then assert: no club below `ROSTER_MIN`, no cap violation, squad-strength dispersion within each tier stays within a band (no collapse to equal strength, no unbounded runaway), value inflation bounded, free-agent share in an agreed target band.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** the metrics and adjust `TRANSFER_TUNING` until the bands pass. Record the observed numbers in the spec or a short report.
- [ ] **Step 4:** run → pass.
- [ ] **Step 5: Commit** `test(manager): long-run transfer balance harness`.

---

### Task 14: News/UI surfaces and tuning docs

**Files:**
- Modify: `apps/manager/js/news.js`, `apps/manager/js/ui/screens.js`, `apps/manager/js/ui/app.js`
- Modify: `docs/superpowers/specs/2026-12-16-transfer-ai-design.md` (final tuning table)
- Test: `apps/manager/test/transfer-ai.test.mjs`

**Interfaces:**
- Consumes: `W.transferLog`, offer `fromPlan`.
- Produces: news items for AI-AI signings, bidding wars and plan shifts; offer mail with club direction and fee-vs-value; world transfers rows with a reason tag.

- [ ] **Step 1: Failing test:** a completed AI-AI deal produces one news item with both club names and the fee; an inbound offer mail includes the buyer's plan label; a transfer-history row keeps its `kind`/reason.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** the news/mail/UI additions.
- [ ] **Step 4:** run all Manager tests (`npx tsx` each test file) → pass.
- [ ] **Step 5: Commit** `feat(manager): transfer AI news and identity surfaces`.
