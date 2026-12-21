/**
 * Procedural combat VFX engine for the MOBA Exhibition renderer.
 *
 * Two passes are exported for MobaCanvas:
 *  - drawFightGroundFx: layered anticipation telegraphs (look-ahead from known
 *    replay events), release pulses and lingering aftermath decals under models.
 *  - drawFightForegroundAbilityFx: cast flashes, shape-specific beams / waves /
 *    lobs / dash trails / support pulses + runner auras for charge/recall/respawn.
 *
 * Every champion maps to a palette/theme/attack style (fight-styles.ts) and the
 * shared ability definition (shape/range/width/radius/tags), so all 30 kits get a
 * readable, distinct flourish. Timing is strictly derived from replay event
 * timestamps, making playback and scrubbing deterministic. Presentation-only.
 */
import { abilityForChampion } from "@sim/moba/index";
import type { AbilityDef } from "../../../data/champions/kits.js";
import type { MobaChampionFrame, MobaEvent, MobaFrame, MobaTeam } from "@sim/moba/index";
import type { ChampionVisualAssets } from "./champ-visuals";
import {
  GOLD,
  GOLD_RGB,
  GROUND_Y,
  PX,
  SUPPORT,
  TEAM_COLOR,
  abilityPalette,
  champProfile,
  clamp01,
  clamp,
  diamondPath,
  easeOutQuint,
  lerp,
  plusPath,
  shadeGroundDisc,
  starPath,
  strokeGroundRing,
  triPath,
  washGroundDisc,
  wx,
  wy,
  type ChampFxProfile,
  type FightPalette,
} from "./fight-styles";

export interface FightVisualContext {
  ctx: CanvasRenderingContext2D;
  assets: ChampionVisualAssets;
  frames: MobaFrame[];
  events: MobaEvent[];
  time: number;
  prev: MobaFrame;
  next: MobaFrame;
  alpha: number;
  idx: number;
  facingPaths: Array<Record<string, 1 | -1>>;
}

// ---------------------------------------------------------------------------
// Event / geometry helpers
// ---------------------------------------------------------------------------

