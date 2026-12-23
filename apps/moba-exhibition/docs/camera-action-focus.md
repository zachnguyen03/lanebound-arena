# MOBA Exhibition — Action-Focus Camera Policy

> **Status:** built. Since the first version the map became 64×64, the stage moved to PixiJS, the ground is now seen
> from an angle so the square world fills 16:9, and the HUD is a broadcast overlay the camera frames around.
> Values in the code (`DEFAULT_CAMERA_POLICY`) win over this note.

This document researches how top MOBA/sports broadcasts and fighting games drive spectator
cameras, distils the findings into concrete rules, and specifies the deterministic policy
implemented in `apps/moba-exhibition/src/cameraPolicy.ts`. The module is pure and DOM-free; it
feeds both the 16:9 dynamic action camera and the full-map focus pointer, and is already wired
into the HUD through `apps/moba-exhibition/src/cameraRig.ts`. The tuned bounds for the 64×64 world
are `zoomMin: 8/3` / `zoomMax: 62/15` (about 2.67–4.13×).

The goal is not to imitate a specific game's opaque director, but to make an explainable,
replay-stable camera that:

- keeps every live participant of the current fight on screen,
- gives kills, tower/nexus objectives and multikills priority,
- looks ahead of moving champions and zooms tighter on close duels / wider on spread fights,
- pans smoothly with speed limits, hysteresis and minimum dwell instead of jittering,
- cuts decisively on major events with a cooldown, and snaps on teleports/large jumps,
- falls back to meaningful activity (split-push pressure, largest cluster) during quiet phases,
- is fully deterministic for pausing, scrubbing and replay.

---

## 1. Research takeaways

### 1.1 MOBA directed/spectator cameras (Dota 2, League of Legends)

