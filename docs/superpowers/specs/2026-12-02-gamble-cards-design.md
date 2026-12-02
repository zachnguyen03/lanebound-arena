# Gamble cards (Manager) — design

Date: 2026-12-02. Scope: Manager game only (`apps/manager`, shared `sim/`). Career (`apps/career`, `packages/career`, `arena-manifest.json`) is out of scope and must not be touched.

## Intent

Some tactic cards should be high risk, high reward: one hard objective that the holder must achieve alone, a reward big enough to swing the match (for example +100% attack speed and +100% attack damage for the rest of the game), and a real chance of losing the gamble. Today's 51 cards all give small, short buffs (+2–15% for 45 s). The gamble cards add drama and a real loadout decision.

## Goals

- 8 gamble cards in the live Manager, replacing 8 of the weakest-measured cards (the 8 weakest by `CARD_STATS`, except Island Lord stays so Top keeps one normal role card; Bounty Hunter, the 9th weakest, goes instead).
- 3 new champion stats for cards to change: attack (`atk`), attack speed (`as`), crit chance (`crit`). Crit can also apply to skill damage.
- Every gamble can visibly fail: a deadline, or a penalty.
- The AI and the fast engine can value the new cards.

## Non-goals

- Career game (separate card set). No new card art (Manager uses generic icons: `art` + `sky`).
- No change to champion base stats or to how existing cards behave.

## Anti-goals

- A gamble card that almost always fires (it is then just a strong card) or never fires (dead slot). Target fire rate roughly 15–40%.
- Breaking old saves that reference a removed card id.

## The 8 cards (Common values)

Each replaces a card id in place, inheriting its ownership slot (role card / trait card / attribute list position) and its `art`/`sky`. Base cost 3 for all gamble cards, so the 6-Focus budget fits at most two.

| New card | Replaces (measured win gain) | Ownership slot inherited | Objective (holder only) | Reward (rest of match) | Risk |
|---|---|---|---|---|---|
| Lone Wolf | spoils-of-war (1.2%) | trait Aggressive; attr aggression | Solo kill (no assists on the kill) before 1:00 | holder `as` +100% | fails at 1:00 |
| Untouchable | stubborn (1.1%) | Top role card | 3 kills before the holder's first death | holder `atk` +100% | fails on first death |
| Clean Sweep | blood-in-the-water (0.8%) | trait Hot-headed; attr aggression | 4 takedowns (kills + assists) in one teamfight | holder `crit` +40%, skills can crit | none beyond the slot |
| Glass Cannon | last-stand (1.4%) | attr positioning | 5 kills | holder `atk` +100%, `as` +100% | holder max HP −30% from 0:00, met or not |
| Duelist's Wager | long-game (1.3%) | trait Professional; attr resilience | Win the holder's first duel | holder `atk` +100% | lose the duel: holder respawn +8 s for the game |
| Bounty on Your Head | bounty-hunter (1.5%) | Jungle role card | Holder never dies before 2:00 | holder `as` +100%, `crit` +50% | each holder death before 2:00 gives the enemy +1 score |
| Kingslayer | hypercarry (0.5%) | Carry role card | Holder kills the enemy ADC 3 times | holder `as` +60%; enemy ADC `as` −30% | none beyond the slot |
| Gatekeeper | press-the-claim (1.0%) | trait Team player; attr teamwork | Holder wins back a contested point alone (see definition) | holder `atk` +50%, `crit` +25%, skills can crit | none beyond the slot |

Definitions:
- **Solo kill**: holder lands the killing blow and the death event lists no assists.
- **Duel**: the first death involving the holder (as killer or victim) where neither side had an assist. Holder killed the enemy = won; holder died = lost. Resolves once.
- **One teamfight**: the existing `evaluateFight` edge used by `tf_*` triggers; count holder kills + assists between fight start and end.
- **Solo capture** (Gatekeeper): on a `point_capture` for our team, the holder is the only ally inside the point radius, and an enemy stood inside that point at some moment in the previous 10 s (the holder killed or pushed them off, then finished the capture). A point with both teams on it is frozen (`sim/objectives.ts`), so "enemy inside at the capture tick" would almost never happen. Needs per-point last-enemy-presence time in the card runtime.

## Decisions after builder review (my calls; the user can override)

