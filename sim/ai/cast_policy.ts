/**
 * §9.4.1 cast policy. One cast per tick, tiers P1 → P4s.
 * K-1 / K-2 / K-3 are not applied (no Kerrig damage cut, no skillshot
 * formula change, no Maelis number change).
 *
 * A test `table` override keeps the old Q→W→R stub evaluator so plumbing
 * fixtures stay stable. Production calls omit `table` and use CAST_POLICIES.
 */
import { abilityFor, isLeapSkill } from "../ability_mods.js";
import { CHAMPIONS } from "../../data/champions/defs.js";
import { KITS, type AbilityDef } from "../../data/champions/kits.js";
import { canCastSkill, isDashAbilityForUnit } from "../cast.js";
import { rMinLevel } from "../teamfight.js";
import { castReach, garrowBallastActive, insideOwnSaltField, isPhased, smokeBlocks } from "../wave2.js";
import type { Constants } from "../constants.js";
import { abilityBaseRaw } from "../formula.js";
import {
  circleHitsUnit,
  coneHitsUnit,
  lineHitsUnit,
  lineLengthUntilPillar,
} from "../geometry.js";
import { distPointToSegment } from "../geometry.js";
import { clipMove, inOwnSanctuary } from "../map.js";
import { hasMark } from "../marks.js";
import { dist as distPts, normalize } from "../math.js";
import { mit, skillScale } from "../stats.js";
import {
  isBanished,
  isGrounded,
  isLeashed,
  isLocked,
  isRooted,
  isTimeStopped,
  lockOwed,
  strongestSlow,
  type CcKind,
} from "../status.js";
import { activeSlotOrder } from "../strategy.js";
import type { MatchState, UnitId, UnitState } from "../types.js";
import {
  clamp,
  comboFollowS,
  diveSlack,
  effAim,
  effExecution,
  perceptionDelayS,
  reactionDelayS,
  rHoldA,
  rHoldHp,
  skillshotHitChance,
} from "./attributes.js";
import { commitThresholds, type CommitKind } from "./fight.js";
import { pickUnitTarget } from "./target.js";

export type SkillKey = "Q" | "W" | "R";

export type CastTier = "P1a" | "P1b" | "P1c" | "P1d" | "P2" | "P2c" | "P3" | "P4" | "P4s";

export type CastTargetKind =
  | "focus_enemy"
  | "nearest_enemy"
  | "self"
  | "lowest_hp_ally"
  | "peel_diver"
  | "none";

export interface SkillCastPolicy {
  enabled: boolean;
  target: CastTargetKind;
  prefer_cc_chain?: boolean;
  requires_mark?: "huntress" | "kerrig";
  execution_setup_min?: number;
  decision_min?: number;
  skillshot?: boolean;
}

export type KitCastPolicy = Partial<Record<SkillKey, SkillCastPolicy>>;

export interface PolicySkill {
  skill: SkillKey;
  /** Tiers this skill may fire. Anything else is a no-cast. */
  tiers: readonly CastTier[];
}

const TIERS: readonly CastTier[] = ["P1a", "P1b", "P1c", "P1d", "P2", "P2c", "P3", "P4", "P4s"];

/** Per-kit rows from §9.4.1.5. The evaluator only fires listed tiers. */
export const CAST_POLICIES: Readonly<Record<string, readonly PolicySkill[]>> = Object.freeze({
  huntress: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1d"] },
    { skill: "R", tiers: ["P2", "P4"] },
  ],
  maelis: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1d"] },
    { skill: "R", tiers: ["P2", "P4"] },
  ],
  isra: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1d"] },
    { skill: "R", tiers: ["P2", "P4"] },
  ],
  sedge: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1b", "P2c", "P3", "P4s"] },
    { skill: "R", tiers: ["P1b", "P1d", "P3", "P4"] },
  ],
  torun: [
    { skill: "Q", tiers: ["P1a", "P1b", "P2c", "P3", "P4s"] },
    { skill: "W", tiers: ["P1b", "P1c", "P1d", "P3"] },
    { skill: "R", tiers: ["P1a", "P1b", "P2c", "P3", "P4"] },
  ],
  tolle: [
    { skill: "Q", tiers: ["P1a", "P1b", "P2c", "P3", "P4s"] },
    { skill: "W", tiers: ["P1b", "P1c"] },
    { skill: "R", tiers: ["P2c", "P3", "P4"] },
  ],
  helvar: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1b", "P2c", "P3", "P4s"] },
    { skill: "R", tiers: ["P1b", "P4"] },
  ],
  calder: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1d"] },
    { skill: "R", tiers: ["P1b", "P1d", "P4"] },
  ],
  kerrig: [
    { skill: "Q", tiers: ["P2", "P3", "P4s"] },
    { skill: "W", tiers: ["P2", "P4"] },
    { skill: "R", tiers: ["P2", "P4"] },
  ],
  mirren: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1a", "P1b", "P2c", "P3", "P4s"] },
    { skill: "R", tiers: ["P1a", "P3", "P4"] },
  ],
  rhedan: [
    { skill: "Q", tiers: ["P2", "P4"] },
    // R7: Wake Hook is a rule-1 disable basic → P4s spill after 4 s.
    { skill: "W", tiers: ["P1b", "P3", "P4s"] },
    { skill: "R", tiers: ["P1a", "P2c", "P3", "P4"] },
  ],
  brannoch: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1a", "P1b", "P2c", "P3"] },
    { skill: "R", tiers: ["P1a", "P1b", "P2c", "P3", "P4"] },
  ],
  ysol: [
    { skill: "Q", tiers: ["P1a", "P1b", "P4", "P4s"] },
    { skill: "W", tiers: ["P1c"] },
    { skill: "R", tiers: ["P1a", "P1b", "P2c", "P3", "P4"] },
  ],
  saelo: [
    { skill: "Q", tiers: ["P1b", "P2", "P4"] },
    { skill: "W", tiers: ["P1b", "P1c", "P4"] },
    { skill: "R", tiers: ["P1a", "P1c", "P3", "P4"] },
  ],
  vashti: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P2", "P3", "P4"] },
    { skill: "R", tiers: ["P2", "P3", "P4"] },
  ],
  ivo: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P2", "P3"] },
    { skill: "R", tiers: ["P3"] },
  ],
  mott: [
    { skill: "Q", tiers: ["P2", "P3", "P4"] },
    { skill: "W", tiers: ["P2", "P4"] },
    { skill: "R", tiers: ["P1a", "P2", "P4"] },
  ],
  pell: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P2", "P4"] },
    { skill: "R", tiers: ["P2", "P4"] },
  ],
  hobb: [
    { skill: "Q", tiers: ["P1b", "P4"] },
    { skill: "W", tiers: ["P1b", "P3"] },
    { skill: "R", tiers: ["P1a", "P2", "P3"] },
  ],
  wenna: [
    { skill: "Q", tiers: ["P1b", "P2", "P4"] },
    { skill: "W", tiers: ["P1c", "P2"] },
    { skill: "R", tiers: ["P1b", "P1c", "P2"] },
  ],
  // ----- Wave 2 (proposal §4) -----
  ostra: [
    { skill: "W", tiers: ["P1b", "P1c", "P4"] },
    { skill: "Q", tiers: ["P1b", "P2", "P4"] },
    { skill: "R", tiers: ["P1b", "P1c", "P3", "P4"] },
  ],
  garrow: [
    { skill: "Q", tiers: ["P1b", "P2", "P4"] },
    { skill: "W", tiers: ["P1b", "P2", "P4"] },
    { skill: "R", tiers: ["P2", "P3", "P4"] },
  ],
  tarq: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1d", "P2", "P3"] },
    { skill: "R", tiers: ["P2", "P4"] },
  ],
  corvan: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P2", "P3", "P4"] },
    { skill: "R", tiers: ["P2", "P3", "P4"] },
  ],
  quill: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1b", "P2", "P4"] },
    { skill: "R", tiers: ["P1d", "P2", "P4"] },
  ],
  yarrow: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P1d"] },
    { skill: "R", tiers: ["P2", "P4"] },
  ],
  teodric: [
    { skill: "Q", tiers: ["P1b", "P2", "P4"] },
    { skill: "W", tiers: ["P1d", "P4"] },
    { skill: "R", tiers: ["P2", "P4"] },
  ],
  tavi: [
    { skill: "Q", tiers: ["P2", "P4"] },
    { skill: "W", tiers: ["P2", "P4"] },
    { skill: "R", tiers: ["P2", "P3", "P4"] },
  ],
  ves: [
    { skill: "Q", tiers: ["P1b", "P4"] },
    { skill: "W", tiers: ["P1c", "P3"] },
    { skill: "R", tiers: ["P1b", "P2", "P3", "P4"] },
  ],
  fenwick: [
    { skill: "Q", tiers: ["P1b", "P2", "P4"] },
    { skill: "W", tiers: ["P1b", "P1c", "P4"] },
    { skill: "R", tiers: ["P1c", "P3", "P4"] },
  ],
});

const SPILL: Readonly<Record<string, readonly SkillKey[]>> = {
  torun: ["Q"],
  tolle: ["Q"],
  sedge: ["W"],
  helvar: ["W"],
  kerrig: ["Q"],
  mirren: ["W"],
  rhedan: ["W"],
  brannoch: ["W"],
  ysol: ["Q"],
  vashti: ["Q"],
  mott: ["W"],
  pell: ["Q"],
  hobb: ["Q"],
  wenna: ["Q"],
  ostra: ["Q"],
  garrow: ["Q"],
  tarq: ["Q"],
  corvan: ["Q"],
  quill: ["Q"],
  yarrow: ["Q"],
  teodric: ["Q"],
  tavi: ["Q"],
  ves: ["Q"],
  fenwick: ["Q"],
};

const COS45 = 0.7071067811865476;
const SIN45 = 0.7071067811865476;

export interface CastMemory {
  applyAt: Record<string, number>;
  remAt: Record<string, number>;
  endedAt: Record<string, number>;
  hadDisable: Record<string, boolean>;
  /** Perceived cast_start notes. `lock` marks Lock-category CC (R7-4). */
  casts: Array<{
    t: number;
    caster: UnitId;
    skill: SkillKey;
    target: UnitId | null;
    disable: boolean;
    lock: boolean;
  }>;
  readySince: Record<string, number>;
  castSeen: Record<string, number>;
}

export function createCastMemory(): CastMemory {
  return {
    applyAt: {},
    remAt: {},
    endedAt: {},
    hadDisable: {},
    casts: [],
    readySince: {},
    castSeen: {},
  };
}

export type CastProposal = {
  skill: SkillKey;
  target_id: UnitId | null;
  tier?: CastTier;
  aim_x?: number;
  aim_y?: number;
};

export interface CastPolicyOpts {
  c: Constants;
  focusId: UnitId | null;
  peelDiverId?: UnitId | null;
  commit?: CommitKind;
  table?: Readonly<Record<string, KitCastPolicy>>;
  aTrue?: number;
  tactic?: "hold_the_pit" | "hunt" | "starve";
  fightIds?: readonly UnitId[];
  intentTarget?: Partial<Record<UnitId, UnitId | null>>;
  comboStyle?: "auto" | "hold_R";
  seenAt?: Partial<Record<string, number>>;
  ignorePerception?: boolean;
  memory?: CastMemory;
  peeling?: boolean;
  currentTarget?: UnitId | null;
  /** Mobile Retreat/Regroup: only P1 (§9.4.1.2 gate 4). */
  p1Only?: boolean;
  /**
   * Q5: the movement target the Unit Brain chose this tick. `undefined` keeps
   * the legacy independent pick; `null` means the brain named no target.
   * A hint outside this unit's perception still falls back to the perceived pool.
   */
  brainTargetId?: UnitId | null;
  /** Q1 trace: filled in with why a cast was proposed or rejected. */
  trace?: CastTrace;
}

export interface CastTrace {
  /** null when a proposal was returned; otherwise the outer reject reason. */
  reason: string | null;
  attempts?: Array<{ tier: CastTier; skill: SkillKey; ok: boolean }>;
  proposal?: { skill: SkillKey; tier?: CastTier; target_id: UnitId | null };
  /** Q5: how the cast target was resolved. */
  target_source?: "brain" | "brain_null" | "hint_not_perceived" | "legacy";
  brain_target?: UnitId | null;
  lock_target?: UnitId | null;
}

function d(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return distPts(a.x, a.y, b.x, b.y);
}

function abil(u: UnitState, skill: SkillKey): AbilityDef | null {
  return KITS[u.champ] ? abilityFor(u, skill) : null;
}

function ccOf(u: UnitState, skill: SkillKey): Array<{ kind: string; category: string }> {
  const ab = abil(u, skill);
  return (ab?.cc ?? []).map((c) => ({ kind: c.kind.toLowerCase(), category: c.category.toLowerCase() }));
}

function appliesLock(u: UnitState, skill: SkillKey): boolean {
  return ccOf(u, skill).some((c) => c.category === "lock");
}

function appliesBind(u: UnitState, skill: SkillKey): boolean {
  return ccOf(u, skill).some((c) => c.category === "bind");
}

function appliesDisable(u: UnitState, skill: SkillKey): boolean {
  return appliesLock(u, skill) || appliesBind(u, skill);
}

function hasPull(u: UnitState, skill: SkillKey): boolean {
  return (abil(u, skill)?.pull ?? 0) > 0;
}

function hasKnock(u: UnitState, skill: SkillKey): boolean {
  return (abil(u, skill)?.knockback ?? 0) > 0;
}

function hasTaunt(u: UnitState, skill: SkillKey): boolean {
  return ccOf(u, skill).some((c) => c.kind === "taunt");
}

function isInterruptibleCast(e: UnitState): boolean {
  if (!e.cast_skill || e.cast_left <= 1e-12) return false;
  if (e.cast_skill === "R") return true;
  return appliesDisable(e, e.cast_skill) || ccOf(e, e.cast_skill).some((c) => c.kind === "silence");
}

function isSpill(champ: string, skill: SkillKey): boolean {
  return (SPILL[champ] ?? []).includes(skill);
}

export function notePolicyCast(
  mem: CastMemory,
  u: UnitState,
  skill: SkillKey,
  target: UnitId | null,
  t: number,
): void {
  mem.casts.push({
    t,
    caster: u.id,
    skill,
    target,
    disable: appliesDisable(u, skill) || ccOf(u, skill).some((c) => c.kind === "silence"),
    lock: appliesLock(u, skill),
  });
  delete mem.readySince[`${u.id}|${skill}`];
  const cutoff = t - 8;
  mem.casts = mem.casts.filter((c) => c.t >= cutoff);
}

function perceivedBy(
  observer: UnitState,
  other: UnitState,
  now: number,
  seenAt: Partial<Record<string, number>> | undefined,
  ignore: boolean,
): boolean {
  if (ignore || !seenAt) return true;
  const t0 = seenAt[`${observer.id}>${other.id}`];
  if (t0 === undefined) return false;
  const wait = Math.max(perceptionDelayS(observer.attrs.decision), reactionDelayS(observer.attrs.reflexes));
  return now >= t0 + wait - 1e-9;
}

function unitInFightNow(
  u: UnitState,
  state: MatchState,
  c: Constants,
  fightIds: readonly UnitId[],
  seenAt: Partial<Record<string, number>> | undefined,
  ignore: boolean,
): boolean {
  if (fightIds.includes(u.id)) return true;
  for (const e of state.units) {
    if (!e.alive || e.team === u.team || isBanished(e.status)) continue;
    if (d(u, e) > 8 + 1e-9) continue;
    if (perceivedBy(u, e, state.t, seenAt, ignore)) return true;
  }
  return false;
}

/** Track disable apply times, enemy cast sightings, and spill clocks. */
export function observeCastMemory(
  state: MatchState,
  mem: CastMemory,
  c: Constants,
  fightIds: readonly UnitId[],
  seenAt: Partial<Record<string, number>>,
  ignore: boolean,
): void {
  const now = state.t;
  mem.casts = mem.casts.filter((x) => now - x.t <= 8);
  for (const u of state.units) {
    if (u.cast_left > 1e-12 && u.cast_skill) {
      const k = `${u.id}|${u.cast_seq}`;
      if (mem.castSeen[k] === undefined) mem.castSeen[k] = now;
    }
    let active = false;
    const live = new Set<string>();
    for (const e of u.status.effects) {
      if (e.category !== "lock" && e.category !== "bind") continue;
      if (e.remaining <= 1e-9) continue;
      active = true;
      const key = `${u.id}|${e.kind}`;
      live.add(key);
      if (mem.applyAt[key] === undefined || (mem.remAt[key] !== undefined && e.remaining > mem.remAt[key]! + 0.05)) {
        mem.applyAt[key] = now - c.DT;
      }
      mem.remAt[key] = e.remaining;
    }
    for (const key of Object.keys(mem.remAt)) {
      if (!key.startsWith(`${u.id}|`)) continue;
      if (!live.has(key)) {
        delete mem.remAt[key];
        delete mem.applyAt[key];
      }
    }
    if (mem.hadDisable[u.id] && !active) mem.endedAt[u.id] = now - c.DT;
    mem.hadDisable[u.id] = active;

    const inF = u.alive && unitInFightNow(u, state, c, fightIds, seenAt, ignore);
    for (const skill of ["Q", "W"] as const) {
      if (!isSpill(u.champ, skill)) continue;
      const cd = skill === "Q" ? u.cd_q : u.cd_w;
      const rk = `${u.id}|${skill}`;
      if (!inF || cd > 1e-9) delete mem.readySince[rk];
      else if (mem.readySince[rk] === undefined) mem.readySince[rk] = now;
    }
  }
}

interface Ctx {
  state: MatchState;
  u: UnitState;
  c: Constants;
  focusId: UnitId | null;
  peelDiverId: UnitId | null;
  commit: CommitKind;
  aTrue: number;
  tactic: "hold_the_pit" | "hunt" | "starve";
  fightIds: readonly UnitId[];
  intentTarget: Partial<Record<UnitId, UnitId | null>>;
  comboStyle?: "auto" | "hold_R";
  seenAt?: Partial<Record<string, number>>;
  ignorePerception: boolean;
  memory?: CastMemory;
  peeling: boolean;
  currentTarget: UnitId | null;
  p1Only: boolean;
  /** Skill currently being evaluated (set by evaluateFull; lets angle search stay R-only). */
  activeSkill?: SkillKey;
  ex: number;
  perceived: UnitState[];
  allies: UnitState[];
  T: UnitState | null;
  F: UnitState | null;
}

function cls(u: UnitState): string {
  return CHAMPIONS[u.champ]?.class ?? "Fighter";
}

function isCarry(u: UnitState): boolean {
  const c = cls(u);
  return c === "Marksman" || c === "Enchanter";
}

function isSquishy(u: UnitState): boolean {
  const c = cls(u);
  return c === "Marksman" || c === "Mage" || c === "Enchanter";
}

function isBackliner(u: UnitState): boolean {
  return isSquishy(u);
}

function legalEnemy(u: UnitState, e: UnitState, c: Constants): boolean {
  if (e.is_decoy || u.is_decoy) return false;
  return e.alive && e.team !== u.team && !isBanished(e.status) && !inOwnSanctuary(e.team, e.x, e.y, c);
}

function inRange(u: UnitState, e: { x: number; y: number }, range: number): boolean {
  return d(u, e) <= range + 1e-9;
}

function skillReady(u: UnitState, skill: SkillKey): boolean {
  if (!KITS[u.champ]) return false;
  // R level gate: canCastSkill (always called with this) owns it, so the
  // exp/teamfight-dynamics r_min_level override applies in one place.
  const cd = skill === "Q" ? u.cd_q : skill === "W" ? u.cd_w : u.cd_r;
  return cd <= 1e-9;
}

function leadTicks(u: UnitState, skill: SkillKey): number {
  const ab = abil(u, skill);
  if (!ab) return 99;
  return Math.ceil(ab.cast_s * 10 - 1e-9) + Math.ceil((ab.land_delay_s ?? 0) * 10 - 1e-9);
}

function chainErrTicks(ex: number): number {
  return Math.round(clamp(0.3 - 0.005 * (ex - 50), 0.1, 0.5) * 10);
}

