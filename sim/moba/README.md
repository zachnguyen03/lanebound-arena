# MOBA Exhibition

A standalone, deterministic 5v5 three-lane battle: the simulation is in `sim/moba/`, the viewer in
`apps/moba-exhibition/`. It reuses Arena's champion data (`data/champions/`) and a few helpers
(`sim/combat/kernel.ts`, `sim/ai/attributes.ts`), but has its own map, objectives, AI and renderer. It is not
connected to career mode, cards, fastsim or saves.

Win rates and side balance are not measured for the current state.

## Run and test

```bash
npm run moba:dev                               # viewer on http://127.0.0.1:5176
npm run moba:build                             # production bundle
npx vitest run tests/moba-exhibition.test.ts   # one test file; others are tests/moba-*.test.ts
npm test                                       # typecheck + the whole repo's tests
npm run moba:e2e                               # Playwright: builds the app and drives a browser
npx tsx lab/moba-balance.ts --seeds 24         # batch report (heavy: simulates many matches)
npx tsx lab/moba-spectator-quality.ts          # watchability checks, see the app's docs/
```

Entry point: `simulateMoba(config)` in `simulate.ts` returns final state, events, frames, replay, digest and
AI trace.

## Module map

```text
sim/moba/
  types.ts            config, state, events, frames, checkpoint
  simulate.ts         tick loop, waves, minions, structures, end conditions, checkpoints
  rules.ts            constants, items and class builds, roles, seeded order/hash helpers
  map.ts, map/        lanes, structures, camps, fountains; traced map (sanctum.json) and walk/sight grids
  navigation.ts       A* over the walk grid
  separation.ts       unit bodies pushing each other apart
  vision.ts           fog of war
  wards.ts            stealth and control wards
  camps.ts            jungle camps, river objectives, buffs, their rewards
  camp_ai_helpers.ts  camp choice and attacks; the objective hook into the AI
  combat.ts           damage entry point, statuses, casts from kit data
  projectiles.ts      windup, flight and impact
  passives.ts         champion passives
  economy.ts          stats, item buying, XP
  replay.ts           compact per-tick tracks for rendering
  ai/
    index.ts          one AI tick
    perception.ts     what each team knows about the enemy (last sightings)
    valuations.ts     lane threat/push/farm, champion power, local fight odds
    phase.ts          early / mid / late / closeout
    objectives.ts     team objective plan
    strategy.ts       team goal and lane desires, coach calls
    assignment.ts     one job per champion
    engage.ts         team fight calls, objective setup, besieged lanes, fight positions
    jobs.ts           job -> where to stand
    threat.ts         danger map and retreat routes
    outplay.ts        trades, dives, survival, recall, target scoring
    skill.ts          what player attributes change, including dodging
    anchors.ts, decision.ts   lane positions; utility selection and seeded cadence
    micro/            per-champion targeting, casting, spacing, movement
```

## Rules

- **Map:** 64×64 folded square with top, mid and bot lanes, a river and jungle between two bases.
- **Teams:** picks map to `top / jungle / mid / adc / support`. The default lineups mirror each other.
- **Structures:** per lane an outer tower, an inner tower and an inhibitor; one nexus per team. Losing any inner
  tower exposes the nexus. An inhibitor can be hit once its lane's inner tower is down; it does not attack,
  gives the enemy a super minion in that lane while destroyed, and respawns after 4 minutes. Towers target a
  champion who hit an ally in range, then minions, then champions. Only basic attacks damage structures.
- **Minions:** waves every 26 s (melee and casters, a siege minion every third wave). They follow lane splines
  and use a short priority list: current target, minion, champion, structure, walk on.
- **Champions:** level cap 10, R from level 5, class-based build of five stat items bought automatically at the
  fountain, 4 s recall that damage interrupts.
- **Neutrals:** three camps per side and two river objectives, the Tide Serpent (from 2:30) and the Abyssal
  Leviathan (from 8:00). They fight back only when hit. Buff camps give the last hitter a timed buff; objectives
  give a team buff.
