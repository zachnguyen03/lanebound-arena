# MOBA Exhibition — Spectator Quality Harness & Checklist

This document defines the objective spectator/watchability quality signals for the
MOBA Exhibition and explains how to run and read `lab/moba-spectator-quality.ts`.
The harness runs deterministic matches through the public `simulateMoba` API only
(`state`, `events`, `frames`, `renderFrames`, `digest`, `aiTrace`), so it tolerates
new sim fields (for example jungle camps/objectives) and remains valid while the
sim, AI, HUD and camera policy evolve.

Current baseline (after the 64×64 scale, fog/wards/inhibitors and objective-cadence work):
`npx tsx lab/moba-spectator-quality.ts --seeds 16` passes **22/22 checks** (median duration
~13.5 min, ~1.0 kills/min, 50% of matches with a ±500 g lead swing, all matches ending by nexus).
Rate-based checks are noisy at the default 8 seeds; use 16 for gating.

## Quick start

```bash
# Default 8 seeds, full frames + render frames, human summary
npx tsx lab/moba-spectator-quality.ts --seeds 8

# Machine-readable JSON only
npx tsx lab/moba-spectator-quality.ts --seeds 8 --json

# Write JSON report to a file and print the human summary
npx tsx lab/moba-spectator-quality.ts --seeds 8 --out /tmp/moba-spectator.json

# CI gate: exit code 1 if any quality check fails
npx tsx lab/moba-spectator-quality.ts --seeds 8 --strict

# Fast iteration without HUD/render frames (camera-position metrics fall back)
npx tsx lab/moba-spectator-quality.ts --seeds 4 --no-frames
```

### CLI flags

| Flag | Default | Meaning |
| --- | --- | --- |
| `--seeds <n>` | `8` | Number of deterministic matches to run. |
| `--seed-base <n>` | `1000000` | Base seed; seed `i` is `seedBase + i * seedStep`. |
| `--seed-step <n>` | `7919` | Deterministic seed stride. |
| `--blue-picks a,b,c,d,e` | `DEFAULT_BLUE_PICKS` | Override blue lineup (exactly 5 ids). |
| `--red-picks a,b,c,d,e` | `DEFAULT_RED_PICKS` | Override red lineup (exactly 5 ids). |
| `--config <path>` | none | JSON object with `MobaConfig` overrides (`calls`, `constants`, `builds`, etc.). |
| `--hard-cap <sec>` | rules default | Override `constants.hardCap` for all seeds. |
| `--no-frames` | frames on | Pass `noFrames: true` to `simulateMoba`; faster, skips frame metrics. |
| `--json` | off | Print only the JSON report (no human text). |
| `--out <path>` | none | Write the JSON report to a file. |
| `--strict` | off | Process exits with code 1 when `passed === false`. |

The harness always enables `ai_trace: true` and measures wall-clock simulation time
around each `simulateMoba` call.

## Report shape

The JSON report contains:

- `config` — seeds, seed base/step, frames flag, lineups.
- `matches[]` — one compact report per seed with `pacing`, `watchability`, `ai`, `sim`.
- `aggregate` — winner/ending counts, digest uniqueness, match-level rates, and
  `min/median/p90/max` summaries for every numeric metric in `aggregate.metrics`.
- `checks[]` — pass/fail threshold checks (`id`, `label`, `actual`, `target`, `pass`).
- `passed` — `true` only when every check passes.

Percentiles use the nearest-rank definition (`p90` index = `ceil(0.9 * n) - 1`);
median averages the two middle values for even counts.

## Metric definitions

### 1. Match pacing

