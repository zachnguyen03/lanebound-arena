import {
  LANES,
  type CoachCall,
  type Goal,
  type Lane,
  type LaneDesire,
  type MobaAiTrace,
  type MobaConfig,
  type MobaState,
  type MobaTeam,
} from "../types.js";
import { clamp01, pushAiTrace, selectUtility, type UtilityOption } from "./decision.js";
import { giveUpSide } from "./engage.js";
import { buildTeamPlan, type ObjectiveScoringHook } from "./objectives.js";
import { assessPhase } from "./phase.js";
import { buildTeamView } from "./valuations.js";

export function activeCallBias(
  state: MobaState,
  team: MobaTeam,
  kind: "push" | "defend" | "group" | "retreat" | "split",
  lane?: Lane,
): number {
  let total = 0;
  for (const call of state.activeCalls) {
    if (call.team !== team || call.kind !== kind) continue;
    if (lane && call.lane && call.lane !== lane) continue;
    total += 0.55;
  }
  return total;
}

export function hasActiveCall(
  state: MobaState,
  team: MobaTeam,
  kind: "push" | "defend" | "group" | "retreat" | "split",
  lane?: Lane,
): boolean {
  return activeCallBias(state, team, kind, lane) > 0;
}

/** Consume scheduled coach calls whose time has arrived. Deterministic, config-driven. */
export function consumeCoachCalls(
  state: MobaState,
  config: MobaConfig,
  trace?: MobaAiTrace[],
  emit?: (type: string, payload: Record<string, unknown>) => void,
): void {
  state.activeCalls = state.activeCalls.filter((c) => c.expiresTick > state.tick);
  const calls = config.calls ?? [];
  while (state.callIndex < calls.length) {
    const call = calls[state.callIndex]!;
    if (call.t > state.t + 1e-9) break;
    state.callIndex += 1;
    applyCoachCall(state, call, trace, emit);
  }
}

export function applyCoachCall(
  state: MobaState,
  call: CoachCall,
  trace?: MobaAiTrace[],
  emit?: (type: string, payload: Record<string, unknown>) => void,
): void {
  const existing = state.activeCalls.find(
    (c) => c.team === call.team && c.kind === call.kind && (c.lane ?? null) === (call.lane ?? null),
  );
  const expiresTick = state.tick + 240;
  if (existing) {
    existing.count += 1;
    existing.issuedTick = state.tick;
    existing.expiresTick = expiresTick;
  } else {
    state.activeCalls.push({
      team: call.team,
      kind: call.kind,
      lane: call.lane ?? null,
      issuedTick: state.tick,
      expiresTick,
      count: 1,
    });
  }
  emit?.("coach_call", {
    team: call.team,
    kind: call.kind,
    lane: call.lane ?? null,
    expires_at: Number((expiresTick / 10).toFixed(1)),
  });
  pushAiTrace(trace, {
    tick: state.tick,
    t: state.t,
    team: call.team,
    type: "call",
    chosen: call.kind + (call.lane ? `:${call.lane}` : ""),
    reason: "live coach call applied as a 24 s desire bias and forced objective override",
    node: "coach_call.apply",
    layer: "strategy",
    scores: [
      { id: "duration_ticks", score: 240 },
      { id: "count", score: existing ? existing.count : 1 },
    ],
    confidence: 1,
  });
}

const GOALS: readonly Goal[] = ["LANE", "PUSH", "DEFEND", "GROUP", "RESET", "CLOSE"] as const;

function planGoalReasons(plan: ReturnType<typeof buildTeamPlan>, goal: Goal): string[] {
  return plan.objectives
    .filter((o) => o.goal === goal)
    .slice(0, 2)
    .flatMap((o) => o.reasons);
}

