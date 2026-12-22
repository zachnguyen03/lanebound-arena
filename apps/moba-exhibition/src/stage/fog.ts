/**
 * Fog of war for one team. Everything is a function of the recorded frames and the sampled time,
 * and sight is the sim's own (sim/moba/vision.ts), so the screen and the AI agree.
 */
import { BufferImageSource, Sprite, Texture, type Container } from "pixi.js";
import { frameVisionSources, MOBA_MAP, pointVisible, type MobaFrame, type MobaTeam, type VisionSource } from "@sim/moba/index";
import { sightGrid, visibilityMask } from "@sim/moba/map/grid";
import { CAMERA_DESIGN } from "../cameraRig";
import { frameIndexAt } from "../model";
import { frameWindow } from "./occluders";
import type { ChampionSample, MinionSample, WorldSample } from "./sampling";

/** A unit entering or leaving view fades over this long. */
const FADE_S = 0.15;
/** A longer step is a recall or respawn teleport (sampling.ts): a cut, not a walk out of sight. */
const JUMP = 6;
/** Cells per side of the visibility texture. */
const CELLS = 64;
/** Hidden ground is blended this far toward a dark slate, which darkens and greys it. */
const HIDDEN = { r: 10, g: 16, b: 28, alpha: 0.68 };
/** The same shade as a tint multiplier, for the scenery that stands above the fog sprite. */
const HIDDEN_TINT = { r: 0.42, g: 0.47, b: 0.57 };

/** `tint` as it looks on ground that is `h` of the way from lit (0) to hidden (1). */
function dim(tint: number, h: number): number {
  const channel = (shift: number, k: number) => Math.round(((tint >> shift) & 255) * (1 - h * (1 - k))) << shift;
  return channel(16, HIDDEN_TINT.r) | channel(8, HIDDEN_TINT.g) | channel(0, HIDDEN_TINT.b);
}

/** A tint for something standing at (x, y), darkened as the ground there is. */
export type Shade = (tint: number, x: number, y: number) => number;

export interface Sight {
  sources: VisionSource[];
  /** Ids of the enemy champions, minions and wards the team sees. */
  enemies: ReadonlySet<string>;
}

const sights = new WeakMap<MobaFrame, Partial<Record<MobaTeam, Sight>>>();

export function teamSight(frame: MobaFrame, team: MobaTeam): Sight {
  let byTeam = sights.get(frame);
  if (!byTeam) sights.set(frame, (byTeam = {}));
  let sight = byTeam[team];
  if (!sight) {
    const sources = frameVisionSources(frame, team);
    const enemies = new Set<string>();
    for (const u of [...frame.champions, ...frame.minions]) {
      if (u.team !== team && pointVisible(sources, u.x, u.y)) enemies.add(u.id);
    }
    for (const w of frame.wards ?? []) {
      if (w.team !== team && (w.kind === "control" || pointVisible(sources, w.x, w.y))) enemies.add(w.id);
    }
    byTeam[team] = sight = { sources, enemies };
  }
  return sight;
}

export function seenEnemies(frame: MobaFrame, team: MobaTeam): ReadonlySet<string> {
  return teamSight(frame, team).enemies;
}

/** For recentFrames: the champions the team knew about in that frame. */
export function seenBy(team: MobaTeam) {
  return (frame: MobaFrame, c: { id: string; team: MobaTeam }): boolean => c.team === team || seenEnemies(frame, team).has(c.id);
}

/**
 * The team's eyes for what is drawn: `sees` a spot now, and `saw` an enemy at an earlier time.
 * Effects and poses are news, so they start only on an enemy the team saw at that moment.
 */
export function sightAt(frames: MobaFrame[], now: MobaFrame, team: MobaTeam | null) {
  if (!team) return { sees: undefined, saw: undefined };
  return {
    sees: (x: number, y: number) => pointVisible(teamSight(now, team).sources, x, y),
    saw: (id: string, t: number) => seenEnemies(frames[frameIndexAt(frames, t + 1e-6)]!, team).has(id),
  };
}

type Faded<T> = T & { fade?: number };

/** A world sample as one team may see it. A missing fade means fully shown. */
export type Shown = Omit<WorldSample, "champions" | "minions" | "dying"> & {
  champions: Array<Faded<ChampionSample>>;
  minions: Array<Faded<MinionSample>>;
  dying: Array<Faded<MinionSample>>;
  wardFade?: ReadonlyMap<string, number>;
};

/**
 * `sample` with hidden enemy minions and wards left out. Champions all stay, so their sprites are
 * kept, with fade 0 when hidden. Opacity is the share of the last FADE_S seconds a unit was seen.
 */
