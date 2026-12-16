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

describe("feel trace analyzer", () => {
  it("counts idle exposure, idle in range, focus gaps, ult opportunity cost and mismatches", () => {
    const trace: AiTraceEvent[] = [
      { t: 0.1, tick: 1, type: "ai_decision", unit_id: "blue:top", branch: "planner_idle", fight_active: false, enemy_in_range: false, r_ready: false, focus_id: null, cast: null, cast_applied: false, target_id: null, cast_trace: null },
      { t: 0.1, tick: 1, type: "ai_decision", unit_id: "blue:mid", branch: "chase_leashed", fight_active: true, enemy_in_range: true, r_ready: true, focus_id: null, cast: null, cast_applied: false, target_id: "red:mid", cast_trace: { reason: "ult_gate" } },
      { t: 0.1, tick: 1, type: "ai_decision", unit_id: "blue:adc", branch: "backline_engage", fight_active: true, enemy_in_range: true, r_ready: true, focus_id: "red:adc", cast: { skill: "Q", tier: "P4", target_id: "red:mid" }, cast_applied: true, target_id: "red:adc", cast_trace: { reason: null, target_source: "brain" } },
    ];
    const acc = emptyFeelSummary();
    addFeelTrace(acc, trace, 0.1);
    expect(acc.decisions).toBe(3);
    expect(acc.idle_decisions).toBe(2);
    expect(acc.idle_in_range_decisions).toBe(1);
    expect(acc.idle_in_fight_decisions).toBe(1);
    expect(acc.focus_null_fight_decisions).toBe(1);
    expect(acc.ult_ready_fight_decisions).toBe(2);
    expect(acc.ult_no_cast_reasons.ult_gate).toBe(1);
    expect(acc.cast_move_mismatch).toBe(1);
    expect(acc.cast_target_sources.brain).toBe(1);
    const rates = feelRates(acc);
    expect(rates.idle_in_range_s_per_game).toBeCloseTo(0.1, 6);
    expect(rates.cast_move_mismatch_pct).toBe(100);
  });
});
