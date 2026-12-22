import type { MobaCampFrame, MobaStructureFrame, MobaWardFrame } from "@sim/moba/index";

// pilot/ holds large sprite sheets nothing draws yet; do not load them for every viewer.
const rawMobaArt = import.meta.glob<string>(["./assets/moba/**/*.{png,jpg}", "!./assets/moba/pilot/**"], {
  eager: true,
  import: "default",
});

const ASSET_PREFIX = "./assets/moba/";

export const MOBA_ART_URLS: Record<string, string> = {};
for (const [path, url] of Object.entries(rawMobaArt)) {
  const key = path.startsWith(ASSET_PREFIX) ? path.slice(ASSET_PREFIX.length) : path;
  MOBA_ART_URLS[key] = url;
}

export function mobaArtUrl(key: string): string | undefined {
  return MOBA_ART_URLS[key];
}

export interface MobaWorldAssets {
  ready: boolean;
  images: Map<string, HTMLImageElement>;
}

export const EMPTY_MOBA_WORLD_ASSETS: MobaWorldAssets = {
  ready: false,
  images: new Map(),
};

let loadPromise: Promise<MobaWorldAssets> | null = null;

export function loadMobaWorldAssets(): Promise<MobaWorldAssets> {
  if (loadPromise) return loadPromise;
  loadPromise = new Promise<MobaWorldAssets>((resolve) => {
    const entries = Object.entries(MOBA_ART_URLS);
    if (entries.length === 0) {
      resolve({ ready: true, images: new Map() });
      return;
    }

    const images = new Map<string, HTMLImageElement>();
    let remaining = entries.length;
    const done = () => {
      remaining -= 1;
      if (remaining <= 0) {
        resolve({ ready: true, images });
      }
    };

    for (const [key, url] of entries) {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        images.set(key, img);
        done();
      };
      img.onerror = () => {
        done();
      };
      img.src = url;
    }
  });
  return loadPromise;
}

export function structureSpriteKey(s: MobaStructureFrame, respawnWindup = false): string {
  const damaged = s.hp / Math.max(1, s.maxHp) <= 0.5;
  if (s.kind === "tower") {
    const state = !s.alive ? "destroyed" : damaged ? "damaged" : "intact";
    return `structures/tower-${s.team}-${s.tier ?? "outer"}-${state}.png`;
  }
  if (s.kind === "nexus") {
    const state = !s.alive ? "destroyed" : s.exposed ? "exposed" : damaged ? "damaged" : "intact";
    return `structures/nexus-${s.team}-${state}.png`;
  }
  const state = !s.alive ? (respawnWindup ? "respawn" : "destroyed") : damaged ? "damaged" : "intact";
  return `structures/inhibitor-${s.team}-${state}.png`;
}

export type MobaCampArtKind =
  | "sentinel"
  | "bramble"
  | "wolves"
  | "raptors"
  | "krugs"
  | "scuttle"
  | "dragon"
  | "baron";

export function campKindFor(
  c: Pick<MobaCampFrame, "id" | "kind" | "archetype" | "side">,
): MobaCampArtKind {
  if (c.archetype === "serpent") return "dragon";
  if (c.archetype === "leviathan") return "baron";
  if (c.id.includes("sentinel")) return "sentinel";
  if (c.id.includes("ember") || c.id.includes("bramble")) return "bramble";
  if (c.id.includes("wolf") || c.id.includes("wolves")) return "wolves";
  if (c.id.includes("raptor")) return "raptors";
  if (c.id.includes("krug")) return "krugs";
  if (c.id.includes("scuttle")) return "scuttle";
  if (c.kind === "objective") return "dragon";
  return c.side === "blue" ? "sentinel" : c.side === "red" ? "bramble" : "wolves";
}

export function campSpriteKey(
  c: Pick<MobaCampFrame, "id" | "kind" | "archetype" | "side">,
  attacking = false,
): string {
  const kind = campKindFor(c);
  if (kind === "dragon" || kind === "baron") {
    return `objectives/${kind}-${attacking ? "attack" : "idle"}.png`;
  }
  return `camps/${kind}.png`;
}

export function minimapCampIconKey(
  c: Pick<MobaCampFrame, "id" | "kind" | "archetype" | "side">,
): string {
  const kind = campKindFor(c);
  if (kind === "dragon" || kind === "baron") {
    return `hud/icon-obj-${kind}.png`;
  }
  return `hud/icon-camp-${kind}.png`;
}

export function wardSpriteKey(w: Pick<MobaWardFrame, "team" | "kind">): string {
  return `wards/ward-${w.team}-${w.kind}.png`;
}
