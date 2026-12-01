import { describe, expect, it } from "vitest";
import {
  ARENA_CARDS,
  arenaCard,
  loadoutReport,
  roleLockAllows,
  roleLockSlots,
  WAVE2_IDS,
} from "./cards.js";
import { assignHolders, setLoadout } from "./play.js";
import { startCareer } from "./session.js";
import { selectStarters, openingWorld } from "./world.js";
import {
  assertWave2Catalog,
  evaluateWave2,
  mixedCompanyQualifies,
  WAVE2_SPECS,
  type MatchSnapshot,
  type Wave2Id,
} from "./wave2-rules.js";

const base = (over: Partial<MatchSnapshot> = {}): MatchSnapshot => ({
  t: 100,
  scoreUs: 3,
  scoreThem: 3,
  levelsUs: [3, 3, 3, 3, 3],
  levelsThem: [3, 3, 3, 3, 3],
  holderSlot: "mid",
  holderAlive: true,
  holderDied: false,
  holderZoneDwellS: 0,
  enemyKillStreak: 0,
  tfLossStreak: 0,
  tfDraw: false,
  tfWinUs: 0,
  tfWinThem: 0,
  enemyTanks: 0,
  ourClasses: 4,
  enemyHoldS: 0,
  enemyKillsMax: 0,
  peelSaves: 0,
  hasAdc: true,
  creditedFirstN: false,
  deniedClaim: false,
  highestLevelTie: false,
  ...over,
});

describe("wave-2 career catalog", () => {
  it("adds exactly 20 wave-2 cards with C1/R2/E3 and toast lines", () => {
    assertWave2Catalog();
    expect(WAVE2_IDS).toHaveLength(20);
    expect(ARENA_CARDS).toHaveLength(48);
    const cold = arenaCard("cold-water")!;
    expect(cold.toast).toBe("Enemy team deals 8% less damage for 45 s.");
    expect(cold.toast720).toBe("Enemy team deals 8% less damage for 45 s.");
    expect(arenaCard("mixed-company")!.cost).toBe(3);
    expect(loadoutReport(["cold-water", "dig-in", "late-bloom"]).ok).toBe(true);
    expect(loadoutReport(["mixed-company", "second-act", "cold-water"]).ok).toBe(false);
  });

  it("treats role locks as OR (Clean Sheet Mid|ADC, Pit Sitter Top|Jungle|Support, Bodyguard Support)", () => {
    expect(roleLockSlots("Mid / ADC")).toEqual(["Mid", "ADC"]);
    expect(roleLockAllows("Mid / ADC", "mid")).toBe(true);
    expect(roleLockAllows("Mid / ADC", "adc")).toBe(true);
    expect(roleLockAllows("Mid / ADC", "top")).toBe(false);
    expect(roleLockAllows("Top / Jng / Sup", "jungle")).toBe(true);
    expect(roleLockAllows("Top / Jng / Sup", "support")).toBe(true);
    expect(roleLockAllows("Top / Jng / Sup", "mid")).toBe(false);
    expect(roleLockAllows("Support", "support")).toBe(true);
    expect(roleLockAllows("Support", "adc")).toBe(false);

    const starters = selectStarters(openingWorld().players, "juniper-rush");
    const clean = assignHolders(["clean-sheet", "cold-water", "dig-in"], starters);
    const cleanHolder = starters.find((p) => p.id === clean[0]!.holder_id)!;
    expect(["mid", "adc"]).toContain(cleanHolder.primary_slot);

    const pit = assignHolders(["pit-sitter", "cold-water", "dig-in"], starters);
    const pitHolder = starters.find((p) => p.id === pit[0]!.holder_id)!;
    expect(["top", "jungle", "support"]).toContain(pitHolder.primary_slot);

    const oath = assignHolders(["bodyguards-oath", "cold-water", "dig-in"], starters);
    const oathHolder = starters.find((p) => p.id === oath[0]!.holder_id)!;
    expect(oathHolder.primary_slot).toBe("support");

    let session = startCareer("juniper-rush");
    session = setLoadout(session, ["clean-sheet", "pit-sitter", "cold-water"]);
    expect(session.loadout).toHaveLength(3);
  });
});