- **Replacement list** follows `CARD_STATS` (weakest by measured win gain), not art, since Manager cards have no painted art.
- **Tuning**: objective thresholds (kill counts, takedown counts) and deadlines may move to land the fire rate; the objective type, the "holder alone" nature and a big reward (at least +50% on a main stat) stay. Bounty on Your Head moved from 3:00 to 2:00 because games average 3:18 and a 3:00 payoff lands as the game ends.
- **Ship bar**: fire rate 15–40% and win gain above 0 at Common, both measured by `card-fit.mjs`.
- **Measurement**: one `CARD_STATS` row per card, as today. Role cards are measured on their role's holder; trait/attribute cards on Mid (the harness default). Ceiling: a card's odds differ by holder role; per-role rows later if the AI's choices look wrong.

## Approaches considered

1. **Extend the existing card runtime (chosen).** Add triggers in `holds()`/`scan()`, stats in `apply()`, a `fail` block and a `by` deadline on the card. Reuses the event scan, fire/apply loop, rules-text generator and measurement harness. Smallest change; matches how wave-2 was added.
2. Separate "quest" system beside cards. Cleaner separation, but duplicates trigger scanning, loadout rules and UI text. Rejected: two systems for one concept.
3. Express gambles with existing triggers only (`kills`, `alive`). No engine work, but cannot express solo kill, duel, one-fight takedowns or solo capture, and no fail state. Rejected: loses the "individually difficult" part.

## Engine changes (sim)

- **New card stats** (`CardEffect.stat`): `atk`, `as` (multipliers 1 + v, owner or a slot), `crit` (additive chance), `skill_crit` (flag: the unit's skill hits roll crit), `max_hp` (multiplier). Applied wherever stats are recomputed on level-up so they persist across levels (`sim/simulate.ts` stat rebuild), not just at fire time. Crit cap stays `CRIT_CAP` 0.8; crit damage stays `CRIT_MULT` 1.75.
- **Skill crit**: only units with `skill_crit` roll crit on skill damage, using their crit chance. Champions without the card keep today's behaviour exactly (my call: keeps all current balance and measurements valid).
- **Slot-targeted stat effect**: Kingslayer's enemy-ADC debuff uses `target: 'enemy'` plus `slot: 'adc'`.
- **New triggers**: `solo_kill` (with `t` deadline), `kills_before_death` (n), `fight_takedowns` (n in one fight), `duel_won`, `slot_kills` (holder kills enemy `slot` n times), `solo_capture`, `start` (fires at tick 1, for Glass Cannon's penalty).
- **Deadline and fail**: optional `by` (seconds) on a card trigger; optional `fail: { on, effects }` on the card. A card whose `by` passes unfired, or whose fail condition happens first, is closed: it can no longer fire and emits `card_fail`. Fail conditions needed: `deadline`, `holder_death` (Untouchable), `duel_lost`. Bounty on Your Head's per-death enemy score is a `repeat` fail effect active until 2:00.
- **Rarity**: reward values are fixed (not scaled by rarity), like `score` today. Rarity still sets the card's rest and +1 Focus cost at Epic, capped at 3 (my call: +160% attack speed at Epic would break fights).

## Manager changes

- `apps/manager/js/cards.js`: replace the 8 entries with new ids (see Saves), update `ROLE_CARDS`, `TRAIT_CARD`, `ATTR_CARDS` references, add a `gamble: true` flag and the `art`/`sky` of the card replaced. Add `whenText`/`effText` cases for every new trigger and stat, plus fail text ("Fails if …").
- New ids (`lone-wolf`, `untouchable`, `clean-sweep`, `glass-cannon`, `duelists-wager`, `bounty-on-your-head`, `kingslayer`, `gatekeeper`).
- **Saves**: stored loadouts / series `used` lists / rest maps may hold old ids. Map each old id to its replacement on load (one table), and ignore any unknown id instead of crashing.
- **Measurement**: run `apps/manager/test/card-fit.mjs` for the 8 new cards and fill `CARD_STATS` with measured fire rate and win gain, so `fastsim.js` and `bestLoadout` value them. Until measured, `CARD_STATS` has no row (the wave-2 rule: do not invent numbers).
- UI: the existing card view shows `when`/`then`; add a small "Gamble" label and the fail line. Live feed shows `card_fail` like `card_fire`.

## Tests

- Sim unit tests per new trigger and stat (fires / fails at the right tick), following `tests/wave2-cards.test.ts`.
- Manager test that every card id referenced by ownership tables exists and every card renders non-empty rules text (extend `apps/manager/test/cards.test.mjs`).
- Determinism: same seed and inputs give the same summary.

## Left to the builder

- Exact detection code for solo capture (event payload vs position check at the capture tick).
- Where in the damage path skill crit is rolled, as long as autos keep their current roll.
- Exact numbers after measurement, within the intent: fire rate about 15–40%, reward large when it lands.
