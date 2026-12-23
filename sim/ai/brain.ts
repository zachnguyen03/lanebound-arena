/**
 * L2 Unit Brain — intents, chase / chase-stop, WalkFromPad (§9.4, §9.6).
 */
import type { Constants } from "../constants.js";
import { hitsPillar, inOwnSanctuary } from "../map.js";
import { hasKind, isBanished, isLocked, isTimeStopped } from "../status.js";
import { activeBlueprint, activeSlotOrder } from "../strategy.js";
import type { MatchState, UnitId, UnitState } from "../types.js";
import { isFrontline } from "./target.js";
import { retreatImmobile } from "../retreat_combat.js";
import { effExecution, holdDist, kiteSlackTiles } from "./attributes.js";
import {
  castGatesClear,
  evaluateCastPolicy,
  type CastMemory,
  type CastProposal,
  type CastTrace,
  type KitCastPolicy,
} from "./cast_policy.js";
import { estTtk } from "./dps.js";
import type { CommitKind } from "./fight.js";
import {
  atPlannerWaypoint,
  isLabParked,
  planObjective,
  roverPrey,
  roverDetached,
  roverOutnumbered,
  sideDutyPlan,
  HUNT_SENSE_R,
} from "./planner.js";
import { pickUnitTarget, type TargetScoreEntry } from "./target.js";
import { recentAttacker } from "./threat.js";
import { smokeBlocks } from "../wave2.js";
import {
  blueprintUltGate,
  dodgeWaypoint,
  lowHpRetreatDecision,
  rangedHoldWaypoint,
  ultWorthIt,
  type BlueprintUltContext,
} from "./round3.js";

export type IntentName =
  | "HoldZone"
  | "CollectOrb"
  | "TakeBuff"
  | "Approach"
  | "Kite"
  | "Engage"
  | "Cast"
  | "Chase"
  | "Peel"
  | "Retreat"
  | "Regroup"
  | "Idle"
  | "Dead"
  | "WalkFromPad";

export interface ChaseState {
  target_id: UnitId;
  start_x: number;
  start_y: number;
  /** Sim time when this chase opened (for ttk-stop observation window). */
  start_t?: number;
  /** After a leash/ttk/sanctuary stop, do not re-chase this target until cleared. */
  leashed?: boolean;
  /**
   * Q6: targets skipped when re-targeting after chase stops, with expiry time.
   * Carried across target switches so a unit cannot ping-pong A↔B on leashes.
   */
  leash_skip?: LeashSkip[];
}

export interface LeashSkip {
  id: UnitId;
  until: number;
}

/** Q6: how long a chase-stopped target is skipped before it can be chased again. */
const LEASH_SKIP_S = 2.0;

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * exp/teamfight-dynamics chase relax (not build spec): multiplier on the chase
 * leash and TTK stop. ×2 on a target under 35% HP, ×1.5 more with an ally
 * within 4 tiles of the target. 1 when the flag is off.
 */
export function chaseRelax(state: MatchState, u: UnitState, target: UnitState): number {
  const tf = state.config?.teamfight;
  const bp = activeBlueprint(state, u.team);
  const pos = bp ? activeSlotOrder(state, u)?.position ?? "auto" : null;
  const isBpFront = bp !== null && (pos === "frontline" || (pos === "auto" && isFrontline(u)));
  // Formation / blueprint: the front line's job is to walk in first; a tank-vs-tank TTK
  // stop would idle it and deadlock a backline that waits behind it.
  const front = (tf?.formation && isFrontline(u)) || isBpFront ? Number.POSITIVE_INFINITY : 1;
  let m = front;
  if (tf?.chase) {
    if (target.hp / Math.max(1, target.max_hp) < 0.35) m *= 2;
    const ally = state.units.some(
      (a) => a.alive && a.team === u.team && a.id !== u.id && dist(a.x, a.y, target.x, target.y) <= 4 + 1e-9,
    );
    if (ally) m *= 1.5;
  }
  if (bp?.posture === "engage") {
    m *= 1.25;
  }
  return m;
}

export function chaseShouldStop(
  chaser: UnitState,
  target: UnitState,
  chase: ChaseState,
  c: Constants,
  ttk: number,
  lockIncoming: boolean,
  relax = 1,
): { stop: boolean; reason: "sanctuary" | "leash" | "ttk" | null } {
  if (inOwnSanctuary(target.team, target.x, target.y, c)) {
    return { stop: true, reason: "sanctuary" };
  }
  const travelled = dist(chaser.x, chaser.y, chase.start_x, chase.start_y);
  if (travelled >= c.CHASE_LEASH * Math.min(relax, 1.5)) return { stop: true, reason: "leash" };
  // §9.4 L1143: stop when est_ttk > CHASE_TTK_STOP (no deferred window).
  if (ttk > c.CHASE_TTK_STOP * relax && !lockIncoming) {
    return { stop: true, reason: "ttk" };
  }
  return { stop: false, reason: null };
}

export interface BrainDecision {
  intent: IntentName;
  target_id: UnitId | null;
  waypoint: { x: number; y: number } | null;
  chase: ChaseState | null;
  cast: CastProposal | null;
  /** Q1 trace: which early-return branch produced this decision. */
  branch: string;
  /** Q1 trace: cast evaluation detail (only when opts.trace is true). */
  cast_trace?: CastTrace;
  /** S1: state updates returned to tick.ts instead of being written inside brainDecide. */
  planner_at?: boolean;
  no_trickle_until?: number;
  /** undefined = no change; null = clear the latch; number = set latch to this sim time. */
  low_hp_retreat_since?: number | null;
}

