import { describe, expect, it } from "vitest";
import {
  computeActionWindows,
  computeDeadTime,
  computeLeadSwings,
  computeSplitLaneStats,
  summarizeNumbers,
  type FightEvent,
  type LeadPoint,
} from "../lab/moba-spectator-quality.js";

function fight(overrides: Partial<FightEvent> & Pick<FightEvent, "t" | "kind">): FightEvent {
  return {
    tick: Math.round(overrides.t * 10),
    seq: 0,
    actorId: null,
    targetId: null,
    participants: [],
    pos: null,
    skill: null,
    damage: 0,
    weight: 1,
    ...overrides,
  };
}

const teams = new Map<string, "blue" | "red">([
  ["blue:top", "blue"],
  ["blue:jungle", "blue"],
  ["blue:mid", "blue"],
  ["blue:adc", "blue"],
  ["blue:support", "blue"],
  ["red:top", "red"],
  ["red:jungle", "red"],
  ["red:mid", "red"],
  ["red:adc", "red"],
  ["red:support", "red"],
]);

describe("moba spectator quality — pure metric helpers", () => {
  it("summarizes min/median/p90/max with nearest-rank p90", () => {
    expect(summarizeNumbers([])).toEqual({ n: 0, min: null, median: null, p90: null, max: null });
    const s = summarizeNumbers([1, 2, 3, 4, 10]);
    expect(s).toEqual({ n: 5, min: 1, median: 3, p90: 10, max: 10 });
    // Even count median averages the middle pair; p90 uses ceil(0.9*n)-1.
    const even = summarizeNumbers([1, 2, 3, 4]);
    expect(even.median).toBe(2.5);
    expect(even.p90).toBe(4);
  });

  it("clusters fight events by time/space and qualifies real skirmishes", () => {
    const events: FightEvent[] = [
      fight({
        t: 100,
        kind: "cast",
        actorId: "blue:mid",
        targetId: "red:mid",
        participants: ["blue:mid", "red:mid"],
        pos: { x: 32, y: 32 },
        skill: "Q",
      }),
      fight({
        t: 100.6,
        kind: "hit",
        actorId: "blue:mid",
        targetId: "red:mid",
        participants: ["blue:mid", "red:mid"],
        pos: { x: 32.4, y: 32.2 },
      }),
      fight({
        t: 101.2,
        kind: "attack",
        actorId: "red:mid",
        targetId: "blue:mid",
        participants: ["red:mid", "blue:mid"],
        pos: { x: 32.2, y: 32.1 },
      }),
      // Separate location at (44, 44): cannot merge into the mid cluster.
      fight({
        t: 101,
        kind: "cast",
        actorId: "blue:adc",
        targetId: "red:adc",
        participants: ["blue:adc", "red:adc"],
        pos: { x: 44, y: 44 },
        skill: "Q",
      }),
      fight({
        t: 101.4,
        kind: "hit",
        actorId: "blue:adc",
        targetId: "red:adc",
        participants: ["blue:adc", "red:adc"],
        pos: { x: 44.2, y: 43.8 },
      }),
      // Lone ultimate hit on minions: one participant, no kill -> not an action window.
      fight({
        t: 200,
        kind: "cast",
        actorId: "blue:top",
        participants: ["blue:top"],
        pos: { x: 10, y: 10 },
        skill: "R",
      }),
    ];

    const windows = computeActionWindows(events, teams);
    expect(windows).toHaveLength(2);
    const mid = windows.find((w) => w.region === "mid")!;
    expect(mid.participantCount).toBe(2);
    expect(mid.eventCount).toBe(3);
    expect(mid.killWindow).toBe(false);
    expect(mid.multiChampion).toBe(false);
    expect(mid.teamfight).toBe(false);
    expect(mid.startT).toBe(100);
    expect(mid.endT).toBeCloseTo(101.2, 6);
    expect(mid.x).toBeCloseTo(32.2, 1);

    const split = computeSplitLaneStats(windows);
    expect(split.simultaneousPairs).toBe(1);
    expect(split.windowsInvolved).toBe(2);
    expect(split.overlapSec).toBeGreaterThan(0);
  });

  it("classifies multi-champion fights and teamfights, and keeps any kill window", () => {
    const four: FightEvent[] = [
      ["blue:adc", "red:adc"],
      ["blue:support", "red:support"],
    ].flatMap(([a, b], i) => [
      fight({
        t: 50 + i * 0.1,
        kind: "cast",
        actorId: a!,
        targetId: b!,
        participants: [a!, b!],
        pos: { x: 40, y: 40 },
      }),
      fight({
        t: 50.05 + i * 0.1,
        kind: "hit",
        actorId: a!,
        targetId: b!,
        participants: [a!, b!],
        pos: { x: 40.1, y: 40.1 },
      }),
    ]);
    const fourWindows = computeActionWindows(four, teams);
    expect(fourWindows).toHaveLength(1);
    expect(fourWindows[0]!.participantCount).toBe(4);
    expect(fourWindows[0]!.multiChampion).toBe(true);
    expect(fourWindows[0]!.teamfight).toBe(false);

    // A tower execution (one victim participant, one kill event) still qualifies.
    const execute = computeActionWindows(
      [fight({ t: 70, kind: "kill", targetId: "blue:top", participants: ["blue:top"], pos: { x: 10, y: 10 } })],
      teams,
    );
    expect(execute).toHaveLength(1);
    expect(execute[0]!.kills).toBe(1);
    expect(execute[0]!.killWindow).toBe(true);
  });

  it("computes dead-time coverage with padding and merged intervals", () => {
    const stats = computeDeadTime([{ startT: 100, endT: 110 }], 200, 5, 20);
    expect(stats.deadTimeSec).toBeCloseTo(180, 6);
    expect(stats.deadTimeRatio).toBeCloseTo(0.9, 6);
    expect(stats.coverageRatio).toBeCloseTo(0.1, 6);
    expect(stats.longestDeadStretchSec).toBeCloseTo(95, 6);
    expect(stats.deadStretches).toBe(2);

    // Padding bridges a nearby gap: two short windows merge into one covered span.
    const merged = computeDeadTime(
      [
        { startT: 20, endT: 22 },
        { startT: 26, endT: 28 },
      ],
      50,
      5,
      20,
    );
    expect(merged.deadStretches).toBe(0);
    expect(merged.deadTimeSec).toBeCloseTo(50 - 18, 6);
    const unpadded = computeDeadTime(
      [
        { startT: 20, endT: 22 },
        { startT: 26, endT: 28 },
      ],
      50,
      0,
      20,
    );
    expect(unpadded.deadStretches).toBe(2);
    expect(unpadded.deadTimeSec).toBeCloseTo(46, 6);

    // Empty match time is reported as no coverage rather than NaN.
    const empty = computeDeadTime([], 0, 5, 20);
    expect(empty.deadTimeRatio).toBe(0);
    expect(empty.deadTimeSec).toBe(0);
  });

  it("counts gold/kill/tower lead swings and winner comebacks", () => {
    const timeline: LeadPoint[] = [
      { t: 60, goldDiff: 800, totalGold: 10000, killDiff: 1, towerDiff: 0 },
      { t: 180, goldDiff: -900, totalGold: 24000, killDiff: -3, towerDiff: -1 },
      { t: 420, goldDiff: 1500, totalGold: 56000, killDiff: 2, towerDiff: 1 },
      { t: 600, goldDiff: -600, totalGold: 72000, killDiff: -2, towerDiff: 2 },
    ];
    const swings = computeLeadSwings(timeline, "blue");
    expect(swings.goldLeadSwings).toBe(3); // +500 -> -500 -> +500 -> -500
    expect(swings.killLeadSwings).toBe(2); // first -2 lead, then +2, then -2
    expect(swings.objectiveSwings).toBe(1); // -1 tower lead -> +1 tower lead
    expect(swings.maxGoldLead).toBe(1500);
    expect(swings.maxGoldLeadTeam).toBe("blue");
    expect(swings.largestGoldComeback).toBe(900);
    expect(swings.largestKillComeback).toBe(3);
    expect(swings.finalGoldDiff).toBe(-600);
    expect(swings.closeMatch).toBe(true); // 600 / 72000 is within the 8% close-match band
  });
});
