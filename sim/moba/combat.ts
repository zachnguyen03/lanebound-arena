/**
 * MOBA combat primitives. This is a simplified, deterministic interpreter of
 * the authored AbilityDef data: shapes, damage, heals, shields, CC and dashes
 * are shared across all 30 kits. Arena-specific bespoke kit scripts/passives
 * stay in the arena engine.
 */
import {
  asMult,
  breakShields,
  healMult,
  incomingMult,
  onAttackHit,
  onCast,
  onDamaged,
  onSkillHit,
  outgoingMult,
  passiveResist,
  type PassiveFx,
} from "./passives.js";
import { abilityBaseRaw } from "../formula.js";
import { castTimeline, capabilitiesFor, mitigation } from "../combat/kernel.js";
import { isPilotKitAbility } from "../combat/world.js";
import { KITS, type AbilityDef } from "../../data/champions/kits.js";
import { clampToMap, lanePoint } from "./map.js";
import { isPointVisible } from "./vision.js";
import { slideMove } from "./map/grid.js";
import { enemyOf, hash01 } from "./rules.js";
import { MOBA_DT } from "./types.js";
import type {
  MobaActor,
  MobaChampion,
  MobaMinion,
  MobaPendingCast,
  MobaProjectile,
  MobaState,
  MobaStatus,
  MobaStructure,
  MobaTeam,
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
  const p = slideMove(actor, clampToMap(actor.x + (dx / d) * step, actor.y + (dy / d) * step));
  actor.x = p.x;
  actor.y = p.y;
}

/** How passive rules deal damage, heal and shield. */
export function passiveFx(state: MobaState, hooks: CombatHooks): PassiveFx {
  return {
    heal: (target, amount) => {
      if (target.alive) target.hp = Math.min(target.maxHp, target.hp + amount * healMult(state, target));
    },
    shield: (target, amount, durationS) => addStatus(target, { kind: "shield", until: state.t + durationS, value: amount }, state.t),
    damage: (sourceId, targetId, raw, school) => {
      applyDamage(state, sourceId, targetId, raw, school, hooks, { isAttack: true, bonus: true });
    },
  };
}

