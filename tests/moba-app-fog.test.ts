/** Which camera the app hands the stage, and when. The sim, the stage and the minimap are stand-ins. */
import { createElement } from "react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { doc, type Node } from "./moba-fake-dom.js";

const seen = vi.hoisted(() => ({
  stage: null as null | { mode: string; fogMode: string; cameraRig: unknown },
  results: [] as Array<{ result: any; rigArrived: () => void }>,
  next: null as null | (() => any),
}));
vi.mock("../apps/moba-exhibition/src/MobaStage.js", () => ({
  MobaStage: (props: NonNullable<typeof seen.stage>) => ((seen.stage = props), null),
}));
vi.mock("../apps/moba-exhibition/src/Minimap.js", () => ({ Minimap: () => null }));
vi.mock("../apps/moba-exhibition/src/sim/client.js", () => ({
  createSimClient: () => ({
    run: (_: unknown, rigArrived: () => void) => {
      const result = seen.next!();
      seen.results.push({ result, rigArrived });
      return Promise.resolve(result);
    },
    dispose() {},
  }),
}));

beforeAll(() => {
  vi.stubGlobal("document", Object.assign(doc, { documentElement: { dataset: {} } }));
  vi.stubGlobal("window", { document: doc, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout, HTMLIFrameElement: class {} });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterAll(() => vi.unstubAllGlobals());

/** What React would call for a click on the button that reads `text`. */
function click(node: Node, text: string): boolean {
  if (node.nodeName === "BUTTON" && node.textContent === text) {
    const key = Object.keys(node).find((k) => k.startsWith("__reactProps"))!;
    (node as unknown as Record<string, { onClick(): void }>)[key]!.onClick();
    return true;
  }
  return node.childNodes.some((child) => click(child, text));
}

it("hands the stage the fog rig, and shows the full map until it has arrived", async () => {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { default: App } = await import("../apps/moba-exhibition/src/App.js");
  const { defaultMobaConfig, runMoba } = await import("../sim/moba/index.js");
  const { buildCameraRig } = await import("../apps/moba-exhibition/src/cameraRig.js");
  const match = runMoba({ ...defaultMobaConfig(), maxT: 1 });
  const rig = () => buildCameraRig(match.renderFrames, match.events);
  seen.next = () => ({ ...match, cameraRig: rig(), fogRigs: {} });

  const container = doc.createElement("div");
  const root = createRoot(container as unknown as Element);
  await act(async () => root.render(createElement(App)));
  const press = (text: string) => act(async () => void expect(click(container, text), text).toBe(true));
  const shows = (mode: string, fogMode: string, cameraRig: unknown) => {
    expect([seen.stage!.mode, seen.stage!.fogMode]).toEqual([mode, fogMode]);
    expect(seen.stage!.cameraRig).toBe(cameraRig);
  };
  const first = seen.results[0]!;

  await press("Follow action");
  shows("camera", "off", first.result.cameraRig);
  await press("Fog");
  expect([seen.stage!.mode, seen.stage!.fogMode]).toEqual(["full", "blue"]);

  const blue = rig();
  await act(async () => {
    first.result.fogRigs.blue = blue;
    first.rigArrived();
  });
  shows("camera", "blue", blue);
  await press("Fog: blue");
  expect([seen.stage!.mode, seen.stage!.fogMode]).toEqual(["full", "red"]);
  const red = rig();
  await act(async () => {
    first.result.fogRigs.red = red;
    first.rigArrived();
  });
  shows("camera", "red", red);

  // A new match starts without rigs: the old ones are gone with the old result.
  await press("New match");
  await press("New seed");
  expect(seen.results).toHaveLength(2);
  expect([seen.stage!.mode, seen.stage!.fogMode]).toEqual(["full", "red"]);
  await act(async () => root.unmount());
}, 60_000);
