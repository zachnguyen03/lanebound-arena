import { MOBA_DT, pointVisible, type MinionKind, type MobaChampionFrame, type MobaEvent, type MobaFrame, type MobaMinionFrame, type MobaProjectileFrame, type MobaTeam } from "@sim/moba/index";
import { hasLineOfSight } from "@sim/moba/map/grid";
import { KITS } from "../../../../data/champions/kits.js";
import minionSheets from "../assets/moba/minions/manifest.json";
import { artLength } from "../cameraRig";
import { frameIndexAt } from "../model";
import { seenEnemies, teamSight } from "./sight";

/** Longer steps between two frames are a recall or respawn teleport, not movement. */
const JUMP = 6;
/**
 * Faster steps are dashes, pulls or knockbacks, not walking (world units per second).
 * The fastest walk the sim allows is 7.02: the 5.2 move speed cap (rules.ts) with
 * the largest 35% speed buff (combat.ts). Today's champions reach about 4.1.
 */
const WALK_MAX = 7.1;

/** Frame counts and rates of the minion clips; all eight sheets share them. */
const CLIPS = minionSheets[0]!.clips;
/** How long a struck champion stays brightened (match seconds). */
const FLASH_S = 0.12;
/**
 * At least this long (seconds of real time) between two flashes of one champion, at any playback
 * speed: a stream of small hits must not strobe.
 */
const FLASH_GAP = 1;
/** Ghosts behind a dashing champion: how far back each looks, and how faint it is. */
const GHOST_STEP = 0.05;
const GHOST_ALPHA = [0.55, 0.36, 0.18];
/** A unit moving less than this per frame stands. */
const STILL = 0.05;
/** How far past its sector a heading must go before the sprite turns, in sectors of 45 degrees. */
const TURN_SLACK = 0.22;
/** Attack frame on which the blow lands: the clip starts this much early so it lands at `attackT`. */
const STRIKE_FRAME: Record<MinionKind, number> = { melee: 3, caster: 3, siege: 2, super: 3 };
/** Longest a shot flies on past an end the viewer may not be shown (match seconds). */
const FLY_ON_S = 1;
/** Minions are drawn at this share of the size their sheets were rendered at. */
export const MINION_SCALE = 0.8;
/** World units per walk cycle, about the rigs' stride. The cannon's is long so its spokes never seem to turn back. */
const STRIDE: Record<MinionKind, number> = { melee: 1.2, caster: 1.1, siege: 1.6, super: 1.4 };

export interface UnitSample<T> {
  /** Discrete state (hp, alive, recall…) from the frame at or before `time`. */
  unit: T;
  x: number;
  y: number;
  facing: 1 | -1;
  moving: boolean;
}

export interface ChampionSample extends UnitSample<MobaChampionFrame> {
  /** Ground covered since the replay began, teleports excluded: drives the walk cycle, so it seeks. */
  walked: number;
  /** World units per second, eased between frames so a stride does not start or stop in one step. */
  speed: number;
  /** Set for a moment after being hit: when, how strong it still is, and whether a shield took it all. */
  flash?: { at: number; alpha: number; shield?: boolean };
  /** Where a dash took the champion moments ago, newest first. `t` is when it was there. */
  trail?: Array<{ x: number; y: number; t: number; alpha: number }>;
}

export type MinionClip = "idle" | "walk" | "attack" | "death";

/** A minion with the sprite cell to draw, all derived from the sampled time and the recorded frames. */
export interface MinionSample {
  unit: MobaMinionFrame;
  x: number;
  y: number;
  /** Sprite row: 0 faces screen-down, then clockwise. */
  dir: number;
  clip: MinionClip;
  frame: number;
}

export interface ProjectileSample {
  unit: MobaProjectileFrame;
  x: number;
  y: number;
  /** The unit it ends on, where the record says it hits one. */
  target?: string;
}

export interface WorldSample {
  /** Frame at or before `time`: the source of everything that is not interpolated. */
  frame: MobaFrame;
  prevFrame: MobaFrame;
  champions: ChampionSample[];
  minions: MinionSample[];
  /** Killed minions still playing their death clip, at their last position. */
  dying: MinionSample[];
  projectiles: ProjectileSample[];
}

