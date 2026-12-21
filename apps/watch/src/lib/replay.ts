import { digestEvents } from "@sim/canonical";
import { statsAtLevel } from "@sim/stats";
import type { SimEvent as CoreSimEvent } from "@sim/types";
import {
  isStatusIconKind,
  skillMetaByName,
} from "./skill-meta";
import {
  autoProjectileKey,
  isTaviHighTideCast,
  skillVfxRecipe,
  TAVI_HIGH_TIDE_RADIUS,
} from "./skill-vfx";
import { DUMMY_MAX_HP, spawnPose, unitId } from "./spawn";
import { ULT_AFTER_HIT_S, ULT_PRE_HIT_MAX_S, ULT_RULES } from "./ult-vfx";
import type {
  HitFlashFx,
  KillBurstFx,
  MatchEffects,
  MatchViewState,
  ProjectileFx,
  SimEvent,
  ScoreSplit,
  SkillTagFx,
  Slot,
  StatusIconFx,
  Team,
  TacticView,
  TelegraphFx,
  UltFx,
  UltPulseFx,
  UnitId,
  UnitView,
} from "./types";
import { CHAMP_ART, SLOTS } from "./types";

const SKILL_TAG_DUR = 0.8;
const HIT_FLASH_DUR = 0.22;
const ULT_PULSE_DUR = 0.28;
const CASTER_FLASH_DUR = 0.22;

/**
 * Pure replay: derive MatchViewState at tick T from the event log only.
 * Never invokes the sim core and never mutates the source events array.
 */
export class ReplayEngine {
  readonly events: readonly SimEvent[];
  private _digest: string | null = null;
  readonly maxTick: number;
  readonly eventsByTick: ReadonlyMap<number, readonly SimEvent[]>;
  readonly indexBySeq: ReadonlyMap<number, number>;

  /** Slugs that have a body sheet. Everyone else stays a labelled circle. */
  readonly knownArt: ReadonlySet<string>;

  private scoreToWin = 10;

  constructor(events: SimEvent[], knownArt: ReadonlySet<string> = CHAMP_ART) {
    this.knownArt = knownArt;
    this.events = Object.freeze(events.slice());
    // Known from tick 0 so the top bar never shows the default first.
    const init = this.events.find((e) => e.type === "objectives_init");
    if (typeof init?.score_to_win === "number") this.scoreToWin = init.score_to_win;
    let maxTick = 0;
    const byTick = new Map<number, SimEvent[]>();
    const bySeq = new Map<number, number>();
    for (let i = 0; i < this.events.length; i++) {
      const ev = this.events[i]!;
      maxTick = Math.max(maxTick, ev.tick);
      const list = byTick.get(ev.tick);
      if (list) list.push(ev);
      else byTick.set(ev.tick, [ev]);
      bySeq.set(ev.seq, i);
    }
    this.maxTick = maxTick;
    this.eventsByTick = byTick;
    this.indexBySeq = bySeq;
  }

  /** Lazily compute and cache the SHA-256 event digest on first access. */
  get digest(): string {
    if (this._digest === null) {
      this._digest = digestEvents(this.events as CoreSimEvent[]);
    }
    return this._digest;
  }

  /** Recompute digest from a fresh parse of the same events — must match. */
  verifyDigestUnchanged(): { before: string; after: string; ok: boolean } {
    const after = digestEvents(this.events as CoreSimEvent[]);
    return { before: this.digest, after, ok: this.digest === after };
  }

  /** 2-slot forward cache to avoid thrashing when querying t and t+1 (e.g. interpolation). */
  private caches: Array<{ tick: number; state: MatchViewState; cursor: number }> = [];

  stateAt(tick: number): MatchViewState {
    const t = Math.max(0, Math.min(tick, this.maxTick));
    const exact = this.caches.find((c) => c.tick === t);
    if (exact) {
      return cloneState(exact.state);
    }
    let best: { tick: number; state: MatchViewState; cursor: number } | null = null;
    for (const c of this.caches) {
      if (c.tick < t && (!best || c.tick > best.tick)) {
        best = c;
      }
    }
    let state: MatchViewState;
    let cursor: number;
    if (best) {
      state = cloneState(best.state);
      cursor = best.cursor;
    } else {
      state = emptyState();
      state.scoreToWin = this.scoreToWin;
      cursor = 0;
    }
    while (cursor < this.events.length) {
      const ev = this.events[cursor]!;
      if (ev.tick > t) break;
      applyEvent(state, ev, this.knownArt, this.events, cursor);
      cursor += 1;
    }
    state.tick = t;
    state.t = t / 10;
    this.caches.push({ tick: t, state: cloneState(state), cursor });
    if (this.caches.length > 2) {
      this.caches.shift();
    }
    // Apply non-cached view-only anticipation lookahead (next 160ms) so wind-ups peak on exact release/hit!
    const view = cloneState(state);
    applyAnticipationLookahead(view, this.events, cursor, t);
    return view;
  }

  eventsUpTo(tick: number): SimEvent[] {
    return this.events.filter((e) => e.tick <= tick);
  }

  tickForSeq(seq: number): number | null {
    const idx = this.indexBySeq.get(seq);
    if (idx === undefined) return null;
    return this.events[idx]!.tick;
  }
}

function cloneEffects(e: MatchEffects): MatchEffects {
  return {
    telegraphs: e.telegraphs.map((x) => ({ ...x })),
    projectiles: e.projectiles.map((x) => ({ ...x })),
    hitFlashes: e.hitFlashes.map((x) => ({ ...x })),
    statuses: e.statuses.map((x) => ({ ...x })),
    skillTags: e.skillTags.map((x) => ({ ...x })),
    ultPulses: e.ultPulses.map((x) => ({ ...x })),
    casterFlashes: e.casterFlashes.map((x) => ({ ...x })),
    ults: e.ults.map((x) => ({ ...x })),
    killBursts: e.killBursts.map((x) => ({ ...x })),
    damageNums: e.damageNums.map((x) => ({ ...x })),
    twoFaces: e.twoFaces.map((x) => ({ ...x })),
    skillStrips: e.skillStrips.map((x) => ({ ...x })),
  };
}

function emptyEffects(): MatchEffects {
  return {
    telegraphs: [],
    projectiles: [],
    hitFlashes: [],
    statuses: [],
    skillTags: [],
    ultPulses: [],
    casterFlashes: [],
    ults: [],
    killBursts: [],
    damageNums: [],
    twoFaces: [],
    skillStrips: [],
  };
}

function cloneState(s: MatchViewState): MatchViewState {
  const units = {} as Record<UnitId, UnitView>;
  for (const id of Object.keys(s.units) as UnitId[]) {
    units[id] = { ...s.units[id]!, kda: { ...s.units[id]!.kda } };
  }
  return {
    ...s,
    units,
    blueLineup: s.blueLineup.slice(),
    redLineup: s.redLineup.slice(),
    fallbackChamps: s.fallbackChamps.slice(),
    points: s.points.map((p) => ({ ...p })),
    majority: s.majority ? { ...s.majority } : null,
    split: { blue: { ...s.split.blue }, red: { ...s.split.red } },
    orbs: s.orbs.map((o) => ({ ...o })),
    buffs: s.buffs.map((o) => ({ ...o })),
    fightBlue: s.fightBlue ? { ...s.fightBlue } : null,
    fightRed: s.fightRed ? { ...s.fightRed } : null,
    effects: cloneEffects(s.effects),
    streaks: { ...s.streaks },
    lastKillT: { ...s.lastKillT },
  };
}

/** Active VFX intervals at sim time `t` (inclusive start, exclusive end). */
export function activeEffectsAt(
  effects: MatchEffects,
  t: number,
): {
  telegraphs: TelegraphFx[];
  projectiles: ProjectileFx[];
  hitFlashes: HitFlashFx[];
  statuses: StatusIconFx[];
  skillTags: SkillTagFx[];
  ultPulses: UltPulseFx[];
  casterFlashes: import("./types").CasterFlashFx[];
  ults: UltFx[];
  killBursts: KillBurstFx[];
  damageNums: import("./types").DamageNumFx[];
  twoFaces: import("./types").TwoFacesFx[];
  skillStrips: import("./types").SkillStripFx[];
} {
  const live = <T extends { startedAt: number; endsAt: number }>(list: T[]) =>
    list.filter((x) => x.startedAt <= t && t < x.endsAt);
  return {
    telegraphs: live(effects.telegraphs),
    projectiles: effects.projectiles.filter(
      (p) => p.spawnT <= t && t < p.endedAt,
    ),
    hitFlashes: live(effects.hitFlashes),
    statuses: live(effects.statuses),
    skillTags: live(effects.skillTags),
    ultPulses: live(effects.ultPulses),
    casterFlashes: live(effects.casterFlashes),
    ults: live(effects.ults),
    killBursts: live(effects.killBursts),
    damageNums: live(effects.damageNums),
    twoFaces: live(effects.twoFaces),
    skillStrips: live(effects.skillStrips),
  };
}

function emptyState(): MatchViewState {
  const units = {} as Record<UnitId, UnitView>;
  for (const team of ["blue", "red"] as Team[]) {
    for (const slot of SLOTS) {
      const id = unitId(team, slot);
      const pose = spawnPose(team, slot);
      units[id] = {
        id,
        team,
        slot,
        champ: "unknown",
        x: pose.x,
        y: pose.y,
        vx: 0,
        vy: 0,
        hp: DUMMY_MAX_HP,
        maxHp: DUMMY_MAX_HP,
        xp: 0,
        level: 1,
        alive: true,
        respawnAt: null,
        facing: team === "blue" ? "right" : "left",
        hitStartedAt: null,
        attackStartedAt: null,
        castStartedAt: null,
        castDur: 0,
        castSkill: null,
        deathStartedAt: null,
        fallback: true,
        intent: null,
        targetId: null,
        kda: { k: 0, d: 0, a: 0 },
      };
    }
  }
  return {
    tick: 0,
    t: 0,
    seed: null,
    constantsHash: null,
    scoreToWin: 10,
    majorityTickS: 15,
    scoreBlue: 0,
    scoreRed: 0,
    ended: false,
    endReason: null,
    winner: null,
    units,
    blueLineup: [],
    redLineup: [],
    fallbackChamps: [],
    zoneOwner: null,
    points: [],
    majority: null,
    tactics: { blue: null, red: null },
    split: { blue: { kills: 0, obj: 0, objAt: -1 }, red: { kills: 0, obj: 0, objAt: -1 } },
    orbs: [],
    buffs: [],
    fightBlue: null,
    fightRed: null,
    effects: emptyEffects(),
    streaks: {},
    lastKillT: {},
  };
}

function tacticView(raw: unknown): TacticView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { preset?: unknown; aggression?: unknown };
  return {
    preset: typeof r.preset === "string" ? r.preset : "custom",
    aggression: typeof r.aggression === "number" ? r.aggression : 0,
  };
}

/** Credit the score delta of a scoring event to kills or objectives. */
function addSplit(state: MatchViewState, ev: SimEvent, kind: "kills" | "obj"): void {
  if ((ev.team !== "blue" && ev.team !== "red") || typeof ev.score_after !== "number") return;
  const prev = ev.team === "blue" ? state.scoreBlue : state.scoreRed;
  const d = Math.max(0, ev.score_after - prev);
  state.split[ev.team][kind] += d;
  if (kind === "obj" && d > 0) state.split[ev.team].objAt = ev.t;
}

/**
 * View-only anticipation lookahead (next 2 ticks = 0.2s):
 * Peeks ahead in the immutable event tape for imminent projectile_spawn or melee auto hits
 * so champions coil back BEFORE release and snap to peak strike/recoil at the exact release/hit tick!
 */
function applyAnticipationLookahead(
  state: MatchViewState,
  events: readonly SimEvent[],
  cursor: number,
  tick: number,
): void {
  const maxTick = tick + 2; // 0.20s max lookahead window
  for (const u of Object.values(state.units)) {
    u.upcomingAttackAt = null;
  }
  const rangedSpawned = new Set<string>();
  for (let i = cursor; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.tick > maxTick) break;
    if (ev.tick <= tick) continue;
    if (ev.type === "projectile_spawn") {
      const u = getUnit(state, ev.unit_id);
      if (!u || !u.alive || u.upcomingAttackAt != null) continue;
      // Don't interrupt an active cast wind-up (casts already have cast_start..cast_end anticipation!)
      if (u.castStartedAt != null && state.t - u.castStartedAt < u.castDur) continue;
      rangedSpawned.add(u.id);
      u.upcomingAttackAt = ev.t;
      const aim = resolveUpcomingAim(state, events, i, u, ev);
      if (aim) {
        u.attackAimX = aim.x;
        u.attackAimY = aim.y;
        if (Math.abs(aim.x - u.x) > 0.05) u.facing = aim.x >= u.x ? "right" : "left";
      }
    } else if (ev.type === "hit" && (ev.skill_id === "auto" || ev.skill_id === "attack")) {
      const src = getUnit(state, ev.source_id);
      const tgt = getUnit(state, ev.target_id);
      if (!src || !src.alive || !tgt || src.upcomingAttackAt != null) continue;
      if (rangedSpawned.has(src.id)) continue;
      // Skip ranged autos whose projectile is already in flight!
      const inFlight = state.effects.projectiles.some(
        (p) => p.unitId === src.id && p.isAuto && p.spawnT <= state.t && p.endedAt >= ev.t - 0.15,
      );
      if (inFlight) continue;
      if (src.castStartedAt != null && state.t - src.castStartedAt < src.castDur) continue;
      src.upcomingAttackAt = ev.t;
      src.attackAimX = tgt.x;
      src.attackAimY = tgt.y;
      if (Math.abs(tgt.x - src.x) > 0.05) src.facing = tgt.x >= src.x ? "right" : "left";
    }
  }
}

