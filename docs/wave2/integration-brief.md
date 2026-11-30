# Lanebound Wave 2 — Integration Brief

**Status:** updated Mon 30 Nov 2026, Asia/Seoul, after Chief Designer's rulings. v1.3 is the source of truth for mechanics. Art and timing JSONs were patched to match (see `engineer-spec-rulings-wave2.md`). The earlier `/workspace/eng/wave2/wave2-assets.zip` is **stale**; use the final folders and this brief.

**Authoritative kit:** `gdd/lanebound-roster-wave2-proposal.md` **v1.3**, approved by Anh on 30 Nov 2026, with ult CC doubled vs v1.1.

**Anh's decisions (this pass):** implement **v1.3 numbers as written**. Do **not** apply the §5.5 non-duration compensations. The §5.6 Bind chain is **watch-only** (no shared Bind/taunt DR, no new AI "no third hold" rule). Five remaining edge cases are listed in **§7 FLAGGED, pending Anh** and must sit behind named config flags.

**Authoritative art / timing:** each champion's `atlas.json`, `sheets/timing.json`, and every `vfx/<slug>/<slug>-timing.json` **as they stand after the rulings re-render**. Use strips as drawn (the one visual exception is Ostra Seawall's loop hold, Q1). Chief Designer rulings: `engineer-spec-rulings-wave2.md`.

This brief is written so a coding agent can implement without the box.

---

## 0. Package / source layout

Final-folder map (on the box under `/workspace/lol-manager/champions-wave2-v1/`):

| Slug | Role / class / faction (v1.3 + atlas) | Final folder |
|---|---|---|
| `ostra` | Support / Tank / Tidehold | `ostra-A-final/` |
| `garrow` | Top / Tank / Ironwake | `garrow-B-final/` |
| `tarq` | ADC (`adc`) / Marksman / Ironwake | `tarq-A-final/` |
| `corvan` | Jungle / Fighter / Ironwake | `batch-2b/corvan-A-final/` |
| `quill` | Mid (`mid`) / Assassin / Inkwell | `batch-2b/quill-C-final/` |
| `yarrow` | ADC (`adc`) / Marksman / Fallowfield | `batch-2b/yarrow-B-final/` |
| `teodric` | Top / Fighter / Saltmarch | `batch-2b/teodric-A-final/` |
| `tavi` | Mid (`mid`) / Mage / Saltmarch | `batch-2c/tavi-C-final/` |
| `ves` | Support / Enchanter / Highcairn | `batch-2c/ves-B-final/` |
| `fenwick` | Jungle / Mage (`"utility"` flex, like Saelo) / Mirefall | `batch-2c/fenwick-A-final/` |

In the repo, the same art is shipped under `apps/watch/public/champions/<slug>/` (manager uses this via `publicDir`) and `apps/career/public/champions/<slug>/`, plus painted and mobile portrait copies (see §3.5). Docs live at `docs/wave2/`.

---

## 1. Locked rules (Chief Designer)

- Scale pixel art by **whole numbers only**, nearest-neighbour. Authored at 1x (1 tile = 22×16 px); play at 2x.
- Team colour is a **1 px trim only**. Red is the exact mirror of blue with team colours swapped. Do not recolour, blur or rescale strips.
- Every gameplay hit lands on a **100 ms tick**. Cast lead convention: `lead_ticks = ceil(cast_s × 10)`. So 0.10 s → tick 1, 0.15 s → tick 2, 0.25 s → tick 3, 0.28 s → tick 3, 0.35 s → tick 4 (Corvan R releases at **400 ms**), 0.40 s → tick 4, 0.50 s → tick 5.
- **End-tick rule (Q8):** an effect of duration **D** seconds that starts on tick **s** is live on ticks **s … s+10D−1**, and is **gone from tick e = s+10D** (`e×100` ms). A pulse or hit scheduled exactly on **e** still lands on e, then the effect is removed in that tick's cleanup. The only two wave-2 events on an end tick are Tavi W pulse 3 (1800 ms) and Quill R hit 3 (1400 ms).
- Cell 18×24, foot anchor (9, 23). Blue faces right. Blit at `(round(sx)−9, round(sy)−23)`.
- Gold `#F2C14E` is reserved.
- Use each `<slug>-timing.json` (`hit_ms`, `live_ticks`, `end_ms`) — play strips as authored, with no trim or hold. Exception: Ostra Seawall loop is held until 3100 ms, then the 300 ms off strip, gone at 3400 ms.

---

## 2. Ult CC doubled (v1.1 → v1.3)

Implement the **v1.3** values. No §5.5 trims. Fenwick, Quill, Tarq and Yarrow Rs have no CC and are unchanged. v1.2 cooldowns are kept (Corvan R 60 s, Tavi R 70 s).

| Champion | Ult CC / field | v1.1 (old) | v1.3 (implement) | Unchanged |
|---|---|---|---|---|
| Garrow R Breach | slow (Handicap, physical) | 1.5 s | **3.0 s** | knock-aside 1.5 tiles; +20% MS 2.5 s to allies |
| Teodric R Corrode | disarm (Handicap, physical) | 1.2 s | **2.4 s** | 70° cone kept; CD 55 s |
| Corvan R Gallows Chain | chain Bind (physical) | 1.6 s | **3.2 s** | leash 2.0; 10% mirror; CD 60 s |
| Corvan R (no 2nd target) | root Bind (physical) | 0.8 s | **1.6 s** | — |
| Tavi R Tide-Circle | cage Bind (magic) | 1.2 s | **2.4 s** | 5.0 field tether kept; r 2.8; CD 70 s |
| Ves R Eye of the Gale | field duration + pulses | 2.0 s, 4 pulses of `14 + 7% POW` | **4.0 s, 8 pulses** of `7 + 3.5% POW` (total still `56 + 28% POW`) | drift 1.0 tile/s; 20% slow; r 3.2; CD 70 s |
| Ostra R Seawall | slow (Handicap, magic) | 1.5 s | **3.0 s** | r 3.0, 3.0 s wall; push to r 3.2 at rise only; 20% DR from outside; does **not** destroy projectiles; CD 70 s |

Non-ult CC is not doubled.

---

## 3. Where each piece goes in the repo (wave-1 pattern)

The read-only clone at `/workspace/lanebound-deploy` (branch `preview/milestones-wave1` when this brief was written) already has the 20 existing champions wired this way. Follow it; do not invent a second asset tree.

### 3.1 Data (numbers)

| File | What to add |
|---|---|
| `data/champions/defs.ts` | `ChampDef` for each of the 10: `id`, `class`, `default_slot`, L1 stats. `CHAMPION_IDS` is `Object.keys(CHAMPIONS)` — it updates itself. Also add L7 snapshot rows to `SNAPSHOT_TABLE` in the same format as the existing 20 (test 5). L1 `crit` is a fraction (`0.02`, not `2.0%`). Use §6.2 `CLASS_GROWTH` already in this file; do not invent growth. |
| `data/champions/kits.ts` | A `ChampKit` (`passive` + `Q` + `W` + `R`) for each of the 10. Extend `AbilityDef` / `PassiveDef` when a v1.3 mechanic has no field yet (wave 1 did this rather than stuffing everything into `notes`). Append the 10 ids to `KIT_IDS`. **Do not edit a kit number to pass a test** — report disagreements. |
| `sim/data_hash.ts` | No manual hash. It hashes `CHAMPIONS` + `CLASS_GROWTH` + `KITS` + `SNAPSHOT_TABLE`. Re-run whatever test prints the hash if one is golden. |

Slot strings in the repo are `"top" | "jungle" | "mid" | "adc" | "support"`. Manager UI labels ADC as `Carry`. Atlas uses `Bottom` / `Middle` for Tarq/Yarrow/Quill/Tavi — map those to `adc` / `mid`.

### 3.2 Sim

