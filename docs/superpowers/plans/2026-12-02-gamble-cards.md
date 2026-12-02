# Gamble Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 8 high-risk, high-reward tactic cards to the Manager game, replacing 8 weak cards, with new attack / attack-speed / crit card stats.

**Architecture:** Extend the existing card runtime in `sim/cards.ts` (new stats in `apply()`, new triggers in `scan()`/`holds()`, plus a deadline, a fail block and up-front effects on `CardSpec`). Then swap the 8 card definitions in `apps/manager/js/cards.js`, wire text, events, UI and a save migration, and finally measure the cards with `card-fit.mjs` and tune them.

**Tech Stack:** TypeScript sim (vitest), plain-JS Manager (`tsx` assert scripts).

**Spec:** `docs/superpowers/specs/2026-12-02-gamble-cards-design.md`

## Global Constraints

- Manager only. Do not touch `apps/career`, `packages/career` or `packages/career/data/arena-manifest.json`.
- Units without a gamble effect must behave exactly as today: same RNG draws, same damage. Existing card tests and `npm test` stay green.
- Crit cap stays `CRIT_CAP` 0.8, crit damage stays `CRIT_MULT` 1.75.
- Gamble rewards are fixed and are not scaled by rarity. Gamble base cost is 3.
- New card ids: `lone-wolf`, `untouchable`, `clean-sweep`, `glass-cannon`, `duelists-wager`, `bounty-on-your-head`, `kingslayer`, `gatekeeper`.
- Removed ids and their replacements: `spoils-of-war`→`lone-wolf`, `stubborn`→`untouchable`, `blood-in-the-water`→`clean-sweep`, `last-stand`→`glass-cannon`, `long-game`→`duelists-wager`, `bounty-hunter`→`bounty-on-your-head`, `hypercarry`→`kingslayer`, `press-the-claim`→`gatekeeper`.
- Ship bar per card: fire rate 15–40% and win gain above 0 at Common, measured by `card-fit.mjs`. Thresholds and deadlines may be tuned; the objective type and a reward of at least +50% on a main stat may not.
- Commits use author `alan.anh <alan.anh@dabeeo.com>` and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Level-up during an active stat buff: `applyChampStats` rebuilds `u.stats`, so a +100% `atk` reward must survive every level-up (Task 1 test `stat buffs survive level-up`).
2. Glass Cannon's −30% max HP at 0:00 must scale current HP too, so the unit doesn't start above max (Task 1 test `max_hp scales hp`).
3. Old saves holding a removed id in `t.rest` or a series' `cards` list must load and render (`matchday.js` resting-cards line), not crash on `CARDS[id].name` (Task 3 test `v6 save migrates`).
4. A deadline card must neither fire after its deadline nor count as fired in `card-fit` when it fails (Task 2 test `deadline closes card`; Task 4 uses only `type === 'card'`).
5. An enemy-targeted score (Bounty on Your Head) must go to the other team's score, not the holder's (Task 1 test `enemy score goes to the other side`).

---

### Task 1: Sim card stats (atk, as, crit, skill_crit, max_hp) and targeting fixes

**Files:**
- Modify: `sim/cards.ts` (`CardEffect.stat` union, `fire()`, `apply()`)
- Modify: `sim/types.ts` (`UnitState.card`, new `UnitState.card_stat`)
- Modify: `sim/simulate.ts` (`applyChampStats` ~L166, respawn ~L1147)
- Modify: `sim/combat.ts` (damage resolution loop ~L480, where `isAuto = p.skill_id === "auto"`)
- Test: `tests/gamble-cards.test.ts` (new, vitest, same `arena()`/`card()` helpers as `tests/wave2-cards.test.ts`)

**Interfaces:**
- Produces: `CardEffect.stat` adds `"atk" | "as" | "crit" | "skill_crit" | "max_hp"`. `CardEffect.slot` now also filters `atk`/`as`/`crit` on `target: "team" | "enemy"`. `UnitState.card_stat?: { atk: number; as: number; crit: number; max_hp: number }` holds the multipliers currently baked into `u.stats` (atk/as/max_hp multiply, crit adds). `UnitState.card.skill_crit?: boolean`. `UnitState.card.respawn_add?: number` (owner-targeted `respawn_add`). Exported `reapplyCardStats(u: UnitState): void` from `sim/cards.ts`.

