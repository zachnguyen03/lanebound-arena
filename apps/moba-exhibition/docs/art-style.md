# MOBA art style

The painted champions (`hd/`), structures (`structures/`) and camps (`camps/`, `objectives/`) are the reference. Rendered 2.5D art is for minions and for effect objects (shots): `scripts/render_minions.py` and `scripts/render_shots.py` model and render them with one camera, one light and one shader. Numbers below were measured from `terrain/map-bare.jpg` and `structures/`.

**Camera.** Orthographic, **40° above the ground**, looking north (screen-up). The painted map reads near top-down and the painted structures about 35° (base diamond height/width ≈ 0.6); 40° sits on both and keeps faces visible.

**Light.** Key from the **upper left**, slightly toward the camera: `(-0.62, -0.38, 0.68)` in world axes (x right, y north). Painted tower base: left faces luminance ≈122, right ≈78. Cool rim `#8fc8ff` from the back right. No baked cast shadow.

**Outline.** Minions: a single dark edge `#241b1e` (about 1 px) added to the finished frame, none between parts (an ink shell would black out the ambient occlusion).

**Scale.** The map is 32 px per world unit; minion sprites are **64 px per unit** (`pxPerUnit`). The screen shows the square world from an angle, 16:9 (`cameraRig.ts`): the ground is canvas width / 64 × zoom px per unit across and 9/16 of that down, and everything lying on it (map, decals, fog, skill areas) is foreshortened so. Upright art keeps its proportions at 0.75 of the across scale: a unit of art is 48–75 px at zoom 2.7–4.1 on a 1536 px wide canvas. Nominal heights (height above the ground line; weapons may reach higher): champion 1.6, melee and caster minion 0.8, siege minion 0.96, super minion 1.08 (minion sheets are drawn at 80% of their rendered size), tower 3.3.

**Shadow** (drawn by the renderer at the foot point): ellipse, `rgba(3,7,12,0.44)`, half-height = 9/16 × half-width, half-widths in art units; half-width champion 0.38, siege and super minion 0.44, melee and caster minion 0.27, small camp 1.1 units.

**Palette.**

- Map: grass `#4a5631`, dirt `#5b5a42`, lane stone `#646553`, river `#22434b`, plaza `#69726f`, rock `#555b47`, pine `#36442d`, wall `#2b3e35`
- Minions: leather `#6a4030`, boot `#4a3128`, wood `#7c5433`, brass `#a98049`, steel `#6c7a8c` `#8b98a8` `#3f4450`, skin `#b07a57`

**Saturation / value per layer** (HSV, 10th–90th percentile)

| Layer | Saturation | Value | Rule |
| --- | --- | --- | --- |
| Ground | 0.15–0.60 | 0.25–0.45 | Darkest, lowest contrast |
| Props (rock, pine, wall) | 0.10–0.45 | 0.20–0.50 | Stay behind units |
| Units and structures | 0.05–0.75 | 0.15–0.80 | Median value 0.40–0.60, above the ground |
| Effects | 0.10–0.70 | 0.40–1.00 | Brightest layer |

**Team colour.** Minion cloth is blue `#2b69a8`, red `#ab2f47`, deep enough that it does not outshine the champion paintings: tabard and shield (melee), hood and mantle (caster), carriage and pennant (siege), tabard and pauldrons (super). Champions are team-neutral; the renderer's ring and health bar (`#4da3ff`, `#f5477a`) mark the side.

**Minion shading.** No brush noise or ink shells: two soft tone steps (cool violet shadow, base colour, warm light), one faint broad mottle and ambient occlusion between parts. Median value about 0.4 (champion paintings 0.25–0.32). Siege `walk` turns the wheels 120° per cycle (two of six spoke intervals), so it loops.

**Sheets** (`src/assets/moba/minions/manifest.json`). One block of 8 direction rows per clip from `row` and column `col` (to keep sheets within 4096 px), frames left to right; direction 0 faces screen-down, then clockwise. `idle` has 2 frames and `cast` points at the `attack` rows. The ground point is `(cell / 2, footY)`: draw at `scale = screenPxPerUnit / pxPerUnit`, top-left `(x - cell * scale / 2, y - footY * scale)`.

**Rebuild** (about 1.5 minutes on a GPU): in a venv outside the repo, `pip install bpy numpy pillow`, then `python scripts/render_minions.py` (the first run on a GPU spends about 3 more minutes compiling the ray-tracing kernel); `--check` validates the committed sheets without `bpy`.

## Shots (`src/assets/moba/shots/`)

A thing that flies or stands on the ground (arrow, bolt, hook, bucket, block, shell, crystal, ridge, fissure) is a rendered still. Sparks, dust, smears, rings and motes are not: the stage paints those with its own textures in the champion's colour. A new one needs a model and a size in `scripts/render_shots.py` and its key in `SHOT_SPRITES` (`src/stage/fx-recipes.ts`).

- **Object, champion's own.** Shape and colours follow the champion's painting and skill (the arrow has that archer's fletching). No team colour: the trail the stage draws shows the side.
- **View.** Minion camera, pointing +x; the stage turns it into the flight direction and mirrors it when it points left, so it stays lit from above. `flat` things (the fissure) are seen from straight above; `standing` ones (the ridge) are never turned.
- **Scale.** 64 px per unit, 128 for anything under 0.5 units. The size is the longest side at which the stage draws it; a shot may be drawn smaller, never larger. Keep parts chunky: it must read at 24 px on dark and bright ground.
- **Edge.** The minions' dark edge, 1/64 unit at either density. Flames and glowing seams are unshaded.

`python scripts/render_shots.py` rebuilds the sheet (seconds on a GPU, same venv as the minions); `--check` validates the committed one without `bpy`.

## Interface

A broadcast overlay on a stage that fills the window (16:9, centred in any other shape). It is designed at 1920 × 1080 and scaled as a whole (`src/styles.css`, `src/hud/`); no text is below 18 px there, about 12 px at 1366 × 768. What it covers is in `HUD_INSETS` (`src/cameraRig.ts`), so the camera frames the action in what is left.

- **Font.** Barlow Condensed 500/600/700 (`src/assets/fonts/`, OFL). The name plates on the map keep Tomorrow.
- **Colour.** Ink `#eef1ee`, dim `#a3adb0`, panel `#0c1519`, brass `#c9a567`; blue `#3f9bff`, red `#f2436b`. Team is never told by colour alone: side, shape or the word says it too.
- **Style.** Flat panels, square corners, plain words. No glow, no gradient text, no pill shapes. All capitals only for the team names.
- **Item glyphs.** One stroke glyph per item, 24 px view box (`src/hud/items.tsx`); a test asks for one per item.
