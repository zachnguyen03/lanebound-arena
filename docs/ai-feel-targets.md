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

## Baseline and current (20 Manager games, gap 0)

`Baseline` = first refined measurement on the consolidated branch. `Current` = after focus continuity,
melee Hold threat close, leash-in-range Engage and legal-threat filtering (same seeds; fight trajectories
shift slightly between runs, so per-game values are not perfectly isolated).

Note: from this pass `nearest_enemy_d` / `enemy_in_range` count only **legally threatening** enemies
(alive, non-banished, non-decoy, not on their own pad, not smoke-blocked). The 1.67 idle-in-range below is
under the tightened definition and is not directly comparable to the earlier 2.98.

| Metric / game | Baseline | Current | Target | Status |
|---|---:|---:|---:|---|
| Decisions | 13,934 | 14,121 | — | per-game unit decisions |
| Idle (all idle-like) | 119.2 unit-s | 124.1 | — | includes safe holds / objective holding |
| Idle engaged (`<= 8` tiles, non-safe) | 95.4 unit-s | 92.7 | **<= 70** | open |
| Idle in range (strict, legal threat) | 2.08 unit-s* | **1.06** | **<= 1.0** | nearly met (tightened definition) |
| Idle while fight call active + enemy <= 8 | 50.4 unit-s | 45.9 | **<= 35** | open |
| Focus-null during active fights (all branches) | 134.4 unit-s | 43.5 | — | mostly dead/planner/walk before |
| **Focus-null combat** | **54.1 unit-s** | **15.4** | **<= 25** | **met (-72%)** |
| — called / uncalled | 29.15 / 24.98 | 4.32 / 11.10 | — | called -85%, uncalled -56% |
| R ready in fights (all) | 127.8 unit-s | 118.4 | — | |
| **R ready in combat** | **52.5 unit-s** | **46.3** | **<= 40** | open |
| R opportunities (collapsed ready sequences) | — | **51.25** | — | cast 28.98% (14.85/game), held 36.4/game |
| Opportunity held reasons | — | no_tier 23.45, ult_gate 4.95, ult_worth 4.30, gates 2.05, other Q/W 1.65/game | — | per game |
| R casts | 28.15 | 28.7 | >= 28 | ok |
| AoE R hits/cast | 2.16 | 2.08 | **>= 2.4** | open |
| Casts | 222.9 | 223.1 | — | 100% applied |
| Cast/move target mismatch (enemy targets only) | 16.2%* | **9.89** | **<= 10** | **met (definition refinement)** |

\*`cast/move mismatch` now counts only enemy-targeted casts: ally/self/support casts
(Ves/Ysol/Calder W etc.) intentionally target a different unit and were inflating the old metric.
`r_ready` is now sampled at decision time (before `beginCast` puts R on cooldown); the previous
opportunity numbers under-counted every R cast tick.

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

## Changes landing with this baseline

- **Focus continuity**: the death-triggered L1 no longer clears the team focus while the geometric fight
  is still running (commit still resets to hold as before). Focus-null combat 54.1 -> 15.6 unit-s/game;
  called gaps 29.15 -> 4.03.
- **Melee Hold threat close**: melee under Hold outside a team fight now closes (`Approach`) when the
  target can hit it from its current cell (instead of idling in the foe's range); it still Idles when
  neither side can reach (1v1 melee hold test updated accordingly). Branch id: `melee_hold_close_threat`.
- **Leashed target in range fights**: a leashed unit holding its target in Idle now returns `Engage`
  (`chase_leashed_engage`) when the held target is in attack range; out-of-range leashed holding is
  unchanged (chase-stop acceptance still green).
- **S5 backline candidate-cell hold (`teamfight.position_cells`, on in `TEAMFIGHT_R3`)**: backliners
  choose among 8 ring cells + the current bearing by enemy reach/threat and stability (original bearing
  kept on ties, pillars skipped); idle in range 1.67 -> 1.06 unit-s/game. In the isolated test the
  threatened bearing is abandoned for the safer ring cell.
- **Ult opportunities**: consecutive R-ready combat ticks per unit are collapsed into one opportunity
  (48.2/game, 1.56% cast, 47.45 held); reasons are recorded per held opportunity.
- **Trace**: added `fight_called`, strict `enemy_in_range`, `cast_angle_hits`; `nearest_enemy_d` now
  filters to legally threatening enemies (excludes own-pad, smoke and decoys); `r_ready` sampled before
  `beginCast`; cast/move mismatch counts enemy-targeted casts only.
- **Fastsim calibration**: 3,000-game refit on 2026-12-16 (`FIT`, `LOSER`, ROLE_MEANS updated);
  drift at n=30 gap 0 ~4.7 pp, gap 8 ~6.3 pp.

## Ult angle search experiment (opt-in)

`MatchConfig.teamfight.ult_angle_search = true` (available as `--angle` in the lab; NOT in `TEAMFIGHT_R3`
yet) adds pair-midpoint and triple-centroid circle centres for R, requires the primary target to stay hit,
and rejects centres that would friendlyOk-veto the cast.

| n=120 paired Manager games (gap 0) | OFF | ON |
|---|---:|---:|
| AoE R hits/cast | 2.20 | 2.23 (+1.4%) |
| R casts / 120 games | 3,048 | 3,007 (-1.3%) |
| Blue win % | 53.3 | 45.0 (-8.3 pp) |
| Focus-null combat unit-s/game | 14.2 | 14.5 |
| Cast/move mismatch | 15.9% | 16.0% |

(At n=20 the same arm showed 2.16 -> 2.22 hits/cast, R casts 28.15 -> 24.8, win 35% -> 60%; the n=20 swing
was mostly noise.) Isolated fixture: Sedge R from a clumped setup caught 2 enemies enemy-centred vs 3 with
the shifted centre. Because the n=120 hit gain is small, R casts fell slightly, and the win-rate delta is
not clearly positive, the flag stays opt-in and off in `TEAMFIGHT_R3` until tuned/validated further.

## Next targets (ordered)

1. Idle in range (2.98 -> <=1.0) and idle engaged (97.6 -> <=70): S5 candidate-cell hold positions for
   `melee_hold_idle` (remaining unthreatened holds), `outside_fight_idle`, `chase_leashed`, plus a
   hold-the-cell rule instead of fixed rings.
2. Ult opportunities: 29.5/game held with `no_tier_proposal`, 6.95 `ult_gate`, 5.35 `ult_worth_it`;
   classify per-kit/precondition and convert valid ready windows (keep R casts >= 28/game, AoE hits/cast
   >= 2.4). Re-run angle search after conversion tuning.
3. Residual cast/move mismatch (15.2% -> <=10%): kit-specific `pick.who` targets (S7 pattern work).
4. S3/S2: route attributes through perception/deliberation and add seeded imperfection.
