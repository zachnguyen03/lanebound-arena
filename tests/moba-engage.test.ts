import { describe, expect, it } from "vitest";
import { fightSlots, giveUpSide, keepEngage, planEngage, planSetup, type Engage } from "../sim/moba/ai/engage.js";
import { updateSightings } from "../sim/moba/ai/perception.js";
import { towerSafety } from "../sim/moba/combat.js";
import { FOUNTAIN } from "../sim/moba/map.js";
import { hasLineOfSight, isWalkable } from "../sim/moba/map/grid.js";
import { clearNavLine } from "../sim/moba/navigation.js";
import { createInitialState, defaultMobaConfig } from "../sim/moba/simulate.js";
import type { MobaChampion, MobaState, MobaTeam, Role } from "../sim/moba/types.js";

type P = { x: number; y: number };

const mirror = (p: P): P => ({ x: p.y, y: p.x });
const other = (team: MobaTeam): MobaTeam => (team === "blue" ? "red" : "blue");
const d = (a: P, b: P): number => Math.hypot(a.x - b.x, a.y - b.y);
const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];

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

function later(state: MobaState, ticks: number): void {
  state.tick += ticks;
  state.t = state.tick / 10;
}

/** Open ground in the blue base; its mirror is open ground in the red base. */
const BASE: P = { x: 12, y: 52 };
const SPOTS: Partial<Record<Role, P>> = { top: { x: 15, y: 52 }, jungle: { x: 12, y: 49 }, mid: { x: 16, y: 49 } };
/** Allies with no part in the test wait here, too far to arrive. */
const AWAY: P = { x: 34, y: 58 };
/** Where the other enemies were last seen: far from the fight. */
const FAR: P = { x: 40, y: 6 };

/** A lone enemy top in sight of `team`, with the given allies around it; the other enemies seen far away. */
function lone(team: MobaTeam = "blue", allies: Partial<Record<Role, P>> = SPOTS, others: Partial<Record<Role, P>> = {}) {
  const state = fresh();
  const m = (p: P) => (team === "blue" ? p : mirror(p));
  for (const role of ROLES) place(champ(state, `${team}:${role}`), m(allies[role] ?? AWAY));
  const foe = other(team);
  const scout = champ(state, `${team}:support`);
  const home = { x: scout.x, y: scout.y };
  for (const role of ROLES.slice(1)) {
    const seen = place(champ(state, `${foe}:${role}`), m(others[role] ?? FAR));
    place(scout, seen);
    updateSightings(state);
  }
  place(scout, home);
  const target = place(champ(state, `${foe}:top`), m(BASE));
  updateSightings(state);
  return { state, target };
}

const members = (team: MobaTeam, ...roles: Role[]): string[] => roles.map((r) => `${team}:${r}`).sort();

