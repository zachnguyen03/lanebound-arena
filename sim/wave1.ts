/**
 * Wave-1 kit runtime: channels, pulse auras, swaps, decoys, AS buffs, DR buffs.
 * Numbers stay in kits.ts; this module only interprets authored fields.
 */
import { abilityFor } from "./ability_mods.js";
import { KITS, type AbilityDef } from "../data/champions/kits.js";
import type { Constants } from "./constants.js";
import { abilityBaseRaw } from "./formula.js";
import { unitsInCircle, unitsInCone } from "./geometry.js";
import { applyHeal } from "./heal.js";
import { inOwnSanctuary, clipMove } from "./map.js";
import { dist, normalize } from "./math.js";
import { applyDisplacement } from "./motor.js";
import { kitPassive } from "./passives.js";
import {
  emptyStatus,
  isLocked,
  isBanished,
  isSilenced,
  isTimeStopped,
  strongDispel,
  underBreak,
} from "./status.js";
import type { MatchState, Team, UnitId, UnitState } from "./types.js";
import { computePacket } from "./packet.js";
import { normalize as normAim } from "./math.js";
import {
  applyRustToAs,
  garrowBallastActive,
  wave2DamageTakenMult,
} from "./wave2.js";

export function decoyId(team: Team): UnitId {
  return `${team}:decoy`;
}

export function isDecoyUnit(u: UnitState | undefined | null): boolean {
  return !!u?.is_decoy;
}

/** Living non-decoy champions (Fight Call / zone / nE / nA). */
export function livingChampions(units: UnitState[]): UnitState[] {
  return units.filter((u) => u.alive && !u.is_decoy);
}

export function pushDrBuff(
  u: UnitState,
  pct: number,
  until: number,
  source: string,
  autos_only = false,
): void {
  const list = (u.dr_buffs ??= []);
  // Replace same source.
  const i = list.findIndex((b) => b.source === source);
  const buff = { pct, until, source, autos_only };
  if (i >= 0) list[i] = buff;
  else list.push(buff);
}

export function damageTakenMult(u: UnitState, now: number, isAuto: boolean): number {
  let m = 1;
  if (!u.dr_buffs) return m;
  for (const b of u.dr_buffs) {
    if (now >= b.until - 1e-12) continue;
    if (b.autos_only && !isAuto) continue;
    m *= 1 - b.pct;
  }
  return m;
}

/** Combined step-4 DR including wave-2 far-source / seawall / salt-circle. */
export function damageTakenMultFull(
  state: MatchState,
  target: UnitState,
  source: UnitState | null,
  now: number,
  isAuto: boolean,
): number {
  return damageTakenMult(target, now, isAuto) * wave2DamageTakenMult(state, target, source, now);
}

export function pruneDrBuffs(u: UnitState, now: number): void {
  if (!u.dr_buffs) return;
  u.dr_buffs = u.dr_buffs.filter((b) => now < b.until - 1e-12);
  if (u.dr_buffs.length === 0) u.dr_buffs = undefined;
}

/** Active Rhythm stacks right now (0 when expired / Break / no Rhythm passive). */
export function rhythmStacksActive(u: UnitState, now: number): number {
  const p = kitPassive(u.champ);
  if (!p || p.rhythm_as === undefined) return 0;
  if (p.off_under_break && underBreak(u.status, now)) return 0;
  const stacks = u.rhythm_stacks ?? 0;
  if (stacks <= 0 || u.rhythm_last_t === undefined) return 0;
  const reset = p.rhythm_reset_s ?? 2.5;
  return now - u.rhythm_last_t <= reset + 1e-9 ? stacks : 0;
}

/**
 * Start-of-tick Rhythm maintenance:
 * - pause the decay timer while Brace is active (shift last-auto time by the
 *   frozen interval so remaining time is preserved when Brace ends);
 * - emit reset once when stacks expire or Break clears them.
 */
