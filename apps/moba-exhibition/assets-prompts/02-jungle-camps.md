# 02 — Jungle Camps

Six standalone jungle-camp sprite prompts: one per camp creature or creature group. Each is a **single isolated idle/ready pose** on a transparent background, designed to be mirrored left/right by code for facing and animated with cheap code transforms (bob, lean, hit-flash, squash, death fade). No baked ground plane, no camp rings, no health bars, no text.

> **Scope note:** v1 gameplay has no neutral camps yet. This doc prepares the camp roster for the next content pass. Camp icons for the minimap/legend live in `05-hud-icons.md` (H-03).

## Shared camp specifications

- **Aspect / generation:** **1:1 square**, generate at **2K (2048×2048)** (1K drafts fine; 4K only if extra paint fidelity is wanted). One camp per generation.
- **Transparency:** **Transparent RGBA.** Real alpha; no backdrop, no ground plane, no grass/rock/water patch, no cast shadow, no frame, no checkerboard. Clean up to 4K via the alpha-fallback procedure in `README.md` §3.6 if the endpoint flattens alpha.
- **Runtime master:** normalise every approved sprite to **512×512 RGBA**, 8–12% transparent margin around the silhouette, footpoint at **(50%, 88%)** (x = 256, y = 450 at 512). Do not auto-crop away the footpoint convention.
- **Camera & view:** top-down 2.5D orthographic game view at about 60°, facing three-quarters toward the **bottom** of the frame (south). This reads clearly on the map, lets code mirror for east/west facing, and keeps the face/core readable under the champion/HUD camera.
- **Lighting:** soft cool overcast key from upper-left, subtle warm rim/bounce from lower-right, crisp dark outline. Emissive accents are limited to eyes, core, resin/heart, and cracks — no huge glow halos that bloom at 48px.
- **Readability:** each camp must read as one bold silhouette at its smallest display size (check at 25% / ~48–64px). The accent colour and mass shape should be distinguishable even in grayscale thumbnail.
- **No characters / no props:** no rider, no cage, no camp chest, no plates or totems unless they are part of the creature (the sprites are pure creatures/groups). Ground rings, level pips, camp markers, and respawn timers are runtime overlays.

### Camp roster and scale targets

