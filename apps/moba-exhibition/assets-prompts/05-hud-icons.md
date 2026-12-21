# 05 — HUD Icons: Markers, Buffs, Structures & Camps

Three icon sheets cover every small HUD/minimap glyph the MOBA exhibition interface needs. All icons are **painted heraldic glyphs**, deliberately simpler and chunkier than the world sprites so they survive at 16–40 px inside the existing broadcast HUD (`#080C12` / `#0F151F` panels with `#243044` lines and `#F2C14E` gold accents).

| ID | Master sheet filename | Grid | Output / aspect | Alpha | Cells → derived 256×256 RGBA files |
|---|---|---|---|---|---|
| H-01 | `hud-icons-objectives-sheet.png` | 2 × 2 | 1:1 · 4K (4096×4096); 2K fallback | Transparent RGBA | TL `hud-marker-objective-dragon.png` · TR `hud-marker-objective-baron.png` · BL `hud-icon-buff-dragon.png` · BR `hud-icon-buff-baron.png` |
| H-02 | `hud-icons-structures-sheet.png` | 2 × 2 | 1:1 · 4K (4096×4096); 2K fallback | Transparent RGBA | TL `hud-icon-tower-blue.png` · TR `hud-icon-tower-red.png` · BL `hud-icon-nexus-blue.png` · BR `hud-icon-nexus-red.png` |
| H-03 | `hud-icons-camps-sheet.png` | 3 × 2 | 1:1 · 4K (4096×4096); 2K fallback | Transparent RGBA | Row 1: `hud-icon-camp-sentinel.png` · `hud-icon-camp-bramble-brute.png` · `hud-icon-camp-wolves.png` · Row 2: `hud-icon-camp-raptors.png` · `hud-icon-camp-krugs.png` · `hud-icon-camp-scuttle.png` |

> **Scope note:** Objective markers/buffs and camp icons are prepared for the future neutral-objective/camp content pass. Structure icons and the shared icon language can be used as soon as the HUD/minimap work starts. The larger heraldic buff emblems (`emblem-buff-dragon.png`, `emblem-buff-baron.png`) live in `03-objectives.md` (O-07, O-08).

## Shared icon conventions

- **Style:** crisp painted epic-fantasy game HUD icon; bold simplified heraldic silhouette; chunky readable shapes; thick dark outer contour; deep sea-slate enamel backing where a medallion is used; thin painted antique-gold rim (`#F2C14E` upper-left, `#6B4A1F` lower-right); high contrast; subtle painterly highlight, not glossy 3D bevel or flat vector.
- **No text:** no letters, numbers, labels, ribbons with writing, or rune glyphs that look like letters. Any rune-like decoration is abstract geometry.
- **No baked backgrounds:** every icon is **Transparent RGBA**; no opaque background square, no panel, no drop-shadow slab, no checkerboard, no outer frame. Drop shadows/hover rings are applied in code.
- **Do not use team blue or team crimson as primary icon colours except on team-owned assets** (blue tower/nexus icons and the blue-side sentinel badge; red tower/nexus icons and red-side bramble brute badge). Dragon markers/buffs use ember-gold; baron markers/buffs use abyssal violet + toxic teal; neutral camp badges use wolf-grey, raptor teal/ochre, krug stone/moss/amber, and crab river-teal without arcane team glow.
- **Sheet rules:** equal cells, no grid lines/panel borders/dividers, one icon per cell centered in both axes, consistent visual weight/diameter across cells, generous transparent margin. 4K generation is recommended for icon sheets because it yields 2048px cells (2K fallback yields 1024px cells; 1K is only for quickly testing compositions).
- **Downsampling pipeline:** slice cells mathematically, center-crop each icon's tight square alpha bounds, add ~6% transparent padding on every side, resample with a high-quality filter (Lanczos) to the 256×256 master, then export @1x/@2x runtime PNGs. For H-03, the cells are rectangular (3 columns × 2 rows); centre-crop each badge to a tight square before normalising — never stretch to square.
- **Runtime rendering:** draw on integer CSS pixel centres with nearest/linear filtering + `image-rendering: auto` (avoid smooth blurry upscaling); use 2× exports on hi-DPI screens. Do not recolor tower/nexus icons with CSS hue-rotate; the blue/red identity is already painted. For team-neutral emblems/badges, the runtime adds a blue or crimson ring/callout around the icon to show which team owns the buff.
- **Exact sizes at a glance:**

