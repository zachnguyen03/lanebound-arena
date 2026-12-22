import { describe, expect, it } from "vitest";
import {
  brushAt,
  CELL,
  GRID_SIZE,
  hasLineOfSight,
  isWalkable,
  nearestWalkable,
  sightGrid,
  slideMove,
  visibilityMask,
  walkGrid,
} from "../sim/moba/map/grid.js";
import { MAP_SOURCE, type Pt } from "../sim/moba/map/source.js";
import { hash01 } from "../sim/moba/rules.js";
import type { VisionSource } from "../sim/moba/vision.js";

const { walls, brush, camps, lanes, fountains, nexus, towers, inhibitors } = MAP_SOURCE;

const edges = (poly: Pt[]): Array<[Pt, Pt]> => poly.map((p, i) => [p, poly[(i + 1) % poly.length]!]);
const side = (a: Pt, b: Pt, c: Pt): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const crosses = (a: Pt, b: Pt, c: Pt, d: Pt): boolean =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

function inside(p: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (const [a, b] of edges(poly)) {
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) hit = !hit;
  }
  return hit;
}

function toSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * u, p.y - a.y - dy * u);
}

function area(poly: Pt[]): number {
  return Math.abs(edges(poly).reduce((sum, [a, b]) => sum + a.x * b.y - b.x * a.y, 0)) / 2;
}

/** The centroid, or for a curved wall the interior grid point closest to it. */
function interiorPoint(poly: Pt[]): Pt {
  const c = {
    x: poly.reduce((s, p) => s + p.x, 0) / poly.length,
    y: poly.reduce((s, p) => s + p.y, 0) / poly.length,
  };
  if (inside(c, poly)) return c;
  let best: Pt | null = null;
  for (let x = 0.05; x < 64; x += 0.1) {
    for (let y = 0.05; y < 64; y += 0.1) {
      if (inside({ x, y }, poly) && (!best || Math.hypot(x - c.x, y - c.y) < Math.hypot(best.x - c.x, best.y - c.y))) {
        best = { x, y };
      }
    }
  }
  return best!;
}

const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const sees = (a: Pt, b: Pt): boolean => hasLineOfSight(a.x, a.y, b.x, b.y);
const free = (p: Pt): boolean => isWalkable(p.x, p.y);
const rand = (i: number, k: number): number => hash01(1234, i, k);

/** Every 0.05 units along the segment is walkable. */
function walkableAlong(a: Pt, b: Pt): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05));
  for (let i = 0; i <= steps; i++) if (!free(lerp(a, b, i / steps))) return false;
  return true;
}

function pointAt(lane: Pt[], s: number): Pt {
  const len = (i: number): number => Math.hypot(lane[i + 1]!.x - lane[i]!.x, lane[i + 1]!.y - lane[i]!.y);
  let left = 0;
  for (let i = 0; i + 1 < lane.length; i++) left += len(i) * s;
  for (let i = 0; i + 1 < lane.length; i++) {
    if (left <= len(i) + 1e-9) return lerp(lane[i]!, lane[i + 1]!, left / len(i));
    left -= len(i);
  }
  return lane.at(-1)!;
}

