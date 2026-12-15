# League structure rework: size and speed report

Measured with `apps/manager/test/league-measure.mjs` (fast engine, `autoUser`, one season via `simTo(..., { until: 'season' })`, single run each on the same machine). Old world = commit 39bb0e2 (last commit before any code change in this plan); new world = this branch.

| | Old (39bb0e2) | New (16/10/10) | Change |
|---|---|---|---|
| Teams | 120 | 180 | +50% |
| Players | 1,485 | 2,000 | +35% |
| `JSON.stringify(W)` at creation | 2,134 KB | 3,134 KB | +47% |
| `JSON.stringify(W)` after one season | 11,158 KB | 16,411 KB | +47% |
| `createWorld` | 32 ms | 50 ms | |
| `newSeason` | 8 ms | 19 ms | |
| One simulated season | 21.9 s | 33.2 s | +52% |

The new pyramid has 1.5x the clubs and about 1.35x the players, and every size and time metric grows by roughly that factor or slightly more (+47% save size, +52% season time). Season time grows a little faster than club count because every tier now plays a single round robin plus an 8-team double-elimination playoff, and each split adds promotion and relegation series and academy loans, so there are more series per club than before. A world saved after one season is about 16 MB of JSON, so saving and loading cost proportionally more; nothing here is a step change, but if save size matters, the season-end save (history, games, series) dominates, not the base world. These are single-run timings and vary by several percent between runs.