| Field | Definition | Why it matters |
| --- | --- | --- |
| `durationMin` / `durationSec` | Simulated match length (`state.t`). | Broadcast window; avoids both rushed stomps and 30+ min stalemates. |
| `ended`, `endReason` | Whether and how the match ended (`nexus`, `hard_cap`, `hard_cap_draw`). | Every seeded match must resolve; nexus endings are the exciting default. |
| `pacing.kills`, `killsPerMin` | `champion_killed` events and their rate. | Readable kill cadence, not a passive farm fest or an ARAM brawl. |
| `pacing.towerKills` | `structure_destroyed` with `structure_kind === "tower"`. | Map progression / objective cadence. |
| `firstKillT`, `firstTowerT` | Seconds to first champion death and first tower kill. | Early-game hook timing. |
| `firstNexusExposedT` | Seconds to first `nexus_exposed` event. | When the close-out narrative begins. |
| `maxLevel` | Highest champion level at match end. | Ensures the level 8+ power spike / full kit fantasy is reached. |
| `objectiveEvents`, `firstObjectiveT` | Count and first time of events whose type matches objective/jungle patterns (`objective`, `dragon`, `baron`, `herald`, `camp`, `monster`, `buff`, `scuttle`, ...). | Automatically lights up as neutral-objective features land. `0`/`null` until then. |

### 2. Watchability

**Fight events.** The harness extracts champion combat beats from public events:

- `ability_cast` targeting an enemy champion, or any ultimate (`skill === "R"`).
  Q/W casts aimed at minions are ignored (their champion damage is captured by
  `ability_hit` if it lands on a champion).
- `ability_hit` whose target is a champion.
- `basic_attack` whose target is a champion.
- `champion_killed` (any killer, including tower/nexus executions).

Each fight event carries time, participants, position (from event payloads or the
nearest HUD frame) and an interest weight mirroring the action camera:
ultimate cast `2.4`, other cast `1.25`, champion basic attack `0.45`, kill `2.2`.

**Action windows.** Fight events are clustered with single-linkage time/space
clustering (`timeGapSec = 6`, `spaceRadius = 12` world units; map is 48×48).
A cluster qualifies as an **action window** when it involves both teams, at least
2 distinct champions and at least 2 fight events, **or** contains any kill.
Window fields include `startT`, `endT`, `durationSec`, centroid `x/y`, `region`
(`top` / `mid` / `bot` / `river`), `participants`, `participantCount`, `kills`,
`casts`, `hits`, `attacks`, `eventCount`, `multiChampion`, `teamfight`.

| Field | Definition |
| --- | --- |
| `actionWindows` | Number of qualifying fight clusters. |
| `actionWindowDurationSec`, `avgActionWindowSec`, `longestActionWindowSec` | Sum/average/longest first-to-last event span of action windows. |
| `actionWindowsPer10Min` | Window cadence normalized by duration. |
| `fightEventCount` | All extracted champion combat beats (including small poke outside windows). |
| `deadTimeRatio`, `deadTimeSec`, `coverageRatio` | Windows expanded by `5 s` on each side and merged; uncovered time is dead time. Dead spans of `>= 20 s` are counted in `deadStretches` and the longest is `longestDeadStretchSec`. |
| `multiChampionFights` | Action windows with `>= 4` distinct champions (includes 2v2 lane skirmishes and larger collapses). |
| `teamfights` | Action windows with `>= 6` distinct champions (3v3+ / full teamfights). |
| `teamfightConcentration.eventShare` | Share of all fight events occurring in `>= 4`-champion windows. |
| `teamfightConcentration.killShare` | Share of kills occurring in `>= 4`-champion windows. |
| `teamfightConcentration.timeShare` | Share of action-window duration spent in `>= 4`-champion windows. |
| `actionHotspots[]` | Top 5 spatial cells (12×12 world grid, clamped to 4×4) with `cell`, `x/y`, majority `region`, event `count`, `share` of positioned action-window events. |
| `hotspotCount`, `topHotspotShare` | Distinct occupied cells and share of the single hottest cell. |
| `laneActionShare` | Fraction of action-window events by lane proximity (`top`/`mid`/`bot`), `river` (off-lane), `unknown` (no position). |
| `splitLane.simultaneousPairs` | Pairs of spatially separated action windows (`distance >= 12` or different regions) that overlap or start within `4 s` of each other. |
| `splitLane.overlapSec`, `windowsInvolved` | Actual overlap seconds summed over those pairs and count of unique windows participating. |
| `leadSwings.goldLeadSwings` | Number of times the blue/red gold-earned lead flips between `>= +500` and `<= -500` (sampled at every HUD frame from `goldEarned`, or from event reconstruction with `--no-frames`). |
| `leadSwings.killLeadSwings` | Same for the kill lead crossing `±2`. |
| `leadSwings.objectiveSwings` | Sign flips of the destroyed-tower lead (`±1`), plus future structure/objective leads if added. |
| `leadSwings.largestGoldComeback` / `largestKillComeback` | Largest gold/kill deficit the eventual winner faced and overcame. |
| `leadSwings.maxGoldLead`, `maxGoldLeadTeam`, `finalGoldDiff`, `finalKillDiff`, `finalTowerDiff`, `closeMatch` | Peak lead, final margins, and whether final gold margin is within 8% of total gold. |
| `overextension.towerDiveDeaths` | Champion deaths within `towerRange + 0.5` of an enemy tower that was alive at death time (frame lookup). |
| `overextension.enemyHalfDeaths` | Champion deaths closer to the enemy nexus than their own (past the map diagonal). |
| `overextension.structureExecutedDeaths` | Champion deaths with `killer_kind === "structure"` (tower/nexus finish). |
| `cameraInterest` | Compact camera-facing summary: `combatEventCount`, `eventsPerMin`, `eventsPerActionWindow`, `killWindowShare`, `hotspotCells`, `topHotspotShare`, `splitLanePairs`. |

