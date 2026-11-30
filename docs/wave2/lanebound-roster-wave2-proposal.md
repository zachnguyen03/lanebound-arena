# Lanebound — Roster Wave 2 (20 → 30, six per role) — APPROVED 30 Nov 2026 (Anh)

Status: **APPROVED (30 Nov 2026, Anh), v1.3.** All ten champions are approved with the game-design recommendations; Anh's rulings are applied below and listed in §10. The build spec (`lanebound-arena-build-spec-v1.md`, sha256 d6b16938…, last changed 27 Nov 06:45 KST) was **not** edited by this document: the ten §7 kit blocks and §9.4.1.5 rows still get merged as a versioned change (R9) when batch 2a starts, after the Wave-1 lab reruns (§7 gate 0). Nothing was sent to any other agent.

**Changelog.**

- v1.3, 30 Nov, Anh: ult CC doubled vs v1.1. Raw durations, before DR: Garrow R slow 1.5 → 3.0 s; Teodric R disarm 1.2 → 2.4 s (70° cone kept); Corvan R chain 1.6 → 3.2 s, single-target root 0.8 → 1.6 s; Tavi R cage 1.2 → 2.4 s (5.0 tether kept); Ves R field 2.0 → 4.0 s with 8 pulses of `7 + 3.5% POW` (total = v1.1), drift and slow unchanged; Ostra R slow 1.5 → 3.0 s. v1.2 cooldowns kept (Corvan 60 s, Tavi 70 s). The §5.5 v1.2 trims are **not** applied. Indices, F2 / F3, archetypes and post-DR chain lengths recomputed (§5.1, §5.3, §5.5, §5.6); five kits sit over their class range and §5.5 lists the smallest non-duration compensation for each, for Anh to decide. v1.2 copies: `lab/roster-wave2/v1.2/`.
- 30 Nov 2026 (v1.2, Anh, superseded by v1.3): longer ult CC. Raw durations, before DR: Garrow R slow 1.5 → 2.0 s; Teodric R disarm 1.2 → 1.6 s (70° cone kept); Corvan R chain 1.6 → 2.2 s, no-second-target root 0.8 → 1.1 s, CD 55 → 60 s; Tavi R cage 1.2 → 1.8 s (5.0 tether kept), CD 65 → 70 s; Ves R field 2.0 → 3.0 s with 6 pulses (was 4) of `10 + 5% POW` (was `14 + 7% POW`), drift and slow unchanged; Ostra R slow 1.5 → 2.0 s (dome unchanged). Fenwick, Quill, Tarq and Yarrow Rs have no CC and are unchanged. Budget indices, F2 / F3 and archetype estimates recomputed (§3, §5); three kits now sit over their class range (Ves, Tavi, Corvan) with suggested trims in §5.5, for Anh to decide.
- 30 Nov 2026 (v1.1, APPROVED, Anh): all ten approved. Garrow's Ballast now works **only while Breach is moving** (he is displaced normally otherwise; index rechecked, still 109); Fenwick keeps the shot-blocking Reed Curtain and is built last (2c); Tarq and the four reused v4.1 designs (Teodric, Corvan, Quill, Ves) approved; taunt or silence + disarm stays a **watch item only** (M2-26c-W extended, no AI rule, so Teodric's R row loses its "don't target taunted" clause); build order 2a / 2b / 2c stands, gated on the Wave-1 lab reruns. §6 exploits 1–2, §3.1, §4, §5, §9 W2-1 and §10 updated.
- 30 Nov 2026 (v1.0): proposal for Anh's review.
Author: game design (design only, no code, no art).

Scope (Anh, t96u, plus the "Proposal first" answer): 10 more champions, 2 per Position, 30 total, 6 per role. Long-term goal: 60 champions and about 60 cards. Design goal: competitive, eye-catching teamfights with combos, clutches and highlights.

Models: `lab/roster-wave2/budget.py` → `budget-output.txt` (stat lines, §7 "5 s dummy", budget index vs the 20 spec kits), `meta.py` → `meta-output.txt` (F2 hard-CC density proxy, mirror maths, archetype-shape census), `spec_tables.py` (the stat tables below), `existing.py` (parses the 20 L7 rows from the spec). They extend `lab/roster-wave1/budget.py`. **Every number labelled "model" or "estimate" is a closed-form estimate, not a simulation.**

---

## 0. Ground rules kept

- Passive + Q / W / R. **No E skill.** No skill ranks, no mana. Numbers are L7 bases (§6.3); stat lines use the exact §6.2 class growth.
- **Marksmen stay CC-free** (v4.1 decision 1, Anh). Tarq and Yarrow have no CC at all.
- Lock / Bind / Handicap taxonomy (§6.5), per-category DR and the 7.5 s Lock budget (§6.6), the AI chain cap (§9.4.1.4 rule 4, R7-4) and **R8-3 as Anh left it** (taunts are not Locks for the cap).
- **Wave 2 adds zero Locks.** Its hard CC is two Binds on Rs (Corvan, Tavi) and one peel taunt (Ostra). Everything else is slows, disarm, blind, displacement, shields and zones. This is deliberate: F2 is over band.
- **Reuse first.** Four picks adapt our own unbuilt v4.1 designs (Teodric, Corvan, Quill, Ves; `lanebound-champions-v4.1.md`). Six are new (Garrow, Fenwick, Tavi, Tarq, Yarrow, Ostra). All names and content are original to Lanebound.
- Times are in seconds, with ticks at 10 Hz where it matters (0.25 s = 3 ticks by `ceil`, §9.4.1.1). Ranges and radii are in tiles.

---

## 1. Archetype audit (the 20 we have)

### 1.1 Roster by Position

Range band: **melee** ≤ 2.0, **mid** 4.0–5.6, **long** ≥ 5.8 (auto range; "long" also covers a skill that reaches 8 or more). Archetype lean = the comp shape (sandbox §6.5.1 classifier) the champion helps most, judged by kit, not just class.

| Pos | Champion | Class / lean | Archetype lean | Hard CC (F2 list) | Other CC | Range band |
|---|---|---|---|---|---|---|
| Top | Rhedan | Fighter / Hybrid | Dive, Balanced | W root + pull, R knockup | — | melee |
| Top | Brannoch | Tank / Hybrid | Peel, Balanced | W knockup, R petrify-stun | Q slow | melee (Q 6.5) |
| Top | Vashti | Fighter / Damage | Balanced, Dive | — | R slow | melee |
| Top | Ivo | Fighter / Hybrid | Dive (anti-Poke pick) | R root (Bind) | W slow | melee (R 6.0) |
| Jungle | Sedge | Mage / Utility | Poke, Peel | W root, R sleep | — | mid (R 11) |
| Jungle | Torun | Tank / Utility | Peel | Q knockup + taunt, W taunt, R stun | — | melee |
| Jungle | Tolle | Tank / Utility | Peel | Q stun, W banish, R knockup | — | melee |
| Jungle | Mott | Assassin / Damage | Dive, Balanced | — | R silence | melee |
| Mid | Helvar | Mage / Damage | **Poke** | W root | R knockback | long (8–9) |
| Mid | Calder | Mage / Hybrid | Peel, Balanced | R fear | — | mid |
| Mid | Kerrig | Assassin / Damage | Dive, Balanced | Q leash | W slow | melee (Q 6.5) |
| Mid | Mirren | Mage / Utility | Poke, Peel | W hex, R hex | — | mid (R 8) |
| ADC | Huntress | Marksman | Poke, Peel | — | — | long (6.25, Q 8) |
| ADC | Maelis | Marksman (magic) | Poke | — | — | long (6.5) |
| ADC | Isra | Marksman | **Poke** | — | — | long (7.0, R 12) |
| ADC | Pell | Marksman | Peel, Balanced | — | — | mid (5.6) |
| Support | Ysol | Enchanter / Utility | Peel | R knockup | Q silence | mid |
| Support | Saelo | Mage / Utility | Poke, Peel | R time-stop | Q slow | long (R 8) |
| Support | Hobb | Tank / Utility | Balanced, Peel | W taunt, R stun | Q slow | melee |
| Support | Wenna | Enchanter / Utility | Dive, Peel | Q root (peel only) | R slow | mid |

Class mix (20): Fighter 3, Tank 4, Assassin 2, Mage 5, Marksman 4, Enchanter 2. Long-range threats: Helvar, Isra, Huntress, Maelis, plus the Sedge, Saelo and Mirren Rs.

### 1.2 What the lab says, and what the census adds

Lab baselines (auto-only, R7-11 role-random draft, N = 1200, **with casts off and before Wave 1**): Dive 39%, Peel 49%, **Poke 59%**, **Balanced 23%**. With casts off, range and stat lines decide fights, so the melee-heavy shapes lose on the way in.

New model check (`meta.py`, archetype-shape census): every role-locked lineup run through the §6.5.1 shapes.

| Shape | Share of lineups at 20 (1,024) | At 30 (7,776) |
|---|---:|---:|
| Dive | 33.9% | 35.0% |
| Peel | 19.3% | 17.7% |
| Poke | 18.9% | 18.1% |
| Balanced | 26.7% | 27.3% |
| Other | 1.2% | 1.9% |

**Finding:** after Wave 1, Balanced and Dive no longer lack *lineups* (Hobb and Mott fixed that). They lack *power*. They have to cross 5–7 tiles of open ground under long-range fire, with no way to blunt that fire and nothing to make the walk faster. So Wave 2 aims at the approach and at an anti-range layer, not at class counts. (One champion moves the census by ±5 pp at most; see §5.3.)

### 1.3 Gaps per role

