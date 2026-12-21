# MOBA Exhibition — Nano Banana Art Prompt Pack

Complete, copy-paste-ready image-generation prompts for the next visual art pass of the **MOBA Exhibition** (`apps/moba-exhibition/`). The pack is written for Nano Banana (Gemini image generation/editing) and assumes a 3-lane, 5v5, top-down 2.5D Sanctum Citadel arena with a 64×64 world grid (128×128 nav cells), a 1024px full-map presentation, and an adaptive 16:9 action camera (2.0–3.1×, ≈2.4× baseline) at 1175×660.

**This pack is documentation only.** It creates no images, edits no code, and wires no runtime assets. The `assets-prompts/` directory is self-contained; existing project files are untouched.

> **Scope note:** The simulation now has towers, nexuses, inhibitors, minions, champions, neutral camps, river objectives, wards and fog of war. The clean bare-terrain map, destructible structure/inhibitor sprites, camp/objective/ward art and minimap prompts are the remaining visual upgrade for the existing map.

---

## 1. What exists now and what this pack adds

The current prototype renders:

- A generated Sanctum Citadel concept map (`src/assets/sanctum-citadel-map.jpg`, derived from `mockups/prototype/sanctum-citadel-final.jpg`) as a static painted terrain layer. It already has painted-looking base spires, crystals, torches, and lane-side pillars, so procedural towers/nexuses and units are drawn on top of baked art.
- Procedural vector shapes for towers and nexuses (`MobaCanvas.tsx`), with no destructible structure sprites yet.
- Painted champion pose strips (`mini-25d-poses.png`, 4 poses) and champion portraits borrowed from the Watch/Arena presentation, plus authored kit VFX sprites. Champions read as painted, outlined, semi-realistic fantasy characters over a painterly map.
- A broadcast HUD using CSS/SVG-type primitives. There is no minimap panel yet.

This pack supplies prompts for:

1. A **clean bare-terrain full map** with no baked champions, health bars, icons, towers, crystals, or UI.
2. **Terrain layer pieces**: destructible rock/wall clusters with rubble states, alpha-cutout tree/arch occluders, river and jungle decals, and brush patches.
3. **Six jungle camps** with distinct top-down silhouettes and calibrated in-game scale.
4. **Two neutral epic objectives** (dragon-like and baron-like), idle and attack poses, two river-pit environments, and two team buff emblems.
5. **Destructible outer/inner towers** (intact / damaged / destroyed) and **nexus cores** (intact / damaged / exposed / destroyed) for both teams.
6. **HUD icons**: objective markers, dragon/baron buff icons, turret/nexus icons, and camp glyphs.
7. **Generated VFX sheets** for neutral impacts and a tide-slash smear, plus an explicit list of effects that should stay code-generated.
8. **Minimap terrain and frame**.
9. **Inhibitor structures** (blue/red, intact/damaged/destroyed/respawn), **ward totems** (stealth/control × blue/red), and matching HUD icons.

### Reference files inspected

| Reference | What to take from it |
|---|---|
| `mockups/prototype/sanctum-citadel-final.jpg` (and `src/assets/sanctum-citadel-map.jpg`) | Primary palette, painterly map texture, slate masonry, moss/umber paths, teal river, amber torches, blue base bottom-left, crimson base top-right, generic lane and jungle readability. **Do not copy its baked towers, crystals, portal, or base spires into the clean map.** |
| `mockups/prototype/preview-32px-fullmap.png`, `preview-32px-camera.png`, `preview-5v5-closeup.png`, `preview-lol-scale-camera.png` | Readability targets: 32px-reference champion models over the map, 1.8× camera framing, 1024px full-map view, team-colour readability. |
| `mockups/prototype/proto-structure-cutouts.png` | Existing blue/red tower and crystal-nexus cutout direction: stepped slate plinths, single spire crystal, domed blue crystal / flared crimson crystal. This pack evolves those into balanced outer/inner/nexus families. |
| `mockups/mockup-25d-4-widescreen-arena-moba.jpg` | **Canonical layout blueprint** for the clean bare map: folded-square 3-lane arena, river crossing mid diagonally, four jungle quadrants, paved blue courtyard bottom-left, paved red courtyard top-right. |
| `mockups/mockup-25d-1-sanctum-citadel.jpg`, `mockup-25d-2-sunken-harbor.jpg`, `mockup-25d-3-overgrown-rift.jpg`, `mockup-a-sanctum-stonework.jpg`, `mockup-d-tactical-slate.jpg` | Supporting mood/stonework/variation reference. The chosen direction is the painted Sanctum Citadel, not the tactical slate UI look. |
| `mockups/mockup-25d-3-overgrown-rift.jpg` | Reference for denser forest canopies and overgrown jungle if generating the alpha forest occluders. |
| `screenshots/exhibition.png`, `screenshots/camera-16x9.png`, `apps/moba-exhibition/src/styles.css` | Existing HUD field colours (`#080C12`, `#0F151F`, `#243044`), team colours (`#4DA3FF`, `#F5477A`), gold (`#F2C14E`), and the broadcast visual language the new icons must sit inside. |
| `apps/watch/public/champions/<slug>/portrait.png`, `mini-25d-poses.png` | Painted epic-fantasy character rendering: readable silhouettes, dark outlines, painterly shading, cool slate/teal shadows with warm skin and metal highlights. Sprites must feel at home beside these characters. |

