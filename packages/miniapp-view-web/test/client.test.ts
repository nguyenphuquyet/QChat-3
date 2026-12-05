import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_BRIDGE_MESSAGE_BYTES,
  MAX_PAGE_CSS_CHARS,
  type BridgeEvent,
  type ElementNode,
} from "@qchat/miniapp-contracts";
import {
  createFakePage,
  createViewClient,
  FakeElement,
  FakeEvent,
  FakeFontSet,
  VIEW_STYLE_ID,
  type ViewClient,
  type ViewClientResult,
} from "../src/index.js";

const binding = { appId: "app1", sessionId: "s1", pageId: "p1" };

function ok(result: ViewClientResult): Extract<ViewClientResult, { ok: true }> {
  if (!result.ok) throw new Error(`expected success, got ${result.error.code}: ${result.error.message}`);
  return result;
}

function rejected(result: ViewClientResult): Extract<ViewClientResult, { ok: false }> {
  if (result.ok) throw new Error(`expected a rejection, got ${result.status}`);
  return result;
}

function event(event: string, payload: Record<string, unknown>, overrides: Partial<BridgeEvent> = {}): BridgeEvent {
  return { v: 1, kind: "event", ...binding, event, payload, ...overrides };
}

function tree(seq: number, text: string, theme: "light" | "dark" = "light", pageId = binding.pageId): Record<string, unknown> {
  return {
    pageId,
    seq,
    update: {
      kind: "tree",
      theme,
      tree: {
        type: "element",
        tag: "wx-view",
        props: { class: "page" },
        children: [{ type: "element", tag: "wx-text", props: {}, children: [{ type: "text", text }] }],
      },
    },
  };
}

function interactiveTree(parentCatch: boolean | null = false, childCatch = false): Record<string, unknown> {
  const parent: ElementNode = {
    type: "element",
    tag: "wx-view",
    props: {},
    ...(parentCatch === null ? {} : { events: { tap: { handler: "parent", catch: parentCatch } } }),
    children: [
      {
        type: "element",
        tag: "wx-button",
        props: { type: "primary" },
        dataset: { action: "increment" },
        events: { tap: { handler: "child", catch: childCatch } },
        children: [{ type: "text", text: "add" }],
      },
    ],
  };
  return { pageId: binding.pageId, seq: 1, update: { kind: "tree", theme: "light", tree: parent } };
}

interface Setup {
  document: ReturnType<typeof createFakePage>["document"];
  root: FakeElement;
  sent: BridgeEvent[];
  client: ViewClient;
}

function setup(
  send?: (message: BridgeEvent) => void,
  window?: {
    scrollTo?: (x: number, y: number) => void;
    scrollX?: number;
    scrollY?: number;
    pageYOffset?: number;
    innerWidth?: number;
    innerHeight?: number;
    __qchatOffscreenCanvas?: (key: string, width: number, height: number) => unknown;
  },
  userAgent?: string,
): Setup {
  const page = createFakePage();
  const sent: BridgeEvent[] = [];
  const client = createViewClient({
    document: page.document,
    root: page.root,
    binding,
    ...(window ? { window } : {}),
    ...(userAgent === undefined ? {} : { userAgent }),
    send: send ?? ((message) => sent.push(message)),
    now: () => 42,
  });
  return { document: page.document, root: page.root, sent, client };
}

function viewEvents(sent: BridgeEvent[]): BridgeEvent[] {
  return sent.filter((message) => message.event === "view.event");
}

test("ready announces the binding the host issued", () => {
  const { sent, client } = setup();
  assert.deepEqual(ok(client.ready()), { ok: true, status: "ready" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].event, "view.ready");
  assert.equal(sent[0].kind, "event");
  assert.equal(sent[0].appId, binding.appId);
  assert.equal(sent[0].sessionId, binding.sessionId);
  assert.equal(sent[0].pageId, binding.pageId);
});

test("page scroll, reach bottom and resize reach the host as page lifecycles", () => {
  const listeners = new Map<string, () => void>();
  const window = {
    scrollY: 0,
    innerWidth: 390,
    innerHeight: 600,
    addEventListener(type: string, listener: () => void) {
      listeners.set(type, listener);
    },
    removeEventListener(type: string) {
      listeners.delete(type);
    },
  };
  const { root, sent, client } = setup(undefined, window);

  // No page is drawn yet, so a scroll cannot be attributed to one.
  listeners.get("scroll")?.();
  assert.equal(viewEvents(sent).some((message) => message.payload.handler === "onPageScroll"), false);

  ok(client.receive(event("view.render", tree(1, "scrollable"))));
  (root as unknown as { scrollHeight: number }).scrollHeight = 1000;

  window.scrollY = 120;
  listeners.get("scroll")?.();
  const first = viewEvents(sent).filter((message) => message.payload.handler === "onPageScroll");
  assert.equal(first.length, 1);
  assert.deepEqual(first[0]?.payload.detail, { scrollTop: 120 });

  // The same offset does not repeat the event.
  listeners.get("scroll")?.();
  assert.equal(viewEvents(sent).filter((message) => message.payload.handler === "onPageScroll").length, 1);

  // 400 + 600 is within 50px of the 1000px content: onReachBottom fires once.
  window.scrollY = 400;
  listeners.get("scroll")?.();
  const bottom = viewEvents(sent).filter((message) => message.payload.handler === "onReachBottom");
  assert.equal(bottom.length, 1);
  assert.deepEqual(bottom[0]?.payload.detail, {});
  listeners.get("scroll")?.();
  assert.equal(viewEvents(sent).filter((message) => message.payload.handler === "onReachBottom").length, 1);

  // Scrolling back up re-arms the bottom event.
  window.scrollY = 200;
  listeners.get("scroll")?.();
  window.scrollY = 400;
  listeners.get("scroll")?.();
  assert.equal(viewEvents(sent).filter((message) => message.payload.handler === "onReachBottom").length, 2);

  listeners.get("resize")?.();
  const resize = viewEvents(sent).filter((message) => message.payload.handler === "onResize");
  assert.equal(resize.length, 1);
  assert.deepEqual(resize[0]?.payload.detail, {
    size: { windowWidth: 390, windowHeight: 600 },
  });

  ok(client.destroy());
  assert.equal(listeners.has("scroll"), false, "scroll listener is removed");
  assert.equal(listeners.has("resize"), false, "resize listener is removed");
});

test("a full tree renders text, attributes and the page-root theme", () => {
  const { document, root, client } = setup();
  assert.deepEqual(ok(client.receive(event("view.render", tree(1, "hello", "dark")))), { ok: true, status: "tree" });
  assert.equal(root.children.length, 1);
  const view = root.children[0] as FakeElement;
  assert.equal(view.tag, "wx-view");
  assert.equal(view.getAttribute("class"), "page");
  assert.equal(view.textContent, "hello");
  assert.equal(document.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(document.documentElement.style.properties.get("color-scheme"), "dark");
  assert.equal(client.seq(), 1);
  assert.equal(client.pageId(), "p1");
});

test("later ops update the same DOM nodes", () => {
  const { document, root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "one"))));
  const view = root.children[0] as FakeElement;
  const text = view.children[0] as FakeElement;

  const payload: Record<string, unknown> = {
    pageId: "p1",
    seq: 2,
    update: { kind: "ops", theme: "dark", ops: [{ op: "setText", path: [0, 0], text: "two" }] },
  };
  assert.deepEqual(ok(client.receive(event("view.render", payload))), { ok: true, status: "ops" });
  assert.equal(root.children[0], view);
  assert.equal(view.children[0], text);
  assert.equal(view.textContent, "two");
  assert.equal(document.documentElement.getAttribute("data-theme"), "dark");
});

test("a stale or duplicate sequence is ignored, never replayed", () => {
  const { root, client } = setup();
  ok(client.receive(event("view.render", tree(2, "first"))));
  assert.deepEqual(ok(client.receive(event("view.render", tree(2, "second")))), { ok: true, status: "ignored" });
  assert.equal(root.textContent, "first");
  assert.deepEqual(
    ok(
      client.receive(
        event("view.render", {
          pageId: "p1",
          seq: 1,
          update: { kind: "ops", theme: "light", ops: [{ op: "setText", path: [0, 0], text: "third" }] },
        }),
      ),
    ),
    { ok: true, status: "ignored" },
  );
  assert.equal(root.textContent, "first");
});

test("ops before a tree are rejected and reported to the host", () => {
  const { root, sent, client } = setup();
  const result = rejected(
    client.receive(
      event("view.render", {
        pageId: "p1",
        seq: 1,
        update: { kind: "ops", theme: "light", ops: [{ op: "setText", path: [0], text: "x" }] },
      }),
    ),
  );
  assert.equal(result.error.code, "BRIDGE_INVALID_MESSAGE");
  assert.equal(root.children.length, 0);
  assert.equal(sent.some((message) => message.event === "view.error"), true);
  assert.equal(client.seq(), 0);
});