export function lowerBoundTime(events: MobaEvent[], t: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function eventNum(ev: MobaEvent, key: string, fallback = NaN): number {
  const v = ev[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function findChampion(vc: { next: MobaFrame; prev: MobaFrame }, id: unknown): MobaChampionFrame | null {
  if (typeof id !== "string") return null;
  const n = vc.next.champions;
  for (let i = 0; i < n.length; i++) if (n[i]!.id === id) return n[i]!;
  const p = vc.prev.champions;
  for (let i = 0; i < p.length; i++) if (p[i]!.id === id) return p[i]!;
  return null;
}

function isSupportAbility(ab: AbilityDef): boolean {
  const hasDamage = !!ab.damage && ab.damage !== "none";
  return !hasDamage && (!!ab.heal || !!ab.shield || ab.dispel !== undefined || !!ab.ally_ms_buff || !!ab.ally_dr || ab.global_ally === true);
}

interface CastFxInfo {
  ev: MobaEvent;
  team: MobaTeam;
  slug: string;
  skill: "Q" | "W" | "R";
  ab: AbilityDef | null;
  support: boolean;
  shape: string;
  prof: ChampFxProfile;
  palette: FightPalette;
  /** Caster start (design px). */
  sx: number;
  sy: number;
  /** Aim / landing / target point (design px). */
  ax: number;
  ay: number;
  /** Actual dash/streak end (design px); equals caster position after a dash. */
  ex: number;
  ey: number;
  angle: number;
  aimDist: number;
  rangePx: number;
  radiusPx: number;
  lengthPx: number;
  widthPx: number;
  angleDeg: number;
  lead: number;
  /** Screen-left/right sign of the aim direction. */
  dir: 1 | -1;
}

const DEFAULT_RADIUS: Record<string, number> = {
  circle_self: 2.3,
  circle_point: 2.0,
  circle_target: 2.0,
  circle_ally: 2.2,
  self: 1.7,
  target: 0.75,
  ally_target: 0.75,
};

function resolveCast(vc: FightVisualContext, ev: MobaEvent): CastFxInfo | null {
  const skill = ev.skill === "Q" || ev.skill === "W" || ev.skill === "R" ? ev.skill : null;
  if (!skill) return null;
  const team: MobaTeam = ev.team === "red" ? "red" : "blue";
  const slug = typeof ev.champ === "string" ? ev.champ : "";
  const ab = abilityForChampion(slug, skill);
  const shape = ab?.shape ?? (typeof ev.shape === "string" ? ev.shape : "target");
  const prof = champProfile(slug);
  const support = ab ? isSupportAbility(ab) : false;
  const palette = abilityPalette(team, skill, support, prof);
  const sxw = eventNum(ev, "caster_x", NaN);
  const syw = eventNum(ev, "caster_y", NaN);
  const sx = Number.isFinite(sxw) ? wx(sxw) : 0;
  const sy = Number.isFinite(syw) ? wy(syw) : 0;
  const axw = eventNum(ev, "x", Number.isFinite(sxw) ? sxw + 2 : 0);
  const ayw = eventNum(ev, "y", Number.isFinite(syw) ? syw : 0);
  const ax = wx(axw);
  const ay = wy(ayw);
  const aimDist = Math.hypot(ax - sx, ay - sy);
  const isDash = shape === "self_dash" || shape === "streak";

  let ex = ax;
  let ey = ay;
  if (isDash) {
    // Actual post-dash position from the champion frame is the most reliable end point.
    const unit = findChampion(vc, ev.unit_id);
    if (unit) {
      ex = wx(unit.x);
      ey = wy(unit.y);
    }
    if (Math.hypot(ex - sx, ey - sy) < 4) {
      const dashTiles = ab?.dash_tiles ?? (shape === "streak" ? ab?.range ?? 3 : 2.5);
      const distTiles = Math.max(0.1, Math.min(dashTiles, Math.hypot(axw - sxw, ayw - syw) || dashTiles));
      const fallbackAngle = aimDist > 2 ? Math.atan2(ay - sy, ax - sx) : team === "blue" ? 0 : Math.PI;
      ex = sx + Math.cos(fallbackAngle) * distTiles * PX;
      ey = sy + Math.sin(fallbackAngle) * distTiles * PX;
    }
  }

  let angle = 0;
  if (isDash) {
    const ddx = ex - sx;
    const ddy = ey - sy;
    angle = Math.hypot(ddx, ddy) > 0.5 ? Math.atan2(ddy, ddx) : aimDist > 1 ? Math.atan2(ay - sy, ax - sx) : team === "blue" ? 0 : Math.PI;
  } else if (shape === "self" || shape === "circle_self") {
    angle = aimDist > 2 ? Math.atan2(ay - sy, ax - sx) : team === "blue" ? 0 : Math.PI;
  } else if (aimDist > 1) {
    angle = Math.atan2(ay - sy, ax - sx);
  } else {
    angle = team === "blue" ? 0 : Math.PI;
  }

  const rangeTiles = ab?.range && ab.range > 0 ? ab.range : Math.max(1.6, Math.min(10, aimDist / PX));
  const radiusTiles = ab?.radius && ab.radius > 0 && ab.radius < 16 ? ab.radius : DEFAULT_RADIUS[shape] ?? 1.6;
  const radiusPx = Math.max(14, Math.min(180, radiusTiles * PX));
  const lengthTiles = ab?.length && ab.length > 0 ? ab.length : shape === "line" ? rangeTiles : 0;
  const lengthPx = Math.max(28, Math.min(260, lengthTiles * PX));
  const widthTiles = ab?.width && ab.width > 0 ? ab.width : 1.1;
  const widthPx = clamp(widthTiles * PX * 0.85, 14, 136);
  const angleDeg = ab?.angle_deg && ab.angle_deg > 0 ? ab.angle_deg : 70;
  const lead = clamp(eventNum(ev, "cast_ms", 300) / 1000, 0.18, 0.55);
  const dir: 1 | -1 = Math.cos(angle) >= 0 ? 1 : -1;
  return {
    ev,
    team,
    slug,
    skill,
    ab,
    support,
    shape,
    prof,
    palette,
    sx,
    sy,
    ax,
    ay,
    ex,
    ey,
    angle,
    aimDist,
    rangePx: Math.max(28, Math.min(280, rangeTiles * PX)),
    radiusPx,
    lengthPx,
    widthPx,
    angleDeg,
    lead,
    dir,
  };
}

// ---------------------------------------------------------------------------
// Theme motif drawing helpers
// ---------------------------------------------------------------------------

function strokeOutlinedLocal(c: CanvasRenderingContext2D, color: string, width: number): void {
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}

/** Theme-specific ring/rune motif around a circular ground zone. */
function drawCircleMotif(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  prof: ChampFxProfile,
  alpha: number,
  time: number,
  seed: number,
  bright: boolean,
): void {
  if (alpha <= 0.02 || rx < 3) return;
  c.save();
  c.globalCompositeOperation = bright ? "lighter" : "source-over";
  c.lineCap = "round";
  c.lineJoin = "round";
  const base = seed * 0.71;
  switch (prof.theme) {
    case "stone": {
      // Jagged fissures radiating from the centre.
      c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.85).toFixed(3)})`;
      c.lineWidth = bright ? 1.5 : 1.1;
      const n = 6;
      for (let i = 0; i < n; i++) {
        const a = base + (i * Math.PI * 2) / n;
        const bend = 0.16 + ((i * 7 + seed) % 5) * 0.035;
        const inner = 0.14 + (i % 2) * 0.06;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * rx * inner, cy + Math.sin(a) * ry * inner);
        c.lineTo(cx + Math.cos(a + bend) * rx * 0.5, cy + Math.sin(a + bend) * ry * 0.5);
        c.lineTo(cx + Math.cos(a - bend * 0.6) * rx * 0.76, cy + Math.sin(a - bend * 0.6) * ry * 0.76);
        c.lineTo(cx + Math.cos(a + bend * 0.25) * rx * 0.94, cy + Math.sin(a + bend * 0.25) * ry * 0.94);
        c.stroke();
      }
      c.strokeStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.45).toFixed(3)})`;
      c.lineWidth = 1;
      c.beginPath();
      c.ellipse(cx, cy, rx * 0.66, ry * 0.66, 0, 0, Math.PI * 2);
      c.stroke();
      break;
    }
    case "tide": {
      // Layered ripples + droplets.
      for (let k = 0; k < 2; k++) {
        const phase = (time * 0.7 + k * 0.5 + base * 0.1) % 1;
        const r = 0.28 + phase * 0.66;
        c.strokeStyle = `rgba(${k === 0 ? prof.primaryRgb : prof.secondaryRgb},${(alpha * (1 - phase) * 0.9).toFixed(3)})`;
        c.lineWidth = k === 0 ? 1.5 : 1.1;
        c.beginPath();
        c.ellipse(cx, cy, rx * r, ry * r, 0, 0, Math.PI * 2);
        c.stroke();
      }
      c.fillStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.8).toFixed(3)})`;
      for (let i = 0; i < 5; i++) {
        const a = base + i * 1.31 + time * 0.35;
        const r = 0.52 + (i % 3) * 0.13;
        c.beginPath();
        c.arc(cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r - 1, 1.4, 0, Math.PI * 2);
        c.fill();
      }
      break;
    }
    case "kiln": {
      // Warm bed + drifting embers.
      if (bright) {
        c.fillStyle = `rgba(${prof.primaryRgb},${(alpha * 0.12).toFixed(3)})`;
        c.beginPath();
        c.ellipse(cx, cy, rx * 0.62, ry * 0.62, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = `rgba(255,224,170,${(alpha * 0.9).toFixed(3)})`;
      for (let i = 0; i < 6; i++) {
        const a = base + i * 1.05 + time * (0.5 + (i % 2) * 0.25);
        const r = 0.34 + ((i * 0.17 + time * 0.2) % 0.56);
        c.beginPath();
        c.arc(cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r, 1.7, 0, Math.PI * 2);
        c.fill();
      }
      c.strokeStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.55).toFixed(3)})`;
      c.lineWidth = 1.1;
      c.beginPath();
      c.ellipse(cx, cy, rx * 0.84, ry * 0.84, 0, 0, Math.PI * 2);
      c.stroke();
      break;
    }
    case "prism": {
      // Rotating hexagon + diamond shards.
      c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.85).toFixed(3)})`;
      c.lineWidth = 1.4;
      c.beginPath();
      const rot = time * 0.55 + base;
      for (let i = 0; i <= 6; i++) {
        const a = rot + (i * Math.PI) / 3;
        const px = cx + Math.cos(a) * rx * 0.78;
        const py = cy + Math.sin(a) * ry * 0.78;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.stroke();
      c.fillStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.85).toFixed(3)})`;
      for (let i = 0; i < 6; i++) {
        const a = -rot * 1.4 + (i * Math.PI) / 3;
        diamondPath(c, cx + Math.cos(a) * rx * 0.93, cy + Math.sin(a) * ry * 0.93, 3.4, 1.8, a);
        c.fill();
      }
      break;
    }
    case "time": {
      // Clock ticks + rotating hand.
      c.strokeStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.8).toFixed(3)})`;
      c.lineWidth = 1.2;
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        const inner = i % 3 === 0 ? 0.78 : 0.86;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * rx * inner, cy + Math.sin(a) * ry * inner);
        c.lineTo(cx + Math.cos(a) * rx * 0.96, cy + Math.sin(a) * ry * 0.96);
        c.stroke();
      }
      const handA = -Math.PI / 2 + time * 1.3 + base;
      c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.9).toFixed(3)})`;
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(handA) * rx * 0.72, cy + Math.sin(handA) * ry * 0.72);
      c.stroke();
      c.strokeStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.55).toFixed(3)})`;
      c.lineWidth = 1.1;
      c.beginPath();
      c.ellipse(cx, cy, rx * 0.4, ry * 0.4, 0, 0, Math.PI * 2);
      c.stroke();
      break;
    }
    default: {
      // Marsh: thorns + drifting spores.
      c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.8).toFixed(3)})`;
      c.lineWidth = 1.3;
      for (let i = 0; i < 6; i++) {
        const a = base + (i * Math.PI * 2) / 6 + time * 0.2;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * rx * 0.74, cy + Math.sin(a) * ry * 0.74);
        c.quadraticCurveTo(
          cx + Math.cos(a + 0.18) * rx * 0.88,
          cy + Math.sin(a + 0.18) * ry * 0.88,
          cx + Math.cos(a - 0.06) * rx * 0.98,
          cy + Math.sin(a - 0.06) * ry * 0.98,
        );
        c.stroke();
      }
      c.fillStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.85).toFixed(3)})`;
      for (let i = 0; i < 5; i++) {
        const a = base * 1.7 + i * 1.23 + time * 0.25;
        const r = 0.3 + ((i * 0.19 + time * 0.12) % 0.5);
        c.beginPath();
        c.arc(cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r, 1.5, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
  c.restore();
}

function traceSectorLocal(c: CanvasRenderingContext2D, radius: number, halfAngle: number): void {
  c.beginPath();
  c.moveTo(0, 0);
  c.arc(0, 0, radius, -halfAngle, halfAngle);
  c.closePath();
}

/** Motif strokes inside a cone (expects local transform: origin at 0,0, +x along centre). */
function drawConeMotif(
  c: CanvasRenderingContext2D,
  radius: number,
  halfAngle: number,
  prof: ChampFxProfile,
  alpha: number,
  time: number,
  seed: number,
  bright: boolean,
): void {
  if (alpha <= 0.02) return;
  c.save();
  c.globalCompositeOperation = bright ? "lighter" : "source-over";
  c.lineCap = "round";
  const a0 = -halfAngle;
  const a1 = halfAngle;
  const span = a1 - a0;
  const base = seed * 0.37;
  if (prof.theme === "stone") {
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.8).toFixed(3)})`;
    c.lineWidth = 1.4;
    for (let i = 0; i < 5; i++) {
      const a = a0 + span * ((i + 0.5) / 5);
      const len = radius * (0.62 + (i % 2) * 0.22);
      const bend = (i % 2 === 0 ? 1 : -1) * 0.12;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(Math.cos(a) * len * 0.48, Math.sin(a) * len * 0.48);
      c.lineTo(Math.cos(a + bend) * len * 0.74, Math.sin(a + bend) * len * 0.74);
      c.lineTo(Math.cos(a - bend * 0.5) * len, Math.sin(a - bend * 0.5) * len);
      c.stroke();
    }
  } else if (prof.theme === "tide") {
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.75).toFixed(3)})`;
    c.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const r = radius * (0.36 + i * 0.22 + ((time * 0.3 + i * 0.2) % 0.12));
      c.beginPath();
      c.arc(0, 0, r, a0 * 0.82, a1 * 0.82);
      c.stroke();
    }
    c.fillStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.8).toFixed(3)})`;
    for (let i = 0; i < 5; i++) {
      const a = a0 + span * ((i * 0.27 + 0.18) % 1);
      const rr = radius * (0.38 + ((i * 0.23 + time * 0.35) % 0.5));
      c.beginPath();
      c.arc(Math.cos(a) * rr, Math.sin(a) * rr, 1.4, 0, Math.PI * 2);
      c.fill();
    }
  } else if (prof.theme === "kiln") {
    c.fillStyle = `rgba(255,222,166,${(alpha * 0.85).toFixed(3)})`;
    for (let i = 0; i < 8; i++) {
      const a = a0 + span * ((i * 0.137 + base * 0.05) % 1);
      const rr = radius * (0.22 + ((i * 0.193 + time * 0.3) % 0.68));
      c.beginPath();
      c.arc(Math.cos(a) * rr, Math.sin(a) * rr - 2, 1.7, 0, Math.PI * 2);
      c.fill();
    }
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.55).toFixed(3)})`;
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(0, 0, radius * 0.68, a0 * 0.8, a1 * 0.8);
    c.stroke();
  } else if (prof.theme === "prism") {
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.72).toFixed(3)})`;
    c.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) {
      const a = a0 + span * ((i + 0.5) / 4);
      c.beginPath();
      c.moveTo(Math.cos(a - 0.09) * radius * 0.28, Math.sin(a - 0.09) * radius * 0.28);
      c.lineTo(Math.cos(a) * radius * 0.9, Math.sin(a) * radius * 0.9);
      c.lineTo(Math.cos(a + 0.09) * radius * 0.28, Math.sin(a + 0.09) * radius * 0.28);
      c.stroke();
    }
    c.fillStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.85).toFixed(3)})`;
    for (let i = 0; i < 4; i++) {
      const a = a0 + span * ((i * 0.27 + 0.16) % 1);
      const rr = radius * (0.45 + ((i * 0.21 + time * 0.2) % 0.38));
      diamondPath(c, Math.cos(a) * rr, Math.sin(a) * rr, 3, 1.8, a);
      c.fill();
    }
  } else if (prof.theme === "time") {
    c.strokeStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.72).toFixed(3)})`;
    c.lineWidth = 1.1;
    for (let i = 0; i < 7; i++) {
      const a = a0 + span * ((i + 0.5) / 7);
      const r = radius * 0.72;
      const tick = radius * 0.1;
      c.beginPath();
      c.moveTo(Math.cos(a) * (r - tick), Math.sin(a) * (r - tick));
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      c.stroke();
    }
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.65).toFixed(3)})`;
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(0, 0, radius * 0.52, a0 * 0.7, a1 * 0.7);
    c.stroke();
  } else {
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.78).toFixed(3)})`;
    c.lineWidth = 1.3;
    for (let i = 0; i < 6; i++) {
      const a = a0 + span * ((i + 0.5) / 6);
      const r = radius * (0.62 + (i % 2) * 0.18);
      c.beginPath();
      c.moveTo(Math.cos(a) * radius * 0.24, Math.sin(a) * radius * 0.24);
      c.quadraticCurveTo(
        Math.cos(a + 0.12) * radius * 0.46,
        Math.sin(a + 0.12) * radius * 0.46,
        Math.cos(a - 0.05) * r,
        Math.sin(a - 0.05) * r,
      );
      c.stroke();
    }
    c.fillStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.78).toFixed(3)})`;
    for (let i = 0; i < 5; i++) {
      const a = a0 + span * ((i * 0.21 + 0.1) % 1);
      const rr = radius * (0.35 + ((i * 0.19 + time * 0.2) % 0.5));
      c.beginPath();
      c.arc(Math.cos(a) * rr, Math.sin(a) * rr, 1.5, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

/** Motif strokes inside a line corridor (local transform: origin at 0,0, +x along the line). */
function drawLineMotif(
  c: CanvasRenderingContext2D,
  length: number,
  width: number,
  prof: ChampFxProfile,
  alpha: number,
  time: number,
  bright: boolean,
): void {
  if (alpha <= 0.02) return;
  const half = width / 2;
  c.save();
  c.globalCompositeOperation = bright ? "lighter" : "source-over";
  c.lineCap = "round";
  if (prof.theme === "stone") {
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.75).toFixed(3)})`;
    c.lineWidth = 1.3;
    for (let i = 0; i < 5; i++) {
      const x = length * (0.16 + i * 0.17);
      const dir = i % 2 === 0 ? 1 : -1;
      c.beginPath();
      c.moveTo(x, -half * 0.7 * dir);
      c.lineTo(x + length * 0.05, 0);
      c.lineTo(x + length * 0.1, half * 0.65 * dir);
      c.stroke();
    }
  } else if (prof.theme === "tide") {
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.75).toFixed(3)})`;
    c.lineWidth = 1.4;
    for (let i = 0; i < 4; i++) {
      const x = length * (0.18 + i * 0.2);
      c.beginPath();
      c.moveTo(x - 6, -half * 0.5);
      c.quadraticCurveTo(x + 3, 0, x - 6, half * 0.5);
      c.stroke();
    }
    c.fillStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.8).toFixed(3)})`;
    for (let i = 0; i < 4; i++) {
      const x = length * ((0.2 + i * 0.2 + time * 0.1) % 0.92);
      c.beginPath();
      c.arc(x, (i % 2 === 0 ? -1 : 1) * half * 0.42, 1.4, 0, Math.PI * 2);
      c.fill();
    }
  } else if (prof.theme === "kiln") {
    c.fillStyle = `rgba(255,224,170,${(alpha * 0.85).toFixed(3)})`;
    for (let i = 0; i < 6; i++) {
      const x = length * (0.12 + ((i * 0.19 + time * 0.2) % 0.8));
      const y = Math.sin(i * 2.1 + time * 2.4) * half * 0.55;
      c.beginPath();
      c.arc(x, y, 1.7, 0, Math.PI * 2);
      c.fill();
    }
  } else if (prof.theme === "prism") {
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.72).toFixed(3)})`;
    c.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) {
      const x = length * (0.2 + i * 0.2);
      diamondPath(c, x, 0, 5, 2.2, 0);
      c.stroke();
    }
    c.fillStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.85).toFixed(3)})`;
    for (let i = 0; i < 4; i++) {
      const x = length * (0.14 + i * 0.22);
      diamondPath(c, x, half * 0.42, 2.6, 1.4, 0);
      c.fill();
    }
  } else if (prof.theme === "time") {
    c.strokeStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.78).toFixed(3)})`;
    c.lineWidth = 1.1;
    for (let i = 0; i < 8; i++) {
      const x = length * ((i + 0.5) / 8);
      c.beginPath();
      c.moveTo(x, -half * 0.55);
      c.lineTo(x, half * 0.55);
      c.stroke();
    }
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.65).toFixed(3)})`;
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(length * 0.1, 0);
    c.lineTo(length * 0.9, 0);
    c.stroke();
  } else {
    c.strokeStyle = `rgba(${prof.primaryRgb},${(alpha * 0.75).toFixed(3)})`;
    c.lineWidth = 1.2;
    for (let i = 0; i < 5; i++) {
      const x = length * (0.16 + i * 0.17);
      c.beginPath();
      c.moveTo(x, -half * 0.5);
      c.quadraticCurveTo(x + 5, 0, x, half * 0.5);
      c.stroke();
    }
    c.fillStyle = `rgba(${prof.secondaryRgb},${(alpha * 0.8).toFixed(3)})`;
    for (let i = 0; i < 4; i++) {
      const x = length * (0.18 + i * 0.2);
      c.beginPath();
      c.arc(x, (i % 2 === 0 ? 1 : -1) * half * 0.32, 1.4, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

// ---------------------------------------------------------------------------
// Ground VFX: anticipation telegraphs, release pulses, aftermath
// ---------------------------------------------------------------------------

function drawGroundCircle(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  prof: ChampFxProfile,
  palette: FightPalette,
  mode: 0 | 1 | 2,
  u: number,
  time: number,
  seed: number,
): void {
  const ry = rx * GROUND_Y;
  if (rx < 1.5) return;
  if (mode === 0) {
    const k = clamp01(u);
    shadeGroundDisc(c, cx, cy, rx, ry, 0.1 + k * 0.05);
    washGroundDisc(c, cx, cy, rx, ry, palette.accentRgb, 0.035 + k * 0.04);
    // Detonation fill sweep (inner ellipse grows toward the edge).
    const sweep = 0.18 + 0.82 * k;
    washGroundDisc(c, cx, cy, rx * sweep, ry * sweep, palette.rgb, 0.06 + 0.08 * k);
    const spin = time * (palette.isUlt ? 48 : 34) * (seed % 2 === 0 ? 1 : -1);
    strokeGroundRing(c, cx, cy, rx, ry, palette.hex, 0.46 + k * 0.28, palette.isUlt ? 2.1 : 1.5, true, spin, true);
    // Tightening inner charge ring.
    strokeGroundRing(c, cx, cy, rx * (1.02 - 0.18 * k), ry * (1.02 - 0.18 * k), palette.accent, 0.22 + k * 0.26, 1.1, false, 0, true);
    drawCircleMotif(c, cx, cy, rx, ry, prof, 0.24 + k * 0.3, time, seed, false);
    if (palette.isUlt) {
      strokeGroundRing(c, cx, cy, rx + 4.5, ry + 4.5 * GROUND_Y, GOLD, 0.3 + 0.16 * Math.sin(time * 7 + seed), 1.3, true, -time * 30, true);
    }
    if (palette.isSupport) {
      c.save();
      c.globalCompositeOperation = "lighter";
      c.strokeStyle = SUPPORT;
      c.fillStyle = SUPPORT;
      c.globalAlpha = 0.5 + 0.3 * k;
      c.lineWidth = 1.2;
      const n = 4;
      for (let i = 0; i < n; i++) {
        const a = seed * 0.6 + (i * Math.PI * 2) / n + time * 0.4;
        const px = cx + Math.cos(a) * rx * (0.42 + 0.12 * Math.sin(time * 3 + i));
        const py = cy + Math.sin(a) * ry * 0.42 - 1 - k * 2;
        plusPath(c, px, py, 2.4, 0.9);
        c.fill();
      }
      c.restore();
    }
    return;
  }
  if (mode === 1) {
    const k = clamp01(u);
    const fade = Math.pow(1 - k, 1.55);
    const snap = easeOutQuint(k);
    shadeGroundDisc(c, cx, cy, rx * (0.86 + 0.2 * snap), ry * (0.86 + 0.2 * snap), 0.22 * fade);
    // Soft interior wash that vanishes quickly (keeps colours saturated, never white).
    washGroundDisc(c, cx, cy, rx * (0.7 + 0.3 * snap), ry * (0.7 + 0.3 * snap), palette.accentRgb, 0.13 * fade);
    // Expanding shock rings.
    strokeGroundRing(c, cx, cy, rx * (0.66 + 0.5 * snap), ry * (0.66 + 0.5 * snap), palette.accent, Math.min(0.78, fade * 1.02), 2.3 * (1 - k * 0.55), false, 0, true);
    strokeGroundRing(c, cx, cy, rx * (0.5 + 0.62 * snap), ry * (0.5 + 0.62 * snap), palette.hex, fade * 0.72, palette.isUlt ? 2.3 : 1.5, true, k * 60, true);
    if (k < 0.32) {
      // Brief hot release core, on the ground plane, low alpha.
      washGroundDisc(c, cx, cy, rx * 0.42, ry * 0.42, palette.accent2Rgb, (0.32 - k) * 0.55);
    }
    drawCircleMotif(c, cx, cy, rx, ry, prof, fade * 0.62, time, seed, true);
    if (palette.isUlt) {
      c.save();
      c.globalCompositeOperation = "lighter";
      c.strokeStyle = GOLD;
      c.lineWidth = 1.8;
      c.globalAlpha = fade * 0.85;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + seed * 0.2;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * rx * (0.92 + 0.1 * snap), cy + Math.sin(a) * ry * (0.92 + 0.1 * snap));
        c.lineTo(cx + Math.cos(a) * rx * (1.12 + 0.16 * snap), cy + Math.sin(a) * ry * (1.12 + 0.16 * snap));
        c.stroke();
      }
      c.restore();
    }
    if (palette.isSupport) {
      c.save();
      c.globalCompositeOperation = "lighter";
      c.fillStyle = SUPPORT;
      for (let i = 0; i < 5; i++) {
        const a = seed + i * 1.4;
        const r = rx * (0.34 + (i % 3) * 0.2);
        const rise = snap * 14 + i * 2;
        c.globalAlpha = Math.max(0, fade * (0.75 - i * 0.08));
        plusPath(c, cx + Math.cos(a) * r, cy + Math.sin(a) * ry * 0.7 - 2 - rise, 2.5, 0.95);
        c.fill();
      }
      c.restore();
    }
    return;
  }
  // mode 2: lingering aftermath decal.
  const k = clamp01(u);
  const fade = Math.pow(1 - k, 1.3) * 0.55;
  if (fade <= 0.02) return;
  shadeGroundDisc(c, cx, cy, rx * 0.9, ry * 0.9, 0.16 * fade);
  drawCircleMotif(c, cx, cy, rx * 0.9, ry * 0.9, prof, 0.42 * fade, time, seed, false);
  strokeGroundRing(c, cx, cy, rx * 0.86, ry * 0.86, palette.hex, 0.24 * fade, 1.1, true, time * 8, false);
}

function drawGroundCone(
  c: CanvasRenderingContext2D,
  info: CastFxInfo,
  mode: 0 | 1 | 2,
  u: number,
  time: number,
): void {
  const half = (info.angleDeg * Math.PI) / 360;
  const radius = info.rangePx;
  c.save();
  c.translate(info.sx, info.sy);
  c.rotate(info.angle);
  if (mode === 0) {
    const k = clamp01(u);
    c.fillStyle = `rgba(5,9,14,${(0.09 + k * 0.05).toFixed(3)})`;
    traceSectorLocal(c, radius, half);
    c.fill();
    c.fillStyle = `rgba(${info.palette.accentRgb},${(0.03 + k * 0.03).toFixed(3)})`;
    traceSectorLocal(c, radius, half);
    c.fill();
    // Sweep fill grows from the caster to the rim.
    c.fillStyle = `rgba(${info.palette.rgb},${(0.05 + k * 0.07).toFixed(3)})`;
    traceSectorLocal(c, radius * (0.16 + 0.84 * k), half);
    c.fill();
    // Grounding dark rim then team rim.
    c.lineJoin = "round";
    c.strokeStyle = "rgba(5,9,14,0.68)";
    c.lineWidth = (info.palette.isUlt ? 3.0 : 2.4);
    traceSectorLocal(c, radius, half);
    c.stroke();
    c.strokeStyle = info.palette.hex;
    c.globalAlpha = 0.46 + k * 0.26;
    c.lineWidth = info.palette.isUlt ? 1.9 : 1.35;
    c.setLineDash([6, 4]);
    c.lineDashOffset = -time * 30;
    traceSectorLocal(c, radius, half);
    c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 1;
    // Sweep leading edge.
    if (k > 0.08) {
      c.strokeStyle = info.palette.accent;
      c.globalAlpha = 0.55 * k;
      c.lineWidth = 1.3;
      c.beginPath();
      c.arc(0, 0, radius * (0.16 + 0.84 * k), -half, half);
      c.stroke();
      c.globalAlpha = 1;
    }
    drawConeMotif(c, radius, half, info.prof, 0.24 + k * 0.26, time, info.ev.seq, false);
    if (info.palette.isUlt) {
      c.strokeStyle = GOLD;
      c.globalAlpha = 0.32;
      c.lineWidth = 1.1;
      c.setLineDash([4, 6]);
      c.lineDashOffset = time * 40;
      traceSectorLocal(c, radius + 4, half);
      c.stroke();
      c.setLineDash([]);
    }
  } else if (mode === 1) {
    const k = clamp01(u);
    const fade = Math.pow(1 - k, 1.5);
    const snap = easeOutQuint(k);
    c.fillStyle = `rgba(5,9,14,${(0.12 * fade).toFixed(3)})`;
    traceSectorLocal(c, radius, half);
    c.fill();
    c.fillStyle = `rgba(${info.palette.accentRgb},${(0.09 * fade).toFixed(3)})`;
    traceSectorLocal(c, radius * (0.8 + 0.2 * snap), half);
    c.fill();
    c.strokeStyle = info.palette.accent;
    c.globalAlpha = Math.min(0.72, fade * 0.95);
    c.lineWidth = 2.1 * (1 - k * 0.5);
    c.beginPath();
    c.arc(0, 0, radius * (0.45 + 0.58 * snap), -half, half);
    c.stroke();
    c.strokeStyle = info.palette.hex;
    c.globalAlpha = fade * 0.85;
    c.lineWidth = info.palette.isUlt ? 2.4 : 1.5;
    c.beginPath();
    c.arc(0, 0, radius * (0.28 + 0.74 * snap), -half, half);
    c.stroke();
    // Edge rails sweep outward.
    c.globalAlpha = fade * 0.42;
    c.lineWidth = 1.2;
    for (const s of [-1, 1]) {
      const a = s * half;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(Math.cos(a) * radius * (0.4 + 0.6 * snap), Math.sin(a) * radius * (0.4 + 0.6 * snap));
      c.stroke();
    }
    c.globalAlpha = 1;
    drawConeMotif(c, radius, half, info.prof, fade * 0.58, time, info.ev.seq, true);
  } else {
    const k = clamp01(u);
    const fade = Math.pow(1 - k, 1.3) * 0.5;
    c.fillStyle = `rgba(5,9,14,${(0.16 * fade).toFixed(3)})`;
    traceSectorLocal(c, radius, half);
    c.fill();
    c.strokeStyle = info.palette.hex;
    c.globalAlpha = 0.35 * fade;
    c.lineWidth = 1.1;
    traceSectorLocal(c, radius, half);
    c.stroke();
    c.globalAlpha = 1;
    drawConeMotif(c, radius, half, info.prof, 0.4 * fade, time, info.ev.seq, false);
  }
  c.restore();
}

function drawGroundLine(
  c: CanvasRenderingContext2D,
  info: CastFxInfo,
  mode: 0 | 1 | 2,
  u: number,
  time: number,
): void {
  const len = info.lengthPx;
  const w = info.widthPx;
  const half = w / 2;
  c.save();
  c.translate(info.sx, info.sy);
  c.rotate(info.angle);
  if (mode === 0) {
    const k = clamp01(u);
    c.fillStyle = `rgba(5,9,14,${(0.09 + k * 0.05).toFixed(3)})`;
    c.fillRect(0, -half, len, w);
    c.fillStyle = `rgba(${info.palette.accentRgb},${(0.03 + k * 0.03).toFixed(3)})`;
    c.fillRect(0, -half, len, w);
    c.fillStyle = `rgba(${info.palette.rgb},${(0.05 + k * 0.07).toFixed(3)})`;
    c.fillRect(0, -half * 0.86, len * (0.15 + 0.85 * k), w * 0.86);
    // Boundary: dark halo then team dashed rails.
    c.strokeStyle = "rgba(5,9,14,0.62)";
    c.lineWidth = 2.4;
    c.strokeRect(0, -half, len, w);
    c.strokeStyle = info.palette.hex;
    c.globalAlpha = 0.44 + k * 0.24;
    c.lineWidth = info.palette.isUlt ? 1.8 : 1.2;
    c.setLineDash([7, 6]);
    c.lineDashOffset = -time * 34;
    c.strokeRect(0, -half, len, w);
    c.setLineDash([]);
    c.globalAlpha = 1;
    // Sweep front + direction chevrons.
    const front = len * (0.15 + 0.85 * k);
    c.strokeStyle = info.palette.accent;
    c.globalAlpha = 0.4 * k;
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(front, -half * 0.86);
    c.lineTo(front, half * 0.86);
    c.stroke();
    c.globalAlpha = 0.24;
    for (let i = 0; i < 3; i++) {
      const x = len * (0.32 + i * 0.22);
      c.beginPath();
      c.moveTo(x - 5, -half * 0.42);
      c.lineTo(x + 2, 0);
      c.lineTo(x - 5, half * 0.42);
      c.stroke();
    }
    c.globalAlpha = 1;
    drawLineMotif(c, len, w, info.prof, 0.2 + k * 0.26, time, false);
    if (info.palette.isUlt) {
      c.strokeStyle = GOLD;
      c.globalAlpha = 0.26;
      c.lineWidth = 1;
      c.setLineDash([4, 6]);
      c.lineDashOffset = time * 36;
      c.strokeRect(-3, -half - 4, len + 6, w + 8);
      c.setLineDash([]);
    }
  } else if (mode === 1) {
    const k = clamp01(u);
    const fade = Math.pow(1 - k, 1.5);
    const snap = easeOutQuint(k);
    c.fillStyle = `rgba(5,9,14,${(0.11 * fade).toFixed(3)})`;
    c.fillRect(0, -half, len, w);
    c.fillStyle = `rgba(${info.palette.accentRgb},${(0.08 * fade).toFixed(3)})`;
    c.fillRect(0, -half, len, w);
    // Forward travelling shock band.
    const bandW = len * (0.34 + 0.3 * snap);
    c.fillStyle = `rgba(${info.palette.accent2Rgb},${(0.08 * fade).toFixed(3)})`;
    c.fillRect(Math.min(len - bandW, len * 0.12 + k * len * 0.25), -half * 0.9, bandW * 0.5, w * 0.9);
    c.strokeStyle = info.palette.accent;
    c.globalAlpha = Math.min(0.72, fade * 0.95);
    c.lineWidth = 1.9 * (1 - k * 0.5);
    c.strokeRect(0, -half, len, w);
    c.strokeStyle = info.palette.hex;
    c.globalAlpha = fade * 0.55;
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, -half * 0.72);
    c.lineTo(len * (0.35 + 0.65 * snap), 0);
    c.lineTo(0, half * 0.72);
    c.stroke();
    c.globalAlpha = 1;
    drawLineMotif(c, len, w, info.prof, fade * 0.55, time, true);
    if (info.palette.isUlt) {
      c.strokeStyle = GOLD;
      c.globalAlpha = fade * 0.45;
      c.lineWidth = 1.2;
      c.strokeRect(-2, -half - 5, len + 4, w + 10);
    }
  } else {
    const k = clamp01(u);
    const fade = Math.pow(1 - k, 1.3) * 0.5;
    c.fillStyle = `rgba(5,9,14,${(0.11 * fade).toFixed(3)})`;
    c.fillRect(0, -half, len, w);
    c.strokeStyle = info.palette.hex;
    c.globalAlpha = 0.22 * fade;
    c.lineWidth = 1;
    c.strokeRect(0, -half, len, w);
    c.globalAlpha = 1;
    drawLineMotif(c, len, w, info.prof, 0.26 * fade, time, false);
  }
  c.restore();
}

