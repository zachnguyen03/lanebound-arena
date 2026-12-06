# P12 — Patch-day meta events (Manager)

Date: 2026-12-06. Branch: `feature/p12-patch-events`. Implements the patch-day
half of proposal `docs/superpowers/proposals/2026-12-06-market-research-proposals.md`
§P12 (the era start points remain a separate, larger follow-up).

## What changed

Balance patches already exist as three calendar events a year (`meta.js`
`newPatch`, labeled "Mid-season patch" / "Worlds patch" in the calendar) and
already post a news digest. This feature makes patch day a lived event:

### Player reactions (`meta.js patchDay`)

On every patch, every club's players check the changes against their comfort
pool (mastery ≥ 0.98):

- a **nerfed** comfort champion costs **−2 morale** per change (capped at
  **−4** total),
- a **buffed** comfort champion grants **+1 morale** per change (capped at
  **+2** total),
- morale clamps to the teamTalk bounds (20–100); players without a morale
  value are treated as neutral 60.

The user's club reactions are appended to the patch news digest
(`newsPatch(W, patch, reactions)`): "Squad reaction: Name −2, Name +1 morale."
— the effect is visible with numbers, per the ground rules.

### League-wide adaptation window (`patchFocus`)

Every club gets `t.patchFocus = 2–4` weeks (2 base, +1 for head/strategy
rating ≥ 7, +2 for ≥ 12). While it lasts, `coach.js draftWeights` multiplies
draft noise by `1 − 0.2 · styleScale(head rating)`: sharp staff drafts cut
through the new meta faster. `patchWeekly` (club weekly tick) decrements the
window; at 0 the old behaviour returns exactly (additive save safety — teams
without the field are unaffected).

## Files

- `apps/manager/js/meta.js` — `patchDay(W)` (reactions + patchFocus),
  `patchWeekly(W)`; `newPatch` now calls both (reactions feed the news).
- `apps/manager/js/news.js` — `newsPatch` gains an optional reaction line.
- `apps/manager/js/coach.js` — `draftWeights` noise reduction while focused.
- `apps/manager/js/club.js` — weekly tick calls `patchWeekly`.
- `apps/manager/test/patch-day.test.mjs` — reactions and bounds, staff-scaled
  windows, draft-noise comparison, weekly decay, real-`newPatch` integration.

## Verification

- `patch-day.test.mjs` ok; `career/board`, `wave2-cards`, `morale`, `coach`,
  `engine` suites pass (they all run `newSeason` → `newPatch` → `patchDay`).
- `tsc --noEmit` clean; manager vite build passes.
