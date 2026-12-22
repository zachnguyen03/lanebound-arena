import { Sprite } from "pixi.js";
import type { MobaChampionFrame, MobaMinionFrame } from "@sim/moba/index";
import { MAP_SOURCE, type Pt } from "@sim/moba/map/source";
import { CAMERA_PX } from "../cameraRig";
import { mobaArtUrl } from "../moba-assets";
import type { Layers, StageInput } from "./stage";
import type { Textures } from "./textures";

const PX = CAMERA_PX;
const FADED = 0.45;
/** Half-width and height of a champion's body, world units. */
const BODY_HALF = 0.45;
const BODY_TALL = 1.9;

/** Something standing up from the ground: its foot, and the half-width and height it hides. */
export interface Occluder {
  x: number;
  y: number;
  halfW: number;
  top: number;
}

interface Body {
  unit: MobaChampionFrame | MobaMinionFrame;
  x: number;
  y: number;
}

const ramp = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * Opacity of an occluder: 45% while it covers a living champion's body. Eased over
 * distance, not time, so a seek lands on the final state.
 */
export function occluderAlpha(o: Occluder, units: readonly Body[]): number {
  let cover = 0;
  for (const u of units) {
    if (!("champ" in u.unit) || !u.unit.alive) continue;
    const behind = o.y - u.y;
    if (behind <= 0) continue;
    const wide = Math.min(o.x + o.halfW, u.x + BODY_HALF) - Math.max(o.x - o.halfW, u.x - BODY_HALF);
    const tall = u.y - Math.max(o.y - o.top, u.y - BODY_TALL);
    cover = Math.max(cover, ramp(wide / 0.6) * ramp(tall / 0.7) * ramp(behind / 0.15));
  }
  return 1 - (1 - FADED) * cover;
}

/** canopy-tree.png: a 3.6 unit square with the trunk base at `foot` of its height. */
export const TREE = { box: 3.6, foot: 455 / 512, halfW: 1.6, top: 2.75 };

/**
 * Trunk bases: inside walls, just south of their north edge, so each crown rises
 * over the path behind. Placed where the painting has trees, 14 per half.
 */
export const TREE_PROPS: readonly Pt[] = [
  // Red half (north-east of the river diagonal).
  [20.2, 16.1], [22.8, 9.3], [39, 10.1], [30.3, 13.5], [40, 17.6], [48.8, 23.6], [53.6, 25],
  [40.5, 28.4], [51, 44.3], [54, 47.7], [35.5, 16.1], [51, 37], [15.5, 10.4], [23.5, 17.5],
  // Blue half.
  [10, 15.1], [9.8, 24.3], [9.4, 33.6], [18.4, 41], [23.3, 33.2], [25, 49.9], [35.8, 44.7],
  [30.5, 54], [43.5, 55.5], [48.5, 51.8], [39, 50.4], [28, 45.8], [18, 26.1], [42.5, 51.7],
].map(([x, y]) => ({ x: x!, y: y! }));

/** A grass clump: a square of this edge, its ground line at `foot`, standing about a unit tall. */
const GRASS = { box: 1.7, foot: 215 / 256, halfW: 0.7, top: 1.15 };
const GRASS_ART = ["terrain/brush-2.png", "terrain/brush-2.png", "terrain/brush-0.png"];

export function inside(x: number, y: number, poly: readonly Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) hit = !hit;
  }
  return hit;
}

/** Staggered rows close enough that a unit anywhere in a brush has grass across its legs. */
function brushClumps(): Pt[] {
  return MAP_SOURCE.brush.flatMap(({ points }) => {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const clumps: Pt[] = [];
    for (let row = 0, y = Math.min(...ys) + 0.3; y < Math.max(...ys) + 0.45; row++, y += 0.45) {
      for (let x = Math.min(...xs) + 0.25 + (row % 2) * 0.3; x < Math.max(...xs); x += 0.6) {
        // The southern fringe reaches just past the outline, so a unit at its edge is in the grass too.
        if (inside(x, y, points) || inside(x, y - 0.4, points)) clumps.push({ x, y });
      }
    }
    return clumps;
  });
}

interface Prop extends Occluder {
  sprite: Sprite;
  url: string | undefined;
  box: number;
}

/** Trees and tall grass, sorted with the units by foot y. */
export function createOccluders(layers: Layers, textures: Textures) {
  const prop = (p: Pt, art: typeof TREE, key: string, tint: number, flip: boolean): Prop => {
    const sprite = new Sprite({ x: p.x * PX, y: p.y * PX, anchor: { x: 0.5, y: art.foot }, tint, zIndex: p.y, visible: false });
    // setSize keeps the sign, so a mirrored copy stays mirrored.
    if (flip) sprite.scale.x = -1;
    layers.units.addChild(sprite);
    return { sprite, url: mobaArtUrl(key), box: art.box, x: p.x, y: p.y, halfW: art.halfW, top: art.top };
  };
  const props = [
    // Darkened toward the painted conifers.
    ...TREE_PROPS.map((p, i) => prop(p, TREE, "terrain/canopy-tree.png", 0xc8d7d7, i % 2 === 1)),
    ...brushClumps().map((p, i) => prop(p, GRASS, GRASS_ART[i % GRASS_ART.length]!, 0xbcdcb4, i % 2 === 1)),
  ];

  return {
    update({ sample }: StageInput): void {
      for (const p of props) {
        if (!p.sprite.visible) {
          const texture = textures.image(p.url);
          if (!texture) continue;
          p.sprite.texture = texture;
          p.sprite.setSize(p.box * PX, p.box * PX);
          p.sprite.visible = true;
        }
        p.sprite.alpha = occluderAlpha(p, sample.champions);
      }
    },
    destroy(): void {
      for (const p of props) p.sprite.destroy();
    },
  };
}
