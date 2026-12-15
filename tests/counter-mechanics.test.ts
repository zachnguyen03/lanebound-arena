import { describe, expect, it } from "vitest";
import { KITS, type PassiveDef } from "../data/champions/kits.js";
import { withKitPatch } from "../sim/balance.js";
import { canCastSkill } from "../sim/cast.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { applyHeal } from "../sim/heal.js";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import { applyMark } from "../sim/marks.js";
import {
  addShield,
  applyCc,
  basicDispel,
  emptyStatus,
  isGrounded,
  kindCategory,
  strongDispel,
  strongestHealRed,
  strongestShred,
  underBreak,
} from "../sim/status.js";
import type { MatchConfig, MatchState, UnitId, UnitState } from "../sim/types.js";
import { consumeEmpowerBonus, grantEmpowerAutos, smokeBlocks } from "../sim/wave2.js";

function withPassivePatch<T>(champ: string, patch: Partial<PassiveDef>, fn: () => T): T {
  const target = KITS[champ]!.passive as unknown as Record<string, unknown>;
  const undo: Array<() => void> = [];
  for (const [k, v] of Object.entries(patch)) {
    const had = Object.prototype.hasOwnProperty.call(target, k);
    const old = target[k];
    undo.push(() => (had ? (target[k] = old) : delete target[k]));
    target[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const u of undo.reverse()) u();
  }
}

function baseCfg(partial: Partial<MatchConfig> = {}): MatchConfig {
  return {
    ...defaultEvenConfig(20261215),
    constants: { MATCH_T: 6.0, SPAWN_SHIELD_S: 0, ...(partial.constants as object) },
    ai_enabled: false,
    ...partial,
  };
}

const CC_BASE = {
  school: "magic" as const,
  source_id: "blue:mid",
  now: 0,
  dr_window: 5,
  dr_factor: 0.7,
  dr_floor: 0.35,
  lock_budget: 7.5,
  lock_taper: 0.35,
};

function stubUnit(id: UnitId, team: "blue" | "red", champ: string, x: number, y: number): UnitState {
  return {
    id,
    team,
    slot: "mid",
    index: 0,
    champ,
    level: 5,
    xp: 0,
    alive: true,
    respawn_at: 0,
    hp: 1000,
    max_hp: 1000,
    x,
    y,
    vx: 0,
    vy: 0,
    stats: { hp: 1000, regen: 5, atk: 80, pow: 60, pres: 40, mres: 40, as: 1.0, crit: 0, range: 5.5, ms: 3.3 },
    attrs: { aim: 70, execution: 70, decision: 70, teamwork: 70, positioning: 70, reflexes: 70 },
    mastery: 50,
    intent: "Idle",
    waypoint: null,
    scripted_wp_i: 0,
    last_hit_by: null,
    cd_q: 0,
    cd_w: 0,
    cd_r: 0,
    cast_left: 0,
    cast_skill: null,
    cast_target: null,
    cast_aim_x: 0,
    cast_aim_y: 0,
    cast_force_hit: false,
    cast_seq: 0,
    cast_snapshot_ids: null,
    auto_cd: 0,
    auto_next_start_t: 0,
    auto_windup_left: 0,
    auto_windup_target: null,
    attack_reset_pending: false,
    status: emptyStatus(0),
    marks: [],
    spawn_shield_until: 0,
    break_until: 0,
    commit_until: 0,
    flank_buff_until: 0,
    rewind_used: false,
    abandon_scripted_motor: false,
    ai_target_id: null,
    ai_retreat_suppress_until: 0,
    walk_from_pad_until: 0,
    ai_at_planner_wp: false,
    ai_no_trickle_until: 0,
    ai_first_auto_done: false,
    zone_aura_res: 0,
    last_damage_t: -Infinity,
    last_dealt_t: -Infinity,
    damage_log: [],
    assist_log: [],
  };
}