function drawGroundDash(
  c: CanvasRenderingContext2D,
  info: CastFxInfo,
  mode: 0 | 1 | 2,
  u: number,
  time: number,
): void {
  const sx = info.sx;
  const sy = info.sy;
  const ex = info.ex;
  const ey = info.ey;
  const dx = ex - sx;
  const dy = ey - sy;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ang = Math.atan2(dy, dx);
  c.save();
  c.translate(sx, sy);
  c.rotate(ang);
  const w = 15;
  const half = w / 2;
  if (mode === 0) {
    const k = clamp01(u);
    c.fillStyle = `rgba(5,9,14,${(0.12 + 0.07 * k).toFixed(3)})`;
    c.fillRect(0, -half, len, w);
    c.fillStyle = `rgba(${info.palette.accentRgb},${(0.05 + 0.07 * k).toFixed(3)})`;
    c.fillRect(0, -half, len, w);
    c.fillStyle = `rgba(${info.palette.rgb},${(0.08 + 0.12 * k).toFixed(3)})`;
    c.fillRect(0, -half * 0.8, len * (0.15 + 0.85 * k), w * 0.8);
    c.strokeStyle = "rgba(5,9,14,0.7)";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, -half);
    c.lineTo(len, -half);
    c.moveTo(0, half);
    c.lineTo(len, half);
    c.stroke();
    c.strokeStyle = info.palette.hex;
    c.globalAlpha = 0.55 + 0.32 * k;
    c.lineWidth = 1.5;
    c.setLineDash([6, 4]);
    c.lineDashOffset = -time * 40;
    c.beginPath();
    c.moveTo(0, -half);
    c.lineTo(len, -half);
    c.moveTo(0, half);
    c.lineTo(len, half);
    c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 1;
    // Chevrons along the dash lane.
    c.strokeStyle = info.palette.accent;
    c.globalAlpha = 0.5 + 0.3 * k;
    c.lineWidth = 1.3;
    for (let i = 0; i < 4; i++) {
      const x = len * (0.16 + i * 0.21);
      c.beginPath();
      c.moveTo(x - 4, -half * 0.5);
      c.lineTo(x + 3, 0);
      c.lineTo(x - 4, half * 0.5);
      c.stroke();
    }
    c.globalAlpha = 1;
  } else if (mode === 1) {
    const k = clamp01(u);
    const fade = Math.pow(1 - k, 1.6);
    c.fillStyle = `rgba(${info.palette.accentRgb},${(0.13 * fade).toFixed(3)})`;
    c.fillRect(0, -half, len, w);
    c.strokeStyle = info.palette.accent;
    c.globalAlpha = fade * 0.8;
    c.lineWidth = 1.7;
    for (const off of [-half, -half * 0.35, half * 0.35, half]) {
      c.beginPath();
      c.moveTo(len * 0.08 * k, off);
      c.lineTo(len * (1 - 0.3 * k), off * 0.75);
      c.stroke();
    }
    c.globalAlpha = 1;
  } else {
    const k = clamp01(u);
    const fade = Math.pow(1 - k, 1.4) * 0.4;
    c.fillStyle = `rgba(5,9,14,${(0.14 * fade).toFixed(3)})`;
    c.fillRect(0, -half * 0.7, len, w * 0.7);
  }
  c.restore();
}

