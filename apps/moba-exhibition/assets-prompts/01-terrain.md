# 01 — Terrain: Clean Bare Map, Occlusion Pieces & Ground Decals

This file covers the immediate terrain art pass for the Sanctum Citadel MOBA map:

- **T-01** — one clean, bare-terrain full map (the anchor asset for the whole pack).
- **T-02 / T-03** — two destructible rock-and-ruined-wall clusters with matching rubble states.
- **T-04 / T-05** — alpha-cutout foreground occluders: a tall tree-canopy cluster and a rooted stone arch with an open, transparent center.
- **T-06 / T-07 / T-08** — 2×2 decal/brush sheets: river water decals, jungle ground decals, and four concealment-style brush patches.

**Shared setup for this doc**

- **Style references (optional, for generation only):** attach `mockups/prototype/sanctum-citadel-final.jpg` for palette/brushwork and `mockups/mockup-25d-4-widescreen-arena-moba.jpg` for the lane/river/jungle topology of the clean map. Do **not** attach the old composite map to sprite prompts (T-02…T-08) — it leaks painted surroundings.
- **Positive prompts already contain the style suffix.** Negative prompts are complete as written; paste them into the model's negative-prompt field or append them to the prompt.
- **Map view vs. sprite view:** T-01 uses a strict top-down map view; T-02…T-08 use the pack's consistent top-down 2.5D orthographic sprite view (~60° elevation).
- **Layout reference:** see `README.md` §2.5 for the canonical anchors and lane geometry. The full map prompt below encodes that layout in words and is standalone.

| ID | Master filename | Output | Alpha | Use |
|---|---|---|---|---|
| T-01 | `map-sanctum-citadel-bare.png` | 1:1 · 4096×4096 (2K fallback) | Opaque | Full bare-terrain map |
| T-02 | `terrain-rock-wall-sheet-a.png` | 16:9 · 3840×2160 (2K fallback) | Transparent RGBA | Wall/rock cluster A: intact + rubble |
| T-03 | `terrain-rock-wall-sheet-b.png` | 16:9 · 3840×2160 (2K fallback) | Transparent RGBA | Wall/rock cluster B: intact + rubble |
| T-04 | `terrain-canopy-tree-cluster.png` | 1:1 · 2048×2048 | Transparent RGBA | Foreground tree-canopy occluder |
| T-05 | `terrain-canopy-stone-arch.png` | 1:1 · 2048×2048 | Transparent RGBA | Rooted arch occluder (transparent opening) |
| T-06 | `decal-river-sheet.png` | 1:1 · 2048×2048 | Transparent RGBA | 2×2 river water decals |
| T-07 | `decal-jungle-ground-sheet.png` | 1:1 · 2048×2048 | Transparent RGBA | 2×2 jungle ground decals |
| T-08 | `brush-patch-sheet.png` | 1:1 · 2048×2048 | Transparent RGBA | 2×2 brush patches |

---

## T-01 · Clean bare-terrain full map

- **Filename:** `map-sanctum-citadel-bare.png`
- **Purpose:** Final clean terrain layer for the 48×48 folded-square Sanctum Citadel arena. It replaces the baked concept map so that dynamically rendered towers, nexuses, champions, minions, objective monsters and overlays sit on uncluttered ground. It is also the palette/style anchor for the rest of the pack.
- **Output / aspect:** **1:1 square.** Generate at **4K (4096×4096)**, 2K (2048×2048) for exploration. Opaque PNG (or high-quality WebP). No alpha. Full-bleed edge to edge — no border, no decorative margin, no UI frame.
- **Transparency:** **Opaque** (RGB). Do not leave transparent gaps at the edges.
- **Composition:** Whole arena straight from above, square, centered. Blue base bottom-left (~16.7%, 83.3%), red base top-right (~83.3%, 16.7%). Three continuous 4–5-tile-wide lanes: top lane up the left edge → across the top edge → into the red base; mid lane straight diagonal through center; bot lane across the bottom edge → up the right edge → into the red base. River enters upper-left interior, runs diagonally down-right through center under a wide bridge on mid lane, exits lower-right interior. Four jungle quadrants with umber trails, moss, low ruined walls, boulders, clearings and trees kept clear of lane sightlines. Empty base courtyards with flat inlaid nexus sockets and empty flush tower pads; no standing structures. Shaped by `mockup-25d-4-widescreen-arena-moba.jpg`; palette and brushwork by `sanctum-citadel-final.jpg`.

**Prompt (paste into Nano Banana):**

