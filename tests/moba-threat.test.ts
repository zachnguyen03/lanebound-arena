import { describe, expect, it, vi } from "vitest";
import { moveHero, towerThreatAt } from "../sim/moba/ai/micro/movement.js";
import { updateSightings } from "../sim/moba/ai/perception.js";
import { missingEnemies, retreatRoute, threatAt, threatGrid } from "../sim/moba/ai/threat.js";
import { FOUNTAIN, structurePositions } from "../sim/moba/map.js";
import { isWalkable } from "../sim/moba/map/grid.js";
import { createInitialState, defaultMobaConfig } from "../sim/moba/simulate.js";
import type { MobaChampion, MobaMinion, MobaState, MobaTeam } from "../sim/moba/types.js";

type P = { x: number; y: number };

const mirror = (p: P): P => ({ x: p.y, y: p.x });
const other = (team: MobaTeam): MobaTeam => (team === "blue" ? "red" : "blue");
const d = (a: P, b: P): number => Math.hypot(a.x - b.x, a.y - b.y);

function champ(state: MobaState, id: string): MobaChampion {
  return state.champions.find((c) => c.id === id)!;
}

function place(c: MobaChampion, p: P): MobaChampion {
  c.x = p.x;
  c.y = p.y;
  return c;
}

/** Everyone at home, out of each other's sight, and no structure standing unless asked for. */
function fresh(standing: (id: string) => boolean = () => false): MobaState {
  const state = createInitialState(defaultMobaConfig(7));
  state.tick = 100;
  state.t = 10;
  for (const c of state.champions) place(c, FOUNTAIN[c.team]);
  for (const s of state.structures) s.alive = standing(s.id);
  return state;
}

/** Let the other team see `target` where it stands, then walk the scout home. */
function glimpse(state: MobaState, target: MobaChampion): void {
  const scout = champ(state, `${other(target.team)}:support`);
  const home = { x: scout.x, y: scout.y, alive: scout.alive };
  Object.assign(scout, { x: target.x, y: target.y, alive: true });
  updateSightings(state);
  Object.assign(scout, home);
  expect(state.sightings[scout.team][target.id]).toMatchObject({ x: target.x, y: target.y, tick: state.tick });
}

function later(state: MobaState, ticks: number): void {
  state.tick += ticks;
  state.t = state.tick / 10;
}

function minion(team: MobaTeam, p: P): MobaMinion {
  return {
    kind: "minion", id: `${team}:m1`, team, lane: "mid", minionKind: "melee", wave: 1, s: 0.5, off: 0, x: p.x, y: p.y,
    hp: 100, maxHp: 100, atk: 5, range: 1, speed: 1, attackCd: 0, targetId: null, alive: true, goldValue: 0, xpValue: 0,
  };
}

/** Open ground in the blue base; its mirror is open ground in the red base. */
const BASE: P = { x: 12, y: 52 };

