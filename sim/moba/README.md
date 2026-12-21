# MOBA Exhibition

Standalone, deterministic three-lane 5v5 MOBA ruleset and exhibition UI. This branch does **not** change the
arena simulation, career engine, fastsim, cards, doctrines, or saves. Existing champion definitions and authored
`AbilityDef` kits are reused; the arena layout/objectives are not.

![MOBA Exhibition — three-lane match view](../../apps/moba-exhibition/screenshots/exhibition.png)

The map view has two camera modes at the locked on-screen 32px reference scale: full map and a deterministic 16:9 action camera (adaptive 2.0–3.1× framing over the 64×64 world, ~2.4× baseline). AI decisions, coach calls, jungle timers, objective buffs, fog perspective and the directed camera focus are inspectable in the standalone exhibition app:

![MOBA Exhibition — 16:9 action camera](../../apps/moba-exhibition/screenshots/camera-16x9.png)

![MOBA Exhibition — jungle camps and river objectives](../../apps/moba-exhibition/screenshots/jungle-objectives.png)

![MOBA Exhibition — AI decisions tab](../../apps/moba-exhibition/screenshots/ai-decisions.png)

The **Nav** toggle overlays the shared navigation map on the concept terrain: 128×128 walkable cells/obstacles, lane corridors, river centerline and structure footprints.

![MOBA Exhibition — navigation debug overlay](../../apps/moba-exhibition/screenshots/nav-debug.png)

## Run it

```bash
npm run moba:dev          # http://127.0.0.1:5176
npm run moba:build        # production bundle
npx vitest run tests/moba-exhibition.test.ts
npx tsx lab/moba-balance.ts --seeds 24
```

The app is `apps/moba-exhibition/`. It is standalone: fixed exhibition lineups, seed input, replay playback,
roster/economy HUD, match feed, AI decision trace, and live coach calls.

## Map art and camera integration

- The generated Sanctum Citadel concept map is integrated as a static terrain layer at
  `apps/moba-exhibition/src/assets/sanctum-citadel-map.jpg` (derived from
  `apps/moba-exhibition/mockups/prototype/sanctum-citadel-final.jpg`, the bare-terrain preview without the baked
  demo units/health bars). It is calibrated so the painted blue/red bases align with the simulation's world bases.
- **Scale:** the playable world is 64×64 (×4/3 of the original 48×48 layout; `WORLD_SCALE` in `sim/moba/map.ts`), so a
  champion is ~2.3% of map width instead of 3.1%. The map renders on a 1536px logical full-map canvas (15 logical px
  per world unit). Unit/VFX art is drawn at 0.75× design scale so the on-screen 32px reference is preserved at the
  2.4× action camera while the full-map token correctly shrinks to ~2.5% of map width.
- **Camera modes:** `Full map` and `16:9 · Auto`. The full-map canvas caps at a 1024×1024 CSS presentation
  (scaled to the available stage height); the 16:9 camera caps at 1175×660 CSS. Champion models stay on the locked
  ~1.6-world-unit footprint relative to towers, terrain and minions. The 16:9 camera is run by
  the pure deterministic director in `apps/moba-exhibition/src/cameraPolicy.ts`: it scores fights, kills, casts,
  tower/nexus/objective pressure and split pushes; frames all participants of the chosen scene with a weighted
  bounding box and adaptive zoom (2.0–3.1×); applies look-ahead, velocity-limited pan/zoom, minimum dwell,
  switch hysteresis, a cut cooldown and hard cuts on fresh multikill/objective/nexus moments; and snaps on
  teleports/large jumps while clamping to map bounds. `cameraRig.ts` converts 10 Hz policy states to design
  pixels, interpolates smooth pans at display refresh, holds the previous framing across cuts (no smear), and
  produces HUD cues + the minimap viewport rectangle. Camera focus is computed from replay frames/events, so
  pausing and scrubbing are deterministic. Research and rule-to-code mapping live in
  `apps/moba-exhibition/docs/camera-action-focus.md`.
