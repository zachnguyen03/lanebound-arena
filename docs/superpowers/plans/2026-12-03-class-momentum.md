# Class Momentum Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Top, Jungle and Mid champions snowball from kills, using three features, without nerfing ADCs:
- class momentum stacks
- an Assassin cooldown reset on takedowns
- a level-gap XP bounty

**Architecture:** Everything lives in the existing milestones layer, which is on only when `MatchConfig.milestones` is set, and only the Manager sets it:
- `sim/milestones.ts` turns takedowns into stacks, resets and per-unit multipliers.
- The engine reads those multipliers at its existing hooks (combat, movement, cooldowns).
- The XP bounty sits in the death block of `sim/simulate.ts`, gated on the milestones runtime.

The fast engine has no per-kill mechanics. It only follows the refit's numbers (`ROLE_MEANS`, the constants block).

**Tech Stack:**
- TypeScript sim, tested with vitest (`tests/*.test.ts`)
- Manager plain JS, tested with tsx assert scripts (`apps/manager/test/*.test.mjs`)

**Spec:** `docs/superpowers/specs/2026-12-03-class-momentum-design.md`

## Global Constraints

**Momentum: Fighter, Assassin and Mage only.**
- **Gaining stacks:** each takedown, kill or assist, gives +1 stack.
- **Losing stacks:** death sets stacks to 0.
- **No cap.**
- **Per stack, by class:**
  - **Fighter:** damage dealt ×(1 + 0.04n); damage taken ×0.96ⁿ.
  - **Assassin:** damage dealt ×(1 + 0.04n); move speed ×(1 + 0.04n).
  - **Mage:** ability damage (not autos) ×(1 + 0.03n); cooldown recovery ×(1 + 0.03n).
- For these three classes, momentum replaces the on-fire damage bonus.
- Marksman, Tank and Enchanter keep the on-fire rule unchanged: +5% damage at a streak of 3 or more.

**Streak rules stay as they are.** Spree and shutdown events and the shutdown bounty still follow kill streaks for every class.

**Assassin reset.** On a takedown where an Assassin is the killer or an assister:
- `cd_q` and `cd_w` become 0.
- `cd_r` is halved (×0.5).

**Level-gap bounty.** XP multiplier = `1 + min(1.2, 0.4 × max(0, victim.level − receiver.level))`.
- It applies to `KILL_XP` for the killer and to `ASSIST_XP` for each assister, each compared against their own level.
- The victim loses no XP.

**Milestones off means nothing changes.** Without `config.milestones`, the sim is byte-identical: `tests/s0-gold-hash.test.ts` and the digest check in `tests/exp-milestones.test.ts` stay green.

**Scope rules:**
- Manager only: never touch apps/career, packages/career or arena-manifest.json.
- Never commit node_modules.
- No push, no PR.

**Commits:**
- Use `git -c user.name="$(git log -1 --format=%an)" -c user.email="$(git log -1 --format=%ae)" commit`.
- End the message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Dead assisters.** The death event's `assists` list can include dead allies. Only living units gain stacks or a reset, so nobody respawns with stacks.
2. **Same-tick trades.** Process death events in log order. A unit that scores a takedown and dies in the same tick ends at 0 stacks. A unit that dies and then gets an assist credit in the same tick also stays at 0, because it is dead.
3. **Two damage-taken effects on a Fighter.** A Fighter anchored on a point with stacks takes both reductions multiplied together: `0.96ⁿ × (1 − anchor_taken)`. Neither replaces the other.
4. **No death from momentum.** A death with no killer (`killer_id` null) gives no stacks and no reset, but still clears the victim's stacks.
5. **Classes outside the three.** Marksman, Tank and Enchanter must get no momentum and no reset, and keep the exact on-fire value 1.05 at streak ≥ 3.

---

### Task 1: Momentum stacks and their multipliers (sim)

**Files:**
- Modify: `sim/milestones.ts`
- Modify: `sim/types.ts:326`
- Modify: `sim/combat.ts:533`
- Modify: `sim/motor.ts:113`
- Modify: `sim/cast.ts:1650`
- Test: `tests/exp-milestones.test.ts`

