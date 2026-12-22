/**
 * MOBA Exhibition — champion model, animation and VFX rendering bridge.
 *
 * Reuses the authored Watch champion assets:
 *  - 4-pose painted mini-25d pose strips (all 30 champions) for model states
 *  - atlas VFX sprites / strips for per-kit casts, projectiles, impacts and basic attacks
 *  - deterministic procedural motion (lunge, lean, hover, hit shake, afterimages)
 *
 * All animation timing is derived from replay frames and sim events, so playback
 * and scrubbing stay deterministic. This module is presentation-only.
 */
import { abilityForChampion, MOBA_MAP } from "@sim/moba/index";
import type { AbilityDef } from "../../../data/champions/kits.js";
import { AUTHORED_SKILL_VFX, type AuthoredSkillVfx } from "@lanebound/match-presentation";
import type { MobaChampionFrame, MobaEvent, MobaFrame, MobaTeam } from "@sim/moba/index";
import { TEAM_LIGHT, ccStyleFor, champProfile } from "./fight-styles";
import {
  drawCastChargeFx,
  drawFightForegroundAbilityFx,
  drawFightGroundFx,
  drawRecallFx,
  lowerBoundTime as fxLowerBoundTime,
  type FightVisualContext,
} from "./fight-fx";
import { drawFightImpactsFx } from "./fight-impact";
import {
  OVERLAY_LAYOUT,
  OverlayStacker,
  drawChampionOverlay,
  measureNamePill,
  type OverlayCastInfo,
  type OverlayCcInfo,
} from "./fight-overlays";

const DESIGN = 960;
const PX = DESIGN / MOBA_MAP.width;
/** Art scale: 48/64 keeps drawn unit/VFX sizes constant relative to the world. */
const ART = 48 / MOBA_MAP.width;
const VFX_SCALE = 1.6 * ART;

const TEAM_COLOR: Record<MobaTeam, string> = { blue: "#4da3ff", red: "#f5477a" };
const TEAM_RGB: Record<MobaTeam, string> = { blue: "77,163,255", red: "245,71,122" };
const GOLD = "#f2c14e";
const GOLD_RGB = "242,193,78";
const SUPPORT = "#7fe3b0";
const SUPPORT_RGB = "127,227,176";

export interface ChampionVisualAssets {
  /** champ slug → mini-25d-poses strip (4 poses across, 512×128). */
  models: Map<string, HTMLImageElement>;
  /** `${slug}/${relative-path}` → VFX image. */
  vfx: Map<string, HTMLImageElement>;
  /** champ slug → atlas raw `vfx` block. */
  vfxBlocks: Map<string, Record<string, unknown>>;
}

export const EMPTY_VISUAL_ASSETS: ChampionVisualAssets = {
  models: new Map(),
  vfx: new Map(),
  vfxBlocks: new Map(),
};