| File | What to add |
|---|---|
| `sim/wave1.ts` (or a sibling `sim/wave2.ts` imported from the same places) | New runtime helpers, same style as decoys, Floodgate, Isolation, Rhythm, Turncoat, Spellward. |
| `sim/cast.ts`, `sim/combat.ts`, `sim/passives.ts`, `sim/status.ts`, `sim/motor.ts`, `sim/marks.ts`, `sim/heal.ts` | Land / tick / amp / CC / displacement / shield hooks. Existing `CcKind` already has `root`, `leash`, `disarm`, `blind`, `taunt`, `slow`. There is **no** `phased` / untargetable, no wall-segment shape, no pair-leash, no far-source DR, no charge-only displacement immunity. Add types/fields rather than overloading a wrong kind. |
| `sim/ai/cast_policy.ts` (and related `sim/ai/*`) | Proposal §4 rows, after the kits land. Global additions are listed in proposal §4 (lines 434–439). Do not invent new AI behaviour. |
| `tests/m1-kits-authored.test.ts` and any kit/snapshot tests | Extend expected authored numbers. Do not change v1.3 numbers to make a test pass. |

### 3.3 Career / manager

| File | What to add |
|---|---|
| `packages/career/src/champions.ts` | `CHAMPION_SLOT` entries for the 10 (same slots as `defs.ts`). `championsForSlot` / `championSlot` pick up automatically. |
| `packages/career/src/archetype.ts` | `CLASS` map. Ostra and Garrow = `"tank"`; Teodric and Corvan = `"fighter"`; Quill = `"assassin"`; Tavi = `"mage"`; Tarq and Yarrow = `"marksman"`; Ves = `"enchanter"` (counts as support). Fenwick = `"utility"` (same flex tag as Saelo). Tavi = `"mage"`. Missing ids throw. |
| `apps/manager/js/data.js` | A `CHAMPS` row `(name, role, cls, color)` for each. Role labels: `Top`, `Jungle`, `Mid`, `Carry`, `Support`. Pick a non-gold hex from the champion's palette; do not use `#F2C14E`. |

### 3.4 Watch VFX

| File | What to add |
|---|---|
| `apps/watch/src/lib/skill-vfx.ts` | A `RECIPES` row per champ, `groundFx` / `projectile` set to the VFX slug (see per-champion tables). Ranged autos for Tarq, Yarrow, Tavi, Ves and Fenwick use new VFX slugs `tarq-auto`, `yarrow-auto`, `tavi-auto`, `ves-auto`, `fenwick-auto`. Add them to `autoProjectileKey`. One frame, facing right = travel direction; flip for leftward travel, no rotation. Flies at sim `MISSILE_SPEED` 18 tiles/s. Landing uses the existing generic hit spark. Fenwick's curtain absorbs enemy autos and plays `fenwick-reed-burst`. |
| `apps/watch/src/lib/wave1-vfx.ts` (extend, or add `wave2-vfx.ts` used the same way) | Loads `champions/<champ>/vfx/<slug>/<slug>-timing.json`. Today it only models `ground` + `air`. Wave 2 also uses **`air-one`** (Tarq Grapple-Sure), **`air-s1` / `air-s2` / `air`** (Teodric Rust stacks), and **timed / multi-hit** strips (`hit_ms` arrays: Quill R, Tavi W/R, Ves R, Fenwick W/R). Extend the loader; do not squash extra layers into `air`. |
| `apps/watch/src/lib/ult-vfx.ts` | `ULT_RULES` is only the original 14 (assets under `/ults`). Wave 1 did **not** add rows here; it used `skill-vfx` `groundFx` + `wave1-vfx.ts` from each champion folder. Do the same for wave 2. |
| `apps/watch/src/lib/skill-meta.ts` | No per-champ list; it indexes `KITS`. New ability names resolve automatically. |

Orientation / scaling rules that the VFX runtime must implement (also in each champion section):

- Mirror Ostra's taunt chevrons so they point at Ostra (cell is drawn pointing left).
- Tarq Hook Bolt strip is drawn at max range; stop the grapnel and rope at the first enemy.
- Shorten Free Fall (and Corvan Gallows) windup so impact f1 lands on the real arrival tick at short range.
- Corvan R arrives at tick `4 + ceil(distance / 1.8)` (18 tiles/s, released tick 4). Tile the dashed bind tether to the real distance; shackles stay at each enemy's feet.
- Quill R hits at 600 / 1000 / 1400 ms; use `quill-thousand-folds-timing.json`, not the generic single-hit template. Swap the body sprite to the ult (paper cut-out) row for ticks 2–14 with `quill-phased`.
- Teodric Rust: layers `air-s1` / `air-s2` / `air` = 1 / 2 / 3 stacks.
- Tavi `salt-ring` / `tide-circle`, Ves `eye-of-the-gale`, Fenwick `reed-ring` / `reed-curtain` are **timed** strips. Use `hit_ms` from each `<slug>-timing.json`.
- Rotate `tavi-caged`'s dashed leash toward the field centre and tile it to the real distance (drawn horizontal at 1x).
- `tavi-field-crumble` interrupts the field and ends the field strip at once.
- Scale `ves-tailwind`'s streak (drawn at 143 px = 6.5 tiles) to the real distance; keep the arrival loop at the ally's feet. Point `ves-drift` chevrons at the field centre.
- Reed-curtain is drawn horizontal (88 px = 4.0 tiles). Rotate the ground line to the real wall direction; keep the reeds upright. Play `fenwick-reed-burst` where the curtain stops a shot.

### 3.5 Art copy (what wave 1 actually shipped)

Copy each packaged `champions/<slug>/` into **both**:

- `apps/watch/public/champions/<slug>/`
- `apps/career/public/champions/<slug>/`

Manager has no `public/` of its own; `apps/manager/vite.config.ts` sets `publicDir` to `../watch/public`, so one watch copy serves manager too.

From each final folder, ship the same kinds of files wave 1 shipped for Ivo / Wenna / etc.:

```
<slug>/atlas.json
<slug>/sheets/          (per-anim blue/red, combined <slug>.png + @2x, timing.json)
<slug>/icons/           (p-/q-/w-/r- named 24×24 + p@2x … r@2x)
<slug>/card/            (full card/ set, including master-1024, 222×102 window @1/2/3x, portraits)
<slug>/vfx/<effect>/    (layer 1x/2x pngs, <effect>-timing.json, contact, preview gifs, inplay composites)
<slug>/portrait.png     (= card/portrait.png or card/portrait-64.png)
<slug>/portrait/        portrait-24.png, portrait-blue.png, portrait-red.png
```

Also add the lookup copies wave 1 used:

- `apps/watch/public/champions/portraits/painted/<slug>/<slug>-64.png` and, when present, `<slug>-ui-64.png` — copy from `card/portrait-64.png` and `card/portrait-ui-64.png`. Career uses `/champions/portraits/painted/<slug>/<slug>-64.png` (falls back to `/champions/<slug>/portrait.png`).
- `apps/career/public/champions/portraits/painted/` — same files.
- `apps/career/public/mobile/portraits/<slug>-24.png`, `-44.png`, `-64.png` — copy from `card/portrait-24/44/64.png`.

Do **not** need to ship `kit-board-*.png`, `handoff.md`, `previews/` (body GIFs), or `gen/` into the app public trees (keep them in the zip for reference). Do ship VFX `*-inplay-*` and `*-preview-*` if wave 1 did (it did, under each vfx slug).

Integer nearest-neighbour only if you must generate a missing size; every `@2x` / `@3x` / `@4x` already exists in the finals (file-existence check passed).

---

## 4. Existing 20 — no slot or id conflicts

Current roster (defs.ts):

