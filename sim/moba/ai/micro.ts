import {
  abilityForChampion,
  applyDamage,
  castAbility,
  dist,
  isRooted,
  isSilenced,
  isStunned,
  slowFraction,
  speedBonus,
  structureTargetable,
  critRoll,
  type CombatHooks,
} from "../combat.js";
import { clampToMap, closestLanePoint, FOUNTAIN, laneDir, NEXUS_POS } from "../map.js";
import { attackCampWithBasic, chooseCampForChampion } from "../camp_ai_helpers.js";
import { findCamp } from "../camps.js";
import { activeWards, damageWard, placeWard } from "../wards.js";
import { isChampionVisibleTo, visibleEnemyWards } from "../vision.js";
import type { MobaCamp } from "../types.js";
import { enemyOf } from "../rules.js";
import type {
  JobKind,
  MobaActor,
  MobaChampion,
  MobaMinion,
  MobaState,
  MobaStructure,
  MobaTeam,
} from "../types.js";
import type { JobDirective } from "./jobs.js";
import { clearNavLine, findNavPath, isNavWalkable } from "../navigation.js";
import { hpRatio, inOwnFountain, isArmed, localFight, structureRange } from "./valuations.js";
import { decisionDue } from "./decision.js";
import { locatedEnemies } from "./perception.js";
import {
  championPersonality,
  diveSafety,
  evaluateTrade,
  estimateBurst,
  findPeelThreat,
  focusScore,
  humanThresholdNoise,
  readCombat,
  structureAggroOn,
  targetEffectiveHp,
  type CombatRead,
  type DiveSafety,
} from "./outplay.js";

export { structureTargetable } from "../combat.js";

/** True when an enemy structure could shoot a hero at this position without an allied wave tanking it. */
export function towerThreatAt(state: MobaState, team: MobaTeam, x: number, y: number): { unsafe: boolean; structure: MobaStructure | null } {
  const enemy = enemyOf(team);
  for (const s of state.structures) {
    if (s.team !== enemy || !s.alive || !isArmed(s)) continue;
    if (s.structureKind === "nexus" && !s.exposed) continue;
    const range = structureRange(state, s);
    if (dist(x, y, s.x, s.y) > range + 0.35) continue;
    const tanked = state.minions.some((m) => m.alive && m.team === team && dist(m.x, m.y, s.x, s.y) <= range + 0.5);
    if (!tanked) return { unsafe: true, structure: s };
  }
  return { unsafe: false, structure: null };
}

function safeDestination(state: MobaState, c: MobaChampion, dest: { x: number; y: number }): { x: number; y: number } {
  const threat = towerThreatAt(state, c.team, dest.x, dest.y);
  if (!threat.unsafe || !threat.structure) return dest;
  const s = threat.structure;
  const range = structureRange(state, s);
  // Step out on our side of the structure.
  let ux: number;
  let uy: number;
  if (s.lane) {
    const d = laneDir(s.lane, s.s);
    const sign = c.team === "blue" ? -1 : 1;
    ux = d.x * sign;
    uy = d.y * sign;
  } else {
    const nx = NEXUS_POS[c.team].x;
    const ny = NEXUS_POS[c.team].y;
    const mag = Math.hypot(nx - s.x, ny - s.y) || 1;
    ux = (nx - s.x) / mag;
    uy = (ny - s.y) / mag;
  }
  const out = { x: s.x + ux * (range + 1.6), y: s.y + uy * (range + 1.6) };
  // If the destination itself is still unsafe (e.g. another tower), back off farther.
  if (towerThreatAt(state, c.team, out.x, out.y).unsafe) {
    const home = FOUNTAIN[c.team];
    const mag = Math.hypot(home.x - c.x, home.y - c.y) || 1;
    return { x: c.x + ((home.x - c.x) / mag) * 6, y: c.y + ((home.y - c.y) / mag) * 6 };
  }
  return out;
}

function resetNav(c: MobaChampion): void {
  c.navPath = [];
  c.navGoalX = 0;
  c.navGoalY = 0;
  c.navIndex = 0;
  c.navRepathTick = 0;
}

/**
 * Follow a cached A* path when the straight line to the desired point is
 * blocked by terrain. Most short-range steering targets are in line of sight,
 * so no path search runs; blocked routes are simplified via line-of-sight
 * waypoints and re-evaluated every few ticks.
 */
function navDestination(state: MobaState, c: MobaChampion, tx: number, ty: number): { x: number; y: number } {
  const goalMoved = Math.hypot(tx - c.navGoalX, ty - c.navGoalY) > 1.5;
  const hasPath = Array.isArray(c.navPath) && c.navPath.length > 0;
  const needRepath = !hasPath || goalMoved || state.tick >= c.navRepathTick;
  if (needRepath) {
    c.navGoalX = tx;
    c.navGoalY = ty;
    c.navRepathTick = state.tick + 8;
    if (clearNavLine(c.x, c.y, tx, ty)) {
      c.navPath = [];
      c.navIndex = 0;
      return { x: tx, y: ty };
    }
    const path = findNavPath({ x: c.x, y: c.y }, { x: tx, y: ty });
    c.navPath = path;
    c.navIndex = 0;
  }
  if (c.navPath.length > 0) {
    if (clearNavLine(c.x, c.y, tx, ty)) {
      c.navPath = [];
      c.navIndex = 0;
      return { x: tx, y: ty };
    }
    while (
      c.navIndex < c.navPath.length - 1 &&
      Math.hypot(c.x - c.navPath[c.navIndex]!.x, c.y - c.navPath[c.navIndex]!.y) < 0.5
    ) {
      c.navIndex += 1;
    }
    const wp = c.navPath[Math.min(c.navIndex, c.navPath.length - 1)];
    if (wp) return { x: wp.x, y: wp.y };
  }
  return { x: tx, y: ty };
}

