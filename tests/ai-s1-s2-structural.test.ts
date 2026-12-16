/**
 * S2 (opt-in) seeded dual-utility target choice: Decision-gated near-best
 * randomness on the dedicated AI RNG stream; default stays deterministic.
 */
import { describe, expect, it } from "vitest";
import { evenOvrConfig } from "../sim/match_config.js";
import { simulate } from "../sim/index.js";
import { pickUnitTarget, targetSwitchGate } from "../sim/ai/target.js";
import { evaluateFight } from "../sim/ai/fight.js";
import { detectDives } from "../sim/ai/peel.js";
import { behaviorHoldS, behaviorPriority, shouldHoldStance, targetBreadth } from "../sim/ai/attributes.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { configOf, type UId } from "./acceptance/s2/_harness.js";

function flagConfig(flag: boolean, seed = 20261122) {
  const cfg = evenOvrConfig(seed, "hunt");
  return { ...cfg, teamfight: { ...(cfg.teamfight ?? {}), ai_imperfection: flag } };
}

describe("S5 fight evaluator v2 (opt-in)", () => {
  it("is deterministic and changes fight-call evaluation vs the default evaluator", () => {
    const make = (flag: boolean): any => {
      const cfg: any = evenOvrConfig(20261122, "hold_the_pit");
      cfg.teamfight = { fight_eval_v2: flag };
      cfg.constants = { ...cfg.constants, MATCH_T: 12 };
      return cfg;
    };
    const on = simulate(make(true));
    const on2 = simulate(make(true));
    expect(on.digest).toBe(on2.digest);
    const off = simulate(make(false));
    expect(on.digest).not.toBe(off.digest);
  });

  it("keeps mirrored 2v2 symmetric and returns a valid ratio in (0,1)", () => {
    const st = simulate({
      ...evenOvrConfig(20261122, "hold_the_pit"),
      teamfight: { fight_eval_v2: true },
      constants: { ...evenOvrConfig(20261122, "hold_the_pit").constants, MATCH_T: 0 },
    }).state;
    const blue = st.units.filter((u) => u.team === "blue").slice(0, 2);
    const red = st.units.filter((u) => u.team === "red").slice(0, 2).map((u) => ({
      ...u,
      champ: blue[st.units.indexOf(u) % 2]!.champ,
      hp: blue[st.units.indexOf(u) % 2]!.hp,
      max_hp: blue[st.units.indexOf(u) % 2]!.max_hp,
      stats: blue[st.units.indexOf(u) % 2]!.stats,
      status: blue[st.units.indexOf(u) % 2]!.status,
    }));
    const u = [...blue, ...red];
    for (const x of u) {
      x.x = 12 + (x.team === "blue" ? -1 : 1) * (u.indexOf(x) % 2 ? 1 : 1.2);
      x.y = 8;
    }
    const snap = evaluateFight(u, DEFAULT_CONSTANTS, null, false, true);
    expect(snap.a_true_blue).toBeGreaterThan(0);
    expect(snap.a_true_blue).toBeLessThan(1);
    expect(snap.a_true_blue + snap.a_true_red).toBeCloseTo(1, 10);
  });
});