/** Index of the first event at or after `t` (events are in time order). */
export function eventIndexAt(events: MobaEvent[], t: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Per champion, one entry per frame. */
interface Path {
  /** The last clear horizontal step, kept while standing. */
  facing: Int8Array;
  walked: Float32Array;
  speed: Float32Array;
  /** Every time health was lost, and how much: hit flashes and damage numbers. */
  hitT: Float64Array;
  hitHp: Float32Array;
  /** 1 where the champion dashes from this frame to the next. */
  dash: Uint8Array;
}

/**
 * What playback needs from the whole replay. The sim worker builds it and transfers it to the page,
 * so it is maps of numbers and typed arrays: many small objects are slow to receive.
 */
export interface ReplayPaths {
  champions: Map<string, Path>;
  /** Minion id to its number n in the arrays below. */
  minions: Map<string, number>;
  /** Frame index each minion appeared in. */
  birth: Int32Array;
  /** Minion n has entries start[n] to start[n + 1] of `dir` and `walked`, one per frame it lived. */
  start: Int32Array;
  /** Sprite row; -1 for one that never moved or struck. */
  dir: Int8Array;
  walked: Float64Array;
  /** Minion n has entries hitStart[n] to hitStart[n + 1] of its blows: `attackT` and heading to the target. */
  hitStart: Int32Array;
  hitT: Float64Array;
  hitDir: Int8Array;
  /** Killed minions and when, in time order. */
  deathIds: string[];
  deathT: Float64Array;
}

/**
 * Sprite row for a heading on screen (y down): 0 is down, then clockwise.
 * `last` is kept near a sector border, so a lane running along one does not flicker.
 */
function heading(dx: number, dy: number, last: number): number {
  const at = Math.atan2(-dx, dy) / (Math.PI / 4);
  if (last >= 0 && Math.abs(((at - last + 12) % 8) - 4) <= 0.5 + TURN_SLACK) return last;
  return (Math.round(at) + 8) % 8;
}

function targetOf(frame: MobaFrame, id: string) {
  return (
    frame.minions.find((m) => m.id === id) ??
    frame.champions.find((c) => c.id === id) ??
    frame.structures.find((s) => s.id === id)
  );
}

const pathCache = new WeakMap<MobaFrame[], ReplayPaths>();

/** Hands over paths built elsewhere for these frames. */
export function seedReplayPaths(frames: MobaFrame[], paths: ReplayPaths): void {
  pathCache.set(frames, paths);
}

/** The seeded paths, else built here on first use. */
export function replayPaths(frames: MobaFrame[]): ReplayPaths {
  let paths = pathCache.get(frames);
  if (!paths) pathCache.set(frames, (paths = buildReplayPaths(frames)));
  return paths;
}

/** Per minion while building, one entry per frame it lived. */
interface Track {
  birth: number;
  /** Frame index it was last seen in. */
  seen: number;
  dir: number[];
  walked: number[];
  hits: Array<{ t: number; dir: number }>;
}

/** One pass over the replay: reading a frame materialises it, so it is done once. */
export function buildReplayPaths(frames: MobaFrame[]): ReplayPaths {
  const champions = new Map<string, Path>();
  const losses = new Map<string, { t: number[]; hp: number[] }>();
  const tracks = new Map<string, Track>();
  const deathIds: string[] = [];
  const deathT: number[] = [];
  const last = new Map<string, MobaChampionFrame>();
  let before: MobaMinionFrame[] = [];
  const beforeById = new Map<string, MobaMinionFrame>();
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i]!;
    const dt = i > 0 ? frame.t - frames[i - 1]!.t : 0;
    for (const c of frame.champions) {
      let path = champions.get(c.id);
      if (!path) {
        const facing = new Int8Array(frames.length).fill(c.team === "blue" ? 1 : -1);
        const zeros = () => new Float32Array(frames.length);
        const none = { hitT: new Float64Array(0), hitHp: new Float32Array(0) };
        champions.set(c.id, (path = { facing, walked: zeros(), speed: zeros(), ...none, dash: new Uint8Array(frames.length) }));
        losses.set(c.id, { t: [], hp: [] });
      } else {
        path.facing[i] = path.facing[i - 1]!;
        path.walked[i] = path.walked[i - 1]!;
      }
      const p = last.get(c.id);
      last.set(c.id, c);
      const step = p ? Math.hypot(c.x - p.x, c.y - p.y) : 0;
      if (!p || !p.alive) continue;
      // Before the alive check: the killing blow is a number too.
      if (p.hp - c.hp >= 1) {
        const lost = losses.get(c.id)!;
        lost.t.push(frame.t);
        lost.hp.push(p.hp - c.hp);
      }
      if (!c.alive || step > JUMP) continue;
      if (Math.abs(c.x - p.x) > 0.035) path.facing[i] = c.x > p.x ? 1 : -1;
      const speed = step / dt;
      if (speed > WALK_MAX) {
        // A recall ends in a teleport, however near the fountain it was channelled.
        if (!p.recall) path.dash[i - 1] = 1;
        continue;
      }
      path.walked[i]! += artLength(c.x - p!.x, c.y - p!.y);
      // A frame's speed is the mean of the steps on both sides of it.
      path.speed[i - 1]! += speed / 2;
      path.speed[i] = speed / 2;
    }

    for (const m of frame.minions) {
      let track = tracks.get(m.id);
      if (!track) tracks.set(m.id, (track = { birth: i, seen: i, dir: [], walked: [], hits: [] }));
      track.seen = i;
      const p = beforeById.get(m.id);
      let dir = track.dir[track.dir.length - 1] ?? -1;
      let walked = track.walked[track.walked.length - 1] ?? 0;
      const step = p ? Math.hypot(m.x - p.x, m.y - p.y) : 0;
      if (step > STILL && step <= JUMP) {
        walked += artLength(m.x - p!.x, m.y - p!.y);
        dir = heading(m.x - p!.x, m.y - p!.y, dir);
      }
      if (m.attackT !== undefined && m.attackT !== p?.attackT) {
        // A killing blow leaves its target out of this frame.
        const target = m.targetId ? (targetOf(frame, m.targetId) ?? (i > 0 ? targetOf(frames[i - 1]!, m.targetId) : undefined)) : undefined;
        if (target) dir = heading(target.x - m.x, target.y - m.y, dir);
        track.hits.push({ t: m.attackT, dir });
      }
      // Before its first step or blow a minion already faces the way it is about to.
      if (dir >= 0 && track.dir[0] === -1) track.dir.fill(dir);
      track.dir.push(dir);
      track.walked.push(walked);
    }

    // The recorder holds living minions only, so one that left it was killed (HP 0).
    for (const m of before) {
      if (tracks.get(m.id)!.seen === i) continue;
      deathIds.push(m.id);
      deathT.push(frame.t);
    }
    before = frame.minions;
    beforeById.clear();
    for (const m of before) beforeById.set(m.id, m);
  }

  for (const [id, path] of champions) {
    path.hitT = Float64Array.from(losses.get(id)!.t);
    path.hitHp = Float32Array.from(losses.get(id)!.hp);
  }

  const all = [...tracks.values()];
  const start = new Int32Array(all.length + 1);
  const hitStart = new Int32Array(all.length + 1);
  all.forEach((track, n) => {
    start[n + 1] = start[n]! + track.dir.length;
    hitStart[n + 1] = hitStart[n]! + track.hits.length;
  });
  const dir = new Int8Array(start[all.length]!);
  const walked = new Float64Array(start[all.length]!);
  const hitT = new Float64Array(hitStart[all.length]!);
  const hitDir = new Int8Array(hitStart[all.length]!);
  all.forEach((track, n) => {
    dir.set(track.dir, start[n]);
    walked.set(track.walked, start[n]);
    track.hits.forEach((hit, k) => {
      hitT[hitStart[n]! + k] = hit.t;
      hitDir[hitStart[n]! + k] = hit.dir;
    });
  });
  return {
    champions,
    minions: new Map([...tracks.keys()].map((id, n) => [id, n])),
    birth: Int32Array.from(all, (track) => track.birth),
    start,
    dir,
    walked,
    hitStart,
    hitT,
    hitDir,
    deathIds,
    deathT: Float64Array.from(deathT),
  };
}

