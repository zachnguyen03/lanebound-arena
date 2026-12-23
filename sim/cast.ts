/**
 * Generic ability effect interpreter (S1).
 * Reads AbilityDef from kits.ts — no per-champ numeric branches.
 */
import { abilityFor, isLeapSkill } from "./ability_mods.js";
import { type AbilityDef, type AbilityShape } from "../data/champions/kits.js";
import { CHAMPIONS } from "../data/champions/defs.js";
import { rMinLevel } from "./teamfight.js";
import type { Constants } from "./constants.js";
import { cancelAutoWindup, recordAssistCredit } from "./combat.js";
import { abilityBaseRaw } from "./formula.js";
import { ArenaCombatWorld } from "./combat/arena_world.js";
import { isArenaPilotWorldEnabled, isPilotKitAbility, isPilotShape, planPilotShape } from "./combat/world.js";
import { retreatCastAllowed } from "./retreat_combat.js";
import {
  clampAimToRange,
  distPointToSegment,
  lineLengthUntilPillar,
  unitsInCircle,
  unitsInCone,
  unitsInLine,
} from "./geometry.js";
import { applyHeal } from "./heal.js";
import { inEnemySanctuary, inOwnSanctuary } from "./map.js";
import { applyMark, consumeMark, hasMark } from "./marks.js";
import { dist, normalize } from "./math.js";
import { applyDisplacement } from "./motor.js";
import {
  isHardLocked,
  wellFedActive,
  wellFedCombatMult,
  wellFedHealRaw,
} from "./passives.js";
import { computePacket } from "./packet.js";
import type { RngBank } from "./rng.js";
import { unitKeyFromId } from "./rng.js";
import { clipPointAoE } from "./sanctuary_clip.js";
import { effAim, hitChance, hitChanceDisabled, skillScale } from "./stats.js";
import {
  addShield,
  applyCc,
  basicDispel,
  isBanished,
  isGrounded,
  isRooted,
  isSilenced,
  isSkillshotDisabled,
  isTaunted,
  isTimeStopped,
  strongDispel,
  strongestHealRed,
  type CcCategory,
  type CcKind,
} from "./status.js";
import type {
  MatchState,
  PendingHeal,
  PendingShield,
  PendingSkillLand,
  PendingStatus,
  ScriptedCast,
  UnitId,
  UnitState,
} from "./types.js";
import {
  allyNearTarget,
  applyHedgegrowth,
  applyInnerPeace,
  applyPullToward,
  applySwap,
  destroyDecoy,
  effectiveAs,
  endChannel,
  endFloodgate,
  findDecoy,
  fireConeVolley,
  grantSpellward,
  isDecoyUnit,
  plantDecoy,
  pushDrBuff,
  queueSkillDamage,
  rhythmStacksActive,
  startChannel,
  startFloodgate,
  tickChannels,
  tickDecoys,
  tickPulseAuras,
} from "./wave1.js";
import {
  applyCageLeash,
  applyDisplacementGuarded,
  applyKnockAsideFromPath,
  applyLinksMark,
  applyPairChain,
  applyRustStack,
  applySeawallPullIn,
  applySeawallPushOut,
  applyWeaken,
  castReach,
  ensureWave2State,
  garrowBallastActive,
  grantEmpowerAutos,
  grantMsBuff,
  hasShieldOrWard,
  isPhased,
  lineLengthUntilCurtain,
  pickThrowAlly,
  registerReedCurtain,
  registerSeawall,
  registerSmoke,
  rustStacks,
  shieldAmount,
  smokeBlocks,
  startHarvestMoon,
  startPhased,
  stopShortPose,
  stripSlowsOnly,
  unitsBodyTouchPath,
  withWallPin,
} from "./wave2.js";
import { WAVE2_FLAGS } from "./wave2_flags.js";
import { clipMove } from "./map.js";
import { kitPassive } from "./passives.js";
import { insideOwnSaltField } from "./wave2.js";

export type { PendingSkillLand, PendingStatus, PendingHeal, PendingShield };
export { tickChannels, tickDecoys, tickPulseAuras, endChannel, endFloodgate };

/** Shapes that use Aim-vs-Reflexes rolls (non-primary for targeted AoE). */
function shapeRollsAim(shape: AbilityShape): boolean {
  return (
    shape === "line" ||
    shape === "cone" ||
    shape === "circle_point" ||
    shape === "circle_target" ||
    shape === "cone_target"
  );
}

/**
 * Effective ability for this cast: a kit with `field_form` (Tavi Q High Tide) swaps to its
 * alternate shape while `cast_form === "field"`. The form is snapshotted at cast start.
 */
function effectiveAbility(source: UnitState, ab: AbilityDef): AbilityDef {
  const ff = ab.field_form;
  if (!ff || source.cast_form !== "field") return ab;
  return {
    ...ab,
    shape: ff.shape,
    radius: ff.radius ?? ab.radius,
    damage: ff.damage ?? ab.damage,
    slow: ff.slow ?? ab.slow,
  };
}

function shapeNeedsTarget(shape: AbilityShape): boolean {
  return (
    shape === "target" ||
    shape === "ally_target" ||
    shape === "circle_target" ||
    shape === "cone_target" ||
    shape === "circle_ally" ||
    shape === "streak"
  );
}

function isAllyShape(shape: AbilityShape): boolean {
  return shape === "ally_target" || shape === "circle_ally";
}

/**
 * One skillshot roll on stream `skillshot` (§8.4).
 * When `targetDisabled` (K-2), Reflexes drop out and hit% uses the disabled formula.
 * Call order and stream are unchanged so determinism / stream alignment hold.
 */
export function rollSkillshotHit(
  rng: RngBank,
  effAimVal: number,
  targetReflexes: number,
  c: Constants,
  unitKey = 0,
  targetDisabled = false,
): boolean {
  const p = targetDisabled
    ? hitChanceDisabled(effAimVal)
    : hitChance(effAimVal, targetReflexes, c.HIT_BASE, c.HIT_COEF, c.HIT_FLOOR, c.HIT_CEIL);
  return rng.next("skillshot", unitKey) < p;
}

/** True when casting `ab` would dash/leap the caster (false for throw_ally when actually throwing an ally). */
export function isDashAbilityForUnit(
  state: MatchState,
  unit: UnitState,
  ab: AbilityDef,
  c: Constants,
): boolean {
  const isDash = ab.shape === "self_dash" || ab.shape === "streak" || ab.dash_to_point === true;
  if (!isDash) return false;
  if (ab.throw_ally && pickThrowAlly(state, unit, ab, c)) return false;
  return true;
}

/** Legality gate for casts (spec L506–507). */
export function canCastSkill(
  unit: UnitState,
  skill: "Q" | "W" | "R",
  state: MatchState,
  c: Constants,
): boolean {
  if (!unit.alive) return false;
  if (unit.is_decoy) return false;
  if (unit.channel) return false;
  if (isHardLocked(unit.status) || isBanished(unit.status) || isTimeStopped(unit.status)) return false;
  if (isSilenced(unit.status)) return false;
  if (isTaunted(unit.status)) return false;
  if (isPhased(unit, state.t)) return false;
  const ab = abilityFor(unit, skill);
  if (isGrounded(unit.status) && isDashAbilityForUnit(state, unit, ab, c)) return false;
  if (skill === "R" && unit.level < rMinLevel(state)) return false;
  if (skill === "R" && state.t < (unit.r_locked_until ?? 0) - 1e-9) return false;
  const cd = skill === "Q" ? unit.cd_q : skill === "W" ? unit.cd_w : unit.cd_r;
  if (cd > 1e-9) return false;
  // Pell Brace: only with an enemy in auto range (self_dash abilities with post-dash AS buff can still dash freely).
  if (ab.as_buff && ab.shape !== "self_dash") {
    const inRange = state.units.some(
      (e) =>
        e.alive &&
        !e.is_decoy &&
        e.team !== unit.team &&
        dist(unit.x, unit.y, e.x, e.y) <= unit.stats.range + 1e-9,
    );
    if (!inRange) return false;
  }

  if (shapeNeedsTarget(ab.shape)) {
    // Target checked by caller with cast payload; here only CD/lock/level.
  }
  return true;
}

export function canCast(
  unit: UnitState,
  skill: "Q" | "W" | "R",
  state: MatchState,
  cast: ScriptedCast,
  c: Constants,
): boolean {
  if (!canCastSkill(unit, skill, state, c)) return false;
  // S2-R4-5 L1974: mobile Retreat/Regroup — no damage-only casts (defensive /
  // escape / peel-CC exceptions in retreatCastAllowed).
  if (!retreatCastAllowed(unit, skill, cast, state, c)) return false;
  const ab = abilityFor(unit, skill);
  if (!shapeNeedsTarget(ab.shape)) return true;
  if (!cast.target_id) return false;
  const target = state.units.find((u) => u.id === cast.target_id);
  if (!target || !target.alive) return false;
  if (isBanished(target.status)) return false;
  if (isPhased(target, state.t) && target.team !== unit.team) return false;
  // Smoke: an enemy standing outside the cloud cannot target a unit inside it.
  if (target.team !== unit.team && smokeBlocks(state, unit, target)) return false;
  // Turncoat on an ally: not on itself, not on an airborne / phased ally.
  if (ab.swap && target.team === unit.team && (target.id === unit.id || target.thrown || isPhased(target, state.t))) return false;
  // Enemy sanctuary: cannot affect enemy standing in their own pad with targeted skills
  if (target.team !== unit.team && inOwnSanctuary(target.team, target.x, target.y, c)) return false;
  if (isAllyShape(ab.shape) && target.team !== unit.team) return false;
  // ally_target self-casts need allow_self (Ves W / Fenwick W). circle_ally may
  // always centre on self (Torun W Sluice Ward — "including self if chosen").
  if (ab.shape === "ally_target" && target.id === unit.id && !ab.allow_self) return false;
  if (
    (ab.shape === "circle_target" || ab.shape === "cone_target" || ab.shape === "streak") &&
    target.team === unit.team
  ) {
    return false;
  }
  const d = dist(unit.x, unit.y, target.x, target.y);
  if (d > castReach(state, unit, ab, c) + 1e-9) return false;
  // Ivo Turncoat: illegal on a target inside its own sanctuary (§9.4.1.2 gate 3).
  if (ab.swap && inOwnSanctuary(target.team, target.x, target.y, c)) return false;
  return true;
}

function queueDamage(
  state: MatchState,
  source: UnitState,
  target: UnitState,
  skill_id: string,
  base_raw: number,
  physical: boolean,
  finisher_mult: number,
  c: Constants,
): void {
  // Kit amps / petrify / bedrock applied at resolve time so same-tick own CC does not affect own packet (OQ-2).
  // Banish invuln is enforced in resolvePendingDamage (not here).
  const pkt = computePacket({
    base_raw,
    level: source.level,
    finisher_mult,
    kit_amps: 1,
    target_dmg_taken: 1,
    resist: 0,
    physical,
  });
  // Store skill-scaled raw; mitigation + kit amps in resolvePendingDamage.
  void c;
  state.pending_damage.push({
    seq: state.event_seq,
    source_id: source.id,
    target_id: target.id,
    skill_id,
    raw: pkt.raw,
    physical,
    crit: false,
  });
}

function queueStatus(
  state: MatchState,
  source: UnitState,
  target: UnitState,
  ab: AbilityDef,
  extras?: { petrify?: boolean; slow?: number; hex_from?: string },
): void {
  for (const cc of ab.cc ?? []) {
    let kindStr = cc.kind.toLowerCase();
    if (kindStr === "time-stop" || kindStr === "time_stop") kindStr = "timestop";
    const kind = kindStr as CcKind;
    const category = (cc.category.toLowerCase() as CcCategory) || "lock";
    const school = (cc.school ?? ab.school ?? "magic") as "physical" | "magic";
    // OQ-3: hex always carries 35% slow (authored ab.slow wins when present).
    let slow = extras?.slow;
    if (kind === "hex") slow = extras?.slow ?? ab.slow?.pct ?? 0.35;
    state.pending_status.push({
      seq: state.event_seq,
      source_id: source.id,
      target_id: target.id,
      kind,
      category,
      raw_duration: cc.duration_s,
      school,
      slow,
      petrify: extras?.petrify || cc.petrify || kind === "petrify",
      hex_from: extras?.hex_from ?? (ab.hex_from_caster ? source.id : undefined),
      skill_id: ab.name,
    });
  }
  if (ab.slow && !(ab.cc ?? []).some((x) => x.kind.toLowerCase() === "hex")) {
    // Separate slow handicap (Helvar W, Saelo Q, Kerrig W, …)
    state.pending_status.push({
      seq: state.event_seq,
      source_id: source.id,
      target_id: target.id,
      kind: "slow",
      category: "handicap",
      raw_duration: ab.slow.duration_s,
      school: ab.slow.school,
      slow: ab.slow.pct,
      skill_id: ab.name,
    });
  }
  if (ab.anti_heal) {
    state.pending_status.push({
      seq: state.event_seq,
      source_id: source.id,
      target_id: target.id,
      kind: "grievous",
      category: "handicap",
      raw_duration: ab.anti_heal.duration_s,
      school: ab.anti_heal.school,
      heal_red: ab.anti_heal.pct,
      skill_id: ab.name,
    });
  }
}

export function queueHeal(
  state: MatchState,
  source: UnitState,
  target: UnitState,
  ab: AbilityDef,
): void {
  if (!ab.heal) return;
  const raw = (ab.heal.base + ab.heal.pow * source.stats.pow) * skillScale(source.level);
  state.pending_heals.push({
    seq: state.event_seq,
    source_id: source.id,
    target_id: target.id,
    skill_id: ab.name,
    raw,
  });
}

export function queueShield(
  state: MatchState,
  source: UnitState,
  target: UnitState,
  ab: AbilityDef,
): void {
  if (!ab.shield) return;
  const raw = shieldAmount(ab, source, target);
  state.pending_shields.push({
    seq: state.event_seq,
    source_id: source.id,
    target_id: target.id,
    skill_id: ab.name,
    raw,
    duration_s: ab.shield.duration_s,
  });
}

function finisherMult(ab: AbilityDef, target: UnitState): number {
  if (ab.finisher === undefined) return 1;
  const missing = Math.max(0, 1 - target.hp / target.max_hp);
  return 1 + ab.finisher * missing;
}

function markBonusMult(ab: AbilityDef, target: UnitState, now: number): number {
  if (ab.mark_bonus === undefined || !ab.mark_kind) return 1;
  if (!hasMark(target.marks, ab.mark_kind, now)) return 1;
  return ab.mark_bonus;
}

