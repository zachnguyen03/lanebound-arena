/**
 * Strategic phase recognition.
 *
 * The phase is derived from map state (towers / nexus exposure / levels /
 * gold and combat power lead / man-advantage windows / pressure clock) rather
 * than a pure timestamp. Time is only a weak prior so slow games stay in the
 * mid game while decisive tower breaks correctly transition to late/close-out.
 */
import { enemyOf } from "../rules.js";
import type { MobaState, MobaTeam } from "../types.js";
import { clamp, clamp01 } from "./decision.js";
import { championsAsKnown, locatedEnemies } from "./perception.js";

export type TeamPhase = "early" | "mid" | "late" | "closeout";

export interface PhaseAssessment {
  team: MobaTeam;
  phase: TeamPhase;
  scores: Record<TeamPhase, number>;
  path: string[];
  reason: string;
  closeoutMode: "siege" | "defend" | "race" | null;
  avgLevel: number;
  enemyAvgLevel: number;
  levelLead: number;
  goldLead: number;
  towersDown: number;
  towersLost: number;
  enemyOutersDown: number;
  ownOutersDown: number;
  enemyInnersDown: number;
  ownInnersDown: number;
  enemyNexusExposed: boolean;
  ownNexusExposed: boolean;
  enemyNexusHp: number;
  ownNexusHp: number;
  aliveAllies: number;
  aliveEnemies: number;
  manAdvantage: number;
  enemyDead: number;
  allyDead: number;
  ultUnlocked: number;
  enemyUltUnlocked: number;
  pressure: boolean;
  suddenDeath: boolean;
  /** Team-level combat spike score in [0,1] from levels/ults/items/man advantage. */
  powerSpike: number;
  /** Ticks a non-urgent goal should commit before reconsidering a switch. */
  goalCommitTicks: number;
  /** Ticks a job should stay sticky before switching (unless urgent). */
  jobCommitTicks: number;
}

function teamAvg(champs: Array<{ level: number; team: MobaTeam }>, team: MobaTeam): number {
  let n = 0;
  let sum = 0;
  for (const c of champs) {
    if (c.team !== team) continue;
    sum += c.level;
    n += 1;
  }
  return n > 0 ? sum / n : 1;
}

function teamGoldEarned(state: MobaState, team: MobaTeam): number {
  let sum = 0;
  for (const c of state.champions) if (c.team === team) sum += c.goldEarned + c.gold * 0.25;
  return sum;
}

/** Gold a team took from things both sides see: kills, assists and towers. */
function scoreboardGold(state: MobaState, team: MobaTeam): number {
  let sum = 0;
  for (const c of state.champions) {
    if (c.team === team) sum += c.kills * state.rules.killGold + c.assists * state.rules.assistGold;
  }
  const towers = state.structures.filter((s) => s.team !== team && s.structureKind === "tower" && !s.alive).length;
  return sum + towers * state.rules.towerGold;
}


/**
 * Stateless phase assessment. `opts.timeOverride` allows callers to ask "what
 * phase would this same board have been in one second ago?" for deterministic
 * transition tracing; it never introduces hidden state.
 */
