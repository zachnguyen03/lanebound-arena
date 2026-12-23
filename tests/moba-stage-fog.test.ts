import { describe, expect, it } from "vitest";
import { fogged, fogMask, seenBy, seenEnemies, sightAt } from "../apps/moba-exhibition/src/stage/fog.js";
import { recentFrames } from "../apps/moba-exhibition/src/stage/occluders.js";
import { sampleWorld } from "../apps/moba-exhibition/src/stage/sampling.js";
import { hasLineOfSight, sightGrid, visibilityMask } from "../sim/moba/map/grid.js";
import {
  defaultMobaConfig,
  frameVisionSources,
  isPointVisible,
  runMoba,
  type MobaFrame,
  type MobaRun,
  type MobaTeam,
} from "../sim/moba/index.js";

const TEAMS: MobaTeam[] = ["blue", "red"];
/**
 * A multiple of the 0.5 s keyframe step, so the ward list of a checkpoint's frame is current.
 * Close enough together that a match of 300 s or more has the 200 checkpoints sampled below.
 */
const EVERY_S = 1.5;

let memo: MobaRun | undefined;
const match = (): MobaRun => (memo ??= runMoba({ ...defaultMobaConfig(), maxT: 600 }, { checkpointEveryS: EVERY_S }));

/** 64 x 64 cells: is the cell centre inside a wall? */
const isWall = (x: number, y: number): boolean => sightGrid()[(2 * y + 1) * 128 + 2 * x + 1] !== 1;

describe("fogMask", () => {
  it("lights the wall cells that touch a visible cell, and nothing else", () => {
    const sources = frameVisionSources(match().renderFrames[3000]!, "blue");
    const plain = visibilityMask(sources, 64);
    const mask = fogMask(sources);
    let lit = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const i = y * 64 + x;
        let touches = false;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (x + dx >= 0 && x + dx < 64 && y + dy >= 0 && y + dy < 64 && plain[(y + dy) * 64 + x + dx]) touches = true;
          }
        }
        const want = plain[i] || (isWall(x, y) && touches) ? 1 : 0;
        expect(mask[i], `cell ${x},${y}`).toBe(want);
        if (mask[i] && !plain[i]) lit++;
      }
    }
    expect(lit).toBeGreaterThan(20);
  });
});

describe("seenEnemies", () => {
  it("is the sim's own sight rule on 200 frames of a match", () => {
    const { renderFrames, checkpoints } = match();
    expect(checkpoints.length).toBeGreaterThanOrEqual(200);
    const differences: string[] = [];
    let hidden = 0;
    let shown = 0;
    // 200 spread evenly over the match, however long it ran.
    for (const { state, tick } of Array.from({ length: 200 }, (_, i) => checkpoints[Math.floor((i * checkpoints.length) / 200)]!)) {
      const frame = renderFrames[tick]!;
      for (const team of TEAMS) {
        const seen = seenEnemies(frame, team);
        const units = [
          ...state.champions.filter((c) => c.team !== team),
          ...state.minions.filter((m) => m.alive && m.team !== team),
        ].map((u) => ({ id: u.id, visible: isPointVisible(state, team, u.x, u.y) }));
        const wards = state.wards
          .filter((w) => w.alive && w.team !== team)
          .map((w) => ({ id: w.id, visible: w.kind === "control" || isPointVisible(state, team, w.x, w.y) }));
        for (const u of [...units, ...wards]) {
          if (u.visible) shown++;
          else hidden++;
          if (seen.has(u.id) !== u.visible) differences.push(`${tick} ${team} ${u.id} sim ${u.visible}`);
        }
      }
    }
    expect(differences).toEqual([]);
    expect(hidden).toBeGreaterThan(1000);
    expect(shown).toBeGreaterThan(1000);
  });
});

/** Ids and opacities of everything the stage would draw of the units and wards. */
function drawn(frames: MobaFrame[], time: number, team: MobaTeam) {
  const shown = fogged(frames, time, sampleWorld(frames, time), team);
  const list = [...shown.champions, ...shown.minions, ...shown.dying]
    .map((s) => ({ id: s.unit.id, team: s.unit.team, fade: s.fade ?? 1 }))
    .concat((shown.frame.wards ?? []).map((w) => ({ id: w.id, team: w.team, fade: shown.wardFade?.get(w.id) ?? 1 })));
  return list.filter((u) => u.fade > 0);
}

