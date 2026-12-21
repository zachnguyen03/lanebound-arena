# Map Scale, Jungle & Neutral Objectives — Design Spec

Scope: realistic map scale, jungle layout, neutral objectives, and objective cadence for the MOBA Exhibition.
Grounded in current branch code (`sim/moba/map.ts`, `navigation.ts`, `rules.ts`, `simulate.ts`, `MobaCanvas.tsx`) and the
v1 rules in `sim/moba/README.md`.

> **Implementation status:** this spec has now been implemented on the branch. The world is 64×64
> (`WORLD_SCALE` in `sim/moba/map.ts`, 128×128 nav grid), the action camera is adaptive 2.0–3.1×,
> unit art is drawn at 0.75× design scale, and the objective cadence layer (plating, First Bulwark,
> Aspects/Tidecall/Maelstrom, Colossus Banner waves, comeback safeguards, sudden-death respawn
> clamps and overtime) is live in `sim/moba`. Remaining art items are tracked by the Nano Banana
> prompt pack in `apps/moba-exhibition/assets-prompts/`.

Conventions:
- **64-space** = proposed final world coordinates (64×64 map). **48-space** = current coordinates (= 64-space × 0.75).
- 1 world unit (u) stays the same everywhere. Champion footprint stays **1.5 u**; hero movement speed, ranges, tower
  range and minion stats are **not** rescaled. Only map geometry grows (×4/3).
- `m` = elapsed match minutes; `t` = elapsed match seconds; `i` = 0-based spawn index of an epic monster.
- Monster/buff numbers are first-pass targets for a balance re-run (`lab/moba-balance.ts`), not final tuning.

---

## 1. Assessment: is 48×48 the right scale?

### 1.1 Measured baseline (current code)

| Fact | Current value | Source |
|---|---|---|
| Map | 48×48 u; fountain radius 4.8 | `map.ts` `MOBA_MAP` |
| Fountains / Nexuses | Blue (4.5, 43.5) / (8, 40); Red (43.5, 4.5) / (40, 8) | `map.ts` |
| Lane lengths | top 72.27, **mid 45.25**, bot 72.27 (sides = 1.60× mid) | `laneLength()` |
| Structure progress | outer `s=0.36`, inner `s=0.18` (red 0.614 / 0.794); HP: outer 2450/2550, inner 2850/2950, nexus 3400 | `map.ts` |
| Along-lane spacing | inner↔outer: mid 8.15, sides 13.01; outer↔enemy outer: mid 11.49, sides 18.36; nexus→inner: mid 8.15, sides 13.01 | derived from `s` |
| Champion speed (`ms`) | 2.60–2.94 u/s for the default lineup (base ×1.18; cap 5.2; Swift +0.12) | `rules.ts statsFor()` |
| Travel at 2.8 u/s | nexus→nexus: mid 16.2 s, sides 25.8 s; fountain→outer: mid 7.6 s, sides 10.3 s | derived |
| Tower range | 7.4 u = **15.4 % of map width**, 2.9 lane widths | `rules.ts` |
| Lane corridor / river / base | corridor radius 2.55 (lane 5.1 u = 3.4 champ diameters); river half-width 1.9 (3.8 u); base radius 5.2 | `navigation.ts` |
| Navigation | 96×96 grid @ 0.5 u; **everything** ≥0.75 from border is walkable except 10 obstacle ellipses; `zones` are metadata only | `navigation.ts getNavGrid()` |
| Camera | 960 design px map (20 px/u); full canvas 1536; 16:9 camera 1536×864 at 1.8× → viewport **26.67×15.0 u = 55.6 % of map width**; champion art 32 design px (≈1.6 u) | `MobaCanvas.tsx` |
| Rules clock | first wave 0:06, interval 26 s; pressure 16:00; sudden death 28:00 (`hardCap−240`); hard cap 32:00; recall 4 s; tower gold 200 team (40 each) + 70 XP each; passive 1.2 g/s, 0.8 XP/s; start gold 720 | `rules.ts`, `simulate.ts` |
| Death timer | `min(36, 6 + 1.4·level + min(10, t/180))` → 15.7 s @L5/8:00, 24.7 s @L10/14:00 | `simulate.ts` |
| Build cost | 5-item auto-buy builds total 3.4k–3.7k gold; XP to L10 = 3260; R unlocks at L5 (930 XP) | `rules.ts` |
| Baseline matches (seeds 1/2/7) | 19.6 / 17.9 / 16.5 min; first tower 7:25 / 2:08 / 5:18; nexus 19:34 / 17:52 / 16:32; avg `goldEarned` 8.9k / 7.9k / 7.3k; avg CS 170 / 156 / 141; all L10 by ~17 min | `simulateMoba` run |

### 1.2 Comparison to LoL / Dota 2 (order-of-magnitude, community-measured)

| Metric | LoL Summoner's Rift | Dota 2 | Current 48×48 | Proposed 64×64 |
|---|---|---|---|---|
| Champion "diameter" / map width | ~0.9–1.1 % | ~0.6–0.8 % | **3.1 %** (1.5/48) | **2.34 %** (1.5/64) |
| Champion diameters across map | ~90–110 | ~130–160 | 32 | 42.7 |
| Nexus-to-nexus distance (mid route) | ~20.5k u (wiki) | ~16k map | 45.25 u | 60.34 u |
| Mid lane travel, base MS | ~25–30 s | ~45–55 s | 15.4–17.4 s | 20.5–23.2 s |
| Side lane travel, base MS | ~33–40 s | ~55–70 s | 24.6–27.8 s | 32.8–37.1 s |
| Fountain → outer tower | ~15–22 s | ~25–35 s | 6.9–11.1 s | 9.3–14.8 s |
| Side-lane : mid-lane length | ~1.25–1.4 | ~1.2–1.3 | 1.60 | 1.60 (kept) |
| Tower range / map width | ~5–5.5 % | — | 15.4 % | 11.6 % |
| Lane width (champ diameters) | ~4–5 | ~4–6 | 3.4 | 4.5 |
| River width (champ diameters) | ~4–6 (plus pits) | varies | 2.5 | 3.4 |

**Verdict.** Time-to-cross is compressed to ~0.6–0.7× LoL, which is defensible for a 12–18 min exhibition (LoL matches
run 25–35 min). The real defect is **spatial**: the champion is 3–4× oversized relative to the map, tower range covers
15.4 % of map width, the 16:9 camera shows 56 % of the map, and the four jungle wedges have no room for 6 camps per side
outside lane corridors, tower ranges, and existing rocks (max clearance pockets in 48-space are only ~3.4 u, and red-side
mirrors of blue pockets collide with existing obstacles).

### 1.3 Recommendation: expand geometry to 64×64 (×4/3), keep entities unit-sized

Keep champion footprint 1.5 u, movement speeds, ability ranges, tower range and minion stats at current absolute values.
Multiply **all map geometry** (lane splines, structure `s`-sampling space, fountains, nexus, corridors, river, base radii,
obstacles, zones) by **4/3** via one exported `WORLD_SCALE = 4/3` at the data boundary in `map.ts`/`navigation.ts`.
Effect: the world grows 33 % in every direction (+78 % area) while units keep their size — i.e. the map is 33 % larger
measured in champion/range units, which is exactly the "feels bigger" lever, without touching AI, tower `s`-values, or
terrain art calibration.

| Option | Change | Result | Impact | Verdict |
|---|---|---|---|---|
| A. Keep 48, presentation-only | zoom 2.4×, art 0.75× | champion 2.34 % visually, camera 41.7 %, lanes/camps unchanged | zero sim risk, but no room for 6 camps/side at ≥6 u spacing; travel unchanged | Rejected as insufficient |
| B. 56×56 (×7/6 geometry) | mid 52.8, sides 84.3; 112×112 nav | champion 2.68 %; +36 % area | still cramped jungle; non-round nav | Rejected |
| **C. 64×64 (×4/3 geometry, entities unchanged)** | **mid 60.34, sides 96.36; 128×128 nav** | **champion 2.34 %; +78 % area; travel +33 %** | centralized in `map.ts`/`navigation.ts`; one balance re-run | **Recommended** |
| D. 96+ LoL-absolute with rescaled entities | full rescale | exact LoL ratios | breaks timing vs 12–18 min match, huge churn | Rejected for this branch |

