/**
 * Champion health / name / cast / recall / status overlays for the MOBA
 * Exhibition canvas. Kept in design-space pixels so labels stay crisp in both
 * the 16:9 1.8x action camera and the full-map view.
 */
import type { MobaChampionFrame } from "@sim/moba/index";
import {
  GOLD,
  GOLD_RGB,
  TEAM_COLOR,
  ccStyleFor,
  clamp01,
  drawPill,
  roundedRectPath,
} from "./fight-styles";

export const OVERLAY_LAYOUT = {
  hpWidth: 36,
  hpHeight: 4.8,
  /** HP bar center Y relative to the champion foot Y. */
  hpOffsetY: -43,
  /** Name pill center Y relative to the champion foot Y. */
  nameOffsetY: 17,
  nameFont: "600 9px Tomorrow, sans-serif",
  namePillHeight: 12,
  levelRadius: 5.7,
};

export interface OverlayCastInfo {
  skill: "Q" | "W" | "R";
  /** Windup progress 0..1 (fills to the release tick). */
  progress: number;
  /** >= 0 while the release flash plays, otherwise -1. */
  releaseAge: number;
  support: boolean;
}

export interface OverlayRecallInfo {
  /** Channel progress 0..1. */
  progress: number;
}

export interface OverlayCcInfo {
  kind: string;
  age: number;
}

export interface OverlayParams {
  ch: MobaChampionFrame;
  cx: number;
  cy: number;
  time: number;
  /** 0 when no recent damage, else previous-tick hp ratio for the pale damage chip. */
  ghostRatio: number;
  ghostAlpha: number;
  hitFlash: number;
  cast: OverlayCastInfo | null;
  recall: OverlayRecallInfo | null;
  cc: OverlayCcInfo | null;
  levelUp: { level: number; age: number } | null;
  /** 0..1 progress of the respawn timer when dead. */
  respawnProgress: number;
  /** Stacked positions for the HP block and name pill. */
  hpY: number;
  nameY: number;
  /** Whether a leader line is drawn because the label was offset to avoid overlap. */
  hpShifted: boolean;
  nameShifted: boolean;
}

/** Two simple collision-avoidance stacks for champion chrome (drawn in y-sort order). */
export class OverlayStacker {
  private readonly hpBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];
  private readonly nameBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];

  placeHp(cx: number, baseY: number): { y: number; shifted: boolean } {
    const w = 50;
    const h = 16;
    let y = baseY;
    let shifted = false;
    for (let pass = 0; pass < 4; pass++) {
      let hit = false;
      for (const box of this.hpBoxes) {
        if (Math.abs(box.x + box.w / 2 - cx) < w - 6 && y < box.y + box.h + 1 && y + h > box.y - 1) {
          y = box.y - h - 2;
          hit = true;
          shifted = true;
        }
      }
      if (!hit) break;
    }
    this.hpBoxes.push({ x: cx - w / 2, y, w, h });
    return { y, shifted };
  }

  placeName(cx: number, baseY: number, pillW: number): { y: number; shifted: boolean } {
    const w = Math.max(28, pillW + 4);
    const h = 13;
    let y = baseY;
    let shifted = false;
    for (let pass = 0; pass < 5; pass++) {
      let hit = false;
      for (const box of this.nameBoxes) {
        const overlapX = Math.abs(box.x + box.w / 2 - cx) < (box.w + w) / 2 - 4;
        const overlapY = y + h / 2 > box.y - 1 && y - h / 2 < box.y + box.h + 1;
        if (overlapX && overlapY) {
          y = box.y + box.h + h / 2 + 2.5;
          hit = true;
          shifted = true;
        }
      }
      if (!hit) break;
    }
    this.nameBoxes.push({ x: cx - w / 2, y: y - h / 2, w, h });
    return { y, shifted };
  }
}