function resolveUpcomingAim(
  state: MatchViewState,
  events: readonly SimEvent[],
  spawnIdx: number,
  u: UnitView,
  ev: SimEvent,
): { x: number; y: number } | null {
  const skillId = typeof ev.skill_id === "string" ? ev.skill_id : "auto";
  const isAuto = skillId === "auto" || skillId === "attack";
  if (!isAuto && typeof ev.x === "number" && typeof ev.y === "number") {
    return { x: ev.x, y: ev.y };
  }
  const match = findMatchingHitTarget(events, spawnIdx, u.id, skillId, ev.t);
  if (match) {
    const tgt = getUnit(state, match.targetId);
    if (tgt) return { x: tgt.x, y: tgt.y };
  }
  if (u.targetId) {
    const tgt = getUnit(state, u.targetId);
    if (tgt) return { x: tgt.x, y: tgt.y };
  }
  return null;
}

/** Look ahead in the event tape to bind a launched projectile to its exact hit target & arrival tick. */
function findMatchingHitTarget(
  events: readonly SimEvent[] | undefined,
  fromIdx: number,
  sourceId: UnitId,
  skillId: string,
  spawnT: number,
): { targetId: UnitId; hitT: number } | null {
  if (!events) return null;
  const maxT = spawnT + 1.5;
  for (let i = fromIdx + 1; i < events.length; i++) {
    const e = events[i]!;
    if (e.t > maxT) break;
    if (
      e.type === "hit" &&
      e.source_id === sourceId &&
      (e.skill_id === skillId || (skillId === "auto" && e.skill_id === "attack"))
    ) {
      if (typeof e.target_id === "string") {
        return { targetId: e.target_id as UnitId, hitT: e.t };
      }
    }
  }
  return null;
}

