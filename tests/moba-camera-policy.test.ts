import { describe, expect, it } from "vitest";
import {
  cameraViewRect,
  computeCameraPath,
  DEFAULT_CAMERA_POLICY,
  stepCamera,
  type CameraPolicyConfig,
  type CameraState,
} from "../apps/moba-exhibition/src/cameraPolicy.js";
import type {
  MobaChampionFrame,
  MobaEvent,
  MobaFrame,
  MobaStructureFrame,
  MobaTeam,
} from "../sim/moba/index.js";

interface ChampSpec {
  id: string;
  team: MobaTeam;
  x: number;
  y: number;
  alive?: boolean;
  hp?: number;
  maxHp?: number;
  job?: string;
  recall?: boolean;
}

function makeChamp(spec: ChampSpec): MobaChampionFrame {
  return {
    id: spec.id,
    team: spec.team,
    slot: "mid",
    champ: spec.id,
    x: spec.x,
    y: spec.y,
    hp: spec.hp ?? 1000,
    maxHp: spec.maxHp ?? 1000,
    level: 5,
    gold: 0,
    goldEarned: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    cs: 0,
    damageToChampions: 0,
    damageToStructures: 0,
    alive: spec.alive ?? true,
    job: spec.job ?? "farm",
    jobLane: "mid",
    intent: "Idle",
    recall: spec.recall ?? false,
    items: [],
    respawnIn: 0,
  };
}

function makeFrame(
  t: number,
  champs: ChampSpec[],
  structures: MobaStructureFrame[] = [],
): MobaFrame {
  return {
    tick: Math.round(t * 10),
    t,
    champions: champs.map(makeChamp),
    minions: [],
    structures,
    camps: [],
    activeCalls: [],
    goals: { blue: "LANE", red: "LANE" },
    pressure: false,
    suddenDeath: false,
  };
}

function makeTower(
  id: string,
  team: MobaTeam,
  x: number,
  y: number,
  tier: "outer" | "inner" = "outer",
): MobaStructureFrame {
  return {
    id,
    team,
    kind: "tower",
    lane: "top",
    tier,
    x,
    y,
    hp: 2500,
    maxHp: 2500,
    alive: true,
    exposed: false,
  };
}

function makeNexus(id: string, team: MobaTeam, x: number, y: number): MobaStructureFrame {
  return {
    id,
    team,
    kind: "nexus",
    lane: null,
    tier: null,
    x,
    y,
    hp: 3400,
    maxHp: 3400,
    alive: true,
    exposed: false,
  };
}

let seqCounter = 1;

function makeEvent(type: string, t: number, fields: Record<string, unknown> = {}): MobaEvent {
  const seq = seqCounter++;
  return { t, tick: Math.round(t * 10), seq, type, ...fields };
}

function insideRect(state: CameraState, x: number, y: number, margin = 0): boolean {
  const rect = cameraViewRect(state);
  return (
    x >= rect.x - margin &&
    x <= rect.x + rect.width + margin &&
    y >= rect.y - margin &&
    y <= rect.y + rect.height + margin
  );
}

describe("MOBA camera policy — determinism and tie-breaking", () => {
  it("is deterministic regardless of repeated runs and champion/event input order", () => {
    const champs: ChampSpec[] = [
      { id: "b1", team: "blue", x: 20, y: 24 },
      { id: "b2", team: "blue", x: 22, y: 25 },
      { id: "r1", team: "red", x: 24, y: 24 },
      { id: "r2", team: "red", x: 25, y: 26 },
    ];
    const evs = [
      makeEvent("ability_cast", 0.9, { unit_id: "b1", team: "blue", skill: "R", caster_x: 20, caster_y: 24, x: 24, y: 24 }),
      makeEvent("ability_hit", 0.95, { source_id: "b1", source_team: "blue", target_id: "r1", target_kind: "champion", x: 24, y: 24, damage: 350, cc: ["stun"] }),
      makeEvent("basic_attack", 0.98, { unit_id: "r2", team: "red", target_id: "b2", target_kind: "champion", source_x: 25, source_y: 26, target_x: 22, target_y: 25, damage: 120 }),
    ];
    const frame = makeFrame(1.0, champs);
    const input = { frame, events: evs };
    const a = stepCamera(null, input);
    const b = stepCamera(null, input);
    expect(a).toEqual(b);

    const reversedFrame = makeFrame(1.0, champs.slice().reverse());
    const reversedEvents = evs.slice().reverse();
    const c = stepCamera(null, { frame: reversedFrame, events: reversedEvents });
    expect(c).toEqual(a);

    // Precomputed replay path is deterministic and matches sequential stepping.
    const frames = [makeFrame(0.9, champs), frame, makeFrame(1.1, champs)];
    const pathA = computeCameraPath(frames, evs);
    const pathB = computeCameraPath(frames, evs);
    expect(pathA).toEqual(pathB);
    expect(pathA).toHaveLength(3);
    expect(pathA[0]).toEqual(stepCamera(null, { frame: frames[0]!, events: evs }));
    expect(pathA[1]).toEqual(stepCamera(pathA[0]!, { frame: frames[1]!, events: evs }));
  });

  it("breaks exact score ties deterministically by stable candidate key, independent of event order", () => {
    const frame = makeFrame(1, []);
    const e1 = makeEvent("skirmish", 1, { x: 10, y: 10, importance: 5 });
    const e2 = makeEvent("skirmish", 1, { x: 38, y: 38, importance: 5 });
    const a = stepCamera(null, { frame, events: [e1, e2] });
    const b = stepCamera(null, { frame, events: [e2, e1] });
    expect(a.focusKey).toBe(b.focusKey);
    expect(a.focusKey).toBe("objective:10.00,10.00");
    expect(a.targetX).toBeCloseTo(b.targetX, 9);
    expect(a.targetX).toBeLessThan(20);
    expect(a.targetY).toBeLessThan(20);
  });
});

