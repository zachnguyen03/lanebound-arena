/**
 * Wave-2 unit fixtures: L1/L7/L10 snapshots, L7 kit numbers, Q8 timing,
 * config flags, Tarq refund/pierce, Corvan arrival, Quill hit schedule.
 */
import { afterEach, describe, expect, it } from "vitest";
import { KITS } from "../data/champions/kits.js";
import { SNAPSHOT_TABLE } from "../data/champions/defs.js";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import { kitBase } from "../sim/fixture.js";
import { statsAtLevel, roundSnapshot } from "../sim/stats.js";
import { abilityBaseRaw } from "../sim/formula.js";
import { WAVE2_FLAGS, setWave2Flags, resetWave2Flags } from "../sim/wave2_flags.js";
import type { MatchConfig, UnitId } from "../sim/types.js";

const WAVE2_IDS = [
  "ostra",
  "garrow",
  "tarq",
  "corvan",
  "quill",
  "yarrow",
  "teodric",
  "tavi",
  "ves",
  "fenwick",
] as const;

function cfg(partial: Partial<MatchConfig> = {}): MatchConfig {
  return {
    ...defaultEvenConfig(20261127),
    constants: { MATCH_T: 12.0, ...(partial.constants as object) },
    ai_enabled: false,
    ...partial,
  };
}

function msFrom(startT: number, t: number): number {
  return Math.round((t - startT) * 1000);
}

afterEach(() => {
  resetWave2Flags();
});

