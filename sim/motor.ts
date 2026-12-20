import { LEASH_RADIUS } from "./config.js";
import type { Constants } from "./constants.js";
import { clipMove, type ClipReason } from "./map.js";
import { dist, hypot, normalize } from "./math.js";
import { isMovementFrozen } from "./passives.js";
import {
  hasKind,
  isBanished,
  isLeashed,
  isRooted,
  isTimeStopped,
  leashSourceId,
  strongestSlow,
} from "./status.js";
import type { MatchState, Team, UnitId, UnitState, Vec2 } from "./types.js";
import { isBackliner } from "./ai/formation.js";
import { activeBlueprint } from "./strategy.js";
import { underBreak } from "./status.js";
import { KITS } from "../data/champions/kits.js";

/** Inline wave-2 phased check (avoid motor↔wave2 import cycle). */
function unitPhased(u: UnitState, now: number): boolean {
  return u.phased_until !== undefined && now < u.phased_until - 1e-12;
}

function unitBallastActive(u: UnitState, now: number): boolean {
  const p = KITS[u.stolen_r?.champ ?? u.champ]?.passive; // Spell Thief: a stolen Breach carries its travel window
  if (!p?.ballast) return false;
  if (p.off_under_break && underBreak(u.status, now)) return false;
  if (u.breach_travel_until === undefined || u.breach_travel_from === undefined) return false;
  return now + 1e-12 >= u.breach_travel_from && now < u.breach_travel_until - 1e-12;
}

function localGaleDrift(u: UnitState, state: MatchState, now: number): Vec2 {
  let dx = 0;
  let dy = 0;
  for (const f of state.ground_fields ?? []) {
    if (f.kind !== "gale" || now >= f.end_t - 1e-12) continue;
    if (u.team === f.team || !f.drift_speed) continue;
    if (dist(u.x, u.y, f.x, f.y) > f.radius + 1e-9) continue;
    if (now < u.status.spellward_until - 1e-12) continue;
    const n = normalize(f.x - u.x, f.y - u.y);
    if (n.len < 1e-12) continue;
    dx += n.x * f.drift_speed;
    dy += n.y * f.drift_speed;
  }
  return { x: dx, y: dy };
}

function localUpdraftMs(u: UnitState, state: MatchState, now: number): number {
  let bonus = 0;
  for (const ves of state.units) {
    if (!ves.alive || ves.champ !== "ves" || ves.team !== u.team) continue;
    const p = KITS[ves.champ]?.passive;
    if (!p?.updraft_ms || p.updraft_r === undefined) continue;
    if (p.off_under_break && underBreak(ves.status, now)) continue;
    if (dist(u.x, u.y, ves.x, ves.y) <= p.updraft_r + 1e-9) bonus = Math.max(bonus, p.updraft_ms);
  }
  if (u.ms_buff_until !== undefined && now < u.ms_buff_until - 1e-12) {
    bonus += u.ms_buff_pct ?? 0;
  }
  return bonus;
}

/** Distance from a point to a Vashti Tide segment (inline to avoid motor↔wave2 cycle). */
function distToTideSegmentLocal(
  f: { x0?: number; y0?: number; x1?: number; y1?: number; x: number; y: number },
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
  return dist(x, y, x0 + vx * t, y0 + vy * t);
}

function localTideMs(u: UnitState, state: MatchState, now: number): number {
  let bonus = 0;
  for (const f of state.ground_fields ?? []) {
    if (f.kind !== "tide_pool" && f.kind !== "wave_wake" && f.kind !== "tidal_wave") continue;
    if (!f.tide_ms_pct || now >= f.end_t - 1e-12) continue;
    if (u.team !== f.team) continue;
    if (f.tide_ms_owner_only && u.id !== f.owner_id) continue;
    const inside =
      f.kind === "tide_pool"
        ? dist(u.x, u.y, f.x, f.y) <= f.radius + 1e-9
        : distToTideSegmentLocal(f, u.x, u.y) <= (f.half_width ?? f.radius) + 1e-9;
    if (inside) bonus = Math.max(bonus, f.tide_ms_pct);
  }
  return bonus;
}

