# Champion setups, batch 2 (exp/champion-setups)

Same principle as batch 1: skills open things up for other champions' skills. Nothing is labelled "combo"; AI support is generic (data-driven) rules, never champion pairs; every champion works alone. Starting numbers were kept; nothing retuned.

## Changes
| Skill | Now |
|---|---|
| Torun R Lock-Tide | Allies in the wave's path are carried to its end (0.5 s flight, lateral offset kept, no damage to them; same flight as Cairn Toss, so untargetable and unable to act meanwhile). Enemies stunned as before. Data: `carry_allies`. Events `carry_start` / `carry_end`. |
| Ivo R Turncoat | May target an ally (same range 6): swap positions, ally gets 20% DR for 3 s (`ally_dr`), no root, no damage. Not on itself, an airborne ally, or an ally in its own sanctuary. Enemy use unchanged. |
| Calder W Smoke Drink | Self-heal kept; also a smoke cloud (r 2.2, 4 s) at Calder (`smoke`, ground field kind `smoke`). Allies inside cannot be targeted by enemies outside it: cast legality (`canCast`), auto target pick, auto windup end, AI target pools. Area skills still hit. `smokeBlocks` in `wave2.ts` is the single predicate. Events `smoke_start`, `smoke_block` (windup refused), `smoke_retarget` (AI dropped a smoked target). |
| Huntress | Passive **Trophies**: +4% ATK per champion **kill** (last hit; assists do not count, per the coordinator's decision), max 10, kept through death (`trophies`, ATK updated by ratio so card/level multipliers stay intact). Q mark: autos on a marked target deal +15% (mark not consumed). R: damage x min(2.0, current AS / L1 base AS 0.84). Base stats and L1 damage unchanged. |
| Maelis | Passive **Prism Charge**: each auto that fires takes 0.5 s off Q's remaining cooldown. Q and R coefficients moved POW to ATK (Q 1.35 POW to 2.25 ATK, R 1.7 POW to 2.83 ATK, also in `SANDBOX_KIT_PATCH`); L1 damage within 0.5% of before (ATK 48 vs POW 80). Damage school stays magic. Duskburst kill refunds 70% of its cooldown (`kill_refund`; needs the kill's last hit to be Duskburst). W unchanged. |

Manager text (`apps/manager/js/ui/champions.js`): carry, ally swap, smoke and heal, mark autos, AS scaling, kill refund, Trophies and Prism Charge passives. Watch: smoke cloud circle (`smoke_start` to `smokeClouds`, drawn in `render-arena.ts`); no other Watch change (positions come from `pos` events; Reed wall length hardcode was fixed in batch 1).

## AI rules (generic, in `sim/ai/cast_policy.ts`)
- **Carry aim** (`reaimCarry`): any `carry_allies` line skill that was going to fire is re-aimed at the enemy that gives a wave carrying the most allies, provided it still hits the original target and at least as many enemies. It never changes whether the skill fires.
- **Rescue** (`supportProposal`, any `swap` skill): an ally under 35% HP, focused by a perceived enemy, nearer the enemy than the caster, in reach, not airborne or in a sanctuary, is swapped back. Caster must be at 50% HP or more (my addition, so a dying Ivo is not thrown forward). Otherwise the enemy use runs as before.
- **Smoke** (`supportProposal`, any `smoke` skill): cast when an ally inside the radius is focused by an enemy that is outside the cloud and within its range + 2 tiles, or when the team engages with 2+ allies in the radius and an enemy within 10. The old low-HP heal rule stays.
- **Targeting**: enemy AI target pools (`brain.ts`) and the cast-policy perceived set exclude units its side cannot target. Limitation: area skills are not aimed at smoked units either (conservative).

