import { dist } from "../combat.js";
import { chooseCampForChampion } from "../camp_ai_helpers.js";
import { closestLanePoint, FOUNTAIN, NEXUS_POS } from "../map.js";
import { ROLE_HOME_LANE, enemyOf } from "../rules.js";
import {
  LANES,
  type JobKind,
  type Lane,
  type MobaAiTrace,
  type MobaChampion,
  type MobaState,
  type MobaTeam,
} from "../types.js";
import { laneAnchor, type AnchorKind } from "./anchors.js";
import { idHash, pushAiTrace, seededNoise } from "./decision.js";
import { evaluateRecallUtility, readCombat, type CombatRead } from "./outplay.js";
import { locatedEnemies } from "./perception.js";
import { buildTeamPlan, type ObjectiveScoringHook, type TeamPlan } from "./objectives.js";
import { activeCallBias } from "./strategy.js";
import {
  buildTeamView,
  canAffordNextItem,
  championLane,
  hpRatio,
  inOwnFountain,
  localFight,
  type LaneView,
  type TeamView,
} from "./valuations.js";

export interface JobCandidate {
  kind: JobKind;
  lane: Lane | null;
  utility: number;
  node?: string;
  reasons?: string[];
}

interface Assigned {
  champId: string;
  kind: JobKind;
  lane: Lane | null;
}

interface PreparedChampion {
  c: MobaChampion;
  candidates: JobCandidate[];
  read: CombatRead;
}

function anchorForKind(kind: JobKind, lane: Lane, fallback: AnchorKind): AnchorKind {
  if (kind === "farm") return "farm";
  if (kind === "push") return "push";
  if (kind === "defend") return "defend";
  if (kind === "split") return "split";
  if (kind === "gank") return "gank";
  return fallback;
}

function affinity(c: MobaChampion, lane: Lane, phase: TeamPlan["phase"]): number {
  const home = ROLE_HOME_LANE[c.slot];
  const early = phase.phase === "early";
  if (c.slot === "jungle") return 0.03;
  if (home === lane) {
    const base = c.slot === "support" ? 0.11 : 0.2;
    return early ? base : base - 0.04;
  }
  return early ? -0.12 : -0.07;
}

function travelPenalty(c: MobaChampion, state: MobaState, team: MobaTeam, lane: Lane, kind: JobKind): number {
  const anchor = laneAnchor(state, team, lane, anchorForKind(kind, lane, "farm"));
  return Math.min(1, dist(c.x, c.y, anchor.x, anchor.y) / 44) * 0.22;
}

function pairBonus(state: MobaState, c: MobaChampion, lane: Lane): number {
  if (c.slot !== "support" && c.slot !== "adc") return 0;
  for (const a of state.champions) {
    if (!a.alive || a.team !== c.team || a.id === c.id) continue;
    if (c.slot === "support" && a.slot === "adc" && championLane(a).lane === lane) return 0.07;
    if (c.slot === "adc" && a.slot === "support" && championLane(a).lane === lane) return 0.03;
  }
  return 0;
}

function fmtChoice(kind: JobKind, lane: Lane | null): string {
  return kind + (lane ? `:${lane}` : "");
}

const GANK_OPENING = 0.3;
const GANK_ARRIVE_S = 8;

/**
 * A lane enemy seen past the river whom the jungler can reach within 8 s.
 * ponytail: straight-line time; walk the nav path if ganks start through walls.
 */
export function gankOpening(state: MobaState, c: MobaChampion, lane: Lane): boolean {
  return locatedEnemies(state, c.team).some((e) => {
    const at = closestLanePoint(e.x, e.y);
    const past = c.team === "blue" ? at.s < 0.47 : at.s > 0.53;
    return past && at.lane === lane && at.dist < 6 && dist(c.x, c.y, e.x, e.y) / Math.max(0.1, c.stats.ms) <= GANK_ARRIVE_S;
  });
}

/**
 * Base utility candidates for one hero. Independent of other assignments so it
 * can be computed once per assignment tick and consumed by the greedy rounds.
 */
