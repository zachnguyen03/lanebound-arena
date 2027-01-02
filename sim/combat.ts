import type { Constants } from "./constants.js";
import { abilityFor } from "./ability_mods.js";
import { hasMark } from "./marks.js";
import { dist } from "./math.js";
import { effectiveResist, kitAmps, kitPassive, longSightAmp, tryRewoundMoment } from "./passives.js";
import type { RngBank } from "./rng.js";
import { unitKeyFromId } from "./rng.js";
import {
  absorbDamage,
  addShield,
  breakSleepOnHpLoss,
  hasPetrify,
  isBanished,
  isBlind,
  isDisarmed,
  isLocked,
  isTaunted,
  isTimeStopped,
  strongestHealRed,
  strongestShred,
  tauntSourceId,
  underBreak,
  type StatusState,
} from "./status.js";
// isLocked covers Lock category (stun/fear/hex/…) — cancel windups under Lock.
import { retreatImmobile, retreatSuppressesCombat } from "./retreat_combat.js";
import type { AttrScaling, MatchState, UnitId, UnitState } from "./types.js";
import {
  damageTakenMultFull,
  destroyDecoy,
  effectiveAs,
  isDecoyUnit,
  noteRhythmAuto,
  pruneDrBuffs,
  undertowHeal,
} from "./wave1.js";
import { applyHeal } from "./heal.js";
import {
  applyRustStack,
  consumeEmpowerBonus,
  curtainFacePoint,
  insideOwnVashtiTide,
  isPhased,
  rustPresShred,
  smokeBlocks,
  tryApplyFenwickLit,
  weakenMult,
} from "./wave2.js";
import { unitsInCircle } from "./geometry.js";
import { abilityBaseRaw } from "./formula.js";
import { CHAMPIONS } from "../data/champions/defs.js";
import { KITS, type AbilityDef } from "../data/champions/kits.js";

/** Default MatchConfig.attr_scaling coefficients (tuned with apps/manager/test/attr-fit.mjs). */
export const ATTR_SCALING: AttrScaling = {
  aim: 0.09, execution: 0.22, decision: 0.18, teamwork: 0.11, positioning: 0.18, reflexes: 0.09, teamwork_in: 0.11,
};

/** Attribute damage multiplier for one packet (experiment; 1 when attr_scaling is off). */
export function attrDamageMult(state: MatchState, source: UnitState, target: UnitState): number {
  const cfg = state.config?.attr_scaling;
  if (!cfg) return 1;
  const k = cfg === true ? ATTR_SCALING : { ...ATTR_SCALING, ...cfg };
  const d = (u: UnitState, a: keyof UnitState["attrs"]) => (u.attrs[a] - 70) / 100;
  const near = (u: UnitState) =>
    state.units.some((o) => o !== u && o.alive && o.team === u.team && dist(o.x, o.y, u.x, u.y) <= 5);
  const focus = target.damage_log.some(
    (e) => e.source_id !== source.id && e.t >= state.t - 2 && e.source_id.startsWith(`${source.team}:`),
  );
  const out = 1 + k.aim * d(source, "aim") + k.execution * d(source, "execution") +
    (focus ? k.decision * d(source, "decision") : 0) + (near(source) ? k.teamwork * d(source, "teamwork") : 0);
  const inn = 1 - k.positioning * d(target, "positioning") - k.reflexes * d(target, "reflexes") -
    (near(target) ? k.teamwork_in * d(target, "teamwork") : 0);
  return Math.max(0.2, out * inn);
}

/** Marksman-like dummy L1 stats (Huntress numbers from build-spec §7.1). */
export const DUMMY_MARKSMAN = {
  hp: 900,
  regen: 4,
  atk: 72,
  pow: 8,
  pres: 26,
  mres: 24,
  as: 0.84,
  crit: 0.08,
  range: 6.25,
  ms: 3.3,
};

/** Melee threshold: Range ≤ 2.0 applies at windup end with no missile (§9.5 dive uses same cut). */
export const MELEE_RANGE_MAX = 2.0;

function mit(resist: number): number {
  return 100 / (100 + Math.max(0, resist));
}

export interface AutoMissile {
  proj_id: string;
  source_id: UnitId;
  target_id: UnitId;
  skill_id: string;
  raw: number;
  crit: boolean;
  land_t: number;
  spawn_seq: number;
}

/** §6.9: starting a skill cancels a windup that has not yet applied. */
export function cancelAutoWindup(u: UnitState): boolean {
  if (u.auto_windup_left <= 0) return false;
  u.auto_windup_left = 0;
  u.auto_windup_target = null;
  return true;
}

