/**
 * MOBA combat primitives. This is a simplified, deterministic interpreter of
 * the authored AbilityDef data: shapes, damage, heals, shields, CC and dashes
 * are shared across all 30 kits. Arena-specific bespoke kit scripts/passives
 * stay in the arena engine.
 */
import { abilityBaseRaw } from "../formula.js";
import { castTimeline, capabilitiesFor, mitigation } from "../combat/kernel.js";
import { MobaCombatWorld } from "../combat/moba_world.js";
import { isPilotKitAbility, planPilotShape } from "../combat/world.js";
import { KITS, type AbilityDef } from "../../data/champions/kits.js";
import { clampToMap, lanePoint } from "./map.js";
import { enemyOf, hash01 } from "./rules.js";
import type {
  MobaActor,
  MobaChampion,
  MobaMinion,
  MobaState,
  MobaStatus,
  MobaStructure,
} from "./types.js";

export interface CombatHooks {
  emit(type: string, payload: Record<string, unknown>): void;
  onChampionDeath(champ: MobaChampion, killer: MobaActor | null): void;
  onMinionDeath(minion: MobaMinion, killerChampion: MobaChampion | null): void;
  onStructureDeath(structure: MobaStructure, killerChampion: MobaChampion | null): void;
  /** Optional post-damage hook (e.g. tower plating). */
  onStructureDamaged?(structure: MobaStructure, source: MobaChampion): void;
  onChampionHitChampion(source: MobaChampion, target: MobaChampion): void;
  onRecallInterrupted(champ: MobaChampion, reason: string): void;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

export function findChampion(state: MobaState, id: string | null | undefined): MobaChampion | null {
  if (!id) return null;
  return state.champions.find((c) => c.id === id) ?? null;
}

export function findMinion(state: MobaState, id: string | null | undefined): MobaMinion | null {
  if (!id) return null;
  return state.minions.find((m) => m.id === id) ?? null;
}

export function findStructure(state: MobaState, id: string | null | undefined): MobaStructure | null {
  if (!id) return null;
  return state.structures.find((s) => s.id === id) ?? null;
}

export function findActor(state: MobaState, id: string | null | undefined): MobaActor | null {
  if (!id) return null;
  return findChampion(state, id) ?? findMinion(state, id) ?? findStructure(state, id);
}

export function actorTeam(actor: MobaActor): "blue" | "red" {
  return actor.team;
}

export function actorPos(actor: MobaActor): { x: number; y: number } {
  return { x: actor.x, y: actor.y };
}

export function isChampion(actor: MobaActor): actor is MobaChampion {
  return actor.kind === "champion";
}

/** Ability-shape targetability comes from the shared combat kernel capability table. */
export function isAbilityTarget(actor: MobaActor): boolean {
  const kind = actor.kind === "structure" ? (actor.structureKind === "nexus" ? "nexus" : "structure") : actor.kind;
  return capabilitiesFor(kind).targetableByAbilities;
}
export function isMinion(actor: MobaActor): actor is MobaMinion {
  return actor.kind === "minion";
}
export function isStructure(actor: MobaActor): actor is MobaStructure {
  return actor.kind === "structure";
}

export function activeStatuses(c: MobaChampion, t: number): MobaStatus[] {
  return c.statuses.filter((s) => s.until > t);
}

export function hasStatus(c: MobaChampion, kind: MobaStatus["kind"], t: number): boolean {
  return c.statuses.some((s) => s.kind === kind && s.until > t);
}

export function isStunned(c: MobaChampion, t: number): boolean {
  return hasStatus(c, "stun", t);
}
export function isRooted(c: MobaChampion, t: number): boolean {
  return hasStatus(c, "root", t) || hasStatus(c, "stun", t);
}
export function isSilenced(c: MobaChampion, t: number): boolean {
  return hasStatus(c, "silence", t) || hasStatus(c, "stun", t);
}
export function slowFraction(c: MobaChampion, t: number): number {
  let slow = 0;
  for (const s of c.statuses) if (s.kind === "slow" && s.until > t) slow = Math.max(slow, s.value);
  return Math.min(0.65, slow);
}
export function speedBonus(c: MobaChampion, t: number): number {
  let bonus = 0;
  for (const s of c.statuses) if (s.kind === "speed" && s.until > t) bonus = Math.max(bonus, s.value);
  return bonus;
}
export function weakenFraction(c: MobaChampion, t: number): number {
  let w = 0;
  for (const s of c.statuses) if (s.kind === "weaken" && s.until > t) w = Math.max(w, s.value);
  return Math.min(0.55, w);
}

export function addStatus(c: MobaChampion, status: MobaStatus, t: number): void {
  c.statuses = c.statuses.filter((s) => s.until > t);
  if (status.kind === "shield") {
    const existing = c.statuses.find((s) => s.kind === "shield");
    if (existing) existing.value += status.value;
    else c.statuses.push({ ...status });
    return;
  }
  const same = c.statuses.find((s) => s.kind === status.kind);
  if (same) {
    same.until = Math.max(same.until, status.until);
    same.value = Math.max(same.value, status.value);
  } else {
    c.statuses.push({ ...status });
  }
}

export function clearSoftStatuses(c: MobaChampion, t: number): void {
  c.statuses = c.statuses.filter((s) => s.until > t && s.kind === "shield");
}

export function moveToward(actor: { x: number; y: number }, tx: number, ty: number, maxDist: number): void {
  const dx = tx - actor.x;
  const dy = ty - actor.y;
  const d = Math.hypot(dx, dy);
  if (d <= 1e-9 || maxDist <= 0) return;
  const step = Math.min(d, maxDist);
  const p = clampToMap(actor.x + (dx / d) * step, actor.y + (dy / d) * step);
  actor.x = p.x;
  actor.y = p.y;
}

export function effectiveResist(target: MobaActor, school: "physical" | "magic"): number {
  if (target.kind !== "champion") return 0;
  return school === "physical" ? target.stats.pres : target.stats.mres;
}

/** Prevent abilities from killing structures: only basic attacks damage structures. */
export function structureTargetable(state: MobaState, s: MobaStructure): boolean {
  if (!s.alive) return false;
  if (s.structureKind === "nexus") return s.exposed;
  if (s.structureKind === "inhibitor") {
    const inner = state.structures.find((o) => o.team === s.team && o.lane === s.lane && o.structureKind === "tower" && o.tier === "inner");
    return !inner || !inner.alive;
  }
  if (s.tier === "inner") {
    const outer = state.structures.find((o) => o.team === s.team && o.lane === s.lane && o.tier === "outer");
    return !outer || !outer.alive;
  }
  return true;
}

export function canBasicAttackTarget(source: MobaChampion, target: MobaActor): boolean {
  if (!target.alive || target.team === source.team) return false;
  if (target.kind === "structure") return target.structureKind !== "nexus" || target.exposed;
  return true;
}

export function basicAttackDamage(
  source: MobaChampion,
  target: MobaActor,
  state: MobaState,
  salt = 0,
): { raw: number; crit: boolean } {
  const crit = target.kind !== "structure" && hash01(state.seed, state.tick, salt, target.id.length + source.id.length) < source.stats.crit;
  return { raw: source.stats.atk * (crit ? 1.75 : 1), crit };
}

/**
 * Single damage entry point. Applies mitigation, shields, recall interruption,
 * assists, death hook and champion damage bookkeeping.
 */
export function applyDamage(
  state: MobaState,
  sourceId: string | null,
  targetId: string,
  rawAmount: number,
  school: "physical" | "magic" | "true",
  hooks: CombatHooks,
  opts: { isAttack?: boolean } = {},
): number {
  const target = findActor(state, targetId);
  if (!target || !target.alive) return 0;
  const source = sourceId ? findActor(state, sourceId) : null;
  if (target.kind === "structure") {
    if (target.structureKind === "nexus" && !target.exposed) return 0;
    if (target.structureKind === "inhibitor" && !structureTargetable(state, target)) return 0;
  }
  if (source && source.team === target.team) return 0;
  let raw = rawAmount;
  if (source && source.kind === "champion") {
    raw *= 1 - weakenFraction(source, state.t);
    // Early outer-tower fortification: champions chip structures slower pre-5:00.
    if (
      target.kind === "structure" &&
      target.structureKind === "tower" &&
      target.tier === "outer" &&
      state.t < state.rules.fortificationUntil
    ) {
      raw *= 0.75;
    }
  }
  if (raw <= 0) return 0;
  const resist = school === "true" || target.kind !== "champion" ? 0 : effectiveResist(target, school);
  let dealt = raw * mitigation(resist);

  if (target.kind === "champion") {
    // Shields absorb before HP.
    for (const s of target.statuses) {
      if (s.kind !== "shield" || s.until <= state.t || dealt <= 0) continue;
      const absorbed = Math.min(s.value, dealt);
      s.value -= absorbed;
      dealt -= absorbed;
    }
    target.statuses = target.statuses.filter((s) => s.until > state.t && !(s.kind === "shield" && s.value <= 0));
  }

  const before = target.hp;
  target.hp = Math.max(0, target.hp - dealt);
  const actual = before - target.hp;

  if (target.kind === "champion") {
    target.lastDamagedTick = state.t;
    if (target.recallStartTick !== null) hooks.onRecallInterrupted(target, "damage");
    if (source && source.kind === "champion" && source.team !== target.team) {
      target.lastHitBy = source.id;
      target.assistLog = target.assistLog.filter((a) => state.tick - a.tick <= 80 && a.id !== source.id);
      target.assistLog.push({ id: source.id, tick: state.tick });
    }
  }

  if (source && source.kind === "champion") {
    if (target.kind === "champion") {
      source.damageToChampions += actual;
      hooks.onChampionHitChampion(source, target);
    } else if (target.kind === "structure") {
      source.damageToStructures += actual;
    }
  }

  if (target.kind === "structure" && source && source.kind === "champion" && actual > 0) {
    hooks.onStructureDamaged?.(target, source);
  }

  if (target.hp <= 0.0001) {
    target.hp = 0;
    target.alive = false;
    if (target.kind === "champion") hooks.onChampionDeath(target, source);
    else if (target.kind === "minion") {
      hooks.onMinionDeath(target, source && source.kind === "champion" ? source : null);
    } else {
      hooks.onStructureDeath(target, source && source.kind === "champion" ? source : null);
    }
  }
  return actual;
}

function abilityScale(level: number): number {
  return 1 + 0.06 * (level - 1);
}

function abilityDamage(ab: AbilityDef, caster: MobaChampion): number {
  if (!ab.damage || ab.damage === "none") return 0;
  const raw = abilityBaseRaw(ab, caster.stats.atk, caster.stats.pow);
  return raw * abilityScale(caster.level);
}

export function abilityForChampion(champId: string, skill: "Q" | "W" | "R"): AbilityDef | null {
  const kit = KITS[champId];
  if (!kit) return null;
  return kit[skill] ?? null;
}

export function canCastAbility(caster: MobaChampion, skill: "Q" | "W" | "R", t: number): boolean {
  const ab = abilityForChampion(caster.champ, skill);
  if (!ab || !caster.alive) return false;
  if (ab.unlock === "L5" && caster.level < 5) return false;
  if (t < caster.cds[skill]) return false;
  if (t < caster.castLockUntil) return false;
  if (isSilenced(caster, t)) return false;
  return true;
}

interface AreaHit {
  x: number;
  y: number;
  radius: number;
}

function angleBetween(ax: number, ay: number, bx: number, by: number): number {
  const ma = Math.hypot(ax, ay) || 1;
  const mb = Math.hypot(bx, by) || 1;
  const dot = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (ma * mb)));
  return Math.acos(dot);
}

