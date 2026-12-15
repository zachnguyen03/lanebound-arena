# Champion mastery rework: measurements

Script: `npx tsx apps/manager/test/mastery-season.mjs '<MASTERY_CFG overrides JSON>' <worlds>`. One season per world, fast engine, tier-0 starters (250 players), mean champions per player by grade. "Top 20%" = top fifth by overall (proxy for elite). 3 worlds per row; S range = min-max of mean S across worlds. No winner is picked here; numbers are guides for the owner to choose by feel.

Target (spec): average pro 0-1 S, 2-3 A, rest B/C; elite 1-3 S.

## End of season (mean per player)

| Config | Group | S | A | B | C | Above floor | S range |
|---|---|---|---|---|---|---|---|
| Baseline (old code, 1 world) | all | 3.30 | 0.82 | 1.90 | 23.98 | n/a | n/a |
| Baseline | top 20% | 3.34 | 0.77 | 2.16 | 23.73 | n/a | n/a |
| New defaults (grind 0.012, slope 0.00625) | all | 0.12 | 0.52 | 1.50 | 27.87 | 1.93 | 0.11-0.13 |
| | top 20% | 0.56 | 0.47 | 1.86 | 27.11 | 2.07 | 0.54-0.59 |
| | rest | 0.00 | 0.54 | 1.40 | 28.07 | 1.87 | 0-0 |
| grind 0.008 | all | 0.09 | 0.40 | 1.56 | 27.95 | 1.70 | 0.08-0.10 |
| | top 20% | 0.43 | 0.48 | 1.94 | 27.15 | 1.77 | 0.39-0.47 |
| grind 0.016 | all | 0.16 | 0.62 | 1.43 | 27.79 | 2.10 | 0.15-0.17 |
| | top 20% | 0.72 | 0.35 | 1.75 | 27.17 | 2.20 | 0.63-0.79 |
| slope 0.005 | all | 0.04 | 0.37 | 1.44 | 28.15 | 1.93 | 0.04-0.04 |
| | top 20% | 0.20 | 0.73 | 1.82 | 27.24 | 1.97 | 0.19-0.22 |
| slope 0.0075 | all | 0.23 | 0.55 | 1.64 | 27.58 | 1.87 | 0.22-0.24 |
| | top 20% | 0.84 | 0.23 | 1.93 | 27.01 | 2.00 | 0.73-0.90 |

## Season start (new defaults, after createWorld + newSeason, 3 worlds)

All starters: S 0.11, A 2.47, B 1.75, C 25.67, above floor 8.53 (S range 0.10-0.13). Start-of-season A is on target for the average pro, but most of it decays within the season (A 2.47 to 0.52, S ~0.1 to ~0.1); mean count above the memory floor falls from 8.5 to 1.9.

Start for the variants (all players): grind 0.008 S 0.12 / A 2.44; grind 0.016 S 0.10 / A 2.48; slope 0.005 S 0.08 / A 1.82; slope 0.0075 S 0.20 / A 2.80.

## Reading the numbers

- Average pro: S is within target (0-1) in every config; A (0.4-0.6) is below the 2-3 target at season end in every config, even though it is on target at start. The decay/forgetting side (decay, floor, pool size) is what eats A during the season, not the two knobs varied here.
- Elite (top 20%): S is 0.2-0.84, below the 1-3 target in every config; ceiling slope moves it most (0.2 at 0.005, 0.84 at 0.0075).
- Baseline had ~3.3 S for everyone, so S is down ~25x for the average pro (and ~6x for top 20%).

## What each knob does

- `grindRate` (spec 0.012): fraction of the gap to the player's ceiling closed per champion game played (before multipliers). Higher = pros reach and hold A/S on their mains faster and more of them. It moves A for average pros more than S (0.008 to 0.016: all-player A 0.40 to 0.62, S 0.09 to 0.16).
- `ceilSlope` (spec 0.00625): how much each point of overall above 50 raises a player's mastery ceiling (ceiling = 0.90 + (overall - 50) * slope, clamped 0.90-1.15). S needs 1.08, so this is the elite-vs-average lever: it mostly moves top-20% S (0.20 to 0.84) and the start-of-season A/S for everyone.
- `aboveFloor` column: champions per player currently above the memory floor (the part that can still decay). About 2 at season end across all configs.

## Caveats

- Baseline is a single world; new/variant rows are 3 worlds each (worlds differ, spread is small: S range under 0.2 even for top 20%).
- Fast engine path (`fastsim.js` -> `engine.ts`) imports `@sim/simulate`, `@sim/balance`, `@sim/cadence`, `@data/champions/kits`. The working tree had uncommitted edits in `sim/*` and `data/champions/kits.ts` from another session when these were measured, so match outcomes (and hence confidence/play counts) could differ from a clean checkout. The effect on mastery is probably small but unverified; re-run after those land.
