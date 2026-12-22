import { describe, expect, it } from "vitest";
import { moveHero, safeDestination, towerThreatAt } from "../sim/moba/ai/micro/movement.js";
import type { JobDirective } from "../sim/moba/ai/jobs.js";
import { runChampionMicro } from "../sim/moba/ai/micro/index.js";
import {
  createInitialState,
  createMobaCheckpoint,
  defaultMobaConfig,
  FOUNTAIN,
  isNavWalkable,
  lanePoint,
  resumeMoba,
  type CombatHooks,
  type MobaChampion,
  type MobaMinion,
  type MobaState,
} from "../sim/moba/index.js";
import { GRID_SIZE, walkGrid } from "../sim/moba/map/grid.js";
import { separateUnits } from "../sim/moba/separation.js";

type Point = { x: number; y: number };
const mirror = (p: Point): Point => ({ x: p.y, y: p.x });
const gap = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const hooks: CombatHooks = {
  emit: () => undefined,
  onChampionDeath: () => undefined,
  onMinionDeath: () => undefined,
  onStructureDeath: () => undefined,
  onChampionHitChampion: () => undefined,
  onRecallInterrupted: () => undefined,
};

const fresh = (): MobaState => createInitialState(defaultMobaConfig(7));
const champ = (state: MobaState, id: string): MobaChampion => state.champions.find((c) => c.id === id)!;
const place = (u: Point, p: Point): void => {
  u.x = p.x;
  u.y = p.y;
};
const blues = (state: MobaState): MobaChampion[] => state.champions.filter((c) => c.team === "blue");
const reds = (state: MobaState): MobaChampion[] => state.champions.filter((c) => c.team === "red");

function expectMirrored(state: MobaState): void {
  for (const b of blues(state)) {
    const r = champ(state, `red:${b.slot}`);
    expect(r.x).toBeCloseTo(b.y, 6);
    expect(r.y).toBeCloseTo(b.x, 6);
  }
}

function minion(team: "blue" | "red", seq: number, s: number, off: number): MobaMinion {
  const p = lanePoint("mid", s);
  return {
    kind: "minion", id: `${team}:m${seq}`, team, lane: "mid", minionKind: "melee", wave: 1, s, off,
    x: p.x, y: p.y, hp: 100, maxHp: 100, atk: 1, range: 1.5, speed: 3, attackCd: 0, targetId: null,
    alive: true, goldValue: 1, xpValue: 1,
  };
}

describe("separateUnits", () => {
  it("pulls five champions apart within one second of play, mirrored for both teams", () => {
    const config = defaultMobaConfig(7);
    const checkpoint = createMobaCheckpoint(config, 1);
    const spot = lanePoint("top", 0.3);
    for (const c of checkpoint.state.champions) {
      place(c, c.team === "blue" ? spot : mirror(spot));
      c.statuses = [{ kind: "stun", until: 60, value: 0 }];
    }
    const { state } = resumeMoba(config, checkpoint, { untilTick: checkpoint.tick + 10, noFrames: true });
    for (const team of [blues(state), reds(state)]) {
      for (const a of team) {
        expect(isNavWalkable(a.x, a.y)).toBe(true);
        for (const b of team) if (a !== b) expect(gap(a, b)).toBeGreaterThanOrEqual(0.7);
      }
    }
    expectMirrored(state);
  });

  it("ignores dead champions, structures and minions when pushing champions", () => {
    const state = fresh();
    const tower = state.structures.find((s) => s.id === "blue:mid:outer")!;
    const c = champ(state, "blue:top");
    place(c, tower);
    const dead = champ(state, "blue:mid");
    place(dead, tower);
    dead.alive = false;
    state.minions.push({ ...minion("blue", 0, 0.3, 0), x: c.x, y: c.y });
    const before = { x: c.x, y: c.y };
    separateUnits(state);
    expect({ x: c.x, y: c.y }).toEqual(before);
    expect({ x: dead.x, y: dead.y }).toEqual(before);
  });

  it("never pushes a champion into a wall", () => {
    const state = fresh();
    // The last open point going left from a lane point.
    const p = lanePoint("top", 0.3);
    let x = p.x;
    while (isNavWalkable(x - 0.05, p.y)) x -= 0.05;
    const [a, b] = blues(state);
    place(a!, { x, y: p.y });
    place(b!, { x: x + 0.1, y: p.y });
    for (let i = 0; i < 10; i++) separateUnits(state);
    expect(isNavWalkable(a!.x, a!.y)).toBe(true);
    expect(isNavWalkable(b!.x, b!.y)).toBe(true);
    expect(gap(a!, b!)).toBeGreaterThanOrEqual(0.7);
  });

  it("keeps mirrored minions mirrored when they meet on equal offsets", () => {
    const state = fresh();
    state.minions.push(minion("blue", 0, 0.499, 0), minion("red", 1, 0.501, 0));
    separateUnits(state);
    const [blue, red] = state.minions;
    expect(red!.off).toBe(blue!.off);
  });

  it("fans minions out sideways without changing their lane progress", () => {
    const state = fresh();
    state.minions.push(minion("blue", 0, 0.4, 0), minion("blue", 1, 0.4, 0));
    for (let i = 0; i < 10; i++) separateUnits(state);
    const [a, b] = state.minions;
    expect([a!.s, b!.s]).toEqual([0.4, 0.4]);
    expect(gap(a!, b!)).toBeGreaterThanOrEqual(0.5);
  });
});