export function assessPhase(state: MobaState, team: MobaTeam, opts: { timeOverride?: number } = {}): PhaseAssessment {
  const enemy = enemyOf(team);
  const t = opts.timeOverride ?? state.t;
  const champions = championsAsKnown(state, team);
  const avgLevel = teamAvg(champions, team);
  const enemyAvgLevel = teamAvg(champions, enemy);
  const levelLead = avgLevel - enemyAvgLevel;
  const ourGold = teamGoldEarned(state, team);
  // Enemy gold is private: assume they farmed as we did and add the difference everyone can see.
  const enemyGold = ourGold - scoreboardGold(state, team) + scoreboardGold(state, enemy);
  const goldLead = (ourGold - enemyGold) / Math.max(1, enemyGold);

  let towersDown = 0;
  let towersLost = 0;
  let enemyOutersDown = 0;
  let ownOutersDown = 0;
  let enemyInnersDown = 0;
  let ownInnersDown = 0;
  for (const s of state.structures) {
    if (s.structureKind !== "tower") continue;
    if (s.team === enemy && !s.alive) {
      towersDown += 1;
      if (s.tier === "outer") enemyOutersDown += 1;
      else if (s.tier === "inner") enemyInnersDown += 1;
    } else if (s.team === team && !s.alive) {
      towersLost += 1;
      if (s.tier === "outer") ownOutersDown += 1;
      else if (s.tier === "inner") ownInnersDown += 1;
    }
  }
  const enemyNexus = state.structures.find((s) => s.team === enemy && s.structureKind === "nexus");
  const ownNexus = state.structures.find((s) => s.team === team && s.structureKind === "nexus");
  const enemyNexusExposed = !!enemyNexus?.exposed;
  const ownNexusExposed = !!ownNexus?.exposed;
  const enemyNexusHp = enemyNexus ? enemyNexus.hp / Math.max(1, enemyNexus.maxHp) : 0;
  const ownNexusHp = ownNexus ? ownNexus.hp / Math.max(1, ownNexus.maxHp) : 0;

  let aliveAllies = 0;
  let aliveEnemies = 0;
  let allyDead = 0;
  let enemyDead = 0;
  for (const c of champions) {
    if (c.team === team) {
      if (c.alive) aliveAllies += 1;
      else allyDead += 1;
    } else {
      if (c.alive) aliveEnemies += 1;
      else enemyDead += 1;
    }
  }
  const manAdvantage = aliveAllies - aliveEnemies;

  let ultUnlocked = 0;
  let enemyUltUnlocked = 0;
  let ourUltReady = 0;
  let enemyUltReady = 0;
  let ourItems = 0;
  let enemyItems = 0;
  for (const c of champions) {
    const ults = c.level >= 5;
    if (c.team === team) {
      if (ults) ultUnlocked += 1;
      if (ults && c.cds.R <= state.t) ourUltReady += 1;
      ourItems += c.items.length;
    } else {
      if (ults) enemyUltUnlocked += 1;
      if (ults && c.cds.R <= state.t) enemyUltReady += 1;
      enemyItems += c.items.length;
    }
  }

  // Weighted signals. Time is deliberately a weak term.
  const timeEarly = clamp01(1 - Math.max(0, t - 3 * 60) / (5 * 60));
  const timeMid = clamp01((t - 3.5 * 60) / (4 * 60));
  const timeLate = clamp01((t - 8.5 * 60) / (5 * 60));
  const outerProgress = clamp01((enemyOutersDown + ownOutersDown) / 6);
  const innerProgress = clamp01((enemyInnersDown + ownInnersDown) / 4);
  const maxLevel = Math.max(avgLevel, enemyAvgLevel);
  const levelMid = clamp01((avgLevel - 3.6) / 2.6);
  const levelLate = clamp01((maxLevel - 6.2) / 2.8);
  const swing = clamp01(Math.abs(goldLead) * 2.2);

  const closeoutRaw = clamp01(
    enemyNexusExposed || ownNexusExposed ? 1 : state.suddenDeath ? 0.95 : innerProgress * 0.35 + (state.pressure ? 0.3 : 0),
  );
  const lateRaw = clamp01(
    0.32 * outerProgress +
      0.24 * innerProgress +
      0.26 * levelLate +
      0.18 * timeLate +
      0.12 * swing +
      (state.pressure ? 0.25 : 0),
  );
  const midRaw = clamp01(
    0.42 * outerProgress +
      0.28 * levelMid +
      0.22 * timeMid +
      0.08 * clamp01((avgLevel - 2) / 4) +
      (state.pressure ? 0.2 : 0),
  );
  const earlyRaw = clamp01(1 - Math.max(midRaw, lateRaw, closeoutRaw) * 0.92 + timeEarly * 0.12);
  const scores: Record<TeamPhase, number> = {
    early: Number(earlyRaw.toFixed(2)),
    mid: Number(midRaw.toFixed(2)),
    late: Number(lateRaw.toFixed(2)),
    closeout: Number(closeoutRaw.toFixed(2)),
  };

  const path: string[] = ["phase.assess"];
  let phase: TeamPhase;
  let closeoutMode: PhaseAssessment["closeoutMode"] = null;
  let reason: string;

  if (enemyNexusExposed && ownNexusExposed) {
    phase = "closeout";
    path.push("phase.closeout.race");
    // If our nexus is materially lower and enemies are actually in our base, defend first.
    const enemyThreatensBase = locatedEnemies(state, team).some(
      (c) => ownNexus && Math.hypot(c.x - ownNexus.x, c.y - ownNexus.y) <= 13,
    );
    closeoutMode = ownNexusHp < enemyNexusHp * 0.78 && enemyThreatensBase ? "defend" : "race";
    reason = `both nexuses exposed (ours ${(ownNexusHp * 100).toFixed(0)}%, enemy ${(enemyNexusHp * 100).toFixed(0)}%)`;
  } else if (enemyNexusExposed) {
    phase = "closeout";
    path.push("phase.closeout.siege");
    closeoutMode = "siege";
    reason = `enemy nexus exposed at ${(enemyNexusHp * 100).toFixed(0)}% HP`;
  } else if (ownNexusExposed) {
    phase = "closeout";
    path.push("phase.closeout.defend");
    closeoutMode = "defend";
    reason = `own nexus exposed at ${(ownNexusHp * 100).toFixed(0)}% HP`;
  } else if (state.suddenDeath) {
    phase = "closeout";
    path.push("phase.closeout.sudden_death");
    closeoutMode = goldLead >= -0.05 && aliveAllies >= aliveEnemies ? "siege" : "defend";
    reason = `sudden death window (lead ${(goldLead * 100).toFixed(0)}%)`;
  } else {
    const lateCondition =
      state.pressure ||
      (outerProgress >= 0.6 && (maxLevel >= 7 || t >= 9 * 60)) ||
      (maxLevel >= 8 && (outerProgress >= 0.34 || swing >= 0.12)) ||
      (t >= 10.5 * 60 && (outerProgress >= 0.34 || swing >= 0.18)) ||
      (outerProgress >= 0.84 && levelLate > 0.2);
    const midCondition = outerProgress > 0 || levelMid >= 0.55 || t >= 4.5 * 60;
    if (lateCondition) {
      phase = "late";
      path.push("phase.late.objective_swing");
      reason = `late signals: outer towers ${enemyOutersDown}/${ownOutersDown}, max level ${maxLevel.toFixed(1)}, t ${Math.round(t)}s, lead ${(goldLead * 100).toFixed(0)}%${state.pressure ? ", pressure" : ""}`;
    } else if (midCondition) {
      phase = "mid";
      path.push("phase.mid.rotations_open");
      reason = `mid signals: outer towers ${enemyOutersDown}/${ownOutersDown}, avg level ${avgLevel.toFixed(1)}, t ${Math.round(t)}s`;
    } else {
      phase = "early";
      path.push("phase.early.lane_setup");
      reason = `lane phase: no towers down, avg level ${avgLevel.toFixed(1)}, t ${Math.round(t)}s`;
    }
  }
  // Ensure the selected phase is the highest evidence score in traces.
  const otherScores = (["early", "mid", "late", "closeout"] as const)
    .filter((p) => p !== phase)
    .map((p) => scores[p]);
  const topOther = Math.max(...otherScores);
  if (scores[phase] <= topOther) scores[phase] = Number(Math.min(1, topOther + 0.03).toFixed(2));

  const itemEdge = clamp((ourItems - enemyItems) / Math.max(1, 5), -1, 1);
  const ultEdge = clamp((ourUltReady - enemyUltReady + (ultUnlocked - enemyUltUnlocked) * 0.5) / 5, -1, 1);
  const powerSpike = clamp01(
    0.5 +
      clamp(levelLead / 2.5, -0.4, 0.4) +
      clamp(goldLead * 0.6, -0.3, 0.3) +
      ultEdge * 0.22 +
      itemEdge * 0.16 +
      clamp(manAdvantage * 0.12, -0.3, 0.3),
  );

  const goalCommitTicks = phase === "early" ? 45 : phase === "mid" ? 30 : phase === "late" ? 24 : 10;
  const jobCommitTicks = phase === "early" ? 35 : phase === "mid" ? 26 : phase === "late" ? 20 : 12;

  return {
    team,
    phase,
    scores,
    path,
    reason,
    closeoutMode,
    avgLevel,
    enemyAvgLevel,
    levelLead,
    goldLead,
    towersDown,
    towersLost,
    enemyOutersDown,
    ownOutersDown,
    enemyInnersDown,
    ownInnersDown,
    enemyNexusExposed,
    ownNexusExposed,
    enemyNexusHp,
    ownNexusHp,
    aliveAllies,
    aliveEnemies,
    manAdvantage,
    enemyDead,
    allyDead,
    ultUnlocked,
    enemyUltUnlocked,
    pressure: state.pressure,
    suddenDeath: state.suddenDeath,
    powerSpike,
    goalCommitTicks,
    jobCommitTicks,
  };
}

export function phaseLabel(phase: TeamPhase): string {
  return phase === "closeout" ? "close-out" : phase;
}
