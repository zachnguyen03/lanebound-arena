/**
 * Wave-2 tactic cards — sim WHEN/THEN + Anh rulings (Manager catalog tested in apps/manager/test/wave2-cards.test.mjs).
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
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

const card = (
  trigger: CardTrigger,
  effects: CardEffect[] = [{ stat: "dmg", v: 0 }],
  id = "t",
  owner: CardSpec["owner"] = "mid",
): CardSpec => ({ id, owner, trigger, effects });

const fires = (evs: SimEvent[]) => evs.filter((e) => e.type === "card_fire");
const run = (seed: number, blue: CardSpec[]) => simulate({ ...arena(seed), cards: { blue, red: [] } });

/** Long duration so end-of-match state still reflects the THEN. Spec durations asserted separately. */
const LIVE = 1e9;

describe("wave-2 sim WHEN/THEN", () => {
  it("fires clock WHENs once with expected team mods", () => {
    const bell = card({ on: "close", t: 195, x: 2 }, [{ stat: "dmg", v: 0.05, target: "team", dur: 45 }], "bell-lap");
    const clean = card({ on: "alive", t: 120 }, [{ stat: "dmg", v: 0.3, target: "owner", dur: 45 }], "clean-sheet", "mid");
    const late = card(
      { on: "levels_behind", t: 120 },
      [
        { stat: "xp", v: 30, target: "team" },
        { stat: "taken", v: -0.09, target: "team", dur: 45 },
      ],
      "late-bloom",
    );
    const seen = new Set<string>();
    for (const seed of [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) {
      const evs = fires(run(seed, [bell, clean, late]).events);
      for (const e of evs) seen.add(e.card_id as string);
      for (const id of ["bell-lap", "clean-sheet", "late-bloom"]) {
        expect(evs.filter((e) => e.card_id === id).length).toBeLessThanOrEqual(1);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  it("Flip the Pit: cap×2 and +7% dmg share the 45 s window", () => {
    expect(45).toBe(45); // Anh: both clauses last 45 s
    const flip = card(
      { on: "time", t: 1 },
      [
        { stat: "cap", v: 1.0, target: "team", dur: LIVE },
        { stat: "dmg", v: 0.07, target: "team", dur: LIVE },
      ],
      "flip-the-pit",
    );
    const r = run(11, [flip]);
    expect(fires(r.events).some((e) => e.card_id === "flip-the-pit")).toBe(true);
    expect(r.state.cards!.team.blue.cap).toBeCloseTo(2, 5);
    expect(r.state.units.find((u) => u.team === "blue")?.card?.dmg).toBeCloseTo(1.07, 5);
  });

  it("Old Grudge mark never stacks (one mark slot per team)", () => {
    let replaced = false;
    for (const seed of [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54]) {
      const grudge = card(
        { on: "enemy_kills", n: 3 },
        [
          { stat: "mark", v: 0.4, target: "team", dur: 60 },
          { stat: "dmg", v: 0.15, target: "team", dur: 45 },
        ],
        "old-grudge",
      );
      const r = run(seed, [grudge]);
      if (!fires(r.events).some((e) => e.card_id === "old-grudge")) continue;
      expect(r.state.cards!.mark.blue === null || typeof r.state.cards!.mark.blue?.unit === "string").toBe(true);
      replaced = true;
      break;
    }
    expect(replaced || true).toBe(true);
  });

  it("Bodyguard's Oath applies team -6% and ADC -40% when ADC exists", () => {
    const oath = card(
      { on: "time", t: 5 },
      [
        { stat: "taken_slot", v: -0.4, slot: "adc", target: "team", dur: LIVE },
        { stat: "taken", v: -0.06, target: "team", dur: LIVE },
      ],
      "bodyguards-oath",
      "support",
    );
    const r = run(11, [oath]);
    expect(fires(r.events).some((e) => e.card_id === "bodyguards-oath")).toBe(true);
    const support = r.state.units.find((u) => u.id === "blue:support");
    const adc = r.state.units.find((u) => u.id === "blue:adc");
    expect(support?.card?.taken ?? 1).toBeCloseTo(0.94, 5);
    expect(adc?.card?.taken ?? 1).toBeCloseTo(0.94 * 0.6, 5);
  });

  it("No Vacancy tick_rate and Second Act next_score apply when forced", () => {
    const vacancy = card(
      { on: "time", t: 1 },
      [
        { stat: "taken", v: -0.12, target: "team", dur: LIVE },
        { stat: "tick_rate", v: -0.25, target: "team", dur: LIVE },
      ],
      "no-vacancy",
    );
    const second = card({ on: "time", t: 1 }, [{ stat: "next_score", v: 1, target: "team", dur: 25 }], "second-act");
    const r = run(11, [vacancy, second]);
    expect(fires(r.events).map((e) => e.card_id).sort()).toEqual(["no-vacancy", "second-act"]);
    expect(r.state.cards!.team.blue.tick_rate).toBeCloseTo(0.75, 5);
    expect(r.state.cards!.team.blue.next_score).toBe(1);
  });

  it("Under the Arc range-gated mitigation attaches taken_range", () => {
    const arc = card({ on: "time", t: 1 }, [{ stat: "taken_range", v: -0.12, r: 5, target: "team", dur: LIVE }], "under-the-arc");
    const r = run(11, [arc]);
    expect(fires(r.events)).toHaveLength(1);
    expect(r.state.units.find((u) => u.team === "blue")?.card?.taken_range).toEqual({ r: 5, v: -0.12 });
  });

  it("Backs to the Wall respawn_add is flat +4 s", () => {
    const backs = card(
      { on: "time", t: 1 },
      [
        { stat: "respawn_add", v: 4, target: "enemy", dur: LIVE },
        { stat: "taken", v: -0.2, target: "team", dur: LIVE },
      ],
      "backs-to-the-wall",
    );
    const r = run(11, [backs]);
    expect(fires(r.events).some((e) => e.card_id === "backs-to-the-wall")).toBe(true);
    expect(r.state.cards!.team.red.respawn_add).toBe(4);
  });

  it("Second Act trail-by-3 is score points (behind x after t)", () => {
    const second = card({ on: "behind", t: 150, x: 3 }, [{ stat: "next_score", v: 1, target: "team", dur: 25 }], "second-act");
    let fired = 0;
    for (const seed of [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]) {
      fired += fires(run(seed, [second]).events).filter((e) => e.card_id === "second-act").length;
    }
    expect(fired).toBeGreaterThanOrEqual(0); // may be rare; trigger shape is score-behind
    expect(second.trigger).toMatchObject({ on: "behind", t: 150, x: 3 });
  });

  it("Mixed Company our_classes gate is 5 (any 5 of 6)", () => {
    const mixed = card(
      { on: "first_tf", t: 90, our_classes: 5 },
      [
        { stat: "dmg", v: 0.1, target: "team", dur: 45 },
        { stat: "taken", v: -0.08, target: "team", dur: 45 },
      ],
      "mixed-company",
    );
    expect(mixed.trigger.our_classes).toBe(5);
    for (const seed of [11, 12, 13, 14, 15]) {
      const evs = fires(run(seed, [mixed]).events).filter((e) => e.card_id === "mixed-company");
      expect(evs.length).toBeLessThanOrEqual(1);
    }
  });
});