function localTideSlow(u: UnitState, state: MatchState, now: number): number {
  let slow = 0;
  for (const f of state.ground_fields ?? []) {
    if (f.kind !== "tidal_wave") continue;
    if (!f.tide_enemy_slow_pct || now >= f.end_t - 1e-12) continue;
    if (u.team === f.team) continue;
    if (distToTideSegmentLocal(f, u.x, u.y) <= (f.half_width ?? f.radius) + 1e-9) {
      slow = Math.max(slow, f.tide_enemy_slow_pct);
    }
  }
  return slow;
}

function combinedSlow(u: UnitState, state: MatchState, now: number): number {
  const statusSlow = strongestSlow(u.status);
  const tideSlow = localTideSlow(u, state, now);
  if (tideSlow <= 0) return statusSlow;
  return 1 - (1 - statusSlow) * (1 - tideSlow);
}

/** Pose snapshot at the start of the motor phase (L1899). */
export interface PhasePose {
  id: UnitId;
  x: number;
  y: number;
  alive: boolean;
  team: Team;
}

export interface SteerResult {
  unit: UnitState;
  clipped: boolean;
  reason: ClipReason;
}

/**
 * Soft ally separation (G6): within SEPARATION_RADIUS, allies only, steering only.
 */
export function separationSteer(
  unit: UnitState,
  allies: UnitState[],
  c: Constants,
  spread: { r: number; k: number } | null = null,
): Vec2 {
  let sx = 0;
  let sy = 0;
  const r = spread?.r ?? c.SEPARATION_RADIUS;
  const strength = c.SEPARATION_STRENGTH * (spread?.k ?? 1);
  for (const a of allies) {
    if (a.id === unit.id || !a.alive) continue;
    const d = dist(unit.x, unit.y, a.x, a.y);
    if (d <= 0 || d >= r) continue;
    const n = normalize(unit.x - a.x, unit.y - a.y);
    const mag = strength * (1 - d / r);
    sx += n.x * mag;
    sy += n.y * mag;
  }
  return { x: sx, y: sy };
}

const SPREAD_INTENTS = new Set(["Chase", "Approach", "Engage", "Kite", "Peel"]);

/** exp teamfight round 3 `spread` or Teamfight Blueprint `spacing`: wider separation while fighting. */
function fightSpread(state: MatchState, unit: UnitState): { r: number; k: number } | null {
  if (!SPREAD_INTENTS.has(unit.intent)) return null;
  const bp = activeBlueprint(state, unit.team);
  if (bp) {
    const posScale = 0.85 + 0.003 * unit.attrs.positioning;
    if (bp.spacing === "tight") {
      return { r: 0.65 * posScale, k: 0.7 };
    }
    if (bp.spacing === "wide") {
      return { r: 1.75 * posScale, k: isBackliner(unit) ? 2.0 : 1.5 };
    }
    return { r: 1.10 * posScale, k: isBackliner(unit) ? 1.3 : 1.0 };
  }
  if (!state.config?.teamfight?.spread) return null;
  return { r: 1.2, k: isBackliner(unit) ? 1.5 : 1 };
}

function flankMsMult(unit: UnitState, t: number, c: Constants, state?: MatchState): number {
  const arenaMs = state?.config?.arena_effect === "mire" ? 0.8 : 1;
  return arenaMs * (unit.flank_buff_until > t + 1e-12 ? 1 + c.BUFF_MS : 1) * (unit.card?.ms ?? 1) * (unit.milestone?.ms ?? 1) * (unit.strategy?.ms ?? 1);
}

