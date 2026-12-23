import { canSee, dist, doomedByShots, isRooted, structureTargetable } from "../../combat.js";
import { chooseCampForChampion } from "../../camp_ai_helpers.js";
import { findCamp } from "../../camps.js";
import { enemyOf } from "../../rules.js";
import type { MobaCamp, MobaChampion, MobaMinion, MobaState, MobaStructure } from "../../types.js";
import { isChampionVisibleTo } from "../../vision.js";
import { followTicks, judgeDue } from "../skill.js";
import { farBehind } from "../engage.js";
import { decisionDue } from "../decision.js";
import { knownEnemies, LOCATION_S } from "../perception.js";
import { evaluateTrade, findPeelThreat, focusScore, humanThresholdNoise, type DiveSafety } from "../outplay.js";
import { hpRatio, inOwnFountain, localFight } from "../valuations.js";
import { finishIntent, ownTowerNear, targetCentricRatio, type MicroContext, type MicroPlan } from "./context.js";
import { moveHero, strikePoint } from "./movement.js";

/**
 * The best enemy minion in `maxDist`. With `leash`, only one that can be taken: in
 * attack range, or that close to the anchor and not only hit from under a tower. Choosing
 * first and rejecting afterwards made the target, and so the champion's direction, flicker.
 */
export function pickMinion(
  state: MobaState,
  c: MobaChampion,
  maxDist: number,
  lethalOnly: boolean,
  preferLowHp = true,
  leash?: { x: number; y: number; r: number },
): MobaMinion | null {
  const enemy = enemyOf(c.team);
  let best: MobaMinion | null = null;
  let bestScore = Infinity;
  const dmg = c.stats.atk;
  for (const m of state.minions) {
    if (!m.alive || m.team !== enemy) continue;
    const d = dist(c.x, c.y, m.x, m.y);
    if (d > maxDist) continue;
    if (leash && d > c.stats.range + 0.25 && (dist(m.x, m.y, leash.x, leash.y) > leash.r || !strikePoint(state, c, m, c.stats.range))) continue;
    const lethal = m.hp <= dmg * 1.06;
    if (lethalOnly && !lethal) continue;
    const score = (preferLowHp ? m.hp : 0) + d * (lethalOnly ? 1.1 : 2.2);
    // Sight last: it is the costly check.
    const better = score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && best && m.id < best.id);
    if (better && !doomedByShots(state, c, m) && canSee(state, c.team, m)) {
      best = m;
      bestScore = score;
    }
  }
  return best;
}