/** A minion that never moved or struck faces up its lane. */
function row(dir: number, team: MobaMinionFrame["team"]): number {
  return dir >= 0 ? dir : team === "blue" ? 5 : 1;
}

function sampleMinion(paths: ReplayPaths, a: MobaMinionFrame, b: MobaMinionFrame | undefined, i: number, alpha: number, time: number): MinionSample {
  const { x, y, moving } = place(a, b, alpha, 1);
  const n = paths.minions.get(a.id)!;
  const k = paths.start[n]! + i - paths.birth[n]!;
  const next = b ? k + 1 : k;
  // Ids end in a counter, so this keeps a wave from marching and breathing in step.
  const offset = ((a.id.charCodeAt(a.id.length - 1) + a.id.length) % 8) / 8;
  const sample = { unit: a, x, y };
  // The last blow whose swing has started, which may be one that has not landed yet.
  const lead = STRIKE_FRAME[a.kind] / CLIPS.attack.fps;
  let hit = paths.hitStart[n + 1]! - 1;
  while (hit >= paths.hitStart[n]! && paths.hitT[hit]! - lead > time + 1e-6) hit--;
  const swing = hit >= paths.hitStart[n]! ? Math.floor((time - paths.hitT[hit]! + lead) * CLIPS.attack.fps + 1e-6) : Infinity;
  // On the march only the strike itself shows, so a minion does not slide through its wind-up.
  if (swing < CLIPS.attack.frames && (!moving || Math.abs(swing - STRIKE_FRAME[a.kind]) <= 1)) {
    return { ...sample, dir: row(paths.hitDir[hit]!, a.team), clip: "attack", frame: swing };
  }
  if (moving) {
    const walked = paths.walked[k]! + (paths.walked[next]! - paths.walked[k]!) * alpha;
    const frame = Math.floor((walked / (STRIDE[a.kind] * MINION_SCALE) + offset) * CLIPS.walk.frames + 1e-6) % CLIPS.walk.frames;
    return { ...sample, dir: row(paths.dir[alpha > 0 ? next : k]!, a.team), clip: "walk", frame };
  }
  const frame = Math.floor(Math.max(0, time) * CLIPS.idle.fps + offset * CLIPS.idle.frames) % CLIPS.idle.frames;
  return { ...sample, dir: row(paths.dir[k]!, a.team), clip: "idle", frame };
}