const CURATED_FILES: Record<string, string[]> = {
  rhedan: [
    "vfx/hook-right.png",
    "vfx/hook-left.png",
    "vfx/melee-tide-cleave-smear-3.png",
    "vfx/melee-tide-cleave-smear-4.png",
    "vfx/melee-tide-cleave-smear-5.png",
    "vfx/melee-tide-cleave-smear-6.png",
    "vfx/melee-tide-cleave-smear-7.png",
    "vfx/melee-keelbreak-smear-4.png",
    "vfx/melee-keelbreak-smear-5.png",
    "vfx/melee-keelbreak-smear-6.png",
    "vfx/melee-keelbreak-smear-7.png",
    "vfx/melee-sparks-strip.png",
    "vfx/melee-dust-strip.png",
  ],
  huntress: [
    "vfx/projectile-basic-blue.png",
    "vfx/projectile-basic-red.png",
    "vfx/projectile-skill-blue.png",
    "vfx/projectile-skill-red.png",
    "vfx/impact-blue.png",
    "vfx/impact-red.png",
    "vfx/pin-ring.png",
    "vfx/bounce-bolt.png",
    "vfx/trap-armed.png",
    "vfx/trap-snap.png",
  ],
  helvar: [
    "vfx/stoneverse-right-blue.png",
    "vfx/stoneverse-left-blue.png",
    "vfx/stoneverse-right-red.png",
    "vfx/stoneverse-left-red.png",
    "vfx/q-stoneverse.png",
    "vfx/w-faultline.png",
    "vfx/r-cliffwake.png",
    "vfx/chip-left.png",
    "vfx/chip-right.png",
    "vfx/fracture-mark.png",
  ],
  ysol: [
    "vfx/ember-note-blue.png",
    "vfx/ember-note-red.png",
    "vfx/mend-ring-0.png",
    "vfx/mend-ring-1.png",
    "vfx/mend-ring-2.png",
    "vfx/mend-ring-3.png",
    "vfx/dispel-0.png",
    "vfx/dispel-1.png",
    "vfx/dispel-2.png",
    "vfx/dispel-3.png",
  ],
};

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function collectVfxFiles(node: unknown, out: Set<string>): void {
  if (typeof node === "string") {
    if (node.includes("/") && /\.(png|jpe?g)$/i.test(node)) out.add(node.replace(/^\.\//, ""));
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectVfxFiles(item, out);
    return;
  }
  if (node && typeof node === "object") {
    for (const val of Object.values(node as Record<string, unknown>)) collectVfxFiles(val, out);
  }
}

/** Load models, atlas VFX blocks and all referenced kit VFX images for a set of champions. */
export async function loadChampionVisuals(slugs: string[]): Promise<ChampionVisualAssets> {
  const models = new Map<string, HTMLImageElement>();
  const vfx = new Map<string, HTMLImageElement>();
  const vfxBlocks = new Map<string, Record<string, unknown>>();
  const unique = Array.from(new Set(slugs)).sort();
  await Promise.all(
    unique.map(async (slug) => {
      const model = (await loadImage(`/champions/${slug}/mini-25d-poses.png`)) ?? (await loadImage(`/champions/${slug}/mini-25d.png`));
      if (model) models.set(slug, model);
      let block: Record<string, unknown> = {};
      try {
        const res = await fetch(`/champions/${slug}/atlas.json`);
        if (res.ok) {
          const raw = (await res.json()) as Record<string, unknown>;
          const v = raw.vfx;
          if (v && typeof v === "object" && !Array.isArray(v)) block = v as Record<string, unknown>;
        }
      } catch {
        // Missing atlas → generic kit VFX still works.
      }
      vfxBlocks.set(slug, block);
      const rels = new Set<string>(CURATED_FILES[slug] ?? []);
      collectVfxFiles(block, rels);
      await Promise.all(
        [...rels].map(async (rel) => {
          const img = await loadImage(`/champions/${slug}/${rel}`);
          if (img) vfx.set(`${slug}/${rel}`, img);
        }),
      );
    }),
  );
  return { models, vfx, vfxBlocks };
}

export function buildFacingPaths(frames: MobaFrame[]): Array<Record<string, 1 | -1>> {
  const prevPos = new Map<string, { x: number; y: number }>();
  const facing: Record<string, 1 | -1> = {};
  const out: Array<Record<string, 1 | -1>> = [];
  for (const frame of frames) {
    for (const c of frame.champions) {
      if (!(c.id in facing)) facing[c.id] = c.team === "blue" ? 1 : -1;
      const prev = prevPos.get(c.id);
      if (prev && c.alive) {
        const dx = c.x - prev.x;
        const dist = Math.hypot(dx, c.y - prev.y);
        if (Math.abs(dx) > 0.035 && dist < 2.5) facing[c.id] = dx >= 0 ? 1 : -1;
      }
      prevPos.set(c.id, { x: c.x, y: c.y });
    }
    out.push({ ...facing });
  }
  return out;
}

function lowerBoundTime(events: MobaEvent[], t: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function eventsBetween(events: MobaEvent[], fromT: number, toT: number): MobaEvent[] {
  const start = lowerBoundTime(events, fromT);
  const out: MobaEvent[] = [];
  for (let i = start; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > toT + 1e-9) break;
    out.push(ev);
  }
  return out;
}

function wx(x: number): number {
  return x * PX;
}
function wy(y: number): number {
  return y * PX;
}
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
function easeOutCubic(v: number): number {
  const x = clamp01(v);
  return 1 - (1 - x) * (1 - x) * (1 - x);
}
function easeInQuad(v: number): number {
  const x = clamp01(v);
  return x * x;
}
function smoothStep(v: number): number {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function num(ev: MobaEvent, key: string, fallback = NaN): number {
  const v = ev[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function skillColor(team: MobaTeam, skill: string, support: boolean): { hex: string; rgb: string } {
  if (skill === "R") return { hex: GOLD, rgb: GOLD_RGB };
  if (support) return { hex: SUPPORT, rgb: SUPPORT_RGB };
  return { hex: TEAM_COLOR[team], rgb: TEAM_RGB[team] };
}

function isSupportAbility(ab: AbilityDef): boolean {
  const hasDamage = !!ab.damage && ab.damage !== "none";
  return !hasDamage && (!!ab.heal || !!ab.shield || ab.dispel !== undefined || !!ab.ally_ms_buff || !!ab.ally_dr || ab.global_ally === true);
}

// ---------------------------------------------------------------------------
// Low-level VFX sprite helpers
// ---------------------------------------------------------------------------

interface SpriteOpts {
  alpha?: number;
  rotation?: number;
  flipX?: boolean;
  nearest?: boolean;
}

type VfxSource = HTMLImageElement | HTMLCanvasElement;

function sourceW(img: VfxSource): number {
  return img instanceof HTMLCanvasElement ? img.width : img.naturalWidth;
}
function sourceH(img: VfxSource): number {
  return img instanceof HTMLCanvasElement ? img.height : img.naturalHeight;
}

function drawSprite(
  ctx: CanvasRenderingContext2D,
  img: VfxSource | undefined,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  anchorX: number,
  anchorY: number,
  x: number,
  y: number,
  scale: number,
  opts: SpriteOpts = {},
): boolean {
  if (!img || sourceW(img) === 0) return false;
  ctx.save();
  ctx.globalAlpha *= opts.alpha ?? 1;
  ctx.imageSmoothingEnabled = opts.nearest === true ? false : ctx.imageSmoothingEnabled;
  ctx.translate(x, y);
  if (opts.rotation) ctx.rotate(opts.rotation);
  if (opts.flipX) ctx.scale(-1, 1);
  ctx.drawImage(img, sx, sy, sw, sh, -anchorX * scale, -anchorY * scale, sw * scale, sh * scale);
  ctx.restore();
  return true;
}

const tintCache = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>();

/** Team-tinted copy of a white/greyscale smear while keeping its internal shading. */
function tintedSprite(assets: ChampionVisualAssets, key: string, color: string, strength = 0.62): HTMLCanvasElement | null {
  const img = assets.vfx.get(key);
  if (!img || typeof document === "undefined") return null;
  let byColor = tintCache.get(img);
  if (!byColor) {
    byColor = new Map();
    tintCache.set(img, byColor);
  }
  const cached = byColor.get(color);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const c = canvas.getContext("2d");
  if (!c) return null;
  c.drawImage(img, 0, 0);
  c.globalCompositeOperation = "source-atop";
  c.globalAlpha = strength;
  c.fillStyle = color;
  c.fillRect(0, 0, canvas.width, canvas.height);
  byColor.set(color, canvas);
  return canvas;
}

function spriteCenter(
  ctx: CanvasRenderingContext2D,
  assets: ChampionVisualAssets,
  slug: string,
  rel: string,
  x: number,
  y: number,
  scale: number,
  opts: SpriteOpts = {},
): boolean {
  const img = assets.vfx.get(`${slug}/${rel}`);
  if (!img) return false;
  return drawSprite(ctx, img, 0, 0, img.naturalWidth, img.naturalHeight, img.naturalWidth / 2, img.naturalHeight / 2, x, y, scale, opts);
}

function drawFramesSequence(
  ctx: CanvasRenderingContext2D,
  assets: ChampionVisualAssets,
  slug: string,
  prefix: string,
  suffix: string,
  age: number,
  frameDur: number,
  x: number,
  y: number,
  scale: number,
  opts: SpriteOpts = {},
): boolean {
  const idx = Math.max(0, Math.min(3, Math.floor(age / frameDur)));
  return spriteCenter(ctx, assets, slug, `${prefix}${idx}${suffix}`, x, y, scale, opts);
}

function drawStripFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | undefined,
  frames: number,
  cellW: number,
  cellH: number,
  anchorX: number,
  anchorY: number,
  age: number,
  duration: number,
  x: number,
  y: number,
  scale: number,
  opts: SpriteOpts = {},
): boolean {
  if (!img) return false;
  const idx = Math.max(0, Math.min(frames - 1, Math.floor((Math.max(0, age) / Math.max(0.01, duration)) * frames)));
  return drawSprite(ctx, img, idx * cellW, 0, cellW, cellH, anchorX, anchorY, x, y, scale, { ...opts, nearest: true });
}

interface CastInfo {
  ev: MobaEvent;
  slug: string;
  team: MobaTeam;
  skill: "Q" | "W" | "R";
  ab: AbilityDef | null;
  age: number;
  sx: number;
  sy: number;
  ax: number;
  ay: number;
  angle: number;
  aimDist: number;
  color: { hex: string; rgb: string };
  support: boolean;
}

export interface VisualContext {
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

function championAt(ctx: VisualContext, id: unknown, frame: MobaFrame = ctx.next): MobaChampionFrame | null {
  if (typeof id !== "string") return null;
  return frame.champions.find((c) => c.id === id) ?? ctx.prev.champions.find((c) => c.id === id) ?? null;
}

function castInfo(ctx: VisualContext, ev: MobaEvent): CastInfo | null {
  const caster = championAt(ctx, ev.unit_id);
  if (!caster) return null;
  const skill = ev.skill === "Q" || ev.skill === "W" || ev.skill === "R" ? ev.skill : null;
  if (!skill) return null;
  const ab = abilityForChampion(caster.champ, skill);
  const sxw = num(ev, "caster_x", caster.x);
  const syw = num(ev, "caster_y", caster.y);
  const axw = num(ev, "x", sxw + 2);
  const ayw = num(ev, "y", syw);
  const sx = wx(sxw);
  const sy = wy(syw);
  const ax = wx(axw);
  const ay = wy(ayw);
  const dx = ax - sx;
  const dy = ay - sy;
  const support = ab ? isSupportAbility(ab) : false;
  return {
    ev,
    slug: caster.champ,
    team: caster.team,
    skill,
    ab,
    age: ctx.time - ev.t,
    sx,
    sy,
    ax,
    ay,
    angle: Math.atan2(dy, dx),
    aimDist: Math.hypot(dx, dy),
    color: skillColor(caster.team, skill, support),
    support,
  };
}

// ---------------------------------------------------------------------------
// Ground VFX (telegraphs, cast shapes, impact rings)
// ---------------------------------------------------------------------------

function drawGlowRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: string,
  rgb: string,
  alpha: number,
  spin: number,
  lineWidth = 2.2,
  dashed = true,
): void {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (dashed) {
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = spin;
  }
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  const g = ctx.createRadialGradient(x, y, Math.max(0, rx * 0.25), x, y, Math.max(rx, ry));
  g.addColorStop(0, `rgba(${rgb},${(alpha * 0.2).toFixed(3)})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawGroundVfx(ctx: VisualContext): void {
  drawFightGroundFx(ctx as FightVisualContext);
}

// ---------------------------------------------------------------------------
// Foreground kit VFX
// ---------------------------------------------------------------------------

function drawProjectile(
  ctx: VisualContext,
  slug: string,
  rel: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
  age: number,
  travel: number,
  anchor: [number, number],
  scale: number,
  opts: { frame?: number; frames?: number; cellW?: number; cellH?: number; rotate?: boolean; alpha?: number; height?: number } = {},
): void {
  if (age < 0 || age > travel) return;
  const c = ctx.ctx;
  const img = ctx.assets.vfx.get(`${slug}/${rel}`);
  if (!img) return;
  const t = clamp01(age / travel);
  const x = lerp(start.x, end.x, t);
  const y = lerp(start.y, end.y, t) - (opts.height ?? 14);
  const ang = opts.rotate === true ? Math.atan2(end.y - start.y, end.x - start.x) : 0;
  if (opts.frame !== undefined && opts.frames && opts.cellW && opts.cellH) {
    drawSprite(c, img, opts.frame * opts.cellW, 0, opts.cellW, opts.cellH, anchor[0], anchor[1], x, y, scale, {
      rotation: ang,
      alpha: opts.alpha,
      nearest: true,
    });
  } else {
    drawSprite(c, img, 0, 0, img.naturalWidth, img.naturalHeight, anchor[0], anchor[1], x, y, scale, {
      rotation: ang,
      alpha: opts.alpha,
      nearest: true,
    });
  }
}

function drawImpactBurst(
  ctx: VisualContext,
  x: number,
  y: number,
  age: number,
  duration: number,
  color: { rgb: string },
  size = 26,
  rays = 7,
  seed = 1,
): void {
  if (age < 0 || age > duration) return;
  const c = ctx.ctx;
  const k = clamp01(age / duration);
  const fade = 1 - k;
  c.save();
  c.globalCompositeOperation = "lighter";
  c.translate(x, y);
  const rr = size * (0.35 + 0.65 * k);
  const grd = c.createRadialGradient(0, 0, 1, 0, 0, rr);
  grd.addColorStop(0, `rgba(255,255,255,${(0.5 * fade).toFixed(3)})`);
  grd.addColorStop(0.35, `rgba(${color.rgb},${(0.5 * fade).toFixed(3)})`);
  grd.addColorStop(1, `rgba(${color.rgb},0)`);
  c.fillStyle = grd;
  c.beginPath();
  c.arc(0, 0, rr, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = `rgba(${color.rgb},${(0.85 * fade).toFixed(3)})`;
  c.lineWidth = 2 * fade + 0.6;
  c.lineCap = "round";
  for (let i = 0; i < rays; i++) {
    const a = ((i + (seed % 5) * 0.37) / rays) * Math.PI * 2;
    const inner = rr * 0.35;
    const outer = rr * (0.9 + ((i * 7 + seed) % 3) * 0.14);
    c.beginPath();
    c.moveTo(Math.cos(a) * inner, Math.sin(a) * inner * 0.72);
    c.lineTo(Math.cos(a) * outer, Math.sin(a) * outer * 0.72);
    c.stroke();
  }
  c.restore();
}

function drawSlashArc(
  ctx: VisualContext,
  x: number,
  y: number,
  angle: number,
  age: number,
  duration: number,
  radius: number,
  color: { hex: string; rgb: string },
  arcDeg = 100,
): void {
  if (age < 0 || age > duration) return;
  const c = ctx.ctx;
  const k = clamp01(age / duration);
  const fade = 1 - k;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = fade * 0.9;
  const a0 = -((arcDeg * Math.PI) / 360);
  const a1 = (arcDeg * Math.PI) / 360;
  for (const [lw, colorStr] of [
    [8 * (1 - k * 0.5), `rgba(${color.rgb},0.45)`],
    [3.2 * (1 - k * 0.4), "rgba(255,255,255,0.9)"],
  ] as const) {
    c.strokeStyle = colorStr;
    c.lineWidth = lw;
    c.lineCap = "round";
    c.beginPath();
    c.ellipse(0, 0, radius * (0.72 + k * 0.36), radius * 0.55 * (0.72 + k * 0.36), 0, a0, a1);
    c.stroke();
  }
  c.restore();
}

function drawRhedanRecipe(ctx: VisualContext, info: CastInfo): boolean {
  const { ctx: c, assets, time } = ctx;
  const { age, skill, sx, sy, ax, ay, angle, team, support, color } = info;
  void time;
  const dir = Math.cos(angle) >= 0 ? 1 : -1;
  if (skill === "Q") {
    if (age < 0 && age > 0.42) return true;
    if (age >= 0 && age <= 0.42) {
      const f = 3 + Math.min(4, Math.floor(age / 0.062));
      const rel = `vfx/melee-tide-cleave-smear-${f}.png`;
      const img = assets.vfx.get(`rhedan/${rel}`);
      const tinted = tintedSprite(assets, `rhedan/${rel}`, TEAM_COLOR[team]);
      if (img) {
        const use = tinted ?? img;
        const w = sourceW(use);
        const h = sourceH(use);
        const px = sx + Math.cos(angle) * (8 + age * 22);
        const py = sy - 7 + Math.sin(angle) * 3;
        drawSprite(c, use, 0, 0, w, h, w / 2, h * 0.78, px, py, VFX_SCALE * 0.92, {
          flipX: dir < 0,
          nearest: true,
          alpha: Math.max(0, Math.min(0.88, 1.12 - age * 1.35)),
        });
      }
    }
    // sparks + dust at the contact point
    const contactX = sx + Math.cos(angle) * Math.max(34, Math.min(84, info.aimDist || 58));
    const contactY = sy + Math.sin(angle) * 10 - 6;
    const sparks = assets.vfx.get("rhedan/vfx/melee-sparks-strip.png");
    drawStripFrame(c, sparks, 4, 40, 28, 20, 14, age - 0.06, 0.26, contactX, contactY, VFX_SCALE, { alpha: age > 0.06 ? 1 : 0, nearest: true });
    return true;
  }
  if (skill === "W") {
    const imgRel = dir >= 0 ? "vfx/hook-right.png" : "vfx/hook-left.png";
    const img = assets.vfx.get(`rhedan/${imgRel}`);
    const travel = 0.22;
    if (age >= 0 && age <= travel && img) {
      const t = age / travel;
      const px = lerp(sx, ax, t);
      const py = lerp(sy, ay, t) - 12;
      // chain line
      c.save();
      c.strokeStyle = "rgba(183,197,214,0.5)";
      c.lineWidth = 1.4;
      c.setLineDash([4, 3]);
      c.beginPath();
      c.moveTo(sx, sy - 10);
      c.lineTo(px, py);
      c.stroke();
      c.restore();
      drawSprite(c, img, 0, 0, img.naturalWidth, img.naturalHeight, img.naturalWidth / 2, img.naturalHeight / 2, px, py, VFX_SCALE * 1.7, {
        rotation: angle,
        nearest: true,
      });
    }
    const sparks = assets.vfx.get("rhedan/vfx/melee-sparks-strip.png");
    drawStripFrame(c, sparks, 4, 40, 28, 20, 14, age - travel, 0.24, ax, ay - 6, VFX_SCALE, { alpha: age >= travel ? 1 : 0, nearest: true });
    void color;
    return true;
  }
  if (skill === "R") {
    if (age >= 0 && age <= 0.44) {
      const idx = Math.min(3, Math.floor(age / 0.085));
      const rel = `vfx/melee-keelbreak-smear-${4 + idx}.png`;
      const img = assets.vfx.get(`rhedan/${rel}`);
      const tinted = tintedSprite(assets, `rhedan/${rel}`, TEAM_COLOR[team]);
      if (img) {
        const use = tinted ?? img;
        const w = sourceW(use);
        const h = sourceH(use);
        const px = sx + Math.cos(angle) * (10 + age * 48);
        const py = sy - 10 + Math.sin(angle) * 3;
        drawSprite(c, use, 0, 0, w, h, w / 2, h * 0.8, px, py, VFX_SCALE * 1.08, {
          flipX: dir < 0,
          nearest: true,
          alpha: Math.max(0, Math.min(0.92, 1.22 - age * 1.2)),
        });
      }
    }
    const dust = assets.vfx.get("rhedan/vfx/melee-dust-strip.png");
    drawStripFrame(c, dust, 7, 40, 28, 20, 22, age - 0.08, 0.42, ax, ay, VFX_SCALE * 1.1, { alpha: age >= 0.08 ? 0.95 : 0, nearest: true });
    const sparks = assets.vfx.get("rhedan/vfx/melee-sparks-strip.png");
    drawStripFrame(c, sparks, 4, 40, 28, 20, 14, age - 0.06, 0.28, ax, ay - 8, VFX_SCALE * 1.1, { alpha: age >= 0.06 ? 1 : 0, nearest: true });
    return true;
  }
  void support;
  return false;
}

function drawHuntressRecipe(ctx: VisualContext, info: CastInfo): boolean {
  const { ctx: c, assets } = ctx;
  const { age, skill, sx, sy, ax, ay, angle, team, ab } = info;
  const start = { x: sx, y: sy };
  const end = { x: ax, y: ay };
  if (skill === "Q") {
    const imgRel = `vfx/projectile-skill-${team}.png`;
    const travel = 0.18;
    drawProjectile(ctx, "huntress", imgRel, start, end, age, travel, [2, 4], VFX_SCALE * 1.15, { rotate: true, height: 16 });
    if (age >= travel) {
      const impact = assets.vfx.get(`huntress/vfx/impact-${team}.png`);
      drawStripFrame(c, impact, 5, 12, 14, 6, 7, age - travel, 0.28, ax, ay - 14, VFX_SCALE * 1.4, { nearest: true });
    }
    return true;
  }
  if (skill === "W") {
    // Switchback dash: quick afterimages at both ends are handled by model ghosts; add ring at end.
    if (age >= 0 && age <= 0.35) {
      const dashLen = Math.max(46, Math.min(126, info.aimDist || 80));
      const ex = sx + Math.cos(angle) * dashLen;
      const ey = sy + Math.sin(angle) * dashLen;
      drawSlashArc(ctx, ex, ey, angle, age, 0.32, 20, info.color, 140);
    }
    return true;
  }
  if (skill === "R") {
    const range = Math.max(3.5, ab?.range ?? 7) * PX;
    const travel = 0.2;
    if (age >= 0 && age <= travel) {
      for (const fan of [-0.22, 0, 0.22]) {
        const a = angle + fan;
        const ex = sx + Math.cos(a) * range;
        const ey = sy + Math.sin(a) * range;
        drawProjectile(ctx, "huntress", `vfx/projectile-skill-${team}.png`, { x: sx, y: sy }, { x: ex, y: ey }, age, travel, [2, 4], VFX_SCALE * 1.3, {
          rotate: true,
          height: 18,
        });
      }
    }
    if (age >= travel * 0.7) {
      const pin = assets.vfx.get("huntress/vfx/pin-ring.png");
      const ringAge = age - travel * 0.7;
      drawStripFrame(c, pin, 4, 24, 24, 12, 12, ringAge, 0.34, ax, ay - 8, VFX_SCALE * 1.55, { nearest: true });
      drawImpactBurst(ctx, ax, ay - 8, ringAge, 0.38, info.color, 34, 9, 7);
    }
    return true;
  }
  void c;
  return false;
}

function drawHelvarRecipe(ctx: VisualContext, info: CastInfo): boolean {
  const { ctx: c, assets } = ctx;
  const { age, skill, sx, sy, ax, ay, angle, team } = info;
  const dir = Math.cos(angle) >= 0 ? "right" : "left";
  const start = { x: sx, y: sy };
  const end = { x: ax, y: ay };
  if (skill === "Q") {
    const travel = 0.17;
    const img = assets.vfx.get(`helvar/vfx/stoneverse-${dir}-${team}.png`);
    if (age >= 0 && age <= travel && img) {
      const t = age / travel;
      const px = lerp(sx, ax, t);
      const py = lerp(sy, ay, t) - 16;
      const frame = Math.floor(age / 0.07) % 2;
      drawSprite(c, img, frame * 17, 0, 17, 8, 15, 4, px, py, VFX_SCALE * 1.45, {
        rotation: angle,
        nearest: true,
      });
    }
    if (age >= travel) {
      const splinter = assets.vfx.get("helvar/vfx/q-stoneverse.png");
      drawStripFrame(c, splinter, 5, 32, 24, 24, 12, age - travel, 0.3, ax, ay - 12, VFX_SCALE * 1.25, { nearest: true });
    }
    return true;
  }
  if (skill === "W") {
    const fissure = assets.vfx.get("helvar/vfx/w-faultline.png");
    drawStripFrame(c, fissure, 6, 96, 32, 2, 16, age, 0.48, sx, sy - 3, 1.25, { rotation: angle, nearest: true });
    void start;
    void end;
    return true;
  }
  if (skill === "R") {
    const cliff = assets.vfx.get("helvar/vfx/r-cliffwake.png");
    drawStripFrame(c, cliff, 6, 64, 64, 32, 60, age, 0.54, ax, ay + 8, VFX_SCALE * 1.35, { nearest: true });
    if (age >= 0.14) drawImpactBurst(ctx, ax, ay - 6, age - 0.14, 0.4, info.color, 42, 10, 3);
    return true;
  }
  void c;
  return false;
}

function drawYsolRecipe(ctx: VisualContext, info: CastInfo): boolean {
  const { ctx: c, assets, next } = ctx;
  const { age, skill, sx, sy, ax, ay, angle, team, ab } = info;
  const start = { x: sx, y: sy };
  const end = { x: ax, y: ay };
  if (skill === "Q") {
    drawProjectile(ctx, "ysol", `vfx/ember-note-${team}.png`, start, end, age, 0.16, [3.5, 3.5], VFX_SCALE * 1.8, { rotate: true, height: 16 });
    // ringing bell pulse around the caster
    drawGlowRing(c, sx, sy - 8, 26 + age * 28, 12 + age * 12, info.color.hex, info.color.rgb, Math.max(0, 0.7 - age), age * 80, 2, true);
    return true;
  }
  if (skill === "W") {
    drawFramesSequence(c, assets, "ysol", "vfx/mend-ring-", ".png", age, 0.11, ax, ay - 12, VFX_SCALE * 1.35, {
      nearest: true,
      alpha: Math.min(1, 1.6 - age * 1.4),
    });
    // rising embers
    for (let i = 0; i < 4; i++) {
      const p = clamp01((age + i * 0.09) / 0.55);
      c.save();
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = (1 - p) * 0.8;
      c.fillStyle = "#ffe1a1";
      c.beginPath();
      c.arc(ax + Math.sin(i * 2.3 + age * 5) * 15, ay - 6 - p * 26, 2.2 - p * 0.7, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    return true;
  }
  if (skill === "R") {
    drawFramesSequence(c, assets, "ysol", "vfx/dispel-", ".png", age, 0.09, sx, sy - 16, VFX_SCALE * 1.3, {
      nearest: true,
      alpha: Math.min(1, 1.6 - age * 1.2),
    });
    // Global ally rings: the r next frame still contains living allies.
    if (age < 0.6) {
      for (const ally of next.champions) {
        if (!ally.alive || ally.team !== team) continue;
        drawGlowRing(c, wx(ally.x), wy(ally.y) - 6, 19 + age * 18, 9 + age * 8, info.color.hex, info.color.rgb, Math.max(0, 0.55 - age * 0.8), age * 60, 1.9, true);
      }
    }
    return true;
  }
  void ab;
  void angle;
  void end;
  return false;
}

/** Generic kit VFX (core projectile/streak/impact) that keeps every champion readable. */
function drawMottRecipe(ctx: VisualContext, info: CastInfo): boolean {
  const { ctx: c, assets } = ctx;
  const { age, skill, sx, sy, ax, ay, angle, color } = info;
  void assets;
  if (skill === "Q") {
    // Pounce streak with dark-violet slashes and a small dust / shadow ring at landing.
    if (age >= 0 && age <= 0.35) {
      const k = clamp01(age / 0.3);
      const ex = lerp(sx, sx + Math.cos(angle) * Math.max(52, Math.min(110, info.aimDist)), k);
      const ey = lerp(sy, sy + Math.sin(angle) * Math.max(52, Math.min(110, info.aimDist)), k);
      drawImpactBurst(ctx, ex, ey - 8, age, 0.36, { rgb: color.rgb }, 24, 6, 13);
      drawSlashArc(ctx, ex, ey - 8, angle, age, 0.3, 20, { hex: "#c8a7ff", rgb: "200,167,255" }, 150);
      c.save();
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = (1 - k) * 0.5;
      c.strokeStyle = "rgba(190,158,255,0.8)";
      c.lineWidth = 2;
      c.setLineDash([8, 5]);
      c.beginPath();
      c.moveTo(sx, sy - 12);
      c.lineTo(ex, ey - 12);
      c.stroke();
      c.restore();
    }
    return true;
  }
  if (skill === "W") {
    // Triple rake around the target point.
    for (let i = 0; i < 3; i++) {
      drawSlashArc(ctx, ax + (i - 1) * 6, ay - 10 + (i - 1) * 3, angle + (i - 1) * 0.45, age - i * 0.05, 0.32, 26 - i * 3, { hex: "#caa8ff", rgb: "202,168,255" }, 88);
    }
    drawImpactBurst(ctx, ax, ay - 8, age, 0.36, { rgb: color.rgb }, 28, 7, 17);
    return true;
  }
  if (skill === "R") {
    // Lights Out: wide dark-violet burst + crossing afterimage slashes.
    drawGlowRing(c, ax, ay - 8, 22 + age * 46, 12 + age * 24, "#ba9cff", "186,156,255", Math.max(0, 0.75 - age * 1.05), age * 90, 2.2, true);
    for (let i = 0; i < 4; i++) {
      drawSlashArc(ctx, ax, ay - 10, angle + i * 0.78, age - i * 0.035, 0.4, 32, { hex: "#d6c0ff", rgb: "214,192,255" }, 120);
    }
    drawImpactBurst(ctx, ax, ay - 8, age, 0.44, { rgb: color.rgb }, 34, 9, 21);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Generic authored-atlas recipe renderer (remaining 25 champions)
// ---------------------------------------------------------------------------

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function asStrArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
function entryOf(ctx: VisualContext, slug: string, key: string): Record<string, unknown> | null {
  const block = ctx.assets.vfxBlocks.get(slug);
  if (!block) return null;
  return asObj(block[key]);
}
function entryVariantFiles(entry: Record<string, unknown>): string[] {
  if (typeof entry.file === "string") return [entry.file];
  const files = entry.files;
  if (!Array.isArray(files)) return [];
  return files
    .map((item) => (typeof item === "string" ? item : asObj(item)?.file))
    .filter((x): x is string => typeof x === "string");
}
function entryFrameObjects(entry: Record<string, unknown>): Array<{ file: string; frame: number; offX: number; offY: number }> {
  const files = entry.files;
  if (!Array.isArray(files)) return [];
  const out: Array<{ file: string; frame: number; offX: number; offY: number }> = [];
  for (let i = 0; i < files.length; i++) {
    const item = asObj(files[i]);
    if (!item || typeof item.file !== "string") continue;
    const off = asArrayPair(item.offset_from_anchor);
    out.push({ file: item.file, frame: typeof item.frame === "number" ? item.frame : i, offX: off?.[0] ?? 0, offY: off?.[1] ?? 0 });
  }
  out.sort((a, b) => a.frame - b.frame);
  return out;
}
function asArrayPair(v: unknown): [number, number] | null {
  return Array.isArray(v) && v.length >= 2 && typeof v[0] === "number" && typeof v[1] === "number"
    ? [v[0], v[1]]
    : null;
}
function pickTeamFacingFile(files: string[], team: MobaTeam, facing: "left" | "right"): string | null {
  if (files.length === 0) return null;
  let best = files[0]!;
  let bestScore = -Infinity;
  for (const f of files) {
    const low = f.toLowerCase();
    let score = 0;
    if (low.includes(team)) score += 2;
    if (low.includes(facing)) score += 2;
    if ((low.includes("blue") || low.includes("red")) && !low.includes(team)) score -= 1;
    if ((low.includes("left") || low.includes("right")) && !low.includes(facing)) score -= 1;
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}
function relId(ctx: VisualContext, slug: string, rel: string): string | null {
  const key = `${slug}/${rel.replace(/^\.\//, "")}`;
  return ctx.assets.vfx.has(key) ? key : null;
}

/** Resolve a simple atlas sprite entry (single file, numbered frames, or a strip cell). */
function drawAtlasKeyedSprite(
  ctx: VisualContext,
  slug: string,
  keyName: string,
  team: MobaTeam,
  facing: "left" | "right",
  age: number,
  x: number,
  y: number,
  scale: number,
  rotation = 0,
  alpha = 1,
): boolean {
  const entry = entryOf(ctx, slug, keyName);
  if (!entry) return false;
  if (typeof entry.procedural === "string" && !entry.file && !entry.files) return false;
  const c = ctx.ctx;
  const frameObjs = entryFrameObjects(entry);
  if (frameObjs.length > 1) {
    const duration = (typeof entry.duration_ms === "number" ? entry.duration_ms : 320) / 1000;
    const idx = Math.max(0, Math.min(frameObjs.length - 1, Math.floor((algebraicAge(age) / Math.max(0.05, duration)) * frameObjs.length)));
    const fo = frameObjs[idx]!;
    const img = ctx.assets.vfx.get(relId(ctx, slug, fo.file) ?? "");
    if (!img) return false;
    return drawSprite(c, img, 0, 0, img.naturalWidth, img.naturalHeight, img.naturalWidth / 2, img.naturalHeight / 2, x + fo.offX * 0.8, y + fo.offY * 0.8, scale, {
      alpha,
      rotation,
      flipX: facing === "left" && !fo.file.includes("left") && !fo.file.includes("blue") && !fo.file.includes("red"),
      nearest: true,
    });
  }
  const files = entryVariantFiles(entry);
  if (files.length === 0) return false;
  const chosen = pickTeamFacingFile(files, team, facing) ?? files[0]!;
  const img = ctx.assets.vfx.get(relId(ctx, slug, chosen) ?? "");
  if (!img) return false;
  const cell = asArrayPair(entry.cell);
  const frames = typeof entry.frames === "number" && entry.frames > 0 ? entry.frames : 1;
  const duration = (typeof entry.duration_ms === "number" ? entry.duration_ms : 300) / 1000;
  if (cell && frames > 1) {
    const idx = Math.max(0, Math.min(frames - 1, Math.floor((algebraicAge(age) / Math.max(0.05, duration)) * frames)));
    const anchor = asArrayPair(entry.anchor) ?? [cell[0] / 2, cell[1] / 2];
    return drawSprite(c, img, idx * cell[0], 0, cell[0], cell[1], anchor[0], anchor[1], x, y, scale, {
      alpha,
      rotation,
      nearest: true,
    });
  }
  const rect = Array.isArray(entry.rect) ? (entry.rect as [number, number, number, number]) : null;
  if (rect && rect.length === 4) {
    const anchor = asArrayPair(entry.anchor) ?? [rect[2] / 2, rect[3] / 2];
    return drawSprite(c, img, rect[0], rect[1], rect[2], rect[3], anchor[0], anchor[1], x, y, scale, {
      alpha,
      rotation,
      nearest: true,
    });
  }
  return drawSprite(c, img, 0, 0, img.naturalWidth, img.naturalHeight, img.naturalWidth / 2, img.naturalHeight / 2, x, y, scale, {
    alpha,
    rotation,
    nearest: true,
  });
}

function algebraicAge(age: number): number {
  return Math.max(0, age);
}

function drawAtlasProjectileRecipe(ctx: VisualContext, info: CastInfo, keyName: string): boolean {
  const entry = entryOf(ctx, info.slug, keyName);
  if (!entry) return false;
  const c = ctx.ctx;
  const files = entryVariantFiles(entry);
  const travel = 0.2;
  if (info.age < 0 || info.age > travel) return false;
  if (files.length === 0) return false;
  const frameObjs = entryFrameObjects(entry);
  let img: HTMLImageElement | undefined;
  let chosen = files[0]!;
  if (frameObjs.length > 1) {
    const idx = Math.min(frameObjs.length - 1, Math.floor((info.age / travel) * frameObjs.length));
    chosen = frameObjs[idx]!.file;
    img = ctx.assets.vfx.get(relId(ctx, info.slug, chosen) ?? "");
  } else {
    const facing = Math.cos(info.angle) >= 0 ? "right" : "left";
    chosen = pickTeamFacingFile(files, info.team, facing) ?? files[0]!;
    img = ctx.assets.vfx.get(relId(ctx, info.slug, chosen) ?? "");
  }
  if (!img) return false;
  const t = clamp01(info.age / travel);
  const x = lerp(info.sx, info.ax, t);
  const y = lerp(info.sy, info.ay, t) - 14;
  const facing = Math.cos(info.angle) >= 0 ? "right" : "left";
  const pointsLeft = chosen.toLowerCase().includes("left");
  const rotation = info.angle + (pointsLeft ? Math.PI : 0);
  const cell = asArrayPair(entry.cell);
  const frames = typeof entry.frames === "number" && entry.frames > 0 ? entry.frames : 1;
  const duration = (typeof entry.duration_ms === "number" ? entry.duration_ms : 240) / 1000;
  if (cell && frames > 1) {
    const idx = Math.max(0, Math.min(frames - 1, Math.floor((info.age / Math.max(0.05, duration)) * frames)));
    const anchor = asArrayPair(entry.anchor) ?? [cell[0] / 2, cell[1] / 2];
    return drawSprite(c, img, idx * cell[0], 0, cell[0], cell[1], anchor[0], anchor[1], x, y, VFX_SCALE * 1.15, {
      rotation,
      nearest: true,
    });
  }
  const rect = Array.isArray(entry.rect) ? (entry.rect as [number, number, number, number]) : null;
  if (rect && rect.length === 4) {
    const anchor = asArrayPair(entry.anchor) ?? [rect[2] / 2, rect[3] / 2];
    return drawSprite(c, img, rect[0], rect[1], rect[2], rect[3], anchor[0], anchor[1], x, y, VFX_SCALE * 1.15, {
      rotation,
      nearest: true,
    });
  }
  void facing;
  return drawSprite(c, img, 0, 0, img.naturalWidth, img.naturalHeight, img.naturalWidth / 2, img.naturalHeight / 2, x, y, VFX_SCALE * 1.15, {
    rotation,
    nearest: true,
  });
}

function drawAtlasRecipe(ctx: VisualContext, info: CastInfo, recipe: AuthoredSkillVfx): void {
  const c = ctx.ctx;
  const { age, skill, sx, sy, ax, ay, angle, team, slug, ab } = info;
  const shape = ab?.shape ?? "line";
  const facing = Math.cos(angle) >= 0 ? "right" : "left";
  const dir = facing === "right" ? 1 : -1;
  // 1) Smear frame sequence on melee casts.
  if (recipe.smear) {
    const entry = entryOf(ctx, slug, recipe.smear);
    const frames = entry ? entryFrameObjects(entry) : [];
    if (entry && frames.length > 0 && age >= 0 && age <= 0.42) {
      const dur = 0.36;
      const idx = Math.min(frames.length - 1, Math.floor((age / dur) * frames.length));
      const fo = frames[idx]!;
      const img = ctx.assets.vfx.get(relId(ctx, slug, fo.file) ?? "");
      const tinted = tintedSprite(ctx.assets, `${slug}/${fo.file}`, TEAM_COLOR[team], 0.45);
      const use = tinted ?? img;
      if (use) {
        const w = sourceW(use);
        const h = sourceH(use);
        const px = sx + Math.cos(angle) * (8 + age * 20) + fo.offX * 0.8;
        const py = sy - 8 + Math.sin(angle) * 3 + fo.offY * 0.8;
        drawSprite(c, use, 0, 0, w, h, w / 2, h * 0.82, px, py, VFX_SCALE * 0.9, {
          flipX: dir < 0,
          nearest: true,
          alpha: Math.max(0, Math.min(0.9, 1.12 - age * 1.4)),
        });
      }
    }
  }
  // 2) Projectile core.
  if (recipe.projectile) {
    drawAtlasProjectileRecipe(ctx, info, recipe.projectile);
  }
  // 3) Impact effects at the aim/target point after arrival.
  if (recipe.impact && recipe.impact.length > 0) {
    const hitAge = age - 0.12;
    if (hitAge >= 0 && hitAge <= 0.6) {
      for (const keyName of recipe.impact) {
        drawAtlasKeyedSprite(ctx, slug, keyName, team, facing, hitAge, ax, ay - 9, VFX_SCALE, 0, Math.min(1, 1.2 - hitAge));
      }
    }
  }
  // 4) Ground / ring asset if the atlas provides real bitmap(s); procedural keys fall back to the generic shape pass.
  if (recipe.groundFx) {
    const groundAge = age;
    if (groundAge >= 0 && groundAge <= 0.7) {
      const gx = shape === "self" || shape === "circle_self" || shape === "circle_ally" ? (shape === "circle_ally" ? ax : sx) : ax;
      const gy = shape === "self" || shape === "circle_self" || shape === "circle_ally" ? (shape === "circle_ally" ? ay : sy) : ay;
      drawAtlasKeyedSprite(ctx, slug, recipe.groundFx, team, facing, groundAge, gx, gy - 5, VFX_SCALE * 1.05, 0, Math.min(1, 1.15 - groundAge * 0.8));
    }
  }
  void skill;
}

export function drawForegroundVfx(ctx: VisualContext): void {
  // 1) Procedural ability layer: casts, shapes, beams, waves, lobs, dash trails & support pulses
  // for every one of the 30 kits (all layered under the authored atlas sprites below).
  drawFightForegroundAbilityFx(ctx as FightVisualContext);

  // 2) Authored atlas cast recipes (curated five + generic atlas keys for the rest).
  const recent = eventsBetween(ctx.events, ctx.time - 1.0, ctx.time);
  for (const ev of recent) {
    if (ev.type !== "ability_cast") continue;
    const info = castInfo(ctx, ev);
    if (!info) continue;
    if (info.age < 0 || info.age > 0.86) continue;
    const slug = info.slug;
    if (slug === "rhedan") drawRhedanRecipe(ctx, info);
    else if (slug === "huntress") drawHuntressRecipe(ctx, info);
    else if (slug === "helvar") drawHelvarRecipe(ctx, info);
    else if (slug === "ysol") drawYsolRecipe(ctx, info);
    else if (slug === "mott") drawMottRecipe(ctx, info);
    else {
      const recipe = AUTHORED_SKILL_VFX[slug]?.[info.skill];
      if (recipe) drawAtlasRecipe(ctx, info, recipe);
    }
  }

  // 3) Basic attacks, hit flashes, CC auras/tags, combo cues, damage numbers, kill bursts,
  // level-ups, respawns, objective destruction and ultimate callouts.
  drawFightImpactsFx(ctx as FightVisualContext);
}

// ---------------------------------------------------------------------------
// Champion models + procedural animation + overlays
// ---------------------------------------------------------------------------

function worldFromInterp(prev: MobaChampionFrame, next: MobaChampionFrame, alpha: number): { x: number; y: number } {
  return { x: prev.x + (next.x - prev.x) * alpha, y: prev.y + (next.y - prev.y) * alpha };
}

function latestFor(list: MobaEvent[], type: string, check: (ev: MobaEvent) => boolean): MobaEvent | null {
  let best: MobaEvent | null = null;
  for (let i = 0; i < list.length; i++) {
    const ev = list[i]!;
    if (ev.type !== type || !check(ev)) continue;
    if (!best || ev.t > best.t) best = ev;
  }
  return best;
}

function eventDirSign(ev: MobaEvent, fallback: 1 | -1, casterKey = "caster_x", aimXKey = "x"): 1 | -1 {
  const sx = num(ev, casterKey, NaN);
  const ax = num(ev, aimXKey, NaN);
  if (Number.isFinite(sx) && Number.isFinite(ax) && Math.abs(ax - sx) > 0.05) return ax >= sx ? 1 : -1;
  return fallback;
}

function skillOfEvent(ev: MobaEvent): "Q" | "W" | "R" | null {
  return ev.skill === "Q" || ev.skill === "W" || ev.skill === "R" ? ev.skill : null;
}

function eventShape(ev: MobaEvent): string {
  if (typeof ev.shape === "string") return ev.shape;
  const skill = skillOfEvent(ev);
  if (!skill) return "";
  const slug = typeof ev.champ === "string" ? ev.champ : "";
  return abilityForChampion(slug, skill)?.shape ?? "";
}

function castIsSupport(ev: MobaEvent): boolean {
  const skill = skillOfEvent(ev);
  if (!skill) return false;
  const slug = typeof ev.champ === "string" ? ev.champ : "";
  const ab = abilityForChampion(slug, skill);
  return ab ? isSupportAbility(ab) : false;
}

/** Recall channel progress (rule: 4s recall). Scans backward from `time` for this unit. */
function findRecallProgress(events: MobaEvent[], time: number, id: string): number {
  let i = fxLowerBoundTime(events, time);
  if (i >= events.length || events[i]!.t > time + 1e-9) i -= 1;
  for (; i >= 0; i--) {
    const ev = events[i]!;
    if (ev.t < time - 5.5) break;
    if (ev.unit_id !== id) continue;
    if (ev.type === "recall_start") return clamp01((time - ev.t) / 4);
    if (ev.type === "recall_complete" || ev.type === "recall_interrupted") return 0;
  }
  return 0;
}

/** Most recent death event for a champion (used for the respawn timer arc). */
function findVictimKill(events: MobaEvent[], time: number, id: string): MobaEvent | null {
  let i = fxLowerBoundTime(events, time);
  if (i >= events.length || events[i]!.t > time + 1e-9) i -= 1;
  for (; i >= 0; i--) {
    const ev = events[i]!;
    if (ev.t < time - 44) break;
    if (ev.type === "champion_killed" && ev.victim_id === id) return ev;
  }
  return null;
}

// Tinted pose-strip silhouettes (cached per image + colour) for outlines, rim
// light, hit flashes, release smears and dash afterimages.
const modelTintCache = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>();
function tintedModelStrip(model: HTMLImageElement, color: string): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  let byColor = modelTintCache.get(model);
  if (!byColor) {
    byColor = new Map();
    modelTintCache.set(model, byColor);
  }
  const hit = byColor.get(color);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = model.naturalWidth;
  canvas.height = model.naturalHeight;
  const tc = canvas.getContext("2d");
  if (!tc) return null;
  tc.drawImage(model, 0, 0);
  tc.globalCompositeOperation = "source-in";
  tc.fillStyle = color;
  tc.fillRect(0, 0, canvas.width, canvas.height);
  byColor.set(color, canvas);
  return canvas;
}

function drawBaseRing(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  team: MobaTeam,
  alive: boolean,
  recall: boolean,
  time: number,
  hover = false,
  subtle = false,
): void {
  const color = alive ? TEAM_COLOR[team] : "#6c7687";
  const rgb = alive ? TEAM_RGB[team] : "108,118,135";
  c.save();
  if (subtle) {
    // Clean Teamfight Manager 2 / LoL grounding: soft contact shadow + thin semi-transparent team ring.
    c.fillStyle = "rgba(0,0,0,0.44)";
    c.beginPath();
    c.ellipse(cx, cy + 6, hover ? 10.2 : 12.2, hover ? 4.2 : 5.0, 0, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = alive ? 0.55 : 0.35;
    c.strokeStyle = color;
    c.lineWidth = alive ? 1.1 : 0.9;
    c.beginPath();
    c.ellipse(cx, cy + 6, 12.4, 5.1, 0, 0, Math.PI * 2);
    c.stroke();
  } else {
    // Soft team ground halo.
    const haloR = hover ? 15 : 18;
    const glow = c.createRadialGradient(cx, cy + 6, 2, cx, cy + 6, haloR);
    glow.addColorStop(0, `rgba(${rgb},${alive ? 0.3 : 0.1})`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = glow;
    c.beginPath();
    c.ellipse(cx, cy + 6, haloR, haloR * 0.5, 0, 0, Math.PI * 2);
    c.fill();
    // Contact shadow (smaller for hovering casters).
    c.fillStyle = "rgba(0,0,0,0.48)";
    c.beginPath();
    c.ellipse(cx, cy + 6, hover ? 10.5 : 12.5, hover ? 4.4 : 5.2, 0, 0, Math.PI * 2);
    c.fill();
    // Crisp team ring with dark grounding under-stroke.
    c.strokeStyle = "rgba(4,7,12,0.75)";
    c.lineWidth = alive ? 3.9 : 2.6;
    c.globalAlpha = 0.68;
    c.beginPath();
    c.ellipse(cx, cy + 6, 12.5, 5.2, 0, 0, Math.PI * 2);
    c.stroke();
    c.globalAlpha = alive ? 0.95 : 0.5;
    c.strokeStyle = color;
    c.lineWidth = alive ? 2 : 1.3;
    c.beginPath();
    c.ellipse(cx, cy + 6, 12.5, 5.2, 0, 0, Math.PI * 2);
    c.stroke();
    // Slow orbiting arc segment.
    if (alive) {
      const a0 = time * 0.6 + (team === "blue" ? 0 : Math.PI);
      c.globalAlpha = 0.72;
      c.strokeStyle = TEAM_COLOR[team];
      c.lineWidth = 1.4;
      c.lineCap = "round";
      c.beginPath();
      c.ellipse(cx, cy + 6, 14.7, 6.1, 0, a0, a0 + 0.95);
      c.stroke();
    }
  }
  if (recall) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
    c.globalAlpha = 0.65 + pulse * 0.3;
    c.strokeStyle = GOLD;
    c.lineWidth = 2.1;
    c.setLineDash([5, 4]);
    c.lineDashOffset = time * 28;
    c.beginPath();
    c.ellipse(cx, cy + 6, 18 + pulse * 2.5, 8.5 + pulse * 1.8, 0, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
  }
  c.restore();
}

export interface ChampionVisualRunner {
  drawChampion(id: string, occluded?: boolean, overridePos?: { x: number; y: number }): void;
}

export function createChampionVisualRunner(ctx: VisualContext, opts?: { skipOverlays?: boolean }): ChampionVisualRunner {
  const skipOverlays = opts?.skipOverlays === true;
  const { ctx: c, assets, time, prev, next, alpha, events, facingPaths, idx } = ctx;
  const recent = eventsBetween(events, time - 1.7, time);
  const upcoming = eventsBetween(events, time, time + 0.68);
  const prevById = new Map(prev.champions.map((ch) => [ch.id, ch]));
  const nextById = new Map(next.champions.map((ch) => [ch.id, ch]));
  const facingPath = facingPaths[idx] ?? {};
  const stacker = new OverlayStacker();

  const drawGhost = (
    tint: HTMLCanvasElement | null,
    model: HTMLImageElement,
    poseIndex: number,
    gx: number,
    gy: number,
    ghostAlpha: number,
    facing: 1 | -1,
    sx = 1,
    sy = 1,
    additive = false,
  ): void => {
    if (!tint || ghostAlpha <= 0.015) return;
    const cellW = Math.floor(model.naturalWidth / 4);
    const cellH = model.naturalHeight;
    const size = 32 * ART;
    c.save();
    c.globalAlpha *= ghostAlpha;
    if (additive) c.globalCompositeOperation = "lighter";
    c.translate(gx, gy + 1);
    c.translate(0, 4 * ART);
    c.scale(facing * sx, sy);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(tint, poseIndex * cellW, 0, cellW, cellH, -size / 2, -size, size, size);
    c.restore();
  };

  return {
    drawChampion(id: string, occluded = false, overridePos?: { x: number; y: number }): void {
      const ch = nextById.get(id);
      if (!ch) return;
      const p = prevById.get(id) ?? ch;
      const pos = overridePos ?? worldFromInterp(p, ch, alpha);
      const cx = wx(pos.x);
      const cy = wy(pos.y);
      const phase = ch.id.length * 1.91 + (ch.team === "blue" ? 0.4 : 2.3);
      const baseFacing = facingPath[ch.id] ?? (ch.team === "blue" ? 1 : -1);
      const model = assets.models.get(ch.champ);
      const teamColor = TEAM_COLOR[ch.team];
      const prof = champProfile(ch.champ);

      // Event-timed reads: look-ahead for wind-up, exact tick for release, recent window for recovery.
      const cast = latestFor(recent, "ability_cast", (ev) => ev.unit_id === ch.id);
      const attack = latestFor(recent, "basic_attack", (ev) => ev.unit_id === ch.id);
      const abilityHit = latestFor(recent, "ability_hit", (ev) => ev.target_id === ch.id);
      const basicHit = latestFor(recent, "basic_attack", (ev) => ev.target_id === ch.id);
      const hit = !abilityHit ? basicHit : !basicHit ? abilityHit : abilityHit.t >= basicHit.t ? abilityHit : basicHit;
      const ccEvent = latestFor(recent, "ability_hit", (ev) => {
        if (ev.target_id !== ch.id) return false;
        return Array.isArray(ev.cc) && ev.cc.length > 0;
      });
      const levelUp = latestFor(recent, "level_up", (ev) => ev.unit_id === ch.id);
      const killed = latestFor(recent, "champion_killed", (ev) => ev.victim_id === ch.id);
      const respawned = latestFor(recent, "champion_respawn", (ev) => ev.unit_id === ch.id);
      let nextCast: MobaEvent | null = null;
      let nextAttack: MobaEvent | null = null;
      for (let i = 0; i < upcoming.length; i++) {
        const ev = upcoming[i]!;
        if (ev.t <= time + 1e-4) continue;
        if (!nextCast && ev.type === "ability_cast" && ev.unit_id === ch.id) nextCast = ev;
        if (!nextAttack && ev.type === "basic_attack" && ev.unit_id === ch.id) nextAttack = ev;
        if (nextCast && nextAttack) break;
      }

      const movedDx = ch.x - p.x;
      const movedDy = ch.y - p.y;
      const movedWorld = Math.hypot(movedDx, movedDy);
      const moving = ch.alive && movedWorld > 0.05 && movedWorld < 2.5;
      const fastMove = ch.alive && movedWorld > 0.34 && movedWorld < 3.2;
      const castAge = cast ? time - cast.t : 99;
      const attackAge = attack ? time - attack.t : 99;
      const hitAge = hit ? time - hit.t : 99;
      const levelUpAge = levelUp ? time - levelUp.t : 99;
      const deadAge = killed ? time - killed.t : 99;
      const respawnAge = respawned && ch.alive ? time - respawned.t : 99;
      const castReleaseDur = 0.26;
      const attackReleaseDur = prof.attackRig === "overhead_slam" ? 0.3 : 0.22;
      const nextCastAge = nextCast ? nextCast.t - time : Infinity;
      const nextAttackAge = nextAttack ? nextAttack.t - time : Infinity;
      const nextCastLead = nextCast ? Math.max(0.18, Math.min(0.55, num(nextCast, "cast_ms", 300) / 1000)) : 0;
      const attackLead = 0.16;
      const castRelease = castAge >= 0 && castAge < castReleaseDur;
      const attackRelease = attackAge >= 0 && attackAge < attackReleaseDur;

      type AnimState =
        | "idle"
        | "move"
        | "dead"
        | "recall"
        | "castWindup"
        | "castRelease"
        | "attackWindup"
        | "attackRelease";
      let anim: AnimState = "idle";
      if (!ch.alive) anim = "dead";
      else if (ch.recall) anim = "recall";
      else if (castRelease) anim = "castRelease";
      else if (attackRelease) anim = "attackRelease";
      else if (nextCast && nextCastAge >= 0 && nextCastAge <= nextCastLead && nextCastAge <= nextAttackAge + 0.04) anim = "castWindup";
      else if (nextAttack && nextAttackAge >= 0 && nextAttackAge <= attackLead) anim = "attackWindup";
      else if (moving) anim = "move";

      let dir: 1 | -1 = baseFacing;
      if (anim === "castRelease" && cast) dir = eventDirSign(cast, baseFacing, "caster_x", "x");
      else if (anim === "castWindup" && nextCast) dir = eventDirSign(nextCast, baseFacing, "caster_x", "x");
      else if (anim === "attackRelease" && attack) dir = eventDirSign(attack, baseFacing, "source_x", "target_x");
      else if (anim === "attackWindup" && nextAttack) dir = eventDirSign(nextAttack, baseFacing, "source_x", "target_x");
      else if (fastMove && Math.abs(movedDx) > 0.08) dir = movedDx >= 0 ? 1 : -1;
      const activeCast = anim === "castRelease" ? cast : anim === "castWindup" ? nextCast : null;
      const activeCastShape = activeCast ? eventShape(activeCast) : "";

      let pose = 0;
      let offX = 0;
      let offY = 0;
      let rot = 0;
      let scaleX = 1;
      let scaleY = 1;
      let skew = 0;
      let alphaMul = 1;
      let flash = 0;
      let smearAlpha = 0;
      let chargeK = 0;

      if (anim === "dead") {
        pose = 0;
        const fall = killed ? easeOutCubic(clamp01(deadAge / 0.42)) : 1;
        rot = -dir * 1.35 * fall;
        offY = 5 * fall;
        scaleX = 1 - 0.14 * fall;
        scaleY = 1 - 0.14 * fall;
      } else if (anim === "recall") {
        const bob = Math.sin(time * 4.2 + phase);
        pose = 3;
        offY = -3 - bob * 2.2;
        rot = Math.sin(time * 2.1 + phase) * 0.025;
        scaleY = 1.03 + bob * 0.012;
        scaleX = 0.98;
      } else if (anim === "castWindup") {
        const k = clamp01(1 - nextCastAge / Math.max(0.01, nextCastLead));
        const build = easeInQuad(k);
        const dashShape = activeCastShape === "self_dash" || activeCastShape === "streak";
        chargeK = k;
        pose = 3;
        if (prof.castRig === "levitate_channel") {
          offY = -5.5 * Math.sin(k * Math.PI * 0.85) - Math.sin(time * 16 + phase) * 0.7;
          scaleX = 1 - 0.035 * build;
          scaleY = 1 + 0.065 * build;
          rot = -dir * 0.05 * build;
        } else if (prof.castRig === "bulwark_brace") {
          const vibe = k > 0.45 ? Math.sin(time * 62 + phase) * 1.0 * k : 0;
          offX = -dir * 3.4 * build + vibe;
          offY = 2.2 * build;
          scaleX = 1 + 0.11 * build;
          scaleY = 1 - 0.09 * build;
          skew = -dir * 0.09 * build;
        } else if (prof.castRig === "assassin_coil") {
          offX = -dir * (dashShape ? 6.2 : 4.4) * build;
          offY = (dashShape ? 2.6 : 1.6) * build;
          rot = -dir * 0.12 * build;
          skew = -dir * (dashShape ? 0.16 : 0.1) * build;
          scaleX = 1 + 0.06 * build;
          scaleY = 1 - 0.09 * build;
        } else {
          offX = dir * 2.2 * k;
          scaleX = 1 + 0.03 * k;
          scaleY = 1 - 0.025 * k;
          skew = dir * 0.05 * k;
        }
      } else if (anim === "castRelease") {
        const k = clamp01(castAge / castReleaseDur);
        const snap = k < 0.16 ? 1 : Math.pow(1 - (k - 0.16) / 0.84, 1.8);
        pose = 2;
        if (activeCastShape === "self_dash" || activeCastShape === "streak") {
          offX = dir * 2.4 * snap;
          offY = -1.5 * Math.sin(k * Math.PI);
          rot = dir * 0.16 * snap;
          skew = dir * 0.22 * snap;
          scaleX = 1 + 0.1 * snap;
          scaleY = 1 - 0.07 * snap;
        } else if (prof.attackRig === "recoil_fire") {
          offX = -dir * 6.5 * snap;
          offY = -1.2 * snap;
          rot = -dir * 0.14 * snap;
          skew = -dir * 0.14 * snap;
          scaleX = 1 - 0.08 * snap;
          scaleY = 1 + 0.07 * snap;
        } else if (prof.castRig === "bulwark_brace") {
          offX = dir * 7.5 * snap;
          offY = -2.8 * snap;
          rot = dir * 0.16 * snap;
          skew = dir * 0.18 * snap;
          scaleX = 1 + 0.11 * snap;
          scaleY = 1 - 0.08 * snap;
          smearAlpha = k < 0.4 ? 0.38 * (1 - k / 0.4) : 0;
        } else if (prof.castRig === "assassin_coil") {
          offX = dir * 8.5 * snap;
          offY = -2.2 * snap;
          rot = dir * 0.14 * snap;
          skew = dir * 0.17 * snap;
          scaleX = 1 + 0.08 * snap;
          scaleY = 1 - 0.06 * snap;
          smearAlpha = k < 0.42 ? 0.42 * (1 - k / 0.42) : 0;
        } else if (prof.castRig === "levitate_channel") {
          offY = -3.6 * Math.sin(k * Math.PI);
          scaleX = 1 - 0.03 * Math.sin(k * Math.PI);
          scaleY = 1 + 0.06 * Math.sin(k * Math.PI);
          rot = dir * 0.03 * Math.sin(k * Math.PI);
          skew = dir * 0.04 * snap;
        } else {
          offX = dir * 3.2 * snap;
          scaleX = 1 + 0.055 * snap;
          scaleY = 1 - 0.04 * snap;
          skew = dir * 0.08 * snap;
          rot = dir * 0.05 * snap;
        }
      } else if (anim === "attackWindup") {
        const k = clamp01(1 - nextAttackAge / attackLead);
        const coil = easeInQuad(k);
        pose = 1;
        if (prof.attackRig === "overhead_slam") {
          offX = -dir * 5 * coil;
          offY = -6.2 * coil;
          rot = -dir * 0.19 * coil;
          skew = -dir * 0.15 * coil;
          scaleX = 1 - 0.06 * coil;
          scaleY = 1 + 0.085 * coil;
        } else if (prof.attackRig === "slash_combo") {
          offX = -dir * 4.4 * coil;
          offY = 1.4 * coil;
          rot = -dir * 0.1 * coil;
          skew = -dir * 0.14 * coil;
          scaleX = 1 + 0.05 * coil;
          scaleY = 1 - 0.055 * coil;
        } else if (prof.attackRig === "beast_pounce") {
          offX = -dir * 5 * coil;
          offY = 3 * coil;
          rot = -dir * 0.08 * coil;
          skew = -dir * 0.12 * coil;
          scaleX = 1 + 0.15 * coil;
          scaleY = 1 - 0.14 * coil;
        } else if (prof.attackRig === "recoil_fire") {
          offX = dir * 2.1 * coil;
          skew = dir * 0.05 * coil;
          scaleX = 1 + 0.03 * coil;
          scaleY = 1 - 0.02 * coil;
        } else if (prof.attackRig === "bow_draw") {
          offX = -dir * 3.8 * coil;
          rot = -dir * 0.08 * coil;
          skew = -dir * 0.09 * coil;
          scaleX = 1 - 0.05 * coil;
          scaleY = 1 + 0.04 * coil;
        } else {
          offX = -dir * 3 * coil;
          offY = -4 * coil;
          rot = -dir * 0.09 * coil;
          skew = -dir * 0.07 * coil;
        }
      } else if (anim === "attackRelease") {
        const k = clamp01(attackAge / attackReleaseDur);
        const peak = k < 0.16 ? 1 : Math.pow(1 - (k - 0.16) / 0.84, 1.9);
        pose = 2;
        if (prof.attackRig === "overhead_slam") {
          offX = dir * 7.5 * peak;
          offY = 2.2 * peak;
          rot = dir * 0.2 * peak;
          skew = dir * 0.2 * peak;
          scaleX = 1 + 0.12 * peak;
          scaleY = 1 - 0.1 * peak;
          smearAlpha = k < 0.32 ? 0.36 * (1 - k / 0.32) : 0;
        } else if (prof.attackRig === "slash_combo") {
          const alt = attack && attack.seq % 2 === 0 ? 1 : -1;
          offX = dir * 8.8 * peak;
          offY = -1.8 * alt * peak;
          rot = dir * (0.15 + 0.045 * alt) * peak;
          skew = dir * 0.2 * peak;
          scaleX = 1 + 0.11 * peak;
          scaleY = 1 - 0.075 * peak;
          smearAlpha = k < 0.36 ? 0.42 * (1 - k / 0.36) : 0;
        } else if (prof.attackRig === "beast_pounce") {
          offX = dir * 10.5 * peak;
          offY = -5.5 * Math.sin(clamp01(k * 1.5) * Math.PI);
          rot = dir * 0.14 * peak;
          skew = dir * 0.18 * peak;
          scaleX = 1 + 0.16 * peak;
          scaleY = 1 - 0.1 * peak;
          smearAlpha = k < 0.4 ? 0.45 * (1 - k / 0.4) : 0;
        } else if (prof.attackRig === "recoil_fire") {
          offX = -dir * 6.5 * peak;
          offY = -1.2 * peak;
          rot = -dir * 0.15 * peak;
          skew = -dir * 0.14 * peak;
          scaleX = 1 - 0.085 * peak;
          scaleY = 1 + 0.07 * peak;
        } else if (prof.attackRig === "bow_draw") {
          offX = dir * 4.2 * peak;
          rot = dir * 0.065 * peak;
          skew = dir * 0.075 * peak;
          scaleX = 1 + 0.065 * peak;
          scaleY = 1 - 0.045 * peak;
          smearAlpha = k < 0.28 ? 0.26 * (1 - k / 0.28) : 0;
        } else {
          offX = dir * 7 * peak;
          offY = -2 * peak;
          rot = dir * 0.13 * peak;
          skew = dir * 0.13 * peak;
          scaleX = 1 + 0.055 * peak;
          scaleY = 1 - 0.04 * peak;
          smearAlpha = k < 0.3 ? 0.32 * (1 - k / 0.3) : 0;
        }
      } else if (anim === "move") {
        pose = 0;
        const walk = prof.walkRig;
        if (walk === "float") {
          const cyc = time * 5.4 + phase;
          offY = -3 - Math.sin(cyc) * 2.2;
          rot = dir * 0.035;
          skew = dir * 0.055;
          scaleY = 1 + Math.sin(cyc) * 0.02;
          scaleX = 1 - Math.sin(cyc) * 0.015;
        } else if (walk === "heavy") {
          const cyc = time * 8.6 + phase;
          const bob = Math.abs(Math.sin(cyc));
          offY = -bob * 2.8;
          offX = dir * 1.2;
          rot = Math.sin(cyc) * 0.065 + dir * 0.025;
          skew = dir * 0.065;
          scaleY = 1 + bob * 0.028;
          scaleX = 1 - bob * 0.016;
        } else if (walk === "beast") {
          const cyc = time * 13.2 + phase;
          const bob = Math.abs(Math.sin(cyc));
          offY = -bob * 4.2;
          offX = dir * 1.6;
          rot = Math.sin(cyc) * 0.055 + dir * 0.03;
          skew = dir * 0.1;
          scaleX = 1 + Math.sin(cyc) * 0.055;
          scaleY = 1 - Math.sin(cyc) * 0.035;
        } else {
          const cyc = time * 11.4 + phase;
          const bob = Math.abs(Math.sin(cyc));
          offY = -bob * 3.4;
          offX = dir * 1.1;
          rot = Math.sin(cyc) * 0.05 + dir * 0.02;
          skew = dir * 0.075;
          scaleY = 1 + bob * 0.03;
          scaleX = 1 - bob * 0.016;
        }
        if (fastMove) {
          rot += dir * 0.12;
          skew += dir * 0.12;
          scaleX *= 1.07;
          scaleY *= 0.94;
        }
      } else {
        // Subtle idle breath/sway (casters hover, heavies plant).
        pose = 0;
        const breathSpeed = prof.walkRig === "float" ? 4.0 : 3.1;
        const breath = Math.sin(time * breathSpeed + phase);
        scaleY = 1 + breath * (prof.walkRig === "heavy" ? 0.018 : 0.022);
        scaleX = 1 - breath * 0.016;
        offY = prof.walkRig === "float" ? -2.2 - breath * 1.4 : breath * 0.8;
        rot = Math.sin(time * 1.3 + phase) * 0.012 + dir * 0.012;
        skew = dir * 0.016;
      }

      // Lingering dash trail after the release pose has finished.
      const latestCastShape = cast ? eventShape(cast) : "";
      const castIsDash = latestCastShape === "self_dash" || latestCastShape === "streak";
      const dashTrailT = cast && castIsDash && castAge >= 0 && castAge < 0.42 && ch.alive ? 1 - castAge / 0.42 : 0;

      // Hit reaction: knock away from the attacker + brief white flash.
      if (hit && hitAge >= 0 && hitAge < 0.2 && ch.alive) {
        const h = Math.pow(1 - hitAge / 0.2, 1.35);
        const isCritHit = hit.type === "basic_attack" && hit.crit === true;
        const dmg = num(hit, "damage", 0);
        const strength = clamp01(0.72 + (dmg / Math.max(1, ch.maxHp)) * 1.8 + (isCritHit ? 0.3 : 0));
        let srcX = NaN;
        if (hit.type === "basic_attack") srcX = num(hit, "source_x", NaN);
        else {
          const src = nextById.get(String(hit.source_id)) ?? prevById.get(String(hit.source_id));
          if (src) srcX = src.x;
        }
        const knockDir = Number.isFinite(srcX) ? (ch.x >= srcX ? 1 : -1) : -dir;
        const amp = 0.8 + 0.5 * strength;
        offX += knockDir * 4.2 * h * amp;
        rot += knockDir * 0.1 * h * amp;
        skew += knockDir * 0.12 * h * amp;
        scaleX *= 1 - 0.03 * h;
        scaleY *= 1 + 0.035 * h;
        flash = Math.max(flash, h * (isCritHit ? 1 : 0.82));
      }

      // Level-up scale pop.
      if (levelUp && levelUpAge >= 1e-4 && levelUpAge < 0.45) {
        const pk = Math.sin((levelUpAge / 0.45) * Math.PI);
        scaleX *= 1 + 0.07 * pk;
        scaleY *= 1 + 0.09 * pk;
      }

      // Respawn-in scale/alpha pop (pairs with the foreground respawn ring).
      if (respawnAge >= 0 && respawnAge < 0.45) {
        const rk = easeOutCubic(clamp01(respawnAge / 0.45));
        scaleX *= 0.72 + 0.28 * rk;
        scaleY *= 0.72 + 0.28 * rk;
        alphaMul *= 0.35 + 0.65 * rk;
      }

      // Base ring, charge/recall auras and movement afterimages live under the model.
      const hover = (prof.walkRig === "float" && anim !== "dead") || anim === "recall";
      drawBaseRing(c, cx, cy, ch.team, ch.alive, ch.recall, time, hover, skipOverlays);
      const recallProgress = ch.recall ? findRecallProgress(events, time, id) : 0;
      if (anim === "castWindup" && nextCast) {
        const sk = skillOfEvent(nextCast);
        if (sk) drawCastChargeFx(c, cx, cy, chargeK, ch.team, sk, prof, time, phase);
      } else if (anim === "recall") {
        drawRecallFx(c, cx, cy, recallProgress, time, phase, ch.team);
      }

      const tintTeam = model && ch.alive ? tintedModelStrip(model, TEAM_LIGHT[ch.team]) : null;
      const tintAccent = model && ch.alive ? tintedModelStrip(model, teamColor) : null;

      if (model && ch.alive) {
        const fromX = wx(p.x);
        const fromY = wy(p.y);
        if (fastMove) {
          const dxM = cx - fromX;
          const dyM = cy - fromY;
          const distM = Math.hypot(dxM, dyM);
          if (distM > 6) {
            const nx = -dyM / distM;
            const ny = dxM / distM;
            c.save();
            c.globalCompositeOperation = "lighter";
            c.strokeStyle = TEAM_LIGHT[ch.team];
            c.lineCap = "round";
            for (let sIdx = -1; sIdx <= 1; sIdx++) {
              const off = sIdx * 3.2;
              c.globalAlpha = 0.34 - Math.abs(sIdx) * 0.1;
              c.lineWidth = sIdx === 0 ? 1.8 : 1.1;
              c.beginPath();
              c.moveTo(lerp(fromX, cx, 0.28) + nx * off, lerp(fromY, cy, 0.28) + ny * off - 12);
              c.lineTo(lerp(fromX, cx, 0.86) + nx * off, lerp(fromY, cy, 0.86) + ny * off - 12);
              c.stroke();
            }
            c.restore();
          }
          drawGhost(tintTeam, model, pose, lerp(cx, fromX, 0.22), lerp(cy, fromY, 0.22), 0.34, dir);
          drawGhost(tintTeam, model, pose, lerp(cx, fromX, 0.44), lerp(cy, fromY, 0.44), 0.22, dir);
          drawGhost(tintAccent, model, pose, lerp(cx, fromX, 0.66), lerp(cy, fromY, 0.66), 0.11, dir);
        }
        if (cast && castIsDash && dashTrailT > 0.02) {
          const startX = wx(num(cast, "caster_x", ch.x));
          const startY = wy(num(cast, "caster_y", ch.y));
          drawGhost(tintTeam, model, 2, lerp(cx, startX, 0.25), lerp(cy, startY, 0.25), 0.3 * dashTrailT, dir);
          drawGhost(tintTeam, model, 2, lerp(cx, startX, 0.5), lerp(cy, startY, 0.5), 0.2 * dashTrailT, dir);
          drawGhost(tintAccent, model, 2, lerp(cx, startX, 0.74), lerp(cy, startY, 0.74), 0.1 * dashTrailT, dir);
          c.save();
          c.globalCompositeOperation = "lighter";
          c.globalAlpha = 0.28 * dashTrailT;
          c.strokeStyle = teamColor;
          c.lineWidth = 2.2;
          c.lineCap = "round";
          c.beginPath();
          c.moveTo(startX, startY - 12);
          c.lineTo(cx, cy - 12);
          c.stroke();
          c.restore();
        }
        if (smearAlpha > 0.04) {
          drawGhost(tintAccent, model, pose, cx - dir * 6.5 * ART, cy, smearAlpha, dir, scaleX * 1.02, scaleY, false);
        }
      }

      // Model + silhouettes: 32px reference at the original scale; world-relative size stays fixed.
      c.save();
      if (occluded) c.globalAlpha *= 0.55;
      if (model) {
        const cellW = Math.floor(model.naturalWidth / 4);
        const cellH = model.naturalHeight;
        const size = 32 * ART;
        const tintDark = tintedModelStrip(model, "#060910");
        const tintRim = ch.alive ? tintedModelStrip(model, TEAM_LIGHT[ch.team]) : null;
        const tintWhite = flash > 0.05 ? tintedModelStrip(model, "#ffffff") : null;
        c.save();
        c.globalAlpha *= alphaMul;
        c.translate(cx + offX, cy + offY + 1);
        if (skew) c.transform(1, 0, -skew, 1, 0, 0);
        c.rotate(rot);
        c.translate(0, 4 * ART);
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = "high";
        c.scale(dir * scaleX, scaleY);
        const baseAlpha = c.globalAlpha;
        const sx0 = pose * cellW;
        // Dark back-outline separates the standee from busy terrain.
        if (tintDark) {
          c.save();
          c.globalAlpha = baseAlpha * (anim === "dead" ? 0.38 : 0.52);
          c.drawImage(tintDark, sx0, 0, cellW, cellH, -size / 2 - 0.55, -size - 0.55, size + 1.1, size + 1.1);
          c.restore();
        }
        // Team-coloured rim light hugging the silhouette.
        if (tintRim && anim !== "dead") {
          c.save();
          c.globalCompositeOperation = "lighter";
          c.globalAlpha = baseAlpha * 0.42;
          c.drawImage(tintRim, sx0, 0, cellW, cellH, -size / 2, -size - 1.15, size, size);
          c.restore();
        }
        // Main painted pose.
        c.save();
        c.globalAlpha = baseAlpha * (anim === "dead" ? 0.72 : 1);
        c.drawImage(model, sx0, 0, cellW, cellH, -size / 2, -size, size, size);
        c.restore();
        // Dead: dark tint wash instead of expensive canvas filters.
        if (anim === "dead" && tintDark) {
          c.save();
          c.globalAlpha = baseAlpha * 0.46;
          c.drawImage(tintDark, sx0, 0, cellW, cellH, -size / 2, -size, size, size);
          c.restore();
        }
        // Hit flash.
        if (flash > 0.05 && tintWhite) {
          c.save();
          c.globalAlpha = baseAlpha * Math.min(0.86, flash * 0.72);
          c.drawImage(tintWhite, sx0, 0, cellW, cellH, -size / 2, -size, size, size);
          c.restore();
        }
        c.restore();
      } else {
        // Fallback circular token if the pose asset failed to load.
        c.save();
        c.globalAlpha *= alphaMul;
        c.translate(cx + offX, cy - 15 + offY);
        c.rotate(rot);
        c.fillStyle = "#0b1523";
        c.strokeStyle = teamColor;
        c.lineWidth = 2.2;
        c.beginPath();
        c.arc(0, 0, 11 * ART * scaleX, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillStyle = "#eef4ff";
        c.font = "800 9px Oxanium, sans-serif";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(ch.champ.slice(0, 1).toUpperCase(), 0, 1);
        c.restore();
      }
      c.restore();

      if (skipOverlays) return;

      // Overlays: HP / level / name / cast bar / recall channel / CC badge / respawn timer.
      let overlayCast: OverlayCastInfo | null = null;
      if (anim === "castWindup" && nextCast) {
        const sk = skillOfEvent(nextCast);
        if (sk) overlayCast = { skill: sk, progress: chargeK, releaseAge: -1, support: castIsSupport(nextCast) };
      } else if (anim === "castRelease" && cast) {
        const sk = skillOfEvent(cast);
        if (sk) overlayCast = { skill: sk, progress: 1, releaseAge: castAge, support: castIsSupport(cast) };
      }
      let overlayCc: OverlayCcInfo | null = null;
      if (ccEvent && ch.alive) {
        const ccArr = Array.isArray(ccEvent.cc) ? ccEvent.cc : [];
        const kind = typeof ccArr[0] === "string" ? ccArr[0] : "";
        const ccAge = time - ccEvent.t;
        if (kind && ccAge >= 0 && ccAge < ccStyleFor(kind).duration) overlayCc = { kind, age: ccAge };
      }
      const overlayLevel =
        levelUp && levelUpAge >= 0 && levelUpAge < 0.95
          ? { level: num(levelUp, "level", ch.level), age: levelUpAge }
          : null;
      let respawnProgress = 0;
      if (!ch.alive) {
        const killEv = findVictimKill(events, time, ch.id);
        if (killEv) {
          const at = num(killEv, "respawn_at", time + ch.respawnIn);
          const total = Math.max(0.01, at - killEv.t);
          respawnProgress = clamp01(1 - ch.respawnIn / total);
        }
      }
      const ghostRatio = ch.alive && p.hp > ch.hp + 0.01 ? p.hp / Math.max(1, ch.maxHp) : 0;
      const ghostAge = Math.max(0, time - next.t);
      const ghostAlpha = ghostRatio > 0 ? clamp01(1 - ghostAge / 0.34) : 0;
      const barHitFlash = hit && hitAge >= 0 && hitAge < 0.18 ? 1 - hitAge / 0.18 : 0;
      let hpY = cy - 44;
      let nameY = cy + OVERLAY_LAYOUT.nameOffsetY;
      let hpShifted = false;
      let nameShifted = false;
      if (ch.alive) {
        const hpBlock = stacker.placeHp(cx, cy - 47);
        hpY = hpBlock.y + 3;
        hpShifted = hpBlock.shifted;
        const nameW = measureNamePill(c, ch.champ);
        const nameBlock = stacker.placeName(cx, cy + OVERLAY_LAYOUT.nameOffsetY, nameW);
        nameY = nameBlock.y;
        nameShifted = nameBlock.shifted;
      }
      drawChampionOverlay(c, {
        ch,
        cx,
        cy,
        time,
        ghostRatio,
        ghostAlpha,
        hitFlash: barHitFlash,
        cast: overlayCast,
        recall: ch.recall ? { progress: recallProgress } : null,
        cc: overlayCc,
        levelUp: overlayLevel,
        respawnProgress,
        hpY,
        nameY,
        hpShifted,
        nameShifted,
      });
    },
  };
}

export function drawChampionsVisual(ctx: VisualContext): void {
  const runner = createChampionVisualRunner(ctx);
  const ordered = [...ctx.next.champions].sort(
    (a, b) => Number(a.alive) - Number(b.alive) || a.y - b.y || (a.id < b.id ? -1 : 1),
  );
  for (const ch of ordered) runner.drawChampion(ch.id);
}

export function championSlugsInFrames(frames: MobaFrame[]): string[] {
  const set = new Set<string>();
  for (const f of frames) for (const c of f.champions) set.add(c.champ);
  return [...set].sort();
}

export { TEAM_COLOR };