function drawBar(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  ratio: number,
  fill: string,
  rim: string,
  ghostRatio: number,
  ghostAlpha: number,
  hitFlash: number,
): void {
  const r = Math.max(0, Math.min(1, ratio));
  // Dark drop shadow + crisp border for terrain contrast.
  c.fillStyle = "rgba(3,6,11,0.72)";
  roundedRectPath(c, x - 1.6, y - 1.6, w + 3.2, h + 3.2, 2.2);
  c.fill();
  c.fillStyle = "rgba(8,13,21,0.94)";
  roundedRectPath(c, x - 0.7, y - 0.7, w + 1.4, h + 1.4, 1.5);
  c.fill();
  c.fillStyle = "#172230";
  c.fillRect(x, y, w, h);
  if (ghostRatio > r + 0.002 && ghostAlpha > 0.02) {
    c.globalAlpha *= clamp01(ghostAlpha);
    c.fillStyle = "rgba(255,247,225,0.88)";
    c.fillRect(x + w * r, y, w * Math.min(1, ghostRatio - r), h);
    c.globalAlpha /= clamp01(ghostAlpha);
  }
  c.fillStyle = fill;
  c.fillRect(x, y, w * r, h);
  // Soft top sheen so the team-coloured bar reads as a solid painted plate.
  c.fillStyle = "rgba(255,255,255,0.22)";
  c.fillRect(x, y, w * r, Math.max(1, h * 0.38));
  if (hitFlash > 0.02) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.globalAlpha *= clamp01(hitFlash) * 0.85;
    c.fillStyle = "#ffffff";
    c.fillRect(x, y, w * r, h);
    c.restore();
  }
  // 50% threshold notch.
  c.fillStyle = "rgba(4,8,13,0.55)";
  c.fillRect(x + w * 0.5 - 0.35, y, 0.7, h);
  c.strokeStyle = rim;
  c.lineWidth = 0.8;
  roundedRectPath(c, x - 0.35, y - 0.35, w + 0.7, h + 0.7, 1.2);
  c.stroke();
}