/** §6.8 gates: cannot start auto while disarmed / locked / attack-reset pending. Time-stop is a Lock (isLocked). */
export function canStartAuto(
  u: UnitState,
  st: StatusState,
  state?: MatchState,
  c?: Constants,
): boolean {
  if (u.attack_reset_pending) return false;
  if (u.channel) return false;
  if (isDisarmed(st)) return false;
  if (isLocked(st)) return false;
  if (isBanished(st)) return false;
  if (state && isPhased(u, state.t)) return false;
  // S2-R4-5 L1974: mobile Retreat/Regroup starts no new autos.
  if (state && c && retreatSuppressesCombat(u, state, c)) return false;
  return true;
}

/**
 * §6.8 / §6.9 auto cadence:
 * - Start windup when t >= auto_next_start_t, alive, target in range, gates clear.
 * - Windup = AUTO_WINDUP / AS.
 * - On start: auto_next_start_t = t + 1/AS (next start from windup begin).
 * - Blind: windup completes but auto misses (raw 0).
 * - Melee (range ≤ 2): pending damage at windup end.
 * - Ranged: missile at MISSILE_SPEED; lands when t >= land_t; crit rolled at windup end.
 */
export function tickAutos(
  state: MatchState,
  c: Constants,
  rng: RngBank,
  missiles: AutoMissile[],
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  for (const atk of state.units) {
    if (!atk.alive || isDecoyUnit(atk)) continue;
    pruneDrBuffs(atk, state.t);
    // Time-stop pauses windup countdown (§6.5).
    if (isTimeStopped(atk.status)) continue;

    // Advance an in-progress windup.
    if (atk.auto_windup_left > 0) {
      // Lock / time-stop / disarm cancel an unapplied windup (no hit).
      if (isLocked(atk.status) || isTimeStopped(atk.status) || isDisarmed(atk.status) || isBanished(atk.status)) {
        atk.auto_windup_left = 0;
        atk.auto_windup_target = null;
        continue;
      }
      atk.auto_windup_left -= c.DT;
      if (atk.auto_windup_left > 1e-12) continue;
      atk.auto_windup_left = 0;
      const tid = atk.auto_windup_target;
      atk.auto_windup_target = null;
      if (!tid) continue;
      if (isLocked(atk.status) || isDisarmed(atk.status)) continue;
      const target = state.units.find((u) => u.id === tid);
      if (!target || !target.alive) continue;
      if (isBanished(target.status)) continue;
      atk.ai_first_auto_done = true;

      // Blind: autos miss (§6.5 / §6.8).
      if (isBlind(atk.status)) {
        emit("hit", {
          source_id: atk.id,
          target_id: target.id,
          skill_id: "auto",
          raw: 0,
          mitigated: 0,
          amp: 1,
          crit: false,
          shield_absorbed: 0,
          hp_after: target.hp,
          miss: true,
        });
        continue;
      }

      if (isPhased(target, state.t)) continue;
      if (smokeBlocks(state, atk, target)) {
        emit("smoke_block", { source_id: atk.id, target_id: target.id, skill_id: "auto" });
        continue;
      }

      // Prism Charge: every auto that fires takes time off Q's cooldown.
      const prism = kitPassive(atk.champ)?.prism_q_cd_s;
      if (prism && atk.cd_q > 1e-9) {
        atk.cd_q = Math.max(0, atk.cd_q - prism);
        emit("prism_charge", { unit_id: atk.id, cd_q: atk.cd_q });
      }

      const critChance = Math.min(c.CRIT_CAP, atk.stats.crit);
      const isCrit = rng.chance("combat", critChance, unitKeyFromId(atk.id));
      const mult = isCrit ? c.CRIT_MULT : 1.0;
      let raw = atk.stats.atk * mult;
      // Keen Bolt mark: autos on the marked target deal extra (the mark is not consumed).
      const markAuto = abilityFor(atk, "Q").mark_auto_bonus;
      if (markAuto && hasMark(target.marks, "huntress", state.t)) raw *= 1 + markAuto;
      // Empower autos (Tarq / Quill / Yarrow).
      raw += consumeEmpowerBonus(atk, state.t, target.max_hp);
      const rhythm = noteRhythmAuto(atk, target.id, state.t);
      if (rhythm) {
        emit("rhythm_stack", {
          unit_id: atk.id,
          target_id: rhythm.target_id,
          stacks: rhythm.stacks,
          reset: rhythm.reset,
        });
      }
      applyRustStack(target, atk, state.t);

      // Yarrow Harvest Moon splash bonus on primary (splash AoE queued below).
      if (
        atk.harvest_moon_until !== undefined &&
        state.t < atk.harvest_moon_until - 1e-12 &&
        atk.harvest_moon_splash
      ) {
        const s = atk.harvest_moon_splash;
        raw += s.base + s.atk * atk.stats.atk + s.pow * atk.stats.pow;
      }

      if (atk.stats.range <= MELEE_RANGE_MAX) {
        state.pending_damage.push({
          seq: state.event_seq,
          source_id: atk.id,
          target_id: target.id,
          skill_id: "auto",
          raw,
          physical: true,
          crit: isCrit,
        });
        queueHarvestSplash(state, atk, target, c.BODY_RADIUS);
      } else {
        // Fenwick curtain absorbs enemy ranged autos whose path crosses it.
        {
          const face = curtainFacePoint(
            state,
            atk.team,
            atk.x,
            atk.y,
            target.x,
            target.y,
            state.t,
          );
          if (face) {
            emit("curtain_absorb", {
              source_id: atk.id,
              target_id: target.id,
              skill_id: "auto",
              x: face.x,
              y: face.y,
            });
            continue;
          }
        }
        const d = dist(atk.x, atk.y, target.x, target.y);
        const travel = d / c.MISSILE_SPEED;
        const land_t = state.t + travel;
        const proj_id = `auto:${atk.id}:${state.tick}:${state.event_seq}`;
        missiles.push({
          proj_id,
          source_id: atk.id,
          target_id: target.id,
          skill_id: "auto",
          raw,
          crit: isCrit,
          land_t,
          spawn_seq: state.event_seq,
        });
        emit("projectile_spawn", {
          proj_id,
          unit_id: atk.id,
          skill_id: "auto",
          x: atk.x,
          y: atk.y,
          land_t,
        });
      }
      continue;
    }

    // Ready to start a new windup?
    if (state.t < atk.auto_next_start_t) continue;
    if (!canStartAuto(atk, atk.status, state, c)) continue;

    const target = pickAutoTarget(state, atk, c);
    if (!target) continue;

    const as = Math.max(0.05, effectiveAs(atk, state.t));
    const windup = c.AUTO_WINDUP / as;
    atk.auto_windup_left = windup;
    atk.auto_windup_target = target.id;
    // Next start is 1/AS from this windup's start (§6.9).
    atk.auto_next_start_t = state.t + 1 / as;
  }
}

