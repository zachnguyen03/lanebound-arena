import { dist, isRooted, slowFraction, speedBonus } from "../../combat.js";
import { clampToMap, FOUNTAIN, laneDir, NEXUS_POS } from "../../map.js";
import { clearNavLine, findNavPath } from "../../navigation.js";
import { enemyOf } from "../../rules.js";
import type { MobaChampion, MobaState, MobaStructure, MobaTeam } from "../../types.js";
import { isArmed, structureRange } from "../valuations.js";

/** True when an enemy structure could shoot a hero at this position without an allied wave tanking it. */
export function towerThreatAt(state: MobaState, team: MobaTeam, x: number, y: number): { unsafe: boolean; structure: MobaStructure | null } {
  const enemy = enemyOf(team);
  for (const s of state.structures) {
    if (s.team !== enemy || !s.alive || !isArmed(s)) continue;
    if (s.structureKind === "nexus" && !s.exposed) continue;
    const range = structureRange(state, s);
    if (dist(x, y, s.x, s.y) > range + 0.35) continue;
    const tanked = state.minions.some((m) => m.alive && m.team === team && dist(m.x, m.y, s.x, s.y) <= range + 0.5);
    if (!tanked) return { unsafe: true, structure: s };
  }
  return { unsafe: false, structure: null };
}

export function safeDestination(state: MobaState, c: MobaChampion, dest: { x: number; y: number }): { x: number; y: number } {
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
  const out = { x: s.x + ux * (range + 1.6), y: s.y + uy * (range + 1.6) };
  // If the destination itself is still unsafe (e.g. another tower), back off farther.
  if (towerThreatAt(state, c.team, out.x, out.y).unsafe) {
    const home = FOUNTAIN[c.team];
    const mag = Math.hypot(home.x - c.x, home.y - c.y) || 1;
    return { x: c.x + ((home.x - c.x) / mag) * 6, y: c.y + ((home.y - c.y) / mag) * 6 };
  }
  return out;
}

export function resetNav(c: MobaChampion): void {
  c.navPath = [];
  c.navGoalX = 0;
  c.navGoalY = 0;
  c.navIndex = 0;
  c.navRepathTick = 0;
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
  if (needRepath) {
    c.navGoalX = tx;
    c.navGoalY = ty;
    c.navRepathTick = state.tick + 8;
    if (clearNavLine(c.x, c.y, tx, ty)) {
      c.navPath = [];
      c.navIndex = 0;
      return { x: tx, y: ty };
    }
    const path = findNavPath({ x: c.x, y: c.y }, { x: tx, y: ty });
    c.navPath = path;
    c.navIndex = 0;
  }
  if (c.navPath.length > 0) {
    if (clearNavLine(c.x, c.y, tx, ty)) {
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
  // Avoid walls/rocks and uncovered enemy tower ranges. Try small deviations around the desired heading.
  const candidateAngles = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0];
  let chosen: { x: number; y: number } | null = null;
  let walkableFallback: { x: number; y: number } | null = null;
  for (const off of candidateAngles) {
    const a = baseAngle + off;
    const p = clampToMap(c.x + Math.cos(a) * move, c.y + Math.sin(a) * move);
    if (!clearNavLine(c.x, c.y, p.x, p.y)) continue;
    if (!walkableFallback) walkableFallback = p;
    if (!towerThreatAt(state, c.team, p.x, p.y).unsafe) {
      chosen = p;
      break;
    }
  }
  if (!chosen) chosen = walkableFallback;
  if (!chosen) return;
  c.x = chosen.x;
  c.y = chosen.y;
}
