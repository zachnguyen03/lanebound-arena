/**
 * Deep in-game strategy runtime (opt-in via MatchConfig.strategy).
 * Absent = zero effect on S0–S6 digests and existing tests.
 *
 * Implements:
 * 1. Four tactical doctrines with mechanical tradeoffs + rock-paper-scissors counterplay:
 *      hold_the_pit (Pit Fortress) > hunt (Skirmish Hunt) > starve (Map Starve) > hold_the_pit
 *      siege (Siege & Scale): neutral vs triangle, high comp-synergy ceiling.
 * 2. Draft-to-doctrine comp synergy (0–100 fit score from champion classes).
 * 3. Per-role map duties (north / centre / south / roam / auto) wired into planner.ts.
 * 4. Conditional auto-pivot rules (behind / ahead / after_t / enemy_majority / close_late).
 * 5. Live mid-game coaching orders (pivots & timed tactical shouts with tradeoffs),
 *    deterministically replayed from MatchConfig.strategy.live_orders.
 */
import { CHAMPIONS } from "../data/champions/defs.js";
import type { MatchState, Slot, Tactics, Team, UnitId, UnitState } from "./types.js";
import type { TacticPreset } from "./ai/planner.js";

export type Doctrine = "hold_the_pit" | "hunt" | "starve" | "siege";
export type RoleDuty = "auto" | "north" | "centre" | "south" | "roam";
export type ShoutId = "all_in_pit" | "dive_carry" | "split_bleed" | "fortify_peel";

export type SpacingPolicy = "tight" | "balanced" | "wide";

export type FightPosture = "engage" | "front_to_back" | "kite_back";

export type EngagePatience = "instant" | "wait_cc" | "counter_engage";

export type PeelPriority = "none" | "carry_only" | "full";

export type FocusConvergence = "loose" | "standard" | "hard";

export type SlotPositionPolicy =
  | "auto"
  | "frontline"
  | "flank_north"
  | "flank_south"
  | "backline_safe"
  | "backline_aggro"
  | "bodyguard";

export type SlotTargetPolicy =
  | "auto"
  | "team_focus"
  | "nearest_safe"
  | "priority_slot"
  | "lowest_hp"
  | "cc_target"
  | "peel_carry";

export type SlotUltPolicy =
  | "auto"
  | "open_fight"
  | "follow_cc"
  | "sync_ally"
  | "stagger"
  | "peel_save"
  | "execute";

export interface SlotOrder {
  /** Out-of-fight macro lane/point duty (unifies existing SideStrategy.duties). */
  map_duty?: RoleDuty;
  /** Relative fight geometry role. */
  position?: SlotPositionPolicy;
  /** Used when position === "bodyguard" (defaults to "adc"). */
  bodyguard_slot?: Slot;
  /** Soft target-selection profile in sim/ai/target.ts. */
  target?: SlotTargetPolicy;
  /** Used when target === "priority_slot". */
  priority_slot?: Slot;
  /** Conditional R-cast policy in sim/ai/cast_policy.ts + round3.ts. */
  ult?: SlotUltPolicy;
  /** Used when ult === "sync_ally". */
  sync_slot?: Slot;
}

export interface TeamfightBlueprint {
  /** Team-wide separation & AoE spread. */
  spacing?: SpacingPolicy;
  /** Frontline/backline advance vs. hold vs. kite behavior. */
  posture?: FightPosture;
  /** Whether carries/flankers wait for enemy CC/R before stepping in. */
  engage_patience?: EngagePatience;
  /** Team-wide auto-peel aggressiveness (supersedes boolean protect_the_carry). */
  peel_priority?: PeelPriority;
  /** How tightly the team converges on one target vs. spreading damage. */
  focus_convergence?: FocusConvergence;
  /** Optional per-slot micro overrides (unspecified fields inherit doctrine + class default). */
  slots?: Partial<Record<Slot, SlotOrder>>;
}

