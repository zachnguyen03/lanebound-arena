import { describe, expect, it } from "vitest";
import {
  blockedShare,
  overlapShare,
  reversalsPerMovingMinute,
  sideWinRate,
} from "../lab/moba-balance.js";
import { FOUNTAIN, type MobaFrame } from "../sim/moba/index.js";

type P = { x: number; y: number; alive?: boolean };
const frame = (...champs: P[]): MobaFrame =>
  ({ champions: champs.map((c) => ({ alive: true, ...c })) }) as unknown as MobaFrame;
const walk = (x: (tick: number) => number): MobaFrame[] =>
  Array.from({ length: 601 }, (_, i) => frame({ x: x(i), y: 32 }));

describe("overlapShare", () => {
  it("counts near pairs under 0.5 units as overlapping", () => {
    expect(overlapShare([frame({ x: 32, y: 32 }, { x: 32.3, y: 32 })])).toBe(1);
    expect(overlapShare([frame({ x: 32, y: 32 }, { x: 34, y: 32 })])).toBe(0);
  });

  it("ignores far, dead and fountain pairs, and samples every 5th tick", () => {
    const stacked = frame({ x: 32, y: 32 }, { x: 32, y: 32 });
    const apart = frame({ x: 32, y: 32 }, { x: 34, y: 32 });
    const ignored = [
      frame({ x: 30, y: 32 }, { x: 34.5, y: 32 }),
      frame({ x: 32, y: 32 }, { x: 32, y: 32, alive: false }),
      frame(FOUNTAIN.blue, FOUNTAIN.blue),
      frame(FOUNTAIN.red, FOUNTAIN.red),
    ];
    for (const f of ignored) expect(overlapShare([f, stacked, stacked, stacked, stacked, apart])).toBe(0);
  });
});

describe("reversalsPerMovingMinute", () => {
  it("flags a champion jittering back and forth", () => {
    expect(reversalsPerMovingMinute(walk((i) => 32 + (i % 2) * 0.4))).toBeGreaterThan(590);
  });

  it("is zero for a straight walker", () => {
    expect(reversalsPerMovingMinute(walk((i) => i * 0.1))).toBe(0);
  });

  it("ignores teleports and standing still", () => {
    expect(reversalsPerMovingMinute(walk((i) => 32 + (i % 2) * 2))).toBe(0);
    expect(reversalsPerMovingMinute(walk((i) => 32 + (i % 2) * 0.01))).toBe(0);
  });
});

describe("blockedShare", () => {
  it("is the share of living samples off the nav grid", () => {
    const off = { x: -1, y: -1 };
    expect(blockedShare([frame(FOUNTAIN.blue, off, { ...off, alive: false })])).toBe(0.5);
  });
});

describe("sideWinRate", () => {
  it("is the blue share of decided games", () => {
    expect(sideWinRate(["blue", "red", "red", "draw"])).toBe(1 / 3);
  });
});