```text
Top-down 2.5D orthographic MOBA arena map of the Sanctum Citadel, viewed straight from above with no tilted camera, no perspective horizon, and no vanishing point; the entire square arena fills the canvas edge to edge. A folded-square three-lane battlefield: an empty paved stone base courtyard sits in the bottom-left corner (the Blue Sanctum, centered about one-sixth of the map from the left and bottom edges) and an empty paved stone base courtyard sits in the top-right corner (the Red Sanctum, centered about one-sixth of the map from the top and right edges). Each base courtyard has a flat circular carved-stone socket inlaid flush at its center for a future nexus, and empty flush octagonal stone pads in the surrounding paving where towers will later stand, but there are NO standing crystals, towers, obelisks, statues, portals, banners, buildings, or built structures anywhere in the base courtyards or lanes.

Three broad, continuous, unmistakable paved-and-packed-earth lanes, each about one-tenth of the map width wide, connect the two bases: the TOP lane leaves the blue base upward along the left side, rounds the upper-left corner, and runs across the top edge into the red base; the MID lane runs straight diagonally from the blue base through the exact center of the map to the red base; the BOT lane leaves the blue base along the bottom edge, rounds the lower-right corner, and runs up the right side into the red base. All three lanes are open, unbroken, level, and wide enough for a crowded 5v5 fight, with clean readable edges and no trees or walls blocking them.

A broad dark-teal river enters from a shadowed rocky spring in the upper-left interior, flows diagonally down toward the lower-right, passes beneath a wide weathered stone bridge at the exact center where the MID lane crosses, and exits into a shadowed rocky spring in the lower-right interior; the river never cuts the TOP or BOT lane. The river has rich deep-teal water, lighter shore shallows, and subtle white foam lines. Two empty rounded stone-rimmed alcoves are cut into opposite banks of the river in the upper-left and lower-right river reaches, each open to the water and floored with flat empty dark stone for future neutral objective pits; no monsters, no altars, no icons inside them.

Four interior jungle quadrants fill the spaces between the lanes and the river: winding umber dirt trails, mossy ground, clusters of sea-slate boulders, low hook-shaped ruins of weathered stone walls, rounded empty camp clearings, and a few dark mossy trees kept away from lane shoulders so they never hide units on the lanes. The outer border of the arena is a dark shadowed cliff-and-pine edge with a soft vignette, while the playable field fills the inner ninety percent of the map.

Subtle painted blue rune-trim inlay and cool blue ambient glow appear only around the bottom-left base courtyard, and subtle painted crimson rune-trim inlay and rose-red ambient glow appear only around the top-right base courtyard. Tiny warm amber torches and braziers sit along lane walls as small accents. Even cool storm-dusk lighting, hand-painted slate masonry with moss in the joints, umber packed earth, deep teal water, strong value grouping, clear readability at full-map and action-camera scale. Absolutely no characters, no champions, no minions, no monsters, no creatures, no health bars, no rings, no arrows, no icons, no UI, no text, no letters, no numbers, no grid, no labels, no dashed debug overlays, and no logos. Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, mostly plan-view top-down orthographic map with subtle hand-painted 2.5D wall depth, even cool overcast key light from upper-left with subtle warm ember accents, sea-slate stone, moss and umber earth, deep teal water, arcane blue #4DA3FF and team crimson #F5477A accents, strong value grouping, clean readable shapes, no text, no letters, no UI.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, logo, signature, UI, HUD, minimap, health bars, character portraits, champions, minions, monsters, creatures, dragons, players, standing towers, turrets, obelisks, crystal spires, nexus crystals, statues, portals, gatehouses, intact buildings, banners, arrows, icons, path lines, dashed debug overlay, coordinate grid, isometric diamond camera, tilted perspective, vanishing point, horizon, sky, fisheye, broken or disconnected lanes, lane blocked by trees or walls, river crossing the top lane, river crossing the bottom lane, cropped arena edges, frame, border, low resolution, blurry, jpeg artifacts, photorealistic, photograph, glossy 3D render, dark unreadable shadows, muddy values, oversaturated neon, flat vector, multiple panels, checkerboard background
```

**Integration notes:**

- **Alignment pass:** Generated maps are not pixel-exact. In a compositing/editing pass, warp and scale the approved map so the base centers, center bridge, and outer lane bends land on the canonical anchors in `README.md` §2.5 (blue nexus 16.7%, 83.3%; red nexus 83.3%, 16.7%; center bridge 50%, 50%). Validate against the **Nav** overlay (walkable lanes, river centerline, structure footprints) before wiring it in. If a lane edge drifts, paint-correct the edge in post or adjust the map transform — do not alter sim layout to match the art.
- **Focal readability:** Do not add extra global contrast, bloom, or sharpening over the whole map; the runtime already applies a radial vignette and a 7% dark readability wash. Keep the center/action-camera region uncluttered.
- **Runtime exports (suggested):** keep the 4096×4096 master PNG; export `2048×2048` WebP (q90) and `1024×1024` JPEG/WebP preview for the capped 1024 CSS presentation. The old `src/assets/sanctum-citadel-map.jpg` remains untouched by this pack.
- **T-01 follow-up edits:** if a generation bakes in a tower, crystal, statue, creature, text-like rune, or health bar, do not crop it; use an edit prompt on the image (“remove the standing tower/crystal/creature and continue the flat paved stone plating and moss seamlessly; keep everything else identical”) or reroll. The clean map is the foundation for every other asset.
- **Optional references:** for higher fidelity, attach `mockup-25d-4-widescreen-arena-moba.jpg` as a layout-only reference and `sanctum-citadel-final.jpg` as a palette/brushwork reference before running the prompt. Do not attach both if they pull the style toward baked structures.
- **If you are not adding neutral-objective pits yet:** delete the sentence about the two empty rounded river-bank alcoves from the prompt (or paint the alcoves back to natural mossy riverbank in post). The clean map is fully usable without them; the alcoves exist only so the optional pit tiles O-05/O-06 can drop into the river banks later.

---

## T-02 · Destructible rock/wall cluster A — intact + rubble sheet

- **Filename:** `terrain-rock-wall-sheet-a.png`
- **Purpose:** Transferable/paint-over jungle obstacle and destructible terrain cluster (A) in two states: intact and collapsed to rubble. Supports both map dressing and future “destroy wall/rock” gameplay beats without regenerating the full map.
- **Output / aspect:** **16:9 landscape.** Generate at **4K (3840×2160)**; 2K fallback (2048×1152). Exactly **two equal vertical cells/columns** (left = intact, right = destroyed/rubble), no outlines or dividers between them. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Both clusters isolated; no ground plane, no grass rectangle, no cast shadow slab, no panel background. Alpha channel must be real, not a painted checkerboard.
- **Composition:** One isolated intact rock/wall cluster centered in the left half; the destroyed version of the identical cluster centered in the right half. In each cell the ground-contact footpoint sits at **50% of the cell width, 86% of the cell height**; intact cluster fills roughly 65–70% of cell width and 55–65% of cell height; rubble keeps the same footprint width but drops to roughly one-third of intact height along the same ground line. Transparent margin at least 8% on all outer edges. Crisp dark outline, cool key from upper-left, warm lichen/rust accents.

