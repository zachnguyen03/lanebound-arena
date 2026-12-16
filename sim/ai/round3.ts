/**
 * exp/teamfight-r3 levers (not build spec). Each is off unless its
 * MatchConfig.teamfight flag is set; see lab/teamfight3/REPORT.md.
 */
import { abilityFor } from "../ability_mods.js";
import type { Constants } from "../constants.js";
import { isLocked, isRooted } from "../status.js";
import { activeBlueprint, activeSlotOrder } from "../strategy.js";
import type { MatchState, Team, UnitId, UnitState } from "../types.js";
import { clamp, comboFollowS, effExecution } from "./attributes.js";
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

/**
 * `disengage` or blueprint `kite_back`: under 30% HP (35% for kite_back) with an
 * enemy within 4 tiles → walk home.
 *
 * Q3 retreat latch: once entered, stay committed for at least
 * `retreat_min_commit_s` and only exit when HP recovers to `retreat_exit_hp`
 * or no enemy is within `retreat_exit_r`. Without the latch the ratio test
 * flipped Retreat↔fight every tick (lab/teamfight3: ~110 retreats/game vs 18).
 */
export function lowHpRetreatDecision(
  state: MatchState,
  u: UnitState,
  since: number | undefined,
): { active: boolean; since: number | undefined } {
  const bp = activeBlueprint(state, u.team);
  const kiteBack = bp?.posture === "kite_back";
  const tf = state.config?.teamfight;
  if (!tf?.disengage && !kiteBack) return { active: false, since: undefined };
  const thresh = kiteBack ? 0.35 : 0.3;
  const hpFrac = u.hp / Math.max(1, u.max_hp);
  const enemies = enemiesOf(state, u);
  if (since === undefined) {
    if (hpFrac < thresh && enemies.some((e) => d2(u, e) <= 4)) {
      return { active: true, since: state.t };
    }
    return { active: false, since: undefined };
  }
  const exitHp = tf?.retreat_exit_hp ?? 0.55;
  const minCommit = tf?.retreat_min_commit_s ?? 1.5;
  const exitR = tf?.retreat_exit_r ?? 6;
  const committed = state.t - since >= minCommit - 1e-9;
  const healed = hpFrac >= exitHp - 1e-9;
  const noEnemy = !enemies.some((e) => d2(u, e) <= exitR);
  if (committed && (healed || noEnemy)) return { active: false, since: undefined };
  return { active: true, since };
}

