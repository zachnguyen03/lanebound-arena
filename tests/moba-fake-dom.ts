/** There is no DOM library here, so React gets just enough of one. */
export class Node {
  childNodes: Node[] = [];
  // For <select>.
  options: Node[] = [];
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
  focus() {}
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
  createElementNS(namespace: string, tag: string): Node;
  createTextNode(text: string): Node;
}
export const doc: Doc = Object.assign(new Node(9, "#document"), {
  createElement: (tag: string) => new Node(1, tag.toUpperCase()),
  createElementNS: (_: string, tag: string) => new Node(1, tag),
  createTextNode: (text: string) => new Node(3, "#text", text),
});
