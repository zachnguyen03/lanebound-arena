/** Shared sim types for S0. */

export type Team = "blue" | "red";
export type Slot = "top" | "jungle" | "mid" | "adc" | "support";
/** Champion slots, plus one decoy id per team for Hobb Straw Double. */
export type UnitId = `${Team}:${Slot}` | `${Team}:decoy`;

export type StreamId =
  | "combat"
  | "skillshot"
  | "ai"
  | "cards"
  | "draft"
  | "tiebreak"
  | "player"
  | "cosmetic";

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * Coach tactics (§12 / Appendix R #3 S2-6).
 * S1 frozen API deviation — before: combo_style "auto"|"aggressive"|"conservative"
 * (no focus / secondary). After: combo_style "auto"|"hold_R"; optional focus + secondary.
 */
export interface Tactics {
  preset: "hold_the_pit" | "hunt" | "starve";
  /** Optional secondary preset (§12 L1344: planner would otherwise idle). */
  secondary?: "hold_the_pit" | "hunt" | "starve";
  aggression: -1 | 0 | 1;
  protect_the_carry: boolean;
  combo_style: "auto" | "hold_R";
  /** `auto` or an enemy slot; that slot's targeting score ×1.25 (§12 L1352). */
  focus?: "auto" | "top" | "jungle" | "mid" | "adc" | "support";
}

export interface PlayerAttrs {
  aim: number;
  reflexes: number;
  execution: number;
  decision: number;
  positioning: number;
  teamwork: number;
}

export interface PlayerConfig {
  name: string;
  attrs: PlayerAttrs;
  mastery: Record<string, number>;
}

export interface SideConfig {
  players: PlayerConfig[];
  picks: string[];
  tactics: Tactics;
}

/**
 * Experimental orb/buff cadence (branch exp/orb-buff-cadence). Not in the build
 * spec. Absent (the default) = spec behaviour and unchanged digests.
 */
export interface Cadence {
  /** AI: jungle + support rove to orbs/buffs; the carry takes its own-side buff. */
  rovers?: boolean;
  /** All orbs respawn together on this wave period in seconds (Dota rune-style). */
  orb_wave_s?: number;
  /** Allies within this radius (tiles) of the picker share the buff. */
  buff_share_r?: number;
  /** Emit `buff_soon` this many seconds before a buff spawns. */
  buff_warn_s?: number;
}

/**
 * Experimental teamfight dynamics (branch exp/teamfight-dynamics). Not in the
 * build spec. Absent (the default) = spec behaviour and unchanged digests.
 */
export interface Teamfight {
  /** CC → burst: allies converge on and ult into an enemy an ally has locked. */
  combo?: boolean;
  /** Role targets: divers hunt the backline, front line hits the nearest body. */
  roles?: boolean;
  /** Chase stays on low-HP / ally-supported targets longer. */
  chase?: boolean;
  /** Level at which R unlocks (spec: 5). */
  r_min_level?: number;
  /** Multiplier on R cooldown after a cast (spec: 1). */
  r_cd_mult?: number;
  /** Cast policy aims at an enemy an ally has locked, so per-kit rules (incl. chain windows) follow up on CC. */
  combo_target?: boolean;
  /** Fight shape: front line leads, backline holds behind it, divers flank wide. */
  formation?: boolean;
  // Round 3 (lab/teamfight3).
  /** Ally separation 1.2 tiles in fight intents, 1.5× push for the backline. */
  spread?: boolean;
  /** Backliners take their own row (1.5 tiles apart) on fight waypoints. */
  lanes?: boolean;
  /** Ranged units stop at ~0.9× range instead of walking onto the target; step away from close melee. */
  ranged_hold?: boolean;
  /** At most this many allies on one target; overflow picks the next best. */
  target_cap?: number;
  /** Disengage call fires 0.07 A_true earlier; units under 30% HP near an enemy retreat. */
  disengage?: boolean;
  /** R only when an area ult catches ≥2 enemies, or a single-target ult hits a locked / <50% HP target. */
  ult_timing?: boolean;
  /** Step out of an enemy's ground-area cast while it winds up. */
  dodge?: boolean;
  /** Peel triggers at 4.5 tiles (spec 3) without the perception delay. */
  peel?: boolean;
  /** Q3 retreat latch: exit once HP fraction reaches this (default 0.55). */
  retreat_exit_hp?: number;
  /** Q3 retreat latch: minimum seconds committed to a low-HP retreat (default 1.5). */
  retreat_min_commit_s?: number;
  /** Q3 retreat latch: also exit when no enemy is within this radius (default 6). */
  retreat_exit_r?: number;
  /** Feel: R circle angle search scores pair midpoints / triple centroids, preserving the primary target hit. */
  ult_angle_search?: boolean;
  /** S5: backline hold ring scores candidate cells by threat/reach instead of always the current bearing. */
  position_cells?: boolean;
  /** S2: seeded dual-utility target choice (Decision-gated near-best randomness on the AI RNG stream). */
  ai_imperfection?: boolean;
  /** S1: committed stance behaviour (hold a movement stance briefly across equivalent updates). */
  behavior_commitment?: boolean;
  /** S3: let attribute-gated perception/reaction apply even when peel uses the wide/blueprint shortcuts. */
  attr_decisions?: boolean;
  /** Ult conversion: when the kit policy has no tier proposal, allow a basic R at a legal target. */
  ult_fallback?: boolean;
}

/**
 * Experimental objective layouts (branch exp/objectives). Not in the build spec.
 * Absent (the default) = the single pit, unchanged digests.
 * - points: north / centre / south capture points; owning 2 of 3 scores 1 every MAJORITY_TICK_S (18 s).
 * - pulse: the pit opens PULSE_OPEN_S of every PULSE_CYCLE_S; while closed, north and
 *   south shrines are live and each pays 1 once per window to the team that captures it.
 */
export interface Objectives {
  mode: "points" | "pulse";
}

/**
 * Per-point-around-70 damage coefficients (d = (attr - 70) / 100). Damage dealt ×
 * (1 + aim·d + execution·d + decision·d if an ally hit the target in the last 2 s
 * + teamwork·d with an ally within 5 tiles), damage taken × (1 − positioning·d −
 * reflexes·d − teamwork_in·d with an ally near).
 */
export interface AttrScaling {
  aim: number;
  execution: number;
  decision: number;
  teamwork: number;
  positioning: number;
  reflexes: number;
  teamwork_in: number;
}

/** Permanent 5-map arena variants rolled per game (equal 20% odds). */
export type ArenaEffectId = "sanctum" | "mire" | "overclock" | "kings_pit" | "ascension";

export interface MatchConfig {
  seed: number;
  /** Experimental, see {@link Objectives}. */
  objectives?: Objectives;
  /** Experimental balance patch (sim/balance.ts); spec tables untouched when unset. */
  kit_patch?: import("./balance.js").KitPatch;
  /** Experimental, see {@link Teamfight}. */
  teamfight?: Teamfight;
  /** Experimental, see {@link Cadence}. */
  cadence?: Cadence;
  /** Experimental attribute damage scaling (sim/combat.ts ATTR_SCALING); absent = spec combat. */
  attr_scaling?: true | Partial<AttrScaling>;
  /** Experimental Tactic Cards (sim/cards.ts); absent = no card runtime. */
  cards?: import("./cards.js").Cards;
  /** Experimental in-game milestones (sim/milestones.ts: streaks, shutdowns, anchor, sweep); absent = off. */
  milestones?: true | Partial<import("./milestones.js").Milestones>;
  /** Experimental deep in-game strategy (sim/strategy.ts: doctrines, comp fit, role duties, conditional rules, live coaching orders); absent = off. */
  strategy?: import("./strategy.js").StrategyConfig;
  /** Rolled arena map variant (absent or "sanctum" = standard neutral rules). */
  arena_effect?: ArenaEffectId;
  constants?: Partial<Record<string, unknown>>;
  blue: SideConfig;
  red: SideConfig;
  draft_mode: "quick" | "full" | "fixed";
  notes?: string;
  /** S0: end at MATCH_T with reason clock; ignore first-to-10. */
  forced_clock_end?: boolean;
  /** Optional per-unit scripted motor waypoints (lab / tests). */
  scripted_motor?: Partial<Record<UnitId, ScriptedMotor>>;
  /** Emit debug `pos` events (excluded from digest). */
  debug_pos?: boolean;
  /** Lab-only: assert sanctuary each tick; emit sanctuary_violation on failure. */
  assert_sanctuary?: boolean;
  /** Lab/test: override initial unit pose / vitals after spawn. */
  unit_overrides?: Partial<
    Record<
      UnitId,
      {
        x?: number;
        y?: number;
        hp?: number;
        xp?: number;
        level?: number;
        champ?: string;
        attrs?: Partial<PlayerAttrs>;
        spawn_shield_until?: number;
        /** Lab: block autos until this sim t (windup may not start). */
        auto_next_start_t?: number;
        /** Lab: override attack range (e.g. force melee ≤ 2). */
        range?: number;
        /** Lab: move-speed override (tiles/s). */
        ms?: number;
        as?: number;
        /** Lab/test: seed AI focus target (e.g. Torun W taunt diver). */
        ai_target_id?: UnitId | null;
      }
    >
  >;
  /** Lab/test: inject raw damage packets on a given tick (phase 4). */
  scripted_damage?: Array<{
    tick: number;
    source_id: UnitId;
    target_id: UnitId;
    raw: number;
  }>;
  /** Lab/test: scripted ability casts (S1; no AI). */
  scripted_casts?: ScriptedCast[];
  /** Lab: on a tick, fire N Aim skillshot rolls through the sim RNG (M1-19b). */
  scripted_skillshots?: Array<{
    tick: number;
    source_id: UnitId;
    target_id: UnitId;
    count: number;
  }>;
  /** Lab: force attack_reset_pending on a unit at a tick. */
  scripted_attack_reset?: Array<{ tick: number; unit_id: UnitId; pending: boolean }>;
  /** Lab: inject a heal (for assist credit tests). */
  scripted_heals?: Array<{
    tick: number;
    source_id: UnitId;
    target_id: UnitId;
    amount: number;
  }>;
  /** Lab: apply a CC kind directly (Blind / Break inject for fixtures). */
  scripted_cc?: Array<{
    tick: number;
    target_id: UnitId;
    kind: import("./status.js").CcKind;
    duration: number;
    source_id?: UnitId;
  }>;
  /**
   * S2: enable fight-layer AI. Opt-in — defaultEvenConfig leaves false so the
   * unedited S1 suite stays correct. S2 `configOf` sets true.
   */
  ai_enabled?: boolean;
  /** Lab: skip Decision perception delay for peel geometry tests. */
  ai_ignore_perception?: boolean;
  /** Q1: flag-gated AI decision trace (not part of the event log / digest). */
  ai_trace?: boolean;
  /**
   * S3 lab: treat a net +1 fight win as occurring on this tick (§5.6 / _contract.md).
   */
  scripted_claim_open?: Array<{
    tick: number;
    team: Team;
    fight_id?: string;
  }>;
  /**
   * Lab: stop the sim at this time (seconds). Harness sets it from scenario T so
   * short fixtures can observe MATCH_T without running the full Bo1 ladder.
   */
  sim_until?: number;
}

export interface ScriptedCast {
  tick: number;
  source_id: UnitId;
  skill: "Q" | "W" | "R";
  target_id?: UnitId;
  aim_x?: number;
  aim_y?: number;
  /** Skip Aim roll (lab fixtures that pin damage/CC). */
  force_hit?: boolean;
  /**
   * Lab-only §9.4.1.4 rule 12 tier. Additive. Stripped in digestEvents
   * (same exclusion class as `pos`).
   */
  tier?: "P1a" | "P1b" | "P1c" | "P1d" | "P2" | "P2c" | "P3" | "P4" | "P4s";
}

export interface ScriptedMotor {
  /** Waypoints in order; unit steers toward current until within arrive_r, then advances. */
  waypoints: Vec2[];
  arrive_r?: number;
  /** Hold still after last waypoint. Default true. */
  hold_at_end?: boolean;
}

export interface DummyStats {
  hp: number;
  regen: number;
  atk: number;
  pow: number;
  pres: number;
  mres: number;
  as: number;
  crit: number;
  range: number;
  ms: number;
}

export interface UnitState {
  id: UnitId;
  team: Team;
  slot: Slot;
  index: number;
  champ: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  max_hp: number;
  xp: number;
  level: number;
  alive: boolean;
  /** Sim t at which a dead unit respawns at its own slot (Infinity while alive). */
  respawn_at: number;
  /** exp/cards: active card multipliers (absent = none). */
  card?: {
    dmg: number;
    taken: number;
    ms: number;
    cd: number;
    execute?: number;
    lifesteal?: number;
    refund?: number;
    tenacity?: number;
    vs?: Record<string, number>;
    /** Mark / focus damage keyed by UnitId (Called Shot / Old Grudge). */
    vs_unit?: Record<string, number>;
    /** Take less (or more) damage from enemies at tile range ≥ r. */
    taken_range?: { r: number; v: number };
    /** Gamble: the holder's non-auto hits roll crit too. */
    skill_crit?: boolean;
    /** Gamble: seconds added to this unit's own respawn timer. */
    respawn_add?: number;
    /** Gamble v2 Tilt Proof: holder's base respawn duration × (1 + v). */
    respawn_mult?: number;
    /** Gamble v2 Tilt Proof: on each respawn, R is ready and skills are free of cooldown for this many seconds. */
    respawn_surge?: number;
    /** Wild Cards 2.0: Echo Chamber 2nd R cast damage multiplier. */
    echo_ult?: number;
    /** Gamble v2 Selfless Pact: holder's heals/shields also land at this fraction on the lowest-HP ally. */
    mirror_support?: number;
    /** Gamble v2 Selfless Pact: holder's R casts a 2nd time (100% power, 0.8 s later) at/for the lowest-HP ally. */
    ally_recast?: boolean;
    /** Gamble v2 ability mods read by abilityFor: all-skill numbers ×(1+skill_amp), Q/W/R damage ×(1+ability_dmg), R CD ×(1+r_cd), R stun seconds. */
    abil?: { skill_amp?: number; ability_dmg?: number; r_cd?: number; r_stun?: number };
    /** Gamble v2 Rival's Claim: Q holds one extra charge (recast lock instead of full CD). */
    q_charge?: boolean;
    /** Gamble v2 Rival's Claim: a takedown (kill or assist) resets W cooldown. */
    w_reset?: boolean;
    /** Wild Cards 2.0: Undying Will duration (s) when refusing death at 1 HP. */
    undying?: number;
    /** Wild Cards 2.0: Martyr's Detonation max-HP fraction explosion on death. */
    martyr?: number;
    /** Wild Cards 2.0: Domino Effect per-kill damage stack + Q/W reset. */
    domino?: number;
    /** Wild Cards 2.0: Crown the Monarch (+3 enemy bounty on death, 1v5 funnel). */
    monarch?: boolean;
    /** Wild Cards 2.0: Soulstealer infinite per-kill stacking (+v dmg, +v/2 lifesteal per stack). */
    soulstealer?: number;
    /** Wild Cards 2.0: Bounty Theft (steal 50% stacks + 2 points on marked enemy kill). */
    bounty_theft?: boolean;
    /** Signature: Pillar of the Split — Ascended MVP (shield fraction on ally death + Q/W reset + MS). */
    ascended_mvp?: number;
    /** Signature: Convergence Crown — extra enemy respawn seconds on kill by holder. */
    convergence_crown?: number;
    /** 28-Card Revamp: on-hit % target max HP, N-th hit procs, Armor/MR shred, thorns, aura, burn. */
    onhit_hp_pct?: number;
    onhit_tank_pct?: number;
    nth_hit?: Array<{
      n: number;
      kind: "colossus_slam" | "chain_lightning" | "kraken_burst" | "thunderstrike" | "crushing_shock";
      v: number;
      vsCls?: string;
    }>;
    resist_shred?: number;
    reflect?: number;
    ranged_reflect?: { r: number; v: number };
    sunfire_aura?: number;
    frostbite_burn?: number;
    called_shot_bonus?: boolean;
  };
  /** Wild Cards 2.0 runtime per-unit timers, snowball stacks & on-hit proc counter. */
  undying_until?: number;
  colossus_stacks?: number;
  undying_cd_until?: number;
  echo_cd_until?: number;
  /** Gamble v2: sim time this unit last began an R cast (ult_kill reads it on the victim). */
  last_r_cast_at?: number;
  /** Gamble v2 Spell Thief: this unit's R slot is `champ`'s R until sim time `until`. */
  stolen_r?: { champ: string; until: number };
  /** Gamble v2 Spell Thief fail: R cannot be cast before this sim time. */
  r_locked_until?: number;
  snowball_stacks?: number;
  hit_count?: number;
  /** Gamble: card multipliers currently baked into `stats` (atk/as/max_hp multiply, crit adds); absent = none. */
  card_stat?: { atk: number; as: number; crit: number; max_hp: number };
  /** exp/milestones: on-fire damage and anchor damage-taken multipliers (absent = none). */
  milestone?: { dmg: number; taken: number; skill?: number; ms?: number; cd?: number };
  spawn_shield_until: number;
  auto_cd: number;
  /** Remaining windup time (s); 0 = not winding up. */
  auto_windup_left: number;
  /** Target locked at windup start. */
  auto_windup_target: UnitId | null;
  /** Earliest t at which the next auto windup may start. */
  auto_next_start_t: number;
  stats: DummyStats;
  attrs: PlayerAttrs;
  /** Flank buff expiry sim t (0 if none). +12% dmg / +10% MS while active. */
  flank_buff_until: number;
  /** Mastery 0–100 for the current champion (default 50 when unset). */
  mastery: number;
  intent: string;
  waypoint: Vec2 | null;
  scripted_wp_i: number;
  /** Recent damage contributors for assist credit: { source_id, t }. */
  damage_log: Array<{ source_id: UnitId; t: number }>;
  /** CC / heal / shield assist contributions (§6.10). */
  assist_log: Array<{ source_id: UnitId; t: number; kind: "damage" | "cc" | "heal" | "shield" }>;
  last_hit_by: UnitId | null;
  /** Soft CC / status bookkeeping (S1). */
  status: import("./status.js").StatusState;
  /** Attack-reset pending: blocks new auto windup until cleared (§6.8). */
  attack_reset_pending: boolean;
  /** Last sim t damage received / dealt (combat-heal window). */
  last_damage_t: number;
  last_dealt_t: number;
  marks: import("./marks.js").MarkInstance[];
  cd_q: number;
  /** respawn_surge card: skills cast before this sim t set no cooldown. */
  free_cast_until?: number;
  /** q_charge card: 0 = charge spent; undefined = charge ready once off cooldown. */
  q_charges?: number;
  /** q_charge card: seconds (cooldown-scaled) until the spent charge refills (a full Q cooldown from the charged cast). */
  q_refill?: number;
  cd_w: number;
  cd_r: number;
  cast_left: number;
  cast_skill: "Q" | "W" | "R" | null;
  cast_target: UnitId | null;
  cast_aim_x: number;
  cast_aim_y: number;
  cast_force_hit: boolean;
  cast_seq: number;
  /** Alternate form chosen at cast start (Tavi Q High Tide: ring while inside her salt field). */
  cast_form?: "base" | "field";
  /** Instant circle AoE: unit ids in radius at cast_start (Still Hour / Mire). */
  cast_snapshot_ids: UnitId[] | null;
  break_until: number;
  commit_until: number;
  /** Saelo Rewound Moment: once per fight. */
  rewind_used: boolean;
  /** After fear, ignore scripted motor and re-enter AA range if autos are on. */
  abandon_scripted_motor: boolean;
  /** S2: Unit Brain current target (autos prefer this when in range). */
  ai_target_id: UnitId | null;
  /** Set by AI when Teamwork forbids freelance autos (focus dead / awaiting call). */
  ai_no_freelance?: boolean;
  /** Set by AI during a mobile Retreat/Regroup so disengage stays followed after the suppress window. */
  ai_retreat_no_freelance?: boolean;
  /**
   * S2-R4-5: sim t until which a mobile Retreat/Regroup suppresses new autos and
   * damage-only casts (0 = inactive). Cleared when the disengage call flips;
   * expires at regroup_s.
   */
  ai_retreat_suppress_until: number;
  /** S1: current committed stance behaviour (branch/intent/target + since). */
  ai_behavior?: {
    branch: string;
    intent: string;
    target_id: UnitId | null;
    commit: string;
    tactic: string;
    since: number;
    waypoint: { x: number; y: number } | null;
  };
  /** Q3: sim t when the low-HP retreat latch opened (undefined = not latched). */
  ai_low_hp_retreat_since?: number;
  /**
   * §9.6 L1164: sim t until which WalkFromPad applies after a respawn.
   * Match-start spawn does not set this — only post-death respawn does.
   */
  walk_from_pad_until: number;
  /**
   * Planner arrival hysteresis: once inside arrive_r, stay "at waypoint" until
   * leave_r so HoldZone ↔ Idle does not flicker every tick.
   */
  ai_at_planner_wp: boolean;
  /**
   * §9.2 "do not trickle back in 1s": sim t until which a Retreat↔HoldZone
   * (planner re-entry) flip is blocked after Retreat begins.
   */
  ai_no_trickle_until: number;
  /** True after this life has fired at least one auto (first-auto pose hold). */
  ai_first_auto_done: boolean;
  /** S3-R5-7: +ZONE_AURA_RES while previous-tick exclusive owner occupant. */
  zone_aura_res: number;
  /**
   * HP lost after shields over recent ticks (§9.4.1 incoming_1s / Doomed).
   * Not an event field; omitted from the digest.
   */
  recent_taken?: Array<{ t: number; hp: number }>;
  /** Wave 1: non-champion decoy (Hobb Straw Double). */
  is_decoy?: boolean;
  decoy_owner?: UnitId;
  decoy_expires_at?: number;
  /** Wave 1: active channel after windup. */
  channel?: {
    skill: "Q" | "W" | "R";
    skill_id: string;
    end_t: number;
    next_volley_t: number;
    volleys_left: number;
    aim_x: number;
    aim_y: number;
    force_hit: boolean;
  } | null;
  /** Wave 1: caster-following pulse aura (Vashti Floodgate). */
  pulse_aura?: {
    skill_id: string;
    end_t: number;
    next_pulse_t: number;
    pulses_left: number;
    radius: number;
    school: "physical" | "magic";
    force_hit: boolean;
  } | null;
  /** Generic step-4 damage reduction buffs (Floodgate / Two Faces / Bramble). */
  dr_buffs?: Array<{ pct: number; until: number; source: string; autos_only?: boolean }>;
  /** Additive attack-speed fraction from Rhythm + Brace (R8-8). */
  as_bonus?: number;
  as_bonus_until?: number;
  brace_until?: number;
  /** Start of the current Brace window (freezes Rhythm's decay timer). */
  brace_started_at?: number;
  rhythm_stacks?: number;
  rhythm_target?: UnitId | null;
  rhythm_last_t?: number;
  /** Pell R Ricochet Gallery: auto-firing bounce shots at Locked targets. */
  ricochet_gallery?: {
    skill_id: string;
    locked_ids: UnitId[];
    priority_id: UnitId | null;
    shots_total: number;
    shots_left: number;
    shots_fired: number;
    next_shot_t: number;
    end_t: number;
    interval_s: number;
    shot_damage: { base: number; atk?: number; pow?: number };
    physical: boolean;
  } | null;
  /** Ivo Two Faces overlay window. */
  twofaces_until?: number;
  /** Wenna Hedgegrowth resist buff. */
  hedge_res_until?: number;
  hedge_res_bonus?: number;
  /** Wave 2: Garrow Breach travel window (Ballast). */
  breach_travel_from?: number;
  breach_travel_until?: number;
  /** Wave 2: Quill phased untargetable window. */
  phased_until?: number;
  /** Cairn Toss: airborne flight (position is interpolated each tick; phased_until blocks acting/displacement). */
  thrown?: {
    source_id: UnitId;
    skill_id: string;
    from_x: number;
    from_y: number;
    to_x: number;
    to_y: number;
    t0: number;
    t1: number;
    /** Lock-Tide ride: no landing hit. */
    carry?: boolean;
  };
  /** Trophies: champion takedowns counted (permanent ATK stacks, kept through death). */
  trophies?: number;
  /** Skill (or "auto") behind the most recent HP loss; Duskburst reads it for its kill refund. */
  last_hit_skill?: string;
  /** Tailwind: next dash/leap travels further and knocks up on landing; cleared on use or expiry. */
  leap_boost?: { source_id: UnitId; until: number; dist_mult: number; knockup_r: number; knockup_s: number };
  /** Wave 2: Corvan Links amp window on this victim. */
  links_from?: UnitId;
  links_until?: number;
  /** Wave 2: empower autos (Tarq / Quill / Yarrow). */
  empower_autos?: {
    remaining: number;
    until: number;
    base: number;
    atk: number;
    pow: number;
    target_max_hp?: number;
  };
  /** Wave 2: Teodric Rust stacks + Oathguard thorns window. */
  rust_stacks?: number;
  rust_until?: number;
  rust_from?: UnitId;
  oath_thorns_until?: number;
  /** Ysol Karmic Debt: outgoing damage reduction while active. */
  weaken_pct?: number;
  weaken_until?: number;
  /** Wave 2: Yarrow Harvest Moon splash. */
  harvest_moon_until?: number;
  harvest_moon_splash?: { base: number; atk: number; pow: number; r: number };
  /** Wave 2: temporary MS buff (Garrow R / Ves W). */
  ms_buff_pct?: number;
  ms_buff_until?: number;
  /** Wave 2: Yarrow R ward snapshot at cast_start (flag d). */
  harvest_ward_at_start?: boolean;
  /** Experimental deep strategy multipliers (only when MatchConfig.strategy is set). */
  strategy?: import("./strategy.js").StrategyUnitMods;
  /** Delayed charge planted on this unit (Isra Fuse Shot); detonates at `at`. */
  fuse?: {
    source_id: UnitId;
    at: number;
    radius: number;
    /** Pre-level-scale base damage of the detonation. */
    base_raw: number;
    physical: boolean;
    skill_id: string;
    slow?: { pct: number; duration_s: number; school: "physical" | "magic" };
  };
}

export interface TidalWaveFx {
  source_id: UnitId;
  team: Team;
  skill_id: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  length: number;
  width: number;
  speed: number;
  /** Tiles travelled so far and at start of this tick. */
  front: number;
  prev_front: number;
  /** Units already struck by this wave. */
  hit_ids: UnitId[];
  start_seq: number;
}

export interface Displacement {
  unit_id: UnitId;
  dx: number;
  dy: number;
  land_tick: number;
  spawn_seq: number;
  source_id: string;
  skill_id: string;
  /** If set, queue a follow-up hop this many ticks after THIS hop lands. */
  return_dx?: number;
  return_dy?: number;
  return_delay_ticks?: number;
  /** Leap boost carried by a delayed self-dash: knock up on landing, CC credited to this unit. */
  boost_source_id?: UnitId;
  boost_knockup_r?: number;
  boost_knockup_s?: number;
}

export interface PendingDamage {
  seq: number;
  source_id: UnitId;
  target_id: UnitId;
  skill_id: string;
  raw: number;
  physical: boolean;
  crit: boolean;
  /** If set, apply this HP loss path directly (already skill_scale/amps/mit). */
  pre_mitigated?: number;
  /** Wave 2: Corvan chain mirror packet — never re-mirrors. */
  mirror?: boolean;
}

export interface PendingSkillLand {
  land_t: number;
  spawn_seq: number;
  source_id: UnitId;
  skill: "Q" | "W" | "R";
  skill_id: string;
  aim_x: number;
  aim_y: number;
  radius: number;
  target_id: UnitId | null;
  champ: string;
}

/** Queued CC / slow / mark-side status for phase 9. */
export interface PendingStatus {
  seq: number;
  source_id: UnitId;
  target_id: UnitId;
  kind: import("./status.js").CcKind;
  category: import("./status.js").CcCategory;
  raw_duration: number;
  school: "physical" | "magic";
  slow?: number;
  petrify?: boolean;
  hex_from?: string;
  /** Well-Fed / assist bookkeeping: skill that caused this CC. */
  skill_id?: string;
  /** Wave 2 leash payloads. */
  leash_pair_id?: UnitId;
  leash_radius?: number;
  leash_anchor_x?: number;
  leash_anchor_y?: number;
  leash_mirror_pct?: number;
  /** Counter-play status payloads. */
  heal_red?: number;
  shred_pct?: number;
  shred_school?: "physical" | "magic" | "both";
}

export interface PendingHeal {
  seq: number;
  source_id: UnitId;
  target_id: UnitId;
  skill_id: string;
  raw: number;
  /** If true, skip skill_scale (already baked or passive). */
  skip_skill_scale?: boolean;
  /** Override combat scale (e.g. Well-Fed uses combat_heal_multiplier from passive). */
  combat_mult?: number;
}

export interface PendingShield {
  seq: number;
  source_id: UnitId;
  target_id: UnitId;
  skill_id: string;
  raw: number;
  duration_s: number;
  skip_skill_scale?: boolean;
}

export interface MatchState {
  tick: number;
  t: number;
  seed: number;
  constants_hash: string;
  data_hash: string;
  score_blue: number;
  score_red: number;
  /** Kill counts for the §5.8 takedowns ladder (not assists, not claims/ticks). */
  takedowns_blue: number;
  takedowns_red: number;
  ended: boolean;
  end_reason: string | null;
  winner: "blue" | "red" | "draw" | null;
  units: UnitState[];
  displacements: Displacement[];
  pending_damage: PendingDamage[];
  pending_status: PendingStatus[];
  pending_heals: PendingHeal[];
  pending_shields: PendingShield[];
  event_seq: number;
  config: MatchConfig;
  forced_clock_end: boolean;
  /** S3 — public zone view (seconds). */
  zone?: {
    owner: Team | null;
    progress_blue: number;
    progress_red: number;
    tick_timer: number;
    occupied: UnitId[];
    control_time: { blue: number; red: number };
  };
  claim?: { team: Team; resolve_at: number; fight_id?: string } | null;
  orbs?: Array<{ orb_id: string; x: number; y: number; up: boolean; respawn_at?: number }>;
  buffs?: Array<{
    buff_id: string;
    x: number;
    y: number;
    up: boolean;
    respawn_at?: number;
    holders?: UnitId[];
  }>;
  phase?: "play" | "sudden_death" | "extra_15" | "ended";
  /** exp/objectives public point view. */
  objectives?: Array<{ id: string; x: number; y: number; r: number; owner: Team | null; paid: boolean; locked_until?: number }>;
  rng_counters?: Record<string, number>;
  /** exp/cards runtime (only when MatchConfig.cards is set). */
  cards?: import("./cards.js").CardRuntime;
  /** Active objective points (exposed for Lockdown Protocol / Royal Sanctuary cards). */
  obj_points?: import("./objectives.js").ObjPoint[];
  /** Signature: Crown of the Split — active Royal Sanctuary over Center Pit. */
  sanctuary?: { team: Team; until: number; heal_pct: number; burn_pct: number } | null;
  /** 28-Card Revamp: active Armor/MR Shred Zones on the map. */
  shred_zones?: Array<{ id: string; team: Team; x: number; y: number; r: number; shred: number; slow?: number; until: number }>;
  /** 28-Card Revamp: Dead Heat Center Pit lightning storm. */
  pit_storm?: { team: Team; until: number; next_at: number; pct: number } | null;
  /** exp/milestones runtime (only when MatchConfig.milestones is set). */
  milestones?: import("./milestones.js").MilestoneRuntime;
  /** exp/strategy runtime (only when MatchConfig.strategy is set). */
  strategy?: import("./strategy.js").StrategyRuntime;
  /** Wave 2 runtime registries. */
  reed_curtains?: import("./wave2.js").ReedCurtain[];
  ground_fields?: import("./wave2.js").GroundField[];
  tidal_waves?: TidalWaveFx[];
  ballistic_missiles?: import("./wave2.js").BallisticMissile[];
  reed_snaps?: import("./wave2.js").ReedSnap[];
  phased_hits?: import("./wave2.js").PhasedHit[];
}

export type EventPayload = Record<string, unknown>;

export interface SimEvent {
  t: number;
  tick: number;
  seq: number;
  type: string;
  [key: string]: unknown;
}

export interface AiTraceEvent {
  t: number;
  tick: number;
  type: "ai_l1" | "ai_decision";
  [k: string]: unknown;
}

export interface SimulateResult {
  state: MatchState;
  events: SimEvent[];
  digest: string;
  constants_hash: string;
  data_hash: string;
  tick_count: number;
  /** S2 peel lab counters (present when ai_enabled). */
  ai_stats?: { dive_geom: number; peel_fired: number; peel_rate: number | null };
  /** Q1: decision trace (only when MatchConfig.ai_trace is true; excluded from digest). */
  ai_trace?: AiTraceEvent[];
  /** S3 career stats (S3-R5-8 / S3-R5-9). */
  player_stats?: Array<{
    unit_id: UnitId;
    claim_denies: number;
    zone_seconds: number;
  }>;
}