function buildCandidates(
  state: MobaState,
  c: MobaChampion,
  view: TeamView,
  plan: TeamPlan,
  team: MobaTeam,
  read: CombatRead,
): JobCandidate[] {
  const ai = state.teams[team];
  const enemy = enemyOf(team);
  const phase = plan.phase;
  const pressure = plan.lanePressure;
  const enemyNexus = state.structures.find((s) => s.team === enemy && s.structureKind === "nexus");
  const out: JobCandidate[] = [];
  const ratio = hpRatio(c);
  const enemyOnMap = state.champions.filter((e) => e.alive && e.team === enemy).length;
  const groupCall = activeCallBias(state, team, "group") > 0;
  const retreatCall = activeCallBias(state, team, "retreat") > 0;

  const recall = evaluateRecallUtility(state, c, {
    phase: phase.phase,
    enemyNexusExposed: phase.enemyNexusExposed,
    teamReset: retreatCall || ai.goal === "RESET",
  });
  if (recall.utility > 0) {
    out.push({
      kind: "recall",
      lane: ROLE_HOME_LANE[c.slot],
      utility: recall.utility,
      node: recall.node,
      reasons: [recall.reason],
    });
  }
  if (retreatCall && !recall.safe) {
    out.push({
      kind: "retreat",
      lane: ROLE_HOME_LANE[c.slot],
      utility: 0.93,
      node: "assign.retreat.reset_call",
      reasons: ["team reset requested while recall unsafe"],
    });
  }

  // From fountain, only wait/shop unless already healthy and stocked.
  if (inOwnFountain(team, c.x, c.y)) {
    if (ratio < 0.82 || (canAffordNextItem(c) && c.gold >= 400)) {
      return out.length > 0 ? out : [{ kind: "recall", lane: ROLE_HOME_LANE[c.slot], utility: 0.95, node: "recall.fountain_wait", reasons: ["healing/shopping in base"] }];
    }
  }

  for (const lane of LANES) {
    const lv: LaneView = view.lanes[lane];
    const p = pressure[lane];
    const d = ai.desires[lane];
    const aff = affinity(c, lane, phase);
    const travel = travelPenalty(c, state, team, lane, "farm");
    const inLane = championLane(c).lane === lane && championLane(c).dist < 8;
    const pair = pairBonus(state, c, lane);
    const defendCall = activeCallBias(state, team, "defend", lane);
    const pushCall = activeCallBias(state, team, "push", lane);
    const splitCall = activeCallBias(state, team, "split", lane);

    // Farm / hold lane.
    let farmBase = 0.51;
    if (c.slot === "jungle") farmBase = 0.32;
    if (c.slot === "support") farmBase = 0.54;
    let farm =
      farmBase +
      d.farm * 0.22 +
      aff +
      (inLane ? 0.04 : 0) -
      travel * 0.75 +
      pair +
      (lv.ourMinions + lv.enemyMinions > 0 ? 0.035 : 0) +
      (phase.phase === "early" ? 0.03 : phase.phase === "closeout" ? -0.05 : 0);
    if (ratio < 0.35) farm -= 0.08;
    if (c.slot === "jungle" && phase.phase === "early") farm -= 0.05;
    if (p.threat > 0.4 && p.enemyChampions > p.allyChampions) farm -= 0.06;
    if (groupCall) farm -= 0.2;
    out.push({
      kind: "farm",
      lane,
      utility: farm,
      node: `assign.farm.${c.slot}.${lane}`,
      reasons: [`farm desire ${d.farm.toFixed(2)}`, `affinity ${aff.toFixed(2)}`, `travel ${travel.toFixed(2)}`],
    });

    // Defend: only meaningful when there is pressure or a call.
    let defend =
      0.1 +
      d.defend * 0.82 +
      aff * 0.55 -
      travel * 0.95 +
      (ai.goal === "DEFEND" && lv.threat >= 0.3 ? 0.1 : 0) +
      (plan.primary.kind === "defend" && (plan.primary.lane === lane || plan.primary.lane === null) ? 0.28 : 0) +
      (phase.ownNexusExposed ? 0.08 : 0) +
      defendCall * 1.05 +
      pair;
    if (defendCall > 0) defend += 0.4;
    if (p.threat < 0.1 && defendCall === 0) defend -= 0.12;
    if (phase.ownNexusExposed && plan.primary.kind === "defend" && lv.enemyChampions > 0) defend += 0.12;
    out.push({
      kind: "defend",
      lane,
      utility: defend,
      node: `assign.defend.${lane}`,
      reasons: [`threat ${(p.threat * 100).toFixed(0)}%`, `defend desire ${d.defend.toFixed(2)}`],
    });

    // Push / siege.
    const anchorPush = laneAnchor(state, team, lane, "push");
    const waveAtEnemyTower = lv.ourMinions > 0 && localFight(state, team, anchorPush.x, anchorPush.y, 9).alliedMinions > 0;
    let push =
      0.15 +
      d.push * 0.85 +
      aff * 0.8 -
      travel * 0.9 +
      pushCall * 1.15 +
      (ai.goal === "PUSH" ? 0.06 : 0) +
      (plan.primary.kind === "tower" && plan.primary.lane === lane ? 0.24 : 0) +
      (plan.primary.kind === "push" && plan.primary.lane === lane ? 0.3 : 0);
    if (pushCall > 0) push += 0.35;
    if (lv.enemyChampions > 0 && view.lead < 0.12) push -= 0.12;
    if (!waveAtEnemyTower && pushCall === 0) push -= 0.2;
    if (ratio < 0.35) push -= 0.08;
    if (phase.phase === "early" && pushCall === 0 && plan.primary.kind !== "tower" && plan.primary.kind !== "push") push -= 0.04;
    if (groupCall) push -= 0.22;
    out.push({
      kind: "push",
      lane,
      utility: push,
      node: `assign.push.${lane}`,
      reasons: [
        `push desire ${d.push.toFixed(2)}`,
        waveAtEnemyTower ? "wave at enemy tower" : "no wave at enemy tower",
        `enemy defenders ${p.enemyChampions}`,
      ],
    });

    // Gank / roam window: driven by lane kill-window map and jungle/support identity.
    const gankBase = c.slot === "jungle" ? 0.37 : c.slot === "support" ? 0.23 : c.slot === "mid" ? 0.16 : 0.05;
    let gank =
      gankBase +
      (c.slot === "jungle" && gankOpening(state, c, lane) ? GANK_OPENING : 0) +
      p.killWindow * 0.55 +
      aff * 0.15 -
      travel * 0.8 +
      (plan.primary.kind === "gank" && plan.primary.lane === lane ? 0.22 : 0);
    if (ratio < 0.35) gank -= 0.15;
    if (phase.phase === "early" && c.slot === "adc") gank -= 0.04;
    if (groupCall) gank -= 0.15;
    if (c.slot === "support") {
      for (const a of state.champions) {
        if (!a.alive || a.team !== team || a.id === c.id || a.slot !== "adc") continue;
        const adcLane = championLane(a).lane;
        if (adcLane !== lane && pressure[adcLane].threat > 0.32) gank -= 0.12;
      }
    }
    out.push({
      kind: "gank",
      lane,
      utility: gank,
      node: `assign.gank.${lane}`,
      reasons: [`kill window ${(p.killWindow * 100).toFixed(0)}%`, `roam base ${gankBase.toFixed(2)}`],
    });

    // Split push: mostly a top/mid/ADC call response.
    if (c.slot !== "jungle" && c.slot !== "support") {
      const planSplit = plan.primary.kind === "split" && plan.primary.lane === lane;
      let split =
        0.04 +
        splitCall * 1.5 +
        (splitCall > 0 ? 0.45 : 0) +
        (planSplit ? 0.35 : 0) +
        (ai.goal === "PUSH" ? 0.1 : 0) +
        aff * 0.35 +
        (p.enemyChampions === 0 && lv.ourMinions > 0 ? 0.08 : 0) +
        (phase.goldLead < -0.05 ? 0.08 : 0) -
        travel * 0.9 -
        (phase.enemyNexusExposed ? 0.25 : 0) -
        (phase.ownNexusExposed ? 0.2 : 0);
      if (groupCall) split -= 0.3;
      out.push({
        kind: "split",
        lane,
        utility: split,
        node: `assign.split.${lane}`,
        reasons: [
          planSplit ? "plan split lane" : "side-lane pressure",
          splitCall > 0 ? "coach split call" : `enemy in lane ${p.enemyChampions}`,
        ],
      });
    }
  }

  // Jungle role: clear neutral camps and river objectives when available.
  if (c.slot === "jungle") {
    const campTarget = chooseCampForChampion(state, c, { preferCamps: true });
    if (campTarget) {
      const targetIsObjective = campTarget.kind === "objective";
      const ownSide = campTarget.kind === "camp" && campTarget.side === team;
      let jungle = 0.54;
      if (ownSide) jungle += 0.08;
      if (campTarget.archetype === "buff") jungle += 0.06;
      if (targetIsObjective) jungle += 0.08;
      jungle -= Math.min(1, dist(c.x, c.y, campTarget.x, campTarget.y) / 40) * 0.12;
      if (phase.phase === "early") jungle += 0.1;
      else if (phase.phase === "mid") jungle += 0.02;
      else if (phase.phase === "closeout") jungle -= 0.14;
      if (ratio < 0.32) jungle -= 0.22;
      if (ai.goal === "GROUP") jungle -= 0.16;
      if (ai.goal === "RESET") jungle -= 0.18;
      if (groupCall) jungle -= 0.32;
      if (retreatCall) jungle -= 0.32;
      out.push({
        kind: "jungle",
        lane: null,
        utility: jungle,
        node: `assign.jungle.${campTarget.kind}`,
        reasons: [
          `target ${campTarget.name} (${Math.round(campTarget.hp)}/${campTarget.maxHp} hp)`,
          targetIsObjective ? "river objective" : ownSide ? "own-side camp" : "enemy-side camp",
        ],
      });
    }
  }

  // Group / close-out.
  let teamNear = 0;
  for (const a of state.champions) {
    if (a.id === c.id || a.team !== team || !a.alive) continue;
    if (dist(a.x, a.y, c.x, c.y) <= 12) teamNear += 1;
  }
  const activeSpikes = plan.powerSpikes.filter((s) => s.active);
  const spikeScore = activeSpikes.length > 0 ? Math.max(...activeSpikes.map((s) => s.score)) : 0;
  let group =
    (ai.goal === "CLOSE" ? 0.3 : ai.goal === "GROUP" ? 0.44 : 0.04) +
    activeCallBias(state, team, "group") * 0.9 +
    (plan.primary.kind === "nexus" || plan.primary.kind === "group" ? 0.22 : 0) +
    (plan.primary.kind === "extra" &&
    plan.primary.extra?.kind === "objective" &&
    plan.primary.extra.suggestedJob === "group"
      ? 0.28
      : 0) +
    (phase.phase === "early" ? -0.02 : phase.phase === "mid" ? 0.05 : phase.phase === "late" ? 0.1 : 0.12) +
    spikeScore * 0.08 +
    (plan.manAdvantage > 0 ? 0.08 : 0) +
    teamNear * 0.012 -
    (ratio < 0.3 ? 0.05 : 0);
  if (groupCall) group = Math.max(group, 1.08);
  if (ai.goal === "GROUP" && !groupCall) group += 0.16;
  out.push({
    kind: "group",
    lane: null,
    utility: group,
    node: groupCall ? "assign.group.coach_call" : "assign.group.objective",
    reasons: [
      `goal ${ai.goal}`,
      `plan ${plan.primary.id}`,
      spikeScore > 0.55 ? "power spike window" : "neutral spike",
      `allies near ${teamNear}`,
    ],
  });

  if (enemyNexus?.exposed) {
    const travelToNexus = Math.min(1, dist(c.x, c.y, enemyNexus.x, enemyNexus.y) / 55);
    const close =
      0.46 +
      (ai.goal === "CLOSE" ? 0.34 : 0) +
      (plan.primary.kind === "nexus" ? 0.3 : 0) +
      (groupCall ? 0.08 : 0) +
      (1 - enemyNexus.hp / Math.max(1, enemyNexus.maxHp)) * 0.1 -
      travelToNexus * 0.12;
    out.push({
      kind: "close",
      lane: null,
      utility: close,
      node: "assign.close.exposed_nexus",
      reasons: [`enemy nexus ${(enemyNexus.hp / enemyNexus.maxHp * 100).toFixed(0)}%`, "open nexus priority"],
    });
  }

  // Extra objective hook bonuses (jungle camps etc.).
  for (const extra of plan.extraObjectives) {
    if (!extra.suggestedJob) continue;
    for (const cand of out) {
      if (cand.kind !== extra.suggestedJob) continue;
      if (extra.lane !== null && extra.lane !== cand.lane) continue;
      cand.utility += extra.value * 0.4;
      if (cand.reasons) cand.reasons.push(`extra objective ${extra.id}`);
    }
  }

  // Goal / call pressure: coherent macro overrides.
  for (const cand of out) {
    const laneJob = cand.kind === "farm" || cand.kind === "push" || cand.kind === "defend" || cand.kind === "gank" || cand.kind === "split";
    if (groupCall && laneJob) cand.utility -= 0.28;
    if (retreatCall) {
      if (cand.kind !== "recall" && cand.kind !== "retreat") {
        cand.utility -= cand.kind === "close" && enemyNexus?.exposed ? 0.05 : 0.26;
      }
    }
    if (ai.goal === "RESET" && cand.kind !== "recall" && cand.kind !== "retreat") {
      cand.utility -= cand.kind === "close" && enemyNexus?.exposed ? 0.05 : 0.22;
    }
    if (ai.goal === "GROUP" && !groupCall && laneJob) cand.utility -= 0.12;
    if (enemyOnMap === 0) {
      if (cand.kind === "push" || cand.kind === "close" || cand.kind === "split") cand.utility += 0.16;
      if (cand.kind === "farm") cand.utility -= 0.08;
      if (cand.kind === "gank") cand.utility -= 0.25;
    }
  }
  return out;
}