export function desiredVelocity(
  unit: UnitState,
  c: Constants,
  sep: Vec2,
  now = 0,
  state?: MatchState,
): Vec2 {
  const updraft = state ? localUpdraftMs(unit, state, now) : 0;
  const tideMs = state ? localTideMs(unit, state, now) : 0;
  const ms = unit.stats.ms * flankMsMult(unit, now, c, state) * (1 + updraft + tideMs);
  let dx = 0;
  let dy = 0;
  if (unit.waypoint) {
    const n = normalize(unit.waypoint.x - unit.x, unit.waypoint.y - unit.y);
    dx = n.x * ms;
    dy = n.y * ms;
  }
  dx += sep.x;
  dy += sep.y;
  const drift = state ? localGaleDrift(unit, state, now) : { x: 0, y: 0 };
  dx += drift.x;
  dy += drift.y;
  const slow = state ? combinedSlow(unit, state, now) : strongestSlow(unit.status);
  const driftMag = hypot(drift.x, drift.y);
  const maxMs = ms * (1 - slow) + driftMag;
  const speed = hypot(dx, dy);
  if (speed > maxMs && speed > 0 && driftMag < 1e-9) {
    const s = maxMs / speed;
    dx *= s;
    dy *= s;
  }
  return { x: dx, y: dy };
}

function isMovementLocked(unit: UnitState): boolean {
  if (isTimeStopped(unit.status)) return true;
  if (isBanished(unit.status)) return true;
  if (isRooted(unit.status)) return true;
  if (isMovementFrozen(unit.status)) return true;
  return false;
}

/** Apply a desired delta with clip; on block, slide along the face (axis + perpendicular). */
function moveWithSlide(
  unit: UnitState,
  dx: number,
  dy: number,
  c: Constants,
): SteerResult {
  const direct = clipMove(unit.team, unit.x, unit.y, unit.x + dx, unit.y + dy, c);
  if (!direct.clipped) {
    unit.x = direct.x;
    unit.y = direct.y;
    return { unit, clipped: false, reason: null };
  }
  // Commit partial progress onto the contact face, then slide tangentially from there
  // so the unit stays pressed against the obstacle while y/x changes (OQ-3).
  const cx = direct.x;
  const cy = direct.y;
  const remain = Math.max(0, hypot(dx, dy) - hypot(cx - unit.x, cy - unit.y));

  const len = hypot(dx, dy);
  const px = len > 1e-12 ? (-dy / len) * remain : 0;
  const py = len > 1e-12 ? (dx / len) * remain : 0;

  type Cand = { x: number; y: number; clipped: boolean; reason: ClipReason; score: number };
  const cands: Cand[] = [];
  const pushCand = (x0: number, y0: number, x1: number, y1: number) => {
    const r = clipMove(unit.team, x0, y0, x1, y1, c);
    cands.push({
      x: r.x,
      y: r.y,
      clipped: true,
      reason: r.reason ?? direct.reason,
      score: hypot(r.x - unit.x, r.y - unit.y),
    });
  };
  // From contact: full remaining step along ±tangent, and axis-aligned slides
  pushCand(cx, cy, cx + px, cy + py);
  pushCand(cx, cy, cx - px, cy - py);
  pushCand(cx, cy, cx + remain * Math.sign(dx || 0), cy);
  pushCand(cx, cy, cx, cy + remain * Math.sign(dy || 0));
  // Also try pure axis slides from the pre-clip origin (covers glancing hits)
  pushCand(unit.x, unit.y, unit.x + dx, unit.y);
  pushCand(unit.x, unit.y, unit.x, unit.y + dy);
  cands.push({
    x: cx,
    y: cy,
    clipped: true,
    reason: direct.reason,
    score: hypot(cx - unit.x, cy - unit.y),
  });

  cands.sort((a, b) => b.score - a.score);
  const best = cands[0]!;
  unit.x = best.x;
  unit.y = best.y;
  if (best.score < 1e-9) {
    unit.vx = 0;
    unit.vy = 0;
  }
  return { unit, clipped: true, reason: best.reason };
}

function fearSource(state: MatchState, unit: UnitState): UnitState | null {
  const e = unit.status.effects.find((x) => x.kind === "fear" && x.remaining > 0);
  if (!e) return null;
  return state.units.find((u) => u.id === e.source_id) ?? null;
}

/**
 * Hex steer target (Appendix R #2 L1899):
 * centroid of ALL living same-team units excluding the hexed unit itself,
 * from phase-start positions (recomputed every tick). No radius filter.
 * If no other living allies → own spawn pad centre (BLUE_SPAWN / RED_SPAWN).
 */
