# Gamble cards v2 (Manager) — design

Date: 2026-12-14. Branch: `preview/w1w2-cards`. Scope: Manager game only (`apps/manager`, shared `sim/`, `apps/watch` VFX). Career is out of scope and must not be touched.

Follows `2026-12-02-gamble-cards-design.md` (v1). Same framework (`gamble: true`, cost 3, `trigger` / `fail` / `upfront`, fixed rewards not scaled by rarity).

## Intent

The v1 gambles all pay out in plain stats (ATK / AS / crit). The user likes Duelist's Wager, Glass Cannon and Lone Wolf; the other five feel bland. What the user wants from a gamble:

- **The payoff, and how it changes the holder's play.** The reward should act on the holder's own champion (or, for Selfless Pact, flow from it) and be visible in the match.
- **Creative conditions**: specific, edge-case objectives, not "get N kills".
- **Creative payouts**: altering the Ultimate, buffing skills, swapping abilities — not just damage.

## Goals

- Replace the 5 bland gambles (Untouchable, Bounty on Your Head, Kingslayer, Gatekeeper, Clean Sweep) with 6 new ones. Keep Lone Wolf, Glass Cannon, Duelist's Wager unchanged. Result: 9 gamble cards.
- Every new card works on all 30 champions (generic kit fields: cooldowns, radius, CC duration, charges, the R itself). No per-champion code, except blocking Ultimates that cannot be stolen (Spell Thief).
- Every card can visibly fail (deadline, penalty, upfront cost, or reward transfer).
- Watch shows each card's trigger and payoff, like the other cards (`render-arena.ts`, `replay.ts`, TeamRail).
- Manager rules text generated from data, AI and fast engine can value the cards.

## Non-goals

- No change to the 3 kept gambles or to non-gamble cards.
- No new card art (generic `art` + `sky`).
- No champion base-stat changes.

## Anti-goals

- A gamble that almost always fires (just a strong card) or never fires (dead slot). Target fire rate roughly 15–40% (v1 bar).
- Vague conditions a viewer can't follow (the user rejected "last ally standing in a teamfight" as unclear).
- Breaking old saves that hold removed ids.
- A stolen Ultimate that crashes or misbehaves on the thief.

## Approaches

**Building the 5 simpler cards**: one sensible way — the existing card framework (new `CardTrigger.on` values and `CardEffect.stat` values in `sim/cards.ts`, handled in combat / cast / simulate, as Wild Cards 2.0 did).

