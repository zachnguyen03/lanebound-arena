import {
  collectAtlasFiles,
  normalizeChampAtlas,
  type ChampAtlas,
} from "./champ-atlas";
import { WATCH_CHAMP_SLUGS } from "./champ-assets";
import { loadUltArt, type UltArtSet } from "./ult-vfx";
import { loadVfxTuning } from "./vfx-tuning";
import { publicUrl } from "./public-url";
import { parseVfxBlock, type VfxEntry } from "./vfx-atlas";
import {
  parseWave1Timing,
  wave1StripImagePaths,
  WAVE1_STRIP_KEYS,
  type Wave1StripDef,
} from "./wave1-vfx";

export interface PillarDef {
  id: "NW" | "NE" | "SW" | "SE";
  rect: [number, number, number, number];
  blit_at_terrain_px: [number, number];
  sort_y_px: number;
}

export interface AtlasFrame {
  rect: [number, number, number, number];
  anchor: [number, number];
  place_terrain_px?: [number, number];
}

export interface WorldPropsAtlas {
  sheet: string;
  sprites: Record<string, AtlasFrame>;
  animations: Record<
    string,
    Record<
      string,
      {
        frames: Array<{
          rect: [number, number, number, number];
          anchor: [number, number];
        }>;
        ms?: number;
        n?: number;
        loop?: boolean;
      }
    >
  >;
  placements: {
    orb_pads: Array<{ tile: [number, number]; ground_px: [number, number] }>;
    buff_pads: Array<{ tile: [number, number]; ground_px: [number, number] }>;
    zone: { centre_px: [number, number]; radius_tiles: number };
  };
}

export interface TeamPortraits {
  /** 64px, integer 1×. Blue prefers the painted portrait when the pack has one. */
  blue?: HTMLImageElement;
  red?: HTMLImageElement;
  /** 24px authored size for the narrow rail. */
  compact?: HTMLImageElement;
}

export type SpriteSource = HTMLImageElement | HTMLCanvasElement;

/** Golden-straw / spectral sepia-amber tint applied to Hobb's clone decoy sprites. */
export const DECOY_CLONE_FILTER =
  "sepia(0.65) saturate(1.55) hue-rotate(-8deg) brightness(1.08)";
export const DECOY_CLONE_WASH = "rgba(248, 206, 92, 0.24)";

/**
 * Generates an offscreen tinted copy of a sprite sheet/image so Hobb's Straw Double
 * decoy renders as a golden-straw clone of Hobb himself.
 * Falls back gracefully to the original source in headless/Node environments.
 */
export function createTintedCloneCanvas(
  src: SpriteSource,
  opts: { pixelArt?: boolean; filter?: string; wash?: string } = {},
): SpriteSource {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return src;
  }
  const w = ("naturalWidth" in src ? src.naturalWidth : 0) || src.width;
  const h = ("naturalHeight" in src ? src.naturalHeight : 0) || src.height;
  if (!w || !h) return src;
  const canvas = document.createElement("canvas");
  if (!canvas || typeof canvas.getContext !== "function") return src;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return src;

  const pixelArt = opts.pixelArt !== false;
  ctx.imageSmoothingEnabled = !pixelArt;
  const filter = opts.filter ?? DECOY_CLONE_FILTER;
  if (filter && "filter" in ctx) {
    try {
      ctx.filter = filter;
    } catch {
      /* ignore unsupported filter in headless/mock contexts */
    }
  }
  ctx.drawImage(src, 0, 0, w, h);
  if ("filter" in ctx) {
    try {
      ctx.filter = "none";
    } catch {
      /* ignore */
    }
  }
  const wash = opts.wash ?? DECOY_CLONE_WASH;
  if (wash) {
    ctx.globalCompositeOperation = "source-atop";
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
  }
  return canvas;
}

