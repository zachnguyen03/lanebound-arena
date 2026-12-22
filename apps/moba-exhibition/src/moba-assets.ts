import type { MobaCampFrame, MobaStructureFrame, MobaWardFrame } from "@sim/moba/index";

// Only what is drawn from these files. The painted originals beside them stay out of the build:
// the stage draws their HD copies (scripts/sync_resolution.py).
const rawMobaArt = import.meta.glob<string>(["./assets/moba/{hud,minimap,minions,shots}/*.png", "./assets/moba/terrain/map-bare.jpg"], {
  eager: true,
  import: "default",
});

const ASSET_PREFIX = "./assets/moba/";

const URLS = new Map(Object.entries(rawMobaArt).map(([path, url]) => [path.slice(ASSET_PREFIX.length), url]));

export function mobaArtUrl(key: string): string | undefined {
  return URLS.get(key);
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
