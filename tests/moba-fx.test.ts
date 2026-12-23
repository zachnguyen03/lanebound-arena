import { describe, expect, it } from "vitest";
import { KITS } from "../data/champions/kits.js";
import { activeEffects, layersOf, placeEffect, telegraphShape, type FxUnit } from "../apps/moba-exhibition/src/stage/fx.js";
import { Container, Texture, type Sprite } from "pixi.js";
import { Effects, unitsOf } from "../apps/moba-exhibition/src/stage/fx-draw.js";
import { ART_PX, CAMERA_PX, CAMERA_PY } from "../apps/moba-exhibition/src/cameraRig.js";
import SHOT_MANIFEST from "../apps/moba-exhibition/src/assets/moba/shots/manifest.json";
import type { Shown } from "../apps/moba-exhibition/src/stage/fog.js";
import type { Layers } from "../apps/moba-exhibition/src/stage/stage.js";
import { Textures } from "../apps/moba-exhibition/src/stage/textures.js";
import { fogged, teamSight, seenEnemies } from "../apps/moba-exhibition/src/stage/fog.js";
import { frameIndexAt } from "../apps/moba-exhibition/src/model.js";
import { sampleWorld } from "../apps/moba-exhibition/src/stage/sampling.js";
import { recipeFor, type FxKind } from "../apps/moba-exhibition/src/stage/fx-recipes.js";
import { defaultMobaConfig, pointVisible, runMoba, type MobaEvent, type MobaPendingCast, type MobaResult, type MobaState, type MobaTeam } from "../sim/moba/index.js";
import { dashDestination } from "../sim/moba/combat.js";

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

/** The effect drawing on bare containers, with a blank texture for all its art. */
function drawing(shot: () => unknown = () => null) {
  const layers = { groundFx: new Container(), foreFx: new Container() };
  const art = new Proxy({}, { get: () => Texture.WHITE });
  const effects = new Effects(layers as unknown as Layers, { art, glow: Texture.WHITE, shot } as unknown as Textures);
  return {
    /** The sprites on screen after drawing `events` at `time`. */
    draw(events: MobaEvent[], time: number, shown: Shown, fog: MobaTeam | null = null, sees: (x: number, y: number) => boolean = () => true): Sprite[] {
      effects.update(events, time, shown, fog, fog ? sees : undefined, false);
      return [...layers.groundFx.children, ...layers.foreFx.children].filter((c) => c.visible && c.alpha > 0) as Sprite[];
    },
  };
}
const nothing = { champions: [], minions: [], dying: [], frame: { minions: [], structures: [], camps: [] } } as unknown as Shown;
/** The unit and the structure the events below name. */
const named = {
  champions: [{ unit: { id: "u", team: "red", champ: "helvar", alive: true }, x: 13, y: 10 }],
  minions: [],
  dying: [],
  frame: { minions: [], camps: [], structures: [{ id: "s", x: 13, y: 10, team: "red" }] },
} as unknown as Shown;
/** Every field an effect event may carry. */
const at = { x: 13, y: 10, target_x: 13, target_y: 10, tx: 13, ty: 10, source_x: 10, source_y: 10, unit_id: "u", victim_id: "u", source_id: "u", source_champ: "helvar", skill: "Q", structure_id: "s" };

