import type { CombatHooks } from "../combat.js";
import { orderKey } from "../rules.js";
import { FOUNTAIN } from "../map.js";
import { buyItemsAtBase } from "../economy.js";
import type { MobaAiTrace, MobaChampion, MobaConfig, MobaState, MobaTeam } from "../types.js";
import { updateAssignments } from "./assignment.js";
import { CALL_TICKS, fightSlots, keepEngage, keepSetup, planEngage, takenIn, updateSieges } from "./engage.js";
import { computeDirective, type JobDirective } from "./jobs.js";
import { runChampionMicro } from "./micro/index.js";
import { assessPhase } from "./phase.js";
import { evaluateSurvival } from "./outplay.js";
import { locatedEnemies } from "./perception.js";
import { retreatRoute } from "./threat.js";
import type { ObjectiveScoringHook } from "./objectives.js";
import { consumeCoachCalls, updateTeamStrategy } from "./strategy.js";
import { hpRatio, inOwnFountain } from "./valuations.js";
import { pushAiTrace } from "./decision.js";

export interface MobaAiOptions {
  /** Optional extra-objective hook (e.g. jungle camps) wired into strategy + assignment. */
  objectiveHook?: ObjectiveScoringHook;
}

/**
 * One deterministic AI tick across the layered decision stack:
 *   1. consume coach calls (time-based config)
 *   2. strategy (phase -> objective plan -> goal) and constrained job assignment (1 Hz)
 *   3. per-hero fountain logic, survival/bait override, recall trace, positional directive
 *   4. micro/outplay execution (focus, kiting, trades, casts, siege, movement)
 * Micro's basic attacks/casts run inside the same call order as the simulation.
 */
