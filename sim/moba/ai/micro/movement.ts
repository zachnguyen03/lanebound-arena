import { dist, isRooted, slowFraction, speedBonus } from "../../combat.js";
import { msMult } from "../../passives.js";
import { clampToMap, FOUNTAIN, laneDir, laneLength, laneOffsetPoint, NEXUS_POS } from "../../map.js";
import { clearNavLine, findNavPath, type NavDanger } from "../../navigation.js";
import { CELL, GRID_SIZE, isWalkable, nearestWalkable, walkGrid } from "../../map/grid.js";
import { enemyOf } from "../../rules.js";
import type { MobaChampion, MobaState, MobaStructure, MobaTeam } from "../../types.js";
import { isArmed, structureRange } from "../valuations.js";
import { entersShot } from "../skill.js";

/** An allied minion in range keeps the structure off a hero. */
function tanked(state: MobaState, team: MobaTeam, s: MobaStructure, range: number): boolean {
  // Squared distances: this runs for every structure on every steered step.
  const r2 = (range + 0.5) ** 2;
  return state.minions.some((m) => m.alive && m.team === team && (m.x - s.x) ** 2 + (m.y - s.y) ** 2 <= r2);
}

/** The structure ranges a route should go round. One holding the goal is where the champion is going. */
function towerZones(state: MobaState, team: MobaTeam, tx: number, ty: number): NavDanger[] {
  const zones: NavDanger[] = [];
  for (const s of state.structures) {
    if (s.team === team || !s.alive || !isArmed(s) || (s.structureKind === "nexus" && !s.exposed)) continue;
    const range = structureRange(state, s);
    const r = range + 0.35;
    if (dist(tx, ty, s.x, s.y) > r && !tanked(state, team, s, range)) zones.push({ x: s.x, y: s.y, r });
  }
  return zones;
}

/** True when an enemy structure could shoot a hero at this position without an allied wave tanking it. */
export function towerThreatAt(state: MobaState, team: MobaTeam, x: number, y: number): { unsafe: boolean; structure: MobaStructure | null } {
  const enemy = enemyOf(team);
  for (const s of state.structures) {
    if (s.team !== enemy || !s.alive || !isArmed(s)) continue;
    if (s.structureKind === "nexus" && !s.exposed) continue;
    const range = structureRange(state, s);
    if (dist(x, y, s.x, s.y) > range + 0.35) continue;
    if (!tanked(state, team, s, range)) return { unsafe: true, structure: s };
  }
  return { unsafe: false, structure: null };
}

/** Ways round a target from the straight approach, nearest first. */
const SIDES = [1, -1, 2, -2, 3, -3, 4].map((k) => (k * Math.PI) / 4);

/**
 * Where to walk to so as to strike `t`: `t` itself when the straight approach is open, else a
 * spot at `range` on another side. Null when `t` can only be struck from under an uncovered
 * tower, where moveHero will not walk.
 */
export function strikePoint(state: MobaState, c: MobaChampion, t: { x: number; y: number }, range: number): { x: number; y: number } | null {
  const d = dist(c.x, c.y, t.x, t.y);
  if (d <= range || towerThreatAt(state, c.team, c.x, c.y).unsafe) return t;
  const ux = (c.x - t.x) / d;
  const uy = (c.y - t.y) / d;
  if (!towerThreatAt(state, c.team, t.x + ux * range, t.y + uy * range).unsafe) return t;
  // Red turns the other way first, as the mirrored map does.
  const turn = c.team === "blue" ? 1 : -1;
  for (const a of SIDES) {
    const cos = Math.cos(a);
    const sin = Math.sin(a) * turn;
    const p = { x: t.x + (ux * cos - uy * sin) * range, y: t.y + (uy * cos + ux * sin) * range };
    if (isWalkable(p.x, p.y) && !towerThreatAt(state, c.team, p.x, p.y).unsafe) return p;
  }
  return null;
}

/** How far outside a range a champion waits. */
const WAIT_MARGIN = 1;
const openGrounds = new Map<string, Uint8Array>();

