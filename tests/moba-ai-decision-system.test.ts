import { describe, expect, it } from "vitest";
import { canonicalJSON } from "../sim/canonical.js";
import {
  createInitialState,
  createMobaCheckpoint,
  DEFAULT_BLUE_PICKS,
  DEFAULT_RED_PICKS,
  NEXUS_POS,
  FOUNTAIN,
  runMoba,
  simulateMoba,
  type CombatHooks,
  type MobaAiTrace,
  type MobaChampion,
  type MobaConfig,
  type MobaState,
  type MobaStructure,
  stepCombat,
} from "../sim/moba/index.js";
import { groupAnchor } from "../sim/moba/ai/anchors.js";
import { updateAssignments } from "../sim/moba/ai/assignment.js";
import {
  decisionDue,
  idHash,
  seededNoise,
  selectUtility,
} from "../sim/moba/ai/decision.js";
import { computeDirective } from "../sim/moba/ai/jobs.js";
import { runChampionMicro } from "../sim/moba/ai/micro/index.js";
import {
  buildTeamPlan,
  type ObjectiveScoringHook,
} from "../sim/moba/ai/objectives.js";
import {
  diveSafety,
  evaluateRecallUtility,
  evaluateSurvival,
  evaluateTrade,
  findPeelThreat,
  readCombat,
  type RecallContext,
} from "../sim/moba/ai/outplay.js";
import { assessPhase } from "../sim/moba/ai/phase.js";
import {
  activeCallBias,
  applyCoachCall,
  consumeCoachCalls,
  updateTeamStrategy,
} from "../sim/moba/ai/strategy.js";


type RichTrace = MobaAiTrace & {
  node?: string;
  phase?: string;
  plan?: string;
  layer?: string;
  path?: string[];
  confidence?: number;
};

function cfg(seed: number, overrides: Partial<MobaConfig> = {}): MobaConfig {
  return {
    seed,
    blue: { picks: [...DEFAULT_BLUE_PICKS] },
    red: { picks: [...DEFAULT_RED_PICKS] },
    ...overrides,
  };
}

function fresh(seed = 7): MobaState {
  return createInitialState(cfg(seed));
}

function champ(state: MobaState, id: string): MobaChampion {
  const c = state.champions.find((x) => x.id === id);
  if (!c) throw new Error(`missing champion ${id}`);
  return c;
}

function structure(state: MobaState, id: string): MobaStructure {
  const s = state.structures.find((x) => x.id === id);
  if (!s) throw new Error(`missing structure ${id}`);
  return s;
}

/** Park everyone at their fountains and clear combat state for isolated scenarios. */
function parkAll(state: MobaState): void {
  for (const c of state.champions) {
    c.x = FOUNTAIN[c.team].x;
    c.y = FOUNTAIN[c.team].y;
    c.alive = true;
    c.statuses = [];
    c.cds = { Q: 0, W: 0, R: 0 };
    c.autoCd = 0;
    c.castLockUntil = 0;
    c.lastDamagedTick = -999;
    c.recallStartTick = null;
    c.recallEndTick = null;
    c.retreating = false;
    c.job = "none";
    c.jobLane = null;
    c.jobTargetId = null;
  }
}

function stubHooks(events: Array<{ type: string; payload: Record<string, unknown> }> = []): CombatHooks {
  return {
    emit: (type, payload) => events.push({ type, payload }),
    onChampionDeath: () => undefined,
    onMinionDeath: () => undefined,
    onStructureDeath: () => undefined,
    onChampionHitChampion: () => undefined,
    onRecallInterrupted: () => undefined,
  };
}