function desiredJobCount(plan: TeamPlan, kind: JobKind): number {
  return plan.desiredCounts[kind] ?? 0;
}

function coveragePenalty(assignments: Assigned[], cand: JobCandidate, ai: MobaState["teams"]["blue"], plan: TeamPlan): number {
  if (cand.kind === "farm" || cand.kind === "push" || cand.kind === "defend") {
    const n = assignments.filter(
      (a) => a.lane === cand.lane && (a.kind === "farm" || a.kind === "push" || a.kind === "defend"),
    ).length;
    return 0.17 * n;
  }
  const count = (kind: JobKind) => assignments.filter((a) => a.kind === kind).length;
  if (cand.kind === "gank") {
    const n = count("gank");
    const cap = desiredJobCount(plan, "gank");
    return 0.13 * n + (cap > 0 && n >= cap ? 0.2 : 0) + (plan.phase.phase === "early" && n >= 1 ? 0.12 : 0);
  }
  if (cand.kind === "split") {
    const n = count("split");
    const cap = desiredJobCount(plan, "split");
    return 0.34 * n + (cap > 0 && n >= cap ? 0.25 : 0);
  }
  if (cand.kind === "group") {
    const n = count("group");
    const cap = desiredJobCount(plan, "group");
    if (ai.goal === "CLOSE" || plan.primary.kind === "nexus") return 0.008 * n;
    if (cap >= 5) return 0.012 * n;
    if (n >= cap) return 0.34 + 0.06 * (n - cap) + 0.03 * n;
    return 0.03 * n;
  }
  if (cand.kind === "close") return 0.008 * count("close");
  if (cand.kind === "retreat") return 0.1 * count("retreat");
  if (cand.kind === "jungle") return 0.42 * count("jungle");
  return 0;
}