- **Broadcast HUD:** the app uses an arena/LCK-style organisation rather than a sidebar-heavy layout — a top
  scoreboard cluster (kills, gold, towers, nexus bars, clock/phase), a gold-lead/next-objective strip with river
  respawn countdowns, left and right team rails with five compact champion cards plus active objective-buff and
  camp-buff chips, a dominant central stage (camera focus chip, coach-call chips, kill/objective spotlight banner,
  event ticker, legend), a 16:9-only tactical minimap with structures/camps/objectives/champions/recall rings and
  the live camera viewport, a bottom transport + coach-call dock, and a slide-in Feed/AI analysis drawer. The main
  simulation area occupies the majority of the viewport.
- **Smooth playback:** the playback clock uses a `requestAnimationFrame` real-time delta (no fixed 20 Hz timer) and
  the canvas redraws synchronously on each commit. Rendering now consumes a **tick-accurate replay** (compact 10 Hz
  tracks materialised lazily as frames) instead of the 0.5 s HUD keyframes, so the canvas interpolates adjacent
  simulation ticks with a sub-tick alpha exactly like Watch does for Arena. 1× playback updates at display refresh
  rate while model poses, VFX and the action camera animate continuously; HUD metadata stays on 0.5 s keyframes.
  The playback clock lives in a `timeRef` and updates React HUD state only at ~10 Hz; Canvas reads the exact display
  clock through `getTime()` in its own rAF loop, so HUD renders never gate canvas smoothness.
- **Art pass boundary:** the concept map still has painted structures. Dynamic towers, nexuses, minions, champions,
  health bars, recall rings and cast effects remain simulation-driven on top. Clean bare terrain, destructible
  turret/nexus sprite sheets and an occlusion mask are the next art pass; those assets are not required for the
  current prototype.

## Champion models, animations and VFX kits

The map presentation layer is `apps/moba-exhibition/src/champ-visuals.ts`:

- **Models:** all 30 champions use their authored `mini-25d-poses.png` painted pose strips (4 cells: idle / windup /
  strike / cast) instead of circular portrait tokens. Models are foot-anchored, depth-sorted, mirrored by facing
  direction, grounded by team-coloured base rings/shadows and topped with level badges, HP bars and team-pill names.
  If a pose strip fails to load there is a portrait-token fallback.
- **Animation state:** presentation-only animation timing is derived from replay frames and deterministic sim events
  — idle breathing, movement bob/lean, attack windup → strike → recover, cast hold → release, recall hover with
  rune ring, hit shake/flash, level-up ring, dash afterimages and a fallen/dead pose with respawn timer. Facing is
  inferred from movement deltas and cast/attack aims. No animation state mutates the simulation.
- **VFX kits:** the exhibition loads each champion's `/champions/<slug>/atlas.json` VFX metadata plus curated VFX
  sprites. The five exhibition lineup champions have authored bindings: Rhedan (tinted tide-cleave/keelbreak smears,
  hook, sparks/dust), Huntress (basic/skill arrows, impact strips, pin-ring, dash arc), Helvar (stoneverse lance,
  splinter, faultline fissure, cliffwake ridge, chip), Ysol (ember note, mend rings, dispel/vow, cone/bell pulse) and
  Mott (procedural violet pounce/rake/lights-out slashes). Every champion still receives shape-aware ground
  telegraphs, projectile cores, impact bursts, basic-attack trails and death bursts; kits for the remaining roster
  can be bound incrementally from the loaded atlas assets.
- **Event anchors:** `ability_cast` events carry caster/aim coordinates, champion slug and cast duration;
  `basic_attack` events carry source/target coordinates; `ability_hit` events carry hit/CC/damage details for exact
  VFX anchoring, floating damage numbers and CC tags. These are deterministic event fields covered by the digest.
- **Action camera:** the 16:9 camera is directed by the deterministic policy described above (event-weighted scenes,
  participant bounding-box framing, adaptive zoom, look-ahead, dwell/hysteresis, cut rules and minimap viewport).
  Objective kills are major-priority cut events, and the minimap renders the exact camera rectangle.