### 3. AI quality signals

Derived from `aiTrace` (with `ai_trace: true`), events and final state. New trace
types and assignment kinds are counted dynamically in `traceTypes`/`jobKindCounts`.

| Field | Definition |
| --- | --- |
| `goalChanges`, `goalChangesPerMin`, `goalChangesPerTeamPerMin`, `goalChangesByTeam` | `trace.type === "goal"` counts and their cadence. High cadence means strategical thrash. |
| `assignmentChanges`, `assignmentChangesPerChampMin` | `trace.type === "assignment"` counts; churn normalized by `10 champs * minutes`. |
| `jobKindCounts` | Distribution of assignment `chosen` base kinds (`farm`, `push`, `defend`, `gank`, `group`, `split`, `close`, `recall`, `retreat`, plus future kinds). |
| `recallStarts`, `recallCompletes`, `recallInterrupted` | Recall lifecycle events. |
| `retreats` | `trace.type === "retreat"` survival-override decisions. |
| `coachCalls`, `coachCallKinds` | `coach_call` events (or trace `call` entries) and their kinds/lanes; remains `0` when no scripted calls are configured. |
| `traceEntries`, `tracePerMin`, `traceTypes`, `uniqueReasons`, `scoredEntriesShare` | Trace richness: volume, type coverage, distinct reasons, and share of entries carrying score vectors. |
| `gankAssignments`, `gankTraceEntries` | Assignment/gank activity when the AI uses `gank` jobs. |
| `jungleObjectiveEvents`, `jungleObjectiveEventTypes` | Counts of events matching neutral-objective/jungle/camp patterns, with per-type breakdown; auto-populates when camps/objectives are added. |

Digest uniqueness is checked at the report level (`aggregate.digestUnique`,
`aggregate.uniqueDigests`) so a seed collision or accidental nondeterminism is
immediately visible.

### 4. Sim performance

| Field | Definition |
| --- | --- |
| `sim.ms` | Wall-clock milliseconds for one `simulateMoba` call (includes frame recording when frames are on). |
| `sim.eventCount` | Total events in the result. |
| `sim.frameCount` | HUD keyframes (0.5 s cadence, `result.frames.length`). |
| `sim.renderFrameCount` | Tick-accurate lazy render frames (`result.renderFrames.length`). |
| `sim.tickCount` | Final tick count. |

## Pass/fail thresholds

