# 03 — Neutral Objectives: Epic Monsters, Pits & Buff Emblems

Neutral epic-objective art for the river pits: two original monsters, two matching river-pit environment tiles, and two team-wide buff emblems.

- **Embercoil Drake** — the dragon-like epic objective. Palette: obsidian scales + molten ember-amber/gold (`#FF9E3D`, `#FFD37A`, core `#FFF2CC`). Wide, winged, serpentine silhouette.
- **Abyssal Warden** — the baron-like epic objective. Palette: abyssal violet-indigo + toxic teal + pale bone (`#6E4BD9`, `#A88CFF`, `#5FE0B0`, `#D9D2C0`). Tall, crowned, trident-bearing colossus silhouette.

Both are **neutral**: neither uses arcane team blue (`#4DA3FF`) or team crimson (`#F5477A`) as its primary identity. That keeps them visually separate from team towers/nexuses/camps and lets their buff emblems inherit a distinct amber vs. violet-teal language.

> **Scope note:** Neutral objectives and pits are not implemented in v1. These prompts prepare the art for the next content pass. The pit socket positions below are suggestions only. Simplified HUD versions of these buff icons live in `05-hud-icons.md` (H-01).

| ID | Master filename | Output | Alpha | Role |
|---|---|---|---|---|
| O-01 | `obj-dragon-idle.png` | 1:1 · 2048×2048 (2K) | Transparent RGBA | Embercoil Drake idle pose |
| O-02 | `obj-dragon-attack.png` | 1:1 · 2048×2048 (2K) | Transparent RGBA | Embercoil Drake attack / breath wind-up pose |
| O-03 | `obj-baron-idle.png` | 1:1 · 2048×2048 (2K) | Transparent RGBA | Abyssal Warden idle pose |
| O-04 | `obj-baron-attack.png` | 1:1 · 2048×2048 (2K) | Transparent RGBA | Abyssal Warden overhead attack / roar pose |
| O-05 | `env-pit-dragon.png` | 1:1 · 2048×2048 (2K) | Opaque | Dragon river-pit environment tile |
| O-06 | `env-pit-baron.png` | 1:1 · 2048×2048 (2K) | Opaque | Baron river-pit environment tile |
| O-07 | `emblem-buff-dragon.png` | 1:1 · 2048×2048 (2K) | Transparent RGBA | Team-wide dragon buff heraldic emblem |
| O-08 | `emblem-buff-baron.png` | 1:1 · 2048×2048 (2K) | Transparent RGBA | Team-wide baron buff heraldic emblem |

## Shared specs — monster sprites (O-01…O-04)

- **Aspect / generation:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Creature only — no pit floor, no water, no fire/lava/ooze ground plane, no cast shadow, no pillar/crown prop base, no health bar, no nameplate, no text/UI, no checkerboard.
- **Camera & facing:** top-down 2.5D orthographic game view at about 60°, facing three-quarters toward the **bottom** (slightly toward bottom-left for the drake; toward bottom center for the Warden). Both idle and attack poses share the same camera, palette, scale and **footpoint (50%, 88%)** so they can swap without sliding.
- **Runtime scale:** suggested draw box **144×144 logical px** at 1536-space. Place the sprite so it reads at **≈ 160–200 px** in the 1175×660 1.8× camera (≈ 77–97 px on the 1024 full map). The hit/selection ring is code-drawn around the pit floor, not baked.
- **Attack pose:** designed to cover a brief wind-up → strike beat (roughly 0.5–0.8 s) with code-driven timing, flash, shake, and a matching impact VFX sheet (`06-vfx-sheets.md` V-02/V-04). Do **not** bake a large fire cone, projectile, beam, or ground telegraph into the sprite — projectile/telegraph VFX are separate/code-driven. Ember glow inside the mouth/throat and brightening fissures are fine.
- **Reference use:** attach the approved idle sprite when generating the attack pose so the horn shape, wings, palette, and proportions stay identical. Attach the approved clean map (`map-sanctum-citadel-bare.png`) as a palette/lighting reference if the model drifts.

---

## O-01 · Embercoil Drake — idle pose

- **Filename:** `obj-dragon-idle.png`
- **Purpose:** Idle/ready pose for the dragon-like neutral epic objective: a massive obsidian-and-ember dragon coiled on the pit floor, readable as a wide, winged, horned epic monster at 100px and menacing at 190px.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Isolated creature; no pit, no fire pool, no cast shadow, no frame, no UI, no checkerboard.
- **Composition:** Single huge dragon seen top-down 2.5D orthographic (~60°), facing three-quarters toward the bottom-left. Wide, stable, coiled silhouette: long thick neck and horned head in the lower-left/center, heavy chest and planted forelimbs beneath, large bat-like wings half-folded and mantled outward to upper-left and upper-right, long spined tail curling around the right/lower side into a hook. Two swept-back obsidian horns, pale ivory horn tips, narrow molten-gold eyes, mouth slightly open showing ember glow in the throat; charcoal-obsidian scales (`#2A2026`, `#3A2E33`) with glowing molten amber-gold fissures (`#FF9E3D`, `#FFD37A`) tracing the neck, chest, wing edges and tail, plus a row of small ember-lit spine plates. Fills ~82–86% canvas width, ~68–74% height; chest/tail-coil ground contact footpoint at **(50%, 88%)**; ≥6% transparent margin; no wing, horn or tail tip cropped.
- **Display target:** ~**180–200 px** widest dimension in the 1.8× camera (≈ 87–97 px at 1024 full map), drawn in a 144×144 logical px box at 1536-space.

**Prompt (paste into Nano Banana):**