describe("fogged", () => {
  it("draws no enemy the team has not seen in the last 0.15 s, and every one it sees throughout", () => {
    const frames = match().renderFrames;
    let partial = 0;
    for (let tick = 600; tick < 6000; tick += 37) {
      const time = tick / 10 + 0.05;
      for (const team of TEAMS) {
        // The frames of the last 0.15 s: the current one and the one before.
        const [now, before] = [seenEnemies(frames[tick]!, team), seenEnemies(frames[tick - 1]!, team)];
        const list = drawn(frames, time, team);
        for (const u of list) {
          if (u.team === team) expect(u.fade).toBe(1);
          // Dying minions are no longer in either frame.
          else if (frames[tick]!.minions.some((m) => m.id === u.id) || frames[tick]!.champions.some((c) => c.id === u.id)) {
            expect(now.has(u.id) || before.has(u.id), `${tick} ${team} ${u.id}`).toBe(true);
            if (u.fade < 1) partial++;
          }
        }
        const ids = new Set(list.map((u) => u.id));
        for (const id of now) if (before.has(id)) expect(ids.has(id), `${tick} ${team} ${id} missing`).toBe(true);
      }
    }
    expect(partial).toBeGreaterThan(0);
  });

  it("shows a minion's death only if the team saw it where it died", () => {
    const frames = match().renderFrames;
    let deaths = 0;
    for (let tick = 600; tick < 4000; tick += 3) {
      const time = tick / 10 + 0.05;
      const dying = sampleWorld(frames, time).dying;
      if (!dying.length) continue;
      const shown = new Set(fogged(frames, time, sampleWorld(frames, time), "blue").dying.map((s) => s.unit.id));
      for (const s of dying.filter((d) => d.unit.team === "red")) {
        let last = tick;
        while (!frames[last]!.minions.some((m) => m.id === s.unit.id)) last--;
        const saw = seenEnemies(frames[last]!, "blue").has(s.unit.id);
        expect(shown.has(s.unit.id)).toBe(saw);
        deaths++;
      }
    }
    // Which way they went depends on the match; "a death the team did not see" below pins both.
    expect(deaths).toBeGreaterThan(0);
  });

  it("gives the same picture after jumping backwards", () => {
    const frames = match().renderFrames;
    const times = [123.45, 300.07, 455.5];
    const first = times.map((t) => drawn(frames, t, "red"));
    for (let t = 500; t > 100; t -= 7.3) drawn(frames, t, "red");
    expect(times.map((t) => drawn(frames, t, "red"))).toEqual(first);
    // A deep copy of the replay, so nothing cached for its frames or their array, agrees.
    const clone = structuredClone(frames.slice(0, 4600));
    expect(clone[0]).not.toBe(frames[0]);
    const copy = times.map((t) => drawn(clone, t, "red"));
    expect(copy).toEqual(first);
  });

  it("does not let standing trees react to champions the team cannot see", () => {
    const frames = match().renderFrames;
    let hidden = 0;
    for (let tick = 600; tick < 6000; tick += 41) {
      const time = tick / 10;
      for (const r of recentFrames(frames, time, seenBy("blue"))) {
        hidden += 10 - r.champions.length;
        for (const c of r.champions) {
          if (c.unit.team === "red") {
            expect(isPointVisibleInFrames(frames, time, c.unit.id)).toBe(true);
          }
        }
      }
    }
    expect(hidden).toBeGreaterThan(0);
  });
});

/** Was this red champion seen by blue in any frame of the last 0.3 s? */
function isPointVisibleInFrames(frames: MobaFrame[], time: number, id: string): boolean {
  const last = Math.round(time * 10);
  return [0, 1, 2, 3].some((back) => seenEnemies(frames[last - back]!, "blue").has(id));
}