| Asset group | Master | Runtime exports | Typical display size |
|---|---|---|---|
| Objective markers (`hud-marker-objective-dragon/baron.png`) | 256×256 RGBA | @1x 32×32 · @2x 64×64 | **24×24 CSS** on minimap/legend; **40×40 CSS** world objective beacon / callout |
| Buff HUD badges (`hud-icon-buff-dragon/baron.png`) | 256×256 RGBA | @1x 24×24 · @2x 48×48 | **20×20 CSS** in team rail/scoreboard; **32×32 CSS** in callout/feed; use 48–96px O-07/O-08 emblems for banners |
| Structure icons (`hud-icon-tower-blue/red.png`, `hud-icon-nexus-blue/red.png`) | 256×256 RGBA | @1x 32×32 · @2x 64×64 | **16×16 CSS** tower / **20×20 CSS** nexus on minimap; **14×14 CSS** legend; destroyed = code grayscale + 35% alpha |
| Camp icons (`hud-icon-camp-*.png`) | 256×256 RGBA | @1x 24×24 · @2x 48×48 | **18×18 CSS** on minimap; **24×24 CSS** legend/tooltip; **32×32 CSS** optional callout |
| Minimap terrain / frame | see `07-minimap.md` | 512×512 / 256×256 | default minimap **512×512 CSS** (256 at 1× compact) |

---

## H-01 · Objective markers + dragon/baron buff HUD badges (2×2 sheet)

- **Filename:** `hud-icons-objectives-sheet.png`
- **Purpose:** Four objective-related icons in one coherent painted style:
  - Map/world **markers** for the two neutral epic objectives (dragon-like, baron-like) — distinct outer shapes + colours so players can spot them at 24px on the minimap or as a 40px world beacon.
  - Compact **buff HUD badges** for the dragon and baron team buffs — simplified versions of O-07/O-08 for 20–32px team rail/scoreboard/callout slots.
- **Output / aspect:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). **2 columns × 2 rows** of equal square cells (2048×2048 cells at 4K; 1024×1024 at 2K). Transparent PNG.
- **Transparency:** **Transparent RGBA.** Each icon isolated on real transparent alpha, no opaque cell background, no background square/circle behind the icon, no panel borders/dividers, no labels/numbers, no drop shadow slab, no checkerboard.
- **Composition:** One icon per cell, centered horizontally and vertically, filling about 68–72% of its cell with ≥14% transparent margin on every side. Reading order: **top-left** = dragon objective map marker; **top-right** = baron objective map marker; **bottom-left** = dragon buff HUD badge; **bottom-right** = baron buff HUD badge. Markers are upright beacon crests with a short downward pointer tip at the bottom; buff badges are circular medallions. All four share deep sea-slate enamel, thick antique-gold rims, bold simplified heraldic glyphs, and high-contrast creature/flame/crown symbols. Dragon icons are warm ember-gold/orange; baron icons are abyssal violet + pale bone + toxic teal. No team blue `#4DA3FF`, no team crimson `#F5477A`.

**Prompt (paste into Nano Banana):**