/** Death clips still running at `time`. */
function dyingAt(frames: MobaFrame[], paths: ReplayPaths, time: number): MinionSample[] {
  const { deathIds, deathT } = paths;
  const clip = CLIPS.death;
  let lo = 0;
  let hi = deathT.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (deathT[mid]! <= time - clip.frames / clip.fps) lo = mid + 1;
    else hi = mid;
  }
  const out: MinionSample[] = [];
  for (let d = lo; d < deathT.length && deathT[d]! <= time; d++) {
    const id = deathIds[d]!;
    const n = paths.minions.get(id)!;
    const end = paths.start[n + 1]!;
    // As it was in the last frame that holds it.
    const unit = frames[paths.birth[n]! + end - paths.start[n]! - 1]!.minions.find((m) => m.id === id)!;
    const frame = Math.min(clip.frames - 1, Math.floor((time - deathT[d]!) * clip.fps + 1e-6));
    out.push({ unit, x: unit.x, y: unit.y, dir: row(paths.dir[end - 1]!, unit.team), clip: "death", frame });
  }
  return out;
}

/** Linear (so never overshooting) position of `a` on its way to its next state `b`. */
function place<T extends MobaChampionFrame | MobaMinionFrame>(a: T, b: T | undefined, alpha: number, facing: 1 | -1): UnitSample<T> {
  const step = b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  const k = step > JUMP ? 0 : alpha;
  return {
    unit: a,
    x: b ? a.x + (b.x - a.x) * k : a.x,
    y: b ? a.y + (b.y - a.y) * k : a.y,
    facing,
    moving: step > STILL && step <= JUMP,
  };
}