describe("recipes on the stage", () => {
  it("puts something on screen for every skill, as it winds up and as it goes off", () => {
    expect(CHAMPS).toHaveLength(30);
    const { draw } = drawing();
    for (const champ of CHAMPS) {
      for (const skill of SKILLS) {
        expect(draw([cast(1, 1, champ, skill, { release_t: 2 })], 1.5, nothing).length, `${champ} ${skill} windup`).toBeGreaterThan(0);
        // What flies has no area of its own; its impact is the ability_hit.
        const hit = ev(1, 1, "ability_hit", { ...at, source_champ: champ, skill });
        expect(draw([hit], 1.05, nothing).length, `${champ} ${skill} hit`).toBeGreaterThan(0);
      }
    }
  });

  it("draws every effect event of the sim", () => {
    const { draw } = drawing();
    const types = [
      "ability_hit", "basic_attack", "structure_attack", "camp_attack", "champion_killed", "recall_start",
      "champion_respawn", "level_up", "structure_destroyed", "objective_killed",
    ];
    for (const type of types) {
      const effects = activeEffects([ev(5, 1, type, at)], 5.05);
      expect(effects.length, type).toBeGreaterThan(0);
      for (const e of effects) expect(layersOf(e, e.champ ?? "helvar").length, type).toBeGreaterThan(0);
      expect(draw([ev(5, 1, type, at)], 5.05, named).length, type).toBeGreaterThan(0);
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
    // Moments taken from the match itself, so a balance change in the sim does not empty them.
    const swings = events.filter((e) => e.type === "basic_attack");
    // A ranged swing shows nothing for its first moments, so take the next one that does.
    const times = [0.1, 0.3, 0.6, 0.9].map((f) => swings.slice(Math.floor(swings.length * f)).find((e) => activeEffects(events, e.t + 0.05).length > 0)!.t + 0.05);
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
    const events = [cast(2, 1, "garrow", "R", { release_t: 3.7 })];
    expect(activeEffects(events, 3).map((e) => e.part)).toEqual(["windup"]);
    const after = activeEffects(events, 3.8);
    expect(after.map((e) => e.part)).toContain("area");
    expect(after.find((e) => e.part === "area")!.age).toBeCloseTo(0.1);
    const stopped = [...events, ev(2.5, 2, "cast_interrupted", { unit_id: "blue:mid" })];
    expect(activeEffects(stopped, 3)).toEqual([]);
    expect(activeEffects(stopped, 3.8)).toEqual([]);
  });

  it("starts the area where and when the damage lands, after the landing delay", () => {
    const events = [cast(2, 1, "isra", "R", { release_t: 2.5 })];
    const lands = 2.5 + KITS.isra!.R.land_delay_s!;
    expect(activeEffects(events, lands - 0.05).map((e) => e.part)).toEqual(["windup"]);
    expect(activeEffects(events, lands - 0.05)[0]!.dur).toBeCloseTo(lands - 2);
    expect(activeEffects(events, lands + 0.1).find((e) => e.part === "area")!.age).toBeCloseTo(0.1);
    // Once released, the caster being stopped does not call the landing back.
    const late = [...events, ev(2.8, 2, "cast_interrupted", { unit_id: "blue:mid" })];
    expect(activeEffects(late, lands + 0.1).map((e) => e.part)).toContain("area");
  });

  it("shows the blow of a shot when and where it arrives, not as it leaves", () => {
    for (const [type, by, kind] of [["basic_attack", { unit_id: "u" }, "attack"], ["structure_attack", { structure_id: "t" }, "tower"]] as const) {
      const id = `10:${"unit_id" in by ? "u" : "t"}:${kind}`;
      const events = [
        ev(1, 1, "projectile_spawn", { proj_id: id }),
        ev(1, 2, type, { ...by, target_id: "them", team: "blue" }),
        ev(1.4, 3, "projectile_end", { proj_id: id, reason: "hit" }),
      ];
      expect(activeEffects(events, 1.1), kind).toEqual([]);
      const [hit] = activeEffects(events, 1.45);
      expect(hit, kind).toMatchObject({ kind, seq: 3, to: { id: "them" } });
      expect(hit!.age).toBeCloseTo(0.05);
      // A shot that runs out hits nothing.
      expect(activeEffects([events[0]!, events[1]!, ev(1.4, 3, "projectile_end", { proj_id: id, reason: "expired" })], 1.45)).toEqual([]);
    }
  });

  it("lands a dash where it ends: the burst and the end of its telegraph", () => {
    const dash = KITS.huntress!.W.dash_tiles!;
    const short = activeEffects([cast(1, 1, "huntress", "W", { x: 11, y: 10, release_t: 1.5 })], 1.2);
    expect(short[0]).toMatchObject({ reach: 1, to: { x: 11, y: 10 } });
    const [long] = activeEffects([cast(1, 1, "huntress", "W", { x: 30, y: 10, release_t: 1.5 })], 1.2);
    expect(long).toMatchObject({ reach: dash, to: { x: 10 + dash, y: 10 } });
    expect(placeEffect(long!, new Map(), null)!.layers.find((l) => l.primitive === "beam")!.size).toBe(dash);
  });

  it("ends a streak's telegraph where the body stops, short of its target, and at its full length if that is farther", () => {
    const beam = (x: number) => placeEffect(activeEffects([cast(1, 1, "rhedan", "R", { x, release_t: 1.5 })], 1.2)[0]!, new Map(), null)!.layers.find((l) => l.primitive === "beam")!;
    // Where the sim itself carries the caster, so the telegraph follows if its rule changes.
    const travelled = (x: number) => {
      const unit = (id: string, at: number) => ({ id, champ: "rhedan", alive: true, x: at, y: 10 });
      const state = { champions: [unit("a", 10), unit("b", x)], minions: [], structures: [] } as unknown as MobaState;
      const pending = { sourceId: "a", champ: "rhedan", skill: "R", targetId: "b", aimX: x, aimY: 10 } as unknown as MobaPendingCast;
      return dashDestination(state, pending)!.x - 10;
    };
    // Farther on, the sim also stops at a wall, which the telegraph does not know.
    for (const x of [10.5, 13]) expect(beam(x).size, `target at ${x}`).toBeCloseTo(travelled(x), 9);
    expect(beam(13).size).toBeLessThan(3);
    expect(beam(30).size).toBe(KITS.rhedan!.R.dash_tiles);
  });

  it("dashes a skill cast on the spot the team's own way", () => {
    const dash = KITS.huntress!.W.dash_tiles!;
    for (const [side, way] of [["blue", 1], ["red", -1]] as const) {
      const [telegraph] = activeEffects([cast(1, 1, "huntress", "W", { team: side, x: 10, y: 10, release_t: 1.5 })], 1.2);
      expect(telegraph!.to, side).toMatchObject({ x: 10 + way * dash, y: 10 });
    }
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
  const place = { x: 40, y: 30 };
  const sees = (...spots: { x: number; y: number }[]) => (x: number, y: number) => spots.some((s) => s.x === x && s.y === y);
  const unit = (at: { x: number; y: number }, team: MobaTeam, more: Partial<FxUnit> = {}): FxUnit => ({ ...at, team, lift: 1, ...more });
  /** A blue champion at `source` acting on someone of `side` at `place`. */
  const units = (side: MobaTeam = "red", more: Partial<FxUnit> = {}) =>
    new Map([["blue:mid", unit(source, "blue")], ["them", unit(place, side, more)]]);
  const swing = () =>
    activeEffects([ev(1, 1, "basic_attack", { unit_id: "blue:mid", team: "blue", target_id: "them", source_x: 5, source_y: 5, target_x: 40, target_y: 30 })], 1.05)[0]!;
  const hit = (champ: string, skill: string) =>
    activeEffects([ev(1, 1, "ability_hit", { source_id: "blue:mid", source_champ: champ, source_team: "blue", skill, target_id: "them", x: 40, y: 30 })], 1.05)[0]!;
  // Kits with melee attacks swing; the champion colours the smear.
  const melee = (effect: ReturnType<typeof swing>) => ({ ...effect, champ: "rhedan" });
  const primitives = (p: ReturnType<typeof placeEffect>) => p!.layers.map((l) => l.primitive);

  it("draws nothing of a hidden source at a hidden place", () => {
    expect(placeEffect(swing(), units("blue"), "red", sees())).toBeNull();
  });

  it("draws only the part on a visible target of a hidden source", () => {
    const placed = placeEffect(melee(swing()), units(), "red", sees(place))!;
    expect(placed).toMatchObject({ all: false, at: place, from: place, angle: 0 });
    expect(primitives(placed)).not.toContain("smear");
  });

  it("draws everything of the own team, a seen source, or with fog off", () => {
    for (const [fog, look] of [["blue", sees(source, place)], ["red", sees(source, place)], [null, undefined]] as const) {
      const placed = placeEffect(melee(swing()), units(), fog, look)!;
      expect(placed).toMatchObject({ all: true, from: source, at: place });
      expect(placed.angle).toBeCloseTo(Math.atan2(25, 35));
      expect(primitives(placed)).toContain("smear");
    }
  });

  it("marks no hidden enemy, whoever hit it", () => {
    for (const effect of [melee(swing()), hit("helvar", "Q")]) {
      expect(placeEffect(effect, units(), "blue", sees(source)), effect.kind).toBeNull();
    }
    // Where the unit is now counts, not where the event left it.
    expect(placeEffect(hit("helvar", "Q"), units(), "blue", sees(source, { x: 41, y: 30 }))).toBeNull();
    // Structures stand in view through the fog.
    expect(placeEffect(swing(), units("red", { structure: true }), "blue", sees(source))).not.toBeNull();
  });

  it("turns nothing toward a hidden enemy", () => {
    // Helvar W leaves a long piece of art on the ground, which used to lie along the line from the caster.
    const fissure = placeEffect(hit("helvar", "W"), units(), "red", sees(place))!;
    expect(fissure).toMatchObject({ all: false, from: place, at: place, angle: 0 });
    expect(fissure.layers.map((l) => l.sprite)).toContain("w-fissure");
    // The team's own death does not point at a killer it cannot see.
    const death = activeEffects([ev(1, 1, "champion_killed", { victim_id: "them", victim_team: "red", killer_id: "blue:mid" })], 1.05)[0]!;
    expect(placeEffect(death, units(), "red", sees(place))).toMatchObject({ from: place, at: place, angle: 0 });
    // A caster who was seen casting and is now out of sight gives no beam from where it stood.
    const gone = new Map([["blue:mid", unit({ x: 20, y: 20 }, "blue")]]);
    const beam = activeEffects([cast(1, 1, "garrow", "R", { x: 40, y: 30 })], 1.05).find((e) => e.part === "windup")!;
    const look = sees({ x: 10, y: 10 }, place);
    expect(placeEffect(beam, gone, "red", look)!.layers.map((l) => l.primitive)).not.toContain("beam");
  });

  const alphas = (p: ReturnType<typeof placeEffect>) => Object.fromEntries(p!.layers.map((l) => [l.primitive, l.alpha]));

  it("fades with an enemy on its way into or out of sight, instead of popping", () => {
    // Red looks at a blue unit that has just left sight: its sprite is at 0.4, so is what lies on it.
    const fading = (fade: number) => units("blue").set("them", unit(place, "blue", { fade }));
    const own = units("red").set("blue:mid", unit(source, "blue", { team: "red" }));
    const attack = () => ({ ...melee(swing()), team: "red" as const });
    expect(own.get("them")!.fade).toBeUndefined();
    const onThem = placeEffect(hit("helvar", "Q"), fading(0.4), "red", sees(source))!;
    for (const l of onThem.layers) expect(l.alpha).toBe(0.4);
    expect(placeEffect(hit("helvar", "Q"), fading(0), "red", sees(source, place))).toBeNull();
    // The red team's own swing at it fades the same way.
    for (const l of placeEffect(attack(), new Map([...own, ["them", unit(place, "blue", { fade: 0.4 })]]), "red", sees(source))!.layers) {
      expect(l.alpha).toBe(0.4);
    }
  });

  it("fades only what leads back to a caster on its way out of sight", () => {
    const caster = units("red").set("blue:mid", unit(source, "blue", { fade: 0.25 }));
    const placed = placeEffect(melee(swing()), caster, "red", sees(place))!;
    expect(placed.all).toBe(true);
    expect(alphas(placed)).toMatchObject({ smear: 0.25, burst: 1 });
    const gone = units("red").set("blue:mid", unit(source, "blue", { fade: 0 }));
    expect(placeEffect(melee(swing()), gone, "red", sees(place))!.all).toBe(false);
  });

  it("thins the dust of a fallen inhibitor where a champion it shows stands in it", () => {
    const fallen = [ev(1, 1, "structure_destroyed", { structure_id: "s", owner: "red", structure_kind: "inhibitor" })];
    const shown = (champion?: { fade?: number; dx: number }) => ({
      champions: champion ? [{ unit: { id: "c", team: "red", champ: "helvar", alive: true }, x: 30 + champion.dx, y: 29.56, fade: champion.fade }] : [],
      minions: [],
      dying: [],
      frame: { minions: [], camps: [], structures: [{ id: "s", x: 30, y: 30, team: "red" }] },
    }) as unknown as Shown;
    const { draw } = drawing();
    const ink = (s: Shown) => draw(fallen, 1.1, s, "blue").reduce((sum, sprite) => sum + sprite.alpha, 0);
    const clear = ink(shown());
    expect(ink(shown({ dx: 0 }))).toBeLessThan(clear * 0.8);
    expect(ink(shown({ dx: 20 }))).toBe(clear);
    // A hidden enemy must not show as a hole in the dust.
    expect(ink(shown({ dx: 0, fade: 0 }))).toBe(clear);
  });

  it("keeps the team's own cast on the ground it chose when the target walks away", () => {
    const events = [cast(1, 1, "torun", "W", { x: 40, y: 30, target_id: "them" })];
    const walked = units("red"); // "them" is at `place`, the cast point, at first.
    for (const [time, spot] of [[1, place], [1.2, { x: 44, y: 33 }], [1.4, { x: 50, y: 40 }]] as const) {
      walked.set("them", unit(spot, "red"));
      const drawn = activeEffects(events, time).map((e) => placeEffect(e, walked, "blue", sees(source)));
      expect(drawn.length).toBeGreaterThan(0);
      for (const placed of drawn) expect(placed!.at).toEqual(place);
    }
  });

  it("draws nothing of an enemy cast on an ally the team cannot see", () => {
    // Blue casts from (10, 10) on its own ally "them"; red sees the caster.
    const caster = { x: 10, y: 10 };
    const at = (spot: { x: number; y: number }) => units("blue").set("blue:mid", unit(caster, "blue")).set("them", unit(spot, "blue"));
    for (const [champ, skill] of [["torun", "W"], ["saelo", "W"], ["garrow", "R"]] as const) {
      const effects = activeEffects([cast(1, 1, champ, skill, { x: 40, y: 30, target_id: "them" })], 1.05);
      expect(effects.length).toBeGreaterThan(0);
      for (const effect of effects) {
        const name = `${champ} ${effect.part}`;
        expect(placeEffect(effect, at(place), "red", sees(caster)), name).toBeNull();
        // Also when the cast point is in view and only the ally has stepped out of it.
        expect(placeEffect(effect, at({ x: 41, y: 30 }), "red", sees(caster, place)), name).toBeNull();
        // With the ally in view it is drawn.
        expect(placeEffect(effect, at(place), "red", sees(caster, place)), name).not.toBeNull();
      }
    }
  });

  it("shows a camp's blow wherever the team looks: a camp is nobody's enemy", () => {
    const camp = activeEffects([ev(1, 1, "camp_attack", { camp_id: "c", target_id: "them", x: 5, y: 5 })], 1.05)[0]!;
    const both = new Map<string, FxUnit>([["c", { ...source, lift: 1 }], ["them", unit(place, "blue")]]);
    expect(placeEffect(camp, both, "red", sees(source, place), () => false)).toMatchObject({ all: true, from: source });
  });

  // Every 0.1 s of the default match, as both teams see it.
  it("starts no effect at or from a unit the team did not see at that moment", () => {
    const { renderFrames, events } = match();
    // The frames the stage draws from, copied once: the run hands them out one at a time.
    const frames = Array.from(renderFrames);
    const bad = new Set<string>();
    let checked = 0;
    for (let i = 0; i < frames.length; i++) {
      const time = frames[i]!.t + 0.05;
      const effects = activeEffects(events, time);
      if (!effects.length) continue;
      const sample = sampleWorld(frames, time);
      for (const team of ["blue", "red"] as const) {
        const sources = teamSight(sample.frame, team).sources;
        const look = (x: number, y: number) => pointVisible(sources, x, y);
        const units = unitsOf(fogged(frames, time, sample, team));
        for (const effect of effects) {
          const born = frames[frameIndexAt(frames, time - effect.age + 1e-6)]!;
          /** An enemy champion or minion that was on the map, out of the team's sight, when the effect began. */
          const unseenThen = (id?: string): boolean =>
            !!id && [...born.champions, ...born.minions].some((u) => u.id === id && u.team !== team) && !seenEnemies(born, team).has(id);
          const placed = placeEffect(effect, units, team, look, (id) => !unseenThen(id));
          if (!placed) continue;
          checked++;
          const name = `${team} seq=${effect.seq} ${effect.kind} ${effect.part}`;
          // From it: nothing may lead back to the caster.
          if (effect.from.id !== effect.to.id && unseenThen(effect.from.id) && placed.all) bad.add(`${name} from ${effect.from.id}`);
          // At it: nothing on a unit that is still out of sight. The team's own cast stays on the ground it chose.
          const target = effect.to.id ? units.get(effect.to.id) : undefined;
          const chosen = effect.team === team && effect.part !== "hit";
          if (!chosen && target && unseenThen(effect.to.id) && !look(target.x, target.y)) bad.add(`${name} at ${effect.to.id}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect([...bad].slice(0, 8), `${bad.size} effects born at or from an unseen unit`).toEqual([]);
  }, 120_000);

  it("never draws near a hidden enemy, over the whole default match", () => {
    const { renderFrames, events } = match();
    // The frames the stage draws from, copied once: the run hands them out one at a time.
    const frames = Array.from(renderFrames);
    const bySeq = new Map(events.map((e) => [e.seq, e]));
    /** Where each own cast was first drawn. */
    const castAt = new Map<string, { x: number; y: number }>();
    const moved: string[] = [];
    const bad: string[] = [];
    let drawn = 0;
    for (let i = 0; i < frames.length; i++) {
      const time = frames[i]!.t + 0.05;
      const effects = activeEffects(events, time);
      if (!effects.length) continue;
      const sample = sampleWorld(frames, time);
      for (const team of ["blue", "red"] as const) {
        const sources = teamSight(sample.frame, team).sources;
        const look = (x: number, y: number) => pointVisible(sources, x, y);
        const units = unitsOf(fogged(frames, time, sample, team));
        // A unit fading out is still drawn, so what fades with it may stay; one that is gone may not be marked.
        const hidden = [...sample.champions, ...sample.minions].filter((s) => {
          const fade = units.get(s.unit.id)?.fade;
          return s.unit.team !== team && (fade === undefined ? !look(s.x, s.y) : fade === 0);
        });
        const unseen = new Set(hidden.map((s) => s.unit.id));
        for (const effect of effects) {
          const born = frames[frameIndexAt(frames, time - effect.age + 1e-6)]!;
          const placed = placeEffect(effect, units, team, look, (id) => seenEnemies(born, team).has(id));
          if (!placed) continue;
          drawn++;
          // The one exemption: the team's own cast, on the ground it chose, which never moves.
          let chosen: { x: number; y: number } | undefined;
          if (effect.kind === "skill" && effect.part !== "hit" && effect.team === team) {
            const e = bySeq.get(effect.seq)!;
            const shape = KITS[e.champ as string]![effect.skill!].shape;
            chosen = shape === "circle_self" || shape === "self" ? { x: e.caster_x as number, y: e.caster_y as number } : { x: e.x as number, y: e.y as number };
            const key = `${team} ${effect.seq} ${effect.part}`;
            const first = castAt.get(key) ?? placed.at;
            castAt.set(key, first);
            for (const was of [chosen, first]) if (placed.at.x !== was.x || placed.at.y !== was.y) moved.push(`${key} t=${time.toFixed(2)}`);
          }
          const caster = placed.from === placed.at ? effect.to : effect.from;
          for (const [end, point] of [[caster, placed.from], [effect.to, placed.at]] as const) {
            // What belongs to a unit the team sees may stand next to one it does not.
            if (end.id && units.has(end.id) && !unseen.has(end.id)) continue;
            // A skill on its own caster names no unit at that end, but lies on the caster's place.
            const owner = effect.from.id ? units.get(effect.from.id) : undefined;
            if (!end.id && owner && !unseen.has(effect.from.id!) && Math.hypot(point.x - owner.x, point.y - owner.y) < 0.01) continue;
            // A caster walks on after its wind-up: the spot it cast on itself from stays where the team saw it,
            // at the start of the cast or at the release that gave birth to the effect.
            const source = bySeq.get(effect.seq)!;
            if (
              !end.id && effect.kind === "skill" && point.x === source.caster_x && point.y === source.caster_y &&
              (seenEnemies(frames[frameIndexAt(frames, source.t + 1e-6)]!, team).has(effect.from.id!) ||
                // Seen only at the release: then the team must also see the ground the ring lies on now.
                (look(point.x, point.y) && seenEnemies(born, team).has(effect.from.id!)))
            ) continue;
            if (chosen && point.x === chosen.x && point.y === chosen.y) continue;
            // An unseen caster's ring on its own cast spot, which the team sees: the ground, not the caster.
            if (!end.id && !placed.all && effect.kind === "skill" && look(point.x, point.y) && point.x === source.caster_x && point.y === source.caster_y) continue;
            // A blow on the viewing team's own ward, which the team sees and which stood there a moment ago.
            if (
              !placed.all && look(point.x, point.y) &&
              frames.slice(Math.max(0, i - 3), i + 1).some((f) => f.wards?.some((w) => w.id === end.id && w.team === team && Math.hypot(w.x - point.x, w.y - point.y) < 0.1))
            ) continue;
            const near = hidden.find((s) => Math.hypot(s.x - point.x, s.y - point.y) < 1);
            if (near) bad.push(`${team} t=${time.toFixed(2)} ${effect.kind} seq=${effect.seq} near ${near.unit.id}`);
          }
        }
      }
    }
    expect(drawn).toBeGreaterThan(1000);
    expect(castAt.size).toBeGreaterThan(100);
    expect(moved.slice(0, 8), `${moved.length} own casts off their aim point`).toEqual([]);
    expect(bad.slice(0, 8), `${bad.length} drawn near a hidden enemy`).toEqual([]);
  }, 120_000);
});

describe("shots in flight", () => {
  const shot = (more: Record<string, unknown> = {}) => ({ id: "10:red:adc:attack", team: "red", champ: "huntress", kind: "attack", skill: null, x: 20, y: 20, dx: 1, dy: 0, ...more });
  const flying = (...projectiles: ReturnType<typeof shot>[]) =>
    ({ champions: [], minions: [], dying: [], projectiles: projectiles.map((unit) => ({ unit, x: unit.x, y: unit.y })), frame: { minions: [], structures: [], camps: [] } }) as unknown as Shown;
  /** World units a sprite reaches behind its place, along a shot heading +x. */
  const behind = (s: Sprite) => (s.anchor.x * Math.abs(s.width)) / CAMERA_PX;
  const line = () => shot({ kind: "skill", champ: "huntress", skill: "Q" });
  const art = { texture: Texture.WHITE, width: 1.2, height: 0.3 };

  it("draws every kind of shot, and nothing without one", () => {
    const { draw } = drawing();
    expect(draw([], 1.2, flying())).toEqual([]);
    for (const more of [{}, { kind: "tower", champ: null }, { kind: "minion", champ: null }, { kind: "skill", skill: "Q" }, { kind: "skill", champ: "tarq", skill: "Q" }]) {
      expect(draw([], 1.2, flying(shot(more))).length, JSON.stringify(more)).toBeGreaterThan(0);
    }
  });

  it("brings a shot down to the chest of the minion it hits", () => {
    const { draw } = drawing();
    const minions = [{ unit: { id: "m", team: "blue", kind: "melee" }, x: 20, y: 20 }];
    const height = (target?: string) => {
      const s = flying(shot());
      return draw([], 1.2, { ...s, minions, projectiles: [{ ...s.projectiles![0]!, ...(target && { target }) }] } as unknown as Shown)[0]!.y / CAMERA_PY;
    };
    // Heights are art; up the screen they cover 4/3 as much ground.
    expect(height("m")).toBeCloseTo(20 - (0.4 * 4) / 3, 9);
    // A champion's chest without one, also for a minion the viewer is not shown.
    expect(height()).toBeCloseTo(20 - (0.624 * 4) / 3, 9);
    expect(height("hidden")).toBeCloseTo(height(), 9);
  });

  it("shows an enemy's shot only where the team sees it, with no wake back into the dark", () => {
    const { draw } = drawing();
    expect(draw([], 1.2, flying(shot()), "blue", () => false)).toEqual([]);
    expect(draw([], 1.2, flying(shot({ team: "blue" })), "blue", () => false)).toEqual([]);
    // Sight ends 0.5 behind the shot.
    const edge = draw([], 2, flying(shot()), "blue", (x) => x >= 19.5);
    expect(edge.length).toBeGreaterThan(0);
    for (const s of edge) expect(behind(s)).toBeLessThanOrEqual(0.5 + 1e-6);
    expect(Math.max(...draw([], 2, flying(shot()), "blue").map(behind))).toBeGreaterThan(1);
  });

  it("shows the team's own line skill all the way", () => {
    expect(drawing().draw([], 1.2, flying(line()), "red", () => false).length).toBeGreaterThan(0);
    expect(drawing().draw([], 1.2, flying(line()), "blue", () => false)).toEqual([]);
  });

  it("flies the champion's object, mirrored when it points left and no longer than the shot", () => {
    const object = (dx: number, width = 1.2) => {
      const texture = new Texture({ source: Texture.WHITE.source });
      return drawing(() => ({ ...art, texture, width })).draw([], 1.2, flying(shot({ dx }))).find((s) => s.texture === texture)!;
    };
    expect(object(1).scale.y).toBeGreaterThan(0);
    expect(object(-1).scale.y).toBeLessThan(0);
    expect(object(1, 0.5).width / ART_PX).toBeCloseTo(0.5);
    expect(object(1, 6).width / ART_PX).toBeLessThan(1);
  });

  it("points a diagonal shot along its path on screen, not along its world angle", () => {
    const [streak] = drawing().draw([], 1.2, flying(shot({ dx: Math.SQRT1_2, dy: Math.SQRT1_2 })));
    expect(streak!.rotation).toBeCloseTo(Math.atan2(9, 16), 9);
  });

  it("lightens the wake behind a red arrow", () => {
    const tint = (team: string) => drawing(() => art).draw([], 1.2, flying(shot({ team })))[0]!.tint;
    const channels = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
    expect(channels(tint("red"))).toBeGreaterThan(channels(0xf5477a));
    expect(tint("blue")).toBe(0x4da3ff);
  });

  it("leaves a pellet out of a hit", () => {
    const hit = ev(1, 1, "ability_hit", { ...at, source_champ: "helvar", skill: "Q" });
    const uses = (width: number) => {
      const texture = new Texture({ source: Texture.WHITE.source });
      return drawing(() => ({ texture, width, height: 0.2 })).draw([hit], 1.05, nothing).some((s) => s.texture === texture);
    };
    expect(uses(0.71)).toBe(false);
    expect(uses(0.72)).toBe(true);
  });

  it("cuts a sheet cell at its own scale, and has none for an unknown object", () => {
    const textures = Object.assign(Object.create(Textures.prototype), { shots: new Map(), image: () => Texture.WHITE }) as Textures;
    const cell = SHOT_MANIFEST.find((e) => e.id === "tarq/bolt")!;
    expect(textures.shot("tarq", "bolt")).toMatchObject({ width: cell.w / cell.pxPerUnit, height: cell.h / cell.pxPerUnit });
    expect(textures.shot("tarq", "nothing")).toBeNull();
  });

  // Every 0.1 s of the default match, as both teams see it.
  it("draws nothing at an unseen place over the whole default match", () => {
    const { renderFrames } = match();
    const frames = Array.from(renderFrames);
    let drawn = 0;
    const bad: string[] = [];
    const { draw } = drawing();
    for (let i = 0; i < frames.length; i += 3) {
      const time = frames[i]!.t + 0.05;
      const sample = sampleWorld(frames, time);
      for (const team of ["blue", "red"] as const) {
        const look = (x: number, y: number) => pointVisible(teamSight(sample.frame, team).sources, x, y);
        for (const s of sample.projectiles) {
          const own = s.unit.team === team && s.unit.kind === "skill";
          const only = { ...nothing, projectiles: [s] } as unknown as Shown;
          const sprites = draw([], time, only, team, look);
          if (sprites.length) drawn++;
          if (sprites.length && !own && !look(s.x, s.y)) bad.push(`${team} t=${time.toFixed(2)} ${s.unit.id}`);
        }
      }
    }
    expect(drawn).toBeGreaterThan(500);
    expect(bad.slice(0, 8), `${bad.length} shots drawn in the dark`).toEqual([]);
  }, 120_000);
});