export interface ResolvedSlotOrder {
  map_duty: RoleDuty;
  position: SlotPositionPolicy;
  bodyguard_slot: Slot;
  target: SlotTargetPolicy;
  priority_slot: Slot | null;
  ult: SlotUltPolicy;
  sync_slot: Slot | null;
}

export interface ResolvedBlueprint {
  spacing: SpacingPolicy;
  posture: FightPosture;
  engage_patience: EngagePatience;
  peel_priority: PeelPriority;
  focus_convergence: FocusConvergence;
  slots: Record<Slot, ResolvedSlotOrder>;
}

export type StrategyCondition =
  | { on: "behind"; x: number }
  | { on: "ahead"; x: number }
  | { on: "after_t"; t: number }
  | { on: "enemy_majority" }
  | { on: "close_late"; t: number; x: number };

export interface StrategyAction {
  doctrine?: Doctrine;
  aggression?: -1 | 0 | 1;
  focus?: "auto" | Slot;
  protect_the_carry?: boolean;
  combo_style?: "auto" | "hold_R";
  duties?: Partial<Record<Slot, RoleDuty>>;
  blueprint?: Partial<TeamfightBlueprint>;
}

export interface StrategyRule {
  id: string;
  label?: string;
  when: StrategyCondition;
  then: StrategyAction;
}

export interface SideStrategy {
  doctrine: Doctrine;
  aggression?: -1 | 0 | 1;
  focus?: "auto" | Slot;
  protect_the_carry?: boolean;
  combo_style?: "auto" | "hold_R";
  duties?: Partial<Record<Slot, RoleDuty>>;
  blueprint?: TeamfightBlueprint;
  rules?: StrategyRule[];
  /** AI-only mid-game adaptation (coach rating 1–20). */
  ai_react?: { rating: number };
}

export type LiveOrder =
  | { tick: number; team: Team; kind: "pivot"; patch: StrategyAction }
  | { tick: number; team: Team; kind: "shout"; shout: ShoutId; focus?: Slot };

export interface StrategyConfig {
  blue: SideStrategy;
  red: SideStrategy;
  live_orders?: LiveOrder[];
}

export interface StrategyUnitMods {
  dmg: number;
  taken: number;
  ms: number;
  cd: number;
  vs_slot?: Partial<Record<Slot, number>>;
}

export interface StrategyTeamMods {
  cap: number;
  contest: boolean;
  focus_mult: number;
}

export interface ActiveShout {
  id: ShoutId;
  until: number;
  focus?: Slot;
}

export interface TeamStrategyState {
  doctrine: Doctrine;
  aggression: -1 | 0 | 1;
  focus: "auto" | Slot;
  protect_the_carry: boolean;
  /** Tracks explicit SideStrategy / StrategyAction protect_the_carry for legacy resolution. */
  protect_the_carry_override?: boolean;
  combo_style: "auto" | "hold_R";
  duties: Partial<Record<Slot, RoleDuty>>;
  blueprint: ResolvedBlueprint;
  blueprint_overrides: TeamfightBlueprint;
  comp_fit: number;
  counter_state: "counter" | "countered" | "neutral";
  active_shout: ActiveShout | null;
  last_shout_t: number;
  shouts_used: number;
  fired_rules: Set<string>;
  ai_pivots_used: number;
}

export interface StrategyRuntime {
  sides: Record<Team, TeamStrategyState>;
  team: Record<Team, StrategyTeamMods>;
  applied_orders: number;
  next_rule_t: number;
  next_ai_t: number;
}

export const SHOUT_DURATION_S = 20;
export const SHOUT_COOLDOWN_S = 40;
export const SHOUT_MAX_USES = 4;

/** Which doctrine counters which: key beats value. */
export const DOCTRINE_COUNTERS: Partial<Record<Doctrine, Doctrine>> = {
  hold_the_pit: "hunt",
  hunt: "starve",
  starve: "hold_the_pit",
};

