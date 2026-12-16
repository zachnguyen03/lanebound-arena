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

export interface FeelSummary {
  games: number;
  decisions: number;
  branches: Record<string, number>;
  /** All idle-like decisions (unit-ticks). */
  idle_decisions: number;
  idle_seconds: number;
  /** Idle-like while any living enemy is inside attack range (+0.3). */
  idle_in_range_decisions: number;
  idle_in_range_seconds: number;
  /** Idle-like while a Fight Call is active. */
  idle_in_fight_decisions: number;
  idle_in_fight_seconds: number;
  /** Fight-active unit-ticks with no team focus. */
  fight_active_decisions: number;
  focus_null_fight_decisions: number;
  focus_null_fight_seconds: number;
  /** R ready during an active fight: unit-ticks, and R casts started. */
  ult_ready_fight_decisions: number;
  ult_ready_fight_seconds: number;
  ult_casts: number;
  /** Why a ready R in a fight was not cast (unit-ticks, by cast_trace.reason). */
  ult_no_cast_reasons: Record<string, number>;
  /** Cast proposal vs movement target. */
  casts: number;
  cast_applied: number;
  cast_move_mismatch: number;
  cast_target_sources: Record<string, number>;
  cast_reject_reasons: Record<string, number>;
}

export function emptyFeelSummary(): FeelSummary {
  return {
    games: 0,
    decisions: 0,
    branches: {},
    idle_decisions: 0,
    idle_seconds: 0,
    idle_in_range_decisions: 0,
    idle_in_range_seconds: 0,
    idle_in_fight_decisions: 0,
    idle_in_fight_seconds: 0,
    fight_active_decisions: 0,
    focus_null_fight_decisions: 0,
    focus_null_fight_seconds: 0,
    ult_ready_fight_decisions: 0,
    ult_ready_fight_seconds: 0,
    ult_casts: 0,
    ult_no_cast_reasons: {},
    casts: 0,
    cast_applied: 0,
    cast_move_mismatch: 0,
    cast_target_sources: {},
    cast_reject_reasons: {},
  };
}

function bump(map: Record<string, number>, key: string, by = 1): void {
  map[key] = (map[key] ?? 0) + by;
}

/** One game's trace; mutates and returns the accumulator so games can be summed. */
export function addFeelTrace(acc: FeelSummary, trace: readonly AiTraceEvent[], dt = 0.1): FeelSummary {
  acc.games += 1;
  for (const ev of trace) {
    if (ev.type !== "ai_decision") continue;
    const e = ev as Record<string, any>;
    acc.decisions += 1;
    const branch = String(e.branch ?? "unknown");
    bump(acc.branches, branch);
    const idle = IDLE_LIKE_BRANCHES.has(branch);
    const inRange = e.enemy_in_range === true;
    const inFight = e.fight_active === true;
    if (idle) {
      acc.idle_decisions += 1;
      acc.idle_seconds += dt;
      if (inRange) {
        acc.idle_in_range_decisions += 1;
        acc.idle_in_range_seconds += dt;
      }
      if (inFight) {
        acc.idle_in_fight_decisions += 1;
        acc.idle_in_fight_seconds += dt;
      }
    }
    if (inFight) {
      acc.fight_active_decisions += 1;
      if (e.focus_id === null || e.focus_id === undefined) {
        acc.focus_null_fight_decisions += 1;
        acc.focus_null_fight_seconds += dt;
      }
    }
    const rReady = e.r_ready === true;
    const cast = e.cast as { skill?: string; target_id?: string | null } | null;
    if (inFight && rReady) {
      acc.ult_ready_fight_decisions += 1;
      acc.ult_ready_fight_seconds += dt;
      if (!cast || cast.skill !== "R") {
        const reason = e.cast_trace?.reason ?? (cast ? `cast_other_${cast.skill}` : "no_proposal");
        bump(acc.ult_no_cast_reasons, String(reason));
      }
    }
    if (cast) {
      acc.casts += 1;
      if (cast.skill === "R") acc.ult_casts += 1;
      if (e.cast_applied === true) acc.cast_applied += 1;
      const moveTarget = e.target_id ?? null;
      const castTarget = cast.target_id ?? null;
      if (moveTarget !== null && castTarget !== null && moveTarget !== castTarget) {
        acc.cast_move_mismatch += 1;
      }
      const src = String(e.cast_trace?.target_source ?? "legacy");
      bump(acc.cast_target_sources, src);
    } else if (e.cast_trace?.reason) {
      bump(acc.cast_reject_reasons, String(e.cast_trace.reason));
    }
  }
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
    idle_in_range_s_per_game: round(s.idle_in_range_seconds / games),
    idle_in_fight_s_per_game: round(s.idle_in_fight_seconds / games),
    idle_in_range_pct_of_decisions: round(100 * (s.idle_in_range_decisions / Math.max(1, s.decisions))),
    focus_null_fight_s_per_game: round(s.focus_null_fight_seconds / games),
    ult_ready_fight_s_per_game: round(s.ult_ready_fight_seconds / games),
    ult_casts_per_game: round(s.ult_casts / games),
    ult_no_cast_pct_of_ready: round(
      100 *
        (Object.values(s.ult_no_cast_reasons).reduce((a, b) => a + b, 0) /
          Math.max(1, s.ult_ready_fight_decisions)),
    ),
    casts_per_game: round(s.casts / games),
    cast_apply_pct: round(100 * (s.cast_applied / Math.max(1, s.casts))),
    cast_move_mismatch_pct: round(100 * (s.cast_move_mismatch / Math.max(1, s.casts))),
  };
}
