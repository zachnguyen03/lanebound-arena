import { Application, Container, type WebGLRenderer } from "pixi.js";
import type { MobaEvent, MobaFrame } from "@sim/moba/index";
import { CAMERA_DESIGN, type CameraView } from "../cameraRig";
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
  shadows: Container;
  /** Above every shadow, so none covers a team ring. */
  rings: Container;
  /** Sorted by foot y. */
  units: Container;
  foreFx: Container;
  fog: Container;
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
}

export interface Stage {
  render(input: StageInput): void;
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
}

/** Design pixels (960 across the map) to CSS pixels; the HUD canvas uses the same numbers. */
export function viewTransform(w: number, h: number, mode: "full" | "camera", camera: CameraView) {
  if (mode === "camera") {
    const scale = (w * camera.zoom) / CAMERA_DESIGN;
    return { scale, offsetX: w / 2 - camera.x * scale, offsetY: h / 2 - camera.y * scale };
  }
  const scale = Math.min(w, h) / CAMERA_DESIGN;
  return { scale, offsetX: (w - CAMERA_DESIGN * scale) / 2, offsetY: (h - CAMERA_DESIGN * scale) / 2 };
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
    shadows: new Container({ sortableChildren: true }),
    rings: new Container({ sortableChildren: true }),
    units: new Container({ sortableChildren: true }),
    foreFx: new Container(),
    fog: new Container(),
    debug: new Container(),
  };
  world.addChild(...Object.values(layers));
  app.stage.addChild(world);

  const textures = new Textures();
  const gl = (app.renderer as WebGLRenderer).gl;
  const terrain = new Terrain(layers.ground, layers.debug, textures, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  const structures = new Structures(layers, textures);
  const units = new Units(layers, textures);
  const occluders = createOccluders(layers, textures);
  const lighting = createLighting(layers, textures);

  let lost = false;
  let width = 1;
  let height = 1;
  const onLost = () => {
    lost = true;
  };
  canvas.addEventListener("webglcontextlost", onLost);

  return {
    get lost() {
      return lost;
    },
    get revision() {
      return textures.revision;
    },
    render(input) {
      if (lost) return;
      const { sample, frames, events, time, camera, mode, navDebug } = input;
      const view = viewTransform(width, height, mode, camera);
      world.scale.set(view.scale);
      world.position.set(view.offsetX, view.offsetY);
      terrain.update(navDebug);
      lighting.update(input);
      const recent = recentFrames(frames, time);
      structures.update(sample, recent, events, time, mode);
      units.update(sample, events, time);
      occluders.update(recent);
      app.render();
    },
    resize(w, h, dpr) {
      width = w;
      height = h;
      app.renderer.resize(w, h, dpr);
    },
    destroy() {
      // Before app.destroy, which drops the context on purpose.
      canvas.removeEventListener("webglcontextlost", onLost);
      occluders.destroy();
      lighting.destroy();
      app.destroy({ removeView: true }, { children: true });
      textures.destroy();
    },
  };
}