/** Class synergy weights per doctrine (summed across 5 champions, clamped 0..100). */
export const DOCTRINE_CLASS_FIT: Record<Doctrine, Record<string, number>> = {
  hold_the_pit: { Tank: 28, Fighter: 22, Enchanter: 16, Mage: 10, Marksman: 10, Assassin: 4 },
  hunt: { Assassin: 28, Fighter: 24, Mage: 12, Marksman: 10, Tank: 6, Enchanter: 4 },
  starve: { Fighter: 26, Assassin: 22, Marksman: 20, Mage: 12, Tank: 8, Enchanter: 6 },
  siege: { Mage: 26, Marksman: 26, Enchanter: 24, Tank: 10, Fighter: 6, Assassin: 4 },
};

const ALL_SLOTS: readonly Slot[] = ["top", "jungle", "mid", "adc", "support"];

function slotOrder(
  position: SlotPositionPolicy,
  target: SlotTargetPolicy,
  ult: SlotUltPolicy,
  extra?: Partial<Pick<ResolvedSlotOrder, "map_duty" | "bodyguard_slot" | "priority_slot" | "sync_slot">>,
): ResolvedSlotOrder {
  return {
    map_duty: extra?.map_duty ?? "auto",
    position,
    bodyguard_slot: extra?.bodyguard_slot ?? "adc",
    target,
    priority_slot: extra?.priority_slot ?? null,
    ult,
    sync_slot: extra?.sync_slot ?? null,
  };
}

/** Zero-click default teamfight blueprints for each doctrine (Spec §5). */
export const DOCTRINE_DEFAULT_BLUEPRINTS: Record<Doctrine, ResolvedBlueprint> = {
  hold_the_pit: {
    spacing: "tight",
    posture: "front_to_back",
    engage_patience: "counter_engage",
    peel_priority: "full",
    focus_convergence: "standard",
    slots: {
      top: slotOrder("frontline", "nearest_safe", "open_fight"),
      jungle: slotOrder("frontline", "cc_target", "follow_cc"),
      mid: slotOrder("backline_safe", "cc_target", "follow_cc"),
      adc: slotOrder("backline_safe", "nearest_safe", "execute"),
      support: slotOrder("bodyguard", "peel_carry", "peel_save", { bodyguard_slot: "adc" }),
    },
  },
  hunt: {
    spacing: "balanced",
    posture: "engage",
    engage_patience: "instant",
    peel_priority: "none",
    focus_convergence: "hard",
    slots: {
      top: slotOrder("flank_north", "priority_slot", "open_fight", { priority_slot: "adc" }),
      jungle: slotOrder("flank_south", "priority_slot", "sync_ally", { priority_slot: "adc", sync_slot: "top" }),
      mid: slotOrder("backline_aggro", "team_focus", "stagger"),
      adc: slotOrder("backline_aggro", "lowest_hp", "execute"),
      support: slotOrder("frontline", "team_focus", "open_fight"),
    },
  },
  siege: {
    spacing: "wide",
    posture: "kite_back",
    engage_patience: "wait_cc",
    peel_priority: "carry_only",
    focus_convergence: "loose",
    slots: {
      top: slotOrder("frontline", "peel_carry", "peel_save"),
      jungle: slotOrder("bodyguard", "peel_carry", "peel_save", { bodyguard_slot: "adc" }),
      mid: slotOrder("backline_safe", "nearest_safe", "stagger"),
      adc: slotOrder("backline_safe", "nearest_safe", "execute"),
      support: slotOrder("bodyguard", "peel_carry", "peel_save", { bodyguard_slot: "adc" }),
    },
  },
  // Starve wins on points: it must stand on them, so no kite_back (that posture gives up ground).
  starve: {
    spacing: "balanced",
    posture: "front_to_back",
    engage_patience: "wait_cc",
    peel_priority: "carry_only",
    focus_convergence: "standard",
    slots: {
      top: slotOrder("frontline", "lowest_hp", "auto"),
      jungle: slotOrder("flank_north", "lowest_hp", "execute"),
      mid: slotOrder("backline_safe", "team_focus", "execute"),
      adc: slotOrder("backline_safe", "nearest_safe", "auto"),
      support: slotOrder("bodyguard", "peel_carry", "peel_save", { bodyguard_slot: "adc" }),
    },
  },
};

