/**
 * Authored champion kits from build-spec §7.1–7.20 (via data/champions/_extract.md).
 * Structured ability effect data — do not edit kit numbers to pass a test; report disagreements.
 */

export type Unlock = "L1" | "L5";
export type CcCategory = "Lock" | "Bind" | "Handicap";
export type School = "physical" | "magic";

export type AbilityShape =
  | "line"
  | "cone"
  | "cone_target"
  | "circle_point"
  | "circle_target"
  | "circle_self"
  | "circle_ally"
  | "target"
  | "ally_target"
  | "self"
  | "self_dash"
  | "streak";

export interface AbilityDamage {
  base: number;
  atk?: number;
  pow?: number;
  /** Fraction of target's max HP added to raw damage (on-hit / empowered auto). */
  target_max_hp?: number;
}

export interface AbilityHeal {
  base: number;
  pow: number;
}

export interface AbilityShield {
  base: number;
  pow: number;
  duration_s: number;
  /** Fraction of max HP added at land (not skill-scaled). */
  max_hp?: number;
  /** When set, %HP term uses this unit's max HP (e.g. Ostra W for both recipients). */
  max_hp_from_caster?: boolean;
}

export interface AbilitySlow {
  pct: number;
  duration_s: number;
  school: School;
}

/** Ysol Karmic Debt: reduced outgoing damage (applies to basics and skills). */
export interface AbilityWeaken {
  pct: number;
  duration_s: number;
}

export interface AbilityCc {
  kind: string;
  category: CcCategory;
  duration_s: number;
  school?: School;
  petrify?: boolean;
}

/** Pell Q ricochet scaling tier selected by active Rhythm stacks. */
export interface AbilityRicochetTier {
  min_stacks: number;
  pcts: number[];
}

/** Pell Q Skip Shot: line ricochet chain (scales with Rhythm). */
export interface AbilityRicochet {
  range: number;
  damage_pct: number;
  stack_tiers?: AbilityRicochetTier[];
  /** Hitting the current Rhythm target refreshes its decay timer (no stack change). */
  refresh_rhythm_timer?: boolean;
}

/** Pell R Ricochet Gallery: Lock-Key line lock + automatic bounce fusillade. */
export interface AbilityRicochetGallery {
  lock_duration_s: number;
  chain_radius: number;
  extra_targets: number;
  base_shots: number;
  shots_per_stack: number;
  max_stacks: number;
  duration_s: number;
  shot_damage: AbilityDamage;
  slow_pct: number;
  slow_at_stacks: number;
  fallback_radius: number;
  fallback_pct: number;
}

export interface AbilityDef {
  name: string;
  unlock: Unlock;
  shape: AbilityShape;
  range: number;
  radius?: number;
  width?: number;
  angle_deg?: number;
  length?: number;
  pierce?: "all" | "first";
  school?: School;
  damage?: AbilityDamage | "none";
  CD_s: number;
  cast_s: number;
  land_delay_s?: number;
  cc?: AbilityCc[];
  slow?: AbilitySlow;
  weaken?: AbilityWeaken;
  heal?: AbilityHeal;
  shield?: AbilityShield;
  dash_tiles?: number;
  knockback?: number;
  pull?: number;
  finisher?: number;
  mark_dur_s?: number;
  mark_bonus?: number;
  /** Kind written/consumed by this ability (kit data — not champ-name literals). */
  mark_kind?: "huntress" | "kerrig" | "fenwick_lit" | "pell_lock";
  needs_mark?: boolean;
  hits_allies?: boolean;
  /** Global allied cast (Ysol R): heal/dispel/ally buffs apply to every living ally anywhere. */
  global_ally?: boolean;
  /**
   * Ally-targeted skills that may centre on the caster.
   * Wave-1 Saelo W / Wenna W already self-cast; Ves W / Fenwick W opt in.
   * Ostra W Stand Guard omits this (ally peel only).
   */
  allow_self?: boolean;
  dispel?: "basic" | "strong";
  /** Mirren sets hex_from to caster id when applying hex */
  hex_from_caster?: boolean;
  notes?: string;
  special?: string[];
  /** Design-proposal note for r=0 unit-only targets */
  radius_design_proposal?: string;
  /** Wave 1: channelled cast after windup (Pell R). */
  channel_s?: number;
  channel_interval_s?: number;
  channel_volleys?: number;
  /** Wave 1: pulsing self aura (Vashti R). */
  pulse_count?: number;
  pulse_interval_s?: number;
  /** Self damage reduction while effect active. */
  self_dr?: { pct: number; duration_s: number };
  /** Vashti rework (Lady of the Tides): Q leaves a circular Tide Pool. */
  tide_pool?: { radius: number; duration_s: number };
  /** Vashti rework (W Surge): wavecrest path shove + Wake Tide zone. */
  wave_wake?: { width: number; duration_s: number; knock_aside: number; ms_pct: number };
  /** Vashti rework (R Tidal Wave): traveling wide wave + flooded current corridor. */
  tidal_wave?: {
    width: number;
    speed: number;
    corridor_duration_s: number;
    corridor_enemy_slow_pct: number;
    corridor_ally_ms_pct: number;
  };
  /** Ally damage reduction on land (Bramble Sanctuary). */
  ally_dr?: { pct: number; duration_s: number };
  /** Grant Spellward for duration (Wenna W). */
  spellward_s?: number;
  /** Line ricochet after first enemy (Pell Q). */
  ricochet?: AbilityRicochet;
  /** Pell R Ricochet Gallery (Lock-Key line then auto-firing bounce shots). */
  ricochet_gallery?: AbilityRicochetGallery;
  /** Multi-target chain bounce after primary hit (Mirren R Kiln Chorus). */
  chain?: { bounces: number; range: number; damage_pct?: number; apply_cc?: boolean };
  /** Position swap with target (Ivo R). An ally target is swapped too (ally_dr, no CC). */
  swap?: boolean;
  /** Allies in a line's path are carried to its end over flight_s (Torun R); no damage to them. */
  carry_allies?: { flight_s: number };
  /** Smoke cloud left at the caster: allies inside cannot be targeted from outside (Calder W). */
  smoke?: { radius: number; duration_s: number };
  /** Autos on a target carrying this skill's mark deal this much extra (Huntress Q). */
  mark_auto_bonus?: number;
  /** Damage x (current AS / L1 base AS), capped (Huntress R). */
  as_scaling?: { cap: number };
  /** A champion kill by this skill refunds this fraction of its cooldown (Maelis R). */
  kill_refund?: number;
  /** Plant a decoy (Hobb W). */
  decoy?: {
    hp: number;
    pres: number;
    mres: number;
    duration_s: number;
    body_r: number;
    taunt_r: number;
    taunt_s: number;
  };
  /** Teleport onto own decoy before resolve when in range (Hobb R). */
  teleport_to_decoy?: { range: number };
  /** Conditional root instead of slow when enemy near an ally (Wenna Q). */
  conditional_root?: { ally_range: number; duration_s: number; school: School };
  /** Attack-speed buff (Pell Brace). */
  as_buff?: {
    pct: number;
    duration_s: number;
    /** Brace: damage reduction while the stance is active. */
    dr_pct?: number;
    /** Brace: freeze Rhythm's decay timer while active. */
    freeze_rhythm?: boolean;
  };
  /** Enemy slow on ally-centred AoE that also heals (Wenna R). */
  enemy_slow?: AbilitySlow;
  /** Ends on Lock applied to caster (Floodgate). */
  ends_on_lock?: boolean;
  /** Wave 2: stop short of ally on the enemy-facing side (Ostra W). */
  stop_short_tiles?: number;
  /** Wave 2: perpendicular knock-aside distance (Garrow R). */
  knock_aside?: number;
  /** Wave 2: ally MS buff on arrival (Garrow R). */
  ally_ms_buff?: { pct: number; duration_s: number; radius: number };
  /** Wave 2: refund remaining CD of another skill on champion hit (Tarq Q). */
  cd_refund?: { skill: "Q" | "W" | "R"; seconds: number; on_champ_hit?: boolean };
  /** Wave 2: empower next N autos after this skill lands. */
  empower_autos?: { count: number; duration_s: number; bonus: AbilityDamage };
  /** Wave 2: Quill R phased window + multi-hit delays from cast_end. */
  phased?: { duration_s: number; hit_delays_s: number[] };
  /** Wave 2: land tick applies slow/VFX only (Tavi Salt Ring). */
  damage_on_land?: boolean;
  /** Wave 2: wall segment (Fenwick Reed Curtain). */
  wall_segment?: { length: number; thickness: number; duration_s: number };
  /** Wave 2: Corvan R pair chain Bind. */
  pair_chain?: {
    duration_s: number;
    leash: number;
    mirror_pct: number;
    search_r: number;
    solo_root_s: number;
  };
  /** Wave 2: Tavi R fixed-anchor cage leash. */
  cage_leash?: { duration_s: number; radius: number };
  /** Wave 2: Ves R motor drift toward field centre (not a displacement). */
  motor_drift?: { speed: number; duration_s: number };
  /** Wave 2: Teodric W strips slows only (not a basic dispel). */
  slow_strip_only?: boolean;
  /** Teodric rework (Rust-Breaker): self MS buff on cast. */
  self_ms_buff?: { pct: number; duration_s: number };
  /** Teodric rework (Rust-Breaker): enemies auto-attacking the caster's shield gain 1 stack of Rust. */
  rust_thorns?: { duration_s: number };
  /** Teodric rework (Rust-Breaker): apply N Rust stacks on enemy hit. */
  rust_stacks?: number;
  /** Teodric rework (Rust-Breaker): Q payoff vs Rusted (max-stack) targets. */
  rust_shatter?: {
    min_stacks: number;
    bonus_dmg: AbilityDamage;
    slow?: AbilitySlow;
    consume?: boolean;
  };
  /** Teodric rework (Rust-Breaker): R payoff vs Rusted (max-stack) targets. */
  rust_rupture?: {
    min_stacks: number;
    bonus_mult: number;
    shield_break_frac?: number;
  };
  /** Wave 2: Yarrow Harvest Moon. */
  harvest_moon?: {
    as_pct: number;
    duration_s: number;
    warded_duration_s: number;
    splash: AbilityDamage;
    splash_r: number;
  };
  /** Wave 2: Fenwick Reed Ring delayed snap. */
  reed_ring_snap?: {
    delay_s: number;
    radius: number;
    damage: AbilityDamage;
    knockback: number;
    slow: AbilitySlow;
  };
  /** Wave 2: DR for allies inside from sources outside the circle (Seawall). */
  outside_circle_dr?: { pct: number; duration_s: number; radius: number };
  /** Wave 2: radial push-out to this radius at rise (unused by authored kits since the Seawall pull rework). */
  push_out_r?: number;
  /** Enemies inside the ring are pulled toward its centre to within this distance at rise (Seawall). */
  pull_in_r?: number;
  /**
   * Cairn Toss: with an ally champion within `ally_range` of the caster, throw that ally to the
   * target's position (cast reach `range`) instead of dashing. The ally is airborne for `flight_s`
   * and, on landing, enemies within `land_radius` take this skill's damage and CC.
   */
  throw_ally?: { ally_range: number; range: number; flight_s: number; land_radius: number };
  /**
   * Tailwind: the target ally's next dash/leap skill travels `dist_mult`x as far, and its landing
   * knocks up enemies within `knockup_r` for `knockup_s` (CC credited to the caster). Expires after `duration_s`.
   */
  leap_boost?: { duration_s: number; dist_mult: number; knockup_r: number; knockup_s: number };
  /** Wave 2: Corvan R ballistic missile (speed tiles/s; release at cast_end). */
  ballistic_missile?: { speed: number };
  /** Wave 2: dash caster to the aimed point before AoE resolve (Free Fall / Breach). */
  dash_to_point?: boolean;
  /** Wave 2: path body-touch width while dashing to point (Breach). */
  path_width?: number;
  /** Wave 2: taunt enemies near ally on arrival (Ostra W). */
  taunt_on_arrival?: { radius: number; duration_s: number; school: School };
  /** Wave 2: also shield the caster when landing on an ally (Ostra W). */
  shield_caster_too?: boolean;
  /** Wave 2: Fenwick Q stronger slow vs Lit targets. */
  lit_slow?: AbilitySlow;
  /** Wave 2: pulse aura fixed at land point (Tavi W / Ves R), not caster-following. */
  fixed_pulse?: boolean;
  /** Wave 2: field duration for fixed pulses / cages (end-tick Q8). */
  field_duration_s?: number;
  /**
   * Alternate form while the caster stands inside one of their own ground fields (Tavi Q High Tide).
   * The form is chosen at cast start and keeps shape/radius/damage/slow overrides for that cast.
   */
  field_form?: {
    /** Ground-field kinds that qualify (Tavi: salt_ring / tide_circle). */
    field_kinds: string[];
    shape: AbilityShape;
    radius?: number;
    damage?: AbilityDamage;
    slow?: AbilitySlow;
    /** Only take this form when at least one enemy is inside the form radius; else cast the base form. */
    require_enemy_in_radius?: boolean;
  };
  /** Wave 2: salt-field tether distance (Tavi P drawback). */
  salt_tether?: number;
  /** Counter-play: apply anti-heal ("grievous") on hit. */
  anti_heal?: { pct: number; duration_s: number; school: School };
  /** Counter-play: strip a fraction of target's active shield before damage absorption, with optional bonus damage. */
  shield_break?: { frac: number; bonus_dmg?: number };
  /** Counter-play: apply "grounded" on fixed ground-field pulses. */
  ground_on_pulse?: { duration_s: number; school: School };
  /** Delayed charge planted on enemies hit by this skill (Isra Fuse Shot). */
  fuse?: {
    delay_s: number;
    radius: number;
    /** Fraction of this skill's base damage dealt by the detonation. */
    damage_pct: number;
    slow?: AbilitySlow;
  };
  /** Lingering damaging crater after this AoE lands (Isra Starfall Mortar). */
  crater?: {
    pulses: number;
    interval_s: number;
    duration_s: number;
    /** Fraction of this skill's base damage per pulse. */
    damage_pct: number;
  };
  /** Persistent snare left at the caster's position on cast (Huntress Switchback). */
  trap?: {
    radius: number;
    arm_s: number;
    duration_s: number;
    damage: AbilityDamage;
    cc?: AbilityCc[];
    /** Apply a mark to the first enemy champion that triggers the trap. */
    mark?: { kind: "huntress" | "kerrig" | "fenwick_lit"; duration_s: number };
    /** Damage multiplier when the victim already carries a mark. */
    bonus_vs_marked?: number;
    /** Extra seconds of CC when the victim already carries a mark. */
    marked_cc_bonus_s?: number;
  };
  /** Only chain (see `chain`) when the first target already carries this skill's mark. */
  chain_from_mark?: boolean;
  /** Root applied to targets whose mark is consumed by this skill (Huntress R pin). */
  pin_marked?: { duration_s: number; school: School };
  /** Shatter the line at its first hit into diverging short shards (Helvar Stoneverse). */
  splinter?: {
    count: number;
    angle_deg: number;
    length: number;
    width: number;
    damage_pct: number;
  };
}

