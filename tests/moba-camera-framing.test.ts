import { describe, expect, it } from "vitest";
import { cameraViewRect, computeCameraPath, stepCamera, type CameraState } from "../apps/moba-exhibition/src/cameraPolicy.js";
import { buildCameraRig } from "../apps/moba-exhibition/src/cameraRig.js";
import type { MobaCampFrame, MobaChampionFrame, MobaEvent, MobaFrame, MobaTeam } from "../sim/moba/index.js";

const champ = (id: string, team: MobaTeam, x: number, y: number): MobaChampionFrame =>
  ({ id, team, x, y, hp: 1000, maxHp: 1000, alive: true, job: "group", recall: false }) as MobaChampionFrame;
const serpent = (hp = 1000): MobaCampFrame =>
  ({ id: "objective:serpent", kind: "objective", archetype: "serpent", x: 20.6, y: 20.6, hp, maxHp: 3600, alive: true }) as MobaCampFrame;
const frame = (champions: MobaChampionFrame[], camps: MobaCampFrame[] = [], t = 0): MobaFrame =>
  ({ tick: Math.round(t * 10), t, champions, minions: [], structures: [], camps }) as unknown as MobaFrame;

/** Whether the view holds the box `up` above to `down` below the spot, `side` to each side. */
function holds(state: CameraState, p: { x: number; y: number }, up: number, down: number, side: number): boolean {
  const r = cameraViewRect(state);
  return p.x - side >= r.x - 1e-6 && p.x + side <= r.x + r.width + 1e-6 && p.y - up >= r.y - 1e-6 && p.y + down <= r.y + r.height + 1e-6;
}

/** A champion with room for its sprite and name plate. */
const whole = (state: CameraState, c: { x: number; y: number }) => holds(state, c, 4.7, 1.1, 1.1);

describe("a fight for an objective", () => {
  // South of the pit, as at 413 s of the default match.
  const takers = [champ("a", "blue", 20.7, 22.2), champ("b", "blue", 20.7, 26.3), champ("c", "blue", 20.8, 27.2)];

  it("frames the boss with the champions, and says which it is", () => {
    const f = frame(takers, [serpent()]);
    const state = stepCamera(null, { frame: f, events: [] });
    expect(state.reason).toBe("objective");
    expect(holds(state, serpent(), 6.7, 2, 1.9), "serpent").toBe(true);
    for (const c of takers) expect(whole(state, c), c.id).toBe(true);
    expect(buildCameraRig([f], []).cues[0]!.label).toBe("OBJECTIVE · TIDE SERPENT");
  });

  it("is none for a boss nobody has hurt, or with nobody by it", () => {
    expect(stepCamera(null, { frame: frame(takers, [serpent(3600)]), events: [] }).reason).not.toBe("objective");
    const away = takers.map((c) => ({ ...c, y: c.y + 20 }));
    expect(stepCamera(null, { frame: frame(away, [serpent()]), events: [] }).reason).not.toBe("objective");
  });
});

describe("a team fight", () => {
  const nine = (top: number) => [
    champ("top", "red", 21, top),
    ...[0, 1, 2, 3].map((i) => champ(`b${i}`, "blue", 17 + i * 2, 46)),
    ...[0, 1, 2, 3].map((i) => champ(`r${i}`, "red", 18 + i * 2, 43)),
  ];

  it("fits every champion in it with their name plates", () => {
    const champions = nine(38);
    const state = stepCamera(null, { frame: frame(champions), events: [] });
    expect(state.focusMembers).toHaveLength(9);
    for (const c of champions) expect(whole(state, c), c.id).toBe(true);
  });

  it("keeps the centre of a fight too spread out to fit", () => {
    // A chain of champions, each within reach of the next, over 40 units from top to bottom.
    const champions = [0, 1, 2, 3, 4, 5].map((i) => champ(`c${i}`, i % 2 ? "red" : "blue", 30, 12 + i * 8));
    const state = stepCamera(null, { frame: frame(champions), events: [] });
    expect(state.zoom).toBe(8 / 3);
    expect(state.y).toBeCloseTo(32, 5);
  });
});