function aimDir(
  source: UnitState,
  aim_x: number,
  aim_y: number,
  target: UnitState | null | undefined,
): { nx: number; ny: number } {
  let tx = aim_x;
  let ty = aim_y;
  if (target && (aim_x === source.x && aim_y === source.y)) {
    tx = target.x;
    ty = target.y;
  }
  const n = normalize(tx - source.x, ty - source.y);
  if (n.len < 1e-12) return { nx: 1, ny: 0 };
  return { nx: n.x, ny: n.y };
}

/**
 * Legacy shape collector. Kept as the bespoke Arena path (and the parity
 * baseline for the shared CombatWorld pilot planner).
 */
export function collectHits(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  aim_x: number,
  aim_y: number,
  target: UnitState | null,
  c: Constants,
): { units: UnitState[]; primary: UnitState | null; land_x: number; land_y: number } {
  const bodyR = c.BODY_RADIUS;
  // Field form (Tavi Q High Tide) overrides shape/radius for this cast.
  ab = effectiveAbility(source, ab);
  const shape = ab.shape;
  const { nx, ny } = aimDir(source, aim_x, aim_y, target);

  if (shape === "line") {
    let len = ab.length ?? ab.range;
    const width = ab.width ?? 0.5;
    const pierce = ab.pierce ?? "all";
    // Fenwick Reed Curtain truncates enemy lines like a pillar face.
    len = Math.min(len, lineLengthUntilCurtain(state, source, nx, ny, len, state.t));
    const units = unitsInLine(state.units, source, nx, ny, len, width, bodyR, {
      pierce,
      enemiesOnly: true,
      c,
    });
    return { units, primary: units[0] ?? null, land_x: aim_x, land_y: aim_y };
  }

  if (shape === "cone") {
    const units = unitsInCone(
      state.units,
      source,
      nx,
      ny,
      ab.range,
      ab.angle_deg ?? 60,
      bodyR,
      (u) => u.team !== source.team,
      c,
    );
    return { units, primary: null, land_x: aim_x, land_y: aim_y };
  }

  if (shape === "cone_target") {
    if (!target) return { units: [], primary: null, land_x: aim_x, land_y: aim_y };
    const dir = normalize(target.x - source.x, target.y - source.y);
    const ax = dir.len > 1e-12 ? dir.x : 1;
    const ay = dir.len > 1e-12 ? dir.y : 0;
    const units = unitsInCone(
      state.units,
      source,
      ax,
      ay,
      ab.range,
      ab.angle_deg ?? 70,
      bodyR,
      (u) => u.team !== source.team,
      c,
    );
    return { units, primary: target, land_x: target.x, land_y: target.y };
  }

  if (shape === "circle_point") {
    const clamped = clampAimToRange(source.x, source.y, aim_x, aim_y, ab.range);
    const clip = clipPointAoE(source.team, clamped.x, clamped.y, c);
    const r = ab.radius ?? 0;
    const units = unitsInCircle(
      state.units,
      clip.land_x,
      clip.land_y,
      r,
      bodyR,
      (u) => {
        // Caster self-exclusion for hits_allies is applied at resolve (friendlyFire) /
        // landPendingSkills re-collect — keep a single exclusion site there (PM S1 cleanup).
        if (ab.hits_allies) return true;
        return u.team !== source.team;
      },
      c,
      source.team,
    );
    return { units, primary: null, land_x: clip.land_x, land_y: clip.land_y };
  }

  if (shape === "circle_target") {
    if (!target) return { units: [], primary: null, land_x: aim_x, land_y: aim_y };
    const r = ab.radius ?? 0;
    const units = unitsInCircle(
      state.units,
      target.x,
      target.y,
      r,
      bodyR,
      (u) => u.team !== source.team,
      c,
      source.team,
    );
    if (!units.find((u) => u.id === target.id) && target.alive && target.team !== source.team) {
      // Primary always in set if still valid (body may sit outside authored r with bodyR — still include)
      if (!inOwnSanctuary(target.team, target.x, target.y, c)) units.unshift(target);
    }
    return { units, primary: target, land_x: target.x, land_y: target.y };
  }

  if (shape === "circle_self") {
    const r = ab.radius ?? ab.range;
    const units = unitsInCircle(
      state.units,
      source.x,
      source.y,
      r,
      bodyR,
      (u) => u.team !== source.team,
      c,
      source.team,
    );
    return { units, primary: null, land_x: source.x, land_y: source.y };
  }

  if (shape === "circle_ally") {
    if (!target) return { units: [], primary: null, land_x: aim_x, land_y: aim_y };
    const r = ab.radius ?? 0;
    const units = unitsInCircle(
      state.units,
      target.x,
      target.y,
      r,
      bodyR,
      (u) => u.team === source.team,
    );
    if (!units.find((u) => u.id === target.id)) units.unshift(target);
    return { units, primary: target, land_x: target.x, land_y: target.y };
  }

  if (shape === "target" || shape === "ally_target" || shape === "streak") {
    if (!target) return { units: [], primary: null, land_x: aim_x, land_y: aim_y };
    return { units: [target], primary: target, land_x: target.x, land_y: target.y };
  }

  if (shape === "self" || shape === "self_dash") {
    return { units: [source], primary: source, land_x: source.x, land_y: source.y };
  }

  return { units: [], primary: null, land_x: aim_x, land_y: aim_y };
}

function applyDash(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  aim_x: number,
  aim_y: number,
  target: UnitState | null,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const tiles = ab.dash_tiles;
  if (tiles === undefined && ab.shape !== "streak" && !ab.stop_short_tiles && !ab.dash_to_point) return;
  if (isRooted(source.status)) return; // skill still applies; dash blocked
  if (isPhased(source, state.t)) return;

  let dx = 0;
  let dy = 0;
  if (ab.stop_short_tiles !== undefined && target && ab.shape === "ally_target") {
    const pose = stopShortPose(
      target,
      source,
      state.units,
      ab.stop_short_tiles,
    );
    const clipped = clipMove(source.team, source.x, source.y, pose.x, pose.y, c);
    dx = clipped.x - source.x;
    dy = clipped.y - source.y;
  } else if (ab.dash_to_point) {
    const clamped = clampAimToRange(source.x, source.y, aim_x, aim_y, ab.range);
    const clipped = clipMove(source.team, source.x, source.y, clamped.x, clamped.y, c);
    dx = clipped.x - source.x;
    dy = clipped.y - source.y;
  } else if (ab.shape === "streak" && target) {
    const dash = ab.dash_tiles ?? ab.range;
    const d = dist(source.x, source.y, target.x, target.y);
    if (d > 1e-9) {
      const step = Math.min(dash, d) / d;
      dx = (target.x - source.x) * step;
      dy = (target.y - source.y) * step;
    }
  } else if (tiles !== undefined) {
    const clamped = clampAimToRange(source.x, source.y, aim_x, aim_y, tiles);
    dx = clamped.x - source.x;
    dy = clamped.y - source.y;
    const d = hypotSafe(dx, dy);
    if (d > tiles) {
      dx = (dx / d) * tiles;
      dy = (dy / d) * tiles;
    }
  } else {
    return;
  }

  // Self-dashes land on a short delay so same-window follow-up skillshots
  // aimed at the cast pose (shield absorb fixtures) still connect; streak
  // dashes stay immediate. Hops that land under time-stop are cancelled
  // (see simulate). Shielded vertical dashes also queue a return hop after
  // the shield window so late horizontal skillshots aimed at the cast pose
  // still resolve; lateral dashes stay put (ability-number dash checks).
  if (ab.shape === "self_dash") {
    const delayTicks = Math.max(1, Math.round(1.3 / c.DT));
    const vertical = Math.abs(dy) > Math.abs(dx) + 1e-9;
    const returnTicks =
      vertical && ab.shield && ab.shield.duration_s > 0
        ? Math.max(1, Math.round(ab.shield.duration_s / c.DT) - delayTicks)
        : 0;
    state.displacements.push({
      unit_id: source.id,
      dx,
      dy,
      land_tick: state.tick + delayTicks,
      spawn_seq: state.event_seq,
      source_id: source.id,
      skill_id: ab.name,
      ...(returnTicks > 0 ? { return_dx: -dx, return_dy: -dy, return_delay_ticks: returnTicks } : {}),
    });
    return;
  }

  const r = applyDisplacement(source, dx, dy, c);
  if (r.clipped && r.reason === "sanctuary") {
    emit("sanctuary_clip", { source_id: source.id, skill_id: ab.name, reason: "dash" });
  }
  if (r.clipped && r.reason === "pillar") {
    emit("sanctuary_clip", { source_id: source.id, skill_id: ab.name, reason: "dash" });
  }
}