export function hexSteerTarget(
  unit: { id: UnitId; team: Team },
  phaseStart: readonly PhasePose[],
  c: Constants,
): Vec2 {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const p of phaseStart) {
    if (!p.alive || p.team !== unit.team || p.id === unit.id) continue;
    sx += p.x;
    sy += p.y;
    n += 1;
  }
  if (n === 0) {
    const pad = unit.team === "blue" ? c.BLUE_SPAWN : c.RED_SPAWN;
    return { x: pad[0]!, y: pad[1]! };
  }
  return { x: sx / n, y: sy / n };
}

/**
 * AI pillar avoidance slide: when an AI unit's direct step clips a pillar face,
 * commit progress to the contact face and slide along it toward whichever corner
 * gives the shorter 2-leg detour to the waypoint (tie-breaking toward map centre).
 * Strictly decreases the chosen detour each tick, so it never oscillates.
 */
function slideAroundPillar(
  unit: UnitState,
  nx: number,
  ny: number,
  direct: { x: number; y: number; clipped: boolean; reason: ClipReason },
  c: Constants,
): SteerResult {
  const stepLen = hypot(nx - unit.x, ny - unit.y);
  const cx = direct.x;
  const cy = direct.y;
  const remain = Math.max(0, stepLen - hypot(cx - unit.x, cy - unit.y));
  if (remain <= 1e-9) {
    unit.x = cx;
    unit.y = cy;
    unit.vx = 0;
    unit.vy = 0;
    return { unit, clipped: true, reason: direct.reason };
  }

  let pillar: Constants["PILLARS"][number] = c.PILLARS[0];
  let bestDist = Infinity;
  for (const p of c.PILLARS) {
    const px = Math.max(p.x0, Math.min(p.x1 + 1, nx));
    const py = Math.max(p.y0, Math.min(p.y1 + 1, ny));
    const d = hypot(nx - px, ny - py);
    if (d < bestDist) {
      bestDist = d;
      pillar = p;
    }
  }

  const wx = unit.waypoint?.x ?? nx;
  const wy = unit.waypoint?.y ?? ny;
  const minX = pillar.x0;
  const maxX = pillar.x1 + 1;
  const minY = pillar.y0;
  const maxY = pillar.y1 + 1;

  const onWestOrEast = cx <= minX + 1e-5 || cx >= maxX - 1e-5;
  const onNorthOrSouth = cy <= minY + 1e-5 || cy >= maxY - 1e-5;
  const preferVertical = onWestOrEast && (!onNorthOrSouth || Math.abs(nx - unit.x) >= Math.abs(ny - unit.y));

  let sdx = 0;
  let sdy = 0;
  if (preferVertical) {
    const topY = minY - 0.1;
    const botY = maxY + 0.1;
    const costTop = Math.abs(cy - topY) + Math.abs(wy - topY);
    const costBot = Math.abs(cy - botY) + Math.abs(wy - botY);
    const goDown =
      Math.abs(costBot - costTop) > 1e-6
        ? costBot < costTop
        : Math.abs(botY - c.MAP_H / 2) <= Math.abs(topY - c.MAP_H / 2);
    sdy = goDown ? remain : -remain;
  } else {
    const leftX = minX - 0.1;
    const rightX = maxX + 0.1;
    const costLeft = Math.abs(cx - leftX) + Math.abs(wx - leftX);
    const costRight = Math.abs(cx - rightX) + Math.abs(wx - rightX);
    const goRight =
      Math.abs(costRight - costLeft) > 1e-6
        ? costRight < costLeft
        : Math.abs(rightX - c.MAP_W / 2) <= Math.abs(leftX - c.MAP_W / 2);
    sdx = goRight ? remain : -remain;
  }

  let slid = clipMove(unit.team, cx, cy, cx + sdx, cy + sdy, c);
  if (hypot(slid.x - cx, slid.y - cy) < 1e-6) {
    slid = clipMove(unit.team, cx, cy, cx - sdx, cy - sdy, c);
  }

  const movedX = slid.x - unit.x;
  const movedY = slid.y - unit.y;
  unit.x = slid.x;
  unit.y = slid.y;
  if (hypot(movedX, movedY) < 1e-9) {
    unit.vx = 0;
    unit.vy = 0;
  } else {
    unit.vx = movedX / c.DT;
    unit.vy = movedY / c.DT;
  }
  return { unit, clipped: true, reason: direct.reason };
}