describe("MOBA AI decision system — strategic phase recognition", () => {
  it("classifies early / mid / late / closeout from towers, levels, lead and nexus exposure instead of time alone", () => {
    const early = fresh();
    const earlyPhase = assessPhase(early, "blue");
    expect(earlyPhase.phase).toBe("early");
    expect(earlyPhase.path).toContain("phase.early.lane_setup");
    expect(earlyPhase.scores.early).toBeGreaterThanOrEqual(earlyPhase.scores.mid);
    expect(earlyPhase.reason).toContain("lane phase");

    const mid = fresh();
    structure(mid, "blue:mid:outer").alive = false;
    const midPhase = assessPhase(mid, "blue");
    expect(midPhase.phase).toBe("mid");
    expect(midPhase.ownOutersDown).toBe(1);
    expect(midPhase.reason).toContain("outer towers");

    // Late is driven by outer tower count + level progression, even with a tiny clock.
    const late = fresh();
    for (const id of ["blue:top:outer", "blue:mid:outer", "blue:bot:outer", "red:top:outer", "red:mid:outer", "red:bot:outer"]) {
      structure(late, id).alive = false;
    }
    for (const c of late.champions) c.level = 7;
    late.t = 0;
    const latePhase = assessPhase(late, "blue");
    expect(latePhase.phase).toBe("late");
    expect(latePhase.path).toContain("phase.late.objective_swing");
    expect(latePhase.scores.late).toBeGreaterThanOrEqual(latePhase.scores.mid);
    expect(latePhase.reason).toContain("max level 7.0");

    const closeout = fresh();
    structure(closeout, "red:nexus").exposed = true;
    const closeoutPhase = assessPhase(closeout, "blue");
    expect(closeoutPhase.phase).toBe("closeout");
    expect(closeoutPhase.closeoutMode).toBe("siege");
    expect(closeoutPhase.reason).toContain("enemy nexus exposed");

    const defend = fresh();
    structure(defend, "blue:nexus").exposed = true;
    const defendPhase = assessPhase(defend, "blue");
    expect(defendPhase.phase).toBe("closeout");
    expect(defendPhase.closeoutMode).toBe("defend");
    expect(defendPhase.reason).toContain("own nexus exposed");
  });
});

