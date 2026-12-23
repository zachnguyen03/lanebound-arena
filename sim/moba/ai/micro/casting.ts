import { abilityForChampion, castAbility, dist, isSilenced, isStunned, LINE_SPEED } from "../../combat.js";
import { hasLineOfSight } from "../../map/grid.js";
import { MOBA_DT, type MobaActor, type MobaChampion, type MobaState } from "../../types.js";
import { wasPointVisible } from "../../vision.js";
import { estimateBurst, focusScore, targetEffectiveHp } from "../outplay.js";
import { locatedEnemies } from "../perception.js";
import { afterCast, aimOffset } from "../skill.js";
import { hpRatio } from "../valuations.js";
import { finishIntent, ownTowerNear, targetCentricRatio, type MicroContext, type MicroPlan } from "./context.js";
import { pickMinion } from "./targeting.js";

function abilityReach(def: NonNullable<ReturnType<typeof abilityForChampion>>): number {
  if (def.shape === "self" || def.shape === "circle_self") return Math.max(def.radius ?? 0, 2.2);
  return Math.max(def.range ?? 0, def.length ?? 0, def.radius ?? 0, 4.8);
}

/** Seconds ahead a shot is led at most. */
const MAX_LEAD_S = 0.8;
/** Faster than anyone walks or dashes: the unit was teleported, not moving. */
const TELEPORT_SPEED = 15;

/** How fast the team saw `target` walk over the last tick, or null when it has not seen it walk. */
function seenVelocity(state: MobaState, c: MobaChampion, target: MobaActor): { x: number; y: number } | null {
  if (target.kind === "structure" || target.lastX === undefined) return null;
  // Moved farther than a walk since the tick began (dash, respawn): aim at where it is now.
  if (dist(target.x, target.y, target.lastX, target.lastY!) > TELEPORT_SPEED * MOBA_DT) return null;
  // Out of sight a tick ago: the team has not seen it walk.
  if (!wasPointVisible(state, c.team, target.prevX!, target.prevY!)) return null;
  const x = (target.lastX - target.prevX!) / MOBA_DT;
  const y = (target.lastY! - target.prevY!) / MOBA_DT;
  return Math.hypot(x, y) <= TELEPORT_SPEED ? { x, y } : { x: 0, y: 0 };
}

/**
 * Where to aim a line or ground skill: where the target will be when it arrives, walking as it did
 * over the last tick. Read from the positions every champion saw at the start of the tick.
 */
export function leadAim(state: MobaState, c: MobaChampion, def: NonNullable<ReturnType<typeof abilityForChampion>>, target: MobaActor): { x: number; y: number } | undefined {
  if (def.shape !== "line" && def.shape !== "circle_point") return undefined;
  const v = seenVelocity(state, c, target);
  if (!v || target.kind === "structure") return undefined;
  const flight =
    def.shape === "line"
      ? dist(c.x, c.y, target.x, target.y) / (def.ballistic_missile?.speed ?? def.tidal_wave?.speed ?? LINE_SPEED)
      : (def.land_delay_s ?? 0);
  const lead = Math.min(MAX_LEAD_S, def.cast_s + flight);
  return { x: target.lastX! + v.x * lead, y: target.lastY! + v.y * lead };
}

/** Where the player actually points: the intended spot, missed by as much as their aim misses. */
function handAim(state: MobaState, c: MobaChampion, skill: "Q" | "W" | "R", target: MobaActor, at: { x: number; y: number }): { x: number; y: number } {
  const v = seenVelocity(state, c, target);
  const off = aimOffset(c.attrs.aim, c, at, v ? Math.hypot(v.x, v.y) : 0, { seed: state.seed, id: c.id, tick: state.tick, skill });
  return { x: at.x + off.x, y: at.y + off.y };
}

function lineReaches(c: MobaChampion, def: NonNullable<ReturnType<typeof abilityForChampion>>, at: { x: number; y: number }): boolean {
  return dist(c.x, c.y, at.x, at.y) <= (def.length ?? def.range) && hasLineOfSight(c.x, c.y, at.x, at.y);
}

function canCastOnChampion(ctx: MicroContext, e: MobaChampion): boolean {
  const { state, c, getDive } = ctx;
  const d = getDive(e);
  if (d.safe) return true;
  const eOwn = ownTowerNear(state, c.team, e.x, e.y);
  return eOwn && targetCentricRatio(ctx, e) >= 0.68;
}