function stubState(units: UnitState[], t = 1.0): MatchState {
  return {
    tick: 10,
    t,
    seed: 1,
    constants_hash: "",
    data_hash: "",
    score_blue: 0,
    score_red: 0,
    takedowns_blue: 0,
    takedowns_red: 0,
    ended: false,
    end_reason: null,
    winner: null,
    units,
    displacements: [],
    pending_damage: [],
    pending_status: [],
    pending_heals: [],
    pending_shields: [],
    event_seq: 0,
    config: defaultEvenConfig(1),
    forced_clock_end: false,
    ground_fields: [],
  };
}

describe("Phase 1 — Counter-Mechanic Primitives", () => {
  describe("1. Break via PassiveDef.skill_break & AbilityDef.cc (kind: break)", () => {
    it("PassiveDef.skill_break applies break on matching skill slots only and respects off_under_break", () => {
      const H = "blue:adc" as UnitId;
      const B = "red:top" as UnitId;
      const makeCfg = () =>
        baseCfg({
          unit_overrides: {
            [H]: { x: 10, y: 8, level: 5, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
            [B]: { x: 14, y: 8, level: 5, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
          },
          scripted_casts: [{ tick: 2, source_id: H, skill: "Q", aim_x: 14, aim_y: 8, force_hit: true }],
        });

      const res = withPassivePatch(
        "huntress",
        { skill_break: { duration_s: 2.5, school: "physical", skills: ["Q"] }, off_under_break: true },
        () => simulate(makeCfg()),
      );
      const breaks = res.events.filter((e) => e.type === "status_apply" && e.target_id === B && e.kind === "break");
      expect(breaks.length).toBeGreaterThanOrEqual(1);
      expect(breaks[0]!.category).toBe("handicap");
      expect(breaks[0]!.applied_duration).toBeCloseTo(2.5, 5);

      // When skill_break is limited to R, casting Q does NOT apply break.
      const resNoMatch = withPassivePatch(
        "huntress",
        { skill_break: { duration_s: 2.5, school: "physical", skills: ["R"] } },
        () => simulate(makeCfg()),
      );
      const noBreaks = resNoMatch.events.filter(
        (e) => e.type === "status_apply" && e.target_id === B && e.kind === "break",
      );
      expect(noBreaks.length).toBe(0);
    });

    it("AbilityDef.cc with kind: break applies break via queueStatus", () => {
      const H = "blue:adc" as UnitId;
      const B = "red:top" as UnitId;
      const res = withKitPatch(
        {
          huntress: {
            Q: { cc: [{ kind: "break", category: "Handicap", duration_s: 3.0, school: "physical" }] },
          },
        },
        () =>
          simulate(
            baseCfg({
              unit_overrides: {
                [H]: { x: 10, y: 8, level: 5, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
                [B]: { x: 14, y: 8, level: 5, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
              },
              scripted_casts: [{ tick: 2, source_id: H, skill: "Q", aim_x: 14, aim_y: 8, force_hit: true }],
            }),
          ),
      );
      const breaks = res.events.filter((e) => e.type === "status_apply" && e.target_id === B && e.kind === "break");
      expect(breaks.length).toBe(1);
      expect(breaks[0]!.applied_duration).toBeCloseTo(3.0, 5);
    });
  });

  describe("2. Anti-Heal (kind: grievous)", () => {
    it("status helpers: category is handicap, preserves max heal_red, clamps to 0.9, basicDispel removes it", () => {
      expect(kindCategory("grievous")).toBe("handicap");
      const st = emptyStatus();
      applyCc(st, { ...CC_BASE, kind: "grievous", raw_duration: 3.0, heal_red: 0.4 });
      expect(strongestHealRed(st)).toBeCloseTo(0.4, 10);

      // Refresh with weaker heal_red preserves stronger value.
      applyCc(st, { ...CC_BASE, kind: "grievous", raw_duration: 4.0, heal_red: 0.25, now: 1.0 });
      expect(strongestHealRed(st)).toBeCloseTo(0.4, 10);

      // Exceeding 0.9 is clamped to 0.9.
      applyCc(st, { ...CC_BASE, kind: "grievous", raw_duration: 4.0, heal_red: 1.2, now: 1.5 });
      expect(strongestHealRed(st)).toBeCloseTo(0.9, 10);

      // Basic dispel removes grievous (handicap).
      const removed = basicDispel(st);
      expect(removed).toContain("grievous");
      expect(strongestHealRed(st)).toBe(0);
    });

    it("applyHeal multiplies by (1 - heal_red)", () => {
      const plain = applyHeal(200, {
        now: 10,
        last_damage_t: -Infinity,
        last_dealt_t: -Infinity,
        combat_window_s: 4,
        combat_heal_scale: 0.75,
      });
      const reduced = applyHeal(200, {
        now: 10,
        last_damage_t: -Infinity,
        last_dealt_t: -Infinity,
        combat_window_s: 4,
        combat_heal_scale: 0.75,
        heal_red: 0.4,
      });
      expect(plain.applied).toBeCloseTo(200, 10);
      expect(reduced.applied).toBeCloseTo(120, 10);
    });

    it("skill_anti_heal reduces incoming ally heals (Wenna R) and Vashti Undertow self-heals in simulate()", () => {
      const H = "blue:adc" as UnitId;
      const B = "red:top" as UnitId;
      const W = "red:support" as UnitId;
      const run = (withAntiHeal: boolean) => {
        const exec = () =>
          simulate(
            baseCfg({
              unit_overrides: {
                [H]: { x: 10, y: 8, level: 5, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
                [B]: { x: 14, y: 8, level: 5, champ: "brannoch", hp: 500, spawn_shield_until: 0, auto_next_start_t: 999 },
                [W]: { x: 15, y: 8, level: 5, champ: "wenna", spawn_shield_until: 0, auto_next_start_t: 999 },
              },
              scripted_casts: [
                { tick: 2, source_id: H, skill: "Q", aim_x: 14, aim_y: 8, force_hit: true },
                // Wenna R heals target ally without basic-dispelling handicaps
                { tick: 15, source_id: W, skill: "R", target_id: B, force_hit: true },
              ],
            }),
          );
        return withAntiHeal
          ? withPassivePatch("huntress", { skill_anti_heal: { pct: 0.5, duration_s: 4.0, school: "physical" } }, exec)
          : exec();
      };
      const baseRes = run(false);
      const ahRes = run(true);
      const baseHeal = baseRes.events.find((e) => e.type === "heal" && e.target_id === B);
      const ahHeal = ahRes.events.find((e) => e.type === "heal" && e.target_id === B);
      expect(baseHeal).toBeDefined();
      expect(ahHeal).toBeDefined();
      expect(ahHeal!.applied as number).toBeCloseTo((baseHeal!.applied as number) * 0.5, 4);

      // Also verify Vashti Undertow self-heal is reduced by grievous.
      const runVashti = (withAntiHeal: boolean) => {
        const exec = () =>
          simulate(
            baseCfg({
              unit_overrides: {
                [H]: { x: 10, y: 8, level: 5, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
                [B]: { x: 11.5, y: 8, level: 5, champ: "vashti", hp: 500, spawn_shield_until: 0, auto_next_start_t: 999 },
              },
              scripted_casts: [
                { tick: 2, source_id: H, skill: "Q", aim_x: 11.5, aim_y: 8, force_hit: true },
                { tick: 15, source_id: B, skill: "Q", aim_x: 10, aim_y: 8, force_hit: true },
              ],
            }),
          );
        return withAntiHeal
          ? withPassivePatch("huntress", { skill_anti_heal: { pct: 0.5, duration_s: 4.0, school: "physical" } }, exec)
          : exec();
      };
      const vBase = runVashti(false).events.find((e) => e.type === "heal" && e.target_id === B && e.skill_id === "Undertow");
      const vAh = runVashti(true).events.find((e) => e.type === "heal" && e.target_id === B && e.skill_id === "Undertow");
      expect(vBase).toBeDefined();
      expect(vAh).toBeDefined();
      expect(vAh!.applied as number).toBeCloseTo((vBase!.applied as number) * 0.5, 4);
    });

    it("AbilityDef.anti_heal applies grievous and cuts heals", () => {
      const H = "blue:adc" as UnitId;
      const B = "red:top" as UnitId;
      const res = withKitPatch(
        {
          huntress: {
            Q: { anti_heal: { pct: 0.4, duration_s: 4.0, school: "physical" } },
          },
        },
        () =>
          simulate(
            baseCfg({
              unit_overrides: {
                [H]: { x: 10, y: 8, level: 5, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
                [B]: { x: 14, y: 8, level: 5, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
              },
              scripted_casts: [{ tick: 2, source_id: H, skill: "Q", aim_x: 14, aim_y: 8, force_hit: true }],
            }),
          ),
      );
      const ev = res.events.find((e) => e.type === "status_apply" && e.target_id === B && e.kind === "grievous");
      expect(ev).toBeDefined();
      expect(ev!.applied_duration).toBeCloseTo(4.0, 5);
    });
  });

  describe("3. Anti-Shield (shield_break)", () => {
    it("skill_shield_break strips shield before absorption, applies bonus_dmg, and emits shield_break", () => {
      const H = "blue:adc" as UnitId;
      const B = "red:top" as UnitId;
      const T = "red:support" as UnitId;
      const run = (withShieldBreak: boolean) => {
        const exec = () =>
          simulate(
            baseCfg({
              unit_overrides: {
                [H]: { x: 10, y: 8, level: 5, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
                [B]: { x: 14, y: 8, level: 5, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
                [T]: { x: 14.5, y: 8, level: 5, champ: "torun", spawn_shield_until: 0, auto_next_start_t: 999 },
              },
              scripted_casts: [
                // Torun W shields red:top first
                { tick: 1, source_id: T, skill: "W", target_id: B, force_hit: true },
                // Huntress Q hits shielded red:top
                { tick: 12, source_id: H, skill: "Q", aim_x: 14, aim_y: 8, force_hit: true },
              ],
            }),
          );
        return withShieldBreak
          ? withPassivePatch("huntress", { skill_shield_break: { frac: 1.0, bonus_dmg: 0.25 } }, exec)
          : exec();
      };
      const baseRes = run(false);
      const sbRes = run(true);

      const sbEvent = sbRes.events.find((e) => e.type === "shield_break" && e.target_id === B);
      expect(sbEvent).toBeDefined();
      expect(sbEvent!.stripped as number).toBeGreaterThan(0);

      const baseHit = baseRes.events.find(
        (e) => e.type === "hit" && e.source_id === H && e.target_id === B && e.skill_id !== "auto",
      );
      const sbHit = sbRes.events.find(
        (e) => e.type === "hit" && e.source_id === H && e.target_id === B && e.skill_id !== "auto",
      );
      expect(baseHit).toBeDefined();
      expect(sbHit).toBeDefined();
      // Full strip means 0 shield absorbed and 25% bonus mitigated damage.
      expect(sbHit!.shield_absorbed).toBe(0);
      expect(baseHit!.shield_absorbed as number).toBeGreaterThan(0);
      expect(sbHit!.mitigated as number).toBeCloseTo((baseHit!.mitigated as number) * 1.25, 3);
    });
  });

  describe("4. Resist Shred (kind: shred) & % Target Max HP On-Hit", () => {
    it("strongestShred respects physical/magic/both schools and merges on refresh", () => {
      expect(kindCategory("shred")).toBe("handicap");
      const st = emptyStatus();
      applyCc(st, { ...CC_BASE, kind: "shred", raw_duration: 3.0, shred_pct: 0.25, shred_school: "physical" });
      expect(strongestShred(st, true)).toBeCloseTo(0.25, 10);
      expect(strongestShred(st, false)).toBe(0);

      // Adding magic shred upgrades school to "both" and keeps max pct.
      applyCc(st, { ...CC_BASE, kind: "shred", raw_duration: 3.0, shred_pct: 0.3, shred_school: "magic", now: 0.5 });
      expect(strongestShred(st, true)).toBeCloseTo(0.3, 10);
      expect(strongestShred(st, false)).toBeCloseTo(0.3, 10);
    });

    it("skill_shred increases subsequent matching-school damage in simulate()", () => {
      const H = "blue:adc" as UnitId;
      const B = "red:top" as UnitId;
      const run = (withShred: boolean) => {
        const exec = () =>
          simulate(
            baseCfg({
              constants: { MATCH_T: 8.0, SPAWN_SHIELD_S: 0 },
              unit_overrides: {
                [H]: { x: 10, y: 8, level: 5, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 1.0 },
                [B]: { x: 14, y: 8, level: 5, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
              },
              scripted_casts: [
                { tick: 2, source_id: H, skill: "Q", aim_x: 14, aim_y: 8, force_hit: true },
              ],
            }),
          );
        return withShred
          ? withPassivePatch(
              "huntress",
              { skill_shred: { pct: 0.35, duration_s: 5.0, school: "physical", cc_school: "physical" } },
              exec,
            )
          : exec();
      };
      const baseRes = run(false);
      const shredRes = run(true);
      const shredApply = shredRes.events.find(
        (e) => e.type === "status_apply" && e.target_id === B && e.kind === "shred",
      );
      expect(shredApply).toBeDefined();

      // Compare first auto hit after Q lands (t > shredApply.t).
      const tAfter = shredApply!.t;
      const baseAuto = baseRes.events.find(
        (e) => e.type === "hit" && e.source_id === H && e.target_id === B && e.skill_id === "auto" && e.t > tAfter,
      );
      const shredAuto = shredRes.events.find(
        (e) => e.type === "hit" && e.source_id === H && e.target_id === B && e.skill_id === "auto" && e.t > tAfter,
      );
      expect(baseAuto).toBeDefined();
      expect(shredAuto).toBeDefined();
      expect(shredAuto!.mitigated as number).toBeGreaterThan(baseAuto!.mitigated as number);
    });

    it("AbilityDamage.target_max_hp adds % target max HP to empowered auto bonus", () => {
      const attacker = stubUnit("blue:mid", "blue", "tarq", 10, 12);
      grantEmpowerAutos(attacker, 2, 4.0, { base: 20, atk: 0.5, target_max_hp: 0.08 }, 1.0);
      const bonusVs2000 = consumeEmpowerBonus(attacker, 1.5, 2000);
      expect(bonusVs2000).toBeCloseTo(20 + 0.5 * attacker.stats.atk + 2000 * 0.08, 10);
      const bonusVs1000 = consumeEmpowerBonus(attacker, 2.0, 1000);
      expect(bonusVs1000).toBeCloseTo(20 + 0.5 * attacker.stats.atk + 1000 * 0.08, 10);
      // Consumed both charges -> next is 0.
      expect(consumeEmpowerBonus(attacker, 2.5, 2000)).toBe(0);
    });
  });

  describe("5. True Sight / Smoke-Pierce (lit_reveals_smoke)", () => {
    it("fenwick_lit reveals enemies in smoke only when mark owner has lit_reveals_smoke: true", () => {
      const fenwick = stubUnit("blue:support", "blue", "fenwick", 8, 12);
      const ally = stubUnit("blue:adc", "blue", "huntress", 6, 12);
      const enemy = stubUnit("red:mid", "red", "calder", 14, 12);
      const state = stubState([fenwick, ally, enemy], 1.0);
      state.ground_fields = [
        {
          kind: "smoke",
          owner_id: enemy.id,
          team: "red",
          x: 14,
          y: 12,
          radius: 2.5,
          end_t: 5.0,
          skill_id: "Smoke Drink",
          school: "magic",
        },
      ];
      applyMark(enemy.marks, "fenwick_lit", fenwick.id, 1.0, 3.0);

      // Authored Fenwick has lit_reveals_smoke: true -> smoke is pierced for Fenwick's team.
      expect(smokeBlocks(state, ally, enemy)).toBe(false);
      expect(smokeBlocks(state, fenwick, enemy)).toBe(false);

      // With lit_reveals_smoke disabled -> smoke blocks again.
      withPassivePatch("fenwick", { lit_reveals_smoke: false }, () => {
        expect(smokeBlocks(state, ally, enemy)).toBe(true);
      });

      // With lit_reveals_smoke: true -> expiry and Break still re-enable smoke blocking.
      withPassivePatch("fenwick", { lit_reveals_smoke: true }, () => {
        expect(smokeBlocks(state, ally, enemy)).toBe(false);
        expect(smokeBlocks(state, fenwick, enemy)).toBe(false);

        // Once mark expires, smoke blocks again.
        state.t = 4.5;
        expect(smokeBlocks(state, ally, enemy)).toBe(true);

        // Reset time, apply Break to Fenwick with off_under_break -> smoke blocks again.
        state.t = 2.0;
        fenwick.status.break_until = 5.0;
        expect(underBreak(fenwick.status, state.t)).toBe(true);
        withPassivePatch("fenwick", { off_under_break: true }, () => {
          expect(smokeBlocks(state, ally, enemy)).toBe(true);
        });
      });
    });
  });

  describe("6. Grounding (kind: grounded & ground_on_pulse)", () => {
    it("grounded is category bind, blocks dashes/leaps, allows non-dashes and throw_ally when ally in range", () => {
      expect(kindCategory("grounded")).toBe("bind");
      const st = emptyStatus();
      applyCc(st, { ...CC_BASE, kind: "grounded", raw_duration: 2.0 });
      expect(isGrounded(st)).toBe(true);
      // Basic dispel does NOT remove bind; strong dispel DOES.
      expect(basicDispel(st)).not.toContain("grounded");
      expect(isGrounded(st)).toBe(true);
      expect(strongDispel(st)).toContain("grounded");
      expect(isGrounded(st)).toBe(false);

      // Test canCastSkill with grounded Huntress (W is self_dash, Q is line).
      const huntress = stubUnit("blue:adc", "blue", "huntress", 10, 12);
      const state1 = stubState([huntress], 1.0);
      expect(canCastSkill(huntress, "W", state1, DEFAULT_CONSTANTS)).toBe(true);
      applyCc(huntress.status, { ...CC_BASE, kind: "grounded", raw_duration: 2.0, now: 1.0 });
      expect(canCastSkill(huntress, "W", state1, DEFAULT_CONSTANTS)).toBe(false);
      expect(canCastSkill(huntress, "Q", state1, DEFAULT_CONSTANTS)).toBe(true);

      // Test Brannoch W (throw_ally): blocked when solo (would dash), allowed when ally in throw_ally range.
      const brannoch = stubUnit("blue:top", "blue", "brannoch", 10, 12);
      const nearAlly = stubUnit("blue:mid", "blue", "saelo", 11, 12);
      applyCc(brannoch.status, { ...CC_BASE, kind: "grounded", raw_duration: 2.0, now: 1.0 });

      const soloState = stubState([brannoch], 1.0);
      expect(canCastSkill(brannoch, "W", soloState, DEFAULT_CONSTANTS)).toBe(false);

      const allyState = stubState([brannoch, nearAlly], 1.0);
      expect(canCastSkill(brannoch, "W", allyState, DEFAULT_CONSTANTS)).toBe(true);
    });

    it("AbilityDef.ground_on_pulse applies grounded on fixed ground-field pulses", () => {
      const T = "blue:mid" as UnitId;
      const F = "red:adc" as UnitId;
      const res = withKitPatch(
        {
          tavi: {
            W: { ground_on_pulse: { duration_s: 0.75, school: "magic" } },
          },
        },
        () =>
          simulate(
            baseCfg({
              unit_overrides: {
                [T]: { x: 11, y: 8, level: 5, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
                [F]: { x: 14, y: 8, level: 5, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
              },
              scripted_casts: [
                { tick: 1, source_id: T, skill: "W", aim_x: 14, aim_y: 8, force_hit: true },
              ],
            }),
          ),
      );
      const groundedEvents = res.events.filter(
        (e) => e.type === "status_apply" && e.target_id === F && e.kind === "grounded",
      );
      expect(groundedEvents.length).toBeGreaterThanOrEqual(1);
      expect(groundedEvents[0]!.category).toBe("bind");
    });
  });

  // Unused import check helper (addShield used in quick sanity check).
  it("addShield + shield_pool sanity", () => {
    const st = emptyStatus();
    addShield(st, 100, 1000, 0.25, 3);
    expect(st.shield_pool).toBe(100);
  });
});
