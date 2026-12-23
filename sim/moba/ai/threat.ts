/**
 * How dangerous a place is for a team, and the way out of it.
 *
 * Enemies count only where the team last saw them, towers and fountains are
 * public. A route never enters an uncovered tower range when a way round
 * exists; its legs that have to are marked `underTower`. The one thing to store
 * is the route a fleeing champion was given (hand it back on the next call);
 * the grid is rebuilt from the state each tick.
 */
import { abilityForChampion, dist } from "../combat.js";
import { FOUNTAIN, inFountain, MOBA_MAP } from "../map.js";
import { nearestWalkable } from "../map/grid.js";
import { clearNavLine } from "../navigation.js";
import { CHAMPIONS } from "../../../data/champions/defs.js";
import { enemyOf } from "../rules.js";
import type { MobaChampion, MobaState, MobaTeam, Role } from "../types.js";
import { towerThreatAt } from "./micro/movement.js";
import { isHardCcKind } from "./outplay.js";
import { knownEnemies } from "./perception.js";
import { isArmed, structureRange } from "./valuations.js";

interface Point {
  x: number;
  y: number;
}

export interface Waypoint extends Point {
  /** The leg to here passes through an uncovered enemy tower range: walk it, moveHero's side step would not. */
  underTower?: true;
}

const TUNE = {
  /** Seconds after which a sighting says nothing about a place (about 20 units of walking); its weight fades until then. */
  fadeS: 8,
  /** Danger of one healthy enemy at our level with no crowd control: just over `avoid`, so a lone one is walked round and two are lethal. */
  enemy: 0.65,
  /** Per level the enemy is above (or below) our average. */
  perLevel: 0.1,
  hardCc: 1.25,
  /** Share of an enemy's danger left at no health. */
  hurt: 0.35,
  /** Units past its attack range an enemy covers in about a second (its crowd control reaches as far as the skill does). */
  stepIn: 2.5,
  /** Units past that over which the danger fades to nothing: about 1.5 s of walking. */
  falloff: 4,
  /** A full-health ally this near divides enemy danger by 1 + allyCover. */
  allyRadius: 6,
  allyCover: 0.4,
  /** An uncovered tower: over `avoid` by itself, lethal with any enemy. */
  tower: 0.75,
  /** Routes go round places over this... */
  avoid: 0.6,
  /** ...when a way at most this much longer than the shortest exists. */
  detour: 1.4,
  /** moveHero keeps this far outside a tower's range; routes must too, or they cannot be walked. */
  towerPad: 0.35,
  /** A haven is a place under this. */
  safe: 0.3,
  /** A kept route is dropped when it has this many more units of dangerous ground than a fresh one: two grid cells. */
  rise: 3,
  /** Grid cell in units. At 2 the passages of this map break into 11 pieces; at 1.6 only dead-end cells are cut off. */
  cell: 1.6,
  /** A kept route is looked at again this often: danger does not move far in half a second, and searching every tick costs too much. */
  rethinkTicks: 5,
  /** A waypoint this close is reached. */
  reached: 1,
  /** How far in front of its own tower, towards home, a champion shelters. */
  shelter: 2,
} as const;

const SLOTS: readonly Role[] = ["top", "jungle", "mid", "adc", "support"];
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Living enemies the team has not seen lately: how many could be anywhere. */
export function missingEnemies(state: MobaState, team: MobaTeam): number {
  const alive = state.champions.filter((c) => c.alive && c.team !== team).length;
  return alive - knownEnemies(state, team, TUNE.fadeS).length;
}

interface Foe extends Point {
  reach: number;
  weight: number;
}