describe("fade of an enemy champion", () => {
  /** One blue champion looks on from HOME while one red champion does what `red` says, a frame per entry. */
  const HOME = { x: 30, y: 34 };
  const replay = (red: Array<{ x: number; y: number; alive?: boolean; hp?: number }>): MobaFrame[] => {
    const base = match().renderFrames[0]!;
    const blue = base.champions.find((c) => c.team === "blue")!;
    const enemy = base.champions.find((c) => c.team === "red")!;
    return red.map((r, i) => ({
      ...base,
      t: i / 10,
      structures: [],
      minions: [],
      wards: [],
      champions: [{ ...blue, ...HOME, alive: true }, { ...enemy, x: r.x, y: r.y, alive: r.alive ?? true, hp: r.hp ?? enemy.hp }],
    }));
  };
  const seen = (at: { x: number; y: number }): boolean => {
    const frame = replay([at])[0]!;
    return seenEnemies(frame, "blue").has(frame.champions[1]!.id);
  };
  /** Two spots 0.4 apart on either side of the edge of sight, and one far outside it. */
  let edgeMemo: { inside: { x: number; y: number }; outside: { x: number; y: number }; far: { x: number; y: number } } | undefined;
  const spots = () => {
    if (edgeMemo) return edgeMemo;
    let x = HOME.x;
    while (seen({ x: x + 0.4, y: HOME.y })) x += 0.4;
    edgeMemo = { inside: { x, y: HOME.y }, outside: { x: x + 0.4, y: HOME.y }, far: { x: 55, y: 9 } };
    expect([seen(edgeMemo.inside), seen(edgeMemo.outside), seen(edgeMemo.far)]).toEqual([true, false, false]);
    return edgeMemo;
  };
  /** The red champion's opacity half a frame into the last frame. */
  const fade = (red: Parameters<typeof replay>[0]): number => {
    const frames = replay(red);
    const time = frames[frames.length - 1]!.t + 0.05;
    return fogged(frames, time, sampleWorld(frames, time), "blue").champions[1]!.fade!;
  };

  const enemyAt = (red: Parameters<typeof replay>[0], time: number) => {
    const frames = replay(red);
    return fogged(frames, time, sampleWorld(frames, time), "blue").champions[1]!;
  };

  describe("the end of the team's own shot", () => {
    /**
     * A blue shot in frames 0 and 1, at x - 1 and x (so 10 a second), gone from the next and ended
     * on the red champion at `target`, at `endT`. Times given to the result are after frame 1.
     */
    const volley = (target: { x: number; y: number }, x: number, skill: "Q" | null, team: MobaTeam = "blue", y = HOME.y, { endT = 0.2, dies = false } = {}) => {
      // A killed target is dead from the frame of the hit on.
      const frames = replay(Array.from({ length: 12 }, (_, i) => ({ ...target, alive: !(dies && i >= 2) })));
      const id = "0:shooter:shot";
      const champ = skill ? "saelo" : "huntress";
      const shot = (at: number) => ({ id, team, champ, kind: skill ? ("skill" as const) : ("attack" as const), skill, x: at, y, dx: 1, dy: 0 });
      frames[0] = { ...frames[0]!, projectiles: [shot(x - 1)] };
      frames[1] = { ...frames[1]!, projectiles: [shot(x)] };
      const events = [
        // Only a line shot is read from its launch; a minion's shot has no launch event at all.
        ...(skill ? [{ t: 0, tick: 0, seq: 0, type: "projectile_spawn", proj_id: id, x: x - 1, y, dx: 1, dy: 0, speed: 10 }] : []),
        { t: endT, tick: 2, seq: 1, type: "projectile_end", proj_id: id, reason: "hit", x: target.x, y: target.y, target_id: frames[0]!.champions[1]!.id },
      ];
      return (time: number, viewer: MobaTeam | null = "blue") => sampleWorld(frames, 0.1 + time, events, 1, viewer).projectiles[0];
    };

    it("ends on a target the team sees, and nothing follows", () => {
      const { inside } = spots();
      const target = { x: inside.x - 1, y: HOME.y + 0.5 };
      const at = volley(target, inside.x - 2, "Q");
      expect(at(0.05)!.y).toBeCloseTo(HOME.y + 0.25);
      expect(at(0.15)).toBeUndefined();
    });

    it("never turns or stops for a target the team does not see: a line shot flies out its range", () => {
      // Open ground with a clear 11 units eastward, far out of sight.
      const from = { x: 48, y: 14 };
      const target = { x: from.x + 2, y: from.y + 0.5 };
      expect(seen(target)).toBe(false);
      const at = volley(target, from.x, "Q", "blue", from.y);
      for (const t of [0.05, 0.15, 0.4]) expect(at(t), `t=${t}`).toMatchObject({ x: expect.closeTo(from.x + 10 * t, 5), y: from.y });
      // Saelo Q reaches 7, of which 1 is flown, at 10 a second.
      expect(at(0.59)).toBeDefined();
      expect(at(0.65)).toBeUndefined();
      // With the whole map in view it is the sim's own end.
      expect(volley(target, from.x, "Q", "blue", from.y)(0.05, null)!.y).toBeCloseTo(from.y + 0.25);
    });

    it("draws an enemy shot that hits the viewer's own unit to its end", () => {
      // The blue shot, ended on a red champion, as red sees it: the target is red's own.
      const from = { x: 48, y: 14 };
      const at = volley({ x: from.x + 2, y: from.y + 0.5 }, from.x, "Q", "blue", from.y);
      expect(at(0.05, "red")).toMatchObject({ x: expect.closeTo(from.x + 1, 5), y: expect.closeTo(from.y + 0.25, 5) });
    });

    it("counts a hidden enemy the shot killed as unseen: the shot does not end on its place", () => {
      const from = { x: 48, y: 14 };
      const target = { x: from.x + 2, y: from.y + 0.5 };
      expect(seen(target)).toBe(false);
      const at = volley(target, from.x, "Q", "blue", from.y, { dies: true });
      for (const t of [0.05, 0.15]) expect(at(t), `t=${t}`).toMatchObject({ x: expect.closeTo(from.x + 10 * t, 5), y: from.y });
    });

    it("stops a shot that flies on at a wall", () => {
      // Open ground far out of sight, with a wall between 2 and 5 units east of it.
      const spots = Array.from({ length: 112 }, (_, i) => 4 + i * 0.5).flatMap((y) => Array.from({ length: 30 }, (_, i) => ({ x: 40 + i * 0.5, y })));
      const from = spots.find(({ x, y }) => hasLineOfSight(x, y, x + 2, y) && !hasLineOfSight(x, y, x + 5, y) && !seen({ x: x + 1, y: y + 0.5 }))!;
      expect(from).toBeDefined();
      const at = volley({ x: from.x + 1, y: from.y + 0.5 }, from.x, "Q", "blue", from.y);
      expect(at(0.15)).toMatchObject({ x: expect.closeTo(from.x + 1.5, 5), y: from.y });
      // Still inside the range of 7, so only the wall can have ended it.
      expect(at(0.55)).toBeUndefined();
    });

    it("draws a shot that will hit a hidden enemy like any other until its last frame", () => {
      const from = { x: 48, y: 14 };
      // An end between two frames is in reach of the look-ahead while the shot is still in the next one.
      const at = volley({ x: from.x + 2, y: from.y + 0.5 }, from.x, "Q", "blue", from.y, { endT: 0.15 });
      expect(at(-0.05)).toMatchObject({ x: expect.closeTo(from.x - 0.5, 5), y: from.y });
    });

    it("flies another shot on only as far as the team sees", () => {
      const { inside, far } = spots();
      const at = volley(far, inside.x - 1.5, null);
      expect(at(0.1)).toMatchObject({ x: expect.closeTo(inside.x - 0.5, 5), y: HOME.y });
      // Sight ends within 0.4 past `inside`.
      expect(at(0.25)).toBeUndefined();
    });

    it("holds a shot with no step to go by where it is until it ends", () => {
      const { inside, far } = spots();
      const shot = { id: "0:shooter:shot", team: "blue" as const, champ: "huntress", kind: "attack" as const, skill: null, x: inside.x, y: HOME.y, dx: 1, dy: 0 };
      const frames = replay([far, far, far]);
      frames[1] = { ...frames[1]!, projectiles: [shot] };
      const events = [{ t: 0.2, tick: 2, seq: 0, type: "projectile_end", proj_id: shot.id, reason: "hit", x: far.x, y: far.y, target_id: frames[0]!.champions[1]!.id }];
      expect(sampleWorld(frames, 0.15, events, 1, "blue").projectiles[0]).toMatchObject({ x: inside.x, y: HOME.y });
      expect(sampleWorld(frames, 0.25, events, 1, "blue").projectiles).toEqual([]);
    });

    it("leaves an enemy's shot to end where it ends: what it hits is the team's own", () => {
      const at = volley({ x: HOME.x, y: HOME.y }, HOME.x + 1, null, "red");
      expect(at(0.099999)!.x).toBeCloseTo(HOME.x, 3);
    });
  });

  it("shows a hit flash only for a blow the team saw land", () => {
    const { inside, outside } = spots();
    const blow = (where: { x: number; y: number }) => [{ ...where, hp: 500 }, { ...where, hp: 400 }];
    expect(enemyAt(blow(inside), 0.1).flash).toBeDefined();
    // Struck out of sight, still fading: the flash would be news from the fog.
    expect(enemyAt([{ ...inside, hp: 500 }, { ...outside, hp: 400 }], 0.1).flash).toBeUndefined();
  });

  it("leaves no dash ghost on ground the team could not see", () => {
    const { inside, outside } = spots();
    // A dash in from the fog, 2 units in one frame.
    const from = { x: inside.x + 2, y: inside.y };
    expect(seen(from)).toBe(false);
    const trail = enemyAt([from, inside, inside], 0.1).trail ?? [];
    for (const g of trail) expect(g.x).toBeLessThan(outside.x);
    expect(enemyAt([inside, { x: inside.x - 2, y: inside.y }, { x: inside.x - 2, y: inside.y }], 0.1).trail!.length).toBeGreaterThan(0);
  });

  it("shows a death it saw, and not a death the team did not see", () => {
    const { inside, far } = spots();
    const minion = match().renderFrames[3000]!.minions[0]!;
    /** A red minion stands at `at` for two frames and is gone from the third. */
    const dying = (at: { x: number; y: number }) => {
      const frames = replay([far, far, far]);
      for (const i of [0, 1]) frames[i] = { ...frames[i]!, minions: [{ ...minion, ...at, team: "red" }] };
      const sample = sampleWorld(frames, 0.25);
      expect(sample.dying).toHaveLength(1);
      return fogged(frames, 0.25, sample, "blue").dying;
    };
    expect(dying(inside)).toHaveLength(1);
    expect(dying(far)).toHaveLength(0);
  });

  it("tells the stage what the team sees now, and what it saw then", () => {
    const { inside, outside } = spots();
    const frames = replay([inside, outside]);
    const id = frames[0]!.champions[1]!.id;
    const { sees, saw } = sightAt(frames, frames[1]!, "blue");
    expect([sees!(outside.x, outside.y), sees!(inside.x, inside.y)]).toEqual([false, true]);
    expect([saw!(id, 0), saw!(id, 0.05), saw!(id, 0.1)]).toEqual([true, true, false]);
    expect(sightAt(frames, frames[1]!, null)).toEqual({ sees: undefined, saw: undefined });
  });

  it("eases when it walks out of sight and back", () => {
    const { inside, outside } = spots();
    expect(fade([inside, inside, outside])).toBeCloseTo(2 / 3);
    expect(fade([outside, outside, inside])).toBeCloseTo(1 / 3);
  });

  it("cuts on a teleport: no ghost where it went, no fade-in where it arrives", () => {
    const { inside, far } = spots();
    expect(fade([inside, inside, far])).toBe(0);
    expect(fade([far, far, inside])).toBe(1);
  });

  it("cuts on a death: the frames it was alive in say nothing about the body", () => {
    const { inside, outside } = spots();
    expect(fade([inside, inside, { ...outside, alive: false }])).toBe(0);
    expect(fade([outside, outside, { ...inside, alive: false }])).toBe(1);
  });

  it("cuts on a respawn, at the fountain or on the spot", () => {
    const { inside, outside, far } = spots();
    expect(fade([{ ...inside, alive: false }, { ...inside, alive: false }, far])).toBe(0);
    expect(fade([{ ...inside, alive: false }, { ...inside, alive: false }, outside])).toBe(0);
    expect(fade([{ ...outside, alive: false }, { ...outside, alive: false }, inside])).toBe(1);
  });
});