- **Objective progress:** outer towers carry four gold plates until 12:00 and resist champion damage before 5:00;
  the first outer tower pays a bonus. Serpent kills add permanent Aspects (the fourth grants Tidecall, later
  kills a timed Maelstrom); Leviathan kills grant a banner with empowered minion waves. Trailing teams get
  extra objective gold, aspects and banner time, and killing a fed champion pays a shutdown bounty.
- **Wards:** every champion has stealth ward charges, supports also a control ward. A team keeps at most three
  stealth and one control ward.
- **Ending:** pressure at 16:00 (stronger waves), sudden death at 28:00 (both nexuses exposed, neutral respawns
  at most 60 s), overtime at 30:00 (objectives forced up, neutrals take more damage), hard cap at 32:00 scored
  from structures, gold and objectives.

## Tick order

One tick is 0.1 s. `runTicks` in `simulate.ts`:

1. Respawns, camp timers and buffs, wards, wave spawn.
2. Dashes, shots and due casts (`stepCombat`), sightings, then the AI and champion actions.
3. Minions, body separation, structures, fountain burn, regeneration, passives.
4. Pressure and sudden death, nexus exposure, passive income (once a second).
5. Hard cap, replay record, match end, frames and checkpoints.

Inside the AI tick (`ai/index.ts`): coach calls are consumed; each team updates its plan (goal, fight call,
besieged lanes, objective setup, job assignment; about once a second); both teams' fight calls are settled; then
champions act one by one in a seeded order: fountain, retreat check, flee route, directive, micro.

## Team decisions

- **Plan and jobs:** `phase.ts` and `objectives.ts` rank things to do, `strategy.ts` picks a team goal (`LANE`,
  `PUSH`, `DEFEND`, `GROUP`, `RESET`, `CLOSE`), and `assignment.ts` hands out jobs (farm, push, defend, gank,
  group, split, jungle, recall, ...) with coverage limits and switching locks. The jungler is drawn to lane
  enemies seen overextended and within reach.
- **Objective setup:** shortly before a river objective spawns, three champions move to its side and the support
  wards the enemy approach. A member whose tower is under attack goes to defend it. A team far behind on kills
  and towers does not contest and favours the other side of the map.
- **Sieges:** a lane counts as besieged when an enemy champion is at a tower or inhibitor, or a wave nobody there
  can hold. It stays so until clearly cleared, so defenders do not flicker. Ordinary waves are left to the tower.
- **Coach calls:** `Group`, `Push` / `Defend` / `Split` a lane, and `Reset`. A call is a 24 s bias on goals and
  jobs, not a direct order. Calls live in `config.calls` and replay exactly. The viewer issues them for blue.
- **Trace:** with `config.ai_trace`, decisions are logged with the option picked, scores and reason. The trace is
  not part of state or digest.

## Fights and spacing

- **Fight call** (`engage.ts`): when at least two allies can reach a visible enemy quickly with clearly better
  odds, the team calls that target. The call overrides jobs, holds while the odds stay at least even and ends
  when the target dies, is lost from sight or gets under its tower. Members get places around the target on the
  side they came from: melee close, ranged at most of their range, spread apart and outside enemy towers.
- **Micro** (`ai/micro/index.ts`) runs phases in priority order: recall, dodge, stun or cast lock, wards,
  target choice, casts, camps, enemy wards, tower aggro, attack, back off, keep distance, walk to the anchor.
- **Retreat:** a fleeing champion follows a route that avoids danger and uncovered towers (`threat.ts`) to a
  safe place, and goes home if it has to wait too long there.

## Combat

`combat.ts` interprets the Q/W/R `AbilityDef` of all 30 champions. A cast has a windup, then releases, flies or
lands; line shots can miss, walls stop them, and all impacts of a tick are chosen against the same positions.
Champion passives run from kit data (`passives.ts` lists what is left out). `sim/combat/world.ts` lists pilot
abilities whose shape rules MOBA shares with Arena; MOBA does its own hit queries, and the adapter
`sim/combat/moba_world.ts` is used only by `tests/combat-world-pilot.test.ts`.