function drawGroundTarget(
  c: CanvasRenderingContext2D,
  info: CastFxInfo,
  mode: 0 | 1 | 2,
  u: number,
  time: number,
): void {
  // Dashed tether from caster to target plus a target ring.
  c.save();
  if (mode === 0) {
    const k = clamp01(u);
    c.strokeStyle = "rgba(5,9,14,0.55)";
    c.lineWidth = 3;
    c.setLineDash([7, 5]);
    c.lineDashOffset = -time * 28;
    c.beginPath();
    c.moveTo(info.sx, info.sy);
    c.lineTo(info.ax, info.ay);
    c.stroke();
    c.strokeStyle = info.palette.hex;
    c.globalAlpha = 0.55 + k * 0.3;
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(info.sx, info.sy);
    c.lineTo(info.ax, info.ay);
    c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 1;
  }
  const ringR = Math.max(15, info.radiusPx * 0.9);
  drawGroundCircle(c, info.ax, info.ay, ringR, info.prof, info.palette, mode, u, time, info.ev.seq);
  c.restore();
}

function drawGroundShape(c: CanvasRenderingContext2D, info: CastFxInfo, mode: 0 | 1 | 2, u: number, time: number): void {
  const shape = info.shape;
  if (shape === "cone" || shape === "cone_target") {
    drawGroundCone(c, info, mode, u, time);
  } else if (shape === "line") {
    drawGroundLine(c, info, mode, u, time);
  } else if (shape === "self_dash" || shape === "streak") {
    drawGroundDash(c, info, mode, u, time);
  } else if (shape === "target" || shape === "ally_target") {
    drawGroundTarget(c, info, mode, u, time);
  } else if (shape === "circle_self" || shape === "self") {
    const ab = info.ab;
    const cx = info.sx;
    const cy = info.sy;
    drawGroundCircle(c, cx, cy, info.radiusPx, info.prof, info.palette, mode, u, time, info.ev.seq);
  } else if (shape === "circle_ally") {
    drawGroundCircle(c, info.ax, info.ay, info.radiusPx, info.prof, info.palette, mode, u, time, info.ev.seq);
  } else {
    // circle_point / circle_target / fallback: land at aim point.
    drawGroundCircle(c, info.ax, info.ay, info.radiusPx, info.prof, info.palette, mode, u, time, info.ev.seq);
  }
}