describe("Wave-2 L1/L7/L10 snapshots", () => {
  for (const id of WAVE2_IDS) {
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

describe("Wave-2 damage formulas + CC/CD at L7", () => {
  it("Ostra kit numbers (Breakwater / Seawall)", () => {
    const s = statsAtLevel("ostra", 7);
    expect(kitBase("ostra", "Q", s.atk, s.pow)).toBeCloseTo(85 + 0.2 * s.atk + 0.4 * s.pow, 10);
    expect(kitBase("ostra", "R", s.atk, s.pow)).toBeCloseTo(90 + 0.4 * s.pow, 10);
    expect(KITS.ostra!.passive!.breakwater_dr).toBe(0.08);
    expect(KITS.ostra!.passive!.breakwater_far).toBe(4.0);
    expect(KITS.ostra!.R.outside_circle_dr?.pct).toBe(0.2);
    expect(KITS.ostra!.R.slow?.duration_s).toBe(3.0);
    expect(KITS.ostra!.R.CD_s).toBe(70);
    expect(KITS.ostra!.Q.CD_s).toBe(9);
    expect(KITS.ostra!.W.CD_s).toBe(15);
  });

  it("Garrow kit numbers (Breach slow 3.0 s)", () => {
    const s = statsAtLevel("garrow", 7);
    expect(kitBase("garrow", "Q", s.atk, s.pow)).toBeCloseTo(65 + 0.45 * s.atk, 10);
    expect(kitBase("garrow", "W", s.atk, s.pow)).toBeCloseTo(70 + 0.3 * s.atk, 10);
    expect(kitBase("garrow", "R", s.atk, s.pow)).toBeCloseTo(110 + 0.5 * s.atk, 10);
    expect(KITS.garrow!.R.slow?.duration_s).toBe(3.0);
    expect(KITS.garrow!.R.slow?.pct).toBe(0.3);
    expect(KITS.garrow!.R.CD_s).toBe(60);
    expect(KITS.garrow!.Q.CD_s).toBe(7);
    expect(KITS.garrow!.W.CD_s).toBe(11);
  });

  it("Tarq kit numbers (Hook Bolt refund / Free Fall)", () => {
    const s = statsAtLevel("tarq", 7);
    expect(kitBase("tarq", "Q", s.atk, s.pow)).toBeCloseTo(100 + 0.8 * s.atk, 10);
    expect(kitBase("tarq", "R", s.atk, s.pow)).toBeCloseTo(220 + 1.1 * s.atk, 10);
    expect(KITS.tarq!.Q.CD_s).toBe(8);
    expect(KITS.tarq!.Q.pierce).toBe("first");
    expect(KITS.tarq!.Q.cd_refund).toEqual({ skill: "W", seconds: 4, on_champ_hit: true });
    expect(KITS.tarq!.W.CD_s).toBe(12);
    expect(KITS.tarq!.R.CD_s).toBe(55);
  });

  it("Corvan kit numbers (chain Bind 3.2 / solo root 1.6)", () => {
    const s = statsAtLevel("corvan", 7);
    expect(kitBase("corvan", "Q", s.atk, s.pow)).toBeCloseTo(95 + 0.75 * s.atk, 10);
    expect(kitBase("corvan", "W", s.atk, s.pow)).toBeCloseTo(65 + 0.5 * s.atk, 10);
    expect(kitBase("corvan", "R", s.atk, s.pow)).toBeCloseTo(150 + 0.8 * s.atk, 10);
    expect(KITS.corvan!.R.pair_chain?.duration_s).toBe(3.2);
    expect(KITS.corvan!.R.pair_chain?.solo_root_s).toBe(1.6);
    expect(KITS.corvan!.R.ballistic_missile?.speed).toBe(18);
    expect(KITS.corvan!.R.CD_s).toBe(60);
  });

  it("Quill kit numbers (Thousand Folds hit schedule)", () => {
    const s = statsAtLevel("quill", 7);
    expect(kitBase("quill", "Q", s.atk, s.pow)).toBeCloseTo(110 + 0.85 * s.atk, 10);
    expect(kitBase("quill", "W", s.atk, s.pow)).toBeCloseTo(60 + 0.45 * s.atk, 10);
    expect(kitBase("quill", "R", s.atk, s.pow)).toBeCloseTo(80 + 0.7 * s.atk, 10);
    expect(KITS.quill!.R.CD_s).toBe(50);
    expect(KITS.quill!.R.phased?.hit_delays_s).toEqual([0.6, 1.0, 1.4]);
    expect(KITS.quill!.R.phased?.duration_s).toBe(1.2);
    expect(KITS.quill!.W.cc![0]!.kind).toBe("blind");
    expect(KITS.quill!.W.cc![0]!.duration_s).toBe(1.2);
  });

  it("Yarrow kit numbers (Harvest Moon)", () => {
    const s = statsAtLevel("yarrow", 7);
    expect(kitBase("yarrow", "Q", s.atk, s.pow)).toBeCloseTo(130 + 0.9 * s.atk, 10);
    expect(KITS.yarrow!.R.harvest_moon?.as_pct).toBe(0.4);
    expect(KITS.yarrow!.R.harvest_moon?.duration_s).toBe(3.0);
    expect(KITS.yarrow!.R.harvest_moon?.warded_duration_s).toBe(4.0);
    expect(KITS.yarrow!.R.CD_s).toBe(60);
    expect(KITS.yarrow!.Q.CD_s).toBe(7.5);
    expect(KITS.yarrow!.W.CD_s).toBe(13);
  });

  it("Teodric kit numbers (Corrode disarm 2.4 s)", () => {
    const s = statsAtLevel("teodric", 7);
    expect(kitBase("teodric", "Q", s.atk, s.pow)).toBeCloseTo(120 + 0.95 * s.atk, 10);
    expect(kitBase("teodric", "R", s.atk, s.pow)).toBeCloseTo(190 + 1.05 * s.atk, 10);
    expect(KITS.teodric!.R.cc![0]!.kind).toBe("disarm");
    expect(KITS.teodric!.R.cc![0]!.duration_s).toBe(2.4);
    expect(KITS.teodric!.Q.cc![0]!.kind).toBe("disarm");
    expect(KITS.teodric!.Q.cc![0]!.duration_s).toBe(1.0);
    expect(KITS.teodric!.R.CD_s).toBe(55);
    expect(KITS.teodric!.W.slow_strip_only).toBe(true);
  });

  it("Tavi kit numbers (cage 2.4 s / Salt Ring pulses)", () => {
    const s = statsAtLevel("tavi", 7);
    expect(kitBase("tavi", "Q", s.atk, s.pow)).toBeCloseTo(120 + 0.95 * s.pow, 10);
    expect(kitBase("tavi", "W", s.atk, s.pow)).toBeCloseTo(22 + 0.15 * s.pow, 10);
    expect(kitBase("tavi", "R", s.atk, s.pow)).toBeCloseTo(140 + 0.7 * s.pow, 10);
    expect(KITS.tavi!.R.cage_leash?.duration_s).toBe(2.4);
    expect(KITS.tavi!.W.pulse_count).toBe(3);
    expect(KITS.tavi!.W.pulse_interval_s).toBe(0.5);
    expect(KITS.tavi!.W.field_duration_s).toBe(1.5);
    expect(KITS.tavi!.W.damage_on_land).toBe(false);
    expect(KITS.tavi!.R.CD_s).toBe(70);
    expect(KITS.tavi!.passive!.salt_circle_dr).toBe(0.1);
  });

  it("Ves kit numbers (Eye of the Gale 4.0 s / 8 pulses)", () => {
    const s = statsAtLevel("ves", 7);
    expect(kitBase("ves", "Q", s.atk, s.pow)).toBeCloseTo(50 + 0.4 * s.pow, 10);
    expect(abilityBaseRaw(KITS.ves!.R, s.atk, s.pow)).toBeCloseTo(7 + 0.035 * s.pow, 10);
    expect(KITS.ves!.R.pulse_count).toBe(8);
    expect(KITS.ves!.R.field_duration_s).toBe(4.0);
    expect(KITS.ves!.R.pulse_interval_s).toBe(0.5);
    expect(KITS.ves!.R.slow?.duration_s).toBe(4.0);
    expect(KITS.ves!.R.CD_s).toBe(70);
    expect(KITS.ves!.W.CD_s).toBe(13);
  });

  it("Fenwick kit numbers (Lantern / Reed)", () => {
    const s = statsAtLevel("fenwick", 7);
    expect(kitBase("fenwick", "Q", s.atk, s.pow)).toBeCloseTo(120 + 0.95 * s.pow, 10);
    expect(kitBase("fenwick", "R", s.atk, s.pow)).toBeCloseTo(120 + 0.6 * s.pow, 10);
    expect(KITS.fenwick!.passive!.lantern_lit_amp).toBe(0.2);
    expect(KITS.fenwick!.W.reed_ring_snap?.delay_s).toBe(0.6);
    expect(KITS.fenwick!.W.CD_s).toBe(14);
    expect(KITS.fenwick!.R.CD_s).toBe(60);
    expect(KITS.fenwick!.R.wall_segment?.duration_s).toBe(3.0);
  });
});

describe("Q8 end-tick rule", () => {
  it("Tavi W pulse 3 lands at 1800 ms (end tick); field then gone", () => {
    const tavi = "blue:mid" as UnitId;
    const foe = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 4.0 },
        unit_overrides: {
          [tavi]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: tavi, skill: "W", aim_x: 14, aim_y: 8, force_hit: true }],
      }),
    );
    const start = r.events.find((e) => e.type === "cast_start" && e.unit_id === tavi)!;
    const pulses = r.events.filter((e) => e.type === "pulse" && e.unit_id === tavi);
    expect(pulses.map((e) => msFrom(start.t as number, e.t as number))).toEqual([800, 1300, 1800]);
    const last = pulses[2]!;
    expect(msFrom(start.t as number, last.t as number)).toBe(1800);
    // After the end tick, Salt Ring field is gone (Q8: gone at s+10D).
    expect(r.state.ground_fields?.some((f) => f.owner_id === tavi && f.kind === "salt_ring")).toBeFalsy();
  });

  it("Quill R hit 3 lands at 1400 ms (end tick); phased then gone", () => {
    const quill = "blue:mid" as UnitId;
    const foe = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 3.0 },
        unit_overrides: {
          [quill]: { x: 12, y: 8, level: 7, champ: "quill", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 12.5, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: quill, skill: "R", force_hit: true }],
      }),
    );
    const start = r.events.find((e) => e.type === "cast_start" && e.unit_id === quill)!;
    const hits = r.events.filter((e) => e.type === "phased_hit" && e.unit_id === quill);
    expect(hits.map((e) => msFrom(start.t as number, e.t as number))).toEqual([600, 1000, 1400]);
    const u = r.state.units.find((x) => x.id === quill)!;
    // Phased duration 1.2 s from cast_end; gone at cast_start + 1400 ms.
    expect(u.phased_until).toBeCloseTo((start.t as number) + 1.4, 5);
    expect(r.state.t + 1e-12 >= (u.phased_until ?? 0)).toBe(true);
  });
});

