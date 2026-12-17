/**
 * Isra rework: Fuse Shot (Q fuse), Recoil Step (W empower), Starfall Mortar (R crater).
 * Scripted, AI off, deterministic.
 */
import { describe, expect, it } from "vitest";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
import type { MatchConfig, UnitId } from "../sim/types.js";

type Spot = { champ: string; x: number; y: number; level?: number; hp?: number };
type Cast = { tick: number; src: UnitId; skill: "Q" | "W" | "R"; target?: UnitId; aim?: [number, number] };

const ALL: UnitId[] = [
  "blue:top", "blue:jungle", "blue:mid", "blue:adc", "blue:support",
  "red:top", "red:jungle", "red:mid", "red:adc", "red:support",
] as UnitId[];

function run(spots: Partial<Record<UnitId, Spot>>, casts: Cast[], T: number) {
  const overrides: NonNullable<MatchConfig["unit_overrides"]> = {};
  for (const id of ALL) {
    const s = spots[id];
    overrides[id] = s
      ? { champ: s.champ, x: s.x, y: s.y, level: s.level ?? 7, hp: s.hp ?? 6000, spawn_shield_until: 0, auto_next_start_t: 999 }
      : { x: id.startsWith("blue") ? 1.5 : 22.5, y: 1.5, spawn_shield_until: 0, auto_next_start_t: 999 };
  }
  const cfg: MatchConfig = {
    ...defaultEvenConfig(20261216),
    ai_enabled: false,
    forced_clock_end: true,
    constants: { MATCH_T: T, SPAWN_SHIELD_S: 0 },
    kit_patch: SANDBOX_KIT_PATCH,
    unit_overrides: overrides,
    scripted_casts: casts.map((k) => ({
      tick: k.tick,
      source_id: k.src,
      skill: k.skill,
      ...(k.target ? { target_id: k.target } : {}),
      ...(k.aim ? { aim_x: k.aim[0], aim_y: k.aim[1] } : {}),
      force_hit: true,
    })),
  };
  const r = simulate(cfg);
  const ev = r.events;
  return { r, ev, of: (type: string) => ev.filter((e) => e.type === type) };
}

const isra = "blue:adc" as UnitId;

describe("Isra rework", () => {
  it("Q Fuse Shot: line hit plants a fuse that detonates in an AoE and slows", () => {
    const first = "red:adc" as UnitId;
    const second = "red:support" as UnitId;
    const t = run(
      {
        [isra]: { champ: "isra", x: 12, y: 8 },
        [first]: { champ: "huntress", x: 15, y: 8 },
        [second]: { champ: "ysol", x: 15.6, y: 8.6 },
      },
      [{ tick: 5, src: isra, skill: "Q", aim: [20, 8] }],
      3.0,
    );
    const applied = t.of("fuse_apply");
    expect(applied.length).toBe(1);
    expect(applied[0]).toMatchObject({ target_id: first, source_id: isra });
    const det = t.of("fuse_detonate");
    expect(det.length).toBe(1);
    expect(det[0]!.target_id).toBe(first);
    expect(det[0]!.hits).toEqual(expect.arrayContaining([first, second]));
    const fuseHits = t.of("hit").filter((e) => e.skill_id === "Fuse Shot:fuse");
    expect(fuseHits.length).toBeGreaterThanOrEqual(2);
    const slows = t.of("status_apply").filter((e) => e.kind === "slow" && (e.target_id === first || e.target_id === second));
    expect(slows.length).toBeGreaterThanOrEqual(2);
  });

  it("W Recoil Step: dash grants 2 empowered autos and an AS buff", () => {
    const t = run({ [isra]: { champ: "isra", x: 12, y: 8 } }, [{ tick: 5, src: isra, skill: "W", aim: [13, 8] }], 1.0);
    expect(t.of("as_buff").some((e) => e.unit_id === isra && e.pct === 0.2)).toBe(true);
    const unit = t.r.state.units.find((u) => u.id === isra)!;
    expect(unit.empower_autos?.remaining).toBe(2);
    expect(unit.empower_autos?.atk).toBeCloseTo(0.35, 9);
  });

  it("R Starfall Mortar: impact leaves a crater that pulses 3 times", () => {
    const foe = "red:adc" as UnitId;
    const t = run(
      {
        [isra]: { champ: "isra", x: 12, y: 8 },
        [foe]: { champ: "huntress", x: 16, y: 8 },
      },
      [{ tick: 5, src: isra, skill: "R", aim: [16, 8] }],
      4.5,
    );
    expect(t.of("crater_start").length).toBe(1);
    const pulses = t.of("pulse").filter((e) => e.skill_id === "Starfall Mortar");
    expect(pulses.length).toBe(3);
    const mortarHits = t.of("hit").filter((e) => e.skill_id === "Starfall Mortar");
    expect(mortarHits.length).toBeGreaterThanOrEqual(4); // land + 3 pulses
  });
});
