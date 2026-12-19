# AI-to-AI transfer market revamp (Manager) — design

Status: draft for approval · 2026-12-16 · Manager only (`apps/manager`), not Career.

## Intent

Replace the current one-week AI heuristic with a persistent, plan-driven transfer engine. Every AI club gets a multi-season plan, a needs-based shortlist, an internal valuation, and real competition for targets. Free agency dominates, as in real esports: most movement happens in the off-season when contracts expire, with paid transfers reserved for upgrades, buyouts and mid-season fixes. The same interest and willingness model serves AI-to-AI deals, AI bids for user players, and the user's own signings. Everything is tunable and validated over long saves.

## Decided by the user

1. **Churn:** balanced overall, but the free-agent market is the main event, especially in the off-season (esports teams snatch expiring players).
2. **AI vs user players:** hybrid (option C): AI may approach any user player, tiered by listed > expiring/unhappy/low playing time > happy unlisted, with a fairness floor and a per-player "Not for sale" toggle (see "User interplay").
3. **Realism vs fun:** balanced, leaning fun.
4. **Club identity visibility:** the user sees a club's identity when it sends an official offer, and AI-AI moves and plan shifts appear in news.
5. **Performance:** process as many clubs as possible without lag.
6. **Deliverables:** this design plus an implementation plan.

## Calls made by Claude (user may correct)

- **Hybrid offer policy details.** Listed players draw frequent competitive offers; expiring/wantsOut/unhappy/low-playing-time players draw moderate interest; happy unlisted players only draw genuine-need clubs at fair value. The "Not for sale" toggle lowers (not zeroes) the chance. Offers below the fairness floor are suppressed or shown as inquiries, never as insulting formal bids.
- **Free agency is one engine, not a side step.** `aiMarket` stops preempting the paid market; free agents become candidates with fee 0 inside the same plan loop.
- **Squad quality `Q`** = mean `overall` of the club's best 12 players; slot levels are fractions of `Q` (FM-style).
- **Sellers always sell at their reservation price** (TFM2-style), except for roster-minimum, no-replacement-near-deadline, or protected-star rules.
- **Identity is seeded per club** from id/region/tier and then evolves with results, finances and board targets; it is semi-stable, not remade every window.
- **Tuning lives in one exported object** (`TRANSFER_TUNING`) in `transfer-ai.js`.
- **Old saves** lazily initialise the new fields; no `SAVE_VERSION` bump (repo convention).
- **Determinism:** transfer code uses the existing seeded RNG; `Math.random` is removed from AI market paths.

## Problem

`aiTransfers` today: up to six random buyers per week, weakest starter only, highest-OVR same-role target, fixed asking price, no seller agency, no competition, no negotiation, no replacement planning, no AI loans/trades/pre-contracts, no club identity, no telemetry. `aiMarket` separately fills squads from free agents, hiding holes and blunting paid moves. `interestedClubs` is sophisticated but only used for user players and the profile page.

## Goals

- AI clubs behave like distinct, competent (sometimes fallible) front offices.
- The off-season free-agent wave is the main driver of roster change.
- Paid transfers clear at competitive prices when several clubs want the same player.
- Clubs protect cores, replace what they sell, and never end a window unable to field a team.
- Long saves stay balanced: no runaway club, no eternal bottom, no bankruptcy spiral, no hoarding.
- Weekly cost is bounded and scales to every club in the world.
- The user can read what the AI is doing (offers + news) and intervene.

## Non-goals

- A full agent/entourage simulation.
- Real-world transfer-fee calibration.
- Multi-team trades (1-for-1 swaps plus cash only).
- Save migration beyond lazy initialisation.

## Design

### 1. Market calendar

Two windows, using the existing `transferWindow(W)` open/closed flag:

- **Off-season window (main):** from season review through roster lock. Order: renewals → pre-contract arrivals → contract expiries → free-agent wave → leftover fills. Most AI movement happens here.
- **Mid-season window:** shorter, fewer deals; injury/role fixes, buyouts, loans, and a small free-agent pool for emergencies.
- **Roster locks** at the end of each window stop late churn and give the user a stable roster.

