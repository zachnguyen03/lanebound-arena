import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { KITS } from "../data/champions/kits.js";
import { abilityBaseRaw } from "../sim/formula.js";
import { underBreak } from "../sim/status.js";
import { statsAtLevel } from "../sim/stats.js";
import type { MatchConfig, UnitId } from "../sim/types.js";

const ALL_SLOTS: UnitId[] = [
  "blue:top",
  "blue:jungle",
  "blue:mid",
  "blue:adc",
  "blue:support",
  "red:top",
  "red:jungle",
  "red:mid",
  "red:adc",
  "red:support",
];

function scenario(
  overrides: NonNullable<MatchConfig["unit_overrides"]>,
  scripted_casts: NonNullable<MatchConfig["scripted_casts"]> = [],
  matchT = 6.0,
): MatchConfig {
  const unit_overrides: NonNullable<MatchConfig["unit_overrides"]> = {};
  for (const id of ALL_SLOTS) {
    if (overrides[id]) {
      unit_overrides[id] = {
        level: 7,
        spawn_shield_until: 0,
        auto_next_start_t: 999,
        ...overrides[id],
      };
    } else {
      const isBlue = id.startsWith("blue:");
      unit_overrides[id] = {
        x: isBlue ? 0.5 : 31.5,
        y: 0.5,
        level: 1,
        spawn_shield_until: 0,
        auto_next_start_t: 999,
      };
    }
  }
  return {
    ...evenOvrConfig(20261215),
    ai_enabled: false,
    forced_clock_end: true,
    constants: { MATCH_T: matchT },
    unit_overrides,
    scripted_casts,
  };
}

