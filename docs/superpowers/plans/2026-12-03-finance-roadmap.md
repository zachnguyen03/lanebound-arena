# Finance Overhaul Roadmap (Manager)

> **Status:** saved for later, as scope and estimates only. Not yet an implementation plan. Before any building:
> 1. Confirm the v1/v2 split.
> 2. Pick an implementation approach.
> 3. Write the spec at `docs/superpowers/specs/<date>-finance-design.md` and have it approved.
> 4. Write the task-by-task plan with superpowers:writing-plans.

**Scope:** Manager only, meaning `apps/manager`. Shared `sim/` is read-only. Never touch apps/career, packages/career or arena-manifest.json.

## Why

User issue #4: "The finance systems is too simple and bland. I can just not care about financial and we still make profit and be rich as hell."

The user wants finance that is thorough, mimics a real business and is interactive, in the style of Football Manager. They chose **real stakes**. A careless manager loses transfer power and can be sacked, but the club itself survives.

## Current state (2026-12-03, branch preview/w1w2-cards)

**Ledger.** Money moves through `money(W, t, amount, cat)`, recorded in `t.fin[monthKey]`. Categories:
- bonuses
- compensation
- facilities
- prizes
- scouting
- sponsors
- staff
- transfers
- wages

**Constants.** `WAGE_CAP = [3_800_000, 650_000, 200_000]`, `ECONOMY_SCALE = 3.8`.

**Sponsor income.** `sponsorBase` (world.js) = reputation × 300 × region × tier factor × media.

**Weekly cash flow** (club.js `weekly()`):
- It pays `t.sponsors` weekly.
- A club without sponsors still gets a **free baseline** of `sponsorBase(t) * 0.6`.
- It deducts payroll/52 and staff wages/52.

**Prizes.** `PRIZES` in calendar.js.

**Board.** `requestBudget` in board.js gives +10% at most and needs confidence ≥ 50.

**Sponsor deals.** club.js `sponsorOffer`/`acceptSponsor`: at most 3 sponsors, with a top-4 bonus.

**Transfers** are blocked when cash < 0. This is the only existing financial penalty.

**Example user club:** ~$2.7M/yr in sponsors against ~$0.73M payroll and ~$0.2M staff. Hugely profitable with no effort.

## Stakes design (proposed; user agreed to "real stakes")

**Season budgets.** The board sets a transfer budget and a wage budget each season from projected revenue. The manager can shift money between the two.

**No free money.** Remove the free baseline sponsor income and rebalance the economy:
- A well-run mid-table club roughly breaks even.
- A successful club profits.
- An overspender bleeds money.

**Board reacts monthly.** A monthly profit-and-loss statement goes to the board. Losses against its target lower confidence, and confidence already drives sacking.

**Cash crisis escalates in stages:**
1. Cash below zero: transfer embargo (already exists).
2. Wages paid late: player morale drops and stars ask to leave.
3. About 8 weeks in the red: the board forces a sale. The manager picks the player from a shortlist; if they don't, the board picks.

**Loans** are a lifeline. They carry interest and need board approval.

**AI clubs follow the same rules.** Overspending AI clubs are forced to sell too, which later feeds the AI transfer market (issue #1).

## v1 scope (estimate ~1,200–1,500 lines)

Estimates are calibrated on the coach identity work: ~275 lines of product code and ~425 lines of tests.

| Piece | Product code |
|---|---|
| Season budgets (transfers and wages, shifting between them), board logic and UI | ~100 |
| Remove the free baseline and rebalance the economy | ~30, plus a ~80-line tuning harness |
| Monthly profit-and-loss and the board confidence reaction | ~50 |
| Cash crisis: late wages, morale, forced-sale shortlist | ~170 |
| Loans | ~80 |
| AI clubs on the same rules (forced AI sales) | ~40 |
| Fanbase as a number; revenue streams (merchandise, streaming, league share, viewership); operating costs | ~150 |
| Profit-and-loss screen with forecast (UI) | ~120 |
| Save migration v8 → v9 (`MIGRATIONS[8]` in ui/store.js) | ~20 |
| **Product subtotal** | **~750–850** |
| Tests | ~400–500 |

## v2 scope (estimate ~1,300–1,600 lines)

| Piece | Product code |
|---|---|
| Contract details in the FM style: bonuses, release clauses, agent fees. These reach into transfers and player talks. | ~300 |
| Sponsor negotiation with clauses | ~250 |
| Owner types and takeovers | ~200 |
| Inbox money decisions | ~150 |
| Merchandise pricing | ~60 |
| Tests | ~400 |

## Risks

**Rebalancing is the main risk.** Hitting "mid-table breaks even, overspender loses" needs several measure-and-tune rounds. Use a harness like `apps/manager/test/coach-fit.mjs` that simulates seasons across all 120 clubs and reports profit-and-loss by tier and finish. This costs time more than lines.

**AI forced sales** must not empty AI rosters. Each AI club needs a floor of starters.

**Old saves** get a migration. Existing clubs may start the new economy rich, so decide whether to normalize their cash.

## Open questions (resolve before the spec)

- Confirm the v1/v2 split. Is anything in v2 needed in v1?
- Implementation approach: the options still need to be laid out and one chosen.
