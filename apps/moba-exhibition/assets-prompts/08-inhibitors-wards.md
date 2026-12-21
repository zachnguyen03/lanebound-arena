# 08 — Inhibitors & Wards

New structures and vision props introduced by the inhibitor/ward/fog pass. Every asset follows the shared painted epic-fantasy direction in `README.md` §2: cool sea-slate stone, moss/umber wear, azure-vs-crimson team crystal traditions, thick dark silhouettes, warm torch accents, transparent sprite backgrounds, and no baked text.

| ID | Master sheet filename | Grid | Output / aspect | Alpha | Cells → derived RGBA files |
|---|---|---|---|---|---|
| I-01 | `structure-blue-inhibitor-sheet.png` | 2 × 2 | 1:1 · 4K (4096²); 2K fallback | Transparent RGBA | TL intact · TR damaged · BL destroyed/rubble · BR respawn glow |
| I-02 | `structure-red-inhibitor-sheet.png` | 2 × 2 | 1:1 · 4K (4096²); 2K fallback | Transparent RGBA | TL intact · TR damaged · BL destroyed/rubble · BR respawn glow |
| W-01 | `wards-sheet.png` | 2 × 2 | 1:1 · 4K (4096²); 2K fallback | Transparent RGBA | TL blue stealth · TR red stealth · BL blue control · BR red control |
| W-02 | `hud-icons-inhibitor-ward-sheet.png` | 2 × 2 | 1:1 · 4K (4096²); 2K fallback | Transparent RGBA | TL inhibitor blue · TR inhibitor red · BL stealth ward · BR control ward |

## Shared rules

- **Inhibitor footprint:** like an inner structure, ~1.15 world-unit collision radius. The sprite is drawn at the same Y-sorted footpoint as other structures; the bottom-centre of the dais is the anchor.
- **Ward footprint:** 0.35 world unit. Draw at the footpoint with the totem base at the anchor; no baked team ring or timer arc (the renderer draws those).
- **States:** intact = full crystal + glowing runes; damaged = cracked crystal, chipped plinth, dimmer glow, small rubble; destroyed = broken plinth/rubble only, no crystal; respawn glow = ghostly crystal outline with rising motes (for the 4-minute inhibitor respawn wind-up).
- **Team identity:** the same Sanctum stonework silhouette for both teams; only crystal colour, rune geometry and cloth trim differ (blue `#4DA3FF`/`#8BD8FF`/`#E8FAFF`, red `#E44E70`/`#F5477A`/`#FFE3EA`).
- **No baked UI:** no health bars, timers, names, team rings, minimap markers, selection outlines or text. Abstract non-linguistic runes only.

## I-01 · Blue inhibitor — intact / damaged / destroyed / respawn glow (2×2 sheet)

- **Filename:** `structure-blue-inhibitor-sheet.png`
- **Purpose:** World sprite for a blue-owned inhibitor structure in four states.
- **Output / aspect:** 1:1 · 4K (4096×4096), 2K fallback. 2 columns × 2 rows of equal square cells (2048² at 4K). Transparent RGBA.
- **Transparency:** transparent RGBA, no background plane or panel.
- **Composition:** one structure per cell, centered, filling ~70% of the cell height, bottom-aligned with ~8% transparent floor margin. Reading order TL intact, TR damaged, BL destroyed, BR respawn glow. The inhibitor is a broad octagonal stone dais with four low rune pylons and a central floating azure crystal shard held between two curved stone prongs; it should read as a defensive sanctum ward, distinct from the taller tower obelisk and the huge nexus. Intact: tall pointed azure crystal, bright rim, calm blue rune circuit. Damaged: cracked crystal, one broken pylon, dimmed glow, small slate rubble. Destroyed: collapsed dais, snapped prongs, rubble, no crystal, faint residual blue rune embers. Respawn glow: translucent ghost of the crystal with rising blue motes and a faint circular rune floor, no solid stone.

**Prompt (paste into Nano Banana):**

```text
A 2-by-2 sprite sheet of one fantasy MOBA inhibitor structure in four states, arranged on a square canvas as two equal columns and two equal rows, reading order top-left intact, top-right damaged, bottom-left destroyed rubble, bottom-right respawn ghost. Exactly one structure per cell, centered horizontally, bottom-aligned with a small transparent floor margin, filling about 70 percent of the cell height. Transparent background with real alpha, no panel, no border, no divider lines, no labels, no text, no numbers, no UI.

The structure is a broad octagonal sea-slate stone dais with four low rune pylons around a central floating azure crystal shard held between two curved stone prongs, viewed from a consistent top-down 2.5D orthographic angle (about 60 degrees), painted epic-fantasy MOBA art with visible brushwork, chipped sea-worn edges, moss in the joints, rusty iron bands, and a thick dark contour.

TOP-LEFT INTACT: full dais, all four pylons, tall pointed azure crystal #4DA3FF with #8BD8FF rim light and a pale #E8FAFF core, calm geometric blue rune circuit glowing on the floor, subtle upward crystal motes.
TOP-RIGHT DAMAGED: the same silhouette but one pylon broken and leaning, the dais chipped, a long crack through the crystal, dimmer blue glow, a few rubble stones, scattered ember-like blue sparks.
BOTTOM-LEFT DESTROYED: collapsed dais and snapped prongs, no crystal, scattered slate rubble and broken rune stones, faint residual blue rune embers in the cracks, no team glow.
BOTTOM-RIGHT RESPAWN GLOW: a translucent ghostly azure crystal outline rising from a faint circular rune floor with drifting blue motes, no solid stone dais, mostly transparent.

Painted epic-fantasy MOBA structure sprite, cool sea-slate stone, moss and rust, azure blue crystal, thick dark outline, readable silhouette, top-down 2.5D orthographic, clean alpha edges, no text, no letters, no numbers, no health bars, no UI, no background.
```

