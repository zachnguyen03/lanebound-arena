/**
 * Gamble v2 triggers: runtime tracking (cc_dealt, rival_kill, ult_kill, deaths_over_kills, assists_no_kill, multi_ult).
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { KITS } from "../data/champions/kits.js";
import type { CardEffect, CardSpec, CardTrigger } from "../sim/cards.js";
import type { SimEvent } from "../sim/types.js";

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const MARK: CardEffect[] = [{ stat: "dmg", v: 0 }];
const card = (trigger: CardTrigger, owner: CardSpec["owner"]): CardSpec => ({ id: "oc", owner, trigger, effects: MARK });
const run = (seed: number, c: CardSpec) =>
  simulate({
    ...evenOvrConfig(seed),
    objectives: { mode: "points" },
    teamfight: { ...TEAMFIGHT_R3 },
    attr_scaling: true,
    constants: { ...SANDBOX_CONSTANTS },
    kit_patch: SANDBOX_KIT_PATCH,
    cards: { blue: [c], red: [] },
  }).events;

const of = (evs: SimEvent[], type: string) => evs.filter((e) => e.type === type);
const foe = (id: unknown) => String(id).startsWith("red");

/** Run all seeds; check each fire (at most one) with `onFire`, each non-fire with `onNone`; require >= 1 fire. */
function sweep(
  c: CardSpec,
  onFire: (evs: SimEvent[], t: number) => void,
  onNone: (evs: SimEvent[]) => void = () => {},
) {
  let fired = 0;
  for (const seed of SEEDS) {
    const evs = run(seed, c);
    const f = evs.filter((e) => e.type === "card_fire" && e.card_id === "oc");
    expect(f.length).toBeLessThanOrEqual(1);
    if (f[0]) {
      fired++;
      onFire(evs, f[0].t);
    } else onNone(evs);
  }
  expect(fired).toBeGreaterThan(0);
}

const ALL_R_NAMES = new Set(Object.values(KITS).map((k) => k.R.name));
/** Oracle: a victim began casting R within s seconds before dying (matches sim/cards.ts ult_kill). */
const ultKillAt = (evs: SimEvent[], killer: string, s: number, upTo = Infinity) =>
  of(evs, "death").some((d) => {
    if (d.killer_id !== killer || d.t > upTo + 1e-6) return false;
    return of(evs, "cast_start").some((c) => c.unit_id === d.unit_id && ALL_R_NAMES.has(String(c.skill_id)) && c.t <= d.t && d.t - c.t <= s + 1e-6);
  });

/** Oracle: per non-echo R cast_start window (to the next R start), distinct red targets hit by the R skill. Must match the runtime's grouping rule. */
const wideUlts = (evs: SimEvent[], unit: string, x: number, upTo = Infinity) => {
  const rName = of(evs, "cast_end").find((e) => e.unit_id === unit && e.skill === "R")?.skill_id;
  const starts = of(evs, "cast_start").filter((e) => e.unit_id === unit && e.skill_id === rName && !e.echo);
  return starts.filter((st, i) => {
    const end = starts[i + 1]?.t ?? Infinity;
    const tg = new Set(
      of(evs, "hit")
        .filter((h) => h.source_id === unit && h.skill_id === rName && foe(h.target_id) && h.t >= st.t && h.t < end && h.t <= upTo + 1e-6)
        .map((h) => h.target_id),
    );
    return tg.size >= x;
  }).length;
};

/** Oracle: max assists the unit held at any moment while still at 0 kills. */
const maxAssistsNoKill = (evs: SimEvent[], unit: string, upTo = Infinity) => {
  let a = 0;
  for (const d of of(evs, "death")) {
    if (d.t > upTo + 1e-6) break;
    if (d.killer_id === unit) return a;
    if ((d.assists as string[] | undefined)?.includes(unit)) a++;
  }
  return a;
};

describe("gamble v2 triggers", () => {
  it("cc_dealt fires only once non-slow CC on enemies reaches s", () => {
    const cc = (evs: SimEvent[], upTo: number) =>
      of(evs, "status_apply")
        .filter((e) => e.source_id === "blue:top" && e.kind !== "slow" && foe(e.target_id) && e.t <= upTo)
        .reduce((a, e) => a + Number(e.applied_duration), 0);
    sweep(
      card({ on: "cc_dealt", s: 6 }, "top"),
      (evs, t) => expect(cc(evs, t)).toBeGreaterThanOrEqual(6 - 1e-6),
      (evs) => expect(cc(evs, Infinity)).toBeLessThan(6),
    );
  });

  it("rival_kill fires only if the holder kills the rival first", () => {
    const first = (evs: SimEvent[]) =>
      of(evs, "death").find(
        (e) =>
          (e.unit_id === "red:jungle" && e.killer_id === "blue:jungle") ||
          (e.unit_id === "blue:jungle" && e.killer_id === "red:jungle"),
      );
    sweep(
      card({ on: "rival_kill", role: "jungle" }, "jungle"),
      (evs, t) => {
        const d = first(evs)!;
        expect(d.killer_id).toBe("blue:jungle");
        expect(d.t).toBeLessThanOrEqual(t + 1e-6);
      },
      (evs) => expect(first(evs)?.killer_id).not.toBe("blue:jungle"),
    );
  });

  it("ult_kill fires on a kill of a unit that cast R within s", () => {
    const s = 3;
    sweep(
      card({ on: "ult_kill", s }, "mid"),
      (evs, t) => expect(ultKillAt(evs, "blue:mid", s, t)).toBe(true),
      (evs) => expect(ultKillAt(evs, "blue:mid", s)).toBe(false),
    );
  });

  it("deaths_over_kills fires at t only if deaths > kills", () => {
    const tally = (evs: SimEvent[]) => ({
      d: of(evs, "death").filter((e) => e.unit_id === "blue:adc" && e.t <= 90 + 1e-6).length,
      k: of(evs, "death").filter((e) => e.killer_id === "blue:adc" && e.t <= 90 + 1e-6).length,
    });
    let fails = 0;
    for (const seed of SEEDS) {
      const evs = run(seed, card({ on: "deaths_over_kills", t: 90, by: 90 }, "adc"));
      const { d, k } = tally(evs);
      const f = of(evs, "card_fire").filter((e) => e.card_id === "oc");
      expect(f.length).toBeLessThanOrEqual(1);
      if (d > k) {
        expect(f.length).toBe(1);
        expect(f[0]!.t).toBeCloseTo(90, 1);
      } else {
        expect(f.length).toBe(0);
        if (of(evs, "card_fail").some((e) => e.card_id === "oc")) fails++;
      }
    }
    expect(fails).toBeGreaterThan(0);
  });

  it("assists_no_kill fires at n assists with zero kills", () => {
    const n = 5;
    sweep(
      card({ on: "assists_no_kill", n }, "support"),
      (evs, t) => expect(maxAssistsNoKill(evs, "blue:support", t)).toBeGreaterThanOrEqual(n),
      (evs) => expect(maxAssistsNoKill(evs, "blue:support")).toBeLessThan(n),
    );
  });

  it("multi_ult fires after n R casts each hitting x+ distinct enemies", () => {
    sweep(
      card({ on: "multi_ult", n: 2, x: 2 }, "top"),
      (evs, t) => expect(wideUlts(evs, "blue:top", 2, t)).toBeGreaterThanOrEqual(2),
      (evs) => expect(wideUlts(evs, "blue:top", 2)).toBeLessThan(2),
    );
  });
});