describe("MOBA camera policy — smooth panning and look-ahead", () => {
  it("pans smoothly without jitter, reverses or speed-limit violations, then settles and holds", () => {
    const dt = 0.1;
    let prev: CameraState | null = null;
    const xs: number[] = [];
    let prevX = 0;
    let lastDx = 0;
    const startX = 10;
    // Init at t=0.
    let frame = makeFrame(0, [
      { id: "b1", team: "blue", x: startX, y: 24 },
      { id: "b2", team: "blue", x: startX + 1, y: 24 },
    ]);
    prev = stepCamera(prev, { frame, events: [] });
    expect(prev.transition).toBe("init");
    expect(prev.cut).toBe(false);
    expect(prev.snap).toBe(false);
    expect(prev.urgent).toBe(false);
    prevX = prev.x;

    // Move steadily east for 5 seconds.
    for (let i = 1; i <= 50; i++) {
      const t = i * dt;
      const baseX = startX + i * 0.4;
      frame = makeFrame(t, [
        { id: "b1", team: "blue", x: baseX, y: 24 },
        { id: "b2", team: "blue", x: baseX + 1, y: 24 },
      ]);
      const next = stepCamera(prev, { frame, events: [] });
      expect(next.cut).toBe(false);
      expect(next.snap).toBe(false);
      expect(next.transition).not.toBe("cut");
      const dx = next.x - prev.x;
      expect(dx).toBeGreaterThan(-1e-6); // never backtracks
      expect(Math.abs(dx)).toBeLessThanOrEqual(DEFAULT_CAMERA_POLICY.maxPanSpeed * dt + 1e-6);
      expect(Math.abs(dx - lastDx)).toBeLessThan(1.5); // no per-step jerk
      // Zoom stays inside bounds and per-step zoom change is rate-limited.
      expect(next.zoom).toBeGreaterThanOrEqual(DEFAULT_CAMERA_POLICY.zoomMin - 1e-9);
      expect(next.zoom).toBeLessThanOrEqual(DEFAULT_CAMERA_POLICY.zoomMax + 1e-9);
      expect(Math.abs(next.zoom - prev.zoom)).toBeLessThanOrEqual(DEFAULT_CAMERA_POLICY.maxZoomRate * dt + 1e-6);
      xs.push(next.x);
      lastDx = dx;
      prev = next;
      prevX = next.x;
    }
    expect(prevX).toBeGreaterThan(startX + 15);

    // Stop moving: camera settles to target and holds without oscillation.
    const stopFrame = frame;
    for (let i = 1; i <= 50; i++) {
      const next = stepCamera(prev, { frame: { ...stopFrame, t: 5 + i * dt, tick: stopFrame.tick + i }, events: [] });
      prev = next;
    }
    expect(prev.transition).toBe("hold");
    expect(Math.abs(prev.x - prev.targetX)).toBeLessThan(0.25);
    const held = stepCamera(prev, { frame: { ...frame, t: 12, tick: 120 }, events: [] });
    expect(held.transition).toBe("hold");
    expect(held.x).toBeCloseTo(prev.x, 6);
    expect(xs.every((x, i) => i === 0 || x >= (xs[i - 1] ?? x) - 1e-6)).toBe(true);
  });

  it("eases a moderate target change instead of snapping when actors stay below teleport thresholds", () => {
    let prev = stepCamera(null, {
      frame: makeFrame(0, [
        { id: "b1", team: "blue", x: 18, y: 24 },
        { id: "b2", team: "blue", x: 19, y: 24 },
      ]),
      events: [],
    });
    const startX = prev.x;
    const next = stepCamera(prev, {
      frame: makeFrame(0.1, [
        { id: "b1", team: "blue", x: 23, y: 24 },
        { id: "b2", team: "blue", x: 24, y: 24 },
      ]),
      events: [],
    });
    expect(next.snap).toBe(false);
    expect(next.cut).toBe(false);
    expect(next.x).toBeGreaterThan(startX);
    expect(next.x).toBeLessThan(next.targetX - 0.1); // eased toward, not snapped to target
    expect(next.transition).toBe("pan");
  });

  it("leads moving participants in the direction of travel, bounded by maxLead", () => {
    const dt = 0.1;
    let prev: CameraState | null = stepCamera(null, {
      frame: makeFrame(0, [
        { id: "b1", team: "blue", x: 20, y: 24 },
        { id: "b2", team: "blue", x: 21, y: 24 },
      ]),
      events: [],
    });
    let lastCentroidX = 20.5;
    for (let i = 1; i <= 8; i++) {
      const t = i * dt;
      const x = 20 + i * 0.5;
      const frame = makeFrame(t, [
        { id: "b1", team: "blue", x, y: 24 },
        { id: "b2", team: "blue", x: x + 1, y: 24 },
      ]);
      prev = stepCamera(prev, { frame, events: [] });
      lastCentroidX = x + 0.5;
    }
    expect(prev.cut).toBe(false);
    expect(prev.snap).toBe(false);
    expect(prev.targetX).toBeGreaterThan(lastCentroidX + 0.2);
    expect(prev.targetX - lastCentroidX).toBeLessThanOrEqual(DEFAULT_CAMERA_POLICY.maxLead + 1e-6);
    expect(Math.abs(prev.targetY - 24)).toBeLessThan(0.7);
  });
});

