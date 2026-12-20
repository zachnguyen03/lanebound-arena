/**
 * Option-B Signature Procedural VFX Engine (60 FPS smooth Canvas 2D + additive glow).
 *
 * Covers all 30 champions via:
 *  - 6 elemental/material themes (stone, kiln, tide, prism, time, marsh)
 *  - Distinct basic-attack styles (slam, blade, twin, claw, chain, ink, arrow, shard, shell, musket, orb)
 *  - Bespoke signature Ultimate (R) set-pieces (ground + air) & Kill Bursts
 *  - Subtle arena vignette emphasis on Ultimate casts & crisp status overlays
 */
import type { WatchAssets } from "./assets";
import { weaponMuzzlePx } from "./champ-rig";
import type {
  KillBurstFx,
  MatchViewState,
  ProjectileFx,
  SkillStripFx,
  Team,
  TelegraphFx,
  UltFx,
  UnitView,
} from "./types";
import { activeEffectsAt } from "./replay";

const TILE_W = 44;
const TILE_H = 32;
const HIT_FLASH_DUR = 0.24;

const TEAM_HEX: Record<Team, string> = {
  blue: "#4DA3FF",
  red: "#F5477A",
};
const TEAM_RGB: Record<Team, string> = {
  blue: "77,163,255",
  red: "245,71,122",
};

export type VfxTheme = "stone" | "kiln" | "tide" | "prism" | "time" | "marsh";
export type AttackStyle =
  | "slam"
  | "blade"
  | "twin"
  | "claw"
  | "chain"
  | "ink"
  | "arrow"
  | "shard"
  | "shell"
  | "musket"
  | "orb";

export interface ChampVfxProfile {
  theme: VfxTheme;
  attack: AttackStyle;
  primary: string;
  secondary: string;
  rgb: string;
}

const P = (
  theme: VfxTheme,
  attack: AttackStyle,
  primary: string,
  secondary: string,
  rgb: string,
): ChampVfxProfile => ({ theme, attack, primary, secondary, rgb });

export const CHAMP_VFX: Record<string, ChampVfxProfile> = {
  // Core 10 (WATCH_CHAMP_SLUGS)
  brannoch: P("stone", "slam", "#E8B86A", "#C89B54", "232,184,106"),
  rhedan: P("tide", "blade", "#F08C4A", "#68B8E0", "240,140,74"),
  tolle: P("tide", "chain", "#5ED8FF", "#9EE8FF", "94,216,255"),
  sedge: P("marsh", "orb", "#F5C85B", "#9ED47A", "245,200,91"),
  ysol: P("kiln", "orb", "#FF9A4A", "#FFE082", "255,154,74"),
  kerrig: P("prism", "blade", "#C878FF", "#F062C0", "200,120,255"),
  helvar: P("tide", "orb", "#72CCFF", "#CFE8FF", "114,204,255"),
  huntress: P("marsh", "arrow", "#5CE0C0", "#FFE28A", "92,224,192"),
  maelis: P("prism", "shard", "#E480FF", "#F5C6FF", "228,128,255"),
  saelo: P("time", "orb", "#A6F2B0", "#D6C8FF", "166,242,176"),
  // Wave 1 & 2 (remaining 20)
  calder: P("kiln", "shell", "#FF5E2B", "#FFB347", "255,94,43"),
  isra: P("kiln", "shell", "#FFB347", "#FF6E38", "255,179,71"),
  mirren: P("kiln", "orb", "#68D8A8", "#FF9A4A", "104,216,168"),
  torun: P("tide", "slam", "#4CD4C8", "#A8F0EA", "76,212,200"),
  vashti: P("tide", "blade", "#E0B460", "#7AA8B8", "224,180,96"),
  ivo: P("prism", "twin", "#D478B8", "#E6D8C0", "212,120,184"),
  mott: P("marsh", "claw", "#E0B870", "#FF7058", "224,184,112"),
  pell: P("tide", "musket", "#F0C878", "#9EC0D8", "240,200,120"),
  hobb: P("marsh", "slam", "#D8A860", "#A68452", "216,168,96"),
  wenna: P("marsh", "orb", "#74D484", "#F2A8C0", "116,212,132"),
  ostra: P("stone", "slam", "#88C8D8", "#D6E8EE", "136,200,216"),
  garrow: P("tide", "slam", "#9AC4D8", "#E87A50", "154,196,216"),
  tarq: P("marsh", "arrow", "#E08458", "#F2C88A", "224,132,88"),
  corvan: P("tide", "chain", "#FF7838", "#C8D2E0", "255,120,56"),
  quill: P("prism", "ink", "#F2F2EC", "#98A4B8", "242,242,236"),
  yarrow: P("marsh", "arrow", "#B8D878", "#F4E6A8", "184,216,120"),
  teodric: P("tide", "blade", "#D88248", "#88B890", "216,130,72"),
  tavi: P("tide", "orb", "#EAE4D8", "#E8A0B4", "234,228,216"),
  ves: P("time", "orb", "#96D4FF", "#E0F2FF", "150,212,255"),
  fenwick: P("marsh", "orb", "#8ED09A", "#E8C870", "142,208,154"),
};

const DEFAULT_VFX: ChampVfxProfile = P("prism", "orb", "#90C8FF", "#FFFFFF", "144,200,255");

export function vfxProfile(champ: string): ChampVfxProfile {
  return CHAMP_VFX[champ] ?? DEFAULT_VFX;
}

function world(x: number, y: number): { px: number; py: number } {
  return { px: x * TILE_W, py: y * TILE_H };
}
function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
/** Inverse timing: explodes to ~87% in the first 2-3 frames, then decays slowly. */
function snapOut(u: number): number {
  const x = clamp01(u);
  return 1 - Math.pow(1 - x, 4);
}
function easeOutCubic(u: number): number {
  const x = clamp01(u);
  return 1 - Math.pow(1 - x, 3);
}

/**
 * 3-stop Blackbody / Color Temperature Ramp per elemental theme:
 * White-hot core -> saturated midtone -> deep dark outer edge + dark smoke backing.
 */
interface BlackbodyRamp {
  core: string;
  mid: string;
  outer: string;
  outerRgb: string;
  smoke: string;
}

const BLACKBODY: Record<VfxTheme, BlackbodyRamp> = {
  kiln:  { core: "#FFFDF2", mid: "#FFA43B", outer: "#9E1F14", outerRgb: "158,31,20", smoke: "rgba(22, 12, 12, 0.54)" },
  stone: { core: "#FFF9E8", mid: "#E8B86A", outer: "#6E481A", outerRgb: "110,72,26", smoke: "rgba(18, 16, 14, 0.56)" },
  tide:  { core: "#F2FFFF", mid: "#4CD4FF", outer: "#0E4C8A", outerRgb: "14,76,138", smoke: "rgba(8, 18, 30, 0.48)" },
  prism: { core: "#FFF5FF", mid: "#D874FF", outer: "#541484", outerRgb: "84,20,132", smoke: "rgba(18, 10, 28, 0.50)" },
  time:  { core: "#F6FFF8", mid: "#9CF0AE", outer: "#1E6648", outerRgb: "30,102,72", smoke: "rgba(12, 20, 22, 0.46)" },
  marsh: { core: "#FFFBE6", mid: "#E8C65A", outer: "#345C2E", outerRgb: "52,92,46",  smoke: "rgba(14, 22, 16, 0.50)" },
};

/** Damped camera trauma shake strictly reserved for Ultimates & Shutdown kills (never basic attacks). */
export function hdTraumaShakeAt(state: MatchViewState): { shakeX: number; shakeY: number } {
  let trauma = 0;
  for (const u of state.effects.ults) {
    const impactT = u.hitT ?? u.startedAt + 0.12;
    const age = state.t - impactT;
    if (age >= 0 && age < 0.28) {
      trauma = Math.max(trauma, (1 - age / 0.28) * 1.0);
    }
  }
  for (const p of state.effects.ultPulses) {
    const age = state.t - p.startedAt;
    if (age >= 0 && age < 0.24) {
      trauma = Math.max(trauma, (1 - age / 0.24) * 0.85);
    }
  }
  for (const b of state.effects.killBursts) {
    if (!b.shutdown) continue;
    const age = state.t - b.startedAt;
    if (age >= 0 && age < 0.24) {
      trauma = Math.max(trauma, (1 - age / 0.24) * 0.9);
    }
  }
  if (trauma <= 0.02) return { shakeX: 0, shakeY: 0 };
  const amp = trauma * trauma * 3.6; // subtle 2-3.6px damped punch
  return {
    shakeX: Math.sin(state.t * 145.3) * amp,
    shakeY: Math.cos(state.t * 173.7) * amp * 0.72,
  };
}

// ---------------------------------------------------------------------------
// 1. Per-champion Weapon Attack VFX (target-aligned, quiet hierarchy, dual-pass)

