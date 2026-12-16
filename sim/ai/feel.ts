/**
 * Feel diagnostics over the Q1 AI decision trace.
 * Pure functions so labs, tests and post-match review can share the same definitions.
 */
import type { AiTraceEvent } from "../types.js";

/** Branches that return an Idle pose / no movement while the unit is alive. */
export const IDLE_LIKE_BRANCHES = new Set([
  "planner_idle",
  "chase_leashed",
  "melee_hold_idle",
  "outside_fight_idle",
  "outside_fight_lab_idle",
  "disengage_at_pad_idle",
  "no_target",
  "sanctuary_lab_parked",
  "sanctuary_hold_pad",
]);

/**
 * Idle poses that are expected/safe (own sanctuary, lab park): excluded from
 * idle-exposure targets. Holding an objective with no enemy near is also fine
 * and is filtered by `nearest_enemy_d` thresholds instead.
 */
export const SAFE_IDLE_BRANCHES = new Set([
  "sanctuary_lab_parked",
  "sanctuary_hold_pad",
  "outside_fight_lab_idle",
]);

/** Branches that mean the unit is actively fighting / pursuing (not planner/dead/crowd-control). */
export const COMBAT_BRANCHES = new Set([
  "peel",
  "dodge",
  "low_hp_retreat",
  "disengage_retreat_cast",
  "disengage_immobile_cast",
  "disengage_immobile_inrange",
  "hold_melee_approach",
  "hold_melee_engage",
  "backline_kite_close",
  "backline_kite_far",
  "backline_engage",
  "ranged_hold",
  "engage_chase",
  "engage_approach",
  "melee_kite",
  "final_engage",
  "melee_hold_inrange",
  "melee_hold_idle",
  "melee_hold_close_threat",
  "chase_leashed",
  "chase_leashed_engage",
  "auto_windup",
  "outside_fight_first_auto",
]);

/** Nearest-enemy radius used for "engaged" idle exposure (matches FIGHT_RADIUS). */
export const ENGAGED_NEAR_TILES = 8.0;

export interface FeelSummary {
  games: number;
  decisions: number;
  branches: Record<string, number>;
  /** All idle-like decisions (unit-ticks), including safe sanctuary poses. */
  idle_decisions: number;
  idle_seconds: number;
  /** Non-safe idle with any enemy within `ENGAGED_NEAR_TILES` (objective holding is not counted). */
  idle_engaged_decisions: number;
  idle_engaged_seconds: number;
  /** Non-safe idle while an enemy is in strict attack range (nearest ≤ range). */
  idle_in_range_decisions: number;
  idle_in_range_seconds: number;
  /** Non-safe idle with target scores available and no target chosen. */
  idle_no_target_decisions: number;
  /** Non-safe idle during an active Fight Call while enemy within `ENGAGED_NEAR_TILES`. */
  idle_in_fight_decisions: number;
  idle_in_fight_seconds: number;
  /** Fight-active unit-ticks with no team focus (all branches; kept for compatibility). */
  fight_active_decisions: number;
  focus_null_fight_decisions: number;
  focus_null_fight_seconds: number;
  /** Focus-null while in an active combat branch with a target (the real "no call/no focus" exposure). */
  focus_null_combat_decisions: number;
  focus_null_combat_seconds: number;
  focus_null_combat_called_decisions: number;
  focus_null_combat_uncalled_decisions: number;
  /** R ready during an active fight: unit-ticks, and R casts started. */
  ult_ready_fight_decisions: number;
  ult_ready_fight_seconds: number;
  /** R ready in a combat branch with a target (actionable ult opportunity ticks). */
  ult_ready_combat_decisions: number;
  ult_ready_combat_seconds: number;
  ult_ready_combat_in_range_decisions: number;
  /** Consecutive combat-ready R sequences (collapsed ticks), and how they ended. */
  ult_opportunities: number;
  ult_opportunities_cast: number;
  ult_opportunities_held: number;
  ult_opportunity_reasons: Record<string, number>;
  ult_casts: number;
  /** AoE R casts with a measured radius: total enemies caught at cast time. */
  ult_aoe_casts_measured: number;
  ult_aoe_hits_total: number;
  /** Why a ready R in a fight was not cast (unit-ticks, by cast_trace.reason). */
  ult_no_cast_reasons: Record<string, number>;
  /** Cast proposal vs movement target. */
  casts: number;
  cast_applied: number;
  cast_move_mismatch: number;
  cast_target_sources: Record<string, number>;
  cast_reject_reasons: Record<string, number>;
  /** S1: decisions whose movement stance was held from the committed behaviour. */
  behavior_held_decisions: number;
}

