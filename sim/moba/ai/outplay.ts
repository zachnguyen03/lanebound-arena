/**
 * Human-like outplay / combat-read layer.
 *
 * Pure, stateless helpers shared by the macro assignment, survival override
 * and micro execution layers:
 *   - ability / burst reads (cooldowns, CC, ult, escape, shields)
 *   - dive safety (numbers, tower aggro geometry, CC/ult availability, escape)
 *   - cooldown-aware trade evaluation (minion aggro, burst exchange)
 *   - survival / bait / recall timing
 *   - target focus scoring (killability, role value, team focus, peel)
 *
 * No wall-clock, no Math.random. Any cadence/imperfection uses deterministic
 * hashes of seed/tick/id from decision.ts.
 */
import { abilityBaseRaw } from "../../formula.js";
import { abilityForChampion, canCastAbility, dist, hasStatus, isStunned } from "../combat.js";
import { championClass, enemyOf } from "../rules.js";
import { isChampionVisibleTo } from "../vision.js";
import type { ChampClass } from "../../../data/champions/defs.js";
import type { AbilityDef } from "../../../data/champions/kits.js";
import type { MobaChampion, MobaState, MobaTeam, Role } from "../types.js";
import { clamp, clamp01, idHash, seededNoise } from "./decision.js";
import type { TeamPhase } from "./phase.js";
import {
  canAffordNextItem,
  championPower,
  hpRatio,
  inOwnFountain,
  localFight,
  nextItemInfo,
  isArmed,
  safeToRecall,
  structureRange,
} from "./valuations.js";
import { locatedEnemies } from "./perception.js";
import { diveRiskSlack, followTicks, judgement } from "./skill.js";

export type SkillKey = "Q" | "W" | "R";
const SKILLS: readonly SkillKey[] = ["Q", "W", "R"];

export interface AbilityRead {
  skill: SkillKey;
  def: AbilityDef | null;
  ready: boolean;
  cdLeft: number;
  unlocked: boolean;
  isUlt: boolean;
  range: number;
  reach: number;
  school: "physical" | "magic" | "true";
  rawDamage: number;
  hasDamage: boolean;
  hasHeal: boolean;
  hasShield: boolean;
  hasDispel: boolean;
  hasHardCc: boolean;
  hasAnyCc: boolean;
  hasSlow: boolean;
  hasDash: boolean;
  pureSupport: boolean;
  allyShape: boolean;
}

export interface CombatRead {
  champId: string;
  role: Role;
  cls: ChampClass;
  isRanged: boolean;
  isSupport: boolean;
  isCarry: boolean;
  isFrontline: boolean;
  range: number;
  autoDmg: number;
  abilities: Record<SkillKey, AbilityRead>;
  readyAbilities: number;
  readyDamageAbilities: number;
  ultReady: boolean;
  hardCcReady: boolean;
  anyCcReady: boolean;
  slowReady: boolean;
  healReady: boolean;
  shieldReady: boolean;
  dispelReady: boolean;
  dashReady: boolean;
  escapeReady: boolean;
  burstRaw: number;
  shieldHp: number;
  effectiveHp: number;
  /** Base burst + 1.7 autos, unmitigated (resists applied by estimateBurst). */
  rawBurst: number;
}

export function championClassOrNull(champId: string): ChampClass | null {
  try {
    return championClass(champId);
  } catch {
    return null;
  }
}

/** Deterministic personality trait in roughly [0.88, 1.12]: 1 = average. */
export function championPersonality(seed: number, champId: string): { aggression: number; caution: number; greed: number } {
  const h = idHash(champId) ^ Math.imul((seed >>> 0) + 0x9e37, 0x85ebca6b);
  const a = ((h >>> 0) % 1000) / 1000;
  const b = (((h >>> 10) >>> 0) % 1000) / 1000;
  const c = (((h >>> 20) >>> 0) % 1000) / 1000;
  return { aggression: 0.88 + a * 0.24, caution: 0.9 + b * 0.2, greed: 0.9 + c * 0.2 };
}

export function activeShieldHp(c: MobaChampion, t: number): number {
  let shield = 0;
  for (const s of c.statuses) {
    if (s.kind === "shield" && s.until > t) shield += s.value;
  }
  return shield;
}

export function isHardCcKind(kind: string): boolean {
  const k = kind.toLowerCase();
  return (
    k.includes("stun") ||
    k.includes("root") ||
    k.includes("silence") ||
    k.includes("knock") ||
    k.includes("sleep") ||
    k.includes("fear") ||
    k.includes("taunt") ||
    k.includes("petrify") ||
    k.includes("suppress") ||
    k.includes("charm") ||
    k.includes("bind") ||
    k.includes("snare") ||
    k.includes("leash") ||
    k.includes("ground") ||
    k.includes("disarm") ||
    k.includes("blind")
  );
}

