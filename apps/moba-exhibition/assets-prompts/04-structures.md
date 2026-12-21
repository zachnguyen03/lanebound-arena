# 04 — Structures: Destructible Towers & Nexus Cores

Six sheet prompts deliver every destructible structure sprite for both teams:

- **Outer towers** (blue, red): one 16:9 sheet per team, 3 columns — intact · damaged · destroyed.
- **Inner towers** (blue, red): one 16:9 sheet per team, 3 columns — intact · damaged · destroyed.
- **Nexus cores** (blue, red): one 1:1 sheet per team, 2×2 cells — intact · damaged · exposed · destroyed.

When sliced and normalised, the pack yields **12 tower sprites** and **8 nexus sprites**, all transparent 512×512 RGBA masters with consistent anchors. Existing procedural vector towers/nexuses in `MobaCanvas.tsx` stay untouched by this pack; integration is a separate change.

## Shared structure design language

- **One shared Sanctum architecture for both teams.** Same sea-slate stonework, octagonal/circular stepped plinths, chipped edges, moss in joints, rusty bronze bands, carved abstract geometric rune grooves (never letters), and cool overcast upper-left key light. Blue and red are mirror-fair: same geometry, same size, same ornament density. Team identity is carried only by:
  - **Blue Sanctum:** tall pointed crystal shards, cool arcane-blue glow (`#4DA3FF` body, `#8BD8FF` edge, `#E8FAFF` hot core, `#0C2138` deep energy), calm blue-white rune inlays and white-blue sparks.
  - **Red Sanctum:** flared faceted crimson crystals with blade/wing-like secondary shards, hot rose-crimson glow (crystal `#E44E70`, rim/glow `#F5477A`/`#FF9AB5`, core `#FFE3EA`, deep `#351322`), angular crimson rune inlays and pink-white sparks.
  - Neither team's stone turns into the team colour; keep the stone sea-slate for both, with team colour as emissive crystal, rune grooves, brazier glow tint, and small cloth/trim accents only.
- **Silhouette hierarchy:**
  - **Outer tower:** single slender watch-obelisk on an octagonal stepped plinth. A tapering fluted sea-slate spire carries a single crystal shard cradled at its crown inside a pointed rune-carved arch, plus two low bronze braziers on short posts flanking the front-left and front-right of the plinth. Tall, narrow, clean silhouette.
  - **Inner tower:** unmistakably grander. A two-tier broad octagonal/circular stepped plinth with front steps; **two tall narrow rune-carved stone pylons/buttresses** flanking a taller central spire; a **floating crescent/arc halo of team crystal shards** suspended above the central crown (three to five hanging shards forming an open crown/halo arc); four low braziers around the plinth. The twin flanking pylons + floating shard halo are the instant “inner tower” read.
  - **Nexus core:** a massive concentric stepped dais with carved rune rings, six low obelisk pylons with crystal caps around the rim, two curved stone prongs cradling a huge hovering/rising faceted heart crystal above a central glowing socket. Blue = tall pointed six-sided azure heart crystal over a circular/lobed dais. Red = flared crimson heart crystal with wing-like side shards over an angular notched dais. Both are monumental, symmetric, and read as the win condition.
- **States:**
  - **Intact:** whole geometry, bright full crystal core, calm stable glow, all braziers lit, crisp silhouette.
  - **Damaged:** standing and still clearly the same tower/nexus/team. Cracks and chipped slabs across the stone, crystal fractured with a missing chip/shard and noticeably dimmer flickering glow (roughly 60–70% brightness), 1–2 dead/toppled braziers or chipped pylons, small fallen stone debris at the base. Height stays ~92–96% of intact.
  - **Destroyed:** low broken stump/rubble of the plinth only, no tower body, no standing crystal, no floating halo shards, all crystal dead and desaturated grey-violet/charcoal (no team glow; an optional tiny cold glint/ember is fine but no magic), toppled blocks, scorched/dusty base, both/all braziers dark. Same footprint width and ground line; height about **22–28% of intact** for towers and **26–34%** for nexus.
  - **Exposed (nexus only):** still standing and hovering, but critically unstable. The heart crystal is split open along jagged fractures with its core exposed and overcharged white-hot, edged in its team colour; sharp energy arcs/sparks and a few unstable shards hover close around the crown; rune rings flare at full intensity; two flanking stone prongs are snapped and heat-scorched; silhouette is slightly taller/more jagged than damaged but clearly not destroyed. Do **not** recolour the whole crystal gold; keep team identity obvious. (The HUD's gold “exposed” warning ring is drawn in code.)
- **No baked UI or ground:** transparent sprite sheets — no base ground tile, no grass patch, no cast shadow slab, no camp/range rings, no health bars, no level text, no labels, no panel borders, no divider lines, no checkerboard.
- **Reference usage:** generate **S-01 first**, approve it, then attach it as a reference for S-02 (inner style), S-03/S-04 (red team palette/crystal shape), and their state consistency. Attach the approved clean map (`map-sanctum-citadel-bare.png`) for palette/lighting only. Do not attach the old composite map, which has baked light/geometry differences.

## Sheet layouts, slicing, anchors & draw boxes

### Tower sheets (S-01…S-04)

- **Output:** **16:9 landscape**, generate at **4K (3840×2160)**; 2K fallback (2048×1152). Three equal vertical columns: **left = intact**, **center = damaged**, **right = destroyed**.
- **Cell composition:** In every column the tower base is horizontally centered at **50% of the column width**, ground contact at **86% of the column height** from the top. Intact tower fills about **56–66% of the column width** (plinth footprint; inner towers at the upper end) and **74–80% of the column height**; keep ~8–10% transparent margin above the tip and around the base. No panel dividers, no labels, no numbers, no borders.
- **Slicing & normalization:** slice at exact thirds (each column 1280×2160 at 4K; ≈682.7×1152 at 2K). **Contain-fit** each tall column into a square **512×512 RGBA** master with transparent left/right padding, preserving aspect and the anchor: column coordinates map proportionally, so the intact tower occupies ≈ **33–39% of the square's width** and **74–80% of its height** with footpoint at **(50%, 86%)**. Do not stretch horizontally and do not centre-crop the column.
- **Runtime draw boxes (1536-space logical px; CSS sizes are at the 1024 full-map cap, camera sizes at 1175×660):**

| Structure | Runtime master | Draw box at 1536-space | Full-map CSS box | 1.8× camera box (approx.) | Anchor in master |
|---|---|---|---|---|---|
| Outer tower | 512×512 RGBA | **144×144** logical px | 96×96 px | 198×198 px | (50%, 86%) |
| Inner tower | 512×512 RGBA | **168×168** logical px | 112×112 px | 231×231 px | (50%, 86%) |
| Nexus core | 512×512 RGBA | **224×224** logical px | 149×149 px | 308×308 px | (50%, 78%) |

Because the intact tower occupies 74–80% of the box height, visible outer-tower height is about **69–75 CSS px** on the full map (≈142–155 px on camera) and inner-tower height about **81–88 CSS px** (≈167–181 px on camera). The simulation footprint stays authoritative: tower radius **0.85 world units** (1.7 tiles across ≈ 54 logical px), nexus radius **1.7 world units** (3.4 tiles across ≈ 109 logical px). Align the base plinth centre to that world position; no code alignment from the old baked concept-map spires is assumed.

### Nexus sheets (S-05, S-06)

- **Output:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). **2×2 grid** of equal square cells, no borders/dividers/labels:
  - **Top-left = intact**
  - **Top-right = damaged**
  - **Bottom-left = exposed**
  - **Bottom-right = destroyed**
