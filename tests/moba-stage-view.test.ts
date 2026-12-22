import { describe, expect, it } from "vitest";
import { drawHudOverlay2D } from "../apps/moba-exhibition/src/hud-overlay-2d.js";
import { END_TAIL_S, stepClock } from "../apps/moba-exhibition/src/model.js";
import { defaultMobaConfig, runMoba, type MobaEvent, type MobaFrame, type MobaTeam } from "../sim/moba/index.js";

let memo: MobaFrame | undefined;
/** The first frame of a match, stripped to the champions, each named apart (the lineups mirror). */
function frame(): MobaFrame {
  if (memo) return memo;
  const first = runMoba({ ...defaultMobaConfig(), maxT: 1 }).renderFrames[0]!;
  return (memo = { ...first, structures: [], camps: [], champions: first.champions.map((c, i) => ({ ...c, champ: `c${i}` })) });
}

/** Every text the overlay writes, with the opacity it was written at. */
function texts(fades: Record<string, number>, events: MobaEvent[] = []): Map<string, number> {
  const out = new Map<string, number>();
  const stack: number[] = [];
  const state: Record<string | symbol, unknown> = {
    globalAlpha: 1,
    save: () => stack.push(state.globalAlpha as number),
    restore: () => (state.globalAlpha = stack.pop()),
    fillText: (text: string) => out.set(text, state.globalAlpha as number),
    measureText: () => ({ width: 40 }),
  };
  const ctx = new Proxy(state, { get: (s, k) => (k in s ? s[k] : () => {}) });
  const champions = frame().champions;
  drawHudOverlay2D({
    ctx: ctx as unknown as CanvasRenderingContext2D,
    width: 1000,
    height: 1000,
    frame: frame(),
    prevFrame: frame(),
    time: 10,
    events,
    mode: "full",
    fogMode: "blue",
    // Spread apart, so no plate is pushed off another.
    worldToScreen: (x, y) => ({ sx: x * 15, sy: y * 15 }),
    plateHeight: () => 0,
    champPositions: new Map(champions.map((c, i) => [c.id, { x: 8 + i * 5, y: 30, fade: fades[c.id] }])),
  });
  return out;
}

const of = (team: MobaTeam) => {
  const c = frame().champions.find((o) => o.team === team)!;
  return { id: c.id, name: c.champ.toUpperCase()[0] + c.champ.slice(1) };
};
/** The viewer is blue. */
const enemy = () => of("red");
const own = () => of("blue");

describe("HUD plates under fog", () => {
  it("fades a champion's name with its sprite, and leaves a hidden one out", () => {
    const red = enemy();
    expect(texts({ [red.id]: 0.5 }).get(red.name)).toBe(0.5);
    expect(texts({ [red.id]: 0 }).has(red.name)).toBe(false);
    // Without a fade a champion is fully shown, wherever its frame puts it.
    expect(texts({}).get(red.name)).toBe(1);
  });

  const kill = (victim: string): MobaEvent[] => [
    { t: 9.9, tick: 99, seq: 1, type: "champion_killed", victim_id: victim, victim_team: frame().champions.find((c) => c.id === victim)!.team, killer_team: "blue" },
  ];

  it("keeps a kill popup only as far as the victim is shown", () => {
    const red = enemy();
    expect(texts({ [red.id]: 0 }, kill(red.id)).has("KILL!")).toBe(false);
    expect(texts({ [red.id]: 0.25 }, kill(red.id)).get("KILL!")).toBe(0.25);
    expect(texts({}, kill(red.id)).get("KILL!")).toBe(1);
    // The viewer's own champion, with every enemy hidden.
    const hidden = Object.fromEntries(frame().champions.filter((c) => c.team === "red").map((c) => [c.id, 0]));
    expect(texts(hidden, kill(own().id)).get("KILL!")).toBe(1);
  });
});

describe("the display clock", () => {
  it("runs at the chosen speed, then 2 s past the end at normal speed", () => {
    expect(END_TAIL_S).toBe(2);
    expect(stepClock(10, 0.05, 8, 100, false)).toBeCloseTo(10.4);
    // Reaching the end stops there for this step, so the last frame is drawn.
    expect(stepClock(99.9, 0.05, 8, 100, false)).toBe(100);
    expect(stepClock(100, 0.05, 8, 100, false)).toBeCloseTo(100.05);
    expect(stepClock(101.98, 0.05, 8, 100, false)).toBe(102);
  });

  it("holds at the end while a run is pending, since the new match may be longer", () => {
    expect(stepClock(99.9, 0.05, 8, 100, true)).toBe(100);
    expect(stepClock(100, 0.05, 8, 100, true)).toBe(100);
    expect(stepClock(101, 0.05, 8, 100, true)).toBe(101);
  });
});
