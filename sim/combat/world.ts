/**
 * Mode-neutral CombatWorld adapter contract + shared pilot shape planner.
 *
 * Arena and MOBA implement CombatWorld over their own state types. Pilot kit
 * abilities (the shape-only kits listed below) resolve their aim direction,
 * range/obstacle truncation and hit selection through the shared
 * planPilotShape() function, while each world keeps its own damage, status and
 * event pipeline. This gives one migration seam for the remaining kit scripts
 * without altering either mode's combat rules.
 */
import type { AbilityDef } from "../../data/champions/kits.js";
import type { Team } from "../types.js";

export type CombatSkill = "Q" | "W" | "R";

/**
 * Shapes whose hit selection is fully described by the shared planner.
 * Single-unit selections (target / ally_target / self / self_dash / streak)
 * stay on each mode's dedicated cast script because their "shape" is a unit
 * reference or a dash, not an area query.
 */
export type PilotShape =
  | "line"
  | "cone"
  | "cone_target"
  | "circle_point"
  | "circle_target"
  | "circle_self"
  | "circle_ally";

export interface WorldActorPoint {
  x: number;
  y: number;
  alive: boolean;
  team: Team;
}

export interface WorldOffense {
  atk: number;
  pow: number;
  level: number;
}

export interface PilotCastRequest {
  actorId: string;
  skill: CombatSkill;
  aimX: number;
  aimY: number;
  targetId?: string | null;
}

export interface PilotShapePlan {
  shape: PilotShape;
  /** Unit ids in the world's deterministic query order. */
  ids: string[];
  /**
   * Arena primary semantics: first line hit, the selected primary for
   * cone_target / circle_target / circle_ally, null for cone / circle_point /
   * circle_self.
   */
  primaryId: string | null;
  /** Resolved ground target (after range clamp + world-specific sanctuary/land clipping). */
  landX: number;
  landY: number;
  nx: number;
  ny: number;
}

/** A world view over whichever simulation state is running. */
export interface CombatWorld {
  readonly mode: "arena" | "moba";
  getPosition(actorId: string): WorldActorPoint | null;
  getOffense(actorId: string): WorldOffense | null;
  getAbility(actorId: string, skill: CombatSkill): AbilityDef | null;
  /** Truncate a line by world-specific line blockers (e.g. arena reed curtains). */
  lineLength(actorId: string, nx: number, ny: number, length: number): number;
  queryLine(actorId: string, nx: number, ny: number, length: number, width: number, pierce: "all" | "first"): string[];
  queryCone(actorId: string, nx: number, ny: number, range: number, angleDeg: number): string[];
  /** Range-clamp a ground-target point for this world. */
  clampAim(actorId: string, aimX: number, aimY: number, range: number): { x: number; y: number };
  /** World-specific landing correction (e.g. arena sanctuary clipping). */
  resolveLand(actorId: string, x: number, y: number, radius: number): { x: number; y: number };
  /** Units selected by a circle around a ground point (enemies, or everyone when hitAllies). */
  queryCircle(actorId: string, x: number, y: number, radius: number, hitAllies: boolean): string[];
  /** Living units on the actor's team inside a circle (circle_ally; no sanctuary clipping). */
  queryCircleAllies(actorId: string, x: number, y: number, radius: number): string[];
  /**
   * World rule for forcing a targeted primary into a circle_target hit set.
   * Arena refuses a target standing in its own sanctuary; MOBA has no sanctuary.
   */
  canIncludePrimary(actorId: string): boolean;
}

/**
 * Pilot migration set: authored kits whose hit collection is exactly the
 * generic shape query (no bespoke hit-set rewrite). Marks, combos, dashes,
 * projectiles and delayed lands still resolve in each mode's own script after
 * the shared plan; shapes that select a single unit or dash stay dedicated.
 */
export const PILOT_KIT_ABILITIES: Record<string, Partial<Record<CombatSkill, true>>> = {
  brannoch: { Q: true, R: true },
  calder: { Q: true, R: true },
  corvan: { Q: true },
  fenwick: { Q: true, R: true },
  garrow: { Q: true, W: true },
  helvar: { Q: true, W: true, R: true },
  hobb: { Q: true, W: true },
  huntress: { Q: true, R: true },
  isra: { Q: true, R: true },
  ivo: { Q: true },
  kerrig: { Q: true, W: true },
  maelis: { Q: true, R: true },
  mirren: { Q: true },
  mott: { W: true },
  ostra: { Q: true, R: true },
  pell: { Q: true },
  quill: { W: true },
  rhedan: { Q: true, W: true },
  saelo: { Q: true, R: true },
  sedge: { Q: true, W: true, R: true },
  tarq: { Q: true },
  tavi: { W: true, R: true },
  teodric: { R: true },
  tolle: { Q: true, R: true },
  torun: { Q: true, W: true, R: true },
  vashti: { Q: true },
  ves: { Q: true, R: true },
  wenna: { Q: true, R: true },
  yarrow: { Q: true },
  ysol: { W: true },
};

export function isPilotKitAbility(champ: string, skill: CombatSkill): boolean {
  return PILOT_KIT_ABILITIES[champ]?.[skill] === true;
}

/**
 * Migration rollout switch for Arena. Defaults to the shared CombatWorld pilot
 * plan; tests flip it off to compare full-match events/digests against the
 * legacy collectHits path, then restore it. Never toggled during a simulation.
 */