- **Cell composition:** in every cell the nexus base dais is horizontally centered at **50% of the cell width**, ground contact at **78% of the cell height**. The whole nexus (crown tip to base) fills about **72–80% of the cell height**; the widest part of the dais spans about **54–58% of the cell width**; keep ≥8% transparent margin around the silhouette and ≥8% below the base anchor. No cell borders, labels, numbers, or backgrounds.
- **Slicing & normalization:** slice at exact halves/quarters (2048×2048 cells at 4K; 1024×1024 at 2K) and downscale each to **512×512 RGBA**, preserving the cell anchor at **(50%, 78%)** and all content fractions.
- **Draw box:** 224×224 logical px at 1536-space (149 CSS px box on the 1024 full map; 308 px box on the 1.8× camera). In the 224 box, the dais spans ≈ 121–130 logical px (≈ 3.8–4.1 tiles) and total height ≈ 161–179 logical px (≈ 5.0–5.6 tiles); plinth centre + anchor lands on the nexus world position.

### Derived runtime file manifest

| Sheet | Cell → derived 512×512 RGBA file | State / team |
|---|---|---|
| S-01 `structure-blue-outer-tower-sheet.png` | `tower-blue-outer-intact.png` | Left column · blue outer · intact |
| | `tower-blue-outer-damaged.png` | Center column · blue outer · damaged |
| | `tower-blue-outer-destroyed.png` | Right column · blue outer · destroyed |
| S-02 `structure-blue-inner-tower-sheet.png` | `tower-blue-inner-intact.png` | Left · blue inner · intact |
| | `tower-blue-inner-damaged.png` | Center · blue inner · damaged |
| | `tower-blue-inner-destroyed.png` | Right · blue inner · destroyed |
| S-03 `structure-red-outer-tower-sheet.png` | `tower-red-outer-intact.png` | Left · red outer · intact |
| | `tower-red-outer-damaged.png` | Center · red outer · damaged |
| | `tower-red-outer-destroyed.png` | Right · red outer · destroyed |
| S-04 `structure-red-inner-tower-sheet.png` | `tower-red-inner-intact.png` | Left · red inner · intact |
| | `tower-red-inner-damaged.png` | Center · red inner · damaged |
| | `tower-red-inner-destroyed.png` | Right · red inner · destroyed |
| S-05 `structure-blue-nexus-sheet.png` | `nexus-blue-intact.png` | Top-left · blue nexus · intact |
| | `nexus-blue-damaged.png` | Top-right · blue nexus · damaged |
| | `nexus-blue-exposed.png` | Bottom-left · blue nexus · exposed |
| | `nexus-blue-destroyed.png` | Bottom-right · blue nexus · destroyed |
| S-06 `structure-red-nexus-sheet.png` | `nexus-red-intact.png` | Top-left · red nexus · intact |
| | `nexus-red-damaged.png` | Top-right · red nexus · damaged |
| | `nexus-red-exposed.png` | Bottom-left · red nexus · exposed |
| | `nexus-red-destroyed.png` | Bottom-right · red nexus · destroyed |

**Suggested runtime state selection (presentation-only; thresholds can be tuned):** intact above ~60% HP; damaged at ≤60% and >0% HP; destroyed at 0 HP; exposed when the nexus is alive and the sim's `exposed` flag is true — while exposed, keep the damaged variant for ≤60% HP or use intact under it, and overlay the exposed sprite when the team's inner tower has fallen. The final mapping belongs to code integration; this pack only supplies the art.

---

## S-01 · Blue outer tower — intact · damaged · destroyed sheet

- **Filename:** `structure-blue-outer-tower-sheet.png`
- **Purpose:** Three-state blue outer tower sheet: a slender arcane-blue Sanctum watch-obelisk on an octagonal stepped slate plinth, with matching damaged and destroyed states for destructible tower rendering.
- **Output / aspect:** **16:9 landscape**, generate at **4K (3840×2160)**; 2K fallback (2048×1152). Three equal vertical columns in one row: **intact | damaged | destroyed**. Transparent PNG.
- **Transparency:** **Transparent RGBA.** All three towers isolated; no ground plane, no grass/stone floor, no cast shadow, no frame, no panel borders, no divider lines, no labels/numbers, no UI, no checkerboard.
- **Composition:** One full tower sprite per column, identical camera/scale/position: top-down 2.5D orthographic game view at about 60°, slight front 3/4 elevation, facing bottom of frame. Tower centered at 50% of its column width, ground-contact footpoint at 86% of column height. Intact tower fills ~58–62% of column width (plinth) and ~76% of column height; ≥8% transparent margin above tip and around base; no tip or block cropped. **Left = intact**, **center = damaged (~45% HP, standing)**, **right = destroyed (rubble stump)**. No team text/banner letters; rune grooves are abstract geometric lines/diamonds only.

**Prompt (paste into Nano Banana):**