describe("MOBA AI decision system — objective planning & lane assignment", () => {
  it("assigns coherent home lanes early (top/mid/bot + jungle roam) without a 5-man collapse", () => {
    const state = fresh(7);
    state.tick = 1;
    state.t = 0.1;
    const trace: RichTrace[] = [];
    updateTeamStrategy(state, "blue", trace);
    updateAssignments(state, "blue", trace);

    const plan = buildTeamPlan(state, "blue");
    expect(plan.phase.phase).toBe("early");
    expect(plan.primary.kind).toBe("lane");
    expect(plan.desiredCounts.group).toBe(0);
    expect(plan.lanePressure.top).toBeDefined();
    expect(plan.lanePressure.mid.objectiveValue).toBeGreaterThan(0);

    expect(champ(state, "blue:top").job).toBe("farm");
    expect(champ(state, "blue:top").jobLane).toBe("top");
    expect(champ(state, "blue:mid").job).toBe("farm");
    expect(champ(state, "blue:mid").jobLane).toBe("mid");
    expect(champ(state, "blue:adc").job).toBe("farm");
    expect(champ(state, "blue:adc").jobLane).toBe("bot");
    expect(champ(state, "blue:support").job).toBe("farm");
    expect(champ(state, "blue:support").jobLane).toBe("bot");
    expect(champ(state, "blue:jungle").job).not.toBe("farm");
    const groupJobs = state.champions.filter((c) => c.team === "blue" && c.job === "group").length;
    expect(groupJobs).toBe(0);

    const assignments = trace.filter((e) => e.type === "assignment");
    expect(assignments.length).toBe(5);
    expect(assignments.some((e) => (e.node ?? "").startsWith("assign."))).toBe(true);
    for (const ev of assignments) {
      expect(typeof ev.node).toBe("string");
      expect((ev.node ?? "").length).toBeGreaterThan(3);
      expect(ev.phase).toBe("early");
      expect(ev.plan).toBe("lane:farm");
      expect((ev.scores ?? []).length).toBeGreaterThanOrEqual(2);
      expect(ev.reason).toContain("team goal");
    }
  });

  it("prioritizes an open enemy nexus with CLOSE jobs and a CLOSE strategy goal", () => {
    const state = fresh(7);
    state.tick = 50;
    state.t = 5;
    const nexus = structure(state, "red:nexus");
    nexus.exposed = true;
    nexus.hp = nexus.maxHp * 0.5;
    const trace: RichTrace[] = [];
    updateTeamStrategy(state, "blue", trace);
    updateAssignments(state, "blue", trace);

    const plan = buildTeamPlan(state, "blue");
    expect(plan.primary.id).toBe("nexus");
    expect(plan.primary.goal).toBe("CLOSE");
    expect(plan.primary.urgent).toBe(true);
    expect(plan.node).toBe("objective.nexus.open");
    expect(plan.phase.phase).toBe("closeout");
    expect(state.teams.blue.goal).toBe("CLOSE");

    const blueChamps = state.champions.filter((c) => c.team === "blue");
    expect(blueChamps.every((c) => c.job === "close")).toBe(true);
    const goalTrace = trace.find((e) => e.type === "goal" && e.team === "blue");
    expect(goalTrace?.chosen).toBe("CLOSE");
    expect(goalTrace?.node).toBe("objective.nexus.open");
    expect(goalTrace?.phase).toBe("closeout");
    const assignmentTraces = trace.filter((e) => e.type === "assignment" && e.team === "blue");
    expect(assignmentTraces.length).toBe(5);
    expect(assignmentTraces.every((e) => e.chosen === "close" && e.plan === "nexus")).toBe(true);
  });

  it("recognizes man-advantage power spikes and raises objective pressure", () => {
    const state = fresh(7);
    const before = buildTeamPlan(state, "blue");
    const beforeTower = before.objectives.find((o) => o.kind === "tower");
    expect(beforeTower).toBeTruthy();

    const victim = champ(state, "red:top");
    victim.alive = false;
    victim.respawnAt = 30;
    const after = buildTeamPlan(state, "blue");
    expect(after.manAdvantage).toBe(1);
    expect(after.powerSpikes.find((s) => s.id === "man_advantage")?.active).toBe(true);
    expect(after.powerSpikes.find((s) => s.id === "man_advantage")?.reason).toContain("1 enemy dead");
    const afterTower = after.objectives.find((o) => o.kind === "tower" && o.lane === beforeTower?.lane);
    expect(afterTower?.score ?? 0).toBeGreaterThan(beforeTower?.score ?? 0);
  });

  it("flows optional extra-objective hooks (jungle extension point) into plan and assignment", () => {
    const hook: ObjectiveScoringHook = {
      id: "test-camp-hook",
      extraObjectives: () => [
        {
          id: "camp:mid",
          kind: "camp",
          lane: "mid",
          x: 24,
          y: 24,
          value: 1,
          reason: "test camp window",
          suggestedJob: "gank",
        },
      ],
    };

    const base = fresh(7);
    base.tick = 10;
    base.t = 1;
    const baseTrace: RichTrace[] = [];
    updateTeamStrategy(base, "blue", baseTrace);
    updateAssignments(base, "blue", baseTrace);
    const baselineUtility = champ(base, "blue:jungle").jobUtility;

    const state = fresh(7);
    state.tick = 10;
    state.t = 1;
    const plan = buildTeamPlan(state, "blue", { hook });
    expect(plan.hookId).toBe("test-camp-hook");
    expect(plan.extraObjectives).toHaveLength(1);
    expect(plan.primary.id).toBe("extra:camp:mid");
    expect(plan.primary.node).toBe("objective.extra.camp");
    expect(plan.objectives.some((o) => o.id === "extra:camp:mid")).toBe(true);

    const trace: RichTrace[] = [];
    updateTeamStrategy(state, "blue", trace, { hook });
    updateAssignments(state, "blue", trace, { hook });
    expect(champ(state, "blue:jungle").job).toBe("gank");
    expect(champ(state, "blue:jungle").jobLane).toBe("mid");
    expect(champ(state, "blue:jungle").jobUtility).toBeGreaterThan(baselineUtility + 0.3);
    expect(trace.some((e) => e.type === "assignment" && e.plan?.startsWith("extra:camp"))).toBe(true);
  });
});