/** Resolve a doctrine's default blueprint merged with user overrides and legacy fields. */
export function resolveBlueprint(
  doctrine: Doctrine,
  overrides?: TeamfightBlueprint,
  legacy?: { duties?: Partial<Record<Slot, RoleDuty>>; protect_the_carry?: boolean },
): ResolvedBlueprint {
  const base = DOCTRINE_DEFAULT_BLUEPRINTS[doctrine] ?? DOCTRINE_DEFAULT_BLUEPRINTS.hold_the_pit;
  const legacyPeel: PeelPriority | undefined =
    legacy?.protect_the_carry === undefined
      ? undefined
      : legacy.protect_the_carry
        ? "carry_only"
        : "none";

  const slots = {} as Record<Slot, ResolvedSlotOrder>;
  for (const slot of ALL_SLOTS) {
    const b = base.slots[slot];
    const o = overrides?.slots?.[slot];
    const legacyDuty = legacy?.duties?.[slot];
    slots[slot] = {
      map_duty: o?.map_duty ?? legacyDuty ?? b.map_duty,
      position: o?.position ?? b.position,
      bodyguard_slot: o?.bodyguard_slot ?? b.bodyguard_slot,
      target: o?.target ?? b.target,
      priority_slot: o?.priority_slot !== undefined ? o.priority_slot : b.priority_slot,
      ult: o?.ult ?? b.ult,
      sync_slot: o?.sync_slot !== undefined ? o.sync_slot : b.sync_slot,
    };
  }

  return {
    spacing: overrides?.spacing ?? base.spacing,
    posture: overrides?.posture ?? base.posture,
    engage_patience: overrides?.engage_patience ?? base.engage_patience,
    peel_priority: overrides?.peel_priority ?? legacyPeel ?? base.peel_priority,
    focus_convergence: overrides?.focus_convergence ?? base.focus_convergence,
    slots,
  };
}

/** Active resolved blueprint for a team, or null when MatchConfig.strategy is absent. */
export function activeBlueprint(state: MatchState, team: Team): ResolvedBlueprint | null {
  return state.strategy ? state.strategy.sides[team].blueprint : null;
}

/** Active resolved slot order for a unit, or null when MatchConfig.strategy is absent. */
export function activeSlotOrder(state: MatchState, u: UnitState): ResolvedSlotOrder | null {
  if (!state.strategy || !u.slot) return null;
  return state.strategy.sides[u.team].blueprint.slots[u.slot] ?? null;
}

function cloneBlueprintOverrides(bp?: TeamfightBlueprint): TeamfightBlueprint {
  if (!bp) return {};
  const out: TeamfightBlueprint = { ...bp };
  if (bp.slots) {
    const slots: Partial<Record<Slot, SlotOrder>> = {};
    for (const slot of ALL_SLOTS) {
      if (bp.slots[slot]) slots[slot] = { ...bp.slots[slot] };
    }
    out.slots = slots;
  }
  return out;
}

function mergeBlueprintOverrides(base: TeamfightBlueprint, patch: Partial<TeamfightBlueprint>): TeamfightBlueprint {
  const out: TeamfightBlueprint = { ...base, ...patch };
  if (base.slots || patch.slots) {
    const slots: Partial<Record<Slot, SlotOrder>> = {};
    for (const slot of ALL_SLOTS) {
      const b = base.slots?.[slot];
      const p = patch.slots?.[slot];
      if (b || p) slots[slot] = { ...(b ?? {}), ...(p ?? {}) };
    }
    out.slots = slots;
  }
  return out;
}

/** Compute 0..100 comp fit score for a list of champion IDs under a doctrine. */
export function compFitScore(picks: string[], doctrine: Doctrine): number {
  const weights = DOCTRINE_CLASS_FIT[doctrine];
  if (!weights || picks.length === 0) return 70;
  let sum = 0;
  let n = 0;
  for (const id of picks) {
    if (!id) continue;
    const cls = CHAMPIONS[id]?.class;
    sum += (cls && weights[cls]) ?? 14;
    n += 1;
  }
  if (n === 0) return 70;
  const scaled = (sum / n) * 5;
  return Math.max(0, Math.min(100, Math.round(scaled)));
}

