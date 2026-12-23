import { refreshBuffedChampionStats } from "./camps.js";
import { XP_TO_LEVEL } from "./rules.js";
import type { MobaChampion, MobaState } from "./types.js";
import { canAffordNextItem, nextItemInfo } from "./ai/valuations.js";

export interface EconomyHooks {
  emit(type: string, payload: Record<string, unknown>): void;
}

/** Recompute max HP and derived stats from level + items; preserve current HP ratio for purchases. */
export function refreshChampionStats(state: MobaState, c: MobaChampion, preserveRatio = true): void {
  const oldMax = c.maxHp;
  const ratio = oldMax > 0 ? c.hp / oldMax : 1;
  refreshBuffedChampionStats(state, c);
  c.maxHp = c.stats.hp;
  c.hp = preserveRatio ? Math.min(c.maxHp, Math.max(1, ratio * c.maxHp)) : Math.min(c.maxHp, c.hp + Math.max(0, c.maxHp - oldMax));
}

/** Buy as many next build items as gold allows. Only called while in the fountain. */
export function buyItemsAtBase(state: MobaState, c: MobaChampion, hooks: EconomyHooks): number {
  let bought = 0;
  for (let guard = 0; guard < 8; guard++) {
    if (!canAffordNextItem(c)) break;
    const info = nextItemInfo(c);
    if (!info) break;
    c.gold -= info.item.cost;
    c.items.push(info.item.id);
    refreshChampionStats(state, c, true);
    bought += 1;
    hooks.emit("item_buy", {
      unit_id: c.id,
      team: c.team,
      item: info.item.id,
      name: info.item.name,
      cost: info.item.cost,
      gold: Math.round(c.gold),
    });
  }
  return bought;
}

/** Grant XP, handle multi-level ups. Level-ups add the max-HP increase to current HP. */
export function grantXp(state: MobaState, c: MobaChampion, amount: number, hooks: EconomyHooks): void {
  if (amount <= 0 || !c.alive) return;
  c.xp += amount;
  let leveled = false;
  while (c.level < 10) {
    const nextThreshold = XP_TO_LEVEL[c.level] ?? Infinity;
    if (c.xp < nextThreshold) break;
    const oldMax = c.maxHp;
    c.level += 1;
    refreshBuffedChampionStats(state, c);
    c.maxHp = c.stats.hp;
    c.hp = Math.min(c.maxHp, c.hp + (c.maxHp - oldMax) + 60);
    leveled = true;
    hooks.emit("level_up", { unit_id: c.id, team: c.team, level: c.level, R_unlocked: c.level >= 5 });
  }
  void leveled;
}