export function tickRhythmState(
  state: MatchState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  for (const u of state.units) {
    if (!u.alive) continue;
    const p = kitPassive(u.champ);
    if (!p || p.rhythm_as === undefined) continue;
    if (
      u.rhythm_stacks &&
      u.rhythm_last_t !== undefined &&
      u.brace_started_at !== undefined &&
      u.brace_until !== undefined
    ) {
      const from = state.t - c.DT;
      const to = state.t;
      const overlap = Math.max(
        0,
        Math.min(to, u.brace_until) - Math.max(from, u.brace_started_at),
      );
      if (overlap > 0 && u.rhythm_last_t !== undefined) {
        u.rhythm_last_t += overlap;
      }
    }
    const stacks = u.rhythm_stacks ?? 0;
    if (stacks <= 0) {
      if (u.rhythm_target) u.rhythm_target = null;
      continue;
    }
    if (p.off_under_break && underBreak(u.status, state.t)) {
      u.rhythm_stacks = 0;
      u.rhythm_target = null;
      u.rhythm_last_t = undefined;
      emit("rhythm_reset", {
        unit_id: u.id,
        reason: "break",
        stacks_before: stacks,
      });
      continue;
    }
    const reset = p.rhythm_reset_s ?? 2.5;
    const braced = u.brace_until !== undefined && state.t < u.brace_until - 1e-12;
    if (!braced && (u.rhythm_last_t === undefined || state.t - u.rhythm_last_t > reset + 1e-9)) {
      u.rhythm_stacks = 0;
      u.rhythm_target = null;
      u.rhythm_last_t = undefined;
      emit("rhythm_reset", {
        unit_id: u.id,
        reason: "expire",
        stacks_before: stacks,
      });
    }
  }
}

export function effectiveAs(u: UnitState, now: number): number {
  let bonus = 0;
  const p = kitPassive(u.champ);
  if (p?.rhythm_as !== undefined) {
    bonus += rhythmStacksActive(u, now) * p.rhythm_as;
  }
  if (u.brace_until !== undefined && now < u.brace_until - 1e-12) {
    // Pell Brace or Yarrow Harvest Moon (stores as_pct via harvest_moon / as_buff).
    const ab = abilityFor(u, "W").as_buff ?? abilityFor(u, "R").as_buff;
    const hm = abilityFor(u, "R").harvest_moon;
    if (ab) bonus += ab.pct;
    else if (hm && u.harvest_moon_until !== undefined && now < u.harvest_moon_until - 1e-12) {
      bonus += hm.as_pct;
    }
  }
  // R8-8: Rhythm + Brace add. Wave 2 Rust subtracts; floor 0.5 × stat AS.
  return applyRustToAs(u.stats.as, bonus, u, now);
}

export interface RhythmAutoResult {
  stacks: number;
  target_id: UnitId;
  reset: boolean;
}

export function noteRhythmAuto(u: UnitState, targetId: UnitId, now: number): RhythmAutoResult | null {
  const p = kitPassive(u.champ);
  if (!p || p.rhythm_as === undefined) return null;
  const beforeStacks = u.rhythm_stacks ?? 0;
  if (p.off_under_break && underBreak(u.status, now)) {
    u.rhythm_stacks = 0;
    u.rhythm_target = null;
    u.rhythm_last_t = undefined;
    return { stacks: 0, target_id: targetId, reset: beforeStacks > 0 };
  }
  const reset = p.rhythm_reset_s ?? 2.5;
  const max = p.rhythm_max ?? 5;
  let resetPlayed = false;
  if (
    u.rhythm_target === targetId &&
    u.rhythm_last_t !== undefined &&
    now - u.rhythm_last_t <= reset + 1e-9
  ) {
    u.rhythm_stacks = Math.min(max, beforeStacks + 1);
  } else {
    resetPlayed = beforeStacks > 0;
    u.rhythm_stacks = 1;
    u.rhythm_target = targetId;
  }
  u.rhythm_last_t = now;
  return {
    stacks: u.rhythm_stacks ?? 0,
    target_id: targetId,
    reset: resetPlayed,
  };
}

