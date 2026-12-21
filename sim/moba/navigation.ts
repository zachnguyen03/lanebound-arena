/**
 * Shared MOBA map data + navigation.
 *
 * The same MapDefinition drives simulation movement (walkable grid, lane
 * corridors, river/jungle zones, structure footprints) and the renderer's
 * debug/terrain overlays. Terrain art is calibrated to these world coords.
 */
import { lanePoint, MAP_DEF, MOBA_MAP, NEXUS_POS, structurePositions, WORLD_SCALE } from "./map.js";

const S = (n: number): number => n * WORLD_SCALE;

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

export interface MapZone {
  id: string;
  kind: "river" | "jungle" | "brush" | "base";
  cx: number;
  cy: number;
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
  laneCorridorRadius: number;
  baseRadius: number;
  riverCenterline: Vec2Like[];
  riverHalfWidth: number;
  obstacles: MapObstacle[];
  zones: MapZone[];
  structureFootprints: StructureFootprint[];
  /** Neutral camp and river objective sites (presentation/nav metadata only). */
  camps: typeof MAP_DEF.camps;
}

const RIVER_CENTERLINE: Vec2Like[] = [
  { x: S(8), y: S(8) },
  { x: S(16), y: S(16) },
  { x: S(24), y: S(24) },
  { x: S(32), y: S(32) },
  { x: S(40), y: S(40) },
];

/** Obstacles are carved by lane corridors, so lanes always stay connected. */
const OBSTACLES: MapObstacle[] = [
  { id: "rock-nw-1", kind: "rock", x: S(16.2), y: S(11.2), rx: S(2.1), ry: S(1.7) },
  { id: "rock-nw-2", kind: "rock", x: S(9.6), y: S(22.2), rx: S(1.9), ry: S(1.5) },
  { id: "rock-w-1", kind: "jungle", x: S(15.0), y: S(22.0), rx: S(1.8), ry: S(1.6) },
  { id: "rock-w-2", kind: "rock", x: S(10.3), y: S(31.0), rx: S(1.6), ry: S(1.5) },
  { id: "rock-n-1", kind: "rock", x: S(26.0), y: S(12.4), rx: S(1.9), ry: S(1.6) },
  { id: "rock-e-1", kind: "rock", x: S(38.0), y: S(25.0), rx: S(1.7), ry: S(1.9) },
  { id: "rock-se-1", kind: "jungle", x: S(31.4), y: S(35.6), rx: S(1.8), ry: S(1.5) },
  { id: "rock-se-2", kind: "rock", x: S(28.0), y: S(37.0), rx: S(1.8), ry: S(1.5) },
  { id: "rock-e-2", kind: "rock", x: S(38.8), y: S(31.0), rx: S(1.6), ry: S(1.7) },
  { id: "rock-sw-1", kind: "rock", x: S(23.5), y: S(40.2), rx: S(1.8), ry: S(1.4) },
];

const ZONES: MapZone[] = [
  { id: "river-center", kind: "river", cx: S(24), cy: S(24), rx: S(16), ry: S(3.2) },
  { id: "jungle-nw", kind: "jungle", cx: S(15), cy: S(13), rx: S(7), ry: S(7) },
  { id: "jungle-se", kind: "jungle", cx: S(33), cy: S(35), rx: S(7), ry: S(7) },
  { id: "jungle-ne", kind: "jungle", cx: S(34), cy: S(15), rx: S(5.5), ry: S(6) },
  { id: "jungle-sw", kind: "jungle", cx: S(14), cy: S(33), rx: S(5.5), ry: S(6) },
  { id: "base-blue", kind: "base", cx: NEXUS_POS.blue.x, cy: NEXUS_POS.blue.y, rx: S(5.5), ry: S(5.5) },
  { id: "base-red", kind: "base", cx: NEXUS_POS.red.x, cy: NEXUS_POS.red.y, rx: S(5.5), ry: S(5.5) },
];

