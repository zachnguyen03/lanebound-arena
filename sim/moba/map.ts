import { MAP_SOURCE } from "./map/source.js";
import type { CampArchetype, CampSide, Lane, MobaTeam } from "./types.js";

export const MOBA_MAP = {
  width: MAP_SOURCE.width,
  height: MAP_SOURCE.height,
  fountainRadius: 6.4,
} as const;

export const FOUNTAIN: Record<MobaTeam, { x: number; y: number }> = MAP_SOURCE.fountains;

export const NEXUS_POS: Record<MobaTeam, { x: number; y: number }> = MAP_SOURCE.nexus;

export interface CampMapDef {
  id: string;
  name: string;
  kind: "camp" | "objective";
  archetype: CampArchetype;
  side: CampSide;
  x: number;
  y: number;
}

function camp(id: string, name: string, kind: CampMapDef["kind"], archetype: CampArchetype, side: CampSide): CampMapDef {
  const { x, y } = MAP_SOURCE.camps.find((c) => c.id === id)!;
  return { id, name, kind, archetype, side, x, y };
}

/**
 * Neutral jungle camps (three per side half) and river objectives, placed by the
 * traced map. Red camps mirror blue ones; objectives sit on the mirror line.
 */
export const MAP_CAMPS: readonly CampMapDef[] = [
  camp("camp:azure_sentinel", "Azure Sentinel", "camp", "buff", "blue"),
  camp("camp:tide_wolves", "Tide Wolves", "camp", "minor", "blue"),
  camp("camp:reef_raptors", "Reef Raptors", "camp", "minor", "blue"),
  camp("camp:ember_warden", "Ember Warden", "camp", "buff", "red"),
  camp("camp:cinder_wolves", "Cinder Wolves", "camp", "minor", "red"),
  camp("camp:ash_raptors", "Ash Raptors", "camp", "minor", "red"),
  camp("objective:tide_serpent", "Tide Serpent", "objective", "serpent", "river"),
  camp("objective:abyssal_leviathan", "Abyssal Leviathan", "objective", "leviathan", "river"),
];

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

function laneStructures(): MobaMapDef["structures"] {
  const out: MobaMapDef["structures"] = [];
  const base = { x: 0, y: 0 };
  for (const team of ["blue", "red"] as const) {
    for (const lane of ["top", "mid", "bot"] as const) {
      for (const tier of ["inner", "outer"] as const) {
        const { s } = MAP_SOURCE.towers.find((t) => t.team === team && t.lane === lane && t.tier === tier)!;
        const hp = (lane === "mid" ? 2550 : 2450) + (tier === "inner" ? 400 : 0);
        out.push({ id: `${team}:${lane}:${tier}`, team, structureKind: "tower", lane, tier, s, hp, ...base });
      }
    }
  }
  for (const { team, lane, s } of MAP_SOURCE.inhibitors) {
    out.push({ id: `${team}:${lane}:inhibitor`, team, structureKind: "inhibitor", lane, tier: null, s, hp: 2200, ...base });
  }
  return out;
}

/** Three-lane folded-square map. Paths run blue -> red; red advances toward decreasing lane progress. */
export const MAP_DEF: MobaMapDef = {
  width: MOBA_MAP.width,
  height: MOBA_MAP.height,
  lanes: MAP_SOURCE.lanes,
  structures: [
    ...laneStructures(),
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

/** A point `off` units beside the lane at progress s: where a minion stands. */
export function laneOffsetPoint(lane: Lane, s: number, off: number): { x: number; y: number } {
  const p = lanePoint(lane, s);
  const d = laneDir(lane, s);
  return { x: p.x - d.y * off, y: p.y + d.x * off };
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