function disableEffects(e: UnitState) {
  return e.status.effects.filter((x) => (x.category === "lock" || x.category === "bind") && x.remaining > 1e-9);
}

function disableRemaining(e: UnitState): number {
  let m = 0;
  for (const x of disableEffects(e)) if (x.remaining > m) m = x.remaining;
  return m;
}

function remTicks(seconds: number): number {
  return Math.max(0, Math.round(seconds * 10));
}

function inChainWindow(ctx: Ctx, target: UnitState, skill: SkillKey): boolean {
  const rem = disableRemaining(target);
  if (rem <= 1e-9) return false;
  const rt = remTicks(rem);
  return rt <= leadTicks(ctx.u, skill) + chainErrTicks(ctx.ex);
}

function wastesDisable(ctx: Ctx, target: UnitState, skill: SkillKey, tier: CastTier): boolean {
  if (!appliesDisable(ctx.u, skill)) return false;
  if (tier === "P1a") return false;
  if (tier === "P1b" && (hasTaunt(ctx.u, skill) || hasPull(ctx.u, skill) || hasKnock(ctx.u, skill))) {
    return false;
  }
  if (isTimeStopped(target.status)) return !inChainWindow(ctx, target, skill);
  const rem = disableRemaining(target);
  if (rem <= 1e-9) return false;
  return remTicks(rem) > leadTicks(ctx.u, skill) + chainErrTicks(ctx.ex);
}

function lastEnemy(ctx: Ctx): boolean {
  if (ctx.fightIds.length > 0) {
    let n = 0;
    for (const id of ctx.fightIds) {
      const e = ctx.state.units.find((x) => x.id === id);
      if (e && e.alive && e.team !== ctx.u.team) n += 1;
    }
    return n <= 1;
  }
  return ctx.perceived.length <= 1;
}

/** Seconds → whole ticks (match clock is tick/10). */
function tickOf(tSec: number): number {
  return Math.round(tSec * 10);
}

/**
 * R7-4 / rule 4: Lock count on one unit at decision time.
 * Applied Locks with apply tick > decision + lead − 50, plus perceived
 * allied in-flight Lock casts on that target (ally-targeted excluded).
 */
function countedLocksOn(ctx: Ctx, target: UnitState, skill: SkillKey): number {
  const cutoff = ctx.state.tick + leadTicks(ctx.u, skill) - 50;
  let n = 0;
  const w = target.status.dr.find((x) => x.category === "lock");
  for (const t of w?.apply_times ?? []) {
    if (tickOf(t) > cutoff) n += 1;
  }
  const react = reactionDelayS(ctx.u.attrs.reflexes);
  const now = ctx.state.t;
  for (const cast of ctx.memory?.casts ?? []) {
    if (!cast.lock || cast.target !== target.id) continue;
    if (now + 1e-9 < cast.t + react) continue;
    const caster = ctx.state.units.find((u) => u.id === cast.caster);
    if (!caster || caster.team !== ctx.u.team) continue;
    const tgt = cast.target ? ctx.state.units.find((u) => u.id === cast.target) : null;
    // Ally-targeted casts (Tolle W P1c) are not enemy Locks.
    if (tgt && tgt.team === caster.team) continue;
    const ab = abil(caster, cast.skill);
    const landAt = cast.t + (ab?.cast_s ?? 0) + (ab?.land_delay_s ?? 0);
    // Landed casts are already in apply_times; only count in-flight.
    if (landAt <= now + 1e-9) continue;
    if (tickOf(cast.t) > cutoff || tickOf(landAt) > cutoff) n += 1;
  }
  return n;
}

/** Body already at 2 counted Locks — excluded from nE ≥ 2 (R7-4). */
function lockCapFull(ctx: Ctx, target: UnitState, skill: SkillKey): boolean {
  if (lockOwed(target.status, ctx.state.t, ctx.c.LOCK_BUDGET_S) >= ctx.c.LOCK_BUDGET_S - 1e-9) return true;
  return countedLocksOn(ctx, target, skill) >= 2;
}

function lockCapBlocks(ctx: Ctx, target: UnitState, skill: SkillKey, tier: CastTier): boolean {
  if (!appliesLock(ctx.u, skill)) return false;
  if (tier === "P1a" || tier === "P1b" || lastEnemy(ctx)) return false;
  return lockCapFull(ctx, target, skill);
}

/** nE for Lock-row triggers: bodies already at 2 counted Locks do not count. */
function lockEligibleHits(ctx: Ctx, hits: UnitState[], skill: SkillKey): UnitState[] {
  if (!appliesLock(ctx.u, skill)) return hits;
  return hits.filter((h) => !lockCapFull(ctx, h, skill));
}

function spellwardBlocks(ctx: Ctx, target: UnitState, skill: SkillKey): boolean {
  if (ctx.state.t >= target.status.spellward_until - 1e-9) return false;
  const ab = abil(ctx.u, skill);
  if (!ab) return false;
  const magic = ab.school === "magic" || (ab.cc ?? []).some((c) => (c.school ?? ab.school) === "magic");
  return magic && (appliesDisable(ctx.u, skill) || ccOf(ctx.u, skill).length > 0);
}

function ccOk(ctx: Ctx, target: UnitState, skill: SkillKey, tier: CastTier): boolean {
  if (isBanished(target.status)) return false;
  if (spellwardBlocks(ctx, target, skill)) return false;
  if (lockCapBlocks(ctx, target, skill, tier)) return false;
  if (wastesDisable(ctx, target, skill, tier)) return false;
  return true;
}

function isX(ctx: Ctx, e: UnitState): boolean {
  if (disableRemaining(e) > 1e-9) return true;
  const ended = ctx.memory?.endedAt[e.id];
  return ended !== undefined && ctx.state.t - ended <= 0.5 + 1e-9;
}

function comboFollowTicks(ex: number): number {
  // Whole ticks: round(combo_follow_s × 10). +1e-9 avoids 0.15*10 float → 1.
  return Math.round(comboFollowS(ex) * 10 + 1e-9);
}

function comboReady(ctx: Ctx, target: UnitState): boolean {
  const now = ctx.state.t;
  const followTicks = comboFollowTicks(ctx.ex);
  const follow = followTicks / 10;
  const effects = disableEffects(target);
  let applyT = now;
  let expireT = now;
  let source = "";
  if (effects.length > 0) {
    let best = effects[0]!;
    for (const e of effects) if (e.remaining > best.remaining) best = e;
    const key = `${target.id}|${best.kind}`;
    applyT = ctx.memory?.applyAt[key] ?? now - ctx.c.DT;
    expireT = now + best.remaining;
    source = best.source_id;
  } else {
    const ended = ctx.memory?.endedAt[target.id];
    if (ended === undefined || now - ended > 0.5 + 1e-9) return false;
    applyT = ended;
    expireT = ended;
  }
  // §8.4 cash-the-window: eff_E ≥ 50 and disable would expire before follow.
  if (ctx.ex >= 50 && expireT <= applyT + follow + 1e-9) return now + 1e-9 >= applyT;
  // R7-1 own disable: apply tick + round(combo_follow_s × 10).
  let earliest = applyT + follow;
  if (source && source !== ctx.u.id) {
    // Ally disable: §9.4.1.3 P2 bound.
    const react = reactionDelayS(ctx.u.attrs.reflexes);
    const castT =
      [...(ctx.memory?.casts ?? [])].reverse().find((c) => c.caster === source && c.disable)?.t ?? applyT;
    earliest = Math.max(applyT, castT + react, applyT + follow);
  }
  return now + 1e-9 >= earliest;
}

function skillHasTier(champ: string, skill: SkillKey, tier: CastTier): boolean {
  return CAST_POLICIES[champ]?.find((r) => r.skill === skill)?.tiers.includes(tier) ?? false;
}

/**
 * R7-1: if T is X and the skill has a P2 row, P4 may not fire before the
 * P2 earliest tick — hold (P2 path logs tier P2 once ready).
 */
function p4BlockedByComboFollow(ctx: Ctx, skill: SkillKey, target: UnitState | null): boolean {
  if (!target || !skillHasTier(skill === "R" ? (ctx.u.stolen_r?.champ ?? ctx.u.champ) : ctx.u.champ, skill, "P2")) return false;
  return isX(ctx, target);
}

function incoming1s(u: UnitState, now: number): number {
  let s = 0;
  for (const e of u.recent_taken ?? []) {
    if (now - e.t <= 1 + 1e-9) s += e.hp;
  }
  return s;
}

function doomed(u: UnitState, now: number): boolean {
  const inc = incoming1s(u, now);
  if (inc <= 0) return false;
  return u.hp + u.status.shield_pool <= 1.5 * inc + 1e-9;
}

function threatWithin(ctx: Ctx, who: UnitState, r: number): boolean {
  for (const e of ctx.perceived) {
    const distE = d(who, e);
    if (distE > r + 1e-9) continue;
    const aimed = e.ai_target_id === who.id || ctx.intentTarget[e.id] === who.id;
    if (aimed) return true;
    if (e.stats.range <= 2 && distE <= 2 + 1e-9) return true;
  }
  return false;
}

function diveOn(ctx: Ctx, carry: UnitState): boolean {
  for (const e of ctx.perceived) {
    if (!(e.stats.range <= 2 || e.champ === "kerrig")) continue;
    if (d(e, carry) <= ctx.c.PEEL_DIVE_R + 1e-9) return true;
  }
  return false;
}

function inZone(u: { x: number; y: number }, c: Constants): boolean {
  return distPts(u.x, u.y, c.ZONE_CENTER[0]!, c.ZONE_CENTER[1]!) <= c.ZONE_RADIUS + 1e-9;
}

function distOwnPad(u: { x: number; team?: UnitState["team"] }, team: UnitState["team"], c: Constants): number {
  const xs = team === "blue" ? c.SANCTUARY_BLUE_X : c.SANCTUARY_RED_X;
  let best = Infinity;
  for (const tx of xs) {
    const dd = Math.abs(u.x - (tx + 0.5));
    if (dd < best) best = dd;
  }
  return best;
}

function movingTowardPad(e: UnitState, c: Constants): boolean {
  if (distOwnPad(e, e.team, c) > 2 + 1e-9) return false;
  const xs = e.team === "blue" ? c.SANCTUARY_BLUE_X : c.SANCTUARY_RED_X;
  let nearest = xs[0]! + 0.5;
  let best = Math.abs(e.x - nearest);
  for (const tx of xs) {
    const cx = tx + 0.5;
    const dd = Math.abs(e.x - cx);
    if (dd < best) {
      best = dd;
      nearest = cx;
    }
  }
  return (nearest - e.x) * e.vx > 0.02;
}

function predict(e: UnitState, delay: number): { x: number; y: number } {
  const held = isLocked(e.status) || isRooted(e.status) || isLeashed(e.status);
  if (held) return { x: e.x, y: e.y };
  return { x: e.x + e.vx * delay, y: e.y + e.vy * delay };
}

function landDelay(u: UnitState, skill: SkillKey): number {
  const ab = abil(u, skill);
  if (!ab) return 0;
  return ab.cast_s + (ab.land_delay_s ?? 0);
}

/**
 * Skills with a land delay (Isra Q/R, Tolle R) are only worth throwing where the delay will not
 * let the target walk out: disabled/bound for at least the delay, held in place (stationary / slowed),
 * or a point where 2+ enemies are bunched. Isra R and Tolle R already gate on a bunched, held set;
 * this extends the same rule to single-target land-delay skills.
 */
function landWindowOk(ctx: Ctx, skill: SkillKey, who: UnitState): boolean {
  const ab = abil(ctx.u, skill);
  if (!ab?.land_delay_s) return true;
  const delay = landDelay(ctx.u, skill);
  if (remTicks(disableRemaining(who)) >= Math.round(delay * 10)) return true;
  if (Math.hypot(who.vx, who.vy) < 0.05 || strongestSlow(who.status) >= 0.3 - 1e-9) return true;
  const p = predict(who, delay);
  const r = ab.radius ?? 0;
  return ctx.perceived.filter((e) => circleHitsUnit(p.x, p.y, r, predict(e, delay), ctx.c.BODY_RADIUS)).length >= 2;
}

/** Ally has a dash/leap skill off cooldown (a Tailwind boost carries into it). */
function leapReady(ctx: Ctx, a: UnitState): boolean {
  if (!KITS[a.champ]) return false;
  for (const sk of ["Q", "W", "R"] as const) {
    const ab = abilityFor(a, sk);
    if (!isLeapSkill(ab)) continue;
    const cd = sk === "Q" ? a.cd_q : sk === "W" ? a.cd_w : a.cd_r;
    if (cd > 1e-9) continue;
    if (sk === "R" && a.level < rMinLevel(ctx.state)) continue;
    return true;
  }
  return false;
}

function holdRBlocks(ctx: Ctx, target: UnitState): boolean {
  if (ctx.comboStyle !== "hold_R") return false;
  if (activeSlotOrder(ctx.state, ctx.u)?.ult === "open_fight") return false;
  const focus = ctx.F && ctx.F.team !== ctx.u.team ? ctx.F : target;
  const hp = focus.hp / Math.max(1, focus.max_hp);
  return ctx.aTrue < 0.55 - 1e-9 && hp > 0.4 - 1e-9;
}

function rHoldBlocks(ctx: Ctx, target: UnitState): boolean {
  // exp/teamfight-dynamics combo: never hold R off an enemy an ally has locked.
  if (ctx.state.config?.teamfight?.combo && disableRemaining(target) > 1e-9) return false;
  const hp = target.hp / Math.max(1, target.max_hp);
  return ctx.aTrue < rHoldA(ctx.ex) - 1e-9 && hp > rHoldHp(ctx.ex) - 1e-9;
}

function engageOk(ctx: Ctx, meleeGate: boolean): boolean {
  if (ctx.commit !== "engage") return false;
  if (!meleeGate) return true;
  const melee = ctx.u.stats.range <= 2 || cls(ctx.u) === "Assassin";
  if (!melee) return true;
  const own = ctx.state.zone?.owner === ctx.u.team;
  const th = commitThresholds(ctx.tactic, own);
  return ctx.aTrue + 1e-9 >= th.engage - diveSlack(ctx.u.attrs.positioning);
}

function openerClean(ctx: Ctx, t: UnitState): boolean {
  if (disableRemaining(t) > 1e-6) return false;
  for (const a of ctx.allies) {
    if (a.id === ctx.u.id) continue;
    if (a.cast_left <= 1e-9 || !a.cast_skill) continue;
    if (!appliesDisable(a, a.cast_skill) && a.cast_skill !== "R") continue;
    if (a.cast_target === t.id) return false;
  }
  return true;
}

function lineHits(ctx: Ctx, aim: { x: number; y: number }, skill: SkillKey): UnitState[] {
  const ab = abil(ctx.u, skill);
  if (!ab) return [];
  const n = normalize(aim.x - ctx.u.x, aim.y - ctx.u.y);
  if (n.len < 1e-12) return [];
  const full = ab.length ?? ab.range;
  const len = lineLengthUntilPillar(ctx.u.x, ctx.u.y, n.x, n.y, full, ctx.c);
  const hits: UnitState[] = [];
  for (const e of ctx.perceived) {
    if (lineHitsUnit(ctx.u, n.x, n.y, len, ab.width ?? 0.5, e, ctx.c.BODY_RADIUS)) hits.push(e);
  }
  return hits;
}

function firstOnLine(ctx: Ctx, aim: { x: number; y: number }, skill: SkillKey): UnitState | null {
  const hits = lineHits(ctx, aim, skill);
  const n = normalize(aim.x - ctx.u.x, aim.y - ctx.u.y);
  let best: UnitState | null = null;
  let along = Infinity;
  for (const e of hits) {
    const a = (e.x - ctx.u.x) * n.x + (e.y - ctx.u.y) * n.y;
    if (a < along - 1e-9 || (Math.abs(a - along) <= 1e-9 && (best === null || e.index < best.index))) {
      along = a;
      best = e;
    }
  }
  return best;
}

function coneHits(ctx: Ctx, aim: { x: number; y: number }, skill: SkillKey): UnitState[] {
  const ab = abil(ctx.u, skill);
  if (!ab) return [];
  const n = normalize(aim.x - ctx.u.x, aim.y - ctx.u.y);
  const nx = n.len < 1e-12 ? 1 : n.x;
  const ny = n.len < 1e-12 ? 0 : n.y;
  const hits: UnitState[] = [];
  for (const e of ctx.perceived) {
    if (coneHitsUnit(ctx.u, nx, ny, ab.range, ab.angle_deg ?? 60, e, ctx.c.BODY_RADIUS)) hits.push(e);
  }
  return hits;
}

function circleAt(ctx: Ctx, x: number, y: number, r: number, team: "enemy" | "ally", predicted = false): UnitState[] {
  const pool = team === "enemy" ? ctx.perceived : ctx.state.units.filter((a) => a.alive && a.team === ctx.u.team);
  const hits: UnitState[] = [];
  for (const e of pool) {
    if (team === "ally" && e.id === ctx.u.id) continue;
    if (isBanished(e.status)) continue;
    if (inOwnSanctuary(e.team, e.x, e.y, ctx.c)) continue;
    const pos = team === "enemy" && predicted ? predict(e, 0) : e;
    if (circleHitsUnit(x, y, r, pos, ctx.c.BODY_RADIUS)) hits.push(e);
  }
  return hits;
}

interface Pick {
  x: number;
  y: number;
  who: UnitState | null;
  n: number;
  hits: UnitState[];
  score: number;
}

function kCandidates(ctx: Ctx, primary: UnitState | null): UnitState[] {
  const pool = ctx.perceived.slice();
  const origin = primary ?? ctx.u;
  pool.sort((a, b) => {
    const da = d(a, origin);
    const db = d(b, origin);
    if (Math.abs(da - db) > 1e-9) return da - db;
    return a.index - b.index;
  });
  const K = clamp(1 + Math.floor((ctx.u.attrs.decision - 20) / 15), 1, 6);
  const cands = pool.slice(0, K);
  if (primary && !cands.some((c) => c.id === primary.id)) {
    cands[cands.length - 1] = primary;
  }
  return cands;
}

function choosePick(ctx: Ctx, picks: Pick[], skillshot: boolean, mustHit?: UnitState | null): Pick | null {
  const usable = mustHit ? picks.filter((p) => p.hits.some((h) => h.id === mustHit.id)) : picks.filter((p) => p.n > 0);
  if (usable.length === 0) return null;
  const maxN = Math.max(...usable.map((p) => p.score));
  const near = usable.filter((p) => Math.abs(p.score - maxN) <= 0.1 * Math.max(maxN, 1e-6) + 1e-9);
  const ranked = near.map((p) => {
    let s = p.score;
    if (skillshot && p.who && near.length > 1) {
      s *= skillshotHitChance(effAim(ctx.u.attrs, ctx.u.mastery, ctx.c), p.who.attrs.reflexes, ctx.c);
    }
    return { p, s };
  });
  ranked.sort((a, b) => {
    if (Math.abs(a.s - b.s) > 1e-9) return b.s - a.s;
    const aT = ctx.T && a.p.hits.some((h) => h.id === ctx.T!.id) ? 1 : 0;
    const bT = ctx.T && b.p.hits.some((h) => h.id === ctx.T!.id) ? 1 : 0;
    if (aT !== bT) return bT - aT;
    const aF = ctx.F && a.p.hits.some((h) => h.id === ctx.F!.id) ? 1 : 0;
    const bF = ctx.F && b.p.hits.some((h) => h.id === ctx.F!.id) ? 1 : 0;
    if (aF !== bF) return bF - aF;
    return (a.p.who?.index ?? 999) - (b.p.who?.index ?? 999);
  });
  return ranked[0]!.p;
}

function bestLine(ctx: Ctx, skill: SkillKey, must?: UnitState | null): Pick | null {
  const picks: Pick[] = [];
  for (const who of kCandidates(ctx, must ?? ctx.T)) {
    if (!inRange(ctx.u, who, abil(ctx.u, skill)?.range ?? 0)) continue;
    const hits = lineHits(ctx, who, skill);
    picks.push({ x: who.x, y: who.y, who, n: hits.length, hits, score: hits.length });
  }
  return choosePick(ctx, picks, true, must ?? null);
}