## Engine parity with Arena / Watch

The MOBA presentation/engine bridge now follows the same architectural pattern as Arena + Watch:

- **Tick replay & interpolation:** `sim/moba/replay.ts` records compact per-tick tracks (champion position/HP/alive/
  recall, minion transforms, structure HP/exposure) while the existing `frames` array stays as 0.5 s HUD keyframes.
  A lazy `MobaFrame[]`-compatible source materialises any tick on demand; Canvas draws `frame(tick)` → `frame(tick+1)`
  interpolated by the display clock. Camera focus paths and facing paths are computed over tick frames; movement
  detection/facing thresholds are calibrated for 10 Hz ticks.
- **Event-timed combat and lookahead:** `ability_cast` now carries `champ`, `cast_ms` and caster/aim coordinates;
  `basic_attack` carries source/target coordinates; `ability_hit` events carry source, target, damage, CC tags and
  target coordinates. Champion models anticipate cast/attack wind-ups using upcoming events, play the release pose
  on the event tick, and recover smoothly, with floating damage numbers and CC tags derived from hit events.
- **Map data & navigation:** `sim/moba/navigation.ts` exports `MOBA_MAP_DEF` — walkable logic grid, obstacle ellipses,
  lane corridors, river centerline, bases and structure footprints. `getNavGrid()` builds a deterministic 128×128
  (0.5-unit cell) walkable grid; heroes use line-of-sight checks plus cached A* paths with greedy path smoothing and
  collision against blocked cells, re-pathing when goals move. Minions stay on the lane splines carved into the same
  map definition. The top-bar **Nav** toggle renders the nav grid, lane corridors, river, obstacles and structure
  footprints directly over the map; `lab`/tests assert connectivity and obstacle routing.
- **Shared combat kernel + CombatWorld pilot:** `sim/combat/kernel.ts` provides mode-neutral actor capabilities
  (ability/basic targeting, control immunity, lane-minion and match-ending flags), the shared mitigation curve (used
  by both arena `mit()` and MOBA damage), and the shared cast-timeline contract used by MOBA cast events.
  `sim/combat/world.ts` defines the mode-neutral `CombatWorld` interface plus a shared pilot shape planner for line,
  cone and circle-point casts. `sim/combat/arena_world.ts` and `sim/combat/moba_world.ts` implement the adapters over
  `MatchState` and `MobaState`; 13 simple pilot abilities across 10 champions (Calder Q/R, Helvar Q/W, Isra Q/R,
  Saelo Q, Hobb Q, Yarrow Q, Maelis Q, Sedge W, Tolle R, Brannoch Q) plan their aim/range/obstacle truncation and
  hit sets through the shared planner in both live engines. The remaining bespoke kit scripts stay on each mode's
  pipeline for incremental migration; `tests/combat-world-pilot.test.ts` checks Arena's golden digest and full-match
  AI event/digest parity between the shared pilot path and the legacy `collectHits` path, and asserts Arena/MOBA
  adapters produce matching pilot hit sets and landing points.
- **Unified Y-sorted / occluded unit rendering:** structures, minions and champions are collected into one render
  list and painted back-to-front by interpolated foot Y (deterministic id tie-break). Living structures occlude units
  standing just behind/north of them: the structure paints in front and the occluded unit model fades while its HP/name
  overlay stays readable.
- **Shared presentation package:** `packages/match-presentation` exports authored Q/W/R VFX recipes for all 30
  champions. The five exhibition-lineup champions keep hand-tuned renderers; the remaining 25 resolve their authored
  projectile/smear/impact/ground keys against each champion's `atlas.json` VFX blocks through a generic atlas recipe
  renderer (graceful fallback to shape effects where a champion ships no bitmap). Arena's Watch renderer stays
  untouched and mode-specific (oblique 24×16 projection); MOBA owns its top-down 64×64 map, adaptive
  action camera, navigation overlays, minimap, HUD rails and fight VFX renderer.

## Jungle camps, river objectives and map systems

