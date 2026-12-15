# Task 1 report

Built `apps/manager/js/mastery.js` (all interfaces from the brief plus exported `MASTERY_CFG`), `apps/manager/test/mastery.test.mjs`, and the measurement script `apps/manager/test/mastery-season.mjs`. Nothing is wired into existing code.

## TDD
- RED: `npx tsx apps/manager/test/mastery.test.mjs` failed with module-not-found for `mastery.js` (before the file existed).
- GREEN: same command prints `mastery.test ok`.

## Baseline (current HEAD, one season, fast engine, 12 s runtime; `baseline.txt`)
250 tier-0 starters, top-20% cut overall >= 81. Mean champions per player:
- all: S 3.30, A 0.82, B 1.90, C 23.98
- top 20%: S 3.34, A 0.77, B 2.16, C 23.73
- rest: S 3.28, A 0.84, B 1.82, C 24.05
Confirms the bug: ~3.3 S per player, no difference between elite and average.

## Notes
- Baseline script fixes: `map(overall)` passed the index as role; use `p => overall(p)`.
- Memory floor with missing `peak` is 0.80, so an unpeaked champion above 0.80 can decay/pay grind cost down to 0.80 (Task 2 sets peak = prof).
- Overflow decay (3x) replaces, not adds to, the normal decay for a champion that is also unplayed. Overflow set = champions >= 0.98, ranked by prof, beyond poolSize; ties broken by key order.
- Confidence entries with |conf| < 0.001 are deleted on weekly fade.
- Grind never lowers prof when it is above the ceiling (gain clamped at 0).
