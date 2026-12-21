/**
 * Fight feedback pass: basic attack VFX (all 30 attack styles), ability hit
 * flashes, CC/status auras & tags, combo cues, floating damage numbers, kill
 * bursts, level-ups, respawns, objective destruction and ultimate callouts.
 *
 * Rendered after models + curated atlas cast recipes so the read sits cleanly
 * on top. Presentation-only and deterministic from replay events/time.
 */
import type { MobaChampionFrame, MobaEvent, MobaTeam } from "@sim/moba/index";
import type { ChampionVisualAssets } from "./champ-visuals";
import {
  GOLD,
  GROUND_Y,
  TEAM_COLOR,
  TEAM_LIGHT,
  ccStyleFor,
  champProfile,
  clamp01,
  diamondPath,
  drawPill,
  easeOutCubic,
  easeOutQuint,
  lerp,
  plusPath,
  shadeGroundDisc,
  starPath,
  strokeGroundRing,
  teamPalette,
  triPath,
  wx,
  wy,
  type ChampFxProfile,
  type FightPalette,
} from "./fight-styles";
import {
  eventNum,
  findChampion,
  lowerBoundTime,
  type FightVisualContext,
} from "./fight-fx";

function beginLight(c: CanvasRenderingContext2D): void {
  c.save();
  c.globalCompositeOperation = "lighter";
}
function endLight(c: CanvasRenderingContext2D): void {
  c.restore();
}

function drawTaperLine(
  c: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  color: string,
  alpha: number,
): void {
  if (alpha <= 0.01) return;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  const nx = (-dy / len) * width * 0.5;
  const ny = (dx / len) * width * 0.5;
  c.globalAlpha = alpha;
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x0 + nx, y0 + ny);
  c.lineTo(x1, y1);
  c.lineTo(x0 - nx, y0 - ny);
  c.closePath();
  c.fill();
}

function drawRotatedSprite(
  c: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  scale: number,
  angle: number,
  alpha: number,
  forceFlip: "left" | "right" | null = null,
): void {
  if (alpha <= 0.01) return;
  c.save();
  c.globalAlpha *= alpha;
  c.translate(x, y);
  c.rotate(angle);
  const flip = forceFlip ? forceFlip === "left" : Math.cos(angle) < 0;
  if (flip) c.scale(1, -1);
  c.imageSmoothingEnabled = true;
  c.drawImage(
    img,
    (-img.naturalWidth * scale) / 2,
    (-img.naturalHeight * scale) / 2,
    img.naturalWidth * scale,
    img.naturalHeight * scale,
  );
  c.restore();
}

// ---------------------------------------------------------------------------
// Basic attacks
// ---------------------------------------------------------------------------

function drawSlashArcShape(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  rot: number,
  age: number,
  dur: number,
  radius: number,
  colorHex: string,
  colorRgb: string,
  arcDeg: number,
  lineWidth: number,
  sweepFrom: number,
  sweepTo: number,
): void {
  if (age < 0 || age > dur) return;
  const k = clamp01(age / dur);
  const fade = Math.pow(1 - k, 1.45);
  const snap = easeOutQuint(k);
  const half = (arcDeg * Math.PI) / 360;
  const a0 = lerp(-half, half, sweepFrom);
  const a1 = lerp(-half, half, lerp(sweepFrom, sweepTo, 0.35 + 0.65 * snap));
  c.save();
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = fade * 0.55;
  c.strokeStyle = "rgba(5,9,14,0.95)";
  c.lineWidth = lineWidth + 2.2;
  c.lineCap = "round";
  c.beginPath();
  c.ellipse(0, 0, radius, radius * 0.62, 0, a0, a1);
  c.stroke();
  c.globalCompositeOperation = "lighter";
  c.globalAlpha = fade * 0.62;
  c.strokeStyle = `rgb(${colorRgb})`;
  c.lineWidth = lineWidth;
  c.beginPath();
  c.ellipse(0, 0, radius, radius * 0.62, 0, a0, a1);
  c.stroke();
  c.globalAlpha = fade * 0.9;
  c.strokeStyle = colorHex;
  c.lineWidth = Math.max(0.9, lineWidth * 0.36);
  c.beginPath();
  c.ellipse(0, 0, radius * 1.02, radius * 0.64, 0, a0, a1);
  c.stroke();
  c.restore();
  void rot;
  void angle;
}

