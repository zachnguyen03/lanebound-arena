# 07 — Minimap Terrain & Frame

Two prompts deliver the MOBA Exhibition minimap base:

- **M-01 · `minimap-terrain.png`** — an **opaque**, full-bleed, simplified painted schematic of the 48×48 Sanctum Citadel arena. No baked structures, monster icons, champions, dots, text, grid, compass, or UI. It is strictly the ground layer.
- **M-02 · `minimap-frame.png`** — a **transparent-center RGBA** broadcast bezel overlay with an empty 88% inner opening, sea-slate/gold frame, arcane-blue lower-left corner inlay and crimson upper-right corner inlay. It sits on top of the terrain and icons.

All dynamic minimap content (structure icons, camp icons, objective markers, champion dots/rings, pings, viewport rectangle, timers, labels) is drawn in code using the HUD icons from `05-hud-icons.md` (H-01/H-02/H-03) and canvas primitives.

| ID | Master filename | Output / aspect | Transparency | Runtime exports |
|---|---|---|---|---|
| M-01 | `minimap-terrain.png` | 1:1 · 2048×2048 (2K); 4K optional | **Opaque** RGB, full-bleed square | `minimap-terrain-512.png` (512×512 opaque) + `minimap-terrain-256.png` (256×256 opaque) |
| M-02 | `minimap-frame.png` | 1:1 · 2048×2048 (2K); 4K optional | **Transparent RGBA**, inner 88% center alpha = 0 | `minimap-frame-512.png` (512×512 RGBA) + optional `minimap-frame-256.png` (256×256 RGBA) |

## Shared minimap conventions

- **Projection:** Strict top-down plan-view orthographic. No 2.5D tilt, no isometric diamond, no horizon. A minimap is an overhead diagram that must align linearly with world `(x, y)` coordinates.
- **Mapping:** world `(x, y)` in `[0, 48] × [0, 48]` maps linearly to a 512×512 minimap: `px = x / 48 × 512`, `py = y / 48 × 512` (1 world tile = 10.667 px at 512; 5.333 px at 256). The frame overlay shares the exact same 512×512 coordinate frame.
- **Palette continuity:** sea-slate/abyss ground, deep teal river, moss/umber jungle, warm grey-gold lane stone, arcane blue bottom-left (`#4DA3FF`, deep `#0C2138`), crimson top-right (`#4C1528` / crystal `#E44E70`, rim `#F5477A`), antique gold rim `#F2C14E`, HUD field `#080C12`. The minimap is a simplified map, not a bright neon radar.
- **Readability priority:** at 256–512px, the three lanes, diagonal river, and the two tinted base corners must read before any texture. If micro-detail competes with the lanes or river, simplify the detail — the runtime icons/dots need calm areas to sit on.
- **No text / labels / icons baked in either asset.** No N/E/S/W letters, numbers, legends, timers, compass roses, tower/camp/objective icons, champion dots, viewport rectangles, or drop shadows. The app's UI fonts handle every label.

---

## M-01 · Minimap terrain (opaque schematic)

- **Filename:** `minimap-terrain.png`
- **Purpose:** Opaque painted schematic terrain for the minimap panel: blue base lower-left, red base upper-right, three bold lanes, diagonal river with center crossing, four simplified jungle quadrants, and dark outer cliff border under the frame. Serves as the base layer for runtime icon/champion/viewport overlays.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**; 4K (4096×4096) optional. Opaque PNG; final runtime exports **`minimap-terrain-512.png` (512×512 opaque)** and **`minimap-terrain-256.png` (256×256 opaque)**. Full-bleed edge-to-edge square.
- **Transparency:** **Opaque** (RGB, no alpha). The outer ~5–6% of the canvas is dark border/cliff terrain so the frame overlay (M-02) seats cleanly; do not paint transparency, rounded corners, a bezel, or a decorative frame into the terrain.
- **Composition:** Strict top-down orthographic schematic map, square, filling the canvas. Dark sea-slate/abyssal base. **Blue base** lower-left centered ≈ (16.7%, 83.3%): a blue-tinted octagonal/circular paved plaza with a simple glowing blue ring inlay (`#4DA3FF` on deep blue `#0C2138`), **empty — no crystal, tower, or icon**. **Red base** upper-right centered ≈ (83.3%, 16.7%): matching red-tinted plaza with a simple crimson ring inlay (`#E44E70`/`#F5477A` on deep `#351322`/`#4C1528`), **empty — no crystal, tower, or icon**. **Three bold continuous lanes** ~8–10% of map width, light warm slate/parchment-gold paving with crisp dark edges: top lane exits the blue base upward along the left side, rounds the upper-left corner, runs across the top edge, and curves into the red base; mid lane runs straight diagonal from blue base through the exact center to red base; bot lane runs across the bottom edge, rounds the lower-right corner, runs up the right side, and curves into the red base. **River:** saturated deep-teal channel entering from the upper-left interior, flowing diagonally down-right, crossing under the mid lane at the exact center (no gap in the lane/river cross; mid lane passes over as a clean paved bridge strip), and exiting at the lower-right interior; pale teal foam/shore edge makes it pop against the dark ground; it never cuts top or bot lane. **Four jungle quadrants:** muted moss-green and umber blocks between lanes/river, simplified into readable dark-green patches, low boulder clusters and simplified winding path strokes; calm, not noisy. Two subtle empty rounded river-bank pit alcoves (darker circular stone rims open toward the water) in the upper-left/lower-right river reaches, no icons. Outer ~5% dark cliff border band with soft vignette, no drawn frame. Hand-painted schematic style, bold clean colour shapes, only light painterly texture, high contrast between lane stone, teal river, moss jungle and slate background.

