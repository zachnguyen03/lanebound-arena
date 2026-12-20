/**
 * Gamble v2 Spell Thief: the holder's R slot IS the victim's R (stolen_r), the 2:00 fail locks their own R,
 * and every stealable Ultimate runs without throwing.
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { KITS } from "../data/champions/kits.js";
import { abilityFor } from "../sim/ability_mods.js";
import { SPELL_THIEF_BLOCK } from "../sim/spell_thief_block.js";
import type { CardSpec } from "../sim/cards.js";
import type { SimEvent, UnitState } from "../sim/types.js";

const HOLDER = "blue:adc";
const of = (evs: SimEvent[], type: string) => evs.filter((e) => e.type === type);
const run = (seed: number, cards: CardSpec[]) =>
  simulate({
    ...evenOvrConfig(seed),
    objectives: { mode: "points" },
    teamfight: { ...TEAMFIGHT_R3 },
    attr_scaling: true,
    constants: { ...SANDBOX_CONSTANTS },
    kit_patch: SANDBOX_KIT_PATCH,
    cards: { blue: cards, red: [] },
  }).events;

const thief = (by = 120, s = 3): CardSpec => ({
  id: "spell-thief",
  owner: "adc",
  repeat: true,
  trigger: { on: "ult_kill", s, by },
  effects: [{ stat: "spell_steal", dur: 60, target: "owner" }],
  fail: { on: "deadline", effects: [{ stat: "r_lock", v: 20, target: "owner" }] },
});
/** Test-only: force a steal of `champ` at the first tick (production never sets effect.champ). */
const forced = (champ: string, dur = 1e9): CardSpec => ({
  id: "force",
  owner: "adc",
  trigger: { on: "time", t: 0 },
  effects: [{ stat: "spell_steal", dur, champ, target: "owner" }],
});
const rCasts = (evs: SimEvent[], unit = HOLDER) =>
  of(evs, "cast_start").filter((e) => e.unit_id === unit && Object.values(KITS).some((k) => k.R.name === e.skill_id));

describe("abilityFor with a stolen R", () => {
  it("returns the victim's R only for the R slot, then Overload mods apply on top, and expiry restores the own R", () => {
    const u = { champ: "huntress", card: { dmg: 1, taken: 1, ms: 1, cd: 1, abil: { r_cd: 0.5 } } } as unknown as UnitState;
    const own = abilityFor(u, "R");
    u.stolen_r = { champ: "maelis", until: 1e9 };
    const stolen = abilityFor(u, "R");
    expect(stolen.name).toBe(KITS.maelis!.R.name);
    expect(stolen.CD_s).toBeCloseTo(KITS.maelis!.R.CD_s * 1.5, 9);
    expect(abilityFor(u, "Q").name).toBe(KITS.huntress!.Q.name);
    u.stolen_r = undefined;
    expect(abilityFor(u, "R").name).toBe(own.name);
  });
});

/** Battlefield effects of the holder's casts of `rName`: skill-tagged hit/heal, or status/shield applied within 4 s of a cast start. */
const rEffects = (evs: SimEvent[], rName: string) => {
  const starts = rCasts(evs).filter((e) => e.skill_id === rName).map((e) => e.t);
  const near = (t: number) => starts.some((s) => t >= s - 1e-6 && t <= s + 4);
  return evs.filter(
    (e) =>
      e.source_id === HOLDER &&
      // batch 2: an ally Turncoat is a swap + damage reduction with no hit / status, so a swap counts as an effect.
      (e.type === "swap" ||
        (["hit", "heal", "channel_volley"].includes(e.type) && e.skill_id === rName) ||
        (["status_apply", "shield_apply"].includes(e.type) && near(e.t))),
  );
};

describe("Spell Thief smoke: every stealable Ultimate", () => {
  it.each(Object.keys(KITS))("stealing %s's R runs, is cast, and does something", (victim) => {
    if (SPELL_THIEF_BLOCK.has(victim)) return;
    const rName = KITS[victim]!.R.name;
    let casts = 0,
      effects = 0;
    // hobb: seeds 1-3 stopped casting R after the 2026-12-14 Top CC buff changed fight trajectories (5 casts over seeds 1-12), so give it more seeds.
    // kerrig, ivo: same after champion-setups batch 2 shifted fight trajectories (ally-aware Calder / Ivo / Torun AI).
    // vashti: same after the Ysol rework shifted the default lineup's early fight trajectories.
    for (const seed of ["hobb", "kerrig", "ivo", "vashti"].includes(victim) ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3]) {
      const evs = run(seed, [forced(victim)]);
      expect(of(evs, "spell_steal")[0]?.champ).toBe(victim);
      casts += rCasts(evs).filter((e) => e.skill_id === rName).length;
      effects += rEffects(evs, rName).length;
    }
    expect(casts).toBeGreaterThan(0);
    expect(effects).toBeGreaterThan(0);
  });

  it("a stolen Garrow Breach sets the holder's ballast travel window", () => {
    let set = 0;
    for (const seed of [1, 2, 3]) {
      const r = simulate({
        ...evenOvrConfig(seed),
        objectives: { mode: "points" },
        teamfight: { ...TEAMFIGHT_R3 },
        attr_scaling: true,
        constants: { ...SANDBOX_CONSTANTS },
        kit_patch: SANDBOX_KIT_PATCH,
        cards: { blue: [forced("garrow")], red: [] },
      });
      const u = r.state.units.find((x) => x.id === HOLDER);
      if (u?.breach_travel_until !== undefined) set++;
    }
    expect(set).toBeGreaterThan(0);
  });
});

