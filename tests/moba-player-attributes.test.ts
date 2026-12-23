/** The player attributes through the live call sites. The rules themselves are pinned in moba-player-skill.test.ts. */
import { describe, expect, it } from "vitest";
import { computeDirective } from "../sim/moba/ai/jobs.js";
import { tickChampion } from "../sim/moba/ai/index.js";
import { runChampionMicro } from "../sim/moba/ai/micro/index.js";
import { buildContext } from "../sim/moba/ai/micro/context.js";
import { spacePhase } from "../sim/moba/ai/micro/spacing.js";
import { focusScore } from "../sim/moba/ai/outplay.js";
import { judgement } from "../sim/moba/ai/skill.js";
import { moveHero } from "../sim/moba/ai/micro/movement.js";
import { refreshBuffedChampionStats } from "../sim/moba/camps.js";
import { castAbility, type CombatHooks } from "../sim/moba/combat.js";
import {
  createInitialState,
  createMobaCheckpoint,
  defaultMobaConfig,
  lanePoint,
  resumeMoba,
  runMoba,
  type MobaChampion,
  type MobaConfig,
  type MobaState,
} from "../sim/moba/index.js";
import type { PlayerAttrs } from "../sim/types.js";

const KEYS = ["aim", "reflexes", "execution", "decision", "positioning", "teamwork"] as const;
const all = (v: number): PlayerAttrs => Object.fromEntries(KEYS.map((k) => [k, v])) as unknown as PlayerAttrs;
const team = (v: number): PlayerAttrs[] => Array.from({ length: 5 }, () => all(v));
const config = (blue?: PlayerAttrs[], red?: PlayerAttrs[]): MobaConfig => {
  const base = defaultMobaConfig(7);
  return { ...base, blue: { ...base.blue, players: blue }, red: { ...base.red, players: red } };
};

const HOME = lanePoint("mid", 0.4);
const DOWN = { x: -Math.SQRT1_2, y: Math.SQRT1_2 };
const FOREVER = 1e9;

/** Blue mid and red adc on open ground, everyone else dead, no waves and no camps. */
function duel(): { state: MobaState; blue: MobaChampion; red: MobaChampion } {
  const state = createInitialState(config());
  Object.assign(state, { t: 100, tick: 1000, nextWaveTick: FOREVER, camps: [] });
  const find = (id: string): MobaChampion => state.champions.find((c) => c.id === id)!;
  const blue = find("blue:mid");
  const red = find("red:adc");
  for (const c of state.champions) if (c !== blue && c !== red) Object.assign(c, { alive: false, hp: 0, respawnAt: FOREVER });
  Object.assign(blue, { x: HOME.x, y: HOME.y });
  Object.assign(red, { champ: "huntress", x: HOME.x - DOWN.x * 6, y: HOME.y - DOWN.y * 6 });
  for (const c of [blue, red]) Object.assign(c, { lastX: c.x, lastY: c.y, prevX: c.x, prevY: c.y });
  return { state, blue, red };
}

const stub: CombatHooks = {
  emit: () => undefined,
  onChampionDeath: () => undefined,
  onMinionDeath: () => undefined,
  onStructureDeath: () => undefined,
  onChampionHitChampion: () => undefined,
  onRecallInterrupted: () => undefined,
};

/** A line shot from red, on its way to blue mid. */
function shoot(state: MobaState, red: MobaChampion): void {
  state.projectiles.push({
    id: "shot", team: "red", sourceId: red.id, champ: "huntress", kind: "skill", skill: "Q", x: red.x, y: red.y,
    dx: DOWN.x, dy: DOWN.y, speed: 16, width: 0.5, remaining: 8, targetId: null, hitIds: [], damage: 50,
  });
}