describe("planEngage", () => {
  it("calls three allies onto a visible lone enemy", () => {
    const { state, target } = lone();
    const engage = planEngage(state, "blue")!;
    expect(engage).toMatchObject({ targetId: target.id, x: BASE.x, y: BASE.y, startTick: 100, expiresTick: 140 });
    expect(engage.members).toEqual(members("blue", "top", "jungle", "mid"));
    expect(Math.hypot(engage.dirX, engage.dirY)).toBeCloseTo(1, 9);
    expect(engage.dirX).toBeGreaterThan(0);
  });

  it("makes no call when the numbers are against us", () => {
    const { state } = lone("blue", { top: SPOTS.top!, jungle: SPOTS.jungle! }, { jungle: { x: 11, y: 51 }, mid: { x: 13, y: 51 }, adc: { x: 11, y: 53 } });
    expect(planEngage(state, "blue")).toBeNull();
  });

  it("counts missing enemies against the call", () => {
    const two = { top: SPOTS.top!, jungle: SPOTS.jungle! };
    const { state } = lone("blue", two);
    expect(planEngage(state, "blue")?.members).toHaveLength(2);
    for (const role of ROLES.slice(1)) delete state.sightings.blue[`red:${role}`];
    expect(planEngage(state, "blue")).toBeNull();
  });

  it("weighs health and cooldowns of the allies", () => {
    const hurt = lone();
    for (const id of members("blue", "top", "jungle", "mid")) champ(hurt.state, id).hp *= 0.4;
    expect(planEngage(hurt.state, "blue")).toBeNull();
    const two = { top: SPOTS.top!, jungle: SPOTS.jungle! };
    const spent = lone("blue", two);
    delete spent.state.sightings.blue["red:adc"];
    delete spent.state.sightings.blue["red:mid"];
    expect(planEngage(spent.state, "blue")).not.toBeNull();
    for (const id of members("blue", "top", "jungle")) champ(spent.state, id).cds = { Q: 99, W: 99, R: 99 };
    expect(planEngage(spent.state, "blue")).toBeNull();
  });

  /** Top and mid `early` seconds from striking range, jungle `late`; all walk 1 unit a second. */
  const arriving = (early: number, late: number) => {
    const { state } = lone("blue", { top: SPOTS.top!, jungle: SPOTS.jungle!, mid: SPOTS.mid! });
    for (const [role, s, dir] of [["top", early, { x: 1, y: 0 }], ["mid", early, { x: 0.8, y: -0.6 }], ["jungle", late, { x: 0, y: 1 }]] as const) {
      const c = champ(state, `blue:${role}`);
      c.stats = { ...c.stats, ms: 1 };
      const away = c.stats.range + s;
      place(c, { x: BASE.x + dir.x * away, y: BASE.y + dir.y * away });
    }
    updateSightings(state);
    return planEngage(state, "blue")?.members;
  };

  it("takes only allies who arrive within 1.5 s of each other", () => {
    expect(arriving(0, 1.4)).toEqual(members("blue", "top", "jungle", "mid"));
    expect(arriving(0, 2)).toEqual(members("blue", "top", "mid"));
  });

  it("takes the strongest group that can arrive together, not the first", () => {
    const { state } = lone("blue", { top: SPOTS.top!, jungle: SPOTS.jungle!, mid: SPOTS.mid! });
    // 0 s, 1.2 s and 2.4 s from striking range: top and mid fit together, and so do mid and jungle.
    for (const [role, s, dir] of [["top", 0, { x: 1, y: 0 }], ["mid", 1.2, { x: 0.8, y: -0.6 }], ["jungle", 2.4, { x: 0, y: 1 }]] as const) {
      const c = champ(state, `blue:${role}`);
      c.stats = { ...c.stats, ms: 1 };
      place(c, { x: BASE.x + dir.x * (c.stats.range + s), y: BASE.y + dir.y * (c.stats.range + s) });
    }
    champ(state, "blue:top").hp = champ(state, "blue:top").maxHp * 0.4;
    updateSightings(state);
    expect(planEngage(state, "blue")?.members).toEqual(members("blue", "jungle", "mid"));
  });

  it("takes only allies who arrive soon", () => {
    expect(arriving(1.5, 2.4)).toEqual(members("blue", "top", "jungle", "mid"));
    expect(arriving(1.5, 2.8)).toEqual(members("blue", "top", "mid"));
    expect(planEngage(lone("blue", { top: SPOTS.top! }).state, "blue")).toBeNull();
  });

  it("leaves out allies who are retreating, recalling or nearly dead", () => {
    for (const edit of [
      (c: MobaChampion) => (c.retreating = true),
      (c: MobaChampion) => (c.recallStartTick = 90),
      (c: MobaChampion) => (c.hp = c.maxHp * 0.2),
      (c: MobaChampion) => (c.alive = false),
      (c: MobaChampion) => c.statuses.push({ kind: "stun", until: 12, value: 1 }),
    ]) {
      const { state } = lone();
      edit(champ(state, "blue:mid"));
      expect(planEngage(state, "blue")?.members).toEqual(members("blue", "top", "jungle"));
    }
  });

  it("calls only a visible target outside its towers", () => {
    const { state, target } = lone();
    place(target, { x: 40, y: 30 });
    expect(planEngage(state, "blue")).toBeNull();
    const towered = lone();
    const tower = towered.state.structures.find((s) => s.id === "red:mid:outer")!;
    Object.assign(tower, { alive: true, x: BASE.x, y: BASE.y - 6 });
    expect(planEngage(towered.state, "blue")).toBeNull();
  });

  it("leaves the enemy in its fountain alone", () => {
    const state = fresh();
    for (const [role, p] of Object.entries({ top: { x: 52, y: 6 }, jungle: { x: 53, y: 8 }, mid: { x: 52, y: 8 } })) {
      place(champ(state, `blue:${role as Role}`), p);
    }
    const target = place(champ(state, "red:top"), { x: 56, y: 5 });
    updateSightings(state);
    for (const role of ROLES.slice(1)) champ(state, `red:${role}`).alive = false;
    expect(planEngage(state, "blue")).toBeNull();
    place(target, { x: 52.5, y: 10 });
    expect(planEngage(state, "blue")?.targetId).toBe(target.id);
  });

  it("picks the target that dies soonest, by health", () => {
    const { state } = lone("blue", SPOTS, { jungle: { x: 12.5, y: 52.5 } });
    place(champ(state, "red:jungle"), { x: 12.5, y: 52.5 });
    updateSightings(state);
    for (const id of members("blue", "top", "jungle", "mid")) champ(state, id).level = 9;
    champ(state, "red:jungle").hp *= 0.3;
    updateSightings(state);
    expect(planEngage(state, "blue")?.targetId).toBe("red:jungle");
    champ(state, "red:jungle").hp = champ(state, "red:jungle").maxHp;
    champ(state, "red:top").hp *= 0.3;
    updateSightings(state);
    expect(planEngage(state, "blue")?.targetId).toBe("red:top");
  });

  it("measures the walk round a wall, not the straight line", () => {
    // 6 units apart with a wall between: 16 to walk.
    const at = { x: 12, y: 20 };
    const { state, target } = lone("blue", { top: { x: 12, y: 21.5 }, mid: { x: 12, y: 22 }, jungle: { x: 12, y: 14 } });
    place(target, at);
    updateSightings(state);
    // Fast enough that only the walk, not the gap, keeps the jungler out.
    const behind = champ(state, "blue:jungle");
    behind.stats = { ...behind.stats, ms: 4 };
    expect(clearNavLine(behind.x, behind.y, at.x, at.y)).toBe(false);
    expect(planEngage(state, "blue")?.members).toEqual(members("blue", "top", "mid"));
  });

  it("does not call a target on the edge of a tower's range, but holds a call there", () => {
    const { state, engage } = (() => {
      const made = lone();
      return { ...made, engage: planEngage(made.state, "blue")! };
    })();
    const tower = state.structures.find((s) => s.id === "red:mid:outer")!;
    // The range is 7.4: 8.2 is just outside it.
    Object.assign(tower, { alive: true, x: BASE.x, y: BASE.y - 8.2 });
    expect(planEngage(state, "blue")).toBeNull();
    expect(keepEngage(state, "blue", engage)).not.toBeNull();
    tower.y = BASE.y - 9;
    expect(planEngage(state, "blue")).not.toBeNull();
  });

  it("reads nothing from an unseen enemy", () => {
    const { state } = lone();
    // Four seconds on, only the target is still in sight.
    later(state, 40);
    updateSightings(state);
    const before = planEngage(state, "blue");
    expect(before).not.toBeNull();
    for (const role of ROLES.slice(1)) {
      const c = champ(state, `red:${role}`);
      place(c, { x: 45, y: 8 });
      Object.assign(c, { hp: c.maxHp * 3, maxHp: c.maxHp * 3, level: 10, items: ["edge"], retreating: true });
      c.cds = { Q: 999, W: 999, R: 999 };
      c.stats = { ...c.stats, atk: 999 };
    }
    expect(planEngage(state, "blue")).toEqual(before);
  });

  it("mirrors, ignores array order and leaves the state alone", () => {
    const blue = lone("blue");
    const snapshot = JSON.stringify(blue.state);
    const engage = planEngage(blue.state, "blue")!;
    expect(JSON.stringify(blue.state)).toBe(snapshot);
    const image = planEngage(lone("red").state, "red")!;
    expect(image.members).toEqual(engage.members.map((id) => id.replace("blue", "red")));
    expect([image.x, image.y]).toEqual([engage.y, engage.x]);
    expect(image.dirX).toBeCloseTo(engage.dirY, 9);
    expect(image.dirY).toBeCloseTo(engage.dirX, 9);
    const shuffled = lone("blue");
    shuffled.state.champions.reverse();
    expect(planEngage(shuffled.state, "blue")).toEqual(engage);
  });
});

