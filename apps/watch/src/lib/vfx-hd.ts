/**
 * Option-B Signature Procedural VFX Engine (60 FPS smooth Canvas 2D + additive glow).
 *
 * Covers all 30 champions via:
 *  - 6 elemental/material themes (stone, kiln, tide, prism, time, marsh)
 *  - Distinct basic-attack styles (slam, blade, twin, claw, chain, ink, arrow, shard, shell, musket, orb)
 *  - Bespoke signature Ultimate (R) set-pieces (ground + air) & Kill Bursts
 *  - Subtle arena vignette emphasis on Ultimate casts & crisp status overlays
 */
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
  helvar: P("stone", "orb", "#72CCFF", "#CFE8FF", "114,204,255"),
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
  // Anchor slash along actual caster -> target vector
  const sx = px + Math.cos(aimAng) * 19;
  const sy = py - 24 + Math.sin(aimAng) * 12;

  ctx.save();
  ctx.lineCap = "round";

  if (prof.attack === "arrow" || prof.attack === "shard" || prof.attack === "musket" || prof.attack === "shell" || prof.attack === "orb") {
    // Quiet, crisp ranged muzzle glint (keeps auto-attacks unobtrusive in 5v5)
    const mx = px + Math.cos(aimAng) * 15;
    const my = py - 24 + Math.sin(aimAng) * 8;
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
  // Subtle dark shadow vignette inside AoE so bright elements never wash out to white
  ctx.fillStyle = `rgba(8, 10, 16, ${strong ? 0.30 : 0.20})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // Base tinted ground wash
  ctx.fillStyle = `rgba(${prof.rgb}, ${strong ? 0.16 : 0.11})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // Inner expanding cast-progress fill sweep (exact detonation timing tell)
  ctx.fillStyle = `rgba(${teamRgb}, ${strong ? 0.22 : 0.15})`;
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
  ctx.lineWidth = strong ? 2.0 : 1.6;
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

function drawHdTelegraphsGround(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  telegraphs: TelegraphFx[],
): void {
  for (const tele of telegraphs) {
    const caster = state.units[tele.unitId];
    if (!caster || !caster.alive) continue;
    const a = world(caster.x, caster.y);
    const target = tele.targetId
      ? state.units[tele.targetId as keyof typeof state.units]
      : null;
    const aim = world(target?.x ?? tele.aimX, target?.y ?? tele.aimY);
    const prof = vfxProfile(tele.champ);
    const teamHex = TEAM_HEX[tele.team];
    const teamRgb = TEAM_RGB[tele.team];
    const progress = clamp01(
      (state.t - tele.startedAt) / Math.max(1e-6, tele.endsAt - tele.startedAt),
    );
    const strong = tele.isUlt;

    ctx.save();
    if (tele.kind === "line" || tele.kind === "dotted-leash" || tele.kind === "dash") {
      ctx.lineCap = "round";
      // Alpha dark contrast backing + UV-scrolling flowing energy stream
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(8, 10, 16, 0.75)";
      ctx.lineWidth = strong ? 11 : 7;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py - 8);
      ctx.lineTo(aim.px, aim.py - 8);
      ctx.stroke();

      ctx.globalCompositeOperation = "lighter";
      const grad = ctx.createLinearGradient(a.px, a.py - 8, aim.px, aim.py - 8);
      grad.addColorStop(0, `rgba(${teamRgb}, 0.25)`);
      grad.addColorStop(1, `rgba(${prof.rgb}, 0.78)`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = strong ? 8 : 5;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py - 8);
      ctx.lineTo(aim.px, aim.py - 8);
      ctx.stroke();

      ctx.strokeStyle = strong ? "#FFE38A" : prof.primary;
      ctx.lineWidth = strong ? 2.6 : 1.8;
      ctx.setLineDash([10, 6]);
      ctx.lineDashOffset = -state.t * 110;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py - 8);
      ctx.lineTo(aim.px, aim.py - 8);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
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

function drawHdUltsGround(ctx: CanvasRenderingContext2D, state: MatchViewState, ults: UltFx[]): void {
  for (const u of ults) {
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
      // Maelis (Duskburst): shattering 8-point amethyst crystal star rosette
      const rx = 115 * (0.4 + 0.6 * hitU);
      const ry = 74 * (0.4 + 0.6 * hitU);
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "#E480FF";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * Math.PI * 2 + state.t * 1.1;
        const mul = i % 2 === 0 ? 1 : 0.48;
        const x = px + Math.cos(a) * rx * mul;
        const y = py + Math.sin(a) * ry * mul;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.fillStyle = "rgba(228, 128, 255, 0.16)";
      ctx.fill();
      ctx.stroke();
    } else {
      // Universal signature themed ult floor ring (Rhedan, Kerrig, Isra, Calder, Wave 2)
      const rx = 96 * (0.45 + 0.55 * hitU);
      const ry = 62 * (0.45 + 0.55 * hitU);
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
): void {
  const active = activeEffectsAt(state.effects, state.t);
  drawHdTelegraphsGround(ctx, state, active.telegraphs);
  drawHdWalls(ctx, state, active.skillStrips);
  drawHdUltsGround(ctx, state, active.ults);
}

// ---------------------------------------------------------------------------
// 3. Air Pass (OVER champions): Projectiles, Ult Centerpieces, Impacts, Kill Bursts, Status Rings

function drawHdProjectiles(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  projectiles: ProjectileFx[],
): void {
  for (const p of projectiles) {
    const dur = Math.max(1e-6, p.endedAt - p.spawnT);
    const u = clamp01((state.t - p.spawnT) / dur);
    const prof = vfxProfile(p.champ);
    const lobbed = (!p.isAuto && p.landT - p.spawnT >= 0.4) || prof.attack === "shell";
    const lift = (t: number) => (lobbed ? Math.sin(t * Math.PI) * 36 : 0);

    const head = world(lerp(p.fromX, p.toX, u), lerp(p.fromY, p.toY, u));
    const hy = head.py - 20 - lift(u);

    const trailSpan = prof.attack === "musket" ? 0.5 : p.isAuto ? 0.24 : 0.36;
    const uTail = clamp01(u - trailSpan);
    const tail = world(lerp(p.fromX, p.toX, uTail), lerp(p.fromY, p.toY, uTail));
    const ty = tail.py - 20 - lift(uTail);

    const ang = Math.atan2(hy - ty, head.px - tail.px);
    const teamHex = TEAM_HEX[p.team];
    const teamRgb = TEAM_RGB[p.team];
    const accent = p.isAuto ? prof.primary : prof.primary;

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
    ctx.globalAlpha = p.isAuto ? 0.68 : 0.96;
    ctx.lineCap = "round";

    // Alpha dark contrast trail under skill projectiles so color stays saturated (never washes white)
    if (!p.isAuto) {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(8, 10, 16, 0.55)";
      ctx.lineWidth = prof.attack === "shell" ? 13 : 11;
      ctx.beginPath();
      ctx.moveTo(tail.px, ty);
      ctx.lineTo(head.px, hy);
      ctx.stroke();
    }

    ctx.globalCompositeOperation = "lighter";
    // Luminous tapered energy ribbon
    const rGrad = ctx.createLinearGradient(tail.px, ty, head.px, hy);
    rGrad.addColorStop(0, `rgba(${teamRgb}, 0)`);
    rGrad.addColorStop(0.55, `rgba(${prof.rgb}, ${p.isAuto ? 0.50 : 0.72})`);
    rGrad.addColorStop(1, accent);
    ctx.strokeStyle = rGrad;
    ctx.lineWidth =
      prof.attack === "arrow" || prof.attack === "musket"
        ? (p.isAuto ? 2.6 : 6.5)
        : prof.attack === "shell"
          ? (p.isAuto ? 7 : 11)
          : p.isAuto
            ? 4.2
            : 9.5;
    ctx.beginPath();
    ctx.moveTo(tail.px, ty);
    ctx.lineTo(head.px, hy);
    ctx.stroke();

    // Crisp white core streak
    const cGrad = ctx.createLinearGradient(tail.px, ty, head.px, hy);
    cGrad.addColorStop(0, "rgba(255,255,255,0)");
    cGrad.addColorStop(0.65, `rgba(255,255,255,${p.isAuto ? 0.48 : 0.75})`);
    cGrad.addColorStop(1, "#FFFFFF");
    ctx.strokeStyle = cGrad;
    ctx.lineWidth = p.isAuto ? 1.4 : 3.0;
    ctx.beginPath();
    ctx.moveTo(tail.px, ty);
    ctx.lineTo(head.px, hy);
    ctx.stroke();

    // Distinct projectile head geometry
    ctx.save();
    ctx.translate(head.px, hy);
    ctx.rotate(ang);
    if (prof.attack === "arrow") {
      // Sleek luminous spearhead arrow
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-4, -3.5);
      ctx.lineTo(-1, 0);
      ctx.lineTo(-4, 3.5);
      ctx.closePath();
      ctx.fill();
    } else if (prof.attack === "shard") {
      // Faceted diamond crystal prism
      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(0, -4.5);
      ctx.lineTo(-8, 0);
      ctx.lineTo(0, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (prof.attack === "shell") {
      // Fiery blazing mortar orb
      const rad = p.isAuto ? 12 : 18;
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, rad);
      g.addColorStop(0, "#FFFFFF");
      g.addColorStop(0.35, "#FFE078");
      g.addColorStop(0.7, accent);
      g.addColorStop(1, `rgba(${prof.rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Glowing elemental orb / spell bolt
      const rad = p.isAuto ? 10 : 16;
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, rad);
      g.addColorStop(0, "#FFFFFF");
      g.addColorStop(0.35, accent);
      g.addColorStop(0.72, `rgba(${teamRgb}, 0.28)`);
      g.addColorStop(1, `rgba(${teamRgb}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fill();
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

function drawHdUltsAir(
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
      // Horizon Volley: 7 luminous arrows fanning forward
      const ang = Math.atan2(u.dirY * TILE_H, u.dirX * TILE_W || (u.facingLeft ? -1 : 1));
      const travel = 35 + hitU * 155;
      for (let i = -3; i <= 3; i++) {
        const a = ang + i * 0.13;
        const x1 = px + Math.cos(a) * travel;
        const y1 = py - 18 + Math.sin(a) * travel;
        const x0 = px + Math.cos(a) * Math.max(0, travel - 58);
        const y0 = py - 18 + Math.sin(a) * Math.max(0, travel - 58);
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, "rgba(92,224,192,0)");
        g.addColorStop(0.7, "#5CE0C0");
        g.addColorStop(1, "#FFFFFF");
        ctx.strokeStyle = g;
        ctx.lineWidth = 3.2;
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
      // Stonefast: faceted glowing stone bastion dome
      const r = 46 + Math.sin(state.t * 6) * 2;
      const g = ctx.createRadialGradient(px, py - 24, 6, px, py - 24, r);
      g.addColorStop(0, "rgba(232,184,106,0.06)");
      g.addColorStop(0.78, "rgba(232,184,106,0.28)");
      g.addColorStop(1, "rgba(255,240,190,0.65)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py - 24, r, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#FFE38A";
      ctx.lineWidth = 2.2;
      ctx.stroke();
    } else if (u.champ === "isra" || u.champ === "calder") {
      // Starfall Mortar / Ash Panic: 3 plunging fireballs + blast flash
      for (let k = 0; k < 3; k++) {
        const drop = clamp01(p * 2.1 - k * 0.25);
        if (drop <= 0 || drop >= 1) continue;
        const ox = (k - 1) * 32;
        const oy = (k % 2 === 0 ? -12 : 14);
        const bx = px + ox;
        const by = py + oy - (1 - drop) * 140;
        const g = ctx.createLinearGradient(bx - 16, by - 40, bx, by);
        g.addColorStop(0, "rgba(255,110,40,0)");
        g.addColorStop(0.7, "#FF7830");
        g.addColorStop(1, "#FFFFFF");
        ctx.strokeStyle = g;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(bx - 16, by - 40);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    } else if (u.champ === "maelis") {
      // Duskburst: 8 faceted prism shards exploding radially outward
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.3;
        const d = 14 + hitU * 96;
        const sx = px + Math.cos(a) * d;
        const sy = py - 18 + Math.sin(a) * d * 0.65;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(a);
        ctx.fillStyle = "#FFFFFF";
        ctx.strokeStyle = "#E480FF";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(0, -4);
        ctx.lineTo(-8, 0);
        ctx.lineTo(0, 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else if (u.champ === "ysol") {
      // Vowbreak: warm rising golden kiln light pillar + rising motes
      const bh = 110;
      const g = ctx.createLinearGradient(px, py, px, py - bh);
      g.addColorStop(0, "rgba(255, 196, 88, 0.48)");
      g.addColorStop(0.55, "rgba(255, 154, 74, 0.16)");
      g.addColorStop(1, "rgba(255, 154, 74, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(px - 36, py - bh, 72, bh);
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
      // Keelbreak: heavy molten-iron downward slam flash + tidal spray
      const g = ctx.createRadialGradient(px, py - 12, 4, px, py - 12, 56 * (0.4 + 0.6 * hitU));
      g.addColorStop(0, "#FFFFFF");
      g.addColorStop(0.35, prof.primary);
      g.addColorStop(0.7, "rgba(104,184,224,0.3)");
      g.addColorStop(1, "rgba(104,184,224,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py - 12, 56, 0, Math.PI * 2);
      ctx.fill();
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
    const unit = state.units[flash.targetId];
    if (!unit) continue;
    const { px, py } = world(unit.x, unit.y);
    const cy = py - 22;
    const u = clamp01((state.t - flash.startedAt) / HIT_FLASH_DUR);
    const prof = vfxProfile(flash.champ);

    ctx.save();
    // Controlled alpha: crisp & punchy without blowing out into a white blob!
    const alpha = (1 - u) * 0.82;

    // 1. Alpha dark contrast outer shock ring
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = alpha * 0.7;
    const r = 8 + u * 20;
    ctx.strokeStyle = "rgba(8, 10, 16, 0.85)";
    ctx.lineWidth = 4 * (1 - u * 0.5);
    ctx.beginPath();
    ctx.ellipse(px, cy, r, r * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 2. Additive sharp damage spikes (shape language: crisp triangles, NOT giant white circle)
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = prof.primary;
    ctx.lineWidth = 2.2 * (1 - u * 0.5);
    ctx.beginPath();
    ctx.ellipse(px, cy, r, r * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Compact pinpoint impact glint (radius 7px max, preserves unit visibility underneath!)
    const coreR = Math.max(2, 7.5 * (1 - u * 0.6));
    const g = ctx.createRadialGradient(px, cy, 0.5, px, cy, coreR);
    g.addColorStop(0, "rgba(255,255,255,0.72)");
    g.addColorStop(0.5, `rgba(${prof.rgb}, 0.55)`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, cy, coreR, 0, Math.PI * 2);
    ctx.fill();

    // 5 sharp triangular spark spikes bursting radially
    ctx.fillStyle = prof.secondary;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + flash.startedAt * 4;
      const d0 = 5 + u * 14;
      const d1 = d0 + 7.5 * (1 - u * 0.45);
      const perp = a + Math.PI / 2;
      const hw = 1.8 * (1 - u * 0.5);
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
    const x = unit?.x ?? pulse.x;
    const y = unit?.y ?? pulse.y;
    const { px, py } = world(x, y);
    if (py >= height) continue;
    const u = clamp01(
      (state.t - pulse.startedAt) / Math.max(1e-6, pulse.endsAt - pulse.startedAt),
    );
    const teamHex = TEAM_HEX[pulse.team];
    const teamRgb = TEAM_RGB[pulse.team];
    const r = 24 + u * 72;

    ctx.save();
    // Dual-pass: Alpha dark contrast outline + saturated team/gold rim (prevents white blow-out!)
    ctx.globalAlpha = (1 - u * 0.85) * 0.9;
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(8, 10, 16, 0.78)";
    ctx.lineWidth = 5.5 * (1 - u * 0.4);
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * 0.48, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalCompositeOperation = "lighter";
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
    const { px, py } = world(b.x, b.y);
    const teamHex = TEAM_HEX[b.team];
    const teamRgb = TEAM_RGB[b.team];
    const r = (b.shutdown ? 26 : 18) + u * (b.shutdown ? 68 : 48);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 1 - u;

    // Rising vertical flare on kill
    const bh = (b.shutdown ? 110 : 75) * (1 - u * 0.4);
    const fg = ctx.createLinearGradient(px, py, px, py - bh);
    fg.addColorStop(0, b.shutdown ? "rgba(255, 224, 118, 0.75)" : `rgba(${teamRgb}, 0.65)`);
    fg.addColorStop(1, `rgba(${teamRgb}, 0)`);
    ctx.fillStyle = fg;
    ctx.fillRect(px - (b.shutdown ? 14 : 9), py - bh, b.shutdown ? 28 : 18, bh);

    // Expanding ground shockwave ring
    ctx.strokeStyle = b.shutdown ? "#FFE38A" : teamHex;
    ctx.lineWidth = (b.shutdown ? 4.5 : 3) * (1 - u * 0.5);
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * 0.46, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Bursting radial sparks
    const nSparks = b.shutdown ? 12 : 8;
    ctx.strokeStyle = b.shutdown ? "#FFF2B2" : "#FFFFFF";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (let i = 0; i < nSparks; i++) {
      const a = (i / nSparks) * Math.PI * 2 + b.startedAt;
      const dist = 10 + u * (b.shutdown ? 54 : 38);
      const liftY = u * 26;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a) * dist * 0.75, py - 16 - liftY + Math.sin(a) * dist * 0.35);
      ctx.lineTo(px + Math.cos(a) * dist, py - 20 - liftY + Math.sin(a) * dist * 0.45);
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
      // Soft rounded protective barrier dome (shape language: smooth curves = shields/heals)
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(110, 200, 255, 0.12)";
      ctx.beginPath();
      ctx.arc(px, py - 24, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "rgba(175, 230, 255, 0.78)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(px, py - 24, 26, 0, Math.PI * 2);
      ctx.stroke();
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
  drawHdProjectiles(ctx, state, active.projectiles);
  drawHdUltsAir(ctx, state, active.ults, W, H);
  drawHdHitFlashes(ctx, state, active);
  drawHdKillBursts(ctx, state, active.killBursts);
  drawHdStatusAuras(ctx, state, active);
}
