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
- n=100 paired A/B (`apps/lab/opt-in-ab.ts --flag ai_imperfection --n 100 --gap 0`): off blue 46.0%,
  duration 134.2 s, deaths 31.8, ult casts 24.68, opportunity cast 29.49%, held 37.03, mismatch 9.05%;
  on blue 51.0%, duration 134.4 s, deaths 32.3, ult casts 25.73, opportunity cast 28.19%, held 40.14,
  mismatch 9.40%. No clear win; stays opt-in/off.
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

## S5 — fight/position evaluator (first slice landed, opt-in)
`MatchConfig.teamfight.fight_eval_v2 = true` (default off):
- `powerRatioV2` adds ready Q/W/R burst damage (not just autos + R), CC-seconds factor, effective HP
  including shield pool + 50% of ready heal/shield amounts, and combines sides with a Lanchester
  square-law ratio. Old `powerRatio` remains default until validated as a fight-winner predictor
  (Brier/AUC) and thresholds are retuned. Tests in `tests/ai-s1-s2-structural.test.ts` (determinism,
  mirrored symmetry).
- Feel lab arm: `npx tsx apps/lab/ai-feel.ts --fight-v2`.
- Position cells: landed as `position_cells` (backline hold ring candidate scoring).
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
- Position cells: backline hold ring landed (`position_cells`); `melee_hold_close_threat` uses S5
  approach cells; retreat waypoints now score a small fan of cells toward the pad by enemy reach
  (lateral 0 / ±0.9 / ±1.6 + direct pad) under `position_cells`.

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
  `attr-ablation.ts --n 12 --gaps 0,4,8,16` (blue win %, n=12 each cell, noisy):
  | gap | default_0.5 | full_1.0 | off | default_0.5+attr_decisions |
  |---:|---:|---:|---:|---:|
  | 0 | 66.7 | 50.0 | 41.7 | 41.7 |
  | 4 | 41.7 | 50.0 | 50.0 | 58.3 |
  | 8 | 41.7 | 50.0 | 33.3 | 41.7 |
  | 16 | 91.7 | 100.0 | 58.3 | 41.7 |
  The shrink arm keeps a clear high-gap edge (91.7% vs 58.3% off at gap 16) and fastsim is refit;
  larger n is needed to smooth the mid-gap noise before treating the 0.5 default as final.

## Ult conversion fallback (opt-in)
`MatchConfig.teamfight.ult_fallback = true` (default off):
- When kit policy tiers decline a ready R, tries a generic R at a legal target using ability shape
  (circle -> bestCircle with ally friendly-fire cap, line -> bestLine, cone -> bestCone, else target),
  respecting `holdRBlocks`. Trace records it as a normal proposal; test in
  `tests/ai-s1-s2-structural.test.ts`.
- n=100 validation (`apps/lab/opt-in-ab.ts --flag ult_fallback --n 100 --gap 0`, with attr_scaling 0.5
  default): off R casts 24.03/game, opportunity cast 26.16%, held 41.19/game, mismatch 9.26%,
  duration 132.8 s, deaths 31.7, blue win 46.0%; on R casts **34.18**, opportunity cast **43.5%**,
  held **21.68**, mismatch **8.56%**, duration 131.8 s, deaths 31.5, blue win 44.0%. Conversion
  effectively doubles cast share without changing game length/deaths; win delta is within noise.
- S2 n=100 validation is documented above (off 46.0% vs on 51.0% win; no clear win).
  Both flags remain opt-in/off in `R3` until a larger n and an owner call.

## Evidence / labs
`apps/lab/ai-feel.ts` (`--n`, `--gap`, `--angle`) and `docs/ai-feel-targets.md`; fastsim drift guard
`apps/manager/test/fastsim-drift.test.mjs` (`FASTSIM_DRIFT_N`).
