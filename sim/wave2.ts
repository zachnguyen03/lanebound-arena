/**
 * Wave-2 kit runtime helpers (integration brief §8).
 * Numbers stay in kits.ts; this module interprets authored fields.
 */
import { abilityFor } from "./ability_mods.js";
import { KITS, type AbilityDef, type AbilityDamage } from "../data/champions/kits.js";
import type { Constants } from "./constants.js";
import { abilityBaseRaw } from "./formula.js";
import {
  unitsInCircle,
  distPointToSegment,
  closestPointOnSegment,
} from "./geometry.js";
import { dist, normalize, hypot } from "./math.js";
import { applyDisplacement } from "./motor.js";
import { applyMark, hasMark } from "./marks.js";
import { isHardLocked, kitPassive } from "./passives.js";
import { inOwnSanctuary } from "./map.js";
import { rMinLevel } from "./teamfight.js";
import { skillScale } from "./stats.js";
import {
  underBreak,
  isBanished,
  isTimeStopped,
  isRooted,
  isLeashed,
  isTaunted,
  type StatusInstance,
} from "./status.js";
import type { MatchState, Team, UnitId, UnitState } from "./types.js";
import { WAVE2_FLAGS } from "./wave2_flags.js";

/** Segment wall registered by Fenwick Reed Curtain. */
export interface ReedCurtain {
  owner_id: UnitId;
  team: Team;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  thickness: number;
  end_t: number;
  skill_id: string;
}

/** Fixed ground field (Salt Ring / Tide-Circle / Seawall / Gale / Vashti Tide). */
export interface GroundField {
  kind:
    | "salt_ring"
    | "tide_circle"
    | "seawall"
    | "gale"
    | "quill_phased"
    | "smoke"
    | "trap"
    | "tide_pool"
    | "wave_wake"
    | "tidal_wave";
  owner_id: UnitId;
  team: Team;
  x: number;
  y: number;
  radius: number;
  end_t: number;
  next_pulse_t?: number;
  pulses_left?: number;
  pulse_interval_s?: number;
  skill_id: string;
  school: "physical" | "magic";
  damage_base?: number;
  damage_atk?: number;
  damage_pow?: number;
  salt_tether?: number;
  drift_speed?: number;
  slow_pct?: number;
  outside_dr?: number;
  force_hit?: boolean;
  /** Scale this field's per-pulse damage by this fraction (crater pulses). */
  pulse_damage_pct?: number;
  /** Snare arming time (sim t); before this the trap is inert. */
  arm_t?: number;
  /** One-shot snare payload (Huntress Switchback). */
  trap?: AbilityDef["trap"];
  /** Vashti Tide segment endpoints (Wake / Flooded Current); absent = circle at x,y. */
  x0?: number;
  y0?: number;
  x1?: number;
  y1?: number;
  half_width?: number;
  /** Vashti Tide ally/owner move-speed bonus inside the zone. */
  tide_ms_pct?: number;
  tide_ms_owner_only?: boolean;
  /** Vashti Flooded Current enemy move-speed slow inside the corridor. */
  tide_enemy_slow_pct?: number;
}

/** Corvan R ballistic missile in flight. */
export interface BallisticMissile {
  source_id: UnitId;
  target_id: UnitId;
  skill_id: string;
  land_t: number;
  spawn_seq: number;
  champ: string;
}

/** Delayed Fenwick W snap. */
export interface ReedSnap {
  source_id: UnitId;
  ally_id: UnitId;
  land_t: number;
  last_x: number;
  last_y: number;
  skill_id: string;
  spawn_seq: number;
}

/** Quill R multi-hit schedule. */
export interface PhasedHit {
  source_id: UnitId;
  land_t: number;
  skill_id: string;
  radius: number;
  spawn_seq: number;
}

export function ensureWave2State(state: MatchState): void {
  state.reed_curtains ??= [];
  state.ground_fields ??= [];
  state.ballistic_missiles ??= [];
  state.reed_snaps ??= [];
  state.phased_hits ??= [];
  state.tidal_waves ??= [];
}

/** True while Garrow is in Breach travel ticks 5–8 (cast_end at tick 4 → travel 5–8). */
export function garrowBallastActive(u: UnitState, now: number): boolean {
  const p = kitPassive(u.stolen_r?.champ ?? u.champ); // Spell Thief: a stolen Breach carries its travel window
  if (!p?.ballast) return false;
  if (p.off_under_break && underBreak(u.status, now)) return false;
  if (u.breach_travel_until === undefined || u.breach_travel_from === undefined) return false;
  return now + 1e-12 >= u.breach_travel_from && now < u.breach_travel_until - 1e-12;
}

export function isPhased(u: UnitState, now: number): boolean {
  return u.phased_until !== undefined && now < u.phased_until - 1e-12;
}

/**
 * Knock-aside: perpendicular to pathDir, toward the side the unit is already on.
 * Exact centreline uses WAVE2_FLAGS.displacement_centerline.
 */
export function applyKnockAside(
  unit: UnitState,
  pathDirX: number,
  pathDirY: number,
  tiles: number,
  casterFacingX: number,
  casterFacingY: number,
  c: Constants,
): void {
  if (!unit.alive || isRooted(unit.status) || isPhased(unit, 0)) return;
  const path = normalize(pathDirX, pathDirY);
  if (path.len < 1e-12) return;
  // Cross product sign of path × offset from a point on the path (unit relative to path origin is caller concern).
  // Caller passes unit offset from path start via unit position encoded in "side" via cross with a reference.
  // Here pathDir is the travel direction; side is computed by caller via applyKnockAsideFromPath.
  void tiles;
  void casterFacingX;
  void casterFacingY;
  void c;
  void unit;
  void path;
}