- **Neutral roster (`sim/moba/camps.ts`, `sim/moba/map.ts`):** six side-specific jungle camps sit on walkable
  terrain off the lane centerlines — blue side Azure Sentinel (buff, 12/27), Tide Wolves (18/36), Reef Raptors
  (22/32); red side Ember Warden (buff, 36/21), Cinder Wolves (30/12), Ash Raptors (26/16). Two contested river
  pits hold the Tide Serpent (17.5/17.5; first spawn 2:30, respawn 3:00) and late-game Abyssal Leviathan
  (30.5/30.5; first spawn 8:00, respawn 4:00). Camps are passive until damaged, then retaliate for a short aggro
  window with leash reset; all timers, HP, aggro, buffs and respawns are plain serialized state with no hidden RNG.
- **Rewards and buffs:** minor camps pay 55g/55 XP last-hit (XP shared among nearby allies); buff camps pay
  85g/95 XP and grant a personal buff to the last-hitter — Sentinel's Haste (+15% ability haste, +12% power, 75 s) or
  Ember Fervor (+15% attack damage, +0.12 attack speed, 75 s). River objectives pay last-hit gold/XP, global team
  gold/XP, and a team-wide buff: Tide's Favor (+5% damage, +6% ability haste, +8% minion power, 90 s) or Abyssal
  Command (+14% damage, +8% ability haste, +25% minion power, 120 s; newly spawned waves inherit the minion power).
- **AI integration (`sim/moba/camp_ai_helpers.ts` + AI layers):** the production `JUNGLE_OBJECTIVE_HOOK` feeds
  living camp/objective windows into the team plan. Junglers get an assigned `jungle` job, path to the selected
  camp via the nav layer, basic-attack it with the canonical `basic_attack` event and rotate to respawns; the team
  plan raises river-objective windows so 3–4 champions collapse to contest a living objective (unless an own nexus
  is under immediate threat), group directives rally to the objective formation anchor, and group micro attacks the
  objective with `attackCampWithBasic`. Camps/objectives are included in tick replay frames and keyframes.
- **Broadcast presentation:** `MobaCanvas.tsx` paints procedural camp/objective creatures and HP bars in the unified
  Y-sort (including pending respawn timers and objective name/HP labels); `Minimap.tsx` shows buff/minor camp pips
  and diamond objective markers with a live pulse; `hudModel.ts` emits objective spawn/kill/timer broadcasts and
  next-objective countdown cues; `App.tsx` shows personal/team buff chips, objective legend entries and feed/ticker
  lines; `model.ts` adds camp/objective/team-buff feed entries. `cameraPolicy.ts` treats `objective_killed` as a
  major-priority cut event.
- **Generated prompt pack:** `apps/moba-exhibition/assets-prompts/` contains 37 standalone copy-paste Nano Banana
  prompts (terrain, occluders, decals/brush, 6 camps, 2 objectives + pits/emblems, tower/nexus sprite sheets, HUD
  icons, VFX sheets, minimap) with dimensions, transparency, style suffix, negative prompts and integration notes.
- **Design research:** `apps/moba-exhibition/docs/map-scale-and-objectives.md` documents the LoL/Dota-informed
  scale analysis and the implemented 64×64 ×4/3 geometry migration, full camp/objective cadence, plating/comeback
  rules and a 12–18 minute timeline mapping each item to code.
- **Quality harness:** `lab/moba-spectator-quality.ts` runs deterministic batches through the public `simulateMoba`
  API and reports pacing, action windows, dead time, multi-champion fights, split-lane tension, gold swings, trace
  richness/churn, performance and pass/fail checks (documented in `apps/moba-exhibition/docs/spectator-quality.md`).
  `--seeds 8` currently passes 22/22 checks (all nexus endings, median ~16.8 min, ~1.0 kills/min, ~76 action
  windows, ~20% dead time, median sim ~2.2 s).

## Inhibitors, wards and fog of war

