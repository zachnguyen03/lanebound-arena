/**
 * Authored skill VFX strips: ground + air (+ optional extra air layers)
 * sharing one clock (per-effect `*-timing.json` under champions/<slug>/vfx/<effect>/).
 * Wave-1 and wave-2 champions both load through this parser.
 */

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
  /** Seamless loop layer (every authored frame is flagged `loop: true`). */
  loop?: boolean;
}

export type Wave1AirVariant = "air" | "airOne" | "airS1" | "airS2";

export interface Wave1StripDef {
  slug: string;
  champ: string;
  /** Paths relative to champions/<champ>/ */
  dir: string;
  ground?: Wave1Layer;
  air?: Wave1Layer;
  /** Tarq Grapple-Sure: 1 pip remaining. */
  airOne?: Wave1Layer;
  /** Teodric Rust: 1 stack. */
  airS1?: Wave1Layer;
  /** Teodric Rust: 2 stacks. */
  airS2?: Wave1Layer;
  total_ms: number;
  /** Multi-hit / pulse times from timing JSON (ms from cast). */
  hit_ms?: number[];
  /** Inclusive live tick window [start, endInclusive]. */
  live_ticks?: [number, number];
  /** Gone-at timestamp (ms); when set, preferred strip lifetime. */
  end_ms?: number;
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
  const loop =
    framesRaw.length > 0 && framesRaw.every((fr) => asRec(fr)?.loop === true);
  return {
    files: {
      blue: `${dir}/${blue}`,
      red: `${dir}/${red}`,
    },
    cell,
    anchor,
    frames,
    total_ms: total,
    ...(loop ? { loop: true } : {}),
  };
}

function parseHitMs(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out = raw.map((n) => Number(n)).filter((n) => Number.isFinite(n));
  return out.length ? out : undefined;
}