export function applyKnockAsideFromPath(
  unit: UnitState,
  pathOx: number,
  pathOy: number,
  pathDx: number,
  pathDy: number,
  tiles: number,
  casterFacingX: number,
  casterFacingY: number,
  c: Constants,
  now: number,
): void {
  if (!unit.alive) return;
  if (isPhased(unit, now)) return;
  if (garrowBallastActive(unit, now)) return;
  const path = normalize(pathDx, pathDy);
  if (path.len < 1e-12) return;
  const ox = unit.x - pathOx;
  const oy = unit.y - pathOy;
  const cross = path.x * oy - path.y * ox;
  let sideX: number;
  let sideY: number;
  if (Math.abs(cross) < 1e-9) {
    if (WAVE2_FLAGS.displacement_centerline === "caster_right") {
      // Perpendicular toward caster's right (sign of facing × path).
      sideX = path.y;
      sideY = -path.x;
      const rightCross = casterFacingX * path.y - casterFacingY * path.x;
      if (rightCross < 0) {
        sideX = -sideX;
        sideY = -sideY;
      }
    } else {
      // caster_facing: push along caster facing, away from caster (path origin ≈ caster).
      const away = normalize(casterFacingX, casterFacingY);
      if (away.len < 1e-12) {
        sideX = path.y;
        sideY = -path.x;
      } else {
        sideX = away.x;
        sideY = away.y;
      }
    }
  } else if (cross > 0) {
    sideX = -path.y;
    sideY = path.x;
  } else {
    sideX = path.y;
    sideY = -path.x;
  }
  const n = normalize(sideX, sideY);
  if (n.len < 1e-12) return;
  applyDisplacement(unit, n.x * tiles, n.y * tiles, c);
}

/** Ostra Seawall push-out to ring radius. */
export function applySeawallPushOut(
  unit: UnitState,
  cx: number,
  cy: number,
  toR: number,
  casterFacingX: number,
  casterFacingY: number,
  c: Constants,
  now: number,
): void {
  if (!unit.alive || isPhased(unit, now)) return;
  if (garrowBallastActive(unit, now)) return;
  const dx = unit.x - cx;
  const dy = unit.y - cy;
  const d = hypot(dx, dy);
  let nx: number;
  let ny: number;
  if (d < 1e-9) {
    if (WAVE2_FLAGS.displacement_centerline === "caster_right") {
      // Facing's right.
      nx = casterFacingY;
      ny = -casterFacingX;
      const rn = normalize(nx, ny);
      nx = rn.len < 1e-12 ? 1 : rn.x;
      ny = rn.len < 1e-12 ? 0 : rn.y;
    } else {
      const f = normalize(casterFacingX, casterFacingY);
      nx = f.len < 1e-12 ? 1 : f.x;
      ny = f.len < 1e-12 ? 0 : f.y;
    }
  } else {
    nx = dx / d;
    ny = dy / d;
  }
  const tx = cx + nx * toR;
  const ty = cy + ny * toR;
  applyDisplacement(unit, tx - unit.x, ty - unit.y, c);
}

/** Ostra Seawall pull-in: enemies farther than `toR` from the centre are pulled along the radius to `toR`. */
export function applySeawallPullIn(
  unit: UnitState,
  cx: number,
  cy: number,
  toR: number,
  c: Constants,
  now: number,
): void {
  if (!unit.alive || isPhased(unit, now)) return;
  if (garrowBallastActive(unit, now)) return;
  const d = dist(unit.x, unit.y, cx, cy);
  if (d <= toR + 1e-9) return;
  const nx = (unit.x - cx) / d;
  const ny = (unit.y - cy) / d;
  applyDisplacement(unit, cx + nx * toR - unit.x, cy + ny * toR - unit.y, c);
}

/** Guarded displacement: Ballast / phased no-op the move. */
export function applyDisplacementGuarded(
  unit: UnitState,
  dx: number,
  dy: number,
  c: Constants,
  now: number,
): ReturnType<typeof applyDisplacement> {
  return applyDisplacement(unit, dx, dy, c, now);
}

/** Step-4 DR extras: Breakwater, Seawall outside, Salt Circle. */
export function wave2DamageTakenMult(
  state: MatchState,
  target: UnitState,
  source: UnitState | null,
  now: number,
): number {
  let m = 1;
  if (!source) return m;

  // Breakwater: Ostra and allies within r of her take less from far sources.
  for (const ostra of state.units) {
    if (!ostra.alive || ostra.champ !== "ostra") continue;
    const p = kitPassive(ostra.champ);
    if (!p?.breakwater_dr || p.breakwater_r === undefined || p.breakwater_far === undefined) continue;
    if (p.off_under_break && underBreak(ostra.status, now)) continue;
    if (target.team !== ostra.team) continue;
    if (dist(target.x, target.y, ostra.x, ostra.y) > p.breakwater_r + 1e-9) continue;
    const srcD = dist(source.x, source.y, target.x, target.y);
    if (srcD > p.breakwater_far + 1e-9) m *= 1 - p.breakwater_dr;
  }

  // Seawall: allies inside take less from sources outside the circle.
  for (const f of state.ground_fields ?? []) {
    if (f.kind !== "seawall" || now >= f.end_t - 1e-12) continue;
    if (target.team !== f.team) continue;
    const selfOk = WAVE2_FLAGS.ostra_seawall_includes_self;
    if (target.id === f.owner_id && !selfOk) continue;
    if (dist(target.x, target.y, f.x, f.y) > f.radius + 1e-9) continue;
    if (dist(source.x, source.y, f.x, f.y) <= f.radius + 1e-9) continue;
    if (f.outside_dr) m *= 1 - f.outside_dr;
  }

  // Tavi Salt Circle (b): 10% DR while inside own field.
  if (target.champ === "tavi") {
    const p = kitPassive(target.champ);
    if (p?.salt_circle_dr !== undefined && !(p.off_under_break && underBreak(target.status, now))) {
      if (insideOwnSaltField(target, state, now)) m *= 1 - p.salt_circle_dr;
    }
  }

  // Vashti rework: 12% DR while standing in her own Tide.
  if (target.champ === "vashti") {
    const p = kitPassive(target.champ);
    if (p?.undertow_tide_dr !== undefined && !(p.off_under_break && underBreak(target.status, now))) {
      if (insideOwnVashtiTide(target, state, now)) m *= 1 - p.undertow_tide_dr;
    }
  }

  return m;
}

/** Distance from a point to a Tide segment field. */
function distToTideSegment(
  f: GroundField,
  x: number,
  y: number,
): number {
  const x0 = f.x0 ?? f.x;
  const y0 = f.y0 ?? f.y;
  const x1 = f.x1 ?? f.x;
  const y1 = f.y1 ?? f.y;
  const vx = x1 - x0;
  const vy = y1 - y0;
  const len2 = vx * vx + vy * vy;
  let t = len2 > 1e-18 ? ((x - x0) * vx + (y - y0) * vy) / len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const px = x0 + vx * t;
  const py = y0 + vy * t;
  return dist(x, y, px, py);
}

