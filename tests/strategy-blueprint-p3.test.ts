import { describe, expect, it } from "vitest";
import { KITS } from "../data/champions/kits.js";
import {
  defaultEvenConfig,
  extractFightDiagnostics,
  simulate,
  type MatchConfig,
  type SimEvent,
} from "../sim/index.js";
import {
  applyStrategy,
  compFitScore,
  createStrategyRuntime,
  type Doctrine,
  type SideStrategy,
  type TeamfightBlueprint,
} from "../sim/strategy.js";

const BALANCED_COMP = ["rhedan", "torun", "helvar", "huntress", "ysol"];
const DIVE_COMP = ["vashti", "mott", "kerrig", "huntress", "torun"];

function makeMatchConfig(
  seed: number,
  blueStrat: SideStrategy,
  redStrat: SideStrategy,
  bluePicks = BALANCED_COMP,
  redPicks = BALANCED_COMP,
): MatchConfig {
  const cfg = defaultEvenConfig(seed);
  cfg.ai_enabled = true;
  cfg.objectives = { mode: "points" };
  cfg.teamfight = {
    formation: true,
    spread: true,
    roles: true,
    combo: true,
    ult_timing: true,
    dodge: true,
  };
  cfg.blue.picks = [...bluePicks];
  cfg.red.picks = [...redPicks];
  cfg.strategy = { blue: blueStrat, red: redStrat };
  return cfg;
}

function makeInstantState(seed: number, blueStrat: SideStrategy, redStrat: SideStrategy, picks = BALANCED_COMP) {
  const cfg = defaultEvenConfig(seed);
  cfg.constants = { MATCH_T: 0 };
  cfg.blue.picks = [...picks];
  cfg.red.picks = [...picks];
  cfg.strategy = { blue: blueStrat, red: redStrat };
  return simulate(cfg).state;
}