const decoyCloneCache: {
  srcSheet?: SpriteSource;
  tintedSheet?: SpriteSource;
  srcMini?: SpriteSource;
  tintedMini?: SpriteSource;
  srcPose?: SpriteSource;
  tintedPose?: SpriteSource;
} = {};

/**
 * Wires the `"decoy"` unit to reuse Hobb's sprite sheet, atlas, 2.5D miniature,
 * and 4-pose strip with a golden-straw altered color tint.
 */
export function assignDecoyCloneAssets(pack: {
  bodySheets: Record<string, SpriteSource>;
  bodyAtlases: Record<string, ChampAtlas>;
  sheetScale: Record<string, number>;
  mini25d?: Record<string, SpriteSource>;
  mini25dPoses?: Record<string, SpriteSource>;
  portraits?: Record<string, TeamPortraits>;
}): boolean {
  const hobbSheet = pack.bodySheets.hobb;
  const hobbAtlas = pack.bodyAtlases.hobb;
  let assigned = false;
  if (hobbSheet && hobbAtlas) {
    if (decoyCloneCache.srcSheet !== hobbSheet || !decoyCloneCache.tintedSheet) {
      decoyCloneCache.srcSheet = hobbSheet;
      decoyCloneCache.tintedSheet = createTintedCloneCanvas(hobbSheet, { pixelArt: true });
    }
    pack.bodySheets.decoy = decoyCloneCache.tintedSheet;
    pack.bodyAtlases.decoy = hobbAtlas;
    pack.sheetScale.decoy = pack.sheetScale.hobb ?? 1;
    assigned = true;
  }
  if (pack.mini25d?.hobb) {
    const src = pack.mini25d.hobb;
    if (decoyCloneCache.srcMini !== src || !decoyCloneCache.tintedMini) {
      decoyCloneCache.srcMini = src;
      decoyCloneCache.tintedMini = createTintedCloneCanvas(src, { pixelArt: false });
    }
    pack.mini25d.decoy = decoyCloneCache.tintedMini;
    assigned = true;
  }
  if (pack.mini25dPoses?.hobb) {
    const src = pack.mini25dPoses.hobb;
    if (decoyCloneCache.srcPose !== src || !decoyCloneCache.tintedPose) {
      decoyCloneCache.srcPose = src;
      decoyCloneCache.tintedPose = createTintedCloneCanvas(src, { pixelArt: false });
    }
    pack.mini25dPoses.decoy = decoyCloneCache.tintedPose;
    assigned = true;
  }
  if (pack.portraits?.hobb) {
    pack.portraits.decoy = pack.portraits.hobb;
  }
  return assigned;
}

export interface WatchAssets {
  terrain: HTMLImageElement;
  /** Optional Option-B 2.5D sculpted basalt terrain (1056×580, smooth rendering). */
  hdTerrain?: HTMLImageElement | null;
  /** Optional Option-B 2.5D sculpted basalt pillar sprite (176×150 transparent). */
  hdPillar?: HTMLImageElement | null;
  /** Optional Option-B 2.5D champion miniature sprites (128×128 transparent, facing right). */
  mini25d?: Record<string, SpriteSource>;
  /** Optional 4-pose keyframe strips (512×128: [idle, windup, strike, cast]). */
  mini25dPoses?: Record<string, SpriteSource>;
  pillarsSheet: HTMLImageElement;
  propsSheet: HTMLImageElement;
  pillars: PillarDef[];
  worldProps: WorldPropsAtlas;
  /** Body sheets keyed by champ slug. */
  bodySheets: Record<string, SpriteSource>;
  bodyAtlases: Record<string, ChampAtlas>;
  /**
   * 2 when the loaded PNG is already a 2× sheet (the training dummy).
   * 1 for authored 18×24 champion cells. The playfield still blits at 2×.
   */
  sheetScale: Record<string, number>;
  portraits: Record<string, TeamPortraits>;
  /** Extra sheets (VFX, falcon, afterimages) keyed `${slug}/${relative}`. */
  artImages: Record<string, HTMLImageElement>;
  /** Parsed atlas `vfx` blocks keyed by champ slug. */
  vfxAtlases: Record<string, Record<string, VfxEntry>>;
  /** Wave-1 timing-driven skill strips keyed champ → effect slug. */
  wave1Strips: Record<string, Record<string, Wave1StripDef>>;
  /**
   * Status-row plates (16×18 @1×): lock / silence / +N / Ivo split-face.
   * Split-face uses authored `status-split-face.png` (served as `/status/plate-split.png`).
   */
  statusPlates: {
    stun: HTMLImageElement | null;
    silence: HTMLImageElement | null;
    plusN: HTMLImageElement | null;
    split: HTMLImageElement | null;
  };
  /** Signature ult strips + kill burst (public/ults). Optional in tests. */
  ults?: UltArtSet;
}

