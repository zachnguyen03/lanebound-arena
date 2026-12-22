import { describe, expect, it } from "vitest";
import { KITS } from "../data/champions/kits.js";
import { activeEffects, fogPart, layersOf, telegraphShape } from "../apps/moba-exhibition/src/stage/fx.js";
import { SUPPORTED } from "../apps/moba-exhibition/src/stage/fx-draw.js";
import { recipeFor, type FxKind } from "../apps/moba-exhibition/src/stage/fx-recipes.js";
import { defaultMobaConfig, runMoba, type MobaEvent, type MobaResult } from "../sim/moba/index.js";

const CHAMPS = Object.keys(KITS);
const SKILLS = ["Q", "W", "R"] as const;
const EVENT_KINDS: FxKind[] = [
  "attack", "tower", "minion", "death", "recall", "respawn", "level_up", "structure_destroyed", "objective_kill",
];

let memo: MobaResult | undefined;
const match = () => (memo ??= runMoba(defaultMobaConfig()));

const ev = (t: number, seq: number, type: string, more: Record<string, unknown> = {}): MobaEvent => ({ t, tick: Math.round(t * 10), seq, type, ...more });
const cast = (t: number, seq: number, champ: string, skill: string, more: Record<string, unknown> = {}) =>
  ev(t, seq, "ability_cast", { unit_id: "blue:mid", team: "blue", champ, skill, caster_x: 10, caster_y: 10, x: 13, y: 10, ...more });

describe("recipes on the stage", () => {
  it("gives every skill and event kind a layer the drawing code supports", () => {
    expect(CHAMPS).toHaveLength(30);
    for (const champ of CHAMPS) {
      for (const skill of SKILLS) {
        const layers = recipeFor(champ, skill, "skill").layers;
        expect(layers.some((l) => SUPPORTED.has(l.primitive)), `${champ} ${skill}`).toBe(true);
        // And each cast leaves something to draw.
        const effects = activeEffects([cast(1, 1, champ, skill)], 1);
        expect(effects.flatMap((e) => layersOf(e, e.champ)).length, `${champ} ${skill}`).toBeGreaterThan(0);
      }
    }
    for (const kind of EVENT_KINDS) {
      expect(recipeFor("helvar", null, kind).layers.some((l) => SUPPORTED.has(l.primitive)), kind).toBe(true);
    }
  });

  it("draws every effect event of the sim", () => {
    const at = { x: 1, y: 1, target_x: 1, target_y: 1, tx: 1, ty: 1, unit_id: "u", victim_id: "u", source_id: "u", source_champ: "helvar", skill: "Q", structure_id: "s" };
    const types = [
      "ability_hit", "basic_attack", "structure_attack", "camp_attack", "champion_killed", "recall_start",
      "champion_respawn", "level_up", "structure_destroyed", "objective_killed",
    ];
    for (const type of types) {
      const effects = activeEffects([ev(5, 1, type, at)], 5.05);
      expect(effects.length, type).toBeGreaterThan(0);
      for (const e of effects) expect(layersOf(e, e.champ ?? "helvar").length, type).toBeGreaterThan(0);
    }
  });

  it("never offers a shot in flight", () => {
    for (const champ of CHAMPS) {
      const events = [cast(1, 1, champ, "Q"), ev(1, 2, "basic_attack", { unit_id: "blue:mid" })];
      for (const e of activeEffects(events, 1.05)) {
        expect(layersOf(e, champ).some((l) => l.phase === "flight"), champ).toBe(false);
      }
    }
  });
});