### 1.4 Target numbers after ×4/3 geometry scale

- **Map**: 64×64, fountain radius 6.4; fountains blue (6.0, 58.0), red (58.0, 6.0); nexuses blue (10.67, 53.33), red (53.33, 10.67).
- **Lane lengths** (sides = 1.597× mid, unchanged ratio to preserve `s`-towers and terrain alignment): top/bot **96.36**, mid **60.34**.
- **Structure positions 64-space** (s unchanged: outer .36, inner .18):

| Blue structure | (x, y) | Red mirror | (x, y) |
|---|---|---|---|
| top inner | (6.17, 36.73) | top inner | (36.78, 5.33) |
| top outer | (5.33, 19.43) | top outer | (19.44, 5.33) |
| mid inner | (18.35, 45.65) | mid inner | (44.54, 19.46) |
| mid outer | (26.03, 37.97) | mid outer | (36.86, 27.14) |
| bot inner | (27.27, 57.83) | bot inner | (58.67, 27.22) |
| bot outer | (44.57, 58.67) | bot outer | (58.67, 44.56) |
| nexus | (10.67, 53.33) | nexus | (53.33, 10.67) |

- **Along-lane spacing**: inner↔outer 10.86 (mid) / 17.34 (sides); outer↔enemy outer 15.33 (mid) / 24.48 (sides); nexus→inner 10.86 (mid) / 17.34 (sides). Straight-line mid outer↔outer = 15.33; side outer↔outer = 19.94 (folded corner).
- **Travel times** (ms 2.60–2.94; nominal 2.8):

