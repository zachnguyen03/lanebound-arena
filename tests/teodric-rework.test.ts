import { describe, expect, it } from "vitest";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import type { MatchConfig, UnitId } from "../sim/types.js";

function baseCfg(extra: Partial<MatchConfig> = {}): MatchConfig {
  return {
    ...defaultEvenConfig(7),
    ai_enabled: false,
    ...extra,
  };
}

describe("Teodric Rust-Breaker rework (Option A)", () => {
  it("Passive Rust shreds PRes per stack and Q Rust Bite triggers Rust Shatter at 3 stacks", () => {
    const teo = "blue:top" as UnitId;
    const foe = "red:top" as UnitId;

    const normal = simulate(
      baseCfg({
        constants: { MATCH_T: 1.0 },
        unit_overrides: {
          [teo]: { champ: "teodric", x: 12, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { champ: "brannoch", x: 13.4, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: teo, skill: "Q", target_id: foe, force_hit: true }],
      }),
    );
    const normalHit = normal.events.find((e) => e.type === "hit" && e.skill_id === "Rust Bite");
    const normalFoe = normal.state.units.find((u) => u.id === foe)!;
    expect(normalFoe.rust_stacks).toBe(1);
    expect(normal.events.some((e) => e.type === "rust_shatter")).toBe(false);

    // Build 3 stacks via autos, then cast Q to trigger Rust Shatter.
    const rusted = simulate(
      baseCfg({
        constants: { MATCH_T: 4.5 },
        unit_overrides: {
          [teo]: { champ: "teodric", x: 12, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 0.1 },
          [foe]: { champ: "brannoch", x: 13.4, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 35, source_id: teo, skill: "Q", target_id: foe, force_hit: true }],
      }),
    );
    const nonCritAutos = rusted.events
      .filter((e) => e.type === "hit" && e.skill_id === "auto" && !e.crit)
      .map((e) => Number(e.mitigated));
    expect(nonCritAutos.length).toBeGreaterThanOrEqual(3);
    expect(nonCritAutos[2]!).toBeGreaterThan(nonCritAutos[0]!);

    const shatterHit = rusted.events.find((e) => e.type === "hit" && e.skill_id === "Rust Bite");
    const shatterSlow = rusted.events.find((e) => e.type === "status_apply" && e.kind === "slow" && e.target_id === foe);
    expect(rusted.events.some((e) => e.type === "rust_shatter")).toBe(true);
    expect(Number(shatterHit?.mitigated)).toBeGreaterThan(Number(normalHit?.mitigated) * 1.4);
    expect(shatterSlow?.raw_duration).toBeCloseTo(1.5, 5);
  });

  it("W Oathguard grants +25% MS surge and applies Rust via thorns when auto-attacked", () => {
    const teo = "blue:top" as UnitId;
    const adc = "red:adc" as UnitId;

    const r = simulate(
      baseCfg({
        constants: { MATCH_T: 1.5 },
        unit_overrides: {
          [teo]: { champ: "teodric", x: 12, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999 },
          [adc]: { champ: "pell", x: 15, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 0.3, hp: 5000 },
        },
        scripted_casts: [{ tick: 1, source_id: teo, skill: "W" }],
      }),
    );
    const msBuff = r.events.find((e) => e.type === "ms_buff" && e.unit_id === teo);
    expect(msBuff?.pct).toBeCloseTo(0.25, 5);
    expect(msBuff?.duration_s).toBeCloseTo(2.0, 5);

    const redAdc = r.state.units.find((u) => u.id === adc)!;
    expect(redAdc.rust_stacks ?? 0).toBeGreaterThanOrEqual(1);
  });

  it("R Corrode applies 2 Rust stacks, 2.4s disarm, and triggers Rust Rupture (+25% dmg) vs 3 stacks", () => {
    const teo = "blue:top" as UnitId;
    const foe = "red:top" as UnitId;

    const normal = simulate(
      baseCfg({
        constants: { MATCH_T: 1.2 },
        unit_overrides: {
          [teo]: { champ: "teodric", x: 12, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { champ: "brannoch", x: 13.4, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: teo, skill: "R", aim_x: 13.4, aim_y: 8, force_hit: true }],
      }),
    );
    const normalHit = normal.events.find((e) => e.type === "hit" && e.skill_id === "Corrode");
    const normalFoe = normal.state.units.find((u) => u.id === foe)!;
    expect(normalFoe.rust_stacks).toBe(2);

    const ruptured = simulate(
      baseCfg({
        constants: { MATCH_T: 4.5 },
        unit_overrides: {
          [teo]: { champ: "teodric", x: 12, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 0.1 },
          [foe]: { champ: "brannoch", x: 13.4, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 35, source_id: teo, skill: "R", aim_x: 13.4, aim_y: 8, force_hit: true }],
      }),
    );
    const ruptureHit = ruptured.events.find((e) => e.type === "hit" && e.skill_id === "Corrode");
    expect(ruptured.events.some((e) => e.type === "rust_rupture")).toBe(true);
    expect(Number(ruptureHit?.mitigated)).toBeGreaterThan(Number(normalHit?.mitigated) * 1.25);
  });
});