- **Inhibitors:** each team has one inhibitor per lane (`<team>:<lane>:inhibitor`, 2,200 HP) between its inner
  tower and nexus. They are invulnerable until that lane's inner tower falls, do not attack, and on destruction
  spawn a super minion in the destroyed team's lane waves for 4 minutes before respawning (`inhibitor_destroyed` /
  `structure_respawned`). They grant team gold, appear in frames/replay/minimap/HUD labels, and are valid siege
  targets for the AI once open.
- **Wards:** every champion carries a stealth trinket (2 charges, 75 s recharge) and supports carry a control ward
  charge (150 s recharge). Up to 3 stealth + 1 control ward per team may be active; placing past the cap retires the
  oldest. Stealth wards last 90 s and control wards 120 s, with 3 HP and 15 gold on kill. Control wards are always
  visible; stealth wards need team vision (a nearby control ward contributes its larger radius). AI champions place
  wards near river objectives, jungle paths and defended lanes, and clear visible enemy wards when out of combat.
- **Fog of war:** `sim/moba/vision.ts` computes deterministic circular vision from living champions (9 u), minions
  (5 u), structures (7 u, nexus 10 u) and wards (8.5/10.5 u) each tick. No vision state is cached across ticks, so
  checkpoints stay exact. The AI filters enemy target selection, local fight valuation, lane threat and recall
  safety through visibility; the exhibition renderer offers an OFF / BLUE / RED fog perspective that darkens unseen
  terrain, hides unseen units and wards, and filters the minimap. Brush/LOS occlusion is not modelled yet.
- **Objective cadence:** outer towers carry four plating segments (88/76/64/52% HP) worth 60 team gold + 25 XP
  each until 12:00, with 25% champion-damage fortification before 5:00 and a one-time First Bulwark bonus (250 team
  gold + 100 XP). Tide Serpent kills grant stacking Aspects (Riptide → Emberflow → Mistveil → Quakeheart), a permanent
  Tidecall capstone at four, then 90 s Maelstrom windows; Abyssal Leviathan kills grant a Colossus Banner with two
  empowered banner-minion waves. Comeback safeguards include trailing objective gold, an Undertow bonus aspect,
  trailing-team banner duration and shutdown bounties. Sudden death clamps neutral respawns to 60 s; overtime at
  30:00 forces dead epics alive with +35% damage taken; hard-cap scoring includes aspects and Colossus kills.

## V1 rules

- 64×64 folded-square map with top/mid/bot lanes, a river/jungle band, two bases and fountains.
- 5v5. Picks map to `top / jungle / mid / adc / support`; the jungle slot clears the six neutral jungle camps and
  rotates to river objectives. The default exhibition lineup is a mirror so the demo stays fair while per-champion
  balance is still v1 scope.
- Two towers per lane per team plus a nexus. Outer tower → inner tower → nexus; destroying either inner tower
  exposes that team's nexus. Nexus is invulnerable until exposed.
- Minion waves every 26 s (melee/caster, siege every third wave). Pressure adds super minions; breaking an inner
  tower adds a super minion to that lane. Minions follow lane splines, acquire lane targets and stay on their lane.
- Towers prioritize an aggro'd champion (a champion that damaged an allied champion in tower range), then enemy
  minions, then enemy champions. Abilities cannot damage structures; basic attacks can.
- Execute-in-seconds: lane XP sharing, last-hit gold, passive gold/XP, kill/assist/tower rewards. Level cap 10,
  R unlocks at level 5. Six class build plans auto-buy five stat items at the fountain (no live shopping/actives).
- Recall channel (4 s, interrupted by damage), fountain healing/shop, scaling respawn timers, fountain burn.
- Anti-stalemate: pressure clock at 16:00 (stronger waves/minions, super minions), sudden death at 28:00
  (both nexuses exposed), deterministic hard cap at 32:00 using remaining structures, structure HP and earned gold.
- Neutral camps, river objectives, inhibitors, wards and fog of war are implemented. Still absent: champion pick
  editor and final-destructible art (the generated concept map is the current terrain layer, with Nano Banana
  prompt packs prepared for clean bare terrain, structures, inhibitors, wards, camps, objectives, HUD icons,
  minimap and VFX sheets).

