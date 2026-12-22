import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { getNavGrid, MAP_DEF, MOBA_MAP, MOBA_MAP_DEF } from "@sim/moba/index";
import type { Lane, MobaCampFrame, MobaEvent, MobaFrame, MobaMinionFrame, MobaStructureFrame, MobaTeam, MobaWardFrame } from "@sim/moba/index";
import { frameVisionSources, isFramePointVisible, isFrameUnitVisible, isFrameWardVisible } from "@sim/moba/index";
import {
  buildCameraRig,
  cameraRigViewAt,
  CAMERA_DESIGN,
  type CameraRig,
  type CameraView,
} from "./cameraRig";
import { frameIndexAt } from "./model";
import { getMinionSprite } from "./minion-sprites";
import { drawHudOverlay2D } from "./hud-overlay-2d";
import {
  campSpriteKey,
  EMPTY_MOBA_WORLD_ASSETS,
  loadMobaWorldAssets,
  mobaArtUrl,
  structureSpriteKey,
  wardSpriteKey,
  type MobaWorldAssets,
} from "./moba-assets";
import {
  buildFacingPaths,
  championSlugsInFrames,
  createChampionVisualRunner,
  drawForegroundVfx,
  drawGroundVfx,
  EMPTY_VISUAL_ASSETS,
  loadChampionVisuals,
  type ChampionVisualAssets,
} from "./champ-visuals";

/** Design-space map is 960px (20 design px per world tile). Rendered at 1.6× for a 1536px full map. */
const DESIGN = CAMERA_DESIGN;
const WORLD = MOBA_MAP.width;
const PX = DESIGN / WORLD;
const FULL_CANVAS = 1536;
const CAMERA_CANVAS_W = 1536;
const CAMERA_CANVAS_H = 864;
/** Full-bleed illustrated map calibrated 1:1 with the 64×64 world grid. */
const TERRAIN_SCALE = 1.0;
/** Art scale: 48/64 keeps unit drawings constant relative to the 64-unit world. */
const ART = 48 / WORLD;

export type MobaViewMode = "full" | "camera";
export type FogMode = "off" | "blue" | "red";

const TEAM_COLOR: Record<MobaTeam, string> = { blue: "#4da3ff", red: "#f5477a" };