const BASE = publicUrl("arena-sandbox").replace(/\/$/, "");

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

const EXTRA_SLUGS = [
  "calder",
  "isra",
  "mirren",
  "torun",
  "vashti",
  "ivo",
  "mott",
  "pell",
  "hobb",
  "wenna",
  // Wave 2
  "ostra",
  "garrow",
  "tarq",
  "corvan",
  "quill",
  "yarrow",
  "teodric",
  "tavi",
  "ves",
  "fenwick",
] as const;

const MINI_25D_SLUGS = new Set([
  // Core 10 (complete)
  "brannoch",
  "rhedan",
  "tolle",
  "sedge",
  "ysol",
  "kerrig",
  "helvar",
  "huntress",
  "maelis",
  "saelo",
  // Wave 1 & 2 (all 20 complete — 30/30 full roster!)
  "calder",
  "corvan",
  "fenwick",
  "garrow",
  "hobb",
  "isra",
  "ivo",
  "mirren",
  "mott",
  "ostra",
  "pell",
  "quill",
  "tarq",
  "tavi",
  "teodric",
  "torun",
  "vashti",
  "ves",
  "wenna",
  "yarrow",
]);

/** Champions that ship an articulated 4-pose keyframe strip (`mini-25d-poses.png`). */
export const MINI_25D_POSE_SLUGS = new Set<string>([
  // Batch 1 & 2 (7)
  "brannoch",
  "pell",
  "huntress",
  "saelo",
  "isra",
  "ostra",
  "maelis",
  // Batch 3 (16 — 23/30 total!)
  "calder",
  "corvan",
  "fenwick",
  "garrow",
  "helvar",
  "hobb",
  "ivo",
  "kerrig",
  "mirren",
  "mott",
  "quill",
  "tarq",
  "tavi",
  "teodric",
  "torun",
  "vashti",
  // Batch 4 (7 — 30/30 total)
  "rhedan",
  "sedge",
  "tolle",
  "ves",
  "wenna",
  "yarrow",
  "ysol",
]);