**Prompt (paste into Nano Banana):**

```text
Two-panel sprite sheet of one destructible jungle terrain piece in two states, isolated on a clean transparent background with no ground plane, no backdrop, no panel border, and no divider lines: the LEFT half shows the intact piece, the RIGHT half shows the same piece destroyed, both at identical scale and camera angle, each centered horizontally in its half with its ground-contact base near the bottom at about 86 percent of the cell height. Each half is a square-proportioned cell with generous empty transparent space around the subject.

LEFT (intact): a compact cluster of weathered sea-slate boulders and a low curved ruined wall segment — three chunky angular slate blocks with chipped edges, one taller upright stone fin, a broken stone cap, patches of olive moss and rust-brown lichen, a few dark roots and tufts of dry grass hugging the rock base; footprint roughly four tiles wide and under three tiles deep, strong readable silhouette.

RIGHT (destroyed): the exact same cluster reduced to a low rubble pile — the wall blocks toppled and split into cracked angular slate chunks, the upright fin broken off, small loose pebbles, torn moss, exposed roots and a thin scuff of dust; same width and ground line as the left pile, no standing wall blocks, no glowing magic, height about one-third of the intact version.

Seen from top-down 2.5D orthographic game view at about 60 degrees. Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark outlines and strong shape separation, soft cool key light from upper-left with subtle warm rust accents, sea-slate stone, moss and umber earth, strong value grouping, fully readable at small map scale. No text, no letters, no numbers, no labels, no UI, no frame, no ground plane, no cast shadow, no extra objects.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, panel divider lines, border frame, grid lines, ground plane, grass rectangle, dirt patch, cast shadow slab, checkerboard background, gradient background, extra rocks, extra clusters, walls connected between cells, changed shape between intact and destroyed, tall standing wall in destroyed version, glowing runes, fire, creatures, characters, trees, buildings, isometric camera, top-down flat icon, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, pixel art, flat vector, oversaturated neon, cropped subject, duplicate subject
```

**Integration notes:**

- **Slices:** slice into two equal 1920×2160 columns (4K) or 1024×1152 (2K), then centre-crop each column to a square around the subject and normalise both to **512×512 RGBA**:
  - `terrain-rock-wall-a-intact.png` — left half; footpoint (50%, 86%).
  - `terrain-rock-wall-a-rubble.png` — right half; same footpoint (50%, 86%).
- **Display:** suggested draw box **128×128 logical px** at the 1536 logical map (≈85×85 CSS px on the 1024 full map; ≈175 px on the 1.8× camera). Intact visible mass fills roughly 70% width and 60% height of the box; rubble stays low on the same ground line. World footprint ≈ 4.0 × 2.8 tiles; align to a nav obstacle footprint or use purely as dressing outside walkable cells.
- **Occlusion & sorting:** Y-sort by the cluster's base foot world Y. In the foreground pass, the intact version may occlude units standing just behind its base (same approach as structures). Rubble is low and can sit in the normal ground/decal pass.
- **Gameplay hook:** use the intact slice when the obstacle exists and swap to rubble + a dust burst (see `06-vfx-sheets.md` V-04) on destruction. If the nav grid is static in the current v1 pass, use these as non-blocking visual variants only.

---

## T-03 · Destructible rock/wall cluster B — intact + rubble sheet

- **Filename:** `terrain-rock-wall-sheet-b.png`
- **Purpose:** A second, clearly different destructible jungle rock/wall cluster (B) for visual variety: a taller hooked ruined wall hugging a jagged slate fin, roots, and boulders, with matching rubble state.
- **Output / aspect:** **16:9 landscape.** Generate at **4K (3840×2160)**; 2K fallback (2048×1152). Two equal vertical cells (left = intact, right = destroyed/rubble), no dividers or panel borders. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Real alpha, no backdrop, no ground plane, no cast shadow slab, no checkerboard.
- **Composition:** Intact cluster in the left cell, identical cluster as rubble in the right cell. Footpoint at **50% cell width, 86% cell height** in both. Intact silhouette is distinct from T-02: an L-shaped / hooked low ruined wall wrapping a tall jagged upright stone fin (the tallest point of the cluster, slightly left of center), one gnarled root arching over the wall, a rounded boulder and a small dark shrub tuft; fills ~60% cell width, ~60–68% cell height. Rubble is wide and low on the same ground line, ~30–35% of intact height. 8% transparent outer margin.

**Prompt (paste into Nano Banana):**

