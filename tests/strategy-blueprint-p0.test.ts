import { describe, expect, it } from "vitest";
import { chooseCommit } from "../sim/ai/fight.js";
import { detectDives } from "../sim/ai/peel.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { defaultEvenConfig, simulate } from "../sim/index.js";

describe("Phase 0: Teamfight Blueprint prerequisite fixes", () => {
  describe("chooseCommit aggression direction", () => {
    it("engage: aggression +1 engages earlier than 0, and -1 holds longer than 0", () => {
      // hold_the_pit (ownZone=false): base engage=0.50, disengage=0.35
      // adj = -aggression * 0.03 => +1: 0.47, 0: 0.50, -1: 0.53
      expect(chooseCommit(0.48, "hold_the_pit", false, "hold", 1)).toBe("engage");
      expect(chooseCommit(0.48, "hold_the_pit", false, "hold", 0)).toBe("hold");
      expect(chooseCommit(0.48, "hold_the_pit", false, "hold", -1)).toBe("hold");

      expect(chooseCommit(0.51, "hold_the_pit", false, "hold", 1)).toBe("engage");
      expect(chooseCommit(0.51, "hold_the_pit", false, "hold", 0)).toBe("engage");
      expect(chooseCommit(0.51, "hold_the_pit", false, "hold", -1)).toBe("hold");
    });

    it("disengage: aggression -1 disengages earlier than 0, and +1 stays committed longer than 0", () => {
      // hold_the_pit (ownZone=false): base disengage=0.35
      // adj = -aggression * 0.03 => +1: 0.32, 0: 0.35, -1: 0.38
      expect(chooseCommit(0.36, "hold_the_pit", false, "engage", -1)).toBe("disengage");
      expect(chooseCommit(0.36, "hold_the_pit", false, "engage", 0)).toBe("engage");
      expect(chooseCommit(0.36, "hold_the_pit", false, "engage", 1)).toBe("engage");

      expect(chooseCommit(0.33, "hold_the_pit", false, "engage", -1)).toBe("disengage");
      expect(chooseCommit(0.33, "hold_the_pit", false, "engage", 0)).toBe("disengage");
      expect(chooseCommit(0.33, "hold_the_pit", false, "engage", 1)).toBe("engage");
    });
  });

  describe("detectDives protect_the_carry toggle", () => {
    function buildDiveUnits() {
      const c = DEFAULT_CONSTANTS;
      const cfg = defaultEvenConfig(20261201);
      cfg.forced_clock_end = true;
      cfg.constants = { MATCH_T: 0 };
      cfg.blue.picks = ["brannoch", "kerrig", "saelo", "huntress", "ysol"];
      cfg.red.picks = ["brannoch", "kerrig", "saelo", "huntress", "ysol"];
      const state = simulate(cfg).state;
      const carry = state.units.find((u) => u.id === "blue:adc")!;
      const peeler = state.units.find((u) => u.id === "blue:support")!;
      const diver = state.units.find((u) => u.id === "red:jungle")!;
      carry.x = 12;
      carry.y = 4;
      peeler.x = 11.2;
      peeler.y = 4.2;
      diver.x = 13.5;
      diver.y = 4;
      diver.stats.range = 2;
      return { units: [carry, peeler, diver], c };
    }

    it("returns [] when protect_the_carry is false, and detects the dive when true or omitted", () => {
      const { units, c } = buildDiveUnits();
      const baseOpts = {
        a_true: 0.5,
        tactic: "hold_the_pit" as const,
        ignore_perception: true,
        now: 1.0,
        seenAt: {},
        diveStartAt: {},
      };

      const disabled = detectDives(units, c, { ...baseOpts, protect_the_carry: false });
      expect(disabled).toHaveLength(0);

      const enabled = detectDives(units, c, { ...baseOpts, protect_the_carry: true });
      expect(enabled.length).toBeGreaterThan(0);
      expect(enabled.some((d) => d.carry_id === "blue:adc" && d.diver_id === "red:jungle" && d.geometric_ok)).toBe(true);

      const omitted = detectDives(units, c, baseOpts);
      expect(omitted.length).toBe(enabled.length);
    });
  });

  describe("simulate() integration for protect_the_carry", () => {
    function runDiveMatch(protectCarry: boolean) {
      const cfg = defaultEvenConfig(20261202);
      cfg.ai_enabled = true;
      cfg.forced_clock_end = true;
      cfg.constants = { MATCH_T: 6.0 };
      cfg.blue.picks = ["brannoch", "kerrig", "saelo", "huntress", "ysol"];
      cfg.red.picks = ["brannoch", "kerrig", "saelo", "huntress", "ysol"];
      cfg.blue.tactics = { ...cfg.blue.tactics, protect_the_carry: protectCarry };
      cfg.unit_overrides = {
        "blue:adc": { x: 12, y: 4, level: 7, auto_next_start_t: 999 },
        "blue:support": { x: 11.2, y: 4.2, level: 7, auto_next_start_t: 999 },
        "blue:top": { x: 11.2, y: 3.6, level: 7, auto_next_start_t: 999 },
        "red:mid": { champ: "kerrig", x: 13.5, y: 4, level: 7, range: 2 },
        "red:jungle": { champ: "kerrig", x: 11, y: 7.2, level: 7, range: 2, auto_next_start_t: 999 },
        "red:adc": { champ: "huntress", x: 13, y: 7.2, level: 7, auto_next_start_t: 999 },
      };
      return simulate(cfg);
    }

    it("suppresses blue peel_start and dive events when blue.tactics.protect_the_carry is false", () => {
      const resOff = runDiveMatch(false);
      const bluePeelsOff = resOff.events.filter(
        (e) => e.type === "peel_start" && typeof e.carry_id === "string" && e.carry_id.startsWith("blue:"),
      );
      const blueDivesOff = resOff.events.filter(
        (e) => e.type === "dive" && typeof e.target_id === "string" && e.target_id.startsWith("blue:"),
      );
      expect(bluePeelsOff).toHaveLength(0);
      expect(blueDivesOff).toHaveLength(0);

      const resOn = runDiveMatch(true);
      const bluePeelsOn = resOn.events.filter(
        (e) => e.type === "peel_start" && typeof e.carry_id === "string" && e.carry_id.startsWith("blue:"),
      );
      const blueDivesOn = resOn.events.filter(
        (e) => e.type === "dive" && typeof e.target_id === "string" && e.target_id.startsWith("blue:"),
      );
      expect(blueDivesOn.length).toBeGreaterThan(0);
      expect(bluePeelsOn.length).toBeGreaterThan(0);
    });
  });
});
