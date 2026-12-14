/**
 * Single choke point for a unit's effective ability. Card modifiers (later) apply here.
 * Reads KITS at call time so withKitPatch (kit_patch) is honoured.
 */
import { KITS, type AbilityDef } from "../data/champions/kits.js";
import type { UnitState } from "./types.js";

export function abilityFor(u: UnitState, skill: "Q" | "W" | "R"): AbilityDef {
  const kit = KITS[u.champ];
  if (!kit) throw new Error(`no kit for ${u.champ}`);
  return kit[skill];
}

/** R shape can hit several enemies at once (excludes single-target enemy, self, ally shapes). */
export function rShapeHitsMultipleEnemies(champ: string): boolean {
  const shape = KITS[champ]?.R.shape;
  return !!shape && !["target", "self", "self_dash", "circle_ally", "ally_target"].includes(shape);
}
