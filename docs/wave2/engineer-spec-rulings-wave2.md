# Wave-2 engineer spec questions: Chief Designer rulings

**For:** Engineer (answers to `/workspace/eng/wave2/integration-brief.md` §7, Q1–Q20)
**From:** Chief Designer, for Anh. Drafted Mon 30 Nov 2026, KST.
**Source of truth:** `gdd/lanebound-roster-wave2-proposal.md` **v1.3** (cited below as "P l.N" = proposal line N). Where a handoff, VFX note or atlas disagreed with it, the proposal wins and the art was changed to match (change log at the end).
**Not ruled here:** **Q10** (§5.5 budget compensations) and **Q11** (§5.6 Bind chain): **Anh decides these himself.**

---

## Q1. Ostra Breakwater and Seawall: implement v1.3; both event strips stay, with new triggers

**Kit (P l.416, l.422, l.426):**
- **Breakwater (P):** Ostra and allies within **2.0** of her take **8% less damage** (step 4) from enemies more than **4.0** tiles away.
  - Distance is from the source's position when the damage applies to the damaged unit (the Isra Long Sight measure).
  - All damage types count. There is no skillshot-only rule, no 15% and no 2 s limit.
- **Seawall (R):** fixed ring r3.0, standing for 3.0 s. While it stands, **allies inside take 20% less damage from sources outside the circle** (step 4; "outside" uses the source position when the damage applies).
  - It **destroys and blocks nothing.** Missiles fly through and land, and units walk through.
  - Enemies inside at the rise are pushed to r3.2 and slowed 30% for 3.0 s. This happens once, at the rise.
  - Counterplay is "fight inside the dome" (l.426).
  - Whether Ostra herself gets the 20% is a NEEDS ANH item (see the end).

**Visual triggers (the existing strips play unchanged):**

| Strip | Trigger | Where |
|---|---|---|
| `ostra-breakwater` (apply / loop / off) | Rim shown while ≥1 allied champion other than Ostra is inside r2.0. Display only: the DR also applies to Ostra alone. | On Ostra |
| `ostra-breakwater-splash` | The damage tick on which Breakwater reduced a hit on a protected unit (Ostra or an ally). Any damage type. | Protected unit's foot. Cosmetic cap: at most once per 2.0 s per unit. The 8% always applies. |
| `ostra-seawall` | Wind-up from cast; impact f1 at 400 ms (tick 4, rise and push); loop frames until 3100 ms; then the 300 ms off strip; gone at **3400 ms** (live ticks 4–33). | Ring centre |
| `ostra-seawall-block` | The damage tick on which Seawall reduced a hit on an ally inside from an outside source. | Where the straight segment from the source position to the ally crosses the r3.0 ring. The projectile is not removed; its own hit plays as normal. Cosmetic cap: once per 0.5 s per ally. |

- If both DRs reduce the same hit, play only `seawall-block`.
- The DRs stack multiplicatively within step 4 (0.92 × 0.80), as every step-4 modifier does.

## Q2. Ostra Q: targeted circle, not a point "ahead"
- P l.418 says "Circle, targeted, range 2.2, r 1.4". This is the same wording as Fenwick Q (P l.246, "targeted (around the target)… the primary always hits") and Torun Shell-Slam.
- So it is the sim `circle_target` shape: centred on a **target enemy** within 2.2, with the primary always hit. It is not a free-aimed point and not locked to her facing.
- The knockback goes away from Ostra.
- The strip is drawn at max range and plays centred on the target. The note and handoff are fixed.

## Q3. Garrow Ballast: charge-only, confirmed
- P l.156, W2-1 (l.700), §10.5: displacements do nothing only during the 4 travel ticks of Breach (ticks 5–8). He is displaced normally at all other times, including the wind-up and after arrival.
- Damage, root, slow and stun still apply.
- A Turncoat swap that resolves mid-run does nothing, and the root still applies.
- The handoff line was loose wording and has been fixed.

## Q4. Faction: Garrow and Tarq are **Ironwake**
- P §3.1 l.142, §3.7 l.316, and both atlases. The handoff line 3 in both is fixed.
- Ostra stays Tidehold (§3.10).

## Q5. Teodric Rust: **autos only**
- P l.184 "Each auto… A new auto refreshes the timer."
- Q and R do not stack Rust. The handoff and atlas are fixed.