**Prompt (paste into Nano Banana):**

```text
Top-down orthographic game minimap terrain for a fantasy MOBA arena, square 1:1 plan view viewed straight from above with no tilt, no isometric angle, no horizon, and no perspective. A simplified, clean, hand-painted schematic of one folded-square three-lane battlefield filling the entire square canvas edge to edge. The base terrain is deep sea-slate and abyssal blue-grey. In the BOTTOM-LEFT corner sits an empty blue-team base plaza centered about one-sixth of the map from the left and bottom edges: a rounded octagonal paved stone courtyard tinted cool blue with a simple glowing arcane-blue circular ring inlay (#4DA3FF on deep blue #0C2138), completely empty of any crystal, tower, statue or icon. In the TOP-RIGHT corner sits an empty red-team base plaza centered about one-sixth of the map from the top and right edges: a matching rounded paved stone courtyard tinted deep crimson with a simple glowing crimson circular ring inlay (#E44E70 and #F5477A on deep #351322), completely empty of any crystal, tower, statue or icon.

Three bold, wide, continuous lanes of light warm slate-grey and pale gold-grey paving with crisp dark edges connect the two plazas, each lane about one-tenth of the map wide: the TOP lane leaves the blue plaza, runs up along the left side, rounds the upper-left corner, runs across the top edge, and curves into the red plaza; the MID lane runs straight diagonally from the blue plaza through the exact center of the map to the red plaza; the BOT lane leaves the blue plaza, runs along the bottom edge, rounds the lower-right corner, runs up the right side, and curves into the red plaza. All three lanes are unbroken, clearly the brightest warm shapes on the map, and easy to follow at 256 pixels.

A saturated deep-teal river enters from the upper-left interior, flows diagonally down-right, passes directly under the MID lane at the exact center where a clean paved bridge strip carries the lane across, and exits at the lower-right interior; the river has pale teal shore edges and a few lighter foam lines so it pops crisply against the dark ground, and it never cuts the top or bottom lane. Two small empty rounded stone-rimmed pit alcoves sit on opposite banks in the upper-left and lower-right river reaches, open to the water and empty. The four interior jungle quadrants between lanes and river are muted moss-green and umber patches with a few simplified dark slate boulder clusters and clean curved dark path strokes, calm and uncluttered rather than noisy. A dark cliff-and-shadow border band about five percent wide runs around all four edges with a soft vignette, but no decorative frame, no bezel, and no rounded corners.

Simplified painted game minimap terrain, bold clean readable colour shapes with light painterly texture, strong contrast between warm lane stone, teal river, muted moss jungle and dark slate ground, designed to sit under small HUD icons. No characters, no champions, no towers, no turrets, no nexus crystals, no statues, no monsters, no dots, no pins, no icons, no arrows, no viewport rectangle, no grid lines, no compass rose, no labels, no letters, no numbers, no text, no UI, no frame, no border decoration. Hand-painted epic-fantasy MOBA game art, painterly brushwork, 1:1 top-down orthographic plan view.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, compass, compass rose, N E S W letters, watermark, logo, UI, HUD, minimap frame, decorative border, bezel, rounded corners, transparent corners, drop shadow, towers, turrets, nexus crystal, obelisks, statues, buildings, portals, champions, characters, minions, monsters, dots, pins, icons, objective markers, camp icons, arrows, path lines, dashed lines, viewport rectangle, grid lines, coordinate grid, heatmap, radar sweeps, rivers crossing the top lane, rivers crossing the bottom lane, broken lanes, missing mid lane, disconnected bases, neutral grey bases, bright neon blue background, neon red background, green radar screen, tilted camera, isometric diamond, 2.5D walls, horizon, sky, perspective, cropped arena, low resolution, blurry, jpeg artifacts, photorealistic, photograph, glossy 3D render, plastic material, anime, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, multiple panels
```

