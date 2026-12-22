import { describe, expect, it, vi } from "vitest";
import { moveHero, towerThreatAt } from "../sim/moba/ai/micro/movement.js";
import { updateSightings } from "../sim/moba/ai/perception.js";
import { missingEnemies, retreatRoute, threatAt, threatGrid, type Waypoint } from "../sim/moba/ai/threat.js";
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

  it("never goes past lethal", () => {
    const state = fresh();
    for (const role of ["top", "jungle", "mid"] as const) glimpse(state, place(champ(state, `red:${role}`), BASE));
    expect(threatAt(state, "blue", BASE.x, BASE.y)).toBe(1);
  });

  it("is lower where allies stand near", () => {
    const state = fresh();
    glimpse(state, place(champ(state, "red:top"), BASE));
    const alone = threatAt(state, "blue", BASE.x, BASE.y + 2);
    const ally = place(champ(state, "blue:top"), { x: BASE.x, y: BASE.y + 3 });
    ally.alive = false;
    expect(threatAt(state, "blue", BASE.x, BASE.y + 2)).toBe(alone);
    ally.alive = true;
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
    later(state, 8);
    glimpse(state, place(enemy, { x: 11.4, y: 53.9 }));
    expect(retreatRoute(state, c, route)).toEqual(route);
    expect(JSON.stringify(route)).toBe(snapshot);
    // The enemy walks onto it: take the other way, at the champion's next half second.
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

  it("keeps a route that a fresh one would only slightly better", () => {
    // One enemy on the bottom lane, which cannot be passed round: the kept route dawdles a little in its reach.
    const state = fresh();
    const c = place(champ(state, "blue:mid"), { x: 30, y: 58 });
    for (const ally of state.champions) if (ally.team === "blue" && ally !== c) ally.alive = false;
    glimpse(state, place(champ(state, "red:jungle"), { x: 21, y: 58 }));
    later(state, 3);
    updateSightings(state);
    const fresh_ = retreatRoute(state, c);
    const dawdle = [{ x: 23, y: 59 }, { x: 22, y: 57.6 }, { x: 21, y: 59 }, ...fresh_.filter((p) => p.x < 20)];
    for (const p of dawdle) expect(isWalkable(p.x, p.y)).toBe(true);
    expect(walk(c, dawdle, c).length - walk(c, fresh_, c).length).toBeGreaterThan(1.2);
    expect(retreatRoute(state, c, dawdle)).toEqual(dawdle);
  });

  it("spreads the looking again of fleeing champions over the ticks", () => {
    const looksAt = (team: MobaTeam, role: "top" | "mid"): number => {
      const state = fresh();
      const c = place(champ(state, `${team}:${role}`), BASE);
      for (let i = 0; i < 5; i++) {
        later(state, 1);
        // Straight into the enemy fountain: dropped as soon as it is looked at.
        const bad = [{ ...FOUNTAIN[other(team)] }];
        if (retreatRoute(state, c, bad)[0]!.x !== bad[0]!.x) return state.tick;
      }
      return -1;
    };
    expect(looksAt("blue", "top")).not.toBe(looksAt("blue", "mid"));
    expect(looksAt("red", "mid")).toBe(looksAt("blue", "mid"));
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

  /** Every tower standing; `enemies` in sight of the other team where they stand. */
  function flight(team: MobaTeam, start: P, enemies: readonly P[]) {
    const state = createInitialState(defaultMobaConfig(7));
    state.tick = 100;
    state.t = 10;
    for (const x of state.champions) place(x, FOUNTAIN[x.team]);
    const c = place(champ(state, `${team}:mid`), start);
    c.retreating = true;
    const seen = enemies.map((p, i) => place(champ(state, `${other(team)}:${["top", "jungle", "mid"][i]!}`), p));
    const see = (): void => {
      for (const e of seen) {
        state.sightings[team][e.id] = { tick: state.tick, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, level: 1, alive: true, items: [] };
      }
    };
    see();
    return { state, c, see };
  }

  /** Which legs of the way from `from` pass through a range moveHero will not walk into. */
  function crossed(state: MobaState, team: MobaTeam, from: P, route: readonly P[]): boolean[] {
    let a = from;
    return route.map((b) => {
      const n = Math.ceil(d(a, b) / 0.05) + 1;
      let inside = false;
      for (let i = 0; i <= n; i++) {
        inside ||= towerThreatAt(state, team, a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n).unsafe;
      }
      a = b;
      return inside;
    });
  }

  /** Follow the route for `ticks`, walking a leg marked `underTower` straight through, as the caller will. */
  function follow(state: MobaState, c: MobaChampion, see: () => void, ticks: number) {
    let route: Waypoint[] = [];
    let last: P | null = null;
    let turns = 0;
    let moved = 0;
    for (let i = 0; i < ticks; i++) {
      later(state, 1);
      see();
      route = retreatRoute(state, c, route);
      const before = { x: c.x, y: c.y };
      const to = route[0]!;
      if (to.underTower) {
        const u = Math.min(1, (c.stats.ms * 0.1) / (d(c, to) || 1));
        place(c, { x: c.x + (to.x - c.x) * u, y: c.y + (to.y - c.y) * u });
      } else moveHero(state, c, to.x, to.y);
      const step = { x: c.x - before.x, y: c.y - before.y };
      if (Math.hypot(step.x, step.y) < 0.02) continue;
      moved += Math.hypot(step.x, step.y);
      if (last && step.x * last.x + step.y * last.y < 0) turns++;
      last = step;
    }
    return { turns, moved };
  }

  /** The same flight with the other team's structures gone: the way it would take if ranges did not count. */
  function unguarded(team: MobaTeam, start: P): number {
    const { state, c } = flight(team, start, []);
    for (const s2 of state.structures) if (s2.team !== team) s2.alive = false;
    return walk(c, retreatRoute(state, c), c).length;
  }

  it.each([
    ["red", { x: 23, y: 30.5 }],
    ["blue", { x: 18.5, y: 14 }],
  ] as const)("never enters a tower range when %s has a way round, however long", (team, start) => {
    const { state, c, see } = flight(team, start, []);
    const route = retreatRoute(state, c);
    expect(crossed(state, team, c, route)).toEqual(route.map(() => false));
    expect(route.some((p) => p.underTower)).toBe(false);
    expect(walk(c, route, c).length).toBeGreaterThan(1.4 * unguarded(team, start));
    const { turns, moved } = follow(state, c, see, 100);
    expect(turns).toBeLessThanOrEqual(1);
    expect(moved).toBeGreaterThan(20);
  });

  // In the blue pocket, and deep behind the enemy's towers, every way home crosses a range.
  it.each([
    ["blue", { x: 37.2, y: 16.3 }, []],
    ["red", { x: 10.7, y: 46.6 }, [{ x: 12.7, y: 53.3 }]],
    ["red", { x: 8.5, y: 55.8 }, [{ x: 3.5, y: 46.3 }, { x: 3.9, y: 52.5 }, { x: 3.5, y: 56.1 }]],
  ] as const)("marks the legs that cross a range when no way goes round: %s from %o", (team, start, enemies) => {
    const { state, c, see } = flight(team, start, enemies);
    const route = retreatRoute(state, c);
    const crossing = crossed(state, team, c, route);
    expect(crossing).toContain(true);
    expect(route.map((p) => p.underTower === true)).toEqual(crossing);
    const { turns, moved } = follow(state, c, see, 200);
    expect(turns).toBeLessThanOrEqual(4);
    expect(moved).toBeGreaterThan(20);
  });

  it("leaves a range it starts in and crosses nothing after that", () => {
    const { state, c, see } = flight("red", { x: 16.3, y: 37.2 }, []);
    const route = retreatRoute(state, c);
    expect(route[0]!.underTower).toBe(true);
    expect(route.slice(1).some((p) => p.underTower)).toBe(false);
    const { turns, moved } = follow(state, c, see, 100);
    expect(turns).toBeLessThanOrEqual(1);
    expect(moved).toBeGreaterThan(20);
  });

  // Cutting this corner to the next waypoint would clip a range by less than the danger samples see.
  it("does not smooth a way round into a range", () => {
    const { state, c } = flight("red", { x: 16, y: 36 }, []);
    const route = retreatRoute(state, c);
    expect(crossed(state, "red", c, route)).toEqual(route.map(() => false));
  });

  it("drops a kept route that dips into a range, however shallow, when a way round is there", () => {
    const state = fresh((id) => id === "red:mid:outer");
    const tower = structurePositions().find((s) => s.id === "red:mid:outer")!;
    const c = place(champ(state, "blue:mid"), { x: tower.x, y: tower.y - 9.5 });
    expect(isWalkable(c.x, c.y)).toBe(true);
    state.tick = 103;
    // Into the range and straight back, then the way it should have taken.
    const dip = [{ x: tower.x, y: tower.y - state.rules.towerRange + 0.2 }, { x: c.x, y: c.y }, ...retreatRoute(state, c)];
    expect(crossed(state, "blue", c, dip)).toContain(true);
    const after = retreatRoute(state, c, dip);
    expect(crossed(state, "blue", c, after)).toEqual(after.map(() => false));
  });

  it("takes the way round again as soon as a range is uncovered across the kept route", () => {
    const { state, c, see } = flight("red", { x: 23, y: 30.5 }, []);
    state.minions = state.structures.filter((t) => t.team === "blue").map((t, i) => ({ ...minion("red", { x: t.x + 1, y: t.y }), id: `red:m${i}` }));
    const covered = retreatRoute(state, c);
    state.minions = [];
    expect(crossed(state, "red", c, covered)).toContain(true);
    later(state, 1);
    while ((state.tick + 2) % 5 !== 0) later(state, 1);
    see();
    const after = retreatRoute(state, c, covered);
    expect(crossed(state, "red", c, after)).toEqual(after.map(() => false));
  });
});