```text
A three-state sprite sheet of one blue-team outer defensive tower for a top-down 2.5D fantasy MOBA map, arranged in a single horizontal row of three equal vertical columns on a clean transparent background with no panel borders, no divider lines, no labels, and no numbers: LEFT column intact, CENTER column damaged, RIGHT column destroyed. Each tower is shown in the same top-down 2.5D orthographic game view at about 60 degrees, slight front three-quarter elevation, facing the bottom of the frame, centered horizontally at 50 percent of its column width with its base ground-contact footpoint at 86 percent of the column height, at the same scale in every column. The intact tower fills about 60 percent of its column width at the plinth and about 76 percent of its column height, with at least 8 percent transparent margin around the tip and base.

THE TOWER DESIGN (shared by all three columns): a slender Sanctum watch-obelisk. An octagonal stepped plinth of weathered sea-slate masonry with a carved circular base groove, four low corner stone studs and a few moss tufts in the joints; a single tapering fluted sea-slate spire rises from it, inlaid with glowing arcane-blue geometric rune grooves (#4DA3FF, abstract lines and diamonds only, never letters). At the crown, a tall pointed faceted crystal shard of arcane blue (#4DA3FF body, #8BD8FF edge, glowing #E8FAFF core) is cradled inside a pointed rune-carved stone arch. Two low bronze braziers on short stone posts flank the front-left and front-right of the plinth, burning with pale blue-white arcane flames and a soft blue rim glow. Cool stone, blue crystal and rune glow are the only team-colour accents; the masonry stays sea-slate grey.

LEFT — INTACT: pristine, symmetrical, upright; the crystal shard is whole and brightly lit, all rune grooves glow calmly, both braziers burn, crisp clean silhouette.

CENTER — DAMAGED: the same tower still standing upright at nearly full height (about 93 percent), heavily cracked and chipped across the spire and plinth; the crown crystal is fractured with a missing shard and noticeably dimmer flickering blue glow; one brazier has toppled dark and broken, the other still burns weakly; a few fallen stone chunks and dust sit at the base; still unmistakably the same blue outer tower.

RIGHT — DESTROYED: only a low broken stump of the plinth and the bottom third of the spire remains, about one quarter of the intact height, no standing crystal crown, no floating magic, no glow; the shattered crystal shards lie dark grey-blue and lifeless among toppled slate blocks around the same base footprint, both braziers are dark, a little scorch and pale dust on the stones. Same column width and ground line as the other columns.

Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, soft cool key light from upper-left with subtle warm bronze accents, sea-slate stone and moss, arcane blue #4DA3FF team accents, strong value grouping, no text, no letters, no numbers, no UI, no ground plane, no cast shadow, no checkerboard background.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, health bar, level bar, frame, border, panel divider lines, grid lines, ground plane, grass patch, stone floor, cast shadow, checkerboard background, gradient background, red team accents, crimson crystals, pink glow, purple crystal, green crystal, four columns, two columns, missing column, empty column, different tower design between columns, different scale between columns, tower leaning out of frame, cropped crystal tip, cropped plinth, floating tower, absent circular plinth, flat base, twin halo towers, grand cathedral tower, castle, wide fortress, cannon, sci-fi turret, radar dish, robot, thin needle spire, humanoid statue, knight, king, face, banner with letters, readable runes, extra towers, duplicate tower, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, isometric camera, side view, horizon
```

**Integration notes:**

- **Slices:** slice equal thirds, contain-fit each column to 512×512 RGBA, export `tower-blue-outer-intact.png`, `tower-blue-outer-damaged.png`, `tower-blue-outer-destroyed.png` with footpoint (50%, 86%).
- **Draw & state:** outer tower draw box 144×144 logical px (96 CSS full map, 198 camera box). Use intact > 60% HP, damaged ≤ 60% HP, destroyed at 0 HP. Swap states by replacing the sprite; add code hit-flash, small debris/ember particles on the swap, and the blue team range/HP overlays (HUD) above.
- **Reference role:** this sheet is the **style anchor** for S-02, S-03, and S-04. Once approved, attach its intact tower (and damaged/destroyed cells) as references to keep plinth, masonry, camera, and state proportions consistent. Its blue crystal shape is the reference for blue nexus and blue-side tower accents.

---

## S-02 · Blue inner tower — intact · damaged · destroyed sheet

- **Filename:** `structure-blue-inner-tower-sheet.png`
- **Purpose:** Three-state blue inner tower sheet: the grander Sanctum spire with a two-tier stepped plinth, twin flanking rune pylons, and a floating halo/crescent of arcane-blue crystal shards. Instantly distinguishable from the outer tower even at smallest size.
- **Output / aspect:** **16:9 landscape**, generate at **4K (3840×2160)**; 2K fallback (2048×1152). Three equal vertical columns: **intact | damaged | destroyed**. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Isolated sprites; no ground plane, no cast shadow, no panel borders, no divider lines, no labels/numbers, no UI, no checkerboard.
- **Composition:** Same layout and anchors as S-01: each tower centered horizontally at 50% of its column width, ground-contact footpoint at 86% of height, identical scale/camera (top-down 2.5D orthographic ~60°, slight front 3/4 elevation) across all three columns. Intact tower fills ~62–66% of column width at the widest plinth/pylons and ~78% of column height; ≥8% margin above the halo and around the plinth; no floating shard, horn or buttress cropped. Left intact, center damaged (~45% HP, standing), right destroyed. Inner silhouette must stay distinct from an outer tower in all non-destroyed states.

**Prompt (paste into Nano Banana):**