### 2. Club plans and identity

```js
t.marketPlan = {
  direction: 'win-now' | 'balanced' | 'develop' | 'rebuild',
  horizonYears: 3,
  identity: { youthBias, starBias, regionBias, wageDiscipline, risk },
  protectedIds: [],
  shopIds: [],
  needs: [],
  windowDeals: 0,
};
```

- `identity` is seeded from the club id and stays stable; `direction` is derived from tier, board target, cash, squad age/quality vs tier, and recent results, and is refreshed at season start and after tier moves.
- `needs` refresh every window.
- **Visibility:** an official offer's mail shows the buyer's direction ("Rebuilding", "Win-now"); news reports AI-AI signings and plan shifts ("X commit to a rebuild"). Internal scores stay hidden.

### 3. Need slots

```js
{ role, level, minQuality, maxAge, maxFee, maxWage, urgency, status,
  candidates: [{ pid, score, price, wage }], createdDay, deadlineDay }
```

- Levels: `star` (1.1×Q), `starter` (0.96×Q), `rotation` (0.87×Q), `depth` (0.8×Q), `prospect` (0.85×Q, age ≤ 20).
- Open when: the role holder is below 0.8×Q / leaving / injured; roster size is below target; the prospect pipeline is thin; or a win-now club is below its tier's target strength.
- Cap open slots at 1–3 per club per window; pause when budget or squad size is exhausted. A slot persists across weeks until filled or the window closes.

### 4. Candidate discovery and interest

- One market index per weekly tick: `Map<role, pid[]>` sorted by overall.
- Candidate band: 0.8×–1.2× the slot requirement (skip "too good" and "too weak").
- Filters: not the buyer; not the user team (user listed players enter via inbound offers); not loaned or pre-contracted; resale lock; seller roster floor; affordability (fee + wage); region/import rules; chemistry.
- Score:

```js
score = 4.5 * qualityGap + youthAppeal + regionFit + availability
      + contractValue + planFit + priceFit + chemistryFit;
```

- Refactor `interestedClubs` into `interestScore(W, p, t, slot?)`; keep the array wrapper for the profile UI. AI knowledge stays symmetric (full ratings); scouting fog remains user-side.

### 5. Valuation

- `marketValue` remains the public anchor.
- **Buyer ceiling:**

```js
valueTo(buyer, p, slot) = marketValue(W, p)
  * needGap(slot, p) * planFit(buyer.plan, p) * scarcity(buyer, p.role)
  * contractFactor(p) * rivalry(buyer, seller) * metaFit(W, p)
  + chemistryFit(buyer, p);
```

- **Seller reservation:**

```js
reservation(seller, p, buyer) = smartAskingPrice(W, p, buyer)
  * planMultiplier(seller, p)          // shop list 0.9, key player 1.2–1.4
  * replacementDifficulty(seller, p)   // thin role, no academy cover 1.15–1.35
  * (p.contractEnd <= W.year ? 0.6 : 1);
```

- **Fun variance:** each club's `risk` applies ±10–15% and can produce overpays or mistakes, but never beyond budget. Internal value is remembered for the window to avoid flip-flopping.

### 6. Bidding and negotiation

- `W.transferTalks[pid] = { offers: [...], stage, winnerClubId }`, one entry per player.
- Round 1: each suitor offers `valueTo × openerFactor` (0.8–1.2, stable per club), capped by the seller's ask.
- Seller: accepts the best offer ≥ reservation; otherwise counters at `max(reservation, best × 1.1)` when within 15%; otherwise lets the bid go.
- Buyers improve up to their ceiling for 2–3 rounds; losers drop out and their slots reopen so they pivot to the next candidate.
- The winner then negotiates personal terms. If the player rejects, the next bidder is approached.
- Deadlines: window end, offer expiry, max rounds. Every offer is logged.

### 7. Player willingness

One shared score used by both sides: club level vs ability (heavily weighted), league/region reputation gap, role/playing time promised vs expected, wage and years, rivalry/distance, chemistry (language, personality, morale), loyalty/ambition, "just joined" penalty, agent relationship. A threshold decides acceptance; intermediate values produce counters. Reuse `termsLikelihood` where possible.