describe("keepEngage", () => {
  const called = () => {
    const made = lone();
    return { ...made, engage: planEngage(made.state, "blue")! };
  };

  it("keeps a good call and follows the target", () => {
    const { state, target, engage } = called();
    later(state, 5);
    place(target, { x: 11, y: 51 });
    updateSightings(state);
    expect(keepEngage(state, "blue", engage)).toEqual({ ...engage, x: 11, y: 51 });
    expect(engage.x).toBe(BASE.x);
    expect(keepEngage(state, "blue", null)).toBeNull();
  });

  it("ends when the target is dead, or the call has run out", () => {
    const dead = called();
    dead.target.alive = false;
    expect(keepEngage(dead.state, "blue", dead.engage)).toBeNull();
    const out = called();
    later(out.state, 40);
    updateSightings(out.state);
    expect(keepEngage(out.state, "blue", out.engage)).toBeNull();
  });

  it("holds through a moment out of sight and ends when the target is gone", () => {
    const { state, target, engage } = called();
    place(target, { x: 40, y: 30 });
    later(state, 10);
    updateSightings(state);
    expect(keepEngage(state, "blue", engage)).toMatchObject({ x: BASE.x, y: BASE.y });
    later(state, 10);
    updateSightings(state);
    expect(keepEngage(state, "blue", engage)).toBeNull();
  });

  it("ends when the target is under its tower", () => {
    const { state, engage } = called();
    const tower = state.structures.find((s) => s.id === "red:mid:outer")!;
    Object.assign(tower, { alive: true, x: BASE.x, y: BASE.y - 6 });
    expect(keepEngage(state, "blue", engage)).toBeNull();
  });

  it("holds a call on odds that would not start one", () => {
    const { state, engage } = called();
    place(champ(state, "red:jungle"), { x: 12, y: 53 });
    updateSightings(state);
    champ(state, "blue:mid").hp *= 0.6;
    expect(planEngage(state, "blue")).toBeNull();
    expect(keepEngage(state, "blue", engage)).not.toBeNull();
  });

  it("does not count what our members have cast in the fight as the odds turning", () => {
    const { state, engage } = called();
    place(champ(state, "red:jungle"), { x: 12, y: 53 });
    updateSightings(state);
    for (const id of engage.members) Object.assign(champ(state, id), { hp: champ(state, id).maxHp * 0.7, cds: { Q: 99, W: 99, R: 99 } });
    expect(planEngage(state, "blue")).toBeNull();
    expect(keepEngage(state, "blue", engage)).not.toBeNull();
  });

  it("ends when the odds turn or only one ally is left", () => {
    const turned = called();
    for (const role of ["jungle", "mid", "adc"] as const) place(champ(turned.state, `red:${role}`), { x: 12, y: 53 });
    updateSightings(turned.state);
    expect(keepEngage(turned.state, "blue", turned.engage)).toBeNull();
    const fled = called();
    champ(fled.state, "blue:mid").retreating = true;
    champ(fled.state, "blue:jungle").alive = false;
    expect(keepEngage(fled.state, "blue", fled.engage)).toBeNull();
  });
});