/** Resolve missiles whose land_t <= state.t into pending damage. */
export function landMissiles(
  state: MatchState,
  missiles: AutoMissile[],
  emit?: (type: string, payload: Record<string, unknown>) => void,
): AutoMissile[] {
  const keep: AutoMissile[] = [];
  // Stable order: land_t, spawn_seq, proj_id
  const due = missiles
    .filter((m) => m.land_t <= state.t)
    .sort((a, b) => {
      if (a.land_t !== b.land_t) return a.land_t - b.land_t;
      if (a.spawn_seq !== b.spawn_seq) return a.spawn_seq - b.spawn_seq;
      return a.proj_id < b.proj_id ? -1 : a.proj_id > b.proj_id ? 1 : 0;
    });
  for (const m of missiles) {
    if (m.land_t > state.t) keep.push(m);
  }
  for (const m of due) {
    const source = state.units.find((u) => u.id === m.source_id);
    const target = state.units.find((u) => u.id === m.target_id);
    if (!target || !target.alive) continue;
    if (isBanished(target.status)) continue;
    if (isPhased(target, state.t)) continue;
    // Curtain absorb at land (path may have crossed after spawn).
    if (source) {
      const face = curtainFacePoint(
        state,
        source.team,
        source.x,
        source.y,
        target.x,
        target.y,
        state.t,
      );
      if (face) {
        emit?.("curtain_absorb", {
          source_id: source.id,
          target_id: target.id,
          skill_id: m.skill_id,
          x: face.x,
          y: face.y,
        });
        continue;
      }
    }
    // If the attacker is Locked / banished / disarmed when the missile lands, the auto does not apply.
    if (
      source &&
      (isLocked(source.status) ||
        isBanished(source.status) ||
        isTimeStopped(source.status) ||
        isDisarmed(source.status))
    ) {
      continue;
    }
    // Blind at land: auto misses (raw 0), matching windup-end blind handling.
    const raw = source && isBlind(source.status) ? 0 : m.raw;
    state.pending_damage.push({
      seq: m.spawn_seq,
      source_id: m.source_id,
      target_id: m.target_id,
      skill_id: m.skill_id,
      raw,
      physical: true,
      crit: raw === 0 ? false : m.crit,
    });
    if (source && raw > 0) queueHarvestSplash(state, source, target, 0.4);
  }
  return keep;
}

