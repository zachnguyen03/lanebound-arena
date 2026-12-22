import type { MobaChampionFrame, MobaEvent, MobaFrame, MobaMinionFrame } from "@sim/moba/index";
import { frameIndexAt } from "../model";

/** Longer steps between two frames are a recall or respawn teleport, not movement. */
const JUMP = 6;

export interface UnitSample<T> {
  /** Discrete state (hp, alive, recall…) from the frame at or before `time`. */
  unit: T;
  x: number;
  y: number;
  facing: 1 | -1;
  moving: boolean;
}

/** Projectiles get their own list here once the sim frames carry them. */
export interface WorldSample {
  /** Frame at or before `time`: the source of everything that is not interpolated. */
  frame: MobaFrame;
  prevFrame: MobaFrame;
  champions: UnitSample<MobaChampionFrame>[];
  minions: UnitSample<MobaMinionFrame>[];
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

/** Facing per champion per frame: the last clear horizontal step, kept while standing. Built once per replay. */
const facingCache = new WeakMap<MobaFrame[], Map<string, Int8Array>>();

function facingPaths(frames: MobaFrame[]): Map<string, Int8Array> {
  let paths = facingCache.get(frames);
  if (paths) return paths;
  paths = new Map();
  const last = new Map<string, MobaChampionFrame>();
  for (let i = 0; i < frames.length; i++) {
    for (const c of frames[i]!.champions) {
      let path = paths.get(c.id);
      if (!path) paths.set(c.id, (path = new Int8Array(frames.length).fill(c.team === "blue" ? 1 : -1)));
      else path[i] = path[i - 1]!;
      const p = last.get(c.id);
      if (p && c.alive && Math.abs(c.x - p.x) > 0.035 && Math.hypot(c.x - p.x, c.y - p.y) <= JUMP) {
        path[i] = c.x > p.x ? 1 : -1;
      }
      last.set(c.id, c);
    }
  }
  facingCache.set(frames, paths);
  return paths;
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
  const paths = facingPaths(frames);
  const nextChampions = new Map(b.champions.map((c) => [c.id, c]));
  const nextMinions = new Map(b.minions.map((m) => [m.id, m]));

  return {
    frame: a,
    prevFrame: frames[Math.max(0, i - 1)]!,
    champions: a.champions.map((c) => {
      // A death or respawn between the two frames is a cut, however short the distance.
      const n = nextChampions.get(c.id);
      return place(c, n?.alive === c.alive ? n : undefined, alpha, paths.get(c.id)![alpha > 0 ? j : i] as 1 | -1);
    }),
    minions: a.minions.map((m) => {
      const n = nextMinions.get(m.id);
      const dx = n ? n.x - m.x : 0;
      const facing = Math.abs(dx) > 0.004 ? (dx > 0 ? 1 : -1) : m.team === "blue" ? 1 : -1;
      return place(m, n, alpha, facing);
    }),
  };
}
