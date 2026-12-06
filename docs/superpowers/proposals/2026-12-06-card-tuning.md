# Tactic card tuning proposal — all cards

Date: 2026-12-06. Status: proposal for review; no implementation yet.
Scope: Manager tactic cards (`apps/manager/js/cards.js`) and the existing shared
card runtime in `sim/cards.ts`. This pass does **not** need a new trigger or
effect type. It uses the existing `by` deadline, repeat cards, `contest`,
`next_score`, `tick_rate`, marks, slot-targeted stats and gamble fail effects.

## Direction

1. **Stronger with slightly harder objectives.** Non-gamble cards gain roughly
   1.5–2.5× more total effect and, where useful, a deadline (`by`). Thresholds
   move up by one, time gates move later, or a passive trigger becomes an active
   hold/streak trigger. Gambles keep their high-variance shape: slightly harder
   or more specific objectives, much larger fixed rewards, and explicit fail
   consequences.
2. **Diversify triggered effects.** Every card keeps its identity, but no card is
   only a damage buff. The pass spreads the effects across damage, durability,
   cooldown, movement, capture, zone ticks, shields, execute, lifesteal,
   cooldown refund, tenacity, XP, respawn pressure and score bonuses.
3. **Signature cards become true payoff cards.** The four award cards are given
   tournament-winning power without becoming generic damage-only buffs. Their
   objectives are also tightened.

Values below are Common/base card values. Epic continues to use the existing
1.6× rarity multiplier, except fixed `score`, gambles and Signature cards.
Signature values are the final values, not values that are additionally scaled.
Do not invent new `CARD_STATS` numbers; after implementation, remeasure changed
cards with `apps/manager/test/card-fit.mjs` and update the measured rows.

## Proposed catalog

### Role cards

| Card | Proposed WHEN (harder) | Proposed THEN (stronger / diversified) |
|---|---|---|
| Island Lord | Holder has not died by **0:45**. | Holder **+20% damage**, takes **20% less damage**, and has **40% shorter CC** for **75 s**. |
| Untouchable *(gamble)* | Holder reaches **3 kills before dying, by 2:30**. Fails on holder death. | Holder gets **+200% attack damage**, **+100% attack speed** and **+30% max HP** for the rest of the match. |
| Clear Speed | We make the first capture **by 0:45**. | Team gets **+100% capture speed**, **18% faster zone ticks**, **+20% move speed** and **+8% damage** for **60 s**. |
| Bounty on Your Head *(gamble)* | Holder gets **3 kills before dying, by 1:45**. Each holder death before 1:45 gives the enemy **+1 point**. | Holder gets **+180% attack speed**, **+80% crit chance**, skills can crit and **+25% move speed** for the rest of the match. |
| Triple Threat | Holder reaches **4 kills by 2:00**. | Holder gets **+40% damage**, **+25% cooldown recovery** and **30% cooldown refund on takedowns** for **75 s**. |
| Called Shot | We hold majority for **15 s**. | Team switches to an aggressive plan focused on the enemy ADC; team gets **+4% damage**, **+20% cooldown recovery** and **+35% capture speed** for **60 s**. |
| Kingslayer *(gamble)* | Holder kills the enemy ADC **3 times by 3:00**. | Holder gets **+150% attack speed** and **+25% damage**; the enemy ADC gets **−55% attack speed** for the rest of the match. |
| Second Wind | Holder has died **3 times by 2:30**. | Team gets **12% faster respawns** for **45 s**, a **12% max-HP shield**, and the holder gets **+6% damage** for **75 s**. |
| Hold the Line *(repeat)* | The enemy has held majority/zone for **25 s straight**. | Team can capture through contest for **30 s**, gets **+45% capture speed** and takes **16% less damage** for **30 s**. |
| Peel | Our ADC has died **twice by 2:30**. | Team gets a **12% max-HP shield**; our ADC takes **35% less damage** and the team has **35% shorter CC** for **45 s**. |

### Trait / attribute cards