describe("player attributes in a match", () => {
  it("lets 90 reflexes sidestep a line shot that 10 walk into, from the same state", () => {
    const run = (reflexes: number): boolean => {
      const { state, blue, red } = duel();
      blue.attrs = { ...all(50), reflexes };
      for (const c of [blue, red]) Object.assign(c, { autoCd: FOREVER, cds: { Q: FOREVER, W: FOREVER, R: FOREVER } });
      // Fired from ahead, so the victim's ordinary walk down the lane keeps it in the line.
      Object.assign(red, { x: HOME.x + DOWN.x * 5.5, y: HOME.y + DOWN.y * 5.5 });
      Object.assign(red, { lastX: red.x, lastY: red.y, prevX: red.x, prevY: red.y });
      red.cds.Q = 0;
      expect(castAbility(state, red, "Q", blue.id, stub)).toBe(true);
      const r = resumeMoba(config(), { version: 1, state, tick: state.tick }, { untilTick: state.tick + 14, noFrames: true });
      return r.events.some((e) => e.type === "ability_hit" && e.target_id === blue.id);
    };
    expect(run(10)).toBe(true);
    expect(run(90)).toBe(false);
  });

  it("does not walk back into a shot it has noticed, and does walk into one it has not", () => {
    const stepTowardsLane = (reflexes: number): number => {
      const { state, blue, red } = duel();
      blue.attrs = { ...all(50), reflexes };
      shoot(state, red);
      // Just outside the shot's corridor, asked to walk to its middle.
      blue.x += 0.8 * DOWN.y;
      blue.y -= 0.8 * DOWN.x;
      state.tick += 3; // long enough for a 99 to have noticed, not a 1
      moveHero(state, blue, HOME.x, HOME.y);
      // How far the champion now stands to the side of the shot's line.
      return Math.abs((blue.y - red.y) * DOWN.x - (blue.x - red.x) * DOWN.y);
    };
    // Noticed, it steps along the corridor or away, never into it; unnoticed, straight in.
    expect(stepTowardsLane(99)).toBeGreaterThanOrEqual(0.75 - 1e-6); // the corridor's edge
    expect(stepTowardsLane(1)).toBeLessThan(0.75);
  });

  it("aims line shots better with more aim, and hits a walking target more often", () => {
    const measure = (aim: number): { error: number; hits: number } => {
      let error = 0;
      let hits = 0;
      const n = 200;
      for (let i = 0; i < n; i++) {
        const { state, blue, red } = duel();
        state.tick = 1000 + i * 7;
        // Blue is the walking target, red's huntress the shooter.
        red.attrs = { ...all(50), aim };
        Object.assign(red, { level: 1, job: "push", autoCd: FOREVER, cds: { Q: 0, W: FOREVER, R: FOREVER } });
        const speed = 2.8;
        const v = { x: DOWN.y * speed, y: -DOWN.x * speed };
        Object.assign(blue, { prevX: blue.x - v.x * 0.1, prevY: blue.y - v.y * 0.1 });
        Object.assign(red, { x: blue.x - DOWN.x * 5.5, y: blue.y - DOWN.y * 5.5 });
        Object.assign(red, { lastX: red.x, lastY: red.y, prevX: red.x, prevY: red.y });
        runChampionMicro(state, red, { anchorX: red.x, anchorY: red.y, mode: "push", allowStructure: false, holdStill: false, startedRecall: false, lane: "mid", formation: { x: 0, y: 0 } } as never, stub);
        const cast = state.pendingCasts[0]!;
        expect(cast?.sourceId).toBe(red.id);
        const d = Math.hypot(cast.aimX - red.x, cast.aimY - red.y);
        const u = { x: (cast.aimX - red.x) / d, y: (cast.aimY - red.y) / d };
        // Where the target really is when the shot gets to it, if it keeps walking.
        const after = cast.releaseAt - state.t + Math.hypot(blue.x - red.x, blue.y - red.y) / 16;
        const at = { x: blue.x + v.x * after, y: blue.y + v.y * after };
        const off = Math.abs((at.y - red.y) * u.x - (at.x - red.x) * u.y);
        error += off / n;
        hits += off <= 0.65 ? 1 / n : 0;
      }
      return { error, hits };
    };
    const [a20, a50, a80] = [20, 50, 80].map(measure);
    expect(a20!.error).toBeGreaterThan(a50!.error);
    expect(a50!.error).toBeGreaterThan(a80!.error);
    expect(measure(95).hits).toBeGreaterThan(measure(70).hits);
  });

  it("attacks sooner after a cast with more execution", () => {
    const attacks = (execution: number): boolean => {
      const { state, blue, red } = duel();
      blue.attrs = { ...all(50), execution };
      Object.assign(blue, { champ: "huntress", autoCd: 0, cds: { Q: FOREVER, W: FOREVER, R: FOREVER }, castLockUntil: state.t - 0.2 });
      Object.assign(red, { x: blue.x + DOWN.x * 2, y: blue.y + DOWN.y * 2 });
      Object.assign(red, { lastX: red.x, lastY: red.y, prevX: red.x, prevY: red.y });
      runChampionMicro(state, blue, { anchorX: blue.x, anchorY: blue.y, mode: "fight", allowStructure: false, holdStill: false, startedRecall: false, lane: "mid", formation: { x: 0, y: 0 } } as never, stub);
      return blue.autoCd > state.t;
    };
    expect(attacks(99)).toBe(true);
    expect(attacks(1)).toBe(false);
  });

  it("follows a team job later with less teamwork", () => {
    const jobAt = (teamwork: number, ticks: number): string | undefined => {
      const { state, blue } = duel();
      blue.attrs = { ...all(50), teamwork };
      Object.assign(blue, { job: "group", jobLane: "mid", calledTick: state.tick - ticks });
      return computeDirective(state, blue).node;
    };
    expect(jobAt(99, 5)).toContain("group");
    expect(jobAt(1, 5)).not.toContain("group");
    expect(jobAt(1, 25)).toContain("group");
  });

  it("never misreads a fight further at 80 decision than at 40, and both look every tick", () => {
    const { state, blue } = duel();
    for (let tick = 0; tick < 300; tick++) {
      state.tick = tick;
      const off = (decision: number): number => judgement(state, { ...blue, attrs: { ...all(50), decision } }) - 1;
      expect(Math.abs(off(80))).toBeLessThanOrEqual(Math.abs(off(40)));
      expect(off(80) * off(40)).toBeGreaterThanOrEqual(0);
    }
    // Clear danger is answered at once, on any tick.
    for (let tick = 1000; tick < 1010; tick++) {
      const d = duel();
      d.state.tick = tick;
      d.blue.attrs = { ...all(50), decision: 1 };
      d.blue.hp = d.blue.maxHp * 0.1;
      Object.assign(d.red, { x: d.blue.x + DOWN.x * 3, y: d.blue.y + DOWN.y * 3 });
      tickChampion(d.state, d.blue, stub);
      expect(d.blue.retreating).toBe(true);
    }
  });

  it("keeps its distance more reliably at 80 positioning than at 40", () => {
    const backsOff = (positioning: number, tick: number, past: number): boolean => {
      const { state, blue, red } = duel();
      state.tick = tick;
      blue.champ = "huntress";
      blue.attrs = { ...all(50), positioning };
      // `past` units beyond the reach a player should keep clear of.
      const near = Math.max(red.stats.range + 0.9, 3.2) + past;
      Object.assign(red, { x: blue.x + DOWN.x * near, y: blue.y + DOWN.y * near });
      const directive = { anchorX: blue.x, anchorY: blue.y, mode: "farm", allowStructure: false, holdStill: false, startedRecall: false, lane: "mid" } as never;
      return spacePhase(buildContext(state, blue, directive, stub), { baiting: false } as never);
    };
    let at40 = 0;
    let at80 = 0;
    for (let tick = 0; tick < 1200; tick += 30) {
      // Never the safer one: not even by backing off from further out than needed.
      if (backsOff(40, tick, 0.1)) expect(backsOff(80, tick, 0.1)).toBe(true);
      const [poor, good] = [backsOff(40, tick, -0.1), backsOff(80, tick, -0.1)];
      if (poor) expect(good).toBe(true);
      at40 += Number(poor);
      at80 += Number(good);
    }
    expect(at80).toBeGreaterThan(at40);
  });

  it("joins a teammate's target later with less teamwork", () => {
    const joins = (teamwork: number): boolean => {
      const { state, blue, red } = duel();
      blue.attrs = { ...all(50), teamwork };
      const ally = state.champions.find((c) => c.id === "blue:top")!;
      Object.assign(ally, { alive: true, hp: ally.maxHp, jobTargetId: red.id, targetSinceTick: state.tick - 5 });
      return focusScore(state, blue, red, {}).reasons.includes("1 ally focus");
    };
    expect(joins(99)).toBe(true);
    expect(joins(1)).toBe(false);
  });

  // An attribute that is connected but never reached leaves the match as it was.
  it.each(KEYS)("changes a match through %s alone", (key) => {
    const play = (v: number) => runMoba(config(Array.from({ length: 5 }, () => ({ ...all(50), [key]: v }))), { untilTick: 3600, noFrames: true }).state;
    const places = (s: MobaState) => JSON.stringify(s.champions.map((c) => [c.x, c.y, c.hp]));
    expect(places(play(99))).not.toBe(places(play(1)));
  }, 60_000);

  it("changes no stats field, whatever the attributes", () => {
    const stats = (s: MobaState) => s.champions.map((c) => c.stats);
    expect(stats(createInitialState(config(team(99), team(1))))).toEqual(stats(createInitialState(config())));
    // Later in a match, stats are still what level, items and buffs alone give.
    const state = runMoba(config(team(99), team(1)), { untilTick: 3000, noFrames: true }).state;
    for (const c of state.champions) {
      const rebuilt = structuredClone(c);
      rebuilt.attrs = all(50);
      refreshBuffedChampionStats(state, rebuilt);
      expect(rebuilt.stats).toEqual(c.stats);
    }
  }, 60_000);

  it("clamps attributes and reads anything missing as 50", () => {
    const short = [{ ...all(500), decision: -3, teamwork: NaN }, { aim: 70 } as PlayerAttrs];
    const state = createInitialState(config(short));
    const attrs = (id: string) => state.champions.filter((c) => c.id.startsWith(id)).map((c) => c.attrs);
    expect(attrs("blue")[0]).toEqual({ ...all(99), decision: 1, teamwork: 50 });
    expect(attrs("blue")[1]).toEqual({ ...all(50), aim: 70 });
    expect(attrs("blue").slice(2)).toEqual([all(50), all(50), all(50)]);
    expect(attrs("red")).toEqual(team(50));
  });

  it("resumes a checkpoint identically", () => {
    const c = config(team(90), team(20));
    const full = runMoba(c, { untilTick: 3000, noFrames: true }).state;
    const resumed = resumeMoba(c, createMobaCheckpoint(c, 1500), { untilTick: 3000, noFrames: true }).state;
    expect(JSON.stringify(resumed)).toBe(JSON.stringify(full));
  }, 60_000);
});