export function tickMobaAi(
  state: MobaState,
  config: MobaConfig,
  hooks: CombatHooks,
  trace?: MobaAiTrace[],
  options?: MobaAiOptions,
): void {
  consumeCoachCalls(state, config, trace, (type, payload) => hooks.emit(type, payload));

  for (const team of ["blue", "red"] as const) tickTeamPlanning(state, team, trace, options);
  // Both teams' calls are settled before anyone acts, so both read the same world.
  for (const team of ["blue", "red"] as const) tickCall(state, team);

  // Resolve champion actions in a seeded, tick-varying order so neither team has first-mover advantage.
  const actionOrder = state.champions.slice().sort((a, b) => {
    const ka = orderKey(state.seed, state.tick, a.id);
    const kb = orderKey(state.seed, state.tick, b.id);
    return ka - kb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  for (const c of actionOrder) {
    if (c.alive) tickChampion(state, c, hooks, trace);
    else if (c.fleeRoute) {
      delete c.fleeRoute;
      delete c.havenTick;
    }
  }
}

/** A team's strategy and assignment updates, when they are due. */
export function tickTeamPlanning(
  state: MobaState,
  team: MobaTeam,
  trace?: MobaAiTrace[],
  options?: MobaAiOptions,
): void {
  const ai = state.teams[team];
  if (state.tick >= ai.nextStrategyTick) {
    updateTeamStrategy(state, team, trace, { hook: options?.objectiveHook });
    ai.engage ??= planEngage(state, team);
    updateSieges(state, team);
    ai.setup = keepSetup(state, team, ai.setup);
    ai.nextStrategyTick = state.tick + 10;
  }
  if (state.tick >= ai.nextAssignmentTick) {
    updateAssignments(state, team, trace, { hook: options?.objectiveHook });
    ai.nextAssignmentTick = state.tick + 10;
  }
}

/** Ends a team's fight call when its reason is gone, and otherwise places its members. */
export function tickCall(state: MobaState, team: MobaTeam): void {
  const ai = state.teams[team];
  const before = ai.engage;
  if (!before) return;
  // A call whose time is up is planned afresh, for a better target or a late ally; failing that it
  // runs on while it holds, as asking for the starting odds again stopped calls in even fights.
  const expired = state.tick >= before.expiresTick;
  const anew = expired ? planEngage(state, team) : null;
  ai.engage = anew ? null : keepEngage(state, team, expired ? { ...before, expiresTick: state.tick + CALL_TICKS } : before);
  if (!ai.engage) {
    // Planned again at once: a gap would send everyone back to their jobs and out again. Those
    // already following do not wait again, and on the same target the call goes on.
    ai.engage = anew ?? planEngage(state, team);
    if (ai.engage) {
      ai.engage.followers = state.champions
        .filter((c) => ai.engage!.members.includes(c.id) && before.members.includes(c.id) && takenIn(state, before, c))
        .map((c) => c.id);
      if (ai.engage.targetId === before.targetId) ai.engage.startTick = before.startTick;
    }
  }
  // A new call has its own side and members: the old places are no guide to it.
  const places = ai.engage && before.startTick === ai.engage.startTick && before.startTick !== state.tick ? ai.fightPlaces : {};
  ai.fightPlaces = ai.engage ? fightSlots(state, ai.engage, places) : {};
}

/** A health share this good, at the end of a flight with nobody near, ends it: below it the champion recalls. */
const ARRIVED_HP = 0.72;
/** Ticks a hurter champion waits there for a recall before it walks home. */
const HAVEN_WAIT_TICKS = 50;

/** Keeps the way a fleeing champion runs, and ends a flight that has reached its haven. */
function updateFlight(state: MobaState, c: MobaChampion): void {
  if (c.recallStartTick !== null || (!c.retreating && c.job !== "retreat")) {
    if (c.fleeRoute) delete c.fleeRoute;
    if (c.havenTick !== undefined) delete c.havenTick;
    return;
  }
  const end = c.fleeRoute?.at(-1);
  // Waited long enough: home is the only haven left, and a route to any other is dropped.
  if (c.havenTick !== undefined && state.tick - c.havenTick > HAVEN_WAIT_TICKS) {
    const home = FOUNTAIN[c.team];
    c.fleeRoute = retreatRoute(state, c, end && end.x === home.x && end.y === home.y ? c.fleeRoute : [], true);
    return;
  }
  // Waiting at an ally or a tower for the health to "recover" kept champions standing there.
  if (end && Math.hypot(c.x - end.x, c.y - end.y) < 1) {
    c.havenTick ??= state.tick;
    if (c.retreating && hpRatio(c) >= ARRIVED_HP && !locatedEnemies(state, c.team).some((e) => Math.hypot(e.x - c.x, e.y - c.y) <= 12)) {
      c.retreating = false;
      delete c.fleeRoute;
      delete c.havenTick;
      return;
    }
  }
  c.fleeRoute = retreatRoute(state, c, c.fleeRoute);
}

/** One living champion's turn: fountain, survival override, directive, then micro. */
export function tickChampion(
  state: MobaState,
  c: MobaChampion,
  hooks: CombatHooks,
  trace?: MobaAiTrace[],
): JobDirective {
  const dt = 0.1;
  // Fountain: heal, shop, and let the assignment layer decide when to leave.
  if (inOwnFountain(c.team, c.x, c.y)) {
    c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.16 * dt + c.stats.regen * dt);
    buyItemsAtBase(state, c, hooks);
  }

  // Survival override (retreat/bait decision tree). Recall channels always finish unless damaged.
  if (c.recallStartTick === null) {
    const survival = evaluateSurvival(state, c);
    if (survival.started) {
      c.retreating = true;
      pushAiTrace(trace, {
        tick: state.tick,
        t: state.t,
        team: c.team,
        type: "retreat",
        actor: c.id,
        chosen: "retreat",
        reason: survival.reason,
        scores: survival.scores,
        node: survival.node,
        path: ["survival", survival.node],
        layer: "survival",
        phase: assessPhase(state, c.team).phase,
        confidence: 0.7,
      });
    } else if (survival.cleared) {
      c.retreating = false;
    }
  }

  updateFlight(state, c);

  const wasRecalling = c.recallStartTick !== null;
  const directive = computeDirective(state, c);
  if (!wasRecalling && c.recallStartTick !== null) {
    pushAiTrace(trace, {
      tick: state.tick,
      t: state.t,
      team: c.team,
      type: "recall",
      actor: c.id,
      chosen: "recall",
      reason: directive.reason ?? `safe recall window at ${(hpRatio(c) * 100).toFixed(0)}% HP`,
      scores: [
        { id: "hp", score: Number(hpRatio(c).toFixed(2)) },
        { id: "gold", score: Math.round(c.gold) },
      ],
      node: directive.node ?? "jobs.recall.start",
      path: ["jobs", directive.node ?? "jobs.recall.start"],
      layer: "jobs",
      phase: assessPhase(state, c.team).phase,
      confidence: 0.8,
    });
  }
  runChampionMicro(state, c, directive, hooks);
  return directive;
}

export function teamById(state: MobaState, team: MobaTeam): MobaState["teams"]["blue"] {
  return state.teams[team];
}

export function championSummary(c: MobaChampion): string {
  return `${c.id} ${c.champ} L${c.level} ${Math.round(c.hp)}/${Math.round(c.maxHp)} ${c.job}${c.jobLane ? `:${c.jobLane}` : ""} ${c.intent}`;
}

// Public decision-engine surface (useful for UI trace tooling and for wiring
// extra map objectives such as jungle camps via MobaAiOptions.objectiveHook).
export { assessPhase, type PhaseAssessment, type TeamPhase } from "./phase.js";
export {
  buildTeamPlan,
  EMPTY_OBJECTIVE_HOOK,
  type ExtraObjective,
  type ObjectiveContext,
  type ObjectiveScoringHook,
  type PlannedObjective,
  type TeamPlan,
} from "./objectives.js";
export {
  diveSafety,
  evaluateRecallUtility,
  evaluateSurvival,
  evaluateTrade,
  readCombat,
  type CombatRead,
  type DiveSafety,
  type TradeEvaluation,
} from "./outplay.js";
