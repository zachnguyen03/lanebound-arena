/**
 * Q1 / Q3 / Q4 / Q7 unit coverage.
 * - Q1: flag-gated decision trace; digest identical with trace on/off; every
 *   intent/cast decision carries a branch id + cast reason + top-3 target scores.
 * - Q3: low-HP retreat latch (entry, min commit, HP exit, no-enemy exit).
 * - Q4: §9.2 dwell override is applied before the cast is chosen; no cast is
 *   dropped silently (`cast_dropped` never fires because intent == brain intent).
 * - Q7: L1 commit uses the real zone owner in commitThresholds.
 */
import { describe, expect, it } from "vitest";
import { chooseCommit, commitThresholds } from "../sim/ai/fight.js";
import { lowHpRetreat } from "../sim/ai/round3.js";
import { defaultEvenConfig, simulate } from "../sim/index.js";
import { TEAMFIGHT_R3 } from "../sim/cadence.js";
import type { MatchConfig, MatchState, UnitId, UnitState } from "../sim/types.js";

function u(over: Partial<UnitState> & { id: UnitId; team: "blue" | "red" }): UnitState {
  return {
    slot: "mid",
    index: 0,
    champ: "sedge",
    x: 12,
    y: 8,
    vx: 0,
    vy: 0,
    hp: 1000,
    max_hp: 1000,
    xp: 0,
    level: 7,
    alive: true,
    respawn_at: Infinity,
    spawn_shield_until: 0,
    auto_cd: 0,
    auto_windup_left: 0,
    auto_windup_target: null,
    auto_next_start_t: 0,
    stats: {
      hp: 1000,
      regen: 4,
      atk: 70,
      pow: 40,
      pres: 30,
      mres: 28,
      as: 0.9,
      crit: 0.05,
      range: 6,
      ms: 3.3,
    },
    attrs: { aim: 70, reflexes: 70, execution: 70, decision: 70, positioning: 70, teamwork: 70 },
    mastery: 50,
    intent: "Idle",
    waypoint: null,
    scripted_wp_i: 0,
    damage_log: [],
    assist_log: [],
    last_hit_by: null,
    status: {
      effects: [],
      shield_pool: 0,
      stun_until: 0,
      lock_until: 0,
      bind_until: 0,
      root_until: 0,
      blind_until: 0,
      sleep_until: 0,
      hex_until: 0,
      slow_until: 0,
      silence_until: 0,
      disarm_until: 0,
      banish_until: 0,
      timestop_until: 0,
      ground_until: 0,
      spellward_until: 0,
      taunt_until: 0,
      petrify_until: 0,
      dodge_until: 0,
      spellshield_until: 0,
      unkillable_until: 0,
      leaked_until: 0,
      spawn_shield_until: 0,
    },
    attack_reset_pending: false,
    last_damage_t: -Infinity,
    last_dealt_t: -Infinity,
    marks: [],
    cd_q: 0,
    cd_w: 0,
    cd_r: 0,
    cast_left: 0,
    cast_skill: null,
    cast_target: null,
    cast_aim_x: 0,
    cast_aim_y: 0,
    cast_force_hit: false,
    cast_seq: 0,
    cast_snapshot_ids: null,
    break_until: 0,
    commit_until: 0,
    rewind_used: false,
    abandon_scripted_motor: false,
    ai_target_id: null,
    ai_retreat_suppress_until: 0,
    ai_no_trickle_until: 0,
    ai_first_auto_done: false,
    ai_at_planner_wp: false,
    ai_no_freelance: false,
    walk_from_pad_until: 0,
    zone_aura_res: 0,
    flank_buff_until: 0,
    ...over,
    id: over.id,
    team: over.team,
  } as unknown as UnitState;
}

function stateWith(teamfight: NonNullable<MatchConfig["teamfight"]>): MatchState {
  return {
    t: 0,
    units: [],
    config: { seed: 1, teamfight, ai_enabled: true },
  } as unknown as MatchState;
}