function nearestEnemyStructureToAnchor(state: MobaState, c: MobaChampion, anchor: { x: number; y: number }): MobaStructure | null {
  const enemy = enemyOf(c.team);
  let best: MobaStructure | null = null;
  let bestD = Infinity;
  for (const s of state.structures) {
    if (s.team !== enemy || !structureTargetable(state, s)) continue;
    const d = dist(anchor.x, anchor.y, s.x, s.y);
    if (d < bestD - 1e-9) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

export function canSiegeStructure(state: MobaState, c: MobaChampion, s: MobaStructure): boolean {
  const t = state.t;
  const fight = localFight(state, c.team, c.x, c.y, 9);
  // If the structure is focused on us and we're not comfortable, hand off / step out.
  const focused = s.targetId === c.id || (s.aggroChampionId === c.id && s.aggroUntil > t);
  if (focused && hpRatio(c) < 0.32 && fight.allyCount < 2) return false;
  if (!fight.towerUnsafe) return true;
  if (s.structureKind === "nexus") {
    // Exposed nexus: commit even with defenders present when grouped or racing.
    const nexusHp = s.hp / Math.max(1, s.maxHp);
    if (fight.allyCount >= 2 && nexusHp < 0.95) return true;
    if (fight.allyCount >= 1 && nexusHp < 0.4 && hpRatio(c) > 0.22) return true;
    return false;
  }
  const safeDive = s.structureKind === "tower" && fight.allyCount >= 2 && fight.enemyCount === 0 && hpRatio(c) > 0.5;
  return safeDive;
}

interface Focus {
  currentId: string | null;
  currentEnemy: MobaChampion | null;
  /** True on the champion's reaction tick, when it may switch targets. */
  focusDue: boolean;
  peelTarget: ReturnType<typeof findPeelThreat>;
}

type FocusPick = { e: MobaChampion; dive: DiveSafety; score: number };

/** The longest a peel threat may go unseen and still count as the same one. */
const PEEL_GAP_TICKS = 10;

/** A dive the tower would refuse at its edge is not planned at all, or it is retried every tick. */
const reachable = (state: MobaState, c: MobaChampion, e: MobaChampion): boolean => !!strikePoint(state, c, e, c.stats.range);

/**
 * Focus target selection with sticky memory (serialized in c.jobTargetId) and
 * a cadence set by the player's decision.
 */
function readFocus({ state, c, read }: MicroContext): Focus {
  // A carry in trouble is a call to peel: it is answered once the player has taken it in.
  const threat = findPeelThreat(state, c, 11);
  // A threat that drops out for a moment is still the same call: the delay does not start again.
  if (threat) c.peelCall = { id: threat.id, tick: c.peelCall?.id === threat.id ? c.peelCall.tick : state.tick, seenTick: state.tick };
  else if (c.peelCall && state.tick - c.peelCall.seenTick > PEEL_GAP_TICKS) c.peelCall = null;
  const peelTarget = threat && state.tick >= c.peelCall!.tick + followTicks(c) ? threat : null;
  const currentId = c.jobTargetId;
  const currentEnemy =
    currentId
      ? state.champions.find(
          (e) =>
            e.id === currentId &&
            e.alive &&
            e.team !== c.team &&
            isChampionVisibleTo(state, c.team, e) && // a target lost in fog is dropped
            dist(e.x, e.y, c.x, c.y) <= Math.max(read.range + 5.5, 10),
        ) ?? null
      : null;
  const focusDue = judgeDue(state, c, 101);
  return { currentId, currentEnemy, focusDue, peelTarget };
}

function chooseChampionTarget(
  ctx: MicroContext,
  focus: Focus,
  maxDist: number,
  safety: "strict" | "defend" | "none",
): FocusPick | null {
  const { state, c, mode, anchor, ratio, read, personality, nearOwnTower, getDive } = ctx;
  const { currentId, currentEnemy, focusDue, peelTarget } = focus;
  if (currentEnemy && !focusDue && safety !== "none") {
    const d = getDive(currentEnemy);
    const allowed =
      safety === "strict"
        ? d.safe || (ownTowerNear(state, c.team, currentEnemy.x, currentEnemy.y) && ratio > 0.3)
        : d.safe || ownTowerNear(state, c.team, currentEnemy.x, currentEnemy.y);
    if (allowed && reachable(state, c, currentEnemy)) return { e: currentEnemy, dive: d, score: 1 };
    return null;
  }
  const candidates = state.champions.filter(
    (e) =>
      e.alive &&
      e.team !== c.team &&
      dist(e.x, e.y, c.x, c.y) <= maxDist &&
      isChampionVisibleTo(state, c.team, e),
  );
  let best: FocusPick | null = null;
  let currentPick: FocusPick | null = null;
  for (const e of candidates) {
    const dive = getDive(e);
    const eNearOwnTower = ownTowerNear(state, c.team, e.x, e.y);
    const ratioAtTarget = localFight(state, c.team, e.x, e.y, 9).ratio * (eNearOwnTower ? 1.2 : 1);
    if (safety === "strict") {
      const allowed = dive.safe || (eNearOwnTower && ratioAtTarget >= 0.72 * personality.caution);
      if (!allowed) continue;
    } else if (safety === "defend") {
      const allowed =
        dive.safe ||
        (eNearOwnTower && ratioAtTarget >= 0.68 * personality.caution) ||
        (e.id === peelTarget?.id && ownTowerNear(state, c.team, c.x, c.y));
      if (!allowed) continue;
    }
    if (safety !== "none" && !reachable(state, c, e)) continue;
    const fs = focusScore(state, c, e, {
      read,
      currentTargetId: currentId,
      peelTargetId: peelTarget?.id ?? null,
      mode: mode === "farm" ? "farm" : mode === "push" ? "push" : mode === "defend" ? "defend" : "fight",
    });
    let score = fs.score;
    if (eNearOwnTower) score += 0.14;
    if (e.id === currentId) score += 0.06;
    if (safety === "defend" && nearOwnTower && eNearOwnTower) score += 0.18;
    if (mode === "push" && dist(e.x, e.y, anchor.x, anchor.y) > 10) score -= 0.15;
    const pick: FocusPick = { e, dive, score };
    if (e.id === currentId) currentPick = pick;
    if (!best || pick.score > best.score + 1e-9 || (Math.abs(pick.score - best.score) <= 1e-9 && e.id < best.e.id)) {
      best = pick;
    }
  }
  // Switch hysteresis: keep focused target unless challenger is clearly better.
  if (currentPick && best && currentPick.e.id !== best.e.id && currentPick.score + 0.12 >= best.score) {
    return currentPick;
  }
  return best;
}

function setChampionTarget(ctx: MicroContext, plan: MicroPlan, pick: FocusPick, reason: string, chase: boolean): void {
  plan.championTarget = pick.e;
  plan.championEngage = pick.e;
  plan.target = pick.e;
  plan.attackReason = reason;
  plan.shouldChase = chase;
  ctx.c.jobTargetId = pick.e.id;
}

/** Bait posture: low-ish HP near our tower with a winning local fight. */
function tryBait({ state, c, ratio, nearOwnTower, enemyChampsNear }: MicroContext, plan: MicroPlan): void {
  if (!plan.target && nearOwnTower && enemyChampsNear.length > 0 && ratio > 0.2 && ratio < 0.58) {
    const local = localFight(state, c.team, c.x, c.y, 9);
    const allyNear = state.champions.some(
      (a) => a.alive && a.team === c.team && a.id !== c.id && dist(a.x, a.y, c.x, c.y) <= 10,
    );
    if (allyNear && local.ratio * 1.2 >= 1.0) {
      plan.baiting = true;
      plan.attackReason = "Bait";
    }
  }
}

function retreatTargets(ctx: MicroContext, focus: Focus, plan: MicroPlan): boolean {
  const { state, c, safeAnchor } = ctx;
  const t = state.t;
  // Survival movement only; attack only if rooted and something is in range.
  const rooted = isRooted(c, t);
  if (rooted) {
    const pick = chooseChampionTarget(ctx, focus, Math.max(c.stats.range + 2, 7), "none");
    if (pick) {
      plan.championTarget = pick.e;
      plan.target = pick.e;
      plan.attackReason = "Rooted return damage";
    }
  }
  if (!plan.target) {
    if (inOwnFountain(c.team, c.x, c.y)) finishIntent(c, "In base");
    else {
      moveHero(state, c, safeAnchor.x, safeAnchor.y, false, ctx.directive.underTower);
      finishIntent(c, "Retreat");
    }
    return true;
  }
  return false;
}

function fightTargets(ctx: MicroContext, focus: Focus, plan: MicroPlan): void {
  const { state, c, directive, job, anchor, ratio, personality, enemyChampsNear, fight } = ctx;
  const { peelTarget } = focus;
  const maxDist = Math.max(c.stats.range + 3.5, 8.5);
  const pick = chooseChampionTarget(ctx, focus, maxDist, "strict");
  if (pick) {
    const effRatio = targetCentricRatio(ctx, pick.e);
    const threshold = (job === "gank" ? 0.9 : job === "close" ? 0.78 : 0.86) * personality.caution;
    const engage =
      effRatio >= threshold ||
      hpRatio(pick.e) < 0.3 ||
      (pick.dive.killable && effRatio >= 0.68) ||
      (pick.e.id === peelTarget?.id && c.slot === "support" && effRatio >= 0.62);
    if (engage) {
      setChampionTarget(ctx, plan, pick, job === "gank" ? "Gank" : job === "close" ? "Close fight" : "Fight", true);
    }
  }
  if (!plan.target && directive.allowStructure && (job === "close" || job === "group")) {
    // Close-out priority: hit the exposed nexus directly instead of clearing waves forever.
    const nearNexus = nearestEnemyStructureToAnchor(state, c, anchor);
    if (nearNexus && nearNexus.structureKind === "nexus" && nearNexus.exposed) {
      const dStruct = dist(c.x, c.y, nearNexus.x, nearNexus.y);
      const dAnchor = dist(anchor.x, anchor.y, nearNexus.x, nearNexus.y);
      if (
        dAnchor <= 10 &&
        dStruct <= Math.max(c.stats.range + 5.5, 10) &&
        ratio > 0.3 &&
        canSiegeStructure(state, c, nearNexus)
      ) {
        plan.target = nearNexus;
        plan.attackReason = "Take nexus";
      }
    }
  }
  if (directive.campId) {
    // Sent to an objective: no other camp or wave draws it away.
    const pit = findCamp(state, directive.campId);
    if (!plan.target && !directive.wardAt && pit?.alive && dist(c.x, c.y, pit.x, pit.y) <= 9) plan.campEngage = pit;
    return;
  }
  if (!plan.target && job === "jungle") {
    let camp = c.campTargetId ? findCamp(state, c.campTargetId) : null;
    if (!camp || !camp.alive || (camp.kind === "objective" && farBehind(state, c.team))) {
      camp = chooseCampForChampion(state, c, { preferCamps: true });
      c.campTargetId = camp?.id ?? null;
    }
    if (camp) plan.campEngage = camp;
  }
  if (!plan.target && job === "group" && !farBehind(state, c.team)) {
    let nearObjective: MobaCamp | null = null;
    let bestD = 9;
    for (const camp of state.camps ?? []) {
      if (!camp.alive || camp.kind !== "objective") continue;
      const d = dist(camp.x, camp.y, anchor.x, anchor.y);
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && nearObjective && camp.id < nearObjective.id)) {
        nearObjective = camp;
        bestD = d;
      }
    }
    if (nearObjective) plan.campEngage = nearObjective;
  }
  if (!plan.target && !plan.campEngage) {
    if (job === "gank" || job === "group" || job === "close") {
      const m = pickMinion(state, c, Math.max(c.stats.range + 2.5, 6.5), false, true, { ...anchor, r: 12 });
      if (m) {
        plan.target = m;
        plan.attackReason = "Clear wave";
        plan.shouldChase = dist(m.x, m.y, anchor.x, anchor.y) <= 12;
      } else if (enemyChampsNear.length === 0 || fight.ratio >= 1.0) {
        const nearStruct = nearestEnemyStructureToAnchor(state, c, anchor);
        if (nearStruct && directive.allowStructure) {
          const dStruct = dist(c.x, c.y, nearStruct.x, nearStruct.y);
          const dAnchor = dist(anchor.x, anchor.y, nearStruct.x, nearStruct.y);
          if (dAnchor <= 9 && dStruct <= Math.max(c.stats.range + 3.5, 8) && canSiegeStructure(state, c, nearStruct)) {
            plan.target = nearStruct;
            plan.attackReason = job === "close" || nearStruct.structureKind === "nexus" ? "Take nexus" : "Siege tower";
          }
        }
      }
    }
  }
}