describe("activeEffects", () => {
  it("is empty before the first event", () => {
    const { events } = match();
    expect(activeEffects(events, events[0]!.t - 0.1)).toEqual([]);
    expect(activeEffects([], 100)).toEqual([]);
  });

  it("gives the same effects for the same time after jumping around, oldest event first", () => {
    const { events } = match();
    const times = [44.3, 197.05, 250.6, 672.2];
    const first = times.map((t) => activeEffects(events, t));
    for (const t of [...times].reverse()) activeEffects(events, t + 33);
    expect(times.map((t) => activeEffects(events, t))).toEqual(first);
    for (const effects of first) {
      expect(effects.length).toBeGreaterThan(0);
      const seqs = effects.map((e) => e.seq);
      expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    }
    // Events after the time shown change nothing.
    const t = times[2]!;
    expect(activeEffects(events.filter((e) => e.t <= t), t)).toEqual(first[2]);
  });

  it("stays small in the busiest second of a default match", () => {
    const { events } = match();
    let most = 0;
    for (let i = 0; i < events.length; i++) most = Math.max(most, activeEffects(events, events[i]!.t).length);
    expect(most).toBeGreaterThan(10);
    expect(most).toBeLessThanOrEqual(200);
  });

  it("reads only the last few seconds of a long match", () => {
    let reads = 0;
    const events = Array.from({ length: 40000 }, (_, i) => ev(i / 40, i, "basic_attack", { unit_id: "u" }));
    const counted = new Proxy(events, { get: (a, k) => (typeof k === "string" && /^\d+$/.test(k) && reads++, Reflect.get(a, k)) });
    activeEffects(counted, 900);
    expect(reads).toBeLessThan(400);
  });

  it("times the telegraph by the release when the cast has one, and the area after it", () => {
    const events = [cast(2, 1, "isra", "R", { release_t: 3.7 })];
    expect(activeEffects(events, 3).map((e) => e.part)).toEqual(["windup"]);
    const after = activeEffects(events, 3.8);
    expect(after.map((e) => e.part)).toContain("area");
    expect(after.find((e) => e.part === "area")!.age).toBeCloseTo(0.1);
    const stopped = [...events, ev(2.5, 2, "cast_interrupted", { unit_id: "blue:mid" })];
    expect(activeEffects(stopped, 3)).toEqual([]);
    expect(activeEffects(stopped, 3.8)).toEqual([]);
  });

  it("shows a recall until it completes or breaks", () => {
    for (const end of ["recall_complete", "recall_interrupted", "champion_killed"]) {
      const events = [ev(10, 1, "recall_start", { unit_id: "u" }), ev(12, 2, end, { unit_id: "u", victim_id: "u" })];
      expect(activeEffects(events, 11).map((e) => e.kind), end).toEqual(["recall"]);
      expect(activeEffects(events, 12.1).map((e) => e.kind), end).not.toContain("recall");
    }
  });

  it("centres a self skill on the caster", () => {
    const [telegraph] = activeEffects([cast(1, 1, "calder", "W")], 1);
    expect(telegraph!.to).toMatchObject({ x: 10, y: 10 });
  });
});

describe("telegraphs", () => {
  const windup = (champ: string, skill: "Q" | "W" | "R") => recipeFor(champ, skill, "skill").layers.find((l) => l.phase === "windup")!;
  const origin = { x: 10, y: 10 };
  const aim = { x: 13, y: 14 };

  it("has the true size at the true place", () => {
    const heading = Math.atan2(4, 3);
    expect(telegraphShape(windup("garrow", "R"), origin, aim)).toEqual({ type: "beam", x: 10, y: 10, angle: heading, length: 5, width: 1.6 });
    expect(telegraphShape(windup("vashti", "W"), origin, aim)).toEqual({ type: "beam", x: 10, y: 10, angle: heading, length: 4, width: 1.2 });
    expect(telegraphShape(windup("kerrig", "R"), origin, aim)).toMatchObject({ type: "beam", length: 5 });
    expect(telegraphShape(windup("calder", "W"), origin, origin)).toEqual({ type: "ring", x: 10, y: 10, radius: 2.2 });
  });

  it("lays a wall across the aim line, centred on the aim", () => {
    const wall = telegraphShape(windup("fenwick", "R"), origin, { x: 15, y: 10 });
    expect(wall).toMatchObject({ type: "beam", length: 6, width: 0.5, angle: Math.PI / 2 });
    expect(wall.x).toBeCloseTo(15);
    expect(wall.y).toBeCloseTo(7);
  });

  it("gives every beam a width", () => {
    let beams = 0;
    for (const champ of CHAMPS) {
      for (const skill of SKILLS) {
        const shape = telegraphShape(windup(champ, skill), origin, aim);
        if (shape.type !== "beam") continue;
        beams++;
        expect(shape.width, `${champ} ${skill}`).toBeGreaterThan(0);
      }
    }
    expect(beams).toBeGreaterThan(20);
  });
});

describe("fog", () => {
  const source = { x: 5, y: 5 };
  const place = { x: 40, y: 40 };
  const sees = (spots: { x: number; y: number }[]) => (x: number, y: number) => spots.some((s) => s.x === x && s.y === y);

  it("draws nothing of a hidden source at a hidden place", () => {
    expect(fogPart(false, source, place, sees([]))).toBeNull();
  });
  it("draws only the part on a visible target of a hidden source", () => {
    expect(fogPart(false, source, place, sees([place]))).toBe("place");
  });
  it("draws everything of the own team, a seen source, or with fog off", () => {
    expect(fogPart(true, source, place, sees([]))).toBe("all");
    expect(fogPart(false, source, place, sees([source]))).toBe("all");
    expect(fogPart(false, source, place, undefined)).toBe("all");
  });
});
