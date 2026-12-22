/**
 * Q5 shared cast/move target + Q6 focus replacement / leash retarget + feel analyzer.
 */
import { describe, expect, it } from "vitest";
import { configOf, cluster, PIT, type UId } from "./acceptance/s2/_harness.js";
import {
  addFeelTrace,
  defaultEvenConfig,
  emptyFeelSummary,
  feelRates,
  simulate,
  summarizeFeelTraces,
  type AiTraceEvent,
} from "../sim/index.js";
import { matchConfig } from "../apps/manager/js/engine.js";
import { TEAMFIGHT_R3 } from "../sim/cadence.js";
import { brainDecide } from "../sim/ai/brain.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";

describe("Q6 focus replacement on the death-triggered L1", () => {
  it("a dead focus is replaced by a living enemy instead of staying null", () => {
    const sc = {
      T: 6,
      units: cluster(PIT, [
        { id: "blue:top" as UId, champ: "brannoch", auto: true },
        { id: "blue:mid" as UId, champ: "sedge", auto: true },
        { id: "blue:adc" as UId, champ: "huntress", auto: true },
        { id: "red:top" as UId, champ: "rhedan", auto: true },
        { id: "red:mid" as UId, champ: "tolle", auto: true },
        { id: "red:adc" as UId, champ: "maelis", auto: true },
      ]),
      damage: [{ tick: 22, source: "blue:mid" as UId, target: "red:top" as UId, raw: 5000 }],
    };
    const cfg = { ...configOf(sc), ai_trace: true } as ReturnType<typeof configOf>;
    const r = simulate(cfg);
    const trace = (r.ai_trace ?? []) as AiTraceEvent[];
    const deathT = r.events.find((e) => e.type === "death" && e.unit_id === "red:top")?.t as number;
    expect(deathT).toBeGreaterThan(0);
    const decisions = trace.filter((e) => e.type === "ai_decision" && e.unit_id === "blue:top") as Array<Record<string, any>>;
    const before = decisions.filter((e) => e.t < deathT && e.focus_id !== null);
    const after = decisions.filter((e) => e.t > deathT + 0.1);
    expect(before.length, "had a focus before the death").toBeGreaterThan(0);
    expect(after.length, "decisions after the death").toBeGreaterThan(0);
    expect(after.some((e) => e.focus_id !== null && e.focus_id !== "red:top"), "focus replaced").toBe(true);
  });
});

describe("focus continuity across death-triggered L1 while the fight continues", () => {
  it("does not clear the team focus at the death tick when the geometric fight is still active", () => {
    const sc = {
      T: 4,
      units: cluster(PIT, [
        { id: "blue:top" as UId, champ: "brannoch", auto: true },
        { id: "blue:mid" as UId, champ: "sedge", auto: true },
        { id: "red:top" as UId, champ: "rhedan", auto: true },
        { id: "red:mid" as UId, champ: "tolle", auto: true },
        { id: "red:adc" as UId, champ: "maelis", auto: true },
      ]),
      damage: [{ tick: 15, source: "blue:mid" as UId, target: "red:top" as UId, raw: 5000 }],
    };
    const cfg = { ...configOf(sc), ai_trace: true } as ReturnType<typeof configOf>;
    const r = simulate(cfg);
    const deathT = r.events.find((e) => e.type === "death" && e.unit_id === "red:top")?.t as number;
    expect(deathT).toBeGreaterThan(0);
    const decisions = (r.ai_trace ?? []).filter(
      (e) => e.type === "ai_decision" && e.unit_id === "blue:top",
    ) as Array<Record<string, any>>;
    const hadFocus = decisions.some((e) => e.t < deathT && e.focus_id !== null);
    expect(hadFocus).toBe(true);
    // Immediately after the death, with the fight still active, focus must stay set.
    const afterDeath = decisions.filter(
      (e) => e.t > deathT && e.t < deathT + 0.4 && e.fight_active === true,
    );
    expect(afterDeath.length).toBeGreaterThan(0);
    for (const e of afterDeath) expect(e.focus_id).not.toBeNull();
  });
});