**Integration notes:**

- **Exports & exact sizes:** keep the 2048×2048 master; export **`minimap-terrain-512.png` (512×512 opaque RGB)** as the default base and **`minimap-terrain-256.png` (256×256 opaque)** for compact mode. Do not add an alpha channel to the runtime terrain. If the generated map is slightly off-layout, align it to the canonical anchors below in post before export.
- **World → minimap (512×512) coordinate table** (multiply by 0.5 for 256×256):

| Feature | World (tiles) | 512-space px |
|---|---|---|
| Blue nexus | (8, 40) | (85.3, 426.7) |
| Red nexus | (40, 8) | (426.7, 85.3) |
| Blue fountain | (4.5, 43.5) | (48.0, 464.0) |
| Red fountain | (43.5, 4.5) | (464.0, 48.0) |
| Mid lane × river bridge | (24, 24) | (256.0, 256.0) |
| Top lane upper-left bend | ≈ (4, 8) → (10, 4) | ≈ (42.7, 85.3) → (106.7, 42.7) |
| Top lane top-edge run | y = 4 | y = 42.7 |
| Bot lane bottom-edge run | y = 44 | y = 469.3 |
| Bot lane lower-right bend | ≈ (44, 38) → (44, 24) | ≈ (469.3, 405.3) → (469.3, 256.0) |
| River diagonal | (8, 8) → (24, 24) → (40, 40) | (85.3, 85.3) → (256, 256) → (426.7, 426.7) |
| Suggested baron pit socket | (15, 17) | (160.0, 181.3) |
| Suggested dragon pit socket | (33, 31) | (352.0, 330.7) |

- **Runtime layer order (bottom → top):** (1) `minimap-terrain-512.png` opaque; (2) structure icons from H-02 (`hud-icon-tower-*` 16px CSS, `hud-icon-nexus-*` 20px CSS), alive structures first, dead ones desaturated at 35% alpha; (3) camp icons from H-03 (18px CSS, hide/dim dead camps); (4) objective markers from H-01 (24px CSS, dragon diamond / baron kite); (5) champion dots/rings and attack/ping pulses (code-drawn, e.g. 6–8px team dots with outline + 10px champion ring); (6) viewport rectangle/camera frustum (code-drawn 1.5px paper/blue-white outline with soft fill 0.08); (7) `minimap-frame-512.png` overlay last; (8) labels/timers/legend in app fonts outside or over the frame as needed. All runtime icons are centered at the mapped coordinate; the terrain itself contains no baked icons.
- **Compact 256 mode:** draw terrain 256×256, overlay frame 256×256, and scale icon display sizes to ~0.55× (towers ~9px, nexus ~11px, camps ~10px, objective markers ~14px, champion dots ~4–5px) or show hints only on hover. Never scale a 512 screenshot; re-render at integer sizes for crispness.
- **Visual test:** downscale the approved terrain to 256px and view at arm's length — if any lane or the diagonal river vanishes, repaint that shape larger/brighter in post. If the frame rim hides too much lane edge, widen the lane centres slightly in post rather than changing minimap coordinate mapping.
- **No baked overlay:** if the generator paints a compass, label, dots, tower icons, or a frame, reject or edit those out (“remove the frame/compass/icons and continue the plain terrain and dark border; keep all lanes and the river identical”).

---

## M-02 · Minimap frame overlay (transparent center)

