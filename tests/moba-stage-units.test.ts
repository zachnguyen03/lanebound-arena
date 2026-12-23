/** The stage's own drawing of champions and ruins, on bare containers with blank art. */
import { Container, Mesh, MeshPlane, Sprite, Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import type { MobaEvent } from "../sim/moba/index.js";
import type { Shown } from "../apps/moba-exhibition/src/stage/fog.js";
import type { Layers } from "../apps/moba-exhibition/src/stage/stage.js";
import { Structures } from "../apps/moba-exhibition/src/stage/structures.js";
import type { Textures } from "../apps/moba-exhibition/src/stage/textures.js";
import { Units } from "../apps/moba-exhibition/src/stage/units.js";

const layers = () => ({ shadows: new Container(), rings: new Container(), units: new Container() }) as unknown as Layers;
const art = { shadow: Texture.WHITE, ring: Texture.WHITE, ringFront: Texture.WHITE, wideRing: Texture.WHITE, disc: Texture.WHITE };

const champion = (id: string, more: Record<string, unknown> = {}) => ({
  unit: { id, team: "red", champ: "helvar", alive: true, recall: false },
  x: 20,
  y: 20,
  facing: 1,
  moving: false,
  walked: 0,
  speed: 0,
  ...more,
});

function drawing(...champions: ReturnType<typeof champion>[]) {
  const on = layers();
  const units = new Units(on, { ...art, pose: () => Texture.WHITE } as unknown as Textures);
  const shown = { champions, minions: [], dying: [], frame: { structures: [], camps: [] } } as unknown as Shown;
  const children = () => on.units.children.filter((c) => c.visible);
  return {
    draw(time: number, breathe = false) {
      units.update(shown, [], time, breathe);
      return {
        bodies: children().filter((c): c is MeshPlane => c instanceof MeshPlane),
        flashes: children().filter((c): c is Mesh => c instanceof Mesh && !(c instanceof MeshPlane)),
        ghosts: children().filter((c): c is Sprite => c instanceof Sprite && c.alpha < 1 && c.label === "ghost"),
      };
    },
  };
}

describe("idle breathing", () => {
  const sizes = (breathe: boolean) => {
    const stage = drawing(champion("a"), champion("b"));
    return Array.from({ length: 80 }, (_, i) => stage.draw(i * 0.05, breathe).bodies.map((b) => ({ h: b.scale.y, w: b.scale.x, foot: [b.x, b.y, b.pivot.y] })));
  };

  it("raises a standing champion by at most 1.5% with its feet fixed, each in its own time", () => {
    const still = sizes(false)[0]![0]!;
    const moving = sizes(true);
    const heights = moving.map((s) => s[0]!.h / still.h);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(1 - 1e-9);
    expect(Math.max(...heights)).toBeLessThanOrEqual(1.015 + 1e-9);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.01);
    for (const s of moving) expect([s[0]!.w, s[0]!.foot]).toEqual([still.w, still.foot]);
    expect(moving.some((s) => Math.abs(s[0]!.h - s[1]!.h) > still.h * 0.005)).toBe(true);
  });

  it("holds still when paused or with reduced motion", () => {
    expect(new Set(sizes(false).flatMap((s) => s.map((b) => b.h))).size).toBe(1);
  });
});

describe("hit flash and dash trail on the stage", () => {
  it("brightens the struck champion where it stands, as far as it is shown", () => {
    const [body] = drawing(champion("a")).draw(1).bodies;
    const { flashes } = drawing(champion("a", { flash: { at: 1, alpha: 1 }, fade: 0.5 })).draw(1);
    expect(flashes).toHaveLength(1);
    expect(flashes[0]!.blendMode).toBe("add");
    expect(flashes[0]!.alpha).toBeCloseTo(0.5);
    expect([flashes[0]!.x, flashes[0]!.y]).toEqual([body!.x, body!.y]);
    expect(drawing(champion("a")).draw(1).flashes).toEqual([]);
    expect(drawing(champion("a", { flash: { at: 1, alpha: 1 }, fade: 0 })).draw(1).flashes).toEqual([]);
  });

  it("draws the ghosts at their places, fading with the champion", () => {
    const trail = [{ x: 19, y: 20, alpha: 0.4 }, { x: 18, y: 20, alpha: 0.2 }];
    const { ghosts } = drawing(champion("a", { trail, fade: 0.5 })).draw(1);
    expect(ghosts.map((g) => g.alpha)).toEqual([0.2, 0.1]);
    expect(ghosts[0]!.x).toBeGreaterThan(ghosts[1]!.x);
    expect(drawing(champion("a")).draw(1).ghosts).toEqual([]);
  });
});

