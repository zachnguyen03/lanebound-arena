import { CHAMPIONS, CLASS_GROWTH, type ChampClass } from "../../data/champions/defs.js";
import { KITS } from "../../data/champions/kits.js";
import type { MobaConfig, MobaRuleConstants, MobaStats, Role } from "./types.js";

export const DEFAULT_MOBA_RULES: MobaRuleConstants = {
  hardCap: 32 * 60,
  pressureT: 16 * 60,
  waveInterval: 26,
  firstWaveT: 6,
  recallS: 4,
  respawnBase: 6,
  respawnPerLevel: 1.4,
  towerRange: 7.4,
  nexusRange: 7.8,
  towerDamage: 135,
  nexusDamage: 160,
  towerAttacksPerSecond: 0.9,
  passiveGoldPerSecond: 1.2,
  killGold: 250,
  assistGold: 70,
  towerGold: 200,
  xpPassivePerSecond: 0.8,
  championVision: 9,
  minionVision: 5,
  structureVision: 7,
  stealthWardVision: 8.5,
  controlWardVision: 10.5,
  stealthWardDurationS: 90,
  controlWardDurationS: 120,
  wardHp: 3,
  wardMaxCharges: 2,
  wardRechargeS: 75,
  controlWardRechargeS: 150,
  platingExpiresAt: 720,
  fortificationUntil: 300,
  plateCount: 4,
  plateGold: 60,
  plateXp: 25,
  firstTowerGold: 250,
  firstTowerXp: 100,
  shutdownGoldPerKill: 60,
  shutdownGoldCap: 600,
  overtimeAt: 1800,
  overtimeDamageTakenMult: 1.35,
};

/** Aspect cycle for Tide Serpent kills (permanent pips). */
export const TIDE_ASPECTS = ["Riptide", "Emberflow", "Mistveil", "Quakeheart"] as const;
export type TideAspect = (typeof TIDE_ASPECTS)[number];

export const ROLE_ORDER: readonly Role[] = ["top", "jungle", "mid", "adc", "support"] as const;
export const ROLE_HOME_LANE: Record<Role, "top" | "mid" | "bot" | null> = {
  top: "top",
  jungle: null,
  mid: "mid",
  adc: "bot",
  support: "bot",
};

export const XP_TO_LEVEL: readonly number[] = [
  0, 150, 360, 620, 930, 1290, 1700, 2160, 2680, 3260,
];

export const MAX_LEVEL = 10;

export interface ItemDef {
  id: string;
  name: string;
  cost: number;
  stats: Partial<MobaStats>;
}

/** Small, class-oriented stat items. No active items in v1. */
export const ITEMS: Record<string, ItemDef> = {
  edge: { id: "edge", name: "Tide Edge", cost: 520, stats: { atk: 14 } },
  swift: { id: "swift", name: "Riverstep", cost: 600, stats: { as: 0.16, ms: 0.12 } },
  piercer: { id: "piercer", name: "Keen Brand", cost: 820, stats: { atk: 24, crit: 0.1 } },
  focus: { id: "focus", name: "Kiln Focus", cost: 540, stats: { pow: 24 } },
  codex: { id: "codex", name: "Tide Codex", cost: 820, stats: { pow: 34, hp: 120, cdr: 0.08 } },
  cosmic: { id: "cosmic", name: "Star Chart", cost: 640, stats: { pow: 18, cdr: 0.12 } },
  titan: { id: "titan", name: "Titan Belt", cost: 760, stats: { hp: 220, atk: 16, pow: 12 } },
  aegis: { id: "aegis", name: "Harbor Aegis", cost: 700, stats: { hp: 230, pres: 18, mres: 16 } },
  plate: { id: "plate", name: "Quarry Plate", cost: 860, stats: { hp: 320, pres: 24, regen: 2.5 } },
  bulwark: { id: "bulwark", name: "Salt Bulwark", cost: 800, stats: { hp: 260, mres: 30, pres: 12 } },
};

export const CLASS_BUILDS: Record<ChampClass, readonly string[]> = {
  Marksman: ["edge", "swift", "piercer", "titan", "aegis"],
  Mage: ["focus", "codex", "cosmic", "aegis", "titan"],
  Assassin: ["edge", "piercer", "swift", "titan", "aegis"],
  Fighter: ["edge", "titan", "aegis", "piercer", "swift"],
  Tank: ["aegis", "plate", "bulwark", "titan", "swift"],
  Enchanter: ["focus", "cosmic", "codex", "aegis", "plate"],
};

export function championClass(champId: string): ChampClass {
  const def = CHAMPIONS[champId];
  if (!def) throw new Error(`unknown champion ${champId}`);
  return def.class;
}

export function buildForChampion(champId: string, config?: MobaConfig): string[] {
  const custom = config?.builds?.[champId];
  if (custom) return custom.slice();
  return CLASS_BUILDS[championClass(champId)].slice();
}

