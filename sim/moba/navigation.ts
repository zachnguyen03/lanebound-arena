/**
 * MOBA navigation: A* over the walk grid of the traced map (map/grid.ts), the
 * same cells that movement, sight and the renderer's debug overlay use.
 */
import { MAP_DEF, MOBA_MAP, structurePositions } from "./map.js";
import { CELL, GRID_SIZE, isWalkable, nearestWalkable, slideMove, walkGrid } from "./map/grid.js";
import { MAP_SOURCE } from "./map/source.js";

export interface Vec2Like {
  x: number;
  y: number;
}

export interface MapObstacle {
  id: string;
  kind: "rock" | "wall" | "jungle";
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface StructureFootprint {
  structure: string;
  team: "blue" | "red";
  x: number;
  y: number;
  radius: number;
}

export interface MapDefinition {
  width: number;
  height: number;
  /** World units per navigation cell. 0.5 gives a 128×128 grid on the 64×64 map. */
  cellSize: number;
  lanes: typeof MAP_DEF.lanes;
  riverCenterline: Vec2Like[];
  walls: typeof MAP_SOURCE.walls;
  brush: typeof MAP_SOURCE.brush;
  /** Always empty: the walls above replaced the ellipses. Stage terrain.ts still loops over it. */
  obstacles: MapObstacle[];
  structureFootprints: StructureFootprint[];
  /** Neutral camp and river objective sites (presentation/nav metadata only). */
  camps: typeof MAP_DEF.camps;
}

export const MOBA_MAP_DEF: MapDefinition = {
  width: MOBA_MAP.width,
  height: MOBA_MAP.height,
  cellSize: CELL,
  lanes: MAP_DEF.lanes,
  riverCenterline: [
    { x: 10.67, y: 10.67 },
    { x: 53.33, y: 53.33 },
  ],
  walls: MAP_SOURCE.walls,
  brush: MAP_SOURCE.brush,
  obstacles: [],
  structureFootprints: structurePositions().map((s) => ({
    structure: s.id,
    team: s.team,
    x: s.x,
    y: s.y,
    radius: s.structureKind === "nexus" ? 1.7 : s.structureKind === "inhibitor" ? 1.15 : 0.85,
  })),
  camps: MAP_DEF.camps,
};

export interface NavGrid {
  cols: number;
  rows: number;
  cell: number;
  /** 1 = walkable, 0 = blocked. Row-major: index = gy * cols + gx. */
  walkable: Uint8Array;
}

export function getNavGrid(): NavGrid {
  return { cols: GRID_SIZE, rows: GRID_SIZE, cell: CELL, walkable: walkGrid() };
}

export const isNavWalkable = isWalkable;

/** A circle a route should go round when it can, such as the range of an enemy tower. */
export interface NavDanger {
  x: number;
  y: number;
  r: number;
}

/** How much longer a way round a danger may be than the way through it. */
const DANGER_COST = 6;

function entersDanger(ax: number, ay: number, bx: number, by: number, d: NavDanger): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const u = Math.max(0, Math.min(1, ((d.x - ax) * dx + (d.y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * u - d.x, ay + dy * u - d.y) < d.r;
}

/** True if a unit can walk the straight segment without leaving walkable cells or entering a danger. */
export function clearNavLine(ax: number, ay: number, bx: number, by: number, avoid: readonly NavDanger[] = []): boolean {
  if (!isWalkable(ax, ay) || !isWalkable(bx, by)) return false;
  if (avoid.some((d) => entersDanger(ax, ay, bx, by, d))) return false;
  const end = slideMove({ x: ax, y: ay }, { x: bx, y: by });
  return end.x === bx && end.y === by;
}

const dangerScratch = new Uint8Array(GRID_SIZE * GRID_SIZE);

/** 1 for every cell whose centre lies inside a danger. */
function dangerCells(avoid: readonly NavDanger[]): Uint8Array {
  dangerScratch.fill(0);
  const clamp = (v: number): number => Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(v / CELL)));
  for (const d of avoid) {
    for (let gy = clamp(d.y - d.r); gy <= clamp(d.y + d.r); gy++) {
      for (let gx = clamp(d.x - d.r); gx <= clamp(d.x + d.r); gx++) {
        if (((gx + 0.5) * CELL - d.x) ** 2 + ((gy + 0.5) * CELL - d.y) ** 2 < d.r * d.r) dangerScratch[gy * GRID_SIZE + gx] = 1;
      }
    }
  }
  return dangerScratch;
}

function cellIndex(p: Vec2Like): number {
  return Math.floor(p.y / CELL) * GRID_SIZE + Math.floor(p.x / CELL);
}

// Search scratch space, cleared by each search: allocating it per call dominated the tick.
const gScore = new Float32Array(GRID_SIZE * GRID_SIZE);
const cameFrom = new Int32Array(GRID_SIZE * GRID_SIZE);
const closed = new Uint8Array(GRID_SIZE * GRID_SIZE);

class MinHeap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];
  get size(): number {
    return this.items.length;
  }
  push(item: number, key: number): void {
    this.items.push(item);
    this.keys.push(key);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p]! <= this.keys[i]!) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0]!;
    const lastItem = this.items.pop()!;
    const lastKey = this.keys.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.keys[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.keys.length && this.keys[l]! < this.keys[m]!) m = l;
        if (r < this.keys.length && this.keys[r]! < this.keys[m]!) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    const ti = this.items[a]!;
    this.items[a] = this.items[b]!;
    this.items[b] = ti;
    const tk = this.keys[a]!;
    this.keys[a] = this.keys[b]!;
    this.keys[b] = tk;
  }
}