/** Ground pass: anticipation telegraphs for upcoming casts + release pulses + aftermath. */
export function drawFightGroundFx(vc: FightVisualContext): void {
  const c = vc.ctx;
  const events = vc.events;
  const time = vc.time;

  // 1) Upcoming casts: telegraphed look-ahead (same lead window as the champion wind-up pose).
  const upStart = lowerBoundTime(events, time);
  for (let i = upStart; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 0.56) break;
    if (ev.type !== "ability_cast") continue;
    const dt = ev.t - time;
    if (dt <= 1e-4) continue;
    const info = resolveCast(vc, ev);
    if (!info || dt > info.lead + 1e-6) continue;
    const k = clamp01(1 - dt / info.lead);
    drawGroundShape(c, info, 0, k, time);
  }

  // 2) Recent casts: release pulse (0..0.5s) then lingering decal (0.5..1.5s).
  const recentStart = lowerBoundTime(events, time - 1.55);
  for (let i = recentStart; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 1e-6) break;
    if (ev.type !== "ability_cast") continue;
    const age = time - ev.t;
    const info = resolveCast(vc, ev);
    if (!info) continue;
    if (age <= 0.52) {
      drawGroundShape(c, info, 1, clamp01(age / 0.52), time);
    } else {
      drawGroundShape(c, info, 2, clamp01((age - 0.52) / 1.0), time);
    }
  }
}

// ---------------------------------------------------------------------------
// Foreground ability VFX
// ---------------------------------------------------------------------------

function drawThemeBurst(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  age: number,
  duration: number,
  prof: ChampFxProfile,
  palette: FightPalette,
  seed: number,
  strong: boolean,
): void {
  if (age < 0 || age > duration) return;
  const k = clamp01(age / duration);
  const fade = Math.pow(1 - k, 1.5);
  const snap = easeOutQuint(k);
  const n = strong ? 10 : 7;
  c.save();
  c.globalCompositeOperation = "lighter";
  c.lineCap = "round";
  const baseA = (seed % 17) * 0.41;
  for (let i = 0; i < n; i++) {
    const a = baseA + (i * Math.PI * 2) / n + (i % 2) * 0.12;
    const dist = radius * (0.18 + 0.86 * snap) * (0.82 + ((i * 7 + seed) % 5) * 0.055);
    const px = x + Math.cos(a) * dist;
    const py = y + Math.sin(a) * dist * 0.72 - k * 4 * (i % 3 === 0 ? 1 : 0.4);
    const alpha = fade * (i % 2 === 0 ? 0.9 : 0.68);
    c.globalAlpha = alpha;
    if (prof.theme === "stone") {
      c.fillStyle = i % 2 === 0 ? prof.primary : prof.secondary;
      triPath(c, px, py, (strong ? 4.0 : 3.1) * (1 - k * 0.45), a + k * 3);
      c.fill();
    } else if (prof.theme === "prism") {
      c.fillStyle = i % 2 === 0 ? prof.secondary : prof.primary;
      diamondPath(c, px, py, (strong ? 4.4 : 3.3) * (1 - k * 0.4), (strong ? 2.3 : 1.8) * (1 - k * 0.4), a);
      c.fill();
    } else if (prof.theme === "time") {
      c.fillStyle = i % 2 === 0 ? prof.primary : prof.secondary;
      plusPath(c, px, py, (strong ? 3.1 : 2.3) * (1 - k * 0.45), 0.95);
      c.fill();
    } else if (prof.theme === "kiln") {
      c.fillStyle = i % 2 === 0 ? "#ffe0a8" : prof.primary;
      c.beginPath();
      c.arc(px, py - k * 7, (strong ? 2.5 : 1.9) * (1 - k * 0.5), 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = palette.accent;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(px, py - k * 7);
      c.lineTo(px + Math.cos(a) * 3.5, py - k * 7 - 4.5);
      c.stroke();
    } else if (prof.theme === "tide") {
      c.fillStyle = i % 2 === 0 ? prof.primary : prof.secondary;
      c.beginPath();
      c.arc(px, py, (strong ? 2.7 : 2.0) * (1 - k * 0.45), 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = palette.rgb === "0,0,0" ? prof.primary : `rgb(${prof.primaryRgb})`;
      c.lineWidth = 1;
      c.beginPath();
      c.arc(px, py, (strong ? 5 : 3.8) * (0.5 + k * 0.7), a, a + 1.4);
      c.stroke();
    } else {
      c.strokeStyle = i % 2 === 0 ? prof.primary : prof.secondary;
      c.lineWidth = strong ? 2.1 : 1.6;
      c.beginPath();
      c.moveTo(px - Math.cos(a) * 4, py - Math.sin(a) * 4);
      c.quadraticCurveTo(px, py - 3.5, px + Math.cos(a) * 5.5, py + Math.sin(a) * 2);
      c.stroke();
    }
  }
  // Crisp radial spark ticks (short lived).
  if (k < 0.55) {
    const tickFade = 1 - k / 0.55;
    c.globalAlpha = tickFade * 0.72;
    c.strokeStyle = palette.hex;
    c.lineWidth = 1.25;
    for (let i = 0; i < 6; i++) {
      const a = baseA * 1.7 + (i * Math.PI) / 3 + 0.24;
      const d0 = radius * (0.15 + 0.5 * snap);
      const d1 = d0 + radius * 0.22 * tickFade;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * d0, y + Math.sin(a) * d0 * 0.72);
      c.lineTo(x + Math.cos(a) * d1, y + Math.sin(a) * d1 * 0.72);
      c.stroke();
    }
  }
  c.restore();
}

function drawCasterReleaseFlash(c: CanvasRenderingContext2D, info: CastFxInfo, age: number, time: number): void {
  if (age < 0 || age > 0.36) return;
  const k = age / 0.36;
  const fade = Math.pow(1 - k, 1.8);
  const snap = easeOutQuint(k);
  const big = info.palette.isUlt;
  c.save();
  // Ground shock ring around caster start.
  strokeGroundRing(c, info.sx, info.sy + 4, (big ? 20 : 13) + snap * (big ? 46 : 26), ((big ? 20 : 13) + snap * (big ? 46 : 26)) * GROUND_Y, info.palette.hex, Math.min(0.9, fade * 1.25), big ? 2.4 : 1.6, false, 0, true);
  // Directional flare wedge toward the aim angle.
  c.translate(info.sx, info.sy - 13);
  c.rotate(info.angle);
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = fade * 0.85;
  const len = (big ? 34 : 22) * (0.5 + 0.75 * snap);
  const wid = (big ? 11 : 7) * fade;
  c.fillStyle = `rgb(${info.palette.accentRgb})`;
  c.beginPath();
  c.moveTo(3, 0);
  c.lineTo(len, -wid);
  c.lineTo(len * 0.58, 0);
  c.lineTo(len, wid);
  c.closePath();
  c.fill();
  c.fillStyle = `rgb(${info.palette.accent2Rgb})`;
  c.globalAlpha = fade * 0.7;
  c.beginPath();
  c.moveTo(2, 0);
  c.lineTo(len * 0.62, -wid * 0.34);
  c.lineTo(len * 0.62, wid * 0.34);
  c.closePath();
  c.fill();
  // 6 short radial ticks.
  c.strokeStyle = info.palette.accent2;
  c.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + (info.ev.seq % 7) * 0.33;
    const r0 = 6 + snap * (big ? 22 : 14);
    const r1 = r0 + (big ? 8 : 5) * fade;
    c.globalAlpha = fade * 0.75;
    c.beginPath();
    c.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.7);
    c.lineTo(Math.cos(a) * r1, Math.sin(a) * r1 * 0.7);
    c.stroke();
  }
  c.restore();
  void time;
}