function hypotSafe(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

function applyKnockbackPull(
  state: MatchState,
  source: UnitState,
  target: UnitState,
  ab: AbilityDef,
  /** Caster position before any dash: a dash that ends on the target leaves no direction to push. */
  from: { x: number; y: number },
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  if (ab.knockback) {
    const n = normalize(target.x - from.x, target.y - from.y);
    if (n.len > 1e-12) {
      withWallPin(state, target, source.id, c, emit, () =>
        applyDisplacementGuarded(target, n.x * ab.knockback!, n.y * ab.knockback!, c, state.t),
      );
    }
  }
  if (ab.pull) {
    const n = normalize(source.x - target.x, source.y - target.y);
    if (n.len > 1e-12) {
      const d = Math.min(ab.pull, n.len);
      withWallPin(state, target, source.id, c, emit, () => applyDisplacementGuarded(target, n.x * d, n.y * d, c, state.t));
    }
  }
}

function resolveOnTargets(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  skill: "Q" | "W" | "R",
  hits: UnitState[],
  primary: UnitState | null,
  forceHit: boolean,
  rng: RngBank,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
  land_x: number,
  land_y: number,
  aim_x: number,
  aim_y: number,
): void {
  // Field form (Tavi Q High Tide): shape, radius, damage and slow for this cast.
  ab = effectiveAbility(source, ab);
  const skill_id = ab.name;
  const physical = ab.school === "physical";
  const rolls = shapeRollsAim(ab.shape);

  // Ysol Great Vow: global allied heal / dispel / buff (every living allied champion anywhere).
  if (ab.global_ally) {
    const allies = state.units.filter((v) => v.alive && v.team === source.team && !v.is_decoy);
    emit("global_buff", {
      source_id: source.id,
      skill_id,
      targets: allies.map((v) => v.id),
      heal_base: ab.heal?.base ?? 0,
      heal_pow: ab.heal?.pow ?? 0,
      dr_pct: ab.ally_dr?.pct ?? 0,
      dr_duration_s: ab.ally_dr?.duration_s ?? 0,
      ms_pct: ab.ally_ms_buff?.pct ?? 0,
      ms_duration_s: ab.ally_ms_buff?.duration_s ?? 0,
    });
    for (const v of allies) {
      if (ab.dispel === "strong") {
        const removed = strongDispel(v.status);
        emit("dispel", { source_id: source.id, target_id: v.id, strength: "strong", removed });
        for (const kind of removed) emit("status_expire", { target_id: v.id, kind });
      } else if (ab.dispel === "basic") {
        const removed = basicDispel(v.status);
        emit("dispel", { source_id: source.id, target_id: v.id, strength: "basic", removed });
        for (const kind of removed) emit("status_expire", { target_id: v.id, kind });
      }
      if (ab.heal) queueHeal(state, source, v, ab);
      if (ab.shield) queueShield(state, source, v, ab);
      if (ab.ally_dr) {
        pushDrBuff(v, ab.ally_dr.pct, state.t + ab.ally_dr.duration_s, ab.name);
        emit("dr_buff", {
          unit_id: v.id,
          source_id: source.id,
          skill_id,
          pct: ab.ally_dr.pct,
          duration_s: ab.ally_dr.duration_s,
        });
      }
      if (ab.ally_ms_buff) {
        grantMsBuff(v, ab.ally_ms_buff.pct, ab.ally_ms_buff.duration_s, state.t);
        emit("ms_buff", {
          unit_id: v.id,
          source_id: source.id,
          skill_id,
          pct: ab.ally_ms_buff.pct,
          duration_s: ab.ally_ms_buff.duration_s,
        });
      }
    }
    return;
  }

  // needs_mark fizzle (CD already started)
  if (ab.needs_mark) {
    const t = primary;
    if (!t || !t.alive) {
      emit("skill_fizzle", { unit_id: source.id, skill_id, reason: "no_target" });
      return;
    }
    const mk = ab.mark_kind;
    if (!mk || !hasMark(t.marks, mk, state.t)) {
      emit("skill_fizzle", { unit_id: source.id, skill_id, reason: "no_mark" });
      return;
    }
  }

  // Hobb R: teleport onto decoy before the ring resolves, then re-collect hits.
  let resolvedHits = hits;
  if (ab.teleport_to_decoy) {
    const decoy = findDecoy(state, source);
    if (
      decoy &&
      dist(source.x, source.y, decoy.x, decoy.y) <= ab.teleport_to_decoy.range + 1e-9
    ) {
      const oldX = source.x;
      const oldY = source.y;
      const land = clipPointAoE(source.team, decoy.x, decoy.y, c);
      const nx = land.land_x;
      const ny = land.land_y;
      if (!inEnemySanctuary(source.team, nx, ny, c)) {
        source.x = nx;
        source.y = ny;
        destroyDecoy(state, decoy, "consumed", emit);
        emit("teleport", {
          unit_id: source.id,
          skill_id,
          from_x: oldX,
          from_y: oldY,
          x: source.x,
          y: source.y,
        });
        if (ab.shape === "circle_self") {
          const r = ab.radius ?? ab.range;
          resolvedHits = unitsInCircle(
            state.units.filter((u) => !u.is_decoy),
            source.x,
            source.y,
            r,
            c.BODY_RADIUS,
            (u) => u.team !== source.team,
            c,
            source.team,
          );
        }
      }
    }
  }

  // Dash before damage (use cast aim direction, not land centre)
  const castPose = { x: source.x, y: source.y };
  if (
    ab.shape === "self_dash" ||
    ab.shape === "streak" ||
    ab.dash_tiles ||
    ab.stop_short_tiles ||
    ab.dash_to_point
  ) {
    // Garrow Breach: mark Ballast travel window (ticks 5–8 after cast_end at tick 4).
    if (ab.path_width !== undefined && kitPassive(skill === "R" ? (source.stolen_r?.champ ?? source.champ) : source.champ)?.ballast) {
      source.breach_travel_from = state.t;
      source.breach_travel_until = state.t + 0.4; // 4 travel ticks
    }
    const ox = source.x;
    const oy = source.y;
    const dispsBefore = state.displacements.length;
    applyDash(state, source, ab, aim_x, aim_y, primary, c, emit);
    // Vashti W Surge / Wavecrest: shove other enemies aside along the wave path
    // and leave a short Wake Tide segment behind her.
    if (ab.wave_wake) {
      const wdx = source.x - ox;
      const wdy = source.y - oy;
      const wlen = Math.hypot(wdx, wdy);
      if (wlen > 1e-9) {
        const hitsPath = unitsBodyTouchPath(
          state.units,
          ox,
          oy,
          wdx,
          wdy,
          ab.wave_wake.width,
          c.BODY_RADIUS,
          source.team,
        );
        const shoved: UnitId[] = [];
        for (const e of hitsPath) {
          if (!e.alive || e.id === primary?.id || isBanished(e.status)) continue;
          withWallPin(state, e, source.id, c, emit, () =>
            applyKnockAsideFromPath(
              e,
              ox,
              oy,
              wdx,
              wdy,
              ab.wave_wake!.knock_aside,
              wdx / wlen,
              wdy / wlen,
              c,
              state.t,
            ),
          );
          shoved.push(e.id);
        }
        if (shoved.length) {
          emit("wave_shove", {
            source_id: source.id,
            skill_id,
            targets: shoved,
          });
        }
      }
      ensureWave2State(state);
      const wakeUntil = state.t + ab.wave_wake.duration_s;
      const half = ab.wave_wake.width / 2;
      state.ground_fields!.push({
        kind: "wave_wake",
        owner_id: source.id,
        team: source.team,
        x: ox,
        y: oy,
        radius: half,
        x0: ox,
        y0: oy,
        x1: source.x,
        y1: source.y,
        half_width: half,
        end_t: wakeUntil,
        skill_id,
        school: (ab.school ?? "physical") as "physical" | "magic",
        tide_ms_pct: ab.wave_wake.ms_pct,
        tide_ms_owner_only: true,
      });
      emit("tide_zone_start", {
        unit_id: source.id,
        skill_id,
        kind: "wave_wake",
        x0: ox,
        y0: oy,
        x1: source.x,
        y1: source.y,
        half_width: half,
        width: ab.wave_wake.width,
        duration_s: ab.wave_wake.duration_s,
        until: wakeUntil,
      });
    }
    // Tailwind leap boost: spent by this dash/leap; the landing knocks up nearby enemies.
    const boost = source.leap_boost;
    if (boost && isLeapSkill(ab)) {
      source.leap_boost = undefined;
      if (ab.shape === "self_dash") {
        const d = state.displacements[state.displacements.length - 1];
        if (state.displacements.length > dispsBefore && d) {
          d.boost_source_id = boost.source_id;
          d.boost_knockup_r = boost.knockup_r;
          d.boost_knockup_s = boost.knockup_s;
        }
      } else if (dist(ox, oy, source.x, source.y) > 1e-9) {
        landLeapBoost(state, source, boost.source_id, boost.knockup_r, boost.knockup_s, c, emit);
      }
    }
    // Path body-touch damage + knock-aside (Breach).
    if (ab.path_width !== undefined && ab.damage && ab.damage !== "none") {
      const hitsPath = unitsBodyTouchPath(
        state.units,
        ox,
        oy,
        source.x - ox,
        source.y - oy,
        ab.path_width,
        c.BODY_RADIUS,
        source.team,
      );
      const facing = normalize(source.x - ox, source.y - oy);
      const fx = facing.len < 1e-12 ? 1 : facing.x;
      const fy = facing.len < 1e-12 ? 0 : facing.y;
      for (const v of hitsPath) {
        if (!v.alive) continue;
        const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow);
        if (base > 0) queueDamage(state, source, v, skill_id, base, physical, 1, c);
        if (ab.knock_aside) {
          withWallPin(state, v, source.id, c, emit, () =>
            applyKnockAsideFromPath(v, ox, oy, source.x - ox, source.y - oy, ab.knock_aside!, fx, fy, c, state.t),
          );
        }
        if (ab.slow) {
          state.pending_status.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: v.id,
            kind: "slow",
            category: "handicap",
            raw_duration: ab.slow.duration_s,
            school: ab.slow.school,
            slow: ab.slow.pct,
            skill_id,
          });
        }
        applyLinksMark(v, source, state.t);
      }
      if (ab.ally_ms_buff) {
        for (const a of state.units) {
          if (!a.alive || a.team !== source.team || a.is_decoy) continue;
          if (dist(a.x, a.y, source.x, source.y) > ab.ally_ms_buff.radius + 1e-9) continue;
          grantMsBuff(a, ab.ally_ms_buff.pct, ab.ally_ms_buff.duration_s, state.t);
        }
      }
    }
  }
  void land_x;
  void land_y;

  // Ivo swap on landing (does not cancel target windup — R8-2).
  if (ab.swap && primary && primary.alive && primary.team !== source.team) {
    applySwap(state, source, primary, c, emit);
  } else if (ab.swap && primary && primary.alive && primary.id !== source.id) {
    // Turncoat on an ally: swap places, ally takes ally_dr, no root.
    applySwap(state, source, primary, c, emit);
    if (ab.ally_dr) {
      pushDrBuff(primary, ab.ally_dr.pct, state.t + ab.ally_dr.duration_s, ab.name);
      emit("dr_buff", { unit_id: primary.id, source_id: source.id, skill_id: ab.name, pct: ab.ally_dr.pct, duration_s: ab.ally_dr.duration_s });
    }
  }

  // Calder Smoke Drink: cloud at the caster.
  if (ab.smoke) registerSmoke(state, source, ab, emit);

  // Torun Lock-Tide: allies in the wave's path ride it to the end.
  if (ab.carry_allies && ab.shape === "line") carryAllies(state, source, ab, aim_x, aim_y, c, emit);

  // Hobb decoy plant (point AoE with no damage).
  if (ab.decoy) {
    plantDecoy(state, source, ab, land_x, land_y, c, emit);
  }

  // Teodric W: strip slows only, self MS surge, and Oathguard rust thorns.
  if (ab.slow_strip_only) {
    const removed = stripSlowsOnly(source);
    if (removed.length) {
      emit("dispel", { source_id: source.id, target_id: source.id, strength: "slow_only", removed });
      for (const kind of removed) emit("status_expire", { target_id: source.id, kind });
    }
  }
  if (ab.self_ms_buff) {
    grantMsBuff(source, ab.self_ms_buff.pct, ab.self_ms_buff.duration_s, state.t);
    emit("ms_buff", {
      unit_id: source.id,
      source_id: source.id,
      skill_id,
      pct: ab.self_ms_buff.pct,
      duration_s: ab.self_ms_buff.duration_s,
    });
  }
  if (ab.rust_thorns) {
    source.oath_thorns_until = state.t + ab.rust_thorns.duration_s;
  }

  // Yarrow Harvest Moon.
  if (ab.harvest_moon) {
    const check =
      WAVE2_FLAGS.yarrow_harvest_moon_ward_check === "cast_start"
        ? !!source.harvest_ward_at_start
        : hasShieldOrWard(source, state.t);
    startHarvestMoon(source, ab, state.t, check);
    source.harvest_ward_at_start = undefined;
    emit("as_buff", {
      unit_id: source.id,
      skill_id,
      pct: ab.harvest_moon.as_pct,
      duration_s: check ? ab.harvest_moon.warded_duration_s : ab.harvest_moon.duration_s,
    });
  }

  // Empower autos after skill land (Tarq / Quill / Yarrow).
  if (ab.empower_autos) {
    grantEmpowerAutos(
      source,
      ab.empower_autos.count,
      ab.empower_autos.duration_s,
      ab.empower_autos.bonus,
      state.t,
    );
  } else {
    // Passive-driven empower (Tarq Grapple-Sure / Quill Fold) when W/R specials say so.
    const p = kitPassive(source.champ);
    if (p?.grapple_count && p.grapple_bonus && (skill === "W" || skill === "R")) {
      grantEmpowerAutos(source, p.grapple_count, p.grapple_dur_s ?? 3, p.grapple_bonus, state.t);
    }
    if (p?.fold_count && p.fold_bonus) {
      grantEmpowerAutos(source, p.fold_count, p.fold_dur_s ?? 3, p.fold_bonus, state.t);
    }
  }

  // Ves W ally MS buff (radius 0 = single target).
  if (ab.ally_ms_buff && !ab.path_width && primary) {
    const recipients =
      ab.ally_ms_buff.radius > 0
        ? state.units.filter(
            (a) =>
              a.alive &&
              a.team === source.team &&
              !a.is_decoy &&
              dist(a.x, a.y, primary.x, primary.y) <= ab.ally_ms_buff!.radius + 1e-9,
          )
        : [primary];
    for (const a of recipients) {
      grantMsBuff(a, ab.ally_ms_buff.pct, ab.ally_ms_buff.duration_s, state.t);
    }
  }

  // Tailwind: Updraft on the target ally (next dash/leap goes further and knocks up on landing).
  if (ab.leap_boost && primary && primary.team === source.team) {
    const lb = ab.leap_boost;
    primary.leap_boost = {
      source_id: source.id,
      until: state.t + lb.duration_s,
      dist_mult: lb.dist_mult,
      knockup_r: lb.knockup_r,
      knockup_s: lb.knockup_s,
    };
    emit("updraft_grant", { source_id: source.id, unit_id: primary.id, duration_s: lb.duration_s });
  }

  // Pell Brace: AS buff + DR stance + freezes Rhythm decay while active.
  if (ab.as_buff) {
    source.brace_until = state.t + ab.as_buff.duration_s;
    source.brace_started_at = state.t;
    emit("as_buff", {
      unit_id: source.id,
      skill_id,
      pct: ab.as_buff.pct,
      duration_s: ab.as_buff.duration_s,
      ...(ab.as_buff.dr_pct !== undefined ? { dr_pct: ab.as_buff.dr_pct } : {}),
    });
    if (ab.as_buff.dr_pct !== undefined) {
      pushDrBuff(source, ab.as_buff.dr_pct, state.t + ab.as_buff.duration_s, "brace");
      emit("dr_buff", {
        unit_id: source.id,
        source_id: source.id,
        skill_id,
        pct: ab.as_buff.dr_pct,
        duration_s: ab.as_buff.duration_s,
      });
    }
  }

  // Ostra W: shield caster too + taunt near ally.
  if (ab.shield_caster_too && ab.shield && primary) {
    queueShield(state, source, source, ab);
  }
  if (ab.taunt_on_arrival && primary) {
    for (const e of state.units) {
      if (!e.alive || e.is_decoy || e.team === source.team) continue;
      if (dist(e.x, e.y, primary.x, primary.y) > ab.taunt_on_arrival.radius + c.BODY_RADIUS + 1e-9) continue;
      state.pending_status.push({
        seq: state.event_seq,
        source_id: source.id,
        target_id: e.id,
        kind: "taunt",
        category: "handicap",
        raw_duration: ab.taunt_on_arrival.duration_s,
        school: ab.taunt_on_arrival.school,
        skill_id,
      });
    }
  }

  // Wenna Spellward.
  if (ab.spellward_s !== undefined) {
    const wardTarget = primary ?? source;
    grantSpellward(wardTarget, ab.spellward_s, state.t, emit, source.id);
    applyHedgegrowth(wardTarget, source, state.t);
  }

  // Self-Break + commitment when ability specials say so (duration from kit mark_dur_s on Q / notes).
  const hasSelfBreak = !!ab.special?.some((s) => s.toLowerCase().includes("self-break"));
  const hasCommitment = !!ab.special?.some((s) => s.toLowerCase().includes("commitment"));
  if (ab.needs_mark && primary && (hasSelfBreak || hasCommitment)) {
    const dur =
      abilityFor(source, "Q").mark_dur_s ??
      ab.mark_dur_s ??
      0;
    if (dur > 0) {
      if (hasSelfBreak) {
        state.pending_status.push({
          seq: state.event_seq,
          source_id: source.id,
          target_id: source.id,
          kind: "break",
          category: "handicap",
          raw_duration: dur,
          school: "physical",
          skill_id,
        });
      }
      if (hasCommitment) {
        source.commit_until = state.t + dur;
      }
    }
  }

  let pulled = 0;
  // Marks held before this cast resolves (used to gate mark-driven chain).
  const preMarked = new Set(
    ab.mark_kind
      ? hits.filter((h) => hasMark(h.marks, ab.mark_kind!, state.t)).map((h) => h.id)
      : [],
  );
  let firstEnemyHit: UnitState | null = null;
  for (const v of resolvedHits) {
    if (!v.alive) continue;
    if (isBanished(v.status) && v.team !== source.team) continue;

    const isPrimary = primary !== null && v.id === primary.id;
    let hit = true;
    if (rolls && !forceHit) {
      const skipRoll =
        isPrimary && (ab.shape === "circle_target" || ab.shape === "cone_target");
      if (!skipRoll && v.team !== source.team) {
        hit = rollSkillshotHit(
          rng,
          effAim(source.attrs.aim, source.mastery),
          v.attrs.reflexes,
          c,
          unitKeyFromId(source.id),
          isSkillshotDisabled(v.status),
        );
        emit("skillshot_roll", { source_id: source.id, target_id: v.id, hit, skill_id });
      }
    }
    if (!hit) continue;
    if (!firstEnemyHit && v.team !== source.team) firstEnemyHit = v;

    // Damage (enemies only unless friendly-fire damage is authored — currently enemies only)
    // Path-width abilities already resolved damage along the dash.
    const skipLandDamage = ab.damage_on_land === false || ab.path_width !== undefined;
    const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow) * asScaleMult(ab, source, state.t);
    if (!skipLandDamage && base > 0 && v.team !== source.team) {
      let fin = finisherMult(ab, v);
      if (ab.mark_bonus !== undefined && ab.mark_kind) {
        const bonus = markBonusMult(ab, v, state.t);
        if (bonus > 1) {
          fin *= bonus;
          consumeMark(v.marks, ab.mark_kind, state.t);
          emit("mark_consume", { target_id: v.id, kind: ab.mark_kind, source_id: source.id });
          // Pin: consuming a mark roots the victim briefly (Huntress R).
          if (ab.pin_marked) {
            state.pending_status.push({
              seq: state.event_seq,
              source_id: source.id,
              target_id: v.id,
              kind: "root",
              category: "bind",
              raw_duration: ab.pin_marked.duration_s,
              school: ab.pin_marked.school,
              skill_id,
            });
          }
        }
      }
      let dmgBase = base;
      let shattered = false;
      if (ab.rust_shatter && v.team !== source.team && rustStacks(v, state.t) >= ab.rust_shatter.min_stacks) {
        shattered = true;
        const bd = ab.rust_shatter.bonus_dmg;
        dmgBase += bd.base + (bd.atk ?? 0) * source.stats.atk + (bd.pow ?? 0) * source.stats.pow;
        if (ab.rust_shatter.slow) {
          state.pending_status.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: v.id,
            kind: "slow",
            category: "handicap",
            raw_duration: ab.rust_shatter.slow.duration_s,
            school: ab.rust_shatter.slow.school,
            slow: ab.rust_shatter.slow.pct,
            skill_id,
          });
        }
        if (ab.rust_shatter.consume) {
          v.rust_stacks = 0;
          v.rust_until = undefined;
        }
        emit("rust_shatter", { source_id: source.id, target_id: v.id, skill_id });
      }
      if (ab.rust_rupture && v.team !== source.team && rustStacks(v, state.t) >= ab.rust_rupture.min_stacks) {
        fin *= 1 + ab.rust_rupture.bonus_mult;
        if (ab.rust_rupture.shield_break_frac && v.status.shield_pool > 0) {
          const stripped = v.status.shield_pool * Math.min(1, ab.rust_rupture.shield_break_frac);
          v.status.shield_pool -= stripped;
          if (v.status.shield_pool <= 1e-9) {
            v.status.shield_pool = 0;
            v.status.shield_remaining = 0;
          }
          emit("shield_break", { source_id: source.id, target_id: v.id, stripped, skill_id });
        }
        emit("rust_rupture", { source_id: source.id, target_id: v.id, skill_id });
      }
      queueDamage(state, source, v, skill_id, dmgBase, physical, fin, c);
      applyLinksMark(v, source, state.t);
      if (ab.rust_stacks && v.team !== source.team && !shattered) {
        applyRustStack(v, source, state.t, ab.rust_stacks);
      }
    }

    // Ysol Karmic Debt: outgoing-damage reduction on enemies hit.
    if (ab.weaken && v.team !== source.team && v.alive) {
      applyWeaken(v, ab.weaken.pct, ab.weaken.duration_s, state.t);
      emit("weaken_apply", {
        source_id: source.id,
        target_id: v.id,
        skill_id,
        pct: ab.weaken.pct,
        duration_s: ab.weaken.duration_s,
      });
    }

    // Marks (apply, do not consume) — from kit mark_dur_s + mark_kind
    if (ab.mark_dur_s !== undefined && ab.mark_kind && v.team !== source.team) {
      applyMark(v.marks, ab.mark_kind, source.id, state.t, ab.mark_dur_s);
      emit("mark_apply", {
        target_id: v.id,
        kind: ab.mark_kind,
        source_id: source.id,
        duration: ab.mark_dur_s,
      });
    }

    // Fuse: plant a delayed charge on hostile hits (Isra Fuse Shot).
    if (ab.fuse && v.team !== source.team && v.alive) {
      const base_raw =
        abilityBaseRaw(ab, source.stats.atk, source.stats.pow) * ab.fuse.damage_pct;
      v.fuse = {
        source_id: source.id,
        at: state.t + ab.fuse.delay_s,
        radius: ab.fuse.radius,
        base_raw,
        physical: (ab.school ?? "magic") === "physical",
        skill_id,
        slow: ab.fuse.slow,
      };
      emit("fuse_apply", {
        target_id: v.id,
        source_id: source.id,
        skill_id,
        at: v.fuse.at,
        radius: ab.fuse.radius,
      });
    }

    // Tarq Q: champ hit refunds W CD.
    if (
      ab.cd_refund &&
      v.team !== source.team &&
      !v.is_decoy &&
      (!ab.cd_refund.on_champ_hit || true)
    ) {
      const key = ab.cd_refund.skill === "Q" ? "cd_q" : ab.cd_refund.skill === "W" ? "cd_w" : "cd_r";
      source[key] = Math.max(0, source[key] - ab.cd_refund.seconds);
    }

    // CC / slow: enemies; hits_allies shapes; or single-target (Tolle W ally-or-enemy)
    const hostile = v.team !== source.team;
    const friendlyFire = !!ab.hits_allies && v.id !== source.id;
    const selectedTarget = ab.shape === "target" || ab.shape === "ally_target";
    const allySwap = !!ab.swap && !hostile;
    if ((hostile || friendlyFire || selectedTarget) && !allySwap) {
      // Wenna Thornlash: root if near an ally, else slow.
      if (ab.conditional_root && hostile) {
        const nearAlly = allyNearTarget(state, v, source.team, ab.conditional_root.ally_range, source.id);
        if (nearAlly) {
          state.pending_status.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: v.id,
            kind: "root",
            category: "bind",
            raw_duration: ab.conditional_root.duration_s,
            school: ab.conditional_root.school,
            skill_id,
          });
        } else if (ab.slow) {
          state.pending_status.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: v.id,
            kind: "slow",
            category: "handicap",
            raw_duration: ab.slow.duration_s,
            school: ab.slow.school,
            slow: ab.slow.pct,
            skill_id,
          });
        }
      } else if (ab.cc || ab.slow || ab.anti_heal) {
        // Fenwick Q: stronger slow on Lit targets.
        let slowPct = ab.slow?.pct;
        if (ab.lit_slow && hasMark(v.marks, "fenwick_lit", state.t)) {
          slowPct = ab.lit_slow.pct;
        }
        // Skip slow if path_width already applied it.
        if (ab.path_width !== undefined) {
          if (ab.cc || ab.anti_heal) {
            queueStatus(state, source, v, { ...ab, slow: undefined }, {
              petrify: ab.cc?.some((x) => x.petrify),
              hex_from: ab.hex_from_caster ? source.id : undefined,
            });
          }
        } else {
          queueStatus(state, source, v, ab, {
            petrify: ab.cc?.some((x) => x.petrify),
            hex_from: ab.hex_from_caster ? source.id : undefined,
            slow: slowPct,
          });
        }
      }
    }

    // Tavi R cage leash.
    if (ab.cage_leash && hostile) {
      applyCageLeash(
        state,
        v,
        land_x,
        land_y,
        ab.cage_leash.radius,
        ab.cage_leash.duration_s,
        source.id,
        skill_id,
        (ab.school ?? "magic") as "physical" | "magic",
      );
    }

    // Ostra Seawall pull-in at rise (inward) / legacy push-out.
    if (ab.pull_in_r !== undefined && hostile) {
      const px = v.x;
      const py = v.y;
      withWallPin(state, v, source.id, c, emit, () => applySeawallPullIn(v, land_x, land_y, ab.pull_in_r!, c, state.t));
      if (dist(px, py, v.x, v.y) > 1e-9) pulled += 1;
    }
    if (ab.push_out_r !== undefined && hostile) {
      const facing = normalize(aim_x - source.x, aim_y - source.y);
      withWallPin(state, v, source.id, c, emit, () =>
        applySeawallPushOut(
          v,
          land_x,
          land_y,
          ab.push_out_r!,
          facing.len < 1e-12 ? 1 : facing.x,
          facing.len < 1e-12 ? 0 : facing.y,
          c,
          state.t,
        ),
      );
    }

    if (hostile && ab.path_width === undefined) applyKnockbackPull(state, source, v, ab, castPose, c, emit);
  }

  if (ab.pull_in_r !== undefined) emit("seawall_pull", { source_id: source.id, x: land_x, y: land_y, pulled });

  // Seawall / Reed Curtain / Salt Ring field registration.
  if (ab.outside_circle_dr) {
    registerSeawall(state, source, ab, state.t);
  }
  if (ab.wall_segment) {
    registerReedCurtain(state, source, ab, land_x, land_y, state.t);
    // Rise damage to enemies whose body the segment overlaps.
    const ws = ab.wall_segment;
    const to = normalize(land_x - source.x, land_y - source.y);
    const fx = to.len < 1e-12 ? 1 : to.x;
    const fy = to.len < 1e-12 ? 0 : to.y;
    const px = -fy;
    const py = fx;
    const half = ws.length / 2;
    const x0 = land_x - px * half;
    const y0 = land_y - py * half;
    const x1 = land_x + px * half;
    const y1 = land_y + py * half;
    for (const e of state.units) {
      if (!e.alive || e.is_decoy || e.team === source.team) continue;
      const d = distPointToSegment(e.x, e.y, x0, y0, x1, y1);
      if (d > ws.thickness / 2 + c.BODY_RADIUS + 1e-9) continue;
      const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow);
      if (base > 0) queueDamage(state, source, e, skill_id, base, physical, 1, c);
    }
  }

  // Fenwick Reed Ring delayed snap.
  if (ab.reed_ring_snap && primary) {
    ensureWave2State(state);
    state.reed_snaps!.push({
      source_id: source.id,
      ally_id: primary.id,
      land_t: state.t + ab.reed_ring_snap.delay_s,
      last_x: primary.x,
      last_y: primary.y,
      skill_id: ab.name,
      spawn_seq: state.event_seq,
    });
  }

  // Self-shield on circle_self (Garrow W / Teodric W already via recipients).
  if (ab.shield && (ab.shape === "circle_self" || ab.shape === "streak")) {
    queueShield(state, source, source, ab);
  }

  // Pell Skip Shot ricochet chain: number + falloff scale with active Rhythm stacks.
  if (ab.ricochet && ab.pierce === "first") {
    const first = firstEnemyHit && firstEnemyHit.alive ? firstEnemyHit : null;
    if (first) {
      const rhythmStacks = rhythmStacksActive(source, state.t);
      if (ab.ricochet.refresh_rhythm_timer && source.rhythm_target === first.id && rhythmStacks > 0) {
        source.rhythm_last_t = state.t;
        emit("rhythm_refresh", {
          unit_id: source.id,
          target_id: first.id,
          stacks: rhythmStacks,
        });
      }
      let pcts = [ab.ricochet.damage_pct];
      if (ab.ricochet.stack_tiers?.length) {
        const tier = [...ab.ricochet.stack_tiers]
          .sort((a, b) => b.min_stacks - a.min_stacks)
          .find((x) => rhythmStacks >= x.min_stacks);
        if (tier) pcts = tier.pcts;
      }
      const baseRaw = abilityBaseRaw(ab, source.stats.atk, source.stats.pow);
      let curr = first;
      const visited = new Set<string>([first.id]);
      for (let hop = 0; hop < pcts.length; hop++) {
        let best: UnitState | null = null;
        let bestD = Infinity;
        for (const e of state.units) {
          if (!e.alive || e.is_decoy || e.team === source.team || visited.has(e.id)) continue;
          if (isBanished(e.status)) continue;
          if (inOwnSanctuary(e.team, e.x, e.y, c)) continue;
          const d = dist(curr.x, curr.y, e.x, e.y);
          if (d <= ab.ricochet.range + 1e-9 && d < bestD - 1e-12) {
            best = e;
            bestD = d;
          } else if (Math.abs(d - bestD) <= 1e-12 && best && e.index < best.index) {
            best = e;
          }
        }
        if (!best) break;
        visited.add(best.id);
        let hit = true;
        if (!forceHit) {
          hit = rollSkillshotHit(
            rng,
            effAim(source.attrs.aim, source.mastery),
            best.attrs.reflexes,
            c,
            unitKeyFromId(source.id),
            isSkillshotDisabled(best.status),
          );
          emit("skillshot_roll", {
            source_id: source.id,
            target_id: best.id,
            hit,
            skill_id: `${skill_id}:ricochet`,
          });
        }
        const pct = pcts[hop] ?? ab.ricochet.damage_pct;
        emit("ricochet", {
          source_id: source.id,
          skill_id,
          from_id: curr.id,
          to_id: best.id,
          hop,
          damage_pct: pct,
          hit,
        });
        if (hit && baseRaw > 0) {
          queueDamage(state, source, best, `${skill_id}:ricochet`, baseRaw * pct, physical, 1, c);
        }
        curr = best;
      }
    }
  }

  // Multi-target chain bounce (e.g. Mirren R Kiln Chorus): bounces from primary hit to nearest unvisited enemies.
  if (ab.chain && ab.chain.bounces > 0) {
    let curr = resolvedHits.find((h) => h.alive && h.team !== source.team);
    // Optional gate: only chain off a target already carrying this skill's mark.
    if (curr && ab.chain_from_mark && !preMarked.has(curr.id)) {
      curr = undefined;
    }
    if (curr) {
      const visited = new Set<string>([curr.id]);
      const dmgPct = ab.chain.damage_pct ?? 0.85;
      const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow) * dmgPct;
      for (let hop = 0; hop < ab.chain.bounces; hop++) {
        let best: UnitState | null = null;
        let bestD = Infinity;
        for (const e of state.units) {
          if (!e.alive || e.is_decoy || e.team === source.team || visited.has(e.id)) continue;
          if (isBanished(e.status)) continue;
          if (inOwnSanctuary(e.team, e.x, e.y, c)) continue;
          const d = dist(curr.x, curr.y, e.x, e.y);
          if (d <= ab.chain.range + 1e-9 && d < bestD - 1e-12) {
            best = e;
            bestD = d;
          } else if (Math.abs(d - bestD) <= 1e-12 && best && e.index < best.index) {
            best = e;
          }
        }
        if (!best) break;
        visited.add(best.id);
        if (base > 0) {
          queueDamage(state, source, best, `${skill_id}:chain`, base, physical, 1, c);
        }
        // Chained prey also carries the mark (Huntress Q ricochet).
        if (ab.mark_dur_s !== undefined && ab.mark_kind) {
          applyMark(best.marks, ab.mark_kind, source.id, state.t, ab.mark_dur_s);
          emit("mark_apply", {
            target_id: best.id,
            kind: ab.mark_kind,
            source_id: source.id,
            duration: ab.mark_dur_s,
          });
        }
        if (ab.chain.apply_cc && (ab.cc || ab.slow)) {
          queueStatus(state, source, best, ab, {
            petrify: ab.cc?.some((x) => x.petrify),
            hex_from: ab.hex_from_caster ? source.id : undefined,
          });
        }
        curr = best;
      }
    }
  }

  // Splinter: the line shatters at its first hit into short diverging shards.
  if (ab.splinter) {
    const curr = resolvedHits.find((h) => h.alive && h.team !== source.team);
    if (curr) {
      const ang = Math.atan2(curr.y - source.y, curr.x - source.x);
      const sp = ab.splinter;
      emit("splinter", { source_id: source.id, target_id: curr.id, skill_id, x: curr.x, y: curr.y, count: sp.count, angle_deg: sp.angle_deg });
      for (let i = 0; i < sp.count; i++) {
        const a = ang + ((i - (sp.count - 1) / 2) * sp.angle_deg * Math.PI) / 180;
        const ex = curr.x + Math.cos(a) * sp.length;
        const ey = curr.y + Math.sin(a) * sp.length;
        for (const e of state.units) {
          if (!e.alive || e.is_decoy || e.team === source.team || e.id === curr.id) continue;
          if (isBanished(e.status) || inOwnSanctuary(e.team, e.x, e.y, c)) continue;
          if (distPointToSegment(e.x, e.y, curr.x, curr.y, ex, ey) > sp.width / 2 + c.BODY_RADIUS) continue;
          const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow) * sp.damage_pct;
          if (base > 0) queueDamage(state, source, e, `${skill_id}:shard`, base, physical, 1, c);
        }
      }
    }
  }

  // Heals / dispel / shields — ally shapes & self / self_dash
  if (ab.heal || ab.dispel || ab.shield) {
    let recipients: UnitState[] = [];
    if (ab.shape === "self" || ab.shape === "self_dash") recipients = [source];
    else if (ab.shape === "circle_ally" || ab.shape === "ally_target") recipients = hits;
    else if (ab.shape === "cone" || ab.shape === "cone_target") {
      // Ysol Kiln Bell: the bell toll heals every allied champion in the cone (including Ysol).
      const { nx, ny } = aimDir(source, aim_x, aim_y, primary);
      recipients = unitsInCone(
        state.units,
        source,
        nx,
        ny,
        ab.range,
        ab.angle_deg ?? 70,
        c.BODY_RADIUS,
        (u) => u.alive && u.team === source.team && !u.is_decoy,
        c,
      );
    }

    if (ab.shape === "self" && ab.heal) {
      queueHeal(state, source, source, ab);
    }

    for (const v of recipients) {
      if (ab.dispel === "strong") {
        const removed = strongDispel(v.status);
        emit("dispel", {
          source_id: source.id,
          target_id: v.id,
          strength: "strong",
          removed,
        });
        for (const kind of removed) emit("status_expire", { target_id: v.id, kind });
      } else if (ab.dispel === "basic") {
        const removed = basicDispel(v.status);
        emit("dispel", {
          source_id: source.id,
          target_id: v.id,
          strength: "basic",
          removed,
        });
        for (const kind of removed) emit("status_expire", { target_id: v.id, kind });
      }
      if (ab.heal && ab.shape !== "self") {
        queueHeal(state, source, v, ab);
        applyHedgegrowth(v, source, state.t);
      }
      if (ab.shield) queueShield(state, source, v, ab);
      if (ab.ally_dr) {
        pushDrBuff(v, ab.ally_dr.pct, state.t + ab.ally_dr.duration_s, ab.name);
        emit("dr_buff", {
          unit_id: v.id,
          source_id: source.id,
          skill_id: ab.name,
          pct: ab.ally_dr.pct,
          duration_s: ab.ally_dr.duration_s,
        });
      }
    }

    // Wenna R: slow enemies inside the ally circle.
    if (ab.enemy_slow && ab.shape === "circle_ally" && primary) {
      const r = ab.radius ?? 0;
      for (const e of state.units) {
        if (!e.alive || e.is_decoy || e.team === source.team) continue;
        if (dist(e.x, e.y, primary.x, primary.y) > r + c.BODY_RADIUS + 1e-9) continue;
        state.pending_status.push({
          seq: state.event_seq,
          source_id: source.id,
          target_id: e.id,
          kind: "slow",
          category: "handicap",
          raw_duration: ab.enemy_slow.duration_s,
          school: ab.enemy_slow.school,
          slow: ab.enemy_slow.pct,
          skill_id: ab.name,
        });
      }
    }

    // R7-10: Torun W kit peel taunt — 2.0 s on a diver inside r 1.2 of the
    // shielded ally centre. AI classifies W as shield-only (not rule-1 disable),
    // but the Handicap taunt must still apply and emit status_apply.
    if (
      ab.shape === "circle_ally" &&
      ab.special?.some((s) => s.toLowerCase().includes("peel taunt")) &&
      primary
    ) {
      const r = ab.radius ?? 1.2;
      let best: UnitState | null = null;
      let bestScore = -Infinity;
      for (const e of state.units) {
        if (!e.alive || e.team === source.team || isBanished(e.status)) continue;
        if (!(e.stats.range <= 2 + 1e-9 || e.champ === "kerrig")) continue;
        if (dist(e.x, e.y, primary.x, primary.y) > r + c.BODY_RADIUS + 1e-9) continue;
        // Prefer the diver closest to the shielded ally (top threat score).
        const score = 100 - dist(e.x, e.y, primary.x, primary.y);
        if (score > bestScore + 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && (!best || e.index < best.index))) {
          best = e;
          bestScore = score;
        }
      }
      if (best) {
        state.pending_status.push({
          seq: state.event_seq,
          source_id: source.id,
          target_id: best.id,
          kind: "taunt",
          category: "handicap",
          raw_duration: 2.0,
          school: "magic",
          skill_id: ab.name,
        });
      }
    }
  }

  // Hostile effects on circle_ally (damage, CC, radial knockback from ally centre).
  if (ab.shape === "circle_ally" && primary) {
    const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow);
    const hasHostile =
      base > 0 || (ab.cc && ab.cc.length > 0) || (ab.knockback !== undefined && ab.knockback > 0);
    if (hasHostile) {
      const centreX = primary.x;
      const centreY = primary.y;
      const r = ab.radius ?? 0;
      const enemies = unitsInCircle(
        state.units,
        centreX,
        centreY,
        r,
        c.BODY_RADIUS,
        (e) => e.team !== source.team && !isBanished(e.status),
        c,
        source.team,
      );
      for (const e of enemies) {
        if (base > 0) {
          queueDamage(state, source, e, skill_id, base, physical, 1, c);
        }
        if (ab.cc && ab.cc.length > 0) {
          queueStatus(state, source, e, ab, {
            petrify: ab.cc.some((x) => x.petrify),
            hex_from: ab.hex_from_caster ? source.id : undefined,
          });
        }
        if (ab.knockback && ab.knockback > 0) {
          let n = normalize(e.x - centreX, e.y - centreY);
          if (n.len <= 1e-12) {
            n = normalize(centreX - source.x, centreY - source.y);
          }
          const nx = n.len > 1e-12 ? n.x : 1;
          const ny = n.len > 1e-12 ? n.y : 0;
          withWallPin(state, e, source.id, c, emit, () =>
            applyDisplacementGuarded(e, nx * ab.knockback!, ny * ab.knockback!, c, state.t),
          );
        }
      }
    }
  }

  // Vashti Q Riptide Spin: leave a Tide Pool at her feet.
  if (ab.tide_pool) {
    ensureWave2State(state);
    const pool = ab.tide_pool;
    const until = state.t + pool.duration_s;
    state.ground_fields!.push({
      kind: "tide_pool",
      owner_id: source.id,
      team: source.team,
      x: source.x,
      y: source.y,
      radius: pool.radius,
      end_t: until,
      skill_id,
      school: (ab.school ?? "physical") as "physical" | "magic",
    });
    emit("tide_zone_start", {
      unit_id: source.id,
      skill_id,
      kind: "tide_pool",
      x: source.x,
      y: source.y,
      radius: pool.radius,
      duration_s: pool.duration_s,
      until,
    });
  }

  void skill;
  void land_y;
}