```text
Two-panel sprite sheet of one destructible jungle rock-and-ruin cluster in two states, isolated on a clean transparent background with no ground plane, no backdrop, no panel border, and no divider lines: the LEFT half shows the intact cluster, the RIGHT half shows the identical cluster destroyed, both at the same scale and camera angle, each centered horizontally in its half with its ground-contact base near the bottom at about 86 percent of the cell height. Generous empty transparent space surrounds each subject.

LEFT (intact): an L-shaped low ruined retaining wall of weathered sea-slate masonry blocks wrapping around the corner, dominated by one tall jagged upright slate stone fin rising just left of center, a rounded mossy boulder wedged at the open end, a thick gnarled dark tree root arching over the wall, patches of rust-brown lichen and olive moss, and one small dark-green shrub tuft at the base. Footprint about four tiles wide and three tiles deep. Strong diagonal silhouette clearly different from a simple pile of round boulders.

RIGHT (destroyed): the exact same cluster collapsed into a low rubble pile — the tall fin snapped off and split into angular slate shards, the wall blocks toppled into a loose crescent, the boulder cracked into two half-buried chunks, torn roots and moss and a scatter of small stones; same width and ground line as the intact version, no standing wall, no upright fin, no magic glow, height about one-third of the intact version.

Top-down 2.5D orthographic game view at about 60 degrees. Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark outlines and strong shape separation, soft cool key light from upper-left with subtle warm rust accents, sea-slate stone, moss and umber earth, strong value grouping, clean silhouette readable at small map scale. No text, no letters, no numbers, no labels, no UI, no frame, no ground plane, no cast shadow, no extra objects.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, panel divider lines, border frame, grid lines, ground plane, grass rectangle, dirt patch, cast shadow slab, checkerboard background, gradient background, tall standing wall or upright stone in destroyed version, extra rocks, extra clusters, walls crossing between cells, changed shape between intact and destroyed, glowing runes, fire, creatures, characters, trees, buildings, isometric camera, top-down flat icon, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, pixel art, flat vector, oversaturated neon, cropped subject, duplicate subject
```

**Integration notes:**

- **Slices:** slice into two equal 1920×2160 columns (4K) or 1024×1152 (2K), centre-crop each column to a square, normalise to **512×512 RGBA**:
  - `terrain-rock-wall-b-intact.png` — left half; footpoint (50%, 86%).
  - `terrain-rock-wall-b-rubble.png` — right half; same footpoint (50%, 86%).
- **Display & use:** same suggested draw box as T-02: **128×128 logical px**, world footprint ≈ 4.0 × 3.0 tiles, footpoint (50%, 86%). Use B in the opposite jungle quadrants from A so adjacent camps do not look copy-pasted. Because B has a taller fin, it is a good foreground occluder for units standing directly north of it; draw in the Y-sorted pass.
- **Do not mirror-match with T-02:** keep A rounded/low and B hooked/tall. Both share the same stone/moss/rust palette.

---

## T-04 · Tall tree-canopy occluder (foreground alpha layer)

- **Filename:** `terrain-canopy-tree-cluster.png`
- **Purpose:** A tall, dense tree-canopy sprite that sits on top of the terrain as a separate foreground occlusion layer. It gives the painted map real depth and hides/reveals units standing behind it without baking trees into the playable lanes. Its alpha channel is the occlusion mask.
- **Output / aspect:** **1:1 square.** Generate at **2K (2048×2048)** (4K optional for extra paint detail). Transparent PNG, RGBA.
- **Transparency:** **Transparent RGBA.** The whole sprite is an alpha cutout: no rectangular ground patch, no lawn, no sky, no background, no frame, no baked drop shadow. Clean, slightly feathered leaf edges; leaf tips and branches fully inside the canvas.
- **Composition:** Single isolated cluster of tall ancient Sanctum trees in top-down 2.5D orthographic view (~65° down, slightly more top-down than structure sprites so the canopy reads as a roof when drawn over units). One massive central broadleaf/cypress-like tree flanked tightly by two smaller companion trees; twisted slate-brown trunks and root flares gathered near the lower-center so their ground footpoint is at **(50%, 88%)**; dense overlapping crowns of deep moss-green, blue-green and olive foliage with cool teal shadows, a few rust-brown branch accents and soft warm-grey leaf-tip highlights; low hanging vines around outer edges only. The canopy mass fills roughly the central **78%** of the canvas, widest across the upper-middle, with the trunk bases and a little empty alpha space below. Must read as one bold, dark, leafy silhouette at 25% scale.

**Prompt (paste into Nano Banana):**

```text
A single isolated foreground tree-canopy occluder sprite for a top-down 2.5D fantasy MOBA map, shown in top-down 2.5D orthographic view at about 65 degrees. A tight cluster of three tall ancient Sanctum trees: one massive central broadleaf tree with two smaller companion trees hugging its sides, thick twisted slate-brown trunks with spreading root flares gathered near the lower-center at about 50 percent across and 88 percent down, and a broad dense roof of overlapping foliage filling the central 78 percent of the square canvas, widest across the upper-middle. Deep moss-green, blue-green and olive leaf clusters with cool teal shadows, small rust-brown branch accents, subtle pale warm-grey lit leaf tips, and a few hanging vines around the outer canopy edge; heavier dark value mass underneath so it reads as a solid leafy silhouette when overlaid on top of tiny units. The trunks and root bases remain visible below the canopy near the footpoint, with clean transparent space around all outer leaf tips and below the roots.

Isolated on a clean transparent background: no ground plane, no grass patch, no dirt, no sky, no clouds, no background scenery, no cast shadow, no frame, no border, no text, no UI. All leaf tips, branches and roots stay well inside the canvas with at least 8 percent transparent margin. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and strong readable silhouette, cool key light from upper-left, sea-slate trunks, rich moss greens, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, grass patch, dirt mound, lawn, rectangle, cast shadow, sky, clouds, background scenery, multiple separate tree sprites, cut-off leaf tips, cropped canopy, branches touching canvas edge, pine forest rows, tiny thin needles, noisy speckled foliage, floating trees, isometric camera, side view, flat icon, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, duplicate cluster
```

**Integration notes:**