const NEIGHBORS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * A* over the walk grid with octile heuristic, no diagonal corner cutting and
 * line-of-sight path smoothing. Returns waypoints from (but excluding) the
 * start toward `to`, or the walkable point nearest it. Deterministic
 * tie-breaking by cell index.
 */
export function findNavPath(from: Vec2Like, to: Vec2Like, avoid: readonly NavDanger[] = []): Vec2Like[] {
  if (clearNavLine(from.x, from.y, to.x, to.y, avoid)) return [{ x: to.x, y: to.y }];
  const goal = nearestWalkable(to.x, to.y);
  const startIdx = cellIndex(nearestWalkable(from.x, from.y));
  const goalIdx = cellIndex(goal);
  if (startIdx === goalIdx) return [goal];
  const grid = getNavGrid();
  const n = grid.cols * grid.rows;
  gScore.fill(Infinity);
  cameFrom.fill(-1);
  closed.fill(0);
  // Marked once per search, so the cost does not grow with the number of dangers per step.
  const dangerous = avoid.length > 0 ? dangerCells(avoid) : null;
  const open = new MinHeap();
  const goalGx = goalIdx % grid.cols;
  const goalGy = Math.floor(goalIdx / grid.cols);
  const heuristic = (idx: number): number => {
    const gx = idx % grid.cols;
    const gy = Math.floor(idx / grid.cols);
    const dx = Math.abs(gx - goalGx);
    const dy = Math.abs(gy - goalGy);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  gScore[startIdx] = 0;
  open.push(startIdx, heuristic(startIdx));
  let found = false;
  while (open.size > 0) {
    const current = open.pop();
    if (current === undefined) break;
    if (closed[current] === 1) continue;
    closed[current] = 1;
    if (current === goalIdx) {
      found = true;
      break;
    }
    const cx = current % grid.cols;
    const cy = Math.floor(current / grid.cols);
    for (const [ox, oy, cost] of NEIGHBORS) {
      const nx = cx + ox;
      const ny = cy + oy;
      if (nx < 0 || ny < 0 || nx >= grid.cols || ny >= grid.rows) continue;
      const nIdx = ny * grid.cols + nx;
      if (grid.walkable[nIdx] !== 1 || closed[nIdx] === 1) continue;
      if (ox !== 0 && oy !== 0) {
        // Prevent cutting through blocked diagonal corners.
        const n1 = cy * grid.cols + nx;
        const n2 = ny * grid.cols + cx;
        if (grid.walkable[n1] !== 1 || grid.walkable[n2] !== 1) continue;
      }
      const tentative = gScore[current]! + (dangerous?.[nIdx] ? cost * DANGER_COST : cost);
      // Tiny deterministic tie-break bias toward lower cell index.
      const tie = nIdx * 1e-9;
      if (tentative + tie < gScore[nIdx]!) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentative;
        open.push(nIdx, tentative + heuristic(nIdx));
      }
    }
  }
  // All walkable cells connect, so this is a broken map: no path, rather than a line through a wall.
  if (!found) return [];
  const raw: Vec2Like[] = [];
  let cur = goalIdx;
  let guard = 0;
  while (cur >= 0 && cur !== startIdx && guard < n) {
    raw.push({ x: (cur % grid.cols + 0.5) * grid.cell, y: (Math.floor(cur / grid.cols) + 0.5) * grid.cell });
    cur = cameFrom[cur]!;
    guard += 1;
  }
  raw.reverse();
  raw[raw.length - 1] = goal;
  // Greedy line-of-sight smoothing: skip ahead while the next cell is still in a clear line.
  const out: Vec2Like[] = [];
  let anchor = { x: from.x, y: from.y };
  let i = 0;
  while (i < raw.length) {
    let pick = i;
    while (pick + 1 < raw.length && clearNavLine(anchor.x, anchor.y, raw[pick + 1]!.x, raw[pick + 1]!.y, avoid)) pick += 1;
    out.push(raw[pick]!);
    anchor = raw[pick]!;
    i = pick + 1;
  }
  return out;
}

export function navDebugCells(): {
  grid: NavGrid;
  obstacles: MapObstacle[];
  structureFootprints: StructureFootprint[];
  laneCorridors: typeof MAP_DEF.lanes;
  riverCenterline: Vec2Like[];
  camps: typeof MAP_DEF.camps;
} {
  return {
    grid: getNavGrid(),
    obstacles: MOBA_MAP_DEF.obstacles,
    structureFootprints: MOBA_MAP_DEF.structureFootprints,
    laneCorridors: MOBA_MAP_DEF.lanes,
    riverCenterline: MOBA_MAP_DEF.riverCenterline,
    camps: MOBA_MAP_DEF.camps,
  };
}