Target sizes are **displayed height/width in the 1175×660 1.8× action camera** (the pack's stated 48–96px camp range). The 1024px full-map equivalents are roughly half (≈ 0.48×) and are listed for checking at full-map zoom.

| ID | Camp sprite | Side / role | Dominant accent | 1.8× camera display | 1024 full-map approx. | Master file |
|---|---|---|---|---|---|---|
| C-01 | **Tidebound Sentinel** | Blue-side sentinel / golem camp | Arcane blue core + eyes (`#4DA3FF` / `#E8FAFF`) | **84–96 px tall** | 41–46 px tall | `camp-sentinel-idle.png` |
| C-02 | **Crimson Bramble Brute** | Red-side bramble brute camp | Team crimson resin heart + eyes + leaves (`#E44E70` / `#F5477A`) | **88–96 px tall** | 43–46 px tall | `camp-bramble-brute-idle.png` |
| C-03 | **Mistfang Wolf Pack** | Neutral pack camp (3 wolves) | Pale mist-grey fur, warm amber eyes | **88–96 px wide × 52–60 px tall** | 43–46 × 25–29 px | `camp-wolf-pack-idle.png` |
| C-04 | **Reedtalon Raptor Swarm** | Neutral pack camp (3 raptors) | Deep teal plumage, ochre crests, amber eyes | **72–88 px wide × 48–60 px tall** | 35–43 × 23–29 px | `camp-raptor-swarm-idle.png` |
| C-05 | **Shaleback Krug Duo** | Neutral pair camp (2 stonebacks) | Mossy slate boulders, amber-gold cracks | **80–92 px wide × 64–76 px tall** | 39–45 × 31–37 px | `camp-krug-duo-idle.png` |
| C-06 | **Tideback Scuttler** | River neutral camp (scuttle crab) | Deep teal shell, cream barnacles, cyan shell glints | **52–64 px wide × 40–48 px tall** | 25–31 × 19–23 px | `camp-scuttle-crab-idle.png` |

**Anchors / footpoints (all camps):**

- Normalized master: **512×512 RGBA**, **footpoint at (50%, 88%)** = `(256, 450)`. The footpoint is the ground contact point of the leading feet/body centre of the pack, **not** the visual centre of mass. Draw the sprite's footpoint at the unit's projected ground position; Y-sort by that world coordinate.
- Single creatures: feet/claws/planted fists touch the implied ground line at y ≈ 88%, body centered on x = 50%. Painted shadows and ground effects are separate runtime ellipses/team-coloured camp rings, not part of the sprite.
- Group sprites (wolves, raptors, krugs): pack/group centre sits on x = 50%, leading creature's feet near y = 88%, trailing members slightly higher (y ≈ 80–85%) to suggest depth. Treat the group as one billboard sprite for drawing and Y-sorting; move/attack as a group or split into individuals later only if you re-cut the sheet.
- Coloured side/lane rings, idle bob, wind-up, attack lunge, hit-flash, and death fade are code-driven. The camp prompt provides one neutral idle stance; horizontal mirroring supplies the opposite facing.

---

## C-01 · Tidebound Sentinel (blue-side sentinel / golem)

- **Filename:** `camp-sentinel-idle.png`
- **Purpose:** Blue-side jungle boss camp: a hulking ancient stone-and-coral golem guardian with a glowing arcane-blue chest core. Slow, heavy, tanky silhouette; intended to read as the blue-side “sentinel” camp at a glance.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Isolated creature only: no ground, no river rock base, no water, no cast shadow, no camp ring, no text/UI, no checkerboard.
- **Composition:** Single golem centered, three-quarter front view facing the bottom of the frame, top-down 2.5D orthographic ~60°. Wide slab-like slate shoulders and boulder forearms dominate the mass; low small stone head with two bright blue eyes sits between the shoulders; open chest cavity holds a faceted blue crystal core; thick mossy stone legs planted apart, heavy fists low in a ready stance. Occupies ~65–75% of square width and ~70–75% of height; footpoint (50%, 88%); ≥8% transparent margin.
- **Display target:** **84–96 px tall** in the 1175×660 1.8× camera (≈41–46 px at 1024 full map). Runtime draw box roughly 64×64 logical px at 1536-space (camera display height 84–96), footpoint at its bottom-center.

**Prompt (paste into Nano Banana):**

```text
Single isolated blue-side jungle camp boss sprite for a top-down 2.5D fantasy MOBA map: the Tidebound Sentinel, a hulking ancient stone-and-coral golem guardian, shown in top-down 2.5D orthographic game view at about 60 degrees, facing three-quarters toward the bottom of the frame so the sprite can be mirrored left or right. Broad slab-like sea-slate shoulders and thick rounded forearm boulders form a wide, heavy, top-heavy silhouette. A small weathered stone head with two glowing arcane-blue eyes sits low between the shoulders, and a faceted arcane-blue crystal core glows in an open cavity in its chest (body #4DA3FF, bright #E8FAFF center, deep blue #0B2A4A inner shadow). Thick mossy stone legs are planted apart, with both heavy stone fists resting low near the ground in a slow ready idle stance. Barnacles, olive moss and rust-brown lichen cling to the shoulders and back; a few short water-weeds hang from one forearm; dim abstract geometric blue rune grooves are carved into the left forearm and brow (non-letter shapes only). Strong readable silhouette with clear negative space between the arms and torso.

The creature is centered with its feet and fist ground-contact footpoint at about 50 percent across and 88 percent down the square canvas, filling roughly 70 percent of the canvas width and 72 percent of its height, with at least 8 percent transparent margin around every shoulder and fist. Isolated on a clean transparent background: no ground plane, no rocky base, no water, no puddle, no cast shadow, no frame, no border, no text, no UI, and no other creatures. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and a strong readable shape, soft cool key light from upper-left with subtle warm rust rim accents, sea-slate stone, moss and umber earth, arcane blue #4DA3FF and deep slate accents, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, readable runes, captions, watermark, UI, frame, border, ground plane, rock base, water puddle, cast shadow, camp ring, health bar, multiple golems, humanoid knight, armored soldier, robot, mech, blocky toy, water elemental splash, oversized glow halo, bright white overexposure, team crimson accents, red crystals, fire, wings, extra arms, extra heads, missing legs, floating rocks, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, cropped subject, duplicate subject
```

**Integration notes:**

- **Role / placement:** blue-side sentinel camp; place in the blue-side jungle quadrant(s) with a blue lantern/ring marker drawn in code. Blue accent is intentional and marks side ownership; the neutral objectives use amber/violet so they never clash.
- **Animation hooks:** idle = slow 2–3px bob/breath scaled by code; attack = short lunge toward target + code-driven rock-dust/arcane impact; death = dissolve/briefly fade with rubble decal optional. No separate attack prompt required for the camp pass; if one is added later, preserve this exact anchor, 512 master, palette and camera.
- **Grounding:** draw a small dark contact ellipse + soft blue-tinted camp ring beneath the footpoint in code. Do not paint them into the sprite. Trim alpha, keep ≥24px clear margin in the 512 master.

---

## C-02 · Crimson Bramble Brute (red-side bramble brute)

- **Filename:** `camp-bramble-brute-idle.png`
- **Purpose:** Red-side jungle boss camp: a massive hunched woodland brute of gnarled bark, thorny brambles, and crimson foliage with a glowing resin heart. Heavy bruiser silhouette, clearly distinct from the stone sentinel.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Isolated creature only: no forest floor, no roots ground patch, no cast shadow, no camp ring, no text/UI, no checkerboard.
- **Composition:** Single hunched quadruped-ish brute facing three-quarters toward bottom of frame, top-down 2.5D orthographic ~60°. Asymmetric mass: huge rounded hunched back and an oversized knotted left shoulder/forearm like a living wooden club (viewer's left), smaller right arm knuckle-walking on the ground; low horned head with twisted branch antlers/horns and two glowing crimson-rose eyes; small open crack in the chest revealing a molten crimson resin heart. Dark bark, moss, brambles, crimson leaves and pale branch tips. Occupies ~70% width, ~72–76% height; footpoint (50%, 88%); ≥8% transparent margin.
- **Display target:** **88–96 px tall** in the 1.8× camera (≈43–46 px at 1024 full map); runtime draw box roughly 72×72 logical px at 1536-space.

**Prompt (paste into Nano Banana):**

```text
Single isolated red-side jungle camp boss sprite for a top-down 2.5D fantasy MOBA map: the Crimson Bramble Brute, a massive hunched woodland beast built from gnarled bark, thorny bramble vines and crimson leaves, shown in top-down 2.5D orthographic game view at about 60 degrees, facing three-quarters toward the bottom of the frame so the sprite can be mirrored left or right. Its silhouette is heavy and asymmetrical: a huge rounded hunched back and an oversized knotted shoulder and forearm on the viewer's left, like a living wooden club, while its smaller right arm is planted knuckle-down on the ground. A low horned head with twisted branch antlers sits forward between the shoulders, with two glowing team-crimson eyes (#F5477A). A jagged open crack in the center of its chest reveals a molten crimson-rose resin heart (crystal #E44E70, hot core #FFE3EA, rim #F5477A). Dark umber-brown bark, patches of deep moss-green and olive foliage across the back, rust-brown thorny brambles wrapping both arms, a cluster of crimson-rose leaves along the left shoulder ridge and antlers, and a few pale bone-like branch tips.

The creature is centered with its front knuckles and feet ground-contact footpoint at about 50 percent across and 88 percent down the square canvas, filling roughly 70 percent of the canvas width and 74 percent of its height, with at least 8 percent transparent margin around the antlers, back, club arm and knuckles. Isolated on a clean transparent background: no forest floor, no roots ground patch, no grass, no cast shadow, no frame, no border, no text, no UI, and no other creatures. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and strong readable silhouette, soft cool key light from upper-left with subtle warm rust rim accents, umber bark, moss greens, rust-brown thorns and team crimson #F5477A accents, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, forest floor, roots patch, grass, cast shadow, camp ring, health bar, multiple creatures, upright humanoid giant, knight, stone golem, rock body, glowing blue accents, team blue crystals, fire, lava, wings, extra arms, extra heads, extra legs, missing limbs, antlers made of metal, cartoon tree face, smiling mascot, cropped antlers, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, cropped subject, duplicate subject
```

**Integration notes:**

- **Role / placement:** red-side jungle boss camp (red-side counterpart to the sentinel). Place in the red-side jungle quadrant(s) with a crimson ring marker drawn in code. Team crimson leaves/resin intentionally mark side ownership; keep the green moss/umber bark dominant so it reads as a creature, not a red team structure.
- **Readability vs. dragon/baron:** the brute is a low, hunched, four-limbed mass with branch antlers; the dragon is wide with wings and tail, the baron is tall and crowned. Do not add wings or a crown to the brute.
- **Animation hooks:** idle = slow breathing heave/bob; attack = forward club-arm lunge + code-driven crimson hit flash/leaf burst; death = brief shrink/fade with optional leaf scatter. Ground ellipse/camp ring drawn in code, never baked. Trim alpha, preserve ≥8% margin in the 512 master.

---

## C-03 · Mistfang Wolf Pack

- **Filename:** `camp-wolf-pack-idle.png`
- **Purpose:** Neutral jungle pack camp: a tight triangular pack of three lean mist-grey wolves with an alpha leading. Fast, light, low-slung silhouette distinct from the heavy single-monster camps.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Three wolves only, isolated as one group; no ground, snow, grass, cast shadow, camp ring, text/UI, or checkerboard.
- **Composition:** Pack of exactly **three** wolves facing/fanning toward the bottom of the frame, top-down 2.5D orthographic ~60°. One larger alpha wolf at front-center (slightly right of center), head lowered with a silent snarl, pale fangs, warm amber eyes, sea-slate/ice-grey fur with darker blue-grey back stripe, bushy tail sweeping back; two slightly smaller packmates flanking behind at upper-left and upper-right, one looking outward left and one outward right, ears pricked, tails low. The three bodies make one clear triangular fan silhouette with small transparent gaps between heads and shoulders. Pack spans ~72–78% width, ~55–60% height; front alpha paws at footpoint **(50%, 88%)**; ≥8% margin.
- **Display target:** **88–96 px wide × 52–60 px tall** in the 1.8× camera (≈43–46 × 25–29 px at 1024 full map); runtime draw box roughly 72×48 logical px at 1536-space.

**Prompt (paste into Nano Banana):**

```text
Single isolated neutral jungle camp sprite of a tight pack of exactly three wolves for a top-down 2.5D fantasy MOBA map, shown in top-down 2.5D orthographic game view at about 60 degrees, all facing and fanning toward the bottom of the frame. A larger alpha wolf stands at the front-center, head lowered in a silent snarl with pale fangs and bright warm amber eyes, lean ice-grey and pale sea-slate fur with a darker blue-grey back and a bushy tail sweeping behind. Two slightly smaller packmates flank just behind it at the upper-left and upper-right, one looking outward to the left and one outward to the right, ears pricked and tails low. The three wolves form one clear triangular fan-shaped silhouette with small transparent gaps between their heads and shoulders, strong readable negative space, and no overlap that hides a head. Mist-grey fur, cool blue shadows, subtle warm amber eye accents, lean and hungry anatomy.

The leading alpha's paws sit at the ground-contact footpoint at about 50 percent across and 88 percent down the square canvas; the whole pack fills roughly 78 percent of the canvas width and 56 percent of its height, with at least 8 percent transparent margin around tails, ears and paws. Isolated on a clean transparent background with no ground plane, no snow, no grass, no rock, no cast shadow, no frame, no border, no text, no UI, and no other animals or people. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and strong readable silhouette, soft cool key light from upper-left with subtle warm rim accents, sea-slate and ice-grey fur palette with amber eyes, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, snow, ice patch, grass, rock, cast shadow, camp ring, health bar, more than three wolves, single wolf, two wolves, four wolves, bear, lion, fox, hyena, glowing red eyes, glowing blue eyes, armor, saddles, collars, riders, humans, giant wolf, floating wolves, cropped tails, cropped ears, merged bodies, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, cute cartoon mascot, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, cropped subject, duplicate subject
```

**Integration notes:**

- **Role / placement:** neutral pack camp; no team-blue/red accent in the sprite, so it fits either jungle side. Use a neutral camp icon/ring in code.
- **Single billboard, three reads:** render as one sprite at the target pack width, footpoint at pack centre/front paws (50%, 88%); collision can be a small ellipse around the pack. If an attack beat is added later, lunge the whole pack forward 6–10px in code with a brief alpha stagger rather than repainting individuals.
- **Idle / death:** subtle code bob/breath; death = quick fade/scale-down + dust wisp. Keep exactly three wolves in any regeneration; reject four-wolf or merged-blob outputs. Ground ellipse/camp ring drawn in code, never baked.

---

## C-04 · Reedtalon Raptor Swarm

- **Filename:** `camp-raptor-swarm-idle.png`
- **Purpose:** Neutral jungle pack camp: a sharp-flapped swarm of three lean river-marsh raptors with teal plumage, ochre crests, and long tail fans. Jagged, spiky silhouette contrasts with the wolves’ rounder fan and the heavy boss camps.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Three raptors only, one group; no reeds/ground/nest/water, no cast shadow, no camp ring, no text/UI, no checkerboard.
- **Composition:** Exactly **three** lean, long-legged, feathered river raptors (marshland raptor-birds with toothed beaks, small clawed forelimbs / folded wing-arms and long stiff tail feathers; not generic songbirds and not dragons) facing/fanning toward the bottom, top-down 2.5D orthographic ~60°. One larger central raptor slightly forward at center-bottom with a sharp pale beak open, half-spread wing-arms, a tall rust-ochre feather crest, and a fan of three long tail feathers; two smaller raptors flank behind at upper-left and upper-right, wings slightly open, heads turned outward, long necks raised. Deep teal and blue-green back/wing plumage, muted ochre and straw-gold chests and crests, bright warm amber eyes, dark slate beaks/claws. Sharp wedge/fan silhouette with clear gaps; spans ~72–78% width, ~52–58% height; lead raptor's claws at footpoint **(50%, 88%)**; ≥8% margin.
- **Display target:** **72–88 px wide × 48–60 px tall** in the 1.8× camera (≈35–43 × 23–29 px at 1024 full map); runtime draw box roughly 64×44 logical px at 1536-space.

**Prompt (paste into Nano Banana):**

```text
Single isolated neutral jungle camp sprite of a tight swarm of exactly three lean feathered river raptors for a top-down 2.5D fantasy MOBA map, shown in top-down 2.5D orthographic game view at about 60 degrees, all facing and fanning toward the bottom of the frame. They are marshland raptor-birds with sharp pale hooked beaks, long slender necks, clawed feet, small clawed wing-hands, tall swept feather crests and long stiff tail feathers — not songbirds and not dragons. One larger central raptor stands slightly forward with its beak open, wing-arms half spread, a tall rust-ochre feather crest and three long tail feathers fanned behind. Two smaller raptors flank behind it at the upper-left and upper-right, wings slightly open, long necks raised and heads turned outward to either side. Deep teal and blue-green back and wing plumage, muted ochre and straw-gold chests and crests, bright warm amber eyes, dark slate beaks and claws. The three birds form one sharp wedge-shaped fan silhouette with clear transparent gaps between heads, wings and tails.

The leading raptor's claws sit at the ground-contact footpoint at about 50 percent across and 88 percent down the square canvas; the whole swarm fills roughly 76 percent of the canvas width and 54 percent of its height, with at least 8 percent transparent margin around crests, wing tips and tail feathers. Isolated on a clean transparent background with no ground plane, no reeds, no nest, no water, no rock, no cast shadow, no frame, no border, no text, no UI, and no other birds or people. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and strong readable silhouette, soft cool key light from upper-left with subtle warm rim accents, deep teal, ochre and slate palette, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, reeds, nest, water, rock, cast shadow, camp ring, health bar, more than three birds, single bird, two birds, four birds, dragon, wyvern, phoenix, eagle, parrot, chicken, duck, cute cartoon chicken, rooster, glowing red feathers, glowing blue magic, fire, floating birds, extra wings, extra heads, merged bodies, cropped tail feathers, cropped crests, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, cute cartoon mascot, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, cropped subject, duplicate subject
```

**Integration notes:**

- **Role / placement:** neutral pack camp; no team-blue/red accent in the sprite, suitable for either side. Use a neutral camp icon/ring in code.
- **Raptor vs. dragon check:** slender upright/half-spread birds with beaks and long legs, no wings of a wyvern, no tail-coil, no horns, no fire. If the model draws anything dragon-like, reroll.
- **Animation hooks:** idle = quick code bob/bounce (these are twitchy, higher frequency than wolves); attack = pack dart forward + code-driven slash/peck marks or use V-03/V-04 VFX; death = quick fade + few feather flecks at runtime. Keep exactly three raptors in any regeneration. Ground ellipse/camp ring drawn in code, never baked.

---

## C-05 · Shaleback Krug Duo

- **Filename:** `camp-krug-duo-idle.png`
- **Purpose:** Neutral jungle pair camp: two hunched, boulder-backed stonebacks (one large, one small) with mossy slate carapaces and warm amber-gold cracks. A double-mass neutral silhouette, clearly different from the upright blue sentinel golem.
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Exactly two creatures, one group; no ground/rock base, no cast shadow, no camp ring, no text/UI, no checkerboard.
- **Composition:** Exactly **two** hunched, knuckle-walking stoneback creatures facing three-quarters toward the bottom of the frame, top-down 2.5D orthographic ~60°. **Large krug on the left/rear:** squat gorilla-like quadruped body of warm-grey sea-slate and umber rock plates, huge rounded dome-like boulder carapace on its back covered in deep olive moss and pale lichen, massive thick forearms planted knuckle-down, small blunt horned head low in front with two glowing warm amber eyes and a branching amber-gold molten crack across one shoulder plate (glow #FF9E3D / #FFD58A, never blue, never red). **Small companion krug on the right/front:** half the height, rounder pebble-shell body, same rock/moss species, two tiny amber eyes and a small amber crack. Clear negative space between the two bodies so both masses read separately; large-left/small-right asymmetric duo. Total group spans ~76% width, ~62–66% height; leading knuckles of both sit near footpoint **(50%, 88%)**; ≥8% margin.
- **Display target:** **80–92 px wide × 64–76 px tall** in the 1.8× camera (≈39–45 × 31–37 px at 1024 full map); runtime draw box roughly 68×56 logical px at 1536-space.

**Prompt (paste into Nano Banana):**

```text
Single isolated neutral jungle camp sprite of a pair of stoneback creatures for a top-down 2.5D fantasy MOBA map, shown in top-down 2.5D orthographic game view at about 60 degrees, both facing three-quarters toward the bottom of the frame. Exactly two hunched, knuckle-walking rock beasts, clearly distinct from an upright humanoid golem. On the viewer's left stands the large krug: a squat gorilla-like quadruped body made of warm-grey sea-slate and umber stone plates, with a huge rounded dome of a boulder carapace on its back covered in deep olive moss and pale lichen, massive thick forearms planted knuckle-down, and a small blunt horned head held low between its shoulders with two glowing warm amber eyes. A branching molten amber-gold crack runs across one shoulder plate, glowing #FF9E3D with a #FFD58A core, never blue and never red. Beside it on the viewer's right stands its smaller companion, half the height and rounder, with a pebble-like mossy stone shell, tiny stubby forearms, two tiny warm amber eyes and one small amber crack. The two bodies are separated by a clear sliver of transparent negative space so both silhouettes read separately, forming an asymmetric large-left, small-right pair.

The pair is centered with the leading knuckles and feet at the ground-contact footpoint around 50 percent across and 88 percent down the square canvas; the group fills roughly 76 percent of the canvas width and 64 percent of its height, with at least 8 percent transparent margin around both shells. Isolated on a clean transparent background: no ground plane, no rock base, no grass, no cast shadow, no frame, no border, no text, no UI, and no other creatures. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and strong readable silhouette, soft cool key light from upper-left with subtle warm rim accents, sea-slate stone, moss and umber accents with amber-gold cracks, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, rock base, grass, cast shadow, camp ring, health bar, more than two creatures, one creature, three creatures, upright humanoid golem, armored soldier, knight, robot, mech, turtle with shell, crab, beetle, glowing blue cracks, glowing red cracks, blue crystals, red crystals, lava eruption, fire aura, floating rocks, merged bodies, cropped carapace, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, cute cartoon mascot, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, cropped subject, duplicate subject
```

**Integration notes:**

- **Role / placement:** neutral pair camp; no blue/red team accent, fits either jungle side. Amber-gold cracks keep it distinct from the blue sentinel (upright humanoid + azure core) and from the neutral dragon (orange-gold fire/tail, winged).
- **Readability check:** at 48px wide the pair should read as “big boulder lump left, small pebble lump right”. If the small krug disappears, increase separation and reduce moss contrast on the right side, not the silhouette size.
- **Animation hooks:** idle = slow heavy bob on the large krug, tiny offset bob on the small one; attack = short forward shoulder lunge + V-04 stone-dust burst in code; death = fade into rubble/dust decal optional. Ground ellipse/camp ring drawn in code, never baked. Keep exactly two creatures in any regeneration.

---

## C-06 · Tideback Scuttler (river scuttle crab)

- **Filename:** `camp-scuttle-crab-idle.png`
- **Purpose:** Small neutral river camp: a wide, low, armored river crab with a deep-teal shell, cream barnacles, and bright cyan-white shell glints. Its broad low silhouette and tiny footprint make it read as a quick river skirmish/neutral camp and a distinct fifth camp shape (wide and flat vs. tall/hunched/pack).
- **Output / aspect:** **1:1 square**, generate at **2K (2048×2048)**. Transparent PNG. Runtime master **512×512 RGBA**.
- **Transparency:** **Transparent RGBA.** Isolated crab only: no water, no rock base, no bubbles/puddle, no cast shadow, no camp ring, no text/UI, no checkerboard.
- **Composition:** Single armored river crab centered, facing the bottom of the frame in a wide ready idle, top-down 2.5D orthographic ~60°. Low domed layered shell in deep teal and sea-slate chitin with a subtle paler ridge and two bright cyan-white glints on the shell rim; pale cream barnacle patches and a little olive moss on the back; two large rounded claws held out wide to the left and right, slightly open, one slightly larger than the other; four pairs of short pointed legs splayed low; two raised eye stalks with bright warm amber eyes. Silhouette is wide and low, with clear negative space under the claws and between legs. Spans ~74% width, ~48–52% height; footpoint (50%, 88%); ≥10% margin.
- **Display target:** **52–64 px wide × 40–48 px tall** in the 1.8× camera (≈25–31 × 19–23 px at 1024 full map); runtime draw box roughly 48×36 logical px at 1536-space.

**Prompt (paste into Nano Banana):**

```text
Single isolated small neutral river crab camp sprite for a top-down 2.5D fantasy MOBA map: the Tideback Scuttler, shown in top-down 2.5D orthographic game view at about 60 degrees, facing toward the bottom of the frame in a wide ready idle stance. A low, wide, armored crab with a domed layered shell of deep teal and sea-slate chitin, a slightly paler central ridge, and two bright cyan-white glints along the shell rim; irregular pale cream barnacle patches and a little olive moss cling to the back of the shell. Two large rounded claws are held out wide to the left and right and slightly open, one claw a little larger than the other. Four pairs of short pointed legs are splayed low and wide, and two raised eye stalks carry bright warm amber eyes. The shell has a river-creature teal sheen, not a glowing arcane team crystal. The silhouette is wide and low with clear transparent negative space beneath the claws and between the legs.

The crab is centered with its belly and leg ground-contact footpoint at about 50 percent across and 88 percent down the square canvas, filling roughly 74 percent of the canvas width and 50 percent of its height, with at least 10 percent transparent margin around both claws, eye stalks and leg tips. Isolated on a clean transparent background: no ground plane, no water, no puddle, no rock, no bubbles, no cast shadow, no frame, no border, no text, no UI, and no other creatures. Hand-painted epic-fantasy MOBA game sprite, painterly brushwork with crisp dark outline and strong readable silhouette, soft cool key light from upper-left with subtle warm rim accents, deep teal, sea-slate, cream barnacle and warm amber accents, strong value grouping, clean alpha edges, no letters, no numbers.
```

**Negative prompt:**

```text
text, letters, numbers, labels, captions, watermark, UI, frame, border, ground plane, water, puddle, rock, bubbles, cast shadow, camp ring, health bar, multiple crabs, lobster, scorpion, spider, octopus, giant boss crab, castle on shell, glowing blue crystals, glowing red accents, neon shell, overly detailed tiny barnacles, missing claws, extra claws, extra eyes, cropped claws, cropped leg tips, characters, isometric camera, side view, low resolution, blurry, photorealistic, photograph, glossy 3D render, plastic material, anime, cel shading, chibi, cute cartoon mascot, pixel art, flat vector, oversaturated neon, checkerboard background, gradient background, cropped subject, duplicate subject
```

**Integration notes:**

- **Role / placement:** river neutral camp; place on a shallow river pocket or river-bank alcove with a neutral/teal camp marker drawn in code. Do not use a blue crystal ring; the teal shell is natural colour, not team ownership.
- **Small-size readability test:** at 1024 full map the crab is only ~25–31px wide, so the two wide claws and cyan-white shell glints carry recognition. If the legs dissolve into noise at 50% zoom, simplify the legs and strengthen the claw outline rather than adding more shell detail.
- **Animation hooks:** idle = quick lateral scuttle wobble (code x-skitter of 1–2px, slight y-bob); attack = short sideways claw snap/lunge with code bubble/foam spark or V-03 wave smear; death = quick fade + shell-clatter twist. Ground ellipse/foam ring drawn in code, never baked. Keep one crab only in any regeneration.

---

## Camp-pass QA summary

- [ ] Six camp sprites all use the same top-down 2.5D ~60° camera, cool upper-left key, crisp dark outline, and clear alpha edges.
- [ ] At 25% thumbnail / smallest display size, all six silhouettes are distinguishable: upright blue-core sentinel (C-01), hunched crimson bramble brute (C-02), triangular pale wolf pack (C-03), spiky teal/ochre raptor wedge (C-04), big-left/small-right mossy stoneback pair (C-05), wide low teal crab (C-06).
- [ ] Blue accent appears only on the blue-side sentinel; crimson accent appears only on the red-side brute; wolves, raptors, krugs and crab have no team-blue/red glow.
- [ ] No baked ground, no shadows, no rings, no text, no icons, no UI, no extra/missing pack members, no cropped silhouettes.
- [ ] All masters normalised to 512×512 RGBA with footpoint (50%, 88%); checked at 1.8× camera sizes (48–96px) and full-map sizes.
- [ ] Each camp has a matching camp icon in `05-hud-icons.md` (H-03) and is documented for code-driven ring/marker overlays.