function wx(x: number): number {
  return x * PX;
}
function wy(y: number): number {
  return y * PX;
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function polyline(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>, width: number, color: string, alpha = 1): void {
  if (pts.length === 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(wx(pts[0]!.x), wy(pts[0]!.y));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(wx(pts[i]!.x), wy(pts[i]!.y));
  ctx.stroke();
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawFootSprite(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cx: number,
  cy: number,
  drawW: number,
  drawH: number,
  footX = 0.5,
  footY = 0.86,
  alpha = 1,
): void {
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha *= alpha;
  ctx.drawImage(img, cx - drawW * footX, cy - drawH * footY, drawW, drawH);
  ctx.restore();
}

function drawVfxFrame4x4(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cx: number,
  cy: number,
  size: number,
  frameIndex: number,
  alpha = 1,
): void {
  const cols = 4;
  const rows = 4;
  const f = Math.max(0, Math.min(15, frameIndex));
  const sw = img.naturalWidth / cols;
  const sh = img.naturalHeight / rows;
  if (sw <= 0 || sh <= 0) return;
  const col = f % cols;
  const row = Math.floor(f / cols);
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha *= alpha;
  ctx.drawImage(img, col * sw, row * sh, sw, sh, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();
}

function drawTerrain(
  ctx: CanvasRenderingContext2D,
  terrain: HTMLImageElement | null,
  showLabels: boolean,
): void {
  // Fallback fill in case the concept-map asset is still decoding.
  const fallback = ctx.createLinearGradient(0, DESIGN, DESIGN, 0);
  fallback.addColorStop(0, "#0a1720");
  fallback.addColorStop(0.5, "#0d1a1e");
  fallback.addColorStop(1, "#1b1019");
  ctx.fillStyle = fallback;
  ctx.fillRect(0, 0, DESIGN, DESIGN);

  if (terrain) {
    const w = DESIGN * TERRAIN_SCALE;
    const o = (DESIGN - w) / 2;
    ctx.drawImage(terrain, o, o, w, w);
    // Soft edge vignette + readability wash over the illustrated terrain.
    const vignette = ctx.createRadialGradient(DESIGN / 2, DESIGN / 2, DESIGN * 0.3, DESIGN / 2, DESIGN / 2, DESIGN * 0.74);
    vignette.addColorStop(0, "rgba(4,9,14,0)");
    vignette.addColorStop(1, "rgba(4,9,14,0.36)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, DESIGN, DESIGN);
    ctx.fillStyle = "rgba(5,11,17,0.07)";
    ctx.fillRect(0, 0, DESIGN, DESIGN);
  } else {
    // Minimal geometric fallback while the art loads.
    for (const lane of ["top", "mid", "bot"] as const) {
      const pts = MAP_DEF.lanes[lane];
      polyline(ctx, pts, 3.6 * PX, "#081016", 0.9);
      polyline(ctx, pts, 2.8 * PX, "#263746", 0.9);
    }
  }

  if (showLabels) {
    const labels: Record<Lane, { x: number; y: number; text: string }> = {
      top: { x: 24, y: 2.35, text: "TOP LANE" },
      mid: { x: 23.1, y: 20.1, text: "MID LANE" },
      bot: { x: 24, y: 46.2, text: "BOT LANE" },
    };
    ctx.save();
    ctx.font = "600 10px Tomorrow, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const lane of ["top", "mid", "bot"] as const) {
      const l = labels[lane];
      const w = ctx.measureText(l.text).width + 14;
      const x = wx(l.x);
      const y = wy(l.y);
      ctx.fillStyle = "rgba(5,10,16,0.62)";
      roundRect(ctx, x - w / 2, y - 9, w, 18, 5);
      ctx.fill();
      ctx.strokeStyle = "rgba(150,172,198,0.24)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "rgba(233,241,250,0.9)";
      ctx.fillText(l.text, x, y + 0.5);
    }
    ctx.restore();
  }
}

function drawNavDebug(ctx: CanvasRenderingContext2D): void {
  const grid = getNavGrid();
  const cellPx = grid.cell * PX;
  ctx.save();
  ctx.globalAlpha = 0.32;
  ctx.fillStyle = "#ff7b54";
  for (let gy = 0; gy < grid.rows; gy++) {
    for (let gx = 0; gx < grid.cols; gx++) {
      if (grid.walkable[gy * grid.cols + gx] === 1) continue;
      ctx.fillRect(gx * cellPx, gy * cellPx, cellPx + 0.4, cellPx + 0.4);
    }
  }
  ctx.globalAlpha = 0.85;
  // Walkable lane corridors and river centerline.
  ctx.setLineDash([7, 5]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(109, 222, 255, 0.92)";
  for (const lane of ["top", "mid", "bot"] as const) {
    const pts = MOBA_MAP_DEF.lanes[lane];
    ctx.beginPath();
    ctx.moveTo(wx(pts[0]!.x), wy(pts[0]!.y));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(wx(pts[i]!.x), wy(pts[i]!.y));
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = "rgba(92, 188, 255, 0.8)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  MOBA_MAP_DEF.riverCenterline.forEach((p, i) => {
    if (i === 0) ctx.moveTo(wx(p.x), wy(p.y));
    else ctx.lineTo(wx(p.x), wy(p.y));
  });
  ctx.stroke();
  // Walls, brush and structure footprints.
  ctx.lineWidth = 2;
  for (const [shapes, color] of [
    [MOBA_MAP_DEF.walls, "rgba(255, 203, 107, 0.95)"],
    [MOBA_MAP_DEF.brush, "rgba(120, 232, 140, 0.95)"],
  ] as const) {
    ctx.strokeStyle = color;
    for (const { points } of shapes) {
      ctx.beginPath();
      points.forEach((p, i) => (i === 0 ? ctx.moveTo(wx(p.x), wy(p.y)) : ctx.lineTo(wx(p.x), wy(p.y))));
      ctx.closePath();
      ctx.stroke();
    }
  }
  for (const fp of MOBA_MAP_DEF.structureFootprints) {
    ctx.strokeStyle = fp.team === "blue" ? "rgba(125, 196, 255, 0.9)" : "rgba(255, 135, 165, 0.9)";
    ctx.beginPath();
    ctx.arc(wx(fp.x), wy(fp.y), fp.radius * PX, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(7, 12, 20, 0.8)";
  roundRect(ctx, 8, DESIGN - 108, 288, 22, 5);
  ctx.fill();
  ctx.fillStyle = "rgba(232, 242, 255, 0.95)";
  ctx.font = "600 10px Tomorrow, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`NAV DEBUG · cell ${grid.cell} u · ${grid.cols}×${grid.rows} · blocked + lanes + footprints`, 15, DESIGN - 97);
  ctx.restore();
}

/** Fog-of-war overlay, cached per (tick, perspective) at design resolution. */
let fogCanvas: HTMLCanvasElement | null = null;
let fogKey = "";
function drawFog(ctx: CanvasRenderingContext2D, frame: MobaFrame, perspective: "blue" | "red"): void {
  const key = `${perspective}:${frame.tick}`;
  if (!fogCanvas) {
    fogCanvas = document.createElement("canvas");
    fogCanvas.width = DESIGN;
    fogCanvas.height = DESIGN;
  }
  if (key !== fogKey) {
    fogKey = key;
    const f = fogCanvas.getContext("2d");
    if (f) {
      f.setTransform(1, 0, 0, 1, 0, 0);
      f.clearRect(0, 0, DESIGN, DESIGN);
      f.fillStyle = "rgba(3,7,12,0.62)";
      f.fillRect(0, 0, DESIGN, DESIGN);
      f.globalCompositeOperation = "destination-out";
      for (const src of frameVisionSources(frame, perspective)) {
        const r = src.radius * PX;
        const g = f.createRadialGradient(src.x * PX, src.y * PX, r * 0.62, src.x * PX, src.y * PX, r);
        g.addColorStop(0, "rgba(0,0,0,0.96)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        f.fillStyle = g;
        f.beginPath();
        f.arc(src.x * PX, src.y * PX, r, 0, Math.PI * 2);
        f.fill();
      }
      f.globalCompositeOperation = "source-over";
    }
  }
  ctx.drawImage(fogCanvas, 0, 0, DESIGN, DESIGN);
}

function drawWard(
  ctx: CanvasRenderingContext2D,
  w: MobaWardFrame,
  time: number,
  mobaAssets: MobaWorldAssets,
  perspective: "blue" | "red" | null,
): void {
  const cx = wx(w.x);
  const cy = wy(w.y);
  const color = w.team === "blue" ? "#7cc4ff" : "#ff9ab8";
  const control = w.kind === "control";
  const pulse = 0.5 + 0.5 * Math.sin(time * 2.2 + w.x);
  const spriteAlpha = perspective && w.team !== perspective ? 0.92 : 1;
  const img = mobaAssets.images.get(wardSpriteKey(w));
  ctx.save();
  if (img) {
    ctx.fillStyle = "rgba(3,7,12,0.52)";
    ctx.beginPath();
    ctx.ellipse(cx, cy, (control ? 9 : 7) * ART, (control ? 4.5 : 3.5) * ART, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.42 + pulse * 0.32;
    ctx.lineWidth = control ? 1.6 : 1.1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, (control ? 10.5 : 8) * ART, (control ? 5.6 : 4.2) * ART, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    const size = (control ? 28 : 23) * ART;
    drawFootSprite(ctx, img, cx, cy, size, size, 0.5, 0.88, spriteAlpha);
    ctx.restore();
    return;
  }
  ctx.fillStyle = "rgba(3,7,12,0.65)";
  ctx.beginPath();
  ctx.arc(cx, cy, (control ? 6.5 : 5) * ART, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.5 + pulse * 0.3;
  ctx.lineWidth = control ? 1.6 : 1.1;
  ctx.beginPath();
  ctx.arc(cx, cy, (control ? 8.5 : 6.5) * ART, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - (control ? 5.5 : 4.5) * ART);
  ctx.lineTo(cx + (control ? 4 : 3.2) * ART, cy);
  ctx.lineTo(cx, cy + (control ? 5.5 : 4.5) * ART);
  ctx.lineTo(cx - (control ? 4 : 3.2) * ART, cy);
  ctx.closePath();
  ctx.fill();
  if (control) {
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(cx, cy, 10.5 * ART, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHpBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ratio: number, color: string): void {
  const r = Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = "rgba(3,7,12,0.9)";
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = "#1a2431";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * r, h);
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 0.75;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function drawStructure(
  ctx: CanvasRenderingContext2D,
  s: MobaStructureFrame,
  time: number,
  mobaAssets: MobaWorldAssets,
  respawnWindup: boolean,
): void {
  {
    const cx = wx(s.x);
    const cy = wy(s.y);
    const color = TEAM_COLOR[s.team];
    const img = mobaAssets.images.get(structureSpriteKey(s, respawnWindup));
    if (img) {
      ctx.save();
      if (s.kind === "tower") {
        const size = (s.tier === "inner" ? 66 : 56) * ART;
        if (!s.alive) {
          drawFootSprite(ctx, img, cx, cy, size, size, 0.5, 0.86, 0.88);
          ctx.restore();
          return;
        }
        ctx.fillStyle = "rgba(3,7,12,0.48)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2 * ART, (s.tier === "inner" ? 18 : 15) * ART, (s.tier === "inner" ? 8 : 6.5) * ART, 0, 0, Math.PI * 2);
        ctx.fill();
        drawFootSprite(ctx, img, cx, cy, size, size, 0.5, 0.86);
        ctx.restore();
        return;
      }
      if (s.kind === "inhibitor") {
        const size = 62 * ART;
        if (!s.alive) {
          if (respawnWindup) {
            const rubble = mobaAssets.images.get(`structures/inhibitor-${s.team}-destroyed.png`);
            if (rubble) drawFootSprite(ctx, rubble, cx, cy, size, size, 0.5, 0.78, 0.9);
            const pulseAlpha = 0.55 + 0.35 * Math.sin(time * 5);
            drawFootSprite(ctx, img, cx, cy, size, size, 0.5, 0.78, pulseAlpha);
          } else {
            drawFootSprite(ctx, img, cx, cy, size, size, 0.5, 0.78, 0.9);
          }
          ctx.restore();
          return;
        }
        const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
        ctx.fillStyle = "rgba(3,7,12,0.44)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2 * ART, 19 * ART, 9 * ART, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(242,193,78,${0.3 + pulse * 0.35})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 1 * ART, (21 + pulse * 2.2) * ART, (10.5 + pulse * 1.1) * ART, 0, 0, Math.PI * 2);
        ctx.stroke();
        drawFootSprite(ctx, img, cx, cy, size, size, 0.5, 0.78);
        ctx.restore();
        return;
      }
      // Nexus
      const size = 94 * ART;
      if (!s.alive) {
        drawFootSprite(ctx, img, cx, cy, size, size, 0.5, 0.78, 0.92);
        ctx.restore();
        return;
      }
      ctx.fillStyle = "rgba(3,7,12,0.5)";
      ctx.beginPath();
      ctx.ellipse(cx, cy + 3 * ART, 29 * ART, 14 * ART, 0, 0, Math.PI * 2);
      ctx.fill();
      if (s.exposed) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 4.2);
        ctx.strokeStyle = `rgba(242,193,78,${0.4 + pulse * 0.42})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2 * ART, (34 + pulse * 4) * ART, (16.5 + pulse * 2) * ART, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawFootSprite(ctx, img, cx, cy, size, size, 0.5, 0.78);
      ctx.restore();
      return;
    }
    if (!s.alive) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = "#66707e";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      const r = (s.kind === "nexus" ? 13 : 9) * ART;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r);
      ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r);
      ctx.lineTo(cx - r, cy + r);
      ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.save();
    if (s.kind === "nexus") {
      // Exposed nexus: pulsing warning ring.
      if (s.exposed) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 4.2);
        ctx.strokeStyle = `rgba(242,193,78,${0.35 + pulse * 0.4})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, (27 + pulse * 3) * ART, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(3,7,12,0.9)";
      ctx.strokeStyle = color;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 22 * ART);
      ctx.lineTo(cx + 22 * ART, cy);
      ctx.lineTo(cx, cy + 22 * ART);
      ctx.lineTo(cx - 22 * ART, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = s.exposed ? "#f2c14e" : color;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10 * ART);
      ctx.lineTo(cx + 10 * ART, cy);
      ctx.lineTo(cx, cy + 10 * ART);
      ctx.lineTo(cx - 10 * ART, cy);
      ctx.closePath();
      ctx.fill();
      drawHpBar(ctx, cx - 30 * ART, cy - 36 * ART, 60 * ART, 5, s.hp / s.maxHp, s.exposed ? "#f2c14e" : color);
      ctx.fillStyle = "rgba(238,242,248,0.82)";
      ctx.font = "600 9px Tomorrow, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(s.team === "blue" ? "BLUE NEXUS" : "RED NEXUS", cx, cy - 42 * ART);
    } else if (s.kind === "inhibitor") {
      // Inhibitor: team crystal on a plinth, with a pulsing ward ring when alive.
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
      ctx.fillStyle = "rgba(3,7,12,0.88)";
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 14 * ART, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = `rgba(242,193,78,${0.3 + pulse * 0.35})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, (17 + pulse * 2) * ART, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10 * ART);
      ctx.lineTo(cx + 7 * ART, cy);
      ctx.lineTo(cx, cy + 10 * ART);
      ctx.lineTo(cx - 7 * ART, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.beginPath();
      ctx.moveTo(cx, cy - 6 * ART);
      ctx.lineTo(cx + 3 * ART, cy);
      ctx.lineTo(cx, cy + 6 * ART);
      ctx.lineTo(cx - 3 * ART, cy);
      ctx.closePath();
      ctx.fill();
      drawHpBar(ctx, cx - 20 * ART, cy - 25 * ART, 40 * ART, 4.5, s.hp / s.maxHp, color);
      ctx.fillStyle = "rgba(238,242,248,0.78)";
      ctx.font = "600 8px Tomorrow, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("INHIBITOR", cx, cy + 24 * ART);
    } else {
      // Tower: base plinth + turret silhouette.
      ctx.fillStyle = "rgba(3,7,12,0.88)";
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(cx, cy, 12 * ART, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8 * ART);
      ctx.lineTo(cx + 6 * ART, cy + 5 * ART);
      ctx.lineTo(cx - 6 * ART, cy + 5 * ART);
      ctx.closePath();
      ctx.fill();
      drawHpBar(ctx, cx - 18 * ART, cy - 23 * ART, 36 * ART, 4, s.hp / s.maxHp, color);
      if ((s.plates ?? 0) > 0) {
        // Outer-tower plating pips at the 52/64/76/88% HP thresholds.
        for (let i = 0; i < (s.plates ?? 0); i++) {
          const px = cx - 18 * ART + 36 * ART * (0.52 + i * 0.12);
          ctx.fillStyle = "#f2c14e";
          ctx.fillRect(px - 0.6, cy - 24.5 * ART, 1.2, 6 * ART);
        }
      }
      if (s.tier === "inner") {
        ctx.fillStyle = "rgba(238,242,248,0.55)";
        ctx.font = "600 8px Tomorrow, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("INNER", cx, cy + 25 * ART);
      }
    }
    ctx.restore();
  }
}

function drawCamp(
  ctx: CanvasRenderingContext2D,
  c: MobaCampFrame,
  time: number,
  fullMap: boolean,
  mobaAssets: MobaWorldAssets,
  attacking: boolean,
): void {
  const cx = wx(c.x);
  const cy = wy(c.y);
  const isObjective = c.kind === "objective";
  const sideColor = c.side === "blue" ? "#62c9ff" : c.side === "red" ? "#ff9167" : "#f2c14e";
  if (!c.alive) {
    // Pending/respawning neutral: objectives always expose their timer; minor camps only on the full map.
    if (!isObjective && !fullMap) return;
    const r = (isObjective ? 19 : 8) * ART;
    ctx.save();
    ctx.globalAlpha = c.spawnCount === 0 ? 0.58 : 0.42;
    ctx.strokeStyle = isObjective ? "rgba(242,193,78,0.8)" : "rgba(164,181,204,0.55)";
    ctx.lineWidth = isObjective ? 2 : 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    return;
  }

  const sprite = mobaAssets.images.get(campSpriteKey(c, attacking));
  if (sprite) {
    ctx.save();
    if (isObjective) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.6 + (c.archetype === "leviathan" ? 1.7 : 0));
      const auraR = (c.archetype === "leviathan" ? 27 : 23) * ART;
      const size = (c.archetype === "leviathan" ? 96 : 86) * ART;
      const bob = Math.sin(time * 2.2) * 1.4 * ART;
      ctx.fillStyle = "rgba(4,9,15,0.5)";
      ctx.beginPath();
      ctx.ellipse(cx, cy + 2 * ART, auraR, auraR * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = c.archetype === "leviathan" ? `rgba(185,145,255,${0.35 + pulse * 0.4})` : `rgba(242,193,78,${0.32 + pulse * 0.38})`;
      ctx.lineWidth = 2.1;
      ctx.setLineDash(c.archetype === "leviathan" ? [6, 4] : []);
      ctx.beginPath();
      ctx.arc(cx, cy + 1 * ART, auraR + pulse * 1.5 * ART, time * (c.archetype === "leviathan" ? -0.35 : 0.28), time * (c.archetype === "leviathan" ? -0.35 : 0.28) + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      drawFootSprite(ctx, sprite, cx, cy + bob, size, size, 0.5, 0.82);
    } else if (c.archetype === "buff") {
      ctx.fillStyle = "rgba(4,9,15,0.48)";
      ctx.beginPath();
      ctx.ellipse(cx, cy + 1 * ART, 14 * ART, 7 * ART, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = sideColor;
      ctx.globalAlpha = 0.4 + 0.2 * Math.sin(time * 2.4);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 1 * ART, 15.5 * ART, 8 * ART, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      drawFootSprite(ctx, sprite, cx, cy + Math.sin(time * 2.5 + cx * 0.05) * 0.9 * ART, 52 * ART, 52 * ART, 0.5, 0.84);
    } else {
      ctx.fillStyle = "rgba(4,9,15,0.46)";
      ctx.beginPath();
      ctx.ellipse(cx, cy + 1 * ART, 11.5 * ART, 5.8 * ART, 0, 0, Math.PI * 2);
      ctx.fill();
      drawFootSprite(ctx, sprite, cx, cy + Math.sin(time * 2.8 + cy * 0.05) * 0.7 * ART, 44 * ART, 44 * ART, 0.5, 0.84);
    }
    ctx.restore();
    return;
  }

  ctx.save();
  if (isObjective) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.6 + (c.archetype === "leviathan" ? 1.7 : 0));
    const r = (c.archetype === "leviathan" ? 22 : 18) * ART;
    const accent = c.archetype === "leviathan" ? "#b991ff" : "#48e0d0";
    const gold = "#f2c14e";
    // Ground aura + rotating rune ring.
    ctx.fillStyle = "rgba(4,9,15,0.72)";
    ctx.beginPath();
    ctx.arc(cx, cy, r + 8 * ART, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = c.archetype === "leviathan" ? `rgba(185,145,255,${0.35 + pulse * 0.4})` : `rgba(242,193,78,${0.32 + pulse * 0.38})`;
    ctx.lineWidth = 2.2;
    ctx.setLineDash(c.archetype === "leviathan" ? [6, 4] : []);
    ctx.beginPath();
    ctx.arc(cx, cy, r + (5 + pulse * 1.5) * ART, time * (c.archetype === "leviathan" ? -0.35 : 0.28), time * (c.archetype === "leviathan" ? -0.35 : 0.28) + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (c.archetype === "serpent") {
      // Coiled river serpent: three nested arcs and a horned head.
      ctx.strokeStyle = "#0a2530";
      ctx.lineWidth = 8.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(cx, cy + 2, r * 0.62, Math.PI * 0.15, Math.PI * 1.25);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 5.2;
      ctx.beginPath();
      ctx.arc(cx, cy + 2, r * 0.62, Math.PI * 0.15, Math.PI * 1.25);
      ctx.stroke();
      ctx.strokeStyle = "#2a8d9c";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx - 1, cy + 5, r * 0.36, Math.PI * 0.05, Math.PI * 1.1);
      ctx.stroke();
      ctx.fillStyle = gold;
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.34, cy - r * 0.58);
      ctx.lineTo(cx + r * 0.86, cy - r * 0.32);
      ctx.lineTo(cx + r * 0.52, cy - r * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#071018";
      ctx.beginPath();
      ctx.arc(cx + r * 0.58, cy - r * 0.32, 1.7, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Abyssal Leviathan: angular violet body with glowing eyes and reaching tendrils.
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3.1;
      ctx.lineCap = "round";
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + time * 0.18;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r * 0.58, cy + Math.sin(a) * r * 0.58);
        ctx.quadraticCurveTo(
          cx + Math.cos(a + 0.45) * r * 0.95,
          cy + Math.sin(a + 0.45) * r * 0.95,
          cx + Math.cos(a - 0.2) * (r + 7),
          cy + Math.sin(a - 0.2) * (r + 7),
        );
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(17,10,34,0.96)";
      ctx.strokeStyle = gold;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const px = cx + Math.cos(a) * r * 0.72;
        const py = cy + Math.sin(a) * r * 0.72;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 0.36, r * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#071018";
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 0.1, r * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    drawHpBar(ctx, cx - 22 * ART, cy - r - 17 * ART, 44 * ART, 5, c.hp / Math.max(1, c.maxHp), c.archetype === "leviathan" ? "#c29aff" : "#f2c14e");
    ctx.fillStyle = "rgba(242,247,255,0.92)";
    ctx.font = "700 8px Tomorrow, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(c.name.toUpperCase(), cx, cy - r - 24 * ART);
    ctx.fillStyle = "rgba(201,216,235,0.86)";
    ctx.font = "600 7px Tomorrow, sans-serif";
    ctx.fillText(`${Math.ceil(c.hp)} / ${c.maxHp}`, cx, cy + r + 14 * ART);
  } else if (c.archetype === "buff") {
    const r = 10 * ART;
    ctx.fillStyle = "rgba(4,9,15,0.65)";
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4 * ART, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = sideColor;
    ctx.globalAlpha = 0.55 + 0.2 * Math.sin(time * 2.4);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2.5 * ART, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#0a141f";
    ctx.strokeStyle = sideColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.78, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 0.78, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = sideColor;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.46);
    ctx.lineTo(cx + r * 0.34, cy);
    ctx.lineTo(cx, cy + r * 0.46);
    ctx.lineTo(cx - r * 0.34, cy);
    ctx.closePath();
    ctx.fill();
    if (c.hp < c.maxHp) drawHpBar(ctx, cx - 13 * ART, cy - r - 8 * ART, 26 * ART, 3.5, c.hp / Math.max(1, c.maxHp), "#ffd166");
    if (!fullMap) {
      ctx.fillStyle = "rgba(226,238,252,0.85)";
      ctx.font = "600 7px Tomorrow, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(c.name, cx, cy - r - (c.hp < c.maxHp ? 15 : 8) * ART);
    }
  } else {
    const r = 6.4 * ART;
    ctx.fillStyle = "rgba(4,9,15,0.6)";
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3 * ART, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = sideColor;
    ctx.strokeStyle = "rgba(5,10,16,0.9)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.95, cy - r * 0.15);
    ctx.lineTo(cx + r * 0.55, cy + r * 0.8);
    ctx.lineTo(cx - r * 0.55, cy + r * 0.8);
    ctx.lineTo(cx - r * 0.95, cy - r * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(6,12,20,0.85)";
    ctx.beginPath();
    ctx.arc(cx - 2 * ART, cy - 1.4 * ART, 1.1 * ART, 0, Math.PI * 2);
    ctx.arc(cx + 2 * ART, cy - 1.4 * ART, 1.1 * ART, 0, Math.PI * 2);
    ctx.fill();
    if (c.hp < c.maxHp) drawHpBar(ctx, cx - 11 * ART, cy - r - 7 * ART, 22 * ART, 3, c.hp / Math.max(1, c.maxHp), "#ffd166");
  }
  ctx.restore();
}

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return (h >>> 0) % 997;
}

function drawMinionAt(
  ctx: CanvasRenderingContext2D,
  m: MobaMinionFrame,
  x: number,
  y: number,
  dx: number,
  time: number,
  occluded: boolean,
): void {
  const cx = wx(x);
  const cy = wy(y);
  const banner = m.banner === true;
  const sprite = getMinionSprite(m.kind, m.team, banner);
  const size = (banner || m.kind === "super" ? 26 : m.kind === "siege" ? 23 : 18) * ART;
  const seed = hashId(m.id) * 0.13;
  const bob = Math.abs(Math.sin(time * 9 + seed)) * 1.4 * ART;
  const facing: 1 | -1 = Math.abs(dx) > 0.004 ? (dx >= 0 ? 1 : -1) : m.team === "blue" ? 1 : -1;

  ctx.save();
  if (occluded) ctx.globalAlpha *= 0.56;
  // Soft elliptical contact shadow
  ctx.fillStyle = "rgba(3,7,12,0.44)";
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1 * ART, size * 0.34, size * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Painted sprite anchored at footpoint (48, 82) in 96×96 canvas -> (0.5, 82/96 ≈ 0.854)
  ctx.save();
  ctx.translate(cx, cy - bob);
  ctx.scale(facing, 1);
  ctx.drawImage(sprite, -size * 0.5, -size * (82 / 96), size, size);
  ctx.restore();

  // Tiny crisp HP bar only for siege/super/banner minions
  if (m.kind === "super" || m.kind === "siege" || banner) {
    const barW = (banner || m.kind === "super" ? 18 : 15) * ART;
    drawHpBar(ctx, cx - barW / 2, cy - size * 0.86 - 4 * ART, barW, 2.5, m.hp / Math.max(1, m.maxHp), banner ? "#f2c14e" : TEAM_COLOR[m.team]);
  }
  ctx.restore();
}

function isOccludedByStructure(x: number, y: number, structures: MobaStructureFrame[]): boolean {
  for (const s of structures) {
    if (!s.alive) continue;
    const fp = MOBA_MAP_DEF.structureFootprints.find((f) => f.structure === s.id);
    const radius = (fp?.radius ?? (s.kind === "nexus" ? 1.7 : 0.85)) + 0.95;
    // Standing just north/behind a tall structure: the Y-sorted structure paints over the unit and the unit fades.
    if (s.y > y + 0.1 && Math.hypot(x - s.x, y - s.y) <= radius) return true;
  }
  return false;
}

interface ViewTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

function applyTransform(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  dpr: number,
  mode: MobaViewMode,
  cam: CameraView,
): ViewTransform {
  let scale: number;
  let offsetX: number;
  let offsetY: number;
  if (mode === "camera") {
    scale = (cssW * cam.zoom) / DESIGN;
    offsetX = cssW / 2 - cam.x * scale;
    offsetY = cssH / 2 - cam.y * scale;
  } else {
    scale = Math.min(cssW / DESIGN, cssH / DESIGN);
    offsetX = (cssW - DESIGN * scale) / 2;
    offsetY = (cssH - DESIGN * scale) / 2;
  }
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, offsetX * dpr, offsetY * dpr);
  return { scale, offsetX, offsetY };
}

function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleChampPos(
  id: string,
  fallback: { x: number; y: number },
  prev2Map: Map<string, { x: number; y: number }>,
  prevMap: Map<string, { x: number; y: number }>,
  nextMap: Map<string, { x: number; y: number }>,
  next2Map: Map<string, { x: number; y: number }>,
  alpha: number,
): { x: number; y: number } {
  const p1 = prevMap.get(id);
  const p2 = nextMap.get(id);
  if (!p1 || !p2) return fallback;
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (dist > 4.0) {
    return { x: lerp(p1.x, p2.x, alpha), y: lerp(p1.y, p2.y, alpha) };
  }
  const p0 = prev2Map.get(id) ?? p1;
  const p3 = next2Map.get(id) ?? p2;
  // Guard outer control points against teleports too
  const d01 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const d23 = Math.hypot(p3.x - p2.x, p3.y - p2.y);
  const cp0 = d01 > 4.0 ? p1 : p0;
  const cp3 = d23 > 4.0 ? p2 : p3;
  return {
    x: catmullRom1D(cp0.x, p1.x, p2.x, cp3.x, alpha),
    y: catmullRom1D(cp0.y, p1.y, p2.y, cp3.y, alpha),
  };
}

function drawTowerCombatVfx(
  ctx: CanvasRenderingContext2D,
  next: MobaFrame,
  events: MobaEvent[],
  time: number,
  champPositions: Map<string, { x: number; y: number }>,
): void {
  const towerById = new Map<string, MobaStructureFrame>();
  for (const s of next.structures) {
    if (s.kind === "tower" && s.alive) towerById.set(s.id, s);
  }
  if (towerById.size === 0) return;

  const minionById = new Map<string, MobaMinionFrame>();
  for (const m of next.minions) minionById.set(m.id, m);

  for (const ev of events) {
    if (ev.t > time || time - ev.t > 0.5) continue;
    const srcId = typeof ev.source_id === "string" ? ev.source_id : typeof ev.attacker_id === "string" ? ev.attacker_id : null;
    if (!srcId) continue;
    const tower = towerById.get(srcId);
    if (!tower) continue;

    let tx = typeof ev.target_x === "number" && Number.isFinite(ev.target_x) ? ev.target_x : NaN;
    let ty = typeof ev.target_y === "number" && Number.isFinite(ev.target_y) ? ev.target_y : NaN;
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
      const tid = typeof ev.target_id === "string" ? ev.target_id : null;
      if (tid) {
        const chPos = champPositions.get(tid);
        if (chPos) {
          tx = chPos.x;
          ty = chPos.y;
        } else {
          const min = minionById.get(tid);
          if (min) {
            tx = min.x;
            ty = min.y;
          }
        }
      }
    }
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;

    const age = time - ev.t;
    const laserFade = Math.max(0, 1 - age / 0.5);
    const sx = wx(tower.x);
    const sy = wy(tower.y) - 34 * ART;
    const ex = wx(tx);
    const ey = wy(ty) - 10 * ART;
    const color = tower.team === "blue" ? "#5cb6ff" : "#ff6b93";
    const core = tower.team === "blue" ? "#e0f2ff" : "#ffe0eb";

    ctx.save();
    // Thin glowing team-colored targeting laser
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.28 * laserFade;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.lineWidth = 1.1;
    ctx.globalAlpha = 0.72 * laserFade;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Bright traveling energy orb over 0.28s
    if (age <= 0.28) {
      const p = age / 0.28;
      const ox = lerp(sx, ex, p);
      const oy = lerp(sy, ey, p);
      const halo = ctx.createRadialGradient(ox, oy, 0.5, ox, oy, 9 * ART);
      halo.addColorStop(0, core);
      halo.addColorStop(0.35, color);
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(ox, oy, 9 * ART, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(ox, oy, 2.8 * ART, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawMobaVfx(
  ctx: CanvasRenderingContext2D,
  mobaAssets: MobaWorldAssets,
  next: MobaFrame,
  events: MobaEvent[],
  time: number,
): void {
  const duration = 0.55;
  const stoneImg = mobaAssets.images.get("vfx/impact-stone.png");
  const arcaneImg = mobaAssets.images.get("vfx/impact-arcane.png");
  const crimsonImg = mobaAssets.images.get("vfx/impact-crimson.png");
  if (!stoneImg && !arcaneImg && !crimsonImg) return;

  for (const e of events) {
    const elapsed = time - e.t;
    if (elapsed < 0 || elapsed > duration) continue;
    const frameIndex = Math.min(15, Math.floor((elapsed / duration) * 16));
    const fade = elapsed > 0.36 ? 1 - ((elapsed - 0.36) / (duration - 0.36)) * 0.65 : 1;

    if (e.type === "structure_destroyed") {
      let x = typeof e.x === "number" ? e.x : NaN;
      let y = typeof e.y === "number" ? e.y : NaN;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        const sid = typeof e.structure_id === "string" ? e.structure_id : typeof e.structureId === "string" ? e.structureId : null;
        const st = sid ? next.structures.find((s) => s.id === sid) : undefined;
        if (st) {
          x = st.x;
          y = st.y;
        }
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const cx = wx(x);
      const cy = wy(y);
      const teamColor = e.killer_team === "red" || e.owner === "blue" ? crimsonImg : arcaneImg;
      if (stoneImg) drawVfxFrame4x4(ctx, stoneImg, cx, cy, 88 * ART, frameIndex, fade);
      if (teamColor) drawVfxFrame4x4(ctx, teamColor, cx, cy, 78 * ART, frameIndex, fade * 0.85);
    } else if (e.type === "camp_killed" || e.type === "objective_killed") {
      let x = typeof e.x === "number" ? e.x : NaN;
      let y = typeof e.y === "number" ? e.y : NaN;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        const cid = typeof e.camp_id === "string" ? e.camp_id : typeof e.campId === "string" ? e.campId : null;
        const camp = cid ? (next.camps ?? []).find((c) => c.id === cid) : undefined;
        if (camp) {
          x = camp.x;
          y = camp.y;
        }
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const cx = wx(x);
      const cy = wy(y);
      const isObj = e.type === "objective_killed";
      const burst = e.killer_team === "red" ? crimsonImg : arcaneImg;
      if (burst) drawVfxFrame4x4(ctx, burst, cx, cy, (isObj ? 96 : 60) * ART, frameIndex, fade);
    }
  }
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  dpr: number,
  terrain: HTMLImageElement | null,
  mobaAssets: MobaWorldAssets,
  visualAssets: ChampionVisualAssets,
  cam: CameraView,
  facingPaths: Array<Record<string, 1 | -1>>,
  mode: MobaViewMode,
  navDebug: boolean,
  frames: MobaFrame[],
  time: number,
  events: MobaEvent[],
  fogMode: FogMode,
): void {
  if (frames.length === 0) return;
  const idx = frameIndexAt(frames, time);
  const next = frames[idx]!;
  const prev = idx > 0 ? frames[idx - 1]! : next;
  const prev2 = idx > 1 ? frames[idx - 2]! : prev;
  const next2 = idx + 1 < frames.length ? frames[idx + 1]! : next;
  const span = next.t - prev.t;
  const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (time - prev.t) / span)) : 1;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const xf = applyTransform(ctx, cssW, cssH, dpr, mode, cam);
  const worldToScreen = (x: number, y: number): { x: number; y: number } => ({
    x: x * PX * xf.scale + xf.offsetX,
    y: y * PX * xf.scale + xf.offsetY,
  });

  const visualCtx = {
    ctx,
    assets: visualAssets,
    frames,
    events,
    time,
    prev,
    next,
    alpha,
    idx,
    facingPaths,
  };
  const resolvedTerrain = mobaAssets.images.get("terrain/map-bare.jpg") ?? terrain;
  drawTerrain(ctx, resolvedTerrain, mode === "full");
  if (navDebug) drawNavDebug(ctx);
  drawGroundVfx(visualCtx);
  const perspective: "blue" | "red" | null = fogMode === "blue" ? "blue" : fogMode === "red" ? "red" : null;
  if (perspective) drawFog(ctx, next, perspective);
  for (const w of next.wards ?? []) {
    if (perspective && !isFrameWardVisible(next, perspective, w)) continue;
    drawWard(ctx, w, time, mobaAssets, perspective);
  }

  // Smooth Catmull-Rom interpolation across [prev2, prev, next, next2] for champions.
  const prev2ChampMap = new Map(prev2.champions.map((ch) => [ch.id, ch]));
  const prevChampMap = new Map(prev.champions.map((ch) => [ch.id, ch]));
  const nextChampMap = new Map(next.champions.map((ch) => [ch.id, ch]));
  const next2ChampMap = new Map(next2.champions.map((ch) => [ch.id, ch]));
  const champPositions = new Map<string, { x: number; y: number }>();
  for (const ch of next.champions) {
    champPositions.set(ch.id, sampleChampPos(ch.id, ch, prev2ChampMap, prevChampMap, nextChampMap, next2ChampMap, alpha));
  }

  // Unified Y-sort: structures, camps, minions and champions are painted back-to-front by interpolated foot Y.
  const championRunner = createChampionVisualRunner(visualCtx, { skipOverlays: true });
  const prevMinions = new Map(prev.minions.map((m) => [m.id, m]));
  type RenderItem =
    | { kind: "structure"; id: string; y: number; s: MobaStructureFrame }
    | { kind: "camp"; id: string; y: number; c: MobaCampFrame }
    | { kind: "minion"; id: string; y: number; m: MobaMinionFrame; x: number; dx: number }
    | { kind: "champion"; id: string; y: number; x: number; team: MobaTeam };
  const items: RenderItem[] = [];
  for (const s of next.structures) items.push({ kind: "structure", id: s.id, y: s.y, s });
  for (const c of next.camps ?? []) items.push({ kind: "camp", id: c.id, y: c.y, c });
  for (const m of next.minions) {
    const pm = prevMinions.get(m.id);
    const x = pm ? lerp(pm.x, m.x, alpha) : m.x;
    const y = pm ? lerp(pm.y, m.y, alpha) : m.y;
    const dx = pm ? m.x - pm.x : 0;
    items.push({ kind: "minion", id: m.id, y, m, x, dx });
  }
  for (const ch of next.champions) {
    const pos = champPositions.get(ch.id) ?? ch;
    items.push({ kind: "champion", id: ch.id, y: pos.y, x: pos.x, team: ch.team });
  }
  const kindOrder: Record<RenderItem["kind"], number> = { structure: 0, camp: 1, minion: 2, champion: 3 };
  items.sort((a, b) => a.y - b.y || kindOrder[a.kind] - kindOrder[b.kind] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const item of items) {
    if (perspective) {
      if (item.kind === "camp" && !isFramePointVisible(next, perspective, item.c.x, item.c.y)) continue;
      if (item.kind === "minion" && !isFrameUnitVisible(next, perspective, item.m.team, item.x, item.y)) continue;
      if (item.kind === "champion" && !isFrameUnitVisible(next, perspective, item.team, item.x, item.y)) continue;
    }
    if (item.kind === "structure") {
      const respawnWindup =
        item.s.kind === "inhibitor" &&
        !item.s.alive &&
        events.some(
          (e) =>
            (e.type === "inhibitor_respawn" || e.type === "structure_respawned") &&
            e.t > time &&
            e.t - time <= 5 &&
            (e.structure_id === item.s.id || e.inhibitor_id === item.s.id || e.id === item.s.id),
        );
      drawStructure(ctx, item.s, time, mobaAssets, respawnWindup);
    } else if (item.kind === "camp") {
      const attacking =
        item.c.kind === "objective" &&
        item.c.hp < item.c.maxHp &&
        events.some(
          (e) =>
            e.t <= time &&
            time - e.t <= 0.45 &&
            (e.campId === item.c.id ||
              e.camp_id === item.c.id ||
              e.attackerId === item.c.id ||
              e.attacker_id === item.c.id ||
              e.targetId === item.c.id ||
              e.target_id === item.c.id),
        );
      drawCamp(ctx, item.c, time, mode === "full", mobaAssets, attacking);
    } else if (item.kind === "minion") {
      drawMinionAt(ctx, item.m, item.x, item.y, item.dx, time, isOccludedByStructure(item.x, item.y, next.structures));
    } else {
      const pos = champPositions.get(item.id);
      championRunner.drawChampion(item.id, isOccludedByStructure(item.x, item.y, next.structures), pos);
    }
  }
  drawTowerCombatVfx(ctx, next, events, time, champPositions);
  drawForegroundVfx(visualCtx);
  drawMobaVfx(ctx, mobaAssets, next, events, time);

  // Switch to crisp CSS-pixel HiDPI coordinates for screen-space LoL HUD plates & framing.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawHudOverlay2D({
    ctx,
    width: cssW,
    height: cssH,
    frame: next,
    prevFrame: prev,
    time,
    events,
    mode,
    fogMode,
    worldToScreen: (x, y) => {
      const p = worldToScreen(x, y);
      return { sx: p.x, sy: p.y };
    },
    champPositions,
  });

  if (mode === "camera") {
    const vignette = ctx.createRadialGradient(cssW / 2, cssH / 2, Math.min(cssW, cssH) * 0.44, cssW / 2, cssH / 2, Math.max(cssW, cssH) * 0.72);
    vignette.addColorStop(0, "rgba(3,7,12,0)");
    vignette.addColorStop(1, "rgba(3,7,12,0.28)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, cssW, cssH);
  }
  ctx.strokeStyle = mode === "camera" ? "rgba(137,158,184,0.45)" : "rgba(137,158,184,0.35)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, cssW - 1.5, cssH - 1.5);
}

interface Props {
  frames: MobaFrame[];
  time: number;
  events: MobaEvent[];
  mode: MobaViewMode;
  navDebug?: boolean;
  fogMode?: FogMode;
  /** When true the canvas reads getTime() every animation frame; the parent's `time` prop is the throttled HUD time. */
  playing?: boolean;
  getTime?: () => number;
  /** Deterministic directed camera rig; computed locally if omitted. */
  cameraRig?: CameraRig | null;
}

export function MobaCanvas({
  frames,
  time,
  events,
  mode,
  navDebug = false,
  fogMode = "off",
  playing = false,
  getTime,
  cameraRig,
}: Props): ReactElement {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [terrain, setTerrain] = useState<HTMLImageElement | null>(null);
  const [mobaAssets, setMobaAssets] = useState<MobaWorldAssets>(EMPTY_MOBA_WORLD_ASSETS);
  const [visualAssets, setVisualAssets] = useState<ChampionVisualAssets>(EMPTY_VISUAL_ASSETS);
  const rig = useMemo(
    () => cameraRig ?? buildCameraRig(frames, events),
    [cameraRig, frames, events],
  );
  const facingPaths = useMemo(() => buildFacingPaths(frames), [frames]);
  const slugs = useMemo(() => {
    const first = frames.length > 0 ? frames[0] : undefined;
    return first ? championSlugsInFrames([first]) : [];
  }, [frames]);
  const slugKey = slugs.join(",");

  useEffect(() => {
    let cancelled = false;
    void loadMobaWorldAssets().then((a) => {
      if (!cancelled) setMobaAssets(a);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadChampionVisuals(slugs).then((assets) => {
      if (!cancelled) setVisualAssets(assets);
    });
    return () => {
      cancelled = true;
    };
    // The sorted slug key fully identifies which champion visual pack is needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slugKey]);

  useEffect(() => {
    const url = mobaArtUrl("terrain/map-bare.jpg");
    if (!url) return;
    const img = new Image();
    const onLoad = () => setTerrain(img);
    img.addEventListener("load", onLoad);
    img.src = url;
    if (img.complete && img.naturalWidth > 0) setTerrain(img);
    return () => img.removeEventListener("load", onLoad);
  }, []);

  // The canvas owns its display-rate rAF loop. While playing it reads the exact clock through
  // getTime() every frame, independent of React's throttled HUD state. When paused it only
  // redraws when a prop/asset changes (scrub, mode, nav overlay, new match, assets loaded).
  const latest = useRef({
    frames,
    time,
    events,
    mode,
    navDebug,
    fogMode,
    playing,
    getTime,
    terrain,
    mobaAssets,
    visualAssets,
    rig,
    facingPaths,
  });
  latest.current = {
    frames,
    time,
    events,
    mode,
    navDebug,
    fogMode,
    playing,
    getTime,
    terrain,
    mobaAssets,
    visualAssets,
    rig,
    facingPaths,
  };

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cssW = latest.current.mode === "camera" ? CAMERA_CANVAS_W : FULL_CANVAS;
    let cssH = latest.current.mode === "camera" ? CAMERA_CANVAS_H : FULL_CANVAS;
    let dpr = Math.min(2, window.devicePixelRatio || 1);
    let sizeDirty = true;

    const applySize = (w: number, h: number) => {
      const nextW = Math.max(1, Math.round(w));
      const nextH = Math.max(1, Math.round(h));
      const nextDpr = Math.min(2, window.devicePixelRatio || 1);
      if (nextW === cssW && nextH === cssH && nextDpr === dpr && !sizeDirty) return;
      cssW = nextW;
      cssH = nextH;
      dpr = nextDpr;
      const bw = Math.round(cssW * dpr);
      const bh = Math.round(cssH * dpr);
      if (canvas.width !== bw) canvas.width = bw;
      if (canvas.height !== bh) canvas.height = bh;
      sizeDirty = true;
    };

    const rect = canvas.getBoundingClientRect();
    if (rect.width > 1 && rect.height > 1) {
      applySize(rect.width, rect.height);
    } else {
      applySize(cssW, cssH);
    }

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry) return;
            const { width, height } = entry.contentRect;
            if (width > 1 && height > 1) applySize(width, height);
          })
        : null;
    observer?.observe(canvas);

    let raf = 0;
    let prev: (typeof latest.current) | null = null;
    let lastDrawTime = NaN;
    let lastNow = performance.now();
    let camState: CameraView = { x: DESIGN / 2, y: DESIGN / 2, zoom: 1 };
    let camInit = false;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      const s = latest.current;
      const drawTime = s.playing && s.getTime ? s.getTime() : s.time;
      const modeChanged = prev === null || s.mode !== prev.mode;
      if (modeChanged) {
        const r = canvas.getBoundingClientRect();
        if (r.width > 1 && r.height > 1) applySize(r.width, r.height);
        else sizeDirty = true;
      }
      const targetCam = cameraRigViewAt(s.rig, drawTime);

      if (!camInit || !s.playing || modeChanged) {
        camState = { ...targetCam };
        camInit = true;
      } else {
        const k = 1 - Math.exp(-10 * dt);
        camState = {
          ...targetCam,
          x: lerp(camState.x, targetCam.x, k),
          y: lerp(camState.y, targetCam.y, k),
          zoom: lerp(camState.zoom, targetCam.zoom, k),
        };
      }

      const keyChanged =
        prev === null ||
        sizeDirty ||
        s.frames !== prev.frames ||
        s.events !== prev.events ||
        s.mode !== prev.mode ||
        s.navDebug !== prev.navDebug ||
        s.fogMode !== prev.fogMode ||
        s.terrain !== prev.terrain ||
        s.mobaAssets !== prev.mobaAssets ||
        s.visualAssets !== prev.visualAssets ||
        s.rig !== prev.rig ||
        s.facingPaths !== prev.facingPaths ||
        s.time !== prev.time ||
        s.playing !== prev.playing;
      const camMoving =
        s.playing &&
        (Math.abs(camState.x - targetCam.x) > 0.05 ||
          Math.abs(camState.y - targetCam.y) > 0.05 ||
          Math.abs(camState.zoom - targetCam.zoom) > 0.001);
      if (!keyChanged && drawTime === lastDrawTime && !camMoving) return;

      drawFrame(
        ctx,
        cssW,
        cssH,
        dpr,
        s.terrain,
        s.mobaAssets,
        s.visualAssets,
        camState,
        s.facingPaths,
        s.mode,
        s.navDebug,
        s.frames,
        drawTime,
        s.events,
        s.fogMode,
      );
      sizeDirty = false;
      lastDrawTime = drawTime;
      prev = { ...s };
      const probe = canvas as HTMLCanvasElement & { __mobaDraws?: number; __mobaDrawTime?: number };
      probe.__mobaDraws = (probe.__mobaDraws ?? 0) + 1;
      probe.__mobaDrawTime = drawTime;
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={ref}
      className={`moba-canvas ${mode}`}
      aria-label={mode === "camera" ? "MOBA 16:9 action camera map" : "MOBA three-lane full map"}
    />
  );
}
