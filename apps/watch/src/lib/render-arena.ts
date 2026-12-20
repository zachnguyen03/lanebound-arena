import type { SpriteSource, WatchAssets } from "./assets";
import {
  frameIndexAt,
  variantKey,
  type BodyAnimClip,
  type BodyFrame,
} from "./champ-atlas";
import { sortDrawItems } from "./draw-order";
import { ARENA_INTRINSIC } from "./hud-layout";
import {
  renderHelvarGroundVfx,
  renderPellGroundVfx,
  renderTeodricGroundVfx,
  renderVashtiGroundVfx,
  renderVfx,
  renderWave1StripPass,
  renderYsolGroundVfx,
  ultShakeAt,
} from "./render-vfx";
import { drawHdUnitAttackVfx, hdTraumaShakeAt, renderHdVfxGround, vfxProfile } from "./vfx-hd";
import { computeUnitRigPose, weaponMuzzlePx } from "./champ-rig";
import { padGroundPx } from "./spawn";
import { renderUltPass, type SanctuaryRect } from "./ult-vfx";
import type { MatchViewState, UnitView } from "./types";

const TILE_W = 44;
const TILE_H = 32;
const ANCHOR_Y = 46;
const MOVE_EPS = 1e-4;
/** Terrain is 2×. Authored 18×24 cells blit at 36×48, an integer factor. */
const PLAY_SCALE = 2;

const CHAMP_ACCENT: Record<string, string> = {
  brannoch: "#E8B86A",
  rhedan: "#F08C4A",
  sedge: "#F5C85B",
  tolle: "#6FD4FF",
  kerrig: "#C678FF",
  helvar: "#72CCFF",
  huntress: "#5CE0C0",
  maelis: "#E480FF",
  ysol: "#FF9648",
  saelo: "#A4F0A8",
  calder: "#FF6B35",
  isra: "#FFB454",
  mirren: "#B87BFF",
  ves: "#7CC4FF",
  mott: "#D4B878",
};

function spriteDims(img: SpriteSource): { w: number; h: number } {
  const w = ("naturalWidth" in img ? img.naturalWidth : 0) || img.width;
  const h = ("naturalHeight" in img ? img.naturalHeight : 0) || img.height;
  return { w, h };
}

const silhouetteCache = new WeakMap<SpriteSource, Map<string, HTMLCanvasElement>>();
function getTintedSilhouette(img: SpriteSource, color: string): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  let byCol = silhouetteCache.get(img);
  if (!byCol) silhouetteCache.set(img, (byCol = new Map()));
  let c = byCol.get(color);
  if (c) return c;
  const { w, h } = spriteDims(img);
  if (!w || !h) return null;
  c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const t = c.getContext("2d");
  if (!t) return null;
  t.drawImage(img, 0, 0, w, h);
  t.globalCompositeOperation = "source-in";
  t.fillStyle = color;
  t.fillRect(0, 0, w, h);
  byCol.set(color, c);
  return c;
}

const groundedCache = new WeakMap<SpriteSource, HTMLCanvasElement>();
/** Top-to-bottom value gradient: brighter head/shoulders/weapon, darker grounded boots. */
function getGroundedMini(img: SpriteSource): SpriteSource {
  if (typeof document === "undefined") return img;
  let c = groundedCache.get(img);
  if (c) return c;
  const { w, h } = spriteDims(img);
  if (!w || !h) return img;
  c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const t = c.getContext("2d");
  if (!t) return img;
  t.drawImage(img, 0, 0, w, h);
  t.globalCompositeOperation = "source-atop";
  // Subtle warm top highlight on head/shoulders + darker grounding gradient at boots
  const grad = t.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(255, 246, 224, 0.14)");
  grad.addColorStop(0.38, "rgba(255, 246, 224, 0.03)");
  grad.addColorStop(0.72, "rgba(8, 10, 18, 0)");
  grad.addColorStop(1, "rgba(6, 8, 14, 0.34)");
  t.fillStyle = grad;
  t.fillRect(0, 0, w, h);
  groundedCache.set(img, c);
  return c;
}