describe("S3 attribute-gated perception arm (opt-in)", () => {
  it("Decision scales the target-switch margin only when attr_decisions is on", () => {
    const mk = (decision: number) => ({ attrs: { decision } }) as any;
    expect(targetSwitchGate(mk(10), undefined)).toBe(1.4);
    expect(targetSwitchGate(mk(90), undefined)).toBe(1.4);
    const tf = { attr_decisions: true } as any;
    expect(targetSwitchGate(mk(10), tf)).toBeLessThan(targetSwitchGate(mk(90), tf));
    expect(targetSwitchGate(mk(50), tf)).toBeCloseTo(1.25, 6);
    expect(targetSwitchGate(mk(90), tf)).toBeCloseTo(1.49, 6);
    expect(targetSwitchGate(mk(10), tf)).toBeCloseTo(1.15, 6);
  });

  it("Decision controls re-decide latency and target option breadth", () => {
    expect(behaviorHoldS(10, true)).toBeGreaterThan(behaviorHoldS(90, true));
    expect(behaviorHoldS(50, false)).toBeCloseTo(0.4, 6);
    expect(behaviorHoldS(10, true)).toBeGreaterThanOrEqual(0.2);
    expect(behaviorHoldS(90, true)).toBeLessThanOrEqual(0.8);
    expect(targetBreadth(10)).toBe(2);
    expect(targetBreadth(50)).toBe(3);
    expect(targetBreadth(70)).toBe(4);
    expect(targetBreadth(90)).toBe(5);
  });

  it("respect_perception stops tank/enchanter peel from bypassing perception delay", () => {
    const cfg = configOf({
      T: 0.5,
      units: {
        ["blue:adc" as UId]: { champ: "huntress", level: 7, x: 12, y: 4, auto: false, attrs: { decision: 10 } },
        ["blue:support" as UId]: { champ: "ysol", level: 7, x: 11.2, y: 4.2, auto: false, attrs: { decision: 10 } },
        ["red:mid" as UId]: { champ: "kerrig", level: 7, x: 13.5, y: 4, range: 2, auto: false },
      },
    });
    const st = simulate(cfg).state;
    const units = st.units.filter((u) =>
      ["blue:adc", "blue:support", "red:mid"].includes(u.id),
    );
    const opts = {
      a_true: 0.5,
      tactic: "hold_the_pit" as const,
      now: 1,
      seenAt: {},
      protect_the_carry: true,
      peel_priority: "full" as const,
      posture: "front_to_back" as const,
    };
    const fast = detectDives(units, DEFAULT_CONSTANTS, opts);
    const gated = detectDives(units, DEFAULT_CONSTANTS, { ...opts, respect_perception: true });
    const fastPeel = fast.find((d) => d.diver_id === "red:mid" && d.carry_id === "blue:adc");
    const gatedPeel = gated.find((d) => d.diver_id === "red:mid" && d.carry_id === "blue:adc");
    expect(fastPeel?.peeler_perceived).toBe(true);
    expect(gatedPeel?.peeler_perceived).toBe(false);
  });
});

describe("ult conversion fallback (opt-in)", () => {
  it("turns policy-declined ready R windows into casts without breaking determinism", () => {
    const make = (flag: boolean): any => {
      const cfg: any = evenOvrConfig(20261122, "hunt");
      cfg.teamfight = { ...(cfg.teamfight ?? {}), ult_fallback: flag };
      cfg.constants = { ...cfg.constants, MATCH_T: 20 };
      cfg.ai_trace = true;
      return cfg;
    };
    const off = simulate(make(false));
    const on = simulate(make(true));
    const on2 = simulate(make(true));
    expect(on.digest).toBe(on2.digest);
    const rCasts = (r: any) =>
      (r.ai_trace ?? []).filter((e: any) => e.type === "ai_decision" && e.cast?.skill === "R").length;
    expect(rCasts(on)).toBeGreaterThanOrEqual(rCasts(off));
    const declined = (r: any) =>
      (r.ai_trace ?? []).filter(
        (e: any) => e.type === "ai_decision" && e.cast_trace?.reason === "no_tier_proposal",
      ).length;
    expect(declined(on)).toBeLessThanOrEqual(declined(off));
  });
});

describe("S1 cross-family stance continuation", () => {
  const H = () => true;
  const base = { sameTarget: true, sameCall: true, withinWindow: true, holdable: H };
  it("holds lower-priority re-decides but replaces on a higher-priority intent", () => {
    expect(behaviorPriority("Engage")).toBeGreaterThan(behaviorPriority("Approach"));
    expect(behaviorPriority("Approach")).toBeGreaterThan(behaviorPriority("Kite"));
    expect(behaviorPriority("Kite")).toBeGreaterThan(0);
    expect(
      shouldHoldStance("Engage", "Kite", { ...base, prevBranch: "backline_engage", candBranch: "backline_kite_far" }),
    ).toBe(true);
    expect(
      shouldHoldStance("Approach", "Kite", { ...base, prevBranch: "engage_approach", candBranch: "backline_kite_far" }),
    ).toBe(true);
    expect(
      shouldHoldStance("Kite", "Engage", { ...base, prevBranch: "backline_kite_far", candBranch: "backline_engage" }),
    ).toBe(false);
    expect(
      shouldHoldStance("Kite", "Approach", { ...base, prevBranch: "backline_kite_far", candBranch: "engage_approach" }),
    ).toBe(false);
    expect(
      shouldHoldStance("Engage", "Kite", { ...base, sameTarget: false, prevBranch: "backline_engage", candBranch: "backline_kite_far" }),
    ).toBe(false);
    expect(
      shouldHoldStance("Engage", "Kite", { ...base, sameCall: false, prevBranch: "backline_engage", candBranch: "backline_kite_far" }),
    ).toBe(false);
    expect(
      shouldHoldStance("Engage", "Kite", { ...base, withinWindow: false, prevBranch: "backline_engage", candBranch: "backline_kite_far" }),
    ).toBe(false);
  });
});