```text
A 2-by-2 sprite sheet of four isolated HUD icons for a fantasy MOBA interface, arranged on a square canvas as two equal columns and two equal rows, reading order top-left, top-right, bottom-left, bottom-right, with no panel borders, no divider lines, no labels, no numbers, and no text. Each cell contains exactly one centered icon filling about 70 percent of the cell, isolated on a clean transparent background with generous transparent margin on every side. All four icons share a crisp painted epic-fantasy game HUD style: bold simplified heraldic silhouettes, deep sea-slate enamel fields, thick painted antique-gold rims, high contrast, chunky clearly separated shapes designed to stay readable at 24 pixels, a thick dark outer contour, and subtle hand-painted highlights — not glossy 3D bevels and not flat vector.

TOP-LEFT — DRAGON OBJECTIVE MAP MARKER: a compact upright diamond-shaped beacon crest with a short downward pointer tip at the bottom, a deep sea-slate enamel field, and a thick antique-gold rim. Inside is a bold simplified coiled ember-gold serpent-dragon curving into a ring around a bright central rising flame diamond, using ember orange #FF9E3D, molten gold #FFD37A and a pale #FFF2CC core. Warm gold-orange dominates; the diamond silhouette is instantly distinct at 24 pixels. No ribbon, no letters.

TOP-RIGHT — BARON OBJECTIVE MAP MARKER: a tall pointed hexagonal kite-shaped beacon crest with a short downward pointer tip at the bottom, a deep abyssal-violet enamel field (#2A1E46 and #3C2A6E), and a thick antique-gold rim with one small toxic-teal gem at the bottom point. Inside is a bold simplified horned crown-mask with two curling horn arcs, a tall central crown spike and one bright toxic-teal forehead eye above a teal diamond core (#5FE0B0, pale #DFFFF4, violet #6E4BD9 and #A88CFF). Violet and teal dominate; the tall angular silhouette is clearly different from the diamond dragon marker. No ribbon, no letters.

BOTTOM-LEFT — DRAGON BUFF HUD BADGE: a circular medallion badge of deep sea-slate enamel with a thick antique-gold rim and a tiny ember-orange gem at the top, containing a super-simplified chunky ember-gold coiled serpent-dragon ring around one bright flame-diamond core in #FF9E3D, #FFD37A and #FFF2CC. No tiny scales, no fine filigree, no letters; bold shapes readable at 20 pixels.

BOTTOM-RIGHT — BARON BUFF HUD BADGE: a circular medallion badge of deep sea-slate enamel with a thick antique-gold rim and a tiny toxic-teal gem at the bottom, containing a super-simplified chunky pale-bone and violet horned crown-mask with two thick horn arcs and one large glowing toxic-teal forehead eye above a teal diamond core in #5FE0B0, #DFFFF4 and #6E4BD9. No tiny extra eyes, no fine filigree, no letters; bold shapes readable at 20 pixels.

Crisp painted epic-fantasy game HUD icon, bold simplified heraldic silhouette, deep sea-slate enamel field, thin antique-gold rim, high contrast, centered, symmetrical, clean alpha edges, no text, no letters, no numbers, no UI panels, no background square, no drop shadow, no checkerboard background.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, ribbons, banner writing, watermark, UI panels, health bars, outer frame around canvas, background square, opaque cell background, drop shadow slab, checkerboard background, gradient background, team blue primary color, team crimson primary color, cyan arcane dragon, red dragon, blue gem, crimson gem, skull and crossbones, realistic human face, friendly smiling mascot, cute cartoon animal, thin filigree, cluttered sigil, tiny details, glossy 3D bevel, realistic metal photo, three icons in a cell, two icons merged, missing icon, empty cell, icon touching cell edge, cropped icon, inconsistent icon sizes, low resolution, blurry, jpeg artifacts, photorealistic, photograph, plastic material, anime, chibi, pixel art, flat vector, oversaturated neon
```

**Integration notes:**

- **Cell → derived file (256×256 RGBA after normalising):**
  - Top-left cell → `hud-marker-objective-dragon.png`
  - Top-right cell → `hud-marker-objective-baron.png`
  - Bottom-left cell → `hud-icon-buff-dragon.png`
  - Bottom-right cell → `hud-icon-buff-baron.png`
- **Runtime exports & display:** objective markers export @1x 32×32 / @2x 64×64; draw 24×24 CSS on minimap/legend, 40×40 CSS as world-space objective beacons/callouts (a code-drawn pulse ring may sit behind the beacon; do not bake it). Buff HUD badges export @1x 24×24 / @2x 48×48; draw 20×20 CSS in team rail/scoreboard and 32×32 CSS in feed/callout pills. For 48–96px banners/tooltips use O-07/O-08 emblems instead, not upscaled H-01 badges.
- **Team ownership:** all four icons are team-neutral. If Blue or Red captures a buff, the runtime draws a blue or crimson ring/callback chip around the badge (e.g., 1.5px `#4DA3FF`/`#F5477A` ring + team-colour side bar) and shows the buff timer text in the app font. Never use CSS hue-rotate/recolor on the badge.
- **Minimap/world markers:** in the world, anchor the marker above the pit/monster (e.g., 28–32px above the sprite top) as a floating beacon; on the minimap, center the 24px marker on the pit world position. If a marker overlaps the viewport rectangle, code draw order puts the marker above terrain and below the frame/legend.
- **Reference pairing:** attach O-07/O-08 approved emblems as style references when regenerating H-01 so colours and core symbols match (`hud-icon-buff-dragon` = simplified O-07, `hud-icon-buff-baron` = simplified O-08). If the markers look too similar in grayscale, strengthen outer shape (diamond vs. tall kite hex) before adding interior detail.

---