describe("leashed target in attack range fights instead of idling", () => {
  it("returns Engage (chase_leashed_engage) with the held leashed target in range, Idle when out of range", () => {
    const st = simulate({
      ...defaultEvenConfig(20261122),
      ai_enabled: true,
      constants: { MATCH_T: 0 },
    }).state as unknown as Record<string, any>;
    st.t = 1;
    st.units = st.units.filter((x: any) => x.id === "blue:mid" || x.id === "red:mid");
    const me = st.units.find((x: any) => x.id === "blue:mid");
    const foe = st.units.find((x: any) => x.id === "red:mid");
    for (const x of st.units) {
      x.alive = true;
      x.hp = x.max_hp;
      x.status = { ...x.status, effects: [], spawn_shield_until: 0 };
      x.spawn_shield_until = 0;
      x.walk_from_pad_until = 0;
      x.ai_low_hp_retreat_since = undefined;
    }
    me.x = 12; me.y = 4; foe.x = 13; foe.y = 4; // d = 1, inside melee range
    const opts = {
      c: DEFAULT_CONSTANTS,
      commit: "engage" as const,
      focusId: foe.id,
      peelDiverId: null,
      peeling: false,
      tactic: "hold_the_pit" as const,
      fightIds: [me.id, foe.id],
      intentTarget: {},
      chase: { target_id: foe.id, start_x: 12, start_y: 4, start_t: 0, leashed: true, leash_skip: [{ id: foe.id, until: 5 }] },
    };
    const inRange = brainDecide(st as any, me, opts);
    expect(inRange.branch).toBe("chase_leashed_engage");
    expect(inRange.intent).toBe("Engage");
    foe.x = 20; foe.y = 4; // out of reach: hold Idle
    const out = brainDecide(st as any, me, opts);
    expect(out.branch).toBe("chase_leashed");
    expect(out.intent).toBe("Idle");
  });
});

describe("Q6 chase-stop memory survives turning to a near target", () => {
  it("does not re-chase the abandoned target within 2 s of the stop", () => {
    const at = (x: number, y: number, attrs = {}) => ({ champ: "sedge", level: 7, x, y, attrs: { teamwork: 90, ...attrs } });
    const sc = {
      T: 4,
      tactics: { blue: { preset: "hunt" as const, focus: "adc" as const } },
      units: {
        "blue:mid": at(15, PIT.y, { decision: 90 }),
        "blue:jungle": at(14.4, PIT.y + 0.6),
        "blue:adc": { ...at(8.5, PIT.y), auto: true },
        "red:adc": at(15.8, PIT.y),
        "red:mid": at(9.3, PIT.y),
        "red:jungle": at(14.6, PIT.y + 0.8),
      },
    };
    const r = simulate({ ...configOf(sc as Parameters<typeof configOf>[0]), ai_trace: true });
    const d = (r.ai_trace ?? []).filter((e) => e.type === "ai_decision" && e.unit_id === "blue:adc") as Array<Record<string, any>>;
    const stop = d.find((e) => e.branch === "chase_stop" && e.target_id === "red:adc");
    expect(stop).toBeTruthy();
    const after = d.filter((e) => e.t > stop!.t && e.t < stop!.t + 1.95);
    expect(after.some((e) => e.target_id === "red:mid")).toBe(true);
    expect(after.filter((e) => e.target_id === "red:adc")).toEqual([]);
  });
});