describe("threatAt", () => {
  it("is higher next to a known enemy than 10 units away and falls with the sighting's age", () => {
    const state = fresh();
    glimpse(state, place(champ(state, "red:top"), BASE));
    const near = threatAt(state, "blue", BASE.x, BASE.y + 1);
    expect(near).toBeGreaterThan(0.6);
    expect(threatAt(state, "blue", BASE.x + 10, BASE.y)).toBeLessThan(0.3);
    later(state, 40);
    const old = threatAt(state, "blue", BASE.x, BASE.y + 1);
    expect(old).toBeLessThan(near);
    expect(old).toBeGreaterThan(0);
    later(state, 50);
    expect(threatAt(state, "blue", BASE.x, BASE.y + 1)).toBe(0);
    expect(missingEnemies(state, "blue")).toBe(5);
  });

  it("counts never-seen enemies for nothing by place, but counts them as missing", () => {
    const state = fresh();
    place(champ(state, "red:top"), BASE);
    expect(threatAt(state, "blue", BASE.x, BASE.y)).toBe(0);
    expect(missingEnemies(state, "blue")).toBe(5);
    glimpse(state, champ(state, "red:top"));
    expect(missingEnemies(state, "blue")).toBe(4);
    champ(state, "red:mid").alive = false;
    expect(missingEnemies(state, "blue")).toBe(3);
  });

  it("does not change when an unseen enemy moves, heals or levels", () => {
    const state = fresh();
    const red = place(champ(state, "red:top"), BASE);
    red.hp = red.maxHp * 0.5;
    glimpse(state, red);
    const points = [BASE, { x: 18, y: 52 }, { x: 30, y: 58 }];
    const before = points.map((p) => threatAt(state, "blue", p.x, p.y));
    place(red, { x: 30, y: 58 });
    red.hp = red.maxHp;
    red.level = 10;
    red.items = ["edge", "edge"];
    expect(points.map((p) => threatAt(state, "blue", p.x, p.y))).toEqual(before);
  });

  it("weighs what the enemy can do: health, level, range and crowd control", () => {
    const at = (id: string, edit: (c: MobaChampion) => void, p: P = BASE): number => {
      const state = fresh();
      const red = place(champ(state, id), BASE);
      edit(red);
      glimpse(state, red);
      return threatAt(state, "blue", p.x, p.y);
    };
    const same = (): void => {};
    expect(at("red:top", (c) => (c.hp = c.maxHp * 0.3))).toBeLessThan(at("red:top", same));
    expect(at("red:top", (c) => (c.level = 4))).toBeGreaterThan(at("red:top", same));
    const far = { x: BASE.x + 8, y: BASE.y };
    expect(at("red:adc", same, far)).toBeGreaterThan(at("red:top", same, far));
    // mott's only hard crowd control is the ultimate, from level 5: that step is bigger than a level alone.
    const level = (n: number) => at("red:jungle", (c) => (c.level = n));
    expect(level(5) - level(4)).toBeGreaterThan(level(4) - level(3) + 0.05);
  });

  it("is lower where allies stand near", () => {
    const state = fresh();
    glimpse(state, place(champ(state, "red:top"), BASE));
    const alone = threatAt(state, "blue", BASE.x, BASE.y + 2);
    place(champ(state, "blue:top"), { x: BASE.x, y: BASE.y + 3 });
    expect(threatAt(state, "blue", BASE.x, BASE.y + 2)).toBeLessThan(alone);
  });

  it("adds uncovered enemy towers and the enemy fountain", () => {
    const state = fresh((id) => id === "red:mid:outer");
    const tower = structurePositions().find((s) => s.id === "red:mid:outer")!;
    expect(threatAt(state, "blue", tower.x - 3, tower.y)).toBeGreaterThan(0.6);
    expect(threatAt(state, "red", tower.x - 3, tower.y)).toBe(0);
    state.minions.push(minion("blue", { x: tower.x - 1, y: tower.y }));
    expect(threatAt(state, "blue", tower.x - 3, tower.y)).toBe(0);
    expect(threatAt(state, "blue", FOUNTAIN.red.x, FOUNTAIN.red.y)).toBe(1);
    expect(threatAt(state, "red", FOUNTAIN.red.x, FOUNTAIN.red.y)).toBe(0);
  });

  it("is mirrored, ignores array order and leaves the state alone", () => {
    const build = (team: MobaTeam): MobaState => {
      const state = fresh();
      const m = (p: P) => (team === "blue" ? p : mirror(p));
      glimpse(state, place(champ(state, `${other(team)}:top`), m(BASE)));
      glimpse(state, place(champ(state, `${other(team)}:adc`), m({ x: 16, y: 50 })));
      place(champ(state, `${team}:mid`), m({ x: 13, y: 55 }));
      return state;
    };
    const blue = build("blue");
    const red = build("red");
    const snapshot = JSON.stringify(blue);
    for (const p of [{ x: 13, y: 53 }, { x: 17, y: 49 }, { x: 8, y: 56 }]) {
      const m = mirror(p);
      expect(threatAt(red, "red", m.x, m.y)).toBeCloseTo(threatAt(blue, "blue", p.x, p.y), 9);
    }
    expect(JSON.stringify(blue)).toBe(snapshot);
    const shuffled = build("blue");
    shuffled.champions.reverse();
    expect(threatAt(shuffled, "blue", 13, 53)).toBe(threatAt(blue, "blue", 13, 53));
  });
});