/**
 * The cells a champion can walk to from its fountain without entering an uncovered range and
 * without going past `reach` from home. Red's is stored transposed, so ties break as mirror images.
 */
function openGround(state: MobaState, team: MobaTeam, reach: number): Uint8Array {
  const home = FOUNTAIN[team];
  const zones: NavDanger[] = [];
  for (const s of state.structures) {
    if (s.team === team || !s.alive || !isArmed(s) || (s.structureKind === "nexus" && !s.exposed)) continue;
    const range = structureRange(state, s);
    if (!tanked(state, team, s, range)) zones.push({ x: s.x, y: s.y, r: range + WAIT_MARGIN });
  }
  // A pure memo of its arguments, so checkpoints need not carry it.
  const key = `${team}|${reach}|${zones.map((z) => `${z.x},${z.y},${z.r}`).join("|")}`;
  let ground = openGrounds.get(key);
  if (ground) return ground;
  const walk = walkGrid();
  const index = (gx: number, gy: number) => (team === "red" ? gx * GRID_SIZE + gy : gy * GRID_SIZE + gx);
  const near = (v: number, cell: number) => Math.max(cell * CELL, Math.min((cell + 1) * CELL, v));
  const found = (ground = new Uint8Array(GRID_SIZE * GRID_SIZE));
  const seen = new Uint8Array(GRID_SIZE * GRID_SIZE);
  const queue: number[] = [];
  const visit = (gx: number, gy: number): void => {
    if (gx < 0 || gy < 0 || gx >= GRID_SIZE || gy >= GRID_SIZE || seen[gy * GRID_SIZE + gx]) return;
    seen[gy * GRID_SIZE + gx] = 1;
    if (!walk[gy * GRID_SIZE + gx] || dist((gx + 0.5) * CELL, (gy + 0.5) * CELL, home.x, home.y) > reach) return;
    if (zones.some((z) => dist(near(z.x, gx), near(z.y, gy), z.x, z.y) <= z.r)) return;
    found[index(gx, gy)] = 1;
    queue.push(gy * GRID_SIZE + gx);
  };
  visit(Math.floor(home.x / CELL), Math.floor(home.y / CELL));
  for (let i = 0; i < queue.length; i++) {
    const gx = queue[i]! % GRID_SIZE;
    const gy = Math.floor(queue[i]! / GRID_SIZE);
    visit(gx + 1, gy);
    visit(gx - 1, gy);
    visit(gx, gy + 1);
    visit(gx, gy - 1);
  }
  openGrounds.set(key, ground);
  return ground;
}

/** The way from `s` back along its lane to our side. */
function homeward(s: MobaStructure, team: MobaTeam): { x: number; y: number } {
  if (s.lane) {
    const d = laneDir(s.lane, s.s);
    const sign = team === "blue" ? -1 : 1;
    return { x: d.x * sign, y: d.y * sign };
  }
  const mag = dist(s.x, s.y, NEXUS_POS[team].x, NEXUS_POS[team].y) || 1;
  return { x: (NEXUS_POS[team].x - s.x) / mag, y: (NEXUS_POS[team].y - s.y) / mag };
}

/**
 * `dest`, or if a structure covers it, the nearest point to it that none covers, that can be
 * walked to from our side and that is no farther from home than the structure. A covered place is
 * first moved home along the lane, to the edge of the range, keeping its sideways offset: the
 * nearest point to the place itself put a whole group on one corner.
 */