function queueHarvestSplash(
  state: MatchState,
  source: UnitState,
  primary: UnitState,
  bodyR: number,
): void {
  if (
    source.harvest_moon_until === undefined ||
    state.t >= source.harvest_moon_until - 1e-12 ||
    !source.harvest_moon_splash
  ) {
    return;
  }
  const s = source.harvest_moon_splash;
  const bonus = s.base + s.atk * source.stats.atk + s.pow * source.stats.pow;
  const hits = unitsInCircle(
    state.units.filter((u) => !u.is_decoy),
    primary.x,
    primary.y,
    s.r,
    bodyR,
    (u) => u.team !== source.team && u.id !== primary.id,
  );
  for (const v of hits) {
    state.pending_damage.push({
      seq: state.event_seq,
      source_id: source.id,
      target_id: v.id,
      skill_id: "Harvest Moon",
      raw: bonus,
      physical: true,
      crit: false,
    });
  }
  void abilityBaseRaw;
  void KITS;
}

function pickAutoTarget(state: MatchState, atk: UnitState, c: Constants): UnitState | null {
  // S2-R4-5: mobile retreat — no freestyle (or any) new auto target.
  if (retreatSuppressesCombat(atk, state, c)) return null;
  if (isTaunted(atk.status)) {
    const tid = tauntSourceId(atk.status);
    if (tid) {
      const t = state.units.find((u) => u.id === tid);
      if (t && t.alive && !isBanished(t.status) && !smokeBlocks(state, atk, t)) {
        const d = dist(atk.x, atk.y, t.x, t.y);
        if (d <= atk.stats.range) return t;
      }
    }
  }
  // Prefer Unit Brain target when in range (Teamwork follow-call).
  if (atk.ai_target_id) {
    const pref = state.units.find((u) => u.id === atk.ai_target_id);
    if (pref && pref.alive && pref.team !== atk.team && !isBanished(pref.status) && !smokeBlocks(state, atk, pref)) {
      const d = dist(atk.x, atk.y, pref.x, pref.y);
      if (d <= atk.stats.range) return pref;
    }
  }
  // S2-R4-5 mobile Retreat/Regroup stays followed even after the suppress
  // window expires: no freelanced auto while the disengage call holds.
  if (atk.ai_retreat_no_freelance && !retreatImmobile(atk, c)) return null;
  // R #4: L1044 "Teamwork 50+ always-follow" is superseded. Focus-dead
  // ai_no_freelance no longer blocks in-range autos: a unit that can hit an
  // enemy must not stand idle. Pick the nearest legal in-range target below.
  let best: UnitState | null = null;
  let bestD = Infinity;
  let bestIndex = Infinity;
  for (const u of state.units) {
    if (!u.alive || u.team === atk.team) continue;
    if (isBanished(u.status) || smokeBlocks(state, atk, u)) continue;
    const d = dist(atk.x, atk.y, u.x, u.y);
    if (d > atk.stats.range) continue;
    if (d < bestD || (d === bestD && u.index < bestIndex)) {
      best = u;
      bestD = d;
      bestIndex = u.index;
    }
  }
  return best;
}

function matchSourceSkillSlot(
  source: UnitState,
  skillId: string,
): { slot: "Q" | "W" | "R"; ab: AbilityDef } | null {
  const baseName = skillId.includes(":") ? skillId.slice(0, skillId.indexOf(":")) : skillId;
  for (const slot of ["Q", "W", "R"] as const) {
    const ab = abilityFor(source, slot);
    if (ab.name === skillId || ab.name === baseName || skillId === slot) {
      return { slot, ab };
    }
  }
  return null;
}