function readAbility(c: MobaChampion, skill: SkillKey, t: number): AbilityRead {
  const def = abilityForChampion(c.champ, skill);
  const unlocked = !!def && (def.unlock !== "L5" || c.level >= 5);
  const ready = canCastAbility(c, skill, t);
  const cdLeft = Math.max(0, c.cds[skill] - t);
  const hasDamage = !!def && !!def.damage && def.damage !== "none";
  const rawDamage = def && hasDamage ? abilityBaseRaw(def, c.stats.atk, c.stats.pow) * (1 + 0.06 * (c.level - 1)) : 0;
  const hasHeal = !!def?.heal;
  const hasShield = !!def?.shield || !!def?.ally_dr;
  const hasDispel = def?.dispel !== undefined;
  let hasHardCc = false;
  let hasAnyCc = false;
  for (const cc of def?.cc ?? []) {
    hasAnyCc = true;
    if (isHardCcKind(cc.kind)) hasHardCc = true;
  }
  const hasSlow = !!def?.slow || (def?.cc ?? []).some((cc) => cc.kind.toLowerCase().includes("slow"));
  if (hasSlow) hasAnyCc = true;
  const hasDash = def?.shape === "self_dash" || def?.shape === "streak";
  const allyShape =
    def?.shape === "ally_target" || def?.shape === "circle_ally" || def?.shape === "self" || def?.shape === "circle_self";
  const pureSupport = (hasHeal || hasShield || hasDispel) && (!hasDamage || allyShape) && !hasHardCc;
  const range = def?.range ?? 0;
  const reach = Math.max(def?.range ?? 0, def?.radius ?? 0, def?.length ?? 0, 5);
  const school = def?.school === "physical" ? "physical" : def?.school === "magic" ? "magic" : "magic";
  return {
    skill,
    def,
    ready,
    cdLeft,
    unlocked,
    isUlt: skill === "R",
    range,
    reach,
    school,
    rawDamage,
    hasDamage,
    hasHeal,
    hasShield,
    hasDispel,
    hasHardCc,
    hasAnyCc,
    hasSlow,
    hasDash,
    pureSupport,
    allyShape,
  };
}

/** Read a champion's combat capabilities once per micro tick. */
export function readCombat(c: MobaChampion, t: number): CombatRead {
  const abilities = {
    Q: readAbility(c, "Q", t),
    W: readAbility(c, "W", t),
    R: readAbility(c, "R", t),
  };
  const cls = championClassOrNull(c.champ) ?? "Fighter";
  const isRanged = c.stats.range >= 3.2;
  const isSupport = c.slot === "support" || cls === "Enchanter";
  const isCarry = c.slot === "adc" || c.slot === "mid";
  const isFrontline = cls === "Tank" || cls === "Fighter" || (c.slot === "top" && !isRanged);
  const autoDmg = c.stats.atk * (1 + c.stats.crit * 0.75);
  const list = [abilities.Q, abilities.W, abilities.R];
  let readyAbilities = 0;
  let readyDamageAbilities = 0;
  let hardCcReady = false;
  let anyCcReady = false;
  let slowReady = false;
  let healReady = false;
  let shieldReady = false;
  let dispelReady = false;
  let dashReady = false;
  let burstRaw = 0;
  for (const ab of list) {
    if (ab.ready) {
      readyAbilities += 1;
      if (ab.hasDamage && !ab.pureSupport) {
        readyDamageAbilities += 1;
        burstRaw += ab.rawDamage;
      }
      if (ab.hasHardCc) hardCcReady = true;
      if (ab.hasAnyCc) anyCcReady = true;
      if (ab.hasSlow) slowReady = true;
      if (ab.hasHeal) healReady = true;
      if (ab.hasShield) shieldReady = true;
      if (ab.hasDispel) dispelReady = true;
      if (ab.hasDash) dashReady = true;
    }
  }
  const shieldHp = activeShieldHp(c, t);
  const effectiveHp = c.hp + shieldHp;
  const escapeReady = dashReady || c.statuses.some((s) => s.kind === "speed" && s.until > t);
  return {
    champId: c.id,
    role: c.slot,
    cls,
    isRanged,
    isSupport,
    isCarry,
    isFrontline,
    range: c.stats.range,
    autoDmg,
    abilities,
    readyAbilities,
    readyDamageAbilities,
    ultReady: abilities.R.ready,
    hardCcReady,
    anyCcReady,
    slowReady,
    healReady,
    shieldReady,
    dispelReady,
    dashReady,
    escapeReady,
    burstRaw,
    shieldHp,
    effectiveHp,
    rawBurst: burstRaw + autoDmg * 1.7,
  };
}

/** Estimate our burst damage against `target` using resists/shields awareness. */
export function estimateBurst(read: CombatRead, target: MobaChampion): number {
  const presMit = 100 / (100 + Math.max(0, target.stats.pres));
  const mresMit = 100 / (100 + Math.max(0, target.stats.mres));
  let total = 0;
  for (const skill of SKILLS) {
    const ab = read.abilities[skill];
    if (!ab.ready || !ab.hasDamage || ab.pureSupport || ab.rawDamage <= 0) continue;
    const mit = ab.school === "physical" ? presMit : mresMit;
    total += ab.rawDamage * mit;
  }
  total += read.autoDmg * 1.7 * presMit;
  return total;
}

export function targetEffectiveHp(target: MobaChampion, t: number): number {
  return target.hp + activeShieldHp(target, t);
}

/** Lightweight check for any of these nearby allies with a ready heal/shield/dispel or CC. */
function nearbyAllySupport(state: MobaState, allies: readonly MobaChampion[]): { peel: boolean; cc: boolean } {
  let peel = false;
  let cc = false;
  for (const a of allies) {
    for (const skill of SKILLS) {
      if (!canCastAbility(a, skill, state.t)) continue;
      const def = abilityForChampion(a.champ, skill);
      if (!def) continue;
      if (def.heal || def.shield || def.ally_dr || def.dispel) peel = true;
      for (const entry of def.cc ?? []) if (isHardCcKind(entry.kind)) cc = true;
    }
  }
  return { peel, cc };
}

function enemyStructureList(state: MobaState, team: MobaTeam): MobaState["structures"] {
  const enemy = enemyOf(team);
  return state.structures.filter(
    (s) => s.alive && s.team === enemy && isArmed(s) && (s.structureKind !== "nexus" || s.exposed),
  );
}

/** True when champion `c` is currently being targeted/aggroed by an enemy structure in range. */
export function structureAggroOn(state: MobaState, c: MobaChampion): MobaState["structures"][number] | null {
  for (const s of state.structures) {
    if (!s.alive || s.team === c.team) continue;
    if (s.structureKind === "nexus" && !s.exposed) continue;
    if (dist(c.x, c.y, s.x, s.y) > structureRange(state, s) + 0.6) continue;
    if (s.targetId === c.id) return s;
    if (s.aggroChampionId === c.id && s.aggroUntil > state.t) return s;
  }
  return null;
}