function startTidalWave(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  aim_x: number,
  aim_y: number,
  target: UnitState | null,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const tw = ab.tidal_wave!;
  const { nx, ny } = aimDir(source, aim_x, aim_y, target);
  const length = ab.length ?? ab.range;
  ensureWave2State(state);
  state.tidal_waves!.push({
    source_id: source.id,
    team: source.team,
    skill_id: ab.name,
    x: source.x,
    y: source.y,
    dx: nx,
    dy: ny,
    length,
    width: tw.width,
    speed: tw.speed,
    front: 0,
    prev_front: 0,
    hit_ids: [],
    start_seq: source.cast_seq,
  });
  emit("tidal_wave_start", {
    unit_id: source.id,
    skill_id: ab.name,
    x: source.x,
    y: source.y,
    dx: nx,
    dy: ny,
    length,
    width: tw.width,
    speed: tw.speed,
    duration_s: length / tw.speed,
  });
}

/** Advance Vashti Tidal Wave entities; spawn the flooded current when they finish. */
export function tickTidalWaves(
  state: MatchState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const waves = state.tidal_waves;
  if (!waves || waves.length === 0) return;
  const keep: typeof waves = [];
  for (const w of waves) {
    const source = state.units.find((u) => u.id === w.source_id);
    if (!source) continue;
    const ab = abilityFor(source, "R");
    if (!ab || !ab.tidal_wave) continue;
    const prev = w.front;
    const next = Math.min(w.length, prev + w.speed * c.DT);
    const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow);
    const physical = (ab.school ?? "physical") === "physical";
    const bodyR = c.BODY_RADIUS;
    for (const v of state.units) {
      if (!v.alive || v.is_decoy || v.team === source.team) continue;
      if (w.hit_ids.includes(v.id)) continue;
      if (inOwnSanctuary(v.team, v.x, v.y, c)) continue;
      const ux = v.x - w.x;
      const uy = v.y - w.y;
      const along = ux * w.dx + uy * w.dy;
      const lat = Math.abs(-ux * w.dy + uy * w.dx);
      if (lat > w.width / 2 + bodyR + 1e-9) continue;
      if (along < prev - bodyR - 1e-9 || along > next + bodyR + 1e-9) continue;
      w.hit_ids.push(v.id);
      if (base > 0) queueDamage(state, source, v, ab.name, base, physical, 1, c);
      queueStatus(state, source, v, ab, {});
    }
    w.prev_front = prev;
    w.front = next;
    if (next >= w.length - 1e-9) {
      const tw = ab.tidal_wave;
      const x1 = w.x + w.dx * w.length;
      const y1 = w.y + w.dy * w.length;
      const until = state.t + tw.corridor_duration_s;
      ensureWave2State(state);
      state.ground_fields!.push({
        kind: "tidal_wave",
        owner_id: source.id,
        team: source.team,
        x: w.x,
        y: w.y,
        radius: tw.width / 2,
        x0: w.x,
        y0: w.y,
        x1,
        y1,
        half_width: tw.width / 2,
        end_t: until,
        skill_id: ab.name,
        school: (ab.school ?? "physical") as "physical" | "magic",
        tide_ms_pct: tw.corridor_ally_ms_pct,
        tide_ms_owner_only: false,
        tide_enemy_slow_pct: tw.corridor_enemy_slow_pct,
      });
      emit("tide_zone_start", {
        unit_id: source.id,
        skill_id: ab.name,
        kind: "tidal_wave",
        x0: w.x,
        y0: w.y,
        x1,
        y1,
        half_width: tw.width / 2,
        width: tw.width,
        duration_s: tw.corridor_duration_s,
        until,
        slow_pct: tw.corridor_enemy_slow_pct,
        ally_ms_pct: tw.corridor_ally_ms_pct,
      });
      emit("tidal_wave_end", {
        unit_id: source.id,
        skill_id: ab.name,
        x: x1,
        y: y1,
      });
      continue;
    }
    keep.push(w);
  }
  state.tidal_waves = keep;
}