function inCone(origin: { x: number; y: number }, dir: { x: number; y: number }, range: number, angleDeg: number, p: { x: number; y: number }): boolean {
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  const d = Math.hypot(dx, dy);
  if (d > range) return false;
  if (d < 0.6) return true;
  return angleBetween(dir.x, dir.y, dx, dy) <= ((angleDeg * Math.PI) / 180) / 2;
}

function inLine(origin: { x: number; y: number }, dir: { x: number; y: number }, length: number, width: number, p: { x: number; y: number }): { hit: boolean; along: number } {
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  const along = dx * dir.x + dy * dir.y;
  if (along < -0.4 || along > length) return { hit: false, along };
  const perp = Math.abs(dx * -dir.y + dy * dir.x);
  return { hit: perp <= Math.max(0.65, width / 2), along };
}

function eachEnemyChampion(state: MobaState, team: "blue" | "red"): MobaChampion[] {
  return state.champions.filter((c) => c.alive && c.team !== team);
}

function eachAllyChampion(state: MobaState, team: "blue" | "red"): MobaChampion[] {
  return state.champions.filter((c) => c.alive && c.team === team);
}

function applyAbilityPayload(
  state: MobaState,
  caster: MobaChampion,
  ab: AbilityDef,
  skill: "Q" | "W" | "R",
  primaryTarget: MobaActor | null,
  aim: { x: number; y: number },
  targets: MobaChampion[],
  includeSelf: boolean,
  hooks: CombatHooks,
): number {
  const enemyTargets = targets.filter((c) => c.team !== caster.team);
  const allyTargets = targets.filter((c) => c.team === caster.team);
  if (includeSelf && !allyTargets.includes(caster)) allyTargets.push(caster);
  let hits = 0;
  const dmg = abilityDamage(ab, caster);
  const school = ab.school ?? "magic";
  for (const enemy of enemyTargets) {
    let dealt = 0;
    const appliedCc: string[] = [];
    if (dmg > 0) {
      const before = enemy.hp;
      applyDamage(state, caster.id, enemy.id, dmg, school, hooks, { isAttack: false });
      dealt = Math.max(0, Number((before - enemy.hp).toFixed(2)));
      hits += 1;
    }
    if (enemy.alive) {
      for (const cc of ab.cc ?? []) {
        const kind = cc.kind.toLowerCase();
        if (kind.includes("stun") || kind.includes("knock") || kind.includes("sleep") || kind.includes("fear") || kind.includes("taunt") || kind.includes("petrify") || kind.includes("suppress") || kind.includes("charm")) {
          addStatus(enemy, { kind: "stun", until: state.t + Math.min(1.6, cc.duration_s), value: 0 }, state.t);
          appliedCc.push("stun");
        } else if (kind.includes("root") || kind.includes("bind") || kind.includes("snare") || kind.includes("leash")) {
          addStatus(enemy, { kind: "root", until: state.t + Math.min(1.8, cc.duration_s), value: 0 }, state.t);
          appliedCc.push("root");
        } else if (kind.includes("silence") || kind.includes("disarm") || kind.includes("ground") || kind.includes("blind")) {
          addStatus(enemy, { kind: "silence", until: state.t + Math.min(1.6, cc.duration_s), value: 0 }, state.t);
          appliedCc.push("silence");
        } else if (kind.includes("slow")) {
          addStatus(enemy, { kind: "slow", until: state.t + Math.min(2, cc.duration_s), value: 0.3 }, state.t);
          appliedCc.push("slow");
        }
      }
      if (ab.slow) {
        addStatus(enemy, { kind: "slow", until: state.t + ab.slow.duration_s, value: Math.min(0.45, ab.slow.pct) }, state.t);
        appliedCc.push("slow");
      }
      if (ab.weaken) {
        addStatus(enemy, { kind: "weaken", until: state.t + ab.weaken.duration_s, value: Math.min(0.35, ab.weaken.pct) }, state.t);
        appliedCc.push("weaken");
      }
      if (ab.pull && primaryTarget && enemy.id === primaryTarget.id) {
        const dx = caster.x - enemy.x;
        const dy = caster.y - enemy.y;
        const d = Math.hypot(dx, dy) || 1;
        moveToward(enemy, caster.x, caster.y, Math.min(2.5, d - 1.2));
        void dx;
        void dy;
      } else if (ab.knockback && primaryTarget && enemy.id === primaryTarget.id) {
        const dx = enemy.x - caster.x;
        const dy = enemy.y - caster.y;
        const d = Math.hypot(dx, dy) || 1;
        moveToward(enemy, enemy.x + (dx / d) * Math.min(2.2, ab.knockback), enemy.y + (dy / d) * Math.min(2.2, ab.knockback), 2.2);
      }
    }
    if (dealt > 0 || appliedCc.length > 0) {
      hooks.emit("ability_hit", {
        source_id: caster.id,
        source_champ: caster.champ,
        source_team: caster.team,
        target_id: enemy.id,
        target_kind: "champion",
        skill,
        skill_id: ab.name,
        damage: dealt,
        cc: appliedCc,
        x: Number(enemy.x.toFixed(2)),
        y: Number(enemy.y.toFixed(2)),
      });
    }
  }

  // Ally heals/shields: every allied champion in the affected shape gets them.
  const healRaw = ab.heal ? ab.heal.base + ab.heal.pow * caster.stats.pow : 0;
  const shieldRaw = ab.shield ? ab.shield.base + ab.shield.pow * caster.stats.pow : 0;
  for (const ally of allyTargets) {
    if (!ally.alive) continue;
    if (healRaw > 0) ally.hp = Math.min(ally.maxHp, ally.hp + healRaw);
    if (shieldRaw > 0) addStatus(ally, { kind: "shield", until: state.t + (ab.shield?.duration_s ?? 3), value: shieldRaw }, state.t);
    if (ab.dispel) {
      const hadHard = ally.statuses.some((s) => (s.kind === "stun" || s.kind === "root" || s.kind === "silence") && s.until > state.t);
      ally.statuses = ally.statuses.filter((s) => s.until > state.t && s.kind !== "slow" && s.kind !== "weaken" && s.kind !== "stun" && s.kind !== "root" && s.kind !== "silence");
      if (hadHard) ally.castLockUntil = Math.min(ally.castLockUntil, state.t);
    }
    if (ab.ally_ms_buff) {
      addStatus(ally, { kind: "speed", until: state.t + ab.ally_ms_buff.duration_s, value: Math.min(0.35, ab.ally_ms_buff.pct) }, state.t);
    }
    if (ab.ally_dr) {
      addStatus(ally, { kind: "shield", until: state.t + ab.ally_dr.duration_s, value: ally.maxHp * Math.min(0.2, ab.ally_dr.pct) }, state.t);
    }
  }
  if (primaryTarget && primaryTarget.kind !== "champion") {
    // Targeted spells can damage enemy minions. Structures are immune to abilities.
    if (dmg > 0 && primaryTarget.kind === "minion" && primaryTarget.team !== caster.team) {
      const before = primaryTarget.hp;
      applyDamage(state, caster.id, primaryTarget.id, dmg, school, hooks, { isAttack: false });
      hits += 1;
      hooks.emit("ability_hit", {
        source_id: caster.id,
        source_champ: caster.champ,
        source_team: caster.team,
        target_id: primaryTarget.id,
        target_kind: "minion",
        skill,
        skill_id: ab.name,
        damage: Math.max(0, Number((before - primaryTarget.hp).toFixed(2))),
        cc: [],
        x: Number(primaryTarget.x.toFixed(2)),
        y: Number(primaryTarget.y.toFixed(2)),
      });
    }
  }
  void aim;
  return hits;
}

