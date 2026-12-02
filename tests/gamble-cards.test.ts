/**
 * Gamble cards, sim half: card stats (atk, as, crit, skill_crit, max_hp), slot-targeted debuffs,
 * enemy score, owner respawn_add, then triggers, deadlines, fail and up-front effects.
 * The Manager catalog comes later.
 */
import { describe, expect, it } from "vitest";
import { simulate, statsAtLevel as rawStats } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH, withKitPatch } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import type { CardEffect, CardSpec, CardTrigger } from "../sim/cards.js";
import { evaluateFight } from "../sim/ai/fight.js";
import { mergeConstants } from "../sim/constants.js";
import { emptyStatus } from "../sim/status.js";
import type { UnitState } from "../sim/types.js";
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

// Gamble triggers: every check below reads the event log, not the card runtime.
const NOOP: CardEffect[] = [{ stat: "dmg", v: 0, target: "owner" }];
const HOLDER = "blue:mid";
const ADC = "blue:adc"; // the usual multi-kill holder: mid rarely gets 3 kills in a life or 3 of one enemy

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const ofType = (evs: SimEvent[], type: string) => evs.filter((e) => e.type === type);
const deathsOf = (evs: SimEvent[]) => ofType(evs, "death");
const fires = (evs: SimEvent[]) => ofType(evs, "card_fire");
const fails = (evs: SimEvent[]) => ofType(evs, "card_fail");
const ids = (e: SimEvent) => [e.killer_id, ...(e.assists as string[])];
const unassisted = (e: SimEvent) => (e.assists as string[]).length === 0;

// One run per seed carries every observe-only card (no-op effects), so the sims are shared across tests.
const OBSERVERS: CardSpec[] = [
  card({ on: "solo_kill" }, NOOP, "solo"),
  card({ on: "solo_kill", by: 60 }, NOOP, "dl"),
  card({ on: "kills_before_death", n: 3 }, NOOP, "kbd", "adc"),
  card({ on: "fight_takedowns", n: 4 }, NOOP, "ft"),
  card({ on: "slot_kills", role: "top", n: 3 }, NOOP, "slot", "adc"),
];
const seen = new Map<number, SimEvent[]>();
const observed = (seed: number, id: string) => {
  // debug_pos adds per-tick `pos` events (digest-excluded) so the fight_takedowns test can re-derive fights.
  if (!seen.has(seed)) seen.set(seed, simulate({ ...arena(seed), debug_pos: true, cards: { blue: OBSERVERS, red: [] } }).events);
  const evs = seen.get(seed)!;
  return { evs, fires: fires(evs).filter((e) => e.card_id === id), fails: fails(evs).filter((e) => e.card_id === id) };
};
const SLOW = 180_000;