### 8. Seller policy and squad repair

- **Shop list:** surplus players, expiring veterans not being renewed, rebuild assets, and prospects blocked by a starter.
- **Core protection (up to 5, premium only):** each club protects up to five non-listed players (listed players are ineligible). Protected players remain sellable at a 35% premium over their reservation price; protection never makes a player untouchable.
- **Repair:** any starter sale opens a replacement slot immediately, preferring academy promotion, then shortlist/free agency.
- Near deadline, a sale is blocked if no replacement is reachable.

### 9. Free agency, renewals, pre-contracts

- The off-season contract wave is the main event.
- Renewals use plan + willingness; the flat 70% AI renewal rule in `offseasonPlayers` is replaced.
- AI pre-contracts after day 180, using the same rules as the user.
- Free-agent competition: every interested club makes a package offer (wage/years/role); the player picks by willingness + money; exactly one winner.
- In-season free agency is emergency-only (reach roster minimum).
- Paid transfers remain for contracted upgrades.

### 10. Loans and trades

- AI prospects loan to same-region lower-tier clubs when they would start (extend the existing academy-loan logic).
- Surplus players loan for depth or wage relief.
- Rare 1-for-1 swaps plus cash when two clubs' needs complement and values are close (target 5–15% of deals).

### 11. User interplay (Q2 hybrid)

- **Inbound offers:** listed = high; expiring/wantsOut/unhappy/low playing time = medium; happy unlisted = low, genuine-need clubs only, fair value only.
- **"Not for sale"** toggle lowers the odds further; rejecting a huge offer can unsettle the player.
- **Fairness floor:** offers below ~0.75× market value are suppressed or become news inquiries, not formal bids.
- Offer mail shows the buyer's plan direction and the fee vs market value.
- Accept/reject/counter (existing) stays unchanged.
- AI-AI moves appear as news.

### 12. Guardrails

- Roster minimum (5 starters + usable backups) and maximum always hold.
- Core-player protection.
- One-split stay lock: no same-window resale, including across New Year in the off-season window; unlock only in the next transfer window.
- Max deals per club per window (2–3) and max bids per player per window.
- Salary cap and cash floor; AI never spends beyond budget.
- Deadline priority: fill empty roles before upgrades.
- No AI purchase of a user player without an offer the user can accept/counter.
- Transfers commit atomically (one player, one state change).

### 13. Performance

- One index per week; narrow candidate bands; caps: 40 candidates/slot, 3 slots/club, 3 suitors/player, 3 rounds, 3 deals/club/window.
- Cheap pass for all clubs; expensive pass only for clubs with open urgent slots.
- Seeded RNG for tie-breaks and variance.
- Node perf test logs the full-world weekly tick; target < 50 ms, hard assert a generous bound.

### 14. Tuning and telemetry

```js
export const TRANSFER_TUNING = {
  activity: 1, aggression: 1, youthBias: 0.5, competition: 1,
  protection: 1, loanRate: 0.5, tradeRate: 0.3,
  openerSpread: [0.8, 1.2], maxDealsPerClubPerWindow: 3,
};
```

`W.transferLog` records `{ year, day, window, clubFrom, clubTo, pid, fee, value, role, slotLevel, planFrom, planTo, reason, round }`.

Metrics: deals/window, net spend by tier, fee/value distribution, squad-strength dispersion within a tier over 10 seasons, % starters developed vs bought, average age by tier, value inflation, cap violations, clubs in crisis, unfilled slots at close, clubs below roster minimum, offers to user players vs market value, bidding-war rate, sell-to-buy ratio, shop-list clearance time.

### 15. UI and news

- Offer inbox includes club identity/direction and fee-vs-value context.
- News: AI-AI signings, bidding wars, plan shifts, wonderkid breakouts.
- The existing transfer history (`p.transfers`, world transfers screen) gains a reason/plan tag.

### 16. Testing and validation