/** The known enemies of a team, ready to be summed over places. */
function foesOf(state: MobaState, team: MobaTeam): Foe[] {
  const ours = state.champions.filter((c) => c.team === team);
  const ourLevel = ours.reduce((n, c) => n + c.level, 0) / Math.max(1, ours.length);
  return knownEnemies(state, team, TUNE.fadeS).map((e) => {
    const champ = state.champions.find((c) => c.id === e.id)!.champ;
    let reach = Math.max(1.3, CHAMPIONS[champ]!.l1.range) + TUNE.stepIn;
    let cc = 1;
    for (const skill of ["Q", "W", "R"] as const) {
      const ab = abilityForChampion(champ, skill);
      if (!ab || (ab.unlock === "L5" && e.level < 5) || !ab.cc?.some((x) => isHardCcKind(x.kind))) continue;
      cc = TUNE.hardCc;
      reach = Math.max(reach, ab.range ?? 0);
    }
    const health = TUNE.hurt + (1 - TUNE.hurt) * clamp01(e.hp / Math.max(1, e.maxHp));
    const level = Math.max(0.5, 1 + TUNE.perLevel * (e.level - ourLevel));
    const fresh = 1 - e.ageS / TUNE.fadeS;
    return { x: e.x, y: e.y, reach, weight: TUNE.enemy * health * level * cc * fresh };
  });
}

function foeDanger(foes: readonly Foe[], x: number, y: number): number {
  let total = 0;
  for (const f of foes) total += f.weight * clamp01((f.reach + TUNE.falloff - dist(x, y, f.x, f.y)) / TUNE.falloff);
  return total;
}

/** Towers and the enemy fountain: the same whatever anyone has seen. */
function groundDanger(state: MobaState, team: MobaTeam, x: number, y: number): number {
  return (towerThreatAt(state, team, x, y).unsafe ? TUNE.tower : 0) + (inFountain(enemyOf(team), x, y) ? 1 : 0);
}

/** Allies near a place take part of the enemies' attention. `self` is the one asking, who is no cover for itself. */
function covered(state: MobaState, team: MobaTeam, foe: number, ground: number, x: number, y: number, self?: string): number {
  if (foe <= 0) return Math.min(1, ground);
  const near: number[] = [];
  for (const a of state.champions) {
    if (a.alive && a.team === team && a.id !== self && dist(x, y, a.x, a.y) <= TUNE.allyRadius) near.push(a.hp / Math.max(1, a.maxHp));
  }
  // Summed smallest first, so array order cannot change the last digit.
  const cover = near.sort((a, b) => a - b).reduce((n, v) => n + v, 0);
  return Math.min(1, foe / (1 + TUNE.allyCover * cover) + ground);
}

/** 0 = safe, 1 = lethal. */
export function threatAt(state: MobaState, team: MobaTeam, x: number, y: number): number {
  return covered(state, team, foeDanger(foesOf(state, team), x, y), groundDanger(state, team, x, y), x, y);
}

const SIZE = Math.ceil(MOBA_MAP.width / TUNE.cell);

export interface ThreatGrid {
  cell: number;
  /** Cells per side; values are row-major. */
  size: number;
  values: Float64Array;
}

interface Cells {
  tick: number;
  foes: Foe[];
  /** Enemy and ground danger of each cell centre, filled as asked; NaN = not yet. */
  foe: Float64Array;
  ground: Float64Array;
  grid?: ThreatGrid;
  /** Enemy tower ranges nothing of ours is tanking. */
  zones: Array<{ x: number; y: number; r: number }>;
}

const cache = new WeakMap<MobaState, Partial<Record<MobaTeam, Cells>>>();

function cellsFor(state: MobaState, team: MobaTeam): Cells {
  let entry = cache.get(state);
  if (!entry) cache.set(state, (entry = {}));
  let cells = entry[team];
  if (!cells || cells.tick !== state.tick) {
    cells = entry[team] = {
      tick: state.tick,
      foes: foesOf(state, team),
      foe: new Float64Array(SIZE * SIZE).fill(NaN),
      ground: new Float64Array(SIZE * SIZE),
      // Each asked alone, so that towerThreatAt's own rules decide which are armed and uncovered.
      zones: state.structures
        .filter((s) => s.alive && s.team !== team)
        .filter((s) => towerThreatAt({ ...state, structures: [s] }, team, s.x, s.y).unsafe)
        .map((s) => ({ x: s.x, y: s.y, r: structureRange(state, s) + TUNE.towerPad })),
    };
  }
  return cells;
}