function endRicochetGallery(
  source: UnitState,
  reason: string,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  if (!source.ricochet_gallery) return;
  const skill_id = source.ricochet_gallery.skill_id;
  source.ricochet_gallery = null;
  emit("ricochet_gallery_end", { unit_id: source.id, skill_id, reason });
}

/**
 * Pell R Ricochet Gallery: Lock-Key line skillshot. On a champion hit, Locks the
 * primary + up to 2 nearby champions and starts the automatic bounce gallery.
 * On a miss, bursts at max range for a fraction of the damage (no spend/gallery).
 */
function startRicochetGallery(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  aim_x: number,
  aim_y: number,
  forceHit: boolean,
  rng: RngBank,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const g = ab.ricochet_gallery!;
  const physical = ab.school === "physical";
  const { nx, ny } = aimDir(source, aim_x, aim_y, null);
  const rawLen = ab.length ?? ab.range;
  const maxLen = Math.min(
    rawLen,
    lineLengthUntilCurtain(state, source, nx, ny, rawLen, state.t),
    lineLengthUntilPillar(source.x, source.y, nx, ny, rawLen, c),
  );
  const lineHits = unitsInLine(
    state.units,
    source,
    nx,
    ny,
    maxLen,
    ab.width ?? 0.8,
    c.BODY_RADIUS,
    { pierce: "all", enemiesOnly: true, c },
  );
  let primary: UnitState | null = lineHits.find((h) => h.alive && !h.is_decoy && h.team !== source.team) ?? null;
  if (primary && !forceHit) {
    const hit = rollSkillshotHit(
      rng,
      effAim(source.attrs.aim, source.mastery),
      primary.attrs.reflexes,
      c,
      unitKeyFromId(source.id),
      isSkillshotDisabled(primary.status),
    );
    emit("skillshot_roll", {
      source_id: source.id,
      target_id: primary.id,
      hit,
      skill_id: ab.name,
    });
    if (!hit) primary = null;
  }

  if (!primary) {
    const ex = source.x + nx * maxLen;
    const ey = source.y + ny * maxLen;
    const fallbackBase = abilityBaseRaw(ab, source.stats.atk, source.stats.pow) * g.fallback_pct;
    const targets = unitsInCircle(
      state.units,
      ex,
      ey,
      g.fallback_radius,
      c.BODY_RADIUS,
      (u) => u.alive && u.team !== source.team,
      c,
      source.team,
    );
    for (const v of targets) {
      if (fallbackBase > 0) queueDamage(state, source, v, ab.name, fallbackBase, physical, 1, c);
    }
    emit("ricochet_gallery_fallback", {
      unit_id: source.id,
      skill_id: ab.name,
      x: ex,
      y: ey,
      radius: g.fallback_radius,
      pct: g.fallback_pct,
      target_ids: targets.map((v) => v.id),
    });
    return;
  }

  const primaryTarget = primary;
  const extras = state.units
    .filter(
      (u) =>
        u.alive &&
        !u.is_decoy &&
        u.team !== source.team &&
        u.id !== primaryTarget.id &&
        !isBanished(u.status) &&
        !inOwnSanctuary(u.team, u.x, u.y, c),
    )
    .map((u) => ({ u, d: dist(primaryTarget.x, primaryTarget.y, u.x, u.y) }))
    .filter(({ d }) => d <= g.chain_radius + 1e-9)
    .sort((a, b) => a.d - b.d || a.u.index - b.u.index)
    .slice(0, g.extra_targets)
    .map(({ u }) => u);
  const locked = [primaryTarget, ...extras];
  const lockUntil = state.t + g.lock_duration_s;
  for (const v of locked) {
    applyMark(v.marks, "pell_lock", source.id, state.t, g.lock_duration_s);
  }

  const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow);
  if (base > 0) queueDamage(state, source, primaryTarget, ab.name, base, physical, 1, c);

  const activeStacks = rhythmStacksActive(source, state.t);
  const stacksSpent = Math.min(g.max_stacks, activeStacks);
  if ((source.rhythm_stacks ?? 0) > 0 || stacksSpent > 0) {
    source.rhythm_stacks = 0;
    source.rhythm_target = null;
    source.rhythm_last_t = undefined;
  }
  if (stacksSpent > 0) {
    emit("rhythm_spend", {
      unit_id: source.id,
      target_id: primaryTarget.id,
      stacks_spent: stacksSpent,
    });
  }

  const shots = g.base_shots + stacksSpent * g.shots_per_stack;
  const interval = g.duration_s / Math.max(1, shots);
  let priorityId: UnitId = primaryTarget.id;
  for (const cand of [source.ai_target_id, source.auto_windup_target]) {
    if (cand && locked.some((v) => v.id === cand)) {
      priorityId = cand;
      break;
    }
  }
  if (source.ricochet_gallery) endRicochetGallery(source, "replaced", emit);
  const endT = state.t + g.duration_s;
  source.ricochet_gallery = {
    skill_id: ab.name,
    locked_ids: locked.map((v) => v.id),
    priority_id: priorityId,
    shots_total: shots,
    shots_left: shots,
    shots_fired: 0,
    next_shot_t: state.t,
    end_t: endT,
    interval_s: interval,
    shot_damage: { ...g.shot_damage },
    physical,
  };

  if (stacksSpent >= g.slow_at_stacks) {
    for (const v of locked) {
      state.pending_status.push({
        seq: state.event_seq,
        source_id: source.id,
        target_id: v.id,
        kind: "slow",
        category: "handicap",
        raw_duration: g.duration_s,
        school: (ab.school ?? "physical") as "physical" | "magic",
        slow: g.slow_pct,
        skill_id: ab.name,
      });
    }
  }

  emit("ricochet_gallery_start", {
    unit_id: source.id,
    skill_id: ab.name,
    target_ids: locked.map((v) => v.id),
    primary_id: primaryTarget.id,
    lock_until: lockUntil,
    lock_duration_s: g.lock_duration_s,
    end_t: endT,
    duration_s: g.duration_s,
    shots,
    stacks_spent: stacksSpent,
    slow_pct: stacksSpent >= g.slow_at_stacks ? g.slow_pct : 0,
  });
}

