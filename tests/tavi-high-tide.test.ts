/**
 * Tavi Q High Tide: Brine Lash becomes the Tide Sweep ring while she stands inside
 * one of her own salt fields (W Salt Ring / R Tide-Circle). Form is snapshotted at
 * cast start; the cone is kept as a fallback when nothing is in ring range.
 */
import { describe, expect, it } from "vitest";
import { KITS } from "../data/champions/kits.js";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import { insideOwnSaltField } from "../sim/wave2.js";
import type { MatchConfig, MatchState, UnitId, UnitState } from "../sim/types.js";

const TAVI: UnitId = "blue:mid";
const FRONT: UnitId = "red:adc";
const BACK: UnitId = "red:support";

function cfg(partial: Partial<MatchConfig> = {}): MatchConfig {
  return {
    ...defaultEvenConfig(20261217),
    constants: { MATCH_T: 4.0, ...(partial.constants as object) },
    ai_enabled: false,
    ...partial,
  };
}

type SimResult = ReturnType<typeof simulate>;

const qName = (): string => KITS.tavi!.Q.name;

function qHits(r: SimResult) {
  return r.events.filter((e) => e.type === "hit" && e.skill_id === qName());
}

function qRolls(r: SimResult) {
  return r.events.filter((e) => e.type === "skillshot_roll" && e.skill_id === qName());
}

function hitTargets(r: SimResult): string[] {
  return qHits(r).map((e) => String(e.target_id));
}