## Tests
- New `tests/champion-setups-2.test.ts`, 23 tests: wave carries an ally (path vs off-path, no damage, can't act, enemy still stunned); works alone; AI re-aim; ally swap + DR value (x0.8 damage) and window, no root, range; enemy Turncoat unchanged; AI rescue (and no rescue for healthy / already-behind ally); smoke heal + cloud, blocked from outside / allowed inside / area skills hit / autos / 4 s expiry / AI retarget / AI cast; Trophies stack to 10 and persist through death, kills only; mark autos +15% with no consume; R scales with AS and caps at 2.0 (unit + through the loop); Prism Charge cut per auto; Maelis L1 within 5% (plain and patched); Duskburst refund and no refund; determinism with all five.
- Existing tests changed because of this batch: oracle `_oracle.ts` (Maelis Q/R on ATK, Huntress R AS factor) and the tests that pin those numbers (`02-ability-numbers`, `03-marks-finishers`, `06-heals-shields`, `07-petrify-passives`, `kiln-cured` (also Huntress autos on her own mark), `m1-*`, `s1-behaviour-coverage`, `maelisRPacket` fixture takes ATK); `05-status-engine` Brannoch moved out of Torun's wave (it would now be carried); `exp-objectives` seed 20261121 to 20261120 (pulse mode no longer captured); `gamble-v2-spell-thief` more seeds for kerrig / ivo and a swap counts as an Ivo effect; seed-7 digest in `gamble-v2-ability-mods` re-recorded.
- `npm test`: 1824 passed, 11 skipped (baseline 1801 / 11; +23). `npm run test:watch-app` 50 passed. `gamble-cards`, `card-stats`, `coach` Manager tests ok.

## Measurement
Driver: batch 1's all-champion draft on the sandbox sweep, seeds 0-3999 x 2 sides = 8000 games per condition, same seeds before (a23194f) and after. Each champion in about 2650-2700 games, 95% interval +/-1.9 points per cell (paired +/-1.9). After = kills-only Trophies. Scripts and rows: `/tmp/claude-1000/s/824831860740/scratchpad/setups/batch2/`.

| Champion | Before | After | Delta |
|---|---|---|---|
| Torun | 56.0 | 54.2 | -1.8 |
| Ivo | 45.8 | 45.5 | -0.3 |
| Calder | 52.6 | 58.3 | +5.7 |
| Huntress | 59.8 | 68.7 | +8.9 |
| Maelis | 55.3 | 65.4 | +10.1 |

Largest movers of all 31: Maelis +10.1, Huntress +8.9, Yarrow -6.1, Calder +5.7, Pell -4.7, Isra -4.5. The marksmen losses are the other marksmen facing stronger carries. With assists counted Huntress was 75.4 (+15.5) and averaged 9.82 stacks; kills only she averages **7.97** stacks at match end (2686 games).

Mechanic frequency (after, 8000 games)
| Mechanic | Count | Per game |
|---|---|---|
| Lock-Tide casts / allies carried | 7240 / 5204 | 0.90 / 0.65 (0.72 allies per cast, 2.7 casts per Torun game) |
| Ally swaps (Turncoat) | 3847 | 0.48 (1.44 per Ivo game); enemy swaps fell 1701 to 588 |
| Ally swaps where the ally lived 5 s | 2097 | 55% |
| Smoke casts | 25545 | 3.2 (9.5 per Calder game; Smoke Drink casts were 4.8 before) |
| Smoke retargets / refused windups | 39019 / 6016 | 4.9 / 0.75 |
| Prism Charge cuts | 280137 | 104 per Maelis game; Maelis Q casts per game 18.7 to 25.2 |
| Duskburst casts / refunds | 15321 / 4113 | 5.7 casts per Maelis game (4.6 before); 27% of casts refund |
| Horizon Volley casts per Huntress game | | 2.27 (was 2.33) |

Hyper-carry check: the six marksmen take the adc slot on the carry side; 2500 seeds each, paired against the same game with no card; before = a23194f. Gain = carry-side win-rate gain from the card, percentage points, 95% interval. Card fire rates were similar before and after.

| Marksman | Glass Cannon before | after | Duelist's Wager before | after |
|---|---|---|---|---|
| Huntress | +17.6 +/-2.0 | +13.4 +/-1.9 | +9.2 +/-1.7 | +6.6 +/-1.5 |
| Maelis | +24.5 +/-2.1 | +19.8 +/-1.9 | +9.2 +/-1.6 | +10.0 +/-1.6 |
| Isra | +15.8 +/-1.7 | +19.4 +/-1.8 | +12.9 +/-1.5 | +12.7 +/-1.6 |
| Pell | +17.0 +/-2.1 | +16.4 +/-2.1 | +5.8 +/-1.7 | +5.5 +/-1.7 |
| Tarq | +6.8 +/-2.0 | +4.4 +/-1.8 | -0.7 +/-1.5 | -1.4 +/-1.4 |
| Yarrow | +18.2 +/-2.2 | +18.3 +/-2.1 | +6.3 +/-1.7 | +6.7 +/-1.6 |
| Huntress + Maelis pooled | +21.0 +/-1.5 | +16.6 +/-1.4 | +9.2 +/-1.1 | +8.3 +/-1.1 |
| Four others pooled | +14.4 +/-1.0 | +14.6 +/-1.0 | +6.1 +/-0.8 | +5.9 +/-0.8 |

Base (no card) carry win rates before to after: Huntress 61.3 to 70.1, Maelis 55.7 to 64.8.

Reading: the redesign did not make the snowball cards stronger on the new carries. Their card gain went down (pooled Glass Cannon 21.0 to 16.6), the others did not move. The carries are simply stronger without a card, so the card has less room.

## Did not work / caveats
- Huntress (+8.9) and Maelis (+10.1) are well above "same early strength": the extra comes from mid-game ATK growth, not from L1. The brief said not to retune; the gap is the number to judge by feel. Maelis gets more from the ATK conversion (ATK grows 28/6 per level, POW only 4/6), so at L7 Q is +21% and R +15%.
- Calder's smoke is cast about twice as often as his W was (9.5 per game): the focus / engage triggers are loose. Win rate +5.7.
- Ivo's rescue now dominates his R (enemy swaps -65%); the 5 s survival rate of rescued allies is 55%. Rescue requires the ally to be focused, so many rescued allies are already doomed.
- Lock-Tide carries 0.72 allies per cast: the AI re-aims only among targets it was already firing at, so waves rarely find an ally in line. The carried ally is untargetable for 0.5 s (same flight as Cairn Toss).
- AI does not aim area skills at smoked units (conservative). `smoke_retarget` counts target changes, not time lost.
- `ability_dmg` (Overload card stat) scales base and POW only by an existing pinned test, so it no longer scales Maelis's skills at all. No current card uses it. I briefly made it scale ATK too and reverted it because a test pins the old behaviour.
- A Spell Thief holder with Ivo's R now mostly rescues, which produces swaps and DR but no hit or status; the smoke test counts swaps as an effect.
- Watch: the smoke circle and the new skill text were not checked in a browser.