function cellDanger(state: MobaState, team: MobaTeam, cells: Cells, i: number, self?: string): number {
  const x = ((i % SIZE) + 0.5) * TUNE.cell;
  const y = (Math.floor(i / SIZE) + 0.5) * TUNE.cell;
  if (Number.isNaN(cells.foe[i]!)) {
    cells.foe[i] = foeDanger(cells.foes, x, y);
    cells.ground[i] = groundDanger(state, team, x, y);
  }
  return covered(state, team, cells.foe[i]!, cells.ground[i]!, x, y, self);
}

/** `threatAt` of every cell centre, computed at most once per tick and team. */
export function threatGrid(state: MobaState, team: MobaTeam): ThreatGrid {
  const cells = cellsFor(state, team);
  if (!cells.grid) {
    const values = new Float64Array(SIZE * SIZE);
    for (let i = 0; i < values.length; i++) values[i] = cellDanger(state, team, cells, i);
    cells.grid = { cell: TUNE.cell, size: SIZE, values };
  }
  return cells.grid;
}

/** The walkable point of each cell and the cells it can walk straight to. The map never changes. */
let graph: { nodes: Array<Point | null>; edges: Array<Array<{ to: number; len: number }>> } | null = null;

function navGraph(): NonNullable<typeof graph> {
  if (graph) return graph;
  const nodes = Array.from({ length: SIZE * SIZE }, (_, i): Point | null => {
    const x = ((i % SIZE) + 0.5) * TUNE.cell;
    const y = (Math.floor(i / SIZE) + 0.5) * TUNE.cell;
    const p = nearestWalkable(x, y);
    return Math.abs(p.x - x) < TUNE.cell / 2 && Math.abs(p.y - y) < TUNE.cell / 2 ? p : null;
  });
  const edges = nodes.map((a, i) => {
    const out: Array<{ to: number; len: number }> = [];
    if (!a) return out;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const gx = (i % SIZE) + dx;
        const gy = Math.floor(i / SIZE) + dy;
        const to = gy * SIZE + gx;
        const b = gx >= 0 && gx < SIZE && gy >= 0 && gy < SIZE && to !== i ? nodes[to] : null;
        if (b && clearNavLine(a.x, a.y, b.x, b.y)) out.push({ to, len: dist(a.x, a.y, b.x, b.y) });
      }
    }
    return out;
  });
  return (graph = { nodes, edges });
}

const cellOf = (p: Point): number => Math.floor(p.y / TUNE.cell) * SIZE + Math.floor(p.x / TUNE.cell);

/** One fleeing champion's view of the ground. */
interface Flight {
  state: MobaState;
  c: MobaChampion;
  cells: Cells;
  havens: Point[];
}

/** Units of the straight leg a-b inside uncovered tower ranges. */
function underTower(flight: Flight, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let total = 0;
  for (const z of flight.cells.zones) {
    const fx = a.x - z.x;
    const fy = a.y - z.y;
    const half = fx * dx + fy * dy;
    const disc = half * half - len2 * (fx * fx + fy * fy - z.r * z.r);
    if (disc <= 0) continue;
    const root = Math.sqrt(disc);
    total += Math.max(0, Math.min(1, (root - half) / len2) - Math.max(0, (-root - half) / len2)) * Math.sqrt(len2);
  }
  return total;
}

/** `underTower` of a whole way. */
function crossing(flight: Flight, from: Point, route: readonly Point[]): number {
  let total = 0;
  let a = from;
  for (const b of route) {
    total += underTower(flight, a, b);
    a = b;
  }
  return total;
}

/** The waypoints with the legs through tower ranges marked, as they stand now. */
function marked(flight: Flight, route: readonly Point[]): Waypoint[] {
  let a: Point = flight.c;
  return route.map((b) => {
    const through = underTower(flight, a, b) > 0;
    a = b;
    return through ? { x: b.x, y: b.y, underTower: true } : { x: b.x, y: b.y };
  });
}