function loadImageOptional(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img.width > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadWave1Strips(
  slug: string,
): Promise<{
  strips: Record<string, Wave1StripDef>;
  images: Record<string, HTMLImageElement>;
  atlasExtras: Record<string, VfxEntry>;
}> {
  const keys = WAVE1_STRIP_KEYS[slug] ?? [];
  const strips: Record<string, Wave1StripDef> = {};
  const images: Record<string, HTMLImageElement> = {};
  const atlasExtras: Record<string, VfxEntry> = {};
  await Promise.all(
    keys.map(async (effect) => {
      try {
        const res = await fetch(publicUrl(`/champions/${slug}/vfx/${effect}/${effect}-timing.json`));
        if (!res.ok) return;
        const def = parseWave1Timing(slug, effect, await res.json());
        if (!def) return;
        strips[effect] = def;
        const paths = wave1StripImagePaths(def);
        await Promise.all(
          paths.map(async (rel) => {
            const img = await loadImageOptional(publicUrl(`/champions/${slug}/${rel}`));
            if (img) images[`${slug}/${rel}`] = img;
          }),
        );
        // Auto / bolt projectiles: expose the air layer as an atlas vfx key
        // so drawProjectileSprite can resolve team files (flip for left travel).
        const air = def.air;
        if (air && (effect.endsWith("-auto") || !def.ground)) {
          atlasExtras[effect] = {
            files: [air.files.blue, air.files.red],
            cell: air.cell,
            anchor: air.anchor,
          };
        } else if (air && effect.includes("-hook-bolt")) {
          atlasExtras[effect] = {
            files: [air.files.blue, air.files.red],
            cell: air.cell,
            anchor: air.anchor,
          };
        }
      } catch {
        /* missing effect is fine */
      }
    }),
  );
  // Wenna root plate (status ground glyph).
  if (slug === "wenna") {
    const plate = await loadImageOptional(publicUrl(`/champions/wenna/vfx/root-plate.png`));
    if (plate) {
      images["wenna/vfx/root-plate.png"] = plate;
      atlasExtras["root-plate"] = { file: "vfx/root-plate.png" };
    }
  }
  return { strips, images, atlasExtras };
}

async function loadChampion(slug: string): Promise<{
  atlas: ChampAtlas;
  sheet: HTMLImageElement;
  portraits: TeamPortraits;
  mini25d: HTMLImageElement | null;
  artImages: Record<string, HTMLImageElement>;
  vfx: Record<string, VfxEntry>;
  wave1: Record<string, Wave1StripDef>;
} | null> {
  let res: Response;
  try {
    res = await fetch(publicUrl(`/champions/${slug}/atlas.json`));
  } catch {
    return null;
  }
  const type = (res.headers.get("content-type") ?? "").toLowerCase();
  if (!res.ok || type.includes("text/html")) return null;
  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    return null;
  }
  const atlas = normalizeChampAtlas(raw, slug);
  const sheetRel = atlas.sheet || `sheets/${slug}.png`;
  const sheet = await loadImageOptional(publicUrl(`/champions/${slug}/${sheetRel}`));
  if (!sheet) return null;

  const artImages: Record<string, HTMLImageElement> = {};
  const rels = new Set(collectAtlasFiles(slug, raw));
  // Huntress stores projectile/impact rects on a dedicated sheet plus pngs.
  if (slug === "huntress") {
    for (const extra of [
      "vfx/vfx-sheet.png",
      "vfx/projectile-basic-blue.png",
      "vfx/projectile-basic-red.png",
      "vfx/projectile-skill-blue.png",
      "vfx/projectile-skill-red.png",
      "vfx/impact-blue.png",
      "vfx/impact-red.png",
    ]) {
      rels.add(extra);
    }
  }
  await Promise.all(
    [...rels].map(async (rel) => {
      if (rel === sheetRel) return;
      const img = await loadImageOptional(publicUrl(`/champions/${slug}/${rel}`));
      if (img) artImages[`${slug}/${rel}`] = img;
    }),
  );

  const [painted, blue, red, compact, mini25d, wave1Pack] = await Promise.all([
    loadImageOptional(publicUrl(`/champions/portraits/painted/${slug}/${slug}-64.png`)),
    loadImageOptional(publicUrl(`/champions/${slug}/portrait.png`)),
    loadImageOptional(publicUrl(`/champions/${slug}/portrait/portrait-red.png`)),
    loadImageOptional(publicUrl(`/champions/${slug}/portrait/portrait-24.png`)),
    MINI_25D_SLUGS.has(slug) ? loadImageOptional(publicUrl(`/champions/${slug}/mini-25d.png`)) : Promise.resolve(null),
    loadWave1Strips(slug),
  ]);
  const portraits: TeamPortraits = {};
  if (painted || blue) portraits.blue = painted ?? blue ?? undefined;
  if (painted || red || portraits.blue) portraits.red = painted ?? red ?? portraits.blue;
  if (compact) portraits.compact = compact;
  Object.assign(artImages, wave1Pack.images);
  const vfx = { ...parseVfxBlock(raw), ...wave1Pack.atlasExtras };
  return { atlas, sheet, portraits, mini25d, artImages, vfx, wave1: wave1Pack.strips };
}