export function safeDestination(state: MobaState, c: MobaChampion, dest: { x: number; y: number }): { x: number; y: number } {
  if (!towerThreatAt(state, c.team, dest.x, dest.y).unsafe) return dest;
  const home = FOUNTAIN[c.team];
  let reach = Infinity;
  let front: MobaStructure | null = null;
  for (const s of state.structures) {
    if (s.team === c.team || !s.alive || !isArmed(s) || (s.structureKind === "nexus" && !s.exposed)) continue;
    if (dist(dest.x, dest.y, s.x, s.y) > structureRange(state, s) + 0.35) continue;
    const d = dist(s.x, s.y, home.x, home.y);
    if (d < reach) [reach, front] = [d, s];
  }
  const u = homeward(front!, c.team);
  const side = (dest.y - front!.y) * u.x - (dest.x - front!.x) * u.y;
  const along = Math.sqrt(Math.max(0, (structureRange(state, front!) + WAIT_MARGIN) ** 2 - side * side));
  // Along the lane itself, which bends; the nexus has none.
  const sign = c.team === "blue" ? -1 : 1;
  const at = front!.lane
    ? laneOffsetPoint(front!.lane, front!.s + (sign * along) / laneLength(front!.lane), sign * side)
    : clampToMap(front!.x + u.x * along - u.y * side, front!.y + u.y * along + u.x * side);
  const ground = openGround(state, c.team, reach);
  if (!ground.includes(1)) return { x: c.x, y: c.y };
  // Rounded, or float noise decides an exact tie and the two teams part ways.
  const [x, y] = [Math.round(at.x * 1e6) / 1e6, Math.round(at.y * 1e6) / 1e6];
  if (c.team === "blue") return nearestWalkable(x, y, ground);
  const p = nearestWalkable(y, x, ground);
  return { x: p.y, y: p.x };
}

export function resetNav(c: MobaChampion): void {
  c.navPath = [];
  c.navGoalX = 0;
  c.navGoalY = 0;
  c.navIndex = 0;
  c.navRepathTick = 0;
  // Zero, not delete: removing a field slows every read of a champion.
  c.moveX = 0;
  c.moveY = 0;
  c.moveUntil = 0;
}

/** Running for home: getting out counts for more than staying out of a tower's range. */
function isFleeing(c: MobaChampion): boolean {
  return c.retreating || c.job === "retreat" || c.job === "recall";
}

/**
 * Follow a cached A* path when the straight line to the desired point is
 * blocked by terrain. Most short-range steering targets are in line of sight,
 * so no path search runs; blocked routes are simplified via line-of-sight
 * waypoints and re-evaluated every few ticks.
 */
function navDestination(state: MobaState, c: MobaChampion, tx: number, ty: number, underTower: boolean): { x: number; y: number } {
  const goalMoved = Math.hypot(tx - c.navGoalX, ty - c.navGoalY) > 1.5;
  const hasPath = Array.isArray(c.navPath) && c.navPath.length > 0;
  const needRepath = !hasPath || goalMoved || state.tick >= c.navRepathTick;
  // Fleeing from inside a range takes the short way. Outside one it goes round: the short way led into a
  // range the champion would not step into, and it shuffled at the edge for minutes (37,16).
  const avoid = underTower || (isFleeing(c) && towerThreatAt(state, c.team, c.x, c.y).unsafe) ? [] : towerZones(state, c.team, tx, ty);
  if (needRepath) {
    c.navGoalX = tx;
    c.navGoalY = ty;
    c.navRepathTick = state.tick + 8;
    if (clearNavLine(c.x, c.y, tx, ty, avoid)) {
      c.navPath = [];
      c.navIndex = 0;
      return { x: tx, y: ty };
    }
    const path = findNavPath({ x: c.x, y: c.y }, { x: tx, y: ty }, avoid);
    c.navPath = path;
    c.navIndex = 0;
  }
  if (c.navPath.length > 0) {
    if (clearNavLine(c.x, c.y, tx, ty, avoid)) {
      c.navPath = [];
      c.navIndex = 0;
      return { x: tx, y: ty };
    }
    // Turn for the next waypoint only once it is in a clear line, or the turn clips a wall corner.
    while (
      c.navIndex < c.navPath.length - 1 &&
      Math.hypot(c.x - c.navPath[c.navIndex]!.x, c.y - c.navPath[c.navIndex]!.y) < 0.5 &&
      clearNavLine(c.x, c.y, c.navPath[c.navIndex + 1]!.x, c.navPath[c.navIndex + 1]!.y)
    ) {
      c.navIndex += 1;
    }
    const wp = c.navPath[Math.min(c.navIndex, c.navPath.length - 1)];
    if (wp) return { x: wp.x, y: wp.y };
  }
  return { x: tx, y: ty };
}

