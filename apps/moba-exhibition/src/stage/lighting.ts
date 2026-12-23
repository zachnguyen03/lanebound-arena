import { Sprite } from "pixi.js";
import { MAP_SOURCE, type Pt } from "@sim/moba/map/source";
import { ART_PX, ART_RISE, CAMERA_PX, GROUND_SQUASH } from "../cameraRig";
import { inside } from "./occluders";
import type { Layers, StageInput } from "./stage";
import type { Textures } from "./textures";
import { TEAM_TINT } from "./units";

const PX = CAMERA_PX;
const FLAME = 0xff9c42;
const WATER = 0x9fe6ff;

/** Fixed spots of open water: inside the river, clear of its banks, rocks and the bridge. */
function waterSpots(): Pt[] {
  const spots: Pt[] = [];
  const open = (x: number, y: number) => inside(x, y, MAP_SOURCE.river) && !MAP_SOURCE.walls.some((w) => inside(x, y, w.points));
  // The objective pits reach into the river outline but are paved.
  const paved = (x: number, y: number) => MAP_SOURCE.camps.some((c) => Math.hypot(x - c.x, y - c.y) < 3.5);
  for (let row = 0, y = 14; y < 52; row++, y += 1.6) {
    for (let x = 12 + (row % 2) * 1.1; x < 52; x += 2.2) {
      // The mid lane (x + y = 64) crosses the river on the bridge.
      if (Math.abs(x + y - 64) < 5.5 || paved(x, y)) continue;
      if (open(x, y) && open(x - 0.8, y - 0.8) && open(x + 0.8, y + 0.8) && open(x - 0.5, y + 0.5) && open(x + 0.5, y - 0.5)) {
        spots.push({ x, y });
      }
    }
  }
  return spots;
}

/** Torch flicker, river shimmer and base glows: added light, all a function of replay time. */
export function createLighting(layers: Layers, textures: Textures) {
  const light = (x: number, y: number, width: number, height: number, tint: number): Sprite => {
    const sprite = new Sprite({ texture: textures.glow, anchor: 0.5, x: x * PX, y: y * PX, tint, blendMode: "add" });
    sprite.setSize(width * PX, height * PX);
    return layers.groundFx.addChild(sprite);
  };

  /** A flame stands up out of the squashed ground layer, so it takes art proportions and lift. */
  const flame = (x: number, y: number): Sprite => {
    const sprite = light(x, y - 0.15 * ART_RISE, 1, 1.2, FLAME);
    sprite.setSize(ART_PX, (1.2 * ART_PX) / GROUND_SQUASH);
    return sprite;
  };

  const bases = (["blue", "red"] as const).map((team) => {
    const n = MAP_SOURCE.nexus[team];
    return light(n.x, n.y, 15, 11, TEAM_TINT[team]);
  });
  const torches = MAP_SOURCE.torches.map((t) => ({ halo: light(t.x, t.y, 3.6, 3, FLAME), core: flame(t.x, t.y) }));
  const water = waterSpots().map((p) => {
    const glint = light(p.x, p.y, 1.8, 0.3, WATER);
    // The river runs from the north-west to the south-east corner.
    glint.rotation = Math.PI / 4;
    return { glint, ...p };
  });

  return {
    update({ time }: StageInput): void {
      for (let i = 0; i < torches.length; i++) {
        // The golden angle keeps neighbouring torches out of step.
        const p = i * 2.4;
        const flicker = 0.6 * Math.sin(time * 7.3 + p) + 0.4 * Math.sin(time * 12.9 + p * 1.7);
        torches[i]!.halo.alpha = 0.2 + 0.05 * flicker;
        torches[i]!.core.alpha = 0.34 + 0.13 * flicker;
      }
      for (let i = 0; i < water.length; i++) {
        const w = water[i]!;
        // Each glint fades in, drifts downstream and fades out; it jumps back while unseen.
        const u = (time * 0.19 + i * 0.618) % 1;
        const drift = (u - 0.5) * 1.1;
        w.glint.position.set((w.x + drift) * PX, (w.y + drift) * PX);
        w.glint.alpha = 0.32 * Math.sin(u * Math.PI) ** 2;
      }
      for (let i = 0; i < bases.length; i++) bases[i]!.alpha = 0.24 + 0.05 * Math.sin(time * 1.1 + i * Math.PI);
    },
    destroy(): void {
      for (const sprite of [...bases, ...torches.flatMap((t) => [t.halo, t.core]), ...water.map((w) => w.glint)]) sprite.destroy();
    },
  };
}