export function fogged(frames: MobaFrame[], time: number, sample: WorldSample, team: MobaTeam): Shown {
  const window = frameWindow(frames, time, FADE_S);
  const now = seenEnemies(sample.frame, team);
  const fade = (id: string): number =>
    window.reduce((sum, w) => sum + (seenEnemies(w.frame, team).has(id) ? w.share : 0), 0);

  const champions = sample.champions.map((s) => {
    if (s.unit.team === team) return s;
    // Frames from before a death, respawn or teleport say nothing about this champion here.
    let seen = 0;
    let all = 0;
    for (const w of window) {
      const then = w.frame.champions.find((c) => c.id === s.unit.id);
      if (!then || then.alive !== s.unit.alive || Math.hypot(then.x - s.unit.x, then.y - s.unit.y) > JUMP) continue;
      all += w.share;
      if (seenEnemies(w.frame, team).has(s.unit.id)) seen += w.share;
    }
    // A blow or a dash the team did not see tells it nothing, even while the sprite still fades.
    const flash = s.flash && seenEnemies(frames[frameIndexAt(frames, s.flash.at + 1e-3)]!, team).has(s.unit.id) ? s.flash : undefined;
    const trail = s.trail?.filter((g) => pointVisible(teamSight(frames[frameIndexAt(frames, g.t)]!, team).sources, g.x, g.y));
    return { ...s, flash, trail, fade: all > 0 ? seen / all : now.has(s.unit.id) ? 1 : 0 };
  });

  const minions: Array<Faded<MinionSample>> = [];
  for (const s of sample.minions) {
    if (s.unit.team === team) minions.push(s);
    else {
      const f = fade(s.unit.id);
      if (f > 0) minions.push({ ...s, fade: f });
    }
  }

  // A death shows if the team saw the minion in the last frame that held it.
  const dying = sample.dying.filter((s) => {
    if (s.unit.team === team) return true;
    for (let i = frameIndexAt(frames, time); i >= 0; i--) {
      if (frames[i]!.minions.some((m) => m.id === s.unit.id)) return seenEnemies(frames[i]!, team).has(s.unit.id);
    }
    return false;
  });

  const wardFade = new Map<string, number>();
  const wards = (sample.frame.wards ?? []).filter((w) => {
    const f = w.team === team ? 1 : fade(w.id);
    wardFade.set(w.id, f);
    return f > 0;
  });

  return { ...sample, frame: { ...sample.frame, wards }, champions, minions, dying, wardFade };
}

let walls: Uint8Array | null = null;

/** 1 where the centre of a cell is inside a wall, which visibilityMask never lights. */
function wallCells(): Uint8Array {
  if (walls) return walls;
  const sight = sightGrid();
  const side = Math.sqrt(sight.length) / CELLS;
  const mid = side >> 1;
  walls = new Uint8Array(CELLS * CELLS);
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) walls[y * CELLS + x] = sight[(y * side + mid) * side * CELLS + x * side + mid] === 1 ? 0 : 1;
  }
  return walls;
}

/** The sim's visibility mask, plus every wall cell that touches a visible one: wall tops by a unit. */
export function fogMask(sources: readonly VisionSource[]): Uint8Array {
  const seen = visibilityMask(sources, CELLS);
  const out = seen.slice();
  const wall = wallCells();
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) {
      const i = y * CELLS + x;
      if (seen[i] || !wall[i]) continue;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(CELLS - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(CELLS - 1, x + 1); nx++) {
          if (seen[ny * CELLS + nx]) out[i] = 1;
        }
      }
    }
  }
  return out;
}

/** Premultiplied RGBA of the hidden shade, its edge softened by a 3 x 3 blur of the mask. */
function paintFog(mask: Uint8Array, pixels: Uint8Array): void {
  const at = (x: number, y: number) => mask[Math.max(0, Math.min(CELLS - 1, y)) * CELLS + Math.max(0, Math.min(CELLS - 1, x))]!;
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) {
      const row = (dy: number) => at(x - 1, y + dy) + 2 * at(x, y + dy) + at(x + 1, y + dy);
      const a = (1 - (row(-1) + 2 * row(0) + row(1)) / 16) * HIDDEN.alpha;
      const i = (y * CELLS + x) * 4;
      pixels[i] = HIDDEN.r * a;
      pixels[i + 1] = HIDDEN.g * a;
      pixels[i + 2] = HIDDEN.b * a;
      pixels[i + 3] = 255 * a;
    }
  }
}

/**
 * The shade over hidden ground: one small texture, stretched over the map with linear filtering.
 * It lies under the units, so a unit the team sees is never darkened.
 */
export function createFog(layer: Container) {
  const pixels = new Uint8Array(CELLS * CELLS * 4);
  const source = new BufferImageSource({
    resource: pixels,
    width: CELLS,
    height: CELLS,
    alphaMode: "premultiplied-alpha",
    scaleMode: "linear",
  });
  const texture = new Texture({ source });
  const sprite = layer.addChild(new Sprite({ texture, visible: false }));
  sprite.setSize(CAMERA_DESIGN, CAMERA_DESIGN);
  // Frames are 0.1 s apart, so keying on the frame repaints at most 10 times per second of match.
  let painted: MobaFrame | null = null;
  let paintedFor: MobaTeam | null = null;

  const cell = (v: number) => Math.max(0, Math.min(CELLS - 1, Math.floor((v * CELLS) / MOBA_MAP.width)));
  const shade: Shade = (tint, x, y) =>
    sprite.visible ? dim(tint, pixels[(cell(y) * CELLS + cell(x)) * 4 + 3]! / (255 * HIDDEN.alpha)) : tint;

  return {
    shade,
    update(frame: MobaFrame, team: MobaTeam | null): void {
      sprite.visible = team !== null;
      if (!team || (frame === painted && team === paintedFor)) return;
      painted = frame;
      paintedFor = team;
      paintFog(fogMask(teamSight(frame, team).sources), pixels);
      source.update();
    },
    destroy(): void {
      sprite.destroy();
      texture.destroy(true);
    },
  };
}