describe("Spell Thief in play", () => {
  it("steal: R cast_start uses the victim's R for the steal's duration, then the holder's own", () => {
    let before = 0,
      after = 0;
    for (const seed of [1, 2, 3, 4]) {
      const evs = run(seed, [forced("maelis", 40)]);
      const until = Number(of(evs, "spell_steal")[0]!.until);
      for (const c of rCasts(evs)) {
        if (c.t < until - 1e-6) {
          expect(c.skill_id).toBe(KITS.maelis!.R.name);
          before++;
        } else {
          expect(c.skill_id).toBe(KITS.huntress!.R.name);
          after++;
        }
      }
    }
    expect(before).toBeGreaterThan(0);
    expect(after).toBeGreaterThan(0);
  });

  it("ult_kill + spell_steal: card_fire and spell_steal land together on the kill, naming the victim's champion", () => {
    let checked = 0;
    for (let seed = 1; seed <= 40 && checked < 2; seed++) {
      const evs = run(seed, [thief()]);
      const steal = of(evs, "spell_steal")[0];
      if (!steal) continue;
      checked++;
      const fire = of(evs, "card_fire").find((e) => e.card_id === "spell-thief")!;
      const death = of(evs, "death").find((d) => d.unit_id === steal.victim && d.killer_id === HOLDER && d.t === fire.t)!;
      expect(death).toBeTruthy();
      expect(steal).toMatchObject({ owner: HOLDER, t: fire.t });
      expect(Number(steal.until)).toBeCloseTo(fire.t + 60, 6);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("deadline at 120 without trigger: card_fail and the holder casts no R for 20 s", () => {
    let checked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const evs = run(seed, [thief(120)]);
      if (of(evs, "card_fire").some((e) => e.card_id === "spell-thief")) continue;
      checked++;
      const fail = of(evs, "card_fail").find((e) => e.card_id === "spell-thief")!;
      expect(fail).toBeTruthy();
      // AI decisions run before card phase 11 on a tick, so a cast_start at exactly fail.t is legal;
      // the lock blocks the next 20 s after that tick.
      expect(rCasts(evs).filter((c) => c.t > fail.t + 1e-6 && c.t < fail.t + 20 - 1e-6)).toEqual([]);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("a repeat Spell Thief that fired before 2:00 can steal again after 2:00 (R1: deadline ignored once fired)", () => {
    let late = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const evs = run(seed, [thief(120)]);
      const fires = of(evs, "card_fire").filter((e) => e.card_id === "spell-thief");
      if (fires.length >= 2 && fires[0]!.t < 120 && fires.some((f) => f.t > 120)) {
        late++;
        expect(of(evs, "card_fail").some((e) => e.card_id === "spell-thief")).toBe(false);
        expect(of(evs, "spell_steal").length).toBe(fires.length);
      }
    }
    expect(late).toBeGreaterThan(0);
  });

  it("each qualifying ult-kill is its own rising edge (one card_fire per kill)", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const evs = run(seed, [thief(1e9)]);
      const fires = of(evs, "card_fire").filter((e) => e.card_id === "spell-thief");
      const times = fires.map((f) => f.t);
      expect(new Set(times).size).toBe(times.length);
      for (const f of fires) expect(of(evs, "death").some((d) => d.killer_id === HOLDER && d.t === f.t)).toBe(true);
    }
  });

  it("holder dies while holding a stolen R: keeps it on respawn until `until`", () => {
    let checked = 0;
    for (let seed = 1; seed <= 40 && checked < 3; seed++) {
      const evs = run(seed, [forced("maelis")]);
      const death = of(evs, "death").find((d) => d.unit_id === HOLDER);
      if (!death) continue;
      const after = rCasts(evs).filter((c) => c.t > Number(death.respawn_at));
      if (!after.length) continue;
      checked++;
      for (const c of after) expect(c.skill_id).toBe(KITS.maelis!.R.name);
    }
    expect(checked).toBeGreaterThan(0);
  });
});
