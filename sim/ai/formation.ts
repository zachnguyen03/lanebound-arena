/**
 * exp/teamfight-dynamics formation (not build spec). Reshapes a fight waypoint:
 * the backline does not walk past its front line, divers swing wide to flank.
 * Off unless MatchConfig.teamfight.formation.
 */
import { CHAMPIONS } from "../../data/champions/defs.js";
import { activeBlueprint, activeSlotOrder, type SpacingPolicy } from "../strategy.js";
import type { MatchState, UnitState } from "../types.js";
import { isDiver, isFrontline } from "./target.js";

/** Backliners stay this far (tiles) behind their front line. */
const BACK_GAP = 1.5;
/** Front-liners farther than this (tiles) from the backliner are ignored. */
const FRONT_NEAR = 8;
/** Divers flank when the target is farther than this (tiles). */
const FLANK_FROM = 4;
/** Flank lane offset (tiles) from the target's row. */
const FLANK_Y = 3;

const FIGHT_INTENTS = new Set(["Chase", "Approach", "Engage"]);
/** Round 3 `lanes`: row gap (tiles) between backliners. */
const LANE_GAP = 1.5;
const SLOT_ORDER = ["top", "jungle", "mid", "adc", "support"];

const LANE_GAP_BY_SPACING: Record<SpacingPolicy, number> = {
  tight: 0.75,
  balanced: 1.4,
  wide: 2.4,
};

const BACK_GAP_BY_SPACING: Record<SpacingPolicy, number> = {
  tight: 1.0,
  balanced: 1.5,
  wide: 2.0,
};

function isEffectiveBackliner(state: MatchState, u: UnitState, useBp: boolean): boolean {
  if (!useBp) return isBackliner(u);
  const pos = activeSlotOrder(state, u)?.position ?? "auto";
  if (pos === "backline_safe" || pos === "backline_aggro") return true;
  if (pos === "auto") return isBackliner(u);
  return false;
}

function isEffectiveFrontline(state: MatchState, u: UnitState, useBp: boolean): boolean {
  if (!useBp) return isFrontline(u);
  const pos = activeSlotOrder(state, u)?.position ?? "auto";
  if (pos === "frontline") return true;
  if (pos === "auto") return isFrontline(u);
  return false;
}

/** Backliner's row offset: centred spread over the team's living backliners, by slot. */
function laneOffset(state: MatchState, u: UnitState, gap = LANE_GAP, useBp = false): number {
  const back = state.units
    .filter((a) => a.alive && a.team === u.team && isEffectiveBackliner(state, a, useBp))
    .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));
  const k = back.findIndex((a) => a.id === u.id);
  return k < 0 ? 0 : (k - (back.length - 1) / 2) * gap;
}

export function isBackliner(u: UnitState): boolean {
  const c = CHAMPIONS[u.champ]?.class ?? "Fighter";
  return (c === "Marksman" || c === "Mage" || c === "Enchanter") && !isDiver(u);
}

function capBehindFrontline(
  state: MatchState,
  u: UnitState,
  waypoint: { x: number; y: number },
  gap: number,
  useBp: boolean,
): { x: number; y: number } {
  const dir = u.team === "blue" ? 1 : -1;
  // Only front-liners actually with this backliner count (a respawned tank at
  // base must not drag the carry home).
  const front = state.units.filter(
    (a) =>
      a.alive &&
      a.id !== u.id &&
      a.team === u.team &&
      isEffectiveFrontline(state, a, useBp) &&
      Math.hypot(a.x - u.x, a.y - u.y) <= FRONT_NEAR,
  );
  if (front.length === 0) return waypoint;
  // Lead body = the front-liner furthest toward the enemy.
  let lead = front[0]!.x;
  for (const a of front) if (a.x * dir > lead * dir) lead = a.x;
  // Hold in place at worst; formation never walks a backliner backward.
  let cap = lead - dir * gap;
  if (cap * dir < u.x * dir) cap = u.x;
  if (waypoint.x * dir > cap * dir) return { x: cap, y: waypoint.y };
  return waypoint;
}