**Interfaces:**
- Produces in `sim/milestones.ts`:
  - `MILESTONES.momentum`: `{ Fighter: { dmg: 0.04, taken: 0.96 }, Assassin: { dmg: 0.04, ms: 0.04 }, Mage: { skill: 0.03, cd: 0.03 } }`
  - `export function momentumMult(cls: string, n: number): { dmg: number; taken: number; skill: number; ms: number; cd: number }`. A class not in the table gets all fields = 1.
  - `rt.stacks: Record<UnitId, number>`
  - A `momentum` event `{ unit_id, n }` each time a unit gains a stack.
- Produces in `sim/types.ts`: `UnitState.milestone` widens to `{ dmg: number; taken: number; skill?: number; ms?: number; cd?: number }`.

- [ ] **Step 1: Write the failing tests** (add them to the existing `describe` in `tests/exp-milestones.test.ts`)

```ts
import { momentumMult } from "../sim/milestones.js";
import { CHAMPIONS } from "../data/champions/defs.js";

it("momentumMult: per-class values, uncapped, others neutral", () => {
  expect(momentumMult("Fighter", 5)).toMatchObject({ dmg: 1.2, ms: 1, skill: 1, cd: 1 });
  expect(momentumMult("Fighter", 10).taken).toBeCloseTo(0.96 ** 10, 10);
  expect(momentumMult("Assassin", 30)).toMatchObject({ dmg: 2.2, ms: 2.2, taken: 1 });
  expect(momentumMult("Mage", 4)).toMatchObject({ dmg: 1, skill: 1.12, cd: 1.12 });
  for (const cls of ["Marksman", "Tank", "Enchanter"]) expect(momentumMult(cls, 9)).toEqual({ dmg: 1, taken: 1, skill: 1, ms: 1, cd: 1 });
});

it("momentum: stacks only for Fighter/Assassin/Mage, never for a dead unit, cleared by death", () => {
  let total = 0;
  for (const seed of SEEDS) {
    const r = simulate({ ...arena(seed), milestones: true }), n: Record<string, number> = {}, dead = new Set<string>();
    for (const e of r.events) {
      if (e.type === "death") { n[e.unit_id as string] = 0; dead.add(e.unit_id as string); }
      if (e.type === "respawn") dead.delete(e.unit_id as string);
      if (e.type === "momentum") {
        const id = e.unit_id as string, champ = r.state.units.find((u) => u.id === id)!.champ;
        expect(["Fighter", "Assassin", "Mage"]).toContain(CHAMPIONS[champ]!.class);
        expect(dead.has(id)).toBe(false);
        n[id] = (n[id] ?? 0) + 1; total++;
        expect(e.n).toBe(n[id]);
      }
    }
  }
  expect(total).toBeGreaterThan(0);
});
```

If `evenOvrConfig` seeds field no Fighter, Assassin or Mage, `expect(total).toBeGreaterThan(0)` fails. In that case pass a config whose roster has one; check `CHAMPIONS` for each lineup's classes. The existing "on: every milestone fires" test must still pass unchanged.

- [ ] **Step 2: Run and see them fail.** Run `npx vitest run tests/exp-milestones.test.ts`. Expected: FAIL, `momentumMult` is not exported.

- [ ] **Step 3: Implement the stacks in `sim/milestones.ts`.**
  - In the event loop, on each `death` event, in log order:
    1. Set the victim's stacks to 0.
    2. If `killer_id` is set, give +1 stack to the killer and to each id in `assists`, but only to units that are alive and whose class is in `MILESTONES.momentum`. Emit `momentum` for each.
  - In the per-unit loop, set `u.milestone` from both `momentumMult(class, stacks)` and the existing fire and anchor rules:
    - For the three momentum classes, `dmg = momentum.dmg`, with no fire bonus.
    - For the other classes, `dmg = fire ? 1 + fire_dmg : 1`.
    - `taken = momentum.taken × (anchor ? 1 − anchor_taken : 1)`.
    - Set `skill`, `ms` and `cd` from momentum.
    - Leave `u.milestone` undefined when every field is 1.
  - Read the class with `CHAMPIONS[u.champ]?.class`; import it as `sim/cards.ts` does.

