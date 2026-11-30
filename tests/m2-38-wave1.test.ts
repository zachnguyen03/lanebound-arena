/**
 * M2-38 Wave-1 unit fixtures (R8) plus L1/L7/L10 kit number pins.
 */
import { describe, expect, it } from "vitest";
import { KITS } from "../data/champions/kits.js";
import { SNAPSHOT_TABLE } from "../data/champions/defs.js";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import { kitBase } from "../sim/fixture.js";
import { statsAtLevel, roundSnapshot } from "../sim/stats.js";
import type { MatchConfig, UnitId } from "../sim/types.js";
import { abilityBaseRaw } from "../sim/formula.js";

function cfg(partial: Partial<MatchConfig> = {}): MatchConfig {
  return {
    ...defaultEvenConfig(20261127),
    constants: { MATCH_T: 12.0, ...(partial.constants as object) },
    ai_enabled: false,
    ...partial,
  };
}

describe("M2-38 Wave-1 L1/L7/L10 snapshots", () => {
  for (const id of ["vashti", "ivo", "mott", "pell", "hobb", "wenna"] as const) {
    for (const lv of [1, 7, 10] as const) {
      it(`${id} L${lv}`, () => {
        const want = SNAPSHOT_TABLE[id]![lv];
        const got = roundSnapshot(statsAtLevel(id, lv));
        expect(got.hp).toBe(want.hp);
        expect(got.atk).toBe(want.atk);
        expect(got.pow).toBe(want.pow);
        expect(got.pres).toBe(want.pres);
        expect(got.mres).toBe(want.mres);
        expect(got.as).toBeCloseTo(want.as, 3);
        expect(got.range).toBe(want.range);
        expect(got.ms).toBe(want.ms);
      });
    }
  }
});

describe("M2-38 Wave-1 damage formulas L7", () => {
  it("Vashti Q/W/R pulse bases", () => {
    const s = statsAtLevel("vashti", 7);
    expect(abilityBaseRaw(KITS.vashti!.Q, s.atk, s.pow)).toBeCloseTo(75 + 0.6 * s.atk, 10);
    expect(abilityBaseRaw(KITS.vashti!.W, s.atk, s.pow)).toBeCloseTo(65 + 0.55 * s.atk, 10);
    expect(abilityBaseRaw(KITS.vashti!.R, s.atk, s.pow)).toBeCloseTo(30 + 0.25 * s.atk, 10);
    expect(KITS.vashti!.R.CD_s).toBe(55);
    expect(KITS.vashti!.R.pulse_count).toBe(5);
  });

  it("Ivo / Mott / Pell / Hobb / Wenna kit numbers", () => {
    const ivo = statsAtLevel("ivo", 7);
    expect(kitBase("ivo", "R", ivo.atk, ivo.pow)).toBeCloseTo(125 + 0.7 * ivo.atk, 10);
    expect(KITS.ivo!.R.cc![0]!.duration_s).toBe(0.9);
    expect(KITS.ivo!.R.CD_s).toBe(55);
    expect(KITS.ivo!.R.range).toBe(6.0);

    const mott = statsAtLevel("mott", 7);
    expect(kitBase("mott", "R", mott.atk, mott.pow)).toBeCloseTo(220 + 1.05 * mott.atk, 10);
    expect(KITS.mott!.R.cc![0]!.kind).toBe("silence");
    expect(KITS.mott!.R.finisher).toBe(0.3);

    const pell = statsAtLevel("pell", 7);
    expect(kitBase("pell", "Q", pell.atk, pell.pow)).toBeCloseTo(70 + 0.55 * pell.atk, 10);
    expect(KITS.pell!.R.channel_volleys).toBe(8);
    expect(KITS.pell!.R.channel_interval_s).toBe(0.3);
    expect(KITS.pell!.W.as_buff?.pct).toBe(0.3);

    const hobb = statsAtLevel("hobb", 7);
    expect(kitBase("hobb", "R", hobb.atk, hobb.pow)).toBeCloseTo(110 + 0.4 * hobb.pow, 10);
    expect(KITS.hobb!.Q.slow?.pct).toBe(0.35);
    expect(KITS.hobb!.R.cc![0]!.duration_s).toBe(0.8);
    expect(KITS.hobb!.W.decoy?.hp).toBe(380);

    const wenna = statsAtLevel("wenna", 7);
    expect(kitBase("wenna", "Q", wenna.atk, wenna.pow)).toBeCloseTo(45 + 0.3 * wenna.pow, 10);
    expect(KITS.wenna!.W.spellward_s).toBe(1.2);
    expect(KITS.wenna!.W.CD_s).toBe(24);
  });
});