export const MOBA_MAP_DEF: MapDefinition = {
  width: MOBA_MAP.width,
  height: MOBA_MAP.height,
  cellSize: 0.5,
  lanes: MAP_DEF.lanes,
  laneCorridorRadius: S(2.55),
  baseRadius: S(5.2),
  riverCenterline: RIVER_CENTERLINE,
  riverHalfWidth: S(1.9),
  obstacles: OBSTACLES,
  zones: ZONES,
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
  obstacles: MapObstacle[];
}

function pointSegDistSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 <= 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const qx = ax + dx * t;
  const qy = ay + dy * t;
  return (px - qx) * (px - qx) + (py - qy) * (py - qy);
}

function nearLaneCorridor(x: number, y: number, radius: number): boolean {
  const r2 = radius * radius;
  for (const lane of ["top", "mid", "bot"] as const) {
    const pts = MOBA_MAP_DEF.lanes[lane];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (pointSegDistSq(x, y, a.x, a.y, b.x, b.y) <= r2) return true;
    }
  }
  return false;
}

function insideObstacle(x: number, y: number, o: MapObstacle): boolean {
  const dx = (x - o.x) / o.rx;
  const dy = (y - o.y) / o.ry;
  return dx * dx + dy * dy <= 1;
}

let cachedGrid: NavGrid | null = null;

export function getNavGrid(): NavGrid {
  if (cachedGrid) return cachedGrid;
  const cell = MOBA_MAP_DEF.cellSize;
  const cols = Math.round(MOBA_MAP_DEF.width / cell);
  const rows = Math.round(MOBA_MAP_DEF.height / cell);
  const walkable = new Uint8Array(cols * rows);
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const x = (gx + 0.5) * cell;
      const y = (gy + 0.5) * cell;
      let open = x >= 0.75 && x <= MOBA_MAP_DEF.width - 0.75 && y >= 0.75 && y <= MOBA_MAP_DEF.height - 0.75;
      if (open) {
        for (const o of MOBA_MAP_DEF.obstacles) {
          if (insideObstacle(x, y, o)) {
            open = false;
            break;
          }
        }
      }
      if (open) {
        // Carve lane corridors + bases so all lanes and bases remain connected regardless of obstacle art.
        const onLane = nearLaneCorridor(x, y, MOBA_MAP_DEF.laneCorridorRadius);
        const onBase =
          Math.hypot(x - NEXUS_POS.blue.x, y - NEXUS_POS.blue.y) <= MOBA_MAP_DEF.baseRadius ||
          Math.hypot(x - NEXUS_POS.red.x, y - NEXUS_POS.red.y) <= MOBA_MAP_DEF.baseRadius;
        if (onLane || onBase) open = true;
      }
      walkable[gy * cols + gx] = open ? 1 : 0;
    }
  }
  cachedGrid = { cols, rows, cell, walkable, obstacles: MOBA_MAP_DEF.obstacles };
  return cachedGrid;
}

export function navCellOf(x: number, y: number, grid: NavGrid = getNavGrid()): { gx: number; gy: number; idx: number } {
  const gx = Math.max(0, Math.min(grid.cols - 1, Math.floor(x / grid.cell)));
  const gy = Math.max(0, Math.min(grid.rows - 1, Math.floor(y / grid.cell)));
  return { gx, gy, idx: gy * grid.cols + gx };
}

export function isNavWalkable(x: number, y: number, grid: NavGrid = getNavGrid()): boolean {
  if (x < 0 || y < 0 || x >= MOBA_MAP_DEF.width || y >= MOBA_MAP_DEF.height) return false;
  const { idx } = navCellOf(x, y, grid);
  return grid.walkable[idx] === 1;
}

/** True if a straight segment stays on walkable cells (sampled every 0.2 world units). */
export function clearNavLine(ax: number, ay: number, bx: number, by: number, grid: NavGrid = getNavGrid()): boolean {
  const dist = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(1, Math.ceil(dist / 0.2));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!isNavWalkable(ax + (bx - ax) * t, ay + (by - ay) * t, grid)) return false;
  }
  return true;
}

