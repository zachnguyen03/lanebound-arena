import { describe, expect, it } from "vitest";
import { brainDecide, chaseRelax } from "../sim/ai/brain.js";
import { chooseCommit } from "../sim/ai/fight.js";
import { shapeFormation } from "../sim/ai/formation.js";
import { detectDives } from "../sim/ai/peel.js";
import { lowHpRetreat, rangedHoldWaypoint } from "../sim/ai/round3.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import {
  activeBlueprint,
  activeRoleDuty,
  activeSlotOrder,
  applyStrategy,
  createStrategyRuntime,
  DOCTRINE_DEFAULT_BLUEPRINTS,
  resolveBlueprint,
  type TeamfightBlueprint,
} from "../sim/strategy.js";
import type { MatchConfig, MatchState, UnitState } from "../sim/types.js";

function makeBaseConfig(seed: number, blueBp?: TeamfightBlueprint, redBp?: TeamfightBlueprint): MatchConfig {
  const cfg = defaultEvenConfig(seed);
  cfg.ai_enabled = true;
  cfg.forced_clock_end = true;
  cfg.blue.picks = ["brannoch", "kerrig", "saelo", "huntress", "ysol"];
  cfg.red.picks = ["brannoch", "kerrig", "saelo", "huntress", "ysol"];
  if (blueBp !== undefined || redBp !== undefined) {
    cfg.strategy = {
      blue: { doctrine: "hold_the_pit", ...(blueBp ? { blueprint: blueBp } : {}) },
      red: { doctrine: "hold_the_pit", ...(redBp ? { blueprint: redBp } : {}) },
    };
  }
  return cfg;
}

function makeInstantState(seed: number, strategy?: MatchConfig["strategy"]): MatchState {
  const cfg = makeBaseConfig(seed);
  cfg.constants = { MATCH_T: 0 };
  if (strategy) cfg.strategy = strategy;
  return simulate(cfg).state;
}