/**
 * Cast a skill. `targetId` is the AI's primary target (enemy or ally); aim is
 * derived from its position for targetless casts. Returns true if the cast
 * started. Cooldowns and cast lock are applied even if the shape misses.
 */
export function castAbility(
  state: MobaState,
  caster: MobaChampion,
  skill: "Q" | "W" | "R",
  targetId: string | null,
  hooks: CombatHooks,
): boolean {
  if (!canCastAbility(caster, skill, state.t)) return false;
  const ab = abilityForChampion(caster.champ, skill);
  if (!ab) return false;
  const target = targetId ? findActor(state, targetId) : null;
  const casterStartX = caster.x;
  const casterStartY = caster.y;
  const shape = ab.shape;
  const isAllyShape = shape === "ally_target" || shape === "circle_ally";
  const wantsAlly = isAllyShape || (ab.heal !== undefined && ab.damage === "none" && (shape === "self" || shape === "circle_self"));
  let primary: MobaActor | null = target;
  if (primary && (primary.team === caster.team) !== wantsAlly) {
    if (!(shape === "self" || shape === "circle_self" || shape === "self_dash" || shape === "cone" || shape === "line" || shape === "circle_point")) {
      primary = null;
    }
  }
  if (shape === "target" && !primary) return false;
  if (shape === "ally_target" && !primary) {
    if (ab.allow_self || true) primary = caster;
    else return false;
  }
  if (shape === "ally_target" && primary && primary.team !== caster.team) return false;

  let aim = primary ? { x: primary.x, y: primary.y } : { x: caster.x + 2, y: caster.y };
  const targetPos = primary ? { x: primary.x, y: primary.y } : aim;
  const dx = targetPos.x - caster.x;
  const dy = targetPos.y - caster.y;
  let ddx = dx;
  let ddy = dy;
  const dd = Math.hypot(ddx, ddy);
  if (dd < 1e-6) {
    ddx = caster.team === "blue" ? 1 : -1;
    ddy = 0;
  } else {
    ddx /= dd;
    ddy /= dd;
  }
  const reach = ab.range > 6 ? ab.range : Math.max(ab.range, 4.5);
  const pilotPlan = isPilotKitAbility(caster.champ, skill)
    ? planPilotShape(new MobaCombatWorld(state), {
        actorId: caster.id,
        skill,
        aimX: targetPos.x,
        aimY: targetPos.y,
        targetId: primary?.id ?? null,
      })
    : null;

  // Shape targeting. Offensive targetless spells aim at the primary target if one exists.
  let enemyHits: MobaChampion[] = [];
  let allyHits: MobaChampion[] = [];
  let primaryForPayload: MobaActor | null = primary;
  let includeSelf = shape === "self" || shape === "self_dash" || shape === "circle_self" || shape === "cone" || shape === "line" || shape === "circle_point";
  const casterTeam = caster.team;

  switch (shape) {
    case "target": {
      if (primary && primary.kind === "champion" && primary.team !== casterTeam) enemyHits = [primary];
      else if (primary && primary.kind === "minion" && primary.team !== casterTeam) enemyHits = [];
      break;
    }
    case "ally_target": {
      if (primary && primary.kind === "champion" && primary.team === casterTeam) allyHits = [primary];
      includeSelf = false;
      break;
    }
    case "line": {
      if (pilotPlan) {
        enemyHits = pilotPlan.ids
          .map((id) => findChampion(state, id))
          .filter((x): x is MobaChampion => !!x);
        if (enemyHits.length === 0 && primary?.kind === "minion") primaryForPayload = primary;
        else if (ab.pierce === "first" && enemyHits.length > 0) primaryForPayload = enemyHits[0]!;
        break;
      }
      const length = ab.length ?? ab.range;
      const width = ab.width ?? 1;
      const all = eachEnemyChampion(state, casterTeam)
        .map((c) => ({ c, ...inLine({ x: caster.x, y: caster.y }, { x: ddx, y: ddy }, length, width, c) }))
        .filter((v) => v.hit)
        .sort((a, b) => a.along - b.along);
      enemyHits = ab.pierce === "first" && all.length > 0 ? [all[0]!.c] : all.map((v) => v.c);
      const minions = state.minions
        .filter((m) => m.alive && m.team !== casterTeam && inLine({ x: caster.x, y: caster.y }, { x: ddx, y: ddy }, length, width, m).hit)
        .sort((a, b) => dist(caster.x, caster.y, a.x, a.y) - dist(caster.x, caster.y, b.x, b.y));
      if (enemyHits.length === 0 && minions.length > 0) primaryForPayload = minions[0]!;
      else if (ab.pierce === "first" && enemyHits.length > 0 && all[0]) primaryForPayload = all[0]!.c;
      break;
    }
    case "cone":
    case "cone_target": {
      if (pilotPlan) {
        enemyHits = pilotPlan.ids
          .map((id) => findChampion(state, id))
          .filter((x): x is MobaChampion => !!x);
        allyHits = [];
        break;
      }
      const range = ab.range;
      const angle = ab.angle_deg ?? 70;
      enemyHits = eachEnemyChampion(state, casterTeam).filter((c) => inCone(caster, { x: ddx, y: ddy }, range, angle, c));
      allyHits = eachAllyChampion(state, casterTeam).filter((c) => inCone(caster, { x: ddx, y: ddy }, range, angle, c));
      break;
    }
    case "circle_point": {
      if (pilotPlan) {
        aim = { x: pilotPlan.landX, y: pilotPlan.landY };
        enemyHits = pilotPlan.ids
          .map((id) => findChampion(state, id))
          .filter((x): x is MobaChampion => !!x);
        break;
      }
      const distToAim = Math.min(reach, Math.max(0, Math.hypot(dx, dy)));
      const cx = caster.x + ddx * distToAim;
      const cy = caster.y + ddy * distToAim;
      aim = { x: cx, y: cy };
      const radius = ab.radius && ab.radius > 0 ? ab.radius : 2;
      enemyHits = eachEnemyChampion(state, casterTeam).filter((c) => dist(c.x, c.y, cx, cy) <= radius);
      // All-ally heals/global support spells apply to allies in the circle too.
      allyHits = eachAllyChampion(state, casterTeam).filter((c) => dist(c.x, c.y, cx, cy) <= radius);
      break;
    }
    case "circle_target": {
      const radius = ab.radius && ab.radius > 0 ? ab.radius : 2;
      if (primary) {
        enemyHits = eachEnemyChampion(state, casterTeam).filter((c) => dist(c.x, c.y, primary!.x, primary!.y) <= radius);
        allyHits = eachAllyChampion(state, casterTeam).filter((c) => dist(c.x, c.y, primary!.x, primary!.y) <= radius);
      }
      break;
    }
    case "circle_self": {
      const radius = ab.radius && ab.radius > 0 ? ab.radius : 2.5;
      enemyHits = eachEnemyChampion(state, casterTeam).filter((c) => dist(c.x, c.y, caster.x, caster.y) <= radius);
      allyHits = eachAllyChampion(state, casterTeam).filter((c) => dist(c.x, c.y, caster.x, caster.y) <= radius);
      break;
    }
    case "circle_ally": {
      const radius = ab.radius && ab.radius > 0 ? ab.radius : 2.5;
      const center = primary ?? caster;
      allyHits = eachAllyChampion(state, casterTeam).filter((c) => dist(c.x, c.y, center.x, center.y) <= radius);
      includeSelf = true;
      break;
    }
    case "self": {
      if (ab.global_ally) allyHits = eachAllyChampion(state, casterTeam);
      else allyHits = [caster];
      includeSelf = !ab.global_ally;
      break;
    }
    case "self_dash": {
      // Direction is toward the target if present, otherwise forward.
      const dash = ab.dash_tiles ?? 2.5;
      const limit = Math.min(dash, Math.max(0, dd));
      moveToward(caster, caster.x + ddx * (limit || dash), caster.y + ddy * (limit || dash), limit || dash);
      const radius = ab.radius && ab.radius > 0 ? ab.radius : 1.8;
      enemyHits = eachEnemyChampion(state, casterTeam).filter((c) => dist(c.x, c.y, caster.x, caster.y) <= radius);
      includeSelf = true;
      break;
    }
    case "streak": {
      const dash = ab.dash_tiles ?? ab.range;
      if (primary && primary.kind !== "structure") {
        const gap = Math.max(0, dist(caster.x, caster.y, primary.x, primary.y) - 1.2);
        moveToward(caster, primary.x, primary.y, Math.min(dash, gap));
        primaryForPayload = primary;
        if (primary.kind === "champion" && primary.team !== casterTeam) enemyHits = [primary];
        else if (primary.kind === "minion" && primary.team !== casterTeam) enemyHits = [];
      }
      allyHits = eachAllyChampion(state, casterTeam).filter((c) => dist(c.x, c.y, caster.x, caster.y) <= 2.2);
      includeSelf = true;
      break;
    }
    default:
      break;
  }

  // A damaging cone/line that heals allies (e.g. Ysol Q) can also heal champions in shape.
  if (allyHits.length === 0 && (shape === "cone" || shape === "cone_target" || shape === "line") && (ab.heal || ab.shield)) {
    if (shape === "line") {
      const length = ab.length ?? ab.range;
      const width = ab.width ?? 1;
      allyHits = eachAllyChampion(state, casterTeam).filter((c) => inLine({ x: caster.x, y: caster.y }, { x: ddx, y: ddy }, length, width, c).hit);
    } else {
      allyHits = eachAllyChampion(state, casterTeam).filter((c) =>
        inCone(caster, { x: ddx, y: ddy }, ab.range, ab.angle_deg ?? 70, c),
      );
    }
    includeSelf = true;
  }

  // For ally hit lists that include the caster, applyAbilityPayload handles includeSelf separately.
  const combined = [...enemyHits, ...allyHits];
  const hits = applyAbilityPayload(state, caster, ab, skill, primaryForPayload, aim, combined, includeSelf, hooks);
  // A targeted minion/ally that was not a champion target still needs its payload.
  if (shape === "target" && primary && primary.kind === "minion" && primary.team !== caster.team) {
    const dmg = abilityDamage(ab, caster);
    if (dmg > 0) applyDamage(state, caster.id, primary.id, dmg, ab.school ?? "magic", hooks, { isAttack: false });
  }

  const cd = Math.max(0.5, ab.CD_s * (1 - caster.stats.cdr));
  caster.cds[skill] = state.t + cd;
  caster.castLockUntil = state.t + Math.max(0.1, ab.cast_s);
  // Stop movement while casting; dash shapes moved the caster above.
  hooks.emit("ability_cast", {
    unit_id: caster.id,
    team: caster.team,
    skill,
    skill_id: ab.name,
    champ: caster.champ,
    cast_ms: Math.max(1, Math.round(ab.cast_s * 1000)),
    shape,
    caster_x: Number(casterStartX.toFixed(2)),
    caster_y: Number(casterStartY.toFixed(2)),
    x: Number(aim.x.toFixed(2)),
    y: Number(aim.y.toFixed(2)),
    target_id: primary ? primary.id : null,
    hits,
  });
  return true;
}

