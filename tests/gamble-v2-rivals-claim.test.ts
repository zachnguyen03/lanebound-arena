/**
 * Gamble v2 Rival's Claim effects: q_charge (2nd Q within a 0.5 s lock) and w_reset_on_takedown.
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { KITS } from "../data/champions/kits.js";
import type { CardEffect, CardSpec } from "../sim/cards.js";
import type { SimEvent } from "../sim/types.js";

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const arena = (seed: number) => ({
  ...evenOvrConfig(seed),
  objectives: { mode: "points" as const },
  teamfight: { ...TEAMFIGHT_R3 },
  attr_scaling: true as const,
  constants: { ...SANDBOX_CONSTANTS },
  kit_patch: SANDBOX_KIT_PATCH,
});
const run = (seed: number, blue: CardSpec[]) => simulate({ ...arena(seed), cards: { blue, red: [] } });
const FX = (): CardEffect[] => [
  { stat: "q_charge", v: 1, target: "owner", dur: 1e9 },
  { stat: "w_reset_on_takedown", v: 1, target: "owner", dur: 1e9 },
];
const timed = (effects: CardEffect[]): CardSpec => ({ id: "rc", owner: "jungle", trigger: { on: "time", t: 1 }, effects });
const qCasts = (r: ReturnType<typeof run>, id: string) => {
  const q = KITS[r.state.units.find((u) => u.id === id)!.champ]!.Q.name;
  return r.events.filter((e) => e.type === "cast_start" && e.unit_id === id && e.skill_id === q).map((e) => e.t);
};
const pairs = (ts: number[]) => ts.slice(1).filter((t, i) => t - ts[i]! <= 1 + 1e-9).length;

describe("Rival's Claim effects", () => {
  it("q_charge allows a second Q within 1 s; without the card never", () => {
    let withCard = 0;
    for (const seed of SEEDS) {
      withCard += pairs(qCasts(run(seed, [timed(FX())]), "blue:jungle"));
      expect(pairs(qCasts(run(seed, []), "blue:jungle"))).toBe(0);
    }
    expect(withCard).toBeGreaterThan(0);
  });

  it("w_reset_on_takedown lets W recast inside its cooldown right after a takedown", () => {
    const early = (r: ReturnType<typeof run>) => {
      const id = "blue:jungle",
        cd = KITS[r.state.units.find((u) => u.id === id)!.champ]!.W.CD_s,
        w = KITS[r.state.units.find((u) => u.id === id)!.champ]!.W.name;
      const ws = r.events.filter((e) => e.type === "cast_start" && e.unit_id === id && e.skill_id === w).map((e) => e.t);
      const kills = r.events.filter((e) => e.type === "death" && (e.killer_id === id || (e.assists as string[] | undefined)?.includes(id))).map((e) => e.t);
      return ws.slice(1).filter((t, i) => t - ws[i]! < cd - 1 && kills.some((k) => k > ws[i]! && k <= t)).length;
    };
    let withCard = 0;
    for (const seed of SEEDS) {
      withCard += early(run(seed, [timed([{ stat: "w_reset_on_takedown", v: 1, target: "owner", dur: 1e9 }])]));
      expect(early(run(seed, []))).toBe(0);
    }
    expect(withCard).toBeGreaterThan(0);
  });

  const rivalCard = (): CardSpec => ({
    id: "rc",
    owner: "jungle",
    trigger: { on: "rival_kill", role: "jungle" },
    effects: FX(),
    fail: { on: "rival_kills_holder", transfer: true, effects: [] },
  });

  it("transferred card gives working Q charge to red:jungle", () => {
    let transfers = 0,
      pairsAfter = 0;
    for (const seed of Array.from({ length: 60 }, (_, i) => i + 1)) {
      const r = run(seed, [rivalCard()]);
      const fire = r.events.find((e) => e.type === "card_fire" && e.card_id === "rc");
      if (!fire) continue;
      const who = String(fire.owner);
      const m = r.state.units.find((u) => u.id === who)!.card;
      expect(m?.q_charge).toBe(true);
      expect(m?.w_reset).toBe(true);
      const other = who === "blue:jungle" ? "red:jungle" : "blue:jungle";
      expect(r.state.units.find((u) => u.id === other)!.card?.q_charge).toBeUndefined();
      if (!fire.transferred) continue;
      transfers++;
      expect(who).toBe("red:jungle");
      pairsAfter += pairs(qCasts(r, who).filter((t) => t >= fire.t));
    }
    expect(transfers).toBeGreaterThan(0);
    expect(pairsAfter).toBeGreaterThan(0);
  });

  it("mirror match: first jungler kill decides both cards, one payout", () => {
    let n = 0;
    for (const seed of SEEDS) {
      const r = simulate({ ...arena(seed), cards: { blue: [rivalCard()], red: [rivalCard()] } });
      const first = r.events.find(
        (e) =>
          e.type === "death" &&
          ((e.unit_id === "blue:jungle" && e.killer_id === "red:jungle") ||
            (e.unit_id === "red:jungle" && e.killer_id === "blue:jungle")),
      );
      const fires = r.events.filter((e) => e.type === "card_fire" && e.card_id === "rc");
      const fails = r.events.filter((e) => e.type === "card_fail" && e.card_id === "rc");
      if (!first) {
        expect(fires.length + fails.length).toBe(0);
        continue;
      }
      n++;
      const winner = String(first.killer_id).split(":")[0];
      const loser = String(first.unit_id).split(":")[0];
      expect(fires).toHaveLength(1);
      expect(fires[0]).toMatchObject({ team: winner });
      expect(fires[0]!.t).toBeCloseTo(first.t, 5);
      expect(fails.some((e) => e.team === loser)).toBe(true);
      expect(fails.every((e) => e.t === first.t)).toBe(true);
    }
    expect(n).toBeGreaterThan(0);
  });
});