```text
Single isolated neutral epic objective monster sprite for a top-down 2.5D fantasy MOBA map: the Embercoil Drake, a massive obsidian-scaled dragon, shown in top-down 2.5D orthographic game view at about 60 degrees, facing three-quarters toward the bottom-left. Wide, stable, coiled silhouette: a long thick neck and angular horned head in the lower-left and center, a heavy chest with planted clawed forelimbs beneath, two large bat-like wings half folded and mantled outward to the upper-left and upper-right, and a long spined tail curling around the right and lower side into a hook. Two swept-back obsidian horns with pale ivory tips frame a narrow molten-gold eye; its mouth is slightly open with a glowing ember throat. Charcoal-obsidian scales in deep #2A2026 and #3A2E33 ragged plates are cracked by glowing molten amber-gold fissures (#FF9E3D with #FFD37A cores) along the neck, chest, wing edges and tail, plus a row of small ember-lit spine plates and a few drifting sparks only on the body. No team blue and no team crimson anywhere. Neutral ember-and-obsidian palette.

The dragon is centered with its chest and tail-coil ground-contact footpoint at about 50 percent across and 88 percent down the square canvas, filling roughly 84 percent of the canvas width and 72 percent of its height, with at least 6 percent transparent margin around every wing tip, horn and tail tip. Isolated on a clean transparent background: no pit floor, no ground plane, no lava, no fire pool, no smoke cloud, no cast shadow, no frame, no border, no text, no UI, no rider, no other creatures. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and a strong readable silhouette, soft cool key light from upper-left with warm ember rim accents, obsidian, ember amber-gold and pale ivory palette, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, pit floor, lava pool, fire pool, smoke cloud, fire cone, breath beam, cast shadow, health bar, nameplate, team blue accents, team crimson accents, blue crystals, red crystals, castle, rider, knight, absent wings, fused or malformed limbs, extra wings, wingless wyvern, legless serpent, cute cartoon dragon, friendly smiling dragon, western cartoon mascot, Chinese festival dragon, ice dragon, skeleton dragon, multiple dragons, extra heads, extra tails, cropped wing tips, cropped horns, cropped tail, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, duplicate subject
```

**Integration notes:**

- **Pit placement:** draw the drake in front of the pit overlay `env-pit-dragon.png` at the dragon socket (suggested ≈ 68.75%, 64.58%, open side toward SW river). Put the drake's footpoint near the pit floor center, with the sprite extending upward over the rim. Ground ring/selections are code-drawn, never baked.
- **Idle motion:** code-driven slow bob/breath (1–2 px), subtle ember pulse on the sprite (additive warm overlay or tinted duplicate), tail sway optional via slight skew/rotation around the anchor; no extra frame art needed.
- **Attack swap:** pair with O-02 at identical anchor and scale. Use O-02 for the wind-up/strike beat (~0.6 s), then return to O-01. Pair the strike with V-02 crimson impact or a code-driven breath telegraph/cone plus V-04 stone dust — do not rely on the sprite alone to communicate the hit area.

---

## O-02 · Embercoil Drake — attack / breath wind-up pose