describe("MOBA AI decision system — coach call overrides", () => {
  it("turns group/defend/retreat calls into forced goals and job overrides, without leaking to the other team", () => {
    // GROUP call.
    const state = fresh(7);
    state.tick = 10;
    state.t = 1;
    const trace: RichTrace[] = [];
    applyCoachCall(state, { t: 0, team: "blue", kind: "group" }, trace);
    const callTrace = trace.find((e) => e.type === "call");
    expect(callTrace?.chosen).toBe("group");
    expect(callTrace?.node).toBe("coach_call.apply");
    expect(callTrace?.layer).toBe("strategy");
    expect(state.activeCalls[0]?.expiresTick).toBe(10 + 240);
    expect(activeCallBias(state, "blue", "group")).toBeCloseTo(0.55, 5);

    updateTeamStrategy(state, "blue", trace);
    updateAssignments(state, "blue", trace);
    expect(state.teams.blue.goal).toBe("GROUP");
    const plan = buildTeamPlan(state, "blue");
    expect(plan.primary.id).toBe("call:group");
    expect(plan.primary.forced).toBe(true);
    expect(state.champions.filter((c) => c.team === "blue").every((c) => c.job === "group")).toBe(true);
    const blueAssignments = trace.filter((e) => e.type === "assignment" && e.team === "blue");
    expect(blueAssignments.length).toBeGreaterThanOrEqual(5);
    expect(blueAssignments.every((e) => e.chosen === "group")).toBe(true);
    expect(blueAssignments.some((e) => e.node === "assign.group.coach_call")).toBe(true);

    // Red receives no call.
    updateTeamStrategy(state, "red", trace);
    updateAssignments(state, "red", trace);
    expect(state.teams.red.goal).toBe("LANE");
    expect(state.champions.filter((c) => c.team === "red").every((c) => c.job !== "group")).toBe(true);

    // Call expiry after 24 s.
    state.tick = 300;
    consumeCoachCalls(state, cfg(7), trace);
    expect(state.activeCalls).toHaveLength(0);
    expect(activeCallBias(state, "blue", "group")).toBe(0);

    // DEFEND lane call.
    const defendState = fresh(7);
    defendState.tick = 10;
    defendState.t = 1;
    const defendTrace: RichTrace[] = [];
    applyCoachCall(defendState, { t: 0, team: "blue", kind: "defend", lane: "top" }, defendTrace);
    updateTeamStrategy(defendState, "blue", defendTrace);
    updateAssignments(defendState, "blue", defendTrace);
    expect(buildTeamPlan(defendState, "blue").primary.id).toBe("call:defend:top");
    expect(defendState.teams.blue.goal).toBe("DEFEND");
    expect(defendState.champions.some((c) => c.team === "blue" && c.job === "defend" && c.jobLane === "top")).toBe(true);
    expect(defendTrace.some((e) => e.type === "assignment" && e.chosen === "defend:top")).toBe(true);

    // RETREAT call: damaged heroes safely reset to base.
    const retreatState = fresh(7);
    retreatState.tick = 10;
    retreatState.t = 1;
    retreatState.minions = [];
    let offset = 0;
    for (const c of retreatState.champions) {
      if (c.team !== "blue") continue;
      c.hp = c.maxHp * 0.7;
      c.x = 10 + offset;
      c.y = 36 + (offset % 2);
      offset += 1;
    }
    const retreatTrace: RichTrace[] = [];
    applyCoachCall(retreatState, { t: 0, team: "blue", kind: "retreat" }, retreatTrace);
    updateTeamStrategy(retreatState, "blue", retreatTrace);
    updateAssignments(retreatState, "blue", retreatTrace);
    expect(retreatState.teams.blue.goal).toBe("RESET");
    expect(buildTeamPlan(retreatState, "blue").primary.id).toBe("call:retreat");
    expect(retreatState.champions.filter((c) => c.team === "blue").every((c) => c.job === "recall")).toBe(true);
  });
});