describe("Phase 1: Teamfight Blueprint schema, spacing, positioning, posture, patience & peel", () => {
  describe("resolveBlueprint defaults, partial overrides, legacy & shout overlays", () => {
    it("populates distinct default blueprints for all 4 doctrines", () => {
      for (const doc of ["hold_the_pit", "hunt", "siege", "starve"] as const) {
        const resolved = resolveBlueprint(doc);
        expect(resolved).toEqual(DOCTRINE_DEFAULT_BLUEPRINTS[doc]);
      }
      expect(resolveBlueprint("hold_the_pit").spacing).toBe("tight");
      expect(resolveBlueprint("hold_the_pit").engage_patience).toBe("counter_engage");
      expect(resolveBlueprint("hold_the_pit").peel_priority).toBe("full");
      expect(resolveBlueprint("hunt").posture).toBe("engage");
      expect(resolveBlueprint("hunt").peel_priority).toBe("none");
      expect(resolveBlueprint("hunt").slots.top.position).toBe("flank_north");
      expect(resolveBlueprint("hunt").slots.jungle.sync_slot).toBe("top");
      expect(resolveBlueprint("siege").spacing).toBe("wide");
      expect(resolveBlueprint("siege").focus_convergence).toBe("loose");
      expect(resolveBlueprint("starve").posture).toBe("front_to_back");
      expect(resolveBlueprint("starve").slots.jungle.position).toBe("flank_north");
    });

    it("merges partial overrides and respects precedence over legacy duties & protect_the_carry", () => {
      const bp = resolveBlueprint(
        "hold_the_pit",
        {
          spacing: "wide",
          slots: {
            top: { position: "flank_north", map_duty: "north" },
            adc: { target: "lowest_hp" },
          },
        },
        {
          duties: { top: "south", mid: "centre" },
          protect_the_carry: false,
        },
      );
      expect(bp.spacing).toBe("wide");
      expect(bp.posture).toBe("front_to_back"); // inherited from hold_the_pit
      expect(bp.peel_priority).toBe("none"); // legacy protect_the_carry=false applied when blueprint.peel_priority omitted
      expect(bp.slots.top.map_duty).toBe("north"); // blueprint slot map_duty beats legacy duties
      expect(bp.slots.mid.map_duty).toBe("centre"); // legacy duties applied when slot map_duty omitted
      expect(bp.slots.top.position).toBe("flank_north");
      expect(bp.slots.adc.target).toBe("lowest_hp");
      expect(bp.slots.adc.position).toBe("backline_safe"); // inherited

      // Explicit blueprint.peel_priority overrides legacy protect_the_carry
      const bp2 = resolveBlueprint("hunt", { peel_priority: "full" }, { protect_the_carry: false });
      expect(bp2.peel_priority).toBe("full");
    });

    it("applies behavioral shout overlays onto activeBlueprint and honors slot map_duty in activeRoleDuty", () => {
      const state = makeInstantState(20261210, {
        blue: {
          doctrine: "siege",
          blueprint: { slots: { top: { map_duty: "north" } } },
        },
        red: { doctrine: "hold_the_pit" },
      });
      const rt = state.strategy ?? createStrategyRuntime(state);
      state.strategy = rt;

      const blueTop = state.units.find((u) => u.id === "blue:top")!;
      expect(activeRoleDuty(state, blueTop)).toBe("north");

      // all_in_pit overlay
      rt.sides.blue.active_shout = { id: "all_in_pit", until: state.t + 20 };
      applyStrategy(state, rt);
      expect(activeBlueprint(state, "blue")?.posture).toBe("engage");
      expect(activeBlueprint(state, "blue")?.spacing).toBe("tight");
      expect(activeBlueprint(state, "blue")?.peel_priority).toBe("none");
      expect(activeBlueprint(state, "blue")?.focus_convergence).toBe("hard");

      // split_bleed overlay
      rt.sides.blue.active_shout = { id: "split_bleed", until: state.t + 20 };
      applyStrategy(state, rt);
      expect(activeBlueprint(state, "blue")?.posture).toBe("kite_back");
      expect(activeBlueprint(state, "blue")?.spacing).toBe("wide");

      // fortify_peel overlay
      rt.sides.blue.active_shout = { id: "fortify_peel", until: state.t + 20 };
      applyStrategy(state, rt);
      expect(activeBlueprint(state, "blue")?.posture).toBe("front_to_back");
      expect(activeBlueprint(state, "blue")?.spacing).toBe("tight");
      expect(activeBlueprint(state, "blue")?.peel_priority).toBe("full");
      expect(activeBlueprint(state, "blue")?.engage_patience).toBe("counter_engage");

      // dive_carry overlay
      rt.sides.blue.active_shout = { id: "dive_carry", until: state.t + 20, focus: "adc" };
      applyStrategy(state, rt);
      expect(activeBlueprint(state, "blue")?.posture).toBe("engage");
      expect(activeBlueprint(state, "blue")?.peel_priority).toBe("none");
      expect(activeBlueprint(state, "blue")?.focus_convergence).toBe("hard");

      // Clearing shout restores base blueprint
      rt.sides.blue.active_shout = null;
      applyStrategy(state, rt);
      expect(activeBlueprint(state, "blue")?.spacing).toBe("wide");
      expect(activeBlueprint(state, "blue")?.posture).toBe("kite_back");
    });
  });

  describe("spacing: wide vs tight separation in a 5v5 fight", () => {
    function avgBluePairwiseDist(spacing: "tight" | "wide"): { avg: number; alive: number } {
      const cfg = makeBaseConfig(
        20261211,
        { spacing, posture: "engage", engage_patience: "instant" },
        { spacing: "balanced", posture: "front_to_back", engage_patience: "instant" },
      );
      // Sample before the two formations converge into melee (at 1.5–2 s both
      // are ~2.9 tiles in this fixture regardless of spacing); over a full
      // fight wide averages ~7.0 vs tight ~5.1 tiles.
      cfg.constants = { MATCH_T: 1.0 };
      cfg.unit_overrides = {
        "blue:top": { x: 9.2, y: 7.5, level: 7 },
        "blue:jungle": { x: 9.0, y: 7.6, level: 7 },
        "blue:mid": { x: 8.8, y: 7.5, level: 7 },
        "blue:adc": { x: 8.7, y: 7.4, level: 7 },
        "blue:support": { x: 8.9, y: 7.7, level: 7 },
        "red:top": { x: 15.0, y: 7.5, level: 7 },
        "red:jungle": { x: 15.2, y: 7.2, level: 7 },
        "red:mid": { x: 16.0, y: 7.5, level: 7 },
        "red:adc": { x: 16.5, y: 7.8, level: 7 },
        "red:support": { x: 16.2, y: 7.2, level: 7 },
      };
      const res = simulate(cfg);
      const blue = res.state.units.filter((u) => u.team === "blue" && u.alive);
      let sum = 0;
      let pairs = 0;
      for (let i = 0; i < blue.length; i++) {
        for (let j = i + 1; j < blue.length; j++) {
          sum += Math.hypot(blue[i]!.x - blue[j]!.x, blue[i]!.y - blue[j]!.y);
          pairs += 1;
        }
      }
      return { avg: pairs > 0 ? sum / pairs : 0, alive: blue.length };
    }

    it("produces greater average ally-to-ally spacing under wide than tight", () => {
      const tight = avgBluePairwiseDist("tight");
      const wide = avgBluePairwiseDist("wide");
      expect(tight.alive).toBe(5);
      expect(wide.alive).toBe(5);
      expect(wide.avg).toBeGreaterThan(tight.avg + 0.2);
    });
  });

  describe("per-slot position: flank_north, flank_south, bodyguard, backline_safe, backline_aggro", () => {
    it("offsets waypoint Y for flank_north and flank_south, tethers bodyguard near ADC, and caps backline_safe behind frontline", () => {
      const state = makeInstantState(20261212, {
        blue: {
          doctrine: "hold_the_pit",
          blueprint: {
            spacing: "balanced",
            slots: {
              top: { position: "frontline" },
              jungle: { position: "flank_north" },
              mid: { position: "flank_south" },
              adc: { position: "backline_safe" },
              support: { position: "bodyguard", bodyguard_slot: "adc" },
            },
          },
        },
        red: { doctrine: "hold_the_pit" },
      });

      const top = state.units.find((u) => u.id === "blue:top")!;
      const jg = state.units.find((u) => u.id === "blue:jungle")!;
      const mid = state.units.find((u) => u.id === "blue:mid")!;
      const adc = state.units.find((u) => u.id === "blue:adc")!;
      const sup = state.units.find((u) => u.id === "blue:support")!;

      top.x = 12;
      top.y = 7.5;
      jg.x = 8;
      jg.y = 7.5;
      mid.x = 8;
      mid.y = 7.5;
      adc.x = 9;
      adc.y = 7.5;
      sup.x = 10;
      sup.y = 7.5;

      // flank_north swings Y upward (smaller Y) by 3.5 when distance > 3.5
      const wpNorth = shapeFormation(state, jg, "Engage", { x: 14, y: 7.5 })!;
      expect(wpNorth.y).toBeCloseTo(4.0, 5);

      // flank_south swings Y downward (larger Y) by 3.5 when distance > 3.5
      const wpSouth = shapeFormation(state, mid, "Engage", { x: 14, y: 7.5 })!;
      expect(wpSouth.y).toBeCloseTo(11.0, 5);

      // backline_safe caps X behind frontline lead (12) by BACK_GAP(1.5) + 0.6 = 2.1 -> cap 9.9
      const wpAdc = shapeFormation(state, adc, "Engage", { x: 14, y: 7.5 })!;
      expect(wpAdc.x).toBeCloseTo(9.9, 5);

      // bodyguard tethers waypoint onto 2.8-tile circle around ADC when not peeling
      const wpSup = shapeFormation(state, sup, "Engage", { x: 15, y: 7.5 })!;
      expect(Math.hypot(wpSup.x - adc.x, wpSup.y - adc.y)).toBeCloseTo(2.8, 5);

      // bodyguard does NOT tether during Peel
      const wpSupPeel = shapeFormation(state, sup, "Peel", { x: 15, y: 7.5 })!;
      expect(wpSupPeel.x).toBe(15);
    });

    it("activates rangedHoldWaypoint for backline_safe (2.6 melee trigger, 0.95x hold) and backline_aggro (0.80x hold)", () => {
      const state = makeInstantState(20261213, {
        blue: {
          doctrine: "hold_the_pit",
          blueprint: {
            slots: {
              adc: { position: "backline_safe" },
              mid: { position: "backline_aggro" },
            },
          },
        },
        red: { doctrine: "hold_the_pit" },
      });

      const adc = state.units.find((u) => u.id === "blue:adc")!;
      const mid = state.units.find((u) => u.id === "blue:mid")!;
      const enemy = state.units.find((u) => u.id === "red:top")!;

      // Ensure ranged
      adc.stats.range = 5.5;
      mid.stats.range = 5.5;
      enemy.stats.range = 1.5;

      // Melee within 2.5 tiles triggers step-back for backline_safe (threshold 2.6)
      adc.x = 10;
      adc.y = 7.5;
      enemy.x = 12.4;
      enemy.y = 7.5;
      const safeMeleeWp = rangedHoldWaypoint(state, adc, enemy, true);
      expect(safeMeleeWp).not.toBeNull();
      expect(safeMeleeWp!.x).toBeLessThan(adc.x);

      // Target out of range (> 5.5): backline_safe holds at 0.95*range, backline_aggro at 0.80*range
      enemy.x = 18;
      enemy.y = 7.5;
      mid.x = 10;
      mid.y = 7.5;
      const safeHold = rangedHoldWaypoint(state, adc, enemy, true)!;
      const aggroHold = rangedHoldWaypoint(state, mid, enemy, true)!;
      expect(Math.hypot(safeHold.x - enemy.x, safeHold.y - enemy.y)).toBeCloseTo(5.5 * 0.95, 3);
      expect(Math.hypot(aggroHold.x - enemy.x, aggroHold.y - enemy.y)).toBeCloseTo(5.5 * 0.8, 3);
    });
  });

  describe("posture: commit shifts, kite_back retreat threshold, and engage chaseRelax", () => {
    it("applies engage (-0.05/-0.04) and kite_back (+0.05/+0.06) shifts in chooseCommit", () => {
      // Base hold_the_pit ownZone=false: engage=0.50, disengage=0.35
      expect(chooseCommit(0.46, "hold_the_pit", false, "hold", 0, 0, false, -0.04, -0.05)).toBe("engage");
      expect(chooseCommit(0.46, "hold_the_pit", false, "hold", 0, 0, false, 0, 0)).toBe("hold");

      expect(chooseCommit(0.53, "hold_the_pit", false, "hold", 0, 0, false, 0.06, 0.05)).toBe("hold");
      expect(chooseCommit(0.53, "hold_the_pit", false, "hold", 0, 0, false, 0, 0)).toBe("engage");

      // Disengage: kite_back (+0.06 -> 0.41) pulls out at 0.39, front_to_back (0.35) stays engaged
      expect(chooseCommit(0.39, "hold_the_pit", false, "engage", 0, 0, false, 0.06, 0.05)).toBe("disengage");
      expect(chooseCommit(0.39, "hold_the_pit", false, "engage", 0, 0, false, 0, 0)).toBe("engage");
    });

    it("triggers lowHpRetreat at 35% HP under kite_back and boosts chaseRelax by 1.25x under engage", () => {
      const stateKite = makeInstantState(20261214, {
        blue: { doctrine: "hold_the_pit", blueprint: { posture: "kite_back" } },
        red: { doctrine: "hold_the_pit", blueprint: { posture: "engage" } },
      });
      const bAdc = stateKite.units.find((u) => u.id === "blue:adc")!;
      const rTop = stateKite.units.find((u) => u.id === "red:top")!;
      const rAdc = stateKite.units.find((u) => u.id === "red:adc")!;
      bAdc.x = 12;
      bAdc.y = 7.5;
      rTop.x = 14;
      rTop.y = 7.5;
      bAdc.hp = bAdc.max_hp * 0.33; // below 0.35 (kite_back), above 0.30
      expect(lowHpRetreat(stateKite, bAdc)).toBe(true);

      // Q3 latch: heal above the entry threshold stays latched until the minimum
      // commit time has elapsed, then exits once HP ≥ exit threshold (0.55).
      bAdc.hp = bAdc.max_hp * 0.56;
      expect(lowHpRetreat(stateKite, bAdc)).toBe(true);
      stateKite.t += 1.6;
      expect(lowHpRetreat(stateKite, bAdc)).toBe(false);

      // chaseRelax: engage posture multiplies by 1.25 for non-frontline; frontline is Infinity
      expect(chaseRelax(stateKite, rAdc, bAdc)).toBeCloseTo(1.25, 5);
      expect(chaseRelax(stateKite, rTop, bAdc)).toBe(Number.POSITIVE_INFINITY);
    });
  });

  describe("engage_patience: wait_cc and counter_engage", () => {
    it("wait_cc holds flanker at outer tether while waitCcHold is true, and enters once released (no deadlock)", () => {
      const state = makeInstantState(20261215, {
        blue: {
          doctrine: "siege",
          blueprint: {
            engage_patience: "wait_cc",
            posture: "engage",
            slots: { jungle: { position: "flank_north" } },
          },
        },
        red: { doctrine: "hold_the_pit" },
      });
      const jg = state.units.find((u) => u.id === "blue:jungle")!;
      const rTop = state.units.find((u) => u.id === "red:top")!;
      const rAdc = state.units.find((u) => u.id === "red:adc")!;
      jg.x = 10;
      jg.y = 7.5;
      rTop.x = 13;
      rTop.y = 7.5;
      rAdc.x = 14;
      rAdc.y = 7.5;

      const held = brainDecide(state, jg, {
        c: DEFAULT_CONSTANTS,
        commit: "engage",
        focusId: rAdc.id,
        peelDiverId: null,
        peeling: false,
        chase: null,
        tactic: "hunt",
        fightIds: [jg.id, "blue:top", rTop.id, rAdc.id],
        intentTarget: {},
        waitCcHold: true,
      });
      expect(held.intent).toBe("Kite");
      expect(held.waypoint).not.toBeNull();
      expect(held.waypoint!.x).toBeLessThan(jg.x); // backing out toward outer tether

      // Full simulation timeout verification: flanker holds early, then commits after timeout (no deadlock)
      const cfg = makeBaseConfig(
        20261216,
        {
          engage_patience: "wait_cc",
          posture: "engage",
          slots: {
            top: { position: "frontline" },
            jungle: { position: "flank_north" },
          },
        },
        { posture: "front_to_back", engage_patience: "instant" },
      );
      cfg.constants = { MATCH_T: 5.5 };
      cfg.unit_overrides = {
        "blue:top": { x: 11, y: 7.5, level: 7 },
        "blue:jungle": { x: 8.5, y: 5.0, level: 7 },
        "blue:adc": { x: 8, y: 7.5, level: 7 },
        "red:top": { x: 13.5, y: 7.5, level: 7 },
        "red:jungle": { x: 14, y: 7.5, level: 7 },
        "red:adc": { x: 16, y: 7.5, level: 7 },
      };
      const simRes = simulate(cfg);
      const jgIntents = simRes.events.filter((e) => e.type === "intent" && e.unit_id === "blue:jungle");
      expect(jgIntents.some((e) => e.intent === "Chase" || e.intent === "Engage")).toBe(true);
    });

    it("counter_engage holds commit until enemy approaches backline or casts R", () => {
      // Case 1: enemies far from blue backline (>4 tiles) and no R cast -> stays on hold early
      const cfgHold = makeBaseConfig(
        20261217,
        {
          engage_patience: "counter_engage",
          posture: "engage",
        },
        {
          engage_patience: "counter_engage",
          posture: "kite_back",
        },
      );
      cfgHold.constants = { MATCH_T: 1.5 };
      cfgHold.unit_overrides = {
        "blue:top": { x: 11.5, y: 7.5, level: 9 },
        "blue:jungle": { x: 11.2, y: 8.0, level: 9 },
        "blue:mid": { x: 6.0, y: 7.5, level: 9 },
        "blue:adc": { x: 5.5, y: 7.5, level: 9 },
        "blue:support": { x: 6.5, y: 7.5, level: 9 },
        "red:top": { x: 13.5, y: 7.5, level: 5 },
        "red:jungle": { x: 13.8, y: 8.0, level: 5 },
        "red:mid": { x: 16.0, y: 7.5, level: 5 },
        "red:adc": { x: 16.5, y: 7.5, level: 5 },
        "red:support": { x: 16.0, y: 8.0, level: 5 },
      };
      const resHold = simulate(cfgHold);
      const firstBlueCall = resHold.events.find(
        (e) => e.type === "fight_call" && e.team === "blue" && (e.t as number) < 1.2,
      );
      expect(firstBlueCall).toBeDefined();
      expect(firstBlueCall!.commit).toBe("hold");

      // Case 2: enemy within 4.0 tiles of blue ADC -> triggers counter_engage immediately
      const cfgTrigger = makeBaseConfig(
        20261217,
        {
          engage_patience: "counter_engage",
          posture: "engage",
        },
        {
          engage_patience: "instant",
          posture: "front_to_back",
        },
      );
      cfgTrigger.constants = { MATCH_T: 1.5 };
      cfgTrigger.unit_overrides = {
        ...cfgHold.unit_overrides,
        "red:jungle": { x: 8.0, y: 7.5, level: 5 }, // 2.5 tiles from blue:adc (5.5) and 2.0 from blue:mid (6.0)
      };
      const resTrigger = simulate(cfgTrigger);
      const blueCallsTrigger = resTrigger.events.filter(
        (e) => e.type === "fight_call" && e.team === "blue" && (e.t as number) < 1.2,
      );
      expect(blueCallsTrigger.some((e) => e.commit === "engage")).toBe(true);
    });
  });

  describe("peel_priority: full, carry_only, and none (with bodyguard exception)", () => {
    function buildPeelScenario(diverDist: number): { units: UnitState[]; c: typeof DEFAULT_CONSTANTS } {
      const state = makeInstantState(20261218);
      const carry = state.units.find((u) => u.id === "blue:adc")!;
      const support = state.units.find((u) => u.id === "blue:support")!;
      const fighter = state.units.find((u) => u.id === "blue:jungle")!;
      const diver = state.units.find((u) => u.id === "red:jungle")!;
      carry.x = 10;
      carry.y = 7.5;
      support.x = 9.2;
      support.y = 7.5;
      fighter.x = 9.5;
      fighter.y = 8.0;
      diver.x = 10 + diverDist;
      diver.y = 7.5;
      diver.stats.range = 1.5;
      return { units: [carry, support, fighter, diver], c: DEFAULT_CONSTANTS };
    }

    it("full peels at 4.2 tiles, carry_only peels at 3.2 tiles (not 4.2), and none allows only explicit bodyguards", () => {
      const base = {
        a_true: 0.5,
        tactic: "hold_the_pit" as const,
        ignore_perception: true,
        now: 1.0,
        seenAt: {},
        diveStartAt: {},
      };

      // At 4.2 tiles: full detects, carry_only does not
      const sc42 = buildPeelScenario(4.2);
      const full42 = detectDives(sc42.units, sc42.c, { ...base, peel_priority: "full" });
      expect(full42.some((d) => d.carry_id === "blue:adc" && d.geometric_ok)).toBe(true);

      const carryOnly42 = detectDives(sc42.units, sc42.c, { ...base, peel_priority: "carry_only" });
      expect(carryOnly42).toHaveLength(0);

      // At 3.2 tiles: carry_only detects
      const sc32 = buildPeelScenario(3.2);
      const carryOnly32 = detectDives(sc32.units, sc32.c, { ...base, peel_priority: "carry_only" });
      expect(carryOnly32.some((d) => d.carry_id === "blue:adc" && d.geometric_ok)).toBe(true);

      // none without bodyguard suppresses peel
      const noneNoBg = detectDives(sc32.units, sc32.c, { ...base, peel_priority: "none" });
      expect(noneNoBg).toHaveLength(0);

      // none WITH explicit bodyguard allows only that bodyguard to peel for its guarded slot
      const noneWithBg = detectDives(sc32.units, sc32.c, {
        ...base,
        peel_priority: "none",
        bodyguards: { "blue:jungle": "adc" },
      });
      expect(noneWithBg).toHaveLength(1);
      expect(noneWithBg[0]!.peeler_id?.id).toBe("blue:jungle");
      expect(noneWithBg[0]!.carry_id).toBe("blue:adc");
    });
  });

  describe("backward compatibility when strategy is absent", () => {
    it("returns null from activeBlueprint/activeSlotOrder and preserves deterministic match digest", () => {
      const cfg1 = defaultEvenConfig(20261219);
      cfg1.ai_enabled = true;
      cfg1.forced_clock_end = true;
      cfg1.constants = { MATCH_T: 8.0 };

      const cfg2 = defaultEvenConfig(20261219);
      cfg2.ai_enabled = true;
      cfg2.forced_clock_end = true;
      cfg2.constants = { MATCH_T: 8.0 };

      const r1 = simulate(cfg1);
      const r2 = simulate(cfg2);
      expect(r1.state.strategy).toBeUndefined();
      expect(activeBlueprint(r1.state, "blue")).toBeNull();
      expect(activeSlotOrder(r1.state, r1.state.units[0]!)).toBeNull();
      expect(r1.digest).toBe(r2.digest);
    });
  });
});