function applyEvent(
  state: MatchViewState,
  ev: SimEvent,
  knownArt: ReadonlySet<string>,
  allEvents?: readonly SimEvent[],
  eventIdx = 0,
): void {
  switch (ev.type) {
    case "match_start": {
      state.seed = typeof ev.seed === "number" ? ev.seed : null;
      state.constantsHash =
        typeof ev.constants_hash === "string" ? ev.constants_hash : null;
      const blue = Array.isArray(ev.blue_lineup)
        ? (ev.blue_lineup as string[])
        : [];
      const red = Array.isArray(ev.red_lineup) ? (ev.red_lineup as string[]) : [];
      state.tactics = { blue: tacticView(ev.blue_tactics), red: tacticView(ev.red_tactics) };
      state.blueLineup = blue;
      state.redLineup = red;
      applyLineup(state, "blue", blue, knownArt);
      applyLineup(state, "red", red, knownArt);
      break;
    }
    case "pos":
    case "move": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      const nx = typeof ev.x === "number" ? ev.x : u.x;
      const ny = typeof ev.y === "number" ? ev.y : u.y;
      // View-only arrival smear for instantaneous dashes / displacements:
      // a one-tick position jump becomes a zero-length dash telegraph from
      // the old pose to the new one (rendered as a ghost trail).
      if (Math.hypot(nx - u.x, ny - u.y) >= 0.75) {
        state.effects.telegraphs.push({
          id: `dashland:${u.id}:${ev.seq}`,
          unitId: u.id,
          champ: u.champ,
          team: u.team,
          skillId: typeof ev.skill_id === "string" ? ev.skill_id : "dash",
          skillKey: "?",
          kind: "dash",
          isUlt: false,
          startedAt: ev.t,
          endsAt: ev.t + 0.5,
          aimX: u.x,
          aimY: u.y,
          targetId: null,
          radius: 0,
          width: 0,
        });
      }
      u.x = nx;
      u.y = ny;
      if (typeof ev.vx === "number") u.vx = ev.vx;
      if (typeof ev.vy === "number") u.vy = ev.vy;
      // Facing from movement; hold last while idle.
      if (typeof ev.vx === "number" && Math.abs(ev.vx) > 1e-6) {
        u.facing = ev.vx > 0 ? "right" : "left";
      }
      break;
    }
    case "xp_gain": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      if (typeof ev.amount === "number") u.xp += ev.amount;
      break;
    }
    case "level_up": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      if (typeof ev.new_level === "number") {
        u.level = ev.new_level;
        try {
          const s = statsAtLevel(u.champ, u.level);
          const gained = s.hp - u.maxHp;
          u.maxHp = s.hp;
          u.hp = Math.min(s.hp, u.hp + Math.max(0, gained));
        } catch {
          /* unknown champ keeps the previous bar */
        }
      }
      break;
    }
    case "hit": {
      const u = getUnit(state, ev.target_id);
      if (u) {
        if (typeof ev.hp_after === "number") {
          // A burst of hits within 0.8 s shows as one damage chunk on the HP bar.
          if (!(u.chipAt !== undefined && ev.t - u.chipAt < 0.8)) u.chipHp = u.hp;
          u.chipAt = ev.t;
          u.hp = ev.hp_after;
        }
        if (u.alive) u.hitStartedAt = ev.t;
      }
      const src = getUnit(state, ev.source_id);
      if (src?.alive && (ev.skill_id === "auto" || ev.skill_id === "attack")) {
        // Only trigger attack anim on hit if NO ranged projectile already triggered it on spawn!
        const fromProj = state.effects.projectiles.some(
          (p) => p.unitId === src.id && p.isAuto && p.spawnT <= ev.t && p.endedAt >= ev.t - 0.15,
        );
        if (!fromProj) {
          src.attackStartedAt = ev.t;
          if (u) {
            src.attackAimX = u.x;
            src.attackAimY = u.y;
            if (Math.abs(u.x - src.x) > 0.05) src.facing = u.x >= src.x ? "right" : "left";
          }
        }
      }
      applyHitFx(state, ev);
      break;
    }
    case "cast_start": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      u.castStartedAt = ev.t;
      u.castSkill = typeof ev.skill_id === "string" ? ev.skill_id : "";
      u.castDur = typeof ev.cast_time === "number" ? ev.cast_time : 0.4;
      const tgt = getUnit(state, ev.target_id);
      const aimX = typeof ev.x === "number" ? ev.x : (tgt?.x ?? u.x);
      const aimY = typeof ev.y === "number" ? ev.y : (tgt?.y ?? u.y);
      u.castAimX = aimX;
      u.castAimY = aimY;
      if (Math.abs(aimX - u.x) > 0.05) u.facing = aimX >= u.x ? "right" : "left";
      applyCastStartFx(state, u, ev);
      applyUltCastStart(state, u, ev);
      break;
    }
    case "cast_cancel": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      u.castStartedAt = null;
      u.castSkill = null;
      u.castDur = 0;
      applyCastCancelFx(state, u.id, ev.t);
      cancelPendingUlt(state, u.id, ev.t);
      break;
    }
    case "cast_end": {
      const u = getUnit(state, ev.unit_id);
      if (u && u.alive) {
        u.castReleasedAt = ev.t;
        if (u.castAimX != null && Math.abs(u.castAimX - u.x) > 0.05) {
          u.facing = u.castAimX >= u.x ? "right" : "left";
        }
        const sid = typeof ev.skill_id === "string" ? ev.skill_id : (u.castSkill ?? "");
        const meta = sid ? skillMetaByName(sid) : undefined;
        if (meta?.key === "R") {
          u.rReadyAt = ev.t + meta.cd_s;
        }
      }
      applyUltCastEnd(state, ev);
      applyCastEndFx(state, ev);
      break;
    }
    case "projectile_spawn": {
      applyUltLand(state, ev);
      applyProjectileSpawnFx(state, ev, allEvents, eventIdx);
      break;
    }
    case "crater_start": {
      const u = getUnit(state, ev.unit_id);
      const skillId = typeof ev.skill_id === "string" ? ev.skill_id : "";
      if (u && u.champ === "helvar" && skillId === "Faultline") {
        state.effects.skillStrips.push({
          id: `strip:helvar-fissure:${ev.seq}`,
          champ: "helvar",
          slug: "helvar-w-fissure",
          team: u.team,
          unitId: u.id,
          followId: null,
          x: u.x,
          y: u.y,
          aimX: typeof ev.x === "number" ? ev.x : u.x,
          aimY: typeof ev.y === "number" ? ev.y : u.y,
          startedAt: ev.t,
          endsAt:
            ev.t +
            (typeof ev.duration_s === "number" ? ev.duration_s : 2),
        });
      }
      break;
    }
    case "status_apply": {
      applyStatusApplyFx(state, ev);
      break;
    }
    case "curtain_absorb": {
      applyCurtainAbsorbFx(state, ev);
      break;
    }
    case "status_expire": {
      applyStatusExpireFx(state, ev);
      break;
    }
    case "shield_apply": {
      applyShieldFx(state, ev);
      break;
    }
    case "heal": {
      const src = getUnit(state, ev.source_id);
      const tid = typeof ev.target_id === "string" ? ev.target_id : "";
      if (src?.champ === "ysol" && ev.skill_id === "Kiln Bell" && tid) {
        spawnYsolAirMark(state, ev, "ysol-kiln-bell", tid, src.id);
      }
      if (src?.champ === "vashti" && ev.skill_id === "Undertow" && tid) {
        const slug = ev.tide === true ? "vashti-undertow-tide" : "vashti-undertow";
        const already = state.effects.skillStrips.some(
          (s) =>
            s.champ === "vashti" &&
            s.slug === slug &&
            s.followId === src.id &&
            s.endsAt > ev.t &&
            ev.t - s.startedAt < 0.05,
        );
        if (!already) {
          state.effects.skillStrips.push({
            id: `strip:undertow:${ev.seq}`,
            champ: "vashti",
            slug,
            team: src.team,
            unitId: src.id,
            followId: src.id,
            x: src.x,
            y: src.y,
            startedAt: ev.t,
            endsAt: ev.t + 0.4,
            radius: 0,
            persistent: true,
          });
        }
      }
      break;
    }
    case "rhythm_stack": {
      const src = getUnit(state, ev.unit_id);
      if (!src || src.champ !== "pell") break;
      const stacks = typeof ev.stacks === "number" ? ev.stacks : 0;
      if (ev.reset === true) playPellRhythmReset(state, src, ev.t, ev.seq);
      if (stacks > 0) upsertPellRhythmBase(state, src, stacks, ev.t, ev.seq);
      else endPellRhythmBase(state, src.id, ev.t);
      break;
    }
    case "rhythm_reset": {
      const src = getUnit(state, ev.unit_id);
      if (!src || src.champ !== "pell") break;
      playPellRhythmReset(state, src, ev.t, ev.seq);
      break;
    }
    case "rhythm_spend": {
      const src = getUnit(state, ev.unit_id);
      if (!src || src.champ !== "pell") break;
      playPellRhythmReset(state, src, ev.t, ev.seq);
      break;
    }
    case "as_buff": {
      const src = getUnit(state, ev.unit_id);
      if (!src || src.champ !== "pell" || ev.skill_id !== "Brace") break;
      const dur = typeof ev.duration_s === "number" ? ev.duration_s : 4;
      for (const s of state.effects.skillStrips) {
        if (
          s.champ === "pell" &&
          s.slug === "pell-brace" &&
          s.followId === src.id &&
          s.endsAt > ev.t
        ) {
          s.endsAt = ev.t;
        }
      }
      state.effects.skillStrips.push({
        id: `strip:pell-brace:${ev.seq}`,
        champ: "pell",
        slug: "pell-brace",
        team: src.team,
        unitId: src.id,
        followId: src.id,
        x: src.x,
        y: src.y,
        startedAt: ev.t,
        endsAt: ev.t + dur,
        radius: 0,
        persistent: true,
      });
      break;
    }
    case "ricochet": {
      const src = getUnit(state, ev.source_id);
      if (!src || src.champ !== "pell" || ev.skill_id !== "Skip Shot") break;
      const from = getUnit(state, ev.from_id);
      const to = getUnit(state, ev.to_id);
      if (!from || !to) break;
      state.effects.skillStrips.push({
        id: `strip:pell-ricochet:${ev.seq}`,
        champ: "pell",
        slug: "pell-skip-shot-ricochet",
        team: src.team,
        unitId: src.id,
        followId: null,
        x: from.x,
        y: from.y,
        aimX: to.x,
        aimY: to.y,
        orient: "along-aim",
        authoredLengthTiles: 3,
        radius: 0,
        startedAt: ev.t,
        endsAt: ev.t + 0.3,
        persistent: true,
      });
      break;
    }
    case "ricochet_gallery_start": {
      const src = getUnit(state, ev.unit_id);
      if (!src || src.champ !== "pell") break;
      const lockUntil =
        typeof ev.lock_until === "number"
          ? ev.lock_until
          : ev.t +
            (typeof ev.lock_duration_s === "number" ? ev.lock_duration_s : 2.5);
      const ids = Array.isArray(ev.target_ids) ? ev.target_ids : [];
      for (const tid of ids) {
        if (typeof tid !== "string") continue;
        const tgt = getUnit(state, tid);
        if (!tgt) continue;
        for (const s of state.effects.skillStrips) {
          if (
            s.champ === "pell" &&
            s.slug === "pell-lock-mark" &&
            s.followId === tgt.id &&
            s.endsAt > ev.t
          ) {
            s.endsAt = ev.t;
          }
        }
        state.effects.skillStrips.push({
          id: `strip:pell-lock:${ev.seq}:${tgt.id}`,
          champ: "pell",
          slug: "pell-lock-mark",
          team: src.team,
          unitId: src.id,
          followId: tgt.id,
          x: tgt.x,
          y: tgt.y,
          startedAt: ev.t,
          endsAt: lockUntil,
          radius: 0,
          persistent: true,
        });
      }
      break;
    }
    case "ricochet_gallery_shot": {
      const src = getUnit(state, ev.unit_id);
      if (!src || src.champ !== "pell") break;
      const ids = Array.isArray(ev.target_ids) ? ev.target_ids : [];
      const targets: UnitView[] = [];
      for (const id of ids) {
        if (typeof id !== "string") continue;
        const t = getUnit(state, id);
        if (t) targets.push(t);
      }
      if (!targets.length) break;
      const pairs: Array<[UnitView, UnitView]> = [];
      if (targets.length >= 2) {
        for (let i = 1; i < targets.length; i++) {
          pairs.push([targets[i - 1]!, targets[i]!]);
        }
      } else {
        pairs.push([src, targets[0]!]);
      }
      pairs.forEach(([from, to], i) => {
        state.effects.skillStrips.push({
          id: `strip:pell-gallery:${ev.seq}:${i}`,
          champ: "pell",
          slug: "pell-ricochet-gallery",
          team: src.team,
          unitId: src.id,
          followId: null,
          x: from.x,
          y: from.y,
          aimX: to.x,
          aimY: to.y,
          orient: "along-aim",
          authoredLengthTiles: 3,
          radius: 0,
          startedAt: ev.t,
          endsAt: ev.t + 0.24,
          persistent: true,
        });
      });
      break;
    }
    case "tide_zone_start": {
      const src = getUnit(state, ev.unit_id);
      if (!src || src.champ !== "vashti") break;
      const kind = typeof ev.kind === "string" ? ev.kind : "";
      const until =
        typeof ev.until === "number"
          ? ev.until
          : ev.t + (typeof ev.duration_s === "number" ? ev.duration_s : 2.5);
      if (kind === "tide_pool") {
        if (typeof ev.x !== "number" || typeof ev.y !== "number") break;
        state.effects.skillStrips.push({
          id: `strip:tide-pool:${ev.seq}`,
          champ: "vashti",
          slug: "vashti-tide-pool",
          team: src.team,
          unitId: src.id,
          followId: null,
          x: ev.x,
          y: ev.y,
          startedAt: ev.t,
          endsAt: until,
          radius: 0,
          layerOnly: "ground",
          persistent: true,
        });
      } else if (kind === "tidal_wave") {
        if (
          typeof ev.x0 !== "number" ||
          typeof ev.y0 !== "number" ||
          typeof ev.x1 !== "number" ||
          typeof ev.y1 !== "number"
        ) {
          break;
        }
        state.effects.skillStrips.push({
          id: `strip:flooded-current:${ev.seq}`,
          champ: "vashti",
          slug: "vashti-flooded-current",
          team: src.team,
          unitId: src.id,
          followId: null,
          x: ev.x0,
          y: ev.y0,
          aimX: ev.x1,
          aimY: ev.y1,
          orient: "along-aim",
          startedAt: ev.t,
          endsAt: until,
          radius: 0,
          layerOnly: "ground",
          persistent: true,
        });
      }
      break;
    }
    case "dr_buff": {
      if (ev.skill_id !== "Inner Peace") break;
      const src = getUnit(state, ev.source_id);
      const tgt = getUnit(state, ev.unit_id);
      if (!src || src.champ !== "ysol" || !tgt) break;
      const dur = typeof ev.duration_s === "number" ? ev.duration_s : 2;
      for (const s of state.effects.skillStrips) {
        if (
          s.champ === "ysol" &&
          s.slug === "ysol-inner-peace" &&
          s.followId === tgt.id &&
          s.endsAt > ev.t
        ) {
          s.endsAt = ev.t;
        }
      }
      state.effects.skillStrips.push({
        id: `strip:inner-peace:${ev.seq}`,
        champ: "ysol",
        slug: "ysol-inner-peace",
        team: src.team,
        unitId: src.id,
        followId: tgt.id,
        x: tgt.x,
        y: tgt.y,
        startedAt: ev.t,
        endsAt: ev.t + Math.max(0.1, dur),
        radius: 0,
      });
      break;
    }
    case "weaken_apply": {
      const src = getUnit(state, ev.source_id);
      const tid = typeof ev.target_id === "string" ? ev.target_id : "";
      if (src?.champ === "ysol" && tid) {
        spawnYsolAirMark(state, ev, "ysol-karmic-debt", tid, src.id);
      }
      break;
    }
    case "global_buff": {
      const src = getUnit(state, ev.source_id);
      if (src?.champ !== "ysol" || ev.skill_id !== "Great Vow") break;
      const targets = Array.isArray(ev.targets) ? ev.targets : [];
      for (const tid of targets) {
        if (typeof tid === "string") {
          spawnYsolAirMark(state, ev, "ysol-great-vow", tid, src.id);
        }
      }
      break;
    }
    case "twofaces_start": {
      const uid = typeof ev.unit_id === "string" ? ev.unit_id : "";
      const dur = typeof ev.duration_s === "number" ? ev.duration_s : 3;
      const u = getUnit(state, uid);
      if (uid && u) {
        state.effects.twoFaces.push({
          unitId: uid,
          startedAt: ev.t,
          endsAt: ev.t + dur,
        });
        // Authored Two Faces overlay strip (air over the normal sprite).
        state.effects.skillStrips.push({
          id: `strip:twofaces:${ev.seq}`,
          champ: "ivo",
          slug: "ivo-two-faces",
          team: u.team,
          unitId: uid,
          followId: uid,
          x: u.x,
          y: u.y,
          startedAt: ev.t,
          endsAt: ev.t + dur,
        });
      }
      break;
    }
    case "swap": {
      const src = getUnit(state, ev.source_id);
      const tgt = getUnit(state, ev.target_id);
      if (src && typeof ev.source_x === "number" && typeof ev.source_y === "number") {
        src.x = ev.source_x;
        src.y = ev.source_y;
      }
      if (tgt && typeof ev.target_x === "number" && typeof ev.target_y === "number") {
        tgt.x = ev.target_x;
        tgt.y = ev.target_y;
      }
      // Turncoat root pins on the target at Ivo's old tile (target's landing).
      if (src?.champ === "ivo" && tgt) {
        state.effects.skillStrips.push({
          id: `strip:turncoat-root:${ev.seq}`,
          champ: "ivo",
          slug: "ivo-turncoat-root",
          team: src.team,
          unitId: src.id,
          followId: tgt.id,
          x: tgt.x,
          y: tgt.y,
          startedAt: ev.t,
          endsAt: ev.t + 0.9,
        });
      }
      break;
    }
    case "teleport": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      if (typeof ev.x === "number") u.x = ev.x;
      if (typeof ev.y === "number") u.y = ev.y;
      break;
    }
    case "splinter": {
      const src = getUnit(state, ev.source_id);
      const tgt = getUnit(state, ev.target_id);
      if (!src || !tgt) break;
      const base = Math.atan2(tgt.y - src.y, tgt.x - src.x);
      const deg = typeof ev.angle_deg === "number" ? ev.angle_deg : 35;
      const n = typeof ev.count === "number" ? ev.count : 2;
      for (let i = 0; i < n; i++) {
        const a = base + ((i - (n - 1) / 2) * deg * Math.PI) / 180;
        state.effects.telegraphs.push({
          id: `splinter:${tgt.id}:${ev.seq}:${i}`,
          unitId: tgt.id,
          champ: tgt.champ,
          team: tgt.team,
          skillId: typeof ev.skill_id === "string" ? ev.skill_id : "",
          skillKey: "Q",
          kind: "line",
          isUlt: false,
          startedAt: ev.t,
          endsAt: ev.t + 0.22,
          aimX: tgt.x + Math.cos(a) * 2.5,
          aimY: tgt.y + Math.sin(a) * 2.5,
          targetId: null,
          radius: 0,
          width: 0.4,
        });
      }
      break;
    }
    case "trap_spawn": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      state.effects.telegraphs.push({
        id: `trap:${u.id}:${ev.seq}`,
        unitId: u.id,
        champ: u.champ,
        team: u.team,
        skillId: typeof ev.skill_id === "string" ? ev.skill_id : "",
        skillKey: "W",
        kind: "aoe",
        isUlt: false,
        startedAt: ev.t,
        endsAt: typeof ev.end_t === "number" ? ev.end_t : ev.t + 4,
        aimX: typeof ev.x === "number" ? ev.x : u.x,
        aimY: typeof ev.y === "number" ? ev.y : u.y,
        targetId: null,
        radius: typeof ev.radius === "number" ? ev.radius : 1.2,
        width: 0,
      });
      break;
    }
    case "trap_trigger": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      for (const tele of state.effects.telegraphs) {
        if (tele.id.startsWith(`trap:${u.id}:`) && tele.endsAt > ev.t) tele.endsAt = ev.t;
      }
      break;
    }
    case "rust_shatter": {
      const src = getUnit(state, ev.source_id);
      const tgt = getUnit(state, ev.target_id);
      if (!src || !tgt) break;
      for (const s of state.effects.skillStrips) {
        if (s.slug === "teodric-rust" && s.followId === tgt.id && s.endsAt > ev.t) {
          s.endsAt = ev.t;
        }
      }
      state.effects.skillStrips.push({
        id: `strip:rust-shatter:${ev.seq}`,
        champ: "teodric",
        slug: "teodric-rust-shatter",
        team: src.team,
        unitId: src.id,
        followId: tgt.id,
        x: tgt.x,
        y: tgt.y,
        startedAt: ev.t,
        endsAt: ev.t + 0.72,
      });
      break;
    }
    case "decoy_spawn": {
      const decoyId = typeof ev.decoy_id === "string" ? ev.decoy_id : "";
      const owner = getUnit(state, ev.owner_id);
      if (!decoyId || !owner) break;
      const hp = typeof ev.hp === "number" ? ev.hp : 380;
      const team = owner.team;
      state.units[decoyId as UnitId] = {
        id: decoyId as UnitId,
        team,
        slot: "support",
        champ: "decoy",
        x: typeof ev.x === "number" ? ev.x : owner.x,
        y: typeof ev.y === "number" ? ev.y : owner.y,
        vx: 0,
        vy: 0,
        hp,
        maxHp: hp,
        xp: 0,
        level: 1,
        alive: true,
        respawnAt: null,
        facing: owner.facing || (team === "blue" ? "right" : "left"),
        hitStartedAt: null,
        attackStartedAt: null,
        castStartedAt: ev.t,
        castDur: 0.3,
        castSkill: "spawn",
        deathStartedAt: null,
        fallback: false,
        intent: null,
        targetId: null,
        kda: { k: 0, d: 0, a: 0 },
      };
      break;
    }
    case "decoy_destroyed": {
      const decoy = getUnit(state, ev.decoy_id);
      if (!decoy) break;
      decoy.alive = false;
      decoy.hp = 0;
      decoy.deathStartedAt = ev.t;
      decoy.castStartedAt = null;
      break;
    }
    case "death": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      u.kda.d += 1;
      // Same counting as the batch dashboard summary.
      const killer = getUnit(state, ev.killer_id);
      if (killer) killer.kda.k += 1;
      if (Array.isArray(ev.assists)) {
        for (const id of ev.assists) {
          const h = getUnit(state, id);
          if (h) h.kda.a += 1;
        }
      }
      u.alive = false;
      u.hp = 0;
      u.vx = 0;
      u.vy = 0;
      u.respawnAt = typeof ev.respawn_at === "number" ? ev.respawn_at : null;
      u.deathStartedAt = ev.t;
      u.hitStartedAt = null;
      endStatusesOnUnit(state, u.id, ev.t);
      applyCastCancelFx(state, u.id, ev.t);
      // Unit-following status strips stop on death even when persistent; Pell
      // lock marks stay on surviving enemies until lock_until.
      for (const s of state.effects.skillStrips) {
        if (
          s.endsAt > ev.t &&
          (s.followId === u.id ||
            (s.champ === "pell" && s.unitId === u.id && s.slug !== "pell-lock-mark"))
        ) {
          s.endsAt = ev.t;
        }
      }
      cancelPendingUlt(state, u.id, ev.t);
      applyKillBurst(state, u, ev);
      break;
    }
    case "respawn": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      u.alive = true;
      u.hp = u.maxHp;
      u.respawnAt = null;
      u.hitStartedAt = null;
      u.attackStartedAt = null;
      u.castStartedAt = null;
      u.castSkill = null;
      u.castDur = 0;
      u.deathStartedAt = null;
      u.vx = 0;
      u.vy = 0;
      if (typeof ev.x === "number") u.x = ev.x;
      if (typeof ev.y === "number") u.y = ev.y;
      if (u.tiltProof) {
        u.tiltGlowUntil = ev.t + 4;
        pushBurst(state, ev, "tilt_respawn", u.x, u.y, 2.2);
      }
      break;
    }
    case "takedown_score":
    case "shutdown": {
      addSplit(state, ev, "kills");
      if (ev.team === "blue" && typeof ev.score_after === "number") {
        state.scoreBlue = ev.score_after;
      }
      if (ev.team === "red" && typeof ev.score_after === "number") {
        state.scoreRed = ev.score_after;
      }
      break;
    }
    case "zone_tick":
    case "claim_award":
    case "sweep": {
      addSplit(state, ev, "obj");
      if (ev.team === "blue" && typeof ev.score_after === "number") {
        state.scoreBlue = ev.score_after;
      }
      if (ev.team === "red" && typeof ev.score_after === "number") {
        state.scoreRed = ev.score_after;
      }
      break;
    }
    case "objectives_init": {
      if (typeof ev.majority_tick_s === "number") state.majorityTickS = ev.majority_tick_s;
      if (Array.isArray(ev.points)) {
        state.points = (ev.points as Array<{ id: string; x: number; y: number; r: number }>).map((p) => ({
          ...p,
          owner: null,
        }));
      }
      break;
    }
    case "objective_state": {
      const pts = Array.isArray(ev.points) ? (ev.points as Array<Record<string, unknown>>) : [];
      for (const q of pts) {
        const p = state.points.find((x) => x.id === q.id);
        if (!p) continue;
        p.by = q.by === "blue" || q.by === "red" ? q.by : null;
        p.progress = typeof q.progress === "number" ? q.progress : 0;
        p.contested = q.contested === true;
        p.lockedUntil = typeof q.locked_until === "number" ? q.locked_until : undefined;
      }
      const m = ev.majority as { team?: unknown; left_s?: unknown } | null | undefined;
      state.majority =
        m && (m.team === "blue" || m.team === "red") && typeof m.left_s === "number"
          ? { team: m.team, leftS: m.left_s, at: ev.t }
          : null;
      break;
    }
    case "point_capture": {
      const p = state.points.find((x) => x.id === ev.point);
      if (p && (ev.team === "blue" || ev.team === "red")) p.owner = ev.team;
      break;
    }
    case "snowball_update": {
      const u = getUnit(state, ev.unit_id);
      if (u && typeof ev.stacks === "number") u.snowballStacks = ev.stacks;
      break;
    }
    case "smoke_start": {
      if (typeof ev.x === "number" && typeof ev.y === "number" && typeof ev.radius === "number" && typeof ev.duration_s === "number") {
        const caster = getUnit(state, ev.unit_id);
        state.smokeClouds = (state.smokeClouds ?? []).filter((z) => z.until > ev.t);
        state.smokeClouds.push({ id: `smoke:${ev.seq}`, team: caster?.team ?? "blue", x: ev.x, y: ev.y, r: ev.radius, until: ev.t + ev.duration_s });
      }
      break;
    }
    case "throw_start":
    case "carry_start": {
      if (typeof ev.from_x === "number" && typeof ev.from_y === "number" && typeof ev.x === "number" && typeof ev.y === "number") {
        const src = getUnit(state, ev.source_id);
        const ends = typeof ev.land_t === "number" ? ev.land_t : ev.t + 0.55;
        state.flightArcs = (state.flightArcs ?? []).filter((a) => a.endsAt > ev.t);
        state.flightArcs.push({
          id: `${ev.type}:${ev.seq}`,
          kind: ev.type === "throw_start" ? "throw" : "carry",
          team: src?.team ?? "blue",
          fromX: ev.from_x,
          fromY: ev.from_y,
          toX: ev.x,
          toY: ev.y,
          startedAt: ev.t,
          endsAt: ends + 0.25,
        });
      }
      break;
    }
    case "throw_land":
    case "updraft_land":
    case "seawall_pull":
    case "wall_pin": {
      if (typeof ev.x === "number" && typeof ev.y === "number") {
        const src = getUnit(state, ev.source_id ?? ev.unit_id);
        if (ev.type === "updraft_land") {
          const lander = getUnit(state, ev.unit_id);
          if (lander) lander.updraftUntil = undefined;
        }
        const r = ev.type === "seawall_pull" ? 3.2 : ev.type === "wall_pin" ? 1.25 : 1.65;
        const dur = ev.type === "seawall_pull" ? 0.65 : 0.55;
        state.procBursts = (state.procBursts ?? []).filter((b) => b.endsAt > ev.t);
        state.procBursts.push({
          id: `setup:${ev.seq}`,
          kind: ev.type,
          team: src?.team ?? "blue",
          x: ev.x,
          y: ev.y,
          r,
          startedAt: ev.t,
          endsAt: ev.t + dur,
        });
      }
      break;
    }
    case "updraft_grant": {
      const u = getUnit(state, ev.unit_id);
      if (u && typeof ev.duration_s === "number") u.updraftUntil = ev.t + ev.duration_s;
      break;
    }
    case "shred_zone_spawn": {
      if (typeof ev.x === "number" && typeof ev.y === "number" && typeof ev.r === "number" && typeof ev.until === "number") {
        state.shredZones = (state.shredZones ?? []).filter((z) => z.until > ev.t);
        state.shredZones.push({
          id: typeof ev.id === "string" ? ev.id : `sz:${ev.seq}`,
          team: ev.team === "blue" ? "blue" : "red",
          x: ev.x,
          y: ev.y,
          r: ev.r,
          shred: typeof ev.shred === "number" ? ev.shred : 0.35,
          until: ev.until,
        });
      }
      break;
    }
    case "card_proc": {
      const kind = typeof ev.kind === "string" ? ev.kind : "";
      const team: Team = ev.team === "blue" ? "blue" : "red";
      if ((kind === "chain_lightning" || kind === "orbital_barrage") && Array.isArray(ev.targets)) {
        state.lightningBolts = (state.lightningBolts ?? []).filter((b) => b.endsAt > ev.t);
        const tgts = ev.targets as Array<{ x: number; y: number }>;
        for (let i = 0; i < tgts.length; i++) {
          const pt = tgts[i];
          if (!pt || typeof pt.x !== "number" || typeof pt.y !== "number") continue;
          state.lightningBolts.push({
            id: `proc:${ev.seq}:${i}`,
            x: pt.x,
            y: pt.y,
            startedAt: ev.t,
            endsAt: ev.t + 0.55,
          });
        }
      } else if (typeof ev.x === "number" && typeof ev.y === "number") {
        if (kind === "thunderstrike") {
          state.lightningBolts = (state.lightningBolts ?? []).filter((b) => b.endsAt > ev.t);
          state.lightningBolts.push({
            id: `ts:${ev.seq}`,
            x: ev.x,
            y: ev.y,
            startedAt: ev.t,
            endsAt: ev.t + 0.6,
          });
        }
        state.procBursts = (state.procBursts ?? []).filter((b) => b.endsAt > ev.t);
        state.procBursts.push({
          id: `pb:${ev.seq}`,
          kind,
          team,
          x: ev.x,
          y: ev.y,
          r: typeof ev.r === "number" ? ev.r : 2.2,
          startedAt: ev.t,
          endsAt: ev.t + 0.55,
        });
      }
      break;
    }
    case "card_fire": {
      const u = getUnit(state, ev.owner);
      const cid = typeof ev.card_id === "string" ? ev.card_id : "";
      if (u && cid === "undying-will") {
        const dur = typeof ev.dur === "number" ? ev.dur : 3.5;
        u.undyingUntil = ev.t + dur;
      } else if (u && cid === "crown-the-monarch") {
        u.monarch = true;
      } else if (u && cid === "pillar-of-the-split") {
        u.ascendedMvp = true;
      } else if (cid === "finals-poise") {
        const fd = typeof ev.freeze_dur === "number" ? ev.freeze_dur : 1.5;
        state.timeFreezeUntil = ev.t + fd;
      } else if (cid === "crown-of-the-split") {
        const dur = typeof ev.dur === "number" ? ev.dur : 25;
        state.sanctuary = { team: ev.team === "blue" ? "blue" : "red", until: ev.t + dur };
      } else if (cid === "convergence-crown") {
        if (u) u.convergenceCrown = true;
        const targets = Array.isArray(ev.targets) ? (ev.targets as Array<{ id: string; x: number; y: number }>) : [];
        if (targets.length) {
          state.lightningBolts = (state.lightningBolts ?? []).filter((b) => b.endsAt > ev.t);
          for (const tgt of targets) {
            state.lightningBolts.push({
              id: `bolt:${ev.seq}:${tgt.id}`,
              x: tgt.x,
              y: tgt.y,
              startedAt: ev.t,
              endsAt: ev.t + 0.85,
            });
          }
        }
      } else if (u && cid === "overclock") {
        u.overclock = true;
      } else if (u && cid === "overload") {
        u.overload = true;
        pushBurst(state, ev, "overload", u.x, u.y, 2.6);
      } else if (u && cid === "tilt-proof") {
        u.tiltProof = true;
      } else if (u && cid === "rivals-claim") {
        if (ev.transferred === true) {
          u.claimTransferred = true;
          pushBurst(state, ev, "claim_steal", u.x, u.y, 2.4);
        }
      } else if (u && cid === "selfless-pact") {
        const ally = getUnit(state, ev.ally_id);
        state.cardLinks = (state.cardLinks ?? []).filter((l) => l.endsAt > ev.t);
        state.cardLinks.push({
          id: `pact:${ev.seq}`,
          kind: "pact",
          fromId: u.id,
          ...(ally ? { toId: ally.id } : { toX: Number(ev.ally_x), toY: Number(ev.ally_y) }),
          startedAt: ev.t,
          endsAt: ev.t + 1.2,
        });
      } else if (cid === "martyrs-detonation" && typeof ev.x === "number" && typeof ev.y === "number") {
        state.effects.killBursts.push({
          id: `martyr:${ev.seq}`,
          victimId: u?.id ?? "red:top",
          x: ev.x,
          y: ev.y,
          team: u?.team ?? "red",
          shutdown: true,
          startedAt: ev.t,
          endsAt: ev.t + 0.9,
        });
      }
      break;
    }
    case "card_fail": {
      // Rival's Claim failed (rival rover killed the holder): flash the rival tether.
      const u = getUnit(state, ev.owner);
      if (u && ev.card_id === "rivals-claim") {
        state.cardLinks = (state.cardLinks ?? []).filter((l) => l.endsAt > ev.t);
        state.cardLinks.push({
          id: `claim:${ev.seq}`,
          kind: "claim",
          fromId: u.id,
          toId: `${u.team === "blue" ? "red" : "blue"}:jungle` as UnitId,
          startedAt: ev.t,
          endsAt: ev.t + 1.5,
        });
      }
      break;
    }
    case "spell_steal": {
      const u = getUnit(state, ev.owner);
      if (u && typeof ev.champ === "string" && typeof ev.until === "number") {
        u.stolenR = { champ: ev.champ, until: ev.until };
      }
      break;
    }
    case "zone_capture": {
      if (ev.team === "blue" || ev.team === "red") state.zoneOwner = ev.team;
      break;
    }
    case "orb_spawn": {
      if (typeof ev.orb_id === "string" && typeof ev.x === "number") {
        state.orbs = state.orbs.filter((o) => o.id !== ev.orb_id);
        state.orbs.push({
          id: ev.orb_id,
          x: ev.x,
          y: typeof ev.y === "number" ? ev.y : 0,
          up: true,
        });
      }
      break;
    }
    case "orb_pickup": {
      const id = ev.orb_id;
      if (typeof id === "string") {
        const o = state.orbs.find((x) => x.id === id);
        if (o) o.up = false;
      }
      break;
    }
    case "buff_spawn": {
      if (typeof ev.buff_id === "string" && typeof ev.x === "number") {
        state.buffs = state.buffs.filter((o) => o.id !== ev.buff_id);
        state.buffs.push({
          id: ev.buff_id,
          x: ev.x,
          y: typeof ev.y === "number" ? ev.y : 0,
          up: true,
        });
      }
      break;
    }
    case "buff_pickup": {
      const id = ev.buff_id;
      if (typeof id === "string") {
        const o = state.buffs.find((x) => x.id === id);
        if (o) {
          o.up = false;
          o.nextSpawnAt = typeof ev.next_spawn_at === "number" ? ev.next_spawn_at : null;
        }
      }
      const u = getUnit(state, ev.unit_id);
      if (u && typeof ev.expires_at === "number") u.buffUntil = ev.expires_at;
      break;
    }
    case "buff_share": {
      if (Array.isArray(ev.unit_ids) && typeof ev.expires_at === "number") {
        for (const id of ev.unit_ids) {
          const u = getUnit(state, id);
          if (u) u.buffUntil = ev.expires_at;
        }
      }
      break;
    }
    case "buff_soon": {
      if (typeof ev.buff_id === "string" && typeof ev.spawn_at === "number") {
        let o = state.buffs.find((x) => x.id === ev.buff_id);
        if (!o) {
          o = {
            id: ev.buff_id,
            x: typeof ev.x === "number" ? ev.x : 0,
            y: typeof ev.y === "number" ? ev.y : 0,
            up: false,
          };
          state.buffs.push(o);
        }
        o.nextSpawnAt = ev.spawn_at;
      }
      break;
    }
    case "intent": {
      const u = getUnit(state, ev.unit_id);
      if (!u) break;
      if (typeof ev.intent === "string") u.intent = ev.intent;
      u.targetId = typeof ev.target_id === "string" ? ev.target_id : null;
      break;
    }
    case "fight_call": {
      const view = {
        commit: typeof ev.commit === "string" ? ev.commit : "",
        focusId: typeof ev.focus_id === "string" ? ev.focus_id : null,
        aTrue: typeof ev.a_true === "number" ? ev.a_true : null,
      };
      if (ev.team === "blue") state.fightBlue = view;
      if (ev.team === "red") state.fightRed = view;
      break;
    }
    case "match_end": {
      state.ended = true;
      state.endReason = typeof ev.reason === "string" ? ev.reason : null;
      state.winner =
        ev.winner === "blue" || ev.winner === "red" || ev.winner === "draw"
          ? ev.winner
          : null;
      if (typeof ev.score_blue === "number") state.scoreBlue = ev.score_blue;
      if (typeof ev.score_red === "number") state.scoreRed = ev.score_red;
      break;
    }
    default:
      break;
  }
}

