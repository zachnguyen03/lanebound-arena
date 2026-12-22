import { abilityForChampion, castAbility, dist, isSilenced, isStunned } from "../../combat.js";
import type { MobaActor, MobaChampion } from "../../types.js";
import { estimateBurst, focusScore, targetEffectiveHp } from "../outplay.js";
import { locatedEnemies } from "../perception.js";
import { hpRatio } from "../valuations.js";
import { finishIntent, ownTowerNear, targetCentricRatio, type MicroContext, type MicroPlan } from "./context.js";
import { pickMinion } from "./targeting.js";

function abilityReach(def: NonNullable<ReturnType<typeof abilityForChampion>>): number {
  if (def.shape === "self" || def.shape === "circle_self") return Math.max(def.radius ?? 0, 2.2);
  return Math.max(def.range ?? 0, def.length ?? 0, def.radius ?? 0, 4.8);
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
    if (ab.pureSupport) continue;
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
    if (castAbility(state, c, skill, chosen.id, hooks)) return true;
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