/** True when (x,y) lies inside a Vashti Tide field. */
export function pointInVashtiTide(
  f: GroundField,
  x: number,
  y: number,
): boolean {
  if (f.kind !== "tide_pool" && f.kind !== "wave_wake" && f.kind !== "tidal_wave") return false;
  if (f.kind === "tide_pool") return dist(x, y, f.x, f.y) <= f.radius + 1e-9;
  const half = f.half_width ?? f.radius;
  return distToTideSegment(f, x, y) <= half + 1e-9;
}

/** True while `u` stands inside one of Vashti's own live Tide zones. */
export function insideOwnVashtiTide(
  u: UnitState,
  state: MatchState,
  now: number,
): boolean {
  for (const f of state.ground_fields ?? []) {
    if (f.owner_id !== u.id) continue;
    if (f.kind !== "tide_pool" && f.kind !== "wave_wake" && f.kind !== "tidal_wave") continue;
    if (now >= f.end_t - 1e-12) continue;
    if (pointInVashtiTide(f, u.x, u.y)) return true;
  }
  return false;
}

/** Tide zone move-speed bonus for an eligible unit (Wake = owner only, corridor = all allies). */
export function vashtiTideMsBonus(
  u: UnitState,
  state: MatchState,
  now: number,
): number {
  let bonus = 0;
  for (const f of state.ground_fields ?? []) {
    if (f.kind !== "tide_pool" && f.kind !== "wave_wake" && f.kind !== "tidal_wave") continue;
    if (!f.tide_ms_pct) continue;
    if (now >= f.end_t - 1e-12) continue;
    if (u.team !== f.team) continue;
    if (f.tide_ms_owner_only && u.id !== f.owner_id) continue;
    if (!pointInVashtiTide(f, u.x, u.y)) continue;
    bonus = Math.max(bonus, f.tide_ms_pct);
  }
  return bonus;
}

/** Flooded Current enemy move-speed slow fraction. */
export function vashtiTideSlow(
  u: UnitState,
  state: MatchState,
  now: number,
): number {
  let slow = 0;
  for (const f of state.ground_fields ?? []) {
    if (f.kind !== "tidal_wave") continue;
    if (!f.tide_enemy_slow_pct) continue;
    if (now >= f.end_t - 1e-12) continue;
    if (u.team === f.team) continue;
    if (!pointInVashtiTide(f, u.x, u.y)) continue;
    slow = Math.max(slow, f.tide_enemy_slow_pct);
  }
  return slow;
}

/**
 * True while `u` stands inside one of its own live ground fields of the given kinds.
 * Shared by Tavi's Salt Circle 10% DR and her Q High Tide form swap, so both read
 * the same boundary and end-tick rules.
 */
export function insideOwnSaltField(
  u: UnitState,
  state: MatchState,
  now: number,
  kinds: readonly string[] = ["salt_ring", "tide_circle"],
): boolean {
  for (const f of state.ground_fields ?? []) {
    if (f.owner_id !== u.id) continue;
    if (!kinds.includes(f.kind)) continue;
    if (now >= f.end_t - 1e-12) continue;
    if (dist(u.x, u.y, f.x, f.y) <= f.radius + 1e-9) return true;
  }
  return false;
}

export function linksAmp(source: UnitState, target: UnitState, now: number): number {
  const p = kitPassive(source.champ);
  if (!p?.links_amp) return 1;
  if (p.off_under_break && underBreak(source.status, now)) return 1;
  if (target.links_until !== undefined && target.links_from === source.id && now < target.links_until - 1e-12) {
    return 1 + p.links_amp;
  }
  return 1;
}

export function gleaningAmp(source: UnitState, target: UnitState, now: number): number {
  const p = kitPassive(source.champ);
  if (!p?.gleaning_amp) return 1;
  if (p.off_under_break && underBreak(source.status, now)) return 1;
  const bound =
    isTaunted(target.status) ||
    isRooted(target.status) ||
    isLeashed(target.status) ||
    target.status.effects.some((e) => e.kind === "leash" && e.remaining > 0);
  if (!bound) return 1;
  return 1 + p.gleaning_amp;
}

export function fenwickLitAmp(source: UnitState, target: UnitState, now: number, isSkill: boolean): number {
  if (!isSkill) return 1;
  const p = kitPassive(source.champ);
  if (!p?.lantern_lit_amp) return 1;
  if (p.off_under_break && underBreak(source.status, now)) return 1;
  if (!hasMark(target.marks, "fenwick_lit", now)) return 1;
  return 1 + p.lantern_lit_amp;
}

export function applyLinksMark(target: UnitState, source: UnitState, now: number): void {
  const p = kitPassive(source.champ);
  if (!p?.links_amp || p.links_dur_s === undefined) return;
  if (p.off_under_break && underBreak(source.status, now)) return;
  target.links_from = source.id;
  target.links_until = now + p.links_dur_s;
}

export function grantEmpowerAutos(
  u: UnitState,
  count: number,
  duration_s: number,
  bonus: AbilityDamage,
  now: number,
): void {
  u.empower_autos = {
    remaining: count,
    until: now + duration_s,
    base: bonus.base,
    atk: bonus.atk ?? 0,
    pow: bonus.pow ?? 0,
    target_max_hp: bonus.target_max_hp,
  };
}

export function consumeEmpowerBonus(u: UnitState, now: number, targetMaxHp = 0): number {
  const e = u.empower_autos;
  if (!e || e.remaining <= 0 || now >= e.until - 1e-12) {
    u.empower_autos = undefined;
    return 0;
  }
  e.remaining -= 1;
  const bonus =
    e.base +
    e.atk * u.stats.atk +
    e.pow * u.stats.pow +
    (e.target_max_hp ? targetMaxHp * e.target_max_hp : 0);
  if (e.remaining <= 0) u.empower_autos = undefined;
  return bonus;
}

export function applyRustStack(target: UnitState, source: UnitState, now: number, count = 1): void {
  const p = kitPassive(source.champ);
  if (!p?.rust_as || p.rust_max === undefined || p.rust_dur_s === undefined) return;
  if (p.off_under_break && underBreak(source.status, now)) return;
  const current = rustStacks(target, now);
  const stacks = Math.min(p.rust_max, current + Math.max(1, count));
  target.rust_stacks = stacks;
  target.rust_until = now + p.rust_dur_s;
  target.rust_from = source.id;
}