/** The ghosts of a champion now at `now`: read from the frames, so seeking gives the same ones. */
function trailOf(frames: MobaFrame[], dash: Uint8Array, id: string, time: number, now: { x: number; y: number }): ChampionSample["trail"] {
  const out: NonNullable<ChampionSample["trail"]> = [];
  GHOST_ALPHA.forEach((alpha, n) => {
    const t = time - (n + 1) * GHOST_STEP;
    if (t < 0) return;
    const i = frameIndexAt(frames, t);
    if (!dash[i]) return;
    const a = frames[i]!;
    const b = frames[i + 1]!;
    const from = a.champions.find((c) => c.id === id)!;
    const to = b.champions.find((c) => c.id === id)!;
    const k = (t - a.t) / (b.t - a.t);
    const x = from.x + (to.x - from.x) * k;
    const y = from.y + (to.y - from.y) * k;
    // Standing where it was, or a teleport since: nothing to leave behind.
    const away = Math.hypot(x - now.x, y - now.y);
    if (away > STILL && away <= JUMP) out.push({ x, y, t, alpha });
  });
  return out.length ? out : undefined;
}

interface ShotLog {
  spawns: Map<string, MobaEvent>;
  ends: Map<string, MobaEvent>;
}

const shotLogs = new WeakMap<MobaEvent[], ShotLog>();

/** Where each shot set off and where the sim ended it, by projectile id. */
function shotLog(events: MobaEvent[]): ShotLog {
  let log = shotLogs.get(events);
  if (log) return log;
  shotLogs.set(events, (log = { spawns: new Map(), ends: new Map() }));
  for (const e of events) {
    if (e.type === "projectile_spawn") log.spawns.set(e.proj_id as string, e);
    else if (e.type === "projectile_end") log.ends.set(e.proj_id as string, e);
  }
  return log;
}

/** Whether a hit fell on an enemy the team did not see, so the team may not be shown where. */
function unseenHit(frames: MobaFrame[], end: MobaEvent, team: MobaTeam): boolean {
  const id = end.target_id as string;
  const holds = (f: MobaFrame) =>
    f.champions.some((c) => c.id === id && c.alive) || f.minions.some((m) => m.id === id) || !!f.wards?.some((w) => w.id === id);
  const k = frameIndexAt(frames, end.t + 1e-6);
  // A unit the hit killed is judged in the frame before.
  const frame = holds(frames[k]!) ? frames[k]! : frames[Math.max(0, k - 1)]!;
  return holds(frame) && !seenEnemies(frame, team).has(id);
}

/**
 * An own shot whose end may not be shown flies straight on from its last frame, as a miss would:
 * a line shot to the end of its range or the first wall, any other as far as the team sees.
 */
function flyOn(frames: MobaFrame[], log: ShotLog, end: MobaEvent, team: MobaTeam, time: number): ProjectileSample | null {
  const last = frames[frameIndexAt(frames, end.t - 1e-6)]!;
  const p = last.projectiles?.find((q) => q.id === end.proj_id);
  if (!p || p.team !== team || time < last.t - 1e-6) return null;
  const ab = p.champ && p.skill ? KITS[p.champ]?.[p.skill] : undefined;
  // A line shot says where it set off; any other shows its speed by its last step.
  const spawn = ab?.shape === "line" ? log.spawns.get(p.id) : undefined;
  const before = frames[frameIndexAt(frames, last.t - MOBA_DT)]!.projectiles?.find((q) => q.id === p.id);
  const speed = spawn ? (spawn.speed as number) : before ? Math.hypot(p.x - before.x, p.y - before.y) / MOBA_DT : 0;
  // One that lived a single frame has no step to go by: it stays put until it ends.
  if (!speed && time >= end.t) return null;
  const flown = speed * (time - last.t);
  const x = p.x + p.dx * flown;
  const y = p.y + p.dy * flown;
  if (spawn) {
    const range = ab!.length ?? ab!.range;
    if (Math.hypot(x - (spawn.x as number), y - (spawn.y as number)) > range + 1e-6 || !hasLineOfSight(p.x, p.y, x, y)) return null;
  } else {
    const { sources } = teamSight(frames[frameIndexAt(frames, time)]!, team);
    for (let d = flown; d > 0; d -= 0.25) if (!pointVisible(sources, p.x + p.dx * d, p.y + p.dy * d)) return null;
  }
  return { unit: p, x, y };
}