export interface DiveSafety {
  safe: boolean;
  score: number;
  node: string;
  reasons: string[];
  towerRisk: boolean;
  willDrawTowerAggro: boolean;
  allyCount: number;
  enemyCount: number;
  allyMinions: number;
  enemyMinions: number;
  killable: boolean;
  ourBurst: number;
  targetEffectiveHp: number;
  incomingBurst: number;
  ccAvailable: boolean;
  escapeAvailable: boolean;
  effectiveHpRatio: number;
}

/**
 * Decide whether engaging `target` is safe: numbers, tower aggro geometry,
 * killability vs CC/ult availability, enemy peel, minions and escape tools.
 */
export function diveSafety(
  state: MobaState,
  c: MobaChampion,
  target: MobaChampion,
  opts: { read?: CombatRead; targetRead?: CombatRead; radius?: number } = {},
): DiveSafety {
  const t = state.t;
  const read = opts.read ?? readCombat(c, t);
  const radius = opts.radius ?? 9.5;
  let allyCount = 0;
  let enemyCount = 0;
  const alliesNear: MobaChampion[] = [];
  const enemiesNear: MobaChampion[] = [];
  // Besides the target itself, only enemies we can place count.
  const enemies = [target, ...locatedEnemies(state, c.team).filter((e) => e.id !== target.id)];
  const supporters = enemies.slice(1).filter((e) => dist(e.x, e.y, target.x, target.y) <= 8);
  for (const ch of [...state.champions.filter((a) => a.team === c.team), ...enemies]) {
    if (!ch.alive) continue;
    const d = dist(ch.x, ch.y, target.x, target.y);
    if (d > radius) continue;
    if (ch.team === c.team) {
      allyCount += 1;
      alliesNear.push(ch);
    } else {
      enemyCount += 1;
      enemiesNear.push(ch);
    }
  }
  if (!alliesNear.some((a) => a.id === c.id) && dist(c.x, c.y, target.x, target.y) <= radius + 3) {
    allyCount += 1;
    alliesNear.push(c);
  }
  let allyMinions = 0;
  let enemyMinions = 0;
  for (const m of state.minions) {
    if (!m.alive) continue;
    if (dist(m.x, m.y, target.x, target.y) > 6.2) continue;
    if (m.team === c.team) allyMinions += 1;
    else enemyMinions += 1;
  }
  const effHpRatio = clamp01(read.effectiveHp / Math.max(1, c.maxHp));

  // Tower risk: attacking a champion draws tower aggro whenever the attacker is
  // inside the tower radius (or must step inside to reach a target under it).
  const melee = read.range < 3.2;
  let willDrawTowerAggro = false;
  let towerRiskScore = 0;
  let towerAtk = 0;
  for (const s of enemyStructureList(state, c.team)) {
    const range = structureRange(state, s);
    const cIn = dist(c.x, c.y, s.x, s.y) <= range + 0.4;
    const targetUnder = dist(target.x, target.y, s.x, s.y) <= range + 0.3;
    if (!cIn && !targetUnder) continue;
    let draws = cIn;
    if (!draws && targetUnder) {
      if (melee) draws = true;
      else {
        // Ranged can sometimes hit a target near the tower edge from outside range.
        const targetDepth = dist(target.x, target.y, s.x, s.y);
        const canHitFromOutside = targetDepth >= range + 0.4 - read.range;
        draws = !canHitFromOutside;
      }
    }
    if (!draws) continue;
    willDrawTowerAggro = true;
    towerAtk = Math.max(towerAtk, s.atk * (1 + Math.min(0.7, t / 1500)));
    // If we are already being shot by the structure, risk is real even without hitting a champ.
    if (s.targetId === c.id || (s.aggroChampionId === c.id && s.aggroUntil > t)) towerRiskScore = Math.max(towerRiskScore, 0.75);
  }
  if (willDrawTowerAggro) {
    const shotsToKill = read.effectiveHp / Math.max(1, towerAtk);
    towerRiskScore = Math.max(
      towerRiskScore,
      Math.max(0.25, clamp01(0.45 + (2.8 - Math.min(shotsToKill, 6)) * 0.1)),
    );
  }

  const targetRead = opts.targetRead ?? readCombat(target, t);
  const supportPeel = nearbyAllySupport(state, supporters).peel;
  const allySupport = nearbyAllySupport(
    state,
    state.champions.filter((a) => a.alive && a.team === c.team && a.id !== c.id && dist(a.x, a.y, c.x, c.y) <= 8.5),
  );
  const sense = judgement(state, c);
  const targetEffBase = targetEffectiveHp(target, t);
  const targetEff = targetEffBase + (supportPeel ? target.maxHp * 0.16 : 0);
  const ourBurst = estimateBurst(read, target) * sense;
  const targetHpFrac = hpRatio(target);
  const killable = ourBurst >= targetEff * 0.92 || (targetHpFrac <= 0.2 && ourBurst >= targetEff * 0.55);

  // Incoming burst from the two scariest nearby enemies (focus-fire approximation).
  const enemyBursts: number[] = [];
  for (const e of enemiesNear) {
    if (e.id === target.id) {
      enemyBursts.push(estimateBurst(targetRead, c));
    } else {
      enemyBursts.push(estimateBurst(readCombat(e, t), c));
    }
  }
  enemyBursts.sort((a, b) => b - a);
  const incomingBurst = ((enemyBursts[0] ?? 0) * 0.85 + (enemyBursts[1] ?? 0) * 0.45) * (2 - sense);
  const danger = incomingBurst >= read.effectiveHp * 0.92;

  let ccAvailable = read.hardCcReady || allySupport.cc;
  if (isStunned(target, t) || hasStatus(target, "root", t)) ccAvailable = true;
  const escapeAvailable = read.escapeReady || allySupport.peel || read.shieldReady;

  const effMinionEdge = allyMinions * 0.12 - enemyMinions * 0.18;
  const numbersOk = allyCount + effMinionEdge >= enemyCount + (willDrawTowerAggro ? 0.35 : 0);
  // Poor positioning accepts a thinner HP margin than a 50 would.
  const hpFloor =
    (willDrawTowerAggro ? (allyCount >= 2 ? 0.52 : 0.68) : 0.3) - (diveRiskSlack(c.attrs.positioning) - diveRiskSlack(50));
  const hpOk = effHpRatio >= hpFloor && !danger;
  const ccOk = !willDrawTowerAggro || ccAvailable || targetHpFrac < 0.14;
  const escapeOk = !willDrawTowerAggro || escapeAvailable || allyCount >= enemyCount + 2;
  const extremeDive =
    willDrawTowerAggro &&
    allyCount === 1 &&
    enemyCount === 1 &&
    targetHpFrac <= 0.22 &&
    ourBurst >= targetEff * 1.1 &&
    (ccAvailable || targetHpFrac <= 0.14) &&
    read.escapeReady &&
    effHpRatio >= 0.68 &&
    !danger;

  let safe: boolean;
  let node: string;
  const reasons: string[] = [];
  reasons.push(`burst ${Math.round(ourBurst)} vs targetEHP ${Math.round(targetEff)}`);
  reasons.push(`numbers ${allyCount}v${enemyCount}, minions ${allyMinions}/${enemyMinions}`);
  if (willDrawTowerAggro) reasons.push(`tower aggro risk ${(towerRiskScore * 100).toFixed(0)}%`);
  if (ccAvailable) reasons.push("CC/ult ready");
  if (escapeAvailable) reasons.push("escape/peel ready");

  if (willDrawTowerAggro) {
    if (extremeDive) {
      safe = true;
      node = "dive.tower.extreme_execute";
      reasons.push("low-HP execution with CC and escape");
    } else if (!numbersOk) {
      safe = false;
      node = "dive.numbers_down";
      reasons.push("outnumbered under tower or losing minion wave");
    } else if (!ccOk) {
      safe = false;
      node = "dive.tower.no_cc";
      reasons.push("no CC/ult to lock target under tower");
    } else if (!escapeOk) {
      safe = false;
      node = "dive.tower.no_escape";
      reasons.push("no escape or peel for tower dive");
    } else if (!hpOk) {
      safe = false;
      node = "dive.tower.hp_risk";
      reasons.push(`HP ${(effHpRatio * 100).toFixed(0)}% too low for tower dive`);
    } else if (!killable) {
      safe = false;
      node = "dive.tower.not_killable";
      reasons.push("target survives long enough for tower to punish");
    } else {
      safe = true;
      node = "dive.tower.coordinated";
      reasons.push("coordinated tower dive with kill, CC and escape");
    }
  } else if (!numbersOk) {
    safe = false;
    node = "dive.numbers_down";
    reasons.push("outnumbered or losing minion wave");
  } else if (danger && enemyCount > allyCount) {
    safe = false;
    node = "dive.incoming_burst";
    reasons.push(`outnumbered burst ${Math.round(incomingBurst)} threatens ${Math.round(read.effectiveHp)} HP`);
  } else if (effHpRatio < 0.36 && !killable) {
    safe = false;
    node = "dive.hp_risk";
    reasons.push(`HP ${(effHpRatio * 100).toFixed(0)}% too low to start a fight`);
  } else if (danger && effHpRatio < 0.48 && !killable) {
    safe = false;
    node = "dive.incoming_burst";
    reasons.push(`incoming burst ${Math.round(incomingBurst)} vs ${Math.round(read.effectiveHp)} HP`);
  } else {
    safe = true;
    node = "dive.safe";
    reasons.push("even numbers and safe engage");
  }

  let score = clamp01(
    0.46 +
      clamp((allyCount - enemyCount) * 0.12, -0.3, 0.3) +
      (killable ? 0.16 : 0) +
      (ccAvailable ? 0.08 : 0) +
      (escapeAvailable ? 0.08 : 0) +
      (effHpRatio - 0.5) * 0.22 +
      (allyMinions - enemyMinions) * 0.015 -
      towerRiskScore * 0.34,
  );
  if (willDrawTowerAggro && safe) score = Math.max(score, 0.6);
  else if (willDrawTowerAggro) score = Math.min(score, 0.49);
  if (!safe) score = Math.min(score, 0.49);

  return {
    safe,
    score,
    node,
    reasons,
    towerRisk: towerRiskScore > 0 || willDrawTowerAggro,
    willDrawTowerAggro,
    allyCount,
    enemyCount,
    allyMinions,
    enemyMinions,
    killable,
    ourBurst,
    targetEffectiveHp: targetEff,
    incomingBurst,
    ccAvailable,
    escapeAvailable,
    effectiveHpRatio: effHpRatio,
  };
}