test("a tree for another page switches the page in the same view", () => {
  const { root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  assert.equal(client.pageId(), "p1");

  assert.deepEqual(ok(client.receive(event("view.render", tree(2, "detail", "dark", "p2")))), { ok: true, status: "tree" });
  assert.equal(client.pageId(), "p2");
  assert.equal(root.children.length, 1);
  assert.equal(root.textContent, "detail");

  assert.deepEqual(ok(client.receive(event("view.render", tree(3, "home again", "light", "p1")))), { ok: true, status: "tree" });
  assert.equal(client.pageId(), "p1");
  assert.equal(root.textContent, "home again");
});

test("ops for a page that is not drawn are rejected", () => {
  const { root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.render", tree(2, "detail", "light", "p2"))));

  const result = rejected(
    client.receive(
      event("view.render", {
        pageId: "p1",
        seq: 3,
        update: { kind: "ops", theme: "light", ops: [{ op: "setText", path: [0, 0], text: "stale" }] },
      }),
    ),
  );
  assert.equal(result.error.code, "BRIDGE_PAGE_MISMATCH");
  assert.equal(root.textContent, "detail");
  assert.equal(client.pageId(), "p2");
});

test("an envelope bound to another page is rejected before its payload", () => {
  const { client } = setup();
  const result = rejected(client.receive(event("view.render", tree(1, "x"), { pageId: "p2" })));
  assert.equal(result.error.code, "BRIDGE_PAGE_MISMATCH");
});

test("a tap returns to the host with handler, dataset, detail and timestamp", () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", interactiveTree(null))));
  const view = root.children[0] as FakeElement;
  const button = view.children[0] as FakeElement;
  button.dispatchEvent(new FakeEvent("click", { clientX: 12, clientY: 34 }));

  const events = viewEvents(sent);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].payload, {
    handler: "child",
    type: "tap",
    detail: { x: 12, y: 34 },
    dataset: { action: "increment" },
    target: { id: "", dataset: { action: "increment" }, tagName: "wx-button" },
    currentTarget: { id: "", dataset: { action: "increment" }, tagName: "wx-button" },
    catch: false,
    timeStamp: 42,
  });
});

test("catch stops propagation at the element; bind lets the event bubble", () => {
  const caught = setup();
  ok(caught.client.receive(event("view.render", interactiveTree(false, true))));
  const caughtView = caught.root.children[0] as FakeElement;
  (caughtView.children[0] as FakeElement).dispatchEvent(new FakeEvent("click"));
  assert.deepEqual(
    viewEvents(caught.sent).map((message) => (message.payload as { handler: string }).handler),
    ["child"],
  );

  const bubbled = setup();
  ok(bubbled.client.receive(event("view.render", interactiveTree(false, false))));
  const bubbledView = bubbled.root.children[0] as FakeElement;
  (bubbledView.children[0] as FakeElement).dispatchEvent(new FakeEvent("click"));
  assert.deepEqual(
    viewEvents(bubbled.sent).map((message) => (message.payload as { handler: string }).handler),
    ["child", "parent"],
  );
});

test("an input event reads the component value", () => {
  const { root, sent, client } = setup();
  const payload: Record<string, unknown> = {
    pageId: "p1",
    seq: 1,
    update: {
      kind: "tree",
      theme: "light",
      tree: {
        type: "element",
        tag: "wx-view",
        props: {},
        children: [
          {
            type: "element",
            tag: "wx-input",
            props: {},
            events: { input: { handler: "onInput" } },
            children: [],
          },
        ],
      },
    },
  };
  ok(client.receive(event("view.render", payload)));
  const input = (root.children[0] as FakeElement).children[0] as FakeElement;
  input.value = "hello";
  input.dispatchEvent(new FakeEvent("input"));
  const events = viewEvents(sent);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].payload, {
    handler: "onInput",
    type: "input",
    detail: { value: "hello" },
    dataset: {},
    target: { id: "", dataset: {}, tagName: "wx-input" },
    currentTarget: { id: "", dataset: {}, tagName: "wx-input" },
    catch: false,
    timeStamp: 42,
  });
});

test("a theme event changes the root only and never reloads the tree", () => {
  const { document, root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello", "dark"))));
  const view = root.children[0];
  assert.deepEqual(ok(client.receive(event("view.theme", { theme: "light" }))), { ok: true, status: "theme" });
  assert.equal(document.documentElement.getAttribute("data-theme"), "light");
  assert.equal(document.documentElement.style.properties.get("color-scheme"), "light");
  assert.equal(root.children[0], view);
  assert.equal(client.seq(), 1);
});

test("an invalid theme is rejected without touching the root", () => {
  const { document, client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello", "dark"))));
  const result = rejected(client.receive(event("view.theme", { theme: "auto" })));
  assert.equal(result.error.code, "BRIDGE_INVALID_MESSAGE");
  assert.equal(document.documentElement.getAttribute("data-theme"), "dark");
});

test("view.destroy removes the tree and keeps the view open for the next page", () => {
  const { root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.render", tree(2, "detail", "light", "p2"))));
  assert.deepEqual(ok(client.receive(event("view.destroy", {}))), { ok: true, status: "destroyed" });
  assert.equal(root.children.length, 0);
  assert.equal(client.pageId(), null);
  // `wx.navigateBack` popped the detail page: the page below starts from a tree.
  assert.deepEqual(ok(client.receive(event("view.render", tree(3, "home again", "light", "p1")))), { ok: true, status: "tree" });
  assert.equal(root.textContent, "home again");
});

test("the handle's destroy closes the page for good", () => {
  const { root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello"))));
  assert.deepEqual(ok(client.destroy()), { ok: true, status: "destroyed" });
  assert.equal(root.children.length, 0);
  assert.equal(rejected(client.receive(event("view.render", tree(2, "again")))).error.code, "BRIDGE_PAGE_CLOSED");
});

test("the tree that starts a page swaps in that page's stylesheet", () => {
  const { document, client } = setup();
  ok(client.receive(event("view.render", { ...tree(1, "home"), css: ".home{color:red}" })));
  const style = document.documentElement.children.find(
    (child) => child instanceof FakeElement && child.tag === "style",
  ) as FakeElement | undefined;
  assert.ok(style, "the view creates a style element when the host injected none");
  assert.equal(style.getAttribute("id"), VIEW_STYLE_ID);
  assert.equal(style.textContent, ".home{color:red}");

  // `wx.navigateTo`: the same element now holds the new page's CSS.
  ok(client.receive(event("view.render", { ...tree(2, "detail", "dark", "p2"), css: ".detail{padding:0}" })));
  assert.equal(style.textContent, ".detail{padding:0}");
  assert.equal(
    document.documentElement.children.filter((child) => child instanceof FakeElement && child.tag === "style").length,
    1,
  );

  // Path ops never carry CSS and never touch the stylesheet.
  ok(client.receive(event("view.render", { pageId: "p2", seq: 3, update: { kind: "ops", theme: "dark", ops: [{ op: "setText", path: [0, 0], text: "x" }] } })));
  assert.equal(style.textContent, ".detail{padding:0}");
});

test("a stylesheet the host injected before start is reused", () => {
  const page = createFakePage();
  const injected = page.document.createElement("style");
  injected.setAttribute("id", VIEW_STYLE_ID);
  page.document.register(VIEW_STYLE_ID, injected);
  page.document.documentElement.appendChild(injected);
  const client = createViewClient({
    document: page.document,
    root: page.root,
    binding,
    send: () => undefined,
    now: () => 42,
  });

  ok(client.receive(event("view.render", { ...tree(1, "home"), css: ".entry{color:red}" })));
  assert.equal(injected.textContent, ".entry{color:red}");
  assert.equal(page.document.documentElement.children.length, 3, "head, the page root and the one style element");
});

test("a tree with an oversized stylesheet is rejected before it touches the page", () => {
  const { document, client } = setup();
  const result = rejected(
    client.receive(event("view.render", { ...tree(1, "home"), css: "x".repeat(MAX_PAGE_CSS_CHARS + 1) })),
  );
  assert.equal(result.error.code, "BRIDGE_INVALID_MESSAGE");
  assert.equal(
    document.documentElement.children.filter((child) => child instanceof FakeElement && child.tag === "style").length,
    0,
  );
});

test("an unsafe tree is rejected before it reaches the DOM", () => {
  const { root, sent, client } = setup();
  const result = rejected(
    client.receive(
      event("view.render", {
        pageId: "p1",
        seq: 1,
        update: {
          kind: "tree",
          theme: "light",
          tree: { type: "element", tag: "script", props: {}, children: [] },
        },
      }),
    ),
  );
  assert.equal(result.error.code, "BRIDGE_INVALID_MESSAGE");
  assert.equal(root.children.length, 0);
  assert.equal(sent.some((message) => message.event === "view.error"), true);
});

test("a JSON string and an object are both accepted", () => {
  const { client } = setup();
  assert.deepEqual(ok(client.receive(JSON.stringify(event("view.render", tree(1, "json"))))), {
    ok: true,
    status: "tree",
  });
});

test("an oversized message is rejected before JSON parsing", () => {
  const { client } = setup();
  const result = rejected(client.receive("x".repeat(MAX_BRIDGE_MESSAGE_BYTES + 1)));
  assert.equal(result.error.code, "BRIDGE_TOO_LARGE");
});

test("a lost host channel closes the page instead of throwing", () => {
  let calls = 0;
  const { client } = setup(() => {
    calls += 1;
    throw new Error("the WebView is gone");
  });
  assert.equal(rejected(client.ready()).error.code, "BRIDGE_PAGE_CLOSED");
  assert.equal(rejected(client.receive(event("view.render", tree(1, "x")))).error.code, "BRIDGE_PAGE_CLOSED");
  assert.equal(calls, 1);
});

test("the binding is validated before a client exists", () => {
  const page = createFakePage();
  assert.throws(
    () =>
      createViewClient({
        document: page.document,
        root: page.root,
        binding: { appId: "app1", sessionId: "s1", pageId: "page-1" },
        send: () => undefined,
      }),
    /invalid view binding/,
  );
});

function commandTree(): Record<string, unknown> {
  return {
    pageId: binding.pageId,
    seq: 1,
    update: {
      kind: "tree",
      theme: "light",
      tree: {
        type: "element",
        tag: "wx-view",
        props: {},
        children: [{ type: "element", tag: "wx-canvas", props: { id: "cv2d" }, children: [] }],
      },
    },
  };
}

function textTree(): Record<string, unknown> {
  return {
    pageId: binding.pageId,
    seq: 1,
    update: {
      kind: "tree",
      theme: "light",
      tree: {
        type: "element",
        tag: "wx-view",
        props: {},
        children: [
          {
            type: "element",
            tag: "wx-text",
            props: { id: "t1" },
            children: [{ type: "text", text: "abcdefghijklmnopqrst" }],
          },
        ],
      },
    },
  };
}

function commandReplies(sent: BridgeEvent[]): Array<Record<string, unknown>> {
  return viewEvents(sent)
    .filter((message) => (message.payload as Record<string, unknown>).handler === "__qchatViewCommand")
    .map((message) => (message.payload as Record<string, unknown>).detail as Record<string, unknown>);
}

test("view.command runs a component command and replies through view.event", async () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", commandTree())));
  const view = root.children[0] as FakeElement;
  const canvas = view.children[0] as FakeElement;
  canvas.__qchatCommand = () => Promise.resolve({ width: 10, height: 20 });
  const result = ok(
    client.receive(
      event("view.command", { commandId: "c1", tag: "canvas", target: "cv2d", command: "resize", params: {} }),
    ),
  );
  assert.equal(result.status, "command");
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const replies = commandReplies(sent);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].commandId, "c1");
  assert.equal(replies[0].ok, true);
  assert.deepEqual(replies[0].result, { width: 10, height: 20 });
});

test("view.command answers a missing target with an error reply", async () => {
  const { sent, client } = setup();
  ok(client.receive(event("view.render", commandTree())));
  ok(client.receive(event("view.command", { commandId: "c2", tag: "canvas", target: "nope", command: "draw", params: {} })));
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const replies = commandReplies(sent);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].ok, false);
  assert.equal((replies[0].error as Record<string, unknown>).code, "VIEW_TARGET_MISSING");
});

