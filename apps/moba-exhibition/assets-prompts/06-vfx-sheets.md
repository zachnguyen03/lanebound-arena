# 06 — VFX Sheets & Code-Generated Effects

This file covers the **optional generated bitmap VFX** for the MOBA art pass: four 16-frame, 4×4 impact/smear sheets with a painterly hand-painted look that matches the new map and sprites. It also lists the effects that should **stay code-generated / procedural** so integration never blocks on bitmap atlases.

> **Why only these four sheets?** Existing champion abilities already use authored kit VFX from the champion atlas/recipes (`champ-visuals.ts`, `packages/match-presentation`) — do not regenerate those. What a painted bitmap sheet adds best is organic **impact bursts** and a **tide-slash smear** for neutral/objective/structure moments. Everything that must match a simulation hitbox, show exact text/numbers, carry dynamic team colour, or animate continuously (rings, telegraphs, projectiles, bars) is cheaper, sharper, and more accurate when drawn directly on the canvas.

| ID | Master filename | Grid / frames | Output / aspect | Alpha | Runtime output | Suggested use |
|---|---|---|---|---|---|---|
| V-01 | `vfx-impact-arcane-sheet.png` | 4×4 · 16 frames | 1:1 · 4096×4096 (2K fallback) | Transparent RGBA | `vfx-impact-arcane-atlas.png` 1024×1024 (4×4 cells of 256×256) | Arcane/blue tower & nexus hits, magic impacts, ward/objective pulse hits |
| V-02 | `vfx-impact-crimson-sheet.png` | 4×4 · 16 frames | 1:1 · 4096×4096 (2K fallback) | Transparent RGBA | `vfx-impact-crimson-atlas.png` 1024×1024 (16 × 256×256 cells) | Crimson/red structure hits, Embercoil Drake breath impact, heavy neutral strikes |
| V-03 | `vfx-slash-tide-smear-sheet.png` | 4×4 · 16 frames | 1:1 · 4096×4096 (2K fallback) | Transparent RGBA | `vfx-slash-tide-smear-atlas.png` 1024×1024 (16 × 256×256 cells) | River/tide slash smear, scuttle/raptor lunges, generic water-blade melee accent |
| V-04 | `vfx-impact-stone-dust-sheet.png` | 4×4 · 16 frames | 1:1 · 4096×4096 (2K fallback) | Transparent RGBA | `vfx-impact-stone-dust-atlas.png` 1024×1024 (16 × 256×256 cells) | Abyssal Warden slam, krug attack, tower/nexus collapse, terrain destruction dust |

## Shared VFX sheet conventions

- **Aspect / generation:** **1:1 square**, generate at **4K (4096×4096)** — each of the 4×4 cells is 1024×1024, giving crisp painted detail. 2K fallback (2048×2048, 512×512 cells) is fine for a first pass and enough for runtime after downsampling. 1K (256×256 cells) is only a composition test.
- **Grid:** 4 columns × 4 rows, **16 equal square cells**, reading order **left → right, top → bottom** (frame 0 top-left … frame 15 bottom-right). No grid lines, no cell borders, no labels, no frame numbers, no text. Each cell contains **one centered phase of the same effect**, occupying the central ~70–80% of the cell with transparent margin so no frame bleeds into its neighbors. Same pivot (cell centre 50%, 50%), same scale progression, consistent brush style across all 16 cells.
- **Transparency:** **Transparent RGBA** — luminous effects and particles only on real alpha; **no characters, weapons, target dummies, ground plane, floor tile, scenery, smoke backdrop, cast shadow, cell borders, frame numbers, text, or checkerboard**. Effects fade to alpha 0 (not to a white/black box).
- **Alpha fallback for luminous VFX:** if Nano Banana returns flattened opaque sheets, regenerate on a **flat pure black `#000000` background** (no gradients, no texture, no border) instead of chroma green/magenta. Black-background sheets composite correctly with additive/screen blending (`globalCompositeOperation = "lighter"` or `"screen"`), so black becomes invisible without keying fringes. Chroma-green fallback is a poor choice for glow effects because green spill contaminates soft alpha edges. Dust-only effects (V-04) can use the general green-screen fallback from `README.md` §3.6 if black-background + screen blending is not acceptable.
- **Blending guide:** V-01, V-02 → additive/screen (or normal for dark smoke wisps if any). V-03 → screen/additive for the foam/glint layers, normal alpha for deep-teal water body; works well drawn additive overall because the dark teal is mostly transparent. V-04 → **normal source-over** (dust needs painted occlusion, not glow).
- **Atlas construction:** slice the sheet mathematically into 16 equal cells; downsample each cell to **256×256 RGBA** and pack into a 4×4 atlas `*-atlas.png` (1024×1024). Frame index `i` (0–15): `u0 = (i % 4) / 4`, `v0 = floor(i / 4) / 4`, `u1 = u0 + 0.25`, `v1 = v0 + 0.25`. Keep pixel padding identical across cells; do not trim individual frames (trimming breaks shared pivot/scale).
- **No baked team colouring for V-04/V-03:** V-03 is intentionally sea-teal/foam, V-04 is neutral stone/umber/dust. V-01 is arcane blue and V-02 is team crimson by design; if another hue is needed, prefer code tinting/alpha overlays on procedural rings rather than hue-rotating these sheets (hue-rotate can drift the slate/stone under-paint).
- **Runtime pivot & transform:** draw each frame centered on the effect's world anchor, scaled to the gameplay radius (see per-sheet notes). Flip horizontally for the opposite slash direction (V-03); rotate only for V-04/V-02 if the slam direction needs it (dust/shards are radial, so rotation is optional).
- **Reference pairing:** attach the approved clean map / sprite palette references if a sheet drifts toward glossy neon magic. VFX should feel hand-painted with crisp, saturated cores and clean fading edges — no photoreal volumetric smoke, no lens flares, no UI rings.