let arenaPilotWorldEnabled = true;
export function setArenaPilotWorldEnabled(enabled: boolean): void {
  arenaPilotWorldEnabled = enabled;
}
export function isArenaPilotWorldEnabled(): boolean {
  return arenaPilotWorldEnabled;
}

export function isPilotShape(shape: string): shape is PilotShape {
  switch (shape) {
    case "line":
    case "cone":
    case "cone_target":
    case "circle_point":
    case "circle_target":
    case "circle_self":
    case "circle_ally":
      return true;
    default:
      return false;
  }
}

/**
 * Shared pilot shape planner. The algorithm (aim direction, default angle,
 * line width/pierce, range clamp, circle center/landing, primary semantics) is
 * identical across modes; each CombatWorld only answers world-specific spatial
 * queries. Mirrors Arena's legacy collectHits() shape branches exactly.
 */
export function planPilotShape(world: CombatWorld, req: PilotCastRequest): PilotShapePlan | null {
  const source = world.getPosition(req.actorId);
  if (!source) return null;
  const ab = world.getAbility(req.actorId, req.skill);
  if (!ab || !isPilotShape(ab.shape)) return null;
  const target = req.targetId ? world.getPosition(req.targetId) : null;
  const targetId = req.targetId ?? null;

  // Aim direction: a target at the caster's own position disambiguates a
  // zero-length aim vector (same fallback as collectHits / aimDir).
  let tx = req.aimX;
  let ty = req.aimY;
  if (target && tx === source.x && ty === source.y) {
    tx = target.x;
    ty = target.y;
  }
  const dx = tx - source.x;
  const dy = ty - source.y;
  const len = Math.hypot(dx, dy);
  const nx = len < 1e-12 ? 1 : dx / len;
  const ny = len < 1e-12 ? 0 : dy / len;

  if (ab.shape === "line") {
    const authored = ab.length ?? ab.range;
    const length = Math.min(authored, world.lineLength(req.actorId, nx, ny, authored));
    const width = ab.width ?? 0.5;
    const pierce = ab.pierce ?? "all";
    const ids = world.queryLine(req.actorId, nx, ny, length, width, pierce);
    return { shape: "line", ids, primaryId: ids[0] ?? null, landX: req.aimX, landY: req.aimY, nx, ny };
  }

  if (ab.shape === "cone") {
    const ids = world.queryCone(req.actorId, nx, ny, ab.range, ab.angle_deg ?? 60);
    return { shape: "cone", ids, primaryId: null, landX: req.aimX, landY: req.aimY, nx, ny };
  }

  if (ab.shape === "cone_target") {
    if (!target) {
      return { shape: "cone_target", ids: [], primaryId: null, landX: req.aimX, landY: req.aimY, nx, ny };
    }
    const tdx = target.x - source.x;
    const tdy = target.y - source.y;
    const tlen = Math.hypot(tdx, tdy);
    const ax = tlen > 1e-12 ? tdx / tlen : 1;
    const ay = tlen > 1e-12 ? tdy / tlen : 0;
    const ids = world.queryCone(req.actorId, ax, ay, ab.range, ab.angle_deg ?? 70);
    return { shape: "cone_target", ids, primaryId: targetId, landX: target.x, landY: target.y, nx: ax, ny: ay };
  }

  if (ab.shape === "circle_point") {
    const clamped = world.clampAim(req.actorId, req.aimX, req.aimY, ab.range);
    const land = world.resolveLand(req.actorId, clamped.x, clamped.y, ab.radius ?? 0);
    const ids = world.queryCircle(req.actorId, land.x, land.y, ab.radius ?? 0, ab.hits_allies === true);
    return { shape: "circle_point", ids, primaryId: null, landX: land.x, landY: land.y, nx, ny };
  }

  if (ab.shape === "circle_target") {
    if (!target) {
      return { shape: "circle_target", ids: [], primaryId: null, landX: req.aimX, landY: req.aimY, nx, ny };
    }
    const ids = world.queryCircle(req.actorId, target.x, target.y, ab.radius ?? 0, false);
    if (
      targetId &&
      !ids.includes(targetId) &&
      target.alive &&
      target.team !== source.team &&
      world.canIncludePrimary(targetId)
    ) {
      // Primary always in set if still valid (body may sit outside authored r).
      ids.unshift(targetId);
    }
    return { shape: "circle_target", ids, primaryId: targetId, landX: target.x, landY: target.y, nx, ny };
  }

  if (ab.shape === "circle_self") {
    const radius = ab.radius ?? ab.range;
    const ids = world.queryCircle(req.actorId, source.x, source.y, radius, false);
    return { shape: "circle_self", ids, primaryId: null, landX: source.x, landY: source.y, nx, ny };
  }

  // circle_ally
  if (!target) {
    return { shape: "circle_ally", ids: [], primaryId: null, landX: req.aimX, landY: req.aimY, nx, ny };
  }
  const ids = world.queryCircleAllies(req.actorId, target.x, target.y, ab.radius ?? 0);
  if (targetId && !ids.includes(targetId)) {
    // collectHits unshifts the chosen ally even if it died during the windup.
    ids.unshift(targetId);
  }
  return { shape: "circle_ally", ids, primaryId: targetId, landX: target.x, landY: target.y, nx, ny };
}