test("view.command routes an offscreen canvas to the components factory", async () => {
  const calls: Array<[string, number, number]> = [];
  const window = {
    __qchatOffscreenCanvas(key: string, width: number, height: number) {
      calls.push([key, width, height]);
      return { __qchatCommand: () => Promise.resolve({ applied: 1, width, height }) };
    },
  };
  const { sent, client } = setup(undefined, window);
  ok(
    client.receive(
      event("view.command", {
        commandId: "c20",
        tag: "canvas",
        target: "__qchatOffscreen1",
        command: "draw",
        params: { actions: [] },
        offscreen: true,
        width: 2,
        height: 1,
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const replies = commandReplies(sent);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].ok, true);
  assert.deepEqual(replies[0].result, { applied: 1, width: 2, height: 1 });
  assert.deepEqual(calls, [["__qchatOffscreen1", 2, 1]]);

  // The second command reuses the detached canvas instead of making another.
  ok(
    client.receive(
      event("view.command", {
        commandId: "c21",
        tag: "canvas",
        target: "__qchatOffscreen1",
        command: "resize",
        params: { width: 4, height: 3 },
        offscreen: true,
        width: 2,
        height: 1,
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.equal(calls.length, 1);
});

test("view.command text merges the measured line boxes of a character range", async () => {
  const { document, sent, client } = setup();
  ok(client.receive(event("view.render", textTree())));
  ok(
    client.receive(
      event("view.command", {
        commandId: "c30",
        tag: "text",
        target: "t1",
        command: "getBoxesForRange",
        params: { start: 2, end: 14 },
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  let replies = commandReplies(sent);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].ok, true);
  assert.deepEqual(replies[0].result, {
    boxes: [
      { left: 16, top: 0, width: 64, height: 16 },
      { left: 0, top: 16, width: 32, height: 16 },
    ],
  });

  // Bad offsets and a missing target answer errors instead of empty boxes.
  ok(
    client.receive(
      event("view.command", { commandId: "c31", tag: "text", target: "t1", command: "getBoxesForRange", params: { start: 4, end: 2 } }),
    ),
  );
  ok(
    client.receive(
      event("view.command", { commandId: "c32", tag: "text", target: "t1", command: "getBoxesForRange", params: { start: 0, end: 99 } }),
    ),
  );
  ok(
    client.receive(
      event("view.command", { commandId: "c33", tag: "text", target: "nope", command: "getBoxesForRange", params: { start: 0, end: 1 } }),
    ),
  );
  for (let index = 0; index < 9; index += 1) await Promise.resolve();
  replies = commandReplies(sent);
  assert.equal(replies.length, 4);
  assert.equal((replies[1].error as Record<string, unknown>).code, "VIEW_TEXT_RANGE_INVALID");
  assert.equal((replies[2].error as Record<string, unknown>).code, "VIEW_TEXT_RANGE_INVALID");
  assert.equal((replies[3].error as Record<string, unknown>).code, "VIEW_TARGET_MISSING");

  // A WebView without Range refuses instead of pretending the text is empty.
  (document as any).createRange = undefined;
  ok(
    client.receive(
      event("view.command", { commandId: "c34", tag: "text", target: "t1", command: "getBoxesForRange", params: { start: 0, end: 2 } }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  replies = commandReplies(sent);
  assert.equal((replies[4].error as Record<string, unknown>).code, "VIEW_TARGET_UNSUPPORTED");
});

test("view.command query returns the selected nodes", async () => {
  const { sent, client } = setup();
  ok(client.receive(event("view.render", commandTree())));
  ok(
    client.receive(
      event("view.command", {
        commandId: "c3",
        tag: "query",
        target: "",
        command: "select",
        params: { selector: "wx-canvas", fields: { size: true } },
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const replies = commandReplies(sent);
  assert.equal(replies.length, 1);
  const items = (replies[0].result as Record<string, unknown>).items as Array<Record<string, unknown>>;
  assert.equal(items.length, 1);
  assert.equal(items[0].width, 0);
  assert.equal(items[0].height, 0);
});

test("view.command query reports the viewport for selectViewport", async () => {
  const { sent, client } = setup(undefined, { scrollX: 3, scrollY: 120, innerWidth: 390, innerHeight: 844 });
  ok(client.receive(event("view.render", commandTree())));
  ok(
    client.receive(
      event("view.command", {
        commandId: "c4",
        tag: "query",
        target: "",
        command: "select",
        params: { selector: "", viewport: true, fields: { rect: true, size: true, scrollOffset: true } },
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const replies = commandReplies(sent);
  assert.equal(replies.length, 1);
  const items = (replies[0].result as Record<string, unknown>).items as Array<Record<string, unknown>>;
  assert.deepEqual(items, [
    { left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844, scrollLeft: 3, scrollTop: 120 },
  ]);
});

test("view.command rejects a malformed command before it reaches the DOM", () => {
  const { client } = setup();
  ok(client.receive(event("view.render", commandTree())));
  const result = rejected(
    client.receive(event("view.command", { commandId: "nope", tag: "canvas", target: "", command: "draw", params: {} })),
  );
  assert.equal(result.error.code, "BRIDGE_INVALID_MESSAGE");
});

function systemEvents(sent: BridgeEvent[], handler: string): Array<Record<string, unknown>> {
  return viewEvents(sent)
    .filter((message) => (message.payload as Record<string, unknown>).handler === handler)
    .map((message) => (message.payload as Record<string, unknown>).detail as Record<string, unknown>);
}

test("page-meta is applied to the document and forwarded to the host", () => {
  const { document, root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello"))));
  const result = client.systemEvent("page-meta", {
    token: "m1",
    meta: {
      backgroundColor: "#101010",
      backgroundTextStyle: "light",
      navigationStyle: "custom",
      pageStyle: "padding: 4px",
      rootFontSize: "18px",
      navigationBarTitleText: "Chat",
    },
  });
  assert.equal(result, undefined);
  const page = document.documentElement;
  assert.equal(page.style.properties.get("background-color"), "#101010");
  assert.equal(page.style.properties.get("font-size"), "18px");
  assert.equal(page.getAttribute("data-background-text-style"), "light");
  assert.equal(page.getAttribute("data-navigation-style"), "custom");
  assert.equal(root.getAttribute("style"), "padding: 4px");

  const forwarded = systemEvents(sent, "__qchatPageMeta");
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].meta && (forwarded[0].meta as Record<string, unknown>).navigationBarTitleText, "Chat");
});

test("page-meta rejects an invalid snapshot without touching the document", () => {
  const { document, root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello"))));
  client.systemEvent("page-meta", { token: "m1", meta: { backgroundColor: "red" } });
  assert.equal(document.documentElement.style.properties.get("background-color") ?? "", "");
  assert.equal(root.getAttribute("style"), null);
  assert.equal(sent.some((message) => message.event === "view.error"), true);
  assert.equal(systemEvents(sent, "__qchatPageMeta").length, 0);
});

test("a stale page-meta teardown cannot clear the page that replaced it", () => {
  const { document, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello"))));
  client.systemEvent("page-meta", { token: "m1", meta: { backgroundColor: "#101010" } });
  // The next page connects its own <page-meta> before the old element is
  // disconnected, so the old token must be ignored.
  client.systemEvent("page-meta", { token: "m2", meta: { backgroundColor: "#202020" } });
  client.systemEvent("page-meta", { token: "m1", meta: null });
  assert.equal(document.documentElement.style.properties.get("background-color"), "#202020");
  const forwarded = systemEvents(sent, "__qchatPageMeta");
  assert.equal(forwarded.at(-1)?.meta && (forwarded.at(-1)!.meta as Record<string, unknown>).backgroundColor, "#202020");

  client.systemEvent("page-meta", { token: "m2", meta: null });
  assert.equal(document.documentElement.style.properties.get("background-color"), "");
  assert.equal(systemEvents(sent, "__qchatPageMeta").at(-1)?.meta, null);
});

test("a new page tree resets the previous page's metadata", () => {
  const { document, root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "one"))));
  client.systemEvent("page-meta", {
    token: "m1",
    meta: { backgroundColor: "#101010", pageStyle: "padding: 4px", navigationStyle: "custom" },
  });
  ok(client.receive(event("view.render", tree(2, "two", "light", "p2"))));
  assert.equal(document.documentElement.style.properties.get("background-color"), "");
  assert.equal(document.documentElement.getAttribute("data-navigation-style"), null);
  assert.equal(root.getAttribute("style"), null);
  // The reset is local; the host already knows the page changed.
  assert.equal(systemEvents(sent, "__qchatPageMeta").length, 1);
});

test("navigator taps ask the host and settle only on its answer", async () => {
  const { sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello"))));
  const pending = client.systemEvent("navigator", {
    url: "/pages/about/about?from=home",
    openType: "navigate",
    delta: 2,
    target: "self",
  }) as Promise<Record<string, unknown>>;

  const requests = systemEvents(sent, "__qchatNavigator");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "/pages/about/about?from=home");
  assert.equal(requests[0].openType, "navigate");
  assert.equal(requests[0].delta, 2);
  const requestId = requests[0].requestId as string;
  assert.match(requestId, /^n[0-9]+$/);

  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "navigator",
        target: requestId,
        command: "result",
        params: { ok: true },
      }),
    ),
  );
  const outcome = await pending;
  assert.equal(outcome.ok, true);
  assert.equal(outcome.errMsg, "navigator:ok");
});

test("a refused navigator resolves with the host's real error", async () => {
  const { sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello"))));
  const pending = client.systemEvent("navigator", { url: "/pages/missing/missing", openType: "navigate", delta: 1 }) as Promise<
    Record<string, unknown>
  >;
  const requestId = systemEvents(sent, "__qchatNavigator")[0].requestId as string;
  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "navigator",
        target: requestId,
        command: "result",
        params: { ok: false, error: { code: "NAVIGATION_INVALID_ROUTE", message: "not declared" } },
      }),
    ),
  );
  const outcome = await pending;
  assert.equal(outcome.ok, false);
  assert.match(String(outcome.errMsg), /not declared/);
  assert.deepEqual(outcome.error, { code: "NAVIGATION_INVALID_ROUTE", message: "not declared" });
});

test("an invalid navigator request fails without reaching the host", async () => {
  const { sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello"))));
  const outcome = (await client.systemEvent("navigator", {
    url: "",
    openType: "navigate",
    delta: 1,
    target: "self",
  })) as Record<string, unknown>;
  assert.equal(outcome.ok, false);
  assert.equal((outcome.error as Record<string, unknown>).code, "API_INVALID_ARGUMENT");
  assert.equal(systemEvents(sent, "__qchatNavigator").length, 0);
});

test("closing the page fails every pending navigator instead of hanging it", async () => {
  const { client } = setup();
  ok(client.receive(event("view.render", tree(1, "hello"))));
  const pending = client.systemEvent("navigator", { url: "/pages/about/about", openType: "navigate", delta: 1 }) as Promise<
    Record<string, unknown>
  >;
  ok(client.destroy());
  const outcome = await pending;
  assert.equal(outcome.ok, false);
  assert.equal((outcome.error as Record<string, unknown>).code, "BRIDGE_PAGE_CLOSED");
});

test("systemEvent is inert after destroy", () => {
  const { sent, client } = setup();
  ok(client.destroy());
  assert.equal(client.systemEvent("page-meta", { token: "m1", meta: { backgroundColor: "#000" } }), undefined);
  assert.equal(systemEvents(sent, "__qchatPageMeta").length, 0);
});

test("view.command scrollTo drives the page scroll owner and pull-down answers", async () => {
  const scrolls: Array<[number, number]> = [];
  const { sent, client } = setup(undefined, {
    scrollTo(x, y) {
      scrolls.push([x, y]);
    },
    scrollY: 25,
  });
  ok(client.receive(event("view.render", tree(1, "hello"))));

  ok(
    client.receive(
      event("view.command", {
        commandId: "c10",
        tag: "page",
        target: "",
        command: "scrollTo",
        params: { scrollLeft: 4, scrollTop: 120 },
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.deepEqual(scrolls, [[4, 120]]);

  ok(
    client.receive(
      event("view.command", {
        commandId: "c11",
        tag: "page",
        target: "",
        command: "startPullDownRefresh",
        params: {},
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const replies = commandReplies(sent);
  assert.deepEqual(
    replies.map((reply) => reply.commandId),
    ["c10", "c11"],
  );
  assert.equal(replies.every((reply) => reply.ok === true), true);
});

test("view.command scrollTo selector measures the target against the page", async () => {
  const scrolls: Array<[number, number]> = [];
  const { root, client } = setup(undefined, {
    scrollTo(x, y) {
      scrolls.push([x, y]);
    },
    scrollY: 30,
  });
  ok(client.receive(event("view.render", tree(1, "hello"))));
  const target = root.children[0] as FakeElement;
  target.getBoundingClientRect = () => ({ left: 2, top: 75, right: 12, bottom: 95, width: 10, height: 20 });

  ok(
    client.receive(
      event("view.command", {
        commandId: "c12",
        tag: "page",
        target: "",
        command: "scrollTo",
        params: { selector: "wx-view" },
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.deepEqual(scrolls, [[2, 105]]);
});

const BAR_TOP = "calc(env(safe-area-inset-top, 24px) + 44px)";

function chromeNavigation(
  overrides: Partial<{
    visible: boolean;
    title: string;
    backgroundColor: string;
    frontColor: string;
    loading: boolean;
    back: boolean;
    home: boolean;
    homeRoute: string;
  }> = {},
): {
  navigation: {
    visible: boolean;
    title: string;
    backgroundColor: string;
    frontColor: string;
    loading: boolean;
    back: boolean;
    home: boolean;
    homeRoute: string;
  };
} {
  return {
    navigation: {
      visible: true,
      title: "Home",
      backgroundColor: "#112233",
      frontColor: "#ffffff",
      loading: false,
      back: false,
      home: false,
      homeRoute: "",
      ...overrides,
    },
  };
}

function tabBarItem(
  pagePath: string,
  text: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    pagePath,
    text,
    iconPath: "",
    selectedIconPath: "",
    badge: null,
    redDot: false,
    ...extra,
  };
}

function chromeWithTabBar(
  tabBar: Record<string, unknown> = {},
  navigation: Record<string, unknown> | null = null,
): Record<string, unknown> {
  return {
    navigation:
      navigation === null
        ? chromeNavigation().navigation
        : { ...chromeNavigation().navigation, ...navigation },
    tabBar: {
      visible: true,
      selected: 0,
      color: "#7a7e83",
      selectedColor: "#3cc51f",
      backgroundColor: "#ffffff",
      borderStyle: "black",
      position: "bottom",
      items: [
        tabBarItem("pages/index/index", "Home"),
        tabBarItem("pages/me/me", "Me"),
      ],
      ...tabBar,
    },
  };
}

test("view.chrome draws WeChat's navigation bar inside the page document", () => {
  const { document, root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  assert.deepEqual(ok(client.receive(event("view.chrome", chromeNavigation()))), { ok: true, status: "chrome" });

  const bar = root.querySelector("[data-qchat-chrome]");
  assert.ok(bar);
  assert.equal(bar.getAttribute("role"), "navigation");
  assert.equal(bar.style?.properties.get("background"), "#112233");
  assert.equal(bar.style?.properties.get("color"), "#ffffff");
  assert.equal(bar.style?.properties.get("height"), BAR_TOP);
  assert.equal(bar.style?.properties.get("padding-top"), "env(safe-area-inset-top, 24px)");
  assert.equal(bar.querySelector("[data-qchat-chrome-title]")?.textContent, "Home");
  assert.equal(bar.querySelector("[data-qchat-chrome-action='back']")?.style?.properties.get("display"), "none");
  assert.equal(bar.querySelector("[data-qchat-chrome-loading]")?.style?.properties.get("display"), "none");
  // The page tree starts below the bar; a page-style attribute cannot wipe it
  // because the padding lives in a CSS variable on <html>.
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-top"), BAR_TOP);
  const injected = document.head.querySelector("#qchat-chrome-style");
  assert.ok(injected?.textContent.includes("--qchat-chrome-top"));
  assert.ok(injected?.textContent.includes("@keyframes qchat-chrome-spin"));

  ok(client.receive(event("view.chrome", chromeNavigation({ loading: true }))));
  assert.equal(root.querySelector("[data-qchat-chrome-loading]")?.style?.properties.get("display"), "block");

  // A malformed snapshot is rejected before it can touch the DOM.
  const invalid = client.receive(event("view.chrome", { navigation: { ...chromeNavigation().navigation, title: "a\nb" } }));
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.error.code, "BRIDGE_INVALID_MESSAGE");

  // The back affordance asks the real navigation stack, like a <navigator>.
  ok(client.receive(event("view.chrome", chromeNavigation({ back: true }))));
  const back = root.querySelector("[data-qchat-chrome-action='back']") as FakeElement;
  assert.equal(back.style.properties.get("display"), "flex");
  back.dispatchEvent(new FakeEvent("click"));
  const request = viewEvents(sent).at(-1);
  assert.equal(request?.payload.handler, "__qchatNavigator");
  assert.deepEqual(request?.payload.detail, {
    requestId: (request?.payload.detail as Record<string, unknown>).requestId,
    url: "",
    openType: "navigateBack",
    delta: 1,
    target: "self",
  });

  // The home affordance reLaunches to the entry route the host named, sharing
  // the same navigator channel and request/ack flow.
  ok(
    client.receive(
      event("view.chrome", chromeNavigation({ back: true, home: true, homeRoute: "pages/index/index" })),
    ),
  );
  const home = root.querySelector("[data-qchat-chrome-action='home']") as FakeElement;
  assert.equal(home.style.properties.get("display"), "flex");
  assert.equal(home.style.properties.get("left"), "48px");
  home.dispatchEvent(new FakeEvent("click"));
  const homeRequest = viewEvents(sent).at(-1);
  assert.equal(homeRequest?.payload.handler, "__qchatNavigator");
  assert.deepEqual(homeRequest?.payload.detail, {
    requestId: (homeRequest?.payload.detail as Record<string, unknown>).requestId,
    url: "pages/index/index",
    openType: "reLaunch",
    delta: 1,
    target: "self",
  });

  ok(client.receive(event("view.chrome", chromeNavigation())));
  assert.equal(home.style.properties.get("display"), "none");
});

test("page-meta overrides the bar locally and the next host snapshot wins", () => {
  const { root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeNavigation({ title: "Host" }))));
  client.systemEvent("page-meta", {
    token: "m1",
    meta: {
      navigationBarTitleText: "Meta",
      navigationBarBackgroundColor: "#222222",
      navigationBarTextStyle: "black",
    },
  });
  const bar = root.querySelector("[data-qchat-chrome]");
  assert.equal(bar?.querySelector("[data-qchat-chrome-title]")?.textContent, "Meta");
  assert.equal(bar?.style?.properties.get("background"), "#222222");
  assert.equal(bar?.style?.properties.get("color"), "#000000");

  // The host echoes the page-meta values, then a later wx.setNavigationBarTitle
  // snapshot becomes authoritative again.
  ok(client.receive(event("view.chrome", chromeNavigation({ title: "Host 2" }))));
  assert.equal(root.querySelector("[data-qchat-chrome-title]")?.textContent, "Host 2");
});

test("view.chrome draws the page background and text style", () => {
  const { document, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  const chrome = {
    ...chromeNavigation(),
    background: { color: "#101010", top: "#202020", bottom: null, textStyle: "light" },
  };
  ok(client.receive(event("view.chrome", chrome)));
  const page = document.documentElement;
  assert.equal(page.style.properties.get("background-color"), "#101010");
  assert.equal(page.style.properties.get("--qchat-background-top"), "#202020");
  assert.equal(page.style.properties.get("--qchat-background-bottom"), "");
  assert.equal(page.getAttribute("data-background-text-style"), "light");

  // A page-meta that re-declares a background field is the newer writer.
  client.systemEvent("page-meta", {
    token: "m1",
    meta: { backgroundColor: "#202020", backgroundTextStyle: "dark" },
  });
  assert.equal(page.style.properties.get("background-color"), "#202020");
  assert.equal(page.getAttribute("data-background-text-style"), "dark");

  // The next host snapshot (a wx.setBackground* call) wins again.
  ok(
    client.receive(
      event("view.chrome", {
        ...chromeNavigation(),
        background: { color: "#303030", top: null, bottom: "#404040", textStyle: "dark" },
      }),
    ),
  );
  assert.equal(page.style.properties.get("background-color"), "#303030");
  assert.equal(page.style.properties.get("--qchat-background-top"), "");
  assert.equal(page.style.properties.get("--qchat-background-bottom"), "#404040");

  // Removing the background clears the document values.
  ok(client.receive(event("view.chrome", { navigation: chromeNavigation().navigation, background: null })));
  assert.equal(page.style.properties.get("background-color") ?? "", "");
  assert.equal(page.getAttribute("data-background-text-style"), null);

  // A malformed background is rejected before the DOM changes.
  const invalid = client.receive(
    event("view.chrome", { ...chromeNavigation(), background: { color: "red", top: null, bottom: null, textStyle: "dark" } }),
  );
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.error.code, "BRIDGE_INVALID_MESSAGE");
});

function chromeWithPullDown(
  overrides: Record<string, unknown> = {},
  navigation: Record<string, unknown> | null = chromeNavigation().navigation,
): Record<string, unknown> {
  return {
    navigation,
    pullDown: { enabled: true, backgroundColor: "#f5f5f5", textStyle: "dark", ...overrides },
  };
}

test("view.chrome draws the page pull-down indicator", () => {
  const { document, root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeWithPullDown())));

  const pull = root.querySelector("[data-qchat-pulldown]");
  assert.ok(pull);
  assert.equal(pull.getAttribute("role"), "progressbar");
  assert.equal(pull.getAttribute("data-qchat-pulldown-state"), "idle");
  assert.equal(pull.style?.properties.get("top"), BAR_TOP);
  assert.equal(pull.style?.properties.get("background"), "#f5f5f5");
  assert.equal(pull.style?.properties.get("color"), "#000000");
  assert.equal(pull.style?.properties.get("height"), "0px");
  assert.ok(pull.querySelector("[data-qchat-pulldown-spinner]"));
  assert.ok(document.head.querySelector("#qchat-chrome-style")?.textContent.includes("overscroll-behavior-y"));

  // A custom navigation style still gets the indicator, right under the status bar.
  ok(client.receive(event("view.chrome", { navigation: null, pullDown: { enabled: true, backgroundColor: "#101010", textStyle: "light" } })));
  const custom = root.querySelector("[data-qchat-pulldown]");
  assert.equal(custom?.style?.properties.get("top"), "env(safe-area-inset-top, 24px)");
  assert.equal(custom?.style?.properties.get("color"), "#ffffff");

  // A snapshot without pull-down removes the indicator entirely.
  ok(client.receive(event("view.chrome", { navigation: null })));
  assert.equal(root.querySelector("[data-qchat-pulldown]"), null);
});

test("view.command overlay draws wx.showToast in the WebView", async () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));

  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "overlay",
        target: "",
        command: "showToast",
        params: { title: "Saved", icon: "success", duration: 0 },
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const toast = root.querySelector("[data-qchat-toast]");
  assert.ok(toast);
  assert.equal(toast.getAttribute("data-qchat-toast"), "success");
  assert.equal(toast.getAttribute("role"), "status");
  assert.equal(toast.querySelector("[data-qchat-toast-box]")?.style?.properties.get("background"), "rgba(0,0,0,0.7)");
  assert.equal(toast.querySelector("[data-qchat-toast-box]")?.style?.properties.get("color"), "#ffffff");
  assert.equal(toast.querySelector("[data-qchat-toast-icon]")?.textContent, "\u2713");
  assert.equal(toast.querySelector("[data-qchat-toast-title]")?.textContent, "Saved");
  assert.equal(commandReplies(sent).at(-1)?.ok, true);

  // duration 0 is the documented way to keep it open until wx.hideToast.
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(root.querySelector("[data-qchat-toast]"));

  ok(
    client.receive(
      event("view.command", { commandId: "c2", tag: "overlay", target: "", command: "hideToast", params: {} }),
    ),
  );
  assert.equal(root.querySelector("[data-qchat-toast]"), null);

  // error draws a cross, none draws the text without an icon.
  ok(
    client.receive(
      event("view.command", {
        commandId: "c3",
        tag: "overlay",
        target: "",
        command: "showToast",
        params: { title: "Failed", icon: "error", duration: 0 },
      }),
    ),
  );
  assert.equal(root.querySelector("[data-qchat-toast-icon]")?.textContent, "\u2715");
  ok(
    client.receive(
      event("view.command", {
        commandId: "c4",
        tag: "overlay",
        target: "",
        command: "showToast",
        params: { title: "Plain", icon: "none", duration: 0 },
      }),
    ),
  );
  assert.equal(root.querySelector("[data-qchat-toast]")?.getAttribute("data-qchat-toast"), "none");
  assert.equal(root.querySelector("[data-qchat-toast-icon]")?.style?.properties.get("display"), "none");
  assert.equal(root.querySelector("[data-qchat-toast-title]")?.textContent, "Plain");

  // A non-zero duration hides it without another API call.
  ok(
    client.receive(
      event("view.command", {
        commandId: "c5",
        tag: "overlay",
        target: "",
        command: "showToast",
        params: { title: "Short", icon: "none", duration: 5 },
      }),
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(root.querySelector("[data-qchat-toast]"), null);
});

test("view.command overlay draws wx.showLoading with and without a mask", async () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));

  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "overlay",
        target: "",
        command: "showLoading",
        params: { title: "Loading", mask: true },
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const overlay = root.querySelector("[data-qchat-loading]");
  assert.ok(overlay);
  assert.equal(overlay.getAttribute("role"), "status");
  assert.equal(overlay.style?.properties.get("background"), "rgba(0,0,0,0.15)");
  assert.equal(overlay.style?.properties.get("pointer-events"), "auto");
  assert.ok(overlay.querySelector("[data-qchat-loading-spinner]"));
  assert.equal(overlay.querySelector("[data-qchat-loading-title]")?.textContent, "Loading");
  assert.equal(overlay.querySelector("[data-qchat-loading-box]")?.style?.properties.get("background"), "rgba(0,0,0,0.7)");
  assert.equal(commandReplies(sent).at(-1)?.ok, true);

  // `mask:false` keeps the spinner but lets taps reach the page.
  ok(
    client.receive(
      event("view.command", {
        commandId: "c2",
        tag: "overlay",
        target: "",
        command: "showLoading",
        params: { title: "Loading", mask: false },
      }),
    ),
  );
  assert.equal(root.querySelector("[data-qchat-loading]")?.style?.properties.get("background"), "transparent");
  assert.equal(root.querySelector("[data-qchat-loading]")?.style?.properties.get("pointer-events"), "none");

  ok(
    client.receive(
      event("view.command", { commandId: "c3", tag: "overlay", target: "", command: "hideLoading", params: {} }),
    ),
  );
  assert.equal(root.querySelector("[data-qchat-loading]"), null);
});

test("overlay commands validate their params and a page transition clears them", async () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));

  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "overlay",
        target: "",
        command: "showToast",
        params: { title: "Saved", icon: "success", duration: 0 },
      }),
    ),
  );
  ok(
    client.receive(
      event("view.command", {
        commandId: "c2",
        tag: "overlay",
        target: "",
        command: "showLoading",
        params: { title: "Loading", mask: true },
      }),
    ),
  );
  assert.ok(root.querySelector("[data-qchat-toast]"));
  assert.ok(root.querySelector("[data-qchat-loading]"));

  // A new page tree must never inherit the previous page's chrome.
  ok(client.receive(event("view.render", tree(2, "other", "light", "p2"))));
  assert.equal(root.querySelector("[data-qchat-toast]"), null);
  assert.equal(root.querySelector("[data-qchat-loading]"), null);

  // A malformed command answers the host without creating DOM.
  ok(
    client.receive(
      event("view.command", {
        commandId: "c3",
        tag: "overlay",
        target: "",
        command: "showToast",
        params: { title: "", duration: 200 },
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.equal(root.querySelector("[data-qchat-toast]"), null);
  const reply = commandReplies(sent).at(-1);
  assert.equal(reply?.ok, false);
  assert.equal((reply?.error as Record<string, unknown>).code, "VIEW_COMMAND_FAILED");
});

test("view.command overlay draws a modal and answers only after a button", async () => {
  const { document, root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));

  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "overlay",
        target: "",
        command: "showModal",
        params: { title: "Delete?", content: "This cannot be undone.", confirmText: "Delete", cancelText: "Keep" },
      }),
    ),
  );
  const dialog = root.querySelector("[data-qchat-modal]");
  assert.ok(dialog);
  assert.equal(dialog.getAttribute("role"), "dialog");
  assert.equal(dialog.getAttribute("aria-modal"), "true");
  const box = dialog.querySelector("[data-qchat-modal-box]");
  assert.equal(box?.style?.properties.get("background"), "#ffffff");
  assert.equal(dialog.querySelector("[data-qchat-modal-title]")?.textContent, "Delete?");
  assert.equal(dialog.querySelector("[data-qchat-modal-content]")?.textContent, "This cannot be undone.");
  assert.equal(
    dialog.querySelector('[data-qchat-modal-action="confirm"]')?.style?.properties.get("color"),
    "#576B95",
  );
  assert.equal(dialog.querySelector('[data-qchat-modal-action="cancel"]')?.textContent, "Keep");
  assert.equal(dialog.querySelector('[data-qchat-modal-action="confirm"]')?.textContent, "Delete");
  // Nothing is answered until the user chooses.
  assert.equal(commandReplies(sent).length, 0);

  dialog.querySelector('[data-qchat-modal-action="cancel"]')?.dispatchEvent(new FakeEvent("click"));
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.equal(root.querySelector("[data-qchat-modal]"), null);
  assert.deepEqual(commandReplies(sent).at(-1), {
    commandId: "c1",
    ok: true,
    result: { confirm: false, cancel: true },
  });

  // The dark theme changes the dialog surface; showCancel:false keeps one action.
  ok(client.receive(event("view.theme", { theme: "dark" })));
  ok(
    client.receive(
      event("view.command", {
        commandId: "c2",
        tag: "overlay",
        target: "",
        command: "showModal",
        params: { content: "Only body", showCancel: false },
      }),
    ),
  );
  assert.equal(
    root.querySelector("[data-qchat-modal-box]")?.style?.properties.get("background"),
    "#2c2c2c",
  );
  assert.equal(root.querySelector("[data-qchat-modal-title]"), null);
  assert.equal(root.querySelectorAll("[data-qchat-modal-action]").length, 1);
  root.querySelector('[data-qchat-modal-action="confirm"]')?.dispatchEvent(new FakeEvent("click"));
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.deepEqual(commandReplies(sent).at(-1), {
    commandId: "c2",
    ok: true,
    result: { confirm: true, cancel: false },
  });
  assert.equal(document.documentElement.getAttribute("data-theme"), "dark");
});

test("view.command overlay draws an action sheet, returns the index and reports dismissal", async () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));

  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "overlay",
        target: "",
        command: "showActionSheet",
        params: { itemList: ["Copy", "Share"], itemColor: "#ff0000", alertText: "Choose one" },
      }),
    ),
  );
  const sheet = root.querySelector("[data-qchat-sheet]");
  assert.ok(sheet);
  assert.equal(sheet.getAttribute("role"), "dialog");
  assert.equal(sheet.querySelector("[data-qchat-sheet-alert]")?.textContent, "Choose one");
  const items = sheet.querySelectorAll("[data-qchat-sheet-item]");
  assert.equal(items.length, 2);
  assert.equal(items[0]?.textContent, "Copy");
  assert.equal(items[1]?.textContent, "Share");
  assert.equal(items[1]?.style?.properties.get("color"), "#ff0000");

  // A tap inside the panel but outside an item must not dismiss it.
  sheet.querySelector("[data-qchat-sheet-panel]")?.dispatchEvent(new FakeEvent("click"));
  assert.ok(root.querySelector("[data-qchat-sheet]"));

  items[1]?.dispatchEvent(new FakeEvent("click"));
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.equal(root.querySelector("[data-qchat-sheet]"), null);
  assert.deepEqual(commandReplies(sent).at(-1), { commandId: "c1", ok: true, result: { tapIndex: 1 } });

  // The cancel row and the mask both dismiss with API_CANCELLED.
  ok(
    client.receive(
      event("view.command", {
        commandId: "c2",
        tag: "overlay",
        target: "",
        command: "showActionSheet",
        params: { itemList: ["One"] },
      }),
    ),
  );
  root.querySelector("[data-qchat-sheet-cancel]")?.dispatchEvent(new FakeEvent("click"));
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const cancelled = commandReplies(sent).at(-1);
  assert.equal(cancelled?.ok, false);
  assert.equal((cancelled?.error as Record<string, unknown>).code, "API_CANCELLED");

  ok(
    client.receive(
      event("view.command", {
        commandId: "c3",
        tag: "overlay",
        target: "",
        command: "showActionSheet",
        params: { itemList: ["One"] },
      }),
    ),
  );
  root.querySelector("[data-qchat-sheet]")?.dispatchEvent(new FakeEvent("click"));
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const dismissed = commandReplies(sent).at(-1);
  assert.equal(dismissed?.ok, false);
  assert.equal((dismissed?.error as Record<string, unknown>).code, "API_CANCELLED");
});