---

## V-01 · Arcane impact burst — 16-frame sheet

- **Filename:** `vfx-impact-arcane-sheet.png`
- **Purpose:** Generic arcane-blue magic impact burst for blue-side structures, neutral magic hits, objective pulses, and any generic spell-impact beat. Blue/cyan/white-hot palette matches the blue Sanctum crystal family without reading as a specific champion ability.
- **Output / aspect:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). 4×4 grid of 16 equal cells, reading order left-to-right, top-to-bottom. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Luminous burst, ring, shards and dispersing sparks only — no target, no ground, no scenery, no dark smoke box, no frame borders, no labels/numbers, no checkerboard.
- **Composition:** 16 sequential phases of one centered radial impact, pivot at cell centre. Read as a quick charge-flash → bloom → ring/shard expansion → fade: frame 0 tiny hard white-cyan pinprick/spark; frames 1–3 quick bloom into a white-hot core with short radial rays and angular diamond shards popping outward; frames 4–8 widest energetic phase — small crisp expanding arcane shock ring, eight or so floating diamond/chevron shard flecks, curling blue wisps and radiating short lines, core still bright white-cyan; frames 9–12 ring grows thinner and softer, shards drift outward and shrink, core dims to cyan-blue; frames 13–15 wisps and sparse sparks fade to nearly fully transparent (frame 15 faint residual sparks only, no hard edges, no opaque background). Palette: arcane blue `#4DA3FF`, bright edge `#8BD8FF`, white-hot core `#E8FAFF`, deep blue `#0C2138` only in soft shadow wisps; subtle pale cyan-white outer energy, never green/teal, never crimson/pink, never orange. Effect fills roughly 70–78% of each cell at its widest (frames 5–9), smaller at start/end, centered, all energy inside the cell with margin.

**Prompt (paste into Nano Banana):**

```text
A 4-by-4 sprite sheet of one painted fantasy MOBA arcane impact VFX animation, 4 columns and 4 rows of 16 equal square cells, reading order left to right and top to bottom from frame 0 at the top-left to frame 15 at the bottom-right. Each cell contains exactly one centered phase of the SAME radial arcane energy burst at a fixed center pivot, isolated on a clean transparent background: no grid lines, no cell borders, no labels, no frame numbers, no text, no target, no character, no weapon, no ground plane, no scenery, no dark backdrop, no smoke box, no checkerboard. Effects occupy the central 70 to 78 percent of each cell at their widest, leaving transparent margin so no frame touches or crosses its cell edge.

FRAME PROGRESSION, row by row: frames 0 to 3 (top row) start with a tiny hard white-cyan pinprick spark that immediately blooms into a white-hot core with short clean radial rays and a few sharp diamond-shaped shard flecks popping outward. Frames 4 to 7 (second row) are the fullest expansion: a crisp thin expanding circular arcane shock ring in bright cyan-blue, around the ring eight floating angular diamond and chevron crystal flecks, short radial light strokes, curling blue energy wisps, and a bright white-cyan core at the center. Frames 8 to 11 (third row) widen the ring as it thins and softens, the diamond shards drift outward and shrink, and the core dims from white-cyan to saturated arcane blue. Frames 12 to 15 (bottom row) dissipate into sparse curling wisps, tiny fading sparks and soft blue-blue transparent mist, ending almost fully transparent with only a few faint sparks in frame 15. Every cell shows the same effect at the next moment, same scale progression, same center pivot, no unrelated explosions.

Colour palette strictly arcane blue #4DA3FF, bright cyan edge #8BD8FF, white-hot core #E8FAFF and small deep-blue #0C2138 energy shadows; no green, no teal, no crimson, no pink, no orange, no rainbow colours. Painted game VFX sprite sheet, luminous hand-painted energy with clean fading alpha edges, strong readable motion arc, crisp bright core, layered strokes, isolated effect only on a clean transparent background, no character, no ground, no environment, no text, no grid lines, no numbers, no frame, no UI.
```

