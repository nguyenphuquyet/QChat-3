/**
 * A small DOM for Node tests: elements, text, attributes, style, bubbling
 * events and `stopPropagation`. It is not a browser; it is the minimum the
 * browser adapter and the View client use, so the same code path runs in a
 * test without a WebView.
 */

import { VIEW_ROOT_ID, type DomDocumentLike, type DomElementLike, type DomEventLike, type DomNodeLike, type DomRangeLike, type DomStyleLike, type DomTextLike } from "./dom.js";

export class FakeStyle implements DomStyleLike {
  readonly properties = new Map<string, string>();

  setProperty(name: string, value: string): void {
    this.properties.set(name, value);
  }
}

export class FakeText implements DomTextLike {
  data: string;
  parent: FakeElement | null = null;

  constructor(data: string) {
    this.data = data;
  }
}

export type FakeNode = FakeElement | FakeText;

/**
 * The fake range exists for tests only. It lays the selected text out at 8 px
 * per character and 10 characters per line, so one range can produce several
 * line rects and the client's line merging is exercised.
 */
export class FakeRange implements DomRangeLike {
  private startNode: FakeText | null = null;
  private startOffset = 0;
  private endNode: FakeText | null = null;
  private endOffset = 0;

  setStart(node: DomNodeLike, offset: number): void {
    if (!(node instanceof FakeText)) throw new Error("FakeRange: the start must be a text node");
    this.startNode = node;
    this.startOffset = offset;
  }

  setEnd(node: DomNodeLike, offset: number): void {
    if (!(node instanceof FakeText)) throw new Error("FakeRange: the end must be a text node");
    this.endNode = node;
    this.endOffset = offset;
  }

  getClientRects(): Array<{ left: number; top: number; width: number; height: number }> {
    if (this.startNode === null || this.endNode === null) return [];
    if (this.startNode !== this.endNode) throw new Error("FakeRange: one text node per range");
    const text = this.startNode.data;
    const from = Math.max(0, Math.min(this.startOffset, text.length));
    const to = Math.max(from, Math.min(this.endOffset, text.length));
    const rects: Array<{ left: number; top: number; width: number; height: number }> = [];
    const perLine = 10;
    const charWidth = 8;
    const lineHeight = 16;
    for (let line = Math.floor(from / perLine); line <= Math.floor((to - 1) / perLine) && to > from; line += 1) {
      const lineStart = Math.max(from, line * perLine);
      const lineEnd = Math.min(to, (line + 1) * perLine);
      rects.push({
        left: (lineStart - line * perLine) * charWidth,
        top: line * lineHeight,
        width: (lineEnd - lineStart) * charWidth,
        height: lineHeight,
      });
    }
    return rects;
  }
}

interface SelectorPart {
  kind: "id" | "class" | "attr";
  value: string;
  name?: string;
}

function parseSelector(selector: string): { tag: string | null; parts: SelectorPart[] } | null {
  const trimmed = selector.trim();
  if (trimmed === "" || trimmed === "*") return { tag: null, parts: [] };
  let rest = trimmed;
  let tag: string | null = null;
  const tagMatch = /^[A-Za-z][A-Za-z0-9-]*/.exec(rest);
  if (tagMatch) {
    tag = tagMatch[0].toLowerCase();
    rest = rest.slice(tagMatch[0].length);
  }
  const parts: SelectorPart[] = [];
  while (rest.length > 0) {
    if (rest.startsWith("#")) {
      const match = /^#([A-Za-z0-9_.:-]+)/.exec(rest);
      if (!match) return null;
      parts.push({ kind: "id", value: match[1] });
      rest = rest.slice(match[0].length);
    } else if (rest.startsWith(".")) {
      const match = /^\.([A-Za-z0-9_-]+)/.exec(rest);
      if (!match) return null;
      parts.push({ kind: "class", value: match[1] });
      rest = rest.slice(match[0].length);
    } else if (rest.startsWith("[")) {
      const end = rest.indexOf("]");
      if (end === -1) return null;
      const body = rest.slice(1, end);
      const equals = body.indexOf("=");
      if (equals === -1) {
        parts.push({ kind: "attr", name: body.trim(), value: "" });
      } else {
        const name = body.slice(0, equals).trim();
        let value = body.slice(equals + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }
        parts.push({ kind: "attr", name, value });
      }
      rest = rest.slice(end + 1);
    } else {
      return null;
    }
  }
  return { tag, parts };
}

function matchesSelector(element: FakeElement, selector: string): boolean {
  const parsed = parseSelector(selector);
  if (parsed === null) return false;
  if (parsed.tag !== null && element.tag.toLowerCase() !== parsed.tag) return false;
  for (const part of parsed.parts) {
    if (part.kind === "id" && element.getAttribute("id") !== part.value) return false;
    if (part.kind === "class") {
      const classes = (element.getAttribute("class") ?? "").split(/\s+/).filter((entry) => entry.length > 0);
      if (!classes.includes(part.value)) return false;
    }
    if (part.kind === "attr") {
      const actual = element.getAttribute(part.name ?? "");
      // CSS `[attr]` means "the attribute is present"; a missing attribute is
      // never equal to the empty string.
      if (part.value === "" ? actual === null : actual !== part.value) return false;
    }
  }
  return true;
}

