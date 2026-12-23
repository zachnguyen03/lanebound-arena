import { describe, expect, it } from "vitest";
import { laneAnchor } from "../sim/moba/ai/anchors.js";
import { assessPhase, buildTeamPlan, evaluateSurvival, tickChampion, tickTeamPlanning } from "../sim/moba/ai/index.js";
import { computeDirective } from "../sim/moba/ai/jobs.js";
import { runChampionMicro, towerThreatAt } from "../sim/moba/ai/micro/index.js";
import { diveSafety, evaluateTrade, focusScore } from "../sim/moba/ai/outplay.js";
import { knownEnemies, updateSightings } from "../sim/moba/ai/perception.js";
import { buildTeamView, localFight } from "../sim/moba/ai/valuations.js";
import {
  createInitialState,
  createMobaCheckpoint,
  defaultMobaConfig,
  isNavWalkable,
  ITEMS,
  JUNGLE_OBJECTIVE_HOOK,
  lanePoint,
  resumeMoba,
  runMoba,
  towerSafety,
  visionSources,
  type CombatHooks,
  type MobaAiTrace,
  type MobaChampion,
  type MobaConfig,
  type MobaMinion,
  type MobaState,
  type MobaTeam,
} from "../sim/moba/index.js";
import { statsFor } from "../sim/moba/rules.js";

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
    const red = place(champ(state, "red:top"), 32, 32);
    updateSightings(state);
    expect(knownEnemies(state, "blue", 60)).toEqual([]);

    state.tick = 100;
    red.hp = red.maxHp * 0.5;
    glimpse(state, red);
    state.tick = 120;
    red.hp = red.maxHp * 0.25;
    place(red, 40, 24);
    updateSightings(state);
    expect(knownEnemies(state, "blue", 3)).toEqual([
      { id: "red:top", x: 32, y: 32, hp: red.maxHp * 0.5, maxHp: red.maxHp, level: red.level, ageS: 2 },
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
    const red = place(champ(state, "red:top"), 32, 32);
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

  it("does not treat an inhibitor as a shooting tower", () => {
    const state = fresh();
    state.minions = [];
    const inhibitor = state.structures.find((s) => s.id === "red:mid:inhibitor")!;
    for (const s of state.structures) if (s.team === "red" && s !== inhibitor) s.alive = false;
    const attacker = place(champ(state, "blue:mid"), inhibitor.x - 2, inhibitor.y);
    const target = place(champ(state, "red:mid"), inhibitor.x, inhibitor.y);
    expect(towerThreatAt(state, "blue", attacker.x, attacker.y).unsafe).toBe(false);
    expect(towerSafety(state, "blue", attacker.x, attacker.y).inEnemyTowerRange).toBe(false);
    expect(diveSafety(state, attacker, target).willDrawTowerAggro).toBe(false);
    expect(evaluateTrade(state, attacker, target).node).not.toBe("trade.tower_risk");
    const fight = localFight(state, "blue", attacker.x, attacker.y);
    expect([fight.underEnemyTower, fight.towerUnsafe]).toEqual([false, false]);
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

/** Where hidden enemies are moved, to stress a different kind of decision each. */
const HIDING = ["near our champions", "near our exposed nexus", "beside enemies we see"] as const;

/**
 * Change everything private about the enemies `team` cannot see, and move the
 * living ones to another unseen spot. The nearest champion of ours "remembers"
 * each one as its target, as if it had just walked into the fog.
 */
function scramble(state: MobaState, team: MobaTeam, hiding: (typeof HIDING)[number]): { base: MobaState; other: MobaState; moved: number } {
  const sources = visionSources(state, team);
  const unseen = (x: number, y: number) => sources.every((s) => Math.hypot(x - s.x, y - s.y) > s.radius + 1.5);
  const spots: Array<{ x: number; y: number }> = [];
  for (let x = 2; x <= 62; x += 1.5) {
    for (let y = 2; y <= 62; y += 1.5) if (unseen(x, y) && isNavWalkable(x, y)) spots.push({ x, y });
  }
  const allies = state.champions.filter((c) => c.team === team && c.alive);
  const seen = state.champions.filter((c) => c.team !== team && c.alive && !unseen(c.x, c.y));
  const nexus = state.structures.find((x) => x.team === team && x.structureKind === "nexus")!;
  const magnets =
    hiding === "near our exposed nexus" ? [nexus] : hiding === "beside enemies we see" && seen.length > 0 ? seen : allies;
  const base = structuredClone(state);
  const other = structuredClone(state);
  let changed = 0;
  let moved = 0;
  for (const c of other.champions) {
    if (c.team === team || (c.alive && !unseen(c.x, c.y))) continue;
    changed += 1;
    c.level = c.level >= 6 ? 1 : 9;
    c.items = c.items.length > 0 ? [] : Object.keys(ITEMS).slice(0, 3);
    c.stats = statsFor(c.champ, c.level, c.items);
    const hpShare = c.hp > c.maxHp * 0.5 ? 0.06 : 1;
    c.maxHp = c.stats.hp;
    c.cds = c.cds.R > state.t ? { Q: 0, W: 0, R: 0 } : { Q: 999, W: 999, R: 999 };
    c.statuses = [{ kind: "stun", until: state.t + 5, value: 0 }];
    c.gold += 4000;
    c.goldEarned += 4000;
    c.xp += 500;
    c.cs += 50;
    c.buffs = c.buffs.length > 0 ? [] : [
      { kind: "ember_fervor", name: "Ember Fervor", sourceId: "x", acquiredAt: state.t, expiresAt: state.t + 90, atkMult: 1.5, powMult: 1.5, cdrBonus: 0.2, asBonus: 0.3 },
    ];
    const recalling = c.recallStartTick !== null;
    c.recallStartTick = recalling ? null : state.tick;
    c.recallEndTick = recalling ? null : state.tick + 80;
    c.retreating = !c.retreating;
    c.job = c.job === "push" ? "gank" : "push";
    c.jobTargetId = c.jobTargetId ? null : (allies[0]?.id ?? null);
    c.autoCd = state.t + 3;
    c.lastDamagedTick = state.t - c.lastDamagedTick < 2.5 ? -1000 : state.t;
    if (!c.alive) continue;
    c.hp = c.maxHp * hpShare;
    const near = magnets[changed % Math.max(1, magnets.length)] ?? c;
    const from = (p: { x: number; y: number }) => Math.hypot(p.x - near.x, p.y - near.y);
    const spot = spots.filter((p) => Math.hypot(p.x - c.x, p.y - c.y) > 3).sort((a, b) => from(a) - from(b))[0];
    if (!spot) continue;
    place(c, spot.x, spot.y);
    moved += 1;
    const nearest = allies.slice().sort((a, b) => Math.hypot(a.x - spot.x, a.y - spot.y) - Math.hypot(b.x - spot.x, b.y - spot.y))[0];
    if (nearest) for (const s of [base, other]) champ(s, nearest.id).jobTargetId = c.id;
  }
  return { base, other, moved };
}

/** Everything `team` concludes and does in one AI tick. Enemies do not act. */
function decide(state: MobaState, team: MobaTeam): Record<string, unknown> {
  const events: unknown[] = [];
  const emit = (type: string, payload: Record<string, unknown>) => events.push({ type, ...payload });
  const hooks: CombatHooks = {
    emit,
    onChampionDeath: (victim) => void (victim.alive = false),
    onMinionDeath: (m) => void (m.alive = false),
    onStructureDeath: (s) => void (s.alive = false),
    onChampionHitChampion: () => undefined,
    onRecallInterrupted: () => undefined,
  };
  const trace: MobaAiTrace[] = [];
  const own = () => state.champions.filter((c) => c.team === team && c.alive);
  const phase = assessPhase(state, team);
  const plan = buildTeamPlan(state, team, { hook: JUNGLE_OBJECTIVE_HOOK });
  const survival = own().map((c) => evaluateSurvival(state, c));
  tickTeamPlanning(state, team, trace, { objectiveHook: JUNGLE_OBJECTIVE_HOOK });
  const directives = own().map((c) => tickChampion(state, c, hooks, trace));
  return {
    phase,
    plan,
    survival,
    trace,
    directives,
    events,
    ai: state.teams[team],
    champions: state.champions.filter((c) => c.team === team),
  };
}

describe("MOBA perception — fog", () => {
  it("a team's decisions do not depend on enemy champions it cannot see", () => {
    const differences: string[] = [];
    let moved = 0;
    for (const seed of [3, 11, 20261221]) {
      const config = defaultMobaConfig(seed);
      let checkpoint = createMobaCheckpoint(config, 900);
      for (const tick of [900, 1650, 2400, 3900, 5400]) {
        if (tick > checkpoint.tick) {
          const { state } = resumeMoba(config, checkpoint, { untilTick: tick, noFrames: true });
          checkpoint = { version: 1, state, tick: state.tick };
        }
        for (const team of ["blue", "red"] as const) {
          for (const [due, hiding] of [false, true].flatMap((d) => HIDING.map((h) => [d, h] as const))) {
            const state = structuredClone(checkpoint.state);
            state.tick += 1;
            state.t = state.tick / 10;
            updateSightings(state);
            state.teams[team].nextStrategyTick = state.teams[team].nextAssignmentTick = state.tick + (due ? 0 : 100);
            if (hiding === "near our exposed nexus") {
              for (const x of state.structures) if (x.structureKind === "nexus") x.exposed = true;
            }
            const { base, other, moved: hidden } = scramble(state, team, hiding);
            moved += hidden;
            const a = decide(base, team);
            const b = decide(other, team);
            for (const key of Object.keys(a)) {
              if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) {
                differences.push(`seed ${seed} tick ${tick} ${team}${due ? " reassigning" : ""}, hidden ${hiding}: ${key}`);
              }
            }
          }
        }
      }
    }
    expect(moved).toBeGreaterThan(200); // guard against a vacuous pass: living hidden enemies we relocated
    expect(differences).toEqual([]);
  });
});

// Situations the sweep above rarely reaches.
describe("MOBA perception — fog, specific decisions", () => {
  it("does not treat an unseen enemy as a threat to the exposed nexus", () => {
    const state = fresh();
    const nexus = state.structures.find((s) => s.team === "blue" && s.structureKind === "nexus")!;
    for (const s of state.structures) {
      if (s.structureKind === "nexus") s.exposed = true;
      // Both sides' towers, or blue is far behind on the score and contests no objective.
      else s.alive = false;
    }
    nexus.hp = nexus.maxHp * 0.2;
    state.camps.find((c) => c.kind === "objective")!.alive = true;
    // 12 units up the mid lane: outside the nexus's sight.
    const attacker = place(champ(state, "red:mid"), nexus.x + 8.49, nexus.y - 8.49);
    const defender = champ(state, "blue:mid");
    defender.job = "group";
    defender.calledTick = -100; // called long ago: teamwork delays following a fresh call
    const enemyNexus = state.structures.find((s) => s.team === "red" && s.structureKind === "nexus")!;
    const read = () => {
      enemyNexus.exposed = true;
      const mode = assessPhase(state, "blue").closeoutMode;
      enemyNexus.exposed = false; // otherwise a group job heads straight for it
      return [mode, computeDirective(state, defender).node];
    };
    expect(read()).toEqual(["race", "jobs.group.objective"]);
    glimpse(state, attacker);
    expect(read()).toEqual(["defend", "jobs.group.rally"]);
  });

  it("scores a target as isolated until its hidden escort is seen", () => {
    const state = fresh();
    const c = place(champ(state, "blue:mid"), 24, 38);
    const target = place(champ(state, "red:mid"), 31, 38);
    const escort = champ(state, "red:adc");
    const alone = focusScore(state, c, target).score;
    place(escort, 36, 38);
    expect(focusScore(state, c, target).score).toBe(alone);
    glimpse(state, escort);
    expect(focusScore(state, c, target).score).toBeLessThan(alone);
  });

  it("does not spend an ultimate because of enemies it cannot see", () => {
    for (const seen of [false, true]) {
      const state = fresh();
      state.minions = [];
      const c = place(champ(state, "blue:mid"), 24, 38);
      const target = place(champ(state, "red:mid"), 31, 38);
      const escort = place(champ(state, "red:adc"), 36, 38);
      c.level = target.level = 5;
      c.cds = { Q: 999, W: 999, R: 0 };
      if (seen) glimpse(state, escort);
      const casts: unknown[] = [];
      const hooks: CombatHooks = {
        emit: (type, payload) => void (type === "ability_cast" && casts.push(payload.skill)),
        onChampionDeath: () => undefined,
        onMinionDeath: () => undefined,
        onStructureDeath: () => undefined,
        onChampionHitChampion: () => undefined,
        onRecallInterrupted: () => undefined,
      };
      c.job = "push";
      c.jobLane = "mid";
      const directive = {
        anchorX: c.x, anchorY: c.y, mode: "push" as const, allowStructure: false,
        holdStill: false, startedRecall: false, lane: "mid" as const,
      };
      runChampionMicro(state, c, directive, hooks);
      expect(casts).toEqual(seen ? ["R"] : []);
    }
  });
});