```text
A three-state sprite sheet of one blue-team inner defensive tower for a top-down 2.5D fantasy MOBA map, arranged in a single horizontal row of three equal vertical columns on a clean transparent background with no panel borders, no divider lines, no labels, and no numbers: LEFT column intact, CENTER column damaged, RIGHT column destroyed. Each tower uses the same top-down 2.5D orthographic game view at about 60 degrees, slight front three-quarter elevation, facing the bottom of the frame, centered horizontally at 50 percent of its column width with its base ground-contact footpoint at 86 percent of the column height, at the same scale in every column. The intact tower fills about 64 percent of its column width and about 78 percent of its column height, with at least 8 percent transparent margin around the floating halo shards and base.

THE INNER TOWER DESIGN (shared by all three columns): a grand Sanctum high spire, visibly wider and more imposing than a simple watch-obelisk. A two-tier broad octagonal stepped plinth of weathered sea-slate masonry with a short front stair, carved circular base ring and small moss tufts in the joints. Two tall narrow rune-carved stone pylons rise as flanking buttresses on the left and right of a taller, more ornate central spire. At the crown, an open pointed stone lantern-cage cradles a tall pointed faceted arcane-blue crystal (#4DA3FF body, #8BD8FF edge, #E8FAFF core), and above it floats a clean crescent-arc halo of five separate hanging crystal shards arranged like an open floating crown, clearly separated from the stone by transparent air. Glowing blue geometric rune grooves run up the pylons and central spire (abstract lines and diamonds only, never letters). Four low bronze braziers on short posts sit around the plinth, burning with pale blue-white arcane flames. Sea-slate stone and blue crystal accents only; masonry stays cool slate grey.

LEFT — INTACT: pristine panoramic spire; central crystal bright and whole, all five halo shards hovering at equal height in a clean arc, all runes glowing calmly, all four braziers lit, crisp symmetric silhouette.

CENTER — DAMAGED: the same inner tower still standing upright at about 93 percent of its height, cracked across the central spire, steps and one flanking pylon; the central crystal is fractured with a missing shard and dimmer flickering blue light; the floating halo is broken — only three shards still hover dimly while two have fallen or hang as fading dark fragments near the upper side; two braziers are dark and broken, two still burn weakly; fallen stone chunks and dust sit at the base. Still clearly the grand inner tower and still blue.

RIGHT — DESTROYED: only a low broken stump of the two-tier plinth and the foot of the pylons remains, about one quarter of the intact height, with no central crystal, no floating halo shards, no glow; toppled pylon fragments, broken slate blocks and dark lifeless crystal shards scattered around the same wide base footprint, all braziers dark, a little scorch and pale dust. Same column width and ground line as the other columns.

Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, soft cool key light from upper-left with subtle warm bronze accents, sea-slate stone and moss, arcane blue #4DA3FF team accents, strong value grouping, no text, no letters, no numbers, no UI, no ground plane, no cast shadow, no checkerboard background.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, health bar, level bar, frame, border, panel divider lines, grid lines, ground plane, grass patch, stone floor, cast shadow, checkerboard background, gradient background, red team accents, crimson crystals, pink glow, purple crystal, green crystal, four columns, two columns, missing column, empty column, simple single-spire outer tower, halo missing in intact, floating shards connected by solid stone ring, crystal ring touching spire, different tower design between columns, different scale between columns, leaning tower, cropped halo shards, cropped plinth, floating tower, castle, cathedral, cannon, sci-fi turret, robot, humanoid statue, banner with letters, readable runes, extra towers, duplicate tower, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, isometric camera, side view, horizon
```

**Integration notes:**

- **Slices:** slice equal thirds, contain-fit each column to 512×512 RGBA, export `tower-blue-inner-intact.png`, `tower-blue-inner-damaged.png`, `tower-blue-inner-destroyed.png`, footpoint (50%, 86%).
- **Draw & state:** inner tower draw box 168×168 logical px (112 CSS full map, 231 camera box). Use the same state thresholds as outer towers. Verify outer vs. inner silhouette distinction at 48px width: outer = single spire + two braziers; inner = twin flanking pylons + floating crescent halo of shards + four braziers.
- **Reference pairing:** attach S-01's approved sheet as a reference for stonework, plinth material, brazier design, crystal facets and state consistency. In the damaged cell, make sure at least 2–3 halo shards remain visibly floating; if all shards disappear, the inner read collapses to a generic spire — reroll or edit.
- **Exposed nexus link:** destroying the inner tower exposes the team's nexus. Code can reuse the blue crystal shape/facets from this tower when matching the blue nexus family.

---

## S-03 · Red outer tower — intact · damaged · destroyed sheet

- **Filename:** `structure-red-outer-tower-sheet.png`
- **Purpose:** Three-state red outer tower sheet: the crimson-team mirror of the outer watch-obelisk — identical Sanctum geometry and proportions to S-01, with a flared faceted crimson crystal, angular crimson rune inlays, and rose-crimson glow.
- **Output / aspect:** **16:9 landscape**, generate at **4K (3840×2160)**; 2K fallback (2048×1152). Three equal vertical columns: **intact | damaged | destroyed**. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Isolated sprites; no ground plane, no cast shadow, no panel borders, no divider lines, no labels/numbers, no UI, no checkerboard.
- **Composition:** Identical layout to S-01: top-down 2.5D orthographic ~60°, slight front 3/4 elevation, each tower centered at 50% column width, footpoint at 86% column height, same scale across columns. Intact fills ~58–62% of column width and ~76% of column height; ≥8% transparent margin. Left intact, center damaged (~45% HP, standing), right destroyed. Geometry, plinth, spire, crown arch, brazier positions and proportions must match the blue outer tower; only crystal geometry/glow, rune groove geometry (still abstract), brazier flame tint, and minor trim color change to crimson.

**Prompt (paste into Nano Banana):**

