/**
 * Draw skill VFX from champion atlas art + designer notes.
 * Procedural shapes only when the atlas marks `procedural` or no bitmap exists.
 */
import type { WatchAssets } from "./assets";
import { activeEffectsAt } from "./replay";
import { ARENA_INTRINSIC } from "./hud-layout";
import { renderHdVfxAir, drawHdStatusPills } from "./vfx-hd";
import { tuneFor } from "./vfx-tuning";
import { skillMetaByName } from "./skill-meta";
import { hasUltArt } from "./ult-vfx";
import {
  lookupVfx,
  smearFrames,
  type ResolvedSprite,
  type VfxEntry,
} from "./vfx-atlas";
import type {
  Facing,
  MatchViewState,
  ProjectileFx,
  SkillStripFx,
  SkillStripOrient,
  Team,
  UnitView,
} from "./types";
import {
  wave1AirLayer,
  wave1FirstHitMs,
  wave1FrameAt,
  type Wave1AirVariant,
  type Wave1Layer,
  type Wave1StripDef,
} from "./wave1-vfx";

const TILE_W = 44;
const TILE_H = 32;
const ANCHOR_Y = 46;
/**
 * Authored VFX cells are 1×. Bodies blit at 2× and so do effects (same pixel
 * scale as the champions). Was 4× for clumped pit fights; outlines, tags and
 * underlays carry legibility. Integer nearest-neighbour only — art is not redrawn.
 */
const VFX_SCALE = 2;
const LINE_MIN = 3;
const OUTLINE = "#0B0E14";

function blitNearest(
  ctx: CanvasRenderingContext2D,
  imgSrc: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw = sw,
  dh = sh,
): void {
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    imgSrc,
    Math.round(sx),
    Math.round(sy),
    Math.round(sw),
    Math.round(sh),
    Math.round(dx),
    Math.round(dy),
    Math.round(dw),
    Math.round(dh),
  );
}

const TEAM_HEX: Record<Team, string> = {
  blue: "#4DA3FF",
  red: "#F5477A",
};

export interface RenderVfxOpts {
  height: number;
  /** 2 = Follow / desktop; 1 = whole map / portrait strip (handoff §5). */
  artScale?: 1 | 2;
}

function img(
  assets: WatchAssets,
  champ: string,
  file: string,
): HTMLImageElement | null {
  if (!file) return null;
  return assets.artImages[`${champ}/${file}`] ?? null;
}

function world(x: number, y: number): { px: number; py: number } {
  return { px: x * TILE_W, py: y * TILE_H };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function facingFromDelta(dx: number): Facing {
  return dx < 0 ? "left" : "right";
}

/** Dark outline under a coloured stroke so lines read on the dark floor. */
function strokeOutlined(
  ctx: CanvasRenderingContext2D,
  color: string,
  width: number,
  dash: number[] | null,
  drawPath: () => void,
): void {
  const w = Math.max(LINE_MIN, width);
  ctx.save();
  if (dash) ctx.setLineDash(dash);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = w + 2;
  drawPath();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  drawPath();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawDottedLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  width: number,
  dash: number[],
): void {
  strokeOutlined(ctx, color, width, dash, () => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  });
}

function drawEllipseOutline(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
  width: number,
  dashed: boolean,
  fill?: string,
): void {
  ctx.save();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  strokeOutlined(ctx, color, width, dashed ? [5, 4] : null, () => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  });
}

/** Bright team core under dark streak / smear art. */
/** Tinted copies of dark sprite regions, keyed by image + rect + colour. */
const tintCache = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>();

/**
 * Dark art (smears, chevron strips, hook/latch projectiles) reads poorly on the
 * floor. Recolour the sprite's own pixels toward `color` (shape kept, no
 * backing pad) and blit the result.
 */
function blitTinted(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  color: string,
): void {
  let byKey = tintCache.get(sheet);
  if (!byKey) tintCache.set(sheet, (byKey = new Map()));
  const key = `${sx},${sy},${sw},${sh},${color}`;
  let tinted = byKey.get(key);
  if (!tinted && typeof document !== "undefined") {
    tinted = document.createElement("canvas");
    tinted.width = sw;
    tinted.height = sh;
    const t = tinted.getContext("2d")!;
    t.drawImage(sheet, sx, sy, sw, sh, 0, 0, sw, sh);
    t.globalCompositeOperation = "source-atop";
    t.globalAlpha = 0.7;
    t.fillStyle = color;
    t.fillRect(0, 0, sw, sh);
    byKey.set(key, tinted);
  }
  if (!tinted) {
    blitNearest(ctx, sheet, sx, sy, sw, sh, dx, dy, dw, dh);
    return;
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tinted, 0, 0, sw, sh, Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh));
  ctx.restore();
}

/** Slow / root ground marker colours (distinct from both team colours). */

function blitSpriteAt(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  footX: number,
  footY: number,
  sprite: ResolvedSprite,
  frameIndex = 0,
  scale = VFX_SCALE,
): void {
  if (sprite.rect) {
    const [sx, sy, sw, sh] = sprite.rect;
    const [ax, ay] = sprite.anchor ?? [sw / 2, sh / 2];
    blitNearest(
      ctx,
      sheet,
      sx,
      sy,
      sw,
      sh,
      Math.round(footX - ax * scale),
      Math.round(footY - ay * scale),
      sw * scale,
      sh * scale,
    );
    return;
  }
  if (sprite.frame_size && sprite.frames) {
    const [fw, fh] = sprite.frame_size;
    const fi = frameIndex % sprite.frames;
    const [ox, oy] = sprite.origin_in_frame ?? [fw / 2, fh / 2];
    blitNearest(
      ctx,
      sheet,
      fi * fw,
      0,
      fw,
      fh,
      Math.round(footX - ox * scale),
      Math.round(footY - oy * scale),
      fw * scale,
      fh * scale,
    );
    return;
  }
  if (sprite.cell && sprite.frames) {
    const [cw, ch] = sprite.cell;
    const fi = frameIndex % sprite.frames;
    // Authored cell strips use their atlas anchor (e.g. q-splinter [24,12],
    // w-fissure [2,16], r-cliff [32,60]); fall back to the legacy foot offset.
    const dx = (sprite.anchor
      ? -sprite.anchor[0]
      : (sprite.offset_from_foot?.[0] ?? -Math.floor(cw / 2))) * scale;
    const dy = (sprite.anchor
      ? -sprite.anchor[1]
      : (sprite.offset_from_foot?.[1] ?? -ch)) * scale;
    blitNearest(
      ctx,
      sheet,
      fi * cw,
      0,
      cw,
      ch,
      Math.round(footX + dx),
      Math.round(footY + dy),
      cw * scale,
      ch * scale,
    );
    return;
  }
  // Whole image, centered above feet slightly.
  const w = sheet.naturalWidth || sheet.width;
  const h = sheet.naturalHeight || sheet.height;
  const dx = (sprite.offset_from_foot?.[0] ?? -Math.floor(w / 2)) * scale;
  const dy = (sprite.offset_from_foot?.[1] ?? -h + 2) * scale;
  blitNearest(
    ctx,
    sheet,
    0,
    0,
    w,
    h,
    Math.round(footX + dx),
    Math.round(footY + dy),
    w * scale,
    h * scale,
  );
}

