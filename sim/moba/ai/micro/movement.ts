import { dist, isRooted, slowFraction, speedBonus } from "../../combat.js";
import { clampToMap, FOUNTAIN, laneDir, NEXUS_POS } from "../../map.js";
import { clearNavLine, findNavPath, type NavDanger } from "../../navigation.js";
import { isWalkable } from "../../map/grid.js";
import { enemyOf } from "../../rules.js";
import type { MobaChampion, MobaState, MobaStructure, MobaTeam } from "../../types.js";
import { isArmed, structureRange } from "../valuations.js";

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

/** False when `t` can only be struck from under an uncovered tower, where moveHero will not walk. */
export function canStrike(state: MobaState, c: MobaChampion, t: { x: number; y: number }, range: number): boolean {
  const d = dist(c.x, c.y, t.x, t.y);
  if (d <= range || towerThreatAt(state, c.team, c.x, c.y).unsafe) return true;
  const k = range / d;
  return !towerThreatAt(state, c.team, t.x + (c.x - t.x) * k, t.y + (c.y - t.y) * k).unsafe;
}

export function safeDestination(state: MobaState, c: MobaChampion, dest: { x: number; y: number }, depth = 0): { x: number; y: number } {
  const threat = towerThreatAt(state, c.team, dest.x, dest.y);
  if (!threat.unsafe || !threat.structure) return dest;
  const s = threat.structure;
  const range = structureRange(state, s);
  // Step out on our side of the structure.
  let ux: number;
  let uy: number;
  if (s.lane) {
    const d = laneDir(s.lane, s.s);
    const sign = c.team === "blue" ? -1 : 1;
    ux = d.x * sign;
    uy = d.y * sign;
  } else {
    const nx = NEXUS_POS[c.team].x;
    const ny = NEXUS_POS[c.team].y;
    const mag = Math.hypot(nx - s.x, ny - s.y) || 1;
    ux = (nx - s.x) / mag;
    uy = (ny - s.y) / mag;
  }
  // Keep the sideways part of the destination (the formation slot), or a whole group is sent to one point.
  const side = Math.max(-2.5, Math.min(2.5, (dest.y - s.y) * ux - (dest.x - s.x) * uy));
  let out = { x: s.x + ux * (range + 1.6) - uy * side, y: s.y + uy * (range + 1.6) + ux * side };
  if (!isWalkable(out.x, out.y)) out = { x: s.x + ux * (range + 1.6), y: s.y + uy * (range + 1.6) };
  if (!towerThreatAt(state, c.team, out.x, out.y).unsafe) return out;
  // Another tower covers that: step out of that one instead. A far point on the way home left
  // champions standing between the lanes for minutes.
  const next = towerThreatAt(state, c.team, out.x, out.y).structure!;
  return depth < 3 ? safeDestination(state, c, { x: next.x, y: next.y }, depth + 1) : FOUNTAIN[c.team];
}

export function resetNav(c: MobaChampion): void {
  c.navPath = [];
  c.navGoalX = 0;
  c.navGoalY = 0;
  c.navIndex = 0;
  c.navRepathTick = 0;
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
function navDestination(state: MobaState, c: MobaChampion, tx: number, ty: number): { x: number; y: number } {
  const goalMoved = Math.hypot(tx - c.navGoalX, ty - c.navGoalY) > 1.5;
  const hasPath = Array.isArray(c.navPath) && c.navPath.length > 0;
  const needRepath = !hasPath || goalMoved || state.tick >= c.navRepathTick;
  // Fleeing takes the short way: a route round a tower led retreating champions deeper into enemy ground.
  const avoid = isFleeing(c) ? [] : towerZones(state, c.team, tx, ty);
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

export function moveHero(state: MobaState, c: MobaChampion, tx: number, ty: number): void {
  if (isRooted(c, state.t)) return;
  const dest = navDestination(state, c, tx, ty);
  const speed = c.stats.ms * (1 - slowFraction(c, state.t)) * (1 + speedBonus(c, state.t));
  const step = speed * 0.1;
  const dx = dest.x - c.x;
  const dy = dest.y - c.y;
  const d = Math.hypot(dx, dy);
  if (d <= 1e-6) return;
  const move = Math.min(d, step);
  const baseAngle = Math.atan2(dy, dx);
  const at = (off: number) => clampToMap(c.x + Math.cos(baseAngle + off) * move, c.y + Math.sin(baseAngle + off) * move);
  const unsafe = (p: { x: number; y: number }) => towerThreatAt(state, c.team, p.x, p.y).unsafe;
  // Which way an exact tie turns: opposite ways per team, as the mirrored map does.
  const turn = c.team === "blue" ? 1 : -1;
  const straight = at(0);
  const tower = towerThreatAt(state, c.team, straight.x, straight.y).structure;
  const goalUnsafe = tower !== null && unsafe({ x: tx, y: ty });
  // A goal under an uncovered tower cannot be reached: wait at the edge.
  if (goalUnsafe && !unsafe(c)) return;
  // Small deviations around the desired heading.
  const offsets = [0.45, 0.9, 1.4, 2.0];
  let candidates: Array<{ x: number; y: number }>;
  // Fleeing tries both sides and never waits: with both shut it walks straight through.
  // ponytail: between two ranges and a wall (37,16) it can shuffle in place; needs a committed flee side.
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
  const chosen = walkable.find((p) => !unsafe(p) || out(p)) ?? (detour ? undefined : walkable[0]);
  if (!chosen) return;
  c.x = chosen.x;
  c.y = chosen.y;
}