**Negative prompt:**

```text
text, letters, numbers, frame numbers, labels, captions, watermark, grid lines, cell borders, panel dividers, frame border, checkerboard background, black background, white background, coloured backdrop, opaque box, target, enemy, character, human, hand, weapon, sword, ground, floor, terrain, smoke cloud, fire, lava, lightning bolt, green energy, toxic teal, crimson, pink, red, orange, gold, rainbow, 16 different effects, unrelated spells, changing effect design between cells, empty cells, half cells, effects crossing cell borders, cropped effects, different pivots, different scales between cells, photorealistic, photograph, 3D render, lens flare, glossy plastic, anime, cel shading, pixel art, flat vector, blurry, low resolution, jpeg artifacts, oversaturated white clipping
```

**Integration notes:**

- **Runtime atlas:** slice to 16 equal cells, downsample each to 256×256 RGBA, pack as `vfx-impact-arcane-atlas.png` (1024×1024). 16 frames at 20 fps = 0.8 s playback; loop ends transparent so no hold needed.
- **Blending & transform:** draw centered at the impact anchor with additive/screen blending (`lighter`/`screen`), centered pivot; base draw size around 96–128 logical px at 1536-space for a normal spell hit, up to 160 logical px for a nexus/tower pulse. Scale punch-in slightly over frames 0–4 (e.g. 0.7→1.0) and hold 1.0 for the rest.
- **Reuse:** blue tower/nexus hit feedback, generic magic basic-attack impact, objective spawn/claim pulse, AI/coach call pings (with code ring). Avoid layering two copies of the same sheet more than once; combine with a code-drawn ring/shockwave for larger events.
- **Reject if:** frames look like 16 different bursts, ring disappears after frame 4, palette turns green/teal/crimson, grid lines or frame numbers appear, or the effect touches cell edges. If drift persists, generate a 2×2 sheet of four key phases (spark bloom, widest ring, thinning ring, wisps) as a fallback and sample/interpolate those phases in code.

---

## V-02 · Crimson impact burst — 16-frame sheet

- **Filename:** `vfx-impact-crimson-sheet.png`
- **Purpose:** Heavy rose-crimson impact burst for red-side structure hits, Embercoil Drake breath landing, and neutral heavy strikes. Shares the arcane burst's timing/scale family so the two can represent opposing team/objective hit feedback, but uses sharper flare/crescent shard shapes and crimson-rose palette.
- **Output / aspect:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). 4×4 grid of 16 equal cells, reading order left-to-right, top-to-bottom. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Luminous burst, sharp flare petals/crescent shards, ring and dispersing sparks only — no target, no ground, no scenery, no smoke slab, no frame borders, no labels/numbers, no checkerboard.
- **Composition:** 16 sequential phases of one centered radial impact, pivot at cell centre, matching V-01's energy envelope but with a distinct jagged/crescent silhouette: frame 0 tiny hot pinprick/star flash; frames 1–3 quick bloom into a white-pink core with short sharp flaring spikes and a few blade-like shard flecks; frames 4–8 fullest expansion — an expanding crisp ring of angular crimson arcs with 6–8 curved blade/petal-like flare shards flaring outward in a slightly rotated pinwheel, sharp short rays, curling hot-crimson wisps, core bright rose-white; frames 9–12 ring widens and thins, blade flares stretch/shrink and drift outward, core cools to crimson `#E44E70`/`#F5477A`; frames 13–15 dissolve into sparse ember-like crimson flecks and soft wisps, ending nearly fully transparent. Palette: crystal crimson `#E44E70`, rim/glow `#F5477A`, hot rose-white core `#FFE3EA`, pink highlight `#FF9AB5`, small deep `#351322` energy shadows. No orange/ember/gold (keep dragon fire distinct; this is a crimson impact), no blue/cyan, no violet/teal. Effect fills about 70–78% of each cell at widest, all inside cell with margin.

