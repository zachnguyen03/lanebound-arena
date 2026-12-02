/**
 * Gamble cards, sim half: card stats (atk, as, crit, skill_crit, max_hp), slot-targeted debuffs,
 * enemy score, owner respawn_add. Triggers and the Manager catalog come later.
 */
import { describe, expect, it } from "vitest";
import { simulate, statsAtLevel as rawStats } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH, withKitPatch } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import type { CardEffect, CardSpec, CardTrigger } from "../sim/cards.js";
import type { MatchConfig, SimEvent } from "../sim/types.js";

const arena = (seed: number): MatchConfig => ({
  ...evenOvrConfig(seed),
  objectives: { mode: "points" },
  teamfight: { ...TEAMFIGHT_R3 },
  attr_scaling: true,
  constants: { ...SANDBOX_CONSTANTS },
  kit_patch: SANDBOX_KIT_PATCH,
});

/** Base stats as the sim saw them (the sandbox kit patch is only live inside simulate). */
const statsAtLevel = (champ: string, level: number) => withKitPatch(SANDBOX_KIT_PATCH, () => rawStats(champ, level));

const card = (
  trigger: CardTrigger,
  effects: CardEffect[],
  id = "t",
  owner: CardSpec["owner"] = "mid",
): CardSpec => ({ id, owner, trigger, effects });

const run = (seed: number, blue: CardSpec[], red: CardSpec[] = []) =>
  simulate({ ...arena(seed), cards: { blue, red } });
const unit = (r: ReturnType<typeof run>, id: string) => r.state.units.find((u) => u.id === id)!;
const at1 = (...effects: CardEffect[]) => [card({ on: "time", t: 1 }, effects)];
const hits = (evs: SimEvent[]) => evs.filter((e) => e.type === "hit");

describe("gamble card stats", () => {
  it("atk buff doubles holder attack", () => {
    const r = run(11, at1({ stat: "atk", v: 1, target: "owner" }));
    const u = unit(r, "blue:mid");
    expect(u.stats.atk).toBeCloseTo(statsAtLevel(u.champ, u.level).atk * 2, 5);
    const mate = unit(r, "blue:top");
    expect(mate.stats.atk).toBeCloseTo(statsAtLevel(mate.champ, mate.level).atk, 5);
  });

  it("stat buffs survive level-up", () => {
    const r = run(11, at1({ stat: "atk", v: 1, target: "owner" }, { stat: "max_hp", v: 0.5, target: "owner" }));
    const u = unit(r, "blue:mid");
    expect(u.level).toBeGreaterThan(1);
    const base = statsAtLevel(u.champ, u.level);
    expect(u.stats.atk).toBeCloseTo(base.atk * 2, 5);
    expect(u.max_hp).toBeCloseTo(base.hp * 1.5, 5);
  });

  it("as and crit apply; crit stays capped at 0.8", () => {
    const r = run(11, at1({ stat: "as", v: 1, target: "owner" }, { stat: "crit", v: 0.9, target: "owner" }));
    const u = unit(r, "blue:mid");
    const base = statsAtLevel(u.champ, u.level);
    expect(u.stats.as).toBeCloseTo(base.as * 2, 5);
    expect(u.stats.crit).toBeCloseTo(base.crit + 0.9, 5);
    let autos = 0,
      crits = 0;
    for (const seed of [11, 12, 13, 14, 15]) {
      for (const e of hits(run(seed, at1({ stat: "crit", v: 0.9, target: "owner" })).events)) {
        if (e.source_id !== "blue:mid" || e.skill_id !== "auto" || e.miss) continue;
        autos++;
        if (e.crit) crits++;
      }
    }
    expect(autos).toBeGreaterThan(100);
    expect(crits / autos).toBeGreaterThan(0.6);
    expect(crits / autos).toBeLessThanOrEqual(0.85);
  });

  it("max_hp scales hp", () => {
    const r = run(11, [card({ on: "time", t: 0.1 }, [{ stat: "max_hp", v: -0.3, target: "owner" }])]);
    const u = unit(r, "blue:mid");
    const cap = statsAtLevel(u.champ, u.level).hp * 0.7;
    expect(u.max_hp).toBeCloseTo(cap, 5);
    expect(u.hp).toBeLessThanOrEqual(u.max_hp + 1e-9);
    for (const e of hits(r.events)) {
      if (e.target_id === u.id) expect(e.hp_after as number).toBeLessThanOrEqual(cap);
    }
  });

  it("slot-targeted enemy debuff", () => {
    const r = run(11, at1({ stat: "as", v: -0.3, target: "enemy", slot: "adc" }));
    for (const u of r.state.units.filter((x) => x.team === "red")) {
      const base = statsAtLevel(u.champ, u.level).as;
      expect(u.stats.as).toBeCloseTo(u.slot === "adc" ? base * 0.7 : base, 5);
    }
    for (const u of r.state.units.filter((x) => x.team === "blue")) {
      expect(u.stats.as).toBeCloseTo(statsAtLevel(u.champ, u.level).as, 5);
    }
  });

  it("skill_crit only with the card", () => {
    const skillCrits = (evs: SimEvent[]) => hits(evs).filter((e) => e.skill_id !== "auto" && e.crit);
    let withCard = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const on = skillCrits(run(seed, at1({ stat: "skill_crit", target: "owner" })).events);
      expect(on.every((e) => e.source_id === "blue:mid")).toBe(true);
      withCard += on.length;
      expect(skillCrits(run(seed, []).events)).toHaveLength(0);
    }
    expect(withCard).toBeGreaterThan(0);
  });

  it("no-card runs unchanged", () => {
    for (const seed of [1, 2, 3]) {
      const a = simulate(arena(seed));
      const b = simulate({ ...arena(seed), cards: { blue: [], red: [] } });
      expect(b.events).toEqual(a.events);
    }
  });

  it("enemy score goes to the other side", () => {
    const r = run(11, at1({ stat: "score", v: 1, target: "enemy" }));
    const base = run(11, []);
    expect(r.events.find((e) => e.type === "card_fire")).toMatchObject({ team: "blue" });
    expect(r.state.score_red).toBe(base.state.score_red + 1);
    expect(r.state.score_blue).toBe(base.state.score_blue);
  });

  it("owner respawn_add delays only the holder", () => {
    const deaths = (evs: SimEvent[]) => evs.filter((e) => e.type === "death");
    for (let seed = 1; seed <= 20; seed++) {
      const r = run(seed, at1({ stat: "respawn_add", v: 8, target: "owner" }));
      const first = deaths(r.events).findIndex((e) => e.unit_id === "blue:mid");
      if (first < 0) continue;
      const base = deaths(run(seed, []).events);
      const mine = deaths(r.events);
      expect((mine[first]!.respawn_at as number) - (base[first]!.respawn_at as number)).toBeCloseTo(8, 5);
      // Everyone who died before the holder is untouched.
      const key = (e: SimEvent) => [e.unit_id, e.t, e.respawn_at];
      expect(mine.slice(0, first).map(key)).toEqual(base.slice(0, first).map(key));
      return;
    }
    throw new Error("holder never died in seeds 1-20");
  });
});