/** Seconds from one basic attack to the next. */
export function attackInterval(state: MobaState, c: MobaChampion): number {
  return Math.max(0.35, 1 / Math.max(0.3, c.stats.as * asMult(state, c)));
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

/** Crit roll keyed on the id strings: keyed on their lengths, same-length ids rolled identically. */
export function critRoll(state: MobaState, sourceId: string, targetId: string): number {
  let h = 2166136261;
  for (const ch of `${sourceId}>${targetId}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return hash01(state.seed, state.tick, h);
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
  /** `released`: the amount was fixed when the shot left, weakening included. `bonus`: passive damage, not another hit. */
  opts: { isAttack?: boolean; released?: boolean; bonus?: boolean } = {},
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
    if (!opts.released) raw *= 1 - weakenFraction(source, state.t);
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
  const isAttack = !!opts.isAttack;
  raw *= outgoingMult(state, source, target, source?.kind === "champion" && !isAttack) * incomingMult(state, target, source, isAttack);
  const resist = school === "true" ? 0 : passiveResist(state, target, school);
  let dealt = raw * mitigation(resist);

  if (target.kind === "champion") {
    if (source && !isAttack) dealt *= breakShields(state, source, target);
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
    if (actual > 0) onDamaged(state, target, source, passiveFx(state, hooks));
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
    if (target.kind === "champion") {
      interruptCast(state, target, source?.id ?? null, hooks);
      hooks.onChampionDeath(target, source);
    } else if (target.kind === "minion") {
      hooks.onMinionDeath(target, source && source.kind === "champion" ? source : null);
    } else {
      hooks.onStructureDeath(target, source && source.kind === "champion" ? source : null);
    }
  }
  // After the damage, so a hit's own effect (Rust) starts with the next one.
  if (isAttack && !opts.bonus && source?.kind === "champion") onAttackHit(state, source, target, passiveFx(state, hooks));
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

function eachEnemyChampion(state: MobaState, team: "blue" | "red"): MobaChampion[] {
  return state.champions.filter((c) => c.alive && c.team !== team);
}

/** Enemy champions and minions: what ability shapes hit. Structures and camps are immune. */
function eachEnemyUnit(state: MobaState, team: "blue" | "red"): Array<MobaChampion | MobaMinion> {
  return [...eachEnemyChampion(state, team), ...state.minions.filter((m) => m.alive && m.team !== team)];
}

function eachAllyChampion(state: MobaState, team: "blue" | "red"): MobaChampion[] {
  return state.champions.filter((c) => c.alive && c.team === team);
}

/** Whether `team` may target `a`: buildings are public, anything else must be in sight. */
export function canSee(state: MobaState, team: MobaTeam, a: MobaActor): boolean {
  return a.team === team || a.kind === "structure" || isPointVisible(state, team, a.x, a.y);
}

/** A windup ends here if it has not released yet; the cooldown stays spent. */
export function interruptCast(state: MobaState, c: MobaChampion, by: string | null, hooks: CombatHooks): void {
  const i = state.pendingCasts.findIndex((p) => p.sourceId === c.id && p.releaseAt > state.t + 1e-9);
  if (i < 0) return;
  const [cast] = state.pendingCasts.splice(i, 1);
  c.castLockUntil = Math.min(c.castLockUntil, state.t);
  hooks.emit("cast_interrupted", { unit_id: c.id, skill: cast!.skill, by });
}

/** Attackers with more range than this shoot; the rest hit at once. */
const MELEE_RANGE = 2.5;
const ATTACK_SPEED = { champion: 18, structure: 13, minion: 10 };
/** Skill shots: line skills, and targeted skills cast from beyond melee range. */
export const LINE_SPEED = 16;
const HOMING_SPEED = 14;
/** How near a point a unit still counts as standing on it. */
export const BODY_REACH = 0.65;

export function spawnProjectile(state: MobaState, shot: Omit<MobaProjectile, "id" | "hitIds">, hooks: CombatHooks): void {
  // One source fires each of these at most once a tick.
  const id = `${state.tick}:${shot.sourceId}:${shot.skill ?? shot.kind}`;
  state.projectiles.push({ id, ...shot, hitIds: [] });
  hooks.emit("projectile_spawn", {
    proj_id: id,
    unit_id: shot.sourceId,
    kind: shot.kind,
    skill: shot.skill,
    x: Number(shot.x.toFixed(2)),
    y: Number(shot.y.toFixed(2)),
    dx: Number(shot.dx.toFixed(3)),
    dy: Number(shot.dy.toFixed(3)),
    speed: shot.speed,
  });
}

/** A shot that follows `target` from where `source` stands. */
function homing(
  source: MobaActor,
  target: MobaActor,
  speed: number,
): Pick<MobaProjectile, "team" | "sourceId" | "champ" | "x" | "y" | "dx" | "dy" | "speed" | "width" | "remaining" | "targetId"> {
  const d = dist(source.x, source.y, target.x, target.y);
  return {
    team: source.team,
    sourceId: source.id,
    champ: source.kind === "champion" ? source.champ : null,
    x: source.x,
    y: source.y,
    dx: d > 1e-9 ? (target.x - source.x) / d : source.team === "blue" ? 1 : -1,
    dy: d > 1e-9 ? (target.y - source.y) / d : 0,
    speed,
    width: 0,
    remaining: d,
    targetId: target.id,
  };
}

/**
 * A basic attack, tower shot or minion attack. Melee hits now; anything with range fires a shot
 * that carries `raw`. Returns the damage dealt, or for a shot what it will deal if nothing changes.
 */
export function launchAttack(state: MobaState, source: MobaActor, target: MobaActor, raw: number, hooks: CombatHooks): number {
  const range = source.kind === "champion" ? source.stats.range : source.range;
  if (source.kind !== "structure" && range <= MELEE_RANGE) {
    return applyDamage(state, source.id, target.id, raw, "physical", hooks, { isAttack: true });
  }
  const damage = source.kind === "champion" ? raw * (1 - weakenFraction(source, state.t)) : raw;
  const kind = source.kind === "champion" ? "attack" : source.kind === "minion" ? "minion" : "tower";
  spawnProjectile(state, { ...homing(source, target, ATTACK_SPEED[source.kind]), kind, skill: null, damage }, hooks);
  const resist = passiveResist(state, target, "physical");
  return Math.min(target.hp, damage * mitigation(resist));
}

/** Whether shots of `c`'s own team already in the air will kill `m` before an attack started now lands. */
export function doomedByShots(state: MobaState, c: MobaChampion, m: MobaMinion): boolean {
  const ticks = (d: number, speed: number) => Math.ceil(d / (speed * MOBA_DT));
  const mine = c.stats.range <= MELEE_RANGE ? 0 : ticks(dist(c.x, c.y, m.x, m.y), ATTACK_SPEED.champion);
  let damage = 0;
  for (const p of state.projectiles) {
    if (p.team === c.team && p.targetId === m.id && ticks(dist(p.x, p.y, m.x, m.y), p.speed) <= mine) damage += p.damage;
  }
  return damage >= m.hp;
}

export function applyAbilityPayload(
  state: MobaState,
  caster: MobaChampion,
  ab: AbilityDef,
  skill: "Q" | "W" | "R",
  targets: Array<MobaChampion | MobaMinion>,
  hooks: CombatHooks,
  opts: {
    /** The one unit that single-target pull and knockback move. */
    primaryId?: string | null;
    /** Knockback pushes everyone hit away from here; otherwise only the primary, away from `from`. */
    pushCentre?: { x: number; y: number } | null;
    from?: { x: number; y: number };
    includeSelf?: boolean;
    /** Damage fixed at release; computed now when left out. */
    damage?: number;
  },
): void {
  const enemyTargets = targets.filter((c) => c.team !== caster.team);
  const allyTargets = targets.filter((c): c is MobaChampion => c.kind === "champion" && c.team === caster.team);
  if (opts.includeSelf && !allyTargets.includes(caster)) allyTargets.push(caster);
  const dmg = opts.damage ?? abilityDamage(ab, caster);
  const released = opts.damage !== undefined;
  const school = ab.school ?? "magic";
  const pushCentre = opts.pushCentre ?? null;
  for (const enemy of enemyTargets) {
    let dealt = 0;
    const appliedCc: string[] = [];
    if (dmg > 0) {
      const before = enemy.hp;
      applyDamage(state, caster.id, enemy.id, dmg, school, hooks, { isAttack: false, released });
      dealt = Math.max(0, Number((before - enemy.hp).toFixed(2)));
    }
    if (enemy.kind === "champion" && enemy.alive) {
      for (const cc of ab.cc ?? []) {
        const kind = cc.kind.toLowerCase();
        // MOBA has no banish, hex or time-stop status; a stun is the nearest.
        if (kind.includes("banish") || kind.includes("hex") || kind.includes("timestop") || kind.includes("stun") || kind.includes("knock") || kind.includes("sleep") || kind.includes("fear") || kind.includes("taunt") || kind.includes("petrify") || kind.includes("suppress") || kind.includes("charm")) {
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
      if (ab.pull && enemy.id === opts.primaryId) {
        moveToward(enemy, caster.x, caster.y, Math.min(2.5, dist(enemy.x, enemy.y, caster.x, caster.y) - 1.2));
      } else if (ab.knockback && (pushCentre || enemy.id === opts.primaryId)) {
        const from = pushCentre ?? opts.from ?? caster;
        const dx = enemy.x - from.x;
        const dy = enemy.y - from.y;
        const d = Math.hypot(dx, dy) || 1;
        moveToward(enemy, enemy.x + (dx / d) * Math.min(2.2, ab.knockback), enemy.y + (dy / d) * Math.min(2.2, ab.knockback), 2.2);
      }
    }
    onSkillHit(state, caster, enemy, skill, dealt, passiveFx(state, hooks));
    if (appliedCc.includes("stun") || appliedCc.includes("silence")) interruptCast(state, enemy as MobaChampion, caster.id, hooks);
    if (dealt > 0 || appliedCc.length > 0) {
      hooks.emit("ability_hit", {
        source_id: caster.id,
        source_champ: caster.champ,
        source_team: caster.team,
        target_id: enemy.id,
        target_kind: enemy.kind,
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
    if (healRaw > 0) ally.hp = Math.min(ally.maxHp, ally.hp + healRaw * healMult(state, ally));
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
}

type Skill = "Q" | "W" | "R";

/** Direction from the caster to the aim point; the team's forward when they are the same place. */
function aimDirection(caster: MobaChampion, aim: { x: number; y: number }): { x: number; y: number; d: number } {
  const d = Math.hypot(aim.x - caster.x, aim.y - caster.y);
  if (d < 1e-6) return { x: caster.team === "blue" ? 1 : -1, y: 0, d: 0 };
  return { x: (aim.x - caster.x) / d, y: (aim.y - caster.y) / d, d };
}

/**
 * Start a skill's windup. `targetId` is the AI's primary target (enemy or ally); `aimAt`
 * overrides where a line or ground skill is aimed (to lead a walking target). The aim point is
 * fixed here; `resolveAbility` does the rest at release. Returns true if the windup started.
 */
export function castAbility(
  state: MobaState,
  caster: MobaChampion,
  skill: Skill,
  targetId: string | null,
  hooks: CombatHooks,
  aimAt?: { x: number; y: number },
): boolean {
  if (!canCastAbility(caster, skill, state.t)) return false;
  const ab = abilityForChampion(caster.champ, skill);
  if (!ab) return false;
  const shape = ab.shape;
  const wantsAlly =
    shape === "ally_target" || shape === "circle_ally" || (ab.heal !== undefined && ab.damage === "none" && (shape === "self" || shape === "circle_self"));
  let primary: MobaActor | null = targetId ? findActor(state, targetId) : null;
  // Nothing is thrown at, or aimed by, what the team cannot see.
  if (primary && !canSee(state, caster.team, primary)) return false;
  if (primary && (primary.team === caster.team) !== wantsAlly) {
    if (!(shape === "self" || shape === "circle_self" || shape === "self_dash" || shape === "cone" || shape === "line" || shape === "circle_point")) {
      primary = null;
    }
  }
  if (shape === "target" && !primary) return false;
  if (shape === "ally_target" && !primary) primary = caster;
  if (shape === "ally_target" && primary && primary.team !== caster.team) return false;

  let aim: { x: number; y: number };
  if (shape === "self" || shape === "circle_self") aim = { x: caster.x, y: caster.y };
  else if (aimAt && (shape === "line" || shape === "circle_point")) aim = { x: aimAt.x, y: aimAt.y };
  else if (primary) aim = { x: primary.x, y: primary.y };
  else if (shape === "circle_ally") aim = { x: caster.x, y: caster.y };
  else aim = { x: caster.x + (caster.team === "blue" ? 2 : -2), y: caster.y };
  if (shape === "circle_point") {
    const reach = isPilotKitAbility(caster.champ, skill) ? ab.range : ab.range > 6 ? ab.range : Math.max(ab.range, 4.5);
    const u = aimDirection(caster, aim);
    if (u.d > reach) aim = { x: caster.x + u.x * reach, y: caster.y + u.y * reach };
  }

  caster.cds[skill] = state.t + Math.max(0.5, ab.CD_s * (1 - caster.stats.cdr));
  // The caster stands still while winding up.
  caster.castLockUntil = state.t + Math.max(0.1, ab.cast_s);
  const releaseAt = state.t + ab.cast_s;
  state.pendingCasts.push({
    id: `${state.tick}:${caster.id}:${skill}`,
    team: caster.team,
    sourceId: caster.id,
    champ: caster.champ,
    skill,
    startedAt: state.t,
    releaseAt,
    landAt: releaseAt + (ab.land_delay_s ?? 0),
    aimX: aim.x,
    aimY: aim.y,
    targetId: primary ? primary.id : null,
  });
  hooks.emit("ability_cast", {
    unit_id: caster.id,
    team: caster.team,
    skill,
    skill_id: ab.name,
    champ: caster.champ,
    cast_ms: Math.max(1, Math.round(ab.cast_s * 1000)),
    release_t: releaseAt,
    shape,
    caster_x: Number(caster.x.toFixed(2)),
    caster_y: Number(caster.y.toFixed(2)),
    x: Number(aim.x.toFixed(2)),
    y: Number(aim.y.toFixed(2)),
    target_id: primary ? primary.id : null,
  });
  return true;
}

/**
 * A `target` or `streak` cast keeps to its unit only while the team sees it: the aim holds the last
 * place it was seen. Call on every pending cast, before anything moves in the tick.
 */
export function trackTarget(state: MobaState, cast: MobaPendingCast): void {
  const caster = findChampion(state, cast.sourceId);
  const ab = caster && abilityForChampion(cast.champ, cast.skill);
  if (!caster || !ab || (ab.shape !== "target" && ab.shape !== "streak")) return;
  const target = findActor(state, cast.targetId);
  if (!target || !target.alive) return;
  const seen = canSee(state, cast.team, target);
  if (seen) {
    cast.aimX = target.x;
    cast.aimY = target.y;
  }
  if (cast.landAt > state.t + 1e-9) return;
  cast.unseen = !seen;
  // A blow needs its unit in reach and, unseen, still on the spot; a shot finds that out on arrival.
  cast.miss =
    (ab.shape === "streak" || ab.range <= MELEE_RANGE) &&
    (dist(caster.x, caster.y, cast.aimX, cast.aimY) > ab.range + 1 ||
      (!seen && dist(target.x, target.y, cast.aimX, cast.aimY) > BODY_REACH));
}

/** Where a dash skill carries its caster at release, or null for a skill that does not move them. */
export function dashDestination(state: MobaState, cast: MobaPendingCast): { x: number; y: number } | null {
  const caster = findChampion(state, cast.sourceId);
  const ab = caster && abilityForChampion(cast.champ, cast.skill);
  if (!caster || !ab || !caster.alive) return null;
  const p = { x: caster.x, y: caster.y };
  if (ab.shape === "self_dash") {
    const u = aimDirection(caster, { x: cast.aimX, y: cast.aimY });
    const dash = ab.dash_tiles ?? 2.5;
    const step = Math.min(dash, u.d) || dash;
    moveToward(p, p.x + u.x * step, p.y + u.y * step, step);
    return p;
  }
  if (ab.shape !== "streak") return null;
  // A dash at a unit follows it.
  const target = findActor(state, cast.targetId);
  if (!target || !target.alive || target.kind === "structure") return null;
  // Unseen, it goes where the target was.
  const at = cast.unseen ? { x: cast.aimX, y: cast.aimY } : target;
  const gap = Math.max(0, dist(p.x, p.y, at.x, at.y) - 1.2);
  moveToward(p, at.x, at.y, Math.min(ab.dash_tiles ?? ab.range, gap));
  return p;
}

/**
 * What a cast does once it releases (or lands). The units hit are chosen now; the returned
 * function applies it, so that all casts of one tick are judged against the same positions.
 */
export function resolveAbility(state: MobaState, cast: MobaPendingCast, hooks: CombatHooks): () => void {
  const caster = findChampion(state, cast.sourceId);
  const ab = caster && abilityForChampion(cast.champ, cast.skill);
  if (!caster || !ab) return () => undefined;
  const skill = cast.skill;
  const shape = ab.shape;
  const casterTeam = caster.team;
  const aim = { x: cast.aimX, y: cast.aimY };
  const u = aimDirection(caster, aim);
  const found = findActor(state, cast.targetId);
  const primary = found && found.alive ? found : null;
  const pilot = isPilotKitAbility(cast.champ, skill);
  const within = <T extends { x: number; y: number }>(units: T[], at: { x: number; y: number }, radius: number): T[] =>
    units.filter((c) => dist(c.x, c.y, at.x, at.y) <= radius);
  const enemiesWithin = (at: { x: number; y: number }, radius: number) => within(eachEnemyUnit(state, casterTeam), at, radius);
  const alliesWithin = (at: { x: number; y: number }, radius: number) => within(eachAllyChampion(state, casterTeam), at, radius);

  let enemyHits: Array<MobaChampion | MobaMinion> = [];
  let allyHits: MobaChampion[] = [];
  let includeSelf = shape === "self" || shape === "self_dash" || shape === "circle_self" || shape === "cone" || shape === "line" || shape === "circle_point";
  // Areas centred on an ally or the caster push everyone hit; other shapes push only the primary.
  const pushCentre = shape === "circle_ally" || shape === "circle_self" ? aim : null;

  switch (shape) {
    case "target": {
      if (!primary || primary.kind === "structure" || primary.team === casterTeam || cast.miss) break;
      if (ab.range <= MELEE_RANGE) {
        enemyHits = [primary];
        break;
      }
      const speed = ab.ballistic_missile?.speed ?? HOMING_SPEED;
      const damage = abilityDamage(ab, caster) * (1 - weakenFraction(caster, state.t));
      spawnProjectile(state, { ...homing(caster, cast.unseen ? { ...primary, ...aim } : primary, speed), kind: "skill", skill, damage, ...(cast.unseen && { to: aim }) }, hooks);
      break;
    }
    case "ally_target": {
      if (primary && primary.kind === "champion" && primary.team === casterTeam) allyHits = [primary];
      includeSelf = false;
      break;
    }
    case "line": {
      spawnProjectile(
        state,
        {
          team: casterTeam,
          sourceId: caster.id,
          champ: cast.champ,
          kind: "skill",
          skill,
          x: caster.x,
          y: caster.y,
          dx: u.x,
          dy: u.y,
          speed: ab.ballistic_missile?.speed ?? ab.tidal_wave?.speed ?? LINE_SPEED,
          width: ab.width ?? 1,
          remaining: ab.length ?? ab.range,
          targetId: null,
          damage: abilityDamage(ab, caster) * (1 - weakenFraction(caster, state.t)),
        },
        hooks,
      );
      break;
    }
    case "cone":
    case "cone_target": {
      const angle = ab.angle_deg ?? (pilot && shape === "cone" ? 60 : 70);
      const inShape = (c: { x: number; y: number }) => inCone(caster, u, ab.range, angle, c);
      enemyHits = eachEnemyUnit(state, casterTeam).filter(inShape);
      if (!pilot) allyHits = eachAllyChampion(state, casterTeam).filter(inShape);
      break;
    }
    case "circle_point": {
      // A path walked from the caster, or a wall across the aim: that rectangle and no circle.
      const half = (ab.path_width ?? ab.wall_segment?.thickness ?? 0) / 2;
      if (half > 0) {
        const wall = ab.wall_segment?.length;
        // One end of the rectangle's middle line, its direction and its length.
        const [x0, y0, dx, dy, length] = wall
          ? [aim.x + (u.y * wall) / 2, aim.y - (u.x * wall) / 2, -u.y, u.x, wall]
          : [caster.x, caster.y, u.x, u.y, ab.range];
        enemyHits = eachEnemyUnit(state, casterTeam).filter((c) => {
          const along = (c.x - x0) * dx + (c.y - y0) * dy;
          return along >= 0 && along <= length && Math.abs((c.y - y0) * dx - (c.x - x0) * dy) <= half;
        });
        if (ab.ally_ms_buff?.radius) allyHits = alliesWithin(aim, ab.ally_ms_buff.radius);
        break;
      }
      const radius = pilot ? (ab.radius ?? 0) : ab.radius && ab.radius > 0 ? ab.radius : 2;
      enemyHits = enemiesWithin(aim, radius);
      // All-ally heals/global support spells apply to allies in the circle too.
      if (!pilot || ab.hits_allies) allyHits = alliesWithin(aim, radius);
      break;
    }
    case "circle_target": {
      if (!cast.targetId) break;
      const radius = ab.radius && ab.radius > 0 ? ab.radius : 2;
      enemyHits = enemiesWithin(aim, radius);
      allyHits = alliesWithin(aim, radius);
      break;
    }
    case "circle_self": {
      const radius = ab.radius && ab.radius > 0 ? ab.radius : 2.5;
      enemyHits = enemiesWithin(aim, radius);
      allyHits = alliesWithin(aim, radius);
      break;
    }
    case "circle_ally": {
      const radius = ab.radius && ab.radius > 0 ? ab.radius : 2.5;
      if (ab.damage && ab.damage !== "none") enemyHits = enemiesWithin(aim, radius);
      allyHits = alliesWithin(aim, radius);
      break;
    }
    case "self": {
      allyHits = ab.global_ally ? eachAllyChampion(state, casterTeam) : [caster];
      includeSelf = !ab.global_ally;
      break;
    }
    case "self_dash": {
      enemyHits = enemiesWithin(caster, ab.radius && ab.radius > 0 ? ab.radius : 1.8);
      includeSelf = true;
      break;
    }
    case "streak": {
      if (primary && primary.kind !== "structure" && primary.team !== casterTeam && !cast.miss) enemyHits = [primary];
      allyHits = alliesWithin(caster, 2.2);
      includeSelf = true;
      break;
    }
    default:
      break;
  }

  // A damaging cone that heals allies (e.g. Ysol Q) can also heal champions in shape.
  if (allyHits.length === 0 && (shape === "cone" || shape === "cone_target") && (ab.heal || ab.shield)) {
    allyHits = eachAllyChampion(state, casterTeam).filter((c) => inCone(caster, u, ab.range, ab.angle_deg ?? 70, c));
    includeSelf = true;
  }

  const combined = [...enemyHits, ...allyHits];
  const allies = includeSelf && !allyHits.includes(caster) ? [...allyHits, caster] : allyHits;
  return () => {
    // Before the hits, so a field laid by this cast counts for them.
    onCast(state, caster, skill, aim, allies);
    applyAbilityPayload(state, caster, ab, skill, combined, hooks, { primaryId: cast.targetId, pushCentre, includeSelf });
  };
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
    if (!s.alive || s.team !== enemyTeam || s.structureKind === "inhibitor") continue; // inhibitors do not shoot
    if (s.structureKind === "nexus" && !s.exposed) continue;
    if (dist(s.x, s.y, x, y) <= (s.structureKind === "nexus" ? state.rules.nexusRange : state.rules.towerRange) + 0.2) {
      if (!tower || s.id < tower.id) tower = s;
    }
  }
  void radius;
  return { inEnemyTowerRange: !!tower, tower };
}