interface CoreSharedAssets {
  terrain: HTMLImageElement;
  hdTerrain: HTMLImageElement | null;
  hdPillar: HTMLImageElement | null;
  pillarsSheet: HTMLImageElement;
  propsSheet: HTMLImageElement;
  pillars: PillarDef[];
  worldProps: WorldPropsAtlas;
  dummySheet: HTMLImageElement;
  dummyAtlas: ChampAtlas;
  statusPlates: WatchAssets["statusPlates"];
  ults: UltArtSet;
}

let coreAssetsPromise: Promise<CoreSharedAssets> | null = null;

function loadCoreAssets(): Promise<CoreSharedAssets> {
  if (coreAssetsPromise) return coreAssetsPromise;
  const p = (async () => {
    const [
      terrain,
      hdTerrain,
      hdPillar,
      pillarsSheet,
      propsSheet,
      tilesJson,
      propsJson,
      dummySheet,
      dummyAtlas,
      ults,
      ,
      stun,
      silence,
      plusN,
      split,
    ] = await Promise.all([
      loadImage(`${BASE}/terrain/layoutB-terrain-2x.png`),
      loadImageOptional(`${BASE}/terrain/layoutB-terrain-hd.png`),
      loadImageOptional(`${BASE}/terrain/pillar-hd.png`),
      loadImage(`${BASE}/terrain/layoutB-pillars-2x.png`),
      loadImage(`${BASE}/props/world-props.png`),
      fetch(`${BASE}/terrain/layoutB-tiles.json`).then((r) => r.json()),
      fetch(`${BASE}/props/world-props.json`).then((r) => r.json()),
      loadImage(`${BASE}/dummy/dummy-2x.png`),
      fetch(`${BASE}/dummy/atlas.json`).then((r) => r.json()) as Promise<ChampAtlas>,
      loadUltArt(),
      loadVfxTuning(),
      loadImageOptional(`/status/plate-stun.png`),
      loadImageOptional(`/status/plate-silence.png`),
      loadImageOptional(`/status/plate-plus1.png`),
      loadImageOptional(`/status/plate-split.png`),
    ]);

    const rawPillars = tilesJson.pillars as Record<
      string,
      {
        rect: [number, number, number, number];
        blit_at_terrain_px: [number, number];
        sort_y_px: number;
      }
    >;
    const pillars: PillarDef[] = (["NW", "NE", "SW", "SE"] as const).map((id) => ({
      id,
      rect: rawPillars[id]!.rect,
      blit_at_terrain_px: rawPillars[id]!.blit_at_terrain_px,
      sort_y_px: rawPillars[id]!.sort_y_px,
    }));

    return {
      terrain,
      hdTerrain,
      hdPillar,
      pillarsSheet,
      propsSheet,
      pillars,
      worldProps: propsJson as WorldPropsAtlas,
      dummySheet,
      dummyAtlas: normalizeChampAtlas(dummyAtlas, "dummy"),
      statusPlates: { stun, silence, plusN, split },
      ults,
    };
  })();
  coreAssetsPromise = p.catch((err) => {
    coreAssetsPromise = null;
    throw err;
  });
  return coreAssetsPromise;
}

interface LoadedChampionBundle {
  champ: Awaited<ReturnType<typeof loadChampion>>;
  mini25d: HTMLImageElement | null;
  mini25dPose: HTMLImageElement | null;
}

const championBundleCache = new Map<string, Promise<LoadedChampionBundle>>();