describe("gamble card triggers", () => {
  it("solo_kill fires only on an unassisted holder kill", () => {
    let total = 0;
    for (const seed of SEEDS) {
      const { evs, fires: fs } = observed(seed, "solo");
      for (const f of fs) {
        total++;
        expect(
          deathsOf(evs).some((d) => d.tick === f.tick && d.killer_id === HOLDER && unassisted(d)),
        ).toBe(true);
      }
    }
    expect(total).toBeGreaterThan(0);
  }, SLOW);

  it("deadline closes the card", () => {
    let failed = 0;
    for (const seed of SEEDS) {
      const { fires: f, fails: x } = observed(seed, "dl");
      for (const e of f) expect(e.t as number).toBeLessThanOrEqual(60);
      if (f.length) {
        expect(x).toHaveLength(0);
      } else {
        expect(x).toHaveLength(1);
        expect(x[0]!.t as number).toBeGreaterThanOrEqual(60 - 1e-6);
        expect(x[0]!.t as number).toBeLessThan(60.2);
        expect(x[0]).toMatchObject({ team: "blue", card_id: "dl", owner: HOLDER });
        failed++;
      }
    }
    expect(failed).toBeGreaterThan(0);
  }, SLOW);

  it("kills_before_death fires at the 3rd kill, before the first death", () => {
    let total = 0;
    for (const seed of SEEDS) {
      const { evs, fires: f } = observed(seed, "kbd");
      const ds = deathsOf(evs);
      const firstDeath = ds.find((d) => d.unit_id === ADC)?.tick as number | undefined;
      const kills = ds.filter((d) => d.killer_id === ADC && (firstDeath == null || (d.tick as number) < firstDeath));
      if (kills.length >= 3) {
        expect(f).toHaveLength(1);
        expect(f[0]!.tick).toBe(kills[2]!.tick);
        total++;
      } else {
        expect(f).toHaveLength(0);
      }
    }
    expect(total).toBeGreaterThan(0);
  }, SLOW);

  it("fight_takedowns counts per fight: fires the first tick the holder's current-fight takedowns reach n", () => {
    // Reference model from the log alone: fights come from evaluateFight on the logged positions (pos events) and the
    // death / respawn events (banish tracked from status_apply / status_expire; power stubs only feed an unused ratio); the count resets when a fight starts and only counts takedowns made during one.
    const firstReach = (seed: number, evs: SimEvent[], n: number) => {
      const c = mergeConstants(arena(seed).constants);
      const alive = new Map<string, boolean>();
      const banished = new Set<string>();
      const pos = new Map<number, SimEvent[]>();
      const other = new Map<number, SimEvent[]>();
      for (const e of evs) {
        const bag = e.type === "pos" ? pos : ["death", "respawn", "status_apply", "status_expire"].includes(e.type) ? other : null;
        if (bag) (bag.get(e.tick as number) ?? bag.set(e.tick as number, []).get(e.tick as number)!).push(e);
      }
      let inFight = false,
        tk: Record<string, number> = {};
      for (const tick of [...pos.keys()].sort((a, b) => a - b)) {
        for (const e of other.get(tick) ?? []) {
          if (e.kind === "banish") {
            if (e.type === "status_apply") banished.add(e.target_id as string);
            else banished.delete(e.target_id as string);
          } else if (e.type === "respawn") {
            alive.set(e.unit_id as string, true);
            banished.delete(e.unit_id as string);
          } else if (e.type === "death") {
            alive.set(e.unit_id as string, false);
            banished.delete(e.unit_id as string);
            if (e.killer_id != null && inFight) for (const id of ids(e) as string[]) tk[id] = (tk[id] ?? 0) + 1;
          }
        }
        const units = pos.get(tick)!.map(
          (e) =>
            ({ id: e.unit_id, team: (e.unit_id as string).split(":")[0], x: e.x, y: e.y, alive: alive.get(e.unit_id as string) ?? true, status: banished.has(e.unit_id as string) ? { ...emptyStatus(), effects: [{ kind: "banish", remaining: 1 }] } : emptyStatus(), stats: { atk: 1, as: 1, crit: 0 }, level: 1, hp: 1, max_hp: 1, champ: "" }) as unknown as UnitState,
        );
        const exists = evaluateFight(units, c, null).exists;
        if (exists && !inFight) tk = {};
        inFight = exists;
        if ((tk[HOLDER] ?? 0) >= n) return tick;
      }
      return null;
    };
    let fired = 0,
      spread = 0; // seeds where the holder has >= 4 takedowns in the match but never 4 in one fight
    for (const seed of SEEDS) {
      const { evs, fires: fs } = observed(seed, "ft");
      const want = firstReach(seed, evs, 4);
      expect(fs.map((e) => e.tick)).toEqual(want == null ? [] : [want]);
      const total = deathsOf(evs).filter((d) => ids(d).includes(HOLDER)).length;
      if (want != null) fired++;
      else if (total >= 4) spread++;
    }
    expect(fired).toBeGreaterThan(0);
    expect(spread).toBeGreaterThan(0);
  }, SLOW);

  it("duel won and lost", () => {
    let won = 0,
      lost = 0;
    for (const seed of SEEDS) {
      const withCard = run(seed, [
        {
          ...card({ on: "duel_won" }, NOOP),
          fail: { on: "duel_lost", effects: [{ stat: "respawn_add", v: 8, target: "owner" }] },
        },
      ]);
      const evs = withCard.events;
      const first = deathsOf(evs).find(
        (d) => unassisted(d) && d.killer_id != null && (d.killer_id === HOLDER || d.unit_id === HOLDER),
      );
      const f = fires(evs),
        x = fails(evs);
      if (!first) {
        expect(f.length + x.length).toBe(0);
      } else if (first.killer_id === HOLDER) {
        expect(f.map((e) => e.tick)).toEqual([first.tick]);
        expect(x).toHaveLength(0);
        won++;
      } else {
        expect(x.map((e) => e.tick)).toEqual([first.tick]);
        expect(f).toHaveLength(0);
        lost++;
        // The 8 s covers the death that lost the duel too, not just later deaths.
        const respawnAfter = (es: SimEvent[]) =>
          ofType(es, "respawn").find((e) => e.unit_id === HOLDER && (e.tick as number) > first.tick)?.t as number;
        const had = respawnAfter(evs),
          base = respawnAfter(run(seed, []).events);
        if (had != null && base != null) {
          expect(had - base).toBeGreaterThan(7.5);
          expect(had - base).toBeLessThan(8.5);
        }
      }
    }
    expect(won).toBeGreaterThan(0);
    expect(lost).toBeGreaterThan(0);
  }, SLOW);

  it("slot_kills fires on the holder's 3rd kill of that enemy slot (red:top)", () => {
    let total = 0;
    for (const seed of SEEDS) {
      const { evs, fires: f } = observed(seed, "slot");
      const kills = deathsOf(evs).filter((d) => d.killer_id === ADC && d.unit_id === "red:top");
      if (kills.length >= 3) {
        expect(f).toHaveLength(1);
        expect(f[0]!.tick).toBe(kills[2]!.tick);
        total++;
      } else {
        expect(f).toHaveLength(0);
      }
    }
    expect(total).toBeGreaterThan(0);
  }, SLOW);

  it("solo_capture needs the holder alone and a recent enemy at the point", () => {
    let total = 0;
    for (let seed = 1; seed <= 200 && total < 3; seed++) {
      const r = simulate({ ...arena(seed), debug_pos: true, cards: { blue: [card({ on: "solo_capture" }, NOOP)], red: [] } });
      const evs = r.events;
      const alive = (id: string, tick: number) => {
        let up = true;
        for (const e of evs) {
          if ((e.tick as number) > tick) break;
          if (e.type === "death" && e.unit_id === id) up = false;
          if (e.type === "respawn" && e.unit_id === id) up = true;
        }
        return up;
      };
      for (const f of fires(evs)) {
        total++;
        const cap = ofType(evs, "point_capture").find((e) => e.tick === f.tick && e.team === "blue");
        expect(cap).toBeDefined();
        const p = r.state.objectives!.find((o) => o.id === cap!.point)!;
        const inside = (e: SimEvent) => Math.hypot((e.x as number) - p.x, (e.y as number) - p.y) <= p.r + 1e-9;
        const pos = ofType(evs, "pos").filter((e) => (e.tick as number) <= (f.tick as number) && (e.t as number) >= (f.t as number) - 10 - 1e-9);
        const here = pos.filter((e) => e.tick === f.tick && inside(e) && alive(e.unit_id as string, f.tick as number));
        expect(here.filter((e) => (e.unit_id as string).startsWith("blue")).map((e) => e.unit_id)).toEqual([HOLDER]);
        expect(pos.some((e) => (e.unit_id as string).startsWith("red") && inside(e))).toBe(true);
      }
    }
    expect(total).toBeGreaterThan(0);
  }, 120_000);

  it("upfront applies from tick 1 even when the trigger never fires", () => {
    const r = run(11, [{ ...card({ on: "time", t: 9999 }, NOOP), upfront: [{ stat: "max_hp", v: -0.3, target: "owner" }] }]);
    const u = unit(r, HOLDER);
    const cap = statsAtLevel(u.champ, u.level).hp * 0.7;
    expect(fires(r.events)).toHaveLength(0);
    expect(u.max_hp).toBeCloseTo(cap, 5);
    const mine = hits(r.events).filter((e) => e.target_id === HOLDER);
    expect(mine.length).toBeGreaterThan(0);
    for (const e of mine) expect(e.hp_after as number).toBeLessThanOrEqual(cap);
  });

  it("repeat fail fires on each holder death until the cutoff", () => {
    let deathsSeen = 0,
      checked = 0;
    for (const seed of SEEDS) {
      const r = run(seed, [
        {
          ...card({ on: "time", t: 9999 }, NOOP),
          fail: { on: "holder_death", repeat: true, until: 120, effects: [{ stat: "score", v: 1, target: "enemy" }] },
        },
      ]);
      const early = deathsOf(r.events).filter((d) => d.unit_id === HOLDER && (d.t as number) < 120);
      expect(fails(r.events).map((e) => e.tick)).toEqual(early.map((d) => d.tick));
      if (early.length) {
        // Same sim until the first failure: the next red scoring event must read exactly one more.
        const T = early[0]!.tick as number;
        const reds = (evs: SimEvent[]) =>
          evs.filter((e) => e.team === "red" && e.score_after != null && (e.tick as number) > T);
        const next = reds(r.events)[0],
          was = reds(run(seed, []).events)[0];
        if (next && was && next.tick === was.tick) {
          expect((next.score_after as number) - (was.score_after as number)).toBe(1);
          checked++;
        }
      }
      deathsSeen += early.length;
    }
    expect(deathsSeen).toBeGreaterThan(0);
    expect(checked).toBeGreaterThan(0);
  }, SLOW);
});