function drawBasicMelee(
  c: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  angle: number,
  dist: number,
  age: number,
  prof: ChampFxProfile,
  palette: FightPalette,
  isCrit: boolean,
  seq: number,
  intensity: number,
): void {
  const contactDist = Math.min(dist, 38);
  const px = sx + Math.cos(angle) * contactDist;
  const py = sy + Math.sin(angle) * contactDist - 12;
  const critScale = isCrit ? 1.28 : 1;
  const style = prof.attack;

  // Grounded forward lunge streak for heavy / slashing weapons.
  if (age < 0.16) {
    const lk = age / 0.16;
    const fade = (1 - lk) * 0.4 * intensity;
    c.save();
    c.globalCompositeOperation = "lighter";
    c.strokeStyle = `rgb(${prof.primaryRgb})`;
    c.globalAlpha = fade;
    c.lineWidth = style === "slam" ? 2.6 : 1.7;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(sx + Math.cos(angle) * 6, sy - 10 + Math.sin(angle) * 3);
    c.lineTo(px, py);
    c.stroke();
    c.restore();
  }

  c.save();
  c.translate(px, py);
  c.rotate(angle * 0.25);
  if (style === "slam") {
    // Overhead slam: thick arc + ground dust + rock chips.
    drawSlashArcShape(c, 0, 0, 0, 0, age, 0.3, 19 * critScale, prof.secondary, prof.secondaryRgb, 150, 5.2, 0.36, 0.64);
    const dAge = age - 0.02;
    if (dAge >= 0 && dAge < 0.42) {
      const k = dAge / 0.42;
      const fade = Math.pow(1 - k, 1.5);
      const rx = (11 + k * 22) * critScale;
      c.save();
      c.globalCompositeOperation = "source-over";
      c.globalAlpha = fade * 0.42 * intensity;
      c.fillStyle = `rgb(${prof.secondaryRgb})`;
      c.beginPath();
      c.ellipse(0, 12, rx, rx * GROUND_Y * 0.82, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
      strokeGroundRing(c, 0, 12, rx, rx * GROUND_Y * 0.82, prof.primary, fade * 0.65 * intensity, 1.4, false, 0, true);
      c.save();
      c.globalCompositeOperation = "lighter";
      c.fillStyle = prof.primary;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + seq * 0.7;
        const r = rx * (0.6 + k * 0.6);
        triPath(c, Math.cos(a) * r, 12 + Math.sin(a) * r * GROUND_Y - k * 5, 3.1 * (1 - k * 0.4), a + k * 2);
        c.fill();
      }
      c.restore();
    }
  } else if (style === "twin") {
    drawSlashArcShape(c, 0, 0, 0, 0, age, 0.24, 17 * critScale, prof.primary, prof.primaryRgb, 118, 3.6, 0.12, 0.62);
    drawSlashArcShape(c, 0, 0, 0, 0, age - 0.05, 0.24, 16 * critScale, prof.secondary, prof.secondaryRgb, 112, 3.2, 0.7, 0.2);
  } else if (style === "claw") {
    for (let i = -1; i <= 1; i++) {
      c.save();
      c.rotate(i * 0.2);
      drawSlashArcShape(c, i * 1.5, i * 2.2, 0, 0, age - Math.abs(i) * 0.025, 0.22, (16 + (i === 0 ? 2.5 : 0)) * critScale, i === 0 ? prof.primary : prof.secondary, i === 0 ? prof.primaryRgb : prof.secondaryRgb, 122, 2.5, 0.1, 0.7);
      c.restore();
    }
  } else if (style === "chain") {
    drawSlashArcShape(c, 0, 0, 0, 0, age, 0.26, 18 * critScale, prof.primary, prof.primaryRgb, 132, 3.3, 0.08, 0.65);
    // Chain links riding the arc.
    const k = clamp01(age / 0.26);
    c.save();
    c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 4; i++) {
      const t = clamp01(k * 1.2 - i * 0.11);
      if (t <= 0) continue;
      const a = lerp(-1.05, 1.05, t) * 0.92;
      c.globalAlpha = (1 - k) * 0.85 * intensity;
      c.strokeStyle = prof.secondary;
      c.lineWidth = 1.4;
      c.beginPath();
      c.ellipse(Math.cos(a) * 18 * critScale, Math.sin(a) * 18 * 0.62 * critScale, 2.6, 1.7, a, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  } else if (style === "ink") {
    drawSlashArcShape(c, 0, 0, 0, 0, age, 0.26, 19 * critScale, "#e8e9ee", "232,233,238", 128, 4.4, 0.16, 0.64);
    drawSlashArcShape(c, 0, 0, 0, 0, age - 0.03, 0.3, 16 * critScale, prof.secondary, prof.secondaryRgb, 108, 2.2, 0.3, 0.6);
    if (age < 0.3) {
      const k = age / 0.3;
      c.save();
      c.globalCompositeOperation = "source-over";
      c.globalAlpha = (1 - k) * 0.34 * intensity;
      c.fillStyle = "rgba(10,13,20,0.9)";
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.arc(Math.cos(i * 1.7) * (8 + k * 12), Math.sin(i * 1.3) * 4 - k * 4, 3.2 - k * 1.4, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
  } else {
    // blade (default): bold crescent + trailing smear.
    drawSlashArcShape(c, 0, 0, 0, 0, age, 0.25, 19 * critScale, prof.primary, prof.primaryRgb, 136, 4.2, 0.1, 0.62);
    drawSlashArcShape(c, 0, 0, 0, 0, age - 0.04, 0.22, 15 * critScale, prof.secondary, prof.secondaryRgb, 116, 2.2, 0.42, 0.72);
  }
  c.restore();

  // Contact spark ticks + crit burst.
  const iAge = age - 0.025;
  if (iAge >= 0 && iAge < 0.28) {
    const k = iAge / 0.28;
    const fade = Math.pow(1 - k, 1.6);
    const snap = easeOutQuint(k);
    c.save();
    c.translate(px, py + 1);
    beginLight(c);
    c.globalAlpha = fade * 0.85 * intensity;
    c.strokeStyle = prof.primary;
    c.lineWidth = 1.5;
    c.lineCap = "round";
    const n = isCrit ? 7 : 4;
    for (let i = 0; i < n; i++) {
      const a = (i * Math.PI * 2) / n + (seq % 5) * 0.4;
      const r0 = 4 + snap * (isCrit ? 13 : 9);
      const r1 = r0 + (isCrit ? 9 : 6) * fade;
      c.beginPath();
      c.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.7);
      c.lineTo(Math.cos(a) * r1, Math.sin(a) * r1 * 0.7);
      c.stroke();
    }
    if (isCrit) {
      c.globalAlpha = fade * 0.9;
      c.fillStyle = "#ffe6a0";
      starPath(c, 0, 0, 7.5, 3, 4, 0.25 + k * 1.8);
      c.fill();
    }
    endLight(c);
    c.restore();
  }
}

interface RangedStyleLook {
  travel: number;
  colorHex: string;
  colorRgb: string;
  tipRgb: string;
}

function rangedLook(prof: ChampFxProfile, palette: FightPalette): RangedStyleLook {
  let travel = 0.125;
  if (prof.attack === "shell") travel = 0.16;
  else if (prof.attack === "musket") travel = 0.06;
  else if (prof.attack === "orb") travel = 0.14;
  else if (prof.attack === "shard") travel = 0.125;
  return { travel, colorHex: prof.primary, colorRgb: prof.primaryRgb, tipRgb: prof.secondaryRgb };
}

function drawBasicRanged(
  c: CanvasRenderingContext2D,
  vc: FightVisualContext,
  source: MobaChampionFrame,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  angle: number,
  dist: number,
  age: number,
  prof: ChampFxProfile,
  palette: FightPalette,
  isCrit: boolean,
  seq: number,
  intensity: number,
): void {
  const look = rangedLook(prof, palette);
  const travel = look.travel;
  const arcH = prof.attack === "shell" ? Math.min(26, 10 + dist * 0.16) : prof.attack === "orb" ? Math.min(10, dist * 0.08) : 0;
  const sx0 = sx;
  const sy0 = sy - 13;
  const tx0 = tx;
  const ty0 = ty - 12;
  const dx = tx0 - sx0;
  const dy = ty0 - sy0;
  const ang = Math.atan2(dy, dx);
  const cosA = Math.cos(ang);
  const sinA = Math.sin(ang);
  const critScale = isCrit ? 1.32 : 1;

  // Muzzle flash at the attacker's weapon hand (opening frames).
  if (age < 0.12) {
    const k = age / 0.12;
    const fade = Math.pow(1 - k, 1.8);
    const mx = sx0 + cosA * 10;
    const my = sy0 + sinA * 6;
    c.save();
    c.translate(mx, my);
    c.rotate(ang);
    beginLight(c);
    c.globalAlpha = fade * 0.85 * intensity;
    if (prof.attack === "musket" || prof.attack === "shell") {
      c.fillStyle = `rgb(${look.tipRgb})`;
      c.beginPath();
      c.moveTo(6, 0);
      c.lineTo(-2, -4.6 * (1 - k * 0.5));
      c.lineTo(-4, 0);
      c.lineTo(-2, 4.6 * (1 - k * 0.5));
      c.closePath();
      c.fill();
      // Recoil smoke puffs drift backward.
      c.globalCompositeOperation = "source-over";
      c.globalAlpha = fade * 0.26 * intensity;
      c.fillStyle = "rgba(226,222,212,0.9)";
      for (let i = 0; i < 2; i++) {
        c.beginPath();
        c.arc(-6 - k * 8 - i * 3, -i * 2 + Math.sin(seq + i) * 1.5, 3.4 - k * 1.2, 0, Math.PI * 2);
        c.fill();
      }
    } else {
      // Small diamond/triangle glint for bows / orbs / shards.
      c.fillStyle = `rgb(${look.tipRgb})`;
      diamondPath(c, 3, 0, 5.2 * (1 - k * 0.3), 2.6 * (1 - k * 0.3), 0);
      c.fill();
      c.strokeStyle = prof.primary;
      c.lineWidth = 1.1;
      c.globalAlpha = fade * 0.6 * intensity;
      c.beginPath();
      c.moveTo(-2, -4);
      c.lineTo(4, 0);
      c.lineTo(-2, 4);
      c.stroke();
    }
    endLight(c);
    c.restore();
  }

  // Hitscan tracer for musket: beam snap + lingering thin line.
  if (prof.attack === "musket") {
    if (age < 0.16) {
      const k = age / 0.16;
      const fade = Math.pow(1 - k, 1.5);
      c.save();
      beginLight(c);
      drawTaperLine(c, sx0 + cosA * 10, sy0 + sinA * 6, tx0, ty0, 3.8 * (1 - k * 0.4), `rgb(${prof.secondaryRgb})`, fade * 0.75 * intensity);
      drawTaperLine(c, sx0 + cosA * 10, sy0 + sinA * 6, tx0, ty0, 1.4, "#fff6dd", fade * 0.8 * intensity);
      endLight(c);
      c.restore();
    }
  }

  // Travelling projectile / trail.
  const t = clamp01(age / travel);
  const flying = age >= 0 && age <= travel + 0.02;
  const px = lerp(sx0, tx0, t);
  const py = lerp(sy0, ty0, t) - Math.sin(t * Math.PI) * arcH;
  const angL = arcH > 0 ? Math.atan2(ty0 - sy0 - Math.cos(t * Math.PI) * Math.PI * arcH, tx0 - sx0) : ang;
  if (flying) {
    c.save();
    beginLight(c);
    if (prof.attack === "arrow") {
      const trail = 18 * (1 - t * 0.2);
      drawTaperLine(c, px - Math.cos(ang) * trail, py - Math.sin(ang) * trail, px, py, 2.5, `rgb(${prof.primaryRgb})`, 0.65 * intensity);
      drawTaperLine(c, px - Math.cos(ang) * trail * 0.6, py - Math.sin(ang) * trail * 0.6, px, py, 1.1, "#fff5d8", 0.85 * intensity);
      // Arrowhead chevron.
      c.strokeStyle = prof.secondary;
      c.globalAlpha = 0.85 * intensity;
      c.lineWidth = 1.5;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(px - cosA * 4.5 - sinA * 2.6, py - sinA * 4.5 + cosA * 2.6);
      c.lineTo(px + cosA * 2.6, py + sinA * 2.6);
      c.lineTo(px - cosA * 4.5 + sinA * 2.6, py - sinA * 4.5 - cosA * 2.6);
      c.stroke();
    } else if (prof.attack === "shard") {
      for (let i = 0; i < 3; i++) {
        const tt = clamp01(t - i * 0.08);
        const qx = lerp(sx0, tx0, tt);
        const qy = lerp(sy0, ty0, tt) - Math.sin(tt * Math.PI) * arcH;
        c.globalAlpha = (0.82 - i * 0.22) * intensity;
        c.fillStyle = i === 0 ? prof.secondary : prof.primary;
        diamondPath(c, qx, qy, 4.2 * critScale - i * 0.7, 1.9 * critScale - i * 0.3, ang);
        c.fill();
      }
    } else if (prof.attack === "orb") {
      const trail = 14;
      drawTaperLine(c, px - Math.cos(ang) * trail, py - Math.sin(ang) * trail, px, py, 4.2, `rgb(${prof.primaryRgb})`, 0.4 * intensity);
      c.globalAlpha = 0.38 * intensity;
      c.fillStyle = `rgb(${prof.primaryRgb})`;
      c.beginPath();
      c.arc(px, py, 5.6 * critScale, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 0.9 * intensity;
      c.fillStyle = prof.primary;
      c.beginPath();
      c.arc(px, py, 3.1 * critScale, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = prof.secondary;
      c.beginPath();
      c.arc(px - 0.8, py - 0.8, 1.7 * critScale, 0, Math.PI * 2);
      c.fill();
    } else {
      // shell: lobbed round with ember trail.
      for (let i = 1; i <= 2; i++) {
        const tt = clamp01(t - i * 0.1);
        const qx = lerp(sx0, tx0, tt);
        const qy = lerp(sy0, ty0, tt) - Math.sin(tt * Math.PI) * arcH;
        c.globalAlpha = (0.38 - i * 0.1) * intensity;
        c.fillStyle = `rgb(${prof.secondaryRgb})`;
        c.beginPath();
        c.arc(qx, qy, 3.2 - i * 0.7, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 0.95 * intensity;
      c.fillStyle = prof.primary;
      c.beginPath();
      c.arc(px, py, 4.6 * critScale, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = prof.secondary;
      c.beginPath();
      c.arc(px - 0.8, py - 0.8, 2 * critScale, 0, Math.PI * 2);
      c.fill();
    }
    endLight(c);
    // Optional authored atlas projectile sprites for curated kits.
    const team = source.team;
    if (source.champ === "huntress") {
      const img = vc.assets.vfx.get(`huntress/vfx/projectile-basic-${team}.png`);
      if (img) drawRotatedSprite(c, img, px, py, 1.35, ang, 1);
    } else if (source.champ === "ysol") {
      const img = vc.assets.vfx.get(`ysol/vfx/ember-note-${team}.png`);
      if (img) drawRotatedSprite(c, img, px, py, 1.8, angL, 1);
    } else if (source.champ === "helvar") {
      const img = vc.assets.vfx.get(`${source.champ}/vfx/${cosA >= 0 ? "chip-right" : "chip-left"}.png`);
      if (img) drawRotatedSprite(c, img, px, py, 1.75, ang, 1, cosA >= 0 ? "right" : "left");
    }
    c.restore();
  }

  // Impact after arrival.
  const iAge = age - travel;
  if (iAge >= 0 && iAge < 0.3) {
    const kk = clamp01(iAge / 0.3);
    const fade = Math.pow(1 - kk, 1.6);
    const snap = easeOutQuint(kk);
    const ix = tx;
    const iy = ty - 9;
    c.save();
    beginLight(c);
    // Expanding ring tick.
    c.globalAlpha = fade * 0.8 * intensity;
    c.strokeStyle = prof.primary;
    c.lineWidth = 1.5 * (1 - kk * 0.4);
    c.beginPath();
    c.ellipse(ix, iy, 5 + snap * (isCrit ? 15 : 10), (4 + snap * (isCrit ? 10 : 6)) * 0.72, 0, 0, Math.PI * 2);
    c.stroke();
    // 4 spark ticks.
    c.strokeStyle = prof.secondary;
    c.lineWidth = 1.3;
    const ticks = isCrit ? 6 : 4;
    for (let i = 0; i < ticks; i++) {
      const a = (i * Math.PI * 2) / ticks + (seq % 4) * 0.6;
      const r0 = 3 + snap * (isCrit ? 11 : 8);
      const r1 = r0 + (isCrit ? 7 : 4.5) * fade;
      c.globalAlpha = fade * 0.8 * intensity;
      c.beginPath();
      c.moveTo(ix + Math.cos(a) * r0, iy + Math.sin(a) * r0 * 0.72);
      c.lineTo(ix + Math.cos(a) * r1, iy + Math.sin(a) * r1 * 0.72);
      c.stroke();
    }
    if (isCrit) {
      c.globalAlpha = fade * 0.9;
      c.fillStyle = "#ffe6a0";
      starPath(c, ix, iy, 8, 3.2, 4, 0.3 + kk * 1.6);
      c.fill();
    }
    endLight(c);
    c.restore();
  }
}

function drawBasicAttacks(vc: FightVisualContext): void {
  const c = vc.ctx;
  const events = vc.events;
  const time = vc.time;
  const start = lowerBoundTime(events, time - 0.48);
  for (let i = start; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 1e-6) break;
    if (ev.type !== "basic_attack") continue;
    const age = time - ev.t;
    if (age < 0 || age > 0.46) continue;
    const source = findChampion(vc, ev.unit_id);
    if (!source) continue;
    const slug = source.champ;
    const prof = champProfile(slug);
    const palette = teamPalette(source.team, prof);
    const sxw = eventNum(ev, "source_x", source.x);
    const syw = eventNum(ev, "source_y", source.y);
    const txw = eventNum(ev, "target_x", sxw + (source.team === "blue" ? 1 : -1));
    const tyw = eventNum(ev, "target_y", syw);
    const sx = wx(sxw);
    const sy = wy(syw);
    const tx = wx(txw);
    const ty = wy(tyw);
    const dx = tx - sx;
    const dy = ty - sy;
    const dist = Math.hypot(dx, dy);
    const angle = dist > 0.5 ? Math.atan2(dy, dx) : source.team === "blue" ? 0 : Math.PI;
    const isCrit = ev.crit === true;
    const isChampTarget = ev.target_kind === "champion";
    const intensity = isChampTarget || isCrit ? 1 : 0.78;
    if (prof.ranged) {
      drawBasicRanged(c, vc, source, sx, sy, tx, ty, angle, dist, age, prof, palette, isCrit, ev.seq, intensity);
    } else {
      drawBasicMelee(c, sx, sy, tx, ty, angle, dist, age, prof, palette, isCrit, ev.seq, intensity);
    }
  }
}

// ---------------------------------------------------------------------------
// Floating combat text / damage numbers / combo cues
// ---------------------------------------------------------------------------

function drawFloatingNumber(
  c: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  damage: number,
  age: number,
  color: string,
  crit: boolean,
  seq: number,
  life: number,
  big = false,
): void {
  if (age < 0 || age > life) return;
  const k = clamp01(age / life);
  const rise = easeOutCubic(k) * (crit ? 30 : 23);
  const slotX = ((seq % 7) - 3) * 4.6 + ((Math.floor(seq / 7) % 3) - 1) * 2.4;
  const slotY = ((Math.floor(seq / 2) % 3) - 1) * 3.5;
  const x = x0 + slotX + Math.sin(age * 9 + seq) * 1.2;
  const y = y0 - 37 - rise + slotY;
  const pop = age < 0.09 ? 1 + (1 - age / 0.09) * 0.34 : 1;
  c.save();
  c.globalAlpha = k < 0.68 ? 1 : clamp01(1 - (k - 0.68) / 0.32);
  c.translate(x, y);
  c.scale(pop, pop);
  const fontPx = crit ? 13.2 : big ? 11.2 : 10;
  c.font = `${crit ? 800 : 700} ${fontPx}px Oxanium, sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  c.lineWidth = crit ? 3.6 : 3;
  c.strokeStyle = "rgba(3,6,11,0.96)";
  const text = crit ? `${Math.round(damage)}!` : String(Math.round(damage));
  c.strokeText(text, 0, 0);
  c.fillStyle = color;
  c.fillText(text, 0, 0);
  c.restore();
}

function drawComboBadge(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  count: number,
  age: number,
  seq: number,
): void {
  const life = 0.56;
  if (age < 0 || age > life || count < 2) return;
  const k = clamp01(age / life);
  const pop = age < 0.07 ? 1 + (1 - age / 0.07) * 0.35 : 1;
  c.save();
  c.globalAlpha = k < 0.6 ? 1 : clamp01(1 - (k - 0.6) / 0.4);
  c.translate(x + ((seq % 3) - 1) * 2.5, y - easeOutCubic(k) * 9);
  c.scale(pop, pop);
  c.font = "700 7px Tomorrow, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  const label = `×${count} HIT`;
  const tw = c.measureText(label).width + 11;
  drawPill(c, -tw / 2, -6.4, tw, 12.8, 3.6, "rgba(46,33,9,0.92)", GOLD, 1);
  c.fillStyle = "#ffe5a0";
  c.fillText(label, 0, 0.4);
  c.restore();
}

/** True when a newer hit event on the same target is already visible (draws the combo once). */
function hasLaterChampionHit(events: MobaEvent[], hitTime: number, time: number, targetId: unknown, fromSeq: number): boolean {
  if (typeof targetId !== "string") return false;
  const start = lowerBoundTime(events, hitTime - 1e-6);
  for (let i = start; i < events.length; i++) {
    const e = events[i]!;
    if (e.t > time + 1e-6) break;
    if (e.t < hitTime - 1e-6) continue;
    if (e.t === hitTime && e.seq <= fromSeq) continue;
    if (e.seq === fromSeq || e.target_id !== targetId) continue;
    if (e.type === "ability_hit" && e.target_kind === "champion") return true;
    if (e.type === "basic_attack" && e.target_kind === "champion") return true;
  }
  return false;
}

/** Count hits on the same champion target in the window leading up to ev.t. */
function comboCountFor(events: MobaEvent[], hitTime: number, targetId: unknown, evSeq: number): number {
  if (typeof targetId !== "string") return 1;
  const from = lowerBoundTime(events, hitTime - 0.58);
  let count = 0;
  for (let i = from; i < events.length; i++) {
    const e = events[i]!;
    if (e.t > hitTime + 1e-6) break;
    if (e.target_id !== targetId) continue;
    if (e.type === "ability_hit" || e.type === "basic_attack") {
      count += 1;
      if (e.seq === evSeq) break;
    }
  }
  return Math.max(1, count);
}

function drawHitFeedback(vc: FightVisualContext): void {
  const c = vc.ctx;
  const events = vc.events;
  const time = vc.time;
  const start = lowerBoundTime(events, time - 1.7);
  for (let i = start; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 1e-6) break;
    const age = time - ev.t;
    if (age < 0) continue;

    if (ev.type === "ability_hit") {
      const isChamp = ev.target_kind === "champion";
      if (!isChamp) continue;
      const team: MobaTeam = ev.source_team === "red" ? "red" : "blue";
      const skill = ev.skill === "W" || ev.skill === "R" ? ev.skill : "Q";
      const slug = typeof ev.source_champ === "string" ? ev.source_champ : "";
      const prof = champProfile(slug);
      const isUlt = skill === "R";
      const tx = eventNum(ev, "x", NaN);
      const ty = eventNum(ev, "y", NaN);
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      const px = wx(tx);
      const py = wy(ty);

      // Impact ring / theme flash at hit point.
      if (age < 0.38) {
        const k = age / 0.38;
        const fade = Math.pow(1 - k, 1.6);
        const snap = easeOutQuint(k);
        const r = (isUlt ? 12 : 8) + snap * (isUlt ? 26 : 16);
        c.save();
        shadeGroundDisc(c, px, py, r * 0.8, r * 0.8 * 0.62, 0.16 * fade);
        c.restore();
        strokeGroundRing(c, px, py - 2, r, r * 0.62, isUlt ? GOLD : prof.primary, Math.min(0.9, fade * 1.2), (isUlt ? 2.4 : 1.6) * (1 - k * 0.4), false, 0, true);
        c.save();
        beginLight(c);
        c.globalAlpha = fade * 0.8;
        c.strokeStyle = prof.secondary;
        c.lineWidth = 1.25;
        const n = isUlt ? 8 : 5;
        for (let j = 0; j < n; j++) {
          const a = (j * Math.PI * 2) / n + (ev.seq % 6) * 0.43;
          const r0 = r * 0.45;
          const r1 = r * (0.95 + (j % 2) * 0.18);
          c.beginPath();
          c.moveTo(px + Math.cos(a) * r0, py - 8 + Math.sin(a) * r0 * 0.62);
          c.lineTo(px + Math.cos(a) * r1, py - 8 + Math.sin(a) * r1 * 0.62);
          c.stroke();
        }
        if (isUlt) {
          c.globalAlpha = fade * 0.85;
          c.fillStyle = GOLD;
          for (let j = 0; j < 4; j++) {
            const a = (j * Math.PI) / 2 + 0.4 + snap * 0.6;
            diamondPath(c, px + Math.cos(a) * r * 1.05, py - 8 + Math.sin(a) * r * 0.64, 3.2, 1.6, a);
            c.fill();
          }
        }
        endLight(c);
        c.restore();
      }

      // CC aura + tag (event cc tags).
      const ccKeys = Array.isArray(ev.cc) ? ev.cc.filter((x): x is string => typeof x === "string") : [];
      if (ccKeys.length > 0) {
        const topCc = ccKeys[0]!;
        const style = ccStyleFor(topCc);
        const victim = findChampion(vc, ev.target_id);
        const vx = victim ? wx(victim.x) : px;
        const vy = victim ? wy(victim.y) : py;
        const ccAge = age;
        if (ccAge < style.duration && (!victim || victim.alive)) {
          drawCcAura(c, vx, vy, topCc, ccAge, style.duration, time);
        }
        // Floating CC tag pill near victim.
        if (age < 0.86) {
          const kk = clamp01(age / 0.86);
          const tagX = vx + ((ev.seq % 5) - 2) * 3;
          const tagY = vy - 64 - easeOutCubic(kk) * 9;
          c.save();
          c.globalAlpha = clamp01((0.86 - age) / 0.24);
          c.font = "700 7.4px Tomorrow, sans-serif";
          c.textAlign = "center";
          c.textBaseline = "middle";
          const tw = c.measureText(style.label).width + 15;
          drawPill(c, tagX - tw / 2, tagY - 6.4, tw, 12.8, 4, style.bg, style.hex, 1);
          // Small glyph dot on the left.
          c.fillStyle = style.hex;
          c.beginPath();
          c.arc(tagX - tw / 2 + 4.8, tagY, 1.9, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = style.hex;
          c.fillText(style.label, tagX + 2.6, tagY + 0.5);
          c.restore();
        }
      }

      // Combo cue (counts multi-hit chains on the same target; only the latest hit draws it).
      const combo = comboCountFor(events, ev.t, ev.target_id, ev.seq);
      if (combo >= 2 && !hasLaterChampionHit(events, ev.t, time, ev.target_id, ev.seq)) {
        drawComboBadge(c, px + 24, py - 24, combo, age, ev.seq);
      }

      // Damage number.
      const dmg = eventNum(ev, "damage", 0);
      if (dmg > 0.5) {
        const color = isUlt ? "#ffe08a" : TEAM_LIGHT[team];
        drawFloatingNumber(c, px, py, dmg, age, color, false, ev.seq, 0.86, isUlt);
      }
    } else if (ev.type === "basic_attack") {
      const crit = ev.crit === true;
      const isChampTarget = ev.target_kind === "champion";
      if (!crit && !isChampTarget) continue;
      if (age > 0.6) continue;
      const tx = eventNum(ev, "target_x", NaN);
      const ty = eventNum(ev, "target_y", NaN);
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      const dmg = eventNum(ev, "damage", 0);
      if (dmg <= 0.5) continue;
      const team: MobaTeam = ev.team === "red" ? "red" : "blue";
      const px = wx(tx);
      const py = wy(ty);
      if (isChampTarget) {
        const combo = comboCountFor(events, ev.t, ev.target_id, ev.seq);
        if (combo >= 2 && !hasLaterChampionHit(events, ev.t, time, ev.target_id, ev.seq)) {
          drawComboBadge(c, px + 23, py - 23, combo, age, ev.seq + 1);
        }
      }
      drawFloatingNumber(c, px, py, dmg, age, crit ? "#ffe08a" : TEAM_LIGHT[team], crit, ev.seq, 0.58, false);
    }
  }
}

/** Persistent status aura around a CC'd champion (derived from ability_hit cc tags). */
function drawCcAura(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: string,
  age: number,
  duration: number,
  time: number,
): void {
  const style = ccStyleFor(kind);
  const fadeIn = clamp01(age / 0.08);
  const fadeOut = clamp01((duration - age) / 0.3);
  const alpha = Math.min(fadeIn, fadeOut) * 0.85;
  if (alpha <= 0.02) return;
  c.save();
  // Ground status ring.
  strokeGroundRing(c, x, y + 4, 15.5, 15.5 * GROUND_Y, style.hex, alpha * 0.78, 1.5, true, (style.glyph === "stun" ? 1 : -1) * time * 38, true);
  beginLight(c);
  if (style.glyph === "stun") {
    // Orbiting stars above the head.
    c.fillStyle = style.hex;
    for (let i = 0; i < 3; i++) {
      const a = time * 3.6 + (i * Math.PI * 2) / 3;
      const sx = x + Math.cos(a) * 8.5;
      const sy = y - 31 + Math.sin(a) * 3.2;
      c.globalAlpha = alpha * (0.7 + 0.3 * Math.sin(a));
      starPath(c, sx, sy, 3.2, 1.4, 5, a);
      c.fill();
    }
  } else if (style.glyph === "root") {
    // Thorn snare at the feet.
    c.strokeStyle = style.hex;
    c.lineWidth = 1.5;
    c.lineCap = "round";
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const r0 = 10;
      const r1 = 17;
      c.globalAlpha = alpha * 0.8;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * r0, y + 4 + Math.sin(a) * r0 * GROUND_Y);
      c.lineTo(x + Math.cos(a + 0.12) * r1, y + 4 + Math.sin(a + 0.12) * r1 * GROUND_Y - 2);
      c.stroke();
    }
  } else if (style.glyph === "silence") {
    // Crossed rune diamond above the head.
    c.strokeStyle = style.hex;
    c.lineWidth = 1.3;
    c.globalAlpha = alpha * 0.85;
    diamondPath(c, x, y - 31 - Math.sin(time * 4) * 1.2, 4.6, 4.6, time * 0.8);
    c.stroke();
    c.beginPath();
    c.moveTo(x - 3, y - 34 - Math.sin(time * 4) * 1.2);
    c.lineTo(x + 3, y - 28 - Math.sin(time * 4) * 1.2);
    c.stroke();
  } else if (style.glyph === "slow") {
    // Frost crystals around the feet.
    c.fillStyle = style.hex;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - time * 0.4;
      c.globalAlpha = alpha * 0.8;
      diamondPath(c, x + Math.cos(a) * 15, y + 4 + Math.sin(a) * 15 * GROUND_Y - 1, 2.4, 1.3, a);
      c.fill();
    }
  } else {
    // Broken chain chevrons for weaken.
    c.strokeStyle = style.hex;
    c.lineWidth = 1.4;
    c.lineCap = "round";
    for (let i = 0; i < 2; i++) {
      c.globalAlpha = alpha * (0.8 - i * 0.2);
      const yy = y - 30 + i * 4 + Math.sin(time * 5 + i) * 1.1;
      c.beginPath();
      c.moveTo(x - 4.5, yy);
      c.lineTo(x, yy + 3.2);
      c.lineTo(x + 4.5, yy);
      c.stroke();
    }
  }
  endLight(c);
  c.restore();
}

// ---------------------------------------------------------------------------
// Kill bursts / level-ups / respawn / objectives / callouts
// ---------------------------------------------------------------------------

function drawKillBursts(vc: FightVisualContext): void {
  const c = vc.ctx;
  const events = vc.events;
  const time = vc.time;
  const start = lowerBoundTime(events, time - 1.2);
  for (let i = start; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 1e-6) break;
    if (ev.type !== "champion_killed") continue;
    const age = time - ev.t;
    if (age < 0 || age > 1.15) continue;
    const victim = findChampion(vc, ev.victim_id);
    if (!victim) continue;
    const x = wx(victim.x);
    const y = wy(victim.y);
    const killerTeam: MobaTeam = ev.killer_team === "red" ? "red" : ev.killer_team === "blue" ? "blue" : victim.team === "blue" ? "red" : "blue";
    const teamColor = TEAM_COLOR[killerTeam];
    const teamRgb = killerTeam === "blue" ? "77,163,255" : "245,71,122";
    const k = clamp01(age / 1.15);
    const fade = Math.pow(1 - k, 1.65);
    const snap = easeOutQuint(Math.min(1, age / 0.36));
    const isTakedown = ev.killer_kind === "champion";

    c.save();
    shadeGroundDisc(c, x, y, 14 + snap * 34, (14 + snap * 34) * GROUND_Y, 0.28 * fade);
    c.restore();
    // Ground shock rings (gold + killer team).
    strokeGroundRing(c, x, y, 14 + snap * 66, (14 + snap * 66) * GROUND_Y, GOLD, Math.min(0.95, fade * 1.3), 2.8 * (1 - k * 0.45), false, 0, true);
    strokeGroundRing(c, x, y, 9 + snap * 44, (9 + snap * 44) * GROUND_Y, teamColor, fade * 0.9, 1.8, true, time * 60, true);
    strokeGroundRing(c, x, y, 7 + snap * 26, (7 + snap * 26) * GROUND_Y, GOLD, fade * 0.75, 1.3, true, -time * 40, true);

    c.save();
    beginLight(c);
    // Rising vertical flare column.
    const colH = (isTakedown ? 84 : 62) * (0.45 + 0.55 * snap) * (1 - k * 0.35);
    const colW = (isTakedown ? 8 : 6) * (1 - k * 0.4);
    c.globalAlpha = fade * 0.3;
    c.fillStyle = `rgb(${teamRgb})`;
    c.fillRect(x - colW, y - 6 - colH, colW * 2, colH);
    c.globalAlpha = fade * 0.42;
    c.fillStyle = GOLD;
    c.fillRect(x - colW * 0.4, y - 6 - colH * 0.9, colW * 0.8, colH * 0.9);

    // Radial burst sparks + rising motes.
    const n = isTakedown ? 12 : 8;
    c.lineCap = "round";
    for (let j = 0; j < n; j++) {
      const a = (j * Math.PI * 2) / n + (ev.seq % 7) * 0.37;
      const d0 = 8 + snap * 26;
      const d1 = d0 + 16 * (1 - k * 0.45);
      const lift = easeOutCubic(k) * 18;
      c.globalAlpha = fade * (j % 2 === 0 ? 0.9 : 0.65);
      c.strokeStyle = j % 3 === 0 ? "#fff1bd" : j % 2 === 0 ? GOLD : teamColor;
      c.lineWidth = (j % 3 === 0 ? 2.1 : 1.5) * (1 - k * 0.35);
      c.beginPath();
      c.moveTo(x + Math.cos(a) * d0, y - 14 - lift * 0.35 + Math.sin(a) * d0 * 0.42);
      c.lineTo(x + Math.cos(a) * d1, y - 20 - lift * 0.55 + Math.sin(a) * d1 * 0.46);
      c.stroke();
    }
    // Drifting upward embers.
    c.fillStyle = "#ffe6a6";
    for (let j = 0; j < 6; j++) {
      const cyc = (k + j * 0.13) % 1;
      const ex = x + Math.sin(j * 2.3 + age * 3) * (10 + j * 2.5);
      const ey = y - 10 - cyc * (isTakedown ? 58 : 42);
      c.globalAlpha = Math.sin(cyc * Math.PI) * fade * 0.9;
      c.beginPath();
      c.arc(ex, ey, 1.9 - cyc * 0.6, 0, Math.PI * 2);
      c.fill();
    }
    endLight(c);
    c.restore();

    // Takedown callout pill above the victim.
    if (age < 0.98) {
      const kk = clamp01(age / 0.98);
      const label = isTakedown ? "TAKEDOWN" : "SLAIN";
      c.save();
      c.globalAlpha = (age < 0.08 ? age / 0.08 : kk < 0.72 ? 1 : clamp01(1 - (kk - 0.72) / 0.28));
      c.font = "700 8.5px Tomorrow, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      const tw = c.measureText(label).width + 22;
      const ly = y - 56 - easeOutCubic(kk) * 9;
      drawPill(c, x - tw / 2, ly - 8, tw, 16, 4.4, "rgba(38,27,7,0.94)", GOLD, 1.2);
      c.fillStyle = GOLD;
      starPath(c, x - tw / 2 + 8, ly, 4, 1.7, 4, 0.35);
      c.fill();
      c.fillStyle = "#ffe7a6";
      c.fillText(label, x + 4, ly + 0.5);
      c.restore();
    }
  }
}

function drawLevelUps(vc: FightVisualContext): void {
  const c = vc.ctx;
  const events = vc.events;
  const time = vc.time;
  const start = lowerBoundTime(events, time - 1.0);
  for (let i = start; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 1e-6) break;
    if (ev.type !== "level_up") continue;
    const age = time - ev.t;
    if (age < 0 || age > 1.0) continue;
    const ch = findChampion(vc, ev.unit_id);
    if (!ch) continue;
    const x = wx(ch.x);
    const y = wy(ch.y);
    const k = clamp01(age / 1.0);
    const fade = Math.pow(1 - k, 1.6);
    const snap = easeOutQuint(Math.min(1, age / 0.35));
    const rUnlocked = ev.R_unlocked === true;
    strokeGroundRing(c, x, y + 3, 12 + snap * (rUnlocked ? 46 : 32), (12 + snap * (rUnlocked ? 46 : 32)) * GROUND_Y, GOLD, Math.min(0.95, fade * 1.25), 2.2 * (1 - k * 0.45), false, 0, true);
    strokeGroundRing(c, x, y + 3, 8 + snap * (rUnlocked ? 32 : 22), (8 + snap * (rUnlocked ? 32 : 22)) * GROUND_Y, TEAM_COLOR[ch.team], fade * 0.8, 1.4, true, time * 50, true);
    c.save();
    beginLight(c);
    const colH = (rUnlocked ? 66 : 44) * (0.45 + 0.55 * snap);
    const w = (rUnlocked ? 8 : 6) * (1 - k * 0.4);
    c.globalAlpha = fade * 0.26;
    c.fillStyle = GOLD;
    c.fillRect(x - w, y - 4 - colH, w * 2, colH);
    // Rising plus/chevron motes.
    c.fillStyle = "#ffe8a8";
    const n = rUnlocked ? 8 : 5;
    for (let j = 0; j < n; j++) {
      const cyc = (k * 1.15 + j * 0.17) % 1;
      const px = x + Math.sin(j * 1.9 + age * 2.2) * (8 + j * 1.8);
      const py = y + 2 - cyc * (rUnlocked ? 54 : 40);
      c.globalAlpha = Math.sin(cyc * Math.PI) * fade * 0.85;
      if (rUnlocked && j % 2 === 0) {
        starPath(c, px, py, 3, 1.3, 4, cyc * 2);
        c.fill();
      } else {
        plusPath(c, px, py, 2.2, 0.85);
        c.fill();
      }
    }
    endLight(c);
    c.restore();
  }
}

function drawRespawns(vc: FightVisualContext): void {
  const c = vc.ctx;
  const events = vc.events;
  const time = vc.time;
  const start = lowerBoundTime(events, time - 0.6);
  for (let i = start; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 1e-6) break;
    if (ev.type !== "champion_respawn") continue;
    const age = time - ev.t;
    if (age < 0 || age > 0.55) continue;
    const ch = findChampion(vc, ev.unit_id);
    if (!ch) continue;
    const team: MobaTeam = ev.team === "red" ? "red" : "blue";
    const x = wx(ch.x);
    const y = wy(ch.y);
    const k = clamp01(age / 0.55);
    const fade = Math.pow(1 - k, 1.7);
    const snap = easeOutQuint(k);
    const teamHex = TEAM_COLOR[team];
    strokeGroundRing(c, x, y + 4, 10 + snap * 34, (10 + snap * 34) * GROUND_Y, teamHex, Math.min(0.9, fade * 1.25), 2 * (1 - k * 0.4), false, 0, true);
    c.save();
    beginLight(c);
    const w = 8 * (1 - k * 0.45);
    c.globalAlpha = fade * 0.34;
    c.fillStyle = teamHex;
    c.fillRect(x - w, y - 6 - 38 * snap, w * 2, 38 * snap);
    c.fillStyle = "#f4f8ff";
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2 + 0.5;
      const r = 7 + snap * 16;
      c.globalAlpha = fade * 0.72;
      c.beginPath();
      c.arc(x + Math.cos(a) * r, y - 13 + Math.sin(a) * r * 0.6 - snap * 8, 1.6 * (1 - k * 0.4), 0, Math.PI * 2);
      c.fill();
    }
    endLight(c);
    c.restore();
  }
}

function drawStructureEvents(vc: FightVisualContext): void {
  const c = vc.ctx;
  const events = vc.events;
  const time = vc.time;
  const start = lowerBoundTime(events, time - 1.55);

  const findStructure = (id: unknown) => {
    if (typeof id !== "string") return null;
    for (const s of vc.next.structures) if (s.id === id) return s;
    for (const s of vc.prev.structures) if (s.id === id) return s;
    return null;
  };

  for (let i = start; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 1e-6) break;
    const age = time - ev.t;
    if (age < 0) continue;

    if (ev.type === "structure_destroyed") {
      if (age > 1.5) continue;
      const s = findStructure(ev.structure_id);
      if (!s) continue;
      const x = wx(s.x);
      const y = wy(s.y);
      const killerTeam: MobaTeam = ev.killer_team === "red" ? "red" : "blue";
      const isNexus = ev.structure_kind === "nexus" || s.kind === "nexus";
      const k = clamp01(age / 1.5);
      const fade = Math.pow(1 - k, 1.55);
      const snap = easeOutQuint(Math.min(1, age / 0.5));
      const maxR = isNexus ? 132 : 58;
      c.save();
      shadeGroundDisc(c, x, y, 20 + snap * maxR * 0.7, (20 + snap * maxR * 0.7) * GROUND_Y, 0.26 * fade);
      c.restore();
      strokeGroundRing(c, x, y, 20 + snap * maxR, (20 + snap * maxR) * GROUND_Y, GOLD, Math.min(0.95, fade * 1.3), (isNexus ? 3.2 : 2.3) * (1 - k * 0.45), false, 0, true);
      strokeGroundRing(c, x, y, 14 + snap * maxR * 0.72, (14 + snap * maxR * 0.72) * GROUND_Y, TEAM_COLOR[killerTeam], fade * 0.9, 1.7, true, time * 46, true);
      c.save();
      beginLight(c);
      // Debris shards + pillar.
      const colH = (isNexus ? 104 : 54) * (0.5 + 0.5 * snap) * (1 - k * 0.35);
      const w = (isNexus ? 11 : 7) * (1 - k * 0.4);
      c.globalAlpha = fade * 0.28;
      c.fillStyle = GOLD;
      c.fillRect(x - w, y - 8 - colH, w * 2, colH);
      const n = isNexus ? 14 : 8;
      for (let j = 0; j < n; j++) {
        const a = (j * Math.PI * 2) / n + (ev.seq % 5) * 0.4;
        const dist = 14 + snap * (isNexus ? 78 : 44) * (0.7 + (j % 3) * 0.16);
        const px = x + Math.cos(a) * dist;
        const py = y - 12 + Math.sin(a) * dist * 0.56 - k * 12 + Math.abs(Math.sin(j * 2.1 + age * 4)) * 6;
        c.globalAlpha = fade * 0.82;
        c.fillStyle = j % 3 === 0 ? "#f6d892" : j % 2 === 0 ? "#98a6b6" : "#c9bda6";
        triPath(c, px, py, (isNexus ? 4.2 : 3.2) * (1 - k * 0.35), a + k * 4 + j);
        c.fill();
      }
      endLight(c);
      c.restore();
      // Objective callout.
      if (age < 1.25 && !isNexus) {
        const kk = clamp01(age / 1.25);
        const tier = s.tier === "inner" ? "INNER TOWER" : "TOWER";
        const label = `${tier} DESTROYED`;
        c.save();
        c.globalAlpha = age < 0.08 ? age / 0.08 : kk < 0.72 ? 1 : clamp01(1 - (kk - 0.72) / 0.28);
        c.font = "700 7.6px Tomorrow, sans-serif";
        c.textAlign = "center";
        c.textBaseline = "middle";
        const tw = c.measureText(label).width + 14;
        const ly = y - 44 - easeOutCubic(kk) * 8;
        drawPill(c, x - tw / 2, ly - 6.6, tw, 13.2, 3.8, "rgba(38,27,7,0.92)", GOLD, 1);
        c.fillStyle = "#ffe7a6";
        c.fillText(label, x, ly + 0.5);
        c.restore();
      }
    } else if (ev.type === "recall_interrupted") {
      if (age > 0.5) continue;
      const ch = findChampion(vc, ev.unit_id);
      if (!ch) continue;
      const x = wx(ch.x);
      const y = wy(ch.y);
      const k = clamp01(age / 0.5);
      const fade = Math.pow(1 - k, 1.5);
      strokeGroundRing(c, x, y + 4, 10 + k * 18, (10 + k * 18) * GROUND_Y, "#ff8a8a", fade * 0.75, 1.4, true, 0, true);
      c.save();
      c.globalAlpha = fade * 0.75;
      c.strokeStyle = "#ff9a9a";
      c.lineWidth = 1.3;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(x - 4, y - 32);
      c.lineTo(x + 4, y - 24);
      c.moveTo(x + 4, y - 32);
      c.lineTo(x - 4, y - 24);
      c.stroke();
      c.restore();
    } else if (ev.type === "nexus_exposed") {
      if (age > 1.3) continue;
      const team: MobaTeam = ev.team === "red" ? "red" : "blue";
      let nexus: { x: number; y: number } | null = null;
      for (const s of vc.next.structures) {
        if (s.team === team && s.kind === "nexus") {
          nexus = s;
          break;
        }
      }
      if (!nexus) continue;
      const x = wx(nexus.x);
      const y = wy(nexus.y);
      const k = clamp01(age / 1.3);
      const fade = Math.pow(1 - k, 1.4);
      const snap = easeOutQuint(Math.min(1, age / 0.45));
      strokeGroundRing(c, x, y, 26 + snap * 46, (26 + snap * 46) * GROUND_Y, GOLD, fade * 0.9, 2.2, true, time * 30, true);
      c.save();
      beginLight(c);
      c.globalAlpha = fade * 0.6;
      c.strokeStyle = GOLD;
      c.lineWidth = 1.5;
      for (let j = 0; j < 8; j++) {
        const a = (j / 8) * Math.PI * 2 + 0.2;
        c.beginPath();
        c.moveTo(x + Math.cos(a) * (34 + snap * 34), y + Math.sin(a) * (34 + snap * 34) * GROUND_Y);
        c.lineTo(x + Math.cos(a) * (42 + snap * 40), y + Math.sin(a) * (42 + snap * 40) * GROUND_Y);
        c.stroke();
      }
      endLight(c);
      c.restore();
    }
  }
}

function drawUltCallouts(vc: FightVisualContext): void {
  const c = vc.ctx;
  const events = vc.events;
  const time = vc.time;
  const start = lowerBoundTime(events, time - 1.05);
  for (let i = start; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.t > time + 1e-6) break;
    if (ev.type !== "ability_cast" || ev.skill !== "R") continue;
    const age = time - ev.t;
    if (age < 0 || age > 1.05) continue;
    const caster = findChampion(vc, ev.unit_id);
    const x = caster ? wx(caster.x) : wx(eventNum(ev, "caster_x", 0));
    const y = caster ? wy(caster.y) : wy(eventNum(ev, "caster_y", 0));
    const team: MobaTeam = ev.team === "red" ? "red" : "blue";
    const rawName = typeof ev.skill_id === "string" && ev.skill_id.length > 0 ? ev.skill_id : "Ultimate";
    const label = rawName.toUpperCase();
    const k = clamp01(age / 1.05);
    const fadeIn = clamp01(age / 0.09);
    const fadeOut = k < 0.7 ? 1 : clamp01(1 - (k - 0.7) / 0.3);
    c.save();
    c.globalAlpha = Math.min(fadeIn, fadeOut);
    c.font = "700 8.2px Tomorrow, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    const tw = c.measureText(label).width + 25;
    const ly = y - 78 - easeOutCubic(k) * 9;
    // Gold callout plate with an R diamond chip.
    drawPill(c, x - tw / 2, ly - 8, tw, 16, 4.6, "rgba(36,25,6,0.92)", GOLD, 1.2);
    c.fillStyle = GOLD;
    diamondPath(c, x - tw / 2 + 8.5, ly, 4.3, 4.3, 0);
    c.fill();
    c.fillStyle = "#2a1c05";
    c.font = "800 6.4px Oxanium, sans-serif";
    c.fillText("R", x - tw / 2 + 8.5, ly + 0.6);
    c.fillStyle = "#ffe9ac";
    c.font = "700 8.2px Tomorrow, sans-serif";
    c.fillText(label, x + 4.2, ly + 0.5);
    // Team underline.
    c.fillStyle = TEAM_COLOR[team];
    c.fillRect(x - tw / 2 + 5, ly + 6, tw - 10, 1.2);
    c.restore();
  }
}

// ---------------------------------------------------------------------------
// Public pass
// ---------------------------------------------------------------------------

/** Full impact pass called by drawForegroundVfx (after curated atlas cast recipes). */
export function drawFightImpactsFx(vc: FightVisualContext): void {
  drawBasicAttacks(vc);
  drawHitFeedback(vc);
  drawStructureEvents(vc);
  drawKillBursts(vc);
  drawLevelUps(vc);
  drawRespawns(vc);
  drawUltCallouts(vc);
}

export type { ChampionVisualAssets, MobaEvent };