describe("steady steering", () => {
  it("keeps a ranged champion from shaking in front of a melee enemy", () => {
    const state = fresh();
    const c = champ(state, "blue:adc");
    const enemy = champ(state, "red:top");
    expect(c.stats.range).toBeGreaterThan(4);
    expect(enemy.stats.range).toBeLessThan(3.2);
    for (const other of state.champions) if (other !== c && other !== enemy) other.alive = false;
    place(c, lanePoint("mid", 0.38));
    place(enemy, lanePoint("mid", 0.41));
    // The job wants the champion on top of the enemy; spacing wants it away.
    const directive: JobDirective = {
      anchorX: enemy.x, anchorY: enemy.y, mode: "farm", allowStructure: false,
      holdStill: false, startedRecall: false, lane: "mid",
    };
    let last: Point | null = null;
    let reversals = 0;
    for (let tick = 1; tick <= 50; tick++) {
      state.tick = tick;
      state.t = tick / 10;
      enemy.hp = enemy.maxHp;
      const from = { x: c.x, y: c.y };
      runChampionMicro(state, c, directive, hooks);
      const step = { x: c.x - from.x, y: c.y - from.y };
      const len = Math.hypot(step.x, step.y);
      if (len < 0.05) {
        last = null;
        continue;
      }
      if (last && (step.x * last.x + step.y * last.y) / (len * Math.hypot(last.x, last.y)) < -0.3) reversals++;
      last = step;
    }
    expect(reversals).toBeLessThanOrEqual(3);
  });

  it("does not move a rooted champion", () => {
    const state = fresh();
    const c = champ(state, "blue:adc");
    place(c, lanePoint("mid", 0.4));
    c.statuses = [{ kind: "root", until: 60, value: 0 }];
    const before = { x: c.x, y: c.y };
    moveHero(state, c, c.x + 5, c.y);
    expect({ x: c.x, y: c.y }).toEqual(before);
  });

  it("deflects mirrored champions to mirrored sides", () => {
    const config = defaultMobaConfig(7);
    const state = createInitialState({ ...config, red: { picks: config.blue.picks } });
    const blue = champ(state, "blue:top");
    const red = champ(state, "red:top");
    // The painted walls are not exactly mirrored, so compare only where they are.
    const symmetric = (x: number, y: number): boolean => {
      for (let i = -4; i <= 4; i += 0.25) {
        for (let j = -4; j <= 4; j += 0.25) if (isNavWalkable(x + i, y + j) !== isNavWalkable(y + j, x + i)) return false;
      }
      return true;
    };
    let compared = 0;
    let differ = 0;
    for (let x = 6; x < 58; x += 1.3) {
      for (let y = 6; y < 58; y += 1.3) {
        for (const [dx, dy] of [[3, 0], [0, 3], [-3, 0], [0, -3]]) {
          if (!isNavWalkable(x, y) || !symmetric(x, y)) continue;
          place(blue, { x, y });
          place(red, { x: y, y: x });
          blue.navPath = [];
          red.navPath = [];
          blue.navRepathTick = red.navRepathTick = 0;
          moveHero(state, blue, x + dx!, y + dy!);
          moveHero(state, red, y + dy!, x + dx!);
          compared++;
          if (Math.hypot(red.x - blue.y, red.y - blue.x) > 1e-6) differ++;
        }
      }
    }
    expect(compared).toBeGreaterThan(200);
    expect(differ).toBe(0);
  });

  it("goes round an uncovered tower instead of standing at its edge", () => {
    const state = fresh();
    const c = champ(state, "blue:jungle");
    // Matches froze here: the short way south crosses the red inner tower's range.
    state.structures.find((s) => s.id === "red:mid:outer")!.alive = false;
    place(c, { x: 37.4, y: 15.6 });
    const goal = { x: 31.8, y: 33.8 };
    expect(towerThreatAt(state, "blue", c.x, c.y).unsafe).toBe(false);
    for (let tick = 1; tick <= 300 && gap(c, goal) > 1; tick++) {
      state.tick = tick;
      moveHero(state, c, goal.x, goal.y);
      expect(towerThreatAt(state, "blue", c.x, c.y).unsafe).toBe(false);
    }
    expect(gap(c, goal)).toBeLessThanOrEqual(1);
  });

  it("walks to its spot when that stays outside the enemy's reach", () => {
    const state = fresh();
    const c = champ(state, "blue:support");
    const enemy = champ(state, "red:adc");
    for (const other of state.champions) if (other !== c && other !== enemy) other.alive = false;
    const reach = enemy.stats.range + 0.9;
    place(enemy, lanePoint("mid", 0.52));
    // Both points are beyond the reach, the spot only just.
    const from = lanePoint("mid", 0.3);
    const toward = (d: number): Point => {
      const k = d / gap(from, enemy);
      return { x: enemy.x + (from.x - enemy.x) * k, y: enemy.y + (from.y - enemy.y) * k };
    };
    place(c, toward(reach + 1.6));
    const spot = toward(reach + 0.05);
    const directive: JobDirective = {
      anchorX: spot.x, anchorY: spot.y, mode: "farm", allowStructure: false,
      holdStill: false, startedRecall: false, lane: "mid",
    };
    for (let tick = 1; tick <= 20; tick++) {
      state.tick = tick;
      state.t = tick / 10;
      runChampionMicro(state, c, directive, hooks);
    }
    // Arriving means within 0.5; under the old rule it stopped 0.6 or more beyond the reach.
    expect(gap(c, spot)).toBeLessThanOrEqual(0.5);
  });

  it("takes the open side of a tower when fleeing and the other is walled", () => {
    const state = fresh();
    const c = champ(state, "blue:top");
    Object.assign(c, { x: 45.11, y: 14.05, job: "retreat", retreating: true });
    expect(towerThreatAt(state, "blue", c.x, c.y).unsafe).toBe(false);
    moveHero(state, c, FOUNTAIN.blue.x, FOUNTAIN.blue.y);
    expect(towerThreatAt(state, "blue", c.x, c.y).unsafe).toBe(false);
  });

  it("does not step forward and back when fleeing between a range and a wall", () => {
    const state = fresh();
    const c = champ(state, "blue:top");
    Object.assign(c, { x: 37.11, y: 15.73, job: "retreat", retreating: true });
    let last: Point = { x: 0, y: 0 };
    let reversals = 0;
    for (let tick = 1; tick <= 30; tick++) {
      state.tick = tick;
      state.t = tick / 10;
      const from = { x: c.x, y: c.y };
      moveHero(state, c, FOUNTAIN.blue.x, FOUNTAIN.blue.y);
      const step = { x: c.x - from.x, y: c.y - from.y };
      if (step.x * last.x + step.y * last.y < -0.3 * Math.hypot(step.x, step.y) * Math.hypot(last.x, last.y)) reversals++;
      if (step.x !== 0 || step.y !== 0) last = step;
      expect(towerThreatAt(state, "blue", c.x, c.y).unsafe).toBe(false);
    }
    expect(reversals).toBeLessThan(3);
  });

  it("drops a minion it could only hit from under a tower", () => {
    const state = fresh();
    const c = champ(state, "blue:adc");
    for (const other of state.champions) if (other !== c) other.alive = false;
    const tower = state.structures.find((s) => s.id === "red:mid:outer")!;
    // Just outside the tower's range, with the job's spot a few steps further back.
    const towards = (d: number): Point => {
      const home = lanePoint("mid", tower.s - 0.2);
      const k = d / gap(home, tower);
      return { x: tower.x + (home.x - tower.x) * k, y: tower.y + (home.y - tower.y) * k };
    };
    place(c, towards(7.9));
    const spot = towards(10.5);
    state.minions.push({ ...minion("red", 0, tower.s, 0), ...towards(0.5), hp: 1 });
    const directive: JobDirective = {
      anchorX: spot.x, anchorY: spot.y, mode: "farm", allowStructure: false,
      holdStill: false, startedRecall: false, lane: "mid",
    };
    for (let tick = 1; tick <= 20; tick++) {
      state.tick = tick;
      state.t = tick / 10;
      runChampionMicro(state, c, directive, hooks);
    }
    expect(gap(c, spot)).toBeLessThanOrEqual(0.5);
  });

  it("waits beside a second tower's range, not far back", () => {
    const state = fresh();
    const c = champ(state, "blue:top");
    const home = FOUNTAIN.blue;
    place(c, { x: home.x + 1, y: home.y });
    const [a, b] = ["red:top:outer", "red:mid:outer"].map((id) => state.structures.find((s) => s.id === id));
    const dest = lanePoint("top", a!.s);
    // The second tower covers the spot the first one alone would give.
    const alone = safeDestination(state, c, dest);
    place(b!, alone);
    const spot = safeDestination(state, c, dest);
    expect(towerThreatAt(state, "blue", spot.x, spot.y).unsafe).toBe(false);
    expect(gap(spot, dest)).toBeLessThan(2 * (state.rules.towerRange + 1));
    expect(gap(spot, home)).toBeLessThanOrEqual(gap(a!, home));
    // The same from anywhere: the goal does not follow the champion around.
    place(c, { x: home.x + 12, y: home.y - 3 });
    expect(safeDestination(state, c, dest)).toEqual(spot);
  });
});

