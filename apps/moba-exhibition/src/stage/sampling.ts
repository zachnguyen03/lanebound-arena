import type { MinionKind, MobaChampionFrame, MobaEvent, MobaFrame, MobaMinionFrame } from "@sim/moba/index";
import minionSheets from "../assets/moba/minions/manifest.json";
import { frameIndexAt } from "../model";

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
/** At least this long between two flashes of one champion, so a stream of small hits does not strobe. */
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
  /** Set for a moment after losing health: when it began, and how strong it still is. */
  flash?: { at: number; alpha: number };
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

/** Projectiles get their own list here once the sim frames carry them. */
export interface WorldSample {
  /** Frame at or before `time`: the source of everything that is not interpolated. */
  frame: MobaFrame;
  prevFrame: MobaFrame;
  champions: ChampionSample[];
  minions: MinionSample[];
  /** Killed minions still playing their death clip, at their last position. */
  dying: MinionSample[];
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
  /** When the latest hit flash began, -Infinity for none. */
  hit: Float32Array;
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
        champions.set(c.id, (path = { facing, walked: zeros(), speed: zeros(), hit: zeros().fill(-Infinity), dash: new Uint8Array(frames.length) }));
      } else {
        path.hit[i] = path.hit[i - 1]!;
        path.facing[i] = path.facing[i - 1]!;
        path.walked[i] = path.walked[i - 1]!;
      }
      const p = last.get(c.id);
      last.set(c.id, c);
      const step = p ? Math.hypot(c.x - p.x, c.y - p.y) : 0;
      if (!p || !p.alive || !c.alive) continue;
      if (p.hp - c.hp >= 1 && frame.t - path.hit[i]! >= FLASH_GAP - 1e-3) path.hit[i] = frame.t;
      if (step > JUMP) continue;
      if (Math.abs(c.x - p.x) > 0.035) path.facing[i] = c.x > p.x ? 1 : -1;
      const speed = step / dt;
      if (speed > WALK_MAX) {
        // A recall ends in a teleport, however near the fountain it was channelled.
        if (!p.recall) path.dash[i - 1] = 1;
        continue;
      }
      path.walked[i]! += step;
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
        walked += step;
        dir = heading(m.x - p!.x, m.y - p!.y, dir);
      }
      if (m.attackT !== undefined && m.attackT !== p?.attackT) {
        const target = m.targetId ? targetOf(frame, m.targetId) : undefined;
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
  if (moving) {
    const walked = paths.walked[k]! + (paths.walked[next]! - paths.walked[k]!) * alpha;
    const frame = Math.floor((walked / STRIDE[a.kind] + offset) * CLIPS.walk.frames + 1e-6) % CLIPS.walk.frames;
    return { ...sample, dir: row(paths.dir[alpha > 0 ? next : k]!, a.team), clip: "walk", frame };
  }
  // The last blow whose swing has started, which may be one that has not landed yet.
  const lead = STRIKE_FRAME[a.kind] / CLIPS.attack.fps;
  let hit = paths.hitStart[n + 1]! - 1;
  while (hit >= paths.hitStart[n]! && paths.hitT[hit]! - lead > time + 1e-6) hit--;
  if (hit >= paths.hitStart[n]!) {
    const frame = Math.floor((time - paths.hitT[hit]! + lead) * CLIPS.attack.fps + 1e-6);
    if (frame < CLIPS.attack.frames) return { ...sample, dir: row(paths.hitDir[hit]!, a.team), clip: "attack", frame };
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

/** Interpolated champions and minions at replay time `time`. `frames` must not be empty. */
export function sampleWorld(frames: MobaFrame[], time: number): WorldSample {
  const i = frameIndexAt(frames, time);
  const a = frames[i]!;
  const j = Math.min(i + 1, frames.length - 1);
  const b = frames[j]!;
  const span = b.t - a.t;
  const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (time - a.t) / span)) : 0;
  const paths = replayPaths(frames);
  const nextChampions = new Map(b.champions.map((c) => [c.id, c]));
  const nextMinions = new Map(b.minions.map((m) => [m.id, m]));

  return {
    frame: a,
    prevFrame: frames[Math.max(0, i - 1)]!,
    champions: a.champions.map((c) => {
      // A death or respawn between the two frames is a cut, however short the distance.
      const n = nextChampions.get(c.id);
      const { facing, walked, speed, hit, dash } = paths.champions.get(c.id)!;
      const lerp = (path: Float32Array) => path[i]! + (path[j]! - path[i]!) * alpha;
      const placed = place(c, n?.alive === c.alive ? n : undefined, alpha, facing[alpha > 0 ? j : i] as 1 | -1);
      const age = time - hit[i]!;
      return {
        ...placed,
        walked: lerp(walked),
        speed: lerp(speed),
        flash: c.alive && age < FLASH_S - 1e-3 ? { at: hit[i]!, alpha: 1 - Math.max(0, age) / FLASH_S } : undefined,
        trail: c.alive ? trailOf(frames, dash, c.id, time, placed) : undefined,
      };
    }),
    minions: a.minions.map((m) => sampleMinion(paths, m, nextMinions.get(m.id), i, alpha, time)),
    dying: dyingAt(frames, paths, time),
  };
}
