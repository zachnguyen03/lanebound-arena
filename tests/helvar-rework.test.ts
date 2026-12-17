/**
 * Helvar rework (Faultcaller): Stoneverse splinters (Q chain), Faultline leaves
 * a lingering fissure (W crater), Cliffwake raises a cliff (R wall segment).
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
    ...defaultEvenConfig(20261220),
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

const hel = "blue:mid" as UnitId;

describe("Helvar rework", () => {
  it("Q Stoneverse splinters into shards after the first hit", () => {
    const t = run(
      {
        [hel]: { champ: "helvar", x: 12, y: 8 },
        "red:adc": { champ: "kerrig", x: 15, y: 8 },
        "red:support": { champ: "ysol", x: 16, y: 8.8 },
        "red:top": { champ: "tolle", x: 16.2, y: 7.4 },
      },
      [{ tick: 5, src: hel, skill: "Q", aim: [20, 8] }],
      2.0,
    );
    const shards = t.of("hit").filter((e) => e.skill_id === "Stoneverse:chain");
    expect(shards.length).toBeGreaterThanOrEqual(1);
  });

  it("W Faultline leaves a fissure that pulses three times", () => {
    const foe = "red:adc" as UnitId;
    const t = run(
      {
        [hel]: { champ: "helvar", x: 12, y: 8 },
        [foe]: { champ: "kerrig", x: 16, y: 8 },
      },
      [{ tick: 5, src: hel, skill: "W", aim: [18, 8] }],
      4.0,
    );
    expect(t.of("crater_start").length).toBe(1);
    const pulses = t.of("pulse").filter((e) => e.skill_id === "Faultline");
    expect(pulses.length).toBe(3);
  });

  it("R Cliffwake raises a cliff wall at the end of the line", () => {
    const t = run(
      {
        [hel]: { champ: "helvar", x: 12, y: 8 },
        "red:adc": { champ: "kerrig", x: 16, y: 8 },
      },
      [{ tick: 5, src: hel, skill: "R", aim: [18, 8] }],
      2.0,
    );
    expect(t.of("hit").some((e) => e.skill_id === "Cliffwake")).toBe(true);
    expect(t.r.state.reed_curtains?.length).toBe(1);
  });
});
