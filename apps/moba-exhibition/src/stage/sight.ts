/**
 * What a team sees. Apart from fog.ts, which draws it: sampling.ts needs this and is also part of the
 * worker's bundle, which pixi.js would split into chunks and break the build.
 */
import { frameVisionSources, pointVisible, type MobaFrame, type MobaTeam, type VisionSource } from "@sim/moba/index";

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