function resolveEntrySprite(
  assets: WatchAssets,
  champ: string,
  key: string,
  team: Team,
  facing: Facing,
): { sprite: ResolvedSprite; image: HTMLImageElement | null } | null {
  const sprite = lookupVfx(assets.vfxAtlases, champ, key, team, facing);
  if (!sprite) return null;
  if (sprite.procedural && !sprite.file && !sprite.rect) {
    return { sprite, image: null };
  }
  // Huntress rects live on vfx-sheet or dedicated pngs.
  if (sprite.rect) {
    const sheet =
      img(assets, champ, "vfx/vfx-sheet.png") ??
      img(assets, champ, sprite.file) ??
      null;
    return { sprite, image: sheet };
  }
  // Prefer dedicated file; also try team/facing filename patterns.
  let image = img(assets, champ, sprite.file);
  if (!image && key.startsWith("projectile-")) {
    image =
      img(assets, champ, `vfx/${key}-${team}.png`) ??
      img(assets, champ, `vfx/${key}.png`);
  }
  return { sprite, image };
}

/**
 * Helvar — The Faultcaller authored Crystal Scar strips (mockup pack).
 * All artwork is authored 1× pixel art and blitted at 2× nearest-neighbour.
 * Drawn in both the HD and legacy arena paths so the kit reads the same.
 */
interface HelvarSpriteOpts {
  frame?: number;
  scale?: number;
  alpha?: number;
  team?: Team;
  facing?: Facing;
  flipX?: boolean;
  rot?: number;
}

function drawHelvarAtOrigin(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  key: string,
  opts: HelvarSpriteOpts = {},
): boolean {
  const team = opts.team ?? "blue";
  const facing = opts.facing ?? "right";
  const scale = opts.scale ?? VFX_SCALE;
  const frame = opts.frame ?? 0;
  const resolved = resolveEntrySprite(assets, "helvar", key, team, facing);
  const image = resolved?.image;
  const sprite = resolved?.sprite;
  const cell = sprite?.cell;
  const frames = sprite?.frames;
  if (!image || !sprite || !cell || !frames) {
    return false;
  }
  const [cw, ch] = cell;
  const fi = ((Math.floor(frame) % frames) + frames) % frames;
  let ax = sprite.anchor?.[0] ?? cw / 2;
  const ay = sprite.anchor?.[1] ?? ch / 2;
  // stoneverse-left files are mirrored cells; mirror the tip anchor too.
  if (key === "stoneverse" && sprite.file.includes("-left-")) {
    ax = cw - 1 - ax;
  }
  ctx.save();
  ctx.globalAlpha *= opts.alpha ?? 1;
  ctx.imageSmoothingEnabled = false;
  if (opts.flipX) ctx.scale(-1, 1);
  blitNearest(
    ctx,
    image,
    fi * cw,
    0,
    cw,
    ch,
    Math.round(-ax * scale),
    Math.round(-ay * scale),
    cw * scale,
    ch * scale,
  );
  ctx.restore();
  return true;
}

function drawHelvarSpriteAt(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  key: string,
  x: number,
  y: number,
  opts: HelvarSpriteOpts = {},
): boolean {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (opts.rot) ctx.rotate(opts.rot);
  const ok = drawHelvarAtOrigin(ctx, assets, key, opts);
  ctx.restore();
  return ok;
}

/** Ground layer: Faultline fissure scar under bodies / telegraph. */
export function renderHelvarGroundVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  const active = activeEffectsAt(state.effects, state.t);
  for (const s of active.skillStrips) {
    if (s.champ !== "helvar" || s.slug !== "helvar-w-fissure") continue;
    const elapsed = state.t - s.startedAt;
    const resolved = resolveEntrySprite(assets, "helvar", "w-fissure", s.team, "right");
    const durationMs = resolved?.sprite.duration_ms ?? 480;
    const frames = resolved?.sprite.frames ?? 6;
    const frameMs = durationMs / Math.max(1, frames);
    let frame = Math.min(frames - 1, Math.floor((elapsed * 1000) / frameMs));
    if (elapsed * 1000 >= durationMs) frame = frames - 1;
    const remain = s.endsAt - state.t;
    const alpha = remain < 0.28 ? clamp01(remain / 0.28) : 1;
    const dx = (s.aimX ?? s.x) - s.x;
    const dy = (s.aimY ?? s.y) - s.y;
    const rot = Math.hypot(dx, dy) > 1e-4 ? Math.atan2(dy * TILE_H, dx * TILE_W) : 0;
    drawHelvarSpriteAt(
      ctx,
      assets,
      "w-fissure",
      s.x * TILE_W,
      s.y * TILE_H,
      { team: s.team, frame, alpha, rot },
    );
  }
}

/** Air layer: Q projectile/impact, R cliff ridge, passive Fracture decals. */
export function renderHelvarAirVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  const active = activeEffectsAt(state.effects, state.t);

  // Cliffwake ridge at the line end (holds f4 for the 2 s wall, crumbles f5).
  for (const s of active.skillStrips) {
    if (s.champ !== "helvar" || s.slug !== "helvar-r-cliff") continue;
    const wallEnd = s.wallEndsAt ?? s.endsAt;
    let frame = 4;
    let alpha = 1;
    if (state.t < wallEnd) {
      const ms = (state.t - s.startedAt) * 1000;
      frame = ms < 90 ? 0 : ms < 180 ? 1 : ms < 270 ? 2 : ms < 360 ? 3 : 4;
    } else {
      frame = 5;
      const crumble = Math.max(1e-3, s.endsAt - wallEnd);
      alpha = clamp01(1 - (state.t - wallEnd) / crumble);
    }
    const src = s.sourceId
      ? state.units[s.sourceId as keyof typeof state.units]
      : null;
    const wx = src ? (s.x - src.x) * TILE_W : 1;
    const wy = src ? (s.y - src.y) * TILE_H : 0;
    // Orient teeth away from the caster and the base along the wall tangent.
    const rot = Math.hypot(wx, wy) > 1e-3 ? Math.atan2(wx, -wy) : 0;
    drawHelvarSpriteAt(ctx, assets, "r-cliff", s.x * TILE_W, s.y * TILE_H, {
      team: s.team,
      frame,
      alpha,
      rot,
    });
  }

  // Auto chip & Q stoneverse lances.
  for (const p of active.projectiles) {
    if (p.champ !== "helvar" || !p.artKey) continue;
    const dur = Math.max(1e-6, p.endedAt - p.spawnT);
    const u = clamp01((state.t - p.spawnT) / dur);
    const px = lerp(p.fromX, p.toX, u) * TILE_W;
    const py = lerp(p.fromY, p.toY, u) * TILE_H - 12;
    const facingWanted: Facing = p.toX < p.fromX ? "left" : "right";
    if (p.artKey === "chip") {
      drawHelvarSpriteAt(ctx, assets, "chip", px, py, {
        team: p.team,
        facing: facingWanted,
        frame: 0,
      });
    } else if (p.artKey === "stoneverse") {
      const elapsedMs = (state.t - p.spawnT) * 1000;
      drawHelvarSpriteAt(ctx, assets, "stoneverse", px, py, {
        team: p.team,
        facing: facingWanted,
        frame: Math.floor(elapsedMs / 80) % 2,
      });
    }
  }

  // Q splinter impacts (5 frames / 300 ms) at each hit target.
  for (const flash of active.hitFlashes) {
    if (flash.champ !== "helvar") continue;
    const target = state.units[flash.targetId];
    if (!target) continue;
    const age = state.t - flash.startedAt;
    const src = flash.sourceId
      ? state.units[flash.sourceId as keyof typeof state.units]
      : null;
    const mirrorX = !!src && target.x < src.x;
    const px = target.x * TILE_W;
    const py = target.y * TILE_H - 12;
    for (const key of flash.impactKeys) {
      if (key !== "q-splinter") continue;
      const resolved = resolveEntrySprite(assets, "helvar", key, target.team, target.facing);
      const frames = resolved?.sprite.frames ?? 5;
      const durationMs = resolved?.sprite.duration_ms ?? 300;
      const frame = Math.min(frames - 1, Math.floor((age * 1000) / (durationMs / frames)));
      drawHelvarSpriteAt(ctx, assets, key, px, py, {
        team: target.team,
        frame,
        flipX: mirrorX,
        alpha: 1 - clamp01((age - durationMs / 1000) / 0.12),
      });
    }
  }

  // Passive Fracture decal on targets carrying Helvar's shred.
  for (const s of active.skillStrips) {
    if (s.champ !== "helvar" || s.slug !== "helvar-fracture") continue;
    const tgt = s.followId
      ? state.units[s.followId as keyof typeof state.units]
      : null;
    if (!tgt || !tgt.alive) continue;
    const age = state.t - s.startedAt;
    const frame = age < 0.1 ? 0 : age < 0.2 ? 1 : age < 0.3 ? 2 : 3;
    const remain = s.endsAt - state.t;
    const alpha = remain < 0.22 ? clamp01(remain / 0.22) : 1;
    drawHelvarSpriteAt(
      ctx,
      assets,
      "fracture-mark",
      tgt.x * TILE_W,
      tgt.y * TILE_H - 18,
      { team: tgt.team, frame, alpha },
    );
  }
}