- **Derived file:** `terrain-canopy-tree-cluster.png` — normalise to **512×512 RGBA** master (export 1024×1024 if extra close-up detail is wanted). Footpoint (50%, 88%); alpha crop keeps ≥8% margin.
- **Display:** suggested draw box **320×320 logical px** at 1536-space (≈213×213 CSS px on the 1024 full map; world canopy ≈ 10×10 tiles). Scale down to 224–288 logical px for smaller tree clusters. The collision footprint is defined by nav/obstacles (e.g. trunk cluster ≈ 1.2–1.8 tiles radius), never by the full canopy alpha.
- **Occlusion usage:** draw this sprite in the **foreground occluder layer** after champions/minions. Sort its base world Y at the trunk footpoint (50%, 88%). When a unit's foot Y is behind the base (north of it, within the canopy projection), let the canopy alpha occlude the unit body; the unit's HP bar, name pill and team ring stay screen-space above. If units under the canopy become too hard to track, apply a slight canopy alpha fade (0.75–0.85) when an allied or enemy unit is directly beneath the crown, rather than fading the unit itself.
- **Alpha is the mask:** no separate black/white mask file is required. If the engine's occlusion pass needs a grayscale mask, derive it from the sprite's alpha channel at build time. Keep the trunk-root area opaque, leaves crisp at edges; no semi-transparent haze across the whole canopy.
- **Placement:** reserve canopy trees for jungle interiors and outer cliff edges, never over lane centers, the mid bridge, river crossings, base sockets, or camp clearings. Overlap two staggered instances at different scales for a denser forest edge if desired.

---

## T-05 · Rooted stone arch occluder (transparent opening)

- **Filename:** `terrain-canopy-stone-arch.png`
- **Purpose:** A monumental ruined stone arch wrapped in roots and crowned with tree canopies. It serves as a foreground occlusion piece and a readable jungle landmark that units can pass through/behind; the arch opening is true transparent alpha so the map and units show through the center.
- **Output / aspect:** **1:1 square.** Generate at **2K (2048×2048)** (4K optional). Transparent PNG, RGBA.
- **Transparency:** **Transparent RGBA.** The open center of the archway must be genuinely empty transparent negative space, identical to the background around the sprite — not black, not fog, not a painted doorway or wall. No ground plane, no backdrop, no frame, no cast shadow.
- **Composition:** Top-down 2.5D orthographic view at about 60–65°. A massive weathered sea-slate gateway arch made of two thick leaning stone pillars (left and right) joined by a chunky broken keystone/lintel, slightly wider at the base, entirely wrapped in thick gnarled roots and olive moss; tree canopies crown the upper-left and upper-right shoulders and spill slightly over the top; a few hanging vines dangle along the outer edges only. The central archway opening is clear, roughly lens/doorway-shaped, occupying about **30–35% of the canvas width and 45–50% of its height** around the middle, fully transparent so the ground and units behind can be seen through it. Outer width spans ~75–80% of the canvas; pillars' ground bases sit at **50% ± 26% width, 88% height**; top crown contacts ~85–90% height. No door, gate, portcullis, wall, or thorn curtain inside the opening.

**Prompt (paste into Nano Banana):**

```text
A single isolated ancient stone-and-root archway occluder sprite for a top-down 2.5D fantasy MOBA map, shown in top-down 2.5D orthographic view at about 60 to 65 degrees. Two thick weathered sea-slate stone pillars lean slightly inward and support a heavy broken stone lintel with a keystone at the top center, forming a monumental open archway. Thick gnarled slate-brown tree roots wrap around both pillars and coil across the lintel; dense dark moss-green and olive tree canopies crown the upper-left and upper-right shoulders and spill across the top of the arch; a few hanging vines dangle along the outer sides only. The stone shows chipped edges, mossy joints and subtle rust-brown lichen. The pillars' bases sit near 50 percent minus 26 percent and 50 percent plus 26 percent horizontally at about 88 percent down the square canvas, and the crown reaches about 88 percent up the canvas, leaving about 8 percent transparent margin around all outer edges.

CRITICAL: the open archway in the center of the sprite — a tall doorway-shaped area about one-third of the canvas width and nearly half its height — is completely EMPTY TRANSPARENT NEGATIVE SPACE, exactly the same as the background outside the sprite. Nothing fills the opening: no door, no gate, no portcullis, no wall, no darkness, no fog, no light beam, no mist, no hanging vines across the center, no ground, no shadow. The camera sees straight through the hole.

Isolated on a clean transparent background: no ground plane, no grass patch, no background scenery, no frame, no border, no text, no UI. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outlines and a strong readable silhouette, cool key light from upper-left, sea-slate stone, moss, umber roots, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, grass patch, dirt, background scenery, filled archway, dark doorway, fog inside arch, mist inside arch, light beam inside arch, door, wooden gate, portcullis, iron bars, wall closing the opening, vines across the opening, closed arch, solid stone slab in the center, canopy blocking the opening, cast shadow, cropped canopy, cropped pillar base, branches touching canvas edge, floating arch, isometric camera, side view, flat icon, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, duplicate arch
```

**Integration notes:**

