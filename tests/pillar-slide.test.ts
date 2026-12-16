import { describe, expect, it } from "vitest";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { hitsPillar } from "../sim/map.js";
import { integrateSteering } from "../sim/motor.js";
import { emptyStatus } from "../sim/status.js";
import type { MatchState, UnitState } from "../sim/types.js";

function makeUnit(x: number, y: number, wx: number, wy: number): UnitState {
  return {
    id: "red:adc",
    team: "red",
    slot: "adc",
    champ: "isra",
    index: 8,
    alive: true,
    x,
    y,
    vx: 0,
    vy: 0,
    hp: 900,
    max_hp: 900,
    level: 1,
    xp: 0,
    stats: {
      hp: 900,
      regen: 4,
      atk: 70,
      pow: 10,
      pres: 24,
      mres: 24,
      as: 1,
      crit: 0.06,
      range: 6.2,
      ms: 2.3,
    },
    cd_q: 0,
    cd_w: 0,
    cd_r: 0,
    cast_left: 0,
    cast_skill: null,
    cast_target: null,
    cast_aim_x: 0,
    cast_aim_y: 0,
    auto_next_start_t: 0,
    auto_windup_left: 0,
    auto_windup_target: null,
    attack_reset_pending: false,
    status: emptyStatus(0),
    marks: [],
    waypoint: { x: wx, y: wy },
    intent: "HoldZone",
    scripted_wp_i: 0,
    spawn_shield_until: 0,
    flank_buff_until: 0,
    respawn_at: 0,
    damage_log: [],
    assist_log: [],
    last_hit_by: null,
    last_hit_skill: undefined,
    last_damage_t: -Infinity,
    last_dealt_t: -Infinity,
    commit_until: 0,
    attrs: { aim: 50, reflexes: 50, execution: 50, decision: 50, positioning: 50, teamwork: 50 },
    mastery: 50,
  } as unknown as UnitState;
}

function makeState(u: UnitState, aiEnabled: boolean): MatchState {
  return {
    t: 10,
    tick: 100,
    units: [u],
    projectiles: [],
    pending_damage: [],
    pending_status: [],
    pending_heals: [],
    orbs: [],
    buffs: [],
    score_blue: 0,
    score_red: 0,
    zone_owner: null,
    zone_progress: 0,
    zone_team_progress: null,
    claim_open_until: 0,
    claim_team: null,
    claim_deny_progress: 0,
    winner: null,
    end_reason: null,
    event_seq: 0,
    config: { ai_enabled: aiEnabled } as MatchState["config"],
  } as unknown as MatchState;
}

describe("AI pillar avoidance slide", () => {
  const c = DEFAULT_CONSTANTS;

  it("slides around the NE pillar from (20.1, 2.0) to centre (12, 8) without freezing on x=19", () => {
    const u = makeUnit(20.1, 2.0, 12, 8);
    const state = makeState(u, true);
    for (let i = 0; i < 60; i++) {
      integrateSteering(state, u, c);
      expect(hitsPillar(u.x, u.y, c, 0)).toBe(false);
    }
    expect(u.x).toBeLessThan(15);
    expect(u.y).toBeGreaterThan(4.5);
  });

  it("clears the NE pillar on a dead-centre perpendicular hit without oscillating", () => {
    const u = makeUnit(19.05, 3.0, 12, 3.0);
    const state = makeState(u, true);
    for (let i = 0; i < 40; i++) {
      integrateSteering(state, u, c);
      expect(hitsPillar(u.x, u.y, c, 0)).toBe(false);
    }
    expect(u.x).toBeLessThan(16.5);
  });

  it("slides off the south face of the SW pillar when walking north to (6.4, 8.0)", () => {
    const u = makeUnit(6.4, 14.05, 6.4, 8.0);
    const state = makeState(u, true);
    for (let i = 0; i < 40; i++) {
      integrateSteering(state, u, c);
      expect(hitsPillar(u.x, u.y, c, 0)).toBe(false);
    }
    expect(u.y).toBeLessThan(11.5);
  });

  it("preserves no-slide clipMove when ai_enabled is false (scripted mode)", () => {
    const u = makeUnit(19.05, 2.8, 12, 8);
    const state = makeState(u, false);
    for (let i = 0; i < 10; i++) {
      integrateSteering(state, u, c);
    }
    expect(u.x).toBeCloseTo(19.0, 2);
    expect(u.y).toBeLessThan(3.0);
  });
});
