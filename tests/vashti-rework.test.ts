import { describe, expect, it } from "vitest";
import { defaultEvenConfig, simulate } from "../sim/index.js";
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

describe("Vashti rework - Lady of the Tides", () => {
  it("Q Riptide Spin pulls enemies inward, creates a Tide Pool, and Undertow heals 14% inside Tide", () => {
    const v = "blue:top" as UnitId;
    const foe = "red:adc" as UnitId;
    const cfg = baseCfg({
      constants: { MATCH_T: 1.0 },
      unit_overrides: {
        [v]: { champ: "vashti", x: 10, y: 8, level: 7, hp: 500, spawn_shield_until: 0, auto_next_start_t: 999 },
        [foe]: { champ: "huntress", x: 11.5, y: 8, level: 7, hp: 8000, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_casts: [{ tick: 1, source_id: v, skill: "Q", force_hit: true }],
    });
    parkOthers(cfg, [v, foe]);
    const r = simulate(cfg);

    const foeUnit = r.state.units.find((u) => u.id === foe)!;
    expect(foeUnit.x).toBeCloseTo(11.0, 4);
    expect(foeUnit.y).toBeCloseTo(8, 4);

    const zone = r.events.find((e) => e.type === "tide_zone_start" && e.kind === "tide_pool" && e.unit_id === v);
    expect(zone).toBeDefined();
    expect(zone!.x).toBeCloseTo(10, 5);
    expect(zone!.y).toBeCloseTo(8, 5);
    expect(zone!.radius).toBeCloseTo(2, 5);
    expect(Number(zone!.until) - Number(zone!.t)).toBeCloseTo(2.5, 5);

    const hit = r.events.find((e) => e.type === "hit" && e.skill_id === "Riptide Spin" && e.target_id === foe);
    const heal = r.events.find((e) => e.type === "heal" && e.skill_id === "Undertow" && e.source_id === v);
    expect(hit).toBeDefined();
    expect(heal).toBeDefined();
    expect(heal!.tide).toBe(true);
    expect(Number(heal!.raw)).toBeCloseTo(Number(hit!.mitigated) * 0.14, 3);
  });

  it("Undertow grants 12% DR inside her Tide, and R Tidal Wave skill hits heal only 8% before the corridor floods", () => {
    const v = "blue:top" as UnitId;
    const foe = "red:adc" as UnitId;
    const mk = (castQ: boolean) => {
      const cfg = baseCfg({
        constants: { MATCH_T: 1.0 },
        unit_overrides: {
          [v]: { champ: "vashti", x: 10, y: 8, level: 7, hp: 3000, spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { champ: "huntress", x: 14, y: 8, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
        },
        scripted_casts: castQ ? [{ tick: 1, source_id: v, skill: "Q", force_hit: true }] : [],
        scripted_damage: [{ tick: 8, source_id: foe, target_id: v, raw: 1000 }],
      });
      parkOthers(cfg, [v, foe]);
      return simulate(cfg);
    };
    const outside = mk(false);
    const inside = mk(true);
    const outsideHit = outside.events.find(
      (e) => e.type === "hit" && e.skill_id === "scripted" && e.target_id === v,
    );
    const insideHit = inside.events.find(
      (e) => e.type === "hit" && e.skill_id === "scripted" && e.target_id === v,
    );
    expect(Number(insideHit!.mitigated)).toBeCloseTo(Number(outsideHit!.mitigated) * 0.88, 3);

    const rRange = "blue:top" as UnitId;
    const far = "red:adc" as UnitId;
    const rCfg = baseCfg({
      constants: { MATCH_T: 2.0 },
      unit_overrides: {
        [rRange]: { champ: "vashti", x: 10, y: 8, level: 7, hp: 3000, spawn_shield_until: 0, auto_next_start_t: 999 },
        [far]: { champ: "huntress", x: 17, y: 8, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_casts: [{ tick: 1, source_id: rRange, skill: "R", aim_x: 19, aim_y: 8, force_hit: true }],
    });
    parkOthers(rCfg, [rRange, far]);
    const rr = simulate(rCfg);
    const rHit = rr.events.find((e) => e.type === "hit" && e.skill_id === "Tidal Wave" && e.target_id === far);
    const rHeal = rr.events.find((e) => e.type === "heal" && e.skill_id === "Undertow" && e.source_id === rRange);
    expect(rHit).toBeDefined();
    expect(rHeal).toBeDefined();
    expect(rHeal!.tide).toBe(false);
    expect(Number(rHeal!.raw)).toBeCloseTo(Number(rHit!.mitigated) * 0.08, 3);
  });

  it("W Surge shoves other enemies along the path aside, slows the target, and leaves a Wake Tide", () => {
    const v = "blue:top" as UnitId;
    const foe = "red:mid" as UnitId;
    const side = "red:adc" as UnitId;
    const cfg = baseCfg({
      constants: { MATCH_T: 0.8 },
      unit_overrides: {
        [v]: { champ: "vashti", x: 10, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999 },
        [foe]: { champ: "huntress", x: 13, y: 8, level: 7, hp: 8000, spawn_shield_until: 0, auto_next_start_t: 999 },
        [side]: { champ: "huntress", x: 11.5, y: 8.4, level: 7, hp: 8000, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_casts: [{ tick: 1, source_id: v, skill: "W", target_id: foe, force_hit: true }],
    });
    parkOthers(cfg, [v, foe, side]);
    const r = simulate(cfg);

    const sideUnit = r.state.units.find((u) => u.id === side)!;
    expect(sideUnit.y).toBeGreaterThan(8.6);
    const shove = r.events.find((e) => e.type === "wave_shove" && e.source_id === v);
    expect(shove).toBeDefined();
    expect(shove!.targets as string[]).toContain(side);

    const slow = r.events.find(
      (e) => e.type === "status_apply" && e.kind === "slow" && e.target_id === foe,
    );
    expect(slow).toBeDefined();
    expect(slow!.raw_duration).toBeCloseTo(1.5, 5);

    const wake = r.events.find((e) => e.type === "tide_zone_start" && e.kind === "wave_wake" && e.unit_id === v);
    expect(wake).toBeDefined();
    expect(wake!.x0).toBeCloseTo(10, 5);
    expect(wake!.x1).toBeCloseTo(13, 5);
    expect(Number(wake!.until) - Number(wake!.t)).toBeCloseTo(1.5, 5);
    const field = r.state.ground_fields?.find((f) => f.kind === "wave_wake" && f.owner_id === v);
    expect(field).toBeDefined();
    expect(field!.tide_ms_pct).toBeCloseTo(0.15, 5);
    expect(field!.tide_ms_owner_only).toBe(true);
  });

  it("R Tidal Wave travels the 9-tile lane in order, knocks up and slows, misses off-line targets, and floods the corridor", () => {
    const v = "blue:top" as UnitId;
    const near = "red:mid" as UnitId;
    const mid = "red:adc" as UnitId;
    const far = "red:support" as UnitId;
    const off = "red:top" as UnitId;
    const cfg = baseCfg({
      constants: { MATCH_T: 2.5 },
      unit_overrides: {
        [v]: { champ: "vashti", x: 10, y: 8, level: 7, spawn_shield_until: 0, auto_next_start_t: 999 },
        [near]: { champ: "huntress", x: 11.5, y: 8, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
        [mid]: { champ: "huntress", x: 14.5, y: 8, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
        [far]: { champ: "huntress", x: 18.5, y: 8, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
        [off]: { champ: "huntress", x: 13, y: 11, level: 7, hp: 9000, spawn_shield_until: 0, auto_next_start_t: 999 },
      },
      scripted_casts: [{ tick: 1, source_id: v, skill: "R", aim_x: 19, aim_y: 8, force_hit: true }],
    });
    parkOthers(cfg, [v, near, mid, far, off]);
    const r = simulate(cfg);

    const waveStart = r.events.find((e) => e.type === "tidal_wave_start" && e.unit_id === v);
    expect(waveStart).toBeDefined();
    expect(waveStart!.length).toBe(9);
    expect(waveStart!.width).toBeCloseTo(3.4, 5);
    expect(r.events.filter((e) => e.type === "pulse").length).toBe(0);

    const hitOf = (id: UnitId) =>
      r.events.find((e) => e.type === "hit" && e.skill_id === "Tidal Wave" && e.target_id === id);
    const hn = hitOf(near);
    const hm = hitOf(mid);
    const hf = hitOf(far);
    expect(hn).toBeDefined();
    expect(hm).toBeDefined();
    expect(hf).toBeDefined();
    expect(hitOf(off)).toBeUndefined();
    expect(hn!.t as number).toBeLessThan(hm!.t as number);
    expect(hm!.t as number).toBeLessThan(hf!.t as number);

    const knock = r.events.find(
      (e) => e.type === "status_apply" && e.kind === "knockup" && e.target_id === near,
    );
    const slow = r.events.find(
      (e) => e.type === "status_apply" && e.kind === "slow" && e.target_id === near,
    );
    expect(knock?.raw_duration).toBeCloseTo(0.65, 5);
    expect(slow?.raw_duration).toBeCloseTo(2.0, 5);

    const zone = r.events.find((e) => e.type === "tide_zone_start" && e.kind === "tidal_wave" && e.unit_id === v);
    expect(zone).toBeDefined();
    expect(zone!.x0).toBeCloseTo(10, 5);
    expect(zone!.y0).toBeCloseTo(8, 5);
    expect(zone!.x1).toBeCloseTo(19, 5);
    expect(zone!.y1).toBeCloseTo(8, 5);
    expect(Number(zone!.until) - Number(zone!.t)).toBeCloseTo(2.5, 5);

    const corridor = r.state.ground_fields?.find((f) => f.kind === "tidal_wave" && f.owner_id === v);
    expect(corridor).toBeDefined();
    expect(corridor!.tide_enemy_slow_pct).toBeCloseTo(0.2, 5);
    expect(corridor!.tide_ms_pct).toBeCloseTo(0.15, 5);
  });
});
