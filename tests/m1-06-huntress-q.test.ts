import { describe, expect, it } from "vitest";
import { huntressQPacket } from "../sim/fixture.js";
import { statsAtLevel } from "../sim/stats.js";

describe("M1-06 Huntress Q packet", () => {
  it("L7 vs 36 PRes = 137.353 ± 0.02", () => {
    const s = statsAtLevel("huntress", 7);
    expect(s.atk).toBeCloseTo(96, 6);
    const p = huntressQPacket(7, s.atk, 36);
    // raw = 110 + 0.80*96 = 186.8; mit = 100/136; mitigated = 137.35294…
    expect(p.raw).toBeCloseTo(186.8, 6);
    expect(p.mitigated).toBeCloseTo(137.353, 2);
    expect(Math.abs(p.mitigated - 137.353)).toBeLessThanOrEqual(0.02);
  });

  it("L1 Q uses skill_scale 0.70", () => {
    const s = statsAtLevel("huntress", 1);
    const p = huntressQPacket(1, s.atk, 36);
    // raw = (110 + 0.80*68)*0.70 = 115.08
    expect(p.raw).toBeCloseTo(115.08, 2);
  });
});
