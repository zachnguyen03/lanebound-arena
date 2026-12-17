/**
 * Huntress rework: Switchback snare (W), Keen Bolt ricochet (Q), Horizon Volley
 * pin (R). Scripted, AI off, deterministic.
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

function run(spots: Partial<Record<UnitId, Spot>>, casts: Cast[], T: number, extra: Partial<MatchConfig> = {}) {
  const overrides: NonNullable<MatchConfig["unit_overrides"]> = {};
  for (const id of ALL) {
    const s = spots[id];
    overrides[id] = s
      ? { champ: s.champ, x: s.x, y: s.y, level: s.level ?? 7, hp: s.hp ?? 6000, spawn_shield_until: 0, auto_next_start_t: 999 }
      : { x: id.startsWith("blue") ? 1.5 : 22.5, y: 1.5, spawn_shield_until: 0, auto_next_start_t: 999 };
  }
  const cfg: MatchConfig = {
    ...defaultEvenConfig(20261218),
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
    ...extra,
  };
  const r = simulate(cfg);
  const ev = r.events;
  return { r, ev, of: (type: string) => ev.filter((e) => e.type === type) };
}

const hunt = "blue:adc" as UnitId;
const foe = "red:adc" as UnitId;

describe("Huntress rework", () => {
  it("W Switchback: dashes away and leaves a snare that roots and marks", () => {
    const t = run(
      {
        [hunt]: { champ: "huntress", x: 12, y: 8 },
        [foe]: { champ: "kerrig", x: 12.9, y: 8 },
      },
      [{ tick: 5, src: hunt, skill: "W", aim: [14, 8] }],
      3.0,
    );
    const spawn = t.of("trap_spawn");
    expect(spawn.length).toBe(1);
    expect(spawn[0]).toMatchObject({ unit_id: hunt, radius: 1.2 });
    const trigger = t.of("trap_trigger");
    expect(trigger.length).toBe(1);
    expect(trigger[0]!.targets).toContain(foe);
    const roots = t.of("status_apply").filter((e) => e.target_id === foe && e.kind === "root");
    expect(roots.length).toBeGreaterThanOrEqual(1);
    const marks = t.of("mark_apply").filter((e) => e.target_id === foe && e.kind === "huntress");
    expect(marks.length).toBeGreaterThanOrEqual(1);
    // The dash still happens: she ends up ~2 tiles to the right of the trap.
    const unit = t.r.state.units.find((u) => u.id === hunt)!;
    expect(unit.x).toBeGreaterThan(13.5);
  });

  it("W snare does not fire when nobody is inside", () => {
    const t = run(
      {
        [hunt]: { champ: "huntress", x: 12, y: 8 },
        [foe]: { champ: "kerrig", x: 18, y: 8 },
      },
      [{ tick: 5, src: hunt, skill: "W", aim: [14, 8] }],
      3.0,
    );
    expect(t.of("trap_spawn").length).toBe(1);
    expect(t.of("trap_trigger").length).toBe(0);
  });

  it("Q Keen Bolt: ricochets off a marked target and marks the next", () => {
    const second = "red:mid" as UnitId;
    const fastQ = {
      ...SANDBOX_KIT_PATCH,
      huntress: { ...SANDBOX_KIT_PATCH.huntress, Q: { ...SANDBOX_KIT_PATCH.huntress!.Q, CD_s: 1 } },
    };
    const t = run(
      {
        [hunt]: { champ: "huntress", x: 12, y: 8 },
        [foe]: { champ: "kerrig", x: 16, y: 8 },
        [second]: { champ: "ysol", x: 18, y: 8 },
      },
      [
        { tick: 5, src: hunt, skill: "Q", aim: [20, 8] },
        { tick: 20, src: hunt, skill: "Q", aim: [20, 8] },
      ],
      3.0,
      { kit_patch: fastQ },
    );
    const chains = t.of("hit").filter((e) => e.skill_id === "Keen Bolt:chain");
    expect(chains.length).toBe(1);
    expect(chains[0]!.target_id).toBe(second);
    const secondUnit = t.r.state.units.find((u) => u.id === second)!;
    expect(secondUnit.marks.filter((m) => m.kind === "huntress").length).toBe(1);
  });

  it("R Horizon Volley: consuming the mark pins the target", () => {
    const t = run(
      {
        [hunt]: { champ: "huntress", x: 12, y: 8 },
        [foe]: { champ: "kerrig", x: 16, y: 8 },
      },
      [
        { tick: 5, src: hunt, skill: "Q", aim: [20, 8] },
        { tick: 30, src: hunt, skill: "R", aim: [20, 8] },
      ],
      6.0,
    );
    expect(t.of("mark_consume").length).toBeGreaterThanOrEqual(1);
    const roots = t.of("status_apply").filter((e) => e.target_id === foe && e.kind === "root");
    expect(roots.length).toBeGreaterThanOrEqual(1);
  });
});