Invariants: roster min/max; no double move in a window; no duplicate sale; budget/cap respected; protected star not sold cheaply; sold starter repaired or sale blocked; one winner per player; deterministic with a seed; no club left with an empty role at deadline.

Long-run harness (10–20 seasons): dispersion within tiers stays in band, no monotonic champion, no bankruptcy spiral, value inflation bounded.

The existing `apps/manager/test/transfers.test.mjs` must keep passing.

### 17. Phased delivery

- **P0 Foundation:** transfer state/log, tuning, seeded RNG, need slots, shared interest scoring, seller protection + repair, tests.
- **P1 Competition:** talks, bid rounds, reservation prices, counters, AI bidding wars.
- **P2 Agency:** plans/identity, shop lists, free agency/renewals/pre-contracts, loans/trades, off-season churn.
- **P3 Balance & polish:** perf caps, telemetry harness, news/UI, long-run tuning.

## Open questions

1. Exact roster-lock dates relative to splits.
2. How much plan identity to expose in the UI beyond offers and news.

## Final tuning defaults (P3)

`TRANSFER_TUNING` in `apps/manager/js/transfer-ai.js`:

| Knob | Default | Meaning |
|---|---|---|
| `activity` | 1 | global deal volume |
| `aggression` | 1 | how often AI pays above value |
| `youthBias` | 0.5 | prospect vs ready-now |
| `competition` | 1 | how many clubs join talks |
| `protection` | 1 | core-player resistance |
| `loanRate` | 0.5 | senior-loan volume |
| `tradeRate` | 0.3 | swap frequency |
| `openerSpread` | [0.8, 1.2] | per-club opening bid range |
| `maxDealsPerClubPerWindow` | 3 | churn cap |
| `paidTalkCap` | 4 | paid-transfer talks per weekly tick |
| `freeAgentCap` | 120 | free agents evaluated per weekly tick |
| `willingnessFloor` | 0.35 | player acceptance floor for AI terms |

Ten-season harness (`apps/manager/test/transfer-balance.test.mjs`, no match simulation): 2,250 deals, 74% free transfers, average paid fee 0.90× market value, tier-0/1/2 mean starter strength 71.1 / 65.1 / 50.7 with sd 8.1 / 5.6 / 2.3. These are regression bands, not real-world calibration; re-run the harness after tuning.

## Follow-up rules (2026-12-19)

- **Flat wage cap, club-specific budgets.** Every tier shares a $1.5M league wage cap (`WAGE_CAP = [1_500_000, 1_500_000, 1_500_000]`). Each club's board computes its own wage and transfer budgets from its revenue/cash (`computeSeasonBudgets`), initialized at world creation; the effective wage budget is the lower of the club budget and the league cap. Contract wages are calibrated to the new cap (`wageFor` coefficient 86,800), and `ECONOMY_SCALE` is 1.5.
- **One-split stay rule.** A player who joins a club via transfer, free agency, swap, or pre-contract arrival is locked to that club through the current transfer window and cannot be sold, bought, swapped, loaned, released-and-resigned elsewhere, or replaced by AI free agency until the next transfer window opens (at least one split later). The off-season window is one logical window across New Year (`key` `${year}:off`), so a December signing stays locked after Jan 1. Enforcement lives in `recordTransfer`/`join` (lock field `p.moveLockWindow`), `isMoveLocked`, `canSell`, `shortlistSlot`, `resolveTalks`, `clubResponse`, `offerTerms`, `acceptOffer`, `loanOutPlayer`, `runFreeAgency`, `runAiLoans`, `tryAiTrade`, and `aiPreContracts`.
- **Protected lists up to 5 (premium only).** Each club may protect up to five non-listed players (`PROTECTED_LIMIT = 5`). AI clubs select their best non-listed core (signature/starters first) in `chooseShopList`; the user can protect/unprotect up to five in the Contracts screen via `setProtected`. Protection never blocks a sale: it raises the seller reservation by 35% (`sellerReservation` / `canSell`), and AI offers for a user's protected player carry the same 35% premium. Listed players are never protected, and the shop list remains capped at five and excludes protected players.