export interface TradeEvaluation {
  favorable: boolean;
  score: number;
  node: string;
  reasons: string[];
  ourBurst: number;
  enemyBurst: number;
  killPressure: boolean;
  enemyCanKill: boolean;
  enemyAbilitiesDown: number;
  ourAbilitiesReady: number;
  minionEdge: number;
  hpEdge: number;
  burstFraction: number;
}

/** Cooldown-aware lane trade evaluation. */
export function evaluateTrade(
  state: MobaState,
  c: MobaChampion,
  enemy: MobaChampion,
  opts: { read?: CombatRead; enemyRead?: CombatRead; threshold?: number; personality?: { aggression: number } } = {},
): TradeEvaluation {
  const t = state.t;
  const read = opts.read ?? readCombat(c, t);
  const enemyRead = opts.enemyRead ?? readCombat(enemy, t);
  const sense = judgement(state, c);
  const ourBurst = estimateBurst(read, enemy) * sense;
  const enemyBurst = estimateBurst(enemyRead, c) * (2 - sense);
  const enemyEff = targetEffectiveHp(enemy, t);
  const ourEff = read.effectiveHp;
  const burstFraction = ourBurst / Math.max(1, enemyEff);
  const killPressure = ourBurst >= enemyEff * 0.95;
  const enemyCanKill = enemyBurst >= ourEff * 0.95;

  let ourMinions = 0;
  let enemyMinions = 0;
  for (const m of state.minions) {
    if (!m.alive) continue;
    const d = dist(m.x, m.y, c.x, c.y);
    if (d > 5.6) continue;
    if (m.team === c.team) ourMinions += 1;
    else enemyMinions += 1;
  }
  const minionEdge = ourMinions - enemyMinions;

  let enemyAbilitiesDown = 0;
  let enemyReadyDamaging = 0;
  for (const skill of SKILLS) {
    const ab = enemyRead.abilities[skill];
    if (!ab.unlocked) continue;
    if (!ab.ready) enemyAbilitiesDown += 1;
    else if (ab.hasDamage && !ab.pureSupport) enemyReadyDamaging += 1;
  }
  const hpEdge = hpRatio(c) - hpRatio(enemy);
  const levelEdge = (c.level - enemy.level) * 0.06;
  // Enemy key ability on cooldown is a trade window; our missing spells are a risk.
  const cdEdge = enemyAbilitiesDown * 0.06 - enemyReadyDamaging * 0.04;
  const danger = nearEnemyTower(state, c, enemy, read);
  const score =
    burstFraction * 0.95 -
    enemyBurst / Math.max(1, ourEff) * 0.85 +
    hpEdge * 0.6 +
    levelEdge +
    cdEdge +
    clamp(minionEdge * 0.05, -0.2, 0.2) +
    (read.readyDamageAbilities - 1) * 0.08 +
    (killPressure ? 0.28 : 0) -
    (enemyCanKill && !killPressure ? 0.45 : 0) -
    (danger ? 0.45 : 0);
  const threshold = (opts.threshold ?? 0.42) - ((opts.personality?.aggression ?? 1) - 1) * 0.5;
  const reasons = [
    `burst frac ${burstFraction.toFixed(2)}`,
    `enemy burst ${Math.round(enemyBurst)} vs our EHP ${Math.round(ourEff)}`,
    `enemy CDs down ${enemyAbilitiesDown}`,
    `minion edge ${minionEdge}`,
    killPressure ? "lethal window" : enemyCanKill ? "enemy lethal threat" : "no lethal",
  ];
  let node = "trade.hold";
  if (killPressure && !danger) node = "trade.all_in_lethal";
  else if (enemyCanKill && !killPressure) node = "trade.danger_no_trade";
  else if (danger) node = "trade.tower_risk";
  else if (score >= threshold) node = "trade.favorable";
  else if (score < -0.15) node = "trade.unfavorable";
  return {
    favorable: score >= threshold && !danger && !(enemyCanKill && !killPressure && hpRatio(c) < 0.55),
    score,
    node,
    reasons,
    ourBurst,
    enemyBurst,
    killPressure,
    enemyCanKill,
    enemyAbilitiesDown,
    ourAbilitiesReady: read.readyDamageAbilities,
    minionEdge,
    hpEdge,
    burstFraction,
  };
}