function championOrder(state: MobaState, team: MobaTeam): MobaChampion[] {
  // Deterministic role ordering: jungle roams first (early assignment), then
  // laners by role order so coverage is natural and reproducible.
  const order: Record<string, number> = { top: 0, mid: 1, adc: 2, support: 3, jungle: 4 };
  return state.champions
    .filter((c) => c.team === team)
    .slice()
    .sort((a, b) => (order[a.slot] ?? 9) - (order[b.slot] ?? 9) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Constrained greedy team assignment. Each round picks the highest marginal
 * (hero, job) pair; lane coverage, phase composition caps, commitment windows
 * and switching costs are applied as assignments fill. Deterministic by hero
 * order + job order + seeded utility noise.
 */
const isTeamJob = (job: string): boolean => job === "group" || job === "close" || job === "defend";

export function updateAssignments(
  state: MobaState,
  team: MobaTeam,
  trace?: MobaAiTrace[],
  options?: { hook?: ObjectiveScoringHook },
): void {
  const ai = state.teams[team];
  const view = buildTeamView(state, team);
  const plan = buildTeamPlan(state, team, { view, hook: options?.hook });
  const phase = plan.phase;
  const enemy = enemyOf(team);
  const enemyNexus = state.structures.find((s) => s.team === enemy && s.structureKind === "nexus");
  const champs = championOrder(state, team);
  const assignments: Assigned[] = [];
  const pending: MobaChampion[] = [];
  const prepared = new Map<string, PreparedChampion>();

  for (const c of champs) {
    if (!c.alive) {
      c.job = "none";
      c.jobLane = null;
      c.jobExpiresTick = 0;
      continue;
    }
    if (c.recallStartTick !== null) {
      c.job = "recall";
      c.jobLane = ROLE_HOME_LANE[c.slot];
      c.jobUtility = 2;
      c.anchorX = FOUNTAIN[team].x;
      c.anchorY = FOUNTAIN[team].y;
      assignments.push({ champId: c.id, kind: "recall", lane: c.jobLane });
      continue;
    }
    const read = readCombat(c, state.t);
    prepared.set(c.id, {
      c,
      read,
      candidates: buildCandidates(state, c, view, plan, team, read),
    });
    pending.push(c);
  }

  const choiceScores = new Map<string, Array<{ id: string; score: number }>>();
  const choiceMeta = new Map<string, { node: string; reasons: string[]; confidence: number }>();
  const hasActiveCall = state.activeCalls.some((call) => call.team === team && call.expiresTick > state.tick);

  while (pending.length > 0) {
    let bestChoice: {
      champ: MobaChampion;
      cand: JobCandidate;
      score: number;
      scores: Array<{ id: string; score: number }>;
      node: string;
      reasons: string[];
      confidence: number;
    } | null = null;
    for (const c of pending) {
      const prep = prepared.get(c.id);
      if (!prep) continue;
      const scored = prep.candidates.map((cand) => {
        let score = cand.utility - coveragePenalty(assignments, cand, ai, plan);
        const same = c.job === cand.kind && c.jobLane === cand.lane;
        if (same) score += cand.kind === "recall" ? 0.3 : 0.13;
        const switchLock = phase.jobCommitTicks + (cand.kind === "recall" || cand.kind === "close" ? -1000 : 0);
        if (
          !same &&
          c.job !== "retreat" &&
          c.job !== "none" &&
          state.tick - c.jobSinceTick < switchLock &&
          cand.kind !== "recall" &&
          cand.kind !== "close" &&
          cand.kind !== "defend" &&
          !hasActiveCall
        ) {
          score -= 0.16;
        }
        // Never willingly abandon an open nexus unless urgent (recall/close/defend race).
        if (!same && c.job === "close" && enemyNexus?.exposed && cand.kind !== "close" && cand.kind !== "recall") {
          score -= 0.25;
        }
        // Seeded bounded individuality so deterministic agents are not lockstep clones.
        const candHash = idHash(fmtChoice(cand.kind, cand.lane));
        score += seededNoise(state.seed, state.tick, idHash(c.id) ^ candHash, 31, 0.012, 30);
        return { cand, score };
      });
      scored.sort(
        (a, b) =>
          b.score - a.score ||
          a.cand.kind.localeCompare(b.cand.kind) ||
          String(a.cand.lane).localeCompare(String(b.cand.lane)),
      );
      const top = scored[0];
      if (!top) continue;
      const scores = scored.slice(0, 4).map((s) => ({
        id: fmtChoice(s.cand.kind, s.cand.lane),
        score: Number(s.score.toFixed(2)),
      }));
      const second = scored[1]?.score ?? top.score - 0.5;
      const confidence = Math.max(0, Math.min(1, 0.5 + (top.score - second) * 0.5));
      if (
        !bestChoice ||
        top.score > bestChoice.score + 1e-9 ||
        (Math.abs(top.score - bestChoice.score) <= 1e-9 && c.id < bestChoice.champ.id)
      ) {
        bestChoice = {
          champ: c,
          cand: top.cand,
          score: top.score,
          scores,
          node: top.cand.node ?? `assign.${top.cand.kind}`,
          reasons: top.cand.reasons ?? [],
          confidence,
        };
      }
    }
    if (!bestChoice) break;
    choiceScores.set(bestChoice.champ.id, bestChoice.scores);
    choiceMeta.set(bestChoice.champ.id, {
      node: bestChoice.node,
      reasons: bestChoice.reasons,
      confidence: bestChoice.confidence,
    });
    assignments.push({ champId: bestChoice.champ.id, kind: bestChoice.cand.kind, lane: bestChoice.cand.lane });
    const idx = pending.findIndex((p) => p.id === bestChoice!.champ.id);
    pending.splice(idx, 1);
  }

  // Apply choices and emit traces for actual changes.
  for (const a of assignments) {
    const c = state.champions.find((x) => x.id === a.champId);
    if (!c) continue;
    const chosen = choiceScores.get(c.id) ?? [];
    const chosenScore = chosen[0]?.score ?? 0;
    const meta = choiceMeta.get(c.id);
    if (c.recallStartTick !== null) {
      c.job = "recall";
      c.jobLane = a.lane;
      c.jobUtility = 2;
      continue;
    }
    const previousJob = c.job;
    const changed = c.job !== a.kind || c.jobLane !== a.lane;
    const expiryFor = (kind: JobKind): number =>
      state.tick +
      (kind === "recall" ? 80 : kind === "gank" ? 100 : kind === "group" || kind === "split" ? 130 : kind === "retreat" ? 90 : kind === "jungle" ? 100 : 160);
    if (changed) {
      if (c.job === "retreat") c.retreating = false;
      c.job = a.kind;
      c.jobLane = a.lane;
      c.jobSinceTick = state.tick;
      // Moving between team jobs, the champion is already with the team: the call is not a new one.
      if (isTeamJob(a.kind) && !isTeamJob(previousJob)) c.calledTick = state.tick;
      c.jobUtility = chosenScore || 1;
      c.jobTargetId = null;
      c.jobExpiresTick = expiryFor(a.kind);
      pushAiTrace(trace, {
        tick: state.tick,
        t: state.t,
        team,
        type: "assignment",
        actor: c.id,
        chosen: fmtChoice(a.kind, a.lane),
        reason: `${meta?.node ?? `assign.${a.kind}`}: ${(meta?.reasons ?? []).join("; ") || "utility selection"}; team goal ${ai.goal} (${plan.primary.id}); phase ${phase.phase}; ${plan.node}`,
        scores: chosen,
        node: meta?.node,
        path: ["assignment.greedy", meta?.node ?? `assign.${a.kind}`],
        layer: "assignment",
        phase: phase.phase,
        plan: plan.primary.id,
        commitment: Math.max(0, phase.jobCommitTicks - (state.tick - c.jobSinceTick)),
        confidence: meta?.confidence ?? 0.5,
      });
    } else {
      c.jobUtility = chosenScore || c.jobUtility;
      c.jobExpiresTick = expiryFor(a.kind);
    }
    // Store the current anchor for UI/debug; jobs.ts recomputes it each tick from live state.
    if (a.kind === "jungle") {
      const target = chooseCampForChampion(state, c, { preferCamps: true });
      c.campTargetId = target?.id ?? null;
      if (target) {
        c.anchorX = target.x;
        c.anchorY = target.y;
      }
    } else if (previousJob === "jungle") {
      c.campTargetId = null;
    }
    if (a.kind === "close" && enemyNexus) {
      c.anchorX = enemyNexus.x;
      c.anchorY = enemyNexus.y;
    } else if (a.kind === "group") {
      const n = NEXUS_POS[enemy];
      c.anchorX = n.x;
      c.anchorY = n.y;
    } else if (a.lane) {
      if (a.kind === "recall" || a.kind === "retreat") {
        c.anchorX = FOUNTAIN[team].x;
        c.anchorY = FOUNTAIN[team].y;
      } else {
        const anchor = laneAnchor(state, team, a.lane, anchorForKind(a.kind, a.lane, "farm"));
        c.anchorX = anchor.x;
        c.anchorY = anchor.y;
      }
    }
  }
}
