import { Sprite } from "pixi.js";
import type { MobaChampionFrame, MobaFrame, MobaMinionFrame } from "@sim/moba/index";
import { MAP_SOURCE, type Pt } from "@sim/moba/map/source";
import { ART_PX, ART_RISE, ART_WIDE, CAMERA_PX, CAMERA_PY } from "../cameraRig";
import { frameIndexAt } from "../model";
import pines from "../assets/moba/hd/terrain/pines.json";
import type { Shade } from "./fog";
import type { Layers } from "./stage";
import { CHAMP_RING, groundMark, hdUrl, placeMark, UNIT_HEIGHT, type Textures } from "./textures";

const PX = CAMERA_PX;
const FADED = 0.45;
/** A cover change with no walk behind it (death, respawn, blink) is spread over this long. */
const FADE_S = 0.3;
/** Half-width and height of a champion's body, world units. */
const BODY_HALF = UNIT_HEIGHT.champion * 0.196;
const BODY_TALL = UNIT_HEIGHT.champion * 0.826;

/** Something standing up from the ground: its foot (world), and the half-width and height it hides (art units). */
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
    // The ground between the two feet in art units, so that it compares with the art.
    const behind = (o.y - u.y) / ART_RISE;
    if (behind <= 0) continue;
    const aside = (u.x - o.x) / ART_WIDE;
    const wide = Math.min(o.halfW, aside + BODY_HALF) - Math.max(-o.halfW, aside - BODY_HALF);
    const tall = Math.min(o.top - behind, BODY_TALL);
    cover = Math.max(cover, ramp(wide / (BODY_HALF * (4 / 3))) * ramp(tall / 0.7) * ramp(behind / 0.15));
  }
  return 1 - (1 - FADED) * cover;
}

/** The champions on screen during the last FADE_S seconds, with each frame's share of that time. */
export type Recent = Array<{ share: number; champions: Body[] }>;

/** The frames of the `span` seconds up to `time`, newest first, with each one's share of that time. */
export function frameWindow(frames: MobaFrame[], time: number, span: number): Array<{ share: number; frame: MobaFrame }> {
  const from = time - span;
  const out: Array<{ share: number; frame: MobaFrame }> = [];
  let end = time;
  for (let i = frameIndexAt(frames, time); end > from; i--) {
    const frame = frames[i]!;
    // The first frame also stands for the time before it.
    const start = i === 0 ? from : Math.max(from, frame.t);
    // A sliver left by rounding would draw a unit at next to no opacity.
    if (end - start > 1e-9) out.push({ share: (end - start) / span, frame });
    end = start;
  }
  return out;
}

/**
 * Read from the recorded frames, not from what was drawn last, so a seek paints the same picture.
 * `keep` leaves out the champions a fogged view must not react to.
 */
export function recentFrames(frames: MobaFrame[], time: number, keep?: (frame: MobaFrame, c: MobaChampionFrame) => boolean): Recent {
  return frameWindow(frames, time, FADE_S).map(({ share, frame }) => ({
    share,
    champions: frame.champions.filter((c) => !keep || keep(frame, c)).map((c) => ({ unit: c, x: c.x, y: c.y })),
  }));
}

/** occluderAlpha averaged over `recent`, so no change in cover snaps. */
export function fadedAlpha(o: Occluder, recent: Recent): number {
  let alpha = 0;
  for (const r of recent) alpha += r.share * occluderAlpha(o, r.champions);
  return alpha;
}

/** Something drawn in the units layer: where it stands (world) and half its width (art units). */
export interface Standing {
  x: number;
  y: number;
  halfW: number;
}

/** Grass whose foot is up to this far south of a unit still reaches the unit's ring. */
const RING_OVER_GRASS = 1.5 * ART_RISE;
/** Whatever stands closer than this south of a unit does not lower its ring. */
const RING_MIN = 0.6 * ART_RISE;

/**
 * Depth of the ring a unit keeps in a brush: over all the grass that reaches it, but under anything
 * standing RING_MIN or more further south (grass in front of that may then cover part of the ring).
 * Anything closer only has its legs behind the ring, and is ignored: lowering the ring for it would
 * not uncover it, and two units level with each other would make the ring blink.
 */
