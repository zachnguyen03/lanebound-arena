import { describe, expect, it } from "vitest";
import { sampleWorld } from "../apps/moba-exhibition/src/stage/sampling.js";
import { defaultMobaConfig, runMoba, type MobaChampionFrame, type MobaEvent, type MobaFrame, type MobaMinionFrame, type MobaProjectileFrame } from "../sim/moba/index.js";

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
    // Past the last frame nothing changes any more (the dash ghosts of 0.3 have aged out).
    expect(at(walk, 99)).toEqual(at(walk, 9));
    expect(at(walk, 99)).toMatchObject({ x: 12, y: 21 });
    expect(at([walk[0]!], 5)).toMatchObject({ x: 10, y: 20 });
  });

  it("never interpolates an appearing or vanishing minion from the origin", () => {
    const frames = [frame(0, champ(0, 0), [minion("old", 40)]), frame(0.1, champ(0, 0), [minion("new", 50)])];
    expect(sampleWorld(frames, 0.05).minions.map((m) => [m.unit.id, m.x, m.y])).toEqual([["old", 40, 30]]);
    expect(sampleWorld(frames, 0.1).minions.map((m) => [m.unit.id, m.x, m.y])).toEqual([["new", 50, 30]]);
  });

  const shot = (id: string, x: number): MobaProjectileFrame =>
    ({ id, team: "blue", champ: null, kind: "attack", skill: null, x, y: 30, dx: 1, dy: 0 });
  const volley = (rows: MobaProjectileFrame[][], foes: MobaMinionFrame[] = []): MobaFrame[] =>
    rows.map((projectiles, i) => ({ ...frame(i / 10, champ(0, 0), i ? foes : []), structures: [], camps: [], projectiles }));

  it("interpolates shots, and never draws one that appears or vanishes from the origin", () => {
    const frames = volley([[shot("a", 10)], [shot("a", 11.6), shot("b", 20)], [shot("b", 21.8)]]);
    const drawn = (t: number) => sampleWorld(frames, t).projectiles.map((p) => [p.unit.id, +p.x.toFixed(3), p.y]);
    expect(drawn(0.05)).toEqual([["a", 10.8, 30]]);
    // "a" is gone from the next frame and no event says where: it stays, never guessed onward.
    expect(drawn(0.15)).toEqual([["a", 11.6, 30], ["b", 20.9, 30]]);
  });

  it("flies the last stretch to where the simulation ends the shot, whoever stands in the way", () => {
    const foe = minion("m", 10.3);
    for (const reason of ["hit", "wall", "expired"]) {
      const end: MobaEvent = { t: 0.1, tick: 1, seq: 1, type: "projectile_end", proj_id: "a", reason, x: 11, y: 31, target_id: null };
      const frames = volley([[shot("a", 10)], []], [foe]);
      expect(sampleWorld(frames, 0.05, [end]).projectiles[0], reason).toMatchObject({ x: 10.5, y: 30.5 });
      const last = sampleWorld(frames, 0.099999, [end]).projectiles[0]!;
      expect([last.x, last.y], reason).toEqual([expect.closeTo(11, 3), expect.closeTo(31, 3)]);
    }
  });

  it("gives a shot the target its projectile_end names, and none where it names none", () => {
    const frames = volley([[shot("a", 10)], [shot("a", 11)], []]);
    const end = (target_id: string | null): MobaEvent => ({ t: 0.2, tick: 2, seq: 1, type: "projectile_end", proj_id: "a", reason: "hit", x: 12, y: 30, target_id });
    expect(sampleWorld(frames, 0.05, [end("red:top")]).projectiles[0]!.target).toBe("red:top");
    expect(sampleWorld(frames, 0.05, [end(null)]).projectiles[0]).not.toHaveProperty("target");
  });

  describe("hit flash", () => {
    const hurt = Array.from({ length: 200 }, (_, i) => ({ ...frame(i / 10, { ...champ(10, 20), hp: 1000 - i * 2 }), structures: [] }));
    const starts = (frames: MobaFrame[], speed: number, events: MobaEvent[] = []) => {
      const at = new Set<number>();
      for (let t = 0; t < 19.9; t += 0.02) {
        const flash = sampleWorld(frames, t, events, speed).champions[0]!.flash;
        if (flash) at.add(flash.at);
      }
      return [...at];
    };

    it("flashes at most once a second of real time, whatever the playback speed", () => {
      for (const speed of [1, 2, 8]) {
        const at = starts(hurt, speed);
        expect(at.length, `${speed}x`).toBeGreaterThan(1);
        at.slice(1).forEach((t, i) => expect(t - at[i]!, `${speed}x`).toBeGreaterThanOrEqual(speed - 1e-3));
      }
    });

    const still = Array.from({ length: 20 }, (_, i) => ({ ...frame(i / 10, { ...champ(10, 20), hp: 500 }), structures: [] }));
    const at = (tick: number, type: string, more: Record<string, unknown>): MobaEvent => ({ t: tick / 10, tick, seq: tick, type, ...more });

    it("flashes in the shield's way for a blow that took no health", () => {
      const melee = [at(5, "basic_attack", { unit_id: "red:top", target_id: "blue:top" })];
      expect(sampleWorld(still, 0.55, melee).champions[0]!.flash).toMatchObject({ at: 0.5, shield: true });
      // A shot counts when it arrives, not as it leaves.
      const shot = [
        at(5, "projectile_spawn", { proj_id: "5:red:top:attack", unit_id: "red:top", kind: "attack" }),
        at(5, "basic_attack", { unit_id: "red:top", target_id: "blue:top" }),
        at(8, "projectile_end", { proj_id: "5:red:top:attack", reason: "hit" }),
      ];
      expect(sampleWorld(still, 0.55, shot).champions[0]!.flash).toBeUndefined();
      expect(sampleWorld(still, 0.85, shot).champions[0]!.flash).toMatchObject({ at: 0.8, shield: true });
      // Lost health is the plain flash, even with the event that caused it.
      const lost = still.map((f, i) => ({ ...f, champions: [{ ...f.champions[0]!, hp: i < 5 ? 500 : 400 }] }));
      expect(sampleWorld(lost, 0.55, melee).champions[0]!.flash!.shield).toBeUndefined();
    });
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
    expect(at(run, 0.15).walked).toBeCloseTo(0.45 / 0.75, 5);
    expect(at(run, 0.1).speed).toBeCloseTo(3, 4);
    expect(at(run, 0.05).speed).toBeCloseTo(2.25, 4);
    expect(at(run, 0.3)).toMatchObject({ speed: 0 });
    expect(at(run, 0.3).walked).toBeCloseTo(0.6 / 0.75, 5);
  });

  it("does not walk a dash, but turns with it", () => {
    const dash = [frame(0, champ(20, 20)), frame(0.5, champ(20, 20)), frame(1, champ(14.1, 20)), frame(1.5, champ(14.1, 20))];
    for (const t of [0.5, 0.75, 1, 1.5]) expect(at(dash, t)).toMatchObject({ walked: 0, speed: 0 });
    expect(at(dash, 1.5).facing).toBe(-1);
  });

  it("still walks a champion at the fastest speed the sim allows", () => {
    // 5.2 u/s cap with the largest 35% speed buff, over one 0.5 s frame.
    const haste = [frame(0, champ(10, 20)), frame(0.5, champ(13.51, 20))];
    expect(at(haste, 0.5).walked).toBeCloseTo(3.51 / 0.75, 5);
  });
});