function bestCone(ctx: Ctx, skill: SkillKey, must?: UnitState | null): Pick | null {
  const picks: Pick[] = [];
  for (const who of kCandidates(ctx, must ?? ctx.T)) {
    if (!inRange(ctx.u, who, abil(ctx.u, skill)?.range ?? 0)) continue;
    const hits = coneHits(ctx, who, skill);
    picks.push({ x: who.x, y: who.y, who, n: hits.length, hits, score: hits.length });
  }
  return choosePick(ctx, picks, true, must ?? null);
}

function bestCircle(
  ctx: Ctx,
  range: number,
  radius: number,
  scoreOf?: (hits: UnitState[]) => number,
  predicted = false,
): Pick | null {
  const picks: Pick[] = [];
  const seenCentres = new Set<string>();
  const angleSearch =
    ctx.activeSkill === "R" && ctx.state.config?.teamfight?.ult_angle_search === true;
  const pushPick = (x: number, y: number, who: UnitState | null, requireHit: UnitState | null = null) => {
    if (!inRange(ctx.u, { x, y }, range)) return;
    const key = `${x.toFixed(3)},${y.toFixed(3)}`;
    if (seenCentres.has(key)) return;
    seenCentres.add(key);
    const hits = circleAt(ctx, x, y, radius, "enemy", false);
    if (requireHit && !hits.some((h) => h.id === requireHit.id)) return;
    // Angle search must not hand the caller a centre that friendlyOk will then
    // veto (two allies in the circle without commit-R) while missing the
    // enemy-centred aim that was castable before.
    if (angleSearch && circleAt(ctx, x, y, radius, "ally").length >= 2 && !commitR(ctx)) return;
    const score = scoreOf ? scoreOf(hits) : hits.length;
    picks.push({ x, y, who, n: hits.length, hits, score });
  };
  const cands = kCandidates(ctx, ctx.T).filter((who) => inRange(ctx.u, who, range));
  for (const who of cands) {
    const pos = predicted ? predict(who, 0) : who;
    pushPick(pos.x, pos.y, who);
  }
  // Angle search for ults: an enemy-centred circle is not always the best aim.
  // Also score pair midpoints and triple centroids, so a clump whose optimal
  // centre sits between bodies (two enemies ~2r apart, or a triangle) is found
  // instead of missing one. Scoped to R so Q/W targeting stays unchanged.
  if (angleSearch) {
    const pts = cands.map((who) => (predicted ? predict(who, 0) : who));
    // Keep the primary (movement/focus) target in the ult when it is reachable:
    // a wider angle must not trade away focus convergence for extra bodies.
    const anchor =
      ctx.T && cands.includes(ctx.T)
        ? ctx.T
        : ctx.F && cands.includes(ctx.F)
          ? ctx.F
          : null;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i]!;
        const b = pts[j]!;
        if (Math.hypot(a.x - b.x, a.y - b.y) > radius * 2 + 1e-9) continue;
        // Midpoint plus centres pulled toward each body (40%/60%) for asymmetric clumps.
        for (const t of [0.5, 0.4, 0.6]) {
          pushPick(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, anchor, anchor);
        }
      }
    }
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        for (let k = j + 1; k < pts.length; k++) {
          const a = pts[i]!;
          const b = pts[j]!;
          const cpt = pts[k]!;
          pushPick((a.x + b.x + cpt.x) / 3, (a.y + b.y + cpt.y) / 3, anchor, anchor);
        }
      }
    }
  }
  return choosePick(ctx, picks, true, null);
}

function prop(skill: SkillKey, tier: CastTier, target: UnitId | null, aim?: { x: number; y: number }): CastProposal {
  const p: CastProposal = { skill, target_id: target, tier };
  if (aim) {
    p.aim_x = aim.x;
    p.aim_y = aim.y;
  }
  return p;
}

function can(ctx: Ctx, skill: SkillKey): boolean {
  return skillReady(ctx.u, skill) && canCastSkill(ctx.u, skill, ctx.state, ctx.c);
}

function windupBlocks(u: UnitState): boolean {
  return u.auto_windup_left > 1e-12 && u.auto_windup_left <= 0.1 + 1e-9;
}

function skillOrder(u: UnitState, tier: CastTier): SkillKey[] {
  // Torun's W-first order is about his W; R decisions follow the stolen champion where it differs.
  if (u.champ === "torun" && tier === "P1b") return ["W", "Q", "R"];
  return ["Q", "W", "R"];
}

function peelPair(ctx: Ctx): { diver: UnitState; carry: UnitState } | null {
  if (ctx.peelDiverId) {
    const diver = ctx.state.units.find((x) => x.id === ctx.peelDiverId);
    if (diver && diver.alive && diver.team !== ctx.u.team) {
      let carry: UnitState | null = null;
      let best = Infinity;
      for (const a of ctx.allies) {
        if (!isCarry(a)) continue;
        const dd = d(diver, a);
        if (dd < best) {
          best = dd;
          carry = a;
        }
      }
      if (!carry) {
        for (const a of ctx.allies) {
          const dd = d(diver, a);
          if (dd < best) {
            best = dd;
            carry = a;
          }
        }
      }
      if (carry) return { diver, carry };
    }
  }
  let best: { diver: UnitState; carry: UnitState; dd: number } | null = null;
  for (const carry of ctx.allies) {
    if (!isCarry(carry) && carry.id !== ctx.u.id) continue;
    if (!isCarry(carry)) continue;
    for (const e of ctx.perceived) {
      if (!(e.stats.range <= 2 || e.champ === "kerrig")) continue;
      const dd = d(e, carry);
      if (dd > ctx.c.PEEL_DIVE_R + 1e-9) continue;
      if (!best || dd < best.dd || (Math.abs(dd - best.dd) < 1e-9 && e.index < best.diver.index)) {
        best = { diver: e, carry, dd };
      }
    }
  }
  return best ? { diver: best.diver, carry: best.carry } : null;
}

function chasingAllies(ctx: Ctx): UnitState[] {
  const out: UnitState[] = [];
  for (const e of ctx.perceived) {
    if (e.intent !== "Chase" && e.intent !== "Engage") continue;
    const tid = e.ai_target_id ?? ctx.intentTarget[e.id] ?? null;
    if (!tid) continue;
    const ally = ctx.state.units.find((a) => a.id === tid);
    if (!ally || ally.team !== ctx.u.team || !ally.alive) continue;
    if (d(e, ally) <= 4 + 1e-9) out.push(e);
  }
  return out;
}

function healAmt(u: UnitState, ab: AbilityDef): number {
  if (!ab.heal) return 0;
  return (ab.heal.base + ab.heal.pow * u.stats.pow) * skillScale(u.level);
}

function escapeAim(ctx: Ctx, tiles: number): { x: number; y: number } | null {
  if (isRooted(ctx.u.status) || isGrounded(ctx.u.status)) return null;
  let threat: UnitState | null = null;
  let best = Infinity;
  for (const e of ctx.perceived) {
    const dd = d(ctx.u, e);
    if (dd < best) {
      best = dd;
      threat = e;
    }
  }
  if (!threat) return null;
  const away = normalize(ctx.u.x - threat.x, ctx.u.y - threat.y);
  const dx = away.len < 1e-12 ? 1 : away.x;
  const dy = away.len < 1e-12 ? 0 : away.y;
  const angles = [
    { c: 1, s: 0 },
    { c: COS45, s: SIN45 },
    { c: COS45, s: -SIN45 },
    { c: 0, s: 1 },
    { c: 0, s: -1 },
  ];
  const startEnemy = best;
  const startSan = distOwnPad(ctx.u, ctx.u.team === "blue" ? "red" : "blue", ctx.c);
  for (const a of angles) {
    const rx = dx * a.c - dy * a.s;
    const ry = dx * a.s + dy * a.c;
    const x1 = ctx.u.x + rx * tiles;
    const y1 = ctx.u.y + ry * tiles;
    const clipped = clipMove(ctx.u.team, ctx.u.x, ctx.u.y, x1, y1, ctx.c);
    const travel = Math.hypot(clipped.x - ctx.u.x, clipped.y - ctx.u.y);
    if (travel < 1.5 - 1e-9) continue;
    let endEnemy = Infinity;
    for (const e of ctx.perceived) {
      const dd = distPts(clipped.x, clipped.y, e.x, e.y);
      if (dd < endEnemy) endEnemy = dd;
    }
    if (endEnemy < startEnemy - 1e-9) continue;
    const endSan = distOwnPad({ x: clipped.x }, ctx.u.team === "blue" ? "red" : "blue", ctx.c);
    if (endSan < startSan - 1e-9) continue;
    return { x: clipped.x, y: clipped.y };
  }
  return null;
}

function shapeWouldHit(caster: UnitState, skill: SkillKey, at: { x: number; y: number }, c: Constants): boolean {
  const ab = abil(caster, skill);
  if (!ab || !caster.cast_skill) return false;
  const aim = { x: caster.cast_aim_x, y: caster.cast_aim_y };
  const n = normalize(aim.x - caster.x, aim.y - caster.y);
  const nx = n.len < 1e-12 ? 1 : n.x;
  const ny = n.len < 1e-12 ? 0 : n.y;
  if (ab.shape === "line") {
    return lineHitsUnit(caster, nx, ny, ab.length ?? ab.range, ab.width ?? 0.5, at, c.BODY_RADIUS);
  }
  if (ab.shape === "cone" || ab.shape === "cone_target") {
    return coneHitsUnit(caster, nx, ny, ab.range, ab.angle_deg ?? 60, at, c.BODY_RADIUS);
  }
  if (ab.shape === "circle_point" || ab.shape === "circle_target" || ab.shape === "circle_self") {
    const cx = ab.shape === "circle_self" ? caster.x : aim.x;
    const cy = ab.shape === "circle_self" ? caster.y : aim.y;
    return circleHitsUnit(cx, cy, ab.radius ?? ab.range, at, c.BODY_RADIUS);
  }
  return caster.cast_target !== null && d(caster, at) <= ab.range;
}

function dashLeavesShape(ctx: Ctx, end: { x: number; y: number }): boolean {
  for (const e of ctx.perceived) {
    if (!isInterruptibleCast(e) || !e.cast_skill) continue;
    const nowHit = shapeWouldHit(e, e.cast_skill, ctx.u, ctx.c);
    const endHit = shapeWouldHit(e, e.cast_skill, end, ctx.c);
    if (nowHit && !endHit) return true;
  }
  return false;
}

function commitR(ctx: Ctx): boolean {
  if (ctx.commit !== "engage") return false;
  const own = ctx.state.zone?.owner === ctx.u.team;
  const th = commitThresholds(ctx.tactic, own);
  let n = 0;
  for (const id of ctx.fightIds) {
    const e = ctx.state.units.find((u) => u.id === id);
    if (e && e.alive && e.team !== ctx.u.team) n += 1;
  }
  return ctx.aTrue + 1e-9 >= th.engage + 0.1 && n >= 3;
}

/** R7-5: commit-R lifts only nA ≤ 1; nE ≥ 2 always holds. */
function friendlyOk(nE: number, nA: number, ctx: Ctx): boolean {
  if (nE < 2) return false;
  return nA <= 1 || commitR(ctx);
}

function fearSafe(ctx: Ctx, hits: UnitState[]): boolean {
  const backs = ctx.allies.filter((a) => isBackliner(a));
  if (backs.length === 0) return true;
  for (const e of hits) {
    let bl = backs[0]!;
    let best = d(e, bl);
    for (const b of backs) {
      const dd = d(e, b);
      if (dd < best) {
        best = dd;
        bl = b;
      }
    }
    const n = normalize(e.x - ctx.u.x, e.y - ctx.u.y);
    if (n.len < 1e-12) return false;
    const fx = e.x + n.x * e.stats.ms * 1.6;
    const fy = e.y + n.y * e.stats.ms * 1.6;
    const fleeD = distPts(fx, fy, bl.x, bl.y);
    if (fleeD < best - 1e-9) return false;
  }
  return true;
}

function estDamage(src: UnitState, tgt: UnitState, ab: AbilityDef): number {
  let raw = abilityBaseRaw(ab, src.stats.atk, src.stats.pow) * skillScale(src.level);
  if (ab.finisher) raw *= 1 + ab.finisher * (1 - tgt.hp / Math.max(1, tgt.max_hp));
  const resist = ab.school === "physical" ? tgt.stats.pres : tgt.stats.mres;
  return raw * mit(resist);
}

function followX(ctx: Ctx, range: number): UnitState | null {
  const xs = ctx.perceived.filter((e) => isX(ctx, e) && inRange(ctx.u, e, range) && comboReady(ctx, e));
  if (xs.length === 0) return null;
  xs.sort((a, b) => {
    const aT = ctx.T && a.id === ctx.T.id ? 0 : 1;
    const bT = ctx.T && b.id === ctx.T.id ? 0 : 1;
    if (aT !== bT) return aT - bT;
    const aF = ctx.F && a.id === ctx.F.id ? 0 : 1;
    const bF = ctx.F && b.id === ctx.F.id ? 0 : 1;
    if (aF !== bF) return aF - bF;
    return a.index - b.index;
  });
  return xs[0]!;
}

function spillTarget(ctx: Ctx, skill: SkillKey): UnitState | null {
  const t0 = ctx.memory?.readySince[`${ctx.u.id}|${skill}`];
  if (t0 === undefined || ctx.state.t - t0 < 4 - 1e-9) return null;
  const ab = abil(ctx.u, skill);
  if (!ab) return null;
  let best: UnitState | null = null;
  let bestN = -1;
  for (const e of ctx.perceived) {
    if (!inRange(ctx.u, e, ab.range)) continue;
    if (!ccOk(ctx, e, skill, "P4s")) continue;
    let n = 1;
    if (ab.shape === "line") n = lineHits(ctx, e, skill).length;
    else if (ab.shape === "cone" || ab.shape === "cone_target") n = coneHits(ctx, e, skill).length;
    else if (ab.radius) n = circleAt(ctx, e.x, e.y, ab.radius, "enemy").length;
    const better =
      n > bestN ||
      (n === bestN &&
        best &&
        ((ctx.T && e.id === ctx.T.id && best.id !== ctx.T.id) ||
          ((!ctx.T || best.id !== ctx.T.id) && e.index < best.index)));
    if (!best || better) {
      best = e;
      bestN = n;
    }
  }
  return best;
}

/**
 * R7-6 / R7-6b P1a interrupt gate (whole ticks):
 * lead_ticks < (cast_start_tick + ceil(cast_s×10)) − decision_tick.
 * Decision tick ≥ cast_start + ceil(mult × reaction_delay_s × 10 − 1e-9),
 * with mult = P1A_READ_MULT (0.5) for enemy **R** windups and 1.0 otherwise.
 * Non-P1a reactions keep the full delay (callers elsewhere).
 */
function interruptOf(ctx: Ctx, skill: SkillKey, maxRange: number): UnitState | null {
  let best: UnitState | null = null;
  const decisionTick = ctx.state.tick;
  const reactS = reactionDelayS(ctx.u.attrs.reflexes);
  const ourLead = leadTicks(ctx.u, skill);
  for (const e of ctx.perceived) {
    if (!isInterruptibleCast(e) || !e.cast_skill) continue;
    if (!inRange(ctx.u, e, maxRange)) continue;
    const enemyAb = abil(e, e.cast_skill);
    if (!enemyAb) continue;
    // Reconstruct cast_start from remaining windup (cast_left drifts with DT).
    const castStartT = ctx.state.t - (enemyAb.cast_s - e.cast_left);
    const castStartTick = tickOf(castStartT);
    const mult = e.cast_skill === "R" ? ctx.c.P1A_READ_MULT : 1;
    const gateTicks = Math.ceil(mult * reactS * 10 - 1e-9);
    if (decisionTick < castStartTick + gateTicks) continue;
    const castEndTick = castStartTick + Math.ceil(enemyAb.cast_s * 10 - 1e-9);
    const castLeftTicks = castEndTick - decisionTick;
    if (!(ourLead < castLeftTicks)) continue;
    if (!ccOk(ctx, e, skill, "P1a")) continue;
    const ab = abil(ctx.u, skill);
    if (!ab) continue;
    if (ab.shape === "line" && firstOnLine(ctx, e, skill)?.id !== e.id && ab.pierce === "first") continue;
    if (ab.shape === "cone" || ab.shape === "cone_target") {
      if (!coneHits(ctx, e, skill).some((h) => h.id === e.id)) continue;
    }
    if (!best || e.cast_left < best.cast_left - 1e-9 || (Math.abs(e.cast_left - best.cast_left) < 1e-9 && e.index < best.index)) {
      best = e;
    }
  }
  return best;
}

function zoneBreakHelvar(ctx: Ctx): boolean {
  // R7-10: needs published zone; every enemy occupant on the 2.2×9 line;
  // each clipped 2.2-tile knockback ends > ZONE_RADIUS from centre; logs P4.
  const z = ctx.state.zone;
  if (!z) return false;
  const enemy = ctx.u.team === "blue" ? "red" : "blue";
  const prog = enemy === "blue" ? z.progress_blue : z.progress_red;
  const ours = enemy === "blue" ? z.progress_red : z.progress_blue;
  const exclusive = z.owner === enemy || (z.owner == null && prog > 0 && ours <= 0);
  if (!exclusive) return false;
  const occ = (z.occupied ?? [])
    .map((id) => ctx.state.units.find((u) => u.id === id))
    .filter((e): e is UnitState => !!e && e.alive && e.team === enemy);
  if (occ.length < 1 || occ.length > 2) return false;
  const ab = abil(ctx.u, "R");
  if (!ab) return false;
  for (const e of occ) {
    if (!inRange(ctx.u, e, ab.range)) return false;
    if (!lineHits(ctx, e, "R").some((h) => h.id === e.id)) return false;
    const n = normalize(e.x - ctx.u.x, e.y - ctx.u.y);
    if (n.len < 1e-12) return false;
    const kb = ab.knockback ?? 2.2;
    const raw = { x: e.x + n.x * kb, y: e.y + n.y * kb };
    const clipped = clipMove(e.team, e.x, e.y, raw.x, raw.y, ctx.c);
    if (distPts(clipped.x, clipped.y, ctx.c.ZONE_CENTER[0]!, ctx.c.ZONE_CENTER[1]!) <= ctx.c.ZONE_RADIUS + 1e-9) {
      return false;
    }
  }
  return true;
}