export function drawHdUnitAttackVfx(
  ctx: CanvasRenderingContext2D,
  unit: UnitView,
  px: number,
  py: number,
  dir: number,
  atkSlash: number,
  aimAng = dir > 0 ? 0 : Math.PI,
): void {
  if (atkSlash <= 0.12) return;
  const prof = vfxProfile(unit.champ);
  const teamHex = TEAM_HEX[unit.team];
  // Anchor weapon slash & muzzle glint at exact per-champion weapon offset
  const { mx: sx, my: sy } = weaponMuzzlePx(unit.champ, px, py, aimAng);

  ctx.save();
  ctx.lineCap = "round";

  if (prof.attack === "arrow" || prof.attack === "shard" || prof.attack === "musket" || prof.attack === "shell" || prof.attack === "orb") {
    // Quiet, crisp ranged muzzle glint anchored directly at exact barrel/bow/staff tip
    const mx = sx;
    const my = sy;
    const r = (prof.attack === "musket" || prof.attack === "shell" ? 11 : 7.5) * atkSlash;
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = atkSlash * 0.68;
    const g = ctx.createRadialGradient(mx, my, 1, mx, my, r);
    g.addColorStop(0, "#FFFFFF");
    g.addColorStop(0.45, prof.primary);
    g.addColorStop(1, `rgba(${prof.rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fill();
    if (prof.attack === "musket") {
      ctx.strokeStyle = "#FFF5D6";
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 4; i++) {
        const a = aimAng + (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.cos(a) * r * 1.25, my + Math.sin(a) * r * 1.25);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  // Rotate melee smear cleanly onto the exact target angle
  ctx.translate(sx, sy);
  ctx.rotate(aimAng);

  if (prof.attack === "twin") {
    // Ivo: crisp Alpha-backed + Additive X cross-slash (sharp lethal shape language)
    ctx.globalAlpha = atkSlash * 0.78;
    for (const sign of [-1, 1]) {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(8, 10, 16, 0.75)";
      ctx.lineWidth = 5.5 * atkSlash;
      ctx.beginPath();
      ctx.moveTo(-7, -10 * sign);
      ctx.quadraticCurveTo(4, 0, 13, 10 * sign);
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = prof.primary;
      ctx.lineWidth = 3 * atkSlash;
      ctx.stroke();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1.2 * atkSlash;
      ctx.stroke();
    }
  } else if (prof.attack === "claw") {
    // Mott: 3 sharp tapered parallel claw rakes
    ctx.globalAlpha = atkSlash * 0.80;
    for (const dy of [-6.5, 0, 6.5]) {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(8, 10, 16, 0.72)";
      ctx.lineWidth = 4.2 * atkSlash;
      ctx.beginPath();
      ctx.moveTo(-6, dy - 3);
      ctx.quadraticCurveTo(6, dy, 15, dy + 4);
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = prof.primary;
      ctx.lineWidth = 2.2 * atkSlash;
      ctx.stroke();
    }
  } else if (prof.attack === "chain") {
    // Tolle / Corvan: curving linked steel chain whip with spark tip
    ctx.globalAlpha = atkSlash * 0.78;
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(8, 10, 16, 0.78)";
    ctx.lineWidth = 5 * atkSlash;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(-4, 0, 19, -1.15, 1.05);
    ctx.stroke();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = prof.secondary;
    ctx.lineWidth = 2.6 * atkSlash;
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (prof.attack === "ink") {
    // Quill: pure Alpha calligraphic black-ink brush arc + crisp paper-white highlight edge
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = atkSlash * 0.88;
    ctx.strokeStyle = "#090B12";
    ctx.lineWidth = 6.5 * atkSlash;
    ctx.beginPath();
    ctx.arc(-4, 0, 19, -1.15, 0.95);
    ctx.stroke();
    ctx.strokeStyle = "#F5F5F0";
    ctx.lineWidth = 2 * atkSlash;
    ctx.beginPath();
    ctx.arc(-2.5, 0, 19.5, -1.0, 0.85);
    ctx.stroke();
  } else if (prof.attack === "slam") {
    // Brannoch / Garrow / Torun / Ostra / Hobb: Alpha dark shock-outline + warm stone-amber cleave
    ctx.globalAlpha = atkSlash * 0.76;
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(10, 12, 18, 0.72)";
    ctx.lineWidth = 8 * atkSlash;
    ctx.beginPath();
    ctx.arc(-4, 0, 18, -1.2, 0.95);
    ctx.stroke();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = prof.primary;
    ctx.lineWidth = 4.6 * atkSlash;
    ctx.stroke();
    ctx.strokeStyle = "#FFF4D8";
    ctx.lineWidth = 1.6 * atkSlash;
    ctx.beginPath();
    ctx.arc(-2, 0, 19, -1.0, 0.8);
    ctx.stroke();
  } else {
    // Blade / Hook: Alpha dark edge + saturated team/weapon smear (controlled auto-attack hierarchy)
    ctx.globalAlpha = atkSlash * 0.74;
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(10, 12, 18, 0.72)";
    ctx.lineWidth = 6.5 * atkSlash;
    ctx.beginPath();
    ctx.arc(-4, 0, 18, -1.1, 1.0);
    ctx.stroke();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = teamHex;
    ctx.lineWidth = 3.8 * atkSlash;
    ctx.stroke();
    ctx.strokeStyle = prof.primary;
    ctx.lineWidth = 1.8 * atkSlash;
    ctx.beginPath();
    ctx.arc(-2, 0, 18.8, -0.95, 0.85);
    ctx.stroke();
  }
  // Crisp leading edge strike spark on melee impacts (keeps 2.5D swings readable without clutter)
  if (atkSlash > 0.45 && prof.attack !== "ink") {
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = "#FFF8E4";
    ctx.globalAlpha = (atkSlash - 0.45) * 1.4;
    for (const angOff of [-0.25, 0.35]) {
      ctx.beginPath();
      ctx.arc(-2 + Math.cos(angOff) * 20, Math.sin(angOff) * 20, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 2. Ground Pass (UNDER champions & pillars): Elemental Telegraphs, Walls, Ult Floors

function drawDissolveFragments(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  erode: number,
  seed: number,
  color: string,
  count = 14,
  additive = true,
): void {
  if (erode <= 0.02 || erode >= 0.98) return;
  ctx.save();
  ctx.globalCompositeOperation = additive ? "lighter" : "source-over";
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + seed * 1.37;
    const jitter = 0.72 + ((i * 37) % 10) * 0.035;
    const drift = 1 + erode * 0.22;
    const px = cx + Math.cos(a) * rx * jitter * drift;
    const py = cy + Math.sin(a) * ry * jitter * drift - erode * 14;
    const sz = Math.max(0.4, (3.2 + (i % 3)) * (1 - erode));
    ctx.globalAlpha = (1 - erode) * 0.78;
    ctx.beginPath();
    ctx.arc(px, py, sz, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawThemedAoERing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  progress: number,
  t: number,
  team: Team,
  prof: ChampVfxProfile,
  strong: boolean,
): void {
  const teamHex = TEAM_HEX[team];
  const teamRgb = TEAM_RGB[team];
  ctx.save();

  // --- ALPHA PASS (source-over): dark grounding contrast & dense matter (smoke/stone/fog) ---
  ctx.globalCompositeOperation = "source-over";
  // Subtle dark shadow vignette inside AoE so bright elements never wash out to white (quieter for Q/W!)
  ctx.fillStyle = `rgba(8, 10, 16, ${strong ? 0.30 : 0.13})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // Base tinted ground wash
  ctx.fillStyle = `rgba(${prof.rgb}, ${strong ? 0.16 : 0.08})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // Inner expanding cast-progress fill sweep (exact detonation timing tell)
  ctx.fillStyle = `rgba(${teamRgb}, ${strong ? 0.22 : 0.11})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * progress, ry * progress, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dense alpha dark fissures / smoke clouds for heavy themes
  if (prof.theme === "stone") {
    ctx.strokeStyle = "rgba(8, 10, 14, 0.85)";
    ctx.lineWidth = strong ? 4.4 : 3;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.35;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rx * 0.15, cy + Math.sin(a) * ry * 0.15);
      ctx.lineTo(cx + Math.cos(a + 0.14) * rx * 0.52 * progress, cy + Math.sin(a + 0.14) * ry * 0.52 * progress);
      ctx.lineTo(cx + Math.cos(a - 0.06) * rx * 0.92 * progress, cy + Math.sin(a - 0.06) * ry * 0.92 * progress);
      ctx.stroke();
    }
  } else if (prof.theme === "kiln" || prof.theme === "marsh") {
    // Opaque-ish Alpha smoke / marsh fog puffs around the rim
    ctx.fillStyle = prof.theme === "kiln" ? "rgba(22, 16, 18, 0.42)" : "rgba(18, 28, 24, 0.38)";
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + t * 0.6;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * rx * 0.72, cy + Math.sin(a) * ry * 0.72, 9 + (i % 3) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Dark Alpha hitbox-locked outer contrast stroke (keeps exact edge razor sharp)
  ctx.strokeStyle = "rgba(8, 10, 16, 0.82)";
  ctx.lineWidth = strong ? 4.5 : 3.4;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  // --- ADDITIVE PASS (lighter): luminous core accents, UV-scrolling energy, shape language ---
  ctx.globalCompositeOperation = "lighter";

  if (prof.theme === "stone") {
    ctx.strokeStyle = `rgba(${prof.rgb}, ${0.65 + 0.3 * progress})`;
    ctx.lineWidth = strong ? 2 : 1.4;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.35;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rx * 0.15, cy + Math.sin(a) * ry * 0.15);
      ctx.lineTo(cx + Math.cos(a + 0.14) * rx * 0.52 * progress, cy + Math.sin(a + 0.14) * ry * 0.52 * progress);
      ctx.lineTo(cx + Math.cos(a - 0.06) * rx * 0.92 * progress, cy + Math.sin(a - 0.06) * ry * 0.92 * progress);
      ctx.stroke();
    }
  } else if (prof.theme === "tide") {
    for (let k = 0; k < 2; k++) {
      const rp = (progress + k * 0.5) % 1;
      ctx.strokeStyle = `rgba(${prof.rgb}, ${(1 - rp) * 0.65})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * (0.25 + rp * 0.75), ry * (0.25 + rp * 0.75), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (prof.theme === "prism") {
    // Sharp triangular/hexagonal damage shape language
    ctx.strokeStyle = prof.primary;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * Math.PI * 2 + t * 0.9;
      const x = cx + Math.cos(a) * rx * 0.78;
      const y = cy + Math.sin(a) * ry * 0.78;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (prof.theme === "time") {
    ctx.strokeStyle = prof.secondary;
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rx * 0.82, cy + Math.sin(a) * ry * 0.82);
      ctx.lineTo(cx + Math.cos(a) * rx * 0.98, cy + Math.sin(a) * ry * 0.98);
      ctx.stroke();
    }
    const handA = -Math.PI / 2 + progress * Math.PI * 2;
    ctx.strokeStyle = prof.primary;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(handA) * rx * 0.88, cy + Math.sin(handA) * ry * 0.88);
    ctx.stroke();
  } else if (prof.theme === "kiln") {
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx * 0.75);
    g.addColorStop(0, `rgba(${prof.rgb}, ${0.32 * progress})`);
    g.addColorStop(1, `rgba(${prof.rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFF0C2";
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + t * 2.1;
      const rr = 0.3 + ((i * 0.17 + t * 0.6) % 0.65);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * rx * rr, cy + Math.sin(a) * ry * rr, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = prof.primary;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -t * 40;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.72, ry * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }

  // UV-scrolling inner energy ring (shows live directional flow)
  ctx.strokeStyle = prof.primary;
  ctx.lineWidth = strong ? 1.8 : 1.3;
  ctx.setLineDash([10, 8]);
  ctx.lineDashOffset = -t * 75;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.90, ry * 0.90, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;

  // Exact hitbox-locked crisp outer team rim (never blurs past true collision edge!)
  ctx.globalCompositeOperation = "source-over";
  ctx.strokeStyle = strong ? "#FFE38A" : teamHex;
  ctx.lineWidth = strong ? 2.2 : 1.3;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Sharp triangular spike markers on strong lethal AoEs (shape language!)
  if (strong && prof.theme !== "time") {
    ctx.fillStyle = teamHex;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const ox = cx + Math.cos(a) * rx;
      const oy = cy + Math.sin(a) * ry;
      ctx.beginPath();
      ctx.moveTo(ox + Math.cos(a) * 6, oy + Math.sin(a) * 4.5);
      ctx.lineTo(ox + Math.cos(a + 0.14) * -3, oy + Math.sin(a + 0.14) * -2);
      ctx.lineTo(ox + Math.cos(a - 0.14) * -3, oy + Math.sin(a - 0.14) * -2);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Stage 5 — Dissipation / Aftermath (Lingering Ground Decals):
 * Low-opacity scorch marks, basalt fissures, damp tidal rings, and cooling embers
 * that settle into the arena floor for 1.8-2.4s after AoEs, projectiles, and Ults end,
 * strictly rendered UNDER active telegraphs & champions so readability is never blocked.
 */
function drawHdAftermathGround(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
): void {
  const AFTERMATH_DUR = 2.4;

  const drawScorch = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    age: number,
    prof: ChampVfxProfile,
    seed: number,
    heavy: boolean,
  ) => {
    const fade = 1 - clamp01(age / AFTERMATH_DUR);
    if (fade <= 0.02) return;
    const ramp = BLACKBODY[prof.theme];

    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    // Subtle dark ground imprint (scorch / damp puddle / stone crater)
    const g = ctx.createRadialGradient(cx, cy, rx * 0.1, cx, cy, rx);
    g.addColorStop(0, prof.theme === "kiln"
      ? `rgba(14, 9, 10, ${fade * (heavy ? 0.42 : 0.28)})`
      : prof.theme === "tide"
        ? `rgba(10, 26, 40, ${fade * (heavy ? 0.36 : 0.24)})`
        : `rgba(10, 12, 18, ${fade * (heavy ? 0.36 : 0.24)})`);
    g.addColorStop(0.7, `rgba(${ramp.outerRgb}, ${fade * (heavy ? 0.16 : 0.10)})`);
    g.addColorStop(1, "rgba(10, 12, 18, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    if (prof.theme === "stone" || heavy) {
      // Hairline fractured basalt cracks fading back into the stone floor
      ctx.strokeStyle = `rgba(6, 8, 12, ${fade * 0.55})`;
      ctx.lineWidth = heavy ? 2.0 : 1.3;
      const nCracks = heavy ? 6 : 4;
      for (let i = 0; i < nCracks; i++) {
        const a = (i / nCracks) * Math.PI * 2 + seed * 1.1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rx * 0.12, cy + Math.sin(a) * ry * 0.12);
        ctx.lineTo(cx + Math.cos(a + 0.18) * rx * 0.48, cy + Math.sin(a + 0.18) * ry * 0.48);
        ctx.lineTo(cx + Math.cos(a - 0.10) * rx * 0.85, cy + Math.sin(a - 0.10) * ry * 0.85);
        ctx.stroke();
      }
    } else if (prof.theme === "tide") {
      // Thin drying tidal foam perimeter
      ctx.strokeStyle = `rgba(155, 225, 255, ${fade * 0.22})`;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([7, 9]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Faint cooling embers / drifting wisps (only while fresh)
    if (fade > 0.22) {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = ramp.mid;
      const nEmbers = heavy ? 6 : 3;
      for (let i = 0; i < nEmbers; i++) {
        const a = (i / nEmbers) * Math.PI * 2 + seed * 2.3;
        const rr = 0.25 + ((i * 29) % 10) * 0.06;
        const driftY = age * (7 + (i % 3) * 3);
        ctx.globalAlpha = (fade - 0.22) * 0.58;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * rx * rr, cy + Math.sin(a) * ry * rr - driftY, heavy ? 1.8 : 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  // Recently finished AoE/self telegraphs
  for (const tele of state.effects.telegraphs) {
    if (tele.kind !== "aoe" && tele.kind !== "double-ring" && tele.kind !== "self") continue;
    const age = state.t - tele.endsAt;
    if (age < 0 || age > AFTERMATH_DUR) continue;
    const target = tele.targetId ? state.units[tele.targetId as keyof typeof state.units] : null;
    const pos = world(target?.x ?? tele.aimX, target?.y ?? tele.aimY);
    const r = Math.max(tele.radius, 1.0);
    drawScorch(pos.px, pos.py, r * TILE_W * 0.88, r * TILE_H * 0.88, age, vfxProfile(tele.champ), tele.endsAt, tele.isUlt);
  }
  // Recently finished Ultimates
  for (const u of state.effects.ults) {
    if (u.champ === "helvar") continue; // authored Cliffwake ridge owns the aftermath
    const age = state.t - u.endsAt;
    if (age < 0 || age > AFTERMATH_DUR + 0.6) continue;
    const pos = world(u.anchorX, u.anchorY);
    drawScorch(pos.px, pos.py, 78, 50, age * 0.85, vfxProfile(u.champ), u.startedAt, true);
  }
  // Recently landed non-auto skill projectiles (small crisp scorch / puddle where they hit)
  for (const p of state.effects.projectiles) {
    if (p.isAuto || p.champ === "helvar") continue;
    const age = state.t - p.endedAt;
    if (age < 0 || age > 1.6) continue;
    const pos = world(p.toX, p.toY);
    drawScorch(pos.px, pos.py, 28, 18, age * 1.5, vfxProfile(p.champ), p.spawnT, false);
  }
}

/**
 * Dash / Blink Mobility Afterimages (Ghosting), Speed Lines & Displacement Rings:
 * Tracks fast-moving champions along dash telegraphs or high-velocity movement bursts.
 */
function drawHdDashAfterimages(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  assets?: WatchAssets,
): void {
  const renderedUnits = new Set<string>();

  const drawGhostBurst = (
    u: UnitView,
    fromPx: number,
    fromPy: number,
    toPx: number,
    toPy: number,
    fade: number,
  ) => {
    const dist = Math.hypot(toPx - fromPx, toPy - fromPy);
    if (dist < 14 || fade <= 0.04) return;
    const prof = vfxProfile(u.champ);
    const teamHex = TEAM_HEX[u.team];
    const teamRgb = TEAM_RGB[u.team];
    const mini = assets?.mini25d?.[u.champ] ?? null;

    ctx.save();
    // 1. Departure displacement ring at origin
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = `rgba(8, 10, 16, ${fade * 0.65})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.ellipse(fromPx, fromPy, 22 + (1 - fade) * 14, 10 + (1 - fade) * 6, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = teamHex;
    ctx.globalAlpha = fade * 0.72;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(fromPx, fromPy, 22 + (1 - fade) * 14, 10 + (1 - fade) * 6, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 2. Directional speed lines along dash vector
    const ang = Math.atan2(toPy - fromPy, toPx - fromPx);
    const perp = ang + Math.PI / 2;
    for (let i = -1; i <= 1; i++) {
      const off = i * 9;
      const sx = fromPx + Math.cos(perp) * off;
      const sy = fromPy - 20 + Math.sin(perp) * off;
      const ex = toPx + Math.cos(perp) * off * 0.45;
      const ey = toPy - 20 + Math.sin(perp) * off * 0.45;
      const g = ctx.createLinearGradient(sx, sy, ex, ey);
      g.addColorStop(0, `rgba(${teamRgb}, 0)`);
      g.addColorStop(0.6, `rgba(${prof.rgb}, ${fade * 0.52})`);
      g.addColorStop(1, `rgba(255,255,255,${fade * 0.7})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = i === 0 ? 2.4 : 1.3;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }

    // 3. 3 translucent ghost afterimages trailing behind the champion
    const ghosts = 3;
    for (let k = 0; k < ghosts; k++) {
      const frac = 0.22 + k * 0.26; // 0.22, 0.48, 0.74 from origin -> current
      const gx = lerp(fromPx, toPx, frac);
      const gy = lerp(fromPy, toPy, frac);
      const gAlpha = fade * (0.14 + k * 0.12);
      ctx.save();
      ctx.globalAlpha = gAlpha;
      const miniW = mini ? (("naturalWidth" in mini ? mini.naturalWidth : 0) || mini.width) : 0;
      const miniH = mini ? (("naturalHeight" in mini ? mini.naturalHeight : 0) || mini.height) : 0;
      if (mini && miniW) {
        const w = 52;
        const h = Math.round(w * (miniH / miniW));
        ctx.translate(gx, gy + 4);
        if (u.facing === "left") ctx.scale(-1, 1);
        ctx.drawImage(mini, -w / 2, -h + 4, w, h);
      } else {
        // Stylized spectral standee ghost silhouette
        const grad = ctx.createRadialGradient(gx, gy - 22, 2, gx, gy - 22, 19);
        grad.addColorStop(0, `rgba(255,255,255,${0.55})`);
        grad.addColorStop(0.5, `rgba(${teamRgb}, 0.75)`);
        grad.addColorStop(1, `rgba(${teamRgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(gx, gy - 22, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = teamHex;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(gx, gy - 22, 15, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  };

  // Explicit dash telegraphs (active + lingering arrival trail). The linger is
  // long enough for self-dashes, which land ~1.3 s after cast end, to keep a
  // readable motion trail; zero-length telegraphs are arrival smears.
  const DASH_TRAIL_LINGER = 0.6;
  for (const tele of state.effects.telegraphs) {
    if (tele.kind !== "dash") continue;
    if (state.t < tele.startedAt || state.t > tele.endsAt + DASH_TRAIL_LINGER) continue;
    const u = state.units[tele.unitId];
    if (!u || !u.alive) continue;
    renderedUnits.add(u.id);
    const cur = world(u.x, u.y);
    const aim = world(tele.aimX, tele.aimY);
    if (tele.id.startsWith("dashland:")) {
      const fade = 1 - clamp01((state.t - tele.startedAt) / (tele.endsAt - tele.startedAt));
      drawGhostBurst(u, aim.px, aim.py, cur.px, cur.py, fade);
      continue;
    }
    const post = Math.max(0, state.t - tele.endsAt);
    const fade = 1 - clamp01(post / DASH_TRAIL_LINGER);
    // Trail behind unit toward aim/origin
    const backX = cur.px - (aim.px - cur.px) * 0.45;
    const backY = cur.py - (aim.py - cur.py) * 0.45;
    drawGhostBurst(u, backX, backY, cur.px, cur.py, fade);
  }

  // High-speed dash/lunge bursts from unit velocity (e.g., Recoil Step, Pounce, Feint Step)
  for (const u of Object.values(state.units)) {
    if (!u.alive || renderedUnits.has(u.id)) continue;
    const spd = Math.hypot(u.vx, u.vy);
    if (spd < 5.2) continue;
    const cur = world(u.x, u.y);
    const trailSec = 0.22;
    const prev = world(u.x - u.vx * trailSec, u.y - u.vy * trailSec);
    const intensity = clamp01((spd - 5.0) / 4.5);
    drawGhostBurst(u, prev.px, prev.py, cur.px, cur.py, 0.55 + 0.45 * intensity);
  }
}

function drawHdTelegraphsGround(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  telegraphs: TelegraphFx[],
): void {
  for (const tele of telegraphs) {
    const caster = state.units[tele.unitId];
    if (!caster || !caster.alive) continue;
    // Snare ring (Huntress Switchback): pulsing trap ring, no cast spoke.
    if (tele.id.startsWith("trap:")) {
      const prof = vfxProfile(tele.champ);
      const ramp = BLACKBODY[prof.theme];
      const p = world(tele.aimX, tele.aimY);
      const prog = clamp01(
        (state.t - tele.startedAt) / Math.max(1e-6, tele.endsAt - tele.startedAt),
      );
      const pulse = 0.72 + 0.28 * Math.sin(state.t * 9);
      const rx = tele.radius * TILE_W;
      const ry = tele.radius * TILE_H * 0.72;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = (1 - prog) * 0.95 * pulse;
      ctx.strokeStyle = ramp.mid;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.ellipse(p.px, p.py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < 8; i++) {
        const th = (i / 8) * Math.PI * 2;
        const ix = p.px + Math.cos(th) * (rx - 2);
        const iy = p.py + Math.sin(th) * (ry - 2);
        ctx.strokeStyle = ramp.core;
        ctx.beginPath();
        ctx.moveTo(ix, iy);
        ctx.lineTo(ix - Math.cos(th) * 5, iy - Math.sin(th) * 4);
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }
    const a = world(caster.x, caster.y);
    const target = tele.targetId
      ? state.units[tele.targetId as keyof typeof state.units]
      : null;
    const aim = world(target?.x ?? tele.aimX, target?.y ?? tele.aimY);
    const prof = vfxProfile(tele.champ);
    const ramp = BLACKBODY[prof.theme];
    const teamHex = TEAM_HEX[tele.team];
    const teamRgb = TEAM_RGB[tele.team];
    const progress = clamp01(
      (state.t - tele.startedAt) / Math.max(1e-6, tele.endsAt - tele.startedAt),
    );
    const strong = tele.isUlt;

    ctx.save();
    if (tele.kind === "line" || tele.kind === "dotted-leash" || tele.kind === "dash") {
      ctx.lineCap = "round";
      const beamPulse = 0.85 + 0.15 * Math.sin(state.t * 28);
      // Alpha dark contrast backing + UV-scrolling flowing energy stream
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = ramp.smoke;
      ctx.lineWidth = (strong ? 12 : 8) * beamPulse;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py - 8);
      ctx.lineTo(aim.px, aim.py - 8);
      ctx.stroke();

      ctx.globalCompositeOperation = "lighter";
      const grad = ctx.createLinearGradient(a.px, a.py - 8, aim.px, aim.py - 8);
      grad.addColorStop(0, ramp.outer);
      grad.addColorStop(0.55, ramp.mid);
      grad.addColorStop(1, ramp.core);
      ctx.strokeStyle = grad;
      ctx.lineWidth = (strong ? 7.5 : 4.8) * beamPulse;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py - 8);
      ctx.lineTo(aim.px, aim.py - 8);
      ctx.stroke();

      // UV-scrolling multi-frequency inner plasma core
      ctx.strokeStyle = strong ? "#FFE38A" : ramp.core;
      ctx.lineWidth = strong ? 2.6 : 1.7;
      ctx.setLineDash([12, 6]);
      ctx.lineDashOffset = -state.t * 135;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py - 8);
      ctx.lineTo(aim.px, aim.py - 8);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;

      // Continuous pulsing anchor bursts at caster origin & beam tip
      for (const [bx, by, rad] of [[a.px, a.py - 8, strong ? 14 : 9.5], [aim.px, aim.py - 8, strong ? 16 : 11]] as const) {
        const ar = rad * beamPulse;
        const ag = ctx.createRadialGradient(bx, by, 1, bx, by, ar);
        ag.addColorStop(0, ramp.core);
        ag.addColorStop(0.45, ramp.mid);
        ag.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.arc(bx, by, ar, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (tele.kind === "cone") {
      const ang = Math.atan2(aim.py - a.py, aim.px - a.px);
      const len = Math.hypot(aim.px - a.px, aim.py - a.py) || tele.radius * TILE_W || 92;
      const half = ((tele.width > 0 ? 38 : 32) * Math.PI) / 180;
      ctx.fillStyle = `rgba(${prof.rgb}, 0.14)`;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py);
      ctx.arc(a.px, a.py, len, ang - half, ang + half);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = `rgba(${teamRgb}, 0.22)`;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py);
      ctx.arc(a.px, a.py, len * progress, ang - half, ang + half);
      ctx.closePath();
      ctx.fill();

      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = teamHex;
      ctx.lineWidth = strong ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py);
      ctx.arc(a.px, a.py, len, ang - half, ang + half);
      ctx.closePath();
      ctx.stroke();
    } else if (tele.kind === "aoe" || tele.kind === "double-ring" || tele.kind === "self") {
      const baseR = Math.max(tele.radius, tele.kind === "self" ? 0.95 : 1.25);
      const rx = baseR * TILE_W * (strong ? 1.15 : 1);
      const ry = baseR * TILE_H * (strong ? 1.15 : 1);
      const c = tele.kind === "self" ? a : aim;
      drawThemedAoERing(ctx, c.px, c.py, rx, ry, progress, state.t, tele.team, prof, strong);
      // Signature Q/W champion flourishes
      if (tele.champ === "tavi") {
        // Pure chalk-white salt ring rim on Salt Ring
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = "#F0EBE0";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(c.px, c.py, rx * 0.96, ry * 0.96, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (tele.champ === "wenna") {
        // Pale pink dog-rose petal markers on Hedge Ward
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = "#F5A8C8";
        for (let i = 0; i < 4; i++) {
          const ba = (i / 4) * Math.PI * 2 + state.t * 0.8;
          ctx.beginPath();
          ctx.arc(c.px + Math.cos(ba) * rx * 0.94, c.py + Math.sin(ba) * ry * 0.94, 3.0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (tele.champ === "mott") {
        // Dark shadow-ink claw scratch marks inside Rake / Pounce zone
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = "rgba(8, 6, 12, 0.72)";
        ctx.lineWidth = 3.2;
        for (const dy of [-6, 0, 6]) {
          ctx.beginPath();
          ctx.moveTo(c.px - rx * 0.45, c.py + dy - 5);
          ctx.lineTo(c.px + rx * 0.45, c.py + dy + 5);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
}

function drawHdWalls(ctx: CanvasRenderingContext2D, state: MatchViewState, strips: SkillStripFx[]): void {
  for (const s of strips) {
    if (s.wallX0 == null || s.wallY0 == null || s.wallX1 == null || s.wallY1 == null) continue;
    const p0 = world(s.wallX0, s.wallY0);
    const p1 = world(s.wallX1, s.wallY1);
    const prof = vfxProfile(s.champ);
    const teamHex = TEAM_HEX[s.team];
    const life = clamp01((s.endsAt - state.t) / 0.35);

    ctx.save();
    ctx.globalAlpha = life;
    // Glowing ground trench line
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = teamHex;
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(p0.px, p0.py);
    ctx.lineTo(p1.px, p1.py);
    ctx.stroke();

    // Upright spectral reed/barrier columns along the wall segment
    const steps = 11;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const wx = lerp(p0.px, p1.px, f);
      const wy = lerp(p0.py, p1.py, f);
      const sway = Math.sin(state.t * 4.5 + i * 0.9) * 3;
      const h = 26 + (i % 3) * 6;
      const grad = ctx.createLinearGradient(wx, wy, wx + sway, wy - h);
      grad.addColorStop(0, prof.primary);
      grad.addColorStop(0.6, teamHex);
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.quadraticCurveTo(wx + sway * 0.5, wy - h * 0.5, wx + sway, wy - h);
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function drawHdUltsGround(ctx: CanvasRenderingContext2D, state: MatchViewState, ults: UltFx[]): void {
  for (const u of ults) {
    if (u.champ === "helvar" || u.champ === "teodric" || u.champ === "ysol" || u.champ === "vashti" || u.champ === "pell") continue; // authored strips replace procedural ult cone/ridge
    const dur = Math.max(0.4, u.endsAt - u.startedAt);
    const p = clamp01((state.t - u.startedAt) / dur);
    const fade = p < 0.78 ? 1 : 1 - (p - 0.78) / 0.22;
    const hitU = u.hitT != null ? clamp01((state.t - u.hitT) / 0.7) : clamp01(p * 1.4);
    const { px, py } = world(u.anchorX, u.anchorY);
    const prof = vfxProfile(u.champ);
    const teamHex = TEAM_HEX[u.team];
    const teamRgb = TEAM_RGB[u.team];

    ctx.save();
    ctx.globalAlpha = fade;

    if (u.champ === "saelo") {
      // Saelo (Still Hour): giant luminous pewter clock-face dial + lime second hand
      const rx = 128;
      const ry = 82;
      ctx.fillStyle = "rgba(180, 170, 225, 0.14)";
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#D8D0F0";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = teamHex;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.78, ry * 0.78, 0, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.strokeStyle = i % 3 === 0 ? "#FFFFFF" : "rgba(216,208,240,0.65)";
        ctx.lineWidth = i % 3 === 0 ? 2.5 : 1.4;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(a) * rx * 0.82, py + Math.sin(a) * ry * 0.82);
        ctx.lineTo(px + Math.cos(a) * rx * 0.97, py + Math.sin(a) * ry * 0.97);
        ctx.stroke();
      }
      const handA = -Math.PI / 2 + p * Math.PI * 2.2;
      ctx.strokeStyle = "#A6F2B0";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(handA) * rx * 0.9, py + Math.sin(handA) * ry * 0.9);
      ctx.stroke();
    } else if (u.champ === "brannoch") {
      // Brannoch (Stonefast): 8 jagged molten-stone seismic fissures cracking outward
      const rx = 112 * (0.4 + 0.6 * hitU);
      const ry = 70 * (0.4 + 0.6 * hitU);
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        ctx.strokeStyle = "#E8B86A";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a + 0.14) * rx * 0.5, py + Math.sin(a + 0.14) * ry * 0.5);
        ctx.lineTo(px + Math.cos(a - 0.08) * rx, py + Math.sin(a - 0.08) * ry);
        ctx.stroke();
        ctx.strokeStyle = "#FFF4D0";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.strokeStyle = teamHex;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (u.champ === "tolle") {
      // Tolle (Upwelling): swirling foaming cyan/blue geyser whirlpool
      const rx = 118;
      const ry = 76;
      ctx.fillStyle = "rgba(94, 216, 255, 0.16)";
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      for (let k = 0; k < 3; k++) {
        const spin = state.t * 4.5 + (k * Math.PI * 2) / 3;
        ctx.strokeStyle = k === 0 ? "#E0FAFF" : "#5ED8FF";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(px, py, rx * (0.45 + k * 0.24), ry * (0.45 + k * 0.24), 0, spin, spin + 2.2);
        ctx.stroke();
      }
    } else if (u.champ === "ysol") {
      // Ysol (Vowbreak): golden harmonic kiln-bell resonance waves
      ctx.globalCompositeOperation = "lighter";
      for (let k = 0; k < 3; k++) {
        const wave = clamp01(hitU * 1.4 - k * 0.25);
        if (wave <= 0) continue;
        const rx = 28 + wave * 105;
        const ry = 18 + wave * 68;
        ctx.globalAlpha = fade * (1 - wave * 0.75);
        ctx.strokeStyle = k === 0 ? "#FFE38A" : "#FF9A4A";
        ctx.lineWidth = 4 - k;
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (u.champ === "sedge") {
      // Sedge (Mire Drowse): wide misty golden-amber lantern fog circle
      const rx = 122;
      const ry = 78;
      const g = ctx.createRadialGradient(px, py, 8, px, py, rx);
      g.addColorStop(0, "rgba(245, 200, 91, 0.30)");
      g.addColorStop(0.65, "rgba(158, 212, 122, 0.16)");
      g.addColorStop(1, "rgba(158, 212, 122, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#F5C85B";
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (u.champ === "helvar") {
      // Helvar (Cliffwake): directional jagged fault-line chasm cone
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const len = 180 * (0.35 + 0.65 * hitU);
      const half = 0.44;
      ctx.fillStyle = "rgba(114, 204, 255, 0.18)";
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, len, ang - half, ang + half);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      for (const delta of [-0.28, 0, 0.28]) {
        const a = ang + delta;
        ctx.strokeStyle = delta === 0 ? "#FFFFFF" : "#72CCFF";
        ctx.lineWidth = delta === 0 ? 3.2 : 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a + 0.06) * len * 0.5, py + Math.sin(a + 0.06) * len * 0.5);
        ctx.lineTo(px + Math.cos(a - 0.04) * len, py + Math.sin(a - 0.04) * len);
        ctx.stroke();
      }
    } else if (u.champ === "maelis") {
      // Maelis (Duskburst): 9.5-tile piercing prismatic laser beam floor channel!
      const caster = state.units[u.unitId];
      const ox = caster ? world(caster.x, caster.y).px : px;
      const oy = caster ? world(caster.x, caster.y).py : py;
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const lenPx = 9.5 * ((TILE_W + TILE_H) * 0.5);
      const halfW = 24 * (0.45 + 0.55 * snapOut(hitU));
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(ang);
      ctx.globalCompositeOperation = "lighter";
      const bg = ctx.createLinearGradient(0, -halfW, 0, halfW);
      bg.addColorStop(0, "rgba(228, 128, 255, 0)");
      bg.addColorStop(0.5, "rgba(228, 128, 255, 0.34)");
      bg.addColorStop(1, "rgba(228, 128, 255, 0)");
      ctx.fillStyle = bg;
      ctx.fillRect(0, -halfW, lenPx, halfW * 2);
      ctx.strokeStyle = "#F5C6FF";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -halfW * 0.65);
      ctx.lineTo(lenPx, -halfW * 0.65);
      ctx.moveTo(0, halfW * 0.65);
      ctx.lineTo(lenPx, halfW * 0.65);
      ctx.stroke();
      ctx.restore();
    } else if (u.champ === "calder") {
      // Calder (Ash Panic): 72° scorched volcanic cinder cone floor sweep!
      const caster = state.units[u.unitId];
      const ox = caster ? world(caster.x, caster.y).px : px;
      const oy = caster ? world(caster.x, caster.y).py : py;
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const coneLen = 7.2 * ((TILE_W + TILE_H) * 0.5) * (0.35 + 0.65 * snapOut(hitU));
      const halfA = (36 * Math.PI) / 180;
      ctx.globalCompositeOperation = "source-over";
      const sg = ctx.createRadialGradient(ox, oy, 10, ox, oy, coneLen);
      sg.addColorStop(0, "rgba(255, 110, 40, 0.42)");
      sg.addColorStop(0.6, "rgba(42, 16, 14, 0.44)");
      sg.addColorStop(1, "rgba(18, 10, 12, 0)");
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.arc(ox, oy, coneLen, ang - halfA, ang + halfA);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#FF7030";
      ctx.lineWidth = 2.6;
      ctx.stroke();
    } else if (u.champ === "mirren") {
      // Mirren (Kiln Chorus): glazed jade-orange hex sigil at primary target + chain-hex ground tethers
      const rx = 54 * (0.55 + 0.45 * snapOut(hitU));
      const ry = 35 * (0.55 + 0.45 * snapOut(hitU));
      drawThemedAoERing(ctx, px, py, rx, ry, hitU, state.t, u.team, prof, true);
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#FF9A4A";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(px - 22, py);
      ctx.quadraticCurveTo(px, py - 15, px + 22, py);
      ctx.quadraticCurveTo(px, py + 15, px - 22, py);
      ctx.stroke();
      ctx.fillStyle = "#FFF0C2";
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (u.champ === "torun") {
      // Torun (Lock-Tide): 8.2-tile rolling sluice-gate tidal channel!
      const caster = state.units[u.unitId];
      const ox = caster ? world(caster.x, caster.y).px : px;
      const oy = caster ? world(caster.x, caster.y).py : py;
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const fullLen = 8.2 * ((TILE_W + TILE_H) * 0.5);
      const waveLen = fullLen * (0.28 + 0.72 * snapOut(hitU));
      const halfW = 42;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(ang);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(12, 54, 60, 0.46)";
      ctx.fillRect(0, -halfW, waveLen, halfW * 2);
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#4CD4C8";
      ctx.lineWidth = 3;
      ctx.strokeRect(0, -halfW, waveLen, halfW * 2);
      // Foaming wave-front crest line
      ctx.strokeStyle = "#E8FFFF";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(waveLen, -halfW);
      ctx.lineTo(waveLen, halfW);
      ctx.stroke();
      ctx.restore();
    } else if (u.champ === "vashti") {
      // Vashti (Floodgate): brass-rimmed canal lock whirlpool + surging cross-channels
      const rx = 104 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 66 * (0.45 + 0.55 * snapOut(hitU));
      drawThemedAoERing(ctx, px, py, rx, ry, hitU, state.t, u.team, prof, true);
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#E8BE68";
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + state.t * 2.4;
        ctx.beginPath();
        ctx.ellipse(px, py, rx * 0.72, ry * 0.72, 0, a, a + 0.9);
        ctx.stroke();
      }
    } else if (u.champ === "ivo") {
      // Ivo (Turncoat): split dual-tone ring (dark plum shadow half + pale bone-ivory half)
      const rx = 74 * (0.5 + 0.5 * snapOut(hitU));
      const ry = 46 * (0.5 + 0.5 * snapOut(hitU));
      const spin = state.t * 3.8;
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(8, 10, 16, 0.84)";
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#D478B8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, spin, spin + Math.PI);
      ctx.stroke();
      ctx.strokeStyle = "#F2EAD8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, spin + Math.PI, spin + Math.PI * 2);
      ctx.stroke();
    } else if (u.champ === "mott") {
      // Mott (Lights Out): deep pitch-black Alpha shadow gloom pool + crimson-orange lantern rim
      const rx = 98 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 62 * (0.45 + 0.55 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      const dg = ctx.createRadialGradient(px, py, 6, px, py, rx);
      dg.addColorStop(0, "rgba(6, 5, 10, 0.74)");
      dg.addColorStop(0.72, "rgba(14, 8, 14, 0.45)");
      dg.addColorStop(1, "rgba(6, 5, 10, 0)");
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#FF6048";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -state.t * 95;
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.92, ry * 0.92, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (u.champ === "pell") {
      // Pell (Lockstep Barrage): brass-rimmed artillery firing cone with range hash graduations
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const len = 215 * (0.45 + 0.55 * snapOut(hitU));
      const half = 0.42;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(18, 16, 12, 0.28)";
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, len, ang - half, ang + half);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#F0C878";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, len, ang - half, ang + half);
      ctx.closePath();
      ctx.stroke();
      // Brass range graduation arcs inside firing lane
      ctx.strokeStyle = "rgba(240, 200, 120, 0.52)";
      ctx.lineWidth = 1.4;
      for (const frac of [0.38, 0.68]) {
        ctx.beginPath();
        ctx.arc(px, py, len * frac, ang - half, ang + half);
        ctx.stroke();
      }
    } else if (u.champ === "hobb") {
      // Hobb (Reaping Ring): harvest-gold scythe track + dark mud/straw outer ring
      const rx = 118 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 74 * (0.45 + 0.55 * snapOut(hitU));
      drawThemedAoERing(ctx, px, py, rx, ry, hitU, state.t, u.team, prof, true);
      ctx.globalCompositeOperation = "lighter";
      const sweep = state.t * 6.5;
      ctx.strokeStyle = "#FFE28A";
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.88, ry * 0.88, 0, sweep, sweep + 2.4);
      ctx.stroke();
    } else if (u.champ === "wenna") {
      // Wenna (Bramble Sanctuary): intertwined moss-briar healing sanctuary ring with 6 pale pink dog-rose blossoms
      const rx = 112 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 72 * (0.45 + 0.55 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      const wg = ctx.createRadialGradient(px, py, 8, px, py, rx);
      wg.addColorStop(0, "rgba(74, 178, 108, 0.22)");
      wg.addColorStop(0.75, "rgba(42, 118, 72, 0.14)");
      wg.addColorStop(1, "rgba(42, 118, 72, 0)");
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(18, 36, 22, 0.84)";
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#74D484";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      // 6 pale pink dog-rose blossoms around the sanctuary rim
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + state.t * 0.45;
        const bx = px + Math.cos(a) * rx * 0.96;
        const by = py + Math.sin(a) * ry * 0.96;
        ctx.fillStyle = "#F5A8C8";
        ctx.beginPath();
        ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#FFF4D2";
        ctx.beginPath();
        ctx.arc(bx, by, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (u.champ === "ostra") {
      // Ostra (Seawall): heavy driftwood-and-foam double bastion ring with iron-strap tick marks
      const rx = 124 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 78 * (0.45 + 0.55 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(14, 34, 48, 0.30)";
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(8, 12, 18, 0.85)";
      ctx.lineWidth = 5.4;
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#9EE2F8";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = teamHex;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([12, 7]);
      ctx.lineDashOffset = -state.t * 85;
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.78, ry * 0.78, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (u.champ === "garrow") {
      // Garrow (Breach): massive fractured basalt crater + red-lead anchor T-scar
      const rx = 108 * (0.4 + 0.6 * snapOut(hitU));
      const ry = 68 * (0.4 + 0.6 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(10, 12, 16, 0.52)";
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.15;
        ctx.strokeStyle = "rgba(6, 8, 12, 0.9)";
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a + 0.12) * rx * 0.55, py + Math.sin(a + 0.12) * ry * 0.55);
        ctx.lineTo(px + Math.cos(a - 0.06) * rx, py + Math.sin(a - 0.06) * ry);
        ctx.stroke();
        ctx.strokeStyle = i % 2 === 0 ? "#E87A50" : "#9AC4D8";
        ctx.lineWidth = 1.7;
        ctx.stroke();
      }
    } else if (u.champ === "tarq") {
      // Tarq (Free Fall): braided hemp-rope drop-zone ring + madder-red crosshairs
      const rx = 96 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 62 * (0.45 + 0.55 * snapOut(hitU));
      drawThemedAoERing(ctx, px, py, rx, ry, hitU, state.t, u.team, prof, true);
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#E06848";
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(a) * rx * 0.28, py + Math.sin(a) * ry * 0.28);
        ctx.lineTo(px + Math.cos(a) * rx * 0.88, py + Math.sin(a) * ry * 0.88);
        ctx.stroke();
      }
    } else if (u.champ === "corvan") {
      // Corvan (Gallows Chain): iron shackle-ring locking target's feet with forge-orange glow
      const rx = 64 * (0.5 + 0.5 * snapOut(hitU));
      const ry = 40 * (0.5 + 0.5 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "#0B0E14";
      ctx.lineWidth = 6.5;
      ctx.setLineDash([7, 4]);
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#FF7838";
      ctx.lineWidth = 2.8;
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (u.champ === "quill") {
      // Quill (Thousand Folds): crisp monochrome black-ink calligraphy brush circle + geometric origami creases
      const rx = 112 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 72 * (0.45 + 0.55 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(10, 12, 18, 0.34)";
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#080A10";
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Sharp folded paper-white crease lines
      ctx.strokeStyle = "#F4F2EA";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.94, ry * 0.94, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(244, 242, 234, 0.55)";
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + state.t * 0.5;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(a) * rx * 0.25, py + Math.sin(a) * ry * 0.25);
        ctx.lineTo(px + Math.cos(a) * rx * 0.92, py + Math.sin(a) * ry * 0.92);
        ctx.stroke();
      }
    } else if (u.champ === "yarrow") {
      // Yarrow (Harvest Moon): warm amber-gold harvest crescent halo beneath boots
      const rx = 82 * (0.5 + 0.5 * snapOut(hitU));
      const ry = 52 * (0.5 + 0.5 * snapOut(hitU));
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(px, py, 6, px, py, rx);
      g.addColorStop(0, "rgba(255, 236, 165, 0.40)");
      g.addColorStop(0.7, "rgba(200, 218, 120, 0.16)");
      g.addColorStop(1, "rgba(200, 218, 120, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#F4E6A8";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (u.champ === "teodric") {
      // Teodric (Corrode): oxidized rust-orange & olive-kelp corroded fissure cone
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const len = 165 * (0.4 + 0.6 * snapOut(hitU));
      const half = 0.48;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(48, 36, 22, 0.36)";
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, len, ang - half, ang + half);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#D87A3E";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, len, ang - half, ang + half);
      ctx.closePath();
      ctx.stroke();
      for (const delta of [-0.26, 0, 0.26]) {
        const a = ang + delta;
        ctx.strokeStyle = delta === 0 ? "#F2A868" : "#88B890";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a + 0.05) * len * 0.55, py + Math.sin(a + 0.05) * len * 0.55);
        ctx.lineTo(px + Math.cos(a - 0.04) * len * 0.96, py + Math.sin(a - 0.04) * len * 0.96);
        ctx.stroke();
      }
    } else if (u.champ === "tavi") {
      // Tavi (Tide-Circle): unmistakable pure chalk-white mineral salt-circle ring + geometric salt triangles + dusty-rose inner ward
      const rx = 118 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 76 * (0.45 + 0.55 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(18, 20, 26, 0.30)";
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(10, 12, 18, 0.85)";
      ctx.lineWidth = 6.5;
      ctx.stroke();
      // Chalk-white mineral salt ring
      ctx.strokeStyle = "#F0EBE0";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Dusty-rose inner ritual ward
      ctx.strokeStyle = "#E8A0B4";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -state.t * 60;
      ctx.beginPath();
      ctx.ellipse(px, py, rx * 0.78, ry * 0.78, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // Inscribed mineral hexagram
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "rgba(240, 235, 224, 0.55)";
      ctx.lineWidth = 1.3;
      for (const offset of [0, Math.PI / 3]) {
        ctx.beginPath();
        for (let i = 0; i <= 3; i++) {
          const a = (i / 3) * Math.PI * 2 + offset + state.t * 0.35;
          const x = px + Math.cos(a) * rx * 0.76;
          const y = py + Math.sin(a) * ry * 0.76;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (u.champ === "ves") {
      // Ves (Eye of the Gale): calm glowing azure eye center + 3 fast-spinning cyclone rings
      const rx = 130 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 82 * (0.45 + 0.55 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(18, 36, 54, 0.24)";
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      for (let k = 0; k < 3; k++) {
        const spin = state.t * (5.2 - k * 0.9) + (k * Math.PI * 2) / 3;
        const frac = 0.42 + k * 0.28;
        ctx.strokeStyle = k === 2 ? "#E0F4FF" : "#96D4FF";
        ctx.lineWidth = 2.8 - k * 0.4;
        ctx.beginPath();
        ctx.ellipse(px, py, rx * frac, ry * frac, 0, spin, spin + 2.5);
        ctx.stroke();
      }
      ctx.strokeStyle = teamHex;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (u.champ === "fenwick") {
      // Fenwick (Reed Curtain): dark marsh water glow bed + sage rune perimeter
      const rx = 104 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 66 * (0.45 + 0.55 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(16, 30, 22, 0.36)";
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#8ED09A";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([9, 5]);
      ctx.lineDashOffset = -state.t * 50;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // Fallback universal signature themed ult floor ring (Rhedan, Kerrig, Isra)
      const rx = 96 * (0.45 + 0.55 * snapOut(hitU));
      const ry = 62 * (0.45 + 0.55 * snapOut(hitU));
      drawThemedAoERing(ctx, px, py, rx, ry, hitU, state.t, u.team, prof, true);
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(px, py, 4, px, py, rx * 0.85);
      g.addColorStop(0, `rgba(${teamRgb}, 0.25)`);
      g.addColorStop(1, `rgba(${teamRgb}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Organic Dissolve / Erosion breakup particles during final 45% of Ultimate life
    if (p > 0.55) {
      const erode = clamp01((p - 0.55) / 0.45);
      drawDissolveFragments(
        ctx,
        px,
        py,
        104,
        66,
        erode,
        u.startedAt,
        prof.primary,
        14,
        prof.theme !== "stone",
      );
    }
    ctx.restore();
  }
}

export function renderHdVfxGround(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  assets?: WatchAssets,
): void {
  const active = activeEffectsAt(state.effects, state.t);
  // Authored Wave-1/2 strips replace the procedural dashed telegraph.
  const telegraphs = assets
    ? active.telegraphs.filter(
        (t) => !(t.groundFx && assets.wave1Strips[t.champ]?.[t.groundFx]),
      )
    : active.telegraphs;
  drawHdAftermathGround(ctx, state);
  drawHdTelegraphsGround(ctx, state, telegraphs);
  drawHdWalls(ctx, state, active.skillStrips);
  drawHdUltsGround(ctx, state, active.ults);
  drawHdDashAfterimages(ctx, state, assets);
}

// ---------------------------------------------------------------------------
// 3. Air Pass (OVER champions): Projectiles, Ult Centerpieces, Impacts, Kill Bursts, Status Rings

/**
 * Stage 2 — Muzzle Flash / Release Burst:
 * Snappy directional starburst + recoil ring anchored at the caster's weapon/hand
 * on the exact frame a skillshot launches or a spell releases (Inverse Timing).
 */
function drawHdMuzzleFlashes(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  // 1. Directional muzzle release flash on newly launched projectiles
  for (const p of state.effects.projectiles) {
    const dur = p.isAuto ? 0.11 : 0.18;
    const age = state.t - p.spawnT;
    if (age < 0 || age > dur) continue;
    const u = age / dur;
    const snap = snapOut(u);
    const fade = 1 - easeOutCubic(u);
    const prof = vfxProfile(p.champ);
    const ramp = BLACKBODY[prof.theme];
    const from = world(p.fromX, p.fromY);
    const liveTgt = p.targetId ? state.units[p.targetId] : null;
    const to = world(
      liveTgt && liveTgt.alive ? liveTgt.x : p.toX,
      liveTgt && liveTgt.alive ? liveTgt.y : p.toY,
    );
    const ang = Math.atan2(to.py - from.py, to.px - from.px);
    const { mx, my } = weaponMuzzlePx(p.champ, from.px, from.py, ang);
    const baseR = p.isAuto ? 10 : 18;

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    ctx.globalAlpha = fade * (p.isAuto ? 0.72 : 0.96);

    // Recoil ring perpendicular to firing vector
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = ramp.mid;
    ctx.lineWidth = (p.isAuto ? 1.4 : 2.4) * (1 - u * 0.5);
    ctx.beginPath();
    ctx.ellipse(-2, 0, 3.5 + snap * 3, (p.isAuto ? 7 : 13) * (0.45 + 0.55 * snap), 0, 0, Math.PI * 2);
    ctx.stroke();

    // Forward directional blackbody flash flare
    const flareLen = baseR * (0.6 + 0.85 * snap);
    const fg = ctx.createRadialGradient(2, 0, 1, 2, 0, flareLen);
    fg.addColorStop(0, ramp.core);
    fg.addColorStop(0.4, ramp.mid);
    fg.addColorStop(0.75, ramp.outer);
    fg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(flareLen * 1.15, 0);
    ctx.lineTo(0, -baseR * 0.48 * fade);
    ctx.lineTo(-4, 0);
    ctx.lineTo(0, baseR * 0.48 * fade);
    ctx.closePath();
    ctx.fill();

    // Crisp cross-star rays on non-auto skill launches
    if (!p.isAuto) {
      ctx.strokeStyle = ramp.core;
      ctx.lineWidth = 1.6 * fade;
      for (const a of [-0.55, 0, 0.55, Math.PI / 2, -Math.PI / 2]) {
        const l = a === 0 ? flareLen * 1.2 : flareLen * 0.65;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * l, Math.sin(a) * l);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 2. Crisp caster release pulse on instant spell casts (casterFlashes)
  for (const cf of active.casterFlashes) {
    const unit = state.units[cf.unitId];
    if (!unit || !unit.alive) continue;
    const dur = Math.max(0.08, cf.endsAt - cf.startedAt);
    const u = clamp01((state.t - cf.startedAt) / dur);
    const snap = snapOut(u);
    const fade = 1 - u;
    const { px, py } = world(unit.x, unit.y);
    const prof = vfxProfile(unit.champ);
    const ramp = BLACKBODY[prof.theme];
    const r = (cf.isUlt ? 24 : 14) + snap * (cf.isUlt ? 28 : 16);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = fade * (cf.isUlt ? 0.85 : 0.62);
    ctx.strokeStyle = cf.isUlt ? "#FFE38A" : ramp.mid;
    ctx.lineWidth = (cf.isUlt ? 2.6 : 1.7) * (1 - u * 0.4);
    ctx.beginPath();
    ctx.ellipse(px, py - 2, r, r * 0.46, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawHdProjectiles(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  projectiles: ProjectileFx[],
): void {
  for (const p of projectiles) {
    if (p.champ === "helvar") continue; // atlas stoneverse / chip sprites render the whole kit
    const dur = Math.max(1e-6, p.endedAt - p.spawnT);
    const u = clamp01((state.t - p.spawnT) / dur);
    const prof = vfxProfile(p.champ);
    const ramp = BLACKBODY[prof.theme];
    const lobbed = (!p.isAuto && p.landT - p.spawnT >= 0.4) || prof.attack === "shell";
    const lift = (t: number) => (lobbed ? Math.sin(t * Math.PI) * 36 : 0);

    // Live homing target resolution + exact weapon-muzzle launch origin!
    const liveTgt = p.targetId ? state.units[p.targetId] : null;
    const destTileX = liveTgt && liveTgt.alive ? liveTgt.x : p.toX;
    const destTileY = liveTgt && liveTgt.alive ? liveTgt.y : p.toY;
    const fromTile = world(p.fromX, p.fromY);
    const destTile = world(destTileX, destTileY);
    const launchAng = Math.atan2(destTile.py - fromTile.py, destTile.px - fromTile.px);
    const startPt = weaponMuzzlePx(p.champ, fromTile.px, fromTile.py, launchAng);
    const endPx = destTile.px;
    const endPy = destTile.py - 22;

    const head = { px: lerp(startPt.mx, endPx, u), py: lerp(startPt.my, endPy, u) };
    const hy = head.py - lift(u);

    const trailSpan = prof.attack === "musket" ? 0.5 : p.isAuto ? 0.24 : 0.38;
    const uTail = clamp01(u - trailSpan);
    const tail = { px: lerp(startPt.mx, endPx, uTail), py: lerp(startPt.my, endPy, uTail) };
    const ty = tail.py - lift(uTail);

    const dx = head.px - tail.px;
    const dy = hy - ty;
    const segLen = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const perp = ang + Math.PI / 2;
    const teamHex = TEAM_HEX[p.team];
    const teamRgb = TEAM_RGB[p.team];

    // Delayed AoE mortar/artillery landing rune reticle
    if (!p.isAuto && p.landT - p.spawnT >= 0.4 && Math.hypot(p.toX - p.fromX, p.toY - p.fromY) > 0.05) {
      const dest = world(p.toX, p.toY);
      drawThemedAoERing(ctx, dest.px, dest.py, 1.35 * TILE_W, 1.35 * TILE_H, u, state.t, p.team, prof, false);
    }

    // Metallic chain / bronze leash tether
    if (p.trail === "bronze-leash" || p.trail === "iron-chain" || prof.attack === "chain") {
      const caster = state.units[p.unitId];
      if (caster && (!p.isAuto || prof.attack === "chain")) {
        const c = world(caster.x, caster.y);
        ctx.save();
        ctx.strokeStyle = "#0B0E14";
        ctx.lineWidth = 4.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(c.px, c.py - 18);
        ctx.lineTo(head.px, hy);
        ctx.stroke();
        ctx.strokeStyle = p.trail === "bronze-leash" ? "#E8C070" : "#CBD5E1";
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // Strict visual hierarchy: quiet slim autos vs bold distinct Q/W/R skillshots
    ctx.save();
    ctx.globalAlpha = p.isAuto ? 0.66 : 0.98;
    ctx.lineCap = "round";

    const halfW =
      prof.attack === "arrow" || prof.attack === "musket"
        ? (p.isAuto ? 1.4 : 3.8)
        : prof.attack === "shell"
          ? (p.isAuto ? 3.8 : 7.0)
          : p.isAuto
            ? 2.2
            : 5.5;

    // 1. Tapered Wedge Ribbon Trail (Alpha dark smoke silhouette -> Blackbody outer -> mid -> hot core)
    if (segLen > 2) {
      const drawTaperedWedge = (hw: number) => {
        ctx.beginPath();
        ctx.moveTo(head.px + Math.cos(perp) * hw, hy + Math.sin(perp) * hw);
        ctx.lineTo(tail.px, ty);
        ctx.lineTo(head.px - Math.cos(perp) * hw, hy - Math.sin(perp) * hw);
        ctx.closePath();
      };

      if (!p.isAuto) {
        // Dark Alpha outer smoke/contrast sheath (makes Blackbody gradient pop on any tile)
        ctx.globalCompositeOperation = "source-over";
        const sGrad = ctx.createLinearGradient(tail.px, ty, head.px, hy);
        sGrad.addColorStop(0, "rgba(8, 10, 16, 0)");
        sGrad.addColorStop(0.4, ramp.smoke);
        sGrad.addColorStop(1, `rgba(${ramp.outerRgb}, 0.72)`);
        ctx.fillStyle = sGrad;
        drawTaperedWedge(halfW * 1.65);
        ctx.fill();
      }

      // Blackbody saturated midtone tapered ribbon
      ctx.globalCompositeOperation = "lighter";
      const rGrad = ctx.createLinearGradient(tail.px, ty, head.px, hy);
      rGrad.addColorStop(0, `rgba(${ramp.outerRgb}, 0)`);
      rGrad.addColorStop(0.42, `rgba(${ramp.outerRgb}, ${p.isAuto ? 0.35 : 0.68})`);
      rGrad.addColorStop(0.78, ramp.mid);
      rGrad.addColorStop(1, ramp.core);
      ctx.fillStyle = rGrad;
      drawTaperedWedge(halfW * 1.1);
      ctx.fill();

      // White-hot narrow inner streak
      const cGrad = ctx.createLinearGradient(tail.px, ty, head.px, hy);
      cGrad.addColorStop(0, "rgba(255,255,255,0)");
      cGrad.addColorStop(0.65, `rgba(255,255,255,${p.isAuto ? 0.45 : 0.78})`);
      cGrad.addColorStop(1, "#FFFFFF");
      ctx.strokeStyle = cGrad;
      ctx.lineWidth = p.isAuto ? 1.2 : 2.6;
      ctx.beginPath();
      ctx.moveTo(lerp(tail.px, head.px, 0.25), lerp(ty, hy, 0.25));
      ctx.lineTo(head.px, hy);
      ctx.stroke();

      // 2. Sub-Emitter Secondary Sparks (embers, droplets, stone chips, prism flecks)
      const nSparks = p.isAuto ? 2 : 7;
      for (let i = 0; i < nSparks; i++) {
        const phase = ((i / nSparks) + u * 2.2) % 1;
        const px = lerp(head.px, tail.px, phase);
        const py = lerp(hy, ty, phase);
        const spread = Math.sin(i * 4.7 + p.spawnT * 11) * (p.isAuto ? 3.5 : 8.5) * phase;
        const sx = px + Math.cos(perp) * spread;
        const sy = py + Math.sin(perp) * spread - (prof.theme === "kiln" ? phase * 6 : 0);
        const sz = Math.max(0.7, (p.isAuto ? 1.4 : 2.5) * (1 - phase));
        ctx.globalAlpha = (1 - phase) * (p.isAuto ? 0.55 : 0.88);
        ctx.fillStyle = i % 2 === 0 ? ramp.core : ramp.mid;
        if (prof.theme === "prism" || prof.theme === "stone") {
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(ang + i);
          ctx.fillRect(-sz, -sz * 0.6, sz * 2, sz * 1.2);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(sx, sy, sz, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = p.isAuto ? 0.66 : 0.98;
    }

    // 3. Velocity-Stretched Teardrop & Prop-Specific Leading Head (clear front hitbox silhouette!)
    ctx.save();
    ctx.translate(head.px, hy);
    ctx.rotate(ang);
    if (p.champ === "quill") {
      // Quill: crisp folded off-white geometric origami paper-knife dart
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#F4F2EA";
      ctx.strokeStyle = "#090B12";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-5, -4.5);
      ctx.lineTo(-1.5, 0);
      ctx.lineTo(-5, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (p.champ === "hobb" && !p.isAuto) {
      // Hobb (Pitchfork Toss): 3-tined dark iron + harvest-gold pitchfork head
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "#0B0E14";
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(10, 0);
      ctx.moveTo(2, -5.5);
      ctx.lineTo(10, -5.5);
      ctx.moveTo(2, 5.5);
      ctx.lineTo(10, 5.5);
      ctx.moveTo(2, -5.5);
      ctx.lineTo(2, 5.5);
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#F0C870";
      ctx.lineWidth = 2.0;
      ctx.stroke();
    } else if (p.champ === "pell") {
      // Pell (Skip Shot / Musket): razor-bright golden-white brass slug + shock crescent
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.ellipse(3, 0, p.isAuto ? 5.5 : 9.5, p.isAuto ? 2.0 : 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#F0C878";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(4, 0, p.isAuto ? 4.5 : 7.5, -0.85, 0.85);
      ctx.stroke();
    } else if (p.champ === "tarq" && !p.isAuto) {
      // Tarq (Hook Bolt): barbed iron grappling hook-bolt
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "#0B0E14";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.lineTo(11, 0);
      ctx.moveTo(4, -5.5);
      ctx.lineTo(11, 0);
      ctx.lineTo(4, 5.5);
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#F2C88A";
      ctx.lineWidth = 1.9;
      ctx.stroke();
    } else if (p.champ === "wenna" && !p.isAuto) {
      // Wenna (Thornlash): barbed briar-thorn dart with pale pink blossom highlight
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#1E3A24";
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-5, -4);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-5, 4);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "#74D484";
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-3, -2.5);
      ctx.lineTo(-3, 2.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#F5A8C8";
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (prof.attack === "arrow") {
      // Razor-sharp spearhead with crisp dark Alpha border
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#0B0E14";
      ctx.beginPath();
      ctx.moveTo(11.5, 0);
      ctx.lineTo(-5, -4.8);
      ctx.lineTo(-1.5, 0);
      ctx.lineTo(-5, 4.8);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = ramp.core;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-4, -3.2);
      ctx.lineTo(-1, 0);
      ctx.lineTo(-4, 3.2);
      ctx.closePath();
      ctx.fill();
    } else if (prof.attack === "shard") {
      // Velocity-stretched diamond crystal prism
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = ramp.outer;
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(0, -5.5);
      ctx.lineTo(-9, 0);
      ctx.lineTo(0, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = ramp.core;
      ctx.strokeStyle = ramp.mid;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(0, -4);
      ctx.lineTo(-7, 0);
      ctx.lineTo(0, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (prof.attack === "shell") {
      // Teardrop velocity-stretched Blackbody fireball (charcoal/crimson rim -> amber -> white-hot nose!)
      const rad = p.isAuto ? 10 : 15;
      ctx.save();
      ctx.scale(1.55, 0.78);
      // Dark Alpha crimson-charcoal sheath so fire stays deep & punchy
      ctx.globalCompositeOperation = "source-over";
      const dg = ctx.createRadialGradient(2, 0, 2, 0, 0, rad * 1.15);
      dg.addColorStop(0, ramp.mid);
      dg.addColorStop(0.55, ramp.outer);
      dg.addColorStop(0.85, ramp.smoke);
      dg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // White-hot leading nose core (offset forward toward hitbox tip!)
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(rad * 0.28, 0, 1, 0, 0, rad * 0.92);
      g.addColorStop(0, ramp.core);
      g.addColorStop(0.42, ramp.mid);
      g.addColorStop(0.78, `rgba(${ramp.outerRgb}, 0.55)`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.92, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // Velocity-stretched teardrop elemental bolt with Blackbody thermal ramp + crisp front crescent
      const rad = p.isAuto ? 8.5 : 13.5;
      ctx.save();
      ctx.scale(1.48, 0.76);
      ctx.globalCompositeOperation = "source-over";
      const dg = ctx.createRadialGradient(1, 0, 1, 0, 0, rad * 1.1);
      dg.addColorStop(0, ramp.mid);
      dg.addColorStop(0.58, ramp.outer);
      dg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 1.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(rad * 0.28, 0, 1, 0, 0, rad * 0.9);
      g.addColorStop(0, ramp.core);
      g.addColorStop(0.4, ramp.mid);
      g.addColorStop(0.76, `rgba(${teamRgb}, 0.36)`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Sharp leading hitbox crescent tip
      if (!p.isAuto) {
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(4, 0, rad * 0.65, -0.75, 0.75);
        ctx.stroke();
      }
      if (prof.theme === "time") {
        ctx.strokeStyle = teamHex;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.restore();
  }
}

export function drawHdUltsAir(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  ults: UltFx[],
  W: number,
  H: number,
): void {
  if (!ults.length) return;

  // Brief subtle outer arena vignette dim while an ult is erupting
  const maxFresh = Math.max(
    ...ults.map((u) => {
      const age = state.t - u.startedAt;
      return age < 0.55 ? 1 - age / 0.55 : 0;
    }),
  );
  if (maxFresh > 0.02) {
    ctx.save();
    const vg = ctx.createRadialGradient(W / 2, H / 2, W * 0.25, W / 2, H / 2, W * 0.62);
    vg.addColorStop(0, "rgba(6, 8, 16, 0)");
    vg.addColorStop(1, `rgba(6, 8, 16, ${0.32 * maxFresh})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  for (const u of ults) {
    if (u.champ === "helvar" || u.champ === "teodric" || u.champ === "ysol" || u.champ === "vashti" || u.champ === "pell") continue; // authored strips replace procedural ult cone/ridge
    const dur = Math.max(0.4, u.endsAt - u.startedAt);
    const p = clamp01((state.t - u.startedAt) / dur);
    const fade = p < 0.78 ? 1 : 1 - (p - 0.78) / 0.22;
    const hitU = u.hitT != null ? clamp01((state.t - u.hitT) / 0.65) : clamp01(p * 1.4);
    const { px, py } = world(u.anchorX, u.anchorY);
    const prof = vfxProfile(u.champ);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = fade;

    if (u.champ === "huntress") {
      // Horizon Volley: 11 luminous golden-teal arrows fanning across her 56° cone from caster!
      const caster = state.units[u.unitId];
      const ox = caster ? world(caster.x, caster.y).px : px;
      const oy = caster ? world(caster.x, caster.y).py - 20 : py - 20;
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const maxTravel = 8.5 * ((TILE_W + TILE_H) * 0.5);
      const travel = 42 + snapOut(hitU) * (maxTravel - 42);
      for (let i = -5; i <= 5; i++) {
        const a = ang + (i / 5) * ((28 * Math.PI) / 180);
        const x1 = ox + Math.cos(a) * travel;
        const y1 = oy + Math.sin(a) * travel;
        const x0 = ox + Math.cos(a) * Math.max(0, travel - 72);
        const y0 = oy + Math.sin(a) * Math.max(0, travel - 72);
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, "rgba(92,224,192,0)");
        g.addColorStop(0.55, i % 2 === 0 ? "#5CE0C0" : "#FFE28A");
        g.addColorStop(1, "#FFFFFF");
        ctx.strokeStyle = g;
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    } else if (u.champ === "kerrig") {
      // Reeling Cut: rapid violet-magenta X-slashes snapping across target
      const cy = py - 24;
      for (let k = 0; k < 3; k++) {
        const su = clamp01(hitU * 2.2 - k * 0.3);
        if (su <= 0 || su >= 1) continue;
        const a = (k === 0 ? 0.65 : k === 1 ? -0.65 : 0.05) + 0.1 * k;
        const len = 46 * Math.sin(su * Math.PI);
        ctx.strokeStyle = "#C878FF";
        ctx.lineWidth = 6 * (1 - su * 0.4);
        ctx.beginPath();
        ctx.moveTo(px - Math.cos(a) * len, cy - Math.sin(a) * len);
        ctx.lineTo(px + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.stroke();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else if (u.champ === "brannoch") {
      // Stonefast: 6 erupting 3D jagged basalt monolith pillars + faceted stone bastion dome
      const rise = snapOut(hitU);
      ctx.globalCompositeOperation = "source-over";
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.35;
        const bx = px + Math.cos(a) * 68;
        const by = py + Math.sin(a) * 40;
        const ph = (44 + (i % 2) * 16) * rise;
        const pw = 11;
        // Basalt monolith body
        ctx.fillStyle = "#2E3440";
        ctx.strokeStyle = "#0B0E14";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(bx - pw, by);
        ctx.lineTo(bx - pw * 0.7, by - ph * 0.82);
        ctx.lineTo(bx, by - ph);
        ctx.lineTo(bx + pw * 0.75, by - ph * 0.78);
        ctx.lineTo(bx + pw, by);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Glowing golden rune crack down pillar face
        ctx.strokeStyle = "#FFE38A";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bx, by - ph * 0.85);
        ctx.lineTo(bx - 2, by - ph * 0.45);
        ctx.lineTo(bx + 2, by - ph * 0.15);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = "lighter";
      const r = 56 + Math.sin(state.t * 6) * 2;
      const g = ctx.createRadialGradient(px, py - 24, 6, px, py - 24, r);
      g.addColorStop(0, "rgba(232,184,106,0.06)");
      g.addColorStop(0.78, "rgba(232,184,106,0.28)");
      g.addColorStop(1, "rgba(255,240,190,0.68)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py - 24, r, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#FFE38A";
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else if (u.champ === "saelo") {
      // Still Hour: giant frosted crystalline time-dome + swinging overhead pewter/lime pendulum!
      const r = 112 * (0.6 + 0.4 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      const dg = ctx.createRadialGradient(px, py - 22, r * 0.25, px, py - 22, r);
      dg.addColorStop(0, "rgba(180, 170, 235, 0.04)");
      dg.addColorStop(0.78, "rgba(180, 170, 235, 0.16)");
      dg.addColorStop(1, "rgba(166, 242, 176, 0.36)");
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(px, py - 14, r, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#E4DCFF";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(px, py - 14, r, Math.PI, Math.PI * 2);
      ctx.stroke();
      // Overhead swinging luminous pendulum
      const swing = Math.sin(state.t * 5.5) * 0.45;
      const topY = py - 122;
      const len = 72;
      const bobX = px + Math.sin(swing) * len;
      const bobY = topY + Math.cos(swing) * len;
      ctx.strokeStyle = "#D8D0F0";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(px, topY);
      ctx.lineTo(bobX, bobY);
      ctx.stroke();
      ctx.fillStyle = "#A6F2B0";
      ctx.beginPath();
      ctx.arc(bobX, bobY, 8.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (u.champ === "isra") {
      // Isra (Starfall Mortar): 3 Blackbody teardrop plunging meteors + trailing smoke & ember sparks
      const ramp = BLACKBODY.kiln;
      for (let k = 0; k < 3; k++) {
        const drop = clamp01(p * 2.1 - k * 0.25);
        if (drop <= 0 || drop >= 1) continue;
        const ox = (k - 1) * 32;
        const oy = (k % 2 === 0 ? -12 : 14);
        const bx = px + ox;
        const by = py + oy - (1 - drop) * 140;
        const tx = bx - 22;
        const ty = by - 58;
        const ang = Math.atan2(by - ty, bx - tx);

        // Dark charcoal smoke wake (Alpha)
        ctx.globalCompositeOperation = "source-over";
        const sg = ctx.createLinearGradient(tx, ty, bx, by);
        sg.addColorStop(0, "rgba(18, 10, 10, 0)");
        sg.addColorStop(0.55, "rgba(22, 12, 12, 0.58)");
        sg.addColorStop(1, "rgba(158, 31, 20, 0.80)");
        ctx.strokeStyle = sg;
        ctx.lineWidth = 13;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(bx, by);
        ctx.stroke();

        // Blackbody fire core trail (Additive)
        ctx.globalCompositeOperation = "lighter";
        const g = ctx.createLinearGradient(tx, ty, bx, by);
        g.addColorStop(0, "rgba(158,31,20,0)");
        g.addColorStop(0.45, ramp.outer);
        g.addColorStop(0.78, ramp.mid);
        g.addColorStop(1, ramp.core);
        ctx.strokeStyle = g;
        ctx.lineWidth = 7.5;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(bx, by);
        ctx.stroke();

        // Velocity-stretched teardrop meteor nose
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(ang);
        ctx.scale(1.6, 0.8);
        const mg = ctx.createRadialGradient(2, 0, 1, 0, 0, 12);
        mg.addColorStop(0, ramp.core);
        mg.addColorStop(0.45, ramp.mid);
        mg.addColorStop(0.8, ramp.outer);
        mg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Trailing ember sub-emitters peeling off each meteor
        ctx.fillStyle = ramp.mid;
        for (let s = 0; s < 4; s++) {
          const f = 0.2 + s * 0.22;
          const ex = lerp(bx, tx, f) + Math.sin(s * 3.1 + k * 2 + state.t * 8) * 6;
          const ey = lerp(by, ty, f) + Math.cos(s * 2.4 + k) * 4;
          ctx.beginPath();
          ctx.arc(ex, ey, 2.2 * (1 - f * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (u.champ === "maelis") {
      // Duskburst: blinding 9.5-tile Lux-style piercing prismatic laser beam + refraction rings!
      const caster = state.units[u.unitId];
      const ox = caster ? world(caster.x, caster.y).px : px;
      const oy = caster ? world(caster.x, caster.y).py - 22 : py - 22;
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const lenPx = 9.5 * ((TILE_W + TILE_H) * 0.5);
      const beamW = (u.hitT != null ? 28 * (1 - hitU * 0.55) : 5 + p * 8);
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(ang);
      // Outer violet aura
      ctx.strokeStyle = "rgba(184, 80, 255, 0.52)";
      ctx.lineWidth = beamW * 1.9;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(lenPx, 0);
      ctx.stroke();
      // Mid bright magenta prism beam
      ctx.strokeStyle = "#E480FF";
      ctx.lineWidth = beamW;
      ctx.stroke();
      // Pure white-hot core
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = Math.max(3, beamW * 0.42);
      ctx.stroke();
      // 5 floating crystalline refraction rings pulsing along the beam
      for (let i = 0; i < 5; i++) {
        const bx = 36 + i * (lenPx / 5.5) + ((state.t * 95) % 45);
        const rr = 14 + (i % 2) * 5;
        ctx.strokeStyle = "#F5C6FF";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(bx, 0, rr * 0.32, rr, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    } else if (u.champ === "ysol") {
      // Vowbreak: GIANT descending translucent golden bronze kiln-bell + ringing sound-domes!
      const drop = snapOut(clamp01(p * 1.9));
      const bellY = lerp(py - 165, py - 58, drop);
      const sway = Math.sin(state.t * 14) * (1 - p) * 0.14;
      // Rising golden sanctuary beam
      const bh = 135;
      const g = ctx.createLinearGradient(px, py, px, py - bh);
      g.addColorStop(0, "rgba(255, 196, 88, 0.45)");
      g.addColorStop(0.6, "rgba(255, 154, 74, 0.16)");
      g.addColorStop(1, "rgba(255, 154, 74, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(px - 40, py - bh, 80, bh);
      // Giant sculpted bronze-gold bell silhouette descending from sky
      ctx.save();
      ctx.translate(px, bellY);
      ctx.rotate(sway);
      ctx.globalCompositeOperation = "source-over";
      const bg = ctx.createLinearGradient(-28, -32, 28, 22);
      bg.addColorStop(0, "rgba(255, 228, 148, 0.90)");
      bg.addColorStop(0.55, "rgba(214, 134, 52, 0.85)");
      bg.addColorStop(1, "rgba(110, 52, 18, 0.88)");
      ctx.fillStyle = bg;
      ctx.strokeStyle = "#FFF4D0";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.bezierCurveTo(22, -32, 24, 6, 36, 22);
      ctx.lineTo(-36, 22);
      ctx.bezierCurveTo(-24, 6, -22, -32, 0, -34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Glowing clapper orb at bell mouth
      ctx.fillStyle = "#FFFDF2";
      ctx.beginPath();
      ctx.arc(0, 22, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (u.champ === "sedge") {
      // Mire Drowse: softly rising amber lantern sleep motes
      ctx.fillStyle = "#FFE088";
      for (let i = 0; i < 10; i++) {
        const a = i * 0.63 + state.t * 0.9;
        const rx = 20 + (i % 4) * 26;
        const rise = ((state.t * 28 + i * 17) % 58);
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * rx, py - rise, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (u.champ === "tolle") {
      // Upwelling: surging cyan water plume pillars
      for (let i = 0; i < 5; i++) {
        const ox = (i - 2) * 22;
        const ph = 42 + Math.sin(state.t * 9 + i) * 18;
        const g = ctx.createLinearGradient(px + ox, py, px + ox, py - ph);
        g.addColorStop(0, "rgba(94, 216, 255, 0.55)");
        g.addColorStop(1, "rgba(224, 250, 255, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(px + ox - 5, py - ph, 10, ph);
      }
    } else if (u.champ === "rhedan") {
      // Keelbreak: battering-ram keel charge prow-wake + molten-iron impact shockwave!
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      ctx.save();
      ctx.translate(px, py - 14);
      ctx.rotate(ang);
      // Crashing V-shaped iron-and-foam prow wake behind the ram
      for (let k = 0; k < 3; k++) {
        const off = -14 - k * 24;
        const spread = 24 + k * 14;
        ctx.strokeStyle = k === 0 ? "#FFF4D6" : k === 1 ? "#F08C4A" : "#68B8E0";
        ctx.lineWidth = 5 - k;
        ctx.beginPath();
        ctx.moveTo(off - 28, -spread);
        ctx.lineTo(off + 18, 0);
        ctx.lineTo(off - 28, spread);
        ctx.stroke();
      }
      ctx.restore();
      const g = ctx.createRadialGradient(px, py - 12, 4, px, py - 12, 58 * (0.4 + 0.6 * snapOut(hitU)));
      g.addColorStop(0, "#FFFFFF");
      g.addColorStop(0.35, prof.primary);
      g.addColorStop(0.7, "rgba(104,184,224,0.35)");
      g.addColorStop(1, "rgba(104,184,224,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py - 12, 58, 0, Math.PI * 2);
      ctx.fill();
    } else if (u.champ === "calder") {
      // Calder (Ash Panic): roaring 72° billowing volcanic cinder & fire-breath cone surging forward!
      const caster = state.units[u.unitId];
      const ox = caster ? world(caster.x, caster.y).px : px;
      const oy = caster ? world(caster.x, caster.y).py - 18 : py - 18;
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const coneLen = 7.2 * ((TILE_W + TILE_H) * 0.5) * (0.3 + 0.7 * snapOut(hitU));
      const ramp = BLACKBODY.kiln;
      ctx.globalCompositeOperation = "source-over";
      for (let i = 0; i < 10; i++) {
        const frac = (i + 0.5) / 10;
        const a = ang + ((i % 5) - 2) * 0.22 + Math.sin(state.t * 4 + i) * 0.06;
        const d = coneLen * (0.28 + frac * 0.72);
        ctx.fillStyle = "rgba(26, 14, 16, 0.52)";
        ctx.beginPath();
        ctx.arc(ox + Math.cos(a) * d, oy + Math.sin(a) * d - 8, 12 + frac * 14, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 16; i++) {
        const frac = ((state.t * 1.9 + i * 0.13) % 1);
        const a = ang + (((i * 7) % 9) - 4) * 0.14;
        const d = coneLen * (0.15 + frac * 0.85);
        ctx.fillStyle = frac < 0.35 ? ramp.core : frac < 0.7 ? ramp.mid : "#FF4518";
        ctx.beginPath();
        ctx.arc(ox + Math.cos(a) * d, oy + Math.sin(a) * d - frac * 18, 4.5 - frac * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (u.champ === "mirren") {
      // Mirren (Kiln Chorus): bouncing crimson-jade chain-hex arcs hopping across nearby enemies!
      const enemies = Object.values(state.units)
        .filter((e) => e.alive && e.team !== u.team)
        .map((e) => ({ e, d: Math.hypot(e.x - u.anchorX, e.y - u.anchorY) }))
        .filter((x) => x.d <= 6.2)
        .sort((a, b) => a.d - b.d)
        .slice(0, 4);
      let prevX = px;
      let prevY = py - 20;
      for (let idx = 0; idx < enemies.length; idx++) {
        const pt = world(enemies[idx]!.e.x, enemies[idx]!.e.y);
        const ex = pt.px;
        const ey = pt.py - 20;
        if (idx > 0) {
          const mx = (prevX + ex) * 0.5 + Math.sin(state.t * 22 + idx) * 10;
          const my = (prevY + ey) * 0.5 - 16;
          ctx.strokeStyle = "#FF9A4A";
          ctx.lineWidth = 4.6;
          ctx.beginPath();
          ctx.moveTo(prevX, prevY);
          ctx.quadraticCurveTo(mx, my, ex, ey);
          ctx.stroke();
          ctx.strokeStyle = "#FFF0C2";
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
        // Ceramic hex orb burst on each chained victim
        ctx.strokeStyle = "#68D8A8";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(ex, ey, 14 + snapOut(hitU) * 10, 0, Math.PI * 2);
        ctx.stroke();
        prevX = ex;
        prevY = ey;
      }
    } else if (u.champ === "torun") {
      // Torun (Lock-Tide): towering 3D foaming tidal-wave wall rolling forward down the 8.2-tile lane!
      const caster = state.units[u.unitId];
      const ox = caster ? world(caster.x, caster.y).px : px;
      const oy = caster ? world(caster.x, caster.y).py : py;
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const fullLen = 8.2 * ((TILE_W + TILE_H) * 0.5);
      const frontDist = fullLen * (0.28 + 0.72 * snapOut(hitU));
      const fx = ox + Math.cos(ang) * frontDist;
      const fy = oy + Math.sin(ang) * frontDist;
      const perpX = -Math.sin(ang);
      const perpY = Math.cos(ang);
      const halfW = 48;
      // Tall 3D curling crest wall at the wave front
      ctx.globalCompositeOperation = "source-over";
      const wg = ctx.createLinearGradient(fx, fy - 46, fx, fy + 8);
      wg.addColorStop(0, "rgba(220, 255, 252, 0.92)");
      wg.addColorStop(0.45, "rgba(76, 212, 200, 0.78)");
      wg.addColorStop(1, "rgba(18, 84, 94, 0.42)");
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(fx - perpX * halfW, fy - perpY * halfW);
      ctx.quadraticCurveTo(fx, fy - 52, fx + perpX * halfW, fy + perpY * halfW);
      ctx.lineTo(fx + perpX * halfW - Math.cos(ang) * 26, fy + perpY * halfW - Math.sin(ang) * 26);
      ctx.quadraticCurveTo(fx - Math.cos(ang) * 26, fy - 18 - Math.sin(ang) * 26, fx - perpX * halfW - Math.cos(ang) * 26, fy - perpY * halfW - Math.sin(ang) * 26);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#E8FFFF";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(fx - perpX * halfW, fy - perpY * halfW);
      ctx.quadraticCurveTo(fx, fy - 52, fx + perpX * halfW, fy + perpY * halfW);
      ctx.stroke();
    } else if (u.champ === "vashti") {
      // Vashti (Floodgate): radial brass-and-foam floodwave burst + spinning boathook arc
      const r = 28 + snapOut(hitU) * 76;
      ctx.strokeStyle = "#E0B460";
      ctx.lineWidth = 4.4 * (1 - hitU * 0.45);
      ctx.beginPath();
      ctx.ellipse(px, py - 14, r, r * 0.55, 0, state.t * 6, state.t * 6 + 3.8);
      ctx.stroke();
      ctx.strokeStyle = "#A8E0F0";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(px, py - 14, r * 0.82, r * 0.45, 0, -state.t * 5, -state.t * 5 + 3.2);
      ctx.stroke();
    } else if (u.champ === "ivo") {
      // Ivo (Turncoat): dramatic crossed plum + bone-ivory twin-blade X-slashes across target
      const cy = py - 24;
      for (const [sign, col] of [[1, "#D478B8"], [-1, "#F2EAD8"]] as const) {
        const len = 52 * Math.sin(clamp01(hitU * 1.6) * Math.PI);
        if (len < 2) continue;
        ctx.strokeStyle = col;
        ctx.lineWidth = 6.2;
        ctx.beginPath();
        ctx.moveTo(px - len * 0.85, cy - len * 0.55 * sign);
        ctx.lineTo(px + len * 0.85, cy + len * 0.55 * sign);
        ctx.stroke();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else if (u.champ === "mott") {
      // Mott (Lights Out): ARENA-WIDE DARKNESS BLACKOUT VEIL + glowing crimson predator eyes + giant X-claw tears!
      const darkAlpha = (1 - p * 0.7) * 0.46;
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      const vg = ctx.createRadialGradient(px, py - 18, 55, px, py - 18, W * 0.65);
      vg.addColorStop(0, `rgba(4, 3, 8, ${darkAlpha * 0.25})`);
      vg.addColorStop(0.4, `rgba(4, 3, 8, ${darkAlpha * 0.85})`);
      vg.addColorStop(1, `rgba(2, 2, 6, ${darkAlpha})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();

      // Looming glowing red predator eyes above the shadow strike
      const eyeY = py - 76 - snapOut(hitU) * 10;
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "#FF3838";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(px + side * 6, eyeY + 2);
        ctx.lineTo(px + side * 22, eyeY - 6);
        ctx.lineTo(px + side * 14, eyeY + 4);
        ctx.closePath();
        ctx.fill();
      }
      // 4 ferocious crimson-and-bone claw rakes
      const cy = py - 22;
      for (let i = -1.5; i <= 1.5; i += 1) {
        const su = clamp01(hitU * 1.9 - Math.abs(i) * 0.12);
        if (su <= 0 || su >= 1) continue;
        const len = 56 * Math.sin(su * Math.PI);
        const off = i * 10;
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = "rgba(8, 6, 12, 0.88)";
        ctx.lineWidth = 7.5;
        ctx.beginPath();
        ctx.moveTo(px - len * 0.8 + off, cy - len * 0.55 + off * 0.4);
        ctx.lineTo(px + len * 0.8 + off, cy + len * 0.55 + off * 0.4);
        ctx.stroke();
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = i === -0.5 || i === 0.5 ? "#FF5040" : "#F2D8A8";
        ctx.lineWidth = 3.0;
        ctx.stroke();
      }
    } else if (u.champ === "pell") {
      // Pell (Lockstep Barrage): 6 staggered high-velocity golden-white flintlock volley tracers
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      for (let k = 0; k < 6; k++) {
        const tu = clamp01(p * 2.4 - k * 0.18);
        if (tu <= 0 || tu >= 1) continue;
        const spread = ((k % 3) - 1) * 0.16 + (k >= 3 ? 0.06 : -0.06);
        const a = ang + spread;
        const travel = 24 + tu * 195;
        const x1 = px + Math.cos(a) * travel;
        const y1 = py - 22 + Math.sin(a) * travel;
        const x0 = px + Math.cos(a) * Math.max(0, travel - 72);
        const y0 = py - 22 + Math.sin(a) * Math.max(0, travel - 72);
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, "rgba(240,200,120,0)");
        g.addColorStop(0.65, "#F0C878");
        g.addColorStop(1, "#FFFFFF");
        ctx.strokeStyle = g;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    } else if (u.champ === "hobb") {
      // Hobb (Reaping Ring): GIANT sweeping spectral harvest scythe + swirling flock of 9 dark crows!
      const sweep = state.t * 7.8;
      const r = 98 * (0.55 + 0.45 * snapOut(hitU));
      // Glowing curved scythe arc + metallic blade tip
      ctx.strokeStyle = "#FFE088";
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.ellipse(px, py - 20, r, r * 0.56, 0, sweep, sweep + 2.1);
      ctx.stroke();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(px, py - 20, r, r * 0.56, 0, sweep + 0.9, sweep + 2.1);
      ctx.stroke();
      // 9 dark flapping crow silhouettes spiraling high into the air
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "#090B12";
      ctx.lineWidth = 3.0;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + state.t * 3.6;
        const d = 24 + snapOut(hitU) * (58 + (i % 3) * 20);
        const lift = 22 + ((state.t * 42 + i * 15) % 68);
        const cx = px + Math.cos(a) * d;
        const cy = py - lift + Math.sin(a) * d * 0.42;
        const flap = Math.sin(state.t * 20 + i * 2) * 5;
        ctx.beginPath();
        ctx.moveTo(cx - 9, cy - flap);
        ctx.quadraticCurveTo(cx - 3.5, cy - 5, cx, cy);
        ctx.quadraticCurveTo(cx + 3.5, cy - 5, cx + 9, cy - flap);
        ctx.stroke();
      }
    } else if (u.champ === "wenna") {
      // Wenna (Bramble Sanctuary): soft upward-drifting emerald heal motes + pale pink dog-rose petals
      for (let i = 0; i < 10; i++) {
        const a = i * 0.63 + state.t * 1.1;
        const d = 18 + (i % 4) * 24;
        const rise = (state.t * 34 + i * 11) % 62;
        ctx.fillStyle = i % 2 === 0 ? "#74D484" : "#F5A8C8";
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * d, py - rise, i % 2 === 0 ? 2.4 : 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (u.champ === "ostra") {
      // Ostra (Seawall): TALL 3D foaming ocean tidal wave wall cresting upward + surging surf!
      const r = 92 * (0.55 + 0.45 * snapOut(hitU));
      ctx.globalCompositeOperation = "source-over";
      const wg = ctx.createLinearGradient(px, py + 6, px, py - r * 0.95);
      wg.addColorStop(0, "rgba(18, 72, 108, 0.72)");
      wg.addColorStop(0.65, "rgba(72, 178, 218, 0.52)");
      wg.addColorStop(1, "rgba(235, 252, 255, 0.85)");
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.arc(px, py - 10, r, Math.PI * 1.06, Math.PI * 1.94);
      ctx.quadraticCurveTo(px, py - 18, px - r * 0.98, py - 10);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#F0FDFF";
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(px, py - 10, r, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
      // Bursting white sea-foam curls & spray droplets
      ctx.fillStyle = "#E8FAFF";
      for (let i = 0; i < 12; i++) {
        const a = Math.PI * 1.08 + (i / 11) * (Math.PI * 0.84);
        const sp = 6 + ((state.t * 44 + i * 9) % 26);
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * (r + sp * 0.25), py - 10 + Math.sin(a) * r - sp * 0.35, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (u.champ === "garrow") {
      // Garrow (Breach): COLOSSAL iron & red-lead ship anchor plunging vertically from the sky!
      const drop = snapOut(clamp01(p * 2.2));
      const ay = lerp(py - 210, py - 8, drop);
      // Impact shock plume
      const h = 110 * Math.sin(clamp01(hitU * 1.4) * Math.PI);
      if (h > 4) {
        const g = ctx.createLinearGradient(px, py, px, py - h);
        g.addColorStop(0, "rgba(232, 122, 80, 0.68)");
        g.addColorStop(0.6, "rgba(154, 196, 216, 0.35)");
        g.addColorStop(1, "rgba(154, 196, 216, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(px - 32, py - h, 64, h);
      }
      // Colossal forged ship anchor plunging straight down
      ctx.save();
      ctx.translate(px, ay);
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "#0B0E14";
      ctx.lineWidth = 10;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, -68); ctx.lineTo(0, 0);
      ctx.moveTo(-24, -46); ctx.lineTo(24, -46);
      ctx.moveTo(-36, -18); ctx.quadraticCurveTo(0, 14, 36, -18);
      ctx.stroke();
      ctx.strokeStyle = "#9AC4D8";
      ctx.lineWidth = 5.5;
      ctx.stroke();
      // Signature red-lead stripe on mid-shank
      ctx.strokeStyle = "#E86040";
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(0, -34); ctx.lineTo(0, -18);
      ctx.stroke();
      // Top anchor ring
      ctx.strokeStyle = "#D4E4EE";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, -76, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      // Flying basalt chunks
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#3A4250";
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + u.startedAt;
        const d = 14 + snapOut(hitU) * 76;
        const lift = Math.sin(hitU * Math.PI) * (38 + (i % 3) * 16);
        ctx.fillRect(px + Math.cos(a) * d - 3.5, py - 10 - lift + Math.sin(a) * d * 0.45 - 3, 7, 5.5);
      }
    } else if (u.champ === "tarq") {
      // Tarq (Free Fall): taut vertical grappling rope descending from top of arena + radial bolt burst
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "#D4A86A";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, py - 10);
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.4;
        const d = 16 + snapOut(hitU) * 64;
        ctx.strokeStyle = i % 2 === 0 ? "#F2C88A" : "#E08458";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(a) * (d - 16), py - 16 + Math.sin(a) * (d - 16) * 0.55);
        ctx.lineTo(px + Math.cos(a) * d, py - 16 + Math.sin(a) * d * 0.55);
        ctx.stroke();
      }
    } else if (u.champ === "corvan") {
      // Corvan (Gallows Chain): HEAVY vertical forged-iron chains dropping ALL THE WAY from top of screen (y=0)!
      for (let i = -1; i <= 1; i++) {
        const topX = px + i * 68;
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = "#0B0E14";
        ctx.lineWidth = 7;
        ctx.setLineDash([8, 4]);
        ctx.beginPath();
        ctx.moveTo(topX, 0);
        ctx.lineTo(px, py - 18);
        ctx.stroke();
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = i === 0 ? "#FF7838" : "#D4DEE8";
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (u.champ === "quill") {
      // Quill (Thousand Folds): BOLD black-ink calligraphy brush arcs + 16 razor origami paper-knives!
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(8, 10, 16, 0.85)";
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.ellipse(px, py - 16, 86 * snapOut(hitU), 50 * snapOut(hitU), 0, state.t * 4, state.t * 4 + 2.8);
      ctx.stroke();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + state.t * 4.8;
        const r = 20 + snapOut(hitU) * (58 + (i % 3) * 22);
        const sx = px + Math.cos(a) * r;
        const sy = py - 20 - (i % 3) * 10 + Math.sin(a) * r * 0.58;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(a);
        ctx.fillStyle = "#F4F2EA";
        ctx.strokeStyle = "#0A0C12";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(11, 0);
        ctx.lineTo(-5, -4.5);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-5, 4.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else if (u.champ === "yarrow") {
      // Yarrow (Harvest Moon): HUGE glowing golden harvest crescent moon + soft vertical moonlight shaft!
      const cy = py - 84 - snapOut(hitU) * 14;
      const shaft = ctx.createLinearGradient(px, cy, px, py);
      shaft.addColorStop(0, "rgba(255, 240, 178, 0.36)");
      shaft.addColorStop(1, "rgba(255, 240, 178, 0)");
      ctx.fillStyle = shaft;
      ctx.fillRect(px - 28, cy, 56, py - cy);
      ctx.fillStyle = "#FFF2BE";
      ctx.beginPath();
      ctx.arc(px, cy, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(18, 22, 32, 0.88)";
      ctx.beginPath();
      ctx.arc(px + 10, cy - 4, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "#F4E6A8";
      for (let i = 0; i < 10; i++) {
        const a = i * 0.65 + state.t * 1.4;
        const rise = (state.t * 28 + i * 9) % 52;
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * 38, py - 12 - rise, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (u.champ === "teodric") {
      // Teodric (Corrode): sweeping oxidized rust-orange shockwave arc + flaking rust dust
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const r = 34 + snapOut(hitU) * 115;
      ctx.strokeStyle = "#E88240";
      ctx.lineWidth = 6.5 * (1 - hitU * 0.45);
      ctx.beginPath();
      ctx.arc(px, py - 18, r, ang - 0.52, ang + 0.52);
      ctx.stroke();
      ctx.strokeStyle = "#FFF0D6";
      ctx.lineWidth = 2.2;
      ctx.stroke();
    } else if (u.champ === "tavi") {
      // Tavi (Tide-Circle): 4 tall crystalline chalk-white salt obelisks on the compass points + mineral mist!
      const rise = snapOut(hitU);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const sx = px + Math.cos(a) * 92;
        const sy = py + Math.sin(a) * 58;
        const ph = 52 * rise;
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = "#F0EBE0";
        ctx.strokeStyle = "#2A2E38";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx - 7, sy);
        ctx.lineTo(sx - 4, sy - ph * 0.8);
        ctx.lineTo(sx, sy - ph);
        ctx.lineTo(sx + 4, sy - ph * 0.8);
        ctx.lineTo(sx + 7, sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = "#E8A0B4";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    } else if (u.champ === "ves") {
      // Ves (Eye of the Gale): TOWERING 3D swirling cyclone tornado funnel rising 135px above the arena!
      const rise = snapOut(hitU);
      const layers = 8;
      for (let i = 0; i < layers; i++) {
        const frac = i / (layers - 1); // 0=base -> 1=wide top funnel
        const ly = py - 8 - frac * 128 * rise;
        const rx = (22 + frac * 66) * (0.85 + 0.15 * Math.sin(state.t * 8 + i));
        const ry = rx * 0.34;
        const spin = state.t * (7.5 - frac * 2.5) + i * 0.9;
        const swayX = Math.sin(state.t * 4.5 + frac * 3) * (6 * frac);
        ctx.strokeStyle = i % 2 === 0 ? "#E6F8FF" : "#80CEFF";
        ctx.lineWidth = (3.8 - frac * 1.2);
        ctx.beginPath();
        ctx.ellipse(px + swayX, ly, rx, ry, 0, spin, spin + 3.6);
        ctx.stroke();
      }
    } else if (u.champ === "fenwick") {
      // Fenwick (Reed Curtain): swaying marsh reeds + drifting golden firefly lantern wisps
      for (let i = 0; i < 8; i++) {
        const a = i * 0.8 + state.t * 1.2;
        const d = 20 + (i % 4) * 20;
        const rise = (state.t * 24 + i * 11) % 48;
        ctx.fillStyle = i % 2 === 0 ? "#E8C870" : "#8ED09A";
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * d, py - rise, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Subtle 2-frame RGB Chromatic Split shock ring strictly on Ultimate impact!
    const impactAge = state.t - (u.hitT ?? u.startedAt + 0.1);
    if (impactAge >= 0 && impactAge < 0.14) {
      const cu = impactAge / 0.14;
      const cr = 30 + snapOut(cu) * 76;
      const cAlpha = (1 - cu) * 0.65;
      ctx.globalCompositeOperation = "lighter";
      ctx.lineWidth = 2.4 * (1 - cu * 0.4);
      ctx.globalAlpha = cAlpha;
      ctx.strokeStyle = "#22F0FF";
      ctx.beginPath();
      ctx.ellipse(px - 2.5, py - 4, cr, cr * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#FF3366";
      ctx.beginPath();
      ctx.ellipse(px + 2.5, py - 4, cr, cr * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawHdHitFlashes(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  for (const flash of active.hitFlashes) {
    if (flash.champ === "helvar") continue; // atlas q-splinter / w-fissure / r-cliff strips
    const unit = state.units[flash.targetId];
    if (!unit) continue;
    const { px, py } = world(unit.x, unit.y);
    const cy = py - 22;
    const u = clamp01((state.t - flash.startedAt) / HIT_FLASH_DUR);
    // Inverse timing: explosive 2-3 frame snap, slow clean decay!
    const snap = snapOut(u);
    const prof = vfxProfile(flash.champ);
    const ramp = BLACKBODY[prof.theme];

    ctx.save();
    const alpha = (1 - u * 0.92) * 0.86;

    // 1. Alpha dark contrast outer shock ring + lingering dark smoke wisp
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = alpha * 0.72;
    const r = 7 + snap * 21;
    ctx.strokeStyle = ramp.smoke;
    ctx.lineWidth = 4.2 * (1 - u * 0.55);
    ctx.beginPath();
    ctx.ellipse(px, cy, r, r * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 2. Additive Blackbody shock ring + pinpoint flash (never washes out unit silhouette)
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = u < 0.28 ? ramp.core : ramp.mid;
    ctx.lineWidth = 2.2 * (1 - u * 0.55);
    ctx.beginPath();
    ctx.ellipse(px, cy, r, r * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Compact Blackbody pinpoint impact glint (peaks in first 2 frames then decays fast)
    if (u < 0.55) {
      const coreFade = 1 - u / 0.55;
      const coreR = Math.max(2, 8 * (0.45 + 0.55 * snap) * coreFade);
      const g = ctx.createRadialGradient(px, cy, 0.5, px, cy, coreR);
      g.addColorStop(0, ramp.core);
      g.addColorStop(0.45, ramp.mid);
      g.addColorStop(0.8, `rgba(${ramp.outerRgb}, 0.4)`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, cy, coreR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6 sharp eroding triangular spark spikes with directional snap-out
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + flash.startedAt * 4;
      const d0 = 4 + snap * 16;
      const d1 = d0 + 8.5 * (1 - u * 0.55);
      const perp = a + Math.PI / 2;
      const hw = 1.9 * (1 - u * 0.6);
      ctx.fillStyle = i % 2 === 0 ? ramp.core : ramp.mid;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a) * d1, cy + Math.sin(a) * d1 * 0.65);
      ctx.lineTo(px + Math.cos(a) * d0 + Math.cos(perp) * hw, cy + Math.sin(a) * d0 * 0.65 + Math.sin(perp) * hw);
      ctx.lineTo(px + Math.cos(a) * d0 - Math.cos(perp) * hw, cy + Math.sin(a) * d0 * 0.65 - Math.sin(perp) * hw);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawHdUltPulses(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
  height: number,
): void {
  for (const pulse of active.ultPulses) {
    const unit = state.units[pulse.unitId];
    if (unit?.champ === "helvar") continue; // r-cliff ridge is the R beat
    const x = unit?.x ?? pulse.x;
    const y = unit?.y ?? pulse.y;
    const { px, py } = world(x, y);
    if (py >= height) continue;
    const u = clamp01(
      (state.t - pulse.startedAt) / Math.max(1e-6, pulse.endsAt - pulse.startedAt),
    );
    const snap = snapOut(u);
    const teamHex = TEAM_HEX[pulse.team];
    const teamRgb = TEAM_RGB[pulse.team];
    const r = 22 + snap * 76;

    ctx.save();
    // Dual-pass: Alpha dark contrast outline + saturated team/gold rim (prevents white blow-out!)
    ctx.globalAlpha = (1 - u * 0.85) * 0.9;
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(8, 10, 16, 0.78)";
    ctx.lineWidth = 5.5 * (1 - u * 0.45);
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * 0.48, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalCompositeOperation = "lighter";
    // Brief 2-frame RGB chromatic split on Ultimate detonation!
    if (u < 0.22) {
      const ca = (1 - u / 0.22) * 0.65;
      ctx.save();
      ctx.globalAlpha = ca;
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#22F0FF";
      ctx.beginPath();
      ctx.ellipse(px - 2.6, py, r, r * 0.48, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#FF3366";
      ctx.beginPath();
      ctx.ellipse(px + 2.6, py, r, r * 0.48, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const grad = ctx.createRadialGradient(px, py, r * 0.45, px, py, r);
    grad.addColorStop(0, "rgba(255, 224, 130, 0)");
    grad.addColorStop(0.78, `rgba(${teamRgb}, 0.24)`);
    grad.addColorStop(1, `rgba(${teamRgb}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = teamHex;
    ctx.lineWidth = 2.6 * (1 - u * 0.4);
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * 0.48, 0, 0, Math.PI * 2);
    ctx.stroke();

    // UV-scrolling golden inner rune arc
    ctx.strokeStyle = "#FFE38A";
    ctx.lineWidth = 1.8;
    ctx.setLineDash([10, 7]);
    ctx.lineDashOffset = -state.t * 100;
    ctx.beginPath();
    ctx.ellipse(px, py, r * 0.76, r * 0.36, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;

    if (u > 0.35) {
      drawDissolveFragments(ctx, px, py, r, r * 0.48, (u - 0.35) / 0.65, pulse.startedAt, "#FFE38A", 10, true);
    }
    ctx.restore();
  }
}

function drawHdKillBursts(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  bursts: KillBurstFx[],
): void {
  for (const b of bursts) {
    const u = clamp01(
      (state.t - b.startedAt) / Math.max(0.25, b.endsAt - b.startedAt),
    );
    const snap = snapOut(u);
    const { px, py } = world(b.x, b.y);
    const teamHex = TEAM_HEX[b.team];
    const teamRgb = TEAM_RGB[b.team];
    const r = (b.shutdown ? 26 : 18) + snap * (b.shutdown ? 72 : 50);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 1 - u * 0.9;

    // Rising vertical flare on kill (snaps tall in 2 frames, then drifts upward)
    const bh = (b.shutdown ? 116 : 78) * (0.55 + 0.45 * snap) * (1 - u * 0.35);
    const fg = ctx.createLinearGradient(px, py, px, py - bh);
    fg.addColorStop(0, b.shutdown ? "rgba(255, 224, 118, 0.80)" : `rgba(${teamRgb}, 0.68)`);
    fg.addColorStop(1, `rgba(${teamRgb}, 0)`);
    ctx.fillStyle = fg;
    ctx.fillRect(px - (b.shutdown ? 14 : 9), py - bh, b.shutdown ? 28 : 18, bh);

    // Expanding ground shockwave ring (inverse timing!)
    ctx.strokeStyle = b.shutdown ? "#FFE38A" : teamHex;
    ctx.lineWidth = (b.shutdown ? 4.5 : 3) * (1 - u * 0.55);
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * 0.46, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Bursting radial sparks lingering slowly upward
    const nSparks = b.shutdown ? 14 : 9;
    ctx.strokeStyle = b.shutdown ? "#FFF2B2" : "#FFFFFF";
    ctx.lineWidth = 2 * (1 - u * 0.4);
    ctx.lineCap = "round";
    for (let i = 0; i < nSparks; i++) {
      const a = (i / nSparks) * Math.PI * 2 + b.startedAt;
      const dist = 10 + snap * (b.shutdown ? 56 : 40);
      const liftY = easeOutCubic(u) * 32;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a) * dist * 0.72, py - 16 - liftY + Math.sin(a) * dist * 0.35);
      ctx.lineTo(px + Math.cos(a) * dist, py - 21 - liftY + Math.sin(a) * dist * 0.45);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawHdStatusAuras(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  // Upward-drifting luminous motes on buffed champions (Buff/Heal Archetype!)
  for (const u of Object.values(state.units)) {
    if (!u.alive || (u.buffUntil ?? 0) <= state.t) continue;
    const { px, py } = world(u.x, u.y);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 4; i++) {
      const rise = (state.t * 28 + i * 11) % 38;
      const a = state.t * 2.2 + i * 1.57;
      const mx = px + Math.cos(a) * 16;
      const my = py - 4 - rise;
      const fade = Math.sin((rise / 38) * Math.PI);
      ctx.globalAlpha = fade * 0.78;
      ctx.fillStyle = i % 2 === 0 ? "#FFF4C2" : "#74E8A8";
      ctx.beginPath();
      ctx.arc(mx, my, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const seen = new Set<string>();
  for (const st of active.statuses) {
    const unit = state.units[st.targetId];
    if (!unit || !unit.alive) continue;
    const key = `${st.targetId}:${st.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { px, py } = world(unit.x, unit.y);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    if (st.kind === "shield") {
      // Protective Dome Mesh + Hexagonal Energy Facets + Rotating Orbital Ring!
      const cy = py - 24;
      const R = 26;
      ctx.globalCompositeOperation = "source-over";
      const sg = ctx.createRadialGradient(px, cy, R * 0.45, px, cy, R);
      sg.addColorStop(0, "rgba(100, 195, 255, 0.04)");
      sg.addColorStop(0.75, "rgba(110, 205, 255, 0.14)");
      sg.addColorStop(1, "rgba(175, 235, 255, 0.28)");
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(px, cy, R, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalCompositeOperation = "lighter";
      // Inner hexagonal barrier lattice
      ctx.strokeStyle = "rgba(150, 225, 255, 0.36)";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI * 2 + state.t * 0.55;
        const hx = px + Math.cos(a) * (R * 0.72);
        const hy = cy + Math.sin(a) * (R * 0.72);
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.stroke();

      // Tilted orbital energy ring
      ctx.save();
      ctx.translate(px, cy);
      ctx.rotate(Math.sin(state.t * 1.6) * 0.18 - 0.22);
      ctx.strokeStyle = "rgba(190, 240, 255, 0.65)";
      ctx.lineWidth = 1.3;
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = -state.t * 36;
      ctx.beginPath();
      ctx.ellipse(0, 0, R + 2, R * 0.42, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Crisp smooth dome outer rim
      ctx.strokeStyle = "rgba(175, 230, 255, 0.80)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(px, cy, R, 0, Math.PI * 2);
      ctx.stroke();
    } else if (st.kind === "heal" || st.kind === "regen" || st.kind === "haste") {
      // Upward-drifting healing/buff particles + soft rising ring
      for (let i = 0; i < 4; i++) {
        const rise = (state.t * 32 + i * 10) % 36;
        const fade = Math.sin((rise / 36) * Math.PI);
        ctx.globalAlpha = fade * 0.85;
        ctx.fillStyle = st.kind === "haste" ? "#FFE38A" : "#6EE89E";
        ctx.beginPath();
        ctx.arc(px + (i - 1.5) * 9, py - 6 - rise, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (st.kind === "root") {
      // Jagged interlocking snare teeth at feet (shape language: jagged = CC)
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(8, 10, 16, 0.85)";
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const m = i % 2 === 0 ? 1.12 : 0.88;
        const x = px + Math.cos(a) * 21 * m;
        const y = py + 1 + Math.sin(a) * 9 * m;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#F2C864";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (st.kind === "stun" || st.kind === "knockup" || st.kind === "petrify") {
      // Jagged golden lightning arc + orbiting sharp diamonds above head
      const hy = py - 58;
      ctx.strokeStyle = "#FFE38A";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px - 11, hy);
      ctx.lineTo(px - 4, hy - 4);
      ctx.lineTo(px + 2, hy + 2);
      ctx.lineTo(px + 10, hy - 3);
      ctx.stroke();
    } else if (st.kind === "sleep" || st.kind === "timestop") {
      ctx.fillStyle = st.kind === "timestop" ? "#A6F2B0" : "#F5C85B";
      for (let i = 0; i < 3; i++) {
        const rise = ((state.t * 16 + i * 8) % 20);
        ctx.beginPath();
        ctx.arc(px + (i - 1) * 9, py - 42 - rise, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

const LOCK_KINDS = new Set(["stun", "knockup", "sleep", "hex", "banish", "fear", "timestop", "petrify"]);

/** Sleek anti-aliased vector CC status pills (replaces blocky pixel plates in HD mode). */
export function drawHdStatusPills(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  const byTarget = new Map<string, { label: string; color: string; frac: number }[]>();
  const push = (id: string, item: { label: string; color: string; frac: number }) => {
    let arr = byTarget.get(id);
    if (!arr) byTarget.set(id, (arr = []));
    arr.push(item);
  };

  const lockSeen = new Set<string>();
  const silSeen = new Set<string>();
  const extraCount = new Map<string, number>();

  for (const st of active.statuses) {
    const dur = Math.max(0.05, st.endsAt - st.startedAt);
    const frac = clamp01((st.endsAt - state.t) / dur);
    if (LOCK_KINDS.has(st.kind)) {
      if (!lockSeen.has(st.targetId)) {
        lockSeen.add(st.targetId);
        push(st.targetId, { label: st.kind.slice(0, 4).toUpperCase(), color: "#FFE38A", frac });
      } else {
        extraCount.set(st.targetId, (extraCount.get(st.targetId) ?? 0) + 1);
      }
    } else if (st.kind === "silence") {
      if (!silSeen.has(st.targetId)) {
        silSeen.add(st.targetId);
        push(st.targetId, { label: "SIL", color: "#E090FF", frac });
      }
    } else if (st.kind === "root" || st.kind === "taunt") {
      extraCount.set(st.targetId, (extraCount.get(st.targetId) ?? 0) + 1);
    }
  }
  for (const [id, n] of extraCount) {
    push(id, { label: `+${Math.min(9, n)}`, color: "#9CC4E8", frac: 1 });
  }

  ctx.save();
  ctx.font = "700 9px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [tid, pills] of byTarget) {
    const unit = state.units[tid as keyof typeof state.units] as UnitView | undefined;
    if (!unit || !unit.alive) continue;
    const { px, py } = world(unit.x, unit.y);
    const totalW = pills.reduce((w, p) => w + Math.max(20, ctx.measureText(p.label).width + 10) + 3, -3);
    let x = Math.round(px - totalW / 2);
    const y = Math.round(py - 74);
    for (const p of pills) {
      const w = Math.max(20, Math.round(ctx.measureText(p.label).width + 10));
      const h = 13;
      ctx.fillStyle = "rgba(10, 13, 20, 0.90)";
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = p.color;
      ctx.fillText(p.label, x + w / 2, y + h / 2 + 0.5);
      if (p.frac < 1) {
        ctx.fillStyle = p.color;
        ctx.fillRect(x + 1, y + h - 2, Math.round((w - 2) * p.frac), 1.5);
      }
      x += w + 3;
    }
  }
  ctx.restore();
}

export function renderHdVfxAir(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  W: number,
  H: number,
): void {
  const active = activeEffectsAt(state.effects, state.t);
  drawHdUltPulses(ctx, state, active, H);
  drawHdMuzzleFlashes(ctx, state, active);
  drawHdProjectiles(ctx, state, active.projectiles);
  drawHdUltsAir(ctx, state, active.ults, W, H);
  drawHdHitFlashes(ctx, state, active);
  drawHdKillBursts(ctx, state, active.killBursts);
  drawHdStatusAuras(ctx, state, active);
}