/** Map a doctrine to the underlying planner TacticPreset. */
export function doctrineToPreset(d: Doctrine): TacticPreset {
  return d === "siege" ? "hold_the_pit" : d;
}

/** Check counter relationship: does `mine` counter `theirs`? */
export function counterRelation(mine: Doctrine, theirs: Doctrine): "counter" | "countered" | "neutral" {
  if (DOCTRINE_COUNTERS[mine] === theirs) return "counter";
  if (DOCTRINE_COUNTERS[theirs] === mine) return "countered";
  return "neutral";
}

/** Best counter doctrine against `theirs` (or best comp-fit doctrine if neutral). */
export function counterDoctrineFor(theirs: Doctrine): Doctrine | null {
  for (const [k, v] of Object.entries(DOCTRINE_COUNTERS) as Array<[Doctrine, Doctrine]>) {
    if (v === theirs) return k;
  }
  return null;
}

function defaultTeamMods(): StrategyTeamMods {
  return { cap: 1, contest: false, focus_mult: 1.25 };
}

function initSide(sideCfg: SideStrategy, baseTactics: Tactics, picks: string[]): TeamStrategyState {
  const doctrine = sideCfg.doctrine ?? (baseTactics.preset as Doctrine) ?? "hold_the_pit";
  const duties = { ...(sideCfg.duties ?? {}) };
  const blueprint_overrides = cloneBlueprintOverrides(sideCfg.blueprint);
  const protect_the_carry_override = sideCfg.protect_the_carry;
  return {
    doctrine,
    aggression: sideCfg.aggression ?? baseTactics.aggression ?? 0,
    focus: sideCfg.focus ?? baseTactics.focus ?? "auto",
    protect_the_carry: sideCfg.protect_the_carry ?? baseTactics.protect_the_carry ?? true,
    ...(protect_the_carry_override !== undefined ? { protect_the_carry_override } : {}),
    combo_style: sideCfg.combo_style ?? baseTactics.combo_style ?? (doctrine === "siege" ? "hold_R" : "auto"),
    duties,
    blueprint: resolveBlueprint(doctrine, blueprint_overrides, {
      duties,
      protect_the_carry: protect_the_carry_override,
    }),
    blueprint_overrides,
    comp_fit: compFitScore(picks, doctrine),
    counter_state: "neutral",
    active_shout: null,
    last_shout_t: -Infinity,
    shouts_used: 0,
    fired_rules: new Set(),
    ai_pivots_used: 0,
  };
}

export function createStrategyRuntime(state: MatchState): StrategyRuntime {
  const cfg = state.config.strategy!;
  const rt: StrategyRuntime = {
    sides: {
      blue: initSide(cfg.blue, state.config.blue.tactics, state.config.blue.picks),
      red: initSide(cfg.red, state.config.red.tactics, state.config.red.picks),
    },
    team: { blue: defaultTeamMods(), red: defaultTeamMods() },
    applied_orders: 0,
    next_rule_t: 1,
    next_ai_t: 70,
  };
  applyStrategy(state, rt);
  return rt;
}

function applyAction(s: TeamStrategyState, picks: string[], action: StrategyAction): void {
  if (action.doctrine !== undefined) {
    s.doctrine = action.doctrine;
    s.comp_fit = compFitScore(picks, s.doctrine);
  }
  if (action.aggression !== undefined) s.aggression = action.aggression;
  if (action.focus !== undefined) s.focus = action.focus;
  if (action.protect_the_carry !== undefined) {
    s.protect_the_carry = action.protect_the_carry;
    s.protect_the_carry_override = action.protect_the_carry;
  }
  if (action.combo_style !== undefined) s.combo_style = action.combo_style;
  if (action.duties !== undefined) s.duties = { ...s.duties, ...action.duties };
  if (action.blueprint !== undefined) {
    s.blueprint_overrides = mergeBlueprintOverrides(s.blueprint_overrides, action.blueprint);
  }
}