export function isolationAmp(source: UnitState, target: UnitState, units: UnitState[], now: number): number {
  const p = kitPassive(source.champ);
  if (!p || p.isolation_amp === undefined || p.isolation_r === undefined) return 1;
  if (p.off_under_break && underBreak(source.status, now)) return 1;
  const r = p.isolation_r;
  for (const ally of units) {
    if (!ally.alive || ally.is_decoy || ally.team !== target.team || ally.id === target.id) continue;
    if (isBanished(ally.status)) continue;
    if (dist(ally.x, ally.y, target.x, target.y) <= r + 1e-9) return 1;
  }
  return 1 + p.isolation_amp;
}

/** Raw Undertow heal before combat scaling (applyHeal applies ×0.75 in combat). */
export function undertowHeal(
  source: UnitState,
  mitigated: number,
  now: number,
  inOwnTide: boolean,
): number {
  const p = kitPassive(source.champ);
  if (!p || p.undertow === undefined) return 0;
  if (p.off_under_break && underBreak(source.status, now)) return 0;
  const frac = inOwnTide && p.undertow_tide !== undefined ? p.undertow_tide : p.undertow;
  return mitigated * frac;
}

export function applyHedgegrowth(target: UnitState, caster: UnitState, now: number): void {
  const p = kitPassive(caster.champ);
  if (!p || p.hedge_res === undefined) return;
  if (p.off_under_break && underBreak(caster.status, now)) return;
  target.hedge_res_bonus = p.hedge_res;
  target.hedge_res_until = now + (p.hedge_dur_s ?? 3);
}

/** Ysol Inner Peace: healing an ally grants a short DR buff. Returns the applied pct (0 if none). */
export function applyInnerPeace(target: UnitState, caster: UnitState, now: number): number {
  const p = kitPassive(caster.champ);
  if (!p?.inner_peace_dr) return 0;
  if (p.off_under_break && underBreak(caster.status, now)) return 0;
  pushDrBuff(target, p.inner_peace_dr, now + (p.inner_peace_dur_s ?? 2), "inner_peace");
  return p.inner_peace_dr;
}

export function hedgeResistBonus(u: UnitState, now: number): number {
  if (u.hedge_res_until === undefined || now >= u.hedge_res_until - 1e-12) return 0;
  return u.hedge_res_bonus ?? 0;
}

export function findDecoy(state: MatchState, owner: UnitState): UnitState | null {
  const id = decoyId(owner.team);
  const d = state.units.find((u) => u.id === id);
  if (!d || !d.alive || !d.is_decoy) return null;
  if (d.decoy_owner !== owner.id) return null;
  return d;
}

export function destroyDecoy(
  state: MatchState,
  decoy: UnitState,
  reason: string,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  if (!decoy.alive) return;
  decoy.alive = false;
  decoy.hp = 0;
  emit("decoy_destroyed", {
    decoy_id: decoy.id,
    owner_id: decoy.decoy_owner,
    reason,
    x: decoy.x,
    y: decoy.y,
  });
  // End taunts that point at this decoy.
  for (const u of state.units) {
    const t = u.status.effects.find((e) => e.kind === "taunt" && e.source_id === decoy.id);
    if (t) {
      t.remaining = 0;
      emit("status_expire", { target_id: u.id, kind: "taunt" });
    }
  }
}

