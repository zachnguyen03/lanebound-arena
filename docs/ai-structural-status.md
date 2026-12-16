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

## S1 — committed behaviour state (first slice landed, opt-in)
`MatchConfig.teamfight.behavior_commitment = true` (default off):
- `u.ai_behavior = { branch, intent, target_id, commit, tactic, since, waypoint }` is stored from
  the final decision in `tick.ts`.
- Same-family stance continuation: within a 0.4 s window, same target + same L1 commit/tactic,
  `backline_kite_close` ↔ `backline_kite_far` (kite) and
  `hold_melee_approach` ↔ `engage_approach` / `melee_hold_close_threat` (approach) keep the previous
  intent/waypoint. Any interrupt branch (peel, retreat, dodge, locked, cast-gated paths), target change,
  commit flip or tactic flip replaces the behaviour immediately.
- Trace `behavior_held` flags held decisions; feel lab `--behavior` runs the arm; `behavior_held_pct` is
  reported. 20-game arm: idle_in_range 1.06 -> 0.65, AoE R hits/cast 2.08 -> 2.22, casts 28.7 -> 27.3,
  idle engaged 92.7 -> 97.0, behavior_held 0.25% of decisions. Not enabled in `TEAMFIGHT_R3` yet.
- Tests: `tests/ai-s1-s2-structural.test.ts`.
- Next: extend `ai_behavior` to full continuation across higher-priority interrupts with a value
  margin, move remaining `brainDecide` side-effect writes into `tick.ts`, and measure intent
  changes/unit-minute + A→B→A pairs within 1 s at larger n.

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
- Next: log A_true v1/v2 at fight start with actual fight winner over 1,000+ fights, compare Brier/AUC,
  then tune thresholds as lab arms (the old 0.45/0.33-style cuts don't transfer to square-law values).

## S3 — attribute-driven perception/deliberation
- Route Decision into option breadth (candidate targets/casts, re-decide latency), Reflexes into real
  peel reaction (measured arm with `ignore_perception` off), Positioning into scored hold cells,
  Teamwork into assignment obedience; then reduce `attr_scaling` stepwise with fastsim refit.

## Evidence / labs
`apps/lab/ai-feel.ts` (`--n`, `--gap`, `--angle`) and `docs/ai-feel-targets.md`; fastsim drift guard
`apps/manager/test/fastsim-drift.test.mjs` (`FASTSIM_DRIFT_N`).