- [ ] **Step 1: Write failing tests** in `tests/gamble-cards.test.ts`:
  - `atk buff doubles holder attack`: card `{ on: "time", t: 1 }`, effect `{ stat: "atk", v: 1, target: "owner" }`; after `simulate`, the holder's `stats.atk` equals 2 × the same unit's atk in a no-card run with the same seed at the same level (compare via `statsAtLevel(champ, level).atk * 2` on the final state).
  - `stat buffs survive level-up`: same card fired at t 1; at end of match the holder's level is > 1 and `stats.atk` is still 2 × `statsAtLevel(champ, level).atk`.
  - `as and crit apply; crit capped`: `{ stat: "as", v: 1 }` doubles `stats.as`; `{ stat: "crit", v: 0.9 }` gives `stats.crit` = base + 0.9, and every auto in the event log still rolls with chance ≤ 0.8 (assert via `CRIT_CAP` use: `Math.min(c.CRIT_CAP, ...)` unchanged).
  - `max_hp scales hp`: effect `{ stat: "max_hp", v: -0.3, target: "owner" }` fired at t 0.1: holder `max_hp` is 0.7 × base and `hp <= max_hp` on every tick (check `damage` events' `hp_after` for that unit never exceed the scaled max).
  - `slot-targeted enemy debuff`: `{ stat: "as", v: -0.3, target: "enemy", slot: "adc" }` lowers only `red:adc`'s `stats.as`.
  - `skill_crit only with the card`: a run with `{ stat: "skill_crit", target: "owner" }` has at least one non-auto `damage` event with `crit: true` from the holder across seeds 1–20; the same seeds with no card have zero non-auto crits from anyone.
  - `no-card runs unchanged`: `simulate(arena(seed))` event log for seeds 1–3 is identical to the log captured with `cards: { blue: [], red: [] }` (determinism, same RNG draws).
  - `enemy score goes to the other side`: `{ stat: "score", v: 1, target: "enemy" }` raises `score_red` by 1 when blue's card fires.
  - `owner respawn_add`: `{ stat: "respawn_add", v: 8, target: "owner" }` adds 8 s to the holder's respawn only (compare `respawn_at - t` at the holder's next death against a teammate's formula).

- [ ] **Step 2: Run** `npx vitest run tests/gamble-cards.test.ts`. Expected: FAIL (unknown stats, no effect).

- [ ] **Step 3: Implement.**
  - In `apply()`: collect per-unit desired `{ atk, as, crit, max_hp }` from active effects (multiply 1 + v for atk/as/max_hp, add v for crit; honor `a.unit` and `a.slot`), and `skill_crit` / owner `respawn_add` onto `u.card`. Then call a helper that moves `u.stats` from the old `u.card_stat` to the new one: atk/as/max_hp `*= new/old`, crit `+= new - old`; when max_hp changes, scale `u.hp` by the same ratio and clamp to `max_hp`. Store the new values in `u.card_stat`.
  - `reapplyCardStats(u)`: after `applyChampStats` rebuilds fresh stats, multiply in the full `u.card_stat` (no division). Call it at the end of `applyChampStats` in `sim/simulate.ts`.
  - In `fire()`: `score` with `target: "enemy"` adds to the other side's score.
  - Respawn in `sim/simulate.ts` ~L1147: add `u.card?.respawn_add ?? 0`.
  - In `sim/combat.ts`, for non-auto packets only: if `source.card?.skill_crit`, roll `rng.chance("combat", Math.min(c.CRIT_CAP, source.stats.crit), unitKeyFromId(source.id))` and multiply raw by `c.CRIT_MULT` on a crit, setting the event's `crit: true`. No roll when the flag is absent.

- [ ] **Step 4: Run** `npx vitest run tests/gamble-cards.test.ts tests/wave2-cards.test.ts tests/exp-cards.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** `sim: card stats for attack, attack speed, crit, skill crit and max HP`.

### Task 2: Sim gamble triggers, deadline, fail and up-front effects

**Files:**
- Modify: `sim/cards.ts` (`CardTrigger`, `CardSpec`, `CardRuntime`, `createCardRuntime`, `scan()`, `holds()`, `tickCards()`)
- Test: `tests/gamble-cards.test.ts`

**Interfaces:**
- Consumes: Task 1 stats.
- Produces:
  - `CardTrigger.on` adds `"solo_kill" | "kills_before_death" | "fight_takedowns" | "duel_won" | "slot_kills" | "solo_capture"`. `CardTrigger.by?: number` (deadline in s). `slot_kills` reads `tr.role` (enemy slot) and `tr.n`.
  - `CardSpec.fail?: { on: "deadline" | "holder_death" | "duel_lost"; effects: CardEffect[]; repeat?: boolean; until?: number }`.
  - `CardSpec.upfront?: CardEffect[]` (applied at tick 1, whatever happens).
  - New event `card_fail` with `{ team, card_id, owner }`, emitted once when a card closes (and on each repeat fail).
  - Runtime: `closed: Record<Team, boolean[]>`; per-unit `firstDeathAt`, `duel: Record<UnitId, "won" | "lost" | null>`, per-fight takedowns `fightTk: Record<UnitId, number>`, `slotKills: Record<UnitId, number>`, per-point `enemySeenAt: Record<string, Record<Team, number>>`.

Definitions (from the spec):
- **solo_kill**: a `death` event whose `killer_id` is the holder and whose `assists` is empty.
- **kills_before_death**: the holder reaches `n` kills while `rt.deaths[holder]` is 0.
- **fight_takedowns**: holder kills + assists within one fight (reset on the `evaluateFight` start edge) reach `n`.
- **duel**: the first `death` event with the holder as killer or victim and empty `assists`. Killer = won, victim = lost. Resolves once.
- **slot_kills**: holder is `killer_id` on the enemy `tr.role` unit `n` times.
- **solo_capture**: a `point_capture` for our team where the holder is the only ally inside `p.r` of the point, and an enemy was inside that point within the previous 10 s (`enemySeenAt`, updated every tick).
- **deadline**: if `by` is set and `state.t >= by` before the trigger fires, the card closes (fail `deadline`).
- **holder_death / duel_lost**: fail fires on that event; with `repeat`, on each such event until `until`.

- [ ] **Step 1: Write failing tests** (consistency checks against the event log over seeds 1–40, plus "fires at least once" so a trigger can't pass by never firing):
  - `solo_kill fires only on an unassisted holder kill`: for every `card_fire` of the card, a `death` event at the same tick has `killer_id === "blue:mid"` and `assists.length === 0`; fires in ≥ 1 seed.
  - `deadline closes card`: `{ on: "solo_kill", by: 60 }` never fires with `t > 60`; seeds with no qualifying kill by 60 emit exactly one `card_fail` at t ≈ 60.
  - `kills_before_death`: fire tick is at or after the holder's 3rd kill and before their first death.
  - `fight_takedowns`: on fire, the holder has ≥ 4 kills + assists since the latest fight start.
  - `duel won and lost`: with `fail: { on: "duel_lost", effects: [{ stat: "respawn_add", v: 8, target: "owner" }] }`, each seed has at most one of `card_fire` / `card_fail`, matching the first unassisted death involving the holder.
  - `slot_kills`: fires on the holder's 3rd kill of `red:adc`.
  - `solo_capture`: on fire, a `point_capture` for blue at that tick, the holder is the only blue unit within the point radius, and a red unit was inside within the last 10 s; fires in ≥ 1 seed (widen seeds if needed, up to 200).
  - `upfront applies at tick 1`: `upfront: [{ stat: "max_hp", v: -0.3, target: "owner" }]` lowers max HP from tick 1 even when the trigger never fires.
  - `repeat fail until`: `fail: { on: "holder_death", repeat: true, until: 120, effects: [{ stat: "score", v: 1, target: "enemy" }] }` adds one red point per holder death before 120 s, none after.

- [ ] **Step 2: Run** `npx vitest run tests/gamble-cards.test.ts`. Expected: new tests FAIL.

- [ ] **Step 3: Implement** the counters in `scan()`, the cases in `holds()`, and in `tickCards()`: apply `upfront` at `state.tick === 1`; skip closed cards; check `by` and the fail conditions before the trigger; emit `card_fail` through `emit`.

- [ ] **Step 4: Run** `npm test`. Expected: PASS (typecheck plus all vitest suites).

- [ ] **Step 5: Commit** `sim: gamble card triggers, deadlines, fail and up-front effects`.

### Task 3: Manager cards, text, events, UI and save migration

**Files:**
- Modify: `apps/manager/js/cards.js` (`CARDS`, `ROLE_CARDS`, `TRAIT_CARD`, `ATTR_CARDS`, `CARD_STATS` rows removed, `scaleV`/`scaled`, `cardSpec`, `whenText`, `effText`, `GLOSSARY`, `cardView`)
- Modify: `apps/manager/js/engine.ts` (`card_fail` → summary event `{ t, type: "card_fail", side, id, pid }`)
- Modify: `apps/manager/js/ui/matchday.js` (feed row for `card_fail`; L151 uses `CARDS[id]?.name ?? id`)
- Modify: `apps/manager/js/ui/cards.js` (`cardHTML`: "Gamble" label and the fail line)
- Modify: `apps/manager/js/world.js` (`SAVE_VERSION = 7`), `apps/manager/js/ui/store.js` (`MIGRATIONS[6]`)
- Test: `apps/manager/test/gamble-cards.test.mjs` (new; run `npx tsx apps/manager/test/gamble-cards.test.mjs`), update `apps/manager/test/cards.test.mjs` and `apps/manager/test/wave2-cards.test.mjs` where they name removed ids.

**Interfaces:**
- Consumes: Task 2 `CardSpec.fail`, `upfront`, `by`, new triggers and stats.
- Produces: `CARDS[id].gamble === true` for the 8 cards; `cardView(c).fail` (string, empty for non-gamble cards); `RENAMED_CARDS` (old id → new id map) and `renameCardIds(W)` exported from `cards.js`.

Card data (Common, fixed; cost 3; `art`/`sky` copied from the card replaced; `role` kept for role cards):

| id | name | role | trigger | upfront | effects (dur omitted = rest of match, target owner unless noted) | fail |
|---|---|---|---|---|---|---|
| lone-wolf | Lone Wolf | — | `{ on: 'solo_kill', by: 60 }` | — | `as` +1 | `{ on: 'deadline', effects: [] }` |
| untouchable | Untouchable | Top | `{ on: 'kills_before_death', n: 3 }` | — | `atk` +1 | `{ on: 'holder_death', effects: [] }` |
| clean-sweep | Clean Sweep | — | `{ on: 'fight_takedowns', n: 4 }` | — | `crit` +0.4, `skill_crit` | — |
| glass-cannon | Glass Cannon | — | `{ on: 'kills', n: 5 }` | `max_hp` −0.3 | `atk` +1, `as` +1 | — |
| duelists-wager | Duelist's Wager | — | `{ on: 'duel_won' }` | — | `atk` +1 | `{ on: 'duel_lost', effects: [respawn_add +8 owner] }` |
| bounty-on-your-head | Bounty on Your Head | Jungle | `{ on: 'alive', t: 120 }` | — | `as` +1, `crit` +0.5 | `{ on: 'holder_death', repeat: true, until: 120, effects: [score +1 enemy] }` |
| kingslayer | Kingslayer | Carry | `{ on: 'slot_kills', role: 'adc', n: 3 }` | — | `as` +0.6; `as` −0.3 enemy slot adc | — |
| gatekeeper | Gatekeeper | — | `{ on: 'solo_capture' }` | — | `atk` +0.5, `crit` +0.25, `skill_crit` | — |

Ownership: `ROLE_CARDS.Top = ['island-lord', 'untouchable']`, `Jungle = ['clear-speed', 'bounty-on-your-head']`, `Carry = ['kingslayer', 'second-wind']`. `TRAIT_CARD`: Aggressive `lone-wolf`, Hot-headed `clean-sweep`, Team player `gatekeeper`, Professional `duelists-wager`. In `ATTR_CARDS`, replace each removed id with its replacement in place.

- [ ] **Step 1: Write failing tests** in `apps/manager/test/gamble-cards.test.mjs`:
  - `ids`: the 8 new ids are in `CARD_IDS` with `gamble: true` and `cost: 3`; none of the 8 removed ids is in `CARD_IDS`; every id named in `ROLE_CARDS`, `TRAIT_CARD`, `ATTR_CARDS` exists in `CARDS`.
  - `no rarity scaling`: `cardSpec({ id: 'glass-cannon', rarity: 'epic', slot: 2, pid: 'x' }).effects` equals the Common effects; `costOf({ id: 'glass-cannon', rarity: 'epic' }) === 3`.
  - `text`: for each gamble card and rarity, `cardView` has non-empty `when`, `then` and (for cards with `fail` or `upfront`) `fail`, with no `undefined`/`NaN`. Exact strings: `cardView({ id: 'lone-wolf', rarity: 'common' }).when === 'Holder scores a [[solo kill]] before 1:00'` and `.then === 'Holder +100% attack speed for the game'`.
  - `full-engine event`: `runFull` on a `game(0, i)` lineup with `duelists-wager` loaded on Mid emits a `card` or `card_fail` summary event for that card in at least one of i = 0..19.
  - `v6 save migrates`: a v6 world with `t.rest = { 'p1:hypercarry': 2 }` and a series `cards: { [t.id]: ['p1:stubborn'] }` comes out of `migrate()` as v7 with `'p1:kingslayer'` and `'p1:untouchable'`.

- [ ] **Step 2: Run** `npx tsx apps/manager/test/gamble-cards.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement** the card swap and tables above; `scaleV` skips gamble cards; `cardSpec` passes `fail`, `upfront`; `whenText` cases for the 6 new triggers (plus "before m:ss" when `by` is set); `effText` cases `atk` ("attack damage"), `as` ("attack speed"), `crit` ("crit chance"), `skill_crit` ("skills can crit"), `max_hp` ("max HP"); `cardView.fail` text ("Fails if …" / "Risk: …"); `GLOSSARY` entries `'solo kill'`, `duel`; engine/feed/UI wiring; `MIGRATIONS[6]` calls `renameCardIds` and sets `v = 7`.

- [ ] **Step 4: Run** `npx tsx apps/manager/test/gamble-cards.test.mjs && npx tsx apps/manager/test/cards.test.mjs && npx tsx apps/manager/test/wave2-cards.test.mjs && npm test`. Expected: all PASS.

- [ ] **Step 5: Commit** `manager: 8 gamble cards replace the weakest cards`.

### Task 4: Measure, tune and record

**Files:**
- Modify: `apps/manager/test/card-fit.mjs` (`holder()` already uses `role`; no change unless a probe needs it)
- Modify: `apps/manager/js/cards.js` (`CARD_STATS` rows for the 8 ids; tuned thresholds)
- Modify: `apps/manager/GDD.md` (Tactic Cards section: gamble cards, new stats, measured table)

**Interfaces:**
- Consumes: Task 3 cards.

- [ ] **Step 1: Measure.** From `apps/manager`: `base` plus each of the 8 cards at `common`, 800 games each in 8 parallel probes of 100 (`npx tsx test/card-fit.mjs probe <id> common 100 <offset>` for offsets 0..700), then `npx tsx test/card-fit.mjs table < lines`. Expected output: one row per card with fire rate and win gain ± error.
- [ ] **Step 2: Tune.** For any card outside fire 15–40% or with gain ≤ 0, adjust only its threshold or deadline (for example Untouchable n 3→2, Glass Cannon n 5→4), re-measure that card, and repeat up to 3 rounds. If a card still misses the bar, stop and report it instead of changing its objective type or cutting the reward below +50%.
- [ ] **Step 3: Record.** Add `CARD_STATS` rows `[fire, gain, gain]` (Epic equals Common because rewards are fixed). Update the GDD's Tactic Cards section with the 8 cards, their final numbers and the measured table.
- [ ] **Step 4: Verify.** `npx tsx apps/manager/test/cards.test.mjs && npx tsx apps/manager/test/gamble-cards.test.mjs && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `manager: measure and tune gamble cards`.