**Prompt (paste into Nano Banana):**

```text
A 4-by-4 sprite sheet of one painted fantasy MOBA crimson impact VFX animation, 4 columns and 4 rows of 16 equal square cells, reading order left to right and top to bottom from frame 0 at the top-left to frame 15 at the bottom-right. Each cell contains exactly one centered phase of the SAME radial crimson energy burst at a fixed center pivot, isolated on a clean transparent background: no grid lines, no cell borders, no labels, no frame numbers, no text, no target, no character, no weapon, no ground plane, no scenery, no dark backdrop, no smoke box, no checkerboard. Effects occupy the central 70 to 78 percent of each cell at their widest, leaving transparent margin so no frame touches or crosses its cell edge.

FRAME PROGRESSION, row by row: frames 0 to 3 (top row) start with a tiny hard rose-white pinprick star flash that immediately blooms into a hot white-pink core with short sharp flaring spikes and a few blade-like shard flecks snapping outward. Frames 4 to 7 (second row) are the fullest expansion: a crisp thin expanding circular ring with angular broken-crescent arcs in bright rose-crimson, around it six to eight sharp curved blade-like and petal-like crimson energy shards flaring outward in a slight pinwheel, short sharp radial rays, curling hot-crimson wisps, and a bright white-pink core at the center. Frames 8 to 11 (third row) widen the ring arcs as they thin and soften, the curved blade shards stretch, drift outward and shrink, and the core cools from rose-white to saturated crimson rose. Frames 12 to 15 (bottom row) dissipate into sparse curling wisps, tiny fading crimson sparks and soft transparent rose-crimson mist, ending almost fully transparent with only a few faint sparks in frame 15. Every cell shows the same effect at the next moment, same scale progression, same center pivot, no unrelated explosions.

Colour palette strictly crystal crimson #E44E70, bright rose rim #F5477A and #FF9AB5, hot core #FFE3EA, and small deep maroon #351322 energy shadows; no orange, no ember gold, no yellow flame, no blue, no cyan, no purple, no toxic teal, no rainbow colours. Painted game VFX sprite sheet, luminous hand-painted energy with clean fading alpha edges, strong readable motion arc, crisp bright core, layered strokes, isolated effect only on a clean transparent background, no character, no ground, no environment, no text, no grid lines, no numbers, no frame, no UI.
```

**Negative prompt:**

```text
text, letters, numbers, frame numbers, labels, captions, watermark, grid lines, cell borders, panel dividers, frame border, checkerboard background, black background, white background, coloured backdrop, opaque box, target, enemy, character, human, hand, weapon, sword, ground, floor, terrain, smoke cloud, orange fire, yellow flame, lava, ember gold, lightning bolt, blue energy, cyan, purple, toxic teal, green, rainbow, 16 different effects, unrelated spells, changing effect design between cells, empty cells, half cells, effects crossing cell borders, cropped effects, different pivots, different scales between cells, photorealistic, photograph, 3D render, lens flare, glossy plastic, anime, cel shading, pixel art, flat vector, blurry, low resolution, jpeg artifacts, oversaturated white clipping
```

**Integration notes:**

- **Runtime atlas:** slice to 16 equal cells, downsample each to 256×256 RGBA, pack as `vfx-impact-crimson-atlas.png` (1024×1024). 16 frames at 20 fps = 0.8 s; same timing as V-01 so both teams share animation rhythm.
- **Blending & transform:** additive/screen blending, centered pivot. Base 96–128 logical px for normal hits; 160–200 logical px for epic objective breath/slam impact and nexus hits. Rotate the effect by a random deterministic angle (or the impact bearing) to hide repetition; the radial effect is rotation-safe.
- **Reuse:** red tower/nexus hit pulses, Embercoil Drake breath hit, neutral heavy magic hits; pair with code-drawn scorch/crimson flash. Add a warm ember code burst on top when the hit is specifically dragon fire so the drake's own effect reads amber-gold while the shared hit feedback stays team-crimson.
- **Reject if:** palette shifts to orange/yellow fire, purple, or blue; shape reads as V-01 arcane copy; frames contain different explosions; borders/numbers appear; effect touches cell edges.