export function resolvePendingDamage(
  state: MatchState,
  c: Constants,
  rng: RngBank,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const pkts = state.pending_damage.slice();
  state.pending_damage = [];
  pkts.sort((a, b) => {
    const ai = state.units.find((u) => u.id === a.source_id)?.index ?? 0;
    const bi = state.units.find((u) => u.id === b.source_id)?.index ?? 0;
    if (ai !== bi) return ai - bi;
    return a.seq - b.seq;
  });

  for (const p of pkts) {
    const target = state.units.find((u) => u.id === p.target_id);
    const source = state.units.find((u) => u.id === p.source_id);
    if (!target || !target.alive || !source) continue;
    if (isBanished(target.status)) continue;

    // Lab scripted_damage pierces spawn shield so short-respawn fixtures can re-kill.
    const scriptedPierce = p.skill_id === "scripted";
    if (
      !scriptedPierce &&
      (state.t < target.spawn_shield_until || state.t < target.status.spawn_shield_until)
    ) {
      emit("hit", {
        source_id: p.source_id,
        target_id: p.target_id,
        skill_id: p.skill_id,
        raw: p.raw,
        mitigated: 0,
        amp: 1,
        crit: p.crit,
        shield_absorbed: p.raw,
        hp_after: Math.floor(target.hp),
      });
      continue;
    }

    let resist = effectiveResist(target, p.physical, state.t);
    // 28-Card Revamp: Armor/MR Shred (unit debuff + active enemy Shred Zones + status shred)
    let shredFrac = Math.max(target.card?.resist_shred ?? 0, strongestShred(target.status, p.physical));
    if (state.shred_zones?.length) {
      for (const z of state.shred_zones) {
        if (z.team !== target.team && state.t < z.until - 1e-9 && Math.hypot(target.x - z.x, target.y - z.y) <= z.r) {
          shredFrac = Math.max(shredFrac, z.shred);
        }
      }
    }
    if (p.physical) {
      const rustShred = rustPresShred(target, state.t);
      if (rustShred > 0) shredFrac = Math.min(0.85, shredFrac + rustShred);
    }
    if (shredFrac > 0) resist *= Math.max(0.1, 1 - Math.min(0.85, shredFrac));
    let amp = 1;
    let mitigated: number;
    const isAuto = p.skill_id === "auto";
    // Gamble skill_crit: only flagged holders draw RNG; autos already rolled theirs at windup.
    if (!isAuto && p.pre_mitigated === undefined && source.card?.skill_crit) {
      if (rng.chance("combat", Math.min(c.CRIT_CAP, source.stats.crit), unitKeyFromId(source.id))) {
        p.raw *= c.CRIT_MULT;
        p.crit = true;
      }
    }
    if (p.pre_mitigated !== undefined) {
      mitigated = p.pre_mitigated;
    } else {
      // Autos carry base raw (ATK * crit); apply kit amps here.
      // Skills already baked skill_scale+finisher into raw.
      amp = kitAmps(state.units, source, target, state.t, !isAuto);
      // Autos: also get Long Sight via kitAmps; skills too.
      void longSightAmp;
      const flank =
        source.flank_buff_until > state.t + 1e-12 ? 1 + c.BUFF_DMG : 1;
      const petrify = hasPetrify(target.status) ? 1 - c.PETRIFY_DR : 1;
      const mastery = 1 + (source.mastery - 50) * c.MASTERY_DMG_PER_PT;
      const step4 = damageTakenMultFull(state, target, source, state.t, isAuto) * mastery;
      // Straw-Stuffed is autos_only via dr_buff; also apply from passive if not buffed yet.
      let straw = 1;
      if (isAuto) {
        const pp = kitPassive(target.champ);
        if (
          pp?.straw_dr !== undefined &&
          !(pp.off_under_break && underBreak(target.status, state.t)) &&
          !(target.dr_buffs ?? []).some((b) => b.source === "straw" && state.t < b.until - 1e-12)
        ) {
          straw = 1 - pp.straw_dr;
        }
      }
      const taken = petrify * step4 * straw;
      const rawFlank = p.raw * flank;
      mitigated = rawFlank * amp * taken * mit(resist);
      amp = amp * flank * taken;
      // Expose damage-dealt amp in raw so §5.7 flank-buff checks can read it.
      (p as { raw: number }).raw = rawFlank;
    }

    mitigated *= attrDamageMult(state, source, target);
    mitigated *= weakenMult(source, state.t);
    if (source.card || target.card) {
      let takenMult = target.card?.taken ?? 1;
      const rangeGate = target.card?.taken_range;
      if (rangeGate) {
        const dist = Math.hypot(source.x - target.x, source.y - target.y);
        if (dist >= rangeGate.r - 1e-9) takenMult *= 1 + rangeGate.v;
      }
      const vs =
        (source.card?.vs_unit?.[target.id] ?? 0) + (source.card?.vs?.[target.champ] ?? 0);
      mitigated *= (source.card?.dmg ?? 1) * takenMult * (1 + vs);
    }
    if (source.milestone || target.milestone) mitigated *= (source.milestone?.dmg ?? 1) * (target.milestone?.taken ?? 1) * (isAuto ? 1 : source.milestone?.skill ?? 1);
    if (source.strategy || target.strategy) {
      const vsSlot = target.slot ? (source.strategy?.vs_slot?.[target.slot] ?? 0) : 0;
      mitigated *= (source.strategy?.dmg ?? 1) * (target.strategy?.taken ?? 1) * (1 + vsSlot);
    }
    // 28-Card Revamp: On-hit % Target Max-HP bonus damage (Can Opener, Blow for Blow, Clean Sheet, First Claim)
    if (!p.mirror && source.card && target.team !== source.team) {
      let hpPct = source.card.onhit_hp_pct ?? 0;
      if (source.card.onhit_tank_pct && CHAMPIONS[target.champ]?.class === "Tank") {
        hpPct += source.card.onhit_tank_pct;
      }
      if (hpPct > 0) mitigated += target.max_hp * hpPct * mit(resist);
    }
    // Counter-play: anti-shield (skill_shield_break passive or AbilityDef.shield_break) before absorption.
    const isEnemySkillHit =
      !isAuto && !p.mirror && !scriptedPierce && target.team !== source.team && !isDecoyUnit(target);
    const matchedSkill = isEnemySkillHit ? matchSourceSkillSlot(source, p.skill_id) : null;
    const srcPassive = isEnemySkillHit ? kitPassive(source.champ) : undefined;
    const srcPassiveActive =
      srcPassive !== undefined && !(srcPassive.off_under_break && underBreak(source.status, state.t));
    if (isEnemySkillHit && target.status.shield_pool > 0) {
      const pBreak = srcPassiveActive ? srcPassive?.skill_shield_break : undefined;
      const aBreak = matchedSkill?.ab.shield_break;
      const frac = Math.max(pBreak?.frac ?? 0, aBreak?.frac ?? 0);
      const bonusDmg = Math.max(pBreak?.bonus_dmg ?? 0, aBreak?.bonus_dmg ?? 0);
      if (frac > 0) {
        const stripped = target.status.shield_pool * Math.min(1, frac);
        target.status.shield_pool -= stripped;
        if (target.status.shield_pool <= 1e-9) {
          target.status.shield_pool = 0;
          target.status.shield_remaining = 0;
        }
        if (bonusDmg > 0) mitigated *= 1 + bonusDmg;
        emit("shield_break", {
          source_id: source.id,
          target_id: target.id,
          stripped,
          skill_id: p.skill_id,
        });
      }
    }
    const abs = absorbDamage(target.status, mitigated, state.t, {
      pierceSpawnShield: scriptedPierce,
    });
    // Teodric W Oathguard Thorns: enemies auto-attacking his active shield gain 1 stack of Rust.
    if (
      isAuto &&
      !p.mirror &&
      target.team !== source.team &&
      !isDecoyUnit(source) &&
      target.oath_thorns_until !== undefined &&
      state.t < target.oath_thorns_until - 1e-12 &&
      (abs.shieldAbsorbed > 0 || target.status.shield_pool > 1e-9)
    ) {
      applyRustStack(source, target, state.t, 1);
    }
    const exactHp = target.hp - abs.hpLoss;
    target.hp = exactHp;
    if (abs.hpLoss > 0) {
      if (breakSleepOnHpLoss(target.status, abs.hpLoss)) {
        emit("sleep_break", { target_id: target.id, source_id: source.id });
        emit("status_expire", { target_id: target.id, kind: "sleep" });
      }
      target.last_hit_by = p.source_id;
      target.last_hit_skill = p.skill_id;
      if (!isDecoyUnit(target)) {
        target.damage_log.push({ source_id: p.source_id, t: state.t });
        target.assist_log.push({ source_id: p.source_id, t: state.t, kind: "damage" });
      }
      target.last_damage_t = state.t;
      target.status.last_damage_t = state.t;
      const taken = (target.recent_taken ??= []);
      taken.push({ t: state.t, hp: abs.hpLoss });
      const cutoff = state.t - 1.2;
      while (taken.length > 0 && taken[0]!.t < cutoff) taken.shift();
      source.last_dealt_t = state.t;
      source.status.last_dealt_t = state.t;

      tryApplyFenwickLit(state, target, source, state.t);

      // Corvan R pair-chain mirror: 10% post-mitigation HP loss to partner (no mit, no crit, no on-hit, no re-mirror).
      if (!p.mirror) {
        for (const e of target.status.effects) {
          if (e.kind !== "leash" || !e.leash_pair_id || !e.leash_mirror_pct) continue;
          const partner = state.units.find((u) => u.id === e.leash_pair_id);
          if (!partner || !partner.alive) continue;
          const mirrorHp = abs.hpLoss * e.leash_mirror_pct;
          if (mirrorHp <= 0) continue;
          state.pending_damage.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: partner.id,
            skill_id: "Gallows Chain",
            raw: 0,
            physical: true,
            crit: false,
            pre_mitigated: mirrorHp,
            mirror: true,
          });
        }
      }

      // Vashti Undertow: heal from post-mitigation skill damage (not autos).
      if (!isAuto && !isDecoyUnit(target) && abs.hpLoss > 0) {
        const inTide = insideOwnVashtiTide(source, state, state.t);
        const healRaw = undertowHeal(source, abs.hpLoss, state.t, inTide);
        if (healRaw > 0 && source.alive) {
          const scale = kitPassive(source.champ)?.combat_heal_multiplier ?? c.COMBAT_HEAL_SCALE;
          const r = applyHeal(healRaw, {
            now: state.t,
            last_damage_t: source.last_damage_t,
            last_dealt_t: source.last_dealt_t,
            combat_window_s: c.COMBAT_HEAL_WINDOW_S,
            combat_heal_scale: scale,
            heal_red: strongestHealRed(source.status),
          });
          source.hp = Math.min(source.max_hp, source.hp + r.applied);
          emit("heal", {
            source_id: source.id,
            target_id: source.id,
            skill_id: "Undertow",
            raw: healRaw,
            applied: r.applied,
            combat_scaled: r.in_combat,
            tide: inTide,
          });
        }
      }
    }
    emit("hit", {
      source_id: p.source_id,
      target_id: p.target_id,
      skill_id: p.skill_id,
      raw: p.raw,
      mitigated,
      amp,
      crit: p.crit,
      shield_absorbed: abs.shieldAbsorbed,
      hp_after: Math.floor(exactHp),
    });
    // Counter-play: passive on-skill-hit status procs (break, anti-heal, resist shred).
    if (isEnemySkillHit && srcPassiveActive && srcPassive) {
      if (
        srcPassive.skill_break &&
        (!srcPassive.skill_break.skills ||
          (matchedSkill !== null && srcPassive.skill_break.skills.includes(matchedSkill.slot)))
      ) {
        state.pending_status.push({
          seq: state.event_seq,
          source_id: source.id,
          target_id: target.id,
          kind: "break",
          category: "handicap",
          raw_duration: srcPassive.skill_break.duration_s,
          school: srcPassive.skill_break.school,
          skill_id: p.skill_id,
        });
      }
      if (srcPassive.skill_anti_heal) {
        state.pending_status.push({
          seq: state.event_seq,
          source_id: source.id,
          target_id: target.id,
          kind: "grievous",
          category: "handicap",
          raw_duration: srcPassive.skill_anti_heal.duration_s,
          school: srcPassive.skill_anti_heal.school,
          heal_red: srcPassive.skill_anti_heal.pct,
          skill_id: p.skill_id,
        });
      }
      if (srcPassive.skill_shred) {
        state.pending_status.push({
          seq: state.event_seq,
          source_id: source.id,
          target_id: target.id,
          kind: "shred",
          category: "handicap",
          raw_duration: srcPassive.skill_shred.duration_s,
          school: srcPassive.skill_shred.cc_school,
          shred_pct: srcPassive.skill_shred.pct,
          shred_school: srcPassive.skill_shred.school,
          skill_id: p.skill_id,
        });
      }
    }
    if (source.card || target.card) {
      cardOnHit(state, source, target, abs.hpLoss + abs.shieldAbsorbed, !!p.mirror, c, emit);
    }

    // Decoy death.
    if (isDecoyUnit(target) && target.hp <= 0) {
      destroyDecoy(state, target, "destroyed", emit);
    }

    // Rewound Moment after HP drop
    const rw = tryRewoundMoment(target, state.t);
    if (rw) {
      const sh = addShield(target.status, rw.amount, target.max_hp, c.SHIELD_CAP_FRAC, rw.duration_s);
      emit("shield_apply", {
        source_id: target.id,
        target_id: target.id,
        amount: rw.amount,
        expires_at: state.t + rw.duration_s,
        capped_to: sh.capped_to,
      });
    }
  }
}

