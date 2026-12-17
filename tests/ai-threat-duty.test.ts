/**
 * AI under-fire response + side-duty release regressions.
 */
import { describe, expect, it } from "vitest";
import { brainDecide } from "../sim/ai/brain.js";
import {
  planObjective,
  sideDutyPlan,
  type TacticPreset,
} from "../sim/ai/planner.js";
import { tickAutos } from "../sim/combat.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { RngBank } from "../sim/rng.js";
import { emptyStatus } from "../sim/status.js";
import type { MatchState, UnitState } from "../sim/types.js";

const c = DEFAULT_CONSTANTS;

function bare(
  partial: Partial<UnitState> & Pick<UnitState, "id" | "team" | "slot" | "champ">,
): UnitState {
  const range =
    partial.champ === "brannoch" ||
    partial.champ === "kerrig" ||
    partial.champ === "rhedan" ||
    partial.champ === "tolle"
      ? 1.5
      : 6.25;
  const u: UnitState = {
    id: partial.id,
    team: partial.team,
    slot: partial.slot,
    index: 0,
    champ: partial.champ,
    x: 12,
    y: 8,
    vx: 0,
    vy: 0,
    hp: 900,
    max_hp: 900,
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
      hp: 900,
      regen: 4,
      atk: 72,
      pow: 8,
      pres: 26,
      mres: 24,
      as: 0.84,
      crit: 0.08,
      range,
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
    status: emptyStatus(),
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
    cast_aim_x: 10,
    cast_aim_y: 8,
    cast_force_hit: false,
    cast_seq: 0,
    cast_snapshot_ids: null,
    break_until: 0,
    commit_until: 0,
    rewind_used: false,
    abandon_scripted_motor: false,
    ai_target_id: null,
    ai_retreat_suppress_until: 0,
    walk_from_pad_until: 0,
    ai_at_planner_wp: false,
    ai_no_trickle_until: 0,
    flank_buff_until: 0,
    ai_first_auto_done: true,
    zone_aura_res: 0,
  };
  Object.assign(u, partial);
  return u;
}

type Point = {
  id: "north" | "centre" | "south";
  x: number;
  y: number;
  r: number;
  owner: "blue" | "red" | null;
  bar_blue: number;
  bar_red: number;
  paid: boolean;
  locked_until?: number;
};

function point(
  id: Point["id"],
  owner: Point["owner"],
  extra: Partial<Point> = {},
): Point {
  const base =
    id === "north"
      ? { x: 12, y: 2.2, r: 1.6 }
      : id === "south"
        ? { x: 12, y: 13.8, r: 1.6 }
        : { x: 12, y: 8, r: 2 };
  return { id, ...base, owner, bar_blue: 0, bar_red: 0, paid: false, ...extra };
}

function objectiveState(
  pts: Point[],
  units: UnitState[],
  mode: "points" | "pulse" = "points",
  t = 5,
): MatchState {
  return {
    t,
    tick: Math.round(t * 10),
    units,
    config: { objectives: { mode } },
    objectives: pts.map((p) => ({ ...p })),
    obj_points: pts.map((p) => ({ ...p })),
  } as unknown as MatchState;
}

const brainOpts = (overrides: Record<string, unknown> = {}) => ({
  c,
  commit: "hold" as const,
  focusId: null,
  peelDiverId: null,
  peeling: false,
  chase: null,
  tactic: "hold_the_pit" as const,
  fightIds: [],
  intentTarget: {},
  ...overrides,
});