| Slot | Existing 4 | Wave 2 adds | After |
|---|---|---|---|
| top | rhedan (Fighter), brannoch (Tank), vashti (Fighter), ivo (Fighter) | garrow (Tank), teodric (Fighter) | 6 |
| jungle | sedge (Mage), torun (Tank), tolle (Tank), mott (Assassin) | corvan (Fighter), fenwick (Mage) | 6 |
| mid | helvar (Mage), calder (Mage), kerrig (Assassin), mirren (Mage) | tavi (Mage), quill (Assassin) | 6 |
| adc | huntress, maelis, isra, pell (all Marksman) | tarq, yarrow (Marksman) | 6 |
| support | ysol (Enchanter), saelo (Mage), hobb (Tank), wenna (Enchanter) | ves (Enchanter), ostra (Tank) | 6 |

All ten ids are new. No name collision with the 20.

Class mix after the wave (proposal §2.1): Fighter 5, Tank 6, Assassin 3, Mage 7, Marksman 6, Enchanter 3.

---

## 5. End-tick convention (Q8) — one rule for every timed effect

**Rule:** an effect of duration **D** that starts on tick **s** is live on ticks **s … s+10D−1**, and is **gone from tick e = s+10D** (`e×100` ms).

Pairs `[a, b]` in the wave-2 JSONs are inclusive live ticks (`b = e−1`). Bare `end_tick` keys were removed and replaced by `live_ticks [s, e−1]` plus `end_ms = e×100`.

**Events:** proposal-scheduled pulses, hits and snaps sit on absolute ticks. An event scheduled exactly on **e** is the effect's last act: it resolves on e, **before** the effect is removed in that tick's cleanup. Only two wave-2 events do this: **Tavi W pulse 3** and **Quill R hit 3**.

**Ves R first pulse** follows the wave-1 Floodgate precedent (`startFloodgate` sets `next_pulse_t = state.t`). Side note from Chief Designer: the wave-1 Floodgate currently ends at its last pulse (2.0 s), not at 2.5 s — check this while in that code; do not "fix" Floodgate unless a later task asks.

**Visual rule:** the strip's run frames cover s → e. An end-tick event is drawn on the dissolving frame at e. The linger fade plays after e and is visual only. Strips were checked frame by frame and now match; play them as authored, with no trim or hold. The one exception is the Ostra Seawall loop (see Q1 / §6.1): loop frames until 3100 ms, then the 300 ms off strip, gone at 3400 ms (engine holds the loop).

| Effect | Proposal | Live ticks | Gone at | Events |
|---|---|---|---|---|
| Tavi W Salt Ring | 1.5 s | 3–17 | 1800 ms | land tick 3 (rim + slow only, no damage); pulses **8, 13, 18**. Last pulse lands at 1800 ms, the instant the field ends. `hit_ms [800, 1300, 1800]`, `damage_on_land: false`. |
| Tavi R cage | 2.4 s | 5–28 | 2900 ms | land + hit tick 5 |
| Ves R Eye of the Gale | 4.0 s | 5–44 | **4500 ms** | 8 pulses: 5, 10, … 40 (500…4000 ms) |
| Fenwick W shield | 3.0 s | 2–31 | **3200 ms** | snap tick 8 (800 ms). `hit_ms [800]`; land frame unflagged. |
| Fenwick R curtain | 3.0 s | 4–33 | 3400 ms | rise hit tick 4 |
| Quill R phased | 1.2 s | 2–13 | 1400 ms | hits 6, 10, **14** (hit 3 on the end tick). `phased_ticks [2,13]`, `phased_end_ms 1400`. |
| Ostra R Seawall | 3.0 s | 4–33 | 3400 ms | rise tick 4; loop to 3100, off 3100–3400 |

---

## 6. Per-champion briefs

L1 / L7 / L10 tables are from proposal §3. Damage numbers are **L7 bases**. Passives are off under Break unless a drawback is marked always-on. Every CC lists its school (Spellward).

### 6.1 Ostra, the Seawall — Support / Tank / Tidehold

Lean: Utility (bodyguard). Direction A, **Sea-Door Keeper**. Anims: idle, walk, attack, **shove** (Q), **guard** (W), ult (R), hit, death.

**L1:** HP 1260, Regen 8.2, ATK 48, POW 32, PRes 40, MRes 44, AS 0.660, Crit 2.0%, Range 1.5, MS 3.28.

**L7:** HP 1680, Regen 9.7, ATK 58, POW 38, PRes 62, MRes 64, AS 0.700, Crit 2.0%, Range 1.5, MS 3.28.

**L10:** HP 1890, Regen 10.45, ATK 63, POW 41, PRes 73, MRes 74, AS 0.720, Crit 2.0%, Range 1.5, MS 3.28.

Implement **exactly v1.3**. The 15% skillshot / 2 s / projectile-destroy wording is retired.

| Key | Skill | Unlock | Targeting / mechanics (v1.3) | Cast / CD / hit | Art / VFX triggers |
|---|---|---|---|---|---|
| P | Breakwater | L1 | Ostra and allies within **2.0** of her take **8% less damage** (step 4) from enemies more than **4.0** tiles away. Distance is from the source's position when the damage applies (Isra Long Sight measure). **All damage types.** No skillshot-only rule, no 15%, no 2 s gameplay cap. Off under Break. | always-on while not Broken | `ostra-breakwater` (apply/loop/off): rim shown while **≥1 allied champion other than Ostra** is inside r2.0. Display only: the DR also applies to Ostra alone. `ostra-breakwater-splash`: plays on the damage tick Breakwater reduced a hit on a protected unit (Ostra or an ally), at that unit's foot. Cosmetic cap: at most once per 2.0 s per unit. The 8% always applies. |
| Q | Shoal Shove | L1 | **`circle_target`**: centred on a **target enemy within 2.2**, r 1.4. Primary always hits. Not a free-aimed point, not locked to facing. Magic. L7 `85 + 20% ATK + 40% POW`. Knockback 1.2 tiles **away from Ostra**. 30% slow 1.0 s (Handicap, magic). | CD 9 s, cast 0.25 s, hit tick 3 (300 ms) | Anim `shove`. `ostra-shoal-shove` (drawn at max range, play centred on the target), `ostra-knockback`, `ostra-slow`. |
| W | Stand Guard | L1 | Ally-targeted, range 5.5. Ostra streaks to the ally and **stops 1.0 tile short, on the side facing the nearest enemy**. Both gain a shield `110 + 30% POW` (skill-scaled) `+ 4% of Ostra's max HP` for 3.0 s (ticks 2–31). On arrival, enemies within r 1.8 of the ally are **taunted to Ostra for 1.0 s** (Handicap, physical; ticks 2–11). | CD 15 s, cast 0.15 s (2 ticks), arrival tick 2 (200 ms) | Anim `guard`. `ostra-stand-guard` (ground centred on the ally; timing has `cast_range_tiles 5.5`, `stop_short_tiles 1.0`, `stop_side`). `ostra-taunt` (overhead; **rotate chevrons to point at Ostra**; cell is drawn pointing left). `ostra-guard-shell` on both. |
| R | Seawall | L5 | Circle, self, r 3.0, **fixed where she cast it**, live ticks 4–33, gone at **3400 ms**. Magic. L7 `90 + 40% POW` to enemies inside on the rise. They are **pushed out to r 3.2 once, at the rise**, and **slowed 30% for 3.0 s** (Handicap, magic; v1.1 1.5 s). While it stands, **allies inside take 20% less damage from sources outside the circle** (step 4; source position when damage applies). It **destroys and blocks nothing**; missiles fly through and land; units walk through. Counterplay is "fight inside the dome." **Whether Ostra herself gets the 20% is flag (a)** (§7). | CD 70 s, cast 0.4 s, rise/hit tick 4 (400 ms) | Anim `ult`. `ostra-seawall`: wind-up from cast; impact f1 at 400 ms; **loop until 3100 ms; 300 ms off strip; gone at 3400 ms** (engine holds the loop). `ally_dr_from_outside: 0.20`, `blocks_projectiles: false`. `ostra-knockback`, `ostra-slow`. `ostra-seawall-block`: plays on the damage tick Seawall reduced a hit on an ally inside from an outside source, at the point where the straight segment from the source to the ally crosses the r3.0 ring. The projectile is **not** removed; its own hit still plays. Cosmetic cap: once per 0.5 s per ally. If both DRs reduce the same hit, play only `seawall-block`. The DRs stack multiplicatively within step 4 (0.92 × 0.80). |

