/** The sim runs on the traced map: paths, sight, brush, displacement and layout. */
import { describe, expect, it } from "vitest";
import { CHAMPION_IDS } from "../data/champions/defs.js";
import { KITS } from "../data/champions/kits.js";
import {
  castAbility,
  clearNavLine,
  createInitialState,
  defaultMobaConfig,
  findNavPath,
  FOUNTAIN,
  isChampionVisibleTo,
  isFramePointVisible,
  isNavWalkable,
  isPointVisible,
  lanePoint,
  MAP_CAMPS,
  placeWard,
  pointVisible,
  runMoba,
  stepCombat,
  structurePositions,
  visionSources,
  type CombatHooks,
  type MobaFrame,
  type MobaState,
  type Vec2Like,
} from "../sim/moba/index.js";
import { brushAt, hasLineOfSight } from "../sim/moba/map/grid.js";
import { MAP_SOURCE, mirrorPoint } from "../sim/moba/map/source.js";
import { statsFor } from "../sim/moba/rules.js";

const hooks: CombatHooks = {
  emit: () => undefined,
  onChampionDeath: () => undefined,
  onMinionDeath: () => undefined,
  onStructureDeath: () => undefined,
  onChampionHitChampion: () => undefined,
  onRecallInterrupted: () => undefined,
};

const gap = (a: Vec2Like, b: Vec2Like): number => Math.hypot(a.x - b.x, a.y - b.y);
const at = (p: Vec2Like): string => `(${p.x.toFixed(2)},${p.y.toFixed(2)})`;
const COMPASS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function walkablePoints(step: number): Vec2Like[] {
  const out: Vec2Like[] = [];
  for (let y = 1.25; y < 63; y += step) {
    for (let x = 1.25; x < 63; x += step) if (isNavWalkable(x, y)) out.push({ x, y });
  }
  return out;
}