describe("poses", () => {
  const poses: Texture[] = [0, 1, 2, 3].map(() => new Texture({ source: Texture.WHITE.source }));
  /** Which painting stands on the stage at `time`. */
  const poseAt = (events: MobaEvent[], time: number, more: Record<string, unknown> = {}, saw?: (id: string, t: number) => boolean) => {
    const on = layers();
    const units = new Units(on, { ...art, pose: (_: string, n: number) => poses[n] } as unknown as Textures);
    const shown = { champions: [champion("a", more)], minions: [], dying: [], frame: { structures: [], camps: [] } } as unknown as Shown;
    units.update(shown, events, time, false, saw);
    return poses.indexOf(on.units.children.find((c): c is MeshPlane => c instanceof MeshPlane)!.texture);
  };
  const ev = (t: number, type: string, more: Record<string, unknown> = {}): MobaEvent => ({ t, tick: t * 10, seq: t * 10, type, unit_id: "a", ...more });
  const cast = ev(1, "ability_cast", { release_t: 2, caster_x: 20, x: 25 });

  it("holds the cast pose through the wind-up and strikes at the release", () => {
    expect([0.9, 1, 1.9, 2, 2.2, 2.3].map((t) => poseAt([cast], t))).toEqual([0, 3, 3, 2, 2, 0]);
  });

  it("drops the pose of an interrupted cast, and no other", () => {
    const stopped = [cast, ev(1.5, "cast_interrupted")];
    expect([1.4, 1.6, 2.1].map((t) => poseAt(stopped, t))).toEqual([3, 0, 0]);
    // Stopped after the release: the skill has gone off.
    expect(poseAt([cast, ev(2.1, "cast_interrupted")], 2.2)).toBe(2);
  });

  it("raises the arm before an attack and strikes on it", () => {
    const swing = [ev(1, "basic_attack", { target_x: 25 })];
    expect([0.8, 0.9, 1.1, 1.3].map((t) => poseAt(swing, t))).toEqual([0, 1, 2, 0]);
  });

  it("gives an enemy that acted out of sight no pose", () => {
    for (const events of [[cast], [ev(1, "basic_attack", { target_x: 25 })]]) {
      expect(poseAt(events, 1.1, { fade: 0.5 }, () => false)).toBe(0);
      expect(poseAt(events, 1.1, { fade: 0.5 }, () => true)).not.toBe(0);
      // Own champions need no sighting.
      expect(poseAt(events, 1.1, {}, () => false)).not.toBe(0);
    }
  });

  it("flashes weaker and in another colour when a shield took the blow", () => {
    const flash = (shield: boolean) => drawing(champion("a", { flash: { at: 1, alpha: 1, shield } })).draw(1).flashes[0]!;
    expect(flash(true).alpha).toBeLessThan(flash(false).alpha);
    expect(flash(true).tint).not.toBe(flash(false).tint);
  });
});

describe("ruins", () => {
  const alpha = (kind: string, behind: boolean): number => {
    const on = layers();
    const structures = new Structures(on, { ...art, image: () => Texture.WHITE } as unknown as Textures);
    const s = { id: "s", kind, team: "blue", x: 20, y: 20, hp: 0, maxHp: 100, alive: false, exposed: false };
    const shown = { frame: { structures: [s], camps: [], wards: [] } } as unknown as Shown;
    const champions = behind ? [{ unit: { champ: "helvar", alive: true }, x: 20, y: 19 }] : [];
    structures.update(shown, [{ share: 1, champions }] as never, [], 1, "full", (tint) => tint);
    return (on.units.children[0] as Sprite).alpha;
  };

  it("turn see-through over a champion behind them, like the standing structure", () => {
    for (const kind of ["tower", "inhibitor", "nexus"]) {
      expect(alpha(kind, false), kind).toBe(1);
      expect(alpha(kind, true), kind).toBeLessThan(0.6);
    }
  });
});

describe("the art scale", () => {
  it("draws a champion with its own proportions, 0.75 of the ground's width scale, on its foreshortened spot", () => {
    const [body] = drawing(champion("a")).draw(1).bodies;
    // 112 of the cell's 128 px are a standing body, 1.6 units tall; this stand-in texture is 1 px.
    expect(body!.scale.y).toBeCloseTo((1.6 * 15 * 0.75) / ((112 * Texture.WHITE.height) / 128), 9);
    expect(body!.scale.x).toBeCloseTo(body!.scale.y, 9);
    expect([body!.x, body!.y]).toEqual([20 * 15, 20 * 15 * (9 / 16)]);
  });
});

describe("minion health bars", () => {
  it("keep one size on screen at any zoom, under the champions' 53 x 6", () => {
    const widthAt = (scale: number) => {
      const on = { ...layers(), foreFx: new Container() } as Layers;
      const units = new Units(on, { ...art, minion: () => Texture.WHITE } as unknown as Textures);
      const unit = { id: "m", team: "red", kind: "siege", hp: 100, maxHp: 100 };
      const minions = [{ unit, x: 20, y: 20, clip: "walk", dir: 0, frame: 0, fade: 1 }];
      const shown = { champions: [], minions, dying: [], frame: { structures: [], camps: [] } } as unknown as Shown;
      units.update(shown, [], 1, false, undefined, { scale, mode: "camera" });
      const fill = on.foreFx.children.at(-1) as Sprite;
      return [fill.width * scale, fill.height * scale];
    };
    for (const scale of [1, 2, 4]) expect(widthAt(scale).map((n) => Math.round(n))).toEqual([32, 4]);
  });
});
