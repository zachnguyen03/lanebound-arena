import { describe, expect, it } from "vitest";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import { hasKind } from "../sim/status.js";
import type { MatchConfig, UnitId } from "../sim/types.js";

function baseCfg(extra: Partial<MatchConfig> = {}): MatchConfig {
  return {
    ...defaultEvenConfig(20261220),
    ai_enabled: false,
    ...extra,
  };
}

const ALL_IDS: UnitId[] = [
  "blue:top",
  "blue:jungle",
  "blue:mid",
  "blue:adc",
  "blue:support",
  "red:top",
  "red:jungle",
  "red:mid",
  "red:adc",
  "red:support",
];

function parkOthers(cfg: MatchConfig, keep: UnitId[]): void {
  const keepSet = new Set(keep);
  cfg.unit_overrides ??= {};
  for (const id of ALL_IDS) {
    if (keepSet.has(id)) continue;
    cfg.unit_overrides[id] = {
      ...(cfg.unit_overrides[id] ?? {}),
      x: id.startsWith("blue") ? 1.5 : 22.5,
      y: id.startsWith("blue") ? 1.5 : 13.5,
      spawn_shield_until: 0,
      auto_next_start_t: 999,
    };
  }
}

describe("Ysol rework — monk / Kilnhold healer", () => {
  it("Q Kiln Bell heals Ysol and allies in the cone, silences enemies, and Inner Peace grants 10% DR", () => {
    const ysol = "blue:support" as UnitId;
    const allyIn = "blue:adc" as UnitId;
    const allyOut = "blue:top" as UnitId;
    const foe = "red:mid" as UnitId;

    const cfg = baseCfg({
      constants: { MATCH_T: 1.2 },
      unit_overrides: {
        [ysol]: { champ: "ysol", x: 10, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999 },
        [allyIn]: { champ: "huntress", x: 12, y: 8, level: 7, hp: 500, spawn_shield_until: 0, auto_next_start_t: 999 },
        [allyOut]: { champ: "isra", x: 5, y: 8, level: 7, hp: 500, spawn_shield_until: 0, auto_next_start_t: 999 },
        [foe]: { champ: "brannoch", x: 14, y: 8, level: 7, hp: 5000, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_casts: [{ tick: 1, source_id: ysol, skill: "Q", target_id: foe, force_hit: true }],
    });
    parkOthers(cfg, [ysol, allyIn, allyOut, foe]);
    const r = simulate(cfg);

    expect(r.events.some((e) => e.type === "hit" && e.skill_id === "Kiln Bell" && e.target_id === foe)).toBe(true);
    const silence = r.events.find((e) => e.type === "status_apply" && e.kind === "silence" && e.target_id === foe);
    expect(silence?.raw_duration).toBeCloseTo(1.0, 5);

    for (const id of [ysol, allyIn]) {
      expect(r.events.some((e) => e.type === "heal" && e.skill_id === "Kiln Bell" && e.target_id === id)).toBe(true);
      const peace = r.events.find(
        (e) => e.type === "dr_buff" && e.skill_id === "Inner Peace" && e.unit_id === id && e.t >= 0.3,
      );
      expect(peace).toBeDefined();
      expect(peace!.pct).toBeCloseTo(0.1, 5);
      expect(peace!.duration_s).toBeCloseTo(2.0, 5);
    }
    expect(r.events.some((e) => e.type === "heal" && e.skill_id === "Kiln Bell" && e.target_id === allyOut)).toBe(false);
    expect(r.events.some((e) => e.type === "dr_buff" && e.skill_id === "Inner Peace" && e.unit_id === allyOut)).toBe(false);
  });

  it("W Karmic Debt slows enemies and applies Weaken (20% less outgoing damage)", () => {
    const ysol = "blue:support" as UnitId;
    const ally = "blue:adc" as UnitId;
    const foe = "red:mid" as UnitId;

    const base = baseCfg({
      constants: { MATCH_T: 1.2 },
      unit_overrides: {
        [ysol]: { champ: "ysol", x: 10, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999 },
        [ally]: { champ: "huntress", x: 12, y: 8, level: 7, hp: 5000, spawn_shield_until: 0, auto_next_start_t: 999 },
        [foe]: { champ: "brannoch", x: 14, y: 8, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_damage: [{ tick: 10, source_id: foe, target_id: ally, raw: 500 }],
    });
    parkOthers(base, [ysol, ally, foe]);
    const plain = simulate(base);
    const plainHit = plain.events.find(
      (e) => e.type === "hit" && e.skill_id === "scripted" && e.source_id === foe && e.target_id === ally,
    );
    expect(plainHit).toBeDefined();

    const cursed = baseCfg({
      constants: { MATCH_T: 1.2 },
      unit_overrides: {
        [ysol]: { champ: "ysol", x: 10, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999 },
        [ally]: { champ: "huntress", x: 12, y: 8, level: 7, hp: 5000, spawn_shield_until: 0, auto_next_start_t: 999 },
        [foe]: { champ: "brannoch", x: 14, y: 8, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_casts: [{ tick: 1, source_id: ysol, skill: "W", aim_x: 14, aim_y: 8, force_hit: true }],
      scripted_damage: [{ tick: 10, source_id: foe, target_id: ally, raw: 500 }],
    });
    parkOthers(cursed, [ysol, ally, foe]);
    const r = simulate(cursed);

    const weaken = r.events.find((e) => e.type === "weaken_apply" && e.source_id === ysol && e.target_id === foe);
    expect(weaken).toBeDefined();
    expect(weaken!.pct).toBeCloseTo(0.2, 5);
    expect(weaken!.duration_s).toBeCloseTo(3.5, 5);
    const slow = r.events.find((e) => e.type === "status_apply" && e.kind === "slow" && e.target_id === foe);
    expect(slow).toBeDefined();
    expect(slow!.raw_duration).toBeCloseTo(2.5, 5);
    expect(r.events.some((e) => e.type === "hit" && e.skill_id === "Karmic Debt" && e.target_id === foe)).toBe(true);

    const cursedHit = r.events.find(
      (e) => e.type === "hit" && e.skill_id === "scripted" && e.source_id === foe && e.target_id === ally,
    );
    expect(cursedHit).toBeDefined();
    expect(Number(cursedHit!.mitigated)).toBeCloseTo(Number(plainHit!.mitigated) * 0.8, 5);
  });

  it("R Great Vow is global: heals, strong-dispels, and grants 20% DR + 25% MS to every living ally anywhere", () => {
    const ysol = "blue:support" as UnitId;
    const top = "blue:top" as UnitId;
    const jungle = "blue:jungle" as UnitId;
    const mid = "blue:mid" as UnitId;
    const adc = "blue:adc" as UnitId;
    const foe = "red:mid" as UnitId;
    const allies = [ysol, top, jungle, mid, adc];

    const cfg = baseCfg({
      constants: { MATCH_T: 1.6 },
      unit_overrides: {
        [ysol]: { champ: "ysol", x: 10, y: 8, level: 7, hp: 500, spawn_shield_until: 0, auto_next_start_t: 999 },
        [top]: { champ: "brannoch", x: 1.5, y: 1.5, level: 7, hp: 600, spawn_shield_until: 0, auto_next_start_t: 999 },
        [jungle]: { champ: "sedge", x: 22.5, y: 1.5, level: 7, hp: 600, spawn_shield_until: 0, auto_next_start_t: 999 },
        [mid]: { champ: "helvar", x: 1.5, y: 13, level: 7, hp: 600, spawn_shield_until: 0, auto_next_start_t: 999 },
        [adc]: { champ: "huntress", x: 22.5, y: 13, level: 7, hp: 600, spawn_shield_until: 0, auto_next_start_t: 999 },
        [foe]: { champ: "brannoch", x: 14, y: 8, level: 7, hp: 5000, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_cc: [{ tick: 1, target_id: top, kind: "sleep", duration: 2.0 }],
      scripted_casts: [{ tick: 2, source_id: ysol, skill: "R", target_id: top, force_hit: true }],
    });
    parkOthers(cfg, [ysol, top, jungle, mid, adc, foe]);
    // Restore the explicit override positions after parkOthers (parkOthers only fills missing overrides,
    // so keep the explicit values above intact).
    const r = simulate(cfg);

    const global = r.events.find((e) => e.type === "global_buff" && e.source_id === ysol && e.skill_id === "Great Vow");
    expect(global).toBeDefined();
    expect((global!.targets as string[]).slice().sort()).toEqual(allies.slice().sort());
    expect((global!.targets as string[]).includes(foe)).toBe(false);

    expect(r.events.some((e) => e.type === "dispel" && e.source_id === ysol && e.target_id === top && e.strength === "strong")).toBe(true);
    expect(hasKind(r.state.units.find((u) => u.id === top)!.status, "sleep")).toBe(false);

    for (const id of allies) {
      expect(r.events.some((e) => e.type === "heal" && e.skill_id === "Great Vow" && e.target_id === id)).toBe(true);
      const dr = r.events.find((e) => e.type === "dr_buff" && e.skill_id === "Great Vow" && e.unit_id === id);
      expect(dr).toBeDefined();
      expect(dr!.pct).toBeCloseTo(0.2, 5);
      expect(dr!.duration_s).toBeCloseTo(3.5, 5);
      const ms = r.events.find((e) => e.type === "ms_buff" && e.skill_id === "Great Vow" && e.unit_id === id);
      expect(ms).toBeDefined();
      expect(ms!.pct).toBeCloseTo(0.25, 5);
      expect(ms!.duration_s).toBeCloseTo(3.5, 5);
      expect(
        r.events.some(
          (e) => e.type === "dr_buff" && e.skill_id === "Inner Peace" && e.unit_id === id && Number(e.pct) === 0.1,
        ),
      ).toBe(true);
    }
    expect(r.events.some((e) => e.type === "heal" && e.skill_id === "Great Vow" && e.target_id === foe)).toBe(false);
    expect(r.events.some((e) => e.type === "dr_buff" && e.skill_id === "Great Vow" && e.unit_id === foe)).toBe(false);
    expect(r.events.some((e) => e.type === "ms_buff" && e.skill_id === "Great Vow" && e.unit_id === foe)).toBe(false);
  });
});