function pushTargets(ctx: MicroContext, focus: Focus, plan: MicroPlan): void {
  const { state, c, directive, anchor, personality, enemyChampsNear } = ctx;
  const pick = chooseChampionTarget(ctx, focus, Math.max(c.stats.range + 3, 7.5), "strict");
  if (pick) {
    const effRatio = targetCentricRatio(ctx, pick.e);
    if (
      effRatio >= 1.0 * personality.caution ||
      hpRatio(pick.e) < 0.32 ||
      (pick.dive.killable && effRatio >= 0.78)
    ) {
      setChampionTarget(ctx, plan, pick, "Push fight", true);
    } else if (enemyChampsNear.length > 0 && effRatio < 0.86) {
      plan.backOffPush = true;
    }
  }
  if (!plan.target && !plan.backOffPush) {
    const stick = nearestEnemyStructureToAnchor(state, c, anchor);
    if (stick && directive.allowStructure) {
      const dAnchor = dist(anchor.x, anchor.y, stick.x, stick.y);
      const dSelf = dist(c.x, c.y, stick.x, stick.y);
      if (dAnchor <= 9 && dSelf <= Math.max(c.stats.range + 5, 10) && canSiegeStructure(state, c, stick)) {
        plan.target = stick;
        plan.attackReason = stick.structureKind === "nexus" ? "Take nexus" : "Siege tower";
      }
    }
  }
  if (!plan.target && !plan.backOffPush) {
    const m = pickMinion(state, c, Math.max(c.stats.range + 2.5, 6.5), false, true, { ...anchor, r: 12 });
    if (m) {
      plan.target = m;
      plan.attackReason = "Push wave";
      plan.shouldChase = dist(m.x, m.y, anchor.x, anchor.y) <= 11;
    }
  }
}

