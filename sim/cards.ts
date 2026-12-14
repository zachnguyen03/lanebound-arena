/**
 * exp/cards (not build spec): Tactic Cards, off unless MatchConfig.cards is set.
 * Each tick (after scoring, before the end check) the runtime reads the tick's new
 * events and the state, fires cards whose trigger holds (once per game; Repeat cards
 * fire again each time the trigger becomes true) and emits `card_fire`. Timed effects
 * become multipliers on the units (`UnitState.card`) and per-team (capture, respawn,
 * tick rate, next-score bonus), read by combat, motor, cast cooldowns, objectives and
 * the death phase.
 *
 * Wave-2 arena vocabulary (kill streaks, teamfight results, peel saves, marks, XP,
 * range-gated mitigation, claim deny, tick rate, next score) lives here too.
 */
import { CHAMPIONS } from "../data/champions/defs.js";
import { KITS } from "../data/champions/kits.js";
import { SPELL_THIEF_BLOCK } from "./spell_thief_block.js";
import { evaluateFight } from "./ai/fight.js";
import type { Constants } from "./constants.js";
import { abilityFor, rShapeHitsMultipleEnemies } from "./ability_mods.js";
import { addShield } from "./status.js";
import { applyStrategy } from "./strategy.js";
import type { MatchState, SimEvent, Slot, Tactics, Team, UnitId, UnitState } from "./types.js";

/** One trigger: `on` plus the fields that trigger reads. */
export interface CardTrigger {
  on:
    | "first_capture" // we make the game's first point/zone capture (enemy: true = they do)
    | "majority" //      we own 2 of the 3 points
    | "point_lost" //    the enemy captures a point we owned
    | "hold" //          we hold majority for s seconds straight
    | "behind" //        we trail by x+ points (optional t: only after clock t)
    | "ahead" //         we lead by x+ points
    | "close" //         at t, the score is within x
    | "time" //          the clock reaches t
    | "first_blood" //   first blood for us (us: true) or them
    | "kills" //         the owner reaches n kills
    | "deaths" //        the owner (or our / their `role`) has died n times
    | "multikill" //     an ally gets n kills within 10 s
    | "alive" //         the owner has not died by t
    | "fight" //         from t on, the owner is in a teamfight (2+ per side, sim/ai/fight.ts)
    | "enemy_class" //   draft: the enemy fields n+ champions of class cls (checked at 0:00)
    | "owner_champ" //  draft: the owner plays champ (checked at 0:00)
    // Wave-2
    | "kill_streak" //   a side scores n takedowns in a row (enemy: true = them)
    | "tf_loss_streak" // we lose n teamfights in a row
    | "tf_draw" //       a teamfight ends with equal deaths (at least 1 each)
    | "tf_win" //        we win a teamfight; min_enemy / max_us death floors
    | "first_tf" //      our first teamfight after t starts (optional class gates)
    | "levels_behind" // at t, our total levels < theirs
    | "zone_dwell" //    holder alive on our owned zone/point for s seconds total
    | "first_credited" // holder credited on each of our first n takedowns
    | "enemy_kills" //   an enemy reaches n kills (sets mark target)
    | "peel_saves" //    holder lands n peel_start events
    | "median_level" //  our median level reaches n while theirs is below n
    | "score_pressure" // enemy score >= x while we have y or fewer
    | "highest_level" // at t, holder is the highest-level champion (ties count)
    | "claim_deny" //    we deny an enemy claim window
    | "enemy_hold" //   enemy has owned zone/majority for s seconds straight
    // Gamble
    | "kills_before_death" // the holder reaches n kills before dying
    | "fight_takedowns" //    the holder's kills + assists in one teamfight reach n
    | "highest_damage" //     at t, holder has the highest total damage dealt on the map (ties count)
    | "slot_kills" //         the holder kills the enemy `role` unit n times
    | "solo_capture" //       we capture a point with the holder alone on it, an enemy there in the last 10 s
    // Wild Cards 2.0
    | "team_score" //         our team's score reaches n
    | "enemy_card_fire" //    an enemy card fires (for Mirror Heist)
    // Signature 2.0
    | "clutch_window" //      trailing by x+ points OR clock >= t in close/trailing game (60s CD)
    | "time_multi" //         clock hits any timestamp in `times`
    // 28-Card Revamp
    | "carry_low_hp" //      our Carry drops below 30% HP (60s CD)
    // Gamble v2
    | "cc_dealt" //          the holder's non-slow CC on enemy champions sums to s seconds
    | "rival_kill" //        the holder kills enemy `role` before that unit kills the holder
    | "ult_kill" //          the holder kills a champion that cast (or is casting) R within s seconds
    | "deaths_over_kills" // at t, the holder has more deaths than kills
    | "assists_no_kill" //   the holder reaches n assists with zero kills
    | "multi_ult"; //        the holder lands n R casts that each hit x+ distinct enemy champions
  n?: number;
  /** time_multi: list of timestamps (s) at which to fire. */
  times?: number[];
  /** Gamble: deadline in seconds; if the trigger has not fired by then the card closes (a fail). */
  by?: number;
  t?: number;
  x?: number;
  y?: number;
  s?: number;
  us?: boolean;
  role?: Slot;
  enemy?: boolean;
  cls?: string;
  champ?: string;
  /** first_tf: require enemy to have drafted n+ of cls */
  enemy_cls?: string;
  enemy_n?: number;
  /** first_tf: require our draft to have n distinct classes */
  our_classes?: number;
  /** tf_win: minimum enemy deaths (default 1) */
  min_enemy?: number;
  /** tf_win: maximum our deaths (default unbounded) */
  max_us?: number;
}

/** dmg, taken, ms, cd (cooldown recovery), cap (capture speed), respawn: multiplier 1 + v for dur s.
 * shield: v × max HP, one-shot (lasts dur s). score: +v points now. tactic: override the side's tactics for dur s.
 * Personal (per unit, for dur s): execute (a hit leaving an enemy under v of max HP kills it), lifesteal (heal v of
 * damage dealt), refund (each takedown cuts current cooldowns by v), tenacity (incoming CC durations × 1 − v),
 * vs_class (+v damage against enemies of class `cls`).
 * Gamble stats (per unit, rebuilt on level-up): atk / as / max_hp × 1 + v, crit + v (capped at CRIT_CAP when rolled), skill_crit
 * (the holder's skills roll crit too); atk / as / crit honor `slot` on team / enemy targets. Owner respawn_add delays only the holder.
 * contest (team, for dur s): the side's capture bars keep filling while enemies stand on the point.
 * Wave-2: xp (flat grant), mark (+v damage vs marked unit; never stacks with another mark), tick_rate (zone/majority
 * interval × 1+v; negative = faster), next_score (+v extra ticks on the next claim window we open within dur; never majority/zone ticks), taken_range
 * (taken × 1+v from enemies at range ≥ r), taken_slot (taken × 1+v for our slot). */
export interface CardEffect {
  stat:
    | "dmg"
    | "taken"
    | "ms"
    | "cd"
    | "cap"
    | "respawn"
    | "shield"
    | "score"
    | "tactic"
    | "execute"
    | "lifesteal"
    | "refund"
    | "tenacity"
    | "vs_class"
    | "contest"
    | "xp"
    | "mark"
    | "tick_rate"
    | "next_score"
    | "taken_range"
    | "taken_slot"
    | "respawn_add"
    | "respawn_mult"
    | "respawn_surge"
    | "atk"
    | "as"
    | "crit"
    | "skill_crit"
    | "max_hp"
    // Wild Cards 2.0
    | "echo_ult"
    | "mirror_support"
    | "ally_recast"
    | "qw_amp"
    | "ability_dmg"
    | "r_cd"
    | "r_stun"
    | "q_charge"
    | "w_reset_on_takedown"
    | "undying"
    | "martyr"
    | "domino"
    | "ambush_blink"
    | "monarch"
    | "soulstealer"
    | "bounty_theft"
    | "lockdown"
    | "mirror_heist"
    // Signature 2.0
    | "ascended_mvp"
    | "time_freeze"
    | "royal_sanctuary"
    | "convergence_judgment"
    | "convergence_crown"
    // 28-Card Revamp
    | "onhit_hp_pct"
    | "onhit_tank_pct"
    | "nth_hit"
    | "shred_zone"
    | "resist_shred"
    | "reflect"
    | "ranged_reflect"
    | "sunfire_aura"
    | "frostbite"
    | "frostbite_burn"
    | "heal_cleanse"
    | "reset_ults"
    | "shatter_shields"
    | "orbital_barrage"
    | "pit_storm"
    | "called_shot_mark"
    | "called_shot_bonus"
    | "peel_save"
    | "hold_fortress"
    | "vengeance_spike"
    // Gamble v2
    | "spell_steal" // dur s: holder's R becomes the R of the last ult-kill victim (e.champ forces one: tests only)
    | "r_lock"; //    v s: holder's own R cannot be cast
  v?: number;
  /** spell_steal: force the stolen champion (tests only; production cards leave it unset). */
  champ?: string;
  cls?: string;
  r?: number;
  n?: number;
  procKind?: "colossus_slam" | "chain_lightning" | "kraken_burst" | "thunderstrike" | "crushing_shock";
  shred?: number;
  slow?: number;
  atPit?: boolean;
  slot?: Slot;
  target?: "owner" | "team" | "enemy";
  dur?: number;
  tactic?: Partial<Tactics>;
}

