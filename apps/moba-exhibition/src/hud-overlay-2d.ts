import {
  isFramePointVisible,
  isFrameUnitVisible,
} from "@sim/moba/index";
import type {
  MobaCampFrame,
  MobaEvent,
  MobaFrame,
  MobaStructureFrame,
  MobaTeam,
} from "@sim/moba/index";
import { bossTitle } from "./cameraRig";
import type { Cc, FightInfo } from "./stage/fight-info";
import { UNIT_HEIGHT } from "./stage/units";

const CC_COLOR: Record<Cc, string> = { stun: "#ffe066", root: "#9be27a", silence: "#c9a2ff", slow: "#8fd0ff" };
/** A label that has nowhere clear to go covers a face or a bar no longer than this (real seconds). */
const COVER_S = 0.5;

const TEAM_COLOR: Record<MobaTeam, string> = { blue: "#4da3ff", red: "#f5477a" };
const GOLD = "#f2c14e";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export interface HudOverlay2DParams {
  ctx: CanvasRenderingContext2D;
  width: number;  // CSS pixels
  height: number; // CSS pixels
  frame: MobaFrame;
  prevFrame: MobaFrame;
  time: number;
  events: MobaEvent[];
  mode: "full" | "camera";
  fogMode: "off" | "blue" | "red";
  worldToScreen: (wx: number, wy: number) => { sx: number; sy: number };
  /** CSS px per unit of upright art; without it, the ground's scale across. */
  artPpu?: number;
  /** How far above its foot point a unit's art reaches, in CSS px: plates clear it. */
  plateHeight: (of: "champion" | MobaStructureFrame | MobaCampFrame) => number;
  /** `fade` is the sprite's opacity under fog; a champion without one is fully shown. */
  champPositions: Map<string, { x: number; y: number; fade?: number }>;
  info?: FightInfo;
  /** Playback speed: match seconds per real second. */
  speed?: number;
  /** Carries the plates' places from one frame to the next, so that they do not jump about. */
  plateMemory?: PlateMemory;
  /** Reduced motion: plates move at once. */
  still?: boolean;
}

export interface PlateRect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** A champion's plate: `cy` is its health bar, `up` and `down` what it takes above and below that. */
export interface Plate {
  id: string;
  cx: number;
  cy: number;
  w: number;
  up: number;
  down: number;
}

/** Plates in the order they were placed: how far each was drawn from its own spot, and when. */
export type PlateMemory = Map<string, { pushed: boolean; dy: number; t: number }>;

/** Two plates trade places only once one is this far below the other (CSS px). */
const SWAP_PX = 8;
/** A pushed plate comes back only once it is this clear of what pushed it. */
const SETTLE_PX = 6;
/** Time constant of a plate's glide to a new place, in real seconds: nearly there after 0.15 s. */
const EASE_S = 0.05;

/**
 * Moves each plate up (down where the screen ends) until it covers neither another plate nor
 * anything in `fixed`. The lowest champion keeps its place. Given the match `time`, a plate glides
 * to a new place instead of jumping there; `speed` turns match time into the viewer's.
 */