/**
 * The shots at `time`. One that is new in the next frame waits for it. One that is gone there
 * flies its last stretch to where the sim ended it. `team` is the fogged viewer's side.
 */
function sampleShots(frames: MobaFrame[], i: number, alpha: number, time: number, events: MobaEvent[], team: MobaTeam | null): ProjectileSample[] {
  const a = frames[i]!;
  const b = frames[Math.min(i + 1, frames.length - 1)]!;
  const out: ProjectileSample[] = [];
  const log = shotLog(events);
  const hidden = new Set<string>();
  if (team) {
    for (let k = eventIndexAt(events, time - FLY_ON_S); k < events.length && events[k]!.t <= time + MOBA_DT; k++) {
      const end = events[k]!;
      if (end.type !== "projectile_end" || end.reason !== "hit" || !unseenHit(frames, end, team)) continue;
      const shot = flyOn(frames, log, end, team, time);
      // Before its last frame the shot is drawn from the frames like any other.
      const p = a.projectiles?.find((q) => q.id === end.proj_id);
      if (p && (p.team !== team || b.projectiles?.some((q) => q.id === p.id))) continue;
      hidden.add(end.proj_id as string);
      if (shot) out.push(shot);
    }
  }
  if (!a.projectiles?.length) return out;
  const next = new Map((b.projectiles ?? []).map((p) => [p.id, p]));
  for (const p of a.projectiles) {
    if (hidden.has(p.id)) continue;
    const n = (next.get(p.id) ?? log.ends.get(p.id) ?? p) as { x: number; y: number };
    const target = log.ends.get(p.id)?.target_id;
    out.push({ unit: p, x: p.x + (n.x - p.x) * alpha, y: p.y + (n.y - p.y) * alpha, ...(typeof target === "string" && { target }) });
  }
  return out;
}

/**
 * Champions struck by something, as the events tell it: melee blows, shots that arrive, damaging
 * skills. A shield that takes a whole hit leaves no lost health, only these.
 */
function struck(events: MobaEvent[]): Array<{ t: number; id: string }> {
  const out: Array<{ t: number; id: string }> = [];
  const shots = new Set<string>();
  /** Projectile id to the unit a homing shot follows. */
  const aim = new Map<string, string>();
  const cast = new Map<string, string>();
  const hit = (t: number, id: unknown) => typeof id === "string" && out.push({ t, id });
  for (const e of events) {
    switch (e.type) {
      case "projectile_spawn": {
        shots.add(e.proj_id as string);
        const target = e.kind === "skill" ? cast.get(`${e.unit_id}:${e.skill}`) : undefined;
        if (target) aim.set(e.proj_id as string, target);
        break;
      }
      case "projectile_end":
        if (e.reason === "hit") hit(e.t, aim.get(e.proj_id as string));
        break;
      case "basic_attack":
      case "structure_attack": {
        const by = e.type === "basic_attack" ? `${e.unit_id}:attack` : `${e.structure_id}:tower`;
        const id = `${e.tick}:${by}`;
        if (shots.has(id)) aim.set(id, e.target_id as string);
        else hit(e.t, e.target_id);
        break;
      }
      case "ability_cast":
        if (KITS[e.champ as string]?.[e.skill as "Q"]?.shape === "target") cast.set(`${e.unit_id}:${e.skill}`, e.target_id as string);
        break;
      case "ability_hit": {
        const damage = KITS[e.source_champ as string]?.[e.skill as "Q"]?.damage;
        if (damage && damage !== "none") hit(e.t, e.target_id);
        break;
      }
      case "camp_attack":
        hit(e.t, e.target_id);
        break;
    }
  }
  return out;
}