describe("Phase 3: Post-Fight Tactical Diagnostics & Rebalanced Strategy Multipliers", () => {
  describe("extractFightDiagnostics() on real simulate() matches", () => {
    it("returns finite, non-negative diagnostics with focus_convergence_pct in [0, 1], deterministic & non-mutating", () => {
      const cfg = makeMatchConfig(30301, { doctrine: "hold_the_pit" }, { doctrine: "hunt" });
      const res = simulate(cfg);
      const snapshotBefore = JSON.stringify(res.events);

      const d1 = extractFightDiagnostics(res.events, cfg);
      const d2 = extractFightDiagnostics(res.events, cfg);
      const dNoCfg = extractFightDiagnostics(res.events);

      // Pure & non-mutating
      expect(JSON.stringify(res.events)).toBe(snapshotBefore);
      expect(d1).toEqual(d2);

      for (const side of [d1.blue, d1.red, dNoCfg.blue, dNoCfg.red]) {
        expect(Number.isFinite(side.avg_allies_hit_per_enemy_aoe)).toBe(true);
        expect(side.avg_allies_hit_per_enemy_aoe).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(side.ult_overlaps)).toBe(true);
        expect(side.ult_overlaps).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(side.ult_combos_landed)).toBe(true);
        expect(side.ult_combos_landed).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(side.deaths_holding_r)).toBe(true);
        expect(side.deaths_holding_r).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(side.carry_pressure_s)).toBe(true);
        expect(side.carry_pressure_s).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(side.peel_saves)).toBe(true);
        expect(side.peel_saves).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(side.focus_convergence_pct)).toBe(true);
        expect(side.focus_convergence_pct).toBeGreaterThanOrEqual(0);
        expect(side.focus_convergence_pct).toBeLessThanOrEqual(1);
      }
    });

    it("peel_priority: 'full' yields >= peel_saves compared to peel_priority: 'none' on a dive fixture", () => {
      const seeds = [30401, 30402, 30403, 30404];
      let fullPeels = 0;
      let nonePeels = 0;

      for (const seed of seeds) {
        const cfgFull = makeMatchConfig(
          seed,
          {
            doctrine: "hold_the_pit",
            blueprint: {
              peel_priority: "full",
              slots: { support: { position: "bodyguard", bodyguard_slot: "adc" } },
            },
          },
          { doctrine: "hunt" },
          BALANCED_COMP,
          DIVE_COMP,
        );
        const cfgNone = makeMatchConfig(
          seed,
          {
            doctrine: "hold_the_pit",
            blueprint: {
              peel_priority: "none",
              slots: { support: { position: "frontline" } },
            },
          },
          { doctrine: "hunt" },
          BALANCED_COMP,
          DIVE_COMP,
        );

        const dFull = extractFightDiagnostics(simulate(cfgFull).events, cfgFull);
        const dNone = extractFightDiagnostics(simulate(cfgNone).events, cfgNone);
        fullPeels += dFull.blue.peel_saves;
        nonePeels += dNone.blue.peel_saves;
      }

      expect(fullPeels).toBeGreaterThan(nonePeels);
      expect(nonePeels).toBe(0);
    });

    it("focus_convergence: 'hard' yields higher mean focus_convergence_pct than 'loose' over 40 teamfights", () => {
      const makeClash = (conv: "hard" | "loose", seed: number): MatchConfig => {
        const cfg = makeMatchConfig(
          seed,
          {
            doctrine: "hold_the_pit",
            blueprint: {
              focus_convergence: conv,
              posture: "engage",
              spacing: "tight",
              slots: {
                top: { target: "auto" },
                jungle: { target: "auto" },
                mid: { target: "auto" },
                adc: { target: "auto" },
                support: { target: "auto" },
              },
            },
          },
          { doctrine: "hold_the_pit" },
          ["huntress", "maelis", "isra", "pell", "tarq"],
          ["brannoch", "torun", "tolle", "ostra", "garrow"],
        );
        cfg.objectives = undefined;
        cfg.sim_until = 5;
        cfg.unit_overrides = {
          "blue:top": { x: 11.5, y: 6.0 },
          "blue:jungle": { x: 11.5, y: 7.0 },
          "blue:mid": { x: 11.5, y: 8.0 },
          "blue:adc": { x: 11.5, y: 9.0 },
          "blue:support": { x: 11.5, y: 7.5 },
          "red:top": { x: 15.0, y: 6.0, hp: 5000 },
          "red:jungle": { x: 15.0, y: 7.0, hp: 5000 },
          "red:mid": { x: 15.0, y: 8.0, hp: 5000 },
          "red:adc": { x: 15.0, y: 9.0, hp: 5000 },
          "red:support": { x: 15.0, y: 7.5, hp: 5000 },
        };
        return cfg;
      };

      // A single fight can go either way (hard wins about 60% of seeds), so compare the mean.
      const meanConvergence = (conv: "hard" | "loose"): number => {
        let sum = 0;
        for (let i = 0; i < 40; i++) {
          const cfg = makeClash(conv, 30501 + i);
          sum += extractFightDiagnostics(simulate(cfg).events, cfg).blue.focus_convergence_pct;
        }
        return sum / 40;
      };

      expect(meanConvergence("hard")).toBeGreaterThan(meanConvergence("loose"));
    }, 60_000);
  });

  describe("extractFightDiagnostics() exact metric semantics on synthetic events", () => {
    it("excludes sync_ally pairs from ult_overlaps and counts both CC-lock and sync_ally in ult_combos_landed", () => {
      const bp: TeamfightBlueprint = {
        slots: {
          jungle: { ult: "sync_ally", sync_slot: "top" },
          mid: { ult: "open_fight" },
        },
      };
      const cfg = makeMatchConfig(30601, { doctrine: "hold_the_pit", blueprint: bp }, { doctrine: "hold_the_pit" });
      const topR = KITS.rhedan!.R.name;
      const jgR = KITS.torun!.R.name;
      const midR = KITS.helvar!.R.name;
      const events: SimEvent[] = [
        { t: 10.0, tick: 100, seq: 1, type: "level_up", unit_id: "blue:top", new_level: 5 },
        { t: 10.0, tick: 100, seq: 2, type: "level_up", unit_id: "blue:jungle", new_level: 5 },
        { t: 10.0, tick: 100, seq: 3, type: "level_up", unit_id: "blue:mid", new_level: 5 },
        { t: 10.0, tick: 100, seq: 4, type: "level_up", unit_id: "blue:adc", new_level: 5 },
        // Enemy AoE cast hitting 2 blue allies
        { t: 11.0, tick: 110, seq: 5, type: "cast_start", unit_id: "red:mid", skill_id: midR },
        { t: 11.4, tick: 114, seq: 6, type: "hit", source_id: "red:mid", target_id: "blue:top", skill_id: midR, mitigated: 100 },
        { t: 11.4, tick: 114, seq: 7, type: "hit", source_id: "red:mid", target_id: "blue:mid", skill_id: midR, mitigated: 100 },
        // Blue top casts R at t=12.0; blue jungle (sync_ally -> top) casts R at t=12.5 (NOT an overlap, YES a combo)
        { t: 12.0, tick: 120, seq: 8, type: "cast_start", unit_id: "blue:top", skill_id: topR },
        { t: 12.5, tick: 125, seq: 9, type: "cast_start", unit_id: "blue:jungle", skill_id: jgR },
        // Blue mid casts R at t=13.0 (within 1.5s of both top & jungle -> 2 overlaps); hits CC-locked red:adc -> combo
        { t: 12.8, tick: 128, seq: 10, type: "status_apply", source_id: "blue:top", target_id: "red:adc", kind: "stun", category: "lock", applied_duration: 1.5 },
        { t: 13.0, tick: 130, seq: 11, type: "cast_start", unit_id: "blue:mid", skill_id: midR },
        { t: 13.3, tick: 133, seq: 12, type: "hit", source_id: "blue:mid", target_id: "red:adc", skill_id: midR, mitigated: 250 },
        // Blue adc dies at t=14.0 at level 5 without ever casting R -> deaths_holding_r = 1
        { t: 14.0, tick: 140, seq: 13, type: "death", unit_id: "blue:adc", killer_id: "red:top" },
        // Blue top dies at t=15.0 while R is on cooldown -> NOT holding R
        { t: 15.0, tick: 150, seq: 14, type: "death", unit_id: "blue:top", killer_id: "red:top" },
      ];

      const diag = extractFightDiagnostics(events, cfg);
      expect(diag.blue.avg_allies_hit_per_enemy_aoe).toBeCloseTo(2.0, 5);
      expect(diag.blue.ult_overlaps).toBe(2); // mid overlapped top & jungle; jungle sync_ally(top) excluded
      expect(diag.blue.ult_combos_landed).toBe(2); // jungle via sync_ally + mid via CC lock
      expect(diag.blue.deaths_holding_r).toBe(1); // only adc died holding R
    });
  });

  describe("rebalanced stat multipliers in sim/strategy.ts", () => {
    it("applies lighter doctrine base profiles, RPS counterplay, and comp fit multipliers", () => {
      // Neutral matchup: siege vs siege (no RPS counterplay)
      const sSiege = makeInstantState(30701, { doctrine: "siege" }, { doctrine: "siege" });
      const fitSiege = compFitScore(BALANCED_COMP, "siege");
      const fitDeltaSiege = Math.max(-1, Math.min(1, (fitSiege - 70) / 30));
      const bTop = sSiege.units.find((u) => u.id === "blue:top")!;
      const bAdc = sSiege.units.find((u) => u.id === "blue:adc")!;

      expect(bTop.strategy?.cd).toBeCloseTo(1.12, 6);
      expect(bTop.strategy?.ms).toBeCloseTo(0.98, 6);
      expect(bTop.strategy?.dmg).toBeCloseTo(1 + fitDeltaSiege * 0.06, 6);
      expect(bTop.strategy?.taken).toBeCloseTo(1 - fitDeltaSiege * 0.04, 6);
      expect(bAdc.strategy?.taken).toBeCloseTo((1 - fitDeltaSiege * 0.04) * 0.95, 6);
      expect(sSiege.strategy?.team.blue.cap).toBeCloseTo(0.95, 6);

      // Counter matchup: hold_the_pit (counter) vs hunt (countered)
      const sRps = makeInstantState(30702, { doctrine: "hold_the_pit" }, { doctrine: "hunt" });
      const fitPit = compFitScore(BALANCED_COMP, "hold_the_pit");
      const dPit = Math.max(-1, Math.min(1, (fitPit - 70) / 30));
      const fitHunt = compFitScore(BALANCED_COMP, "hunt");
      const dHunt = Math.max(-1, Math.min(1, (fitHunt - 70) / 30));

      const pitUnit = sRps.units.find((u) => u.id === "blue:top")!;
      const huntUnit = sRps.units.find((u) => u.id === "red:top")!;

      expect(pitUnit.strategy?.dmg).toBeCloseTo(1.03 * (1 + dPit * 0.06), 6);
      expect(pitUnit.strategy?.taken).toBeCloseTo(0.97 * 0.98 * (1 - dPit * 0.04), 6);
      expect(pitUnit.strategy?.ms).toBeCloseTo(0.98, 6);
      expect(sRps.strategy?.team.blue.cap).toBeCloseTo(1.10 * 1.08, 6);

      expect(huntUnit.strategy?.dmg).toBeCloseTo(1.04 * 0.99 * (1 + dHunt * 0.06), 6);
      expect(huntUnit.strategy?.taken).toBeCloseTo(1.03 * 1.01 * (1 - dHunt * 0.04), 6);
      expect(huntUnit.strategy?.ms).toBeCloseTo(1.05, 6);

      // Starve neutral matchup (starve vs starve)
      const sStarve = makeInstantState(30703, { doctrine: "starve" }, { doctrine: "starve" });
      const fitStarve = compFitScore(BALANCED_COMP, "starve");
      const dStarve = Math.max(-1, Math.min(1, (fitStarve - 70) / 30));
      const starveUnit = sStarve.units.find((u) => u.id === "blue:top")!;
      expect(starveUnit.strategy?.dmg).toBeCloseTo(1 + dStarve * 0.06, 6);
      expect(starveUnit.strategy?.ms).toBeCloseTo(1.10, 6);
      expect(sStarve.strategy?.team.blue.cap).toBeCloseTo(1.35, 6);
    });

    it("applies lighter shout stat overlays while keeping behavioral overrides", () => {
      const state = makeInstantState(30704, { doctrine: "hold_the_pit" }, { doctrine: "hold_the_pit" });
      const rt = state.strategy ?? createStrategyRuntime(state);
      const bTop = state.units.find((u) => u.id === "blue:top")!;
      const baseDmg = bTop.strategy!.dmg;
      const baseTaken = bTop.strategy!.taken;
      const baseMs = bTop.strategy!.ms;
      const baseCd = bTop.strategy!.cd;
      const baseCap = rt.team.blue.cap;

      // all_in_pit
      rt.sides.blue.active_shout = { id: "all_in_pit", until: state.t + 20 };
      applyStrategy(state, rt);
      expect(bTop.strategy!.dmg).toBeCloseTo(baseDmg * 1.10, 6);
      expect(bTop.strategy!.taken).toBeCloseTo(baseTaken * 1.10, 6);
      expect(rt.team.blue.cap).toBeCloseTo(baseCap * 1.25, 6);
      expect(rt.team.blue.contest).toBe(true);

      // dive_carry
      rt.sides.blue.active_shout = { id: "dive_carry", until: state.t + 20, focus: "adc" };
      applyStrategy(state, rt);
      expect(bTop.strategy!.ms).toBeCloseTo(baseMs * 1.10, 6);
      expect(bTop.strategy!.taken).toBeCloseTo(baseTaken * 1.08, 6);
      expect(rt.team.blue.cap).toBeCloseTo(baseCap * 0.85, 6);
      expect(rt.team.blue.focus_mult).toBe(2.0);
      expect(bTop.strategy!.vs_slot?.adc).toBeCloseTo(0.15, 6);

      // split_bleed
      rt.sides.blue.active_shout = { id: "split_bleed", until: state.t + 20 };
      applyStrategy(state, rt);
      expect(rt.team.blue.cap).toBeCloseTo(baseCap * 1.30, 6);
      expect(bTop.strategy!.ms).toBeCloseTo(baseMs * 1.12, 6);
      expect(bTop.strategy!.dmg).toBeCloseTo(baseDmg * 0.92, 6);

      // fortify_peel
      rt.sides.blue.active_shout = { id: "fortify_peel", until: state.t + 20 };
      applyStrategy(state, rt);
      expect(bTop.strategy!.taken).toBeCloseTo(baseTaken * 0.90, 6);
      expect(bTop.strategy!.cd).toBeCloseTo(baseCd * 1.15, 6);
      expect(bTop.strategy!.dmg).toBeCloseTo(baseDmg * 0.95, 6);
      expect(bTop.strategy!.ms).toBeCloseTo(baseMs * 0.95, 6);
    });
  });
});