---

## 2. Shared art direction

### 2.1 One-sentence direction

> **Painted epic-fantasy MOBA arena art for the Sanctum Citadel at storm-dusk: hand-painted brushwork with crisp dark silhouettes, weathered sea-slate stone, moss and rust, deep teal river water, warm amber torches, and two rival arcane crystal traditions — azure blue and rose-crimson — kept clean and readable at full-map and 1.8× action-camera scale.**

### 2.2 Visual principles

- **Painted, not photoreal or plastic 3D.** Think hand-painted MOBA concept art / illustrated game atlas: visible brush texture, torn edge highlights, colour variation in stone, clean dark contour lines, simplified shadow shapes. Avoid photo textures, glossy PBR renders, or generic mobile-game sheen.
- **2.5D orthographic, not isometric or perspective.** Everything is viewed from a consistent top-down 2.5D elevation (roughly 55–65° down for map sprites), with vertical faces visible but no converging vanishing points, no horizon, no tilted camera. Lanes, map, pit tiles, and minimap use strict square top-down orthographic composition.
- **Readable first at gameplay size.** Every structure, camp, objective and icon must read as a black silhouette at its smallest display size. Expand detail for close viewing, but never rely on tiny filigree, text, or low-contrast mid-tones to communicate function or team.
- **Cool world, warm accents, emissive magic.** The environment is cool sea-slate / deep teal / mossy green / muted umber. Warmth comes from small torches, rusty metal, and ember highlights. Saturated colour is reserved for arcane team magic and epic objective cores — so blue and crimson read instantly against the map.
- **Shared architecture, fair silhouettes.** Blue and red teams use the same Sanctum stonework, plinth proportions, and geometry. Team identity is carried by crystal type, rune/crystal glow, and cloth/metal trim colour, never by one team getting a larger or more ornate silhouette. Outer and inner towers are mirror-equal across teams.
- **Neutral colours belong to neutral things.** Blue-side jungle camp accent = arcane blue. Red-side jungle camp accent = crimson. Neutral epic monsters use distinct **ember-amber** (dragon-like) and **abyssal violet + toxic teal** (baron-like) palettes so they never look like a third or fourth team.
- **No baked UI or text.** No letters, numbers, labels, logos, health bars, ability names, captions, UI panels, selection rings, telegraph circles, minimap markers, arrows, or HUD chrome in any generated image. All readable text, numbers, rings, bars, and callouts are drawn by code/fonts. Ancient rune carvings are abstract non-linguistic glyphs only.
- **All assets share one light direction for sprites.** Soft cool overcast/dusk key from the upper-left, subtle warm ember bounce from below-right where appropriate. No hard cast shadows across lanes or ground planes; shape and rim light carry volume.

### 2.3 Palette (use these as anchors in every prompt)

| Role | Name | Hex anchors | Usage |
|---|---|---|---|
| Deepest dark | Abyssal ink | `#09151D` | Outlines, deepest recesses, outer cliff shadow |
| Stone shadow | Sea-slate | `#1B2E3A` · `#2F4854` | Slate masonry shadows, wall bodies, deep map shadows |
| Stone mid/light | Weathered slate | `#5D747C` · `#A9B6B6` | Wall planes, lane edges, steps, bridge, plinths |
| Foliage | Moss / lichen | `#4B6145` · `#75845A` | Low-saturation leaves, canopy mid-tones, moss on stone |
| Earth | Umber / packed path | `#5A4436` · `#9A7C5D` | Dirt trails, roots, worn lane shoulders, camp clearings |
| Water | Deep teal → foam | `#0F3542` · `#1C5A69` · `#8BC1C4` · `#C7ECE8` | River body, shallow pools, foam, ripple glints |
| **Team blue** | Arcane blue | `#4DA3FF` · glow `#8BD8FF` · core `#E8FAFF` · deep `#0C2138` | Blue team crystals, runes, rune trim, blue-side camp core, UI ally accents |
| **Team red** | Team crimson | `#F5477A` · crystal `#E44E70` · glow `#FF9AB5` · core `#FFE3EA` · deep `#351322` | Red team crystals, runes, rune trim, red-side camp accent, UI enemy accents |
| Light/fire | Torch amber · antique gold | `#F2C14E` · flame `#FF9E3D` · ember `#FFD58A` · shadow `#6B4A1F` | Torches, braziers, icon rims, gold trim, epic-dragon ember glow |
| Epic dragon | Embercoil palette | obsidian `#2A2026` · ember `#FF9E3D` · molten gold `#FFD37A` · core `#FFF2CC` | Dragon-like epic monster, its pit accents, dragon buff emblem |
| Epic baron | Abyssal violet + toxic teal | `#3C2A6E` · `#6E4BD9` · `#A88CFF` · toxic teal `#5FE0B0` · bone `#D9D2C0` | Baron-like epic monster, its pit accents, baron buff emblem |
| HUD field | UI slate | `#080C12` · `#0F151F` · `#243044` · paper `#EEF2F8` · dim `#A4B0C3` | HUD icon medallions, minimap frame, legend readability |