test("a page transition dismisses a modal or sheet with a failed reply", async () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "overlay",
        target: "",
        command: "showModal",
        params: { title: "Wait", content: "Still open" },
      }),
    ),
  );
  ok(client.receive(event("view.render", tree(2, "other", "light", "p2"))));
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.equal(root.querySelector("[data-qchat-modal]"), null);
  let reply = commandReplies(sent).at(-1);
  assert.equal(reply?.ok, false);
  assert.equal((reply?.error as Record<string, unknown>).code, "VIEW_COMMAND_FAILED");

  ok(
    client.receive(
      event("view.command", {
        commandId: "c2",
        tag: "overlay",
        target: "",
        command: "showActionSheet",
        params: { itemList: ["One", "Two"] },
      }),
    ),
  );
  ok(client.receive(event("view.render", tree(3, "third", "light", "p3"))));
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.equal(root.querySelector("[data-qchat-sheet]"), null);
  reply = commandReplies(sent).at(-1);
  assert.equal(reply?.ok, false);
  assert.equal((reply?.error as Record<string, unknown>).code, "VIEW_COMMAND_FAILED");
});

test("modal and action-sheet params are validated before any DOM", async () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));

  for (const [commandId, command, params] of [
    ["c1", "showModal", { title: "x".repeat(65) }],
    ["c2", "showActionSheet", { itemList: [] }],
    ["c3", "showActionSheet", { itemList: ["One", "Two", "Three", "Four", "Five", "Six", "Seven"] }],
    ["c4", "showActionSheet", { itemList: ["One"], itemColor: "red" }],
  ] as const) {
    ok(client.receive(event("view.command", { commandId, tag: "overlay", target: "", command, params })));
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    const reply = commandReplies(sent).at(-1);
    assert.equal(reply?.ok, false);
    assert.equal((reply?.error as Record<string, unknown>).code, "VIEW_COMMAND_FAILED");
  }
  assert.equal(root.querySelector("[data-qchat-modal]"), null);
  assert.equal(root.querySelector("[data-qchat-sheet]"), null);
});