```text
A three-state sprite sheet of one red-team outer defensive tower for a top-down 2.5D fantasy MOBA map, arranged in a single horizontal row of three equal vertical columns on a clean transparent background with no panel borders, no divider lines, no labels, and no numbers: LEFT column intact, CENTER column damaged, RIGHT column destroyed. Each tower is shown in the same top-down 2.5D orthographic game view at about 60 degrees, slight front three-quarter elevation, facing the bottom of the frame, centered horizontally at 50 percent of its column width with its base ground-contact footpoint at 86 percent of the column height, at the same scale in every column. The intact tower fills about 60 percent of its column width at the plinth and about 76 percent of its column height, with at least 8 percent transparent margin around the tip and base.

THE TOWER DESIGN (shared by all three columns; identical Sanctum architecture and proportions to the blue outer tower, only the team crystal and glow change): a slender Sanctum watch-obelisk. An octagonal stepped plinth of weathered sea-slate masonry with a carved circular base groove, four low corner stone studs and a few moss tufts in the joints; a single tapering fluted sea-slate spire rises from it, inlaid with glowing crimson geometric rune grooves (#F5477A, sharp angular chevrons and diamonds, abstract only, never letters). At the crown, a flared faceted crimson crystal — a pointed diamond-heart with two small blade-like side shards — glows hot rose-crimson (crystal body #E44E70, bright rim and glow #F5477A and #FF9AB5, hot core #FFE3EA, deep #351322 inner shadow) inside a pointed rune-carved stone arch. Two low bronze braziers on short stone posts flank the front-left and front-right of the plinth, burning with pale rose-crimson flames and a soft crimson rim glow. Cool sea-slate masonry stays grey; team crimson is the only saturated hue. No team blue anywhere.

LEFT — INTACT: pristine, symmetrical, upright; the flared crimson crystal is whole and brightly lit, all angular rune grooves glow calmly, both braziers burn, crisp clean silhouette.

CENTER — DAMAGED: the same tower still standing upright at nearly full height (about 93 percent), heavily cracked and chipped across the spire and plinth; the crown crystal is fractured with a missing blade shard and noticeably dimmer flickering crimson glow; one brazier has toppled dark and broken, the other still burns weakly; a few fallen stone chunks and dust sit at the base; still unmistakably the same red outer tower.

RIGHT — DESTROYED: only a low broken stump of the plinth and the bottom third of the spire remains, about one quarter of the intact height, no standing crystal crown, no floating magic, no glow; the shattered crystal shards lie dark grey-maroon and lifeless among toppled slate blocks around the same base footprint, both braziers are dark, a little scorch and pale dust on the stones. Same column width and ground line as the other columns.

Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, soft cool key light from upper-left with subtle warm bronze accents, sea-slate stone and moss, team crimson #F5477A and crystal #E44E70 accents, strong value grouping, no text, no letters, no numbers, no UI, no ground plane, no cast shadow, no checkerboard background.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, health bar, level bar, frame, border, panel divider lines, grid lines, ground plane, grass patch, stone floor, cast shadow, checkerboard background, gradient background, blue team accents, cyan crystals, arcane blue glow, purple crystal, green crystal, pure orange fire crystal, lava flow, dragon head, four columns, two columns, missing column, empty column, different tower geometry from blue outer tower, red team tower taller than blue tower, different scale between columns, leaning tower, cropped crystal tip, cropped plinth, floating tower, twin halo towers, grand cathedral tower, castle, wide fortress, cannon, sci-fi turret, robot, humanoid statue, banner with letters, readable runes, extra towers, duplicate tower, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, isometric camera, side view, horizon
```

**Integration notes:**

- **Slices:** slice equal thirds, contain-fit each column to 512×512 RGBA, export `tower-red-outer-intact.png`, `tower-red-outer-damaged.png`, `tower-red-outer-destroyed.png`, footpoint (50%, 86%).
- **Fairness check:** overlay/compare against S-01 at the same draw box (144×144 logical px). Plinth width, spire height, halo-free silhouette, and base footprint must match within a few percent. Team identity must come from crimson crystal `#E44E70` / rim `#F5477A` and rose-crimson glow, not extra spikes or larger size.
- **Reference pairing:** attach S-01 approved sheet as a layout/geometry reference and, once generated, attach S-03 as the red crystal/glow reference for S-04 and S-06. Keep the stone sea-slate, not red.

---

## S-04 · Red inner tower — intact · damaged · destroyed sheet

- **Filename:** `structure-red-inner-tower-sheet.png`
- **Purpose:** Three-state red inner tower sheet: the crimson mirror of the grand inner spire — identical geometry, two-tier plinth, twin flanking rune pylons, four braziers and floating crescent halo as S-02, with a flared faceted crimson heart crystal, blade-like hanging halo shards, and hot rose-crimson glow.
- **Output / aspect:** **16:9 landscape**, generate at **4K (3840×2160)**; 2K fallback (2048×1152). Three equal vertical columns: **intact | damaged | destroyed**. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Isolated sprites; no ground plane, no cast shadow, no panel borders, no divider lines, no labels/numbers, no UI, no checkerboard.
- **Composition:** Identical layout to S-02: top-down 2.5D orthographic ~60°, slight front 3/4 elevation, each tower centered at 50% column width, footpoint at 86% column height, same scale across columns. Intact fills ~62–66% of column width and ~78% of column height; ≥8% transparent margin around halo and base. Left intact, center damaged (~45% HP, standing), right destroyed. Twin pylons + floating halo of separate crystal shards are mandatory in intact and at least partially present in damaged. No blue accents.

**Prompt (paste into Nano Banana):**

```text
A three-state sprite sheet of one red-team inner defensive tower for a top-down 2.5D fantasy MOBA map, arranged in a single horizontal row of three equal vertical columns on a clean transparent background with no panel borders, no divider lines, no labels, and no numbers: LEFT column intact, CENTER column damaged, RIGHT column destroyed. Each tower uses the same top-down 2.5D orthographic game view at about 60 degrees, slight front three-quarter elevation, facing the bottom of the frame, centered horizontally at 50 percent of its column width with its base ground-contact footpoint at 86 percent of the column height, at the same scale in every column. The intact tower fills about 64 percent of its column width and about 78 percent of its column height, with at least 8 percent transparent margin around the floating halo shards and base.

THE INNER TOWER DESIGN (shared by all three columns; identical Sanctum architecture and proportions to the blue inner tower, only the team crystal and glow change): a grand Sanctum high spire. A two-tier broad octagonal stepped plinth of weathered sea-slate masonry with a short front stair, carved circular base ring and small moss tufts in the joints. Two tall narrow rune-carved stone pylons rise as flanking buttresses on the left and right of a taller, more ornate central spire. At the crown, an open pointed stone lantern-cage cradles a large flared faceted crimson heart crystal with two blade-like side wings (crystal body #E44E70, bright rim and glow #F5477A and #FF9AB5, hot core #FFE3EA, deep #351322 inner shadow), and above it floats a clean crescent-arc halo of five separate hanging crimson blade-shaped crystal shards arranged like an open floating crown, clearly separated from the stone by transparent air. Glowing crimson geometric rune grooves run up the pylons and central spire (sharp angular chevrons and diamonds, abstract only, never letters). Four low bronze braziers on short posts sit around the plinth, burning with pale rose-crimson flames. Sea-slate masonry stays cool grey; team crimson is the only saturated hue. No team blue anywhere.

LEFT — INTACT: pristine panoramic spire; central flared crimson crystal bright and whole, all five blade-shaped halo shards hovering at equal height in a clean arc, all runes glowing calmly, all four braziers lit, crisp symmetric silhouette.

CENTER — DAMAGED: the same inner tower still standing upright at about 93 percent of its height, cracked across the central spire, steps and one flanking pylon; the central crystal is fractured with a missing side wing shard and dimmer flickering crimson light; the floating halo is broken — only three shards still hover dimly while two have fallen or hang as fading dark fragments near the upper side; two braziers are dark and broken, two still burn weakly; fallen stone chunks and dust sit at the base. Still clearly the grand inner tower and still crimson red.

RIGHT — DESTROYED: only a low broken stump of the two-tier plinth and the foot of the pylons remains, about one quarter of the intact height, with no central crystal, no floating halo shards, no glow; toppled pylon fragments, broken slate blocks and dark lifeless crystal shards scattered around the same wide base footprint, all braziers dark, a little scorch and pale dust. Same column width and ground line as the other columns.

Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, soft cool key light from upper-left with subtle warm bronze accents, sea-slate stone and moss, team crimson #F5477A and crystal #E44E70 accents, strong value grouping, no text, no letters, no numbers, no UI, no ground plane, no cast shadow, no checkerboard background.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, health bar, level bar, frame, border, panel divider lines, grid lines, ground plane, grass patch, stone floor, cast shadow, checkerboard background, gradient background, blue team accents, cyan crystals, arcane blue glow, purple crystal, green crystal, pure orange fire crystal, lava flow, simple single-spire outer tower, halo missing in intact, floating shards connected by a solid stone ring, crystal halo touching spire, four columns, two columns, missing column, empty column, different tower geometry from blue inner tower, red team tower taller than blue inner tower, different scale between columns, leaning tower, cropped halo shards, cropped plinth, floating tower, castle, cathedral, cannon, sci-fi turret, robot, humanoid statue, banner with letters, readable runes, extra towers, duplicate tower, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, isometric camera, side view, horizon
```