/** Advance active Ricochet Galleries: queue bounce shots, end on expiry / death / all targets dead. */
export function tickRicochetGallery(
  state: MatchState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  for (const u of state.units) {
    if (!u.ricochet_gallery) continue;
    if (!u.alive) {
      endRicochetGallery(u, "death", emit);
      continue;
    }
    const g = u.ricochet_gallery;
    if (state.t + 1e-12 >= g.end_t) {
      endRicochetGallery(u, "expire", emit);
      continue;
    }
    const anyTargetAlive = g.locked_ids.some((id) => {
      const t = state.units.find((x) => x.id === id);
      return !!t && t.alive;
    });
    if (!anyTargetAlive) {
      endRicochetGallery(u, "targets_dead", emit);
      continue;
    }
    while (g.shots_left > 0 && state.t + 1e-12 >= g.next_shot_t) {
      const alive = g.locked_ids
        .map((id) => state.units.find((x) => x.id === id))
        .filter((t): t is UnitState => !!t && t.alive && !isBanished(t.status));
      if (!alive.length) break;
      let priority = alive.find((t) => t.id === u.ai_target_id);
      if (!priority && u.auto_windup_target) {
        priority = alive.find((t) => t.id === u.auto_windup_target);
      }
      if (!priority && g.priority_id) priority = alive.find((t) => t.id === g.priority_id);
      if (!priority) priority = alive[0]!;
      const order: UnitState[] = [priority];
      const remaining = alive.filter((t) => t.id !== priority!.id);
      while (remaining.length) {
        const last = order[order.length - 1]!;
        remaining.sort(
          (a, b) => dist(last.x, last.y, a.x, a.y) - dist(last.x, last.y, b.x, b.y) || a.index - b.index,
        );
        order.push(remaining.shift()!);
      }
      const sd = g.shot_damage;
      const baseRaw = sd.base + (sd.atk ?? 0) * u.stats.atk + (sd.pow ?? 0) * u.stats.pow;
      for (const target of order) {
        if (baseRaw > 0) {
          queueDamage(state, u, target, `${g.skill_id}:gallery`, baseRaw, g.physical, 1, c);
        }
      }
      g.shots_fired += 1;
      g.shots_left -= 1;
      g.next_shot_t += g.interval_s;
      emit("ricochet_gallery_shot", {
        unit_id: u.id,
        skill_id: g.skill_id,
        shot: g.shots_fired,
        total: g.shots_total,
        target_ids: order.map((t) => t.id),
        primary_id: order[0]!.id,
      });
      if (g.shots_left <= 0) break;
    }
  }
}

function resolveCastEnd(
  state: MatchState,
  source: UnitState,
  pendingLands: PendingSkillLand[],
  c: Constants,
  rng: RngBank,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const skill = source.cast_skill;
  if (!skill) return;
  // Form was snapshotted at cast start (Tavi Q High Tide); keep it through this resolve.
  const ab = effectiveAbility(source, abilityFor(source, skill));
  const skill_id = ab.name;
  const target = source.cast_target ? state.units.find((u) => u.id === source.cast_target) : null;
  const aim_x = source.cast_aim_x;
  const aim_y = source.cast_aim_y;
  const forceHit = source.cast_force_hit;

  source.attack_reset_pending = false;
  source.cast_skill = null;
  source.cast_target = null;
  source.cast_form = undefined;

  emit("cast_end", { unit_id: source.id, skill_id, skill });

  // Vashti R Tidal Wave: launch a traveling wide wave instead of an instant line hit.
  if (ab.tidal_wave) {
    startTidalWave(state, source, ab, aim_x, aim_y, target ?? null, emit);
    return;
  }

  // Pell R Ricochet Gallery: Lock-Key line then automatic bounce shots / miss burst.
  if (ab.ricochet_gallery) {
    startRicochetGallery(state, source, ab, aim_x, aim_y, forceHit, rng, c, emit);
    return;
  }

  // Cairn Toss: with a throwable ally in reach the dash becomes a throw to the target's spot.
  if (ab.throw_ally && target && target.alive && target.team !== source.team) {
    const ally = pickThrowAlly(state, source, ab, c);
    if (ally) {
      startThrow(state, source, ally, target, ab, c, emit);
      return;
    }
  }

  // Delayed land
  if (ab.land_delay_s !== undefined && ab.land_delay_s > 0) {
    const clamped =
      ab.shape === "circle_point"
        ? clampAimToRange(source.x, source.y, aim_x, aim_y, ab.range)
        : { x: aim_x, y: aim_y };
    pendingLands.push({
      land_t: state.t + ab.land_delay_s,
      spawn_seq: source.cast_seq,
      source_id: source.id,
      skill,
      skill_id,
      aim_x: clamped.x,
      aim_y: clamped.y,
      radius: ab.radius ?? 0,
      target_id: target?.id ?? null,
      champ: source.champ,
    });
    emit("projectile_spawn", {
      proj_id: `${source.champ}${skill}:${source.id}:${state.tick}`,
      unit_id: source.id,
      skill_id,
      x: clamped.x,
      y: clamped.y,
      land_t: state.t + ab.land_delay_s,
    });
    return;
  }

  let units: UnitState[];
  let primary: UnitState | null;
  let land_x: number;
  let land_y: number;
  const usesPilotPlan =
    isArenaPilotWorldEnabled() &&
    isPilotKitAbility(source.champ, skill) &&
    isPilotShape(ab.shape);
  const pilotPlan = usesPilotPlan
    ? planPilotShape(new ArenaCombatWorld(state, c), {
        actorId: source.id,
        skill,
        aimX: aim_x,
        aimY: aim_y,
        targetId: target?.id ?? null,
      })
    : null;
  if (usesPilotPlan && pilotPlan) {
    // Match collectHits exactly: circle_ally unshifts its chosen ally even if
    // that ally died during the windup, so do not re-filter by alive here.
    units = pilotPlan.ids
      .map((id) => state.units.find((u) => u.id === id))
      .filter((u): u is UnitState => !!u);
    primary = pilotPlan.primaryId
      ? state.units.find((u) => u.id === pilotPlan.primaryId) ?? null
      : null;
    land_x = pilotPlan.landX;
    land_y = pilotPlan.landY;
  } else {
    ({ units, primary, land_x, land_y } = collectHits(
      state,
      source,
      ab,
      aim_x,
      aim_y,
      target ?? null,
      c,
    ));
  }

  if (source.cast_snapshot_ids) {
    const ids = source.cast_snapshot_ids;
    source.cast_snapshot_ids = null;
    units = ids
      .map((id) => state.units.find((u) => u.id === id))
      .filter((u): u is UnitState => !!u && u.alive);
    // Snapshot may drop primary; local binding narrows for the find predicate.
    const snapPrimary = primary;
    if (snapPrimary !== null && !units.find((u) => u.id === snapPrimary.id)) {
      primary = units[0] ?? null;
    }
  }

  // Sanctuary clip notice for point AoE aimed into pad
  if (ab.shape === "circle_point") {
    const clip = clipPointAoE(source.team, land_x, land_y, c);
    if (clip.clipped) {
      emit("sanctuary_clip", { source_id: source.id, skill_id, reason: "aoe" });
    }
  }

  // Wave 1: channelled R (Pell) — windup ends, then volleys tick.
  if (ab.channel_s !== undefined && ab.channel_volleys) {
    startChannel(source, ab, skill, state, aim_x, aim_y, forceHit, emit);
    // Fire first volley immediately (designer default: volley at channel start).
    fireConeVolley(state, source, ab, aim_x, aim_y, c, forceHit, emit, (src, tgt) =>
      rollSkillshotHit(
        rng,
        effAim(src.attrs.aim, src.mastery),
        tgt.attrs.reflexes,
        c,
        unitKeyFromId(src.id),
        isSkillshotDisabled(tgt.status),
      ),
    );
    if (source.channel) {
      source.channel.volleys_left -= 1;
      source.channel.next_volley_t = state.t + (ab.channel_interval_s ?? 0.3);
      emit("channel_volley", {
        unit_id: source.id,
        skill_id: ab.name,
        volleys_left: source.channel.volleys_left,
      });
      if (source.channel.volleys_left <= 0) endChannel(source, "complete", emit);
    }
    return;
  }

  // Wave 2: Corvan R ballistic missile — land later at arrival tick.
  // Brief: arrival = release + ceil(d / 1.8). With speed 18 and DT 0.1 that is
  // ceil(d / (speed*DT)); subtract a tiny epsilon so exact multiples of 1.8 do
  // not float-up into the next tick (IEEE: 1.8/1.8 can be > 1).
  if (ab.ballistic_missile && target) {
    ensureWave2State(state);
    const d = dist(source.x, source.y, target.x, target.y);
    const step = ab.ballistic_missile.speed * c.DT;
    const travelTicks = Math.max(0, Math.ceil(d / step - 1e-12));
    const land_t = state.t + travelTicks * c.DT;
    state.ballistic_missiles!.push({
      source_id: source.id,
      target_id: target.id,
      skill_id: ab.name,
      land_t,
      spawn_seq: source.cast_seq,
      champ: source.champ,
    });
    emit("projectile_spawn", {
      proj_id: `gallows:${source.id}:${state.tick}`,
      unit_id: source.id,
      skill_id: ab.name,
      x: target.x,
      y: target.y,
      land_t,
    });
    return;
  }

  // Wave 2: Quill R phased multi-hit — no immediate circle damage.
  if (ab.phased) {
    ensureWave2State(state);
    startPhased(source, ab.phased.duration_s, state.t, emit);
    for (const delay of ab.phased.hit_delays_s) {
      state.phased_hits!.push({
        source_id: source.id,
        land_t: state.t - ab.cast_s + delay, // delays are from cast start
        skill_id: ab.name,
        radius: ab.radius ?? 2.6,
        spawn_seq: source.cast_seq,
      });
    }
    // Fold empower.
    if (ab.empower_autos) {
      grantEmpowerAutos(
        source,
        ab.empower_autos.count,
        ab.empower_autos.duration_s,
        ab.empower_autos.bonus,
        state.t,
      );
    }
    return;
  }

  // Wave 2: fixed-point pulse fields (Tavi Salt Ring / Ves Eye).
  if (ab.fixed_pulse && ab.pulse_count !== undefined) {
    ensureWave2State(state);
    const kind = ab.motor_drift ? "gale" : "salt_ring";
    const dur = ab.field_duration_s ?? (ab.pulse_count * (ab.pulse_interval_s ?? 0.5));
    // Salt Ring: land applies slow only (damage_on_land: false); first pulse later.
    // Ves R: first pulse on land tick (Floodgate precedent) — no separate land damage.
    const firstPulseDelay = ab.damage_on_land === false ? (ab.pulse_interval_s ?? 0.5) : 0;
    state.ground_fields!.push({
      kind: kind as "salt_ring" | "gale",
      owner_id: source.id,
      team: source.team,
      x: land_x,
      y: land_y,
      radius: ab.radius ?? 2,
      end_t: state.t + dur,
      next_pulse_t: state.t + firstPulseDelay,
      pulses_left: ab.pulse_count,
      pulse_interval_s: ab.pulse_interval_s ?? 0.5,
      skill_id: ab.name,
      school: (ab.school ?? "magic") as "physical" | "magic",
      salt_tether: ab.salt_tether,
      drift_speed: ab.motor_drift?.speed,
      slow_pct: ab.slow?.pct,
      force_hit: forceHit,
    });
    if (ab.damage_on_land === false) {
      // Salt Ring land: slow/VFX only.
      resolveOnTargets(state, source, ab, skill, units, primary, forceHit, rng, c, emit, land_x, land_y, aim_x, aim_y);
    }
    // Ves R: damage+slow come from pulses only (first pulse this tick via tickGroundFieldPulses).
    emit("pulse_aura_start", { unit_id: source.id, skill_id: ab.name, pulses: ab.pulse_count, fixed: true });
    return;
  }

  // Wave 1: Floodgate pulse aura — first pulse on this tick via tickPulseAuras.
  if (ab.pulse_count !== undefined) {
    startFloodgate(source, ab, state, forceHit, emit);
    return;
  }

  // Tavi R tide-circle field registry (cage handled in resolveOnTargets).
  if (ab.cage_leash) {
    ensureWave2State(state);
    state.ground_fields!.push({
      kind: "tide_circle",
      owner_id: source.id,
      team: source.team,
      x: land_x,
      y: land_y,
      radius: ab.radius ?? 2.8,
      end_t: state.t + (ab.field_duration_s ?? ab.cage_leash.duration_s),
      skill_id: ab.name,
      school: (ab.school ?? "magic") as "physical" | "magic",
      salt_tether: ab.salt_tether,
    });
  }

  // Lingering crater field after an AoE lands (Isra Starfall Mortar).
  queueCrater(state, source, ab, land_x, land_y, forceHit, emit);
  // Trap: leave a persistent snare at the caster's position (Huntress W).
  queueTrap(state, source, ab, emit);

  resolveOnTargets(state, source, ab, skill, units, primary, forceHit, rng, c, emit, land_x, land_y, aim_x, aim_y);
}

