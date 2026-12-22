import { describe, expect, it } from "vitest";
import { laneAnchor } from "../sim/moba/ai/anchors.js";
import { towerThreatAt } from "../sim/moba/ai/micro.js";
import { diveSafety, evaluateTrade } from "../sim/moba/ai/outplay.js";
import { knownEnemies, updateSightings } from "../sim/moba/ai/perception.js";
import { buildTeamView } from "../sim/moba/ai/valuations.js";
import {
  createInitialState,
  createMobaCheckpoint,
  defaultMobaConfig,
  lanePoint,
  resumeMoba,
  runMoba,
  towerSafety,
  type MobaChampion,
  type MobaConfig,
  type MobaMinion,
  type MobaState,
} from "../sim/moba/index.js";

function champ(state: MobaState, id: string): MobaChampion {
  const c = state.champions.find((x) => x.id === id);
  if (!c) throw new Error(`missing champion ${id}`);
  return c;
}

function place(c: MobaChampion, x: number, y: number): MobaChampion {
  c.x = x;
  c.y = y;
  return c;
}

/** Both teams at home, out of each other's sight. */
function fresh(config: MobaConfig = defaultMobaConfig(7)): MobaState {
  const state = createInitialState(config);
  for (const c of state.champions) place(c, c.team === "blue" ? 4 : 60, c.team === "blue" ? 60 : 4);
  return state;
}

/** Let blue see `target` once, then walk the scout home. */
function glimpse(state: MobaState, target: MobaChampion): void {
  const scout = champ(state, "blue:support");
  const home = { x: scout.x, y: scout.y };
  place(scout, target.x, target.y + 1);
  updateSightings(state);
  place(scout, home.x, home.y);
}

function minion(id: string, team: "blue" | "red", x: number, y: number): MobaMinion {
  return {
    kind: "minion", id, team, lane: "mid", minionKind: "melee", wave: 1, s: 0.5, off: 0, x, y,
    hp: 100, maxHp: 100, atk: 5, range: 1, speed: 1, attackCd: 0, targetId: null, alive: true, goldValue: 0, xpValue: 0,
  };
}

describe("MOBA perception — sightings", () => {
  it("records seen enemies, ages them, and keeps deaths public", () => {
    const state = fresh();
    const red = place(champ(state, "red:top"), 30, 30);
    updateSightings(state);
    expect(knownEnemies(state, "blue", 60)).toEqual([]);

    state.tick = 100;
    red.hp = red.maxHp * 0.5;
    glimpse(state, red);
    state.tick = 120;
    red.hp = red.maxHp * 0.25;
    place(red, 40, 20);
    updateSightings(state);
    expect(knownEnemies(state, "blue", 3)).toEqual([
      { id: "red:top", x: 30, y: 30, hp: red.maxHp * 0.5, maxHp: red.maxHp, level: red.level, ageS: 2 },
    ]);
    expect(knownEnemies(state, "blue", 1)).toEqual([]);

    red.alive = false;
    updateSightings(state);
    expect(state.sightings.blue["red:top"]!.alive).toBe(false);
    expect(knownEnemies(state, "blue", 60)).toEqual([]);

    red.alive = true;
    updateSightings(state);
    expect(state.sightings.blue["red:top"]).toMatchObject({ alive: true, hp: red.maxHp, tick: 100 });
  });

  it("aims a gank only at an enemy that was seen", () => {
    const state = fresh();
    const red = champ(state, "red:top");
    red.hp = red.maxHp * 0.3; // the weakest enemy, so the preferred gank target
    const away = laneAnchor(state, "blue", "top", "gank");
    const inLane = lanePoint("top", 0.7);
    place(red, inLane.x, inLane.y);
    expect(laneAnchor(state, "blue", "top", "gank")).toEqual(away);
    glimpse(state, red);
    expect(laneAnchor(state, "blue", "top", "gank")).not.toEqual(away);
  });

  it("leaves an unseen enemy out of a dive check until it is seen", () => {
    const state = fresh();
    state.minions = [];
    const attacker = place(champ(state, "blue:mid"), 24, 32);
    const target = place(champ(state, "red:mid"), 34, 32);
    const lurker = champ(state, "red:support");
    const alone = diveSafety(state, attacker, target);
    place(lurker, 39, 32);
    updateSightings(state);
    expect(diveSafety(state, attacker, target)).toEqual(alone);

    glimpse(state, lurker);
    state.tick += 20;
    expect(diveSafety(state, attacker, target).enemyCount).toBe(alone.enemyCount + 1);
    state.tick += 11;
    expect(diveSafety(state, attacker, target).enemyCount).toBe(alone.enemyCount);
  });

  it("estimates enemy power from sightings, not from hidden state", () => {
    const state = fresh();
    const red = place(champ(state, "red:top"), 30, 30);
    const unseen = buildTeamView(state, "blue").enemyPower;
    red.hp = 1;
    red.level = 9;
    expect(buildTeamView(state, "blue").enemyPower).toBe(unseen);
    red.level = 1;

    glimpse(state, red);
    const seenLow = buildTeamView(state, "blue").enemyPower;
    expect(seenLow).toBeLessThan(unseen);
    red.hp = red.maxHp;
    expect(buildTeamView(state, "blue").enemyPower).toBe(seenLow);

    state.tick += 601;
    expect(buildTeamView(state, "blue").enemyPower).toBe(unseen);
    red.alive = false;
    expect(buildTeamView(state, "blue").enemyPower).toBeLessThan(seenLow);
  });
});