---

## V-03 · Tide slash smear — 16-frame sheet

- **Filename:** `vfx-slash-tide-smear-sheet.png`
- **Purpose:** A horizontal left-to-right crescent melee slash / water-blade smear in river teal and foam white. Adds a painterly generic melee accent for neutral camper lunges, tide-themed basic attacks, and non-champion-specific combat beats. Can be flipped horizontally for right-to-left swings and stretched slightly along the swing axis.
- **Output / aspect:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). 4×4 grid of 16 equal cells, reading order left-to-right, top-to-bottom. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Crescent water smear, foam edge, droplets and spray only — no swordsman, hand, weapon, target, ground, arena tile, scenery, smoke slab, frame borders, labels/numbers, or checkerboard.
- **Composition:** 16 sequential phases of **one horizontal crescent slash smear**, pivot at cell centre, sweeping consistently **left → right** across the cell. Frame 0–2: a thin curved arc of water/teal light forms at the left edge of the motion area, bending like a crescent; frames 3–6: the crescent widens into a thick, bold, single sweeping water-blade smear crossing the middle of the cell, convex leading edge on the right, deep-teal body with a bright foam-white leading crescent rim and a few long spray streaks; frames 7–10: the crescent reaches its widest arc and starts to break at the trailing left side into foam streaks and droplets, still brightest and thickest on the right; frames 11–13: the smear thins into tapering curved whitewater lines, flying droplets and spray beads trailing to the right; frames 14–15: a few fading droplets and soft wisps at the far right, almost fully transparent. The whole smear stays within the central ~78% width and ~65% height of each cell, never touching cell edges; no ground, no ring, no full circle, no character. Palette: deep teal `#0F3542` and `#1C5A69` in the shadowed body, river teal midtones, foam `#8BC1C4`, bright glints `#C7ECE8`, white foam on the leading edge; a subtle cool steel-blue glint is allowed along the edge, but no arcane neon-blue, no crimson/pink, no orange/gold, no green toxic glow.

**Prompt (paste into Nano Banana):**

```text
A 4-by-4 sprite sheet of one painted fantasy MOBA horizontal tide slash smear VFX animation, 4 columns and 4 rows of 16 equal square cells, reading order left to right and top to bottom from frame 0 at the top-left to frame 15 at the bottom-right. Each cell contains exactly one centered phase of the SAME single horizontal crescent slash smear, sweeping consistently from left to right across the middle of the cell at a fixed center pivot, isolated on a clean transparent background: no grid lines, no cell borders, no labels, no frame numbers, no text, no swordsman, no hand, no weapon, no target, no character, no ground, no floor, no scenery, no backdrop, no checkerboard. The whole smear stays inside the central 78 percent of the cell width and 65 percent of its height, with transparent margin on every side.

FRAME PROGRESSION, row by row: frames 0 to 3 (top row) form a thin curved crescent arc of river-teal water and pale light along the left side of the motion arc, bending like a single curved blade of water. Frames 4 to 7 (second row) widen the crescent into a thick bold single sweeping water-blade smear crossing the middle of the cell, convex leading edge on the right, a deep-teal shadowed body with translucent interior, a bright foam-white leading crescent rim, and a few long spray streaks. Frames 8 to 11 (third row) carry the arc to its widest reach while the trailing left side breaks into curling foam lines, spray streaks and separate water droplets, keeping the brightest thickest part on the right. Frames 12 to 15 (bottom row) dissolve into tapering curved whitewater lines, flying droplets and tiny spray beads drifting rightward, ending with only a few faint droplets and wisps in frame 15. Every cell shows the same smear at the next moment, same left-to-right trajectory, same scale, same center pivot, no ring, no full circle, no unrelated slashes.

Colour palette strictly deep river teal #0F3542 and #1C5A69, mid teal, foam pale teal #8BC1C4, bright glints #C7ECE8 and white foam on the leading edge, with a subtle cool steel glint allowed; no arcane neon blue, no cyan glow, no crimson, no pink, no orange, no gold, no toxic green. Painted game VFX sprite sheet, luminous hand-painted energy and water with clean fading alpha edges, strong readable motion arc, layered strokes, isolated effect only on a clean transparent background, no character, no weapon, no ground, no environment, no text, no grid lines, no numbers, no frame, no UI.
```

**Negative prompt:**