function trySkill(ctx: Ctx, tier: CastTier, skill: SkillKey): CastProposal | null {
  // Spell Thief: the R slot follows the stolen champion's policy row and branches.
  const champ = skill === "R" ? (ctx.u.stolen_r?.champ ?? ctx.u.champ) : ctx.u.champ;
  const rows = CAST_POLICIES[champ];
  const row = rows?.find((r) => r.skill === skill);
  if (!row || !row.tiers.includes(tier)) return null;
  if (!can(ctx, skill)) return null;
  const ab = abil(ctx.u, skill);
  if (!ab) return null;
  if (ab.shape === "self_dash" && !ab.shield && !ab.heal && isRooted(ctx.u.status)) return null;
  if (isGrounded(ctx.u.status) && isDashAbilityForUnit(ctx.state, ctx.u, ab, ctx.c)) return null;

  const T = ctx.T;
  const pair = peelPair(ctx);

  // ----- Huntress / Maelis / Isra / shared damage lines handled per champ -----
  if (champ === "huntress" && skill === "Q") {
    if (tier === "P2") {
      const x = followX(ctx, 8);
      if (!x) return null;
      const hits = lineHits(ctx, x, "Q");
      if (!hits.some((h) => h.id === x.id)) return null;
      return prop("Q", "P2", x.id, { x: x.x, y: x.y });
    }
    if (tier === "P4") {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      const prefer = ctx.u.level >= 5 && ctx.u.cd_r <= 4 + 1e-9;
      let aimAt = T;
      if (prefer) {
        const marked = ctx.perceived.filter(
          (e) => hasMark(e.marks, "huntress", ctx.state.t) && inRange(ctx.u, e, 8),
        );
        if (marked.length > 0) {
          marked.sort((a, b) => {
            const aT = T && a.id === T.id ? 0 : 1;
            const bT = T && b.id === T.id ? 0 : 1;
            if (aT !== bT) return aT - bT;
            return a.index - b.index;
          });
          aimAt = marked[0]!;
        }
      }
      if (!aimAt || !inRange(ctx.u, aimAt, 8)) return null;
      const hits = lineHits(ctx, aimAt, "Q");
      if (!hits.some((h) => h.id === aimAt!.id)) return null;
      return prop("Q", "P4", aimAt.id, { x: aimAt.x, y: aimAt.y });
    }
  }

  if (champ === "huntress" && skill === "W" && tier === "P1d") {
    const trigger =
      (threatWithin(ctx, ctx.u, 2.5) && (ctx.u.hp / ctx.u.max_hp <= 0.5 + 1e-9 || doomed(ctx.u, ctx.state.t))) ||
      diveOn(ctx, ctx.u);
    if (!trigger) return null;
    const aim = escapeAim(ctx, ab.dash_tiles ?? 2);
    if (!aim) return null;
    return prop("W", "P1d", null, aim);
  }

  if (champ === "huntress" && skill === "R") {
    return markFinisher(ctx, tier, "huntress", 7.5, 2.6);
  }

  if (champ === "maelis" && skill === "Q") {
    if (tier === "P2") {
      const x = followX(ctx, 7.8);
      if (!x) return null;
      const pick = bestLine(ctx, "Q", x);
      if (!pick) return null;
      return prop("Q", "P2", x.id, { x: pick.x, y: pick.y });
    }
    if (tier === "P4" && T && inRange(ctx.u, T, 7.8)) {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      const pick = bestLine(ctx, "Q", T);
      if (!pick) return null;
      return prop("Q", "P4", T.id, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "maelis" && skill === "W" && tier === "P1d") {
    const aim = escapeAim(ctx, ab.dash_tiles ?? 2.5);
    const dodge = aim ? dashLeavesShape(ctx, aim) : false;
    const trigger =
      doomed(ctx.u, ctx.state.t) ||
      (threatWithin(ctx, ctx.u, 2.5) && ctx.u.hp / ctx.u.max_hp <= 0.6 + 1e-9) ||
      dodge;
    if (!trigger || !aim) return null;
    return prop("W", "P1d", null, aim);
  }

  if (champ === "maelis" && skill === "R") {
    if (holdRBlocks(ctx, T ?? ctx.u)) return null;
    if (tier === "P2") {
      const x = followX(ctx, 7.6);
      if (!x || x.hp / x.max_hp > 0.6 + 1e-9) return null;
      const pick = bestCircle(ctx, 7.6, 2.0, (hs) => hs.reduce((s, h) => s + (1 - h.hp / Math.max(1, h.max_hp)), 0));
      if (!pick || !pick.hits.some((h) => h.id === x.id)) {
        return prop("R", "P2", x.id, { x: x.x, y: x.y });
      }
      return prop("R", "P2", x.id, { x: pick.x, y: pick.y });
    }
    if (tier === "P4" && T && inRange(ctx.u, T, 7.6)) {
      const hpOk = T.hp / T.max_hp <= rHoldHp(ctx.ex) + 1e-9;
      const clump =
        ctx.commit === "engage" && ctx.aTrue + 1e-9 >= rHoldA(ctx.ex) && circleAt(ctx, T.x, T.y, 2, "enemy").length >= 2;
      if (!hpOk && !clump) return null;
      const pick = bestCircle(ctx, 7.6, 2.0, (hs) => hs.reduce((s, h) => s + (1 - h.hp / Math.max(1, h.max_hp)), 0));
      const aim = pick && pick.hits.some((h) => h.id === T.id) ? pick : { x: T.x, y: T.y };
      return prop("R", "P4", T.id, { x: aim.x, y: aim.y });
    }
  }

  if (champ === "isra" && skill === "Q") {
    const delay = landDelay(ctx.u, "Q");
    const bad = (e: UnitState) => movingTowardPad(e, ctx.c) || inOwnSanctuary(e.team, predict(e, delay).x, predict(e, delay).y, ctx.c);
    if (tier === "P2") {
      const x = followX(ctx, ab.range);
      if (!x || bad(x)) return null;
      if (remTicks(disableRemaining(x)) < 11) return null;
      const p = predict(x, delay);
      return prop("Q", "P2", x.id, p);
    }
    if (tier === "P4" && T && inRange(ctx.u, T, ab.range) && !bad(T)) {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      if (!landWindowOk(ctx, "Q", T)) return null;
      return prop("Q", "P4", T.id, predict(T, delay));
    }
  }

  if (champ === "isra" && skill === "W" && tier === "P1d") {
    // R7-9: spacing reset when a perceived enemy melee (range ≤ 2.0) is within
    // 1.5 tiles, any HP — still P1d (no P5). Else classic threat/HP escape.
    const meleeClose = ctx.perceived.some(
      (e) => e.stats.range <= 2 + 1e-9 && d(ctx.u, e) <= 1.5 + 1e-9,
    );
    const escapeHp =
      threatWithin(ctx, ctx.u, 3) &&
      (ctx.u.hp / ctx.u.max_hp <= 0.6 + 1e-9 || doomed(ctx.u, ctx.state.t));
    if (!meleeClose && !escapeHp) return null;
    const aim = escapeAim(ctx, ab.dash_tiles ?? 2.5);
    if (!aim) return null;
    return prop("W", "P1d", null, aim);
  }

  if (champ === "isra" && skill === "R") {
    const delay = landDelay(ctx.u, "R");
    const predHits = (aim: { x: number; y: number }) => {
      const hits: UnitState[] = [];
      for (const e of ctx.perceived) {
        if (movingTowardPad(e, ctx.c) && inOwnSanctuary(e.team, predict(e, delay).x, predict(e, delay).y, ctx.c)) continue;
        const p = predict(e, delay);
        if (inOwnSanctuary(e.team, p.x, p.y, ctx.c)) continue;
        if (circleHitsUnit(aim.x, aim.y, 3.4, p, ctx.c.BODY_RADIUS)) hits.push(e);
      }
      return hits;
    };
    if (tier === "P4" && holdRBlocks(ctx, T ?? ctx.u)) return null;
    if (tier === "P2") {
      const x = ctx.perceived.find(
        (e) => isX(ctx, e) && remTicks(disableRemaining(e)) >= 15 && comboReady(ctx, e),
      );
      if (!x) return null;
      const aim = predict(x, delay);
      if (!inRange(ctx.u, aim, ab.range)) return null;
      if (predHits(aim).length < 2) return null;
      return prop("R", "P2", x.id, aim);
    }
    if (tier === "P4") {
      const picks: Pick[] = [];
      for (const who of kCandidates(ctx, T)) {
        const aim = predict(who, delay);
        if (!inRange(ctx.u, aim, ab.range)) continue;
        const hits = predHits(aim);
        picks.push({ x: aim.x, y: aim.y, who, n: hits.length, hits, score: hits.length });
      }
      const pick = choosePick(ctx, picks, true, null);
      if (!pick || pick.n < 2) return null;
      if (rHoldBlocks(ctx, pick.who ?? T ?? ctx.u) && ctx.comboStyle !== "hold_R") return null;
      if (ctx.comboStyle === "hold_R" && holdRBlocks(ctx, pick.who ?? T ?? ctx.u)) return null;
      return prop("R", "P4", pick.who?.id ?? null, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "sedge" && skill === "Q") {
    if (tier === "P2") {
      const x = followX(ctx, 5.5);
      if (!x) return null;
      return prop("Q", "P2", x.id, { x: x.x, y: x.y });
    }
    if (tier === "P4" && T && inRange(ctx.u, T, 5.5)) {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      const pick = bestCircle(ctx, 5.5, 2.2);
      if (pick && pick.n >= 1) return prop("Q", "P4", pick.who?.id ?? T.id, { x: pick.x, y: pick.y });
      return prop("Q", "P4", T.id, { x: T.x, y: T.y });
    }
  }

  if (champ === "sedge" && skill === "W") {
    if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 6.5) && ccOk(ctx, pair.diver, "W", tier)) {
      const pick = bestLine(ctx, "W", pair.diver);
      if (pick && pick.hits.some((h) => h.id === pair.diver.id)) return prop("W", "P1b", pair.diver.id, { x: pick.x, y: pick.y });
    }
    if (tier === "P2c") {
      const x = ctx.perceived.find((e) => inRange(ctx.u, e, 6.5) && inChainWindow(ctx, e, "W") && ccOk(ctx, e, "W", tier));
      if (!x) return null;
      return prop("W", "P2c", x.id, { x: x.x, y: x.y });
    }
    if (tier === "P3" && ctx.F && engageOk(ctx, false) && openerClean(ctx, ctx.F) && inRange(ctx.u, ctx.F, 6.5)) {
      if (!ccOk(ctx, ctx.F, "W", tier)) return null;
      return prop("W", "P3", ctx.F.id, { x: ctx.F.x, y: ctx.F.y });
    }
    if (tier === "P4s") {
      const e = spillTarget(ctx, "W");
      if (!e) return null;
      return prop("W", "P4s", e.id, { x: e.x, y: e.y });
    }
  }

  if (champ === "sedge" && skill === "R") {
    if ((tier === "P1b" || tier === "P1d") && chasingAllies(ctx).length >= 2) {
      if (tier === "P1b" && !ctx.peeling && !ctx.peelDiverId) return null;
      if (tier === "P1d" && (ctx.peeling || ctx.peelDiverId)) return null;
      const pick = bestCircle(ctx, 11, 3.8);
      if (!pick) return null;
      const anchor = pick.who ?? ctx.F ?? ctx.T;
      if (anchor && !ccOk(ctx, anchor, "R", tier)) return null;
      const nA = circleAt(ctx, pick.x, pick.y, 3.8, "ally").length;
      if (nA > 1) return null;
      return prop("R", tier, pick.who?.id ?? null, { x: pick.x, y: pick.y });
    }
    if (tier === "P3" || tier === "P4") {
      const pick = bestCircle(ctx, 11, 3.8);
      if (!pick) return null;
      const anchor = pick.who ?? ctx.F ?? ctx.T;
      if (anchor && !ccOk(ctx, anchor, "R", tier)) return null;
      const nE = lockEligibleHits(ctx, pick.hits, "R").length;
      const nA = circleAt(ctx, pick.x, pick.y, 3.8, "ally").length;
      if (!friendlyOk(nE, nA, ctx)) return null;
      if (tier === "P3" && !engageOk(ctx, false)) return null;
      return prop("R", tier, pick.who?.id ?? null, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "torun" && skill === "Q") {
    if (tier === "P1a") {
      const e = interruptOf(ctx, "Q", 2.2);
      if (e) return prop("Q", "P1a", e.id);
    }
    if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 2.2) && ccOk(ctx, pair.diver, "Q", tier)) {
      return prop("Q", "P1b", pair.diver.id);
    }
    if (tier === "P2c") {
      const x = ctx.perceived.find((e) => inRange(ctx.u, e, 2.2) && inChainWindow(ctx, e, "Q") && ccOk(ctx, e, "Q", tier));
      if (x) return prop("Q", "P2c", x.id);
    }
    if (tier === "P3" && ctx.F && engageOk(ctx, true) && openerClean(ctx, ctx.F) && inRange(ctx.u, ctx.F, 2.2) && ccOk(ctx, ctx.F, "Q", tier)) {
      return prop("Q", "P3", ctx.F.id);
    }
    if (tier === "P4s") {
      const e = spillTarget(ctx, "Q");
      if (e) return prop("Q", "P4s", e.id);
    }
  }

  if (champ === "torun" && skill === "W") {
    if (tier === "P1b" && pair && d(pair.diver, pair.carry) <= 1.2 + 1e-9 && inRange(ctx.u, pair.carry, 6)) {
      return prop("W", "P1b", pair.carry.id, { x: pair.carry.x, y: pair.carry.y });
    }
    if (tier === "P1c") {
      const ally = ctx.allies
        .filter((a) => doomed(a, ctx.state.t) && inRange(ctx.u, a, 6))
        .sort((a, b) => a.hp / a.max_hp - b.hp / b.max_hp || a.index - b.index)[0];
      if (ally) return prop("W", "P1c", ally.id, { x: ally.x, y: ally.y });
    }
    if (tier === "P3" && ctx.commit === "engage") {
      let best: UnitState | null = null;
      let bestN = 0;
      for (const a of ctx.allies) {
        if (!inRange(ctx.u, a, 6)) continue;
        const n = ctx.allies.filter((o) => d(o, a) <= 1.2 + 1e-9).length;
        const enemyNear = ctx.perceived.some((e) => d(e, a) <= 4 + 1e-9);
        if (n >= 2 && enemyNear && (n > bestN || (n === bestN && best && a.index < best.index))) {
          best = a;
          bestN = n;
        }
      }
      if (best) return prop("W", "P3", best.id, { x: best.x, y: best.y });
    }
    if (tier === "P1d" && ctx.u.hp / ctx.u.max_hp <= 0.5 + 1e-9 && threatWithin(ctx, ctx.u, 3)) {
      return prop("W", "P1d", ctx.u.id, { x: ctx.u.x, y: ctx.u.y });
    }
  }

  if (champ === "torun" && skill === "R") {
    if (tier === "P1a") {
      const e = interruptOf(ctx, "R", 6);
      if (e) return prop("R", "P1a", e.id, { x: e.x, y: e.y });
    }
    if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 6)) {
      const hits = circleAt(ctx, pair.diver.x, pair.diver.y, 3.2, "enemy");
      if (hits.some((h) => h.id === pair.diver.id)) return prop("R", "P1b", pair.diver.id, { x: pair.diver.x, y: pair.diver.y });
    }
    if (tier === "P2c") {
      const x = ctx.perceived.find((e) => inRange(ctx.u, e, 6) && inChainWindow(ctx, e, "R") && ccOk(ctx, e, "R", tier));
      if (x) return prop("R", "P2c", x.id, { x: x.x, y: x.y });
    }
    if (tier === "P3" || tier === "P4") {
      if (tier === "P3" && !engageOk(ctx, true)) return null;
      const pick = bestCircle(ctx, 6, 3.2);
      if (!pick) return null;
      const anchor = pick.who ?? ctx.F ?? ctx.T;
      if (anchor && !ccOk(ctx, anchor, "R", tier)) return null;
      if (lockEligibleHits(ctx, pick.hits, "R").length >= 2) {
        return prop("R", tier, pick.who?.id ?? null, { x: pick.x, y: pick.y });
      }
    }
  }

  if (champ === "tolle" && skill === "Q") {
    if (tier === "P1a") {
      const e = interruptOf(ctx, "Q", 2.2);
      if (e) return prop("Q", "P1a", e.id);
    }
    if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 2.2) && ccOk(ctx, pair.diver, "Q", tier)) {
      return prop("Q", "P1b", pair.diver.id);
    }
    if (tier === "P2c") {
      const x = ctx.perceived.find((e) => inRange(ctx.u, e, 2.2) && inChainWindow(ctx, e, "Q") && ccOk(ctx, e, "Q", tier));
      if (x) return prop("Q", "P2c", x.id);
    }
    if (tier === "P3" && ctx.F && engageOk(ctx, true) && openerClean(ctx, ctx.F) && inRange(ctx.u, ctx.F, 2.2) && ccOk(ctx, ctx.F, "Q", tier)) {
      return prop("Q", "P3", ctx.F.id);
    }
    if (tier === "P4s") {
      const e = spillTarget(ctx, "Q");
      if (e) return prop("Q", "P4s", e.id);
    }
  }

  if (champ === "tolle" && skill === "W") {
    if (tier === "P1c") {
      const intentsOn = (a: UnitState) =>
        ctx.perceived.filter((e) => e.ai_target_id === a.id || ctx.intentTarget[e.id] === a.id).length;
      const ally = ctx.allies
        .filter(
          (a) =>
            a.id !== ctx.u.id &&
            (isCarry(a) || cls(a) === "Tank") &&
            doomed(a, ctx.state.t) &&
            intentsOn(a) >= 2 &&
            inRange(ctx.u, a, 6),
        )
        .sort((a, b) => a.index - b.index)[0];
      if (ally) return prop("W", "P1c", ally.id);
    }
    if (tier === "P1b" && pair && ctx.aTrue < 0.62 - 1e-9 && inRange(ctx.u, pair.diver, 6)) {
      if (tolleBanOk(ctx, pair.diver) && ccOk(ctx, pair.diver, "W", tier)) {
        return prop("W", "P1b", pair.diver.id);
      }
    }
  }

  if (champ === "tolle" && skill === "R") {
    const delay = landDelay(ctx.u, "R");
    const counts = (e: UnitState) => {
      const slow = strongestSlow(e.status);
      const disabled = disableRemaining(e) > 1e-9;
      const stationary = Math.hypot(e.vx, e.vy) < 0.05 || disabled;
      const holdOcc = ctx.tactic === "hold_the_pit" && inZone(e, ctx.c);
      return stationary || disabled || slow >= 0.3 - 1e-9 || holdOcc;
    };
    if (tier === "P2c") {
      const x = ctx.perceived.find((e) => {
        if (!isLocked(e.status)) return false;
        const lock = e.status.effects.find((f) => f.category === "lock" && f.remaining > 1e-9);
        if (!lock || remTicks(lock.remaining) < 12) return false;
        return inChainWindow(ctx, e, "R") && ccOk(ctx, e, "R", tier);
      });
      if (!x) return null;
      const p = predict(x, delay);
      if (!inRange(ctx.u, p, 7)) return null;
      if (inOwnSanctuary(x.team, p.x, p.y, ctx.c)) return null;
      return prop("R", "P2c", x.id, p);
    }
    if (tier === "P3" || tier === "P4") {
      if (tier === "P3" && !engageOk(ctx, true)) return null;
      let best: { e: UnitState; p: { x: number; y: number }; n: number } | null = null;
      for (const who of kCandidates(ctx, T)) {
        if (!ccOk(ctx, who, "R", tier)) continue;
        const p = predict(who, delay);
        if (!inRange(ctx.u, p, 7)) continue;
        if (inOwnSanctuary(who.team, p.x, p.y, ctx.c)) continue;
        const hits: UnitState[] = [];
        for (const e of ctx.perceived) {
          if (!counts(e)) continue;
          const ep = predict(e, delay);
          if (circleHitsUnit(p.x, p.y, 3.4, ep, ctx.c.BODY_RADIUS)) hits.push(e);
        }
        const n = lockEligibleHits(ctx, hits, "R").length;
        if (!best || n > best.n || (n === best.n && who.index < best.e.index)) best = { e: who, p, n };
      }
      if (best && best.n >= 2) return prop("R", tier, best.e.id, best.p);
    }
  }

  if (champ === "helvar" && skill === "Q") {
    if (tier === "P2") {
      const x = followX(ctx, 8);
      if (!x) return null;
      const pick = bestLine(ctx, "Q", x);
      if (!pick) return null;
      return prop("Q", "P2", x.id, { x: pick.x, y: pick.y });
    }
    if (tier === "P4" && T && inRange(ctx.u, T, 8)) {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      const pick = bestLine(ctx, "Q", T);
      if (!pick) return null;
      return prop("Q", "P4", T.id, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "helvar" && skill === "W") {
    if (tier === "P1b") {
      const diver = pair?.diver;
      if (diver && d(ctx.u, diver) <= 8 + 1e-9 && inRange(ctx.u, diver, 8.5) && ccOk(ctx, diver, "W", tier)) {
        return prop("W", "P1b", diver.id, { x: diver.x, y: diver.y });
      }
    }
    if (tier === "P2c") {
      const x = ctx.perceived.find((e) => inRange(ctx.u, e, 8.5) && inChainWindow(ctx, e, "W") && ccOk(ctx, e, "W", tier));
      if (x) return prop("W", "P2c", x.id, { x: x.x, y: x.y });
    }
    if (tier === "P3" && engageOk(ctx, false)) {
      const focus = ctx.F;
      const pick = bestLine(ctx, "W", focus);
      if (pick && (pick.n >= 2 || (focus && pick.hits.some((h) => h.id === focus.id) && openerClean(ctx, focus)))) {
        const who = pick.who ?? focus;
        if (who && ccOk(ctx, who, "W", tier) && (pick.n >= 2 || openerClean(ctx, who))) {
          return prop("W", "P3", who.id, { x: pick.x, y: pick.y });
        }
      }
    }
    if (tier === "P4s") {
      const e = spillTarget(ctx, "W");
      if (e) return prop("W", "P4s", e.id, { x: e.x, y: e.y });
    }
  }

  if (champ === "helvar" && skill === "R") {
    if (tier === "P1b" && pair) {
      const n = normalize(pair.diver.x - ctx.u.x, pair.diver.y - ctx.u.y);
      if (n.len > 1e-12 && inRange(ctx.u, pair.diver, 9) && lineHits(ctx, pair.diver, "R").some((h) => h.id === pair.diver.id)) {
        const x = pair.diver.x + n.x * 2.2;
        const y = pair.diver.y + n.y * 2.2;
        const nowD = d(pair.diver, pair.carry);
        const nextD = distPts(x, y, pair.carry.x, pair.carry.y);
        if (nextD + 1e-9 >= 2 && nextD > nowD + 1e-6) return prop("R", "P1b", pair.diver.id, { x: pair.diver.x, y: pair.diver.y });
      }
    }
    if (tier === "P4") {
      if (zoneBreakHelvar(ctx) && !holdRBlocks(ctx, T ?? ctx.u)) {
        const occ = (ctx.state.zone?.occupied ?? [])
          .map((id) => ctx.state.units.find((u) => u.id === id))
          .find((e) => e && e.team !== ctx.u.team && e.alive);
        if (occ) return prop("R", "P4", occ.id, { x: occ.x, y: occ.y });
      }
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const pick = bestLine(ctx, "R", T);
      if (!pick || pick.n < 2) return null;
      const who = pick.who ?? T;
      if (who && rHoldBlocks(ctx, who)) return null;
      return prop("R", "P4", who?.id ?? null, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "calder" && skill === "Q") {
    if (tier === "P2") {
      const x = followX(ctx, 6.4);
      if (!x) return null;
      const pick = bestCone(ctx, "Q", x);
      if (!pick) return null;
      return prop("Q", "P2", x.id, { x: pick.x, y: pick.y });
    }
    if (tier === "P4" && T && inRange(ctx.u, T, 6.4)) {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      const pick = bestCone(ctx, "Q", T);
      if (!pick) return null;
      return prop("Q", "P4", T.id, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "calder" && skill === "W" && tier === "P1d") {
    const hp = ctx.u.hp / ctx.u.max_hp;
    const retreating = ctx.p1Only || ctx.commit === "disengage" || ctx.u.intent === "Retreat" || ctx.u.intent === "Regroup";
    const inF = unitInFightNow(ctx.u, ctx.state, ctx.c, ctx.fightIds, ctx.seenAt, ctx.ignorePerception);
    const worth = ctx.u.max_hp - ctx.u.hp + 1e-9 >= 0.75 * healAmt(ctx.u, ab);
    if (doomed(ctx.u, ctx.state.t) || (hp <= 0.6 + 1e-9 && (inF || retreating) && worth)) {
      return prop("W", "P1d", ctx.u.id);
    }
  }

  if (champ === "calder" && skill === "R") {
    if (tier === "P1b" || tier === "P1d") {
      if (tier === "P1b" && !ctx.peeling && !ctx.peelDiverId && !pair) return null;
      if (tier === "P1d" && (ctx.peeling || ctx.peelDiverId)) return null;
      const chasers = chasingAllies(ctx);
      if (chasers.length < 1) return null;
      const who = chasers[0]!;
      if (!inRange(ctx.u, who, 7)) return null;
      const hits = circleAt(ctx, who.x, who.y, 3, "enemy");
      if (!fearSafe(ctx, hits)) return null;
      if (!ccOk(ctx, who, "R", tier)) return null;
      return prop("R", tier, who.id, { x: who.x, y: who.y });
    }
    if (tier === "P4") {
      const picks: Pick[] = [];
      for (const who of kCandidates(ctx, T)) {
        if (!inZone(who, ctx.c) || !inRange(ctx.u, who, 7)) continue;
        if (!ccOk(ctx, who, "R", tier)) continue;
        const hits = circleAt(ctx, who.x, who.y, 3, "enemy").filter((e) => inZone(e, ctx.c));
        const nE = lockEligibleHits(ctx, hits, "R").length;
        picks.push({ x: who.x, y: who.y, who, n: nE, hits, score: nE });
      }
      const pick = choosePick(ctx, picks, true, null);
      if (!pick || pick.n < 2) return null;
      if (!fearSafe(ctx, pick.hits)) return null;
      return prop("R", "P4", pick.who?.id ?? null, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "kerrig" && skill === "Q") {
    const hookOk = (e: UnitState) =>
      inRange(ctx.u, e, 6.5) && firstOnLine(ctx, e, "Q")?.id === e.id && ccOk(ctx, e, "Q", tier);
    /** R7-8: isolated = no perceived living non-banished ally of target within 4.0. */
    const isolated = (e: UnitState) => {
      for (const a of ctx.state.units) {
        if (!a.alive || a.team !== e.team || a.id === e.id || isBanished(a.status)) continue;
        if (!perceivedBy(ctx.u, a, ctx.state.t, ctx.seenAt, ctx.ignorePerception)) continue;
        if (d(e, a) <= 4 + 1e-9) return false;
      }
      return true;
    };
    if (tier === "P2") {
      const x = followX(ctx, 6.5);
      if (x && hookOk(x)) return prop("Q", "P2", x.id, { x: x.x, y: x.y });
    }
    if (tier === "P3") {
      const engage = engageOk(ctx, true);
      // R7-8: under Hunt, also outside a Fight Call on an isolated squishy.
      const huntIso = ctx.tactic === "hunt" && ctx.commit !== "engage";
      if (engage || huntIso) {
        const pool = ctx.perceived.filter((e) => {
          if (!isSquishy(e) || !hookOk(e) || !openerClean(ctx, e)) return false;
          if (engage) return true;
          return isolated(e);
        });
        pool.sort((a, b) => {
          const aF = ctx.F && a.id === ctx.F.id ? 0 : 1;
          const bF = ctx.F && b.id === ctx.F.id ? 0 : 1;
          if (aF !== bF) return aF - bF;
          const ah = a.hp / a.max_hp;
          const bh = b.hp / b.max_hp;
          if (Math.abs(ah - bh) > 1e-9) return ah - bh;
          return a.index - b.index;
        });
        const e = pool[0];
        if (e) return prop("Q", "P3", e.id, { x: e.x, y: e.y });
      }
    }
    if (tier === "P4s") {
      const e = spillTarget(ctx, "Q");
      if (e && firstOnLine(ctx, e, "Q")?.id === e.id) return prop("Q", "P4s", e.id, { x: e.x, y: e.y });
    }
  }

  if (champ === "kerrig" && skill === "W") {
    const ownSetup = (e: UnitState) =>
      hasMark(e.marks, "kerrig", ctx.state.t) ||
      e.status.effects.some((f) => f.kind === "leash" && f.source_id === ctx.u.id && f.remaining > 1e-9);
    if (tier === "P2") {
      // Prefer own Q mark/leash target within 1.8 after combo_follow.
      const marked = ctx.perceived.filter((e) => ownSetup(e) && inRange(ctx.u, e, 1.8) && comboReady(ctx, e));
      if (marked.length > 0) {
        marked.sort((a, b) => d(ctx.u, a) - d(ctx.u, b) || a.index - b.index);
        return prop("W", "P2", marked[0]!.id);
      }
      const x = followX(ctx, 1.8);
      if (x) return prop("W", "P2", x.id);
    }
    if (tier === "P4") {
      // Prefer T in 1.8; else own mark/leash in range; else nearest perceived in 1.8.
      let aim: UnitState | null = T && inRange(ctx.u, T, 1.8) ? T : null;
      if (!aim) {
        const marked = ctx.perceived.filter((e) => ownSetup(e) && inRange(ctx.u, e, 1.8));
        marked.sort((a, b) => d(ctx.u, a) - d(ctx.u, b) || a.index - b.index);
        aim = marked[0] ?? null;
      }
      if (!aim) {
        const near = ctx.perceived.filter((e) => inRange(ctx.u, e, 1.8));
        near.sort((a, b) => d(ctx.u, a) - d(ctx.u, b) || a.index - b.index);
        aim = near[0] ?? null;
      }
      if (!aim) return null;
      if (p4BlockedByComboFollow(ctx, "W", aim)) return null;
      return prop("W", "P4", aim.id);
    }
  }

  if (champ === "kerrig" && skill === "R") {
    return markFinisher(ctx, tier, "kerrig", 5.5, 0);
  }

  if (champ === "mirren" && skill === "Q") {
    if (tier === "P2") {
      const x = followX(ctx, 6);
      if (x) return prop("Q", "P2", x.id);
    }
    if (tier === "P4" && T && inRange(ctx.u, T, 6)) {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      return prop("Q", "P4", T.id);
    }
  }

  if (champ === "mirren" && skill === "W") {
    if (tier === "P1a") {
      const e = interruptOf(ctx, "W", 6);
      if (e) return prop("W", "P1a", e.id);
    }
    if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 6) && ccOk(ctx, pair.diver, "W", tier)) {
      return prop("W", "P1b", pair.diver.id);
    }
    if (tier === "P2c") {
      const x = ctx.perceived.find((e) => inRange(ctx.u, e, 6) && inChainWindow(ctx, e, "W") && ccOk(ctx, e, "W", tier));
      if (x) return prop("W", "P2c", x.id);
    }
    if (tier === "P3" && engageOk(ctx, false)) {
      const carries = ctx.perceived.filter((e) => e.slot === "adc" || isCarry(e));
      carries.sort((a, b) => {
        const as = a.slot === "adc" ? 0 : 1;
        const bs = b.slot === "adc" ? 0 : 1;
        if (as !== bs) return as - bs;
        return b.stats.atk + b.stats.pow - (a.stats.atk + a.stats.pow);
      });
      const e = carries.find((c0) => inRange(ctx.u, c0, 6) && openerClean(ctx, c0) && ccOk(ctx, c0, "W", tier));
      if (e) return prop("W", "P3", e.id);
    }
    if (tier === "P4s") {
      const e = spillTarget(ctx, "W");
      if (e) return prop("W", "P4s", e.id);
    }
  }

  if (champ === "mirren" && skill === "R") {
    if (tier === "P1a") {
      const e = interruptOf(ctx, "R", 8);
      if (e) return prop("R", "P1a", e.id, { x: e.x, y: e.y });
    }
    if (tier === "P3" || tier === "P4") {
      if (tier === "P3" && !engageOk(ctx, false)) return null;
      const picks: Pick[] = [];
      for (const who of kCandidates(ctx, T)) {
        if (!inRange(ctx.u, who, 8)) continue;
        if (!ccOk(ctx, who, "R", tier)) continue;
        const hits = circleAt(ctx, who.x, who.y, 2.8, "enemy").filter((e) => !isLocked(e.status));
        const nE = lockEligibleHits(ctx, hits, "R").length;
        picks.push({ x: who.x, y: who.y, who, n: nE, hits, score: nE });
      }
      const pick = choosePick(ctx, picks, true, null);
      if (pick && pick.n >= 2) return prop("R", tier, pick.who?.id ?? null, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "rhedan" && skill === "Q") {
    if (tier === "P2") {
      const x = followX(ctx, 3);
      if (x) return prop("Q", "P2", x.id, { x: x.x, y: x.y });
    }
    if (tier === "P4" && T && inRange(ctx.u, T, 3)) {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      return prop("Q", "P4", T.id, { x: T.x, y: T.y });
    }
  }

  if (champ === "rhedan" && skill === "W") {
    const hook = (e: UnitState) =>
      inRange(ctx.u, e, 5.5) && firstOnLine(ctx, e, "W")?.id === e.id && ccOk(ctx, e, "W", tier);
    if (tier === "P3" && engageOk(ctx, true)) {
      const pool = ctx.perceived.filter((e) => isBackliner(e) && hook(e) && openerClean(ctx, e));
      for (const e of pool) {
        const remain = Math.max(0, d(ctx.u, e) - (ab.pull ?? 4));
        if (remain <= 2.5 + 1e-9) return prop("W", "P3", e.id, { x: e.x, y: e.y });
      }
    }
    if (tier === "P1b" && pair && hook(pair.diver)) {
      const n = normalize(ctx.u.x - pair.diver.x, ctx.u.y - pair.diver.y);
      const step = Math.min(ab.pull ?? 4, d(ctx.u, pair.diver));
      const nx = pair.diver.x + (n.len < 1e-12 ? 0 : n.x * step);
      const ny = pair.diver.y + (n.len < 1e-12 ? 0 : n.y * step);
      if (distPts(nx, ny, pair.carry.x, pair.carry.y) > d(pair.diver, pair.carry) + 1e-6) {
        return prop("W", "P1b", pair.diver.id, { x: pair.diver.x, y: pair.diver.y });
      }
    }
    if (tier === "P4s") {
      const e = spillTarget(ctx, "W");
      if (e && firstOnLine(ctx, e, "W")?.id === e.id) return prop("W", "P4s", e.id, { x: e.x, y: e.y });
    }
  }

  if (champ === "rhedan" && skill === "R") {
    if (tier === "P1a") {
      const e = interruptOf(ctx, "R", 2.8);
      if (e) return prop("R", "P1a", e.id);
    }
    if (tier === "P2c") {
      const x = ctx.perceived.find(
        (e) =>
          inRange(ctx.u, e, 2.8) &&
          (isRooted(e.status) || e.status.effects.some((f) => f.kind === "root" && f.source_id === ctx.u.id)) &&
          inChainWindow(ctx, e, "R") &&
          ccOk(ctx, e, "R", tier),
      );
      if (x) return prop("R", "P2c", x.id);
    }
    if (tier === "P3" || tier === "P4") {
      if (tier === "P3" && !engageOk(ctx, true)) return null;
      if (
        T &&
        inRange(ctx.u, T, 2.8) &&
        ccOk(ctx, T, "R", tier) &&
        lockEligibleHits(ctx, circleAt(ctx, T.x, T.y, 2.4, "enemy"), "R").length >= 2
      ) {
        return prop("R", tier, T.id);
      }
    }
  }

  if (champ === "brannoch" && skill === "Q") {
    if (tier === "P2") {
      const x = followX(ctx, 6.5);
      if (!x) return null;
      const pick = bestLine(ctx, "Q", x);
      if (!pick) return null;
      return prop("Q", "P2", x.id, { x: pick.x, y: pick.y });
    }
    if (tier === "P4" && T && inRange(ctx.u, T, 6.5)) {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      const fleeing = ctx.perceived.filter(
        (e) => inRange(ctx.u, e, 6.5) && (e.intent === "Retreat" || e.intent === "Regroup"),
      );
      const aimAt = fleeing[0] && lineHits(ctx, fleeing[0], "Q").some((h) => h.id === fleeing[0]!.id) ? fleeing[0]! : T;
      const pick = bestLine(ctx, "Q", aimAt);
      if (!pick) return null;
      return prop("Q", "P4", aimAt.id, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "brannoch" && skill === "W") {
    // Cairn Toss reach grows to 6 while an ally can be thrown (the sim picks the same ally).
    const reach = castReach(ctx.state, ctx.u, ab, ctx.c);
    if (tier === "P1a") {
      const e = interruptOf(ctx, "W", reach);
      if (e) return prop("W", "P1a", e.id);
    }
    if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, reach) && ccOk(ctx, pair.diver, "W", tier)) {
      return prop("W", "P1b", pair.diver.id);
    }
    if (tier === "P2c") {
      const x = ctx.perceived.find((e) => inRange(ctx.u, e, reach) && inChainWindow(ctx, e, "W") && ccOk(ctx, e, "W", tier));
      if (x) return prop("W", "P2c", x.id);
    }
    if (tier === "P3" && engageOk(ctx, true)) {
      const pool = ctx.perceived.filter(
        (e) => inRange(ctx.u, e, reach) && openerClean(ctx, e) && ccOk(ctx, e, "W", tier) && (e.id === ctx.F?.id || isBackliner(e)),
      );
      pool.sort((a, b) => {
        const aF = ctx.F && a.id === ctx.F.id ? 0 : 1;
        const bF = ctx.F && b.id === ctx.F.id ? 0 : 1;
        if (aF !== bF) return aF - bF;
        return a.index - b.index;
      });
      if (pool[0]) return prop("W", "P3", pool[0].id);
    }
  }

  if (champ === "brannoch" && skill === "R") {
    const here = circleAt(ctx, ctx.u.x, ctx.u.y, 2.6, "enemy");
    const nHere = lockEligibleHits(ctx, here, "R").length;
    if (tier === "P1a") {
      const e = interruptOf(ctx, "R", 2.6);
      if (e && here.some((h) => h.id === e.id)) return prop("R", "P1a", e.id);
    }
    if (tier === "P1b" && pair && d(ctx.u, pair.diver) <= 2.6 + 1e-9 && ccOk(ctx, pair.diver, "R", tier)) {
      return prop("R", "P1b", pair.diver.id);
    }
    if (tier === "P2c" && ctx.F && inChainWindow(ctx, ctx.F, "R") && ccOk(ctx, ctx.F, "R", tier)) {
      const ownW = ctx.memory?.casts.some(
        (c) => c.caster === ctx.u.id && c.skill === "W" && ctx.state.t - c.t <= 0.6 + 1e-9,
      );
      if (ownW && d(ctx.u, ctx.F) <= 2.6 + 1e-9) return prop("R", "P2c", ctx.F.id);
    }
    if ((tier === "P3" || tier === "P4") && nHere >= 2) {
      if (tier === "P3" && !engageOk(ctx, true)) return null;
      const anchor = ctx.F ?? ctx.T ?? here[0] ?? null;
      if (anchor && !ccOk(ctx, anchor, "R", tier)) return null;
      return prop("R", tier, null);
    }
  }

  if (champ === "ysol" && skill === "Q") {
    if (tier === "P1a") {
      const e = interruptOf(ctx, "Q", 7.2);
      if (e && coneHits(ctx, e, "Q").some((h) => h.id === e.id)) return prop("Q", "P1a", e.id, { x: e.x, y: e.y });
    }
    if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 7.2)) {
      const kerr = ctx.perceived.find((e) => e.champ === "kerrig" && inRange(ctx.u, e, 7.2) && d(e, pair.carry) <= ctx.c.PEEL_DIVE_R);
      const who = kerr ?? pair.diver;
      if (coneHits(ctx, who, "Q").some((h) => h.id === who.id)) return prop("Q", "P1b", who.id, { x: who.x, y: who.y });
    }
    if (tier === "P4") {
      const pick = bestCone(ctx, "Q", T);
      if (pick && pick.n >= 2) return prop("Q", "P4", pick.who?.id ?? T?.id ?? null, { x: pick.x, y: pick.y });
    }
    if (tier === "P4s") {
      const e = spillTarget(ctx, "Q");
      if (e) return prop("Q", "P4s", e.id, { x: e.x, y: e.y });
    }
  }

  if (champ === "ysol" && skill === "W" && tier === "P1c") {
    const strongLeft = (a: UnitState) => {
      let m = 0;
      for (const e of a.status.effects) {
        const k = e.kind as CcKind;
        const listed =
          k === "stun" ||
          k === "sleep" ||
          k === "hex" ||
          k === "fear" ||
          k === "root" ||
          k === "leash" ||
          k === "silence" ||
          k === "taunt" ||
          (k === "slow" && (e.slow ?? 0) >= 0.3 - 1e-9);
        if (listed && e.remaining > m) m = e.remaining;
      }
      return m;
    };
    const inF = (a: UnitState) => unitInFightNow(a, ctx.state, ctx.c, ctx.fightIds, ctx.seenAt, ctx.ignorePerception);
    const dispellable = ctx.allies.filter((a) => inRange(ctx.u, a, 6.5) && inF(a) && strongLeft(a) >= 0.5 - 1e-9);
    dispellable.sort((a, b) => {
      const ac = isCarry(a) ? 0 : 1;
      const bc = isCarry(b) ? 0 : 1;
      if (ac !== bc) return ac - bc;
      const ad = doomed(a, ctx.state.t) ? 0 : 1;
      const bd = doomed(b, ctx.state.t) ? 0 : 1;
      if (ad !== bd) return ad - bd;
      return a.index - b.index;
    });
    if (dispellable[0]) return prop("W", "P1c", dispellable[0].id, { x: dispellable[0].x, y: dispellable[0].y });
    const doom = ctx.allies
      .filter((a) => doomed(a, ctx.state.t) && inRange(ctx.u, a, 6.5))
      .sort((a, b) => a.hp / a.max_hp - b.hp / b.max_hp || a.index - b.index)[0];
    if (doom) return prop("W", "P1c", doom.id, { x: doom.x, y: doom.y });
    const heal = ctx.allies.filter((a) => {
      if (!inRange(ctx.u, a, 6.5)) return false;
      if (a.hp / a.max_hp > 0.6 + 1e-9) return false;
      return a.max_hp - a.hp + 1e-9 >= 0.75 * healAmt(ctx.u, ab);
    });
    if (heal.length === 0) return null;
    heal.sort((a, b) => {
      const na = ctx.allies.filter((o) => d(o, a) <= 1.2 + 1e-9).length;
      const nb = ctx.allies.filter((o) => d(o, b) <= 1.2 + 1e-9).length;
      if (na !== nb) return nb - na;
      return a.index - b.index;
    });
    return prop("W", "P1c", heal[0]!.id, { x: heal[0]!.x, y: heal[0]!.y });
  }

  if (champ === "ysol" && skill === "R") {
    if (tier === "P1a") {
      const e = interruptOf(ctx, "R", 6);
      if (e) return prop("R", "P1a", e.id, { x: e.x, y: e.y });
    }
    if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 6)) {
      return prop("R", "P1b", pair.diver.id, { x: pair.diver.x, y: pair.diver.y });
    }
    if (tier === "P2c") {
      const x = ctx.perceived.find((e) => inRange(ctx.u, e, 6) && inChainWindow(ctx, e, "R") && ccOk(ctx, e, "R", tier));
      if (x) return prop("R", "P2c", x.id, { x: x.x, y: x.y });
    }
    if (tier === "P3" || tier === "P4") {
      if (tier === "P3" && !engageOk(ctx, false)) return null;
      const pick = bestCircle(ctx, 6, 2.6);
      if (!pick) return null;
      const anchor = pick.who ?? ctx.F ?? ctx.T;
      if (anchor && !ccOk(ctx, anchor, "R", tier)) return null;
      if (lockEligibleHits(ctx, pick.hits, "R").length >= 2) {
        return prop("R", tier, pick.who?.id ?? null, { x: pick.x, y: pick.y });
      }
    }
  }

  if (champ === "saelo" && skill === "Q") {
    if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 7) && lineHits(ctx, pair.diver, "Q").some((h) => h.id === pair.diver.id)) {
      return prop("Q", "P1b", pair.diver.id, { x: pair.diver.x, y: pair.diver.y });
    }
    if (tier === "P2") {
      const x = followX(ctx, 7);
      if (!x) return null;
      const pick = bestLine(ctx, "Q", x);
      if (!pick) return null;
      return prop("Q", "P2", x.id, { x: pick.x, y: pick.y });
    }
    if (tier === "P4" && T && inRange(ctx.u, T, 7)) {
      if (p4BlockedByComboFollow(ctx, "Q", T)) return null;
      const pick = bestLine(ctx, "Q", T);
      if (!pick) return null;
      return prop("Q", "P4", T.id, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "saelo" && skill === "W") {
    const handicap = (a: UnitState) => {
      let m = 0;
      for (const e of a.status.effects) {
        const ok =
          e.kind === "silence" ||
          e.kind === "taunt" ||
          e.kind === "blind" ||
          e.kind === "disarm" ||
          (e.kind === "slow" && (e.slow ?? 0) >= 0.3 - 1e-9);
        if (ok && e.remaining > m) m = e.remaining;
      }
      return m;
    };
    const inF = (a: UnitState) => unitInFightNow(a, ctx.state, ctx.c, ctx.fightIds, ctx.seenAt, ctx.ignorePerception);
    // R7-2 P1b: auto-peel assigned, dived carry within 6.5, Handicap or incoming_1s from diver.
    if (tier === "P1b" && (ctx.peeling || ctx.peelDiverId) && pair) {
      const carry = pair.carry;
      if (inRange(ctx.u, carry, 6.5)) {
        const fromDiver = (carry.damage_log ?? []).some(
          (g) => g.source_id === pair.diver.id && ctx.state.t - g.t <= 1 + 1e-9,
        );
        if (handicap(carry) > 1e-9 || fromDiver) return prop("W", "P1b", carry.id);
      }
    }
    if (tier === "P1c") {
      const cc = ctx.allies.filter((a) => a.id !== ctx.u.id && inRange(ctx.u, a, 6.5) && inF(a) && handicap(a) >= 0.5 - 1e-9);
      cc.sort((a, b) => (isCarry(a) ? 0 : 1) - (isCarry(b) ? 0 : 1) || a.index - b.index);
      if (cc[0]) return prop("W", "P1c", cc[0].id);
      const doom = ctx.allies
        .filter((a) => a.id !== ctx.u.id && doomed(a, ctx.state.t) && inRange(ctx.u, a, 6.5))
        .sort((a, b) => (isCarry(a) ? 0 : 1) - (isCarry(b) ? 0 : 1) || a.hp / a.max_hp - b.hp / b.max_hp)[0];
      if (doom) return prop("W", "P1c", doom.id);
    }
    if (tier === "P4") {
      const heal = ctx.allies
        .filter((a) => inRange(ctx.u, a, 6.5) && a.hp / a.max_hp <= 0.6 + 1e-9)
        .sort((a, b) => a.hp / a.max_hp - b.hp / b.max_hp || a.index - b.index)[0];
      if (heal) return prop("W", "P4", heal.id);
    }
  }

  if (champ === "saelo" && skill === "R") {
    if (tier === "P1a") {
      const e = interruptOf(ctx, "R", 8);
      if (e && !spellwardBlocks(ctx, e, "R")) return prop("R", "P1a", e.id, { x: e.x, y: e.y });
    }
    if (tier === "P1c") {
      const ally = ctx.allies.find((a) => doomed(a, ctx.state.t) && inRange(ctx.u, a, 8));
      if (ally) {
        const damagers = new Set(
          (ally.damage_log ?? []).filter((g) => ctx.state.t - g.t <= 1 + 1e-9).map((g) => g.source_id),
        );
        const foes = ctx.perceived.filter((e) => damagers.has(e.id));
        const caught = foes.filter((e) => circleHitsUnit(ally.x, ally.y, 2.4, e, ctx.c.BODY_RADIUS));
        if (foes.length > 0 && caught.length === foes.length) {
          const nA = circleAt(ctx, ally.x, ally.y, 2.4, "ally").length;
          if (nA <= 1) return prop("R", "P1c", ally.id, { x: ally.x, y: ally.y });
        }
      }
    }
    if (tier === "P3" || tier === "P4") {
      if (tier === "P3" && !engageOk(ctx, false)) return null;
      const pick = bestCircle(ctx, 8, 2.4);
      if (!pick) return null;
      const anchor = pick.who ?? ctx.F ?? ctx.T;
      if (anchor && !ccOk(ctx, anchor, "R", tier)) return null;
      const nE = lockEligibleHits(ctx, pick.hits, "R").length;
      const nA = circleAt(ctx, pick.x, pick.y, 2.4, "ally").length;
      if (!friendlyOk(nE, nA, ctx)) return null;
      return prop("R", tier, pick.who?.id ?? null, { x: pick.x, y: pick.y });
    }
  }

  // ----- Wave 1 -----
  if (champ === "vashti") {
    if (skill === "Q") {
      if (tier === "P2") {
        const x = followX(ctx, 2.0);
        if (x) return prop("Q", "P2", x.id);
      }
      if (tier === "P4" && circleAt(ctx, ctx.u.x, ctx.u.y, 2.0, "enemy").length >= 1) {
        return prop("Q", "P4", T?.id ?? null);
      }
    }
    if (skill === "W") {
      if (tier === "P3" && engageOk(ctx, true) && ctx.F && inRange(ctx.u, ctx.F, 4)) {
        return prop("W", "P3", ctx.F.id);
      }
      if (tier === "P2") {
        const x = followX(ctx, 4);
        if (x && d(ctx.u, x) > 2.0 + 1e-9) return prop("W", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 4)) return prop("W", "P4", T.id);
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const nE = circleAt(ctx, ctx.u.x, ctx.u.y, 2.4, "enemy").length;
      if (tier === "P2" && nE >= 2 && followX(ctx, 2.4)) return prop("R", "P2", T?.id ?? null);
      if ((tier === "P3" || tier === "P4") && nE >= 2) return prop("R", tier, T?.id ?? null);
    }
  }

  if (champ === "ivo") {
    if (skill === "Q") {
      if (tier === "P2") {
        const x = followX(ctx, 3);
        if (x) return prop("Q", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 3)) return prop("Q", "P4", T.id);
    }
    if (skill === "W") {
      if (tier === "P3" && engageOk(ctx, true) && ctx.F && inRange(ctx.u, ctx.F, 4.5) && d(ctx.u, ctx.F) > 1.6) {
        return prop("W", "P3", ctx.F.id);
      }
      if (tier === "P2") {
        const x = followX(ctx, 4.5);
        if (x) return prop("W", "P2", x.id);
      }
    }
    if (skill === "R" && tier === "P3") {
      if (!engageOk(ctx, false) || ctx.u.hp / ctx.u.max_hp < 0.5 - 1e-9) return null;
      const cands = ctx.perceived.filter((e) => {
        if (!inRange(ctx.u, e, 6.0)) return false;
        if (inOwnSanctuary(e.team, e.x, e.y, ctx.c)) return false;
        if (distOwnPad(e, e.team, ctx.c) <= 2.0 + 1e-9) return false;
        const cl = cls(e);
        return cl === "Marksman" || cl === "Mage" || cl === "Enchanter";
      });
      const prefer = (ctx.F && cands.find((e) => e.id === ctx.F!.id)) || cands[0];
      if (!prefer) return null;
      const alliesNearLanding = ctx.allies.filter((a) => a.id !== ctx.u.id && d({ x: ctx.u.x, y: ctx.u.y }, a) <= 3).length;
      // After swap Ivo lands on prefer's tile; need ≥2 allies within 3 of that tile.
      const nearTarget = ctx.allies.filter((a) => a.id !== ctx.u.id && d(prefer, a) <= 3 + 1e-9).length;
      if (nearTarget < 2 && alliesNearLanding < 2) return null;
      return prop("R", "P3", prefer.id);
    }
  }

  if (champ === "mott") {
    if (skill === "Q") {
      if (tier === "P3" && engageOk(ctx, true)) {
        const iso = ctx.perceived.find(
          (e) =>
            inRange(ctx.u, e, 4.5) &&
            !ctx.perceived.some((a) => a.id !== e.id && a.team === e.team && d(a, e) <= 4 + 1e-9),
        );
        const t = iso ?? ctx.F;
        if (t && inRange(ctx.u, t, 4.5)) return prop("Q", "P3", t.id);
      }
      if (tier === "P2") {
        const x = followX(ctx, 4.5);
        if (x) return prop("Q", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 4.5) && d(ctx.u, T) > 1.5) return prop("Q", "P4", T.id);
    }
    if (skill === "W") {
      if (tier === "P2") {
        const x = followX(ctx, 1.8);
        if (x) return prop("W", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 1.8)) return prop("W", "P4", T.id);
    }
    if (skill === "R") {
      if (tier === "P1a") {
        const e = interruptOf(ctx, "R", 5.5);
        if (e) return prop("R", "P1a", e.id);
      }
      if (tier === "P2") {
        const x = followX(ctx, 5.5);
        if (x && x.hp / x.max_hp <= 0.5 + 1e-9) return prop("R", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 5.5) && T.hp / T.max_hp <= 0.45 + 1e-9) {
        if (holdRBlocks(ctx, T)) return null;
        return prop("R", "P4", T.id);
      }
    }
  }

  if (champ === "pell") {
    if (skill === "Q") {
      if (tier === "P2") {
        const x = followX(ctx, 7);
        if (x) {
          const pick = bestLine(ctx, "Q", x);
          if (pick) return prop("Q", "P2", x.id, { x: pick.x, y: pick.y });
        }
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 7)) {
        const pick = bestLine(ctx, "Q", T);
        if (pick) return prop("Q", "P4", T.id, { x: pick.x, y: pick.y });
      }
    }
    if (skill === "W") {
      const foe =
        tier === "P2" ? followX(ctx, ctx.u.stats.range) : T && inRange(ctx.u, T, ctx.u.stats.range) ? T : null;
      if (!foe) return null;
      if (tier === "P4" && (ctx.u.rhythm_stacks ?? 0) < 2) return null;
      return prop("W", tier === "P2" ? "P2" : "P4", null);
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const pick = bestCone(ctx, "R");
      if (!pick || pick.n < 2) return null;
      if (tier === "P2") {
        const hasX = pick.hits.some((h) => isX(ctx, h) && disableRemaining(h) >= 1.0 - 1e-9);
        if (hasX || pick.n >= 3) return prop("R", "P2", pick.who?.id ?? null, { x: pick.x, y: pick.y });
      }
      if (tier === "P4") {
        const meleeNear = ctx.perceived.some((e) => e.stats.range <= 2 + 1e-9 && d(ctx.u, e) <= 2.5 + 1e-9);
        if (!meleeNear) return prop("R", "P4", pick.who?.id ?? null, { x: pick.x, y: pick.y });
      }
    }
  }

  if (champ === "hobb") {
    if (skill === "Q") {
      if (tier === "P1b" && pair) {
        if (inRange(ctx.u, pair.diver, 6)) {
          const pick = bestLine(ctx, "Q", pair.diver);
          if (pick) return prop("Q", "P1b", pair.diver.id, { x: pick.x, y: pick.y });
        }
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 6)) {
        const pick = bestLine(ctx, "Q", T);
        if (pick) return prop("Q", "P4", T.id, { x: pick.x, y: pick.y });
      }
    }
    if (skill === "W") {
      if (tier === "P3" && engageOk(ctx, false)) {
        const pick = bestCircle(ctx, 6, 2.4);
        if (pick && pick.n >= 2) return prop("W", "P3", pick.who?.id ?? null, { x: pick.x, y: pick.y });
      }
      if (tier === "P1b" && pair) {
        const away = {
          x: pair.diver.x + (pair.diver.x - pair.carry.x),
          y: pair.diver.y + (pair.diver.y - pair.carry.y),
        };
        if (inRange(ctx.u, away, 6)) return prop("W", "P1b", pair.diver.id, away);
      }
    }
    if (skill === "R") {
      if (tier === "P1a") {
        const e = interruptOf(ctx, "R", 2.8);
        if (e) return prop("R", "P1a", e.id);
      }
      const decoy = ctx.state.units.find((u) => u.is_decoy && u.alive && u.decoy_owner === ctx.u.id);
      if (tier === "P2" || tier === "P3") {
        if (decoy && d(ctx.u, decoy) <= 8 + 1e-9) {
          const nE = circleAt(ctx, decoy.x, decoy.y, 2.8, "enemy").length;
          if (nE >= 2) return prop("R", tier, null);
        }
        if (circleAt(ctx, ctx.u.x, ctx.u.y, 2.8, "enemy").length >= 2) return prop("R", tier, null);
      }
    }
  }

  if (champ === "wenna") {
    if (skill === "Q") {
      const qAb = abilityFor(ctx.u, "Q");
      const qRange = qAb.range;
      if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, qRange)) {
        const pick = bestLine(ctx, "Q", pair.diver);
        if (pick) return prop("Q", "P1b", pair.diver.id, { x: pick.x, y: pick.y });
      }
      if (tier === "P2") {
        const rootRange = qAb.conditional_root?.ally_range ?? 2.5;
        const otherAllies = ctx.allies.filter((a) => a.id !== ctx.u.id && !a.is_decoy);
        const carries = otherAllies.filter((a) => isCarry(a));
        const rootCands = ctx.perceived.filter(
          (e) => inRange(ctx.u, e, qRange) && otherAllies.some((a) => d(e, a) <= rootRange + 1e-9),
        );
        if (rootCands.length > 0) {
          const carryDist = (e: UnitState): number => {
            let best = Infinity;
            for (const c of carries) {
              const dist = d(e, c);
              if (dist <= rootRange + 1e-9 && dist < best) best = dist;
            }
            return best;
          };
          rootCands.sort((a, b) => {
            const da = carryDist(a);
            const db = carryDist(b);
            if (Math.abs(da - db) > 1e-9) return da - db;
            if (Math.abs(a.hp - b.hp) > 1e-9) return a.hp - b.hp;
            return a.index - b.index;
          });
          for (const target of rootCands) {
            const pick = bestLine(ctx, "Q", target);
            if (pick) return prop("Q", "P2", target.id, { x: pick.x, y: pick.y });
          }
        }
      }
      if (tier === "P4" && T && inRange(ctx.u, T, qRange)) {
        const pick = bestLine(ctx, "Q", T);
        if (pick) return prop("Q", "P4", T.id, { x: pick.x, y: pick.y });
      }
    }
    if (skill === "W") {
      const wRange = abilityFor(ctx.u, "W").range;
      const inRangeAllies = ctx.allies.filter((a) => !a.is_decoy && inRange(ctx.u, a, wRange));
      if (tier === "P1c") {
        const hasDispellableCc = (a: UnitState): boolean =>
          a.status.effects.some(
            (e) =>
              e.remaining >= 0.4 - 1e-9 &&
              e.kind !== "knockup" &&
              e.kind !== "banish" &&
              e.kind !== "timestop" &&
              (e.category === "lock" ||
                e.category === "bind" ||
                e.kind === "silence" ||
                e.kind === "disarm" ||
                e.kind === "taunt" ||
                e.kind === "blind"),
          );
        const ally =
          inRangeAllies.find((a) => hasDispellableCc(a)) ??
          inRangeAllies.find((a) => doomed(a, ctx.state.t)) ??
          null;
        if (ally) return prop("W", "P1c", ally.id);
      }
      if (tier === "P2") {
        const wardCands = inRangeAllies.filter((a) => {
          if (ctx.state.t < a.status.spellward_until - 1e-9) return false;
          if (!ctx.perceived.some((e) => d(a, e) <= 8 + 1e-9)) return false;
          const closeR = Math.min(a.stats.range + 2, 6);
          return a.hp < 0.88 * a.max_hp || ctx.perceived.some((e) => d(a, e) <= closeR + 1e-9);
        });
        if (wardCands.length > 0) {
          wardCands.sort((a, b) => {
            const ac = isCarry(a) ? 0 : 1;
            const bc = isCarry(b) ? 0 : 1;
            if (ac !== bc) return ac - bc;
            const ah = a.hp / Math.max(a.max_hp, 1);
            const bh = b.hp / Math.max(b.max_hp, 1);
            if (Math.abs(ah - bh) > 1e-9) return ah - bh;
            return a.index - b.index;
          });
          return prop("W", "P2", wardCands[0]!.id);
        }
      }
    }
    if (skill === "R") {
      const rAb = abilityFor(ctx.u, "R");
      const rRange = rAb.range;
      const rRad = rAb.radius ?? 2.6;
      const inRangeAllies = ctx.allies.filter((a) => !a.is_decoy && inRange(ctx.u, a, rRange));
      if (tier === "P1c") {
        const doomedAlly = inRangeAllies.find((a) => doomed(a, ctx.state.t));
        if (doomedAlly) return prop("R", "P1c", doomedAlly.id, { x: doomedAlly.x, y: doomedAlly.y });
        const critical = inRangeAllies
          .filter((a) => a.hp < 0.55 * a.max_hp && ctx.perceived.some((e) => d(a, e) <= 8 + 1e-9))
          .sort((a, b) => {
            const ah = a.hp / Math.max(a.max_hp, 1);
            const bh = b.hp / Math.max(b.max_hp, 1);
            if (Math.abs(ah - bh) > 1e-9) return ah - bh;
            return a.index - b.index;
          });
        if (critical.length > 0) {
          const target = critical[0]!;
          return prop("R", "P1c", target.id, { x: target.x, y: target.y });
        }
      }
      if (
        tier === "P1b" &&
        pair &&
        inRange(ctx.u, pair.carry, rRange) &&
        pair.carry.hp < 0.9 * pair.carry.max_hp &&
        ctx.perceived.some((e) => d(e, pair.carry) <= rRad + 1e-9)
      ) {
        return prop("R", "P1b", pair.carry.id, { x: pair.carry.x, y: pair.carry.y });
      }
      if (tier === "P2") {
        let bestAlly: UnitState | null = null;
        let bestCount = 0;
        for (const a of inRangeAllies) {
          const inCircle = circleAt(ctx, a.x, a.y, rRad, "ally");
          const injured85 = inCircle.filter((x) => x.hp < 0.85 * x.max_hp).length;
          const injured75 = inCircle.filter((x) => x.hp < 0.75 * x.max_hp).length;
          const enemyNear10 = ctx.perceived.some((e) => d(a, e) <= 10 + 1e-9);
          const enemyInRad = ctx.perceived.some((e) => d(a, e) <= rRad + 1e-9);
          const qualifies = (injured85 >= 2 && enemyNear10) || (injured75 >= 1 && enemyInRad);
          if (!qualifies) continue;
          if (
            !bestAlly ||
            injured85 > bestCount ||
            (injured85 === bestCount && a.index < bestAlly.index)
          ) {
            bestAlly = a;
            bestCount = injured85;
          }
        }
        if (bestAlly) return prop("R", "P2", bestAlly.id, { x: bestAlly.x, y: bestAlly.y });
      }
    }
  }

  // ----- Wave 2 (proposal §4; pragmatic P2/P4 so skills fire in fights) -----
  if (champ === "ostra") {
    if (skill === "Q") {
      if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 2.2) && d(pair.diver, pair.carry) <= 2.5 + 1e-9) {
        return prop("Q", "P1b", pair.diver.id);
      }
      if (tier === "P2") {
        const x = followX(ctx, 2.2);
        if (x) return prop("Q", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 2.2)) return prop("Q", "P4", T.id);
    }
    if (skill === "W") {
      if (tier === "P1b" && pair && inRange(ctx.u, pair.carry, 5.5) && d(pair.diver, pair.carry) <= 1.8 + 1e-9) {
        return prop("W", "P1b", pair.carry.id);
      }
      if (tier === "P1c") {
        const doom = ctx.allies.find((a) => a.id !== ctx.u.id && doomed(a, ctx.state.t) && inRange(ctx.u, a, 5.5));
        if (doom) return prop("W", "P1c", doom.id);
      }
      if (tier === "P4") {
        const ally = ctx.allies.find((a) => a.id !== ctx.u.id && inRange(ctx.u, a, 5.5));
        if (ally) return prop("W", "P4", ally.id);
      }
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, ctx.u)) return null;
      const nAlly = circleAt(ctx, ctx.u.x, ctx.u.y, 3.0, "ally").length;
      const nE = circleAt(ctx, ctx.u.x, ctx.u.y, 3.0, "enemy").length;
      if (tier === "P1b" && pair && d(pair.diver, pair.carry) <= 3.0 + 1e-9) return prop("R", "P1b", null);
      if ((tier === "P1c" || tier === "P3" || tier === "P4") && nAlly >= 2 && nE >= 1) return prop("R", tier, null);
    }
  }

  if (champ === "garrow") {
    if (skill === "Q") {
      if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 2.6)) return prop("Q", "P1b", pair.diver.id);
      if (tier === "P2") {
        const x = followX(ctx, 2.6);
        if (x) return prop("Q", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 2.6)) return prop("Q", "P4", T.id);
    }
    if (skill === "W") {
      const nE = circleAt(ctx, ctx.u.x, ctx.u.y, 2.0, "enemy").length;
      if (tier === "P1b" && pair && d(pair.diver, ctx.u) <= 2.0 + 1e-9) return prop("W", "P1b", null);
      if ((tier === "P2" || tier === "P4") && nE >= 1) return prop("W", tier, null);
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const pick = bestCircle(ctx, 5.5, 1.6);
      if (!pick || pick.n < 1) return null;
      if (tier === "P2" && followX(ctx, 5.5)) return prop("R", "P2", pick.who?.id ?? null, { x: pick.x, y: pick.y });
      if ((tier === "P3" || tier === "P4") && (engageOk(ctx, false) || pick.n >= 2)) {
        return prop("R", tier, pick.who?.id ?? null, { x: pick.x, y: pick.y });
      }
    }
  }

  if (champ === "tarq") {
    if (skill === "Q") {
      if (tier === "P2") {
        const x = followX(ctx, 7);
        if (x) return prop("Q", "P2", x.id, { x: x.x, y: x.y });
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 7)) return prop("Q", "P4", T.id, { x: T.x, y: T.y });
    }
    if (skill === "W") {
      if (tier === "P1d" && ctx.u.hp / ctx.u.max_hp <= 0.5 + 1e-9) {
        const threat = ctx.perceived.find((e) => d(ctx.u, e) <= 2.0 + 1e-9);
        if (threat) {
          const dx = ctx.u.x - threat.x;
          const dy = ctx.u.y - threat.y;
          const len = Math.hypot(dx, dy) || 1;
          return prop("W", "P1d", null, { x: ctx.u.x + (dx / len) * 3, y: ctx.u.y + (dy / len) * 3 });
        }
      }
      if (tier === "P2") {
        const x = followX(ctx, 7.8);
        if (x && d(ctx.u, x) > 4.8) return prop("W", "P2", x.id, { x: x.x, y: x.y });
      }
      if (tier === "P3" && engageOk(ctx, true) && ctx.F) return prop("W", "P3", ctx.F.id, { x: ctx.F.x, y: ctx.F.y });
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const pick = bestCircle(ctx, 6, 2.4);
      if (!pick) return null;
      if ((tier === "P2" || tier === "P4") && pick.n >= 1) return prop("R", tier, pick.who?.id ?? null, { x: pick.x, y: pick.y });
    }
  }

  if (champ === "corvan") {
    if (skill === "Q") {
      if (tier === "P2") {
        const x = followX(ctx, 2.8);
        if (x) return prop("Q", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 2.8)) return prop("Q", "P4", T.id);
    }
    if (skill === "W") {
      if (tier === "P3" && engageOk(ctx, true) && ctx.F && inRange(ctx.u, ctx.F, 4) && d(ctx.u, ctx.F) > 1.6) {
        return prop("W", "P3", ctx.F.id);
      }
      if (tier === "P2") {
        const x = followX(ctx, 4);
        if (x) return prop("W", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 4)) return prop("W", "P4", T.id);
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const foe = followX(ctx, 8) ?? T;
      if (!foe || !inRange(ctx.u, foe, 8)) return null;
      if ((tier === "P2" || tier === "P3" || tier === "P4") && (engageOk(ctx, false) || tier === "P4")) {
        return prop("R", tier, foe.id);
      }
    }
  }

  if (champ === "quill") {
    if (skill === "Q") {
      if (tier === "P2") {
        const x = followX(ctx, 4);
        if (x) return prop("Q", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 4)) return prop("Q", "P4", T.id);
    }
    if (skill === "W") {
      const nE = circleAt(ctx, ctx.u.x, ctx.u.y, 1.8, "enemy").length;
      if (tier === "P1b" && pair && d(pair.diver, ctx.u) <= 1.8 + 1e-9) return prop("W", "P1b", null);
      if ((tier === "P2" || tier === "P4") && nE >= 1) return prop("W", tier, null);
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const nE = circleAt(ctx, ctx.u.x, ctx.u.y, 2.6, "enemy").length;
      if (tier === "P1d" && doomed(ctx.u, ctx.state.t) && nE >= 1) return prop("R", "P1d", null);
      if ((tier === "P2" || tier === "P4") && nE >= 2) return prop("R", tier, null);
    }
  }

  if (champ === "yarrow") {
    if (skill === "Q") {
      if (tier === "P2") {
        const x = followX(ctx, 6.5);
        if (x) return prop("Q", "P2", x.id, { x: x.x, y: x.y });
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 6.5)) return prop("Q", "P4", T.id, { x: T.x, y: T.y });
    }
    if (skill === "W" && tier === "P1d") {
      const threat = ctx.perceived.find((e) => d(ctx.u, e) <= 2.0 + 1e-9);
      if (threat && (ctx.u.hp / ctx.u.max_hp <= 0.5 + 1e-9 || doomed(ctx.u, ctx.state.t))) {
        const dx = ctx.u.x - threat.x;
        const dy = ctx.u.y - threat.y;
        const len = Math.hypot(dx, dy) || 1;
        return prop("W", "P1d", null, { x: ctx.u.x + (dx / len) * 2, y: ctx.u.y + (dy / len) * 2 });
      }
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, ctx.u)) return null;
      if ((tier === "P2" || tier === "P4") && (followX(ctx, 6.5) || T)) return prop("R", tier, null);
    }
  }

  if (champ === "teodric") {
    const qRange = KITS.teodric!.Q.range;
    const rRange = KITS.teodric!.R.range;
    if (skill === "Q") {
      if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, qRange)) return prop("Q", "P1b", pair.diver.id);
      if (tier === "P2") {
        const x = followX(ctx, qRange);
        if (x) return prop("Q", "P2", x.id);
      }
      if (tier === "P4") {
        // Prefer a 3-stack Rusted enemy in Q range for Rust Shatter payoff, else primary target T.
        const rusted = ctx.perceived.find(
          (e) =>
            inRange(ctx.u, e, qRange) &&
            (e.rust_stacks ?? 0) >= 3 &&
            e.rust_until !== undefined &&
            ctx.state.t < e.rust_until - 1e-12,
        );
        if (rusted) return prop("Q", "P4", rusted.id);
        if (T && inRange(ctx.u, T, qRange)) return prop("Q", "P4", T.id);
      }
    }
    if (skill === "W") {
      const slowed = ctx.u.status.effects.some((e) => e.kind === "slow" && e.remaining > 0);
      if (tier === "P1d" && (slowed || ctx.u.hp / ctx.u.max_hp <= 0.55 + 1e-9 || ctx.perceived.some((e) => d(ctx.u, e) <= 2.4))) {
        return prop("W", "P1d", null);
      }
      // Use W proactively to surge into melee (MS buff + shield thorns) when closing on T.
      if (tier === "P4" && T && inRange(ctx.u, T, 4.8)) return prop("W", "P4", null);
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      if (tier === "P2") {
        const x = followX(ctx, rRange);
        if (x) return prop("R", "P2", x.id, { x: x.x, y: x.y });
      }
      if (tier === "P4") {
        // Prefer enemy ADC/marksman or Rusted target in R cone range, else T.
        const prio = ctx.perceived.find(
          (e) =>
            inRange(ctx.u, e, rRange) &&
            (e.slot === "adc" || ((e.rust_stacks ?? 0) >= 3 && e.rust_until !== undefined && ctx.state.t < e.rust_until - 1e-12)),
        );
        const pick = prio ?? (T && inRange(ctx.u, T, rRange) ? T : null);
        if (pick) return prop("R", "P4", pick.id, { x: pick.x, y: pick.y });
      }
    }
  }

  if (champ === "tavi") {
    if (skill === "Q") {
      // High Tide: inside her own salt field the ring reaches r 3.4 around her and
      // cannot miss, so it outvalues the cone when the fight is on top of her.
      if (insideOwnSaltField(ctx.u, ctx.state, ctx.state.t)) {
        const ringR = KITS.tavi!.Q.field_form?.radius ?? 3.4;
        const inRing = circleAt(ctx, ctx.u.x, ctx.u.y, ringR, "enemy");
        if (inRing.length >= 2) {
          const pick = inRing[0]!;
          return prop("Q", tier, pick.id, { x: pick.x, y: pick.y });
        }
      }
      if (tier === "P2") {
        const x = followX(ctx, 5.5);
        if (x) return prop("Q", "P2", x.id, { x: x.x, y: x.y });
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 5.5)) return prop("Q", "P4", T.id, { x: T.x, y: T.y });
    }
    if (skill === "W") {
      const pick = bestCircle(ctx, 5.0, 2.0);
      if (!pick) return null;
      if ((tier === "P2" || tier === "P4") && pick.n >= 1) return prop("W", tier, null, { x: pick.x, y: pick.y });
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const pick = bestCircle(ctx, 5.0, 2.8);
      if (!pick) return null;
      if (tier === "P2" && pick.n >= 2) return prop("R", "P2", null, { x: pick.x, y: pick.y });
      if ((tier === "P3" || tier === "P4") && pick.n >= 2 && (engageOk(ctx, false) || tier === "P4")) {
        return prop("R", tier, null, { x: pick.x, y: pick.y });
      }
    }
  }

  if (champ === "ves") {
    if (skill === "Q") {
      if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 5.0) && d(pair.diver, pair.carry) <= 2.0 + 1e-9) {
        return prop("Q", "P1b", pair.diver.id, { x: pair.diver.x, y: pair.diver.y });
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 5.0)) return prop("Q", "P4", T.id, { x: T.x, y: T.y });
    }
    if (skill === "W") {
      if (tier === "P1c") {
        const ally = ctx.allies.find(
          (a) =>
            a.id !== ctx.u.id &&
            inRange(ctx.u, a, 6.5) &&
            (doomed(a, ctx.state.t) || a.status.effects.some((e) => e.remaining >= 0.8)),
        );
        if (ally) return prop("W", "P1c", ally.id);
      }
      if (tier === "P3" && engageOk(ctx, true)) {
        // Prefer an engaging ally with a dash/leap off cooldown (Tailwind's boost rides the next one).
        const inReach = ctx.allies.filter((a) => a.id !== ctx.u.id && inRange(ctx.u, a, 6.5));
        const leaper = inReach.find((a) => a.intent === "Engage" && leapReady(ctx, a));
        const dive = leaper ?? inReach.find((a) => !isCarry(a));
        if (dive) return prop("W", "P3", dive.id);
      }
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const pick = bestCircle(ctx, 6.5, 3.2);
      if (!pick) return null;
      if (tier === "P1b" && pair && circleAt(ctx, pair.carry.x, pair.carry.y, 3.0, "enemy").length >= 2) {
        return prop("R", "P1b", null, { x: pair.carry.x, y: pair.carry.y });
      }
      if ((tier === "P2" || tier === "P3" || tier === "P4") && pick.n >= 2) {
        return prop("R", tier, null, { x: pick.x, y: pick.y });
      }
    }
  }

  if (champ === "fenwick") {
    if (skill === "Q") {
      if (tier === "P1b" && pair && inRange(ctx.u, pair.diver, 5.0)) return prop("Q", "P1b", pair.diver.id);
      if (tier === "P2") {
        const x = followX(ctx, 5.0);
        if (x) return prop("Q", "P2", x.id);
      }
      if (tier === "P4" && T && inRange(ctx.u, T, 5.0)) return prop("Q", "P4", T.id);
    }
    if (skill === "W") {
      if (tier === "P1c") {
        const doom = ctx.allies.find((a) => a.id !== ctx.u.id && doomed(a, ctx.state.t) && inRange(ctx.u, a, 6.0));
        if (doom) return prop("W", "P1c", doom.id);
      }
      if (tier === "P1b" && pair && inRange(ctx.u, pair.carry, 6.0)) return prop("W", "P1b", pair.carry.id);
      if (tier === "P4") {
        const ally =
          ctx.allies.find((a) => isCarry(a) && inRange(ctx.u, a, 6.0)) ??
          ctx.allies.find((a) => a.id !== ctx.u.id && inRange(ctx.u, a, 6.0));
        if (ally) return prop("W", "P4", ally.id);
      }
    }
    if (skill === "R") {
      if (holdRBlocks(ctx, T ?? ctx.u)) return null;
      const pick = bestCircle(ctx, 6.0, 1.5);
      if (!pick) return null;
      if (
        (tier === "P1c" || tier === "P3" || tier === "P4") &&
        pick.n >= 1 &&
        (engageOk(ctx, false) || tier === "P4" || tier === "P1c")
      ) {
        return prop("R", tier, null, { x: pick.x, y: pick.y });
      }
    }
  }

  return null;
}

