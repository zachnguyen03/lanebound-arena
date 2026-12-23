import { describe, expect, it } from "vitest";
import { stackPlates, type Plate, type PlateMemory, type PlateRect } from "../apps/moba-exhibition/src/hud-overlay-2d.js";

const plate = (id: string, cx: number, cy: number): Plate => ({ id, cx, cy, w: 88, up: 18, down: 5 });
const rect = (p: Plate): PlateRect => ({ x0: p.cx - p.w / 2, x1: p.cx + p.w / 2, y0: p.cy - p.up, y1: p.cy + p.down });
const covers = (a: PlateRect, b: PlateRect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Stacks copies and hands them back by id, so the input stays what it was. */
function stacked(plates: Plate[], memory = new Map() as PlateMemory, fixed: PlateRect[] = []): Map<string, Plate> {
  const copies = plates.map((p) => ({ ...p }));
  stackPlates(copies, fixed, memory);
  return new Map(copies.map((p) => [p.id, p]));
}

function overlaps(plates: Map<string, Plate>, fixed: PlateRect[] = []): string[] {
  const all = [...plates.values()].map((p) => [p.id, rect(p)] as const).concat(fixed.map((r, i) => [`fixed${i}`, r] as const));
  return all.flatMap(([a, ra], i) => all.slice(i + 1).filter(([, rb]) => covers(ra, rb)).map(([b]) => `${a}/${b}`));
}

describe("champion name plates", () => {
  const crowd = Array.from({ length: 10 }, (_, i) => plate(`c${i}`, 500 + (i % 3) * 20, 400 + (i % 4) * 3));

  it("cover neither each other nor a boss plate, however many stand together", () => {
    const boss = { x0: 450, x1: 550, y0: 360, y1: 385 };
    expect(overlaps(stacked(crowd, new Map(), [boss]), [boss])).toEqual([]);
  });

  // Real plates sit at fractions of a pixel, where rounding can leave a pushed plate still touching.
  // Some are recalling, and reach 10 px down.
  it("settle at fractions of a pixel, above and below", () => {
    for (let n = 0; n < 500; n++) {
      const at = (i: number, k: number) => ((n * 7 + i * 13 + k) * 0.7373) % 1;
      const out = stacked(Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, cx: 300 + 60 * at(i, 1), cy: 20 + (n % 2 ? 300 : 10) + 30 * at(i, 2), w: 88, up: 17.3 + at(i, 3), down: i % 3 ? 5.1 : 10 })));
      expect(overlaps(out), `n=${n}`).toEqual([]);
    }
  });

  // Edges found by search: there, landing exactly on the line rounds back into what pushed the plate.
  it.each([
    ["above", { x0: 450, x1: 550, y0: 2.0000000000000013, y1: 30 }],
    ["below", { x0: 450, x1: 550, y0: 0, y1: 24.000000000000004 }],
  ])("finish when a recalling plate is pushed %s at an edge that rounds", (_, boss) => {
    const out = stacked([{ ...plate("a", 500, 10), down: 10 }], new Map(), [boss]);
    expect(overlaps(out, [boss])).toEqual([]);
  });

  it("go under their champion where there is no room above", () => {
    const out = stacked(crowd.map((p) => ({ ...p, cy: p.cy - 370 })));
    expect(overlaps(out)).toEqual([]);
    for (const p of out.values()) expect(p.cy - p.up, p.id).toBeGreaterThanOrEqual(0);
  });

  it("leave a plate with room where it is", () => {
    expect(stacked([plate("a", 100, 100), plate("b", 300, 100)]).get("b")).toMatchObject({ cx: 300, cy: 100 });
  });

  it("do not trade places as two champions jiggle at one height", () => {
    const memory = new Map() as PlateMemory;
    const at = (d: number) => stacked([plate("a", 500, 400 + d), plate("b", 510, 400 - d)], memory);
    const first = at(1);
    for (const d of [-1, 1, -2, 2]) {
      const now = at(d);
      for (const id of ["a", "b"]) expect(Math.abs(now.get(id)!.cy - first.get(id)!.cy), `${id} d=${d}`).toBeLessThanOrEqual(4);
    }
  });

  it("do not drop and jump again as two champions hover where their plates just touch", () => {
    const memory = new Map() as PlateMemory;
    const at = (dx: number) => stacked([plate("a", 500, 400), plate("b", 500 + dx, 399)], memory).get("b")!.cy;
    const lifted = at(87);
    expect(lifted).toBeLessThan(390);
    for (const dx of [91, 89, 92]) expect(at(dx), `dx=${dx}`).toBe(lifted);
    expect(at(120)).toBe(399);
  });

  it("glide to a new place over match time, and jump there without it or after a scrub", () => {
    const memory: PlateMemory = new Map();
    // Plate b, with a off to one side and then under it; `time` undefined is reduced motion.
    const b = (crowded: boolean, time?: number) => {
      const out = [plate("a", crowded ? 500 : 100, 400), plate("b", 500, 399)];
      stackPlates(out, [], memory, time);
      return out.find((p) => p.id === "b")!.cy;
    };
    b(false, 10);
    const to = stacked([plate("a", 500, 400), plate("b", 500, 399)]).get("b")!.cy;
    const first = b(true, 10.016);
    expect(399 - first).toBeGreaterThan(2);
    expect(first - to).toBeGreaterThan(10);
    expect(b(true, 10.016), "paused clock").toBe(first);
    expect(Math.abs(b(true, 10.15) - to)).toBeLessThan(1.5);
    b(false, 10.6);
    expect(b(true, 20), "scrub").toBe(to);
    expect(b(false, 20.01)).toBeLessThan(399);
    b(false);
    expect(b(true), "reduced motion").toBe(to);
  });

  it("glide as long in real time at every playback speed", () => {
    // Where the moving plate is one display frame (1/60 s) after it was crowded.
    const oneFrame = (speed: number) => {
      const memory: PlateMemory = new Map();
      stackPlates([plate("a", 100, 400), plate("b", 500, 399)], [], memory, 10, speed);
      const out = [plate("a", 500, 400), plate("b", 500, 399)];
      stackPlates(out, [], memory, 10 + speed / 60, speed);
      return out.find((p) => p.id === "b")!.cy;
    };
    for (const speed of [2, 4, 8]) expect(oneFrame(speed), `${speed}x`).toBeCloseTo(oneFrame(1), 6);
  });

  it("remember nothing of a plate that is gone", () => {
    const memory = new Map() as PlateMemory;
    stacked(crowd, memory);
    stacked([crowd[0]!], memory);
    expect([...memory.keys()]).toEqual(["c0"]);
  });
});
