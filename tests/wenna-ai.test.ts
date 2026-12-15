/** Unit tests for Wenna AI cast policy (Round 3 fix). */
import { describe, expect, it } from "vitest";
import { evaluateCastPolicy } from "../sim/ai/cast_policy.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { emptyStatus } from "../sim/status.js";
import type { MatchState, UnitState } from "../sim/types.js";

const c = DEFAULT_CONSTANTS;

function bare(
  partial: Partial<UnitState> & Pick<UnitState, "id" | "team" | "slot" | "champ">,
): UnitState {
  const u: UnitState = {
    id: partial.id,
    team: partial.team,
    slot: partial.slot,
    index: partial.index ?? 0,
    champ: partial.champ,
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
      pow: 70,
      pres: 30,
      mres: 30,
      as: 0.9,
      crit: 0.05,
      range: 5.4,
      ms: 2.36,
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
    cast_aim_x: 12,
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

function makeState(units: UnitState[], t = 50): MatchState {
  return {
    tick: Math.round(t * 10),
    t,
    score: { blue: 0, red: 0 },
    zone_owner: "neutral",
    zone_streak_s: 0,
    zone_team: "neutral",
    units,
    projectiles: [],
    zones: [],
    pending_status: [],
    events: [],
    event_seq: 0,
    rng_state: 1,
    finished: false,
    winner: null,
    win_reason: null,
  } as unknown as MatchState;
}

describe("Wenna AI cast policy", () => {
  it("W P1c: in-range cleanse is not blocked by an out-of-range CC'd ally", () => {
    const wenna = bare({
      id: "blue:support",
      team: "blue",
      slot: "support",
      champ: "wenna",
      x: 10,
      y: 8,
      index: 0,
      cd_q: 5,
      cd_r: 30,
    });
    const farAlly = bare({
      id: "blue:top",
      team: "blue",
      slot: "top",
      champ: "brannoch",
      x: 20,
      y: 8,
      index: 1,
    });
    farAlly.status.effects.push({
      id: 1,
      kind: "stun",
      category: "lock",
      school: "magic",
      remaining: 1.5,
      source_id: "red:mid",
      skill_id: "Q",
    });
    const nearAlly = bare({
      id: "blue:adc",
      team: "blue",
      slot: "adc",
      champ: "isra",
      x: 14,
      y: 8,
      index: 2,
    });
    nearAlly.status.effects.push({
      id: 2,
      kind: "stun",
      category: "lock",
      school: "magic",
      remaining: 1.2,
      source_id: "red:mid",
      skill_id: "Q",
    });
    const enemy = bare({
      id: "red:mid",
      team: "red",
      slot: "mid",
      champ: "helvar",
      x: 16,
      y: 8,
      index: 3,
    });

    const state = makeState([farAlly, wenna, nearAlly, enemy]);
    const prop = evaluateCastPolicy(state, wenna, {
      c,
      focusId: enemy.id,
      ignorePerception: true,
    });
    expect(prop).not.toBeNull();
    expect(prop!.skill).toBe("W");
    expect(prop!.tier).toBe("P1c");
    expect(prop!.target_id).toBe(nearAlly.id);
  });

  it("W P1c: cleanses physical Lock and physical Bind, but ignores undispellable knockup", () => {
    const wenna = bare({
      id: "blue:support",
      team: "blue",
      slot: "support",
      champ: "wenna",
      x: 10,
      y: 8,
      index: 0,
      cd_q: 5,
      cd_r: 30,
    });
    const ally = bare({
      id: "blue:adc",
      team: "blue",
      slot: "adc",
      champ: "isra",
      x: 14,
      y: 8,
      index: 1,
    });
    const enemy = bare({
      id: "red:top",
      team: "red",
      slot: "top",
      champ: "brannoch",
      x: 24,
      y: 8,
      index: 2,
    });

    // Physical Lock (stun)
    ally.status.effects = [
      {
        id: 1,
        kind: "stun",
        category: "lock",
        school: "physical",
        remaining: 1.0,
        source_id: enemy.id,
        skill_id: "Q",
      },
    ];
    let prop = evaluateCastPolicy(makeState([wenna, ally, enemy]), wenna, {
      c,
      focusId: enemy.id,
      ignorePerception: true,
    });
    expect(prop?.skill).toBe("W");
    expect(prop?.tier).toBe("P1c");
    expect(prop?.target_id).toBe(ally.id);

    // Physical Bind (root)
    ally.status.effects = [
      {
        id: 2,
        kind: "root",
        category: "bind",
        school: "physical",
        remaining: 0.6,
        source_id: enemy.id,
        skill_id: "Q",
      },
    ];
    prop = evaluateCastPolicy(makeState([wenna, ally, enemy]), wenna, {
      c,
      focusId: enemy.id,
      ignorePerception: true,
    });
    expect(prop?.skill).toBe("W");
    expect(prop?.tier).toBe("P1c");
    expect(prop?.target_id).toBe(ally.id);

    // Knockup cannot be strong-dispelled; enemy far away so P2 doesn't fire either
    ally.status.effects = [
      {
        id: 3,
        kind: "knockup",
        category: "lock",
        school: "physical",
        remaining: 1.0,
        source_id: enemy.id,
        skill_id: "R",
      },
    ];
    prop = evaluateCastPolicy(makeState([wenna, ally, enemy]), wenna, {
      c,
      focusId: enemy.id,
      ignorePerception: true,
    });
    expect(prop).toBeNull();
  });

  it("W P2: does not blow W out of combat or refresh active Spellward", () => {
    const wenna = bare({
      id: "blue:support",
      team: "blue",
      slot: "support",
      champ: "wenna",
      x: 10,
      y: 8,
      index: 0,
      cd_q: 5,
      cd_r: 30,
    });
    const carry = bare({
      id: "blue:adc",
      team: "blue",
      slot: "adc",
      champ: "isra",
      x: 13,
      y: 8,
      index: 1,
    });
    const farEnemy = bare({
      id: "red:mid",
      team: "red",
      slot: "mid",
      champ: "helvar",
      x: 24,
      y: 8,
      index: 2,
    });

    // Out of combat: full HP, enemy 11 tiles away -> no W
    let prop = evaluateCastPolicy(makeState([wenna, carry, farEnemy], 50), wenna, {
      c,
      focusId: farEnemy.id,
      ignorePerception: true,
    });
    expect(prop).toBeNull();

    // Enemy moves within 5 tiles of carry -> W P2 fires
    farEnemy.x = 18;
    prop = evaluateCastPolicy(makeState([wenna, carry, farEnemy], 50), wenna, {
      c,
      focusId: farEnemy.id,
      ignorePerception: true,
    });
    expect(prop?.skill).toBe("W");
    expect(prop?.tier).toBe("P2");
    expect(prop?.target_id).toBe(carry.id);

    // If carry already has active Spellward (and Wenna also has Spellward), W P2 does not recast
    carry.status.spellward_until = 51.5;
    wenna.status.spellward_until = 51.5;
    prop = evaluateCastPolicy(makeState([wenna, carry, farEnemy], 50), wenna, {
      c,
      focusId: farEnemy.id,
      ignorePerception: true,
    });
    expect(prop).toBeNull();
  });

  it("R: is not wasted on full-HP allies, and fires on an injured ally cluster", () => {
    const wenna = bare({
      id: "blue:support",
      team: "blue",
      slot: "support",
      champ: "wenna",
      x: 10,
      y: 8,
      index: 0,
      cd_q: 5,
      cd_w: 10,
    });
    const carry = bare({
      id: "blue:adc",
      team: "blue",
      slot: "adc",
      champ: "isra",
      x: 14,
      y: 8,
      index: 1,
      hp: 1000,
      max_hp: 1000,
    });
    const mid = bare({
      id: "blue:mid",
      team: "blue",
      slot: "mid",
      champ: "helvar",
      x: 15,
      y: 8,
      index: 2,
      hp: 1000,
      max_hp: 1000,
    });
    const enemy = bare({
      id: "red:mid",
      team: "red",
      slot: "mid",
      champ: "calder",
      x: 21,
      y: 8,
      index: 3,
    });

    // Full-HP cluster -> do NOT waste R
    let prop = evaluateCastPolicy(makeState([wenna, carry, mid, enemy]), wenna, {
      c,
      focusId: enemy.id,
      ignorePerception: true,
    });
    expect(prop).toBeNull();

    // Both allies drop below 85% HP with enemy within 10 tiles -> R P2 fires
    carry.hp = 780;
    mid.hp = 800;
    prop = evaluateCastPolicy(makeState([wenna, carry, mid, enemy]), wenna, {
      c,
      focusId: enemy.id,
      ignorePerception: true,
    });
    expect(prop?.skill).toBe("R");
    expect(prop?.tier).toBe("P2");
    expect([carry.id, mid.id]).toContain(prop?.target_id);
  });

  it("Q P2: prefers conditional-root target near an ally within Q's 7.0 kit range", () => {
    const wenna = bare({
      id: "blue:support",
      team: "blue",
      slot: "support",
      champ: "wenna",
      x: 10,
      y: 8,
      index: 0,
      cd_w: 10,
      cd_r: 30,
    });
    const carry = bare({
      id: "blue:adc",
      team: "blue",
      slot: "adc",
      champ: "isra",
      x: 16.5,
      y: 10,
      index: 1,
    });
    // Focus target is closer to Wenna (5.0 tiles) but >4 tiles from carry (no root)
    const isolatedEnemy = bare({
      id: "red:mid",
      team: "red",
      slot: "mid",
      champ: "helvar",
      x: 14,
      y: 5,
      index: 2,
    });
    // Rootable enemy is 6.8 tiles from Wenna (within Q's 7.0 range, > old 6.5) and 1.2 tiles from carry
    const rootableEnemy = bare({
      id: "red:top",
      team: "red",
      slot: "top",
      champ: "rhedan",
      x: 16.7,
      y: 9.2,
      index: 3,
    });

    const state = makeState([wenna, carry, isolatedEnemy, rootableEnemy]);
    const prop = evaluateCastPolicy(state, wenna, {
      c,
      focusId: isolatedEnemy.id,
      ignorePerception: true,
    });
    expect(prop).not.toBeNull();
    expect(prop!.skill).toBe("Q");
    expect(prop!.tier).toBe("P2");
    expect(prop!.target_id).toBe(rootableEnemy.id);
  });
});