function evalCondition(state: MatchState, team: Team, cond: StrategyCondition): boolean {
  const myScore = team === "blue" ? state.score_blue : state.score_red;
  const oppScore = team === "blue" ? state.score_red : state.score_blue;
  const diff = myScore - oppScore;
  switch (cond.on) {
    case "behind":
      return diff <= -cond.x;
    case "ahead":
      return diff >= cond.x;
    case "after_t":
      return state.t >= cond.t - 1e-9;
    case "enemy_majority": {
      const opp: Team = team === "blue" ? "red" : "blue";
      const pts = state.objectives ?? [];
      return pts.filter((p) => p.owner === opp).length >= 2;
    }
    case "close_late":
      return state.t >= cond.t - 1e-9 && Math.abs(diff) <= cond.x;
  }
}

/** Deterministic hash in [0, 1) for AI adaptation checks without touching sim RNG streams. */
function aiHash(seed: number, tick: number, team: Team): number {
  let h = (seed ^ Math.imul(tick + 17, 2654435761) ^ (team === "blue" ? 0x1357 : 0x2468)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), h | 1);
  h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}

/** Effective role duty for a unit, accounting for active shout overrides and side blueprint duties. */
export function activeRoleDuty(state: MatchState, u: UnitState): RoleDuty | null {
  const rt = state.strategy;
  if (!rt || !u.slot) return null;
  const s = rt.sides[u.team];
  if (s.active_shout && s.active_shout.until > state.t + 1e-9) {
    if (s.active_shout.id === "all_in_pit") return "centre";
    if (s.active_shout.id === "dive_carry") return "roam";
    if (s.active_shout.id === "split_bleed") {
      const map: Record<Slot, RoleDuty> = {
        top: "north",
        jungle: "north",
        mid: "centre",
        adc: "south",
        support: "south",
      };
      return map[u.slot];
    }
  }
  const bpDuty = s.blueprint.slots[u.slot]?.map_duty;
  if (bpDuty && bpDuty !== "auto") return bpDuty;
  const d = s.duties[u.slot];
  return d && d !== "auto" ? d : null;
}

