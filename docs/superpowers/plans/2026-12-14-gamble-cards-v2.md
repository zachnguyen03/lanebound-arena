# Gamble Cards v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace 5 bland gamble cards with 6 new ones (Overclock, Rival's Claim, Spell Thief, Selfless Pact, Tilt Proof, Overload) whose payoffs change the holder's skills and Ultimate.

**Architecture:** All per-unit ability changes (stolen R, radius / CC / damage / cooldown modifiers, Overload stun) go through one new choke point, `abilityFor(u, skill)`, that every unit-based kit lookup is routed through. New triggers, fail kinds and the "upfront until it pays out" rule extend the existing card runtime in `sim/cards.ts`. Manager catalog, rules text and save migration live in `apps/manager/js/cards.js`; Watch VFX in `apps/watch/src/lib/`.

**Tech Stack:** TypeScript sim (vitest, `tests/*.test.ts`), Manager JS (`npx tsx apps/manager/test/*.test.mjs`), Watch (TS + canvas).

**Spec:** `docs/superpowers/specs/2026-12-14-gamble-cards-v2-design.md`

## Global Constraints

- Manager only; do not touch Career (`apps/career`, `packages/career`, `arena-manifest.json`).
- All 6 cards: `gamble: true`, `cost: 3`, fixed rewards (rarity never scales them).
- Card text generated from data (`whenText` / `effText` / `failText` in `apps/manager/js/cards.js`).
- `CARD_STATS`: no invented numbers; new cards get rows only from `card-fit.mjs` measurements (Task 11).
- Numbers below are starting values; Task 11 measures variants for the user to pick. Do not auto-retune.
- Kept unchanged: Lone Wolf, Glass Cannon, Duelist's Wager, all non-gamble cards.
- Overload ineligible R champions: Mirren, Ivo, Corvan, Yarrow, Wenna — derive from R shape in kit data where practical.
- Hard CC = every CC kind except `slow`.
- Full gate after each task: `npm test` (typecheck + vitest) and the touched Manager `.test.mjs` files pass.

## Review Focus