**Spell Thief** (casting another champion's Ultimate). Two options considered:

- **A. True swap (picked by user).** For 60 s the holder's R slot *is* the victim's R. Route every R lookup (`KITS[u.champ].R`, about a dozen sites: `sim/cast.ts` `abilityOf`, AI cast policy, Echo Chamber, `simulate.ts` R handling, Watch VFX) through one helper that returns the stolen R when active. Matches the user's intent. Risk: Ultimates with bespoke logic (channels, decoys, pulse auras, transforms) may misbehave on another champion; test all 30 and block the ones that break.
- **B. Ghost cast.** Holder keeps own R; each own-R cast also fires the victim's R at the same point (reuse Echo Chamber path). Cheaper, but reads as an extra effect not a theft, and overlaps Echo Chamber. Rejected.

## The 6 cards (all cost 3, fixed rewards)

Numbers are starting points (user preference: show measured variants, user picks by feel; don't auto-retune).

| Card | Ownership slot | Condition (holder) | Payoff (rest of match unless stated) | Fail / risk |
|---|---|---|---|---|
| **Overclock** | Top role card (replaces Untouchable) | Land hard CC on enemy champions totalling 5 s (see Decisions; was 30 s, revised 2026-12-14) | Holder's Q, W and R: +50% to every number — damage, radius / area, every CC, slow and buff duration, heal and shield (not cooldowns) (revised 2026-12-14) | None (the −15% ability damage upfront was removed 2026-12-14) |
| **Rival's Claim** | Jungle role card (replaces Bounty on Your Head) | Kill the enemy jungler before the enemy jungler kills the holder | Q gains a 2nd charge (two back-to-back casts, shared cooldown refill); W cooldown resets on each takedown | Enemy jungler kills the holder first: the **enemy jungler** gets the payoff instead |
| **Spell Thief** | Carry role card (replaces Kingslayer) | Killing blow on an enemy champion within 3 s after that enemy's R cast starts (or while they channel it) | Holder's R becomes the victim's R for 60 s (cooldown refreshed on steal); repeat-steal while active refreshes the 60 s with the new victim | Not triggered by 2:00: holder's own R is locked (cannot cast) for 20 s |
| **Selfless Pact** | Team player trait (replaces Gatekeeper) | 5 assists with zero kills | Holder's shields and heals also apply to the lowest-HP ally (ratio) and holder's R casts a 2nd time on that ally's position | Holder gets a kill before 5 assists: card burns, holder −20% damage for 30 s |
| **Tilt Proof** | Hot-headed trait (replaces Clean Sweep) | At 1:30, holder's deaths > kills | On each respawn: R ready, skills have no cooldown for 4 s; holder's respawn time halved | At 1:30 deaths ≤ kills: card closes, nothing gained |
| **Overload** | `execution` and `decision` attribute pools (any role) | Land 2 Ultimates that each hit 2+ enemy champions (inert on Mirren, Ivo, Corvan, Yarrow, Wenna — see Decisions) | Holder's R adds a 1 s stun to every enemy hit; R cooldown −40% | Upfront: R cooldown +30% until it pays out |

### Ownership changes (`apps/manager/js/cards.js`)

- `ROLE_CARDS.Top`: `untouchable` → `overclock`; `Jungle`: `bounty-on-your-head` → `rivals-claim`; `Carry`: `kingslayer` → `spell-thief`.
- `TRAIT_CARD['Team player']`: `gatekeeper` → `selfless-pact`; `'Hot-headed'`: `clean-sweep` → `tilt-proof`.
- `ATTR_CARDS.execution` and `ATTR_CARDS.decision`: add `overload`.
- Delete the 5 old entries from `CARDS`, `CARD_STATS`, and sim trigger/effect code that only they use (`kills_before_death`, `slot_kills`, `solo_capture`, `fight_takedowns`, `alive`-as-gamble usage — keep any trigger still used by a non-gamble card, e.g. `alive` is used by Clean Sheet).

## Decisions (from the builder check, approved by user)

- **Spell Thief window**: the code's "casting" window is only the 0.15–0.6 s windup (one real channel, Pell), which would make the card ~never fire. Condition is widened to a killing blow within 3 s after the victim's R cast starts. The 3 s is a tuning knob (measure 2 / 3 / 5 s). Needs a per-unit "last R cast at" timestamp.
- **Overload ineligible champions**: Mirren, Ivo, Corvan (single-target R), Yarrow (self R), Wenna (ally R) can never hit 2+ enemies. Overload is never live on them. Players own cards, not champions, and the champion is chosen per match, so: (1) in the sim, Overload held by one of these champions is inert (no upfront cooldown penalty, never fires); (2) the AI loadout / pick logic should not pair Overload with these champions where it can see the pick; (3) card text says "Not for single-target / self / ally Ultimates". Keep the list derived from kit data (R shape) rather than hard-coded if practical.
- **Overclock CC** (builder's call, user accepted): counts hard CC only — every CC kind except slows. Each enemy champion hit counts separately (an AoE stun on 3 enemies for 1 s = 3 s). Duration counted after the target's tenacity (the real applied time). The payoff (revised 2026-12-14) scales every skill number by 1.5, slows included.
- **Selfless Pact 2nd R cast** (builder's call, user accepted): point/target-circle Rs recast centred on the lowest-HP ally; other shapes (line, cone, streak, dash) recast from the ally's position toward the holder's current target; self-buff and ally-target Rs apply to that ally instead; enemy-unit-target Rs (Mirren, Ivo, Corvan) target the enemy nearest that ally. This shares the R-casting refactor with the Spell Thief helper.
- **Rival's Claim transfer** (builder's call, user accepted): when the payoff goes to the enemy jungler, it is treated as the enemy team's card firing — `card_fire` with the enemy team, shown on their TeamRail, and it triggers our own Mirror Heist if held. Card runtime needs to support an effect landing on a unit of the other team.

## Constraints

- Card text always generated from data (`whenText` / `effText` / fail text cases in `cards.js`).
- `CARD_STATS`: no invented numbers. New cards have no row until measured with `apps/manager/test/card-fit.mjs` (v1 / wave-2 rule).
- Saves: `RENAMED_CARDS` (cards.js) maps old ids on load. Remap the 5 removed ids to their replacements (`untouchable`→`overclock`, `bounty-on-your-head`→`rivals-claim`, `kingslayer`→`spell-thief`, `gatekeeper`→`selfless-pact`, `clean-sweep`→`tilt-proof`), and update the existing v1 chain entries (`stubborn`, `bounty-hunter`, `hypercarry`, `press-the-claim`, `blood-in-the-water`) to point at the new ids.
- Existing tests referencing removed ids must be updated: `apps/manager/test/gamble-cards.test.mjs`, `card-stats.test.mjs`, `coach.test.mjs` (uses `clean-sweep`), and `apps/manager/js/ui/cards.js` (demo pool uses `bounty-on-your-head`).
- Games average ~3:18; deadlines at 1:30 / 2:00 leave time for the payoff to matter.

## Measurement & ship bar

- Run `card-fit.mjs` for each new card (role cards on their role's holder; trait/attribute cards on the harness default). Report fire rate, fail rate, win gain.
- For the main knobs, show the user 2–3 measured variants (e.g. Overclock 20 / 30 / 40 s CC; Selfless Pact 4 / 5 assists; Overload 2 Ults hitting 2+) and let them pick. Do not auto-retune to the 15–40% band; flag cards outside it.
- Spell Thief: a sim test that steals each of the 30 Ultimates and runs 60 s without throwing; any R that breaks goes on a block list (cannot be stolen; the kill still counts as fired, holder keeps own R — builder may propose alternative).

## Left to the builder

- Exact data shape of new triggers/effects (follow existing `CardTrigger` / `CardEffect` conventions).
- How "Q 2nd charge" is modelled in the cast/cooldown code.
- Selfless Pact shield/heal mirror ratio (start 100%) and how "lowest-HP ally" is chosen (ratio, alive, excluding holder).
- Watch VFX look for each card (consistent with existing card VFX style).
- AI cast policy for a stolen R (reuse the victim champion's policy where it is keyed by champ).