- **Derived file:** `terrain-canopy-stone-arch.png` — normalise to **512×512 RGBA** master. Footpoint centre at (50%, 88%) with pillar ground bases at ≈ (24%, 88%) and (76%, 88%). Keep the arch opening alpha at **0** through export/compression (verify after WebP/PNG conversion; lossy WebP can fringe transparent holes — use lossless or PNG for this asset).
- **Display:** suggested draw box **260×260 logical px** at 1536-space (≈173 CSS px on the 1024 full map). World width ≈ 8 tiles, pillar footprint ≈ 1.2–1.5 tiles radius each. Align the opening to a walkable jungle trail or a 2–3-tile pass; add two pillar nav blockers at the left/right bases if it becomes a real obstacle.
- **Occlusion usage:** Y-sort by the arch base world Y. Draw in the foreground occluder pass after units. Units walking through the opening show cleanly through the transparent center; units standing north of/behind the top canopy are occluded by the upper arch/canopy. Units between the pillars and behind the lintel can be partially occluded by the pillars and vines naturally via alpha. Do not let the opening turn into an opaque dark shape.
- **Alpha check:** open the final PNG over a bright checker or green background and confirm the opening shows the check/green, not a painted fill. If the generator filled the opening with darkness or a door, use an edit prompt: “make the central doorway opening completely transparent, removing any door, fog, wall, or fill, keeping the stone pillars, roots, and canopy identical” — or reroll with the negative prompt strengthened.

---

## T-06 · River water decal sheet (2×2)

- **Filename:** `decal-river-sheet.png`
- **Purpose:** Four transparent top-down water/foam/lily decals to dress the painted river (subtle shimmer, shallows, plants, whitewater) and to blend regenerated river sections or pit edges. Drawn as low-opacity overlays that can drift/animate or simply enrich the static map.
- **Output / aspect:** **1:1 square.** Generate at **2K (2048×2048)**. Exactly **2 columns × 2 rows** of equal cells (at 2K, each cell is 1024×1024), reading order: top-left, top-right, bottom-left, bottom-right. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Four isolated decals, one per cell; no water rectangle, no ground plane, no panel border, no grid lines, no labels, no frame. Each decal is built from painterly strokes/objects with feathered alpha edges and ≥12% empty transparent margin inside its cell. No cast shadows.
- **Composition:** Four equal cells, each centered on a top-down orthographic decal (slight painterly 2.5D depth only for lily pads):
  - **Top-left — foam arcs & ripple strokes (`decal-river-foam-arcs.png`):** three to four nested crescent current ripples, broken foam flecks, and sparse bright glints; mostly sea-foam `#8BC1C4` / `#C7ECE8` with thin translucent deep-teal `#1C5A69` under-strokes.
  - **Top-right — shallow rings & foam beads (`decal-river-shallow-rings.png`):** a loose cluster of concentric shallow-water ripple rings, tiny foam beads and soft translucent teal `#3E8A94`/`#1C5A69` clear-water tint patches, no rocks.
  - **Bottom-left — lily pads & pale bud (`decal-river-lily-pads.png`):** four to five round lily pads in muted moss/olive green with clean notches, one small pale cream water-lily bud, and a few faint teal reflection strokes beneath them.
  - **Bottom-right — current/whitewater streaks (`decal-river-current-streaks.png`):** long horizontal curving current lines and drifting foam wisps flowing left-to-right, tapering to nothing at both ends, mostly bright foam strokes over small translucent teal streaks.

**Prompt (paste into Nano Banana):**

```text
A 2-by-2 sheet of four isolated river-water decals for a top-down painted fantasy MOBA map, arranged in a square canvas as two equal columns and two equal rows, reading order top-left, top-right, bottom-left, bottom-right. Each cell contains exactly one centered top-down water decal occupying about 70 percent of the cell, with at least 12 percent empty transparent margin around it. There are no panel borders, no divider lines, no labels, no numbers, and no grid.

TOP-LEFT: three or four nested crescent current-ripple arcs with broken foam flecks and a few bright glints, painted in sea-foam pale teal and white-teal with thin translucent deep-teal under-strokes; no dark water rectangle, only foam and ripple strokes with feathered edges.

TOP-RIGHT: a loose cluster of concentric shallow-water ripple rings with tiny bright foam beads and soft translucent clear-teal patches suggesting a sunken shallow pool; no rocks, no ground.

BOTTOM-LEFT: four or five round muted olive-green and moss-green lily pads with clean notches, one small pale cream water-lily bud, and a few faint teal reflection strokes beneath them, isolated with clean alpha edges.

BOTTOM-RIGHT: long horizontal curving current streaks and drifting whitewater foam wisps flowing left to right, tapering away at both ends, bright foam strokes with a little translucent teal current line beneath.

Each decal is isolated on a clean transparent background; no water rectangle, no ground plane, no riverbank, no rocks, no scenery, no frame, no cast shadow, no text, no letters, no numbers, no UI. Top-down orthographic game-decal view. Hand-painted epic-fantasy MOBA game art, painterly brushwork, feathered clean alpha edges, deep teal #0F3542 and #1C5A69 with foam #8BC1C4 and glints #C7ECE8, strong readable shapes, no oversaturated cyan, no neon glow.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, panel divider lines, border frame, grid lines, 3-by-3 grid, extra decals, missing decal, water square, water rectangle, ground plane, riverbank, rocks, fish, boats, characters, creatures, cast shadow, opaque backdrop, checkerboard background, gradient background, heavy dark water fill, neon cyan, glowing magic water, isometric view, low resolution, blurry, photorealistic, photograph, glossy 3D render, anime, pixel art, flat vector, cropped decal, duplicate decals
```

**Integration notes:**

- **Derived files:** slice exact quadrants (1024×1024 at 2K) and normalise each to **512×512 RGBA** with transparent margin:
  - `decal-river-foam-arcs.png` (top-left)
  - `decal-river-shallow-rings.png` (top-right)
  - `decal-river-lily-pads.png` (bottom-left)
  - `decal-river-current-streaks.png` (bottom-right)
