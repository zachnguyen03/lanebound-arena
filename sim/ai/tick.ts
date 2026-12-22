/**
 * Phase 2 AI tick: Fight Call → peel/dive → Unit Brain.
 * Decisions use only seeded RNG (ai stream) and sim state — no wall clock / Math.random.
 *
 * Appendix R #3:
 * - OQ-S2-3: fight_call on the tick AFTER fight-start / fight-end / death is detected.
 * - OQ-S2-4: fight_call carries a_commit + shotcaller_id; dive events.
 * - OQ-S2-7: intent only when it changes (first-class digest event).
 */
import { abilityFor } from "../ability_mods.js";
import { beginCast } from "../cast.js";
import { inOwnSanctuary } from "../map.js";
import { shapeFormation } from "./formation.js";
import { createCastMemory, notePolicyCast, observeCastMemory } from "./cast_policy.js";
import type { Constants } from "../constants.js";
import { unitKeyFromId, type RngBank } from "../rng.js";
import { isBanished, isLocked } from "../status.js";
import { activeBlueprint, activeSlotOrder } from "../strategy.js";
import type { AiTraceEvent, MatchConfig, MatchState, Slot, Team, UnitId } from "../types.js";
import { retreatImmobile } from "../retreat_combat.js";
import { smokeBlocks } from "../wave2.js";
import { rMinLevel } from "../teamfight.js";
import { behaviorHoldS, hystS, mistakeBand, regroupS, shouldHoldStance } from "./attributes.js";
import { brainDecide, type ChaseState, type LeashSkip } from "./brain.js";
import {
  canFlipCommit,
  chooseCommit,
  commitThresholds,
  evaluateFight,
  fightIssuesCall,
  shouldRunL1,
  shotcaller,
  type CommitKind,
  type FightSnapshot,
} from "./fight.js";
import { detectDives, updatePerceptionSeen } from "./peel.js";
import { chooseFocus, type TargetScoreEntry } from "./target.js";
import { isRecentlyDamaged } from "./threat.js";

export interface AiRuntime {
  last_l1_t: number;
  last_flip_t: Record<Team, number>;
  commit: Record<Team, CommitKind>;
  focus: Record<Team, UnitId | null>;
  chase: Partial<Record<UnitId, ChaseState>>;
  /** Q6 chase-stop memory. Kept apart from `chase`, which clears when the unit turns to a target in range. */
  leash_skip: Partial<Record<UnitId, LeashSkip[]>>;
  peel_diver: Partial<Record<UnitId, UnitId>>;
  intent_target: Partial<Record<UnitId, UnitId | null>>;
  dive_geom: number;
  peel_fired: number;
  prev_geom_fight: boolean;
  /** Queue L1 for next tick (OQ-S2-3) with the snap that triggered it. */
  pending_l1: boolean;
  pending_snap: FightSnapshot | null;
  pending_issue: boolean;
  last_snap: FightSnapshot | null;
  fight_id: string | null;
  fight_seq: number;
  /** Pairs that already emitted dive this fight. */
  dive_emitted: Set<string>;
  /** Perception first-seen map: "observer>other" → t. */
  seen_at: Partial<Record<string, number>>;
  /** First t a diver-carry pair entered PEEL_DIVE_R: "diver>carry" → t. */
  dive_start_at: Partial<Record<string, number>>;
  /** Peel_start already emitted for pair. */
  peel_emitted: Set<string>;
  /** Fight end grace: last t geometric fight was true. */
  last_geom_fight_t: number;
  /** Soft L1 window end (grace and/or pending hyst flip). */
  soft_until: number;
  /** Focus died this fight — only true while no replacement focus exists (Q6). */
  focus_died: Record<Team, boolean>;
  /** Last time this team emitted a fight_call (for feel trace: fight_called). */
  last_call_t: Record<Team, number>;
  /** §9.4.1 disable / spill / cast-sight memory. Not digested. */
  cast_memory: ReturnType<typeof createCastMemory>;
  /**
   * Effective tactic preset for this team (§12 L1344 / L1358).
   * Secondary replaces primary when the 1 s L1 planner would otherwise idle
   * (no Fight Call this L1 tick). Invention INV-SECONDARY-IDLE-L1.
   */
  active_tactic: Record<Team, "hold_the_pit" | "hunt" | "starve">;
  /** Timestamp when current fight_id opened (null when no fight active). */
  fight_start_t: number | null;
  /** Latest timestamp an enemy cast R or newly CC-locked an ally during a fight. */
  enemy_major_cast_t: Record<Team, number>;
  /** Whether counter_engage already fired its immediate trigger flip this fight. */
  counter_engage_triggered: Record<Team, boolean>;
  /** Units locked on the previous tick (for detecting new CC locks). */
  prev_locked: Set<UnitId>;
  /** Latest sim time each unit put R on cooldown. */
  last_r_cast_at: Partial<Record<UnitId, number>>;
  /** Latest offensive R cast per team (for stagger policy). */
  last_team_offensive_r_at: Record<Team, { t: number; unit_id: UnitId } | null>;
}