describe("threatGrid", () => {
  it("is threatAt at each cell and is built once per tick and team", () => {
    const state = fresh();
    glimpse(state, place(champ(state, "red:top"), BASE));
    const grid = threatGrid(state, "blue");
    expect(grid.cell).toBeGreaterThanOrEqual(1);
    expect(grid.cell).toBeLessThanOrEqual(2);
    const at = (p: P) => grid.values[Math.floor(p.y / grid.cell) * grid.size + Math.floor(p.x / grid.cell)]!;
    const centre = { x: 13, y: 53 };
    expect(at(centre)).toBeCloseTo(threatAt(state, "blue", centre.x, centre.y), 9);
    expect(at(centre)).toBeGreaterThan(0);
    champ(state, "red:top").alive = false;
    expect(at(centre)).toBeGreaterThan(0);
    expect(threatGrid(state, "blue")).toBe(grid);
    expect(threatGrid(state, "red")).not.toBe(grid);
    later(state, 1);
    expect(threatGrid(state, "blue").values).not.toEqual(grid.values);
  });
});

/** Length of the way from `from` along `route`, and the closest it passes to `to`. */
function walk(from: P, route: readonly P[], to: P): { length: number; closest: number } {
  let length = 0;
  let closest = Infinity;
  let a = from;
  for (const b of route) {
    const n = Math.max(1, Math.ceil(d(a, b) / 0.25));
    for (let i = 0; i <= n; i++) {
      closest = Math.min(closest, d({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }, to));
    }
    length += d(a, b);
    a = b;
  }
  return { length, closest };
}

/** A blue champion fleeing across the open base, with a sighted enemy on the straight way home. */
function fleeing(team: MobaTeam = "blue", enemyAt: P = { x: 11, y: 53.5 }) {
  const state = fresh();
  const m = (p: P) => (team === "blue" ? p : mirror(p));
  const c = place(champ(state, `${team}:mid`), m({ x: 17, y: 48 }));
  c.retreating = true;
  for (const ally of state.champions) if (ally.team === team && ally !== c) ally.alive = false;
  const enemy = place(champ(state, `${other(team)}:jungle`), m(enemyAt));
  glimpse(state, enemy);
  return { state, c, enemy };
}