describe("wave-2 WHEN/THEN (career rules)", () => {
  const once = (id: Wave2Id, yes: MatchSnapshot, no: MatchSnapshot) => {
    const a = evaluateWave2(id, yes);
    const b = evaluateWave2(id, no);
    expect(a.fired).toBe(true);
    expect(b.fired).toBe(false);
    expect(a.effects).toEqual(WAVE2_SPECS[id].effects);
  };

  it("fires each of the 20 once when WHEN holds and applies v1.1 THEN numbers", () => {
    once("cold-water", base({ enemyKillStreak: 3 }), base({ enemyKillStreak: 2 }));
    once("dig-in", base({ tfLossStreak: 2 }), base({ tfLossStreak: 1 }));
    once(
      "late-bloom",
      base({ t: 120, levelsUs: [2, 2, 2, 2, 2], levelsThem: [3, 3, 3, 3, 3] }),
      base({ t: 120, levelsUs: [4, 4, 4, 4, 4], levelsThem: [3, 3, 3, 3, 3] }),
    );
    once("clean-sheet", base({ t: 120, holderDied: false, holderSlot: "adc" }), base({ t: 120, holderDied: true }));
    once("pit-sitter", base({ holderZoneDwellS: 45, holderAlive: true }), base({ holderZoneDwellS: 44 }));
    once("bell-lap", base({ t: 195, scoreUs: 7, scoreThem: 8 }), base({ t: 195, scoreUs: 5, scoreThem: 8 }));
    once("first-in", base({ creditedFirstN: true }), base({ creditedFirstN: false }));
    once("blow-for-blow", base({ tfDraw: true }), base({ tfDraw: false }));
    once(
      "shell-cracker",
      base({ enemyTanks: 2, firstTfAfter: 70 }),
      base({ enemyTanks: 1, firstTfAfter: 70 }),
    );
    once("under-the-arc", base({ firstTfAfter: 61 }), base({ firstTfAfter: undefined }));
    once("flip-the-pit", base({ enemyHoldS: 30 }), base({ enemyHoldS: 29 }));
    once("old-grudge", base({ enemyKillsMax: 3 }), base({ enemyKillsMax: 2 }));
    once("bodyguards-oath", base({ peelSaves: 2, hasAdc: true }), base({ peelSaves: 1 }));
    once("not-a-scratch", base({ tfWinUs: 2, tfWinThem: 0 }), base({ tfWinUs: 2, tfWinThem: 1 }));
    once(
      "tempo",
      base({ levelsUs: [4, 5, 5, 5, 6], levelsThem: [3, 4, 4, 4, 4] }),
      base({ levelsUs: [4, 5, 5, 5, 6], levelsThem: [5, 5, 5, 5, 5] }),
    );
    once(
      "mixed-company",
      base({ ourClasses: 5, firstTfAfter: 95 }),
      base({ ourClasses: 4, firstTfAfter: 95 }),
    );
    once("second-act", base({ t: 160, scoreUs: 2, scoreThem: 5 }), base({ t: 160, scoreUs: 4, scoreThem: 5 }));
    once("backs-to-the-wall", base({ scoreThem: 8, scoreUs: 5 }), base({ scoreThem: 8, scoreUs: 6 }));
    once("highest-rung", base({ t: 90, highestLevelTie: true }), base({ t: 90, highestLevelTie: false }));
    once("no-vacancy", base({ deniedClaim: true }), base({ deniedClaim: false }));
  });

  it("covers Anh's six rulings", () => {
    // Flip the Pit: 45 s covers BOTH capture cut and +7% damage.
    const flip = evaluateWave2("flip-the-pit", base({ enemyHoldS: 30 }));
    expect(flip.captureS).toBe(1.5);
    expect(flip.effects.every((e) => e.dur === 45)).toBe(true);

    // Second Act: trail by 3 means score points.
    expect(evaluateWave2("second-act", base({ t: 151, scoreUs: 1, scoreThem: 4 })).fired).toBe(true);
    expect(evaluateWave2("second-act", base({ t: 151, scoreUs: 2, scoreThem: 4 })).fired).toBe(false);

    // Bodyguard with no ADC: ADC part no-ops, team -6% still fires.
    const bg = evaluateWave2("bodyguards-oath", base({ peelSaves: 2, hasAdc: false }));
    expect(bg.fired).toBe(true);
    expect(bg.skippedAdc).toBe(true);
    expect(bg.effects).toEqual([{ kind: "taken", target: "team", v: -0.06, dur: 45 }]);

    // Mixed Company: any 5 of 6 classes.
    expect(mixedCompanyQualifies(["Tank", "Fighter", "Assassin", "Mage", "Marksman"])).toBe(true);
    expect(mixedCompanyQualifies(["Tank", "Fighter", "Assassin", "Mage", "Enchanter"])).toBe(true);
    expect(mixedCompanyQualifies(["Tank", "Fighter", "Assassin", "Mage", "Foo"])).toBe(false);
    expect(mixedCompanyQualifies(["Tank", "Fighter", "Assassin", "Mage"])).toBe(false);

    // Old Grudge Mark never stacks with Called Shot.
    const grudge = evaluateWave2("old-grudge", base({ enemyKillsMax: 3, existingMark: "called-shot-target" }));
    expect(grudge.replacedMark).toBe(true);

    // Exact catalog copy (v1.1 §3 / manifest).
    expect(arenaCard("second-act")?.when).toBe("After 2:30 we trail by 3 or more");
    expect(arenaCard("second-act")?.then).toBe(
      "The next claim window we open within 25 s scores 2 ticks instead of 1",
    );
    expect(arenaCard("no-vacancy")?.when).toBe("We deny an enemy claim window");
    expect(arenaCard("no-vacancy")?.then).toBe(
      "Team takes 12% less damage and our zone ticks 25% faster, for 60 s",
    );

    // No Vacancy: any player in zone can deny (flag is just deniedClaim); tick_rate −0.25.
    const vacancy = evaluateWave2("no-vacancy", base({ deniedClaim: true }));
    expect(vacancy.fired).toBe(true);
    expect(vacancy.effects).toEqual(WAVE2_SPECS["no-vacancy"].effects);
    expect(vacancy.effects.some((e) => e.kind === "tick_rate" && e.v === -0.25 && e.dur === 60)).toBe(true);
  });

  it("does not apply §6.3 lab trims", () => {
    expect(WAVE2_SPECS["pit-sitter"].effects[0]!.v).toBe(-0.18);
    expect(WAVE2_SPECS["first-in"].effects[0]!.v).toBe(0.2);
    expect(WAVE2_SPECS["flip-the-pit"].effects[1]!.v).toBe(0.07);
    expect(WAVE2_SPECS["bell-lap"].effects[0]!.v).toBe(0.05);
    expect(WAVE2_SPECS["clean-sheet"].effects[0]!.v).toBe(0.3);
    expect(evaluateWave2("backs-to-the-wall", base({ scoreThem: 7, scoreUs: 5 })).fired).toBe(false);
  });
});
