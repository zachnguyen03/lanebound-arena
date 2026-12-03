# Class Momentum, Assassin Reset, Level-Gap Bounty: Design

## Why

ADC players have a much higher KDA than other roles. Measured over 240 full-engine games with even teams:

| Role | KDA | Deaths/min | Damage taken/min |
|---|---|---|---|
| ADC | 6.6 | 0.74 | 1219 |
| Mid | 2.9 | 1.40 | 2009 |
| Jungle | 2.6 | 1.47 | 2443 |
| Top | 2.2 | 1.48 | 2697 |

ADCs die about half as often as anyone else, and that is the main reason.

The user does **not** want to nerf ADCs. The goal is to let Top, Jungle and Mid champions snowball off kills.

Today kills barely snowball for anyone. Takedowns are worth about 115 XP per minute, against about 690 XP per minute from time alone. The only kill reward is the flat on-fire bonus: +5% damage at a 3-kill streak.

## Approach

There is one sensible way to build this: extend the existing milestones layer (`sim/milestones.ts`).

- **It is Manager-only.** Only Manager enables it, through `MatchConfig.milestones`, so Career is unaffected.
- **The engine hooks already exist.** Each unit carries multipliers that the engine already reads:

  | Multiplier | Where it is read |
  |---|---|
  | Damage dealt and taken | `combat.ts:533`, where `isAuto` tells autos from abilities |
  | Move speed | `motor.ts:113` |
  | Cooldown recovery | `cast.ts:1650` |

**Rejected:** adding these to the Manager's damage tuning layer. It cannot see kills or level up in mid-game.

## Design

### 1. Momentum (Fighter, Assassin, Mage)

- **Gaining stacks:** each takedown, kill or assist, gives +1 stack.
- **Losing stacks:** death clears all stacks.
- **No cap.** This is the user's decision. The bonuses add up linearly, except Fighter damage reduction, which multiplies so it never reaches 100% (also the user's decision).

| Class | Per stack |
|---|---|
| Fighter | +4% damage dealt; damage taken ×0.96 per stack, so n stacks means ×0.96ⁿ (10 stacks: −34%) |
| Assassin | +4% damage dealt, +4% move speed |
| Mage | +3% ability damage (not auto-attacks), cooldowns recover 3% faster |

- Momentum replaces on-fire for these three classes.
- Marksman, Tank and Enchanter keep the current on-fire bonus: +5% damage at a 3-kill streak. This is my call, so ADCs lose no power.
- The fast engine's spree and shutdown events and the shutdown bounty stay streak-based (3 kills), unchanged.

### 2. Assassin reset

When an Assassin is the killer or an assister on a takedown:
- The remaining Q and W cooldowns are halved.
- The R cooldown is untouched.

**Revised 2026-12-03 (user's decision).** The first build set Q/W to 0 and halved R, which pushed Assassin win rate from 52.8% to 69.4% over 240 games. Halving Q/W and leaving R measured about 58.5%. The user accepted that: the 55% line is a guide, not a gate.

### 3. Level-gap bounty

When the victim is above the killer's level, kill and assist XP rise by 40% for each level of gap, up to a cap of +120%. Each receiver's own level is compared with the victim's. The victim loses no XP. The numbers are my call and get tuned in step 4.

### 4. Afterwards

Each item below is its own step, so its result can be reported separately.

- Mirror momentum, the reset and the bounty in the fast engine (`apps/manager/js/fastsim.js`).
- Run the refit (`npm run manager:refit`).
- Update `ROLE_MEANS` and `ROLE_ADJ` (`engine.ts`).
- Re-measure KDA, deaths and kills per role.
- Report the maximum and 99th-percentile momentum stacks.

## Goals and non-goals

**Goal:** the KDA of Top, Mid and Jungle rises toward the ADC's.

**Goal:** a fed duelist is visibly dangerous.

**Non-goal:** any direct ADC nerf.

**Anti-goal:** one class dominating win rates. Check class win rates after the change. If a class lands above about 55%, retune its per-stack values.

## Left to the builder

- Event names for the UI and news (for example `momentum`).
- Showing the stack count in the match viewer.