**Team-crimson clarification:** the app's red team is `#F5477A` (a bright rose-crimson), while the concept map's top-right crystal reads slightly redder. Unify all generated assets on **crystal body `#E44E70` with rim/glow `#F5477A` and hot core `#FFE3EA`** so sprites, VFX, icons, and existing CSS agree. Do not use pure fire-engine red (`#FF0000`) for red team; reserve orange-red for torches and the neutral dragon.

### 2.4 Material and shape language

- **Stone:** cool grey-blue slate, chipped corners, sea-worn edges, moss in joints, rusty iron bands, faint damp highlight. Ancient rune grooves are geometric lines/diamonds/circuits, never readable letters.
- **Blue Sanctum (bottom-left):** tall pointed crystal shards, rising vertical sparks, clean hex/diamond rune inlays, calm blue-white cores. Crystal body `#4DA3FF` with `#E8FAFF` core and cool white edge highlight.
- **Red Sanctum (top-right):** faceted, flared gem crystals with blade-like or wing-like secondary shards, hotter pink-white cores, angular crimson rune inlays. Crystal body `#E44E70` / rim `#F5477A` with `#FFE3EA` core.
- **Outer vs inner tower silhouettes:** outer = single slender obelisk/lantern spire on an octagonal stepped plinth, one crystal crown, two low braziers. Inner = visibly wider and taller: two-tier broad octagonal/circular plinth with steps, twin flanking rune-pylons/buttresses, a taller central spire, a floating/hung crescent of team crystal shards above the crown (the instant "inner" read), and four small braziers. Keep both within the same family and palette.
- **Nexus:** massive concentric dais with carved rings and 4–6 low pylons around a hovering central sanctum crystal held between stone prongs. Blue = tall pointed cyan crystal in a circular/lobed dais; red = flared crimson heart crystal in an angular, notched dais. Same silhouette family, different crystal and rune geometry.
- **Jungle camps:** each camp has one unmistakable dominant shape and one dominant accent colour — sentinel = broad glowing blue stone shoulders/chest core; bramble brute = hunched crimson-thorned wooden mass; wolves = lean pale grey pack fan; raptors = sharp teal-crested feather/beak fan; krugs = two stacked mossy boulder backs with amber cracks; scuttle crab = wide low glinting teal-river shell and claws.
- **Epic monsters:** dragon-like = horizontal sinuous mass with swept horns, folded wings, ember fissures and a coiled tail (reads wide). Baron-like = tall vertical horned/crowned colossus with heavy shoulders, mantle, and toxic-teal chest/eye glow (reads tall). Their silhouettes must never be confused at a glance.
- **Brush and canopies:** painterly leaf clumps built from 3–5 large readable value shapes, not thousands of thin twigs. At 48px a thicket should still read as one clean dark silhouette with bright leaf-tip accents.

### 2.5 Layout and camera geometry

| Property | Value |
|---|---|
| World grid | 48 × 48 tiles, 96 × 96 nav cells (0.5-unit cells) |
| Map projection | Folded-square 3-lane MOBA arena, blue base bottom-left, red base top-right |
| Full-map logical canvas | 1536 × 1536 px at 32 px per world tile (design space 960 px, 20 px/unit) |
| Full-map presentation cap | 1024 × 1024 CSS px; 1 world tile ≈ 21.3 CSS px |
| Action camera | 16:9 · 1.8× zoom · canvas 1536 × 864, CSS cap 1175 × 660; shows 26.7 × 15 world tiles; 1 world tile ≈ 44.1 CSS px (≈ 2.06× full-map CSS scale) |
| Champion reference | 32px design-frame model ≈ 1.6 world tiles; reads ≈ 34 CSS px tall on full map, ≈ 70 CSS px tall on the 1.8× camera |

**Canonical anchors** (normalized to the 48×48 map; 1536-logical pixel coordinates in parentheses):

| Anchor | Normalized | 1536-space px |
|---|---|---|
| Blue nexus | (16.7%, 83.3%) | (256, 1280) |
| Blue fountain | (9.4%, 90.6%) | (144, 1392) |
| Red nexus | (83.3%, 16.7%) | (1280, 256) |
| Red fountain | (90.6%, 9.4%) | (1392, 144) |
| Mid lane × river bridge | (50%, 50%) | (768, 768) |
| Top lane outer bend (upper-left) | ≈ (8.3%, 16.7%) | (128, 256) |
| Top lane top-edge run | y ≈ 8.3% | y ≈ 128 |
| Bot lane bottom-edge run | y ≈ 91.7% | y ≈ 1408 |
| Bot lane outer bend (lower-right) | ≈ (91.7%, 79.2%) | (1408, 1216) |
| River | diagonal upper-left interior → center → lower-right interior, ≈ (16.7%, 16.7%) → (83.3%, 83.3%) | (256, 256) → (768, 768) → (1280, 1280) |
| Suggested baron pit socket *(optional, future)* | (31.25%, 35.42%) | (480, 544), open side toward NE river |
| Suggested dragon pit socket *(optional, future)* | (68.75%, 64.58%) | (1056, 992), open side toward SW river |