export function rustStacks(u: UnitState, now: number): number {
  if (u.rust_until === undefined || now >= u.rust_until - 1e-12) {
    u.rust_stacks = 0;
    return 0;
  }
  return u.rust_stacks ?? 0;
}

export function rustAsPenalty(u: UnitState, now: number): number {
  const stacks = rustStacks(u, now);
  if (stacks <= 0) return 0;
  const rate = KITS.teodric?.passive.rust_as ?? 0.06;
  return stacks * rate;
}

export function rustPresShred(u: UnitState, now: number): number {
  const stacks = rustStacks(u, now);
  if (stacks <= 0) return 0;
  const rate = KITS.teodric?.passive.rust_pres ?? 0.05;
  return stacks * rate;
}

/** Effective AS including Rhythm/Brace (caller) minus Rust, floor 0.5 × stat AS. */
export function applyRustToAs(statAs: number, bonusAs: number, u: UnitState, now: number): number {
  const rust = rustAsPenalty(u, now);
  const raw = statAs * (1 + bonusAs - rust);
  return Math.max(0.5 * statAs, raw);
}

export function startHarvestMoon(u: UnitState, ab: AbilityDef, now: number, warded: boolean): void {
  const hm = ab.harvest_moon;
  if (!hm) return;
  const dur = warded ? hm.warded_duration_s : hm.duration_s;
  u.brace_until = now + dur;
  u.harvest_moon_until = now + dur;
  u.harvest_moon_splash = {
    base: hm.splash.base,
    atk: hm.splash.atk ?? 0,
    pow: hm.splash.pow ?? 0,
    r: hm.splash_r,
  };
}

export function hasShieldOrWard(u: UnitState, now: number): boolean {
  if (u.status.shield_pool > 1e-9 && u.status.shield_remaining > 1e-9) return true;
  if (now < u.status.spellward_until - 1e-12) return true;
  return false;
}

export function stopShortPose(
  ally: UnitState,
  caster: UnitState,
  enemies: UnitState[],
  stopTiles: number,
): { x: number; y: number } {
  let nearest: UnitState | null = null;
  let bestD = Infinity;
  for (const e of enemies) {
    if (!e.alive || e.team === ally.team) continue;
    const d = dist(ally.x, ally.y, e.x, e.y);
    if (d < bestD) {
      bestD = d;
      nearest = e;
    }
  }
  let fx: number;
  let fy: number;
  if (nearest) {
    const n = normalize(nearest.x - ally.x, nearest.y - ally.y);
    fx = n.len < 1e-12 ? 1 : n.x;
    fy = n.len < 1e-12 ? 0 : n.y;
  } else {
    const n = normalize(ally.x - caster.x, ally.y - caster.y);
    fx = n.len < 1e-12 ? 1 : n.x;
    fy = n.len < 1e-12 ? 0 : n.y;
  }
  return { x: ally.x - fx * stopTiles, y: ally.y - fy * stopTiles };
}

export function shieldAmount(ab: AbilityDef, source: UnitState, target: UnitState): number {
  if (!ab.shield) return 0;
  let raw = (ab.shield.base + ab.shield.pow * source.stats.pow) * skillScale(source.level);
  if (ab.shield.max_hp) {
    const hpBase = ab.shield.max_hp_from_caster ? source.max_hp : target.max_hp;
    raw += ab.shield.max_hp * hpBase;
  }
  return raw;
}

export function registerSeawall(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  now: number,
): void {
  ensureWave2State(state);
  const dur = ab.field_duration_s ?? ab.outside_circle_dr?.duration_s ?? 3;
  const r = ab.radius ?? 3;
  state.ground_fields!.push({
    kind: "seawall",
    owner_id: source.id,
    team: source.team,
    x: source.x,
    y: source.y,
    radius: r,
    end_t: now + dur,
    skill_id: ab.name,
    school: (ab.school ?? "magic") as "physical" | "magic",
    outside_dr: ab.outside_circle_dr?.pct,
  });
}

export function registerReedCurtain(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  cx: number,
  cy: number,
  now: number,
): void {
  ensureWave2State(state);
  const ws = ab.wall_segment;
  if (!ws) return;
  const to = normalize(cx - source.x, cy - source.y);
  const fx = to.len < 1e-12 ? 1 : to.x;
  const fy = to.len < 1e-12 ? 0 : to.y;
  // Perpendicular to Fenwick→point.
  const px = -fy;
  const py = fx;
  const half = ws.length / 2;
  state.reed_curtains!.push({
    owner_id: source.id,
    team: source.team,
    x0: cx - px * half,
    y0: cy - py * half,
    x1: cx + px * half,
    y1: cy + py * half,
    thickness: ws.thickness,
    end_t: now + ws.duration_s,
    skill_id: ab.name,
  });
}

/** True if segment from (ax,ay)→(bx,by) crosses an enemy reed curtain. */
export function crossesEnemyCurtain(
  state: MatchState,
  team: Team,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  now: number,
): boolean {
  return curtainFacePoint(state, team, ax, ay, bx, by, now) != null;
}

/**
 * First point on path (ax,ay)→(bx,by) that meets an enemy reed curtain,
 * projected onto the wall segment (burst / absorb face).
 */
export function curtainFacePoint(
  state: MatchState,
  team: Team,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  now: number,
): { x: number; y: number } | null {
  for (const w of state.reed_curtains ?? []) {
    if (now >= w.end_t - 1e-12) continue;
    if (w.team === team) continue;
    if (!segmentsCross(ax, ay, bx, by, w.x0, w.y0, w.x1, w.y1, w.thickness)) continue;
    const steps = 32;
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const x = ax + (bx - ax) * s;
      const y = ay + (by - ay) * s;
      if (distPointToSegment(x, y, w.x0, w.y0, w.x1, w.y1) <= w.thickness / 2 + 1e-9) {
        return closestPointOnSegment(x, y, w.x0, w.y0, w.x1, w.y1);
      }
    }
    return { x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 };
  }
  return null;
}

