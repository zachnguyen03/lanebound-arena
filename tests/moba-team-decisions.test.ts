/** The team rules as the live AI uses them, and the faults that came with connecting them. */
import { describe, expect, it } from "vitest";
import { tickChampion, tickMobaAi } from "../sim/moba/ai/index.js";
import { entersShot, followTicks } from "../sim/moba/ai/skill.js";
import { computeDirective } from "../sim/moba/ai/jobs.js";
import { laneAnchor } from "../sim/moba/ai/anchors.js";
import { gankOpening } from "../sim/moba/ai/assignment.js";
import { buildContext, ownTowerNear, type MicroPlan } from "../sim/moba/ai/micro/context.js";
import { strikePoint, towerThreatAt } from "../sim/moba/ai/micro/movement.js";
import { attackPhase, holdAnchorPhase } from "../sim/moba/ai/micro/spacing.js";
import { missingDefenders } from "../sim/moba/ai/objectives.js";
import { updateSightings } from "../sim/moba/ai/perception.js";
import { keepSetup } from "../sim/moba/ai/engage.js";
import { updateTeamStrategy } from "../sim/moba/ai/strategy.js";
import { activeWards } from "../sim/moba/wards.js";
import { abilityForChampion, type CombatHooks } from "../sim/moba/combat.js";
import { FOUNTAIN, lanePoint } from "../sim/moba/map.js";
import { isWalkable } from "../sim/moba/map/grid.js";
import { createInitialState, defaultMobaConfig } from "../sim/moba/simulate.js";
import type { MobaCamp, MobaChampion, MobaMinion, MobaState } from "../sim/moba/types.js";

type P = { x: number; y: number };

const d = (a: P, b: P): number => Math.hypot(a.x - b.x, a.y - b.y);
const hooks: CombatHooks = { emit: () => {} } as unknown as CombatHooks;

function champ(state: MobaState, id: string): MobaChampion {
  return state.champions.find((c) => c.id === id)!;
}

function place(c: MobaChampion, p: P): MobaChampion {
  c.x = p.x;
  c.y = p.y;
  return c;
}

/** Everyone at home and no structure standing. */
function fresh(): MobaState {
  const state = createInitialState(defaultMobaConfig(7));
  state.tick = 100;
  state.t = 10;
  for (const c of state.champions) place(c, FOUNTAIN[c.team]);
  for (const s of state.structures) s.alive = false;
  return state;
}

const minion = (team: "blue" | "red", p: P, s = 0.5): MobaMinion =>
  ({ kind: "minion", id: `m:${team}:${p.x}`, team, lane: "mid", s, x: p.x, y: p.y, hp: 300, maxHp: 300, alive: true, statuses: [] }) as unknown as MobaMinion;

const noPlan = (): MicroPlan => ({
  target: null,
  championTarget: null,
  championEngage: null,
  campEngage: null,
  attackReason: "",
  shouldChase: false,
  backOffPush: false,
  baiting: false,
});

/** Open ground on the blue side of the river. */
const MID = lanePoint("mid", 0.4);

/** Runs one champion's turns until `done` or the ticks run out; returns the ticks used. */
function walk(state: MobaState, c: MobaChampion, ticks: number, done: () => boolean): number {
  for (let i = 1; i <= ticks; i++) {
    state.tick += 1;
    state.t = state.tick / 10;
    tickChampion(state, c, hooks);
    if (done()) return i;
  }
  return ticks + 1;
}

describe("retreating", () => {
  for (const [team, pocket] of [["blue", { x: 37.2, y: 16.3 }], ["red", { x: 16.3, y: 37.2 }]] as const) {
    it(`leaves the old pocket within 10 s (${team})`, () => {
      const state = createInitialState(defaultMobaConfig(7));
      state.tick = 100;
      state.t = 10;
      const c = place(champ(state, `${team}:mid`), pocket);
      c.retreating = true;
      c.hp = c.maxHp * 0.2;
      expect(walk(state, c, 100, () => d(c, pocket) > 5)).toBeLessThanOrEqual(100);
    });
  }

  it("ends a flight that has reached its haven with health enough and nobody near", () => {
    const state = fresh();
    const c = place(champ(state, "blue:mid"), MID);
    place(champ(state, "blue:top"), { x: MID.x - 2, y: MID.y + 2 });
    c.retreating = true;
    c.hp = c.maxHp * 0.75;
    expect(walk(state, c, 150, () => !c.retreating)).toBeLessThanOrEqual(150);
    expect(c.fleeRoute).toBeUndefined();
  });
});