function defendTargets(ctx: MicroContext, focus: Focus, plan: MicroPlan): void {
  const { state, c, anchor, personality, nearOwnTower } = ctx;
  const pick = chooseChampionTarget(ctx, focus, Math.max(c.stats.range + 3, 8), "defend");
  if (pick) {
    const effRatio = targetCentricRatio(ctx, pick.e);
    const targetAtOurTower = ownTowerNear(state, c.team, pick.e.x, pick.e.y);
    const canDefend =
      (targetAtOurTower && (effRatio >= 0.68 * personality.caution || hpRatio(pick.e) < 0.38 || pick.dive.killable)) ||
      (pick.dive.safe && (nearOwnTower || effRatio >= 1.0));
    if (canDefend) {
      setChampionTarget(ctx, plan, pick, "Defend fight", true);
    }
  }
  if (!plan.target) {
    const m =
      pickMinion(state, c, Math.max(c.stats.range + 2.5, 6.8), true, true, { ...anchor, r: 12 }) ??
      pickMinion(state, c, Math.max(c.stats.range + 2.5, 6.8), false, true, { ...anchor, r: 12 });
    if (m) {
      plan.target = m;
      plan.attackReason = "Clear wave";
      plan.shouldChase = dist(m.x, m.y, anchor.x, anchor.y) <= 11;
    }
    tryBait(ctx, plan);
  }
}