| Role | Gaps (most important first) |
|---|---|
| **Top** | **A second tank with no Lock** (Brannoch is the only tank, and he has two Locks). **A vanguard that opens the way for divers** (Dive's approach problem). **An anti-marksman Top** (nothing punishes the four marksmen up close except burst). |
| **Jungle** | **A fighter jungler** (none exists, so a Balanced team with a Top tank has no fighter to draft). **A back-line protector that blunts range**, not divers: Peel already beats Dive by design, and Poke's range is what kills Balanced. Three of the four junglers are Lock-heavy (F2). |
| **Mid** | **A mid-range zone-control Mid** (Helvar is long-range Poke, Calder and Mirren are point burst and single-target control, and nothing holds ground at 4–5 tiles). **A second assassin** (Kerrig is the only Mid diver, always with the same leash opener). |
| **ADC** | **A carry that dives with the team** (all four stand back, so Dive's one marksman is a liability). **A front-to-back carry that pays off ally CC and shields** (a team-play hook). No long-range ADC: that would feed Poke. |
| **Support** | **Tempo: movement speed and a grouping tool that isn't a Lock** (Dive's soft support). **A second tank support with no Lock, who bodyguards** (Hobb is engage). Enchanters are still thin (2). |

### 1.4 The four gap ideas from the brief, checked

| Idea | Verdict | Where |
|---|---|---|
| Mid-range zone-control Mid | **Yes.** Tavi: 4.6 range, with salt fields that end if she walks away, so she has to stand in the fight to zone. | §3.5 |
| Back-line Jungle that protects its carry | **Yes, but protect it from range, not from divers.** A protector who punishes divers would push Peel further ahead of Dive (Dive is already at 39%). Fenwick blocks projectiles and shields; his peel is a knockback, not a Lock. | §3.4 |
| More setups for Hobb's taunt | **Yes, five hooks:** Ves R drifts enemies into the decoy, Tavi R cages them around it, Corvan R chains two taunted units, Quill R hits the bunch, and Yarrow deals +12% to taunted targets. None adds a Lock to Hobb's chain. | §3, §4 |
| More payoffs for Wenna's Spellward | **Yes, but small.** Yarrow's R lasts 4 s instead of 3 if she is warded or shielded. Tarq and Quill (physical divers) and Tavi (who has to stand in the fight) all want the ward. A bigger payoff would make Wenna mandatory. | §3.8 |

**What the wave must do:** speed up and protect the melee approach (Dive, Balanced). Give each role a second play pattern. Add **nothing** with long range. Keep hard CC per pick low. Give Hobb and Wenna more partners.

---

## 2. Concepts per slot (2–3 each) and the pick

| Slot | Concepts (one or two lines each) | Pick and why |
|---|---|---|
| **Top A** | **(a) Garrow, the Breach-Ram** (new): a vanguard tank. His R charges a 5-tile lane, knocks enemies aside and speeds up the allies behind him. Immune to displacement. **(b) Haldane, the Bellwether** (new): a stationary tank whose R taunts everyone within 2.5. **(c) Orsk, the Pit-Champion** (new): a duelist who rings himself and one enemy in a 3-tile Bind arena. | **Garrow.** A second Top tank with **zero hard CC**, and the only kit that fixes Dive's approach directly. (b) adds a mass taunt (F2 and R8-3 chain risk). (c) is a 1v1 highlight but does nothing for team comps. |
| **Top B** | **(a) Teodric, Rust-Oath** (v4.1): an anti-marksman fighter. Disarm on Q, a mass-disarm cone on R, and autos that shred attack speed. **(b) Sorne, the Harpooner** (new): a 2.6-range spear fighter who skewers from mid range. **(c) Orsk** (as above). | **Teodric.** He hits the four marksmen without a single Lock (disarm is a Handicap). (b) overlaps Rhedan's hook. |
| **Jungle A** | **(a) Corvan, Chainwright** (v4.1, reworked): a fighter skirmisher whose R chains two enemies together, with a damage mirror. **(b) Hesk, Saltwind Caller** (v4.1): a Handicap mage (blind, silence). **(c) Sable, the Reed-Stalker** (new): a second assassin jungler with stealth. | **Corvan.** The first fighter jungler, so a Balanced team can draft a Top tank plus a Jungle fighter. He punishes clumps (Hobb and Ves setups). (b) is another jungle mage (more Poke shapes). (c) needs a stealth system, which is expensive and unreadable in a game you mostly watch. |
| **Jungle B** | **(a) Fenwick, the Reed-Warden** (new): a back-line protector. His R raises a reed curtain that blocks enemy lines, missiles and ranged autos for 3 s, and his W shields an ally and snaps divers away. **(b) Mossmother** (new): a jungle healer-enchanter. **(c) A jungle bodyguard tank.** | **Fenwick.** The only concept that answers Poke's range for Balanced and Dive. (b) and (c) mostly help Peel, which is already fine at 49%. |
| **Mid A** | **(a) Tavi, the Salt-Circle** (new): a mid-range zone mage. Her salt fields last only while she stays within 5 tiles, and her R cages a clump inside a ring. **(b) Vessa, Squall-Glass** (v4.1): a long-range AoE storm mage. **(c) Ondo, the Pike-Warden** (new): a Mid fighter with a 2.4-range polearm. | **Tavi.** Exactly the brief's mid-range zone-control gap, and the tether means she can't poke from safety. (b) is Poke (8-range lines, a 3.6 mass field). (c) is good but fills a smaller gap than the zone mage. |
| **Mid B** | **(a) Quill, the Paper Knife** (v4.1): an AoE assassin with a blink, a blind cloud and a phased whirl R. **(b) Tamsin, Spark-Courier** (v4.1): a Mid marksman with a bouncing R. **(c) A drain battle-mage.** | **Quill.** A second Mid assassin with a different opener from Kerrig's (blink, not leash). She counters marksmen with blind, and her R pays off any bunching. (b) rewards grouped enemies and leans Poke. (c) overlaps Calder. |
| **ADC A** | **(a) Tarq, the Rope-Runner** (new): a dive marksman with a forward rope-dash and a leap R that lands in the fight. **(b) Odile, Feather-Debt** (v4.1): an executioner with an 11-tile R line. **(c) Tamsin** (re-slotted as a caster carry). | **Tarq.** He gives Dive a marksman who fights inside, not a liability to protect. (b) would be the longest line in the game (Poke). (c) leans AoE Poke. |
| **ADC B** | **(a) Yarrow, the Hedge-Archer** (new): a front-to-back carry. +12% damage to taunted or Bound targets, and an attack-speed R that lasts longer if she is shielded or warded. **(b) A lifesteal duelist marksman.** **(c) A trap-layer marksman** (traps would be CC, which breaks the CC-free rule). | **Yarrow.** She turns other people's CC and shields into her damage: the Hobb and Wenna payoff from the ADC slot. She is from Fallowfield, like Hobb and Wenna. (b) is solo and boring. (c) is ruled out. |
| **Support A** | **(a) Ves, the Gale-Shepherd** (v4.1): a tempo enchanter with a move-speed aura, a haste-heal-dispel, and a vortex R that drifts enemies together without a Lock. **(b) Oriel, Thread-Binder** (v4.1): a damage-redirect tether and an area cage. **(c) A war-drum support mage.** | **Ves.** Dive's missing soft support: speed to reach the backline, and a grouping tool for Hobb-style setups that isn't a Lock. (b) has a cage that overlaps Tavi's, and v4.1 flagged it as a dominant pair with assassins. (c) overlaps Ves. |
| **Support B** | **(a) Ostra, the Seawall** (new): a bodyguard tank. She dashes to an ally, shields both and peel-taunts divers; her R raises a dome that cuts damage from outside it. **(b) Brack, the Ferry-Hook** (new): a hook support. **(c) Lumen** (new): a shield-caster support mage. | **Ostra.** A second tank support with **zero Locks**, and her dome is how Balanced walks through Poke. (b) adds a Lock and a pull (F2) and copies Rhedan. (c) is another light enchanter (helps Peel). |

### 2.1 The ten picks

| Slot | Name | Class / lean | One-line hook | Budget index | Source |
|---|---|---|---|---:|---|
| Top A | **Garrow, the Breach-Ram** | Tank / Utility (vanguard) | Charges a lane through the enemy line and speeds up everyone who follows. | 121 | new |
| Top B | **Teodric, Rust-Oath** | Fighter / Hybrid (anti-carry) | Takes the marksman's bow away (disarm) without a single stun. | 109 | v4.1, reworked |
| Jungle A | **Corvan, Chainwright** | Fighter / Hybrid (skirmisher) | Chains two enemies together: what hits one hurts the other. | 113 | v4.1, reworked |
| Jungle B | **Fenwick, the Reed-Warden** | Mage / Utility (protector) | A reed curtain that eats the enemy's arrows and lines for 3 s. | 94 | new |
| Mid A | **Tavi, the Salt-Circle** | Mage / Hybrid (zone control) | Draws salt rings that hold ground, but only while she stands near them. | 122 | new |
| Mid B | **Quill, the Paper Knife** | Assassin / Damage (AoE diver) | Blinks in, blinds the shooters, then turns to untouchable paper for a 3-hit whirl. | 101 | v4.1, reworked |
| ADC A | **Tarq, the Rope-Runner** | Marksman / Damage (dive carry) | The marksman who leaps *into* the fight. | 94 | new |
| ADC B | **Yarrow, the Hedge-Archer** | Marksman / Damage (front-to-back) | Harvests whatever her team has taunted, rooted or shielded. | 92 | new |
| Support A | **Ves, the Gale-Shepherd** | Enchanter / Utility (tempo) | Wind at your back, and a gale that drifts the enemy into a pile. | 137 | v4.1, reworked |
| Support B | **Ostra, the Seawall** | Tank / Utility (bodyguard) | Plants herself in front of the carry and raises a seawall against Poke. | 110 | new |

Class mix after the wave (30): Fighter 5 (+2), Tank 6 (+2), Assassin 3 (+1), Mage 7 (+2), Marksman 6 (+2), Enchanter 3 (+1).

**Budget index (model, `budget.py`).** 100 = the centre of the class's v4.1 5 s budget band. It is a weighted sum of eHP, 5 s output (damage, plus healing for enchanters and mages) and CC seconds, each divided by the band centre. Weights (eHP / output / CC) by class: Marksman 0.4 / 0.6 / 0, Assassin 0.35 / 0.55 / 0.10, Fighter 0.4 / 0.4 / 0.2, Tank 0.5 / 0.2 / 0.3, Mage 0.3 / 0.5 / 0.2, Enchanter 0.35 / 0.3 / 0.35. Shields, conditionals and passives are left out, as in the §7 dummy. **Existing 20: 84–117, mean 100.** By class: Fighter 90–101, Tank 96–117, Assassin 95–100, Mage 95–113, Marksman 84–104, Enchanter 100–110. **After v1.3 (ult CC doubled vs v1.1) the ten sit at 92–137 (estimate).** Inside their class range: Ostra 110, Quill 101 (within rounding), Tarq 94, Yarrow 92.5, and Fenwick 94 (just under the mage floor, because the dummy can't see the curtain and shield). **Five are over: Ves 137 (+27 over the enchanter top of 110), Garrow 121.5 (+4.5 over 117), Tavi 122 (+9 over 113), Corvan 113 (+12 over 101) and Teodric 109 (+8 over 101).** §5.5 gives the smallest non-duration compensation for each. (v1.1: 92–109; v1.2: 92–120.)

---

## 3. Kits

The format follows spec §7. Stat tables are at L1 / L7 / L10 with the class-default growth. The `5 s dmg / Heal / CC` columns are the §7 closed-form dummy: 40/40 resists, every skill lands once, R included from L5, and conditionals, finishers, passives and shields left out. Every CC lists its school (for Spellward). Every passive is "off under Break" unless it is a drawback.

Class 5 s bands at L7 (v4.1): Fighter eHP 1850–2100, dmg 680–780, CC 1.5–2.8 · Assassin eHP 1300–1450, dmg 950–1100, CC 0–1.4 · Marksman eHP 1400–1550, dmg 700–870, CC 0–1.2 · Tank eHP 2600–2900, dmg 300–400, CC 2.5–4.5 · Enchanter eHP 1300–1450, dmg 180–300, CC 1.2–2.8 · Mage eHP 1350–1700, dmg 530–650, CC 0–3.5.

### 3.1 Garrow, the Breach-Ram — Top / Tank / Utility (vanguard) / Ironwake

*Fantasy:* an Ironwake dock-ram hauler who walks a battering anchor through anything in his way. *Silhouette:* a broad, low wedge; a huge ship's anchor carried flat like a ram; chain looped over one shoulder; harbour-iron pauldrons; leans forward even standing still.

**Primary disable:** slows and a knock-aside. **No Lock, no Bind.**

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1340 | 8 | 54 | 24 | 42 | 38 | 0.680 | 2.0% | 1.5 | 3.3 | 1876 | 221 | 0 | 2.50 |
| 7 | 1760 | 9.5 | 64 | 30 | 64 | 58 | 0.720 | 2.0% | 1.5 | 3.3 | 2834 | 399 | 0 | 5.50 |
| 10 | 1970 | 10.25 | 69 | 33 | 75 | 68 | 0.740 | 2.0% | 1.5 | 3.3 | 3379 | 457 | 0 | 5.50 |

eHP and dmg in band; **CC 5.5 is over the tank CC band (2.5–4.5) after v1.3**. Index 121 (tanks 96–117; over after v1.3, see §5.5).

**Passive — Ballast** (L1, off under Break). **Only while Breach is moving** (the 4 travel ticks after the 0.4 s windup), displacements on Garrow (knockback, pull, knock-aside, drift, swap) do nothing; the rest of the skill (damage, root, slow, stun) still applies. **At every other time Garrow is displaced normally**, including during the Breach windup and after he arrives. Ivo's Turncoat is a legal target on Garrow; if its swap resolves while Breach is moving, the swap does nothing and the root still applies (in practice rare: Turncoat's 0.45 s windup is longer than the 0.4 s run). *(Anh's ruling (a), 30 Nov. Budget recheck: the index counts no passives, so Garrow stayed at **109** (tanks 96–117; **121.5 after v1.3's doubled R slow**, over the tank range; see §5.5); his real power drops a little because the always-on anti-displacement is gone, so he now sits nearer the middle of the tank band in practice. No compensation added; the lab watches him.)*

**Q — Mooring Swing** (L1). Cone, targeted (facing the target), range 2.6, 90°. Physical. L7 base `65 + 45% ATK`. CD 7 s, cast 0.25 s (3 ticks). **CC: 30% slow 1.0 s (Handicap, physical).** The primary always hits; others roll Aim.

**W — Anchor Drop** (L1). Circle, self, r 2.0. Physical. L7 base `70 + 30% ATK`. CD 11 s, cast 0.3 s (3 ticks). **CC: 35% slow 1.5 s (Handicap, physical).** Garrow gains a shield of `120` (skill-scaled) `+ 4% max HP` for 2.5 s.

