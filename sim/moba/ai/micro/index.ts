import { dist, isStunned, type CombatHooks } from "../../combat.js";
import { closestLanePoint, FOUNTAIN } from "../../map.js";
import type { MobaChampion, MobaState } from "../../types.js";
import { activeWards, placeWard } from "../../wards.js";
import type { JobDirective } from "../jobs.js";
import { dodgePlan } from "../skill.js";
import { inOwnFountain } from "../valuations.js";
import { castPhase } from "./casting.js";
import { buildContext, finishIntent, type MicroPlan } from "./context.js";
import { moveHero, resetNav } from "./movement.js";
import { attackPhase, backOffPhase, campPhase, holdAnchorPhase, spacePhase, towerAggroPhase, wardClearPhase } from "./spacing.js";
import { selectTargets } from "./targeting.js";

export { towerThreatAt } from "./movement.js";

/**
 * Deterministic ward placement: trinkets go down near river objectives, in
 * jungle paths, or beside a pushed lane. Supports drop control wards on
 * objective setups. No RNG; charge/cap/dedup rules live in wards.ts.
 */
function maybePlaceWard(state: MobaState, c: MobaChampion, hooks: CombatHooks, wardAt?: { x: number; y: number }): void {
  if (!c.alive || c.recallStartTick !== null) return;
  if (wardAt && dist(c.x, c.y, wardAt.x, wardAt.y) <= 1.5) {
    placeWard(state, c, c.controlWardCharges > 0 ? "control" : "stealth", hooks);
    return;
  }
  if (inOwnFountain(c.team, c.x, c.y)) return;
  const nearObjective = (state.camps ?? []).some(
    (camp) => camp.kind === "objective" && dist(c.x, c.y, camp.x, camp.y) <= 12,
  );
  const jungleDepth = closestLanePoint(c.x, c.y).dist > 4.5;
  const defending = c.job === "defend";
  if (!nearObjective && !jungleDepth && !defending) return;
  const wantsControl = c.slot === "support" && c.controlWardCharges > 0 && nearObjective;
  const kind = wantsControl ? "control" : c.wardCharges > 0 ? "stealth" : null;
  if (!kind) return;
  const allies = activeWards(state, c.team, kind);
  if (allies.some((w) => Math.hypot(w.x - c.x, w.y - c.y) <= 6)) return;
  if (kind === "stealth" && allies.length >= 3) return;
  if (kind === "control" && allies.length >= 1) return;
  placeWard(state, c, kind, hooks);
}

/** States in which the champion does not decide anything: dead, recalling, holding, stunned, casting. */
function busyPhase(state: MobaState, c: MobaChampion, directive: JobDirective, hooks: CombatHooks): boolean {
  if (!c.alive) return true;
  const t = state.t;

  // Recall lifecycle. Damage cancels the channel via the combat hook.
  if (c.recallStartTick !== null && c.recallEndTick !== null) {
    if (state.tick >= c.recallEndTick) {
      const f = FOUNTAIN[c.team];
      c.x = f.x;
      c.y = f.y;
      c.recallStartTick = null;
      c.recallEndTick = null;
      resetNav(c);
      hooks.emit("recall_complete", { unit_id: c.id, team: c.team });
      finishIntent(c, "In base");
      return true;
    }
    if (directive.startedRecall || c.recallStartTick === state.tick) {
      hooks.emit("recall_start", { unit_id: c.id, team: c.team, lane: c.jobLane ?? null });
    }
    finishIntent(c, "Recall");
    return true;
  }

  // Before holding still and before any target is picked: a sidestep beats standing and retreating alike.
  const free = !isStunned(c, t) && t >= c.castLockUntil;
  const sidestep = free ? dodgePlan(state, c) : null;
  if (sidestep) {
    moveHero(state, c, sidestep.x, sidestep.y, true);
    finishIntent(c, "Dodge");
    return true;
  }

  if (directive.holdStill) {
    finishIntent(c, directive.mode === "recall" ? "Recall" : directive.mode === "retreat" ? "Retreat" : "Holding");
    // Base waiting still lets us buy in the orchestrator; no attacks while channeling/holding.
    return true;
  }
  if (isStunned(c, t)) {
    finishIntent(c, "Stunned");
    return true;
  }
  if (t < c.castLockUntil) {
    finishIntent(c, "Casting");
    return true;
  }
  return false;
}

/**
 * Per-hero micro/outplay decision tree:
 *   survival-movement -> recall -> status -> perception -> target focus (sticky,
 *   reaction cadence) -> mode-specific engage/trade/last-hit/peel/bait/gank ->
 *   cooldown-aware casts (support/ult gating) -> kiting/space/attack/siege.
 * The phases run in order; the first that returns true ends the champion's tick.
 */
export function runChampionMicro(
  state: MobaState,
  c: MobaChampion,
  directive: JobDirective,
  hooks: CombatHooks,
): void {
  if (busyPhase(state, c, directive, hooks)) return;
  maybePlaceWard(state, c, hooks, directive.wardAt);

  const ctx = buildContext(state, c, directive, hooks);
  const plan: MicroPlan = {
    target: null,
    championTarget: null,
    championEngage: null,
    campEngage: null,
    attackReason: "",
    shouldChase: false,
    backOffPush: false,
    baiting: false,
  };
  // The order is the priority: stepping out of tower aggro beats attacking, and holding comes last.
  if (selectTargets(ctx, plan)) return;
  if (castPhase(ctx, plan)) return;
  if (campPhase(ctx, plan)) return;
  if (wardClearPhase(ctx, plan)) return;
  if (towerAggroPhase(ctx, plan)) return;
  if (attackPhase(ctx, plan)) return;
  if (backOffPhase(ctx, plan)) return;
  if (spacePhase(ctx, plan)) return;
  holdAnchorPhase(ctx, plan);
}