/**
 * Integrate one unit's ordinary steering for this tick, then clip (G12 first half).
 * Fear / hex override the Unit Brain (Appendix R #2 OQ-3).
 */
export function integrateSteering(
  state: MatchState,
  unit: UnitState,
  c: Constants,
  /** Motor-phase start poses; required for hex (L1899). Defaults to live state (tests). */
  phaseStart?: readonly PhasePose[],
): SteerResult {
  if (!unit.alive) {
    unit.vx = 0;
    unit.vy = 0;
    return { unit, clipped: false, reason: null };
  }

  if (isTimeStopped(unit.status) || isBanished(unit.status) || isMovementFrozen(unit.status)) {
    unit.vx = 0;
    unit.vy = 0;
    return { unit, clipped: false, reason: null };
  }

  // Quill phased: cannot move.
  if (unitPhased(unit, state.t)) {
    unit.vx = 0;
    unit.vy = 0;
    return { unit, clipped: false, reason: null };
  }

  if (isRooted(unit.status)) {
    unit.vx = 0;
    unit.vy = 0;
    return { unit, clipped: false, reason: null };
  }

  // Fear: flee directly away from source at current MS (fear adds no slow)
  if (hasKind(unit.status, "fear")) {
    const src = fearSource(state, unit);
    if (!src) {
      unit.vx = 0;
      unit.vy = 0;
      return { unit, clipped: false, reason: null };
    }
    const n = normalize(unit.x - src.x, unit.y - src.y);
    const ms =
      unit.stats.ms * flankMsMult(unit, state.t, c, state) * (1 - strongestSlow(unit.status));
    const dx = n.x * ms * c.DT;
    const dy = n.y * ms * c.DT;
    unit.vx = n.x * ms;
    unit.vy = n.y * ms;
    return moveWithSlide(unit, dx, dy, c);
  }

  // Hex: walk to living-ally centroid (or own pad) at MS after slows (35% hex).
  // Skips the Unit Brain. Destination from phase-start poses (L1899).
  if (hasKind(unit.status, "hex")) {
    const poses =
      phaseStart ??
      state.units.map((u) => ({
        id: u.id,
        x: u.x,
        y: u.y,
        alive: u.alive,
        team: u.team,
      }));
    const dest = hexSteerTarget(unit, poses, c);
    const n = normalize(dest.x - unit.x, dest.y - unit.y);
    const ms =
      unit.stats.ms *
      flankMsMult(unit, state.t, c, state) *
      (1 + localUpdraftMs(unit, state, state.t) + localTideMs(unit, state, state.t)) *
      (1 - combinedSlow(unit, state, state.t));
    const dx = n.x * ms * c.DT;
    const dy = n.y * ms * c.DT;
    unit.vx = n.x * ms;
    unit.vy = n.y * ms;
    return moveWithSlide(unit, dx, dy, c);
  }

  // Hard-lock in place during an active cast windup (skillshots originate from cast pose).
  if (unit.cast_left > 1e-12 || unit.cast_skill) {
    unit.vx = 0;
    unit.vy = 0;
    return { unit, clipped: false, reason: null };
  }

  if (isMovementLocked(unit)) {
    unit.vx = 0;
    unit.vy = 0;
    return { unit, clipped: false, reason: null };
  }

  const allies = state.units.filter((u) => u.team === unit.team && u.alive);
  allies.sort((a, b) => a.index - b.index);

  const sep = separationSteer(unit, allies, c, fightSpread(state, unit));
  // Idle separation (no waypoint) starts after 1.0 s so early geometry casts
  // (OQ-4/5 at t≈0.8) keep authored poses; L1905 still separates by t=1.9.
  const idleSepOn = state.t >= 1.0 - 1e-12;
  const drift = localGaleDrift(unit, state, state.t);
  const vel = unit.waypoint
    ? desiredVelocity(unit, c, sep, state.t, state)
    : idleSepOn
      ? (() => {
          const slow = combinedSlow(unit, state, state.t);
          const updraft = localUpdraftMs(unit, state, state.t) + localTideMs(unit, state, state.t);
          const maxMs =
            unit.stats.ms * flankMsMult(unit, state.t, c, state) * (1 + updraft) * (1 - slow);
          let dx = sep.x + drift.x;
          let dy = sep.y + drift.y;
          if (hypot(dx, dy) <= 1e-12) return { x: 0, y: 0 };
          if (hypot(sep.x, sep.y) > maxMs && hypot(sep.x, sep.y) > 0) {
            const s = maxMs / hypot(sep.x, sep.y);
            dx = sep.x * s + drift.x;
            dy = sep.y * s + drift.y;
          }
          return { x: dx, y: dy };
        })()
      : { x: drift.x, y: drift.y };
  unit.vx = vel.x;
  unit.vy = vel.y;
  if (!unit.waypoint && vel.x === 0 && vel.y === 0) {
    return { unit, clipped: false, reason: null };
  }

  let nx = unit.x + vel.x * c.DT;
  let ny = unit.y + vel.y * c.DT;

  if (isLeashed(unit.status)) {
    const leashFx = unit.status.effects.find((e) => e.kind === "leash" && e.remaining > 0);
    if (leashFx?.leash_anchor_x !== undefined && leashFx.leash_anchor_y !== undefined) {
      const r = leashFx.leash_radius ?? LEASH_RADIUS;
      const d = dist(nx, ny, leashFx.leash_anchor_x, leashFx.leash_anchor_y);
      if (d > r) {
        const n = normalize(nx - leashFx.leash_anchor_x, ny - leashFx.leash_anchor_y);
        nx = leashFx.leash_anchor_x + n.x * r;
        ny = leashFx.leash_anchor_y + n.y * r;
      }
    } else if (leashFx?.leash_pair_id) {
      // Pair chain: midpoint pull is applied in tickPairLeashes; skip source clamp.
    } else {
      const sid = leashSourceId(unit.status);
      const src = sid ? state.units.find((u) => u.id === sid) : null;
      if (src && src.alive) {
        const r = leashFx?.leash_radius ?? LEASH_RADIUS;
        const d = dist(nx, ny, src.x, src.y);
        if (d > r) {
          const n = normalize(nx - src.x, ny - src.y);
          nx = src.x + n.x * r;
          ny = src.y + n.y * r;
        }
      }
    }
  }

  const clipped = clipMove(unit.team, unit.x, unit.y, nx, ny, c);
  if (clipped.clipped && clipped.reason === "pillar" && state.config?.ai_enabled) {
    return slideAroundPillar(unit, nx, ny, clipped, c);
  }
  unit.x = clipped.x;
  unit.y = clipped.y;
  if (clipped.clipped) {
    unit.vx = 0;
    unit.vy = 0;
  }
  return { unit, clipped: clipped.clipped, reason: clipped.reason };
}