| Card | Proposed WHEN (harder) | Proposed THEN (stronger / diversified) |
|---|---|---|
| Lone Wolf *(gamble)* | Holder scores a **solo kill by 0:35**. Fails at 0:35. | Holder gets **+180% attack speed**, **+35% cooldown recovery** and **+25% move speed** for the rest of the match. |
| Shake It Off | Enemy draws first blood **by 1:00**. | Team gets **+14% damage**, takes **10% less damage** and gains **+15 XP per ally** for **60 s**. |
| Never Say Die | We trail by **7+ points by 2:30**. | Team gets **+12% damage**, takes **14% less damage** for **75 s**, and respawns **8% faster** for **45 s**. |
| Call It | We hold majority for **25 s**. | Team gets **+10% damage** and **+20% cooldown recovery** for **60 s**, and the next claim window scores **+1 extra point**. |
| Gatekeeper *(gamble)* | Holder makes a solo capture of a contested point **by 2:30**. | Holder gets **+120% attack damage**, **+50% crit chance** and skills can crit; team can capture through contest and gets **+50% capture speed** for **45 s**. |
| Clean Sweep *(gamble)* | Holder gets **5 takedowns in one teamfight by 3:00**. | Holder gets **+75% crit chance**, skills can crit, **15% execute threshold** and **25% lifesteal** for the rest of the match. |
| Dead Heat | Score is within **2 points at 2:15**. | Team gets **+9% damage**, **+25% capture speed** and **+8% move speed** for **75 s**. |
| Duelist's Wager *(gamble)* | Holder wins their first duel **by 2:30**. Losing the duel adds **+10 s respawn** and gives the enemy **+1 point**. | Holder gets **+200% attack damage** and **40% lifesteal** for the rest of the match. |
| Closing Argument | We lead by **7+ points by 2:30**. | Team scores **+1 point**, gets **+12% move speed** and **12% faster zone ticks** for **45 s**. |
| Glass Cannon *(gamble)* | Holder reaches **5 kills by 3:00**. Starts with **−40% max HP**. | Holder gets **+200% attack damage**, **+200% attack speed** and **+35% crit chance** for the rest of the match. |
| First Claim | We make the first capture **by 0:45**. | Team gets **+22% damage** and **+50% capture speed** for **60 s**; the next claim window scores **+1 extra point**. |
| Closing Time | We hold majority for **55 s**. | Team scores **+2 points**, zone ticks are **12% faster**, and team can capture through contest for **45 s**. |
| Can Opener | Enemy drafts **3+ Tanks**. | Team deals **+25% damage to Tanks** and has **+15% cooldown recovery** for **75 s**. |
| Mage Hunter | Enemy drafts **3+ Mages**. | Team takes **5% less damage**, has **40% shorter CC**, and deals **+25% damage to Mages** for **75 s**. |

### Personal cards

| Card | Proposed WHEN (harder) | Proposed THEN (stronger / diversified) |
|---|---|---|
| Executioner | Holder reaches **3 kills by 2:30**. | Holder executes enemies below **18% HP** and has **+20% cooldown recovery** for **75 s**. |
| Bloodthirst | Holder has died **3 times by 2:30**. | Holder heals **45%** of damage dealt, gets **+25% attack damage** and takes **8% less damage** for **75 s**. |
| Momentum | Holder is credited on our **first 2 takedowns by 1:15**. | Holder gets **50% cooldown refund on takedowns**, **+25% cooldown recovery** and **+15% move speed** for **60 s**. |
| Unshakeable | We trail by **6+ points by 2:30**. | Holder takes **28% less damage**, has **65% shorter CC** and **+15% move speed** for **75 s**. |
| Giant Slayer | Enemy drafts **2+ Tanks**. | Holder deals **+35% damage to Tanks** and executes enemies below **12% HP** for the rest of the match. |

### Wave-2 cards