Thresholds live in `SPECTATOR_QUALITY_THRESHOLDS` in
`lab/moba-spectator-quality.ts` and are evaluated by `evaluateSpectatorQuality`.
The report is `passed` only if all checks pass. `--strict` turns failures into a
non-zero exit code.

| Check id | Target | Rationale |
| --- | --- | --- |
| `all_matches_ended` | all matches ended | No infinite/partial simulations. |
| `nexus_end_rate` | `>= 75%` | Most games should close via nexus, not clock. |
| `hard_cap_rate` | `<= 25%` | Hard-cap endings should stay exceptional. |
| `median_duration` | median `12–20 min` (sweet spot `15–18`) | Broadcast-length match; enough time for items/levels, not a stalemate. |
| `median_kills_per_min` | median `1–6` kills/min | Readable kill cadence (current baseline ~2/min). |
| `median_first_kill` | median `<= 420 s` | First blood should land in the early game. |
| `median_first_tower` | median `<= 780 s` | Towers should fall before the mid-game drags. |
| `max_level` | every match `maxLevel >= 8` | Power spike and full kit access reached. |
| `action_windows` | median `>= 12` per match | Enough distinct fight beats. |
| `action_window_cadence` | median `>= 4` per 10 min | Fights arrive regularly. |
| `dead_time_ratio` | median `<= 55%` | Uncovered stretches (with 5 s pad) stay bounded. |
| `multi_champion_fights` | median `>= 4` windows (`>= 4` champs) | Skirmishes/2v2+ happen consistently, not only 1v1s. |
| `teamfight_matches` | `>= 25%` of matches have a `>= 6`-champ window | Game produces at least some full teamfights. |
| `split_lane_action` | `>= 40%` of matches have simultaneous separated action | Map creates camera tension / split-lane decisions. |
| `gold_lead_swings` | `>= 40%` of matches flip a `±500g` lead | Game is not purely wire-to-wire; comebacks are possible. |
| `trace_richness` | median `>= 5` trace entries/min | AI decisions explainable in UI/trace tooling. |
| `goal_churn` | median `<= 15` goal changes/team/min | Strategy does not visibly thrash. |
| `assignment_churn` | median `<= 6` assignments/champ/min | Jobs stay readable on HUD/models. |
| `digest_uniqueness` | all digests unique and non-empty | Deterministic seeds produce distinct matches. |
| `sim_performance` | median `<= 5000 ms`, p90 `<= 10000 ms` | Batch harness stays interactive (hardware-dependent guardrail). |
| `frames_collected` | min frame & renderFrame counts `> 0` | Skipped when `--no-frames`; ensures replay/HUD data exists. |
| `hotspot_focus` | median top hotspot share `<= 85%` | Action is not permanently stuck in one static cell. |

### Interpreting results

- **Check failures are signals, not automatically sim bugs.** Example: a median
  duration above 20 min or a hard-cap spike usually means objective/close-out AI
  needs tuning; low `multiChampionFights` means teams skirmish separately; high
  `topHotspotShare` or low `laneActionShare` means the map funnels fights into one
  lane; high goal/assignment churn means AI jobs flip before they read on screen.
- **Compare before/after** on the same seeds and command (`--json` files are stable
  to diff except wall-clock `sim.ms`). Increase `--seeds` for tighter medians.
- **Current baseline is fight-dense:** action windows cover most of the match
  (~2–6% dead time with a 5 s pad), bot-lane 2v2s contribute many `>= 4`-champion
  windows, and `teamfights (>=6)` occur multiple times per match. Thresholds are
  guardrails; use raw medians/p90s to judge headroom.
- **`--no-frames` trade-offs:** pacing, AI and trace metrics stay stable; kill
  positions and gold timeline fall back to event reconstruction, so
  `towerDiveDeaths`, `enemyHalfDeaths` and exact `splitLane`/hotspots can differ
  slightly. Use frames on for official comparisons.

## Broadcast-inspired watchability checklist