function segmentsCross(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  thickness: number,
): boolean {
  // Thick segment: treat as crossing if either endpoint is near the wall segment
  // or the infinite-line intersection falls within both segments.
  const d1 = distPointToSegment(ax, ay, cx, cy, dx, dy);
  const d2 = distPointToSegment(bx, by, cx, cy, dx, dy);
  if (d1 <= thickness / 2 + 1e-9 && d2 <= thickness / 2 + 1e-9) return true;
  // Proper 2D segment intersection.
  const denom = (ax - bx) * (cy - dy) - (ay - by) * (cx - dx);
  if (Math.abs(denom) < 1e-12) {
    // Parallel — check proximity along the path.
    const midX = (ax + bx) / 2;
    const midY = (ay + by) / 2;
    return distPointToSegment(midX, midY, cx, cy, dx, dy) <= thickness / 2 + 1e-9;
  }
  const t = ((ax - cx) * (cy - dy) - (ay - cy) * (cx - dx)) / denom;
  const u = -((ax - bx) * (ay - cy) - (ay - by) * (ax - cx)) / denom;
  if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) return true;
  // Thick: if closest approach within thickness.
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const x = ax + (bx - ax) * s;
    const y = ay + (by - ay) * s;
    if (distPointToSegment(x, y, cx, cy, dx, dy) <= thickness / 2 + 1e-9) return true;
  }
  return false;
}

/** Truncate line length at the first enemy curtain along the ray. */
export function lineLengthUntilCurtain(
  state: MatchState,
  caster: UnitState,
  aimNx: number,
  aimNy: number,
  length: number,
  now: number,
): number {
  const step = 0.05;
  const n = Math.max(1, Math.ceil(length / step));
  for (let i = 1; i <= n; i++) {
    const t = (i / n) * length;
    const x = caster.x + aimNx * t;
    const y = caster.y + aimNy * t;
    const prevX = caster.x + aimNx * ((i - 1) / n) * length;
    const prevY = caster.y + aimNy * ((i - 1) / n) * length;
    if (crossesEnemyCurtain(state, caster.team, prevX, prevY, x, y, now)) {
      return Math.max(0, ((i - 1) / n) * length);
    }
  }
  return length;
}

export function unitsBodyTouchPath(
  units: UnitState[],
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  width: number,
  bodyR: number,
  enemyOf: Team,
): UnitState[] {
  const len = hypot(dx, dy);
  if (len < 1e-12) return [];
  const hits: UnitState[] = [];
  for (const u of units) {
    if (!u.alive || u.team === enemyOf || u.is_decoy) continue;
    const d = distPointToSegment(u.x, u.y, ox, oy, ox + dx, oy + dy);
    if (d <= width / 2 + bodyR + 1e-9) hits.push(u);
  }
  return hits;
}

export function tryApplyFenwickLit(
  state: MatchState,
  damaged: UnitState,
  attacker: UnitState,
  now: number,
): void {
  if (attacker.team === damaged.team) return;
  if (attacker.champ === "fenwick") return; // not applied by Fenwick's own damage
  for (const fen of state.units) {
    if (!fen.alive || fen.champ !== "fenwick") continue;
    if (fen.team !== damaged.team) continue;
    const p = kitPassive(fen.champ);
    if (!p?.lantern_lit_r || p.lantern_lit_dur_s === undefined) continue;
    if (p.off_under_break && underBreak(fen.status, now)) continue;
    const isSelf = damaged.id === fen.id;
    if (isSelf && !WAVE2_FLAGS.fenwick_lit_on_self_damage) continue;
    if (!isSelf && dist(damaged.x, damaged.y, fen.x, fen.y) > p.lantern_lit_r + 1e-9) continue;
    applyMark(attacker.marks, "fenwick_lit", fen.id, now, p.lantern_lit_dur_s);
  }
}

export function applyPairChain(
  state: MatchState,
  a: UnitState,
  b: UnitState,
  duration_s: number,
  leash: number,
  mirror_pct: number,
  sourceId: UnitId,
  skill_id: string,
): void {
  for (const u of [a, b]) {
    state.pending_status.push({
      seq: state.event_seq,
      source_id: sourceId,
      target_id: u.id,
      kind: "leash",
      category: "bind",
      raw_duration: duration_s,
      school: "physical",
      skill_id,
      leash_pair_id: u.id === a.id ? b.id : a.id,
      leash_radius: leash,
      leash_mirror_pct: mirror_pct,
    });
  }
}

export function applyCageLeash(
  state: MatchState,
  target: UnitState,
  cx: number,
  cy: number,
  radius: number,
  duration_s: number,
  sourceId: UnitId,
  skill_id: string,
  school: "physical" | "magic",
): void {
  state.pending_status.push({
    seq: state.event_seq,
    source_id: sourceId,
    target_id: target.id,
    kind: "leash",
    category: "bind",
    raw_duration: duration_s,
    school,
    skill_id,
    leash_anchor_x: cx,
    leash_anchor_y: cy,
    leash_radius: radius,
  });
}

/** Pull pair-leashed units toward midpoint when separation > leash. */
export function tickPairLeashes(state: MatchState, c: Constants, now: number): void {
  const seen = new Set<string>();
  for (const u of state.units) {
    if (!u.alive) continue;
    for (const e of u.status.effects) {
      if (e.kind !== "leash" || e.remaining <= 0 || !e.leash_pair_id) continue;
      const key = [u.id, e.leash_pair_id].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      const other = state.units.find((x) => x.id === e.leash_pair_id);
      if (!other || !other.alive) continue;
      const d = dist(u.x, u.y, other.x, other.y);
      const r = e.leash_radius ?? 2;
      if (d <= r + 1e-9) continue;
      const mx = (u.x + other.x) / 2;
      const my = (u.y + other.y) / 2;
      // Pull both toward midpoint so separation becomes r.
      const half = r / 2;
      for (const [a, b] of [
        [u, other],
        [other, u],
      ] as const) {
        const n = normalize(a.x - mx, a.y - my);
        if (n.len < 1e-12) continue;
        const tx = mx + n.x * half;
        const ty = my + n.y * half;
        applyDisplacementGuarded(a, tx - a.x, ty - a.y, c, now);
        void b;
      }
    }
  }
}

