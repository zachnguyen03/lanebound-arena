import type { CampArchetype, CampSide, Lane, MobaTeam } from "./types.js";

/**
 * Map geometry scale. The playable world is 64×64 (×4/3 of the original
 * 48×48 layout) so champion footprints read at ~2.3% of map width instead of
 * 3.1%. Entities (champions, towers, ability ranges) stay unit-sized; only
 * map geometry is scaled here.
 */
export const WORLD_SCALE = 4 / 3;
const S = (n: number): number => n * WORLD_SCALE;

export const MOBA_MAP = {
  width: 64,
  height: 64,
  fountainRadius: S(4.8),
} as const;

export const FOUNTAIN: Record<MobaTeam, { x: number; y: number }> = {
  blue: { x: S(4.5), y: S(43.5) },
  red: { x: S(43.5), y: S(4.5) },
};

export const NEXUS_POS: Record<MobaTeam, { x: number; y: number }> = {
  blue: { x: S(8), y: S(40) },
  red: { x: S(40), y: S(8) },
};

export interface CampMapDef {
  id: string;
  name: string;
  kind: "camp" | "objective";
  archetype: CampArchetype;
  side: CampSide;
  x: number;
  y: number;
}

/**
 * Neutral jungle camps (three per side half) and river objectives. Sites are
 * off the lane centerlines, outside terrain obstacles and clear of both bases;
 * blue/red sites are point-symmetric about the map center (32, 32).
 */
export const MAP_CAMPS: readonly CampMapDef[] = [
  { id: "camp:azure_sentinel", name: "Azure Sentinel", kind: "camp", archetype: "buff", side: "blue", x: S(12), y: S(27) },
  { id: "camp:tide_wolves", name: "Tide Wolves", kind: "camp", archetype: "minor", side: "blue", x: S(18), y: S(36) },
  { id: "camp:reef_raptors", name: "Reef Raptors", kind: "camp", archetype: "minor", side: "blue", x: S(22), y: S(32) },
  { id: "camp:ember_warden", name: "Ember Warden", kind: "camp", archetype: "buff", side: "red", x: S(36), y: S(21) },
  { id: "camp:cinder_wolves", name: "Cinder Wolves", kind: "camp", archetype: "minor", side: "red", x: S(30), y: S(12) },
  { id: "camp:ash_raptors", name: "Ash Raptors", kind: "camp", archetype: "minor", side: "red", x: S(26), y: S(16) },
  { id: "objective:tide_serpent", name: "Tide Serpent", kind: "objective", archetype: "serpent", side: "river", x: S(17.5), y: S(17.5) },
  { id: "objective:abyssal_leviathan", name: "Abyssal Leviathan", kind: "objective", archetype: "leviathan", side: "river", x: S(30.5), y: S(30.5) },
] as const;

export interface MobaMapDef {
  width: number;
  height: number;
  lanes: Record<Lane, Array<{ x: number; y: number }>>;
  structures: Array<{
    id: string;
    team: MobaTeam;
    structureKind: "tower" | "nexus" | "inhibitor";
    lane: Lane | null;
    tier: "outer" | "inner" | null;
    s: number;
    x: number;
    y: number;
    hp: number;
  }>;
  camps: readonly CampMapDef[];
}

/**
 * Three-lane folded-square map. Paths are authored blue -> red; red advances
 * toward decreasing lane progress. Top and bot are mirror-symmetric about the
 * blue-red diagonal.
 */