describe("sampleWorld minions", () => {
  type Over = Partial<MobaMinionFrame>;
  const unit = (x: number, y: number, over: Over = {}): MobaMinionFrame =>
    ({ id: "blue:m1", team: "blue", kind: "melee", x, y, hp: 300, maxHp: 340, ...over }) as MobaMinionFrame;
  const foe = (x: number, y: number) => unit(x, y, { id: "red:m2", team: "red" });
  /** One frame per tick; each entry lists the minions alive on that tick. */
  const ticks = (rows: MobaMinionFrame[][]): MobaFrame[] =>
    rows.map((minions, i) => ({ tick: i, t: i / 10, champions: [], minions, structures: [] }) as unknown as MobaFrame);
  const one = (frames: MobaFrame[], t: number, id = "blue:m1") =>
    sampleWorld(frames, t).minions.find((m) => m.unit.id === id)!;
  const march = (dx: number, dy: number, n = 30) => ticks(Array.from({ length: n }, (_, i) => [unit(20 + dx * i, 20 + dy * i)]));

  it("picks the sprite row from the heading: 0 is screen-down, then clockwise", () => {
    const headings: Array<[number, number]> = [[0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1]];
    headings.forEach(([dx, dy], row) => {
      expect(one(march(dx * 0.3, dy * 0.3), 1.05).dir).toBe(row);
    });
  });

  it("keeps the last heading while standing", () => {
    const frames = ticks([[unit(20, 20)], [unit(19.7, 20)], [unit(19.7, 20)], [unit(19.7, 20)]]);
    expect(one(frames, 0.25)).toMatchObject({ dir: 2, clip: "idle" });
  });

  it("does not flicker on a heading that wobbles across a sector border", () => {
    // 22.5 degrees either side of straight down is the border between rows 0 and 1.
    let x = 20;
    let y = 20;
    const rows = Array.from({ length: 20 }, (_, i) => {
      const a = ((i % 2 ? 25 : 20) * Math.PI) / 180;
      x -= 0.3 * Math.sin(a);
      y += 0.3 * Math.cos(a);
      return [unit(x, y)];
    });
    const frames = ticks(rows);
    const seen = new Set(Array.from({ length: 18 }, (_, i) => one(frames, (i + 1) / 10).dir));
    expect(seen.size).toBe(1);
  });

  it("turns to the target it strikes and holds that heading until it moves", () => {
    const target = { targetId: "red:m2" };
    // Walks right, then strikes a foe straight above it.
    const rows = [[unit(19.4, 20), foe(20, 18)], [unit(19.7, 20), foe(20, 18)], [unit(20, 20, target), foe(20, 18)]];
    for (let i = 3; i < 16; i++) rows.push([unit(20, 20, { ...target, attackT: 0.5 }), foe(20, 18)]);
    const frames = ticks(rows);
    expect(one(frames, 0.15).dir).toBe(6);
    expect(one(frames, 0.5)).toMatchObject({ dir: 4, clip: "attack" });
    expect(one(frames, 1.4)).toMatchObject({ dir: 4, clip: "idle" });
  });

  it("turns to the target of a killing blow, which is gone from that frame", () => {
    const rows = [[unit(20, 20, { targetId: "red:m2" }), foe(20, 18)], [unit(20, 20, { targetId: "red:m2", attackT: 0.1 })]];
    rows.push(rows[1]!, rows[1]!);
    expect(one(ticks(rows), 0.1)).toMatchObject({ dir: 4, clip: "attack" });
  });

  it("shows the strike of a minion on the march, without sliding through its wind-up", () => {
    const rows = Array.from({ length: 20 }, (_, i) => [
      unit(20 + i * 0.2, 20, { targetId: "red:m2", ...(i >= 10 ? { attackT: 1 } : {}) }),
      foe(25, 20),
    ]);
    const frames = ticks(rows);
    expect(one(frames, 0.76).clip).toBe("walk");
    expect(one(frames, 1.001)).toMatchObject({ clip: "attack", frame: 3 });
    expect(one(frames, 1.2).clip).toBe("walk");
  });

  it("times the attack clip so the blow lands at attackT", () => {
    const rows = Array.from({ length: 20 }, (_, i) => [
      unit(20, 20, { targetId: "red:m2", ...(i >= 10 ? { attackT: 1 } : {}) }),
      unit(20, 24, { id: "blue:m3", kind: "siege", targetId: "red:m2", ...(i >= 10 ? { attackT: 1 } : {}) }),
      foe(21, 20),
    ]);
    const frames = ticks(rows);
    // 12 fps, 6 frames; melee lands on frame 3, the cannon flashes on frame 2.
    expect(one(frames, 0.7).clip).toBe("idle");
    expect(one(frames, 0.76)).toMatchObject({ clip: "attack", frame: 0 });
    expect(one(frames, 1)).toMatchObject({ clip: "attack", frame: 3 });
    expect(one(frames, 1.2)).toMatchObject({ clip: "attack", frame: 5 });
    expect(one(frames, 1.3).clip).toBe("idle");
    expect(one(frames, 1, "blue:m3")).toMatchObject({ clip: "attack", frame: 2 });
  });

  it("drives the walk cycle by ground covered, not by time", () => {
    // A melee cycle is 0.96 units of art (1.2 at the 80% minions are drawn at): 8 frames of 0.12 each,
    // which straight down the map is 4/3 as much ground.
    const frames = march(0, 0.12 / 0.75);
    const first = one(frames, 0.1).frame;
    for (let i = 1; i < 16; i++) {
      expect(one(frames, (i + 1) / 10 + 0.001)).toMatchObject({ clip: "walk", frame: (first + i) % 8 });
    }
    // Half the speed, half the frames for the same time.
    const slow = march(0, 0.06 / 0.75);
    expect((one(slow, 1.701).frame - one(slow, 0.101).frame + 8) % 8).toBe(0);
    expect((one(slow, 0.901).frame - one(slow, 0.101).frame + 8) % 8).toBe(4);
  });

  it("plays death once, at the last position, for a minion the replay no longer holds", () => {
    // The recorder keeps only living minions, so leaving the record means HP reached 0.
    const rows = [[unit(19.7, 20), foe(30, 30)], [unit(20, 20, { hp: 5 }), foe(30, 30)]];
    for (let i = 2; i < 14; i++) rows.push([foe(30, 30)]);
    const frames = ticks(rows);
    expect(sampleWorld(frames, 0.19).dying).toEqual([]);
    expect(sampleWorld(frames, 0.2).dying).toMatchObject([{ x: 20, y: 20, dir: 6, clip: "death", frame: 0 }]);
    expect(sampleWorld(frames, 0.2).minions.map((m) => m.unit.id)).toEqual(["red:m2"]);
    expect(sampleWorld(frames, 0.9).dying).toMatchObject([{ frame: 5 }]);
    expect(sampleWorld(frames, 0.96).dying).toEqual([]);
  });

  it("gives no death to a living minion, however it is shown, nor at the end of the replay", () => {
    // Fog hides minions at draw time; the record still holds them, so nothing dies.
    const frames = march(0.3, 0, 5);
    for (const t of [0, 0.2, 0.4, 0.41, 3]) expect(sampleWorld(frames, t).dying).toEqual([]);
  });

  it("gives the same picture after seeking backwards", () => {
    const rows = Array.from({ length: 25 }, (_, i) => {
      const walker = unit(20 + 0.3 * Math.min(i, 8), 20, i >= 10 ? { attackT: 1, targetId: "red:m2" } : {});
      return i < 18 ? [walker, foe(23, 21)] : [foe(23, 21)];
    });
    const times = [0.05, 0.45, 0.95, 1.33, 1.85, 2.1];
    const shot = (frames: MobaFrame[], t: number) => {
      const s = sampleWorld(frames, t);
      return { minions: s.minions, dying: s.dying };
    };
    const forward = ticks(rows);
    const first = times.map((t) => shot(forward, t));
    expect([...times].reverse().map((t) => shot(forward, t))).toEqual([...first].reverse());
    // A replay that is first opened in the middle gives the same answers.
    expect(shot(ticks(rows), times[3]!)).toEqual(first[3]);
  });
});