describe("team fights", () => {
  const BASE: P = { x: 12, y: 52 };
  const mirror = (p: P): P => ({ x: p.y, y: p.x });

  /** A lone red top (mirrored for red) in sight of three allies; everyone else far off. */
  function lone(team: "blue" | "red" = "blue"): { state: MobaState; target: MobaChampion } {
    const state = fresh();
    const m = (p: P): P => (team === "blue" ? p : mirror(p));
    const foe = team === "blue" ? "red" : "blue";
    for (const [role, at] of [["top", { x: 16, y: 52 }], ["jungle", { x: 12, y: 48 }], ["mid", { x: 17, y: 48 }]] as const) {
      place(champ(state, `${team}:${role}`), m(at));
    }
    for (const role of ["adc", "support"] as const) place(champ(state, `${team}:${role}`), m({ x: 34, y: 58 }));
    const target = place(champ(state, `${foe}:top`), m(BASE));
    for (const c of state.champions) if (c.team === foe && c !== target) place(c, FOUNTAIN[foe]);
    updateSightings(state);
    return { state, target };
  }

  function tick(state: MobaState, events: Array<[string, Record<string, unknown>]>): void {
    state.tick += 1;
    state.t = state.tick / 10;
    updateSightings(state);
    const record = (type: string, payload: Record<string, unknown>) => events.push([type, payload]);
    tickMobaAi(state, defaultMobaConfig(7), { emit: record, onChampionHitChampion: () => {} } as unknown as CombatHooks);
  }

  for (const team of ["blue", "red"] as const) {
    it(`has three allies all on the target within 1.5 s of each other (${team})`, () => {
      const { state, target } = lone(team);
      const events: Array<[string, Record<string, unknown>]> = [];
      const first: Record<string, number> = {};
      for (let i = 0; i < 40; i++) {
        tick(state, events);
        for (const [type, p] of events.splice(0)) {
          if (type === "basic_attack" && p.target_id === target.id) first[p.unit_id as string] ??= state.tick;
        }
        // Held where it was seen: it would otherwise walk home.
        place(target, team === "blue" ? BASE : mirror(BASE));
        target.hp = target.maxHp;
      }
      const times = Object.values(first);
      expect(times).toHaveLength(3);
      expect(Math.max(...times) - Math.min(...times)).toBeLessThanOrEqual(15);
      // Fanned out, not stacked.
      const at = Object.keys(first).map((id) => champ(state, id));
      for (const a of at) for (const b of at) if (a !== b) expect(d(a, b)).toBeGreaterThan(1);
    });
  }

  it("moves nobody on a call before the player has taken it in", () => {
    const { state } = lone();
    tick(state, []);
    expect(state.teams.blue.engage).toBeTruthy();
    const c = champ(state, "blue:top");
    expect(computeDirective(state, c).node).not.toBe("jobs.engage");
    state.tick = state.teams.blue.engage!.startTick + followTicks(c);
    expect(computeDirective(state, c).node).toBe("jobs.engage");
  });

  it("makes no call with the numbers against it", () => {
    const { state, target } = lone();
    for (const c of state.champions) if (c.team === "red") place(c, { x: target.x - 1, y: target.y });
    updateSightings(state);
    tick(state, []);
    expect(state.teams.blue.engage ?? null).toBeNull();
    expect(state.champions.filter((c) => c.team === "blue").every((c) => c.intent !== "Team fight")).toBe(true);
  });
});