**Integration notes:**

- **Slices:** slice equal thirds, contain-fit each column to 512×512 RGBA, export `tower-red-inner-intact.png`, `tower-red-inner-damaged.png`, `tower-red-inner-destroyed.png`, footpoint (50%, 86%).
- **Fairness check:** compare against S-02 at the 168×168 logical px draw box. Geometry and size match; crimson crystal/flame/runes carry identity. At least 3 halo shards remain visibly floating in the damaged state; all 5 are present and cleanly separated from stone in intact.
- **Reference pairing:** attach S-02 approved sheet for geometry/plinth/layout and S-03 approved sheet for red crystal facets, glow colours, and flame tint. Keep stone cool sea-slate and keep the crystal red-rose, not orange or purple.

---

## S-05 · Blue nexus core — intact · damaged · exposed · destroyed sheet

- **Filename:** `structure-blue-nexus-sheet.png`
- **Purpose:** Four-state blue nexus (core) sheet: a monumental circular/lobed Sanctum dais with six crystal-capped pylons, curved stone prongs, and a huge hovering pointed azure heart crystal, plus damaged, exposed (overcharged/standing), and destroyed states.
- **Output / aspect:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). **2×2 grid** of equal square cells, no borders/dividers/labels: **top-left intact · top-right damaged · bottom-left exposed · bottom-right destroyed**. Transparent PNG.
- **Transparency:** **Transparent RGBA.** All four states isolated; no ground plane, no courtyard floor, no cast shadow, no frame, no panel borders, no divider lines, no labels/numbers, no UI, no checkerboard.
- **Composition:** Each nexus centered horizontally at 50% of its cell width, base ground-contact footpoint at 78% of cell height. Whole nexus (crown tip to base) fills ~72–80% of cell height; widest dais spans ~54–58% of cell width; ≥8% transparent margin around everything, ≥8% below base anchor. Same top-down 2.5D orthographic view (~60°, slight front 3/4 elevation, facing bottom of frame), same scale and camera in all four cells. **Intact state is the visual anchor**; damaged/exposed remain standing; destroyed is a low shattered wreck.

**Prompt (paste into Nano Banana):**

```text
A four-state sprite sheet of the blue-team nexus core for a top-down 2.5D fantasy MOBA map, arranged as two equal columns and two equal rows on a square canvas with no panel borders, no divider lines, no labels, and no numbers: TOP-LEFT intact, TOP-RIGHT damaged, BOTTOM-LEFT exposed, BOTTOM-RIGHT destroyed. Each nexus is shown in the same top-down 2.5D orthographic game view at about 60 degrees, slight front three-quarter elevation, facing the bottom of the frame, centered horizontally at 50 percent of its cell width with its base ground-contact footpoint at 78 percent of the cell height, at the same scale in every cell. In each cell the whole nexus fills about 76 percent of the cell height and the widest part of its dais spans about 56 percent of the cell width, with at least 8 percent transparent margin around the silhouette and below the base.

THE NEXUS DESIGN (shared by all four cells): a monumental circular-lobed Sanctum dais of weathered sea-slate masonry, built as three broad concentric steps with carved glowing arcane-blue geometric rune rings inlaid in the stone (abstract circuit lines and diamonds only, never letters), and small moss tufts in the joints. Six low obelisk pylons with small pointed blue crystal caps stand evenly around the dais rim. At the center, two tall curved stone prongs cradle a glowing circular socket from which a huge faceted six-sided pointed heart crystal of arcane blue rises and hovers upright (#4DA3FF body, #8BD8FF edge light, blazing #E8FAFF core, deep #0B2A4A inner shadow); two thin arcs of floating blue crystal fragments curve upward beside the crystal like a rising rune crescent. Cool sea-slate stone stays grey; blue crystal and blue rune glow are the only saturated hues. No team red anywhere.

TOP-LEFT — INTACT: pristine and symmetrical; the huge pointed heart crystal is whole, bright and steadily hovering above the glowing socket; all six pylon caps glow; the rune rings and prongs are intact; crisp stable silhouette.

TOP-RIGHT — DAMAGED: the same nexus still standing and hovering at nearly full height, heavily cracked across the dais steps and prongs; the giant heart crystal has a missing facet chunk and a long jagged crack across its face, its light noticeably dimmer and flickering; the curved rune arcs are broken into a few dim fragments; one or two pylons are chipped or snapped; broken stone blocks and small dust debris sit on the dais rim; still unmistakably the blue nexus.

BOTTOM-LEFT — EXPOSED: the same nexus still upright and hovering, but critically overcharged and unstable. The heart crystal is split open along jagged fractures, its core exposed and blazing intense white-hot blue-white (#E8FAFF to white) edged in bright arcane blue; sharp erratic blue-white energy arcs and sparks crackle upward around the crown; unstable blue shard fragments levitate and wobble close around the crystal; the rune rings flare at full bright intensity; two side stone prongs are snapped short and heat-scorched (blue-hot honeycomb cracks at the break); the crystal looks taller and more jagged than damaged, clearly alive and dangerous, not destroyed. No re-colouring of the whole crystal gold or red.

BOTTOM-RIGHT — DESTROYED: the dais is broken into a low collapsed stepped ruin about one third of the intact height, its rune rings dark and lifeless; the giant heart crystal is shattered into large dull grey-blue, charcoal and cold slate shards scattered across the cracked dais, with no hovering crystal, no floating crescent shards, no glow, no energy arcs; several pylons toppled, prongs broken to stumps, a little pale dust and scorch on the stones; same footprint width and ground line as the intact version.

Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, soft cool key light from upper-left with subtle warm bronze accents, sea-slate stone and moss, arcane blue #4DA3FF team accents, strong value grouping, no text, no letters, no numbers, no UI, no ground plane, no cast shadow, no checkerboard background.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, health bar, level bar, frame, border, panel divider lines, grid lines, ground plane, courtyard floor, grass patch, cast shadow, checkerboard background, gradient background, red team accents, crimson crystals, pink glow, purple crystal, green crystal, gold crystal, orange crystal, lava, fire, three cells, three columns, five cells, missing cell, empty cell, different nexus design between cells, different scale between cells, small tower, watchtower, obelisk without crystal, simple single pillar, castle, cathedral, humanoid statue, face, robot, sci-fi reactor, mechanical engine, magic portal ring, horizontal hovering crystal, crystal sunk into socket, missing crystal in intact, connected solid halo ring instead of floating shards, all six pylons gone in damaged, intact in destroyed, standing crystal in destroyed, cropped crystal tip, cropped dais, floating dais, banner with letters, readable runes, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, isometric camera, side view, horizon
```