```text
text, letters, numbers, frame numbers, labels, captions, watermark, grid lines, cell borders, panel dividers, frame border, checkerboard background, black background, white background, coloured backdrop, opaque box, swordsman, warrior, hand, arm, weapon, sword, blade handle, target, enemy, character, ground, floor, terrain, arena tile, full circle ring, radial burst, explosion, fire, lava, arcane neon blue, glowing cyan, crimson, pink, red, orange, gold, toxic green, rainbow, 16 different slashes, slashes going in different directions, unrelated effects, changing arc path, empty cells, half cells, effects crossing cell borders, cropped effects, different pivots, different scales between cells, photorealistic, photograph, 3D render, glossy plastic, anime, cel shading, pixel art, flat vector, blurry, low resolution, jpeg artifacts, oversaturated white clipping
```

**Integration notes:**

- **Runtime atlas:** slice to 16 equal cells, downsample each to 256×256 RGBA, pack as `vfx-slash-tide-smear-atlas.png` (1024×1024). 16 frames at 24 fps ≈ 0.67 s; for a snappier hit, start at frame 2 and end at frame 13 (12 frames, 0.5 s at 24 fps).
- **Blending & transform:** draw centered on the midpoint between attacker and target (or at the target for a melee hit). Use additive/screen blending for foam pop, or normal alpha over the dark map; both work. Default draw box about **128×96 logical px** at 1536-space (stretch width up to 1.4×, keep height 1.0×); flip horizontally for right-to-left attacks. For a longer reach, scale width to 1.6× rather than distorting height. Pivot (50%, 50%).
- **Reuse:** neutral camp lunge accents (raptors/scuttler), tide/river-themed basic attacks, generic melee hit overlay for non-champion VFX, visual partner to river objectives. Do not replace existing authored champion kit VFX with this; use it as a neutral accent only.
- **Reject if:** a weapon or arm appears, the smear becomes a closed ring/circle, trajectory reverses between cells, palette drifts to neon blue/crimson/foam confetti, or frames touch cell edges.

---

## V-04 · Stone-shatter & dust impact burst — 16-frame sheet

- **Filename:** `vfx-impact-stone-dust-sheet.png`
- **Purpose:** Heavy radial stone-shatter and dust burst for the Abyssal Warden's trident slam, krug attacks, tower/nexus collapse moments, and destructible wall clusters. Painted angular slate/umber shards + pale dust cloud, no fire, neutral palette so it can be reused for either team and neutral objectives.
- **Output / aspect:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). 4×4 grid of 16 equal cells, reading order left-to-right, top-to-bottom. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Flying stone shards, pebbles and dust cloud only — no boulder base, no floor/crack decal, no character, no weapon, no architecture, no fire, no frame borders, no labels/numbers, no checkerboard.
- **Composition:** 16 sequential phases of one centered radial shatter/dust burst, pivot at cell centre, reading as a single heavy ground-impact cloud: frames 0–2 tiny warm impact point with sharp short crack-flash and a few stone chips snapping outward; frames 3–6 burst — 10–14 angular sea-slate and warm-umber shards of varied size flying radially outward with short motion streaks, a compact pale dust ring kicking up around the center, a few tiny amber-gold impact sparks (only during these frames, very subtle, not fire); frames 7–10 peak expansion — dust billows outward into a chunky painted grey-tan/sage-tinted cloud with darker umber underside and lighter sunlit upper-left lobes, shard silhouettes still visible in front of/around the cloud edges and arcing/dropping outward, wide open center beginning to clear; frames 11–13 cloud thins, shards drop lower in the frame and break into small pebbles, dust becomes wispy puffs; frames 14–15 sparse dust wisps, a few tiny settling pebbles, nearly transparent, no hard edges. Palette: sea-slate stone `#5D747C` / `#2F4854` / dark `#1B2E3A`, warm umber chunks `#5A4436` / `#9A7C5D`, pale dust `#D8D0C0` with muted grey-tan and a hint of olive moss dust, tiny amber spark `#FFD37A` only frames 0–5. No saturated blue, no crimson/pink, no orange flames, no toxic teal, no gold glow. Radial cloud fills about 70–80% of each cell at widest (frames 7–10) with margin.

**Prompt (paste into Nano Banana):**