describe("objectives", () => {
  /** The top objective spawns in `inS` seconds, the other much later. */
  function spawning(inS: number): { state: MobaState; pit: MobaCamp } {
    const state = createInitialState(defaultMobaConfig(7));
    state.tick = 100;
    state.t = 10;
    const [pit, later] = state.camps.filter((c) => c.kind === "objective").sort((a, b) => a.x + a.y - (b.x + b.y));
    for (const camp of state.camps) {
      camp.alive = false;
      camp.respawnAt = 1000;
    }
    pit!.respawnAt = state.t + inS;
    later!.respawnAt = 1000;
    return { state, pit: pit! };
  }
  const behind = (state: MobaState): void => {
    champ(state, "red:mid").kills = 12;
  };
  const run = (state: MobaState, ticks: number): void => {
    for (let i = 0; i < ticks; i++) {
      state.tick += 1;
      state.t = state.tick / 10;
      updateSightings(state);
      tickMobaAi(state, defaultMobaConfig(7), { emit: () => {}, onChampionHitChampion: () => {} } as unknown as CombatHooks);
    }
  };

  for (const [team, foe] of [["blue", "red"], ["red", "blue"]] as const) {
    it(`has three champions and a ward on the objective's side when it spawns (${team})`, () => {
      const { state, pit } = spawning(30);
      // Alone on the map: with the enemy there too they fight at the pit and some go home hurt.
      for (const c of state.champions) if (c.team === foe) Object.assign(c, { alive: false, respawnAt: 1000 });
      run(state, 300);
      expect(state.champions.filter((c) => c.team === team && d(c, pit) <= 10).length).toBeGreaterThanOrEqual(3);
      expect(activeWards(state, team).some((w) => d(w, pit) <= 8)).toBe(true);
    });
  }

  it("keeps them there once it is up, and lets them go when it has been taken", () => {
    const { state, pit } = spawning(5);
    run(state, 20);
    const members = state.teams.blue.setup!.members;
    pit.alive = true;
    run(state, 40);
    expect(state.teams.blue.setup?.members).toEqual(members);
    expect(computeDirective(state, champ(state, members[0]!)).campId).toBe(pit.id);
    pit.alive = false;
    pit.respawnAt = 1000;
    run(state, 12);
    expect(state.teams.blue.setup).toBeNull();
  });

  it("contests nothing far behind, and farms and defends the other side", () => {
    const at = (inS: number) => {
      const { state } = spawning(inS);
      behind(state);
      updateTeamStrategy(state, "blue");
      return state;
    };
    const coming = at(20);
    expect(keepSetup(coming, "blue")).toBeNull();
    const quiet = at(500);
    expect(coming.teams.blue.desires.bot.farm).toBeGreaterThan(quiet.teams.blue.desires.bot.farm + 0.1);
    expect(coming.teams.blue.desires.bot.defend).toBeGreaterThan(quiet.teams.blue.desires.bot.defend + 0.1);
    expect(coming.teams.blue.desires.top).toEqual(quiet.teams.blue.desires.top);
  });

  it("rallies a grouped champion away from an objective that is far off", () => {
    const { state, pit } = spawning(60);
    const c = place(champ(state, "blue:mid"), MID);
    c.job = "group";
    c.calledTick = 0;
    expect(computeDirective(state, c).node).toBe("jobs.group.rally");
    pit.alive = true;
    expect(computeDirective(state, c).node).toBe("jobs.group.objective");
  });
});

describe("ganks", () => {
  it("sees an opening only for a lane enemy past the river that the jungler can reach", () => {
    for (const [team, foe] of [["blue", "red"], ["red", "blue"]] as const) {
      const state = fresh();
      const jungle = champ(state, `${team}:jungle`);
      const enemy = champ(state, `${foe}:mid`);
      const at = (s: number): boolean => {
        place(enemy, lanePoint("mid", team === "blue" ? s : 1 - s));
        // Standing on the spot to see it, then a few units back.
        place(jungle, enemy);
        state.tick += 100;
        state.t = state.tick / 10;
        updateSightings(state);
        place(jungle, { x: enemy.x + 3, y: enemy.y + 3 });
        return gankOpening(state, jungle, "mid");
      };
      expect(at(0.38)).toBe(true);
      expect(at(0.62)).toBe(false);
      at(0.38);
      place(jungle, FOUNTAIN[team]);
      expect(gankOpening(state, jungle, "mid")).toBe(false);
    }
  });
});

