/**
 * The traced walls rasterised for movement and sight, shared by navigation,
 * unit vision, dashes and the renderer's fog so they can never disagree.
 *
 * Cells are half-open: a coordinate on a border belongs to the higher cell, so
 * 0 is on the map and 64 is outside it. Outside is never walkable or see-through.
 */
import type { VisionSource } from "../vision.js";
import { MAP_SOURCE, type Pt } from "./source.js";

export const GRID_SIZE = 128;
export const CELL = 0.5;

const BODY_RADIUS = 0.3;
/** How far results stay inside an open cell, so float error cannot push them into a wall. */
const INSET = 1e-6;

/** True if the edge a→b passes through the inside of the cell whose low corner is (x, y). */
function entersCell(a: Pt, b: Pt, x: number, y: number): boolean {
  let lo = 0;
  let hi = 1;
  for (const [from, d, min] of [[a.x, b.x - a.x, x], [a.y, b.y - a.y, y]] as const) {
    if (d === 0) {
      if (from <= min || from >= min + CELL) return false;
      continue;
    }
    const t0 = (min - from) / d;
    const t1 = (min + CELL - from) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  return lo < hi;
}

function edgeDistance(x: number, y: number, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a.x - dx * u, y - a.y - dy * u);
}

function inside(x: number, y: number, poly: readonly Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > y !== b.y > y && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)) hit = !hit;
  }
  return hit;
}

let grids: { walk: Uint8Array; sight: Uint8Array } | null = null;

function build(): { walk: Uint8Array; sight: Uint8Array } {
  const sight = new Uint8Array(GRID_SIZE * GRID_SIZE).fill(1);
  const walk = new Uint8Array(GRID_SIZE * GRID_SIZE).fill(1);
  const clamp = (v: number): number => Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(v / CELL)));
  for (const { points } of MAP_SOURCE.walls) {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const edges = points.map((a, k) => [a, points[(k + 1) % points.length]!] as const);
    for (let gy = clamp(Math.min(...ys) - BODY_RADIUS); gy <= clamp(Math.max(...ys) + BODY_RADIUS); gy++) {
      for (let gx = clamp(Math.min(...xs) - BODY_RADIUS); gx <= clamp(Math.max(...xs) + BODY_RADIUS); gx++) {
        const i = gy * GRID_SIZE + gx;
        const x = gx * CELL;
        const y = gy * CELL;
        const cx = x + CELL / 2;
        const cy = y + CELL / 2;
        // Any overlap blocks, so a wall thinner than a cell cannot fall between cell centres.
        if (inside(cx, cy, points) || edges.some(([a, b]) => entersCell(a, b, x, y))) sight[i] = walk[i] = 0;
        else if (edges.some(([a, b]) => edgeDistance(cx, cy, a, b) <= BODY_RADIUS)) walk[i] = 0;
      }
    }
  }
  return { walk, sight };
}

/** Row-major, 1 = walkable for a champion body. Read only: the array is cached, so copy before editing. */
export function walkGrid(): Uint8Array {
  return (grids ??= build()).walk;
}

/** Row-major, 1 = open to sight. Read only: the array is cached, so copy before editing. */
export function sightGrid(): Uint8Array {
  return (grids ??= build()).sight;
}

function open(grid: Uint8Array, gx: number, gy: number): boolean {
  return gx >= 0 && gy >= 0 && gx < GRID_SIZE && gy < GRID_SIZE && grid[gy * GRID_SIZE + gx] === 1;
}

/** The fraction of a→b at which it first enters a closed cell, or Infinity if it never does. */
function firstBlocked(grid: Uint8Array, ax: number, ay: number, bx: number, by: number): number {
  const x = ax / CELL;
  const y = ay / CELL;
  const dx = bx / CELL - x;
  const dy = by / CELL - y;
  let gx = Math.floor(x);
  let gy = Math.floor(y);
  if (!open(grid, gx, gy)) return 0;
  const ex = Math.floor(bx / CELL);
  const ey = Math.floor(by / CELL);
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const stepX = Math.abs(1 / dx);
  const stepY = Math.abs(1 / dy);
  // Fraction of the segment at the next vertical and horizontal cell border.
  let tx = (dx > 0 ? gx + 1 - x : x - gx) * stepX;
  let ty = (dy > 0 ? gy + 1 - y : y - gy) * stepY;
  while (gx !== ex || gy !== ey) {
    let t: number;
    if (gy === ey || (gx !== ex && tx < ty)) {
      t = tx;
      gx += sx;
      tx += stepX;
    } else if (gx === ex || ty < tx) {
      t = ty;
      gy += sy;
      ty += stepY;
    } else {
      // Exactly through a corner: both side cells must be open, or diagonal walls would leak.
      t = tx;
      if (!open(grid, gx + sx, gy) || !open(grid, gx, gy + sy)) return t;
      gx += sx;
      gy += sy;
      tx += stepX;
      ty += stepY;
    }
    if (!open(grid, gx, gy)) return t;
  }
  return Infinity;
}