function drawCasterFlashes(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  for (const flash of active.casterFlashes) {
    const unit = state.units[flash.unitId];
    if (!unit || !unit.alive) continue;
    const { px, py } = world(unit.x, unit.y);
    const u = clamp01(
      (state.t - flash.startedAt) /
        Math.max(1e-6, flash.endsAt - flash.startedAt),
    );
    const color = TEAM_HEX[flash.team];
    const r = (flash.isUlt ? 22 : 16) + u * (flash.isUlt ? 18 : 10);
    ctx.save();
    ctx.globalAlpha = 1 - u * 0.85;
    drawEllipseOutline(
      ctx,
      px,
      py,
      r,
      r * 0.45,
      color,
      flash.isUlt ? 4 : 3,
      false,
      `${color}33`,
    );
    // Origin pip at the caster feet.
    ctx.fillStyle = OUTLINE;
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawTelegraphs(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  for (const tele of active.telegraphs) {
    const caster = state.units[tele.unitId];
    if (!caster || !caster.alive) continue;
    const a = world(caster.x, caster.y);
    const target = tele.targetId
      ? state.units[tele.targetId as keyof typeof state.units]
      : null;
    const aim = world(
      target?.x ?? tele.aimX,
      target?.y ?? tele.aimY,
    );
    const color = TEAM_HEX[tele.team];
    const progress = clamp01(
      (state.t - tele.startedAt) / Math.max(1e-6, tele.endsAt - tele.startedAt),
    );
    const strong = tele.isUlt;
    const lineW = strong ? 5 : 3;

    // Origin marker — telegraph visibly starts at the caster.
    ctx.save();
    ctx.fillStyle = OUTLINE;
    ctx.beginPath();
    ctx.arc(a.px, a.py, strong ? 5 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(a.px, a.py, strong ? 3 : 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (tele.kind === "line" || tele.kind === "dotted-leash") {
      drawDottedLine(
        ctx,
        a.px,
        a.py,
        aim.px,
        aim.py,
        color,
        lineW,
        tele.kind === "dotted-leash" ? [3, 5] : [6, 4],
      );
      // Bright team core down the centre.
      strokeOutlined(ctx, color, Math.max(1, lineW - 2), null, () => {
        ctx.beginPath();
        ctx.moveTo(a.px, a.py);
        ctx.lineTo(aim.px, aim.py);
      });
    } else if (tele.kind === "cone") {
      const ang = Math.atan2(aim.py - a.py, aim.px - a.px);
      const len =
        Math.hypot(aim.px - a.px, aim.py - a.py) ||
        tele.radius * TILE_W ||
        80;
      const half = ((tele.width > 0 ? 40 : 35) * Math.PI) / 180;
      strokeOutlined(ctx, color, lineW, [5, 4], () => {
        ctx.beginPath();
        ctx.moveTo(a.px, a.py);
        ctx.lineTo(
          a.px + Math.cos(ang - half) * len,
          a.py + Math.sin(ang - half) * len,
        );
        ctx.lineTo(
          a.px + Math.cos(ang + half) * len,
          a.py + Math.sin(ang + half) * len,
        );
        ctx.closePath();
      });
    } else if (
      tele.kind === "aoe" ||
      tele.kind === "double-ring" ||
      tele.kind === "self"
    ) {
      const baseR = Math.max(
        tele.radius,
        tele.kind === "self" ? 0.9 : 1.2,
      );
      const grow = strong ? 0.75 + 0.55 * progress : 0.6 + 0.4 * progress;
      const rx = baseR * TILE_W * grow * (strong ? 1.15 : 1);
      const ry = baseR * TILE_H * grow * (strong ? 1.15 : 1);
      // Point AoE: ring at aim, with a spoke from caster so origin is clear.
      const c = tele.kind === "self" ? a : aim;
      if (tele.kind !== "self") {
        drawDottedLine(ctx, a.px, a.py, c.px, c.py, color, 3, [4, 4]);
      }
      drawEllipseOutline(
        ctx,
        c.px,
        c.py,
        rx,
        ry,
        color,
        strong ? 5 : 3,
        true,
        `${color}28`,
      );
      if (tele.kind === "double-ring" || strong) {
        drawEllipseOutline(
          ctx,
          c.px,
          c.py,
          rx * 0.78,
          ry * 0.78,
          color,
          3,
          true,
        );
      }
    } else if (tele.kind === "dash") {
      drawDottedLine(ctx, a.px, a.py, aim.px, aim.py, color, lineW, [8, 5]);
    }
  }
}

function drawProjectileSprite(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  p: ProjectileFx,
  px: number,
  py: number,
  facing: Facing,
  scale = VFX_SCALE,
): boolean {
  const team = p.team;
  const champ = p.champ;
  if (!p.artKey) return false;

  // Huntress dedicated pngs / sheet rects
  if (p.artKey.startsWith("projectile-")) {
    const dedicated = img(assets, champ, `vfx/${p.artKey}-${team}.png`);
    if (dedicated) {
      const w = dedicated.naturalWidth || dedicated.width;
      const h = dedicated.naturalHeight || dedicated.height;
      blitNearest(
        ctx,
        dedicated,
        0,
        0,
        w,
        h,
        Math.round(px - (w * scale) / 2),
        Math.round(py - (h * scale) / 2),
        w * scale,
        h * scale,
      );
      return true;
    }
    const resolved = resolveEntrySprite(
      assets,
      champ,
      `${p.artKey}-${team}`,
      team,
      facing,
    );
    if (resolved?.image && resolved.sprite.rect) {
      blitSpriteAt(ctx, resolved.image, px, py, resolved.sprite, 0, scale);
      return true;
    }
  }

  const resolved = resolveEntrySprite(assets, champ, p.artKey, team, facing);
  if (resolved?.image) {
    const w = resolved.image.naturalWidth || resolved.image.width;
    const h = resolved.image.naturalHeight || resolved.image.height;
    // Dark streak / smear-like projectiles are recoloured toward the team colour.
    const dark =
      p.artKey.includes("latch") ||
      p.artKey.includes("hook") ||
      p.artKey.includes("chip") ||
      p.artKey.includes("bucket");
    // Wave-2 autos are authored facing right; flip for leftward travel.
    const flipAuto =
      p.artKey.endsWith("-auto") && facing === "left";
    if (dark && !resolved.sprite.rect && !resolved.sprite.cell) {
      blitTinted(
        ctx,
        resolved.image,
        0,
        0,
        w,
        h,
        Math.round(px - (w * scale) / 2),
        Math.round(py - (h * scale) / 2),
        w * scale,
        h * scale,
        TEAM_HEX[team],
      );
    } else if (flipAuto) {
      ctx.save();
      ctx.translate(Math.round(px), Math.round(py));
      ctx.scale(-1, 1);
      blitSpriteAt(ctx, resolved.image, 0, 0, resolved.sprite, 0, scale);
      ctx.restore();
    } else {
      blitSpriteAt(ctx, resolved.image, px, py, resolved.sprite, 0, scale);
    }
    return true;
  }
  // Fallback: wave-1/2 strip air sheet when atlas entry missing but art loaded.
  if (p.artKey.endsWith("-auto") || p.artKey.includes("-hook-bolt")) {
    const airBlue = img(assets, champ, `vfx/${p.artKey}/${p.artKey}-air-blue-1x.png`);
    const airRed = img(assets, champ, `vfx/${p.artKey}/${p.artKey}-air-red-1x.png`);
    const air =
      (team === "blue" ? airBlue : airRed) ??
      img(assets, champ, `vfx/${p.artKey}/${p.artKey}-air-blue-2x.png`) ??
      img(assets, champ, `vfx/${p.artKey}/${p.artKey}-air-red-2x.png`);
    if (air) {
      const iw = air.naturalWidth || air.width;
      const ih = air.naturalHeight || air.height;
      ctx.save();
      ctx.translate(Math.round(px), Math.round(py));
      if (facing === "left") ctx.scale(-1, 1);
      blitNearest(
        ctx,
        air,
        0,
        0,
        iw,
        ih,
        Math.round((-iw * scale) / 2),
        Math.round((-ih * scale) / 2),
        iw * scale,
        ih * scale,
      );
      ctx.restore();
      return true;
    }
  }
  return false;
}

function drawProjectiles(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  for (const p of active.projectiles) {
    if (p.champ === "helvar") continue; // renderHelvarAirVfx draws chip / stoneverse
    const dur = Math.max(1e-6, p.endedAt - p.spawnT);
    const u = clamp01((state.t - p.spawnT) / dur);
    const x = lerp(p.fromX, p.toX, u);
    const y = lerp(p.fromY, p.toY, u);
    const { px, py } = world(x, y);
    const facing = facingFromDelta(p.toX - p.fromX);

    // Delayed AoE lands: keep a ground ring at the aim while the shell travels.
    if (!p.isAuto && Math.hypot(p.toX - p.fromX, p.toY - p.fromY) > 0.05) {
      const meta = p.skillId;
      // Ring at destination for mortar / upwelling style spawns.
      if (p.landT - p.spawnT >= 0.4) {
        const dest = world(p.toX, p.toY);
        const rx = 1.4 * TILE_W;
        const ry = 1.4 * TILE_H;
        drawEllipseOutline(
          ctx,
          dest.px,
          dest.py,
          rx,
          ry,
          TEAM_HEX[p.team],
          3,
          true,
          `${TEAM_HEX[p.team]}22`,
        );
        void meta;
      }
    }

    const tn = tuneFor(p.champ, p.skillId, p.isAuto);
    ctx.save();
    ctx.globalAlpha *= tn.alpha;
    const drawn = drawProjectileSprite(
      ctx, assets, p, px + tn.dx, py + tn.dy, facing, VFX_SCALE * tn.scale,
    );
    ctx.restore();

    if (p.trail === "bronze-leash") {
      const caster = state.units[p.unitId];
      if (caster) {
        const c = world(caster.x, caster.y);
        drawDottedLine(ctx, c.px, c.py, px, py, "#E0B86A", 3, [3, 4]);
      }
    } else if (p.trail === "iron-chain") {
      const caster = state.units[p.unitId];
      if (caster) {
        const c = world(caster.x, caster.y);
        drawDottedLine(ctx, c.px, c.py - 10, px, py, "#C8D0D8", 3, [4, 3]);
      }
    } else if (p.trail === "spark") {
      ctx.save();
      ctx.fillStyle = "#F2C14E";
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const t = clamp01(u - i * 0.08);
        const sx = lerp(p.fromX, p.toX, t);
        const sy = lerp(p.fromY, p.toY, t);
        const s = world(sx, sy);
        ctx.beginPath();
        ctx.arc(s.px, s.py, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    if (!drawn) {
      // Fallback only when no atlas bitmap resolved.
      ctx.save();
      ctx.fillStyle = TEAM_HEX[p.team];
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py - 4, p.isAuto ? 4 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawHitFlashes(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  for (const flash of active.hitFlashes) {
    if (flash.champ === "helvar") continue; // renderHelvarAirVfx draws authored strips
    const unit = state.units[flash.targetId];
    if (!unit) continue;
    const { px, py } = world(unit.x, unit.y);
    const age = state.t - flash.startedAt;
    const tn = tuneFor(flash.champ, flash.skillId);
    const frame = Math.floor(age * 20 * tn.timeMul);

    // Skill hit ring (distinct from auto hit anim).
    ctx.save();
    ctx.globalAlpha = 1 - clamp01(age / HIT_FLASH_FALLBACK);
    drawEllipseOutline(
      ctx,
      px,
      py - 12,
      16 + frame * 2,
      9 + frame,
      "#F2E6C8",
      3,
      false,
    );
    ctx.restore();

    for (const key of flash.impactKeys) {
      const casterFacing = unit.facing;
      const resolved = resolveEntrySprite(
        assets,
        flash.champ,
        key,
        unit.team,
        casterFacing,
      );
      if (resolved?.image) {
        ctx.save();
        ctx.globalAlpha *= tn.alpha;
        blitSpriteAt(
          ctx,
          resolved.image,
          px + tn.dx,
          py - 8 + tn.dy,
          resolved.sprite,
          frame,
          VFX_SCALE * tn.scale,
        );
        ctx.restore();
      }
    }

    // Huntress impact frames
    if (flash.champ === "huntress") {
      const impactKey = `impact-${unit.team === "blue" ? "blue" : "red"}`;
      // Prefer dedicated png, else sheet rects from source team.
      const dedicated = img(assets, "huntress", `vfx/${impactKey}.png`);
      if (dedicated) {
        const w = dedicated.naturalWidth || dedicated.width;
        const h = dedicated.naturalHeight || dedicated.height;
        // strip assumed horizontal if wide
        const cells = Math.max(1, Math.floor(w / Math.max(h, 1)));
        const cw = Math.floor(w / cells);
        const fi = frame % cells;
        blitNearest(
          ctx,
          dedicated,
          fi * cw,
          0,
          cw,
          h,
          Math.round(px - cw / 2),
          Math.round(py - 16),
          cw,
          h,
        );
      }
    }
  }
}

const HIT_FLASH_FALLBACK = 0.22;

/** Lock-type hard CC kinds for Wave-1 status stack order (above HP bar). */
const LOCK_STATUS = new Set([
  "stun",
  "knockup",
  "sleep",
  "hex",
  "banish",
  "fear",
  "timestop",
  "petrify",
]);

/**
 * Status-icon row (handoff §5 / spec-status-row-8x):
 * Lock → Silence → +N overflow → Ivo split-face (never hidden).
 * Plates are 16×18 @1× on an 18 pitch; bottom sits 2 art px above the HP bar.
 * `artScale` is 2 in desktop / Follow, 1 in Whole map / portrait strip.
 */
function drawStatusIcons(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
  artScale = 2,
): void {
  type Slot =
    | { kind: "lock"; statusKind: string; endsAt: number; startedAt: number }
    | { kind: "silence"; endsAt: number; startedAt: number }
    | { kind: "overflow"; n: number }
    | { kind: "twofaces"; endsAt: number; startedAt: number };

  const byTarget = new Map<
    string,
    { locks: Array<{ k: string; startedAt: number; endsAt: number }>; silence: Array<{ startedAt: number; endsAt: number }>; other: number; twofaces: { startedAt: number; endsAt: number } | null }
  >();
  const ensure = (id: string) => {
    let row = byTarget.get(id);
    if (!row) {
      row = { locks: [], silence: [], other: 0, twofaces: null };
      byTarget.set(id, row);
    }
    return row;
  };
  for (const st of active.statuses) {
    const row = ensure(st.targetId);
    if (LOCK_STATUS.has(st.kind)) row.locks.push({ k: st.kind, startedAt: st.startedAt, endsAt: st.endsAt });
    else if (st.kind === "silence") row.silence.push({ startedAt: st.startedAt, endsAt: st.endsAt });
    else row.other += 1;
  }
  for (const fx of active.twoFaces ?? []) {
    const row = ensure(fx.unitId);
    row.twofaces = { startedAt: fx.startedAt, endsAt: fx.endsAt };
  }

  const plates = assets.statusPlates ?? {
    stun: null,
    silence: null,
    plusN: null,
    split: null,
  };
  const pw = 16 * artScale;
  const ph = 18 * artScale;
  const pitch = 18 * artScale;
  // HP bar top at foot−27 art px; plate bottom 2 art px above that.
  const barBottomY = (py: number) => Math.round(py - 27 * artScale - 2 * artScale);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const [targetId, row] of byTarget) {
    const unit = state.units[targetId as keyof typeof state.units] as UnitView | undefined;
    if (!unit || !unit.alive) continue;
    const { px, py } = world(unit.x, unit.y);
    const slots: Slot[] = [];
    // One lock plate (strongest / longest remaining).
    if (row.locks.length) {
      const lock = [...row.locks].sort((a, b) => b.endsAt - a.endsAt)[0]!;
      slots.push({ kind: "lock", statusKind: lock.k, startedAt: lock.startedAt, endsAt: lock.endsAt });
      if (row.locks.length > 1) row.other += row.locks.length - 1;
    }
    if (row.silence.length) {
      const s = [...row.silence].sort((a, b) => b.endsAt - a.endsAt)[0]!;
      slots.push({ kind: "silence", startedAt: s.startedAt, endsAt: s.endsAt });
      if (row.silence.length > 1) row.other += row.silence.length - 1;
    }
    if (row.other > 0) slots.push({ kind: "overflow", n: Math.min(9, row.other) });
    // Split-face mark is never hidden or folded into +N.
    if (row.twofaces) {
      slots.push({
        kind: "twofaces",
        startedAt: row.twofaces.startedAt,
        endsAt: row.twofaces.endsAt,
      });
    }
    if (!slots.length) continue;
    const rowW = slots.length * pitch - 2 * artScale;
    let x = Math.round(px - rowW / 2);
    const bottom = barBottomY(py);
    for (const slot of slots) {
      let img: HTMLImageElement | null = null;
      if (slot.kind === "lock") img = plates.stun;
      else if (slot.kind === "silence") img = plates.silence;
      else if (slot.kind === "overflow") img = plates.plusN;
      else img = plates.split;
      if (!img) {
        x += pitch;
        continue;
      }
      const dx = x;
      const dy = bottom - ph;
      blitNearest(ctx, img, 0, 0, 16, 18, dx, dy, pw, ph);
      // Duration bar: clip remaining from the right (track in the plate's bottom 2 art px).
      if (slot.kind !== "overflow") {
        const dur = Math.max(1e-6, slot.endsAt - slot.startedAt);
        const left = Math.max(0, Math.min(1, (slot.endsAt - state.t) / dur));
        if (left < 1) {
          const barY = dy + 16 * artScale;
          const barH = 2 * artScale;
          const trackX = dx;
          const filled = Math.round(15 * artScale * left);
          ctx.fillStyle = "rgb(9,12,18)";
          ctx.fillRect(trackX + artScale + filled, barY, 15 * artScale - filled, barH);
        }
      }
      // +N glyph overlay when n !== 1 (plate art shows +1).
      if (slot.kind === "overflow" && slot.n !== 1) {
        ctx.save();
        ctx.font = `bold ${10 * artScale}px Geist Mono, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#EEF2F8";
        ctx.fillText(`+${slot.n}`, dx + pw / 2, dy + 8 * artScale);
        ctx.restore();
      }
      x += pitch;
    }
  }
  ctx.restore();
}

/** Floating damage numbers for skill hits; ults larger and gold. */
function drawDamageNums(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  const stack = new Map<string, number>();
  for (const d of active.damageNums) {
    const unit = state.units[d.targetId];
    if (!unit) continue;
    const { px, py } = world(unit.x, unit.y);
    const age = (state.t - d.startedAt) / (d.endsAt - d.startedAt);
    const n = stack.get(d.targetId) ?? 0;
    stack.set(d.targetId, n + 1);
    ctx.globalAlpha = age < 0.6 ? 1 : 1 - (age - 0.6) / 0.4;
    ctx.font = d.ult ? "900 18px Inter, sans-serif" : "bold 12px Inter, sans-serif";
    drawOutlinedText(ctx, String(d.amount), px + 14 + (n % 2) * 8, py - ANCHOR_Y - 10 - age * 16 - n * 6, d.ult ? "#F2C14E" : "#FFFFFF");
  }
  ctx.restore();
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
): void {
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;
  ctx.strokeStyle = OUTLINE;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawSkillTags(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  // One tag per caster already enforced in replay; stack by foot-Y so peers
  // in a clump do not cover each other.
  const placed: Array<{ x: number; y: number; w: number }> = [];
  const tags = [...active.skillTags].sort((a, b) => {
    const ua = state.units[a.unitId];
    const ub = state.units[b.unitId];
    return (ua?.y ?? 0) - (ub?.y ?? 0) || (ua?.x ?? 0) - (ub?.x ?? 0);
  });
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  for (const tag of tags) {
    const unit = state.units[tag.unitId];
    if (!unit || !unit.alive) continue;
    const { px, py } = world(unit.x, unit.y);
    const isUlt = tag.skillKey === "R";
    const label = `${tag.skillKey} ${tag.skillName}`;
    const age = state.t - tag.startedAt;
    const dur = isUlt ? 1.25 : 0.72;
    const alpha = isUlt
      ? (age < 0.75 ? 1 : 1 - clamp01((age - 0.75) / 0.5))
      : (1 - clamp01(age / dur)) * 0.78;
    if (alpha <= 0.02) continue;
    ctx.font = isUlt ? "800 13px Inter, sans-serif" : "600 11.5px Inter, sans-serif";
    const metrics = ctx.measureText(isUlt ? tag.skillName : label);
    const tw = isUlt ? metrics.width + 34 : metrics.width;
    // Clear the status-row band (plates top at foot−47 art px @2× = foot−94).
    let ty = py - 47 * 2 - (isUlt ? 14 : 8);
    // Nudge up while overlapping another tag's box.
    for (let guard = 0; guard < 10; guard++) {
      const hit = placed.some(
        (p) =>
          Math.abs(p.y - ty) < (isUlt ? 22 : 16) &&
          Math.abs(p.x - px) < (p.w + tw) / 2 + 8,
      );
      if (!hit) break;
      ty -= isUlt ? 22 : 16;
    }
    placed.push({ x: px, y: ty, w: tw });
    ctx.globalAlpha = alpha;
    // Stem from caster head to tag so attribution stays obvious in a clump.
    strokeOutlined(ctx, isUlt ? "#FFE38A" : TEAM_HEX[tag.team], isUlt ? 2.5 : 2, null, () => {
      ctx.beginPath();
      ctx.moveTo(px, py - ANCHOR_Y + 2);
      ctx.lineTo(px, ty + 2);
    });
    if (isUlt) {
      // Unmistakable gold-trimmed Ultimate broadcast pill!
      const ph = 20;
      const pw = tw;
      const bx = Math.round(px - pw / 2);
      const by = Math.round(ty - ph + 2);
      ctx.save();
      ctx.fillStyle = "rgba(10, 12, 20, 0.94)";
      ctx.strokeStyle = "#FFE38A";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(bx, by, pw, ph, 5);
      ctx.fill();
      ctx.stroke();
      // Gold "R" badge chip on left
      ctx.fillStyle = "#F2C14E";
      ctx.beginPath();
      ctx.roundRect(bx + 2, by + 2, 17, ph - 4, 3);
      ctx.fill();
      ctx.fillStyle = "#0B0E16";
      ctx.font = "900 11px Inter, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText("R", bx + 10.5, by + ph / 2 + 0.5);
      // Crisp white skill name
      ctx.fillStyle = "#FFF9E6";
      ctx.font = "800 12px Inter, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(tag.skillName, bx + 24, by + ph / 2 + 0.5);
      ctx.restore();
    } else {
      drawOutlinedText(ctx, label, px, ty, TEAM_HEX[tag.team]);
    }
  }
  ctx.restore();
}

function drawUltPulses(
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
      (state.t - pulse.startedAt) /
        Math.max(1e-6, pulse.endsAt - pulse.startedAt),
    );
    const color = TEAM_HEX[pulse.team];
    const r = 20 + u * 52;
    ctx.save();
    ctx.globalAlpha = 1 - u * 0.9;
    drawEllipseOutline(
      ctx,
      px,
      py,
      r,
      r * 0.48,
      color,
      4,
      false,
      `${color}30`,
    );
    drawEllipseOutline(
      ctx,
      px,
      py,
      r * 0.7,
      r * 0.34,
      color,
      3,
      true,
    );
    ctx.restore();
  }
}

function drawMeleeSmears(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  active: ReturnType<typeof activeEffectsAt>,
): void {
  // During cast of smear skills, blit the frame-matched smear strip.
  for (const tele of active.telegraphs) {
    const unit = state.units[tele.unitId];
    if (!unit) continue;
    const block = assets.vfxAtlases[unit.champ];
    if (!block) continue;
    // Find any smear entry
    for (const [key, entry] of Object.entries(block)) {
      if (!key.includes("smear")) continue;
      // Only while this champ's matching cast is active.
      const frames = smearFrames(entry as VfxEntry);
      if (frames.length === 0) continue;
      const recipeKeys = [
        tele.skillKey === "W" ? "spool-cut-smear" : "",
        tele.skillKey === "R" ? "reeling-cut-smear" : "",
        tele.skillKey === "Q" ? "tide-cleave-smear" : "",
        tele.skillKey === "R" ? "keelbreak-smear" : "",
        tele.skillKey === "Q" ? "shell-slam-smear" : "",
      ].filter(Boolean);
      if (!recipeKeys.includes(key) && !key.includes(tele.skillKey.toLowerCase())) {
        // Match by skill recipe smear field via open cast skill name heuristics
        const skillLower = tele.skillId.toLowerCase();
        const ok =
          (key.includes("spool") && skillLower.includes("spool")) ||
          (key.includes("reeling") && skillLower.includes("reeling")) ||
          (key.includes("tide") && skillLower.includes("tide")) ||
          (key.includes("keel") && skillLower.includes("keel")) ||
          (key.includes("shell") && skillLower.includes("shell"));
        if (!ok) continue;
      }
      const tn = tuneFor(unit.champ, tele.skillId);
      const elapsed = (state.t - tele.startedAt) * tn.timeMul;
      // Approximate body frame from cast progress (atlas ms ~100).
      const bodyFrame = Math.floor(elapsed * 10);
      const hit = frames.find((f) => f.frame === bodyFrame) ??
        frames.find((f) => f.frame <= bodyFrame);
      if (!hit) continue;
      const image = img(assets, unit.champ, hit.file);
      if (!image) continue;
      const { px, py } = world(unit.x, unit.y);
      const [ox, oy] = hit.offset_from_anchor ?? [0, -12];
      const w = image.naturalWidth || image.width;
      const h = image.naturalHeight || image.height;
      const sc = VFX_SCALE * tn.scale;
      const dx = Math.round(px + tn.dx + ox * sc - 9 * sc);
      const dy = Math.round(py + tn.dy + oy * sc - 23 * sc);
      const dw = w * sc;
      const dh = h * sc;
      // Melee smear strips are dark checkered: recolour toward the team colour.
      ctx.save();
      ctx.globalAlpha *= tn.alpha;
      blitTinted(ctx, image, 0, 0, w, h, dx, dy, dw, dh, TEAM_HEX[unit.team]);
      ctx.restore();
    }
  }
}

/** Deterministic ult shake from active pulses (no drawing). */
export function ultShakeAt(
  state: MatchViewState,
): { shakeX: number; shakeY: number } {
  const active = activeEffectsAt(state.effects, state.t);
  let shakeX = 0;
  let shakeY = 0;
  for (const pulse of active.ultPulses) {
    const u = clamp01(
      (state.t - pulse.startedAt) /
        Math.max(1e-6, pulse.endsAt - pulse.startedAt),
    );
    const phase = (state.t * 60) | 0;
    shakeX += ((phase % 3) - 1) * (1 - u) * 1.5;
    shakeY += (((phase * 2) % 3) - 1) * (1 - u) * 1.0;
  }
  return { shakeX, shakeY };
}

/**
 * Remap elapsed ms so the first hit frame lands earlier when windupScale < 1
 * (short Free Fall / Gallows leaps).
 */
function stripElapsedMs(
  def: Wave1StripDef,
  rawElapsedMs: number,
  windupScale?: number,
): number {
  const scale = windupScale ?? 1;
  if (!(scale > 0) || scale >= 0.999) return rawElapsedMs;
  const hitAt = wave1FirstHitMs(def);
  if (hitAt == null || hitAt <= 0) return rawElapsedMs;
  const compressed = hitAt * scale;
  if (rawElapsedMs <= compressed) return rawElapsedMs / scale;
  return hitAt + (rawElapsedMs - compressed);
}

/**
 * Fenwick reed-curtain air art: separate bulrushes on a fixed 5 px pitch
 * (timing note: "2 px stalks every 5 px"). Cell analysis of run frames shows
 * clean 4×34 columns from x=9 — safe to slice without inventing pixels.
 */
const REED_CURTAIN_AIR_SLICE = {
  firstX1: 9,
  width1: 4,
  pitch1: 5,
  count: 17,
} as const;

/** Wall tangent angle: perpendicular to caster → wall centre (screen px). */
function wallTangentAngle(
  footX: number,
  footY: number,
  sourcePx: number | undefined,
  sourcePy: number | undefined,
): number {
  if (sourcePx == null || sourcePy == null) return 0;
  const dx = footX - sourcePx;
  const dy = footY - sourcePy;
  if (Math.hypot(dx, dy) <= 0.5) return 0;
  return Math.atan2(dy, dx) + Math.PI / 2;
}

/**
 * Place upright reed columns along the wall segment. Pixels are never rotated —
 * only the foot of each 4 px slice moves along the tangent.
 */
function blitReedCurtainAirUpright(
  ctx: CanvasRenderingContext2D,
  sheet: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  ax: number,
  ay: number,
  use2x: boolean,
  scale: number,
  footX: number,
  footY: number,
  angle: number,
): void {
  const mul = use2x ? 2 : 1;
  const { firstX1, width1, pitch1, count } = REED_CURTAIN_AIR_SLICE;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  for (let i = 0; i < count; i++) {
    const lx1 = firstX1 + i * pitch1;
    if (lx1 + width1 > sw / mul + 0.5) break;
    const lx = lx1 * mul;
    const lw = width1 * mul;
    // Centre of this reed column relative to the cell anchor (sheet px).
    const centerOff = lx + lw / 2 - ax;
    const along = centerOff * scale;
    const rx = Math.round(footX + cos * along);
    const ry = Math.round(footY + sin * along);
    blitNearest(
      ctx,
      sheet,
      sx + lx,
      sy,
      lw,
      sh,
      Math.round(rx - (lw * scale) / 2),
      Math.round(ry - ay * scale),
      lw * scale,
      sh * scale,
    );
  }
  ctx.restore();
}

function blitWave1Layer(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  champ: string,
  team: Team,
  layer: Wave1Layer,
  footX: number,
  footY: number,
  elapsedMs: number,
  opts: {
    kitRadius?: number;
    orient?: SkillStripOrient;
    aimPx?: number;
    aimPy?: number;
    sourcePx?: number;
    sourcePy?: number;
    clipFrac?: number;
    authoredLengthTiles?: number;
    /** Explicit authored frame index (overrides elapsed-time lookup). */
    frameIndex?: number;
    /** When wall-ground: true draws the rotated ground; false draws upright air. */
    wallRotate?: boolean;
  } = {},
): void {
  const file = team === "blue" ? layer.files.blue : layer.files.red;
  // Prefer authored 2× strip when present (native path; same art as 1××2).
  const file2x = file.replace("-1x.png", "-2x.png");
  const sheet2 = img(assets, champ, file2x);
  const sheet1 = img(assets, champ, file);
  const use2x = !!sheet2;
  const sheet = sheet2 ?? sheet1;
  if (!sheet) return;
  const fi =
    opts.frameIndex != null
      ? Math.max(0, Math.min(layer.frames.length - 1, Math.floor(opts.frameIndex)))
      : wave1FrameAt(layer, elapsedMs);
  const fr = layer.frames[fi]!;
  let [sx, sy, sw, sh] = fr.rect;
  let [ax, ay] = layer.anchor;
  if (use2x) {
    sx *= 2;
    sy *= 2;
    sw *= 2;
    sh *= 2;
    ax *= 2;
    ay *= 2;
  }
  // Integer nearest-neighbour only. Base: 2× of 1× art (or 1× of native 2×).
  // Kit footprint upscale ONLY when the strip carries a kit radius (AoE rings).
  // radius=0 thin lines / walls / leashes stay at authored integer scale —
  // a blanket min-48 used to fatten Fenwick's reed ground into a full-width bar.
  // Draw authored pixels once — no opacity reinforce / self-composite.
  const base = use2x ? 1 : VFX_SCALE;
  const orient = opts.orient ?? "none";
  const kitRadius = opts.kitRadius ?? 0;
  let scale = base;
  if (kitRadius > 0) {
    const kitMin = Math.max(48, Math.ceil(2 * kitRadius * Math.min(TILE_W, TILE_H)));
    if (Math.min(sw, sh) * scale < kitMin) {
      scale = Math.max(scale, Math.ceil(kitMin / Math.min(sw, sh)));
    }
  }
  const dw = sw * scale;
  const dh = sh * scale;

  let angle = 0;
  let mirrorX = false;
  if (orient === "wall-ground") {
    angle = wallTangentAngle(footX, footY, opts.sourcePx, opts.sourcePy);
  } else if (
    (orient === "along-aim" || orient === "toward-aim") &&
    opts.aimPx != null &&
    opts.aimPy != null
  ) {
    const dx = opts.aimPx - footX;
    const dy = opts.aimPy - footY;
    if (Math.hypot(dx, dy) > 0.5) {
      // along-aim: authored +X points at aim (hook / streak).
      // toward-aim: authored faces left (−X) — point −X at aim (tavi-caged / ves-drift).
      angle = Math.atan2(dy, dx) + (orient === "toward-aim" ? Math.PI : 0);
    }
  }
  if (
    orient === "toward-source" &&
    opts.sourcePx != null &&
    opts.sourcePy != null
  ) {
    // Authored chevrons point left (−X); mirror when source is to the right.
    mirrorX = opts.sourcePx >= footX;
  }

  // Reed curtain air: upright slices along the wall — do not rotate pixels.
  if (orient === "wall-ground" && !opts.wallRotate) {
    blitReedCurtainAirUpright(
      ctx,
      sheet,
      sx,
      sy,
      sw,
      sh,
      ax,
      ay,
      use2x,
      scale,
      footX,
      footY,
      angle,
    );
    return;
  }

  // Distance clip (hook bolt / leash / tailwind): authored +X length vs real.
  // Integer nearest-neighbour only — clip shorter casts; do not rescale art.
  let clipW = dw;
  const clipFrac = opts.clipFrac;
  if (orient === "wall-ground" && opts.wallRotate && opts.authoredLengthTiles != null) {
    // Segment length in screen px, centred on the wall foot (matches sim).
    const segW = Math.max(1, Math.round(opts.authoredLengthTiles * TILE_W));
    clipW = Math.min(dw, segW);
  } else if (clipFrac != null && clipFrac > 0 && clipFrac < 1) {
    clipW = Math.max(1, Math.round(dw * clipFrac));
  } else if (
    opts.authoredLengthTiles != null &&
    opts.authoredLengthTiles > 0 &&
    opts.aimPx != null &&
    opts.aimPy != null
  ) {
    const distPx = Math.hypot(opts.aimPx - footX, opts.aimPy - footY);
    const authoredDraw = opts.authoredLengthTiles * TILE_W;
    if (authoredDraw > 1 && distPx > 0 && distPx < authoredDraw) {
      clipW = Math.max(1, Math.round(dw * (distPx / authoredDraw)));
    }
  }

  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.translate(Math.round(footX), Math.round(footY));
  if (angle !== 0) {
    ctx.rotate(angle);
  }
  if (mirrorX) ctx.scale(-1, 1);
  if (clipW < dw) {
    ctx.beginPath();
    if (orient === "wall-ground" && opts.wallRotate) {
      ctx.rect(-clipW / 2, -ay * scale, clipW, dh);
    } else {
      ctx.rect(-ax * scale, -ay * scale, clipW, dh);
    }
    ctx.clip();
  }
  blitNearest(
    ctx,
    sheet,
    sx,
    sy,
    sw,
    sh,
    Math.round(-ax * scale),
    Math.round(-ay * scale),
    sw * scale,
    sh * scale,
  );
  ctx.restore();
}

function stripFoot(
  state: MatchViewState,
  s: SkillStripFx,
): { px: number; py: number; tx: number; ty: number } {
  const unit = s.followId
    ? (state.units[s.followId as keyof typeof state.units] as UnitView | undefined)
    : undefined;
  const tx = unit?.x ?? s.x;
  const ty = unit?.y ?? s.y;
  const { px, py } = world(tx, ty);
  return { px, py, tx, ty };
}

/**
 * Wave-1/2 ground or air strip pass. Ground under bodies; air over.
 */
export function renderWave1StripPass(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  layer: "ground" | "air",
  champFilter?: string,
): void {
  const strips = state.effects.skillStrips.filter(
    (s) =>
      s.startedAt <= state.t &&
      state.t < s.endsAt &&
      (!s.layerOnly || s.layerOnly === layer) &&
      (!champFilter || s.champ === champFilter),
  );
  for (const s of strips) {
    const def = assets.wave1Strips[s.champ]?.[s.slug];
    if (!def) continue;
    const L =
      layer === "ground"
        ? def.ground
        : wave1AirLayer(def, (s.airLayer ?? "air") as Wave1AirVariant);
    if (!L) continue;
    const { px, py } = stripFoot(state, s);
    const rawElapsed = (state.t - s.startedAt) * 1000;
    const scaledElapsed = stripElapsedMs(def, rawElapsed, s.windupScale);
    const elapsedMs =
      L.loop && L.total_ms > 0 ? scaledElapsed % L.total_ms : scaledElapsed;
    const lifeMs = def.end_ms ?? def.total_ms;
    let frameIndex: number | undefined = s.frameOverride;
    if (frameIndex == null && s.frameStart != null) {
      let remaining = Math.max(0, scaledElapsed);
      let fi = Math.max(0, Math.min(L.frames.length - 1, s.frameStart));
      while (fi < L.frames.length - 1) {
        const dur = L.frames[fi]!.ms;
        if (remaining < dur) break;
        remaining -= dur;
        fi += 1;
      }
      frameIndex = fi;
    }
    if (
      frameIndex == null &&
      !L.loop &&
      elapsedMs > lifeMs &&
      elapsedMs > L.total_ms
    ) {
      continue;
    }

    const aimX = s.aimX;
    const aimY = s.aimY;
    const aim =
      aimX != null && aimY != null ? world(aimX, aimY) : undefined;
    let sourcePx: number | undefined;
    let sourcePy: number | undefined;
    if (s.sourceId) {
      const src = state.units[s.sourceId as keyof typeof state.units] as
        | UnitView
        | undefined;
      if (src) {
        const sp = world(src.x, src.y);
        sourcePx = sp.px;
        sourcePy = sp.py;
      }
    }

    const orient = s.orient ?? "none";
    // Wall centre sits on aim; still need the caster for wall tangent.
    if (orient === "wall-ground" && (sourcePx == null || sourcePy == null)) {
      const caster = state.units[s.unitId as keyof typeof state.units] as
        | UnitView
        | undefined;
      if (caster) {
        const sp = world(caster.x, caster.y);
        sourcePx = sp.px;
        sourcePy = sp.py;
      }
    }
    // Kit footprint upscale is for ground rings only — air accents are tiny
    // authored cells (often 26×24); feeding them kitRadius fattened them into
    // huge grey blocks over AoE casts (tavi R cage, ves eye, reed-ring, etc.).
    blitWave1Layer(ctx, assets, s.champ, s.team, L, px, py, elapsedMs, {
      kitRadius: layer === "ground" ? (s.radius ?? 0) : 0,
      orient,
      aimPx: aim?.px,
      aimPy: aim?.py,
      sourcePx,
      sourcePy,
      clipFrac: s.clipFrac,
      authoredLengthTiles: s.authoredLengthTiles,
      frameIndex,
      wallRotate: layer === "ground",
    });
  }
}

/** Pell authored ground strips (Rhythm pips, Skip Shot, Brace, Lock-Key, Lock Mark, Gallery) for HD mode. */
export function renderPellGroundVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  renderWave1StripPass(ctx, assets, state, "ground", "pell");
}

/** Pell authored air layers (Skip Shot, Brace, Lock-Key, Lock Mark, Gallery) for HD mode. */
export function renderPellAirVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  renderWave1StripPass(ctx, assets, state, "air", "pell");
}

/** Teodric Rust-Breaker authored ground strips (shatter, oath-thorns, corrode-wave) for HD mode. */
export function renderTeodricGroundVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  renderWave1StripPass(ctx, assets, state, "ground", "teodric");
}

/** Teodric Rust-Breaker authored air strips (Rust stack pips, disarm) for HD mode. */
export function renderTeodricAirVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  renderWave1StripPass(ctx, assets, state, "air", "teodric");
}

/** Ysol authored ground strips (Inner Peace, Kiln Bell, Karmic Debt, Great Vow) for HD mode. */
export function renderYsolGroundVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  renderWave1StripPass(ctx, assets, state, "ground", "ysol");
}

/** Ysol authored air badges (hit / heal / weaken / global buff marks) for HD mode. */
export function renderYsolAirVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  renderWave1StripPass(ctx, assets, state, "air", "ysol");
}

/** Vashti authored ground strips (Riptide Ring, Tide Pool, Wavecrest, Tidal Wave, Flooded Current) for HD mode. */
export function renderVashtiGroundVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  renderWave1StripPass(ctx, assets, state, "ground", "vashti");
}

/** Vashti authored air layers (Wavecrest spray, Tidal Wave crest, Undertow droplets) for HD mode. */
export function renderVashtiAirVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
): void {
  renderWave1StripPass(ctx, assets, state, "air", "vashti");
}

/**
 * Draw all active VFX over the arena (telegraphs → projectiles → hits →
 * status plates → tags). Ult ring pulses are included; shake is separate.
 */
export function renderVfx(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  opts: RenderVfxOpts,
): void {
  const active = activeEffectsAt(state.effects, state.t);
  const isHd = !!assets.hdTerrain;
  if (isHd) {
    // Option-B Signature Procedural Volumetric VFX air pass
    renderHdVfxAir(ctx, state, ARENA_INTRINSIC.w, opts.height);
    renderHelvarAirVfx(ctx, assets, state);
    renderPellAirVfx(ctx, assets, state);
    renderTeodricAirVfx(ctx, assets, state);
    renderYsolAirVfx(ctx, assets, state);
    renderVashtiAirVfx(ctx, assets, state);
    drawHdStatusPills(ctx, state, active);
    drawSkillTags(ctx, state, active);
    drawDamageNums(ctx, state, active);
    return;
  }
  // Signature ult art replaces the generic R telegraph / smear / projectile.
  const isNewUlt = (champ: string, skillId: string) =>
    hasUltArt(assets.ults, champ) && skillMetaByName(skillId)?.key === "R";
  // Authored Wave-1 strips replace the procedural dashed telegraph.
  const hasWave1Strip = (champ: string, groundFx?: string) =>
    !!groundFx && !!assets.wave1Strips[champ]?.[groundFx];
  active.telegraphs = active.telegraphs.filter(
    (x) => !isNewUlt(x.champ, x.skillId) && !hasWave1Strip(x.champ, x.groundFx),
  );
  active.projectiles = active.projectiles.filter((x) => !isNewUlt(x.champ, x.skillId));
  renderWave1StripPass(ctx, assets, state, "air");
  drawUltPulses(ctx, state, active, opts.height);
  drawCasterFlashes(ctx, state, active);
  drawTelegraphs(ctx, state, active);
  drawMeleeSmears(ctx, assets, state, active);
  drawProjectiles(ctx, assets, state, active);
  drawHitFlashes(ctx, assets, state, active);
  renderHelvarAirVfx(ctx, assets, state);
  drawStatusIcons(ctx, assets, state, active, opts.artScale ?? 2);
  drawSkillTags(ctx, state, active);
  drawDamageNums(ctx, state, active);
}

/** Count active effects — for e2e / debug attributes. */
export function countActiveVfx(state: MatchViewState): number {
  const a = activeEffectsAt(state.effects, state.t);
  return (
    a.telegraphs.length +
    a.projectiles.length +
    a.hitFlashes.length +
    a.statuses.length +
    a.skillTags.length +
    a.ultPulses.length +
    a.casterFlashes.length +
    a.skillStrips.length
  );
}