describe("navigation on the traced map", () => {
  it("connects every fountain, tower, camp and objective without touching a blocked cell", () => {
    const places: Vec2Like[] = [
      FOUNTAIN.blue,
      FOUNTAIN.red,
      ...structurePositions().filter((s) => s.structureKind === "tower"),
      ...MAP_CAMPS,
    ];
    const bad: string[] = [];
    for (const a of places) {
      expect(isNavWalkable(a.x, a.y), at(a)).toBe(true);
      for (const b of places) {
        if (a === b) continue;
        let from: Vec2Like = a;
        const path = findNavPath(a, b);
        for (const p of path) {
          if (!isNavWalkable(p.x, p.y) || !clearNavLine(from.x, from.y, p.x, p.y)) bad.push(`${at(a)}->${at(b)} at ${at(p)}`);
          from = p;
        }
        if (gap(from, b) > 1e-9) bad.push(`${at(a)}->${at(b)} ends at ${at(from)}`);
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it("crosses the painted passage between the camp rocks and the mid ruin", () => {
    const a = { x: 33.5, y: 20.75 };
    const path = findNavPath(a, { x: 37, y: 20.75 });
    expect(path.length).toBeGreaterThan(0);
    const length = path.reduce((n, p, i) => n + gap(i ? path[i - 1]! : a, p), 0);
    expect(length).toBeLessThanOrEqual(6);
  });

  it("mirrors the three lanes onto themselves", () => {
    for (const lane of ["top", "mid", "bot"] as const) {
      for (let s = 0; s <= 1; s += 0.01) {
        const a = mirrorPoint(lanePoint(lane, s));
        expect(gap(a, lanePoint(lane, 1 - s)), `${lane} ${s.toFixed(2)}`).toBeLessThan(1e-6);
      }
    }
  });
});

/** A match where only blue:mid (the watcher) and red:mid (the watched) can see or be seen. */
function duel(watcher: Vec2Like, watched: Vec2Like): MobaState {
  const state = createInitialState(defaultMobaConfig(1));
  for (const s of state.structures) s.alive = false;
  for (const c of state.champions) c.alive = c.id === "blue:mid" || c.id === "red:mid";
  Object.assign(state.champions.find((c) => c.id === "blue:mid")!, watcher);
  Object.assign(state.champions.find((c) => c.id === "red:mid")!, watched);
  return state;
}

const enemy = (state: MobaState) => state.champions.find((c) => c.id === "red:mid")!;
const sees = (state: MobaState): boolean => isChampionVisibleTo(state, "blue", enemy(state));

describe("sight", () => {
  it("is stopped by a wall between two units", () => {
    const open = walkablePoints(1).filter((p) => !brushAt(p.x, p.y));
    let pair: [Vec2Like, Vec2Like] | undefined;
    for (const a of open) {
      const b = open.find((q) => gap(a, q) > 3 && gap(a, q) < 5 && !hasLineOfSight(a.x, a.y, q.x, q.y));
      if (b) { pair = [a, b]; break; }
    }
    expect(pair).toBeDefined();
    const [a, b] = pair!;
    const state = duel(a, b);
    expect(sees(state)).toBe(false);
    expect(isPointVisible(state, "blue", b.x, b.y)).toBe(false);
    expect(pointVisible(visionSources(state, "blue"), b.x, b.y)).toBe(false);
  });

  it("stops structure sight at walls too", () => {
    const state = createInitialState(defaultMobaConfig(1));
    for (const c of state.champions) c.alive = false;
    const towers = state.structures.filter((s) => s.team === "blue" && s.structureKind === "tower");
    let hidden: Vec2Like | undefined;
    for (const tower of towers) {
      state.structures = [tower];
      hidden = walkablePoints(0.5).find(
        (p) => gap(p, tower) < state.rules.structureVision - 0.5 && !brushAt(p.x, p.y) && !hasLineOfSight(tower.x, tower.y, p.x, p.y),
      );
      if (hidden) break;
    }
    expect(hidden).toBeDefined();
    expect(isPointVisible(state, "blue", hidden!.x, hidden!.y)).toBe(false);
  });

  // Two spots far apart inside one brush, and one outside it with a clear view in.
  const brush = MAP_SOURCE.brush[0]!;
  const centre = {
    x: brush.points.reduce((n, p) => n + p.x, 0) / brush.points.length,
    y: brush.points.reduce((n, p) => n + p.y, 0) / brush.points.length,
  };
  const inset = (p: Vec2Like): Vec2Like => ({ x: centre.x + (p.x - centre.x) * 0.9, y: centre.y + (p.y - centre.y) * 0.9 });
  const tips = brush.points
    .map((p, i) => [inset(p), inset(brush.points[(i + brush.points.length / 2) % brush.points.length]!)] as const)
    .sort((a, b) => gap(b[0], b[1]) - gap(a[0], a[1]));
  const [hider, friend] = tips[0]!;
  const outside = walkablePoints(0.5).find(
    (p) => !brushAt(p.x, p.y) && gap(p, hider) > 3 && gap(p, hider) < 6 && hasLineOfSight(p.x, p.y, hider.x, hider.y),
  )!;

  it("hides a unit in brush from an enemy outside it", () => {
    const state = duel(outside, hider);
    expect(sees(state)).toBe(false);
    // Ground just outside the brush is still lit.
    expect(isPointVisible(state, "blue", outside.x, outside.y)).toBe(true);
    const frame: MobaFrame = {
      ...runMoba(defaultMobaConfig(1), { untilTick: 0 }).frames[0]!,
      champions: [],
      minions: [],
      structures: [],
      wards: [{ id: "w", team: "blue", kind: "stealth", x: outside.x, y: outside.y } as NonNullable<MobaFrame["wards"]>[number]],
    };
    expect(isFramePointVisible(frame, "blue", hider.x, hider.y)).toBe(false);
  });

  it("reveals it to an enemy within 1.5 units", () => {
    const near = walkablePoints(0.25).find(
      (p) => !brushAt(p.x, p.y) && gap(p, hider) <= 1.5 && hasLineOfSight(p.x, p.y, hider.x, hider.y),
    )!;
    expect(sees(duel(near, hider))).toBe(true);
  });

  it("reveals it to an enemy in the same brush", () => {
    expect(gap(friend, hider)).toBeGreaterThan(1.5);
    expect(sees(duel(friend, hider))).toBe(true);
  });

  it("reveals it to a ward in the same brush", () => {
    const state = duel(outside, hider);
    state.wards.push({
      id: "w1", team: "blue", kind: "stealth", ownerId: "blue:mid", champion: "x",
      x: friend.x, y: friend.y, hp: 3, maxHp: 3, alive: true, placedAt: 0, expiresAt: 99,
    });
    expect(sees(state)).toBe(true);
  });
});

/** Walkable spots with a wall just to one side and open ground beyond it. */
function wallSpots(): Array<{ back: Vec2Like; near: Vec2Like; far: Vec2Like }> {
  const spots: Array<{ back: Vec2Like; near: Vec2Like; far: Vec2Like }> = [];
  for (const near of walkablePoints(1.5)) {
    for (const [dx, dy] of COMPASS) {
      const step = (d: number): Vec2Like => ({ x: near.x + dx * d, y: near.y + dy * d });
      if (isNavWalkable(step(0.75).x, step(0.75).y) || !isNavWalkable(step(3).x, step(3).y)) continue;
      if (!isNavWalkable(step(-1).x, step(-1).y) || !clearNavLine(near.x, near.y, step(-1).x, step(-1).y)) continue;
      if (spots.every((s) => gap(s.near, near) > 8)) spots.push({ back: step(-1), near, far: step(3) });
    }
  }
  return spots.slice(0, 12);
}

describe("displacement", () => {
  it("never carries a caster or target into or through a wall", () => {
    const spots = wallSpots();
    expect(spots.length).toBeGreaterThanOrEqual(6);
    const skills = CHAMPION_IDS.flatMap((champ) =>
      (["Q", "W", "R"] as const)
        .filter((skill) => {
          const ab = KITS[champ]![skill]!;
          return ab.shape === "self_dash" || ab.shape === "streak" || !!ab.pull || !!ab.knockback;
        })
        .map((skill) => ({ champ, skill })),
    );
    expect(skills.length).toBeGreaterThan(10);
    const base = createInitialState(defaultMobaConfig(1));
    const bad: string[] = [];
    let moved = 0;
    for (const { champ, skill } of skills) {
      for (const spot of spots) {
        // Towards the wall from beside it, across it, and pushing the target into it.
        for (const [casterAt, targetAt] of [[spot.near, spot.far], [spot.far, spot.near], [spot.back, spot.near]] as const) {
          const state = structuredClone(base);
          state.structures = [];
          state.minions = [];
          state.t = 1;
          const caster = state.champions[0]!;
          const target = state.champions[5]!;
          Object.assign(caster, { champ, level: 5, stats: statsFor(champ, 5, []), ...casterAt });
          Object.assign(target, { hp: 100000, maxHp: 100000, ...targetAt });
          state.champions = [caster, target];
          castAbility(state, caster, skill, target.id, hooks);
          // Dashes, pulls and knocks happen at release and on impact.
          while (state.pendingCasts.length > 0 || state.projectiles.length > 0) {
            state.tick += 1;
            state.t = 1 + state.tick / 10;
            stepCombat(state, hooks);
          }
          for (const [unit, from] of [[caster, casterAt], [target, targetAt]] as const) {
            if (gap(unit, from) > 0.01) moved += 1;
            if (!isNavWalkable(unit.x, unit.y) || !clearNavLine(from.x, from.y, unit.x, unit.y)) {
              bad.push(`${champ} ${skill} ${at(from)}->${at(unit)}`);
            }
          }
        }
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
    expect(moved).toBeGreaterThan(skills.length);
  });
});

describe("layout in play", () => {
  it("places every ward on walkable ground", () => {
    const state = createInitialState(defaultMobaConfig(1));
    const owner = state.champions[0]!;
    owner.wardCharges = 1;
    const ward = placeWard(state, owner, "stealth", hooks, { x: 2, y: 30 })!;
    expect(isNavWalkable(ward.x, ward.y), at(ward)).toBe(true);
  });

  it("keeps every living champion, minion and ward off blocked cells for three whole matches", () => {
    const bad: string[] = [];
    let samples = 0;
    for (const seed of [1, 2, 3]) {
      for (const frame of runMoba(defaultMobaConfig(seed)).renderFrames) {
        const units = [...frame.champions.filter((c) => c.alive), ...frame.minions, ...(frame.wards ?? [])];
        for (const u of units) {
          samples += 1;
          if (!isNavWalkable(u.x, u.y)) bad.push(`seed ${seed} tick ${frame.tick} ${u.id} ${at(u)}`);
        }
      }
    }
    expect(samples).toBeGreaterThan(100_000);
    expect(bad.slice(0, 5)).toEqual([]);
  }, 60_000);
});