function telegraphKindFromRecipe(
  style: string,
): TelegraphFx["kind"] {
  switch (style) {
    case "aoe":
    case "cone":
    case "self":
    case "dash":
    case "dotted-leash":
    case "double-ring":
      return style;
    default:
      return "line";
  }
}

function applyCastStartFx(
  state: MatchViewState,
  u: UnitView,
  ev: SimEvent,
): void {
  const skillId = typeof ev.skill_id === "string" ? ev.skill_id : "";
  const meta = skillMetaByName(skillId);
  const castForm = typeof ev.cast_form === "string" ? ev.cast_form : null;
  const recipe = skillVfxRecipe(u.champ, skillId, castForm);
  const castRadius = isTaviHighTideCast(u.champ, skillId, castForm)
    ? TAVI_HIGH_TIDE_RADIUS
    : (meta?.radius ?? 0);
  const castTime =
    typeof ev.cast_time === "number" ? ev.cast_time : meta?.cast_s ?? 0.4;
  const aimX =
    typeof ev.x === "number"
      ? ev.x
      : typeof ev.target_id === "string"
        ? (getUnit(state, ev.target_id)?.x ?? u.x)
        : u.x;
  const aimY =
    typeof ev.y === "number"
      ? ev.y
      : typeof ev.target_id === "string"
        ? (getUnit(state, ev.target_id)?.y ?? u.y)
        : u.y;
  const targetId = typeof ev.target_id === "string" ? ev.target_id : null;
  const id = `cast:${u.id}:${ev.seq}`;
  // Close any open telegraph for this caster.
  applyCastCancelFx(state, u.id, ev.t);
  state.effects.telegraphs.push({
    id,
    unitId: u.id,
    champ: u.champ,
    team: u.team,
    skillId,
    skillKey: meta?.key ?? "?",
    kind: telegraphKindFromRecipe(recipe.telegraph),
    isUlt: !!recipe.ultEmphasis || meta?.key === "R",
    startedAt: ev.t,
    endsAt: ev.t + Math.max(castTime, 0.05),
    aimX,
    aimY,
    targetId,
    radius: castRadius,
    width: meta?.width ?? 0.6,
    groundFx: recipe.groundFx,
  });
  // At most one floating skill tag per caster.
  for (const tag of state.effects.skillTags) {
    if (tag.unitId === u.id && tag.endsAt > ev.t && tag.startedAt <= ev.t) {
      tag.endsAt = ev.t;
    }
  }
  state.effects.skillTags.push({
    id: `tag:${id}`,
    unitId: u.id,
    team: u.team,
    skillKey: meta?.key ?? "?",
    skillName: skillId || meta?.name || "?",
    startedAt: ev.t,
    endsAt: ev.t + SKILL_TAG_DUR,
  });
  state.effects.casterFlashes.push({
    id: `flash:${id}`,
    unitId: u.id,
    team: u.team,
    isUlt: !!recipe.ultEmphasis || meta?.key === "R",
    startedAt: ev.t,
    endsAt: ev.t + CASTER_FLASH_DUR,
  });
  if (recipe.ultEmphasis || meta?.key === "R") {
    state.effects.ultPulses.push({
      id: `ult:${id}`,
      unitId: u.id,
      team: u.team,
      x: u.x,
      y: u.y,
      startedAt: ev.t,
      endsAt: ev.t + ULT_PULSE_DUR,
    });
  }
  // Authored strip: play long enough for timed fields (Ves R ~4.5 s).
  // Renderer clamps to strip total_ms / end_ms.
  if (recipe.groundFx) {
    const follow =
      recipe.telegraph === "self" || recipe.telegraph === "aoe" || recipe.telegraph === "dash"
        ? u.id
        : null;
    const radius = castRadius;
    const dist = Math.hypot(aimX - u.x, aimY - u.y);
    const strip = wave2StripSpawn(u, recipe.groundFx, {
      id: `strip:${id}`,
      followId: follow,
      x: follow ? u.x : aimX,
      y: follow ? u.y : aimY,
      startedAt: ev.t,
      aimX,
      aimY,
      targetId,
      radius,
      dist,
    });
    state.effects.skillStrips.push(strip);
    // Ivo Turncoat: three strips share one cast clock (start / target / ribbon).
    if (recipe.groundFx === "ivo-turncoat") {
      state.effects.skillStrips.push({
        id: `strip:${id}:target`,
        champ: "ivo",
        slug: "ivo-turncoat-target",
        team: u.team,
        unitId: u.id,
        followId: targetId,
        x: aimX,
        y: aimY,
        startedAt: ev.t,
        endsAt: ev.t + 5,
        radius,
      });
      state.effects.skillStrips.push({
        id: `strip:${id}:ribbon`,
        champ: "ivo",
        slug: "ivo-turncoat-ribbon",
        team: u.team,
        unitId: u.id,
        followId: null,
        x: u.x,
        y: u.y,
        startedAt: ev.t,
        endsAt: ev.t + 5,
        radius,
      });
    }
    // Tarq Free Fall: flight streak follows the caster only until landing.
    // Contact: ticks 4–8 loop; after arrival the leap strip must die or the
    // grey air squares sit on top of the landing target.
    if (recipe.groundFx === "tarq-free-fall") {
      const travel = dist / 12.5;
      const leapEnd = ev.t + 0.4 + travel + 0.05;
      state.effects.skillStrips.push({
        id: `strip:${id}:leap`,
        champ: "tarq",
        slug: "tarq-free-fall-leap",
        team: u.team,
        unitId: u.id,
        followId: u.id,
        x: u.x,
        y: u.y,
        startedAt: ev.t,
        endsAt: leapEnd,
        aimX,
        aimY,
        windupScale: strip.windupScale,
        radius: 0,
      });
      // Grapple-Sure pips after landing.
      state.effects.skillStrips.push({
        id: `strip:${id}:grapple`,
        champ: "tarq",
        slug: "tarq-grapple-sure",
        team: u.team,
        unitId: u.id,
        followId: u.id,
        x: u.x,
        y: u.y,
        startedAt: leapEnd,
        endsAt: leapEnd + 3,
        airLayer: "air",
        radius: 0,
      });
    }
    if (recipe.groundFx === "tarq-rope-swing") {
      state.effects.skillStrips.push({
        id: `strip:${id}:grapple`,
        champ: "tarq",
        slug: "tarq-grapple-sure",
        team: u.team,
        unitId: u.id,
        followId: u.id,
        x: u.x,
        y: u.y,
        startedAt: ev.t,
        endsAt: ev.t + 3,
        airLayer: "air",
      });
    }
    // Corvan Gallows: tether + hook overlays share the cast clock.
    if (recipe.groundFx === "corvan-gallows-chain") {
      state.effects.skillStrips.push({
        id: `strip:${id}:tether`,
        champ: "corvan",
        slug: "corvan-gallows-tether",
        team: u.team,
        unitId: u.id,
        followId: targetId,
        x: aimX,
        y: aimY,
        startedAt: ev.t,
        endsAt: strip.endsAt,
        aimX: u.x,
        aimY: u.y,
        orient: "along-aim",
        authoredLengthTiles: Math.max(0.5, dist),
        windupScale: strip.windupScale,
      });
    }
  }
}