## H-02 · Turret + nexus HUD icons (2×2 sheet)

- **Filename:** `hud-icons-structures-sheet.png`
- **Purpose:** Four tiny, high-contrast structure glyphs for minimap, scoreboard/legend and callouts: blue tower, red tower, blue nexus, red nexus. No medallion backing — pure painted glyphs with thick dark outlines so they read on top of bright lanes, dark river, and HUD panels at 14–20px. Also usable for the “destroyed” state via runtime grayscale + alpha.
- **Output / aspect:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). **2 columns × 2 rows** of equal square cells (2048×2048 cells at 4K; 1024×1024 at 2K). Transparent PNG.
- **Transparency:** **Transparent RGBA.** Isolated glyphs only — no circular medallion, no background tile, no outer frame, no panel borders/dividers, no labels/numbers, no drop shadow, no checkerboard.
- **Composition:** One glyph per cell, centered horizontally and vertically, filling about 70–74% of its cell height/width with ≥14% transparent margin. Reading order: **top-left** blue tower; **top-right** red tower; **bottom-left** blue nexus; **bottom-right** red nexus. Tower glyphs share the **exact same silhouette, size and stone body** — an upright stepped watch-obelisk (wide octagonal base → tapering dark slate shaft → pointed crystal crown) — only the crystal color shape changes: blue = tall pointed cyan shard, red = flared faceted crimson crystal. Nexus glyphs share the same size and base: a bold faceted diamond heart-crystal hovering just above a shallow curved stone cradle/crescent; blue = pure pointed diamond crystal in arcane blue, red = diamond heart-crystal with two small blade-like side wing shards in crimson. Thick dark sea-slate outline around every glyph, pale cool rim highlight, thin antique-gold base accent, bold chunky shapes readable at 16px. No text/letters.

**Prompt (paste into Nano Banana):**

```text
A 2-by-2 sprite sheet of four isolated HUD glyph icons for fantasy MOBA structures, arranged on a square canvas as two equal columns and two equal rows, reading order top-left, top-right, bottom-left, bottom-right, with no panel borders, no divider lines, no labels, no numbers, and no text. Each cell contains exactly one centered glyph filling about 72 percent of the cell, isolated on a clean transparent background with generous transparent margin. No circular medallions, no background tiles, no square backing shapes: pure bold painted heraldic glyphs with a thick dark sea-slate outer contour, chunky clearly separated shapes, pale cool rim highlights on the upper-left edges, subtle hand-painted shading, a small antique-gold base band, and high contrast so they stay readable at 16 to 20 pixels. Crisp painted epic-fantasy game HUD icon style, not flat vector and not glossy 3D bevel.

TOP-LEFT — BLUE TOWER ICON: a simple bold stepped watch-obelisk glyph — a wide octagonal base stepping in to a tapering dark slate shaft, topped by a tall pointed faceted arcane-blue crystal shard (#4DA3FF body, #8BD8FF bright edge, #E8FAFF core highlight), with a thin antique-gold band at the base and a cool pale rim light along the upper-left stone edge. Blue crystal dominates the read.

TOP-RIGHT — RED TOWER ICON: the exact same stepped watch-obelisk silhouette, size, dark slate stone body, cool upper-left rim light and thin antique-gold base band, but topped by a flared faceted crimson crystal (#E44E70 body, #F5477A and #FF9AB5 bright rim, #FFE3EA core highlight). Rose-crimson crystal dominates the read. No extra spikes, no horns, no larger size.

BOTTOM-LEFT — BLUE NEXUS ICON: a bold faceted diamond heart-crystal glyph hovering just above a shallow curved sea-slate cradle shaped like a small crescent base, the crystal in arcane blue (#4DA3FF body, #8BD8FF bright facet rim, #E8FAFF core highlight), thick dark sea-slate outline, a thin antique-gold curved base accent and cool pale rim light. Reads as the most important blue structure glyph.

BOTTOM-RIGHT — RED NEXUS ICON: the same bold faceted diamond heart-crystal glyph hovering above the same shallow curved sea-slate crescent cradle, at the same size, in team crimson crystal (#E44E70 body, #F5477A and #FF9AB5 facet rim, #FFE3EA core highlight), with two small blade-like secondary crystal shards flaring from its upper-left and upper-right sides, the same thick dark outline, thin antique-gold base accent and cool pale rim light. No extra size increase.

Crisp painted epic-fantasy game HUD icon, bold simplified heraldic silhouette, high contrast, centered, symmetrical, clean alpha edges, no medallion, no background tile, no text, no letters, no numbers, no UI panels, no drop shadow, no checkerboard background.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI panels, health bars, outer frame around canvas, circular medallion, round badge background, square tile backing, opaque background, drop shadow slab, checkerboard background, gradient background, red tower larger than blue tower, blue tower with extra spikes, different tower silhouettes for blue and red, different nexus sizes, red nexus with extra crystal count, blue nexus with side shards, orange-red team crystal, purple crystal, green crystal, gold crystal, realistic tower, castle, cathedral, cannon, sci-fi turret, robot, humanoid statue, 3D chess piece, glossy plastic, three icons in a cell, two icons merged, missing icon, empty cell, cropped icon, inconsistent icon sizes, low resolution, blurry, jpeg artifacts, photorealistic, photograph, anime, chibi, pixel art, flat vector, oversaturated neon
```