function loadChampionBundle(slug: string): Promise<LoadedChampionBundle> {
  const existing = championBundleCache.get(slug);
  if (existing) return existing;
  const p = (async () => {
    const [champ, mini25dPose] = await Promise.all([
      loadChampion(slug),
      MINI_25D_POSE_SLUGS.has(slug)
        ? loadImageOptional(publicUrl(`/champions/${slug}/mini-25d-poses.png`))
        : Promise.resolve(null),
    ]);
    // Ensure a registered 2.5D miniature loads even if a Wave-2 champ lacks a pixel atlas.json
    let mini25d = champ?.mini25d ?? null;
    if (!mini25d && MINI_25D_SLUGS.has(slug)) {
      mini25d = await loadImageOptional(publicUrl(`/champions/${slug}/mini-25d.png`));
    }
    return { champ, mini25d, mini25dPose };
  })();
  championBundleCache.set(slug, p);
  p.catch(() => {
    championBundleCache.delete(slug);
  });
  return p;
}

export async function loadWatchAssets(opts?: {
  slugs?: Iterable<string>;
}): Promise<WatchAssets> {
  const defaultSlugs = [...WATCH_CHAMP_SLUGS, ...EXTRA_SLUGS];
  const champSlugs = opts?.slugs
    ? [...new Set([...opts.slugs].map((s) => s.trim()).filter(Boolean))]
    : defaultSlugs;
  const slugSet = new Set(champSlugs);

  const [core, bundles] = await Promise.all([
    loadCoreAssets(),
    Promise.all(champSlugs.map((slug) => loadChampionBundle(slug))),
  ]);

  const bodySheets: Record<string, SpriteSource> = { dummy: core.dummySheet };
  const bodyAtlases: Record<string, ChampAtlas> = { dummy: core.dummyAtlas };
  const sheetScale: Record<string, number> = { dummy: 2 };
  const portraits: Record<string, TeamPortraits> = {};
  const mini25d: Record<string, SpriteSource> = {};
  const mini25dPoses: Record<string, SpriteSource> = {};
  const artImages: Record<string, HTMLImageElement> = {};
  const vfxAtlases: Record<string, Record<string, VfxEntry>> = {};
  const wave1Strips: Record<string, Record<string, Wave1StripDef>> = {};

  bundles.forEach((bundle, i) => {
    const slug = champSlugs[i]!;
    if (bundle.champ) {
      bodySheets[slug] = bundle.champ.sheet;
      bodyAtlases[slug] = bundle.champ.atlas;
      sheetScale[slug] = 1;
      portraits[slug] = bundle.champ.portraits;
      Object.assign(artImages, bundle.champ.artImages);
      vfxAtlases[slug] = bundle.champ.vfx;
      if (Object.keys(bundle.champ.wave1).length) wave1Strips[slug] = bundle.champ.wave1;
    }
    if (bundle.mini25d) mini25d[slug] = bundle.mini25d;
    if (bundle.mini25dPose) mini25dPoses[slug] = bundle.mini25dPose;
  });

  // Hobb Straw Double decoy: render as a golden-straw tinted clone of Hobb himself.
  if (slugSet.has("hobb")) {
    assignDecoyCloneAssets({
      bodySheets,
      bodyAtlases,
      sheetScale,
      mini25d,
      mini25dPoses,
      portraits,
    });
  }

  return {
    terrain: core.terrain,
    hdTerrain: core.hdTerrain,
    hdPillar: core.hdPillar,
    mini25d,
    mini25dPoses,
    pillarsSheet: core.pillarsSheet,
    propsSheet: core.propsSheet,
    pillars: core.pillars,
    worldProps: core.worldProps,
    bodySheets,
    bodyAtlases,
    sheetScale,
    portraits,
    artImages,
    vfxAtlases,
    wave1Strips,
    statusPlates: core.statusPlates,
    ults: core.ults,
  };
}
