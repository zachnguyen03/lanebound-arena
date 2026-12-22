import { Assets, Rectangle, Sprite, Texture, type Container } from "pixi.js";
import type { MinionKind, MobaTeam } from "@sim/moba/index";
import minionSheets from "../assets/moba/minions/manifest.json";
import { CAMERA_PX } from "../cameraRig";
import { mobaArtUrl } from "../moba-assets";
import type { MinionClip } from "./sampling";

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

export class Textures {
  /** Bumps when a texture arrives, so a paused view knows to redraw. */
  revision = 0;
  private images = new Map<string, Texture | null | undefined>();
  // Keyed without building strings: units ask for these every frame.
  private poses = new Map<string, Texture[]>();
  private minions = new Map<MinionSheet, Texture[]>();

  readonly shadow = paint(MARK_W, MARK_H, (ctx) => {
    ctx.scale(1, MARK_H / MARK_W);
    const g = ctx.createRadialGradient(MARK_W / 2, MARK_W / 2, 0, MARK_W / 2, MARK_W / 2, MARK_W / 2);
    g.addColorStop(0, "rgba(3,7,12,0.56)");
    g.addColorStop(0.6, "rgba(3,7,12,0.44)");
    g.addColorStop(1, "rgba(3,7,12,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, MARK_W, MARK_W);
  });

  /** White over a dark under-stroke, faintly filled: tinting colours the line and leaves the edge dark. */
  readonly ring = paint(MARK_W, MARK_H, (ctx) => {
    ellipse(ctx, 9);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.strokeStyle = "rgba(4,7,12,0.75)";
    ctx.lineWidth = 17;
    ctx.stroke();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 11;
    ctx.stroke();
  });

  /** Soft white light; tinted and added for torches, water and base glows. */
  readonly glow = paint(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });

  /** Stand-in for an image that failed to load; tinted with the team colour. */
  readonly disc = paint(64, 64, (ctx) => {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#1a2030";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(32, 32, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  /** Only the textures made here; loaded images stay in the Assets cache for the next stage. */
  destroy(): void {
    for (const t of [this.shadow, this.ring, this.disc, this.glow]) t.destroy(true);
    // Pose and minion cells only: their sheet is the Assets cache's, and each cell listens on it.
    for (const t of [...this.poses.values(), ...this.minions.values()].flat()) t?.destroy(false);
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

  /** One of the four poses of a champion's 512 x 128 painting strip. */
  pose(slug: string, pose: number): Texture | null | undefined {
    let cells = this.poses.get(slug);
    if (!cells) {
      const strip = this.image(`/champions/${slug}/mini-25d-poses.png`);
      if (!strip) return strip;
      const w = strip.width / 4;
      cells = [0, 1, 2, 3].map((i) => new Texture({ source: strip.source, frame: new Rectangle(i * w, 0, w, strip.height) }));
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
    // 16 columns at most (render_pilot.py).
    return (cells[row * 16 + col] ??= new Texture({
      source: image.source,
      frame: new Rectangle(col * sheet.cell, row * sheet.cell, sheet.cell, sheet.cell),
    }));
  }
}