describe("MOBA camera policy — fight framing and adaptive zoom", () => {
  it("frames every participant of a spread fight, including ones outside the event attach radius, and fits zoom", () => {
    const champs: ChampSpec[] = [
      { id: "p1", team: "blue", x: 14, y: 24 },
      { id: "p2", team: "red", x: 19, y: 26 },
      { id: "p3", team: "blue", x: 24, y: 22 },
      { id: "p4", team: "red", x: 29, y: 26 },
      { id: "p5", team: "blue", x: 34, y: 24 },
    ];
    const frame = makeFrame(1, champs);
    // Event anchors at the left edge; all five chained participants are one fight.
    const events = [
      makeEvent("ability_cast", 0.95, {
        unit_id: "p1",
        team: "blue",
        skill: "R",
        caster_x: 14,
        caster_y: 24,
        x: 16,
        y: 24,
      }),
    ];
    const state = stepCamera(null, { frame, events });
    expect(state.reason).toBe("fight");
    const minX = 14;
    const maxX = 34;
    const minY = 22;
    const maxY = 26;
    for (const c of champs) {
      expect(insideRect(state, c.x, c.y)).toBe(true);
    }
    const rect = cameraViewRect(state);
    expect(rect.x).toBeLessThanOrEqual(minX + 1e-6);
    expect(rect.x + rect.width).toBeGreaterThanOrEqual(maxX - 1e-6);
    expect(rect.y).toBeLessThanOrEqual(minY + 1e-6);
    expect(rect.y + rect.height).toBeGreaterThanOrEqual(maxY - 1e-6);
    expect(state.targetX).toBeGreaterThanOrEqual(minX);
    expect(state.targetX).toBeLessThanOrEqual(maxX);
    expect(state.targetZoom).toBeGreaterThanOrEqual(DEFAULT_CAMERA_POLICY.zoomMin);
    expect(state.targetZoom).toBeLessThanOrEqual(DEFAULT_CAMERA_POLICY.zoomMax);
    // Spread fight is wider than the tightest zoom.
    expect(state.targetZoom).toBeLessThan(DEFAULT_CAMERA_POLICY.zoomMax - 0.1);
  });

  it("uses tighter zoom for close fights and widens as the same group spreads out", () => {
    const closeChamps: ChampSpec[] = [
      { id: "a", team: "blue", x: 22, y: 24 },
      { id: "b", team: "red", x: 23, y: 24 },
      { id: "c", team: "blue", x: 24, y: 24 },
      { id: "d", team: "red", x: 25, y: 24 },
    ];
    const closeState = stepCamera(null, { frame: makeFrame(0, closeChamps), events: [] });
    expect(closeState.reason).toBe("fight");
    expect(closeState.targetZoom).toBeCloseTo(DEFAULT_CAMERA_POLICY.zoomMax, 6);
    expect(closeState.zoom).toBeCloseTo(DEFAULT_CAMERA_POLICY.zoomMax, 6);

    const spreadChamps: ChampSpec[] = [
      { id: "a", team: "blue", x: 14, y: 24 },
      { id: "b", team: "red", x: 20, y: 24 },
      { id: "c", team: "blue", x: 26, y: 24 },
      { id: "d", team: "red", x: 32, y: 24 },
    ];
    const spreadState = stepCamera(null, { frame: makeFrame(0, spreadChamps), events: [] });
    expect(spreadState.reason).toBe("fight");
    expect(spreadState.targetZoom).toBeLessThan(closeState.targetZoom - 0.3);
    expect(spreadState.targetZoom).toBeGreaterThanOrEqual(DEFAULT_CAMERA_POLICY.zoomMin);
    expect(spreadState.targetZoom).toBeLessThanOrEqual(DEFAULT_CAMERA_POLICY.zoomMax);

    // Smooth zoom adaptation over time, staying inside configured bounds.
    const customConfig: Partial<CameraPolicyConfig> = { zoomMin: 2.0, zoomMax: 2.6 };
    let prev: CameraState | null = null;
    const duration = 80;
    for (let i = 0; i <= duration; i++) {
      const t = i * 0.1;
      const u = i / duration;
      const xs = [22, 23, 24, 25].map((start, idx) => start + ([14, 20, 26, 32][idx]! - start) * u);
      const frame = makeFrame(
        t,
        [
          { id: "a", team: "blue", x: xs[0]!, y: 24 },
          { id: "b", team: "red", x: xs[1]!, y: 24 },
          { id: "c", team: "blue", x: xs[2]!, y: 24 },
          { id: "d", team: "red", x: xs[3]!, y: 24 },
        ],
      );
      const next = stepCamera(prev, { frame, events: [] }, customConfig);
      expect(next.cut).toBe(false);
      expect(next.snap).toBe(false);
      expect(next.zoom).toBeGreaterThanOrEqual(customConfig.zoomMin! - 1e-9);
      expect(next.zoom).toBeLessThanOrEqual(customConfig.zoomMax! + 1e-9);
      expect(next.targetZoom).toBeGreaterThanOrEqual(customConfig.zoomMin! - 1e-9);
      expect(next.targetZoom).toBeLessThanOrEqual(customConfig.zoomMax! + 1e-9);
      prev = next;
    }
    // Hold the spread formation for another second so zoom converges.
    for (let i = 1; i <= 10; i++) {
      const t = 8 + i * 0.1;
      const frame = makeFrame(t, [
        { id: "a", team: "blue", x: 14, y: 24 },
        { id: "b", team: "red", x: 20, y: 24 },
        { id: "c", team: "blue", x: 26, y: 24 },
        { id: "d", team: "red", x: 32, y: 24 },
      ]);
      prev = stepCamera(prev, { frame, events: [] }, customConfig);
    }
    expect(prev).not.toBeNull();
    expect(prev!.zoom).toBeLessThan(closeState.targetZoom - 0.2);
    expect(Math.abs(prev!.zoom - prev!.targetZoom)).toBeLessThan(0.08);
  });
});