/** Clamp unit to fixed cage anchor. */
export function tickCageLeashes(state: MatchState, c: Constants, now: number): void {
  for (const u of state.units) {
    if (!u.alive) continue;
    for (const e of u.status.effects) {
      if (e.kind !== "leash" || e.remaining <= 0) continue;
      if (e.leash_anchor_x === undefined || e.leash_anchor_y === undefined) continue;
      const r = e.leash_radius ?? 2.8;
      const d = dist(u.x, u.y, e.leash_anchor_x, e.leash_anchor_y);
      if (d <= r + 1e-9) continue;
      const n = normalize(u.x - e.leash_anchor_x, u.y - e.leash_anchor_y);
      const tx = e.leash_anchor_x + n.x * r;
      const ty = e.leash_anchor_y + n.y * r;
      applyDisplacementGuarded(u, tx - u.x, ty - u.y, c, now);
    }
  }
}

/** Ves R / gale drift: add Motor velocity toward field centre. */
export function galeDriftVelocity(u: UnitState, state: MatchState, now: number): { x: number; y: number } {
  let dx = 0;
  let dy = 0;
  for (const f of state.ground_fields ?? []) {
    if (f.kind !== "gale" || now >= f.end_t - 1e-12) continue;
    if (u.team === f.team) continue;
    if (!f.drift_speed) continue;
    if (dist(u.x, u.y, f.x, f.y) > f.radius + 1e-9) continue;
    // Spellward stops magic drift.
    if (now < u.status.spellward_until - 1e-12) continue;
    const n = normalize(f.x - u.x, f.y - u.y);
    if (n.len < 1e-12) continue;
    dx += n.x * f.drift_speed;
    dy += n.y * f.drift_speed;
  }
  return { x: dx, y: dy };
}

/** Ves Updraft: +MS for allies within range of a living Ves. */
export function updraftMsBonus(u: UnitState, state: MatchState, now: number): number {
  let bonus = 0;
  for (const ves of state.units) {
    if (!ves.alive || ves.champ !== "ves") continue;
    if (ves.team !== u.team) continue;
    const p = kitPassive(ves.champ);
    if (!p?.updraft_ms || p.updraft_r === undefined) continue;
    if (p.off_under_break && underBreak(ves.status, now)) continue;
    if (dist(u.x, u.y, ves.x, ves.y) <= p.updraft_r + 1e-9) {
      bonus = Math.max(bonus, p.updraft_ms);
    }
  }
  // Temporary ally_ms_buff from skills (Garrow R / Ves W).
  if (u.ms_buff_until !== undefined && now < u.ms_buff_until - 1e-12) {
    bonus += u.ms_buff_pct ?? 0;
  }
  bonus += vashtiTideMsBonus(u, state, now);
  return bonus;
}

export function grantMsBuff(u: UnitState, pct: number, duration_s: number, now: number): void {
  u.ms_buff_pct = Math.max(u.ms_buff_pct ?? 0, pct);
  u.ms_buff_until = Math.max(u.ms_buff_until ?? 0, now + duration_s);
}

/** Ysol Karmic Debt: outgoing damage is reduced while weakened. Expired windows do not leak values. */
export function applyWeaken(target: UnitState, pct: number, duration_s: number, now: number): void {
  const active = target.weaken_until !== undefined && now < target.weaken_until - 1e-12;
  const current = active ? target.weaken_pct ?? 0 : 0;
  target.weaken_pct = Math.max(current, pct);
  target.weaken_until = Math.max(active ? target.weaken_until ?? 0 : 0, now + duration_s);
}

/** Multiplier on outgoing damage from a weakened source (1 = unaffected). */
export function weakenMult(u: UnitState, now: number): number {
  if (u.weaken_until === undefined || now >= u.weaken_until - 1e-12) return 1;
  return 1 - Math.max(0, Math.min(0.9, u.weaken_pct ?? 0));
}

/** End Tavi fields when she is past the salt tether. */
export function tickSaltTether(
  state: MatchState,
  now: number,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const fields = state.ground_fields ?? [];
  const keep: GroundField[] = [];
  for (const f of fields) {
    if (f.kind !== "salt_ring" && f.kind !== "tide_circle") {
      keep.push(f);
      continue;
    }
    const owner = state.units.find((u) => u.id === f.owner_id);
    const tether = f.salt_tether ?? 5;
    if (owner && owner.alive && dist(owner.x, owner.y, f.x, f.y) > tether + 1e-9) {
      emit("field_crumble", {
        unit_id: f.owner_id,
        skill_id: f.skill_id,
        x: f.x,
        y: f.y,
        reason: "salt_tether",
      });
      // End cages anchored to this field.
      for (const u of state.units) {
        for (const e of u.status.effects) {
          if (
            e.kind === "leash" &&
            e.leash_anchor_x !== undefined &&
            Math.abs(e.leash_anchor_x - f.x) < 1e-6 &&
            Math.abs((e.leash_anchor_y ?? 0) - f.y) < 1e-6
          ) {
            e.remaining = 0;
          }
        }
      }
      continue;
    }
    if (now >= f.end_t - 1e-12 && (f.pulses_left ?? 0) <= 0) continue;
    keep.push(f);
  }
  state.ground_fields = keep;
}