export function isWalkable(x: number, y: number): boolean {
  return open(walkGrid(), Math.floor(x / CELL), Math.floor(y / CELL));
}

/** The point nearest (x, y) in an open cell of `grid`, the walls unless told otherwise. */
export function nearestWalkable(x: number, y: number, grid = walkGrid()): Pt {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`nearestWalkable: non-finite point (${x}, ${y})`);
  if (open(grid, Math.floor(x / CELL), Math.floor(y / CELL))) return { x, y };
  const clamp = (v: number): number => Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(v / CELL)));
  const gx = clamp(x);
  const gy = clamp(y);
  let best: Pt = { x, y };
  let bestD = Infinity;
  // Square rings outwards; nothing in ring r is closer than (r - 1) cells.
  for (let r = 0; r < GRID_SIZE && bestD > (r - 1) * CELL; r++) {
    for (let oy = -r; oy <= r; oy++) {
      // Only the ring's border: every column on its top and bottom rows, else its two ends.
      for (let ox = -r; ox <= r; ox += Math.abs(oy) === r ? 1 : 2 * r) {
        if (!open(grid, gx + ox, gy + oy)) continue;
        const px = Math.max((gx + ox) * CELL + INSET, Math.min((gx + ox + 1) * CELL - INSET, x));
        const py = Math.max((gy + oy) * CELL + INSET, Math.min((gy + oy + 1) * CELL - INSET, y));
        const d = Math.hypot(px - x, py - y);
        if (d < bestD) {
          bestD = d;
          best = { x: px, y: py };
        }
      }
    }
  }
  return best;
}

/** The furthest walkable point reachable in a straight line from `from` towards `to`. */
export function slideMove(from: Pt, to: Pt): Pt {
  if (!isWalkable(from.x, from.y)) return nearestWalkable(from.x, from.y);
  // Staying put beats writing NaN into the match state.
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y)) return { x: from.x, y: from.y };
  const t = firstBlocked(walkGrid(), from.x, from.y, to.x, to.y);
  if (t === Infinity) return { x: to.x, y: to.y };
  const u = t - INSET / Math.hypot(to.x - from.x, to.y - from.y);
  if (u <= 0) return { x: from.x, y: from.y };
  // On a grazing crossing the back-off hardly moves across the border, so the point can round into the wall.
  return nearestWalkable(from.x + (to.x - from.x) * u, from.y + (to.y - from.y) * u);
}

export function hasLineOfSight(ax: number, ay: number, bx: number, by: number): boolean {
  // Always walked from the same end, so rounding cannot make the two directions disagree.
  const swap = ax > bx || (ax === bx && ay > by);
  const t = swap ? firstBlocked(sightGrid(), bx, by, ax, ay) : firstBlocked(sightGrid(), ax, ay, bx, by);
  return t === Infinity;
}

/** Where sight along a→b ends: the last open point before the first closed cell, or b if all are open. */
export function sightStop(ax: number, ay: number, bx: number, by: number): Pt {
  const t = firstBlocked(sightGrid(), ax, ay, bx, by);
  if (t === Infinity) return { x: bx, y: by };
  const u = t - INSET / Math.hypot(bx - ax, by - ay);
  if (u <= 0) return { x: ax, y: ay };
  // As in slideMove: a grazing crossing can round into the closed cell.
  return nearestWalkable(ax + (bx - ax) * u, ay + (by - ay) * u, sightGrid());
}

/** Id of the brush containing the point. */
export function brushAt(x: number, y: number): string | null {
  return MAP_SOURCE.brush.find((b) => inside(x, y, b.points))?.id ?? null;
}

/**
 * Row-major size×size over the whole map, 1 = some source has the cell centre
 * in radius and in sight. Brush is ignored: it hides units, not ground.
 */
export function visibilityMask(sources: readonly VisionSource[], size: number): Uint8Array {
  const mask = new Uint8Array(size * size);
  const step = MAP_SOURCE.width / size;
  const first = (v: number): number => Math.max(0, Math.floor(v / step));
  const last = (v: number): number => Math.min(size - 1, Math.floor(v / step));
  for (const s of sources) {
    for (let gy = first(s.y - s.radius); gy <= last(s.y + s.radius); gy++) {
      const y = (gy + 0.5) * step;
      for (let gx = first(s.x - s.radius); gx <= last(s.x + s.radius); gx++) {
        const i = gy * size + gx;
        const x = (gx + 0.5) * step;
        if (mask[i] || (x - s.x) ** 2 + (y - s.y) ** 2 > s.radius ** 2) continue;
        if (hasLineOfSight(s.x, s.y, x, y)) mask[i] = 1;
      }
    }
  }
  return mask;
}