/** Farm: last hits first, then favorable cooldown-aware trades, then pushing when unopposed. */
function farmTargets(ctx: MicroContext, focus: Focus, plan: MicroPlan): void {
  const { state, c, anchor, ratio, read, personality, enemyChampsNear, getEnemyRead } = ctx;
  const { peelTarget } = focus;
  const lethal = pickMinion(state, c, Math.max(c.stats.range + 2.2, 6.5), true, true, { ...anchor, r: 12 });
  const canTakeLastHit = !(
    c.slot === "support" &&
    state.champions.some(
      (a) => a.alive && a.team === c.team && a.id !== c.id && a.slot !== "support" && dist(a.x, a.y, c.x, c.y) <= 8,
    )
  );
  if (lethal && canTakeLastHit) {
    plan.target = lethal;
    plan.attackReason = "Last hit";
    plan.shouldChase = true;
  } else {
    const pick = chooseChampionTarget(ctx, focus, Math.max(c.stats.range + 2.8, 7.5), "strict");
    if (pick) {
      const e = pick.e;
      const eNearOwnTower = ownTowerNear(state, c.team, e.x, e.y);
      const trade = evaluateTrade(state, c, e, {
        read,
        enemyRead: getEnemyRead(e),
        threshold: 0.42 + humanThresholdNoise(state.seed, state.tick, c.id, 7, 0.03) * 2,
        personality,
      });
      const tradeSafe = pick.dive.safe || (eNearOwnTower && targetCentricRatio(ctx, e) >= 0.78);
      const tradeOk =
        tradeSafe &&
        ratio > 0.36 &&
        (trade.favorable || (trade.killPressure && ratio > 0.3)) &&
        (ratio > 0.5 || eNearOwnTower || trade.killPressure);
      const carryNear = state.champions.some(
        (a) => a.alive && a.team === c.team && a.id !== c.id && a.slot !== "support" && dist(a.x, a.y, c.x, c.y) <= 7.5,
      );
      const effRatio = targetCentricRatio(ctx, e);
      const supportHarass =
        c.slot === "support" &&
        tradeSafe &&
        carryNear &&
        (effRatio >= 1.02 || eNearOwnTower) &&
        ratio > 0.42 &&
        (trade.score > 0.05 || hpRatio(e) < 0.45 || trade.enemyAbilitiesDown >= 1);
      const peelNow = peelTarget && peelTarget.id === e.id && tradeSafe && effRatio >= 0.85;
      if (tradeOk || supportHarass || peelNow) {
        setChampionTarget(ctx, plan, pick, trade.killPressure ? "All-in" : peelNow ? "Peel" : "Trade", dist(c.x, c.y, e.x, e.y) <= c.stats.range + 2.5);
      }
    }
    if (!plan.target) {
      // Unopposed: push the wave, but stay near the anchor. Judged at the minion and from
      // recent sightings, so that walking to it cannot change the answer and turn the champion round.
      const reach = Math.min(Math.max(c.stats.range + 2.5, 6.5), c.stats.range + 3.5);
      const m = pickMinion(state, c, reach, false, true, { ...anchor, r: 10 });
      if (m && !knownEnemies(state, c.team, LOCATION_S).some((e) => dist(e.x, e.y, m.x, m.y) <= 9)) {
        plan.target = m;
        plan.attackReason = "Push wave";
        plan.shouldChase = true;
      }
    }
    tryBait(ctx, plan);
  }
}