**How the lanes read on the clean map:**

- **Top lane:** leaves the blue base upward along the left side (lane centre near x ≈ 8.3%), rounds the upper-left corner (near 8%, 17%), runs straight across the top edge (lane centre y ≈ 8.3%), and curves down into the red base at the top-right.
- **Mid lane:** straight diagonal from the blue base (16.7%, 83.3%) through the centre bridge (50%, 50%) to the red base (83.3%, 16.7%).
- **Bot lane:** leaves the blue base down onto the bottom edge (lane centre y ≈ 91.7%), runs across the bottom, rounds the lower-right corner near (92%, 79%), runs up the right edge (lane centre x ≈ 91.7%), and curves left into the red base.
- **River:** a broad dark-teal channel entering from a shadowed spring/gorge in the upper-left interior, flowing diagonally down-right through the centre, crossing under the wide stone mid bridge, and exiting into a shadowed spring/gorge at the lower-right interior. It sits *between* the outer lanes and the mid lane; it must never cut the top or bot lane.
- **Jungle:** four interior pockets between lanes and river, filled with winding umber dirt trails, moss, low broken ruined walls, rock clusters, tree clusters, and rounded camp clearings. Lanes stay open and ~4–5 world tiles (8–10% of map width) wide.

Generated maps are rasters and will not land on exact coordinates. Align/scale the approved map in a compositing pass against these anchors (and verify against the **Nav** overlay) before slicing terrain overlays. Do not ask the model to draw coordinate grids or debug overlays — bake nothing and align afterward.

### 2.6 Structure footprints and display scale

| Structure | Simulation footprint | Master cell | 1024px full-map display box | 1175×660 1.8× camera (approx.) | Footpoint in cell |
|---|---|---|---|---|---|
| Tower (outer or inner) | radius 0.85 units (1.7 tiles across ≈ 54 logical px) | 512 × 512 RGBA | 96 × 96 CSS box (outer) · 112 × 112 CSS box (inner) | 198 px · 231 px box | (50%, 86%) |
| Nexus | radius 1.7 units (3.4 tiles across ≈ 109 logical px) | 512 × 512 RGBA | 149 × 149 CSS box | 308 px box | (50%, 78%) |
| Camp creature (single or group) | gameplay unit/camp radius (not art-defined) | 512 × 512 RGBA | 23–46 CSS px tall/wide | **48–96 px** (target range) | (50%, 88%) |
| Epic objective | large objective radius (not art-defined) | 512 × 512 RGBA | ≈ 80–100 CSS px | ≈ 160–200 px | (50%, 88%) |
| Pit tile | ~8 × 8 world tiles (~16.7% map width) | 512 × 512 opaque WebP | ≈ 171 × 171 CSS px | ≈ 353 px (part of zoomed map) | centre (50%, 50%) |

Sprites are **never centred by image midpoint**. Each master has a transparent margin and a normalized ground-contact **footpoint**; the engine draws the sprite with that footpoint at the projected world position and Y-sorts by that world position. Simulation hitboxes/collision remain authoritative; art must be visually grounded on the matching plinth/dais.

### 2.7 Display-size cheat sheet

- **Full map (1024 CSS):** 1 tile ≈ 21.3 px. Outer tower box 96 px, inner tower box 112 px, nexus box 149 px. Camp sprites read at **23–46 px**; epic monsters at **80–100 px**; objective markers 24–28 px; structure icons 16–20 px.
- **16:9 action camera (1175×660 CSS, 1.8×):** 1 tile ≈ 44.1 px. Outer tower box ≈ 198 px, inner tower box ≈ 231 px, nexus box ≈ 308 px. Camp sprites read at **48–96 px**; epic monsters at **160–200 px**; champions ≈ 70 px tall.
- **Design rule:** check every sprite at its smallest displayed size (or a 25% thumbnail) before approval. If the functional read, team read, or silhouette is lost, simplify — do not add detail.

---

## 3. Reusable prompt conventions

Every prompt in this pack is already standalone: its closing style sentence follows these reusable suffixes (adapted for map view, multi-cell sheets, or icon layout), and the negative prompt is written out in full. Use the blocks below when extending the pack or writing edit passes.

### 3.1 Style suffix W — World, terrain, structures, pits

```text
Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, top-down 2.5D orthographic view at about 60 degrees, even cool overcast key light from upper-left with subtle warm ember accents, sea-slate stone, moss and umber earth, deep teal water, arcane blue #4DA3FF and team crimson #F5477A accents, strong value grouping, clean readable shapes, no text, no letters, no UI.
```