function drawLineBeam(c: CanvasRenderingContext2D, info: CastFxInfo, age: number, time: number): void {
  if (age < 0 || age > 0.46) return;
  const k = age / 0.46;
  const fade = Math.pow(1 - k, 1.7);
  const snap = easeOutQuint(k);
  const len = info.lengthPx;
  const w = Math.max(14, info.widthPx * 0.74) * (0.86 + 0.22 * snap);
  const half = w / 2;
  const big = info.palette.isUlt;
  c.save();
  c.translate(info.sx, info.sy - 12);
  c.rotate(info.angle);
  c.globalCompositeOperation = "lighter";
  // Dark underlay keeps bright beam from merging with pale terrain.
  c.save();
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = fade * 0.32;
  c.fillStyle = "rgba(5,9,14,0.8)";
  c.beginPath();
  c.moveTo(0, -half - 2);
  c.lineTo(len, -half * 0.3 - 2);
  c.lineTo(len * 1.02, 0);
  c.lineTo(len, half * 0.3 + 2);
  c.lineTo(0, half + 2);
  c.closePath();
  c.fill();
  c.restore();
  // Outer accent envelope.
  c.globalAlpha = fade * 0.2;
  c.fillStyle = `rgb(${info.palette.accentRgb})`;
  c.beginPath();
  c.moveTo(0, -half);
  c.lineTo(len, -half * 0.26);
  c.lineTo(len * 1.03, 0);
  c.lineTo(len, half * 0.26);
  c.lineTo(0, half);
  c.closePath();
  c.fill();
  // Inner team / ownership streak.
  c.globalAlpha = fade * 0.32;
  c.fillStyle = `rgb(${info.palette.rgb})`;
  c.beginPath();
  c.moveTo(0, -half * 0.5);
  c.lineTo(len, -half * 0.12);
  c.lineTo(len * 1.03, 0);
  c.lineTo(len, half * 0.12);
  c.lineTo(0, half * 0.5);
  c.closePath();
  c.fill();
  // Brief hot centre core only in the opening frames.
  if (k < 0.34) {
    c.globalAlpha = (0.34 - k) * 1.35 * fade;
    c.fillStyle = `rgb(${info.palette.accent2Rgb})`;
    c.beginPath();
    c.moveTo(0, -half * 0.2);
    c.lineTo(len, -1.6);
    c.lineTo(len * 1.02, 0);
    c.lineTo(len, 1.6);
    c.lineTo(0, half * 0.2);
    c.closePath();
    c.fill();
  }
  // Speed streaks along the beam edges.
  c.globalAlpha = fade * 0.45;
  c.strokeStyle = info.palette.accent;
  c.lineWidth = 1.1;
  for (const off of [-half * 0.86, half * 0.86]) {
    c.beginPath();
    c.moveTo(len * 0.05, off * (0.92 + 0.14 * Math.sin(time * 20 + off)));
    c.lineTo(len * (0.74 + 0.2 * snap), off * 0.3);
    c.stroke();
  }
  c.globalAlpha = 1;
  c.restore();
  drawThemeBurst(c, info.sx + Math.cos(info.angle) * len, info.sy - 10 + Math.sin(info.angle) * len, big ? 40 : 27, age, 0.42, info.prof, info.palette, info.ev.seq, big);
}

function drawConeWave(c: CanvasRenderingContext2D, info: CastFxInfo, age: number, time: number): void {
  if (age < 0 || age > 0.52) return;
  const k = age / 0.52;
  const fade = Math.pow(1 - k, 1.55);
  const snap = easeOutQuint(k);
  const half = (info.angleDeg * Math.PI) / 360;
  const radius = info.rangePx;
  const big = info.palette.isUlt;
  c.save();
  c.translate(info.sx, info.sy - 8);
  c.rotate(info.angle);
  c.globalCompositeOperation = "lighter";
  // Grounding dark sector wedge (source-over) to preserve contrast.
  c.save();
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = fade * 0.24;
  c.fillStyle = "rgba(5,9,14,0.75)";
  traceSectorLocal(c, radius * (0.86 + 0.18 * snap), half);
  c.fill();
  c.restore();
  // Soft accent wash in the cone.
  c.globalAlpha = fade * 0.1;
  c.fillStyle = `rgb(${info.palette.accentRgb})`;
  traceSectorLocal(c, radius * (0.7 + 0.32 * snap), half);
  c.fill();
  // Expanding arc waves.
  c.lineCap = "round";
  for (let i = 0; i < 3; i++) {
    const r = radius * (0.26 + 0.76 * snap) * (1 - i * 0.16);
    if (r <= 4) continue;
    c.globalAlpha = fade * (0.62 - i * 0.15);
    c.strokeStyle = i === 0 ? info.palette.accent : info.palette.hex;
    c.lineWidth = (big ? 3 : 2.2) * (1 - k * 0.5) * (1 - i * 0.2);
    c.beginPath();
    c.arc(0, 0, r, -half * (0.94 + i * 0.03), half * (0.94 + i * 0.03));
    c.stroke();
  }
  // Edge rails + centre streak.
  c.globalAlpha = fade * 0.42;
  c.strokeStyle = info.palette.accent;
  c.lineWidth = 1.2;
  for (const s of [-1, 1]) {
    const a = s * half;
    c.beginPath();
    c.moveTo(Math.cos(a) * radius * 0.18, Math.sin(a) * radius * 0.18);
    c.lineTo(Math.cos(a) * radius * (0.55 + 0.45 * snap), Math.sin(a) * radius * (0.55 + 0.45 * snap));
    c.stroke();
  }
  c.globalAlpha = fade * 0.5;
  c.strokeStyle = info.palette.accent2;
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(radius * 0.2, 0);
  c.lineTo(radius * (0.58 + 0.42 * snap), 0);
  c.stroke();
  // Particles carried outward inside the cone.
  const n = big ? 12 : 8;
  c.fillStyle = `rgb(${info.palette.accent2Rgb})`;
  for (let i = 0; i < n; i++) {
    const a = -half + ((i + 0.5) / n) * half * 2;
    const rr = radius * (0.24 + 0.7 * snap) * (0.72 + ((i * 13 + info.ev.seq) % 7) * 0.045);
    const px = Math.cos(a) * rr;
    const py = Math.sin(a) * rr;
    c.globalAlpha = fade * (i % 2 === 0 ? 0.85 : 0.55);
    if (info.prof.theme === "stone") {
      triPath(c, px, py, 3.2 * (1 - k * 0.4), a);
      c.fill();
    } else if (info.prof.theme === "prism") {
      diamondPath(c, px, py, 3.4 * (1 - k * 0.4), 1.8 * (1 - k * 0.4), a);
      c.fill();
    } else if (info.prof.theme === "time") {
      plusPath(c, px, py, 2.2, 0.8);
      c.fill();
    } else {
      c.beginPath();
      c.arc(px, py, 2.1 * (1 - k * 0.4), 0, Math.PI * 2);
      c.fill();
    }
  }
  c.globalAlpha = 1;
  c.restore();
  // Slight impact tremor at the cone midpoint.
  drawThemeBurst(c, info.sx + Math.cos(info.angle) * radius * 0.45, info.sy - 8 + Math.sin(info.angle) * radius * 0.32, big ? 36 : 24, age, 0.44, info.prof, info.palette, info.ev.seq + 3, big);
  void time;
}