/** Compatibility wrapper for tests/callers that keep the latch on the unit. */
export function lowHpRetreat(state: MatchState, u: UnitState): boolean {
  const res = lowHpRetreatDecision(state, u, u.ai_low_hp_retreat_since);
  u.ai_low_hp_retreat_since = res.since;
  return res.active;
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

export interface BlueprintUltContext {
  c: Constants;
  fightStartT: number | null;
  fightSeq?: number;
  lastRCastAt?: Partial<Record<UnitId, number>>;
  lastTeamOffensiveRAt?: Record<Team, { t: number; unit_id: UnitId } | null>;
  aTrue?: number;
  fightIds?: readonly UnitId[];
}

/**
 * Condition-based ultimate policy gate (opt-in when MatchConfig.strategy is set).
 * Always returns `{ allow: true }` when `state.strategy` is absent or policy is `"auto"`.
 */
export function blueprintUltGate(
  state: MatchState,
  u: UnitState,
  p: CastProposal,
  ctx: BlueprintUltContext,
): { allow: boolean; bypassUltWorthIt?: boolean } {
  if (!activeBlueprint(state, u.team) || p.skill !== "R") return { allow: true };
  const order = activeSlotOrder(state, u);
  const policy = order?.ult ?? "auto";
  if (policy === "auto") return { allow: true };

  // Universal Emergency Valve: never die holding R below 25% HP.
  if (u.hp / Math.max(1, u.max_hp) < 0.25) {
    return { allow: true, bypassUltWorthIt: true };
  }

  const ab = abilityFor(u, "R");
  const tgt = p.target_id ? state.units.find((x) => x.id === p.target_id) ?? null : null;
  const r = ab?.radius ?? 0;
  const enemies = enemiesOf(state, u);
  const aoeCentre =
    r > 0
      ? ab!.shape === "circle_self"
        ? u
        : p.aim_x !== undefined
          ? { x: p.aim_x, y: p.aim_y! }
          : tgt ?? u
      : null;
  const enemiesInAoe =
    aoeCentre !== null ? enemies.filter((e) => d2(e, aoeCentre) <= r + 0.3) : [];

  const hasOffense =
    (ab?.damage !== undefined && ab.damage !== "none") ||
    (ab?.cc !== undefined && ab.cc.length > 0);
  const isSupportOnly =
    (ab?.heal !== undefined || ab?.shield !== undefined) && !hasOffense;
  const isAllyOnly =
    (tgt !== null && tgt.team === u.team) ||
    ab?.shape === "ally_target" ||
    ab?.shape === "circle_ally" ||
    isSupportOnly;
  const isOffensiveR =
    (tgt !== null && tgt.team !== u.team) ||
    (!tgt && !isAllyOnly && (p.aim_x !== undefined || enemiesInAoe.length > 0 || hasOffense));

  if (policy === "open_fight") {
    if ((ctx.fightIds?.length ?? 0) > 0) {
      if (r > 0 && !isAllyOnly && enemiesInAoe.length < 1) {
        return { allow: false };
      }
      return { allow: true, bypassUltWorthIt: true };
    }
    return { allow: true };
  }

  if (policy === "follow_cc") {
    if (!isOffensiveR) return { allow: true };
    const targetCc =
      tgt !== null && tgt.team !== u.team && (isLocked(tgt.status) || isRooted(tgt.status));
    const aoeCc = enemiesInAoe.some((e) => isLocked(e.status) || isRooted(e.status));
    const timedOut = ctx.fightStartT !== null && state.t - ctx.fightStartT >= 4.0 - 1e-9;
    return { allow: targetCc || aoeCc || timedOut };
  }

  if (policy === "sync_ally") {
    const syncSlot = order?.sync_slot;
    if (!syncSlot) return { allow: true };
    const allyId: UnitId = `${u.team}:${syncSlot}`;
    if (allyId === u.id) return { allow: true };
    const ally = state.units.find((a) => a.id === allyId);
    if (!ally || !ally.alive) return { allow: true };

    const allyCastingR = ally.cast_skill === "R" || ally.channel?.skill === "R";
    const lastCast = ctx.lastRCastAt?.[ally.id];
    const inRecentWindow =
      lastCast !== undefined && state.t - lastCast >= -1e-9 && state.t - lastCast <= 2.0 + 1e-9;

    // Graceful degradation if ally's R is on long cooldown and not actively/recently cast.
    if (!allyCastingR && !inRecentWindow && ally.cd_r > 8.0) {
      return { allow: true };
    }

    // Teamwork obedience: low-Teamwork (< 35) units have a 25% deterministic desync chance per fight.
    if (u.attrs.teamwork < 35) {
      const h =
        ((state.seed ^
          Math.imul((ctx.fightSeq ?? 1) + 13, 2654435761) ^
          Math.imul(u.index + 7, 374761393)) >>>
          0) %
        100;
      if (h < 25) return { allow: true };
    }

    const followDelay = comboFollowS(effExecution(u.attrs, u.mastery, ctx.c));
    if (allyCastingR && followDelay <= 0.15) {
      return { allow: true };
    }
    if (inRecentWindow && lastCast !== undefined && state.t - lastCast >= followDelay - 1e-9) {
      return { allow: true };
    }
    return { allow: false };
  }

  if (policy === "stagger") {
    if (!isOffensiveR) return { allow: true };
    const win = 1.5 + (clamp(u.attrs.teamwork, 20, 90) - 20) * (1.5 / 70);
    const last = ctx.lastTeamOffensiveRAt?.[u.team];
    if (last && last.unit_id !== u.id && state.t - last.t < win - 1e-9) {
      const lowTarget =
        tgt !== null && tgt.team !== u.team && tgt.hp / Math.max(1, tgt.max_hp) < 0.3;
      const bigAoe = enemiesInAoe.length >= 3;
      return { allow: lowTarget || bigAoe };
    }
    return { allow: true };
  }

  if (policy === "peel_save") {
    const guardSlot = order?.bodyguard_slot ?? "adc";
    const guarded = state.units.find(
      (a) => a.alive && a.team === u.team && a.slot === guardSlot,
    );
    const diverNearCarry =
      guarded !== undefined && enemies.some((e) => d2(e, guarded) <= 4.0 + 1e-9);
    const hurtAlly = state.units.some(
      (a) =>
        a.alive &&
        a.team === u.team &&
        d2(a, u) <= 6.5 + 1e-9 &&
        a.hp / Math.max(1, a.max_hp) < 0.45,
    );
    const losingFight = (ctx.aTrue ?? 0.5) <= 0.42 + 1e-9;
    return { allow: diverNearCarry || hurtAlly || losingFight };
  }

  if (policy === "execute") {
    if (!isOffensiveR) return { allow: true };
    const lowTarget =
      tgt !== null && tgt.team !== u.team && tgt.hp / Math.max(1, tgt.max_hp) < 0.45;
    const winningFight = (ctx.aTrue ?? 0.5) >= 0.55 - 1e-9;
    return { allow: lowTarget || winningFight };
  }

  return { allow: true };
}