/** exp/cards holder effects after a hit: lifesteal heals the source, execute drops a target left under the threshold
 * (last_hit_by = source, so the death phase credits the kill normally). */
function cardOnHit(
  state: MatchState,
  source: UnitState,
  target: UnitState,
  dealt: number,
  isMirror: boolean,
  c: Constants,
  emit: (type: string, payload: Record<string, unknown>) => void,
): void {
  const ls = source.card?.lifesteal ?? 0,
    ex = source.card?.execute ?? 0;
  if (ls > 0 && dealt > 0 && source.alive && source.hp > 0) {
    const applied = Math.min(source.max_hp - source.hp, ls * dealt);
    source.hp += applied;
    emit("heal", { source_id: source.id, target_id: source.id, skill_id: "lifesteal", raw: ls * dealt, applied, combat_scaled: false });
  }
  if (ex > 0 && target.team !== source.team && target.hp > 0 && target.hp < ex * target.max_hp) {
    emit("execute", { source_id: source.id, target_id: target.id, hp_before: Math.floor(target.hp) });
    target.hp = 0;
    target.last_hit_by = source.id;
  }
  if (isMirror || target.team === source.team || isDecoyUnit(target)) return;

  // Thorns / Ranged Reflect (Dig In, Under the Arc)
  if (dealt > 0 && source.alive && target.card) {
    let refFrac = target.card.reflect ?? 0;
    if (target.card.ranged_reflect) {
      const d = Math.hypot(source.x - target.x, source.y - target.y);
      if (d >= target.card.ranged_reflect.r - 1e-9) refFrac += target.card.ranged_reflect.v;
    }
    if (refFrac > 0) {
      state.pending_damage.push({
        seq: state.event_seq,
        source_id: target.id,
        target_id: source.id,
        skill_id: "Thorns",
        raw: dealt * refFrac,
        physical: false,
        crit: false,
        pre_mitigated: dealt * refFrac,
        mirror: true,
      });
    }
  }

  // N-th Hit Milestone Procs (Island Lord, Mage Hunter, Shell Cracker, Shake It Off, First In, Highest Rung, Tempo)
  const procs = source.card?.nth_hit;
  if (procs?.length && source.alive) {
    source.hit_count = (source.hit_count ?? 0) + 1;
    const hc = source.hit_count;
    for (const pr of procs) {
      if (hc % pr.n !== 0) continue;
      if (pr.vsCls && CHAMPIONS[target.champ]?.class !== pr.vsCls) continue;
      if (pr.kind === "colossus_slam") {
        const dmg = source.max_hp * pr.v;
        const hits = unitsInCircle(
          state.units,
          source.x,
          source.y,
          2.8,
          c.BODY_RADIUS,
          (x) => x.alive && x.team !== source.team && !isDecoyUnit(x),
          c,
          source.team,
        );
        for (const v of hits) {
          state.pending_damage.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: v.id,
            skill_id: "Colossus Slam",
            raw: dmg,
            physical: false,
            crit: false,
            mirror: true,
          });
        }
        if (hits.length > 0 && (source.colossus_stacks ?? 0) < 12) {
          const baseHp = source.max_hp / (1 + 0.05 * (source.colossus_stacks ?? 0));
          const gain = baseHp * 0.05;
          source.colossus_stacks = (source.colossus_stacks ?? 0) + 1;
          source.max_hp += gain;
          source.stats.hp += gain;
          source.hp = Math.min(source.max_hp, source.hp + gain);
        }
        emit("card_proc", { kind: "colossus_slam", team: source.team, x: source.x, y: source.y, r: 2.8 });
      } else if (pr.kind === "chain_lightning") {
        const enemies = state.units
          .filter((x) => x.alive && x.team !== source.team && !isDecoyUnit(x) && Math.hypot(x.x - target.x, x.y - target.y) <= 4.5)
          .sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y))
          .slice(0, 3);
        const pts: Array<{ x: number; y: number }> = [];
        for (const v of enemies) {
          state.pending_damage.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: v.id,
            skill_id: "Chain Lightning",
            raw: v.max_hp * pr.v,
            physical: false,
            crit: false,
            mirror: true,
          });
          pts.push({ x: Math.round(v.x * 100) / 100, y: Math.round(v.y * 100) / 100 });
        }
        if (pts.length) emit("card_proc", { kind: "chain_lightning", team: source.team, targets: pts });
      } else if (pr.kind === "kraken_burst") {
        state.pending_damage.push({
          seq: state.event_seq,
          source_id: source.id,
          target_id: target.id,
          skill_id: "Kraken Burst",
          raw: target.max_hp * pr.v,
          physical: false,
          crit: false,
          pre_mitigated: target.max_hp * pr.v,
          mirror: true,
        });
        emit("card_proc", { kind: "kraken_burst", team: source.team, x: target.x, y: target.y });
      } else if (pr.kind === "thunderstrike" || pr.kind === "crushing_shock") {
        const hits = unitsInCircle(
          state.units,
          target.x,
          target.y,
          2.8,
          c.BODY_RADIUS,
          (x) => x.alive && x.team !== source.team && !isDecoyUnit(x),
          c,
          source.team,
        );
        for (const v of hits) {
          state.pending_damage.push({
            seq: state.event_seq,
            source_id: source.id,
            target_id: v.id,
            skill_id: pr.kind === "thunderstrike" ? "Thunderstrike" : "Crushing Shockwave",
            raw: v.max_hp * pr.v,
            physical: false,
            crit: false,
            mirror: true,
          });
          if (pr.kind === "crushing_shock") {
            state.pending_status.push({
              seq: state.event_seq,
              source_id: source.id,
              target_id: v.id,
              skill_id: "Crushing Shockwave",
              kind: "stun",
              category: "lock",
              raw_duration: 0.8,
              school: "magic",
            });
          }
        }
        emit("card_proc", { kind: pr.kind, team: source.team, x: target.x, y: target.y, r: 2.8 });
      }
    }
  }
}

/** Record a CC/heal/shield assist contribution (§6.10). */
export function recordAssistCredit(
  targetOrKiller: UnitState,
  sourceId: UnitId,
  t: number,
  kind: "cc" | "heal" | "shield",
): void {
  targetOrKiller.assist_log.push({ source_id: sourceId, t, kind });
}
