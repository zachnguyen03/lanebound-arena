import { closestLanePoint, lanePoint, MOBA_MAP, NEXUS_POS } from "../map.js";
import { enemyOf } from "../rules.js";
import { LANES, type Lane, type MobaState, type MobaTeam } from "../types.js";

export type AnchorKind = "farm" | "push" | "defend" | "split" | "gank" | "group";

export interface Anchor {
  x: number;
  y: number;
  s: number;
}

function tower(state: MobaState, team: MobaTeam, lane: Lane, tier: "outer" | "inner") {
  return state.structures.find((s) => s.team === team && s.lane === lane && s.tier === tier && s.alive) ?? null;
}

/**
 * Where a team wants a hero in a lane for a job. The anchor is the intent, not
 * a path: job execution and the micro layer decide when to step back or fight.
 */
export function laneAnchor(state: MobaState, team: MobaTeam, lane: Lane, kind: AnchorKind): Anchor {
  const enemy = enemyOf(team);
  if (kind === "defend") {
    const outer = tower(state, team, lane, "outer");
    const inner = tower(state, team, lane, "inner");
    const t = outer ?? inner;
    if (t) return { x: t.x, y: t.y, s: t.s };
    const n = NEXUS_POS[team];
    return { x: n.x, y: n.y, s: team === "blue" ? 0.08 : 0.92 };
  }
  if (kind === "push" || kind === "split") {
    const outer = tower(state, enemy, lane, "outer");
    const inner = tower(state, enemy, lane, "inner");
    const t = outer ?? inner;
    if (t) {
      const s = t.s + (team === "blue" ? -0.045 : 0.045);
      const p = lanePoint(lane, s);
      return { ...p, s };
    }
    const n = NEXUS_POS[enemy];
    return { x: n.x, y: n.y, s: team === "blue" ? 0.93 : 0.07 };
  }
  if (kind === "gank") {
    // Aim at the enemy hero currently in the lane; otherwise at the lane's midpoint.
    const enemies = state.champions
      .filter((c) => c.alive && c.team === enemy)
      .map((c) => ({ c, info: closestLanePoint(c.x, c.y) }))
      .filter((v) => v.info.lane === lane)
      .sort((a, b) => a.c.hp / a.c.maxHp - b.c.hp / b.c.maxHp || (a.c.id < b.c.id ? -1 : 1));
    const target = enemies[0];
    if (target) {
      const proj = closestLanePoint(target.c.x, target.c.y);
      const s = proj.s + (team === "blue" ? -0.02 : 0.02);
      const p = lanePoint(lane, s);
      return { ...p, s };
    }
    const p = lanePoint(lane, 0.5);
    return { ...p, s: 0.5 };
  }
  // farm: stand behind our current wave; with no wave, hold at our outermost tower.
  const ownMinions = state.minions.filter((m) => m.alive && m.lane === lane && m.team === team);
  if (ownMinions.length > 0) {
    const front = team === "blue" ? Math.max(...ownMinions.map((m) => m.s)) : Math.min(...ownMinions.map((m) => m.s));
    const s = Math.max(0.04, Math.min(0.96, front + (team === "blue" ? -0.025 : 0.025)));
    const p = lanePoint(lane, s);
    return { ...p, s };
  }
  return laneAnchor(state, team, lane, "defend");
}

export function teamCentroid(state: MobaState, team: MobaTeam): { x: number; y: number } {
  const alive = state.champions.filter((c) => c.alive && c.team === team);
  if (alive.length === 0) return NEXUS_POS[team];
  let x = 0;
  let y = 0;
  for (const c of alive) {
    x += c.x;
    y += c.y;
  }
  return { x: x / alive.length, y: y / alive.length };
}

/** Mid/late rally point: near the most advanced friendly wave toward an enemy objective. */
export function groupAnchor(state: MobaState, team: MobaTeam): { x: number; y: number } {
  const enemy = enemyOf(team);
  const enemyNexus = state.structures.find((s) => s.team === enemy && s.structureKind === "nexus");
  if (enemyNexus?.exposed) return { x: enemyNexus.x, y: enemyNexus.y };
  let best: { x: number; y: number; progress: number } | null = null;
  for (const lane of LANES) {
    const target = tower(state, enemy, lane, "outer") ?? tower(state, enemy, lane, "inner");
    if (!target) continue;
    const s = target.s + (team === "blue" ? -0.08 : 0.08);
    const p = lanePoint(lane, s);
    const progress = team === "blue" ? s : 1 - s;
    if (!best || progress > best.progress) best = { x: p.x, y: p.y, progress };
  }
  if (best) return { x: best.x, y: best.y };
  return { x: enemyNexus?.x ?? MOBA_MAP.width / 2, y: enemyNexus?.y ?? MOBA_MAP.height / 2 };
}
