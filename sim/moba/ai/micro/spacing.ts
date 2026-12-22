/** Execution phases: what the champion does with the plan once nothing was cast. */
import { applyDamage, critRoll, dist, isRooted, type CombatHooks } from "../../combat.js";
import { attackCampWithBasic } from "../../camp_ai_helpers.js";
import { clampToMap, closestLanePoint, FOUNTAIN, laneDir } from "../../map.js";
import type { MobaActor, MobaChampion, MobaState } from "../../types.js";
import { visibleEnemyWards } from "../../vision.js";
import { damageWard } from "../../wards.js";
import { structureRange } from "../valuations.js";
import { finishIntent, ownTowerNear, targetCentricRatio, type MicroContext, type MicroPlan } from "./context.js";
import { moveHero } from "./movement.js";
import { canSiegeStructure } from "./targeting.js";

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
      return true;
    }
  }
  return false;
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
}

/** Tower aggro juggling: step out when the tower is focused on us and we are not executing a safe dive. */
export function towerAggroPhase({ state, c, ratio, towerAggro, getDive }: MicroContext, plan: MicroPlan): boolean {
  const { championEngage: engageUnit, target: activeTarget } = plan;
  const rooted = isRooted(c, state.t);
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
      return true;
    }
  }
  return false;
}

/** Attack the selected target; otherwise kite, orb-walk or chase it. */
export function attackPhase(ctx: MicroContext, plan: MicroPlan): boolean {
  const { state, c, directive, hooks, mode, anchor, getDive } = ctx;
  const rooted = isRooted(c, state.t);
  const tgt = plan.target;
  if (!tgt) return false;
  const d = dist(c.x, c.y, tgt.x, tgt.y);
  const inRange = d <= c.stats.range + 0.25;
  if (inRange) {
    if (attackIfReady(state, c, tgt, hooks, plan.attackReason)) return true;
    // Waiting for attack cooldown: orb-walk / kite between autos.
    if (tgt.kind === "champion") {
      const moved = kiteStep(ctx, tgt);
      finishIntent(c, moved ? "Kite" : plan.attackReason);
      return true;
    }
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
  if (chase && dist(tgt.x, tgt.y, anchor.x, anchor.y) <= 12) {
    if (!rooted) moveHero(state, c, tgt.x, tgt.y);
    finishIntent(c, plan.attackReason);
    return true;
  }
  if (chase && tgt.kind === "structure") {
    if (!rooted) moveHero(state, c, tgt.x, tgt.y);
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

/**
 * Even without an attack target, keep ranged/careful heroes out of enemy threat
 * range unless we are intentionally baiting near our tower.
 */
export function spacePhase({ state, c, mode, anchor, ratio, read, enemyChampsNear }: MicroContext, plan: MicroPlan): boolean {
  if (plan.baiting || mode === "retreat" || mode === "recall") return false;
  const rooted = isRooted(c, state.t);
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
      return true;
    }
  }
  return false;
}

/** Nothing else to do: hold a bait, or move to the safe job anchor and hold there. */
export function holdAnchorPhase({ state, c, mode, job, safeAnchor }: MicroContext, plan: MicroPlan): boolean {
  if (plan.baiting) {
    finishIntent(c, "Bait");
    return true;
  }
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
  return true;
}