1. Holder dies while a timed payoff is active (Spell Thief's 60 s, Tilt Proof's 4 s free casts): the payoff must keep / expire by clock, never crash on a dead or respawning unit. → Task 7, Task 8 tests.
2. Both teams hold the same new card (mirror match, Rival's Claim on both junglers): each side resolves independently; the first jungler kill decides both cards in one tick, no double transfer. → Task 5 test.
3. Stolen R from a champion whose R logic is gated by `u.champ === …` (bespoke handlers): must not throw; blocked Rs listed. → Task 8 smoke test.
4. Kit patch (`MatchConfig.kit_patch` / `withKitPatch`) active: `abilityFor` must read the patched `KITS` at call time, not a cached copy from module load. → Task 1 test.
5. Old save holding a removed id (`untouchable`, …, and v1 ids `stubborn`, …) loads with the replacement, never drops or crashes. → Task 9 test.

---

### Task 1: `abilityFor` choke point (no behavior change)

**Files:**
- Create: `sim/ability_mods.ts`
- Modify: every unit-based kit lookup — `sim/cast.ts` (`abilityOf` callers at ~173, 206, 1312, 1568, 1632, 1733; `KITS[source.champ]?.Q.mark_dur_s` ~896), `sim/simulate.ts` (~528, 598, 663, 1033, 1057), `sim/wave1.ts` (~100, 101, 468), `sim/wave2.ts` (~869), `sim/retreat_combat.ts` (~152), `sim/ai/cast_policy.ts` (~331, 527, 3035, 3043), `sim/ai/round3.ts` (~32, 67), `sim/ai/dps.ts` (~30)
- Test: `tests/gamble-v2-ability-mods.test.ts`

**Interfaces:**
- Produces: `abilityFor(u: UnitState, skill: "Q" | "W" | "R"): AbilityDef` — returns the unit's effective ability. Task 1: `KITS[u.champ][skill]`. Later tasks add modifiers inside it.
- Produces: `rShapeHitsMultipleEnemies(champ: string): boolean` — false for single-target-enemy, self and ally R shapes (Mirren, Ivo, Corvan, Yarrow, Wenna under current kits).
- Lookups keyed by a champ string with no unit (e.g. `cast_policy.ts:331` helper) take a unit instead, or a `u` is threaded in; leave pure data reads (draft, UI) on `KITS`.

- [ ] **Step 1: Write the failing test**

```ts
it("abilityFor returns the kit ability with no card mods", () => {
  for (const champ of Object.keys(KITS)) for (const s of ["Q", "W", "R"] as const)
    expect(abilityFor(unitOf(champ), s)).toEqual(KITS[champ]![s]);
});
it("abilityFor reads kit_patch at call time", () => {
  withKitPatch(SANDBOX_KIT_PATCH, () => {
    const champ = Object.keys(SANDBOX_KIT_PATCH)[0]!;
    expect(abilityFor(unitOf(champ), "Q")).toEqual(KITS[champ]!.Q);
  });
});
it("rShapeHitsMultipleEnemies flags exactly the 5 ineligible champions", () => {
  const no = Object.keys(KITS).filter((c) => !rShapeHitsMultipleEnemies(c)).sort();
  expect(no).toEqual(["corvan", "ivo", "mirren", "wenna", "yarrow"]);
});
it("same seed, same digest after the refactor", () => {
  expect(digestEvents(simulate(arena(7)).events)).toBe(BASELINE_DIGEST_SEED7);
});
```

`unitOf(champ)` = a minimal `UnitState` from a `simulate` run's starting units (or `sim/fixture.ts` helpers). Record `BASELINE_DIGEST_SEED7` on the pre-refactor commit, paste it as a constant. Use the champion ids as they appear in `KITS`.

- [ ] **Step 2: Run** `npx vitest run tests/gamble-v2-ability-mods.test.ts` — Expected: FAIL (`abilityFor` not defined).
- [ ] **Step 3: Implement** `abilityFor` and `rShapeHitsMultipleEnemies` in `sim/ability_mods.ts`; route every listed site through `abilityFor`. Delete the now-unused local `abilityOf` copies.
- [ ] **Step 4: Run** `npm test` — Expected: all PASS, digest unchanged.
- [ ] **Step 5: Commit** `refactor(sim): route unit kit lookups through abilityFor`

---

### Task 2: Runtime tracking + 6 new triggers

**Files:**
- Modify: `sim/cards.ts` (`CardTrigger.on`, `CardRuntime`, `createCardRuntime`, `scan`, `holds`), `sim/types.ts` (`UnitState.last_r_cast_at?: number`), `sim/cast.ts` (`beginCast`: set `source.last_r_cast_at = state.t` when `cast.skill === "R"`)
- Test: `tests/gamble-v2-triggers.test.ts`

**Interfaces:**
- Produces `CardTrigger.on` values and their fields:
  - `"cc_dealt"` `{ s }` — holder's summed `applied_duration` from `status_apply` events where `source_id === owner`, target is an enemy champion, `kind !== "slow"`. Runtime: `ccDealt: Record<UnitId, number>`.
  - `"rival_kill"` `{ role }` — holder kills enemy `role` unit before that unit kills holder. Runtime reads `rt.slotKills` both ways (`${owner}>${enemy}` vs `${enemy}>${owner}`); keep `slotKills` tracking.
  - `"ult_kill"` `{ s, by }` — a `death` event with `killer_id === owner` whose victim has `last_r_cast_at` within `s` seconds before now, or is channelling R. Sets `rt.stolenFrom[owner] = victimId` for Task 8.
  - `"deaths_over_kills"` `{ t, by }` — at `t`, `deaths[owner] > kills[owner].length`. Uses the existing `by === t` deadline check path.
  - `"assists_no_kill"` `{ n }` — holder's assists (from `death.assists`) reach `n` while `kills[owner]` is empty. Runtime: `assists: Record<UnitId, number>`.
  - `"multi_ult"` `{ n, x }` — holder lands `n` R casts that each hit `x`+ distinct enemy champions. Count per R cast via `hit` events with `source_id === owner` and `skill_id === abilityFor(u,"R").name`, grouped by the cast (`cast_end` closes a group). Runtime: `ultMulti: Record<UnitId, number>`.

- [ ] **Step 1: Write failing tests** — one per trigger, over seeds 1–40 with the card on the right slot and a marker effect `{ stat: "dmg", v: 0 }`. For each `card_fire`, assert the condition holds at that tick from the event log:

```ts
it("cc_dealt fires only once the holder's non-slow CC on enemies reaches s", () => {
  for (const seed of SEEDS) {
    const r = run(seed, [card({ on: "cc_dealt", s: 30 }, MARK, "oc", "top")]);
    const fire = r.events.find((e) => e.type === "card_fire" && e.card_id === "oc");
    const cc = (upTo: number) => r.events.filter((e) => e.type === "status_apply" && e.source_id === "blue:top"
      && e.kind !== "slow" && String(e.target_id).startsWith("red") && e.t <= upTo)
      .reduce((a, e) => a + Number(e.applied_duration), 0);
    if (fire) expect(cc(fire.t)).toBeGreaterThanOrEqual(30 - 1e-6);
    else expect(cc(Infinity)).toBeLessThan(30);
  }
});
```

Same pattern for: `rival_kill` (first kill between `blue:jungle` and `red:jungle` is by blue), `ult_kill` (victim's last R `cast_start` ≤ 3 s before the death), `deaths_over_kills` (fires at t = 90 iff deaths > kills, else `card_fail`), `assists_no_kill` (≥ 5 assists, 0 kills at fire), `multi_ult` (2 R casts with ≥ 2 distinct red targets hit). Also assert each fires at most once and that at least one seed fires (else widen seeds).

- [ ] **Step 2: Run** `npx vitest run tests/gamble-v2-triggers.test.ts` — Expected: FAIL (unknown trigger).
- [ ] **Step 3: Implement** the runtime fields, `scan` accumulation and `holds` cases.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(cards): gamble v2 triggers (cc_dealt, rival_kill, ult_kill, deaths_over_kills, assists_no_kill, multi_ult)`

---

### Task 3: New fail kinds + upfront until it pays out

**Files:**
- Modify: `sim/cards.ts` (`CardSpec.fail`, `CardSpec.upfront_until_fire`, `tickCards`, `fire`)
- Test: `tests/gamble-v2-fails.test.ts`

**Interfaces:**
- `fail.on` gains `"holder_kill"` (holder lands a killing blow) and `"rival_kills_holder"` (enemy `trigger.role` unit kills holder).
- `fail.transfer?: true` — on fail, apply `card.effects` to the enemy unit `${other(team)}:${trigger.role}` instead of the fail effects, and emit `card_fire` with `team: other(team)`, `card_id`, `owner: <enemy unit>`, `transferred: true`; set `rt.lastFired[other(team)]` so the holder side's Mirror Heist can react.
- `upfront_until_fire?: true` — upfront effects are pushed as actives with `until: Infinity` and a `src: card id + team` tag; `fire` removes them for that card.
- `applyEffects` gains an optional `ownerOverride?: UnitId` used by transfer.

- [ ] **Step 1: Write failing tests**

```ts
it("holder_kill closes the card and applies fail effects", ...)       // card_fail at holder's first kill; owner dmg × 0.8 for 30 s
it("rival_kills_holder with transfer gives the payoff to the enemy jungler", ...) // card_fire team=red owner=red:jungle transferred=true
it("transfer in a mirror match resolves once per side", ...)          // both teams hold it: exactly one card_fire per side, never two transfers to one unit
it("upfront_until_fire is removed when the card fires", ...)          // owner.card.cd before fire reflects upfront, after fire does not
it("upfront_until_fire stays all match if the card never fires", ...)
```

- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** in `tickCards` / `fire` / `apply`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(cards): holder_kill / rival transfer fails, upfront until payout`

---

### Task 4: Overclock + Overload effects

**Files:**
- Modify: `sim/ability_mods.ts`, `sim/cards.ts` (effect stats, `apply` → `UnitState.card` fields), `sim/types.ts` (`card` fields)
- Test: `tests/gamble-v2-overclock-overload.test.ts`

**Interfaces:**
- Effect stats → `u.card` fields read by `abilityFor`:
  - `qw_amp` `{ v: 0.5 }` → Q/W `radius`, `range`-as-area for circle shapes, and every non-slow `cc[].duration_s` × (1 + v).
  - `ability_dmg` `{ v: -0.15 }` → Q/W/R `damage.base` and `damage.pow` × (1 + v).
  - `r_cd` `{ v }` → R `CD_s` × (1 + v) (Overload upfront +0.3, payoff −0.4).
  - `r_stun` `{ v: 1 }` → R gains `cc: [...cc, { kind: "stun", category: "Lock", duration_s: v, school: <R's school or "magic"> }]`.
- `abilityFor` memoizes per unit on a key of the active mod values (it is called every tick).
- Overload inert rule: in `tickCards`, a card whose trigger is `multi_ult` and whose holder fails `rShapeHitsMultipleEnemies(champ)` is closed at tick 1 with no upfront and no `card_fail` event.

- [ ] **Step 1: Write failing tests**

```ts
it("qw_amp scales Q/W radius and hard-CC duration by 1.5, not slows", ...) // compare abilityFor vs KITS for a champ with a stun Q and a slow
it("ability_dmg -0.15 scales damage base and pow", ...)
it("Overload: upfront R CD ×1.3 until fire, then ×0.6 and R has a 1 s stun", ...)
it("Overload is inert on corvan: no upfront, never fires, no card_fail", ...)
it("Overclock end-to-end: after card_fire, holder's Q status_apply durations are ×1.5", ...)
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4:** `npm test` PASS.
- [ ] **Step 5: Commit** `feat(cards): Overclock and Overload ability mods`

---

### Task 5: Rival's Claim effects

**Files:** Modify `sim/ability_mods.ts` or `sim/cast.ts` (`beginCast` cooldown branch), `sim/cards.ts`, `sim/types.ts`. Test: `tests/gamble-v2-rivals-claim.test.ts`

**Interfaces:**
- `q_charge` `{ v: 1 }` → Q holds one extra charge: casting Q with a charge stored leaves `cd_q` at a 0.5 s recast lock instead of full CD; the charge refills when `cd_q` reaches 0. Field `UnitState.q_charges?: number`.
- `w_reset_on_takedown` → on a `death` where holder is killer or assist, `cd_w = 0` (in `scan`, next to the existing `refund` handling).

- [ ] **Step 1: Failing tests:** two Q `cast_start` events by the holder ≤ 1 s apart after the card fires (find in seeds 1–60); `cd_w` is 0 right after a holder takedown; same behaviours on `red:jungle` when the card transferred.
- [ ] **Steps 2–4:** run FAIL → implement → `npm test` PASS.
- [ ] **Step 5: Commit** `feat(cards): Rival's Claim Q charge and W reset`

---

### Task 6: Selfless Pact effects

**Files:** Modify `sim/cast.ts` (`applyPendingHealsShields`), `sim/simulate.ts` (R second cast, reuse the Echo Chamber `pendingEchoes` path ~1025–1075), `sim/cards.ts`. Test: `tests/gamble-v2-selfless-pact.test.ts`

**Interfaces:**
- `mirror_support` `{ v: 1 }` → each heal / shield the holder applies is also applied at `v` × amount to the lowest HP-ratio living ally other than the holder (and other than the original target).
- `ally_recast` → when the holder's R `cast_end` fires (non-echo), queue a second R at 100% power 0.8 s later, aimed per spec Decisions: circle/target shapes centred on that ally; line/cone/streak/dash from the ally's position toward the holder's current target; self/ally-target R applied to that ally; enemy-unit-target R on the enemy nearest that ally. The queued cast carries `echo: true` so neither Echo Chamber nor itself re-triggers.

- [ ] **Step 1: Failing tests:** after fire, every holder `heal`/`shield` event has a paired event on the lowest-HP ally in the same tick; one extra R `cast_start` with `echo: true` 0.8 s after each holder R `cast_end`, with aim at the chosen ally (circle shape champ) — and no recursion (count = holder R casts).
- [ ] **Steps 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(cards): Selfless Pact heal/shield mirror and ally recast`

---

### Task 7: Tilt Proof effects

**Files:** Modify `sim/simulate.ts` (respawn calc ~1261, respawn handler), `sim/cast.ts` (`beginCast` cooldown), `sim/cards.ts`, `sim/types.ts`. Test: `tests/gamble-v2-tilt-proof.test.ts`

**Interfaces:**
- `respawn_mult` `{ v: -0.5 }` (owner) → holder's respawn duration × (1 + v); multiplies the base term, before `respawn_add`.
- `respawn_surge` `{ v: 4 }` → on each holder respawn: `cd_r = 0`, `UnitState.free_cast_until = t + v`; `beginCast` sets the cast's cooldown to 0 while `t < free_cast_until`.

- [ ] **Step 1: Failing tests:** after fire, holder respawn delay equals half the unmodified formula (+ any `respawn_add`); at the respawn tick `cd_r === 0`; Q/W/R cast within 4 s leave cooldown 0; a cast at 4.1 s gets full cooldown; holder dying inside the 4 s window does not throw and the window does not carry into the next life.
- [ ] **Steps 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(cards): Tilt Proof respawn surge`

---

### Task 8: Spell Thief (true swap)

**Files:** Modify `sim/ability_mods.ts`, `sim/cards.ts`, `sim/types.ts`, `sim/ai/cast_policy.ts` (R policy keyed by stolen champ). Create `sim/spell_thief_block.ts`. Test: `tests/gamble-v2-spell-thief.test.ts`

**Interfaces:**
- `UnitState.stolen_r?: { champ: string; until: number }`. `abilityFor(u, "R")` returns `KITS[stolen.champ].R` (then Overload/other mods) while `t < until`.
- Effect `spell_steal` `{ dur: 60 }` → sets `stolen_r` from `rt.stolenFrom[owner]`, `cd_r = 0`, emits `spell_steal { owner, victim, champ, until }`. Re-fire (card is `repeat` while active) refreshes `until` with the new victim.
- Effect `r_lock` `{ v: 20 }` (fail) → `UnitState.r_locked_until = t + v`; `canCastSkill` returns false for R while locked.
- AI: where cast policy branches on `u.champ` for R decisions, use `stolen_r?.champ ?? u.champ`.
- `SPELL_THIEF_BLOCK: ReadonlySet<string>` in `sim/spell_thief_block.ts`; a blocked victim fires the card (kill counts) but sets no `stolen_r`.

- [ ] **Step 1: Failing tests**

```ts
it.each(Object.keys(KITS))("stealing %s's R runs 60 s without throwing", (victim) => {
  if (SPELL_THIEF_BLOCK.has(victim)) return;
  // holder = blue:adc, force stolen_r = { champ: victim, until: 1e9 } at tick 1 via a test-only card effect, simulate 3 seeds
  expect(() => runWithStolen(victim)).not.toThrow();
  // and the holder casts at least one R with skill_id === KITS[victim].R.name across the seeds
});
it("ult_kill + spell_steal: after card_fire, holder's R cast_start uses the victim's R name for 60 s, then its own", ...)
it("deadline at 120 without trigger: card_fail and holder casts no R for 20 s", ...)
it("holder dies while holding a stolen R: keeps it on respawn until `until`", ...)
```

- [ ] **Step 2: Run** — FAIL. Any victim that throws or never casts after a fix attempt goes into `SPELL_THIEF_BLOCK` with a one-line reason comment; report the list to the user.
- [ ] **Step 3: Implement.** **Step 4:** `npm test` PASS.
- [ ] **Step 5: Commit** `feat(cards): Spell Thief true R swap`

---

### Task 9: Manager catalog, ownership, text, saves, cleanup

**Files:** Modify `apps/manager/js/cards.js`, `apps/manager/js/ui/store.js`, `apps/manager/js/world.js`, `apps/manager/js/ui/cards.js` (~90 demo pool), `sim/cards.ts` (delete dead triggers). Tests: `apps/manager/test/gamble-cards.test.mjs`, `card-stats.test.mjs`, `coach.test.mjs`.

**Interfaces:**
- `CARDS` entries (ids: `overclock`, `rivals-claim`, `spell-thief`, `selfless-pact`, `tilt-proof`, `overload`), all `cost: 3, gamble: true, tags: ['gamble']`, `art`/`sky` inherited from the card replaced (Overload: `art: 'crosshair', sky: 'teal'`):
  - overclock: `role: 'Top'`, trigger `{ on: 'cc_dealt', s: 30 }`, effects `[{ stat: 'qw_amp', v: 0.5, target: 'owner' }]`, `upfront: [{ stat: 'ability_dmg', v: -0.15, target: 'owner' }]`, `upfront_until_fire: true`
  - rivals-claim: `role: 'Jungle'`, trigger `{ on: 'rival_kill', role: 'jungle' }`, effects `[{ stat: 'q_charge', v: 1, target: 'owner' }, { stat: 'w_reset_on_takedown', target: 'owner' }]`, `fail: { on: 'rival_kills_holder', transfer: true, effects: [] }`
  - spell-thief: `role: 'Carry'`, `repeat: true`, trigger `{ on: 'ult_kill', s: 3, by: 120 }`, effects `[{ stat: 'spell_steal', dur: 60, target: 'owner' }]`, `fail: { on: 'deadline', effects: [{ stat: 'r_lock', v: 20, target: 'owner' }] }`
  - selfless-pact: trigger `{ on: 'assists_no_kill', n: 5 }`, effects `[{ stat: 'mirror_support', v: 1, target: 'owner' }, { stat: 'ally_recast', target: 'owner' }]`, `fail: { on: 'holder_kill', effects: [{ stat: 'dmg', v: -0.2, target: 'owner', dur: 30 }] }`
  - tilt-proof: trigger `{ on: 'deaths_over_kills', t: 90, by: 90 }`, effects `[{ stat: 'respawn_mult', v: -0.5, target: 'owner' }, { stat: 'respawn_surge', v: 4, target: 'owner' }]`, `fail: { on: 'deadline', effects: [] }`
  - overload: trigger `{ on: 'multi_ult', n: 2, x: 2 }`, effects `[{ stat: 'r_stun', v: 1, target: 'owner' }, { stat: 'r_cd', v: -0.4, target: 'owner' }]`, `upfront: [{ stat: 'r_cd', v: 0.3, target: 'owner' }]`, `upfront_until_fire: true`
- `cardSpec` passes `upfront_until_fire` through like `upfront`.
- `ROLE_CARDS`: Top `['island-lord','overclock']`, Jungle `['clear-speed','rivals-claim']`, Carry `['spell-thief','second-wind']`. `TRAIT_CARD`: `'Hot-headed': 'tilt-proof'`, `'Team player': 'selfless-pact'`. `ATTR_CARDS.execution` and `.decision`: add `'overload'`.
- `RENAMED_CARDS`: add `untouchable→overclock`, `bounty-on-your-head→rivals-claim`, `kingslayer→spell-thief`, `gatekeeper→selfless-pact`, `clean-sweep→tilt-proof`; repoint v1 entries `stubborn→overclock`, `bounty-hunter→rivals-claim`, `hypercarry→spell-thief`, `press-the-claim→selfless-pact`, `blood-in-the-water→tilt-proof` (`renameCardIds` maps in a single lookup and drops ids missing from `CARDS`).
- `SAVE_VERSION` 10 → 11 (`world.js`), `MIGRATIONS[10] = W => ({ ...renameCardIds(W), v: 11 })` (`store.js`).
- `whenText` / `effText` / `failText` cases for every new trigger, stat, fail kind. Overload text includes "Not for single-target, self or ally Ultimates". Rival's Claim fail text: "If the enemy jungler kills the holder first, they get the reward".
- AI: in `bestLoadout` / pick logic, skip pairing `overload` with a holder whose known champ fails the ineligible list (export the 5-champ list from `cards.js` mirroring `rShapeHitsMultipleEnemies`; add a test that the two lists match).
- Delete the 5 old `CARDS` entries and `CARD_STATS` rows; delete sim triggers `kills_before_death`, `fight_takedowns`, `solo_capture` and runtime `fightTk`, `soloCap`, `enemySeenAt` if unused elsewhere (keep `slotKills`, used by `rival_kill`). Delete their `whenText` cases.

- [ ] **Step 1: Update tests first:** `gamble-cards.test.mjs` `GAMBLE` = `['lone-wolf','glass-cannon','duelists-wager','overclock','rivals-claim','spell-thief','selfless-pact','tilt-proof','overload']`; assert ownership tables above; assert a v10 save with `blue-p1:untouchable` and a v6 save with `stubborn` both load to `overclock`; rules text non-empty and contains no `undefined`. `coach.test.mjs`: replace `clean-sweep` with another measured card. `card-stats.test.mjs` ~98: replace `bounty-on-your-head`.
- [ ] **Step 2: Run** `npx tsx apps/manager/test/gamble-cards.test.mjs` (and the other two) — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the three Manager tests + `npm test` — PASS.
- [ ] **Step 5: Commit** `feat(cards): gamble v2 catalog, ownership, text and v11 save migration`

---

### Task 10: Watch VFX

**Files:** Modify `apps/watch/src/lib/types.ts`, `apps/watch/src/lib/replay.ts` (`card_fire` handling ~827, new `spell_steal`, `transferred` flag), `apps/watch/src/lib/render-arena.ts`, `apps/watch/src/components/TeamRail.tsx`. Test: `apps/watch/src/lib/*.test.ts` (existing replay tests pattern).

**Interfaces:** consumes `card_fire` (with `transferred`), `card_fail`, `spell_steal { owner, victim, champ, until }`.

- Overclock: amped Q/W rings (wider, brighter) on the holder; Overload: electric R ring + stun spark; Rival's Claim: rival tether line between junglers until resolved, steal flash on transfer; Spell Thief: victim's R icon floating over the holder for 60 s; Selfless Pact: link beam to the mirrored ally; Tilt Proof: respawn burst + 4 s cooldown-free glow. Match existing card VFX style in `render-arena.ts`.
- TeamRail: card badge shows on the receiving team when `transferred`.

- [ ] **Step 1: Failing test:** replay of a recorded event list produces one VFX entry per new card event, the transferred card lands on the enemy rail, `spell_steal` overlay expires at `until`.
- [ ] **Steps 2–4:** FAIL → implement → `npm run test:watch-app` and `npm test` PASS; visually check with `npm run watch:dev` on a generated sample (`npm run gen:watch-sample`).
- [ ] **Step 5: Commit** `vfx(watch): gamble v2 card visuals`

---

### Task 11: Measurement and variants report

**Files:** Modify `apps/manager/js/cards.js` (`CARD_STATS` rows). Create `docs/superpowers/reports/2026-12-14-gamble-v2-measurements.md`.

- [ ] **Step 1:** For each new card and `base`, run `npx tsx apps/manager/test/card-fit.mjs probe <id> common 1600 0 >> /tmp/claude-1000/s/824831860740/scratchpad/fit.jsonl` (split into parallel offset chunks), then `npx tsx apps/manager/test/card-fit.mjs table < .../fit.jsonl`.
- [ ] **Step 2:** Variants (temporarily edit the card value, re-probe 800 games each): Overclock `s` 20 / 30 / 40; Selfless Pact `n` 4 / 5; Spell Thief `s` 2 / 3 / 5. Restore starting values after.
- [ ] **Step 3:** Write the report: per card fire rate, fail rate, win gain ± se; variant table; flag cards outside 15–40% fire rate; list `SPELL_THIEF_BLOCK`.
- [ ] **Step 4:** Fill `CARD_STATS` rows for the starting values (gamble format: `[fire, gain, gain]`), run `npx tsx apps/manager/test/card-stats.test.mjs` — PASS.
- [ ] **Step 5: Commit** `data(cards): measure gamble v2` — then show the user the variant table to pick values.
