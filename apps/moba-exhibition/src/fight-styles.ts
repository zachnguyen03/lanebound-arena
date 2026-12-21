/**
 * Shared style, palette and math primitives for the MOBA Exhibition fight
 * presentation layer (animations, procedural combat VFX, overlays).
 *
 * Presentation-only: no simulation state is read or mutated here beyond
 * replay frames/events. All champions map to an authored-atlas palette plus a
 * procedural theme / attack style so every one of the 30 kits has a distinct
 * combat read even when the atlas only ships a pose strip.
 */
import { MOBA_MAP } from "@sim/moba/index";
import type { MobaTeam } from "@sim/moba/index";

export const DESIGN = 960;
export const PX = DESIGN / MOBA_MAP.width;
/** Ground ellipses are lightly squashed to sit on the painted terrain. */
export const GROUND_Y = 0.64;

export const TEAM_COLOR: Record<MobaTeam, string> = { blue: "#4da3ff", red: "#f5477a" };
export const TEAM_RGB: Record<MobaTeam, string> = { blue: "77,163,255", red: "245,71,122" };
export const TEAM_LIGHT: Record<MobaTeam, string> = { blue: "#cfe6ff", red: "#ffd0dc" };
export const TEAM_DARK: Record<MobaTeam, string> = { blue: "#0c2138", red: "#351322" };

export const GOLD = "#f2c14e";
export const GOLD_RGB = "242,193,78";
export const SUPPORT = "#7fe3b0";
export const SUPPORT_RGB = "127,227,176";
export const INK = "rgba(5,9,15,0.85)";