export function emptyFeelSummary(): FeelSummary {
  return {
    games: 0,
    decisions: 0,
    branches: {},
    idle_decisions: 0,
    idle_seconds: 0,
    idle_engaged_decisions: 0,
    idle_engaged_seconds: 0,
    idle_in_range_decisions: 0,
    idle_in_range_seconds: 0,
    idle_no_target_decisions: 0,
    idle_in_fight_decisions: 0,
    idle_in_fight_seconds: 0,
    fight_active_decisions: 0,
    focus_null_fight_decisions: 0,
    focus_null_fight_seconds: 0,
    focus_null_combat_decisions: 0,
    focus_null_combat_seconds: 0,
    focus_null_combat_called_decisions: 0,
    focus_null_combat_uncalled_decisions: 0,
    ult_ready_fight_decisions: 0,
    ult_ready_fight_seconds: 0,
    ult_ready_combat_decisions: 0,
    ult_ready_combat_seconds: 0,
    ult_ready_combat_in_range_decisions: 0,
    ult_opportunities: 0,
    ult_opportunities_cast: 0,
    ult_opportunities_held: 0,
    ult_opportunity_reasons: {},
    ult_casts: 0,
    ult_aoe_casts_measured: 0,
    ult_aoe_hits_total: 0,
    ult_no_cast_reasons: {},
    casts: 0,
    cast_applied: 0,
    cast_move_mismatch: 0,
    cast_target_sources: {},
    cast_reject_reasons: {},
    behavior_held_decisions: 0,
  };
}

function bump(map: Record<string, number>, key: string, by = 1): void {
  map[key] = (map[key] ?? 0) + by;
}

/** One game's trace; mutates and returns the accumulator so games can be summed. */
export function addFeelTrace(acc: FeelSummary, trace: readonly AiTraceEvent[], dt = 0.1): FeelSummary {
  acc.games += 1;
  const openUlt = new Map<string, { cast: boolean; reason: string; ticks: number }>();
  const closeUlt = (unit: string) => {
    const o = openUlt.get(unit);
    if (!o) return;
    openUlt.delete(unit);
    acc.ult_opportunities += 1;
    if (o.cast) acc.ult_opportunities_cast += 1;
    else {
      acc.ult_opportunities_held += 1;
      bump(acc.ult_opportunity_reasons, o.reason);
    }
  };
  for (const ev of trace) {
    if (ev.type !== "ai_decision") continue;
    const e = ev as Record<string, any>;
    acc.decisions += 1;
    const branch = String(e.branch ?? "unknown");
    bump(acc.branches, branch);
    if (e.behavior_held === true) acc.behavior_held_decisions += 1;
    const idle = IDLE_LIKE_BRANCHES.has(branch);
    const safeIdle = SAFE_IDLE_BRANCHES.has(branch);
    const combat = COMBAT_BRANCHES.has(branch);
    const inRange = e.enemy_in_range === true;
    const inFight = e.fight_active === true;
    const nearest = typeof e.nearest_enemy_d === "number" ? (e.nearest_enemy_d as number) : null;
    const engaged = nearest !== null && nearest <= ENGAGED_NEAR_TILES + 1e-9;
    if (idle) {
      acc.idle_decisions += 1;
      acc.idle_seconds += dt;
      if (!safeIdle && inRange) {
        acc.idle_in_range_decisions += 1;
        acc.idle_in_range_seconds += dt;
      }
      if (!safeIdle && engaged) {
        acc.idle_engaged_decisions += 1;
        acc.idle_engaged_seconds += dt;
        if (inFight) {
          acc.idle_in_fight_decisions += 1;
          acc.idle_in_fight_seconds += dt;
        }
      }
      if (!safeIdle && e.target_id === null && Array.isArray(e.target_scores)) {
        acc.idle_no_target_decisions += 1;
      }
    }
    if (inFight) {
      acc.fight_active_decisions += 1;
      if (e.focus_id === null || e.focus_id === undefined) {
        acc.focus_null_fight_decisions += 1;
        acc.focus_null_fight_seconds += dt;
        if (combat && e.target_id !== null && e.target_id !== undefined) {
          acc.focus_null_combat_decisions += 1;
          acc.focus_null_combat_seconds += dt;
          if (e.fight_called === true) acc.focus_null_combat_called_decisions += 1;
          else acc.focus_null_combat_uncalled_decisions += 1;
        }
      }
    }
    const rReady = e.r_ready === true;
    const cast = e.cast as { skill?: string; target_id?: string | null } | null;
    const combatTarget =
      combat && (e.target_id !== null && e.target_id !== undefined || cast?.skill === "R");
    if (inFight && rReady) {
      acc.ult_ready_fight_decisions += 1;
      acc.ult_ready_fight_seconds += dt;
      if (combatTarget) {
        acc.ult_ready_combat_decisions += 1;
        acc.ult_ready_combat_seconds += dt;
        if (inRange) acc.ult_ready_combat_in_range_decisions += 1;
      }
      if (!cast || cast.skill !== "R") {
        const reason = e.cast_trace?.reason ?? (cast ? `cast_other_${cast.skill}` : "no_proposal");
        bump(acc.ult_no_cast_reasons, String(reason));
      }
    }
    const unitId = String(e.unit_id ?? "");
    const isUltOpportunityTick = inFight && rReady && combatTarget;
    if (isUltOpportunityTick) {
      const reason = cast
        ? cast.skill === "R"
          ? "cast_R"
          : `cast_other_${cast.skill}`
        : String(e.cast_trace?.reason ?? "no_proposal");
      const cur = openUlt.get(unitId);
      if (!cur) openUlt.set(unitId, { cast: cast?.skill === "R", reason, ticks: 1 });
      else {
        cur.ticks += 1;
        if (cast?.skill === "R") cur.cast = true;
        else if (!cur.cast) cur.reason = reason;
      }
    } else {
      closeUlt(unitId);
    }
    if (cast) {
      acc.casts += 1;
      if (cast.skill === "R") acc.ult_casts += 1;
      if (e.cast_applied === true) acc.cast_applied += 1;
      const moveTarget = e.target_id ?? null;
      const castTarget = cast.target_id ?? null;
      // Only enemy-targeted casts count as a movement/cast disagreement: ally,
      // self and peel-support casts intentionally target a different unit.
      const team = String(e.unit_id ?? "").split(":")[0];
      const enemyPrefix = team === "blue" ? "red:" : "blue:";
      const castIsEnemy =
        typeof castTarget === "string" && castTarget.startsWith(enemyPrefix);
      if (
        moveTarget !== null &&
        castTarget !== null &&
        castIsEnemy &&
        moveTarget !== castTarget
      ) {
        acc.cast_move_mismatch += 1;
      }
      const src = String(e.cast_trace?.target_source ?? "legacy");
      bump(acc.cast_target_sources, src);
    } else if (e.cast_trace?.reason) {
      bump(acc.cast_reject_reasons, String(e.cast_trace.reason));
    }
    if (cast?.skill === "R" && typeof e.cast_angle_hits === "number") {
      acc.ult_aoe_casts_measured += 1;
      acc.ult_aoe_hits_total += e.cast_angle_hits as number;
    }
  }
  for (const unit of [...openUlt.keys()]) closeUlt(unit);
  return acc;
}