```text
A 4-by-4 sprite sheet of one painted fantasy MOBA stone-shatter and dust impact VFX animation, 4 columns and 4 rows of 16 equal square cells, reading order left to right and top to bottom from frame 0 at the top-left to frame 15 at the bottom-right. Each cell contains exactly one centered phase of the SAME radial stone-shatter burst and expanding dust cloud at a fixed center pivot, isolated on a clean transparent background: no grid lines, no cell borders, no labels, no frame numbers, no text, no target, no character, no weapon, no floor, no cracked ground decal, no boulder base, no scenery, no dark backdrop box, no checkerboard. The burst fills about 70 to 80 percent of each cell at its widest, leaving transparent margin so no frame touches or crosses its cell edge.

FRAME PROGRESSION, row by row: frames 0 to 3 (top row) start at a tiny warm impact point with a sharp short crack-flash and a few small stone chips snapping outward. Frames 4 to 7 (second row) burst open: ten to fourteen angular sea-slate and warm-umber stone shards of varied sizes fly radially outward with short motion streaks, a compact pale dust ring kicks up around the center, and a few tiny pale amber impact sparks flicker briefly. Frames 8 to 11 (third row) reach peak expansion: the dust billows outward into a chunky painted grey-tan and pale sage-tinted cloud with a darker umber underside and lighter lit lobes on the upper-left, while angular shard silhouettes remain clearly visible flying and arcing in front of and around the cloud edges, and the open center starts to clear. Frames 12 to 15 (bottom row) thin the cloud into wispy puffs, drop the shards lower in the frame and break them into small pebbles, ending with only sparse dust wisps and a few tiny settling pebbles, almost fully transparent, no hard edges. Every cell shows the same effect at the next moment, same scale progression, same center pivot, no unrelated explosions, no fire.

Colour palette strictly sea-slate stone #5D747C, #2F4854 and #1B2E3A, warm umber chunks #5A4436 and #9A7C5D, pale grey-tan dust #D8D0C0 with muted sage-grey shadows, and only a tiny pale amber spark #FFD37A in the first few frames; no orange flames, no fire, no lava, no saturated blue, no cyan, no crimson, no pink, no purple, no toxic teal, no gold glow. Painted game VFX sprite sheet, hand-painted particle and dust shapes with clean fading alpha edges, chunky readable shard silhouettes, strong value grouping, isolated effect only on a clean transparent background, no character, no ground, no environment, no text, no grid lines, no numbers, no frame, no UI.
```

**Negative prompt:**

```text
text, letters, numbers, frame numbers, labels, captions, watermark, grid lines, cell borders, panel dividers, frame border, checkerboard background, black background, white background, coloured backdrop, opaque box, target, enemy, character, human, hand, weapon, sword, shield, cauldron, ground, floor, cracked floor decal, terrain, boulder pile, building, architecture, fire, lava, explosion fireball, orange flames, gold glow, lightning, blue magic, cyan, crimson, pink, purple, toxic teal, green glow, rainbow, 16 different effects, unrelated explosions, changing effect design between cells, empty cells, half cells, effects crossing cell borders, cropped effects, different pivots, different scales between cells, photorealistic, photograph, 3D render, volumetric photoreal smoke, glossy plastic, anime, cel shading, pixel art, flat vector, blurry, low resolution, jpeg artifacts
```

**Integration notes:**

- **Runtime atlas:** slice to 16 equal cells, downsample each to 256×256 RGBA, pack as `vfx-impact-stone-dust-atlas.png` (1024×1024). 16 frames at 18–20 fps ≈ 0.8–0.9 s; it can also play non-looping and leave the residual ground crack/scorch to a code-drawn decal that fades separately.
- **Blending & transform:** **normal source-over** (not additive; dust uses painted opacity and occlusion). Draw centered at the impact ground point, pivot at cell centre; the cloud should sit mostly above the impact point, so translate up by ~10–15% of draw height if needed. Base draw box ~128–160 logical px at 1536-space; **224–288 logical px** for the Warden's trident slam, tower destruction, or nexus destruction. A small deterministic random rotation (±25°) is fine; the shard/dust shapes are radial.
- **Reuse:** Warden slam (O-04), krug camp attack, tower/nexus destruction transition, destructible rock/wall clusters (T-02/T-03) when they collapse, generic heavy neutral hit. For blue/red structures you can layer a small V-01/V-02 flash on top of V-04 for team-colour punctuation.
- **Reject if:** fire/orange glow dominates, a ground tile/floor is baked into the cell, shards are missing and it reads as plain smoke, cloud is photo-realistic volumetric smoke, palette carries blue/crimson/purple, cell borders/numbers appear, or frames touch cell edges.

---

## Do **not** generate — keep these code-generated / procedural