/** What a champion's intent reads while it goes after another champion. */
const ENGAGE_REASONS = new Set(["Fight", "Gank", "Close fight", "Push fight", "Defend fight", "Trade", "All-in", "Peel"]);

/**
 * A run at a champion ends with the hit it went in for, unless it stops being safe first.
 * Judging the trade afresh every tick turned the champion round and back.
 */
function keepClosing({ state, c, getDive }: MicroContext, focus: Focus, plan: MicroPlan): void {
  const e = focus.currentEnemy;
  if (plan.target || plan.backOffPush || !e || !ENGAGE_REASONS.has(c.intent) || state.t < c.autoCd) return;
  const dive = getDive(e);
  if ((!dive.safe && !ownTowerNear(state, c.team, e.x, e.y)) || !reachable(state, c, e)) return;
  plan.championTarget = plan.championEngage = plan.target = e;
  plan.attackReason = c.intent;
  plan.shouldChase = true;
}

/**
 * A called champion goes for the called target and nothing else: the call has
 * weighed the odds and left towers out, so the lone-wolf safety checks do not apply.
 * Unseen for a moment, it walks on to its place.
 */
function calledTargets({ state, c, directive }: MicroContext, plan: MicroPlan): void {
  const e = state.champions.find((x) => x.id === directive.calledTargetId);
  if (!e?.alive || !isChampionVisibleTo(state, c.team, e)) return;
  plan.championTarget = plan.championEngage = plan.target = e;
  plan.attackReason = "Team fight";
}

/** Mode-specific target decision tree. True when retreating with nothing to hit back at. */
export function selectTargets(ctx: MicroContext, plan: MicroPlan): boolean {
  const { state, c, mode } = ctx;
  const focus = readFocus(ctx);
  if (ctx.directive.calledTargetId) calledTargets(ctx, plan);
  else if (mode === "retreat") {
    if (retreatTargets(ctx, focus, plan)) return true;
  } else if (mode === "fight") fightTargets(ctx, focus, plan);
  else if (mode === "push") pushTargets(ctx, focus, plan);
  else if (mode === "defend") defendTargets(ctx, focus, plan);
  else farmTargets(ctx, focus, plan);
  if (mode !== "retreat" && !ctx.directive.calledTargetId) keepClosing(ctx, focus, plan);

  // Persist/clear focus target memory for team focus fire.
  if (plan.championTarget) {
    c.jobTargetId = plan.championTarget.id;
    // Forgotten on a cadence of its own: a player who looks more often must not also forget sooner.
  } else if (mode !== "retreat" && decisionDue(state.seed, state.tick, c.id, 101, 3, 5)) {
    c.jobTargetId = null;
  }
  if (c.jobTargetId !== focus.currentId) c.targetSinceTick = state.tick;
  return false;
}