### 3.2 Style suffix S — Transparent sprites (creatures, objectives, foliage, clusters)

```text
Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and strong readable silhouette, top-down 2.5D orthographic view at about 60 degrees, soft cool key light from upper-left with subtle warm ember rim accents, sea-slate stone, moss and umber earth, arcane blue #4DA3FF and team crimson #F5477A accents, single isolated subject on a clean transparent background, no ground plane, no backdrop, no frame, no text, no letters, no UI.
```

For green foliage/brush on transparent backgrounds, swap in `emerald-green, moss and umber earth` if attaching a reference image; the bluish sea-slate base palette still applies to stone and wood.

### 3.3 Style suffix I — HUD icons and emblems

```text
Crisp painted epic-fantasy game HUD icon, bold simplified heraldic silhouette, deep sea-slate enamel field, thin antique-gold rim, high contrast, centered, symmetrical, readable at 24 pixels, isolated on a clean transparent background, no text, no letters, no numbers, no UI panels.
```

### 3.4 Style suffix V — VFX sheets

```text
Painted game VFX sprite sheet, luminous hand-painted energy with clean fading alpha edges, strong readable motion arc, isolated effect only on a clean transparent background, no character, no ground, no environment, no text, no grid lines, no numbers, no frame.
```

### 3.5 Negative prompt conventions

Start from this **universal negative base**, then add the prompt-specific additions listed in each entry's negative block. The per-prompt negative blocks in this pack are complete and do not require you to paste the base separately.

```text
text, letters, numbers, labels, captions, watermark, logo, signature, extra UI panels, health bars, grid lines, checkerboard background, low resolution, blurry, jpeg artifacts, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, cartoon mascot, pixel art, flat vector, oversaturated neon, harsh cast shadow, cropped subject, duplicate subject, multiple panels
```

Category additions:

- **Map:** no champions, minions, health bars, UI, debug overlays, towers, crystals, portals, statues, dashboards, perspective horizon, tilt-shift, labels, text; no broken or disconnected lanes.
- **Sprites:** no ground plane, no painted backdrop, no frame, no cast shadow that cannot be separated, no extra creatures, no cropped limbs/canopy edges, no checkerboard pixels, no isometric 3/4 rotation (keep the top-down 2.5D elevation).
- **Sheets:** no border lines or divider lines between cells, no labels/numbers/frame counters, no changing subject between cells, no uneven scale, no half-cells or overlapping cells.
- **Icons:** no text, runes that read as letters, numbers, badges within badges, realistic 3D bevels, drop-shadow slabs, background squares, or elements too thin to survive at 24px.
- **VFX:** no character, weapon, ground, smoke background, cell borders, grid lines, frame numbers, or checkerboard.

### 3.6 Transparency and alpha handling

Every entry states **Transparent RGBA** or **Opaque**. For transparent assets:

1. Generate at the listed 1:1 or 16:9 aspect. Nano Banana outputs may be flattened RGB depending on endpoint/version; inspect the PNG for a real alpha channel before integration (e.g. `mode == RGBA` and alpha min 0 / max 255; reject a painted checkerboard).
2. If true alpha is unavailable, re-run the prompt with one appended sentence: `Render the subject isolated on a flat, uniform, shadowless chroma-green #00FF00 background with generous empty margin around it.` For **green foliage, brush, reeds, or tree canopies**, substitute `flat, uniform, shadowless chroma-magenta #FF00FF background` so the key does not collide with leaves. Key and despill in post, preserving the dark outline; do not key out a painted checkerboard.
3. Keep 8–12% transparent margin around the subject unless the entry gives a different cell/grid rule. Never crop leaf tips, horns, wings, or weapon tips with the canvas edge.
4. Do **not** bake cast shadows into transparent sprites. Grounding shadows, team rings, camp markers, and selection ellipses are drawn in code at runtime. A subtle rim light on the subject is fine.
5. Trim after keying, then normalize to the specified square master with the footpoint at the listed coordinates. Do not auto-trim away the anchor convention.

### 3.7 Generation workflow (one coherent set)

