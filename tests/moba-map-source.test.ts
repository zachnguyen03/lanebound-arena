import { describe, expect, it, vi } from "vitest";
import { MAP_SOURCE, mirrorPoint, type Pt } from "../sim/moba/map/source.js";
import type { Lane } from "../sim/moba/types.js";

const LANES: readonly Lane[] = ["top", "mid", "bot"];
const { walls, brush, camps, lanes } = MAP_SOURCE;

const edges = (poly: Pt[]): Array<[Pt, Pt]> => poly.map((p, i) => [p, poly[(i + 1) % poly.length]!]);

const side = (a: Pt, b: Pt, c: Pt): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const crosses = (a: Pt, b: Pt, c: Pt, d: Pt): boolean =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

function toSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * u, p.y - a.y - dy * u);
}

function inside(p: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (const [a, b] of edges(poly)) {
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) hit = !hit;
  }
  return hit;
}

/** Distance from a point to a filled polygon; 0 inside. */
const toPolygon = (p: Pt, poly: Pt[]): number =>
  inside(p, poly) ? 0 : Math.min(...edges(poly).map(([a, b]) => toSegment(p, a, b)));

/** Exact distance between a segment and a filled polygon. */
function segmentToPolygon(a: Pt, b: Pt, poly: Pt[]): number {
  if (edges(poly).some(([c, d]) => crosses(a, b, c, d))) return 0;
  return Math.min(toPolygon(a, poly), toPolygon(b, poly), ...poly.map((v) => toSegment(v, a, b)));
}

const overlaps = (p: Pt[], q: Pt[]): boolean =>
  edges(p).some(([a, b]) => edges(q).some(([c, d]) => crosses(a, b, c, d))) ||
  p.some((v) => inside(v, q)) ||
  q.some((v) => inside(v, p));

function pointAt(lane: Lane, s: number): Pt {
  const segs = lanes[lane].slice(1).map((b, i) => [lanes[lane][i]!, b] as const);
  const len = ([a, b]: readonly [Pt, Pt]): number => Math.hypot(b.x - a.x, b.y - a.y);
  let left = s * segs.reduce((sum, seg) => sum + len(seg), 0);
  for (const seg of segs) {
    const d = len(seg);
    if (left <= d + 1e-9) {
      const [a, b] = seg;
      return { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d };
    }
    left -= d;
  }
  return lanes[lane].at(-1)!;
}

function expectClose(a: Pt, b: Pt): void {
  expect(Math.abs(a.x - b.x)).toBeLessThan(1e-9);
  expect(Math.abs(a.y - b.y)).toBeLessThan(1e-9);
}

describe("traced map source", () => {
  it("has at least 40 simple wall polygons inside the map", () => {
    expect(walls.length).toBeGreaterThanOrEqual(40);
    expect(new Set(walls.map((w) => w.id)).size).toBe(walls.length);
    const bad: string[] = [];
    for (const { id, points } of walls) {
      const e = edges(points);
      // Neighbouring edges share an endpoint, which a proper-crossing test ignores.
      if (points.length < 3 || e.some(([a, b], i) => e.slice(i + 1).some(([c, d]) => crosses(a, b, c, d)))) {
        bad.push(`${id}: not simple`);
      }
      if (points.some((p) => p.x < 0 || p.y < 0 || p.x > 64 || p.y > 64)) bad.push(`${id}: outside`);
    }
    expect(bad).toEqual([]);
  });

  it("keeps every lane at least 1.3 units from every wall", () => {
    const bad: string[] = [];
    for (const lane of LANES) {
      for (let i = 1; i < lanes[lane].length; i++) {
        for (const wall of walls) {
          const d = segmentToPolygon(lanes[lane][i - 1]!, lanes[lane][i]!, wall.points);
          if (d < 1.3) bad.push(`${lane} segment ${i} to ${wall.id}: ${d.toFixed(2)}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("gives every camp and objective 0.9 units of clearance", () => {
    expect(camps).toHaveLength(8);
    const bad = camps.flatMap((c) =>
      walls
        .filter((w) => toPolygon(c, w.points) < 0.9)
        .map((w) => `${c.id} to ${w.id}: ${toPolygon(c, w.points).toFixed(2)}`),
    );
    expect(bad).toEqual([]);
  });

  it("keeps brush off the walls", () => {
    expect(brush).toHaveLength(12);
    const bad = brush.flatMap((b) =>
      walls.filter((w) => overlaps(b.points, w.points)).map((w) => `${b.id} on ${w.id}`),
    );
    expect(bad).toEqual([]);
  });

  it("mirrors blue gameplay points onto red", () => {
    for (const lane of LANES) {
      const pts = lanes[lane];
      pts.forEach((p, i) => expectClose(mirrorPoint(p), pts[pts.length - 1 - i]!));
      expectClose(pts[0]!, MAP_SOURCE.nexus.blue);
      expectClose(pts.at(-1)!, MAP_SOURCE.nexus.red);
    }
    expectClose(mirrorPoint(MAP_SOURCE.fountains.blue), MAP_SOURCE.fountains.red);

    const blue = MAP_SOURCE.towers.filter((t) => t.team === "blue");
    expect(blue).toHaveLength(6);
    for (const t of blue) {
      const red = MAP_SOURCE.towers.find((r) => r.team === "red" && r.lane === t.lane && r.tier === t.tier)!;
      expectClose(mirrorPoint(pointAt(t.lane, t.s)), pointAt(red.lane, red.s));
    }
    expect(MAP_SOURCE.inhibitors).toHaveLength(6);

    const camp = (id: string): Pt => camps.find((c) => c.id === `camp:${id}`)!;
    for (const [b, r] of [
      ["azure_sentinel", "ember_warden"],
      ["tide_wolves", "cinder_wolves"],
      ["reef_raptors", "ash_raptors"],
    ] as const) {
      expectClose(mirrorPoint(camp(b)), camp(r));
    }
    // Shared objectives are only fair on the diagonal, where a point is its own mirror.
    for (const id of ["objective:tide_serpent", "objective:abyssal_leviathan"]) {
      const c = camps.find((o) => o.id === id)!;
      expectClose(mirrorPoint(c), c);
    }
  });

  it("refuses a rotated object, which the sim would draw unrotated", async () => {
    const tiled = structuredClone((await import("../sim/moba/map/sanctum.json")).default);
    tiled.layers.find((l) => l.name === "walls")!.objects![0]!.rotation = 15;
    vi.resetModules();
    vi.doMock("../sim/moba/map/sanctum.json", () => ({ default: tiled }));
    await expect(import("../sim/moba/map/source.js")).rejects.toThrow('walls object "border_nw" is rotated');
    vi.doUnmock("../sim/moba/map/sanctum.json");
  });
});