These effects already work deterministically as canvas/UI primitives and/or must match simulation data. Generating bitmaps for them adds cost, breaks team-colour/text crispness, and risks mismatching hitboxes. Keep them in code:

1. **Existing champion kit VFX** — all 30 champions' authored VFX and recipes in `champ-visuals.ts` + `packages/match-presentation`. Do not regenerate champion-specific projectiles, smears, impacts, hooks, rings, traps, etc. The V-01…V-04 sheets are neutral/objective accents only.
2. **Hitbox-accurate ground telegraphs & indicators** — targeting circles/cones/lines, dash paths, epic-monster slam warning circles, tower range rings, fountain radius, pit boundaries, camp leash radius, brush-zone outlines, recall channels. They must match simulation shapes exactly and fade/charge with tick-accurate timing.
3. **Projectiles, beams, chains, lightning, hooks, tethers** — code-drawn cores/trails/arcs so endpoints, travel time, and team tinting stay accurate; any authored champion projectile sprite comes from the existing champion atlas, not these sheets.
4. **UI and combat text** — HP/nexus bars, level badges, name pills, CC tags (`ROOT`, `SILENCE`, etc.), floating damage numbers, gold popups, kill callouts, objective timers, team score/rail particles. Text belongs to app fonts (Oxanium / Tomorrow / Inter), never to generated art.
5. **Team and selection grounding** — champion base team rings, neutral camp rings, selection/hover rings, structure footprints, click markers, coach-call pings, recall rune ring, level-up ring, respawn countdown ring.
6. **Structure/objective state rings** — exposed-nexus gold warning/pulse ring, damaged-structure smoke embers, structure range arcs, objective pit markers/pulse rings around H-01 markers. Sprites only provide the body/state; rings and pulses stay code-drawn.
7. **Fountain & ambient effects** — fountain healing glow, fountain burn effect, torch flame flicker (particle overlay on map torches), river shimmer/scroll (procedural lines + T-06 decals), drifting motes/embers/leaves, soft canopy/mist parallax.
8. **Brush concealment & stealth feedback** — under/over brush draw order, alpha overlay for concealed units, reveal on attack/cast, hidden-enemy pop-in. Uses T-08 sprite alpha in code; no generated overlay.
9. **Minimap & HUD motion** — champion dots/rings, viewport rectangle, objective/structure/camp pulses, camp respawn sweeps, ping ripples, scoreboard flashes, banner/announcement backplates, screen-space hit vignettes, reduced-motion fallbacks.
10. **Ground cracks, scorch marks, rubble decals** — deterministic code decals/painted copies if needed; V-04 is only the airborne shard/dust cloud, not a ground texture.

**Fallback if VFX generation is skipped or delayed:** every integration point above can ship with procedural primitives first (radial rings, slash arcs, particle bursts, code-drawn dust/shards). The four sheets are drop-in upgrades, not dependencies for the map, structures, camps, objectives, HUD icons, or minimap.

---

## VFX-pass QA summary

- [ ] **Four sheets generated at 4K 1:1 (or 2K fallback)** with exact 4×4 grids, 16 equal cells, no grid lines/borders/labels/numbers/text, real transparent alpha (or flat black background approved for additive/screen keying).
- [ ] **Continuity:** each sheet reads as one effect progressing across frames 0→15 with consistent pivot, scale envelope, and position; no empty/half cells, no unrelated bursts, no cell-edge clipping.
- [ ] **Palette check:** V-01 arcane blue/cyan/white only; V-02 crimson/rose/white only (no orange fire/gold); V-03 deep teal/foam/white only (no neon cyan/crimson); V-04 slate/umber/pale dust with only subtle early amber spark (no fire/blue/crimson/purple).
- [ ] **No baked content:** no characters, weapons, targets, floors, tiles, scenery, cast shadows, UI rings, frame numbers, or text inside any VFX cell.
- [ ] **Atlases built:** four 1024×1024 `*-atlas.png` files (16 × 256×256 cells), identical cell bounds, no per-frame trimming, readable via `(i % 4, floor(i / 4))`.
- [ ] **Runtime integration test:** additive/screen on V-01/V-02/V-03, source-over on V-04; check over map, over dark HUD-adjacent stage, at 1×/2× playback, and with reduced-motion fallback (procedural ring/particles) still available.
- [ ] **Optionality confirmed:** map, terrain layers, structures, camps, objectives, HUD icons, and minimap integrate without waiting for any VFX sheet.