test("wx.startPullDownRefresh opens the WebView indicator and stop closes it", async () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeWithPullDown())));

  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "page",
        target: "",
        command: "startPullDownRefresh",
        params: {},
      }),
    ),
  );
  const pull = root.querySelector("[data-qchat-pulldown]");
  assert.equal(pull?.style?.properties.get("height"), "50px");
  assert.equal(pull?.getAttribute("data-qchat-pulldown-state"), "refreshing");

  ok(
    client.receive(
      event("view.command", {
        commandId: "c2",
        tag: "page",
        target: "",
        command: "stopPullDownRefresh",
        params: {},
      }),
    ),
  );
  assert.equal(pull?.style?.properties.get("height"), "0px");
  assert.equal(pull?.getAttribute("data-qchat-pulldown-state"), "idle");
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.deepEqual(
    commandReplies(sent).map((reply) => [reply.commandId, reply.ok]),
    [
      ["c1", true],
      ["c2", true],
    ],
  );
});

test("a page pull-down gesture shows the indicator and fires onPullDownRefresh", () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeWithPullDown())));

  root.dispatchEvent(new FakeEvent("touchstart", { clientY: 10 }));
  root.dispatchEvent(new FakeEvent("touchmove", { clientY: 110 }));
  const pull = root.querySelector("[data-qchat-pulldown]");
  // 100px of finger travel is damped to 50px, exactly the refresh threshold.
  assert.equal(pull?.style?.properties.get("height"), "50px");
  assert.equal(pull?.getAttribute("data-qchat-pulldown-state"), "pulling");

  root.dispatchEvent(new FakeEvent("touchend", { clientY: 110 }));
  assert.equal(pull?.getAttribute("data-qchat-pulldown-state"), "refreshing");
  const fired = viewEvents(sent).at(-1);
  assert.equal((fired?.payload as { handler?: string }).handler, "onPullDownRefresh");
  assert.equal((fired?.payload as { type?: string }).type, "pulldownrefresh");

  // The page closes the spinner with wx.stopPullDownRefresh; a short pull then
  // springs back and fires nothing.
  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "page",
        target: "",
        command: "stopPullDownRefresh",
        params: {},
      }),
    ),
  );
  root.dispatchEvent(new FakeEvent("touchstart", { clientY: 10 }));
  root.dispatchEvent(new FakeEvent("touchmove", { clientY: 30 }));
  root.dispatchEvent(new FakeEvent("touchend", { clientY: 30 }));
  assert.equal(pull?.style?.properties.get("height"), "0px");
  assert.equal(
    viewEvents(sent).filter((entry) => (entry.payload as { handler?: string }).handler === "onPullDownRefresh").length,
    1,
  );
});