1. **Lock the palette first.** Generate the approved full map (`01-terrain.md` T-01) with 2–4 seeds at 2K or 4K. Pick the one with the cleanest 3-lane/river/jungle read, no baked units/structures, and the best Sanctum Citadel palette. That map becomes the style anchor for most later prompts.
2. **Use approved assets as references.** Nano Banana accepts reference images. Attach the approved clean map (style/lighting/palette only) to structure, camp, and pit prompts; attach the approved blue outer tower to all other structure prompts; attach the approved dragon idle to dragon attack; attach the approved emblem to its HUD icon prompt. Do **not** attach the old composite map with baked spires/units when generating clean sprites — it encourages baked surroundings.
3. **Generate in dependency order:** clean map (T-01) → terrain layers (T-02…T-08) → structures (S-01…S-06) → jungle camps (C-01…C-06) → epic objectives, pits, emblems (O-01…O-08) → HUD icons (H-01…H-03) → VFX sheets (V-01…V-04) → minimap (M-01…M-02). If a later asset drifts in palette, regenerate it with the approved reference attached rather than recolouring the whole pack.
4. **Generate sheets from top-left to bottom-right.** For multi-cell sheets the prompt names each cell's position. After generation, slice mathematically into equal columns/rows, then normalize each cell. Expect small drift in framing; the constant anchors and centre alignment in the prompts keep the drift manageable.
5. **Edit, don't reroll blindly.** For isolated fixes (remove a stray label-like mark, open a closed arch hole, simplify a silhouette), use an edit prompt on the generated image with the same style suffix and negative list. Log any prompt deviation so the manifest stays accurate.
6. **Export runtime assets separately from masters.** Keep full-resolution raw generations in your art library; export the runtime sizes listed in each entry (WebP/PNG, RGBA preserved for transparent assets). No runtime paths are wired by this pack.

### 3.8 File naming and manifest conventions

- Prompt-pack filenames are the **canonical master filenames** listed under every prompt.
- Sheet prompts list **derived slice filenames** in their integration notes; those slices are the files the game should load.
- Suggested future runtime URL convention: `/art/moba/<category>/<filename>` (e.g. `/art/moba/structures/tower-blue-outer-intact.png`). This is a recommendation only; no directory outside `assets-prompts/` was created and no code was changed.
- Colour-critical runtime outputs: WebP quality ≥ 90 or lossless PNG for sprites/icons with alpha; PNG for masks and art with fine alpha edges.

---

## 4. Prompt-pack manifest