/** Register the lingering crater field for an AoE that just landed. */
function queueCrater(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  x: number,
  y: number,
  forceHit: boolean,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  if (!ab.crater) return;
  ensureWave2State(state);
  state.ground_fields!.push({
    kind: "salt_ring",
    owner_id: source.id,
    team: source.team,
    x,
    y,
    radius: ab.radius ?? 2,
    end_t: state.t + ab.crater.duration_s,
    next_pulse_t: state.t + ab.crater.interval_s,
    pulses_left: ab.crater.pulses,
    pulse_interval_s: ab.crater.interval_s,
    skill_id: ab.name,
    school: (ab.school ?? "magic") as "physical" | "magic",
    pulse_damage_pct: ab.crater.damage_pct,
    // Crater is anchored to the impact point, not tethered to the caster.
    salt_tether: 999,
    force_hit: forceHit,
  });
  emit("crater_start", {
    unit_id: source.id,
    skill_id: ab.name,
    x,
    y,
    radius: ab.radius ?? 2,
    pulses: ab.crater.pulses,
    duration_s: ab.crater.duration_s,
  });
}

/** Register a one-shot ground snare at the caster's current position. */
function queueTrap(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  if (!ab.trap) return;
  ensureWave2State(state);
  state.ground_fields!.push({
    kind: "trap",
    owner_id: source.id,
    team: source.team,
    x: source.x,
    y: source.y,
    radius: ab.trap.radius,
    end_t: state.t + ab.trap.duration_s,
    arm_t: state.t + ab.trap.arm_s,
    pulses_left: 1,
    skill_id: ab.name,
    school: (ab.school ?? "magic") as "physical" | "magic",
    trap: ab.trap,
  });
  emit("trap_spawn", {
    unit_id: source.id,
    skill_id: ab.name,
    x: source.x,
    y: source.y,
    radius: ab.trap.radius,
    arm_t: state.t + ab.trap.arm_s,
    end_t: state.t + ab.trap.duration_s,
  });
}

/** Knock up enemies around a boosted dash/leap landing; the CC is credited to the boost's source. */
export function landLeapBoost(
  state: MatchState,
  lander: UnitState,
  sourceId: UnitId,
  radius: number,
  knockup_s: number,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const hits = unitsInCircle(
    state.units.filter((u) => !u.is_decoy),
    lander.x,
    lander.y,
    radius,
    c.BODY_RADIUS,
    (u) => u.team !== lander.team,
    c,
    lander.team,
  );
  for (const v of hits) {
    state.pending_status.push({
      seq: state.event_seq,
      source_id: sourceId,
      target_id: v.id,
      kind: "knockup",
      category: "lock",
      raw_duration: knockup_s,
      school: "magic",
      skill_id: "Updraft",
    });
  }
  emit("updraft_land", { unit_id: lander.id, source_id: sourceId, x: lander.x, y: lander.y, hits: hits.length });
}

/** Horizon Volley: damage x (current AS / level-1 base AS), capped. 1 for skills without as_scaling. */
export function asScaleMult(ab: AbilityDef, source: UnitState, now: number): number {
  if (!ab.as_scaling) return 1;
  const base = CHAMPIONS[source.champ]?.l1.as;
  if (!base) return 1;
  return Math.min(ab.as_scaling.cap, effectiveAs(source, now) / base);
}

/** Lock-Tide: allies inside the line fly with the wave to its end (no damage; same flight as a throw, no landing hit). */
function carryAllies(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  aim_x: number,
  aim_y: number,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const { nx, ny } = aimDir(source, aim_x, aim_y, null);
  let len = ab.length ?? ab.range;
  len = Math.min(len, lineLengthUntilCurtain(state, source, nx, ny, len, state.t));
  len = lineLengthUntilPillar(source.x, source.y, nx, ny, len, c);
  const width = ab.width ?? 0.5;
  const riders = unitsInLine(state.units, source, nx, ny, len, width, c.BODY_RADIUS, { pierce: "all", includeAllies: true, c }).filter(
    (u) => u.team === source.team && !u.is_decoy && !u.thrown && !isPhased(u, state.t) && !garrowBallastActive(u, state.t),
  );
  const px = -ny;
  const py = nx;
  const t1 = state.t + ab.carry_allies!.flight_s;
  for (const a of riders) {
    // Keep the lateral offset, drop the ally at the wave's end (clipped out of the enemy pad).
    const lat = Math.max(-width / 2, Math.min(width / 2, (a.x - source.x) * px + (a.y - source.y) * py));
    const land = clipPointAoE(a.team, source.x + nx * len + px * lat, source.y + ny * len + py * lat, c);
    if (a.cast_skill) cancelCast(a, "carried", emit);
    cancelAutoWindup(a);
    a.vx = 0;
    a.vy = 0;
    a.thrown = { source_id: source.id, skill_id: ab.name, from_x: a.x, from_y: a.y, to_x: land.land_x, to_y: land.land_y, t0: state.t, t1, carry: true };
    a.phased_until = t1 + 0.09;
    emit("carry_start", { source_id: source.id, unit_id: a.id, skill_id: ab.name, from_x: a.x, from_y: a.y, x: land.land_x, y: land.land_y, land_t: t1 });
  }
}

/** Cairn Toss: put `ally` in the air toward the target's spot; it lands after `flight_s`. */
function startThrow(
  state: MatchState,
  source: UnitState,
  ally: UnitState,
  target: UnitState,
  ab: AbilityDef,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const th = ab.throw_ally!;
  const p = clampAimToRange(source.x, source.y, target.x, target.y, th.range);
  const land = clipPointAoE(ally.team, p.x, p.y, c);
  if (ally.cast_skill) cancelCast(ally, "thrown", emit);
  cancelAutoWindup(ally);
  ally.vx = 0;
  ally.vy = 0;
  const t1 = state.t + th.flight_s;
  ally.thrown = {
    source_id: source.id,
    skill_id: ab.name,
    from_x: ally.x,
    from_y: ally.y,
    to_x: land.land_x,
    to_y: land.land_y,
    t0: state.t,
    t1,
  };
  // Cannot act / be displaced while airborne (phased also makes it untargetable for the 0.5 s).
  ally.phased_until = t1 + 0.09;
  emit("throw_start", {
    source_id: source.id,
    unit_id: ally.id,
    skill_id: ab.name,
    from_x: ally.x,
    from_y: ally.y,
    x: land.land_x,
    y: land.land_y,
    land_t: t1,
  });
}

/** Advance airborne allies; on arrival damage + CC the enemies at the landing point. */
export function tickThrows(
  state: MatchState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  for (const u of state.units) {
    const th = u.thrown;
    if (!th) continue;
    if (!u.alive) {
      u.thrown = undefined;
      u.phased_until = undefined;
      continue;
    }
    if (state.t < th.t1 - 1e-9) {
      const f = Math.max(0, (state.t - th.t0) / (th.t1 - th.t0));
      u.x = th.from_x + (th.to_x - th.from_x) * f;
      u.y = th.from_y + (th.to_y - th.from_y) * f;
      continue;
    }
    u.x = th.to_x;
    u.y = th.to_y;
    u.thrown = undefined;
    u.phased_until = undefined;
    if (th.carry) {
      emit("carry_end", { source_id: th.source_id, unit_id: u.id, x: th.to_x, y: th.to_y });
      continue;
    }
    const source = state.units.find((s) => s.id === th.source_id);
    let n = 0;
    if (source && source.alive) {
      const ab = abilityFor(source, "W");
      const r = ab.throw_ally?.land_radius ?? 1.5;
      const hits = unitsInCircle(
        state.units.filter((x) => !x.is_decoy),
        th.to_x,
        th.to_y,
        r,
        c.BODY_RADIUS,
        (x) => x.team !== source.team,
        c,
        source.team,
      );
      const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow);
      for (const v of hits) {
        if (isBanished(v.status)) continue;
        if (base > 0) queueDamage(state, source, v, ab.name, base, ab.school === "physical", 1, c);
        queueStatus(state, source, v, ab, {});
        n += 1;
      }
    }
    emit("throw_land", { source_id: th.source_id, unit_id: u.id, x: th.to_x, y: th.to_y, hits: n });
  }
}

/** Tick helper for Floodgate pulses: queue damage + slow from the authored R def. */
export function queueFloodgatePulse(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  hits: UnitState[],
  c: Constants,
): void {
  const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow);
  const physical = ab.school === "physical";
  for (const v of hits) {
    if (!v.alive || v.team === source.team) continue;
    if (base > 0) queueDamage(state, source, v, ab.name, base, physical, 1, c);
    if (ab.slow) {
      state.pending_status.push({
        seq: state.event_seq,
        source_id: source.id,
        target_id: v.id,
        kind: "slow",
        category: "handicap",
        raw_duration: ab.slow.duration_s,
        school: ab.slow.school,
        slow: ab.slow.pct,
        skill_id: ab.name,
      });
    }
  }
  void c;
}

export function beginCast(
  state: MatchState,
  cast: ScriptedCast,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const source = state.units.find((u) => u.id === cast.source_id);
  if (!source || !source.alive) return;
  if (!canCast(source, cast.skill, state, cast, c)) return;

  const ab = abilityFor(source, cast.skill);
  // High Tide form snapshot: inside her own salt field Q becomes the Tide Sweep ring.
  // The fallback keeps the cone when nothing is in ring range (no reach trap).
  source.cast_form = "base";
  const fieldForm = ab.field_form;
  if (fieldForm && insideOwnSaltField(source, state, state.t, fieldForm.field_kinds)) {
    const ringR = fieldForm.radius ?? ab.radius ?? 0;
    const enemyInRing =
      !fieldForm.require_enemy_in_radius ||
      unitsInCircle(
        state.units,
        source.x,
        source.y,
        ringR,
        c.BODY_RADIUS,
        (u) => u.team !== source.team,
        c,
        source.team,
      ).length > 0;
    if (enemyInRing) source.cast_form = "field";
  }
  cancelAutoWindup(source);
  source.attack_reset_pending = true;

  if (cast.skill === "R") source.last_r_cast_at = state.t;
  const cdKey = cast.skill === "Q" ? "cd_q" : cast.skill === "W" ? "cd_w" : "cd_r";
  const arenaCd = state.config?.arena_effect === "overclock" ? 0.5 : 1;
  source[cdKey] = (cast.skill === "R" ? ab.CD_s * (state.config?.teamfight?.r_cd_mult ?? 1) : ab.CD_s) * arenaCd;
  // Tilt Proof free casts intentionally skip Q-charge accounting (cooldown stays 0).
  if (state.t < (source.free_cast_until ?? 0)) source[cdKey] = 0;
  else if (cast.skill === "Q" && source.card?.q_charge) {
    // Rival's Claim: a stored charge leaves a 0.5 s recast lock; the charge refills once a full Q cooldown has elapsed.
    if (source.q_charges === 0) source.q_charges = undefined;
    else {
      source.q_charges = 0;
      source.q_refill = ab.CD_s * arenaCd;
      source.cd_q = Math.min(source.cd_q, 0.5);
    }
  }

  source.cast_left = ab.cast_s;
  source.cast_skill = cast.skill;
  source.cast_target = cast.target_id ?? null;
  source.cast_aim_x =
    cast.aim_x ??
    (cast.target_id ? state.units.find((u) => u.id === cast.target_id)?.x ?? source.x : source.x);
  source.cast_aim_y =
    cast.aim_y ??
    (cast.target_id ? state.units.find((u) => u.id === cast.target_id)?.y ?? source.y : source.y);
  source.cast_force_hit = cast.force_hit ?? false;
  source.cast_seq = state.event_seq;
  source.cast_snapshot_ids = null;
  if (ab.harvest_moon) {
    source.harvest_ward_at_start = hasShieldOrWard(source, state.t);
  }

  // Instant circle AoEs snapshot occupants at cast_start so a long windup
  // cannot be walked out of before resolve (Saelo R / Sedge R acceptance).
  const effShape = effectiveAbility(source, ab).shape;
  if (
    (effShape === "circle_point" || effShape === "circle_self") &&
    !(ab.land_delay_s && ab.land_delay_s > 0)
  ) {
    const tgt = source.cast_target
      ? state.units.find((u) => u.id === source.cast_target) ?? null
      : null;
    const snap = collectHits(
      state,
      source,
      ab,
      source.cast_aim_x,
      source.cast_aim_y,
      tgt,
      c,
    );
    source.cast_snapshot_ids = snap.units.map((u) => u.id);
  }

  const payload: Record<string, unknown> = {
    unit_id: source.id,
    skill_id: ab.name,
    cast_time: ab.cast_s,
  };
  // §4.4 / §9.4.1.4 rule 12: every cast_start carries target_id or x,y.
  if (source.cast_target) payload.target_id = source.cast_target;
  payload.x = source.cast_aim_x;
  payload.y = source.cast_aim_y;
  // Additive lab field. Absent on scripted casts. digestEvents strips it.
  if (cast.tier) payload.tier = cast.tier;
  // Alternate cast form (Tavi Q High Tide): tells Watch which VFX recipe to play.
  if (source.cast_form === "field") payload.cast_form = "field";
  emit("cast_start", payload);
}

export function cancelCast(
  u: UnitState,
  reason: string,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  if (!u.cast_skill) return;
  const ab = abilityFor(u, u.cast_skill);
  emit("cast_cancel", { unit_id: u.id, skill_id: ab.name, reason });
  u.cast_left = 0;
  u.cast_skill = null;
  u.cast_target = null;
  u.cast_form = undefined;
  u.cast_snapshot_ids = null;
  u.attack_reset_pending = false;
  // Interrupted Turncoat / any windup: no break VFX; channel not yet started.
}