test("a page without enablePullDownRefresh ignores the gesture", () => {
  const { root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeWithPullDown({ enabled: false }))));

  root.dispatchEvent(new FakeEvent("touchstart", { clientY: 0 }));
  root.dispatchEvent(new FakeEvent("touchmove", { clientY: 200 }));
  root.dispatchEvent(new FakeEvent("touchend", { clientY: 200 }));
  assert.equal(viewEvents(sent).filter((entry) => (entry.payload as { handler?: string }).handler === "onPullDownRefresh").length, 0);
  assert.equal(root.querySelector("[data-qchat-pulldown]")?.style?.properties.get("height"), "0px");
});

test("a custom navigation style hides the bar and removes the page padding", () => {
  const { document, root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeNavigation())));
  assert.ok(root.querySelector("[data-qchat-chrome]"));

  // A custom page (or page-meta) draws its own header, so the WebView must not
  // reserve the 44px row.
  ok(client.receive(event("view.chrome", { navigation: null })));
  assert.equal(root.querySelector("[data-qchat-chrome]"), null);
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-top"), "0px");

  ok(client.receive(event("view.chrome", chromeNavigation())));
  client.systemEvent("page-meta", { token: "m1", meta: { navigationStyle: "custom" } });
  assert.equal(root.querySelector("[data-qchat-chrome]"), null);
});