export const MAP_DEF: MobaMapDef = {
  width: MOBA_MAP.width,
  height: MOBA_MAP.height,
  lanes: {
    top: [
      { x: S(8), y: S(40) },
      { x: S(5), y: S(32) },
      { x: S(4), y: S(20) },
      { x: S(4), y: S(8) },
      { x: S(10), y: S(4) },
      { x: S(24), y: S(4) },
      { x: S(38), y: S(4) },
      { x: S(40), y: S(8) },
    ],
    mid: [
      { x: S(8), y: S(40) },
      { x: S(16), y: S(32) },
      { x: S(24), y: S(24) },
      { x: S(32), y: S(16) },
      { x: S(40), y: S(8) },
    ],
    bot: [
      { x: S(8), y: S(40) },
      { x: S(16), y: S(43) },
      { x: S(28), y: S(44) },
      { x: S(40), y: S(44) },
      { x: S(44), y: S(38) },
      { x: S(44), y: S(24) },
      { x: S(44), y: S(10) },
      { x: S(40), y: S(8) },
    ],
  },
  structures: [
    // Blue: inner sits closer to base; outer is the first tower attackers meet.
    { id: "blue:top:inner", team: "blue", structureKind: "tower", lane: "top", tier: "inner", s: 0.18, x: 0, y: 0, hp: 2850 },
    { id: "blue:top:outer", team: "blue", structureKind: "tower", lane: "top", tier: "outer", s: 0.36, x: 0, y: 0, hp: 2450 },
    { id: "blue:mid:inner", team: "blue", structureKind: "tower", lane: "mid", tier: "inner", s: 0.18, x: 0, y: 0, hp: 2950 },
    { id: "blue:mid:outer", team: "blue", structureKind: "tower", lane: "mid", tier: "outer", s: 0.36, x: 0, y: 0, hp: 2550 },
    { id: "blue:bot:inner", team: "blue", structureKind: "tower", lane: "bot", tier: "inner", s: 0.18, x: 0, y: 0, hp: 2850 },
    { id: "blue:bot:outer", team: "blue", structureKind: "tower", lane: "bot", tier: "outer", s: 0.36, x: 0, y: 0, hp: 2450 },
    { id: "red:top:inner", team: "red", structureKind: "tower", lane: "top", tier: "inner", s: 0.794, x: 0, y: 0, hp: 2850 },
    { id: "red:top:outer", team: "red", structureKind: "tower", lane: "top", tier: "outer", s: 0.614, x: 0, y: 0, hp: 2450 },
    { id: "red:mid:inner", team: "red", structureKind: "tower", lane: "mid", tier: "inner", s: 0.794, x: 0, y: 0, hp: 2950 },
    { id: "red:mid:outer", team: "red", structureKind: "tower", lane: "mid", tier: "outer", s: 0.614, x: 0, y: 0, hp: 2550 },
    { id: "red:bot:inner", team: "red", structureKind: "tower", lane: "bot", tier: "inner", s: 0.794, x: 0, y: 0, hp: 2850 },
    { id: "red:bot:outer", team: "red", structureKind: "tower", lane: "bot", tier: "outer", s: 0.614, x: 0, y: 0, hp: 2450 },
    { id: "blue:top:inhibitor", team: "blue", structureKind: "inhibitor", lane: "top", tier: null, s: 0.09, x: 0, y: 0, hp: 2200 },
    { id: "blue:mid:inhibitor", team: "blue", structureKind: "inhibitor", lane: "mid", tier: null, s: 0.09, x: 0, y: 0, hp: 2200 },
    { id: "blue:bot:inhibitor", team: "blue", structureKind: "inhibitor", lane: "bot", tier: null, s: 0.09, x: 0, y: 0, hp: 2200 },
    { id: "red:top:inhibitor", team: "red", structureKind: "inhibitor", lane: "top", tier: null, s: 0.91, x: 0, y: 0, hp: 2200 },
    { id: "red:mid:inhibitor", team: "red", structureKind: "inhibitor", lane: "mid", tier: null, s: 0.91, x: 0, y: 0, hp: 2200 },
    { id: "red:bot:inhibitor", team: "red", structureKind: "inhibitor", lane: "bot", tier: null, s: 0.91, x: 0, y: 0, hp: 2200 },
    { id: "blue:nexus", team: "blue", structureKind: "nexus", lane: null, tier: null, s: 0, x: NEXUS_POS.blue.x, y: NEXUS_POS.blue.y, hp: 3800 },
    { id: "red:nexus", team: "red", structureKind: "nexus", lane: null, tier: null, s: 1, x: NEXUS_POS.red.x, y: NEXUS_POS.red.y, hp: 3800 },
  ],
  camps: MAP_CAMPS,
};

const LENGTH_CACHE: Record<Lane, number[]> = {} as Record<Lane, number[]>;