export function plantDecoy(
  state: MatchState,
  owner: UnitState,
  ab: AbilityDef,
  x: number,
  y: number,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): UnitState | null {
  const def = ab.decoy;
  if (!def) return null;
  const clipped = clipMove(owner.team, x, y, x, y, c);
  const px = clipped.x;
  const py = clipped.y;
  // Remove prior decoy.
  const existing = findDecoy(state, owner);
  if (existing) destroyDecoy(state, existing, "replaced", emit);

  const id = decoyId(owner.team);
  let decoy = state.units.find((u) => u.id === id);
  if (!decoy) {
    decoy = {
      id,
      team: owner.team,
      slot: "support",
      index: 100 + (owner.team === "blue" ? 0 : 1),
      champ: "decoy",
      x: px,
      y: py,
      vx: 0,
      vy: 0,
      hp: def.hp,
      max_hp: def.hp,
      xp: 0,
      level: 1,
      alive: true,
      respawn_at: Infinity,
      spawn_shield_until: 0,
      auto_cd: 0,
      auto_windup_left: 0,
      auto_windup_target: null,
      auto_next_start_t: Infinity,
      stats: {
        hp: def.hp,
        regen: 0,
        atk: 0,
        pow: 0,
        pres: def.pres,
        mres: def.mres,
        as: 0,
        crit: 0,
        range: 0,
        ms: 0,
      },
      attrs: { aim: 1, reflexes: 1, execution: 1, decision: 1, positioning: 1, teamwork: 1 },
      flank_buff_until: 0,
      mastery: 0,
      intent: "Idle",
      waypoint: null,
      scripted_wp_i: 0,
      damage_log: [],
      assist_log: [],
      last_hit_by: null,
      status: emptyStatus(0),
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
      cast_aim_x: px,
      cast_aim_y: py,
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
      ai_first_auto_done: false,
      zone_aura_res: 0,
      is_decoy: true,
      decoy_owner: owner.id,
      decoy_expires_at: state.t + def.duration_s,
    };
    state.units.push(decoy);
  } else {
    decoy.alive = true;
    decoy.hp = def.hp;
    decoy.max_hp = def.hp;
    decoy.x = px;
    decoy.y = py;
    decoy.stats.pres = def.pres;
    decoy.stats.mres = def.mres;
    decoy.is_decoy = true;
    decoy.decoy_owner = owner.id;
    decoy.decoy_expires_at = state.t + def.duration_s;
    decoy.status = emptyStatus(0);
    decoy.respawn_at = Infinity;
  }

  emit("decoy_spawn", {
    decoy_id: decoy.id,
    owner_id: owner.id,
    x: px,
    y: py,
    hp: def.hp,
    duration_s: def.duration_s,
  });

  // Taunt enemies in radius.
  for (const e of state.units) {
    if (!e.alive || e.is_decoy || e.team === owner.team) continue;
    if (dist(e.x, e.y, px, py) > def.taunt_r + c.BODY_RADIUS + 1e-9) continue;
    state.pending_status.push({
      seq: state.event_seq,
      source_id: decoy.id,
      target_id: e.id,
      kind: "taunt",
      category: "handicap",
      raw_duration: def.taunt_s,
      school: "magic",
      skill_id: ab.name,
    });
  }
  return decoy;
}

