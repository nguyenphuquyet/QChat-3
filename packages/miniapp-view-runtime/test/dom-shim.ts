/**
 * A minimal DOM for executing the real `COMPONENTS_SOURCE` in Node.
 *
 * It is deliberately small: only the APIs the web components use are
 * implemented, so a component that reaches for something else fails loudly
 * instead of silently working here and breaking in the WebView.
 */

export interface ShimEventInit {
  detail?: unknown;
  bubbles?: boolean;
  composed?: boolean;
  [key: string]: unknown;
}

export class ShimEvent {
  type: string;
  detail: unknown;
  bubbles: boolean;
  composed: boolean;
  defaultPrevented = false;
  propagationStopped = false;
  target: ShimElement | null = null;

  constructor(type: string, init: ShimEventInit = {}) {
    this.type = type;
    this.detail = init.detail ?? {};
    this.bubbles = init.bubbles ?? false;
    this.composed = init.composed ?? false;
    Object.assign(this, init);
  }

  preventDefault(): void {
    this.defaultPrevented = true;
  }

  stopPropagation(): void {
    this.propagationStopped = true;
  }
}

type Listener = (event: ShimEvent) => void;

let activeDocument: ShimDocument | null = null;

/**
 * A 2D canvas context that records what a component draws. The components use
 * it for `wx-canvas` and `wx-map`; a test asserts the operations instead of
 * inspecting pixels, which Node cannot produce.
 */
export class ShimCanvasContext {
  [key: string]: unknown;
  readonly canvas: ShimElement;
  readonly operations: Array<{ name: string; args: unknown[] }> = [];
  fillStyle: unknown = "#000000";
  strokeStyle: unknown = "#000000";
  lineWidth: unknown = 1;
  font: unknown = "10px sans-serif";

  constructor(canvas: ShimElement) {
    this.canvas = canvas;
  }

  private record(name: string, args: unknown[]): void {
    this.operations.push({ name, args });
  }

  save(): void { this.record("save", []); }
  restore(): void { this.record("restore", []); }
  beginPath(): void { this.record("beginPath", []); }
  closePath(): void { this.record("closePath", []); }
  moveTo(x: number, y: number): void { this.record("moveTo", [x, y]); }
  lineTo(x: number, y: number): void { this.record("lineTo", [x, y]); }
  arc(x: number, y: number, radius: number, start: number, end: number): void {
    this.record("arc", [x, y, radius, start, end]);
  }
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void {
    this.record("arcTo", [x1, y1, x2, y2, radius]);
  }
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.record("bezierCurveTo", [a, b, c, d, e, f]);
  }
  quadraticCurveTo(a: number, b: number, c: number, d: number): void {
    this.record("quadraticCurveTo", [a, b, c, d]);
  }
  ellipse(x: number, y: number, rx: number, ry: number, rotation: number, start: number, end: number): void {
    this.record("ellipse", [x, y, rx, ry, rotation, start, end]);
  }
  rect(x: number, y: number, width: number, height: number): void { this.record("rect", [x, y, width, height]); }
  fill(path?: unknown, ...rest: unknown[]): void {
    this.record("fill", path === undefined ? [] : [path, ...rest]);
  }
  stroke(path?: unknown, ...rest: unknown[]): void {
    this.record("stroke", path === undefined ? [] : [path, ...rest]);
  }
  clip(path?: unknown, ...rest: unknown[]): void {
    this.record("clip", path === undefined ? [] : [path, ...rest]);
  }
  fillRect(x: number, y: number, width: number, height: number): void {
    this.record("fillRect", [x, y, width, height]);
  }
  strokeRect(x: number, y: number, width: number, height: number): void {
    this.record("strokeRect", [x, y, width, height]);
  }
  clearRect(x: number, y: number, width: number, height: number): void {
    this.record("clearRect", [x, y, width, height]);
  }
  fillText(text: string, x: number, y: number): void { this.record("fillText", [text, x, y]); }
  strokeText(text: string, x: number, y: number): void { this.record("strokeText", [text, x, y]); }
  translate(x: number, y: number): void { this.record("translate", [x, y]); }
  rotate(angle: number): void { this.record("rotate", [angle]); }
  scale(x: number, y: number): void { this.record("scale", [x, y]); }
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.record("transform", [a, b, c, d, e, f]);
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.record("setTransform", [a, b, c, d, e, f]);
  }
  resetTransform(): void { this.record("resetTransform", []); }
  drawImage(source: unknown, ...rest: number[]): void { this.record("drawImage", [source, ...rest]); }
  setLineDash(pattern: number[]): void { this.record("setLineDash", [pattern]); }
  getLineDash(): number[] { return []; }
  measureText(text: string): { width: number } {
    return { width: String(text).length * 6 };
  }
  createLinearGradient(...args: number[]): { addColorStop(offset: number, color: string): void } {
    const stops: Array<[number, string]> = [];
    this.record("createLinearGradient", args);
    return { addColorStop: (offset, color) => { stops.push([offset, color]); } };
  }
  createRadialGradient(...args: number[]): { addColorStop(offset: number, color: string): void } {
    const stops: Array<[number, string]> = [];
    this.record("createRadialGradient", args);
    return { addColorStop: (offset, color) => { stops.push([offset, color]); } };
  }
  createPattern(image: unknown, repetition: string): { image: unknown; repetition: string } {
    this.record("createPattern", [image, repetition]);
    return { image, repetition };
  }
  getImageData(x: number, y: number, width: number, height: number): ShimImageData {
    this.record("getImageData", [x, y, width, height]);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < data.length; index += 1) data[index] = (index * 7) & 255;
    return new ShimImageData(data, width, height);
  }
  createImageData(width: number, height: number): ShimImageData {
    this.record("createImageData", [width, height]);
    return new ShimImageData(width, height);
  }
  putImageData(image: ShimImageData, x: number, y: number, ...rest: number[]): void {
    this.record("putImageData", [image, x, y, ...rest]);
  }
}