/** Authored Ysol strip clock offsets (air badge hit time + full strip length). */
const YSOL_AIR_MARKS: Record<string, { hitS: number; totalS: number }> = {
  "ysol-kiln-bell": { hitS: 0.3, totalS: 0.7 },
  "ysol-karmic-debt": { hitS: 0.3, totalS: 1.0 },
  "ysol-great-vow": { hitS: 0.5, totalS: 1.2 },
};

/** Spawn an air-only Ysol badge over a unit at the authored hit frame. */
function spawnYsolAirMark(
  state: MatchViewState,
  ev: SimEvent,
  slug: string,
  targetId: string,
  sourceId?: unknown,
): void {
  const target = getUnit(state, targetId);
  const timing = YSOL_AIR_MARKS[slug];
  if (!target || !timing) return;
  const src = getUnit(state, sourceId ?? ev.source_id);
  if (!src || src.champ !== "ysol") return;
  // Start the clock `hitS` before the event so replaying the strip at the
  // event tick shows the authored hit frame, then runs through dissolve.
  const startedAt = ev.t - timing.hitS;
  state.effects.skillStrips.push({
    id: `strip:${slug}-air:${ev.seq}:${targetId}`,
    champ: "ysol",
    slug,
    team: src.team,
    unitId: src.id,
    followId: target.id,
    x: target.x,
    y: target.y,
    startedAt,
    endsAt: startedAt + timing.totalS,
    layerOnly: "air",
    radius: 0,
  });
}

/** End the persistent Pell Rhythm stack counter (before reset / spend / death). */
function endPellRhythmBase(state: MatchViewState, unitId: string, t: number): void {
  for (const s of state.effects.skillStrips) {
    if (
      s.champ === "pell" &&
      s.slug === "pell-rhythm" &&
      s.followId === unitId &&
      s.frameStart === undefined &&
      s.endsAt > t
    ) {
      s.endsAt = t;
    }
  }
}

/** Play the authored 3-frame Rhythm reset burst (frames 5-7, 200 ms). */
function playPellRhythmReset(
  state: MatchViewState,
  src: UnitView,
  t: number,
  seq: number,
): void {
  endPellRhythmBase(state, src.id, t);
  state.effects.skillStrips.push({
    id: `strip:pell-rhythm-reset:${seq}`,
    champ: "pell",
    slug: "pell-rhythm",
    team: src.team,
    unitId: src.id,
    followId: src.id,
    x: src.x,
    y: src.y,
    startedAt: t,
    endsAt: t + 0.2,
    radius: 0,
    frameStart: 5,
    persistent: true,
  });
}

