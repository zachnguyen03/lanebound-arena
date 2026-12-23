/**
 * Team-level objective planning.
 *
 * Consumes lane pressure, strategic phase and power-spike windows to rank
 * coherent team objectives (defend, push/siege, group, split, gank, reset,
 * nexus close-out) and to emit a TeamPlan consumed by strategy + assignment.
 *
 * Jungle-camp extension point: pass an `ObjectiveScoringHook` (via options on
 * `buildTeamPlan`, `updateTeamStrategy`, `updateAssignments`, or `tickMobaAi`)
 * whose `extraObjectives` returns camp windows (id/lane/x/y/value/reason/
 * suggestedJob). They are ranked with native objectives and feed small direct
 * bonuses to the suggested job in assignment. `EMPTY_OBJECTIVE_HOOK` is the
 * default so the AI works unchanged until camps are wired by the sim layer.
 */
import { canCastAbility } from "../combat.js";
import { enemyOf, ROLE_HOME_LANE } from "../rules.js";
import {
  LANES,
  type Goal,
  type JobKind,
  type Lane,
  type MobaChampion,
  type MobaState,
  type MobaTeam,
} from "../types.js";
import { clamp01 } from "./decision.js";
import { assessPhase, type PhaseAssessment } from "./phase.js";
import { championsAsKnown, locatedEnemies } from "./perception.js";
import {
  buildTeamView,
  canAffordNextItem,
  championLane,
  hpRatio,
  inOwnFountain,
  structureFor,
  type LaneView,
  type TeamView,
} from "./valuations.js";

export interface ExtraObjective {
  id: string;
  kind: "camp" | "objective" | string;
  lane: Lane | null;
  x: number;
  y: number;
  /** Priority in [0,1]. */
  value: number;
  reason: string;
  /** Optional job to bias for this extra objective (e.g. gank/farm/group). */
  suggestedJob?: JobKind;
}

export interface ObjectiveContext {
  state: MobaState;
  team: MobaTeam;
  view: TeamView;
  phase: PhaseAssessment;
  lanePressure: Record<Lane, LanePressure>;
}

export interface ObjectiveScoringHook {
  id: string;
  extraObjectives(ctx: ObjectiveContext): ExtraObjective[];
}

export const EMPTY_OBJECTIVE_HOOK: ObjectiveScoringHook = {
  id: "none",
  extraObjectives: () => [],
};

export interface LanePressure {
  lane: Lane;
  ourPush: number;
  threat: number;
  killWindow: number;
  objectiveValue: number;
  enemyTowerHp: number;
  enemyTowerTier: "outer" | "inner" | null;
  enemyTowerAlive: boolean;
  enemyInnerOpen: boolean;
  ownTowerHp: number;
  ownTowerAlive: boolean;
  allyChampions: number;
  enemyChampions: number;
  overextendedEnemyId: string | null;
  overextendedEnemyHp: number;
}

export interface PowerSpike {
  id: string;
  label: string;
  active: boolean;
  score: number;
  reason: string;
}

export type ObjectiveKind =
  | "nexus"
  | "tower"
  | "defend"
  | "group"
  | "split"
  | "gank"
  | "reset"
  | "lane"
  | "push"
  | "extra";

export interface PlannedObjective {
  id: string;
  kind: ObjectiveKind;
  lane: Lane | null;
  tier: "outer" | "inner" | null;
  targetId: string | null;
  score: number;
  goal: Goal;
  reasons: string[];
  node: string;
  forced: boolean;
  urgent: boolean;
  extra?: ExtraObjective;
}

export interface TeamPlan {
  team: MobaTeam;
  phase: PhaseAssessment;
  lanePressure: Record<Lane, LanePressure>;
  objectives: PlannedObjective[];
  primary: PlannedObjective;
  powerSpikes: PowerSpike[];
  extraObjectives: ExtraObjective[];
  manAdvantage: number;
  enemyDead: number;
  allyDead: number;
  focusLane: Lane | null;
  focusGoal: Goal;
  desiredCounts: Partial<Record<JobKind, number>>;
  hookId: string;
  node: string;
  reason: string;
}