**R — Breach** (L5). Streak to a point, range 5.0, at 12.5 tiles/s (0.4 s, 4 ticks), path width 1.6. Physical. L7 base `110 + 50% ATK` to each enemy whose body the path touches. CD 60 s, cast 0.4 s (4 ticks). Enemies hit are **knocked aside 1.5 tiles**, perpendicular to the path and toward the side they were already on (displacement), and **slowed 30% for 3.0 s** (Handicap, physical; v1.3, doubled from v1.1's 1.5 s). On arrival, allies within 3.0 of Garrow gain **+20% move speed for 2.5 s** (`breach_ms = 20%`). He passes through units, but pillars and enemy sanctuary stop him (§6.8). A Lock during the windup cancels the cast as usual. A Lock while he is moving stops him where he is, and the hits already made stand.

**Combo hooks.** *Garrow R splits Poke's front line → Kerrig Q latches onto the exposed Helvar (now 1.5 tiles from his tank) → Kerrig R.* *Garrow R → allies within 3.0 get +20% MS → Mott Q Pounce onto the knocked-aside, isolated backliner (Isolation +15%).* *Hobb W decoy → taunted enemies walk to the decoy → Garrow R through the walking line knocks them sideways into a tighter pile → Hobb R.* Ballast only covers the 0.4 s run: Rhedan's pull, Helvar's knockback, Ves's drift and Ivo's swap all work on Garrow before and after it, so peel him off the backline once he lands.

**Counterplay.** Kite him: he has no hard CC and MS 3.3. Stun him in the 0.4 s windup (P1a reads R windups under R7-6b). Peel the followers, not Garrow. Spread out so the 1.6-wide path catches only one.

**Strengthens:** Dive (the approach), Balanced (tank bucket), Peel (a second tank). **F2: adds 0.**

### 3.2 Teodric, Rust-Oath — Top / Fighter / Hybrid (anti-carry) / Saltmarch

*Fantasy:* a Saltmarch oath-knight whose sword rusted in the sea and now rusts everything it touches. *Silhouette:* tall and straight; a pitted greatsword held point-down; salt-scaled breastplate; torn tabard; rust-orange streaks on steel blue.

**Primary disable:** disarm (Handicap). **No Lock, no Bind.**

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1100 | 6.2 | 70 | 12 | 38 | 30 | 0.820 | 5.0% | 1.6 | 3.35 | 1474 | 306 | 0 | 1.00 |
| 7 | 1360 | 7.28 | 92 | 16 | 54 | 42 | 0.900 | 8.0% | 1.6 | 3.35 | 2013 | 666 | 0 | 3.40 |
| 10 | 1490 | 7.82 | 103 | 18 | 62 | 48 | 0.940 | 9.5% | 1.6 | 3.35 | 2310 | 794 | 0 | 3.40 |

eHP in band; **CC 3.4 is over the fighter band (1.5–2.8) after v1.3**. Dmg 666 is just under 680 before Rust (left out of the dummy). Index 109 (fighters 90–101; over after v1.3, see §5.5).

**Passive — Rust** (L1, off under Break). Each auto lowers the target's attack speed by **6% for 3.0 s**, stacking to **3 (−18%)**. A new auto refreshes the timer. Attack-speed changes add together, as in R8-8: `AS = stat_AS × (1 + Σ bonuses − Σ rust)`, floored at 0.5 × stat AS. `rust = 6%`, `rust_max = 3`.

**Q — Rust Bite** (L1). Unit-targeted strike, range 2.0. Physical. L7 base `120 + 95% ATK`. CD 9 s, cast 0.2 s (2 ticks). **CC: disarm 1.0 s (Handicap, physical).**

**W — Oathguard** (L1). Self. No damage. CD 13 s, cast 0.1 s. Shield `45` (skill-scaled) `+ 10% max HP` for 3.0 s, and **removes slows on Teodric**.

**R — Corrode** (L5). Cone, range 4.0, 70°. Physical. L7 base `190 + 105% ATK`. CD 55 s, cast 0.4 s (4 ticks). **CC: disarm 2.4 s (Handicap, physical; v1.3, doubled from v1.1's 1.2 s)** on every enemy hit. Aim roll per target.

**Changes from v4.1:** Q disarm 1.2 → 1.0 s. R disarm 1.6 → 1.2 s and 80° → 70° (a brake on the mass disarm); v1.3 (Anh) doubles it to 2.4 s and keeps the 70° cone. Damage raised into the fighter band. W now strips slows (he has no dash, so he needs to stick). The attack-speed stacking rule is now written down.

**Combo hooks.** *Mirren W hexes Huntress (+12% damage from all sources) → Teodric Q + autos (Rust −18%) → Huntress comes out of the hex disarmed for 1.0 s.* *Pell is ramping on our tank → Teodric R disarms her and her escort for 2.4 s → her Rhythm stacks survive, but she loses about 4 autos at 1.6 AS.* *Torun Q knockup + taunt → the clump walks into Teodric's cone → R.* (Taunt plus disarm leaves a unit able only to walk; see §6, exploit 2.)

**Counterplay.** Mages and casters ignore him. Disarm is a Handicap, so a basic dispel (Saelo W, Ves W) or strong dispel (Ysol W) clears it. Kite him: no dash, MS 3.35. Spellward does **not** stop it (physical).

**Strengthens:** Balanced and Dive (fighter bucket) against marksman-led comps. **F2: adds 0** (disarm is not hard CC).

### 3.3 Corvan, Chainwright — Jungle / Fighter / Hybrid (skirmisher) / Ironwake

*Fantasy:* an Ironwake chain-smith who forged the harbour's mooring chains and now fights with one. *Silhouette:* thick-armed, in a smith's apron; a hook-hammer in one hand and a coiled anchor-chain over the other shoulder that swings as he moves; soot and brass.

**Primary disable:** chained pair (Bind, physical). Slow.

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1060 | 6.2 | 70 | 14 | 38 | 32 | 0.780 | 5.0% | 1.6 | 3.4 | 1431 | 326 | 0 | 0.80 |
| 7 | 1320 | 7.28 | 92 | 18 | 54 | 44 | 0.860 | 8.0% | 1.6 | 3.4 | 1967 | 656 | 0 | 4.00 |
| 10 | 1450 | 7.82 | 103 | 20 | 62 | 50 | 0.900 | 9.5% | 1.6 | 3.4 | 2262 | 783 | 0 | 4.00 |

eHP is in band; **CC 4.0 is over the fighter band (1.5–2.8) after v1.3**. Dmg 656 is under 680 before Links (+8%, left out) and the chain mirror. Index 113 (see §5.5).

**Passive — Links** (L1, off under Break). Enemies hit by Corvan's skills take **+8% damage from Corvan** for 4.0 s. Amp order step 3 (§6.3). `links = 8%`.

**Q — Chain Sweep** (L1). Cone, targeted, range 3.2, 60°. Physical. L7 base `95 + 75% ATK`. CD 7 s, cast 0.25 s. **CC: 30% slow 0.8 s (Handicap, physical).** The primary always hits.

**W — Slip Chain** (L1). Streak, targeted, range 4.0. Physical. L7 base `65 + 50% ATK`. CD 11 s, cast 0.15 s (2 ticks). On arrival Corvan gains a shield of `50` (skill-scaled) `+ 6% max HP` for 2.5 s.

**R — Gallows Chain** (L5). Unit-targeted enemy, range 4.5 (missile, 18 tiles/s). Physical. L7 base `150 + 80% ATK` to the target **and** to the nearest other enemy within 4.0 of it. CD 60 s (v1.2, was 55), cast 0.35 s (4 ticks). Both are **chained for 3.2 s** (v1.3, doubled from v1.1's 1.6 s) (Bind, physical): each is leashed to the other at 2.0 tiles, and if they would separate past 2.0, both are pulled toward the midpoint. While they are chained, **10% of the post-mitigation damage either one takes is dealt to the other** as mirror damage. Mirror damage ignores mitigation, can't crit, isn't an on-hit and never mirrors again. It is HP loss, so it breaks sleep. If there is no second enemy in range, the target is **rooted 1.6 s** instead (Bind, physical; v1.3, doubled from v1.1's 0.8 s).

**Changes from v4.1:** HP 1220 → 1320 and resists +2 (eHP 1793 → 1967, now in band). W changes from Anvil Brace (a self-shield) to Slip Chain (a gap-closer with a shield), because a jungle fighter with no gap-closer never reaches anyone. Skill damage raised. The mirror rules are now exact.

**Combo hooks.** *Hobb W decoy → two taunted enemies walk to it side by side → Corvan R chains them → Vashti R Floodgate on the pair.* *Torun Q knockup + taunt → Corvan R chains the taunted pair → Helvar R Cliffwake hits both, and the knockback drags both because they're leashed together.* *Tavi R cage + Corvan chain → two Binds on different targets, both stuck in the ring (2.4 s cage, 3.2 s chain; on one target the second Bind lands at ×0.70, see §5.6).*

**Counterplay.** Spread out: with no second target he only gets a 1.6 s root. A strong dispel frees the chain. He has one dash, so once W is spent, kite him. Spellward does not stop the chain (physical).

**Strengthens:** Balanced (the first fighter jungler, so a Top tank + Jungle fighter lineup is now draftable) and Dive. **F2: R Bind = 0.3.**

### 3.4 Fenwick, the Reed-Warden — Jungle / Mage / Utility (protector) / Mirefall

*Fantasy:* a Mirefall lantern-keeper who grows walls of reeds to keep the marsh-lights safe. *Silhouette:* lanky and stooped; a tall lantern pole with a green flame; a reed cloak bristling like a haystack; waders.

**Primary disable:** slows and a knockback. **No Lock, no Bind.**

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1000 | 4.6 | 46 | 62 | 30 | 30 | 0.700 | 2.0% | 4.8 | 3.35 | 1300 | 234 | 0 | 2.00 |
| 7 | 1180 | 5.2 | 52 | 92 | 38 | 40 | 0.760 | 2.0% | 4.8 | 3.35 | 1640 | 462 | 0 | 2.00 |
| 10 | 1270 | 5.5 | 55 | 107 | 42 | 45 | 0.790 | 2.0% | 4.8 | 3.35 | 1822 | 546 | 0 | 2.00 |

eHP and CC are in band. Dmg 462 is under 530, in line with the other utility mages (Saelo 357, Mirren 445, Sedge 475). His value is the shield and the curtain, which the dummy doesn't count. Index 94.

**Passive — Lantern-Lit** (L1, off under Break). An enemy that damages an ally within **3.0** tiles of Fenwick is **Lit** for 3.0 s. Fenwick's skills deal **+20%** to Lit enemies (step 3). `lit_r = 3.0`, `lit_s = 3.0`, `lit_amp = 20%`.

**Q — Lantern Snap** (L1). Circle, targeted (around the target), range 5.0, r 1.2. Magic. L7 base `120 + 95% POW`. CD 7 s, cast 0.25 s. **CC: 25% slow 1.0 s (Handicap, magic), 40% on a Lit target.** The primary always hits; others roll Aim.

**W — Reed Ring** (L1). Ally-targeted (self allowed), range 6.0. CD 14 s, cast 0.2 s. Shield `130 + 45% POW` (skill-scaled) for 3.0 s. **6 ticks (0.6 s) after it lands, the reeds snap:** enemies within r 1.8 of the shielded ally take `40 + 25% POW` magic damage, are **knocked back 1.2 tiles** away from the ally (displacement) and are **slowed 25% for 1.0 s** (Handicap, magic).

**R — Reed Curtain** (L5). Wall segment, point, range 6.0: length 4.0, thickness 0.5, centred on the point and perpendicular to the line from Fenwick to it. It lasts **3.0 s (30 ticks)**. Magic. L7 base `120 + 60% POW` to enemies whose body the segment overlaps when it rises. CD 60 s, cast 0.4 s. While it stands, **enemy line skillshots stop at the curtain** (as at a pillar face, §6.8), and **enemy targeted missiles and ranged autos whose path crosses it are absorbed** (no damage, no CC; the attacker's cooldown or auto is still spent). It does **not** block units, dashes, cones, point or circle lands (Isra Q / R, Sedge R, Mirren Q / R, Calder R), self-centred shapes, melee autos, or allied shots.

**Combo hooks.** *Hobb W + R engage into Poke → Fenwick R curtain between Isra / Helvar and our clump → for 3 s their lines and autos die on the reeds while Hobb's stun lands.* *Pell starts Lockstep Barrage and a diver closes → Fenwick W on Pell: a shield, then 0.6 s later the diver is knocked 1.2 tiles off her. The channel continues, because a knockback isn't a Lock.* *Wenna W Spellward + Fenwick W shield on the same carry: magic can't touch it, and the physical diver gets snapped away (the clutch-save stack).*

**Counterplay.** Walk around a 4-tile wall. Mortars, circles and cones go over it (Isra, Sedge, Mirren, Calder). Dive Fenwick himself: 1180 HP, 4.8 range, no dash. The Ring's snap comes 0.6 s late, so a diver gets one strike in first.

**Strengthens:** Balanced and Dive against Poke (anti-range). He is classed as a utility mage, so the §6.5.1 census counts some of his lineups as Poke (+4.4 pp), but his kit takes Poke's tools away rather than adding to them. The lab should report Poke's win rate with and without him (§8). **F2: adds 0.**

### 3.5 Tavi, the Salt-Circle — Mid / Mage / Hybrid (mid-range zone control) / Saltmarch

*Fantasy:* a Saltmarch salt-witch who draws circles nothing can cross, as long as she keeps her eye on them. *Silhouette:* compact; a long salt-horn slung at the hip, pouring a white stream; a broad-brimmed fisher's hat; sea-grey robes crusted white at the hem.

**Primary disable:** cage (Bind, magic). Slow.

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1020 | 4.4 | 46 | 70 | 30 | 30 | 0.700 | 2.0% | 4.6 | 3.25 | 1326 | 259 | 0 | 1.50 |
| 7 | 1200 | 5 | 52 | 100 | 38 | 40 | 0.760 | 2.0% | 4.6 | 3.25 | 1668 | 526 | 0 | 3.90 |
| 10 | 1290 | 5.3 | 55 | 115 | 42 | 45 | 0.790 | 2.0% | 4.6 | 3.25 | 1851 | 624 | 0 | 3.90 |

eHP in band; **CC 3.9 is over the mage band (0–3.5) after v1.3**. Dmg 526 is a hair under 530 (Calder is 545). Index 122 (mages 95–113; **over the class range after v1.3**, see §5.5).

**Passive — Salt Circle.** (a) *Drawback, always on:* Tavi's salt fields (W and R) end early if she is more than **5.0** tiles from their centre, checked every tick. `salt_tether = 5.0`. (b) *Off under Break:* while Tavi stands inside one of her own fields, she takes **10% less damage** (step 4).

**Q — Brine Lash** (L1). Cone, range 4.6, 60°. Magic. L7 base `120 + 95% POW`. CD 6.5 s, cast 0.28 s (3 ticks). Aim roll per target.

**W — Salt Ring** (L1). Circle, point, range 5.0, r 2.0. A field that lasts **1.5 s**, with 3 pulses at +5, +10 and +15 ticks after landing. Magic. L7 base `22 + 15% POW` per pulse. CD 12 s, cast 0.3 s. **Enemies inside are slowed 20%** (Handicap, magic; handled like Vashti's Floodgate slow, R8-5).

**R — Tide-Circle** (L5). Circle, point, range 5.0, r 2.8. Magic. L7 base `140 + 70% POW` on landing. CD 70 s (v1.2, was 65), cast 0.5 s (5 ticks). **Enemies inside when it lands are caged for 2.4 s** (Bind, magic; v1.3, doubled from v1.1's 1.2 s). The cage is a §6.5 leash with a **fixed anchor at the circle centre** and radius 2.8: they can act but can't leave. The ring counts as a salt field, so the tether applies: if Tavi is pushed, or walks, more than 5.0 from the centre, the cage ends.

**Combo hooks (Hobb setup).** *Hobb W decoy → taunted enemies walk to it → Tavi R centred on the decoy cages them there → Hobb R teleports in, pulls and stuns before the clump can scatter → Pell R or Quill R.* *Torun Q taunt draws the clump in → Tavi R holds it → Vashti R.* *Counter-hook:* Helvar R Cliffwake or Ves Q on **Tavi** pushes her past 5.0 and frees her cage, which makes a readable highlight.

**Counterplay.** Displace her or chase her off her field (the tether). A strong dispel (Ysol W) frees the cage, and Spellward ignores it (magic). Outrange her: 4.6 range. Dive her: no dash.

**Strengthens:** Balanced and Peel (a mage who has to stand in the fight), and Hobb comps. It deliberately does **not** strengthen Poke: no line skill, nothing beyond 5.0, and her fields die if she backs off. **F2: R Bind = 0.3.**

### 3.6 Quill, the Paper Knife — Mid / Assassin / Damage (AoE diver) / Inkwell

*Fantasy:* an Inkwell scrivener-assassin whose folding paper fan is sharper than steel. *Silhouette:* slim and angular; a huge folding fan held like a blade; a long ink-black scarf trailing behind her; ink-stained gloves; only white paper and black ink.

**Primary disable:** blind (Handicap, physical). **No Lock, no Bind.**

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 860 | 4 | 70 | 30 | 24 | 24 | 0.880 | 7.0% | 1.5 | 3.5 | 1066 | 362 | 0 | 1.20 |
| 7 | 1040 | 4.72 | 96 | 42 | 32 | 32 | 1.020 | 12.0% | 1.5 | 3.5 | 1373 | 907 | 0 | 1.20 |
| 10 | 1130 | 5.08 | 109 | 48 | 36 | 36 | 1.090 | 14.5% | 1.5 | 3.5 | 1537 | 1112 | 0 | 1.20 |

eHP and CC are in band. Dmg 907 is under 950 before Fold (left out). With Fold after each of the three skills it is about 1010 (in band). Index 101 (assassins 95–100).

**Passive — Fold** (L1, off under Break). After any skill, Quill's next auto within 3.0 s deals **+50% ATK** bonus physical damage.

**Q — Paper Step** (L1). Streak (blink), targeted, range 5.5. Physical. L7 base `110 + 85% ATK`. CD 8 s, cast 0.15 s (2 ticks). The path ignores units, but pillars and sanctuary still stop it (§6.8).

**W — Ink Cloud** (L1). Circle, self, r 1.8. Physical. L7 base `60 + 45% ATK`. CD 13 s, cast 0.2 s. **CC: blind 1.2 s (Handicap, physical; autos miss).**

**R — Thousand Folds** (L5). Circle, self, r 2.6. Physical. L7 base `80 + 70% ATK` × **3 hits**, at +4, +8 and +12 ticks after the cast ends. CD 50 s, cast 0.2 s. For those **1.2 s** Quill is **phased**: untargetable (autos and targeted skills can't start on her, and missiles in flight fizzle) and immune to new disables and displacements. **Area shapes still damage her.** She can't move or auto while phased.

**Changes from v4.1:** R radius 3.0 → 2.6. Blind 1.4 → 1.2 s. Q and W damage raised. "Phased" is now defined so that AoE still hits her (in v4.1 it was full invulnerability).

**Combo hooks (Hobb / Ves payoff).** *Hobb W decoy → the clump bunches on it → Quill Q onto the decoy side → R hits everyone three times.* *Ves R vortex drifts four enemies together → Quill R.* *Huntress and Pell are shooting our tank → Quill W blinds both for 1.2 s.*

**Counterplay.** AoE her during the whirl (phased doesn't stop circles or cones). Lock her afterwards: she ends in place and committed. Spread out so the 2.6 radius catches only one. A basic dispel clears the blind.

**Strengthens:** Balanced and Dive (a second assassin, with a different opener from Kerrig's leash). **F2: adds 0.**

### 3.7 Tarq, the Rope-Runner — ADC / Marksman / Damage (dive carry) / Ironwake

*Fantasy:* an Ironwake rigging-runner who fights from the ropes and drops into the brawl with a hand-crossbow in each fist. *Silhouette:* wiry and caught mid-leap even at rest; two short crossbows; a grappling rope coiled across the chest; bare feet, rolled sleeves, a red bandana.

**Primary disable:** none (marksmen stay CC-free).

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 900 | 4 | 66 | 8 | 26 | 24 | 0.840 | 6.0% | 4.8 | 3.35 | 1125 | 283 | 0 | 0.00 |
| 7 | 1100 | 4.72 | 94 | 12 | 36 | 32 | 0.960 | 12.0% | 4.8 | 3.35 | 1474 | 707 | 0 | 0.00 |
| 10 | 1200 | 5.08 | 108 | 14 | 41 | 36 | 1.020 | 15.0% | 4.8 | 3.35 | 1662 | 869 | 0 | 0.00 |

In band on all three (eHP 1474, dmg 707). Index 94 (marksmen 84–104).

**Passive — Grapple-Sure** (L1, off under Break). After Tarq dashes (W or R), his next **2 autos within 3.0 s** deal `25 + 20% ATK` bonus physical damage.

**Q — Hook Bolt** (L1). Line skillshot, range 6.0, width 0.5, stops at the first enemy. Physical. L7 base `100 + 80% ATK`. CD 8 s, cast 0.3 s. If it hits a champion, W's cooldown drops by 4 s.

**W — Rope Swing** (L1). Streak to a point, 3.0 tiles, in **any direction** (forward allowed). No damage. CD 12 s, cast 0.15 s.

**R — Free Fall** (L5). Streak (leap) to a point within 5.0, at 12.5 tiles/s. On arrival, a ring of **r 2.2**: Physical. L7 base `220 + 110% ATK` to each enemy (Aim roll per target). CD 55 s, cast 0.35 s (4 ticks). The leap is a streak, so pillars and enemy sanctuary stop it (§6.8). No wall-jumping.

**Combo hooks.** *Hobb R pulls the clump and stuns it for 0.8 s → Tarq R lands on it (an r 2.2 ring on a bunched, stunned group).* *Garrow R knocks a line aside → Tarq R lands where they were pushed.* *Kerrig Q leash holds a mage → Tarq W in + 2 Grapple-Sure autos + Q.* *Wenna wards Tarq before he leaps, so magic peel (Torun Q, Ysol R) can't stop him.*

**Counterplay.** Lock him where he lands; if W is spent, he has no way out. 4.8 range, 1100 HP. Spread out against the ring.

**Strengthens:** Dive (a marksman who fights inside instead of needing a bodyguard). Does nothing for Poke (4.8 range, short line). **F2: adds 0.**

### 3.8 Yarrow, the Hedge-Archer — ADC / Marksman / Damage (front-to-back team carry) / Fallowfield

*Fantasy:* a Fallowfield harvest-archer who shoots from behind the scarecrows and brings in whatever the field has caught. *Silhouette:* a sturdy farm-girl frame; a recurve bow strung with twine; a sickle at the belt; a sheaf of arrows like wheat; a straw hat with a red ribbon (reads as Hobb and Wenna's neighbour).

**Primary disable:** none (marksmen stay CC-free).

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 900 | 4 | 70 | 8 | 26 | 24 | 0.800 | 6.0% | 5.8 | 3.28 | 1125 | 306 | 0 | 0.00 |
| 7 | 1100 | 4.72 | 98 | 12 | 36 | 32 | 0.920 | 12.0% | 5.8 | 3.28 | 1474 | 687 | 0 | 0.00 |
| 10 | 1200 | 5.08 | 112 | 14 | 41 | 36 | 0.980 | 15.0% | 5.8 | 3.28 | 1662 | 855 | 0 | 0.00 |

eHP is in band. Dmg 687 is just under 700 before Gleaning (+12% against taunted or Bound targets, left out), and about 770 with it. That's the same pattern as Pell (689). Index 92.

**Passive — Gleaning** (L1, off under Break). **+12% damage** (autos and skills) against enemies that are **taunted or Bound** (root, leash, cage, chain). Step 3. `glean_amp = 12%`.

**Q — Sheaf Volley** (L1). Cone, range 5.8, 40°. Physical. L7 base `130 + 90% ATK`. CD 7.5 s, cast 0.3 s. Aim roll per target.

**W — Hedge Hop** (L1). Self dash, 2.0 tiles (rule 7 escape). No damage. CD 13 s, cast 0.15 s. Her next auto within 3.0 s deals `+40% ATK` bonus physical damage.

**R — Harvest Moon** (L5). Self. CD 60 s, cast 0.1 s. For **3.0 s (30 ticks)** she gets **+40% attack speed** (adds with other bonuses, R8-8), and each auto deals `20 + 15% ATK` bonus physical damage to the target **and to every enemy within 1.2 of it**. **If Yarrow has a shield or Spellward when she casts it, it lasts 4.0 s.** It is not a channel: she can move.

**Combo hooks (Hobb / Wenna payoff).** *Hobb W taunts three enemies to the decoy → Gleaning gives +12% against all of them → Harvest Moon splashes the bunch.* *Wenna W wards Yarrow → Harvest Moon lasts 4 s instead of 3.* *Torun W shields Yarrow → a 4 s Harvest Moon. Kerrig Q leash or Ivo R root → Gleaning on the held target.*

**Counterplay.** Dive her (one short hop). Clear the taunt or the Bind (a basic dispel clears a taunt, a strong dispel clears a Bind) to switch Gleaning off. Pop her shield first, or bait the ward, to shorten Harvest Moon.

**Strengthens:** Peel and Balanced (front-to-back), and every comp with Hobb, Torun or Wenna. **F2: adds 0** (but it raises conversion, §5.1).

### 3.9 Ves, the Gale-Shepherd — Support / Enchanter / Utility (tempo) / Highcairn

*Fantasy:* a Highcairn wind-shepherd who herds storms like goats. *Silhouette:* light and tall; a shepherd's crook hung with wind-chimes; a very long scarf always streaming one way; a goat-wool cloak; grey-blue and cream.

**Primary disable:** knockback (displacement), drift (Handicap), slow. **No Lock, no Bind.**

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 860 | 3.8 | 44 | 66 | 24 | 28 | 0.700 | 2.0% | 5.4 | 3.3 | 1084 | 150 | 58 | 0.00 |
| 7 | 1040 | 4.4 | 50 | 88 | 32 | 38 | 0.750 | 2.0% | 5.4 | 3.3 | 1404 | 254 | 91 | 4.00 |
| 10 | 1130 | 4.7 | 53 | 99 | 36 | 43 | 0.775 | 2.0% | 5.4 | 3.3 | 1576 | 291 | 109 | 4.00 |

eHP and dmg in band (eHP 1404, dmg 259, heal 91); **CC 4.0 is over the enchanter band (1.2–2.8) after v1.3**. Index 137 (enchanters 100–110; **over the class range**, see §5.5).

**Passive — Updraft** (L1, off under Break). Allies within **3.0** tiles of Ves move **8% faster** (it doesn't stack with itself). Move-speed bonuses add with each other, then slows multiply (§6.5 takes the strongest slow).

**Q — Gust** (L1). Cone, range 5.0, 70°. Magic. L7 base `50 + 40% POW`. CD 10 s, cast 0.28 s. **Knockback 1.5 tiles** away from Ves (displacement).

**W — Tailwind** (L1). Ally-targeted (self allowed), range 6.5. CD 13 s, cast 0.2 s. **Heal `60 + 35% POW`** (skill-scaled, combat ×0.75), **+35% move speed for 2.5 s**, and a **basic dispel** (§6.7).

**R — Eye of the Gale** (L5). Circle, point, range 8, r 3.2. A field that lasts **4.0 s** (v1.3, doubled from v1.1's 2.0 s), with **8 pulses** every 0.5 s (v1.1: 4). Magic. L7 base `7 + 3.5% POW` per pulse (v1.3; total 8 × (7 + 3.5%) = 56 + 28% POW, the same as v1.1's 4 × (14 + 7%)). CD 70 s, cast 0.5 s. Enemies inside **drift 1.0 tile/s toward the centre** (Handicap, magic: an added Motor velocity, not a displacement, so it doesn't cancel casts) and are **slowed 20%**.

**Changes from v4.1:** R radius 3.6 → 3.2 and duration 2.5 → 2.0 s (index 115 → 102); v1.3 (Anh) doubles the field to 4.0 s with half the per-pulse damage. Drift 1.1 → 1.0 tiles/s. Heal 80 + 50% → 60 + 35% POW. Q range 5.5 → 5.0.

**Combo hooks (Hobb setup).** *Hobb W decoy → Ves R centred on the decoy: the taunted walk plus the drift piles everyone on it → Hobb R teleports in and the r 2.8 ring hits them all.* *Ves W on Kerrig or Mott (+35% MS) → they reach the isolated backliner before Poke can kite them.* *Ves R → Quill R or Vashti R into the drifted pile.*

**Counterplay.** Walk out of a 3.2 vortex against 1.0 tile/s of drift (it lasts 4.0 s, so start walking early: 1.0 tile/s of drift against about 3.3 tiles/s of walking, slowed 20%). Dive Ves (1040 HP, no dash). Spellward stops the drift and the knockback (magic).

**Strengthens:** Dive (the soft support, with tempo) and Hobb and AoE comps. **F2: adds 0.**

### 3.10 Ostra, the Seawall — Support / Tank / Utility (bodyguard) / Tidehold

*Fantasy:* a Tidehold harbour-wall keeper who stands between the sea and the town, and between the enemy and her carry. *Silhouette:* tall, square and planted; a door-sized barnacled tower shield that makes up half her outline; a kelp-green cloak; stone-grey armour with tide-lines.

**Primary disable:** peel taunt (Handicap), knockback, slows. **No Lock.**

| Lv | HP | Regen | ATK | POW | PRes | MRes | AS | Crit | Range | MS | eHP avg | 5 s dmg | Heal / 5 s | CC / 5 s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1260 | 8.2 | 48 | 32 | 40 | 44 | 0.660 | 2.0% | 1.5 | 3.28 | 1789 | 169 | 0 | 2.00 |
| 7 | 1680 | 9.7 | 58 | 38 | 62 | 64 | 0.700 | 2.0% | 1.5 | 3.28 | 2738 | 302 | 0 | 5.00 |
| 10 | 1890 | 10.45 | 63 | 41 | 73 | 74 | 0.720 | 2.0% | 1.5 | 3.28 | 3279 | 345 | 0 | 5.00 |

eHP and dmg in band; **CC 5.0 is over the tank CC band (2.5–4.5) after v1.3**, but the index (110) is inside the tank range. Index 110 (tanks 96–117).

**Passive — Breakwater** (L1, off under Break). Ostra and allies within **2.0** tiles of her take **8% less damage from enemies more than 4.0 tiles away** (step 4; distance measured from the source's position when the damage applies). `bw_r = 2.0`, `bw_far = 4.0`, `bw_dr = 8%`.

**Q — Shoal Shove** (L1). Circle, targeted, range 2.2, r 1.4. Magic. L7 base `85 + 20% ATK + 40% POW`. CD 9 s, cast 0.25 s. **Knockback 1.2 tiles** away from Ostra and a **30% slow for 1.0 s** (Handicap, magic).

**W — Stand Guard** (L1). Ally-targeted, range 5.5. CD 15 s, cast 0.15 s (2 ticks). Ostra streaks to the ally and stops 1.0 tile short, on the side facing the nearest enemy. Both gain a shield of `110 + 30% POW` (skill-scaled) `+ 4% of Ostra's max HP` for 3.0 s. On arrival, enemies within r 1.8 of the ally are **taunted to Ostra for 1.0 s** (Handicap, physical).

**R — Seawall** (L5). Circle, self, r 3.0, fixed where she cast it, for **3.0 s**. Magic. L7 base `90 + 40% POW` to enemies inside when she casts it. They are **pushed out to r 3.2** (displacement) and **slowed 30% for 3.0 s** (Handicap, magic; v1.3, doubled from v1.1's 1.5 s). While the wall stands, **allies inside take 20% less damage from sources outside the circle** (step 4, source position when the damage applies). CD 70 s, cast 0.4 s.

**Combo hooks.** *Kerrig dives our Pell → Ostra W: a shield on both, and Kerrig is taunted to Ostra for 1.0 s → Pell keeps her Rhythm stacks.* *A Balanced team walks into Isra + Helvar under Ostra R: 20% less damage from outside for 3 s → Vashti and Mott arrive with HP to spend.* *Ostra W taunt → Torun R stun (taunt-then-stun, legal under R8-3 and reported by M2-26c-W).* *Ostra W shields Yarrow → a 4 s Harvest Moon, plus Gleaning's +12% on the taunted diver.*

**Counterplay.** Fight inside the dome (it only cuts damage from outside). Hit the carry from more than 1.8 away from where Ostra lands. A basic dispel clears the taunt. Kite her: her Q and R have no hard CC.

**Strengthens:** Balanced (a second support tank, with no Lock) and Peel. Aimed squarely at Poke. **F2: W peel taunt = 0.5.**

---

## 4. §9.4.1 cast-policy rows (proposed; merge only after approval)

Global rules 1–12 apply unchanged, with these additions:
- **Rule 1 hold list adds** Corvan R and Tavi R (Binds), and **Ostra W** (a taunt, held and spilled by its own row, like Hobb W).
- **Never-held damage basics add** Garrow Q / W, Teodric Q, Corvan Q / W, Fenwick Q, Tavi Q / W, Quill Q / W, Tarq Q and Yarrow Q.
- **Rule 10 R hold adds** Teodric R, Quill R, Tarq R and Yarrow R (P2 / P4).
- **No new P1a interrupts.** Wave 2 has no Lock and no silence, so nothing in it can cancel a windup. That matches R8-2: displacement doesn't cancel.
- **Rule 4 (chain cap)** caps Locks only, so it doesn't block the two new Binds.

New terms used below: **nRanged(seg)** = perceived enemies with Range ≥ 4.0 whose straight line to one of our units within 6.0 crosses the segment. **Approach** = the Fight Call is `engage` and our melee units' mean distance to F is ≥ 3.0.

**Garrow** (Top, Tank). Combo: **R Breach through the enemy front line on the approach → W Anchor Drop on arrival → Q on whoever is next to him**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Mooring Swing | follow-up, peel | P2 on X within 2.6. P1b: a diver within 2.6 of our carry. P4 on cooldown at T within 2.6. | Cone 90° facing the primary. |
| W Anchor Drop | follow-up, peel | P2: nE(r 2.0) ≥ 1 including an X. P1b: a diver within 2.0 of Garrow and within 2.5 of our carry. P4 on cooldown when nE(r 2.0) ≥ 1. | Self. |
| R Breach | opener, tempo | P3 only, on an **Approach**: the path (5.0 × 1.6) toward F touches nE ≥ 2, or touches F's escort and ends within 2.0 of F, **and** ≥ 2 allied melee are within 4.0 behind Garrow (they get the +20% MS). Never as an escape. Never into enemy sanctuary. | Point: the rule-8 candidate with the highest nE on the path; ties go to the one that ends nearest F. |

**Teodric** (Top, Fighter). Combo: **Q disarm on the marksman → autos (Rust) → R Corrode on a cone of auto-attackers**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Rust Bite | follow-up, anti-carry | P2 on an X within 2.0. P1b: an enemy Marksman within 2.0 is attacking our carry or tank. P4 on cooldown at T within 2.0; if an enemy Marksman is within 2.0 and within 10% of T's priority, prefer it. | Unit. |
| W Oathguard | self-peel | P1d: Teodric is slowed while T is out of auto range, or his HP ≤ 50% with incoming_1s > 0. P4 when T is in range and incoming_1s > 0. | Self. |
| R Corrode | opener, anti-carry | P2 / P3: the cone (4.0 / 70°) contains nE ≥ 2 **auto-attackers** (Marksman, Fighter, Assassin), or an enemy Marksman at ≥ 60% HP with Rhythm or an AS steroid active. P4: nE ≥ 2 in the cone. Rule 10 R hold applies in P4. | Cone at the rule-8 best candidate. |

**Corvan** (Jungle, Fighter). Combo: **W Slip Chain onto F → Q → R Gallows Chain on F and its neighbour → team AoE on the pair**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Chain Sweep | follow-up | P2 on X within 3.2. P4 on cooldown at T within 3.2. | Cone 60° facing the primary. |
| W Slip Chain | gap-closer | P3: dive gate on F within 4.0 and outside 1.6. P2 onto an X within 4.0. P4 at T within 4.0 when he has been unable to auto for ≥ 1.0 s. Never P1d. | Streak to the target. |
| R Gallows Chain | opener, chain | P3: F is within 4.5 and has another enemy within 4.0 (prefer a pair within 3.0 of each other). P2: an X within 4.5 with another enemy within 4.0, timed as a chain (rule 3) if X's disable is a Lock. Without a second enemy, fire only if F is at ≤ 40% HP (the root fallback as a finisher). It is a Bind, so rule 4 doesn't block it. | Unit (the primary); the second target is the enemy nearest to it. |

**Fenwick** (Jungle, Mage). Combo: **R curtain against the enemy ranged line when we engage → W on the carry being dived → Q on the Lit diver**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Lantern Snap | peel, follow-up | P1b: a Lit enemy within 5.0 (a diver on our ally). P2 on X within 5.0. P4 on cooldown at T within 5.0; prefer a Lit target within 10% priority. | Targeted circle r 1.2 at the target. |
| W Reed Ring | save, peel | P1c: an ally within 6.0 is Doomed. P1b: ≥ 1 enemy melee within 1.8 of our carry or of Fenwick (the snap will move it). P1c pre-shield: an enemy R windup whose shape contains an ally (R7-6b read). Not on an ally with no enemy within 4.0. | Ally (the carry first, then the lowest-HP ally). |
| R Reed Curtain | save, anti-range | P1c: nRanged(seg) ≥ 2 for the best segment while our team is in fight. P3: Fight Call `engage` and nRanged(seg) ≥ 1 including an enemy Marksman or long-range Mage (Helvar, Sedge, Saelo, Isra, Huntress, Maelis). Not when every perceived enemy ranged threat casts circles or mortars and has its line skills on cooldown. | Point at the rule-8 candidate that gives the highest nRanged(seg). The segment is perpendicular to the Fenwick → point line, so it stands between the threats and our carry. |

**Tavi** (Mid, Mage). Combo: **W Salt Ring on the clump → Q into it → R Tide-Circle cage once ≥ 2 are inside, ideally a taunted or drifted pile**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Brine Lash | follow-up, damage | P2 on X within 4.6. P4 on cooldown at T within 4.6. | Cone at the rule-8 best candidate. |
| W Salt Ring | zone, follow-up | P2: an X within 5.0. P4 on cooldown: nE(r 2.0) ≥ 1 at the point, and the point is within 4.5 of Tavi (so the tether holds). In the pit while the claim is contested: on the zone centre if nE(r 2.0) ≥ 1. | Point at the rule-8 best candidate. |
| R Tide-Circle | opener, chain | P2 / P3: nE(r 2.8) ≥ 2 at a point within 5.0, including ≥ 1 X or a unit taunted by our team (Hobb W, Torun Q / W, Ostra W). P3 with Fight Call `engage`: nE ≥ 3. After the cast, the Motor keeps Tavi within 4.5 of the centre for 2.4 s. It is a Bind, so rule 4 doesn't block it. | Point at the rule-8 best candidate; prefer one centred on Hobb's decoy if it is alive. |

**Quill** (Mid, Assassin). Combo: **Q Paper Step onto the clump or the carry → W Ink Cloud on the shooters → R Thousand Folds once ≥ 2 are within r 2.6**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Paper Step | gap-closer, follow-up | P3: dive gate on F within 5.5 (prefer an enemy Marksman or Mage). P2 onto an X within 5.5. P4 at T within 5.5 and outside 1.5. | Streak to the target. |
| W Ink Cloud | follow-up, anti-carry | P2: nE(r 1.8) ≥ 1 including an X. P1b: an enemy Marksman within 1.8 attacking an ally. P4 on cooldown when nE(r 1.8) ≥ 1 including an auto-attacker. | Self. |
| R Thousand Folds | finisher, AoE | P2: nE(r 2.6) ≥ 2 including an X, or nE ≥ 3. P4: nE(r 2.6) ≥ 2 and one of them at ≤ 50% HP. P1d: Quill is Doomed and nE(r 2.6) ≥ 1 (phased dodges targeted burst). Rule 10 R hold covers P2 / P4. | Self. |

**Tarq** (ADC, Marksman). Combo: **ally disable on a clump → R Free Fall onto it → 2 Grapple-Sure autos → Q. Otherwise W in for autos, then W out again (after the Q refund)**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Hook Bolt | follow-up, poke | P2 on X within 6.0. P4 on cooldown at T within 6.0 with an unblocked line. | Line at T, first enemy. |
| W Rope Swing | reposition, escape | P1d: rule 7 escape when a threat is within 2.0 and HP ≤ 50%. P2: toward an X that is outside 4.8 but within 7.8 (closing to auto range). P3 on an **Approach**, only if an allied melee is already within 2.0 of the enemy nearest the landing point. | Point, 3.0 tiles. |
| R Free Fall | finisher, AoE | P2: nE(r 2.2) ≥ 2 at a point within 5.0, including an X with ≥ 0.6 s of disable left. P4: nE(r 2.2) ≥ 2 and no perceived enemy Lock-caster (Lock basic off cooldown) within 3.0 of the point. Rule 10 R hold applies. Never into enemy sanctuary. | Point at the rule-8 best candidate. |

**Yarrow** (ADC, Marksman). Combo: **ally taunt or Bind on a clump → Q → R Harvest Moon (best when shielded or warded)**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Sheaf Volley | follow-up, damage | P2 on X within 5.8 (for this row, a taunted unit counts as X, because it triggers Gleaning). P4 on cooldown at T within 5.8. | Cone at the rule-8 best candidate. |
| W Hedge Hop | escape | P1d only: a threat within 2.0 and (HP ≤ 50% or Doomed), or a dive on her is flagged (§9.5). | Rule 7, 2 tiles away. |
| R Harvest Moon | steroid, finisher | P2: T is in auto range and is X or taunted by our team. P4: T is in auto range, and (Yarrow has a shield or Spellward, **or** another enemy is within 1.2 of T). If an allied shield or ward cast on Yarrow is perceived (`cast_start`) and will land within 3 ticks, wait for it. Rule 10 R hold applies. | Self. |

**Ves** (Support, Enchanter). Combo: **W Tailwind on our diver at engage → R Eye of the Gale on the enemy clump (best on Hobb's decoy) → Q knocks a diver off our carry**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Gust | peel, poke | P1b: an enemy melee within 2.0 of our carry, inside the cone (pushes it 1.5 away). P4 on cooldown at T within 5.0, only if the knockback doesn't push an X out of an ally's shape (don't undo a combo). | Cone at the diver (P1b) or T. |
| W Tailwind | save, tempo | P1c: an ally under a dispellable Handicap (slow ≥ 30%, taunt, disarm, blind or silence) with ≥ 0.8 s left, or Doomed. P3: Fight Call `engage` and our Fighter, Assassin or Tarq is ≥ 3.0 from F; give it to the one with the highest dive priority. | Ally. |
| R Eye of the Gale | opener, setup | P2 / P3: nE(r 3.2) ≥ 3, or nE ≥ 2 while an allied AoE (Hobb R, Quill R, Vashti R, Pell R, Tavi R, Tarq R) is off cooldown and its caster is within 5.0 of the point. P1b: ≥ 2 enemy melee within 3.0 of our carry (drift them off). | Point at the rule-8 best candidate; prefer centring on Hobb's decoy if it is alive. |

**Ostra** (Support, Tank). Combo: **W Stand Guard on the carry being dived (taunt) → Q shoves the diver → R Seawall when our team walks into Poke or gets collapsed on**.

| Skill | Role | Fires when | Target / aim |
|---|---|---|---|
| Q Shoal Shove | peel, follow-up | P1b: an enemy melee within 2.2 of Ostra and within 2.5 of our carry. P2 on X within 2.2. P4 on cooldown at T within 2.2. | Targeted circle r 1.4. |
| W Stand Guard | peel, save | P1b: a diver within 1.8 of our carry (Marksman or Mage first), with the carry within 5.5. P1c: an ally within 5.5 is Doomed. Held otherwise; after 4 s, spill it (rule 1) onto the ally with the most enemies within 1.8. The taunt is not a Lock (R8-3). | Ally. |
| R Seawall | save, anti-range | P1c: ≥ 2 allies within r 3.0 of Ostra and ≥ 2 enemy units with Range ≥ 4.0, outside the circle, targeting them; or the carry is Doomed with most of `incoming_1s` coming from beyond 3.0. P1b: ≥ 2 enemy melee within 3.0 of our carry. P3 on an **Approach** when ≥ 3 allies are within 3.0 of Ostra. | Self (fixed at the cast point). |

---

## 5. Math (model estimates, not simulations)

### 5.1 F1–F4

For reference, the current lab state is the S6 casts-on run before fixes: **F1 3**, **F2 16** (band 4–12), **F3 2** escapes, **F4 close 17.9%** (band 35–60%). The Wave-1 estimate was F2 ≈ 13.3.

**F2 proxy** (`meta.py`): hard-CC cast density per random role-locked team, with the Wave-1 weights (basic hard-CC skill 1.0, R hard-CC 0.3, peel-only conditional 0.5).

| | Top | Jungle | Mid | ADC | Support | **Team** | F2 (16 × ratio) |
|---|---:|---:|---:|---:|---:|---:|---:|
| 14 (measured base) | 1.30 | 1.97 | 0.90 | 0 | 0.30 | **4.47** | 16 (measured) |
| 20 (Wave 1) | 0.72 | 1.47 | 0.90 | 0 | 0.60 | **3.70** | ≈ 13.3 |
| 30 (Wave 2) | 0.48 | 1.03 | 0.65 | 0 | 0.48 | **2.65** | **≈ 9.5** |

**v1.3 (ult CC doubled vs v1.1):** the proxy counts casts, so it stays at 9.5. Longer Binds raise conversion (with the +0.5 s grace, Corvan's window 2.1 → 3.7 s, Tavi's 1.7 → 2.9 s), the v1.2 cooldowns (55 → 60, 65 → 70) take some of it back, and the two R Binds are only about 4% of team hard-CC density: net **+0.8%** (`meta.py`, v1.3 block). The 3.0 s ult slows (Garrow, Ostra), the 2.4 s disarm and Ves's 4.0 s drift help other CC convert, so I raise the payoff assumption to +15–22% (v1.2: +12–18%; v1.1: +10–15%).

Conversion caveat: Wave 2 adds payoffs (Yarrow +12% against taunted or Bound targets, Quill R, Tarq R, Tavi's cage, Ves's drift into AoE) that raise how often each hard CC turns into a qualifying combo (≥ 2 allies damage the target within the CC duration + 0.5 s). I assume +10–15% conversion. **Estimate (v1.3): F2 ≈ 9.6–11.7 per game** (v1.2: 9.5–11.2; v1.1: 9.5–11). Still inside the 4–12 band, but the top end is now only 0.3 under the ceiling: **F2 is the first metric v1.3 could push out of band.** Watch it in every Wave-2 lab run. Combo-kill conversion (band 25–50%) should drift down a few points (more shields, fewer Locks).

| Metric | Band | Now | After Wave 2 (estimate) | Why |
|---|---|---:|---|---|
| F1 teamfights / game | 3–6 | 3 | **3–3.5** | Shields and haste allow more disengage-and-reset, and Lock chains produce fewer instant pick-offs. Fights run 1–2 s longer. v1.3: unchanged in count; fights that start with a chain or cage end about 1 s sooner. |
| F2 combos / game | 4–12 | 16 | **9.6–11.7** (v1.3) | Hard-CC density is −29% against Wave 1 (−41% against the 14), partly offset by the payoffs and v1.3's doubled Binds, slows, disarm and drift. Top end 0.3 under the ceiling. |
| F3 low-HP escapes / game | 1–3 (survival 15–35%) | 2 | **2.0–2.5** (v1.3; survival +1–4 pts; v1.2: 2.2–2.7) | Five new shields (Garrow W, Teodric W, Corvan W, Fenwick W, Ostra W), Ves's heal and dispel, and Quill's phase, against v1.3's 3.0 s ult slows, a 2.4 s cage, a 3.2 s chain and a 4.0 s drift that catch low-HP runners. Still in band; the lower end is 1.0 above the floor. |
| F4 close finishes | 35–60% | 17.9% | **20–23%** | Fewer snowball picks and a narrower archetype spread. Still far under band: that is a job for the scoring knobs (SCORE_TO_WIN, comeback rules), not the roster. |

### 5.2 Mirror rate per Position (R7-11 uniform draw)

| Pool per Position | Mirror per Position | Expected mirrored Positions / game | P(≥ 1 mirror) | P(0 mirrors) |
|---|---:|---:|---:|---:|
| 4 (Wave 1) | 25.0% | 1.25 | 76.3% | 23.7% |
| **6 (Wave 2)** | **16.7%** | **0.83** | **59.8%** | **40.2%** |

The lab already splits results by mirrored-Position count (R7-11). At 6 per Position, mirror-free games rise from about a quarter of the lab to about two-fifths, so per-champion win rates get cleaner.

### 5.3 Archetype win-rate spread (direction and size; estimate)

The census (§1.2) shows lineup *availability* hardly moves (Balanced 26.7 → 27.3%, Dive 33.9 → 35.0%). The leave-one-out census below shows how much each shape's share at 30 would change if one champion were removed, in pp.

| Champion | Dive | Peel | Poke | Balanced |
|---|---:|---:|---:|---:|
| Garrow | −4.9 | +4.5 | +1.7 | −2.0 |
| Teodric | +2.4 | −2.3 | −0.8 | +1.0 |
| Corvan | +4.4 | −2.3 | −2.8 | +1.1 |
| Fenwick | +0.3 | −2.2 | +4.4 | −2.2 |
| Tavi | −0.5 | +0.8 | +1.6 | −1.5 |
| Quill | +1.0 | −1.6 | −3.2 | +3.1 |
| Tarq, Yarrow | 0 | 0 | 0 | 0 |
| Ves | +3.0 | 0 | +0.6 | −3.2 |
| Ostra | −5.3 | +1.3 | −1.9 | +5.2 |

How to read it: each cell is the share with the champion minus the share without them, so a positive number means that champion adds lineups of that shape. For example, Ostra's +5.2 under Balanced means removing her would cut Balanced lineups by 5.2 pp. Garrow and Fenwick are classifier oddities: a Top tank counts toward Peel and a utility mage toward Poke, even though both kits work against Poke. Tarq and Yarrow show 0 because the ADC slot is always a marksman.

So the win-rate effect has to come from **power**, and that is what Wave 2 targets:

| Archetype | Baseline (auto-only, pre-Wave-1) | Wave-2 gains | New threats | Estimate after Waves 1 + 2 (casts on) |
|---|---:|---|---|---:|
| Dive | 39% | Garrow R (+20% MS lane, 3.0 s slow), Ves (haste, 4.0 s drift), Tarq (a marksman who dives), Quill, Corvan (3.2 s chain), Teodric (2.4 s disarm) | Ostra's taunt-peel and 3.0 s dome slow, Fenwick's snap | **48–54%** (v1.2: 47–52; v1.1: 46–51). **Top end near 55%: watch.** |
| Balanced | 23% | Ostra (dome, second support tank), Garrow (second Top tank), Corvan (jungle fighter), Quill (second assassin), Fenwick (anti-range) | — | **42–49%** (v1.2: 41–48; v1.1: 40–47; still the weakest, but up the most) |
| Peel | 49% | Ostra (3.0 s dome slow), Yarrow, Fenwick W, Tavi's 2.4 s cage | Garrow can't be peeled mid-charge (0.4 s only), Quill phases through targeted peel, Teodric's 2.4 s disarm on the carry, Ves's 4.0 s drift on a clumped backline | **45–50%** (v1.2: 46–51; v1.1: 47–51) |
| Poke | 59% | **Nothing** (no new long-range tool) | Fenwick's curtain, Ostra's dome and passive, Garrow's Breach (3.0 s slow on the backline), Tarq's leap, Quill's blink, Teodric's 2.4 s disarm, Corvan + Tavi holding an immobile backliner | **47–53%** (v1.2: 49–54; v1.1: 50–55) |

**Spread (max − min): 36 pts → about 5–12 pts** (v1.3 estimate; v1.2: 6–13; v1.1: 8–15), but the order shifts: Dive now leads and Poke drops toward Peel. Target end state: every archetype at 45–55% against the field, with pairwise edges of 55–65% (Dive > Poke > Peel > Dive) and Balanced in the middle. This is a judgment estimate anchored on the census and the kit tools, not a simulation. The real number comes from the lab ask in §8.

### 5.4 Carry-over watches

- **Attack-speed watch (no cap; add one only if the peak exceeds 2.0).** The peak is still **Pell: 1.60 AS at L7, about 1.70 at L10** (Rhythm + Brace). The only new AS source is Yarrow's R (+40%: 1.29 at L7, 1.37 at L10). Tarq and Quill have none (Quill reaches 1.09 at L10 from growth alone). Teodric's Rust **lowers** enemy AS (−18%, floored at 0.5×). No champion grants AS to an ally. **The peak stays under 2.0, so no cap is needed.** The lab keeps reporting peak AS per game.
- **Stun-cap / taunt watch (R8-3, M2-26c-W).** Wave 2 adds one taunt source (Ostra W, 1.0 s, peel) and **no Locks**, so the rule-4 cap sees nothing new. Taunt-then-stun chains to report: Ostra W → Torun R / Tolle Q / Brannoch R (Hobb and Ostra are both Supports, so they're never on the same team). **Extend M2-26c-W** to report "Handicap lockdown" windows: a unit that is **taunted or silenced and disarmed at the same time** can only walk (Teodric's disarm on a unit taunted by Hobb, Torun or Ostra, or silenced by Mott). Still no gate, same as R8-3.
- **Lock budget:** Wave 2 adds no Locks, so it can't add overruns. Binds added: Corvan R (3.2 s chain, with its 1.6 s single-target root) and Tavi R (2.4 s cage), raw durations. Bind DR (×0.70ⁿ, floor 0.35, 5.0 s window) shortens repeats on the same target, but nothing caps Binds the way rule 4 caps Locks; see §5.6.


### 5.5 v1.3 budget check (ult CC doubled vs v1.1) and the smallest non-duration compensation

Indices from `budget.py` (estimates). The 5 s dummy counts CC seconds, so it can't see cooldowns or radii. For those I use an **uptime heuristic**: an R's CC-seconds scale with 1 / cooldown and with the area it covers (`comp_v13.py`). The v1.2 trims are **not** applied.

| Champion | Class range (existing) | v1.1 | v1.2 | **v1.3** | CC / 5 s (band) | Over by |
|---|---|---:|---:|---:|---|---:|
| Garrow | Tank 96–117 | 108.6 | 112.9 | **121.5** | 5.5 (2.5–4.5) | **+4.5** |
| Teodric | Fighter 90–101 | 97.7 | 101.5 | **108.9** | 3.4 (1.5–2.8) | **+7.9** |
| Corvan | Fighter 90–101 | 98.1 | 103.7 | **113.0** | 4.0 (1.5–2.8) | **+12.0** |
| Tavi | Mage 95–113 | 108.3 | 115.1 | **122.0** | 3.9 (0–3.5) | **+9.0** |
| Ves | Enchanter 100–110 | 102.1 | 120.0 | **137.1** | 4.0 (1.2–2.8) | **+27.1** (and +20 over the roster top, Brannoch 117) |
| Ostra | Tank 96–117 | 97.1 | 101.3 | **109.9** | 5.0 (2.5–4.5) | 0 (index inside; CC over band) |
| Fenwick, Quill, Tarq, Yarrow | — | 94.2 / 100.8 / 94.0 / 92.5 | same | same | — | 0 |

Single-lever cost of closing each gap (estimate):

| Champion | Damage only | Cooldown only (uptime) | Area only (uptime) |
|---|---|---|---|
| Garrow | −20% of 5 s damage | R CD 60 → 73 s | path width 1.6 → 1.3 |
| Teodric | −22% | R CD 55 → 85 s | cone 70° → 45° |
| Corvan | −33% | R CD 60 → 100 s | (no clean area lever: a shorter pairing range just turns chains into 1.6 s roots) |
| Tavi | −20% | R CD 70 → 104 s | radius 2.8 → 2.3 |
| Ves | −86% (impossible: her whole output is 345) | R CD 70 → 114 s | radius 3.2 → 2.5 |

**Smallest compensation per champion that keeps the doubled CC (suggestion, Anh's call):**

- **Garrow (+4.5): R cooldown 60 → 75 s** → about 116. One number, no feel change in a fight.
- **Teodric (+7.9): R cooldown 55 → 70 s and R damage `190 + 105% ATK` → `135 + 75% ATK`** → about 101. A single lever would cost 22% of all his damage or a 45° cone; split, each is modest.
- **Corvan (+12.0): R cooldown 60 → 90 s and R damage `150 + 80% ATK` → `115 + 62% ATK`** → about 101. The largest real gap among the fighters.
- **Tavi (+9.0): R cooldown 70 → 90 s and radius 2.8 → 2.6** → about 113.
- **Ves (+27.1): R cooldown 70 → 90 s and radius 3.2 → 2.8** → about 109. Damage can't close her gap; these two together can.
- **Ostra:** no change to the index. Her CC per 5 s (5.0) is over the tank band only because the band was written for 1.5 s slows. Watch her in 2a.

### 5.6 How long chains last after DR (v1.3)

Spec §6.6: each category (Lock, Bind, Handicap) has its own DR, `factor = max(0.35, 0.70ⁿ)`, n = same-category applications on that unit in the last 5.0 s. "Held" below means the target is Locked, Bound or taunted. Best case for the attackers: each disable lands the tick the previous one ends (`chains_v13.py`, model estimate).

| Chain on one target (all legal on one team: Jungle, Mid, Support, Top) | v1.1 | v1.2 | **v1.3** |
|---|---:|---:|---:|
| Corvan R chain → Tavi R cage (×0.70) → Hobb W taunt | 3.74 s | 4.76 s | **6.18 s** (3.20 + 1.68 + 1.30) |
| Corvan R chain → Hobb W taunt → Hobb R stun → Tavi R cage | 4.54 s | 5.56 s | **7.70 s** (3.20 + 1.30 + 0.80 + 2.40: the cage lands at 5.3 s, after the chain has left the 5.0 s Bind window, so it takes **no DR**) |
| + Ivo R root at the end (Bind, ×0.70) | 4.98 s | 6.19 s | **8.33 s** |
| Corvan's single-target root (1.6 s) instead of the chain, + cage + taunt | 3.06 s | 3.87 s | **4.82 s** |

**Finding: degenerate chain.** With v1.3, **Corvan + Tavi + Hobb taunt can hold one target for about 6.2 s**, over the M2-26 4.5 s continuous cap; adding Hobb R puts a Handicap and a Lock between the two Binds, so the cage dodges Bind DR and the stretch reaches **7.7 s** (8.3 s with Ivo R). It does **not** trip the M2-26c gate, because that gate counts Lock-only stretches (the Lock part here is 0.8 s), and rule 4 caps only Locks. M2-26c-W reports Lock ∪ taunt, so today **nobody measures Bind stretches**. In v1.1 the triple was 3.7 s; v1.2 already crossed 4.5 s (4.8 s).

Bound units can still act (a caged target can cast; a chained pair can fight each other), so this is a "can't leave" window rather than a stun, and the chain needs a second enemy near the first. It is still the longest no-escape window in the game.

Options (Anh's call; none changes a duration):

1. **Watch only** (consistent with R8-3): extend M2-26c-W(b) to report **Lock ∪ Bind ∪ taunt** stretches per target, with the share over 4.5 s. Lowest cost; the lab shows how often the AI actually lines it up.
2. **Engine, shared DR:** make Bind and taunt share one DR count (both are "can't leave" effects). The triple becomes 3.20 + 1.68 + 0.64 = 5.5 s and the Hobb R ordering 3.20 + 0.91 + 0.80 + 1.18 = 6.1 s. Still over 4.5 s, so not enough on its own.
3. **AI, rule 4 extension:** no third **hold** (Lock, Bind or taunt) on the same target inside 5.0 s, with the rule-4 exceptions. Chain + taunt = 4.5 s, then a forced 0.5 s gap before anything else can land. It keeps every two-piece combo and is the only option here that holds the 4.5 s line.

My recommendation: option 1 now (it costs nothing and gives the evidence), with option 3 ready if the extended report shows stretches over 4.5 s in more than about 2% of games (the M2-26c threshold for 3.0 s Lock stretches). Teodric's taunt + disarm window (walk-only for up to 1.3 s, then disarmed 1.68 s after Handicap DR) stays in the existing watch.

---

## 6. Self-critique

**Dominant strategy: "Seawall and walk."** Ostra R + Fenwick R + Garrow R on one team could make Poke's whole toolkit fail for 3 s at a time while Balanced or Dive simply walks in. If Poke falls under 45%, the triangle loses a corner and Peel beats Dive unchecked. *Fixed in the design:* Ostra's dome cuts only damage from **outside**, is **fixed in place** (not a moving aura), and is 20%, not 30%. Fenwick's curtain is 4 tiles for 3 s and blocks **only lines, missiles and ranged autos**, so circle and mortar casters (Isra Q / R, Sedge, Mirren, Calder, Saelo R) still work through it. Garrow and Ostra have no Lock, so Poke's own CC still lands. Fenwick is in the last batch, so the lab measures Ostra + Garrow first. *Watch:* Poke under 45% against the field, or the Ostra + Fenwick pair over 60%. *Next lever:* curtain 3.0 → 2.0 s, then dome 20% → 15%.

**Exploits (and fixes):**
1. **Ballast against displacement kits.** *Resolved by Anh's ruling (a):* Ballast is on only while Breach is moving (4 ticks), so Rhedan's pull, Helvar's knockback, Ves's drift and Ivo's swap all work on Garrow the rest of the time. It no longer counters any kit; it only stops a knockback from cancelling his charge mid-run. Ivo's Turncoat is a legal target (no gate-3 change). Index unchanged by the ruling at 109 (passives aren't counted); 121.5 after v1.3's doubled R slow (§5.5). *Watch:* Garrow's win rate (dropping under 45% after losing always-on Ballast).
2. **Handicap lockdown (taunt or silence + disarm).** A taunted unit can't cast and a disarmed one can't auto, so together they make a Lock that isn't counted as one and slips past rule 4. *Anh's ruling (d):* **watch item only, no AI rule** (consistent with R8-3). Taunt and disarm share the Handicap DR, so the second one lands at ×0.70; Teodric's disarms are 1.0 and 2.4 s (v1.3). The extended M2-26c-W report counts these windows (§5.4). *First fallback fix if the report shows a problem:* shorten R Corrode's disarm **2.4 → 1.6 s** (the v1.2 value) before adding any rule. With v1.3, a taunted unit hit by Corrode can only walk for up to 1.3 s (the taunt) and is disarmed for 1.68 s after DR (§5.6).
3. **Quill's phase.** Being untargetable and immune to disables for 1.2 s could dodge every P1a interrupt and every targeted save-deny. *Fix:* area shapes still damage her, she can't move or auto while phased, and she ends in place and committed. (v4.1 had no AoE exception.)
4. **Corvan's mirror loop.** Two chained units both taking AoE could mirror each other's damage forever. *Fix:* mirror damage never mirrors again, can't crit and isn't an on-hit.
5. **Tarq wall-jumping.** A 5-tile leap over pillars would be an uncatchable escape. *Fix:* the leap is a streak, so pillars and enemy sanctuary stop it (§6.8).
6. **Tavi's cage + Saelo's time-stop.** Caged and frozen means no counterplay for about 3 s (2.4 s cage after v1.3). *Fix:* the existing rules are enough. The cage is a Bind (its own DR), the time-stop is a Lock (rule 4 and the budget), and Tavi's tether keeps her in reach.
7. **Yarrow amp stacking.** Gleaning (+12%), Mirren's Kiln-Cured (+12%) and Mott-style amps all multiply at step 3. *Fix:* +12% is the same size as Mirren's, and the combined peak of about +25% on a hexed, taunted target is in line with Kerrig's finisher. *Watch:* Yarrow over 55%.

**Boredom point.** Seven of the ten new kits have no hard CC, and slows don't stack (only the strongest counts), so a fight full of slows could read as mush. *Fixed:* every new kit has one distinct, visible verb instead: charge-and-scatter (Garrow), disarm (Teodric), chain (Corvan), reed wall (Fenwick), salt ring and cage (Tavi), blink-blind-whirl (Quill), leap (Tarq), harvest steroid (Yarrow), gale vortex (Ves) and seawall dome (Ostra). Each one is also a combo partner (see the §3 hooks). Highlights shift from "stun, then burst" toward "group, then pay off", while the F2-countable hard CC still comes from the existing kits.

**Onboarding gap.** 30 champions and new words (disarm, blind, drift, phased, cage, chain, curtain, Lit, Ballast) in a game the player mostly watches. *Fixed:* only **three** primitives are truly new (Quill's phase, Ves's drift and Fenwick's projectile curtain). The rest reuse existing ones: the cage is a leash with a fixed anchor, the chain is a mutual leash, disarm and blind are already in §6.5, and the knock-aside is a knockback. Each kit has a one-line hook (§2.1) for tooltips. *Still open:* the career side (GD-15) shouldn't unlock all 30 at once. I recommend the starting roster gives each player 2–3 mains per Position and the rest unlock through play. That's a GD-15 decision, not this proposal's.

**What I changed while modelling (v1.0, before the v1.2 / v1.3 ult-CC changes):** Tavi's index 118 → 108 (W field 3.0 → 1.5 s, cage 1.5 → 1.2 s). Ves 115 → 102 (R 2.5 → 2.0 s, radius 3.6 → 3.2, heal cut). Fenwick 76 → 94 (more Q and W damage, and the Q slow on every hit). Ostra's dmg 289 → 302 (Q). Corvan and Teodric damage raised toward the fighter band. Garrow's W taunt removed (it would have added F2 weight 0.5), and his R given the ally haste instead. Quill's R made vulnerable to AoE.

---

## 7. Proposed build order (gated on the Wave-1 reruns)

**Gate 0 (before any Wave-2 build):** the Wave-1 lab reruns land (F1–F4 with casts on, interrupts per Reflexes band, archetype win rates against the field, and per-champion win rates on the full 20 with anything outside 45–55% flagged), and any Wave-1 knob fixes are folded into the spec. If the Wave-1 kits come in over or under budget, re-base the Wave-2 numbers first.

| Batch | Champions | Why first / why here | Engine cost |
|---|---|---|---|
| **2a** | **Ostra, Garrow, Tarq** | The three biggest Balanced and Dive fixes: the dome and second support tank, the lane-opening tank, and the diving marksman. Zero Locks. Mostly existing primitives. | Ostra: an outside-source DR check and an ally-dash. Garrow: a displacement-immunity flag scoped to the Breach run, a knock-aside and an ally haste. Tarq: streaks only. |
| **2b** | **Corvan, Quill, Yarrow, Teodric** | The next Balanced and Dive bodies (jungle fighter, second assassin) and the two cheap carry-side kits. | Corvan: mutual leash + mirror (new). Quill: phased state (new). Yarrow and Teodric: a conditional amp and AS modifiers (these exist since Pell). |
| **2c** | **Tavi, Ves, Fenwick** | The highest balance risk against Poke, and the new primitives. Balance them against a pool of 27. | Tavi: persistent ground fields, the tether, a fixed-anchor leash. Ves: drift. Fenwick: a projectile-blocking curtain (new geometry). |

The order inside each batch is the Engineer's call. A kit joins the lab only once its §9.4.1.5 row, its M2-25 coverage and an M2-38-style fixture exist (the same rule as Wave 1). Each batch is gated on a 200-game role-random lab run on the pool so far.

**Career draft note.** At 30 champions the career draft should be **6 bans + 10 picks** (16 of 30 used, 14 left in the pool). I recommended switching at about 24, so in practice the switch comes when batch 2b lands (20 + 3 + 4 = 27). Mastery (§8.3), the GD-15 opening roster and the §14 UI pool still list 14 and need extending to 30 under GD-15. This proposal changes none of that.

---

## 8. Lab ask (approved; runs after the Wave-1 reruns)

For each batch: a 200-game role-random draft (R7-11), side-swapped, split by mirrored-Position count. Report F1–F4 medians; archetype results against the field and head-to-head; per-champion win rates (flag anything outside 45–55%); the M2-26c-W report, extended to Ostra's taunt and to Handicap-lockdown windows; Lock-budget overruns (must stay 0); peak AS per game (watch for > 2.0); and **Poke's win rate with and without Fenwick or Ostra on the other team**. Pair watches: Ostra + Fenwick (> 60%), Hobb + Tavi, Hobb + Ves, Wenna + Yarrow.

---

## 9. Rulings (approved by Anh 30 Nov 2026; they become R9 when merged into the spec)

- **W2-0 Ult CC durations (v1.3, Anh: doubled vs v1.1).** Raw durations before DR: Garrow R slow 3.0 s; Teodric R disarm 2.4 s; Corvan R chain 3.2 s (single-target root 1.6 s), CD 60 s; Tavi R cage 2.4 s, CD 70 s; Ves R field 4.0 s with 8 pulses of `7 + 3.5% POW`; Ostra R slow 3.0 s. No trims applied. The §5.5 compensations and the §5.6 chain options are suggestions, not rulings.

- **W2-1 Ballast scope.** Garrow ignores displacements only while Breach is moving; otherwise he is displaced normally. Turncoat is a legal target on him; a swap that resolves mid-run does nothing, and the root still applies.
- **W2-2 Phased (Quill R).** Untargetable, immune to new disables and displacements, still hit by area shapes; she can't move or auto.
- **W2-3 Fixed-anchor leash (Tavi R).** The §6.5 leash with its anchor at a point and radius 2.8; it ends with the field.
- **W2-4 Mutual leash and mirror (Corvan R).** Pull both toward the midpoint past 2.0. Mirror 10%, with no mitigation, no crit and no re-mirror; it breaks sleep.
- **W2-5 Drift (Ves R).** A Handicap: an added Motor velocity of 1.0 tile/s toward the centre. Not a displacement, doesn't cancel casts, and Spellward blocks it.
- **W2-6 Projectile curtain (Fenwick R).** Enemy lines stop at it, and enemy targeted missiles and ranged autos that cross it are absorbed. Nothing else is blocked.
- **W2-7 Outside-source DR (Ostra's passive and R).** Distance, or inside versus outside, is checked from the source's position when the damage applies.
- **W2-8 AS and MS stacking.** AS bonuses and reductions add, then multiply stat AS (floor 0.5×). MS bonuses add, then the strongest slow multiplies.
- **W2-9 Classifier.** Garrow and Ostra = tank; Teodric and Corvan = fighter; Quill = assassin; Fenwick = mage (utility); Tavi = mage (hybrid); Tarq and Yarrow = marksman; Ves = enchanter.

---

## 10. Anh's answers (30 Nov 2026)

1. **Approve the ten?** Yes, all ten, with the game-design recommendations.
2. **Fenwick's Reed Curtain:** keep the shot-blocking curtain.
3. **Two anti-Poke tools in one wave:** keep both; Fenwick is built last (batch 2c) so the lab measures Ostra first.
4. **Tarq dives:** approved.
5. **Garrow's Ballast:** immune to pulls, knockbacks and swaps **only while charging** (the Breach run); displaceable normally otherwise. Index rechecked: 109, unchanged (W2-1, §3.1).
6. **Taunt or silence + disarm:** watch item only; extend the M2-26c-W report; no AI rule. (v1.3: first fallback fix is Teodric R disarm 2.4 → 1.6 s.)
7. **Reusing four v4.1 bench designs** (Teodric, Corvan, Quill, Ves): approved.
8. **Build order:** 2a Ostra, Garrow, Tarq; 2b Corvan, Quill, Yarrow, Teodric; 2c Tavi, Ves, Fenwick. Stands, gated on the Wave-1 lab reruns.
9. **Art brief:** written as `gdd/lanebound-wave2-art-brief.md` (markdown only, per Anh), for Anh only.
10. **Longer ult CC:** v1.2 (+~40%) superseded by **v1.3, "Lengthen double"**: every ult CC doubled vs v1.1 (numbers in W2-0), v1.2 cooldowns kept, v1.2 trims not taken. Open: the §5.5 non-duration compensations, and whether the §5.6 Bind chain (6.2 s held on one target) stays a watch item.