Icons: `p-breakwater`, `q-shoal-shove`, `w-stand-guard`, `r-seawall`.

### 6.2 Garrow, the Breach-Ram — Top / Tank / Ironwake

Lean: Utility (vanguard). Direction **B, Hawser Hauler**. Anims: idle, walk, attack, **swing** (Q), **drop** (W), ult (R), hit, death.

**L1:** HP 1340, Regen 8, ATK 54, POW 24, PRes 42, MRes 38, AS 0.680, Crit 2.0%, Range 1.5, MS 3.3.

**L7:** HP 1760, Regen 9.5, ATK 64, POW 30, PRes 64, MRes 58, AS 0.720, Crit 2.0%, Range 1.5, MS 3.3.

**L10:** HP 1970, Regen 10.25, ATK 69, POW 33, PRes 75, MRes 68, AS 0.740, Crit 2.0%, Range 1.5, MS 3.3.

Budget reports use index **121.5** (not the rounded 121).

| Key | Skill | Unlock | Targeting / mechanics | Cast / CD / hit | Art / VFX |
|---|---|---|---|---|---|
| P | Ballast | L1 | **Charge-only, confirmed.** Displacements (knockback, pull, knock-aside, swap) do nothing only during Breach travel ticks 5–8. He is displaced normally at all other times, including wind-up and after arrival. Damage, root, slow and stun still apply. A Turncoat swap that resolves mid-run does nothing; the root still applies. **Ves R drift is Motor velocity, not a displacement, so Ballast does not cancel it.** Off under Break. | — | `garrow-ballast`: ground run loop only during ticks 5–8; air "clank" when a displacement is ignored. |
| Q | Mooring Swing | L1 | Cone, targeted (facing the target), range 2.6, 90°. Physical. L7 `65 + 45% ATK`. 30% slow 1.0 s (Handicap, physical). Primary always hits; others roll Aim. | CD 7 s, cast 0.25 s, hit tick 3 (300 ms) | Anim `swing`. `garrow-mooring-swing`, `garrow-slow`. |
| W | Anchor Drop | L1 | Circle, self, r 2.0. Physical. L7 `70 + 30% ATK`. 35% slow 1.5 s (Handicap, physical; ticks 3–17). Shield `120` (skill-scaled) `+ 4% max HP` for 2.5 s (ticks 3–27). %HP is not skill-scaled; snapshot max HP at land. | CD 11 s, cast 0.3 s, hit tick 3 (300 ms) | Anim `drop`. `garrow-anchor-drop`, `garrow-slow`, `garrow-zinc-shell`. |
| R | Breach | L5 | Streak to a point, range 5.0, 12.5 tiles/s, path width 1.6. Physical. L7 `110 + 50% ATK` to each enemy the path body-touches. Windup ticks 0–4, run 5–8, arrival tick 8 (800 ms at max range). Knocked **aside 1.5 tiles**, perpendicular to the path, toward the side they were already on. **Exact centreline: flag (b).** Slowed 30% for **3.0 s**. On arrival, allies within 3.0 gain +20% MS for 2.5 s (ticks 8–32). Passes through units; pillars and enemy sanctuary stop him. A Lock during windup cancels; a Lock during the run stops him where he is (hits already made stand). | CD 60 s, cast 0.4 s windup + travel | Anim `ult`. `garrow-breach` (impact f1 = tick 5), `garrow-knock-aside`, `garrow-breach-arrival` (tick 8), `garrow-haste`, `garrow-ballast` during the run. Shorten windup on a shorter path so arrival still matches travel time. |

Icons: `p-ballast`, `q-mooring-swing`, `w-anchor-drop`, `r-breach`.

### 6.3 Tarq, the Rope-Runner — ADC / Marksman / Ironwake

Lean: Damage (dive carry). Direction A. Anims: idle, walk, attack, **bolt** (Q), **swing** (W), ult (R), hit, death. **No CC.**

**L1:** HP 900, Regen 4, ATK 66, POW 8, PRes 26, MRes 24, AS 0.840, Crit 6.0%, Range 4.8, MS 3.35.

**L7:** HP 1100, Regen 4.72, ATK 94, POW 12, PRes 36, MRes 32, AS 0.960, Crit 12.0%, Range 4.8, MS 3.35.

**L10:** HP 1200, Regen 5.08, ATK 108, POW 14, PRes 41, MRes 36, AS 1.020, Crit 15.0%, Range 4.8, MS 3.35.

| Key | Skill | Unlock | Targeting / mechanics | Cast / CD / hit | Art / VFX |
|---|---|---|---|---|---|
| P | Grapple-Sure | L1 | After W or R, his next **2 autos within 3.0 s** deal `25 + 20% ATK` bonus physical. Off under Break. | — | `tarq-grapple-sure`: layer `air` = 2 pips, `air-one` = 1 pip. Autos use **`tarq-auto`**. |
| Q | Hook Bolt | L1 | Line, range 6.0, width 0.5, **stops at the first enemy**. Physical. L7 `100 + 80% ATK`. If it hits a **champion**, W's remaining cooldown drops by 4 s, floored at 0. Nothing banks if W is ready. | CD 8 s, cast 0.3 s, release tick 3 (300 ms) | Anim `bolt`. `tarq-hook-bolt`. Strip is drawn at max range — **clip to the first-hit distance**. `pierce: "first"`. |
| W | Rope Swing | L1 | Streak to a point, 3.0 tiles, **any direction**. No damage. Starts Grapple-Sure. | CD 12 s, cast 0.15 s, land tick 2 (200 ms) | Anim `swing`. `tarq-rope-swing`. |
| R | Free Fall | L5 | Leap (streak) to a point within 5.0 at 12.5 tiles/s. Leaves on tick 4, lands by tick 8 (800 ms at max range). On landing, ring r 2.2: Physical L7 `220 + 110% ATK` (Aim per target). Starts Grapple-Sure. Pillars and enemy sanctuary stop the leap. No wall-jump. Windup shows the landing ring. | CD 55 s, cast 0.35 s (4 ticks) + travel | Anim `ult`. `tarq-free-fall` (ground at landing), `tarq-free-fall-leap` (flight). **Shorten the windup so impact f1 lands on the real landing tick** at short range. |