export function applySwap(
  state: MatchState,
  source: UnitState,
  target: UnitState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  // Wave 2: Garrow Ballast ignores swap during Breach travel; root still applies separately.
  const ally = source.team === target.team;
  if (!ally && garrowBallastActive(target, state.t)) {
    emit("ballast_ignore", { unit_id: target.id, kind: "swap", source_id: source.id });
    return;
  }
  const sx = source.x;
  const sy = source.y;
  const tx = target.x;
  const ty = target.y;

  // Target lands on Ivo's old tile; clip out of enemy sanctuary if needed.
  let tLand = { x: sx, y: sy };
  if (!ally && inOwnSanctuary(source.team, sx, sy, c)) {
    // Target's enemy sanctuary = Ivo's pad. Place on nearest legal tile outside.
    // Axis/diagonal ring search — no Math.sin/cos (purity).
    const candidates: Array<{ x: number; y: number; d: number }> = [];
    for (let ix = -6; ix <= 6; ix++) {
      for (let iy = -6; iy <= 6; iy++) {
        if (ix === 0 && iy === 0) continue;
        const x = sx + ix * 0.5;
        const y = sy + iy * 0.5;
        const clip = clipMove(target.team, sx, sy, x, y, c);
        if (!inOwnSanctuary(source.team, clip.x, clip.y, c)) {
          candidates.push({ x: clip.x, y: clip.y, d: dist(sx, sy, clip.x, clip.y) });
        }
      }
    }
    candidates.sort((a, b) => a.d - b.d || a.x - b.x || a.y - b.y);
    if (candidates[0]) tLand = { x: candidates[0].x, y: candidates[0].y };
  } else {
    const clip = clipMove(target.team, tx, ty, sx, sy, c);
    tLand = { x: clip.x, y: clip.y };
  }

  const sLand = clipMove(source.team, sx, sy, tx, ty, c);
  source.x = sLand.x;
  source.y = sLand.y;
  target.x = tLand.x;
  target.y = tLand.y;

  emit("swap", {
    source_id: source.id,
    target_id: target.id,
    source_x: source.x,
    source_y: source.y,
    target_x: target.x,
    target_y: target.y,
  });

  // Two Faces DR.
  const p = kitPassive(source.champ);
  if (p?.twofaces_dr !== undefined && !(p.off_under_break && underBreak(source.status, state.t))) {
    const dur = p.twofaces_dur_s ?? 3;
    source.twofaces_until = state.t + dur;
    pushDrBuff(source, p.twofaces_dr, state.t + dur, "twofaces");
    emit("twofaces_start", { unit_id: source.id, duration_s: dur });
  }
}

/** Start Floodgate pulse aura after windup (damage + slow each pulse). */
export function startFloodgate(
  source: UnitState,
  ab: AbilityDef,
  state: MatchState,
  forceHit: boolean,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const count = ab.pulse_count ?? 5;
  const interval = ab.pulse_interval_s ?? 0.5;
  if (ab.self_dr) {
    pushDrBuff(source, ab.self_dr.pct, state.t + ab.self_dr.duration_s, "floodgate");
  }
  source.pulse_aura = {
    skill_id: ab.name,
    end_t: state.t + (ab.self_dr?.duration_s ?? count * interval),
    next_pulse_t: state.t, // first pulse on land tick
    pulses_left: count,
    radius: ab.radius ?? 2.4,
    school: (ab.school ?? "physical") as "physical" | "magic",
    force_hit: forceHit,
  };
  emit("pulse_aura_start", { unit_id: source.id, skill_id: ab.name, pulses: count });
}

export function endFloodgate(
  source: UnitState,
  reason: string,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  if (!source.pulse_aura) return;
  const skill_id = source.pulse_aura.skill_id;
  source.pulse_aura = null;
  if (source.dr_buffs) {
    source.dr_buffs = source.dr_buffs.filter((b) => b.source !== "floodgate");
  }
  emit("pulse_aura_end", { unit_id: source.id, skill_id, reason });
}