| From → to | at 2.8 u/s | range across lineup ms |
|---|---|---|
| Fountain → own nexus | 2.4 s | 2.2–2.5 s |
| Fountain → mid outer | 10.1 s | 9.3–10.9 s |
| Fountain → side outer | 13.8 s | 13.1–14.8 s |
| Nexus → nexus, mid | 21.5 s | 20.5–23.2 s |
| Nexus → nexus, top/bot | 34.4 s | 32.8–37.1 s |
| Mid center → either pit | 5.7 s | — |
| Pit ↔ pit (river run) | 11.4 s | — |

  Reset loop = 4 s recall + 10–14 s walk out ≈ 14–18 s (snappy vs LoL's ~28–33 s, intentional for exhibition pace).
- **Waves**: first wave 0:06, every 26 s (unchanged). Waves meet mid ~0:15, sides ~0:20; an unopposed wave reaches the enemy outer tower ~0:17 (mid) / ~0:23 (sides). Full lane traversal by minions: mid 17–20 s, sides 27–32 s.
- **Tower range** stays 7.4 u (11.6 % of map width; 1.46× inner↔outer mid spacing → no overlapping tower coverage). Lane corridor radius 3.4 (lane 6.8 u = 4.5 champ diameters); river half-width 2.53 (5.07 u = 3.4 champ diameters); base radius 6.93. Tower/nexus footprint radii stay 0.85 / 1.7 (champion-relative readability unchanged).
- **Camera & art scale** (renderer is design-space; world size changes `PX = 960/width` from 20 → 15 design px/u):

| Setting | Now | Proposed | Why |
|---|---|---|---|
| `CAMERA_ZOOM` (16:9) | 1.8 | **2.4** | Same 26.67×15.0 u viewport as today → now 41.7 % of map width (was 55.6 %); world-per-screen unchanged |
| Champion/minion/tower art scale | 32 design px | **24 design px (×0.75 `UNIT_SCALE`)** | Keeps camera-mode on-screen token size identical (24×3.84 = 92 backing px vs 32×2.88 = 92); world-true 1.5 u = 22.5 design px, same ~6 % visual slack as today |
| Full-map champion size | 3.3 % of 960 design | **2.5 %** (24 px) | Map reads 33 % larger & less cramped; 1024 CSS token ≈ 25.6 px (still readable) |
| Camera CSS/backing | 1536×864, scale 2.88 | 1536×864, scale 3.84 | Same canvas; champions stay ~70 CSS px tall at 1175×660 cap |
| Camera snap threshold | `d > 240` design px | **`d > 180`** design px | 240 > half of the new 400-px-wide viewport; snap feels late on lane swaps |
| Full-map terrain | 960 design, `TERRAIN_SCALE 1.112` | unchanged | Uniform normalized geometry keeps painted lanes/river/bases aligned |

### 1.5 Migration impact (preserve coordinates via one scale factor)

- **One source of truth**: add `WORLD_SCALE = 4/3` and keep authored 48-space literals in `map.ts`/`navigation.ts`; scale coordinates and lengths at export (`lanePoint`, `laneLength`, `projectToLane`, `closestLanePoint`, `FOUNTAIN`, `NEXUS_POS`, `MAP_DEF` outputs, `MOBA_MAP_DEF` obstacles/zones/river/radii, `structurePositions()`). Modules outside `map.ts`/`navigation.ts` only ever see 64-space. New `getNavGrid()` then auto-builds **128×128** (16,384 cells, 0.5 u) — trivial for the existing A*.
- **Untouched by design**: structure `s` values and tiers, lane topology, AI lane math (`s`-based), tower/minion/ability/hero stats, wave schedule, XP table, item table, recall, pressure/sudden-death/hard-cap clocks, terrain image & calibration.
- **Re-literal audit** (must derive from `MOBA_MAP`/constants): `sim/moba/ai/anchors.ts` fallback `24` → map center 32; `MobaCanvas.tsx` lane labels (24/2.35, 23.1/20.1, 24/46.2), nav-debug caption (`96×96` → `128×128`), `CAMERA_ZOOM`, `d > 240`; `champ-visuals.ts` model/VFX `UNIT_SCALE` and hard-coded design-px radii; `App.tsx` button copy/tooltip (`16:9 · 1.8×` → `2.4×`); `tests/moba-exhibition.test.ts` grid expectations (96→128); `sim/moba/README.md` facts (separate doc pass).
- **Balance deltas to expect** (intentional, verify in lab): lane crossings +33 % slower; tower range & ability ranges cover 25 % less of the map/lane width (ranged champs no longer cover the full lane; corridor 6.8 u vs max basic range 6.25 u); cooldown/recall relative value rises; camps/objectives add gold/XP that must be offset by the pacing rules in §4–§5. Keep hero `ms` unchanged so objective cadence (§4) holds.
- **Rejected shortcut**: changing only presentation (zoom/art) leaves no room for camps and no travel-time realism. **Optional phase-2**: reshape top/bot splines to lower the 1.60 lane ratio toward ~1.4 (requires re-checking tower `s`-visuals and AI anchors; not needed for a first pass).

---

## 2. Jungle layout

### 2.1 Layout principles

- 4 jungle wedges between lanes and river: **blue top-side** (west, between top lane and mid, blue river side), **blue bot-side** (south-east, between mid and bot), **red top-side** (north-east, between top and mid), **red bot-side** (east, between mid and bot). River runs NW→SE along `y = x` from (10.67, 10.67) to (53.33, 53.33); mid lane crosses it at (32, 32).
- **6 camps per side = 12 camps total** (LoL-like count; Dota's ~2× is too many for 5v5 exhibition pace/AI). Each side has one of every type: 2 major buff camps, 4 minor camps → **24 camp monsters** + **2 river driftlings** = 26 neutral actors.
- Red camps sit in actual red-side clearings (obstacles are only approximately symmetric today); the two sides carry the identical camp-type multiset and comparable clear lengths (blue 87.3 u vs red 83.5 u raw route). All coordinates below are validated against the ×4/3-scaled obstacle/lane/tower geometry.
- No new obstacles are required: existing rocks act as camp/pit walls (clearance column gives free radius in 64-space). Painted terrain stays the visual layer; camps/pits render as simulation markers until the art pass.

### 2.2 Camp table (coordinates are 64-space; `48-space = ×0.75`)

| # | Camp id | Type / role | Pos (64) | Pos (48) | Free radius¹ | Monsters (HP / ATK) | First spawn | Respawn | Gold (total) | XP (total) | Reward |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `blue:top:tideheart` | **Tideheart Warden** (major buff) | (16.7, 35.3) | (12.5, 26.5) | 4.5 | 1 (1100 / 48) | 0:40 | 150 s | 125 | 140 | Tideheart buff §2.4, 120 s |
| 2 | `blue:top:bogtoad` | Bogtoad (minor solo) | (13.3, 23.3) | (10.0, 17.5) | 4.3 | 1 (650 / 34) | 0:40 | 90 s | 80 | 95 | — |
| 3 | `blue:top:mistfins` | Mistfin pack (minor ×3) | (22.0, 34.0) | (16.5, 25.5) | 2.3 | alpha 380/26, 2× 220/14 | 0:40 | 90 s | 30 + 2×22 = 74 | 30 + 2×22 = 74 | — |
| 4 | `blue:bot:emberhorn` | **Emberhorn Stag** (major buff) | (29.3, 46.7) | (22.0, 35.0) | 5.1 | 1 (1150 / 52) | 0:40 | 150 s | 125 | 140 | Emberbrand buff §2.4, 120 s |
| 5 | `blue:bot:quillraptors` | Quill Raptors (minor ×4) | (32.7, 41.3) | (24.5, 31.0) | 3.5 | alpha 400/24, 3× 240/15 | 0:40 | 90 s | 34 + 3×17 = 85 | 30 + 3×20 = 90 | — |
| 6 | `blue:bot:shellkrugs` | Shell Krugs (minor ×2) | (24.0, 50.0) | (18.0, 37.5) | 3.7 | 540/36, 300/20 | 0:40 | 90 s | 54 + 28 = 82 | 52 + 28 = 80 | — |
| 7 | `red:top:emberhorn` | **Emberhorn Stag** (major buff) | (31.5, 22.0) | (23.6, 16.5) | 3.9 | 1 (1150 / 52) | 0:40 | 150 s | 125 | 140 | Emberbrand buff §2.4, 120 s |
| 8 | `red:top:quillraptors` | Quill Raptors (minor ×4) | (26.5, 18.5) | (19.9, 13.9) | 3.1 | alpha 400/24, 3× 240/15 | 0:40 | 90 s | 85 | 90 | — |
| 9 | `red:top:shellkrugs` | Shell Krugs (minor ×2) | (40.5, 13.0) | (30.4, 9.8) | 3.9 | 540/36, 300/20 | 0:40 | 90 s | 82 | 80 | — |
| a | `red:bot:tideheart` | **Tideheart Warden** (major buff) | (50.0, 25.5) | (37.5, 19.1) | 4.7 | 1 (1100 / 48) | 0:40 | 150 s | 125 | 140 | Tideheart buff §2.4, 120 s |
| b | `red:bot:mistfins` | Mistfin pack (minor ×3) | (43.5, 32.5) | (32.6, 24.4) | 4.9 | alpha 380/26, 2× 220/14 | 0:40 | 90 s | 74 | 74 | — |
| c | `red:bot:bogtoad` | Bogtoad (minor solo) | (46.5, 38.0) | (34.9, 28.5) | 3.5 | 1 (650 / 34) | 0:40 | 90 s | 80 | 95 | — |
| d | `river:nw:driftling` | River Driftling | (15.5, 15.5) | (11.6, 11.6) | 2.7 | 1 (480 / 28) | 1:30 | 120 s | 50 | 65 | Riptide Rune §3.3 |
| D | `river:se:driftling` | River Driftling | (48.5, 48.5) | (36.4, 36.4) | 3.6 | 1 (480 / 28) | 1:30 | 120 s | 50 | 65 | Riptide Rune §3.3 |

¹ Free radius = minimum distance (64-space) from camp center to nearest obstacle ellipse, lane corridor edge (3.4 from centerline), river edge (2.53 from centerline) and base circle; all are walkable today at their 48-space equivalents and remain walkable after scaling. Per-side full clear = **571 gold / 619 XP** (125+80+74+125+85+82 = 571 g; 140+95+74+140+90+80 = 619 XP). Nearest-tower distances: all camps are 5.7–13.5 u from the nearest tower (Mistfins sits just inside blue mid outer range 7.4; the two pits are 15.4 u from the nearest outer tower).
The `blue:`/`red:` prefixes are location names (river side), not ownership; all jungle monsters are neutral.

### 2.3 Schematic (x → right, y → down; each character = 2 y-units)

```text
   0       1       2       3       4       5       6       7
00
04             -------o----------------o--------------
06          ----                                      -      f
08       --~~                                          -
10      --   ~~                                        :R..
12      -      ~~                          9         ::    ...
14      -        ~d                                ::        .
16      -          ~~                            ::          .
18      o            ~~      8                 o:            .
20      -              V~                    ::              .
22      -       2        ~~       7        ::                .
24      -                  ~~            ::          a       .
26      -                    ~~        o:                    o
28      -                      ~~    ::                      .
30      -                        ~~::                        .
32      -                        ::~~         b              .
34      --         1     3     ::    ~~                      .
36       o                   o:        ~~                    .
38       -                 ::            ~~      c           .
40       -               ::        5       ~~                .
42       --            ::                    ~X              .
44        -          o:                        ~~            o
46         -       ::           4                ~~          .
48         --    ::                                D~        .
50          -- ::          6                         ~~     ..
52           B..                                       ~~  ..
54             ......                                    ~~.
56                   .........o..                       .. ~~
58       F                      ...............o.........    ~~
60                                                             ~~
62                                                               ~~
```

Legend: `-` top lane, `:` mid lane, `.` bot lane, `~` river; `B`/`R` blue/red nexus, `F`/`f` fountains, `o` towers;
`V` Colossus Vault (20.7, 20.7), `X` Tidewraith Basin (43.3, 43.3), `d`/`D` driftlings; `1–6` blue camps, `7–c` red camps
(see table). Cross-check in 48-space: `V`=(15.5,15.5), `X`=(32.5,32.5), `d`=(11.6,11.6), `D`=(36.4,36.4).

### 2.4 Camp rules & buffs

- **Spawning**: all 12 camps spawn at **0:40**; driftlings at **1:30**. Respawn countdown starts when the last monster of a camp dies: minor **90 s**, major buff **150 s**, driftling **120 s**. A camp spawns only when empty (no overlap); if a camp is never cleared, no second copy spawns.
- **Scaling**: camp monster stats scale so camps stay relevant but not stronger than lanes: `HP × (1 + 0.03·m)`, `ATK × (1 + 0.02·m)`, `gold × 1`, `XP × (1 + 0.015·m)`, `m` capped at 28. Respawned camps spawn at 100 % HP. Buffs do not scale.
- **Rewards**: last-hit **gold** to the killing champion (`goldValue` per monster, same pattern as minions); **XP** split evenly among allied champions within **8 u** of the camp at the killing blow (if none, to the killer). Buff/objective rewards use the team attribution rules in §3.4.
- **Aggro**: neutral monsters are not team-owned. Aggro radius **4.2 u** around the camp anchor; a monster attacks the nearest enemy champion in radius (pack members focus the champion who damaged the pack last; champion attackers preferred over minions). Camp aggro never chains to another camp (min camp spacing 6.1 u > 4.2).
- **Leash/reset**: if the target is dragged more than **5.5 u** from the camp anchor, or all attackers die/leave aggro for **5 s**, every monster in the camp evades: +150 % MS back to anchor, immune while returning, heals to 100 % within 2 s, clears damage credit. No gold/XP/buff on reset. Camp center stays within 2.5 u of anchor during a fight.
- **Clear speed targets** (validated in lab): minor solo 6–9 s, minor pack 7–10 s, major buff 10–14 s, driftling 4–6 s for a level-appropriate champion. XP check: first clear 619 XP + passive ≈ L4 at ~2:20; L5/R unlock ~3:30–4:00.

**Buff definitions** (implement as timed champion modifiers applied after items in `statsFor`/`economy.ts`; all percentages multiplicative on final stats, additive buffs are flat):

| Buff | Source | Duration | Effect (concrete) |
|---|---|---|---|
| **Tideheart** | Tideheart Warden | 120 s (refreshed) | `cdr +0.12` (cap 0.40), `pow +18`, `regen +4.0/s`. Non-stackable; a new clear refreshes. |
| **Emberbrand** | Emberhorn Stag | 120 s (refreshed) | `atk ×1.14`, `ms +0.20` (still subject to 5.2 cap), +10 % damage to structures. Non-stackable. |
| **Riptide Rune** | Driftling | 5 s / instant | Instant: heal 10 % max HP; 5 s `ms ×1.25`. |

Note: existing `ms` values are already post-`×1.18`; grant `ms` buffs as flat additions to keep them predictable across items.

### 2.5 Route efficiency (blue shown; red mirrors with top/bot swapped)

| Route | Order (leg distance in 64-space) | Path total | Travel @2.8 | Clear + travel end | Typical follow-up |
|---|---|---|---|---|---|
| **A. Bot-side Emberhorn start (recommended for blue)** | Fountain → **4 Emberhorn** (25.9) → **5 Quillraptors** (6.4) → **6 Shellkrugs** (12.3) → **1 Tideheart** (16.4) → **2 Bogtoad** (12.5) → **3 Mistfins** (13.8) | 87.3 u | 31.2 s | finish ≈ **2:10–2:25**, 571 g, L4 | Ends near mid/top: gank mid/top, or recall (~2:30) and path bot-side to arrive at Tidewraith Basin (from Emberhorn 5.1 s) for **4:00** |
| **B. Top-side Tideheart start** | Fountain → **1** (25.1) → **3** (5.5) → **2** (13.8) → **4** (28.3) → **5** (6.4) → **6** (12.3) | 91.4 u | 32.6 s | finish ≈ 2:15–2:30, 571 g, L4 | Ends bot-side near Tidewraith Basin; slightly longer cross-map leg (28.3) |
| **Red mirror (recommended: top-side Emberhorn)** | Fountain (58,6) → **7** (30.9) → **8** (6.1) → **9** (15.0) → **a** (15.7) → **b** (9.6) → **c** (6.2) | 83.5 u | 29.8 s | finish ≈ 2:10–2:25 | Ends mid/river side for 4:00 Tidewraith |

- First camp arrival at 0:40: blue fountain→Emberhorn 9.2 s, →Tideheart 9.0 s; red fountain→Emberhorn 11.0 s, →Tideheart 10.5 s (leave fountain at ~0:30; no need to change starting gold or spawn timing).
- **Ordering logic** (for AI `jungle` role and for docs): prefer the major buff whose buff is not currently held; then the nearest minor camp with `respawnAt <= now`; driftling only if within 8 u of the river and no epic is spawning within 20 s; bank/recall when `hp < 35 %` or next camp is across the map and an epic spawns within 30 s. Clear both camps in one quadrant before crossing; buff respawns at 150 s make a full-clear loop self-sustaining (~2.9 min cycle → ~200 g/min + 72 passive, comparable to lane farm, plus driftlings/objectives).
- **Gank geometry**: Bogtoad/Tideheart are 4.6–5.1 u from the nearest lane corridor edge (≈ 1.7–1.8 s to the lane), Mistfins/Quillraptors are 2.3–3.7 u from the mid/bot corridor (≈ 1 s), Shellkrugs/Emberhorn are 3.7–5.1 u off the lane. River entry from Quillraptors/Emberhorn is 3.5–4.2 u, while Tideheart is a deeper 10.6 u inland — safer to farm, slower to contest. Camps are close enough for ganks but outside corridor-width brawls.
- **Visual footprint**: each camp renders a 3.2 u-diameter ground ring (spawn/timer state: filled = alive with HP pips for monsters, outlined dashed = respawning, empty = cleared with countdown on minimap) at its anchor; monsters use ~0.8–1.2 u diameter silhouettes (alpha/elite larger, buff Warden/Stag 1.6 u with a team-agnostic gold accent ring). Driftlings are 0.9 u with a river-blue ring. No new terrain art required; existing rock ellipses frame the clearings.

---

## 3. Neutral objectives

All epic monsters are neutral `monster` actors anchored at a pit, targetable by champions (abilities allowed, unlike structures), use the shared mitigation curve (`pres`/`mres`), and cannot leave the pit. Names are Lanebound-flavored.

### 3.1 Tidewraith — SE river half, **Tidewraith Basin** (43.3, 43.3), pit radius 4.2 u

Dragon-equivalent: stacking permanent team buffs + soul-like capstone. Basin sits 15.4 u from both bot outer towers, 16.0 u from mid center, 14.4 u (5.1 s) from blue Emberhorn. A scaled backdrop rock sits on the outer SE rim; the fighting arc is open toward mid/river.

| Property | Value |
|---|---|
| First spawn | **4:00 (240 s)**; announced at 3:30 |
| Respawn after kill | **3:30 (210 s)** |
| HP | `3800 + 260·i` (i = 0,1,2,…: 3800, 4060, 4320, 4580, 4840, 5100, 5360, 5620) |
| ATK | `110 + 12·i`, every 1.2 s, range 5.5 u, targets nearest enemy champion in pit (minions only if no champion) |
| AoE (every 3rd attack) | `70 + 10·i` to all enemy champions within 4.5 u of Tidewraith |
| Defenses | `pres = 40 + 8·i`, `mres = 40` (≈ 71 % of raw damage taken at i=0) |
| Movement / leash | 2.2 u/s inside pit; never leaves 5.0 u of pit center; resets (full HP, center, clears credit) if no attacker in 6.5 u for 5 s |
| Team reward on kill | Killing team: **+100 gold each (500 team)**, **+120 XP each**, +1 Tide Aspect; trailing team gold scaling §3.5 |
| Respawn cap | `i` capped at 7 for HP/ATK formulas (overtime safety) |

**Tide Aspects** — fixed deterministic cycle per team (no RNG), each stacks permanently when earned (per-player stat modifiers):

| Team's Tidewraith kill # | Aspect | Permanent effect |
|---|---|---|
| 1st | **Riptide** | `atk ×1.10`, `pow ×1.10` |
| 2nd | **Emberflow** | `as ×1.12`, +10 % damage to structures |
| 3rd | **Mistveil** | `hp +220`, `regen +3.0/s` |
| 4th | **Quakeheart** → unlocks **Tidecall** | `pres +12`, `mres +12`, `hp ×1.08`; then Tidecall below |

- **Tidecall (soul capstone)**: on owning all 4 Aspects, the team gains permanent **Tidebound**: `atk ×1.15`, `pow ×1.15`, `hp ×1.15`, `as ×1.10`, `ms +0.25`, `cdr +0.10`. Single permanent team buff; emitted once (`tidecall_claimed`).
- **Maelstrom (post-soul / Elder-like)**: once a team has Tidecall, further Tidewraith kills no longer grant Aspects; instead the killing team gets **Maelstrom** for **90 s**: `atk ×1.15`, `pow ×1.15`, `as ×1.15`, `ms +0.30`. If the *other* team (without Tidecall) kills a post-soul Tidewraith, it still progresses its own Aspect cycle normally.
- **Cadence check**: with 4:00 first spawn and 3:30 respawn, kills at ~4:40 / 8:10 / 11:40 / 15:20 make Tidecall achievable at soul point just before the 16:00 pressure clock for a dominant team; typical split games see 2–3 kills per team and no soul.

### 3.2 Harbor Colossus — NW river half, **Colossus Vault** (20.7, 20.7), pit radius 4.2 u

Baron-equivalent: timed team buff + minion empowerment + gold, gated so it accelerates closing without permanent snowball.

| Property | Value |
|---|---|
| First spawn | **10:00 (600 s)**; announced at 9:30 |
| Respawn after kill | **5:00 (300 s)** |
| HP | `7000 + 400·i` (7000, 7400, 7800, 8200, …; i capped at 7) — takes **50 % reduced damage from minions** |
| ATK | `150 + 10·i`, every 1.5 s, range 6.0 u, nearest enemy champion |
| Special (every 2nd attack, 3.0 s) | **Tidal Slam**: `100 + 10·i` to all enemy champions within 5.0 u and 30 % slow for 1.5 s |
| Defenses | `pres = 60 + 10·i`, `mres = 50` (≈ 62.5 % raw damage taken at i=0) |
| Movement / leash | 1.6 u/s inside pit, never beyond 5.0 u of center; resets if no attacker in 7.0 u for 5 s |
| Team reward on kill | Killing team: **+150 gold each (750 team)**, **+200 XP each**, **Colossus Banner** |

**Colossus Banner** (killing team):
- **Stat buff**: **120 s** (`150 s` if the killing team was trailing at kill time: behind by ≥ 1 tower or ≥ 4,000 team gold) — `atk ×1.18`, `pow ×1.18`, `ms +0.25`, +20 % damage to structures. Refreshes on a new kill (never stacks); **halved offensive bonus** (`atk/pow ×1.09`) if the team already holds Tidecall (anti-win-more).
- **Bannerbearer minions**: for the next **2 waves spawned while Banner is active** (cap 2 waves even if duration is 150 s), each team-lane wave adds one **Bannerbearer** minion (per team, per lane) alongside the existing composition: melee-type, `HP 900`, `ATK 55`, `range 1.6`, `speed 3.8`, `gold 25`, `XP 25`, takes 30 % less damage from structures. Bannerbearers stack additively with pressure super minions / broken-inner supers (existing wave rules unchanged).
- **Pit geometry**: 16.0 u from mid center, 5.7 s from mid lane, 15.4 u from both top outer towers; scaled rock-nw-1 sits 3.5 u outside the pit ring as backdrop (open arc toward mid/river).

### 3.3 River Driftlings

Two river pickups at (15.5, 15.5) and (48.5, 48.5), symmetric about center on the river centerline. Spawn **1:30 (90 s)**, respawn **120 s** after kill. `HP 480`, `ATK 28`, no scaling. Kill: **50 gold** (last hit) + **65 XP** + **Riptide Rune**: instant heal 10 % max HP and `ms ×1.25` for 5 s. Purpose: early river skirmish anchor before Tidewraith (4:00) and a small risk/reward for roaming mid/jungle; never spawns inside a pit (7.4 u from the nearest pit, 8.8 u from center).

### 3.4 Contest, attribution, reset and event contract

- **Team attribution**: killing team = team of the champion recorded as last hitter on the epic monster (`lastHitBy`); if that champion is dead or credit expired (> 10 s), use the team with the most champion damage to it in the last 10 s. Deterministic; no RNG. All 5 team champions receive team gold/XP/buffs even while dead (same convention as tower gold today).
- **Contest rule**: epic monsters ignore minions for targeting and only reset when no *champion* attacker has been within leash + 1 u for 5 s (so a team cannot "reset" by dying one by one; the last survivor can still pull reset). No execute/reset at low HP.
- **Spawn/engage**: first champion damage after spawn emits `epic_engaged` (camera/UI signal). Spawn does not pause waves, camps, or AI.
- **Events** (snake_case, consistent with existing `MobaEvent`): `camp_cleared {camp_id, team, next_at}`; `driftling_killed {camp_id, killer_id, team}`; `epic_spawn {objective, spawn_index, x, y, next_at}` (also used for pre-spawn 30 s warning? no — warnings are HUD-derived from `next_at`); `epic_engaged {objective, team, spawn_index}`; `epic_reset {objective, spawn_index}`; `epic_killed {objective, team, killer_id, spawn_index, aspects?, tidecall?, maelstrom_until?, banner_until?, x, y}`; `tidecall_claimed {team}`; `banner_granted {team, until, waves}`; `buff_granted {unit_id, buff, until}`; `plate_destroyed {structure_id, team, plates_left, gold}`; `first_tower_bonus {team, structure_id}`.

### 3.5 Anti-snowball / comeback safeguards

| # | Rule | Formula / value |
|---|---|---|
| 1 | Early tower fortification | Champions deal **−25 %** damage to outer towers for `t < 5:00` (plates cannot be farmed pre-5:00); plating expires at **12:00** |
| 2 | Objective catch-up gold | Tidewraith kill gold to each player `100 × (1 + 0.25 × max(0, opponentAspects − ownAspects))`, capped at ×1.5 |
| 3 | Aspect catch-up ("Undertow") | If `ownAspects + 2 ≤ opponentAspects` at kill time, the killing team advances the Aspect cycle **twice** (one bonus aspect). A team can never reach Tidecall in fewer than **3** Tidewraith kills. Bonus aspect counts toward the cap. |
| 4 | Tidecall stops scaling | After soul, further kills only give 90 s Maelstrom; no permanent stacking. Banner offensive stats are halved for a team holding Tidecall. |
| 5 | Trailing Banner | Trailing team (≥1 tower or ≥4,000 team gold behind at kill time) gets **150 s** Banner instead of 120 s |
| 6 | Shutdown / bounty gold | Champion kill gold = `250 + shutdown`, `shutdown = min(350, 100 × floor(max(0, victim.goldEarned − killer.goldEarned) / 500))`; +50 % of victim's positive kill-streak bounty beyond 2 kills (`min(300, 75 × (streak − 2))`). Assist gold stays 70 (existing). |
| 7 | Hard-cap score includes objectives | `teamStructureScore` adds `+100 × tideAspects[team] + 250 × colossusKills[team]` (existing structures + `0.04 × goldEarned` unchanged; 1 tower ≈ 600–900 points, so objectives are a tiebreak, not a win button) |

### 3.6 Integration with the existing clock (pressure 16:00, sudden death 28:00, hard cap 32:00)

- **0:00–10:00** — camps, driftlings, Tidewraith cadence, plating; Colossus absent so early leads convert only through towers/plates (cash-out window closed at 12:00).
- **10:00–16:00** — Colossus spawns (first kill ~10:00–10:50; 2nd respawn ~15:30–16:00). Banner waves + Tidewraith soul point create the mid-game climax immediately before pressure.
- **16:00 (960 s, existing `pressureT`) — Pressure Clock**: unchanged trigger (`pressure_start`); every wave gains 1 super minion and minion structure multiplier starts at `0.82 + 0.45 = 1.27` then ramps `+0.12/min` capped at `+1.0` extra (existing). Banner waves stack additively with pressure waves. If Colossus is alive at 16:00, nothing special is needed — pressure waves already force lane responses while Colossus stays a contest option.
- **28:00 (1680 s = `hardCap − 240`, existing sudden death) — Sudden Death**: both nexuses exposed (`nexus_exposed` with reason `sudden_death`); **all pending camp/driftling/epic respawn deadlines clamp to `t ≤ 1680 + 60`** so a dead game gets one final round of fights.
- **30:00 (1800 s) — Overtime**: any dead Tidewraith/Colossus is forced alive immediately (spawn index continues; +35 % damage taken for the rest of the match) so sudden death has an objective amplifier before the cap.
- **32:00 (1920 s, existing `hardCap`) — Hard Cap**: `resolveHardCap()` unchanged except the objective weights in §3.5 #7; ties remain draws.

---

## 4. Objectives cadence & match timeline

### 4.1 Towers: plating, fortification, first-tower bonus

Tower HP, ranges, targeting and `towerGold = 200` team total (40 each, split 5 ways as today) + 70 XP each all stay. New layers:

| Layer | Rule |
|---|---|
| **Bulwark Plating** (outer towers only) | 4 plates per outer tower. Plate `k = 1..4` falls when remaining HP fraction crosses `1 − 0.12k` → **88 %, 76 %, 64 %, 52 %** (plates cover the top 48 % HP; no damage reduction, no HP change). Each plate once: **60 team gold** split evenly among attacking champions within 8 u (min 1) + **25 XP** to each of those champions. Emits `plate_destroyed`. Plating is **disabled at t ≥ 12:00 (720 s)**: remaining plates vanish, tower keeps current HP, no gold. |
| **Outer Fortification** | `t < 5:00 (300 s)`: champion damage to outer towers ×0.75 (minion damage unchanged). Emits nothing; HUD shows a shield pip. |
| **First Bulwark** | First **outer** tower destroyed in the match: destroying team +**250 team gold** (50 each) + **100 XP** each, once (`first_tower_bonus`). Cannot trigger on inner towers. |
| **Inner towers** | Unchanged: 200 team gold + 70 XP each; destroying any inner exposes that team's nexus (existing `updateNexusExposure`). No plates, no first bonus. |
| **Nexus** | Unchanged: exposed-only targeting, 3400 HP, match end. |

Totals: first fully plated outer tower before 12:00 = 200 base + 240 plates + 250 first = **690 team gold** (138/player); each later fully plated outer = 440 team gold; an inner = 200. Expected tower-destruction gold per team over a 16-min match ≈ 1.5k–2.3k (vs 1.2k–2.0k today), i.e. modest vs the ~7–9k existing `goldEarned`.

### 4.2 Waves and minion cadence

Keep existing schedule unchanged (`firstWaveT 6`, `waveInterval 26`, 3 melee + 3 caster, siege every 3rd wave, super minion during pressure and for broken-inner lanes). 26 s ≈ 2.3 waves/min is ~15 % faster than LoL's 30 s, matching the 12–18 min match target and offsetting longer lanes. New only: Bannerbearers (§3.2) added to each team wave while Banner is active (max 2 waves), and minion wave scaling stays `HP ×(1 + 0.015·wave + 0.02·m)`, `ATK ×(1 + 0.018·wave + 0.018·m)`.

### 4.3 Gold / XP pacing and the gold-sink issue

| Clock | Expected level | Expected `goldEarned` per player (avg, 5 champs) | Expected CS (avg, lanes) | Income events |
|---|---|---|---|---|
| 0:00 | 1 | 720 start (spent 520–700 on starter, 20–200 left) | 0 | — |
| 2:00 | 3–4 | 900–1,100 | 4–8 | first wave clears, first clear ending |
| 4:00 | 5 (R unlocked at 930 XP) | 1,800–2,200 | 14–20 | first full clear (571 g, 619 XP), driftling |
| 6:00 | 5–6 | 2,600–3,100 | 24–32 | first plates, first Tidewraith |
| 8:00 | 6–7 | 3,400–4,000 | 36–46 | first tower, 2nd Tidewraith, 2nd item cycle |
| 10:00 | 7–8 | 4,200–4,900 | 48–60 | full 5-item build (3.4–3.7k) typically complete around 8:30–10:00 | 
| 12:00 | 8–9 | 5,100–5,900 | 62–76 | Colossus Banner conversion, plates expire |
| 15:00 | 9–10 | 6,400–7,400 | 82–100 | 3rd–4th Tidewraith, 2nd Colossus, inner towers |
| 18:00 | 10 | 7,600–8,800 | 100–125 | pressure waves, nexus fight |

- XP table and passive rates unchanged (0.8 XP/s, 1.2 g/s). Camps/objectives add roughly +600–900 XP and +900–1,500 gold per player over 15 min vs the current 7.3–8.9k baseline by 16–18 min; this pulls L10 and full build ~1 min earlier. Keep `XP_TO_LEVEL` unchanged; if lab shows everyone L10 before 11:00, raise the late levels (`L8 2160→2300`, `L9 2680→2900`, `L10 3260→3600`) rather than cutting camp XP.
- **Gold overflow finding**: current full build costs only 3.4k–3.7k while players earn 7.3–8.9k → after ~9 min raw gold has no combat value. This spec therefore weights objective rewards toward permanent/timed buffs and minion empowerment. Companion economy option (recommended, owned by economy work, not required for the map pass): **Tideforged upgrades** — after all 5 build items are owned, auto-buy (fountain, 1,200 g each) upgrades one item at a time, multiplying its stats ×1.25 (5 levels, 6,000 g total sink, `Tideforged ×n` shown on the champion card). Until a sink exists, hard-cap score and buffs carry late-game leads.

### 4.4 Death timers

Change `rules.ts` to `respawnBase 7`, `respawnPerLevel 1.8`; in `simulate.ts` `onChampionDeath` use:
`deathTimer = min(45, 7 + 1.8 × level + min(12, t / 100))`.

| Situation | Current | Proposed |
|---|---|---|
| L2 @ 2:00 | 9.5 s | 11.8 s |
| L4 @ 5:00 | 14.0 s | 19.2 s |
| L6 @ 8:00 | 17.6 s | 22.8 s |
| L8 @ 11:00 | 21.2 s | 28.2 s |
| L10 @ 14:00 | 24.7 s | 33.4 s |
| L10 @ 20:00+ | 26.7–30 s | 37.0 s |

(Values include `min(12, t/100)` at the stated clock; cap 45 s is a safety bound, effective max 37 s.) Recall stays 4 s.

### 4.5 Objective schedule (deterministic cadence table)

| Objective | First spawn | Respawn after kill | Typical kill window | Latest meaningful spawn before 32:00 |
|---|---|---|---|---|
| 12 camps (6/side) | 0:40 | 90 s minor / 150 s buff | 0:40–2:20 first clear; then every ~1.5–2.5 min | continuous |
| 2 Driftlings | 1:30 | 120 s | 1:30–2:00, 3:30–4:00 | continuous (clamped ≤ 60 s at 28:00) |
| **Tidewraith** | 4:00 | 3:30 (210 s) | 4:20–5:10, 7:40–8:40, 11:00–12:30, 14:30–16:00, then every 3:30 (soul point ~15:20; Maelstrom 18:30+) | kill 6 at ~25:00 / 7th ~28:30; forced alive at 30:00 if dead |
| **Colossus** | 10:00 | 5:00 (300 s) | 10:00–10:50, 15:00–16:00, 20:00–21:00, 25:00–26:00 | forced alive at 30:00 if dead |
| **Outer plating** | 0:00 (active) | n/a | falls 5:30–12:00 | expires 12:00 |
| **First Bulwark** | 0:00 | once | 6:00–8:00 typical | any time before match end |
| **Pressure Clock** | 16:00 | permanent | wave 38 is the first pressure wave (16:08) | ramps to cap 32:00 |
| **Sudden Death** | 28:00 | permanent | both nexuses exposed; respawns clamped ≤ 60 s | 4-minute overtime |
| **Hard Cap** | 32:00 | — | — | score resolution |

### 4.6 Expected match timeline (12–18 minute target)

Typical game: **15:30–17:30** nexus end; long games 18–24 min; sudden death/hard cap < 10 % of seeds. Event windows derived from current balance baseline (first kill 1:03–1:57, first tower 2:08–7:25, 8th tower 12:39–16:14, nexus 16:32–19:34) shifted by fortification/plating and camp/objective availability.

| Clock | Expected event(s) | Where / state | Targets |
|---|---|---|---|
| 0:00–0:40 | Start, buy starter, leave fountain; lanes set; junglers walk to buffs | Fountain → lanes / buff camps | Roles: top/mid/adc+support lanes; jungle starts bot-side Emberhorn (blue) / top-side Emberhorn (red) |
| 0:06 | Wave 1 spawns | All lanes | Meets 0:15 mid, 0:20 sides |
| 0:40–2:20 | **First jungle clear** (buff → 2 smalls → buff → 2 smalls) | Both jungles | 571 g, 619 XP → L4; first gank window ~2:00–2:45 |
| 1:30 | **Driftlings spawn** | NW (15.5, 15.5) & SE (48.5, 48.5) river | First river skirmish, Riptide Rune |
| 2:00–3:30 | First recalls/buys (~571 g second item), first blood window (baseline 1:03–1:57), lanes reach L5 ~3:30–4:00 | Lanes / fountain | 2nd item online ≈ 2:30–3:00 |
| 3:30–4:00 | Tidewraith warning (3:30), lanes/hard shove, junglers path to basin | Mid + bot rotate to SE basin | R unlocked (~L5, 930 XP) |
| 4:00–5:30 | **First Tidewraith** spawns 4:00; first kill 4:20–5:10; **First Bulwark/plating window opens at 5:00** (fortification drops) | Tidewraith Basin (43.3, 43.3) | Winner: Riptide (`+10 % ATK/POW`), +100 g, +120 XP each |
| 5:30–7:30 | Plates fall; outer towers chunked; second clear cycles; mid skirmishes around river center | Side/mid outer towers | 3–4 plates = 180–240 g team |
| 6:30–8:00 | **First outer tower** falls (First Bulwark +250 g team, +100 XP each) | Lane with pressure/winning 2v2 | 690 team g if fully plated; lane opens to inner |
| 7:40–8:40 | **Second Tidewraith** (kill ~4:40 + 3:30 ≈ 8:10); 3v3 river fight; first inner-tower siege starts | Tidewraith Basin | 2nd Aspect (Emberflow: +12 % AS, +10 % structure dmg) |
| 9:30–10:50 | **Colossus warning 9:30, spawn 10:00**; first Colossus kill 10:00–10:50; Banner wave conversion | Colossus Vault (20.7, 20.7) → mid/side outer | Winner: 750 team g, +200 XP each, Banner 120 s + 2 Bannerbearer waves; typically takes 1 outer + 1 inner (nexus exposure) by 11:00–12:30 |
| 11:00–12:30 | **Third Tidewraith** (~11:40–12:20); a team reaches 2–3 Aspects; inner towers falling; first nexus exposure around 12:00–14:00 | Basin / mid & sides | Soul point if one team is 3-0 |
| 12:00 | **Plating expires** (remaining plates vanish; HUD announces at 11:00 `PLATING EXPIRES IN 60s`) | All outer towers | Gold pacing pivots to buffs/objectives |
| 12:30–15:00 | Inner towers fall; both teams group for river; map opens into bases; all L9–10 | Mid/river → inner towers | 3–4 inner towers down by 15:00 |
| 14:30–16:00 | **Fourth Tidewraith** (soul point) + **second Colossus** (respawn 5:00 after ~10:40 kill → 15:40); big 5v5 objective fights | Both pits | Tidecall if a team wins 4th; otherwise Banner #2 |
| 16:00 | **Pressure Clock**: wave 38 (16:08) onward adds a super minion to every wave; minion structure damage ramps | All lanes | Group/close AI bias; exposed nexuses become the focus |
| 16:00–18:30 | **Close-out**: Banner + pressure waves + super minions vs base; nexus destroyed typically 15:30–18:30 (median target ~16:30) | Enemy nexus | End reason `nexus` |
| 18:00–28:00 | Long games: 5th Tidewraith → Maelstrom (90 s); 3rd–4th Colossus; all inner towers down; both nexuses exposed; 37 s death timers | Bases / pits | Hard cap score margins widen only via buffs/towers |
| 28:00–30:00 | **Sudden Death** (28:00): both nexuses exposed; respawns ≤ 60 s; **30:00 Overtime**: dead epics forced alive, +35 % damage taken | Both bases / pits | Decisive fight |
| 32:00 | **Hard Cap** (`hard_cap`): structure + gold + objective score decides; tie = draw | — | < 10 % of seeds |

---

## 5. Implementation checklist (spec item → files/modules → testable invariant)

| # | Spec item | Files / modules | Testable invariant |
|---|---|---|---|
| 1 | 64×64 world via ×4/3 geometry scale (`WORLD_SCALE`), entities unscaled | `sim/moba/map.ts` (scale at export, `MOBA_MAP`, `FOUNTAIN`, `NEXUS_POS`, lane functions, `structurePositions`), `sim/moba/navigation.ts` (obstacles, zones, river, radii, `structureFootprints`) | `width===height===64`; `laneLength`: mid 60.34 ± 0.05, top = bot = 96.36 ± 0.05; structures/lanes mirror under `(64−x, 64−y)`; outer `.36` / inner `.18` unchanged; hero `ms`/ranges/tower range unchanged |
| 2 | Nav grid 128×128 + connectivity | `sim/moba/navigation.ts` (`getNavGrid`, `navDebugCells`), `tests/moba-exhibition.test.ts` | `cols===rows===128`, `cell===0.5`; A* path exists between both fountains and all 12 camps, 2 driftlings, 2 pits, 12 towers, both nexuses; every obstacle ellipse has `lane clearance > 0.3` (not inside any corridor); path length blue↔red to mirrored-equivalent points within 10 % |
| 3 | 12 camps + 2 driftlings data (type, pos, monsters, timers, rewards, scaling) | new `sim/moba/jungle.ts` (or `MOBA_CAMPS`/`MOBA_PITS` in `navigation.ts`), exported via `sim/moba/index.ts`; `types.ts` (`MobaCampState`, `MobaMonsterState`) | Each side has 1 of each camp type with equal stats/rewards; per-side clear = 571 g / 619 XP; every camp free radius ≥ table value (min 2.3), pairwise spacing ≥ 6.0, ≥ 3.5 outside river edge, nearest tower ≥ 5.5; spawn 40 s, minor respawn 90 s, buff 150 s; driftlings 90 s / 120 s; 2 driftlings max |
| 4 | Camp aggro, leash, reset, XP sharing, scaling | `simulate.ts` (camp update), `combat.ts` (neutral monster actor capabilities/targeting), `economy.ts` | Drag > 5.5 u from anchor → reset to anchor, full HP, zero gold/XP; no cross-camp aggro at 6.1 u spacing; gold last-hit only once per monster; XP share to allies within 8 u; HP multiplier matches `1+0.03·m` at m=10 and m=28 |
| 5 | Buffs: Tideheart, Emberbrand, Riptide Rune, Aspects, Tidecall, Maelstrom, Banner | `rules.ts` (constants), `economy.ts` (`statsFor`/buff application), `simulate.ts` (grant/expiry), `types.ts` (champion `buffs`, team state) | Buff expiry at exact tick; refresh replaces (no double stack); Aspect cycle order fixed per team; Tidecall exactly once at 4 aspects; post-soul kills grant Maelstrom 90 s (no 5th aspect); Banner never stacks, halved offensive stats with Tidecall |
| 6 | Tidewraith (Basin 43.3,43.3; 4:00 / 3:30; stats scaling) | `simulate.ts` (epic update, `epic_*` events), `combat.ts`, `lab/moba-balance.ts`, new `sim/moba/objectives.ts` | First `epic_spawn` at t=240; next spawn = kill + 210 s; HP at spawn = `3800+260i`; reset iff no champion in 6.5 u for 5 s; kill attribution = last-hit team; reward 100 g + 120 XP each |
| 7 | Colossus (Vault 20.7,20.7; 10:00 / 5:00; Banner + Bannerbearer waves) | same as #6 + wave spawn in `simulate.ts` | First spawn 600 s; next = kill + 300 s; HP `7000+400i`; minion damage ×0.5; Banner 120 s (150 s trailing), exact refresh; ≤ 2 waves get Bannerbearer per team per lane, one per wave; Bannerbearer stats per table |
| 8 | Plating, fortification, First Bulwark | `simulate.ts` (`updateStructures` / structure damage path), `types.ts` (`MobaStructure.plates`, `MobaState.firstTowerClaimed`), `rules.ts` | 4 plates per outer at 0.88/0.76/0.64/0.52 HP; each fires once, 60 g split in 8 u; no plate triggers at t ≥ 720 s; outer tower champion damage ×0.75 for t < 300 s, ×1.0 after; `first_tower_bonus` fires exactly once, never on inner/nexus |
| 9 | Death timers, shutdown gold, hard-cap score weights | `rules.ts` (`respawnBase 7`, `respawnPerLevel 1.8`), `simulate.ts` (`onChampionDeath`, `teamStructureScore`) | Death timer equals table values (±0.1 s) at L2/2:00, L6/8:00, L10/14:00, L10/20:00; shutdown capped 350; hard-cap score includes `100×aspects + 250×colossusKills` and ties still draw |
| 10 | Clock integration: pressure/sudden death/hard cap + overtime clamp | `simulate.ts` (`checkPressure`, `resolveHardCap`), `rules.ts` | `pressure_start` at 960 unchanged; `sudden_death` at 1680; at 1680 every pending camp/epic respawn ≤ 1680+60; at 1800 dead epics alive with +35 % damage taken; `hard_cap` at 1920 |
| 11 | Determinism & checkpoints | `simulate.ts`, `replay.ts`, `types.ts` | Checkpoint/resume at ticks 2400, 6000, 9600, 16800 has byte-identical tail events, digest and final state incl. camps/epics/plates/buffs; no `Math.random`; tick replay carries camp/epic state |
| 12 | Renderer: 2.4× camera, 0.75 `UNIT_SCALE`, pits/camps markers, plating pips, nav debug, labels | `apps/moba-exhibition/src/MobaCanvas.tsx`, `champ-visuals.ts`, `styles.css` | Camera viewport width ≡ 400 design px (26.67 u) horizontally at any canvas size; champion design frame 24 ± 1 px; camp/epic markers match `MobaFrame.camps/epics`; label positions derive from `MOBA_MAP`; nav debug text/cells report 128×128 @ 0.5 |
| 13 | HUD: objective timers, aspect pips, Banner indicator, minimap, feed/toasts, view-button copy | `apps/moba-exhibition/src/App.tsx`, `model.ts`, `styles.css` | Minimap renders 12 camps + 2 driftlings + 2 pits + 12 towers + 2 nexuses + 10 champions + camera rect; countdowns equal `max(0, nextSpawnAt − t)` within 0.5 s; feed/toast fires on new events without duplicates; camera button reads `16:9 · 2.4×` |
| 14 | AI hooks for jungle/objectives (minimal viable) | `sim/moba/ai/assignment.ts` (jungle farm weight), `ai/jobs.ts`, `ai/anchors.ts` (new camp/pit anchors; center fallback 24→32), `ai/valuations.ts`, `ai/strategy.ts` | Jungle slot has camp job when an alive camp exists (no longer idles at 0.04 farmBase); ≥ 3 champions path within 8 u of Tidewraith Basin in the 25 s before an epic spawn when their team is within 1 aspect; no AI unit stands inside enemy tower range for non-push jobs; lab report includes camp clears, epic kills, duration bands |
| 15 | Balance re-run & acceptance | `lab/moba-balance.ts`, `tests/moba-exhibition.test.ts`, `sim/moba/README.md` (separate doc pass) | 24-seed median duration 12–20 min (target ~16), hard-cap ≤ 10 %, mirror side winrate 40–60 %, ≥ 90 % of matches see ≥ 2 Tidewraith kills and ≥ 1 Colossus kill, no team reaches Tidecall before 12:00, full build median between 8:00–11:00 |

Suggested implementation order: (1) map/nav scale + renderer constants + tests; (2) camps data/state/aggro/rewards + minimal jungle AI; (3) Tidewraith + buffs + aspects; (4) plating/fortification/First Bulwark + death timers; (5) Colossus + Banner/bannerbearer waves + overtime clamps; (6) HUD/minimap/camera/feed; (7) balance lab tuning + README refresh.

---

## 6. UI / camera / HUD implications

**Minimap (new; currently none — `App.tsx` only toggles full map vs camera):**
- 160×160 CSS px tactical minimap, bottom-left of the camera-mode stage (hidden in full-map mode where the full map is already visible; toggleable).
- Draw: lanes + river centerline, both pits (ring fills while epic alive, countdown number while dead), 12 camp dots (filled = alive, hollow + respawn ring = dead, gold accent for major buffs, blue accent for driftlings), tower pips with plate count, nexus diamonds (pulse gold when exposed), champion dots team-colored (existing team colors `#4da3ff` / `#f5477a`), and the camera viewport rectangle (400×225 design px scaled).
- Data source: minimal additions to `MobaFrame` (HUD keyframes, not tick replay): `camps: [{id, alive, nextSpawnAt, kind, x, y}]`, `epics: [{id, alive, hp, maxHp, nextSpawnAt, spawnIndex, x, y}]`, `structures[].plates`, `teamState` timers, plus tick-replay tracks for alive/HP/positions so camera/timeline scrubbing stays exact (replay determinism requirement).

**Objective HUD:**
- Top scoreboard cluster (existing kills/gold/towers/clock/phase): add a slim **objective strip** between the team scores — left: Tidewraith icon with blue aspect pips (0–4; gold-ringed when Tidecall is held; `MAELSTROM 0:47` when active), center: next objective timer/name (`TIDEWRAITH 1:12` / `COLOSSUS 0:38` / `LIVE`), right: red aspect pips. Colossus/Banner chip appears when a team holds Banner (`BANNER 1:34 · 2 WAVES`).
- Team rails / champion cards: show active self buffs as compact chips (Tideheart, Emberbrand, Banner, Maelstrom) with remaining seconds; permanent Aspects shown as small icons in the team header. Existing recall/CC chips stay.
- Overlays on canvas: outer tower HP bars get 4 plate tick segments; fortification shield glyph while `t < 5:00`; pit rings + epic HP bars (name + `spawn_index` pips) when in view; camp countdown only on minimap/objective tooltips (avoid full-map clutter); Banner carried by a gold chevron on Bannerbearer minions.
- Full-map labels: derive from `MOBA_MAP` (`top` label at (~32, 2.8), `mid` near (30.5, 27.5), `bot` at (~32, 61.2) in 64-space); add small `TIDEWRAITH BASIN` / `COLOSSUS VAULT` labels at the pits when labels are on.

**Announcements & feed (`model.ts` event mapping, existing `push()` feed categories):**
- Center toast / feed lines: spawn warnings at T−30 s and T−0 (`TIDEWRAITH RISING · SE BASIN`, `COLOSSUS RISING · NW VAULT`), kills (`BLUE CLAIMS RIPTIDE` / `BLUE CLAIMS TIDECALL` / `RED SLAYS THE COLOSSUS`), macro events (`FIRST BULWARK · BLUE`, `PLATING EXPIRES IN 60s` at 11:00, `PLATING EXPIRED` at 12:00, `BANNER CLAIMED`), plus existing pressure/sudden-death/hard-cap/nexus events. Camp clears and driftling kills go to the feed only (low-priority, not toasts) to avoid spam; epic spawns/kills are `epic` feed category.
- Exact event names in §3.4; HUD timers derive from `nextAt` fields, never from local clocks, so scrubbing is deterministic.

**Action camera:**
- At 2.4× zoom over 960 design px the 16:9 viewport is 400×225 design px (26.67×15 u) — same world coverage as today. `clampCamera()` already uses `DESIGN / CAMERA_ZOOM`; update the button label/tooltip in `App.tsx` ("16:9 · 2.4×") and README screenshots/copy.
- Extend `actionPoints()`/`rawFocus()` hotspot weighting in `MobaCanvas.tsx`: `epic_killed` (weight 2.8) and `epic_engaged` (weight 2.0) anchored at the pit center, plus `plate_destroyed` (0.6) at the tower; keep ability/basic/kill weights existing. Outcome: camera cuts to pit fights at 4:00–5:00, 10:00+, etc., and otherwise falls back to the largest mixed-team cluster. Reduce the snap-radius `d > 240` to ~180 design px so the camera actually cuts to distant objectives (400 px viewport width) instead of slow-panning for seconds; the 0.11 lerp stays.
- VFX: `champ-visuals.ts` uses `PX` for world-unit radii (auto-scales with the 64 map); design-px-only effects (range rings, recall rings, floating numbers offsets) multiply by `UNIT_SCALE = 0.75` so camera-mode pixel sizes match today. Terrain draw, vignette, Y-sort, occlusion footprint checks need no changes (all world-relative).

**Performance / determinism:** 128×128 A* grid is still well inside the current per-tick budget (baseline median sim ms was single-digit ms/seed); 26 neutral actors add negligible per-tick cost. Keep camp/epic/buff state in plain JSON (`MobaCheckpoint`) and inside the digest; frames/render tracks remain excluded from the digest as today.
