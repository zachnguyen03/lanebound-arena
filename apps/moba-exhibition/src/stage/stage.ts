import { Application, Container, type Texture, type WebGLRenderer } from "pixi.js";
import type { MobaEvent, MobaFrame } from "@sim/moba/index";
import { sightGrid } from "@sim/moba/map/grid";
import { CAMERA_DESIGN, CAMERA_DESIGN_H, GROUND_SQUASH, type CameraView } from "../cameraRig";
import { createFog, fogged, seenBy, sightAt, type Shown } from "./fog";
import { Effects } from "./fx-draw";
import { createLighting } from "./lighting";
import { createOccluders, recentFrames } from "./occluders";
import type { WorldSample } from "./sampling";
import { Structures } from "./structures";
import { Terrain } from "./terrain";
import { Textures } from "./textures";
import { Units } from "./units";

/** Bottom to top. */
export interface Layers {
  ground: Container;
  groundFx: Container;
  /** Over the ground only: units stay lit, and standing scenery is tinted instead. */
  fog: Container;
  shadows: Container;
  /** Above every shadow, so none covers a team ring. */
  rings: Container;
  /** Sorted by foot y. */
  units: Container;
  foreFx: Container;
  debug: Container;
}

export interface StageInput {
  sample: WorldSample;
  /** The whole replay: occluder fades look a moment back. */
  frames: MobaFrame[];
  events: MobaEvent[];
  time: number;
  camera: CameraView;
  mode: "full" | "camera";
  fog: "off" | "blue" | "red";
  navDebug: boolean;
  /** Champions breathe while the replay runs. */
  playing: boolean;
}

export interface Stage {
  /** Returns what it drew of the units, for the HUD plates; null once the context is lost. */
  render(input: StageInput): Shown | null;
  resize(w: number, h: number, dpr: number): void;
  destroy(): void;
  /**
   * Set for good once the graphics context is gone; render is a no-op then and the
   * owner must build a new stage. (A context the browser restores comes back with
   * Pixi drawing black squares for loaded images, so it is not reused.)
   */
  readonly lost: boolean;
  /** Changes when the picture would differ for the same input (a texture arrived). */
  readonly revision: number;
  /** Pictures are still on their way, so the drawn frame lacks some. */
  readonly loading: boolean;
}

/** Design pixels (960 x 540 for the whole map) to CSS pixels; the HUD canvas uses the same numbers. */
export function viewTransform(w: number, h: number, mode: "full" | "camera", camera: CameraView) {
  if (mode === "camera") {
    const scale = (w * camera.zoom) / CAMERA_DESIGN;
    return { scale, offsetX: w / 2 - camera.x * scale, offsetY: h / 2 - camera.y * scale };
  }
  const scale = Math.min(w / CAMERA_DESIGN, h / CAMERA_DESIGN_H);
  return { scale, offsetX: (w - CAMERA_DESIGN * scale) / 2, offsetY: (h - CAMERA_DESIGN_H * scale) / 2 };
}

function swapTextures(node: Container, replaced: ReadonlyMap<Texture, Texture>): void {
  const holder = node as { texture?: Texture };
  const next = holder.texture && replaced.get(holder.texture);
  if (next) holder.texture = next;
  for (const child of node.children) swapTextures(child as Container, replaced);
}

/** Throws when WebGL is not available. Safe to destroy as soon as it resolves. */
export async function createStage(host: HTMLElement): Promise<Stage> {
  const app = new Application();
  await app.init({
    // WebGL only: the canvas fallback cannot mipmap or lose a context gracefully, so say so instead.
    preference: ["webgl"],
    width: 1,
    height: 1,
    antialias: true,
    autoStart: false,
    background: 0x081019,
  });
  const canvas = app.canvas;
  canvas.className = "moba-gl-canvas";
  host.appendChild(canvas);

  const world = new Container({ eventMode: "none" });
  const layers: Layers = {
    ground: new Container(),
    groundFx: new Container(),
    fog: new Container(),
    shadows: new Container({ sortableChildren: true }),
    rings: new Container({ sortableChildren: true }),
    units: new Container({ sortableChildren: true }),
    foreFx: new Container(),
    debug: new Container(),
  };
  // What lies on the ground is drawn in a square and foreshortened here, all at once.
  for (const flat of [layers.ground, layers.groundFx, layers.fog, layers.debug]) flat.scale.y = GROUND_SQUASH;
  world.addChild(...Object.values(layers));
  app.stage.addChild(world);

  const textures = new Textures();
  const gl = (app.renderer as WebGLRenderer).gl;
  const terrain = new Terrain(layers.ground, layers.debug, textures, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  const structures = new Structures(layers, textures);
  const units = new Units(layers, textures);
  const occluders = createOccluders(layers, textures);
  const effects = new Effects(layers, textures);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const lighting = createLighting(layers, textures);
  const fog = createFog(layers.fog);
  // Now, not on the first fogged frame, where it would cost that frame 16 ms.
  sightGrid();

  let lost = false;
  let width = 1;
  let height = 1;
  const onLost = () => {
    lost = true;
  };
  canvas.addEventListener("webglcontextlost", onLost);
  void textures.warm(
    (source) => app.renderer.texture.initSource(source),
    () => new Promise((next) => requestAnimationFrame(next)),
  );

  return {
    get lost() {
      return lost;
    },
    get revision() {
      return textures.revision;
    },
    get loading() {
      return textures.pending > 0;
    },
    render(input) {
      if (lost) return null;
      const { sample, frames, events, time, camera, mode, navDebug } = input;
      const team = input.fog === "off" ? null : input.fog;
      const view = viewTransform(width, height, mode, camera);
      world.scale.set(view.scale);
      world.position.set(view.offsetX, view.offsetY);
      terrain.update(navDebug);
      lighting.update(input);
      const shown = team ? fogged(frames, time, sample, team) : sample;
      const recent = recentFrames(frames, time, team ? seenBy(team) : undefined);
      const { sees, saw } = sightAt(frames, sample.frame, team);
      // First: the scenery reads its shade.
      fog.update(sample.frame, team);
      structures.update(shown, recent, events, time, mode, fog.shade, sees);
      units.update(shown, events, time, input.playing && !motion.matches, saw, { scale: view.scale, mode });
      occluders.update(recent, fog.shade);
      effects.update(events, time, shown, team, sees, motion.matches, saw);
      app.render();
      return shown;
    },
    resize(w, h, dpr) {
      width = w;
      height = h;
      app.renderer.resize(w, h, dpr);
      // Another screen or browser zoom: redraw the generated textures and move the sprites over.
      const replaced = textures.follow();
      if (!replaced.size) return;
      swapTextures(world, replaced);
      for (const old of replaced.keys()) old.destroy(true);
    },
    destroy() {
      // Before app.destroy, which drops the context on purpose.
      canvas.removeEventListener("webglcontextlost", onLost);
      occluders.destroy();
      lighting.destroy();
      fog.destroy();
      app.destroy({ removeView: true }, { children: true });
      textures.destroy();
    },
  };
}