/**
 * A stand-in `ImageData` for `putImageData`; the component constructs one from
 * decoded bytes before writing it to the context.
 */
export class ShimImageData {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;

  constructor(dataOrWidth: Uint8ClampedArray | number, widthOrHeight: number, height?: number) {
    if (typeof dataOrWidth === "number") {
      this.width = dataOrWidth;
      this.height = widthOrHeight;
      this.data = new Uint8ClampedArray(this.width * this.height * 4);
    } else {
      this.data = dataOrWidth;
      this.width = widthOrHeight;
      this.height = height ?? Math.floor(dataOrWidth.length / 4 / widthOrHeight);
    }
  }
}

/**
 * A stand-in `Path2D` that records the commands a component replays. The
 * component only needs a path object accepted by `fill`/`stroke`/`clip`.
 */
export class ShimPath2D {
  readonly ops: Array<{ op: string; args: unknown[] }> = [];

  private record(op: string, args: unknown[]): void {
    this.ops.push({ op, args });
  }

  moveTo(x: number, y: number): void { this.record("moveTo", [x, y]); }
  lineTo(x: number, y: number): void { this.record("lineTo", [x, y]); }
  arc(x: number, y: number, radius: number, start: number, end: number): void {
    this.record("arc", [x, y, radius, start, end]);
  }
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void {
    this.record("arcTo", [x1, y1, x2, y2, radius]);
  }
  rect(x: number, y: number, width: number, height: number): void {
    this.record("rect", [x, y, width, height]);
  }
  ellipse(x: number, y: number, rx: number, ry: number, rotation: number, start: number, end: number): void {
    this.record("ellipse", [x, y, rx, ry, rotation, start, end]);
  }
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.record("bezierCurveTo", [a, b, c, d, e, f]);
  }
  quadraticCurveTo(a: number, b: number, c: number, d: number): void {
    this.record("quadraticCurveTo", [a, b, c, d]);
  }
  closePath(): void { this.record("closePath", []); }
  addPath(path: ShimPath2D): void {
    for (const entry of path.ops) this.record(entry.op, entry.args.slice());
  }
}

/** A stand-in `Image` for `ctx.drawImage(path, ...)`: it loads immediately. */
export class ShimImage {  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 1;
  naturalHeight = 1;
  width = 1;
  height = 1;
  private source = "";

  set src(value: string) {
    this.source = value;
    if (typeof this.onload === "function") this.onload();
  }

  get src(): string {
    return this.source;
  }
}