describe("the camera under fog", () => {
  const own = [champ("a", "blue", 22, 42), champ("b", "blue", 24, 40)];
  /** Frames and events of an enemy who walks at `at`, casting and hitting as it goes. */
  const match = (at: (i: number) => { x: number; y: number }, camps: MobaCampFrame[] = []) => {
    const frames = Array.from({ length: 40 }, (_, i) => frame([...own, champ("e", "red", at(i).x, at(i).y)], camps, i / 10));
    const events = [5, 15, 25].map((i): MobaEvent => ({ t: i / 10, tick: i, seq: i, type: "ability_cast", unit_id: "e", team: "red", skill: "R", caster_x: at(i).x, caster_y: at(i).y }));
    return { frames, events };
  };
  const path = (m: ReturnType<typeof match>, team: MobaTeam | null) =>
    computeCameraPath(m.frames, m.events, { team }).map(({ x, y, zoom, focusKey, reason, cut, snap }) => ({ x, y, zoom, focusKey, reason, cut, snap }));

  it("goes the same way wherever an unseen enemy is", () => {
    // Both out of blue's sight.
    const here = match((i) => ({ x: 36 + i * 0.1, y: 28 }));
    const there = match(() => ({ x: 55, y: 10 }));
    expect(path(here, "blue")).toEqual(path(there, "blue"));
    expect(path(here, null)).not.toEqual(path(there, null));
  });

  it("follows an enemy the team does see", () => {
    const near = match(() => ({ x: 26, y: 38 }));
    expect(path(near, "blue")).toEqual(path(near, null));
  });

  /** Blue's path over two blue champions, with `others` on the map and `events` (made per tick). */
  const seenBy = (others: MobaChampionFrame[], events: MobaEvent[] = []) =>
    path({ frames: Array.from({ length: 40 }, (_, i) => frame([...own, ...others], [], i / 10)), events }, "blue");
  const at = (i: number) => ({ t: i / 10, tick: i, seq: i });
  // Out of blue's sight, and enough of them to take the focus.
  const hidden = [0, 1, 2, 3].map((i) => champ(`h${i}`, "red", 54 + i, 10));

  it("takes no account of champions the team cannot see", () => {
    expect(seenBy(hidden)).toEqual(seenBy([]));
  });

  it("takes no account of events at places the team cannot see", () => {
    const kills = [5, 15, 25].map((i): MobaEvent => ({ ...at(i), type: "champion_killed", victim_id: "h0", killer_id: "h1", team: "red", x: 55, y: 10 }));
    expect(seenBy([], kills)).toEqual(seenBy([]));
  });

  it("takes no account of a cast by an unseen enemy, even one that lies in view", () => {
    // The caster has since left sight: the event still carries the place it cast from.
    const casts = [5, 15, 25].map((i): MobaEvent => ({ ...at(i), type: "ability_cast", unit_id: "h0", team: "red", skill: "R", caster_x: 30, caster_y: 34 }));
    expect(seenBy(hidden, casts)).toEqual(seenBy(hidden));
  });

  it("says nothing of a boss fight at a pit the team cannot see, with its own champion near", () => {
    // Behind the pit wall: within reach of the serpent, out of sight of it.
    const f = (team: MobaTeam) => stepCamera(null, { frame: frame([champ("a", team, 14.6, 19.1)], [serpent()]), events: [] }, { team });
    expect(f("blue").reason).not.toBe("objective");
    expect(stepCamera(null, { frame: frame([champ("a", "blue", 14.6, 19.1)], [serpent()]), events: [] }).reason).toBe("objective");
  });
  it("says nothing of a boss fight the team cannot see", () => {
    const m = match(() => ({ x: 20.6, y: 23 }), [serpent()]);
    expect(path(m, "blue")[0]!.reason).not.toBe("objective");
    expect(path(m, "red")[0]!.reason).toBe("objective");
  });
});