describe("MOBA AI decision system — dive safety, outplay, recall & baiting", () => {
  it("rejects unsafe tower dives and allows coordinated dives with numbers, CC/ult and escape", () => {
    // Unsafe 1v1 under the enemy outer tower.
    const state = fresh(7);
    parkAll(state);
    state.minions = [];
    const tower = structure(state, "red:mid:outer");
    const attacker = champ(state, "blue:mid");
    const target = champ(state, "red:mid");
    target.x = tower.x;
    target.y = tower.y;
    attacker.x = tower.x - 2;
    attacker.y = tower.y;
    const solo = diveSafety(state, attacker, target);
    expect(solo.safe).toBe(false);
    expect(solo.towerRisk || solo.willDrawTowerAggro).toBe(true);
    expect(solo.node).toBe("dive.numbers_down");
    expect(solo.reasons.join("; ")).toContain("tower aggro risk");

    // Coordinated 3v1 dive with CC, burst kill and support peel/escape.
    const coordinated = fresh(7);
    parkAll(coordinated);
    coordinated.minions = [];
    const tw = structure(coordinated, "red:mid:outer");
    const victim = champ(coordinated, "red:mid");
    victim.x = tw.x;
    victim.y = tw.y;
    victim.level = 5;
    victim.hp = victim.maxHp * 0.12;
    const top = champ(coordinated, "blue:top");
    const jungle = champ(coordinated, "blue:jungle");
    const support = champ(coordinated, "blue:support");
    top.level = 5;
    top.x = tw.x - 2.5;
    top.y = tw.y;
    jungle.level = 5;
    jungle.x = tw.x - 1.8;
    jungle.y = tw.y + 1;
    support.level = 5;
    support.x = tw.x - 4.5;
    support.y = tw.y;
    const coordinatedDive = diveSafety(coordinated, top, victim);
    expect(coordinatedDive.safe).toBe(true);
    expect(coordinatedDive.node).toBe("dive.tower.coordinated");
    expect(coordinatedDive.killable).toBe(true);
    expect(coordinatedDive.ccAvailable).toBe(true);
    expect(coordinatedDive.escapeAvailable).toBe(true);
    expect(coordinatedDive.reasons.join("; ")).toContain("CC/ult ready");
    expect(coordinatedDive.reasons.join("; ")).toContain("escape/peel ready");

    // 2v1 under tower without CC/escape is still unsafe.
    const noCc = fresh(7);
    parkAll(noCc);
    noCc.minions = [];
    const tw2 = structure(noCc, "red:mid:outer");
    const target2 = champ(noCc, "red:mid");
    target2.x = tw2.x;
    target2.y = tw2.y;
    target2.hp = target2.maxHp * 0.35;
    const mid = champ(noCc, "blue:mid");
    const adc = champ(noCc, "blue:adc");
    mid.x = tw2.x - 2;
    mid.y = tw2.y;
    adc.x = tw2.x - 2;
    adc.y = tw2.y + 1;
    for (const c of noCc.champions) c.cds = { Q: 999, W: 999, R: 999 };
    const noCcDive = diveSafety(noCc, mid, target2);
    expect(noCcDive.safe).toBe(false);
    expect(noCcDive.node).toBe("dive.tower.no_cc");

    // Equal 1v1 away from towers is fine; outnumbered 1v2 is not.
    const open = fresh(7);
    parkAll(open);
    open.minions = [];
    const bm = champ(open, "blue:mid");
    const rm = champ(open, "red:mid");
    bm.x = 24;
    bm.y = 32;
    rm.x = 25.5;
    rm.y = 32;
    const fair = diveSafety(open, bm, rm);
    expect(fair.safe).toBe(true);
    expect(fair.node).toBe("dive.safe");
    expect(fair.towerRisk).toBe(false);
    const rj = champ(open, "red:jungle");
    rj.x = 26;
    rj.y = 32.5;
    const outnumbered = diveSafety(open, bm, rm);
    expect(outnumbered.safe).toBe(false);
    expect(outnumbered.node).toBe("dive.numbers_down");
  });

  it("kites between auto attacks to preserve ranged spacing", () => {
    const state = fresh(7);
    parkAll(state);
    state.minions = [];
    const adc = champ(state, "blue:adc");
    const target = champ(state, "red:top");
    adc.x = 37;
    adc.y = 37;
    target.x = 38.5;
    target.y = 37;
    target.hp = target.maxHp * 0.25;
    adc.cds = { Q: 999, W: 999, R: 999 };
    target.cds = { Q: 999, W: 999, R: 999 };
    state.t = 1;
    state.tick = 10;
    const read = readCombat(adc, state.t);
    expect(read.isRanged).toBe(true);
    const hooks = stubHooks();
    const directive = {
      anchorX: 37,
      anchorY: 37,
      mode: "fight" as const,
      allowStructure: false,
      holdStill: false,
      startedRecall: false,
      lane: null,
    };
    const initialDist = Math.hypot(adc.x - target.x, adc.y - target.y);
    runChampionMicro(state, adc, directive, hooks);
    expect(adc.intent).toBe("Fight");
    expect(adc.autoCd).toBeGreaterThan(state.t);
    // A ranged attack is a shot: the damage rides on it.
    expect(state.projectiles).toMatchObject([{ sourceId: adc.id, targetId: target.id, kind: "attack" }]);
    const afterAttackDist = Math.hypot(adc.x - target.x, adc.y - target.y);
    // Past the 0.2 s a 50-execution player needs after an attack before moving.
    state.t = 1.3;
    state.tick = 13;
    runChampionMicro(state, adc, directive, hooks);
    expect(adc.intent).toBe("Kite");
    const afterKiteDist = Math.hypot(adc.x - target.x, adc.y - target.y);
    expect(afterKiteDist).toBeGreaterThan(Math.max(initialDist, afterAttackDist) + 0.05);
    for (let i = 0; i < 5; i++) {
      state.tick += 1;
      state.t = state.tick / 10;
      stepCombat(state, hooks);
    }
    expect(target.hp).toBeLessThan(target.maxHp * 0.25);
  });

  it("evaluates cooldown-aware trades and role-specific formation positioning", () => {
    const state = fresh(7);
    parkAll(state);
    state.minions = [];
    const ally = champ(state, "blue:mid");
    const enemy = champ(state, "red:mid");
    ally.x = 24;
    ally.y = 32;
    enemy.x = 25.5;
    enemy.y = 32;
    ally.cds = { Q: 0, W: 0, R: 0 };
    enemy.cds = { Q: 999, W: 999, R: 999 };
    ally.level = enemy.level = 5; // a locked ultimate no longer counts as down
    const goodTrade = evaluateTrade(state, ally, enemy);
    expect(goodTrade.favorable).toBe(true);
    expect(goodTrade.enemyAbilitiesDown).toBe(3);
    expect(goodTrade.node).toBe("trade.favorable");
    expect(goodTrade.reasons.join("; ")).toContain("enemy CDs down 3");

    ally.cds = { Q: 999, W: 999, R: 999 };
    enemy.cds = { Q: 0, W: 0, R: 0 };
    const badTrade = evaluateTrade(state, ally, enemy);
    expect(badTrade.favorable).toBe(false);
    expect(badTrade.score).toBeLessThan(goodTrade.score);
    expect(badTrade.node).not.toBe("trade.favorable");

    // Formation: tank/frontline anchors ahead of ADC toward the enemy; support tethers to carry.
    const formation = fresh(7);
    const base = groupAnchor(formation, "blue");
    const adc = champ(formation, "blue:adc");
    const top = champ(formation, "blue:top");
    const support = champ(formation, "blue:support");
    adc.x = base.x + 2;
    adc.y = base.y - 1;
    top.x = base.x - 1;
    top.y = base.y + 1;
    support.x = base.x + 1;
    support.y = base.y + 2;
    for (const c of [adc, top, support]) {
      c.job = "group";
      c.jobLane = null;
      c.jobSinceTick = -100; // called long ago: teamwork delays following a fresh call
    }
    const dir = { x: NEXUS_POS.red.x - NEXUS_POS.blue.x, y: NEXUS_POS.red.y - NEXUS_POS.blue.y };
    const mag = Math.hypot(dir.x, dir.y);
    const nx = dir.x / mag;
    const ny = dir.y / mag;
    const topDir = computeDirective(formation, top);
    const adcDir = computeDirective(formation, adc);
    const supportDir = computeDirective(formation, support);
    expect(topDir.node).toBe("jobs.group.rally");
    expect(topDir.reason).toContain("front");
    expect(adcDir.reason).toContain("back");
    const topProj = (topDir.anchorX - base.x) * nx + (topDir.anchorY - base.y) * ny;
    const adcProj = (adcDir.anchorX - base.x) * nx + (adcDir.anchorY - base.y) * ny;
    expect(topProj).toBeGreaterThan(adcProj + 1.0);
    expect(Math.hypot(supportDir.anchorX - adc.x, supportDir.anchorY - adc.y)).toBeLessThan(3);
  });

  it("times recalls for low HP / item spikes and delays them while the enemy nexus is open", () => {
    const state = fresh(7);
    parkAll(state);
    state.minions = [];
    const adc = champ(state, "blue:adc");
    adc.x = 24;
    adc.y = 40;
    adc.hp = adc.maxHp * 0.3;
    adc.gold = 0;
    const lowHp = evaluateRecallUtility(state, adc, { phase: "mid" });
    expect(lowHp.shouldRecall).toBe(true);
    expect(lowHp.node).toBe("recall.low_hp");
    expect(lowHp.utility).toBeGreaterThan(0.9);

    adc.hp = adc.maxHp;
    adc.gold = 9999;
    const itemSpike = evaluateRecallUtility(state, adc, { phase: "mid" });
    expect(itemSpike.shouldRecall).toBe(true);
    expect(itemSpike.node).toBe("recall.item_spike");
    expect(itemSpike.reason).toContain("gold");

    adc.hp = adc.maxHp * 0.5;
    const openContext: RecallContext = { phase: "closeout", enemyNexusExposed: true };
    const openNexus = evaluateRecallUtility(state, adc, openContext);
    expect(openNexus.shouldRecall).toBe(false);
    expect(openNexus.node).toBe("recall.delayed_open_nexus");
    expect(openNexus.utility).toBeLessThan(0.55);

    const enemy = champ(state, "red:top");
    enemy.x = adc.x + 2;
    enemy.y = adc.y;
    adc.hp = adc.maxHp * 0.3;
    const unsafe = evaluateRecallUtility(state, adc, { phase: "mid" });
    expect(unsafe.utility).toBe(0);
    expect(unsafe.safe).toBe(false);
    expect(unsafe.node).toBe("recall.unsafe");

    adc.x = FOUNTAIN.blue.x;
    adc.y = FOUNTAIN.blue.y;
    adc.hp = adc.maxHp * 0.4;
    const inBase = evaluateRecallUtility(state, adc, { phase: "mid" });
    expect(inBase.utility).toBeCloseTo(0.98, 2);
    expect(inBase.node).toBe("recall.fountain_wait");
  });

  it("baits a dive near its own tower, peels for the carry, and retreats when isolated and low", () => {
    const state = fresh(7);
    parkAll(state);
    state.minions = [];
    const ownTower = structure(state, "blue:top:outer");
    const top = champ(state, "blue:top");
    const allyMid = champ(state, "blue:mid");
    const enemyTop = champ(state, "red:top");
    // Spread down the lane: the top lane runs north-south here.
    top.x = ownTower.x + 0.5;
    top.y = ownTower.y + 1;
    top.hp = top.maxHp * 0.35;
    allyMid.x = ownTower.x + 0.5;
    allyMid.y = ownTower.y + 3;
    enemyTop.x = ownTower.x + 0.5;
    enemyTop.y = ownTower.y + 2;
    const bait = evaluateSurvival(state, top);
    expect(bait.bait).toBe(true);
    expect(bait.shouldRetreat).toBe(false);
    expect(bait.node).toBe("survival.hold.bait_tower");
    expect(bait.scores.some((s) => s.id === "bait" && s.score === 1)).toBe(true);

    // Isolate the low-HP hero: now survival retreats and records a decision node.
    allyMid.x = 20;
    allyMid.y = 35;
    top.hp = top.maxHp * 0.25;
    const isolated = evaluateSurvival(state, top);
    expect(isolated.shouldRetreat).toBe(true);
    expect(isolated.started).toBe(true);
    expect(isolated.node.startsWith("survival.retreat.")).toBe(true);
    expect(isolated.reason).toContain("%");

    // Recovery clears the retreat flag once safe and healthy.
    top.retreating = true;
    enemyTop.x = FOUNTAIN.red.x;
    enemyTop.y = FOUNTAIN.red.y;
    top.hp = top.maxHp * 0.9;
    const recovered = evaluateSurvival(state, top);
    expect(recovered.cleared).toBe(true);
    expect(recovered.shouldRetreat).toBe(false);
    expect(recovered.node).toBe("survival.clear.recovered");

    // Support peel threat: enemy diving the low-HP ADC.
    const peelState = fresh(7);
    parkAll(peelState);
    peelState.minions = [];
    const carry = champ(peelState, "blue:adc");
    const support = champ(peelState, "blue:support");
    const diver = champ(peelState, "red:jungle");
    carry.x = 37;
    carry.y = 37;
    carry.hp = carry.maxHp * 0.35;
    support.x = 37;
    support.y = 39;
    diver.x = 38;
    diver.y = 37;
    expect(findPeelThreat(peelState, support)?.id).toBe("red:jungle");
    diver.x = 5;
    diver.y = 5;
    expect(findPeelThreat(peelState, support)).toBeNull();
  });
});