function markFinisher(ctx: Ctx, tier: CastTier, kind: "huntress" | "kerrig", range: number, radius: number): CastProposal | null {
  if (tier !== "P2" && tier !== "P4") return null;
  const foe =
    (ctx.F && legalEnemy(ctx.u, ctx.F, ctx.c) ? ctx.F : null) ||
    (ctx.T && legalEnemy(ctx.u, ctx.T, ctx.c) ? ctx.T : null) ||
    ctx.perceived.slice().sort((a, b) => d(ctx.u, a) - d(ctx.u, b) || a.index - b.index)[0] ||
    null;
  if (!foe || !inRange(ctx.u, foe, range)) return null;
  if (holdRBlocks(ctx, foe)) return null;
  const marked = hasMark(foe.marks, kind, ctx.state.t);
  const ab = abil(ctx.u, "R")!;

  if (kind === "kerrig" && distOwnPad(foe, foe.team, ctx.c) <= 1.5 + 1e-9) {
    const est = marked ? estDamage(ctx.u, foe, ab) : 0;
    if (est < foe.hp + foe.status.shield_pool - 1e-9) return null;
  }

  if (ctx.ex >= 45) {
    if (!marked) return null;
    if (tier === "P2") {
      if (foe.hp / foe.max_hp > 0.6 + 1e-9) return null;
      if (!isX(ctx, foe) || !comboReady(ctx, foe)) return null;
    } else if (rHoldBlocks(ctx, foe)) {
      return null;
    }
  } else {
    if (tier !== "P4") return null;
    if (!(ctx.u.cd_q > 0.5)) return null;
  }

  let aim = { x: foe.x, y: foe.y };
  if (kind === "huntress" && radius > 0) {
    const base = circleAt(ctx, foe.x, foe.y, radius, "enemy").length;
    const pick = bestCircle(ctx, range, radius);
    if (
      pick &&
      pick.n >= base + 1 &&
      circleHitsUnit(pick.x, pick.y, radius, foe, ctx.c.BODY_RADIUS) &&
      inRange(ctx.u, pick, range)
    ) {
      aim = { x: pick.x, y: pick.y };
    }
  }
  return prop("R", tier, foe.id, aim);
}