**Integration notes:**

- **Slices:** slice exact quadrants (2048×2048 cells at 4K; 1024×1024 at 2K), downscale each to 512×512 RGBA preserving the anchor, export `nexus-blue-intact.png`, `nexus-blue-damaged.png`, `nexus-blue-exposed.png`, `nexus-blue-destroyed.png`; anchor (50%, 78%).
- **Draw & state:** nexus draw box 224×224 logical px at 1536-space (149 CSS full map, 308 CSS camera box). Keep the same anchor across all four states. In runtime, use the sim's `exposed` flag (inner tower destroyed, nexus alive) to swap from intact/damaged to the exposed sprite, and show the gold warning/pulse ring in code (never baked). On destruction, switch to destroyed + V-04 stone-dust/impact particles; optionally hide the gold exposed ring or fade it out.
- **Reference pairing:** attach S-02's intact blue tower as a reference for the same crystal family, stonework, rune inlay style and lighting; attach S-05's intact cell when regenerating any single state. Exposed must remain unmistakably blue/white-hot, not gold — check its core reads as overcharged white-cyan with blue arcs.
- **Base courtyard fit:** the dais spans ≈ 3.8–4.1 world tiles across, centred on the blue nexus at (16.7%, 83.3%). The bare map's empty circular nexus socket should sit directly under the dais; if the generated map has an oversized painted plaza, align the dais and add a moss/stone decal (T-07) to blend.

---

## S-06 · Red nexus core — intact · damaged · exposed · destroyed sheet

- **Filename:** `structure-red-nexus-sheet.png`
- **Purpose:** Four-state red nexus (core) sheet: the crimson mirror of the Sanctum heart — identical dais scale, six crystal-capped pylons, curved prongs and floating crescent arcs, with an angular notched dais, a huge flared crimson heart crystal with blade-like side shards, and hot rose-crimson glow.
- **Output / aspect:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). **2×2 grid**: **top-left intact · top-right damaged · bottom-left exposed · bottom-right destroyed**. Transparent PNG.
- **Transparency:** **Transparent RGBA.** Isolated states; no ground/courtyard, no cast shadow, no panel borders/dividers/labels/numbers, no UI, no checkerboard.
- **Composition:** Identical layout to S-05: each nexus centered horizontally at 50% of its cell width, base footpoint at 78% of cell height, top-down 2.5D orthographic ~60° slight front 3/4 elevation, same scale across all four cells. Whole nexus fills ~72–80% of cell height; widest dais ~54–58% of cell width; ≥8% transparent margin around everything and below base. Left/top cells share the same geometry as blue; crystal is a flared faceted crimson heart with two blade-like side wing shards; pylons have crimson shard caps; rune inlays are angular crimson chevrons/diamonds (abstract, never letters); dais can have subtle angular notch/rune geometry but stays the same footprint and scale. No blue accents.

**Prompt (paste into Nano Banana):**