function laneChampions(state: MobaState, team: MobaTeam, lane: Lane): { allies: MobaChampion[]; enemies: MobaChampion[] } {
  const allies: MobaChampion[] = [];
  const enemies: MobaChampion[] = [];
  for (const c of [...state.champions.filter((a) => a.team === team), ...locatedEnemies(state, team)]) {
    if (!c.alive || inOwnFountain(c.team, c.x, c.y)) continue; // the fountain is in no lane
    const info = championLane(c);
    if (info.lane !== lane && info.dist > 5.5) continue;
    if (c.team === team) allies.push(c);
    else enemies.push(c);
  }
  return { allies, enemies };
}

/** Living enemies nobody can place, assumed to be defending their own lane: roles are public, absence is not. */
export function missingDefenders(state: MobaState, team: MobaTeam, lane: Lane): number {
  const located = new Set(locatedEnemies(state, team).map((c) => c.id));
  return state.champions.filter(
    (c) => c.team !== team && c.alive && !located.has(c.id) && ROLE_HOME_LANE[c.slot] === lane,
  ).length;
}

function computeLanePressure(
  state: MobaState,
  team: MobaTeam,
  lane: Lane,
  lv: LaneView,
): LanePressure {
  const enemy = enemyOf(team);
  const { allies, enemies } = laneChampions(state, team, lane);
  const defenders = enemies.length + missingDefenders(state, team, lane);
  const targetTower = lv.enemyOuter;
  const ownTower = lv.ownOuter;
  const enemyOuter = structureFor(state, enemy, lane, "outer");
  const enemyInner = structureFor(state, enemy, lane, "inner");
  const ourPush = clamp01(
    lv.push * 0.72 + (lv.ourMinions - lv.enemyMinions) * 0.045 + (allies.length - defenders) * 0.07 + 0.06,
  );
  const threat = clamp01(lv.threat);

  let killWindow = 0;
  let overextendedEnemyId: string | null = null;
  let overextendedEnemyHp = 1;
  for (const e of enemies) {
    const info = championLane(e);
    const onOurSide = team === "blue" ? info.s < 0.5 : info.s > 0.5;
    const nearbyOwnTower = ownTower ? Math.hypot(e.x - ownTower.x, e.y - ownTower.y) <= 9 : false;
    const overextended = onOurSide || nearbyOwnTower;
    const tower = targetTower && targetTower.team === enemy ? targetTower : null;
    const underTower = !!tower && Math.hypot(e.x - tower.x, e.y - tower.y) <= state.rules.towerRange + 0.4 + 1.2;
    if (underTower && hpRatio(e) > 0.34) continue;
    let score = 0.1;
    if (overextended) score += 0.24;
    if (nearbyOwnTower) score += 0.08;
    score += (1 - hpRatio(e)) * 0.3;
    score += Math.max(0, allies.length - enemies.length) * 0.06;
    if (lv.threat > 0.22 && overextended) score += 0.06;
    if (score > killWindow) {
      killWindow = clamp01(score);
      overextendedEnemyId = e.id;
      overextendedEnemyHp = hpRatio(e);
    }
  }

  let objectiveValue = 0;
  if (targetTower) {
    const towerHp = targetTower.hp / Math.max(1, targetTower.maxHp);
    objectiveValue = clamp01(
      0.4 +
        (1 - towerHp) * 0.35 +
        (targetTower.tier === "inner" ? 0.25 : 0.02) +
        ourPush * 0.22 +
        (defenders === 0 ? 0.08 : 0),
    );
  }
  const enemyInnerOpen = !!enemyOuter && !enemyOuter.alive && !!enemyInner && enemyInner.alive;

  return {
    lane,
    ourPush,
    threat,
    killWindow,
    objectiveValue,
    enemyTowerHp: targetTower ? targetTower.hp / Math.max(1, targetTower.maxHp) : 0,
    enemyTowerTier: targetTower?.tier ?? null,
    enemyTowerAlive: !!targetTower,
    enemyInnerOpen,
    ownTowerHp: ownTower ? ownTower.hp / Math.max(1, ownTower.maxHp) : 0,
    ownTowerAlive: !!ownTower,
    allyChampions: allies.length,
    enemyChampions: defenders,
    overextendedEnemyId,
    overextendedEnemyHp,
  };
}

