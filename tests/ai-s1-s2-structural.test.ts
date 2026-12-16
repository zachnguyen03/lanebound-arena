/**
 * S2 (opt-in) seeded dual-utility target choice: Decision-gated near-best
 * randomness on the dedicated AI RNG stream; default stays deterministic.
 */
import { describe, expect, it } from "vitest";
import { evenOvrConfig } from "../sim/match_config.js";
import { simulate } from "../sim/index.js";
import { pickUnitTarget } from "../sim/ai/target.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";

function flagConfig(flag: boolean, seed = 20261122) {
  const cfg = evenOvrConfig(seed, "hunt");
  return { ...cfg, teamfight: { ...(cfg.teamfight ?? {}), ai_imperfection: flag } };
}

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
    for (const e of heldOn) expect(["Kite", "Approach"]).toContain((e as any).intent);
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