function moveHero(state: MobaState, c: MobaChampion, tx: number, ty: number): void {
  if (isRooted(c, state.t)) return;
  const dest = navDestination(state, c, tx, ty);
  const speed = c.stats.ms * (1 - slowFraction(c, state.t)) * (1 + speedBonus(c, state.t));
  const step = speed * 0.1;
  const dx = dest.x - c.x;
  const dy = dest.y - c.y;
  const d = Math.hypot(dx, dy);
  if (d <= 1e-6) return;
  const move = Math.min(d, step);
  const baseAngle = Math.atan2(dy, dx);
  // Avoid walls/rocks and uncovered enemy tower ranges. Try small deviations around the desired heading.
  const candidateAngles = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0];
  let chosen: { x: number; y: number } | null = null;
  let walkableFallback: { x: number; y: number } | null = null;
  for (const off of candidateAngles) {
    const a = baseAngle + off;
    const p = clampToMap(c.x + Math.cos(a) * move, c.y + Math.sin(a) * move);
    if (!isNavWalkable(p.x, p.y)) continue;
    if (!walkableFallback) walkableFallback = p;
    if (!towerThreatAt(state, c.team, p.x, p.y).unsafe) {
      chosen = p;
      break;
    }
  }
  if (!chosen) chosen = walkableFallback;
  if (!chosen) return;
  c.x = chosen.x;
  c.y = chosen.y;
}

function damageOfBasic(state: MobaState, c: MobaChampion, target: MobaActor): number {
  void state;
  void target;
  return c.stats.atk;
}

function attackIfReady(
  state: MobaState,
  c: MobaChampion,
  target: MobaActor,
  hooks: CombatHooks,
  purpose: string,
): boolean {
  if (state.t < c.autoCd) return false;
  if (dist(c.x, c.y, target.x, target.y) > c.stats.range + 0.35) return false;
  const crit =
    target.kind !== "structure" &&
    critRoll(state, c.id, target.id) < c.stats.crit;
  let raw = c.stats.atk * (crit ? 1.75 : 1);
  if (target.kind === "structure") raw *= 1; // structures use ATK raw before their 0 resist
  const before = target.hp;
  applyDamage(state, c.id, target.id, raw, "physical", hooks, { isAttack: true });
  const dealt = before - target.hp;
  c.autoCd = state.t + Math.max(0.35, 1 / Math.max(0.3, c.stats.as));
  hooks.emit("basic_attack", {
    unit_id: c.id,
    team: c.team,
    target_id: target.id,
    target_kind: target.kind,
    source_x: Number(c.x.toFixed(2)),
    source_y: Number(c.y.toFixed(2)),
    target_x: Number(target.x.toFixed(2)),
    target_y: Number(target.y.toFixed(2)),
    crit,
    damage: Number(dealt.toFixed(2)),
  });
  c.intent = purpose;
  return true;
}