function nearestWalkableCell(x: number, y: number, grid: NavGrid): number {
  const { gx, gy } = navCellOf(x, y, grid);
  const startIdx = gy * grid.cols + gx;
  if (grid.walkable[startIdx] === 1) return startIdx;
  let best = -1;
  let bestD = Infinity;
  const maxRing = 12;
  for (let ring = 1; ring <= maxRing; ring++) {
    for (let oy = -ring; oy <= ring; oy++) {
      for (let ox = -ring; ox <= ring; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== ring) continue;
        const nx = gx + ox;
        const ny = gy + oy;
        if (nx < 0 || ny < 0 || nx >= grid.cols || ny >= grid.rows) continue;
        const idx = ny * grid.cols + nx;
        if (grid.walkable[idx] !== 1) continue;
        const cx = (nx + 0.5) * grid.cell;
        const cy = (ny + 0.5) * grid.cell;
        const d = (cx - x) * (cx - x) + (cy - y) * (cy - y);
        if (d < bestD) {
          bestD = d;
          best = idx;
        }
      }
    }
    if (best >= 0) return best;
  }
  return best;
}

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
 * A* over the walkable grid with octile heuristic, no diagonal corner cutting
 * and line-of-sight path smoothing. Returns waypoints from (but excluding)
 * the start toward `to`. Deterministic tie-breaking by cell index.
 */
export function findNavPath(from: Vec2Like, to: Vec2Like, grid: NavGrid = getNavGrid()): Vec2Like[] {
  if (clearNavLine(from.x, from.y, to.x, to.y, grid)) return [{ x: to.x, y: to.y }];
  const startIdx = nearestWalkableCell(from.x, from.y, grid);
  const goalIsOpen = isNavWalkable(to.x, to.y, grid);
  const goalIdx = goalIsOpen ? navCellOf(to.x, to.y, grid).idx : nearestWalkableCell(to.x, to.y, grid);
  if (startIdx < 0 || goalIdx < 0) return [{ x: to.x, y: to.y }];
  if (startIdx === goalIdx) {
    const gx = (goalIdx % grid.cols + 0.5) * grid.cell;
    const gy = (Math.floor(goalIdx / grid.cols) + 0.5) * grid.cell;
    return [{ x: goalIsOpen ? to.x : gx, y: goalIsOpen ? to.y : gy }];
  }
  const n = grid.cols * grid.rows;
  const gScore = new Float32Array(n);
  gScore.fill(Infinity);
  const fScore = new Float32Array(n);
  fScore.fill(Infinity);
  const cameFrom = new Int32Array(n);
  cameFrom.fill(-1);
  const closed = new Uint8Array(n);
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
  fScore[startIdx] = heuristic(startIdx);
  open.push(startIdx, fScore[startIdx]!);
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
      const tentative = gScore[current]! + cost;
      // Tiny deterministic tie-break bias toward lower cell index.
      const tie = nIdx * 1e-9;
      if (tentative + tie < gScore[nIdx]!) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentative;
        fScore[nIdx] = tentative + heuristic(nIdx);
        open.push(nIdx, fScore[nIdx]!);
      }
    }
  }
  if (!found) return [{ x: to.x, y: to.y }];
  const raw: Vec2Like[] = [];
  let cur = goalIdx;
  let guard = 0;
  while (cur >= 0 && cur !== startIdx && guard < n) {
    raw.push({ x: (cur % grid.cols + 0.5) * grid.cell, y: (Math.floor(cur / grid.cols) + 0.5) * grid.cell });
    cur = cameFrom[cur]!;
    guard += 1;
  }
  raw.reverse();
  if (goalIsOpen && raw.length > 0) raw[raw.length - 1] = { x: to.x, y: to.y };
  // Greedy line-of-sight smoothing.
  const out: Vec2Like[] = [];
  let anchor = { x: from.x, y: from.y };
  let i = 0;
  while (i < raw.length) {
    let pick = i;
    for (let j = raw.length - 1; j > i; j--) {
      if (clearNavLine(anchor.x, anchor.y, raw[j]!.x, raw[j]!.y, grid)) {
        pick = j;
        break;
      }
    }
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
