/** The stage that cannot start. There is no DOM library here, so React gets just enough of one. */
import { createElement } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../apps/moba-exhibition/src/stage/stage.js", async (original) => ({
  ...(await original<object>()),
  createStage: () => Promise.reject(new Error("WebGL unsupported")),
}));

class Node {
  childNodes: Node[] = [];
  parentNode: Node | null = null;
  style: Record<string, unknown> = { setProperty() {} };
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
  getContext() {
    return { clearRect() {} };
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