function nearEnemyTower(state: MobaState, c: MobaChampion, enemy: MobaChampion, read: CombatRead): boolean {
  const enemyTeam = enemyOf(c.team);
  for (const s of state.structures) {
    if (!s.alive || s.team !== enemyTeam || !isArmed(s)) continue;
    if (s.structureKind === "nexus" && !s.exposed) continue;
    const range = structureRange(state, s);
    const tgtNear = dist(enemy.x, enemy.y, s.x, s.y) <= range + 0.3;
    const cNear = dist(c.x, c.y, s.x, s.y) <= range + 0.4;
    if (!cNear && !tgtNear) continue;
    if (cNear) return true;
    if (tgtNear && read.range < 3.2) return true;
    if (tgtNear) {
      const depth = dist(enemy.x, enemy.y, s.x, s.y);
      if (depth < range + 0.4 - read.range) return true;
    }
  }
  return false;
}

export interface SurvivalEval {
  shouldRetreat: boolean;
  started: boolean;
  cleared: boolean;
  node: string;
  reason: string;
  scores: Array<{ id: string; score: number }>;
  threshold: number;
  localRatio: number;
  enemyCount: number;
  allyCount: number;
  enemyNear: boolean;
  enemyNear12: boolean;
  effectiveRatio: number;
  hpRatio: number;
  bait: boolean;
  escapeReady: boolean;
  underTowerAggro: boolean;
}

/**
 * Survival override + baiting. Uses role thresholds, escape tools, shields,
 * enemy burst lethality and tower/ally context. A low-HP hero near their own
 * tower with a winning local fight may hold to bait a dive instead of fleeing.
 */