/** Units of the way from `from` along `route` that are over `avoid`. */
function dangerous(flight: Flight, from: Point, route: readonly Point[]): number {
  const { state, c, cells } = flight;
  let total = 0;
  let a = from;
  for (const b of route) {
    const len = dist(a.x, a.y, b.x, b.y);
    const n = Math.ceil(len);
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const x = a.x + (b.x - a.x) * u;
      const y = a.y + (b.y - a.y) * u;
      if (covered(state, c.team, foeDanger(cells.foes, x, y), groundDanger(state, c.team, x, y), x, y, c.id) > TUNE.avoid) total += len / n;
    }
    a = b;
  }
  return total;
}

function length(from: Point, route: readonly Point[]): number {
  let total = 0;
  let a = from;
  for (const b of route) {
    total += dist(a.x, a.y, b.x, b.y);
    a = b;
  }
  return total;
}

/**
 * Dijkstra over the cells to the cheapest haven: least way through tower ranges
 * first, then distance, a unit of dangerous ground costing 1 + `penalty`. Red
 * searches the transposed grid, so ties break as mirror images.
 */
function search(flight: Flight, penalty: number): Point[] | null {
  const { state, c, cells, havens } = flight;
  const { nodes, edges } = navGraph();
  const flip = (i: number): number => (c.team === "red" ? (i % SIZE) * SIZE + Math.floor(i / SIZE) : i);
  const cost = new Map<number, number>();
  const from = new Map<number, number>();
  // Kept sorted dearest first, so the cheapest (then lowest key) is popped off the end.
  const open: Array<[number, number]> = [];
  const offer = (i: number, parent: number, base: number, a: Point, b: Point): void => {
    const over = penalty > 0 && cellDanger(state, c.team, cells, i, c.id) > TUNE.avoid;
    // A unit under a tower outweighs any way round.
    const next = base + dist(a.x, a.y, b.x, b.y) * (over ? 1 + penalty : 1) + 1e6 * underTower(flight, a, b);
    if (next >= (cost.get(i) ?? Infinity) - 1e-9) return;
    cost.set(i, next);
    from.set(i, parent);
    const key = flip(i);
    let lo = 0;
    let hi = open.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (open[mid]![0] > next || (open[mid]![0] === next && open[mid]![1] > key)) lo = mid + 1;
      else hi = mid;
    }
    open.splice(lo, 0, [next, key]);
  };
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const i = cellOf(c) + dy * SIZE + dx;
      const p = nodes[i];
      if (p && clearNavLine(c.x, c.y, p.x, p.y)) offer(i, -1, 0, c, p);
    }
  }
  const done = new Set<number>();
  while (open.length > 0) {
    const i = flip(open.pop()![1]);
    if (done.has(i)) continue;
    done.add(i);
    const p = nodes[i]!;
    const haven = havens.find((h) => dist(p.x, p.y, h.x, h.y) <= TUNE.cell && clearNavLine(p.x, p.y, h.x, h.y));
    if (haven) {
      const route = [haven];
      for (let at = i; at >= 0; at = from.get(at)!) route.unshift(nodes[at]!);
      return route;
    }
    for (const e of edges[i]!) if (!done.has(e.to)) offer(e.to, i, cost.get(i)!, p, nodes[e.to]!);
  }
  return null;
}

/** Skip waypoints that can be walked past without meeting more danger. */
function smooth(flight: Flight, route: Point[]): Point[] {
  const out: Point[] = [];
  let anchor: Point = flight.c;
  for (let i = 0; i < route.length; ) {
    // The farthest one in reach, not the last of a clear run: cell centres zigzag round corners.
    let pick = route.length - 1;
    for (; pick > i; pick--) {
      const next = route[pick]!;
      if (!clearNavLine(anchor.x, anchor.y, next.x, next.y)) continue;
      const run = route.slice(i, pick + 1);
      if (underTower(flight, anchor, next) > crossing(flight, anchor, run) + 1e-9) continue;
      if (dangerous(flight, anchor, [next]) <= dangerous(flight, anchor, run) + 1e-9) break;
    }
    anchor = route[pick]!;
    out.push({ x: anchor.x, y: anchor.y });
    i = pick + 1;
  }
  return out;
}

