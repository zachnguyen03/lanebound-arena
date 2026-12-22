# MOBA art style (rendered 2.5D sprites)

Every unit is modelled and rendered by `scripts/render_pilot.py`, so they share one camera, one light and one shader. Numbers below were measured from `terrain/map-bare.jpg` and `structures/`.

**Camera.** Orthographic, **40° above the ground**, looking north (screen-up). The painted map reads near top-down and the painted structures about 35° (base diamond height/width ≈ 0.6); 40° sits on both and keeps faces visible. Square bases are turned 45°, like the painted structures.

**Light.** Key from the **upper left**, slightly toward the camera: `(-0.62, -0.38, 0.68)` in world axes (x right, y north). Painted tower base: left faces luminance ≈122, right ≈78. Cool rim `#8fc8ff` from the back right. Three bands (cool violet shadow, base colour, warm light) with brush noise that breaks up the band edges. No baked cast shadow.

**Outline.** Champions, camp and tower: dark `#15121a`, 0.028 world units (about 1.3 px at 48 px/unit), around and between parts. Minions have no outline between parts, see below.

**Scale.** The map is 32 px per world unit; pilot sprites are **48 px per unit** and minions **64** (`pxPerUnit`). Screen size at camera zoom 2–3 is 48–72 px per unit. Nominal heights: champion 2.3, melee and caster minion 1.0, siege minion 1.2, super minion 1.35, wolf pack 1.3, tower 3.3 (height above the ground line; weapons may reach higher).

**Shadow** (drawn by the renderer at the foot point): ellipse, `rgba(3,7,12,0.44)`, half-height = 0.46 × half-width; half-width champion 0.55, minion 0.34, camp 1.1 units.

**Palette.**

- Map: grass `#4a5631`, dirt `#5b5a42`, lane stone `#646553`, river `#22434b`, plaza `#69726f`, rock `#555b47`, pine `#36442d`, wall `#2b3e35`
- Leather `#72402c` `#5a3420`; cloth `#58743c` `#2e5d70`; steel `#6c7a8c` `#8b98a8`; skin `#bd8862` `#ad744f`
- Stone `#7d858a` `#59616a`; brass `#a37446`; fur `#737a86` `#434954` `#b9bab4`

**Saturation / value per layer** (HSV, 10th–90th percentile)

| Layer | Saturation | Value | Rule |
| --- | --- | --- | --- |
| Ground | 0.15–0.60 | 0.25–0.45 | Darkest, lowest contrast |
| Props (rock, pine, wall) | 0.10–0.45 | 0.20–0.50 | Stay behind units |
| Units and structures | 0.05–0.75 | 0.15–0.80 | Median value 0.40–0.60, above the ground |
| Effects | 0.10–0.70 | 0.40–1.00 | Brightest layer |

**Team colour.** Minions use a step deeper (blue `#2b69a8`, red `#ab2f47`) so lit cloth does not outshine the champion paintings: tabard and shield (melee), hood and mantle (caster), carriage and pennant (siege), tabard and pauldrons (super). Towers: team colour only in the glow (blue `#8fdcff` `#3aa0f0`, red `#ffb0bd` `#f04070`), stone stays neutral. Champions are team-neutral; the renderer's ring and health bar (`#4da3ff`, `#f5477a`) mark the side.

**Minions.** No brush noise or ink shells: two soft tone steps, one faint broad mottle, ambient occlusion between parts, and a single dark edge `#241b1e` (about 1 px) added to the finished frame. Median value about 0.4 (champion paintings 0.25–0.32). Siege `walk` turns the wheels 120° per cycle (two of six spoke intervals), so it loops.

**Sheets** (`src/assets/moba/pilot/manifest.json` and `src/assets/moba/minions/manifest.json`). One block of 8 direction rows per clip from `row` (and from column `col`, minions only, to keep sheets within 4096 px), frames left to right; direction 0 faces screen-down, then clockwise. Minion `idle` has 2 frames. Towers have one direction and clips `intact`, `damaged`, `destroyed`. The ground point is `(cell / 2, footY)`: draw at `scale = screenPxPerUnit / pxPerUnit`, top-left `(x - cell * scale / 2, y - footY * scale)`. Minions and camps point `cast` at the `attack` rows.

**Rebuild** (about 1 minute on a GPU): in a venv outside the repo, `pip install bpy numpy pillow`, then `python scripts/render_pilot.py` (the first run on a GPU spends about 3 more minutes compiling the ray-tracing kernel); `--check` validates the committed sheets without `bpy`.