function parseLiveTicks(raw: unknown): [number, number] | undefined {
  if (!Array.isArray(raw) || raw.length < 2) return undefined;
  const a = Number(raw[0]);
  const b = Number(raw[1]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  return [a, b];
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
  const airOne = parseLayer(layers?.["air-one"], dir);
  const airS1 = parseLayer(layers?.["air-s1"], dir);
  const airS2 = parseLayer(layers?.["air-s2"], dir);
  if (!ground && !air && !airOne && !airS1 && !airS2) return null;

  const mechanics = asRec(o.mechanics);
  const hit_ms = parseHitMs(o.hit_ms) ?? parseHitMs(mechanics?.hit_ms);
  const live_ticks =
    parseLiveTicks(o.live_ticks) ?? parseLiveTicks(mechanics?.live_ticks);
  const end_ms_raw = o.end_ms ?? mechanics?.end_ms;
  const end_ms = typeof end_ms_raw === "number" ? end_ms_raw : undefined;

  const layerMax = Math.max(
    ground?.total_ms ?? 0,
    air?.total_ms ?? 0,
    airOne?.total_ms ?? 0,
    airS1?.total_ms ?? 0,
    airS2?.total_ms ?? 0,
  );
  const total_ms = Math.max(layerMax, end_ms ?? 0);

  return {
    slug: effectSlug,
    champ,
    dir,
    ground,
    air,
    airOne,
    airS1,
    airS2,
    total_ms,
    hit_ms,
    live_ticks,
    end_ms,
  };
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

/** First authored hit time (ms), or null when the strip has no hit flag / hit_ms. */
export function wave1FirstHitMs(def: Wave1StripDef): number | null {
  if (def.hit_ms?.length) return def.hit_ms[0]!;
  for (const layer of [def.ground, def.air, def.airOne, def.airS1, def.airS2]) {
    if (!layer) continue;
    let t = 0;
    for (const fr of layer.frames) {
      if (fr.hit) return t;
      t += fr.ms;
    }
  }
  return null;
}

/** Pick the air layer for Rust stacks / Grapple-Sure pips. */
export function wave1AirLayer(
  def: Wave1StripDef,
  variant: Wave1AirVariant = "air",
): Wave1Layer | undefined {
  switch (variant) {
    case "airOne":
      return def.airOne ?? def.air;
    case "airS1":
      return def.airS1 ?? def.air;
    case "airS2":
      return def.airS2 ?? def.air;
    default:
      return def.air;
  }
}

/** Collect relative image paths for a strip def (1× + implied 2×). */
export function wave1StripImagePaths(def: Wave1StripDef): string[] {
  const layers = [def.ground, def.air, def.airOne, def.airS1, def.airS2];
  const paths: string[] = [];
  for (const L of layers) {
    if (!L) continue;
    paths.push(L.files.blue, L.files.red);
  }
  const extras = paths
    .map((p) => p.replace("-1x.png", "-2x.png"))
    .filter((p) => p.includes("-2x.png") && !paths.includes(p));
  return [...paths, ...extras];
}

/** Recipe groundFx keys that map 1:1 to vfx/<slug>/ folders. */
export const WAVE1_STRIP_KEYS: Record<string, string[]> = {
  sedge: ["sedge-lantern-sweep"],
  vashti: [
    "vashti-flooded-current",
    "vashti-floodgate",
    "vashti-floodgate-collapse",
    "vashti-riptide-ring",
    "vashti-riptide-spin",
    "vashti-surge",
    "vashti-tidal-wave",
    "vashti-tide-pool",
    "vashti-undertow",
    "vashti-undertow-pit",
    "vashti-undertow-tide",
    "vashti-wavecrest",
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
  pell: [
    "pell-barrage-break",
    "pell-brace",
    "pell-lock-key",
    "pell-lock-mark",
    "pell-lockstep-barrage",
    "pell-ricochet-gallery",
    "pell-rhythm",
    "pell-skip-shot",
    "pell-skip-shot-ricochet",
  ],
  hobb: ["hobb-pitchfork-toss", "hobb-straw-double", "hobb-reaping-ring"],
  wenna: [
    "wenna-thornlash",
    "wenna-thornlash-root",
    "wenna-thornlash-slow",
    "wenna-hedge-ward",
    "wenna-bramble-sanctuary",
    "wenna-hedgegrowth",
  ],
  ysol: [
    "ysol-great-vow",
    "ysol-inner-peace",
    "ysol-karmic-debt",
    "ysol-kiln-bell",
  ],
  // Wave 2
  ostra: [
    "ostra-breakwater",
    "ostra-breakwater-splash",
    "ostra-guard-shell",
    "ostra-knockback",
    "ostra-seawall",
    "ostra-seawall-block",
    "ostra-shoal-shove",
    "ostra-slow",
    "ostra-stand-guard",
    "ostra-taunt",
  ],
  garrow: [
    "garrow-anchor-drop",
    "garrow-ballast",
    "garrow-breach",
    "garrow-breach-arrival",
    "garrow-haste",
    "garrow-knock-aside",
    "garrow-mooring-swing",
    "garrow-slow",
    "garrow-zinc-shell",
  ],
  tarq: [
    "tarq-auto",
    "tarq-free-fall",
    "tarq-free-fall-leap",
    "tarq-grapple-sure",
    "tarq-hook-bolt",
    "tarq-rope-swing",
  ],
  corvan: [
    "corvan-chain-loop",
    "corvan-chain-sweep",
    "corvan-gallows-chain",
    "corvan-gallows-hook",
    "corvan-gallows-tether",
    "corvan-links",
    "corvan-root",
    "corvan-slip-chain",
    "corvan-slow",
  ],
  quill: [
    "quill-blind",
    "quill-fold",
    "quill-fold-cut",
    "quill-ink-cloud",
    "quill-paper-step",
    "quill-phased",
    "quill-thousand-folds",
  ],
  yarrow: [
    "yarrow-auto",
    "yarrow-gleaning",
    "yarrow-harvest-moon",
    "yarrow-harvest-moon-warded",
    "yarrow-hedge-hop",
    "yarrow-hop-ready",
    "yarrow-moon-splash",
    "yarrow-sheaf-volley",
  ],
  teodric: [
    "teodric-corrode",
    "teodric-corrode-wave",
    "teodric-disarm",
    "teodric-oath-shell",
    "teodric-oath-thorns",
    "teodric-oathguard",
    "teodric-rust",
    "teodric-rust-bite",
    "teodric-rust-shatter",
  ],
  tavi: [
    "tavi-auto",
    "tavi-brine-lash",
    "tavi-caged",
    "tavi-field-crumble",
    "tavi-salt-circle",
    "tavi-salt-ring",
    "tavi-slow",
    "tavi-tide-circle",
    "tavi-tide-sweep",
  ],
  ves: [
    "ves-auto",
    "ves-drift",
    "ves-eye-of-the-gale",
    "ves-gust",
    "ves-haste",
    "ves-knockback",
    "ves-tailwind",
    "ves-updraft",
  ],
  fenwick: [
    "fenwick-auto",
    "fenwick-lantern-snap",
    "fenwick-lit",
    "fenwick-reed-burst",
    "fenwick-reed-curtain",
    "fenwick-reed-ring",
    "fenwick-slow",
    "fenwick-snap-flare",
  ],
};

/** Alias kept for call sites that want the wave-2 name. */
export const WAVE2_STRIP_KEYS = WAVE1_STRIP_KEYS;