describe("Tavi Q High Tide (field form)", () => {
  it("kit data: ring r 3.4, 100 + 0.8 POW, 20% slow 1.0 s, enemy fallback", () => {
    expect(KITS.tavi!.Q.field_form).toEqual({
      field_kinds: ["salt_ring", "tide_circle"],
      shape: "circle_self",
      radius: 3.4,
      damage: { base: 100, pow: 0.8 },
      slow: { pct: 0.2, duration_s: 1.0, school: "magic" },
      require_enemy_in_radius: true,
    });
  });

  it("insideOwnSaltField: boundary, end tick, field kind and owner", () => {
    const tavi = { id: TAVI, x: 3.0, y: 8 } as unknown as UnitState;
    const at = (x: number) => ({ ...tavi, x }) as unknown as UnitState;
    const field = (over: Record<string, unknown> = {}) => ({
      owner_id: TAVI,
      kind: "salt_ring",
      x: 0,
      y: 8,
      radius: 3.0,
      end_t: 10,
      ...over,
    });
    const state = (fields: unknown[]) => ({ ground_fields: fields }) as unknown as MatchState;

    expect(insideOwnSaltField(tavi, state([field()]), 5)).toBe(true);
    // Exactly on the radius is inside (same epsilon as Salt Circle DR).
    expect(insideOwnSaltField(at(3.000001), state([field()]), 5)).toBe(false);
    // End tick: the field is gone at now === end_t (Q8).
    expect(insideOwnSaltField(tavi, state([field()]), 10)).toBe(false);
    // Wrong kind or not her field.
    expect(insideOwnSaltField(tavi, state([field({ kind: "gale" })]), 5)).toBe(false);
    expect(insideOwnSaltField(tavi, state([field({ owner_id: "red:mid" })]), 5)).toBe(false);
    // R Tide-Circle qualifies too.
    expect(insideOwnSaltField(tavi, state([field({ kind: "tide_circle" })]), 5)).toBe(true);
  });

  it("outside any field Q is the cone and rolls Aim", () => {
    const r = simulate(
      cfg({
        unit_overrides: {
          [TAVI]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
          [FRONT]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [{ tick: 1, source_id: TAVI, skill: "Q", aim_x: 14, aim_y: 8 }],
      }),
    );
    expect(qRolls(r).length).toBeGreaterThan(0);
  });

  it("inside W Salt Ring Q is the ring: no Aim roll, same target hit", () => {
    const r = simulate(
      cfg({
        unit_overrides: {
          [TAVI]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
          [FRONT]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [
          { tick: 1, source_id: TAVI, skill: "W", aim_x: 11, aim_y: 8 },
          { tick: 12, source_id: TAVI, skill: "Q", aim_x: 14, aim_y: 8 },
        ],
      }),
    );
    expect(qRolls(r)).toHaveLength(0);
    expect(hitTargets(r)).toContain(FRONT);
  });

  it("ring hits both sides of Tavi; the cone only hits the aimed side", () => {
    const units = {
      [TAVI]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
      [FRONT]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
      [BACK]: { x: 8.5, y: 8, level: 7, champ: "ysol", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
    } as MatchConfig["unit_overrides"];

    const ring = simulate(
      cfg({
        unit_overrides: units,
        scripted_casts: [
          { tick: 1, source_id: TAVI, skill: "W", aim_x: 11, aim_y: 8 },
          { tick: 12, source_id: TAVI, skill: "Q", aim_x: 14, aim_y: 8 },
        ],
      }),
    );
    expect(hitTargets(ring)).toEqual(expect.arrayContaining([FRONT, BACK]));

    const cone = simulate(
      cfg({
        unit_overrides: units,
        scripted_casts: [{ tick: 1, source_id: TAVI, skill: "Q", aim_x: 14, aim_y: 8, force_hit: true }],
      }),
    );
    expect(hitTargets(cone)).toContain(FRONT);
    expect(hitTargets(cone)).not.toContain(BACK);
  });

  it("her own R Tide-Circle also enables the ring", () => {
    const r = simulate(
      cfg({
        unit_overrides: {
          [TAVI]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
          [FRONT]: { x: 13, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [
          { tick: 1, source_id: TAVI, skill: "R", aim_x: 11, aim_y: 8 },
          { tick: 10, source_id: TAVI, skill: "Q", aim_x: 13, aim_y: 8 },
        ],
      }),
    );
    expect(qRolls(r)).toHaveLength(0);
    expect(hitTargets(r)).toContain(FRONT);
  });

  it("end tick: Q on the tick the field ends is the cone", () => {
    // W cast at tick 1: field lives 0.4 .. 1.9, so tick 19 is the end tick.
    const r = simulate(
      cfg({
        unit_overrides: {
          [TAVI]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
          [FRONT]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [
          { tick: 1, source_id: TAVI, skill: "W", aim_x: 11, aim_y: 8 },
          { tick: 19, source_id: TAVI, skill: "Q", aim_x: 14, aim_y: 8 },
        ],
      }),
    );
    expect(qRolls(r).length).toBeGreaterThan(0);
  });

  it("snapshot: Q cast just before the field ends still resolves as the ring", () => {
    // Cast at tick 18 (inside), resolves at ~2.1 after the field is gone at 1.9.
    const r = simulate(
      cfg({
        unit_overrides: {
          [TAVI]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
          [FRONT]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [
          { tick: 1, source_id: TAVI, skill: "W", aim_x: 11, aim_y: 8 },
          { tick: 18, source_id: TAVI, skill: "Q", aim_x: 14, aim_y: 8 },
        ],
      }),
    );
    expect(qRolls(r)).toHaveLength(0);
    expect(hitTargets(r)).toContain(FRONT);
  });

  it("fallback: inside the field with no enemy in ring range keeps the cone", () => {
    // Enemy at 4.0 tiles: outside r 3.4, inside the 4.6 cone.
    const r = simulate(
      cfg({
        unit_overrides: {
          [TAVI]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
          [FRONT]: { x: 15, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [
          { tick: 1, source_id: TAVI, skill: "W", aim_x: 11, aim_y: 8 },
          { tick: 12, source_id: TAVI, skill: "Q", aim_x: 15, aim_y: 8 },
        ],
      }),
    );
    expect(qRolls(r).length).toBeGreaterThan(0);
  });

  it("cast_start marks the ring form with cast_form: field, cone casts omit it", () => {
    const units = {
      [TAVI]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
      [FRONT]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
    } as MatchConfig["unit_overrides"];
    const ring = simulate(
      cfg({
        unit_overrides: units,
        scripted_casts: [
          { tick: 1, source_id: TAVI, skill: "W", aim_x: 11, aim_y: 8 },
          { tick: 12, source_id: TAVI, skill: "Q", aim_x: 14, aim_y: 8 },
        ],
      }),
    );
    const ringStarts = ring.events.filter(
      (e) => e.type === "cast_start" && e.unit_id === TAVI && e.skill_id === qName(),
    );
    expect(ringStarts).toHaveLength(1);
    expect(ringStarts[0]!.cast_form).toBe("field");

    const cone = simulate(
      cfg({
        unit_overrides: units,
        scripted_casts: [{ tick: 1, source_id: TAVI, skill: "Q", aim_x: 14, aim_y: 8, force_hit: true }],
      }),
    );
    const coneStarts = cone.events.filter(
      (e) => e.type === "cast_start" && e.unit_id === TAVI && e.skill_id === qName(),
    );
    expect(coneStarts).toHaveLength(1);
    expect(coneStarts[0]!.cast_form).toBeUndefined();
  });

  it("ring damage uses the form numbers (100 + 0.8 POW) and applies a 1.0 s slow", () => {
    const r = simulate(
      cfg({
        unit_overrides: {
          [TAVI]: { x: 11, y: 8, level: 7, champ: "tavi", spawn_shield_until: 0, auto_next_start_t: 999 },
          [FRONT]: { x: 13, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 9000 },
        },
        scripted_casts: [
          { tick: 1, source_id: TAVI, skill: "W", aim_x: 11, aim_y: 8 },
          { tick: 12, source_id: TAVI, skill: "Q", aim_x: 13, aim_y: 8 },
        ],
      }),
    );
    const hit = qHits(r).find((e) => e.target_id === FRONT)!;
    expect(hit).toBeDefined();
    // Level-7 Tavi POW is 100 -> ring raw is 100 + 0.8 * 100 = 180.
    expect(hit.raw as number).toBeCloseTo(180, 6);
    const slow = r.events.find(
      (e) => e.type === "status_apply" && e.target_id === FRONT && e.kind === "slow" && (e.raw_duration as number) === 1.0,
    );
    expect(slow).toBeDefined();
  });
});