describe("waiting points outside tower ranges", () => {
  type Tower = MobaState["structures"][number];
  const armed = (state: MobaState, team: "blue" | "red"): Tower[] =>
    state.structures.filter(
      (s) => s.team !== team && s.alive && s.structureKind !== "inhibitor" && (s.structureKind !== "nexus" || s.exposed),
    );
  const range = (state: MobaState, s: Tower): number =>
    s.structureKind === "nexus" ? state.rules.nexusRange : state.rules.towerRange;

  /** The diameter of the ranges that touch the one over `p`, each widened by the waiting margin, plus wall slack. */
  function explained(state: MobaState, team: "blue" | "red", p: Point): number {
    const all = armed(state, team);
    const joined = new Set(all.filter((s) => gap(p, s) <= range(state, s) + 0.35));
    for (const a of joined) {
      for (const b of all) if (gap(a, b) <= range(state, a) + range(state, b) + 2) joined.add(b);
    }
    return [...joined].reduce((sum, s) => sum + 2 * (range(state, s) + 1), 0) + 2;
  }

  const fall = (state: MobaState, ...ids: string[]): void => {
    for (const id of ids) state.structures.find((s) => s.id === id)!.alive = false;
  };
  const states: Record<string, () => MobaState> = {
    "at the start": fresh,
    "with the outer towers down": () => {
      const state = fresh();
      for (const lane of ["top", "mid", "bot"]) fall(state, `red:${lane}:outer`, `blue:${lane}:outer`);
      return state;
    },
    "with both nexus exposed through top": () => {
      const state = fresh();
      for (const team of ["red", "blue"]) {
        fall(state, `${team}:top:outer`, `${team}:top:inner`, `${team}:top:inhibitor`);
        state.structures.find((s) => s.id === `${team}:nexus`)!.exposed = true;
      }
      return state;
    },
  };

  for (const [name, make] of Object.entries(states)) {
    it(`finds a near, open spot for every covered destination ${name}`, () => {
      const state = make();
      const bad: string[] = [];
      let covered = 0;
      for (const team of ["blue", "red"] as const) {
        const c = champ(state, `${team}:top`);
        for (let x = 0.25; x < 64; x += 0.5) {
          for (let y = 0.25; y < 64; y += 0.5) {
            if (!towerThreatAt(state, team, x, y).unsafe) continue;
            covered++;
            const p = safeDestination(state, c, { x, y });
            const fault = !isNavWalkable(p.x, p.y)
              ? "in a wall"
              : towerThreatAt(state, team, p.x, p.y).unsafe
                ? "covered"
                : gap(p, FOUNTAIN[team]) <= 8
                  ? "fountain"
                  : gap(p, { x, y }) > explained(state, team, { x, y })
                    ? "far"
                    : "";
            if (fault) bad.push(`${team} ${x},${y} ${fault} -> ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
          }
        }
      }
      expect(covered).toBeGreaterThan(1000);
      expect(bad.slice(0, 5)).toEqual([]);
    });
  }

  it("answers mirrored destinations with mirrored spots when the walls mirror", () => {
    const state = fresh();
    // The painted walls are only nearly symmetric, so make them exactly so for this scan. The odd
    // range keeps what is remembered for these walls away from the other tests.
    state.rules.towerRange -= 0.01;
    const walls = walkGrid();
    const painted = walls.slice();
    for (let y = 0; y < GRID_SIZE; y++) for (let x = 0; x < GRID_SIZE; x++) walls[y * GRID_SIZE + x]! &= painted[x * GRID_SIZE + y]!;
    const blue = champ(state, "blue:top");
    const red = champ(state, "red:top");
    let compared = 0;
    const differ: string[] = [];
    try {
      for (let x = 0.25; x < 64; x += 0.5) {
        for (let y = 0.25; y < 64; y += 0.5) {
          if (!towerThreatAt(state, "blue", x, y).unsafe) continue;
          compared++;
          const p = safeDestination(state, blue, { x, y });
          if (gap(mirror(p), safeDestination(state, red, mirror({ x, y }))) > 1e-5) differ.push(`${x},${y}`);
        }
      }
    } finally {
      walls.set(painted);
    }
    expect(compared).toBeGreaterThan(1000);
    expect(differ.slice(0, 5)).toEqual([]);
  });

  it("keeps a group of five on five different spots", () => {
    const state = fresh();
    const c = champ(state, "blue:top");
    // The formation's places, ahead or behind and to the side of one point.
    const slots = [[1.4, 0.9], [0.6, 1.8], [-0.3, -0.9], [-1.8, 0], [-2, -1.8]] as const;
    const tower = state.structures.find((s) => s.id === "red:mid:outer")!;
    for (const [lane, s] of [["mid", tower.s - 0.08], ["mid", tower.s], ["top", 0.6]] as const) {
      const base = lanePoint(lane, s);
      const next = lanePoint(lane, s + 0.01);
      const k = 1 / gap(base, next);
      const dir = { x: (next.x - base.x) * k, y: (next.y - base.y) * k };
      const spots = slots.map(([ahead, side]) =>
        safeDestination(state, c, { x: base.x + dir.x * ahead - dir.y * side, y: base.y + dir.y * ahead + dir.x * side }),
      );
      for (const [i, a] of spots.entries()) for (const b of spots.slice(i + 1)) expect(gap(a, b)).toBeGreaterThan(0.1);
    }
  });
});

describe("mirrored and walkable positions", () => {
  it("spawns champions and minions as x/y mirror images", () => {
    const config = defaultMobaConfig(7);
    const start = createInitialState({ ...config, red: { picks: config.blue.picks } });
    expectMirrored(start);
    const wave = createMobaCheckpoint(config, Math.round(start.rules.firstWaveT * 10)).state;
    const side = (team: string) => wave.minions.filter((m) => m.team === team);
    expect(side("blue").length).toBeGreaterThan(0);
    for (const b of side("blue")) {
      expect(Math.min(...side("red").map((r) => gap(r, mirror(b))))).toBeLessThan(1e-6);
    }
  });

  it("keeps sampled positions out of walls when rounding would enter one", () => {
    const config = defaultMobaConfig(7);
    const checkpoint = createMobaCheckpoint(config, 1);
    const p = lanePoint("top", 0.3);
    // Walk right to the last open cell before a wall, then stop a hair short of its border.
    let cell = Math.floor(p.x / 0.5);
    while (isNavWalkable((cell + 1) * 0.5 + 0.01, p.y)) cell++;
    const c = champ(checkpoint.state, "blue:top");
    place(c, { x: (cell + 1) * 0.5 - 0.001, y: p.y });
    expect(isNavWalkable(c.x, c.y)).toBe(true);
    for (const other of checkpoint.state.champions) other.statuses = [{ kind: "stun", until: 60, value: 0 }];
    const { frames } = resumeMoba(config, checkpoint, { untilTick: checkpoint.tick + 5 });
    expect(frames.length).toBeGreaterThan(0);
    for (const frame of frames) {
      for (const f of frame.champions) expect(isNavWalkable(f.x, f.y)).toBe(true);
    }
  });
});