describe("Q3 retreat latch", () => {
  it("enters below 30% HP near an enemy and holds for the default 1.5 s commit", () => {
    const st = stateWith({ disengage: true });
    const me = u({ id: "blue:mid", team: "blue", hp: 200, max_hp: 1000 });
    const foe = u({ id: "red:mid", team: "red", x: 14, y: 8 });
    st.units = [me, foe];

    st.t = 1.0;
    expect(lowHpRetreat(st, me)).toBe(true);
    expect(me.ai_low_hp_retreat_since).toBe(1.0);

    // HP recovers above the 30% entry threshold but below exit 55%: still latched.
    me.hp = 450;
    st.t = 1.4;
    expect(lowHpRetreat(st, me)).toBe(true);

    // Minimum commit not elapsed: even a full heal stays latched.
    me.hp = 1000;
    st.t = 2.0;
    expect(lowHpRetreat(st, me)).toBe(true);

    // After 1.5 s committed and healed above 55%: exit.
    st.t = 2.5;
    expect(lowHpRetreat(st, me)).toBe(false);
    expect(me.ai_low_hp_retreat_since).toBeUndefined();
  });

  it("exits after min commit when no enemy is within the exit radius, and re-enters only below 30%", () => {
    const st = stateWith({ disengage: true, retreat_exit_hp: 0.55, retreat_min_commit_s: 1.5, retreat_exit_r: 6 });
    const me = u({ id: "blue:mid", team: "blue", hp: 200, max_hp: 1000 });
    const foe = u({ id: "red:mid", team: "red", x: 14, y: 8 });
    st.units = [me, foe];
    st.t = 0;
    expect(lowHpRetreat(st, me)).toBe(true);
    st.t = 1.6;
    foe.x = 30; // far away
    expect(lowHpRetreat(st, me)).toBe(false);
    // Back in range at 20% HP re-enters.
    foe.x = 14;
    me.hp = 200;
    st.t = 3;
    expect(lowHpRetreat(st, me)).toBe(true);
  });

  it("is inactive without the disengage flag or a kite_back blueprint", () => {
    const st = stateWith({});
    const me = u({ id: "blue:mid", team: "blue", hp: 100, max_hp: 1000 });
    const foe = u({ id: "red:mid", team: "red", x: 13, y: 8 });
    st.units = [me, foe];
    expect(lowHpRetreat(st, me)).toBe(false);
    expect(me.ai_low_hp_retreat_since).toBeUndefined();
  });
});

describe("Q7 ownZone commit thresholds", () => {
  it("L1 commit uses the real zone owner: threshold 0.42/0.32 instead of 0.50/0.35", () => {
    const own = commitThresholds("hold_the_pit", true);
    const neutral = commitThresholds("hold_the_pit", false);
    expect(own).toEqual({ engage: 0.42, disengage: 0.32 });
    expect(neutral).toEqual({ engage: 0.5, disengage: 0.35 });
    // a_true 0.45 is engage with ownership but stays hold without it.
    expect(chooseCommit(0.45, "hold_the_pit", true, "hold", 0)).toBe("engage");
    expect(chooseCommit(0.45, "hold_the_pit", false, "hold", 0)).toBe("hold");
  });

  it("trace records own_zone and the thresholds actually used", () => {
    const cfg: MatchConfig = {
      ...defaultEvenConfig(20261122),
      ai_enabled: true,
      ai_trace: true,
      forced_clock_end: false,
      teamfight: { ...TEAMFIGHT_R3 },
      objectives: { mode: "points" },
    };
    const r = simulate(cfg);
    const calls = (r.ai_trace ?? []).filter((e) => e.type === "ai_l1");
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      const zone = c.own_zone as boolean;
      const th = c.thresholds as { engage: number; disengage: number };
      expect(th).toEqual(commitThresholds(c.tactic as "hold_the_pit", zone));
    }
    // In points mode a team owns the zone when it holds more capture points than
    // the enemy; at least one full match reaches that state on a fight call.
    expect(calls.some((c) => c.own_zone === true)).toBe(true);
  });
});

