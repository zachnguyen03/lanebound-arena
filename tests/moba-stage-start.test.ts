/** The stage that cannot start. There is no DOM library here, so React gets just enough of one. */
import { createElement } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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

class Node {
  childNodes: Node[] = [];
  parentNode: Node | null = null;
  style: Record<string, unknown> = { setProperty() {} };
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  constructor(public nodeType: number, public nodeName: string, private text = "") {}
  get tagName() {
    return this.nodeName;
  }
  get ownerDocument() {
    return doc;
  }
  appendChild(child: Node) {
    return this.insertBefore(child, null);
  }
  insertBefore(child: Node, before: Node | null) {
    child.parentNode = this;
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, child);
    return child;
  }
  removeChild(child: Node) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    return child;
  }
  get textContent(): string {
    return this.text + this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(value: string) {
    this.childNodes = [];
    this.text = value;
  }
  set nodeValue(value: string) {
    this.text = value;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  removeAttribute(name: string) {
    delete this.attributes[name];
  }
  addEventListener() {}
  removeEventListener() {}
  clientWidth = 800;
  clientHeight = 800;
  /** Takes any drawing call. */
  getContext(): unknown {
    return new Proxy({}, { get: (_, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  }
  find(role: string): Node | undefined {
    if (this.attributes.role === role) return this;
    for (const c of this.childNodes) {
      const found = c.find(role);
      if (found) return found;
    }
    return undefined;
  }
}
interface Doc extends Node {
  createElement(tag: string): Node;
  createTextNode(text: string): Node;
}
const doc: Doc = Object.assign(new Node(9, "#document"), {
  createElement: (tag: string) => new Node(1, tag.toUpperCase()),
  createTextNode: (text: string) => new Node(3, "#text", text),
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