/** Own fountain, the ground before own towers, and allies who are not fleeing: those that are safe now. */
function havensOf(state: MobaState, c: MobaChampion): Point[] {
  const home = FOUNTAIN[c.team];
  const spots: Point[] = [];
  for (const s of state.structures) {
    if (s.team !== c.team || !s.alive || !isArmed(s)) continue;
    const d = dist(s.x, s.y, home.x, home.y) || 1;
    spots.push(nearestWalkable(s.x + ((home.x - s.x) / d) * TUNE.shelter, s.y + ((home.y - s.y) / d) * TUNE.shelter));
  }
  for (const a of state.champions.filter((x) => x.alive && x.team === c.team && x.id !== c.id && !x.retreating).sort(byId)) {
    spots.push({ x: a.x, y: a.y });
  }
  const foes = cellsFor(state, c.team).foes;
  const safe = spots.filter(
    (p) => covered(state, c.team, foeDanger(foes, p.x, p.y), groundDanger(state, c.team, p.x, p.y), p.x, p.y, c.id) <= TUNE.safe,
  );
  // Home last: always a haven, so there is always somewhere to go.
  return [...safe.sort((a, b) => dist(c.x, c.y, a.x, a.y) - dist(c.x, c.y, b.x, b.y)), { x: home.x, y: home.y }];
}

function plan(flight: Flight): Point[] {
  const { c } = flight;
  const home = [{ x: FOUNTAIN[c.team].x, y: FOUNTAIN[c.team].y }];
  const found = search(flight, 0);
  if (!found) return home;
  const short = smooth(flight, found);
  if (dangerous(flight, c, short) === 0) return short;
  const limit = TUNE.detour * length(c, short);
  // From "danger at almost any price" down, so ground no short way avoids cannot stop the rest being avoided.
  for (const penalty of [100, 4, 0.4]) {
    const way = smooth(flight, search(flight, penalty)!);
    if (length(c, way) <= limit) return way;
  }
  return short;
}

/**
 * The way to safety for a fleeing champion, as waypoints. Hand back the last
 * answer as `previous` while the flight lasts and drop it when the flight ends:
 * it is kept, minus the waypoints reached, unless every half second a fresh one
 * is found to be clearly better. Meant to be asked every tick.
 */
export function retreatRoute(state: MobaState, c: MobaChampion, previous: readonly Waypoint[] = [], homeOnly = false): Waypoint[] {
  // Built only when something has to be judged: most ticks the kept route is just handed back.
  let built: Flight | undefined;
  const judge = (): Flight => (built ??= { state, c, cells: cellsFor(state, c.team), havens: [] });
  const kept = previous.slice();
  // Turn for the next waypoint only where that leg is as good from here as from the one reached.
  while (kept.length > 1) {
    const [at, next] = [kept[0]!, kept[1]!];
    const away = dist(c.x, c.y, at.x, at.y);
    if (away >= TUNE.reached) break;
    if (away > 0.1 && (!clearNavLine(c.x, c.y, next.x, next.y) || underTower(judge(), c, next) > underTower(judge(), at, next))) break;
    kept.shift();
  }
  // By slot, so that a team does not all search on one tick and mirrored champions do.
  if (kept.length > 0 && (state.tick + SLOTS.indexOf(c.slot)) % TUNE.rethinkTicks !== 0) return kept;
  const flight = judge();
  const fresh = (): Waypoint[] => {
    flight.havens = homeOnly ? [{ x: FOUNTAIN[c.team].x, y: FOUNTAIN[c.team].y }] : havensOf(state, c);
    return marked(flight, plan(flight));
  };
  const end = kept[kept.length - 1];
  if (!end || dist(c.x, c.y, end.x, end.y) < TUNE.reached) return fresh();
  const through = crossing(flight, c, kept);
  const danger = dangerous(flight, c, kept);
  if (through === 0 && danger <= TUNE.rise) return marked(flight, kept);
  const next = fresh();
  const nextThrough = crossing(flight, c, next);
  // A way round that has appeared, or a much shorter crossing, beats the side already taken.
  if (through > 0 && (nextThrough === 0 || nextThrough < through - TUNE.rise)) return next;
  return nextThrough <= through + 1e-9 && danger > dangerous(flight, c, next) + TUNE.rise ? next : marked(flight, kept);
}