export function updateTeamStrategy(
  state: MobaState,
  team: MobaTeam,
  trace?: MobaAiTrace[],
  options?: { hook?: ObjectiveScoringHook },
): void {
  const view = buildTeamView(state, team);
  const ai = state.teams[team];
  const plan = buildTeamPlan(state, team, { view, hook: options?.hook });
  const phase = plan.phase;
  const groupCall = activeCallBias(state, team, "group") > 0;

  // Lane desire map derived from the lane pressure map + phase + objective plan + calls.
  for (const lane of LANES) {
    const lv = view.lanes[lane];
    const p = plan.lanePressure[lane];
    const defendCall = activeCallBias(state, team, "defend", lane);
    const pushCall = activeCallBias(state, team, "push", lane);
    const splitCall = activeCallBias(state, team, "split", lane);
    const phasePush = phase.phase === "early" ? 0 : phase.phase === "mid" ? 0.05 : phase.phase === "late" ? 0.08 : 0.1;
    const primaryDefend = plan.primary.kind === "defend" && (plan.primary.lane === lane || plan.primary.lane === null) ? 0.14 : 0;
    const primaryPush =
      (plan.primary.kind === "tower" || plan.primary.kind === "push") && plan.primary.lane === lane ? 0.14 : 0;
    const primarySplit = plan.primary.kind === "split" && plan.primary.lane === lane ? 0.14 : 0;
    const d: LaneDesire = {
      defend: clamp01(
        0.04 +
          p.threat * 1.1 +
          (phase.ownNexusExposed ? 0.18 : 0) +
          primaryDefend +
          defendCall * 0.42,
      ),
      push: clamp01(
        0.07 +
          p.ourPush * 0.85 +
          phasePush +
          (view.lead > 0.16 ? 0.1 : 0) +
          pushCall * 0.45 +
          primaryPush +
          primarySplit +
          splitCall * 0.28 +
          (groupCall ? -0.15 : 0),
      ),
      farm: clamp01(
        0.34 +
          lv.farm * 0.5 -
          p.threat * 0.22 +
          (phase.phase === "early" ? 0.06 : phase.phase === "closeout" ? -0.05 : 0) -
          (groupCall ? 0.12 : 0),
      ),
    };
    ai.desires[lane] = d;
  }
  // Too far behind to contest the coming objective: take the other side of the map instead.
  const other = giveUpSide(state, team);
  if (other) {
    const d = ai.desires[other];
    d.farm = clamp01(d.farm + 0.2);
    d.defend = clamp01(d.defend + 0.2);
  }

  // Utility tree over goals: each goal inherits the best objective of that type
  // from the team plan; the plan's forced call / nexus objective dominates.
  const goalOptions: UtilityOption<Goal>[] = [];
  for (const goal of GOALS) {
    let best: (typeof plan.objectives)[number] | null = null;
    for (const o of plan.objectives) {
      if (o.goal !== goal) continue;
      if (!best || o.score > best.score) best = o;
    }
    const base = goal === "LANE" ? 0.32 : 0.05;
    const score = best ? best.score : base;
    const reasons = best ? best.reasons.slice(0, 2) : planGoalReasons(plan, goal);
    goalOptions.push({
      id: goal,
      value: goal,
      score,
      reasons,
      node: best?.node ?? `strategy.goal.${goal.toLowerCase()}`,
    });
  }
  const decision = selectUtility<Goal>("strategy.goal", goalOptions, {
    currentId: ai.goal,
    stayBonus: 0,
    switchThreshold: 0,
    topN: 5,
  });
  const preferred: Goal = decision?.chosen.value ?? "LANE";
  const forcedByCall =
    plan.primary.forced ||
    state.activeCalls.some((c) => c.team === team && c.expiresTick > state.tick);

  const ageTicks = state.tick - ai.goalSinceTick;
  const urgent =
    plan.primary.urgent ||
    forcedByCall ||
    preferred === "CLOSE" ||
    preferred === "DEFEND" ||
    preferred === "RESET" ||
    ai.goal === "RESET" ||
    phase.ownNexusExposed ||
    phase.enemyNexusExposed;

  let chosen = preferred;
  let heldByCommitment = false;
  if (chosen !== ai.goal && !urgent && ageTicks < phase.goalCommitTicks) {
    chosen = ai.goal;
    heldByCommitment = true;
  }

  const primaryForGoal = (() => {
    for (const o of plan.objectives) if (o.goal === chosen) return o;
    return plan.primary;
  })();
  const remainingCommit = Math.max(0, phase.goalCommitTicks - ageTicks);
  const baseReason = heldByCommitment
    ? `commit window ${remainingCommit}t holds ${ai.goal} over ${preferred}; ${plan.primary.node}: ${plan.reason}`
    : `${primaryForGoal.node}: ${primaryForGoal.reasons.join("; ")}; phase ${phase.phase}: ${phase.reason}${forcedByCall ? "; coach call override" : ""}`;

  const goalChanged = chosen !== ai.goal;
  if (goalChanged) {
    ai.goal = chosen;
    ai.goalSinceTick = state.tick;
  }
  ai.goalReason = baseReason;

  if (goalChanged) {
    const scores = [
      ...(decision?.scores ?? []),
      { id: "lead", score: Number(view.lead.toFixed(2)) },
      ...(plan.primary.id !== "lane:farm" ? [{ id: plan.primary.id, score: Number(plan.primary.score.toFixed(2)) }] : []),
    ];
    pushAiTrace(trace, {
      tick: state.tick,
      t: state.t,
      team,
      type: "goal",
      chosen,
      reason: baseReason,
      scores,
      node: heldByCommitment ? `strategy.goal.commit.${ai.goal}` : primaryForGoal.node,
      path: ["strategy.goal", ...plan.phase.path, primaryForGoal.node],
      layer: "strategy",
      phase: phase.phase,
      plan: plan.primary.id,
      commitment: heldByCommitment ? remainingCommit : Math.max(0, phase.goalCommitTicks - (chosen === preferred ? 0 : ageTicks)),
      confidence: decision?.confidence ?? 0.5,
    });
  } else if (ageTicks === 0) {
    ai.goalReason = baseReason;
  }

  // Explicit deterministic phase transition trace (stateless: asks what the
  // same board's time-only signals would have scored one second earlier).
  const prevPhase = assessPhase(state, team, { timeOverride: Math.max(0, state.t - 1) }).phase;
  if (prevPhase !== phase.phase) {
    pushAiTrace(trace, {
      tick: state.tick,
      t: state.t,
      team,
      type: "goal",
      chosen: ai.goal,
      reason: `strategic phase ${prevPhase} → ${phase.phase}: ${phase.reason}`,
      scores: [
        { id: "early", score: phase.scores.early },
        { id: "mid", score: phase.scores.mid },
        { id: "late", score: phase.scores.late },
        { id: "closeout", score: phase.scores.closeout },
      ],
      node: "phase.transition",
      path: phase.path,
      layer: "phase",
      phase: phase.phase,
      plan: plan.primary.id,
      confidence: 0.9,
    });
  }
}

export function laneNeedsFor(ai: MobaState["teams"]["blue"]): Lane {
  let best: Lane = "mid";
  let bestScore = -1;
  for (const lane of LANES) {
    const d = ai.desires[lane];
    const score = Math.max(d.push, d.defend) + d.farm * 0.3;
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = lane;
    }
  }
  return best;
}