## Player skill

`config.blue.players[i]` / `red.players[i]` hold six attributes (1–99, default 50) for the pick in slot `i`.
They change decisions and hands, never damage, HP or cooldowns (`ai/skill.ts`):

- `aim`: spread of skillshots
- `reflexes`: how soon a seen shot is dodged
- `execution`: gaps between casts and attacks
- `decision`: errors in judging fights and how often choices are revisited
- `positioning`: spacing mistakes and dive risk
- `teamwork`: delay before following a team call

## Vision and fog

Champions, minions, structures and wards see a circle, cut off by walls. Brush hides its contents from anything
outside it except at very close range. Nothing is cached between ticks. Control wards are always visible to the
enemy; stealth wards need vision.

**The AI must not use what its team cannot know.** Enemy positions come from sight or recent sightings
(`ai/perception.ts`); HP, level and items of an unseen enemy are those last seen, or estimates; enemy gold is
estimated from the scoreboard. Deaths, respawns, structures and the score are public. New AI code should read
enemies through `visibleEnemyChampions`, `locatedEnemies`, `knownEnemies` or `championsAsKnown`, not
`state.champions`. Two exceptions remain: the AI reads a neutral camp's HP and whether it is alive without
sight of it, and `safeToRecall` counts unseen enemy minions within 6.

## Navigation and collision

The traced map (`map/sanctum.json`, written by `scripts/trace_map.py` in the app) is the single source for
walking, sight and drawing. `map/grid.ts` rasterises its walls into 128×128 cells. Champions walk straight when
the line is clear, otherwise along a smoothed A* path that goes round enemy tower ranges where it can. Dashes are
instant. Champions push champions apart, and minions fan out sideways among their own side's minions in a lane.

## Determinism, fairness, checkpoints

- **Same seed and config give the same match.** No wall clock, `Math.random` or dependence on array order.
  Randomness is a pure hash of seed, tick and ids (`rules.ts`, `ai/decision.ts`).
- **Neither side acts first:** champion, minion, structure and impact order is reshuffled from seed, tick and id.
- **Mirroring:** blue and red swap by `(x, y) -> (y, x)`. Gameplay points are stored for blue and derived for
  red; ties turn opposite ways per team and skill rolls are keyed by role. The wall outlines follow the painted
  art and are not exactly symmetric.
- **Checkpoints:** state is plain JSON, including sightings, shots in flight and team calls, so anything the AI
  remembers must be stored there. `createMobaCheckpoint` + `resumeMoba` continue with the same events and final
  state as an uninterrupted run. `runMoba` with `checkpointEveryS` and `rerunWithCalls` let the viewer re-simulate
  only from the first changed coach call.
- **Digest:** covers events and final state; frames and replay are presentation only.

## Viewer

`apps/moba-exhibition/src/` plays a finished match back; it never changes the simulation.

- `sim/`: a Web Worker runs the match and the camera paths.
- `MobaStage.tsx`, `stage/`: PixiJS stage (terrain, structures, painted champions, minion sheets, effects, fog),
  plus a 2D canvas for name plates and fight text. The ground is seen from an angle so the square world fills
  16:9; upright art is not squashed.
- `cameraPolicy.ts`, `cameraRig.ts`: the directed camera ("Follow action"), next to "Full map". Under fog it is
  directed only by what that team sees.
- `App.tsx`, `hud/`, `Minimap.tsx`: broadcast overlay with scoreboard, rosters, kill feed, player table, minimap,
  and panels for coach calls, analysis (feed, AI decisions, nav overlay) and a new match (seed, team skill).
- `packages/match-presentation`: skill effect recipes per champion.

Design notes are in `apps/moba-exhibition/docs/`; the art rules are in `art-style.md` there.