| Card | Proposed WHEN (harder) | Proposed THEN (stronger / diversified) |
|---|---|---|
| Cold Water | Enemy reaches a **4-takedown streak by 2:30**. | Enemy deals **20% less damage** for **60 s** and respawns **30% slower** for **45 s**. |
| Dig In | We lose **3 teamfights in a row**. | Team takes **16% less damage** and gets **+35% capture speed** for **60 s**, plus a **12% max-HP shield**. |
| Late Bloom | Our team has fewer total levels at **2:15**. | Team gains **+45 XP per ally**, takes **16% less damage** and has **10% faster zone ticks** for **60 s**. |
| Clean Sheet | Holder has not died by **2:15**. | Holder gets **+50% damage**, **+25% crit chance** for **60 s**, plus a **12% max-HP shield**. |
| Pit Sitter | Holder has lived in our owned zone for **60 s total**. | Holder takes **30% less damage** for **60 s**; team gets **+45% capture speed** for **60 s** and can capture through contest for **30 s**. |
| Bell Lap | Score is within **1 point at 3:30**. | Team gets **+16% damage** and **+12% move speed** for **45 s**; the next claim window scores **+1 extra point**. |
| First In | Holder is credited on our **first 4 takedowns by 2:30**. | Holder gets **+40% damage**, **+20% cooldown recovery** and **+12% move speed** for **60 s**. |
| Blow for Blow | A drawn teamfight happens **by 3:00**. | Team gets **+14% damage** and **35% shorter CC** for **60 s**, plus a **12% max-HP shield**. |
| Shell Cracker | Our first teamfight after **1:15** starts against **3+ enemy Tanks**. | Team deals **+40% damage to Tanks** and has **+20% cooldown recovery** for **75 s**; team takes **18% less damage from enemies 5+ tiles away** for **60 s**. |
| Under the Arc | Our first teamfight starts after **1:15**. | Team takes **22% less damage from enemies 7+ tiles away** and has **40% shorter CC** for **60 s**, plus **+10% move speed**. |
| Flip the Pit | The enemy has held majority/zone for **40 s straight**. | Team gets **+120% capture speed** and **+12% damage** for **60 s**, and can capture through contest. |
| Old Grudge | An enemy reaches **4 kills by 3:00**. | We mark that enemy for **+75% damage from us** for **60 s**; team gets **+25% damage** and **+20% cooldown recovery** for **60 s**. |
| Bodyguard's Oath | Holder lands **3 peel saves**. | Our ADC takes **55% less damage** and team has **40% shorter CC** for **60 s**, plus a **15% max-HP shield**. |
| Not a Scratch | We win a teamfight with **3+ enemy deaths and none of ours by 3:30**. | Team gets **+25% damage**, takes **14% less damage** for **60 s**, and scores **+1 point**. |
| Tempo | Our median level reaches **6** while theirs is below 6. | Team gets **+16% damage**, **+14% move speed** for **60 s**, and **+25 XP per ally**. |
| Mixed Company | Our first teamfight after **1:45** starts with **5 different classes**. | Team gets **+18% damage**, takes **18% less damage** for **60 s**, and gains **+20 XP per ally**. |
| Backs to the Wall | Enemy reaches **12 points** while we have **5 or fewer**. | Enemy respawns **+5 s** for **60 s**; team takes **30% less damage** and gets **+40% capture speed** for **60 s**. |
| Highest Rung | Holder is highest level at **2:00**. | Holder gets **+55% damage** and **+25% crit chance** for **60 s**; team gains **+35 XP per ally**. |

### Signature / award cards

These should feel like a player’s career-defining payoff: larger personal stats,
a meaningful team effect, and a harder objective.

| Card | Proposed WHEN (harder) | Proposed THEN (much stronger) |
|---|---|---|
| Pillar of the Split | Holder joins a teamfight after **1:45**. | Holder gets **+80% damage**, takes **35% less damage** and gets **35% cooldown refund on takedowns** for **90 s**; team gets **+18% damage** for **90 s**. |
| Finals Poise | Enemy makes the first capture **by 1:30**. | Team gets **+45% damage**, takes **25% less damage** for **90 s**, and respawns **20% faster** for **60 s**. |
| Crown of the Split | We make the first capture **by 0:45**. | Team gets **+35% damage**, takes **20% less damage** and can capture through contest for **90 s**; the next claim window scores **+2 extra points**. |
| Convergence Crown | Score is within **1 point at 2:30**. | Team gets **+50% damage** and **+30% cooldown recovery** for **90 s**; enemy respawns are **60% slower** for **60 s**, and our next claim window scores **+1 extra point**. |

## Implementation notes

- Update `CARDS`, rules text, glossary and the `Wave-2` ownership lists in
  `apps/manager/js/cards.js`.
- Keep `RARITY.signature.mult = 1` and encode the Signature payoff directly in
  the card data so the table above is exactly what renders and what the sim uses.
- Do not add new trigger/effect types. Existing `by` works for gambles and
  closes an unfired card; it can also be used on ordinary cards to create a
  miss window.
- Keep existing card ids, ownership tables, save migration and loadout rules
  unchanged. Old saves and replays continue to resolve the same ids.
- Remeasure changed cards before finalizing `CARD_STATS`. The existing measured
  rows should not be hand-edited to imagined gains.

## Verification plan

1. Add/extend Manager card tests so every card renders valid WHEN/THEN text and
   every proposed effect is accepted by the sim spec.
2. Add focused sim tests for: `by` on ordinary cards, `next_score`, faster
   `tick_rate`, contest on non-Signature cards, and slot-targeted enemy debuffs.
3. Run the existing suites: `tests/wave2-cards.test.ts`,
   `tests/gamble-cards.test.ts`, `tests/exp-cards.test.ts`,
   `apps/manager/test/cards.test.mjs` and Manager card-stats tests.
4. Measure the changed cards in batches with `card-fit.mjs`; target fire-rate
   bands are:
   - ordinary objective/comeback cards: visible but not automatic;
   - gambles: roughly **15–40%** (revisit threshold only if the new objective
     drops below this band);
   - Signatures: high enough to matter, but their tightened timing should keep
     them from firing every match.
