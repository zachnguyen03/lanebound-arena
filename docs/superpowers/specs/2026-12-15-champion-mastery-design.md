# Champion mastery rework — design

Date: 2026-12-15 · Scope: Lanebound Manager (`apps/manager/js`), not Career.

## Why

After one season almost every player shows S mastery on most of their champions. Mastery stops meaning anything, and drafts (which rank champions by mastery) flatten out. Goal: mastery that behaves like the real thing — earned by grinding one champion, at a cost to the others, shaped by play style and by stage confidence.

## Current model (what goes wrong)

`p.prof[id]` is 0.6–1.2; `MASTERY()` shows S at ≥ 1.08 (`world.js:40`). The match engine maps it to 0–100 as `50 + (prof − 0.85) × 200`, so anything ≥ 1.10 is already saturated (`engine.ts:63`). Gains, all linear, none decay:

| Source | Gain | Where |
|---|---|---|
| Solo queue game | +0.006 | `soloq.js:494` |
| Tournament game | +0.004 | `calendar.js:699` |
| Weekly training focus | +0.01 + 0.003 × champion sessions | `club.js:136` |
| AI clubs: patch-buffed role champions | +0.004 / week each | `club.js:138` |
| Scrims: top 3 role champions | +0.006 / day | `scrims.js:23` |
| Dev lab program | flat, 2 weakest role champions | `devlab.js:121` |

Pros play ~600 solo queue games a year; 0.75 → S takes ~55 games. Solo queue picks the highest mastery plus 0.12 noise, so near-equal champions climb together. Cap (1.2) is above the S line, so every player can reach S on anything.

## Goals / non-goals

- Goal: after one season, an average pro has 0–1 S, 2–3 A, rest B/C; elite players 1–3 S.
- Goal: mastery is gained mostly in solo queue, with diminishing returns, and unplayed champions fade.
- Goal: a separate, fast-moving confidence from tournament results.
- Non-goal: age as a factor (user decision). Adaptability replaces it.
- Non-goal: changing the match engine's mastery mapping.
- Anti-goal: auto-tuning the numbers to the target. Numbers below are guides; the season sim reports measured variants and the user picks.

## Model

Per player: `prof[id]` (mastery), `conf[id]` (confidence), `peak[id]` (best mastery ever), `lastPlayed[id]` (day), `adaptability` (1–20).

1. **Ceiling.** Each player's mastery can't exceed `ceiling(p) = clamp(0.90 + (overall(p) − 50) × 0.0075, 0.90, 1.15)` (≈ 1.0 average pro, 1.15 elite; tuned from 0.00625 after measurement). It rises as the player improves.
2. **Grind (main source).** One game on a champion: `prof += 0.012 × (ceiling − prof) × adaptMult × styleMult × roleMult × extra`.
   - `adaptMult = 0.7 + adaptability / 33` (≈ 0.73 … 1.3).
   - `styleMult` = 1.15 if the champion fits the player's play style, else 0.9.
   - `roleMult` = 0.6 off-role, else 1.
   - `extra`: 1 for solo queue; 0.5 for tournament games and scrims; training-focus champion ×(1.25 + 0.05 × champion sessions) on solo queue games.
   - Every grind game would take `otherCost` off every other champion above its memory floor; tuned to 0 after measurement, so unplayed champions decline only through decay.
3. **Decay.** Weekly: a champion not played for 21+ days loses 0.015, never below its memory floor `min(0.90, max(0.80, peak − 0.15))` — so once-mastered champions stay around 0.90 and relearn fast. Champions below the floor never decay.
4. **Pool size.** A player holds `poolSize = 3 + floor(adaptability / 5)` (3–7) champions at A or better (≥ 0.98). Above that, the weakest extra ones decay at 3× the weekly rate regardless of play date.
5. **Play style.** Derived from attributes, the highest of:
   - `aggressive` = avg(aggression, aim, reflexes) → fits Assassin, Fighter
   - `controlled` = avg(decision, positioning, execution) → fits Mage, Marksman
   - `team` = avg(teamwork, resilience, decision) → fits Tank, Enchanter
   It applies `styleMult` above and adds +0.08 to the solo queue pick score of fitting champions, so a player's pool leans toward their style.
6. **Confidence.** Tournament win on a champion +0.02, loss −0.015; ×2 when the series stakes are playoff/final. Clamped to ±0.06. Fades ×0.9 weekly. The match and the draft use `prof + conf` (`effProf`). The draft's `formThreat` champion term reads `conf × 3` instead of raw win rate.
7. **Patch nerfs.** A nerfed champion loses `(prof − floor) × (0.20 − 0.12 × (adaptability − 1) / 19)` mastery (−20% … −8% of the gap) and 0.02 confidence.
8. **Adaptability.** 1–20 personality attribute, like `professionalism`: rolled around 10 (4–18) for new players, fixed for a career, not part of overall, shown on the profile.
9. **Removed / changed sources.** AI patch practice (`club.js:138`) removed — AI solo queue already favours buffed champions. Scrims and tournament games go through grind at ×0.5. Dev lab keeps its flat gain but can't exceed the ceiling. Generation clamps starting mastery (including amateur pocket picks) to the ceiling.

## Save migration

`SAVE_VERSION` 12 → 13: roll `adaptability`, set `conf = {}`, `lastPlayed = {}`, `peak = { ...prof }`, clamp every `prof` to the player's ceiling.

## Approaches considered

- **Tweak the flat numbers** (smaller gains, lower cap): cheapest, but nothing fades and every source still stacks — S returns over two or three seasons. Rejected.
- **Diminishing grind + decay + separate confidence (chosen):** one module owns all mastery math; every source routes through it.
- **Full XP/level system per champion:** more UI and save weight for no extra realism. Rejected.

## Left to the builder

Exact UI placement of confidence (an arrow or ± next to the mastery letter) and wording on the profile.