export function createAiRuntime(): AiRuntime {
  return {
    last_l1_t: -Infinity,
    last_flip_t: { blue: -Infinity, red: -Infinity },
    commit: { blue: "hold", red: "hold" },
    focus: { blue: null, red: null },
    chase: {},
    leash_skip: {},
    peel_diver: {},
    intent_target: {},
    dive_geom: 0,
    peel_fired: 0,
    prev_geom_fight: false,
    pending_l1: false,
    pending_snap: null,
    pending_issue: false,
    last_snap: null,
    fight_id: null,
    fight_seq: 0,
    dive_emitted: new Set(),
    seen_at: {},
    dive_start_at: {},
    peel_emitted: new Set(),
    last_geom_fight_t: -Infinity,
    soft_until: -Infinity,
    focus_died: { blue: false, red: false },
    last_call_t: { blue: -Infinity, red: -Infinity },
    active_tactic: { blue: "hold_the_pit", red: "hold_the_pit" },
    cast_memory: createCastMemory(),
    fight_start_t: null,
    enemy_major_cast_t: { blue: -Infinity, red: -Infinity },
    counter_engage_triggered: { blue: false, red: false },
    prev_locked: new Set(),
    last_r_cast_at: {},
    last_team_offensive_r_at: { blue: null, red: null },
  };
}

/**
 * Q7: real objective ownership for the commit thresholds.
 * - points mode (Manager): a team "owns the zone" when it holds more capture
 *   points than the enemy (the pit itself is closed in points mode).
 * - default / pulse: the single pit's owner.
 */
export function zoneOwnedBy(state: MatchState, team: Team): boolean {
  if (state.config?.objectives?.mode === "points" && state.objectives && state.objectives.length > 0) {
    let us = 0;
    let them = 0;
    for (const p of state.objectives) {
      if (p.owner === team) us += 1;
      else if (p.owner !== null && p.owner !== undefined) them += 1;
    }
    return us > them;
  }
  return state.zone?.owner === team;
}

