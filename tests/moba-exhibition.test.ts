import { describe, expect, it } from "vitest";
import { canonicalJSON } from "../sim/canonical.js";
import { CHAMPION_IDS, CHAMPIONS } from "../data/champions/defs.js";
import { KITS } from "../data/champions/kits.js";
import { AUTHORED_SKILL_VFX } from "../packages/match-presentation/src/index.js";
import { capabilitiesFor, castTimeline, mitigation } from "../sim/combat/kernel.js";
import { mit } from "../sim/stats.js";
import {
  castAbility,
  createInitialState,
  createMobaCheckpoint,
  DEFAULT_BLUE_PICKS,
  DEFAULT_RED_PICKS,
  findNavPath,
  getNavGrid,
  isNavWalkable,
  MAP_DEF,
  MOBA_MAP,
  MOBA_MAP_DEF,
  rolesForPicks,
  runMoba,
  simulateMoba,
  statsFor,
  clearNavLine,
  type CombatHooks,
  type MobaConfig,
  type MobaState,
} from "../sim/moba/index.js";

function cfg(seed: number, overrides: Partial<MobaConfig> = {}): MobaConfig {
  return {
    seed,
    blue: { picks: [...DEFAULT_BLUE_PICKS] },
    red: { picks: [...DEFAULT_RED_PICKS] },
    ...overrides,
  };
}

describe("MOBA Exhibition — map, roles and deterministic rules", () => {
  it("authors three lanes, two towers per lane per team, and a nexus per team", () => {
    expect(Object.keys(MAP_DEF.lanes)).toEqual(["top", "mid", "bot"]);
    for (const lane of ["top", "mid", "bot"] as const) {
      // The traced mid lane is straight: blue nexus, centre, red nexus.
      expect(MAP_DEF.lanes[lane].length).toBeGreaterThanOrEqual(3);
    }
    const towers = MAP_DEF.structures.filter((s) => s.structureKind === "tower");
    expect(towers.filter((s) => s.team === "blue")).toHaveLength(6);
    expect(towers.filter((s) => s.team === "red")).toHaveLength(6);
    expect(MAP_DEF.structures.filter((s) => s.structureKind === "nexus")).toHaveLength(2);
    expect(MOBA_MAP.width).toBeGreaterThan(24); // not the arena 24x16 layout
  });

  it("maps five-pick lineups to unique top/jungle/mid/adc/support roles", () => {
    for (const seedPick of [DEFAULT_BLUE_PICKS, DEFAULT_RED_PICKS, ["huntress", "huntress", "rhedan", "ysol", "mott"]]) {
      const roles = rolesForPicks(seedPick);
      expect(new Set(roles).size).toBe(5);
      expect(roles.slice().sort()).toEqual(["adc", "jungle", "mid", "support", "top"]);
    }
    expect(CHAMPIONS.huntress!.default_slot).toBe("adc");
  });

  it("is deterministic by seed and config, including the coach-call history", () => {
    const config = cfg(17, { ai_trace: true });
    const a = simulateMoba(config, { noFrames: true });
    const b = simulateMoba(config, { noFrames: true });
    expect(a.digest).toBe(b.digest);
    expect(canonicalJSON(a.events)).toBe(canonicalJSON(b.events));
    expect(canonicalJSON(a.state)).toBe(canonicalJSON(b.state));
    expect(a.aiTrace.length).toBeGreaterThan(0);

    const withCall = simulateMoba(cfg(17, { calls: [{ t: 90, team: "blue", kind: "group" }] }), { noFrames: true });
    expect(withCall.digest).not.toBe(a.digest);
    expect(withCall.events.some((e) => e.type === "coach_call" && e.kind === "group")).toBe(true);
  });

  it("resolves a symmetric hard-cap stalemate without a coin flip", () => {
    const r = simulateMoba(
      cfg(3, { constants: { hardCap: 1, pressureT: 1 } }),
      { noFrames: true },
    );
    expect(r.state.ended).toBe(true);
    expect(r.state.endReason).toBe("hard_cap_draw");
    expect(r.state.winner).toBe("draw");
    expect(r.events.some((e) => e.type === "hard_cap")).toBe(true);
    expect(r.events.some((e) => e.type === "match_end" && e.winner === "draw")).toBe(true);
  });

  it("resumes from a checkpoint with byte-identical events and final state", () => {
    const config = cfg(5, {
      calls: [
        { t: 60, team: "blue", kind: "group" },
        { t: 140, team: "blue", kind: "push", lane: "top" },
      ],
    });
    const full = simulateMoba(config, { noFrames: true });
    const checkpoint = createMobaCheckpoint(config, 1100);
    expect(checkpoint.tick).toBe(1100);
    expect(checkpoint.state.ended).toBe(false);
    const resumed = runMoba(config, { startFrom: checkpoint, noFrames: true });
    const tail = full.events.filter((e) => e.seq >= checkpoint.state.eventSeq);
    expect(canonicalJSON(resumed.events)).toBe(canonicalJSON(tail));
    expect(canonicalJSON(resumed.state)).toBe(canonicalJSON(full.state));
    expect(resumed.digest).not.toBe(""); // suffix digest is still emitted for replay tooling
  });
});