**Integration notes:**

- **Cell → derived file (256×256 RGBA):**
  - Top-left → `hud-icon-tower-blue.png`
  - Top-right → `hud-icon-tower-red.png`
  - Bottom-left → `hud-icon-nexus-blue.png`
  - Bottom-right → `hud-icon-nexus-red.png`
- **Runtime exports & display:** export @1x 32×32 and @2x 64×64 PNG for all four. On the minimap draw towers at **16×16 CSS** and nexuses at **20×20 CSS**, centered on the structure's world-mapped coordinate; in the HUD legend/scoreboard use **14×14 CSS**. At 14–16px, do not add extra code padding beyond 1px; the glyphs already include transparent margin for the dark outline.
- **Destroyed state:** no extra prompt/sheet. Render the same `hud-icon-tower-*.png` / `hud-icon-nexus-*.png` with CSS filter `grayscale(1) brightness(0.65)` and opacity **0.35**, optionally scaled to 0.9. Dead structures can also be drawn beneath alive ones. If a neutral grey “broken” glyph is ever required, derive it in code rather than generating another icon set.
- **Minimap layering:** terrain → alive structures (nexus icons below towers if overlapping) → camp icons → objective markers → champion dots/rings (code) → frame overlay (`minimap-frame.png`) → viewport rectangle (code). Team markers in world space/scoreboard should use the same blue/red tokens: blue `#4DA3FF`, crimson `#F5477A`; Painted tower icons already carry their team hue; do not tint further.
- **Reference pairing:** once S-01/S-03/S-05/S-06 structures exist, attach their intact sprites to H-02 regeneration as a style reference so the glyphs’ crystal shapes match the world sprites (tall pointed blue shard; flared crimson with side blades; hovering diamond/crescent nexus). If the generator adds circular badges anyway, reject and reroll — the no-medallion glyph look is intentional for 16px minimap readability.

---

## H-03 · Jungle camp HUD icons (3×2 sheet)

- **Filename:** `hud-icons-camps-sheet.png`
- **Purpose:** Six small circular medallion badges for the jungle camps, one per camp creature/group, for minimap camp markers, legend/tooltips and objective/camp callouts. Each glyph is a super-simplified heraldic read of its camp sprite (C-01…C-06) and its accent color, so players can match icon to creature at a glance.
- **Output / aspect:** **1:1 square**, generate at **4K (4096×4096)**; 2K fallback (2048×2048). **3 columns × 2 rows** of equal rectangular cells (≈ 1365×2048 at 4K; ≈ 683×1024 at 2K). Transparent PNG.
- **Transparency:** **Transparent RGBA.** Isolated circular medallion badges only, one per cell, centered in its cell with generous transparent margin; no panel borders, no divider lines, no labels/numbers/letters, no text, no opaque cell backgrounds, no drop shadow slab, no checkerboard.
- **Composition:** Six equal-diameter circular badges, each centered horizontally and vertically in its cell, comfortably inside the cell (about 55% of cell width, with ≥10% transparent margin to every cell edge). All badges share the same painted HUD style: deep sea-slate enamel medallion field, thick antique-gold rim (warm highlight upper-left, dark shadow lower-right), subtle thick dark outer contour, bold super-simplified heraldic creature glyph inside, chunky high-contrast shapes readable at 18px, subtle painted highlights — not photoreal cameos, not flat vector. Reading order:
  - **Row 1, left** — Tidebound Sentinel badge: blocky stone-golem head-and-shoulders glyph, sea-slate rock with two bright arcane-blue eyes and a glowing arcane-blue crystal chest core, tiny moss accents; blue sentinel identity.
  - **Row 1, center** — Crimson Bramble Brute badge: hunched beast-head glyph with twisted branch antlers, dark moss-green/umber silhouette, two glowing team-crimson eyes and a small crimson resin diamond on its brow; crimson bramble identity.
  - **Row 1, right** — Mistfang Wolf Pack badge: crisp pale ice-grey wolf head facing forward with pointed ears, dark nose, warm amber eyes; neutral cool grey.
  - **Row 2, left** — Reedtalon Raptor Swarm badge: sharp teal-and-ochre raptor bird head in profile facing left with a tall swept rust-ochre crest, hooked pale beak and bright amber eye, three crisp crest-feather strokes; neutral teal/ochre.
  - **Row 2, center** — Shaleback Krug Duo badge: two rounded mossy sea-slate boulder creatures side by side, one large on the left and one small on the right, each with tiny warm amber eyes and a branching amber-gold crack across the larger one; neutral stone/moss with amber cracks.
  - **Row 2, right** — Tideback Scuttler badge: wide low deep-teal crab glyph with two rounded claws spread to the sides, two bright cyan-white shell glints and two tiny warm amber eyes, clean low W-shaped silhouette; neutral river-teal.