describe("Layer A: local under-fire response", () => {
  it("no Fight Call + melee tank + ranged foe at 2.9 + ai_first_auto_done=false reacts instead of outside_fight_idle", () => {
    const me = bare({
      id: "blue:top",
      team: "blue",
      slot: "top",
      champ: "brannoch",
      x: 12,
      y: 8,
      ai_first_auto_done: false,
    });
    const foe = bare({
      id: "red:adc",
      team: "red",
      slot: "adc",
      champ: "maelis",
      x: 14.9,
      y: 8,
    });
    const state = { t: 5, tick: 50, units: [me, foe] } as MatchState;
    me.last_hit_by = foe.id;
    me.last_damage_t = 4.6;
    const d = brainDecide(state, me, brainOpts());
    expect(d.branch).not.toBe("outside_fight_idle");
    expect(d.intent).not.toBe("Idle");
    expect(d.target_id).toBe(foe.id);
    expect(["Approach", "Chase", "Engage"]).toContain(d.intent);
  });

  it("calm or stale damage keeps the pinned outside_fight_idle contract", () => {
    const me = bare({
      id: "blue:top",
      team: "blue",
      slot: "top",
      champ: "brannoch",
      x: 12,
      y: 8,
      ai_first_auto_done: false,
    });
    const foe = bare({
      id: "red:adc",
      team: "red",
      slot: "adc",
      champ: "maelis",
      x: 14.9,
      y: 8,
    });
    const state = { t: 5, tick: 50, units: [me, foe] } as MatchState;
    me.last_hit_by = foe.id;
    me.last_damage_t = -Infinity;
    const calm = brainDecide(state, me, brainOpts());
    expect(calm.branch).toBe("outside_fight_idle");
    expect(calm.intent).toBe("Idle");

    me.last_damage_t = 3.0; // 2.0s ago > 1.5s window
    const stale = brainDecide(state, me, brainOpts());
    expect(stale.branch).toBe("outside_fight_idle");
    expect(stale.intent).toBe("Idle");
  });

  it("ignores illegal attackers (dead, decoy, own sanctuary)", () => {
    for (const kind of ["dead", "decoy", "sanctuary"] as const) {
      const me = bare({
        id: "blue:top",
        team: "blue",
        slot: "top",
        champ: "brannoch",
        x: 12,
        y: 8,
        ai_first_auto_done: false,
      });
      const foe = bare({
        id: "red:adc",
        team: "red",
        slot: "adc",
        champ: "maelis",
        x: kind === "sanctuary" ? c.RED_SPAWN[0] : 14.9,
        y: 8,
      });
      if (kind === "dead") foe.alive = false;
      if (kind === "decoy") foe.is_decoy = true;
      if (kind === "sanctuary") foe.x = c.RED_SPAWN[0];
      me.last_hit_by = foe.id;
      me.last_damage_t = 4.6;
      const state = { t: 5, tick: 50, units: [me, foe] } as MatchState;
      const d = brainDecide(state, me, brainOpts());
      expect(d.intent, kind).toBe("Idle");
      expect(d.target_id, kind).toBeNull();
      expect(d.branch, kind).not.toBe("engage_chase");
    }
  });

  it("recently damaged at a planner waypoint (attacker 5 tiles away) engages instead of planner_idle", () => {
    const pts = [
      point("north", "red"),
      point("centre", "blue"),
      point("south", "blue"),
    ];
    const top = bare({
      id: "blue:top",
      team: "blue",
      slot: "top",
      champ: "brannoch",
      x: 12,
      y: 2.2,
    });
    const foe = bare({
      id: "red:adc",
      team: "red",
      slot: "adc",
      champ: "maelis",
      x: 12,
      y: 7.2,
    });
    const state = objectiveState(pts, [top, foe]);
    top.last_hit_by = foe.id;
    top.last_damage_t = 4.8;
    expect(Math.hypot(top.x - foe.x, top.y - foe.y)).toBeCloseTo(5, 6);
    const d = brainDecide(state, top, brainOpts());
    expect(d.branch).not.toBe("planner_idle");
    expect(d.intent).not.toBe("Idle");
    expect(d.target_id).toBe(foe.id);

    top.last_damage_t = -Infinity;
    const calm = brainDecide(state, top, brainOpts());
    expect(calm.branch).toBe("planner_idle");
    expect(calm.intent).toBe("Idle");
  });

  it("chase_leashed and melee_hold_idle no longer idle while under fire; calm behavior stays", () => {
    // chase_leashed at 2 tiles: calm holds Idle, under fire launches a fresh engage.
    const me = bare({
      id: "blue:mid",
      team: "blue",
      slot: "mid",
      champ: "kerrig",
      x: 12,
      y: 4,
    });
    const foe = bare({
      id: "red:mid",
      team: "red",
      slot: "mid",
      champ: "tolle",
      x: 14,
      y: 4,
    });
    const state = { t: 5, tick: 50, units: [me, foe] } as MatchState;
    const chase = {
      target_id: foe.id,
      start_x: 12,
      start_y: 4,
      start_t: 0,
      leashed: true,
      leash_skip: [{ id: foe.id, until: 6 }],
    };
    const opts = brainOpts({
      commit: "engage",
      focusId: foe.id,
      fightIds: [me.id, foe.id],
      chase,
    });
    const calm = brainDecide(state, me, opts);
    expect(calm.branch).toBe("chase_leashed");
    expect(calm.intent).toBe("Idle");

    me.last_hit_by = foe.id;
    me.last_damage_t = 4.6;
    const hot = brainDecide(state, me, opts);
    expect(hot.intent).not.toBe("Idle");
    expect(hot.branch).not.toBe("chase_leashed");
    expect(hot.target_id).toBe(foe.id);

    // melee_hold_idle (Hold 1v1 at 2 tiles, neither in range): calm Idle, under fire Approach.
    const st2 = { t: 5, tick: 50, units: [me, foe] } as MatchState;
    me.last_hit_by = null;
    me.last_damage_t = -Infinity;
    const holdOpts = brainOpts({
      commit: "hold",
      focusId: foe.id,
      fightIds: [me.id, foe.id],
    });
    const idle = brainDecide(st2, me, holdOpts);
    expect(idle.branch).toBe("melee_hold_idle");
    expect(idle.intent).toBe("Idle");

    me.last_hit_by = foe.id;
    me.last_damage_t = 4.6;
    const react = brainDecide(st2, me, holdOpts);
    expect(react.intent).not.toBe("Idle");
    expect(react.branch).not.toBe("melee_hold_idle");
    expect(react.target_id).toBe(foe.id);
  });

  it("disengage call still wins over a recent attacker", () => {
    const me = bare({
      id: "blue:top",
      team: "blue",
      slot: "top",
      champ: "brannoch",
      x: 12,
      y: 8,
    });
    const foe = bare({
      id: "red:adc",
      team: "red",
      slot: "adc",
      champ: "maelis",
      x: 14.9,
      y: 8,
    });
    me.last_hit_by = foe.id;
    me.last_damage_t = 4.6;
    const state = { t: 5, tick: 50, units: [me, foe] } as MatchState;
    const d = brainDecide(state, me, brainOpts({ commit: "disengage" }));
    expect(d.intent).toBe("Retreat");
    expect(d.branch.startsWith("disengage_")).toBe(true);
  });

  it("ai_no_freelance does not suppress an in-range auto when focus is dead/cleared", () => {
    const atk = bare({
      id: "blue:adc",
      team: "blue",
      slot: "adc",
      champ: "maelis",
      x: 12,
      y: 8,
      auto_next_start_t: 0,
      ai_target_id: null,
      ai_no_freelance: true,
    });
    const foe = bare({
      id: "red:top",
      team: "red",
      slot: "top",
      champ: "brannoch",
      x: 14,
      y: 8,
    });
    const state = { t: 5, tick: 50, units: [atk, foe], event_seq: 0 } as MatchState;
    tickAutos(state, c, new RngBank(1), [], () => {});
    expect(atk.auto_windup_target).toBe(foe.id);
  });
});