export function tickGroundFieldPulses(
  state: MatchState,
  c: Constants,
  now: number,
  emit: (type: string, payload: Record<string, unknown>) => void,
  queueHit: (source: UnitState, ab: AbilityDef, hits: UnitState[], cx: number, cy: number) => void,
): void {
  for (const f of state.ground_fields ?? []) {
    if (f.pulses_left === undefined || f.pulses_left <= 0) continue;
    if (f.next_pulse_t === undefined) continue;
    const source = state.units.find((u) => u.id === f.owner_id);
    if (!source || !source.alive) {
      f.pulses_left = 0;
      continue;
    }
    const ability = (["W", "R", "Q"] as const).map((k) => abilityFor(source, k)).find((ab) => ab.name === f.skill_id);
    if (!ability) {
      f.pulses_left = 0;
      continue;
    }
    while (f.pulses_left > 0 && now + 1e-12 >= f.next_pulse_t) {
      const hits = unitsInCircle(
        state.units.filter((x) => !x.is_decoy),
        f.x,
        f.y,
        f.radius,
        c.BODY_RADIUS,
        (e) => e.team !== source.team,
        c,
        source.team,
      );
      emit("pulse", {
        unit_id: source.id,
        skill_id: f.skill_id,
        x: f.x,
        y: f.y,
        pulses_left: f.pulses_left - 1,
      });
      let pulseAb = ability;
      if (f.pulse_damage_pct !== undefined && ability.damage && ability.damage !== "none") {
        const d = ability.damage;
        pulseAb = {
          ...ability,
          damage: {
            base: d.base * f.pulse_damage_pct,
            ...(d.atk !== undefined ? { atk: d.atk * f.pulse_damage_pct } : {}),
            ...(d.pow !== undefined ? { pow: d.pow * f.pulse_damage_pct } : {}),
            ...(d.target_max_hp !== undefined
              ? { target_max_hp: d.target_max_hp * f.pulse_damage_pct }
              : {}),
          },
        };
      }
      queueHit(source, pulseAb, hits, f.x, f.y);
      // Gale: refresh slow + ensure drift field is live.
      if (f.kind === "gale" && ability.slow) {
        for (const v of hits) {
          state.pending_status.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: v.id,
            kind: "slow",
            category: "handicap",
            raw_duration: ability.pulse_interval_s ?? 0.5,
            school: ability.slow.school,
            slow: ability.slow.pct,
            skill_id: ability.name,
          });
        }
      }
      if (ability.ground_on_pulse) {
        for (const v of hits) {
          state.pending_status.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: v.id,
            kind: "grounded",
            category: "bind",
            raw_duration: ability.ground_on_pulse.duration_s,
            school: ability.ground_on_pulse.school,
            skill_id: ability.name,
          });
        }
      }
      f.pulses_left -= 1;
      f.next_pulse_t += f.pulse_interval_s ?? 0.5;
      if (f.pulses_left <= 0) break;
    }
  }
}

/**
 * One-shot ground snares (Huntress Switchback). After arming, the first enemy
 * champion inside the radius triggers damage, CC and an optional mark, then the
 * trap is spent.
 */
export function tickGroundTraps(
  state: MatchState,
  c: Constants,
  now: number,
  emit: (type: string, payload: Record<string, unknown>) => void,
  queueHit: (source: UnitState, ab: AbilityDef, hits: UnitState[], cx: number, cy: number) => void,
): void {
  for (const f of state.ground_fields ?? []) {
    if (f.kind !== "trap" || !f.trap) continue;
    if ((f.pulses_left ?? 0) <= 0) continue;
    if (now + 1e-9 < (f.arm_t ?? 0)) continue;
    const source = state.units.find((u) => u.id === f.owner_id);
    if (!source || !source.alive) {
      f.pulses_left = 0;
      f.end_t = now;
      continue;
    }
    const ability = (["W", "R", "Q"] as const)
      .map((k) => abilityFor(source, k))
      .find((ab) => ab.name === f.skill_id);
    if (!ability) {
      f.pulses_left = 0;
      f.end_t = now;
      continue;
    }
    const hits = unitsInCircle(
      state.units.filter((x) => !x.is_decoy && x.alive),
      f.x,
      f.y,
      f.radius,
      c.BODY_RADIUS,
      (e) => e.team !== source.team,
      c,
      source.team,
    );
    if (!hits.length) continue;
    f.pulses_left = 0;
    f.end_t = now;
    emit("trap_trigger", {
      unit_id: source.id,
      skill_id: f.skill_id,
      x: f.x,
      y: f.y,
      targets: hits.map((h) => h.id),
    });
    for (const v of hits) {
      const marked = v.marks.some((m) => m.expires_t > now);
      const mult = marked ? (f.trap.bonus_vs_marked ?? 1) : 1;
      const dmg = f.trap.damage;
      const scaled: AbilityDef = {
        ...ability,
        damage: {
          base: dmg.base * mult,
          ...(dmg.atk !== undefined ? { atk: dmg.atk * mult } : {}),
          ...(dmg.pow !== undefined ? { pow: dmg.pow * mult } : {}),
          ...(dmg.target_max_hp !== undefined ? { target_max_hp: dmg.target_max_hp * mult } : {}),
        },
        slow: undefined,
        cc: [],
      };
      queueHit(source, scaled, [v], f.x, f.y);
      for (const cc of f.trap.cc ?? []) {
        let kindStr = cc.kind.toLowerCase();
        if (kindStr === "time-stop" || kindStr === "time_stop") kindStr = "timestop";
        state.pending_status.push({
          seq: state.event_seq,
          source_id: source.id,
          target_id: v.id,
          kind: kindStr as import("./status.js").CcKind,
          category: cc.category.toLowerCase() as import("./status.js").CcCategory,
          raw_duration: cc.duration_s + (marked ? (f.trap.marked_cc_bonus_s ?? 0) : 0),
          school: cc.school ?? ability.school ?? "magic",
          skill_id: f.skill_id,
        });
      }
      if (f.trap.mark) {
        applyMark(v.marks, f.trap.mark.kind, source.id, now, f.trap.mark.duration_s);
        emit("mark_apply", {
          target_id: v.id,
          kind: f.trap.mark.kind,
          source_id: source.id,
          duration: f.trap.mark.duration_s,
        });
      }
    }
  }
}

export function pruneWave2Fields(state: MatchState, now: number): void {
  if (state.reed_curtains) {
    state.reed_curtains = state.reed_curtains.filter((w) => now < w.end_t - 1e-12);
  }
  if (state.ground_fields) {
    state.ground_fields = state.ground_fields.filter((f) => {
      if ((f.pulses_left ?? 0) > 0) return true;
      return now < f.end_t - 1e-12;
    });
  }
}

export function stripSlowsOnly(u: UnitState): string[] {
  const removed: string[] = [];
  const keep: StatusInstance[] = [];
  for (const e of u.status.effects) {
    if (e.kind === "slow") removed.push(e.kind);
    else keep.push(e);
  }
  u.status.effects = keep;
  return removed;
}

export function startPhased(
  u: UnitState,
  duration_s: number,
  now: number,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  u.phased_until = now + duration_s;
  emit("phased_start", { unit_id: u.id, duration_s, until: u.phased_until });
}

export function abilityBonusRaw(bonus: AbilityDamage, atk: number, pow: number): number {
  return bonus.base + (bonus.atk ?? 0) * atk + (bonus.pow ?? 0) * pow;
}

export { abilityBaseRaw };


// ---------------------------------------------------------------------------
// Cairn Toss (Brannoch W): ally throw
// ---------------------------------------------------------------------------

