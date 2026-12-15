/**
 * Gamble v2 Selfless Pact effects: mirror_support (heal/shield copied to lowest-HP ally) and ally_recast (R cast twice).
 */
import { describe, expect, it } from "vitest";
import { simulate, digestEvents } from "../sim/index.js";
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
      const r = run(seed);
      const ev = r.events.filter((e) => e.type === "heal" && e.source_id === HOLDER && e.t > 1);
      const deaths = r.events.filter((e) => e.type === "death" && String(e.unit_id).startsWith("blue:") && e.unit_id !== HOLDER);
      const aliveAlliesAt = (t: number) =>
        ["blue:top", "blue:jungle", "blue:mid", "blue:adc"].filter(
          (id) => !deaths.some((d) => d.unit_id === id && d.t <= t && Number(d.respawn_at) > t),
        ).length;
      // Per tick the emitted heals are (original, mirror) adjacent pairs: equal raw, distinct targets, mirror never the holder.
      const byT = new Map<number, typeof ev>();
      for (const e of ev) byT.set(e.t, [...(byT.get(e.t) ?? []), e]);
      for (const [t, g] of byT) {
        if (g.length % 2 || aliveAlliesAt(t) < 2) continue; // an original with no distinct eligible ally to mirror to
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

  it("each holder R cast_end gets one echo:true R 0.8 s later, aimed at the chosen ally (circle_point R)", () => {
    const rName = KITS[run(1).state.units.find((u) => u.id === HOLDER)!.champ]!.R.name;
    expect(KITS[run(1).state.units.find((u) => u.id === HOLDER)!.champ]!.R.shape).toBe("circle_point");
    let casts = 0,
      echoesTotal = 0;
    for (const seed of SEEDS) {
      const r = run(seed);
      const ends = r.events.filter((e) => e.type === "cast_end" && e.unit_id === HOLDER && e.skill_id === rName && e.echo !== true && e.t > 1);
      const echoes = r.events.filter((e) => e.type === "cast_start" && e.unit_id === HOLDER && e.skill_id === rName && e.echo === true);
      echoesTotal += echoes.length;
      const holderDied = (t: number) => r.events.some((e) => e.type === "death" && e.unit_id === HOLDER && e.t > t - 1e-9 && e.t <= t + 0.8 + 0.06);
      for (const end of ends) {
        const m = echoes.filter((e) => Math.abs(e.t - (end.t + 0.8)) < 0.06);
        if (m.length === 0) {
          // Only acceptable when the holder died, no ally was alive at fire time, or the match ended first.
          const alive = r.events.filter((e) => e.type === "death" && e.t <= end.t + 0.8).map((e) => e.unit_id);
          const allyAlive = ["top", "jungle", "mid", "adc"].some((sl) => !alive.includes(`blue:${sl}`));
          expect(holderDied(end.t) || !allyAlive || end.t + 0.8 > r.state.t - 0.1).toBe(true);
          continue;
        }
        casts++;
        expect(m).toHaveLength(1);
        const fire = r.events.find((f) => f.type === "card_fire" && f.card_id === "selfless-pact" && f.t === m[0]!.t)!;
        expect(fire.ally_id).not.toBe(HOLDER);
        expect(String(fire.ally_id).startsWith("blue:")).toBe(true);
        expect(m[0]!.x).toBe(fire.ally_x);
        expect(m[0]!.y).toBe(fire.ally_y);
      }
      expect(echoes.length).toBeLessThanOrEqual(ends.length);
    }
    expect(echoesTotal).toBeGreaterThan(0);
    expect(casts).toBeGreaterThan(0);
  });

  it("without ally_recast there are no echo casts (RED check)", () => {
    const c = card();
    c.effects = c.effects.filter((e) => e.stat !== "ally_recast");
    for (const seed of SEEDS.slice(0, 5)) expect(run(seed, [c]).events.some((e) => e.type === "cast_start" && e.echo === true)).toBe(false);
  });

  const withSupport = (champ: string, seed: number, cards: CardSpec[] = [card()]) =>
    simulate({ ...arena(seed), blue: { ...arena(seed).blue, picks: [...arena(seed).blue.picks.slice(0, 4), champ] }, cards: { blue: cards, red: [] } });
  const recasts = (r: ReturnType<typeof run>, rName: string) =>
    r.events.filter((e) => e.type === "cast_start" && e.unit_id === HOLDER && e.skill_id === rName && e.echo === true);

  it("Wenna recast: Bramble Sanctuary heals + DR on the ally, centred on it", () => {
    let n = 0;
    for (const seed of SEEDS) {
      const r = withSupport("wenna", seed);
      for (const e of recasts(r, KITS.wenna!.R.name)) {
        const ally = String(r.events.find((f) => f.type === "card_fire" && f.card_id === "selfless-pact" && f.t === e.t)!.ally_id);
        expect(r.events.some((f) => f.type === "dr_buff" && f.skill_id === KITS.wenna!.R.name && f.unit_id === ally && f.t === e.t)).toBe(true);
        expect(r.events.some((f) => f.type === "heal" && f.skill_id === KITS.wenna!.R.name && f.target_id === ally && f.t >= e.t && f.t <= e.t + 0.1)).toBe(true);
        n++;
      }
    }
    expect(n).toBeGreaterThan(0);
  });

  it("Yarrow recast: Harvest Moon buff lands on the ally", () => {
    let n = 0;
    for (const seed of SEEDS) {
      const r = withSupport("yarrow", seed);
      for (const e of recasts(r, KITS.yarrow!.R.name)) {
        const ally = String(r.events.find((f) => f.type === "card_fire" && f.card_id === "selfless-pact" && f.t === e.t)!.ally_id);
        expect(r.events.some((f) => f.type === "as_buff" && f.unit_id === ally && f.t === e.t)).toBe(true);
        n++;
      }
    }
    expect(n).toBeGreaterThan(0);
  });

  it("recast + Echo Chamber events stay canonical (no target_id: undefined)", () => {
    const c = card();
    c.effects.push({ stat: "echo_ult", v: 0.6, target: "owner", dur: 1e9 });
    let echoes = 0;
    for (const seed of SEEDS.slice(0, 5)) {
      // huntress: cone R, so the recast is ground-targeted (target_id null)
      const r = withSupport("huntress", seed, [c]);
      expect(() => digestEvents(r.events)).not.toThrow();
      echoes += r.events.filter((e) => e.type === "cast_start" && e.echo === true && e.target_id === undefined).length;
    }
    expect(echoes).toBeGreaterThan(0);
  });
});