/** Hold the Pell Rhythm stack counter on its authored frame for `stacks` (1-5). */
function upsertPellRhythmBase(
  state: MatchViewState,
  src: UnitView,
  stacks: number,
  t: number,
  seq: number,
): void {
  const frame = Math.max(0, Math.min(4, stacks - 1));
  for (const s of state.effects.skillStrips) {
    if (
      s.champ === "pell" &&
      s.slug === "pell-rhythm" &&
      s.followId === src.id &&
      s.frameStart === undefined &&
      s.endsAt > t
    ) {
      s.frameOverride = frame;
      return;
    }
  }
  state.effects.skillStrips.push({
    id: `strip:pell-rhythm:${src.id}:${seq}`,
    champ: "pell",
    slug: "pell-rhythm",
    team: src.team,
    unitId: src.id,
    followId: src.id,
    x: src.x,
    y: src.y,
    startedAt: t,
    endsAt: 1e9,
    radius: 0,
    frameOverride: frame,
    persistent: true,
  });
}

/** Wave-2 strip orientation / lifetime helpers at cast_start. */
function wave2StripSpawn(
  u: UnitView,
  slug: string,
  base: {
    id: string;
    followId: string | null;
    x: number;
    y: number;
    startedAt: number;
    aimX: number;
    aimY: number;
    targetId: string | null;
    radius: number;
    dist: number;
  },
): import("./types").SkillStripFx {
  const endsAt = base.startedAt + 5;
  const strip: import("./types").SkillStripFx = {
    id: base.id,
    champ: u.champ,
    slug,
    team: u.team,
    unitId: u.id,
    followId: base.followId,
    x: base.x,
    y: base.y,
    startedAt: base.startedAt,
    endsAt,
    radius: base.radius,
    aimX: base.aimX,
    aimY: base.aimY,
  };

  // Teodric Corrode Rupture: 70-deg cone rotates along aim from Teodric's feet.
  if (slug === "teodric-corrode-wave") {
    strip.orient = "along-aim";
    strip.followId = null;
    strip.x = u.x;
    strip.y = u.y;
    strip.radius = 0;
  }

  // Ysol authored kit: ground layer plays on the cast anchor; air badges are
  // spawned over each affected unit when hit / heal / weaken / global buff lands.
  if (slug === "ysol-kiln-bell") {
    strip.orient = "along-aim";
    strip.followId = null;
    strip.x = u.x;
    strip.y = u.y;
    strip.radius = 0;
    strip.layerOnly = "ground";
  } else if (slug === "ysol-karmic-debt") {
    strip.followId = null;
    strip.x = base.aimX;
    strip.y = base.aimY;
    strip.layerOnly = "ground";
  } else if (slug === "ysol-great-vow") {
    strip.layerOnly = "ground";
  }

  // Tarq Hook Bolt: strip drawn at max range 6.0; clip to first-hit distance.
  if (slug === "tarq-hook-bolt") {
    strip.orient = "along-aim";
    strip.followId = null;
    strip.x = u.x;
    strip.y = u.y;
    const maxRange = 6;
    strip.clipFrac = Math.min(1, Math.max(0.08, base.dist / maxRange));
  }

  // Vashti authored rework: W Wavecrest is a short dash corridor along aim
  // anchored at the cast origin; R Tidal Wave is a 9-tile traveling corridor
  // anchored at the caster and rotated along aim.
  if (slug === "vashti-wavecrest") {
    strip.orient = "along-aim";
    strip.followId = null;
    strip.x = u.x;
    strip.y = u.y;
    strip.radius = 0;
  } else if (slug === "vashti-tidal-wave") {
    strip.orient = "along-aim";
    strip.followId = null;
    strip.x = u.x;
    strip.y = u.y;
    strip.radius = 0;
  }

  // Pell authored rework: Q Skip Shot is a 7-tile line from her foot (cropped
  // at the hit target); R Lock-Key is a 10-tile line from her foot.
  if (slug === "pell-skip-shot") {
    strip.orient = "along-aim";
    strip.followId = null;
    strip.x = u.x;
    strip.y = u.y;
    strip.radius = 0;
    strip.authoredLengthTiles = 7;
  } else if (slug === "pell-lock-key") {
    strip.orient = "along-aim";
    strip.followId = null;
    strip.x = u.x;
    strip.y = u.y;
    strip.radius = 0;
  }

  // Free Fall / Gallows: shorten windup so impact lands on real arrival.
  if (slug === "tarq-free-fall") {
    strip.followId = null;
    strip.x = base.aimX;
    strip.y = base.aimY;
    // Authored impact ~800 ms at max range (5.0 @ 12.5 tiles/s + 400 ms leave).
    const travel = base.dist / 12.5;
    const arrivalMs = (0.4 + travel) * 1000;
    const authoredHitMs = 800;
    strip.windupScale = Math.min(1, Math.max(0.25, arrivalMs / authoredHitMs));
  }
  if (slug === "corvan-gallows-chain") {
    // Arrival tick = 4 + ceil(d / 1.8); authored hit ~ at that tick * 100.
    const arrivalTick = 4 + Math.ceil(Math.max(0.01, base.dist) / 1.8);
    const arrivalMs = arrivalTick * 100;
    const authoredHitMs = Math.max(arrivalMs, 400 + (4.5 / 1.8) * 100);
    strip.windupScale = Math.min(1, Math.max(0.25, arrivalMs / authoredHitMs));
    strip.orient = "along-aim";
  }

  // Ves Tailwind: streak authored at 143 px = 6.5 tiles; clip to real distance.
  if (slug === "ves-tailwind") {
    strip.orient = "along-aim";
    strip.authoredLengthTiles = 6.5;
    strip.followId = null;
    strip.x = u.x;
    strip.y = u.y;
    strip.radius = 0;
  }

  // Thin streaks / cables — never kitMin-fatten (radius comes from unrelated kit fields).
  if (
    slug === "tarq-hook-bolt" ||
    slug === "corvan-slip-chain" ||
    slug === "corvan-gallows-chain" ||
    slug === "quill-paper-step"
  ) {
    strip.radius = 0;
  }

  // Reed curtain: ground rotates along wall tangent; air reeds stay upright
  // but are placed along the same segment (sim wall_segment length/thickness).
  if (slug === "fenwick-reed-curtain") {
    strip.orient = "wall-ground";
    strip.followId = null;
    strip.x = base.aimX;
    strip.y = base.aimY;
    strip.sourceId = u.id;
    strip.radius = 0;
    strip.authoredLengthTiles = 6.0;
    // Match sim/registerReedCurtain: perp to Fenwick→point, length 6.0.
    const dx = base.aimX - u.x;
    const dy = base.aimY - u.y;
    const len = Math.hypot(dx, dy);
    const fx = len < 1e-12 ? 1 : dx / len;
    const fy = len < 1e-12 ? 0 : dy / len;
    const px = -fy;
    const py = fx;
    const half = 3.0;
    strip.wallX0 = base.aimX - px * half;
    strip.wallY0 = base.aimY - py * half;
    strip.wallX1 = base.aimX + px * half;
    strip.wallY1 = base.aimY + py * half;
    strip.wallThickness = 0.5;
  }

  // Point fields / leaps: strip sits at aim, not on caster.
  if (
    slug === "tavi-salt-ring" ||
    slug === "tavi-tide-circle" ||
    slug === "ves-eye-of-the-gale" ||
    slug === "ostra-shoal-shove"
  ) {
    strip.followId = null;
    strip.x = base.aimX;
    strip.y = base.aimY;
  }

  // Ally-centred: stand-guard / reed-ring / slip follow target when known.
  if (
    (slug === "ostra-stand-guard" ||
      slug === "fenwick-reed-ring" ||
      slug === "corvan-slip-chain") &&
    base.targetId
  ) {
    strip.followId = base.targetId;
    strip.x = base.aimX;
    strip.y = base.aimY;
  }

  return strip;
}

/** Anchor rule for Wave 1/2 champions that use procedural HD 2.5D signature Ults. */
const HD_ULT_ANCHOR: Record<string, "aim" | "target" | "caster"> = {
  ostra: "caster",
  hobb: "caster",
  quill: "caster",
  yarrow: "caster",
  teodric: "caster",
  ivo: "target",
  corvan: "target",
  mott: "aim",
  garrow: "aim",
  tarq: "aim",
  tavi: "aim",
  ves: "aim",
  wenna: "aim",
  fenwick: "aim",
};

/** Signature ult: open an instance at cast_start (handoff anchor rules). */
function applyUltCastStart(
  state: MatchViewState,
  u: UnitView,
  ev: SimEvent,
): void {
  const anchorKind = ULT_RULES[u.champ]?.anchor ?? HD_ULT_ANCHOR[u.champ];
  if (!anchorKind) return;
  const skillId = typeof ev.skill_id === "string" ? ev.skill_id : "";
  if (skillMetaByName(skillId)?.key !== "R") return;
  const target = getUnit(state, ev.target_id);
  const aimX = typeof ev.x === "number" ? ev.x : (target?.x ?? u.x);
  const aimY = typeof ev.y === "number" ? ev.y : (target?.y ?? u.y);
  const anchor =
    anchorKind === "caster"
      ? { x: u.x, y: u.y }
      : anchorKind === "target" && target
        ? { x: target.x, y: target.y }
        : { x: aimX, y: aimY };
  const dirX = aimX - u.x;
  const dirY = aimY - u.y;
  state.effects.ults.push({
    id: `ultfx:${u.id}:${ev.seq}`,
    unitId: u.id,
    champ: u.champ,
    team: u.team,
    startedAt: ev.t,
    endsAt: ev.t + ULT_PRE_HIT_MAX_S + ULT_AFTER_HIT_S,
    hitT: null,
    anchorX: anchor.x,
    anchorY: anchor.y,
    dirX,
    dirY,
    facingLeft: Math.abs(dirX) > 0.05 ? dirX < 0 : u.facing === "left",
    targetId: target?.id ?? null,
  });
}

function pendingUlt(state: MatchViewState, unitId: unknown): UltFx | null {
  for (let i = state.effects.ults.length - 1; i >= 0; i--) {
    const fx = state.effects.ults[i]!;
    if (fx.unitId === unitId && fx.hitT == null) return fx;
  }
  return null;
}

/** Instant ults hit on cast_end; anchors resolve to where bodies are now. */
function applyUltCastEnd(state: MatchViewState, ev: SimEvent): void {
  const fx = pendingUlt(state, ev.unit_id);
  if (!fx) return;
  const skillId = typeof ev.skill_id === "string" ? ev.skill_id : "";
  if (skillId && skillMetaByName(skillId)?.key !== "R") return;
  const anchorKind = ULT_RULES[fx.champ]?.anchor ?? HD_ULT_ANCHOR[fx.champ];
  const caster = getUnit(state, fx.unitId);
  const target = getUnit(state, fx.targetId);
  if (anchorKind === "caster" && caster) {
    fx.anchorX = caster.x;
    fx.anchorY = caster.y;
  } else if (anchorKind === "target" && target) {
    fx.anchorX = target.x;
    fx.anchorY = target.y;
  }
  // Delayed lands (Isra, Tolle) take their hit time from projectile_spawn.
  if (fx.champ === "isra" || fx.champ === "tolle") return;
  fx.hitT = ev.t;
  fx.endsAt = ev.t + ULT_AFTER_HIT_S;
}

function applyUltLand(state: MatchViewState, ev: SimEvent): void {
  if (typeof ev.land_t !== "number") return;
  const fx = pendingUlt(state, ev.unit_id);
  if (!fx || (fx.champ !== "isra" && fx.champ !== "tolle")) return;
  if (typeof ev.x === "number") fx.anchorX = ev.x;
  if (typeof ev.y === "number") fx.anchorY = ev.y;
  fx.hitT = ev.land_t;
  fx.endsAt = ev.land_t + ULT_AFTER_HIT_S;
}

function cancelPendingUlt(state: MatchViewState, unitId: UnitId, t: number): void {
  const fx = pendingUlt(state, unitId);
  if (fx) fx.endsAt = t;
}

/** Shared kill burst. Shutdown: victim on a 3+ streak, or killer's 2nd kill in 4 s. */
const SHUTDOWN_STREAK = 3;
const MULTI_KILL_S = 4;
const KILL_BURST_S = 0.7;

function applyKillBurst(state: MatchViewState, victim: UnitView, ev: SimEvent): void {
  const killer = getUnit(state, ev.killer_id);
  const victimStreak = state.streaks[victim.id] ?? 0;
  const last = killer ? state.lastKillT[killer.id] : undefined;
  const shutdown =
    victimStreak >= SHUTDOWN_STREAK ||
    (last !== undefined && ev.t - last <= MULTI_KILL_S);
  state.streaks[victim.id] = 0;
  if (killer) {
    state.streaks[killer.id] = (state.streaks[killer.id] ?? 0) + 1;
    state.lastKillT[killer.id] = ev.t;
  }
  state.effects.killBursts.push({
    id: `kill:${ev.seq}`,
    victimId: victim.id,
    team: killer?.team ?? (victim.team === "blue" ? "red" : "blue"),
    shutdown,
    x: victim.x,
    y: victim.y,
    startedAt: ev.t,
    endsAt: ev.t + KILL_BURST_S,
  });
}

