/**
 * The traced map: the one source for navigation, vision and drawing.
 *
 * sanctum.json is written by apps/moba-exhibition/scripts/trace_map.py. It stores
 * only the blue half of the gameplay points (and one of each brush pair); red is
 * derived here, so fairness holds by construction. Walls are stored in full
 * because they follow the painted art, which is not exactly symmetric.
 */
import type { Lane, MobaTeam } from "../types.js";
import tiled from "./sanctum.json";

export interface Pt {
  x: number;
  y: number;
}

export interface MapSource {
  width: 64;
  height: 64;
  fountains: Record<MobaTeam, Pt>;
  nexus: Record<MobaTeam, Pt>;
  /** Polylines from the blue nexus to the red nexus. */
  lanes: Record<Lane, Pt[]>;
  /** s is lane progress, 0 at the blue nexus and 1 at the red nexus. */
  towers: Array<{ team: MobaTeam; lane: Lane; tier: "outer" | "inner"; s: number }>;
  inhibitors: Array<{ team: MobaTeam; lane: Lane; s: number }>;
  camps: Array<{ id: string; x: number; y: number }>;
  walls: Array<{ id: string; points: Pt[] }>;
  brush: Array<{ id: string; points: Pt[] }>;
  river: Pt[];
  torches: Pt[];
}

/** Swaps blue and red across the diagonal; lanes keep their identity. */
export function mirrorPoint(p: Pt): Pt {
  return { x: p.y, y: p.x };
}

interface TiledObject {
  name: string;
  type: string;
  x: number;
  y: number;
  rotation: number;
  polygon?: Pt[];
  polyline?: Pt[];
  properties?: Array<{ name: string; value: string | number }>;
}

const layers = tiled.layers as Array<{ name: string; objects?: TiledObject[] }>;
function layer(name: string): TiledObject[] {
  const objects = layers.find((l) => l.name === name)!.objects!;
  // Tiled stores rotation beside the outline; ignoring it would move walls off what the editor shows.
  const turned = objects.find((o) => o.rotation !== 0);
  if (turned) throw new Error(`sanctum.json: ${name} object "${turned.name}" is rotated; set its rotation to 0`);
  return objects;
}

const world = (x: number, y: number): Pt => ({ x: x / tiled.tilewidth, y: y / tiled.tileheight });
const at = (o: TiledObject): Pt => world(o.x, o.y);
const outline = (o: TiledObject): Pt[] => (o.polygon ?? o.polyline)!.map((p) => world(o.x + p.x, o.y + p.y));
const prop = <T extends string | number>(o: TiledObject, name: string): T | undefined =>
  o.properties?.find((p) => p.name === name)?.value as T | undefined;

const gameplay = layer("gameplay");
const ofType = (type: string): TiledObject[] => gameplay.filter((o) => o.type === type);
const both = (p: Pt): Record<MobaTeam, Pt> => ({ blue: p, red: mirrorPoint(p) });

function lane(name: Lane): Pt[] {
  const half = outline(ofType("lane").find((o) => o.name === name)!);
  // The last blue point sits on the diagonal, so it is its own mirror.
  return [...half, ...half.slice(0, -1).reverse().map(mirrorPoint)];
}

const towers: MapSource["towers"] = ofType("tower").flatMap((o) => {
  const t = { lane: prop<Lane>(o, "lane")!, tier: prop<"outer" | "inner">(o, "tier")! };
  const s = prop<number>(o, "s")!;
  return [{ team: "blue" as const, ...t, s }, { team: "red" as const, ...t, s: 1 - s }];
});

const inhibitors: MapSource["inhibitors"] = ofType("inhibitor").flatMap((o) => {
  const l = prop<Lane>(o, "lane")!;
  const s = prop<number>(o, "s")!;
  return [{ team: "blue" as const, lane: l, s }, { team: "red" as const, lane: l, s: 1 - s }];
});

const camps: MapSource["camps"] = ofType("camp").flatMap((o) => {
  const mirrorId = prop<string>(o, "mirrorId");
  const blue = { id: o.name, ...at(o) };
  return mirrorId ? [blue, { id: mirrorId, ...mirrorPoint(blue) }] : [blue];
});

export const MAP_SOURCE: MapSource = {
  width: 64,
  height: 64,
  fountains: both(at(ofType("fountain")[0]!)),
  nexus: both(at(ofType("nexus")[0]!)),
  lanes: { top: lane("top"), mid: lane("mid"), bot: lane("bot") },
  towers,
  inhibitors,
  camps,
  walls: layer("walls").map((o) => ({ id: o.name, points: outline(o) })),
  brush: layer("brush").flatMap((o) => {
    const points = outline(o);
    return [
      { id: `${o.name}:a`, points },
      { id: `${o.name}:b`, points: points.map(mirrorPoint) },
    ];
  }),
  river: outline(layer("river")[0]!),
  torches: layer("torches").map(at),
};
