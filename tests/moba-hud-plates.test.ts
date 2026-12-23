import { describe, expect, it } from "vitest";
import { stackPlates, type Plate, type PlateRect } from "../apps/moba-exhibition/src/hud-overlay-2d.js";

const plate = (id: string, cx: number, cy: number): Plate => ({ id, cx, cy, w: 88, up: 18, down: 5 });
const rect = (p: Plate): PlateRect => ({ x0: p.cx - p.w / 2, x1: p.cx + p.w / 2, y0: p.cy - p.up, y1: p.cy + p.down });
const covers = (a: PlateRect, b: PlateRect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Stacks copies and hands them back by id, so the input stays what it was. */
function stacked(plates: Plate[], memory = new Map<string, boolean>(), fixed: PlateRect[] = []): Map<string, Plate> {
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
  it("settle at fractions of a pixel, above and below", () => {
    for (let n = 0; n < 500; n++) {
      const at = (i: number, k: number) => ((n * 7 + i * 13 + k) * 0.7373) % 1;
      const out = stacked(Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, cx: 300 + 60 * at(i, 1), cy: 20 + (n % 2 ? 300 : 10) + 30 * at(i, 2), w: 88, up: 17.3 + at(i, 3), down: 5.1 })));
      expect(overlaps(out), `n=${n}`).toEqual([]);
    }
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
    const memory = new Map<string, boolean>();
    const at = (d: number) => stacked([plate("a", 500, 400 + d), plate("b", 510, 400 - d)], memory);
    const first = at(1);
    for (const d of [-1, 1, -2, 2]) {
      const now = at(d);
      for (const id of ["a", "b"]) expect(Math.abs(now.get(id)!.cy - first.get(id)!.cy), `${id} d=${d}`).toBeLessThanOrEqual(4);
    }
  });

  it("do not drop and jump again as two champions hover where their plates just touch", () => {
    const memory = new Map<string, boolean>();
    const at = (dx: number) => stacked([plate("a", 500, 400), plate("b", 500 + dx, 399)], memory).get("b")!.cy;
    const lifted = at(87);
    expect(lifted).toBeLessThan(390);
    for (const dx of [91, 89, 92]) expect(at(dx), `dx=${dx}`).toBe(lifted);
    expect(at(120)).toBe(399);
  });

  it("remember nothing of a plate that is gone", () => {
    const memory = new Map<string, boolean>();
    stacked(crowd, memory);
    stacked([crowd[0]!], memory);
    expect([...memory.keys()]).toEqual(["c0"]);
  });
});