Modeled on how LoL/broadcast observers judge a watchable match; use this as a
qualitative review list alongside the numeric report.

### Fights

- [ ] Fights have a readable **start, escalation and resolution** (at least two
      champions trade multiple beats; kills cap windows). Check
      `avgActionWindowSec`, `eventsPerActionWindow`, `killWindowShare`.
- [ ] **Multi-champion skirmishes** happen regularly, with occasional full
      teamfights. Check `multiChampionFights`, `teamfights`,
      `teamfightConcentration.killShare`.
- [ ] **Teamfights are decisive**: kills and objective follow-ups concentrate in
      `>= 4`-champion windows, not random solo picks.
- [ ] **Ultimates and kills** are highlight beats: `combatEventCount`,
      `eventsPerMin`, `killWindowShare`; avoid long spam-only stretches with no
      kill windows.
- [ ] **Overextension/dive stories** exist but are punishable:
      `towerDiveDeaths`, `enemyHalfDeaths`, `structureExecutedDeaths` are non-zero
      without becoming constant suicide.
- [ ] **Lead swings** give the viewer a reason to keep watching:
      `goldLeadSwings`, `killLeadSwings`, `objectiveSwings`,
      `largestGoldComeback`, `closeMatch`.
- [ ] **Split-lane tension**: simultaneous action creates trade-off choices and
      observer interest: `splitLane.simultaneousPairs`, `windowsInvolved`.

### Camera (including future `cameraPolicy`)

The exhibition's 16:9 action camera currently scores combat points around a
frame: ultimate cast `2.4`, other cast `1.25`, champion basic attack `0.45`, kill
`2.2`, clustered within ~9–10 world units and a ~1.5 s look-back window, with
smoothed follow (`0.11`) and fallback to the largest champion cluster. The harness
exposes the same building blocks so a policy can be validated objectively:

- **Interest events**: `watchability.cameraInterest.combatEventCount`,
  `eventsPerMin`, `eventsPerActionWindow`, `killWindowShare`. A good policy should
  park the frame inside high-weight windows (especially kill windows) rather than
  dead lanes.
- **Clusters / windows**: export `extractFightEvents(result)` and
  `computeActionWindows(...)` from the harness in lab tooling. Every window has a
  centroid, `region`, duration, participant list and weighted events. Future
  camera validation can measure **window coverage** (share of action windows where
  camera center stays within the 16:9 frustum / cluster radius), **kill
  visibility** (kills inside the frame at the kill tick), and **cut churn**
  (camera switches per minute, max pan speed).
- **Hotspots**: `actionHotspots`, `hotspotCount`, `topHotspotShare`,
  `laneActionShare`. Action should rotate across top/mid/bot/river; the camera
  should transition smoothly between hotspots rather than snapping.
- **Split-lane conflicts**: `splitLane.simultaneousPairs`,
  `splitLane.windowsInvolved`, `overlapSec` deliberately create a camera dilemma.
  A policy can be scored on which side it chooses (kill threat, ultimate, tower
  pressure) and how quickly it recovers after a missed window; keep the count in
  the report so camera-aware objectives/AI do not overload simultaneous action.
- **Dead-time fallback**: during `deadTimeRatio` stretches the camera should frame
  the largest champion cluster / next wave or objective setup, not idle at a
  random point. `hotspot_focus` caps how static the action becomes.

### Pacing

- [ ] **Duration** lands in the 12–20 min window (`median_duration`).
- [ ] **Endings**: all matches end; `nexus_end_rate >= 75%`, `hard_cap_rate <= 25%`.
- [ ] **Early hooks**: `firstKillT <= 7:00`, `firstTowerT <= 13:00` at the median.
- [ ] **Progression**: towers fall (`towerKills`), levels reach 8+ (`maxLevel`),
      and future objective events appear (`objectiveEvents`, `firstObjectiveT`).
- [ ] **Dead time** stays below 55% median with 5 s padding; long empty stretches
      are short (`longestDeadStretchSec`, `deadStretches`).