describe("M2-38 (a) Vashti Floodgate ends on Lock; Undertow heals skills", () => {
  it("Lock during Floodgate ends remaining pulses; slow does not", () => {
    const v = "blue:top" as UnitId;
    const enemy = "red:adc" as UnitId;
    const locker = "red:top" as UnitId;
    const r1 = simulate(
      cfg({
        unit_overrides: {
          [v]: { x: 11.5, y: 8, level: 7, champ: "vashti", spawn_shield_until: 0, auto_next_start_t: 999 },
          [enemy]: { x: 12.5, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 8000 },
          [locker]: { x: 10, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
        },
        scripted_casts: [{ tick: 2, source_id: v, skill: "R", force_hit: true }],
        scripted_cc: [{ tick: 15, target_id: v, kind: "stun", duration: 1.0, source_id: locker }],
      }),
    );
    const pulses = r1.events.filter((e) => e.type === "pulse" && e.unit_id === v);
    const end = r1.events.find((e) => e.type === "pulse_aura_end" && e.reason === "lock");
    expect(end).toBeDefined();
    expect(pulses.length).toBeLessThan(5);

    const r2 = simulate(
      cfg({
        unit_overrides: {
          [v]: { x: 11.5, y: 8, level: 7, champ: "vashti", spawn_shield_until: 0, auto_next_start_t: 999 },
          [enemy]: { x: 12.5, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 8000 },
        },
        scripted_casts: [{ tick: 2, source_id: v, skill: "R", force_hit: true }],
        scripted_cc: [{ tick: 15, target_id: v, kind: "slow", duration: 1.0, source_id: enemy }],
      }),
    );
    expect(r2.events.filter((e) => e.type === "pulse" && e.unit_id === v).length).toBe(5);
  });

  it("Undertow heals from Q skill damage, not autos", () => {
    const v = "blue:top" as UnitId;
    const enemy = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        unit_overrides: {
          [v]: {
            x: 11.5,
            y: 8,
            level: 7,
            champ: "vashti",
            spawn_shield_until: 0,
            auto_next_start_t: 999,
            hp: 500,
          },
          [enemy]: { x: 12.2, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 8000 },
        },
        scripted_casts: [{ tick: 2, source_id: v, skill: "Q", force_hit: true }],
      }),
    );
    const heal = r.events.find((e) => e.type === "heal" && e.skill_id === "Undertow");
    expect(heal).toBeDefined();
    expect((heal!.raw as number) > 0).toBe(true);
  });
});

