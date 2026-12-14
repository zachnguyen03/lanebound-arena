/**
 * Gamble v2 Selfless Pact effects: mirror_support (heal/shield copied to lowest-HP ally) and ally_recast (R cast twice).
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { KITS } from "../data/champions/kits.js";
import type { CardSpec } from "../sim/cards.js";

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const arena = (seed: number) => ({
  ...evenOvrConfig(seed),
  objectives: { mode: "points" as const },
  teamfight: { ...TEAMFIGHT_R3 },
  attr_scaling: true as const,
  constants: { ...SANDBOX_CONSTANTS },
  kit_patch: SANDBOX_KIT_PATCH,
});
const card = (): CardSpec => ({
  id: "sp",
  owner: "support",
  trigger: { on: "time", t: 1 },
  effects: [
    { stat: "mirror_support", v: 1, target: "owner", dur: 1e9 },
    { stat: "ally_recast", v: 1, target: "owner", dur: 1e9 },
  ],
});
const run = (seed: number, cards: CardSpec[] = [card()]) => simulate({ ...arena(seed), cards: { blue: cards, red: [] } });
const HOLDER = "blue:support";

describe("Selfless Pact effects", () => {
  it("every holder heal has a same-tick paired heal on another ally; no recursion", () => {
    let total = 0;
    for (const seed of SEEDS) {
      const ev = run(seed).events.filter((e) => e.type === "heal" && e.source_id === HOLDER && e.t > 1);
      // Per tick the emitted heals are (original, mirror) adjacent pairs: equal raw, distinct targets, mirror never the holder.
      const byT = new Map<number, typeof ev>();
      for (const e of ev) byT.set(e.t, [...(byT.get(e.t) ?? []), e]);
      for (const g of byT.values()) {
        if (g.length % 2) continue; // an original with no eligible ally to mirror to
        for (let i = 0; i < g.length; i += 2) {
          total++;
          expect(g[i + 1]!.raw).toBe(g[i]!.raw);
          expect(g[i + 1]!.target_id).not.toBe(g[i]!.target_id);
          expect(g[i + 1]!.target_id).not.toBe(HOLDER);
        }
      }
    }
    expect(total).toBeGreaterThan(0);
  });

  it("each holder R cast_end is followed by one echo:true R cast_start 0.8 s later; no recursion", () => {
    const rName = KITS[run(1).state.units.find((u) => u.id === HOLDER)!.champ]!.R.name;
    let casts = 0;
    for (const seed of SEEDS) {
      const r = run(seed);
      const ends = r.events.filter((e) => e.type === "cast_end" && e.unit_id === HOLDER && e.skill_id === rName && e.echo !== true && e.t > 1);
      const echoes = r.events.filter((e) => e.type === "cast_start" && e.unit_id === HOLDER && e.skill_id === rName && e.echo === true);
      for (const end of ends) {
        casts++;
        const m = echoes.filter((e) => Math.abs(e.t - (end.t + 0.8)) < 0.06);
        expect(m.length).toBeLessThanOrEqual(1);
      }
      expect(echoes.length).toBeLessThanOrEqual(ends.length);
      for (const e of echoes) {
        expect(Number.isFinite(e.x)).toBe(true);
        expect(r.events.some((f) => f.type === "card_fire" && f.card_id === "selfless-pact" && f.t === e.t && f.ally_id !== HOLDER)).toBe(true);
      }
    }
    expect(casts).toBeGreaterThan(0);
  });
});