function drawLevelBadge(c: CanvasRenderingContext2D, x: number, y: number, level: number, teamColor: string): void {
  c.save();
  const r = OVERLAY_LAYOUT.levelRadius;
  c.fillStyle = "rgba(4,8,14,0.94)";
  c.beginPath();
  c.arc(x, y, r + 1.4, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#0a111b";
  c.beginPath();
  c.arc(x, y, r - 0.4, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = teamColor;
  c.lineWidth = 1.7;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = "#f7faff";
  c.font = "700 7.2px Oxanium, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(String(level), x, y + 0.4);
  c.restore();
}

function drawCastBar(c: CanvasRenderingContext2D, cx: number, y: number, cast: OverlayCastInfo, teamColor: string): void {
  const w = 34;
  const h = 3.4;
  const x = cx - w / 2;
  const isUlt = cast.skill === "R";
  const color = cast.support ? "#7fe3b0" : isUlt ? GOLD : teamColor;
  // Recessed track.
  c.fillStyle = "rgba(3,6,11,0.85)";
  roundedRectPath(c, x - 1.4, y - 1.4, w + 2.8, h + 2.8, 2);
  c.fill();
  c.fillStyle = "#141e2b";
  c.fillRect(x, y, w, h);
  if (isUlt) {
    // Gold halo behind ultimate cast bars.
    c.save();
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = 0.35 + 0.25 * Math.sin(cast.progress * Math.PI);
    c.fillStyle = GOLD;
    c.fillRect(x - 1, y - 1, w + 2, h + 2);
    c.restore();
  }
  const fill = cast.releaseAge >= 0 ? 1 : clamp01(cast.progress);
  c.fillStyle = color;
  c.fillRect(x, y, w * fill, h);
  c.fillStyle = "rgba(255,255,255,0.34)";
  c.fillRect(x, y, w * fill, 1.2);
  // Skill chip on the left.
  const chipX = x - 7;
  const chipY = y + h / 2;
  c.fillStyle = "rgba(4,8,14,0.95)";
  roundedRectPath(c, chipX - 4.8, chipY - 4.8, 9.6, 9.6, 2);
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = 1.1;
  c.stroke();
  c.fillStyle = color;
  c.font = "700 7px Oxanium, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(cast.skill, chipX, chipY + 0.4);
}

function drawRecallBar(c: CanvasRenderingContext2D, cx: number, y: number, progress: number, time: number): void {
  const w = 50;
  const h = 3.2;
  const x = cx - w / 2;
  const pulse = 0.72 + 0.28 * Math.sin(time * 6.2);
  c.fillStyle = "rgba(3,6,11,0.86)";
  roundedRectPath(c, x - 1.4, y - 7.4, w + 2.8, 12.6, 3);
  c.fill();
  c.strokeStyle = `rgba(${GOLD_RGB},${(0.55 + 0.35 * pulse).toFixed(2)})`;
  c.lineWidth = 1;
  c.stroke();
  c.fillStyle = "#18202a";
  c.fillRect(x, y + 1.2, w, h);
  c.fillStyle = GOLD;
  c.fillRect(x, y + 1.2, w * clamp01(progress), h);
  c.fillStyle = "rgba(255,255,255,0.35)";
  c.fillRect(x, y + 1.2, w * clamp01(progress), 1);
  c.fillStyle = "#ffe8a8";
  c.font = "700 6.6px Tomorrow, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("RECALL", cx, y - 2.2);
}

function drawCcGlyph(c: CanvasRenderingContext2D, kind: string, x: number, y: number, color: string, time: number): void {
  const style = ccStyleFor(kind);
  c.save();
  c.translate(x, y);
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = 1.1;
  c.lineCap = "round";
  if (style.glyph === "stun") {
    // Orbiting three stars.
    for (let i = 0; i < 3; i++) {
      const a = time * 3.4 + (i * Math.PI * 2) / 3;
      c.beginPath();
      c.arc(Math.cos(a) * 2.4, Math.sin(a) * 1.5, 1.05, 0, Math.PI * 2);
      c.fill();
    }
  } else if (style.glyph === "root") {
    // Anchor / thorn root.
    c.beginPath();
    c.moveTo(-2.6, -1.2);
    c.lineTo(2.6, -1.2);
    c.moveTo(0, -2.8);
    c.lineTo(0, 2.8);
    c.moveTo(-1.8, 1.6);
    c.lineTo(0, 0.2);
    c.lineTo(1.8, 1.6);
    c.stroke();
  } else if (style.glyph === "silence") {
    // Crossed-out rune dot.
    c.beginPath();
    c.arc(0, 0, 2.3, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.moveTo(-2.3, 2.3);
    c.lineTo(2.3, -2.3);
    c.stroke();
  } else if (style.glyph === "slow") {
    // Frost flake.
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      c.beginPath();
      c.moveTo(-Math.cos(a) * 2.7, -Math.sin(a) * 2.7);
      c.lineTo(Math.cos(a) * 2.7, Math.sin(a) * 2.7);
      c.stroke();
    }
  } else {
    // Downward chevron for weaken.
    c.beginPath();
    c.moveTo(-2.6, -2);
    c.lineTo(0, 0.8);
    c.lineTo(2.6, -2);
    c.moveTo(-2.6, 0.8);
    c.lineTo(0, 3.4);
    c.lineTo(2.6, 0.8);
    c.stroke();
  }
  c.restore();
}

function drawCcBadge(c: CanvasRenderingContext2D, x: number, y: number, cc: OverlayCcInfo, time: number): void {
  const style = ccStyleFor(cc.kind);
  const pulse = 0.85 + 0.15 * Math.sin(time * 8);
  c.save();
  c.fillStyle = "rgba(4,8,14,0.95)";
  c.beginPath();
  c.arc(x, y, 5.6, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = style.hex;
  c.globalAlpha = pulse;
  c.lineWidth = 1.3;
  c.beginPath();
  c.arc(x, y, 5.1, 0, Math.PI * 2);
  c.stroke();
  c.globalAlpha = 1;
  drawCcGlyph(c, cc.kind, x, y, style.hex, time);
  c.restore();
}

/** Draw the full champion chrome (HP, name, cast/recall, CC badge or respawn timer). */
export function drawChampionOverlay(c: CanvasRenderingContext2D, p: OverlayParams): void {
  const { ch, cx, cy, time } = p;

  if (!ch.alive) {
    c.save();
    const remain = Math.max(0, Math.ceil(ch.respawnIn));
    const x = cx;
    const y = cy + 2;
    // Dark medallion with progress arc.
    c.fillStyle = "rgba(5,9,15,0.86)";
    c.beginPath();
    c.arc(x, y, 12.6, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "rgba(126,140,160,0.55)";
    c.lineWidth = 2;
    c.beginPath();
    c.arc(x, y, 11.2, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = TEAM_COLOR[ch.team];
    c.lineWidth = 2.2;
    c.lineCap = "round";
    c.beginPath();
    c.arc(x, y, 11.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp01(p.respawnProgress));
    c.stroke();
    c.fillStyle = "#f0f5fc";
    c.font = "700 8.6px Oxanium, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(`${remain}s`, x, y + 0.6);
    c.restore();
    return;
  }

  const teamColor = TEAM_COLOR[ch.team];
  const ratio = ch.maxHp > 0 ? ch.hp / ch.maxHp : 0;
  const hpY = p.hpY;
  const w = OVERLAY_LAYOUT.hpWidth;
  const h = OVERLAY_LAYOUT.hpHeight;

  // HP fill uses saturated team colour (blue/red) so teams read instantly; low HP shifts to warm amber.
  const low = ratio < 0.3;
  const fill = low ? (Math.sin(time * 9 + ch.x) > 0 ? "#ffcf66" : teamColor) : teamColor;
  const border = low ? GOLD : teamColor;

  // Leader tick when labels were stacked away from the body.
  if (p.hpShifted || p.nameShifted) {
    c.save();
    c.globalAlpha = 0.5;
    c.strokeStyle = teamColor;
    c.lineWidth = 0.8;
    c.setLineDash([2, 2]);
    if (p.hpShifted) {
      c.beginPath();
      c.moveTo(cx, hpY + h + 2);
      c.lineTo(cx, cy - 30);
      c.stroke();
    }
    if (p.nameShifted) {
      c.beginPath();
      c.moveTo(cx, cy + 9);
      c.lineTo(cx, p.nameY - 6);
      c.stroke();
    }
    c.restore();
  }

  // Team pip on the left of the bar + HP bar.
  c.fillStyle = "rgba(4,8,14,0.95)";
  roundedRectPath(c, cx - w / 2 - 5, hpY - 1.6, 4.2, h + 3.2, 1.4);
  c.fill();
  c.fillStyle = teamColor;
  roundedRectPath(c, cx - w / 2 - 4.2, hpY - 0.8, 2.6, h + 1.6, 1);
  c.fill();

  drawBar(c, cx - w / 2, hpY, w, h, ratio, fill, border, p.ghostRatio, p.ghostAlpha, p.hitFlash);

  // Level badge left of the bar.
  drawLevelBadge(c, cx - w / 2 - 10.6, hpY + h / 2, ch.level, teamColor);

  // Cast / recall bars stacked above HP.
  let above = hpY - 7;
  if (p.cast) {
    const isUlt = p.cast.skill === "R";
    const releaseFade = p.cast.releaseAge >= 0 ? clamp01(1 - p.cast.releaseAge / 0.28) : 1;
    c.save();
    c.globalAlpha *= releaseFade;
    drawCastBar(c, cx, above - 1.5, p.cast, teamColor);
    c.restore();
    above -= isUlt ? 12.5 : 10.5;
  }
  if (p.recall) {
    drawRecallBar(c, cx, above - 3, p.recall.progress, time);
    above -= 16;
  }

  // CC badge to the right of the HP bar.
  if (p.cc) drawCcBadge(c, cx + w / 2 + 6.5, hpY + h / 2, p.cc, time);

  // Level-up chip floating above the head.
  if (p.levelUp && p.levelUp.age >= 0 && p.levelUp.age < 0.95) {
    const k = clamp01(p.levelUp.age / 0.95);
    const y = above - 9 - easeOutLabel(k) * 8;
    const label = `LEVEL ${p.levelUp.level}`;
    c.save();
    c.globalAlpha *= k < 0.72 ? 1 : clamp01(1 - (k - 0.72) / 0.28);
    c.font = "700 7px Tomorrow, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    const tw = c.measureText(label).width + 12;
    drawPill(c, cx - tw / 2, y - 6.2, tw, 12.4, 3.5, "rgba(48,34,8,0.94)", GOLD, 1.1);
    c.fillStyle = "#ffe6a0";
    c.fillText(label, cx, y + 0.5);
    c.restore();
  }

  // Name pill below the feet.
  const name = ch.champ.length === 0 ? ch.champ : ch.champ[0]!.toUpperCase() + ch.champ.slice(1);
  c.save();
  c.font = OVERLAY_LAYOUT.nameFont;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const textW = c.measureText(name).width;
  const pillW = textW + 11;
  const pillH = OVERLAY_LAYOUT.namePillHeight;
  const ny = p.nameY;
  // Soft dark backing and team-coloured rim.
  c.fillStyle = "rgba(3,6,11,0.55)";
  roundedRectPath(c, cx - pillW / 2 - 1, ny - pillH / 2 - 1, pillW + 2, pillH + 2, 4.6);
  c.fill();
  c.fillStyle = "rgba(5,9,15,0.9)";
  roundedRectPath(c, cx - pillW / 2, ny - pillH / 2, pillW, pillH, 4);
  c.fill();
  c.strokeStyle = teamColor;
  c.lineWidth = 1.05;
  c.globalAlpha *= 0.85;
  roundedRectPath(c, cx - pillW / 2 + 0.4, ny - pillH / 2 + 0.4, pillW - 0.8, pillH - 0.8, 3.7);
  c.stroke();
  c.globalAlpha /= 0.85;
  // Team-coloured underline tick under the name.
  c.fillStyle = teamColor;
  c.fillRect(cx - pillW / 2 + 2, ny + pillH / 2 - 1.1, pillW - 4, 1.1);
  c.fillStyle = ch.team === "blue" ? "#d9ecff" : "#ffd7e2";
  c.fillText(name, cx, ny + 0.2);
  c.restore();
}

function easeOutLabel(k: number): number {
  return 1 - (1 - k) * (1 - k);
}

/** Measure the name pill width for collision layout before drawing. */
export function measureNamePill(c: CanvasRenderingContext2D, champ: string): number {
  const name = champ.length === 0 ? champ : champ[0]!.toUpperCase() + champ.slice(1);
  c.save();
  c.font = OVERLAY_LAYOUT.nameFont;
  const w = c.measureText(name).width + 11;
  c.restore();
  return w;
}

export type { MobaChampionFrame };
