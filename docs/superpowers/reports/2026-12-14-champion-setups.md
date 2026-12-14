# Champion setups (exp/champion-setups)

Branch `exp/champion-setups`, forked from `preview/w1w2-cards` at ab63c4e. Design principle: a champion's skills should open things up for other champions' skills (moving allies, grouping or holding enemies, making terrain). It is a principle, not a feature: nothing is labelled "combo" in Manager or Watch, and the AI uses generic rules only.

## What changed

| Skill | Before | After |
|---|---|---|
| Brannoch W | Cairn Shoulder: dash to target, damage + knockup | **Cairn Toss**: with an allied champion within 2.5 tiles, throws it to the target's spot (reach 6). 0.5 s flight; the ally cannot act, cannot be displaced, and is untargetable while airborne. On landing, enemies within 1.5 take the W damage and the W knockup (patched 0.75 s). No ally in reach: the old dash, reach 3.5. |
| Ves W | Tailwind: heal, MS, dispel | Also gives the ally **Updraft** for 4 s: its next dash/leap (streak, self_dash, dash_to_point) goes 2x as far (range and `dash_tiles`), and the landing knocks up enemies within 1.5 tiles for 0.5 s. CC source is Ves. Consumed on use. |
| Ostra R | Seawall: push enemies out to r 3.2 | Pulls enemies inside the ring in to within 1.0 of the centre. Slow, outside-circle DR and 3 s field unchanged. |
| Wall pin | none | Any displacement (knockback, knock-aside, push, pull) that carries an enemy into a Reed Curtain owned by the opposing team stops it at the wall and stuns it 1.0 s, source = displacer. Own-team walls never pin. |

Implementation notes
- Data: `throw_ally`, `leap_boost`, `pull_in_r` on `AbilityDef` (`data/champions/kits.ts`). `push_out_r` stays in the type, unused.
- `abilityFor` (single choke point) doubles `range` / `dash_tiles` for leap skills while the unit has `leap_boost`; the flag is cleared on use or at the start of the tick it expires.
- Throw: `pickThrowAlly` / `castReach` in `sim/wave2.ts` are shared by cast legality, resolve and the AI, so all three agree on who flies. Flight reuses `phased_until` (cannot cast, auto, move or be displaced); position is lerped each tick, so Watch's existing `pos` replay shows the ally moving with no Watch change.
- Wall pin: `withWallPin` wraps the displacement at each source (knockback/pull, knock-aside, Seawall, Reed Ring snap). It samples the path, stops at the wall face, queues the stun, emits `wall_pin`. A unit that starts inside the wall band is not pinned.
- New events: `throw_start`, `throw_land`, `updraft_grant`, `updraft_land`, `seawall_pull`, `wall_pin`.

## AI rules added (all generic)
- Cast reach for a skill with `throw_ally` is the throw reach while an ally can be thrown. Ally pick: R ready first, else highest atk+pow; allies in their own sanctuary or under 35 % HP are not thrown; CC'd or already-airborne allies are skipped.
- Ves W (engage tier): prefer an ally whose intent is Engage and that has a dash/leap skill off cooldown; else the previous choice.
- Land-delay skills (`land_delay_s`): fire only at a target that is disabled for at least the delay, held in place (stationary or slowed 30 %+), or at a point where 2+ enemies are bunched (`landWindowOk`). Isra R and Tolle R already required a bunched, held set; this extends the same rule to Isra Q's single-target P4 path. Isra Q P2 already required a disabled target.
- Ostra R and wall pin needed no AI change.

## Manager text
`apps/manager/js/ui/champions.js`: throw description with fallback, Updraft sentence on Tailwind, pull-in sentence on Seawall, a wall-stun sentence on Reed Curtain; control radar counts throw/pull-in. No "combo" wording. Not rendered in a browser (the view needs the DOM); only the string templates were changed.

## Tests
- New `tests/champion-setups.test.ts` (13 tests): throw moves the ally, no action in flight, damage + patched knockup on two enemies; no-ally fallback dash and 3.5 reach; reach 6 vs 3.5; ally pick (R ready, damage, sanctuary, <35 % HP); Updraft out-of-range control, doubled dash + knockup credited to Ves, consumed once, expiry at 4 s (usable at 4.0 s, gone at 4.5 s); Seawall pull to <= 1.0 with slow kept and outside units untouched; wall pin (stops at face, 1.0 s stun, source = displacer; own-team wall does not pin; Seawall pull as a second displacement source); same seed twice gives the same digest with all four champions in a match.
- Existing tests changed because of the redesign: oracle skill name (`Cairn Shoulder` to `Cairn Toss`); seed-7 digest in `gamble-v2-ability-mods` re-recorded; `s6-r7-6b-m2-33` (c) moves the scripted victim out of the 2.5-tile ally reach so W stays the dash it pins; `exp-milestones` execute-card test seed 11 to 12 (seed 11 hit a same-tick support kill at t=87.3 after the AI shift; not a new bug).
- `npm test`: 1799 passed, 11 skipped (baseline 1786 / 11; +13 new). `gamble-cards`, `card-stats`, `coach` manager tests ok; `npm run test:watch-app` 50 passed.