export function evaluateSurvival(state: MobaState, c: MobaChampion): SurvivalEval {
  const t = state.t;
  const ratio = hpRatio(c);
  const read = readCombat(c, t);
  const effectiveRatio = clamp01(read.effectiveHp / Math.max(1, c.maxHp));
  let enemyCount = 0;
  let allyCount = 0;
  let nearestEnemyDist = Infinity;
  let enemyNear = false;
  let enemyNear12 = false;
  const enemies = locatedEnemies(state, c.team);
  for (const ch of [...state.champions.filter((a) => a.team === c.team), ...enemies]) {
    if (!ch.alive) continue;
    if (ch.team === c.team) {
      if (ch.id !== c.id && dist(ch.x, ch.y, c.x, c.y) <= 11) allyCount += 1;
      continue;
    }
    const d = dist(ch.x, ch.y, c.x, c.y);
    if (d <= 10) {
      enemyCount += 1;
      enemyNear = true;
    }
    if (d <= 12) enemyNear12 = true;
    if (d < nearestEnemyDist) nearestEnemyDist = d;
  }
  const fight = localFight(state, c.team, c.x, c.y, 9);
  const fountain = inOwnFountain(c.team, c.x, c.y);
  const nearOwnTower = state.structures.some(
    (s) => s.team === c.team && s.alive && isArmed(s) && dist(c.x, c.y, s.x, s.y) <= structureRange(state, s) + 3,
  );
  const towerAggro = structureAggroOn(state, c);

  // Nearest enemy burst threat (only alive enemies close enough to matter).
  let enemyBurst = 0;
  for (const e of enemies) {
    const d = dist(e.x, e.y, c.x, c.y);
    if (d > 9.5) continue;
    const burst = estimateBurst(readCombat(e, t), c);
    enemyBurst = Math.max(enemyBurst, burst) + (d < 7 ? burst * 0.25 : 0);
  }
  const threatFrac = (enemyBurst * (2 - judgement(state, c))) / Math.max(1, read.effectiveHp);
  const roleThreshold =
    (c.slot === "support" ? 0.48 : c.slot === "adc" ? 0.44 : c.slot === "mid" ? 0.4 : c.slot === "top" ? 0.32 : 0.36) * 0.9;
  let threshold = roleThreshold;
  if (read.escapeReady) threshold -= 0.045;
  else threshold += 0.02;
  if (nearOwnTower) threshold -= 0.05;
  if (allyCount >= 1) threshold -= 0.025;
  if (threatFrac > 0.85) threshold = Math.max(threshold, 0.5);
  if (enemyBurst > 0 && read.hardCcReady === false && enemies.some((e) => dist(e.x, e.y, c.x, c.y) <= 7)) {
    // enemy CC threat raises caution slightly when not under own tower
    threshold += nearOwnTower ? 0 : 0.025;
  }
  threshold = clamp(threshold, 0.22, 0.6);

  const localRatio = fight.ratio * (nearOwnTower ? 1.18 : 1);
  const bait =
    !c.retreating &&
    nearOwnTower &&
    enemyNear &&
    c.hp > c.maxHp * 0.2 &&
    allyCount >= 1 &&
    localRatio >= 1.05 &&
    !towerAggro;

  const scores = [
    { id: "hp", score: Number(ratio.toFixed(2)) },
    { id: "effectiveHp", score: Number(effectiveRatio.toFixed(2)) },
    { id: "localRatio", score: Number(localRatio.toFixed(2)) },
    { id: "threat", score: Number(threatFrac.toFixed(2)) },
    { id: "threshold", score: Number(threshold.toFixed(2)) },
    { id: "escape", score: read.escapeReady ? 1 : 0 },
    { id: "bait", score: bait ? 1 : 0 },
  ];

  const lowHpTrigger = enemyNear && effectiveRatio < threshold && !bait;
  const outnumberedTrigger =
    enemyNear && effectiveRatio < threshold + 0.1 && localRatio < 0.78 && allyCount + 1 < enemyCount && !bait;
  const lethalTrigger =
    enemyNear && threatFrac > 0.95 && effectiveRatio < 0.7 && localRatio < (bait ? 0.95 : 1.05) && allyCount + 1 <= enemyCount && !bait;

  let shouldRetreat: boolean;
  let node: string;
  let reason: string;
  if (c.retreating) {
    const recovered = (fountain && ratio >= 0.82) || (!fountain && !enemyNear12 && ratio >= 0.86);
    shouldRetreat = !recovered;
    if (recovered) {
      node = "survival.clear.recovered";
      reason = `recovered to ${(ratio * 100).toFixed(0)}% HP${fountain ? " in base" : " out of enemy range"}`;
    } else {
      node = "survival.retreat.continue";
      reason = `still retreating at ${(ratio * 100).toFixed(0)}% HP; nearest enemy ${Number.isFinite(nearestEnemyDist) ? nearestEnemyDist.toFixed(1) : "-"} tiles`;
    }
  } else if (towerAggro && ratio < 0.55 && !nearOwnTower) {
    shouldRetreat = true;
    node = "survival.retreat.tower_aggro";
    reason = `tower targeting at ${(ratio * 100).toFixed(0)}% HP`;
  } else if (lowHpTrigger) {
    shouldRetreat = true;
    node = "survival.retreat.low_hp";
    reason = `hp ${(ratio * 100).toFixed(0)}% (effective ${(effectiveRatio * 100).toFixed(0)}%) below ${(threshold * 100).toFixed(0)}% role threshold`;
  } else if (outnumberedTrigger) {
    shouldRetreat = true;
    node = "survival.retreat.outnumbered";
    reason = `hp ${(ratio * 100).toFixed(0)}%, local fight ${localRatio.toFixed(2)}, outnumbered ${allyCount + 1}v${enemyCount}`;
  } else if (lethalTrigger) {
    shouldRetreat = true;
    node = "survival.retreat.lethal_burst";
    reason = `incoming burst ${(threatFrac * 100).toFixed(0)}% of effective HP at ${(ratio * 100).toFixed(0)}% HP`;
  } else {
    shouldRetreat = false;
    if (bait) {
      node = "survival.hold.bait_tower";
      reason = `holding at ${(ratio * 100).toFixed(0)}% HP near own tower with ${localRatio.toFixed(2)} fight ratio to bait dive`;
    } else if (enemyNear) {
      node = "survival.hold.advantage";
      reason = `holding at ${(ratio * 100).toFixed(0)}% HP; local ratio ${localRatio.toFixed(2)}, threat ${(threatFrac * 100).toFixed(0)}%`;
    } else {
      node = "survival.hold.safe";
      reason = "no immediate enemy threat";
    }
  }
  const started = !c.retreating && shouldRetreat;
  const cleared = c.retreating && !shouldRetreat;
  return {
    shouldRetreat,
    started,
    cleared,
    node,
    reason,
    scores,
    threshold: Number(threshold.toFixed(2)),
    localRatio: Number(localRatio.toFixed(2)),
    enemyCount,
    allyCount,
    enemyNear,
    enemyNear12,
    effectiveRatio: Number(effectiveRatio.toFixed(2)),
    hpRatio: ratio,
    bait,
    escapeReady: read.escapeReady,
    underTowerAggro: !!towerAggro,
  };
}