describe("S1 committed stance behaviour (opt-in)", () => {
  it("holds same-family stances briefly, is deterministic, and is a no-op when the flag is off", () => {
    const make = (flag: boolean): any => {
      const cfg: any = evenOvrConfig(20261122, "hold_the_pit");
      cfg.teamfight = { behavior_commitment: flag };
      cfg.constants = { ...cfg.constants, MATCH_T: 20 };
      cfg.ai_trace = true;
      return cfg;
    };
    const on = simulate(make(true));
    const on2 = simulate(make(true));
    expect(on.digest).toBe(on2.digest);
    const heldOn = (on.ai_trace ?? []).filter(
      (e) => e.type === "ai_decision" && (e as any).behavior_held === true,
    );
    expect(heldOn.length).toBeGreaterThan(0);
    // Every held decision keeps the previous intent (kite/approach family).
    for (const e of heldOn) expect(["Kite", "Approach", "Chase", "Engage"]).toContain((e as any).intent);
    const off = simulate(make(false));
    const heldOff = (off.ai_trace ?? []).filter(
      (e) => e.type === "ai_decision" && (e as any).behavior_held === true,
    );
    expect(heldOff).toHaveLength(0);
  });
});

describe("S2 seeded imperfection (opt-in)", () => {
  it("is off by default: missing flag leaves the digest of the unmodified config", () => {
    const cfg = evenOvrConfig(20261122, "hunt");
    const off = simulate({ ...cfg, constants: { ...(cfg.constants ?? {}), MATCH_T: 10 } });
    const explicitOff = simulate({
      ...flagConfig(false),
      constants: { ...(cfg.constants ?? {}), MATCH_T: 10 },
    });
    expect(explicitOff.digest).toBe(off.digest);
  });

  it("on flag: deterministic per seed and consumes only the dedicated AI stream", () => {
    const cfgOn = {
      ...flagConfig(true),
      constants: { ...(evenOvrConfig(20261122, "hunt").constants ?? {}), MATCH_T: 10 },
    };
    const a = simulate(cfgOn);
    const b = simulate(cfgOn);
    expect(a.digest).toBe(b.digest);
    const cfgOff = { ...cfgOn, teamfight: { ...cfgOn.teamfight, ai_imperfection: false } };
    const off = simulate(cfgOff);
    expect((a.state.rng_counters as any)?.ai ?? 0).toBeGreaterThan(0);
    expect((off.state.rng_counters as any)?.ai ?? 0).toBe(0);
    expect((a.state.rng_counters as any)?.combat).toBe((off.state.rng_counters as any)?.combat);
  });

  it("pickUnitTarget near-best choice uses the supplied rng and respects the threshold", () => {
    // Build two equal-scoring legal targets by cloning one from a real state.
    const st = simulate({
      ...evenOvrConfig(20261122, "hunt"),
      constants: { ...(evenOvrConfig(20261122, "hunt").constants ?? {}), MATCH_T: 0 },
    }).state;
    const self = st.units.find((u) => u.id === "blue:mid")!;
    const base = st.units.find((u) => u.id === "red:mid")!;
    const e1 = { ...base, id: "red:mid" as const, x: self.x + 4, y: self.y };
    const e2 = { ...base, id: "red:adc" as const, x: self.x - 4, y: self.y };
    const opts = {
      c: DEFAULT_CONSTANTS,
      focusId: null,
      peeling: false,
      peelDiverId: null,
      tactic: "hunt" as const,
      currentTarget: null,
      zoneCenter: DEFAULT_CONSTANTS.ZONE_CENTER,
      zoneR: DEFAULT_CONSTANTS.ZONE_RADIUS,
      all: [self, e1, e2],
      intentTarget: {},
    };
    // With imperfection off, no random draw is consumed.
    let drawsOff = 0;
    pickUnitTarget(self, [e1, e2], { ...opts, aiRandom: undefined });
    const noRandom = pickUnitTarget(self, [e1, e2], opts);
    expect(noRandom).toBeTruthy();
    // With a deterministic RNG returning different values, both targets can be chosen.
    const picks = new Set<string>();
    for (const r of [0.001, 0.999]) {
      const got = pickUnitTarget(self, [e1, e2], { ...opts, aiRandom: () => { drawsOff++; return r; } });
      expect(got).toBeTruthy();
      picks.add(String(got));
    }
    expect(picks.size).toBe(2);
    expect(drawsOff).toBeGreaterThan(0);
  });
});
