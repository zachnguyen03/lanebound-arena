import { describe, expect, it } from "vitest";
import { walkPose } from "../apps/moba-exhibition/src/stage/walk.js";
import type { WalkRigKind } from "../apps/moba-exhibition/src/fight-styles.js";

const RIGS: WalkRigKind[] = ["heavy", "agile", "float", "beast"];
const PHASES = Array.from({ length: 40 }, (_, i) => i / 40);

const flat = (p: ReturnType<typeof walkPose>) => [p.bob, p.lean, ...p.legs];
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9));

describe("walkPose", () => {
  it("is pure and periodic with period 1", () => {
    for (const rig of RIGS)
      for (const p of PHASES) {
        expect(walkPose(p, 2, 1, rig)).toEqual(walkPose(p, 2, 1, rig));
        close(flat(walkPose(p + 1, 2, 1, rig)), flat(walkPose(p, 2, 1, rig)));
        close(flat(walkPose(p + 7, 2, 1, rig)), flat(walkPose(p, 2, 1, rig)));
      }
  });

  it("is zero at speed 0 and continuous near it", () => {
    for (const rig of RIGS)
      for (const p of PHASES) {
        for (const v of flat(walkPose(p, 0, 1, rig))) expect(Math.abs(v)).toBe(0);
        for (const v of flat(walkPose(p, 1e-6, 1, rig))) expect(Math.abs(v)).toBeLessThan(1e-5);
      }
  });

  it("mirrors lean but not legs or bob for facing", () => {
    for (const rig of RIGS)
      for (const p of PHASES) {
        const right = walkPose(p, 2, 1, rig);
        const left = walkPose(p, 2, -1, rig);
        expect(right.lean).toBeGreaterThan(0);
        expect(left.lean).toBe(-right.lean);
        expect(left.legs).toEqual(right.legs);
        expect(left.bob).toBe(right.bob);
      }
  });

  it("keeps the legs half a cycle apart, and swings them on every grounded rig", () => {
    for (const rig of RIGS)
      for (const p of PHASES) expect(walkPose(p, 2, 1, rig).legs[1]).toBeCloseTo(walkPose(p + 0.5, 2, 1, rig).legs[0], 9);
    for (const rig of ["heavy", "agile", "beast"] as const) expect(Math.abs(walkPose(0.25, 2, 1, rig).legs[0])).toBeGreaterThan(0.01);
  });

  it("never swings the float rig's legs, but still moves it", () => {
    for (const p of PHASES) expect(walkPose(p, 3, 1, "float").legs).toEqual([0, 0]);
    expect(walkPose(0.25, 3, 1, "float").bob).not.toBe(walkPose(0.75, 3, 1, "float").bob);
  });

  it("stops growing above full stride speed", () => {
    expect(walkPose(0.25, 50, 1)).toEqual(walkPose(0.25, 100, 1));
  });
});
