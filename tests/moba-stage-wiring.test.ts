/** What the stage hands to its parts. Pixi and every part that draws are stand-ins. */
import { Assets, Texture } from "pixi.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seenEnemies } from "../apps/moba-exhibition/src/stage/fog.js";
import { sampleWorld } from "../apps/moba-exhibition/src/stage/sampling.js";
import { createStage } from "../apps/moba-exhibition/src/stage/stage.js";
import { Textures } from "../apps/moba-exhibition/src/stage/textures.js";
import minionSheets from "../apps/moba-exhibition/src/assets/moba/minions/manifest.json";
import { defaultMobaConfig, runMoba, type MobaFrame } from "../sim/moba/index.js";

const seen = vi.hoisted(() => ({ units: [] as unknown[][], effects: [] as unknown[][], uploads: [] as unknown[] }));

vi.mock("pixi.js", async (original) => ({
  ...(await original<object>()),
  Application: class {
    canvas = { addEventListener() {}, removeEventListener() {} };
    stage = { addChild() {} };
    renderer = { gl: { getParameter: () => 4096 }, resize() {}, texture: { initSource: (source: unknown) => seen.uploads.push(source) } };
    async init() {}
    render() {}
    destroy() {}
  },
}));
vi.mock("../apps/moba-exhibition/src/stage/terrain.js", () => ({ Terrain: class { update() {} } }));
vi.mock("../apps/moba-exhibition/src/stage/structures.js", () => ({ Structures: class { update() {} } }));
vi.mock("../apps/moba-exhibition/src/stage/units.js", async (original) => ({
  ...(await original<object>()),
  Units: class { update(...args: unknown[]) { seen.units.push(args); } },
}));
vi.mock("../apps/moba-exhibition/src/stage/occluders.js", async (original) => ({
  ...(await original<object>()),
  createOccluders: () => ({ update() {}, destroy() {} }),
}));
vi.mock("../apps/moba-exhibition/src/stage/fx-draw.js", () => ({ Effects: class { update(...args: unknown[]) { seen.effects.push(args); } } }));
vi.mock("../apps/moba-exhibition/src/stage/lighting.js", () => ({ createLighting: () => ({ update() {}, destroy() {} }) }));
vi.mock("../apps/moba-exhibition/src/stage/fog.js", async (original) => ({
  ...(await original<object>()),
  createFog: () => ({ shade: (t: number) => t, update() {}, destroy() {} }),
}));

/** A canvas that takes any drawing call. */
const context: unknown = new Proxy({}, { get: (_, k) => (k === "createRadialGradient" || k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });

beforeAll(() => {
  vi.stubGlobal("window", { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, 0));
  vi.spyOn(Texture, "from").mockImplementation(() => new Texture());
  vi.spyOn(Assets, "load").mockImplementation((async () => new Texture()) as typeof Assets.load);
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A blue champion at home; the red one far out of sight, then beside it. */
function replay(): MobaFrame[] {
  const first = runMoba({ ...defaultMobaConfig(), maxT: 1 }).renderFrames[0]!;
  const blue = first.champions.find((c) => c.team === "blue")!;
  const red = first.champions.find((c) => c.team === "red")!;
  return [{ x: 55, y: 9 }, { x: 31, y: 34 }].map((at, i) => ({
    ...first,
    t: i / 10,
    structures: [],
    minions: [],
    wards: [],
    champions: [{ ...blue, x: 30, y: 34 }, { ...red, ...at }],
  }));
}

describe("createStage", () => {
  const host = { appendChild() {} } as unknown as HTMLElement;

  it("tells units and effects what the fogged team sees now and saw then", async () => {
    const frames = replay();
    const red = frames[0]!.champions[1]!.id;
    expect([seenEnemies(frames[0]!, "blue").has(red), seenEnemies(frames[1]!, "blue").has(red)]).toEqual([false, true]);
    const stage = await createStage(host);
    stage.render({ sample: sampleWorld(frames, 0.1), frames, events: [], time: 0.1, camera: { x: 0, y: 0, zoom: 1 }, mode: "full", fog: "blue", navDebug: false, playing: false });
    const poses = seen.units.at(-1)![4] as (id: string, t: number) => boolean;
    const [, , , , sees, , saw] = seen.effects.at(-1) as [unknown, unknown, unknown, unknown, (x: number, y: number) => boolean, unknown, (id: string, t: number) => boolean];
    for (const then of [poses, saw]) expect([then(red, 0), then(red, 0.1)]).toEqual([false, true]);
    expect([sees(55, 9), sees(30, 34)]).toEqual([false, true]);
    // And the renderer is asked to upload the sheets: eight minion sheets and the shots.
    await vi.waitFor(() => expect(seen.uploads).toHaveLength(minionSheets.length + 1), { timeout: 2000 });
  });

  it("uploads the minion and shot sheets ahead of their first use, one a frame", async () => {
    let frames = 0;
    const uploadsAt: number[] = [];
    const textures = new Textures();
    await textures.warm(
      () => uploadsAt.push(frames),
      async () => void frames++,
    );
    // Eight minion sheets and the shots.
    expect(uploadsAt).toHaveLength(minionSheets.length + 1);
    expect(new Set(uploadsAt).size).toBe(uploadsAt.length);
  });
});