function drawLobCast(c: CanvasRenderingContext2D, info: CastFxInfo, age: number, time: number): void {
  const travel = 0.16;
  const dx = info.ax - info.sx;
  const dy = info.ay - info.sy;
  const dist = Math.hypot(dx, dy);
  const arcH = Math.min(42, 12 + dist * 0.22);
  const rad = info.radiusPx;
  const big = info.palette.isUlt;
  if (age < 0) return;
  if (age <= travel + 0.02) {
    const t = clamp01(age / travel);
    const px = lerp(info.sx, info.ax, t);
    const py = lerp(info.sy - 12, info.ay - 8, t) - Math.sin(t * Math.PI) * arcH;
    // Ground shadow tracks beneath the arc.
    c.save();
    c.fillStyle = "rgba(4,7,12,0.36)";
    c.beginPath();
    c.ellipse(lerp(info.sx, info.ax, t), lerp(info.sy, info.ay, t) + 1, 5.5, 2.6, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
    // Fading trail beads.
    c.save();
    c.globalCompositeOperation = "lighter";
    for (let i = 1; i <= 3; i++) {
      const tt = clamp01(t - i * 0.07);
      const tx = lerp(info.sx, info.ax, tt);
      const ty = lerp(info.sy - 12, info.ay - 8, tt) - Math.sin(tt * Math.PI) * arcH;
      c.globalAlpha = 0.34 - i * 0.08;
      c.fillStyle = `rgb(${info.palette.accentRgb})`;
      c.beginPath();
      c.arc(tx, ty, (big ? 4.6 : 3.6) - i * 0.7, 0, Math.PI * 2);
      c.fill();
    }
    // Core projectile.
    c.globalAlpha = 0.95;
    c.fillStyle = `rgb(${info.palette.accentRgb})`;
    c.beginPath();
    c.arc(px, py, big ? 5.6 : 4.4, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 0.9;
    c.fillStyle = `rgb(${info.palette.accent2Rgb})`;
    c.beginPath();
    c.arc(px - 0.8, py - 0.8, big ? 2.4 : 1.9, 0, Math.PI * 2);
    c.fill();
    c.restore();
    return;
  }
  const ik = clamp01((age - travel) / 0.58);
  if (ik > 1) return;
  const fade = Math.pow(1 - ik, 1.6);
  const snap = easeOutQuint(ik);
  const rx = rad * (0.82 + 0.2 * snap);
  c.save();
  // Hot vertical kernel column at landing.
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = fade * 0.5;
  c.fillStyle = "rgba(5,9,14,0.7)";
  c.beginPath();
  c.ellipse(info.ax, info.ay, rad * 0.56, rad * 0.56 * GROUND_Y, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
  c.save();
  c.globalCompositeOperation = "lighter";
  const colH = (big ? 46 : 28) * (0.45 + 0.55 * snap) * (1 - ik * 0.35);
  const colW = Math.max(8, rad * 0.32) * (1 - ik * 0.5);
  c.globalAlpha = fade * 0.35;
  c.fillStyle = `rgb(${info.palette.accentRgb})`;
  c.fillRect(info.ax - colW, info.ay - 8 - colH, colW * 2, colH);
  c.globalAlpha = fade * 0.55;
  c.fillStyle = `rgb(${info.palette.accent2Rgb})`;
  c.fillRect(info.ax - colW * 0.34, info.ay - 8 - colH * 0.9, colW * 0.68, colH * 0.9);
  c.restore();
  strokeGroundRing(c, info.ax, info.ay, rad * (0.42 + 0.66 * snap), rad * GROUND_Y * (0.42 + 0.66 * snap), info.palette.accent, Math.min(0.95, fade * 1.3), (big ? 3 : 2.2) * (1 - ik * 0.5), false, 0, true);
  strokeGroundRing(c, info.ax, info.ay, rad * (0.3 + 0.8 * snap), rad * GROUND_Y * (0.3 + 0.8 * snap), info.palette.hex, fade * 0.8, 1.5, true, time * 40, true);
  if (ik < 0.4) {
    washGroundDisc(c, info.ax, info.ay, rad * 0.52, rad * 0.52 * GROUND_Y, info.palette.accent2Rgb, (0.4 - ik) * 0.75);
  }
  drawThemeBurst(c, info.ax, info.ay - 8, rad * 0.72, ik * 0.58, 0.58, info.prof, info.palette, info.ev.seq + 11, big);
  void time;
}

function drawSelfPulse(c: CanvasRenderingContext2D, info: CastFxInfo, age: number, time: number): void {
  if (age < 0 || age > 0.62) return;
  const k = clamp01(age / 0.62);
  const fade = Math.pow(1 - k, 1.6);
  const snap = easeOutQuint(k);
  const big = info.palette.isUlt;
  const cx = info.sx;
  const cy = info.sy;
  const radius = Math.max(26, info.radiusPx * (info.shape === "self" ? 0.86 : 1));
  const isAllyShape = info.shape === "circle_ally";
  const centerX = isAllyShape ? info.ax : cx;
  const centerY = isAllyShape ? info.ay : cy;
  const support = info.support || !!info.ab?.shield || !!info.ab?.heal;
  // Link from caster to ally center.
  if (isAllyShape && Math.hypot(centerX - cx, centerY - cy) > 12) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = fade * 0.6;
    c.strokeStyle = support ? SUPPORT : info.palette.accent;
    c.lineWidth = 2;
    c.setLineDash([7, 6]);
    c.lineDashOffset = -time * 44;
    c.beginPath();
    c.moveTo(cx, cy - 14);
    c.quadraticCurveTo((cx + centerX) / 2, Math.min(cy, centerY) - 28, centerX, centerY - 12);
    c.stroke();
    c.restore();
  }
  strokeGroundRing(c, centerX, centerY, radius * (0.3 + 0.72 * snap), radius * GROUND_Y * (0.3 + 0.72 * snap), support ? SUPPORT : info.palette.accent, Math.min(0.95, fade * 1.35), (big ? 2.8 : 1.9) * (1 - k * 0.5), false, 0, true);
  strokeGroundRing(c, centerX, centerY, radius * (0.18 + 0.6 * snap), radius * GROUND_Y * (0.18 + 0.6 * snap), info.palette.hex, fade * 0.85, 1.4, true, time * 46, true);
  if (support) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.fillStyle = SUPPORT;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + time * 0.7 + info.ev.seq;
      const rr = radius * (0.32 + (i % 3) * 0.16);
      const rise = snap * 18 + ((i * 5) % 9);
      c.globalAlpha = fade * 0.82;
      plusPath(c, centerX + Math.cos(a) * rr, centerY + Math.sin(a) * rr * 0.6 - 4 - rise, 2.6, 0.95);
      c.fill();
    }
    // Shield hexagon bubble shimmer.
    if (info.ab?.shield) {
      c.globalAlpha = fade * 0.55;
      c.strokeStyle = "#bfe6ff";
      c.lineWidth = 1.3;
      c.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI * 2 + time * 0.35;
        const px = centerX + Math.cos(a) * radius * 0.42;
        const py = centerY - 14 + Math.sin(a) * radius * 0.3;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.stroke();
    }
    c.restore();
  }
  // Core burst (kept coloured, small alpha spike).
  drawThemeBurst(c, centerX, centerY - 8, radius * 0.7, k * 0.55, 0.55, info.prof, info.palette, info.ev.seq + 5, big);
}

function drawGlobalAllyRings(vc: FightVisualContext, c: CanvasRenderingContext2D, info: CastFxInfo, age: number, time: number): void {
  if (!info.ab?.global_ally || age < 0 || age > 0.85) return;
  const k = clamp01(age / 0.85);
  const fade = Math.pow(1 - k, 1.3);
  const snap = easeOutQuint(k);
  const list = vc.next.champions;
  for (let j = 0; j < list.length; j++) {
    const a = list[j]!;
    if (!a.alive || a.team !== info.team) continue;
    const px = wx(a.x);
    const py = wy(a.y);
    strokeGroundRing(c, px, py, 14 + snap * 26, (14 + snap * 26) * GROUND_Y, GOLD, Math.min(0.72, fade * 0.85), 1.8 * (1 - k * 0.4), false, 0, true);
    strokeGroundRing(c, px, py, 10 + snap * 20, (10 + snap * 20) * GROUND_Y, SUPPORT, fade * 0.5, 1.2, true, time * 40, true);
    c.save();
    c.globalCompositeOperation = "lighter";
    c.fillStyle = SUPPORT;
    for (let i = 0; i < 3; i++) {
      const off = ((i * 7 + 3) % 11) - 5;
      c.globalAlpha = fade * 0.62;
      plusPath(c, px + off * 2.2, py - 14 - snap * 26 - i * 5, 2.2, 0.85);
      c.fill();
    }
    c.restore();
  }
}

function drawTargetTether(c: CanvasRenderingContext2D, info: CastFxInfo, age: number, time: number): void {
  if (age < 0 || age > 0.5) return;
  const k = clamp01(age / 0.5);
  const fade = Math.pow(1 - k, 1.6);
  const support = info.shape === "ally_target" || info.support;
  const dx = info.ax - info.sx;
  const dy = info.ay - info.sy;
  const ang = Math.atan2(dy, dx);
  const perp = ang + Math.PI / 2;
  if (k < 0.7) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = fade * 0.85;
    c.strokeStyle = support ? SUPPORT : info.palette.accent;
    c.lineWidth = 2.2 * (1 - k * 0.4);
    c.lineJoin = "round";
    const segs = 4;
    const amp = Math.sin(k * Math.PI) * 9 * (support ? -1 : 1);
    c.beginPath();
    c.moveTo(info.sx, info.sy - 14);
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const off = Math.sin(t * Math.PI) * amp + Math.sin(t * 9 + time * 20) * 1.4;
      c.lineTo(info.sx + dx * t + Math.cos(perp) * off, info.sy - 14 + dy * t + Math.sin(perp) * off);
    }
    c.stroke();
    c.strokeStyle = support ? "#e6fff2" : info.palette.accent2;
    c.lineWidth = 1;
    c.stroke();
    c.restore();
  }
  const hitAge = age - 0.1;
  if (hitAge >= 0) {
    const hk = clamp01(hitAge / 0.4);
    const hfade = Math.pow(1 - hk, 1.5);
    const hsnap = easeOutQuint(hk);
    if (support) {
      strokeGroundRing(c, info.ax, info.ay, 12 + hsnap * 24, (12 + hsnap * 24) * GROUND_Y, SUPPORT, hfade, 1.9, false, 0, true);
      c.save();
      c.globalCompositeOperation = "lighter";
      c.fillStyle = SUPPORT;
      for (let i = 0; i < 4; i++) {
        c.globalAlpha = hfade * 0.85;
        plusPath(c, info.ax + (i - 1.5) * 6, info.ay - 14 - hsnap * 16 - i * 3, 2.4, 0.9);
        c.fill();
      }
      c.restore();
    } else {
      // Directional slash + burst on enemy target.
      c.save();
      c.translate(info.ax, info.ay - 12);
      c.rotate(ang);
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = hfade * 0.9;
      c.strokeStyle = info.palette.accent;
      c.lineWidth = 3.2 * (1 - hk * 0.5);
      c.lineCap = "round";
      c.beginPath();
      c.ellipse(0, 0, 14 + hsnap * 14, 8 + hsnap * 6, 0, -0.9, 0.9);
      c.stroke();
      c.strokeStyle = info.palette.accent2;
      c.lineWidth = 1.3;
      c.beginPath();
      c.ellipse(0, 0, 10 + hsnap * 10, 5.6 + hsnap * 4, 0, -0.7, 0.7);
      c.stroke();
      c.restore();
      drawThemeBurst(c, info.ax, info.ay - 10, 26, hitAge, 0.4, info.prof, info.palette, info.ev.seq + 7, info.palette.isUlt);
    }
  }
}

function drawDashAbility(c: CanvasRenderingContext2D, info: CastFxInfo, age: number, time: number): void {
  if (age < 0 || age > 0.55) return;
  const k = clamp01(age / 0.55);
  const fade = Math.pow(1 - k, 1.6);
  const snap = easeOutQuint(k);
  const sx = info.sx;
  const sy = info.sy;
  const ex = info.ex;
  const ey = info.ey;
  const dx = ex - sx;
  const dy = ey - sy;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ang = Math.atan2(dy, dx);
  const big = info.palette.isUlt;
  c.save();
  c.translate(sx, sy - 12);
  c.rotate(ang);
  c.globalCompositeOperation = "lighter";
  // Speed lines trailing along the dash lane.
  for (let i = 0; i < 4; i++) {
    const off = (i - 1.5) * 5.4;
    c.globalAlpha = fade * (0.62 - i * 0.08);
    c.strokeStyle = i % 2 === 0 ? info.palette.accent : info.palette.accent2;
    c.lineWidth = i === 1 || i === 2 ? 2.1 : 1.3;
    c.beginPath();
    c.moveTo(len * 0.04, off * 0.7);
    c.lineTo(len * (0.55 + 0.45 * snap), off * (0.45 + 0.2 * snap));
    c.stroke();
  }
  c.globalAlpha = fade * 0.5;
  c.fillStyle = `rgb(${info.palette.accentRgb})`;
  c.beginPath();
  c.moveTo(0, -5);
  c.lineTo(len, -1.2);
  c.lineTo(len + 4, 0);
  c.lineTo(len, 1.2);
  c.lineTo(0, 5);
  c.closePath();
  c.fill();
  c.restore();
  // Take-off dust ring + arrival impact.
  strokeGroundRing(c, sx, sy, 12 + snap * 20, (12 + snap * 20) * GROUND_Y, info.palette.hex, fade * 0.65, 1.3, true, time * 28, true);
  const ik = clamp01(age / 0.42);
  const ifade = Math.pow(1 - ik, 1.5);
  const isnap = easeOutQuint(ik);
  strokeGroundRing(c, ex, ey, 14 + isnap * (big ? 40 : 26), (14 + isnap * (big ? 40 : 26)) * GROUND_Y, info.palette.accent, Math.min(0.95, ifade * 1.25), (big ? 2.6 : 1.8) * (1 - ik * 0.5), false, 0, true);
  strokeGroundRing(c, ex, ey, 10 + isnap * 20, (10 + isnap * 20) * GROUND_Y, info.palette.hex, ifade * 0.8, 1.3, true, time * 44, true);
  drawThemeBurst(c, ex, ey - 10, big ? 36 : 25, age, 0.48, info.prof, info.palette, info.ev.seq + 9, big);
  // Shield flourish (e.g. Corvan W, Maelis W) on arrival.
  if (info.ab?.shield) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = ifade * 0.6;
    c.strokeStyle = "#c8e8ff";
    c.lineWidth = 1.4;
    c.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * Math.PI * 2 + time * 0.4;
      const px = ex + Math.cos(a) * 13;
      const py = ey - 14 + Math.sin(a) * 11;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.stroke();
    c.restore();
  }
  // Cross slash at arrival for streak / blade-style dashes.
  if (info.shape === "streak" && ik < 0.75) {
    c.save();
    c.translate(ex, ey - 12);
    c.rotate(ang);
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = ifade * 0.85;
    c.strokeStyle = info.palette.accent;
    c.lineWidth = 2.2;
    c.lineCap = "round";
    for (const s of [-1, 1]) {
      c.beginPath();
      c.ellipse(0, 0, 16 + isnap * 12, 8 + isnap * 5, 0, s * 0.2 - 0.8, s * 0.2 + 0.8);
      c.stroke();
    }
    c.restore();
  }
}