export interface RecallContext {
  phase?: TeamPhase;
  enemyNexusExposed?: boolean;
  teamReset?: boolean;
}

export interface RecallEvaluation {
  utility: number;
  shouldRecall: boolean;
  safe: boolean;
  node: string;
  reason: string;
}

/**
 * Recall timing: item completion spikes, HP attrition resets, retreat/reset
 * channels, safety (not while enemies/minions are on top of us) and a strong
 * delay while an enemy nexus is open so the team never AFKs out of a close-out.
 */
export function evaluateRecallUtility(state: MobaState, c: MobaChampion, ctx: RecallContext = {}): RecallEvaluation {
  if (c.recallStartTick !== null) {
    return { utility: 2, shouldRecall: true, safe: false, node: "recall.channeling", reason: "recall channel in progress" };
  }
  const team = c.team;
  const ratio = hpRatio(c);
  const afford = canAffordNextItem(c);
  const itemInfo = afford ? nextItemInfo(c) : null;
  const fountain = inOwnFountain(team, c.x, c.y);
  if (fountain) {
    if (ratio < 0.9 || (afford && c.gold >= (c.items.length === 0 ? 400 : 500))) {
      return {
        utility: 0.98,
        shouldRecall: true,
        safe: true,
        node: "recall.fountain_wait",
        reason: `in base at ${(ratio * 100).toFixed(0)}% HP${afford ? `, shopping ${itemInfo?.item.name ?? "next item"}` : ""}`,
      };
    }
    return { utility: 0, shouldRecall: false, safe: true, node: "recall.fountain_ready", reason: "healthy and stocked" };
  }
  if (!safeToRecall(state, c)) {
    return {
      utility: 0,
      shouldRecall: false,
      safe: false,
      node: "recall.unsafe",
      reason: "enemy nearby, recently damaged, or channel unsafe",
    };
  }
  let u = 0;
  let node = "recall.not_needed";
  let reason = `hp ${(ratio * 100).toFixed(0)}%, no item window`;
  const reasons: string[] = [];
  if (afford) {
    const cost = itemInfo?.item.cost ?? 0;
    u = Math.max(u, 0.8 + (ratio < 0.6 ? 0.12 : 0) + (cost >= 600 ? 0.04 : 0));
    node = "recall.item_spike";
    reasons.push(`gold ${Math.round(c.gold)} for ${itemInfo?.item.name ?? "item"}`);
  }
  if (ratio < 0.42) {
    u = Math.max(u, 0.9 + (0.42 - ratio) * 0.8);
    node = "recall.low_hp";
    reasons.push(`low HP ${(ratio * 100).toFixed(0)}%`);
  } else if (ratio < 0.58 && ctx.phase !== "closeout") {
    u = Math.max(u, 0.7 + (0.58 - ratio) * 0.5);
    if (u > 0.7) {
      node = "recall.attrition_reset";
      reasons.push(`attrition reset at ${(ratio * 100).toFixed(0)}% HP`);
    }
  }
  if (c.retreating && ratio < 0.72) {
    u = Math.max(u, 0.96);
    node = "recall.retreat";
    reasons.push("retreating to reset");
  }
  if (ctx.teamReset && ratio < 0.95) {
    u = Math.max(u, 0.98);
    node = "recall.team_reset";
    reasons.push("team reset call");
  }
  // Never ignore an open enemy nexus to channel a non-critical recall.
  if (ctx.enemyNexusExposed && ratio >= 0.34 && u > 0) {
    const cap = ratio >= 0.55 ? 0.24 : 0.46;
    if (u > cap) {
      u = cap;
      node = "recall.delayed_open_nexus";
      reasons.push("enemy nexus open: delay recall");
    }
  }
  if (reasons.length > 0) reason = reasons.join("; ");
  const safe = true;
  return { utility: clamp01(u), shouldRecall: u >= 0.55, safe, node, reason };
}

export interface FocusScore {
  score: number;
  burstFraction: number;
  killable: boolean;
  reasons: string[];
}

/**
 * Target focus scoring: kill pressure, carry/threat role value, CC'd targets,
 * out-of-position enemies near our towers, team focus and carry peel.
 */