test("view.destroy removes the bar but a page transition keeps the style", () => {
  const { document, root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeNavigation())));

  ok(client.receive(event("view.destroy", {})));
  assert.equal(root.querySelector("[data-qchat-chrome]"), null);
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-top"), "0px");
  // The same WebView draws the next page of the session, so the style element
  // (and the spinner keyframes) stays.
  ok(client.receive(event("view.render", tree(2, "next"))));
  ok(client.receive(event("view.chrome", chromeNavigation({ title: "Next" }))));
  assert.equal(root.querySelector("[data-qchat-chrome-title]")?.textContent, "Next");

  ok(client.destroy());
  assert.equal(document.head.querySelector("#qchat-chrome-style"), null);
});

test("view.chrome draws the WeChat tab bar with colours, badge and red dot", () => {
  const { document, root, sent, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(
    client.receive(
      event(
        "view.chrome",
        chromeWithTabBar({
          selected: 1,
          items: [
            tabBarItem("pages/index/index", "Home", { iconPath: "assets/home.png" }),
            tabBarItem("pages/me/me", "Me", {
              iconPath: "assets/me.png",
              selectedIconPath: "assets/me-active.png",
              badge: "2",
            }),
            tabBarItem("pages/cart/cart", "Cart", { redDot: true }),
          ],
        }),
      ),
    ),
  );

  const tabs = root.querySelector("[data-qchat-tabbar]");
  assert.ok(tabs);
  assert.equal(tabs.getAttribute("role"), "navigation");
  assert.equal(tabs.style?.properties.get("background"), "#ffffff");
  assert.equal(tabs.style?.properties.get("border-top"), "1px solid rgba(0,0,0,.33)");
  assert.equal(tabs.style?.properties.get("bottom"), "0");
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-bottom"), "50px");
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-top"), BAR_TOP);

  const items = Array.from(tabs.querySelectorAll("[data-qchat-tab-index]")) as FakeElement[];
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((item) => item.getAttribute("data-selected")), ["false", "true", "false"]);
  assert.equal(items[0].style.properties.get("color"), "#7a7e83");
  assert.equal(items[1].style.properties.get("color"), "#3cc51f");
  assert.equal(items[1].querySelector("[data-qchat-tab-text]")?.textContent, "Me");
  // The selected item uses selectedIconPath when it has one.
  assert.equal(items[1].querySelector("img")?.getAttribute("src"), "assets/me-active.png");
  assert.equal(items[0].querySelector("img")?.getAttribute("src"), "assets/home.png");
  assert.equal(items[1].querySelector("[data-qchat-tab-badge]")?.textContent, "2");
  assert.equal(items[2].querySelector("[data-qchat-tab-badge]")?.getAttribute("data-qchat-tab-badge"), "dot");

  // A tap asks the host; the selected state must come back from the real stack.
  const cart = items[2];
  cart.dispatchEvent(new FakeEvent("click"));
  const tap = viewEvents(sent).at(-1);
  assert.equal(tap?.payload.handler, "__qchatTabBar");
  assert.deepEqual(tap?.payload.detail, { index: 2 });
});

test("a hidden tab bar keeps its items for the next show", () => {
  const { document, root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeWithTabBar())));
  assert.ok(root.querySelector("[data-qchat-tabbar]"));

  ok(client.receive(event("view.chrome", chromeWithTabBar({ visible: false }))));
  assert.equal(root.querySelector("[data-qchat-tabbar]"), null);
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-bottom"), "0px");

  ok(client.receive(event("view.chrome", chromeWithTabBar())));
  assert.ok(root.querySelector("[data-qchat-tabbar]"));
});

test("a top tab bar sits below the navigation bar and uses the top inset", () => {
  const { document, root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeWithTabBar({ position: "top" }))));

  const tabs = root.querySelector("[data-qchat-tabbar]");
  assert.equal(tabs?.style?.properties.get("top"), BAR_TOP);
  assert.equal(tabs?.style?.properties.get("border-bottom"), "1px solid rgba(0,0,0,.33)");
  assert.equal(
    document.documentElement.style.properties.get("--qchat-chrome-top"),
    `calc(${BAR_TOP} + 50px)`,
  );
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-bottom"), "0px");

  // A custom navigation page keeps the tab bar but no navigation row.
  ok(client.receive(event("view.chrome", { navigation: null, tabBar: chromeWithTabBar({ position: "top" }).tabBar })));
  assert.equal(root.querySelector("[data-qchat-chrome]"), null);
  assert.ok(root.querySelector("[data-qchat-tabbar]"));
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-top"), "calc(0px + 50px)");
});

test("destroy removes the tab bar and both page insets", () => {
  const { document, root, client } = setup();
  ok(client.receive(event("view.render", tree(1, "home"))));
  ok(client.receive(event("view.chrome", chromeWithTabBar())));
  assert.ok(root.querySelector("[data-qchat-tabbar]"));

  ok(client.receive(event("view.destroy", {})));
  assert.equal(root.querySelector("[data-qchat-tabbar]"), null);
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-bottom"), "0px");
  assert.equal(document.documentElement.style.properties.get("--qchat-chrome-top"), "0px");
});


test("view.command font loads a FontFace and reports the real load result", async () => {
  const { document, sent, client } = setup();
  const fonts = document.fonts as FakeFontSet;
  const globals = globalThis as { FontFace?: unknown };
  const savedFontFace = globals.FontFace;
  const created: Array<{ family: string; source: string; descriptors?: Record<string, string> }> = [];
  let outcome: "load" | "fail" = "load";
  class StubFontFace {
    constructor(family: string, source: string, descriptors?: Record<string, string>) {
      created.push({ family, source, ...(descriptors ? { descriptors } : {}) });
    }
    load(): Promise<unknown> {
      return outcome === "load" ? Promise.resolve(this) : Promise.reject({ message: "bad font" });
    }
  }
  globals.FontFace = StubFontFace;
  try {
    ok(
      client.receive(
        event("view.command", {
          commandId: "c1",
          tag: "font",
          target: "",
          command: "loadFontFace",
          params: {
            family: "MyFont",
            source: "url(https://example.test/my.woff2)",
            desc: { weight: "700", style: "normal" },
          },
        }),
      ),
    );
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    assert.deepEqual(created, [
      {
        family: "MyFont",
        source: "url(https://example.test/my.woff2)",
        descriptors: { weight: "700", style: "normal" },
      },
    ]);
    // Only a face the WebView actually loaded reaches the document font set.
    assert.equal(fonts.faces.length, 1);
    assert.deepEqual(commandReplies(sent).at(-1), { commandId: "c1", ok: true, result: {} });

    // A font file the WebView refuses fails the page call, not a fake success.
    outcome = "fail";
    ok(
      client.receive(
        event("view.command", {
          commandId: "c2",
          tag: "font",
          target: "",
          command: "loadFontFace",
          params: { family: "MyFont", source: "url(https://example.test/missing.woff2)" },
        }),
      ),
    );
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    assert.equal(fonts.faces.length, 1);
    const failed = commandReplies(sent).at(-1);
    assert.equal(failed?.ok, false);
    assert.deepEqual(failed?.error, { code: "API_FAILED", message: "bad font" });

    // A WebView without FontFace says so instead of pretending to load.
    delete globals.FontFace;
    ok(
      client.receive(
        event("view.command", {
          commandId: "c3",
          tag: "font",
          target: "",
          command: "loadFontFace",
          params: { family: "MyFont", source: "url(https://example.test/my.woff2)" },
        }),
      ),
    );
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    const unsupported = commandReplies(sent).at(-1);
    assert.equal(unsupported?.ok, false);
    assert.equal((unsupported?.error as Record<string, unknown>).code, "API_UNSUPPORTED");

    // Malformed params never reach the font set.
    ok(
      client.receive(
        event("view.command", {
          commandId: "c4",
          tag: "font",
          target: "",
          command: "loadFontFace",
          params: { family: "", source: "url(https://example.test/my.woff2)" },
        }),
      ),
    );
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    const malformed = commandReplies(sent).at(-1);
    assert.equal(malformed?.ok, false);
    assert.equal((malformed?.error as Record<string, unknown>).code, "VIEW_COMMAND_FAILED");
  } finally {
    if (savedFontFace === undefined) delete globals.FontFace;
    else globals.FontFace = savedFontFace;
  }
});