export function wx(x: number): number {
  return x * PX;
}
export function wy(y: number): number {
  return y * PX;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
export function easeOutCubic(v: number): number {
  const x = clamp01(v);
  return 1 - (1 - x) * (1 - x) * (1 - x);
}
export function easeInQuad(v: number): number {
  const x = clamp01(v);
  return x * x;
}
export function easeOutQuint(v: number): number {
  const x = clamp01(v);
  const inv = 1 - x;
  return 1 - inv * inv * inv * inv * inv;
}
export function easeInOutQuad(v: number): number {
  const x = clamp01(v);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}
export function smoothStep(v: number): number {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
}

const rgbCache = new Map<string, string>();
/** "#rrggbb" → "r,g,b" with a tiny cache so hot paths never parse hex twice. */
export function rgbOf(hex: string): string {
  const cached = rgbCache.get(hex);
  if (cached) return cached;
  let out = "255,255,255";
  if (hex.length === 7 && hex[0] === "#") {
    const n = Number.parseInt(hex.slice(1), 16);
    if (Number.isFinite(n)) out = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  rgbCache.set(hex, out);
  return out;
}

// ---------------------------------------------------------------------------
// Champion visual profiles (30 champions)
// ---------------------------------------------------------------------------

export type FightTheme = "stone" | "kiln" | "tide" | "prism" | "time" | "marsh";
export type AttackStyle = "slam" | "blade" | "twin" | "claw" | "chain" | "ink" | "arrow" | "shard" | "shell" | "musket" | "orb";
export type AttackRigKind = "overhead_slam" | "slash_combo" | "beast_pounce" | "recoil_fire" | "bow_draw" | "staff_flick";
export type CastRigKind = "levitate_channel" | "bulwark_brace" | "assassin_coil" | "sniper_lock";
export type WalkRigKind = "heavy" | "agile" | "float" | "beast";

export interface ChampFxProfile {
  slug: string;
  theme: FightTheme;
  attack: AttackStyle;
  primary: string;
  primaryRgb: string;
  secondary: string;
  secondaryRgb: string;
  attackRig: AttackRigKind;
  castRig: CastRigKind;
  walkRig: WalkRigKind;
  /** True when the champion's basic attacks are projectiles even at close range. */
  ranged: boolean;
}

function attackRigFor(attack: AttackStyle): AttackRigKind {
  switch (attack) {
    case "slam":
      return "overhead_slam";
    case "claw":
      return "beast_pounce";
    case "shell":
    case "musket":
      return "recoil_fire";
    case "arrow":
      return "bow_draw";
    case "orb":
    case "shard":
      return "staff_flick";
    default:
      return "slash_combo";
  }
}

function castRigFor(attack: AttackStyle): CastRigKind {
  switch (attack) {
    case "slam":
      return "bulwark_brace";
    case "claw":
    case "chain":
    case "blade":
    case "twin":
      return "assassin_coil";
    case "arrow":
    case "shell":
    case "musket":
    case "shard":
      return "sniper_lock";
    default:
      return "levitate_channel";
  }
}

function walkRigFor(attack: AttackStyle, theme: FightTheme): WalkRigKind {
  if (attack === "claw") return "beast";
  if (attack === "slam" || attack === "chain" || attack === "shell" || attack === "musket") return "heavy";
  if (attack === "orb" || attack === "shard" || attack === "ink") {
    return theme === "time" || theme === "prism" || theme === "marsh" ? "float" : "agile";
  }
  return "agile";
}

function P(theme: FightTheme, attack: AttackStyle, primary: string, secondary: string): ChampFxProfile {
  return {
    slug: "",
    theme,
    attack,
    primary,
    primaryRgb: rgbOf(primary),
    secondary,
    secondaryRgb: rgbOf(secondary),
    attackRig: attackRigFor(attack),
    castRig: castRigFor(attack),
    walkRig: walkRigFor(attack, theme),
    ranged: attack === "arrow" || attack === "shard" || attack === "shell" || attack === "musket" || attack === "orb",
  };
}

const PROFILE_TABLE: Record<string, ChampFxProfile> = {
  brannoch: P("stone", "slam", "#e8b86a", "#c89b54"),
  rhedan: P("tide", "blade", "#f08c4a", "#68b8e0"),
  tolle: P("tide", "chain", "#5ed8ff", "#9ee8ff"),
  sedge: P("marsh", "orb", "#f5c85b", "#9ed47a"),
  ysol: P("kiln", "orb", "#ff9a4a", "#ffe082"),
  kerrig: P("prism", "blade", "#c878ff", "#f062c0"),
  helvar: P("tide", "orb", "#72ccff", "#cfe8ff"),
  huntress: P("marsh", "arrow", "#5ce0c0", "#ffe28a"),
  maelis: P("prism", "shard", "#e480ff", "#f5c6ff"),
  saelo: P("time", "orb", "#a6f2b0", "#d6c8ff"),
  calder: P("kiln", "shell", "#ff5e2b", "#ffb347"),
  isra: P("kiln", "shell", "#ffb347", "#ff6e38"),
  mirren: P("kiln", "orb", "#68d8a8", "#ff9a4a"),
  torun: P("tide", "slam", "#4cd4c8", "#a8f0ea"),
  vashti: P("tide", "blade", "#e0b460", "#7aa8b8"),
  ivo: P("prism", "twin", "#d478b8", "#e6d8c0"),
  mott: P("marsh", "claw", "#e0b870", "#ff7058"),
  pell: P("tide", "musket", "#f0c878", "#9ec0d8"),
  hobb: P("marsh", "slam", "#d8a860", "#a68452"),
  wenna: P("marsh", "orb", "#74d484", "#f2a8c0"),
  ostra: P("stone", "slam", "#88c8d8", "#d6e8ee"),
  garrow: P("tide", "slam", "#9ac4d8", "#e87a50"),
  tarq: P("marsh", "arrow", "#e08458", "#f2c88a"),
  corvan: P("tide", "chain", "#ff7838", "#c8d2e0"),
  quill: P("prism", "ink", "#f2f2ec", "#98a4b8"),
  yarrow: P("marsh", "arrow", "#b8d878", "#f4e6a8"),
  teodric: P("tide", "blade", "#d88248", "#88b890"),
  tavi: P("tide", "orb", "#eae4d8", "#e8a0b4"),
  ves: P("time", "orb", "#96d4ff", "#e0f2ff"),
  fenwick: P("marsh", "orb", "#8ed09a", "#e8c870"),
};
for (const [slug, profile] of Object.entries(PROFILE_TABLE)) profile.slug = slug;

const DEFAULT_PROFILE: ChampFxProfile = { ...P("prism", "orb", "#90c8ff", "#ffffff"), slug: "unknown" };

export function champProfile(slug: string): ChampFxProfile {
  return PROFILE_TABLE[slug] ?? DEFAULT_PROFILE;
}

// ---------------------------------------------------------------------------
// Theme blackbody ramps
// ---------------------------------------------------------------------------

export interface ThemeRamp {
  /** Near-white hot core, used sparingly and briefly on release flashes. */
  core: string;
  /** Saturated mid tone for streaks and primary particles. */
  mid: string;
  /** Deep outer tone for smoke / fade ends. */
  outer: string;
  outerRgb: string;
  smoke: string;
}

export const THEME_RAMP: Record<FightTheme, ThemeRamp> = {
  kiln: { core: "#fff6dc", mid: "#ffa43b", outer: "#9e1f14", outerRgb: "158,31,20", smoke: "rgba(22,12,12,0.52)" },
  stone: { core: "#fff4dc", mid: "#e8b86a", outer: "#6e481a", outerRgb: "110,72,26", smoke: "rgba(18,16,14,0.54)" },
  tide: { core: "#ecfdff", mid: "#4cd4ff", outer: "#0e4c8a", outerRgb: "14,76,138", smoke: "rgba(8,18,30,0.46)" },
  prism: { core: "#fff0ff", mid: "#d874ff", outer: "#541484", outerRgb: "84,20,132", smoke: "rgba(18,10,28,0.48)" },
  time: { core: "#f2fff5", mid: "#9cf0ae", outer: "#1e6648", outerRgb: "30,102,72", smoke: "rgba(12,20,22,0.44)" },
  marsh: { core: "#fff8dc", mid: "#e8c65a", outer: "#345c2e", outerRgb: "52,92,46", smoke: "rgba(14,22,16,0.48)" },
};

// ---------------------------------------------------------------------------
// Skill palettes
// ---------------------------------------------------------------------------

export interface FightPalette {
  /** Ownership rim / telegraph colour (team, support-green or ultimate-gold). */
  hex: string;
  rgb: string;
  /** Champion primary accent for particles, beams and motif fills. */
  accent: string;
  accentRgb: string;
  /** Champion secondary accent for highlights. */
  accent2: string;
  accent2Rgb: string;
  isUlt: boolean;
  isSupport: boolean;
}

const SUPPORT_PALETTE_BASE = { hex: SUPPORT, rgb: SUPPORT_RGB } as const;

export function abilityPalette(team: MobaTeam, skill: string, support: boolean, prof: ChampFxProfile): FightPalette {
  const isUlt = skill === "R";
  const base = support ? SUPPORT_PALETTE_BASE : isUlt ? { hex: GOLD, rgb: GOLD_RGB } : { hex: TEAM_COLOR[team], rgb: TEAM_RGB[team] };
  return {
    hex: base.hex,
    rgb: base.rgb,
    accent: prof.primary,
    accentRgb: prof.primaryRgb,
    accent2: prof.secondary,
    accent2Rgb: prof.secondaryRgb,
    isUlt,
    isSupport: support,
  };
}

export function teamPalette(team: MobaTeam, prof: ChampFxProfile): FightPalette {
  return {
    hex: TEAM_COLOR[team],
    rgb: TEAM_RGB[team],
    accent: prof.primary,
    accentRgb: prof.primaryRgb,
    accent2: prof.secondary,
    accent2Rgb: prof.secondaryRgb,
    isUlt: false,
    isSupport: false,
  };
}

// ---------------------------------------------------------------------------
// CC / status style table
// ---------------------------------------------------------------------------

export interface CcStyle {
  label: string;
  hex: string;
  rgb: string;
  bg: string;
  /** Hint for the small procedural glyph drawn in badges / status rings. */
  glyph: "stun" | "root" | "silence" | "slow" | "weaken";
  duration: number;
}

export const CC_STYLES: Record<string, CcStyle> = {
  stun: { label: "STUN", hex: "#ffe09a", rgb: "255,224,154", bg: "rgba(66,45,12,0.94)", glyph: "stun", duration: 1.25 },
  root: { label: "ROOT", hex: "#a8f2c4", rgb: "168,242,196", bg: "rgba(12,50,30,0.94)", glyph: "root", duration: 1.35 },
  silence: { label: "SILENCE", hex: "#dcc4ff", rgb: "220,196,255", bg: "rgba(40,22,66,0.94)", glyph: "silence", duration: 1.25 },
  slow: { label: "SLOW", hex: "#b9e0ff", rgb: "185,224,255", bg: "rgba(15,36,60,0.94)", glyph: "slow", duration: 1.6 },
  weaken: { label: "WEAKEN", hex: "#ffc9b4", rgb: "255,201,180", bg: "rgba(62,26,20,0.94)", glyph: "weaken", duration: 1.6 },
};

export function ccStyleFor(kind: string): CcStyle {
  return CC_STYLES[kind] ?? { label: kind.toUpperCase(), hex: "#e9f1ff", rgb: "233,241,255", bg: "rgba(20,28,42,0.94)", glyph: "stun", duration: 1.1 };
}

// ---------------------------------------------------------------------------
// Small procedural drawing primitives (no gradients: cheap & deterministic)
// ---------------------------------------------------------------------------

export function roundedRectPath(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

export function starPath(c: CanvasRenderingContext2D, x: number, y: number, outer: number, inner: number, points: number, rot: number): void {
  c.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / points;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.closePath();
}

export function diamondPath(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0): void {
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  c.beginPath();
  c.moveTo(x + cs * rx, y + sn * rx);
  c.lineTo(x - sn * ry, y + cs * ry);
  c.lineTo(x - cs * rx, y - sn * rx);
  c.lineTo(x + sn * ry, y - cs * ry);
  c.closePath();
}

export function plusPath(c: CanvasRenderingContext2D, x: number, y: number, size: number, thickness: number): void {
  const h = thickness;
  c.beginPath();
  c.rect(x - size, y - h, size * 2, h * 2);
  c.rect(x - h, y - size, h * 2, size * 2);
}

export function triPath(c: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number): void {
  c.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = rot + (i * Math.PI * 2) / 3;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.closePath();
}

/** Crisp dark-grounded pill with a coloured rim (labels, pills, callouts). */
export function drawPill(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke: string | null,
  lineWidth = 1,
): void {
  roundedRectPath(c, x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = lineWidth;
    c.stroke();
  }
}

/** Outlined ellipse: dark halo underneath so team/ability rings read over painted terrain. */
export function strokeGroundRing(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  hex: string,
  alpha: number,
  lineWidth: number,
  dashed = false,
  spin = 0,
  additive = true,
): void {
  if (alpha <= 0.01 || rx <= 0.2 || ry <= 0.2) return;
  c.save();
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = Math.min(0.62, alpha * 0.7);
  c.strokeStyle = "rgba(5,9,14,0.92)";
  c.lineWidth = lineWidth + 1.7;
  c.beginPath();
  c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  c.stroke();
  c.globalCompositeOperation = additive ? "lighter" : "source-over";
  c.globalAlpha = alpha;
  c.strokeStyle = hex;
  c.lineWidth = lineWidth;
  if (dashed) {
    c.setLineDash([5, 4]);
    c.lineDashOffset = spin;
  }
  c.beginPath();
  c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  c.stroke();
  c.restore();
}

/** Hollow ground ring with soft interior colour wash. */
export function washGroundDisc(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rgb: string,
  alpha: number,
): void {
  if (alpha <= 0.005) return;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = `rgb(${rgb})`;
  c.beginPath();
  c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** Dark grounding disc under bright effects so additive light never blooms into a white blob. */
export function shadeGroundDisc(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number,
): void {
  if (alpha <= 0.005) return;
  c.save();
  c.fillStyle = `rgba(5,8,13,${clamp01(alpha).toFixed(3)})`;
  c.beginPath();
  c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