function applyCastCancelFx(
  state: MatchViewState,
  unitId: UnitId,
  t: number,
): void {
  for (const tele of state.effects.telegraphs) {
    if (tele.unitId === unitId && tele.endsAt > t && tele.startedAt <= t) {
      tele.endsAt = t;
    }
  }
  // Interrupted Turncoat (and any Wave-1 strip): stop with no break FX.
  // Persistent tide zones / status halos outlive the caster's next cast.
  for (const s of state.effects.skillStrips) {
    if (!s.persistent && s.unitId === unitId && s.endsAt > t && s.startedAt <= t) {
      s.endsAt = t;
    }
  }
}

/**
 * Instant skillshots do not emit projectile_spawn. After cast_end, fly the
 * atlas projectile toward aim / target until a matching hit or a short cap.
 */
function applyCastEndFx(state: MatchViewState, ev: SimEvent): void {
  const unit = getUnit(state, ev.unit_id);
  if (!unit) return;
  const skillId =
    typeof ev.skill_id === "string"
      ? ev.skill_id
      : unit.castSkill ?? "";
  if (!skillId || skillId === "auto") return;
  // Helvar Cliffwake: authored ridge wall at the line end, perpendicular to
  // the aim vector, holding 2.0 s then playing its crumble frame.
  if (unit.champ === "helvar" && skillId === "Cliffwake") {
    const openTele = [...state.effects.telegraphs]
      .reverse()
      .find((t) => t.unitId === unit.id && t.skillId === skillId);
    const aimX = openTele?.aimX ?? unit.x;
    const aimY = openTele?.aimY ?? unit.y;
    const dx = aimX - unit.x;
    const dy = aimY - unit.y;
    const len = Math.hypot(dx, dy);
    const fx = len > 1e-6 ? dx / len : unit.facing === "left" ? -1 : 1;
    const fy = len > 1e-6 ? dy / len : 0;
    const px = -fy;
    const py = fx;
    const half = 1.5;
    const wallEndsAt = ev.t + 2.0;
    state.effects.skillStrips.push({
      id: `strip:helvar-cliff:${ev.seq}`,
      champ: "helvar",
      slug: "helvar-r-cliff",
      team: unit.team,
      unitId: unit.id,
      followId: null,
      x: aimX,
      y: aimY,
      aimX,
      aimY,
      sourceId: unit.id,
      startedAt: ev.t,
      endsAt: wallEndsAt + 0.24,
      wallX0: aimX - px * half,
      wallY0: aimY - py * half,
      wallX1: aimX + px * half,
      wallY1: aimY + py * half,
      wallThickness: 0.5,
      wallEndsAt,
    });
  }
  const recipe = skillVfxRecipe(unit.champ, skillId);
  const artKey =
    recipe.projectile ??
    (recipe.huntressProjectile
      ? `projectile-${recipe.huntressProjectile}`
      : null);
  if (!artKey && !recipe.smear) return;
  // Delayed lands already emitted projectile_spawn on this cast.
  const recentSpawn = state.effects.projectiles.some(
    (p) =>
      p.unitId === unit.id &&
      p.skillId === skillId &&
      Math.abs(p.spawnT - ev.t) < 0.05,
  );
  if (recentSpawn) return;
  if (!artKey) return;

  const openTele = [...state.effects.telegraphs]
    .reverse()
    .find((t) => t.unitId === unit.id && t.skillId === skillId);
  const aimX = openTele?.aimX ?? unit.x;
  const aimY = openTele?.aimY ?? unit.y;
  const target = openTele?.targetId
    ? getUnit(state, openTele.targetId)
    : null;
  const toX = target?.x ?? aimX;
  const toY = target?.y ?? aimY;
  const dx = toX - unit.x;
  const dy = toY - unit.y;
  const dist = Math.hypot(dx, dy);
  // Viewer flight only — sim resolved instantly. 18 tiles/s matches auto missiles.
  const travel = Math.min(0.45, Math.max(0.08, dist / 18));
  // Close telegraph at release.
  applyCastCancelFx(state, unit.id, ev.t);
  state.effects.projectiles.push({
    projId: `castend:${unit.id}:${ev.seq}`,
    unitId: unit.id,
    champ: unit.champ,
    team: unit.team,
    skillId,
    isAuto: false,
    artKey,
    trail: recipe.trail,
    spawnT: ev.t,
    landT: ev.t + travel,
    fromX: unit.x,
    fromY: unit.y,
    toX,
    toY,
    endedAt: ev.t + travel,
    targetId: target?.id ?? null,
  });
}

function applyProjectileSpawnFx(
  state: MatchViewState,
  ev: SimEvent,
  allEvents?: readonly SimEvent[],
  eventIdx = 0,
): void {
  const unit = getUnit(state, ev.unit_id);
  if (!unit) return;
  const skillId = typeof ev.skill_id === "string" ? ev.skill_id : "auto";
  const isAuto = skillId === "auto" || skillId === "attack";
  const spawnT = ev.t;
  let landT =
    typeof ev.land_t === "number" ? ev.land_t : spawnT + 0.2;
  const fromX = typeof ev.x === "number" ? ev.x : unit.x;
  const fromY = typeof ev.y === "number" ? ev.y : unit.y;
  let toX = fromX;
  let toY = fromY;
  let targetId: UnitId | null = null;
  const recipe = isAuto
    ? null
    : skillVfxRecipe(unit.champ, skillId);

  // Pre-resolve the exact hit target & arrival tick from the replay tape for live homing sync!
  const hitMatch = findMatchingHitTarget(allEvents, eventIdx, unit.id, skillId, spawnT);
  if (isAuto) {
    const tgt =
      (hitMatch ? getUnit(state, hitMatch.targetId) : null) ??
      (unit.targetId ? getUnit(state, unit.targetId) : null) ??
      null;
    if (tgt) {
      targetId = tgt.id;
      toX = tgt.x;
      toY = tgt.y;
    }
    if (hitMatch && hitMatch.hitT > spawnT) {
      landT = Math.min(landT, hitMatch.hitT);
    }
  } else if (typeof ev.x === "number" && typeof ev.y === "number") {
    // Delayed skill land: event x,y is the aim / land point.
    toX = ev.x;
    toY = ev.y;
  } else if (hitMatch) {
    const tgt = getUnit(state, hitMatch.targetId);
    if (tgt) {
      targetId = tgt.id;
      toX = tgt.x;
      toY = tgt.y;
    }
  }

  // Trigger synchronized attack/release animation & face exact launch vector right at spawnT!
  if (unit.alive) {
    if (isAuto) {
      unit.attackStartedAt = spawnT;
    } else {
      unit.castReleasedAt = spawnT;
    }
    unit.attackAimX = toX;
    unit.attackAimY = toY;
    if (Math.abs(toX - unit.x) > 0.05) {
      unit.facing = toX >= unit.x ? "right" : "left";
    }
  }

  const fromCasterX = unit.x;
  const fromCasterY = unit.y;
  const artKey = isAuto
    ? autoProjectileKey(unit.champ)
    : recipe?.projectile ??
      (recipe?.huntressProjectile
        ? `projectile-${recipe.huntressProjectile}`
        : null);
  const projId =
    typeof ev.proj_id === "string"
      ? ev.proj_id
      : `proj:${unit.id}:${ev.seq}`;
  state.effects.projectiles.push({
    projId,
    unitId: unit.id,
    champ: unit.champ,
    team: unit.team,
    skillId,
    isAuto,
    artKey,
    trail: recipe?.trail,
    spawnT,
    landT,
    fromX: isAuto ? fromCasterX : fromCasterX,
    fromY: isAuto ? fromCasterY : fromCasterY,
    toX,
    toY,
    endedAt: landT,
    targetId,
  });
}

function applyHitFx(state: MatchViewState, ev: SimEvent): void {
  const skillId = typeof ev.skill_id === "string" ? ev.skill_id : "";
  const isAuto = skillId === "auto" || skillId === "attack";
  const target = getUnit(state, ev.target_id);
  const source = getUnit(state, ev.source_id);
  if (!target) return;

  // Retarget open projectiles from this source toward the hit.
  if (source) {
    for (const p of state.effects.projectiles) {
      if (
        p.unitId === source.id &&
        p.skillId === skillId &&
        p.spawnT <= ev.t &&
        p.endedAt >= ev.t - 1e-9
      ) {
        p.toX = target.x;
        p.toY = target.y;
        p.endedAt = Math.min(p.endedAt, ev.t);
        // Tarq Hook Bolt: clip the ground strip to the first-hit distance.
        if (source.champ === "tarq" && skillId.toLowerCase().includes("hook")) {
          const dist = Math.hypot(target.x - source.x, target.y - source.y);
          for (const s of state.effects.skillStrips) {
            if (
              s.slug === "tarq-hook-bolt" &&
              s.unitId === source.id &&
              s.endsAt > ev.t
            ) {
              s.clipFrac = Math.min(1, Math.max(0.08, dist / 6));
              s.aimX = target.x;
              s.aimY = target.y;
            }
          }
        }
      }
    }
  }

  // Pell Skip Shot: crop the authored 7-tile line at the first enemy hit.
  if (source?.champ === "pell" && skillId === "Skip Shot" && !ev.miss) {
    for (const s of state.effects.skillStrips) {
      if (s.champ === "pell" && s.slug === "pell-skip-shot" && s.unitId === source.id && s.endsAt > ev.t) {
        s.aimX = target.x;
        s.aimY = target.y;
        s.authoredLengthTiles = 7;
      }
    }
  }

  // Ysol Kiln Bell: airborne bell badge over each enemy caught in the cone.
  if (source?.champ === "ysol" && skillId === "Kiln Bell" && !ev.miss) {
    spawnYsolAirMark(state, ev, "ysol-kiln-bell", target.id, source.id);
  }

  // Teodric Rust: stack air-s1 / air-s2 / air over the target on autos (+1), Q (+1), and R (+2).
  if (source?.champ === "teodric" && !ev.miss) {
    const addStacks = isAuto ? 1 : skillId === "Corrode" ? 2 : skillId === "Rust Bite" ? 1 : 0;
    if (addStacks > 0) {
      let stacks = addStacks;
      for (const s of state.effects.skillStrips) {
        if (
          s.slug === "teodric-rust" &&
          s.followId === target.id &&
          s.endsAt > ev.t &&
          s.startedAt <= ev.t
        ) {
          stacks = Math.min(
            3,
            (s.airLayer === "air" ? 3 : s.airLayer === "airS2" ? 2 : 1) + addStacks,
          );
          s.endsAt = ev.t;
        }
      }
      const airLayer = stacks >= 3 ? "air" : stacks === 2 ? "airS2" : "airS1";
      state.effects.skillStrips.push({
        id: `strip:rust:${ev.seq}`,
        champ: "teodric",
        slug: "teodric-rust",
        team: source.team,
        unitId: source.id,
        followId: target.id,
        x: target.x,
        y: target.y,
        startedAt: ev.t,
        endsAt: ev.t + 4,
        airLayer,
      });
    }
  }

  if (isAuto) {
    // Tarq Grapple-Sure: air (2) → airOne (1) → spent.
    if (source?.champ === "tarq") {
      for (const s of state.effects.skillStrips) {
        if (
          s.slug === "tarq-grapple-sure" &&
          s.followId === source.id &&
          s.endsAt > ev.t &&
          s.startedAt <= ev.t
        ) {
          if (s.airLayer === "airOne") {
            s.endsAt = ev.t;
          } else {
            s.airLayer = "airOne";
          }
          break;
        }
      }
    }
    return;
  }

  const amount = Math.round(typeof ev.mitigated === "number" ? ev.mitigated : 0);
  if (amount > 0 && !ev.miss) {
    state.effects.damageNums.push({
      id: `dmg:${ev.seq}`,
      targetId: target.id,
      amount,
      ult: skillMetaByName(skillId)?.key === "R",
      startedAt: ev.t,
      endsAt: ev.t + 0.9,
    });
  }

  const recipe = source
    ? skillVfxRecipe(source.champ, skillId)
    : { impact: [] as string[] };
  const id = `hit:${ev.seq}`;
  // Helvar's authored impact strips run longer than the generic hit flash
  // (q-splinter is 300 ms / 5 frames); keep the flash alive for the full strip.
  const flashDur =
    (source?.champ ?? target.champ) === "helvar" ? 0.32 : HIT_FLASH_DUR;
  state.effects.hitFlashes.push({
    id,
    targetId: target.id,
    sourceId: source?.id ?? null,
    champ: source?.champ ?? target.champ,
    skillId,
    impactKeys: recipe.impact ?? [],
    startedAt: ev.t,
    endsAt: ev.t + flashDur,
  });
}