function buildPowerSpikes(state: MobaState, team: MobaTeam, phase: PhaseAssessment): PowerSpike[] {
  const spikes: PowerSpike[] = [];
  let allyUltsReady = 0;
  let enemyUltsReady = 0;
  let allyItems = 0;
  let enemyItems = 0;
  let allyHpSum = 0;
  let allyHpCount = 0;
  let enemyHpSum = 0;
  let enemyHpCount = 0;
  for (const c of championsAsKnown(state, team)) {
    const isAlly = c.team === team;
    if (canCastAbility(c, "R", state.t)) {
      if (isAlly) allyUltsReady += 1;
      else enemyUltsReady += 1;
    }
    if (isAlly) {
      allyItems += c.items.length;
      if (c.alive) {
        allyHpSum += hpRatio(c);
        allyHpCount += 1;
      }
    } else {
      enemyItems += c.items.length;
      if (c.alive) {
        enemyHpSum += hpRatio(c);
        enemyHpCount += 1;
      }
    }
  }
  const manActive = phase.manAdvantage > 0 || (phase.enemyDead > 0 && phase.enemyDead >= phase.allyDead && phase.manAdvantage >= 0);
  spikes.push({
    id: "man_advantage",
    label: "Man advantage",
    active: manActive,
    score: clamp01(0.5 + phase.manAdvantage * 0.22),
    reason: `${phase.aliveAllies} alive vs ${phase.aliveEnemies} (${phase.enemyDead} enemy dead)`,
  });
  spikes.push({
    id: "ult_unlock",
    label: "Level 5 ultimate spike",
    active: phase.ultUnlocked > 0,
    score: clamp01(0.35 + (phase.ultUnlocked - phase.enemyUltUnlocked) * 0.12),
    reason: `ults unlocked ${phase.ultUnlocked} vs ${phase.enemyUltUnlocked}`,
  });
  spikes.push({
    id: "ult_ready",
    label: "Ultimate cooldown window",
    active: allyUltsReady > enemyUltsReady,
    score: clamp01(0.45 + (allyUltsReady - enemyUltsReady) * 0.14),
    reason: `ready ults ${allyUltsReady} vs ${enemyUltsReady}`,
  });
  spikes.push({
    id: "item_spike",
    label: "Item completion spike",
    active: allyItems > enemyItems || allyItems >= 4,
    score: clamp01(0.4 + (allyItems - enemyItems) * 0.08),
    reason: `completed items ${allyItems} vs ${enemyItems}`,
  });
  spikes.push({
    id: "level_lead",
    label: "Level lead window",
    active: phase.levelLead > 0.35,
    score: clamp01(0.5 + phase.levelLead * 0.35),
    reason: `avg level ${phase.avgLevel.toFixed(1)} vs ${phase.enemyAvgLevel.toFixed(1)}`,
  });
  spikes.push({
    id: "hp_window",
    label: "Health advantage",
    active: allyHpCount > 0 && enemyHpCount > 0 && allyHpSum / allyHpCount > enemyHpSum / enemyHpCount + 0.08,
    score: clamp01(0.5 + ((allyHpSum / Math.max(1, allyHpCount)) - enemyHpSum / Math.max(1, enemyHpCount)) * 0.8),
    reason: `team HP ${(allyHpSum / Math.max(1, allyHpCount) * 100).toFixed(0)}% vs ${(enemyHpSum / Math.max(1, enemyHpCount) * 100).toFixed(0)}%`,
  });
  return spikes;
}

function bestLaneBy(lanes: readonly Lane[], pick: (lane: Lane) => number): Lane {
  let best: Lane = lanes[0] ?? "mid";
  let bestScore = -Infinity;
  for (const lane of lanes) {
    const score = pick(lane);
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = lane;
    }
  }
  return best;
}

/**
 * Build the deterministic team plan for this tick. Pure function of state +
 * optional hook; no hidden memory.
 */