export function tickPulseAuras(
  state: MatchState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
  queuePulseHit: (source: UnitState, ab: AbilityDef, hits: UnitState[]) => void,
): void {
  for (const u of state.units) {
    if (!u.alive || !u.pulse_aura) continue;
    // Lock ends Floodgate (R8-5).
    if (isLocked(u.status) && !isTimeStopped(u.status)) {
      endFloodgate(u, "lock", emit);
      continue;
    }
    if (state.t + 1e-12 >= u.pulse_aura.end_t && u.pulse_aura.pulses_left <= 0) {
      endFloodgate(u, "expire", emit);
      continue;
    }
    while (u.pulse_aura && u.pulse_aura.pulses_left > 0 && state.t + 1e-12 >= u.pulse_aura.next_pulse_t) {
      const ab = KITS[u.champ] ? abilityFor(u, "R") : undefined;
      if (!ab) {
        endFloodgate(u, "missing_kit", emit);
        break;
      }
      const hits = unitsInCircle(
        state.units.filter((x) => !x.is_decoy),
        u.x,
        u.y,
        u.pulse_aura.radius,
        c.BODY_RADIUS,
        (e) => e.team !== u.team,
        c,
        u.team,
      );
      emit("pulse", {
        unit_id: u.id,
        skill_id: u.pulse_aura.skill_id,
        x: u.x,
        y: u.y,
        pulses_left: u.pulse_aura.pulses_left - 1,
      });
      queuePulseHit(u, ab, hits);
      u.pulse_aura.pulses_left -= 1;
      u.pulse_aura.next_pulse_t += ab.pulse_interval_s ?? 0.5;
      if (u.pulse_aura.pulses_left <= 0) {
        endFloodgate(u, "complete", emit);
        break;
      }
    }
  }
}

export function startChannel(
  source: UnitState,
  ab: AbilityDef,
  skill: "Q" | "W" | "R",
  state: MatchState,
  aim_x: number,
  aim_y: number,
  forceHit: boolean,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const volleys = ab.channel_volleys ?? 8;
  const interval = ab.channel_interval_s ?? 0.3;
  const channel_s = ab.channel_s ?? 2.4;
  source.channel = {
    skill,
    skill_id: ab.name,
    end_t: state.t + channel_s,
    next_volley_t: state.t, // first volley at channel start (designer default)
    volleys_left: volleys,
    aim_x,
    aim_y,
    force_hit: forceHit,
  };
  // Rooted in place by the channel.
  state.pending_status.push({
    seq: state.event_seq,
    source_id: source.id,
    target_id: source.id,
    kind: "root",
    category: "bind",
    raw_duration: channel_s,
    school: "physical",
    skill_id: ab.name,
  });
  emit("channel_start", {
    unit_id: source.id,
    skill_id: ab.name,
    duration_s: channel_s,
    volleys,
    x: aim_x,
    y: aim_y,
  });
  void interval;
}

export function endChannel(
  source: UnitState,
  reason: string,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  if (!source.channel) return;
  const skill_id = source.channel.skill_id;
  source.channel = null;
  // Drop channel self-root if still present.
  for (const e of source.status.effects) {
    if (e.kind === "root" && e.source_id === source.id && e.raw_duration >= 2.0) {
      e.remaining = 0;
    }
  }
  emit("channel_end", { unit_id: source.id, skill_id, reason });
}

export function tickChannels(
  state: MatchState,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
  fireVolley: (source: UnitState, ab: AbilityDef, aim_x: number, aim_y: number, forceHit: boolean) => void,
): void {
  for (const u of state.units) {
    if (!u.alive || !u.channel) continue;
    // R8-4: Lock, banish, silence end the channel. Slow/root do not.
    if (isLocked(u.status) || isBanished(u.status) || isSilenced(u.status)) {
      endChannel(u, isSilenced(u.status) ? "silence" : "lock", emit);
      continue;
    }
    const ab = KITS[u.champ] ? abilityFor(u, u.channel.skill) : undefined;
    if (!ab) {
      endChannel(u, "missing_kit", emit);
      continue;
    }
    while (u.channel && u.channel.volleys_left > 0 && state.t + 1e-12 >= u.channel.next_volley_t) {
      fireVolley(u, ab, u.channel.aim_x, u.channel.aim_y, u.channel.force_hit);
      emit("channel_volley", {
        unit_id: u.id,
        skill_id: u.channel.skill_id,
        volleys_left: u.channel.volleys_left - 1,
      });
      u.channel.volleys_left -= 1;
      u.channel.next_volley_t += ab.channel_interval_s ?? 0.3;
      if (u.channel.volleys_left <= 0 || state.t + 1e-12 >= u.channel.end_t) {
        endChannel(u, "complete", emit);
        break;
      }
    }
    if (u.channel && state.t + 1e-12 >= u.channel.end_t) {
      endChannel(u, "expire", emit);
    }
  }
  void c;
}

