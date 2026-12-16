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

## S1 — committed behaviour state (next)
- Add `u.ai_behavior = { id, since, target }` in the runtime and update it from the final decision.
- Continuation test first: keep the current behaviour while its target is alive/legal and the new
  decision is not a higher-priority interrupt (death, CC, peel/dive, fresh L1 flip) or better by a
  margin. Move side-effect writes out of `brainDecide` into `tick.ts`.
- Accept at least: intent changes/unit-minute, A→B→A pairs within 1 s, scenario suite green.

## S5 — fight/position evaluator (next after S1)
- Extend `powerRatio` beyond autos + R + sqrt(HP): ready Q/W over the window, CC seconds, effective
  HP including shields/heals; Lanchester form. Validate as a fight-winner predictor (Brier/AUC) before
  retuning commit thresholds.
- Position cells: current slice landed as `position_cells` (backline hold ring candidate scoring);
  next add candidate scoring for retreat/approach and fight positioning.

## S3 — attribute-driven perception/deliberation
- Route Decision into option breadth (candidate targets/casts, re-decide latency), Reflexes into real
  peel reaction (measured arm with `ignore_perception` off), Positioning into scored hold cells,
  Teamwork into assignment obedience; then reduce `attr_scaling` stepwise with fastsim refit.

## Evidence / labs
`apps/lab/ai-feel.ts` (`--n`, `--gap`, `--angle`) and `docs/ai-feel-targets.md`; fastsim drift guard
`apps/manager/test/fastsim-drift.test.mjs` (`FASTSIM_DRIFT_N`).