export interface CardSpec {
  id: string;
  /** Slot of the player who holds the card. */
  owner: Slot;
  trigger: CardTrigger;
  effects: CardEffect[];
  repeat?: boolean;
  /** Gamble: closes the card on `on` (deadline = trigger's `by`) and applies `effects`. Closed stops the reward
   * trigger only; `repeat` keeps applying the fail on each such event until `until` (s).
   * `holder_kill`: the holder lands a killing blow. `rival_kills_holder`: enemy `trigger.role` kills the holder first
   * (mirror of `rival_kill`). `transfer`: on fail, `card.effects` go to the enemy `trigger.role` unit instead of `effects`. */
  fail?: {
    on: "deadline" | "holder_death" | "holder_kill" | "rival_kills_holder";
    effects: CardEffect[];
    repeat?: boolean;
    until?: number;
    transfer?: true;
  };
  /** Gamble: applied at tick 1, whatever happens. */
  upfront?: CardEffect[];
  /** Gamble: upfront effects last until this card fires (all match if it never does). */
  upfront_until_fire?: true;
}

export interface Cards {
  blue: CardSpec[];
  red: CardSpec[];
}

type UnitMods = NonNullable<UnitState["card"]>;
interface Active {
  team: Team;
  unit: UnitId | null;
  stat: CardEffect["stat"];
  v: number;
  until: number;
  tactic?: Partial<Tactics>;
  cls?: string;
  r?: number;
  n?: number;
  procKind?: "colossus_slam" | "chain_lightning" | "kraken_burst" | "thunderstrike" | "crushing_shock";
  slot?: Slot;
  mark?: UnitId;
  /** `${card id}:${team}` of an upfront_until_fire card; `fire` removes these. */
  src?: string;
}
export interface CardRuntime {
  seen: number;
  fired: Record<Team, boolean[]>;
  /** Gamble: the card's reward trigger is shut (deadline or fail seen). */
  closed: Record<Team, boolean[]>;
  was: Record<Team, boolean[]>;
  owner: Record<string, Team>;
  firstCap: Team | null;
  fb: Team | null;
  kills: Record<string, number[]>;
  deaths: Record<string, number>;
  holdSince: Record<Team, number | null>;
  enemyHoldSince: Record<Team, number | null>;
  active: Active[];
  tactics: Record<Team, Tactics>;
  /** Per-team capture-speed, respawn, contest, tick-rate and pending next-score bonus. */
  team: Record<
    Team,
    {
      cap: number;
      respawn: number;
      respawn_add: number;
      contest: boolean;
      tick_rate: number;
      next_score: number;
      next_score_until: number;
    }
  >;
  /** Mark: at most one opposing mark per team (Called Shot / Old Grudge never stack). */
  mark: Record<Team, { unit: UnitId; until: number; v: number } | null>;
  killStreak: Record<Team, number>;
  tfLoss: Record<Team, number>;
  tfWins: Record<Team, number>;
  inFight: boolean;
  fightBlue: number;
  fightRed: number;
  fightParts: UnitId[];
  firstTfAt: Record<Team, number | null>;
  teamKills: Record<Team, number>;
  credited: Record<Team, { n: number; ok: boolean; holder: UnitId | null }>;
  peelSaves: Record<string, number>;
  zoneDwell: Record<string, number>;
  denied: Record<Team, boolean>;
  markTarget: Record<Team, UnitId | null>;
  /** Gamble: cumulative damage dealt (mitigated + shield absorbed) per unit across the match. */
  dmgDealt: Record<string, number>;
  /** Gamble: kills + assists per unit since the current teamfight began. */
  fightTk: Record<string, number>;
  /** Gamble: kills by `killer>victim`, so a slot trigger reads `${holder}>${enemy}:${role}`. */
  slotKills: Record<string, number>;
  /** Gamble v2: summed non-slow CC seconds dealt to enemy champions per unit. */
  ccDealt: Record<string, number>;
  /** Gamble v2: assists per unit. */
  assists: Record<string, number>;
  /** Gamble v2: per unit, distinct enemy champions hit by each non-echo R cast (one entry per cast; x is a trigger field). */
  ultMulti: Record<string, number[]>;
  /** Gamble v2: enemies hit by the unit's current R cast. */
  ultGroup: Record<string, Set<string>>;
  /** Gamble v2: victim of the holder's latest ult_kill (Task 8 reads it). */
  stolenFrom: Record<string, UnitId>;
  /** Gamble v2: per killer, seconds since each victim's last R cast at the kill (0 = channelling); s is a trigger field. */
  ultKills: Record<string, number[]>;
  /** Gamble: last time (s) each team had a living unit inside a point. */
  enemySeenAt: Record<string, Record<Team, number>>;
  /** Wild Cards 2.0: last card fired by each team (for Mirror Heist). */
  lastFired: Record<Team, CardSpec | null>;
  /** Wild Cards 2.0: Phantom Ambush per-unit cooldown. */
  ambushCd: Record<string, number>;
  /** Signature 2.0: Finals Poise clutch window cooldown per team. */
  clutchCd: Record<Team, number>;
  /** 28-Card Revamp: Peel Guardian Angel cooldown per team + transient event payloads. */
  peelCd: Record<Team, number>;
  pendingZoneEmits: Array<{ id: string; team: Team; x: number; y: number; r: number; shred: number; until: number }>;
  pendingProcEmits: Array<Record<string, unknown>>;
  pendingStealEmits: Array<Record<string, unknown>>;
}

const other = (t: Team): Team => (t === "blue" ? "red" : "blue");

function emptyTeamMods() {
  return { cap: 1, respawn: 1, respawn_add: 0, contest: false, tick_rate: 1, next_score: 0, next_score_until: -1 };
}

export function createCardRuntime(state: MatchState): CardRuntime {
  const cfg = state.config;
  const n = (t: Team) => cfg.cards![t].map(() => false);
  return {
    seen: 0,
    fired: { blue: n("blue"), red: n("red") },
    closed: { blue: n("blue"), red: n("red") },
    was: { blue: n("blue"), red: n("red") },
    owner: {},
    firstCap: null,
    fb: null,
    kills: {},
    deaths: {},
    holdSince: { blue: null, red: null },
    enemyHoldSince: { blue: null, red: null },
    active: [],
    tactics: { blue: { ...cfg.blue.tactics }, red: { ...cfg.red.tactics } },
    team: { blue: emptyTeamMods(), red: emptyTeamMods() },
    mark: { blue: null, red: null },
    killStreak: { blue: 0, red: 0 },
    tfLoss: { blue: 0, red: 0 },
    tfWins: { blue: 0, red: 0 },
    inFight: false,
    fightBlue: 0,
    fightRed: 0,
    fightParts: [],
    firstTfAt: { blue: null, red: null },
    teamKills: { blue: 0, red: 0 },
    credited: {
      blue: { n: 0, ok: true, holder: null },
      red: { n: 0, ok: true, holder: null },
    },
    peelSaves: {},
    zoneDwell: {},
    denied: { blue: false, red: false },
    markTarget: { blue: null, red: null },
    dmgDealt: {},
    fightTk: {},
    slotKills: {},
    ccDealt: {},
    assists: {},
    ultMulti: {},
    ultGroup: {},
    stolenFrom: {},
    ultKills: {},
    enemySeenAt: {},
    lastFired: { blue: null, red: null },
    ambushCd: {},
    clutchCd: { blue: 0, red: 0 },
    peelCd: { blue: 0, red: 0 },
    pendingZoneEmits: [],
    pendingProcEmits: [],
    pendingStealEmits: [],
  };
}