/**
 * R7-10 Tolle W guards:
 * - Winning commit (engage && A_true ≥ 0.62) + only enemy we can hit → block.
 * - Last denier of our claim: block only if banish ends before resolve_at
 *   (apply + 18 < resolve_at tick); allow if banish covers resolve_at.
 */
function tolleBanOk(ctx: Ctx, target: UnitState): boolean {
  if (target.id === ctx.u.id) return false;
  const winning = ctx.commit === "engage" && ctx.aTrue >= 0.62 - 1e-9;
  if (winning) {
    // Only enemy we can hit = no other perceived legal enemy within 8 of any in-fight ally.
    const allies = ctx.state.units.filter(
      (a) => a.alive && a.team === ctx.u.team && (ctx.fightIds.length === 0 || ctx.fightIds.includes(a.id)),
    );
    let other = false;
    for (const e of ctx.perceived) {
      if (e.id === target.id || !legalEnemy(ctx.u, e, ctx.c)) continue;
      for (const a of allies) {
        if (d(e, a) <= 8 + 1e-9) {
          other = true;
          break;
        }
      }
      if (other) break;
    }
    if (!other) return false;
  }
  const claim = ctx.state.claim;
  if (claim && claim.team === ctx.u.team) {
    const inZ = ctx.state.units.filter(
      (e) => e.alive && e.team !== ctx.u.team && !isBanished(e.status) && inZone(e, ctx.c),
    );
    if (inZ.length === 1 && inZ[0]!.id === target.id) {
      const applyTick = ctx.state.tick + leadTicks(ctx.u, "W");
      const banishEndTick = applyTick + 18; // 1.8 s banish
      const resolveTick = tickOf(claim.resolve_at);
      if (banishEndTick < resolveTick) return false;
    }
  }
  return true;
}