export function focusScore(
  state: MobaState,
  c: MobaChampion,
  enemy: MobaChampion,
  ctx: { read?: CombatRead; currentTargetId?: string | null; peelTargetId?: string | null; mode?: "farm" | "fight" | "push" | "defend" } = {},
): FocusScore {
  const t = state.t;
  const read = ctx.read ?? readCombat(c, t);
  const enemyEff = targetEffectiveHp(enemy, t);
  const burst = estimateBurst(read, enemy);
  const burstFraction = burst / Math.max(1, enemyEff);
  const killable = burstFraction >= 0.9;
  const reasons: string[] = [];
  let score = 0;

  // Role value: priority on enemy carries / squishies.
  const roleValue: Record<Role, number> = { adc: 0.24, mid: 0.2, jungle: 0.13, top: 0.07, support: 0.05 };
  const eCls = championClassOrNull(enemy.champ);
  let priority = roleValue[enemy.slot] ?? 0.08;
  if (eCls === "Assassin" || eCls === "Marksman" || eCls === "Mage") priority += 0.07;
  if (eCls === "Tank") priority -= 0.03;
  score += priority;
  reasons.push(`role value ${priority.toFixed(2)}`);

  const hpFrac = hpRatio(enemy);
  score += (1 - hpFrac) * 0.95;
  score += clamp01(1 - enemyEff / Math.max(1, enemy.maxHp)) * 0.25;
  if (hpFrac < 0.35) reasons.push(`low HP ${(hpFrac * 100).toFixed(0)}%`);

  if (killable) {
    score += 0.42;
    reasons.push(`killable burst ${burstFraction.toFixed(2)}`);
  } else {
    score += clamp01(burstFraction) * 0.22;
  }
  if (isStunned(enemy, t) || hasStatus(enemy, "root", t)) {
    score += 0.28;
    reasons.push("CC'd target");
  }
  if (activeShieldHp(enemy, t) > 0) score -= 0.08;

  const d = dist(c.x, c.y, enemy.x, enemy.y);
  const reach = Math.max(read.range + 3.5, 7);
  score -= clamp01(d / (reach * 1.6)) * 0.55;

  // Team focus fire: allies already targeting this enemy.
  let allyFocus = 0;
  for (const a of state.champions) {
    if (!a.alive || a.team !== c.team || a.id === c.id) continue;
    // Joining a teammate's fight takes as long as following any other call.
    if (a.jobTargetId === enemy.id && state.tick >= a.targetSinceTick + followTicks(c)) allyFocus += 1;
  }
  if (allyFocus > 0) {
    score += Math.min(0.24, allyFocus * 0.12);
    reasons.push(`${allyFocus} ally focus`);
  }
  if (ctx.currentTargetId === enemy.id) score += 0.18;
  if (ctx.peelTargetId === enemy.id) {
    score += 0.62;
    reasons.push("peel carry threat");
  }
  // Out of position: enemy standing under our tower or isolated from their team.
  const nearOurTower = state.structures.some(
    (s) => s.team === c.team && s.alive && isArmed(s) && dist(enemy.x, enemy.y, s.x, s.y) <= structureRange(state, s) + 0.5,
  );
  if (nearOurTower) {
    score += 0.28;
    reasons.push("tower punish");
  }
  let enemyAlliesNear = 0;
  for (const e of locatedEnemies(state, c.team)) {
    if (e.id === enemy.id) continue;
    if (dist(e.x, e.y, enemy.x, enemy.y) <= 7.5) enemyAlliesNear += 1;
  }
  if (enemyAlliesNear === 0) score += 0.1;
  // In farm mode prefer targets we can actually trade with without tower risk.
  if (ctx.mode === "farm" && hpFrac > 0.75 && !killable) score -= 0.2;
  // Focus high-threat enemies diving our own carry.
  const ownCarry = findCarry(state, c, 12);
  if (ownCarry && ownCarry.id !== enemy.id && enemy.slot !== "support") {
    if (dist(enemy.x, enemy.y, ownCarry.x, ownCarry.y) <= 7 && hpRatio(ownCarry) < 0.66) {
      score += 0.25;
      reasons.push("diving our carry");
    }
  }
  return { score, burstFraction, killable, reasons };
}

export function findCarry(state: MobaState, c: MobaChampion, radius: number): MobaChampion | null {
  let best: MobaChampion | null = null;
  let bestD = Infinity;
  for (const a of state.champions) {
    if (!a.alive || a.team !== c.team || a.id === c.id) continue;
    if (a.slot !== "adc" && a.slot !== "mid") continue;
    const d = dist(a.x, a.y, c.x, c.y);
    if (d > radius) continue;
    const score = d + (a.slot === "adc" ? 0 : 2);
    if (score < bestD - 1e-9 || (Math.abs(score - bestD) <= 1e-9 && best && a.id < best.id)) {
      best = a;
      bestD = score;
    }
  }
  return best;
}

/** Enemy champion currently diving/attacking an allied carry near `c` (peel target). */
export function findPeelThreat(state: MobaState, c: MobaChampion, radius = 11): MobaChampion | null {
  if (c.slot !== "support" && c.slot !== "top" && c.slot !== "jungle") {
    const cls = championClassOrNull(c.champ);
    if (cls !== "Tank" && cls !== "Enchanter") return null;
  }
  const carry = findCarry(state, c, radius);
  if (!carry) return null;
  let best: MobaChampion | null = null;
  let bestScore = -Infinity;
  for (const e of state.champions) {
    if (!e.alive || e.team === c.team) continue;
    if (!isChampionVisibleTo(state, c.team, e)) continue;
    if (dist(e.x, e.y, carry.x, carry.y) > 6.5) continue;
    if (dist(e.x, e.y, c.x, c.y) > radius + 2) continue;
    const threat = (1 - hpRatio(carry)) * 1.2 + championPower(e, state.t) / 1000 + (carry.lastHitBy === e.id ? 0.6 : 0);
    if (threat > bestScore + 1e-9 || (Math.abs(threat - bestScore) <= 1e-9 && best && e.id < best.id)) {
      best = e;
      bestScore = threat;
    }
  }
  return best;
}

/**
 * Deterministic human-like imperfection: small bounded error applied to
 * threshold decisions (e.g. trade/dive cutoffs). Stable per 2 s bucket so it
 * feels like hesitation/confidence rather than random twitching.
 */
export function humanThresholdNoise(seed: number, tick: number, champId: string, salt: number, amplitude = 0.04): number {
  return seededNoise(seed, tick, idHash(champId), salt, amplitude, 20);
}