export function xpForLevel(level: number): number {
  return XP_TO_LEVEL[Math.max(0, Math.min(MAX_LEVEL - 1, level - 1))] ?? 0;
}

export function levelForXp(xp: number): number {
  let level = 1;
  for (let i = 0; i < XP_TO_LEVEL.length; i++) {
    if (xp >= XP_TO_LEVEL[i]!) level = i + 1;
  }
  return level;
}

/** MOBA stats: L1 bases + class growth, boosted by items and a small long-game stat floor. */
export function statsFor(champId: string, level: number, items: readonly string[]): MobaStats {
  const def = CHAMPIONS[champId];
  if (!def) throw new Error(`unknown champion ${champId}`);
  const k = championClass(champId);
  const g = CLASS_GROWTH[k];
  const n = level - 1;
  const s: MobaStats = {
    hp: def.l1.hp + g.hp * n * 1.25,
    regen: def.l1.regen + g.regen * n,
    atk: def.l1.atk + g.atk * n,
    pow: def.l1.pow + g.pow * n,
    pres: def.l1.pres + g.pres * n,
    mres: def.l1.mres + g.mres * n,
    as: def.l1.as + g.as * n * 0.5,
    crit: def.l1.crit + g.crit * n * 0.5,
    range: def.l1.range,
    ms: def.l1.ms * 1.18,
    cdr: 0,
  };
  for (const id of items) {
    const item = ITEMS[id];
    if (!item) continue;
    for (const [key, value] of Object.entries(item.stats)) {
      if (typeof value !== "number") continue;
      if (key === "as" || key === "crit" || key === "ms" || key === "cdr") {
        s[key as keyof MobaStats] += value;
      } else {
        s[key as keyof MobaStats] += value;
      }
    }
  }
  // Items are multiplicative for attack speed growth rather than compounding wildly.
  s.range = Math.max(1.3, s.range);
  s.ms = Math.min(5.2, s.ms);
  return s;
}

export function nextItem(champId: string, itemsBought: readonly string[], build: readonly string[]): ItemDef | null {
  void champId;
  for (const id of build) {
    const owned = itemsBought.filter((x) => x === id).length;
    const wanted = build.filter((x) => x === id).length;
    if (owned < wanted) return ITEMS[id] ?? null;
  }
  return null;
}

export function abilityName(champId: string, skill: "Q" | "W" | "R"): string {
  return KITS[champId]?.[skill]?.name ?? skill;
}

export interface MoveRule {
  recallS: number;
}

/** Blue advances along lane paths toward increasing s; red toward decreasing s. */
export function advanceDir(team: "blue" | "red"): 1 | -1 {
  return team === "blue" ? 1 : -1;
}

export function enemyOf(team: "blue" | "red"): "blue" | "red" {
  return team === "blue" ? "red" : "blue";
}

/** Deterministic hash random in [0,1). No hidden RNG state is needed for checkpoints. */
export function hash01(seed: number, a: number, b: number, c = 0): number {
  let h = (seed >>> 0) ^ Math.imul(a + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function mobaConstants(overrides?: Partial<MobaRuleConstants>): MobaRuleConstants {
  return overrides ? { ...DEFAULT_MOBA_RULES, ...overrides } : { ...DEFAULT_MOBA_RULES };
}

export const DEFAULT_BLUE_PICKS = ["rhedan", "mott", "helvar", "huntress", "ysol"];
/** Mirror lineup keeps the default exhibition fair while champion balance is still v1 scope. */
export const DEFAULT_RED_PICKS = [...DEFAULT_BLUE_PICKS];

/**
 * Stable roles for a five-pick lineup, indexed by pick order. Each pick takes
 * its champion's default slot when free; remaining picks fill unused roles.
 */
export function rolesForPicks(picks: readonly string[]): Role[] {
  const roles: Array<Role | null> = new Array(5).fill(null);
  const taken = new Set<Role>();
  for (let i = 0; i < 5; i++) {
    const champ = CHAMPIONS[picks[i] ?? ""];
    if (!champ) continue;
    const wanted = champ.default_slot as Role;
    if (!taken.has(wanted)) {
      roles[i] = wanted;
      taken.add(wanted);
    }
  }
  for (let i = 0; i < 5; i++) {
    if (roles[i] !== null) continue;
    const role = ROLE_ORDER.find((r) => !taken.has(r));
    if (!role) break;
    roles[i] = role;
    taken.add(role);
  }
  return roles.map((r, i) => r ?? ROLE_ORDER[i]!);
}

/** Deterministic per-tick ordering key for impartial simultaneous-action resolution. */
export function orderKey(seed: number, tick: number, id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return hash01(seed, tick, h >>> 0, id.length) + (h >>> 0) / 4294967296;
}