describe("moba map grid", () => {
  it("blocks every sizeable wall and 25-55% of the map", () => {
    const open = walls.filter((w) => area(w.points) > 1 && free(interiorPoint(w.points))).map((w) => w.id);
    expect(open).toEqual([]);
    const blocked = walkGrid().filter((v) => v === 0).length / GRID_SIZE ** 2;
    expect(blocked).toBeGreaterThan(0.25);
    expect(blocked).toBeLessThan(0.55);
  });

  it("builds once, and walkable cells are always open to sight", () => {
    expect(GRID_SIZE).toBe(128);
    expect(CELL).toBe(0.5);
    expect(walkGrid()).toBe(walkGrid());
    expect(sightGrid()).toBe(sightGrid());
    expect(walkGrid().every((v, i) => v <= sightGrid()[i]!)).toBe(true);
  });

  it("keeps every walkable cell centre more than the body radius from every wall", () => {
    const wallEdges = walls.flatMap((w) => edges(w.points));
    const close: number[] = [];
    walkGrid().forEach((v, i) => {
      if (!v) return;
      const c = { x: ((i % GRID_SIZE) + 0.5) * CELL, y: (Math.floor(i / GRID_SIZE) + 0.5) * CELL };
      if (wallEdges.some(([a, b]) => toSegment(c, a, b) <= 0.3)) close.push(i);
    });
    expect(close).toEqual([]);
  });

  it("uses half-open cells: a border belongs to the higher cell, 64 is outside", () => {
    const bad: string[] = [];
    for (let k = 0; k < GRID_SIZE; k++) {
      for (const other of [10.25, 30.75, 52.25]) {
        const at = k * CELL;
        if (isWalkable(at, other) !== isWalkable(at + 1e-9, other)) bad.push(`x=${at} y=${other}`);
        if (isWalkable(other, at) !== isWalkable(other, at + 1e-9)) bad.push(`x=${other} y=${at}`);
      }
    }
    expect(bad).toEqual([]);
    for (const [x, y] of [[0, 0], [64, 32], [32, 64], [-0.001, 32], [32, 64.5], [NaN, 3]] as const) {
      expect(isWalkable(x, y)).toBe(false);
      expect(hasLineOfSight(x, y, x, y)).toBe(false);
    }
    expect(hasLineOfSight(4.5, 59.5, -1, 59.5)).toBe(false);
  });

  it("connects the blue fountain to both bases, every camp and both objectives", () => {
    const grid = walkGrid();
    const cell = (p: Pt): number => Math.floor(p.y / CELL) * GRID_SIZE + Math.floor(p.x / CELL);
    const seen = new Set([cell(fountains.blue)]);
    // 4-connected, the same reach as A* without corner cutting.
    for (const i of seen) {
      const x = i % GRID_SIZE;
      for (const n of [x > 0 ? i - 1 : -1, x < GRID_SIZE - 1 ? i + 1 : -1, i - GRID_SIZE, i + GRID_SIZE]) {
        if (grid[n] === 1) seen.add(n);
      }
    }
    const targets = [fountains.red, nexus.blue, nexus.red, ...camps];
    expect(camps).toHaveLength(8);
    expect(targets.filter((p) => !seen.has(cell(p)))).toEqual([]);
  });

  it("keeps lanes, towers and inhibitors walkable", () => {
    for (const lane of Object.values(lanes)) {
      for (let i = 1; i < lane.length; i++) {
        expect(walkableAlong(lane[i - 1]!, lane[i]!)).toBe(true);
        expect(slideMove(lane[i - 1]!, lane[i]!)).toEqual(lane[i]);
      }
    }
    for (const s of [...towers, ...inhibitors]) expect(free(pointAt(lanes[s.lane], s.s))).toBe(true);
  });

  it("blocks the thin bridge parapets head on and at 45 degrees", () => {
    // Centrelines of parapet_n and parapet_s, both under a unit thick.
    for (const [a, b] of [
      [{ x: 28.55, y: 32.5 }, { x: 32.15, y: 29.3 }],
      [{ x: 32.35, y: 35.75 }, { x: 35.75, y: 32.9 }],
    ] as const) {
      const normal = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
      for (let u = 0; u <= 1; u += 0.02) {
        const m = lerp(a, b, u);
        for (const turn of [-Math.PI / 4, 0, Math.PI / 4]) {
          const d = { x: Math.cos(normal + turn) * 1.5, y: Math.sin(normal + turn) * 1.5 };
          const p = { x: m.x - d.x, y: m.y - d.y };
          const q = { x: m.x + d.x, y: m.y + d.y };
          expect(sees(p, q)).toBe(false);
          for (const [from, to] of [[p, q], [q, p]] as const) {
            if (!free(from)) continue;
            const end = slideMove(from, to);
            // Stopped on its own side of the wall's centreline.
            expect(side(a, b, end) * side(a, b, from)).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it("never lets sight or a slide through any wall polygon", () => {
    let hits = 0;
    const bad: number[] = [];
    for (let i = 0; i < 4000; i++) {
      const a = { x: rand(i, 1) * 64, y: rand(i, 2) * 64 };
      const b = { x: a.x + (rand(i, 3) - 0.5) * 8, y: a.y + (rand(i, 4) - 0.5) * 8 };
      if (!walls.some((w) => edges(w.points).some(([c, d]) => crosses(a, b, c, d)))) continue;
      hits++;
      if (sees(a, b)) bad.push(i);
      if (free(a) && Math.hypot(slideMove(a, b).x - b.x, slideMove(a, b).y - b.y) < 1e-9) bad.push(i);
    }
    expect(hits).toBeGreaterThan(500);
    expect(bad).toEqual([]);
  });

  it("does not cut a wall's corner when passing exactly through a cell corner", () => {
    const grid = sightGrid();
    let tried = 0;
    for (let y = 1; y < GRID_SIZE; y++) {
      for (let x = 1; x < GRID_SIZE; x++) {
        const at = (cx: number, cy: number): number => grid[cy * GRID_SIZE + cx]!;
        // Both ends of the diagonal open, at least one of the two cells beside the corner closed.
        if (!(at(x - 1, y - 1) && at(x, y) && !(at(x, y - 1) && at(x - 1, y)))) continue;
        tried++;
        const c = { x: x * CELL, y: y * CELL };
        expect(hasLineOfSight(c.x - 0.25, c.y - 0.25, c.x + 0.25, c.y + 0.25)).toBe(false);
      }
    }
    expect(tried).toBeGreaterThan(100);
  });

  it("blocks sight through a wall but not through the serpent pit's opening", () => {
    const pit = { x: 21, y: 19.75 };
    expect(sees(pit, { x: 18.75, y: 22 })).toBe(true); // out of the opening, into the river
    expect(sees(pit, { x: 27, y: 19.5 })).toBe(false); // through the east wall
    expect(sees(pit, { x: 20.75, y: 14 })).toBe(false); // through the north wall
    expect(free(pit) && free({ x: 27, y: 19.5 }) && free({ x: 20.75, y: 14 })).toBe(true);
  });

  it("answers the same in both directions", () => {
    const bad: number[] = [];
    let seen = 0;
    for (let i = 0; i < 3000; i++) {
      // Quarter-unit points land on cell borders and corners, where a walk could differ by direction.
      const q = (k: number): number => Math.round(rand(i, k) * 256) / 4;
      const a = { x: q(5), y: q(6) };
      const b = { x: a.x + Math.round(rand(i, 7) * 40 - 20) / 4, y: a.y + Math.round(rand(i, 8) * 40 - 20) / 4 };
      if (sees(a, b)) seen++;
      if (sees(a, b) !== sees(b, a)) bad.push(i);
    }
    expect(seen).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  });

  it("returns the nearest walkable point", () => {
    for (let i = 0; i < 300; i++) {
      const p = { x: rand(i, 9) * 70 - 3, y: rand(i, 10) * 70 - 3 };
      const n = nearestWalkable(p.x, p.y);
      expect(free(n)).toBe(true);
      if (free(p)) {
        expect(n).toEqual(p);
        continue;
      }
      // Brute force over every walkable cell square.
      let best = Infinity;
      walkGrid().forEach((v, c) => {
        if (!v) return;
        const x = (c % GRID_SIZE) * CELL;
        const y = Math.floor(c / GRID_SIZE) * CELL;
        best = Math.min(best, Math.hypot(p.x - Math.max(x, Math.min(x + CELL, p.x)), p.y - Math.max(y, Math.min(y + CELL, p.y))));
      });
      expect(Math.hypot(n.x - p.x, n.y - p.y)).toBeLessThan(best + 1e-5);
    }
  });

  it("slides to the furthest walkable point of 2,000 random moves", () => {
    let stopped = 0;
    let arrived = 0;
    for (let i = 0; i < 2000; i++) {
      const raw = { x: rand(i, 11) * 64, y: rand(i, 12) * 64 };
      // Three in four moves start on walkable ground.
      const from = i % 4 === 0 ? raw : nearestWalkable(raw.x, raw.y);
      const to = { x: from.x + (rand(i, 13) - 0.5) * 12, y: from.y + (rand(i, 14) - 0.5) * 12 };
      const end = slideMove(from, to);
      expect(free(end)).toBe(true);
      if (!free(from)) {
        expect(end).toEqual(nearestWalkable(from.x, from.y));
        continue;
      }
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const went = Math.hypot(end.x - from.x, end.y - from.y);
      expect(went).toBeLessThanOrEqual(length + 1e-9);
      expect(toSegment(end, from, to)).toBeLessThan(1e-9);
      expect(walkableAlong(from, end)).toBe(true);
      if (end.x === to.x && end.y === to.y) {
        arrived++;
      } else {
        stopped++;
        // Just past the stop is a wall (or, at a cell corner, one of the two side cells is).
        const past = lerp(from, to, (went + 1e-5) / length);
        const blockedAhead = [-1e-5, 1e-5].some((e) => !isWalkable(past.x + e, past.y) || !isWalkable(past.x, past.y + e));
        expect(blockedAhead).toBe(true);
      }
    }
    expect(arrived).toBeGreaterThan(300);
    expect(stopped).toBeGreaterThan(300);
  });

  it("stays walkable when a move barely grazes a blocked cell", () => {
    const bad: string[] = [];
    let tried = 0;
    for (let gy = 1; gy < GRID_SIZE - 1; gy++) {
      for (let gx = 1; gx < GRID_SIZE - 1; gx++) {
        if (!walkGrid()[gy * GRID_SIZE + gx]) continue;
        const c = { x: (gx + 0.5) * CELL, y: (gy + 0.5) * CELL };
        for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          if (walkGrid()[(gy + sy) * GRID_SIZE + gx + sx]) continue;
          tried++;
          // Runs almost along the shared border, from just short of it to just past it.
          const at = (e: number, along: number): Pt => ({
            x: c.x + sx * (CELL / 2 + e) + sy * along,
            y: c.y + sy * (CELL / 2 + e) + sx * along,
          });
          const from = at(-1e-10, -0.2);
          const end = slideMove(from, at(1e-10, 0.2));
          if (!free(end) || Math.hypot(end.x - from.x, end.y - from.y) > 0.4) bad.push(`${gx},${gy} ${sx},${sy}`);
        }
      }
    }
    expect(tried).toBeGreaterThan(500);
    expect(bad).toEqual([]);
  });

  it("never turns a non-finite number into a position", () => {
    const from = { x: fountains.blue.x, y: fountains.blue.y };
    for (const v of [NaN, Infinity, -Infinity]) {
      expect(slideMove(from, { x: v, y: from.y })).toEqual(from);
      expect(slideMove(from, { x: from.x, y: v })).toEqual(from);
      expect(() => nearestWalkable(v, 10)).toThrow("nearestWalkable: non-finite point");
      expect(() => nearestWalkable(10, v)).toThrow("nearestWalkable: non-finite point");
      // A broken start has no right answer either.
      expect(() => slideMove({ x: v, y: from.y }, from)).toThrow("nearestWalkable: non-finite point");
    }
  });

  it("names the brush under a point", () => {
    for (const b of brush) {
      const p = interiorPoint(b.points);
      expect(brushAt(p.x, p.y)).toBe(b.id);
    }
    expect(brushAt(fountains.blue.x, fountains.blue.y)).toBeNull();
  });

  it("marks exactly the cells a source can see within its radius", () => {
    const sources: VisionSource[] = [
      [20.75, 19.75, 9],
      [30.2, 31.1, 9],
      [44, 44, 7],
      [12, 52, 5],
      [31, 5.5, 8.5],
      [50, 30, 10.5],
    ].map(([x, y, radius], i) => ({ id: `s${i}`, kind: "champion", team: "blue", x: x!, y: y!, radius: radius! }));
    for (const size of [64, 96]) {
      const mask = visibilityMask(sources, size);
      expect(mask).toHaveLength(size * size);
      const step = 64 / size;
      let lit = 0;
      for (let i = 0; i < 200; i++) {
        // Half the samples sit near a source so both answers get exercised.
        const s = sources[i % sources.length]!;
        const near = i % 2 === 0;
        const gx = Math.floor(near ? (s.x + (rand(i, 15) - 0.5) * 20) / step : rand(i, 15) * size);
        const gy = Math.floor(near ? (s.y + (rand(i, 16) - 0.5) * 20) / step : rand(i, 16) * size);
        if (gx < 0 || gy < 0 || gx >= size || gy >= size) continue;
        const x = (gx + 0.5) * step;
        const y = (gy + 0.5) * step;
        const want = sources.some((v) => Math.hypot(x - v.x, y - v.y) <= v.radius && hasLineOfSight(v.x, v.y, x, y));
        expect(mask[gy * size + gx]).toBe(want ? 1 : 0);
        if (want) lit++;
      }
      expect(lit).toBeGreaterThan(10);
    }
  });
});