interface Flashes {
  t: number[];
  shield: boolean[];
}

const NO_EVENTS: MobaEvent[] = [];
const flashCache = new WeakMap<ReplayPaths, { events: MobaEvent[]; bySpeed: Map<number, Map<string, Flashes>> }>();

/** When each champion flashes at this playback speed: a function of the replay, so seeking agrees. */
function flashesAt(paths: ReplayPaths, events: MobaEvent[], speed: number): Map<string, Flashes> {
  let cached = flashCache.get(paths);
  if (cached?.events !== events) flashCache.set(paths, (cached = { events, bySpeed: new Map() }));
  let flashes = cached.bySpeed.get(speed);
  if (flashes) return flashes;
  cached.bySpeed.set(speed, (flashes = new Map()));
  const hits = struck(events);
  for (const [id, path] of paths.champions) {
    // Times are rounded to the tick, which is how a blow and the health it took are matched.
    const all = new Map<number, boolean>();
    for (const h of hits) if (h.id === id) all.set(Math.round(h.t * 10), true);
    for (const t of path.hitT) all.set(Math.round(t * 10), false);
    const out: Flashes = { t: [], shield: [] };
    for (const [tick, shield] of [...all].sort((a, b) => a[0] - b[0])) {
      const t = tick / 10;
      if (t - (out.t[out.t.length - 1] ?? -Infinity) < FLASH_GAP * speed - 1e-3) continue;
      out.t.push(t);
      out.shield.push(shield);
    }
    flashes.set(id, out);
  }
  return flashes;
}

function flashAt(flashes: Flashes, time: number): ChampionSample["flash"] {
  let lo = 0;
  let hi = flashes.t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (flashes.t[mid]! <= time + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return undefined;
  const at = flashes.t[lo - 1]!;
  const age = time - at;
  if (age >= FLASH_S - 1e-3) return undefined;
  return { at, alpha: 1 - Math.max(0, age) / FLASH_S, shield: flashes.shield[lo - 1] || undefined };
}

/**
 * Interpolated champions, minions and shots at replay time `time`. `frames` must not be empty.
 * `events` matter to hit flashes and shot ends, the playback `speed` to flashes, and the fogged
 * `team` to shots that end on an enemy it does not see.
 */
export function sampleWorld(frames: MobaFrame[], time: number, events: MobaEvent[] = NO_EVENTS, speed = 1, team: MobaTeam | null = null): WorldSample {
  const i = frameIndexAt(frames, time);
  const a = frames[i]!;
  const j = Math.min(i + 1, frames.length - 1);
  const b = frames[j]!;
  const span = b.t - a.t;
  const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (time - a.t) / span)) : 0;
  const paths = replayPaths(frames);
  const nextChampions = new Map(b.champions.map((c) => [c.id, c]));
  const nextMinions = new Map(b.minions.map((m) => [m.id, m]));
  const flashes = flashesAt(paths, events, speed);

  return {
    frame: a,
    prevFrame: frames[Math.max(0, i - 1)]!,
    champions: a.champions.map((c) => {
      // A death or respawn between the two frames is a cut, however short the distance.
      const n = nextChampions.get(c.id);
      const { facing, walked, speed: pace, dash } = paths.champions.get(c.id)!;
      const lerp = (path: Float32Array) => path[i]! + (path[j]! - path[i]!) * alpha;
      const placed = place(c, n?.alive === c.alive ? n : undefined, alpha, facing[alpha > 0 ? j : i] as 1 | -1);
      return {
        ...placed,
        walked: lerp(walked),
        speed: lerp(pace),
        flash: c.alive ? flashAt(flashes.get(c.id)!, time) : undefined,
        trail: c.alive ? trailOf(frames, dash, c.id, time, placed) : undefined,
      };
    }),
    minions: a.minions.map((m) => sampleMinion(paths, m, nextMinions.get(m.id), i, alpha, time)),
    dying: dyingAt(frames, paths, time),
    projectiles: sampleShots(frames, i, alpha, time, events, team),
  };
}