/** Heals, shields and dispels come before damage. */
function trySupportCasts({ state, c, hooks, ratio, read, enemyChampsNear }: MicroContext): boolean {
  const t = state.t;
  if (isSilenced(c, t)) return false;
  const anyEnemyNear = enemyChampsNear.length > 0;
  for (const skill of ["R", "W", "Q"] as const) {
    const ab = read.abilities[skill];
    if (!ab.ready || !ab.def) continue;
    if (!(ab.hasHeal || ab.hasShield || ab.hasDispel)) continue;
    const def = ab.def;
    // A circle on an ally is aimed at the ally even when it also hurts whoever stands there.
    if (ab.hasDamage && !ab.pureSupport && def.shape !== "circle_ally") continue;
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
}

function shouldCastUlt(ctx: MicroContext, e: MobaChampion): boolean {
  const { state, c, mode, job, ratio, read, nearOwnTower } = ctx;
  const t = state.t;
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
    const ratioNow = targetCentricRatio(ctx, e);
    if (ratioNow >= 0.85) return true;
  }
  if (mode === "defend" && nearOwnTower && ratio > 0.35) return true;
  if (Math.abs(c.level - e.level) >= 1 && hp <= 0.8 && ratio > 0.4) return true;
  return false;
}

function tryOffensiveCasts(ctx: MicroContext, castChampion: MobaChampion | null, allowWaveClear: boolean): boolean {
  const { state, c, hooks, read } = ctx;
  const t = state.t;
  if (isSilenced(c, t)) return false;
  for (const skill of ["R", "W", "Q"] as const) {
    const ab = read.abilities[skill];
    if (!ab.ready || !ab.def) continue;
    if (ab.pureSupport || ab.def.shape === "circle_ally") continue;
    if (!ab.hasDamage && !ab.hasAnyCc) continue;
    let chosen: MobaActor | null = null;
    let isWaveClear = false;
    if (castChampion) {
      const reach = abilityReach(ab.def);
      if (dist(c.x, c.y, castChampion.x, castChampion.y) <= reach + 0.9) {
        const alreadyLocked = isStunned(castChampion, t) || castChampion.statuses.some((s) => s.kind === "root" && s.until > t);
        const skipLockCc = !ab.hasDamage && ab.hasHardCc && alreadyLocked;
        if (!skipLockCc && canCastOnChampion(ctx, castChampion)) {
          if (!ab.isUlt || shouldCastUlt(ctx, castChampion)) chosen = castChampion;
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
    const aim = leadAim(state, c, ab.def, chosen);
    // A line shot stops at a wall or at its length: not worth casting at what it cannot reach.
    if (ab.def.shape === "line" && !lineReaches(c, ab.def, aim ?? chosen)) continue;
    // Only a shot that is pointed can be pointed badly; the rest follow their unit.
    const pointed = ab.def.shape === "line" || ab.def.shape === "circle_point";
    if (castAbility(state, c, skill, chosen.id, hooks, pointed ? handAim(state, c, skill, chosen, aim ?? chosen) : undefined)) return true;
  }
  return false;
}

/** Who offensive spells aim at; while sieging or defending, an opportunistic poke on a safe enemy in reach. */
function pickCastChampion(ctx: MicroContext, plan: MicroPlan): MobaChampion | null {
  const { state, c, mode, read, enemyChampsNear } = ctx;
  let castChampion: MobaChampion | null = null;
  if (plan.championEngage) castChampion = plan.championEngage;
  else if (plan.target && plan.target.kind === "champion") castChampion = plan.target;
  if (!castChampion && enemyChampsNear.length > 0 && (mode === "push" || mode === "defend" || mode === "fight")) {
    let best: { e: MobaChampion; score: number } | null = null;
    for (const e of enemyChampsNear) {
      if (dist(c.x, c.y, e.x, e.y) > Math.max(read.range + 1.5, 7)) continue;
      if (!canCastOnChampion(ctx, e)) continue;
      const score = focusScore(state, c, e, { read }).score;
      if (!best || score > best.score) best = { e, score };
    }
    if (best) castChampion = best.e;
  }
  return castChampion;
}

/** Casting layer: support utility, then offensive spells with ult gating and tower/aggro safety. */
export function castPhase(ctx: MicroContext, plan: MicroPlan): boolean {
  const { state, c, mode, job, ratio, enemyChampsNear } = ctx;
  // Slow hands need a moment after one cast before the next.
  if (afterCast(c, state.t)) return false;
  const castChampion = pickCastChampion(ctx, plan);
  const allowWaveClear =
    mode === "defend" ||
    job === "push" ||
    job === "split" ||
    ((job === "farm" || job === "group") &&
      enemyChampsNear.length === 0 &&
      state.minions.some((m) => m.alive && m.team !== c.team && dist(m.x, m.y, c.x, c.y) <= 7) &&
      ratio > 0.45);
  if (trySupportCasts(ctx) || tryOffensiveCasts(ctx, castChampion, allowWaveClear)) {
    finishIntent(c, "Cast");
    return true;
  }
  return false;
}