describe("MOBA camera policy — event weighting and split push", () => {
  it("emphasizes kill locations over a larger quiet farming cluster", () => {
    const champs: ChampSpec[] = [
      { id: "m1", team: "blue", x: 23, y: 24 },
      { id: "m2", team: "blue", x: 24, y: 24 },
      { id: "m3", team: "blue", x: 25, y: 24 },
      { id: "m4", team: "blue", x: 24, y: 25 },
      { id: "killer", team: "blue", x: 10, y: 10 },
      { id: "victim", team: "red", x: 12, y: 10, alive: false, hp: 0, maxHp: 1000 },
    ];
    const frame = makeFrame(1.0, champs);
    const quiet = stepCamera(null, { frame, events: [] });
    expect(quiet.targetX).toBeGreaterThan(18); // big quiet cluster mid

    const kill = makeEvent("champion_killed", 0.9, {
      victim_id: "victim",
      victim_team: "red",
      killer_id: "killer",
      killer_team: "blue",
      killer_kind: "champion",
      assists: [],
    });
    const killState = stepCamera(null, { frame, events: [kill] });
    expect(killState.reason).toBe("kill");
    expect(killState.score).toBeGreaterThan(quiet.score);
    expect(killState.targetX).toBeGreaterThan(9);
    expect(killState.targetX).toBeLessThan(13);
    expect(killState.targetY).toBeGreaterThan(9);
    expect(killState.targetY).toBeLessThan(11);
    expect(insideRect(killState, 12, 10)).toBe(true);
  });

  it("weights tower/objective damage and casts", () => {
    const tower = makeTower("red:top:outer", "red", 40, 8, "outer");
    const frame = makeFrame(1.0, [
      { id: "pusher", team: "blue", x: 39, y: 9, job: "push" },
      { id: "m1", team: "blue", x: 20, y: 30 },
      { id: "m2", team: "blue", x: 21, y: 30 },
      { id: "m3", team: "blue", x: 20.5, y: 31 },
    ], [tower]);
    const attack = makeEvent("basic_attack", 0.95, {
      unit_id: "pusher",
      team: "blue",
      target_id: "red:top:outer",
      target_kind: "structure",
      source_x: 39,
      source_y: 9,
      target_x: 40,
      target_y: 8,
      damage: 300,
    });
    const state = stepCamera(null, { frame, events: [attack] });
    expect(state.reason).toBe("objective");
    expect(state.targetX).toBeGreaterThan(30);
    expect(state.targetY).toBeLessThan(15);
    expect(state.score).toBeGreaterThan(4);
  });

  it("favors a split-pusher threatening a tower while the main cluster is quiet, then returns to an active fight", () => {
    const tower = makeTower("red:top:outer", "red", 4, 8, "outer");
    const quietFrame = makeFrame(0, [
      { id: "m1", team: "blue", x: 23, y: 24, job: "farm" },
      { id: "m2", team: "blue", x: 24, y: 24, job: "farm" },
      { id: "m3", team: "blue", x: 25, y: 24, job: "farm" },
      { id: "m4", team: "blue", x: 23.5, y: 24.5, job: "farm" },
      { id: "split", team: "blue", x: 5, y: 9, job: "split" },
    ], [tower]);
    const quiet = stepCamera(null, { frame: quietFrame, events: [] });
    expect(quiet.reason).toBe("split_push");
    expect(quiet.targetX).toBeLessThan(14);
    expect(quiet.targetY).toBeLessThan(14);

    const fightChamps: ChampSpec[] = [
      { id: "m1", team: "blue", x: 23, y: 24 },
      { id: "m2", team: "blue", x: 24, y: 24 },
      { id: "m3", team: "blue", x: 25, y: 24 },
      { id: "m4", team: "blue", x: 23.5, y: 24.5 },
      { id: "split", team: "blue", x: 5, y: 9, job: "split" },
      { id: "r1", team: "red", x: 22, y: 24 },
      { id: "r2", team: "red", x: 24, y: 26 },
      { id: "r3", team: "red", x: 26, y: 24 },
    ];
    const fightFrame = makeFrame(0, fightChamps, [tower]);
    const cast = makeEvent("ability_cast", 0, {
      unit_id: "m1",
      team: "blue",
      skill: "R",
      caster_x: 23,
      caster_y: 24,
      x: 24,
      y: 24,
    });
    const fight = stepCamera(null, { frame: fightFrame, events: [cast] });
    expect(fight.reason).toBe("fight");
    expect(fight.targetX).toBeGreaterThan(17);
    expect(fight.targetY).toBeGreaterThan(18);
    expect(fight.score).toBeGreaterThan(quiet.score);
  });
});