function buildCtx(state: MatchState, u: UnitState, opts: CastPolicyOpts): Ctx {
  const seenAt = opts.seenAt;
  const ignore = opts.ignorePerception === true;
  const perceived = state.units.filter(
    (e) => legalEnemy(u, e, opts.c) && !smokeBlocks(state, u, e) && perceivedBy(u, e, state.t, seenAt, ignore),
  );
  const allies = state.units.filter((a) => a.alive && a.team === u.team && !isBanished(a.status));
  const fightIds = opts.fightIds ?? [];
  const focusId = opts.focusId;
  const F = focusId ? state.units.find((x) => x.id === focusId && x.alive && !isBanished(x.status)) ?? null : null;
  const pool = perceived.filter((e) => fightIds.length === 0 || fightIds.includes(e.id));
  const usePool = pool.length > 0 ? pool : perceived;
  const pickPerceived = (): UnitId | null =>
    pickUnitTarget(u, usePool, {
      c: opts.c,
      focusId,
      peeling: opts.peeling === true,
      peelDiverId: opts.peelDiverId ?? null,
      tactic: opts.tactic ?? "hold_the_pit",
      currentTarget: opts.currentTarget ?? null,
      zoneCenter: [opts.c.ZONE_CENTER[0]!, opts.c.ZONE_CENTER[1]!],
      zoneR: opts.c.ZONE_RADIUS,
      all: state.units,
      intentTarget: opts.intentTarget ?? {},
      teamwork: u.attrs.teamwork,
      commitDisengage: opts.commit === "disengage",
      tf: state.config?.teamfight,
    });
  // Q5: reuse the Brain's movement target (still gated by perception) instead of
  // re-scoring a target from a different pool/precedence.
  let tid: UnitId | null;
  let targetSource: CastTrace["target_source"];
  if (opts.brainTargetId === undefined) {
    tid = pickPerceived();
    targetSource = "legacy";
  } else if (opts.brainTargetId === null) {
    tid = null;
    targetSource = "brain_null";
  } else {
    const hint = perceived.find((e) => e.id === opts.brainTargetId);
    if (hint) {
      tid = hint.id;
      targetSource = "brain";
    } else {
      tid = pickPerceived();
      targetSource = "hint_not_perceived";
    }
  }
  if (opts.trace) {
    opts.trace.brain_target = opts.brainTargetId ?? null;
    opts.trace.target_source = targetSource;
  }
  let T = tid ? state.units.find((x) => x.id === tid) ?? null : null;
  // exp/teamfight-dynamics combo_target: per-kit rules aim at the nearest
  // enemy an ally has locked, so chain windows and burst follow the CC.
  if (state.config?.teamfight?.combo_target && !(opts.peeling === true)) {
    let best: UnitState | null = null;
    let bestD = 8 + 1e-9;
    for (const e of usePool) {
      if (disableRemaining(e) <= 1e-9) continue;
      const dd = d(u, e);
      if (dd < bestD) {
        bestD = dd;
        best = e;
      }
    }
    if (best) T = best;
  }
  return {
    state,
    u,
    c: opts.c,
    focusId,
    peelDiverId: opts.peelDiverId ?? null,
    commit: opts.commit ?? "hold",
    aTrue: opts.aTrue ?? 0.5,
    tactic: opts.tactic ?? "hold_the_pit",
    fightIds,
    intentTarget: opts.intentTarget ?? {},
    comboStyle: opts.comboStyle,
    seenAt,
    ignorePerception: ignore,
    memory: opts.memory,
    peeling: opts.peeling === true,
    currentTarget: opts.currentTarget ?? null,
    p1Only: opts.p1Only === true,
    ex: effExecution(u.attrs, u.mastery, opts.c),
    perceived,
    allies,
    T,
    F: F && F.team !== u.team ? F : null,
  };
}

