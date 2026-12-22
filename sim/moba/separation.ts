/**
 * Unit bodies. Every push is summed before any unit moves, so nobody gains from
 * acting first. Champions push champions; minions push their own side's minions in their lane.
 */
import { laneOffsetPoint } from "./map.js";
import { isWalkable, slideMove } from "./map/grid.js";
import { ROLE_ORDER } from "./rules.js";
import type { MobaChampion, MobaState } from "./types.js";

const CHAMPION_RADIUS = 0.45;
const MINION_RADIUS = 0.3;
/** Per-tick limits, so a crowd spreads out instead of jumping apart. */
const CHAMPION_PUSH = 0.45;
const MINION_PUSH = 0.1;
/** Furthest a minion may stand from its lane's centre line. */
const LANE_HALF_WIDTH = 1.5;

/** Which way a champion leaves a shared point: fixed per role, and x/y mirrored between the teams. */
function escape(c: MobaChampion): { x: number; y: number } {
  const a = (ROLE_ORDER.indexOf(c.slot) / ROLE_ORDER.length) * Math.PI * 2 + 0.1;
  const x = Math.cos(a);
  const y = Math.sin(a);
  return c.team === "blue" ? { x, y } : { x: y, y: x };
}

function separateChampions(state: MobaState): void {
  const units = state.champions.filter((c) => c.alive).sort((a, b) => (a.id < b.id ? -1 : 1));
  const push = units.map(() => ({ x: 0, y: 0 }));
  for (let i = 0; i < units.length; i++) {
    for (let j = i + 1; j < units.length; j++) {
      const a = units[i]!;
      const b = units[j]!;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const overlap = CHAMPION_RADIUS * 2 - d;
      if (overlap <= 0) continue;
      if (d < 1e-6) {
        const from = escape(a);
        const to = escape(b);
        dx = to.x - from.x;
        dy = to.y - from.y;
      }
      const m = overlap / 2 / Math.hypot(dx, dy);
      push[i]!.x -= dx * m;
      push[i]!.y -= dy * m;
      push[j]!.x += dx * m;
      push[j]!.y += dy * m;
    }
  }
  units.forEach((c, i) => {
    const { x, y } = push[i]!;
    const len = Math.hypot(x, y);
    if (len === 0) return;
    const k = Math.min(1, CHAMPION_PUSH / len);
    const p = slideMove(c, { x: c.x + x * k, y: c.y + y * k });
    c.x = p.x;
    c.y = p.y;
  });
}

/** Minions keep their lane progress and only fan out sideways. */
function separateMinions(state: MobaState): void {
  const units = state.minions.filter((m) => m.alive);
  const push = units.map(() => 0);
  // ponytail: all pairs, fine for a few dozen minions; bucket by lane progress if waves grow.
  for (let i = 0; i < units.length; i++) {
    for (let j = i + 1; j < units.length; j++) {
      const a = units[i]!;
      const b = units[j]!;
      // Not across teams: at equal offsets the pair has no mirrored side to part to.
      if (a.lane !== b.lane || a.team !== b.team) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      // Cheap reject first: nearly every pair is far apart.
      if (dx * dx + dy * dy >= (MINION_RADIUS * 2) ** 2) continue;
      const overlap = MINION_RADIUS * 2 - Math.hypot(dx, dy);
      const side = b.off < a.off ? -overlap / 2 : overlap / 2;
      push[i]! -= side;
      push[j]! += side;
    }
  }
  units.forEach((m, i) => {
    if (push[i] === 0) return;
    const step = Math.max(-MINION_PUSH, Math.min(MINION_PUSH, push[i]!));
    const off = Math.max(-LANE_HALF_WIDTH, Math.min(LANE_HALF_WIDTH, m.off + step));
    const p = laneOffsetPoint(m.lane, m.s, off);
    if (!isWalkable(p.x, p.y)) return;
    m.off = off;
    m.x = p.x;
    m.y = p.y;
  });
}

export function separateUnits(state: MobaState): void {
  separateChampions(state);
  separateMinions(state);
}