export function stackPlates(plates: Plate[], fixed: readonly PlateRect[], memory: PlateMemory, time?: number, speed = 1): void {
  const rank = new Map([...memory.keys()].map((id, i) => [id, i]));
  plates.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size) || b.cy - a.cy);
  for (let i = 1; i < plates.length; i++) {
    for (let j = i; j > 0 && plates[j]!.cy > plates[j - 1]!.cy + SWAP_PX; j--) {
      [plates[j - 1], plates[j]] = [plates[j]!, plates[j - 1]!];
    }
  }
  const pushed = new Map(memory);
  memory.clear();
  const placed = [...fixed];
  for (const p of plates) {
    const prev = pushed.get(p.id);
    const slack = prev?.pushed ? SETTLE_PX : 0;
    const hit = (y: number) =>
      placed.find((r) => p.cx - p.w / 2 < r.x1 + slack && r.x0 < p.cx + p.w / 2 + slack && y - p.up < r.y1 + slack && r.y0 < y + p.down + 1);
    /** Moves `y` past whatever is in the way, one rect at a time. */
    const clear = (y: number, past: (r: PlateRect) => number): number => {
      let r = hit(y);
      for (let n = 0; r; r = hit(y)) {
        // Every step leaves one rect behind for good: more steps than rects means a margin is broken.
        if (++n > placed.length) throw new Error("name plates do not settle");
        y = past(r);
      }
      return y;
    };
    // Half a pixel past what `hit` asks: landing exactly on it, rounding could leave the two
    // touching and never settle.
    let y = clear(p.cy, (r) => r.y0 - p.down - 1.5);
    if (y - p.up < 0) y = clear(Math.max(p.cy, p.up), (r) => r.y1 + slack + p.up + 0.5);
    // The others stack on where this plate is going, not on where it is on the way.
    placed.push({ x0: p.cx - p.w / 2, x1: p.cx + p.w / 2, y0: y - p.up, y1: y + p.down });
    const target = y - p.cy;
    const dt = prev && time !== undefined ? time - prev.t : NaN;
    // A scrub or a jump in time goes straight there.
    const dy = prev && dt >= 0 && dt < 0.5 * speed ? target + (prev.dy - target) * Math.exp(-dt / (EASE_S * speed)) : target;
    memory.set(p.id, { pushed: target !== 0, dy, t: time ?? 0 });
    p.cy += dy;
  }
}