/** Nearest hostile target with an optional predicate, deterministic tie-break by id. */
export function nearestActor(
  state: MobaState,
  from: { team: "blue" | "red"; x: number; y: number },
  maxDist: number,
  filter?: (a: MobaActor) => boolean,
): MobaActor | null {
  let best: MobaActor | null = null;
  let bestD = maxDist + 1e-9;
  const consider = (a: MobaActor) => {
    if (!a.alive || a.team === from.team) return;
    if (filter && !filter(a)) return;
    const d = dist(from.x, from.y, a.x, a.y);
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && best && a.id < best.id)) {
      best = a;
      bestD = d;
    }
  };
  for (const c of state.champions) consider(c);
  for (const m of state.minions) consider(m);
  for (const s of state.structures) consider(s);
  return best;
}

export function laneSpawnPoint(lane: "top" | "mid" | "bot", team: "blue" | "red", offset = 0): { x: number; y: number; s: number } {
  const p = lanePoint(lane, team === "blue" ? 0.035 : 0.965);
  const dir = team === "blue" ? 1 : -1;
  void dir;
  return { x: p.x + offset, y: p.y, s: team === "blue" ? 0.035 : 0.965 };
}

export function towerSafety(
  state: MobaState,
  team: "blue" | "red",
  x: number,
  y: number,
  radius = 6.5,
): { inEnemyTowerRange: boolean; tower: MobaStructure | null } {
  const enemyTeam = enemyOf(team);
  let tower: MobaStructure | null = null;
  for (const s of state.structures) {
    if (!s.alive || s.team !== enemyTeam) continue;
    if (s.structureKind === "nexus" && !s.exposed) continue;
    if (dist(s.x, s.y, x, y) <= (s.structureKind === "nexus" ? 7.8 : 7.4) + 0.2) {
      if (!tower || s.id < tower.id) tower = s;
    }
  }
  void radius;
  return { inEnemyTowerRange: !!tower, tower };
}