/** Set the Tide Serpent (top side) to spawn in `inS` seconds. */
function spawning(state: MobaState, inS: number): void {
  for (const camp of state.camps) {
    if (camp.kind !== "objective") continue;
    camp.alive = false;
    camp.respawnAt = camp.archetype === "serpent" ? state.t + inS : state.t + 500;
  }
}

describe("planSetup", () => {
  const ready = (): MobaState => {
    const state = createInitialState(defaultMobaConfig(7));
    state.tick = 1200;
    state.t = 120;
    spawning(state, 30);
    return state;
  };

  it("sends three champions and a ward to the objective from 30 s before it spawns", () => {
    const state = ready();
    const setup = planSetup(state, "blue")!;
    expect(setup).toMatchObject({ campId: "objective:tide_serpent", arriveByTick: 1500 });
    expect(setup.members).toEqual(["blue:jungle", "blue:mid", "blue:support"]);
    expect(isWalkable(setup.wardAt.x, setup.wardAt.y)).toBe(true);
    const camp = state.camps.find((c) => c.id === setup.campId)!;
    expect(d(setup.wardAt, camp)).toBeLessThan(8);
    expect(d(setup.wardAt, FOUNTAIN.red)).toBeLessThan(d(camp, FOUNTAIN.red));
    expect(giveUpSide(state, "blue")).toBeNull();
    const image = planSetup(state, "red")!;
    expect(image.members).toEqual(["red:jungle", "red:mid", "red:support"]);
  });

  it("waits until 30 s before, and stops once the objective is up", () => {
    const state = ready();
    spawning(state, 31);
    expect(planSetup(state, "blue")).toBeNull();
    for (const camp of state.camps) if (camp.kind === "objective") Object.assign(camp, { alive: true, respawnAt: 1e9 });
    expect(planSetup(state, "blue")).toBeNull();
  });

  it("does not change its members as champions walk, and replaces the dead with the near side lane", () => {
    const state = ready();
    place(champ(state, "blue:top"), { x: 20.6, y: 20.6 });
    expect(planSetup(state, "blue")!.members).toEqual(["blue:jungle", "blue:mid", "blue:support"]);
    Object.assign(champ(state, "blue:mid"), { alive: false, respawnAt: state.t + 29 });
    expect(planSetup(state, "blue")!.members).toEqual(["blue:jungle", "blue:support", "blue:top"]);
    Object.assign(champ(state, "blue:mid"), { respawnAt: state.t + 3 });
    expect(planSetup(state, "blue")!.members).toContain("blue:mid");
    for (const role of ["jungle", "mid", "support"] as const) {
      Object.assign(champ(state, `blue:${role}`), { alive: false, respawnAt: state.t + 29 });
    }
    expect(planSetup(state, "blue")).toBeNull();
  });

  it("takes the objective that spawns first, and gives up the other lane for it", () => {
    const state = ready();
    for (const camp of state.camps) if (camp.archetype === "leviathan") camp.respawnAt = state.t + 20;
    expect(planSetup(state, "blue")).toMatchObject({ campId: "objective:abyssal_leviathan", arriveByTick: 1400 });
    expect(planSetup(state, "blue")!.members).toEqual(["blue:jungle", "blue:mid", "blue:support"]);
    Object.assign(champ(state, "blue:mid"), { alive: false, respawnAt: state.t + 19 });
    expect(planSetup(state, "blue")!.members).toContain("blue:adc");
    champ(state, "red:mid").kills = 9;
    expect(giveUpSide(state, "blue")).toBe("top");
  });

  it("gives up the side when far behind", () => {
    const state = ready();
    champ(state, "red:mid").kills = 6;
    expect(planSetup(state, "blue")).not.toBeNull();
    champ(state, "red:adc").kills = 1;
    expect(planSetup(state, "blue")).toBeNull();
    expect(giveUpSide(state, "blue")).toBe("bot");
    expect(planSetup(state, "red")).not.toBeNull();
    expect(giveUpSide(state, "red")).toBeNull();
    champ(state, "blue:mid").kills = 6;
    expect(planSetup(state, "blue")).not.toBeNull();
    for (const s of state.structures) if (s.team === "blue" && s.structureKind === "tower" && s.lane !== "mid") s.alive = false;
    expect(planSetup(state, "blue")).toBeNull();
    spawning(state, 40);
    expect(giveUpSide(state, "blue")).toBeNull();
  });
});