**Negative prompt:** photorealistic, glossy plastic 3D, isometric perspective, horizon, vanishing point, text, letters, numbers, UI, health bar, team ring, selection circle, minimap icon, red team crystal, warm orange dominant, opaque background, checkerboard, drop shadow slab, blurry edges, extra structures, duplicated crystal.

**Integration notes:** draw at the inhibitor footpoint with the renderer's team ring/timer. Destroyed state stays until respawn; use the ghost cell during the final 5 s before respawn. HP bar and "INHIBITOR" label are code-drawn.

## I-02 · Red inhibitor — intact / damaged / destroyed / respawn glow (2×2 sheet)

- **Filename:** `structure-red-inhibitor-sheet.png`
- **Purpose:** World sprite for a red-owned inhibitor structure in four states.
- **Output / aspect:** 1:1 · 4K (4096×4096), 2K fallback. 2 columns × 2 rows of equal square cells. Transparent RGBA.
- **Transparency:** transparent RGBA, no background plane or panel.
- **Composition:** mirror the blue inhibitor's silhouette and scale exactly, swapping to flared crimson crystal blades and angular crimson rune inlays. Reading order TL intact, TR damaged, BL destroyed, BR respawn glow.

**Prompt (paste into Nano Banana):**

```text
A 2-by-2 sprite sheet of one fantasy MOBA inhibitor structure in four states, arranged on a square canvas as two equal columns and two equal rows, reading order top-left intact, top-right damaged, bottom-left destroyed rubble, bottom-right respawn ghost. Exactly one structure per cell, centered horizontally, bottom-aligned with a small transparent floor margin, filling about 70 percent of the cell height. Transparent background with real alpha, no panel, no border, no divider lines, no labels, no text, no numbers, no UI.

The structure is a broad octagonal sea-slate stone dais with four low rune pylons around a central floating crimson crystal heart held between two curved stone prongs, viewed from a consistent top-down 2.5D orthographic angle (about 60 degrees), painted epic-fantasy MOBA art with visible brushwork, chipped sea-worn edges, moss in the joints, rusty iron bands, and a thick dark contour. The silhouette and dais proportions are identical to a blue-team inhibitor; only the crystal and runes differ.

TOP-LEFT INTACT: full dais, all four pylons, flared crimson crystal blades #E44E70 with #F5477A rim light and a hot #FFE3EA core, angular crimson rune circuit glowing on the floor, subtle upward crystal motes.
TOP-RIGHT DAMAGED: one pylon broken and leaning, chipped dais, a long crack through the crystal, dimmer crimson glow, a few rubble stones, scattered sparks.
BOTTOM-LEFT DESTROYED: collapsed dais and snapped prongs, no crystal, scattered slate rubble and broken rune stones, faint residual crimson embers, no team glow.
BOTTOM-RIGHT RESPAWN GLOW: a translucent ghostly crimson crystal outline rising from a faint circular rune floor with drifting rose motes, no solid stone dais, mostly transparent.

Painted epic-fantasy MOBA structure sprite, cool sea-slate stone, moss and rust, crimson crystal, thick dark outline, readable silhouette, top-down 2.5D orthographic, clean alpha edges, no text, no letters, no numbers, no health bars, no UI, no background.
```

**Negative prompt:** photorealistic, glossy plastic 3D, isometric perspective, horizon, text, UI, health bar, team ring, selection circle, blue team crystal, opaque background, checkerboard, drop shadow slab, blurry edges, extra structures.

**Integration notes:** same anchor and code overlays as I-01; keep both team sprites identical in footprint so Y-sort and occlusion match.

## W-01 · Ward totems — blue/red stealth and control (2×2 sheet)

- **Filename:** `wards-sheet.png`
- **Purpose:** Four small world totems for placed vision wards.
- **Output / aspect:** 1:1 · 4K (4096×4096), 2K fallback. 2 columns × 2 rows of equal square cells. Transparent RGBA.
- **Transparency:** transparent RGBA, no ground plane baked (the renderer draws the faint base ring).
- **Composition:** TL blue stealth, TR red stealth, BL blue control, BR red control. Each is a small standing totem ~70% of its cell height with a pointed stone base, a lantern-like crystal head and a tiny hanging rune charm. Stealth wards are slender, leaf-shaped, dimmer, with a single eye-like crystal slit. Control wards are wider, crowned with a short three-prong finial and a brighter ring of runes, clearly more important at a glance. Team colours follow the shared palette; control wards add antique-gold trim.