function pickMinion(state: MobaState, c: MobaChampion, maxDist: number, lethalOnly: boolean, preferLowHp = true): MobaMinion | null {
  const enemy = enemyOf(c.team);
  let best: MobaMinion | null = null;
  let bestScore = Infinity;
  const dmg = damageOfBasic(state, c, c);
  for (const m of state.minions) {
    if (!m.alive || m.team !== enemy) continue;
    const d = dist(c.x, c.y, m.x, m.y);
    if (d > maxDist) continue;
    const lethal = m.hp <= dmg * 1.06;
    if (lethalOnly && !lethal) continue;
    const score = (preferLowHp ? m.hp : 0) + d * (lethalOnly ? 1.1 : 2.2);
    if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && best && m.id < best.id)) {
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

function canSiegeStructure(state: MobaState, c: MobaChampion, s: MobaStructure): boolean {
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

function finishIntent(c: MobaChampion, text: string): void {
  c.intent = text;
}

function ownTowerNear(state: MobaState, team: MobaTeam, x: number, y: number, radius = 9.2): boolean {
  for (const s of state.structures) {
    if (!s.alive || s.team !== team || !isArmed(s)) continue;
    if (s.structureKind === "nexus" && !s.exposed) continue;
    if (dist(x, y, s.x, s.y) <= radius) return true;
  }
  return false;
}

function abilityReach(def: NonNullable<ReturnType<typeof abilityForChampion>>): number {
  if (def.shape === "self" || def.shape === "circle_self") return Math.max(def.radius ?? 0, 2.2);
  return Math.max(def.range ?? 0, def.length ?? 0, def.radius ?? 0, 4.8);
}

/**
 * Per-hero micro/outplay decision tree:
 *   survival-movement -> recall -> status -> perception -> target focus (sticky,
 *   reaction cadence) -> mode-specific engage/trade/last-hit/peel/bait/gank ->
 *   cooldown-aware casts (support/ult gating) -> kiting/space/attack/siege.
 */
/**
 * Deterministic ward placement: trinkets go down near river objectives, in
 * jungle paths, or beside a pushed lane. Supports drop control wards on
 * objective setups. No RNG; charge/cap/dedup rules live in wards.ts.
 */
function maybePlaceWard(state: MobaState, c: MobaChampion, hooks: CombatHooks): void {
  if (!c.alive || c.recallStartTick !== null) return;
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

export function runChampionMicro(
  state: MobaState,
  c: MobaChampion,
  directive: JobDirective,
  hooks: CombatHooks,
): void {
  if (!c.alive) return;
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
      return;
    }
    if (directive.startedRecall || c.recallStartTick === state.tick) {
      hooks.emit("recall_start", { unit_id: c.id, team: c.team, lane: c.jobLane ?? null });
    }
    finishIntent(c, "Recall");
    return;
  }

  if (directive.holdStill) {
    finishIntent(c, directive.mode === "recall" ? "Recall" : directive.mode === "retreat" ? "Retreat" : "Holding");
    // Base waiting still lets us buy in the orchestrator; no attacks while channeling/holding.
    return;
  }
  if (isStunned(c, t)) {
    finishIntent(c, "Stunned");
    return;
  }
  if (t < c.castLockUntil) {
    finishIntent(c, "Casting");
    return;
  }

  maybePlaceWard(state, c, hooks);

  const mode = directive.mode;
  const anchor = { x: directive.anchorX, y: directive.anchorY };
  const safeAnchor = mode === "retreat" || mode === "recall" ? anchor : safeDestination(state, c, anchor);
  const job = (c.job === "none" ? "farm" : c.job) as JobKind;
  const ratio = hpRatio(c);
  const read = readCombat(c, t);
  const personality = championPersonality(state.seed, c.id);
  const enemyChampsNear = state.champions.filter(
    (e) => e.alive && e.team !== c.team && dist(e.x, e.y, c.x, c.y) <= 11 && isChampionVisibleTo(state, c.team, e),
  );
  const fight = localFight(state, c.team, c.x, c.y, 10);
  const nearOwnTower = ownTowerNear(state, c.team, c.x, c.y);
  const towerAggro = structureAggroOn(state, c);

  const diveCache = new Map<string, DiveSafety>();
  const enemyReadCache = new Map<string, CombatRead>();
  const getEnemyRead = (e: MobaChampion): CombatRead => {
    let r = enemyReadCache.get(e.id);
    if (!r) {
      r = readCombat(e, t);
      enemyReadCache.set(e.id, r);
    }
    return r;
  };
  const getDive = (e: MobaChampion): DiveSafety => {
    let d = diveCache.get(e.id);
    if (!d) {
      d = diveSafety(state, c, e, { read, targetRead: getEnemyRead(e) });
      diveCache.set(e.id, d);
    }
    return d;
  };

  const peelTarget = findPeelThreat(state, c, 11);
  const targetCentricRatio = (e: MobaChampion): number => {
    const f = localFight(state, c.team, e.x, e.y, 9);
    return f.ratio * (ownTowerNear(state, c.team, e.x, e.y) ? 1.2 : 1);
  };

  // ---------------------------------------------------------------------------
  // Focus target selection with sticky memory (serialized in c.jobTargetId) and
  // a deterministic per-champion reaction cadence (3-5 ticks).
  // ---------------------------------------------------------------------------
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
  const focusDue = decisionDue(state.seed, state.tick, c.id, 101, 3, 5);

  type FocusPick = { e: MobaChampion; dive: DiveSafety; score: number };
  const chooseChampionTarget = (maxDist: number, safety: "strict" | "defend" | "none"): FocusPick | null => {
    if (currentEnemy && !focusDue && safety !== "none") {
      const d = getDive(currentEnemy);
      const allowed =
        safety === "strict"
          ? d.safe || (ownTowerNear(state, c.team, currentEnemy.x, currentEnemy.y) && ratio > 0.3)
          : d.safe || ownTowerNear(state, c.team, currentEnemy.x, currentEnemy.y);
      if (allowed) return { e: currentEnemy, dive: d, score: 1 };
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
  };

  let target: MobaActor | null = null;
  let championTarget: MobaChampion | null = null;
  let championEngage: MobaChampion | null = null;
  let attackReason = "";
  let shouldChase = false;
  let backOffPush = false;
  let baiting = false;
  let tradeHealthy = false;
  let campEngage: MobaCamp | null = null;

  const setChampionTarget = (pick: FocusPick, reason: string, chase: boolean): void => {
    championTarget = pick.e;
    championEngage = pick.e;
    target = pick.e;
    attackReason = reason;
    shouldChase = chase;
    c.jobTargetId = pick.e.id;
  };

  // ---------------------------------------------------------------------------
  // Mode-specific target decision tree
  // ---------------------------------------------------------------------------
  if (mode === "retreat") {
    // Survival movement only; attack only if rooted and something is in range.
    const rooted = isRooted(c, t);
    if (rooted) {
      const pick = chooseChampionTarget(Math.max(c.stats.range + 2, 7), "none");
      if (pick) {
        championTarget = pick.e;
        target = pick.e;
        attackReason = "Rooted return damage";
      }
    }
    if (!target) {
      if (inOwnFountain(c.team, c.x, c.y)) finishIntent(c, "In base");
      else {
        moveHero(state, c, safeAnchor.x, safeAnchor.y);
        finishIntent(c, "Retreat");
      }
      return;
    }
  } else if (mode === "fight") {
    const maxDist = Math.max(c.stats.range + 3.5, 8.5);
    const pick = chooseChampionTarget(maxDist, "strict");
    if (pick) {
      const effRatio = targetCentricRatio(pick.e);
      const threshold = (job === "gank" ? 0.9 : job === "close" ? 0.78 : 0.86) * personality.caution;
      const engage =
        effRatio >= threshold ||
        hpRatio(pick.e) < 0.3 ||
        (pick.dive.killable && effRatio >= 0.68) ||
        (pick.e.id === peelTarget?.id && c.slot === "support" && effRatio >= 0.62);
      if (engage) {
        setChampionTarget(pick, job === "gank" ? "Gank" : job === "close" ? "Close fight" : "Fight", true);
      }
    }
    if (!target && directive.allowStructure && (job === "close" || job === "group")) {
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
          target = nearNexus;
          attackReason = "Take nexus";
        }
      }
    }
    if (!target && job === "jungle") {
      let camp = c.campTargetId ? findCamp(state, c.campTargetId) : null;
      if (!camp || !camp.alive) {
        camp = chooseCampForChampion(state, c, { preferCamps: true });
        if (camp) c.campTargetId = camp.id;
      }
      if (camp) campEngage = camp;
    }
    if (!target && job === "group") {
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
      if (nearObjective) campEngage = nearObjective;
    }
    if (!target && !campEngage) {
      if (job === "gank" || job === "group" || job === "close") {
        const m = pickMinion(state, c, Math.max(c.stats.range + 2.5, 6.5), false, true);
        if (m) {
          target = m;
          attackReason = "Clear wave";
          shouldChase = dist(m.x, m.y, anchor.x, anchor.y) <= 12;
        } else if (enemyChampsNear.length === 0 || fight.ratio >= 1.0) {
          const nearStruct = nearestEnemyStructureToAnchor(state, c, anchor);
          if (nearStruct && directive.allowStructure) {
            const dStruct = dist(c.x, c.y, nearStruct.x, nearStruct.y);
            const dAnchor = dist(anchor.x, anchor.y, nearStruct.x, nearStruct.y);
            if (dAnchor <= 9 && dStruct <= Math.max(c.stats.range + 3.5, 8) && canSiegeStructure(state, c, nearStruct)) {
              target = nearStruct;
              attackReason = job === "close" || nearStruct.structureKind === "nexus" ? "Take nexus" : "Siege tower";
            }
          }
        }
      }
    }
  } else if (mode === "push") {
    const pick = chooseChampionTarget(Math.max(c.stats.range + 3, 7.5), "strict");
    if (pick) {
      const effRatio = targetCentricRatio(pick.e);
      if (
        effRatio >= 1.0 * personality.caution ||
        hpRatio(pick.e) < 0.32 ||
        (pick.dive.killable && effRatio >= 0.78)
      ) {
        setChampionTarget(pick, "Push fight", true);
      } else if (enemyChampsNear.length > 0 && effRatio < 0.86) {
        backOffPush = true;
      }
    }
    if (!target && !backOffPush) {
      const stick = nearestEnemyStructureToAnchor(state, c, anchor);
      if (stick && directive.allowStructure) {
        const dAnchor = dist(anchor.x, anchor.y, stick.x, stick.y);
        const dSelf = dist(c.x, c.y, stick.x, stick.y);
        if (dAnchor <= 9 && dSelf <= Math.max(c.stats.range + 5, 10) && canSiegeStructure(state, c, stick)) {
          target = stick;
          attackReason = stick.structureKind === "nexus" ? "Take nexus" : "Siege tower";
        }
      }
    }
    if (!target && !backOffPush) {
      const m = pickMinion(state, c, Math.max(c.stats.range + 2.5, 6.5), false, true);
      if (m) {
        target = m;
        attackReason = "Push wave";
        shouldChase = dist(m.x, m.y, anchor.x, anchor.y) <= 11;
      }
    }
  } else if (mode === "defend") {
    const pick = chooseChampionTarget(Math.max(c.stats.range + 3, 8), "defend");
    if (pick) {
      const effRatio = targetCentricRatio(pick.e);
      const targetAtOurTower = ownTowerNear(state, c.team, pick.e.x, pick.e.y);
      const canDefend =
        (targetAtOurTower && (effRatio >= 0.68 * personality.caution || hpRatio(pick.e) < 0.38 || pick.dive.killable)) ||
        (pick.dive.safe && (nearOwnTower || effRatio >= 1.0));
      if (canDefend) {
        setChampionTarget(pick, "Defend fight", true);
      }
    }
    if (!target) {
      const m =
        pickMinion(state, c, Math.max(c.stats.range + 2.5, 6.8), true, true) ??
        pickMinion(state, c, Math.max(c.stats.range + 2.5, 6.8), false, true);
      if (m) {
        target = m;
        attackReason = "Clear wave";
        shouldChase = dist(m.x, m.y, anchor.x, anchor.y) <= 11;
      }
      // Bait posture: low-ish HP near our tower with a winning local fight.
      if (!target && nearOwnTower && enemyChampsNear.length > 0 && ratio > 0.2 && ratio < 0.58) {
        const local = localFight(state, c.team, c.x, c.y, 9);
        const allyNear = state.champions.some(
          (a) => a.alive && a.team === c.team && a.id !== c.id && dist(a.x, a.y, c.x, c.y) <= 10,
        );
        if (allyNear && local.ratio * 1.2 >= 1.0) {
          baiting = true;
          attackReason = "Bait";
        }
      }
    }
  } else {
    // Farm: last hits first, then favorable cooldown-aware trades, then pushing when unopposed.
    const lethal = pickMinion(state, c, Math.max(c.stats.range + 2.2, 6.5), true, true);
    const canTakeLastHit = !(
      c.slot === "support" &&
      state.champions.some(
        (a) => a.alive && a.team === c.team && a.id !== c.id && a.slot !== "support" && dist(a.x, a.y, c.x, c.y) <= 8,
      )
    );
    if (lethal && canTakeLastHit) {
      target = lethal;
      attackReason = "Last hit";
      shouldChase = true;
    } else {
      const enemiesOnLane = enemyChampsNear.filter((e) => dist(e.x, e.y, c.x, c.y) <= 9);
      const pick = chooseChampionTarget(Math.max(c.stats.range + 2.8, 7.5), "strict");
      if (pick) {
        const e = pick.e;
        const eNearOwnTower = ownTowerNear(state, c.team, e.x, e.y);
        const trade = evaluateTrade(state, c, e, {
          read,
          enemyRead: getEnemyRead(e),
          threshold: 0.42 + humanThresholdNoise(state.seed, state.tick, c.id, 7, 0.03) * 2,
          personality,
        });
        const tradeSafe = pick.dive.safe || (eNearOwnTower && targetCentricRatio(e) >= 0.78);
        const tradeOk =
          tradeSafe &&
          ratio > 0.36 &&
          (trade.favorable || (trade.killPressure && ratio > 0.3)) &&
          (ratio > 0.5 || eNearOwnTower || trade.killPressure);
        const carryNear = state.champions.some(
          (a) => a.alive && a.team === c.team && a.id !== c.id && a.slot !== "support" && dist(a.x, a.y, c.x, c.y) <= 7.5,
        );
        const effRatio = targetCentricRatio(e);
        const supportHarass =
          c.slot === "support" &&
          tradeSafe &&
          carryNear &&
          (effRatio >= 1.02 || eNearOwnTower) &&
          ratio > 0.42 &&
          (trade.score > 0.05 || hpRatio(e) < 0.45 || trade.enemyAbilitiesDown >= 1);
        const peelNow = peelTarget && peelTarget.id === e.id && tradeSafe && effRatio >= 0.85;
        if (tradeOk || supportHarass || peelNow) {
          tradeHealthy = true;
          setChampionTarget(pick, trade.killPressure ? "All-in" : peelNow ? "Peel" : "Trade", dist(c.x, c.y, e.x, e.y) <= c.stats.range + 2.5);
        }
      }
      if (!target && enemiesOnLane.length === 0) {
        // Unopposed: push the wave, but stay near the anchor.
        const m = pickMinion(state, c, Math.max(c.stats.range + 2.5, 6.5), false, true);
        if (m && dist(m.x, m.y, anchor.x, anchor.y) <= 10 && dist(m.x, m.y, c.x, c.y) <= c.stats.range + 3.5) {
          target = m;
          attackReason = "Push wave";
          shouldChase = true;
        }
      }
      if (!target && nearOwnTower && enemyChampsNear.length > 0 && ratio > 0.2 && ratio < 0.58) {
        const local = localFight(state, c.team, c.x, c.y, 9);
        const allyNear = state.champions.some(
          (a) => a.alive && a.team === c.team && a.id !== c.id && dist(a.x, a.y, c.x, c.y) <= 10,
        );
        if (allyNear && local.ratio * 1.2 >= 1.0) {
          baiting = true;
          attackReason = "Bait";
        }
      }
    }
  }

  // Persist/clear focus target memory for team focus fire.
  if (championTarget) {
    c.jobTargetId = championTarget.id;
  } else if (focusDue && mode !== "retreat") {
    c.jobTargetId = null;
  }

  // ---------------------------------------------------------------------------
  // Casting layer: support utility (dispel/heal/shield) then offensive spells
  // with ult gating and tower/aggro safety.
  // ---------------------------------------------------------------------------
  const canCastOnChampion = (e: MobaChampion): boolean => {
    const d = getDive(e);
    if (d.safe) return true;
    const eOwn = ownTowerNear(state, c.team, e.x, e.y);
    return eOwn && targetCentricRatio(e) >= 0.68;
  };

  const trySupportCasts = (): boolean => {
    if (isSilenced(c, t)) return false;
    const anyEnemyNear = enemyChampsNear.length > 0;
    for (const skill of ["R", "W", "Q"] as const) {
      const ab = read.abilities[skill];
      if (!ab.ready || !ab.def) continue;
      if (!(ab.hasHeal || ab.hasShield || ab.hasDispel)) continue;
      if (ab.hasDamage && !ab.pureSupport) continue;
      const def = ab.def;
      const global = !!def.global_ally;
      const allyTargetShape = def.shape === "ally_target" || def.shape === "circle_ally";
      const selfOnly = (def.shape === "self" || def.shape === "circle_self") && !global;
      const range = global ? Infinity : Math.max(def.range ?? 0, def.radius ?? 0, 5);
      let chosenAlly: MobaChampion | null = null;
      let chosenScore = 0;
      let anyHardCc = false;
      let damagedAllies = 0;
      let urgentAny = false;
      for (const ally of state.champions) {
        if (!ally.alive || ally.team !== c.team) continue;
        if (selfOnly && ally.id !== c.id) continue;
        if (!global && dist(ally.x, ally.y, c.x, c.y) > range) continue;
        const hardCc = isStunned(ally, t) || ally.statuses.some((s) => (s.kind === "root" || s.kind === "silence") && s.until > t);
        if (hardCc) anyHardCc = true;
        const allyMissing = 1 - hpRatio(ally);
        const recentlyHit = t - ally.lastDamagedTick < 2.5;
        const enemyNearAlly = anyEnemyNear
          ? enemyChampsNear.some((e) => dist(e.x, e.y, ally.x, ally.y) <= 10.5)
          : false;
        if (allyMissing > 0.12) damagedAllies += 1;
        const dispelUrgent = ab.hasDispel && hardCc;
        if (dispelUrgent) urgentAny = true;
        if (allyMissing < 0.05 && !dispelUrgent && !(recentlyHit && enemyNearAlly)) continue;
        if (allyMissing > 0.12 && enemyNearAlly) urgentAny = true;
        let score = 0;
        if (dispelUrgent) score += 10;
        else if (ab.hasDispel && hardCc) score += 7;
        score += allyMissing * (enemyNearAlly ? 2.4 : 1.15);
        if (recentlyHit && enemyNearAlly) score += 0.32;
        if (ally.slot === "adc" || ally.slot === "mid") score += 0.1;
        if (ally.id === c.id && ratio < 0.55) score += 0.25;
        if (allyMissing < 0.05) score *= 0.25;
        if (score > chosenScore + 1e-9 || (Math.abs(score - chosenScore) <= 1e-9 && chosenAlly && ally.id < chosenAlly.id)) {
          chosenScore = score;
          chosenAlly = ally;
        }
      }
      if (!chosenAlly || chosenScore <= 0) continue;
      if (skill === "R") {
        const bestMissing = 1 - hpRatio(chosenAlly);
        const ultOk =
          (ab.hasDispel && (anyHardCc || urgentAny)) ||
          (bestMissing >= 0.34 && anyEnemyNear && chosenScore >= 0.75) ||
          (global && damagedAllies >= 2 && anyEnemyNear) ||
          (anyEnemyNear && chosenScore >= 1.45) ||
          (!anyEnemyNear && bestMissing >= 0.45 && (isStunned(chosenAlly, t) || ratio < 0.35));
        if (!ultOk) continue;
      } else if (chosenScore < 0.28 && !anyHardCc) {
        continue;
      }
      let targetId: string | null = null;
      if (allyTargetShape) targetId = chosenAlly.id;
      else if (def.shape === "target") targetId = chosenAlly.id;
      if (castAbility(state, c, skill, targetId, hooks)) return true;
    }
    return false;
  };

  const shouldCastUlt = (e: MobaChampion): boolean => {
    const ab = read.abilities.R;
    if (!ab.def || ab.pureSupport) return false;
    const eff = targetEffectiveHp(e, t);
    const burst = estimateBurst(read, e);
    const hp = hpRatio(e);
    if (burst >= eff * 0.9) return true;
    if (hp <= 0.65) return true;
    const nearEnemies = locatedEnemies(state, c.team).filter((x) => dist(x.x, x.y, e.x, e.y) <= 5.5).length;
    if (nearEnemies >= 2) return true;
    if (job === "gank" || job === "close" || job === "group" || mode === "fight") {
      const ratioNow = targetCentricRatio(e);
      if (ratioNow >= 0.85) return true;
    }
    if (mode === "defend" && nearOwnTower && ratio > 0.35) return true;
    if (Math.abs(c.level - e.level) >= 1 && hp <= 0.8 && ratio > 0.4) return true;
    return false;
  };

  const tryOffensiveCasts = (castChampion: MobaChampion | null, allowWaveClear: boolean): boolean => {
    if (isSilenced(c, t)) return false;
    for (const skill of ["R", "W", "Q"] as const) {
      const ab = read.abilities[skill];
      if (!ab.ready || !ab.def) continue;
      if (ab.pureSupport) continue;
      if (!ab.hasDamage && !ab.hasAnyCc) continue;
      let chosen: MobaActor | null = null;
      let isWaveClear = false;
      if (castChampion) {
        const reach = abilityReach(ab.def);
        if (dist(c.x, c.y, castChampion.x, castChampion.y) <= reach + 0.9) {
          const alreadyLocked = isStunned(castChampion, t) || castChampion.statuses.some((s) => s.kind === "root" && s.until > t);
          const skipLockCc = !ab.hasDamage && ab.hasHardCc && alreadyLocked;
          if (!skipLockCc && canCastOnChampion(castChampion)) {
            if (!ab.isUlt || shouldCastUlt(castChampion)) chosen = castChampion;
          }
        }
      }
      if (!chosen && allowWaveClear && !ab.isUlt && ab.hasDamage) {
        const reach = abilityReach(ab.def);
        const m = pickMinion(state, c, Math.max(reach + 0.5, 6.5), false, false);
        if (m) {
          chosen = m;
          isWaveClear = true;
        }
      }
      if (!chosen) continue;
      if (isWaveClear && !ab.hasDamage) continue;
      if (castAbility(state, c, skill, chosen.id, hooks)) return true;
    }
    return false;
  };

  let castChampion: MobaChampion | null = null;
  if (championEngage) castChampion = championEngage;
  else if (target && target.kind === "champion") castChampion = target;
  else if (tradeHealthy) castChampion = championTarget;
  // While sieging/defending, opportunistic poke on a safe enemy in reach.
  if (!castChampion && enemyChampsNear.length > 0 && (mode === "push" || mode === "defend" || mode === "fight")) {
    let best: { e: MobaChampion; score: number } | null = null;
    for (const e of enemyChampsNear) {
      if (dist(c.x, c.y, e.x, e.y) > Math.max(read.range + 1.5, 7)) continue;
      if (!canCastOnChampion(e)) continue;
      const score = focusScore(state, c, e, { read }).score;
      if (!best || score > best.score) best = { e, score };
    }
    if (best) castChampion = best.e;
  }
  const allowWaveClear =
    mode === "defend" ||
    job === "push" ||
    job === "split" ||
    ((job === "farm" || job === "group") &&
      enemyChampsNear.length === 0 &&
      state.minions.some((m) => m.alive && m.team !== c.team && dist(m.x, m.y, c.x, c.y) <= 7) &&
      ratio > 0.45);
  if (trySupportCasts()) {
    finishIntent(c, "Cast");
    return;
  }
  if (tryOffensiveCasts(castChampion, allowWaveClear)) {
    finishIntent(c, "Cast");
    return;
  }

  // ---------------------------------------------------------------------------
  // Neutral camp / river objective execution (basic attacks via camp helper)
  // ---------------------------------------------------------------------------
  if (campEngage) {
    const camp = campEngage;
    const campIntent = camp.kind === "objective" ? "Objective" : "Jungle";
    if (dist(c.x, c.y, camp.x, camp.y) <= c.stats.range + 0.35) {
      if (attackCampWithBasic(state, c, camp.id, hooks, campIntent)) return;
      finishIntent(c, campIntent);
      return;
    }
    if (!isRooted(c, t)) moveHero(state, c, camp.x, camp.y);
    finishIntent(c, campIntent);
    return;
  }

  // ---------------------------------------------------------------------------
  // Movement / attack execution
  // ---------------------------------------------------------------------------
  const rooted = isRooted(c, t);

  // Clear a visible enemy ward if it is in basic-attack range and nothing more
  // urgent is happening (keeps stealth-ward denial from overriding fights).
  if (!championTarget && !campEngage && state.t + 1e-9 >= c.autoCd && (mode === "farm" || mode === "defend" || mode === "push")) {
    const ward = visibleEnemyWards(state, c.team)
      .filter((w) => dist(w.x, w.y, c.x, c.y) <= c.stats.range + 0.35)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
    if (ward) {
      damageWard(state, ward.id, c.id, c.stats.atk, hooks);
      c.autoCd = state.t + Math.max(0.35, 1 / Math.max(0.3, c.stats.as));
      hooks.emit("basic_attack", {
        unit_id: c.id,
        team: c.team,
        target_id: ward.id,
        target_kind: "ward",
        target_name: ward.kind === "control" ? "Control Ward" : "Stealth Ward",
        source_x: Number(c.x.toFixed(2)),
        source_y: Number(c.y.toFixed(2)),
        target_x: ward.x,
        target_y: ward.y,
        crit: false,
        damage: Number(c.stats.atk.toFixed(2)),
      });
      finishIntent(c, "Clear ward");
      return;
    }
  }
  const kiteStep = (e: MobaChampion): boolean => {
    if (rooted || !read.isRanged) {
      if (!read.isRanged && !rooted && ratio < 0.5 && targetCentricRatio(e) < 0.9 && !nearOwnTower) {
        // Melee disengage step when losing a trade.
        const dx = c.x - e.x;
        const dy = c.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        moveHero(state, c, c.x + (dx / d) * 1.6, c.y + (dy / d) * 1.6);
        return true;
      }
      return false;
    }
    const desired = read.range * (e.stats.range < 3.2 ? 0.88 : 0.84);
    const d = dist(c.x, c.y, e.x, e.y);
    if (d >= desired) return false;
    let vx = (c.x - e.x) / (d || 1);
    let vy = (c.y - e.y) / (d || 1);
    for (const other of state.champions) {
      if (!other.alive || other.team === c.team || other.id === e.id) continue;
      const od = dist(other.x, other.y, c.x, c.y);
      if (od > 4.6 || od < 1e-6) continue;
      const w = ((4.6 - od) / 4.6) * 0.7;
      vx += ((c.x - other.x) / od) * w;
      vy += ((c.y - other.y) / od) * w;
    }
    const mag = Math.hypot(vx, vy) || 1;
    const dest = clampToMap(c.x + (vx / mag) * 1.5, c.y + (vy / mag) * 1.5);
    if (dist(dest.x, dest.y, anchor.x, anchor.y) > 12.5 && dist(c.x, c.y, anchor.x, anchor.y) > 9.5) return false;
    moveHero(state, c, dest.x, dest.y);
    return true;
  };

  // Tower aggro juggling: step out when the tower is focused on us and we are not executing a safe dive.
  const engageUnit = championEngage as MobaChampion | null;
  const activeTarget = target as MobaActor | null;
  if (towerAggro && !rooted) {
    const safeDiveExecution =
      engageUnit && engageUnit.alive && getDive(engageUnit).killable && ratio > 0.58;
    if (!safeDiveExecution && (ratio < 0.58 || activeTarget?.kind !== "champion")) {
      const ex = c.x - towerAggro.x;
      const ey = c.y - towerAggro.y;
      const mag = Math.hypot(ex, ey);
      const range = structureRange(state, towerAggro);
      let ux: number;
      let uy: number;
      if (mag > 0.05) {
        ux = ex / mag;
        uy = ey / mag;
      } else {
        const home = FOUNTAIN[c.team];
        const hd = Math.hypot(home.x - towerAggro.x, home.y - towerAggro.y) || 1;
        ux = (home.x - towerAggro.x) / hd;
        uy = (home.y - towerAggro.y) / hd;
      }
      const out = clampToMap(towerAggro.x + ux * (range + 2.1), towerAggro.y + uy * (range + 2.1));
      moveHero(state, c, out.x, out.y);
      finishIntent(c, "Back off tower");
      return;
    }
  }

  const tgt = activeTarget;
  if (tgt) {
    const d = dist(c.x, c.y, tgt.x, tgt.y);
    const inRange = d <= c.stats.range + 0.25;
    if (inRange) {
      if (attackIfReady(state, c, tgt, hooks, attackReason)) return;
      // Waiting for attack cooldown: orb-walk / kite between autos.
      if (tgt.kind === "champion") {
        const moved = kiteStep(tgt);
        finishIntent(c, moved ? "Kite" : attackReason);
        return;
      }
      finishIntent(c, attackReason);
      return;
    }
    // Chase a selected target only when allowed and safe.
    let chase = shouldChase || mode === "fight" || mode === "push" || mode === "defend";
    if (tgt.kind === "structure") chase = chase && directive.allowStructure && canSiegeStructure(state, c, tgt);
    const chaseChampion = championTarget as MobaChampion | null;
    if (tgt.kind === "champion" && chaseChampion) {
      const diveOk = getDive(chaseChampion).safe || ownTowerNear(state, c.team, chaseChampion.x, chaseChampion.y);
      if (!diveOk) chase = false;
    }
    if (chase && dist(tgt.x, tgt.y, anchor.x, anchor.y) <= 12) {
      if (!rooted) moveHero(state, c, tgt.x, tgt.y);
      finishIntent(c, attackReason);
      return;
    }
    if (chase && tgt.kind === "structure") {
      if (!rooted) moveHero(state, c, tgt.x, tgt.y);
      finishIntent(c, attackReason);
      return;
    }
  }

  // No actionable target: contested siege with a losing local fight backs out before moving to the anchor.
  if (backOffPush && c.jobLane) {
    const info = closestLanePoint(c.x, c.y);
    const dir = laneDir(c.jobLane, info.s);
    const sign = c.team === "blue" ? -1 : 1;
    const backX = c.x + dir.x * sign * 6;
    const backY = c.y + dir.y * sign * 6;
    if (!rooted) moveHero(state, c, backX, backY);
    finishIntent(c, "Back off");
    return;
  }

  // Spacing: even without an attack target, keep ranged/careful heroes out of
  // enemy threat range unless we are intentionally baiting near our tower.
  if (!baiting && mode !== "retreat" && mode !== "recall") {
    let nearest: MobaChampion | null = null;
    let nearestD = Infinity;
    for (const e of enemyChampsNear) {
      const dd = dist(e.x, e.y, c.x, c.y);
      if (dd < nearestD) {
        nearest = e;
        nearestD = dd;
      }
    }
    if (nearest && nearestD <= Math.max(nearest.stats.range + 0.9, 3.2) && (read.isRanged || read.isSupport || ratio < 0.55)) {
      const dx = c.x - nearest.x;
      const dy = c.y - nearest.y;
      const mag = Math.hypot(dx, dy) || 1;
      const dest = clampToMap(c.x + (dx / mag) * 1.4, c.y + (dy / mag) * 1.4);
      if (dist(dest.x, dest.y, anchor.x, anchor.y) <= 12.5 || dist(c.x, c.y, anchor.x, anchor.y) < 2) {
        if (!rooted) moveHero(state, c, dest.x, dest.y);
        finishIntent(c, "Space");
        return;
      }
    }
  }

  if (baiting) {
    finishIntent(c, "Bait");
    return;
  }

  // No actionable target: move to the safe job anchor and hold.
  const dAnchor = dist(c.x, c.y, safeAnchor.x, safeAnchor.y);
  if (dAnchor > 0.5) {
    moveHero(state, c, safeAnchor.x, safeAnchor.y);
    finishIntent(
      c,
      job === "push" || job === "split"
        ? "Push lane"
        : job === "defend"
          ? "Defend lane"
          : job === "gank"
            ? "Roam"
            : job === "group" || job === "close"
              ? "Group"
              : job === "jungle"
                ? "Jungle"
                : "Farm lane",
    );
  } else {
    // At anchor with nothing to hit: if at an enemy tower without a wave, wait just outside; otherwise hold.
    finishIntent(c, mode === "defend" ? "Hold lane" : mode === "push" ? "Wait for wave" : "Farm lane");
  }
}