```text
A four-state sprite sheet of the red-team nexus core for a top-down 2.5D fantasy MOBA map, arranged as two equal columns and two equal rows on a square canvas with no panel borders, no divider lines, no labels, and no numbers: TOP-LEFT intact, TOP-RIGHT damaged, BOTTOM-LEFT exposed, BOTTOM-RIGHT destroyed. Each nexus is shown in the same top-down 2.5D orthographic game view at about 60 degrees, slight front three-quarter elevation, facing the bottom of the frame, centered horizontally at 50 percent of its cell width with its base ground-contact footpoint at 78 percent of the cell height, at the same scale in every cell. In each cell the whole nexus fills about 76 percent of the cell height and the widest part of its dais spans about 56 percent of the cell width, with at least 8 percent transparent margin around the silhouette and below the base.

THE NEXUS DESIGN (shared by all four cells; identical Sanctum dais scale and proportions to the blue nexus, only the team crystal, rune geometry and glow change): a monumental circular-lobed Sanctum dais of weathered sea-slate masonry, built as three broad concentric steps with faint angular notches and carved glowing crimson geometric rune rings inlaid in the stone (sharp chevrons, blade-lines and diamonds, abstract only, never letters), and small moss tufts in the joints. Six low obelisk pylons with small flared crimson crystal caps stand evenly around the dais rim. At the center, two tall curved stone prongs cradle a glowing circular socket from which a huge flared faceted crimson heart crystal with two blade-like side wing shards rises and hovers upright (crystal body #E44E70, bright rim and glow #F5477A and #FF9AB5, blazing #FFE3EA core, deep #351322 inner shadow); two thin arcs of floating crimson blade-shaped crystal fragments curve upward beside the crystal like a rising rune crescent. Cool sea-slate stone stays grey; crimson crystal and crimson rune glow are the only saturated hues. No team blue anywhere.

TOP-LEFT — INTACT: pristine and symmetrical; the huge flared crimson heart crystal is whole, bright and steadily hovering above the glowing socket; all six pylon caps glow; the angular rune rings and curved prongs are intact; crisp stable silhouette.

TOP-RIGHT — DAMAGED: the same nexus still standing and hovering at nearly full height, heavily cracked across the dais steps and prongs; the giant heart crystal has a missing facet chunk and a long jagged crack across its face, its light noticeably dimmer and flickering; the curved rune arcs are broken into a few dim fragments; one or two pylons are chipped or snapped; broken stone blocks and small dust debris sit on the dais rim; still unmistakably the red nexus.

BOTTOM-LEFT — EXPOSED: the same nexus still upright and hovering, but critically overcharged and unstable. The heart crystal is split open along jagged fractures, its core exposed and blazing intense white-hot rose-white (#FFE3EA to white) edged in bright crimson-rose; sharp erratic pink-white and crimson energy arcs and sparks crackle upward around the crown; unstable crimson blade shard fragments levitate and wobble close around the crystal; the rune rings flare at full bright intensity; two side stone prongs are snapped short and heat-scorched (crimson-hot cracks at the break); the crystal looks taller and more jagged than damaged, clearly alive and dangerous, not destroyed. No re-colouring of the whole crystal gold or orange.

BOTTOM-RIGHT — DESTROYED: the dais is broken into a low collapsed stepped ruin about one third of the intact height, its rune rings dark and lifeless; the giant heart crystal is shattered into large dull grey-maroon, charcoal and cold slate shards scattered across the cracked dais, with no hovering crystal, no floating crescent shards, no glow, no energy arcs; several pylons toppled, prongs broken to stumps, a little pale dust and scorch on the stones; same footprint width and ground line as the intact version.

Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, soft cool key light from upper-left with subtle warm bronze accents, sea-slate stone and moss, team crimson #F5477A and crystal #E44E70 accents, strong value grouping, no text, no letters, no numbers, no UI, no ground plane, no cast shadow, no checkerboard background.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, health bar, level bar, frame, border, panel divider lines, grid lines, ground plane, courtyard floor, grass patch, cast shadow, checkerboard background, gradient background, blue team accents, cyan crystals, arcane blue glow, purple crystal, green crystal, pure orange crystal, lava, fire, redder or taller dais than blue nexus, three cells, three columns, five cells, missing cell, empty cell, different nexus design between cells, different scale between cells, small tower, watchtower, simple single pillar, castle, cathedral, humanoid statue, face, robot, sci-fi reactor, mechanical engine, magic portal ring, horizontal hovering crystal, crystal sunk into socket, missing crystal in intact, connected solid halo ring instead of floating shards, all six pylons gone in damaged, intact in destroyed, standing crystal in destroyed, cropped crystal tip, cropped dais, floating dais, banner with letters, readable runes, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, isometric camera, side view, horizon
```

**Integration notes:**

- **Slices:** slice exact quadrants and downscale each to 512×512 RGBA preserving anchor, export `nexus-red-intact.png`, `nexus-red-damaged.png`, `nexus-red-exposed.png`, `nexus-red-destroyed.png`; anchor (50%, 78%).
- **Fairness check:** compare against S-05 in the same 224×224 draw box. Dais scale, crystal centre height, pylon placement, and silhouette mass should match. Team identity is crimson crystal `#E44E70` / rim `#F5477A` / hot core `#FFE3EA`; do not use orange-red (reserve that for the neutral dragon/embers).
- **Reference pairing:** attach S-05 approved sheet for layout/scale and S-04 approved red tower sheet for crimson crystal facets, glow palette, and rune geometry. Then use this intact cell when regenerating individual states. Exposed must read white-hot rose-white with crimson arcs, not gold — the gold warning ring stays in HUD code.
- **Base courtyard fit:** the dais spans ≈ 3.8–4.1 world tiles across, centred on the red nexus at (83.3%, 16.7%), sitting on the bare map's empty top-right courtyard socket.

---

## Structures-pass QA summary

- [ ] **12 tower sprites + 8 nexus sprites** sliced and normalised to 512×512 RGBA with the exact derived filenames and anchors (towers 50%, 86%; nexus 50%, 78%).
- [ ] **Cell hygiene:** no panel borders, divider lines, labels, numbers, health bars, checkerboard, ground plane, or cast shadow anywhere in the sheets; no state cropped by a cell edge.
- [ ] **Team fairness:** blue and red outer towers match in geometry/size; blue and red inner towers match in geometry/size; blue and red nexus daises match in scale/proportions. Team read is crystal shape/glow + rune inlay + flame tint, with stone staying sea-slate for both.
- [ ] **Tier read:** outer vs. inner towers distinguishable in solid silhouette at 48px width (single spire + 2 braziers vs. twin flanking pylons + floating crescent halo + 4 braziers). Outer ≠ nexus; inner ≠ nexus.
- [ ] **State read:** intact is bright and clean; damaged is cracked/dimmer but upright and still the same tower/team, with inner halo reduced to 2–3 floating shards; exposed nexus is white-hot overcharged with its core split open, standing, and still clearly its team hue; destroyed states are low rubble/stumps with zero magic glow and the same base footprint/ground line.
- [ ] **Colour discipline:** blue = `#4DA3FF` / `#E8FAFF` with slate stone; red = crystal `#E44E70` / rim `#F5477A` / core `#FFE3EA` with slate stone. No orange-red red team, no teal/amber epic-objective palettes, no purple crystals.
- [ ] **Frame & seat test:** drop the 20 sprites onto the approved clean map at the real draw boxes (outer 144, inner 168, nexus 224 logical px at 1536-space), verify plinth centres sit on the nexus sockets, tower pads and structure footprints, and check the 1.8× action-camera scale.
- [ ] **Reference chain:** S-01 approved first; S-02/S-03/S-04/S-05/S-06 generated with approved references; any mismatched pose/state rerolled or edited rather than accepted.