function call(state: MobaState, team: MobaTeam, at: P, dir: P, roles: Role[]): Engage {
  return {
    targetId: `${other(team)}:top`,
    x: at.x,
    y: at.y,
    dirX: dir.x,
    dirY: dir.y,
    startTick: state.tick,
    expiresTick: state.tick + 40,
    members: members(team, ...roles),
  };
}

/** Places are walkable, apart and in sight of the target; melee near it, ranged at their range behind. */
function check(state: MobaState, engage: Engage, slots: Map<string, P>): void {
  expect([...slots.keys()].sort()).toEqual(engage.members);
  const list = [...slots.entries()];
  for (const [id, p] of list) {
    const range = champ(state, id).stats.range;
    expect(isWalkable(p.x, p.y)).toBe(true);
    expect(hasLineOfSight(p.x, p.y, engage.x, engage.y)).toBe(true);
    expect(d(p, engage)).toBeGreaterThanOrEqual(1.2 - 1e-9);
    expect(d(p, engage)).toBeLessThanOrEqual(range + 1e-9);
    if (range > 3) expect(d(p, engage)).toBeGreaterThan(3);
  }
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) expect(d(list[i]![1], list[j]![1])).toBeGreaterThanOrEqual(1.2 - 1e-9);
  }
}

describe("fightSlots", () => {
  const groups: Role[][] = [
    ["top", "mid"],
    ["top", "jungle", "mid"],
    ["top", "jungle", "mid", "adc"],
    ["top", "jungle", "mid", "adc", "support"],
  ];

  it.each(groups)("fans %s %s out around a target in the open", (...roles) => {
    const state = fresh();
    const engage = call(state, "blue", BASE, { x: 1, y: 0 }, roles);
    const slots = fightSlots(state, engage);
    check(state, engage, slots);
    for (const p of slots.values()) expect(p.x).toBeGreaterThan(engage.x);
  });

  it.each(groups)("fits %s %s in at a wall", (...roles) => {
    const state = fresh();
    // The bottom lane, with the wall right under the target and the attackers told to come from there.
    const engage = call(state, "blue", { x: 30, y: 59.5 }, { x: 0, y: 1 }, roles);
    expect(isWalkable(30, 61)).toBe(false);
    check(state, engage, fightSlots(state, engage));
  });

  it.each(groups)("keeps %s %s out of the tower's range", (...roles) => {
    const state = fresh();
    const tower = state.structures.find((s) => s.id === "red:mid:outer")!;
    Object.assign(tower, { alive: true, x: 12, y: 40 });
    const engage = call(state, "blue", { x: 12, y: 48 }, { x: 0, y: -1 }, roles);
    const slots = fightSlots(state, engage);
    check(state, engage, slots);
    for (const p of slots.values()) expect(towerSafety(state, "blue", p.x, p.y).inEnemyTowerRange).toBe(false);
  });

  it("stays put from tick to tick and moves with the target", () => {
    const state = fresh();
    const engage = call(state, "blue", BASE, { x: 1, y: 0 }, ROLES);
    const slots = fightSlots(state, engage);
    later(state, 1);
    for (const c of state.champions) place(c, { x: c.x + 0.5, y: c.y });
    expect(fightSlots(state, engage)).toEqual(slots);
    for (const [id, p] of fightSlots(state, { ...engage, x: BASE.x + 0.2 })) {
      expect(p.x).toBeCloseTo(slots.get(id)!.x + 0.2, 9);
      expect(p.y).toBeCloseTo(slots.get(id)!.y, 9);
    }
  });

  it("mirrors, ignores array order and leaves the state alone", () => {
    const state = fresh();
    const snapshot = JSON.stringify(state);
    const engage = call(state, "blue", BASE, { x: 0.8, y: -0.6 }, ROLES);
    const slots = fightSlots(state, engage);
    expect(JSON.stringify(state)).toBe(snapshot);
    const image = fightSlots(state, call(state, "red", mirror(BASE), { x: -0.6, y: 0.8 }, ROLES));
    for (const [id, p] of slots) {
      const q = image.get(id.replace("blue", "red"))!;
      expect(q.x).toBeCloseTo(p.y, 9);
      expect(q.y).toBeCloseTo(p.x, 9);
    }
    state.champions.reverse();
    expect(fightSlots(state, { ...engage, members: engage.members.slice().reverse() })).toEqual(slots);
  });
});