describe("retreatRoute", () => {
  it("goes round a dangerous place when the way round is short enough", () => {
    const { state, c, enemy } = fleeing();
    const route = retreatRoute(state, c);
    expect(route.at(-1)).toEqual(FOUNTAIN.blue);
    const way = walk(c, route, enemy);
    expect(way.closest).toBeGreaterThan(3.5);
    expect(way.length).toBeLessThanOrEqual(1.4 * d(c, FOUNTAIN.blue));
  });

  it("takes the short way when going round is far too long", () => {
    // The bottom lane is a band about 3 units wide: the only other way home is across the map.
    const state = fresh();
    const c = place(champ(state, "blue:mid"), { x: 30, y: 58 });
    for (const ally of state.champions) if (ally.team === "blue" && ally !== c) ally.alive = false;
    const enemy = place(champ(state, "red:jungle"), { x: 21, y: 58 });
    glimpse(state, enemy);
    expect(threatAt(state, "blue", 21, 58)).toBeGreaterThan(0.6);
    const way = walk(c, retreatRoute(state, c), enemy);
    expect(way.closest).toBeLessThan(3);
    expect(way.length).toBeLessThan(1.4 * d(c, FOUNTAIN.blue));
  });

  it("still goes round what it can when some danger on the way is not worth going round", () => {
    // One enemy on the narrow bottom lane, where there is no short way past, and one in the open base beyond it.
    const state = fresh();
    const c = place(champ(state, "blue:mid"), { x: 30, y: 58 });
    for (const ally of state.champions) if (ally.team === "blue" && ally !== c) ally.alive = false;
    const lane = place(champ(state, "red:top"), { x: 23, y: 58 });
    glimpse(state, lane);
    const base = place(champ(state, "red:jungle"), { x: 11, y: 57 });
    glimpse(state, base);
    const route = retreatRoute(state, c);
    expect(walk(c, route, lane).closest).toBeLessThan(3);
    expect(walk(c, route, base).closest).toBeGreaterThan(3.5);
  });

  it("does not count the fleeing champion as its own cover", () => {
    const { state, c, enemy } = fleeing("blue", { x: 13.5, y: 51 });
    expect(walk(c, retreatRoute(state, c), enemy).closest).toBeGreaterThan(3.5);
  });

  it("shelters in front of its own tower, on the home side", () => {
    const state = fresh((id) => id === "blue:mid:outer");
    const tower = structurePositions().find((s) => s.id === "blue:mid:outer")!;
    const c = place(champ(state, "blue:mid"), { x: tower.x + 4, y: tower.y - 4 });
    for (const ally of state.champions) if (ally.team === "blue" && ally !== c) ally.alive = false;
    const shelter = retreatRoute(state, c).at(-1)!;
    expect(d(shelter, tower)).toBeLessThan(3);
    expect(d(shelter, FOUNTAIN.blue)).toBeLessThan(d(tower, FOUNTAIN.blue));
  });

  it("picks between two allies at the same distance by id, not array order", () => {
    const build = () => {
      const { state, c } = fleeing("blue", { x: 40, y: 6 });
      for (const [role, p] of [["top", { x: 13, y: 48 }], ["adc", { x: 17, y: 52 }]] as const) {
        const ally = place(champ(state, `blue:${role}`), p);
        ally.alive = true;
      }
      return { state, c };
    };
    const one = build();
    const two = build();
    two.state.champions.reverse();
    expect(retreatRoute(two.state, two.c)).toEqual(retreatRoute(one.state, one.c));
  });

  it("goes to the nearest safe haven: an ally, not one beside an enemy or itself fleeing", () => {
    const { state, c } = fleeing("blue", { x: 8, y: 48 });
    const ally = place(champ(state, "blue:top"), { x: 16, y: 56 });
    ally.alive = true;
    expect(retreatRoute(state, c).at(-1)).toEqual({ x: ally.x, y: ally.y });
    ally.retreating = true;
    expect(retreatRoute(state, c).at(-1)).toEqual(FOUNTAIN.blue);
    ally.retreating = false;
    place(ally, { x: 9, y: 49 });
    expect(retreatRoute(state, c).at(-1)).toEqual(FOUNTAIN.blue);
  });

  it("keeps the side it took unless the danger on it rises clearly", () => {
    const { state, c, enemy } = fleeing("blue", { x: 11, y: 53.5 });
    // A route round one side of the enemy, then the enemy shifts a little: keep it.
    const route = retreatRoute(state, c);
    const snapshot = JSON.stringify(route);
    later(state, 5);
    glimpse(state, place(enemy, { x: 11.4, y: 53.9 }));
    expect(retreatRoute(state, c, route)).toEqual(route);
    expect(JSON.stringify(route)).toBe(snapshot);
    // The enemy walks onto it: take the other way, at the next half second.
    later(state, 4);
    const on = route[0]!;
    glimpse(state, place(enemy, { x: (on.x + FOUNTAIN.blue.x) / 2, y: (on.y + FOUNTAIN.blue.y) / 2 }));
    expect(retreatRoute(state, c, route)).toEqual(route);
    later(state, 1);
    glimpse(state, enemy);
    const next = retreatRoute(state, c, route);
    expect(next).not.toEqual(route);
    expect(walk(c, next, enemy).closest).toBeGreaterThan(walk(c, route, enemy).closest);
  });

  it("drops waypoints it has reached and replans once the whole route is done", () => {
    const { state, c } = fleeing();
    const route = retreatRoute(state, c);
    expect(route.length).toBeGreaterThan(1);
    place(c, { x: route[0]!.x + 0.3, y: route[0]!.y });
    expect(retreatRoute(state, c, route)).toEqual(route.slice(1));
    place(c, { x: FOUNTAIN.blue.x + 0.2, y: FOUNTAIN.blue.y });
    later(state, 5);
    expect(retreatRoute(state, c, [{ ...FOUNTAIN.blue }])).toEqual([FOUNTAIN.blue]);
  });

  it("mirrors, ignores array order and leaves the state alone", () => {
    const blue = fleeing("blue");
    const red = fleeing("red");
    const snapshot = JSON.stringify(blue.state);
    const route = retreatRoute(blue.state, blue.c);
    const image = retreatRoute(red.state, red.c);
    expect(image.length).toBe(route.length);
    route.forEach((p, i) => {
      expect(image[i]!.x).toBeCloseTo(p.y, 6);
      expect(image[i]!.y).toBeCloseTo(p.x, 6);
    });
    expect(JSON.stringify(blue.state)).toBe(snapshot);
    const shuffled = fleeing("blue");
    shuffled.state.champions.reverse();
    expect(retreatRoute(shuffled.state, shuffled.c)).toEqual(route);
  });

  it("breaks a tie between two equal ways as the mirrored map does", async () => {
    // The walls are not exactly mirrored, so take them away: an enemy dead on the line leaves two equal ways round.
    vi.resetModules();
    vi.doMock("../sim/moba/map/grid.js", async (original) => ({
      ...(await original<object>()),
      isWalkable: () => true,
      nearestWalkable: (x: number, y: number) => ({ x, y }),
      slideMove: (_from: P, to: P) => ({ x: to.x, y: to.y }),
      hasLineOfSight: () => true,
      brushAt: () => null,
    }));
    const open = await import("../sim/moba/ai/threat.js");
    const route = (team: MobaTeam): P[] => {
      const state = fresh();
      const m = (p: P) => (team === "blue" ? p : mirror(p));
      // Along the diagonal, so the two ways round swap order under the mirror.
      const c = place(champ(state, `${team}:mid`), m({ x: 16.8, y: 16.8 }));
      for (const x of state.champions) if (x.team === team) x.alive = x === c;
      place(champ(state, `${team}:top`), m({ x: 32.8, y: 32.8 })).alive = true;
      const enemy = place(champ(state, `${other(team)}:jungle`), m({ x: 24.8, y: 24.8 }));
      state.sightings[team][enemy.id] = {
        tick: state.tick, x: enemy.x, y: enemy.y, hp: enemy.hp, maxHp: enemy.maxHp, level: 1, alive: true, items: [],
      };
      return open.retreatRoute(state, c);
    };
    const blue = route("blue");
    expect(blue.length).toBeGreaterThan(1);
    expect(route("red")).toEqual(blue.map(mirror));
    vi.doUnmock("../sim/moba/map/grid.js");
    vi.resetModules();
  });

  // In the blue pocket every way home crosses a tower range, which moveHero will not walk into: it waits at the
  // edge. The mirrored terrain is not exact, and red has a way round.
  it.each([
    ["blue", { x: 37.2, y: 16.3 }, 3],
    ["red", { x: 16.3, y: 37.2 }, 20],
  ] as const)("walks %s out of the pocket between two tower ranges without shuffling", (team, start, far) => {
    const state = createInitialState(defaultMobaConfig(7));
    state.tick = 100;
    state.t = 10;
    for (const x of state.champions) place(x, FOUNTAIN[x.team]);
    const c = place(champ(state, `${team}:mid`), start);
    c.retreating = true;
    expect(isWalkable(c.x, c.y)).toBe(true);
    let route: P[] = [];
    let last: P | null = null;
    let turns = 0;
    let moved = 0;
    for (let i = 0; i < 100; i++) {
      later(state, 1);
      updateSightings(state);
      route = retreatRoute(state, c, route);
      const before = { x: c.x, y: c.y };
      moveHero(state, c, route[0]!.x, route[0]!.y);
      const step = { x: c.x - before.x, y: c.y - before.y };
      if (Math.hypot(step.x, step.y) < 0.02) continue;
      moved += Math.hypot(step.x, step.y);
      if (last && step.x * last.x + step.y * last.y < 0) turns++;
      last = step;
    }
    expect(turns).toBeLessThanOrEqual(1);
    expect(moved).toBeGreaterThan(far);
    expect(towerThreatAt(state, team, c.x, c.y).unsafe).toBe(false);
  });
});