- [ ] **Step 4: Apply the new multipliers at the engine hooks.**
  - `combat.ts:533`: also multiply `mitigated` by `source.milestone?.skill ?? 1` when `!isAuto`.
  - `motor.ts:113`: multiply by `unit.milestone?.ms ?? 1`.
  - `cast.ts:1650`: `dt = c.DT * (u.card?.cd ?? 1) * (u.milestone?.cd ?? 1)`.

- [ ] **Step 5: Run the tests and see them pass.** Run `npx vitest run tests/exp-milestones.test.ts tests/s0-gold-hash.test.ts && npm run typecheck`. Expected: all pass, and the gold hashes are unchanged.

- [ ] **Step 6: Commit** with the message `feat(sim): class momentum stacks for Fighter/Assassin/Mage (milestones)`.

### Task 2: Assassin reset and level-gap bounty (sim)

**Files:**
- Modify: `sim/milestones.ts`
- Modify: `sim/simulate.ts:1188-1192` (the `grantXp` calls in the death block)
- Test: `tests/exp-milestones.test.ts`

**Interfaces:**
- Consumes: the Task 1 death-event loop in `tickMilestones`.
- Produces:
  - `MILESTONES.reset_r = 0.5`
  - `MILESTONES.bounty_per_level = 0.4`
  - `MILESTONES.bounty_cap = 1.2`
  - `export function bountyMult(gap: number, k?: Milestones): number`
  - A `reset` event `{ unit_id }` on each Assassin reset.
  - `xp_gain` events from bounty-boosted kill XP carry `source: "kill"`, as before, with the boosted `amount`.

- [ ] **Step 1: Write the failing tests**

```ts
import { bountyMult } from "../sim/milestones.js";

it("bountyMult: +40% per level above, capped at +120%, none when not above", () => {
  expect([-2, 0, 1, 2, 3, 5].map((g) => bountyMult(g))).toEqual([1, 1, 1.4, 1.8, 2.2, 2.2]);
});

it("assassin reset: only living Assassins on a takedown; bounty XP only with milestones", () => {
  let resets = 0;
  for (const seed of SEEDS) {
    const r = simulate({ ...arena(seed), milestones: true });
    for (const e of r.events.filter((x) => x.type === "reset")) {
      resets++;
      const u = r.state.units.find((x) => x.id === e.unit_id)!;
      expect(CHAMPIONS[u.champ]!.class).toBe("Assassin");
      const d = r.events.find((x) => x.type === "death" && x.t === e.t && (x.killer_id === e.unit_id || (x.assists as string[]).includes(e.unit_id as string)));
      expect(d).toBeTruthy();
    }
    const off = simulate(arena(seed)).events.filter((x) => x.type === "xp_gain" && x.source === "kill");
    for (const x of off) expect(x.amount).toBe(45); // KILL_XP, no bounty with milestones off
  }
  expect(resets).toBeGreaterThan(0);
});
```

Use the same roster fallback as Task 1 if no Assassin appears.

- [ ] **Step 2: Run and see them fail.** Run `npx vitest run tests/exp-milestones.test.ts`. Expected: FAIL, `bountyMult` is not exported.

- [ ] **Step 3: Implement.**
  - **Assassin reset:** in the Task 1 death loop, for each living Assassin among the killer and the assists, set `cd_q = 0` and `cd_w = 0`, multiply `cd_r` by `k.reset_r`, and emit `reset`.
  - **Bounty:** in `simulate.ts`, when `state.milestones` exists, scale the killer's amount by `bountyMult(u.level − killer.level, state.milestones.k)`, and each assister's by `bountyMult(u.level − asst.level, …)`. Without milestones, keep the plain `c.KILL_XP` and `c.ASSIST_XP`.