export function tickAi(
  state: MatchState,
  config: MatchConfig,
  c: Constants,
  rng: RngBank,
  ai: AiRuntime,
  emit: (type: string, payload: Record<string, unknown>) => void,
  deathThisTick: boolean,
  trace?: (entry: AiTraceEvent) => void,
): void {
  void rng;
  // deathThisTick is already "deaths from previous tick" (simulate passes lagged flag).
  // That matches OQ-S2-3 next-tick-after-death. Fight start/end are queued below.
  const deathForL1 = deathThisTick;

  if (ai.last_l1_t < 0) {
    ai.active_tactic.blue = config.blue.tactics.preset;
    ai.active_tactic.red = config.red.tactics.preset;
  }

  updatePerceptionSeen(state.units, ai.seen_at, state.t);

  const snap = evaluateFight(state.units, c, ai.fight_id, !!config.objectives);
  ai.last_snap = snap;
  const geomFight = snap.exists;

  if (geomFight) {
    ai.last_geom_fight_t = state.t;
    if (!ai.fight_id) {
      ai.fight_seq += 1;
      ai.fight_id = `f${ai.fight_seq}`;
      snap.fight_id = ai.fight_id;
      ai.fight_start_t = state.t;
      ai.counter_engage_triggered = { blue: false, red: false };
      ai.dive_emitted.clear();
      ai.peel_emitted.clear();
      ai.dive_start_at = {};
      ai.focus_died = { blue: false, red: false };
    }
  } else if (
    ai.fight_id &&
    state.t - ai.last_geom_fight_t >= c.FIGHT_END_GRACE_S - 1e-9 &&
    state.t > ai.soft_until + 1e-9
  ) {
    // Keep fight_id through soft_until so hyst flips can still emit fight_call.
    ai.fight_id = null;
    ai.fight_start_t = null;
    ai.counter_engage_triggered = { blue: false, red: false };
    ai.dive_emitted.clear();
    ai.peel_emitted.clear();
    ai.dive_start_at = {};
  }

  // Track enemy R casts and newly CC-locked allies while a fight is active.
  const nowLocked = new Set<UnitId>();
  for (const u of state.units) {
    if (!u.alive) continue;
    if (isLocked(u.status)) nowLocked.add(u.id);
    if (ai.fight_id) {
      if (u.cast_skill === "R" && u.cast_left > 1e-9) {
        const opp: Team = u.team === "blue" ? "red" : "blue";
        ai.enemy_major_cast_t[opp] = state.t;
      }
      if (nowLocked.has(u.id) && !ai.prev_locked.has(u.id)) {
        ai.enemy_major_cast_t[u.team] = state.t;
      }
    }
  }
  ai.prev_locked = nowLocked;

  const fightJustStarted = geomFight && !ai.prev_geom_fight;
  const fightJustEnded = !geomFight && ai.prev_geom_fight;
  ai.prev_geom_fight = geomFight;

  // Consume pending L1 from a prior tick's fight-start/end (OQ-S2-3: next tick).
  // The queued snap/issue is what was true at detection time (banish same tick must not erase the start call).
  const pendingFromPrior = ai.pending_l1;
  const queuedSnap = ai.pending_snap;
  const queuedIssue = ai.pending_issue;
  ai.pending_l1 = false;
  ai.pending_snap = null;
  ai.pending_issue = false;
  if (fightJustStarted || fightJustEnded) {
    ai.pending_l1 = true;
    ai.pending_snap = { ...snap, participants: snap.participants.slice(), blue: snap.blue.slice(), red: snap.red.slice() };
    ai.pending_issue = fightIssuesCall(snap);
  }

  const runL1 = shouldRunL1(state.t, c, pendingFromPrior || deathForL1, ai.last_l1_t);
  // Call payload uses current geometry for cadence; for queued start use the queued snap's A_true/issue.
  const callSnap = pendingFromPrior && queuedSnap ? queuedSnap : snap;
  const issueNow = pendingFromPrior && queuedSnap ? queuedIssue : fightIssuesCall(snap);
  // Soft L1 after geometry breaks: emit through FIGHT_END_GRACE, and through the
  // pending hyst_s window when a composition break still wants engage→disengage
  // (Decision 99 needs ~1.29 s — longer than the 1.0 s grace).
  if (fightJustEnded && ai.fight_id) {
    // Always cover the 1.0 s fight-end grace. Extend to hyst_s only while a
    // side is still on engage and needs the window to flip to disengage.
    // Add one L1 period so the flip cadence tick is still inside softIssue.
    let until = ai.last_geom_fight_t + c.FIGHT_END_GRACE_S;
    for (const team of ["blue", "red"] as Team[]) {
      if (ai.commit[team] !== "engage") continue;
      const sc = shotcaller(state.units, team);
      until = Math.max(
        until,
        ai.last_flip_t[team] + hystS(sc?.attrs.decision ?? 50) + c.L1_PERIOD_S,
      );
    }
    ai.soft_until = Math.max(ai.soft_until, until);
  }
  const softIssue = !geomFight && state.t <= ai.soft_until + 1e-9 && ai.soft_until > 0;
  const graceSnap = softIssue
    ? evaluateFight(state.units, c, ai.fight_id, !!config.objectives)
    : null;

  for (const team of ["blue", "red"] as Team[]) {
    const side = team === "blue" ? config.blue : config.red;
    const useSnap = softIssue && graceSnap ? graceSnap : callSnap;
    const aTrue = team === "blue" ? useSnap.a_true_blue : useSnap.a_true_red;
    const shouldCall = issueNow || softIssue;

    if (runL1 && shouldCall) {
      // Fight Call occupies the planner — always primary preset.
      ai.active_tactic[team] = side.tactics.preset;
      const sc = shotcaller(state.units, team);
      const decision = sc?.attrs.decision ?? 50;
      const bandHalf = mistakeBand(decision) / 2;
      const prevCommit = ai.commit[team];
      // Q7: use the real zone/objective owner for the commit thresholds (was hard-coded false).
      const ownZone = zoneOwnedBy(state, team);
      // Soft 1vX during grace: force disengage desire from the short side.
      const usN = team === "blue" ? useSnap.blue.length : useSnap.red.length;
      const themN = team === "blue" ? useSnap.red.length : useSnap.blue.length;
      const bp = activeBlueprint(state, team);
      const baseDisengageShift = config.teamfight?.disengage ? 0.07 : 0;
      let engageShift = 0;
      let disengageShift = baseDisengageShift;
      if (bp) {
        if (bp.posture === "engage") {
          engageShift = -0.05;
          disengageShift = baseDisengageShift - 0.04;
        } else if (bp.posture === "kite_back") {
          engageShift = 0.05;
          disengageShift = baseDisengageShift + 0.06;
        }
      }
      let next: CommitKind;
      if (softIssue && usN < 2 && themN >= 1) {
        next = "disengage";
      } else {
        next = chooseCommit(
          aTrue,
          ai.active_tactic[team],
          ownZone,
          ai.commit[team],
          side.tactics.aggression,
          bandHalf,
          deathForL1,
          disengageShift,
          engageShift,
        );
      }
      let bypassHyst = false;
      if (bp?.engage_patience === "counter_engage" && ai.fight_start_t !== null) {
        const backlineThreat = state.units.some((ally) => {
          if (!ally.alive || ally.team !== team || (ally.slot !== "adc" && ally.slot !== "mid")) return false;
          return state.units.some(
            (e) =>
              e.alive &&
              e.team !== team &&
              !isBanished(e.status) &&
              Math.hypot(e.x - ally.x, e.y - ally.y) <= 4.0 + 1e-9,
          );
        });
        const triggered =
          ai.enemy_major_cast_t[team] >= ai.fight_start_t ||
          backlineThreat ||
          state.t - ai.fight_start_t >= 4.0 - 1e-9 ||
          aTrue >= 0.7;
        if (!triggered) {
          if (next === "engage") next = "hold";
        } else if (!ai.counter_engage_triggered[team]) {
          ai.counter_engage_triggered[team] = true;
          if (next === "engage") bypassHyst = true;
        }
      }
      const ownZoneThresholds = commitThresholds(ai.active_tactic[team], ownZone);
      if (next !== ai.commit[team]) {
        let canFlip = bypassHyst || canFlipCommit(state.t, ai.last_flip_t[team], decision, deathForL1);
        if (
          !bypassHyst &&
          deathForL1 &&
          (config.teamfight?.behavior_commitment === true || config.teamfight?.attr_decisions === true)
        ) {
          // S1: a death-triggered flip still needs a value margin beyond the
          // threshold (or the full hyst window), instead of bypassing it outright.
          const adj = side.tactics.aggression === 0 ? 0 : -side.tactics.aggression * 0.03;
          const margin =
            next === "engage"
              ? aTrue - (ownZoneThresholds.engage + adj + engageShift)
              : ownZoneThresholds.disengage + adj + disengageShift - aTrue;
          const intervalElapsed = state.t - ai.last_flip_t[team] >= hystS(decision) - 1e-9;
          canFlip = canFlip && (margin >= 0.05 - 1e-9 || intervalElapsed);
        }
        if (!canFlip) {
          next = ai.commit[team];
        } else {
          ai.last_flip_t[team] = state.t;
        }
      }
      ai.commit[team] = next;
      const a_commit = aTrue; // incoming-wave −0.08 is S3; log equals raw until then
      trace?.({
        t: state.t,
        tick: state.tick,
        type: "ai_l1",
        team,
        fight_id: useSnap.fight_id ?? ai.fight_id,
        a_true: aTrue,
        prev_commit: prevCommit,
        commit: next,
        tactic: ai.active_tactic[team],
        own_zone: ownZone,
        thresholds: ownZoneThresholds,
        engage_shift: engageShift,
        disengage_shift: disengageShift,
        aggression: side.tactics.aggression,
        shotcaller_id: sc?.id ?? null,
        decision,
        mistake_band_half: bandHalf,
        hyst_s: hystS(decision),
        last_flip_t: ai.last_flip_t[team],
        death_this_tick: deathForL1,
        soft_issue: softIssue,
        a_commit,
      });
      const focusPool =
        useSnap.participants.length > 0
          ? useSnap.participants
          : callSnap.participants.length > 0
            ? callSnap.participants
            : snap.participants;
      let focus: UnitId | null = null;
      const prevFocus = ai.focus[team];
      if (prevFocus) {
        const prevUnit = state.units.find((u) => u.id === prevFocus);
        if (prevUnit && !prevUnit.alive) {
          ai.focus_died[team] = true;
        }
      }
      // Q6: a dead focus is replaced on the death-triggered L1 instead of being
      // held null for the rest of the fight. The "dead focus" grace (no freelance
      // autos) lasts only while no replacement exists.
      const wasDead = ai.focus_died[team];
      if (sc) {
        // Focus ×1.25 score only — no hard override (R #3 / S2-R4-4). Shotcaller
        // scores; pad Top may be the Decision tie-break shotcaller.
        focus = chooseFocus(team, state.units, sc, focusPool, {
          c,
          tactic: ai.active_tactic[team],
          zoneCenter: c.ZONE_CENTER,
          zoneR: c.ZONE_RADIUS,
          intentTarget: {},
          coachFocusSlot: side.tactics.focus === "auto" ? null : side.tactics.focus ?? null,
          coachFocusMult: state.strategy?.team[team].focus_mult,
        });
      }
      ai.focus_died[team] = wasDead && focus === null;
      ai.focus[team] = focus;
      // commit_r (§9.4.1.4 rule 6 / R7-5): engage ∧ A_commit ≥ engage+0.10 ∧ ≥3 enemies.
      // Field path: fight_call.commit_r (boolean). Lifts nA≤1 only; nE≥2 still required.
      const th = ownZoneThresholds;
      let enemiesInFight = 0;
      for (const id of useSnap.participants) {
        const eu = state.units.find((x) => x.id === id);
        if (eu && eu.alive && eu.team !== team && !isBanished(eu.status)) enemiesInFight += 1;
      }
      const commit_r =
        next === "engage" && a_commit + 1e-9 >= th.engage + 0.1 && enemiesInFight >= 3;
      ai.last_call_t[team] = state.t;
      emit("fight_call", {
        team,
        a_true: aTrue,
        a_commit,
        commit: next,
        commit_r,
        focus_id: focus ?? null,
        shotcaller_id: sc?.id ?? null,
        reason: useSnap.escalate_2v2 ? "2v2_escalate" : "fight",
        centroid_x: useSnap.centroid.x,
        centroid_y: useSnap.centroid.y,
        fight_id: useSnap.fight_id ?? ai.fight_id,
      });
      ai.last_l1_t = state.t;
    } else if (runL1 && !shouldCall) {
      // Planner would otherwise idle this 1 s tick → optional secondary (§12 L1344).
      ai.active_tactic[team] = side.tactics.secondary ?? side.tactics.preset;
      // Q-focus: keep the current focus across a death-triggered L1 when the
      // geometric fight is still running (e.g. a 3v3 that became 2v2 and no
      // longer issues a call). Commit still resets to hold as before so the
      // threshold state is unchanged; only the team focus is preserved.
      if ((fightJustEnded || deathForL1 || pendingFromPrior) && !softIssue) {
        ai.commit[team] = "hold";
        if (!geomFight) ai.focus[team] = null;
      }
      // Soft grace over and no geometric fight: clear a stale disengage so the
      // §9.2 planner can leave the pad (otherwise Retreat↔Idle parks forever).
      if (!geomFight && !softIssue && ai.commit[team] === "disengage") {
        ai.commit[team] = "hold";
        ai.focus[team] = null;
      }
      ai.last_l1_t = state.t;
    }
  }

  // Auto-peel + dive events
  ai.peel_diver = {};
  for (const team of ["blue", "red"] as Team[]) {
    const side = team === "blue" ? config.blue : config.red;
    const aTrue = team === "blue" ? snap.a_true_blue : snap.a_true_red;
    const bp = activeBlueprint(state, team);
    const bodyguards: Partial<Record<UnitId, Slot>> | undefined = bp
      ? (() => {
          const map: Partial<Record<UnitId, Slot>> = {};
          for (const u of state.units) {
            if (u.team !== team || !u.slot) continue;
            const slotOrder = bp.slots[u.slot];
            if (slotOrder?.position === "bodyguard") {
              map[u.id] = slotOrder.bodyguard_slot ?? "adc";
            }
          }
          return map;
        })()
      : undefined;
    const peelWide = config.teamfight?.peel === true;
    const dives = detectDives(state.units, peelWide ? { ...c, PEEL_DIVE_R: 4.5 } : c, {
      a_true: aTrue,
      tactic: ai.active_tactic[team],
      ignore_perception: config.ai_ignore_perception === true || peelWide,
      now: state.t,
      seenAt: ai.seen_at,
      diveStartAt: ai.dive_start_at,
      protect_the_carry: side.tactics.protect_the_carry,
      respect_perception: config.teamfight?.attr_decisions === true,
      ...(bp
        ? {
            peel_priority: bp.peel_priority,
            bodyguards,
            posture: bp.posture,
          }
        : {}),
    }).filter((d) => {
      const carry = state.units.find((u) => u.id === d.carry_id);
      return carry?.team === team;
    });
    // R #3 S2-4 / §9.5: emit dive once per pair per fight when condition (2)
    // first holds, with peeler_perceived at that instant (true or false).
    for (const d of dives) {
      if (!d.geometric_ok || !d.peeler_id) continue;
      const pairKey = `${d.diver_id}>${d.carry_id}`;
      const peelerId = d.peeler_id.id;
      if (d.peeler_perceived) {
        ai.peel_diver[peelerId] = d.diver_id;
      }
      if (ai.fight_id && !ai.dive_emitted.has(pairKey)) {
        ai.dive_emitted.add(pairKey);
        ai.dive_geom += 1;
        emit("dive", {
          diver_id: d.diver_id,
          target_id: d.carry_id,
          fight_id: ai.fight_id,
          peeler_id: peelerId,
          peeler_perceived: d.peeler_perceived,
        });
      }
      if (d.peeler_perceived && !ai.peel_emitted.has(pairKey)) {
        ai.peel_emitted.add(pairKey);
        ai.peel_fired += 1;
        emit("peel_start", {
          peeler_id: peelerId,
          carry_id: d.carry_id,
          diver_id: d.diver_id,
        });
      }
    }
  }

  const brainFightIds =
    snap.exists || softIssue || !!ai.fight_id ? snap.participants : [];
  observeCastMemory(
    state,
    ai.cast_memory,
    c,
    brainFightIds,
    ai.seen_at,
    config.ai_ignore_perception === true,
  );

  const scripted = config.scripted_motor;
  for (const u of state.units) {
    if (scripted && scripted[u.id]) continue;
    const team = u.team;
    const side = team === "blue" ? config.blue : config.red;
    const peeling = ai.peel_diver[u.id] !== undefined;
    const aTrue = team === "blue" ? snap.a_true_blue : snap.a_true_red;
    const bp = activeBlueprint(state, team);
    const order = activeSlotOrder(state, u);
    let waitCcHold = false;
    if (
      bp?.engage_patience === "wait_cc" &&
      ai.fight_start_t !== null &&
      order &&
      (order.position === "flank_north" ||
        order.position === "flank_south" ||
        order.position === "backline_aggro")
    ) {
      const majorCastSeen = ai.enemy_major_cast_t[team] >= ai.fight_start_t;
      const lowEnemy = brainFightIds.some((id) => {
        const e = state.units.find((x) => x.id === id);
        return e && e.alive && e.team !== team && e.hp / Math.max(1, e.max_hp) < 0.65;
      });
      const timeout = 2.0 + 0.025 * u.attrs.decision;
      const timedOut = state.t - ai.fight_start_t >= timeout - 1e-9;
      if (!majorCastSeen && !lowEnemy && !timedOut) {
        waitCcHold = true;
      }
    }
    let targetScores: TargetScoreEntry[] | undefined;
    const decision = brainDecide(state, u, {
      c,
      commit: ai.commit[team],
      focusId: ai.focus[team],
      peelDiverId: ai.peel_diver[u.id] ?? null,
      peeling,
      chase: ai.chase[u.id] ?? null,
      leashSkip: ai.leash_skip[u.id],
      tactic: ai.active_tactic[team],
      fightIds: brainFightIds,
      intentTarget: ai.intent_target,
      coachFocusSlot: side.tactics.focus === "auto" ? null : side.tactics.focus ?? null,
      comboStyle: side.tactics.combo_style,
      aTrue,
      seenAt: ai.seen_at,
      ignorePerception: config.ai_ignore_perception === true,
      castMemory: ai.cast_memory,
      waitCcHold,
      ultContext: {
        c,
        fightStartT: ai.fight_start_t,
        fightSeq: ai.fight_seq,
        lastRCastAt: ai.last_r_cast_at,
        lastTeamOffensiveRAt: ai.last_team_offensive_r_at,
        aTrue,
        fightIds: brainFightIds,
      },
      ...(state.config?.teamfight?.ai_imperfection === true
        ? { aiRandom: () => rng.next("ai", unitKeyFromId(u.id)) }
        : {}),
      ...(trace
        ? {
            trace: true,
            onTargetScores: (entries: TargetScoreEntry[]) => {
              targetScores = entries;
            },
          }
        : {}),
    });
    // S1: apply state updates returned by brainDecide (brain is now side-effect free).
    if (decision.planner_at !== undefined) u.ai_at_planner_wp = decision.planner_at;
    if (decision.no_trickle_until !== undefined) {
      u.ai_no_trickle_until = Math.max(u.ai_no_trickle_until, decision.no_trickle_until);
    }
    if (decision.low_hp_retreat_since !== undefined) {
      u.ai_low_hp_retreat_since =
        decision.low_hp_retreat_since === null ? undefined : decision.low_hp_retreat_since;
    }
    if (decision.chase) ai.chase[u.id] = decision.chase;
    else delete ai.chase[u.id];
    if (decision.chase?.leash_skip) ai.leash_skip[u.id] = decision.chase.leash_skip;

    // Capture prior target before overwriting — intent emits on target change too.
    const prevIntent = u.intent;
    const prevTarget = u.ai_target_id ?? null;

    // §9.2 L1115: minimum 1 s dwell — do not trickle back into HoldZone inside
    // the window after Retreat (Idle intermediates still count). HoldZone →
    // Retreat (follow a disengage call) is always allowed.
    let intent = decision.intent;
    let waypoint = shapeFormation(state, u, decision.intent, decision.waypoint);
    let targetId = decision.target_id;
    if (
      intent === "HoldZone" &&
      state.t <= u.ai_no_trickle_until + 1e-9 &&
      (prevIntent === "Retreat" || prevIntent === "Idle" || prevIntent === "HoldZone")
    ) {
      // Stay put on the pad / prior retreat pose — do not walk back mid.
      intent = prevIntent === "HoldZone" ? "Retreat" : prevIntent;
      if (intent === "Retreat") {
        const pad = u.team === "blue" ? c.BLUE_SPAWN : c.RED_SPAWN;
        waypoint = { x: pad[0]!, y: pad[1]! };
      } else {
        waypoint = u.waypoint ? { ...u.waypoint } : null;
      }
      targetId = prevTarget;
    }
    // Anchor the window on the last *emitted* Retreat (entry, substituted
    // HoldZone→Retreat, or a Retreat target-change re-emit); anchoring on the first
    // entry let HoldZone follow <1 s after a later Retreat emit.
    if (intent === "Retreat" && (prevIntent !== "Retreat" || prevTarget !== (targetId ?? null))) {
      u.ai_no_trickle_until = Math.max(u.ai_no_trickle_until, state.t + 1.0);
    }

    // S1 committed stance behaviour (opt-in): hold a movement stance for a short
    // commit window across equivalent re-evaluations (same target/commit/tactic,
    // both branches are combat stances). Any interrupt branch, target switch or
    // L1 commit/tactic flip replaces it immediately (value margin/higher priority).
    let behaviorHeld = false;
    const attrDecisions = config.teamfight?.attr_decisions === true;
    const behaviorOn = config.teamfight?.behavior_commitment === true || attrDecisions;
    if (behaviorOn) {
      // Hold any same-intent stance within the commit window (Kite/Approach/Engage
      // variants); intent changes and interrupt branches replace immediately.
      const HOLDABLE = new Set([
        "backline_kite_close",
        "backline_kite_far",
        "backline_engage",
        "hold_melee_engage",
        "hold_melee_approach",
        "engage_chase",
        "engage_approach",
        "melee_kite",
        "final_engage",
        "melee_hold_inrange",
        "melee_hold_close_threat",
        "chase_leashed_engage",
      ]);
      const prev = u.ai_behavior;
      const candBranch = decision.branch;
      const sameTarget = prev?.target_id === targetId && targetId !== null;
      const sameCall =
        prev?.commit === ai.commit[team] && prev?.tactic === ai.active_tactic[team];
      const holdWindow = behaviorHoldS(u.attrs.decision ?? 50, attrDecisions);
      const withinWindow = prev !== undefined && state.t - prev.since < holdWindow - 1e-9;
      const bothHoldable =
        prev !== undefined && HOLDABLE.has(prev.branch) && HOLDABLE.has(candBranch);
      if (
        prev &&
        shouldHoldStance(prev.intent, intent, {
          sameTarget,
          sameCall,
          withinWindow,
          prevBranch: prev.branch,
          candBranch,
          holdable: (b) => HOLDABLE.has(b),
        })
      ) {
        intent = prev.intent as typeof intent;
        waypoint = prev.waypoint ? { ...prev.waypoint } : null;
        behaviorHeld = true;
      } else if (
        !prev ||
        prev.branch !== candBranch ||
        prev.target_id !== targetId ||
        prev.intent !== intent ||
        prev.commit !== ai.commit[team] ||
        prev.tactic !== ai.active_tactic[team]
      ) {
        u.ai_behavior = {
          branch: candBranch,
          intent,
          target_id: targetId,
          commit: ai.commit[team],
          tactic: ai.active_tactic[team],
          since: state.t,
          waypoint: waypoint ? { ...waypoint } : null,
        };
      }
    }

    ai.intent_target[u.id] = targetId;
    u.ai_target_id = targetId;
    // Smoke Drink: the old target went into a cloud this unit stands outside of.
    if (prevTarget && prevTarget !== targetId) {
      const pt = state.units.find((x) => x.id === prevTarget);
      if (pt && pt.alive && smokeBlocks(state, u, pt)) emit("smoke_retarget", { unit_id: u.id, from_id: prevTarget, to_id: targetId });
    }
    // R #4 supersedes L1044 "Teamwork 50+ always-follow". Track focus-dead /
    // unnamed-target state, but do not let it freeze a unit that was just hit.
    u.ai_no_freelance =
      !!ai.fight_id &&
      targetId === null &&
      (ai.focus[team] === null || ai.focus_died[team]) &&
      !isRecentlyDamaged(u, state.t);

    // S2-R4-5 L1974: open a regroup_s suppress window on disengage Retreat/Regroup;
    // clear when the call flips. Expiry ends suppress without restarting.
    // Immobile exception: do not force ai_no_freelance (same retreatImmobile).
    const retreating =
      ai.commit[team] === "disengage" && (intent === "Retreat" || intent === "Regroup");
    u.ai_retreat_no_freelance = false;
    if (retreating) {
      if (u.ai_retreat_suppress_until === 0) {
        u.ai_retreat_suppress_until = state.t + regroupS(u.attrs.decision);
      }
      if (!retreatImmobile(u, c)) {
        u.ai_no_freelance = true;
        u.ai_retreat_no_freelance = true;
      }
    } else if (ai.commit[team] !== "disengage") {
      u.ai_retreat_suppress_until = 0;
    }

    // R readiness must be read at decision time: beginCast below puts R on
    // cooldown, so reading it afterwards under-counted every cast as not-ready.
    const rReadyAtDecision = u.level >= rMinLevel(state) && u.cd_r <= 1e-9;
    let castApplied = false;
    if (decision.cast && (intent === decision.intent || behaviorHeld)) {
      castApplied = true;
      const skill = decision.cast.skill;
      const cdBefore = skill === "Q" ? u.cd_q : skill === "W" ? u.cd_w : u.cd_r;
      beginCast(
        state,
        {
          tick: state.tick,
          source_id: u.id,
          skill,
          target_id: decision.cast.target_id ?? undefined,
          aim_x: decision.cast.aim_x,
          aim_y: decision.cast.aim_y,
          force_hit: false,
          tier: decision.cast.tier,
        },
        c,
        emit,
      );
      const cdAfter = skill === "Q" ? u.cd_q : skill === "W" ? u.cd_w : u.cd_r;
      if (cdBefore <= 1e-9 && cdAfter > 1e-9) {
        notePolicyCast(ai.cast_memory, u, skill, decision.cast.target_id, state.t);
        if (skill === "R") {
          ai.last_r_cast_at[u.id] = state.t;
          const tgt = decision.cast.target_id
            ? state.units.find((x) => x.id === decision.cast!.target_id)
            : null;
          const isEnemyTarget = tgt !== null && tgt !== undefined && tgt.team !== team;
          const isAimedOffensive = decision.cast.aim_x !== undefined && (!tgt || tgt.team !== team);
          if (isEnemyTarget || isAimedOffensive) {
            ai.last_team_offensive_r_at[team] = { t: state.t, unit_id: u.id };
          }
        }
      }
    } else if (decision.cast) {
      // Q4: an override changed intent after the cast was chosen. Brain now
      // evaluates the cast against the final intent; keep this guard/counter so
      // any regression is loud instead of silent.
      emit("cast_dropped", {
        unit_id: u.id,
        intent,
        cast_intent: decision.intent,
        skill: decision.cast.skill,
        tier: decision.cast.tier ?? null,
        target_id: decision.cast.target_id ?? null,
      });
    }

    // R #3 S2-7: intent only on state change (intent name / target_id) — not waypoint.
    u.intent = intent;
    if (waypoint) {
      u.waypoint = { ...waypoint };
    } else if (intent === "Idle" || intent === "Engage") {
      u.waypoint = null;
    }
    const targetChanged = prevTarget !== (targetId ?? null);
    if (prevIntent !== u.intent || targetChanged) {
      emit("intent", {
        unit_id: u.id,
        intent,
        target_id: targetId ?? null,
        x: waypoint ? waypoint.x : null,
        y: waypoint ? waypoint.y : null,
      });
    }
    if (trace) {
      // Feel diagnostics (Q1 follow-on): nearest enemy and R readiness so idle
      // exposure and ult opportunity cost can be measured from the trace alone.
      let nearestEnemyD: number | null = null;
      for (const e of state.units) {
        if (!e.alive || e.team === u.team || isBanished(e.status) || e.is_decoy) continue;
        // Only legally threatening enemies count: not on their own pad and not
        // hidden from this unit by smoke.
        if (inOwnSanctuary(e.team, e.x, e.y, c)) continue;
        if (smokeBlocks(state, u, e)) continue;
        const dd = Math.hypot(e.x - u.x, e.y - u.y);
        if (nearestEnemyD === null || dd < nearestEnemyD) nearestEnemyD = dd;
      }
      trace({
        t: state.t,
        tick: state.tick,
        type: "ai_decision",
        unit_id: u.id,
        intent,
        brain_intent: decision.intent,
        target_id: targetId ?? null,
        branch: decision.branch,
        commit: ai.commit[team],
        focus_id: ai.focus[team],
        tactic: ai.active_tactic[team],
        peeling,
        a_true: aTrue,
        attrs: {
          decision: u.attrs.decision,
          reflexes: u.attrs.reflexes,
          positioning: u.attrs.positioning,
          teamwork: u.attrs.teamwork,
        },
        fight_active: brainFightIds.length > 0,
        fight_called: state.t - ai.last_call_t[team] <= 1.0 + 1e-9,
        nearest_enemy_d: nearestEnemyD,
        enemy_in_range: nearestEnemyD !== null && nearestEnemyD <= u.stats.range + 1e-9,
        r_ready: rReadyAtDecision,
        cast_angle_hits: (() => {
          if (!decision.cast || decision.cast.skill !== "R") return null;
          const ab = abilityFor(u, "R");
          if (!ab || !ab.radius) return null;
          const centre =
            ab.shape === "circle_self"
              ? { x: u.x, y: u.y }
              : decision.cast.aim_x !== undefined && decision.cast.aim_y !== undefined
                ? { x: decision.cast.aim_x, y: decision.cast.aim_y }
                : decision.cast.target_id
                  ? state.units.find((x) => x.id === decision.cast!.target_id) ?? null
                  : null;
          if (!centre) return null;
          let hits = 0;
          for (const e of state.units) {
            if (!e.alive || e.team === u.team || isBanished(e.status) || e.is_decoy) continue;
            if (Math.hypot(e.x - centre.x, e.y - centre.y) <= ab.radius + c.BODY_RADIUS) hits += 1;
          }
          return hits;
        })(),
        cast: decision.cast
          ? {
              skill: decision.cast.skill,
              tier: decision.cast.tier ?? null,
              target_id: decision.cast.target_id ?? null,
              aim_x: decision.cast.aim_x ?? null,
              aim_y: decision.cast.aim_y ?? null,
            }
          : null,
        cast_trace: decision.cast_trace ?? null,
        cast_applied: castApplied,
        behavior_held: behaviorHeld,
        target_scores: targetScores ?? null,
      });
    }
  }
}
