/** Damage numbers, crowd-control marks and ult names. */
import { describe, expect, it } from "vitest";
import { fightInfo } from "../apps/moba-exhibition/src/stage/fight-info.js";
import { defaultMobaConfig, runMoba, type MobaChampionFrame, type MobaEvent, type MobaFrame } from "../sim/moba/index.js";

let base: MobaFrame | undefined;
const first = () => (base ??= runMoba({ ...defaultMobaConfig(), maxT: 1 }).renderFrames[0]!);

/** One blue champion at home and one red at `red`, whose health per tick is `hp`. */
const replay = (hp: number[], red = { x: 31, y: 34 }): MobaFrame[] => {
  const blue = first().champions.find((c) => c.team === "blue")!;
  const enemy = first().champions.find((c) => c.team === "red")!;
  const champions = (h: number): MobaChampionFrame[] => [{ ...blue, x: 30, y: 34 }, { ...enemy, ...red, hp: h, alive: h > 0 }];
  return hp.map((h, i) => ({ ...first(), t: i / 10, structures: [], minions: [], wards: [], champions: champions(h) }));
};
const FAR = { x: 55, y: 9 };
const ids = () => ({ blue: first().champions.find((c) => c.team === "blue")!.id, red: first().champions.find((c) => c.team === "red")!.id });
const ev = (t: number, type: string, more: Record<string, unknown>): MobaEvent => ({ t, tick: Math.round(t * 10), seq: Math.round(t * 10), type, ...more });
/** Health 500, then 40 lost at 0.1 s and 0.3 s, and the rest at 0.7 s. */
const HP = [500, 460, 460, 420, 420, 420, 420, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

describe("damage numbers", () => {
  const values = (time: number, fog: "blue" | null = null, red?: { x: number; y: number }, speed = 1) =>
    fightInfo(replay(HP, red), [], time, speed, fog).numbers.map((n) => [n.id, n.value]);

  it("adds up what one champion loses within half a second, the killing blow included", () => {
    const { red } = ids();
    expect(values(0.05)).toEqual([]);
    expect(values(0.15)).toEqual([[red, 40]]);
    expect(values(0.45)).toEqual([[red, 80]]);
    expect(values(0.75)).toEqual([[red, 80], [red, 420]]);
    expect(values(1.5)).toEqual([]);
  });

  it("stays longer at high speed, so it can be read", () => {
    expect(values(1.5, null, undefined, 8)).toEqual([[ids().red, 500]]);
  });

  it("judges a blow by what the team saw as it fell, not by what it sees now", () => {
    // Struck far out of sight at 0.1 s, then standing next to the blue champion.
    const frames = replay(HP, FAR);
    for (let i = 2; i < frames.length; i++) frames[i] = replay(HP)[i]!;
    expect(fightInfo(frames, [], 0.25, 1, "blue").numbers).toEqual([]);
    expect(fightInfo(frames, [], 0.25, 1, null).numbers).toHaveLength(1);
  });

  it("shows none of an enemy the team cannot see", () => {
    expect(values(0.45, "blue")).toEqual([[ids().red, 80]]);
    expect(values(0.45, "blue", FAR)).toEqual([]);
    expect(values(0.45, null, FAR)).toHaveLength(1);
  });
});

describe("crowd-control marks and ult names", () => {
  const frames = () => replay(Array.from({ length: 60 }, () => 500));
  const hit = (cc: string[]) => ev(1, "ability_hit", { source_champ: "brannoch", source_team: "blue", skill: "R", target_id: ids().red, target_kind: "champion", cc });
  const ult = () => ev(1, "ability_cast", { unit_id: ids().red, team: "red", skill: "R", skill_id: "Great Vow" });

  it("marks the strongest control while it lasts, and nothing after a death", () => {
    const { red } = ids();
    const events = [hit(["slow", "stun", "weaken"])];
    expect(fightInfo(frames(), events, 1.2, 1, null).marks.get(red)?.kind).toBe("stun");
    expect(fightInfo(frames(), events, 4.9, 1, null).marks.get(red)).toBeUndefined();
    // The kit authors 3.2 s of stun; the sim gives 1.6.
    expect(fightInfo(frames(), [hit(["stun"])], 2.5, 1, null).marks.size).toBe(1);
    expect(fightInfo(frames(), [hit(["stun"])], 2.7, 1, null).marks.size).toBe(0);
    expect(fightInfo(frames(), [hit(["weaken"])], 1.2, 1, null).marks.size).toBe(0);
    expect(fightInfo(frames(), [...events, ev(1.1, "champion_killed", { victim_id: red })], 1.2, 1, null).marks.size).toBe(0);
  });

  it("names an ult at its caster for a moment, longer in match time at high speed", () => {
    const { red } = ids();
    expect(fightInfo(frames(), [ult()], 2, 1, null).ults.get(red)).toMatchObject({ name: "Great Vow" });
    expect(fightInfo(frames(), [ult()], 4, 1, null).ults.size).toBe(0);
    expect(fightInfo(frames(), [ult()], 4, 8, null).ults.size).toBe(1);
  });

  it("shows neither of an enemy the team cannot see", () => {
    const unseen = replay(Array.from({ length: 60 }, () => 500), FAR);
    const info = fightInfo(unseen, [ult(), hit(["stun"])], 1.2, 1, "blue");
    expect([info.marks.size, info.ults.size]).toEqual([0, 0]);
    // The red team knows its own.
    expect(fightInfo(unseen, [ult(), hit(["stun"])], 1.2, 1, "red").ults.size).toBe(1);
  });
});