export class ShimElement {
  tagName: string;
  attrs = new Map<string, string>();
  childNodes: ShimElement[] = [];
  parentNode: ShimElement | null = null;
  shadowRoot: ShimElement | null = null;
  listeners = new Map<string, Set<Listener>>();
  dispatched: ShimEvent[] = [];
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  hidden = false;
  nodeValue: string | null = null;
  value = "";
  selectionStart = 0;
  placeholder = "";
  type = "text";
  disabled = false;
  maxLength = 140;
  loading = "eager";
  naturalWidth = 0;
  naturalHeight = 0;
  scrollTop = 0;
  scrollLeft = 0;
  scrollHeight = 0;
  scrollWidth = 0;
  clientHeight = 0;
  clientWidth = 0;
  offsetWidth = 0;
  offsetHeight = 0;
  offsetTop = 0;
  offsetLeft = 0;
  srcObject: unknown = null;
  videoWidth = 0;
  videoHeight = 0;
  currentTime = 0;
  duration = 0;
  controls = false;
  loop = false;
  muted = false;
  private canvasContext: ShimCanvasContext | null = null;
  private text = "";

  constructor(tagName = "unknown") {
    this.tagName = tagName;
  }

  get parentElement(): ShimElement | null {
    return this.parentNode !== null && !this.parentNode.tagName.startsWith("#") ? this.parentNode : null;
  }

  get children(): ShimElement[] {
    return this.childNodes.filter((node) => !node.tagName.startsWith("#"));
  }