/**
 * Ally the caster would throw: champion within `ally_range`, not in its own sanctuary, HP >= 35 %,
 * able to be moved. Prefers an ally whose R is ready, then highest damage stats, then lowest index.
 * Shared by the sim (cast legality / resolve) and the AI so both agree on who flies.
 */
export function pickThrowAlly(state: MatchState, caster: UnitState, ab: AbilityDef, c: Constants): UnitState | null {
  const th = ab.throw_ally;
  if (!th) return null;
  const now = state.t;
  let best: UnitState | null = null;
  let bestR = false;
  let bestDmg = -Infinity;
  for (const a of state.units) {
    if (!a.alive || a.is_decoy || a.team !== caster.team || a.id === caster.id) continue;
    if (dist(caster.x, caster.y, a.x, a.y) > th.ally_range + 1e-9) continue;
    if (inOwnSanctuary(a.team, a.x, a.y, c)) continue;
    if (a.hp < 0.35 * a.max_hp - 1e-9) continue;
    if (a.thrown || isPhased(a, now) || garrowBallastActive(a, now)) continue;
    if (isHardLocked(a.status) || isRooted(a.status) || isBanished(a.status) || isTimeStopped(a.status)) continue;
    const rReady = a.cd_r <= 1e-9 && a.level >= rMinLevel(state);
    const dmg = a.stats.atk + a.stats.pow;
    const better =
      !best ||
      (rReady && !bestR) ||
      (rReady === bestR && (dmg > bestDmg + 1e-9 || (Math.abs(dmg - bestDmg) <= 1e-9 && a.index < best.index)));
    if (better) {
      best = a;
      bestR = rReady;
      bestDmg = dmg;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Smoke Drink (Calder W): a cloud that hides the caster's side from outside targeting
// ---------------------------------------------------------------------------

export function registerSmoke(
  state: MatchState,
  caster: UnitState,
  ab: AbilityDef,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const sm = ab.smoke!;
  ensureWave2State(state);
  state.ground_fields!.push({
    kind: "smoke",
    owner_id: caster.id,
    team: caster.team,
    x: caster.x,
    y: caster.y,
    radius: sm.radius,
    end_t: state.t + sm.duration_s,
    skill_id: ab.name,
    school: "magic",
  });
  emit("smoke_start", { unit_id: caster.id, skill_id: ab.name, x: caster.x, y: caster.y, radius: sm.radius, duration_s: sm.duration_s });
}

/**
 * True when `target` stands in a live smoke cloud of its own team and `attacker` (an enemy) stands outside
 * that cloud: targeted skills and autos cannot pick it. Area skills ignore this.
 */
export function smokeBlocks(state: MatchState, attacker: UnitState, target: UnitState): boolean {
  const fields = state.ground_fields;
  if (!fields || fields.length === 0 || attacker.team === target.team) return false;
  // Lantern-Lit true sight: a live fenwick_lit mark from an ally whose passive has lit_reveals_smoke pierces smoke.
  for (const m of target.marks) {
    if (m.kind !== "fenwick_lit" || m.expires_t <= state.t) continue;
    const owner = state.units.find((u) => u.id === m.source_id);
    if (!owner || owner.team !== attacker.team) continue;
    const p = kitPassive(owner.champ);
    if (p?.lit_reveals_smoke && !(p.off_under_break && underBreak(owner.status, state.t))) {
      return false;
    }
  }
  for (const f of fields) {
    if (f.kind !== "smoke" || f.team !== target.team || state.t >= f.end_t - 1e-12) continue;
    if (dist(target.x, target.y, f.x, f.y) > f.radius + 1e-9) continue;
    if (dist(attacker.x, attacker.y, f.x, f.y) > f.radius + 1e-9) return true;
  }
  return false;
}

/** Cast reach for a skill: Cairn Toss reaches `throw_ally.range` only while an ally can be thrown. */
export function castReach(state: MatchState, caster: UnitState, ab: AbilityDef, c: Constants): number {
  return ab.throw_ally && pickThrowAlly(state, caster, ab, c) ? ab.throw_ally.range : ab.range;
}

// ---------------------------------------------------------------------------
// Wall pin: any displacement into an enemy Reed Curtain stops at the wall and stuns
// ---------------------------------------------------------------------------

export const WALL_PIN_STUN_S = 1.0;
export const WALL_PIN_SKILL = "Reed Curtain pin";

/**
 * Run `move` (any displacement of `unit`); if the unit's straight path crossed an enemy-team curtain
 * it is stopped just short of the wall and stunned WALL_PIN_STUN_S, credited to `sourceId`.
 * Units that start inside the wall band are not pinned (they were not displaced *into* it).
 */
export function withWallPin(
  state: MatchState,
  unit: UnitState,
  sourceId: UnitId,
  c: Constants,
  emit: ((type: string, payload: Record<string, unknown>) => void) | undefined,
  move: () => void,
): void {
  const x0 = unit.x;
  const y0 = unit.y;
  move();
  const walls = state.reed_curtains;
  if (!walls?.length || !unit.alive) return;
  const x1 = unit.x;
  const y1 = unit.y;
  if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 1e-9) return;
  const N = 64;
  let stop = -1; // sample index to stop at
  let hitWall = false;
  for (const w of walls) {
    if (state.t >= w.end_t - 1e-12 || w.team === unit.team) continue;
    const band = w.thickness / 2 + c.BODY_RADIUS;
    if (distPointToSegment(x0, y0, w.x0, w.y0, w.x1, w.y1) <= band + 1e-9) continue;
    for (let i = 1; i <= N; i++) {
      const f = i / N;
      if (distPointToSegment(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, w.x0, w.y0, w.x1, w.y1) <= band + 1e-9) {
        if (!hitWall || i - 1 < stop) stop = i - 1;
        hitWall = true;
        break;
      }
    }
  }
  if (!hitWall) return;
  const f = stop / N;
  unit.x = x0 + (x1 - x0) * f;
  unit.y = y0 + (y1 - y0) * f;
  state.pending_status.push({
    seq: state.event_seq,
    source_id: sourceId,
    target_id: unit.id,
    kind: "stun",
    category: "lock",
    raw_duration: WALL_PIN_STUN_S,
    school: "physical",
    skill_id: WALL_PIN_SKILL,
  });
  emit?.("wall_pin", { unit_id: unit.id, source_id: sourceId, x: unit.x, y: unit.y });
}
