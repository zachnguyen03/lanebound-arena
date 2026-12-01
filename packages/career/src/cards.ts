import manifest from "../data/arena-manifest.json";

export type ArenaRoleLock = "Top" | "Jungle" | "Mid" | "ADC" | "Support";

export interface ArenaCard {
  id: string;
  name: string;
  cost: number;
  rarity: string;
  kind?: string;
  role?: string | null;
  roleline?: string | null;
  rolechip?: string | null;
  when?: string;
  then?: string;
  toast?: string;
  toast720?: string;
  scope?: readonly string[];
  batch?: number;
}

type ManifestCard = {
  id: string;
  name: string;
  cost: number;
  rarity: string;
  kind?: string;
  role?: string | null;
  roleline?: string | null;
  rolechip?: string | null;
  when?: string;
  then?: string;
  toast?: string;
  toast720?: string;
  scope?: string[];
  batch?: number;
};

export const ARENA_CARDS: readonly ArenaCard[] = (manifest.cards as ManifestCard[]).map((card) => ({
  id: card.id,
  name: card.name,
  cost: card.cost,
  rarity: card.rarity,
  kind: card.kind,
  role: card.role ?? null,
  roleline: card.roleline ?? null,
  rolechip: card.rolechip ?? null,
  when: card.when,
  then: card.then,
  toast: card.toast,
  toast720: card.toast720,
  scope: card.scope,
  batch: card.batch,
}));

const BY_ID = new Map(ARENA_CARDS.map((card) => [card.id, card]));

export function arenaCard(id: string): ArenaCard | undefined {
  return BY_ID.get(id);
}

/** Parse role lock strings. Slash-separated roles are OR. "ADC · Huntress" → ADC only for lock checks. */
export function roleLockSlots(role: string | null | undefined): ArenaRoleLock[] | null {
  if (!role) return null;
  const primary = role.split("·")[0]!.trim();
  const parts = primary.split("/").map((p) => p.trim());
  const out: ArenaRoleLock[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (key === "top") out.push("Top");
    else if (key === "jng" || key === "jungle") out.push("Jungle");
    else if (key === "mid") out.push("Mid");
    else if (key === "adc" || key === "c" || key === "carry") out.push("ADC");
    else if (key === "sup" || key === "support") out.push("Support");
  }
  return out.length ? out : null;
}

export function roleLockAllows(role: string | null | undefined, slot: string): boolean {
  const locks = roleLockSlots(role);
  if (!locks) return true;
  const norm =
    slot === "jungle" ? "Jungle" : slot === "adc" ? "ADC" : slot === "support" ? "Support" : slot === "mid" ? "Mid" : slot === "top" ? "Top" : slot;
  return locks.includes(norm as ArenaRoleLock);
}

export interface LoadoutReport {
  cost: number;
  cards: number;
  signatures: number;
  ok: boolean;
}

/** 3 cards, 6 points, at most one Signature. */
export function loadoutReport(ids: readonly string[]): LoadoutReport {
  const cards = ids.map((id) => BY_ID.get(id));
  const known = cards.every((card) => card !== undefined);
  const cost = cards.reduce((sum, card) => sum + (card?.cost ?? 0), 0);
  const signatures = cards.filter((card) => card?.rarity === "Signature").length;
  const unique = new Set(ids).size === ids.length;
  return {
    cost,
    cards: ids.length,
    signatures,
    ok: known && unique && ids.length === 3 && cost <= 6 && signatures <= 1,
  };
}

export function assertLoadout(ids: readonly string[]): void {
  const report = loadoutReport(ids);
  if (!report.ok) throw new Error("career save rejected: card loadout");
}

/** Wave-2 batch marker (manifest batch 5). */
export const WAVE2_BATCH = 5;

export function isWave2Card(id: string): boolean {
  return (BY_ID.get(id)?.batch ?? 0) >= WAVE2_BATCH;
}

export const WAVE2_IDS = ARENA_CARDS.filter((c) => (c.batch ?? 0) >= WAVE2_BATCH).map((c) => c.id);
