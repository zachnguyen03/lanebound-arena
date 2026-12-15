/**
 * exp/teamfight-r3 levers (not build spec). Each is off unless its
 * MatchConfig.teamfight flag is set; see lab/teamfight3/REPORT.md.
 */
import { abilityFor } from "../ability_mods.js";
import { isLocked } from "../status.js";
import { activeBlueprint, activeSlotOrder } from "../strategy.js";
import type { MatchState, UnitState } from "../types.js";
import type { CastProposal } from "./cast_policy.js";

type Pt = { x: number; y: number };

const d2 = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function clampArena(p: Pt): Pt {
  return { x: Math.min(23.5, Math.max(0.5, p.x)), y: Math.min(14.5, Math.max(0.5, p.y)) };
}

/** `p` pushed from `from` until it is `r` tiles away (straight out). */
function awayTo(p: Pt, from: Pt, r: number): Pt {
  const len = d2(p, from) || 1;
  return clampArena({ x: from.x + ((p.x - from.x) / len) * r, y: from.y + ((p.y - from.y) / len) * r });
}

const enemiesOf = (state: MatchState, u: UnitState) =>
  state.units.filter((e) => e.alive && e.team !== u.team);

/** `dodge`: an enemy ground-area cast winding up on us → step outside its radius. */
export function dodgeWaypoint(state: MatchState, u: UnitState): Pt | null {
  if (!state.config?.teamfight?.dodge) return null;
  for (const e of enemiesOf(state, u)) {
    if (e.cast_left <= 1e-9 || !e.cast_skill) continue;
    const ab = abilityFor(e, e.cast_skill);
    if (!ab || !(ab.radius ?? 0) || !ab.shape.startsWith("circle")) continue;
    const tgt = e.cast_target ? state.units.find((x) => x.id === e.cast_target) : null;
    // Targeted circles follow the target; we cannot outrun our own feet.
    if (tgt?.id === u.id) continue;
    const centre = ab.shape === "circle_self" ? e : tgt ?? { x: e.cast_aim_x, y: e.cast_aim_y };
    const r = ab.radius!;
    if (d2(u, centre) < r + 0.2) return awayTo(u, centre, r + 0.6);
  }
  return null;
}

/** `disengage` or blueprint `kite_back`: under 30% HP (35% for kite_back) with an enemy within 4 tiles → walk home. */
export function lowHpRetreat(state: MatchState, u: UnitState): boolean {
  const bp = activeBlueprint(state, u.team);
  const kiteBack = bp?.posture === "kite_back";
  if (!state.config?.teamfight?.disengage && !kiteBack) return false;
  const thresh = kiteBack ? 0.35 : 0.3;
  if (u.hp / Math.max(1, u.max_hp) >= thresh) return false;
  return enemiesOf(state, u).some((e) => d2(u, e) <= 4);
}

/** `ranged_hold` or blueprint backline/kite_back: step back from close melee, else stop at holdFactor× range from target. */
export function rangedHoldWaypoint(state: MatchState, u: UnitState, target: UnitState, engage: boolean): Pt | null {
  if (u.stats.range <= 2) return null;
  const bp = activeBlueprint(state, u.team);
  const order = activeSlotOrder(state, u);
  const pos = order?.position ?? "auto";
  const bpActive =
    bp !== null &&
    (pos === "backline_safe" || pos === "backline_aggro" || bp.posture === "kite_back");
  if (!state.config?.teamfight?.ranged_hold && !bpActive) return null;

  const meleeRange = bpActive && pos === "backline_safe" ? 2.6 : 2;
  const meleeStep = bpActive && pos === "backline_safe" ? 3.4 : 3;
  const holdFactor = bpActive
    ? pos === "backline_safe"
      ? 0.95
      : pos === "backline_aggro"
        ? 0.8
        : 0.9
    : 0.9;

  let melee: UnitState | null = null;
  for (const e of enemiesOf(state, u)) {
    if (e.stats.range <= 2 && d2(u, e) <= meleeRange && (!melee || d2(u, e) < d2(u, melee))) melee = e;
  }
  if (melee) return awayTo(u, melee, meleeStep);
  if (engage && d2(u, target) > u.stats.range) return awayTo(u, target, u.stats.range * holdFactor);
  return null;
}

/** `ult_timing`: veto an R that would be wasted. */
export function ultWorthIt(state: MatchState, u: UnitState, p: CastProposal): boolean {
  if (!state.config?.teamfight?.ult_timing || p.skill !== "R") return true;
  if (u.hp / Math.max(1, u.max_hp) < 0.3) return true; // last chance
  const ab = abilityFor(u, "R");
  const tgt = p.target_id ? state.units.find((x) => x.id === p.target_id) : null;
  const r = ab?.radius ?? 0;
  if (r > 0) {
    const centre =
      ab!.shape === "circle_self" ? u : p.aim_x !== undefined ? { x: p.aim_x, y: p.aim_y! } : tgt ?? u;
    return enemiesOf(state, u).filter((e) => d2(e, centre) <= r + 0.3).length >= 2;
  }
  if (!tgt || tgt.team === u.team) return true; // ally / self ults: policy knows best
  return isLocked(tgt.status) || tgt.hp / Math.max(1, tgt.max_hp) < 0.5;
}