describe("S5 backline hold candidate cells (position_cells)", () => {
  it("picks a safer cell on the hold ring when the current bearing is inside an enemy's reach", () => {
    const base = simulate({
      ...defaultEvenConfig(20261122),
      ai_enabled: true,
      constants: { MATCH_T: 0 },
    }).state as unknown as Record<string, any>;
    base.t = 1;
    base.units = base.units.filter((x: any) =>
      ["blue:adc", "red:mid", "red:adc"].includes(x.id),
    );
    for (const x of base.units) {
      x.alive = true;
      x.hp = x.max_hp;
      x.status = { ...x.status, effects: [], spawn_shield_until: 0 };
      x.spawn_shield_until = 0;
      x.walk_from_pad_until = 0;
      x.ai_low_hp_retreat_since = undefined;
    }
    const me = base.units.find((x: any) => x.id === "blue:adc");
    const target = base.units.find((x: any) => x.id === "red:mid");
    const threat = base.units.find((x: any) => x.id === "red:adc");
    me.x = 12; me.y = 8; target.x = 16; target.y = 8; threat.x = 8; threat.y = 8;
    const opts = {
      c: DEFAULT_CONSTANTS,
      commit: "hold" as const,
      focusId: target.id,
      peelDiverId: null,
      peeling: false,
      tactic: "hold_the_pit" as const,
      fightIds: [me.id, target.id, threat.id],
      intentTarget: {},
      chase: null,
    };
    const run = (positionCells: boolean) => {
      base.config = { ...base.config, teamfight: { position_cells: positionCells } };
      return brainDecide(base as any, me, opts);
    };
    const off = run(false);
    const on = run(true);
    expect(off.branch).toBe("backline_kite_close");
    expect(on.branch).toBe("backline_kite_close");
    expect(off.waypoint).not.toBeNull();
    expect(on.waypoint).not.toBeNull();
    const dOff = Math.hypot(off.waypoint!.x - threat.x, off.waypoint!.y - threat.y);
    const dOn = Math.hypot(on.waypoint!.x - threat.x, on.waypoint!.y - threat.y);
    expect(dOn).toBeGreaterThan(dOff + 0.1);
  });
});

describe("Q5 cast target follows the brain movement target (perception gate preserved)", () => {
  it("Manager trace shows brain-sourced cast targets and fewer cast/move disagreements", () => {
    const cfg = matchConfig(
      {
        name: "A",
        plan: {},
        coach: 10,
        lineup: ["ivo", "mott", "quill", "huntress", "ysol"].map((champ, i) => ({
          id: `A${i}`, name: `A${i}`, champ, prof: 0.85, morale: 60, aggression: 60, resilience: 60, clutch: 60,
          aim: 70, reflexes: 70, execution: 70, decision: 70, positioning: 70, teamwork: 70,
        })),
      } as any,
      {
        name: "B",
        plan: {},
        coach: 10,
        lineup: ["brannoch", "kerrig", "sedge", "maelis", "saelo"].map((champ, i) => ({
          id: `B${i}`, name: `B${i}`, champ, prof: 0.85, morale: 60, aggression: 60, resilience: 60, clutch: 60,
          aim: 70, reflexes: 70, execution: 70, decision: 70, positioning: 70, teamwork: 70,
        })),
      } as any,
      4242,
    );
    const r = simulate({ ...cfg, ai_trace: true });
    const summary = summarizeFeelTraces([(r.ai_trace ?? []) as AiTraceEvent[]]);
    const rates = feelRates(summary);
    expect(summary.cast_target_sources.brain ?? 0).toBeGreaterThan(0);
    expect(summary.cast_move_mismatch / Math.max(1, summary.casts)).toBeLessThan(0.25);
    expect(rates.cast_apply_pct).toBe(100);
  });
});