- **Filename:** `minimap-frame.png`
- **Purpose:** Broadcast-style minimap bezel overlay: a chamfered square sea-slate metal/stone frame with antique-gold inner line, subtle blue lower-left and crimson upper-right corner inlays, and a completely transparent center. Drawn on top of the minimap terrain and icons at 512×512 to frame the panel in the MOBA broadcast HUD.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**; 4K optional. Transparent PNG. Final runtime exports **`minimap-frame-512.png` (512×512 RGBA, alpha center 0)** and optional **`minimap-frame-256.png` (256×256 RGBA)**.
- **Transparency:** **Transparent RGBA.** The entire inner **88% × 88%** opening (everything inside the rim, from ~6% inset to ~94% inset on both axes) must be **completely empty transparent alpha 0** — no dark overlay, no vignette, no haze, no map, no icons, no drop shadow filling the center. Only the outer ~6%-wide frame rim and its small corner decorations are opaque. Beyond the chamfered outer corners, alpha is also 0. Outer canvas edges are cleanly cut at the square boundary.
- **Composition:** Centered square frame, symmetrical except for team corner inlays. Outer boundary fills the square canvas; outer corners are clipped with small 45° chamfers (about 11–13% of the frame width), and the inner opening is a matching square with small 45° chamfered/notched corners. Frame rim width ≈ **6% of canvas per side** (≈ 30px at 512; ≈ 15px at 256). Painted beveled bezel: outer edge deep abyssal ink `#09151D`, main body sea-slate `#1B2E3A` → `#2F4854` with weathered stone/metal brush texture, upper-left edges lit cooler/lighter, lower-right edges darker; a thin crisp antique-gold inner line `#F2C14E` with `#6B4A1F` shadow and tiny geometric diamond notches at the four mid-sides; subtle dark inner bevel lip (about 1.5–2px at 512) hugging only the rim. Corner inlays on the rim/corner blocks (do not extend into the opening): **lower-left corner** has a small faceted arcane-blue gem / shield inlay (`#4DA3FF` with `#E8FAFF` glint, deep `#0C2138` seat); **upper-right corner** has a small faceted crimson heart-crystal inlay (`#E44E70` with `#F5477A`/`#FFE3EA` glint, deep `#351322` seat); **upper-left** and **lower-right** corners are plain sea-slate/gold geometric notches with no team colour. No compass letters, no numbers, no icons, no buttons, no dials, no tick marks that read as numbers, no text, no map content. Painted epic-fantasy broadcast HUD bezel, crisp readable at 512 and 256, not photoreal, not chrome sci-fi.

**Prompt (paste into Nano Banana):**

```text
A square decorative minimap frame overlay for a painted fantasy MOBA broadcast HUD, viewed straight-on, 1:1 square. The frame is a clean square bezel whose outer boundary fills the canvas, with its four outer corners clipped by small 45-degree chamfers, and a matching square inner opening with small chamfered notches at its corners. The frame rim is about six percent of the canvas width on every side. The ENTIRE inner opening — the central 88 percent square inside the rim — is completely EMPTY, flat, uniform transparent space: no map, no terrain, no icons, no text, no haze, no vignette, no dark overlay, no drop shadow, no gradient, nothing inside the opening. Only the outer rim and its corner decorations exist.

The bezel is painted as layered weathered sea-slate stone and dark bronze metal with hand-painted bevels: a deep abyssal-ink outer edge (#09151D), a sea-slate main body (#1B2E3A shading to #2F4854), cooler lighter highlights along the upper-left edges, darker lower-right edges, and a thin crisp antique-gold inner line (#F2C14E with #6B4A1F shadow) tracing the inner edge. Small geometric diamond notches sit at the middle of each of the four sides; a subtle dark inner lip hugs only the rim. On the lower-left corner block sits a small faceted arcane-blue gem inlay (#4DA3FF with a pale #E8FAFF glint and deep #0C2138 seat), kept inside the corner frame block. On the upper-right corner block sits a small faceted crimson heart-crystal inlay (#E44E70 with #F5477A and #FFE3EA glint and deep #351322 seat), kept inside the corner frame block. The upper-left and lower-right corner blocks are plain sea-slate and antique-gold geometric notches with no team colour. The lower-left and upper-right gems sit on the corner blocks only and do not protrude into the empty center. There are no buttons, no compass letters, no arrows, no numbers, no tick marks, no runes that look like letters, no map content, no icons, no symbols, and no text anywhere. Outside the chamfered outer corners is also completely empty transparent space.

Crisp painted epic-fantasy game HUD frame, bold simplified geometric shapes, clean alpha edges, high contrast, readable when scaled down to 256 pixels, no background, no opaque center, no checkerboard background, no drop shadow outside the frame.
```

**Negative prompt:**

