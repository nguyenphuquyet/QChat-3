import type { DomAdapter, DomEvent, ResolvedTheme, ViewTouch } from "@qchat/miniapp-contracts";

export interface MemoryListener {
  handler: (event: DomEvent) => void;
  capture: boolean;
  stopPropagation: boolean;
}

export interface MemoryNode {
  tag: string;
  text: string | null;
  attrs: Map<string, string>;
  children: string[];
  parent: string | null;
  listeners: Map<string, MemoryListener[]>;
}

export interface MemoryDispatchInit {
  /** Handle that first received the event; defaults to the dispatched node. */
  target?: string;
  mark?: Record<string, unknown>;
  touches?: ViewTouch[];
  changedTouches?: ViewTouch[];
}

export interface MemorySnapshot {
  tag: string;
  text?: string;
  attrs: Record<string, string>;
  children: MemorySnapshot[];
}

/**
 * An in-memory DOM adapter. It records exactly what the renderer does, so a
 * test can assert that an update changed a node instead of recreating it.
 * Android and iOS provide the same `DomAdapter` surface over the WebView.
 */
export class MemoryDomAdapter implements DomAdapter {
  readonly root = "root";
  readonly nodes = new Map<string, MemoryNode>();
  readonly createdTags: string[] = [];
  theme: ResolvedTheme | null = null;
  private next = 0;

  constructor() {
    this.nodes.set(this.root, {
      tag: "#root",
      text: null,
      attrs: new Map(),
      children: [],
      parent: null,
      listeners: new Map(),
    });
  }

  private create(tag: string, text: string | null): string {
    this.next += 1;
    const handle = `n${this.next}`;
    this.nodes.set(handle, { tag, text, attrs: new Map(), children: [], parent: null, listeners: new Map() });
    return handle;
  }

  createElement(tag: string): string {
    this.createdTags.push(tag);
    return this.create(tag, null);
  }

  createText(text: string): string {
    return this.create("#text", text);
  }

  setAttribute(handle: string, name: string, value: string): void {
    this.nodes.get(handle)?.attrs.set(name, value);
  }

  removeAttribute(handle: string, name: string): void {
    this.nodes.get(handle)?.attrs.delete(name);
  }

  setText(handle: string, text: string): void {
    const node = this.nodes.get(handle);
    if (node) node.text = text;
  }

  appendChild(parent: string, child: string): void {
    const parentNode = this.nodes.get(parent);
    const childNode = this.nodes.get(child);
    if (!parentNode || !childNode) throw new Error("appendChild: unknown handle");
    childNode.parent = parent;
    parentNode.children.push(child);
  }

  insertBefore(parent: string, child: string, index: number): void {
    const parentNode = this.nodes.get(parent);
    const childNode = this.nodes.get(child);
    if (!parentNode || !childNode) throw new Error("insertBefore: unknown handle");
    if (index < 0 || index > parentNode.children.length) throw new Error("insertBefore: index out of range");
    childNode.parent = parent;
    parentNode.children.splice(index, 0, child);
  }

  removeChild(parent: string, child: string): void {
    const parentNode = this.nodes.get(parent);
    const childNode = this.nodes.get(child);
    if (!parentNode || !childNode) throw new Error("removeChild: unknown handle");
    const index = parentNode.children.indexOf(child);
    if (index === -1) throw new Error("removeChild: not a child");
    parentNode.children.splice(index, 1);
    childNode.parent = null;
  }

  addEventListener(
    handle: string,
    type: string,
    handler: (event: DomEvent) => void,
    options?: { stopPropagation?: boolean; capture?: boolean },
  ): void {
    const node = this.nodes.get(handle);
    if (!node) throw new Error("addEventListener: unknown handle");
    let list = node.listeners.get(type);
    if (!list) {
      list = [];
      node.listeners.set(type, list);
    }
    list.push({
      handler,
      capture: options?.capture === true,
      stopPropagation: options?.stopPropagation === true,
    });
  }

  removeEventListener(handle: string, type: string, handler: (event: DomEvent) => void): void {
    const list = this.nodes.get(handle)?.listeners.get(type);
    if (!list) return;
    const index = list.findIndex((entry) => entry.handler === handler);
    if (index !== -1) list.splice(index, 1);
  }

  setRootTheme(theme: ResolvedTheme): void {
    this.theme = theme;
  }

  /**
   * Simulate one DOM event on a handle. The event captures from the root down
   * and then bubbles from the target up, like WeChat: `capture-bind` runs in
   * the capture phase, `bind` and `catch` in the bubble phase, and one
   * `stopPropagation` listener ends the rest of the walk.
   */
  dispatch(handle: string, type: string, detail: Record<string, unknown> = {}, init: MemoryDispatchInit = {}): void {
    const node = this.nodes.get(handle);
    if (!node) throw new Error("dispatch: unknown handle");
    const path: string[] = [];
    let cursor: string | null = handle;
    while (cursor) {
      path.push(cursor);
      cursor = this.nodes.get(cursor)?.parent ?? null;
    }
    const targetHandle = init.target ?? handle;
    const eventFor = (currentTarget: string): DomEvent => ({
      type,
      detail,
      dataset: {},
      target: targetHandle,
      currentTarget,
      ...(init.mark ? { mark: init.mark } : {}),
      ...(init.touches ? { touches: init.touches } : {}),
      ...(init.changedTouches ? { changedTouches: init.changedTouches } : {}),
    });
    const run = (entry: MemoryListener, currentTarget: string): boolean => {
      entry.handler(eventFor(currentTarget));
      return entry.stopPropagation;
    };
    // Capture: root -> target.
    for (const current of [...path].reverse()) {
      for (const entry of [...(this.nodes.get(current)?.listeners.get(type) ?? [])]) {
        if (entry.capture && run(entry, current)) return;
      }
    }
    // Bubble: target -> root.
    for (const current of path) {
      for (const entry of [...(this.nodes.get(current)?.listeners.get(type) ?? [])]) {
        if (!entry.capture && run(entry, current)) return;
      }
    }
  }

  handleForTag(tag: string): string {
    for (const [handle, node] of this.nodes) {
      if (node.tag === tag) return handle;
    }
    throw new Error(`no node with tag ${tag}`);
  }

  snapshot(handle = this.root): MemorySnapshot {
    const node = this.nodes.get(handle);
    if (!node) throw new Error("snapshot: unknown handle");
    const snapshot: MemorySnapshot = {
      tag: node.tag,
      attrs: Object.fromEntries(node.attrs),
      children: node.children.map((child) => this.snapshot(child)),
    };
    if (node.text !== null) snapshot.text = node.text;
    return snapshot;
  }
}