describe("Q1 decision trace", () => {
  it("is flag-gated: no ai_trace without MatchConfig.ai_trace, present with it, digest identical", () => {
    const base = { ...defaultEvenConfig(20261122), ai_enabled: true, teamfight: { ...TEAMFIGHT_R3 }, objectives: { mode: "points" as const } };
    const off = simulate(base);
    const on = simulate({ ...base, ai_trace: true });
    expect(off.ai_trace).toBeUndefined();
    expect(on.ai_trace).toBeDefined();
    expect(on.digest).toBe(off.digest);
    expect(on.events.filter((e) => e.type === "cast_dropped")).toHaveLength(0);
  });

  it("every decision carries a known branch; a cast carries tier + reason and top-3 target scores", () => {
    const r = simulate({
      ...defaultEvenConfig(20261122),
      ai_enabled: true,
      ai_trace: true,
      teamfight: { ...TEAMFIGHT_R3 },
      objectives: { mode: "points" },
    });
    const trace = r.ai_trace ?? [];
    const dec = trace.filter((e) => e.type === "ai_decision");
    expect(dec.length).toBeGreaterThan(0);
    const branches = new Set(dec.map((e) => e.branch));
    expect(branches.size).toBeGreaterThan(3);
    for (const e of dec) {
      expect(typeof e.branch).toBe("string");
      expect(e.branch).not.toBe("");
    }
    const casted = dec.filter((e) => e.cast !== null);
    expect(casted.length).toBeGreaterThan(0);
    for (const e of casted) {
      const ct = e.cast_trace as { reason: string | null; proposal?: { skill: string; tier?: string } } | null;
      expect(ct).toBeTruthy();
      expect(ct!.reason).toBeNull();
      expect(ct!.proposal?.skill).toBe((e.cast as { skill: string }).skill);
      expect(typeof ct!.proposal?.tier).toBe("string");
    }
    const withScores = dec.filter((e) => Array.isArray(e.target_scores) && (e.target_scores as unknown[]).length > 0);
    expect(withScores.length).toBeGreaterThan(0);
    for (const e of withScores) {
      const ts = e.target_scores as Array<{ id: string; score: number; factors: Record<string, number> }>;
      expect(ts.length).toBeLessThanOrEqual(3);
      for (let i = 1; i < ts.length; i++) expect(ts[i - 1]!.score).toBeGreaterThanOrEqual(ts[i]!.score);
      expect(ts[0]!.factors).toHaveProperty("value");
      expect(ts[0]!.factors).toHaveProperty("killability");
    }
    // A rejected cast attempt is explained too (no_tier_proposal / gates / ult_gate / ult_worth_it).
    const rejected = dec.filter((e) => e.cast === null && (e.cast_trace as { reason?: string } | null)?.reason);
    expect(rejected.length).toBeGreaterThan(0);
  });

  it("is re-derivable from the seed (two runs produce identical traces)", () => {
    const cfg: MatchConfig = {
      ...defaultEvenConfig(20261122),
      ai_enabled: true,
      ai_trace: true,
      teamfight: { ...TEAMFIGHT_R3 },
      objectives: { mode: "points" },
      constants: { MATCH_T: 6 },
    };
    const a = simulate(cfg).ai_trace;
    const b = simulate(cfg).ai_trace;
    expect(a).toEqual(b);
  });
});

describe("Q4 cast is evaluated against the final intent", () => {
  it("brainPlanner dwell override returns the overridden intent with the cast checked against it (no cast dropped)", () => {
    // Direct unit: unit on the pad path? Use a real trace: every decision's intent
    // equals brain_intent (the dwell override now happens inside brainDecide), and
    // tick never emits cast_dropped.
    const r = simulate({
      ...defaultEvenConfig(20261122),
      ai_enabled: true,
      ai_trace: true,
      teamfight: { ...TEAMFIGHT_R3 },
      objectives: { mode: "points" },
    });
    const dec = (r.ai_trace ?? []).filter((e) => e.type === "ai_decision");
    for (const e of dec) {
      expect(e.intent).toBe(e.brain_intent);
      if (e.cast !== null) expect(e.cast_applied).toBe(true);
      if (e.branch === "planner_dwell_override") {
        expect(["Retreat", "Idle", "HoldZone"]).toContain(e.intent);
      }
    }
    expect(r.events.filter((e) => e.type === "cast_dropped")).toHaveLength(0);
  });
});