function drawHdFloorOverlays(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  W: number,
  H: number,
): void {
  const pulse = 0.5 + 0.5 * Math.sin(state.t * 3.2);
  // Subtle sanctuary atmospheric glows along left (blue) and right (red) edges
  ctx.save();
  const blueGrad = ctx.createLinearGradient(0, 0, 118, 0);
  blueGrad.addColorStop(0, "rgba(77, 163, 255, 0.22)");
  blueGrad.addColorStop(0.75, "rgba(77, 163, 255, 0.06)");
  blueGrad.addColorStop(1, "rgba(77, 163, 255, 0)");
  ctx.fillStyle = blueGrad;
  ctx.fillRect(0, 0, 118, Math.min(512, H));

  const redGrad = ctx.createLinearGradient(W, 0, W - 118, 0);
  redGrad.addColorStop(0, "rgba(245, 71, 122, 0.22)");
  redGrad.addColorStop(0.75, "rgba(245, 71, 122, 0.06)");
  redGrad.addColorStop(1, "rgba(245, 71, 122, 0)");
  ctx.fillStyle = redGrad;
  ctx.fillRect(W - 118, 0, 118, Math.min(512, H));

  // Center objective pit glowing runic outline (cross-stepped perimeter around (528, 256))
  const [zcx, zcy] = assets.worldProps.placements.zone.centre_px;
  const zoneCol =
    state.zoneOwner === "blue"
      ? "#4DA3FF"
      : state.zoneOwner === "red"
        ? "#F5477A"
        : "#F2C14E";
  const zoneRgb =
    state.zoneOwner === "blue"
      ? "77,163,255"
      : state.zoneOwner === "red"
        ? "245,71,122"
        : "242,193,78";

  // Stepped pit rim matching the 3-tile radius cross pit
  const pitPath = () => {
    ctx.beginPath();
    ctx.moveTo(440, 160);
    ctx.lineTo(616, 160);
    ctx.lineTo(616, 192);
    ctx.lineTo(660, 192);
    ctx.lineTo(660, 320);
    ctx.lineTo(616, 320);
    ctx.lineTo(616, 352);
    ctx.lineTo(440, 352);
    ctx.lineTo(440, 320);
    ctx.lineTo(396, 320);
    ctx.lineTo(396, 192);
    ctx.lineTo(440, 192);
    ctx.closePath();
  };
  ctx.save();
  pitPath();
  ctx.fillStyle = `rgba(${zoneRgb}, ${state.zoneOwner ? 0.11 : 0.04 + 0.02 * pulse})`;
  ctx.fill();
  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = `rgba(${zoneRgb}, ${0.32 + 0.16 * pulse})`;
  ctx.lineWidth = 5;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.strokeStyle = zoneCol;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Center golden/team rune seal in the pit
  const sealGrad = ctx.createRadialGradient(zcx, zcy, 2, zcx, zcy, 28);
  sealGrad.addColorStop(0, `rgba(${zoneRgb}, ${0.38 + 0.18 * pulse})`);
  sealGrad.addColorStop(0.55, `rgba(${zoneRgb}, 0.10)`);
  sealGrad.addColorStop(1, `rgba(${zoneRgb}, 0)`);
  ctx.fillStyle = sealGrad;
  ctx.beginPath();
  ctx.arc(zcx, zcy, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(${zoneRgb}, 0.55)`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(zcx, zcy, 15, 10, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Subtle carved floor sockets for orb pads & flank buff shrines
  for (const pad of assets.worldProps.placements.orb_pads) {
    const g = pad.ground_px
      ? { px: pad.ground_px[0], py: pad.ground_px[1] }
      : padGroundPx(pad.tile[0], pad.tile[1]);
    if (g.py >= H) continue;
    ctx.fillStyle = "rgba(8, 12, 18, 0.55)";
    ctx.beginPath();
    ctx.ellipse(g.px, g.py, 13, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(130, 165, 200, 0.30)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  for (const pad of assets.worldProps.placements.buff_pads) {
    const g = pad.ground_px
      ? { px: pad.ground_px[0], py: pad.ground_px[1] }
      : padGroundPx(pad.tile[0], pad.tile[1]);
    if (g.py >= H) continue;
    ctx.fillStyle = "rgba(14, 14, 22, 0.65)";
    ctx.beginPath();
    ctx.ellipse(g.px, g.py + 2, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(242, 193, 78, 0.42)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Capture point tactical zones drawn UNDER champions (alpha base + exact hitbox rim + scrolling dashed ring when unowned/contested)
  for (const p of state.points) {
    const px = p.x * TILE_W;
    const py = p.y * TILE_H;
    const rx = p.r * TILE_W;
    const ry = p.r * TILE_H;
    const rgb = p.owner === "blue" ? "77,163,255" : p.owner === "red" ? "245,71,122" : "235,228,200";
    const hex = p.owner === "blue" ? "#4DA3FF" : p.owner === "red" ? "#F5477A" : "#EBE4C8";

    // Soft radial floor tint
    const pg = ctx.createRadialGradient(px, py, rx * 0.15, px, py, rx);
    pg.addColorStop(0, `rgba(${rgb}, ${p.owner ? 0.14 : 0.06})`);
    pg.addColorStop(0.85, `rgba(${rgb}, ${p.owner ? 0.08 : 0.03})`);
    pg.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dark alpha contrast under-rim for crisp hitbox separation on stone floor
    ctx.strokeStyle = "rgba(8, 11, 18, 0.72)";
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp exact-hitbox outer perimeter (scrolling dash when unowned or contested)
    ctx.strokeStyle = hex;
    ctx.lineWidth = 1.6;
    if (!p.owner || p.contested) {
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -state.t * 28;
    }
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;

    // Live capture progress arc when actively being captured
    if (p.by && (p.progress ?? 0) > 0.02) {
      const capHex = p.by === "blue" ? "#7AC4FF" : "#FF7CA4";
      ctx.strokeStyle = capHex;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.ellipse(
        px,
        py,
        rx - 3,
        ry - 2.2,
        0,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.progress ?? 0),
      );
      ctx.stroke();
    }

    // Contested amber warning pulse ring
    if (p.contested) {
      ctx.save();
      ctx.strokeStyle = `rgba(245, 196, 81, ${(0.55 + 0.35 * pulse).toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(px, py, rx + 3, ry + 2.2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle N / C / S floor emblem + capture % / CONTESTED / LOCKED micro-pill
    ctx.save();
    const isLocked = p.lockedUntil != null && state.t < p.lockedUntil;
    if (isLocked) {
      ctx.fillStyle = "rgba(18, 10, 14, 0.58)";
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#EF4444";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(px - rx * 0.65, py - ry * 0.65);
      ctx.lineTo(px + rx * 0.65, py + ry * 0.65);
      ctx.moveTo(px + rx * 0.65, py - ry * 0.65);
      ctx.lineTo(px - rx * 0.65, py + ry * 0.65);
      ctx.stroke();
    }
    const labelChar = p.id[0]!.toUpperCase();
    ctx.font = '800 13px "Tomorrow", "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = isLocked ? "rgba(248, 113, 113, 0.72)" : `rgba(${rgb}, ${p.owner ? 0.42 : 0.28})`;
    ctx.fillText(labelChar, px, py);
    if (isLocked) {
      const rem = Math.max(1, Math.ceil(p.lockedUntil! - state.t));
      ctx.font = '700 8.5px "Tomorrow", "Segoe UI", sans-serif';
      const tw = 64;
      ctx.fillStyle = "rgba(18, 10, 14, 0.9)";
      ctx.fillRect(px - tw / 2, py + ry - 15, tw, 13);
      ctx.strokeStyle = "#EF4444";
      ctx.lineWidth = 1;
      ctx.strokeRect(px - tw / 2, py + ry - 15, tw, 13);
      ctx.fillStyle = "#FCA5A5";
      ctx.fillText(`LOCKED ${rem}S`, px, py + ry - 8.5);
    } else if (p.contested) {
      ctx.font = '700 8.5px "Tomorrow", "Segoe UI", sans-serif';
      const tw = 56;
      ctx.fillStyle = "rgba(11, 14, 20, 0.82)";
      ctx.fillRect(px - tw / 2, py + ry - 15, tw, 13);
      ctx.strokeStyle = "#F5C451";
      ctx.lineWidth = 1;
      ctx.strokeRect(px - tw / 2, py + ry - 15, tw, 13);
      ctx.fillStyle = "#FDE68A";
      ctx.fillText("CONTESTED", px, py + ry - 8.5);
    } else if (p.by && (p.progress ?? 0) > 0.04 && p.by !== p.owner) {
      const pctTxt = `${Math.round((p.progress ?? 0) * 100)}%`;
      ctx.font = '700 9px "Oxanium", "Segoe UI", sans-serif';
      const tw = 30;
      ctx.fillStyle = "rgba(11, 14, 20, 0.82)";
      ctx.fillRect(px - tw / 2, py + ry - 15, tw, 13);
      ctx.strokeStyle = p.by === "blue" ? "#4DA3FF" : "#F5477A";
      ctx.lineWidth = 1;
      ctx.strokeRect(px - tw / 2, py + ry - 15, tw, 13);
      ctx.fillStyle = "#EEF2F8";
      ctx.fillText(pctTxt, px, py + ry - 8.5);
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawHdPillar(
  ctx: CanvasRenderingContext2D,
  pillarImg: HTMLImageElement,
  dx: number,
  dy: number,
  sw: number,
  sh: number,
): void {
  const cx = dx + sw / 2;
  const footY = dy + sh;
  ctx.save();
  // Grounded ambient drop shadow
  const shGrad = ctx.createRadialGradient(cx + 3, footY - 4, 8, cx + 3, footY - 4, 52);
  shGrad.addColorStop(0, "rgba(4, 6, 12, 0.72)");
  shGrad.addColorStop(0.65, "rgba(4, 6, 12, 0.32)");
  shGrad.addColorStop(1, "rgba(4, 6, 12, 0)");
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.ellipse(cx + 3, footY - 4, 50, 20, 0, 0, Math.PI * 2);
  ctx.fill();

  // Draw sculpted basalt monolith centered cleanly on its 88×75 stone plinth footprint
  const drawW = 84;
  const drawH = 90;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    pillarImg,
    Math.round(cx - drawW / 2),
    Math.round(footY - drawH - 3),
    drawW,
    drawH,
  );
  ctx.restore();
}

function drawHdOrbsAndBuffs(
  ctx: CanvasRenderingContext2D,
  state: MatchViewState,
  H: number,
): void {
  const t = state.t;
  ctx.save();
  for (const orb of state.orbs) {
    if (!orb.up) continue;
    const px = orb.x * TILE_W;
    const py = orb.y * TILE_H;
    if (py >= H) continue;
    const bob = Math.sin(t * 4.2 + px * 0.05) * 2.5;
    const cy = py - 5 + bob;
    // Luminous additive aura
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const g = ctx.createRadialGradient(px, cy, 1, px, cy, 18);
    g.addColorStop(0, "rgba(255, 250, 225, 0.95)");
    g.addColorStop(0.32, "rgba(170, 225, 255, 0.65)");
    g.addColorStop(0.7, "rgba(77, 163, 255, 0.18)");
    g.addColorStop(1, "rgba(77, 163, 255, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, cy, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Solid pearlescent core
    ctx.fillStyle = "#F4FAFF";
    ctx.beginPath();
    ctx.arc(px, cy, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(160, 215, 255, 0.9)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  for (const b of state.buffs) {
    const px = b.x * TILE_W;
    const py = b.y * TILE_H;
    if (py >= H) continue;
    if (b.up) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 4.8);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      // Golden shrine ground bloom
      const fg = ctx.createRadialGradient(px, py, 2, px, py, 30);
      fg.addColorStop(0, `rgba(255, 226, 130, ${0.55 + 0.2 * pulse})`);
      fg.addColorStop(0.55, `rgba(242, 193, 78, ${0.22 + 0.1 * pulse})`);
      fg.addColorStop(1, "rgba(242, 193, 78, 0)");
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.ellipse(px, py + 1, 30, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Volumetric golden light beam rising from the flank shrine
      const beamH = 92;
      const beamW = 24;
      const bg = ctx.createLinearGradient(px, py, px, py - beamH);
      bg.addColorStop(0, `rgba(255, 220, 115, ${0.42 + 0.12 * pulse})`);
      bg.addColorStop(0.45, `rgba(242, 193, 78, ${0.16 + 0.06 * pulse})`);
      bg.addColorStop(1, "rgba(242, 193, 78, 0)");
      ctx.fillStyle = bg;
      ctx.fillRect(px - beamW / 2, py - beamH, beamW, beamH);
      ctx.restore();

      // Golden cross-sigil emblem hovering in the beam
      const sy = py - 14 + Math.sin(t * 3.6) * 2.5;
      ctx.save();
      ctx.strokeStyle = "#1A140A";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(px, sy - 9);
      ctx.lineTo(px, sy + 9);
      ctx.moveTo(px - 6, sy - 2);
      ctx.lineTo(px + 6, sy - 2);
      ctx.stroke();
      ctx.strokeStyle = "#FFE38A";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    } else if (b.nextSpawnAt != null && b.nextSpawnAt > t) {
      const left = Math.ceil(b.nextSpawnAt - t);
      const soon = left <= 10;
      const label = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      ctx.font = `700 ${soon ? 14 : 11}px Tomorrow, Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(11, 14, 20, 0.92)";
      ctx.strokeText(label, px, py - 16);
      ctx.fillStyle = soon ? "#FFE38A" : "rgba(242, 193, 78, 0.72)";
      ctx.fillText(label, px, py - 16);
      if (soon) {
        ctx.strokeStyle = "rgba(255, 226, 130, 0.75)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(px, py + 1, 10 + ((t * 14) % 14), 5 + ((t * 7) % 7), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** Integer nearest-neighbour blit. */
export function blitNearest(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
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
    img,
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

function blitSprite(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  rect: [number, number, number, number],
  anchor: [number, number],
  worldX: number,
  worldY: number,
): void {
  const [sx, sy, sw, sh] = rect;
  blitNearest(
    ctx,
    sheet,
    sx,
    sy,
    sw,
    sh,
    Math.round(worldX - anchor[0]),
    Math.round(worldY - anchor[1]),
  );
}

function blitPlaced(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  frame: {
    rect: [number, number, number, number];
    place_terrain_px?: [number, number];
  },
): void {
  if (!frame.place_terrain_px) return;
  const [sx, sy, sw, sh] = frame.rect;
  const [dx, dy] = frame.place_terrain_px;
  blitNearest(ctx, sheet, sx, sy, sw, sh, dx, dy);
}

export interface RenderArenaOpts {
  /** Canvas buffer height (580 full, or 520 for 720 plinth crop). */
  height?: number;
  /** View-only AI lines. Must not feed the sim. */
  overlays?: boolean;
  /** Skill cast VFX from atlas art. Default on. */
  vfx?: boolean;
  /** Status-icon row scale (handoff §5). */
  artScale?: 1 | 2;
  /** Optional unitId -> player display name for on-arena nameplates. */
  playerNames?: Record<string, string>;
  /** Toggle on-arena player nameplates. */
  showNames?: boolean;
  /** Optional spotlighted unitId (click-to-focus from TeamRail). */
  focusedId?: string | null;
}

/**
 * Draw Layout B into a canvas sized to the display (1056×580 or 1056×520).
 * Props use tile-centre ground points; units use sim poses from the log.
 */
export function renderArena(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  opts: RenderArenaOpts = {},
): void {
  const W = ARENA_INTRINSIC.w;
  const H = opts.height ?? ARENA_INTRINSIC.h;
  const showVfx = opts.vfx !== false;
  const isHd = !!assets.hdTerrain;
  ctx.imageSmoothingEnabled = isHd;
  if (isHd) ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, W, H);

  const shake = showVfx
    ? isHd
      ? hdTraumaShakeAt(state)
      : ultShakeAt(state)
    : { shakeX: 0, shakeY: 0 };

  ctx.save();
  if (shake.shakeX || shake.shakeY) {
    ctx.translate(Math.round(shake.shakeX), Math.round(shake.shakeY));
  }

  // Terrain (source may be taller than crop height — blit top H rows only)
  if (isHd && assets.hdTerrain) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(assets.hdTerrain, 0, 0, W, H, 0, 0, W, H);
    drawHdFloorOverlays(ctx, assets, state, W, H);
  } else {
    blitNearest(ctx, assets.terrain, 0, 0, W, H, 0, 0, W, H);

    const sprites = assets.worldProps.sprites;
    const sheet = assets.propsSheet;

    for (const key of [
      "sanctuary-wash-blue",
      "sanctuary-wash-red",
      "sanctuary-threshold-blue",
      "sanctuary-threshold-red",
    ] as const) {
      const s = sprites[key];
      if (s) blitPlaced(ctx, sheet, s);
    }

    const zoneNeutral = sprites["zone-neutral"];
    if (zoneNeutral) blitPlaced(ctx, sheet, zoneNeutral);
    const zoneMark = sprites["zone-centre-mark"];
    if (zoneMark?.place_terrain_px) {
      blitPlaced(ctx, sheet, zoneMark);
    } else if (zoneMark) {
      // Zone centre is geometric (12.0, 8.0), not a tile-index pad.
      const [cx, cy] = assets.worldProps.placements.zone.centre_px;
      blitSprite(ctx, sheet, zoneMark.rect, zoneMark.anchor, cx, cy);
    }

    const orbDown = assets.worldProps.animations.orb?.down?.frames?.[0];
    if (orbDown) {
      for (const pad of assets.worldProps.placements.orb_pads) {
        const g = pad.ground_px
          ? { px: pad.ground_px[0], py: pad.ground_px[1] }
          : padGroundPx(pad.tile[0], pad.tile[1]);
        blitSprite(ctx, sheet, orbDown.rect, orbDown.anchor, g.px, g.py);
      }
    }
    const buffDown = assets.worldProps.animations.buff?.down?.frames?.[0];
    if (buffDown) {
      for (const pad of assets.worldProps.placements.buff_pads) {
        const g = pad.ground_px
          ? { px: pad.ground_px[0], py: pad.ground_px[1] }
          : padGroundPx(pad.tile[0], pad.tile[1]);
        blitSprite(ctx, sheet, buffDown.rect, buffDown.anchor, g.px, g.py);
      }
    }
  }

  // Signature ult ground layers (and Helvar air-back) sit under the bodies (HD uses volumetric ground VFX).
  const sanctuaries = sanctuaryRects(assets);
  if (showVfx) {
    if (isHd) {
      renderHdVfxGround(ctx, state, assets);
      renderHelvarGroundVfx(ctx, assets, state);
      renderPellGroundVfx(ctx, assets, state);
      renderTeodricGroundVfx(ctx, assets, state);
      renderVashtiGroundVfx(ctx, assets, state);
      renderYsolGroundVfx(ctx, assets, state);
    } else {
      renderUltPass(ctx, assets.ults, state, "ground", sanctuaries);
      // Wave-1 skill ground strips under bodies.
      renderWave1StripPass(ctx, assets, state, "ground");
      renderHelvarGroundVfx(ctx, assets, state);
    }
  }

  const units = Object.values(state.units);
  const items = sortDrawItems([
    ...units.map((unit) => ({
      kind: "unit" as const,
      unit,
      footY: unit.y * TILE_H,
      id: unit.id,
    })),
    ...assets.pillars.map((pillar) => ({
      kind: "pillar" as const,
      pillar,
      footY: pillar.sort_y_px,
      id: pillar.id,
    })),
  ]);

  for (const item of items) {
    if (item.kind === "pillar") {
      const p = item.pillar;
      const [sx, sy, sw, sh] = p.rect;
      const [dx, dy] = p.blit_at_terrain_px;
      // Skip pillars whose blit is entirely below the crop.
      if (dy >= H) continue;
      if (isHd && assets.hdPillar) {
        drawHdPillar(ctx, assets.hdPillar, dx, dy, sw, sh);
      } else {
        blitNearest(ctx, assets.pillarsSheet, sx, sy, sw, sh, dx, dy);
      }
    } else {
      const u = item.unit;
      if (u.alive && (u.buffUntil ?? 0) > state.t) {
        ctx.save();
        if (isHd) ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = "rgba(242, 193, 78, 0.24)";
        ctx.strokeStyle = "rgba(255, 224, 130, 0.9)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(u.x * TILE_W, u.y * TILE_H + 2, 24, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      if (isHd) {
        drawUnitHd(ctx, assets, state, u, opts);
      } else {
        drawUnit(ctx, assets, state, u);
      }
    }
  }

  if (isHd) {
    drawHdOrbsAndBuffs(ctx, state, H);
  } else {
    ctx.imageSmoothingEnabled = false;
    for (const orb of state.orbs) {
      if (!orb.up) continue;
      const px = orb.x * TILE_W;
      const py = orb.y * TILE_H;
      if (py >= H) continue;
      ctx.fillStyle = "#F2C14E";
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // exp cadence: live buff glow, spawn countdown on the pad.
    for (const b of state.buffs) {
      const px = b.x * TILE_W;
      const py = b.y * TILE_H;
      if (py >= H) continue;
      if (b.up) {
        const pulse = 0.5 + 0.5 * Math.sin(state.t * 6);
        ctx.fillStyle = `rgba(178, 107, 255, ${0.25 + 0.25 * pulse})`;
        ctx.beginPath();
        ctx.arc(px, py, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#C79BFF";
        ctx.beginPath();
        ctx.moveTo(px, py - 8);
        ctx.lineTo(px + 6, py);
        ctx.lineTo(px, py + 8);
        ctx.lineTo(px - 6, py);
        ctx.closePath();
        ctx.fill();
      } else if (b.nextSpawnAt != null && b.nextSpawnAt > state.t) {
        const left = Math.ceil(b.nextSpawnAt - state.t);
        const soon = left <= 10;
        const label = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
        ctx.font = `bold ${soon ? 16 : 12}px Tomorrow, sans-serif`;
        ctx.textAlign = "center";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(11, 14, 20, 0.9)";
        ctx.strokeText(label, px, py - 22);
        ctx.fillStyle = soon ? "#E7D2FF" : "rgba(199, 155, 255, 0.7)";
        ctx.fillText(label, px, py - 22);
        if (soon) {
          ctx.strokeStyle = "rgba(199, 155, 255, 0.8)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(px, py, 6 + (state.t * 8) % 10, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }
  // exp/objectives: capture points (legacy pixel mode; HD draws them under champions in drawHdFloorOverlays).
  if (!isHd) {
    for (const p of state.points) {
      const col = p.owner === "blue" ? "77,163,255" : p.owner === "red" ? "245,71,122" : "235,235,220";
      ctx.fillStyle = `rgba(${col},${p.owner ? 0.18 : 0.08})`;
      ctx.strokeStyle = `rgba(${col},0.85)`;
      ctx.lineWidth = 2;
      ctx.setLineDash(p.owner ? [] : [6, 4]);
      ctx.beginPath();
      ctx.ellipse(p.x * TILE_W, p.y * TILE_H, p.r * TILE_W, p.r * TILE_H, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  if (state.zoneOwner && state.points.length === 0) {
    const c = assets.worldProps.placements.zone.centre_px;
    ctx.strokeStyle = state.zoneOwner === "blue" ? "#4DA3FF" : "#F5477A";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c[0], c[1], 44, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (opts.overlays) {
    ctx.lineWidth = 1;
    for (const unit of Object.values(state.units)) {
      if (!unit.targetId) continue;
      const tgt = state.units[unit.targetId as keyof typeof state.units];
      if (!tgt) continue;
      ctx.strokeStyle = unit.team === "blue" ? "#4DA3FF" : "#F5477A";
      ctx.beginPath();
      ctx.moveTo(unit.x * TILE_W, unit.y * TILE_H);
      ctx.lineTo(tgt.x * TILE_W, tgt.y * TILE_H);
      ctx.stroke();
    }
  }

  // Ult air layers + kill bursts over bodies, then the rest of the VFX
  // (status plates last, so ult CC plates stay on top).
  if (showVfx) {
    if (!isHd) renderUltPass(ctx, assets.ults, state, "air", sanctuaries);
    renderVfx(ctx, assets, state, { height: H, artScale: opts.artScale });

    // Signature 2.0 arena overlays: Royal Sanctuary, Orbital Lightning, Finals Poise Time Freeze
    if (state.sanctuary && state.t < state.sanctuary.until) {
      const cx = 12 * TILE_W;
      const cy = 8 * TILE_H;
      const pulse = 0.5 + 0.5 * Math.sin(state.t * 6);
      const col = state.sanctuary.team === "blue" ? "rgba(96, 195, 255, 0.22)" : "rgba(255, 196, 77, 0.22)";
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 2.3 * TILE_W, 2.3 * TILE_H, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 224, 118, ${0.55 + 0.35 * pulse})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -state.t * 36;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    // Smoke Drink (Calder W): layered billowing volumetric smoke cloud with drifting puffs & warm ash embers
    if (state.smokeClouds?.length) {
      for (const z of state.smokeClouds) {
        if (state.t >= z.until) continue;
        const left = Math.min(1, (z.until - state.t) / 0.6);
        const zx = z.x * TILE_W;
        const zy = z.y * TILE_H;
        const rx = z.r * TILE_W;
        const ry = z.r * TILE_H;
        ctx.save();
        ctx.globalAlpha = left;
        // Dense charcoal core gradient
        const grad = ctx.createRadialGradient(zx, zy, rx * 0.12, zx, zy, rx);
        grad.addColorStop(0, "rgba(24, 28, 38, 0.72)");
        grad.addColorStop(0.58, "rgba(68, 76, 92, 0.54)");
        grad.addColorStop(0.88, "rgba(136, 146, 162, 0.30)");
        grad.addColorStop(1, "rgba(148, 158, 174, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(zx, zy, rx * 1.06, ry * 1.06, 0, 0, Math.PI * 2);
        ctx.fill();
        // Billowing drifting smoke puffs
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2 + state.t * (i % 2 === 0 ? 0.45 : -0.35);
          const distF = 0.42 + 0.24 * Math.sin(state.t * 1.7 + i * 1.9);
          const px = zx + Math.cos(ang) * rx * distF;
          const py = zy + Math.sin(ang) * ry * distF;
          const pr = (0.34 + 0.08 * Math.sin(state.t * 2.4 + i)) * rx;
          const pg = ctx.createRadialGradient(px, py, 2, px, py, pr);
          pg.addColorStop(0, i % 3 === 0 ? "rgba(186, 194, 206, 0.34)" : "rgba(92, 100, 116, 0.38)");
          pg.addColorStop(1, "rgba(60, 68, 82, 0)");
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.ellipse(px, py, pr, pr * 0.78, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        // Subtle warm Calder ash embers inside the cloud
        ctx.fillStyle = "rgba(255, 148, 77, 0.65)";
        for (let i = 0; i < 5; i++) {
          const ex = zx + Math.sin(state.t * 1.3 + i * 2.1) * rx * 0.55;
          const ey = zy + Math.cos(state.t * 1.1 + i * 1.7) * ry * 0.45 - ((state.t * 14 + i * 9) % 14);
          ctx.beginPath();
          ctx.arc(ex, ey, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        // Crisp stealth perimeter ring + label
        ctx.strokeStyle = z.team === "blue" ? "rgba(130, 196, 255, 0.62)" : "rgba(255, 142, 174, 0.62)";
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.lineDashOffset = -state.t * 22;
        ctx.beginPath();
        ctx.ellipse(zx, zy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '800 8.5px "Oxanium", "Segoe UI", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(226, 232, 240, 0.85)";
        ctx.fillText("SMOKE", zx, zy - ry + 9);
        ctx.restore();
      }
    }
    // Champion setups: Brannoch W Cairn Toss parabolic arc & Torun R Lock-Tide surf wake
    if (state.flightArcs?.length) {
      for (const a of state.flightArcs) {
        if (state.t < a.startedAt || state.t > a.endsAt) continue;
        const u = Math.min(1, (state.t - a.startedAt) / Math.max(0.01, a.endsAt - a.startedAt));
        const x0 = a.fromX * TILE_W, y0 = a.fromY * TILE_H;
        const x1 = a.toX * TILE_W, y1 = a.toY * TILE_H;
        const mx = (x0 + x1) * 0.5;
        const my = (y0 + y1) * 0.5 - (a.kind === "throw" ? 42 : 12);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = Math.max(0, 1 - u * 0.85);
        ctx.strokeStyle = a.kind === "throw" ? "#F5B952" : "#5EEAD4";
        ctx.lineWidth = a.kind === "throw" ? 3 : 4;
        ctx.setLineDash(a.kind === "throw" ? [6, 4] : [10, 4]);
        ctx.beginPath();
        ctx.moveTo(x0, y0 - 12);
        ctx.quadraticCurveTo(mx, my, x1, y1 - 12);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = a.kind === "throw" ? "rgba(245, 185, 82, 0.8)" : "rgba(94, 234, 212, 0.75)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x1, y1, 22 * (1 - u * 0.3), 12 * (1 - u * 0.3), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    // 28-Card Revamp: Armor/MR Shred Zones (corrosive purple-green pulsing ground rings!)
    if (state.shredZones?.length) {
      for (const z of state.shredZones) {
        if (state.t >= z.until) continue;
        const zx = z.x * TILE_W;
        const zy = z.y * TILE_H;
        const pulse = 0.5 + 0.5 * Math.sin(state.t * 7);
        ctx.save();
        ctx.fillStyle = "rgba(168, 85, 247, 0.16)";
        ctx.beginPath();
        ctx.ellipse(zx, zy, z.r * TILE_W, z.r * TILE_H, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(192, 132, 252, ${0.55 + 0.35 * pulse})`;
        ctx.lineWidth = 2.6;
        ctx.setLineDash([7, 5]);
        ctx.lineDashOffset = state.t * 28;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '800 9px "Oxanium", "Segoe UI", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#E9D5FF";
        ctx.fillText(`-${Math.round(z.shred * 100)}% ARM/MR`, zx, zy - z.r * TILE_H + 10);
        ctx.restore();
      }
    }
    // 28-Card Revamp: Colossus Slam / Crushing Shockwave / Kraken Burst expanding rings
    if (state.procBursts?.length) {
      for (const b of state.procBursts) {
        if (state.t < b.startedAt || state.t > b.endsAt) continue;
        const u = (state.t - b.startedAt) / Math.max(0.01, b.endsAt - b.startedAt);
        const bx = b.x * TILE_W;
        const by = b.y * TILE_H;
        const col =
          b.kind === "kraken_burst" || b.kind === "updraft_land"
            ? "#38BDF8"
            : b.kind === "crushing_shock" || b.kind === "throw_land"
              ? "#F59E0B"
              : b.kind === "seawall_pull"
                ? "#0EA5E9"
                : b.kind === "wall_pin"
                  ? "#34D399"
                  : b.kind === "thunderstrike"
                    ? "#7DF9FF"
                    : b.kind === "overload"
                      ? "#38E8FF"
                      : b.kind === "claim_steal"
                        ? "#FACC15"
                        : b.kind === "tilt_respawn"
                          ? "#FB7185"
                          : "#F97316";
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = Math.max(0, 1 - u);
        if (b.kind === "seawall_pull") {
          const pullR = Math.max(0.2, 1 - u * 0.78);
          ctx.strokeStyle = "#38BDF8";
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.ellipse(bx, by, b.r * TILE_W * pullR, b.r * TILE_H * pullR, 0, 0, Math.PI * 2);
          ctx.stroke();
          for (let i = 0; i < 6; i++) {
            const ang = (i / 6) * Math.PI * 2 + u * 1.4;
            const rOut = pullR * 1.05;
            const rIn = Math.max(0.12, pullR - 0.34);
            ctx.beginPath();
            ctx.moveTo(bx + Math.cos(ang) * b.r * TILE_W * rOut, by + Math.sin(ang) * b.r * TILE_H * rOut);
            ctx.lineTo(bx + Math.cos(ang + 0.25) * b.r * TILE_W * rIn, by + Math.sin(ang + 0.25) * b.r * TILE_H * rIn);
            ctx.stroke();
          }
        } else {
          ctx.strokeStyle = col;
          ctx.lineWidth = 4 * (1 - u) + 1.2;
          ctx.beginPath();
          ctx.ellipse(bx, by, b.r * TILE_W * (0.35 + 0.65 * u), b.r * TILE_H * (0.35 + 0.65 * u), 0, 0, Math.PI * 2);
          ctx.stroke();
          if (b.kind === "wall_pin") {
            ctx.strokeStyle = "#FDE68A";
            ctx.lineWidth = 2.5;
            for (let i = 0; i < 6; i++) {
              const ang = (i / 6) * Math.PI * 2;
              const len = 14 + 22 * u;
              ctx.beginPath();
              ctx.moveTo(bx, by - 14);
              ctx.lineTo(bx + Math.cos(ang) * len, by - 14 + Math.sin(ang) * len * 0.65);
              ctx.stroke();
            }
          }
        }
        ctx.restore();
      }
    }
    // Gamble v2: Rival's Claim tether / Selfless Pact beam
    for (const l of state.cardLinks ?? []) {
      if (state.t < l.startedAt || state.t > l.endsAt) continue;
      const a = state.units[l.fromId];
      const bu = l.toId ? state.units[l.toId] : null;
      const tx = bu ? bu.x : l.toX;
      const ty = bu ? bu.y : l.toY;
      if (!a || tx == null || ty == null || Number.isNaN(tx) || Number.isNaN(ty)) continue;
      const u = (state.t - l.startedAt) / Math.max(0.01, l.endsAt - l.startedAt);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = Math.max(0, 1 - u);
      ctx.strokeStyle = l.kind === "claim" ? "#F43F5E" : "#6EE7B7";
      ctx.lineWidth = 3;
      if (l.kind === "claim") ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(a.x * TILE_W, a.y * TILE_H - 20);
      ctx.lineTo(tx * TILE_W, ty * TILE_H - 20);
      ctx.stroke();
      ctx.restore();
    }
    if (state.lightningBolts?.length) {
      for (const b of state.lightningBolts) {
        if (state.t < b.startedAt || state.t > b.endsAt) continue;
        const u = 1 - (state.t - b.startedAt) / Math.max(0.01, b.endsAt - b.startedAt);
        const bx = b.x * TILE_W;
        const by = b.y * TILE_H;
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = Math.min(1, u * 1.4);
        ctx.strokeStyle = "#7DF9FF";
        ctx.lineWidth = 6 * u + 2;
        ctx.beginPath();
        ctx.moveTo(bx + 12, 0);
        ctx.lineTo(bx - 9, by * 0.38);
        ctx.lineTo(bx + 10, by * 0.72);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 2.5 * u + 1;
        ctx.stroke();
        ctx.fillStyle = "rgba(180, 250, 255, 0.55)";
        ctx.beginPath();
        ctx.ellipse(bx, by, 26 * (1.2 - u * 0.5), 11 * (1.2 - u * 0.5), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    if (state.timeFreezeUntil != null && state.t < state.timeFreezeUntil) {
      const rem = Math.max(0, state.timeFreezeUntil - state.t);
      ctx.save();
      ctx.fillStyle = `rgba(255, 212, 92, ${Math.min(0.16, rem * 0.12)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(255, 224, 118, 0.65)";
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, W - 6, H - 6);
      ctx.font = '900 18px "Oxanium", "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#FFE89E";
      ctx.fillText(`⏱ TIME FREEZE · ${rem.toFixed(1)}s`, W / 2, 16);
      ctx.restore();
    }
  }

  ctx.restore();
}

function sanctuaryRects(assets: WatchAssets): SanctuaryRect[] {
  const out: SanctuaryRect[] = [];
  for (const team of ["blue", "red"] as const) {
    const s = assets.worldProps.sprites[`sanctuary-wash-${team}`];
    if (!s?.place_terrain_px) continue;
    out.push({
      team,
      x: s.place_terrain_px[0],
      y: s.place_terrain_px[1],
      w: s.rect[2],
      h: s.rect[3],
    });
  }
  return out;
}

function clipDuration(clip: BodyAnimClip | undefined, fallback: number): number {
  if (!clip || clip.n <= 0) return fallback;
  return (clip.n * clip.ms) / 1000;
}

function findClip(
  animations: Record<string, Record<string, BodyAnimClip>>,
  name: string,
  variant: string,
): BodyAnimClip | undefined {
  const aliases: Record<string, string[]> = {
    move: ["move", "walk"],
    walk: ["walk", "move"],
    cast: ["cast", "skill", "spawn"],
    skill: ["skill", "cast", "spawn"],
    dash: ["dash", "skill", "cast"],
    attack: ["attack"],
    death: ["death", "burst"],
  };
  const names = aliases[name] ?? [name];
  const teamOnly = variant.includes("-") ? variant.split("-")[0]! : variant;
  for (const n of names) {
    const clip =
      animations[n]?.[variant] ??
      animations[n]?.[teamOnly] ??
      animations[n]?.[`${teamOnly}-right`] ??
      animations[n]?.[`${teamOnly}-left`];
    if (clip && clip.frames.length > 0) return clip;
  }
  return undefined;
}

function pickBodyAnim(
  unit: UnitView,
  now: number,
  attackDurS: number,
  hitDurS: number,
): { name: string; startedAt: number } {
  if (!unit.alive && unit.deathStartedAt != null) {
    return { name: "death", startedAt: unit.deathStartedAt };
  }
  if (
    unit.alive &&
    unit.castStartedAt != null &&
    now - unit.castStartedAt < Math.max(unit.castDur, 0.2)
  ) {
    const skill = (unit.castSkill ?? "").toLowerCase();
    if (skill.includes("dash")) {
      return { name: "dash", startedAt: unit.castStartedAt };
    }
    if (skill === "auto" || skill === "attack") {
      return { name: "attack", startedAt: unit.castStartedAt };
    }
    return { name: "cast", startedAt: unit.castStartedAt };
  }
  if (
    unit.alive &&
    unit.attackStartedAt != null &&
    now - unit.attackStartedAt < attackDurS
  ) {
    return { name: "attack", startedAt: unit.attackStartedAt };
  }
  if (
    unit.alive &&
    unit.hitStartedAt != null &&
    now - unit.hitStartedAt < hitDurS
  ) {
    return { name: "hit", startedAt: unit.hitStartedAt };
  }
  const moving =
    Math.abs(unit.vx) > MOVE_EPS || Math.abs(unit.vy) > MOVE_EPS;
  if (moving) return { name: "move", startedAt: 0 };
  return { name: "idle", startedAt: 0 };
}

function drawBodyFrame(
  ctx: CanvasRenderingContext2D,
  sheet: SpriteSource,
  frame: BodyFrame,
  footX: number,
  footY: number,
  sourceScale: number,
): void {
  const [x, y, w, h] = frame.rect;
  const [ax, ay] = frame.anchor;
  blitNearest(
    ctx,
    sheet,
    x * sourceScale,
    y * sourceScale,
    w * sourceScale,
    h * sourceScale,
    Math.round(footX - ax * PLAY_SCALE),
    Math.round(footY - ay * PLAY_SCALE),
    w * PLAY_SCALE,
    h * PLAY_SCALE,
  );
}

function drawUnit(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  unit: UnitView,
): void {
  const px = unit.x * TILE_W;
  const py = unit.y * TILE_H;
  const isDecoy = unit.champ === "decoy";
  const teamColor = unit.team === "blue" ? "#4DA3FF" : "#F5477A";

  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.ellipse(px, py, 14, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(px, py, 16, 7, 0, 0, Math.PI * 2);
  ctx.stroke();

  if (isDecoy && unit.alive) {
    ctx.save();
    ctx.strokeStyle = "rgba(248, 206, 92, 0.85)";
    ctx.lineWidth = 1.5;
    if (typeof ctx.setLineDash === "function") ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.ellipse(px, py, 19, 8.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const atlas = assets.bodyAtlases[unit.champ] ?? (isDecoy ? assets.bodyAtlases.hobb : undefined);
  const sheet = assets.bodySheets[unit.champ] ?? (isDecoy ? assets.bodySheets.hobb : undefined);
  const sourceScale =
    assets.sheetScale[unit.champ] ?? (isDecoy ? assets.sheetScale.hobb : undefined) ?? 1;
  if (atlas && sheet) {
    const variant = variantKey(unit.team, unit.facing);
    const attackClip = findClip(atlas.animations, "attack", variant);
    const hitClip = findClip(atlas.animations, "hit", variant);
    const { name, startedAt } = pickBodyAnim(
      unit,
      state.t,
      clipDuration(attackClip, 0.5),
      clipDuration(hitClip, 0.25),
    );
    // Quill Thousand Folds: swap body to ult (paper cut-out) for phased ticks 2–13.
    let animName = name;
    let animStartedAt = startedAt;
    if (unit.champ === "quill" && unit.alive) {
      const fold = state.effects.skillStrips.find(
        (s) =>
          s.slug === "quill-thousand-folds" &&
          s.unitId === unit.id &&
          s.startedAt <= state.t &&
          state.t < s.endsAt &&
          state.t - s.startedAt >= 0.2 &&
          state.t - s.startedAt < 1.4,
      );
      if (fold) {
        animName = "ult";
        animStartedAt = fold.startedAt + 0.2;
      }
    }
    const clip =
      findClip(atlas.animations, animName, variant) ??
      findClip(atlas.animations, name, variant) ??
      findClip(atlas.animations, "idle", variant);
    if (name === "dash") {
      const after =
        assets.artImages[
          `${unit.champ}/sheets/dash-afterimage-${unit.team}.png`
        ];
      if (after) {
        ctx.globalAlpha = 0.4;
        drawBodyFrame(
          ctx,
          after,
          { i: 0, rect: [1, 1, 18, 24], anchor: [9, 23], hit: false },
          px - 8,
          py,
          1,
        );
        ctx.globalAlpha = 1;
      }
    }
    if (clip && clip.frames.length > 0) {
      const fi = frameIndexAt(clip, animStartedAt, state.t);
      const frame = clip.frames[fi] ?? clip.frames[clip.frames.length - 1]!;
      if (isDecoy) {
        ctx.save();
        ctx.globalAlpha *= 0.88;
        drawBodyFrame(ctx, sheet, frame, px, py, sourceScale);
        ctx.restore();
      } else {
        drawBodyFrame(ctx, sheet, frame, px, py, sourceScale);
      }
    }
    const falcon = assets.artImages[`${unit.champ}/sheets/falcon.png`];
    if (falcon && unit.alive) {
      const fi = Math.floor(state.t * 8) % 3;
      drawBodyFrame(
        ctx,
        falcon,
        {
          i: fi,
          rect: [1 + fi * 11, 1, 10, 8],
          anchor: [5, 6],
          hit: false,
        },
        px + (fi - 1) * 8,
        py - 28,
        1,
      );
    }
  } else {
    // Explicit labelled circle — missing art, not a silent dummy swap.
    ctx.fillStyle = unit.alive ? "#1A2130" : "#2A303C";
    ctx.beginPath();
    ctx.arc(px, py - 16, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#EEF2F8";
    ctx.font = "bold 8px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(unit.champ.slice(0, 4).toUpperCase(), px, py - 16);
  }

  if (unit.alive) {
    const barW = 36;
    const barH = 5;
    const bx = Math.round(px - barW / 2);
    const by = Math.round(py - ANCHOR_Y - 8);
    ctx.fillStyle = isDecoy ? "#D8A860" : "#0B0E14";
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
    const frac = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
    ctx.fillStyle = teamColor;
    ctx.fillRect(bx, by, Math.round(barW * frac), barH);
    // Recent damage: a white chunk that holds 0.5 s after the last hit, then fades.
    const since = state.t - (unit.chipAt ?? -9);
    if (unit.chipHp !== undefined && unit.chipHp > unit.hp && since >= 0 && since < 0.9) {
      const chip = Math.max(0, Math.min(1, unit.chipHp / unit.maxHp));
      ctx.save();
      ctx.globalAlpha = since < 0.5 ? 0.95 : 0.95 * (1 - (since - 0.5) / 0.4);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(bx + Math.round(barW * frac), by, Math.max(1, Math.round(barW * (chip - frac))), barH);
      ctx.restore();
    }
  }
}

/**
 * Option-B 2.5D stylized unit renderer with procedural motion (breathing,
 * walk stride bob/tilt, directional attack lunge + weapon crescent slash,
 * cast rune pulse, dash afterimages, white silhouette hit-flash, death fade).
 */
function drawUnitHd(
  ctx: CanvasRenderingContext2D,
  assets: WatchAssets,
  state: MatchViewState,
  unit: UnitView,
  opts?: RenderArenaOpts,
): void {
  const px = unit.x * TILE_W;
  const py = unit.y * TILE_H;
  const isDecoy = unit.champ === "decoy";
  const teamColor = unit.team === "blue" ? "#4DA3FF" : "#F5477A";
  const teamLight = unit.team === "blue" ? "#A6D6FF" : "#FF9EB8";
  const teamRgb = unit.team === "blue" ? "77,163,255" : "245,71,122";
  const accent = vfxProfile(isDecoy ? "hobb" : unit.champ).primary ?? CHAMP_ACCENT[unit.champ] ?? teamColor;
  const dir = unit.facing === "left" ? -1 : 1;
  const phase = unit.id.charCodeAt(unit.id.length - 1) * 1.7;

  const { name: anim, startedAt } = pickBodyAnim(unit, state.t, 0.34, 0.20);
  const age = Math.max(0, state.t - startedAt);

  // Death fade-out
  let deathAlpha = 1;
  let deathSink = 0;
  if (!unit.alive) {
    const du = Math.min(1, age / 0.5);
    deathAlpha = Math.max(0, 1 - du);
    deathSink = du * 10;
    if (deathAlpha <= 0.02) return;
  }

  // Per-champion 2.5D procedural rig pose (synced to exact anticipation, release, hitstop & recoil!)
  const rigPose = computeUnitRigPose(unit, state.t, anim, startedAt, dir, phase);
  const offX = rigPose.offX;
  const offY = rigPose.offY + deathSink;
  const rot = rigPose.rot;
  const skewX = rigPose.skewX;
  const scaleX = rigPose.scaleX;
  const scaleY = rigPose.scaleY;
  const hitFlash = rigPose.hitFlash;
  const atkSlash = rigPose.atkSlash;
  const castCharge = rigPose.castCharge;
  const smearAlpha = rigPose.smearAlpha;
  const slamDust = rigPose.slamDust;

  ctx.save();
  ctx.globalAlpha = deathAlpha;

  // 1. Soft radial contact shadow
  const shGrad = ctx.createRadialGradient(px, py + 1, 2, px, py + 1, 22);
  shGrad.addColorStop(0, "rgba(4, 6, 12, 0.72)");
  shGrad.addColorStop(0.65, "rgba(4, 6, 12, 0.32)");
  shGrad.addColorStop(1, "rgba(4, 6, 12, 0)");
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.ellipse(px, py + 1, 22, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Luminous 2.5D team ring under feet
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const ringGrad = ctx.createRadialGradient(px, py + 1, 8, px, py + 1, 24);
  ringGrad.addColorStop(0, `rgba(${teamRgb}, 0.06)`);
  ringGrad.addColorStop(0.68, `rgba(${teamRgb}, 0.34)`);
  ringGrad.addColorStop(1, `rgba(${teamRgb}, 0)`);
  ctx.fillStyle = ringGrad;
  ctx.beginPath();
  ctx.ellipse(px, py + 1, 24, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = teamColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(px, py + 1, 18, 8, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle facing highlight arc on the front edge of the ring
  ctx.strokeStyle = teamLight;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(
    px,
    py + 1,
    18,
    8,
    0,
    dir > 0 ? -0.55 : Math.PI - 0.55,
    dir > 0 ? 0.55 : Math.PI + 0.55,
  );
  ctx.stroke();

  // Decoy golden-straw dashed outer cue ring (preserves team ring inside)
  if (isDecoy && unit.alive) {
    ctx.save();
    ctx.strokeStyle = "rgba(248, 206, 92, 0.85)";
    ctx.lineWidth = 1.6;
    if (typeof ctx.setLineDash === "function") ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.ellipse(px, py + 1, 22, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Click-to-Spotlight beacon ring when player is focused from the TeamRail
  if (unit.alive && opts?.focusedId === unit.id) {
    const spin = state.t * 2.2;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    // Subtle vertical spotlight shaft
    const beam = ctx.createLinearGradient(px, py - 95, px, py + 6);
    beam.addColorStop(0, "rgba(255, 232, 130, 0)");
    beam.addColorStop(1, "rgba(255, 232, 130, 0.24)");
    ctx.fillStyle = beam;
    ctx.fillRect(px - 22, py - 95, 44, 101);
    // Rotating outer target reticle
    ctx.strokeStyle = "#FFE47A";
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 5]);
    ctx.lineDashOffset = -spin * 18;
    ctx.beginPath();
    ctx.ellipse(px, py + 1, 27, 12.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Track Ultimate Ready state (level >= 5 & R off cooldown) for golden flame aura + HP badge
  const ultReady =
    unit.alive &&
    unit.level >= 5 &&
    (unit.rReadyAt == null || state.t >= unit.rReadyAt);

  // Expanding casting rune circle when casting (synced strictly to unit.castDur)
  if (unit.alive && anim === "cast") {
    const cu = Math.min(1, age / Math.max(0.16, unit.castDur || 0.4));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = (1 - cu * 0.65) * 0.85;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = -state.t * 50;
    ctx.beginPath();
    ctx.ellipse(px, py + 1, 20 + cu * 16, 9 + cu * 7, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Heavy overhead slam ground impact dust ring (Brannoch, Garrow, Ostra, Hobb, Torun, Teodric)
  if (unit.alive && slamDust > 0.05) {
    const du = 1 - slamDust;
    const rx = 18 + du * 24;
    const ry = 7 + du * 10;
    ctx.save();
    ctx.globalAlpha = slamDust * 0.62;
    ctx.strokeStyle = "rgba(218, 198, 168, 0.75)";
    ctx.lineWidth = 2.4 * slamDust;
    ctx.beginPath();
    ctx.ellipse(px + dir * 10, py + 2, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Unit body: 4-pose articulated strip if available, else 2.5D miniature cutout, else painted standee
  const poseStrip =
    assets.mini25dPoses?.[unit.champ] ?? (isDecoy ? assets.mini25dPoses?.hobb : null) ?? null;
  const mini =
    poseStrip ?? assets.mini25d?.[unit.champ] ?? (isDecoy ? assets.mini25d?.hobb : undefined);
  // Pose index for 4-frame strip: 0=idle, 1=windup, 2=strike/release, 3=cast
  let poseIdx = 0;
  if (poseStrip && unit.alive) {
    const releaseAge = unit.castReleasedAt != null ? state.t - unit.castReleasedAt : 99;
    const upcomingDt = unit.upcomingAttackAt != null ? unit.upcomingAttackAt - state.t : -1;
    if (anim === "cast") {
      poseIdx = 3;
    } else if (anim === "attack" || (releaseAge >= 0 && releaseAge < 0.20)) {
      poseIdx = 2;
    } else if (upcomingDt > 0 && upcomingDt <= 0.18) {
      poseIdx = 1;
    }
  }
  // When using real articulated poses (1/2/3), soften body tilt/shear so sculpted limb motion leads!
  const poseDamp = poseStrip && poseIdx > 0 ? 0.45 : 1;
  const effRot = rot * poseDamp;
  const effSkew = skewX * poseDamp;
  const drawSize = unit.monarch || unit.ascendedMvp || unit.convergenceCrown ? 70 : 62;
  const drawMiniAt = (
    src: CanvasImageSource,
    dx: number,
    dy: number,
    a: number,
    r: number,
    sx: number,
    sy: number,
    sk = effSkew,
  ) => {
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate(dx, dy);
    // Foot-anchored horizontal shear bends upper torso/weapon forward while boots stay planted!
    if (sk) ctx.transform(1, 0, -sk, 1, 0, 0);
    ctx.rotate(r);
    ctx.scale(dir * sx, sy);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (poseStrip) {
      const fullW = (src as HTMLImageElement).naturalWidth || (src as HTMLCanvasElement).width || 512;
      const fullH = (src as HTMLImageElement).naturalHeight || (src as HTMLCanvasElement).height || 128;
      const cellW = Math.floor(fullW / 4);
      ctx.drawImage(src, poseIdx * cellW, 0, cellW, fullH, -drawSize / 2, -drawSize + 4, drawSize, drawSize);
    } else {
      ctx.drawImage(src, -drawSize / 2, -drawSize + 4, drawSize, drawSize);
    }
    ctx.restore();
  };

  if (mini) {
    // Dash trailing afterimages OR 1-frame heavy swing/slash motion-smear echo
    if (unit.alive && anim === "dash") {
      const ghost = getTintedSilhouette(mini, teamColor);
      if (ghost) {
        for (let i = 3; i >= 1; i--) {
          drawMiniAt(ghost, px - dir * i * 9, py + offY, 0.16 * (4 - i), effRot, scaleX, scaleY);
        }
      }
    } else if (unit.alive && smearAlpha > 0.05) {
      const ghost = getTintedSilhouette(mini, accent);
      if (ghost) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        drawMiniAt(ghost, px + offX - dir * 8.5, py + offY, smearAlpha * 0.48, effRot * 0.7, scaleX * 1.04, scaleY, effSkew * 1.2);
        ctx.restore();
      }
    }
    // Ultimate Ready golden flame aura wrapping behind the champion (impossible to miss!)
    if (ultReady) {
      const pulse = 0.65 + 0.35 * Math.sin(state.t * 6.5 + phase);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      // Warm golden base glow behind body
      const aura = ctx.createRadialGradient(px + offX, py + offY - 22, 4, px + offX, py + offY - 22, 34);
      aura.addColorStop(0, `rgba(255, 244, 178, ${(0.42 + 0.16 * pulse).toFixed(3)})`);
      aura.addColorStop(0.5, `rgba(255, 186, 48, ${(0.28 + 0.12 * pulse).toFixed(3)})`);
      aura.addColorStop(1, "rgba(255, 132, 20, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(px + offX, py + offY - 22, 34, 0, Math.PI * 2);
      ctx.fill();

      // 7 animated licking golden flame tongues rising behind the champion
      for (let i = 0; i < 7; i++) {
        const frac = (i - 3) / 3; // -1..1 across body width
        const sway = Math.sin(state.t * 11.5 + i * 1.7 + phase) * 4.5;
        const flick = 0.72 + 0.28 * Math.sin(state.t * 15.2 + i * 2.3 + phase);
        const bx = px + offX + frac * 17;
        const by = py + offY + 2 - Math.abs(frac) * 4;
        const h = (38 + (1 - Math.abs(frac)) * 18) * flick;
        const w = (7.5 + (1 - Math.abs(frac)) * 3.5);
        const fg = ctx.createLinearGradient(bx, by, bx + sway, by - h);
        fg.addColorStop(0, "rgba(255, 250, 210, 0.92)");
        fg.addColorStop(0.45, "rgba(255, 204, 58, 0.78)");
        fg.addColorStop(0.82, "rgba(255, 126, 24, 0.45)");
        fg.addColorStop(1, "rgba(255, 96, 12, 0)");
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(bx - w, by);
        ctx.quadraticCurveTo(bx - w * 0.7 + sway * 0.5, by - h * 0.55, bx + sway, by - h);
        ctx.quadraticCurveTo(bx + w * 0.7 + sway * 0.5, by - h * 0.55, bx + w, by);
        ctx.closePath();
        ctx.fill();
      }

      // Bright golden firelight rim hugging silhouette
      const goldSil = getTintedSilhouette(mini, "#FFD55A");
      if (goldSil) {
        const ga = 0.48 + 0.22 * pulse;
        drawMiniAt(goldSil, px + offX, py + offY - 1, ga, effRot, scaleX * 1.09, scaleY * 1.07);
      }
      ctx.restore();
    }
    // Crisp dark ground-separation back-outline + team-colored Fresnel Rim Light
    const darkBack = getTintedSilhouette(mini, "#07090F");
    if (darkBack) {
      drawMiniAt(darkBack, px + offX, py + offY + 1.5, 0.55, effRot, scaleX * 1.03, scaleY * 1.02);
    }
    const rimSil = getTintedSilhouette(mini, isDecoy ? "#F6D06B" : teamLight);
    if (rimSil) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      drawMiniAt(rimSil, px + offX - 1.4, py + offY - 1.2, 0.42, effRot, scaleX, scaleY);
      drawMiniAt(rimSil, px + offX + 1.4, py + offY - 1.2, 0.42, effRot, scaleX, scaleY);
      drawMiniAt(rimSil, px + offX, py + offY - 1.8, 0.36, effRot, scaleX, scaleY);
      ctx.restore();
    }
    // Value-graded 2.5D miniature (brighter upper focal zone, darker grounded boots)
    const graded = getGroundedMini(mini);
    drawMiniAt(graded, px + offX, py + offY, isDecoy ? 0.86 : 1, effRot, scaleX, scaleY);
    if (hitFlash > 0.02) {
      const white = getTintedSilhouette(mini, "#FFFFFF");
      if (white) {
        drawMiniAt(white, px + offX, py + offY, hitFlash, effRot, scaleX, scaleY);
      }
    }
    // Foreground golden flame licks & rising embers so the flame wraps 3D around the champion!
    if (ultReady) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 3; i++) {
        const frac = i - 1; // -1, 0, 1
        const sway = Math.sin(state.t * 13 + i * 2.1 + phase) * 3.5;
        const bx = px + offX + frac * 13;
        const by = py + offY + 4;
        const h = 18 + (i === 1 ? 6 : 2) + Math.sin(state.t * 16 + i) * 4;
        const w = 5.5;
        const fg = ctx.createLinearGradient(bx, by, bx + sway, by - h);
        fg.addColorStop(0, "rgba(255, 246, 190, 0.72)");
        fg.addColorStop(0.55, "rgba(255, 178, 38, 0.48)");
        fg.addColorStop(1, "rgba(255, 110, 16, 0)");
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(bx - w, by);
        ctx.quadraticCurveTo(bx - w * 0.6 + sway * 0.5, by - h * 0.55, bx + sway, by - h);
        ctx.quadraticCurveTo(bx + w * 0.6 + sway * 0.5, by - h * 0.55, bx + w, by);
        ctx.closePath();
        ctx.fill();
      }
      // 4 bright rising ember sparks
      for (let m = 0; m < 4; m++) {
        const cyc = (state.t * 1.15 + m * 0.25 + phase * 0.13) % 1;
        const sx = px + offX + Math.sin(state.t * 5 + m * 1.9 + phase) * 18;
        const sy = py + offY - 2 - cyc * 48;
        ctx.globalAlpha = Math.sin(cyc * Math.PI) * 0.95;
        ctx.fillStyle = m % 2 === 0 ? "#FFF8CC" : "#FFBE3B";
        ctx.beginPath();
        ctx.arc(sx, sy, 2.0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  } else {
    // Cohesive Option-B 2.5D Framed Painted Miniature Standee for champions not yet converted to mini-25d.png
    const portrait = assets.portraits[unit.champ]?.blue ?? assets.portraits[unit.champ]?.red;
    const rad = 18;
    const cx = px + offX;
    const cy = py - 24 + offY;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);

    // Subtle pedestal stem connecting token to base ring
    ctx.strokeStyle = `rgba(${teamRgb}, 0.50)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, rad - 2);
    ctx.lineTo(0, 22);
    ctx.stroke();

    // Subtle team Fresnel halo behind bezel
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const fGrad = ctx.createRadialGradient(0, -1, rad - 1, 0, -1, rad + 6);
    fGrad.addColorStop(0, `rgba(${teamRgb}, 0.45)`);
    fGrad.addColorStop(1, `rgba(${teamRgb}, 0)`);
    ctx.fillStyle = fGrad;
    ctx.beginPath();
    ctx.arc(0, -1, rad + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Outer dark metallic rim
    ctx.fillStyle = "#0B0E16";
    ctx.beginPath();
    ctx.arc(0, 0, rad + 2.6, 0, Math.PI * 2);
    ctx.fill();

    if (portrait) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(portrait, -rad, -rad, rad * 2, rad * 2);
      // Top-to-bottom subtle value grounding inside bezel
      const vg = ctx.createLinearGradient(0, -rad, 0, rad);
      vg.addColorStop(0, "rgba(255,248,230,0.08)");
      vg.addColorStop(0.65, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(6,8,14,0.32)");
      ctx.fillStyle = vg;
      ctx.fillRect(-rad, -rad, rad * 2, rad * 2);
      if (hitFlash > 0.02) {
        ctx.fillStyle = `rgba(255,255,255,${hitFlash * 0.65})`;
        ctx.fillRect(-rad, -rad, rad * 2, rad * 2);
      }
      ctx.restore();
    } else {
      ctx.fillStyle = "#1E2534";
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#EEF2F8";
      ctx.font = "700 10px Inter, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(unit.champ.slice(0, 3).toUpperCase(), 0, 1);
    }

    // Crisp team ring + bright top-arc Fresnel highlight
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, rad + 0.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = teamLight;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, rad + 0.8, -Math.PI * 0.82, -Math.PI * 0.18);
    ctx.stroke();
    ctx.restore();
  }

  // 3b. Cast Anticipation "Tell" Charge Glint anchored at exact champion weapon muzzle/hand
  if (unit.alive && castCharge > 0.15) {
    const castAng =
      unit.castAimX != null && unit.castAimY != null && (Math.abs(unit.castAimX - unit.x) > 0.05 || Math.abs(unit.castAimY - unit.y) > 0.05)
        ? Math.atan2((unit.castAimY - unit.y) * TILE_H, (unit.castAimX - unit.x) * TILE_W)
        : dir > 0
          ? 0
          : Math.PI;
    const { mx: gx, my: gy } = weaponMuzzlePx(unit.champ, px + offX, py + offY, castAng);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = castCharge * 0.85;
    const r = 6 + castCharge * 7;
    const cg = ctx.createRadialGradient(gx, gy, 1, gx, gy, r);
    cg.addColorStop(0, "#FFFFFF");
    cg.addColorStop(0.45, accent);
    cg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(gx, gy, r, 0, Math.PI * 2);
    ctx.fill();
    // 4-point sharp cast-tell star
    ctx.strokeStyle = "#FFF4D6";
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + state.t * 3;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + Math.cos(a) * (r * 1.15), gy + Math.sin(a) * (r * 1.15));
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Target-aligned Weapon Attack VFX anchored to exact attackAimX/Y & weapon muzzle
  if (unit.alive && atkSlash > 0.12) {
    const tgt = unit.targetId ? state.units[unit.targetId as keyof typeof state.units] : null;
    const hasAim =
      unit.attackAimX != null &&
      unit.attackAimY != null &&
      (Math.abs(unit.attackAimX - unit.x) > 0.05 || Math.abs(unit.attackAimY - unit.y) > 0.05);
    const aimAng = hasAim
      ? Math.atan2((unit.attackAimY! - unit.y) * TILE_H, (unit.attackAimX! - unit.x) * TILE_W)
      : tgt && tgt.alive
        ? Math.atan2((tgt.y - unit.y) * TILE_H, (tgt.x - unit.x) * TILE_W)
        : dir > 0
          ? 0
          : Math.PI;
    drawHdUnitAttackVfx(ctx, unit, px + offX * 0.4, py + offY * 0.4, dir, atkSlash, aimAng);
  }

  // 5. Sleek stylized 2.5D health bar + 250-HP ticks + shield overlay + level pill + player nameplate
  if (unit.alive) {
    const barW = 46;
    const barH = 6;
    const showName = opts?.showNames !== false && !!opts?.playerNames?.[unit.id];
    const minTop = showName ? 15 : 4;
    const bx = Math.round(px - barW / 2);
    const by = Math.max(minTop, Math.round(py - (mini ? 63 : 50)));
    const hasShield = state.effects.statuses.some(
      (s) => s.targetId === unit.id && s.kind === "shield" && s.startedAt <= state.t && s.endsAt > state.t,
    );

    // Outer dark frame (cyan-tinted when shielded)
    ctx.fillStyle = hasShield ? "rgba(103, 232, 249, 0.92)" : "rgba(9, 12, 18, 0.92)";
    ctx.fillRect(bx - 1.5, by - 1.5, barW + 3, barH + 3);
    ctx.fillStyle = "#19202E";
    ctx.fillRect(bx, by, barW, barH);
    const frac = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
    const fillW = Math.round(barW * frac);
    if (fillW > 0) {
      const hpGrad = ctx.createLinearGradient(bx, by, bx, by + barH);
      hpGrad.addColorStop(0, teamLight);
      hpGrad.addColorStop(0.35, teamColor);
      hpGrad.addColorStop(1, unit.team === "blue" ? "#2566B8" : "#B02350");
      ctx.fillStyle = hpGrad;
      ctx.fillRect(bx, by, fillW, barH);
    }
    // White-cyan shield segment overlay on the HP bar when shielded
    if (hasShield) {
      const sw = Math.min(barW, Math.max(8, Math.round(barW * 0.24)));
      const sx = Math.min(bx + barW - sw, bx + Math.max(0, fillW - Math.round(sw * 0.4)));
      ctx.fillStyle = "rgba(224, 247, 255, 0.88)";
      ctx.fillRect(sx, by, sw, barH);
    }
    // White damage-chip tail
    const since = state.t - (unit.chipAt ?? -9);
    if (unit.chipHp !== undefined && unit.chipHp > unit.hp && since >= 0 && since < 0.9) {
      const chip = Math.max(0, Math.min(1, unit.chipHp / unit.maxHp));
      ctx.save();
      ctx.globalAlpha = since < 0.5 ? 0.92 : 0.92 * (1 - (since - 0.5) / 0.4);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(bx + fillW, by, Math.max(1, Math.round(barW * (chip - frac))), barH);
      ctx.restore();
    }
    // True 250-HP tick marks (heavier tick every 1000 HP) so tanks vs carries read instantly!
    const stepHp = 250;
    for (let hpMark = stepHp; hpMark < unit.maxHp; hpMark += stepHp) {
      const tx = bx + Math.round((barW * hpMark) / unit.maxHp);
      const isMajor = hpMark % 1000 === 0;
      ctx.fillStyle = isMajor ? "rgba(9, 12, 18, 0.88)" : "rgba(9, 12, 18, 0.46)";
      ctx.fillRect(tx, by, isMajor ? 1.5 : 1, isMajor ? barH : Math.ceil(barH * 0.72));
    }

    // Compact Level pill tucked on the left of the HP bar (gold-lit when Ultimate is ready!)
    const lx = bx - 14;
    const ly = by - 1.5;
    ctx.save();
    ctx.fillStyle = ultReady ? "#2C220A" : "rgba(9, 12, 18, 0.94)";
    ctx.fillRect(lx, ly, 12.5, barH + 3);
    ctx.strokeStyle = ultReady ? "#F5C451" : "rgba(148, 163, 184, 0.45)";
    ctx.lineWidth = 1;
    ctx.strokeRect(lx + 0.5, ly + 0.5, 11.5, barH + 2);
    ctx.font = '800 7.5px "Oxanium", "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = ultReady ? "#FFE89E" : "#CBD5E1";
    ctx.fillText(String(unit.level), lx + 6.2, ly + (barH + 3) / 2 + 0.3);
    ctx.restore();

    // Undying Will (Tryndamere Mode) blazing crimson-gold invulnerability ring!
    if (unit.alive && unit.undyingUntil != null && state.t < unit.undyingUntil) {
      const up = 0.5 + 0.5 * Math.sin(state.t * 18);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = up > 0.5 ? "#FF4D4D" : "#FFD95A";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(px + offX, py + offY - 22, 24, 30, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // Gamble v2: Overclock amped ring, Overload electric ring, Tilt-Proof glow, Spell Thief stolen R tag
    if (unit.alive && (unit.overclock || unit.overload || (unit.tiltGlowUntil ?? 0) > state.t)) {
      const pulse = 0.6 + 0.4 * Math.sin(state.t * 9);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = pulse;
      if (unit.overclock) {
        ctx.strokeStyle = "#FB923C";
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.ellipse(px + offX, py + offY + 2, 24, 10, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (unit.overload) {
        ctx.strokeStyle = "#7DF9FF";
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.ellipse(px + offX, py + offY + 2, 30, 13, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      if ((unit.tiltGlowUntil ?? 0) > state.t) {
        ctx.strokeStyle = "#FB7185";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(px + offX, py + offY - 22, 22, 28, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (unit.alive && unit.stolenR && state.t < unit.stolenR.until) {
      ctx.save();
      ctx.font = '800 8px "Oxanium", "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "rgba(7, 10, 16, 0.92)";
      const tag = `R: ${unit.stolenR.champ}`;
      ctx.strokeText(tag, px + offX, py + offY - 66);
      ctx.fillStyle = "#C4B5FD";
      ctx.fillText(tag, px + offX, py + offY - 66);
      ctx.restore();
    }
    // Signature: Pillar of the Split (Golden Halo) & Convergence Crown (Prismatic World Champion Aura)
    if (unit.alive && unit.updraftUntil != null && state.t < unit.updraftUntil) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = "rgba(125, 211, 252, 0.85)";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -state.t * 44;
      ctx.beginPath();
      ctx.ellipse(px + offX, py + offY + 2, 23, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    if (unit.alive && unit.ascendedMvp) {
      const gp = 0.55 + 0.35 * Math.sin(state.t * 7);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = gp;
      ctx.strokeStyle = "#FFD95A";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(px + offX, py + offY - 54, 14, 4.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (unit.alive && unit.convergenceCrown) {
      const hue = (state.t * 120) % 360;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.78;
      ctx.strokeStyle = `hsl(${hue}, 95%, 68%)`;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.ellipse(px + offX, py + offY + 2, 26, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `hsl(${(hue + 140) % 360}, 95%, 72%)`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(px + offX, py + offY - 54, 15, 5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // Crisp player nameplate right above the HP bar (or compact DECOY tag for Hobb's Straw Double)
    if (showName) {
      const rawName = opts!.playerNames![unit.id]!;
      const prefix = unit.convergenceCrown ? "⚡ " : unit.ascendedMvp ? "⭐ " : unit.monarch ? "👑 " : "";
      const label = prefix + (rawName.length > 10 ? rawName.slice(0, 9) + "…" : rawName);
      ctx.save();
      ctx.font = '700 9.5px "Tomorrow", "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = "rgba(7, 10, 16, 0.92)";
      ctx.strokeText(label, px, by - 2.5);
      ctx.fillStyle = unit.monarch || opts?.focusedId === unit.id ? "#FFE89E" : "#EEF2F8";
      ctx.fillText(label, px, by - 2.5);
      ctx.restore();
    } else if (isDecoy) {
      ctx.save();
      ctx.font = '800 8px "Oxanium", "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "rgba(7, 10, 16, 0.92)";
      ctx.strokeText("DECOY", px, by - 2);
      ctx.fillStyle = "#FDE68A";
      ctx.fillText("DECOY", px, by - 2);
      ctx.restore();
    }
    // Snowball stack badge (Soulstealer / Bounty Theft) on right of HP bar
    if ((unit.snowballStacks ?? 0) > 0) {
      const sx = bx + barW + 3;
      const sy = by + barH / 2;
      ctx.save();
      ctx.font = '800 8px "Oxanium", "Segoe UI", sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#FF9B26";
      ctx.fillText(`🔥${unit.snowballStacks}`, sx, sy);
      ctx.restore();
    }
  }

  ctx.restore();
}

export const ARENA_SIZE = ARENA_INTRINSIC;