**Prompt (paste into Nano Banana):**

```text
A sprite sheet of six isolated circular HUD camp badge icons for a fantasy MOBA interface, arranged on a square canvas as three equal columns and two equal rows, reading order row one left-to-right: sentinel badge, bramble brute badge, wolf pack badge; row two left-to-right: raptor swarm badge, krug duo badge, scuttle crab badge. There are no panel borders, no divider lines, no labels, no numbers, and no text. Each cell contains exactly one centered circular medallion badge, all six the same diameter, comfortably inside the cell with generous transparent margin to every cell edge, isolated on a clean transparent background. All six share one crisp painted epic-fantasy HUD icon style: a deep sea-slate enamel medallion field, a thick painted antique-gold rim lit warm on the upper-left and shadowed on the lower-right, a thick dark outer contour, a bold super-simplified heraldic creature glyph inside, high contrast, chunky clearly separated shapes readable at 18 pixels, and subtle hand-painted highlights — not flat vector and not a glossy 3D bevel.

ROW 1, LEFT — SENTINEL BADGE: inside the medallion, a blocky stone-golem head-and-shoulders glyph of sea-slate rock with two bright arcane-blue eyes and a glowing faceted arcane-blue crystal core in its chest; tiny olive moss accents on the shoulders. Blue eyes and blue chest core dominate the read.

ROW 1, CENTER — BRAMBLE BRUTE BADGE: inside the medallion, a bold hunched beast head with twisted branch antlers, a dark moss-green and umber bark silhouette, two glowing team-crimson eyes and a small crimson resin diamond on its brow. Crimson eyes and brow gem dominate the read; no blue.

ROW 1, RIGHT — WOLF PACK BADGE: inside the medallion, a crisp pale ice-grey wolf head facing forward with pointed ears, a dark nose and bright warm amber eyes, a bold clean silhouette; neutral cool grey, no blue or crimson glow.

ROW 2, LEFT — RAPTOR SWARM BADGE: inside the medallion, a sharp teal-and-ochre raptor bird head in profile facing left with a tall swept rust-ochre feather crest, a hooked pale beak, three crisp crest-feather strokes and a bright warm amber eye; neutral teal and ochre, no team blue or crimson glow.

ROW 2, CENTER — KRUG DUO BADGE: inside the medallion, two rounded mossy sea-slate boulder creatures side by side — one large on the left and one small on the right — each with tiny warm amber eyes, and a branching amber-gold crack on the larger one. Neutral stone and moss with amber-gold cracks; no team blue or crimson glow.

ROW 2, RIGHT — SCUTTLE CRAB BADGE: inside the medallion, a wide low deep-teal crab glyph with two rounded claws spread to the sides, two bright cyan-white shell glints and two tiny warm amber eyes, clean low wide silhouette; neutral river teal, no team blue crystal and no crimson glow.

Crisp painted epic-fantasy game HUD icon, bold simplified heraldic silhouette, deep sea-slate enamel field, antique-gold rim, high contrast, centered, clean alpha edges, no text, no letters, no numbers, no UI panels, no background square, no drop shadow, no checkerboard background.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI panels, health bars, outer frame around canvas, square badge backing, opaque cell backgrounds, drop shadow slab, checkerboard background, gradient background, more than six icons, missing icon, empty cell, merged cells, two icons in one cell, different badge diameters, absent gold rim, non-circular badges, realistic animal photograph, cute cartoon pet, mascot face, chibi, anime, three-eyed wolf, extra animals, dragon, golem full body, human face, knight, detailed landscape, team blue glow on wolf or crab or raptor or krug, team crimson glow on wolf or crab or raptor or krug, red berries, blood, cropped badge, icon touching cell edge, clustered icons, low resolution, blurry, jpeg artifacts, photorealistic, glossy 3D render, plastic material, pixel art, flat vector, oversaturated neon
```