export function brushRingDepth(x: number, y: number, standing: readonly Standing[]): number {
  let z = y + RING_OVER_GRASS;
  for (const o of standing) {
    if (o.y >= y + RING_MIN && Math.abs(o.x - x) < (CHAMP_RING + o.halfW) * ART_WIDE) z = Math.min(z, o.y - 1e-3);
  }
  return z;
}

/** Pines cut from the painted map: square sprites with the trunk base at `foot` of their height. */
const PINES = Object.entries(pines);
/** The most any pine hides. */
export const TREE = {
  halfW: Math.max(...PINES.map(([, p]) => p.halfW)),
  top: Math.max(...PINES.map(([, p]) => p.top)),
};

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

/** A pine's shadow half-width as a share of the half-width its crown hides. */
const TREE_SHADOW = 0.85;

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
    for (let row = 0, y = Math.min(...ys) + 0.3; y < Math.max(...ys) + 0.45 * ART_RISE; row++, y += 0.45) {
      for (let x = Math.min(...xs) + 0.25 + (row % 2) * 0.3; x < Math.max(...xs); x += 0.6) {
        // The southern fringe reaches just past the outline, so a unit at its edge is in the grass too.
        if (inside(x, y, points) || inside(x, y - 0.4 * ART_RISE, points)) clumps.push({ x, y });
      }
    }
    return clumps;
  });
}

/** How a prop painting sits in the world (units; `foot` is a share of its height). */
interface Art extends Omit<Occluder, "x" | "y"> {
  box: number;
  foot: number;
}

interface Prop extends Occluder {
  sprite: Sprite;
  /** Pines only: grass lies flat enough to need none. */
  shadow?: Sprite;
  url: string | undefined;
  box: number;
  tint: number;
}

/** Trees and tall grass, sorted with the units by foot y. */
export function createOccluders(layers: Layers, textures: Textures) {
  const prop = (p: Pt, art: Art, key: string, tint: number, flip: boolean): Prop => {
    const sprite = new Sprite({ x: p.x * PX, y: p.y * CAMERA_PY, anchor: { x: 0.5, y: art.foot }, tint, zIndex: p.y, visible: false });
    // setSize keeps the sign, so a mirrored copy stays mirrored.
    if (flip) sprite.scale.x = -1;
    layers.units.addChild(sprite);
    return { sprite, url: hdUrl(key), tint, box: art.box, x: p.x, y: p.y, halfW: art.halfW, top: art.top };
  };
  const props = [
    // Three pines, every other one mirrored, tinted like the map they were cut from.
    ...TREE_PROPS.map((p, i) => {
      const [name, fit] = PINES[i % PINES.length]!;
      const shadow = groundMark(layers.shadows, textures.shadow);
      shadow.visible = false;
      return { ...prop(p, fit, `terrain/${name}.png`, 0xededed, i % 2 === 1), shadow };
    }),
    ...brushClumps().map((p, i) => prop(p, GRASS, GRASS_ART[i % GRASS_ART.length]!, 0xbcdcb4, i % 2 === 1)),
  ];

  return {
    update(recent: Recent, shade: Shade): void {
      for (const p of props) {
        if (!p.sprite.visible) {
          const texture = textures.image(p.url);
          if (!texture) continue;
          p.sprite.texture = texture;
          p.sprite.setSize(p.box * ART_PX, p.box * ART_PX);
          p.sprite.visible = true;
        }
        p.sprite.alpha = fadedAlpha(p, recent);
        p.sprite.tint = shade(p.tint, p.x, p.y);
        if (p.shadow) {
          // Placed every time, not once: its texture is replaced when the pixel ratio changes.
          placeMark(p.shadow, p.x, p.y, p.halfW * TREE_SHADOW);
          p.shadow.visible = true;
        }
      }
    },
    destroy(): void {
      for (const p of props) {
        p.sprite.destroy();
        p.shadow?.destroy();
      }
    },
  };
}