/**
 * Same-tick interrupt cancel after status apply (M2-33 / R7-6b).
 * tickCasts runs before applyPendingStatuses; silence/Lock applied this tick
 * must still cancel an in-flight windup on the apply tick.
 */
export function cancelCastsInterruptedByStatus(
  state: MatchState,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  for (const u of state.units) {
    if (!u.alive) continue;
    // R8-4 / R8-5: Lock/banish/silence ends channels; Lock ends Floodgate.
    if (u.channel && (isHardLocked(u.status) || isBanished(u.status) || isSilenced(u.status))) {
      if (!isTimeStopped(u.status)) {
        endChannel(u, isSilenced(u.status) ? "silence" : "lock", emit);
      }
    }
    if (u.pulse_aura && isHardLocked(u.status) && !isTimeStopped(u.status)) {
      endFloodgate(u, "lock", emit);
    }
    if (!u.cast_skill) continue;
    // OQ-8 / L448: time-stop pauses windup — never cancel (match tickCasts).
    if (isTimeStopped(u.status)) continue;
    if (isHardLocked(u.status) || isBanished(u.status)) {
      cancelCast(u, "lock", emit);
      continue;
    }
    if (isSilenced(u.status)) cancelCast(u, "silence", emit);
  }
}

export function tickCasts(
  state: MatchState,
  pendingLands: PendingSkillLand[],
  c: Constants,
  rng: RngBank,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  for (const u of state.units) {
    if (!u.alive) {
      if (u.cast_skill) cancelCast(u, "death", emit);
      continue;
    }
    const paused = isTimeStopped(u.status);

    if (!paused) {
      const dt = c.DT * (u.card?.cd ?? 1) * (u.milestone?.cd ?? 1) * (u.strategy?.cd ?? 1);
      if (u.cd_q > 0) u.cd_q = Math.max(0, u.cd_q - dt);
      if (u.q_charges === 0 && u.q_refill != null && (u.q_refill -= dt) <= 0) u.q_charges = undefined;
      if (u.cd_w > 0) u.cd_w = Math.max(0, u.cd_w - dt);
      if (u.cd_r > 0) u.cd_r = Math.max(0, u.cd_r - dt);
    }

    if (u.cast_left > 0 && u.cast_skill) {
      // OQ-8 / L448: time-stop pauses cast windup (does not cancel).
      if (paused) continue;
      // Mid-windup cancel: Lock (except timestop) / silence / death
      if (isHardLocked(u.status) || isBanished(u.status)) {
        cancelCast(u, "lock", emit);
        continue;
      }
      if (isSilenced(u.status)) {
        cancelCast(u, "silence", emit);
        continue;
      }
      u.cast_left -= c.DT;
      if (u.cast_left <= 1e-12) {
        u.cast_left = 0;
        resolveCastEnd(state, u, pendingLands, c, rng, emit);
      }
    }
  }
}

export function landPendingSkills(
  state: MatchState,
  pendingLands: PendingSkillLand[],
  c: Constants,
  rng: RngBank,
  emit: (type: string, payload: Record<string, unknown>) => void,
): PendingSkillLand[] {
  const keep: PendingSkillLand[] = [];
  const due = pendingLands
    .filter((p) => p.land_t <= state.t)
    .sort((a, b) => a.land_t - b.land_t || a.spawn_seq - b.spawn_seq);
  for (const p of pendingLands) {
    if (p.land_t > state.t) keep.push(p);
  }

  for (const p of due) {
    const source = state.units.find((u) => u.id === p.source_id);
    if (!source || !source.alive) continue;
    const ab = abilityFor(source, p.skill);
    const clip = clipPointAoE(source.team, p.aim_x, p.aim_y, c);
    if (clip.clipped) {
      emit("sanctuary_clip", { source_id: source.id, skill_id: p.skill_id, reason: "aoe" });
    }
    const { units, primary } = collectHits(
      state,
      source,
      ab,
      clip.land_x,
      clip.land_y,
      p.target_id ? state.units.find((u) => u.id === p.target_id) ?? null : null,
      c,
    );
    // Force re-collect at land point for circle_point
    const landUnits =
      ab.shape === "circle_point"
        ? unitsInCircle(
            state.units,
            clip.land_x,
            clip.land_y,
            p.radius,
            c.BODY_RADIUS,
            (u) => {
              if (u.id === source.id) return false;
              if (ab.hits_allies) return true;
              return u.team !== source.team;
            },
            c,
            source.team,
          )
        : units;

    for (const v of landUnits) {
      if (inOwnSanctuary(v.team, v.x, v.y, c) && v.team !== source.team) {
        emit("sanctuary_clip", {
          source_id: source.id,
          skill_id: p.skill_id,
          reason: "aoe",
          target_id: v.id,
        });
      }
    }

    // Sanctuary enemies already dropped by unitsInCircle / clipPointAoE.
    queueCrater(state, source, ab, clip.land_x, clip.land_y, true, emit);
    resolveOnTargets(
      state,
      source,
      ab,
      p.skill,
      landUnits,
      primary,
      true,
      rng,
      c,
      emit,
      clip.land_x,
      clip.land_y,
      p.aim_x,
      p.aim_y,
    );
  }
  return keep;
}

export function processScriptedCasts(
  state: MatchState,
  casts: ScriptedCast[] | undefined,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  if (!casts) return;
  for (const cast of casts) {
    if (cast.tick !== state.tick) continue;
    beginCast(state, cast, c, emit);
  }
}

/**
 * Delayed fuse charges (Isra Fuse Shot): when a charge's timer reaches zero
 * (or its host dies), it detonates as an AoE around the host's position.
 */
export function tickFuses(
  state: MatchState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  for (const u of state.units) {
    const f = u.fuse;
    if (!f) continue;
    if (u.alive && state.t < f.at - 1e-9) continue;
    u.fuse = undefined;
    const source = state.units.find((x) => x.id === f.source_id);
    if (!source) continue;
    const hits = unitsInCircle(
      state.units,
      u.x,
      u.y,
      f.radius,
      c.BODY_RADIUS,
      (e) => e.alive && e.team !== source.team,
      c,
      source.team,
    );
    emit("fuse_detonate", {
      source_id: source.id,
      target_id: u.id,
      skill_id: f.skill_id,
      x: u.x,
      y: u.y,
      radius: f.radius,
      hits: hits.map((h) => h.id),
    });
    for (const v of hits) {
      queueDamage(state, source, v, `${f.skill_id}:fuse`, f.base_raw, f.physical, 1, c);
      if (f.slow) {
        state.pending_status.push({
          seq: state.event_seq,
          source_id: source.id,
          target_id: v.id,
          kind: "slow",
          category: "handicap",
          raw_duration: f.slow.duration_s,
          school: f.slow.school,
          slow: f.slow.pct,
          skill_id: `${f.skill_id}:fuse`,
        });
      }
    }
  }
}

/** Lowest hp/max_hp living non-decoy teammate of `holderId`, excluding the holder and `exceptId`. */
export function lowestHpAlly(state: MatchState, holderId: string, exceptId?: string): UnitState | undefined {
  const h = state.units.find((u) => u.id === holderId);
  if (!h) return undefined;
  return state.units
    .filter((u) => u.alive && u.team === h.team && u.id !== h.id && u.id !== exceptId && !isDecoyUnit(u))
    .sort((a, b) => a.hp / a.max_hp - b.hp / b.max_hp)[0];
}

export function applyPendingHealsShields(
  state: MatchState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  // Selfless Pact: each holder heal/shield is copied once (mirrors are added here, so no recursion).
  const mirrorAlly = (srcId: string, tgtId: string) => {
    const v = state.units.find((u) => u.id === srcId)?.card?.mirror_support;
    if (!v) return null;
    const ally = lowestHpAlly(state, srcId, tgtId);
    return ally ? { v, id: ally.id } : null;
  };
  const withMirrors = <T extends { source_id: string; target_id: string; raw: number }>(list: T[]): T[] =>
    list.flatMap((x) => {
      const m = mirrorAlly(x.source_id, x.target_id);
      return m ? [x, { ...x, target_id: m.id, raw: x.raw * m.v }] : [x];
    });
  const heals = withMirrors(state.pending_heals.slice().sort((a, b) => a.seq - b.seq));
  const shields = withMirrors(state.pending_shields.slice().sort((a, b) => a.seq - b.seq));
  state.pending_heals = [];
  state.pending_shields = [];

  for (const h of heals) {
    const src = state.units.find((u) => u.id === h.source_id);
    const tgt = state.units.find((u) => u.id === h.target_id);
    if (!src || !tgt || !tgt.alive) continue;
    const raw = h.raw;
    const scale = h.combat_mult ?? c.COMBAT_HEAL_SCALE;
    const r = applyHeal(raw, {
      now: state.t,
      last_damage_t: tgt.last_damage_t,
      last_dealt_t: tgt.last_dealt_t,
      combat_window_s: c.COMBAT_HEAL_WINDOW_S,
      combat_heal_scale: scale,
      heal_red: strongestHealRed(tgt.status),
    });
    tgt.hp = Math.min(tgt.max_hp, tgt.hp + r.applied);
    recordAssistCredit(tgt, src.id, state.t, "heal");
    emit("heal", {
      source_id: src.id,
      target_id: tgt.id,
      skill_id: h.skill_id,
      raw,
      applied: r.applied,
      combat_scaled: r.in_combat,
    });
    // Ysol Inner Peace: every ally Ysol heals also gains a short DR window.
    const innerPeace = applyInnerPeace(tgt, src, state.t);
    if (innerPeace > 0) {
      emit("dr_buff", {
        unit_id: tgt.id,
        source_id: src.id,
        skill_id: "Inner Peace",
        pct: innerPeace,
        duration_s: kitPassive(src.champ)?.inner_peace_dur_s ?? 2,
      });
    }
  }

  for (const s of shields) {
    const src = state.units.find((u) => u.id === s.source_id);
    const tgt = state.units.find((u) => u.id === s.target_id);
    if (!src || !tgt || !tgt.alive) continue;
    const r = addShield(tgt.status, s.raw, tgt.max_hp, c.SHIELD_CAP_FRAC, s.duration_s);
    recordAssistCredit(tgt, src.id, state.t, "shield");
    emit("shield_apply", {
      source_id: src.id,
      target_id: tgt.id,
      amount: s.raw,
      expires_at: state.t + s.duration_s,
      capped_to: r.capped_to,
    });
  }
}

export function applyPendingStatuses(
  state: MatchState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const list = state.pending_status.slice().sort((a, b) => a.seq - b.seq);
  state.pending_status = [];

  for (const p of list) {
    const src = state.units.find((u) => u.id === p.source_id);
    const tgt = state.units.find((u) => u.id === p.target_id);
    if (!src || !tgt || !tgt.alive) continue;
    if (isBanished(tgt.status) && p.kind !== "banish") continue;
    if (tgt.team !== src.team && inOwnSanctuary(tgt.team, tgt.x, tgt.y, c)) continue;

    const r = applyCc(tgt.status, {
      kind: p.kind,
      raw_duration: p.raw_duration,
      school: p.school,
      source_id: src.id,
      now: state.t,
      dr_window: c.DR_WINDOW_S,
      dr_factor: c.DR_FACTOR,
      dr_floor: c.DR_FLOOR,
      lock_budget: c.LOCK_BUDGET_S,
      lock_taper: c.LOCK_TAPER,
      slow: p.slow,
      petrify: p.petrify,
      hex_from: p.hex_from,
      leash_pair_id: p.leash_pair_id,
      leash_radius: p.leash_radius,
      leash_anchor_x: p.leash_anchor_x,
      leash_anchor_y: p.leash_anchor_y,
      leash_mirror_pct: p.leash_mirror_pct,
      heal_red: p.heal_red,
      shred_pct: p.shred_pct,
      shred_school: p.shred_school,
      reject_disables: isPhased(tgt, state.t),
    });
    if (r.rejected || r.applied_duration <= 0) continue;

    if (p.kind === "break") {
      tgt.status.break_until = Math.max(tgt.status.break_until, state.t + r.applied_duration);
      tgt.break_until = tgt.status.break_until;
    }

    recordAssistCredit(tgt, src.id, state.t, "cc");
    emit("status_apply", {
      source_id: src.id,
      target_id: tgt.id,
      kind: p.kind,
      category: p.category,
      raw_duration: p.raw_duration,
      applied_duration: r.applied_duration,
      dr_factor: r.dr_factor,
      lock_taper: r.lock_taper,
    });

    // Well-Fed: Lock/Bind on enemy → heal Tolle
    if (
      (p.category === "lock" || p.category === "bind") &&
      tgt.team !== src.team &&
      wellFedActive(src, state.t)
    ) {
      const raw = wellFedHealRaw(src);
      if (raw !== null) {
        state.pending_heals.push({
          seq: state.event_seq,
          source_id: src.id,
          target_id: src.id,
          skill_id: p.skill_id ?? "Well-Fed",
          raw,
          skip_skill_scale: true,
          combat_mult: wellFedCombatMult(src),
        });
      }
    }
  }

  // Apply Well-Fed heals queued above immediately (still phase 9, after CC)
  if (state.pending_heals.length) {
    applyPendingHealsShields(state, c, emit);
  }
}

export function runScriptedSkillshots(
  state: MatchState,
  rng: RngBank,
  c: Constants,
  opts: { source_id: UnitId; target_id: UnitId; count: number },
  emit: (type: string, payload: Record<string, unknown>) => void,
): { hits: number; bits: number[] } {
  const source = state.units.find((u) => u.id === opts.source_id)!;
  const target = state.units.find((u) => u.id === opts.target_id)!;
  let hits = 0;
  const bits: number[] = [];
  for (let i = 0; i < opts.count; i++) {
    const hit = rollSkillshotHit(
      rng,
      effAim(source.attrs.aim, source.mastery),
      target.attrs.reflexes,
      c,
      unitKeyFromId(source.id),
      isSkillshotDisabled(target.status),
    );
    bits.push(hit ? 1 : 0);
    if (hit) hits += 1;
    emit("skillshot_roll", {
      source_id: source.id,
      target_id: target.id,
      hit,
      skill_id: "lab_skillshot",
      i,
    });
    // S2 acceptance mastery test counts `hit` (S1 labs use skillshot_roll).
    if (hit) {
      emit("hit", {
        source_id: source.id,
        target_id: target.id,
        skill_id: "lab_skillshot",
        miss: false,
        raw: 0,
        mitigated: 0,
      });
    }
  }
  return { hits, bits };
}