describe("known faults", () => {
  it("does not take a slow telegraph for one it will walk through when the goal is inside it", () => {
    const state = fresh();
    const victim = place(champ(state, "blue:mid"), MID);
    victim.attrs = { ...victim.attrs, reflexes: 99 };
    const caster = place(champ(state, "red:adc"), { x: MID.x + 5, y: MID.y - 5 });
    caster.champ = "isra";
    state.tick = 109;
    state.t = 10.9;
    const ab = abilityForChampion("isra", "Q")!;
    const centre = { x: MID.x + 2, y: MID.y };
    state.pendingCasts = [
      { id: "cast", team: "red", sourceId: caster.id, champ: "isra", skill: "Q", startedAt: 10 - ab.cast_s, releaseAt: 11, landAt: 12, aimX: centre.x, aimY: centre.y, targetId: null },
    ];
    const step = { x: victim.x + 0.7, y: victim.y };
    const enters = entersShot(state, victim)!;
    expect(enters(step, { x: MID.x + 12, y: MID.y })).toBe(false);
    expect(enters(step, centre)).toBe(true);
  });

  it("keeps the peel delay running when the threat drops out for a moment", () => {
    const state = fresh();
    const support = place(champ(state, "blue:support"), MID);
    support.job = "farm";
    support.jobLane = "mid";
    const carry = place(champ(state, "blue:adc"), { x: MID.x + 1, y: MID.y });
    carry.hp = carry.maxHp * 0.5;
    const threat = champ(state, "red:jungle");
    const near = { x: MID.x + 3, y: MID.y };
    const turn = (at: P, tick: number): void => {
      state.tick = tick;
      state.t = tick / 10;
      place(threat, at);
      place(support, MID);
      tickChampion(state, support, hooks);
    };
    turn(near, 100);
    expect(support.peelCall).toMatchObject({ id: threat.id, tick: 100 });
    turn(FOUNTAIN.red, 103);
    turn(near, 106);
    expect(support.peelCall).toMatchObject({ id: threat.id, tick: 100 });
    turn(FOUNTAIN.red, 130);
    expect(support.peelCall).toBeNull();
  });

  it("strikes from another side when the straight way ends under a tower, and drops a dive with no side", () => {
    const state = fresh();
    const tower = state.structures.find((s) => s.id === "red:mid:outer")!;
    tower.alive = true;
    const c = champ(state, "blue:top");
    const range = c.stats.range;
    const at = (r: number, a: number): P => ({ x: tower.x + Math.cos(a) * r, y: tower.y + Math.sin(a) * r });
    // Across the tower from the target, so the straight approach ends inside its range.
    const a = Array.from({ length: 64 }, (_, i) => (i * Math.PI) / 32).find((v) => {
      const target = at(state.rules.towerRange + 0.6, v);
      const spot = strikePoint(state, place(c, at(state.rules.towerRange + 3, v + Math.PI)), target, range);
      return isWalkable(target.x, target.y) && isWalkable(c.x, c.y) && spot !== null && spot !== target;
    })!;
    const target = at(state.rules.towerRange + 0.6, a);
    const spot = strikePoint(state, place(c, at(state.rules.towerRange + 3, a + Math.PI)), target, range)!;
    expect(towerThreatAt(state, "blue", spot.x, spot.y).unsafe).toBe(false);
    expect(d(spot, target)).toBeCloseTo(range, 6);
    expect(strikePoint(state, c, { x: tower.x, y: tower.y }, range)).toBeNull();
  });

  it("does not keep the intent of a fight while it holds with the wave", () => {
    const state = fresh();
    const c = place(champ(state, "blue:adc"), MID);
    c.intent = "Defend fight";
    c.autoCd = state.t;
    const directive = { anchorX: c.x, anchorY: c.y, mode: "farm" as const, allowStructure: false, holdStill: false, startedRecall: false, lane: "mid" as const };
    holdAnchorPhase(buildContext(state, c, directive, hooks), noPlan());
    expect(c.intent).toBe("Farm lane");
  });

  it("does not stand on a wave inside an enemy champion's reach while its attack is not ready", () => {
    const state = fresh();
    const c = place(champ(state, "blue:adc"), MID);
    c.autoCd = state.t + 0.8;
    place(champ(state, "red:adc"), { x: MID.x + 3, y: MID.y });
    const directive = { anchorX: c.x, anchorY: c.y, mode: "defend" as const, allowStructure: false, holdStill: false, startedRecall: false, lane: "mid" as const };
    const plan = { ...noPlan(), target: minion("red", { x: MID.x, y: MID.y + 2 }), attackReason: "Clear wave" };
    expect(attackPhase(buildContext(state, c, directive, hooks), plan)).toBe(false);
    place(champ(state, "red:adc"), FOUNTAIN.red);
    expect(attackPhase(buildContext(state, c, directive, hooks), plan)).toBe(true);
  });

  it("kites the same whether or not an enemy it cannot see stands by", () => {
    const run = (hidden: P): P => {
      const state = fresh();
      state.rules.championVision = 4;
      state.rules.structureVision = 0;
      const c = place(champ(state, "blue:adc"), MID);
      c.autoCd = state.t + 0.1;
      const seen = place(champ(state, "red:adc"), { x: MID.x + 2.5, y: MID.y });
      place(champ(state, "red:mid"), hidden);
      const directive = { anchorX: c.x, anchorY: c.y, mode: "fight" as const, allowStructure: false, holdStill: false, startedRecall: false, lane: "mid" as const };
      attackPhase(buildContext(state, c, directive, hooks), { ...noPlan(), target: seen, championTarget: seen });
      return { x: c.x, y: c.y };
    };
    const alone = run(FOUNTAIN.red);
    expect(d(alone, MID)).toBeGreaterThan(0.1);
    expect(run({ x: MID.x, y: MID.y + 4.3 })).toEqual(alone);
  });

  it("counts a tower as near only inside its real range", () => {
    const state = fresh();
    const tower = state.structures.find((s) => s.id === "blue:mid:outer")!;
    tower.alive = true;
    const r = state.rules.towerRange;
    expect(ownTowerNear(state, "blue", tower.x + r - 0.1, tower.y)).toBe(true);
    expect(ownTowerNear(state, "blue", tower.x + r + 0.5, tower.y)).toBe(false);
  });

  it("farms behind the wave instead of holding a quiet tower", () => {
    const state = fresh();
    const tower = state.structures.find((s) => s.id === "blue:mid:outer")!;
    tower.alive = true;
    const c = place(champ(state, "blue:mid"), tower);
    c.job = "defend";
    c.jobLane = "mid";
    c.calledTick = 0;
    state.minions = [minion("blue", lanePoint("mid", 0.62), 0.62)];
    const farm = laneAnchor(state, "blue", "mid", "farm");
    const away = computeDirective(state, c);
    expect(d({ x: away.anchorX, y: away.anchorY }, farm)).toBeLessThan(3);
    state.minions.push(minion("red", { x: tower.x + 2, y: tower.y - 2 }));
    const held = computeDirective(state, c);
    expect(d({ x: held.anchorX, y: held.anchorY }, tower)).toBeLessThan(3);
  });

  it("assumes an enemy nobody can place is defending its own lane", () => {
    const state = fresh();
    expect(missingDefenders(state, "blue", "mid")).toBe(1);
    expect(missingDefenders(state, "blue", "bot")).toBe(2);
    place(champ(state, "blue:mid"), MID);
    place(champ(state, "red:mid"), { x: MID.x + 2, y: MID.y });
    updateSightings(state);
    expect(missingDefenders(state, "blue", "mid")).toBe(0);
    champ(state, "red:adc").alive = false;
    expect(missingDefenders(state, "blue", "bot")).toBe(1);
  });
});