describe("Phase 2 — Champion Counterplay Reworks", () => {
  it("1. Kerrig: Q & R apply 3.5s Break (disables Brannoch Bedrock); W does not; R (0.45s) does not self-break", () => {
    const kerrig: UnitId = "blue:mid";
    const bran: UnitId = "red:top";
    const ally: UnitId = "blue:adc";

    // Brannoch at 40% HP so Bedrock (+25 PRes/MRes) is active unless Broken.
    const branStats = statsAtLevel("brannoch", 7);
    const lowHp = Math.floor(branStats.hp * 0.4);

    // Run A: Kerrig Q breaks Brannoch, then Huntress Q hits Broken Brannoch.
    const rBroken = simulate(
      scenario(
        {
          [kerrig]: { champ: "kerrig", x: 10, y: 8 },
          [ally]: { champ: "huntress", x: 10, y: 10 },
          [bran]: { champ: "brannoch", x: 13, y: 8, hp: lowHp },
        },
        [
          { tick: 2, source_id: kerrig, skill: "Q", target_id: bran, force_hit: true },
          { tick: 10, source_id: ally, skill: "Q", target_id: bran, force_hit: true },
          { tick: 16, source_id: kerrig, skill: "R", target_id: bran, force_hit: true },
        ],
      ),
    );

    // Run B: No Kerrig Q — Huntress Q hits Brannoch with Bedrock active.
    const rBedrock = simulate(
      scenario(
        {
          [ally]: { champ: "huntress", x: 10, y: 10 },
          [bran]: { champ: "brannoch", x: 13, y: 8, hp: lowHp },
        },
        [{ tick: 10, source_id: ally, skill: "Q", target_id: bran, force_hit: true }],
      ),
    );

    // Q and R both applied Break to Brannoch.
    const branBreaks = rBroken.events.filter(
      (e) => e.type === "status_apply" && e.target_id === bran && e.kind === "break",
    );
    expect(branBreaks.length).toBeGreaterThanOrEqual(2);
    expect(branBreaks[0]!.raw_duration).toBeCloseTo(3.5, 6);

    // Huntress Q dealt strictly more mitigated damage against Broken Brannoch (Bedrock disabled).
    const hitBroken = rBroken.events.find(
      (e) => e.type === "hit" && e.source_id === ally && e.target_id === bran,
    )!;
    const hitBedrock = rBedrock.events.find(
      (e) => e.type === "hit" && e.source_id === ally && e.target_id === bran,
    )!;
    expect(hitBroken.mitigated as number).toBeGreaterThan(hitBedrock.mitigated as number);

    // Kerrig R has 0.45s cast_s, does NOT self-break Kerrig, and still sets 2.8s commitment.
    expect(KITS.kerrig!.R.cast_s).toBe(0.45);
    const kerrigSelfBreaks = rBroken.events.filter(
      (e) => e.type === "status_apply" && e.target_id === kerrig && e.kind === "break",
    );
    expect(kerrigSelfBreaks.length).toBe(0);
    const kerrigUnit = rBroken.state.units.find((u) => u.id === kerrig)!;
    expect(underBreak(kerrigUnit.status, 2.5)).toBe(false);
    expect(kerrigUnit.commit_until).toBeGreaterThan(2.5);

    // Kerrig W does NOT apply Break (skills: ["Q", "R"]).
    const rW = simulate(
      scenario(
        {
          [kerrig]: { champ: "kerrig", x: 12, y: 8 },
          [bran]: { champ: "brannoch", x: 13, y: 8, hp: 5000 },
        },
        [{ tick: 2, source_id: kerrig, skill: "W", target_id: bran, force_hit: true }],
      ),
    );
    expect(
      rW.events.filter((e) => e.type === "status_apply" && e.target_id === bran && e.kind === "break"),
    ).toHaveLength(0);
  });

  it("2. Sedge: Q (Bog Wilt) applies 45% Grievous for 4.0s, cutting Wenna R heal by 45%", () => {
    const sedge: UnitId = "blue:jungle";
    const wenna: UnitId = "red:support";
    const target: UnitId = "red:top";

    const rAnti = simulate(
      scenario(
        {
          [sedge]: { champ: "sedge", x: 10, y: 8 },
          [wenna]: { champ: "wenna", x: 15, y: 8 },
          [target]: { champ: "brannoch", x: 13, y: 8, hp: 500 },
        },
        [
          { tick: 2, source_id: sedge, skill: "Q", target_id: target, force_hit: true },
          { tick: 12, source_id: wenna, skill: "R", target_id: target, force_hit: true },
        ],
      ),
    );

    const rBase = simulate(
      scenario(
        {
          [sedge]: { champ: "maelis", x: 10, y: 8 },
          [wenna]: { champ: "wenna", x: 15, y: 8 },
          [target]: { champ: "brannoch", x: 13, y: 8, hp: 500 },
        },
        [
          { tick: 2, source_id: sedge, skill: "Q", target_id: target, force_hit: true },
          { tick: 12, source_id: wenna, skill: "R", target_id: target, force_hit: true },
        ],
      ),
    );

    const grievous = rAnti.events.find(
      (e) => e.type === "status_apply" && e.target_id === target && e.kind === "grievous",
    );
    expect(grievous).toBeDefined();
    expect(grievous!.raw_duration).toBeCloseTo(4.0, 6);

    const healAnti = rAnti.events.find(
      (e) => e.type === "heal" && e.source_id === wenna && e.target_id === target,
    )!;
    const healBase = rBase.events.find(
      (e) => e.type === "heal" && e.source_id === wenna && e.target_id === target,
    )!;
    expect(healAnti.applied as number).toBeCloseTo((healBase.applied as number) * 0.55, 2);
  });

  it("3. Rhedan: Q (Hullbreaker) shatters 100% of Torun's shield and deals +20% bonus damage", () => {
    const rhedan: UnitId = "blue:top";
    const torun: UnitId = "red:jungle";

    // Run A: Torun pops W shield, then Rhedan Q hits shielded Torun.
    const rShielded = simulate(
      scenario(
        {
          [rhedan]: { champ: "rhedan", x: 11, y: 8 },
          [torun]: { champ: "torun", x: 13, y: 8, hp: 5000 },
        },
        [
          { tick: 2, source_id: torun, skill: "W", target_id: torun, force_hit: true },
          { tick: 10, source_id: rhedan, skill: "Q", target_id: torun, force_hit: true },
        ],
      ),
    );

    // Run B: Unshielded Torun hit by Rhedan Q.
    const rPlain = simulate(
      scenario(
        {
          [rhedan]: { champ: "rhedan", x: 11, y: 8 },
          [torun]: { champ: "torun", x: 13, y: 8, hp: 5000 },
        },
        [{ tick: 10, source_id: rhedan, skill: "Q", target_id: torun, force_hit: true }],
      ),
    );

    const hitShielded = rShielded.events.find(
      (e) => e.type === "hit" && e.source_id === rhedan && e.target_id === torun,
    )!;
    const hitPlain = rPlain.events.find(
      (e) => e.type === "hit" && e.source_id === rhedan && e.target_id === torun,
    )!;

    // 100% shield stripped before absorption -> shield_absorbed is 0, and raw/mitigated is +20%.
    expect(hitShielded.shield_absorbed).toBe(0);
    expect(hitShielded.mitigated as number).toBeCloseTo((hitPlain.mitigated as number) * 1.2, 2);
    const breakEv = rShielded.events.find(
      (e) => e.type === "shield_break" && e.source_id === rhedan && e.target_id === torun,
    );
    expect(breakEv).toBeDefined();
    expect(breakEv!.stripped as number).toBeGreaterThan(0);
  });

  it("4. Tarq: Grapple-Sure empowered auto after W/R deals +6% target max HP bonus", () => {
    const tarq: UnitId = "blue:adc";
    const tank: UnitId = "red:top";
    const squishy: UnitId = "red:mid";

    expect(KITS.tarq!.passive.grapple_bonus?.target_max_hp).toBe(0.06);
    expect(KITS.tarq!.W.empower_autos?.bonus.target_max_hp).toBe(0.06);
    expect(KITS.tarq!.R.empower_autos?.bonus.target_max_hp).toBe(0.06);

    const runEmpoweredAuto = (targetChamp: string, targetId: UnitId) =>
      simulate(
        scenario(
          {
            [tarq]: {
              champ: "tarq",
              x: 10,
              y: 8,
              auto_next_start_t: 0.6,
            },
            [targetId]: { champ: targetChamp, x: 14, y: 8, hp: 5000 },
          },
          [{ tick: 1, source_id: tarq, skill: "W", aim_x: 11, aim_y: 8 }],
          2.0,
        ),
      );

    const rTank = runEmpoweredAuto("brannoch", tank);
    const rSquishy = runEmpoweredAuto("maelis", squishy);

    const hitTank = rTank.events.find(
      (e) => e.type === "hit" && e.source_id === tarq && e.skill_id === "auto",
    )!;
    const hitSquishy = rSquishy.events.find(
      (e) => e.type === "hit" && e.source_id === tarq && e.skill_id === "auto",
    )!;

    const tankMaxHp = statsAtLevel("brannoch", 7).hp;
    const squishyMaxHp = statsAtLevel("maelis", 7).hp;
    const expectedDiff = (tankMaxHp - squishyMaxHp) * 0.06;
    expect((hitTank.raw as number) - (hitSquishy.raw as number)).toBeCloseTo(expectedDiff, 2);
  });

  it("5. Helvar: Q (Fracture) shreds 20% MRes for 4.0s, boosting follow-up magic damage", () => {
    const helvar: UnitId = "blue:mid";
    const bran: UnitId = "red:top";

    const r = simulate(
      scenario(
        {
          [helvar]: { champ: "helvar", x: 10, y: 8 },
          [bran]: { champ: "brannoch", x: 14, y: 8, hp: 5000 },
        },
        [
          { tick: 2, source_id: helvar, skill: "Q", target_id: bran, force_hit: true },
          { tick: 14, source_id: helvar, skill: "R", target_id: bran, force_hit: true },
        ],
      ),
    );

    const rNoShred = simulate(
      scenario(
        {
          [helvar]: { champ: "helvar", x: 10, y: 8 },
          [bran]: { champ: "brannoch", x: 14, y: 8, hp: 5000 },
        },
        [{ tick: 14, source_id: helvar, skill: "R", target_id: bran, force_hit: true }],
      ),
    );

    const shred = r.events.find(
      (e) => e.type === "status_apply" && e.target_id === bran && e.kind === "shred",
    );
    expect(shred).toBeDefined();
    expect(shred!.raw_duration).toBeCloseTo(4.0, 6);

    const rHitShred = r.events.find(
      (e) => e.type === "hit" && e.source_id === helvar && e.skill_id === KITS.helvar!.R.name,
    )!;
    const rHitPlain = rNoShred.events.find(
      (e) => e.type === "hit" && e.source_id === helvar && e.skill_id === KITS.helvar!.R.name,
    )!;

    const baseMres = statsAtLevel("brannoch", 7).mres;
    const expectedRatio = (100 + baseMres) / (100 + baseMres * 0.8);
    expect((rHitShred.mitigated as number) / (rHitPlain.mitigated as number)).toBeCloseTo(
      expectedRatio,
      3,
    );
  });

  it("6. Fenwick: Lantern-Lit (3.5s, lit_reveals_smoke) reveals Calder inside Smoke Drink", () => {
    const fenwick: UnitId = "blue:jungle";
    const ally: UnitId = "blue:support";
    const calder: UnitId = "red:mid";

    expect(KITS.fenwick!.passive.lantern_lit_dur_s).toBe(3.5);
    expect(KITS.fenwick!.passive.lit_reveals_smoke).toBe(true);

    // Calder pops W smoke at tick 2, then hits Fenwick with Q at tick 5 (within 3.0 tiles),
    // triggering Fenwick's Lantern-Lit (3.5s, lit_reveals_smoke). Ysol outside smoke can then hit Calder with Q.
    const rRevealed = simulate(
      scenario(
        {
          [fenwick]: { champ: "fenwick", x: 11.5, y: 8, hp: 5000 },
          [ally]: { champ: "ysol", x: 9, y: 8 },
          [calder]: { champ: "calder", x: 14, y: 8, hp: 5000 },
        },
        [
          { tick: 2, source_id: calder, skill: "W", aim_x: 14, aim_y: 8 },
          { tick: 5, source_id: calder, skill: "Q", aim_x: 11.5, aim_y: 8, force_hit: true },
          { tick: 12, source_id: ally, skill: "Q", target_id: calder, force_hit: true },
        ],
      ),
    );

    const allyHit = rRevealed.events.find(
      (e) => e.type === "hit" && e.source_id === ally && e.target_id === calder,
    );
    expect(allyHit).toBeDefined();

    // Without Lantern-Lit, Calder's smoke blocks Ysol's targeted Q from outside.
    const rHidden = simulate(
      scenario(
        {
          [ally]: { champ: "ysol", x: 9, y: 8 },
          [calder]: { champ: "calder", x: 14, y: 8, hp: 5000 },
        },
        [
          { tick: 2, source_id: calder, skill: "W", aim_x: 14, aim_y: 8 },
          { tick: 12, source_id: ally, skill: "Q", target_id: calder, force_hit: true },
        ],
      ),
    );
    expect(
      rHidden.events.find((e) => e.type === "hit" && e.source_id === ally && e.target_id === calder),
    ).toBeUndefined();
  });

  it("7. Tavi: W (Salt Ring) pulse grounds enemies for 1.0s and blocks dashes", () => {
    const tavi: UnitId = "blue:mid";
    const tarq: UnitId = "red:adc";

    expect(KITS.tavi!.W.ground_on_pulse).toEqual({ duration_s: 1.0, school: "magic" });

    // Tavi casts W at tick 2 (cast_s 0.3 -> lands at t=0.5, first pulse at t=1.0 -> tick 10).
    // Tarq attempts W (Rope Swing, self_dash) at tick 12 while grounded -> blocked!
    const r = simulate(
      scenario(
        {
          [tavi]: { champ: "tavi", x: 10, y: 8 },
          [tarq]: { champ: "tarq", x: 13, y: 8, hp: 5000 },
        },
        [
          { tick: 2, source_id: tavi, skill: "W", aim_x: 13, aim_y: 8 },
          { tick: 12, source_id: tarq, skill: "W", aim_x: 16, aim_y: 8 },
        ],
        3.0,
      ),
    );

    const grounded = r.events.find(
      (e) => e.type === "status_apply" && e.target_id === tarq && e.kind === "grounded",
    );
    expect(grounded).toBeDefined();
    expect(grounded!.raw_duration).toBeCloseTo(1.0, 6);

    // Tarq's dash was blocked while grounded (no cast_start for Rope Swing).
    const tarqDash = r.events.find(
      (e) => e.type === "cast_start" && e.unit_id === tarq && e.skill_id === KITS.tarq!.W.name,
    );
    expect(tarqDash).toBeUndefined();
  });

  it("8. Ves: R (Eye of the Gale) pulse grounds enemies for 0.8s, blocks dashes, and deals updated damage", () => {
    const ves: UnitId = "blue:support";
    const tarq: UnitId = "red:adc";

    expect(KITS.ves!.R.ground_on_pulse).toEqual({ duration_s: 0.8, school: "magic" });
    expect(KITS.ves!.R.damage).toEqual({ base: 18, pow: 0.12 });

    // Ves casts R at tick 2 (cast_s 0.5 -> lands at t=0.7, first pulse at t=0.7/1.2).
    // Tarq attempts W (Rope Swing, self_dash) at tick 14 while grounded -> blocked!
    const r = simulate(
      scenario(
        {
          [ves]: { champ: "ves", x: 10, y: 8 },
          [tarq]: { champ: "tarq", x: 13, y: 8, hp: 5000 },
        },
        [
          { tick: 2, source_id: ves, skill: "R", aim_x: 13, aim_y: 8 },
          { tick: 14, source_id: tarq, skill: "W", aim_x: 16, aim_y: 8 },
        ],
        3.0,
      ),
    );

    const grounded = r.events.find(
      (e) => e.type === "status_apply" && e.target_id === tarq && e.kind === "grounded",
    );
    expect(grounded).toBeDefined();
    expect(grounded!.raw_duration).toBeCloseTo(0.8, 6);

    const tarqDash = r.events.find(
      (e) => e.type === "cast_start" && e.unit_id === tarq && e.skill_id === KITS.tarq!.W.name,
    );
    expect(tarqDash).toBeUndefined();

    const vesStats = statsAtLevel("ves", 7);
    const expectedPulseRaw = abilityBaseRaw(KITS.ves!.R, vesStats.atk, vesStats.pow);
    const pulseHit = r.events.find(
      (e) => e.type === "hit" && e.source_id === ves && e.skill_id === KITS.ves!.R.name,
    )!;
    expect(pulseHit).toBeDefined();
    expect(pulseHit.raw as number).toBeCloseTo(expectedPulseRaw, 2);
  });
});
