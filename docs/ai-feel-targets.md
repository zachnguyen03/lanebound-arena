# AI feel baseline and targets (Manager config)

Measured from the Q1 decision trace with `apps/lab/ai-feel.ts`:

```bash
npx tsx apps/lab/ai-feel.ts --n 20 --gap 0          # baseline (TEAMFIGHT_R3, Manager config)
npx tsx apps/lab/ai-feel.ts --n 20 --gap 0 --angle  # opt-in R angle search arm
```

20 paired Manager games (`matchConfig`, points + `TEAMFIGHT_R3` + `attr_scaling`, refit lineups at gap 0).
Values are per game, summed over all 10 units (unit-seconds).

## Definitions (what the numbers mean now)

- **idle-like branch**: `planner_idle`, `chase_leashed`, `melee_hold_idle`, `outside_fight_idle`,
  `outside_fight_lab_idle`, `disengage_at_pad_idle`, `no_target`, `sanctuary_lab_parked`, `sanctuary_hold_pad`.
- **idle in range**: non-safe idle with `nearest_enemy_d <= stats.range` (strict, no +0.3 slack).
  Safe sanctuary/lab poses are excluded; holding an objective with no enemy near is not "in range".
- **idle engaged**: non-safe idle with any enemy within `FIGHT_RADIUS` (8 tiles).
- **focus-null combat**: fight active + no team focus + branch is an active combat branch + has a target.
  Split by `fight_called` (a `fight_call` was emitted for the team within the last 1.0 s).
- **R ready (combat)**: `r_ready` (level >= `r_min_level`, `cd_r == 0`) during a combat branch with a target.
- **AoE R hits/cast**: for every R cast with a radius, living enemies within `radius + BODY_RADIUS` of the
  aim centre at cast time (`cast_angle_hits` on the trace).

## Baseline (20 Manager games, gap 0)

| Metric / game | Baseline | Target | Notes |
|---|---:|---:|---|
| Decisions | 13,934 | — | per-game unit decisions |
| Idle (all idle-like) | 119.2 unit-s | — | includes safe holds / objective holding |
| Idle engaged (`<= 8` tiles, non-safe) | 95.4 unit-s | **<= 70** | objective holding with no enemy excluded |
| Idle in range (strict) | 2.08 unit-s | **<= 1.0** | 0.15% of decisions |
| Idle while fight call active + enemy <= 8 | 50.4 unit-s | **<= 35** | |
| Focus-null during active fights (all branches) | 134.4 unit-s | — | mostly dead/planner/walk; not a useful target |
| **Focus-null combat** | **54.1 unit-s** | **<= 25** | called 29.15 / uncalled 24.98 s |
| R ready in fights (all) | 127.8 unit-s | — | |
| **R ready in combat** | **52.5 unit-s** | **<= 40** | 69.8% with enemy in range |
| R casts | 28.15 | >= 28 | |
| AoE R hits/cast | 2.16 | **>= 2.4** | angle-quality KPI |
| Casts | 222.9 | — | 100% applied |
| Cast/move target mismatch | 16.2% | **<= 10%** | remaining is kit-specific target choice |

## Diagnostic breakdown

- **Focus-null was polluted by dead/planner/walk ticks.** Of 26,871 fight-active focus-null decisions over
  20 games, 9,345 were `dead`; most of the rest were planner/walk/sanctuary. Real combat focus-null is
  10,825 decisions (54.1 unit-s/game): ~54% had a fight call within 1 s and ~46% were smaller uncalled
  skirmishes (2v2). The called-gap component comes from short L1/no-call windows after deaths
  (e.g. death-triggered L1 with `shouldCall` false clears the focus until the next 0.5 s call).
- **Idle in range is mostly Hold stance.** Over 20 games with enemies <= 3 tiles (excluding safe poses):
  `melee_hold_idle` 1,462 decisions (1,113 Hold + 349 disengage), `outside_fight_idle` 706,
  `chase_leashed` 245, `no_target` 9. The 1v1 Hold melee Idle is pinned by
  `tests/s6-melee-idle.test.ts` ("preserves Positioning"); changing it is S1/S5 candidate-cell work,
  not a quick patch.
- **Idle during fights** was mostly `planner_idle` units holding their own objective in points mode while
  a fight was active elsewhere; the refined metric only counts non-safe idle with an enemy within 8 tiles.
- **Ult opportunity** is large in unit-ticks but repeated: R-ready combat = 10,471 decisions over 20 games,
  8,068 with an enemy in range; no-cast reasons are `no_tier_proposal` 6,686, `ult_gate` 1,732,
  `ult_worth_it` 1,150, `gates` 539, `cast_Q/W` 364. Most are legitimate holds at bad range/commit;
  the next step is to collapse consecutive ticks into real opportunities before tuning thresholds.
- **Q5 cast/move mismatch**: 18.9% -> 16.2%; remaining mismatches are kit-specific targets (AoE centre
  `pick.who`, `followX`, `combo_target`), not pool/precedence divergence.
- **Q6**: `chase_leashed` 273.3 -> 44.3 decisions/game (-84%); idle-like total 158.6 -> 119.2 unit-s (-25%).

## Ult angle search experiment (opt-in)

`MatchConfig.teamfight.ult_angle_search = true` (available as `--angle` in the lab; NOT in `TEAMFIGHT_R3`
yet) adds pair-midpoint and triple-centroid circle centres for R, requires the primary target to stay hit,
and rejects centres that would friendlyOk-veto the cast.

| 20-game A/B | OFF | ON |
|---|---:|---:|
| AoE R hits/cast | 2.16 | 2.22 (+2.8%) |
| R casts / game | 28.15 | 24.8 (-11.9%) |
| Casts / game | 222.9 | 221.55 |
| Cast/move mismatch | 16.2% | 16.0% |
| Focus-null combat unit-s/game | 54.1 | 49.4 |
| Blue win % | 35 | 60 (n=20, noise) |

Isolated fixture: Sedge R from a clumped setup caught 2 enemies enemy-centred vs 3 with the shifted centre.
Because the 20-game arm lost ~12% of R casts and the win-rate swing is too large to trust at n=20, the flag
stays opt-in until validated at n>=100 and tuned (prefer candidates that keep cast rate and focus hits).

## Next targets (ordered)

1. `melee_hold_idle` / `outside_fight_idle` with enemies near -> S5 candidate-cell hold positions (no idle in range).
2. Focus-null called gaps -> keep focus across death-triggered L1 / short no-call windows; decide whether
   high-value uncalled 2v2 skirmishes should get a light focus call.
3. Ult opportunities -> collapse repeated R-ready ticks into per-fight opportunities, tune `ult_gate` /
   `ult_worth_it`, then validate `ult_angle_search` at n>=100.
4. Residual cast/move mismatch -> kit-specific `pick.who` targets (S7 pattern work).