- **Display:** draw at 96–200 logical px at 1536-space, source-over or screen blend at **alpha 0.35–0.60**; foam/glint decals can pulse opacity subtly (0.25↔0.55) in code. Keep them off the mid-lane bridge walkway, pit floors, and the river-edge wall/rock silhouettes; cluster foam arcs and current streaks along river flow direction, lily pads only in calm upper-left/lower-right pockets away from bridge current.
- **Sorting:** all four sit in the ground-decal pass beneath units, structures, and canopies.

---

## T-07 · Jungle ground decal sheet (2×2)

- **Filename:** `decal-jungle-ground-sheet.png`
- **Purpose:** Four irregular ground-blend decals (moss, worn earth, forest litter, damp cracked flagstone) for dressing the jungle, softening transitions, and covering seams if the generated clean map is warped or patched during alignment.
- **Output / aspect:** **1:1 square.** Generate at **2K (2048×2048)**. Exactly **2 columns × 2 rows**, reading order top-left, top-right, bottom-left, bottom-right; 1024×1024 cells at 2K. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Each decal is an irregular, feathered alpha patch, not a square tile, with at least 12% transparent margin inside its cell. No ground plane rectangle, no border, no grid, no labels, no cast shadows.
- **Composition:** Four centered top-down decals (~70–78% of each cell), painterly and muted to sit on sea-slate/umber/moss map ground:
  - **Top-left — moss & lichen patch (`decal-jungle-moss-patch.png`):** creeping irregular cushion of olive/moss greens (`#4B6145`, `#75845A`) with dark damp crevices, tiny pale lichen spots, and soft feathered edges; no stones, no flowers.
  - **Top-right — worn earth & pebbles (`decal-jungle-dirt-wear.png`):** packed umber/ochre dirt patch (`#5A4436`, `#9A7C5D`) with scuffed ruts, two tiny root scars, a few small grey pebbles, irregular feathered edges.
  - **Bottom-left — fern, leaf litter & mushrooms (`decal-jungle-leaf-litter.png`):** scattered curved fern fronds, rust-brown and olive fallen leaves, a couple of thin twigs, and three tiny pale cream-cap mushrooms; low, flat scatter with gaps between leaves.
  - **Bottom-right — damp cracked slate flagstones (`decal-jungle-cracked-slate.png`):** an irregular fragment of two or three broken sea-slate paving slabs with dark moss-filled cracks and a thin puddle glint in one seam, ragged feathered edges with alpha gaps; no runes or letters.

**Prompt (paste into Nano Banana):**

```text
A 2-by-2 sheet of four isolated top-down ground-overlay decals for a painted fantasy MOBA jungle map, arranged on a square canvas as two equal columns and two equal rows, reading order top-left, top-right, bottom-left, bottom-right. Each cell contains exactly one centered irregular ground decal occupying about 72 percent of its cell, with soft feathered edges and at least 12 percent empty transparent margin around it. No panel borders, no divider lines, no labels, no numbers, no grid, no ground rectangle, no square tile edges.

TOP-LEFT: an irregular creeping patch of olive-green and moss-green moss and lichen with small dark damp crevices and a few pale lichen flecks, thickest in the center and breaking into soft mossy tufts around the feathered edge; no stones, no flowers.

TOP-RIGHT: an irregular packed-earth patch of muted umber and ochre dirt with subtle scuffed wheel-rut lines, two thin exposed root scars, and a few small grey pebbles, breaking into soft feathered dirt edges; no grass, no water.

BOTTOM-LEFT: a flat scattered layer of curved muted-green fern fronds, rust-brown and olive fallen leaves, two thin twigs, and three tiny pale cream-cap mushrooms, with transparent gaps between the leaves and a soft irregular outline.

BOTTOM-RIGHT: a ragged fragment of two or three broken sea-slate flagstone slabs, cracks filled with dark moss, one thin shallow puddle glint in a seam, broken edges fading out with irregular transparent gaps; no carved runes, no symbols, no letters.

Each decal is isolated on a clean transparent background; no ground plane, no square tile, no scenery, no cast shadow, no frame, no text, no letters, no numbers, no UI. Top-down orthographic game-decal view. Hand-painted epic-fantasy MOBA game art, painterly brushwork, feathered clean alpha edges, muted sea-slate, moss green, umber earth and deep teal accents, even soft cool key light, strong readable shapes, no neon glow.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, carved runes, symbols, panel divider lines, border frame, grid lines, extra decals, missing decal, square tile edges, hard rectangular patch, ground plane, grass field, landscape scene, water pool rectangle, flowers, bright red berries, large rocks, trees, characters, creatures, cast shadow, opaque backdrop, checkerboard background, gradient background, neon colors, oversaturated green, isometric view, low resolution, blurry, photorealistic, photograph, glossy 3D render, anime, pixel art, flat vector, cropped decal, duplicate decals
```

**Integration notes:**

- **Derived files:** slice exact quadrants and normalise to **512×512 RGBA**:
  - `decal-jungle-moss-patch.png` (top-left)
  - `decal-jungle-dirt-wear.png` (top-right)
  - `decal-jungle-leaf-litter.png` (bottom-left)
  - `decal-jungle-cracked-slate.png` (bottom-right)
- **Display:** draw at **110–200 logical px** at 1536-space, source-over at **alpha 0.75–0.95**, optionally with multiply/normal blending for moss/earth. Use for seam coverage after map alignment, trail edges, camp clearing borders, and base/jungle transitions. Keep them off active lane centers unless deliberately covering a seam at low opacity; never cover tower pads, nexus sockets, pit floors, or river water (use T-06 for water).
- **Sorting:** ground-decal pass, below all units and structures.

---

## T-08 · Brush patch sheet (2×2)