export interface PassiveDef {
  name: string;
  unlock?: Unlock;
  off_under_break?: boolean;
  /** Long Sight: tiles at/beyond which far_bonus applies */
  far_tiles?: number;
  /** Long Sight: damage multiplier bonus (e.g. 0.08 = +8%) */
  far_bonus?: number;
  /** Well-Fed */
  wellfed_base?: number;
  wellfed_pct?: number;
  combat_heal_multiplier?: number;
  skill_scaled?: boolean;
  /** Bedrock: HP fraction threshold and flat res bonus */
  bedrock_hp?: number;
  bedrock_res?: number;
  /** Kiln-Cured amp (e.g. 0.12 = +12%) */
  kiln_amp?: number;
  /** Rewound Moment */
  rewind_hp?: number;
  rewind_shield?: number;
  rewind_dur_s?: number;
  reset?: string;
  shield_subject_to_25pct_cap?: boolean;
  notes?: string;
  /** Vashti Undertow: heal fraction of post-mitigation skill damage. */
  undertow?: number;
  /** Vashti rework: stronger heal and DR while standing in her own Tide. */
  undertow_tide?: number;
  undertow_tide_dr?: number;
  /** Mott Isolation. */
  isolation_r?: number;
  isolation_amp?: number;
  /** Pell Rhythm. */
  rhythm_as?: number;
  rhythm_max?: number;
  rhythm_reset_s?: number;
  /** Hobb Straw-Stuffed: auto damage taken reduction. */
  straw_dr?: number;
  /** Ivo Two Faces. */
  twofaces_dr?: number;
  twofaces_dur_s?: number;
  /** Wenna Hedgegrowth. */
  hedge_res?: number;
  hedge_dur_s?: number;
  /** Wave 2: Ostra Breakwater far-source DR. */
  breakwater_r?: number;
  breakwater_far?: number;
  breakwater_dr?: number;
  /** Wave 2: Garrow Ballast (displacement immunity during Breach travel). */
  ballast?: boolean;
  /** Wave 2: Tarq Grapple-Sure empower after W/R. */
  grapple_count?: number;
  grapple_dur_s?: number;
  grapple_bonus?: AbilityDamage;
  /** Wave 2: Corvan Links skill amp. */
  links_amp?: number;
  links_dur_s?: number;
  /** Wave 2: Quill Fold empower after any skill. */
  fold_count?: number;
  fold_dur_s?: number;
  fold_bonus?: AbilityDamage;
  /** Wave 2: Yarrow Gleaning amp vs taunted/Bound. */
  gleaning_amp?: number;
  /** Wave 2: Teodric Rust (AS + PRes shred per stack). */
  rust_as?: number;
  rust_pres?: number;
  rust_max?: number;
  rust_dur_s?: number;
  /** Wave 2: Tavi Salt Circle. */
  salt_circle_dr?: number;
  salt_tether?: number;
  /** Wave 2: Ves Updraft ally MS aura. */
  updraft_r?: number;
  updraft_ms?: number;
  /** Ysol Inner Peace: allies healed by Ysol gain this DR for the duration. */
  inner_peace_dr?: number;
  inner_peace_dur_s?: number;
  /** Wave 2: Fenwick Lantern-Lit. */
  lantern_lit_r?: number;
  lantern_lit_dur_s?: number;
  lantern_lit_amp?: number;
  /** Huntress Trophies: ATK fraction per champion kill (kept through death), max stacks. */
  trophy_atk?: number;
  trophy_max?: number;
  /** Maelis Prism Charge: seconds each auto attack takes off Q's remaining cooldown. */
  prism_q_cd_s?: number;
  /** Counter-play: apply "break" on enemy skill hits (optionally limited to specific skill slots). */
  skill_break?: { duration_s: number; school: School; skills?: Array<"Q" | "W" | "R"> };
  /** Counter-play: apply anti-heal ("grievous") on enemy skill hits. */
  skill_anti_heal?: { pct: number; duration_s: number; school: School };
  /** Counter-play: strip a fraction of target's shield on enemy skill hits before absorption. */
  skill_shield_break?: { frac: number; bonus_dmg?: number };
  /** Counter-play: apply resist shred ("shred") on enemy skill hits. */
  skill_shred?: { pct: number; duration_s: number; school: "physical" | "magic" | "both"; cc_school: School };
  /** Counter-play: live fenwick_lit mark from this champion reveals targets inside enemy smoke. */
  lit_reveals_smoke?: boolean;
}

