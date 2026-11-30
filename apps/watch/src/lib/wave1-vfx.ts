/**
 * Wave-1 authored skill VFX: ground + air strips sharing one clock
 * (per-effect `*-timing.json` under champions/<slug>/vfx/<effect>/).
 */
import type { Team } from "./types";

export interface Wave1LayerFrame {
  i: number;
  rect: [number, number, number, number];
  ms: number;
  hit: boolean;
}

export interface Wave1Layer {
  files: { blue: string; red: string };
  cell: [number, number];
  anchor: [number, number];
  frames: Wave1LayerFrame[];
  total_ms: number;
}

export interface Wave1StripDef {
  slug: string;
  champ: string;
  /** Paths relative to champions/<champ>/ */
  dir: string;
  ground?: Wave1Layer;
  air?: Wave1Layer;
  total_ms: number;
}

export interface SkillStripFx {
  id: string;
  champ: string;
  slug: string;
  team: Team;
  /** Follow this unit's feet when set; else use fixed tile. */
  followId: string | null;
  x: number;
  y: number;
  startedAt: number;
  endsAt: number;
}

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function parseLayer(raw: unknown, dir: string): Wave1Layer | undefined {
  const o = asRec(raw);
  if (!o) return undefined;
  const files = asRec(o.files);
  const blue = typeof files?.blue === "string" ? files.blue : null;
  const red = typeof files?.red === "string" ? files.red : null;
  if (!blue || !red) return undefined;
  const cellArr = Array.isArray(o.cell) ? o.cell : [16, 16];
  const cell: [number, number] = [
    Number(cellArr[0] ?? 16),
    Number(cellArr[1] ?? 16),
  ];
  const anchorArr = Array.isArray(o.anchor) ? o.anchor : [cell[0] / 2, cell[1] / 2];
  const anchor: [number, number] = [
    Number(anchorArr[0] ?? cell[0] / 2),
    Number(anchorArr[1] ?? cell[1] / 2),
  ];
  const framesRaw = Array.isArray(o.frames) ? o.frames : [];
  const frames: Wave1LayerFrame[] = [];
  for (const fr of framesRaw) {
    const f = asRec(fr);
    if (!f || !Array.isArray(f.rect) || f.rect.length < 4 || typeof f.ms !== "number") continue;
    frames.push({
      i: typeof f.i === "number" ? f.i : frames.length,
      rect: [
        Number(f.rect[0]),
        Number(f.rect[1]),
        Number(f.rect[2]),
        Number(f.rect[3]),
      ],
      ms: f.ms,
      hit: !!f.hit,
    });
  }
  if (!frames.length) return undefined;
  const total =
    typeof o.total_ms === "number"
      ? o.total_ms
      : frames.reduce((s, f) => s + f.ms, 0);
  return {
    files: {
      blue: `${dir}/${blue}`,
      red: `${dir}/${red}`,
    },
    cell,
    anchor,
    frames,
    total_ms: total,
  };
}

export function parseWave1Timing(
  champ: string,
  effectSlug: string,
  raw: unknown,
): Wave1StripDef | null {
  const o = asRec(raw);
  if (!o) return null;
  const dir = `vfx/${effectSlug}`;
  const layers = asRec(o.layers);
  const ground = parseLayer(layers?.ground, dir);
  const air = parseLayer(layers?.air, dir);
  if (!ground && !air) return null;
  const total_ms = Math.max(ground?.total_ms ?? 0, air?.total_ms ?? 0);
  return { slug: effectSlug, champ, dir, ground, air, total_ms };
}

/** Frame index for elapsed ms on a layer (hold last). */
export function wave1FrameAt(layer: Wave1Layer, elapsedMs: number): number {
  let t = 0;
  for (let i = 0; i < layer.frames.length; i++) {
    t += layer.frames[i]!.ms;
    if (elapsedMs < t) return i;
  }
  return Math.max(0, layer.frames.length - 1);
}

/** Recipe groundFx keys that map 1:1 to vfx/<slug>/ folders. */
export const WAVE1_STRIP_KEYS: Record<string, string[]> = {
  vashti: [
    "vashti-riptide-spin",
    "vashti-surge",
    "vashti-floodgate",
    "vashti-floodgate-collapse",
    "vashti-undertow",
    "vashti-undertow-pit",
  ],
  ivo: [
    "ivo-double-cut",
    "ivo-feint-step",
    "ivo-feint-slow",
    "ivo-turncoat",
    "ivo-turncoat-target",
    "ivo-turncoat-ribbon",
    "ivo-turncoat-root",
    "ivo-two-faces",
  ],
  mott: ["mott-pounce", "mott-rake", "mott-lights-out"],
  pell: ["pell-skip-shot", "pell-brace", "pell-lockstep-barrage"],
  hobb: ["hobb-pitchfork-toss", "hobb-straw-double", "hobb-reaping-ring"],
  wenna: [
    "wenna-thornlash",
    "wenna-thornlash-root",
    "wenna-thornlash-slow",
    "wenna-hedge-ward",
    "wenna-bramble-sanctuary",
    "wenna-hedgegrowth",
  ],
};