- [ ] **Step 4: Run the tests and see them pass.** Run `npm test`. Expected: typecheck and the whole vitest suite pass, and the gold hashes are unchanged.

- [ ] **Step 5: Commit** with the message `feat(sim): assassin takedown reset and level-gap XP bounty (milestones)`.

### Task 3: Refit the fast engine and role means (Manager)

**Files:**
- Modify: `apps/manager/js/fastsim.js` (the constants block printed by refit)
- Modify: `apps/manager/js/engine.ts:161-171` (`ROLE_MEANS`, its comment date, `ROLE_ADJ`)

**Interfaces:**
- Consumes: Tasks 1 and 2 (the sim with milestones on).
- Produces: fresh constants. No API changes.

- [ ] **Step 1: Run the refit.** Run `REFIT_OUT=/tmp/claude-1000/-home-d-pd-0055-Documents-Projects/78e95dc1-0d59-4464-9f5d-d5c8fa9aba68/scratchpad/refit-momentum.txt npm run manager:refit`.

  Expected: it prints a constants block and an `export const ROLE_MEANS = …` line. It takes a few minutes.

- [ ] **Step 2: Paste the results.**
  - Replace the matching constants in `fastsim.js` and `ROLE_MEANS` in `engine.ts`.
  - Update the measured-on date comments to 2026-12-03.
  - Re-centre `ROLE_ADJ` so each role's mean rating is 6. Use `tsx apps/manager/test/fit.mjs run 0 …` ratings by slot, as the `ROLE_ADJ` comment describes.

- [ ] **Step 3: Run the Manager suite.** Run `npm run manager:test`. Expected: every script prints `ok`.

  If a fast-engine calibration assertion fails because its window was set on the old numbers, widen the window only if the new value is the refit's honest output. Note the old and new values in the commit message.

- [ ] **Step 4: Commit** with the message `chore(manager): refit fast engine and ROLE_MEANS after class momentum`.

### Task 4: Measure and, if needed, retune

**Files:**
- Create: `apps/manager/test/kda-probe.mjs`. This is a measurement script, not a test, like `dmg-fit.mjs`.
- Modify, only if retuning: the values in `sim/milestones.ts` `MILESTONES.momentum`.

**Interfaces:**
- Consumes: Task 3.
- Produces: a report written to the ledger or task report. No API changes.

- [ ] **Step 1: Write the probe.** `tsx apps/manager/test/kda-probe.mjs probe <n> <offset>` plays `game(0, i)` through `runFull` and prints one JSON line. `kda-probe.mjs table < lines` prints a table.

  The probe must cover:
  - per role: kills, deaths and assists per minute; KDA; damage dealt and taken per minute
  - the largest momentum stack per game, from `momentum` events in `r.events`: report max and p99
  - per class: win rate

  A starting version is at `/tmp/claude-1000/-home-d-pd-0055-Documents-Projects/78e95dc1-0d59-4464-9f5d-d5c8fa9aba68/scratchpad/_kda-probe.mjs`. For class win rates, reuse `dmg-fit.mjs`'s `win` tally.

- [ ] **Step 2: Run 240 games** as 4 parallel probes of 60, then run the table.

  Baseline before the change:

  | Role | KDA |
  |---|---|
  | ADC | 6.6 |
  | Mid | 2.9 |
  | Jungle | 2.6 |
  | Top | 2.2 |
  | Support | 3.8 |

- [ ] **Step 3: Retune only if a class's win rate is above 55%.** Lower that class's per-stack values in `MILESTONES.momentum` by 0.01 at a time. Each time:
  1. Re-run Task 1's tests.
  2. Re-run the refit (Task 3, Steps 1 and 2).
  3. Re-run the probe.

  Stop when every class is at or below 55%. Record each value change.

- [ ] **Step 4: Commit** the probe, plus any retune and refit, with the message `test(manager): KDA/momentum probe; <retune summary or "no retune needed">`.

- [ ] **Step 5: Report the measurements:**
  - KDA by role, before and after
  - momentum stacks: max and p99
  - class win rates
  - any retunes