/** Recompute unit & team strategy multipliers and sync active tactics onto MatchConfig. */
export function applyStrategy(state: MatchState, rt: StrategyRuntime): void {
  const bDoc = rt.sides.blue.doctrine;
  const rDoc = rt.sides.red.doctrine;
  rt.sides.blue.counter_state = counterRelation(bDoc, rDoc);
  rt.sides.red.counter_state = counterRelation(rDoc, bDoc);

  for (const team of ["blue", "red"] as Team[]) {
    const s = rt.sides[team];
    if (s.active_shout && s.active_shout.until <= state.t + 1e-9) {
      s.active_shout = null;
    }

    // 1. Sync base tactics onto config[team].tactics (cards may layer on top afterwards)
    const tac = team === "blue" ? state.config.blue.tactics : state.config.red.tactics;
    tac.preset = doctrineToPreset(s.doctrine);
    tac.aggression = s.aggression;
    tac.focus = s.focus;
    tac.protect_the_carry = s.protect_the_carry;
    tac.combo_style = s.combo_style;

    // 1b. Resolve active blueprint (doctrine defaults + user overrides + legacy fields)
    s.blueprint = resolveBlueprint(s.doctrine, s.blueprint_overrides, {
      duties: s.duties,
      protect_the_carry: s.protect_the_carry_override,
    });

    // 2. Team & unit multipliers
    let dmg = 1;
    let taken = 1;
    let ms = 1;
    let cd = 1;
    let cap = 1;
    let contest = false;
    let focus_mult = 1.25;
    let backlineTaken = 1;
    let vsSlot: Partial<Record<Slot, number>> | undefined;

    // Doctrine base profile (light thematic feel; behavioral blueprint carries primary weight)
    if (s.doctrine === "hold_the_pit") {
      taken *= 0.97;
      cap *= 1.10;
      ms *= 0.98;
    } else if (s.doctrine === "hunt") {
      dmg *= 1.04;
      ms *= 1.05;
      taken *= 1.03;
    } else if (s.doctrine === "starve") {
      cap *= 1.35;
      ms *= 1.10;
    } else if (s.doctrine === "siege") {
      cd *= 1.12;
      backlineTaken *= 0.95;
      cap *= 0.95;
      ms *= 0.98;
    }

    // Rock-paper-scissors counterplay
    if (s.counter_state === "counter") {
      dmg *= 1.03;
      taken *= 0.98;
      cap *= 1.08;
    } else if (s.counter_state === "countered") {
      dmg *= 0.99;
      taken *= 1.01;
    }

    // Draft-to-doctrine comp synergy (centered at 70, range ~[-1, +1])
    const fitDelta = Math.max(-1, Math.min(1, (s.comp_fit - 70) / 30));
    dmg *= 1 + fitDelta * 0.06;
    taken *= 1 - fitDelta * 0.04;

    // Active live shout overlay (behavioral snap + light stat tradeoff)
    if (s.active_shout) {
      const sh = s.active_shout;
      if (sh.id === "all_in_pit") {
        tac.preset = "hold_the_pit";
        tac.aggression = 1;
        tac.protect_the_carry = false;
        s.blueprint.posture = "engage";
        s.blueprint.spacing = "tight";
        s.blueprint.peel_priority = "none";
        s.blueprint.focus_convergence = "hard";
        dmg *= 1.10;
        cap *= 1.25;
        contest = true;
        taken *= 1.10;
      } else if (sh.id === "dive_carry") {
        tac.preset = "hunt";
        tac.aggression = 1;
        const tgt: Slot = sh.focus ?? (s.focus !== "auto" ? s.focus : "adc");
        tac.focus = tgt;
        s.blueprint.posture = "engage";
        s.blueprint.peel_priority = "none";
        s.blueprint.focus_convergence = "hard";
        focus_mult = 2.0;
        ms *= 1.10;
        taken *= 1.08;
        cap *= 0.85;
        vsSlot = { [tgt]: 0.15 };
      } else if (sh.id === "split_bleed") {
        tac.preset = "starve";
        tac.aggression = -1;
        s.blueprint.posture = "kite_back";
        s.blueprint.spacing = "wide";
        cap *= 1.30;
        ms *= 1.12;
        dmg *= 0.92;
      } else if (sh.id === "fortify_peel") {
        tac.preset = "hold_the_pit";
        tac.aggression = -1;
        tac.protect_the_carry = true;
        tac.combo_style = "hold_R";
        s.blueprint.posture = "front_to_back";
        s.blueprint.spacing = "tight";
        s.blueprint.peel_priority = "full";
        s.blueprint.engage_patience = "counter_engage";
        taken *= 0.90;
        cd *= 1.15;
        dmg *= 0.95;
        ms *= 0.95;
      }
    }

    rt.team[team] = { cap, contest, focus_mult };

    for (const u of state.units) {
      if (u.team !== team) continue;
      const isBackline = u.slot === "adc" || u.slot === "mid";
      u.strategy = {
        dmg,
        taken: taken * (isBackline ? backlineTaken : 1),
        ms,
        cd,
        ...(vsSlot ? { vs_slot: vsSlot } : {}),
      };
    }
  }
}

type Emit = (type: string, payload: Record<string, unknown>) => void;