/** Apply a pending Second Act bonus on claim_award only. Returns extra ticks (v=1 → two ticks total). */
export function consumeNextScore(rt: CardRuntime | undefined, team: Team, t: number): number {
  if (!rt) return 0;
  const m = rt.team[team];
  if (!m.next_score || t > m.next_score_until + 1e-9) return 0;
  const extra = m.next_score;
  m.next_score = 0;
  m.next_score_until = -1;
  return extra;
}

function median(levels: number[]): number {
  if (!levels.length) return 0;
  const s = [...levels].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function totalLevels(state: MatchState, team: Team): number {
  return state.units.filter((u) => u.team === team).reduce((n, u) => n + u.level, 0);
}

function classesOf(state: MatchState, team: Team): number {
  const picks = team === "blue" ? state.config.blue.picks : state.config.red.picks;
  return new Set(picks.map((id) => CHAMPIONS[id]?.class).filter(Boolean)).size;
}

function ownedZone(state: MatchState, team: Team): boolean {
  if (state.zone?.owner === team) return true;
  if (state.objectives) return state.objectives.filter((p) => p.owner === team).length >= 2;
  return false;
}

function unitInOwnedSpace(state: MatchState, u: UnitState): boolean {
  if (!u.alive) return false;
  if (state.zone?.owner === u.team) return (state.zone.occupied ?? []).includes(u.id);
  if (state.objectives) {
    return state.objectives.some(
      (p) => p.owner === u.team && Math.hypot(u.x - p.x, u.y - p.y) <= p.r + 1e-9,
    );
  }
  return false;
}

/** Read this tick's new events into the runtime's counters; returns the tick's one-tick facts. */
function scan(state: MatchState, rt: CardRuntime, events: SimEvent[], c: Constants) {
  const lost = { blue: false, red: false },
    multi: Record<string, number> = {};
  let tfEnded: { blue: number; red: number } | null = null;
  let tfStarted = false;
  const died = new Set<UnitId>(),
    killed = new Set<UnitId>(),
    soloCap = new Set<UnitId>(),
    ultNow: Record<string, number> = {};
  rt.denied = { blue: false, red: false };
  for (const p of state.objectives ?? []) {
    const seen = (rt.enemySeenAt[p.id] ??= { blue: -1e9, red: -1e9 });
    for (const u of state.units) if (u.alive && Math.hypot(u.x - p.x, u.y - p.y) <= p.r + 1e-9) seen[u.team] = state.t;
  }

  for (const e of events.slice(rt.seen)) {
    if (e.type === "hit") {
      const src = e.source_id as UnitId | undefined;
      const amt = Number(e.mitigated ?? 0) + Number(e.shield_absorbed ?? 0);
      if (src && amt > 0) rt.dmgDealt[src] = (rt.dmgDealt[src] ?? 0) + amt;
      const grp = src ? rt.ultGroup[src] : undefined,
        tgt = e.target_id as string | undefined,
        su = src ? state.units.find((u) => u.id === src) : undefined;
      if (grp && tgt && su && tgt.split(":")[0] !== su.team && e.skill_id === abilityFor(su, "R").name && !grp.has(tgt)) {
        grp.add(tgt);
        const casts = rt.ultMulti[src!]!;
        casts[casts.length - 1] = grp.size;
      }
    } else if (e.type === "cast_start") {
      const src = e.unit_id as UnitId,
        su = state.units.find((u) => u.id === src);
      // Hits land after cast_end (projectiles), so a cast's group stays open until the next non-echo R starts.
      if (su && !e.echo && e.skill_id === abilityFor(su, "R").name) {
        rt.ultGroup[src] = new Set();
        (rt.ultMulti[src] ??= []).push(0);
      }
    } else if (e.type === "status_apply") {
      const src = e.source_id as UnitId | undefined,
        tgt = e.target_id as string | undefined;
      if (src && tgt && e.kind !== "slow" && tgt.split(":")[0] !== src.split(":")[0] && !state.units.find((u) => u.id === tgt)?.is_decoy) {
        rt.ccDealt[src] = (rt.ccDealt[src] ?? 0) + Number(e.applied_duration ?? 0);
      }
    } else if (e.type === "point_capture" || e.type === "zone_capture") {
      const team = e.team as Team;
      const prev =
        e.type === "point_capture" ? rt.owner[e.point as string] : state.zone ? other(team) : undefined;
      if (e.type === "point_capture") {
        const point = e.point as string;
        const was = rt.owner[point];
        if (was && was !== team) lost[was] = true;
        rt.owner[point] = team;
      }
      rt.firstCap ??= team;
      void prev;
      const p = e.type === "point_capture" ? state.objectives?.find((o) => o.id === e.point) : undefined;
      if (p && (rt.enemySeenAt[p.id]?.[other(team)] ?? -1e9) >= state.t - 10 - 1e-9) {
        const inside = state.units.filter(
          (u) => u.alive && u.team === team && Math.hypot(u.x - p.x, u.y - p.y) <= p.r + 1e-9,
        );
        if (inside.length === 1) soloCap.add(inside[0]!.id);
      }
    } else if (e.type === "death") {
      const v = e.unit_id as UnitId,
        k = e.killer_id as UnitId | null;
      rt.deaths[v] = (rt.deaths[v] ?? 0) + 1;
      died.add(v);
      for (const id of (e.assists as UnitId[]) ?? []) rt.assists[id] = (rt.assists[id] ?? 0) + 1;
      const victimTeam = v.split(":")[0] as Team;
      // Kill streak: consecutive takedowns by one side.
      if (k) {
        killed.add(k);
        const team = k.split(":")[0] as Team;
        rt.fb ??= team;
        rt.killStreak[team] = (rt.killStreak[team] ?? 0) + 1;
        rt.killStreak[other(team)] = 0;
        rt.teamKills[team] = (rt.teamKills[team] ?? 0) + 1;
        for (const id of [k, ...((e.assists as UnitId[]) ?? [])]) {
          const u = state.units.find((x) => x.id === id),
            r = u?.card?.refund;
          if (u && r) {
            u.cd_q *= 1 - r;
            u.cd_w *= 1 - r;
            u.cd_r *= 1 - r;
          }
          if (u?.card?.w_reset) u.cd_w = 0;
        }
        const assists = (e.assists as UnitId[]) ?? [];
        const victim = state.units.find((u) => u.id === v);
        if (victim && (victim.last_r_cast_at != null || victim.cast_skill === "R" || victim.channel?.skill === "R")) {
          const chan = victim.cast_skill === "R" || victim.channel?.skill === "R";
          const gap = chan ? 0 : state.t - (victim.last_r_cast_at ?? -1e9);
          (rt.ultKills[k] ??= []).push(gap);
          ultNow[k] = Math.min(ultNow[k] ?? Infinity, gap);
          rt.stolenFrom[k] = v;
        }
        rt.slotKills[`${k}>${v}`] = (rt.slotKills[`${k}>${v}`] ?? 0) + 1;
        if (rt.inFight) for (const id of [k, ...assists]) rt.fightTk[id] = (rt.fightTk[id] ?? 0) + 1;
        const ks = (rt.kills[k] ??= []);
        ks.push(state.t);
        multi[k] = ks.filter((t) => t >= state.t - 10 - 1e-9).length;
        // First-credited tracking for both sides' holders.
        for (const side of ["blue", "red"] as Team[]) {
          const cred = rt.credited[side];
          if (cred.n >= 3 || team !== side) continue;
          const credited = [k, ...((e.assists as UnitId[]) ?? [])];
          if (cred.holder && credited.includes(cred.holder)) {
            cred.n += 1;
          } else if (cred.holder) {
            cred.ok = false;
          }
        }
        if (rt.inFight) {
          if (victimTeam === "blue") rt.fightBlue += 1;
          else rt.fightRed += 1;
        }
      } else {
        rt.killStreak.blue = 0;
        rt.killStreak.red = 0;
      }
    } else if (e.type === "peel_start") {
      const peeler = e.peeler_id as UnitId;
      rt.peelSaves[peeler] = (rt.peelSaves[peeler] ?? 0) + 1;
    } else if (e.type === "claim_deny") {
      // claim.team is the claiming (denied) side; deniers are the other team.
      const claimer = e.team as Team;
      rt.denied[other(claimer)] = true;
    }
  }

  // Teamfight edges via evaluateFight.
  const fight = evaluateFight(state.units, c, null);
  if (fight.exists && !rt.inFight) {
    rt.inFight = true;
    rt.fightBlue = 0;
    rt.fightRed = 0;
    rt.fightParts = [...fight.participants];
    rt.fightTk = {};
    tfStarted = true;
    for (const side of ["blue", "red"] as Team[]) {
      if (rt.firstTfAt[side] == null && fight.participants.some((id) => id.startsWith(side))) {
        rt.firstTfAt[side] = state.t;
      }
    }
  } else if (!fight.exists && rt.inFight) {
    tfEnded = { blue: rt.fightBlue, red: rt.fightRed };
    rt.inFight = false;
    if (tfEnded.blue !== tfEnded.red) {
      const winner: Team = tfEnded.blue > tfEnded.red ? "blue" : "red";
      const loser = other(winner);
      rt.tfWins[winner] = (rt.tfWins[winner] ?? 0) + 1;
      rt.tfLoss[loser] = (rt.tfLoss[loser] ?? 0) + 1;
      rt.tfLoss[winner] = 0;
    } else if (tfEnded.blue > 0) {
      // Draw with at least 1 each — reset loss streaks.
      rt.tfLoss.blue = 0;
      rt.tfLoss.red = 0;
    }
  } else if (fight.exists) {
    rt.fightParts = [...fight.participants];
  }

  // Zone dwell accumulation (0.1 s ticks).
  for (const u of state.units) {
    if (unitInOwnedSpace(state, u)) {
      rt.zoneDwell[u.id] = (rt.zoneDwell[u.id] ?? 0) + c.DT;
    }
  }

  rt.seen = events.length;
  return { lost, multi, tfEnded, tfStarted, died, killed, soloCap, ultNow };
}

function holds(
  state: MatchState,
  c: Constants,
  rt: CardRuntime,
  team: Team,
  owner: UnitId,
  tr: CardTrigger,
  f: ReturnType<typeof scan>,
): boolean {
  const us = team === "blue" ? state.score_blue : state.score_red;
  const them = team === "blue" ? state.score_red : state.score_blue;
  const owned = Object.values(rt.owner).filter((t) => t === team).length;
  const foe = team === "blue" ? state.config.red : state.config.blue;
  switch (tr.on) {
    case "first_capture":
      return rt.firstCap === (tr.enemy ? other(team) : team);
    case "majority":
      return owned >= 2 || state.zone?.owner === team;
    case "point_lost":
      return f.lost[team];
    case "hold": {
      const s = rt.holdSince[team];
      return s !== null && state.t - s >= (tr.s ?? 0) - 1e-9;
    }
    case "behind":
      if (tr.t != null && state.t < tr.t - 1e-9) return false;
      return them - us >= (tr.x ?? 1);
    case "ahead":
      return us - them >= (tr.x ?? 1);
    case "close":
      return state.t >= (tr.t ?? 0) - 1e-9 && state.t < (tr.t ?? 0) + 0.05 && Math.abs(us - them) <= (tr.x ?? 0);
    case "time":
      return state.t >= (tr.t ?? 0) - 1e-9;
    case "first_blood":
      return rt.fb === (tr.us ? team : other(team));
    case "kills":
      return (rt.kills[owner]?.length ?? 0) >= (tr.n ?? 1);
    case "deaths": {
      const who = tr.role ? (`${tr.enemy ? other(team) : team}:${tr.role}` as UnitId) : owner;
      return (rt.deaths[who] ?? 0) >= (tr.n ?? 1);
    }
    case "multikill":
      return state.units.some((u) => u.team === team && (f.multi[u.id] ?? 0) >= (tr.n ?? 2));
    case "alive":
      return state.t >= (tr.t ?? 0) - 1e-9 && state.t < (tr.t ?? 0) + 0.05 && !rt.deaths[owner];
    case "fight": {
      if (state.t < (tr.t ?? 0) - 1e-9) return false;
      const fight = evaluateFight(state.units, c, null);
      return fight.exists && fight.participants.includes(owner);
    }
    case "enemy_class":
      return state.tick === 1 && foe.picks.filter((id) => CHAMPIONS[id]?.class === tr.cls).length >= (tr.n ?? 1);
    case "owner_champ":
      return state.tick === 1 && state.units.find((u) => u.id === owner)?.champ === tr.champ;
    case "kill_streak": {
      const side = tr.enemy ? other(team) : team;
      return (rt.killStreak[side] ?? 0) >= (tr.n ?? 1);
    }
    case "tf_loss_streak":
      return (rt.tfLoss[team] ?? 0) >= (tr.n ?? 1);
    case "tf_draw":
      return !!f.tfEnded && f.tfEnded.blue === f.tfEnded.red && f.tfEnded.blue >= 1;
    case "tf_win": {
      if (!f.tfEnded) return false;
      const ourD = team === "blue" ? f.tfEnded.blue : f.tfEnded.red;
      const theirD = team === "blue" ? f.tfEnded.red : f.tfEnded.blue;
      if (theirD - ourD < 1) return false;
      if (theirD < (tr.min_enemy ?? 1)) return false;
      if (tr.max_us != null && ourD > tr.max_us) return false;
      return true;
    }
    case "first_tf": {
      if (!f.tfStarted) return false;
      if (state.t < (tr.t ?? 0) - 1e-9) return false;
      if (rt.firstTfAt[team] != null && Math.abs(rt.firstTfAt[team]! - state.t) > 1e-6) return false;
      if (!rt.fightParts.some((id) => id.startsWith(team))) return false;
      if (tr.enemy_cls) {
        const n = foe.picks.filter((id) => CHAMPIONS[id]?.class === tr.enemy_cls).length;
        if (n < (tr.enemy_n ?? 1)) return false;
      }
      if (tr.our_classes != null && classesOf(state, team) < tr.our_classes) return false;
      return true;
    }
    case "levels_behind":
      return (
        state.t >= (tr.t ?? 0) - 1e-9 &&
        state.t < (tr.t ?? 0) + 0.05 &&
        totalLevels(state, team) < totalLevels(state, other(team))
      );
    case "zone_dwell":
      return (rt.zoneDwell[owner] ?? 0) >= (tr.s ?? 0) - 1e-9;
    case "first_credited": {
      const cred = rt.credited[team];
      return cred.ok && cred.n >= (tr.n ?? 1) && cred.holder === owner;
    }
    case "enemy_kills": {
      for (const u of state.units) {
        if (u.team !== other(team)) continue;
        if ((rt.kills[u.id]?.length ?? 0) >= (tr.n ?? 1)) {
          rt.markTarget[team] = u.id;
          return true;
        }
      }
      return false;
    }
    case "peel_saves":
      return (rt.peelSaves[owner] ?? 0) >= (tr.n ?? 1);
    case "median_level": {
      const oursL = state.units.filter((u) => u.team === team).map((u) => u.level);
      const theirsL = state.units.filter((u) => u.team === other(team)).map((u) => u.level);
      return median(oursL) >= (tr.n ?? 5) - 1e-9 && median(theirsL) < (tr.n ?? 5) - 1e-9;
    }
    case "score_pressure":
      return them >= (tr.x ?? 8) && us <= (tr.y ?? 5);
    case "highest_level": {
      if (state.t < (tr.t ?? 0) - 1e-9 || state.t >= (tr.t ?? 0) + 0.05) return false;
      const holder = state.units.find((u) => u.id === owner);
      if (!holder) return false;
      const max = Math.max(...state.units.map((u) => u.level));
      return holder.level >= max;
    }
    case "claim_deny":
      return rt.denied[team];
    case "enemy_hold": {
      const s = rt.enemyHoldSince[team];
      return s !== null && state.t - s >= (tr.s ?? 0) - 1e-9;
    }
    case "kills_before_death":
      return !rt.deaths[owner] && (rt.kills[owner]?.length ?? 0) >= (tr.n ?? 1);
    case "fight_takedowns":
      return (rt.fightTk[owner] ?? 0) >= (tr.n ?? 1);
    case "highest_damage": {
      if (state.t < (tr.t ?? 60) - 1e-9 || state.t >= (tr.t ?? 60) + 0.05) return false;
      const mine = rt.dmgDealt[owner] ?? 0;
      if (mine <= 0) return false;
      const max = Math.max(...state.units.map((u) => rt.dmgDealt[u.id] ?? 0));
      return mine >= max - 1e-9;
    }
    case "slot_kills":
      return (rt.slotKills[`${owner}>${other(team)}:${tr.role}`] ?? 0) >= (tr.n ?? 1);
    case "cc_dealt":
      return (rt.ccDealt[owner] ?? 0) >= (tr.s ?? 0) - 1e-9;
    case "rival_kill": {
      const foeId = `${other(team)}:${tr.role}`;
      return (rt.slotKills[`${owner}>${foeId}`] ?? 0) > 0 && !rt.slotKills[`${foeId}>${owner}`];
    }
    case "ult_kill":
      // One rising edge per qualifying kill (a repeat card re-fires on each), so this holds only on the kill's tick.
      return (f.ultNow[owner] ?? Infinity) <= (tr.s ?? 0) + 1e-9;
    case "deaths_over_kills":
      return state.t >= (tr.t ?? 90) - 1e-9 && (rt.deaths[owner] ?? 0) > (rt.kills[owner]?.length ?? 0);
    case "assists_no_kill":
      return (rt.assists[owner] ?? 0) >= (tr.n ?? 1) && !rt.kills[owner]?.length;
    case "multi_ult":
      return (rt.ultMulti[owner] ?? []).filter((h) => h >= (tr.x ?? 2)).length >= (tr.n ?? 1);
    case "solo_capture":
      return f.soloCap.has(owner);
    case "team_score":
      return us >= (tr.n ?? 10);
    case "enemy_card_fire":
      return rt.lastFired[other(team)] != null;
    case "clutch_window": {
      if (state.t < rt.clutchCd[team] - 1e-9) return false;
      const trail = them - us;
      if (trail >= (tr.x ?? 3)) return true;
      return state.t >= (tr.t ?? 135) - 1e-9 && trail >= -2;
    }
    case "time_multi": {
      const ts = tr.times ?? [60, 135];
      return ts.some((mark) => state.t >= mark - 1e-9 && state.t < mark + 0.05);
    }
    case "carry_low_hp": {
      if (state.t < rt.peelCd[team] - 1e-9) return false;
      const carry = state.units.find((u) => u.team === team && u.slot === "adc" && u.alive);
      return !!carry && carry.hp / Math.max(1, carry.max_hp) < (tr.x ?? 0.3);
    }
  }
  return false;
}

/** Apply `effects` for `card` now; returns the points our side and the enemy side gained. */
function applyEffects(
  state: MatchState,
  rt: CardRuntime,
  team: Team,
  card: CardSpec,
  effects: CardEffect[],
  ownerOverride?: UnitId,
): { score: number; enemyScore: number } {
  const owner = ownerOverride ?? (`${team}:${card.owner}` as UnitId);
  let score = 0,
    enemyScore = 0;
  for (const e of effects) {
    const tt = e.target === "enemy" ? other(team) : team,
      v = e.v ?? 0;
    const units = state.units.filter((u) => (e.target === "owner" ? u.id === owner : u.team === tt));
    if (e.stat === "score") {
      if (e.target === "enemy") enemyScore += v;
      else score += v;
    } else if (e.stat === "xp") {
      for (const u of units) {
        if (!u.alive) continue;
        u.xp += v;
      }
    } else if (e.stat === "mark") {
      const target = rt.markTarget[team];
      if (target) {
        // Never stack marks: replace any existing opposing mark on this team.
        rt.mark[team] = { unit: target, until: state.t + (e.dur ?? 60), v };
      }
    } else if (e.stat === "shield") {
      for (const u of units) {
        if (u.alive) addShield(u.status, v * u.max_hp, u.max_hp, 1, e.dur ?? 6);
      }
    } else if (e.stat === "next_score") {
      rt.team[team].next_score = v;
      rt.team[team].next_score_until = state.t + (e.dur ?? 25);
    } else if (e.stat === "ambush_blink") {
      const holder = state.units.find((u) => u.id === owner && u.alive);
      if (holder && state.t >= (rt.ambushCd[owner] ?? 0)) {
        const enemyAdc =
          state.units.find((u) => u.team === other(team) && u.slot === "adc" && u.alive) ??
          state.units.find((u) => u.team === other(team) && u.alive);
        if (enemyAdc) {
          const sideOff = enemyAdc.team === "red" ? 1.2 : -1.2;
          holder.x = Math.max(1.5, Math.min(22.5, enemyAdc.x + sideOff));
          holder.y = Math.max(1.5, Math.min(14.5, enemyAdc.y));
          holder.waypoint = null;
          addShield(holder.status, (v || 0.25) * holder.max_hp, holder.max_hp, 1, e.dur ?? 5);
          rt.ambushCd[owner] = state.t + 45;
        }
      }
    } else if (e.stat === "monarch") {
      // Funnel: Monarch gains +20% ATK/POW & +15% max HP; Support & Jungle give -10% ATK
      rt.active.push(
        { team, unit: owner, stat: "atk", v: v || 0.2, until: state.t + 1e9 },
        { team, unit: owner, stat: "dmg", v: v || 0.2, until: state.t + 1e9 },
        { team, unit: owner, stat: "max_hp", v: 0.15, until: state.t + 1e9 },
        { team, unit: owner, stat: "monarch", v: 1, until: state.t + 1e9 },
        { team, unit: `${team}:support` as UnitId, stat: "atk", v: -0.1, until: state.t + 1e9 },
        { team, unit: `${team}:jungle` as UnitId, stat: "atk", v: -0.1, until: state.t + 1e9 },
      );
    } else if (e.stat === "lockdown") {
      // Shut down an enemy-owned side point (north or south), else north, for 45s
      const pts = state.obj_points ?? [];
      const sides = pts.filter((p) => p.id === "north" || p.id === "south");
      const pick = sides.find((p) => p.owner === other(team)) ?? sides[0];
      if (pick) {
        pick.locked_until = state.t + (e.dur ?? 45);
        pick.owner = null;
        pick.bar_blue = 0;
        pick.bar_red = 0;
      }
    } else if (e.stat === "mirror_heist") {
      // Steal a copy of the last fired enemy card's effects at +30% strength (+1 rarity tier)
      const stolen = rt.lastFired[other(team)];
      if (stolen && stolen.id !== "mirror-heist") {
        const boosted: CardEffect[] = stolen.effects
          .filter((x) => x.stat !== "mirror_heist")
          .map((x) => ({
            ...x,
            v: x.v != null && x.stat !== "score" ? Math.round(x.v * 1.3 * 1000) / 1000 : x.v,
          }));
        const g = applyEffects(state, rt, team, card, boosted);
        score += g.score;
        enemyScore += g.enemyScore;
      }
    } else if (e.stat === "ascended_mvp") {
      // Pillar of the Split: permanent +dmg, +lifesteal, and Last Man Standing shield/reset
      const dmgV = v || 0.3;
      rt.active.push(
        { team, unit: owner, stat: "dmg", v: dmgV, until: state.t + 1e9 },
        { team, unit: owner, stat: "lifesteal", v: Math.round(dmgV * 0.67 * 1000) / 1000, until: state.t + 1e9 },
        { team, unit: owner, stat: "ascended_mvp", v: Math.round(dmgV * 0.83 * 1000) / 1000, until: state.t + 1e9 },
      );
    } else if (e.stat === "time_freeze") {
      // Finals Poise: freeze all 5 enemies in Time-Stop stasis + team +35% MS & +30% DMG
      const freezeDur = v || 1.5;
      const buffDur = e.dur ?? 10;
      const scale = freezeDur / 1.5;
      for (const u of state.units) {
        if (u.team !== other(team) || !u.alive) continue;
        state.pending_status.push({
          seq: state.event_seq,
          source_id: owner,
          target_id: u.id,
          skill_id: "Finals Poise",
          kind: "timestop",
          category: "lock",
          raw_duration: freezeDur,
          school: "magic",
        });
      }
      rt.active.push(
        { team, unit: null, stat: "ms", v: Math.round(0.35 * scale * 1000) / 1000, until: state.t + buffDur },
        { team, unit: null, stat: "dmg", v: Math.round(0.3 * scale * 1000) / 1000, until: state.t + buffDur },
      );
      rt.clutchCd[team] = state.t + 60;
    } else if (e.stat === "royal_sanctuary") {
      // Crown of the Split: hijack Center Pit, 2x cap + capture-through-contest, Royal Sanctuary aura
      const dur = e.dur ?? 25;
      const pts = state.obj_points ?? [];
      const centre = pts.find((p) => p.id === "centre");
      if (centre) {
        centre.owner = team;
        centre.bar_blue = 0;
        centre.bar_red = 0;
        centre.locked_until = undefined;
      }
      rt.active.push(
        { team, unit: null, stat: "contest", v: 1, until: state.t + dur },
        { team, unit: null, stat: "cap", v: 1.0, until: state.t + dur },
      );
      const healPct = v || 0.05;
      state.sanctuary = { team, until: state.t + dur, heal_pct: healPct, burn_pct: healPct * 0.8 };
    } else if (e.stat === "convergence_judgment") {
      // Convergence Crown: orbital lightning on all 5 enemies + permanent Echo Ult + +6s respawn on kill
      const pct = v || 0.18;
      const scale = pct / 0.18;
      for (const u of state.units) {
        if (u.team !== other(team) || !u.alive) continue;
        state.pending_damage.push({
          seq: state.event_seq,
          source_id: owner,
          target_id: u.id,
          skill_id: "Convergence Crown",
          raw: u.max_hp * pct,
          physical: false,
          crit: false,
        });
        state.pending_status.push({
          seq: state.event_seq,
          source_id: owner,
          target_id: u.id,
          skill_id: "Convergence Crown",
          kind: "stun",
          category: "lock",
          raw_duration: 1.0,
          school: "magic",
        });
      }
      rt.active.push(
        { team, unit: owner, stat: "echo_ult", v: 0.6, until: state.t + 1e9 },
        { team, unit: owner, stat: "convergence_crown", v: Math.round(6 * scale * 10) / 10, until: state.t + 1e9 },
      );
    } else if (e.stat === "shred_zone") {
      // Drop an Armor/MR Shred Zone on Center Pit or enemy centroid!
      let zx = 12,
        zy = 8;
      if (!e.atPit) {
        const foes = state.units.filter((u) => u.team === other(team) && u.alive);
        if (foes.length) {
          zx = foes.reduce((s, u) => s + u.x, 0) / foes.length;
          zy = foes.reduce((s, u) => s + u.y, 0) / foes.length;
        }
      }
      const dur = e.dur ?? 20;
      const z = {
        id: `shred:${state.event_seq}:${card.id}`,
        team,
        x: Math.round(zx * 100) / 100,
        y: Math.round(zy * 100) / 100,
        r: e.r ?? 4.0,
        shred: e.shred ?? (v || 0.35),
        slow: e.slow,
        until: state.t + dur,
      };
      (state.shred_zones ??= []).push(z);
      rt.pendingZoneEmits.push({ id: z.id, team: z.team, x: z.x, y: z.y, r: z.r, shred: z.shred, until: z.until });
    } else if (e.stat === "shatter_shields") {
      for (const u of state.units) {
        if (u.team === other(team) && u.alive) {
          u.status.shield_pool = 0;
          u.status.shield_remaining = 0;
        }
      }
    } else if (e.stat === "heal_cleanse") {
      for (const u of state.units) {
        if (u.team !== team || !u.alive) continue;
        u.hp = Math.min(u.max_hp, u.hp + u.max_hp * (v || 0.35));
        u.status.effects = u.status.effects.filter(
          (ef) => ef.category !== "lock" && ef.category !== "bind" && ef.category !== "handicap",
        );
      }
    } else if (e.stat === "spell_steal") {
      const me = state.units.find((u) => u.id === owner);
      const victim = state.units.find((u) => u.id === rt.stolenFrom[owner]);
      const champ = e.champ ?? victim?.champ;
      if (me && champ && !SPELL_THIEF_BLOCK.has(champ) && KITS[champ]) {
        const until = state.t + (e.dur ?? 60);
        me.stolen_r = { champ, until };
        me.cd_r = 0;
        rt.pendingStealEmits.push({ owner, victim: victim?.id ?? null, champ, until });
      }
    } else if (e.stat === "r_lock") {
      const me = state.units.find((u) => u.id === owner);
      if (me) me.r_locked_until = state.t + v;
    } else if (e.stat === "reset_ults") {
      for (const u of state.units) {
        if (u.team === team && u.alive) u.cd_r = 0;
      }
    } else if (e.stat === "orbital_barrage") {
      const foes = state.units.filter((u) => u.team === other(team) && u.alive).slice(0, 3);
      const pts: Array<{ x: number; y: number }> = [];
      for (const u of foes) {
        state.pending_damage.push({
          seq: state.event_seq,
          source_id: owner,
          target_id: u.id,
          skill_id: "Artillery Barrage",
          raw: u.max_hp * (v || 0.12),
          physical: false,
          crit: false,
          mirror: true,
        });
        rt.active.push({ team: other(team), unit: u.id, stat: "resist_shred", v: 0.25, until: state.t + (e.dur ?? 15) });
        pts.push({ x: Math.round(u.x * 100) / 100, y: Math.round(u.y * 100) / 100 });
      }
      if (pts.length) rt.pendingProcEmits.push({ kind: "orbital_barrage", team, targets: pts });
    } else if (e.stat === "pit_storm") {
      state.pit_storm = { team, until: state.t + (e.dur ?? 30), next_at: state.t + 0.1, pct: v || 0.1 };
    } else if (e.stat === "frostbite") {
      // Freeze the hottest enemy carry: -40% AS, -35% MS, 3% max HP/s burn
      const hotId =
        rt.markTarget[team] ??
        state.units
          .filter((u) => u.team === other(team) && u.alive)
          .sort((a, b) => (rt.kills[b.id]?.length ?? 0) - (rt.kills[a.id]?.length ?? 0))[0]?.id;
      if (hotId) {
        const dur = e.dur ?? 20;
        rt.active.push(
          { team: other(team), unit: hotId, stat: "as", v: -0.4, until: state.t + dur },
          { team: other(team), unit: hotId, stat: "ms", v: -0.35, until: state.t + dur },
          { team: other(team), unit: hotId, stat: "frostbite_burn", v: v || 0.03, until: state.t + dur },
        );
      }
    } else if (e.stat === "called_shot_mark") {
      const enemyAdc = `${other(team)}:adc` as UnitId;
      const dur = e.dur ?? 30;
      rt.mark[team] = { unit: enemyAdc, until: state.t + dur, v: v || 0.35 };
      rt.active.push({ team, unit: null, stat: "called_shot_bonus", v: 1, until: state.t + dur });
    } else if (e.stat === "peel_save") {
      const carry = state.units.find((u) => u.team === team && u.slot === "adc" && u.alive);
      if (carry) {
        addShield(carry.status, (v || 0.4) * carry.max_hp, carry.max_hp, 1, 6);
        for (const foe of state.units) {
          if (foe.team !== other(team) || !foe.alive) continue;
          if (Math.hypot(foe.x - carry.x, foe.y - carry.y) <= 3.2) {
            state.pending_status.push({
              seq: state.event_seq,
              source_id: owner,
              target_id: foe.id,
              skill_id: "Peel",
              kind: "stun",
              category: "lock",
              raw_duration: 1.0,
              school: "magic",
            });
          }
        }
        rt.peelCd[team] = state.t + 60;
        rt.pendingProcEmits.push({ kind: "colossus_slam", team, x: carry.x, y: carry.y, r: 3.2 });
      }
    } else if (e.stat === "hold_fortress") {
      const dur = e.dur ?? 10;
      for (const u of state.units) {
        if (u.team === team && u.alive) addShield(u.status, (v || 0.2) * u.max_hp, u.max_hp, 1, dur);
      }
      rt.active.push(
        { team, unit: null, stat: "taken", v: -0.25, until: state.t + dur },
        { team: other(team), unit: null, stat: "ms", v: -0.25, until: state.t + 6 },
      );
    } else if (e.stat === "vengeance_spike") {
      const holder = state.units.find((u) => u.id === owner);
      if (holder && !holder.alive && holder.respawn_at > state.t) {
        holder.respawn_at = state.t + (holder.respawn_at - state.t) * 0.5;
      }
      rt.active.push(
        { team, unit: owner, stat: "as", v: v || 0.35, until: state.t + 1e9 },
        { team, unit: owner, stat: "lifesteal", v: 0.2, until: state.t + 1e9 },
        { team, unit: owner, stat: "crit", v: 0.2, until: state.t + 1e9 },
      );
    } else {
      if (e.stat === "respawn") for (const u of units) if (!u.alive) u.respawn_at = state.t + (u.respawn_at - state.t) * (1 + v);
      rt.active.push({
        team: tt,
        unit: e.target === "owner" ? owner : null,
        stat: e.stat,
        v,
        until: state.t + (e.dur ?? 1e9),
        tactic: e.tactic,
        cls: e.cls,
        r: e.r,
        n: e.n,
        procKind: e.procKind,
        slot: e.slot,
      });
    }
  }
  if (score) {
    if (team === "blue") state.score_blue += score;
    else state.score_red += score;
  }
  if (enemyScore) {
    if (team === "blue") state.score_red += enemyScore;
    else state.score_blue += enemyScore;
  }
  return { score, enemyScore };
}

function fire(
  state: MatchState,
  rt: CardRuntime,
  team: Team,
  card: CardSpec,
  emit: (type: string, p: Record<string, unknown>) => void,
  ownerOverride?: UnitId,
): boolean {
  const owner = ownerOverride ?? (`${team}:${card.owner}` as UnitId);
  const { score, enemyScore } = applyEffects(state, rt, team, card, card.effects, ownerOverride);
  if (card.upfront_until_fire) rt.active = rt.active.filter((a) => a.src !== `${card.id}:${team}`);
  if (card.id !== "mirror-heist") rt.lastFired[team] = card;
  const extraPayload: Record<string, unknown> = {};
  if (card.effects.some((e) => e.stat === "convergence_judgment")) {
    extraPayload.targets = state.units
      .filter((u) => u.team !== team && u.alive)
      .map((u) => ({ id: u.id, x: Math.round(u.x * 100) / 100, y: Math.round(u.y * 100) / 100 }));
  }
  const freezeEff = card.effects.find((e) => e.stat === "time_freeze");
  if (freezeEff) extraPayload.freeze_dur = freezeEff.v ?? 1.5;
  const sancEff = card.effects.find((e) => e.stat === "royal_sanctuary");
  if (sancEff) extraPayload.dur = sancEff.dur ?? 25;
  emit("card_fire", {
    team,
    card_id: card.id,
    owner,
    ...(ownerOverride ? { transferred: true } : {}),
    ...extraPayload,
    ...(score ? { score, score_after: team === "blue" ? state.score_blue : state.score_red } : {}),
    ...(enemyScore ? { enemy_score: enemyScore } : {}),
  });
  while (rt.pendingZoneEmits.length) emit("shred_zone_spawn", rt.pendingZoneEmits.shift()!);
  while (rt.pendingStealEmits.length) emit("spell_steal", rt.pendingStealEmits.shift()!);
  while (rt.pendingProcEmits.length) emit("card_proc", rt.pendingProcEmits.shift()!);
  return score + enemyScore > 0;
}

const NEUTRAL = { atk: 1, as: 1, crit: 0, max_hp: 1 };

/** Move `u.stats` from the multipliers it carries (`card_stat`) to `next` (absent = none). Max HP scales current HP too. */
function moveCardStats(u: UnitState, next: UnitState["card_stat"]): void {
  const old = u.card_stat ?? NEUTRAL,
    n = next ?? NEUTRAL;
  if (old.atk === n.atk && old.as === n.as && old.crit === n.crit && old.max_hp === n.max_hp) return;
  u.stats.atk *= n.atk / old.atk;
  u.stats.as *= n.as / old.as;
  u.stats.crit += n.crit - old.crit;
  const hpRatio = n.max_hp / old.max_hp;
  u.stats.hp *= hpRatio;
  u.max_hp *= hpRatio;
  u.hp = Math.min(u.max_hp, u.hp * hpRatio);
  u.card_stat = next && { ...next };
}

/** After `applyChampStats` rebuilds fresh stats: multiply in the full card multipliers (no division). */
export function reapplyCardStats(u: UnitState): void {
  const m = u.card_stat;
  if (!m) return;
  u.stats.atk *= m.atk;
  u.stats.as *= m.as;
  u.stats.crit += m.crit;
  u.stats.hp *= m.max_hp;
  u.max_hp *= m.max_hp;
}

/** Expire effects and rebuild unit / team multipliers and the sides' tactics. */
function apply(state: MatchState, rt: CardRuntime): void {
  rt.active = rt.active.filter((a) => a.until > state.t + 1e-9);
  for (const team of ["blue", "red"] as Team[]) {
    const keepNext = rt.team[team].next_score;
    const keepUntil = rt.team[team].next_score_until;
    rt.team[team] = { ...emptyTeamMods(), next_score: keepNext, next_score_until: keepUntil };
    if (rt.mark[team] && rt.mark[team]!.until <= state.t + 1e-9) rt.mark[team] = null;
    if (!state.strategy) {
      Object.assign(team === "blue" ? state.config.blue.tactics : state.config.red.tactics, rt.tactics[team]);
    }
  }
  if (state.strategy) applyStrategy(state, state.strategy);
  for (const u of state.units) u.card = undefined;
  const want: Record<string, NonNullable<UnitState["card_stat"]>> = {};
  for (const a of rt.active) {
    if (a.stat === "tactic") Object.assign(a.team === "blue" ? state.config.blue.tactics : state.config.red.tactics, a.tactic);
    else if (a.stat === "contest") rt.team[a.team].contest = true;
    else if (a.stat === "cap" || a.stat === "respawn" || a.stat === "tick_rate") rt.team[a.team][a.stat] *= 1 + a.v;
    else if (a.stat === "respawn_add" && !a.unit) rt.team[a.team].respawn_add += a.v;
    else if (a.stat === "taken_slot") {
      for (const u of state.units) {
        if (u.team !== a.team || u.slot !== a.slot) continue;
        const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
        m.taken *= 1 + a.v;
      }
    }     else if (a.stat === "taken_range") {
      for (const u of state.units) {
        if (u.team !== a.team || (a.unit && u.id !== a.unit)) continue;
        const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
        m.taken_range = { r: a.r ?? 5, v: a.v };
      }
    } else if (a.stat === "qw_amp" || a.stat === "ability_dmg" || a.stat === "r_cd" || a.stat === "r_stun") {
      for (const u of state.units) {
        if (u.team !== a.team || (a.unit && u.id !== a.unit)) continue;
        const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
        const ab = (m.abil ??= {});
        ab[a.stat] = (ab[a.stat] ?? 0) + a.v;
      }
    } else if (a.stat === "q_charge" || a.stat === "w_reset_on_takedown") {
      for (const u of state.units) {
        if (u.team !== a.team || (a.unit && u.id !== a.unit)) continue;
        const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
        if (a.stat === "q_charge") m.q_charge = true;
        else m.w_reset = true;
      }
    } else if (a.stat === "xp" || a.stat === "mark" || a.stat === "next_score") {
      /* handled at fire */
    } else if (a.stat === "atk" || a.stat === "as" || a.stat === "crit" || a.stat === "max_hp") {
      for (const u of state.units) {
        if (u.team !== a.team || (a.unit && u.id !== a.unit) || (a.slot && u.slot !== a.slot)) continue;
        const w = (want[u.id] ??= { atk: 1, as: 1, crit: 0, max_hp: 1 });
        if (a.stat === "crit") w.crit += a.v;
        else w[a.stat] *= 1 + a.v;
      }
    } else if (a.stat === "ranged_reflect") {
      for (const u of state.units) {
        if (u.team !== a.team || (a.unit && u.id !== a.unit)) continue;
        const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
        m.ranged_reflect = { r: a.r ?? 5, v: a.v };
      }
    } else if (a.stat === "nth_hit" && a.procKind) {
      for (const u of state.units) {
        if (u.team !== a.team || (a.unit && u.id !== a.unit)) continue;
        const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
        (m.nth_hit ??= []).push({ n: a.n ?? 3, kind: a.procKind, v: a.v, vsCls: a.cls });
      }
    } else if (
      a.stat === "onhit_hp_pct" ||
      a.stat === "onhit_tank_pct" ||
      a.stat === "resist_shred" ||
      a.stat === "reflect" ||
      a.stat === "sunfire_aura" ||
      a.stat === "frostbite_burn" ||
      a.stat === "called_shot_bonus"
    ) {
      for (const u of state.units) {
        if (u.team !== a.team || (a.unit && u.id !== a.unit)) continue;
        const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
        if (a.stat === "called_shot_bonus") m.called_shot_bonus = true;
        else if (a.stat === "resist_shred" || a.stat === "sunfire_aura" || a.stat === "frostbite_burn")
          m[a.stat] = Math.max(m[a.stat] ?? 0, a.v);
        else m[a.stat] = (m[a.stat] ?? 0) + a.v;
      }
    } else if (
      a.stat === "skill_crit" ||
      a.stat === "respawn_add" ||
      a.stat === "respawn_mult" ||
      a.stat === "respawn_surge" ||
      a.stat === "echo_ult" ||
      a.stat === "mirror_support" ||
      a.stat === "ally_recast" ||
      a.stat === "undying" ||
      a.stat === "martyr" ||
      a.stat === "domino" ||
      a.stat === "monarch" ||
      a.stat === "soulstealer" ||
      a.stat === "bounty_theft" ||
      a.stat === "ascended_mvp" ||
      a.stat === "convergence_crown"
    ) {
      for (const u of state.units) {
        if (u.team !== a.team || (a.unit && u.id !== a.unit)) continue;
        const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
        if (a.stat === "skill_crit") m.skill_crit = true;
        else if (a.stat === "monarch") m.monarch = true;
        else if (a.stat === "bounty_theft") m.bounty_theft = true;
        else if (a.stat === "ally_recast") m.ally_recast = true;
        else if (a.stat === "mirror_support") m.mirror_support = Math.max(m.mirror_support ?? 0, a.v);
        else if (a.stat === "respawn_add" || a.stat === "respawn_mult") m[a.stat] = (m[a.stat] ?? 0) + a.v;
        else m[a.stat] = Math.max(m[a.stat] ?? 0, a.v);
      }
    } else
      for (const u of state.units) {
        if (u.team !== a.team || (a.unit && u.id !== a.unit)) continue;
        const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
        if (a.stat === "execute") m.execute = Math.max(m.execute ?? 0, a.v);
        else if (a.stat === "lifesteal" || a.stat === "refund" || a.stat === "tenacity") m[a.stat] = (m[a.stat] ?? 0) + a.v;
        else if (a.stat === "vs_class") {
          for (const o of state.units)
            if (o.team !== u.team && CHAMPIONS[o.champ]?.class === a.cls)
              (m.vs ??= {})[o.champ] = (m.vs?.[o.champ] ?? 0) + a.v;
        } else if (a.stat === "dmg" || a.stat === "taken" || a.stat === "ms" || a.stat === "cd") m[a.stat] *= 1 + a.v;
      }
  }
  for (const u of state.units) if (u.card_stat || want[u.id]) moveCardStats(u, want[u.id]);
  // Apply infinite snowball stacks (Soulstealer / Bounty Theft): +12% dmg & +6% lifesteal per stack!
  for (const u of state.units) {
    const stk = u.snowball_stacks ?? 0;
    if (stk <= 0) continue;
    const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
    const per = m.soulstealer ?? 0.12;
    m.dmg *= 1 + stk * per;
    m.lifesteal = (m.lifesteal ?? 0) + stk * (per * 0.5);
  }
  // Apply active marks: team deals +v to the marked unit (never stacks).
  for (const team of ["blue", "red"] as Team[]) {
    const mk = rt.mark[team];
    if (!mk) continue;
    for (const u of state.units) {
      if (u.team !== team) continue;
      const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
      (m.vs_unit ??= {})[mk.unit] = mk.v;
    }
  }
  for (const u of state.units) if (u.card?.tenacity || u.status.tenacity) u.status.tenacity = Math.min(0.9, u.card?.tenacity ?? 0);
  // Prune expired Shred Zones & apply Gravity Shred Zone slow to enemies inside!
  if (state.shred_zones?.length) {
    state.shred_zones = state.shred_zones.filter((z) => z.until > state.t + 1e-9);
    for (const z of state.shred_zones) {
      if (!z.slow) continue;
      for (const u of state.units) {
        if (!u.alive || u.team === z.team) continue;
        if (Math.hypot(u.x - z.x, u.y - z.y) <= z.r) {
          const m: UnitMods = (u.card ??= { dmg: 1, taken: 1, ms: 1, cd: 1 });
          m.ms *= Math.max(0.25, 1 - z.slow);
        }
      }
    }
  }
}

/** Spell Thief: when a stolen R runs out the holder's own R returns, its cooldown capped at the own R's full cooldown.
 * An R still winding up or channelling keeps its stolen kit until it ends. */
function expireStolenR(state: MatchState): void {
  for (const u of state.units) {
    const st = u.stolen_r;
    if (!st || state.t < st.until - 1e-9 || u.cast_skill === "R" || u.channel?.skill === "R") continue;
    u.stolen_r = undefined;
    u.cd_r = Math.min(u.cd_r, abilityFor(u, "R").CD_s);
  }
}

/** One tick of the card runtime. Returns true when a card scored. */
export function tickCards(
  state: MatchState,
  c: Constants,
  rt: CardRuntime,
  events: SimEvent[],
  emit: (type: string, p: Record<string, unknown>) => void,
): boolean {
  const f = scan(state, rt, events, c);
  expireStolenR(state);
  let scored = false;

  // Bind first-credited holders once cards exist.
  for (const team of ["blue", "red"] as Team[]) {
    state.config.cards![team].forEach((card) => {
      const cred = rt.credited[team];
      if (!cred.holder) cred.holder = `${team}:${card.owner}` as UnitId;
    });
  }

  for (const team of ["blue", "red"] as Team[]) {
    const majority = Object.values(rt.owner).filter((t) => t === team).length >= 2 || state.zone?.owner === team;
    if (!majority) rt.holdSince[team] = null;
    else rt.holdSince[team] ??= state.t;

    const enemyMaj =
      Object.values(rt.owner).filter((t) => t === other(team)).length >= 2 || state.zone?.owner === other(team);
    if (!enemyMaj) rt.enemyHoldSince[team] = null;
    else rt.enemyHoldSince[team] ??= state.t;
  }

  for (const team of ["blue", "red"] as Team[]) {
    state.config.cards![team].forEach((card, i) => {
      // Overload is inert for holders whose R cannot hit several enemies: closed at tick 1, no upfront, no fail event.
      if (state.tick === 1 && card.trigger.on === "multi_ult") {
        const champ = state.units.find((u) => u.id === `${team}:${card.owner}`)?.champ;
        if (champ && !rShapeHitsMultipleEnemies(champ)) rt.closed[team][i] = true;
      }
      if (rt.closed[team][i] && state.tick === 1) return;
      if (state.tick === 1 && card.upfront) {
        const n0 = rt.active.length;
        const g = applyEffects(state, rt, team, card, card.upfront);
        if (card.upfront_until_fire) {
          for (const a of rt.active.slice(n0)) {
            a.until = Infinity;
            a.src = `${card.id}:${team}`;
          }
        }
        if (g.score + g.enemyScore > 0) scored = true;
      }
      if (rt.fired[team][i] && !card.repeat) return;
      const owner = `${team}:${card.owner}` as UnitId;
      // Gamble: a deadline or fail shuts the reward trigger; a repeating fail keeps applying until `until`.
      const tr = card.trigger,
        fail = card.fail;
      const foe = `${other(team)}:${tr.role}`;
      const failNow =
        (fail?.on === "holder_death" && f.died.has(owner)) ||
        (fail?.on === "holder_kill" && f.killed.has(owner)) ||
        (fail?.on === "rival_kills_holder" &&
          (rt.slotKills[`${foe}>${owner}`] ?? 0) > 0 &&
          !rt.slotKills[`${owner}>${foe}`]);
      const failOpen = failNow && (fail!.until == null || state.t < fail!.until - 1e-9);
      const failFx = (): void => {
        if (fail!.transfer) {
          // The enemy side's copy of this card (mirror match) is consumed so each side pays out once.
          const j = state.config.cards![other(team)].findIndex((c2) => c2.id === card.id);
          const paid = j >= 0 && rt.fired[other(team)][j];
          if (j >= 0) {
            rt.fired[other(team)][j] = true;
            rt.closed[other(team)][j] = true;
          }
          emit("card_fail", { team, card_id: card.id, owner });
          if (!paid && fire(state, rt, other(team), card, emit, foe as UnitId)) scored = true;
          return;
        }
        const g = applyEffects(state, rt, team, card, fail!.effects);
        if (g.score + g.enemyScore > 0) scored = true;
        emit("card_fail", { team, card_id: card.id, owner, ...(g.enemyScore ? { enemy_score: g.enemyScore } : {}) });
      };
      if (rt.closed[team][i]) {
        if (failOpen && fail!.repeat) failFx();
        return;
      }
      // A repeating card that has fired ignores its deadline.
      if (tr.by != null && !(card.repeat && rt.fired[team][i]) && state.t >= tr.by - 1e-9) {
        if (tr.t != null && Math.abs(tr.by - tr.t) < 1e-9 && holds(state, c, rt, team, owner, tr, f)) {
          rt.fired[team][i] = true;
          if (fire(state, rt, team, card, emit)) scored = true;
          return;
        }
        rt.closed[team][i] = true;
        if (fail?.on === "deadline") failFx();
        else emit("card_fail", { team, card_id: card.id, owner });
        return;
      }
      if (failOpen) {
        rt.closed[team][i] = true;
        failFx();
        return;
      }
      // Keep credited.holder aligned with this card when it's the first_credited card.
      if (card.trigger.on === "first_credited") rt.credited[team].holder = owner;
      const now = holds(state, c, rt, team, owner, card.trigger, f);
      const edge = now && !rt.was[team][i];
      rt.was[team][i] = now;
      if (!edge || (rt.fired[team][i] && !card.repeat)) return;
      rt.fired[team][i] = true;
      if (fire(state, rt, team, card, emit)) scored = true;
    });
  }
  apply(state, rt);
  return scored;
}