function applyStatusApplyFx(state: MatchViewState, ev: SimEvent): void {
  const kind = typeof ev.kind === "string" ? ev.kind : "";
  if (!kind) return;
  // Helvar passive Fracture: shred applications carry the thin crack decal.
  if (kind === "shred") {
    const target = getUnit(state, ev.target_id);
    const source = getUnit(state, ev.source_id);
    if (target && source?.champ === "helvar") {
      const dur =
        typeof ev.applied_duration === "number"
          ? ev.applied_duration
          : typeof ev.raw_duration === "number"
            ? ev.raw_duration
            : 4;
      for (const s of state.effects.skillStrips) {
        if (
          s.champ === "helvar" &&
          s.slug === "helvar-fracture" &&
          s.followId === target.id &&
          s.endsAt > ev.t
        ) {
          s.endsAt = ev.t;
        }
      }
      state.effects.skillStrips.push({
        id: `strip:fracture:${ev.seq}`,
        champ: "helvar",
        slug: "helvar-fracture",
        team: source.team,
        unitId: source.id,
        followId: target.id,
        x: target.x,
        y: target.y,
        startedAt: ev.t,
        endsAt: ev.t + Math.max(dur, 0.4),
      });
    }
  }
  // Show designer plates for known kinds; shield handled separately.
  const show =
    isStatusIconKind(kind) ||
    [
      "sleep",
      "fear",
      "hex",
      "break",
      "banish",
      "timestop",
      "petrify",
      "knockup",
      "leash",
    ].includes(kind);
  if (!show) return;
  const target = getUnit(state, ev.target_id);
  if (!target) return;
  const dur =
    typeof ev.applied_duration === "number"
      ? ev.applied_duration
      : typeof ev.raw_duration === "number"
        ? ev.raw_duration
        : 0.5;
  const id = `status:${target.id}:${kind}:${ev.seq}`;
  // Refresh same kind on target.
  for (const s of state.effects.statuses) {
    if (
      s.targetId === target.id &&
      s.kind === kind &&
      s.endsAt > ev.t &&
      s.startedAt <= ev.t
    ) {
      s.endsAt = ev.t;
    }
  }
  const source = getUnit(state, ev.source_id);
  state.effects.statuses.push({
    id,
    targetId: target.id,
    sourceId: source?.id ?? null,
    kind,
    startedAt: ev.t,
    endsAt: ev.t + Math.max(dur, 0.05),
  });
  // Wenna Thornlash: root branch plays the root coil strip at the target foot.
  if (kind === "root" && source?.champ === "wenna") {
    state.effects.skillStrips.push({
      id: `strip:root:${ev.seq}`,
      champ: "wenna",
      slug: "wenna-thornlash-root",
      team: source.team,
      unitId: source.id,
      followId: target.id,
      x: target.x,
      y: target.y,
      startedAt: ev.t,
      endsAt: ev.t + Math.max(dur, 0.8),
    });
  }
  if (kind === "slow" && source?.champ === "wenna") {
    state.effects.skillStrips.push({
      id: `strip:slow:${ev.seq}`,
      champ: "wenna",
      slug: "wenna-thornlash-slow",
      team: source.team,
      unitId: source.id,
      followId: target.id,
      x: target.x,
      y: target.y,
      startedAt: ev.t,
      endsAt: ev.t + Math.max(dur, 0.5),
    });
  }
  if (kind === "slow" && source?.champ === "ivo") {
    state.effects.skillStrips.push({
      id: `strip:feint-slow:${ev.seq}`,
      champ: "ivo",
      slug: "ivo-feint-slow",
      team: source.team,
      unitId: source.id,
      followId: target.id,
      x: target.x,
      y: target.y,
      startedAt: ev.t,
      endsAt: ev.t + Math.max(dur, 0.5),
    });
  }
  // Ostra Stand Guard: taunt chevrons over the enemy, mirrored toward Ostra.
  if (kind === "taunt" && source?.champ === "ostra") {
    state.effects.skillStrips.push({
      id: `strip:ostra-taunt:${ev.seq}`,
      champ: "ostra",
      slug: "ostra-taunt",
      team: source.team,
      unitId: source.id,
      followId: target.id,
      x: target.x,
      y: target.y,
      startedAt: ev.t,
      endsAt: ev.t + Math.max(dur, 1),
      sourceId: source.id,
      orient: "toward-source",
    });
  }
  // Tavi Tide-Circle cage: dashed leash from target toward field centre.
  if (kind === "leash" && source?.champ === "tavi") {
    // Field centre ≈ open tide-circle strip aim, else source feet.
    const field = [...state.effects.skillStrips]
      .reverse()
      .find(
        (s) =>
          s.champ === "tavi" &&
          s.slug === "tavi-tide-circle" &&
          s.endsAt > ev.t &&
          s.startedAt <= ev.t,
      );
    const cx = field?.x ?? source.x;
    const cy = field?.y ?? source.y;
    state.effects.skillStrips.push({
      id: `strip:tavi-caged:${ev.seq}`,
      champ: "tavi",
      slug: "tavi-caged",
      team: source.team,
      unitId: source.id,
      followId: target.id,
      x: target.x,
      y: target.y,
      startedAt: ev.t,
      endsAt: ev.t + Math.max(dur, 0.5),
      aimX: cx,
      aimY: cy,
      orient: "toward-aim",
      // Authored leash cell is 40 px @ 22 px/tile ≈ 1.82 tiles; clip to real
      // feet→centre distance (never set authoredLength = dist, which disabled clip).
      authoredLengthTiles: 40 / 22,
      radius: 0,
    });
  }
  // Ves Eye drift: chevrons on the victim point at the field centre.
  if (kind === "slow" && source?.champ === "ves") {
    const field = [...state.effects.skillStrips]
      .reverse()
      .find(
        (s) =>
          s.champ === "ves" &&
          s.slug === "ves-eye-of-the-gale" &&
          s.endsAt > ev.t &&
          s.startedAt <= ev.t,
      );
    if (field) {
      state.effects.skillStrips.push({
        id: `strip:ves-drift:${ev.seq}`,
        champ: "ves",
        slug: "ves-drift",
        team: source.team,
        unitId: source.id,
        followId: target.id,
        x: target.x,
        y: target.y,
        startedAt: ev.t,
        endsAt: Math.min(ev.t + Math.max(dur, 0.5), field.endsAt),
        aimX: field.x,
        aimY: field.y,
        sourceId: null,
        orient: "toward-aim",
        radius: 0,
      });
    }
  }
}

function applyStatusExpireFx(state: MatchViewState, ev: SimEvent): void {
  const kind = typeof ev.kind === "string" ? ev.kind : "";
  const targetId = typeof ev.target_id === "string" ? ev.target_id : null;
  if (!targetId || !kind) return;
  if (kind === "shred") {
    for (const s of state.effects.skillStrips) {
      if (
        s.champ === "helvar" &&
        s.slug === "helvar-fracture" &&
        s.followId === targetId &&
        s.endsAt > ev.t
      ) {
        s.endsAt = ev.t;
      }
    }
  }
  for (const s of state.effects.statuses) {
    if (
      s.targetId === targetId &&
      s.kind === kind &&
      s.endsAt > ev.t &&
      s.startedAt <= ev.t
    ) {
      s.endsAt = ev.t;
    }
  }
}

/** Fenwick Reed Curtain absorbs an enemy shot — burst at the curtain face. */
function applyCurtainAbsorbFx(state: MatchViewState, ev: SimEvent): void {
  const x = typeof ev.x === "number" ? ev.x : null;
  const y = typeof ev.y === "number" ? ev.y : null;
  const curtain = [...state.effects.skillStrips]
    .reverse()
    .find(
      (s) =>
        s.slug === "fenwick-reed-curtain" &&
        s.endsAt > ev.t &&
        s.startedAt <= ev.t,
    );
  // Prefer sim-emitted face point; else project onto the drawn wall segment.
  let tx = x;
  let ty = y;
  if (
    (tx == null || ty == null) &&
    curtain?.wallX0 != null &&
    curtain.wallY0 != null &&
    curtain.wallX1 != null &&
    curtain.wallY1 != null
  ) {
    const px = x ?? getUnit(state, ev.target_id)?.x ?? curtain.x;
    const py = y ?? getUnit(state, ev.target_id)?.y ?? curtain.y;
    const abx = curtain.wallX1 - curtain.wallX0;
    const aby = curtain.wallY1 - curtain.wallY0;
    const apx = px - curtain.wallX0;
    const apy = py - curtain.wallY0;
    const ab2 = abx * abx + aby * aby;
    let t = ab2 > 1e-18 ? (apx * abx + apy * aby) / ab2 : 0.5;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    tx = curtain.wallX0 + abx * t;
    ty = curtain.wallY0 + aby * t;
  }
  if (tx == null) tx = curtain?.x ?? getUnit(state, ev.target_id)?.x ?? 0;
  if (ty == null) ty = curtain?.y ?? getUnit(state, ev.target_id)?.y ?? 0;
  const fenwick =
    curtain != null
      ? getUnit(state, curtain.unitId)
      : Object.values(state.units).find((u) => u.champ === "fenwick");
  if (!fenwick) return;
  state.effects.skillStrips.push({
    id: `strip:reed-burst:${ev.seq}`,
    champ: "fenwick",
    slug: "fenwick-reed-burst",
    team: fenwick.team,
    unitId: fenwick.id,
    followId: null,
    x: tx,
    y: ty,
    startedAt: ev.t,
    endsAt: ev.t + 0.6,
  });
}

function applyShieldFx(state: MatchViewState, ev: SimEvent): void {
  const target = getUnit(state, ev.target_id);
  if (!target) return;
  const endsAt =
    typeof ev.expires_at === "number" ? ev.expires_at : ev.t + 2.5;
  const id = `shield:${target.id}:${ev.seq}`;
  for (const s of state.effects.statuses) {
    if (
      s.targetId === target.id &&
      s.kind === "shield" &&
      s.endsAt > ev.t &&
      s.startedAt <= ev.t
    ) {
      s.endsAt = ev.t;
    }
  }
  state.effects.statuses.push({
    id,
    targetId: target.id,
    kind: "shield",
    startedAt: ev.t,
    endsAt,
  });
}

function endStatusesOnUnit(
  state: MatchViewState,
  unitId: UnitId,
  t: number,
): void {
  for (const s of state.effects.statuses) {
    if (s.targetId === unitId && s.endsAt > t) s.endsAt = t;
  }
}

function applyLineup(
  state: MatchViewState,
  team: Team,
  lineup: string[],
  knownArt: ReadonlySet<string>,
): void {
  const fallbacks = new Set(state.fallbackChamps);
  for (let i = 0; i < SLOTS.length; i++) {
    const slot = SLOTS[i]!;
    const champ = lineup[i] ?? "unknown";
    const id = unitId(team, slot);
    const u = state.units[id]!;
    u.champ = champ;
    u.attackStartedAt = null;
    u.castStartedAt = null;
    u.castSkill = null;
    u.castDur = 0;
    const hasArt = knownArt.has(champ);
    u.fallback = !hasArt;
    try {
      const s = statsAtLevel(champ, 1);
      u.maxHp = s.hp;
      u.hp = s.hp;
    } catch {
      u.maxHp = DUMMY_MAX_HP;
      u.hp = DUMMY_MAX_HP;
    }
    if (u.fallback) fallbacks.add(champ);
    else fallbacks.delete(champ);
    const pose = spawnPose(team, slot);
    u.x = pose.x;
    u.y = pose.y;
    u.vx = 0;
    u.vy = 0;
    u.level = 1;
    u.xp = 0;
    u.alive = true;
    u.facing = team === "blue" ? "right" : "left";
    u.hitStartedAt = null;
    u.deathStartedAt = null;
  }
  state.fallbackChamps = [...fallbacks].sort();
}

function pushBurst(
  state: MatchViewState,
  ev: SimEvent,
  kind: string,
  x: number,
  y: number,
  r: number,
): void {
  const u = getUnit(state, ev.unit_id ?? ev.owner);
  state.procBursts = (state.procBursts ?? []).filter((b) => b.endsAt > ev.t);
  state.procBursts.push({
    id: `pb:${ev.seq}`,
    kind,
    team: u?.team ?? "red",
    x,
    y,
    r,
    startedAt: ev.t,
    endsAt: ev.t + 0.7,
  });
}

function getUnit(
  state: MatchViewState,
  id: unknown,
): UnitView | null {
  if (typeof id !== "string") return null;
  return state.units[id as UnitId] ?? null;
}

export function formatClock(tSeconds: number): string {
  const s = Math.max(0, Math.floor(tSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

export type { Slot };