/**
 * Apply one displacement (G12): from current pos, add (dx,dy), clip individually.
 */
export function applyDisplacement(
  unit: UnitState,
  dx: number,
  dy: number,
  c: Constants,
  now?: number,
): SteerResult {
  if (!unit.alive) return { unit, clipped: false, reason: null };
  if (isRooted(unit.status)) return { unit, clipped: false, reason: null };
  const t = now ?? 0;
  if (now !== undefined) {
    if (unitPhased(unit, t)) return { unit, clipped: false, reason: null };
    if (unitBallastActive(unit, t)) return { unit, clipped: false, reason: null };
  }
  const nx = unit.x + dx;
  const ny = unit.y + dy;
  const clipped = clipMove(unit.team, unit.x, unit.y, nx, ny, c);
  unit.x = clipped.x;
  unit.y = clipped.y;
  return { unit, clipped: clipped.clipped, reason: clipped.reason };
}

/** Advance scripted motor waypoint if arrived. */
export function advanceScriptedWaypoint(unit: UnitState, c: Constants, arriveR: number): void {
  if (!unit.waypoint) return;
  if (dist(unit.x, unit.y, unit.waypoint.x, unit.waypoint.y) <= arriveR) {
    unit.scripted_wp_i += 1;
  }
  void c;
}