**Prompt (paste into Nano Banana):**

```text
A 2-by-2 sprite sheet of four fantasy MOBA vision ward totems, arranged on a square canvas as two equal columns and two equal rows, reading order top-left blue stealth, top-right red stealth, bottom-left blue control, bottom-right red control. Exactly one totem per cell, centered, standing on the transparent floor, filling about 70 percent of the cell height. Transparent background with real alpha, no panel, no border, no divider lines, no labels, no text, no numbers, no UI, no baked ground circle.

Painted epic-fantasy MOBA prop art with visible brushwork, cool sea-slate stone, moss and rust, thick dark outlines, consistent top-down 2.5D orthographic view (about 60 degrees), soft cool key light from the upper left.

TOP-LEFT BLUE STEALTH WARD: a slender standing totem with a pointed stone base, a narrow leaf-shaped azure crystal head #4DA3FF with #8BD8FF rim and #E8FAFF core, a single vertical eye-like crystal slit, a small hanging blue rune charm, dim calm glow.
TOP-RIGHT RED STEALTH WARD: the same silhouette in crimson crystal #E44E70 with #F5477A rim and #FFE3EA core, angular red rune charm, dim calm glow.
BOTTOM-LEFT BLUE CONTROL WARD: a wider stone totem with a short three-prong finial, a brighter azure crystal, antique-gold trim rings, a small ring of abstract blue runes around the head, stronger glow.
BOTTOM-RIGHT RED CONTROL WARD: the same wider silhouette in crimson crystal with antique-gold trim and a ring of angular red runes, stronger glow.

Readable as clean silhouettes at 16 pixels, painted fantasy game asset, no text, no letters, no numbers, no team ring, no timer, no UI, no background, no checkerboard, no drop shadow.
```

**Negative prompt:** photorealistic, glossy 3D, isometric, horizon, text, UI, timer, team ring, ground plane, opaque background, checkerboard, blurry, extra totems, humanoid figure, large structure.

**Integration notes:** draw at the ward footpoint, scaled to ~0.35 world units. Stealth wards should be drawn at lower opacity when shown to a spectator who is not on their team; control wards always full opacity. Expiry blink and HP pips are code-drawn.

## W-02 · HUD icons — inhibitor, ward (2×2 sheet)

- **Filename:** `hud-icons-inhibitor-ward-sheet.png`
- **Purpose:** Compact HUD/minimap glyphs for inhibitors and ward types.
- **Output / aspect:** 1:1 · 4K (4096×4096), 2K fallback. 2 columns × 2 rows of equal square cells. Transparent RGBA.
- **Transparency:** transparent RGBA, no background medallion square.
- **Composition:** TL blue inhibitor, TR red inhibitor, BL stealth ward, BR control ward. Inhibitor glyphs are a crystal between two prongs over a short plinth; ward glyphs are a small totem with a single slit (stealth) or a rune ring (control). Thick dark contour, gold accent, readable at 16 px.

**Prompt (paste into Nano Banana):**

```text
A 2-by-2 sprite sheet of four isolated fantasy MOBA HUD icons on a square canvas, two equal columns and two equal rows, reading order top-left blue inhibitor, top-right red inhibitor, bottom-left stealth ward, bottom-right control ward. One centered icon per cell filling about 70 percent of the cell, generous transparent margin, no panel, no border, no divider, no labels, no text, no numbers.

Crisp painted epic-fantasy game HUD icon style: bold simplified heraldic silhouette, deep sea-slate enamel, thick antique-gold rim, high contrast, chunky readable shapes at 16 pixels, subtle painterly highlights, thick dark outer contour.

TOP-LEFT BLUE INHIBITOR: a squat crystal-between-two-prongs glyph over a short plinth, azure crystal #4DA3FF with #8BD8FF rim and #E8FAFF core, blue geometric rune dots on the plinth.
TOP-RIGHT RED INHIBITOR: the same silhouette with crimson crystal #E44E70, #F5477A rim and #FFE3EA core, angular red rune dots.
BOTTOM-LEFT STEALTH WARD: a small slender totem glyph with a leaf crystal head and one vertical eye slit, muted azure and slate, no large glow.
BOTTOM-RIGHT CONTROL WARD: a wider totem glyph with a three-prong finial, a ring of tiny abstract runes and antique-gold trim, brighter azure-white core.

No text, no letters, no numbers, no team ring, no background square, no checkerboard, no drop shadow slab.
```

**Negative prompt:** photorealistic, glossy 3D, text, UI panel, health bar, background square, checkerboard, blurry, extra icons, humanoid, large structure.

**Integration notes:** export 256² masters and @1x/@2x. Display 14–20 CSS px on the minimap/legend and 24–32 px in objective callouts. Dead inhibitors/wards use code grayscale + alpha.