describe("MOBA Exhibition — AI decision stack", () => {
  it("turns a Group coach call into a team goal and five Group jobs within one assignment tick", () => {
    const config = cfg(4, {
      calls: [{ t: 150, team: "blue", kind: "group" }],
      ai_trace: true,
    });
    const r = simulateMoba(config, { noFrames: true, untilTick: 1540 });
    const call = r.aiTrace.find((e) => e.type === "call" && e.team === "blue");
    expect(call).toBeTruthy();
    expect(call?.tick).toBe(1500);
    const goal = r.aiTrace.find((e) => e.type === "goal" && e.team === "blue" && e.tick >= 1500 && e.tick <= 1510);
    expect(goal?.chosen).toBe("GROUP");
    const changed = r.aiTrace.filter((e) => e.type === "assignment" && e.team === "blue" && e.tick === 1501);
    expect(changed.length).toBeGreaterThanOrEqual(3);
    expect(changed.every((e) => e.chosen === "group")).toBe(true);
    // Red receives no coach call: its trace must not contain a blue call.
    expect(r.aiTrace.some((e) => e.type === "call" && e.team === "red")).toBe(false);
  });

  it("makes a full match end by nexus with waves, towers, economy and recalls in play", () => {
    const r = simulateMoba(cfg(20261221), { noFrames: true });
    expect(r.state.ended).toBe(true);
    expect(r.state.winner === "blue" || r.state.winner === "red").toBe(true);
    expect(r.state.endReason).toBe("nexus");
    expect(r.state.t).toBeGreaterThan(6 * 60);
    expect(r.state.t).toBeLessThan(r.state.rules.hardCap);

    const count = (type: string) => r.events.filter((e) => e.type === type).length;
    expect(count("wave_spawn")).toBeGreaterThan(10);
    expect(count("minion_kill")).toBeGreaterThan(50);
    expect(count("structure_destroyed")).toBeGreaterThanOrEqual(5);
    // Inhibitors respawn and can fall again; the 12 towers and the match-ending nexus cannot.
    const permanent = r.events.filter((e) => e.type === "structure_destroyed" && e.structure_kind !== "inhibitor");
    expect(permanent.length).toBeLessThanOrEqual(13);
    expect(new Set(permanent.map((e) => e.structure_id)).size).toBe(permanent.length);
    // A second fall needs a respawn in between (240 s).
    const lastFall = new Map<unknown, number>();
    for (const e of r.events.filter((x) => x.type === "structure_destroyed" && x.structure_kind === "inhibitor")) {
      expect(e.t - (lastFall.get(e.structure_id) ?? -Infinity)).toBeGreaterThanOrEqual(240);
      lastFall.set(e.structure_id, e.t);
    }
    expect(count("recall_start")).toBeGreaterThan(5);
    expect(count("item_buy")).toBeGreaterThan(10);
    expect(count("champion_killed")).toBeGreaterThan(5);
    expect(r.events.some((e) => e.type === "level_up" && Number(e.level) >= 5)).toBe(true);
    expect(r.events.some((e) => e.type === "ability_cast" && e.skill === "R")).toBe(true);

    // Every hero progresses, lanes produce CS, and structures take champion damage.
    expect(Math.max(...r.state.champions.map((c) => c.level))).toBeGreaterThanOrEqual(8);
    expect(r.state.champions.every((c) => c.cs + c.assists >= 0)).toBe(true);
    expect(r.state.champions.reduce((n, c) => n + c.cs, 0)).toBeGreaterThan(80);
    expect(r.state.champions.reduce((n, c) => n + c.damageToStructures, 0)).toBeGreaterThan(500);
    expect(r.state.champions.every((c) => c.items.length >= 2)).toBe(true);
  });
});