export function buildTeamPlan(
  state: MobaState,
  team: MobaTeam,
  opts: { view?: TeamView; phase?: PhaseAssessment; hook?: ObjectiveScoringHook } = {},
): TeamPlan {
  const view = opts.view ?? buildTeamView(state, team);
  const phase = opts.phase ?? assessPhase(state, team);
  const hook = opts.hook ?? EMPTY_OBJECTIVE_HOOK;
  const enemy = enemyOf(team);
  const enemyNexus = state.structures.find((s) => s.team === enemy && s.structureKind === "nexus");
  const ownNexus = state.structures.find((s) => s.team === team && s.structureKind === "nexus");

  const lanePressure = {} as Record<Lane, LanePressure>;
  for (const lane of LANES) lanePressure[lane] = computeLanePressure(state, team, lane, view.lanes[lane]);
  const ctx: ObjectiveContext = { state, team, view, phase, lanePressure };
  let extraRaw: ExtraObjective[] = [];
  try {
    extraRaw = hook.extraObjectives(ctx) ?? [];
  } catch {
    extraRaw = [];
  }
  const extraObjectives: ExtraObjective[] = extraRaw.map((e) => ({
    ...e,
    value: clamp01(e.value),
  }));

  const spikes = buildPowerSpikes(state, team, phase);
  const spikeScore = spikes.reduce((n, s) => n + (s.active ? s.score : 0), 0) / Math.max(1, spikes.length);
  const manAdvantage = phase.manAdvantage;

  const objectives: PlannedObjective[] = [];
  const add = (o: PlannedObjective): void => {
    objectives.push(o);
  };

  // Baseline: stay in lanes and farm.
  add({
    id: "lane:farm",
    kind: "lane",
    lane: null,
    tier: null,
    targetId: null,
    score: 0.36 + (phase.phase === "early" ? 0.06 : 0) + spikeScore * 0.04,
    goal: "LANE",
    reasons: ["default lane phase"],
    node: "objective.lane.farm",
    forced: false,
    urgent: false,
  });

  const ownNexusNearEnemies = ownNexus
    ? locatedEnemies(state, team).filter((c) => Math.hypot(c.x - ownNexus.x, c.y - ownNexus.y) <= 13).length
    : 0;

  // Open enemy nexus: never ignore it.
  if (enemyNexus?.exposed) {
    const hp = enemyNexus.hp / Math.max(1, enemyNexus.maxHp);
    add({
      id: "nexus",
      kind: "nexus",
      lane: null,
      tier: null,
      targetId: enemyNexus.id,
      score: 2.35 + (1 - hp) * 0.22 + (phase.aliveAllies >= 3 ? 0.05 : -0.08) + (phase.enemyDead > 0 ? 0.05 : 0),
      goal: "CLOSE",
      reasons: [
        `enemy nexus exposed at ${(hp * 100).toFixed(0)}% HP`,
        `${phase.aliveAllies} allies alive vs ${phase.aliveEnemies}`,
      ],
      node: "objective.nexus.open",
      forced: false,
      urgent: true,
    });
  }

  // Defend own structures / nexus.
  if (ownNexus?.exposed) {
    const hp = ownNexus.hp / Math.max(1, ownNexus.maxHp);
    const raceDefend = phase.closeoutMode === "defend";
    add({
      id: "defend:nexus",
      kind: "defend",
      lane: null,
      tier: null,
      targetId: ownNexus.id,
      score:
        (raceDefend ? 2.5 : 1.15) + (1 - hp) * 0.32 + ownNexusNearEnemies * 0.18 + (hp < 0.5 ? 0.15 : 0),
      goal: "DEFEND",
      reasons: [
        `own nexus exposed at ${(hp * 100).toFixed(0)}% HP`,
        `${ownNexusNearEnemies} enemies in our base`,
      ],
      node: "objective.defend.nexus",
      forced: false,
      urgent: true,
    });
  }
  for (const lane of LANES) {
    const p = lanePressure[lane];
    const lv = view.lanes[lane];
    const ownTower = lv.ownOuter;
    const enemyAtTower = locatedEnemies(state, team).filter(
      (c) => ownTower && Math.hypot(c.x - ownTower.x, c.y - ownTower.y) <= 11.5,
    ).length;
    if (!ownTower && !ownNexus?.exposed) continue;
    const base = p.threat * 0.92 + (ownTower ? (1 - p.ownTowerHp) * 0.18 + enemyAtTower * 0.1 : 0) + (phase.ownNexusExposed ? 0.12 : 0);
    if (base < 0.14) continue;
    add({
      id: `defend:${lane}`,
      kind: "defend",
      lane,
      tier: ownTower?.tier ?? null,
      targetId: ownTower?.id ?? ownNexus?.id ?? null,
      score: base + (state.pressure ? 0.05 : 0),
      goal: "DEFEND",
      reasons: [
        `lane threat ${(p.threat * 100).toFixed(0)}%`,
        ownTower ? `our ${ownTower.tier} tower at ${(p.ownTowerHp * 100).toFixed(0)}%` : "base exposed",
        `${enemyAtTower} enemies at tower`,
      ],
      node: ownNexusNearEnemies > 0 ? "objective.defend.base" : "objective.defend.tower",
      forced: false,
      urgent: p.threat >= 0.62 || enemyAtTower >= 2 || !ownTower,
    });
  }

  // Siege enemy towers (outer then exposed inner).
  for (const lane of LANES) {
    const p = lanePressure[lane];
    if (!p.enemyTowerAlive) continue;
    const lv = view.lanes[lane];
    const tower = lv.enemyOuter!;
    const defenders = p.enemyChampions;
    const phaseBias = phase.phase === "early" ? -0.04 : phase.phase === "mid" ? 0.06 : phase.phase === "late" ? 0.12 : 0.08;
    const manBonus = manAdvantage > 0 ? 0.12 : 0;
    const deadBonus = phase.enemyDead > phase.allyDead ? 0.06 : 0;
    const score =
      0.32 +
      p.objectiveValue * 0.42 +
      phaseBias +
      spikeScore * 0.12 +
      manBonus +
      deadBonus +
      (tower.tier === "inner" ? 0.06 : 0) -
      defenders * 0.07 +
      (p.ourPush > 0.5 ? 0.05 : 0) +
      (state.pressure ? 0.05 : 0);
    add({
      id: `tower:${lane}:${tower.tier ?? "outer"}`,
      kind: "tower",
      lane,
      tier: tower.tier,
      targetId: tower.id,
      score,
      goal: "PUSH",
      reasons: [
        `enemy ${tower.tier} tower at ${(p.enemyTowerHp * 100).toFixed(0)}%`,
        `lane push ${(p.ourPush * 100).toFixed(0)}%`,
        `${defenders} defenders`,
        manAdvantage > 0 ? `man advantage +${manAdvantage}` : "even numbers",
      ],
      node: tower.tier === "inner" ? "objective.tower.inner" : "objective.tower.outer",
      forced: false,
      urgent: manAdvantage > 0 && tower.hp / tower.maxHp < 0.35,
    });
  }

  // Inhibitor siege: after a lane's inner tower falls, the inhibitor is the
  // next meaningful structure (super minions until it respawns).
  for (const lane of LANES) {
    const inner = state.structures.find(
      (s) => s.team === enemy && s.lane === lane && s.structureKind === "tower" && s.tier === "inner",
    );
    const inhibitor = state.structures.find(
      (s) => s.team === enemy && s.lane === lane && s.structureKind === "inhibitor",
    );
    if (!inhibitor || !inhibitor.alive || (inner && inner.alive)) continue;
    const hp = inhibitor.hp / Math.max(1, inhibitor.maxHp);
    const defenders = lanePressure[lane].enemyChampions;
    const score =
      0.3 +
      (1 - hp) * 0.16 +
      lanePressure[lane].ourPush * 0.2 +
      (phase.enemyNexusExposed ? 0.1 : 0) +
      (manAdvantage > 0 ? 0.06 : 0) -
      defenders * 0.06;
    add({
      id: `inhibitor:${lane}`,
      kind: "tower",
      lane,
      tier: null,
      targetId: inhibitor.id,
      score,
      goal: "PUSH",
      reasons: [
        `${lane} inhibitor open at ${(hp * 100).toFixed(0)}%`,
        `lane push ${(lanePressure[lane].ourPush * 100).toFixed(0)}%`,
        `${defenders} defenders`,
      ],
      node: "objective.inhibitor",
      forced: false,
      urgent: hp < 0.35 && manAdvantage > 0,
    });
  }

  // Group / teamfight window.
  if (!phase.enemyNexusExposed) {
    const groupBias =
      phase.phase === "early" ? 0.05 : phase.phase === "mid" ? 0.17 : phase.phase === "late" ? 0.3 : 0.42;
    const innerOpen = phase.enemyInnersDown > 0 || LANES.some((l) => lanePressure[l].enemyInnerOpen);
    const groupScore =
      groupBias +
      spikeScore * 0.14 +
      (manAdvantage > 0 ? 0.15 : 0) +
      (innerOpen && phase.phase !== "early" ? 0.07 : 0) +
      (phase.enemyDead >= 2 ? 0.08 : 0) +
      (state.pressure ? 0.05 : 0);
    add({
      id: "group",
      kind: "group",
      lane: null,
      tier: null,
      targetId: null,
      score: groupScore,
      goal: "GROUP",
      reasons: [
        `${phase.phase} grouping window`,
        spikeScore > 0.55 ? "power spike active" : "neutral spike",
        manAdvantage > 0 ? `man advantage +${manAdvantage}` : "even numbers",
      ],
      node: manAdvantage > 0 ? "objective.group.man_advantage" : "objective.group.spike_window",
      forced: false,
      urgent: false,
    });
  }

  // Gank / pick windows.
  for (const lane of LANES) {
    const p = lanePressure[lane];
    if (p.killWindow <= 0.12) continue;
    add({
      id: `gank:${lane}`,
      kind: "gank",
      lane,
      tier: null,
      targetId: p.overextendedEnemyId,
      score: 0.16 + p.killWindow * 0.58 + (phase.phase === "early" ? 0.04 : 0),
      goal: "LANE",
      reasons: [
        `kill window ${(p.killWindow * 100).toFixed(0)}%`,
        p.overextendedEnemyId ? `target ${p.overextendedEnemyId} at ${(p.overextendedEnemyHp * 100).toFixed(0)}% HP` : "overextended enemy",
      ],
      node: "objective.gank.overextended",
      forced: false,
      urgent: false,
    });
  }

  // Split push when a side lane is free or the team is behind and needs map pressure.
  if (!phase.enemyNexusExposed && !phase.ownNexusExposed) {
    for (const lane of ["top", "bot"] as const) {
      const p = lanePressure[lane];
      const free = p.enemyChampions === 0;
      const base = 0.12 + p.ourPush * 0.28 + (free && p.allyChampions === 0 ? 0.18 : 0) + (phase.goldLead < -0.06 ? 0.12 : 0);
      const phaseMod = phase.phase === "early" ? -0.12 : phase.phase === "mid" ? 0.06 : 0.08;
      const score = base + phaseMod - p.threat * 0.1;
      if (score < 0.2) continue;
      add({
        id: `split:${lane}`,
        kind: "split",
        lane,
        tier: null,
        targetId: null,
        score,
        goal: "LANE",
        reasons: [
          free ? "side lane undefended" : "side lane wave pressure",
          `push ${(p.ourPush * 100).toFixed(0)}%`,
          phase.goldLead < -0.06 ? "behind: trade map pressure" : "neutral map pressure",
        ],
        node: "objective.split.side_lane",
        forced: false,
        urgent: false,
      });
    }
  }

  // Reset / shopping window.
  {
    let hpSum = 0;
    let n = 0;
    let canShop = 0;
    for (const c of state.champions) {
      if (c.team !== team) continue;
      if (c.alive) {
        hpSum += hpRatio(c);
        n += 1;
      }
      if (canAffordNextItem(c)) canShop += 1;
    }
    const avgHp = n > 0 ? hpSum / n : 0;
    let resetScore = 0;
    let resetNode = "objective.reset.none";
    const resetReasons: string[] = [];
    if (avgHp < 0.45) {
      resetScore = 0.42 + (0.45 - avgHp) * 0.8 + (phase.allyDead >= 2 ? 0.12 : 0);
      resetNode = "objective.reset.attrition";
      resetReasons.push(`team avg HP ${(avgHp * 100).toFixed(0)}%`);
    } else if (canShop >= 3 && phase.phase !== "closeout") {
      resetScore = 0.26 + canShop * 0.04;
      resetNode = "objective.reset.shopping";
      resetReasons.push(`${canShop} heroes can complete an item`);
    }
    if (phase.enemyNexusExposed) resetScore *= 0.35;
    if (resetScore > 0.2) {
      add({
        id: "reset",
        kind: "reset",
        lane: null,
        tier: null,
        targetId: null,
        score: resetScore,
        goal: "RESET",
        reasons: resetReasons,
        node: resetNode,
        forced: false,
        urgent: false,
      });
    }
  }

  // Extra objectives (jungle camps etc.) supplied by the extension hook.
  for (const extra of extraObjectives) {
    const goal = extra.suggestedJob === "group"
      ? "GROUP"
      : extra.suggestedJob === "defend"
        ? "DEFEND"
        : extra.suggestedJob === "close"
          ? "CLOSE"
          : extra.suggestedJob === "push"
            ? "PUSH"
            : extra.suggestedJob === "retreat" || extra.suggestedJob === "recall"
              ? "RESET"
              : "LANE";
    add({
      id: `extra:${extra.id}`,
      kind: "extra",
      lane: extra.lane,
      tier: null,
      targetId: null,
      score: 0.26 + extra.value * 0.82,
      goal,
      reasons: [extra.reason],
      node: `objective.extra.${extra.kind}`,
      forced: false,
      urgent: false,
      extra,
    });
  }

  // Coach calls: explicit overrides with commitment, ranked below a truly open nexus.
  const callCounts = new Map<string, number>();
  for (const call of state.activeCalls) {
    if (call.team !== team || call.expiresTick <= state.tick) continue;
    const key = `${call.kind}:${call.lane ?? ""}`;
    callCounts.set(key, (callCounts.get(key) ?? 0) + 1);
  }
  const seenCall = new Set<string>();
  for (const call of state.activeCalls) {
    if (call.team !== team || call.expiresTick <= state.tick) continue;
    const key = `${call.kind}:${call.lane ?? ""}`;
    if (seenCall.has(key)) continue;
    seenCall.add(key);
    const count = callCounts.get(key) ?? 1;
    const bonus = Math.min(0.15, (count - 1) * 0.05);
    const reasons = [`coach call ${call.kind}${call.lane ? `:${call.lane}` : ""} (${count}x, expires ${Math.round((call.expiresTick - state.tick) / 10)}s)`];
    if (call.kind === "retreat") {
      add({
        id: "call:retreat",
        kind: "reset",
        lane: null,
        tier: null,
        targetId: null,
        score: 2.12 + bonus,
        goal: "RESET",
        reasons,
        node: "objective.call.retreat",
        forced: true,
        urgent: true,
      });
    } else if (call.kind === "group") {
      add({
        id: "call:group",
        kind: "group",
        lane: null,
        tier: null,
        targetId: null,
        score: 2.1 + bonus,
        goal: "GROUP",
        reasons,
        node: "objective.call.group",
        forced: true,
        urgent: true,
      });
    } else if (call.kind === "defend") {
      const lane = call.lane ?? bestLaneBy(LANES, (l) => lanePressure[l].threat);
      add({
        id: `call:defend:${lane}`,
        kind: "defend",
        lane,
        tier: view.lanes[lane].ownOuter?.tier ?? null,
        targetId: view.lanes[lane].ownOuter?.id ?? null,
        score: 2.08 + bonus,
        goal: "DEFEND",
        reasons,
        node: "objective.call.defend",
        forced: true,
        urgent: true,
      });
    } else if (call.kind === "push") {
      const lane = call.lane ?? bestLaneBy(LANES, (l) => lanePressure[l].ourPush + lanePressure[l].objectiveValue * 0.5);
      add({
        id: `call:push:${lane}`,
        kind: "push",
        lane,
        tier: view.lanes[lane].enemyOuter?.tier ?? null,
        targetId: view.lanes[lane].enemyOuter?.id ?? null,
        score: 2.05 + bonus,
        goal: "PUSH",
        reasons,
        node: "objective.call.push",
        forced: true,
        urgent: true,
      });
    } else if (call.kind === "split") {
      const lane = call.lane ?? bestLaneBy(["top", "bot"] as const, (l) => lanePressure[l].ourPush - lanePressure[l].threat);
      add({
        id: `call:split:${lane}`,
        kind: "split",
        lane,
        tier: null,
        targetId: null,
        score: 2.0 + bonus,
        goal: "LANE",
        reasons,
        node: "objective.call.split",
        forced: true,
        urgent: true,
      });
    }
  }

  objectives.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.urgent) - Number(a.urgent) ||
      Number(b.forced) - Number(a.forced) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const primary = objectives[0]!;
  const forcedByCall = primary.forced;

  // Desired team composition keeps rotations coherent: no accidental 5-man
  // collapse in the early game, and a side-lane split when appropriate.
  const desiredCounts: Partial<Record<JobKind, number>> = {};
  const hasGroupCall = [...seenCall].some((k) => k.startsWith("group:"));
  const hasSplitCall = [...seenCall].some((k) => k.startsWith("split:"));
  const objectiveGroupWindow =
    primary.kind === "extra" &&
    primary.extra?.kind === "objective" &&
    primary.extra.suggestedJob === "group";
  if (hasGroupCall || (primary.kind === "group" && primary.forced)) desiredCounts.group = 5;
  else if (objectiveGroupWindow) desiredCounts.group = phase.phase === "early" ? 3 : 4;
  else if (primary.goal === "CLOSE" || primary.kind === "nexus") desiredCounts.group = 5;
  else if (primary.kind === "group") desiredCounts.group = phase.phase === "late" ? 4 : 3;
  else if (primary.kind === "defend" && phase.ownNexusExposed) desiredCounts.group = 2;
  else if (primary.kind === "tower") desiredCounts.group = phase.phase === "late" ? 2 : phase.phase === "mid" ? 1 : 0;
  else desiredCounts.group = phase.phase === "early" ? 0 : phase.phase === "mid" ? 1 : 2;

  if (hasSplitCall || primary.kind === "split") desiredCounts.split = 1;
  else if (!hasGroupCall && (phase.phase === "mid" || phase.phase === "late") && primary.goal !== "CLOSE") desiredCounts.split = 1;
  else desiredCounts.split = 0;

  desiredCounts.gank = phase.phase === "early" ? 1 : phase.phase === "mid" ? 2 : 1;

  const focusLane: Lane | null =
    primary.lane ??
    (primary.kind === "group" && phase.phase !== "early"
      ? bestLaneBy(LANES, (l) => lanePressure[l].ourPush + lanePressure[l].objectiveValue * 0.4 - lanePressure[l].threat * 0.4)
      : null);

  const reasons = [
    ...primary.reasons,
    `phase ${phase.phase}: ${phase.reason}`,
    forcedByCall ? "coach call override" : "autonomous plan",
  ];

  return {
    team,
    phase,
    lanePressure,
    objectives,
    primary,
    powerSpikes: spikes,
    extraObjectives,
    manAdvantage,
    enemyDead: phase.enemyDead,
    allyDead: phase.allyDead,
    focusLane,
    focusGoal: primary.goal,
    desiredCounts,
    hookId: hook.id,
    node: primary.node,
    reason: reasons.join("; "),
  };
}

/** Convenience selector used by strategy/UI helpers. */
export function bestLaneForGoal(plan: TeamPlan, goal: Goal): Lane | null {
  let best: Lane | null = null;
  let bestScore = -Infinity;
  for (const lane of LANES) {
    const p = plan.lanePressure[lane];
    const score =
      goal === "DEFEND"
        ? p.threat + p.enemyChampions * 0.05
        : goal === "PUSH"
          ? p.ourPush + p.objectiveValue * 0.6 - p.enemyChampions * 0.08
          : p.ourPush - p.threat * 0.6;
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = lane;
    }
  }
  return best;
}