## Q6. Teodric W: **slows only**
- P l.188 "removes slows on Teodric". It is a one-time strip of his current slows on cast.
- It is not a §6.7 dispel: other Handicaps (disarm, taunt, drift and so on) stay.
- The proposal states no immunity window, so a slow applied after the cast lands normally.

## Q7. Tavi `warn_from_tiles 4.5`: **VFX only**
- The gameplay number is the 5.0 tether, checked every tick (P l.272).
- 4.5 only starts the crumble warn loop. The field and cage end on the tick she is more than 5.0 from the centre, and the collapse frames play then.
- The key is renamed `vfx_warn_from_tiles`.

## Q8. End-tick convention (one rule for every timed effect)

**Rule:**
- An effect of duration **D** that starts on tick **s** is live on ticks **s … s+10D−1**, and is **gone from tick e = s+10D (e×100 ms)**.
- Every `[a, b]` pair in the wave-2 jsons already uses this inclusive form. Examples: Ostra stand [4,33], Fenwick shield [2,31], Tavi cage [5,28], Garrow haste [8,32].
- Bare `end_tick` keys are removed and replaced by `live_ticks [s, e−1]` plus `end_ms = e×100`.

**Events:**
- Events the proposal schedules (pulses, hits, snaps) sit on absolute ticks.
- An event scheduled exactly on **e** is the effect's last act. It resolves on e, before the effect is removed in that tick's cleanup.
- Only two wave-2 events do this: Tavi W pulse 3 and Quill R hit 3.

**Ves R first pulse:** it follows the wave-1 Floodgate precedent, where the first pulse is on the land tick (`startFloodgate` sets `next_pulse_t = state.t`).
- Side note: the wave-1 Floodgate currently ends at its last pulse (2.0 s), not at 2.5 s. Please check this while you are in there.

**Visual rule:**
- The strip's run frames cover s → e.
- An end-tick event is drawn on the dissolving frame at e. The linger fade plays after e and is visual only.
- **The strips were checked frame by frame. They now match exactly, so the engine plays them as authored, with no trim or hold.** The one exception is the Ostra Seawall loop (see Q1).