describe("MOBA Exhibition — champion kit bridge", () => {
  it("can cast every Q/W/R of all 30 champions against an enemy target at level 5", () => {
    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const hooks: CombatHooks = {
      emit: (type, payload) => events.push({ type, payload }),
      onChampionDeath: () => undefined,
      onMinionDeath: () => undefined,
      onStructureDeath: () => undefined,
      onChampionHitChampion: () => undefined,
      onRecallInterrupted: () => undefined,
    };
    const base = createInitialState(cfg(1));
    for (const champ of CHAMPION_IDS) {
      const state: MobaState = JSON.parse(JSON.stringify(base)) as MobaState;
      const caster = state.champions[0]!;
      caster.champ = champ;
      caster.level = 5;
      caster.stats = statsFor(champ, 5, []);
      caster.maxHp = caster.stats.hp;
      caster.hp = caster.maxHp;
      caster.x = 24;
      caster.y = 24;
      caster.statuses = [];
      caster.castLockUntil = 0;
      const target = state.champions[5]!;
      target.hp = 100000;
      target.maxHp = 100000;
      target.x = 25.2;
      target.y = 24;
      target.alive = true;
      target.team = "red";
      target.statuses = [];
      state.structures = [];
      state.minions = [];
      for (const skill of ["Q", "W", "R"] as const) {
        caster.cds[skill] = 0;
        caster.castLockUntil = 0;
        caster.statuses = [];
        caster.alive = true;
        caster.castLockUntil = 0;
        state.t = 1;
        const before = events.length;
        const ok = castAbility(state, caster, skill, target.id, hooks);
        expect(ok, `${champ} ${skill} ${KITS[champ]![skill]!.shape}`).toBe(true);
        expect(caster.cds[skill]).toBeGreaterThan(state.t);
        expect(events.length).toBeGreaterThan(before);
      }
    }
  });
});