describe("hit flash", () => {
  const hurt = (hps: number[], alive: (i: number) => boolean = () => true) =>
    hps.map((hp, i) => frame(i / 10, { ...champ(10, 20, alive(i)), hp }));

  it("flashes for a moment when health drops, and not before", () => {
    const frames = hurt([100, 100, 80, 80, 80]);
    expect(at(frames, 0.19).flash).toBeUndefined();
    expect(at(frames, 0.2).flash!.alpha).toBeCloseTo(1);
    expect(at(frames, 0.26).flash!.alpha).toBeCloseTo(0.5);
    expect(at(frames, 0.33).flash).toBeUndefined();
    // Scrubbing back gives the same picture.
    expect(at(frames, 0.2).flash!.alpha).toBeCloseTo(1);
  });

  it("does not strobe under many small hits in a row", () => {
    const frames = hurt(Array.from({ length: 31 }, (_, i) => 500 - i * 3));
    const starts = new Set<number>();
    for (let t = 0; t < 3; t += 1 / 60) {
      const flash = at(frames, t).flash;
      if (flash) starts.add(flash.at);
    }
    expect(starts.size).toBe(3);
  });

  it("is not set off by healing, a death or a respawn", () => {
    expect(at(hurt([50, 80]), 0.1).flash).toBeUndefined();
    expect(at(hurt([50, 0], (i) => i < 1), 0.1).flash).toBeUndefined();
    expect(at(hurt([0, 80], (i) => i > 0), 0.1).flash).toBeUndefined();
  });
});

