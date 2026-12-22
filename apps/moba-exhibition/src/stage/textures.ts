import { Assets, Rectangle, Sprite, Texture, type Container } from "pixi.js";
import { hash01, type MinionKind, type MobaTeam } from "@sim/moba/index";
import { KITS } from "../../../../data/champions/kits.js";
import minionSheets from "../assets/moba/minions/manifest.json";
import { CAMERA_PX } from "../cameraRig";
import { mobaArtUrl } from "../moba-assets";
import type { MinionClip } from "./sampling";

/**
 * The 64 px per unit art (scripts/sync_resolution.py). Only this stage asks for it, so the old
 * renderer, which loads every file in moba-assets.ts, never downloads it. no-inline: small files
 * would otherwise ride along in the script bundle.
 */
const HD_ART = import.meta.glob<string>("../assets/moba/hd/**/*.webp", { eager: true, import: "default", query: "?url&no-inline" });

/** The HD file that replaces the original at `key`, such as "structures/nexus-red-intact.png". */
export function hdUrl(key: string): string | undefined {
  return HD_ART[`../assets/moba/hd/${key.replace(/\.\w+$/, ".webp")}`];
}

/** Generated art has this many pixels per world unit: 64, times the device pixel ratio (2 at most). */
function artPpu(): number {
  return 64 * Math.min(2, window.devicePixelRatio || 1);
}

export type MinionSheet = (typeof minionSheets)[number];
const MINION_SHEETS = new Map(minionSheets.map((s) => [s.id, s]));

export function minionSheet(kind: MinionKind, team: MobaTeam): MinionSheet {
  return MINION_SHEETS.get(`minion-${kind}-${team}`)!;
}

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  return fromCanvas(canvas);
}

/** `draw` works on a width x height design; the canvas holds it `units` world units wide. */
function generated(ppu: number, width: number, height: number, units: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const w = Math.round(units * ppu);
  const h = Math.round((w * height) / width);
  return paint(w, h, (ctx) => {
    ctx.scale(w / width, h / height);
    draw(ctx);
  });
}

/** Uncached, so destroying one stage cannot take the texture from another. */
function fromCanvas(canvas: HTMLCanvasElement): Texture {
  return Texture.from({ resource: canvas, autoGenerateMipmaps: true }, true);
}

/** Ground marks are all 0.46 as tall as wide (art-style.md). */
const GROUND_SQUASH = 0.46;
const MARK_W = 128;
const MARK_H = Math.round(MARK_W * GROUND_SQUASH);

function ellipse(ctx: CanvasRenderingContext2D, inset: number): void {
  ctx.beginPath();
  ctx.ellipse(MARK_W / 2, MARK_H / 2, MARK_W / 2 - inset, MARK_H / 2 - inset, 0, 0, Math.PI * 2);
}

/** A shadow or ring lying flat at a foot point. */
export function groundMark(layer: Container, texture: Texture): Sprite {
  return layer.addChild(new Sprite({ texture, anchor: 0.5 }));
}

/**
 * Draw order by foot y. The x term settles ties (minions march in rows), so the
 * order never depends on which pooled sprite a unit got: a seek repaints the same pixels.
 */
export function depth(x: number, y: number): number {
  return y + x * 1e-4;
}

export function placeMark(mark: Sprite, x: number, y: number, halfWidth: number): void {
  mark.position.set(x * CAMERA_PX, y * CAMERA_PX);
  mark.zIndex = depth(x, y);
  mark.setSize(halfWidth * 2 * CAMERA_PX, halfWidth * 2 * GROUND_SQUASH * CAMERA_PX);
}

/** White over a dark under-stroke, faintly filled: tinting colours the line and leaves the edge dark. */
function ringArt(ctx: CanvasRenderingContext2D): void {
  ellipse(ctx, 9);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(4,7,12,0.75)";
  ctx.lineWidth = 17;
  ctx.stroke();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 11;
  ctx.stroke();
}

/*
 * Effect art: white on clear, tinted at draw time. Soft, slightly uneven edges so effects sit in
 * the painted map; the unevenness is hashed, so every build of a texture is the same.
 */

/** A dab of paint fading to nothing. */
function dab(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number, rgb = "255,255,255"): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Blotches that stay inside what is already painted. */
function mottle(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 70; i++) {
    dab(ctx, hash01(seed, i, 1) * w, hash01(seed, i, 2) * h, (0.05 + 0.1 * hash01(seed, i, 3)) * Math.max(w, h), 0.32, "0,0,0");
  }
  ctx.restore();
}