## Measurement
Harness: the sandbox sweep (`apps/lab/sandbox-sweep.ts` settings: three points, round-3 teamfight AI, `SANDBOX_KIT_PATCH`, jittered attributes, tactic presets), seeds 0-3999 each played with sides swapped = 8000 games per condition, same seeds before and after. Before = `git archive ab63c4e`. The stock quick-draft pool omits Ves, Ostra and Fenwick, so the driver drafts from all 31 champions (seeded shuffle, default slots). Each champion appears in about 2650 games, so the 95 % interval is about +/-1.9 points per cell (paired on seeds, so the deltas are tighter). Scripts and rows: `/tmp/claude-1000/s/824831860740/scratchpad/setups/` (`drive.mts`, `agg.py`, `out/`). No numbers were retuned.

| Champion | Before | After | Delta |
|---|---|---|---|
| Brannoch | 53.7 | 53.3 | -0.4 |
| Ves | 41.8 | 42.8 | +1.0 |
| Ostra | 65.0 | 66.5 | +1.5 |
| Fenwick | 44.4 | 44.6 | +0.2 |
| Isra | 74.9 | 75.4 | +0.5 |
| Helvar | 55.5 | 56.2 | +0.7 |

Largest movers among all 31: Ostra +1.5, Mirren -1.9 (59.4 to 57.5), Saelo -1.5. Everything is inside noise.

Mechanic frequency (8000 games, after)

| Mechanic | Count | Per game |
|---|---|---|
| Cairn Toss throws | 9215 (9197 landed; 8837 hit 1+ enemy; 2443 hit 2+) | 1.15 (about 3.4 per Brannoch game) |
| Updraft grants | 39278 | 4.9 |
| Updraft landings (a boosted dash was spent) | 4034, of which 3395 knocked up 1+ enemy | 0.50 / 0.42 |
| Seawall casts that pulled 2+ enemies | 2404 of 4492 casts | 0.30 (0.9 per Ostra game) |
| Wall pins | 154 of 7540 Reed Curtain casts | 0.019 |

## Did not work / caveats
- Updraft is rarely cashed in: about 10 % of grants end in a boosted dash. The AI casts dash skills mostly as escapes or engages on its own schedule and Tailwind is on a 6.5 s cooldown, so the 4 s window usually lapses. Not retuned.
- Wall pins are rare (0.02 per game). Fenwick's R is on a 60 s cooldown and few displacers are positioned to shove an enemy into the wall; the AI does not aim displacement at the wall.
- Throw flight uses `phased_until`, so the thrown ally is untargetable for those 0.5 s (the brief preferred "targetable unless trivial otherwise"). A separate airborne flag would restore targetability at the cost of four extra checks.
- Not covered by the pin: Corvan/Tavi leash pulls (constraint ticks, not displacements by a cast), Ivo swap, teleports.
- Ostra's R AI is unchanged (2+ allies and 1+ enemy in 3.0). A pull-in rewards 2+ enemies; a stricter trigger is a possible follow-up.
- Not checked in a browser: Watch has no new visuals (events are ignored by the replay; the ally's motion comes from `pos` events), and the Manager text was not rendered.

## Wall revision
- Reed Curtain: length 4.0 to 6.0 tiles, duration 3.0 to 5.0 s (`wall_segment` and `field_duration_s`). Watch's drawn segment (`replay.ts`) follows; Manager text reads the kit values.
- AI (generic, `wallPinProposal` in `sim/ai/cast_policy.ts`, runs before the tier loop): with an allied wall active, a ready skill with `knockback` (away from the caster) or `pull` (toward it) is cast at the nearest perceived enemy whose displacement path ends in the wall band (not already inside it). Line/streak skills must actually hit that enemy, pulls and streaks must hit it first. Otherwise behaviour is unchanged. Respects the existing cast legality, the champion's policy row and the R ult-timing gate. Not covered: `knock_aside` (direction depends on the dash path) and push-out (unused).
- Tests: `tests/champion-setups.test.ts` gains two AI tests (Ves Gust pins with an allied wall; no wall, no pin). The seed-7 digest in `gamble-v2-ability-mods` was re-recorded. `npm test` 1800 passed / 11 skipped; `test:watch-app` 50 passed.

Measurement (same driver and seeds 0-3999 x 2 sides, 8000 games; vs the run before this change; +/- is the 95 % interval)

| | Before | After |
|---|---|---|
| Reed Curtain casts | 7540 | 7518 |
| Wall pins | 154 | 335 |
| Pins per 100 casts | 2.04 | 4.46 |
| Pins per game | 0.019 | 0.042 |
| Fenwick win % | 44.6 +/-1.9 | 44.6 +/-1.9 |
| Helvar / Ves / Ostra / Rhedan win % | 56.2 / 42.8 / 66.5 / 48.3 | 56.0 / 42.6 / 66.0 / 47.4 |
| Knockback four pooled | 53.5 +/-1.0 | 53.1 +/-1.0 |

Pins roughly double but stay rare (the wall is on a 60 s cooldown and rarely stands near a displacer's reach). No win-rate change beyond noise. No numbers retuned.