## Simulation layout

```text
sim/combat/
  kernel.ts       capabilities, mitigation curve, cast-timeline contract (Arena + MOBA)
  world.ts        mode-neutral CombatWorld interface + shared pilot shape planner
  arena_world.ts  Arena adapter (geometry, sanctuary clipping, reed curtains, hit queries)
  moba_world.ts   MOBA adapter (champion/minion/structure actor lookup, shape queries)
sim/moba/
  types.ts        contracts: config, state, events, frames, trace, camps, buffs, checkpoint
  map.ts          map data, lane splines, camp sites, projections, fountains, structure positions
  rules.ts        constants, class builds/items, champion mapping, order keys
  combat.ts       single damage entry point, statuses, simplified kit interpreter, cast bridge
  camps.ts        neutral camp/objective definitions, damage/kill rewards, buffs, respawns, self-defense
  camp_ai_helpers.ts  deterministic camp target choice, basic-attack helper, production objective hook
  economy.ts      stat refresh, auto-buy, XP/level-ups
  navigation.ts   shared map definition, 128×128 nav grid, LOS + A* path smoothing
  replay.ts       compact per-tick render tracks + lazy tick-frame source (incl. camps)
  simulate.ts     tick loop, waves, structures, towers, events, frames, digest, checkpoints
  ai/
    decision.ts    utility selection w/ commitment hysteresis, labelled decision-tree nodes, seeded cadence
    phase.ts       board-driven phase recognition (early / mid / late / closeout)
    objectives.ts  team objective planner, lane pressure map, power spikes, coach-call plans, extra hook
    strategy.ts    phase/plan → utility goal decision tree, lane desires, commitment windows, coach overrides
    valuations.ts  TeamView, lane threat/push/farm, cooldown-aware power, local fight model
    assignment.ts  constrained greedy hero→job allocation with coverage caps, switching locks, jungle/objective bonuses
    anchors.ts     lane/tower/wave/group anchors
    jobs.ts        job → positional intent (farm/push/defend/gank/group/split/close/recall/retreat/jungle/objective)
    outplay.ts     combat reads, dive safety, trade evaluation, kiting/baiting/peel, recall utility, focus scoring
    micro.ts       target choice, last-hit/trade/siege logic, casting, camp/objective attacks, spacing, movement
    index.ts       deterministic AI tick + survival override + fountain logic + objective hook plumbing
packages/match-presentation/
  src/skill-vfx-recipes.ts  authored Q/W/R VFX recipes for all 30 champions
apps/moba-exhibition/
  src/             HUD, cameraPolicy/cameraRig, minimap, HUD model, fight VFX/overlays, champ-visuals
  docs/            camera-action-focus, map-scale-and-objectives, spectator-quality
  assets-prompts/  37 copy-paste Nano Banana art prompts
lab/moba-balance.ts / lab/moba-spectator-quality.ts
```

### Champion kit bridge

`combat.ts` interprets `AbilityDef` data generically for all 30 champions: all 12 shapes, damage scaling
(base + ATK/POW), heals, shields, CC, slows, weaken, pulls/knockbacks, dashes and global ally effects. Thirteen
pilot abilities route their shape planning through the shared `CombatWorld` planner; Arena-only bespoke scripts and
passives remain in the arena engine. The test suite casts every Q/W/R (90 skills) at level 5 against an enemy
target. This keeps the mode playable now without editing champion numbers; a later content pass can promote bespoke
kit scripts one champion at a time.

### AI model

The AI is a layered deterministic decision stack, not a single monolithic policy:

1. **Perception/valuations** (`valuations.ts`): lane wave state, threat/push/farm scores, structure HP/exposure,
   cooldown-aware champion power and local fight odds including minions and uncovered towers.
2. **Strategic phase** (`phase.ts`): board-driven `early / mid / late / closeout` classification from towers,
   nexus exposure, levels, gold/lead, man-advantage, pressure/sudden-death state and power spikes.