describe("Wave-2 config flags", () => {
  it("shipped defaults match owner rulings", () => {
    resetWave2Flags();
    expect(WAVE2_FLAGS.ostra_seawall_includes_self).toBe(false);
    expect(WAVE2_FLAGS.displacement_centerline).toBe("caster_facing");
    expect(WAVE2_FLAGS.fenwick_reed_ring_snap_if_ally_dead).toBe(true);
    expect(WAVE2_FLAGS.yarrow_harvest_moon_ward_check).toBe("cast_start");
    expect(WAVE2_FLAGS.fenwick_lit_on_self_damage).toBe(true);
  });

  it("(a) ostra_seawall_includes_self: default false — allies only; true includes Ostra", () => {
    const ostra = "blue:support" as UnitId;
    const ally = "blue:adc" as UnitId;
    const foe = "red:adc" as UnitId;

    function run(includeSelf: boolean) {
      setWave2Flags({ ostra_seawall_includes_self: includeSelf });
      return simulate(
        cfg({
          constants: { MATCH_T: 3.0 },
          unit_overrides: {
            [ostra]: { x: 12, y: 8, level: 7, champ: "ostra", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
            [ally]: { x: 12.5, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
            [foe]: { x: 18, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
          },
          scripted_casts: [{ tick: 1, source_id: ostra, skill: "R", force_hit: true }],
          scripted_damage: [
            { tick: 10, source_id: foe, target_id: ally, raw: 1000 },
            { tick: 10, source_id: foe, target_id: ostra, raw: 1000 },
          ],
        }),
      );
    }

    // Shipped default (false): ally gets Seawall 20% DR; Ostra does not.
    const def = run(false);
    const allyHit = def.events.find((e) => e.type === "hit" && e.target_id === ally && e.skill_id === "scripted")!;
    const ostraHit = def.events.find((e) => e.type === "hit" && e.target_id === ostra && e.skill_id === "scripted")!;
    expect(allyHit.mitigated as number).toBeLessThan(ostraHit.mitigated as number);

    const withSelf = run(true);
    const ostraHitSelf = withSelf.events.find(
      (e) => e.type === "hit" && e.target_id === ostra && e.skill_id === "scripted",
    )!;
    expect(ostraHitSelf.mitigated as number).toBeLessThan(ostraHit.mitigated as number);
    expect(ostraHitSelf.mitigated as number).toBeCloseTo((ostraHit.mitigated as number) * 0.8, 5);
  });

  it('(b) displacement_centerline: default "caster_facing"; also "caster_right"', () => {
    const garrow = "blue:top" as UnitId;
    const foe = "red:adc" as UnitId;

    function run(mode: "caster_facing" | "caster_right") {
      setWave2Flags({ displacement_centerline: mode });
      const r = simulate(
        cfg({
          constants: { MATCH_T: 3.0 },
          unit_overrides: {
            [garrow]: { x: 10, y: 8, level: 7, champ: "garrow", spawn_shield_until: 0, auto_next_start_t: 999 },
            // Exact path centreline (y=8).
            [foe]: { x: 13, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
          },
          scripted_casts: [{ tick: 1, source_id: garrow, skill: "R", aim_x: 15, aim_y: 8, force_hit: true }],
        }),
      );
      return r.state.units.find((u) => u.id === foe)!;
    }

    // Shipped default: push along caster facing (away from caster → +x).
    const facing = run("caster_facing");
    expect(facing.x).toBeGreaterThan(13);
    expect(facing.y).toBeCloseTo(8, 5);

    const right = run("caster_right");
    expect(Math.abs(right.y - 8)).toBeGreaterThan(0.5);
  });

  it("(c) fenwick_reed_ring_snap_if_ally_dead: default true snaps at last pos; false skips", () => {
    const fen = "blue:jungle" as UnitId;
    const ally = "blue:adc" as UnitId;
    const enemy = "red:adc" as UnitId;

    function run(snapIfDead: boolean) {
      setWave2Flags({ fenwick_reed_ring_snap_if_ally_dead: snapIfDead });
      return simulate(
        cfg({
          constants: { MATCH_T: 2.0 },
          unit_overrides: {
            [fen]: { x: 11, y: 8, level: 7, champ: "fenwick", spawn_shield_until: 0, auto_next_start_t: 999 },
            [ally]: { x: 13, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 100 },
            [enemy]: { x: 13.5, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
          },
          scripted_casts: [{ tick: 1, source_id: fen, skill: "W", target_id: ally, force_hit: true }],
          scripted_damage: [{ tick: 3, source_id: enemy, target_id: ally, raw: 100_000 }],
        }),
      );
    }

    // Shipped default (true): snap fires at ally's last position after death.
    const def = run(true);
    expect(def.state.units.find((u) => u.id === ally)!.alive).toBe(false);
    expect(def.events.some((e) => e.type === "reed_snap")).toBe(true);
    expect(def.events.some((e) => e.type === "hit" && e.skill_id === "Reed Ring:snap")).toBe(true);

    const skipped = run(false);
    expect(skipped.state.units.find((u) => u.id === ally)!.alive).toBe(false);
    expect(skipped.events.some((e) => e.type === "reed_snap")).toBe(false);
  });

  it('(d) yarrow_harvest_moon_ward_check: default "cast_start"; also "release"', () => {
    const yar = "blue:adc" as UnitId;
    const fen = "blue:jungle" as UnitId;
    const enemy = "red:adc" as UnitId;

    function run(mode: "cast_start" | "release") {
      setWave2Flags({ yarrow_harvest_moon_ward_check: mode });
      // Fenwick W lands on tick 5 (shield after Yarrow cast_start, before release).
      const r = simulate(
        cfg({
          constants: { MATCH_T: 3.0 },
          unit_overrides: {
            [yar]: { x: 12, y: 8, level: 7, champ: "yarrow", spawn_shield_until: 0, auto_next_start_t: 999 },
            [fen]: { x: 11, y: 8, level: 7, champ: "fenwick", spawn_shield_until: 0, auto_next_start_t: 999 },
            [enemy]: { x: 16, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
          },
          scripted_casts: [
            { tick: 3, source_id: fen, skill: "W", target_id: yar, force_hit: true },
            { tick: 5, source_id: yar, skill: "R", force_hit: true },
          ],
        }),
      );
      return r.events.find((e) => e.type === "as_buff" && e.unit_id === yar)?.duration_s as number;
    }

    // Shipped default: check at cast start → no shield yet → 3.0 s.
    expect(run("cast_start")).toBe(3);
    // Release check sees the mid-windup shield → 4.0 s.
    expect(run("release")).toBe(4);

    // Explicit default behaviour with shield already present at cast start → 4.0 s.
    setWave2Flags({ yarrow_harvest_moon_ward_check: "cast_start" });
    const withPrior = simulate(
      cfg({
        constants: { MATCH_T: 3.0 },
        unit_overrides: {
          [yar]: { x: 12, y: 8, level: 7, champ: "yarrow", spawn_shield_until: 0, auto_next_start_t: 999 },
          [fen]: { x: 11, y: 8, level: 7, champ: "fenwick", spawn_shield_until: 0, auto_next_start_t: 999 },
          [enemy]: { x: 16, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
        },
        scripted_casts: [
          { tick: 1, source_id: fen, skill: "W", target_id: yar, force_hit: true },
          { tick: 8, source_id: yar, skill: "R", force_hit: true },
        ],
      }),
    );
    expect(withPrior.events.find((e) => e.type === "as_buff" && e.unit_id === yar)?.duration_s).toBe(4);
  });

  it("(e) fenwick_lit_on_self_damage: default true applies Lit; false does not", () => {
    const fen = "blue:jungle" as UnitId;
    const enemy = "red:adc" as UnitId;

    function run(onSelf: boolean) {
      setWave2Flags({ fenwick_lit_on_self_damage: onSelf });
      const r = simulate(
        cfg({
          constants: { MATCH_T: 2.0 },
          unit_overrides: {
            [fen]: { x: 12, y: 8, level: 7, champ: "fenwick", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
            [enemy]: { x: 13, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
          },
          scripted_damage: [{ tick: 5, source_id: enemy, target_id: fen, raw: 100 }],
        }),
      );
      return r.state.units.find((u) => u.id === enemy)!.marks.some((m) => m.kind === "fenwick_lit");
    }

    // Shipped default (true): damaging Fenwick applies Lit to the attacker.
    expect(run(true)).toBe(true);
    expect(run(false)).toBe(false);
  });
});

describe("Tarq Q Hook Bolt", () => {
  it("refunds 4 s of W cooldown on champion hit (floor 0)", () => {
    const tarq = "blue:adc" as UnitId;
    const foe = "red:adc" as UnitId;

    const withHit = simulate(
      cfg({
        constants: { MATCH_T: 1.0 },
        unit_overrides: {
          [tarq]: { x: 10, y: 8, level: 7, champ: "tarq", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 12, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [
          { tick: 1, source_id: tarq, skill: "W", force_hit: true },
          { tick: 5, source_id: tarq, skill: "Q", aim_x: 16, aim_y: 8, force_hit: true },
        ],
      }),
    );
    // W CD 12; ~0.9 s elapsed by MATCH_T=1.0; −4 refund → ~7.1.
    expect(withHit.state.units.find((u) => u.id === tarq)!.cd_w).toBeCloseTo(7.1, 5);

    // Floor at 0: let W nearly expire, then refund.
    const floor = simulate(
      cfg({
        constants: { MATCH_T: 12.5 },
        unit_overrides: {
          [tarq]: { x: 10, y: 8, level: 7, champ: "tarq", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 12, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [
          { tick: 1, source_id: tarq, skill: "W", force_hit: true },
          // After ~11.5 s of countdown, remaining W CD < 4; refund floors at 0.
          { tick: 116, source_id: tarq, skill: "Q", aim_x: 16, aim_y: 8, force_hit: true },
        ],
      }),
    );
    expect(floor.state.units.find((u) => u.id === tarq)!.cd_w).toBe(0);
  });

  it('stops at the first enemy (pierce: "first")', () => {
    const tarq = "blue:adc" as UnitId;
    const first = "red:adc" as UnitId;
    const second = "red:top" as UnitId;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 2.0 },
        unit_overrides: {
          [tarq]: { x: 10, y: 8, level: 7, champ: "tarq", spawn_shield_until: 0, auto_next_start_t: 999 },
          [first]: { x: 12, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
          [second]: { x: 15, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: tarq, skill: "Q", aim_x: 18, aim_y: 8, force_hit: true }],
      }),
    );
    const hookHits = r.events.filter((e) => e.type === "hit" && e.skill_id === "Hook Bolt");
    expect(hookHits).toHaveLength(1);
    expect(hookHits[0]!.target_id).toBe(first);
  });
});

describe("Corvan R arrival tick", () => {
  it("lands at cast_start + 4 + ceil(distance/1.8)", () => {
    const corvan = "blue:jungle" as UnitId;
    const tgt = "red:adc" as UnitId;
    // Distances that avoid the speed*DT floating-point edge (exact 1.8).
    for (const d of [0.9, 2.0, 3.6, 4.0]) {
      const r = simulate(
        cfg({
          constants: { MATCH_T: 4.0 },
          unit_overrides: {
            [corvan]: { x: 10, y: 8, level: 7, champ: "corvan", spawn_shield_until: 0, auto_next_start_t: 999 },
            [tgt]: { x: 10 + d, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
          },
          scripted_casts: [{ tick: 1, source_id: corvan, skill: "R", target_id: tgt, force_hit: true }],
        }),
      );
      const start = r.events.find((e) => e.type === "cast_start" && e.unit_id === corvan)!;
      const land = r.events.find((e) => e.type === "projectile_land")!;
      const expectTick = (start.tick as number) + 4 + Math.ceil(d / 1.8);
      expect(land.tick).toBe(expectTick);
    }
  });

  it("DISAGREEMENT: exact distance 1.8 arrives one tick late vs brief formula", () => {
    // Brief: arrival = 4 + ceil(d/1.8). Code: ceil(d/(speed*DT)) with speed=18, DT=0.1.
    // At d=1.8, 18*0.1 is slightly under 1.8 in IEEE, so ceil bumps travel from 1 → 2.
    const corvan = "blue:jungle" as UnitId;
    const tgt = "red:adc" as UnitId;
    const d = 1.8;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 4.0 },
        unit_overrides: {
          [corvan]: { x: 10, y: 8, level: 7, champ: "corvan", spawn_shield_until: 0, auto_next_start_t: 999 },
          [tgt]: { x: 10 + d, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: corvan, skill: "R", target_id: tgt, force_hit: true }],
      }),
    );
    const start = r.events.find((e) => e.type === "cast_start" && e.unit_id === corvan)!;
    const land = r.events.find((e) => e.type === "projectile_land")!;
    const briefTick = (start.tick as number) + 4 + Math.ceil(d / 1.8);
    expect(land.tick).toBe(briefTick + 1); // documents the FP disagreement
  });

  it("chain Bind 3.2 s with a second target; solo root 1.6 s without", () => {
    const corvan = "blue:jungle" as UnitId;
    const primary = "red:adc" as UnitId;
    const secondary = "red:top" as UnitId;

    const chain = simulate(
      cfg({
        constants: { MATCH_T: 4.0 },
        unit_overrides: {
          [corvan]: { x: 10, y: 8, level: 7, champ: "corvan", spawn_shield_until: 0, auto_next_start_t: 999 },
          [primary]: { x: 13, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
          [secondary]: { x: 14, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: corvan, skill: "R", target_id: primary, force_hit: true }],
      }),
    );
    const leashes = chain.events.filter((e) => e.type === "status_apply" && e.kind === "leash");
    expect(leashes.length).toBeGreaterThanOrEqual(2);
    expect(leashes[0]!.raw_duration as number).toBeCloseTo(3.2, 5);

    const solo = simulate(
      cfg({
        constants: { MATCH_T: 4.0 },
        unit_overrides: {
          [corvan]: { x: 10, y: 8, level: 7, champ: "corvan", spawn_shield_until: 0, auto_next_start_t: 999 },
          [primary]: { x: 13, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
          // Far ally — outside search_r 4.0 of primary.
          [secondary]: { x: 22, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: corvan, skill: "R", target_id: primary, force_hit: true }],
      }),
    );
    const root = solo.events.find((e) => e.type === "status_apply" && e.kind === "root");
    expect(root).toBeDefined();
    expect(root!.raw_duration as number).toBeCloseTo(1.6, 5);
  });
});

describe("Quill R hit times", () => {
  it("hits at 600, 1000, 1400 ms from cast start", () => {
    const quill = "blue:mid" as UnitId;
    const foe = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 3.0 },
        unit_overrides: {
          [quill]: { x: 12, y: 8, level: 7, champ: "quill", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 12.5, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: quill, skill: "R", force_hit: true }],
      }),
    );
    const start = r.events.find((e) => e.type === "cast_start")!;
    const hits = r.events.filter((e) => e.type === "phased_hit");
    expect(hits.map((e) => msFrom(start.t as number, e.t as number))).toEqual([600, 1000, 1400]);
  });
});

describe("Ult CC durations in sim (v1.3)", () => {
  it("Garrow R slow 3.0 s", () => {
    const g = "blue:top" as UnitId;
    const foe = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 3.0 },
        unit_overrides: {
          [g]: { x: 10, y: 8, level: 7, champ: "garrow", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 12, y: 8.5, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: g, skill: "R", aim_x: 15, aim_y: 8, force_hit: true }],
      }),
    );
    const slow = r.events.find((e) => e.type === "status_apply" && e.kind === "slow" && e.target_id === foe);
    expect(slow?.raw_duration).toBeCloseTo(3.0, 5);
  });

  it("Teodric R disarm 2.4 s", () => {
    const teo = "blue:top" as UnitId;
    const foe = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 2.0 },
        unit_overrides: {
          [teo]: { x: 12, y: 8, level: 7, champ: "teodric", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: teo, skill: "R", aim_x: 14, aim_y: 8, force_hit: true }],
      }),
    );
    const disarm = r.events.find((e) => e.type === "status_apply" && e.kind === "disarm");
    expect(disarm?.raw_duration).toBeCloseTo(2.4, 5);
  });

  it("Tavi R cage 2.4 s", () => {
    const tavi = "blue:mid" as UnitId;
    const foe = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 3.0 },
        unit_overrides: {
          [tavi]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: tavi, skill: "R", aim_x: 14, aim_y: 8, force_hit: true }],
      }),
    );
    const cage = r.events.find((e) => e.type === "status_apply" && e.kind === "leash");
    expect(cage?.raw_duration).toBeCloseTo(2.4, 5);
  });

  it("Ves R 4.0 s / 8 pulses", () => {
    const ves = "blue:support" as UnitId;
    const foe = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 6.0 },
        unit_overrides: {
          [ves]: { x: 10, y: 8, level: 7, champ: "ves", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: ves, skill: "R", aim_x: 14, aim_y: 8, force_hit: true }],
      }),
    );
    expect(r.events.filter((e) => e.type === "pulse" && e.unit_id === ves)).toHaveLength(8);
  });

  it("Ostra R slow 3.0 s", () => {
    const ostra = "blue:support" as UnitId;
    const foe = "red:adc" as UnitId;
    const r = simulate(
      cfg({
        constants: { MATCH_T: 3.0 },
        unit_overrides: {
          [ostra]: { x: 12, y: 8, level: 7, champ: "ostra", spawn_shield_until: 0, auto_next_start_t: 999 },
          [foe]: { x: 13, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: ostra, skill: "R", force_hit: true }],
      }),
    );
    const slow = r.events.find((e) => e.type === "status_apply" && e.kind === "slow" && e.target_id === foe);
    expect(slow?.raw_duration).toBeCloseTo(3.0, 5);
  });
});