- **Filename:** `obj-dragon-attack.png`
- **Purpose:** Attack pose for the Embercoil Drake: head thrust forward, jaws open, wings flared, chest fissures blazing, used as the wind-up/strike frame that swaps in from `obj-dragon-idle.png`.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Creature only; no ground, no large breath cone/beam leaving the canvas, no fire pool, no cast shadow, no frame, no UI, no checkerboard.
- **Composition:** **Same Embercoil Drake as O-01** (same obsidian + ember-amber palette, same horn/wing/tail design, same top-down 2.5D orthographic ~60° camera, same scale, same **(50%, 88%)** footpoint). Pose changes: torso lunges toward bottom-left, neck extends and head thrusts forward-low with jaws wide open showing a blazing molten throat and ember-lit teeth (only a small licking glow inside the mouth, no huge beam or fireball beyond the head); both wings flare higher and wider into a dramatic mantling arc (still fully inside the canvas); tail whips out around the right side in a tighter S-curve; one forelimb rakes forward with spread claws, the other braces the chest. Molten fissures across neck/chest/wings blaze brighter gold (#FFD37A / #FFF2CC) with a few ember flecks along the spine. Still reads as the same individual, not a different dragon. Fills ~82–88% width, ~72–78% height; ≥6% transparent margin; no wing, horn, claw or tail tip cropped.
- **Display target:** same draw box as O-01 — 144×144 logical px at 1536-space, ~180–200 px in the 1.8× camera.

**Prompt (paste into Nano Banana):**

```text
Single isolated neutral epic objective monster attack-pose sprite for a top-down 2.5D fantasy MOBA map: the same Embercoil Drake obsidian-scaled dragon as its idle pose, shown in top-down 2.5D orthographic game view at about 60 degrees, same scale, same camera, facing three-quarters toward the bottom-left in a fierce breath wind-up. The torso lunges forward toward the lower-left, the long neck extends and the angular horned head thrusts forward and low with jaws wide open, showing a blazing molten throat and ember-lit teeth; only a compact glowing ember glow and a few flecks stay inside and just around the mouth, with no long fire cone or beam leaving the head. Both large bat-like wings flare high and wide into a dramatic mantling arc across the upper part of the canvas while staying fully inside the frame. The long spined tail whips around the right side in a tight S-curve, one clawed forelimb rakes forward with spread talons, and the other forelimb braces the chest. Charcoal-obsidian scales (#2A2026, #3A2E33) with intense molten amber-gold fissures (#FF9E3D, #FFD37A, hot cores #FFF2CC) along the neck, chest, wing edges and tail, swept-back horns with pale ivory tips, narrow blazing molten-gold eyes, and a row of ember-lit spine plates. Neutral ember-and-obsidian palette with no team blue and no team crimson.

The dragon is centered with its bracing chest and tail ground-contact footpoint at about 50 percent across and 88 percent down the square canvas, filling roughly 86 percent of the canvas width and 76 percent of its height, with at least 6 percent transparent margin around every wing tip, horn, claw and tail tip. Isolated on a clean transparent background: no pit floor, no ground plane, no lava, no fire pool, no smoke cloud, no cast shadow, no frame, no border, no text, no UI, no rider, no other creatures. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and a strong readable silhouette, soft cool key light from upper-left with warm ember rim accents, obsidian, ember amber-gold and pale ivory palette, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, pit floor, lava pool, fire pool, fire cone, breath beam, long flame stream, fireball projectile, smoke cloud, explosion covering body, cast shadow, health bar, nameplate, team blue accents, team crimson accents, blue crystals, red crystals, different dragon design from idle, different horn shape, different wing count, rider, multiple dragons, extra heads, extra tails, missing wings, cropped wing tips, cropped horns, cropped claws, cropped tail, cute cartoon dragon, friendly smiling expression, ice dragon, skeleton dragon, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, duplicate subject
```

**Integration notes:**

- **Reference pairing:** generate O-01 first. Attach O-01 as a reference image when running O-02 so the model preserves horn shape, plate pattern, wing structure and palette. If the attack pose changes species, reject it and reroll rather than accepting a mismatched pair.
- **Swap & timing:** show O-01 at idle; on wind-up swap to O-02 for ~0.25 s before the damage tick and hold ~0.35 s after, with a short forward step/scale punch (code) and a hit flash. Play a code-driven cone/ground telegraph + V-02 crimson impact / warm ember burst at the front of the mouth; the sprite deliberately contains no beam so the telegraph can remain accurate to gameplay.
- **Anchor consistency:** both poses normalise to 512×512 RGBA with footpoint (50%, 88%). Check idle→attack→idle swap at animation speed; if the body slides, nudge the attack slice's footpoint rather than repainting.

---

## O-03 · Abyssal Warden — idle pose

- **Filename:** `obj-baron-idle.png`
- **Purpose:** Idle/ready pose for the baron-like neutral epic objective: a towering, horned, crowned abyssal colossus with a planted barnacle-crusted trident and toxic-teal chest/eye glow. Tall vertical silhouette, the opposite of the drake's wide winged mass.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Creature only; no pool/ooze/ground plane, no cast shadow, no pillar/pedestal, no frame, no UI, no checkerboard.
- **Composition:** Single towering colossus seen top-down 2.5D orthographic (~60°), facing three-quarters toward the bottom center. Vertical mass: broad hunched shoulders, long heavy arms, armoured torso, narrow crowned head; pale-bone antler-like horn crown rises around the head with a tall central spire horn; three glowing toxic-teal eyes (two narrow eyes plus one vertical forehead eye); mouth hidden/closed in a grim slit. Overlapping dark violet-indigo hide and royal obsidian armour plates (`#3C2A6E`, `#2A1E46`, `#6E4BD9` edge glints), tattered kelp-and-royal mantle hanging from shoulders in muted violet/teal strips, toxic-teal fissures across chest and arms (`#5FE0B0` with pale `#DFFFF4` cores), a blaze of toxic-teal light in the chest cavity behind rib-like armour. Right hand (viewer's right) hangs open with long curved claws; left hand grips a tall barnacle-crusted abyssal trident planted upright, its three-pronged head rising above the left shoulder to form a counter-spire to the horn crown. Fills ~62–68% width, ~78–84% height; footpoint at **(50%, 88%)**; ≥8% transparent margin; horns, trident tips and feet uncropped. No team blue or team crimson.
- **Display target:** ~**180–200 px** tall in the 1.8× camera (≈ 87–97 px at 1024 full map), drawn in a 144×144 logical px box at 1536-space.

**Prompt (paste into Nano Banana):**

```text
Single isolated neutral epic objective monster sprite for a top-down 2.5D fantasy MOBA map: the Abyssal Warden, a towering horned and crowned abyssal colossus, shown in top-down 2.5D orthographic game view at about 60 degrees, facing three-quarters toward the bottom center. Tall vertical silhouette: broad hunched shoulders, long heavy arms, a thick armored torso and a narrow crowned head. A pale bone antler-like horn crown rises around its head with a tall central spire horn, and three glowing toxic-teal eyes look forward — two narrow eyes plus one vertical forehead eye. Its face ends in a grim closed slit mouth. Dark violet-indigo hide and overlapping royal obsidian armor plates (#3C2A6E, #2A1E46, #6E4BD9 edge glints) are split by toxic-teal fissures (#5FE0B0 with pale #DFFFF4 cores) across the chest and arms, with a blaze of toxic-teal light in the chest cavity behind rib-like armor. Tattered kelp-and-royal mantle strips in muted violet and dark teal hang from the shoulders. Its open right hand ends in long curved claws, while its left hand grips a tall barnacle-crusted abyssal trident planted upright, the three-pronged trident head rising above the left shoulder like a dark spire. Pale bone #D9D2C0 accents on horns, claws and barnacles. Neutral abyssal-violet and toxic-teal palette with no team blue and no team crimson.

The colossus is centered with its feet and trident-butt ground-contact footpoint at about 50 percent across and 88 percent down the square canvas, filling roughly 66 percent of the canvas width and 82 percent of its height, with at least 8 percent transparent margin around the horn crown, trident head, shoulders and feet. Isolated on a clean transparent background: no ground plane, no pool, no ooze, no rock pedestal, no cast shadow, no frame, no border, no text, no UI, no other creatures. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and strong readable silhouette, soft cool key light from upper-left with subtle violet-teal rim accents, abyssal violet, obsidian, pale bone and toxic teal palette, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, pool, ooze puddle, rock pedestal, cast shadow, health bar, nameplate, team blue accents, team crimson accents, blue crystals, red crystals, dragon, winged creature, four-legged beast, human knight, king in robes, skeleton, lich, squid, octopus tentacles, robot, mech, friendly face, smiling, cute cartoon mascot, multiple heads, missing trident, modern weapon, cropped horn crown, cropped trident, cropped feet, floating body, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, duplicate subject
```

**Integration notes:**

- **Pit placement:** render the Warden in front of `env-pit-baron.png` at the baron socket (suggested ≈ 31.25%, 35.42%, open side toward NE river). Its feet sit near the pit floor center, with crown/trident extending up over the back rim. Ground ring/selections are code-drawn.
- **Idle motion:** code-driven slow breathing rise/fall (1–2 px), trident held rigid, subtle pulsing toxic-teal chest/eye glow via additive tint. Keep the tall silhouette stable so it does not look like it is floating; feet/trident butt stay planted.
- **Attack swap:** pair with O-04 at identical anchor and scale; show O-04 for the slam/roar wind-up and strike (~0.6–0.8 s), then return to O-03. Pair with code-driven ground telegraph + V-04 stone-dust impact and/or violet-teal shock ring.

---

## O-04 · Abyssal Warden — attack / slam pose

- **Filename:** `obj-baron-attack.png`
- **Purpose:** Attack pose for the Abyssal Warden: rears forward with trident raised high overhead, right claw sweeping forward and three eyes blazing, used as the wind-up/strike frame that swaps in from `obj-baron-idle.png`.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Creature only; no ground, no ooze/pool, no shockwave disc, no cast shadow, no frame, no UI, no checkerboard.
- **Composition:** **Same Abyssal Warden as O-03** (same violet-indigo + obsidian armour, pale bone antler crown, three toxic-teal eyes, kelp mantle, barnacle trident, top-down 2.5D orthographic ~60°, same scale and **(50%, 88%)** footpoint). Pose changes: torso leans forward/down toward the bottom of the frame; the left arm hoists the trident high overhead/diagonally across the upper-right so its three-pronged head is the highest point of the silhouette and aimed forward; the right clawed hand sweeps low and forward with talons spread; the antler crown flares slightly, mantle strips whip outward; jaws open in a roaring black slit glowing toxic teal from within; the chest cavity blazes brighter (#5FE0B0 → #DFFFF4) and fissures flare. A few small toxic-teal sparks/ooze flecks around the trident head and chest are allowed, but no full ground shockwave disc, no huge beam, no pillar of light. Fills ~74% width, ~82% height; ≥8% transparent margin around trident, claws, mantle and feet. No team blue or team crimson.
- **Display target:** same draw box as O-03 — 144×144 logical px at 1536-space, ~180–200 px tall in the 1.8× camera.

**Prompt (paste into Nano Banana):**

```text
Single isolated neutral epic objective monster attack-pose sprite for a top-down 2.5D fantasy MOBA map: the same Abyssal Warden horned and crowned abyssal colossus as its idle pose, shown in top-down 2.5D orthographic game view at about 60 degrees, same scale, same camera, facing three-quarters toward the bottom center in an overhead trident slam wind-up. The torso leans forward toward the bottom of the frame. Its left arm hoists the tall barnacle-crusted abyssal trident high overhead and slightly across the upper-right, so the three-pronged trident head is the highest point of the silhouette and aimed forward. Its right hand sweeps low and forward with long curved claws spread wide. The pale bone antler-like horn crown flares around the head, the tattered kelp-and-royal mantle strips whip outward, and the jaw opens in a roaring black slit glowing toxic teal from within. Three toxic-teal eyes blaze bright (#5FE0B0 to #DFFFF4), the chest cavity behind the rib-like armor blazes brightly, and the violet-indigo hide and royal obsidian plates (#3C2A6E, #2A1E46, #6E4BD9 edge glints) flare with toxic-teal fissures. Only a few small toxic-teal sparks and flecks around the trident head and chest, with no ground shockwave disc, no pillar of light, and no long beam. Pale bone #D9D2C0 accents on the antlers, claws and barnacles. Neutral abyssal-violet and toxic-teal palette with no team blue and no team crimson.

The colossus is centered with its braced feet and trident-butt ground-contact footpoint at about 50 percent across and 88 percent down the square canvas, filling roughly 74 percent of the canvas width and 82 percent of its height, with at least 8 percent transparent margin around the trident head, claws, mantle, horn crown and feet. Isolated on a clean transparent background: no ground plane, no pool, no ooze puddle, no rock pedestal, no cast shadow, no frame, no border, no text, no UI, no other creatures. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and a strong readable silhouette, soft cool key light from upper-left with subtle violet-teal rim accents, abyssal violet, obsidian, pale bone and toxic teal palette, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, pool, ooze puddle, shockwave disc, ground ring, pillar of light, beam, explosion, cast shadow, health bar, nameplate, team blue accents, team crimson accents, blue crystals, red crystals, different character from idle, different horn crown, different trident, missing trident, dragon, winged creature, four-legged beast, human knight, skeleton, lich, squid, octopus tentacles, robot, mech, friendly face, smiling, multiple heads, extra arms, cropped horn crown, cropped trident, cropped claws, cropped feet, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, duplicate subject
```

**Integration notes:**

- **Reference pairing:** generate O-03 first, then attach it as the reference for O-04. Reject any pose that changes the crown, trident design, armour, or palette; the pair must read as the same individual mid-attack.
- **Swap & timing:** swap O-03 → O-04 on the attack wind-up (~0.3 s), trigger the damage tick at the moment the trident comes down (code adds a quick downward rotation/translate punch on O-04 for the slam), and hold ~0.3 s before returning to O-03. Play a code-driven warning circle/cone on the pit floor plus V-04 stone-dust impact and a violet/teal shock ring; do not rely on the sprite alone for the hit area.
- **Anchor consistency:** both normalise to 512×512 RGBA at footpoint (50%, 88%). Verify the idle↔attack swap in motion and nudge the attack slice anchor if the body slides.

---

## Shared specs — pit environments (O-05, O-06)

- **Aspect / generation:** **1:1 square**, generate at **2K (2048×2048)**. Opaque PNG; final runtime **512×512 WebP** (q90) drawn at **256×256 logical px** at 1536-space (≈ 171×171 CSS px on the 1024 full map). The pit tile covers roughly **8 × 8 world tiles**.
- **Transparency:** **Opaque, full-bleed square tile.** No alpha, no frame, no border, no map edge. The outer ~12–15% of the tile blends naturally into dark river water and mossy/rocky riverbank so it can be soft-masked or overlaid onto the bare river in compositing.
- **Camera & composition:** Top-down 2.5D orthographic map-detail view (~60° slight depth, no tilted horizon) matching the clean map's palette and lighting. A sunken horseshoe/crescent stone pit arena with a flat, empty central floor (about 50–55% of tile width), a thick jagged rock rim/back wall on the closed side, and a **wide open mouth** on the river side. Tile centre = pit floor centre; the monster's 144×144 sprite is drawn so its footpoint sits at tile centre + ~ (0%, +4%). Keep the central floor uncluttered and readable — it is where the monster and up to several champions stand.
- **No baked content:** no monsters, no champions, no minions, no eyes/statues/treasure, no weapons, no eggs, no icons, no arrows, no runes that read as letters, no text, no UI, no grid, no health bars, no team-blue or team-crimson crystals.
- **Suggested sockets:** Baron ≈ normalized (31.25%, 35.42%) = (480, 544) at 1536-space with its opening facing **upper-right** toward the river. Dragon ≈ (68.75%, 64.58%) = (1056, 992) at 1536-space with its opening facing **lower-left** toward the river. These are optional future sockets, not existing nav features; if using a different bank, rotate the tile in 90° steps. Align the clean-map river bank to the tile mouth or soft-mask the tile edge over the river.

---

## O-05 · Dragon pit environment tile

- **Filename:** `env-pit-dragon.png`
- **Purpose:** Empty dragon pit overlay/inset tile: a scorched obsidian horseshoe arena cut into the river bank, open toward the river at the lower-left, with ember-gold accents that match the Embercoil Drake.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Opaque full-bleed PNG. Runtime 512×512 WebP, drawn at 256×256 logical px.
- **Transparency:** **Opaque** (no alpha). Soft blend at the tile edge is handled in compositing with a rounded/feathered mask; do not paint a border or frame.
- **Composition:** Top-down 2.5D orthographic map-detail view. A sunken horseshoe-shaped arena carved into a dark rock bank, **closed on the upper-right side and wide open toward the lower-left**, where a shallow arm of dark-teal river water flows into the mouth. The central floor (~52% of tile width) is flat, empty, dark scorched slate/obsidian paving with a subtle circular cracked-stone pattern; a low curved rim of jagged black basalt and weathered sea-slate fangs wraps the closed upper/right side, with two short broken stone braziers/pillars on the rim holding tiny warm amber embers. Thin glowing ember-gold fissures (`#FF9E3D`, `#FFD37A`) trace a few floor cracks and rim vents, plus a couple of small ember wisps; no open lava pool filling the floor, no flame wall. A few charred roots and ash drifts sit against the back rim. Outside the rim, dark mossy rock and a little deep-teal river water fade naturally to the square edges. Neutral palette: obsidian, charred sea-slate, ember amber-gold, with cool teal river water; no team blue or team crimson.

**Prompt (paste into Nano Banana):**

```text
Top-down 2.5D orthographic map-detail tile of an empty sunken dragon pit for a hand-painted fantasy MOBA arena, viewed straight from above with slight hand-painted 2.5D depth and no tilted horizon or vanishing point. The square tile is filled edge to edge with riverbank terrain. A sunken horseshoe-shaped stone arena is carved into a dark rock bank, closed on the upper-right and wide open toward the lower-left, where a shallow arm of dark-teal river water (#1C5A69 with pale foam edges) flows into the mouth. The flat, empty central floor occupies about half the tile width and is made of dark scorched slate and obsidian paving with a subtle circular cracked-stone pattern and plenty of open standing room. A low curved rim of jagged black basalt fangs and weathered sea-slate blocks wraps the closed upper and right side; two short broken stone braziers on the rim hold small warm amber embers. Thin glowing ember-gold fissures (#FF9E3E with #FFD37A cores) trace a few cracks in the floor and rim vents with two or three tiny ember wisps, but there is no lava pool and no wall of fire. A few charred roots and ash drifts rest against the back rim. Outside the rim, dark mossy rock, scattered slate stones and deep-teal river water blend naturally to all four square edges. Neutral obsidian, charred slate, ember amber-gold and cool teal palette with no team blue and no team crimson.

The tile center is the empty pit floor center. Completely empty arena: no monster, no dragon, no eggs, no treasure, no champions, no minions, no statues, no weapons, no banners, no icons, no arrows, no text, no letters, no numbers, no UI, no health bars, no border, no frame, no grid lines. Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, top-down 2.5D orthographic map view, even cool overcast key light from upper-left with subtle warm ember accents, sea-slate stone, moss and umber earth, deep teal water, strong value grouping, clean readable shapes, no text, no letters, no UI.
```

**Negative prompt:**

```text
text, letters, numbers, labels, readable runes, captions, watermark, UI, HUD, frame, border, grid lines, monster, dragon, wyvern, eggs, hatchlings, bones, skulls, treasure, chest, weapons, swords, champions, people, creatures, statues, towers, crystals, blue team accents, crimson team accents, lava pool, lava lake, wall of fire, flames covering the floor, fire beam, smoke obscuring floor, castle, cave ceiling, roof, night sky, horizon, tilted perspective, isometric diamond, low resolution, blurry, jpeg artifacts, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, multiple panels, duplicate arena
```

**Integration notes:**

- **Placement & blending:** suggested dragon socket (≈ 68.75%, 64.58%) on the river bank with its open mouth facing SW toward the river. Draw the tile at **256×256 logical px** at 1536-space; rotate 90° increments if using another bank. In compositing, soft-mask/feather the outer 10–15% of the tile over the bare river/rock so square edges disappear. If the clean map has no pit alcove at that spot, paint matching river water/rock into the seam or overlay the tile before map approval.
- **Monster layering:** draw `env-pit-dragon.png` as terrain/inset art above the clean map, then draw the drake sprite (O-01/O-02) with its footpoint near tile centre + (0%, +4%), Y-sorted with any units fighting inside the pit. Ground telegraphs for the drake's attacks draw on top of the pit floor, below units.
- **Readability:** the empty centre must stay dark and uncluttered; if ember cracks cross the exact centre, simplify/remove them so the drake sprite and champion team rings pop. No baked icons/text.

---

## O-06 · Baron pit environment tile

- **Filename:** `env-pit-baron.png`
- **Purpose:** Empty baron pit overlay/inset tile: a flooded, violet-black horseshoe arena cut into the river bank, open toward the river at the upper-right, with toxic-teal pool accents and pale root/monolith rim that match the Abyssal Warden.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Opaque full-bleed PNG. Runtime 512×512 WebP, drawn at 256×256 logical px.
- **Transparency:** **Opaque** (no alpha). Soft edge blend handled in compositing; no painted frame, no border.
- **Composition:** Top-down 2.5D orthographic map-detail view. A sunken horseshoe-shaped arena carved into a wet rock bank, **closed on the lower-left side and wide open toward the upper-right**, where dark-teal river water flows into the mouth. The central floor (~52% of tile width) is flat, empty, wet violet-black slate paving with a subtle carved circular ring pattern (abstract geometric grooves, not letters); a shallow luminous toxic-teal water rim/pool curls around only the inner edge of the back rim (closed lower-left and left side), not flooding the centre. Low curved rim of tall eroded sea-slate monoliths, broken pillar stubs and twisting pale bone-like roots wraps the closed lower-left side; a few dim violet crystal flecks/lichen and tiny toxic-teal vents glow along the rim (`#6E4BD9`, `#5FE0B0`). A thin veil of cold mist clings to the back rim only, not the central floor. Outside the rim, dark mossy rock, wet umber earth and deep-teal river water blend naturally to all four square edges. Neutral palette: wet violet-black slate, obsidian, pale bone, toxic teal, dark river teal; no team blue or team crimson.

**Prompt (paste into Nano Banana):**

```text
Top-down 2.5D orthographic map-detail tile of an empty sunken baron pit for a hand-painted fantasy MOBA arena, viewed straight from above with slight hand-painted 2.5D depth and no tilted horizon or vanishing point. The square tile is filled edge to edge with wet riverbank terrain. A sunken horseshoe-shaped stone arena is carved into a dark wet rock bank, closed on the lower-left and wide open toward the upper-right, where dark-teal river water (#1C5A69 with pale foam edges) flows into the mouth. The flat, empty central floor occupies about half the tile width and is made of wet violet-black slate paving with a subtle circular carved groove pattern (abstract geometric lines only, not letters or symbols) and plenty of open standing room. A shallow luminous toxic-teal water rim curls around only the inner edge of the closed lower-left and left side of the rim, not flooding the center. A low curved rim of eroded sea-slate monoliths, broken pillar stubs and twisting pale bone-like roots wraps the closed lower-left side; a few dim violet crystal flecks and tiny toxic-teal vents glow along the rim (#6E4BD9 and #5FE0B0). A thin veil of cold mist clings only to the back rim. Outside the rim, dark mossy rock, wet umber earth and deep-teal river water blend naturally to all four square edges. Neutral wet violet-black slate, obsidian, pale bone, toxic teal and dark river-teal palette with no team blue and no team crimson.

The tile center is the empty pit floor center. Completely empty arena: no monster, no colossus, no treasure, no crown, no throne, no champions, no minions, no statues, no weapons, no banners, no icons, no arrows, no text, no letters, no numbers, no UI, no health bars, no border, no frame, no grid lines. Hand-painted epic-fantasy MOBA game art, painterly brushwork with crisp dark silhouette edges, top-down 2.5D orthographic map view, even cool overcast key light from upper-left with subtle violet-teal accents, sea-slate stone, moss and umber earth, deep teal water, strong value grouping, clean readable shapes, no text, no letters, no UI.
```

**Negative prompt:**

```text
text, letters, numbers, readable runes, captions, watermark, UI, HUD, frame, border, grid lines, monster, baron, colossus, giant, crown, throne, treasure, chest, bones, skulls, weapons, swords, trident, champions, people, creatures, statues, towers, crystals forming a building, blue team accents, crimson team accents, lava, fire, flooding the center, deep pool covering the floor, murky opaque water, smoke obscuring floor, castle, cave ceiling, roof, night sky, horizon, tilted perspective, isometric diamond, low resolution, blurry, jpeg artifacts, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, multiple panels, duplicate arena
```

**Integration notes:**

- **Placement & blending:** suggested baron socket (≈ 31.25%, 35.42%) on the river bank with its open mouth facing NE toward the river. Draw at **256×256 logical px** at 1536-space, rotate 90° steps if using another bank, and soft-mask/feather the outer 10–15% over the river/rock. Keep the tile's closed rim on the outer-bank side and its mouth pointed at the river channel.
- **Monster layering:** render `env-pit-baron.png` above the clean map, then render the Warden (O-03/O-04) with its footpoint near tile centre + (0%, +4%), Y-sorted with units in the pit. Ground telegraphs draw above the pit floor and below units.
- **Readability:** keep the central floor plain wet violet-black slate; the toxic-teal rim glow should frame the arena, not wash out champion silhouettes. Do not let mist obscure the centre. No baked icons/text.

---

## Shared specs — buff emblems (O-07, O-08)

- **Aspect / generation:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA** (also export a 128×128 / 256×256 PNG). Emblem fills ≈ 76–80% of the canvas, centered, with ≥10% transparent margin.
- **Transparency:** **Transparent RGBA.** Isolated heraldic emblem only; no background square, no banner cloth, no ribbon, no text, no letters, no numbers, no drop shadow, no checkerboard.
- **Style:** Painted heraldic fantasy emblem: deep sea-slate enamel medallion field, a clean antique-gold rim (`#F2C14E` with `#6B4A1F` shadow), bold simplified sigil readable at 64px, with a matching HUD badge version in `05-hud-icons.md` (H-01). Both are **team-neutral**: the HUD adds a blue or crimson ring/callout around the emblem for whichever team earned it. Do not bake team blue/crimson into the emblem (gold trim + ember-orange for dragon; gold/pale bone + violet/teal for baron).
- **Display:** **64–96 px** in team buff announcements/banners, **32–48 px** in scoreboard/callout pills; master 512×512 RGBA keeps detail for banners.

---

## O-07 · Dragon team buff emblem

- **Filename:** `emblem-buff-dragon.png`
- **Purpose:** Team-wide dragon-buff emblem (heraldic announcement/banner crest): an antique-gold medallion with an ember-gold dragon sigil, granted to a team that slays the Embercoil Drake. Team-neutral; UI adds blue or crimson ring context.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Emblem only; no banner cloth behind, no outer background, no text/ribbon/letters, no frame rectangle, no cast shadow.
- **Composition:** Centered heraldic emblem filling ~78% of canvas. Outer shape: an octagonal/round-shouldered medallion of deep sea-slate enamel (`#1B2E3A` → `#09151D`) with a thick double rim of painted antique gold (`#F2C14E` lit upper-left, `#6B4A1F` shadow lower-right) and a small pointed ember-orange gem at the top center. Inner sigil: a bold coiled ember-gold serpent-dragon forming a ring around a central rising flame/diamond, stylized S-curved body with clean dark separations, swept angular horn marks and wing-arc segments in gold/ember, a compact bright flame in the center (`#FF9E3D`, `#FFD37A`, core `#FFF2CC`), and two small teal? — avoid teal (baron's colour); keep inner accents ember-orange, gold, cream highlight, and dark navy negative space. Bold, chunky shapes; no thin filigree that vanishes at 32px; no letters or letter-like runes.

**Prompt (paste into Nano Banana):**

```text
Single centered heraldic team-buff emblem for a top-down fantasy MOBA HUD: the Dragon Buff crest, isolated on a clean transparent background. An octagonal round-shouldered medallion of deep sea-slate enamel (#1B2E3A shading to #09151D) framed by a thick double rim of hand-painted antique gold (#F2C14E lit on the upper-left, #6B4A1F shadowed on the lower-right), with a small pointed ember-orange gem at the top center. Inside the medallion, a bold simplified coiled ember-gold serpent-dragon curves into a protective ring around a bright central rising flame diamond: clean S-curved dragon body with dark separation lines, swept angular horns, compact wing-arc segments, and a hot ember-orange flame in the center (#FF9E3D, #FFD37A, pale core #FFF2CC). Only ember-orange, antique gold, cream highlights and dark slate-navy negative space inside the crest — no team blue and no team crimson. Bold chunky shapes, thick readable strokes, high contrast, symmetrical overall composition with slight organic brush life in the dragon curve.

The emblem is centered and fills about 78 percent of the square canvas, with at least 10 percent empty transparent margin on every side. Isolated on a clean transparent background: no ribbon, no banner cloth, no text, no letters, no numbers, no captions, no frame around the canvas, no drop shadow, no background square, no checkerboard. Crisp painted epic-fantasy game HUD emblem, bold simplified heraldic silhouette, deep sea-slate enamel field, thin antique-gold rim, high contrast, centered, readable at 24 pixels, clean alpha edges, no letters, no numbers, no UI panels.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, logo, ribbon, banner cloth, scroll, background square, drop shadow, outer frame, UI panel, health bar, checkerboard background, gradient background, team blue accents, blue crystals, team crimson accents, red crystals, toxic teal glow, ice dragon, western cartoon dragon mascot, friendly smiling dragon, realistic 3D dragon, many tiny scales, thin filigree, cluttered sigil, two dragons, multiple emblems, off-center emblem, cropped rim, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, low resolution, blurry, jpeg artifacts, oversaturated neon
```

**Integration notes:**

- **Team-neutral usage:** draw the emblem as-is inside runtime team-coloured rings/callout frames (blue `#4DA3FF` or crimson `#F5477A`). Optionally add a code-driven warm ember glow pulse behind it when the buff is active. Do not generate separate blue/red versions; keeping one emblem preserves identity and lets the UI color carry team ownership.
- **HUD badge counterpart:** H-01 (`hud-icon-buff-dragon.png`) is the simplified 256×256 badge for 20–24px scoreboard/rail use. O-07 is for banners, announcements, buff tooltips, and feed cards at 48–96px.
- **Runtime export:** normalise to 512×512 RGBA; also save 128×128 and 64×64 PNGs; test on dark panels (`#0F151F`) and over the map seam. If the model adds ribbon text or letter-like marks, reject/retouch — no exceptions.

---

## O-08 · Baron team buff emblem

- **Filename:** `emblem-buff-baron.png`
- **Purpose:** Team-wide baron-buff emblem (heraldic announcement/banner crest): an antique-gold-rimmed pointed shield medallion with a horned three-eyed crown/mask sigil in abyssal violet and toxic teal, granted to a team that slays the Abyssal Warden. Team-neutral; UI adds blue or crimson ring context.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Emblem only; no banner cloth, no background square, no ribbon, no text/letters, no drop shadow, no checkerboard.
- **Composition:** Centered heraldic emblem filling ~78% of canvas. Outer shape: a pointed-bottom kite shield/medallion (distinct from the rounder dragon medallion) with a deep abyssal-violet enamel field (`#2A1E46` → `#3C2A6E`, dark `#170F2E`), thick hand-painted antique-gold rim (`#F2C14E` / shadow `#6B4A1F`), and a small toxic-teal gem at the bottom point. Inner sigil: a bold pale-bone + violet horned crown/mask — two thick curling horn arcs sweeping up and out, a central tall crown spike, three compact toxic-teal eyes (one vertical forehead eye, two narrow side eyes) merged into a clean mask shape, and a bright toxic-teal diamond core/glow behind the brow (`#5FE0B0`, pale `#DFFFF4`, violet `#6E4BD9`/`#A88CFF` accents). Bold chunky shapes, no thin filigree, no letter-like runes, no skull-and-crossbones or literal face that turns muddy at 32px.

**Prompt (paste into Nano Banana):**

```text
Single centered heraldic team-buff emblem for a top-down fantasy MOBA HUD: the Baron Buff crest, isolated on a clean transparent background. A pointed-bottom kite-shield medallion of deep abyssal violet enamel (#3C2A6E shading to #2A1E46 and #170F2E), framed by a thick hand-painted antique-gold rim (#F2C14E lit on the upper-left, #6B4A1F shadowed on the lower-right), with a small toxic-teal gem set at the bottom point. Inside the shield, a bold simplified pale-bone and violet horned crown-mask sigil: two thick curling horn arcs sweeping upward and outward, a tall central crown spike, and three compact glowing toxic-teal eyes — one vertical forehead eye and two narrow side eyes — merged into one clean mask shape. Behind the brow sits a bright toxic-teal diamond core with soft violet edge accents (#5FE0B0, pale #DFFFF4, violet #6E4BD9 and #A88CFF). Only abyssal violet, antique gold, pale bone and toxic teal inside the crest — no team blue and no team crimson. Bold chunky shapes, thick readable strokes, high contrast, symmetrical overall composition.

The emblem is centered and fills about 78 percent of the square canvas, with at least 10 percent empty transparent margin on every side. Isolated on a clean transparent background: no ribbon, no banner cloth, no text, no letters, no numbers, no captions, no frame around the canvas, no drop shadow, no background square, no checkerboard. Crisp painted epic-fantasy game HUD emblem, bold simplified heraldic silhouette, deep sea-slate enamel field, thin antique-gold rim, high contrast, centered, readable at 24 pixels, clean alpha edges, no letters, no numbers, no UI panels.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, logo, ribbon, banner cloth, scroll, background square, drop shadow, outer frame, UI panel, health bar, checkerboard background, gradient background, team blue accents, blue crystal core, team crimson accents, red crystals, dragon, serpent, wings, skull and crossbones, realistic human face, friendly smiling mask, cute mascot, thin filigree, cluttered sigil, many tiny eyes, five eyes, only two eyes, hornless mask, two emblems, off-center emblem, cropped rim, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, low resolution, blurry, jpeg artifacts, oversaturated neon
```

**Integration notes:**

- **Team-neutral usage:** identical to O-07 — one emblem, team ownership shown with runtime blue/crimson rings/callouts. Optional code-driven toxic-teal pulse/edge glow when the buff is active; do not bake team colors.
- **HUD badge counterpart:** H-01 (`hud-icon-buff-baron.png`) is the simplified 256×256 badge for 20–24px UI. O-08 is for announcements, buff tooltips, feed cards and banners at 48–96px.
- **Emblem readability check:** at 32px, dragon = warm gold/orange circular/octagonal coil; baron = violet/bone pointed shield with two horn arcs and teal brow. If the two emblems read as the same shape when desaturated, strengthen the outer silhouette difference (rounder medallion vs. pointed kite shield) rather than adding more inner detail.

---

## Objective-pass QA summary

- [ ] **Drake pair (O-01/O-02):** same individual, same palette, same footpoint (50%, 88%), same 512×512 normalization; idle reads wide and winged, attack reads lunging with open jaws and flared wings; no baked beam/ground/fire pool.
- [ ] **Warden pair (O-03/O-04):** same individual, crown/trident/mantle consistent, same anchor; idle reads tall and crowned, attack reads trident raised overhead; no baked shockwave disc/ground/pool.
- [ ] **Neutral colour check:** neither monster, pit, nor emblem uses team blue `#4DA3FF` or team crimson `#F5477A` as a primary identity; dragon = obsidian + ember amber-gold; baron = abyssal violet + toxic teal + pale bone.
- [ ] **Silhouette check at gameplay size:** drake vs. Warden are instantly distinct in solid black; dragon emblem vs. baron emblem differ in outer shape and inner sigil when desaturated.
- [ ] **Pits (O-05/O-06):** opaque square tiles, empty flat center, correct open-mouth directions (dragon lower-left; baron upper-right), no monster/champions/icons/text/team crystals, outer edges blend into river/rock, no frame/grid.
- [ ] **Emblems (O-07/O-08):** transparent RGBA, real alpha, no ribbon/banner/lettering, fills ~78% canvas with margin, tested at 32px on dark panel, runtime 512/128/64 exports prepared.
- [ ] **HUD counterparts:** H-01 in `05-hud-icons.md` matches both emblems in colour and core symbol.