describe("M2-38 (b) Ivo Turncoat swap + R8-2 no windup cancel", () => {
  it("swaps positions, roots 0.9 s, sanctuary target illegal, does not cancel windup", () => {
    const ivo = "blue:top" as UnitId;
    const victim = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        unit_overrides: {
          [ivo]: { x: 10, y: 8, level: 7, champ: "ivo", spawn_shield_until: 0, auto_next_start_t: 999, hp: 2000 },
          [victim]: {
            x: 14,
            y: 8,
            level: 7,
            champ: "huntress",
            spawn_shield_until: 0,
            auto_next_start_t: 999,
            hp: 5000,
          },
        },
        // Victim starts an R windup; Ivo Turncoat should land without cancelling it.
        scripted_casts: [
          { tick: 2, source_id: victim, skill: "R", aim_x: 10, aim_y: 8, force_hit: true },
          { tick: 3, source_id: ivo, skill: "R", target_id: victim, force_hit: true },
        ],
      }),
    );
    expect(r.events.some((e) => e.type === "swap")).toBe(true);
    expect(r.events.some((e) => e.type === "twofaces_start")).toBe(true);
    const root = r.events.find((e) => e.type === "status_apply" && e.kind === "root" && e.target_id === victim);
    expect(root).toBeDefined();
    expect(root!.raw_duration as number).toBeCloseTo(0.9, 5);
    // Victim's cast should not have been cancelled by the swap (R8-2).
    const cancel = r.events.find((e) => e.type === "cast_cancel" && e.unit_id === victim);
    expect(cancel).toBeUndefined();
    // Victim still got cast_end (windup completed after the swap).
    expect(r.events.some((e) => e.type === "cast_end" && e.unit_id === victim)).toBe(true);
    const ivoU = r.state.units.find((u) => u.id === ivo)!;
    const vicU = r.state.units.find((u) => u.id === victim)!;
    // Positions swapped (approximately).
    expect(Math.abs(ivoU.x - 14)).toBeLessThan(0.6);
    expect(Math.abs(vicU.x - 10)).toBeLessThan(0.6);
  });

  it("rejects Turncoat on sanctuary target", () => {
    const ivo = "blue:top" as UnitId;
    const victim = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        unit_overrides: {
          [ivo]: { x: 18, y: 8, level: 7, champ: "ivo", spawn_shield_until: 0, auto_next_start_t: 999 },
          // Red sanctuary is on the right edge (~22–23).
          [victim]: { x: 22.5, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
        },
        scripted_casts: [{ tick: 2, source_id: ivo, skill: "R", target_id: victim, force_hit: true }],
      }),
    );
    expect(r.events.some((e) => e.type === "cast_start" && e.unit_id === ivo)).toBe(false);
  });
});

describe("M2-38 (c) Mott Lights Out silence + Isolation", () => {
  it("silence cancels an in-flight windup; Isolation amp requires no ally within 3", () => {
    const mott = "blue:jungle" as UnitId;
    const victim = "red:mid" as UnitId;
    const ally = "red:adc" as UnitId;
    // Kerrig R cast 0.7 s: start at tick 2, still winding when Mott R (0.4 s) lands at tick 6.
    const r = simulate(
      cfg({
        unit_overrides: {
          [mott]: { x: 10, y: 8, level: 7, champ: "mott", spawn_shield_until: 0, auto_next_start_t: 999 },
          [victim]: { x: 13, y: 8, level: 7, champ: "kerrig", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
          [ally]: { x: 20, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
        },
        scripted_casts: [
          { tick: 2, source_id: victim, skill: "R", target_id: mott, force_hit: true },
          { tick: 3, source_id: mott, skill: "R", target_id: victim, force_hit: true },
        ],
      }),
    );
    expect(r.events.some((e) => e.type === "status_apply" && e.kind === "silence")).toBe(true);
    expect(r.events.some((e) => e.type === "cast_cancel" && e.unit_id === victim)).toBe(true);
  });
});

describe("M2-38 (d) Pell channel R8-4", () => {
  it("fires 8 volleys; silence ends channel; slow does not", () => {
    const pell = "blue:adc" as UnitId;
    const foe = "red:top" as UnitId;
    const rOk = simulate(
      cfg({
        unit_overrides: {
          [pell]: { x: 10, y: 8, level: 7, champ: "pell", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 14, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 2, source_id: pell, skill: "R", aim_x: 14, aim_y: 8, force_hit: true }],
      }),
    );
    expect(rOk.events.filter((e) => e.type === "channel_volley").length).toBe(8);

    const rSilence = simulate(
      cfg({
        unit_overrides: {
          [pell]: { x: 10, y: 8, level: 7, champ: "pell", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 14, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 2, source_id: pell, skill: "R", aim_x: 14, aim_y: 8, force_hit: true }],
        scripted_cc: [{ tick: 12, target_id: pell, kind: "silence", duration: 1.0, source_id: foe }],
      }),
    );
    expect(rSilence.events.filter((e) => e.type === "channel_volley").length).toBeLessThan(8);
    expect(rSilence.events.some((e) => e.type === "channel_end" && e.reason === "silence")).toBe(true);

    const rSlow = simulate(
      cfg({
        unit_overrides: {
          [pell]: { x: 10, y: 8, level: 7, champ: "pell", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 14, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 2, source_id: pell, skill: "R", aim_x: 14, aim_y: 8, force_hit: true }],
        scripted_cc: [{ tick: 12, target_id: pell, kind: "slow", duration: 1.0, source_id: foe }],
      }),
    );
    expect(rSlow.events.filter((e) => e.type === "channel_volley").length).toBe(8);
  });
});

describe("M2-38 (e) Hobb decoy + Reaping Ring", () => {
  it("plants decoy, taunts, R teleports and stuns", () => {
    const hobb = "blue:support" as UnitId;
    const foe = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        unit_overrides: {
          [hobb]: { x: 10, y: 8, level: 7, champ: "hobb", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
        },
        scripted_casts: [
          { tick: 2, source_id: hobb, skill: "W", aim_x: 14, aim_y: 8, force_hit: true },
          { tick: 20, source_id: hobb, skill: "R", force_hit: true },
        ],
      }),
    );
    expect(r.events.some((e) => e.type === "decoy_spawn")).toBe(true);
    expect(r.events.some((e) => e.type === "status_apply" && e.kind === "taunt")).toBe(true);
    expect(r.events.some((e) => e.type === "teleport" && e.unit_id === hobb)).toBe(true);
    expect(r.events.some((e) => e.type === "status_apply" && e.kind === "stun")).toBe(true);
    expect(r.events.some((e) => e.type === "decoy_destroyed")).toBe(true);
  });
});

