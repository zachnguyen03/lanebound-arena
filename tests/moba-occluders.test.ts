import { describe, expect, it } from "vitest";
import { brushRingDepth, fadedAlpha, occluderAlpha, recentFrames, TREE, TREE_PROPS } from "../apps/moba-exhibition/src/stage/occluders.js";
import { MAP_SOURCE, type Pt } from "../sim/moba/map/source.js";
import type { MobaChampionFrame, MobaFrame, MobaMinionFrame } from "../sim/moba/index.js";

const oak = { x: 10, y: 10, halfW: 1.5, top: 2.6 };
const champ = (x: number, y: number, alive = true) => ({ unit: { champ: "huntress", alive } as MobaChampionFrame, x, y });
const minion = (x: number, y: number) => ({ unit: { kind: "melee" } as MobaMinionFrame, x, y });

describe("occluderAlpha", () => {
  it("is 1 with no unit behind", () => {
    expect(occluderAlpha(oak, [])).toBe(1);
    expect(occluderAlpha(oak, [champ(20, 9), champ(10, 4)])).toBe(1);
  });

  it("fades to 45% over a living champion behind", () => {
    expect(occluderAlpha(oak, [champ(10, 9)])).toBeCloseTo(0.45, 9);
    expect(occluderAlpha(oak, [champ(20, 9), champ(10, 9)])).toBeCloseTo(0.45, 9);
  });

  it("fades by degrees as the champion walks in", () => {
    const steps = [12, 11.7, 11.4, 11.1, 10.8].map((x) => occluderAlpha(oak, [champ(x, 9)]));
    expect(steps[0]).toBe(1);
    for (let i = 1; i < steps.length; i++) expect(steps[i - 1]! - steps[i]!).toBeGreaterThanOrEqual(0);
    expect(steps.some((a) => a > 0.45 && a < 1)).toBe(true);
  });

  it("ignores units in front, dead champions and minions", () => {
    expect(occluderAlpha(oak, [champ(10, 10.5)])).toBe(1);
    expect(occluderAlpha(oak, [champ(10, 9, false)])).toBe(1);
    expect(occluderAlpha(oak, [minion(10, 9)])).toBe(1);
  });
});

function inside(p: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)) hit = !hit;
  }
  return hit;
}

/** The point at share `s` of a polyline's length. */
function along(points: Pt[], s: number): Pt {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  let left = s * lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lengths.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (left <= lengths[i]!) return { x: a.x + ((b.x - a.x) * left) / lengths[i]!, y: a.y + ((b.y - a.y) * left) / lengths[i]! };
    left -= lengths[i]!;
  }
  return points[points.length - 1]!;
}

