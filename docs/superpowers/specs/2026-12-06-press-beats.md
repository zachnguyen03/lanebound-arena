# P3 — Post-match press conference beats (Manager)

Date: 2026-12-06. Branch: `feature/p3-press-beats`. Implements proposal
`docs/superpowers/proposals/2026-12-05-feature-proposals.md` §P3 on top of the
P2 morale loop and the P1/P6 foundations.

## What changed

After each finished series involving the user, the post-game screen gains one
**press conference** panel: a reporter asks one question with three answers.
The user picks; AI clubs have no press state (they are simulated clubs, not
speakers). Never more than one question per series.

### Questions and answers (`apps/manager/js/press.js`)

| Answer | Effect |
|---|---|
| **Credit the rookies** | Up to 3 young starters (`age <= 22` or `firstYear === W.year`) gain **+3..+6 morale** (clamped by the head coach's mental-style `[lo, hi]` bounds). If the club **lost** the series, board confidence takes a tiny hit (**−0.6**, logged on the board ledger). |
| **Credit the plan** | **Coach goodwill +4** (additive `t.coachGoodwill`, 0–100, clamped) and **+0.3 club rep** (sponsor-appeal proxy). Board confidence unchanged. |
| **Credit the opponents** | **Rivalry heat +1** with that club (capped at 10 by `addRivalry`) and **+0.4 club rep** (media-buzz proxy). No morale change. |

Anti-goal respected: no option is strictly dominant — rookies boost morale but
risk board ire after a loss; the plan builds a passive but tiny coach-fit edge;
opponents build long-term rivalry stakes instead of immediate gains.

### Coach goodwill (`apps/manager/js/coach.js`)

`coachFit()` multiplies its (already tiny) plan-fit damage bonus by
`1 + (goodwill − 50) / 250` — ±20% of `FIT_DMG · styleScale`, i.e. at most
about ±0.35% damage. Neutral at 50; teams without the field are unaffected
(additive save safety). `pressWeekly()` (called from the club weekly tick)
decays goodwill 25% of the way back toward 50 so press answers never stack
permanently.

### Determinism

The question and the option order come from a seeded hash of
`seriesId:teamA:teamB:year` (mulberry32), so the same series always asks the
same question in the same order; the morale bump size derives from the answer
seed, not `Math.random()`. Save shape `W.press = { pending, log }` is additive;
old saves gain the field on first series end.

## Files

- `apps/manager/js/press.js` — new: question pool, `pressAfterSeries`,
  `answerPress`, `pressWeekly`.
- `apps/manager/js/coach.js` — `coachFit` reads goodwill (neutral-safe).
- `apps/manager/js/calendar.js` — `seriesDone` creates the pending question
  for user series (next to `boardSeries`).
- `apps/manager/js/club.js` — weekly tick calls `pressWeekly`.
- `apps/manager/js/ui/matchday.js` — post-game panel: question, three answer
  buttons, then the recorded effect lines as pills.
- `apps/manager/js/career.js` — re-exports the new module.
- `apps/manager/test/press.test.mjs` — 7 checks: pending-question shape and
  determinism, no press for AI-only series, all three answer effects and their
  bounds, one-answer-per-series, weekly decay.

## Verification

- `node node_modules/tsx/dist/cli.mjs apps/manager/test/press.test.mjs` — ok.
- `coach/morale/engine` suites pass; `tsc --noEmit` clean; manager vite build
  passes (UI wiring compiles).