- **Filename:** `brush-patch-sheet.png`
- **Purpose:** Four distinct concealment-style brush patches (river reeds, bramble thicket, tall wild-grass ring, broad-leaf jungle shrub) for dressing lane-side/jungle pockets and for future brush/stealth gameplay. Each is an isolated, readable alpha clump that can be used individually or grouped.
- **Output / aspect:** **1:1 square.** Generate at **2K (2048×2048)**. Exactly **2 columns × 2 rows**, reading order top-left, top-right, bottom-left, bottom-right; 1024×1024 cells at 2K. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Each clump is isolated with real alpha, no ground plane, no grass/soil square, no cast shadow, no frame, no grid lines, no labels. Clumps sit on a common implied ground line near 88% of cell height, centered horizontally, fill roughly 65–78% of cell width and 60–78% of cell height, with ≥8% transparent margin and no leaf tips or reeds cut by the cell edge.
- **Composition:** Four isolated top-down 2.5D orthographic (~60°) brush clumps, bold readable silhouettes built from large leaf/blade shapes (not noisy speckle):
  - **Top-left — tall river reeds & cattails (`brush-river-reeds.png`):** dense upright olive-green reed blades with warm straw-ochre tips and several brown cattail seed heads, a fan-shaped clump wider at top than base.
  - **Top-right — bramble thicket (`brush-bramble-thicket.png`):** rounded dome of dark moss-green fern/thorny bramble leaves, a few rust-brown arching canes, sparse tiny warm amber berries; no red berries (avoid team-confusion).
  - **Bottom-left — tall wild-grass ring (`brush-tall-grass.png`):** open-centred ring/oval of tall olive-green grass blades with golden lit tips and a slightly lower dark center, clean eye/brush silhouette; no flowers, no rocks.
  - **Bottom-right — broad-leaf jungle shrub with vines (`brush-jungle-shrub.png`):** layered deep blue-green broad leaves with pale teal leaf highlights, low rounded mound with a few looping curling vines and two upward shoots; no flowers, no trunks.

**Prompt (paste into Nano Banana):**

```text
A 2-by-2 sheet of four isolated brush and thicket clump sprites for a top-down 2.5D fantasy MOBA map, arranged on a square canvas as two equal columns and two equal rows, reading order top-left, top-right, bottom-left, bottom-right. Each cell contains exactly one complete centered brush clump seen from a top-down 2.5D orthographic game view at about 60 degrees, with its base near 88 percent of the cell height and at least 8 percent empty transparent margin around every leaf tip, blade and grid edge. No panel borders, no divider lines, no labels, no numbers, no grid, no ground plane, no soil patch, no cast shadow.

TOP-LEFT: a dense fan-shaped clump of tall river reeds and cattails — upright olive-green reed blades with warm straw-ochre tips and five or six brown cattail seed heads, bold readable blade shapes, wider at the top than at the root base.

TOP-RIGHT: a rounded dome-shaped bramble and fern thicket — dense dark moss-green thorny leaves, a few arching rust-brown bramble canes, and a small scatter of tiny warm amber berries; compact, heavy, dark silhouette; no red berries.

BOTTOM-LEFT: a tall wild-grass clump arranged as an open-centered oval ring — long olive-green blades leaning outward with golden lit tips and a slightly lower darker center, forming a clear brush-like oval silhouette; no flowers, no stones.

BOTTOM-RIGHT: a broad-leaf jungle shrub mound with curling vines — layered deep blue-green broad leaves with pale teal leaf highlights, a low rounded mass with a few looping vines and two short upward shoots; no flowers, no tree trunks.

Each clump is isolated on a clean transparent background; no ground plane, no grass patch, no dirt, no scenery, no frame, no cast shadow, no text, no letters, no numbers, no UI. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outlines and strong readable silhouettes, cool key light from upper-left, moss green, olive, straw ochre, deep blue-green and rust-brown accents, clean alpha edges, strong value grouping, no neon glow.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, panel divider lines, border frame, grid lines, ground plane, grass square, soil patch, cast shadow, extra clumps, missing clump, cut-off leaves, blades touching canvas edge, bright red flowers or berries, oversized trees, thick tree trunks, rocks, characters, creatures, buildings, noisy speckled foliage, repeated copy-pasted clumps, opaque backdrop, checkerboard background, gradient background, neon green, oversaturated colors, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, anime, pixel art, flat vector, duplicate clumps
```

**Integration notes:**

- **Derived files:** slice exact quadrants and normalise to **512×512 RGBA**, footpoint (50%, 88%):
  - `brush-river-reeds.png` (top-left) — river banks, shallow edges, outer jungle pockets.
  - `brush-bramble-thicket.png` (top-right) — deep jungle pockets away from water.
  - `brush-tall-grass.png` (bottom-left) — lane-side concealment brush; the canonical “brush” read.
  - `brush-jungle-shrub.png` (bottom-right) — jungle quadrant corners, camp clearing edges.
- **Display:** single clump draw box **64–112 logical px** at 1536-space (≈43–75 CSS px full map), grouping 2–4 clumps into a brush pocket. World concealment footprint is defined by the future brush zone/nav data, not by leaf alpha.
- **Sorting & concealment:** draw clumps in the Y-sorted unit pass or just behind units by base world Y. For a future “hidden in brush” visual, render the brush sprites once under units and again above concealed units at ~35–45% alpha (or use the same alpha as a soft overlay mask), then let the HUD expose only allowed information. Do not bake a hidden/stealth effect into the sprite.
- **Generation tip:** all four clumps share one cell grid; if the model mixes them up, re-run individual 1:1 prompts using the cell description plus the same style suffix and a transparent background. Verify real alpha and reject any green/magenta chroma remnants after fallback keying.