export function brainDecide(
  state: MatchState,
  u: UnitState,
  opts: {
    c: Constants;
    commit: CommitKind;
    focusId: UnitId | null;
    peelDiverId: UnitId | null;
    peeling: boolean;
    chase: ChaseState | null;
    /** Q6 skip memory from earlier ticks; falls back to the one on `chase`. */
    leashSkip?: LeashSkip[];
    tactic: "hold_the_pit" | "hunt" | "starve";
    fightIds: UnitId[];
    intentTarget: Partial<Record<UnitId, UnitId | null>>;
    coachFocusSlot?: string | null;
    comboStyle?: "auto" | "hold_R";
    /** Fight A_true for this unit's team (hold_R gate, §12 L1357). */
    aTrue?: number;
    /** Test-only policy table override; production omits (uses CAST_POLICIES). */
    castPolicyTable?: Readonly<Record<string, KitCastPolicy>>;
    seenAt?: Partial<Record<string, number>>;
    ignorePerception?: boolean;
    castMemory?: CastMemory;
    /** Blueprint `wait_cc`: hold flankers/aggro backline on outer tether until enemy CC/R or timeout. */
    waitCcHold?: boolean;
    /** Blueprint condition-based ultimate context (opt-in via MatchConfig.strategy). */
    ultContext?: BlueprintUltContext;
    /** Q1: collect cast trace on the returned decision. */
    trace?: boolean;
    /** Q1: receive top-3 target scores with factors. */
    onTargetScores?: (entries: TargetScoreEntry[]) => void;
    /** S2: seeded AI stream for Decision-gated near-best target choice. */
    aiRandom?: () => number;
  },
): BrainDecision {
  let lastCastTrace: CastTrace | undefined;
  const runCast = (p1Only = false, brainTargetId?: UnitId | null): CastProposal | null => {
    if (!opts.trace) return chooseExecutionCast(state, u, opts, p1Only, undefined, brainTargetId);
    const tr: CastTrace = { reason: null };
    const p = chooseExecutionCast(state, u, opts, p1Only, tr, brainTargetId);
    lastCastTrace = tr;
    return p;
  };
  let plannerAtNext: boolean | undefined;
  let noTrickleNext: number | undefined;
  let lowLatchNext: number | null | undefined;
  const done = (
    branch: string,
    d: {
      intent: IntentName;
      target_id: UnitId | null;
      waypoint: { x: number; y: number } | null;
      chase: ChaseState | null;
      cast: CastProposal | null;
    },
  ): BrainDecision => ({
    ...d,
    branch,
    ...(opts.trace && lastCastTrace ? { cast_trace: lastCastTrace } : {}),
    ...(plannerAtNext !== undefined ? { planner_at: plannerAtNext } : {}),
    ...(noTrickleNext !== undefined ? { no_trickle_until: noTrickleNext } : {}),
    ...(lowLatchNext !== undefined ? { low_hp_retreat_since: lowLatchNext } : {}),
  });

  // S5 retreat candidate cells: step toward the pad along a small fan of cells,
  // preferring one outside enemy reach over the straight-line waypoint.
  const retreatWaypoint = (pad: readonly [number, number]): { x: number; y: number } => {
    const direct = { x: pad[0], y: pad[1] };
    if (state.config?.teamfight?.position_cells !== true) return direct;
    const dx = pad[0] - u.x;
    const dy = pad[1] - u.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len <= 0.5) return direct;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;
    const step = Math.min(len, 2.0);
    const base = {
      x: Math.min(23.5, Math.max(0.5, u.x + ux * step)),
      y: Math.min(14.5, Math.max(0.5, u.y + uy * step)),
    };
    const candidates: Array<{ x: number; y: number; lateral: number }> = [
      { ...base, lateral: 0 },
      { ...direct, lateral: 0 },
      { x: base.x + px * 0.9, y: base.y + py * 0.9, lateral: 0.9 },
      { x: base.x - px * 0.9, y: base.y - py * 0.9, lateral: 0.9 },
      { x: base.x + px * 1.6, y: base.y + py * 1.6, lateral: 1.6 },
      { x: base.x - px * 1.6, y: base.y - py * 1.6, lateral: 1.6 },
    ];
    let best = direct;
    let bestScore = Infinity;
    for (const cand of candidates) {
      const cx = Math.min(23.5, Math.max(0.5, cand.x));
      const cy = Math.min(14.5, Math.max(0.5, cand.y));
      if (hitsPillar(cx, cy, opts.c, opts.c.BODY_RADIUS)) continue;
      let threat = 0;
      for (const e of state.units) {
        if (!e.alive || e.team === u.team || isBanished(e.status) || e.is_decoy) continue;
        if (inOwnSanctuary(e.team, e.x, e.y, opts.c)) continue;
        const de = dist(cx, cy, e.x, e.y);
        if (de <= e.stats.range + 0.4) threat += 2 + 1 / (de + 0.5);
        else threat += 0.4 / Math.max(0.5, de - e.stats.range);
      }
      const score = threat + 0.05 * cand.lateral + 0.01 * dist(cx, cy, pad[0], pad[1]);
      if (score < bestScore - 1e-9) {
        bestScore = score;
        best = { x: cx, y: cy };
      }
    }
    return best;
  };

  if (!u.alive) return done("dead", { intent: "Dead", target_id: null, waypoint: null, chase: null, cast: null });

  // Hex with no living allies → pad centre (R #3 L1920), not the slot spawn.
  if (hasKind(u.status, "hex")) {
    const allies = state.units.filter(
      (a) => a.alive && a.team === u.team && a.id !== u.id && !isBanished(a.status),
    );
    if (allies.length === 0) {
      const pad = u.team === "blue" ? opts.c.BLUE_SPAWN : opts.c.RED_SPAWN;
      return done("hex_pad", {
        intent: "Retreat",
        target_id: null,
        waypoint: { x: pad[0]!, y: pad[1]! },
        chase: null,
        cast: null,
      });
    }
  }

  // WalkFromPad is respawn-only (§9.6 L1166) and wins over lab-park Idle,
  // disengage Retreat, and sanctuary planner so a respawn can leave the pad
  // (otherwise Retreat↔WalkFromPad oscillates every tick).
  if (state.t <= u.walk_from_pad_until + 1e-9 && u.walk_from_pad_until > 0) {
    const pad = u.team === "blue" ? opts.c.BLUE_SPAWN : opts.c.RED_SPAWN;
    const outX = u.team === "blue" ? 3.5 : 20.5;
    return done("walk_from_pad", {
      intent: "WalkFromPad",
      target_id: null,
      waypoint: { x: outX, y: pad[1]! },
      chase: null,
      cast: null,
    });
  }

  // Lab-parked unused pads (auto_next_start_t ≥ 900) stay Idle.
  // Live match-start units follow the §9.2 planner. §9.2 L1115: during
  // disengage / regroup_s / the 1 s no-trickle window, do not planner-walk
  // back out of the pad into HoldZone.
  if (inOwnSanctuary(u.team, u.x, u.y, opts.c)) {
    if (isLabParked(u)) {
      return done("sanctuary_lab_parked", { intent: "Idle", target_id: null, waypoint: null, chase: null, cast: null });
    }
    const pad = u.team === "blue" ? opts.c.BLUE_SPAWN : opts.c.RED_SPAWN;
    const holdPad =
      opts.commit === "disengage" ||
      state.t <= u.ai_retreat_suppress_until + 1e-9 ||
      state.t <= u.ai_no_trickle_until + 1e-9;
    if (holdPad) {
      return done("sanctuary_hold_pad", {
        intent:
          opts.commit === "disengage" && state.t > u.ai_no_trickle_until + 1e-9
            ? "Idle"
            : "Retreat",
        target_id: null,
        waypoint: { x: pad[0]!, y: pad[1]! },
        chase: null,
        cast: null,
      });
    }
    const plan = planObjective(state, u, opts.tactic, opts.c);
    if (plan && !atPlannerWaypoint(u, plan.waypoint)) {
      plannerAtNext = false;
      return done("sanctuary_planner", {
        intent: plan.intent,
        target_id: null,
        waypoint: plan.waypoint,
        chase: null,
        cast: null,
      });
    }
    if (plan) plannerAtNext = true;
  }

  if (isLocked(u.status) || isTimeStopped(u.status) || isBanished(u.status)) {
    return done("locked", { intent: "Idle", target_id: null, waypoint: null, chase: opts.chase, cast: null });
  }

  if (opts.peeling && opts.peelDiverId) {
    const diver = state.units.find((x) => x.id === opts.peelDiverId);
    if (diver && diver.alive) {
      const p1Only = opts.commit === "disengage" && !retreatImmobile(u, opts.c);
      const cast = runCast(p1Only, diver.id);
      return done("peel", {
        intent: "Peel",
        target_id: diver.id,
        waypoint: { x: diver.x, y: diver.y },
        chase: null,
        cast,
      });
    }
  }

  // Local "under fire": a recent legal attacker should pull the unit out of
  // planner/hold idles. Disengage calls still win (followed below).
  const threat = opts.commit === "disengage" ? null : recentAttacker(state, u, opts.c);
  const respondThreat = threat !== null;

  // exp/objectives: a unit walking to / holding a side point is not in the main fight.
  const sideDuty = !!state.config?.objectives && !!sideDutyPlan(state, u, opts.tactic);
  const isParticipant = opts.fightIds.includes(u.id) && !sideDuty;
  // Non-participants: at least PEEL_DIVE_R, but not less than own AA range so a
  // kiting backliner does not Idle mid-ring once they step past 3 tiles.
  const senseR = isParticipant
    ? opts.c.FIGHT_RADIUS
    : Math.max(opts.c.PEEL_DIVE_R, u.stats.range);
  const nearEnemy = state.units.some(
    (e) =>
      e.alive &&
      e.team !== u.team &&
      !isBanished(e.status) &&
      dist(u.x, u.y, e.x, e.y) <= senseR,
  );
  // Hunt: any living non-sanctuary enemy is a legal body (reach never 0 — R #4).
  // Do not require senseR contact before walking in.
  const huntEnemy =
    !sideDuty &&
    opts.tactic === "hunt" &&
    state.units.some(
      (e) =>
        e.alive &&
        e.team !== u.team &&
        !isBanished(e.status) &&
        !inOwnSanctuary(e.team, e.x, e.y, opts.c) &&
        // exp/objectives points: Hunt chases nearby bodies only; far away it takes points.
        (state.config?.objectives?.mode !== "points" || dist(u.x, u.y, e.x, e.y) <= HUNT_SENSE_R),
    );
  let effectiveCommit: CommitKind = opts.commit;
  if (opts.commit === "hold" && opts.tactic === "hunt" && (nearEnemy || huntEnemy)) {
    effectiveCommit = "engage";
  }
  // exp/orb-buff-cadence: a rover that meets an enemy it is not outnumbered by
  // takes the skirmish instead of standing off under a Hold call.
  if (opts.commit === "disengage" && roverDetached(state, u) && !roverOutnumbered(state, u)) {
    effectiveCommit = "hold";
  }
  // exp/objectives: a unit outside the main fight plays its own skirmish, not the call.
  const split = !!state.config?.objectives;
  if (split && !isParticipant && opts.commit === "disengage" && !roverOutnumbered(state, u)) {
    effectiveCommit = "hold";
  }
  if (effectiveCommit === "hold" && nearEnemy && roverPrey(state, u)) {
    effectiveCommit = "engage";
  }
  // Under fire, do not downgrade an Engage call just because the attacker sits
  // outside the local sense ring. Hold stays Hold so backliners keep their
  // Positioning kite ring; the threat-aware branches close when needed.
  if (opts.commit === "engage" && !nearEnemy && opts.tactic !== "hunt" && !respondThreat) {
    effectiveCommit = "hold";
  }

  // R #4 S2-R4-2 L1926: a disengage call is always followed. Retreat precedes
  // offensive execution casts and auto windups (Peel / locked / hex already
  // returned above). S2-R4-5: immobile exception — keep Retreat, but name an
  // in-range foe so autos/casts are not starved (same retreatImmobile predicate).
  if (effectiveCommit === "disengage") {
    const pad = u.team === "blue" ? opts.c.BLUE_SPAWN : opts.c.RED_SPAWN;
    const atPad = dist(u.x, u.y, pad[0]!, pad[1]!) <= 1.0 + 1e-9;
    // §9.2: open the 1 s no-trickle window once per retreat march (applied in tick).
    if (!atPad && u.ai_no_trickle_until < state.t - 1e-9) {
      noTrickleNext = state.t + 1.0;
    }
    if (
      atPad &&
      state.t > u.ai_no_trickle_until + 1e-9 &&
      state.t > u.ai_retreat_suppress_until + 1e-9
    ) {
      return done("disengage_at_pad_idle", { intent: "Idle", target_id: null, waypoint: null, chase: null, cast: null });
    }
    if (!retreatImmobile(u, opts.c)) {
      const cast = runCast(true);
      return done("disengage_retreat_cast", {
        intent: "Retreat",
        target_id: cast?.target_id ?? null,
        waypoint: retreatWaypoint(pad),
        chase: null,
        cast,
      });
    }
    const immobileCast = runCast(false);
    if (immobileCast) {
      return done("disengage_immobile_cast", {
        intent: "Retreat",
        target_id: immobileCast.target_id,
        waypoint: { x: pad[0]!, y: pad[1]! },
        chase: null,
        cast: immobileCast,
      });
    }
    let inRange: UnitState | null = null;
    let bestD = Infinity;
    for (const e of state.units) {
      if (!e.alive || e.team === u.team || isBanished(e.status)) continue;
      const d = dist(u.x, u.y, e.x, e.y);
      if (d > u.stats.range + 1e-9) continue;
      if (d < bestD) {
        bestD = d;
        inRange = e;
      }
    }
    return done("disengage_immobile_inrange", {
      intent: "Retreat",
      target_id: inRange?.id ?? null,
      waypoint: { x: pad[0]!, y: pad[1]! },
      chase: null,
      cast: null,
    });
  }

  // Round 3: dodge a winding-up enemy area cast; low-HP units walk home.
  const dodge = dodgeWaypoint(state, u);
  if (dodge) {
    return done("dodge", { intent: "Kite", target_id: null, waypoint: dodge, chase: null, cast: runCast(false) });
  }
  const lowRetreat = lowHpRetreatDecision(state, u, u.ai_low_hp_retreat_since);
  lowLatchNext = lowRetreat.since ?? null;
  if (lowRetreat.active) {
    const pad = u.team === "blue" ? opts.c.BLUE_SPAWN : opts.c.RED_SPAWN;
    const cast = runCast(true);
    return done("low_hp_retreat", { intent: "Retreat", target_id: cast?.target_id ?? null, waypoint: retreatWaypoint(pad), chase: null, cast });
  }

  // Casts ride the movement intent. Replacing it with Cast dropped the chase
  // leash (§9.4) and the Hold melee Approach. beginCast still fires because
  // the tick compares intent to this same decision.
  const plannerPath = !opts.peeling && !nearEnemy && !huntEnemy && !respondThreat;
  const plannerPlan = plannerPath ? planObjective(state, u, opts.tactic, opts.c) : null;
  const plannerAt = plannerPlan ? atPlannerWaypoint(u, plannerPlan.waypoint) : false;
  // Q4: §9.2 dwell override (do not trickle back into HoldZone inside the 1 s
  // window after Retreat). Applied before the cast is chosen so the cast is
  // gated against the final intent instead of being dropped silently in tick.
  const dwellEligible =
    state.t <= u.ai_no_trickle_until + 1e-9 &&
    (u.intent === "Retreat" || u.intent === "Idle" || u.intent === "HoldZone");
  const dwellOverride =
    plannerPath && plannerPlan && plannerPlan.intent === "HoldZone" && !plannerAt && dwellEligible;
  const dwellIntent: IntentName | null = dwellOverride
    ? u.intent === "HoldZone"
      ? "Retreat"
      : (u.intent as IntentName)
    : null;

  if (plannerPath) {
    // Movement target is a planner waypoint (no enemy target): keep the legacy
    // cast target pick here (the brain names no enemy target).
    const cast = runCast(dwellIntent === "Retreat");
    if (plannerPlan) {
      const at = atPlannerWaypoint(u, plannerPlan.waypoint);
      plannerAtNext = at;
      if (!at) {
        if (dwellIntent !== null) {
          const pad = u.team === "blue" ? opts.c.BLUE_SPAWN : opts.c.RED_SPAWN;
          const waypoint =
            dwellIntent === "Retreat"
              ? { x: pad[0]!, y: pad[1]! }
              : u.waypoint
                ? { ...u.waypoint }
                : null;
          return done("planner_dwell_override", {
            intent: dwellIntent,
            target_id: u.ai_target_id ?? null,
            waypoint,
            chase: null,
            cast,
          });
        }
        return done("planner_move", {
          intent: plannerPlan.intent,
          target_id: null,
          waypoint: plannerPlan.waypoint,
          chase: null,
          cast,
        });
      }
    }
    return done("planner_idle", { intent: "Idle", target_id: null, waypoint: null, chase: null, cast });
  }

  // Hold pose while an auto windup is in progress (missile spawns from fire pose).
  if (u.auto_windup_left > 1e-12) {
    // Q5: the movement target is the locked auto target; casts follow it.
    const cast = runCast(false, u.auto_windup_target);
    return done("auto_windup", {
      intent: "Engage",
      target_id: u.auto_windup_target,
      waypoint: null,
      chase: opts.chase,
      cast,
    });
  }

  // Blueprint `wait_cc`: hold at outer tether from enemy fight centroid until CC/R, low enemy, or timeout.
  if (opts.waitCcHold && opts.fightIds.length > 0 && !respondThreat) {
    const fightEnemies = state.units.filter(
      (e) => e.alive && e.team !== u.team && !isBanished(e.status) && opts.fightIds.includes(e.id),
    );
    let cx = 0;
    let cy = 0;
    if (fightEnemies.length > 0) {
      for (const e of fightEnemies) {
        cx += e.x;
        cy += e.y;
      }
      cx /= fightEnemies.length;
      cy /= fightEnemies.length;
    } else {
      let nearest: UnitState | null = null;
      let bestD = Infinity;
      for (const e of state.units) {
        if (!e.alive || e.team === u.team || isBanished(e.status)) continue;
        const ed = dist(u.x, u.y, e.x, e.y);
        if (ed < bestD) {
          bestD = ed;
          nearest = e;
        }
      }
      if (nearest) {
        cx = nearest.x;
        cy = nearest.y;
      }
    }
    if (fightEnemies.length > 0 || cx !== 0 || cy !== 0) {
      const outerTether = Math.max(u.stats.range + 1.5, 6.0);
      const dx = u.x - cx;
      const dy = u.y - cy;
      const dC = Math.hypot(dx, dy);
      if (dC < outerTether - 0.2) {
        const len = dC || 1;
        const dirX = dC > 1e-6 ? dx / len : u.team === "blue" ? -1 : 1;
        const dirY = dC > 1e-6 ? dy / len : 0;
        const wx = Math.min(23.5, Math.max(0.5, cx + dirX * outerTether));
        const wy = Math.min(14.5, Math.max(0.5, cy + dirY * outerTether));
        return done("wait_cc_kite", {
          intent: "Kite",
          target_id: null,
          waypoint: { x: wx, y: wy },
          chase: null,
          cast: null,
        });
      }
      if (dC > outerTether + 0.5) {
        const wx = Math.min(23.5, Math.max(0.5, cx + (dx / dC) * outerTether));
        const wy = Math.min(14.5, Math.max(0.5, cy + (dy / dC) * outerTether));
        return done("wait_cc_approach", {
          intent: "Approach",
          target_id: null,
          waypoint: { x: wx, y: wy },
          chase: null,
          cast: null,
        });
      }
      return done("wait_cc_idle", { intent: "Idle", target_id: null, waypoint: null, chase: null, cast: null });
    }
  }

  // Outside a Fight Call:
  // - Hunt / engage commit: still chase & hold_dist (chase-stop suite is 1v1).
  // - Lab-parked slots stay Idle. Live units with an in-range foe take the first
  //   AA from stand; otherwise fall through to Positioning / kite. Far-away
  //   planner walks are handled above when !nearEnemy.
  if (opts.fightIds.length === 0 && !opts.peeling) {
    const huntOrEngage = opts.tactic === "hunt" || effectiveCommit === "engage";
    if (!huntOrEngage && !respondThreat) {
      if (isLabParked(u)) {
        return done("outside_fight_lab_idle", { intent: "Idle", target_id: null, waypoint: null, chase: null, cast: runCast(false, null) });
      }
      if (!u.ai_first_auto_done) {
        const aa = state.units.find(
          (e) =>
            e.alive &&
            e.team !== u.team &&
            !isBanished(e.status) &&
            !smokeBlocks(state, u, e) &&
            dist(u.x, u.y, e.x, e.y) <= u.stats.range,
        );
        if (aa) {
          return done("outside_fight_first_auto", {
            intent: "Engage",
            target_id: aa.id,
            waypoint: null,
            chase: null,
            cast: runCast(false, aa.id),
          });
        }
        return done("outside_fight_idle", { intent: "Idle", target_id: null, waypoint: null, chase: null, cast: runCast(false, null) });
      }
    }
  }

  const enemies = state.units.filter(
    (e) => e.alive && e.team !== u.team && !isBanished(e.status) && !smokeBlocks(state, u, e) && opts.fightIds.includes(e.id),
  );
  const allEnemies = state.units.filter((e) => e.alive && e.team !== u.team && !isBanished(e.status) && !smokeBlocks(state, u, e));
  let basePool = enemies.length > 0 && (isParticipant || !split) ? enemies : allEnemies;
  // A recent attacker may be outside the formal Fight Call (e.g. a lone unit
  // being collapsed on). Keep it in the candidate pool while under fire.
  if (threat && !basePool.some((e) => e.id === threat.id)) basePool = [...basePool, threat];
  // Q6: after a chase stop, re-target away from the leashed target (and recent
  // leash-stopped targets). Fall back to the full pool if nothing else is legal.
  // Under fire, ignore the old leash/skip state and acquire the attacker.
  const nowT = state.t;
  const liveSkip = (opts.leashSkip ?? opts.chase?.leash_skip ?? []).filter((s) => s.until > nowT + 1e-9);
  const leashSkip = new Set<UnitId>(liveSkip.map((s) => s.id));
  const leashActive = !!opts.chase?.leashed && !respondThreat;
  if (leashActive && opts.chase) leashSkip.add(opts.chase.target_id);
  const pickable = (e: UnitState): boolean =>
    e.alive && !isBanished(e.status) && !inOwnSanctuary(e.team, e.x, e.y, opts.c);
  let pool = basePool;
  let stayLeashedId: UnitId | null = null;
  if (leashActive && opts.chase) {
    // Q6: switch only to another legal target that is not recently leash-skipped.
    // If none exists, hold Idle on the leashed target (no ping-pong between
    // skipped targets; the chase-stop contract keeps the old stop semantics).
    const alternatives = basePool.filter((e) => !leashSkip.has(e.id) && pickable(e));
    if (alternatives.length === 0) stayLeashedId = opts.chase.target_id;
    else pool = alternatives;
  } else if (!respondThreat && leashSkip.size > 0) {
    // The skip only bars chasing: a skipped enemy that is in attack range stays a valid target.
    const filtered = basePool.filter(
      (e) => (!leashSkip.has(e.id) || dist(u.x, u.y, e.x, e.y) <= u.stats.range) && pickable(e),
    );
    pool = filtered.length > 0 ? filtered : basePool;
  }
  // A unit already in range has no chase; without its last target it would re-pick from scratch every tick.
  const currentId = opts.chase?.target_id ?? u.ai_target_id ?? null;
  const currentTargetForPick = respondThreat
    ? threat!.id
    : currentId && !leashSkip.has(currentId)
      ? currentId
      : null;

  // R #4 Teamwork: follow focus via call_score vs local_score threshold (not a hard ≥50 stick).
  // Focus dead / illegal → pickUnitTarget falls through to local best.
  const pickedTargetId = pickUnitTarget(u, pool, {
      c: opts.c,
      focusId: opts.focusId,
      peeling: false,
      peelDiverId: null,
      tactic: opts.tactic,
      currentTarget: currentTargetForPick,
      zoneCenter: opts.c.ZONE_CENTER,
      zoneR: opts.c.ZONE_RADIUS,
      all: state.units,
      intentTarget: opts.intentTarget,
      coachFocusSlot: opts.coachFocusSlot,
      teamwork: u.attrs.teamwork,
      commitDisengage: opts.commit === "disengage",
      tf: state.config?.teamfight,
      points:
        state.config?.objectives?.mode === "points"
          ? state.objectives?.filter((p) => p.locked_until == null || state.t >= p.locked_until - 1e-9)
          : undefined,
      focusConvergence: activeBlueprint(state, u.team)?.focus_convergence,
      slotOrder: activeSlotOrder(state, u),
      ...(opts.onTargetScores ? { onScores: opts.onTargetScores } : {}),
      ...(opts.aiRandom ? { aiRandom: opts.aiRandom } : {}),
    });
  const targetId =
    stayLeashedId ??
    pickedTargetId ??
    (respondThreat ? threat!.id : null);

  // Q5: evaluate casts against the movement target chosen above (perception gate
  // preserved inside buildCtx). combo_target stays an explicit override.
  const cast = runCast(false, targetId);

  if (!targetId) {
    return done("no_target", { intent: "Idle", target_id: null, waypoint: null, chase: null, cast });
  }
  if (stayLeashedId) {
    const held = state.units.find((x) => x.id === stayLeashedId)!;
    const heldD = dist(u.x, u.y, held.x, held.y);
    // Q6/follow-up: a leashed unit whose held target is in its attack range
    // should be fighting (Engage), not parked in Idle while it can attack.
    if (heldD <= u.stats.range + 0.3) {
      return done("chase_leashed_engage", {
        intent: "Engage",
        target_id: stayLeashedId,
        waypoint: null,
        chase: opts.chase,
        cast,
      });
    }
    return done("chase_leashed", {
      intent: "Idle",
      target_id: stayLeashedId,
      waypoint: null,
      chase: opts.chase,
      cast,
    });
  }

  const target = state.units.find((x) => x.id === targetId)!;
  const d = dist(u.x, u.y, target.x, target.y);
  const hd = holdDist(u.stats.range, u.attrs.positioning);
  const ttk = estTtk(u, target, state.units, { ...opts.intentTarget, [u.id]: targetId });

  // Preserve chase origin across in-range Engage ticks so the 10-tile leash is
  // measured from the first Chase begin, not reset every time we briefly catch up.
  // Under fire, clear any old chase/leash and engage the attacker fresh.
  let chase = respondThreat ? null : opts.chase;
  // Q6: once leashed, clear the old chase and keep targeting (the pool above
  // excluded the leashed target when an alternative exists). If no other legal
  // target exists, the unit still holds Idle on the leashed target as before.
  if (chase?.leashed) {
    if (chase.target_id === targetId || !targetId) {
      return done("chase_leashed", { intent: "Idle", target_id: targetId, waypoint: null, chase, cast });
    }
    chase = null;
  }
  // Open chase tracking only inside FIGHT_RADIUS (or an active fight). Far Hunt
  // walk-ins use Approach without the §9.4 ttk leash — otherwise est_ttk > 2
  // would Idle before the unit ever moves (R #4 far-body acquisition).
  const inChaseBand = d <= opts.c.FIGHT_RADIUS || opts.fightIds.length > 0;
  if (!chase || chase.target_id !== targetId || chase.leashed) {
    if (effectiveCommit === "engage" && d > u.stats.range && inChaseBand) {
      chase = {
        target_id: targetId,
        start_x: u.x,
        start_y: u.y,
        start_t: state.t,
      };
    } else if (!chase || chase.target_id !== targetId) {
      chase = inChaseBand ? chase : null;
      if (!inChaseBand) chase = null;
    }
  }

  if (chase && chase.target_id === targetId) {
    // TTK stop only after chase has begun (suite: begin, then stop within 1 s).
    // No multi-tick grace — tip's ticks>=5 / 0.5 s delay was test-tuned (remove).
    const continuing =
      !!opts.chase && opts.chase.target_id === targetId && !opts.chase.leashed;
    const stop = chaseShouldStop(u, target, chase, opts.c, ttk, false, chaseRelax(state, u, target));
    if (stop.stop && (stop.reason !== "ttk" || continuing) && !respondThreat) {
      const skipped = [...liveSkip.filter((s) => s.id !== targetId), { id: targetId, until: state.t + LEASH_SKIP_S }];
      const stopped = {
        target_id: targetId,
        start_x: chase.start_x,
        start_y: chase.start_y,
        start_t: chase.start_t,
        leashed: true,
        leash_skip: skipped,
      };
      // Note: the stop still returns Idle for this tick (pinned chase-stop
      // suite: begin chase, then stop within 1 s). Next tick the leashed state
      // re-targets away from this enemy instead of idling on it.
      return done("chase_stop", { intent: "Idle", target_id: targetId, waypoint: null, chase: stopped, cast });
    }
  }

  const hold = rangedHoldWaypoint(state, u, target, effectiveCommit === "engage");
  if (hold) {
    return done("ranged_hold", { intent: d > u.stats.range ? "Approach" : "Kite", target_id: targetId, waypoint: hold, chase, cast });
  }

  if (effectiveCommit === "engage" && d > u.stats.range) {
    if (chase) {
      return done("engage_chase", {
        intent: "Chase",
        target_id: targetId,
        waypoint: { x: target.x, y: target.y },
        chase,
        cast,
      });
    }
    // Hunt / engage acquisition outside the chase band — walk in (reach never 0).
    return done("engage_approach", {
      intent: "Approach",
      target_id: targetId,
      waypoint: { x: target.x, y: target.y },
      chase: null,
      cast,
    });
  }

  const slack = kiteSlackTiles(effExecution(u.attrs, u.mastery, opts.c));
  const keepChase = chase && chase.target_id === targetId ? chase : null;
  const ringWaypoint = (): { x: number; y: number } => {
    let dx = u.x - target.x;
    let dy = u.y - target.y;
    let len = Math.sqrt(dx * dx + dy * dy) || 1;
    // Radius is the Positioning hold_dist (plus a small melee buffer). Do not
    // fold in current d — that erased the Positioning-20 vs 90 gap.
    const radius = hd + (target.stats.range <= 2 ? Math.min(0.8, slack * 0.5 + 0.3) : 0);
    const clampCell = (px: number, py: number) => {
      let x = px;
      let y = py;
      if (u.team === "blue" && x < 2.2) x = 2.2;
      if (u.team === "red" && x > 21.8) x = 21.8;
      if (y < 0.5) y = 0.5;
      if (y > 14.5) y = 14.5;
      return { x, y };
    };
    const base = clampCell(target.x + (dx / len) * radius, target.y + (dy / len) * radius);
    if (state.config?.teamfight?.position_cells !== true) return base;
    // S5 candidate-cell hold: score a few cells on the Positioning ring by
    // threat (enemy attack reach) and reach, instead of always the current
    // radial bearing. The current bearing is kept on ties (stability), so
    // movement only changes when another cell is materially safer.
    const dirs: ReadonlyArray<[number, number]> = [
      [1, 0],
      [0.70710678, 0.70710678],
      [0, 1],
      [-0.70710678, 0.70710678],
      [-1, 0],
      [-0.70710678, -0.70710678],
      [0, -1],
      [0.70710678, -0.70710678],
    ];
    const candidates: Array<{ x: number; y: number }> = [base];
    for (const [ox, oy] of dirs) {
      const cell = clampCell(target.x + ox * radius, target.y + oy * radius);
      if (Math.hypot(cell.x - base.x, cell.y - base.y) < 0.05) continue;
      if (hitsPillar(cell.x, cell.y, opts.c, opts.c.BODY_RADIUS)) continue;
      if (cell.x === base.x && cell.y === base.y) continue;
      candidates.push(cell);
    }
    if (candidates.length === 1) return base;
    const cellScore = (cell: { x: number; y: number }, isBase: boolean): number => {
      let threat = 0;
      for (const e of state.units) {
        if (!e.alive || e.team === u.team || isBanished(e.status) || e.is_decoy) continue;
        if (inOwnSanctuary(e.team, e.x, e.y, opts.c)) continue;
        if (smokeBlocks(state, u, e)) continue;
        const de = dist(cell.x, cell.y, e.x, e.y);
        const reach = e.stats.range + 0.4;
        if (de <= reach) threat += 2 + (e.stats.range <= 2 ? 1 : 0) + 1 / (de + 0.5);
        else threat += 0.35 / Math.max(0.5, de - reach);
      }
      // Stability: prefer the current bearing and cells close to where we are.
      const stability = (isBase ? -0.25 : 0) + 0.02 * dist(u.x, u.y, cell.x, cell.y);
      return threat + stability;
    };
    let best = base;
    let bestScore = cellScore(base, true);
    for (let i = 1; i < candidates.length; i++) {
      const cell = candidates[i]!;
      const s = cellScore(cell, false);
      if (s < bestScore - 1e-9) {
        best = cell;
        bestScore = s;
      }
    }
    return best;
  };

  const alliesInFight = opts.fightIds.filter((id) => {
    const a = state.units.find((x) => x.id === id);
    return a && a.team === u.team;
  }).length;
  // Hold + melee in a team fight (≥2 allies in fightIds): close into AA range.
  // Approach (not Chase) so the §9.4 ttk leash cannot Idle them at the ring
  // (S4/S5 even-Hold melee idling). Do NOT Approach in 1v1 / no-fight — that
  // collapses Positioning hold_dist on a kiting backliner (§8.4 L1025).
  if (effectiveCommit === "hold" && alliesInFight >= 2 && u.stats.range <= 2) {
    if (d <= u.stats.range + 0.3) {
      return done("hold_melee_engage", { intent: "Engage", target_id: targetId, waypoint: null, chase: keepChase, cast });
    }
    return done("hold_melee_approach", {
      intent: "Approach",
      target_id: targetId,
      waypoint: { x: target.x, y: target.y },
      chase: keepChase,
      cast,
    });
  }

  // Backliners always seek the Positioning hold_dist ring (§8.4 L1025).
  if (u.stats.range > 2) {
    if (d < hd - 0.05 || (target.stats.range <= 2 && d < hd + 0.35)) {
      return done("backline_kite_close", {
        intent: "Kite",
        target_id: targetId,
        waypoint: ringWaypoint(),
        chase: keepChase,
        cast,
      });
    }
    if (d > hd + Math.max(0.25, slack * 0.5)) {
      return done("backline_kite_far", {
        intent: effectiveCommit === "engage" ? "Approach" : "Kite",
        target_id: targetId,
        waypoint: ringWaypoint(),
        chase: keepChase,
        cast,
      });
    }
    return done("backline_engage", { intent: "Engage", target_id: targetId, waypoint: null, chase: keepChase, cast });
  }

  // Melee under Hold outside a team fight: AA if in range. If the target can
  // hit us from here but we cannot hit back, close instead of standing and
  // taking free damage; only hold the cell when both are out of reach.
  if (effectiveCommit === "hold" && u.stats.range <= 2) {
    if (d <= u.stats.range + 0.3) {
      return done("melee_hold_inrange", { intent: "Engage", target_id: targetId, waypoint: null, chase: keepChase, cast });
    }
    if (d <= target.stats.range + 0.3) {
      let wp = { x: target.x, y: target.y };
      if (state.config?.teamfight?.position_cells === true) {
        // S5 approach cell: pick a reachable cell around the target that stays
        // out of other enemies' reach instead of walking onto the target point.
        const r = Math.max(0.8, u.stats.range - 0.25);
        const dirs: ReadonlyArray<[number, number]> = [
          [1, 0], [0.70710678, 0.70710678], [0, 1], [-0.70710678, 0.70710678],
          [-1, 0], [-0.70710678, -0.70710678], [0, -1], [0.70710678, -0.70710678],
        ];
        let bestScore = Infinity;
        for (const [ox, oy] of dirs) {
          const cx = Math.min(23.5, Math.max(0.5, target.x + ox * r));
          const cy = Math.min(14.5, Math.max(0.5, target.y + oy * r));
          if (hitsPillar(cx, cy, opts.c, opts.c.BODY_RADIUS)) continue;
          let threat = 0;
          for (const e of state.units) {
            if (!e.alive || e.team === u.team || e.id === target.id || isBanished(e.status) || e.is_decoy) continue;
            if (inOwnSanctuary(e.team, e.x, e.y, opts.c)) continue;
            const de = dist(cx, cy, e.x, e.y);
            if (de <= e.stats.range + 0.4) threat += 2;
            else threat += 0.3 / Math.max(0.5, de - e.stats.range);
          }
          const score = threat + 0.03 * dist(u.x, u.y, cx, cy);
          if (score < bestScore - 1e-9) {
            bestScore = score;
            wp = { x: cx, y: cy };
          }
        }
      }
      return done("melee_hold_close_threat", {
        intent: "Approach",
        target_id: targetId,
        waypoint: wp,
        chase: keepChase,
        cast,
      });
    }
    if (respondThreat) {
      return done("melee_hold_close_threat", {
        intent: "Approach",
        target_id: threat!.id,
        waypoint: { x: threat!.x, y: threat!.y },
        chase: keepChase,
        cast,
      });
    }
    return done("melee_hold_idle", { intent: "Idle", target_id: targetId, waypoint: null, chase: keepChase, cast });
  }

  if (d > hd + 0.3) {
    return done("melee_kite", {
      intent: effectiveCommit === "engage" ? "Approach" : "Kite",
      target_id: targetId,
      waypoint: { x: target.x, y: target.y },
      chase: keepChase,
      cast,
    });
  }

  return done("final_engage", { intent: "Engage", target_id: targetId, waypoint: null, chase: keepChase, cast });
}