export function summarizeFeelTraces(traces: ReadonlyArray<readonly AiTraceEvent[]>, dt = 0.1): FeelSummary {
  const acc = emptyFeelSummary();
  for (const t of traces) addFeelTrace(acc, t, dt);
  return acc;
}

/** Per-game averages plus rates useful in a lab table. */
export function feelRates(s: FeelSummary): Record<string, number> {
  const games = Math.max(1, s.games);
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    games: s.games,
    decisions_per_game: round(s.decisions / games),
    idle_s_per_game: round(s.idle_seconds / games),
    idle_engaged_s_per_game: round(s.idle_engaged_seconds / games),
    idle_in_range_s_per_game: round(s.idle_in_range_seconds / games),
    idle_in_fight_s_per_game: round(s.idle_in_fight_seconds / games),
    idle_in_range_pct_of_decisions: round(100 * (s.idle_in_range_decisions / Math.max(1, s.decisions))),
    focus_null_fight_s_per_game: round(s.focus_null_fight_seconds / games),
    focus_null_combat_s_per_game: round(s.focus_null_combat_seconds / games),
    focus_null_combat_called_s_per_game: round(0.1 * (s.focus_null_combat_called_decisions / games)),
    focus_null_combat_uncalled_s_per_game: round(0.1 * (s.focus_null_combat_uncalled_decisions / games)),
    focus_null_combat_called_pct: round(
      100 *
        (s.focus_null_combat_called_decisions / Math.max(1, s.focus_null_combat_decisions)),
    ),
    ult_ready_fight_s_per_game: round(s.ult_ready_fight_seconds / games),
    ult_ready_combat_s_per_game: round(s.ult_ready_combat_seconds / games),
    ult_ready_combat_in_range_pct: round(
      100 * (s.ult_ready_combat_in_range_decisions / Math.max(1, s.ult_ready_combat_decisions)),
    ),
    ult_casts_per_game: round(s.ult_casts / games),
    ult_opportunities_per_game: round(s.ult_opportunities / games),
    ult_opportunity_cast_pct: round(100 * (s.ult_opportunities_cast / Math.max(1, s.ult_opportunities))),
    ult_opportunities_held_per_game: round(s.ult_opportunities_held / games),
    ult_aoe_hits_per_cast: s.ult_aoe_casts_measured > 0 ? round(s.ult_aoe_hits_total / s.ult_aoe_casts_measured) : 0,
    ult_no_cast_pct_of_ready: round(
      100 *
        (Object.values(s.ult_no_cast_reasons).reduce((a, b) => a + b, 0) /
          Math.max(1, s.ult_ready_fight_decisions)),
    ),
    casts_per_game: round(s.casts / games),
    cast_apply_pct: round(100 * (s.cast_applied / Math.max(1, s.casts))),
    cast_move_mismatch_pct: round(100 * (s.cast_move_mismatch / Math.max(1, s.casts))),
    behavior_held_pct: round(100 * (s.behavior_held_decisions / Math.max(1, s.decisions))),
  };
}