describe("dash trail", () => {
  const run = (xs: number[], more: (i: number) => Partial<MobaChampionFrame> = () => ({})) =>
    xs.map((x, i) => frame(i / 10, { ...champ(x, 20), ...more(i) }));

  it("leaves fading ghosts behind a dashing champion, on the way it came", () => {
    const s = at(run([10, 12, 14, 14, 14, 14]), 0.2);
    expect(s.trail!.length).toBe(3);
    const xs = s.trail!.map((g) => g.x);
    const alphas = s.trail!.map((g) => g.alpha);
    expect(xs).toEqual([...xs].sort((a, b) => b - a));
    expect(xs[0]).toBeLessThan(s.x);
    expect(alphas).toEqual([...alphas].sort((a, b) => b - a));
  });

  it("is gone soon after the dash", () => {
    expect(at(run([10, 12, 14, 14, 14, 14]), 0.4).trail).toBeUndefined();
  });

  it("is never left by walking, a teleport, a recall or a respawn", () => {
    const none = (frames: MobaFrame[]) => {
      for (let t = 0; t <= 0.4; t += 0.02) expect(at(frames, t).trail, `t=${t}`).toBeUndefined();
    };
    none(run([10, 10.4, 10.8, 11.2]));
    none(run([10, 30, 30, 30]));
    none(run([10, 15, 15, 15], (i) => ({ recall: i === 0 })));
    none(run([10, 15, 15, 15], (i) => ({ alive: i > 0 })));
  });
});

describe("shot ends over the whole default match", () => {
  it("draws every shot, a minion's too, up to the place the simulation ends it", () => {
    const { renderFrames, events } = runMoba(defaultMobaConfig());
    const frames = Array.from(renderFrames);
    const off: string[] = [];
    let ends = 0;
    for (const e of events) {
      if (e.type !== "projectile_end") continue;
      const last = sampleWorld(frames, e.t - 1e-5, events).projectiles.find((p) => p.unit.id === e.proj_id);
      if (!last) continue;
      ends++;
      const miss = Math.hypot(last.x - (e.x as number), last.y - (e.y as number));
      // Also when the event names no place.
      if (!(miss <= 0.3)) off.push(`${e.t} ${e.proj_id} ${miss.toFixed(2)}`);
    }
    expect(ends).toBeGreaterThan(500);
    expect(off.slice(0, 8), `${off.length} of ${ends} shots end elsewhere`).toEqual([]);
  }, 120_000);
});
