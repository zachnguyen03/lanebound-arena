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
import { formatClock, frameIndexAt } from "./model";
import terrainUrl from "./assets/sanctum-citadel-map.jpg";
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
/** Generated Sanctum Citadel concept map, calibrated so the painted bases line up with world bases. */
const TERRAIN_SCALE = 1.112;
/** Art scale: 48/64 keeps unit drawings constant relative to the 64-unit world. */
const ART = 48 / WORLD;

export type MobaViewMode = "full" | "camera";
export type FogMode = "off" | "blue" | "red";

const TEAM_COLOR: Record<MobaTeam, string> = { blue: "#4da3ff", red: "#f5477a" };
const TEAM_DARK: Record<MobaTeam, string> = { blue: "#0c2138", red: "#351322" };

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

function drawTerrain(ctx: CanvasRenderingContext2D, terrain: HTMLImageElement | null, showLabels: boolean): void {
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
  // Obstacles and structure footprints.
  ctx.lineWidth = 2;
  for (const o of MOBA_MAP_DEF.obstacles) {
    ctx.strokeStyle = "rgba(255, 203, 107, 0.95)";
    ctx.beginPath();
    ctx.ellipse(wx(o.x), wy(o.y), o.rx * PX, o.ry * PX, 0, 0, Math.PI * 2);
    ctx.stroke();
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

function drawWard(ctx: CanvasRenderingContext2D, w: MobaWardFrame, time: number): void {
  const cx = wx(w.x);
  const cy = wy(w.y);
  const color = w.team === "blue" ? "#7cc4ff" : "#ff9ab8";
  const control = w.kind === "control";
  ctx.save();
  const pulse = 0.5 + 0.5 * Math.sin(time * 2.2 + w.x);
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

function drawStructure(ctx: CanvasRenderingContext2D, s: MobaStructureFrame, time: number): void {
  {
    const cx = wx(s.x);
    const cy = wy(s.y);
    const color = TEAM_COLOR[s.team];
    const dark = TEAM_DARK[s.team];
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

function drawCamp(ctx: CanvasRenderingContext2D, c: MobaCampFrame, time: number, fullMap: boolean): void {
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
    ctx.fillStyle = isObjective ? "#f7e2a6" : "#b5c4d8";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `600 ${isObjective ? 8 : 7}px Tomorrow, sans-serif`;
    const timer = formatClock(Math.max(0, c.respawnIn));
    const label = c.spawnCount === 0 ? `${c.name.toUpperCase()} · SPAWN ${timer}` : `${isObjective ? c.name.toUpperCase() : "CAMP"} · ${timer}`;
    ctx.fillText(label, cx, cy + (isObjective ? r + 10 : 14));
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

function drawMinionAt(ctx: CanvasRenderingContext2D, m: MobaMinionFrame, x: number, y: number, occluded: boolean): void {
  {
    const cx = wx(x);
    const cy = wy(y);
    const banner = m.banner === true;
    const color = banner ? "#f2c14e" : TEAM_COLOR[m.team];
    const size = (banner ? 7.5 : m.kind === "super" ? 7 : m.kind === "siege" ? 6 : m.kind === "caster" ? 4.2 : 4.6) * ART;
    ctx.save();
    if (occluded) ctx.globalAlpha *= 0.56;
    ctx.fillStyle = color;
    ctx.strokeStyle = "rgba(4,8,12,0.9)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (m.kind === "caster") {
      ctx.moveTo(cx, cy - size);
      ctx.lineTo(cx + size, cy);
      ctx.lineTo(cx, cy + size);
      ctx.lineTo(cx - size, cy);
      ctx.closePath();
    } else if (m.kind === "siege" || m.kind === "super") {
      ctx.rect(cx - size, cy - size, size * 2, size * 2);
    } else {
      ctx.arc(cx, cy, size, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    if (banner) {
      ctx.strokeStyle = "#fff1c2";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + size * 0.7, cy - size * 1.7);
      ctx.lineTo(cx + size * 2.1, cy - size * 1.15);
      ctx.lineTo(cx + size * 0.7, cy - size * 0.6);
      ctx.closePath();
      ctx.fillStyle = "#f2c14e";
      ctx.fill();
      ctx.stroke();
    }
    if (m.kind === "super" || m.kind === "siege" || banner) {
      drawHpBar(ctx, cx - 8 * ART, cy - size - 5 * ART, 16 * ART, 2.5, m.hp / m.maxHp, "#f2c14e");
    }
    ctx.restore();
  }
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

function applyTransform(ctx: CanvasRenderingContext2D, mode: MobaViewMode, cam: CameraView): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  if (mode === "camera") {
    // Camera canvas is 16:9; zoom is driven per-sample by the deterministic director.
    const scale = (W * cam.zoom) / DESIGN;
    ctx.setTransform(scale, 0, 0, scale, W / 2 - cam.x * scale, H / 2 - cam.y * scale);
  } else {
    const scale = W / DESIGN;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  terrain: HTMLImageElement | null,
  visualAssets: ChampionVisualAssets,
  cameraRig: CameraRig | null,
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
  const span = next.t - prev.t;
  const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (time - prev.t) / span)) : 1;
  const cam = cameraRigViewAt(cameraRig, time);
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  applyTransform(ctx, mode, cam);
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
  drawTerrain(ctx, terrain, mode === "full");
  if (navDebug) drawNavDebug(ctx);
  drawGroundVfx(visualCtx);
  const perspective: "blue" | "red" | null = fogMode === "blue" ? "blue" : fogMode === "red" ? "red" : null;
  if (perspective) drawFog(ctx, next, perspective);
  for (const w of next.wards ?? []) {
    if (perspective && !isFrameWardVisible(next, perspective, w)) continue;
    drawWard(ctx, w, time);
  }

  // Unified Y-sort: structures, minions and champions are painted back-to-front by interpolated foot Y.
  // Units standing just behind a living structure fade so the foreground structure occludes them cleanly.
  const championRunner = createChampionVisualRunner(visualCtx);
  const prevMinions = new Map(prev.minions.map((m) => [m.id, m]));
  const prevChampions = new Map(prev.champions.map((ch) => [ch.id, ch]));
  type RenderItem =
    | { kind: "structure"; id: string; y: number; s: MobaStructureFrame }
    | { kind: "camp"; id: string; y: number; c: MobaCampFrame }
    | { kind: "minion"; id: string; y: number; m: MobaMinionFrame; x: number }
    | { kind: "champion"; id: string; y: number; x: number; team: MobaTeam };
  const items: RenderItem[] = [];
  for (const s of next.structures) items.push({ kind: "structure", id: s.id, y: s.y, s });
  for (const c of next.camps ?? []) items.push({ kind: "camp", id: c.id, y: c.y, c });
  for (const m of next.minions) {
    const pm = prevMinions.get(m.id);
    const x = pm ? lerp(pm.x, m.x, alpha) : m.x;
    const y = pm ? lerp(pm.y, m.y, alpha) : m.y;
    items.push({ kind: "minion", id: m.id, y, m, x });
  }
  for (const ch of next.champions) {
    const pc = prevChampions.get(ch.id) ?? ch;
    items.push({ kind: "champion", id: ch.id, y: lerp(pc.y, ch.y, alpha), x: lerp(pc.x, ch.x, alpha), team: ch.team });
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
      drawStructure(ctx, item.s, time);
    } else if (item.kind === "camp") {
      drawCamp(ctx, item.c, time, mode === "full");
    } else if (item.kind === "minion") {
      drawMinionAt(ctx, item.m, item.x, item.y, isOccludedByStructure(item.x, item.y, next.structures));
    } else {
      championRunner.drawChampion(item.id, isOccludedByStructure(item.x, item.y, next.structures));
    }
  }
  drawForegroundVfx(visualCtx);
  // Broadcast finishing: subtle screen-space vignette in the 16:9 camera to focus the action,
  // then a crisp frame border.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (mode === "camera") {
    const vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.44, W / 2, H / 2, Math.max(W, H) * 0.72);
    vignette.addColorStop(0, "rgba(3,7,12,0)");
    vignette.addColorStop(1, "rgba(3,7,12,0.28)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.strokeStyle = mode === "camera" ? "rgba(137,158,184,0.45)" : "rgba(137,158,184,0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);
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
    const img = new Image();
    const onLoad = () => setTerrain(img);
    img.addEventListener("load", onLoad);
    img.src = terrainUrl;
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
    visualAssets,
    rig,
    facingPaths,
  };

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let prev: (typeof latest.current) | null = null;
    let lastDrawTime = NaN;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const s = latest.current;
      const drawTime = s.playing && s.getTime ? s.getTime() : s.time;
      const keyChanged =
        prev === null ||
        s.frames !== prev.frames ||
        s.events !== prev.events ||
        s.mode !== prev.mode ||
        s.navDebug !== prev.navDebug ||
        s.fogMode !== prev.fogMode ||
        s.terrain !== prev.terrain ||
        s.visualAssets !== prev.visualAssets ||
        s.rig !== prev.rig ||
        s.facingPaths !== prev.facingPaths ||
        s.time !== prev.time ||
        s.playing !== prev.playing;
      if (!keyChanged && drawTime === lastDrawTime) return;
      drawFrame(ctx, s.terrain, s.visualAssets, s.rig, s.facingPaths, s.mode, s.navDebug, s.frames, drawTime, s.events, s.fogMode);
      lastDrawTime = drawTime;
      prev = { ...s };
      const probe = canvas as HTMLCanvasElement & { __mobaDraws?: number; __mobaDrawTime?: number };
      probe.__mobaDraws = (probe.__mobaDraws ?? 0) + 1;
      probe.__mobaDrawTime = drawTime;
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={ref}
      width={mode === "camera" ? CAMERA_CANVAS_W : FULL_CANVAS}
      height={mode === "camera" ? CAMERA_CANVAS_H : FULL_CANVAS}
      className={`moba-canvas ${mode}`}
      aria-label={mode === "camera" ? "MOBA 16:9 action camera map" : "MOBA three-lane full map"}
    />
  );
}