export function shapeFormation(
  state: MatchState,
  u: UnitState,
  intent: string,
  waypoint: { x: number; y: number } | null,
): { x: number; y: number } | null {
  if (!waypoint) return waypoint;

  const bp = activeBlueprint(state, u.team);
  if (bp) {
    const order = activeSlotOrder(state, u);
    const pos = order?.position ?? "auto";
    const laneGap = LANE_GAP_BY_SPACING[bp.spacing];
    const backGap = BACK_GAP_BY_SPACING[bp.spacing];

    // Bodyguard tether applies on FIGHT_INTENTS and Kite (never during Peel).
    if (pos === "bodyguard" && (FIGHT_INTENTS.has(intent) || intent === "Kite")) {
      const guardedSlot = order?.bodyguard_slot ?? "adc";
      const ally = state.units.find(
        (a) => a.alive && a.team === u.team && a.id !== u.id && a.slot === guardedSlot,
      );
      if (ally) {
        const dx = waypoint.x - ally.x;
        const dy = waypoint.y - ally.y;
        const d = Math.hypot(dx, dy);
        if (d > 2.8) {
          return {
            x: Math.min(23.5, Math.max(0.5, ally.x + (dx / d) * 2.8)),
            y: Math.min(14.5, Math.max(0.5, ally.y + (dy / d) * 2.8)),
          };
        }
      }
      return waypoint;
    }

    if (!FIGHT_INTENTS.has(intent)) return waypoint;

    // Backline lane spread
    if (pos === "backline_safe" || pos === "backline_aggro" || (pos === "auto" && isBackliner(u))) {
      waypoint = {
        x: waypoint.x,
        y: Math.min(15, Math.max(1, waypoint.y + laneOffset(state, u, laneGap, true))),
      };
    }

    if (pos === "frontline") {
      return waypoint;
    }
    if (pos === "flank_north") {
      if (Math.hypot(waypoint.x - u.x, waypoint.y - u.y) > 3.5) {
        return { x: waypoint.x, y: Math.min(14, Math.max(1, waypoint.y - 3.5)) };
      }
      return waypoint;
    }
    if (pos === "flank_south") {
      if (Math.hypot(waypoint.x - u.x, waypoint.y - u.y) > 3.5) {
        return { x: waypoint.x, y: Math.min(14, Math.max(1, waypoint.y + 3.5)) };
      }
      return waypoint;
    }
    if (pos === "backline_safe") {
      return capBehindFrontline(state, u, waypoint, backGap + 0.6, true);
    }
    if (pos === "backline_aggro") {
      return capBehindFrontline(state, u, waypoint, 0.5, true);
    }
    // pos === "auto": fall back to class-based behavior using blueprint backGap
    if (isBackliner(u)) {
      return capBehindFrontline(state, u, waypoint, backGap, true);
    }
    if (isDiver(u)) {
      const dx = waypoint.x - u.x;
      const dy = waypoint.y - u.y;
      if (Math.sqrt(dx * dx + dy * dy) <= FLANK_FROM) return waypoint;
      const side = u.y >= waypoint.y ? 1 : -1;
      const y = Math.min(15, Math.max(1, waypoint.y + side * FLANK_Y));
      return { x: waypoint.x, y };
    }
    return waypoint;
  }

  const tf = state.config?.teamfight;
  if (!(tf?.formation || tf?.lanes) || !FIGHT_INTENTS.has(intent)) return waypoint;
  if (tf.lanes && isBackliner(u)) {
    waypoint = { x: waypoint.x, y: Math.min(15, Math.max(1, waypoint.y + laneOffset(state, u))) };
  }
  if (!tf.formation) return waypoint;
  if (isBackliner(u)) {
    return capBehindFrontline(state, u, waypoint, BACK_GAP, false);
  }
  if (isDiver(u)) {
    const dx = waypoint.x - u.x;
    const dy = waypoint.y - u.y;
    if (Math.sqrt(dx * dx + dy * dy) <= FLANK_FROM) return waypoint;
    const side = u.y >= waypoint.y ? 1 : -1;
    const y = Math.min(15, Math.max(1, waypoint.y + side * FLANK_Y));
    return { x: waypoint.x, y };
  }
  return waypoint;
}
