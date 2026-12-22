import { Assets, Rectangle, Sprite, Texture, type Container } from "pixi.js";
import type { MinionKind, MobaTeam } from "@sim/moba/index";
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

export class Textures {
  /** Bumps when a texture arrives, so a paused view knows to redraw. */
  revision = 0;
  private images = new Map<string, Texture | null | undefined>();
  // Keyed without building strings: units ask for these every frame.
  private poses = new Map<string, Texture[]>();
  private minions = new Map<MinionSheet, Texture[]>();

  private ppu = artPpu();
  private marks = drawMarks(this.ppu);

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
    this.marks = drawMarks(ppu);
    this.revision++;
    return new Map(Object.entries(old).map(([name, texture]) => [texture, this.marks[name as keyof typeof old]]));
  }

  /** Only the textures made here; loaded images stay in the Assets cache for the next stage. */
  destroy(): void {
    const made = [...Object.values(this.marks), this.glow];
    for (const t of [...made, ...[...this.poses.values()].flat()]) t.destroy(true);
    // Minion cells only: their sheet is the Assets cache's, and each cell listens on it.
    for (const t of [...this.minions.values()].flat()) t?.destroy(false);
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