function drawShockwaveCaster(c: CanvasRenderingContext2D, info: CastFxInfo, age: number): void {
  // Extra gold/tema ring at the caster for self-cast buffs and global ultimates.
  if (age < 0 || age > 0.7) return;
  const k = clamp01(age / 0.7);
  const fade = Math.pow(1 - k, 1.5);
  const snap = easeOutQuint(k);
  if (info.ab?.global_ally) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = fade * 0.34;
    c.fillStyle = GOLD;
    const w = 13 * (1 - k * 0.35);
    c.fillRect(info.sx - w, info.sy - 10 - 52 * snap, w * 2, 52 * snap);
    c.restore();
  }
}

// ---------------------------------------------------------------------------
// Exported foreground ability pass
// ---------------------------------------------------------------------------

/** Foreground pass: procedural ability flourishes for all 30 kits. */
export function drawFightForegroundAbilityFx(vc: FightVisualContext): void {
  const c = vc.ctx;
  const events = vc.events;
  const time = vc.time;
  const start = lowerBoundTime(events, time - 1.08);
  for (let i = start; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 1e-6) break;
    if (ev.type !== "ability_cast") continue;
    const age = time - ev.t;
    if (age < 0 || age > 1.08) continue;
    const info = resolveCast(vc, ev);
    if (!info) continue;
    const shape = info.shape;

    drawCasterReleaseFlash(c, info, age, time);

    if (shape === "line") {
      drawLineBeam(c, info, age, time);
      const endAge = age - 0.05;
      if (endAge >= 0) {
        const ex = info.sx + Math.cos(info.angle) * info.lengthPx;
        const ey = info.sy + Math.sin(info.angle) * info.lengthPx;
        drawThemeBurst(c, ex, ey - 10, info.palette.isUlt ? 40 : 26, endAge, 0.44, info.prof, info.palette, ev.seq + 5, info.palette.isUlt);
      }
    } else if (shape === "cone" || shape === "cone_target") {
      drawConeWave(c, info, age, time);
    } else if (shape === "self_dash" || shape === "streak") {
      drawDashAbility(c, info, age, time);
    } else if (shape === "target" || shape === "ally_target") {
      drawTargetTether(c, info, age, time);
    } else if (shape === "circle_point" || shape === "circle_target") {
      drawLobCast(c, info, age, time);
    } else if (shape === "circle_self" || shape === "self") {
      drawSelfPulse(c, info, age, time);
      drawShockwaveCaster(c, info, age);
      drawGlobalAllyRings(vc, c, info, age, time);
    } else if (shape === "circle_ally") {
      drawSelfPulse(c, info, age, time);
    } else {
      // Safe fallback for any unknown/future shape: pulse at aim point.
      drawLobCast(c, info, age, time);
    }

    // Brief caster release aura ring for every cast (sits just above the head).
    if (age < 0.3) {
      const k = age / 0.3;
      const fade = Math.pow(1 - k, 2);
      c.save();
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = fade * 0.5;
      c.strokeStyle = info.palette.accent;
      c.lineWidth = 1.4;
      c.beginPath();
      c.ellipse(info.sx, info.sy - 16, 10 + age * 30, 6 + age * 15, 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
  }
}

// ---------------------------------------------------------------------------
// Runner-drawn champion auras (cast charge, recall, respawn)
// ---------------------------------------------------------------------------

/** Converging charge motes + tightening foot rune while a champion winds up a cast. */
export function drawCastChargeFx(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  progress: number,
  team: MobaTeam,
  skill: "Q" | "W" | "R",
  prof: ChampFxProfile,
  time: number,
  phase: number,
): void {
  const k = clamp01(progress);
  const isUlt = skill === "R";
  const accent = isUlt ? GOLD : prof.primary;
  const accentRgb = isUlt ? GOLD_RGB : prof.primaryRgb;
  const rim = isUlt ? GOLD : TEAM_COLOR[team];
  c.save();
  c.globalCompositeOperation = "lighter";
  // Tightening ring around the torso / feet.
  c.globalAlpha = 0.4 + k * 0.35;
  c.strokeStyle = accent;
  c.lineWidth = 1.4;
  c.beginPath();
  c.ellipse(cx, cy - 17, 15 - k * 4.5, 9 - k * 2.4, 0, 0, Math.PI * 2);
  c.stroke();
  c.globalAlpha = 0.5;
  c.strokeStyle = rim;
  c.setLineDash([4, 4]);
  c.lineDashOffset = time * 46;
  c.beginPath();
  c.ellipse(cx, cy + 5, 15 + k * 5, (15 + k * 5) * GROUND_Y, 0, 0, Math.PI * 2);
  c.stroke();
  c.setLineDash([]);
  // Converging motes.
  const n = isUlt ? 7 : 5;
  for (let i = 0; i < n; i++) {
    const a = phase + (i * Math.PI * 2) / n + time * (isUlt ? 2.6 : 1.9);
    const radius = (18 - k * 9) * (0.86 + (i % 2) * 0.2);
    const px = cx + Math.cos(a) * radius;
    const py = cy - 15 + Math.sin(a) * radius * 0.56 - k * 3;
    c.globalAlpha = 0.55 + 0.35 * Math.sin(k * Math.PI);
    c.fillStyle = `rgb(${i % 2 === 0 ? accentRgb : prof.secondaryRgb})`;
    if (prof.theme === "prism" || prof.theme === "stone") {
      diamondPath(c, px, py, 2.3, 1.4, a);
      c.fill();
    } else if (prof.theme === "time") {
      plusPath(c, px, py, 2.1, 0.8);
      c.fill();
    } else {
      c.beginPath();
      c.arc(px, py, 1.9, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

/** Gold recall column, rising motes and foot arc. */
export function drawRecallFx(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  progress: number,
  time: number,
  phase: number,
  team: MobaTeam,
): void {
  const p = clamp01(progress);
  const pulse = 0.72 + 0.28 * Math.sin(time * 5.4 + phase);
  c.save();
  c.globalCompositeOperation = "lighter";
  // Soft layered light column.
  const colH = 30 + p * 34;
  const w = 9 + p * 5;
  c.globalAlpha = 0.12 + 0.1 * pulse;
  c.fillStyle = GOLD;
  c.fillRect(cx - w, cy - colH, w * 2, colH);
  c.globalAlpha = 0.16 + 0.1 * pulse;
  c.fillStyle = `rgb(${TEAM_COLOR[team] === TEAM_COLOR.blue ? "255,236,180" : "255,220,190"})`;
  c.fillRect(cx - w * 0.42, cy - colH * 0.92, w * 0.84, colH * 0.92);
  // Orbiting / rising motes.
  c.fillStyle = "#ffe9a8";
  for (let i = 0; i < 5; i++) {
    const cyc = (time * 0.9 + i * 0.21 + phase * 0.08) % 1;
    const a = time * 2.1 + i * 1.37 + phase;
    const px = cx + Math.cos(a) * (10 + p * 7) * (0.5 + cyc * 0.5);
    const py = cy + 4 - cyc * (24 + p * 22);
    c.globalAlpha = Math.sin(cyc * Math.PI) * 0.85;
    c.beginPath();
    c.arc(px, py, 1.7 - cyc * 0.5, 0, Math.PI * 2);
    c.fill();
  }
  // Progress arc around the feet.
  c.globalAlpha = 0.85;
  c.strokeStyle = GOLD;
  c.lineWidth = 2;
  c.lineCap = "round";
  c.beginPath();
  c.ellipse(cx, cy + 5, 19, 19 * GROUND_Y, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
  c.stroke();
  c.restore();
}

/** Respawn-in flash: expanding team ring + upward pillar fade. */
export function drawRespawnFx(c: CanvasRenderingContext2D, cx: number, cy: number, age: number, team: MobaTeam): void {
  if (age < 0 || age > 0.55) return;
  const k = clamp01(age / 0.55);
  const fade = Math.pow(1 - k, 1.7);
  const snap = easeOutQuint(k);
  const teamHex = TEAM_COLOR[team];
  strokeGroundRing(c, cx, cy + 4, 10 + snap * 34, (10 + snap * 34) * GROUND_Y, teamHex, Math.min(0.9, fade * 1.25), 2 * (1 - k * 0.4), false, 0, true);
  c.save();
  c.globalCompositeOperation = "lighter";
  const w = 8 * (1 - k * 0.45);
  c.globalAlpha = fade * 0.34;
  c.fillStyle = teamHex;
  c.fillRect(cx - w, cy - 6 - 38 * snap, w * 2, 38 * snap);
  c.fillStyle = "#f4f8ff";
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.5;
    const r = 7 + snap * 15;
    c.globalAlpha = fade * 0.7;
    c.beginPath();
    c.arc(cx + Math.cos(a) * r, cy - 12 + Math.sin(a) * r * 0.6 - snap * 8, 1.6 * (1 - k * 0.4), 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Small floating indicator drawn over the caster ring; exported for potential reuse. */
export function drawRRankPip(c: CanvasRenderingContext2D, x: number, y: number, alpha: number): void {
  if (alpha <= 0.02) return;
  c.save();
  c.globalAlpha *= alpha;
  c.fillStyle = GOLD;
  starPath(c, x, y, 4.6, 2.2, 4, 0.4);
  c.fill();
  c.restore();
}