**Integration notes:**

- **Cell → derived file (256×256 RGBA):**
  - Row 1, left → `hud-icon-camp-sentinel.png`
  - Row 1, center → `hud-icon-camp-bramble-brute.png`
  - Row 1, right → `hud-icon-camp-wolves.png`
  - Row 2, left → `hud-icon-camp-raptors.png`
  - Row 2, center → `hud-icon-camp-krugs.png`
  - Row 2, right → `hud-icon-camp-scuttle.png`
- **Slicing note:** H-03 cells are rectangular (3 cols × 2 rows on a square sheet). After slicing by thirds horizontally and halves vertically, crop each badge to a tight square around its circular rim, add ~6% padding, and resample to 256×256 RGBA; all six badges must end up the same visual diameter.
- **Runtime exports & display:** export @1x 24×24 and @2x 48×48 PNG for all six. On the minimap draw at **18×18 CSS** centered on each camp's world-mapped point (scale the icon down as camps are cleared or hide it; use a code-drawn dim overlay for “camp dead/respawning” rather than a second icon set). Use **24×24 CSS** in the legend/tooltips and **32×32 CSS** in feed/callout pills.
- **Team side / ownership:** Sentinel badge is blue-accented and Bramble Brute badge is crimson-accented, matching the side-specific camps; the four neutral camp badges have no team glow and can be placed on either side. Camp rings/timers are code-drawn text/pips in the app fonts; never bake a level number or timer into the icon.
- **Reference pairing:** when available, attach the approved camp sprites C-01…C-06 to H-03 regeneration as references so shapes/colours stay consistent (blue-core stone golem, crimson-antler bramble beast, pale grey wolf, teal/ochre crested raptor, two mossy boulders with amber cracks, wide teal crab with cyan glints). Do not let the generator add creature bodies or scenery inside the medallion — glyph only.
- **Minimap legibility:** check all six badges + four objective/structure icons over the bright lane stone and dark river at actual minimap scale. If camp badges feel too busy at 18px, reduce the minimap display to 16×16 and keep the 24×24 legend icons as the detailed reference.

---

## HUD-icons pass QA summary

- [ ] **Three sheets generated at 4K 1:1 (or 2K fallback)** with exact grid layouts (H-01 2×2, H-02 2×2, H-03 3×2), equal cells, no dividers/borders/labels/numbers/text, one icon per cell, real transparent alpha.
- [ ] **14 derived 256×256 RGBA files** created with exact names and verified exports (@1x/@2x sizes as listed), transparent backgrounds, consistent padding, consistent icon diameter/weight.
- [ ] **No team-colour leakage:** dragon = ember-gold, baron = abyssal violet + toxic teal; blue/red team colours only on blue/red tower & nexus icons and on the blue-side sentinel / red-side brute camp badges.
- [ ] **Shape & readability:** H-01 dragon diamond marker vs. baron tall kite marker distinct in grayscale; H-01/H-02/H-03 icons tested at 1× and 2× display sizes on `#0F151F` HUD panels and over bright/dark map areas; no icon depends on text or tiny filigree.
- [ ] **Structure fairness:** blue and red tower icons share identical silhouette/size; blue and red nexus icons share identical cradle/size; only team crystal colour/shape changes.
- [ ] **Cross-references:** H-01 buff badges match O-07/O-08 emblem colours/symbols; H-02 glyphs match S-01…S-06 structure crystal language; H-03 glyphs match C-01…C-06 camp sprites and anchor to same camp IDs.
- [ ] **No accidental backplates:** icons contain no opaque background squares, no panel chrome, no drop shadows, no checkerboard pixels; runtime supplies rings, glows, badges and timers.
