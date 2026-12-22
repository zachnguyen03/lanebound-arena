import { describe, expect, it } from "vitest";
import { simulate, digestEvents } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH, withKitPatch } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { KITS } from "../data/champions/kits.js";
import { abilityFor, rShapeHitsMultipleEnemies } from "../sim/ability_mods.js";
import type { MatchConfig, UnitState } from "../sim/types.js";

const arena = (seed: number): MatchConfig => ({
  ...evenOvrConfig(seed),
  objectives: { mode: "points" },
  teamfight: { ...TEAMFIGHT_R3 },
  attr_scaling: true,
  constants: { ...SANDBOX_CONSTANTS },
  kit_patch: SANDBOX_KIT_PATCH,
});

// Re-recorded 2026-12-14 (champion-setups): Cairn Toss / Updraft / Seawall pull-in / wall pin legitimately changed the seed-7 trajectory.
// Re-recorded: wall-pin AI aim + Reed Curtain 6.0 tiles / 5.0 s (exp/champion-setups).
// Re-recorded: champion-setups batch 2 (Lock-Tide carry, Turncoat ally swap, Smoke Drink, Trophies, Prism Charge, new AI rules).
// Re-recorded: champion-counterplay phase 2 (Kerrig Sever + R 0.45s/no self-break, Sedge Bog Wilt, Rhedan Hullbreaker, Tarq %HP, Helvar Fracture, Fenwick true sight, Tavi/Ves grounding).
// Re-recorded: champion-counterplay phase 3 (Isra, Huntress, Maelis, Ostra, Calder power-budget & outlier tuning).
// Re-recorded: champion-counterplay round 2 tuning (Isra/Tarq ADC range & stats, Mott/Quill/Kerrig assassin buffs, Wenna buffs).
// Re-recorded: champion-counterplay round 3 micro-tuning (Isra, Tarq, Huntress) & Wenna AI cast policy.
// Re-recorded: Wenna R rework (Bramble Sanctuary anti-dive peel: shield + radial knockback + root + magic dmg, CD 45s).
// Re-recorded: Ysol rework (Kiln Bell cone heal + Inner Peace DR, Karmic Debt weaken, global Great Vow buff).
// Re-recorded: Vashti rework (Riptide pull + Tide Pool, Wavecrest wake, traveling Tidal Wave + flooded corridor, tide Undertow).
// Re-recorded: Pell rework (Rhythm-linked Skip Shot ricochets, Brace DR/Rhythm freeze, Ricochet Gallery).
// Re-recorded: AI keeps its target in range and remembers abandoned chases; Rhedan R push takes effect.
const BASELINE_DIGEST_SEED7 = "6fa11019b232d51856607015c2e2e845878a92baf61d77a8ec7d4e7db469783c";

const unitOf = (champ: string) => ({ champ, card: undefined }) as unknown as UnitState;

describe("abilityFor", () => {
  it("returns the kit ability with no card mods", () => {
    for (const champ of Object.keys(KITS))
      for (const s of ["Q", "W", "R"] as const) expect(abilityFor(unitOf(champ), s)).toEqual(KITS[champ]![s]);
  });
  it("reads kit_patch at call time", () => {
    withKitPatch(SANDBOX_KIT_PATCH, () => {
      expect(abilityFor(unitOf("tolle"), "Q").radius).toBe(1.9);
      expect(abilityFor(unitOf("tolle"), "Q")).toBe(KITS.tolle!.Q);
    });
    expect(abilityFor(unitOf("tolle"), "Q").radius).not.toBe(1.9);
  });
  it("rShapeHitsMultipleEnemies flags exactly the 6 ineligible champions", () => {
    const no = Object.keys(KITS).filter((c) => !rShapeHitsMultipleEnemies(c)).sort();
    expect(no).toEqual(["corvan", "ivo", "mirren", "wenna", "yarrow", "ysol"]);
  });
  it("same seed, same digest after the refactor", () => {
    expect(digestEvents(simulate(arena(7)).events)).toBe(BASELINE_DIGEST_SEED7);
  });
});