describe("Ostra Breakwater DR", () => {
  it("8% DR from sources farther than 4.0", () => {
    const ostra = "blue:support" as UnitId;
    const far = "red:adc" as UnitId;
    const near = "red:top" as UnitId;

    const rFar = simulate(
      cfg({
        constants: { MATCH_T: 1.5 },
        unit_overrides: {
          [ostra]: { x: 12, y: 8, level: 7, champ: "ostra", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
          [far]: { x: 18, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
          [near]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
        },
        scripted_damage: [{ tick: 5, source_id: far, target_id: ostra, raw: 1000 }],
      }),
    );
    const rNear = simulate(
      cfg({
        constants: { MATCH_T: 1.5 },
        unit_overrides: {
          [ostra]: { x: 12, y: 8, level: 7, champ: "ostra", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
          [far]: { x: 18, y: 8, level: 7, champ: "brannoch", spawn_shield_until: 0, auto_next_start_t: 999 },
          [near]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999 },
        },
        scripted_damage: [{ tick: 5, source_id: near, target_id: ostra, raw: 1000 }],
      }),
    );
    const farMit = rFar.events.find((e) => e.type === "hit" && e.skill_id === "scripted")!.mitigated as number;
    const nearMit = rNear.events.find((e) => e.type === "hit" && e.skill_id === "scripted")!.mitigated as number;
    expect(farMit).toBeCloseTo(nearMit * 0.92, 5);
  });
});
