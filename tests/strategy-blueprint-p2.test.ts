import { describe, expect, it } from "vitest";
import { evaluateCastPolicy } from "../sim/ai/cast_policy.js";
import { blueprintUltGate, type BlueprintUltContext } from "../sim/ai/round3.js";
import { pickUnitTarget, targetingScore } from "../sim/ai/target.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import type { ResolvedSlotOrder, TeamfightBlueprint } from "../sim/strategy.js";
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

function makeSlotOrder(overrides: Partial<ResolvedSlotOrder>): ResolvedSlotOrder {
  return {
    map_duty: "auto",
    position: "auto",
    bodyguard_slot: "adc",
    target: "auto",
    priority_slot: null,
    ult: "auto",
    sync_slot: null,
    ...overrides,
  };
}

function applyTestCc(target: UnitState, kind: "stun" | "root", category: "lock" | "bind"): void {
  target.status.effects.push({
    kind,
    category,
    school: "magic",
    remaining: 1.5,
    raw_duration: 1.5,
    applied_duration: 1.5,
    source_id: "blue:top",
  });
}

describe("Phase 2: Per-Slot Target Priority, Focus Convergence & Condition-Based Ult Policies", () => {
  describe("per-slot target policies", () => {
    it("nearest_safe prefers closer Tank over backline Marksman behind Tank and ignores team focus override", () => {
      const state = makeInstantState(20262001);
      const bAdc = state.units.find((u) => u.id === "blue:adc")!;
      const rTop = state.units.find((u) => u.id === "red:top")!; // brannoch (Tank)
      const rAdc = state.units.find((u) => u.id === "red:adc")!; // huntress (Marksman)
      bAdc.x = 8;
      bAdc.y = 7.5;
      rTop.x = 9.5;
      rTop.y = 7.5; // directly between bAdc and rAdc, close to bAdc
      rAdc.x = 14.0;
      rAdc.y = 7.5;

      const enemies = [rTop, rAdc];
      const baseOpts = {
        c: DEFAULT_CONSTANTS,
        focusId: rAdc.id,
        peeling: false,
        peelDiverId: null,
        tactic: "hold_the_pit" as const,
        currentTarget: null,
        zoneCenter: DEFAULT_CONSTANTS.ZONE_CENTER,
        zoneR: DEFAULT_CONSTANTS.ZONE_RADIUS,
        all: [bAdc, rTop, rAdc],
        intentTarget: {},
        teamwork: 80,
      };

      // Default auto with focus on rAdc picks rAdc
      expect(pickUnitTarget(bAdc, enemies, baseOpts)).toBe(rAdc.id);

      // nearest_safe penalizes distance + Tank line-of-sight blocker AND disables team-focus override
      const safeTarget = pickUnitTarget(bAdc, enemies, {
        ...baseOpts,
        slotOrder: makeSlotOrder({ target: "nearest_safe" }),
      });
      expect(safeTarget).toBe(rTop.id);
    });

    it("priority_slot prefers designated slot and grants flank reach forgiveness", () => {
      const state = makeInstantState(20262002);
      const bJg = state.units.find((u) => u.id === "blue:jungle")!;
      const rTop = state.units.find((u) => u.id === "red:top")!;
      const rMid = state.units.find((u) => u.id === "red:mid")!;
      const rSup = state.units.find((u) => u.id === "red:support")!;
      bJg.x = 8;
      bJg.y = 7.5;
      rTop.x = 10;
      rTop.y = 7.5;
      rMid.x = 11;
      rMid.y = 7.5;
      rSup.x = 13.5;
      rSup.y = 7.5;

      const chosen = pickUnitTarget(bJg, [rTop, rMid, rSup], {
        c: DEFAULT_CONSTANTS,
        focusId: null,
        peeling: false,
        peelDiverId: null,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneCenter: DEFAULT_CONSTANTS.ZONE_CENTER,
        zoneR: DEFAULT_CONSTANTS.ZONE_RADIUS,
        all: [bJg, rTop, rMid, rSup],
        intentTarget: {},
        slotOrder: makeSlotOrder({
          position: "flank_north",
          target: "priority_slot",
          priority_slot: "support",
        }),
      });
      expect(chosen).toBe(rSup.id);

      // Verify flank reach forgiveness increases score on a far priority slot vs non-flank
      rSup.x = 20;
      const flankScore = targetingScore(bJg, rSup, {
        c: DEFAULT_CONSTANTS,
        focusId: null,
        peeling: false,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneOccupiedByTarget: false,
        isolated: true,
        all: [bJg, rSup],
        intentTarget: {},
        slotOrder: makeSlotOrder({
          position: "flank_north",
          target: "priority_slot",
          priority_slot: "support",
        }),
      });
      const nonFlankScore = targetingScore(bJg, rSup, {
        c: DEFAULT_CONSTANTS,
        focusId: null,
        peeling: false,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneOccupiedByTarget: false,
        isolated: true,
        all: [bJg, rSup],
        intentTarget: {},
        slotOrder: makeSlotOrder({
          position: "frontline",
          target: "priority_slot",
          priority_slot: "support",
        }),
      });
      expect(flankScore).toBeGreaterThan(nonFlankScore * 1.3);
    });

    it("lowest_hp strongly prefers a wounded enemy (<35% HP bonus)", () => {
      const state = makeInstantState(20262003);
      const bAdc = state.units.find((u) => u.id === "blue:adc")!;
      const rTop = state.units.find((u) => u.id === "red:top")!;
      const rAdc = state.units.find((u) => u.id === "red:adc")!;
      bAdc.x = 10;
      bAdc.y = 7.5;
      rTop.x = 13;
      rTop.y = 7.5;
      rAdc.x = 13;
      rAdc.y = 8.0;
      rTop.hp = rTop.max_hp * 0.3; // wounded tank
      rAdc.hp = rAdc.max_hp; // full-HP marksman

      const chosen = pickUnitTarget(bAdc, [rTop, rAdc], {
        c: DEFAULT_CONSTANTS,
        focusId: null,
        peeling: false,
        peelDiverId: null,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneCenter: DEFAULT_CONSTANTS.ZONE_CENTER,
        zoneR: DEFAULT_CONSTANTS.ZONE_RADIUS,
        all: [bAdc, rTop, rAdc],
        intentTarget: {},
        slotOrder: makeSlotOrder({ target: "lowest_hp" }),
      });
      expect(chosen).toBe(rTop.id);
    });

    it("cc_target prefers a locked or rooted enemy with 2.6x killability", () => {
      const state = makeInstantState(20262004);
      const bMid = state.units.find((u) => u.id === "blue:mid")!;
      const rMid = state.units.find((u) => u.id === "red:mid")!;
      const rAdc = state.units.find((u) => u.id === "red:adc")!;
      bMid.x = 10;
      bMid.y = 7.5;
      rMid.x = 13;
      rMid.y = 7.5;
      rAdc.x = 13;
      rAdc.y = 7.5;
      applyTestCc(rMid, "root", "bind");

      const scoreAuto = targetingScore(bMid, rMid, {
        c: DEFAULT_CONSTANTS,
        focusId: null,
        peeling: false,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneOccupiedByTarget: false,
        isolated: false,
        all: [bMid, rMid, rAdc],
        intentTarget: {},
        slotOrder: makeSlotOrder({ target: "auto" }),
      });
      const scoreCc = targetingScore(bMid, rMid, {
        c: DEFAULT_CONSTANTS,
        focusId: null,
        peeling: false,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneOccupiedByTarget: false,
        isolated: false,
        all: [bMid, rMid, rAdc],
        intentTarget: {},
        slotOrder: makeSlotOrder({ target: "cc_target" }),
      });
      expect(scoreCc / scoreAuto).toBeCloseTo(2.6, 5);

      const chosen = pickUnitTarget(bMid, [rMid, rAdc], {
        c: DEFAULT_CONSTANTS,
        focusId: null,
        peeling: false,
        peelDiverId: null,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneCenter: DEFAULT_CONSTANTS.ZONE_CENTER,
        zoneR: DEFAULT_CONSTANTS.ZONE_RADIUS,
        all: [bMid, rMid, rAdc],
        intentTarget: {},
        slotOrder: makeSlotOrder({ target: "cc_target" }),
      });
      expect(chosen).toBe(rMid.id);
    });

    it("peel_carry prioritizes a diver near and targeting own ADC", () => {
      const state = makeInstantState(20262005);
      const bSup = state.units.find((u) => u.id === "blue:support")!;
      const bAdc = state.units.find((u) => u.id === "blue:adc")!;
      const rTop = state.units.find((u) => u.id === "red:top")!;
      const rAdc = state.units.find((u) => u.id === "red:adc")!;
      bAdc.x = 8;
      bAdc.y = 7.5;
      bSup.x = 9.5;
      bSup.y = 7.5;
      rTop.x = 10.5;
      rTop.y = 7.5; // 2.5 tiles from bAdc (<= 4.5)
      rAdc.x = 14.0;
      rAdc.y = 7.5; // 6.0 tiles from bAdc (> 4.5)

      const chosen = pickUnitTarget(bSup, [rTop, rAdc], {
        c: DEFAULT_CONSTANTS,
        focusId: null,
        peeling: false,
        peelDiverId: null,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneCenter: DEFAULT_CONSTANTS.ZONE_CENTER,
        zoneR: DEFAULT_CONSTANTS.ZONE_RADIUS,
        all: [bSup, bAdc, rTop, rAdc],
        intentTarget: { [rTop.id]: bAdc.id },
        slotOrder: makeSlotOrder({ target: "peel_carry", bodyguard_slot: "adc" }),
      });
      expect(chosen).toBe(rTop.id);
    });

    it("team_focus increases call multiplier (1.65) and follow-focus slack (+0.25)", () => {
      const state = makeInstantState(20262006);
      const bMid = state.units.find((u) => u.id === "blue:mid")!;
      const rMid = state.units.find((u) => u.id === "red:mid")!;
      const rAdc = state.units.find((u) => u.id === "red:adc")!;
      bMid.x = 10;
      bMid.y = 7.5;
      rAdc.x = 12.5;
      rAdc.y = 7.5; // strong local target
      rMid.x = 13.5;
      rMid.y = 7.5; // focus target slightly further away + lower class value

      const baseOpts = {
        c: DEFAULT_CONSTANTS,
        focusId: rMid.id,
        peeling: false,
        peelDiverId: null,
        tactic: "hold_the_pit" as const,
        currentTarget: null,
        zoneCenter: DEFAULT_CONSTANTS.ZONE_CENTER,
        zoneR: DEFAULT_CONSTANTS.ZONE_RADIUS,
        all: [bMid, rMid, rAdc],
        intentTarget: {},
        teamwork: 30, // low teamwork normally ignores focus
      };

      // With low teamwork and auto target, bMid picks local best (rAdc)
      expect(pickUnitTarget(bMid, [rMid, rAdc], baseOpts)).toBe(rAdc.id);

      // With team_focus, higher call (1.65) + slack (+0.25) pulls bMid onto rMid
      const focused = pickUnitTarget(bMid, [rMid, rAdc], {
        ...baseOpts,
        slotOrder: makeSlotOrder({ target: "team_focus" }),
      });
      expect(focused).toBe(rMid.id);
    });
  });

  describe("focus_convergence target stacking", () => {
    it("loose caps at 2 allies per target while hard allows 4+ allies to converge on one target", () => {
      const state = makeInstantState(20262007);
      const bTop = state.units.find((u) => u.id === "blue:top")!;
      const bJg = state.units.find((u) => u.id === "blue:jungle")!;
      const bMid = state.units.find((u) => u.id === "blue:mid")!;
      const bAdc = state.units.find((u) => u.id === "blue:adc")!;
      const bSup = state.units.find((u) => u.id === "blue:support")!;
      const rAdc = state.units.find((u) => u.id === "red:adc")!;
      const rMid = state.units.find((u) => u.id === "red:mid")!;

      for (const a of [bTop, bJg, bMid, bAdc, bSup]) {
        a.x = 10;
        a.y = 7.5;
      }
      rAdc.x = 13;
      rAdc.y = 7.5;
      rMid.x = 13.5;
      rMid.y = 7.5;

      // 2 allies already targeting rAdc -> 3rd ally under `loose` overflows to rMid
      const loosePick = pickUnitTarget(bMid, [rAdc, rMid], {
        c: DEFAULT_CONSTANTS,
        focusId: rAdc.id,
        peeling: false,
        peelDiverId: null,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneCenter: DEFAULT_CONSTANTS.ZONE_CENTER,
        zoneR: DEFAULT_CONSTANTS.ZONE_RADIUS,
        all: [bTop, bJg, bMid, bAdc, bSup, rAdc, rMid],
        intentTarget: { [bTop.id]: rAdc.id, [bJg.id]: rAdc.id },
        focusConvergence: "loose",
      });
      expect(loosePick).toBe(rMid.id);

      // 4 allies already targeting rAdc -> 5th ally under `hard` still converges on rAdc
      const hardPick = pickUnitTarget(bSup, [rAdc, rMid], {
        c: DEFAULT_CONSTANTS,
        focusId: rAdc.id,
        peeling: false,
        peelDiverId: null,
        tactic: "hold_the_pit",
        currentTarget: null,
        zoneCenter: DEFAULT_CONSTANTS.ZONE_CENTER,
        zoneR: DEFAULT_CONSTANTS.ZONE_RADIUS,
        all: [bTop, bJg, bMid, bAdc, bSup, rAdc, rMid],
        intentTarget: {
          [bTop.id]: rAdc.id,
          [bJg.id]: rAdc.id,
          [bMid.id]: rAdc.id,
          [bAdc.id]: rAdc.id,
        },
        focusConvergence: "hard",
      });
      expect(hardPick).toBe(rAdc.id);
    });
  });

  describe("condition-based ultimate policies & universal emergency valve", () => {
    it("open_fight allows R with bypassUltWorthIt once fight is active, requires >=1 AoE hit, and bypasses hold_R", () => {
      const state = makeInstantState(20262008, {
        blue: {
          doctrine: "hold_the_pit",
          combo_style: "hold_R",
          blueprint: {
            slots: {
              top: { ult: "open_fight" },
              adc: { ult: "open_fight" },
            },
          },
        },
        red: { doctrine: "hold_the_pit" },
      });
      const bTop = state.units.find((u) => u.id === "blue:top")!; // brannoch (AoE R)
      const bAdc = state.units.find((u) => u.id === "blue:adc")!; // huntress (target R)
      const rTop = state.units.find((u) => u.id === "red:top")!;
      bTop.x = 12;
      bTop.y = 7.5;
      bAdc.x = 10;
      bAdc.y = 7.5;
      rTop.x = 13.5;
      rTop.y = 7.5;

      const ctx: BlueprintUltContext = {
        c: DEFAULT_CONSTANTS,
        fightStartT: 0,
        fightIds: [bTop.id, bAdc.id, rTop.id],
        aTrue: 0.45,
      };

      // Target R allowed with bypassUltWorthIt
      const resAdc = blueprintUltGate(state, bAdc, { skill: "R", target_id: rTop.id }, ctx);
      expect(resAdc).toEqual({ allow: true, bypassUltWorthIt: true });

      // AoE R with enemy inside radius allowed; enemy far outside radius blocked
      const resAoeHit = blueprintUltGate(state, bTop, { skill: "R", target_id: null, aim_x: 13.5, aim_y: 7.5 }, ctx);
      expect(resAoeHit).toEqual({ allow: true, bypassUltWorthIt: true });

      rTop.x = 22;
      const resAoeMiss = blueprintUltGate(state, bTop, { skill: "R", target_id: null, aim_x: 12, aim_y: 7.5 }, ctx);
      expect(resAoeMiss.allow).toBe(false);

      // hold_R bypass in cast_policy.ts for open_fight (maelis R checks holdRBlocks on P4):
      const cfgMaelis = makeBaseConfig(20262008);
      cfgMaelis.blue.picks = ["brannoch", "kerrig", "saelo", "maelis", "ysol"];
      cfgMaelis.constants = { MATCH_T: 0 };
      cfgMaelis.strategy = {
        blue: {
          doctrine: "hold_the_pit",
          combo_style: "hold_R",
          blueprint: { slots: { adc: { ult: "open_fight" } } },
        },
        red: { doctrine: "hold_the_pit" },
      };
      const stMaelis = simulate(cfgMaelis).state;
      const mAdc = stMaelis.units.find((u) => u.id === "blue:adc")!;
      const mEnemy = stMaelis.units.find((u) => u.id === "red:top")!;
      mAdc.x = 10;
      mAdc.y = 7.5;
      mAdc.attrs.execution = 50;
      mAdc.mastery = 50; // rHoldHp(50) = 0.55
      mEnemy.x = 13.5;
      mEnemy.y = 7.5;
      mEnemy.hp = mEnemy.max_hp * 0.5; // > 0.40 (hold_R blocks), <= rHoldHp (0.55)
      mAdc.level = 7;
      mAdc.cd_q = 5;
      mAdc.cd_w = 5;
      mAdc.cd_r = 0;
      const castOpen = evaluateCastPolicy(stMaelis, mAdc, {
        c: DEFAULT_CONSTANTS,
        focusId: mEnemy.id,
        commit: "engage",
        aTrue: 0.45, // < 0.55 and target 50% HP -> hold_R would normally block R
        tactic: "hold_the_pit",
        fightIds: [mAdc.id, mEnemy.id],
        comboStyle: "hold_R",
        ignorePerception: true,
      });
      expect(castOpen?.skill).toBe("R");

      // Under ult: "auto", hold_R blocks the exact same cast:
      stMaelis.strategy!.sides.blue.blueprint.slots.adc.ult = "auto";
      const castBlocked = evaluateCastPolicy(stMaelis, mAdc, {
        c: DEFAULT_CONSTANTS,
        focusId: mEnemy.id,
        commit: "engage",
        aTrue: 0.45,
        tactic: "hold_the_pit",
        fightIds: [mAdc.id, mEnemy.id],
        comboStyle: "hold_R",
        ignorePerception: true,
      });
      expect(castBlocked).toBeNull();
    });

    it("follow_cc holds until target/AoE enemy is CC'd or 4.0s fight timeout elapses", () => {
      const state = makeInstantState(20262009, {
        blue: {
          doctrine: "hold_the_pit",
          blueprint: { slots: { adc: { ult: "follow_cc" } } },
        },
        red: { doctrine: "hold_the_pit" },
      });
      const bAdc = state.units.find((u) => u.id === "blue:adc")!;
      const rTop = state.units.find((u) => u.id === "red:top")!;
      state.t = 2.0;

      const ctx: BlueprintUltContext = {
        c: DEFAULT_CONSTANTS,
        fightStartT: 0.5,
        fightIds: [bAdc.id, rTop.id],
      };

      // Not CC'd and only 1.5s elapsed -> hold
      expect(blueprintUltGate(state, bAdc, { skill: "R", target_id: rTop.id }, ctx).allow).toBe(false);

      // 4.0s timeout elapsed -> allow
      state.t = 4.5;
      expect(blueprintUltGate(state, bAdc, { skill: "R", target_id: rTop.id }, ctx).allow).toBe(true);

      // Before timeout, if target is locked -> allow
      state.t = 2.0;
      applyTestCc(rTop, "stun", "lock");
      expect(blueprintUltGate(state, bAdc, { skill: "R", target_id: rTop.id }, ctx).allow).toBe(true);
    });

    it("sync_ally respects comboFollowS, degrades when sync_slot is dead or on long CD, and desyncs at low teamwork", () => {
      const state = makeInstantState(20262010, {
        blue: {
          doctrine: "hunt",
          blueprint: { slots: { jungle: { ult: "sync_ally", sync_slot: "top" } } },
        },
        red: { doctrine: "hold_the_pit" },
      });
      const bTop = state.units.find((u) => u.id === "blue:top")!;
      const bJg = state.units.find((u) => u.id === "blue:jungle")!;
      const rAdc = state.units.find((u) => u.id === "red:adc")!;
      bJg.attrs.teamwork = 80;
      bJg.attrs.execution = 50; // comboFollowS(50) = 0.35s
      bJg.mastery = 50;
      bTop.cd_r = 0;
      state.t = 5.0;

      const baseCtx: BlueprintUltContext = {
        c: DEFAULT_CONSTANTS,
        fightStartT: 4.0,
        fightSeq: 1,
        lastRCastAt: {},
      };

      // Ally hasn't cast R yet -> hold
      expect(blueprintUltGate(state, bJg, { skill: "R", target_id: rAdc.id }, baseCtx).allow).toBe(false);

      // Ally cast R at t=5.0 -> at t=5.2 (0.2s < 0.35s followDelay), still holds even though ally.cd_r is now 40
      bTop.cd_r = 40;
      state.t = 5.2;
      expect(
        blueprintUltGate(state, bJg, { skill: "R", target_id: rAdc.id }, {
          ...baseCtx,
          lastRCastAt: { [bTop.id]: 5.0 },
        }).allow,
      ).toBe(false);

      // At t=5.4 (0.4s >= 0.35s and <= 2.0s) -> allow!
      state.t = 5.4;
      expect(
        blueprintUltGate(state, bJg, { skill: "R", target_id: rAdc.id }, {
          ...baseCtx,
          lastRCastAt: { [bTop.id]: 5.0 },
        }).allow,
      ).toBe(true);

      // Long CD degradation (>8s and not recently cast) -> allow
      state.t = 10.0;
      bTop.cd_r = 25;
      expect(
        blueprintUltGate(state, bJg, { skill: "R", target_id: rAdc.id }, {
          ...baseCtx,
          lastRCastAt: { [bTop.id]: 5.0 },
        }).allow,
      ).toBe(true);

      // Dead ally degradation -> allow
      bTop.cd_r = 0;
      bTop.alive = false;
      expect(blueprintUltGate(state, bJg, { skill: "R", target_id: rAdc.id }, baseCtx).allow).toBe(true);

      // Low teamwork (<35) deterministic desync across fightSeq values
      bTop.alive = true;
      bJg.attrs.teamwork = 20;
      let desyncs = 0;
      for (let seq = 1; seq <= 40; seq++) {
        const res = blueprintUltGate(state, bJg, { skill: "R", target_id: rAdc.id }, {
          ...baseCtx,
          fightSeq: seq,
        });
        if (res.allow) desyncs += 1;
      }
      expect(desyncs).toBeGreaterThan(0);
      expect(desyncs).toBeLessThan(40);
    });

    it("stagger holds during teamwork-scaled window after ally offensive R, with <30% HP and >=3 AoE overrides", () => {
      const state = makeInstantState(20262011, {
        blue: {
          doctrine: "hunt",
          blueprint: { slots: { mid: { ult: "stagger" }, top: { ult: "stagger" } } },
        },
        red: { doctrine: "hold_the_pit" },
      });
      const bMid = state.units.find((u) => u.id === "blue:mid")!;
      const bTop = state.units.find((u) => u.id === "blue:top")!; // brannoch AoE R
      const rTop = state.units.find((u) => u.id === "red:top")!;
      const rJg = state.units.find((u) => u.id === "red:jungle")!;
      const rMid = state.units.find((u) => u.id === "red:mid")!;
      // Spread enemies out so AoE doesn't hit >=3 by default
      for (const e of state.units.filter((u) => u.team === "red")) {
        e.x = 22;
        e.y = 14;
      }
      rTop.x = 12;
      rTop.y = 7.5;

      bMid.attrs.teamwork = 90; // win = 3.0s
      state.t = 7.0; // 2.0s after ally offensive R at 5.0 -> inside 3.0s window
      const ctx: BlueprintUltContext = {
        c: DEFAULT_CONSTANTS,
        fightStartT: 4.0,
        lastTeamOffensiveRAt: { blue: { t: 5.0, unit_id: "blue:adc" }, red: null },
      };

      // High teamwork (3.0s window): holds at dt=2.0s
      expect(blueprintUltGate(state, bMid, { skill: "R", target_id: rTop.id }, ctx).allow).toBe(false);

      // Low teamwork (20 -> 1.5s window): allows at dt=2.0s
      bMid.attrs.teamwork = 20;
      expect(blueprintUltGate(state, bMid, { skill: "R", target_id: rTop.id }, ctx).allow).toBe(true);

      // High teamwork, but target < 30% HP -> override allows
      bMid.attrs.teamwork = 90;
      rTop.hp = rTop.max_hp * 0.25;
      expect(blueprintUltGate(state, bMid, { skill: "R", target_id: rTop.id }, ctx).allow).toBe(true);

      // High teamwork, full HP targets, but >=3 enemies in AoE -> override allows
      rTop.hp = rTop.max_hp;
      bTop.attrs.teamwork = 90;
      bTop.x = 12;
      bTop.y = 7.5;
      rTop.x = 12.5;
      rTop.y = 7.5;
      rJg.x = 12.8;
      rJg.y = 7.5;
      rMid.x = 12.6;
      rMid.y = 7.8;
      expect(
        blueprintUltGate(state, bTop, { skill: "R", target_id: null, aim_x: 12.6, aim_y: 7.5 }, ctx).allow,
      ).toBe(true);
    });

    it("peel_save allows on diver near carry, hurt ally within 6.5 tiles, or aTrue <= 0.42", () => {
      const state = makeInstantState(20262012, {
        blue: {
          doctrine: "hold_the_pit",
          blueprint: { slots: { support: { ult: "peel_save", bodyguard_slot: "adc" } } },
        },
        red: { doctrine: "hold_the_pit" },
      });
      const bSup = state.units.find((u) => u.id === "blue:support")!;
      const bAdc = state.units.find((u) => u.id === "blue:adc")!;
      const rTop = state.units.find((u) => u.id === "red:top")!;
      bSup.x = 8;
      bSup.y = 7.5;
      bAdc.x = 9;
      bAdc.y = 7.5;
      // Place all red units far away (> 4.0 from ADC)
      for (const e of state.units.filter((u) => u.team === "red")) {
        e.x = 20;
        e.y = 7.5;
      }

      const safeCtx: BlueprintUltContext = { c: DEFAULT_CONSTANTS, fightStartT: 1.0, aTrue: 0.55 };
      expect(blueprintUltGate(state, bSup, { skill: "R", target_id: bAdc.id }, safeCtx).allow).toBe(false);

      // (a) Diver within 4.0 tiles of ADC
      rTop.x = 12.5; // 3.5 tiles from bAdc
      expect(blueprintUltGate(state, bSup, { skill: "R", target_id: bAdc.id }, safeCtx).allow).toBe(true);

      // (b) Hurt ally within 6.5 tiles (<45% HP)
      rTop.x = 20;
      bAdc.hp = bAdc.max_hp * 0.4;
      expect(blueprintUltGate(state, bSup, { skill: "R", target_id: bAdc.id }, safeCtx).allow).toBe(true);

      // (c) Losing fight aTrue <= 0.42
      bAdc.hp = bAdc.max_hp;
      expect(
        blueprintUltGate(state, bSup, { skill: "R", target_id: bAdc.id }, { ...safeCtx, aTrue: 0.4 }).allow,
      ).toBe(true);
    });

    it("execute holds offensive R until target < 45% HP or aTrue >= 0.55", () => {
      const state = makeInstantState(20262013, {
        blue: {
          doctrine: "hold_the_pit",
          blueprint: { slots: { adc: { ult: "execute" } } },
        },
        red: { doctrine: "hold_the_pit" },
      });
      const bAdc = state.units.find((u) => u.id === "blue:adc")!;
      const rTop = state.units.find((u) => u.id === "red:top")!;

      const ctx: BlueprintUltContext = { c: DEFAULT_CONSTANTS, fightStartT: 1.0, aTrue: 0.5 };
      expect(blueprintUltGate(state, bAdc, { skill: "R", target_id: rTop.id }, ctx).allow).toBe(false);

      // aTrue >= 0.55 -> allow
      expect(
        blueprintUltGate(state, bAdc, { skill: "R", target_id: rTop.id }, { ...ctx, aTrue: 0.56 }).allow,
      ).toBe(true);

      // target HP < 45% -> allow
      rTop.hp = rTop.max_hp * 0.4;
      expect(blueprintUltGate(state, bAdc, { skill: "R", target_id: rTop.id }, ctx).allow).toBe(true);
    });

    it("universal emergency valve (<25% HP) bypasses any hold gate", () => {
      const state = makeInstantState(20262014, {
        blue: {
          doctrine: "hold_the_pit",
          blueprint: { slots: { adc: { ult: "execute" } } },
        },
        red: { doctrine: "hold_the_pit" },
      });
      const bAdc = state.units.find((u) => u.id === "blue:adc")!;
      const rTop = state.units.find((u) => u.id === "red:top")!;
      bAdc.hp = bAdc.max_hp * 0.2;

      const res = blueprintUltGate(
        state,
        bAdc,
        { skill: "R", target_id: rTop.id },
        { c: DEFAULT_CONSTANTS, fightStartT: 1.0, aTrue: 0.4 },
      );
      expect(res).toEqual({ allow: true, bypassUltWorthIt: true });
    });
  });

  describe("backward compatibility when strategy is absent", () => {
    it("produces identical match digest and no-ops blueprintUltGate when strategy is omitted", () => {
      const cfg1 = defaultEvenConfig(20262015);
      cfg1.ai_enabled = true;
      cfg1.forced_clock_end = true;
      cfg1.constants = { MATCH_T: 8.0 };

      const cfg2 = defaultEvenConfig(20262015);
      cfg2.ai_enabled = true;
      cfg2.forced_clock_end = true;
      cfg2.constants = { MATCH_T: 8.0 };

      const r1 = simulate(cfg1);
      const r2 = simulate(cfg2);
      expect(r1.state.strategy).toBeUndefined();
      expect(r1.digest).toBe(r2.digest);

      const bAdc = r1.state.units.find((u) => u.id === "blue:adc")!;
      const rTop = r1.state.units.find((u) => u.id === "red:top")!;
      expect(
        blueprintUltGate(
          r1.state,
          bAdc,
          { skill: "R", target_id: rTop.id },
          { c: DEFAULT_CONSTANTS, fightStartT: 0, aTrue: 0.3 },
        ),
      ).toEqual({ allow: true });
    });
  });
});