3. **Team objective plan** (1 Hz + calls): ranks nexus, tower, defend, group, split, gank, reset and hook-supplied
   river/camp windows; emits a `TeamPlan` and decision-tree node/reason path.
4. **Goal utility tree** (`strategy.ts`): maps the plan and lane pressure to a team goal (`LANE / PUSH / DEFEND /
   GROUP / RESET / CLOSE`) with commitment hysteresis and coach-call overrides.
5. **Assignment** (1 Hz): constrained greedy hero→job allocation with role/lane affinity, pair bonuses, coverage
   penalties, switching locks, seeded individuality noise and objective-hook bonuses (`jungle` role job, `group`
   objective collapse).
6. **Job execution** (`jobs.ts`): converts jobs into role-aware formation anchors and intents (frontline/backline/
   support tether/flank; recall reaction beat; safe retreat; group rally to living river objective; jungle target
   selection/fallback).
7. **Micro/outplay** (10 Hz, seeded action order): cooldown-aware trades, kiting/orb-walking, spacing repulsion,
   dive safety (numbers, minions, CC/ults, peel, escape), tower-aggro juggling, last-hit priority, baiting near own
   tower with a winning fight, support peeling/heal gating, safe recall timing, sticky focus with reaction cadence,
   ult gating, camp/objective basic attacks and nav-path movement.

Minions use a simpler deterministic priority list (valid current target → enemy minion → enemy champion →
enemy structure → walk waypoint). Structure attack resolution and champion/minion action order are shuffled by
seed + tick + entity id so neither team gets a first-mover advantage.

**Coach calls** are 24 s desire biases for the blue team (`Group`, `Push/Defend/Split` with a selected lane,
`Reset`). A call changes the team goal and job utilities; units still cannot be commanded to suicide into a tower.
Calls are recorded in config and replay deterministically.

**AI trace**: setting `config.ai_trace = true` records goal, assignment, call and retreat decisions with labelled
decision-tree nodes/paths, phase/plan context, confidence, ranked scores and reasons. Trace never enters the
simulation state or digest. The exhibition app shows it in the "AI decisions" tab.

### Determinism and checkpoints

- No wall-clock values, hidden RNG or object-order dependence in the sim. Crit rolls use a pure hash of seed, tick
  and actor ids; action/minion/tower order uses `orderKey(seed, tick, id)`.
- State is plain JSON. `createMobaCheckpoint(config, tick)` deep-clones it; `resumeMoba(config, checkpoint)`
  continues with the same events/state as an uninterrupted run. Tests assert byte-identical tail events and final
  state, including active coach calls.
- Replay frames are sampled every 0.5 s for rendering and are excluded from the digest; the digest covers events
  plus final state.

## Research → decisions

- MOBA bots separate team-level desires from per-hero mode selection (Dota 2 bot scripting). We keep a team
  desire vector but add explicit constrained assignment so all five heroes cannot independently pick the same
  attractive lane.
- Riot's rebuilt League bots use behavior-tree areas for fighting, escaping, moving, jungling and buying; Riot
  also stresses cooldown-aware threat evaluation. Our jobs are guarded state machines and the local fight model
  values cooldown readiness, minions and tower cover, not just recent damage.
- Honor of Kings macro work (HMS/JueWu) shows large gains from explicit phase/attention/macro guidance and team
  communication, while top RL systems require enormous training infrastructure and restricted rosters. V1 uses
  deterministic, inspectable rule/utility macro planning; there is no online ML in the branch-local exhibition.
- RTS AI practice (influence maps, terrain analysis, A*, local-field pitfalls) maps to lane threat/pressure scores,
  authored lane splines for minions and tower avoidance for hero movement.
- Riot's lane-minion rules show a slow ordered priority checklist beats a heavy planner for creeps. Minions therefore
  use a small, cheap priority list and remain predictable.

## Non-goals on this branch

Career mode integration, draft/training/transfer effects on MOBA, MOBA-native cards/doctrines/comp fit, fastsim
refits, 30-champion balance passes, remaining Arena kit-script migration beyond the 13-ability CombatWorld pilot,
final generated art (prompt packs are prepared).