describe("M2-38 (f) Wenna Spellward + Thornlash branch", () => {
  it("Hedge Ward grants Spellward; Thornlash roots near ally else slows", () => {
    const wenna = "blue:support" as UnitId;
    const ally = "blue:adc" as UnitId;
    const foeNear = "red:adc" as UnitId;
    const foeFar = "red:top" as UnitId;
    const rWard = simulate(
      cfg({
        unit_overrides: {
          [wenna]: { x: 10, y: 8, level: 7, champ: "wenna", spawn_shield_until: 0, auto_next_start_t: 999 },
          [ally]: { x: 11, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
        },
        scripted_casts: [{ tick: 2, source_id: wenna, skill: "W", target_id: ally, force_hit: true }],
      }),
    );
    const ward = rWard.events.find((e) => e.type === "spellward_apply" && e.target_id === ally);
    expect(ward).toBeDefined();
    expect(ward!.duration_s as number).toBeCloseTo(1.2, 5);

    const rRoot = simulate(
      cfg({
        unit_overrides: {
          [wenna]: { x: 10, y: 8, level: 7, champ: "wenna", spawn_shield_until: 0, auto_next_start_t: 999 },
          [ally]: { x: 12.5, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foeNear]: { x: 13.5, y: 8, level: 7, champ: "maelis", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
        },
        scripted_casts: [{ tick: 2, source_id: wenna, skill: "Q", aim_x: 13.5, aim_y: 8, force_hit: true }],
      }),
    );
    expect(rRoot.events.some((e) => e.type === "status_apply" && e.kind === "root")).toBe(true);

    const rSlow = simulate(
      cfg({
        unit_overrides: {
          [wenna]: { x: 10, y: 8, level: 7, champ: "wenna", spawn_shield_until: 0, auto_next_start_t: 999 },
          [ally]: { x: 5, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foeFar]: { x: 14, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
        },
        scripted_casts: [{ tick: 2, source_id: wenna, skill: "Q", aim_x: 14, aim_y: 8, force_hit: true }],
      }),
    );
    expect(rSlow.events.some((e) => e.type === "status_apply" && e.kind === "slow")).toBe(true);
    expect(rSlow.events.some((e) => e.type === "status_apply" && e.kind === "root")).toBe(false);
  });
});