/** Tick strategy runtime: process live orders, conditional rules, shout expirations, and AI adaptation. */
export function tickStrategy(state: MatchState, rt: StrategyRuntime, emit: Emit): void {
  const cfg = state.config.strategy;
  if (!cfg) return;
  let dirty = false;

  // 1. Expire active shouts
  for (const team of ["blue", "red"] as Team[]) {
    const sh = rt.sides[team].active_shout;
    if (sh && sh.until <= state.t + 1e-9) {
      rt.sides[team].active_shout = null;
      dirty = true;
    }
  }

  // 2. Apply live coaching orders scheduled for this tick
  const orders = cfg.live_orders;
  if (orders && orders.length > 0) {
    for (const ord of orders) {
      if (ord.tick !== state.tick) continue;
      const s = rt.sides[ord.team];
      const picks = ord.team === "blue" ? state.config.blue.picks : state.config.red.picks;
      if (ord.kind === "pivot") {
        applyAction(s, picks, ord.patch);
        dirty = true;
        emit("strategy_shift", {
          team: ord.team,
          source: "live_pivot",
          doctrine: s.doctrine,
          aggression: s.aggression,
          focus: s.focus,
          protect_the_carry: s.protect_the_carry,
        });
      } else if (ord.kind === "shout") {
        if (s.shouts_used < SHOUT_MAX_USES && state.t - s.last_shout_t >= SHOUT_COOLDOWN_S - 1e-9) {
          s.active_shout = { id: ord.shout, until: state.t + SHOUT_DURATION_S, focus: ord.focus };
          s.last_shout_t = state.t;
          s.shouts_used += 1;
          dirty = true;
          emit("strategy_shout", {
            team: ord.team,
            shout: ord.shout,
            focus: ord.focus ?? null,
            until: state.t + SHOUT_DURATION_S,
          });
        }
      }
    }
  }

  // 3. Evaluate conditional blueprint rules once per second
  if (state.t >= rt.next_rule_t - 1e-9) {
    rt.next_rule_t = Math.floor(state.t) + 1;
    for (const team of ["blue", "red"] as Team[]) {
      const sideCfg = team === "blue" ? cfg.blue : cfg.red;
      const rules = sideCfg.rules;
      if (!rules || rules.length === 0) continue;
      const s = rt.sides[team];
      const picks = team === "blue" ? state.config.blue.picks : state.config.red.picks;
      for (const rule of rules) {
        if (s.fired_rules.has(rule.id)) continue;
        if (evalCondition(state, team, rule.when)) {
          s.fired_rules.add(rule.id);
          applyAction(s, picks, rule.then);
          dirty = true;
          emit("strategy_shift", {
            team,
            source: "rule",
            rule_id: rule.id,
            label: rule.label ?? rule.id,
            doctrine: s.doctrine,
            aggression: s.aggression,
            focus: s.focus,
            protect_the_carry: s.protect_the_carry,
          });
        }
      }
    }
  }

  // 4. AI mid-game counter-adaptation (at t=70s and t=140s)
  if (state.t >= rt.next_ai_t - 1e-9) {
    rt.next_ai_t += 70;
    for (const team of ["blue", "red"] as Team[]) {
      const sideCfg = team === "blue" ? cfg.blue : cfg.red;
      if (!sideCfg.ai_react) continue;
      const s = rt.sides[team];
      if (s.ai_pivots_used >= 2) continue;
      const opp: Team = team === "blue" ? "red" : "blue";
      const oppDoc = rt.sides[opp].doctrine;
      const myScore = team === "blue" ? state.score_blue : state.score_red;
      const oppScore = team === "blue" ? state.score_red : state.score_blue;
      const behind = oppScore - myScore >= 4;
      const countered = s.counter_state === "countered";
      if (!behind && !countered) continue;
      // Coach rating (1–20) sets adaptation probability (0.35 to 0.90)
      const p = Math.max(0.25, Math.min(0.92, 0.3 + (sideCfg.ai_react.rating / 20) * 0.6));
      if (aiHash(state.seed, state.tick, team) > p) continue;
      const picks = team === "blue" ? state.config.blue.picks : state.config.red.picks;
      const counter = counterDoctrineFor(oppDoc);
      if (counter && counter !== s.doctrine && compFitScore(picks, counter) >= 58) {
        applyAction(s, picks, { doctrine: counter, aggression: behind ? 1 : 0 });
        s.ai_pivots_used += 1;
        dirty = true;
        emit("strategy_shift", {
          team,
          source: "ai_adapt",
          doctrine: s.doctrine,
          aggression: s.aggression,
          focus: s.focus,
          protect_the_carry: s.protect_the_carry,
        });
      }
    }
  }

  if (dirty) applyStrategy(state, rt);
}

export type { UnitId };