describe("MOBA camera policy — hysteresis, dwell, cuts and cooldown", () => {
  const makeDuo = (prefix: "a" | "b", centerX: number, t: number): MobaFrame =>
    makeFrame(t, [
      { id: `${prefix}_blue`, team: "blue", x: centerX - 0.5, y: 24 },
      { id: `${prefix}_red`, team: "red", x: centerX + 0.5, y: 24 },
    ]);

  it("holds a focus during minimum dwell, then switches; requires a score margin to leave", () => {
    // Two equal skirmish pairs; A wins the initial deterministic tie-break.
    let prev = stepCamera(null, { frame: makeDuo("a", 15.5, 0), events: [] });
    expect(prev.focusKey).toBe("cluster:a_blue,a_red");
    let t = 0;
    const config: Partial<CameraPolicyConfig> = {
      minDwell: 0.8,
      switchMargin: 0.75,
      switchRatio: 0.15,
      urgentSwitchMargin: 100,
    };
    // Sustained small B advantage: must stay on A until minDwell elapses.
    for (let i = 1; i <= 8; i++) {
      t += 0.1;
      const event = makeEvent("ability_cast", t, {
        unit_id: "b_blue",
        team: "blue",
        skill: "Q",
        caster_x: 27,
        caster_y: 24,
        x: 27,
        y: 24,
      });
      const frameA = makeFrame(t, [
        { id: "a_blue", team: "blue", x: 15, y: 24 },
        { id: "a_red", team: "red", x: 16, y: 24 },
        { id: "b_blue", team: "blue", x: 27, y: 24 },
        { id: "b_red", team: "red", x: 28, y: 24 },
      ]);
      prev = stepCamera(prev, { frame: frameA, events: [event] }, config);
      expect(prev.focusKey).toBe("cluster:a_blue,a_red");
      expect(prev.reason).toBe("fight");
    }
    // Dwell reached 0.8 after the last t=0.8 step; the next step may leave A.
    t += 0.1;
    const event = makeEvent("ability_cast", t, {
      unit_id: "b_blue",
      team: "blue",
      skill: "Q",
      caster_x: 27,
      caster_y: 24,
      x: 27,
      y: 24,
    });
    const frameB = makeFrame(t, [
      { id: "a_blue", team: "blue", x: 15, y: 24 },
      { id: "a_red", team: "red", x: 16, y: 24 },
      { id: "b_blue", team: "blue", x: 27, y: 24 },
      { id: "b_red", team: "red", x: 28, y: 24 },
    ]);
    const switched = stepCamera(prev, { frame: frameB, events: [event] }, config);
    expect(switched.focusKey).toBe("cluster:b_blue,b_red");
    expect(switched.cut).toBe(false);
    expect(switched.snap).toBe(false);

    // Hysteresis margin: keep held A when B is only slightly better.
    const marginConfig: Partial<CameraPolicyConfig> = {
      minDwell: 0,
      switchMargin: 2.0,
      switchRatio: 0.15,
      urgentSwitchMargin: 100,
    };
    const start = stepCamera(null, { frame: makeDuo("a", 15.5, 0), events: [] });
    const smallCast = makeEvent("ability_cast", 0, {
      unit_id: "b_blue",
      team: "blue",
      skill: "Q",
      caster_x: 27,
      caster_y: 24,
      x: 27,
      y: 24,
    });
    const twoPairs = makeFrame(0.1, [
      { id: "a_blue", team: "blue", x: 15, y: 24 },
      { id: "a_red", team: "red", x: 16, y: 24 },
      { id: "b_blue", team: "blue", x: 27, y: 24 },
      { id: "b_red", team: "red", x: 28, y: 24 },
    ]);
    const held = stepCamera(start, { frame: twoPairs, events: [smallCast] }, marginConfig);
    expect(held.focusKey).toBe("cluster:a_blue,a_red");

    const bigCast = makeEvent("ability_cast", 0.1, {
      unit_id: "b_blue",
      team: "blue",
      skill: "R",
      caster_x: 27,
      caster_y: 24,
      x: 27,
      y: 24,
    });
    const switchedByMargin = stepCamera(held, { frame: { ...twoPairs, t: 0.15 }, events: [smallCast, bigCast] }, marginConfig);
    // smallCast + bigCast (1.15 + 2.4 = 3.55) clears the 2.0 margin.
    expect(switchedByMargin.focusKey).toBe("cluster:b_blue,b_red");
  });

  it("cuts to major objectives, does not recut, respects cooldown, and prioritizes nexus events", () => {
    const tower1 = makeTower("red:top:outer", "red", 40, 10, "outer");
    const tower2 = makeTower("red:top:inner", "red", 40, 18, "inner");
    const nexus = makeNexus("red:nexus", "red", 42, 8);
    const frame0 = makeFrame(0, [
      { id: "b1", team: "blue", x: 8, y: 36 },
      { id: "b2", team: "blue", x: 9, y: 36 },
    ], [tower1, tower2, nexus]);
    const init = stepCamera(null, { frame: frame0, events: [] });
    expect(init.reason).toBe("cluster");
    expect(init.cut).toBe(false);

    const destroy1 = makeEvent("structure_destroyed", 1.0, {
      structure_id: "red:top:outer",
      structure_kind: "tower",
      tier: "outer",
      killer_team: "blue",
    });
    const frame1 = makeFrame(1.0, [
      { id: "b1", team: "blue", x: 8, y: 36 },
      { id: "b2", team: "blue", x: 9, y: 36 },
    ], [tower1, tower2, nexus]);
    const cut1 = stepCamera(init, { frame: frame1, events: [destroy1] });
    expect(cut1.cut).toBe(true);
    expect(cut1.urgent).toBe(true);
    expect(cut1.snap).toBe(false);
    expect(cut1.transition).toBe("cut");
    expect(cut1.reason).toBe("objective");
    expect(cut1.x).toBeCloseTo(cut1.targetX, 9);
    expect(cut1.y).toBeCloseTo(cut1.targetY, 9);
    expect(cut1.sinceCut).toBe(0);

    // Same event on the next frame does not cut again.
    const frame11 = { ...frame1, t: 1.1, tick: 11 };
    const repeat = stepCamera(cut1, { frame: frame11, events: [destroy1] });
    expect(repeat.cut).toBe(false);
    expect(repeat.transition).not.toBe("cut");

    // A second major objective during cooldown does not cut.
    const destroy2 = makeEvent("structure_destroyed", 1.5, {
      structure_id: "red:top:inner",
      structure_kind: "tower",
      tier: "inner",
      killer_team: "blue",
    });
    const frame15 = makeFrame(1.5, [
      { id: "b1", team: "blue", x: 8, y: 36 },
      { id: "b2", team: "blue", x: 9, y: 36 },
    ], [tower1, tower2, nexus]);
    const duringCooldown = stepCamera(repeat, { frame: frame15, events: [destroy1, destroy2] });
    expect(duringCooldown.cut).toBe(false);
    expect(duringCooldown.transition).not.toBe("cut");

    // After the cooldown, a nexus event cuts and reports the nexus reason.
    const nexusDestroyed = makeEvent("nexus_destroyed", 4.6, {
      nexus_team: "red",
      winner: "blue",
    });
    const frame46 = makeFrame(4.6, [
      { id: "b1", team: "blue", x: 8, y: 36 },
      { id: "b2", team: "blue", x: 9, y: 36 },
    ], [tower1, tower2, nexus]);
    const afterCooldown = stepCamera(duringCooldown, { frame: frame46, events: [nexusDestroyed] });
    expect(afterCooldown.cut).toBe(true);
    expect(afterCooldown.urgent).toBe(true);
    expect(afterCooldown.reason).toBe("nexus");
    expect(afterCooldown.transition).toBe("cut");
    expect(afterCooldown.sinceCut).toBe(0);
    expect(afterCooldown.targetX).toBeGreaterThan(30);
    expect(afterCooldown.targetY).toBeLessThan(15);
  });

  it("treats a single kill as kill focus but only cuts on a multikill", () => {
    const frame0 = makeFrame(0, [
      { id: "b1", team: "blue", x: 10, y: 24 },
      { id: "r1", team: "red", x: 11, y: 24, alive: false, hp: 0 },
      { id: "r2", team: "red", x: 10.5, y: 25, alive: false, hp: 0 },
      { id: "far1", team: "blue", x: 38, y: 38 },
      { id: "far2", team: "blue", x: 39, y: 38 },
    ]);
    const init = stepCamera(null, { frame: frame0, events: [] });
    const kill1 = makeEvent("champion_killed", 0.8, {
      victim_id: "r1",
      victim_team: "red",
      killer_id: "b1",
      killer_team: "blue",
      killer_kind: "champion",
      assists: [],
    });
    const frame1 = makeFrame(1.0, [
      { id: "b1", team: "blue", x: 10, y: 24 },
      { id: "r1", team: "red", x: 11, y: 24, alive: false, hp: 0 },
      { id: "r2", team: "red", x: 10.5, y: 25, alive: false, hp: 0 },
      { id: "far1", team: "blue", x: 38, y: 38 },
      { id: "far2", team: "blue", x: 39, y: 38 },
    ]);
    const first = stepCamera(init, { frame: frame1, events: [kill1] });
    expect(first.cut).toBe(false);
    expect(first.reason).toBe("kill");
    expect(first.targetX).toBeLessThan(16);

    const kill2 = makeEvent("champion_killed", 1.2, {
      victim_id: "r2",
      victim_team: "red",
      killer_id: "b1",
      killer_team: "blue",
      killer_kind: "champion",
      assists: [],
    });
    const frame2 = { ...frame1, t: 1.2, tick: 12 };
    const second = stepCamera(first, { frame: frame2, events: [kill1, kill2] });
    expect(second.cut).toBe(true);
    expect(second.urgent).toBe(true);
    expect(second.transition).toBe("cut");
    expect(second.reason).toBe("multikill");
    expect(second.targetX).toBeLessThan(16);
  });

  it("cuts immediately on a major event even before minimum dwell has elapsed", () => {
    const tower = makeTower("red:top:outer", "red", 40, 10, "outer");
    const frame0 = makeFrame(0, [
      { id: "b1", team: "blue", x: 8, y: 36 },
      { id: "b2", team: "blue", x: 9, y: 36 },
    ], [tower]);
    const init = stepCamera(null, { frame: frame0, events: [] });
    expect(init.dwell).toBe(0);
    const destroy = makeEvent("structure_destroyed", 0.2, {
      structure_id: "red:top:outer",
      structure_kind: "tower",
      tier: "outer",
      killer_team: "blue",
    });
    const cut = stepCamera(init, {
      frame: makeFrame(0.2, [
        { id: "b1", team: "blue", x: 8, y: 36 },
        { id: "b2", team: "blue", x: 9, y: 36 },
      ], [tower]),
      events: [destroy],
    });
    expect(cut.cut).toBe(true);
    expect(cut.urgent).toBe(true);
    expect(cut.reason).toBe("objective");
    expect(cut.dwell).toBe(0);
  });
});