- [ ] **Kill pace** stays in the 1–6 kills/min band.

### AI (readable, intentional, and explainable)

- [ ] **Team goals** change at a human-readable cadence: `goalChangesPerTeamPerMin
      <= 15`, with reasons in the trace (`uniqueReasons`); agenda items (push,
      defend, group, close, reset) should correspond to visible map events.
- [ ] **Jobs/assignments** do not thrash: `assignmentChangesPerChampMin <= 6`,
      and `jobKindCounts` covers farming, pushing, defending, grouping, ganks,
      recalls and closes rather than one degenerate job.
- [ ] **Survival decisions**: `recalls`, `recallInterrupted`, `retreats` reflect
      sensible resets after fights rather than constant fountain trips.
- [ ] **Coach calls** are observable and responsive when configured
      (`coachCalls`, `coachCallKinds`); without calls the pipeline still emits
      call-like trace types when added.
- [ ] **Trace richness** is sufficient for replay/coach UI: `tracePerMin >= 5`,
      `traceTypes` populated, `scoredEntriesShare` high for assignment choices.
- [ ] **Future jungle/objective AI**: `gankAssignments` and
      `jungleObjectiveEvents`/`jungleObjectiveEventTypes` populate automatically
      once those features emit events/traces; watch that new jobs do not explode
      churn or drop `multiChampionFights`.
- [ ] **Determinism**: `digestUnique` is true and unique count equals match count.

## Integration notes

- **AI agents**: Keep emitting `aiTrace` entries with `type`, `team`, `actor`,
  `chosen`, `reason` and optional `scores`; new trace types and job kinds are
  counted automatically (`traceTypes`, `jobKindCounts`). For jungle/objective
  features, emit events with recognizable names (e.g. `dragon_killed`,
  `camp_cleared`, `baron_claim`) so `objectiveEvents`/`jungleObjectiveEvents`
  populate; gank jobs should use `chosen: "gank:..."` to show up in
  `gankAssignments`. Run the harness at 8+ seeds before/after AI changes and
  watch `goal_churn`, `assignment_churn`, `multiChampionFights`, `deadTimeRatio`.
- **HUD agents**: `sim.frameCount` and `sim.renderFrameCount` confirm replay data
  size/presence; `--no-frames` verifies the lean path still works. Use
  `watchability.actionWindows`, `cameraInterest` and `deadTimeRatio` to decide
  when the HUD needs a fight banner/kill feed vs idle state. `firstKillT`,
  `firstTowerT`, `firstNexusExposedT` give milestone trigger baselines.
- **Camera agents**: Import `extractFightEvents`, `computeActionWindows`,
  `computeSplitLaneStats`, `computeLeadTimeline` and
  `ACTION_WINDOW_DEFAULTS` from `lab/moba-spectator-quality.ts` for offline camera
  policy validation. The event weights (`R 2.4`, `Q/W 1.25`, `basic 0.45`,
  `kill 2.2`) match the current action-camera scoring; if cameraPolicy changes
  weights, update both `extractFightEvents` and `MobaCanvas` together or compare
  cameras against the harness's interest windows as ground truth. Watch
  `splitLanePairs` for camera conflict pressure and `topHotspotShare` for
  map funneling.
- **Sim changes**: The harness reads only public result fields and treats unknown
  fields/types tolerantly. If new events appear that should count as combat
  (beyond `ability_cast`/`ability_hit`/`basic_attack`/`champion_killed`), extend
  `extractFightEvents`; unrelated new event types are already counted in
  `eventCount` and matched against the objective regex. `--seeds` keeps batch
  runtime roughly linear (full frames ≈ 1.5–2 s/match on this machine).

## Tests

`tests/moba-spectator-quality.test.ts` covers the pure helpers
(`summarizeNumbers`, `computeActionWindows`, `computeDeadTime`,
`computeSplitLaneStats`, `computeLeadSwings`) without running full simulations, so
it stays fast:

```bash
npx vitest run tests/moba-spectator-quality.test.ts
```
