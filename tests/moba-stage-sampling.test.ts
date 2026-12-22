import { describe, expect, it } from "vitest";
import { sampleWorld } from "../apps/moba-exhibition/src/stage/sampling.js";
import type { MobaChampionFrame, MobaFrame, MobaMinionFrame } from "../sim/moba/index.js";

const champ = (x: number, y: number, alive = true): MobaChampionFrame =>
  ({ id: "blue:top", team: "blue", champ: "rhedan", x, y, alive }) as MobaChampionFrame;
const minion = (id: string, x: number): MobaMinionFrame =>
  ({ id, team: "red", kind: "melee", x, y: 30 }) as MobaMinionFrame;
const frame = (t: number, c: MobaChampionFrame, minions: MobaMinionFrame[] = []): MobaFrame =>
  ({ tick: Math.round(t * 10), t, champions: [c], minions }) as MobaFrame;

const walk = [frame(0, champ(10, 20)), frame(0.1, champ(11, 20)), frame(0.2, champ(12, 21)), frame(0.3, champ(12, 21))];
const at = (frames: MobaFrame[], t: number) => sampleWorld(frames, t).champions[0]!;

describe("sampleWorld", () => {
  it("is exact at frame times", () => {
    for (const f of walk) {
      const s = at(walk, f.t);
      expect([s.x, s.y]).toEqual([f.champions[0]!.x, f.champions[0]!.y]);
      expect(sampleWorld(walk, f.t).frame).toBe(f);
    }
  });

  it("moves monotonically between frames", () => {
    let last = at(walk, 0).x;
    for (let t = 0.01; t <= 0.2; t += 0.01) {
      const x = at(walk, t).x;
      expect(x).toBeGreaterThan(last);
      last = x;
    }
    expect(at(walk, 0.05).x).toBeCloseTo(10.5);
  });

  it("holds position across a recall or respawn jump over 6 units", () => {
    const recall = [frame(0, champ(30, 30)), frame(0.1, champ(6, 58))];
    expect(at(recall, 0.09)).toMatchObject({ x: 30, y: 30 });
    expect(at(recall, 0.1)).toMatchObject({ x: 6, y: 58 });
    // A respawn close to the death spot must not slide the corpse either.
    const respawn = [frame(0, champ(8, 56, false)), frame(0.1, champ(6, 58))];
    expect(at(respawn, 0.05)).toMatchObject({ x: 8, y: 56 });
  });

  it("is stable before the first frame, at t = 0 and past the end", () => {
    expect(at(walk, -1)).toEqual(at(walk, 0));
    expect(at(walk, 0)).toMatchObject({ x: 10, y: 20 });
    expect(at(walk, 99)).toEqual(at(walk, 0.3));
    expect(at([walk[0]!], 5)).toMatchObject({ x: 10, y: 20 });
  });

  it("never interpolates an appearing or vanishing minion from the origin", () => {
    const frames = [frame(0, champ(0, 0), [minion("old", 40)]), frame(0.1, champ(0, 0), [minion("new", 50)])];
    expect(sampleWorld(frames, 0.05).minions.map((m) => [m.unit.id, m.x, m.y])).toEqual([["old", 40, 30]]);
    expect(sampleWorld(frames, 0.1).minions.map((m) => [m.unit.id, m.x, m.y])).toEqual([["new", 50, 30]]);
  });

  it("faces the last horizontal movement and keeps it while standing", () => {
    const back = [frame(0, champ(12, 20)), frame(0.1, champ(11, 20)), frame(0.2, champ(11, 20))];
    expect(at(back, 0.05)).toMatchObject({ facing: -1, moving: true });
    expect(at(back, 0.2)).toMatchObject({ facing: -1, moving: false });
    expect(at(walk, 0.05).facing).toBe(1);
  });

  it("counts ground walked and speed for the walk cycle, without teleports", () => {
    const run = [frame(0, champ(10, 20)), frame(0.1, champ(10.3, 20)), frame(0.2, champ(10.6, 20)), frame(0.3, champ(40, 40))];
    expect(at(run, 0).walked).toBe(0);
    expect(at(run, 0.15).walked).toBeCloseTo(0.45, 5);
    expect(at(run, 0.1).speed).toBeCloseTo(3, 4);
    expect(at(run, 0.05).speed).toBeCloseTo(2.25, 4);
    expect(at(run, 0.3)).toMatchObject({ speed: 0 });
    expect(at(run, 0.3).walked).toBeCloseTo(0.6, 5);
  });

  it("does not walk a dash, but turns with it", () => {
    const dash = [frame(0, champ(20, 20)), frame(0.5, champ(20, 20)), frame(1, champ(14.1, 20)), frame(1.5, champ(14.1, 20))];
    for (const t of [0.5, 0.75, 1, 1.5]) expect(at(dash, t)).toMatchObject({ walked: 0, speed: 0 });
    expect(at(dash, 1.5).facing).toBe(-1);
  });

  it("still walks a champion at the fastest speed the sim allows", () => {
    // 5.2 u/s cap with the largest 35% speed buff, over one 0.5 s frame.
    const haste = [frame(0, champ(10, 20)), frame(0.5, champ(13.51, 20))];
    expect(at(haste, 0.5).walked).toBeCloseTo(3.51, 5);
  });
});