/**
 * One step towards a point. A dodge may cross a later shot; any other step waits rather than walk into one.
 * `underTower` is for a flight with no way round: the tower is ignored, walls are not.
 */
export function moveHero(state: MobaState, c: MobaChampion, tx: number, ty: number, dodging = false, underTower = false): void {
  if (isRooted(c, state.t)) return;
  const dest = navDestination(state, c, tx, ty, underTower);
  const speed = c.stats.ms * msMult(state, c) * (1 - slowFraction(c, state.t)) * (1 + speedBonus(c, state.t));
  const step = speed * 0.1;
  const dx = dest.x - c.x;
  const dy = dest.y - c.y;
  const d = Math.hypot(dx, dy);
  if (d <= 1e-6) return;
  const move = Math.min(d, step);
  const baseAngle = Math.atan2(dy, dx);
  const at = (off: number) => clampToMap(c.x + Math.cos(baseAngle + off) * move, c.y + Math.sin(baseAngle + off) * move);
  const unsafe = (p: { x: number; y: number }) => !underTower && towerThreatAt(state, c.team, p.x, p.y).unsafe;
  // Which way an exact tie turns: opposite ways per team, as the mirrored map does.
  const turn = c.team === "blue" ? 1 : -1;
  const straight = at(0);
  const tower = underTower ? null : towerThreatAt(state, c.team, straight.x, straight.y).structure;
  const goalUnsafe = tower !== null && unsafe({ x: tx, y: ty });
  // A goal under an uncovered tower cannot be reached: wait at the edge.
  if (goalUnsafe && !unsafe(c)) return;
  // Small deviations around the desired heading.
  const offsets = [0.45, 0.9, 1.4, 2.0];
  let candidates: Array<{ x: number; y: number }>;
  // Fleeing tries both sides and never waits: with both shut it walks straight through.
  // ponytail: between a range and a wall it can still step back and forth; navDestination routes round
  // most such places. Walking through the range instead raised tower deaths to 9.5%.
  const detour = tower !== null && !goalUnsafe && !isFleeing(c);
  if (detour) {
    // Go round on the side away from the tower only; trying both in turn shook the champion at the edge.
    // The side is read from the goal, not the next waypoint, which can point straight at the tower.
    const cross = (tx - c.x) * (tower.y - c.y) - (ty - c.y) * (tower.x - c.x);
    const away = cross > 1e-9 ? -1 : cross < -1e-9 ? 1 : turn;
    candidates = [straight, ...offsets.map((o) => at(o * away))];
  } else {
    // The side that ends nearer the goal first.
    candidates = [straight];
    for (const off of offsets) {
      const a = at(off * turn);
      const b = at(-off * turn);
      candidates.push(...(dist(b.x, b.y, tx, ty) < dist(a.x, a.y, tx, ty) - 1e-9 ? [b, a] : [a, b]));
    }
  }
  // A champion pushed just inside a range works its way out instead of walking on through.
  const out = tower && unsafe(c) ? (p: { x: number; y: number }) => dist(p.x, p.y, tower.x, tower.y) > dist(c.x, c.y, tower.x, tower.y) : () => false;
  // Walls first; a step under a tower only when nothing else is open.
  const walkable = candidates.filter((p) => clearNavLine(c.x, c.y, p.x, p.y));
  // A step into a shot the player has noticed is passed over for the next one.
  const enters = dodging ? null : entersShot(state, c);
  const open = enters ? (p: { x: number; y: number }) => !enters(p, { x: tx, y: ty }) : () => true;
  const offTower = (p: { x: number; y: number }) => !unsafe(p) || out(p);
  const chosen = walkable.find((p) => offTower(p) && open(p)) ?? (detour || walkable.some(offTower) ? undefined : walkable.find(open));
  if (!chosen) return;
  c.x = chosen.x;
  c.y = chosen.y;
}