| Effect | Proposal | Live ticks | Gone at | Events | Strip run (checked) |
|---|---|---|---|---|---|
| Tavi W Salt Ring | 1.5 s | 3–17 | 1800 ms | land tick 3 (rim + slow only); pulses **8, 13, 18**. **The last pulse lands at 1800 ms, the instant the field ends.** | 300–1800 live, plus the 1800 end-pulse frame. **Fixed** (was 1.6 s) |
| Tavi R cage | 2.4 s | 5–28 | 2900 ms | land + hit tick 5 | 500–2900 ✓ |
| Ves R Eye of the Gale | 4.0 s | 5–44 | **4500 ms** | 8 pulses: 5, 10, … 40 (500…4000 ms) | 500–4500 (40 frames) ✓. "End 4400 ms" was wrong text and has been fixed. |
| Fenwick W shield | 3.0 s | 2–31 | **3200 ms** | snap tick 8 (800 ms) | 200–3200 ✓. "End 3100 ms" was wrong text (it was the last frame's *start*) and has been fixed. |
| Fenwick R curtain | 3.0 s | 4–33 | 3400 ms | rise hit tick 4 | **Fixed:** was 31 frames (3.1 s), now 30 |
| Quill R phased | 1.2 s | 2–13 | 1400 ms | hits 6, 10, **14** (hit 3 on the end tick) | was `phased_ticks [2,14]` (1.3 s); fixed to [2,13] |
| Ostra R Seawall | 3.0 s | 4–33 | 3400 ms | rise tick 4 | loop to 3100, off 3100–3400 (engine holds the loop) |

## Q9. Tavi Salt Ring tick 3: **visual and slow only**
- P l.276 has 3 pulses at +5, +10 and +15 ticks after landing.
- Landing (tick 3) draws the rim and starts the slow, with no damage.
- `hit_ms` is now **[800, 1300, 1800]** and `damage_on_land: false`.

## Q10, Q11. **Anh decides.** No ruling here.

## Q12. Ostra W: **implement the stop-short**
- P l.420: ally-targeted, range 5.5. She streaks to the ally and stops **1.0 tile short, on the side facing the nearest enemy**.
- The json is fixed (`cast_range_tiles 5.5`, `stop_short_tiles 1.0`, `stop_side`; `dash_tiles` removed), and so is the handoff.
- The strip is centred on the ally and needs no change.

## Q13. Hooks: intended behaviour from the text (the choice of hook is Engineer's)

| Item | What the proposal says | Gaps |
|---|---|---|
| Garrow Ballast | P l.156, W2-1. See Q3. Every displacement kind (knockback, pull, knock-aside, drift, swap) is ignored only on travel ticks 5–8. | — |
| Garrow R knock-aside | P l.162. Each enemy whose body the path touches is moved 1.5 tiles perpendicular to the path, toward the side of the path line it was already on. Plus a 30% slow for 3.0 s. | A unit exactly on the centreline: not stated (NEEDS ANH, item 2) |
| Ostra R push-out | P l.422. Enemies inside on cast are moved radially to r3.2 (displacement), once, at the rise. | A unit exactly at the centre: not stated (NEEDS ANH, item 2) |
| Ostra P/R DR | See Q1. Both are step 4 and both use the source position at damage time. | Ostra in her own Seawall (NEEDS ANH, item 1) |
| Corvan R chain | P l.220. Cast 4 ticks; missile at 18 tiles/s; damages the target **and** the nearest other enemy within 4.0 of it. Both are Bound 3.2 s with a mutual 2.0 leash; past 2.0 both are pulled toward the midpoint. 10% of post-mitigation damage either one takes is dealt to the other: ignores mitigation, no crit, not on-hit, never re-mirrors, breaks sleep. No second enemy: root 1.6 s. | The text doesn't say when the second target is chosen. The art (handoff) assumes on missile arrival. Use arrival unless Anh says otherwise. |
| Tavi R cage / P tether | P l.272, l.278. Fixed anchor at the centre, r2.8; caged units can act but can't leave. Ends early the tick Tavi is more than 5.0 from the centre (checked every tick, from any cause). P(b): she takes 10% less damage while inside her own field (step 4). | — |
| Quill R phased | P l.306, W2-2. Live ticks 2–13 (Q8): untargetable (no new autos or targeted skills; missiles in flight fizzle); immune to *new* disables and displacements; area shapes still damage her; can't move or auto. | — |
| Fenwick R curtain | P l.250. Segment 4.0 × 0.5, centred on the point, perpendicular to the Fenwick→point line, for 3.0 s. Enemy line skillshots stop at it as at a pillar face (§6.8). Enemy targeted missiles and ranged autos whose path crosses it are absorbed (no damage, no CC; cost still spent). Does not block units, dashes, cones, point/circle lands, self shapes, melee autos or allied shots. | — |
| Ves R drift | P l.392, l.398. A 1.0 tile/s Motor velocity toward the centre (not a displacement, so it doesn't cancel casts) plus a 20% slow. Spellward stops the drift and the Q knockback (magic). It is not a displacement, so Garrow's Ballast does not cancel it. | — |
| Fenwick Lit | P l.244. An enemy that damages an ally within 3.0 of Fenwick is Lit for 3.0 s; Fenwick's skills deal +20% to Lit enemies (step 3). It is not applied by Fenwick's own damage. "An ally" reads as allies other than Fenwick. | Whether damage to Fenwick himself also Lights the attacker is unclear (NEEDS ANH, item 5) |
| % max HP shields | Garrow W `120 (skill-scaled) + 4% max HP` 2.5 s (l.160). Corvan W `50 + 6%` 2.5 s (l.218). Teodric W `45 + 10%` 3.0 s (l.188). Ostra W `110 + 30% POW + 4% of **Ostra's** max HP` 3.0 s on both units (l.420). Only the flat/POW part is "skill-scaled"; the %HP term is not. | When max HP is read is not stated; read it at cast/land like any other snapshot. |
| Fenwick W snap | P l.248. 6 ticks after landing (tick 8): enemies within r1.8 of the shielded ally take damage, a 1.2 knockback away from the ally and a 25% slow for 1.0 s. The text does not tie the snap to the shield surviving (l.252: "a shield, then 0.6 s later the diver is knocked 1.2 tiles off her"). | If the ally dies before tick 8 (NEEDS ANH, item 3) |
| Yarrow R | P l.364. Lasts **3.0 s (30 ticks)**. "**If Yarrow has a shield or Spellward when she casts it, it lasts 4.0 s.**" +40% AS (adds, R8-8). Each auto adds `20 + 15% ATK` to the target and every enemy within 1.2 of it. Not a channel. Cast 0.1 s (1 tick). The AI row (l.505) waits for an incoming shield or ward. | Check moment, cast start vs release tick (NEEDS ANH, item 4) |
| Tarq Q refund | P l.332. "If it hits a champion, W's cooldown drops by 4 s." Champion hits only; it reduces W's remaining cooldown, floored at 0. Nothing banks if W is ready (the text gives no bank). | — |

## Q14. Tavi card: **ship as drawn** (Anh's decision)
The brimless hat cone inflates the head measure (60.8%), and the eyes are in range (39.8%). This is not a defect.

## Q15. Garrow index: **121.5**
That is the v1.3 figure (§5.5 table l.601, and l.156). The "121" at l.119 and l.154 is the rounded or older figure. Reports use 121.5. It is not a kit number.

## Q16. Ids stay `ostra` / `garrow`
- Ostra's direction name is **Sea-Door Keeper** (README); the handoff title is fixed.
- Garrow is direction **B, Hawser Hauler**. The 2a README "Dock Ram" line was the pre-pick recommendation.

## Q17. Seawall DR missing from the json: **incomplete metadata**
It is not a kit cut. Added `ally_dr_from_outside: 0.20`, `live_ticks [4,33]`, `end_ms 3400` and `blocks_projectiles: false`.

## Q18. Corvan R release: **400 ms (tick 4)**
The brief §1 ceil rule gives ceil(0.35 × 10) = 4, and the proposal itself writes "(4 ticks)". Gameplay release and art agree.

## Q19. Fenwick: **`"utility"`, like Saelo**
W2-9 "mage (utility)" is the same flex tag the proposal's census used (P l.256, "classed as a utility mage… counts some lineups as Poke"). Tavi is `"mage"` (hybrid).

## Q20. Ranged auto projectiles: **a new tiny bolt per ranged champion** (built)
- This follows the wave-1 pattern (`autoProjectileKey`; Maelis shard and Sedge wick are tiny single left/right images, not hitscan).
- No in-kit strip reads as a basic attack: Tarq's hook and Yarrow's skill strips would mis-signal skills.
- Five sprites were made: Tarq, Yarrow, and also Tavi, Ves and Fenwick, so no wave-2 ranged auto falls back to a generic sprite.

| Folder | Look | 1x size | Gold ΔE min (4 views) |
|---|---|---|---|
| `tarq-A-final/vfx/tarq-auto/` | crossbow quarrel: madder fletch, wood, steel head | 11×4 | 31.5 |
| `batch-2b/yarrow-B-final/vfx/yarrow-auto/` | arrow: pale fletch, shaft, grey head | 13×6 | 26.1 |
| `batch-2c/tavi-C-final/vfx/tavi-auto/` | salt clump + trail | 9×6 | 29.3 |
| `batch-2c/ves-B-final/vfx/ves-auto/` | sky chevron, chime tip | 7×8 | 35.1 |
| `batch-2c/fenwick-A-final/vfx/fenwick-auto/` | reed dart, bulrush head | 11×4 | 37.9 |

- **Art:** 2 px body with a 1 px #0E1018 contour. Colours come from each champion's own palette only: no team colour, no cream, no gold.
- **Files:** each folder has blue and red files that are identical (team-neutral), 1x and 2x (exact nearest-neighbour), a contact sheet, and a timing json.
- **Playback:** one frame, facing right = travel direction; flip it for leftward travel, with no rotation (wave-1 precedent). It flies at sim `MISSILE_SPEED` 18 tiles/s.
- **Landing:** the existing generic hit spark plays on landing.
- **Fenwick curtain:** it absorbs these autos like any enemy ranged auto (play `fenwick-reed-burst`).

---

## NEEDS ANH (design decisions the proposal text does not make)
1. **Ostra in her own Seawall.**
   - Breakwater says "Ostra and allies" (l.416); Seawall says "allies inside" (l.422).
   - Does Ostra get the 20% while she stands inside?
2. **Tie-breaks for displacement direction.**
   - Garrow R knock-aside for a unit exactly on the path centreline.
   - Ostra R push-out for a unit exactly at the ring centre.
   - Engineer needs a deterministic rule. The art doesn't care which.
3. **Fenwick W snap if the shielded ally dies (or the shield breaks) before tick 8.**
   - The text makes the snap unconditional and centred on the ally.
   - Does it still fire at the ally's last position, or is it cancelled?
4. **Yarrow R 4.0 s check moment.**
   - "When she casts it" could mean cast start or the release tick, which is 1 tick later.
   - It matters only for a shield or ward landing in that one tick.
5. **Fenwick Lit:** does damage to Fenwick himself Light the attacker? The text says "an ally within 3.0 tiles of Fenwick".
- Plus **Q10** and **Q11**, which are Anh's by design.

## Change log (only inside the wave-2 final folders; backup in `/workspace/scratch-rulings/backup-finals.tgz`)

**Re-rendered (strip and timing fixes for Q8 and Q9).** Each was rebuilt as a full set: strips ground/air × blue/red × 1x/2x, timing json, contact sheet, previews and in-play PNG/GIF.
- `batch-2c/tavi-C-final/vfx/tavi-salt-ring/*`: 1800 ms frame is now the end-pulse; `hit_ms [800,1300,1800]`. 11 files.
- `batch-2c/fenwick-A-final/vfx/fenwick-reed-curtain/*`: 30 run frames, `end_ms 3400`. 15 files.

**JSON metadata or notes only:**
- `batch-2c/tavi-C-final/vfx/tavi-tide-circle/…-timing.json`: `live_ticks`, `end_ms`
- `batch-2c/tavi-C-final/vfx/tavi-field-crumble/…-timing.json`: `vfx_warn_from_tiles`
- `batch-2c/ves-B-final/vfx/ves-eye-of-the-gale/…-timing.json`: `end_tick` → `live_ticks [5,44]`, `end_ms 4500`
- `batch-2c/fenwick-A-final/vfx/fenwick-reed-ring/…-timing.json`: `hit_ms [800]`, land frame unflagged, `live_ticks [2,31]`, `end_ms 3200`
- `batch-2b/quill-C-final/vfx/quill-thousand-folds/…-timing.json`: `phased_ticks [2,13]`, `phased_end_ms 1400`
- `batch-2b/quill-C-final/vfx/quill-phased/…-timing.json`: note
- `ostra-A-final/vfx/ostra-breakwater/…-timing.json`: v1.3 note and mechanics
- `ostra-A-final/vfx/ostra-breakwater-splash/…-timing.json`: note
- `ostra-A-final/vfx/ostra-seawall/…-timing.json`: note, `ally_dr_from_outside`, `live_ticks`, `end_ms`, `blocks_projectiles`
- `ostra-A-final/vfx/ostra-seawall-block/…-timing.json`: note
- `ostra-A-final/vfx/ostra-shoal-shove/…-timing.json`: note, `shape circle-targeted`
- `ostra-A-final/vfx/ostra-stand-guard/…-timing.json`: `cast_range_tiles`, `stop_short_tiles`, `stop_side`

**Atlas `skills.*.shape` text:**
- `batch-2b/teodric-A-final/atlas.json` (p)
- `batch-2b/quill-C-final/atlas.json` (r)
- `batch-2c/tavi-C-final/atlas.json` (w, r)
- `batch-2c/ves-B-final/atlas.json` (r)

**Handoff text:**
- `ostra-A-final/handoff.md` (title, P, Q, W, R)
- `garrow-B-final/handoff.md` (faction, Ballast)
- `tarq-A-final/handoff.md` (faction)
- `batch-2b/teodric-A-final/handoff.md` (Rust)
- `batch-2b/quill-C-final/handoff.md` (phased)
- `batch-2c/tavi-C-final/handoff.md` (W, hit list)
- `batch-2c/ves-B-final/handoff.md` (R, 4500)
- `batch-2c/fenwick-A-final/handoff.md` (hit list, 3200/3400)

**New (Q20), 6 files each:** `tarq-auto`, `yarrow-auto`, `tavi-auto`, `ves-auto`, `fenwick-auto`.

**Totals:** 50 files changed and 30 new.

**Not touched:**
- The generators (`finalgen2a/2b/2c`). Re-running them would undo these fixes; port them before any regeneration.
- The `checks-final` folders. Their metrics predate these edits.
- The eng package. Engineer's copy is now stale; re-pull from the final folders.

**Checks run on the changed and new strips:**
- 2x is an exact nearest-neighbour upscale.
- Frame rects match the strip widths.
- Contour present on the new sprites.
- No new colours: the only sub-24 gold value is the existing red-team light tint #FF96B0 (19.4) in the Fenwick curtain. That tint was there before this edit and is shared team trim.