describe("tree props", () => {
  it("are 20 to 30, as many on the blue half as on the red", () => {
    expect(TREE_PROPS.length).toBeGreaterThanOrEqual(20);
    expect(TREE_PROPS.length).toBeLessThanOrEqual(30);
    expect(TREE_PROPS.filter((t) => t.y > t.x).length * 2).toBe(TREE_PROPS.length);
  });

  it("stand inside a wall, near its north edge", () => {
    for (const tree of TREE_PROPS) {
      const wall = MAP_SOURCE.walls.find((w) => inside(tree, w.points));
      expect(wall, `${tree.x},${tree.y}`).toBeDefined();
      // Within 1.2 units north of the foot the wall ends.
      expect(inside({ x: tree.x, y: tree.y - 1.2 }, wall!.points), `${tree.x},${tree.y}`).toBe(false);
    }
  });

  it("cover no tower, camp, objective, nexus, lane point, pit floor or base", () => {
    const sites = [
      ...[...MAP_SOURCE.towers, ...MAP_SOURCE.inhibitors].map((s) => ({ ...along(MAP_SOURCE.lanes[s.lane], s.s), r: 1 })),
      ...MAP_SOURCE.camps.map((c) => ({ x: c.x, y: c.y, r: 1 })),
      // Base floors: the paved yards round each nexus and fountain, inside their walls.
      ...Object.values(MAP_SOURCE.nexus).map((n) => ({ ...n, r: 7 })),
      ...Object.values(MAP_SOURCE.fountains).map((f) => ({ ...f, r: 5 })),
      // Pit floors: out to the inner face of the painted pit walls.
      ...MAP_SOURCE.camps.filter((c) => c.id.startsWith("objective:")).map((c) => ({ x: c.x, y: c.y, r: 3 })),
      ...Object.values(MAP_SOURCE.lanes).flatMap((lane) => Array.from({ length: 601 }, (_, i) => ({ ...along(lane, i / 600), r: 0 }))),
    ];
    for (const tree of TREE_PROPS) {
      for (const p of sites) {
        const dx = Math.max(0, Math.abs(p.x - tree.x) - TREE.halfW);
        const dy = Math.max(0, tree.y - TREE.top - p.y, p.y - (tree.y - 0.5));
        const clear = p.r === 0 ? dx > 0 || dy > 0 : Math.hypot(dx, dy) >= p.r;
        expect(clear, `tree ${tree.x},${tree.y} over ${p.x.toFixed(1)},${p.y.toFixed(1)}`).toBe(true);
      }
    }
  });
});

describe("occluder fade over time", () => {
  /** A champion behind the oak who is dead from t = 1 on, recorded every 0.1 s. */
  const frames = Array.from({ length: 21 }, (_, i) => ({
    t: i / 10,
    champions: [{ champ: "huntress", alive: i < 10, x: 10, y: 9 }],
  })) as unknown as MobaFrame[];
  const at = (t: number) => fadedAlpha(oak, recentFrames(frames, t));

  it("eases back over 0.3 s when the champion behind dies, instead of snapping", () => {
    expect(at(0.95)).toBeCloseTo(0.45, 9);
    const steps = Array.from({ length: 20 }, (_, i) => at(1 + i * 0.015));
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]! - steps[i - 1]!).toBeGreaterThanOrEqual(0);
      expect(steps[i]! - steps[i - 1]!).toBeLessThan(0.05);
    }
    expect(at(1.15)).toBeCloseTo(0.725, 9);
    expect(at(1.3)).toBeCloseTo(1, 9);
  });

  it("counts the first frame for the time before the replay", () => {
    expect(at(0)).toBeCloseTo(0.45, 9);
  });
});

describe("brush ring depth", () => {
  const at = (x: number, y: number, halfW = 0.7) => ({ x, y, halfW });

  it("lies over its owner's grass", () => {
    // Grass 1.15 tall still reaches the ring's lower edge, 0.33 south of the owner, from 1.48 south.
    expect(brushRingDepth(10, 10, [])).toBeGreaterThan(10 + 1.48);
  });

  it("lies under a champion, tree or structure standing further south", () => {
    for (const halfW of [0.7, TREE.halfW, 1.6]) {
      for (const south of [0.7, 1, 1.4]) expect(brushRingDepth(10, 10, [at(10.5, 10 + south, halfW)])).toBeLessThan(10 + south);
    }
    // The nearest one decides.
    expect(brushRingDepth(10, 10, [at(10, 11.2), at(10, 10.8)])).toBeLessThan(10.8);
  });

  it("is not lowered by whoever stands closer than 0.6", () => {
    // Two units nearly level swap places all the time: from 0.01 to 0.59 south nothing may change.
    for (const south of [0.01, 0.3, 0.59]) expect(brushRingDepth(10, 10, [at(10, 10 + south)])).toBe(brushRingDepth(10, 10, []));
  });

  it("ignores what stands north or clear to one side", () => {
    expect(brushRingDepth(10, 10, [at(10, 9.5), at(12, 10.5)])).toBe(brushRingDepth(10, 10, []));
  });
});