/** Curved strokes of a loaded brush, inside what is already painted: thicker paint where they fall. */
function strokes(ctx: CanvasRenderingContext2D, count: number, seed: number, at: (u: number, v: number, len: number) => void): void {
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  ctx.lineCap = "round";
  for (let i = 0; i < count; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.12 + 0.3 * hash01(seed, i, 7)})`;
    ctx.lineWidth = 1.5 + 5 * hash01(seed, i, 8);
    ctx.beginPath();
    at(hash01(seed, i, 9), hash01(seed, i, 10), hash01(seed, i, 11));
    ctx.stroke();
  }
  ctx.restore();
}

/** A brushed outline: a dark soft edge under a few offset white passes of uneven strength. */
function brush(ctx: CanvasRenderingContext2D, path: () => void, width: number, seed: number): void {
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(6,8,12,0.28)";
  ctx.lineWidth = width * 2.4;
  path();
  ctx.stroke();
  for (const [spread, alpha] of [
    [2.2, 0.18],
    [1.3, 0.35],
  ] as const) {
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = width * spread;
    path();
    ctx.stroke();
  }
  // Dashes of different weight break the even line.
  ctx.lineCap = "round";
  for (let i = 0; i < 3; i++) {
    ctx.setLineDash([width * (6 + 8 * hash01(seed, i, 4)), width * (1 + 3 * hash01(seed, i, 5))]);
    ctx.lineDashOffset = hash01(seed, i, 6) * width * 20;
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = width * (0.55 + 0.35 * i);
    path();
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** Cone apertures the kits use, and the fallback. */
const CONE_ANGLES = [...new Set([70, ...Object.values(KITS).flatMap((k) => [k.Q, k.W, k.R]).flatMap((a) => a.angle_deg ?? [])])];
/** Designs below: the painted edge lies this far in from the centre or apex. */
export const FX_RIM = { disc: 120 / 128, cone: 244 / 256, coneApex: 4 / 256, beam: 44 / 64, beamEnd: 10 / 64 } as const;

function drawFx(ppu: number) {
  const disc = (size: number, draw: (ctx: CanvasRenderingContext2D) => void) => generated(ppu, 256, 256, size, draw);
  const circle = (ctx: CanvasRenderingContext2D, r: number) => () => {
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
  };
  const cones = CONE_ANGLES.map((angle) => {
    const half = (angle * Math.PI) / 360;
    const h = Math.ceil(2 * 248 * Math.sin(half)) + 16;
    const sector = (ctx: CanvasRenderingContext2D) => () => {
      ctx.beginPath();
      ctx.moveTo(4, h / 2);
      ctx.arc(4, h / 2, 244, -half, half);
      ctx.closePath();
    };
    const fill = generated(ppu, 256, h, 3, (ctx) => {
      const g = ctx.createRadialGradient(4, h / 2, 0, 4, h / 2, 244);
      g.addColorStop(0, "rgba(255,255,255,0.25)");
      g.addColorStop(0.75, "rgba(255,255,255,0.6)");
      g.addColorStop(1, "rgba(255,255,255,1)");
      ctx.fillStyle = g;
      sector(ctx)();
      ctx.fill();
      mottle(ctx, 256, h, angle);
      strokes(ctx, 34, angle, (u, v, len) => ctx.arc(4, h / 2, 40 + 200 * u, (v * 2 - 1.2) * half, (v * 2 - 1.2) * half + (0.2 + 0.5 * len) * half));
    });
    const rim = generated(ppu, 256, h, 3, (ctx) => brush(ctx, sector(ctx), 2.2, angle));
    return [`cone${angle}`, fill, `coneRim${angle}`, rim] as const;
  });
  const slab = (ctx: CanvasRenderingContext2D, inset: number) => () => {
    ctx.beginPath();
    ctx.roundRect(inset, inset, 192 - inset * 2, 64 - inset * 2, 20);
  };

  return {
    fxDisc: disc(5, (ctx) => {
      const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 122);
      g.addColorStop(0, "rgba(255,255,255,0.22)");
      g.addColorStop(0.6, "rgba(255,255,255,0.4)");
      g.addColorStop(0.94, "rgba(255,255,255,0.95)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      circle(ctx, 122)();
      ctx.fill();
      mottle(ctx, 256, 256, 7);
      strokes(ctx, 55, 7, (u, v, len) => ctx.arc(128, 128, 20 + 100 * Math.sqrt(u), v * 6.283, v * 6.283 + 0.3 + len));
    }),
    /** For small circles; `fxRingWide` keeps a large one from getting a fat edge. */
    fxRing: disc(3, (ctx) => brush(ctx, circle(ctx, 116), 4.2, 11)),
    fxRingWide: disc(6, (ctx) => brush(ctx, circle(ctx, 120), 1.9, 23)),
    /** A cloud of thrown paint and grit, ragged at the edge: what a hit leaves on the ground. */
    fxSplash: disc(3, (ctx) => {
      dab(ctx, 128, 128, 72, 0.75);
      for (let i = 0; i < 46; i++) {
        const a = hash01(5, i, 1) * Math.PI * 2;
        const far = 24 + 74 * hash01(5, i, 2);
        dab(ctx, 128 + Math.cos(a) * far, 128 + Math.sin(a) * far, 8 + 22 * hash01(5, i, 3) * (1 - far / 140), 0.35 + 0.5 * hash01(5, i, 4));
      }
      ctx.lineCap = "round";
      for (let i = 0; i < 22; i++) {
        const a = hash01(6, i, 1) * Math.PI * 2;
        const from = 50 + 40 * hash01(6, i, 2);
        const to = from + 8 + 26 * hash01(6, i, 3);
        ctx.strokeStyle = `rgba(255,255,255,${0.3 + 0.5 * hash01(6, i, 4)})`;
        ctx.lineWidth = 1.5 + 4 * hash01(6, i, 5);
        ctx.beginPath();
        ctx.moveTo(128 + Math.cos(a) * from, 128 + Math.sin(a) * from);
        ctx.lineTo(128 + Math.cos(a) * to, 128 + Math.sin(a) * to);
        ctx.stroke();
      }
      mottle(ctx, 256, 256, 9);
    }),
    /** A crescent bulging toward +x, thin at both tips. */
    fxSmear: generated(ppu, 128, 128, 2, (ctx) => {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = `rgba(255,255,255,${0.22 + i * 0.2})`;
        const inset = i * 3;
        ctx.beginPath();
        ctx.arc(64, 64, 60 - inset, -1.35 + i * 0.12, 1.35 - i * 0.05);
        ctx.quadraticCurveTo(64 + 86 - inset * 4, 64, 64 + (60 - inset) * Math.cos(-1.35 + i * 0.12), 64 + (60 - inset) * Math.sin(-1.35 + i * 0.12));
        ctx.fill();
      }
    }),
    fxFleck: generated(ppu, 32, 32, 0.5, (ctx) => {
      dab(ctx, 16, 16, 16, 0.7);
      dab(ctx, 14, 14, 9, 1);
      dab(ctx, 19, 18, 7, 1);
    }),
    /** A shot with its head at the right and a thinning tail. */
    fxStreak: generated(ppu, 128, 48, 2, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 128, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(1, "rgba(255,255,255,0.85)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(2, 24);
      ctx.quadraticCurveTo(80, 14, 104, 10);
      ctx.arc(104, 24, 14, -Math.PI / 2, Math.PI / 2);
      ctx.quadraticCurveTo(80, 34, 2, 24);
      ctx.fill();
      dab(ctx, 104, 24, 22, 1);
    }),
    fxBeam: generated(ppu, 192, 64, 3, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 64);
      g.addColorStop(0.1, "rgba(255,255,255,0.85)");
      g.addColorStop(0.5, "rgba(255,255,255,0.4)");
      g.addColorStop(0.9, "rgba(255,255,255,0.85)");
      ctx.fillStyle = g;
      slab(ctx, 10)();
      ctx.fill();
      mottle(ctx, 192, 64, 13);
      strokes(ctx, 40, 13, (u, v, len) => {
        const y = 12 + 40 * v;
        ctx.moveTo(u * 170, y);
        ctx.quadraticCurveTo(u * 170 + 16, y + (len - 0.5) * 8, u * 170 + 18 + 30 * len, y);
      });
    }),
    fxBeamRim: generated(ppu, 192, 64, 3, (ctx) => brush(ctx, slab(ctx, 10), 1.8, 17)),
    ...Object.fromEntries(cones.flatMap(([a, fill, b, rim]) => [[a, fill], [b, rim]])),
  } as Record<"fxDisc" | "fxRing" | "fxRingWide" | "fxSplash" | "fxSmear" | "fxFleck" | "fxStreak" | "fxBeam" | "fxBeamRim" | `cone${number}` | `coneRim${number}`, Texture>;
}

interface AtlasEntry {
  file?: string;
  files?: (string | { file: string })[];
  /** Huntress: a cell of her effect sheet, which also exists as a file of its own. */
  rect?: number[];
  cell?: number[];
  frame_size?: number[];
}

/** The bitmaps behind a recipe sprite key; several files, or one strip of cells, are animation frames. */
export function effectFiles(vfx: Record<string, AtlasEntry>, key: string, team: MobaTeam): { files: string[]; cell?: number[] } | null {
  let name = key;
  let entry = vfx[name];
  // A key with no entry of its own is a team pair.
  if (!entry) entry = vfx[(name = `projectile-${key}-${team}`)];
  if (!entry) return null;
  if (entry.rect) return { files: [`vfx/${name}.png`] };
  let files = entry.file ? [entry.file] : (entry.files ?? []).map((f) => (typeof f === "string" ? f : f.file));
  // Keep this team's, facing right (the drawing turns it), where the files make that difference.
  for (const want of [team, "right"]) {
    const some = files.filter((f) => f.includes(`-${want}`));
    if (some.length) files = some;
  }
  return files.length ? { files, cell: entry.frame_size ?? entry.cell } : null;
}

/** The widths are the largest each is drawn at, in world units, so none is ever stretched. */
function drawMarks(ppu: number) {
  return {
    shadow: generated(ppu, MARK_W, MARK_H, 4.8, (ctx) => {
      ctx.scale(1, MARK_H / MARK_W);
      const g = ctx.createRadialGradient(MARK_W / 2, MARK_W / 2, 0, MARK_W / 2, MARK_W / 2, MARK_W / 2);
      g.addColorStop(0, "rgba(3,7,12,0.56)");
      g.addColorStop(0.6, "rgba(3,7,12,0.44)");
      g.addColorStop(1, "rgba(3,7,12,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, MARK_W, MARK_W);
    }),
    /** For champions. */
    ring: generated(ppu, MARK_W, MARK_H, 2.4, ringArt),
    /** For structures, camps and wards. */
    wideRing: generated(ppu, MARK_W, MARK_H, 6, ringArt),
    /** The ring without the arc behind a champion's legs, to lie over the grass of a brush. */
    ringFront: generated(ppu, MARK_W, MARK_H, 1.44, (ctx) => {
      ringArt(ctx);
      ctx.clearRect(MARK_W * 0.2, 0, MARK_W * 0.6, MARK_H / 2);
    }),
    /** Stand-in for an image that failed to load; tinted with the team colour. */
    disc: generated(ppu, 64, 64, 1.4, (ctx) => {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#1a2030";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(32, 32, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }),
  };
}

/** The marks and the effect art: everything that is redrawn when the pixel ratio changes. */
function drawArt(ppu: number): ReturnType<typeof drawMarks> & ReturnType<typeof drawFx> {
  return { ...drawMarks(ppu), ...drawFx(ppu) };
}

export class Textures {
  /** Bumps when a texture arrives, so a paused view knows to redraw. */
  revision = 0;
  private images = new Map<string, Texture | null | undefined>();
  // Keyed without building strings: units ask for these every frame.
  private poses = new Map<string, Texture[]>();
  private minions = new Map<MinionSheet, Texture[]>();

  private ppu = artPpu();
  private marks = drawArt(this.ppu);
  /** One fetch per champion; null when there is no atlas to be had. */
  private atlases = new Map<string, Record<string, AtlasEntry> | null | undefined>();
  private effects = new Map<string, Texture[]>();

  /** The generated marks and effect art. */
  get art() {
    return this.marks;
  }

  get shadow(): Texture {
    return this.marks.shadow;
  }
  get ring(): Texture {
    return this.marks.ring;
  }
  get wideRing(): Texture {
    return this.marks.wideRing;
  }
  get ringFront(): Texture {
    return this.marks.ringFront;
  }
  get disc(): Texture {
    return this.marks.disc;
  }

  /** Soft white light; tinted and added for torches, water and base glows. A smooth gradient needs no more pixels. */
  readonly glow = paint(256, 256, (ctx) => {
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  });

  /**
   * Redraws the marks if the device pixel ratio changed. Returns old texture to new one; the caller
   * moves its sprites over and destroys the old ones.
   */
  follow(): Map<Texture, Texture> {
    const ppu = artPpu();
    if (ppu === this.ppu) return new Map();
    const old = this.marks;
    this.ppu = ppu;
    this.marks = drawArt(ppu);
    this.revision++;
    return new Map(Object.entries(old).map(([name, texture]) => [texture, this.marks[name as keyof typeof old]!]));
  }

  /** Only the textures made here; loaded images stay in the Assets cache for the next stage. */
  destroy(): void {
    const made = [...Object.values(this.marks), this.glow];
    for (const t of [...made, ...[...this.poses.values()].flat()]) t.destroy(true);
    // Minion cells only: their sheet is the Assets cache's, and each cell listens on it.
    for (const t of [...this.minions.values()].flat()) t?.destroy(false);
    for (const t of [...this.effects.values()].flat()) t.destroy(false);
  }

  /** The frames of a champion's effect sprite: undefined while loading, null when it has none. */
  effect(champ: string, key: string, team: MobaTeam): Texture[] | null | undefined {
    const id = `${champ}/${key}/${team}`;
    const made = this.effects.get(id);
    if (made) return made;
    if (!this.atlases.has(champ)) {
      this.atlases.set(champ, undefined);
      const done = (vfx: Record<string, AtlasEntry> | null) => {
        this.atlases.set(champ, vfx);
        this.revision++;
      };
      fetch(`/champions/${champ}/atlas.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (atlas: { vfx?: Record<string, AtlasEntry> } | null) => done(atlas?.vfx ?? null),
          () => done(null),
        );
    }
    const atlas = this.atlases.get(champ);
    if (!atlas) return atlas;
    const found = effectFiles(atlas, key, team);
    if (!found) return null;
    const images = found.files.map((f) => this.image(`/champions/${champ}/${f}`));
    if (images.includes(undefined)) return undefined;
    const frames = images.flatMap((image) => {
      if (!image) return [];
      const [w, h] = found.files.length === 1 && found.cell ? found.cell : [image.width, image.height];
      return Array.from(
        { length: Math.max(1, Math.floor(image.width / w!)) },
        (_, i) => new Texture({ source: image.source, frame: new Rectangle(i * w!, 0, Math.min(w!, image.width), Math.min(h!, image.height)) }),
      );
    });
    if (!frames.length) return null;
    this.effects.set(id, frames);
    return frames;
  }

  /** undefined while loading, null when the image cannot be had. Loads on first request only. */
  image(url: string | undefined): Texture | null | undefined {
    if (!url) return null;
    if (this.images.has(url)) return this.images.get(url);
    this.images.set(url, undefined);
    const done = (texture: Texture | null) => {
      this.images.set(url, texture);
      this.revision++;
    };
    Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: true } }).then(
      (t) => done(t ?? null),
      () => done(null),
    );
    return undefined;
  }

  /**
   * One of the four poses of a champion's painting strip. Each is copied to a texture of its own:
   * in a shared strip the smaller mip levels would bleed a weapon into the next pose.
   */
  pose(slug: string, pose: number): Texture | null | undefined {
    let cells = this.poses.get(slug);
    if (!cells) {
      const strip = this.image(hdUrl(`champions/${slug}.png`));
      if (!strip) return strip;
      const w = strip.width / 4;
      const art = strip.source.resource as CanvasImageSource;
      cells = [0, 1, 2, 3].map((i) => paint(w, strip.height, (ctx) => ctx.drawImage(art, i * w, 0, w, strip.height, 0, 0, w, strip.height)));
      this.poses.set(slug, cells);
    }
    return cells[pose]!;
  }

  /** One cell of a minion sheet: undefined while loading, null when the image cannot be had. */
  minion(sheet: MinionSheet, clip: MinionClip, dir: number, frame: number): Texture | null | undefined {
    const image = this.image(mobaArtUrl(`minions/${sheet.image}`));
    if (!image) return image;
    let cells = this.minions.get(sheet);
    if (!cells) this.minions.set(sheet, (cells = []));
    const block = sheet.clips[clip];
    const row = block.row + dir;
    const col = block.col + frame;
    // 16 columns at most (render_minions.py).
    return (cells[row * 16 + col] ??= new Texture({
      source: image.source,
      frame: new Rectangle(col * sheet.cell, row * sheet.cell, sheet.cell, sheet.cell),
    }));
  }
}
