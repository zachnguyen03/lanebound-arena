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
- n=200 paired A/B (`apps/lab/opt-in-ab.ts --flag ai_imperfection --n 200 --gap 0`, attr_scaling 0.5
  default): off blue **47.5%**, duration 132.4 s, deaths 31.8, ult casts 24.52, opportunity cast
  27.51%, held 39.81, mismatch 9.12%; on blue **43.5%**, duration 133.5 s, deaths 31.9, ult casts
  25.48, opportunity cast 28.0%, held 39.79, mismatch 9.05%. At n=200 the flag does not improve win
  rate or feel KPIs -> **decision: default rollout rejected, remains opt-in/off**.
- `decisionLagS` is now wired into S3 `behaviorHoldS` (re-decide latency under `attr_decisions`).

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
- Explicit value margin: with `behavior_commitment`, `targetSwitchGate` is at least 1.5 (a different
  target must beat the current one by 50% unless focus overrides), on top of the 1.4 default.
- Cross-family continuation (`behaviorPriority` / `shouldHoldStance`): within the commit window,
  same target + commit + tactic, a lower-priority re-decide waits (Engage > Approach/Chase > Kite),
  while a higher-priority intent replaces immediately (Kite -> Engage replaces; Engage -> Kite
  waits). Tested in `tests/ai-s1-s2-structural.test.ts`.

## S5 — fight/position evaluator (v2 RETIRED; position cells landed)
- **Fight evaluator v2 retired.** Tested on the clean-label set (first blue call to last blue call + 0.6 s):
  - n=150 games / 1,460 fights: v1 Brier **0.2137**, AUC **0.7216**, logloss **0.6161**;
    tuned v2 (linear, R full, Q/W .5, cc .05, sustain .5) Brier **0.2173**, AUC **0.7116**,
    logloss **0.6244**.
  - Earlier 1,393-fight run: v1 .2271/.6775/.6463 vs tuned v2 .2291/.6724/.6509.
  - Grid (n=25): square-law overconfident; linear variants and Q/W/R weights (qw 0–.75, r 1) never beat
    v1 on Brier + AUC together. `fight_eval_v2`, its weights, and the v2 labs were removed from the
    codebase; v1 `powerRatio` is canonical.
- **Position cells:**
  - backline hold ring candidate scoring (`position_cells`)
  - `melee_hold_close_threat` approach cells (cell around target out of other enemies' reach)
  - retreat cells: `retreatWaypoint` scores direct/step/±0.9/±1.6 lateral cells toward the pad by enemy
    reach (used by disengage/low-HP retreat).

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
  scaling is off.
- Additional S3 hooks (all under `attr_decisions`): Decision option breadth
  (`targetBreadth(decision)` 2–5 nearest candidate targets; focus/current always kept), re-decide
  latency via `behaviorHoldS` using the previously dead `decisionLagS` (low Decision holds a committed
  stance longer: 0.2–0.8 s; high Decision re-decides sooner), and Teamwork already scales focus
  follow via `callFollowSlack`. Unit tested.
- `attr_scaling` shrink sweep with `attr_decisions` on (`--sweep`, n=20, gap 30):
  | scale | blue win % | duration | deaths |
  |---|---:|---:|---:|
  | 1.00 | 100.0 | 112.9 s | 26.7 |
  | 0.75 | 100.0 | 118.5 s | 27.7 |
  | 0.50 | 90.0 | 121.0 s | 28.8 |
  | 0.25 | 70.0 | 130.9 s | 30.7 |
  | 0.00 | 65.0 | 136.0 s | 32.4 |
  Direction: scale ~0.5 still preserves a strong gap while halving damage scaling; scale 0 with only
  behaviour hooks leaves ~15 pp of the gap.
- **Applied scale 0.5 arm**: `apps/manager/js/engine.ts` now defaults (`opts.attr_scaling ?? ATTR_SCALING_HALF`)
  to half coefficients (`aim .045, execution .11, decision .09, teamwork .055, positioning .09,
  reflexes .045, teamwork_in .055`). Fastsim refit on 2026-12-16 (3,000 games, half scaling):
  `FIT.c -0.1110, k 0.0752, kp 2.1824`; full-vs-fast gap rows: 0 47.8/46.0, 4 53.7/58.1,
  8 61.8/69.4, 16 75.0/83.7; drift guard at n=30: gap 0 4.0 pp, gap 8 15.3 pp (within 20 pp).
  **Validation at n=30 per cell** (`attr-ablation.ts --n 30 --gaps 0,4,8,16 --brief`, blue win %):
  | gap | default_0.5 | full_1.0 | off |
  |---:|---:|---:|---:|
  | 0 | 53.3 | 46.7 | 46.7 |
  | 4 | 46.7 | 43.3 | 53.3 |
  | 8 | 56.7 | 60.0 | 46.7 |
  | 16 | 76.7 | 90.0 | 53.3 |
  The 0.5 shrink arm keeps a clear high-gap edge (76.7% vs 53.3% off at gap 16; 90% at full scaling),
  while mid-gap cells are still noisy at n=30. Applied default 0.5 + refit stands as the current
  experimental Manager branch state; higher-N gap validation is the remaining balance check.
  **Higher-N fastsim drift (`FASTSIM_DRIFT_N=100`):** gap 0 full 46.0% vs fast 48.5% (2.5 pp),
  gap 8 full 63.0% vs fast 64.8% (1.8 pp) — guard passes.

## Ult conversion fallback (opt-in)
`MatchConfig.teamfight.ult_fallback = true` (default off):
- When kit policy tiers decline a ready R, tries a generic R at a legal target using ability shape
  (circle -> bestCircle with ally friendly-fire cap, line -> bestLine, cone -> bestCone, else target),
  respecting `holdRBlocks`. Trace records it as a normal proposal; test in
  `tests/ai-s1-s2-structural.test.ts`.
- n=200 validation (`apps/lab/opt-in-ab.ts --flag ult_fallback --n 200 --gap 0`, attr_scaling 0.5
  default): off blue **47.5%**, R casts **24.52/game**, opportunity cast **27.51%**, held **39.81/game**,
  mismatch 9.12%, duration 132.4 s, deaths 31.8; on blue **44.0%**, R casts **32.78**, opportunity cast
  **43.72%**, held **21.06**, mismatch **8.69%**, duration 131.0 s, deaths 31.4. Conversion halves held
  opportunities and raises R casts ~34%, but win rate is slightly negative/no gain at n=200 ->
  **decision: default rollout rejected for now; stays opt-in/off**. Larger balance validation or targeted
  per-kit conversion would be needed before defaulting.

## Evidence / labs
`apps/lab/ai-feel.ts` (`--n`, `--gap`, `--angle`) and `docs/ai-feel-targets.md`; fastsim drift guard
`apps/manager/test/fastsim-drift.test.mjs` (`FASTSIM_DRIFT_N`).