/**
 * §9.4.1 casts. A test `table` keeps the old Q→W→R stub. Production uses
 * CAST_POLICIES, including the Kerrig / Huntress mark gate.
 */
function chooseExecutionCast(
  state: MatchState,
  u: UnitState,
  opts: {
    c: Constants;
    focusId: UnitId | null;
    peelDiverId?: UnitId | null;
    comboStyle?: "auto" | "hold_R";
    commit?: CommitKind;
    aTrue?: number;
    fightIds?: UnitId[];
    tactic?: "hold_the_pit" | "hunt" | "starve";
    intentTarget?: Partial<Record<UnitId, UnitId | null>>;
    peeling?: boolean;
    chase?: ChaseState | null;
    castPolicyTable?: Readonly<Record<string, KitCastPolicy>>;
    seenAt?: Partial<Record<string, number>>;
    ignorePerception?: boolean;
    castMemory?: CastMemory;
    /** Blueprint `wait_cc`: hold flankers/aggro backline on outer tether until enemy CC/R or timeout. */
    waitCcHold?: boolean;
    /** Blueprint condition-based ultimate context (opt-in via MatchConfig.strategy). */
    ultContext?: BlueprintUltContext;
  },
  p1Only = false,
  trace?: CastTrace,
  brainTargetId?: UnitId | null,
): CastProposal | null {
  if (!castGatesClear(u, opts.c)) {
    if (trace) trace.reason = "gates";
    return null;
  }
  const p = evaluateCastPolicy(state, u, {
    c: opts.c,
    focusId: opts.focusId,
    peelDiverId: opts.peelDiverId ?? null,
    commit: opts.commit,
    table: opts.castPolicyTable,
    aTrue: opts.aTrue,
    tactic: opts.tactic,
    fightIds: opts.fightIds,
    intentTarget: opts.intentTarget,
    comboStyle: opts.comboStyle,
    seenAt: opts.seenAt,
    ignorePerception: opts.ignorePerception,
    memory: opts.castMemory,
    peeling: opts.peeling,
    currentTarget: opts.chase?.target_id ?? null,
    p1Only,
    ...(brainTargetId !== undefined ? { brainTargetId } : {}),
    ...(trace ? { trace } : {}),
  });
  if (!p) {
    if (trace && trace.reason === null) trace.reason = "no_proposal";
    return null;
  }
  const gate = blueprintUltGate(
    state,
    u,
    p,
    opts.ultContext ?? {
      c: opts.c,
      fightStartT: null,
      aTrue: opts.aTrue,
      fightIds: opts.fightIds,
    },
  );
  if (!gate.allow) {
    if (trace) trace.reason = "ult_gate";
    return null;
  }
  if (gate.bypassUltWorthIt) {
    if (trace) trace.reason = null;
    return p;
  }
  const worth = ultWorthIt(state, u, p);
  if (!worth) {
    if (trace) trace.reason = "ult_worth_it";
    return null;
  }
  if (trace) trace.reason = null;
  return p;
}