- **Dota 2 exposes several spectator modes**: Directed, Free Camera, Hero Chase and Player View
  (plus an "assisted camera" hybrid where the operator steers while the game follows heroes).
  Directed mode automatically follows what the game considers important; Valve does not publish
  its scoring algorithm, but community analysis of observable behaviour cites damage taken by
  heroes, spells cast, item activations, proximity to action, a threat assessment, and events in
  the next ~5 seconds. In other words, top MOBA directors combine **event importance, spatial
  clustering, threat/anticipation and a short look-ahead window** rather than following a single
  unit. ([Arqade discussion](https://gaming.stackexchange.com/questions/122487/how-does-the-directed-camera-choose-what-to-show),
  [Dota 2 console/spectator modes](https://dota2.fandom.com/wiki/List_of_Console_Commands),
  [Dota 2 Spectating overview](https://dota2.fandom.com/wiki/Spectating))
- **Assisted camera is a fallback, not a teamfight tool.** Experienced Dota observers keep the
  assisted/directed camera for quiet movement, but take manual control for teamfights, tower
  dives and ganks; they also use instant hero jumps for imminent action and *shift-smoothed*
  minimap jumps only when there is no impending action, and they slow camera speed below the
  player default. This supports a **director that smoothly tracks the normal scene, but switches
  decisively when a high-value event is about to happen**. ([Pimpmuckl observing guide](https://pimpmuckl.wordpress.com/2016/04/29/castingobs-configtutorial/))
- **League of Legends broadcast production separates standard observing, teamfight views and
  replay/highlight moments**, and observers switch perspective quickly for key moments
  (teamfights, tower dives). Modern broadcast tools expose directed, free and dolly camera modes,
  spline camera tracks with native jumps, event-driven transitions and automatic camera control.
  ([LoL Esports Broadcasting Guide](https://github.com/SolitudeRA/LoL-Esports-Broadcasting-Guide),
  [League Broadcast features](https://leaguebroadcast.gg/features))
- **Community observer feedback on LCK vs Riot observers** repeatedly points at wider shots and
  slower camera movement as a key difference in readability; fast whipping pans and constant
  re-framing are harder to follow than a wide, stable frame with occasional tight moments.
  ([r/leagueoflegends discussion](https://www.reddit.com/r/leagueoflegends/comments/8gqmi3/why_are_the_lck_observers_so_much_better_than/))

**Distilled rules**

1. Weight discrete events (casts, hits, kills, objective damage/destruction) by importance.
2. Include a short past window *and* a short future window so the camera can anticipate.
3. Prefer mixed-team proximity (a real fight) over a single team farming.
4. Keep a stable scene until a clearly more important scene/event arrives.
5. Move smoothly during normal play; reserve instant transitions for high-value moments.

### 1.2 Automated spectator research (esports "auto-observer")

- Rule-based auto-observers predefine events with a **hierarchical importance** and show the
  highest-priority active event. Learning-based observers frame engaging scenes from full-map
  state, but the literature notes that independent per-frame scene detection causes **frequent,
  abrupt scene changes and unstable camera motion**. ([Joo et al., 2025 review of related work](https://pmc.ncbi.nlm.nih.gov/articles/PMC11928633/),
  [Joo et al., 2023](https://www.sciencedirect.com/science/article/abs/pii/S0957417422019972))
- Human StarCraft observers follow a **detect → track** cycle: identify the interesting scene,
  then keep following it. In human tracking data, consecutive observed viewports overlap by more
  than 50%. Adding a scene-tracking stage to a detector significantly reduced screen
  fluctuation, transition distance and camera instability, and improved user ratings for camera
  movement, immersion and satisfaction. Users specifically complained that per-frame switching
  was "shaky and chaotic" during busy moments. The authors list **temporal smoothing /
  interpolation** as a needed post-processing step. ([Joo et al., 2025, Scientific Reports](https://pmc.ncbi.nlm.nih.gov/articles/PMC11928633/))
- Spectator-mode surveys across 20 esports titles find camera controls are often sluggish or
  limited and argue for fluid, responsive camera behaviour and clear framing. ([Sher et al.,
  2018, "A Better Lens"](https://static1.squarespace.com/static/5b18aa0955b02c1de94e4412/t/5c00582f032be444791e4635/1543526448989/SHER_KEMPE-COOK_CORDOVA_A+Better+Lens.pdf))

**Distilled rules**

6. Treat the camera as a **tracking director**: give candidate scenes stable identities and
   continue tracking the held scene through small changes.
7. Require a **hysteresis margin** and **minimum dwell** before switching for ordinary scenes.
8. Smooth position and zoom over time with bounded velocity instead of re-deriving a jumpy
   target every frame.
9. Compute paths deterministically so scrubbing/replays produce identical framing.

### 1.3 Sports broadcast camera craft (wide vs tight, look-ahead, cuts)

- Broadcast framing alternates between **wide shots that show the whole play / relationship
  between players** and **tight shots that isolate a key moment and build tension**. Multi-camera
  productions pair a wide "safety" view with tighter follow cameras, and consistency of framing
  matters. A wide baseline around the current action, tightening for duels/kills/objectives, maps
  directly to adaptive zoom. ([TPT Global — cinematic live sports broadcasting](https://tptglobal.net/cinematic-live-sports-broadcasting-uses-film-techniques-to-captivate-fans/),
  [Adobe — camera shots and angles](https://www.adobe.com/creativecloud/video/production/cinematography/camera-shots-and-angles.html))
- Sports camera operators **lead the subject and keep space ahead of motion** (e.g. a player
  driving toward a goal is framed with room in front), and use gimbals/Steadicam to avoid bouncy,
  jittery frames. ([TPT Global](https://tptglobal.net/cinematic-live-sports-broadcasting-uses-film-techniques-to-captivate-fans/),
  [sports filming best practices](https://www.facebook.com/fb-answers/best-practices-for-filming-sports-events/))
- **Wide shots are for anticipation, tight shots for consequence.** A director stays wide while a
  play develops so the next pass/rotation stays visible, and cuts tighter once the decisive
  action (shot, penalty, celebration) is isolated. For MOBA, the equivalent is staying slightly
  wider while a group spreads and zooming in as 2–3 champions collapse into a duel, with a hard
  cut reserved for high-consequence events (objective kill, multikill, nexus).
- **Cuts are intentional punctuation; continuous motion inside a shot should be eased.** Panning
  the camera slowly to follow moving action feels natural; jumping between unrelated scenes
  without a cut reads as an error.

**Distilled rules**

10. Fit the framing to the group's bounding box + padding; zoom dynamically between a wide
    baseline and a tight duel framing.
11. Lead the focus point along participant velocity (bounded look-ahead).
12. Reserve hard cuts for major events (multikill, tower/objective, nexus) and enforce a cut
    cooldown; otherwise ease with a velocity-limited pan.
13. Hold the old framing until the exact cut boundary at display time (no smearing across a cut).

### 1.4 Fighting-game auto-cameras

- Fighting-game camera rigs frame **both fighters** and adapt zoom/distance continuously to keep
  both on screen: the midpoint/focus blends both positions and the camera zooms in as fighters
  approach, widens as they separate, and clamps against stage boundaries. Side switches are
  handled with stable framing rather than oscillating targets; camera work keeps the whole
  exchange readable. ([Unity 2D fighting game camera discussion](https://stackoverflow.com/questions/61821753/unity-2d-fighting-game-camera),
  [Unity fighting camera discussion](https://discussions.unity.com/t/fighting-game-camera/510000))
- The MOBA equivalent is a **fight cluster**: every participant in the connected group is part
  of the framing (not just the caster or victim), the focus is a weighted centroid/bbox center,
  and zoom is derived from the spread of all participants plus action anchors.

**Distilled rules**

14. Include every participant of the connected fight in one weighted bounding box.
15. Compute zoom from the bbox/centroid spread around the (led) focus so no participant is
    cropped out, including after look-ahead.

### 1.5 Rule-to-implementation summary

| Broadcast/game rule | Implementation in `cameraPolicy.ts` |
| --- | --- |
| Hierarchical event importance | Weighted normalized action events (casts, hits, attacks, kills, structure destruction/damage, nexus, generic importance); time-decayed past + anticipated future weights |
| Hero/group framing, both sides of a fight | Connected champion components (link radius 9 u); events attach every component with a member within 10.5 u; union includes the whole fight |
| Weighted bbox/centroid | Champion centroid weighted by event involvement; bbox covers every member + attached action anchor; zoom fits bbox with 1.35 padding |
| Wide baseline for spread fights / tight for duels | `visibleW = mapWidth / zoom`; fit required width/height via `aspect` (1: the foreshortened ground fills 16:9); clamp to `zoomMin..zoomMax` (configurable) |
| Look-ahead / space ahead | Smoothed actor velocity (τ = 0.25 s, speed clamp 20 u/s) × 0.35 s, capped at 2 u |
| Action weighting | 0.8 per participant, +2.2 mixed-team bonus, +2.2 boss fight, +2.4 per enemy pair proximity (within 8.5 u), +0.2 low-HP member, + event heat |
| Quiet-phase split-push weighting | `quiet = 1 - maxActionHeat / 4.5`; single-team candidate near enemy structure / isolated / push job gets scaled bonus when quiet |
| Stable scene tracking | Stable candidate keys + member-overlap continuation; minimum dwell 1.5 s; switch margin max(0.75, 15% held score); urgent bypass margin 3.0 |
| Smooth, speed-limited pan | Exponential follow τ = 0.72 s plus max pan speed 18 u/s; exponential zoom τ = 0.55 s, max rate 32/15 zoom/s; settle/hold |
| Intentional hard cuts | Major event priorities: nexus 100, nexus exposed 90, multikill 85, objective kill 75, tower 70; freshness 1.0 s / lead 0.35 s; cooldown 3.0 s; one cut per event key |
| Snap on teleport / large jump | Member displacement > 10 u (excluding recall), raw target jump > 14 u, mode change, time jump > 2 s or backward |
| Map bounds | Action camera center clamped so the viewport stays inside map at current/target zoom; full-map pointer clamped to map [0,width]×[0,height] |
| Deterministic tie-break | Sorted ids/events/candidates; comparator score → event heat → member count → stable key; no clocks/RNG |
| Full-map focus pointer | `mode: "full"` keeps zoom = 1 and clamps pointer to map bounds; same scoring/hysteresis/cut logic |

---

## 2. Policy algorithm

### 2.1 Coordinates, zoom and modes

- Policy coordinates are **world/map units** (64×64 on the exhibition map; configurable via
  `mapWidth` / `mapHeight`). The renderer converts to 960 design px with
  `x * (960 / mapWidth)` across and, foreshortened, `y * (540 / mapHeight)` down (`toDesign` in `cameraRig.ts`;
  15 and 8.4375 px/unit).
- `zoom` is a multiplier over the full-map width: `visibleWorldWidth = mapWidth / zoom`,
  `visibleWorldHeight = visibleWorldWidth / aspect` (default aspect 1). At zoom 1 the whole
  map width is visible; larger zoom is tighter. Default bounds are **8/3–62/15**. Other bounds can be passed through
  `CameraPolicyConfig`.
- `mode: "action"` clamps the camera center so the viewport stays inside the map.
  `mode: "full"` disables zoom adaptation (zoom always 1) and treats `x,y` as a focus-pointer
  position clamped to the map bounds, using the same director scoring for the pointer. Switching
  modes triggers a snap.

### 2.2 Event normalization and weights

`normalizeActionEvents` converts a `MobaEvent` window into deterministic `ActionEvent`s. It reads
the real MOBA event payloads (`ability_cast`, `ability_hit`, `basic_attack`, `champion_killed`,
`structure_destroyed`, `nexus_exposed`, `nexus_destroyed`) plus a few convenience aliases
(`tower_damage` / `structure_damage` / `objective_damage`) and any custom event with numeric `x`,
`y` and `importance`.

| Event | Resolved position | Base weight |
| --- | --- | --- |
| `ability_cast` | `caster_x/y` → caster champion position → `x/y` | R: 2.4; other skills: 1.15 |
| `ability_hit` (champion target) | `x/y` → target/source champion | 0.5 + clamp(damage/250, 0, 2.0) + 0.45 if CC; minion/structure hits ignored |
| `basic_attack` (champion) | `target_x/y` → target/source champion | 0.55 + clamp(damage/400, 0, 0.7) + 0.15 crit |
| `basic_attack` (structure) | `target_x/y` → structure position | 0.85 + clamp(damage/250, 0, 1.0) |
| `basic_attack` (minion) | target/source position | 0.04 (near-noise) |
| `champion_killed` | `x/y` → victim frame position → killer position | 7.0 (+3.0 when flagged multikill) |
| `structure_destroyed` (tower) | `x/y` → structure frame position | outer 7.5, inner 9.5 |
| `structure_destroyed` (nexus) | `x/y` → nexus position | 16 |
| `objective_killed` | `x/y` | 8.5 |
| `nexus_exposed` | `x/y` → exposed team's nexus | 10 |
| `nexus_destroyed` | `x/y` → destroyed team's nexus | 20 |
| Generic / custom | `x/y` required | `importance` value |

- **Time weighting:** past events decay as `exp(-age / 0.85)` within the 2.0 s look-back;
  upcoming events within 0.75 s contribute `0.85 * max(0.35, 1 - 0.5 * lead/lookAhead)` so the
  camera anticipates fights/casts just before they happen.
- **Importance override:** any numeric `importance` field is added to the base weight (so custom
  event windows can boost a play without changing code).
- **Ignored events:** `match_start`, `wave_spawn`, `minion_kill`, `item_buy`, `champion_respawn`,
  recall/interrupt bookkeeping, coach calls and global phase events do not pull the camera.
- **Multikill:** kills by the same champion (`killer_kind === "champion"` or unspecified) within
  10 s are counted in time/seq order; a kill that is the second or later in that window is flagged
  `multikill` and gets priority 85 plus extra heat. Callers of `stepCamera` should include at
  least 10 s of past events for multikill detection; `computeCameraPath` does this automatically.

### 2.3 Candidate generation (scenes)

1. **Champion components:** living champions (sorted by id) are joined when within 9.0 u
   (`clusterLinkRadius`), forming connected components. Each component is a candidate with key
   `cluster:<sorted member ids>`.
2. **Event attachment:** each action event finds every component with at least one member within
   10.5 u (`eventAttachRadius`). The event attaches to the union of those components (key
   `cluster:<sorted union ids>`), so a spread fight linked by a cast/kill keeps **all**
   participants in one candidate. If no champion is near, an objective candidate
   `objective:<rounded x,y>` is created at the event position.
3. **Fallback:** if there are no living champions and no events, a single `idle:center`
   candidate frames the map center at `zoomMin`.

### 2.4 Scoring, centroid, bbox and zoom

For each candidate:

- **Weighted centroid:** member champion weights are `1 + min(1.5, championEventHeat * 0.25)`;
  an objective-only candidate uses event anchors weighted by event strength. The centroid is the
  weighted average position.
- **Look-ahead:** average tracked velocity of members × `lookAheadTime` (0.35 s), clamped to 2.0
  u and ignored below 0.25 u/s. The led point is the raw focus.
- **Participant bounding box:** max |x − focus| and |y − focus| over every member **and** every
  attached event anchor. Required visible width is
  `max(2 * fitPadding * maxDx, 2 * fitPadding * maxDy * aspect, mapWidth / zoomMax)` with
  `fitPadding = 1.35`; `rawZoom = mapWidth / requiredWidth`; clamp to `zoomMin..zoomMax`.
  Close 2–3 champion fights hit `zoomMax`; a spread 5v5 widens smoothly toward `zoomMin`.
- **Whole fights:** a boss is fought when it is alive, hurt and has a member within 8.5 u. For such a
  candidate, and for a mixed one of four or more, every member gets room for its art and name plate
  (1.5 u to each side, 3.5 u above, 0.8 u below; a boss 2.5 / 5 / 1.5). The zoom widens to hold that,
  down to `zoomMin`, and the focus moves only as far as needed; where the group cannot fit, the focus
  stays between its edges. The HUD cue then names the boss (`OBJECTIVE · TIDE SERPENT`).
- **Fog:** with a `team` set, enemies it cannot see are removed before anything else, and so are
  events at places it cannot see (tower and nexus news excepted) and casts of unseen enemies. A boss
  fight counts only where the team sees the pit. The sim worker builds both
  teams' rigs after it has sent the match; until a team's rig has arrived, the app shows the full map.
- **Score:**
  - presence `0.8 * memberCount`
  - mixed-team bonus `+2.2`
  - boss fight `+2.2` (see below)
  - engagement heat: for each opposite-team pair within 8.5 u, `2.4 * (1 - distance / 8.5)`
  - low-HP bonus `+0.2` per member at ≤35% HP
  - attached event heat (time-weighted sum from §2.2)
  - split-push bonus (below)
- **Quiet-phase split push:** `quiet = clamp(1 - maxActionHeat / 4.5, 0, 1)`, where
  `maxActionHeat = max(eventHeat + engagement)` over all candidates. A single-team candidate
  with members gets a bonus only when quiet > 0 and either it is near a living enemy structure
  (pressure = max `1 - distance/14`) or its job bias is high (`push`/`split`/`close`). Bonus =
  `quiet * splitPushWeight * (0.6*pressure + 0.8*isolation + 1.1*jobBias + 1.4*pressure*jobBias + 0.4)`
  where `isolation = clamp((nearestAllyDistance - 6)/10, 0, 1)` (1 if no allies outside) and job
  bias is the candidate's max job value (push/split 1.0, close 1.15, gank 0.35, defend 0.25,
  farm/group/other ≤0.2, recall/retreat 0). When a real fight starts, `maxActionHeat` exceeds 4.5,
  `quiet = 0`, and the split bonus disappears entirely.
- **Focus reason** classification priority: `nexus` (nexus event) → `multikill` → `objective`
  (tower destroyed) → `kill` → `objective` (boss fight, then structure basic-attack damage) → `fight` (mixed
  teams) → `split_push` (bonus > 0.75) → `cluster` (≥2 members) → `idle`.

### 2.5 Director decisions (hysteresis, cuts, snaps, smoothing)

1. **Major-event cut:** collect fresh major events (age ≤ `cutFreshness` 1.0 s or within
   `cutLead` 0.35 s ahead; not the already-handled event key and not older than the last cut
   event). Sort by priority (nexus 100 → nexus exposed 90 → multikill 85 → objective kill 75 → tower 70), latest
   time, seq, key. If a major event exists and `time - lastCutTime >= cutCooldown` (3.0 s), hard
   cut to that event's candidate: set `cut = true`, `urgent = true`, `transition = "cut"`,
   position and zoom to the new target immediately, reset dwell, record last cut time/key.
   On initialization (`prev === null`) the camera initializes at the best candidate without
   emitting a cut, while marking the freshest major event as handled so it is not recut next
   step.
2. **Held-scene tracking & hysteresis:** otherwise look for the previous focus candidate by
   `focusKey`; if the cluster gained/lost a member and the key vanished, match by **largest member
   overlap** with `prev.focusMembers` (ties by candidate comparator). If the held candidate still
   exists and differs from the scored best:
   - keep the held candidate while `prev.dwell < minDwell` (1.5 s) unless the challenger beats
     it by `urgentSwitchMargin` (3.0) — urgent switches still pan, not cut;
   - otherwise switch only if `best.score >= held.score + max(switchMargin 0.75, 0.15 * |held.score|)`.
   Deterministic tie-break when scores are within 1e-9: higher event heat, more members, then
   lexicographically smaller stable candidate key. Dwell increments while the same scene
   continues (including overlap-matched continuations) and resets on a switch/cut.
3. **Snap detection:** when not cutting, snap if: mode changed; time gap > 2.0 s or moved
   backward; raw target moved > 14 u from the previous raw target (`snapDistance`); or a living
   member of the selected candidate that was alive and not recalling in the previous track moved
   > 10 u (`teleportDistance`) between steps. Snap sets `snap = true`, `urgent = true`,
   `transition = "snap"`, position/zoom to the new target, bypassing easing.
4. **Normal pan/ease:** move toward the target with exponential alpha
   `1 - exp(-dt / 0.72)` capped to `maxPanSpeed * dt` (18 u/s); snap exactly to target when within
   1e-3 u. Zoom moves with `1 - exp(-dt / 0.55)` capped to `maxZoomRate * dt` (32/15 per s) and is
   clamped to `zoomMin..zoomMax`. Re-clamp the center with the new zoom. If movement is below
   tolerance, `transition = "hold"`; otherwise `"pan"`. `dt <= 0` holds the current frame.
5. **Initialization:** `prev === null` positions directly on the best candidate with
   `transition = "init"`, `cut = false`, `snap = false`, `urgent = false`, and no dwell.

`urgent` is `cut || snap`; renderers use it (plus `transition`) to decide whether to hold the old
framing until the boundary tick and then jump, versus interpolating between samples.

### 2.6 Determinism and cost

- All ids, events, candidates, components and tie-breaks are sorted with code-unit string compares.
- No `Math.random`, wall-clock time, locale comparison or object insertion order affects output.
- `tracking` is stored in the returned state (per champion position/velocity/flags) rather than
  mutated; each step returns a new object.
- Cost is O(champions² + events in window) per call; champions are at most 10. `computeCameraPath` uses a moving event-window index so it does not
  rescan the full event log each frame.

---

## 3. Public API (`apps/moba-exhibition/src/cameraPolicy.ts`)

Exported functions (deliberately small):

```ts
stepCamera(prev: CameraState | null, input: CameraInput, config?: Partial<CameraPolicyConfig>): CameraState
computeCameraPath(frames: readonly MobaFrame[], events: readonly MobaEvent[], config?: Partial<CameraPolicyConfig>): CameraState[]
cameraViewRect(state: Pick<CameraState, "mode" | "x" | "y" | "zoom">, config?: Partial<CameraPolicyConfig>): CameraViewRect
```

- **`stepCamera(prev, input, config?)`** — pure single step. Pass `null` first to initialize.
  `input` is `{ frame, events, time?, mode? }`; `events` can be a recent/upcoming window
  (include ≥ `multikillWindow` past seconds if multikill cuts matter). Mode resolution:
  `input.mode` → `config.mode` → `prev.mode` → default `"action"`.
- **`computeCameraPath(frames, events, config?)`** — deterministic replay path (one
  `CameraState` per frame). Internally sorts a time copy of events and feeds each frame a
  context slice covering `max(lookBack, cutFreshness, multikillWindow)` past + look-ahead/cut lead
  future, so it matches sequential `stepCamera` calls while staying linear-ish in frames.
- **`cameraViewRect(state, config?)`** — world-space visible rect for action mode
  (`width = mapWidth / zoom`, `height = width / aspect`, centered on `state.x/y`), or the full map
  rect in `"full"` mode.

Key exported types/consts: `MobaCameraMode` (`"action" | "full"`), `CameraFocusReason` (`"nexus"
| "multikill" | "objective" | "kill" | "fight" | "split_push" | "cluster" | "idle"`),
`CameraTransition` (`"init" | "cut" | "snap" | "pan" | "hold"`), `CameraPolicyConfig`,
`DEFAULT_CAMERA_POLICY`, `CameraInput`, `CameraTrack`, `CameraState`, `CameraViewRect`.

`CameraState` carries both raw targets and smoothed state: `x, y, zoom` (current), `targetX,
targetY, targetZoom` (raw desired this step), `focusKey`, `focusMembers`, `reason`, `score`,
`cut`, `snap`, `urgent`, `transition`, `dwell`, `sinceCut`, `mode`, `time`, `tick`, bookkeeping
(`lastCutTime`, `lastCutEventKey`, `lastCutEventTime`) and `tracking` (per-champion velocity
cache for look-ahead/teleport snap).

Important `DEFAULT_CAMERA_POLICY` values: map 64×64, aspect 1, zoom 8/3–62/15, pan τ 0.72 s,
max pan 18 u/s, zoom τ 0.55 s, max zoom rate 32/15 per s, look-back 2.0 s, look-ahead 0.75 s, event
decay 0.85 s, lead 0.35 s / max 2 u, cluster link 9 u, engagement 8.5 u, event attach 10.5 u,
fit padding 1.35, min dwell 1.5 s, switch margin 0.75 + 15%, urgent switch 3.0, cut cooldown
3.0 s, cut freshness 1.0 s, cut lead 0.35 s, multikill window 10 s, quiet threshold 4.5,
split weight 1.3, teleport 10 u, snap 14 u, max smooth dt 2.0 s, velocity τ 0.25 s, max actor
speed 20 u/s.

---

## 4. Wiring into `MobaStage` / HUD

The HUD/camera integration already present on this branch uses the adapter
`apps/moba-exhibition/src/cameraRig.ts`:

1. `buildCameraRig(frames, events, team)` calls `computeCameraPath` from `cameraPolicy.ts`, passing the HUD
   insets (and, under fog, the team), and snapshots `states` plus `cues` per replay frame.
2. `cameraRigViewAt(rig, t)` returns design-pixel `{ x, y, zoom }` (`toDesign`) at any
   clock time. It linearly interpolates between adjacent 10 Hz replay frames for smooth 60 fps
   motion, but when the next state has `urgent` / `cut` / `snap` / `transition === "cut" | "snap"`
   it holds the previous framing until the frame boundary and then steps instantly (no smearing
   across a cut).
3. `cameraRigCueAt(rig, t)` derives the HUD cue from `state.reason`, `targetX/Y` zone and
   members (lane/base/objective labels, plus zoom/urgency/cut/focusKey).
4. `MobaStage` calls `cameraRigViewAt` every frame and, while playing, follows it with
   `1 - exp(-10 * dt)`; pause, scrub and a mode change jump to it. `viewTransform`
   (`src/stage/stage.ts`, shared by the PixiJS stage and the HUD canvas) is
   `scale = W * view.zoom / 960` with translation `W/2 - view.x * scale`, `H/2 - view.y * scale` (clamped to the map).
   With the player table hidden the view moves back up.
   `Minimap` draws the viewport rectangle around the view center.

Direct integration without the adapter looks like:

```ts
// Memoize per replay result (pure + deterministic for scrubbing):
const states = computeCameraPath(frames, events, {
  mode: "action",
  mapWidth: MOBA_MAP.width,
  mapHeight: MOBA_MAP.height,
  // optional: zoomMax: 2.6
});

// At display time t, find previous/next replay frames (10 Hz) and interpolate:
// - use state.x, state.y, state.zoom in world units (or multiply by 960 / mapWidth for design px)
// - if the next state is urgent/cut/snap, hold previous framing until that frame's t, then cut
// - normal pan/zoom can be linearly interpolated between ticks
const view = { ...toDesign(state.x, state.y), zoom: state.zoom };
// 16:9 action mode, on a 2D canvas:
const scale = (W * view.zoom) / 960;
ctx.setTransform(scale, 0, 0, scale, W / 2 - view.x * scale, H / 2 - view.y * scale);
```

- **Full-map focus pointer:** call `stepCamera(prev, { frame, events, mode: "full" })` (or
  `computeCameraPath(..., { mode: "full" })`); leave the full-map transform untouched and draw a
  focus ring/pointer at `toDesign(state.x, state.y)`. Zoom is 1 and
  `cameraViewRect` returns the full map.
- **Tuning:** pass `Partial<CameraPolicyConfig>` to `computeCameraPath`/`stepCamera`. For example
  `{ zoomMin: 2.0, zoomMax: 2.6 }` gives a wider frame while retaining all scoring,
  hysteresis, cut and clamp logic; map dimensions are configurable for any future map size.
- **Scrub/pause stability:** because `computeCameraPath` is a pure function of frames + events,
  rebuilding for a seek or pause is byte-identical; don't maintain wall-clock smoothing state in
  React for replay playback.

---

## 5. Verification

```bash
npx vitest run tests/moba-camera-policy.test.ts
npx tsc --noEmit
```

`tests/moba-camera-policy.test.ts` covers: deterministic outputs and input-order independence;
stable tie-breaking; smooth velocity-limited non-jitter pan/hold; moderate-target easing without
snap; look-ahead direction and max lead; all-participant fight framing with bbox-fit zoom;
tight-vs-wide zoom adaptation and smoothed zoom within custom bounds; kill emphasis over a
quieter larger cluster; objective/tower damage weighting; quiet split-push weighting followed by
fight override; minimum dwell and switch-margin hysteresis; major-event cuts, no-recut,
cooldown and nexus priority; single kill vs multikill cut; cut bypassing min dwell; teleport snap;
map/viewport clamping at corners; full-map focus pointer mode; and empty/dead-frame fallback.

---

## 6. Sources

- Arqade — "How does the directed camera choose what to show?" (Dota 2):
  https://gaming.stackexchange.com/questions/122487/how-does-the-directed-camera-choose-what-to-show
- Dota 2 Wiki — Spectating / List of Console Commands (spectator modes, directed camera):
  https://dota2.fandom.com/wiki/Spectating ,
  https://dota2.fandom.com/wiki/List_of_Console_Commands
- Pimpmuckl — "Dota 2 Casting/Observing Tutorial + config How-To":
  https://pimpmuckl.wordpress.com/2016/04/29/castingobs-configtutorial/
- LoL Esports Broadcasting Guide:
  https://github.com/SolitudeRA/LoL-Esports-Broadcasting-Guide
- League Broadcast — features (directed/free/dolly camera, spline tracks, native jumps,
  automatic camera control, multi-view):
  https://leaguebroadcast.gg/features
- r/leagueoflegends — LCK observer wide-shot / slower-movement discussion:
  https://www.reddit.com/r/leagueoflegends/comments/8gqmi3/why_are_the_lck_observers_so_much_better_than/
- Joo, Lee, Chung, Kim — "Improving esports viewing experience through hierarchical scene
  detection and tracking", Scientific Reports 15:9803 (2025):
  https://pmc.ncbi.nlm.nih.gov/articles/PMC11928633/
- Joo, Lee, Bae, Kim — "Learning to automatically spectate games for Esports using object
  detection mechanism", Expert Systems with Applications 213:118979 (2023):
  https://www.sciencedirect.com/science/article/abs/pii/S0957417422019972
- Sher, Kempe-Cook, Cordova — "A Better Lens: Refining Esports Spectator Modes" (UCI Esports
  Conference 2018):
  https://static1.squarespace.com/static/5b18aa0955b02c1de94e4412/t/5c00582f032be444791e4635/1543526448989/SHER_KEMPE-COOK_CORDOVA_A+Better+Lens.pdf
- TPT Global — "Cinematic Live Sports Broadcasting Uses Film Techniques to Captivate Fans"
  (wide vs tight framing, space ahead of moving subject, stabilized pans):
  https://tptglobal.net/cinematic-live-sports-broadcasting-uses-film-techniques-to-captivate-fans/
- Adobe — "Camera shots and angles" (wide/master vs tight framing):
  https://www.adobe.com/creativecloud/video/production/cinematography/camera-shots-and-angles.html
- Stack Overflow — "Unity 2D Fighting Game Camera" (frame both fighters and zoom to keep both
  on screen):
  https://stackoverflow.com/questions/61821753/unity-2d-fighting-game-camera
- Unity Discussions — fighting-game camera framing:
  https://discussions.unity.com/t/fighting-game-camera/510000
- Local spectator quality harness context (`apps/moba-exhibition/docs/spectator-quality.md`):
  interest windows, kill visibility, cut churn, split-lane conflict metrics.