function segmentLengths(lane: Lane): number[] {
  const cached = LENGTH_CACHE[lane];
  if (cached) return cached;
  const pts = MAP_DEF.lanes[lane];
  const out: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    out.push((out[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  LENGTH_CACHE[lane] = out;
  return out;
}

export function laneLength(lane: Lane): number {
  const ls = segmentLengths(lane);
  return ls[ls.length - 1]!;
}

/** Point on lane at progress s in [0,1] (blue nexus -> red nexus). */
export function lanePoint(lane: Lane, s: number): { x: number; y: number } {
  const pts = MAP_DEF.lanes[lane];
  const ls = segmentLengths(lane);
  const total = ls[ls.length - 1]!;
  const target = Math.max(0, Math.min(1, s)) * total;
  for (let i = 1; i < pts.length; i++) {
    if (target <= ls[i]! + 1e-9) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const seg = ls[i]! - ls[i - 1]!;
      const u = seg <= 1e-9 ? 0 : (target - ls[i - 1]!) / seg;
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    }
  }
  const last = pts[pts.length - 1]!;
  return { x: last.x, y: last.y };
}

/** Unit tangent along the lane at progress s, pointing blue -> red. */
export function laneDir(lane: Lane, s: number): { x: number; y: number } {
  const p0 = lanePoint(lane, Math.max(0, s - 0.01));
  const p1 = lanePoint(lane, Math.min(1, s + 0.01));
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d };
}

/** Closest lane projection: progress s + distance from the lane centerline. */
export function projectToLane(lane: Lane, x: number, y: number): { s: number; dist: number; px: number; py: number } {
  const pts = MAP_DEF.lanes[lane];
  const ls = segmentLengths(lane);
  const total = ls[ls.length - 1]!;
  let best = { s: 0, dist: Infinity, px: pts[0]!.x, py: pts[0]!.y };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 <= 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const dist = Math.hypot(x - px, y - py);
    if (dist < best.dist - 1e-9) {
      const s = (ls[i - 1]! + Math.sqrt(len2) * t) / total;
      best = { s, dist, px, py };
    }
  }
  return best;
}

export function closestLanePoint(x: number, y: number): { lane: Lane; s: number; dist: number; x: number; y: number } {
  let best: { lane: Lane; s: number; dist: number; x: number; y: number } | null = null;
  for (const lane of ["top", "mid", "bot"] as const) {
    const p = projectToLane(lane, x, y);
    if (!best || p.dist < best.dist - 1e-9) best = { lane, s: p.s, dist: p.dist, x: p.px, y: p.py };
  }
  return best!;
}

export function inFountain(team: MobaTeam, x: number, y: number): boolean {
  const f = FOUNTAIN[team];
  return Math.hypot(x - f.x, y - f.y) <= MOBA_MAP.fountainRadius;
}

/** Distances from each team's nexus to a point, used for pressure and close-out UI. */
export function distToNexus(team: MobaTeam, x: number, y: number): number {
  const n = NEXUS_POS[team];
  return Math.hypot(x - n.x, y - n.y);
}

export function clampToMap(x: number, y: number): { x: number; y: number } {
  return { x: Math.max(1, Math.min(MOBA_MAP.width - 1, x)), y: Math.max(1, Math.min(MOBA_MAP.height - 1, y)) };
}

/** Resolve authored structure coordinates lazily from lane points. */
export function structurePositions(): MobaMapDef["structures"] {
  return MAP_DEF.structures.map((s) => {
    if (s.structureKind === "nexus") return { ...s, x: NEXUS_POS[s.team].x, y: NEXUS_POS[s.team].y };
    const p = lanePoint(s.lane!, s.s);
    return { ...s, x: p.x, y: p.y };
  });
}

export interface MobaMapSummary {
  laneLengths: Record<Lane, number>;
  structures: Array<{ id: string; team: MobaTeam; x: number; y: number; kind: "tower" | "nexus" | "inhibitor" }>;
  fountains: Record<MobaTeam, { x: number; y: number }>;
  camps: Array<{ id: string; name: string; kind: "camp" | "objective"; archetype: CampArchetype; side: CampSide; x: number; y: number }>;
}

export function mapSummary(): MobaMapSummary {
  return {
    laneLengths: { top: laneLength("top"), mid: laneLength("mid"), bot: laneLength("bot") },
    structures: structurePositions().map((s) => ({ id: s.id, team: s.team, x: s.x, y: s.y, kind: s.structureKind })),
    fountains: FOUNTAIN,
    camps: MAP_DEF.camps.map((c) => ({ id: c.id, name: c.name, kind: c.kind, archetype: c.archetype, side: c.side, x: c.x, y: c.y })),
  };
}
