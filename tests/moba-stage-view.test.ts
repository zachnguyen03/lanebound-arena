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

type Look = Partial<Pick<Parameters<typeof drawHudOverlay2D>[0], "info" | "speed">> & {
  /** Where each champion stands; spread apart by default, so no plate is pushed off another. */
  stand?: (i: number) => { x: number; y: number };
  /** Filled with where each text was written last. */
  wrote?: Map<string, { x: number; y: number }>;
  /** Told of every filled rect. */
  rect?: (x: number, y: number, w: number, h: number) => void;
};

/** Every text the overlay writes, with the opacity it was written at. */
function texts(fades: Record<string, number>, events: MobaEvent[] = [], { stand = (i) => ({ x: 8 + i * 5, y: 30 }), wrote, rect, ...extra }: Look = {}): Map<string, number> {
  const out = new Map<string, number>();
  const stack: number[] = [];
  const state: Record<string | symbol, unknown> = {
    globalAlpha: 1,
    save: () => stack.push(state.globalAlpha as number),
    restore: () => (state.globalAlpha = stack.pop()),
    fillText: (text: string, x: number, y: number) => {
      out.set(text, state.globalAlpha as number);
      wrote?.set(text, { x, y });
    },
    measureText: () => ({ width: 40 }),
    ...(rect && { fillRect: rect }),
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
    worldToScreen: (x, y) => ({ sx: x * 15, sy: y * 15 }),
    plateHeight: () => 0,
    champPositions: new Map(champions.map((c, i) => [c.id, { ...stand(i), fade: fades[c.id] }])),
    ...extra,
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

  const info = (more: Partial<NonNullable<Look["info"]>>) => ({ numbers: [], marks: new Map(), ults: new Map(), ...more });

  it("writes a champion's crowd-control mark and ult name", () => {
    const { id } = enemy();
    const wrote = texts({}, [], { info: info({ marks: new Map([[id, { kind: "stun", age: 0 }]]), ults: new Map([[id, { name: "Great Vow", age: 0 }]]) }) });
    expect([wrote.has("STUN"), wrote.has("Great Vow")]).toEqual([true, true]);
  });

  it("writes damage numbers only as far as the champion is shown", () => {
    const { id } = enemy();
    const hurt = { info: info({ numbers: [{ id, value: 77, k: 0 }] }) };
    expect(texts({ [id]: 0 }, [], hurt).has("77")).toBe(false);
    expect(texts({ [id]: 0.5 }, [], hurt).get("77")).toBe(0.5);
    expect(texts({}, [], hurt).get("77")).toBe(1);
  });

  it("never writes one number of a champion over another", () => {
    const { id } = enemy();
    // Ages that put two numbers on one line if each rises by its own age alone.
    for (const k of [0, 0.1, 0.23, 0.4, 0.55]) {
      const wrote = new Map<string, { x: number; y: number }>();
      texts({}, [], { info: info({ numbers: [{ id, value: 70, k }, { id, value: 79, k: 0 }] }), wrote });
      expect(wrote.get("79")!.y - wrote.get("70")!.y, `k=${k}`).toBeGreaterThanOrEqual(10);
    }
  });

  it("lets a label with nowhere clear to go cover a neighbour for half a second only", () => {
    // Champion 0 has one neighbour on the spot and one just below: both of its places are taken.
    const stand = (i: number) => (i === 0 ? { x: 20, y: 30 } : i === 1 ? { x: 20, y: 29.3 } : i === 2 ? { x: 20, y: 32.5 } : { x: 8 + i * 5, y: 45 });
    const c = frame().champions[0]!;
    const shown = (age: number, speed: number) => texts({}, [], { stand, speed, info: info({ marks: new Map([[c.id, { kind: "stun", age }]]) }) }).has("STUN");
    expect([shown(0.4, 1), shown(0.6, 1), shown(0.9, 2), shown(1.1, 2)]).toEqual([true, false, true, false]);
  });

  it("stacks plates clear of the level badge, which is taller than the bar", () => {
    const badges: number[] = [];
    // Full map: the badge is the 10 x 11 rect. Two champions stand on one spot.
    texts({}, [], {
      stand: (i) => (i < 2 ? { x: 20, y: 30 } : { x: 8 + i * 5, y: 45 }),
      rect: (x, y, w, h) => w === 10 && h === 11 && Math.abs(x - 300) < 40 && y < 600 && badges.push(y),
    });
    const [above, below] = badges.sort((a, b) => a - b);
    // A plate without labels: 13.5 above the bar's middle, 6.5 below it for the badge, 1.5 between.
    expect(below! - above!).toBeGreaterThanOrEqual(21.5);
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