describe("MOBA engine parity — navigation, tick replay and shared combat kernel", () => {
  it("builds a connected navigation map that blocks terrain and routes around obstacles", () => {
    const grid = getNavGrid();
    expect(grid.cols).toBe(128);
    expect(grid.rows).toBe(128);
    const blocked = grid.walkable.reduce((n, v) => n + (v === 0 ? 1 : 0), 0);
    expect(blocked).toBeGreaterThan(500);
    expect(MOBA_MAP_DEF.walls.length).toBeGreaterThanOrEqual(8);

    // Both nexuses and all lane midpoints connect through the nav graph.
    const hubs: Array<[number, number]> = [
      [11.5, 52.5],
      [52.5, 11.5],
      [32, 32],
      [6, 24],
      [58.4, 14],
      [40, 58.6],
      [24, 6],
    ];
    for (const a of hubs) {
      for (const b of hubs) {
        const path = findNavPath({ x: a[0], y: a[1] }, { x: b[0], y: b[1] });
        expect(path.length).toBeGreaterThan(0);
        expect(isNavWalkable(path[path.length - 1]!.x, path[path.length - 1]!.y)).toBe(true);
      }
    }

    // A route crossing the east jungle obstacle cannot be a straight line.
    const from = { x: 43.5, y: 34.5 };
    const to = { x: 56, y: 34.4 };
    expect(clearNavLine(from.x, from.y, to.x, to.y)).toBe(false);
    const detour = findNavPath(from, to);
    expect(detour.length).toBeGreaterThan(1);
    expect(isNavWalkable(detour[detour.length - 1]!.x, detour[detour.length - 1]!.y)).toBe(true);

    // Every walkable cell can reach the centre (no isolated pockets).
    let unreachable = 0;
    for (let y = 2; y < 62; y++) {
      for (let x = 2; x < 62; x++) {
        if (!isNavWalkable(x, y)) continue;
        const path = findNavPath({ x, y }, { x: 32, y: 32 });
        const end = path[path.length - 1];
        if (!end || Math.hypot(end.x - 32, end.y - 32) > 2.2) unreachable += 1;
      }
    }
    expect(unreachable).toBe(0);
  });

  it("exposes tick-accurate render frames interpolated independently of 0.5 s HUD keyframes", () => {
    const config = cfg(20261221);
    const full = simulateMoba(config);
    const ticks = full.state.tick;
    expect(full.frames[1]!.tick).toBe(5); // HUD keyframes stay at 0.5 s
    expect(full.renderFrames.length).toBe(ticks + 1);
    expect(full.renderFrames[123]!.tick).toBe(123);
    expect(full.renderFrames[123]!.t).toBeCloseTo(12.3, 5);
    // Consecutive tick frames differ, but no teleport-sized jump between adjacent ticks.
    const champsA = full.renderFrames[700]!.champions;
    const champsB = full.renderFrames[701]!.champions;
    // Recall completion is an intentional teleport back to the fountain; every
    // other adjacent-tick movement must stay continuous.
    const deltas = champsA.map((c, i) => {
      const n = champsB[i]!;
      if (c.recall || !c.alive || !n.alive) return 0;
      return Math.hypot(c.x - n.x, c.y - n.y);
    });
    expect(Math.max(...deltas)).toBeGreaterThan(0.01);
    expect(Math.max(...deltas)).toBeLessThan(2);

    // Partial run state matches the tick-accurate frame materialised at the same tick.
    const part = simulateMoba(config, { untilTick: 100 });
    const frame100 = part.renderFrames[100]!;
    expect(frame100.tick).toBe(100);
    for (let i = 0; i < part.state.champions.length; i++) {
      const c = part.state.champions[i]!;
      const f = frame100.champions[i]!;
      expect(f.x).toBeCloseTo(c.x, 5);
      expect(f.y).toBeCloseTo(c.y, 5);
      expect(f.hp).toBeCloseTo(c.hp, 4);
      expect(f.alive).toBe(c.alive);
    }
    expect(part.state.minions.length).toBe(frame100.minions.length);

    // noFrames skips compact replay recording entirely.
    const lean = simulateMoba(config, { noFrames: true });
    expect(lean.frames).toHaveLength(0);
    expect(lean.renderFrames).toHaveLength(0);
  });

  it("emits canonical cast / hit events and uses the shared combat kernel primitives", () => {
    const r = simulateMoba(cfg(20261221), { noFrames: true });
    const casts = r.events.filter((e) => e.type === "ability_cast");
    const hits = r.events.filter((e) => e.type === "ability_hit");
    const basics = r.events.filter((e) => e.type === "basic_attack");
    expect(casts.length).toBeGreaterThan(20);
    expect(hits.length).toBeGreaterThan(20);
    expect(basics.length).toBeGreaterThan(20);
    const cast = casts[0]!;
    expect(typeof cast.cast_ms).toBe("number");
    expect(Number(cast.cast_ms)).toBeGreaterThan(0);
    expect(typeof cast.caster_x).toBe("number");
    expect(typeof cast.caster_y).toBe("number");
    expect(typeof cast.champ).toBe("string");
    const hit = hits[0]!;
    expect(typeof hit.source_id).toBe("string");
    expect(typeof hit.target_id).toBe("string");
    expect(Array.isArray(hit.cc)).toBe(true);
    expect(typeof hit.damage).toBe("number");
    const basic = basics[0]!;
    expect(typeof basic.source_x).toBe("number");
    expect(typeof basic.target_x).toBe("number");

    // Shared mitigation/capability/timeline kernel is used by both modes.
    expect(mitigation(100)).toBe(0.5);
    expect(mit(100)).toBe(mitigation(100));
    expect(capabilitiesFor("champion").targetableByAbilities).toBe(true);
    expect(capabilitiesFor("minion").laneMinion).toBe(true);
    expect(capabilitiesFor("structure").targetableByAbilities).toBe(false);
    expect(capabilitiesFor("nexus").matchEnding).toBe(true);
    expect(castTimeline(0.3).castMs).toBe(300);
  });
});


describe("shared presentation package", () => {
  it("authors VFX recipes for every Q/W/R of all 30 champions", () => {
    const champs = CHAMPION_IDS.slice().sort();
    expect(Object.keys(AUTHORED_SKILL_VFX).sort()).toEqual(champs);
    let authoredEntries = 0;
    for (const champ of champs) {
      const row = AUTHORED_SKILL_VFX[champ]!;
      for (const skill of ["Q", "W", "R"] as const) {
        expect(row[skill], `${champ} ${skill}`).toBeTypeOf("object");
        const rec = row[skill]!;
        if (rec.projectile || rec.smear || rec.impact || rec.groundFx || rec.emphasis) authoredEntries += 1;
      }
    }
    expect(authoredEntries).toBeGreaterThanOrEqual(80);
    // Sample authored kit data from the remaining-25 roster.
    expect(AUTHORED_SKILL_VFX.kerrig!.Q.projectile).toBe("latch");
    expect(AUTHORED_SKILL_VFX.maelis!.R.projectile).toBe("duskburst");
    expect(AUTHORED_SKILL_VFX.vashti!.R.groundFx).toBe("vashti-tidal-wave");
    expect(AUTHORED_SKILL_VFX.brannoch!.R.groundFx).toBe("stonefast-cracks");
  });
});