/**
 * Generic wall-pin aim: with an allied wall (state.reed_curtains, own team) active, a ready displacing
 * skill (knockback away from the caster, or pull toward it) is aimed at an enemy whose displacement path
 * ends inside the wall band, so the displacement pins it. Nearest such enemy wins (ties: unit index).
 * ponytail: knock_aside / push-out are not aimed (direction depends on the dash path / ring centre).
 */
function wallPinProposal(ctx: Ctx): CastProposal | null {
  const { u, state, c } = ctx;
  const walls = (state.reed_curtains ?? []).filter((w) => w.team === u.team && state.t < w.end_t - 1e-12);
  if (walls.length === 0) return null;
  for (const skill of ["Q", "W", "R"] as const) {
    if (!CAST_POLICIES[u.champ]?.some((r) => r.skill === skill)) continue;
    const ab = abil(u, skill);
      if (!ab || !(ab.knockback || ab.pull) || !can(ctx, skill)) continue;
    let best: UnitState | null = null;
    let bestD = Infinity;
    for (const e of ctx.perceived) {
      if (inOwnSanctuary(e.team, e.x, e.y, c)) continue;
      const dd = d(u, e);
      if (dd > ab.range + 1e-9 || dd < 1e-9) continue;
      if (best && (dd > bestD + 1e-9 || (dd >= bestD - 1e-9 && e.index > best.index))) continue;
      const n = normalize(e.x - u.x, e.y - u.y);
      const k = ab.knockback ? ab.knockback : -Math.min(ab.pull ?? 0, dd);
      const ex = e.x + n.x * k;
      const ey = e.y + n.y * k;
      const pins = walls.some((w) => {
        const band = w.thickness / 2 + c.BODY_RADIUS;
        if (distPointToSegment(e.x, e.y, w.x0, w.y0, w.x1, w.y1) <= band) return false;
        for (let i = 1; i <= 16; i++) {
          const f = i / 16;
          if (distPointToSegment(e.x + (ex - e.x) * f, e.y + (ey - e.y) * f, w.x0, w.y0, w.x1, w.y1) <= band) return true;
        }
        return false;
      });
          if (!pins) continue;
      if ((ab.shape === "line" || ab.shape === "streak") && !lineHits(ctx, e, skill).some((h) => h.id === e.id)) continue;
      if ((ab.pull || ab.shape === "streak") && firstOnLine(ctx, e, skill)?.id !== e.id) continue;
      best = e;
      bestD = dd;
    }
    if (best) return prop(skill, "P4", best.id, { x: best.x, y: best.y });
  }
  return null;
}

/** Perceived enemies currently aimed at `who` (own target pick or the team's intent map). */
function focusersOf(ctx: Ctx, who: UnitState): UnitState[] {
  return ctx.perceived.filter((e) => e.ai_target_id === who.id || ctx.intentTarget[e.id] === who.id);
}

function nearestEnemyDist(ctx: Ctx, who: { x: number; y: number }): number {
  let best = Infinity;
  for (const e of ctx.perceived) best = Math.min(best, d(who, e));
  return best;
}

/**
 * Generic support rules for skills that can help an ally (data-driven, no champion pairs):
 * - rescue (`swap` skill): an ally under 35 % HP, focused, standing closer to the enemy than the caster is swapped back
 *   (caster must be at 50 %+ HP). Otherwise the skill keeps its enemy use.
 * - smoke (`smoke` skill): cast when an ally inside the cloud radius is being focused from outside it, or when the team engages
 *   with 2+ allies inside the radius and an enemy near.
 */
function supportProposal(ctx: Ctx): CastProposal | null {
  const { u } = ctx;
  for (const skill of ["Q", "W", "R"] as const) {
    if (!CAST_POLICIES[u.champ]?.some((r) => r.skill === skill) && !(skill === "R" && u.stolen_r)) continue;
    const ab = abil(u, skill);
    if (!ab || !(ab.swap || ab.smoke) || !can(ctx, skill)) continue;
    if (ab.swap && u.hp / u.max_hp >= 0.5 - 1e-9) {
      const myDist = nearestEnemyDist(ctx, u);
      let pick: UnitState | null = null;
      for (const a of ctx.allies) {
        if (a.id === u.id || a.is_decoy || a.hp / a.max_hp >= 0.35 - 1e-9) continue;
        if (!inRange(u, a, castReach(ctx.state, u, ab, ctx.c)) || inOwnSanctuary(a.team, a.x, a.y, ctx.c)) continue;
        if (a.thrown || isPhased(a, ctx.state.t) || garrowBallastActive(a, ctx.state.t)) continue;
        if (focusersOf(ctx, a).length === 0 || !(nearestEnemyDist(ctx, a) < myDist - 1e-9)) continue;
        if (!pick || a.hp / a.max_hp < pick.hp / pick.max_hp - 1e-9) pick = a;
      }
      if (pick) return prop(skill, "P1b", pick.id, { x: pick.x, y: pick.y });
    }
    if (ab.smoke) {
      const r = ab.smoke.radius;
      const inCloud = ctx.allies.filter((a) => d(a, u) <= r + 1e-9);
      const focused = inCloud.some((a) => focusersOf(ctx, a).some((e) => d(e, u) > r + 1e-9 && d(e, a) <= e.stats.range + 2));
      const engage = ctx.commit === "engage" && inCloud.length >= 2 && ctx.perceived.some((e) => d(e, u) <= 10);
      if (focused || engage) return prop(skill, "P1d", u.id);
    }
  }
  return null;
}

/** Allies of `ctx.u` standing in a wave (line skill) fired toward `aim`. */
function lineRiders(ctx: Ctx, aim: { x: number; y: number }, ab: AbilityDef): UnitState[] {
  const n = normalize(aim.x - ctx.u.x, aim.y - ctx.u.y);
  if (n.len < 1e-12) return [];
  const len = lineLengthUntilPillar(ctx.u.x, ctx.u.y, n.x, n.y, ab.length ?? ab.range, ctx.c);
  return ctx.allies.filter(
    (a) =>
      a.id !== ctx.u.id &&
      !a.is_decoy &&
      !a.thrown &&
      !isPhased(a, ctx.state.t) &&
      lineHitsUnit(ctx.u, n.x, n.y, len, ab.width ?? 0.5, a, ctx.c.BODY_RADIUS),
  );
}

/**
 * Generic carry aim: a `carry_allies` line skill that was going to fire anyway is re-aimed at whichever enemy gives a wave
 * that carries the most allies, as long as it still hits the original target and at least as many enemies.
 */
function reaimCarry(ctx: Ctx, p: CastProposal): CastProposal {
  const ab = abil(ctx.u, p.skill);
  if (!ab?.carry_allies || ab.shape !== "line" || p.aim_x === undefined || p.aim_y === undefined) return p;
  const base = { x: p.aim_x, y: p.aim_y };
  const baseHits = lineHits(ctx, base, p.skill);
  const baseRiders = lineRiders(ctx, base, ab).length;
  let best: { x: number; y: number } | null = null;
  let bestRiders = baseRiders;
  let bestHits = baseHits.length;
  for (const e of ctx.perceived) {
    if (!inRange(ctx.u, e, ab.range)) continue;
    const hits = lineHits(ctx, e, p.skill);
    if (hits.length < baseHits.length || (p.target_id && !hits.some((h) => h.id === p.target_id) && baseHits.some((h) => h.id === p.target_id))) continue;
    const riders = lineRiders(ctx, e, ab).length;
    if (riders > bestRiders || (riders === bestRiders && riders > baseRiders && hits.length > bestHits)) {
      best = { x: e.x, y: e.y };
      bestRiders = riders;
      bestHits = hits.length;
    }
  }
  return best ? { ...p, aim_x: best.x, aim_y: best.y } : p;
}

function tryUltFallback(ctx: Ctx): CastProposal | null {
  if (!can(ctx, "R")) return null;
  if (!CAST_POLICIES[ctx.u.champ]?.some((r) => r.skill === "R")) return null;
  const ab = abil(ctx.u, "R");
  if (!ab) return null;
  const foe =
    (ctx.T && legalEnemy(ctx.u, ctx.T, ctx.c) ? ctx.T : null) ??
    (ctx.F && legalEnemy(ctx.u, ctx.F, ctx.c) ? ctx.F : null) ??
    ctx.perceived.find((e) => legalEnemy(ctx.u, e, ctx.c) && inRange(ctx.u, e, ab.range)) ??
    null;
  if (!foe) return null;
  if (holdRBlocks(ctx, foe)) return null;
  if (ab.shape === "circle_point" && ab.radius) {
    const pick = bestCircle(ctx, ab.range, ab.radius);
    if (!pick) return null;
    if (circleAt(ctx, pick.x, pick.y, ab.radius, "ally").length >= 2 && !commitR(ctx)) return null;
    return prop("R", "P4", pick.who?.id ?? foe.id, { x: pick.x, y: pick.y });
  }
  if (ab.shape === "line") {
    const pick = bestLine(ctx, "R", foe);
    if (pick) return prop("R", "P4", pick.who?.id ?? foe.id, { x: pick.x, y: pick.y });
  } else if (ab.shape === "cone" || ab.shape === "cone_target") {
    const pick = bestCone(ctx, "R", foe);
    if (pick) return prop("R", "P4", pick.who?.id ?? foe.id, { x: pick.x, y: pick.y });
  }
  if (!inRange(ctx.u, foe, ab.range)) return null;
  return prop("R", "P4", foe.id, { x: foe.x, y: foe.y });
}

function evaluateFull(state: MatchState, u: UnitState, opts: CastPolicyOpts): CastProposal | null {
  const tr = opts.trace;
  if (tr) tr.attempts = [];
  if (!castGatesClear(u, opts.c)) {
    if (tr) tr.reason = "gates";
    return null;
  }
  if (!CAST_POLICIES[u.champ]) {
    if (tr) tr.reason = "no_policy_row";
    return null;
  }
  const ctx = buildCtx(state, u, opts);
  const blockWind = windupBlocks(u);
  if (!blockWind && !opts.p1Only) {
    const pin = wallPinProposal(ctx);
    if (pin) {
      if (tr) {
        tr.reason = null;
        tr.proposal = { skill: pin.skill, ...(pin.tier ? { tier: pin.tier } : {}), target_id: pin.target_id };
      }
      return pin;
    }
    const help = supportProposal(ctx);
    if (help) {
      if (tr) {
        tr.reason = null;
        tr.proposal = { skill: help.skill, ...(help.tier ? { tier: help.tier } : {}), target_id: help.target_id };
      }
      return help;
    }
  }
  for (const tier of TIERS) {
    if (opts.p1Only && !tier.startsWith("P1")) continue;
    if (blockWind && !tier.startsWith("P1")) continue;
    for (const skill of skillOrder(u, tier)) {
      ctx.activeSkill = skill;
      const got = trySkill(ctx, tier, skill);
      if (tr) tr.attempts!.push({ tier, skill, ok: got !== null });
      if (got) {
        const out = reaimCarry(ctx, got);
        if (tr) {
          tr.reason = null;
          tr.proposal = {
            skill: out.skill,
            ...(out.tier ? { tier: out.tier } : {}),
            target_id: out.target_id,
          };
        }
        return out;
      }
    }
  }
  if (state.config?.teamfight?.ult_fallback === true) {
    ctx.activeSkill = "R";
    const fb = tryUltFallback(ctx);
    if (fb) {
      const out = reaimCarry(ctx, fb);
      if (tr) {
        tr.reason = null;
        tr.proposal = {
          skill: out.skill,
          ...(out.tier ? { tier: out.tier } : {}),
          target_id: out.target_id,
        };
      }
      return out;
    }
  }
  if (tr) tr.reason = "no_tier_proposal";
  return null;
}

/**
 * Universal brain gates before any policy or legacy cast proposal.
 * Windup here means an in-progress skill cast (`cast_left`), not auto windup
 * (skill start cancels auto windup — §6.9). Own sanctuary stays blocked:
 * the S6 gate test pins it, and a unit on its pad is not casting.
 */
export function castGatesClear(u: UnitState, c: Constants): boolean {
  if (!u.alive) return false;
  if (u.cast_left > 1e-12) return false;
  if (isBanished(u.status) || isLocked(u.status) || isTimeStopped(u.status)) return false;
  if (inOwnSanctuary(u.team, u.x, u.y, c)) return false;
  return true;
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

function resolveTarget(
  state: MatchState,
  u: UnitState,
  kind: CastTargetKind,
  opts: CastPolicyOpts,
): UnitId | null {
  if (kind === "none") return null;
  if (kind === "self") return u.id;
  if (kind === "peel_diver") {
    const id = opts.peelDiverId ?? null;
    if (!id) return null;
    const diver = state.units.find((x) => x.id === id);
    if (!diver || !diver.alive || isBanished(diver.status)) return null;
    return diver.id;
  }
  if (kind === "focus_enemy") {
    if (!opts.focusId) return null;
    const f = state.units.find((x) => x.id === opts.focusId);
    if (!f || !f.alive || f.team === u.team || isBanished(f.status)) return null;
    if (inOwnSanctuary(f.team, f.x, f.y, opts.c)) return null;
    return f.id;
  }
  if (kind === "lowest_hp_ally") {
    let best: UnitState | null = null;
    for (const a of state.units) {
      if (!a.alive || a.team !== u.team || isBanished(a.status)) continue;
      if (!best || a.hp / Math.max(1, a.max_hp) < best.hp / Math.max(1, best.max_hp)) best = a;
    }
    return best?.id ?? null;
  }
  let best: UnitState | null = null;
  let bestD = Infinity;
  for (const e of state.units) {
    if (!e.alive || e.team === u.team || isBanished(e.status)) continue;
    if (inOwnSanctuary(e.team, e.x, e.y, opts.c)) continue;
    const dd = dist(u.x, u.y, e.x, e.y);
    if (dd < bestD) {
      bestD = dd;
      best = e;
    }
  }
  return best?.id ?? null;
}

function simpleReady(u: UnitState, skill: SkillKey): boolean {
  if (!abil(u, skill)) return false;
  if (skill === "R" && u.level < 5) return false;
  const cd = skill === "Q" ? u.cd_q : skill === "W" ? u.cd_w : u.cd_r;
  return cd <= 1e-9;
}

function simpleInRange(state: MatchState, u: UnitState, skill: SkillKey, targetId: UnitId | null): boolean {
  const ab = abil(u, skill);
  if (!ab) return false;
  if (targetId === null || targetId === u.id) return true;
  const t = state.units.find((x) => x.id === targetId);
  if (!t) return false;
  return dist(u.x, u.y, t.x, t.y) <= ab.range + 1e-9;
}

/** Test-table path: first enabled Q→W→R entry. Production does not use this. */
function evaluateSimple(state: MatchState, u: UnitState, opts: CastPolicyOpts): CastProposal | null {
  const tr = opts.trace;
  if (tr) tr.attempts = [];
  if (!castGatesClear(u, opts.c)) {
    if (tr) tr.reason = "gates";
    return null;
  }
  const kitPolicy = opts.table?.[u.champ];
  if (!kitPolicy) {
    if (tr) tr.reason = "no_policy_row";
    return null;
  }
  const ex = effExecution(u.attrs, u.mastery, opts.c);
  for (const skill of ["Q", "W", "R"] as const) {
    const entry = kitPolicy[skill];
    if (!entry || !entry.enabled) continue;
    if (!simpleReady(u, skill)) continue;
    if (entry.decision_min !== undefined && u.attrs.decision < entry.decision_min) continue;
    if (entry.execution_setup_min !== undefined && ex < entry.execution_setup_min) continue;
    const targetId = resolveTarget(state, u, entry.target, opts);
    if (entry.target !== "none" && entry.target !== "self" && targetId === null) {
      if (tr) tr.attempts!.push({ tier: "P4", skill, ok: false });
      continue;
    }
    if (entry.requires_mark && targetId) {
      const tgt = state.units.find((x) => x.id === targetId);
      if (!tgt || !hasMark(tgt.marks, entry.requires_mark, state.t)) continue;
    }
    if (!simpleInRange(state, u, skill, targetId)) continue;
    if (tr) {
      tr.attempts!.push({ tier: "P4", skill, ok: true });
      tr.reason = null;
      tr.proposal = { skill, target_id: targetId };
    }
    return { skill, target_id: targetId };
  }
  if (tr) tr.reason = "no_tier_proposal";
  return null;
}

/**
 * §9.4.1 decision. At most one cast. `opts.table` forces the stub evaluator.
 */
export function evaluateCastPolicy(state: MatchState, u: UnitState, opts: CastPolicyOpts): CastProposal | null {
  if (opts.table) return evaluateSimple(state, u, opts);
  return evaluateFull(state, u, opts);
}
