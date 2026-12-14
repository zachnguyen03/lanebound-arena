/**
 * Gamble v2 fails: holder_kill, rival_kills_holder (+ transfer), upfront_until_fire, repeat + deadline.
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import type { CardEffect, CardSpec } from "../sim/cards.js";
import type { SimEvent } from "../sim/types.js";

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const MARK: CardEffect[] = [{ stat: "dmg", v: 0 }];
const arena = (seed: number) => ({
  ...evenOvrConfig(seed),
  objectives: { mode: "points" as const },
  teamfight: { ...TEAMFIGHT_R3 },
  attr_scaling: true as const,
  constants: { ...SANDBOX_CONSTANTS },
  kit_patch: SANDBOX_KIT_PATCH,
});
const run = (seed: number, blue: CardSpec[], red: CardSpec[] = []) =>
  simulate({ ...arena(seed), cards: { blue, red } });
const of = (evs: SimEvent[], type: string) => evs.filter((e) => e.type === "card_" + type || e.type === type);
const NEVER = { on: "time", t: 1e6 } as const;

describe("gamble v2 fails", () => {
  it("holder_kill closes the card and applies fail effects", () => {
    const c: CardSpec = {
      id: "hk",
      owner: "mid",
      trigger: NEVER,
      effects: MARK,
      fail: { on: "holder_kill", effects: [{ stat: "dmg", v: -0.2, target: "owner", dur: 1e9 }] },
    };
    let failed = 0;
    for (const seed of SEEDS) {
      const r = run(seed, [c]);
      const firstKill = r.events.find((e) => e.type === "death" && e.killer_id === "blue:mid");
      const fails = of(r.events, "fail");
      if (!firstKill) {
        expect(fails.length).toBe(0);
        continue;
      }
      failed++;
      expect(fails.length).toBe(1);
      expect(fails[0]!.t).toBeCloseTo(firstKill.t, 1);
      expect(r.state.units.find((u) => u.id === "blue:mid")?.card?.dmg).toBeCloseTo(0.8, 5);
    }
    expect(failed).toBeGreaterThan(0);
  });

  const rival = (transfer?: true): CardSpec => ({
    id: "rk",
    owner: "jungle",
    trigger: { on: "rival_kill", role: "jungle" },
    effects: [{ stat: "dmg", v: 0.3, target: "owner", dur: 1e9 }],
    fail: { on: "rival_kills_holder", effects: [{ stat: "dmg", v: -0.2, target: "owner", dur: 1e9 }], transfer },
  });

  it("rival_kills_holder with transfer gives the payoff to the enemy jungler", () => {
    let n = 0;
    for (const seed of SEEDS) {
      const r = run(seed, [rival(true)]);
      const fire = r.events.filter((e) => e.type === "card_fire" && e.card_id === "rk");
      const fail = of(r.events, "fail");
      expect(fire.length + fail.length).toBeLessThanOrEqual(2);
      const first = r.events.find(
        (e) =>
          e.type === "death" &&
          ((e.unit_id === "blue:jungle" && e.killer_id === "red:jungle") ||
            (e.unit_id === "red:jungle" && e.killer_id === "blue:jungle")),
      );
      if (first?.killer_id === "red:jungle") {
        n++;
        expect(fail.length).toBe(1);
        expect(fire).toHaveLength(1);
        expect(fire[0]).toMatchObject({ team: "red", owner: "red:jungle", transferred: true });
        expect(r.state.units.find((u) => u.id === "red:jungle")?.card?.dmg).toBeCloseTo(1.3, 5);
        expect(r.state.units.find((u) => u.id === "blue:jungle")?.card?.dmg ?? 1).toBeCloseTo(1, 5);
      } else if (first) {
        expect(fire[0]).toMatchObject({ team: "blue", owner: "blue:jungle" });
        expect(fire[0]!.transferred).toBeUndefined();
        expect(fail.length).toBe(0);
      }
    }
    expect(n).toBeGreaterThan(0);
  });

  it("transfer in a mirror match resolves once per side", () => {
    for (const seed of SEEDS) {
      const r = run(seed, [rival(true)], [rival(true)]);
      const fires = r.events.filter((e) => e.type === "card_fire" && e.card_id === "rk");
      const first = r.events.find(
        (e) =>
          e.type === "death" &&
          ((e.unit_id === "blue:jungle" && e.killer_id === "red:jungle") ||
            (e.unit_id === "red:jungle" && e.killer_id === "blue:jungle")),
      );
      expect(fires.length).toBe(first ? 1 : 0);
      if (first) expect(fires[0]!.team).toBe(String(first.killer_id).split(":")[0]);
      for (const t of ["blue", "red"]) expect(fires.filter((e) => e.team === t).length).toBeLessThanOrEqual(1);
    }
  });

  const upfront = (trigger: CardSpec["trigger"]): CardSpec => ({
    id: "uf",
    owner: "mid",
    trigger,
    effects: MARK,
    upfront: [{ stat: "cd", v: 0.5, target: "owner" }],
    upfront_until_fire: true,
  });

  it("upfront_until_fire is removed when the card fires", () => {
    const early = run(11, [upfront({ on: "time", t: 30 })]);
    expect(early.events.some((e) => e.type === "card_fire" && e.card_id === "uf")).toBe(true);
    expect(early.state.units.find((u) => u.id === "blue:mid")?.card?.cd ?? 1).toBeCloseTo(1, 5);
  });

  it("upfront_until_fire stays all match if the card never fires", () => {
    const r = run(11, [upfront(NEVER)]);
    expect(r.events.some((e) => e.type === "card_fire" && e.card_id === "uf")).toBe(false);
    expect(r.state.units.find((u) => u.id === "blue:mid")?.card?.cd).toBeCloseTo(1.5, 5);
  });

  it("a repeat card that has fired ignores its deadline", () => {
    const c: CardSpec = {
      id: "rp",
      owner: "mid",
      trigger: { on: "kills", n: 1, by: 100 },
      effects: MARK,
      repeat: true,
      fail: { on: "deadline", effects: MARK },
    };
    let checked = 0;
    for (const seed of SEEDS) {
      const evs = run(seed, [c]).events;
      const fires = evs.filter((e) => e.type === "card_fire" && e.card_id === "rp");
      if (!fires[0] || fires[0].t >= 100) continue;
      checked++;
      expect(of(evs, "fail")).toHaveLength(0);
    }
    expect(checked).toBeGreaterThan(0);
  });
});