describe("MOBA camera policy — teleport snap, clamping, full-map pointer", () => {
  it("snaps on a teleport/large jump but not on gradual movement", () => {
    const frame0 = makeFrame(0, [
      { id: "b1", team: "blue", x: 10, y: 24 },
      { id: "b2", team: "blue", x: 11, y: 24 },
    ]);
    const init = stepCamera(null, { frame: frame0, events: [] });
    expect(init.snap).toBe(false);
    const frame1 = makeFrame(0.1, [
      { id: "b1", team: "blue", x: 34, y: 24 },
      { id: "b2", team: "blue", x: 35, y: 24 },
    ]);
    const snap = stepCamera(init, { frame: frame1, events: [] });
    expect(snap.snap).toBe(true);
    expect(snap.urgent).toBe(true);
    expect(snap.cut).toBe(false);
    expect(snap.transition).toBe("snap");
    expect(snap.x).toBeCloseTo(snap.targetX, 9);
    expect(snap.y).toBeCloseTo(snap.targetY, 9);
    expect(snap.x).toBeGreaterThan(30);
  });

  it("clamps the action camera viewport inside map bounds at every zoom and honours zoom limits", () => {
    const config: Partial<CameraPolicyConfig> = { zoomMin: 2.0, zoomMax: 2.6 };
    for (const side of ["low", "high"] as const) {
      const x = side === "low" ? 0.5 : 47.5;
      const y = side === "low" ? 0.5 : 47.5;
      const state = stepCamera(null, {
        frame: makeFrame(0, [
          { id: "b1", team: "blue", x, y },
          { id: "b2", team: "blue", x: x + 0.5, y: y + 0.5 },
        ]),
        events: [],
      }, config);
      expect(state.targetZoom).toBeGreaterThanOrEqual(2.0);
      expect(state.targetZoom).toBeLessThanOrEqual(2.6);
      expect(state.zoom).toBeGreaterThanOrEqual(2.0);
      expect(state.zoom).toBeLessThanOrEqual(2.6);
      const visibleW = 64 / state.zoom;
      const visibleH = visibleW; // the ground is foreshortened into 16:9
      const halfW = visibleW / 2;
      const halfH = visibleH / 2;
      expect(state.x).toBeGreaterThanOrEqual(halfW - 1e-9);
      expect(state.x).toBeLessThanOrEqual(64 - halfW + 1e-9);
      expect(state.y).toBeGreaterThanOrEqual(halfH - 1e-9);
      expect(state.y).toBeLessThanOrEqual(64 - halfH + 1e-9);
      expect(state.targetX).toBeGreaterThanOrEqual(halfW - 1e-9);
      expect(state.targetX).toBeLessThanOrEqual(64 - halfW + 1e-9);
      expect(state.targetY).toBeGreaterThanOrEqual(halfH - 1e-9);
      expect(state.targetY).toBeLessThanOrEqual(64 - halfH + 1e-9);
      const rect = cameraViewRect(state, config);
      expect(rect.x).toBeGreaterThanOrEqual(-1e-9);
      expect(rect.y).toBeGreaterThanOrEqual(-1e-9);
      expect(rect.x + rect.width).toBeLessThanOrEqual(64 + 1e-9);
      expect(rect.y + rect.height).toBeLessThanOrEqual(64 + 1e-9);
      expect(rect.width).toBeCloseTo(visibleW, 6);
      expect(rect.height).toBeCloseTo(visibleH, 6);
    }
  });

  it("supports a full-map focus pointer with zoom 1 and no viewport-only clamp", () => {
    const frame = makeFrame(0, [
      { id: "b1", team: "blue", x: 1, y: 1 },
      { id: "b2", team: "blue", x: 2, y: 2 },
    ]);
    const action = stepCamera(null, { frame, events: [] });
    const full = stepCamera(null, { frame, events: [], mode: "full" });
    expect(full.mode).toBe("full");
    expect(full.zoom).toBe(1);
    expect(full.targetZoom).toBe(1);
    expect(full.x).toBeLessThan(action.x);
    expect(full.y).toBeLessThan(action.y);
    expect(full.x).toBeGreaterThan(0);
    expect(full.x).toBeLessThan(3);
    expect(full.y).toBeGreaterThan(0);
    expect(full.y).toBeLessThan(3);
    expect(cameraViewRect(full)).toEqual({ x: 0, y: 0, width: 64, height: 64 });
    // Switching mode snaps the pointer into the new coordinate framing.
    const switched = stepCamera(action, { frame, events: [], mode: "full" });
    expect(switched.snap).toBe(true);
    expect(switched.urgent).toBe(true);
    expect(switched.mode).toBe("full");
    expect(switched.zoom).toBe(1);
  });

  it("handles empty/dead frames and missing events gracefully", () => {
    const deadFrame = makeFrame(5, [
      { id: "b1", team: "blue", x: 10, y: 10, alive: false, hp: 0 },
    ]);
    const state = stepCamera(null, { frame: deadFrame, events: [] });
    expect(state.reason).toBe("idle");
    expect(state.x).toBeCloseTo(32, 6);
    expect(state.y).toBeCloseTo(32, 6);
    expect(state.targetZoom).toBe(DEFAULT_CAMERA_POLICY.zoomMin);
    expect(Number.isFinite(state.score)).toBe(true);
    expect(stepCamera(state, { frame: { ...deadFrame, t: 5.1, tick: 51 }, events: [] }).transition).toBe("hold");
  });
});