describe("MOBA perception — sane trades", () => {
  function duel(): { state: MobaState; blue: MobaChampion; red: MobaChampion } {
    const state = fresh();
    state.minions = [];
    const blue = place(champ(state, "blue:mid"), 24, 32);
    const red = place(champ(state, "red:mid"), 25.5, 32);
    Object.assign(red, { champ: blue.champ, level: blue.level, stats: { ...blue.stats }, hp: blue.hp, maxHp: blue.maxHp });
    return { state, blue, red };
  }

  it("weighs one extra minion lightly", () => {
    const { state, blue, red } = duel();
    const before = evaluateTrade(state, blue, red).score;
    state.minions.push(minion("m1", "blue", 23, 32));
    const delta = evaluateTrade(state, blue, red).score - before;
    expect(delta).toBeGreaterThan(0);
    expect(delta).toBeLessThanOrEqual(0.06);
  });

  it("lowers the trade threshold for aggressive champions", () => {
    const { state, blue, red } = duel();
    const { score } = evaluateTrade(state, blue, red);
    const at = (threshold: number, aggression: number) =>
      evaluateTrade(state, blue, red, { threshold, personality: { aggression } }).favorable;
    expect(at(score + 0.02, 1)).toBe(false);
    expect(at(score + 0.02, 1.1)).toBe(true);
    expect(at(score - 0.02, 0.9)).toBe(false);
  });

  it("does not count a locked ultimate as an ability on cooldown", () => {
    const { state, blue, red } = duel();
    red.level = 4;
    red.cds = { Q: 999, W: 999, R: 999 };
    expect(evaluateTrade(state, blue, red).enemyAbilitiesDown).toBe(2);
  });

  it("does not let a big wave make a 20% HP trade favourable", () => {
    const { state, blue, red } = duel();
    blue.hp = blue.maxHp * 0.2;
    red.cds = { Q: 999, W: 999, R: 999 };
    for (let i = 0; i < 4; i++) state.minions.push(minion(`m${i}`, "blue", 23, 31 + i * 0.5));
    const trade = evaluateTrade(state, blue, red);
    expect(trade.enemyCanKill).toBe(false);
    expect(trade.favorable).toBe(false);
  });
});

describe("MOBA perception — tower rules and checkpoints", () => {
  it("reads tower range from the rules", () => {
    for (const [towerRange, expected] of [[undefined, false], [9, true]] as const) {
      const config = defaultMobaConfig(7);
      if (towerRange) config.constants = { towerRange };
      const state = fresh(config);
      state.minions = [];
      const tower = state.structures.find((s) => s.id === "red:mid:outer")!;
      const x = tower.x - 8.5;
      expect(towerThreatAt(state, "blue", x, tower.y).unsafe).toBe(expected);
      expect(towerSafety(state, "blue", x, tower.y).inEnemyTowerRange).toBe(expected);
    }
  });

  it("keeps sightings byte-identical across a checkpoint resume", () => {
    const config = defaultMobaConfig(3);
    const full = runMoba(config, { noFrames: true, untilTick: 1400 });
    const checkpoint = createMobaCheckpoint(config, 900);
    expect(Object.keys(checkpoint.state.sightings.blue).length).toBeGreaterThan(0);
    const resumed = resumeMoba(config, checkpoint, { untilTick: 1400, noFrames: true });
    expect(JSON.stringify(resumed.state.sightings)).toBe(JSON.stringify(full.state.sightings));
    expect(JSON.stringify(resumed.state)).toBe(JSON.stringify(full.state));
  });
});
