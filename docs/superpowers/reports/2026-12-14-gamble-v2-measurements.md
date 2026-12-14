# Gamble v2 measurements (2026-12-14)

Tool: `apps/manager/test/card-fit.mjs` (full engine, even teams, Common, card on one side, paired against `base`).
Main run: 1600 games per card. Variants: 800 games each (games 0-799, base paired on the same indices). Gain = change in the card side's win chance, 95% interval shown.

Method note: `card-fit.mjs` now also records `card_fail` events (4th element per game, `fail` column in the table). The engine emits gamble failures as `card_fail`, distinct from `card`, so the existing fire rate is not inflated. Fire and fail are per game (any event on the holder's side), so a repeat card such as Spell Thief can show both.

## Starting values

| Card | Fire | Fail | Win gain |
|---|---|---|---|
| Overclock (`cc_dealt` s 30) | 0% | 0% | -1.1 +- 2.3 |
| Rival's Claim | 38% | 39% | +1.6 +- 1.9 |
| Spell Thief (`ult_kill` s 3) | 29% | 57% | +0.8 +- 1.6 |
| Selfless Pact (n 5) | 18% | 80% | +1.2 +- 2.1 |
| Tilt-Proof | 50% | 50% | +4.0 +- 1.5 |
| Overload (`multi_ult` n 2, x 2) | 8% | 0% | -1.1 +- 1.7 |

## Variants (800 games)

| Card | Value | Fire | Fail | Win gain |
|---|---|---|---|---|
| Overclock s | 5 (extra) | 34% | 0% | +0.1 +- 3.4 |
| | 10 (extra) | 4% | 0% | +0.5 +- 3.3 |
| | 20 | 0% | 0% | +0.4 +- 3.3 |
| | 30 (current, 1600 games) | 0% | 0% | -1.1 +- 2.3 |
| | 40 | 0% | 0% | +0.4 +- 3.3 |
| Selfless Pact n | 4 | 25% | 74% | +3.5 +- 2.9 |
| | 5 (current, 1600 games) | 18% | 80% | +1.2 +- 2.1 |
| Spell Thief s | 2 | 21% | 66% | +1.6 +- 2.1 |
| | 3 (current, 1600 games) | 29% | 57% | +0.8 +- 1.6 |
| | 5 | 40% | 50% | +1.9 +- 2.4 |

## Flags (outside 15-40% fire, not retuned)

- Overclock 0%: the 30 s CC total is unreachable (also 20 and 40). The trigger works (s 3 fired in 27 of 60 games); s 5 gives about 34%. Its gain is within noise at every value (with a 0% fire rate in most variants the upfront -15% ability damage never lifts, yet the gain is still noise-level, so the penalty's cost is not resolved at this sample size).
- Rival's Claim now 38% (inside the band; the earlier 77% counted the enemy jungler's transferred-claim fire, see Notes). It fails in 39% of games.
- Tilt-Proof 50%: high. It has the only clearly positive gain (+4.0).
- Overload 8%: low, as expected (`multi_ult` x:2 rarely fires for Mid holders). Its gain is -1.1 from the upfront R cooldown penalty.
- Selfless Pact 18% and Spell Thief 29% are inside the band. Selfless Pact fails in 80% of games.

All gains except Tilt-Proof are within about 1 interval of zero, so differences between variants are mostly noise at 800 games (+-3).

## Notes

- `SPELL_THIEF_BLOCK` (`sim/spell_thief_block.ts`) is empty: all 30 Ultimates pass.
- Overload is inert on mirren, ivo, corvan, yarrow and wenna (`OVERLOAD_INELIGIBLE`, excluded from offers).
- Engine bug found and fixed to measure Selfless Pact: echo/recast `cast_start`/`cast_end` emitted `target_id: undefined` for ground-targeted recasts, which made `digestEvents` throw ("unsupported canonical value"). Fix in `sim/simulate.ts`: omit the key when there is no target. This only changes games that previously crashed.
- Probe fix (final review): `card-fit.mjs` counted `card`/`card_fail` events of either side. Rival's Claim transfers to the enemy jungler, whose fire was counted as the holder's (40-game recheck: any-side 0.80, holder-side 0.35). The probe now filters on `e.side` = the holder's side. Rival's Claim and base were re-run on 1600 paired games: fire 38%, fail 39%, gain +1.6 +- 1.9 (fire changed from 77%; fail and gain unchanged). `CARD_STATS` updated to 0.38.
- Other measured cards: 80-game side check over Overclock, Spell Thief, Selfless Pact, Tilt-Proof and Overload found 0 `card`/`card_fail` events on the non-holder side. Rival's Claim was the only one (33 of 96). The other rows were not affected, so they were not re-run.

## Overclock revision (2026-12-14)

After the Top CC buff (92c83b9), the AI dwell fix (57ccaef) and the all-skill payoff (19e373c). 800 games per row (1600 for s 30), base paired on the same indices.

| Trigger s | Upfront | Fire | Win gain |
|---|---|---|---|
| 30 | -15% | 0% | -4.9 +- 2.2 |
| 5 | -15% | 46% | -2.3 +- 3.1 |
| 10 | -15% | 27% | -5.3 +- 3.0 |
| 5 | -5% | 47% | -0.5 +- 2.7 |
| 10 | -5% | 27% | -2.1 +- 2.6 |
| 5 | none | 46% | +0.4 +- 2.1 |
| 10 | none | 27% | -2.4 +- 1.8 |

User picked s 5, no upfront. CARD_STATS overclock = [0.46, 0.004, 0.004]. The s 10 / no-upfront row is unexplained (should be >= 0 if non-firing games matched base); unresolved at this sample size.