Icons: `p-grapple-sure`, `q-hook-bolt`, `w-rope-swing`, `r-free-fall`. Auto bolt: `vfx/tarq-auto/` (11×4 quarrel; team-neutral; flip, don't rotate).

### 6.4 Corvan, Chainwright — Jungle / Fighter / Ironwake

Lean: Hybrid (skirmisher). Direction A. Anims: idle, walk, attack, **sweep** (Q), **slip** (W), ult (R), hit, death.

**L1:** HP 1060, Regen 6.2, ATK 70, POW 14, PRes 38, MRes 32, AS 0.780, Crit 5.0%, Range 1.6, MS 3.4.

**L7:** HP 1320, Regen 7.28, ATK 92, POW 18, PRes 54, MRes 44, AS 0.860, Crit 8.0%, Range 1.6, MS 3.4.

**L10:** HP 1450, Regen 7.82, ATK 103, POW 20, PRes 62, MRes 50, AS 0.900, Crit 9.5%, Range 1.6, MS 3.4.

| Key | Skill | Unlock | Targeting / mechanics | Cast / CD / hit | Art / VFX |
|---|---|---|---|---|---|
| P | Links | L1 | Enemies hit by **Corvan's skills** (not autos) take **+8% damage from Corvan** for 4.0 s, refreshed on re-hit. Amp order step 3. Off under Break. | 4.0 s | `corvan-links` (status, ground). |
| Q | Chain Sweep | L1 | Cone, targeted, range 3.2, 60°. Physical. L7 `95 + 75% ATK`. 30% slow 0.8 s (Handicap, physical; ticks 3–10). Primary always hits. | CD 7 s, cast 0.25 s, hit tick 3 (300 ms) | Anim `sweep`. `corvan-chain-sweep`, `corvan-slow`. |
| W | Slip Chain | L1 | Streak, targeted, range 4.0. Physical. L7 `65 + 50% ATK`. On arrival, shield `50` (skill-scaled) `+ 6% max HP` for 2.5 s (ticks 2–26). %HP not skill-scaled; snapshot at land. | CD 11 s, cast 0.15 s, arrival tick 2 (200 ms) | Anim `slip`. `corvan-slip-chain`, `corvan-chain-loop`. |
| R | Gallows Chain | L5 | Unit-targeted enemy, range 4.5, missile 18 tiles/s, released on tick 4 (**400 ms**, not 350). Arrival tick = **`4 + ceil(d / 1.8)`**. Physical. L7 `150 + 80% ATK` to the target **and** the nearest other enemy within 4.0. **Choose the second target on missile arrival** (unless Anh later says otherwise). Both are **chained 3.2 s** (Bind, physical): mutual 2.0 leash; past 2.0 both are pulled toward the midpoint. While chained, **10% of post-mitigation damage either takes is dealt to the other** (ignores mitigation, no crit, not on-hit, never re-mirrors, breaks sleep). If no second enemy, **root 1.6 s** (Bind, physical). CD 60 s. | CD 60 s, cast 0.35 s (4 ticks), release 400 ms | Anim `ult`. `corvan-gallows-chain` (impact f1 on **arrival**; shorten windup at short range), `corvan-gallows-hook`, `corvan-gallows-tether` (tile dashed middle to real distance; shackles at feet; inward-chevron loops only while pulling), `corvan-root` when alone. |

Icons: `p-links`, `q-chain-sweep`, `w-slip-chain`, `r-gallows-chain`.

### 6.5 Quill, the Paper Knife — Mid / Assassin / Inkwell

Lean: Damage (AoE diver). Direction C. Anims: idle, walk, attack, **step** (Q), **ink** (W), ult (R), hit, death.

**L1:** HP 860, Regen 4, ATK 70, POW 30, PRes 24, MRes 24, AS 0.880, Crit 7.0%, Range 1.5, MS 3.5.

**L7:** HP 1040, Regen 4.72, ATK 96, POW 42, PRes 32, MRes 32, AS 1.020, Crit 12.0%, Range 1.5, MS 3.5.

**L10:** HP 1130, Regen 5.08, ATK 109, POW 48, PRes 36, MRes 36, AS 1.090, Crit 14.5%, Range 1.5, MS 3.5.

| Key | Skill | Unlock | Targeting / mechanics | Cast / CD / hit | Art / VFX |
|---|---|---|---|---|---|
| P | Fold | L1 | After any skill, her next auto within 3.0 s deals **+50% ATK** bonus physical. Off under Break. | — | `quill-fold`, `quill-fold-cut`. |
| Q | Paper Step | L1 | Streak (blink), targeted, range 5.5. Physical. L7 `110 + 85% ATK`. Path ignores units; pillars and sanctuary still stop it. | CD 8 s, cast 0.15 s, arrival tick 2 (200 ms) | Anim `step`. `quill-paper-step`. |
| W | Ink Cloud | L1 | Circle, self, r 1.8. Physical. L7 `60 + 45% ATK`. Blind 1.2 s (Handicap, physical; ticks 2–13). | CD 13 s, cast 0.2 s, hit tick 2 (200 ms) | Anim `ink`. `quill-ink-cloud`, `quill-blind`. |
| R | Thousand Folds | L5 | Circle, self, r 2.6. Physical. L7 `80 + 70% ATK` × **3 hits** at ticks **6, 10, 14** (600 / 1000 / 1400 ms). Hit 3 lands on the end tick. **Phased on live ticks 2–13, gone at 1400 ms** (1.2 s; was wrongly [2,14]). While phased: untargetable (no new autos or targeted skills; missiles in flight fizzle); immune to *new* disables and displacements; **area shapes still damage her**; she can't move or auto. | CD 50 s, cast 0.2 s | Anim `ult`. Use `quill-thousand-folds-timing.json` (`hit_ms [600,1000,1400]`, `phased_ticks [2,13]`, `phased_end_ms 1400`). `quill-phased`. Swap the body sprite to the ult (paper cut-out) row for the phased window. |

Icons: `p-fold`, `q-paper-step`, `w-ink-cloud`, `r-thousand-folds`.

### 6.6 Yarrow, the Hedge-Archer — ADC / Marksman / Fallowfield

Lean: Damage (front-to-back). Direction B. Anims: idle, walk, attack, **volley** (Q), **hop** (W), ult (R), hit, death. **No CC.**

**L1:** HP 900, Regen 4, ATK 70, POW 8, PRes 26, MRes 24, AS 0.800, Crit 6.0%, Range 5.8, MS 3.28.

**L7:** HP 1100, Regen 4.72, ATK 98, POW 12, PRes 36, MRes 32, AS 0.920, Crit 12.0%, Range 5.8, MS 3.28.

**L10:** HP 1200, Regen 5.08, ATK 112, POW 14, PRes 41, MRes 36, AS 0.980, Crit 15.0%, Range 5.8, MS 3.28.

| Key | Skill | Unlock | Targeting / mechanics | Cast / CD / hit | Art / VFX |
|---|---|---|---|---|---|
| P | Gleaning | L1 | **+12% damage** (autos and skills) against enemies that are **taunted or Bound** (root, leash, cage, chain). Step 3. Off under Break. | — | `yarrow-gleaning`. Autos use **`yarrow-auto`**. |
| Q | Sheaf Volley | L1 | Cone, range 5.8, 40°. Physical. L7 `130 + 90% ATK`. Aim per target. | CD 7.5 s, cast 0.3 s, hit tick 3 (300 ms) | Anim `volley`. `yarrow-sheaf-volley`. |
| W | Hedge Hop | L1 | Self dash, 2.0 tiles (rule 7 escape). No damage. Next auto within 3.0 s deals `+40% ATK` bonus physical. | CD 13 s, cast 0.15 s, land tick 2 (200 ms) | Anim `hop`. `yarrow-hedge-hop`, `yarrow-hop-ready`. |
| R | Harvest Moon | L5 | Self. For **3.0 s (30 ticks)** +40% attack speed (adds, R8-8), and each auto deals `20 + 15% ATK` bonus physical to the target **and every enemy within 1.2 of it**. **If she has a shield or Spellward when she casts it, it lasts 4.0 s.** Check moment (cast start vs release tick) is **flag (d)**. Not a channel; she can move. | CD 60 s, cast 0.1 s, release tick 1 (100 ms) | Anim `ult`. `yarrow-harvest-moon` or `yarrow-harvest-moon-warded` if the flag's check finds a shield/ward. GROUND layers under her body; arc top at the shoulder (foot − 15 px). `yarrow-moon-splash` on each auto target during R. |

Icons: `p-gleaning`, `q-sheaf-volley`, `w-hedge-hop`, `r-harvest-moon`. Auto: `vfx/yarrow-auto/` (13×6 arrow; flip, don't rotate).

### 6.7 Teodric, Rust-Oath — Top / Fighter / Saltmarch

Lean: Hybrid (anti-carry). Direction A. Anims: idle, walk, attack, **bite** (Q), **oath** (W), ult (R), hit, death.

**L1:** HP 1100, Regen 6.2, ATK 70, POW 12, PRes 38, MRes 30, AS 0.820, Crit 5.0%, Range 1.6, MS 3.35.

**L7:** HP 1360, Regen 7.28, ATK 92, POW 16, PRes 54, MRes 42, AS 0.900, Crit 8.0%, Range 1.6, MS 3.35.

**L10:** HP 1490, Regen 7.82, ATK 103, POW 18, PRes 62, MRes 48, AS 0.940, Crit 9.5%, Range 1.6, MS 3.35.

| Key | Skill | Unlock | Targeting / mechanics | Cast / CD / hit | Art / VFX |
|---|---|---|---|---|---|
| P | Rust | L1 | **Autos only.** Each auto lowers the target's attack speed by **6% for 3.0 s**, stacking to **3 (−18%)**, refreshed on a new auto. Q and R do **not** stack Rust. `AS = stat_AS × (1 + Σ bonuses − Σ rust)`, floored at 0.5 × stat AS. Off under Break. | — | `teodric-rust`: layers **`air-s1` / `air-s2` / `air` = 1 / 2 / 3 stacks**. |
| Q | Rust Bite | L1 | Unit-targeted strike, range 2.0. Physical. L7 `120 + 95% ATK`. Disarm 1.0 s (Handicap, physical; ticks 2–11). | CD 9 s, cast 0.2 s, hit tick 2 (200 ms) | Anim `bite`. `teodric-rust-bite`, `teodric-disarm`. |
| W | Oathguard | L1 | Self. No damage. Shield `45` (skill-scaled) `+ 10% max HP` for 3.0 s (ticks 1–30). **Removes slows only** on cast: a one-time strip of his current slows. Not a §6.7 dispel; other Handicaps stay. No immunity window; a slow applied after the cast lands normally. | CD 13 s, cast 0.1 s, hit tick 1 (100 ms) | Anim `oath`. `teodric-oathguard`, `teodric-oath-shell`. |
| R | Corrode | L5 | Cone, range 4.0, 70°. Physical. L7 `190 + 105% ATK`. Disarm **2.4 s** (Handicap, physical; ticks 4–27) on every enemy hit. Aim per target. | CD 55 s, cast 0.4 s, hit tick 4 (400 ms) | Anim `ult`. `teodric-corrode`, `teodric-disarm`. |

Icons: `p-rust`, `q-rust-bite`, `w-oathguard`, `r-corrode`.

### 6.8 Tavi, the Salt-Circle — Mid / Mage / Saltmarch

Lean: Hybrid (zone control). Direction C, Salt-Crone (brimless; **ship the card as drawn**, Q14). Anims: idle, walk, attack, **lash** (Q), **pour** (W), ult (R), hit, death.

**L1:** HP 1020, Regen 4.4, ATK 46, POW 70, PRes 30, MRes 30, AS 0.700, Crit 2.0%, Range 4.6, MS 3.25.

**L7:** HP 1200, Regen 5, ATK 52, POW 100, PRes 38, MRes 40, AS 0.760, Crit 2.0%, Range 4.6, MS 3.25.

**L10:** HP 1290, Regen 5.3, ATK 55, POW 115, PRes 42, MRes 45, AS 0.790, Crit 2.0%, Range 4.6, MS 3.25.

| Key | Skill | Unlock | Targeting / mechanics | Cast / CD / hit | Art / VFX |
|---|---|---|---|---|---|
| P | Salt Circle | special | **(a) Drawback, always on:** W and R fields end early the tick she is more than **5.0** tiles from their centre, checked every tick, from any cause. `salt_tether=5.0`. **(b) Off under Break:** while she stands inside one of her own fields, she takes **10% less damage** (step 4). | — | `tavi-salt-circle` for (b). `tavi-field-crumble` at the field centre when a field ends early; **cut the field strip at once**. `vfx_warn_from_tiles: 4.5` is **VFX only** — starts the crumble warn loop. Gameplay end is still the 5.0 tether. Autos use **`tavi-auto`**. |
| Q | Brine Lash | L1 | Cone, range 4.6, 60°. Magic. L7 `120 + 95% POW`. Aim per target. | CD 6.5 s, cast 0.28 s, hit tick 3 (300 ms) | Anim `lash`. `tavi-brine-lash`. |
| W | Salt Ring | L1 | Circle, point, range 5.0, r 2.0. Live ticks **3–17**, gone at **1800 ms**. **3 pulses** at ticks **8, 13, 18**. Magic. L7 `22 + 15% POW` **per pulse**. Land (tick 3) is **visual + slow only, no damage**. The last pulse lands at 1800 ms, the instant the field ends. Enemies inside slowed 20% (Handicap, magic). Salt-field tether applies. | CD 12 s, cast 0.3 s, land tick 3 (300 ms) | Anim `pour`. `tavi-salt-ring` (re-rendered; `hit_ms [800, 1300, 1800]`, `damage_on_land: false`, `live_ticks [3,17]`, `end_ms 1800`). `tavi-slow`. |
| R | Tide-Circle | L5 | Circle, point, range 5.0, r 2.8. Magic. L7 `140 + 70% POW` **on landing**. Enemies inside when it lands are **caged 2.4 s** (Bind, magic; live ticks 5–28, gone at **2900 ms**). Fixed-anchor leash at the circle centre, r 2.8: they can act but can't leave. Tether: if Tavi is more than 5.0 from the centre, the cage ends that tick. CD 70 s. | CD 70 s, cast 0.5 s, land/hit tick 5 (500 ms) | Anim `ult`. `tavi-tide-circle` (`live_ticks [5,28]`, `end_ms 2900`). `tavi-caged`: **rotate** the dashed line (drawn horizontal at 1x) from the target toward the field centre and tile it to the real distance. |

Icons: `p-salt-circle`, `q-brine-lash`, `w-salt-ring`, `r-tide-circle`. Auto: `vfx/tavi-auto/`.

### 6.9 Ves, the Gale-Shepherd — Support / Enchanter / Highcairn

Lean: Utility (tempo). Direction B. Anims: idle, walk (90 ms frames), attack, **gust** (Q), **tailwind** (W), ult (R), hit, death.

**L1:** HP 860, Regen 3.8, ATK 44, POW 66, PRes 24, MRes 28, AS 0.700, Crit 2.0%, Range 5.4, MS 3.3.

**L7:** HP 1040, Regen 4.4, ATK 50, POW 88, PRes 32, MRes 38, AS 0.750, Crit 2.0%, Range 5.4, MS 3.3.

**L10:** HP 1130, Regen 4.7, ATK 53, POW 99, PRes 36, MRes 43, AS 0.775, Crit 2.0%, Range 5.4, MS 3.3.

| Key | Skill | Unlock | Targeting / mechanics | Cast / CD / hit | Art / VFX |
|---|---|---|---|---|---|
| P | Updraft | L1 | Allies within **3.0** tiles move **8% faster** (does not stack with itself). MS bonuses add, then the strongest slow multiplies. Off under Break. | — | `ves-updraft`. Autos use **`ves-auto`**. |
| Q | Gust | L1 | Cone, range 5.0, 70°. Magic. L7 `50 + 40% POW`. Knockback 1.5 tiles away from Ves (displacement). Spellward stops this (magic). | CD 10 s, cast 0.28 s, hit tick 3 (300 ms) | Anim `gust`. `ves-gust`, `ves-knockback`. |
| W | Tailwind | L1 | Ally-targeted (**self allowed**), range 6.5. Heal `60 + 35% POW` (skill-scaled, combat ×0.75), **+35% MS for 2.5 s** (ticks 2–26), and a **basic dispel** (§6.7). | CD 13 s, cast 0.2 s, land tick 2 (200 ms) | Anim `tailwind`. `ves-tailwind` (streak drawn at **143 px = 6.5 tiles** — scale the dashed middle to the real distance; keep the arrival loop at the ally's feet), `ves-haste`. |
| R | Eye of the Gale | L5 | Circle, point, range 8, r 3.2. Live ticks **5–44**, gone at **4500 ms** (4.0 s). **8 pulses** on ticks 5, 10, … 40 (first pulse on the land tick, Floodgate precedent). Magic. L7 `7 + 3.5% POW` per pulse (total `56 + 28% POW`). Enemies inside **drift 1.0 tile/s toward the centre** (Handicap, magic: added Motor velocity, **not** a displacement, so it does not cancel casts and **Ballast does not cancel it**) and are **slowed 20%**. Spellward stops the drift (magic). | CD 70 s, cast 0.5 s, land tick 5 (500 ms) | Anim `ult`. `ves-eye-of-the-gale` (`live_ticks [5,44]`, `end_ms 4500`, `hit_ms [500…4000]`). `ves-drift`: **point chevrons at the field centre** per target. |

Icons: `p-updraft`, `q-gust`, `w-tailwind`, `r-eye-of-the-gale`. Auto: `vfx/ves-auto/`.

### 6.10 Fenwick, the Reed-Warden — Jungle / Mage / Mirefall

Lean: Utility (protector). Direction A. Career archetype tag **`"utility"`**, like Saelo (flex mage/support). Anims: idle (160 ms), walk (110 ms), attack, **snap** (Q), **ring** (W), ult (R), hit, death. Anh kept the shot-blocking curtain.

**L1:** HP 1000, Regen 4.6, ATK 46, POW 62, PRes 30, MRes 30, AS 0.700, Crit 2.0%, Range 4.8, MS 3.35.

**L7:** HP 1180, Regen 5.2, ATK 52, POW 92, PRes 38, MRes 40, AS 0.760, Crit 2.0%, Range 4.8, MS 3.35.

**L10:** HP 1270, Regen 5.5, ATK 55, POW 107, PRes 42, MRes 45, AS 0.790, Crit 2.0%, Range 4.8, MS 3.35.

| Key | Skill | Unlock | Targeting / mechanics | Cast / CD / hit | Art / VFX |
|---|---|---|---|---|---|
| P | Lantern-Lit | L1 | An enemy that damages an **ally within 3.0** of Fenwick is **Lit** for 3.0 s. Fenwick's skills deal **+20%** to Lit enemies (step 3). It is **not** applied by Fenwick's own damage. "An ally" reads as allies other than Fenwick. **Whether damage to Fenwick himself Lights the attacker is flag (e).** Off under Break. | — | `fenwick-lit` (AIR moth over the Lit enemy). Autos use **`fenwick-auto`**. |
| Q | Lantern Snap | L1 | Circle, targeted (around the target), range 5.0, r 1.2. Magic. L7 `120 + 95% POW`. 25% slow 1.0 s (Handicap, magic), **40% on a Lit target**. Primary always hits; others roll Aim. | CD 7 s, cast 0.25 s, hit tick 3 (300 ms) | Anim `snap`. `fenwick-lantern-snap`, `fenwick-snap-flare`, `fenwick-slow`. |
| W | Reed Ring | L1 | Ally-targeted (**self allowed**), range 6.0. Shield `130 + 45% POW` (skill-scaled) for 3.0 s (live ticks 2–31, gone at **3200 ms**). **6 ticks after landing (tick 8 / 800 ms) the reeds snap:** enemies within r 1.8 of the shielded ally take `40 + 25% POW` magic, are knocked back 1.2 tiles away from the ally, and slowed 25% for 1.0 s. The text does not tie the snap to the shield surviving. **If the ally dies (or the shield breaks) before tick 8: flag (c).** | CD 14 s, cast 0.2 s, land tick 2, snap tick 8 | Anim `ring`. `fenwick-reed-ring` (`hit_ms [800]`, land frame unflagged, `live_ticks [2,31]`, `end_ms 3200`). |
| R | Reed Curtain | L5 | Wall segment, point, range 6.0: length 4.0, thickness 0.5, centred on the point, **perpendicular to the Fenwick→point line**. Live ticks 4–33, gone at **3400 ms**. Magic. L7 `120 + 60% POW` to enemies whose body the segment overlaps when it rises (tick 4). While it stands: **enemy line skillshots stop at the curtain** (as at a pillar face, §6.8); **enemy targeted missiles and ranged autos whose path crosses it are absorbed** (no damage, no CC; the attacker's cooldown or auto is still spent), including wave-2 auto bolts. It does **not** block units, dashes, cones, point or circle lands, self-centred shapes, melee autos, or allied shots. | CD 60 s, cast 0.4 s, rise/hit tick 4 (400 ms) | Anim `ult`. `fenwick-reed-curtain` (re-rendered, 30 run frames, `end_ms 3400`, `hit_ms [400]`). Drawn horizontal (88 px = 4.0 tiles). **Rotate the ground line** to the real wall direction; **keep the reeds upright**. `fenwick-reed-burst` plays at the curtain face where a shot was stopped. |

Icons: `p-lantern-lit`, `q-lantern-snap`, `w-reed-ring`, `r-reed-curtain`. Auto: `vfx/fenwick-auto/`.

---

## 7. FLAGGED, pending Anh

These five edge cases are **not** decided. Implement them behind a clearly named config flag with a documented default so they can be flipped **without a code change** (a single exported flags object, e.g. `sim/wave2_flags.ts`, read at runtime). Defaults below follow the narrowest reading of the v1.3 text. They are not Anh's rulings.

| Flag | Question | Documented default | Why this default |
|---|---|---|---|
| `ostra_seawall_includes_self` | **(a)** Does Ostra get the 20% Seawall reduction herself while she stands inside? Breakwater says "Ostra and allies"; Seawall says "allies inside." | `false` | The Seawall sentence names allies, not Ostra. |
| `displacement_centerline` | **(b)** Push direction for a unit exactly on the centre line: Garrow R knock-aside (exactly on the path centreline) and Ostra R push-out (exactly at the ring centre). The art does not care which way; the engine needs a deterministic rule. | `"caster_right"` | Garrow: perpendicular to the path toward the caster's right (sign of the 2D cross product with the caster's facing). Ostra: along her facing at the rise, to r 3.2. Same flag key, two applications. |
| `fenwick_reed_ring_snap_if_ally_dead` | **(c)** Does Fenwick W snap still fire if the shielded ally dies (or the shield breaks) before tick 8? | `true` (fire at the ally's last position) | The proposal makes the snap unconditional and centred on the ally; it does not tie the snap to the shield surviving. |
| `yarrow_harvest_moon_ward_check` | **(d)** Yarrow R 4.0 s check at **cast start** vs **release** (1 tick later). It only matters for a shield or ward landing in that one tick. The AI row waits for an incoming shield or ward. | `"release"` | "When she casts it" is read as the release tick (tick 1), when the buff actually starts. Allowed values: `"start"` \| `"release"`. |
| `fenwick_lit_on_self_damage` | **(e)** Does an enemy become Lit when it damages Fenwick himself? The text says "an ally within 3.0 tiles of Fenwick." | `false` | "An ally" is read as allies other than Fenwick. |

Plus, already decided by Anh this pass (not flags):

- **Q10 §5.5 compensations:** do **not** apply. Ship v1.3 numbers as written.
- **Q11 §5.6 Bind chain:** **watch-only**. Extend reporting later if asked; do not add shared Bind/taunt DR or a new AI "no third hold" rule in this wave.

---

## 8. Q13 — proposed engine hooks

New kit fields plus sim code, wave-1 style. Reuse the listed existing hook; do not invent a second path when one already works.

| Item | Proposed hook |
|---|---|
| Garrow Ballast | Guard `applyDisplacement` (`sim/motor.ts`) and `applySwap` (`sim/wave1.ts`): if the target is Garrow on Breach travel ticks 5–8, no-op the move/swap; leave damage, root, slow, stun alone. Do **not** filter Motor velocity (Ves drift is not a displacement). |
| Garrow R knock-aside | New helper next to `applyPullToward` / `applyDisplacement`: `applyKnockAside(unit, pathDir, 1.5)`. Perpendicular, toward the side of the path the unit is already on. On exact centreline, read `displacement_centerline`. |
| Ostra R push-out | One-shot radial `applyDisplacement` at the rise, to r 3.2 from the ring centre. On exact centre, read `displacement_centerline`. |
| Ostra P/R DR | Extend `damageTakenMult` (`sim/wave1.ts`), same step-4 path as Floodgate / Straw / Hedgegrowth. Measure source position at apply time (Isra Long Sight pattern). Seawall self-DR reads `ostra_seawall_includes_self`. Stack 0.92 × 0.80 when both apply. |
| Corvan R chain | Extend the existing `leash` `StatusInstance` payload (already has "leash anchor") to a **pair** with a midpoint pull when separation > 2.0. Mirror 10% in the post-mitigation path next to `absorbDamage` (`sim/status.ts` / combat): HP loss, no mitigation, no crit, not on-hit, never re-mirrors, breaks sleep. Choose the second target on missile arrival. Solo fallback: existing `root` Bind, 1.6 s. Missile motion at 18 tiles/s from tick 4, arrival `4 + ceil(d / 1.8)`. |
| Tavi R cage / P tether | Same `leash` Bind with a **fixed world-point** anchor, r 2.8 (they can act, can't leave). Tick the 5.0 tether every tick (any cause) and end the field/cage; play `tavi-field-crumble` and cut the strip. P(b) 10% DR goes through `damageTakenMult`. |
| Quill R phased | A timed unit flag, same family as `startChannel` / `isHardLocked`: block new autos and targeted skill starts; fizzle in-flight missiles on her; ignore *new* disables in `applyPendingStatuses` and *new* `applyDisplacement`; let area `queueSkillDamage` through; zero move and auto while live ticks 2–13 (gone at 1400 ms). |
| Fenwick R curtain | Register a temporary segment on the same path used for **pillar faces** (`sim` geometry / sanctuary clip, §6.8). Filter: enemy lines stop; enemy targeted missiles and ranged autos (including `*-auto` bolts) are absorbed (spend the cooldown/auto, no damage/CC, play `fenwick-reed-burst`). Do not add it to unit/dash/cone/point/circle/self/melee/allied shot blocking. |
| Ves R drift | Add 1.0 tile/s toward the centre in `desiredVelocity` / `integrateSteering` (`sim/motor.ts`), plus a magic 20% `slow` status. Spellward rejects the handicap (existing `spellward` check). Pulses: clone `startFloodgate` / `tickPulseAuras` (first pulse on the land tick). |
| Fenwick Lit | A mark in `sim/marks.ts` (same family as Huntress / Kerrig marks). Apply in the post-damage path when an enemy damages an ally within 3.0 of Fenwick; not when Fenwick deals the damage. Amp +20% to his skills at step 3 via `kitAmps` (`sim/passives.ts`). `fenwick_lit_on_self_damage` controls whether damage to Fenwick himself also applies it. |
| % max HP shields | Extend `AbilityShield` with optional `max_hp` (fraction). Amount = skill-scaled flat/POW + fraction × snapshot max HP at land (Rewound Moment already does `p.rewind_shield * u.max_hp`). Ostra W uses **Ostra's** max HP for both recipients. |
| Fenwick W snap | A delayed pending land (`PendingSkillLand` / `landPendingSkills` in `sim/cast.ts`) at tick 8, r 1.8 around the shielded ally. If the ally is gone, read `fenwick_reed_ring_snap_if_ally_dead` (default: fire at last position). |
| Yarrow R | Reuse Pell `as_buff` for +40% AS; on each auto during the window, add `20+15% ATK` to the target and `circle` r 1.2 (combat auto path, `yarrow-moon-splash`). Duration 3.0 s, or 4.0 s if she has a shield or Spellward at the moment named by `yarrow_harvest_moon_ward_check`. |
| Tarq Q refund | On a champion hit in the line-land path, subtract 4 s from W's remaining cooldown, floor at 0. Do not bank if W is ready. `pierce: "first"` already exists. |

`apps/watch/src/lib/wave1-vfx.ts` must also grow extra layer names (`air-one`, `air-s1`, `air-s2`) and multi-`hit_ms` / `live_ticks` clocks, or Rust stacks, Grapple-Sure's second pip, and the timed fields will drop. Add the five `*-auto` slugs to `autoProjectileKey`.

Cast-policy rows stay in proposal §4; integrate after the new shapes can actually fire.

---

## 9. Resolved rulings (was §7 SPEC QUESTIONS)

All of Q1–Q9, Q12–Q20 are ruled as in `engineer-spec-rulings-wave2.md`, and are applied in this brief. Short restatement:

| Q | Ruling |
|---|---|
| Q1 | Ostra P/R exactly v1.3. Triggers in §6.1. Event strips stay. No projectile destroy. |
| Q2 | Ostra Q is `circle_target` on an enemy within 2.2; primary always hits. |
| Q3 | Ballast is charge-only (ticks 5–8). |
| Q4 | Garrow and Tarq are Ironwake. Ostra stays Tidehold. |
| Q5 | Rust is autos only. |
| Q6 | Teodric W is a one-time slow-only strip, not a basic dispel. |
| Q7 | `vfx_warn_from_tiles 4.5` is VFX only; gameplay tether is 5.0. |
| Q8 | End-tick rule in §5. Pulse on the end tick still lands. |
| Q9 | Salt Ring tick 3 is visual + slow only. `hit_ms [800, 1300, 1800]`. |
| Q10 | Anh: no §5.5 trims; v1.3 numbers as written. |
| Q11 | Anh: Bind chain watch-only. |
| Q12 | Ostra W stops 1.0 tile short, enemy-facing side. |
| Q13 | Hooks in §8. |
| Q14 | Ship the Tavi card as drawn. |
| Q15 | Reports use Garrow index 121.5. |
| Q16 | Ids stay `ostra` / `garrow`. Direction names: Sea-Door Keeper, Hawser Hauler. |
| Q17 | Seawall 20% DR kept; metadata now has `ally_dr_from_outside: 0.20`. |
| Q18 | Corvan R release is 400 ms (tick 4). |
| Q19 | Fenwick is `"utility"` (Saelo's flex bucket). Tavi is `"mage"`. |
| Q20 | New auto bolts: `tarq-auto`, `yarrow-auto`, `tavi-auto`, `ves-auto`, `fenwick-auto`. |

Open only: the five flags in §7.

---

## 10. File-existence results (post-rulings)

Checked Mon 30 Nov 2026 against the ten final folders and every path in the rulings change log.

**Every listed changed and new file exists.**

- Re-rendered full sets: `tavi-salt-ring/` (15 files, including the 1800 ms end-pulse frame; the rulings note said 11, which matches strips+timing+contact without in-play/previews — the full authored set of 15 is present), `fenwick-reed-curtain/` (15 files, 30 run frames, `end_ms 3400`).
- JSON/note/atlas/handoff fixes listed in the rulings file: all 24 paths exist. Confirmed fields include `hit_ms [800,1300,1800]`, `damage_on_land: false`, `live_ticks` / `end_ms` on Tavi/Ves/Fenwick/Ostra, `phased_ticks [2,13]`, `ally_dr_from_outside: 0.20`, `blocks_projectiles: false`, `shape circle-targeted`, `stop_short_tiles: 1.0`, `vfx_warn_from_tiles: 4.5`.
- New auto bolts (Q20): 6 files each × 5 = **30 new files**, all present (`*-air-{blue,red}-{1x,2x}.png`, contact, timing.json).
- Totals in the rulings file: 50 changed and 30 new. No missing references from atlas, handoff, or timing.json layer `files` (1x and implied 2x) on a fresh walk of the 10 finals.
- Checks-final folders were **not** regenerated (Chief Designer left them predating these edits).

Non-blocking: Tavi card `head_ok` is waived (Q14, ship as drawn).

---

## 11. What would still block a wrong implementation

1. The five §7 flags — if hard-coded instead of flagged, Anh cannot flip them later without a code change.
2. Playing Ostra P/R from the old handoff text (15% skillshot, projectile destroy) instead of v1.3.
3. Treating inclusive `end_tick` as "gone at the start of the last live tick" (the old 3100 / 4400 ms wording). Use §5.
4. Skipping the new sim hooks in §8 (pair Bind, phased, curtain, Ballast, far-source DR, % max-HP shields).
5. Nothing in the art package is missing.