export interface ChampKit {
  passive: PassiveDef;
  Q: AbilityDef;
  W: AbilityDef;
  R: AbilityDef;
}

export const KITS: Record<string, ChampKit> = {
  huntress: {
    passive: { name: "Trophies", unlock: "L1", off_under_break: false, trophy_atk: 0.025, trophy_max: 8 },
    Q: {
      name: "Keen Bolt",
      unlock: "L1",
      shape: "line",
      range: 8,
      length: 8,
      width: 0.5,
      pierce: "all",
      school: "physical",
      damage: { base: 110, atk: 0.8 },
      CD_s: 8,
      cast_s: 0.33,
      mark_dur_s: 4,
      mark_kind: "huntress",
      mark_auto_bonus: 0.15,
      special: ["pierce", "mark 4 s (does not consume)", "autos on a marked target deal +15%", "aim roll per target"],
    },
    W: {
      name: "Switchback",
      unlock: "L1",
      shape: "self_dash",
      range: 0,
      dash_tiles: 2,
      damage: "none",
      CD_s: 11,
      cast_s: 0.15,
    },
    R: {
      name: "Horizon Volley",
      unlock: "L5",
      shape: "cone",
      range: 8.5,
      angle_deg: 56,
      pierce: "all",
      school: "physical",
      damage: { base: 230, atk: 1.05 },
      CD_s: 55,
      cast_s: 0.6,
      mark_bonus: 1.35,
      mark_kind: "huntress",
      as_scaling: { cap: 1.5 },
      special: ["sweeping 56° arrow-fan barrage", "if target is marked: +35% damage, then consume mark", "damage scales with attack speed (x current / L1 base, cap x1.5)", "aim roll per target in cone"],
    },
  },

  maelis: {
    passive: { name: "Prism Charge", unlock: "L1", off_under_break: false, prism_q_cd_s: 0.35 },
    Q: {
      name: "Prism Split",
      unlock: "L1",
      shape: "line",
      range: 7.8,
      length: 7.8,
      width: 0.55,
      pierce: "all",
      school: "magic",
      damage: { base: 160, atk: 1.85 },
      CD_s: 7,
      cast_s: 0.3,
      special: ["pierce"],
    },
    W: {
      name: "Glass Veil",
      unlock: "L1",
      shape: "self_dash",
      range: 0,
      dash_tiles: 2.5,
      damage: "none",
      CD_s: 11,
      cast_s: 0.15,
      shield: { base: 80, pow: 0.4, duration_s: 2.5 },
      special: ["on cast: shield 80 + 40% POW for 2.5 s (skill-scaled) on self", "no CC"],
    },
    R: {
      name: "Duskburst",
      unlock: "L5",
      shape: "line",
      range: 9.5,
      length: 9.5,
      width: 1.5,
      pierce: "all",
      school: "magic",
      damage: { base: 350, atk: 2.35 },
      CD_s: 55,
      cast_s: 0.55,
      finisher: 0.2,
      kill_refund: 0.5,
      special: ["piercing prismatic laser beam", "finisher: raw × (1 + 0.20 × missing-HP fraction) per target", "a champion kill refunds 50% of the cooldown"],
    },
  },

  isra: {
    passive: {
      name: "Long Sight",
      unlock: "L1",
      off_under_break: true,
      far_tiles: 5.0,
      far_bonus: 0.08,
      notes: "Bonus damage at 5.0+ tiles (auto range 6.2)",
    },
    Q: {
      name: "Fuse Shot",
      unlock: "L1",
      shape: "circle_point",
      range: 8.5,
      radius: 1.4,
      school: "physical",
      damage: { base: 90, atk: 0.7 },
      CD_s: 8,
      cast_s: 0.3,
      land_delay_s: 1.0,
      special: ["lands after 1.0 s", "lead target current velocity at cast (simple linear lead)"],
    },
    W: {
      name: "Recoil Step",
      unlock: "L1",
      shape: "self_dash",
      range: 0,
      dash_tiles: 1.8,
      damage: "none",
      CD_s: 12,
      cast_s: 0.15,
    },
    R: {
      name: "Starfall Mortar",
      unlock: "L5",
      shape: "circle_point",
      range: 12,
      radius: 3.4,
      school: "physical",
      damage: { base: 145, atk: 0.75 },
      CD_s: 60,
      cast_s: 0.5,
      land_delay_s: 1.2,
      special: [
        "lands after 1.2 s",
        "sanctuary clip mandatory: land point and circle truncated at enemy pad; no damage in sanctuary tiles",
      ],
    },
  },

  sedge: {
    passive: {
      name: "Bog Wilt",
      unlock: "L1",
      off_under_break: true,
      skill_anti_heal: { pct: 0.45, duration_s: 4.0, school: "magic" },
    },
    Q: {
      name: "Lantern Sweep",
      unlock: "L1",
      shape: "circle_target",
      range: 5.5,
      radius: 2.2,
      school: "magic",
      damage: { base: 115, pow: 0.9 },
      CD_s: 6.8,
      cast_s: 0.28,
      special: ["primary target always hits; others in radius skillshot-rolled"],
    },
    W: {
      name: "Wickbind",
      unlock: "L1",
      shape: "line",
      range: 6.5,
      length: 6.5,
      width: 0.5,
      pierce: "all",
      school: "magic",
      damage: { base: 55, atk: 0.1, pow: 0.5 },
      CD_s: 12.5,
      cast_s: 0.3,
      cc: [{ kind: "root", category: "Bind", duration_s: 0.85, school: "magic" }],
      special: ["pierce"],
    },
    R: {
      name: "Mire Drowse",
      unlock: "L5",
      shape: "circle_point",
      range: 11,
      radius: 3.8,
      school: "magic",
      damage: { base: 85, pow: 0.45 },
      CD_s: 60,
      cast_s: 0.55,
      cc: [{ kind: "sleep", category: "Lock", duration_s: 2.8, school: "magic" }],
      hits_allies: true,
      special: [
        "hits enemies and allies except caster",
        "sleeping allies asleep (Ysol strong-dispel can remove)",
      ],
    },
  },

  torun: {
    passive: { name: "none" },
    Q: {
      name: "Shell-Slam",
      unlock: "L1",
      shape: "circle_target",
      range: 2.2,
      radius: 1.6,
      school: "magic",
      damage: { base: 105, atk: 0.2, pow: 0.4 },
      CD_s: 8.5,
      cast_s: 0.28,
      cc: [
        { kind: "knockup", category: "Lock", duration_s: 0.95, school: "magic" },
        { kind: "taunt", category: "Handicap", duration_s: 2.0, school: "magic" },
      ],
      special: ["both CC apply to enemies in radius", "primary always hits; others roll Aim"],
    },
    W: {
      name: "Sluice Ward",
      unlock: "L1",
      shape: "circle_ally",
      range: 6,
      radius: 1.2,
      damage: "none",
      CD_s: 12,
      cast_s: 0.2,
      shield: { base: 200, pow: 0.6, duration_s: 2.5 },
      special: [
        "shield 200 + 60% POW for 2.5 s (skill-scaled) on allies in radius (including self if centre)",
        "peel taunt 2.0 s on diver inside radius (enemy only)",
      ],
    },
    R: {
      name: "Lock-Tide",
      unlock: "L5",
      shape: "line",
      range: 8.2,
      length: 8.2,
      width: 2.4,
      pierce: "all",
      school: "magic",
      damage: { base: 135, atk: 0.15, pow: 0.5 },
      CD_s: 65,
      cast_s: 0.45,
      cc: [{ kind: "stun", category: "Lock", duration_s: 1.25, school: "magic" }],
      carry_allies: { flight_s: 0.5 },
      special: ["rolling sluice-gate tidal wave that stuns all enemies in its path", "allies in its path ride it to its end"],
    },
  },

  tolle: {
    passive: {
      name: "Well-Fed",
      unlock: "L1",
      off_under_break: true,
      wellfed_base: 25,
      wellfed_pct: 0.02,
      skill_scaled: false,
      combat_heal_multiplier: 0.75,
      notes: "One heal per application (Q stunning two targets heals twice)",
    },
    Q: {
      name: "Bucket Slam",
      unlock: "L1",
      shape: "circle_target",
      range: 2.2,
      radius: 1.6,
      school: "magic",
      damage: { base: 113, atk: 0.15, pow: 0.3 },
      CD_s: 9,
      cast_s: 0.28,
      cc: [{ kind: "stun", category: "Lock", duration_s: 0.9, school: "magic" }],
    },
    W: {
      name: "Draw Down",
      unlock: "L1",
      shape: "target",
      range: 6,
      radius: 0.0,
      radius_design_proposal: "0.0 selected unit only; engine fallback body 0.4 — not splash, not 1.2 ally ward",
      damage: "none",
      CD_s: 18,
      cast_s: 0.2,
      cc: [{ kind: "banish", category: "Lock", duration_s: 1.8, school: "magic" }],
    },
    R: {
      name: "Upwelling",
      unlock: "L5",
      shape: "circle_point",
      range: 7,
      radius: 3.4,
      school: "magic",
      damage: { base: 120, pow: 0.4 },
      CD_s: 70,
      cast_s: 0.4,
      land_delay_s: 0.8,
      cc: [{ kind: "knockup", category: "Lock", duration_s: 1.1, school: "magic" }],
      special: ["lands after 0.8 s"],
    },
  },

  helvar: {
    passive: {
      name: "Fracture",
      unlock: "L1",
      off_under_break: true,
      skill_shred: { pct: 0.2, duration_s: 4.0, school: "magic", cc_school: "magic" },
    },
    Q: {
      name: "Stoneverse",
      unlock: "L1",
      shape: "line",
      range: 8,
      length: 8,
      width: 0.6,
      pierce: "all",
      school: "magic",
      damage: { base: 100, pow: 0.9 },
      CD_s: 6.8,
      cast_s: 0.3,
      special: ["pierce"],
    },
    W: {
      name: "Faultline",
      unlock: "L1",
      shape: "line",
      range: 8.5,
      length: 8.5,
      width: 2.0,
      pierce: "all",
      school: "magic",
      damage: { base: 65, pow: 0.5 },
      CD_s: 11.5,
      cast_s: 0.4,
      cc: [{ kind: "root", category: "Bind", duration_s: 0.8, school: "magic" }],
      slow: { pct: 0.35, duration_s: 1.0, school: "magic" },
      special: ["pierce"],
    },
    R: {
      name: "Cliffwake",
      unlock: "L5",
      shape: "line",
      range: 9,
      length: 9,
      width: 2.2,
      pierce: "all",
      school: "magic",
      damage: { base: 230, pow: 1.15 },
      CD_s: 65,
      cast_s: 0.5,
      knockback: 2.2,
      special: ["knockback 2.2 tiles away from line origin (caster)", "displacement, not disable category", "pierce"],
    },
  },

  calder: {
    passive: { name: "none" },
    Q: {
      name: "Ashbreath",
      unlock: "L1",
      shape: "cone",
      range: 6.4,
      angle_deg: 60,
      school: "magic",
      damage: { base: 115, pow: 0.95 },
      CD_s: 6.5,
      cast_s: 0.28,
    },
    W: {
      name: "Smoke Drink",
      unlock: "L1",
      shape: "self",
      range: 0,
      radius: 0.0,
      damage: "none",
      CD_s: 15,
      cast_s: 0.2,
      heal: { base: 75, pow: 0.45 },
      smoke: { radius: 2.2, duration_s: 3 },
      notes: "authored circle self with no r; heals self; leaves a smoke cloud at the caster",
    },
    R: {
      name: "Ash Panic",
      unlock: "L5",
      shape: "cone",
      range: 7.2,
      angle_deg: 72,
      pierce: "all",
      school: "magic",
      damage: { base: 215, pow: 1.1 },
      CD_s: 58,
      cast_s: 0.45,
      cc: [{ kind: "fear", category: "Lock", duration_s: 1.6, school: "magic" }],
      special: ["sweeping volcanic cinder breath wave that fears all enemies in the cone"],
    },
  },

  kerrig: {
    passive: {
      name: "Sever",
      unlock: "L1",
      off_under_break: false,
      skill_break: { duration_s: 3.5, school: "physical", skills: ["Q", "R"] },
    },
    Q: {
      name: "Latch Line",
      unlock: "L1",
      shape: "line",
      range: 6.5,
      length: 6.5,
      width: 0.45,
      pierce: "first",
      school: "physical",
      damage: { base: 110, atk: 0.85 },
      CD_s: 6.5,
      cast_s: 0.28,
      cc: [{ kind: "leash", category: "Bind", duration_s: 2.8, school: "physical" }],
      mark_dur_s: 2.8,
      mark_kind: "kerrig",
      special: ["stops at first enemy", "mark 2.8 s (required by R)", "leash range 3.5 tiles"],
    },
    W: {
      name: "Spool Cut",
      unlock: "L1",
      shape: "circle_target",
      range: 1.8,
      radius: 1.2,
      school: "physical",
      damage: { base: 95, atk: 0.9 },
      CD_s: 7,
      cast_s: 0.12,
      slow: { pct: 0.3, duration_s: 0.8, school: "physical" },
    },
    R: {
      name: "Reeling Cut",
      unlock: "L5",
      shape: "streak",
      range: 5.5,
      dash_tiles: 5,
      school: "physical",
      damage: { base: 330, atk: 1.4, pow: 0.15 },
      CD_s: 42,
      cast_s: 0.45,
      needs_mark: true,
      mark_kind: "kerrig",
      finisher: 0.35,
      special: [
        "requires live mark on target (from Q)",
        "finisher: raw × (1 + 0.35 × missing-HP fraction)",
        "CD starts on windup (even if dash cancelled)",
        "on landed hit: 2.8 s commitment — no retreat/new dash until ends",
      ],
    },
  },

  mirren: {
    passive: {
      name: "Kiln-Cured",
      unlock: "L1",
      off_under_break: true,
      kiln_amp: 0.12,
    },
    Q: {
      name: "Glaze Spit",
      unlock: "L1",
      shape: "circle_target",
      range: 6,
      radius: 1.6,
      school: "magic",
      damage: { base: 115, pow: 0.9 },
      CD_s: 7,
      cast_s: 0.28,
    },
    W: {
      name: "Jarring",
      unlock: "L1",
      shape: "target",
      range: 6,
      radius: 0.0,
      radius_design_proposal: "0.0 selected unit only; body 0.4 if required; do not splash",
      damage: "none",
      CD_s: 15,
      cast_s: 0.25,
      cc: [{ kind: "hex", category: "Lock", duration_s: 1.6, school: "magic" }],
      slow: { pct: 0.35, duration_s: 1.6, school: "magic" },
      hex_from_caster: true,
      special: ["preferred target: enemy carry (ADC slot, else highest damage dealer)"],
    },
    R: {
      name: "Kiln Chorus",
      unlock: "L5",
      shape: "target",
      range: 8,
      school: "magic",
      damage: { base: 150, pow: 0.75 },
      CD_s: 70,
      cast_s: 0.55,
      cc: [{ kind: "hex", category: "Lock", duration_s: 1.5, school: "magic" }],
      hex_from_caster: true,
      chain: { bounces: 3, range: 4.5, damage_pct: 0.85, apply_cc: true },
      special: ["bounces to up to 3 additional enemies within 4.5 tiles for 85% damage + hex", "Kiln-Cured applies to every enemy hexed by R"],
    },
  },

  rhedan: {
    passive: {
      name: "Hullbreaker",
      unlock: "L1",
      off_under_break: true,
      skill_shield_break: { frac: 1.0, bonus_dmg: 0.2 },
    },
    Q: {
      name: "Tide-Cleave",
      unlock: "L1",
      shape: "cone_target",
      range: 3,
      angle_deg: 70,
      school: "physical",
      damage: { base: 135, atk: 0.75 },
      CD_s: 7,
      cast_s: 0.25,
      special: ["primary always hits; others in cone roll Aim"],
    },
    W: {
      name: "Wake Hook",
      unlock: "L1",
      shape: "line",
      range: 5.5,
      length: 5.5,
      width: 0.5,
      pierce: "first",
      school: "physical",
      damage: { base: 68, atk: 0.3 },
      CD_s: 12,
      cast_s: 0.3,
      cc: [{ kind: "root", category: "Bind", duration_s: 1.05, school: "physical" }],
      pull: 4,
      special: ["stops at first enemy", "pull 4 tiles toward Rhedan (displacement)"],
    },
    R: {
      name: "Keelbreak",
      unlock: "L5",
      shape: "streak",
      range: 5.0,
      dash_tiles: 5.0,
      knockback: 1.5,
      school: "physical",
      damage: { base: 225, atk: 0.9 },
      CD_s: 50,
      cast_s: 0.4,
      cc: [{ kind: "knockup", category: "Lock", duration_s: 1.8, school: "physical" }],
      special: ["battering-ram keel charge onto target, knocking them up and back"],
    },
  },

  brannoch: {
    passive: {
      name: "Bedrock",
      unlock: "L1",
      off_under_break: true,
      bedrock_hp: 0.5,
      bedrock_res: 20,
      notes: "Not included in snapshot eHP column (unbuffed)",
    },
    Q: {
      name: "Quarry Throw",
      unlock: "L1",
      shape: "line",
      range: 6.5,
      length: 6.5,
      width: 0.6,
      pierce: "all",
      school: "physical",
      damage: { base: 188, atk: 0.65 },
      CD_s: 8,
      cast_s: 0.3,
      slow: { pct: 0.35, duration_s: 2.25, school: "physical" },
      special: ["pierce"],
    },
    W: {
      name: "Cairn Toss",
      unlock: "L1",
      shape: "streak",
      range: 3.5,
      school: "physical",
      damage: { base: 135, atk: 0.45 },
      CD_s: 12,
      cast_s: 0.2,
      cc: [{ kind: "knockup", category: "Lock", duration_s: 0.9, school: "physical" }],
      throw_ally: { ally_range: 2.5, range: 6, flight_s: 0.5, land_radius: 1.5 },
      special: ["throws a nearby ally to the target; with no ally in reach, dashes to target"],
    },
    R: {
      name: "Stonefast",
      unlock: "L5",
      shape: "circle_self",
      range: 2.6,
      radius: 2.6,
      school: "magic",
      damage: { base: 255, atk: 0.2, pow: 0.45 },
      CD_s: 60,
      cast_s: 0.4,
      cc: [
        {
          kind: "stun",
          category: "Lock",
          duration_s: 3.2,
          school: "magic",
          petrify: true,
        },
      ],
      special: ["hits enemies in radius", "petrify tag: stun + 25% damage reduction on petrified unit"],
    },
  },

  ysol: {
    passive: {
      name: "Inner Peace",
      unlock: "L1",
      off_under_break: true,
      inner_peace_dr: 0.1,
      inner_peace_dur_s: 2.0,
      notes: "Off under Break.",
    },
    Q: {
      name: "Kiln Bell",
      unlock: "L1",
      shape: "cone_target",
      range: 7.2,
      angle_deg: 80,
      school: "magic",
      damage: { base: 55, pow: 0.35 },
      CD_s: 9.5,
      cast_s: 0.3,
      cc: [{ kind: "silence", category: "Handicap", duration_s: 1.0, school: "magic" }],
      heal: { base: 45, pow: 0.3 },
      special: [
        "rings the bell in a cone: heals Ysol and every allied champion in the cone",
        "healed allies also gain Inner Peace",
        "silences enemies for 1.0 s",
      ],
    },
    W: {
      name: "Karmic Debt",
      unlock: "L1",
      shape: "circle_point",
      range: 6.5,
      radius: 2.4,
      school: "magic",
      damage: { base: 50, pow: 0.3 },
      CD_s: 15,
      cast_s: 0.3,
      slow: { pct: 0.25, duration_s: 2.5, school: "magic" },
      weaken: { pct: 0.2, duration_s: 3.5 },
      special: [
        "enemies in the circle are slowed 25% for 2.5 s",
        "and deal 20% less damage (basics and skills) for 3.5 s",
      ],
    },
    R: {
      name: "Great Vow",
      unlock: "L5",
      shape: "self",
      range: 0,
      global_ally: true,
      damage: "none",
      CD_s: 75,
      cast_s: 0.45,
      heal: { base: 80, pow: 0.35 },
      dispel: "strong",
      ally_dr: { pct: 0.2, duration_s: 3.5 },
      ally_ms_buff: { pct: 0.25, duration_s: 3.5, radius: 0 },
      special: [
        "global: heals, strong-dispels, and buffs every living allied champion anywhere on the map",
        "allies gain 20% damage reduction and +25% move speed for 3.5 s",
      ],
    },
  },

  saelo: {
    passive: {
      name: "Rewound Moment",
      unlock: "L1",
      off_under_break: true,
      rewind_hp: 0.3,
      rewind_shield: 0.25,
      rewind_dur_s: 2.5,
      skill_scaled: false,
      reset: "out of any declared fight for 8.0 s (death does not reset mid-fight)",
      shield_subject_to_25pct_cap: true,
    },
    Q: {
      name: "Second Hand",
      unlock: "L1",
      shape: "line",
      range: 7,
      length: 7,
      width: 0.5,
      pierce: "all",
      school: "magic",
      damage: { base: 105, pow: 0.8 },
      CD_s: 8,
      cast_s: 0.3,
      slow: { pct: 0.3, duration_s: 1.2, school: "magic" },
      special: ["pierce"],
    },
    W: {
      name: "Unwind",
      unlock: "L1",
      shape: "ally_target",
      range: 6.5,
      radius: 0.0,
      radius_design_proposal: "v1 default 0.0; alt r=1.2 (Ysol parity) — do not silently take alternative",
      damage: "none",
      CD_s: 14,
      cast_s: 0.25,
      allow_self: true,
      heal: { base: 65, pow: 0.35 },
      dispel: "basic",
      special: ["heal 65 + 35% POW (skill-scaled, combat ×0.75)", "basic dispel on target"],
    },
    R: {
      name: "Still Hour",
      unlock: "L5",
      shape: "circle_point",
      range: 8,
      radius: 2.4,
      school: "magic",
      damage: { base: 90, pow: 0.45 },
      CD_s: 85,
      cast_s: 0.7,
      cc: [{ kind: "timestop", category: "Lock", duration_s: 2.0, school: "magic" }],
      hits_allies: true,
      special: [
        "hits enemies and allies in radius except caster",
        "time-stop does not pierce Spellward",
      ],
    },
  },

  vashti: {
    passive: {
      name: "Undertow",
      unlock: "L1",
      off_under_break: true,
      undertow: 0.08,
      undertow_tide: 0.14,
      undertow_tide_dr: 0.12,
      combat_heal_multiplier: 0.75,
      skill_scaled: false,
    },
    Q: {
      name: "Riptide Spin",
      unlock: "L1",
      shape: "circle_self",
      range: 0,
      radius: 2.0,
      school: "physical",
      damage: { base: 113, atk: 0.6 },
      CD_s: 6,
      cast_s: 0.2,
      pull: 0.5,
      tide_pool: { radius: 2.0, duration_s: 2.5 },
      special: [
        "self-centred r2.0 whirlpool ring pulls enemies 0.5 tiles inward",
        "leaves a Tide Pool for 2.5 s",
      ],
    },
    W: {
      name: "Surge",
      unlock: "L1",
      shape: "streak",
      range: 4,
      school: "physical",
      damage: { base: 98, atk: 0.55 },
      CD_s: 10,
      cast_s: 0.15,
      slow: { pct: 0.25, duration_s: 1.5, school: "physical" },
      wave_wake: { width: 1.2, duration_s: 1.5, knock_aside: 0.4, ms_pct: 0.15 },
      special: [
        "rides a wavecrest up to 4 tiles to the target",
        "other enemies along the path are shoved aside",
        "leaves a Wake Tide for 1.5 s: Vashti gains +15% move speed",
      ],
    },
    R: {
      name: "Tidal Wave",
      unlock: "L5",
      shape: "line",
      range: 9,
      length: 9,
      width: 3.4,
      school: "physical",
      damage: { base: 140, atk: 0.8 },
      CD_s: 70,
      cast_s: 0.4,
      cc: [{ kind: "knockup", category: "Lock", duration_s: 0.65, school: "physical" }],
      slow: { pct: 0.5, duration_s: 2.0, school: "physical" },
      tidal_wave: {
        width: 3.4,
        speed: 8,
        corridor_duration_s: 2.5,
        corridor_enemy_slow_pct: 0.2,
        corridor_ally_ms_pct: 0.15,
      },
      special: [
        "9-tile x 3.4-tile Tidal Wave travels forward, knocking up and slowing enemies hit",
        "leaves a Flooded Current for 2.5 s: enemies inside are slowed 20%, allies gain +15% move speed",
      ],
    },
  },

  ivo: {
    passive: {
      name: "Two Faces",
      unlock: "L1",
      off_under_break: true,
      twofaces_dr: 0.2,
      twofaces_dur_s: 3.0,
    },
    Q: {
      name: "Double Cut",
      unlock: "L1",
      shape: "cone_target",
      range: 3,
      angle_deg: 70,
      school: "physical",
      damage: { base: 158, atk: 0.85 },
      CD_s: 7,
      cast_s: 0.25,
      special: ["primary always hits; others roll Aim"],
    },
    W: {
      name: "Feint Step",
      unlock: "L1",
      shape: "streak",
      range: 4.5,
      school: "physical",
      damage: { base: 83, atk: 0.45 },
      CD_s: 11,
      cast_s: 0.15,
      slow: { pct: 0.3, duration_s: 1.5, school: "physical" },
    },
    R: {
      name: "Turncoat",
      unlock: "L5",
      shape: "target",
      range: 6.0,
      school: "physical",
      damage: { base: 188, atk: 0.7 },
      CD_s: 55,
      cast_s: 0.45,
      swap: true,
      ally_dr: { pct: 0.2, duration_s: 3 },
      cc: [{ kind: "root", category: "Bind", duration_s: 1.8, school: "physical" }],
      special: [
        "swap positions on landing tick",
        "does not cancel target windup (R8-2)",
        "illegal on target in its own sanctuary",
      ],
    },
  },

  mott: {
    passive: {
      name: "Isolation",
      unlock: "L1",
      off_under_break: true,
      isolation_r: 3.0,
      isolation_amp: 0.15,
    },
    Q: {
      name: "Pounce",
      unlock: "L1",
      shape: "streak",
      range: 5.2,
      school: "physical",
      damage: { base: 85, atk: 0.65 },
      CD_s: 6.5,
      cast_s: 0.12,
    },
    W: {
      name: "Rake",
      unlock: "L1",
      shape: "circle_target",
      range: 1.8,
      radius: 1.4,
      school: "physical",
      damage: { base: 90, atk: 0.8 },
      CD_s: 7,
      cast_s: 0.15,
    },
    R: {
      name: "Lights Out",
      unlock: "L5",
      shape: "streak",
      range: 6.2,
      school: "physical",
      damage: { base: 220, atk: 1.05 },
      CD_s: 38,
      cast_s: 0.4,
      finisher: 0.3,
      cc: [{ kind: "silence", category: "Handicap", duration_s: 1.0, school: "physical" }],
      special: ["silence cancels a windup"],
    },
  },

  pell: {
    passive: {
      name: "Rhythm",
      unlock: "L1",
      off_under_break: true,
      rhythm_as: 0.06,
      rhythm_max: 5,
      rhythm_reset_s: 2.5,
    },
    Q: {
      name: "Skip Shot",
      unlock: "L1",
      shape: "line",
      range: 7,
      length: 7,
      width: 0.5,
      pierce: "first",
      school: "physical",
      damage: { base: 70, atk: 0.55 },
      CD_s: 7,
      cast_s: 0.3,
      ricochet: {
        range: 3,
        damage_pct: 0.6,
        stack_tiers: [
          { min_stacks: 0, pcts: [0.6] },
          { min_stacks: 3, pcts: [0.6, 0.4] },
          { min_stacks: 5, pcts: [0.6, 0.45, 0.3] },
        ],
        refresh_rhythm_timer: true,
      },
      special: [
        "stops at first enemy; ricochets scale with Rhythm: 0-2 stacks 1 bounce (60%), 3-4 stacks 2 (60%/40%), 5 stacks 3 (60%/45%/30%)",
        "hitting her Rhythm target refreshes the 2.5 s decay timer without changing stacks",
      ],
    },
    W: {
      name: "Brace",
      unlock: "L1",
      shape: "self",
      range: 0,
      damage: "none",
      CD_s: 14,
      cast_s: 0.1,
      as_buff: { pct: 0.3, duration_s: 4, dr_pct: 0.15, freeze_rhythm: true },
      special: [
        "casts only with an enemy in auto range",
        "gains 15% damage reduction while braced",
        "Rhythm's decay timer is frozen while braced; the first auto after Brace refreshes it",
      ],
    },
    R: {
      name: "Ricochet Gallery",
      unlock: "L5",
      shape: "line",
      range: 10,
      length: 10,
      width: 0.8,
      pierce: "first",
      school: "physical",
      damage: { base: 80, atk: 0.45 },
      CD_s: 60,
      cast_s: 0.4,
      ricochet_gallery: {
        lock_duration_s: 2.5,
        chain_radius: 4,
        extra_targets: 2,
        base_shots: 5,
        shots_per_stack: 1,
        max_stacks: 5,
        duration_s: 1.8,
        shot_damage: { base: 14, atk: 0.12 },
        slow_pct: 0.3,
        slow_at_stacks: 5,
        fallback_radius: 1.8,
        fallback_pct: 0.7,
      },
      special: [
        "fires a 10-tile Lock-Key skillshot (0.8t wide) that stops at the first enemy champion",
        "Lock-Key Locks the target and up to 2 nearby enemy champions within 4 tiles for 2.5 s",
        "spends all Rhythm stacks: 5 gallery shots +1 per stack spent (5-10), each ricocheting through every Locked target",
        "at 5 stacks spent, Locked enemies are also slowed 30% for the Gallery",
        "Pell can move and basic-attack freely during the Gallery",
        "if Lock-Key hits no champion, it bursts at max range (r 1.8) for 70% damage and does not spend Rhythm",
      ],
    },
  },

  hobb: {
    passive: {
      name: "Straw-Stuffed",
      unlock: "L1",
      off_under_break: true,
      straw_dr: 0.2,
    },
    Q: {
      name: "Pitchfork Toss",
      unlock: "L1",
      shape: "line",
      range: 6,
      length: 6,
      width: 0.5,
      pierce: "first",
      school: "physical",
      damage: { base: 90, atk: 0.25, pow: 0.25 },
      CD_s: 10,
      cast_s: 0.3,
      slow: { pct: 0.35, duration_s: 1.2, school: "physical" },
    },
    W: {
      name: "Straw Double",
      unlock: "L1",
      shape: "circle_point",
      range: 6,
      radius: 2.4,
      damage: "none",
      CD_s: 16,
      cast_s: 0.3,
      decoy: {
        hp: 380,
        pres: 30,
        mres: 30,
        duration_s: 4.0,
        body_r: 0.4,
        taunt_r: 2.4,
        taunt_s: 1.3,
      },
      special: ["plants scarecrow decoy; taunt enemies in r 2.4"],
    },
    R: {
      name: "Reaping Ring",
      unlock: "L5",
      shape: "circle_self",
      range: 0,
      radius: 2.8,
      school: "magic",
      damage: { base: 165, pow: 0.4 },
      CD_s: 65,
      cast_s: 0.5,
      pull: 1.5,
      teleport_to_decoy: { range: 8 },
      cc: [{ kind: "stun", category: "Lock", duration_s: 0.8, school: "magic" }],
      special: ["teleport to decoy if alive within 8, then pull + stun"],
    },
  },

  wenna: {
    passive: {
      name: "Hedgegrowth",
      unlock: "L1",
      off_under_break: true,
      hedge_res: 10,
      hedge_dur_s: 3.0,
    },
    Q: {
      name: "Thornlash",
      unlock: "L1",
      shape: "line",
      range: 7.0,
      length: 7.0,
      width: 0.5,
      pierce: "first",
      school: "magic",
      damage: { base: 65, pow: 0.45 },
      CD_s: 5.5,
      cast_s: 0.3,
      slow: { pct: 0.35, duration_s: 1.2, school: "magic" },
      conditional_root: { ally_range: 2.5, duration_s: 2, school: "magic" },
      special: ["root if target within 2.5 of a Wenna ally; else slow"],
    },
    W: {
      name: "Hedge Ward",
      unlock: "L1",
      shape: "ally_target",
      range: 6.5,
      damage: "none",
      CD_s: 12,
      cast_s: 0.15,
      allow_self: true,
      spellward_s: 2,
      dispel: "strong",
      special: ["Spellward 2 s (R8-7); strong dispel on apply"],
    },
    R: {
      name: "Bramble Sanctuary",
      unlock: "L5",
      shape: "circle_ally",
      range: 7,
      radius: 2.6,
      school: "magic",
      damage: { base: 90, pow: 0.5 },
      CD_s: 45,
      cast_s: 0.35,
      heal: { base: 95, pow: 0.45 },
      shield: { base: 120, pow: 0.4, duration_s: 3 },
      ally_dr: { pct: 0.2, duration_s: 3 },
      knockback: 2.0,
      cc: [{ kind: "root", category: "Bind", duration_s: 1.2, school: "magic" }],
      special: ["allies heal + shield + DR; enemies knocked back, rooted & damaged"],
    },
  },

  ostra: {
    passive: {
      name: "Breakwater",
      unlock: "L1",
      off_under_break: true,
      breakwater_r: 2.0,
      breakwater_far: 4.0,
      breakwater_dr: 0.08,
    },
    Q: {
      name: "Shoal Shove",
      unlock: "L1",
      shape: "circle_target",
      range: 2.2,
      radius: 1.4,
      school: "magic",
      damage: { base: 128, atk: 0.2, pow: 0.4 },
      CD_s: 9,
      cast_s: 0.25,
      knockback: 1.2,
      slow: { pct: 0.3, duration_s: 1.0, school: "magic" },
      special: ["primary always hits; knockback away from Ostra"],
    },
    W: {
      name: "Stand Guard",
      unlock: "L1",
      shape: "ally_target",
      range: 5.5,
      damage: "none",
      CD_s: 15,
      cast_s: 0.15,
      stop_short_tiles: 1.0,
      shield: { base: 85, pow: 0.3, duration_s: 3.0, max_hp: 0.03, max_hp_from_caster: true },
      shield_caster_too: true,
      taunt_on_arrival: { radius: 1.8, duration_s: 1.0, school: "physical" },
      special: ["streak stop 1.0 short on enemy-facing side; both shielded"],
    },
    R: {
      name: "Seawall",
      unlock: "L5",
      shape: "circle_self",
      range: 0,
      radius: 3.0,
      school: "magic",
      damage: { base: 135, pow: 0.4 },
      CD_s: 70,
      cast_s: 0.4,
      pull_in_r: 1.0,
      slow: { pct: 0.3, duration_s: 3.0, school: "magic" },
      outside_circle_dr: { pct: 0.15, duration_s: 3.0, radius: 3.0 },
      field_duration_s: 3.0,
      special: ["fixed ring; pulls enemies in to within 1.0 of centre at rise only; no projectile block"],
    },
  },

  garrow: {
    passive: {
      name: "Ballast",
      unlock: "L1",
      off_under_break: true,
      ballast: true,
    },
    Q: {
      name: "Mooring Swing",
      unlock: "L1",
      shape: "cone_target",
      range: 2.6,
      angle_deg: 90,
      school: "physical",
      damage: { base: 98, atk: 0.45 },
      CD_s: 7,
      cast_s: 0.25,
      slow: { pct: 0.3, duration_s: 1.5, school: "physical" },
      special: ["primary always hits; others roll Aim"],
    },
    W: {
      name: "Anchor Drop",
      unlock: "L1",
      shape: "circle_self",
      range: 0,
      radius: 2.0,
      school: "physical",
      damage: { base: 105, atk: 0.3 },
      CD_s: 11,
      cast_s: 0.3,
      slow: { pct: 0.35, duration_s: 2.25, school: "physical" },
      shield: { base: 120, pow: 0, duration_s: 2.5, max_hp: 0.04 },
      special: ["shield on self; %HP not skill-scaled"],
    },
    R: {
      name: "Breach",
      unlock: "L5",
      shape: "circle_point",
      range: 5.0,
      radius: 0,
      school: "physical",
      damage: { base: 165, atk: 0.5 },
      CD_s: 60,
      cast_s: 0.4,
      dash_to_point: true,
      path_width: 1.6,
      knock_aside: 1.5,
      slow: { pct: 0.3, duration_s: 6, school: "physical" },
      ally_ms_buff: { pct: 0.2, duration_s: 2.5, radius: 3.0 },
      special: ["path body-touch; knock-aside; Ballast travel ticks 5–8"],
    },
  },

  tarq: {
    passive: {
      name: "Grapple-Sure",
      unlock: "L1",
      off_under_break: true,
      grapple_count: 2,
      grapple_dur_s: 3.0,
      grapple_bonus: { base: 25, atk: 0.2, target_max_hp: 0.06 },
    },
    Q: {
      name: "Hook Bolt",
      unlock: "L1",
      shape: "line",
      range: 6.0,
      length: 6.0,
      width: 0.5,
      pierce: "first",
      school: "physical",
      damage: { base: 100, atk: 0.8 },
      CD_s: 8,
      cast_s: 0.3,
      cd_refund: { skill: "W", seconds: 4, on_champ_hit: true },
      special: ["stops at first enemy; champ hit refunds 4 s W CD"],
    },
    W: {
      name: "Rope Swing",
      unlock: "L1",
      shape: "self_dash",
      range: 0,
      dash_tiles: 3.0,
      damage: "none",
      CD_s: 12,
      cast_s: 0.15,
      empower_autos: { count: 2, duration_s: 3.0, bonus: { base: 25, atk: 0.2, target_max_hp: 0.06 } },
      special: ["starts Grapple-Sure"],
    },
    R: {
      name: "Free Fall",
      unlock: "L5",
      shape: "circle_point",
      range: 5.0,
      radius: 2.2,
      school: "physical",
      damage: { base: 220, atk: 1.1 },
      CD_s: 55,
      cast_s: 0.35,
      dash_to_point: true,
      empower_autos: { count: 2, duration_s: 3.0, bonus: { base: 25, atk: 0.2, target_max_hp: 0.06 } },
      special: ["leap to point; landing ring; starts Grapple-Sure"],
    },
  },

  corvan: {
    passive: {
      name: "Links",
      unlock: "L1",
      off_under_break: true,
      links_amp: 0.08,
      links_dur_s: 4.0,
    },
    Q: {
      name: "Chain Sweep",
      unlock: "L1",
      shape: "cone_target",
      range: 3.2,
      angle_deg: 60,
      school: "physical",
      damage: { base: 143, atk: 0.75 },
      CD_s: 7,
      cast_s: 0.25,
      slow: { pct: 0.3, duration_s: 0.8, school: "physical" },
      special: ["primary always hits"],
    },
    W: {
      name: "Slip Chain",
      unlock: "L1",
      shape: "streak",
      range: 4.0,
      school: "physical",
      damage: { base: 98, atk: 0.5 },
      CD_s: 11,
      cast_s: 0.15,
      shield: { base: 50, pow: 0, duration_s: 2.5, max_hp: 0.06 },
      special: ["shield on arrival; %HP not skill-scaled"],
    },
    R: {
      name: "Gallows Chain",
      unlock: "L5",
      shape: "target",
      range: 4.5,
      school: "physical",
      damage: { base: 225, atk: 0.8 },
      CD_s: 60,
      cast_s: 0.35,
      ballistic_missile: { speed: 18 },
      pair_chain: {
        duration_s: 3.2,
        leash: 2.0,
        mirror_pct: 0.1,
        search_r: 4.0,
        solo_root_s: 1.6,
      },
      special: ["missile arrival chooses 2nd target; 10% mirror"],
    },
  },

  quill: {
    passive: {
      name: "Fold",
      unlock: "L1",
      off_under_break: true,
      fold_count: 1,
      fold_dur_s: 3.0,
      fold_bonus: { base: 0, atk: 0.5 },
    },
    Q: {
      name: "Paper Step",
      unlock: "L1",
      shape: "streak",
      range: 5.5,
      school: "physical",
      damage: { base: 110, atk: 0.85 },
      CD_s: 6.8,
      cast_s: 0.15,
      empower_autos: { count: 1, duration_s: 3.0, bonus: { base: 0, atk: 0.5 } },
      special: ["path ignores units; starts Fold"],
    },
    W: {
      name: "Ink Cloud",
      unlock: "L1",
      shape: "circle_self",
      range: 0,
      radius: 1.8,
      school: "physical",
      damage: { base: 60, atk: 0.45 },
      CD_s: 13,
      cast_s: 0.2,
      cc: [{ kind: "blind", category: "Handicap", duration_s: 1.6, school: "physical" }],
      empower_autos: { count: 1, duration_s: 3.0, bonus: { base: 0, atk: 0.5 } },
      special: ["starts Fold"],
    },
    R: {
      name: "Thousand Folds",
      unlock: "L5",
      shape: "circle_self",
      range: 0,
      radius: 2.6,
      school: "physical",
      damage: { base: 80, atk: 0.7 },
      CD_s: 50,
      cast_s: 0.2,
      phased: { duration_s: 1.2, hit_delays_s: [0.6, 1.0, 1.4] },
      empower_autos: { count: 1, duration_s: 3.0, bonus: { base: 0, atk: 0.5 } },
      special: ["3 hits; phased ticks 2–13; starts Fold"],
    },
  },

  yarrow: {
    passive: {
      name: "Gleaning",
      unlock: "L1",
      off_under_break: true,
      gleaning_amp: 0.12,
    },
    Q: {
      name: "Sheaf Volley",
      unlock: "L1",
      shape: "cone",
      range: 5.8,
      angle_deg: 40,
      school: "physical",
      damage: { base: 130, atk: 0.9 },
      CD_s: 7.5,
      cast_s: 0.3,
      special: ["Aim per target"],
    },
    W: {
      name: "Hedge Hop",
      unlock: "L1",
      shape: "self_dash",
      range: 0,
      dash_tiles: 2.0,
      damage: "none",
      CD_s: 13,
      cast_s: 0.15,
      empower_autos: { count: 1, duration_s: 3.0, bonus: { base: 0, atk: 0.4 } },
      special: ["next auto +40% ATK"],
    },
    R: {
      name: "Harvest Moon",
      unlock: "L5",
      shape: "self",
      range: 0,
      damage: "none",
      CD_s: 60,
      cast_s: 0.1,
      harvest_moon: {
        as_pct: 0.4,
        duration_s: 3.0,
        warded_duration_s: 4.0,
        splash: { base: 20, atk: 0.15 },
        splash_r: 1.2,
      },
      special: ["+40% AS; auto splash; ward extends to 4.0 s"],
    },
  },

  teodric: {
    passive: {
      name: "Rust",
      unlock: "L1",
      off_under_break: true,
      rust_as: 0.06,
      rust_pres: 0.05,
      rust_max: 3,
      rust_dur_s: 4.0,
    },
    Q: {
      name: "Rust Bite",
      unlock: "L1",
      shape: "target",
      range: 2.4,
      school: "physical",
      damage: { base: 165, atk: 0.9 },
      CD_s: 8.5,
      cast_s: 0.2,
      cc: [{ kind: "disarm", category: "Handicap", duration_s: 1.2, school: "physical" }],
      rust_stacks: 1,
      rust_shatter: {
        min_stacks: 3,
        bonus_dmg: { base: 75, atk: 0.45 },
        slow: { pct: 0.3, duration_s: 1.5, school: "physical" },
        consume: true,
      },
      special: [
        "applies 1 stack of Rust",
        "vs Rusted (3 stacks): Rust Shatter deals bonus damage + 30% slow 1.5 s and consumes stacks",
      ],
    },
    W: {
      name: "Oathguard",
      unlock: "L1",
      shape: "self",
      range: 0,
      damage: "none",
      CD_s: 13,
      cast_s: 0.1,
      shield: { base: 45, pow: 0, duration_s: 3.0, max_hp: 0.1 },
      slow_strip_only: true,
      self_ms_buff: { pct: 0.25, duration_s: 2.0 },
      rust_thorns: { duration_s: 3.0 },
      special: [
        "removes slows only; not a basic dispel",
        "+25% MS for 2.0 s",
        "enemies auto-attacking the shield gain 1 stack of Rust",
      ],
    },
    R: {
      name: "Corrode",
      unlock: "L5",
      shape: "cone",
      range: 4.0,
      angle_deg: 70,
      school: "physical",
      damage: { base: 260, atk: 1.05 },
      CD_s: 55,
      cast_s: 0.4,
      cc: [{ kind: "disarm", category: "Handicap", duration_s: 2.4, school: "physical" }],
      rust_stacks: 2,
      rust_rupture: {
        min_stacks: 3,
        bonus_mult: 0.25,
        shield_break_frac: 0.5,
      },
      special: [
        "Aim per target",
        "applies 2 stacks of Rust",
        "vs Rusted (3 stacks): +25% damage and strips 50% of active shields",
      ],
    },
  },

  tavi: {
    passive: {
      name: "Salt Circle",
      unlock: "L1",
      salt_tether: 5.0,
      salt_circle_dr: 0.1,
      off_under_break: true,
      notes: "tether drawback always on; 10% DR inside own field off under Break",
    },
    Q: {
      name: "Brine Lash",
      unlock: "L1",
      shape: "cone",
      range: 4.6,
      angle_deg: 60,
      school: "magic",
      damage: { base: 120, pow: 0.95 },
      CD_s: 6.5,
      cast_s: 0.28,
      field_form: {
        field_kinds: ["salt_ring", "tide_circle"],
        shape: "circle_self",
        radius: 3.4,
        damage: { base: 100, pow: 0.8 },
        slow: { pct: 0.2, duration_s: 1.0, school: "magic" },
        require_enemy_in_radius: true,
      },
      special: [
        "Aim per target",
        "inside her own salt field: Tide Sweep ring r 3.4 (no Aim roll, 20% slow 1.0 s)",
      ],
    },
    W: {
      name: "Salt Ring",
      unlock: "L1",
      shape: "circle_point",
      range: 5.0,
      radius: 2.0,
      school: "magic",
      damage: { base: 22, pow: 0.15 },
      CD_s: 12,
      cast_s: 0.3,
      damage_on_land: false,
      fixed_pulse: true,
      pulse_count: 3,
      pulse_interval_s: 0.5,
      field_duration_s: 1.5,
      salt_tether: 5.0,
      slow: { pct: 0.2, duration_s: 1.5, school: "magic" },
      ground_on_pulse: { duration_s: 1.0, school: "magic" },
      special: ["land visual+slow only; pulses at 800/1300/1800 ms", "grounded 1.0 s on pulse"],
    },
    R: {
      name: "Tide-Circle",
      unlock: "L5",
      shape: "circle_point",
      range: 5.0,
      radius: 2.8,
      school: "magic",
      damage: { base: 140, pow: 0.7 },
      CD_s: 70,
      cast_s: 0.5,
      cage_leash: { duration_s: 2.4, radius: 2.8 },
      salt_tether: 5.0,
      field_duration_s: 2.4,
      special: ["caged Bind at land; tether ends field"],
    },
  },

  ves: {
    passive: {
      name: "Updraft",
      unlock: "L1",
      off_under_break: true,
      updraft_r: 3.0,
      updraft_ms: 0.08,
    },
    Q: {
      name: "Gust",
      unlock: "L1",
      shape: "cone",
      range: 5.0,
      angle_deg: 70,
      school: "magic",
      damage: { base: 50, pow: 0.4 },
      CD_s: 5,
      cast_s: 0.28,
      knockback: 1.5,
      special: ["knockback away from Ves"],
    },
    W: {
      name: "Tailwind",
      unlock: "L1",
      shape: "ally_target",
      range: 6.5,
      allow_self: true,
      damage: "none",
      CD_s: 6.5,
      cast_s: 0.2,
      heal: { base: 100, pow: 0.35 },
      ally_ms_buff: { pct: 0.35, duration_s: 2.5, radius: 0 },
      leap_boost: { duration_s: 4, dist_mult: 2, knockup_r: 1.5, knockup_s: 0.5 },
      dispel: "basic",
      special: ["heal + MS + basic dispel; self allowed"],
    },
    R: {
      name: "Eye of the Gale",
      unlock: "L5",
      shape: "circle_point",
      range: 8,
      radius: 3.2,
      school: "magic",
      damage: { base: 18, pow: 0.12 },
      CD_s: 35,
      cast_s: 0.5,
      fixed_pulse: true,
      pulse_count: 8,
      pulse_interval_s: 0.5,
      field_duration_s: 4.0,
      motor_drift: { speed: 1.0, duration_s: 4.0 },
      slow: { pct: 0.7, duration_s: 6.0, school: "magic" },
      ground_on_pulse: { duration_s: 0.8, school: "magic" },
      special: ["8 pulses; drift is Motor velocity not displacement", "grounded 0.8 s on pulse"],
    },
  },

  fenwick: {
    passive: {
      name: "Lantern-Lit",
      unlock: "L1",
      off_under_break: true,
      lantern_lit_r: 3.0,
      lantern_lit_dur_s: 3.5,
      lantern_lit_amp: 0.2,
      lit_reveals_smoke: true,
    },
    Q: {
      name: "Lantern Snap",
      unlock: "L1",
      shape: "circle_target",
      range: 5.0,
      radius: 1.2,
      school: "magic",
      damage: { base: 120, pow: 0.95 },
      CD_s: 7,
      cast_s: 0.25,
      slow: { pct: 0.25, duration_s: 1.0, school: "magic" },
      lit_slow: { pct: 0.4, duration_s: 1.0, school: "magic" },
      special: ["primary always hits; 40% slow on Lit"],
    },
    W: {
      name: "Reed Ring",
      unlock: "L1",
      shape: "ally_target",
      range: 6.0,
      allow_self: true,
      damage: "none",
      CD_s: 14,
      cast_s: 0.2,
      shield: { base: 130, pow: 0.45, duration_s: 3.0 },
      reed_ring_snap: {
        delay_s: 0.6,
        radius: 1.8,
        damage: { base: 40, pow: 0.25 },
        knockback: 1.2,
        slow: { pct: 0.25, duration_s: 1.0, school: "magic" },
      },
      special: ["shield then snap at +0.6 s"],
    },
    R: {
      name: "Reed Curtain",
      unlock: "L5",
      shape: "circle_point",
      range: 6.0,
      radius: 0,
      school: "magic",
      damage: { base: 120, pow: 0.6 },
      CD_s: 60,
      cast_s: 0.4,
      wall_segment: { length: 6.0, thickness: 0.5, duration_s: 5.0 },
      field_duration_s: 5.0,
      special: ["blocks enemy lines/missiles/ranged autos"],
    },
  },
};

export const KIT_IDS = [
  "brannoch",
  "calder",
  "corvan",
  "fenwick",
  "garrow",
  "helvar",
  "hobb",
  "huntress",
  "isra",
  "ivo",
  "kerrig",
  "maelis",
  "mirren",
  "mott",
  "ostra",
  "pell",
  "quill",
  "rhedan",
  "saelo",
  "sedge",
  "tarq",
  "tavi",
  "teodric",
  "tolle",
  "torun",
  "vashti",
  "ves",
  "wenna",
  "yarrow",
  "ysol",
] as const;