describe("Layer B: side duty is a task, not an identity", () => {
  it("all points owned + no threat on the point releases the side unit (null sideDuty, team fallback)", () => {
    const pts = [
      point("north", "blue"),
      point("centre", "blue"),
      point("south", "blue"),
    ];
    const top = bare({
      id: "blue:top",
      team: "blue",
      slot: "top",
      champ: "brannoch",
      x: 12,
      y: 2.2,
    });
    const ally = bare({
      id: "blue:mid",
      team: "blue",
      slot: "mid",
      champ: "sedge",
      x: 12,
      y: 8,
    });
    const foe = bare({
      id: "red:mid",
      team: "red",
      slot: "mid",
      champ: "tolle",
      x: 14,
      y: 8,
    });
    const state = objectiveState(pts, [top, ally, foe]);
    // Enemy is ~5.8 tiles from north: inside the old 6-tile defend radius, outside the new one.
    expect(Math.hypot(foe.x - 12, foe.y - 2.2)).toBeGreaterThan(5.5);
    expect(sideDutyPlan(state, top, "hold_the_pit")).toBeNull();
    const fallback = planObjective(state, top, "hold_the_pit", c);
    expect(fallback).not.toBeNull();
    expect(Math.hypot(fallback!.waypoint.x - 12, fallback!.waypoint.y - 8)).toBeLessThan(2);

    const d = brainDecide(state, top, {
      ...brainOpts({ focusId: foe.id }),
      fightIds: [top.id, ally.id, foe.id],
    });
    expect(d.branch).not.toBe("planner_idle");
    expect(d.target_id).not.toBeNull();
    expect(d.intent).not.toBe("Idle");
  });

  it("rotates from a quiet owned home point to the nearest unowned point", () => {
    const pts = [
      point("north", "blue"),
      point("centre", "blue"),
      point("south", null),
    ];
    const top = bare({
      id: "blue:top",
      team: "blue",
      slot: "top",
      champ: "brannoch",
      x: 12,
      y: 2.2,
    });
    const state = objectiveState(pts, [top]);
    const plan = sideDutyPlan(state, top, "hold_the_pit");
    expect(plan).not.toBeNull();
    expect(plan!.intent).toBe("HoldZone");
    expect(plan!.waypoint.y).toBeGreaterThan(10);
    const near = plan!.waypoint;
    expect(Math.hypot(near.x - 12, near.y - 13.8)).toBeLessThan(0.5);
  });

  it("stays to defend an owned point when an enemy is actually on it or hostile capture progress exists", () => {
    const top = bare({
      id: "blue:top",
      team: "blue",
      slot: "top",
      champ: "brannoch",
      x: 12,
      y: 2.2,
    });
    const onPoint = bare({
      id: "red:top",
      team: "red",
      slot: "top",
      champ: "rhedan",
      x: 12,
      y: 3.0,
    });
    const stateOn = objectiveState(
      [point("north", "blue"), point("centre", "blue"), point("south", "blue")],
      [top, onPoint],
    );
    const onPlan = sideDutyPlan(stateOn, top, "hold_the_pit");
    expect(onPlan).not.toBeNull();
    expect(onPlan!.waypoint.y).toBeLessThan(5);

    // Hostile capture progress with the enemy currently far away still needs a defender.
    const farFoe = bare({
      id: "red:top",
      team: "red",
      slot: "top",
      champ: "rhedan",
      x: 20,
      y: 12,
    });
    const stateBar = objectiveState(
      [
        point("north", "blue", { bar_red: 4 }),
        point("centre", "blue"),
        point("south", "blue"),
      ],
      [top, farFoe],
    );
    const barPlan = sideDutyPlan(stateBar, top, "hold_the_pit");
    expect(barPlan).not.toBeNull();
    expect(barPlan!.waypoint.y).toBeLessThan(5);
  });

  it("releases quiet side units across tactic presets while preserving pulse shrine duty", () => {
    const pts = [
      point("north", "blue"),
      point("centre", "blue"),
      point("south", "blue"),
    ];
    for (const tactic of ["hold_the_pit", "hunt", "starve"] as TacticPreset[]) {
      const top = bare({
        id: "blue:top",
        team: "blue",
        slot: "top",
        champ: "brannoch",
        x: 12,
        y: 2.2,
      });
      const foe = bare({
        id: "red:mid",
        team: "red",
        slot: "mid",
        champ: "tolle",
        x: 12,
        y: 8,
      });
      const state = objectiveState(pts, [top, foe]);
      expect(sideDutyPlan(state, top, tactic), tactic).toBeNull();
      const plan = planObjective(state, top, tactic, c);
      expect(plan, tactic).not.toBeNull();
    }

    // Pulse shrines keep their existing duty behavior (mode !== points path untouched).
    const pulsePts = [point("north", "blue"), point("south", "blue")];
    const top = bare({
      id: "blue:top",
      team: "blue",
      slot: "top",
      champ: "brannoch",
      x: 12,
      y: 2.2,
    });
    const pulseState = objectiveState(pulsePts, [top], "pulse", 40);
    expect(sideDutyPlan(pulseState, top, "hold_the_pit")).not.toBeNull();
  });
});
