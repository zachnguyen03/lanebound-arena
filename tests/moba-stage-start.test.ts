/** The stage that cannot start. */
import { createElement } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { doc } from "./moba-fake-dom.js";

const start = vi.hoisted(() => ({ stage: null as null | object }));
vi.mock("../apps/moba-exhibition/src/stage/stage.js", async (original) => ({
  ...(await original<object>()),
  createStage: () => (start.stage ? Promise.resolve(start.stage) : Promise.reject(new Error("WebGL unsupported"))),
}));
vi.mock("../apps/moba-exhibition/src/stage/sampling.js", async (original) => {
  const real = await original<typeof import("../apps/moba-exhibition/src/stage/sampling.js")>();
  return { ...real, sampleWorld: vi.fn(real.sampleWorld) };
});
vi.mock("../apps/moba-exhibition/src/stage/fight-info.js", async (original) => {
  const real = await original<typeof import("../apps/moba-exhibition/src/stage/fight-info.js")>();
  return { ...real, fightInfo: vi.fn(real.fightInfo) };
});

beforeAll(() => {
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", {
    document: doc,
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
    HTMLIFrameElement: class {},
    matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }),
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("MobaStage without WebGL", () => {
  it("shows a short plain message where the map would be", async () => {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { MobaStage } = await import("../apps/moba-exhibition/src/MobaStage.js");
    const container = doc.createElement("div");
    const root = createRoot(container as unknown as Element);
    await act(async () => {
      root.render(createElement(MobaStage, { frames: [], events: [], time: 0, mode: "full", cameraRig: { frames: [], states: [], cues: [], duration: 0 } }));
    });
    expect(container.find("alert")?.textContent).toMatch(/^The map cannot be drawn: WebGL is not available\./);
    await act(async () => root.unmount());
    expect(container.childNodes).toEqual([]);
  });
});

describe("MobaStage with a stage", () => {
  it("samples the replay with its events, speed and fog, and times the words by the speed", async () => {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { MobaStage } = await import("../apps/moba-exhibition/src/MobaStage.js");
    const { sampleWorld } = await import("../apps/moba-exhibition/src/stage/sampling.js");
    const { fightInfo } = await import("../apps/moba-exhibition/src/stage/fight-info.js");
    const { defaultMobaConfig, runMoba } = await import("../sim/moba/index.js");
    const frames = Array.from(runMoba({ ...defaultMobaConfig(), maxT: 1 }).renderFrames);
    const events = [{ t: 0.1, tick: 1, seq: 0, type: "note" }];
    const loops: Array<(now: number) => void> = [];
    vi.stubGlobal("requestAnimationFrame", (f: (now: number) => void) => loops.push(f));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    start.stage = { lost: false, revision: 0, resize() {}, destroy() {}, render: (input: { sample: object }) => input.sample };
    const container = doc.createElement("div");
    const root = createRoot(container as unknown as Element);
    await act(async () => {
      root.render(createElement(MobaStage, { frames, events, time: 0.5, mode: "full", speed: 8, fogMode: "red" }));
    });
    await act(async () => loops[0]!(performance.now()));
    // Compared piece by piece: a failed match on the frames themselves would run out of memory printing them.
    const [sampled, t, passed, speed, fog] = vi.mocked(sampleWorld).mock.calls.at(-1)!;
    expect([sampled === frames, t, passed, speed, fog]).toEqual([true, 0.5, events, 8, "red"]);
    const [from, list, at, pace, team] = vi.mocked(fightInfo).mock.calls.at(-1)!;
    expect([from === frames, list, at, pace, team]).toEqual([true, events, 0.5, 8, "red"]);
    await act(async () => root.unmount());
    start.stage = null;
  }, 60_000);
});

describe("MobaStage camera", () => {
  it("cuts, not glides, to the other camera when the fog changes during playback", async () => {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { MobaStage } = await import("../apps/moba-exhibition/src/MobaStage.js");
    const { CAMERA_PX } = await import("../apps/moba-exhibition/src/cameraRig.js");
    const { defaultMobaConfig, runMoba } = await import("../sim/moba/index.js");
    const frames = Array.from(runMoba({ ...defaultMobaConfig(), maxT: 1 }).renderFrames);
    const rig = (x: number) => ({ frames, states: frames.map(() => ({ x, y: 20, zoom: 2.5, cut: false, urgent: false, transition: "hold" as const })), cues: [], duration: 1 });
    const loops: Array<(now: number) => void> = [];
    vi.stubGlobal("requestAnimationFrame", (f: (now: number) => void) => loops.push(f));
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const cameras: number[] = [];
    start.stage = { lost: false, revision: 0, resize() {}, destroy() {}, render: (input: { sample: object; camera: { x: number } }) => (cameras.push(input.camera.x / CAMERA_PX), input.sample) };
    const root = createRoot(doc.createElement("div") as unknown as Element);
    let now = performance.now();
    const draw = async (fogMode: "off" | "blue", x: number) => {
      await act(async () => root.render(createElement(MobaStage, { frames, events: [], time: 0.5, mode: "camera", playing: true, fogMode, cameraRig: rig(x) })));
      await act(async () => loops.at(-1)!((now += 16)));
      return cameras.at(-1)!;
    };
    expect(await draw("off", 10)).toBeCloseTo(10);
    expect(await draw("off", 12), "follows").toBeLessThan(11);
    expect(await draw("blue", 40)).toBeCloseTo(40);
    expect(await draw("off", 10)).toBeCloseTo(10);
    await act(async () => root.unmount());
    start.stage = null;
  }, 60_000);
});