export function tickDecoys(
  state: MatchState,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  for (const u of state.units) {
    if (!u.is_decoy || !u.alive) continue;
    if (u.decoy_expires_at !== undefined && state.t + 1e-12 >= u.decoy_expires_at) {
      destroyDecoy(state, u, "expire", emit);
    }
  }
}

export function queueSkillDamage(
  state: MatchState,
  source: UnitState,
  target: UnitState,
  skill_id: string,
  base_raw: number,
  physical: boolean,
  finisher_mult: number,
): void {
  const pkt = computePacket({
    base_raw,
    level: source.level,
    finisher_mult,
    kit_amps: 1,
    target_dmg_taken: 1,
    resist: 0,
    physical,
  });
  state.pending_damage.push({
    seq: state.event_seq,
    source_id: source.id,
    target_id: target.id,
    skill_id,
    raw: pkt.raw,
    physical,
    crit: false,
  });
}

export function fireConeVolley(
  state: MatchState,
  source: UnitState,
  ab: AbilityDef,
  aim_x: number,
  aim_y: number,
  c: Constants,
  forceHit: boolean,
  emit: (type: string, payload: Record<string, unknown>) => void,
  rollHit: (source: UnitState, target: UnitState) => boolean,
): void {
  const angle = ab.angle_deg ?? 60;
  const n = normAim(aim_x - source.x, aim_y - source.y);
  const nx = n.len < 1e-12 ? 1 : n.x;
  const ny = n.len < 1e-12 ? 0 : n.y;
  const hits = unitsInCone(
    state.units.filter((u) => !u.is_decoy),
    source,
    nx,
    ny,
    ab.range,
    angle,
    c.BODY_RADIUS,
    (u) => u.team !== source.team,
    c,
  );
  const base = abilityBaseRaw(ab, source.stats.atk, source.stats.pow);
  const physical = ab.school === "physical";
  for (const v of hits) {
    if (!v.alive) continue;
    let hit = true;
    if (!forceHit) {
      hit = rollHit(source, v);
      emit("skillshot_roll", { source_id: source.id, target_id: v.id, hit, skill_id: ab.name });
    }
    if (!hit) continue;
    if (base > 0) queueSkillDamage(state, source, v, ab.name, base, physical, 1);
  }
}

export function applyPullToward(
  source: UnitState,
  target: UnitState,
  tiles: number,
  c: Constants,
): void {
  const n = normalize(source.x - target.x, source.y - target.y);
  if (n.len <= 1e-12) return;
  const d = Math.min(tiles, n.len);
  applyDisplacement(target, n.x * d, n.y * d, c);
}

export function grantSpellward(
  target: UnitState,
  duration_s: number,
  now: number,
  emit: (type: string, payload: Record<string, unknown>) => void,
  source_id: UnitId,
): void {
  // Strong dispel on apply (§6.7), then immunity.
  const removed = strongDispel(target.status);
  emit("dispel", { source_id, target_id: target.id, strength: "strong", removed });
  for (const kind of removed) emit("status_expire", { target_id: target.id, kind });
  target.status.spellward_until = Math.max(target.status.spellward_until, now + duration_s);
  emit("spellward_apply", { source_id, target_id: target.id, duration_s, until: target.status.spellward_until });
}

export function allyNearTarget(
  state: MatchState,
  target: UnitState,
  allyTeam: Team,
  range: number,
  excludeId?: UnitId,
): boolean {
  for (const a of state.units) {
    if (!a.alive || a.is_decoy || a.team !== allyTeam) continue;
    if (excludeId && a.id === excludeId) continue;
    if (a.id === target.id) continue;
    if (dist(a.x, a.y, target.x, target.y) <= range + 1e-9) return true;
  }
  return false;
}