  get classList() {
    const read = (): string[] => (this.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
    return {
      add: (name: string): void => {
        const values = new Set(read());
        values.add(name);
        this.setAttribute("class", [...values].join(" "));
      },
      remove: (name: string): void => {
        const values = new Set(read());
        values.delete(name);
        if (values.size === 0) this.removeAttribute("class");
        else this.setAttribute("class", [...values].join(" "));
      },
      contains: (name: string): boolean => read().includes(name),
    };
  }

  get textContent(): string {
    if (this.text.length > 0) return this.text;
    return this.childNodes.map((node) => node.nodeValue ?? "").join("");
  }

  set textContent(value: string) {
    this.text = value;
    this.childNodes = [];
  }

  get innerHTML(): string {
    return this.childNodes.map((node) => (node.nodeValue === null ? `<${node.tagName}>` : node.nodeValue)).join("");
  }

  set innerHTML(html: string) {
    this.childNodes = [];
    this.text = "";
    parseInto(this, html);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  getAttributeNames(): string[] {
    return [...this.attrs.keys()];
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  setAttribute(name: string, value: string): void {
    const next = String(value);
    const previous = this.attrs.get(name) ?? null;
    this.attrs.set(name, next);
    if (name === "hidden") this.hidden = true;
    this.notifyAttribute(name, previous, next);
  }

  removeAttribute(name: string): void {
    const previous = this.attrs.get(name) ?? null;
    this.attrs.delete(name);
    if (name === "hidden") this.hidden = false;
    this.notifyAttribute(name, previous, null);
  }

  /** Mirrors the custom-element reaction the components depend on. */
  private notifyAttribute(name: string, previous: string | null, next: string | null): void {
    if (previous === next) return;
    const callback = (this as unknown as { attributeChangedCallback?: (name: string, from: string | null, to: string | null) => void })
      .attributeChangedCallback;
    if (typeof callback !== "function") return;
    const observed = (this.constructor as unknown as { observedAttributes?: readonly string[] }).observedAttributes;
    if (!observed || !observed.includes(name)) return;
    callback.call(this, name, previous, next);
  }

  attachShadow(_init: { mode: "open" | "closed" }): ShimElement {
    const root = new ShimElement("#shadow-root");
    root.parentNode = this;
    this.shadowRoot = root;
    return root;
  }

  appendChild(child: ShimElement): ShimElement {
    // A real appendChild moves the node: leaving it in the old parent would
    // make a move loop (append childNodes[0] until empty) never terminate.
    const previous = child.parentNode;
    if (previous && previous !== this) {
      const index = previous.childNodes.indexOf(child);
      if (index >= 0) previous.childNodes.splice(index, 1);
    }
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: ShimEvent): boolean {
    event.target = this;
    this.dispatched.push(event);
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) listener(event);
    return !event.defaultPrevented;
  }

  focus(): void {
    if (activeDocument) activeDocument.activeElement = this;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number; right: number; bottom: number } {
    const width = this.clientWidth || this.offsetWidth || 0;
    const height = this.clientHeight || this.offsetHeight || 0;
    const left = this.offsetLeft || 0;
    const top = this.offsetTop || 0;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }

  getContext(type: string): ShimCanvasContext | null {
    if (type !== "2d") return null;
    if (!this.canvasContext) this.canvasContext = new ShimCanvasContext(this);
    return this.canvasContext;
  }

  toDataURL(type = "image/png"): string {
    return `data:${type};base64,AAAA`;
  }

  play(): Promise<void> {
    return Promise.resolve();
  }

  pause(): void {}

  setPointerCapture(): void {}

  releasePointerCapture(): void {}

  querySelector(selector: string): ShimElement | null {
    for (const node of this.childNodes) {
      if (node.tagName.startsWith("#")) continue;
      if (matches(node, selector)) return node;
      const nested = node.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  querySelectorAll(selector: string): ShimElement[] {
    const found: ShimElement[] = [];
    for (const node of this.childNodes) {
      if (node.tagName.startsWith("#")) continue;
      if (matches(node, selector)) found.push(node);
      found.push(...node.querySelectorAll(selector));
    }
    return found;
  }
}

function matches(node: ShimElement, selector: string): boolean {
  if (selector.startsWith(".")) return node.classList.contains(selector.slice(1));
  if (selector.startsWith("#")) return node.getAttribute("id") === selector.slice(1);
  return node.tagName === selector;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&nbsp;/g, "\u00a0")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

const ATTRIBUTE = /([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** HTML void elements never take children, even without the trailing slash. */
const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

function parseInto(root: ShimElement, html: string): void {
  const stack: ShimElement[] = [root];
  let index = 0;
  const pushText = (text: string): void => {
    if (text.length === 0) return;
    const node = new ShimElement("#text");
    node.nodeValue = decodeEntities(text);
    node.parentNode = stack[stack.length - 1];
    stack[stack.length - 1].childNodes.push(node);
  };
  while (index < html.length) {
    const lt = html.indexOf("<", index);
    if (lt === -1) {
      pushText(html.slice(index));
      return;
    }
    pushText(html.slice(index, lt));
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      index = end === -1 ? html.length : end + 3;
      continue;
    }
    const gt = html.indexOf(">", lt);
    if (gt === -1) {
      pushText(html.slice(lt));
      return;
    }
    const inner = html.slice(lt + 1, gt);
    index = gt + 1;
    if (inner.startsWith("/")) {
      const name = inner.slice(1).trim();
      for (let depth = stack.length - 1; depth > 0; depth -= 1) {
        if (stack[depth].tagName === name) {
          stack.length = depth;
          break;
        }
      }
      continue;
    }
    const selfClosing = inner.endsWith("/");
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const space = body.search(/\s/);
    const tag = (space === -1 ? body : body.slice(0, space)).trim();
    const node = new ShimElement(tag);
    node.parentNode = stack[stack.length - 1];
    stack[stack.length - 1].childNodes.push(node);
    if (space !== -1) {
      for (const match of body.slice(space).matchAll(ATTRIBUTE)) {
        node.setAttribute(match[1], decodeEntities(match[2] ?? match[3] ?? match[4] ?? ""));
      }
    }
    if (!selfClosing && !VOID_TAGS.has(tag)) stack.push(node);
  }
}

export interface ShimDocument {
  activeElement: ShimElement | null;
  documentElement: ShimElement;
  body: ShimElement;
  visibilityState: string;
  createElement(tag: string): ShimElement;
  createTextNode(value: string): ShimElement;
  getElementById(id: string): ShimElement | null;
  createTreeWalker(root: ShimElement, whatToShow: number): { nextNode(): ShimElement | null };
  addEventListener(type: string, listener: Listener): void;
  removeEventListener(type: string, listener: Listener): void;
}

/**
 * A MediaQueryList that evaluates the query the components actually build:
 * `(min-width: 600px) and (orientation: portrait)`. The viewport is owned by
 * the shim, so a test can resize it and watch `match-media` react.
 */
export class ShimMediaQueryList {
  readonly media: string;
  matches = false;
  private readonly listeners = new Set<Listener>();

  constructor(media: string) {
    this.media = media;
  }

  addEventListener(type: string, listener: Listener): void {
    if (type === "change") this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    if (type === "change") this.listeners.delete(listener);
  }

  addListener(listener: Listener): void {
    this.listeners.add(listener);
  }

  removeListener(listener: Listener): void {
    this.listeners.delete(listener);
  }

  /** Re-evaluates the query and notifies listeners when the result flips. */
  evaluate(width: number, height: number): void {
    const next = evaluateMediaQuery(this.media, width, height);
    if (next === this.matches) return;
    this.matches = next;
    const event = new ShimEvent("change", { matches: next, media: this.media });
    for (const listener of [...this.listeners]) listener(event);
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}

const MEDIA_FEATURE = /\(\s*([a-z-]+)\s*(?::\s*([^)]+))?\)/gi;

/** True when every `and`-joined feature of the query holds. */
export function evaluateMediaQuery(query: string, width: number, height: number): boolean {
  const features = [...query.matchAll(MEDIA_FEATURE)];
  if (features.length === 0) return false;
  for (const [, name, raw] of features) {
    const value = (raw ?? "").trim().toLowerCase();
    const pixels = Number.parseFloat(value);
    switch (name.toLowerCase()) {
      case "min-width":
        if (!(width >= pixels)) return false;
        break;
      case "max-width":
        if (!(width <= pixels)) return false;
        break;
      case "min-height":
        if (!(height >= pixels)) return false;
        break;
      case "max-height":
        if (!(height <= pixels)) return false;
        break;
      case "width":
        if (width !== pixels) return false;
        break;
      case "height":
        if (height !== pixels) return false;
        break;
      case "orientation":
        if ((width > height ? "landscape" : "portrait") !== value) return false;
        break;
      default:
        return false;
    }
  }
  return true;
}

type CustomElementConstructor = new () => ShimElement;

export interface DomShim {
  context: Record<string, unknown>;
  window: {
    customElements: { define(tag: string, ctor: CustomElementConstructor): void; get(tag: string): CustomElementConstructor | undefined };
    matchMedia(query: string): ShimMediaQueryList;
    devicePixelRatio: number;
    addEventListener(type: string, listener: Listener): void;
    removeEventListener(type: string, listener: Listener): void;
    /** The `<page-meta>` / `<navigator>` hook the view installs. */
    __qchatSystemEvent?: (name: string, payload: unknown) => unknown;
  };
  customElements: DomShim["window"]["customElements"];
  document: ShimDocument;
  element(tag: string, attrs?: Record<string, string>): ShimElement;
  text(value: string): ShimElement;
  runTimers(): void;
  /** Resizes the fake viewport and notifies every live MediaQueryList. */
  setViewport(width: number, height: number): void;
  /** Makes `getUserMedia` reject with this message; `null` restores the stream. */
  setCameraError(message: string | null): void;
  /** Every MediaQueryList this shim handed out, to prove listeners are removed. */
  mediaQueries(): readonly ShimMediaQueryList[];
}

export function createDomShim(): DomShim {
  const registry = new Map<string, CustomElementConstructor>();
  const customElements = {
    define(tag: string, ctor: CustomElementConstructor): void {
      if (registry.has(tag)) throw new Error(`${tag} is already defined`);
      // A real custom element gets its tag name from the registry. The shim
      // constructor does not, so wrap it: a component that queries its light
      // DOM by tag (`wx-checkbox`, `wx-radio`, ...) must work here too.
      const registered = class extends ctor {
        constructor() {
          super();
          (this as unknown as { tagName: string }).tagName = tag;
        }
      };
      registry.set(tag, registered);
    },
    get(tag: string): CustomElementConstructor | undefined {
      return registry.get(tag);
    },
  };

  const documentElement = new ShimElement("html");
  const body = new ShimElement("body");
  documentElement.appendChild(body);
  const documentListeners = new Map<string, Set<Listener>>();

  const document: ShimDocument = {
    activeElement: null,
    documentElement,
    body,
    visibilityState: "visible",
    createElement: (tag) => new ShimElement(tag),
    createTextNode(value) {
      const node = new ShimElement("#text");
      node.nodeValue = value;
      return node;
    },
    getElementById(id) {
      const visit = (node: ShimElement): ShimElement | null => {
        for (const child of node.childNodes) {
          if (child.tagName.startsWith("#")) continue;
          if (child.getAttribute("id") === id) return child;
          const found = visit(child);
          if (found) return found;
        }
        return null;
      };
      return visit(documentElement);
    },
    createTreeWalker(root, whatToShow) {
      const nodes: ShimElement[] = [];
      const visit = (node: ShimElement): void => {
        for (const child of node.childNodes) {
          if (child.tagName === "#text") {
            if ((whatToShow & 4) !== 0) nodes.push(child);
            continue;
          }
          if ((whatToShow & 1) !== 0) nodes.push(child);
          visit(child);
        }
      };
      visit(root);
      let cursor = 0;
      return { nextNode: () => nodes[cursor++] ?? null };
    },
    addEventListener(type, listener) {
      let set = documentListeners.get(type);
      if (!set) {
        set = new Set();
        documentListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      documentListeners.get(type)?.delete(listener);
    },
  };
  activeDocument = document;

  const timers = new Map<number, () => void>();
  let nextTimer = 1;
  const setTimeout = (callback: () => void, _delay?: number): number => {
    const id = nextTimer;
    nextTimer += 1;
    timers.set(id, callback);
    return id;
  };
  const clearTimeout = (id: number): void => {
    timers.delete(id);
  };

  // The fake viewport. `matchMedia` evaluates against it, and `setViewport`
  // notifies every live query so a `match-media` test can resize the screen.
  const viewport = { width: 375, height: 667 };
  const queries: ShimMediaQueryList[] = [];
  const matchMedia = (query: string): ShimMediaQueryList => {
    const list = new ShimMediaQueryList(query);
    list.matches = evaluateMediaQuery(query, viewport.width, viewport.height);
    queries.push(list);
    return list;
  };

  const windowListeners = new Map<string, Set<Listener>>();
  const window = {
    customElements,
    matchMedia,
    devicePixelRatio: 1,
    Image: ShimImage,
    ImageData: ShimImageData,
    Path2D: ShimPath2D,
    ResizeObserver: class {
      private readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe(): void {}
      disconnect(): void {}
      refresh(): void {
        this.callback();
      }
    },
    addEventListener(type: string, listener: Listener): void {
      let set = windowListeners.get(type);
      if (!set) {
        set = new Set();
        windowListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type: string, listener: Listener): void {
      windowListeners.get(type)?.delete(listener);
    },
  };

  // `getUserMedia` returns a stream whose tracks can be stopped, so a camera
  // component's init and cleanup both run against something real enough.
  let cameraError: string | null = null;
  const mediaStream = {
    getTracks: () => [{ stop(): void {}, enabled: true }],
    getVideoTracks: () => [{ enabled: true, applyConstraints: () => Promise.resolve() }],
  };
  const navigator = {
    mediaDevices: {
      getUserMedia: () => {
        if (cameraError !== null) return Promise.reject(new Error(cameraError));
        return Promise.resolve(mediaStream);
      },
    },
  };

  const context: Record<string, unknown> = {
    window,
    customElements,
    document,
    navigator,
    HTMLElement: ShimElement,
    CustomEvent: ShimEvent,
    Image: ShimImage,
    ImageData: ShimImageData,
    Path2D: ShimPath2D,
    ResizeObserver: window.ResizeObserver,
    NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4 },
    MutationObserver: class {
      observe(): void {}
      disconnect(): void {}
    },
    requestAnimationFrame: (callback: () => void): void => callback(),
    setTimeout,
    clearTimeout,
  };

  return {
    context,
    window,
    customElements,
    document,
    element(tag, attrs = {}) {
      const element = new ShimElement(tag);
      for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
      return element;
    },
    text(value) {
      const node = new ShimElement("#text");
      node.nodeValue = value;
      return node;
    },
    runTimers() {
      const pending = [...timers.values()];
      timers.clear();
      for (const callback of pending) callback();
    },
    setViewport(width, height) {
      viewport.width = width;
      viewport.height = height;
      for (const list of queries) list.evaluate(width, height);
    },
    setCameraError(message: string | null) {
      cameraError = message;
    },
    mediaQueries() {
      return queries;
    },
  };
}