test("view.command system reports the WebView UserAgent or fails honestly", async () => {
  const { sent, client } = setup(undefined, undefined, "Mozilla/5.0 (QChat WebView)");
  ok(
    client.receive(
      event("view.command", {
        commandId: "c1",
        tag: "system",
        target: "",
        command: "userAgent",
        params: {},
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  assert.deepEqual(commandReplies(sent).at(-1), {
    commandId: "c1",
    ok: true,
    result: { userAgent: "Mozilla/5.0 (QChat WebView)" },
  });

  // A WebView with no UserAgent says so instead of returning an empty string.
  const empty = setup(undefined, undefined, "");
  ok(
    empty.client.receive(
      event("view.command", {
        commandId: "c2",
        tag: "system",
        target: "",
        command: "userAgent",
        params: {},
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const unsupported = commandReplies(empty.sent).at(-1);
  assert.equal(unsupported?.ok, false);
  assert.equal((unsupported?.error as Record<string, unknown>).code, "API_UNSUPPORTED");

  // An unknown system command is a protocol error, not a silent success.
  ok(
    empty.client.receive(
      event("view.command", {
        commandId: "c3",
        tag: "system",
        target: "",
        command: "battery",
        params: {},
      }),
    ),
  );
  for (let index = 0; index < 3; index += 1) await Promise.resolve();
  const unknown = commandReplies(empty.sent).at(-1);
  assert.equal(unknown?.ok, false);
  assert.equal((unknown?.error as Record<string, unknown>).code, "VIEW_COMMAND_FAILED");
});

test("view.command system preloads images and fonts inside the WebView", async () => {
  const { document, sent, client } = setup();
  const created: FakeElement[] = [];
  const originalCreate = document.createElement.bind(document);
  document.createElement = (tag: string): FakeElement => {
    const element = originalCreate(tag);
    if (tag === "img") created.push(element);
    return element;
  };
  const globals = globalThis as { FontFace?: unknown };
  const savedFontFace = globals.FontFace;
  const faces: Array<{ family: string; source: string }> = [];
  let fontOutcome: "load" | "fail" = "load";
  class StubFontFace {
    constructor(family: string, source: string) {
      faces.push({ family, source });
    }
    load(): Promise<unknown> {
      return fontOutcome === "load" ? Promise.resolve(this) : Promise.reject({ message: "bad font" });
    }
  }
  globals.FontFace = StubFontFace;
  try {
    // A package path is fetched inside the installed version directory.
    ok(
      client.receive(
        event("view.command", {
          commandId: "c1",
          tag: "system",
          target: "",
          command: "preloadAssets",
          params: { data: [{ type: "image", src: "/assets/logo.png" }] },
        }),
      ),
    );
    assert.equal(created.length, 1);
    assert.equal(created[0].getAttribute("src"), "./assets/logo.png");
    created[0].dispatchEvent(new FakeEvent("load"));
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    assert.deepEqual(commandReplies(sent).at(-1), { commandId: "c1", ok: true, result: {} });

    // An image that fails to load fails the page call.
    ok(
      client.receive(
        event("view.command", {
          commandId: "c2",
          tag: "system",
          target: "",
          command: "preloadAssets",
          params: { data: [{ type: "image", src: "/assets/missing.png" }] },
        }),
      ),
    );
    created[1].dispatchEvent(new FakeEvent("error"));
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    const imageFailure = commandReplies(sent).at(-1);
    assert.equal(imageFailure?.ok, false);
    assert.equal((imageFailure?.error as Record<string, unknown>).code, "API_FAILED");

    // Fonts load through FontFace but are not registered with the document:
    // preloading must not silently define a family the page never asked for.
    ok(
      client.receive(
        event("view.command", {
          commandId: "c3",
          tag: "system",
          target: "",
          command: "preloadAssets",
          params: {
            data: [
              { type: "image", src: "https://example.test/a.png" },
              { type: "font", src: "/assets/my.woff2" },
            ],
          },
        }),
      ),
    );
    assert.equal(created[2].getAttribute("src"), "https://example.test/a.png");
    created[2].dispatchEvent(new FakeEvent("load"));
    for (let index = 0; index < 6; index += 1) await Promise.resolve();
    assert.deepEqual(faces, [{ family: "qchat-preload-1", source: 'url("./assets/my.woff2")' }]);
    assert.equal((document.fonts as FakeFontSet).faces.length, 0);
    assert.deepEqual(commandReplies(sent).at(-1), { commandId: "c3", ok: true, result: {} });

    // A font file the WebView refuses fails the page call.
    fontOutcome = "fail";
    ok(
      client.receive(
        event("view.command", {
          commandId: "c4",
          tag: "system",
          target: "",
          command: "preloadAssets",
          params: { data: [{ type: "font", src: "/assets/broken.woff2" }] },
        }),
      ),
    );
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
    const fontFailure = commandReplies(sent).at(-1);
    assert.equal(fontFailure?.ok, false);
    assert.equal((fontFailure?.error as Record<string, unknown>).code, "API_FAILED");

    // A WebView without FontFace says so instead of pretending to preload.
    delete globals.FontFace;
    ok(
      client.receive(
        event("view.command", {
          commandId: "c5",
          tag: "system",
          target: "",
          command: "preloadAssets",
          params: { data: [{ type: "font", src: "/assets/my.woff2" }] },
        }),
      ),
    );
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
    const unsupported = commandReplies(sent).at(-1);
    assert.equal(unsupported?.ok, false);
    assert.equal((unsupported?.error as Record<string, unknown>).code, "API_UNSUPPORTED");

    // Malformed entries never touch the DOM.
    const before = created.length;
    ok(
      client.receive(
        event("view.command", {
          commandId: "c6",
          tag: "system",
          target: "",
          command: "preloadAssets",
          params: { data: [{ type: "video", src: "/assets/clip.mp4" }] },
        }),
      ),
    );
    for (let index = 0; index < 8; index += 1) await Promise.resolve();
    const malformed = commandReplies(sent).at(-1);
    assert.equal(malformed?.ok, false);
    assert.equal((malformed?.error as Record<string, unknown>).code, "VIEW_COMMAND_FAILED");
    assert.equal(created.length, before);
  } finally {
    document.createElement = originalCreate;
    if (savedFontFace === undefined) delete globals.FontFace;
    else globals.FontFace = savedFontFace;
  }
});

test("view.command system fills random values from the WebView crypto source", async () => {
  const { sent, client } = setup();
  const globals = globalThis as { crypto?: unknown };
  const savedCrypto = globals.crypto;
  try {
    // A deterministic source makes the encoded reply checkable.
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      writable: true,
      value: {
        getRandomValues(array: Uint8Array): Uint8Array {
          for (let index = 0; index < array.length; index += 1) array[index] = index + 1;
          return array;
        },
      },
    });
    ok(
      client.receive(
        event("view.command", {
          commandId: "c1",
          tag: "system",
          target: "",
          command: "randomValues",
          params: { length: 6 },
        }),
      ),
    );
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    assert.deepEqual(commandReplies(sent).at(-1), {
      commandId: "c1",
      ok: true,
      result: { randomValues: "AQIDBAUG" },
    });

    // A length the bridge cannot encode is refused inside the WebView too.
    ok(
      client.receive(
        event("view.command", {
          commandId: "c2",
          tag: "system",
          target: "",
          command: "randomValues",
          params: { length: 0 },
        }),
      ),
    );
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    const invalid = commandReplies(sent).at(-1);
    assert.equal(invalid?.ok, false);
    assert.equal((invalid?.error as Record<string, unknown>).code, "VIEW_COMMAND_FAILED");

    // A WebView without `crypto` fails instead of returning weak bytes.
    Object.defineProperty(globalThis, "crypto", { configurable: true, writable: true, value: undefined });
    ok(
      client.receive(
        event("view.command", {
          commandId: "c3",
          tag: "system",
          target: "",
          command: "randomValues",
          params: { length: 4 },
        }),
      ),
    );
    for (let index = 0; index < 3; index += 1) await Promise.resolve();
    const unsupported = commandReplies(sent).at(-1);
    assert.equal(unsupported?.ok, false);
    assert.equal((unsupported?.error as Record<string, unknown>).code, "API_UNSUPPORTED");
  } finally {
    Object.defineProperty(globalThis, "crypto", { configurable: true, writable: true, value: savedCrypto });
  }
});