export interface FakeEventInit {
  clientX?: number;
  clientY?: number;
  detail?: unknown;
}

export class FakeEvent implements DomEventLike {
  readonly type: string;
  target: DomNodeLike | null = null;
  currentTarget: DomNodeLike | null = null;
  readonly clientX?: number;
  readonly clientY?: number;
  readonly detail?: unknown;
  propagationStopped = false;
  defaultPrevented = false;

  constructor(type: string, init: FakeEventInit = {}) {
    this.type = type;
    if (init.clientX !== undefined) this.clientX = init.clientX;
    if (init.clientY !== undefined) this.clientY = init.clientY;
    if (init.detail !== undefined) this.detail = init.detail;
  }

  stopPropagation(): void {
    this.propagationStopped = true;
  }

  preventDefault(): void {
    this.defaultPrevented = true;
  }
}

export class FakeElement implements DomElementLike {
  readonly tag: string;
  readonly attributes = new Map<string, string>();
  readonly children: FakeNode[] = [];
  readonly style = new FakeStyle();
  readonly listeners = new Map<string, Set<(event: DomEventLike) => void>>();
  parent: FakeElement | null = null;
  value: unknown = undefined;
  clientWidth = 0;
  clientHeight = 0;
  __qchatCommand?: (command: string, params: Record<string, unknown>) => Promise<unknown>;
  __qchatDescribe?: () => Record<string, unknown>;

  constructor(tag: string) {
    this.tag = tag;
  }

  get tagName(): string {
    return this.tag.toUpperCase();
  }

  get dataset(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [name, value] of this.attributes) {
      if (!name.startsWith("data-")) continue;
      const key = name
        .slice(5)
        .replace(/-([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase());
      result[key] = value;
    }
    return result;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number; right: number; bottom: number } {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight, right: this.clientWidth, bottom: this.clientHeight };
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (node: FakeElement): void => {
      for (const child of node.children) {
        if (!(child instanceof FakeElement)) continue;
        if (matchesSelector(child, selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }

  get childNodes(): ArrayLike<DomNodeLike> {
    return this.children;
  }

  get textContent(): string {
    return this.children.map((child) => (child instanceof FakeText ? child.data : child.textContent)).join("");
  }

  set textContent(value: string) {
    for (const child of this.children) child.parent = null;
    this.children.length = 0;
    if (value.length > 0) this.attach(new FakeText(value), 0);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild(child: DomNodeLike): void {
    this.attach(child, this.children.length);
  }

  insertBefore(child: DomNodeLike, reference: DomNodeLike | null): void {
    if (reference === null) {
      this.attach(child, this.children.length);
      return;
    }
    const index = this.children.indexOf(reference as FakeNode);
    if (index === -1) throw new Error("insertBefore: the reference is not a child");
    this.attach(child, index);
  }

  removeChild(child: DomNodeLike): void {
    const index = this.children.indexOf(child as FakeNode);
    if (index === -1) throw new Error("removeChild: not a child");
    const [removed] = this.children.splice(index, 1);
    removed.parent = null;
  }

  addEventListener(type: string, listener: (event: DomEventLike) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event: DomEventLike) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  /** Dispatch a bubbling event from this element up to the document root. */
  dispatchEvent(event: FakeEvent): boolean {
    if (event.target === null) event.target = this;
    let node: FakeElement | null = this;
    while (node) {
      event.currentTarget = node;
      for (const listener of [...(node.listeners.get(event.type) ?? [])]) {
        listener(event);
        if (event.propagationStopped) break;
      }
      if (event.propagationStopped) break;
      node = node.parent;
    }
    event.currentTarget = null;
    return !event.defaultPrevented;
  }

  private attach(child: DomNodeLike, index: number): void {
    const node = child as FakeNode;
    if (!(node instanceof FakeElement) && !(node instanceof FakeText)) {
      throw new Error("appendChild: not a fake node");
    }
    if (node.parent) node.parent.removeChild(node);
    node.parent = this;
    this.children.splice(index, 0, node);
  }
}

/** The document font set `wx.loadFontFace` registers a loaded face with. */
export class FakeFontSet {
  readonly faces: unknown[] = [];

  add(face: unknown): void {
    this.faces.push(face);
  }
}

export class FakeDocument implements DomDocumentLike {
  readonly documentElement = new FakeElement("html");
  readonly head = new FakeElement("head");
  readonly fonts = new FakeFontSet();
  private readonly byId = new Map<string, FakeElement>();

  constructor() {
    this.documentElement.appendChild(this.head);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag);
  }

  createTextNode(text: string): FakeText {
    return new FakeText(text);
  }

  createRange(): FakeRange {
    return new FakeRange();
  }

  getElementById(id: string): FakeElement | null {
    return this.byId.get(id) ?? null;
  }

  register(id: string, element: FakeElement): void {
    this.byId.set(id, element);
  }

  unregister(id: string): void {
    this.byId.delete(id);
  }
}

export interface FakePage {
  document: FakeDocument;
  root: FakeElement;
}

/** A document with the page root the host serves. */
export function createFakePage(): FakePage {
  const document = new FakeDocument();
  const root = document.createElement("div");
  root.setAttribute("id", VIEW_ROOT_ID);
  document.register(VIEW_ROOT_ID, root);
  document.documentElement.appendChild(root);
  return { document, root };
}
