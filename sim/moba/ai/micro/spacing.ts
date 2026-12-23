/** Execution phases: what the champion does with the plan once nothing was cast. */
import { msMult } from "../../passives.js";
import { attackInterval, canSee, critRoll, dist, isRooted, launchAttack, type CombatHooks } from "../../combat.js";
import { attackCampWithBasic } from "../../camp_ai_helpers.js";
import { clampToMap, closestLanePoint, FOUNTAIN, laneDir } from "../../map.js";
import { clearNavLine } from "../../navigation.js";
import { MOBA_DT, type MobaActor, type MobaChampion, type MobaState, type MobaStructure } from "../../types.js";
import { isChampionVisibleTo, visibleEnemyWards } from "../../vision.js";
import { damageWard } from "../../wards.js";
import { isArmed, structureRange } from "../valuations.js";
import { afterAttackS, afterCast, spacingShortfall } from "../skill.js";
import { finishIntent, ownTowerNear, targetCentricRatio, type MicroContext, type MicroPlan } from "./context.js";
import { moveHero, strikePoint, towerThreatAt } from "./movement.js";
import { canSiegeStructure } from "./targeting.js";

function attackIfReady(
  state: MobaState,
  c: MobaChampion,
  target: MobaActor,
  hooks: CombatHooks,
  purpose: string,
): boolean {
  if (state.t < c.autoCd) return false;
  // The hands are still busy with the last cast: an attack comes a tick sooner than another cast would.
  if (afterCast(c, state.t, MOBA_DT)) return false;
  if (dist(c.x, c.y, target.x, target.y) > c.stats.range + 0.35) return false;
  if (!canSee(state, c.team, target)) return false;
  const crit =
    target.kind !== "structure" &&
    critRoll(state, c.id, target.id) < c.stats.crit;
  let raw = c.stats.atk * (crit ? 1.75 : 1);
  const dealt = launchAttack(state, c, target, raw, hooks);
  c.autoCd = state.t + attackInterval(state, c);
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

/** Neutral camp / river objective execution (basic attacks via camp helper). */
export function campPhase({ state, c, hooks }: MicroContext, plan: MicroPlan): boolean {
  const t = state.t;
  if (!plan.campEngage) return false;
  const camp = plan.campEngage;
  const campIntent = camp.kind === "objective" ? "Objective" : "Jungle";
  if (dist(c.x, c.y, camp.x, camp.y) <= c.stats.range + 0.35) {
    if (attackCampWithBasic(state, c, camp.id, hooks, campIntent)) return true;
    finishIntent(c, campIntent);
    return true;
  }
  if (!isRooted(c, t)) moveHero(state, c, camp.x, camp.y);
  finishIntent(c, campIntent);
  return true;
}

/**
 * Clear a visible enemy ward if it is in basic-attack range and nothing more
 * urgent is happening (keeps stealth-ward denial from overriding fights).
 */
export function wardClearPhase({ state, c, hooks, mode }: MicroContext, plan: MicroPlan): boolean {
  if (!plan.championTarget && !plan.campEngage && state.t + 1e-9 >= c.autoCd && (mode === "farm" || mode === "defend" || mode === "push")) {
    const ward = visibleEnemyWards(state, c.team)
      .filter((w) => dist(w.x, w.y, c.x, c.y) <= c.stats.range + 0.35)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
    if (ward) {
      damageWard(state, ward.id, c.id, c.stats.atk, hooks);
      c.autoCd = state.t + attackInterval(state, c);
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
      return true;
    }
  }
  return false;
}

/** Extra distance before a champion that is backing off a threat stops doing so. */
const SPACING_SLACK = 0.6;
/** How long after backing off a champion will not walk back in. */
const REENGAGE_S = 0.6;
/** Extra leash for a chase already under way. */
const CHASE_SLACK = 2;
/** After an attack, how close to the anchor is close enough, and for how long. */
const SETTLE_RANGE = 3;
const SETTLE_S = 0.6;
/** How long a backing-off heading is kept. */
const HEADING_HOLD_S = 0.4;

/** True while the threat is close enough to start, or to keep, backing off it. */
function tooClose(c: MobaChampion, d: number, start: number): boolean {
  if (d < start + (c.moveUntil ? SPACING_SLACK : 0)) return true;
  c.moveUntil = 0;
  return false;
}

/** Back off along a committed heading, so a shifting threat does not shake the champion. */
function stepAway(state: MobaState, c: MobaChampion, vx: number, vy: number, reach: number): void {
  const ahead = (x: number, y: number) => clampToMap(c.x + x * reach, c.y + y * reach);
  let keep = !!c.moveUntil && state.t < c.moveUntil - 1e-9;
  if (keep) {
    const p = ahead(c.moveX!, c.moveY!);
    keep = clearNavLine(c.x, c.y, p.x, p.y) && !towerThreatAt(state, c.team, p.x, p.y).unsafe;
  }
  if (!keep) {
    c.moveX = vx;
    c.moveY = vy;
    c.moveUntil = state.t + HEADING_HOLD_S;
  }
  const dest = ahead(c.moveX!, c.moveY!);
  moveHero(state, c, dest.x, dest.y);
}

function kiteStep(ctx: MicroContext, e: MobaChampion): boolean {
  const { state, c, anchor, ratio, read, nearOwnTower } = ctx;
  const rooted = isRooted(c, state.t);
  if (rooted || !read.isRanged) {
    if (!read.isRanged && !rooted && ratio < 0.5 && targetCentricRatio(ctx, e) < 0.9 && !nearOwnTower) {
      // Melee disengage step when losing a trade.
      const dx = c.x - e.x;
      const dy = c.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      moveHero(state, c, c.x + (dx / d) * 1.6, c.y + (dy / d) * 1.6);
      return true;
    }
    return false;
  }
  const desired = read.range * (e.stats.range < 3.2 ? 0.88 : 0.84) - spacingShortfall(state, c);
  const d = dist(c.x, c.y, e.x, e.y);
  if (!tooClose(c, d, desired)) return false;
  let vx = (c.x - e.x) / (d || 1);
  let vy = (c.y - e.y) / (d || 1);
  for (const other of state.champions) {
    if (!other.alive || other.team === c.team || other.id === e.id || !isChampionVisibleTo(state, c.team, other)) continue;
    const od = dist(other.x, other.y, c.x, c.y);
    if (od > 4.6 || od < 1e-6) continue;
    const w = ((4.6 - od) / 4.6) * 0.7;
    vx += ((c.x - other.x) / od) * w;
    vy += ((c.y - other.y) / od) * w;
  }
  const mag = Math.hypot(vx, vy) || 1;
  const dest = clampToMap(c.x + (vx / mag) * 1.5, c.y + (vy / mag) * 1.5);
  if (dist(dest.x, dest.y, anchor.x, anchor.y) > 12.5 && dist(c.x, c.y, anchor.x, anchor.y) > 9.5) return false;
  stepAway(state, c, vx / mag, vy / mag, 1.5);
  return true;
}

/** How far past a structure's range a champion backs off. */
const TOWER_MARGIN = 2.1;

/** The enemy structures that could shoot here, each with its distance, in the order structureAggroOn reads. */
function towersAround(state: MobaState, c: MobaChampion, extra: number): Array<{ s: MobaStructure; d: number }> {
  return state.structures
    .filter((s) => s.team !== c.team && s.alive && isArmed(s) && (s.structureKind !== "nexus" || s.exposed))
    .map((s) => ({ s, d: dist(c.x, c.y, s.x, s.y) }))
    .filter(({ s, d }) => d <= structureRange(state, s) + extra);
}

/** Tower aggro juggling: step out when the tower is focused on us and we are not executing a safe dive. */
export function towerAggroPhase({ state, c, mode, ratio, towerAggro, getDive }: MicroContext, plan: MicroPlan): boolean {
  const { championEngage: engageUnit, target: activeTarget } = plan;
  // Once backing off, keep going well clear: the aggro reading ends at the range edge itself.
  const leaving = c.intent === "Back off tower" && mode !== "retreat" && mode !== "recall";
  if (!towerAggro && !(leaving && towersAround(state, c, SPACING_SLACK).length > 0)) return false;
  if (isRooted(c, state.t)) return false;
  const safeDiveExecution = engageUnit && engageUnit.alive && getDive(engageUnit).killable && ratio > 0.58;
  if (safeDiveExecution || (ratio >= 0.58 && activeTarget?.kind === "champion")) return false;
  // Away from every structure in reach, the deeper the stronger: between two ranges the way out
  // lies between them, and it does not turn round when the aggro passes from one to the other.
  let vx = 0;
  let vy = 0;
  let need = 0;
  for (const { s, d } of towersAround(state, c, TOWER_MARGIN)) {
    const depth = structureRange(state, s) + TOWER_MARGIN - d;
    need = Math.max(need, depth);
    vx += ((c.x - s.x) / (d || 1)) * depth;
    vy += ((c.y - s.y) / (d || 1)) * depth;
  }
  let mag = Math.hypot(vx, vy);
  if (mag <= 0.05) {
    vx = FOUNTAIN[c.team].x - c.x;
    vy = FOUNTAIN[c.team].y - c.y;
    mag = Math.hypot(vx, vy) || 1;
  }
  const out = clampToMap(c.x + (vx / mag) * need, c.y + (vy / mag) * need);
  moveHero(state, c, out.x, out.y);
  finishIntent(c, "Back off tower");
  return true;
}

/** Attack the selected target; otherwise kite, orb-walk or chase it. */
export function attackPhase(ctx: MicroContext, plan: MicroPlan): boolean {
  const { state, c, directive, hooks, mode, anchor, getDive } = ctx;
  const rooted = isRooted(c, state.t);
  const tgt = plan.target;
  if (!tgt) return false;
  const d = dist(c.x, c.y, tgt.x, tgt.y);
  const inRange = d <= c.stats.range + 0.25;
  // Called to a fight: hit when ready, otherwise walk to the given place, so attackers fan out.
  const called = directive.calledTargetId === tgt.id;
  // Feet stay put until the hands are done with the last attack: longer for poor execution.
  const recovering = state.t < c.autoCd - attackInterval(state, c) + afterAttackS(c.attrs.execution) - 1e-9;
  if (inRange || called) {
    if (attackIfReady(state, c, tgt, hooks, plan.attackReason)) return true;
    if (called) {
      // A melee place plus this much slack is still within reach.
      const slack = c.stats.range < 3 ? 0.15 : 0.4;
      if (!rooted && !recovering && dist(c.x, c.y, anchor.x, anchor.y) > slack) moveHero(state, c, anchor.x, anchor.y);
      finishIntent(c, plan.attackReason);
      return true;
    }
    // Waiting for attack cooldown: orb-walk / kite between autos.
    if (tgt.kind === "champion") {
      const moved = !recovering && kiteStep(ctx, tgt);
      finishIntent(c, moved ? "Kite" : plan.attackReason);
      return true;
    }
    // Standing still on a wave inside an enemy champion's reach is how wave clearers died.
    const threat = tgt.kind === "minion" ? spacingThreat(ctx, plan) : null;
    if (threat && threat.d < threat.reach) return false;
    finishIntent(c, plan.attackReason);
    return true;
  }
  // Chase a selected target only when allowed and safe.
  let chase = plan.shouldChase || mode === "fight" || mode === "push" || mode === "defend";
  if (tgt.kind === "structure") chase = chase && directive.allowStructure && canSiegeStructure(state, c, tgt);
  const chaseChampion = plan.championTarget;
  if (tgt.kind === "champion" && chaseChampion) {
    const diveOk = getDive(chaseChampion).safe || ownTowerNear(state, c.team, chaseChampion.x, chaseChampion.y);
    if (!diveOk) chase = false;
  }
  // A target only hit from under an uncovered tower is dropped: walking at it ends at the edge.
  const at = chase ? strikePoint(state, c, tgt, c.stats.range) : null;
  if (chase && !at) return false;
  // A minion is not worth walking into an enemy champion's reach for, and nothing is just after
  // backing out of it. Wait at its edge: walking elsewhere would allow the chase again next tick.
  if (chase && (tgt.kind === "minion" || justBacked(ctx)) && walksIntoReach(ctx, plan, tgt)) {
    const threat = spacingThreat(ctx, plan)!;
    if (threat.d < threat.reach) return false;
    finishIntent(c, "Space");
    return true;
  }
  // A chase already under way goes a little further than a new one starts, or it stutters at the limit.
  const leash = c.intent === plan.attackReason ? 12 + CHASE_SLACK : 12;
  if (at && dist(tgt.x, tgt.y, anchor.x, anchor.y) <= leash) {
    if (!rooted && !recovering) moveHero(state, c, at.x, at.y);
    finishIntent(c, plan.attackReason);
    return true;
  }
  if (at && tgt.kind === "structure") {
    if (!rooted) moveHero(state, c, at.x, at.y);
    finishIntent(c, plan.attackReason);
    return true;
  }
  return false;
}

/** No actionable target: a contested siege with a losing local fight backs out before moving to the anchor. */
export function backOffPhase({ state, c }: MicroContext, plan: MicroPlan): boolean {
  if (!plan.backOffPush || !c.jobLane) return false;
  const rooted = isRooted(c, state.t);
  const info = closestLanePoint(c.x, c.y);
  const dir = laneDir(c.jobLane, info.s);
  const sign = c.team === "blue" ? -1 : 1;
  const backX = c.x + dir.x * sign * 6;
  const backY = c.y + dir.y * sign * 6;
  if (!rooted) moveHero(state, c, backX, backY);
  finishIntent(c, "Back off");
  return true;
}

/** The enemy a ranged, support or hurt champion keeps its distance from, and how close is too close. */
function spacingThreat(
  { state, c, mode, ratio, read, enemyChampsNear }: MicroContext,
  plan: MicroPlan,
): { enemy: MobaChampion; d: number; reach: number } | null {
  if (plan.baiting || mode === "retreat" || mode === "recall") return null;
  if (!read.isRanged && !read.isSupport && ratio >= 0.55) return null;
  let nearest: MobaChampion | null = null;
  let nearestD = Infinity;
  for (const e of enemyChampsNear) {
    const dd = dist(e.x, e.y, c.x, c.y);
    if (dd < nearestD) {
      nearest = e;
      nearestD = dd;
    }
  }
  return nearest ? { enemy: nearest, d: nearestD, reach: Math.max(nearest.stats.range + 0.9, 3.2) - spacingShortfall(state, c) } : null;
}

function justBacked({ state, c }: MicroContext): boolean {
  return !!c.moveUntil && state.t < c.moveUntil + REENGAGE_S;
}

/**
 * True when walking to `goal` would step into the threat's reach. Just after backing off, the
 * slack counts too; at other times it left champions standing off outside a reach for good.
 */
function walksIntoReach(ctx: MicroContext, plan: MicroPlan, goal: { x: number; y: number }): boolean {
  const { c } = ctx;
  const threat = spacingThreat(ctx, plan);
  const far = dist(c.x, c.y, goal.x, goal.y);
  if (!threat || far <= 0) return false;
  const step = Math.min(far, c.stats.ms * msMult(ctx.state, c) * 0.1) / far;
  const next = dist(c.x + (goal.x - c.x) * step, c.y + (goal.y - c.y) * step, threat.enemy.x, threat.enemy.y);
  return next < threat.d && next < threat.reach + (justBacked(ctx) ? SPACING_SLACK : 0);
}

/**
 * Even without an attack target, keep ranged/careful heroes out of enemy threat
 * range unless we are intentionally baiting near our tower.
 */
export function spacePhase(ctx: MicroContext, plan: MicroPlan): boolean {
  const { state, c, anchor } = ctx;
  const threat = spacingThreat(ctx, plan);
  // A called champion goes to its place (holdAnchorPhase).
  if (ctx.directive.calledTargetId || !threat || !tooClose(c, threat.d, threat.reach)) return false;
  const dx = c.x - threat.enemy.x;
  const dy = c.y - threat.enemy.y;
  const mag = Math.hypot(dx, dy) || 1;
  const dest = clampToMap(c.x + (dx / mag) * 1.4, c.y + (dy / mag) * 1.4);
  if (dist(dest.x, dest.y, anchor.x, anchor.y) > 12.5 && dist(c.x, c.y, anchor.x, anchor.y) >= 2) return false;
  if (!isRooted(c, state.t)) stepAway(state, c, dx / mag, dy / mag, 1.4);
  finishIntent(c, "Space");
  return true;
}

/** Nothing else to do: hold a bait, or move to the safe job anchor and hold there. */
export function holdAnchorPhase(ctx: MicroContext, plan: MicroPlan): boolean {
  const { state, c, mode, job, safeAnchor } = ctx;
  if (plan.baiting) {
    finishIntent(c, "Bait");
    return true;
  }
  const dAnchor = dist(c.x, c.y, safeAnchor.x, safeAnchor.y);
  // Called to a target out of sight: on to the place, under the same name.
  if (ctx.directive.calledTargetId) {
    if (dAnchor > 0.4) moveHero(state, c, safeAnchor.x, safeAnchor.y);
    finishIntent(c, "Team fight");
    return true;
  }
  // Just attacked and close to the spot: stay with the wave instead of stepping back between targets.
  if (mode !== "retreat" && mode !== "recall" && dAnchor <= SETTLE_RANGE && state.t < c.autoCd + SETTLE_S) {
    // Say so: an intent left from a run at a champion would start the run again (keepClosing).
    finishIntent(c, mode === "defend" ? "Hold lane" : mode === "push" ? "Wait for wave" : "Farm lane");
    return true;
  }
  // Wait at the edge of a reach only when the enemy can still be hit from there. Outside a longer
  // one, both sides stood off for a minute and more.
  const threat = spacingThreat(ctx, plan);
  if (dAnchor > 0.5 && threat && c.stats.range >= threat.reach && walksIntoReach(ctx, plan, safeAnchor)) {
    finishIntent(c, "Space");
    return true;
  }
  // An ally standing on the spot pushes us off it; walking back would only shake both of us.
  const taken =
    dAnchor < 1.5 &&
    state.champions.some((o) => o !== c && o.alive && o.team === c.team && dist(o.x, o.y, safeAnchor.x, safeAnchor.y) < 0.9);
  if (dAnchor > 0.5 && !taken) {
    moveHero(state, c, safeAnchor.x, safeAnchor.y);
    finishIntent(
      c,
      ctx.directive.campId
        ? "Objective"
        : job === "push" || job === "split"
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
  return true;
}