| Doc | ID | Master output filename | Output | Transparency | Category / role |
|---|---|---|---|---|---|
| [01-terrain.md](./01-terrain.md) | T-01 | `map-sanctum-citadel-bare.png` | 1:1 · 4K (4096²), 2K fallback | Opaque | Clean bare-terrain full map |
| | T-02 | `terrain-rock-wall-sheet-a.png` | 16:9 · 4K (3840×2160) | Transparent RGBA | Destructible rock/wall cluster A (intact · rubble) |
| | T-03 | `terrain-rock-wall-sheet-b.png` | 16:9 · 4K (3840×2160) | Transparent RGBA | Destructible rock/wall cluster B (intact · rubble) |
| | T-04 | `terrain-canopy-tree-cluster.png` | 1:1 · 2K (2048²) | Transparent RGBA | Tall tree canopy occluder |
| | T-05 | `terrain-canopy-stone-arch.png` | 1:1 · 2K (2048²) | Transparent RGBA | Rooted stone arch occluder with alpha opening |
| | T-06 | `decal-river-sheet.png` | 1:1 · 2K (2048²) | Transparent RGBA | 2×2 river/water ground decals |
| | T-07 | `decal-jungle-ground-sheet.png` | 1:1 · 2K (2048²) | Transparent RGBA | 2×2 jungle ground decals |
| | T-08 | `brush-patch-sheet.png` | 1:1 · 2K (2048²) | Transparent RGBA | 2×2 brush / tall-grass patches |
| [02-jungle-camps.md](./02-jungle-camps.md) | C-01 | `camp-sentinel-idle.png` | 1:1 · 2K (2048²) | Transparent RGBA | Blue-side Tidebound Sentinel / golem |
| | C-02 | `camp-bramble-brute-idle.png` | 1:1 · 2K (2048²) | Transparent RGBA | Red-side Crimson Bramble Brute |
| | C-03 | `camp-wolf-pack-idle.png` | 1:1 · 2K (2048²) | Transparent RGBA | Mistfang Wolf Pack (3 wolves) |
| | C-04 | `camp-raptor-swarm-idle.png` | 1:1 · 2K (2048²) | Transparent RGBA | Reedtalon Raptor Swarm (3 raptors) |
| | C-05 | `camp-krug-duo-idle.png` | 1:1 · 2K (2048²) | Transparent RGBA | Shaleback Krug Duo (2 stonebacks) |
| | C-06 | `camp-scuttle-crab-idle.png` | 1:1 · 2K (2048²) | Transparent RGBA | Tideback Scuttle Crab |
| [03-objectives.md](./03-objectives.md) | O-01 | `obj-dragon-idle.png` | 1:1 · 2K (2048²) | Transparent RGBA | Embercoil Drake idle |
| | O-02 | `obj-dragon-attack.png` | 1:1 · 2K (2048²) | Transparent RGBA | Embercoil Drake attack/wind-up |
| | O-03 | `obj-baron-idle.png` | 1:1 · 2K (2048²) | Transparent RGBA | Abyssal Warden (baron-like) idle |
| | O-04 | `obj-baron-attack.png` | 1:1 · 2K (2048²) | Transparent RGBA | Abyssal Warden attack/slam |
| | O-05 | `env-pit-dragon.png` | 1:1 · 2K (2048²) | Opaque | Dragon river-pit environment tile |
| | O-06 | `env-pit-baron.png` | 1:1 · 2K (2048²) | Opaque | Baron river-pit environment tile |
| | O-07 | `emblem-buff-dragon.png` | 1:1 · 2K (2048²) | Transparent RGBA | Team-wide dragon buff heraldic emblem |
| | O-08 | `emblem-buff-baron.png` | 1:1 · 2K (2048²) | Transparent RGBA | Team-wide baron buff heraldic emblem |
| [04-structures.md](./04-structures.md) | S-01 | `structure-blue-outer-tower-sheet.png` | 16:9 · 4K (3840×2160) | Transparent RGBA | Blue outer tower: intact · damaged · destroyed |
| | S-02 | `structure-blue-inner-tower-sheet.png` | 16:9 · 4K (3840×2160) | Transparent RGBA | Blue inner tower: intact · damaged · destroyed |
| | S-03 | `structure-red-outer-tower-sheet.png` | 16:9 · 4K (3840×2160) | Transparent RGBA | Red outer tower: intact · damaged · destroyed |
| | S-04 | `structure-red-inner-tower-sheet.png` | 16:9 · 4K (3840×2160) | Transparent RGBA | Red inner tower: intact · damaged · destroyed |
| | S-05 | `structure-blue-nexus-sheet.png` | 1:1 · 4K (4096²), 2K fallback | Transparent RGBA | Blue nexus: intact · damaged · exposed · destroyed |
| | S-06 | `structure-red-nexus-sheet.png` | 1:1 · 4K (4096²), 2K fallback | Transparent RGBA | Red nexus: intact · damaged · exposed · destroyed |
| [05-hud-icons.md](./05-hud-icons.md) | H-01 | `hud-icons-objectives-sheet.png` | 1:1 · 4K (4096²) | Transparent RGBA | 4 icons: dragon/baron markers + dragon/baron buff icons |
| | H-02 | `hud-icons-structures-sheet.png` | 1:1 · 4K (4096²) | Transparent RGBA | 4 icons: tower blue/red + nexus blue/red |
| | H-03 | `hud-icons-camps-sheet.png` | 1:1 · 4K (4096²) | Transparent RGBA | 6 icons: sentinel, bramble brute, wolves, raptors, krugs, scuttler |
| [06-vfx-sheets.md](./06-vfx-sheets.md) | V-01 | `vfx-impact-arcane-sheet.png` | 1:1 · 4K (4096²) | Transparent RGBA | 16-frame arcane impact burst |
| | V-02 | `vfx-impact-crimson-sheet.png` | 1:1 · 4K (4096²) | Transparent RGBA | 16-frame crimson impact burst |
| | V-03 | `vfx-slash-tide-smear-sheet.png` | 1:1 · 4K (4096²) | Transparent RGBA | 16-frame horizontal tide-slash smear |
| | V-04 | `vfx-impact-stone-dust-sheet.png` | 1:1 · 4K (4096²) | Transparent RGBA | 16-frame stone-shatter + dust burst |
| [07-minimap.md](./07-minimap.md) | M-01 | `minimap-terrain.png` | 1:1 · 2K (2048²) | Opaque | Painted schematic minimap terrain |
| | M-02 | `minimap-frame.png` | 1:1 · 2K (2048²) | Transparent RGBA (center alpha 0) | Minimap bezel / frame overlay |
| [08-inhibitors-wards.md](./08-inhibitors-wards.md) | I-01 | `structure-blue-inhibitor-sheet.png` | 1:1 · 4K (4096²), 2K fallback | Transparent RGBA | Blue inhibitor: intact · damaged · destroyed · respawn glow |
| | I-02 | `structure-red-inhibitor-sheet.png` | 1:1 · 4K (4096²), 2K fallback | Transparent RGBA | Red inhibitor: intact · damaged · destroyed · respawn glow |
| | W-01 | `wards-sheet.png` | 1:1 · 4K (4096²), 2K fallback | Transparent RGBA | Blue/red stealth + control ward totems |
| | W-02 | `hud-icons-inhibitor-ward-sheet.png` | 1:1 · 4K (4096²), 2K fallback | Transparent RGBA | Inhibitor blue/red + stealth/control ward HUD icons |

**Totals:** 41 master prompts across 8 category docs + this README. Multi-cell sheets expand into individual runtime sprites/icons/frames as listed in each doc: 12 tower sprites, 8 nexus sprites, 14 HUD marker/icon slices, 12 decal/brush slices, 4 rock-wall state sprites, 2 canopy occluders, and 4 × 16-frame VFX sheets, plus 6 idle camp sprites, 4 epic-monster poses (2 idle + 2 attack), 2 pit tiles, 2 heraldic buff emblems, 2 minimap files (opaque terrain + transparent frame), 8 inhibitor state sprites, 4 ward totems, 4 inhibitor/ward HUD icons, and 1 clean bare map. 1K and 2K drafts are fine for iteration; final masters use the listed resolution tiers.

