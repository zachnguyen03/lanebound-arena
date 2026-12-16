# AI structural branch status (S1 / S5 / S3 / S2)

Branch: `feat/ai-s1-s5-s3-s2` (off `feat/ai-feel-targets`).

## S2 — seeded imperfection (first slice landed, opt-in)
`MatchConfig.teamfight.ai_imperfection = true` (default off):
- `pickUnitTarget` scores the local target pool as before, then keeps candidates within a
  Decision-gated fraction of the best score (`keepFrac = clamp(0.86 + 0.003*(Decision-50), 0.60, 0.98)`).
  Choices below the threshold are dropped (no obviously wrong picks); within the near-best set it
  picks weighted-random by score using the dedicated seeded AI RNG stream (`rng.next("ai", unitKey)`).
- `tickAi` passes the AI stream to `brainDecide`; combat/skillshot streams are untouched, digest is
  deterministic per seed. Flag off preserves all existing digests.
- Tests: `tests/ai-s1-s2-structural.test.ts` (determinism, AI stream only, near-best choice varies with RNG).
- Next: tune the threshold/temperature curve against feel KPIs and a lab A/B; consider wiring
  `decisionLagS` as a re-decide latency.

## S1 — committed behaviour state (incremental, opt-in)
`MatchConfig.teamfight.behavior_commitment = true` (default off):
- `u.ai_behavior = { branch, intent, target_id, commit, tactic, since, waypoint }` stored from the
  final decision in `tick.ts`.
- Same-intent stance continuation: within a 0.4 s window, same target + same L1 commit/tactic, any two
  holdable stance branches with the same intent (Kite / Approach / Engage variants) keep the previous
  intent/waypoint. Interrupt branches (peel, retreat, dodge, locked, etc.), target changes, commit/tactic
  flips replace immediately.
- Death-triggered L1 commit flips now require a 0.05 value margin beyond threshold or the full hyst
  interval (instead of bypassing hysteresis outright).
- `brainDecide` is side-effect free for planner/trickle/latch state: returns `planner_at`,
  `no_trickle_until`, `low_hp_retreat_since`; `tick.ts` applies them. `lowHpRetreatDecision` is the pure
  latch function (old `lowHpRetreat` kept as a test/caller wrapper).
- 20-game arm (`--behavior`): idle_in_range 1.11 (default 1.06), idle_engaged 103.7 (92.7), casts 28.3,
  AoE R hits/cast 2.27, opportunity cast 30.4%, cast/move mismatch 8.96%,
  behavior_held 0.41% of decisions. Still not clearly better overall -> stays opt-in/off in `R3`.
- Stability lab (`apps/lab/ai-intent-stability.ts`, n=100 Manager matches): intent changes/unit-minute
  84.55 -> 84.37 (-0.18), A→B→A flip pairs within 1 s/match 602.7 -> 577.9 (-4.1%). Modest win;
  keep opt-in until stronger/default validation.
- Tests: `tests/ai-s1-s2-structural.test.ts`.
- Next: explicit value-margin target switches and cross-family continuation before default rollout.

## S5 — fight/position evaluator (first slice landed, opt-in)
`MatchConfig.teamfight.fight_eval_v2 = true` (default off):
- `powerRatioV2` adds ready Q/W/R burst damage (not just autos + R), CC-seconds factor, effective HP
  including shield pool + 50% of ready heal/shield amounts, and combines sides with a Lanchester
  square-law ratio. Old `powerRatio` remains default until validated as a fight-winner predictor
  (Brier/AUC) and thresholds are retuned. Tests in `tests/ai-s1-s2-structural.test.ts` (determinism,
  mirrored symmetry).
- Feel lab arm: `npx tsx apps/lab/ai-feel.ts --fight-v2`.
- Position cells: landed as `position_cells` (backline hold ring candidate scoring); next add
  candidate scoring for retreat/approach and fight positioning.
- Validation (new `apps/lab/fight-eval-lab.ts`, n=60 Manager games, 604 fights, gap 0; first blue call
  vs deaths window as ground truth):
  - v1: Brier **0.227**, AUC **0.680**, logloss **0.666**
  - v2: Brier **0.250**, AUC **0.662**, logloss **0.749**
- Tuning grid (`apps/lab/fight-eval-tune.ts`, n=25 games, 255 fights; weights via
  `teamfight.fight_eval_v2_weights`; v1 reference .228 / .675 / .647):
  - square-law default: .245 / .672 / .719 (overconfident)
  - linear (`squareMix: 0`): .228 / .672 / .649
  - linear + skill .5: .226 / .684 / .643
  - linear + skill .5 + cc .05: **.225 / .685 / .642** (best in grid)
  - linear + skill .5, cc 0: .225 / .685 / .641
  - linear + skill .75: .227 / .678 / .645; linear + skill 1.2: .229 / .669 / .651
  - linear + skill .5 + sustain .25: .226 / .683 / .643
- **Validation at n=150 games / 1,393 fights (cleaner label: first blue call to last blue call + 0.6 s):**
  - v1: Brier **0.2271**, AUC **0.6775**, logloss **0.6463**
  - tuned v2 (defaults now linear, skill .5, cc .05, sustain .5, ccCap .6): Brier **0.2291**,
    AUC **0.6724**, logloss **0.6509**
  - The small n=25 grid win did not replicate at n=150. Linear is still much better calibrated than
    square-law; v2 has not beat v1 robustly yet. Tuned defaults are kept for future experiments, but
    `fight_eval_v2` stays opt-in/off.
- Lab: `apps/lab/fight-eval-lab.ts` (v1/v2 Brier/AUC/logloss), `apps/lab/fight-eval-tune.ts` (grid).

## S3 — attribute-driven perception/deliberation (incremental, opt-in)
`MatchConfig.teamfight.attr_decisions = true` (default off):
- Peel no longer bypasses attribute perception/reaction for tank/enchanter/bodyguard under
  `peel_priority: full` or `ignore_perception`; `detectDives` gains `respect_perception` and `tickAi`
  wires the flag. Test in `tests/ai-s1-s2-structural.test.ts` (perceived true fast vs false gated).
- Decision scales the target-switch margin via `targetSwitchGate`: default 1.4; with flag
  `clamp(1.25 + 0.006*(Decision-50), 1.15, 1.65)` (low Decision switches on smaller advantages,
  high Decision is more deliberate). Unit-tested.
- Attribute ablation (`apps/lab/attr-ablation.ts`, n=20, all six attrs 75 vs 45, gap 30):
  | arm | blue win % | duration | deaths |
  |---|---:|---:|---:|
  | scaling on | 100.0 | 117.2 s | 28.0 |
  | scaling off | 55.0 | 138.2 s | 32.7 |
  | scaling on + attr_decisions | 100.0 | 116.5 s | 27.4 |
  | scaling off + attr_decisions | 60.0 | 133.7 s | 31.0 |
  This confirms most of the rating gap currently comes from `attr_scaling` damage/stat terms:
  behaviour hooks alone carry ~5–10 pp of a ~50 pp gap at this n; `attr_decisions` adds ~5 pp when
  scaling is off. Next: add Decision option-breadth/re-decide latency + Teamwork obedience, then shrink
  `attr_scaling` stepwise with fastsim refit and re-run this ablation.

## Evidence / labs
`apps/lab/ai-feel.ts` (`--n`, `--gap`, `--angle`) and `docs/ai-feel-targets.md`; fastsim drift guard
`apps/manager/test/fastsim-drift.test.mjs` (`FASTSIM_DRIFT_N`).