```text
text, letters, numbers, N E S W, compass, compass rose, arrows, tick marks, dials, buttons, labels, captions, watermark, logo, map terrain, tiny map inside frame, icons, markers, dots, champions, towers, crystals inside center, opaque center, solid center, dark overlay in center, translucent center, fog in center, vignette across center, gradient inside opening, drop shadow in center, drop shadow outside frame, decorative scrollwork, filigree, flowers, skulls, dragons, wings, realistic chrome, sci-fi neon frame, circuitry, plastic 3D render, illustrated scene, background behind frame, square tile backdrop, checkerboard background, bright neon blue, bright neon pink, asymmetric frame, crooked frame, multiple frames, double frame, nested frames, cropped corners, frame thicker than opening, low resolution, blurry, jpeg artifacts, photorealistic, photograph, anime, pixel art, flat vector, oversaturated neon
```

**Integration notes:**

- **Exports & exact sizes:** keep the 2048×2048 master; export **`minimap-frame-512.png` (512×512 RGBA)** and optional **`minimap-frame-256.png` (256×256 RGBA)**. After resampling, verify the inner 88% opening alpha is actually 0 across the full interior (e.g. sample interior pixels / alpha bounding box); if the generator painted a center tint or shadow, use an edit prompt (“clear the entire inner opening to transparent, keep only the frame rim and corner gems identical”) or mask the opening to alpha 0 in post. Do not accept a flat dark glass pane filling the center.
- **Exact geometry at 512×512:** frame rim occupies the outer ~30–31 px on each side; inner opening spans roughly x,y ∈ [31, 481] (≈ 450×450 px, 88% of the canvas). The opening reveals the terrain, structure/camp icons, objective markers, champion dots and viewport rectangle underneath. The frame is drawn last (before any external legend/timer labels). Outer chamfer corners reveal the transparent panel/HUD background behind the minimap wrapper; give the minimap wrapper a dark `#0F151F` panel card behind both layers if needed.
- **At 256×256:** rim is ~15 px per side; the inner opening is ~226×226 px; draw terrain at 256 and frame at 256, never stretch non-uniformly. Keep the frame at `image-rendering: auto` high-quality scaling; no CSS border-image slicing needed.
- **Blending & styling:** draw at 100% opacity with normal source-over. Optional subtle code-driven inner box-shadow just inside the frame edge (a few px, low alpha) can be added over the terrain layer underneath, but the PNG itself stays clean/transparent inside. Do not apply CSS hue-rotate or team tint to the frame; the blue/crimson corner inlays are fixed orientation markers (blue lower-left, red upper-right), matching the arena layout.
- **Layer stack reminder (512):** `minimap-terrain-512.png` → structure icons (H-02) → camp icons (H-03) → objective markers (H-01) → champion dots/rings + ping ripples (code) → viewport rectangle (code) → `minimap-frame-512.png` → external legend/timer text (DOM/UI fonts).
- **HUD fit:** the frame's sea-slate/gold palette is built to sit in the existing `#080C12` / `#0F151F` broadcast panels with `#243044` borders and `#F2C14E` gold accents; it should read as part of the same broadcast package as the scoreboard cluster and team rails. At 512×512 it fits comfortably in a corner panel or inside the slide-in analysis drawer; at 256×256 it works as a compact corner minimap.

---

## Minimap-pass QA summary

- [ ] **M-01** generated at 2K 1:1, opaque full-bleed, no alpha, no frame/bezel, no baked structures/icons/champions/text/grid/compass/dots. Blue plaza bottom-left, red plaza top-right, three continuous bold lanes, diagonal river crossing only mid lane, center bridge at (256, 256) in 512-space.
- [ ] **M-01 runtime exports:** `minimap-terrain-512.png` (512×512 opaque) and `minimap-terrain-256.png` (256×256 opaque); lane/river read clearly at 256; outer dark border seats the frame without hiding lane centers or base plazas.
- [ ] **M-02** generated at 2K 1:1, transparent RGBA, chamfered square bezel with ~6% rim, gold inner line, arcane-blue lower-left inlay, crimson upper-right inlay, plain other corners, no text/numbers/compass/icons/buttons.
- [ ] **M-02 alpha verification:** inner 88% opening is fully transparent (alpha = 0, no centre tint/vignette/shadow/map); outer chamfer corners transparent; only rim and corner gems opaque. `minimap-frame-512.png` + optional `minimap-frame-256.png` exported.
- [ ] **Overlay test:** assemble a mock 512×512 with terrain + H-02 structure icons + H-03 camp icons + H-01 objective markers + code champion dots + viewport rectangle + frame; verify icons sit at exact mapped coordinates, none are clipped by the rim, 24px markers/20px nexus icons stay legible over lanes and river, and the frame sits cleanly on top.
- [ ] **Compact test:** repeat at 256×256 with scaled icon sizes; verify 1:1 alignment between terrain, frame, and mapped world coordinates.