---

## 5. Per-doc file index

| File | Contents |
|---|---|
| [01-terrain.md](./01-terrain.md) | Clean bare-terrain full map; destructible rock/wall sheets; alpha tree-canopy and stone-arch occluders; river and jungle decal sheets; brush patches. |
| [02-jungle-camps.md](./02-jungle-camps.md) | Six jungle camp sprites, one prompt each, with anchors, scale ranges, and camp combat/idle notes. |
| [03-objectives.md](./03-objectives.md) | Dragon-like and baron-like epic monsters (idle + attack), two pit environment tiles, two team buff emblems. |
| [04-structures.md](./04-structures.md) | Outer and inner tower 3-state sheets, nexus 4-state sheets, slicing/anchor/draw-box integration for both teams. |
| [05-hud-icons.md](./05-hud-icons.md) | Objective markers, buff badges, turret/nexus icons, and camp icons with exact derived sizes and display rules. |
| [06-vfx-sheets.md](./06-vfx-sheets.md) | 16-frame 4×4 impact/smear sheets, frame timing, blending, and the list of effects that stay code-generated. |
| [07-minimap.md](./07-minimap.md) | Opaque minimap terrain plus transparent frame overlay, world-to-minimap mapping, and overlay order. |
| [08-inhibitors-wards.md](./08-inhibitors-wards.md) | Inhibitor 4-state sheets for both teams, ward totems (stealth/control × teams), and matching HUD icons with anchors and scale notes. |

---

## 6. Acceptance checklist before integration

- [ ] **No baked gameplay:** the clean map contains no champions, minions, health bars, labels, UI, towers, crystals, nexuses, portals, statues, or objective monsters. Empty base sockets and tower footprints are flat pavement only.
- [ ] **Lane topology:** top, mid, and bot lanes are continuous, 4–5 tiles wide, and all reach both bases. River crosses only mid lane. Blue base is bottom-left; red base is top-right.
- [ ] **Transparency verified:** every transparent asset is RGBA with real alpha, no painted checkerboard, no opaque backdrop rectangle, no clipped subject, and no baked ground shadow.
- [ ] **Footpoints consistent:** each normalized slice has its ground anchor at the documented coordinate; intact/damaged/destroyed states share the same anchor and scale within a sheet.
- [ ] **Sheet cells clean:** equal cells, no dividers/borders/text, one subject per cell, consistent camera/scale across cells.
- [ ] **Palette locked:** sea-slate / moss / umber / teal base; blue team reads as `#4DA3FF` + white-cyan core; red team reads as `#E44E70`/`#F5477A` + pink-white core; torches/gold as `#F2C14E`; neutral objectives do not read as blue or red team.
- [ ] **Silhouette checks:** every asset passes a 25% thumbnail / smallest-display-size test. Outer vs inner towers, all six camps, dragon vs baron, dragon vs baron emblems, and every HUD icon are distinguishable by shape, not just colour.
- [ ] **No text artifacts:** inspect corners, rims, runes, and banners for letter-like marks; remove or regenerate if present.
- [ ] **Runtime exports:** masters kept separately; runtime PNG/WebP files exported at the listed sizes; minimap authored with matching world mapping; icons tested over both dark HUD panels and bright map areas.
- [ ] **Scope respected:** no code or existing repo files were modified by the prompt-pack pass; integration is a separate change.

---

## 7. Known limitations and integration notes

- **Generation is concept-art assistance, not deterministic sprite authoring.** Nano Banana will not reliably land exact pixel anchors, exact 3-column cell boundaries, or exact normalized map coordinates on the first try. Budget for selection, manual slicing, anchor normalization, and light paint-over.
- **Bare map alignment.** The clean map is a painted raster; align it to the 1536×1536 logical map using the canonical anchors and calibration against the Nav overlay. If the model draws a lane that drifts from the sim spline, warp the raster locally or repaint the lane edge in post — do not change the simulation to match the painting.
- **V1 gameplay gap.** Jungle camps, neutral objectives, brush mechanics, and minimap logic are not in the current v1 simulation. The corresponding assets are ready for the future content pass, and pit sockets are optional suggested positions, not existing nav features.
- **Nano Banana text rendering is unnecessary.** All text, numbers, labels, rank badges and timers remain in the app's UI fonts (Oxanium / Tomorrow / Inter). The prompts explicitly forbid lettering so the model does not invent rune words.
- **VFX cost.** The four VFX sheets are optional upgrades. Procedural canvas effects already cover telegraphs, projectiles, rings, HP bars, and state feedback deterministically; do not block integration of terrain and structures on VFX generation.
- **Licensing/originality.** All named creatures (Tidebound Sentinel, Crimson Bramble Brute, Mistfang Wolf Pack, Reedtalon Raptor Swarm, Shaleback Krug Duo, Tideback Scuttle Crab, Embercoil Drake, Abyssal Warden) are original labels for this project's functional camp/objective archetypes. Do not prompt for existing franchise characters, logos, or trademarked creature designs.
