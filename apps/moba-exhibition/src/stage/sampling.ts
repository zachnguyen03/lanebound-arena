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
/** A minion moving less than this per frame stands. */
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

/** Per champion, one entry per frame. Built once per replay. */
interface Path {
  /** The last clear horizontal step, kept while standing. */
  facing: Int8Array;
  walked: Float32Array;
  speed: Float32Array;
}

/** Per minion, one entry per frame it lived. */
interface MinionPath {
  birth: number;
  /** Frame index it was last seen in. */
  seen: number;
  /** Sprite row; -1 until it first moves or strikes. */
  dir: number[];
  walked: number[];
  /** Its blows: the `attackT` and the heading to the target. */
  hits: Array<{ t: number; dir: number }>;
}

interface Death {
  t: number;
  unit: MobaMinionFrame;
  dir: number;
}

interface Paths {
  champions: Map<string, Path>;
  minions: Map<string, MinionPath>;
  /** In time order. */
  deaths: Death[];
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

const pathCache = new WeakMap<MobaFrame[], Paths>();

/** One pass over the replay: reading a frame materialises it, so it is done once. */
function replayPaths(frames: MobaFrame[]): Paths {
  let paths = pathCache.get(frames);
  if (paths) return paths;
  const champions = new Map<string, Path>();
  const minions = new Map<string, MinionPath>();
  const deaths: Death[] = [];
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
        champions.set(c.id, (path = { facing, walked: new Float32Array(frames.length), speed: new Float32Array(frames.length) }));
      } else {
        path.facing[i] = path.facing[i - 1]!;
        path.walked[i] = path.walked[i - 1]!;
      }
      const p = last.get(c.id);
      last.set(c.id, c);
      const step = p ? Math.hypot(c.x - p.x, c.y - p.y) : 0;
      if (!p || !p.alive || !c.alive || step > JUMP) continue;
      if (Math.abs(c.x - p.x) > 0.035) path.facing[i] = c.x > p.x ? 1 : -1;
      const speed = step / dt;
      if (speed > WALK_MAX) continue;
      path.walked[i]! += step;
      // A frame's speed is the mean of the steps on both sides of it.
      path.speed[i - 1]! += speed / 2;
      path.speed[i] = speed / 2;
    }

    for (const m of frame.minions) {
      let path = minions.get(m.id);
      if (!path) minions.set(m.id, (path = { birth: i, seen: i, dir: [], walked: [], hits: [] }));
      path.seen = i;
      const p = beforeById.get(m.id);
      let dir = path.dir[path.dir.length - 1] ?? -1;
      let walked = path.walked[path.walked.length - 1] ?? 0;
      const step = p ? Math.hypot(m.x - p.x, m.y - p.y) : 0;
      if (step > STILL && step <= JUMP) {
        walked += step;
        dir = heading(m.x - p!.x, m.y - p!.y, dir);
      }
      if (m.attackT !== undefined && m.attackT !== p?.attackT) {
        const target = m.targetId ? targetOf(frame, m.targetId) : undefined;
        if (target) dir = heading(target.x - m.x, target.y - m.y, dir);
        path.hits.push({ t: m.attackT, dir });
      }
      // Before its first step or blow a minion already faces the way it is about to.
      if (dir >= 0 && path.dir[0] === -1) path.dir.fill(dir);
      path.dir.push(dir);
      path.walked.push(walked);
    }

    // The recorder holds living minions only, so one that left it was killed (HP 0).
    for (const m of before) {
      const path = minions.get(m.id)!;
      if (path.seen !== i) deaths.push({ t: frame.t, unit: m, dir: path.dir[path.dir.length - 1]! });
    }
    before = frame.minions;
    beforeById.clear();
    for (const m of before) beforeById.set(m.id, m);
  }
  paths = { champions, minions, deaths };
  pathCache.set(frames, paths);
  return paths;
}

/** A minion that never moved or struck faces up its lane. */
function row(dir: number, team: MobaMinionFrame["team"]): number {
  return dir >= 0 ? dir : team === "blue" ? 5 : 1;
}

function sampleMinion(path: MinionPath, a: MobaMinionFrame, b: MobaMinionFrame | undefined, i: number, alpha: number, time: number): MinionSample {
  const { x, y, moving } = place(a, b, alpha, 1);
  const k = i - path.birth;
  const next = b ? k + 1 : k;
  // Ids end in a counter, so this keeps a wave from marching and breathing in step.
  const offset = ((a.id.charCodeAt(a.id.length - 1) + a.id.length) % 8) / 8;
  const sample = { unit: a, x, y };
  if (moving) {
    const walked = path.walked[k]! + (path.walked[next]! - path.walked[k]!) * alpha;
    const frame = Math.floor((walked / STRIDE[a.kind] + offset) * CLIPS.walk.frames + 1e-6) % CLIPS.walk.frames;
    return { ...sample, dir: row(path.dir[alpha > 0 ? next : k]!, a.team), clip: "walk", frame };
  }
  // The last blow whose swing has started, which may be one that has not landed yet.
  const lead = STRIKE_FRAME[a.kind] / CLIPS.attack.fps;
  let n = path.hits.length - 1;
  while (n >= 0 && path.hits[n]!.t - lead > time + 1e-6) n--;
  const hit = path.hits[n];
  if (hit) {
    const frame = Math.floor((time - hit.t + lead) * CLIPS.attack.fps + 1e-6);
    if (frame < CLIPS.attack.frames) return { ...sample, dir: row(hit.dir, a.team), clip: "attack", frame };
  }
  const frame = Math.floor(Math.max(0, time) * CLIPS.idle.fps + offset * CLIPS.idle.frames) % CLIPS.idle.frames;
  return { ...sample, dir: row(path.dir[k]!, a.team), clip: "idle", frame };
}

/** Death clips still running at `time`. */
function dyingAt(deaths: Death[], time: number): MinionSample[] {
  const { frames, fps } = CLIPS.death;
  let lo = 0;
  let hi = deaths.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (deaths[mid]!.t <= time - frames / fps) lo = mid + 1;
    else hi = mid;
  }
  const out: MinionSample[] = [];
  for (let n = lo; n < deaths.length && deaths[n]!.t <= time; n++) {
    const { t, unit, dir } = deaths[n]!;
    const frame = Math.min(frames - 1, Math.floor((time - t) * fps + 1e-6));
    out.push({ unit, x: unit.x, y: unit.y, dir: row(dir, unit.team), clip: "death", frame });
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
    moving: step > 0.05 && step <= JUMP,
  };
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
      const { facing, walked, speed } = paths.champions.get(c.id)!;
      const lerp = (path: Float32Array) => path[i]! + (path[j]! - path[i]!) * alpha;
      return {
        ...place(c, n?.alive === c.alive ? n : undefined, alpha, facing[alpha > 0 ? j : i] as 1 | -1),
        walked: lerp(walked),
        speed: lerp(speed),
      };
    }),
    minions: a.minions.map((m) => sampleMinion(paths.minions.get(m.id)!, m, nextMinions.get(m.id), i, alpha, time)),
    dying: dyingAt(paths.deaths, time),
  };
}
