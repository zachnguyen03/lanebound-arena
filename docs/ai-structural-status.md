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
  AoE R hits/cast 2.27, attention-free opportunity cast 30.4%, cast/move mismatch 8.96%,
  behavior_held 0.41% of decisions. Still not clearly better overall -> stays opt-in/off in `R3`.
- Tests: `tests/ai-s1-s2-structural.test.ts`.
- Next: measure intent changes/unit-minute and A→B→A pairs at n≥100; add explicit value-margin target
  switches and cross-family continuation before considering default rollout.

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
  `teamfight.fight_eval_v2_weights`):
  - `v2_default` (square, cc .12, sustain .5): Brier .245, AUC .672, logloss .719 (v1 in same run:
    .228 / .675 / .647)
  - `v2_linear` (squareMix 0): .228 / .672 / .649 — calibration recovers, no AUC gain
  - `v2_skill50`: .239 / **.684** / .701 — only variant that beats v1 AUC, but worse Brier/logloss
  - `v2_no_cc` .242/.678/.708; `v2_no_sustain` .246/.672/.720; `v2_cc05` .243/.675/.712;
    `v2_mix50` .234/.672/.667; `v2_mix50_nosustain_skill50` .230/.683/.657
  - Conclusion: square-law overconfidence hurts calibration; no weight config beats v1 on Brier and
    AUC together. `fight_eval_v2` stays opt-in/off; next collect 1,000+ fights with a cleaner winner
    label and tune a linear/combined feature model (threshold retune only after that).
  - Defaults left at skill 1, cc 0.12, ccCap 0.6, sustain 0.5, squareMix 1; override per-lab-experiment.

## S3 — attribute-driven perception/deliberation (first slice landed, opt-in)
`MatchConfig.teamfight.attr_decisions = true` (default off):
- Peel no longer bypasses attribute perception/reaction for tank/enchanter/bodyguard under
  `peel_priority: full` or `ignore_perception`; `detectDives` gains `respect_perception` and `tickAi`
  wires the flag. Test in `tests/ai-s1-s2-structural.test.ts` (perceived true fast vs false gated).
- Next: Decision into option breadth (candidate targets/casts, re-decide latency / `decisionLagS`),
  Positioning into scored hold cells, Teamwork into assignment obedience; then reduce `attr_scaling`
  stepwise with fastsim refit.

## Evidence / labs
`apps/lab/ai-feel.ts` (`--n`, `--gap`, `--angle`) and `docs/ai-feel-targets.md`; fastsim drift guard
`apps/manager/test/fastsim-drift.test.mjs` (`FASTSIM_DRIFT_N`).