describe("ult angle search (ult_angle_search flag)", () => {
  it("finds a shifted circle centre that catches more enemies than an enemy-centred aim", () => {
    const sc = {
      T: 2,
      units: {
        ["blue:mid" as UId]: { champ: "sedge", level: 7, x: 11, y: 4, auto: true },
        ["blue:top" as UId]: { champ: "brannoch", level: 7, x: 10.5, y: 4.5, auto: false },
        ["blue:jungle" as UId]: { champ: "kerrig", level: 7, x: 10.5, y: 3.5, auto: false },
        ["red:top" as UId]: { champ: "rhedan", level: 7, x: 13, y: 4, auto: false },
        ["red:mid" as UId]: { champ: "tolle", level: 7, x: 18.5, y: 4, auto: false },
        ["red:adc" as UId]: { champ: "maelis", level: 7, x: 16, y: 8, auto: false },
      },
      // Enemies stand still, so only the aim decides how many are caught.
      motor: {
        ["red:top" as UId]: { to: [[13, 4]] as [number, number][], hold_at_end: true },
        ["red:mid" as UId]: { to: [[18.5, 4]] as [number, number][], hold_at_end: true },
        ["red:adc" as UId]: { to: [[16, 8]] as [number, number][], hold_at_end: true },
      },
    };
    const run = (flag: boolean) => {
      const cfg = configOf(sc);
      const r = simulate({
        ...cfg,
        teamfight: { ...TEAMFIGHT_R3, ult_angle_search: flag },
        ai_trace: true,
      });
      return (r.ai_trace ?? []).filter(
        (e) => e.type === "ai_decision" && e.unit_id === "blue:mid" && (e as any).cast?.skill === "R",
      ) as Array<Record<string, any>>;
    };
    const off = run(false);
    const on = run(true);
    expect(on.length).toBeGreaterThan(0);
    // Without the search no enemy-centred aim may be worth an ult at all: that counts as 0 hits.
    expect(on[0]!.cast_angle_hits).toBeGreaterThan((off[0]?.cast_angle_hits as number | undefined) ?? 0);
    expect(on[0]!.cast_angle_hits).toBeGreaterThanOrEqual(3);
  });
});

describe("feel trace analyzer", () => {
  it("counts idle exposure, idle in range, focus gaps, ult opportunity cost and mismatches", () => {
    const trace: AiTraceEvent[] = [
      { t: 0.1, tick: 1, type: "ai_decision", unit_id: "blue:top", branch: "planner_idle", fight_active: false, fight_called: false, nearest_enemy_d: 20, enemy_in_range: false, r_ready: false, focus_id: null, cast: null, cast_applied: false, target_id: null, cast_trace: null },
      { t: 0.1, tick: 1, type: "ai_decision", unit_id: "blue:mid", branch: "chase_leashed", fight_active: true, fight_called: false, nearest_enemy_d: 2, enemy_in_range: true, r_ready: true, focus_id: null, cast: null, cast_applied: false, target_id: "red:mid", cast_trace: { reason: "ult_gate" } },
      { t: 0.1, tick: 1, type: "ai_decision", unit_id: "blue:adc", branch: "backline_engage", fight_active: true, fight_called: true, nearest_enemy_d: 4, enemy_in_range: true, r_ready: true, focus_id: "red:adc", cast: { skill: "Q", tier: "P4", target_id: "red:mid" }, cast_applied: true, target_id: "red:adc", cast_trace: { reason: null, target_source: "brain" } },
    ];
    const acc = emptyFeelSummary();
    addFeelTrace(acc, trace, 0.1);
    expect(acc.decisions).toBe(3);
    expect(acc.idle_decisions).toBe(2);
    expect(acc.idle_engaged_decisions).toBe(1);
    expect(acc.idle_in_range_decisions).toBe(1);
    expect(acc.idle_in_fight_decisions).toBe(1);
    expect(acc.focus_null_fight_decisions).toBe(1);
    expect(acc.focus_null_combat_decisions).toBe(1);
    expect(acc.focus_null_combat_uncalled_decisions).toBe(1);
    expect(acc.ult_ready_fight_decisions).toBe(2);
    expect(acc.ult_ready_combat_decisions).toBe(2);
    expect(acc.ult_ready_combat_in_range_decisions).toBe(2);
    expect(acc.ult_opportunities).toBe(2);
    expect(acc.ult_opportunities_cast).toBe(0);
    expect(acc.ult_opportunities_held).toBe(2);
    expect(acc.ult_opportunity_reasons.ult_gate).toBe(1);
    expect(acc.ult_no_cast_reasons.ult_gate).toBe(1);
    expect(acc.cast_move_mismatch).toBe(1);
    expect(acc.cast_target_sources.brain).toBe(1);
    const rates = feelRates(acc);
    expect(rates.idle_in_range_s_per_game).toBeCloseTo(0.1, 6);
    expect(rates.cast_move_mismatch_pct).toBe(100);
  });
});