describe("MOBA AI decision system — trace richness, determinism & checkpoints", () => {
  it("emits labelled decision-tree nodes, phase/plan context and ranked scores across layers", () => {
    const r = simulateMoba(cfg(17, { ai_trace: true }), { noFrames: true, untilTick: 2000 });
    const trace = r.aiTrace as RichTrace[];
    expect(trace.length).toBeGreaterThan(20);

    const goalTraces = trace.filter((e) => e.type === "goal");
    expect(goalTraces.length).toBeGreaterThan(0);
    for (const ev of goalTraces) {
      expect(typeof ev.node).toBe("string");
      expect(typeof ev.phase).toBe("string");
      expect((ev.scores ?? []).length).toBeGreaterThan(0);
      expect(ev.reason.length).toBeGreaterThan(5);
      expect(Array.isArray(ev.path)).toBe(true);
    }
    expect(goalTraces.some((e) => (e.node ?? "").startsWith("objective."))).toBe(true);

    const assignments = trace.filter((e) => e.type === "assignment");
    expect(assignments.length).toBeGreaterThan(10);
    expect(assignments.some((e) => (e.node ?? "").startsWith("assign."))).toBe(true);
    for (const ev of assignments) {
      expect(typeof ev.node).toBe("string");
      expect((ev.node ?? "").length).toBeGreaterThan(3);
      expect(["early", "mid"]).toContain(ev.phase);
      expect(typeof ev.plan).toBe("string");
      expect(ev.layer).toBe("assignment");
      expect((ev.scores ?? []).length).toBeGreaterThanOrEqual(1);
      expect(ev.reason).toContain("team goal");
      expect(ev.confidence).toBeGreaterThanOrEqual(0);
    }
    expect(assignments.some((e) => (e.scores ?? []).length >= 3)).toBe(true);

    const recalls = trace.filter((e) => e.type === "recall");
    expect(recalls.length).toBeGreaterThan(0);
    expect(recalls.every((e) => e.node === "jobs.recall.start" && e.layer === "jobs")).toBe(true);

    const retreats = trace.filter((e) => e.type === "retreat");
    expect(retreats.length).toBeGreaterThan(0);
    expect(retreats.some((e) => (e.node ?? "").startsWith("survival.retreat."))).toBe(true);
    expect(retreats.every((e) => e.layer === "survival" && (e.scores ?? []).length >= 4)).toBe(true);

    // Utility selection keeps labelled nodes, ranked scores and commitment hysteresis.
    const utility = selectUtility<number>(
      "test.node",
      [
        { id: "a", value: 1, score: 0.4, node: "test.a" },
        { id: "b", value: 2, score: 0.5, node: "test.b" },
      ],
      { currentId: "a", stayBonus: 0.2, switchThreshold: 0.05 },
    );
    expect(utility?.chosen.id).toBe("a");
    expect(utility?.path).toEqual(["test.node", "test.a"]);
    expect(utility?.scores[0]?.score).toBeCloseTo(0.6, 2);
  });

  it("is deterministic and resumes from checkpoints with byte-identical state and events", () => {
    const config = cfg(17, { ai_trace: true });
    const a = simulateMoba(config, { noFrames: true, untilTick: 1200 });
    const b = simulateMoba(config, { noFrames: true, untilTick: 1200 });
    expect(a.digest).toBe(b.digest);
    expect(canonicalJSON(a.state)).toBe(canonicalJSON(b.state));
    expect(canonicalJSON(a.events)).toBe(canonicalJSON(b.events));
    expect(canonicalJSON(a.aiTrace)).toBe(canonicalJSON(b.aiTrace));

    const callConfig = cfg(5, {
      calls: [
        { t: 60, team: "blue", kind: "group" },
        { t: 140, team: "blue", kind: "push", lane: "top" },
      ],
    });
    const checkpoint = createMobaCheckpoint(callConfig, 600);
    const full = runMoba(callConfig, { noFrames: true, untilTick: 1200 });
    const resumed = runMoba(callConfig, { startFrom: checkpoint, noFrames: true, untilTick: 1200 });
    expect(canonicalJSON(resumed.state)).toBe(canonicalJSON(full.state));
    const tail = full.events.filter((e) => e.seq >= checkpoint.state.eventSeq);
    expect(canonicalJSON(resumed.events)).toBe(canonicalJSON(tail));

    // Seeded human-timing / imperfection helpers are pure and keyed only by seed/tick/id.
    const n1 = seededNoise(11, 505, idHash("blue:top"), 5, 0.1, 30);
    const n2 = seededNoise(11, 505, idHash("blue:top"), 5, 0.1, 30);
    expect(n1).toBe(n2);
    expect(Math.abs(n1)).toBeLessThanOrEqual(0.1);
    expect(decisionDue(11, 512, "blue:top", 101, 3, 5)).toBe(decisionDue(11, 512, "blue:top", 101, 3, 5));
  });
});