function asString(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function displayChampName(slug: string): string {
  if (!slug) return "";
  return slug.charAt(0).toUpperCase() + slug.slice(1);
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function drawTextShadowed(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
): void {
  ctx.fillStyle = "rgba(4,7,12,0.92)";
  ctx.fillText(text, x + 1, y + 1);
  ctx.fillText(text, x - 0.6, y + 0.6);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** How far a structure's plate sits above its anchor. */
function structureLift(s: MobaStructureFrame, isCam: boolean): number {
  return s.kind === "nexus" ? (isCam ? 64 : 34) : s.kind === "inhibitor" ? (isCam ? 42 : 22) : isCam ? 46 : 24;
}

function drawStructurePlate(
  ctx: CanvasRenderingContext2D,
  s: MobaStructureFrame,
  sx: number,
  sy: number,
  mode: "full" | "camera",
): void {
  const isNexus = s.kind === "nexus";
  const isInhib = s.kind === "inhibitor";
  const isCam = mode === "camera";
  const w = isNexus ? 78 : isInhib ? 56 : 52;
  const h = isNexus ? 6 : 5;
  const offsetY = structureLift(s, isCam);
  const bx = Math.round(sx - w / 2);
  const by = Math.round(sy - offsetY - h / 2);

  const hpRatio = clamp(s.hp / Math.max(1, s.maxHp), 0, 1);

  // Outer border & background
  ctx.fillStyle = "#070c14";
  ctx.fillRect(bx - 1, by - 1, w + 2, h + 2);
  ctx.fillStyle = "#141e2b";
  ctx.fillRect(bx, by, w, h);

  // Fill
  ctx.fillStyle = s.team === "blue" ? TEAM_COLOR.blue : TEAM_COLOR.red;
  ctx.fillRect(bx, by, Math.round(w * hpRatio), h);

  // Top highlight sheen
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(bx, by, Math.round(w * hpRatio), 1);

  // Outer tower plating gold ticks at 52% / 64% / 76% / 88%
  if (s.kind === "tower" && (s.plates ?? 0) > 0) {
    const thresholds = [0.52, 0.64, 0.76, 0.88];
    ctx.fillStyle = GOLD;
    for (const th of thresholds) {
      const tx = Math.round(bx + w * th);
      ctx.fillRect(tx, by - 1, 1.5, h + 2);
    }
  }

  // Subtle Nexus label when exposed or in camera mode
  if (isNexus && (s.exposed || isCam)) {
    const label = s.team === "blue" ? "BLUE NEXUS" : "RED NEXUS";
    ctx.font = "700 9px Tomorrow, Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    drawTextShadowed(ctx, label, Math.round(sx), by - 3, s.exposed ? GOLD : "#dce8f8");
  }
}

/** Returns what a champion's plate has to stay off. */
function drawObjectivePlate(
  ctx: CanvasRenderingContext2D,
  c: MobaCampFrame,
  rawSx: number,
  rawSy: number,
  width: number,
  height: number,
  isCam: boolean,
): PlateRect {
  const isSerpent = c.archetype === "serpent";
  const title = bossTitle(c.archetype);
  const accent = isSerpent ? GOLD : "#c29aff";

  if (!c.alive) {
    const sx = clamp(Math.round(rawSx), 64, width - 64);
    const sy = clamp(Math.round(rawSy), 26, height - 18);
    const label = c.respawnIn > 0 ? `${title} · ${formatClock(c.respawnIn)}` : title;
    ctx.font = "700 9px Tomorrow, Inter, system-ui, sans-serif";
    const tw = Math.ceil(ctx.measureText(label).width);
    const chipW = tw + 12;
    const chipH = 16;
    const cx = Math.round(sx - chipW / 2);
    const cy = Math.round(sy - chipH / 2);

    ctx.fillStyle = "rgba(7,12,20,0.82)";
    ctx.fillRect(cx, cy, chipW, chipH);
    ctx.strokeStyle = isSerpent ? "rgba(242,193,78,0.45)" : "rgba(194,154,255,0.45)";
    ctx.lineWidth = 1;
    ctx.strokeRect(cx + 0.5, cy + 0.5, chipW - 1, chipH - 1);

    ctx.fillStyle = "#c8d5e8";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, sx, sy + 0.5);
    return { x0: cx, x1: cx + chipW, y0: cy, y1: cy + chipH };
  }

  const w = 84;
  const h = 7;
  const lift = isCam ? 40 : 24;
  const sx = clamp(Math.round(rawSx), w / 2 + 12, width - w / 2 - 12);
  const sy = clamp(Math.round(rawSy - lift), 26, height - 16);
  const bx = Math.round(sx - w / 2);
  const by = Math.round(sy - h / 2);
  const hpRatio = clamp(c.hp / Math.max(1, c.maxHp), 0, 1);

  ctx.fillStyle = "#070c14";
  ctx.fillRect(bx - 1, by - 1, w + 2, h + 2);
  ctx.fillStyle = "#141e2b";
  ctx.fillRect(bx, by, w, h);

  ctx.fillStyle = accent;
  ctx.fillRect(bx, by, Math.round(w * hpRatio), h);

  ctx.fillStyle = "rgba(255,255,255,0.28)";
  ctx.fillRect(bx, by, Math.round(w * hpRatio), 1);

  // Quarter segment ticks
  ctx.fillStyle = "rgba(7,12,20,0.72)";
  for (let i = 1; i < 4; i++) {
    ctx.fillRect(Math.round(bx + (w * i) / 4), by, 1, h);
  }

  ctx.font = "700 9px Tomorrow, Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  drawTextShadowed(ctx, title, sx, by - 3, accent);
  return { x0: bx - 8, x1: bx + w + 8, y0: by - 13, y1: by + h + 1 };
}

function drawCampMicroBar(
  ctx: CanvasRenderingContext2D,
  c: MobaCampFrame,
  sx: number,
  sy: number,
  isCam: boolean,
): void {
  const w = 36;
  const h = 4;
  const bx = Math.round(sx - w / 2);
  const by = Math.round(sy - (isCam ? 26 : 16) - h / 2);
  const hpRatio = clamp(c.hp / Math.max(1, c.maxHp), 0, 1);

  ctx.fillStyle = "#070c14";
  ctx.fillRect(bx - 1, by - 1, w + 2, h + 2);
  ctx.fillStyle = "#141e2b";
  ctx.fillRect(bx, by, w, h);
  ctx.fillStyle = GOLD;
  ctx.fillRect(bx, by, Math.round(w * hpRatio), h);
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(bx, by, Math.round(w * hpRatio), 1);
}

interface ChampionPlateItem {
  id: string;
  team: MobaTeam;
  name: string;
  level: number;
  hp: number;
  prevHp: number;
  maxHp: number;
  recall: boolean;
  cx: number;
  cy: number;
  barW: number;
  barH: number;
  w: number;
  up: number;
  down: number;
  alpha: number;
  labels: Array<{ text: string; color: string; age: number }>;
}

export function drawHudOverlay2D(params: HudOverlay2DParams): void {
  const {
    ctx,
    width,
    height,
    frame,
    prevFrame,
    time,
    events,
    mode,
    fogMode,
    worldToScreen,
    plateHeight,
    artPpu,
    champPositions,
    info,
    speed = 1,
    plateMemory = new Map(),
    still = false,
  } = params;

  if (width <= 0 || height <= 0) return;

  const isCam = mode === "camera";
  ctx.save();

  /** How far to raise an anchor so that what is drawn `lift` px above it clears the art. */
  const raise = (of: Parameters<typeof plateHeight>[0], lift: number): number => Math.max(0, plateHeight(of) - lift);
  const anchor = (x: number, y: number, up: number) => {
    const p = worldToScreen(x, y);
    return { sx: p.sx, sy: p.sy - up };
  };

  // Build quick prev-frame HP lookup for damage-drain ghost bar
  const prevHpById = new Map<string, number>();
  for (const ch of prevFrame.champions) {
    prevHpById.set(ch.id, ch.hp);
  }

  // 1. Structure HP Bars & Plating Pips
  for (const s of frame.structures) {
    if (!s.alive) continue;
    const isDamaged = s.hp < s.maxHp - 0.5;
    if (!isCam && !isDamaged && s.kind !== "nexus") continue;
    if (fogMode !== "off" && !isFrameUnitVisible(frame, fogMode, s.team, s.x, s.y)) continue;

    const p = anchor(s.x, s.y, raise(s, structureLift(s, isCam)));
    if (p.sx < -90 || p.sx > width + 90 || p.sy < -80 || p.sy > height + 80) continue;

    drawStructurePlate(ctx, s, p.sx, p.sy, mode);
  }

  // 2. Objective Boss Plates, Respawn Chips & Damaged Jungle Camps
  const bossPlates: PlateRect[] = [];
  for (const c of frame.camps) {
    if (c.kind === "objective") {
      if (c.alive && fogMode !== "off" && !isFramePointVisible(frame, fogMode, c.x, c.y)) {
        continue;
      }
      // The respawn chip of a fallen boss marks the ground.
      const p = anchor(c.x, c.y, c.alive ? raise(c, isCam ? 40 : 24) : 0);
      if (p.sx < -100 || p.sx > width + 100 || p.sy < -80 || p.sy > height + 60) continue;
      bossPlates.push(drawObjectivePlate(ctx, c, p.sx, p.sy, width, height, isCam));
    } else if (c.alive && c.hp < c.maxHp - 0.5) {
      if (fogMode !== "off" && !isFramePointVisible(frame, fogMode, c.x, c.y)) continue;
      const p = anchor(c.x, c.y, raise(c, isCam ? 26 : 16));
      if (p.sx < -60 || p.sx > width + 60 || p.sy < -40 || p.sy > height + 40) continue;
      drawCampMicroBar(ctx, c, p.sx, p.sy, isCam);
    }
  }

  // 3. Champion HP Bars & Nameplates with Vertical Collision Stacker
  const barW = isCam ? 53 : 34;
  const barH = isCam ? 6 : 5;
  const badgeSize = isCam ? 13 : 11;
  const headLift = isCam ? 34 : 19;
  const headRaise = raise("champion", headLift);
  const labelH = isCam ? 11 : 9;

  const plates: ChampionPlateItem[] = [];
  for (const ch of frame.champions) {
    const tracked = champPositions.get(ch.id);
    const alpha = tracked?.fade ?? 1;
    if (!ch.alive || alpha <= 0) continue;
    const wx = tracked ? tracked.x : ch.x;
    const wy = tracked ? tracked.y : ch.y;
    const p = anchor(wx, wy, headRaise);
    if (p.sx < -80 || p.sx > width + 80 || p.sy < -40 || p.sy > height + 40) continue;

    const labels: ChampionPlateItem["labels"] = [];
    const mark = info?.marks.get(ch.id);
    if (mark) labels.push({ text: mark.kind.toUpperCase(), color: CC_COLOR[mark.kind], age: mark.age });
    const ult = info?.ults.get(ch.id);
    if (ult) labels.push({ text: ult.name, color: "#ffd9a0", age: ult.age });

    plates.push({
      id: ch.id,
      team: ch.team,
      name: displayChampName(ch.champ),
      level: ch.level,
      hp: ch.hp,
      prevHp: prevHpById.get(ch.id) ?? ch.hp,
      maxHp: Math.max(1, ch.maxHp),
      recall: ch.recall,
      cx: p.sx,
      cy: clamp(p.sy - headLift, 22, height - 16),
      barW,
      barH,
      w: badgeSize + barW,
      // The name, and the marks written over it.
      up: barH / 2 + 2 + (isCam ? 11 : 9) + labels.length * labelH,
      // The level badge is taller than the bar.
      down: Math.max(barH / 2 + 1 + (ch.recall ? 5 : 0), badgeSize / 2 + 1),
      alpha,
      labels,
    });
  }

  stackPlates(plates, bossPlates, plateMemory, still ? undefined : time, speed);

  for (const pl of plates) {
    ctx.globalAlpha = pl.alpha;
    const totalW = badgeSize + pl.barW;
    const leftX = Math.round(pl.cx - totalW / 2);
    const barX = leftX + badgeSize;
    const barY = Math.round(pl.cy - pl.barH / 2);
    const hpRatio = clamp(pl.hp / pl.maxHp, 0, 1);
    const ghostRatio = clamp(Math.max(pl.hp, pl.prevHp) / pl.maxHp, 0, 1);

    // Flush-left level badge
    const badgeY = Math.round(barY + pl.barH / 2 - badgeSize / 2);
    ctx.fillStyle = "#070c14";
    ctx.fillRect(leftX - 1, badgeY - 1, badgeSize + 1, badgeSize + 2);
    ctx.fillStyle = "#111a26";
    ctx.fillRect(leftX, badgeY, badgeSize - 1, badgeSize);
    ctx.fillStyle = pl.team === "blue" ? "rgba(77,163,255,0.55)" : "rgba(245,71,122,0.55)";
    ctx.fillRect(leftX, badgeY + badgeSize - 1.5, badgeSize - 1, 1.5);

    ctx.font = isCam
      ? "700 10px Tomorrow, Inter, system-ui, sans-serif"
      : "700 7.5px Tomorrow, Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#e8f1ff";
    ctx.fillText(String(pl.level), leftX + (badgeSize - 1) / 2, badgeY + badgeSize / 2 + 0.5);

    // HP bar frame & background track
    ctx.fillStyle = "#070c14";
    ctx.fillRect(barX - 1, barY - 1, pl.barW + 2, pl.barH + 2);
    ctx.fillStyle = "#141e2b";
    ctx.fillRect(barX, barY, pl.barW, pl.barH);

    // Pale damage-drain ghost bar
    if (ghostRatio > hpRatio + 0.005) {
      ctx.fillStyle = "rgba(255,244,224,0.82)";
      ctx.fillRect(barX, barY, Math.round(pl.barW * ghostRatio), pl.barH);
    }

    // Team HP fill
    ctx.fillStyle = pl.team === "blue" ? TEAM_COLOR.blue : TEAM_COLOR.red;
    ctx.fillRect(barX, barY, Math.round(pl.barW * hpRatio), pl.barH);

    // Subtle top sheen
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillRect(barX, barY, Math.round(pl.barW * hpRatio), 1);

    // LoL vertical segment ticks every 250 HP (thicker tick every 1000 HP)
    const tickStep = 250;
    for (let hpMark = tickStep; hpMark < pl.maxHp; hpMark += tickStep) {
      const tx = Math.round(barX + (hpMark / pl.maxHp) * pl.barW);
      if (tx <= barX || tx >= barX + pl.barW) continue;
      const isMajor = hpMark % 1000 === 0;
      ctx.fillStyle = isMajor ? "rgba(5,8,13,0.92)" : "rgba(5,8,13,0.62)";
      ctx.fillRect(tx, barY, isMajor ? 1.5 : 1, isMajor ? pl.barH : Math.max(2, pl.barH - 2));
    }

    // Crisp shadowed champion name above bar (no bulky pill box)
    if (pl.name) {
      ctx.font = isCam
        ? "600 10px Tomorrow, Inter, system-ui, sans-serif"
        : "600 8px Tomorrow, Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      drawTextShadowed(ctx, pl.name, Math.round(pl.cx), barY - 2, "#edf4ff");
    }

    // Compact gold RECALL micro-bar directly under HP bar
    if (pl.recall) {
      const rw = isCam ? 36 : 28;
      const rh = isCam ? 3 : 2.5;
      const rx = Math.round(barX + (pl.barW - rw) / 2);
      const ry = barY + pl.barH + 2;
      const pulse = 0.35 + 0.65 * ((time * 0.7) % 1);
      ctx.fillStyle = "#070c14";
      ctx.fillRect(rx - 1, ry - 1, rw + 2, rh + 2);
      ctx.fillStyle = "rgba(242,193,78,0.22)";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.fillStyle = GOLD;
      ctx.fillRect(rx, ry, Math.round(rw * pulse), rh);
    }
  }

  ctx.globalAlpha = 1;

  // What a label must not sit on: every shown champion's head and health bar.
  const ppu = artPpu ?? worldToScreen(1, 0).sx - worldToScreen(0, 0).sx;
  const boxes: Array<{ id: string; x0: number; x1: number; y0: number; y1: number }> = [];
  for (const pl of plates) {
    const half = (badgeSize + pl.barW) / 2;
    boxes.push({ id: pl.id, x0: pl.cx - half, x1: pl.cx + half, y0: pl.cy - pl.barH / 2, y1: pl.cy + pl.barH / 2 });
    const at = champPositions.get(pl.id);
    if (!at) continue;
    const foot = worldToScreen(at.x, at.y);
    const tall = UNIT_HEIGHT.champion * ppu;
    boxes.push({ id: pl.id, x0: foot.sx - tall * 0.196, x1: foot.sx + tall * 0.196, y0: foot.sy - tall, y1: foot.sy - tall * 0.565 });
  }

  // 4. Crowd-control marks and ult names: above the champion's name, or under its feet where that
  // would cover somebody else.
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  for (const pl of plates) {
    if (pl.labels.length === 0) continue;
    ctx.globalAlpha = pl.alpha;
    ctx.font = isCam ? "800 10px Tomorrow, Inter, system-ui, sans-serif" : "800 8px Tomorrow, Inter, system-ui, sans-serif";
    const at = champPositions.get(pl.id);
    const nameTop = pl.cy - pl.barH / 2 - 2 - (isCam ? 11 : 9);
    let above = 0;
    let below = 0;
    for (const label of pl.labels) {
      const half = ctx.measureText(label.text).width / 2;
      const clear = (x: number, bottom: number) =>
        !boxes.some((b) => b.id !== pl.id && x + half > b.x0 && x - half < b.x1 && bottom > b.y0 && bottom - labelH < b.y1);
      let x = pl.cx;
      let y = nameTop - above * labelH;
      const under = at ? worldToScreen(at.x, at.y) : null;
      if (clear(x, y)) above++;
      else if (under && clear(under.sx, under.sy + 6 + (below + 1) * labelH)) {
        x = under.sx;
        y = under.sy + 6 + ++below * labelH;
      } else if (label.age < COVER_S * speed) above++;
      else continue;
      drawTextShadowed(ctx, label.text, Math.round(x), Math.round(y), label.color);
    }
  }

  // 5. Damage numbers: they leave the right end of the health bar and rise away from it.
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = isCam ? "800 12px Tomorrow, Inter, system-ui, sans-serif" : "800 9.5px Tomorrow, Inter, system-ui, sans-serif";
  // Newest first: an older number on the same champion keeps a line above the newer ones.
  const taken = new Map<string, number>();
  const numbers = info?.numbers ?? [];
  for (let i = numbers.length - 1; i >= 0; i--) {
    const n = numbers[i]!;
    const at = champPositions.get(n.id);
    const fade = at?.fade ?? 1;
    if (!at || fade <= 0) continue;
    const plate = plates.find((pl) => pl.id === n.id);
    // The killing blow has no plate left to start from.
    const from = plate ? { sx: plate.cx, sy: plate.cy } : anchor(at.x, at.y, headRaise + headLift);
    const x = from.sx + (badgeSize + barW) / 2 + 3;
    const rise = Math.max(n.k * (isCam ? 26 : 17), taken.get(n.id) ?? 0);
    taken.set(n.id, rise + (isCam ? 13 : 10));
    const y = from.sy - rise;
    ctx.globalAlpha = fade * (n.k < 0.6 ? 1 : (1 - n.k) / 0.4);
    drawTextShadowed(ctx, String(n.value), Math.round(x), Math.round(y), "#ffe3a8");
  }
  ctx.globalAlpha = 1;

  // 6. Floating Combat / Gold Popups
  const popupWindow = 0.9;
  const minPopupT = time - popupWindow;
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i]!;
    const age = time - ev.t;
    if (age < 0) continue;
    if (ev.t < minPopupT) break;

    let label: string | null = null;
    let color = GOLD;
    let anchorId: string | null = null;

    if (ev.type === "plate_destroyed") {
      const g = asNumber(ev.gold) ?? 120;
      label = `+${Math.round(g)}g`;
      color = GOLD;
      anchorId = asString(ev.structure_id);
    } else if (ev.type === "champion_kill" || ev.type === "champion_killed") {
      label = "KILL!";
      color = ev.killer_team === "blue" ? "#7fc0ff" : ev.killer_team === "red" ? "#ff799e" : GOLD;
      anchorId = asString(ev.victim_id) ?? asString(ev.killer_id);
    } else if (ev.type === "first_tower_bonus") {
      label = "FIRST BULWARK!";
      color = GOLD;
      anchorId = asString(ev.structure_id);
    } else {
      continue;
    }

    let wx = asNumber(ev.x);
    let wy = asNumber(ev.y);
    let lift = isCam ? 42 : 24;
    let up = 0;
    if (anchorId) {
      const tracked = champPositions.get(anchorId);
      if (tracked) {
        wx = tracked.x;
        wy = tracked.y;
        up = headRaise;
      } else {
        for (const s of frame.structures) {
          if (s.id === anchorId) {
            wx = s.x;
            wy = s.y;
            lift = isCam ? 54 : 30;
            if (s.alive) up = raise(s, structureLift(s, isCam));
            break;
          }
        }
        if (wx === null || wy === null) {
          for (const ch of frame.champions) {
            if (ch.id === anchorId) {
              wx = ch.x;
              wy = ch.y;
              break;
            }
          }
        }
      }
    }

    if (wx === null || wy === null) continue;
    // A popup on a champion shows only as far as the champion does.
    const shown = (anchorId ? champPositions.get(anchorId)?.fade : undefined) ?? 1;
    if (shown <= 0) continue;
    const p = anchor(wx, wy, up);

    const u = clamp(age / popupWindow, 0, 1);
    const alpha = u < 0.65 ? 1 : 1 - (u - 0.65) / 0.35;
    const rise = Math.round(u * 28);
    const sx = clamp(Math.round(p.sx), 48, width - 48);
    const sy = clamp(Math.round(p.sy - lift - rise), 18, height - 12);

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1) * shown;
    ctx.font =
      ev.type === "first_tower_bonus"
        ? "800 11px Tomorrow, Inter, system-ui, sans-serif"
        : "800 10px Tomorrow, Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    drawTextShadowed(ctx, label, sx, sy, color);
    ctx.restore();
  }

  ctx.restore();
}
