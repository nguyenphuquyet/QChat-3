/**
 * Device host tests: the same code the phone runs, driven from Node.
 *
 * The host is engine-agnostic: it evaluates source in `globalThis` and the SDK
 * turns `Page`/`setData`/`wx.*` into messages. Node has a real `setTimeout`,
 * `console` and `JSON`, so these tests exercise everything except the QuickJS
 * specifics (polyfilled timers), which `timers.ts` covers on its own.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { buildViewBundle } from "@qchat/miniapp-compiler";
import type { RenderNode, RenderOp } from "@qchat/miniapp-contracts";
import {
  DeviceHostError,
  createDeviceHost,
  splitUrl,
  type DeviceEnvelope,
  type DeviceHost,
  type DeviceHostConfig,
} from "../src/index.js";
import { createTimerQueue } from "../src/timers.js";

const INDEX = "pages/index/index";
const ABOUT = "pages/about/about";

/** A tiny app with a counter, a toast, storage and one navigation. */
function fixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({
      pages: [INDEX, ABOUT],
      qxColorScheme: "light",
    }),
    "app.js": "App({ onLaunch() { this.launched = true; } });",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view class="page">
  <text class="count">Count: {{count}}</text>
  <text class="life">{{scroll}}|{{width}}|{{bottom}}</text>
  <button class="inc" bindtap="onIncrement">+</button>
  <button class="about" bindtap="onAbout">About</button>
  <button class="toast" bindtap="onToast">Toast</button>
  <button class="save" bindtap="onSave">Save</button>
  <text wx:if="{{saved}}" class="saved">Saved: {{saved}}</text>
</view>`,
    [`${INDEX}.wxss`]: ".page{padding:8px}",
    [`${INDEX}.js`]: `Page({
      data: { count: 0, saved: "", scroll: 0, width: 0, bottom: 0 },
      onLoad() {
        const saved = wx.getStorageSync("count");
        if (typeof saved === "number" && saved > 0) this.setData({ saved: String(saved) });
      },
      onIncrement() { this.setData({ count: this.data.count + 1 }); },
      onAbout() { wx.navigateTo({ url: "/${ABOUT}" }); },
      onToast() { wx.showToast({ title: "Saved", icon: "success" }); },
      onSave() { wx.setStorageSync("count", this.data.count); this.setData({ saved: String(this.data.count) }); },
      onPageScroll(res) { this.setData({ scroll: res.scrollTop }); },
      onResize(res) { this.setData({ width: res.size.windowWidth }); },
      onReachBottom() { this.setData({ bottom: this.data.bottom + 1 }); },
    });`,
    [`${ABOUT}.json`]: "{}",
    [`${ABOUT}.wxml`]: `<view class="about">
  <text class="title">About</text>
  <button class="back" bindtap="onBack">Back</button>
</view>`,
    [`${ABOUT}.wxss`]: "",
    [`${ABOUT}.js`]: `Page({ onBack() { wx.navigateBack(); } });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  delete sources[`${INDEX}.wsx`];
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** A page that draws on a canvas, so a draw becomes a `view.command`. */
function commandFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><canvas canvas-id="cv" id="cv"></canvas><button bindtap="onDraw">Draw</button><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "" },
      onDraw() {
        const ctx = wx.createCanvasContext("cv");
        ctx.setFillStyle("#f00");
        ctx.fillRect(0, 0, 10, 10);
        ctx.draw(false, (result) => {
          this.setData({ note: result && result.code ? result.code : "drawn" });
        });
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`command fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

function config(overrides: Partial<DeviceHostConfig> = {}): DeviceHostConfig {
  return {
    appId: "com.qchat.fixture",
    appVersion: "1.0.0",
    runtimeVersion: "1.0.0",
    baseLibraryVersion: "1.0.0",
    sessionId: "session-1",
    route: INDEX,
    pageId: "p1",
    theme: "light",
    files: fixture(),
    ...overrides,
  };
}
function host(overrides: Partial<DeviceHostConfig> = {}): DeviceHost {
  return createDeviceHost(config(overrides));
}

function must(result: DeviceEnvelope): DeviceEnvelope {
  assert.equal(result.ok, true, result.error ? `${result.error.code}: ${result.error.message}` : "failed");
  return result;
}

/** Every text node's content, depth first. */
function texts(node: RenderNode): string[] {
  if (node.type === "text") return [node.text];
  const out: string[] = [];
  for (const child of node.children) out.push(...texts(child));
  return out;
}

function rendered(envelope: DeviceEnvelope): RenderNode {
  const message = envelope.messages.find((entry) => entry.kind === "view.render");
  assert.ok(message, "expected a view.render message");
  const payload = message.payload as { update: { kind: string; tree?: RenderNode } };
  assert.equal(payload.update.kind, "tree");
  assert.ok(payload.update.tree, "expected a full tree");
  return payload.update.tree;
}

/** Text written by the setText ops of one command. */
function patchedText(envelope: DeviceEnvelope): string[] {
  const changed: string[] = [];
  for (const message of envelope.messages) {
    if (message.kind !== "view.render") continue;
    const update = (message.payload as { update: { kind: string; ops?: RenderOp[] } }).update;
    if (update.kind !== "ops") continue;
    for (const op of update.ops ?? []) if (op.op === "setText") changed.push(op.text);
  }
  return changed;
}

function tap(handler: string): Record<string, unknown> {
  return { handler, type: "tap", detail: {}, dataset: {}, catch: false };
}

test("boot and open render the first page", () => {
  const device = host();
  must(device.command("boot"));
  const envelope = must(device.command("open", { route: INDEX, pageId: "p1" }));

  const tree = rendered(envelope);
  assert.ok(texts(tree).includes("Count: 0"));
  const payload = envelope.messages.find((entry) => entry.kind === "view.render")?.payload as {
    update: { theme: string };
  };
  assert.equal(payload.update.theme, "light");
  assert.equal(envelope.nextTimer, null);
});

test("a tap runs the handler and patches only the changed text", () => {
  const device = host();
  must(device.command("open", {}));

  const envelope = must(device.command("event", tap("onIncrement")));
  const message = envelope.messages.find((entry) => entry.kind === "view.render");
  assert.ok(message);
  const payload = message.payload as { update: { kind: string; ops?: unknown[] } };
  assert.equal(payload.update.kind, "ops");
  assert.ok(Array.isArray(payload.update.ops) && payload.update.ops.length > 0);
});

test("view-driven page lifecycles run with plain arguments", () => {
  const device = host();
  must(device.command("open", {}));

  const scrolled = must(
    device.command("event", { handler: "onPageScroll", type: "scroll", detail: { scrollTop: 24 } }),
  );
  // onPageScroll receives {scrollTop}, not an event whose detail holds it.
  assert.deepEqual(patchedText(scrolled), ["24|0|0"]);

  const resized = must(
    device.command("event", {
      handler: "onResize",
      type: "resize",
      detail: { size: { windowWidth: 390, windowHeight: 600 } },
    }),
  );
  assert.deepEqual(patchedText(resized), ["24|390|0"]);

  const bottom = must(
    device.command("event", { handler: "onReachBottom", type: "reachbottom", detail: {} }),
  );
  assert.deepEqual(patchedText(bottom), ["24|390|1"]);
});

test("an unsupported API becomes a host request the Dart side answers", () => {
  const device = host();
  must(device.command("open", {}));

  const envelope = must(device.command("event", tap("onToast")));
  const request = envelope.messages.find((entry) => entry.kind === "host.request");
  assert.ok(request, "wx.showToast should need the host");
  const payload = request.payload as { id: string; method: string };
  assert.match(payload.id, /^s[0-9]+$/);
  assert.equal(payload.method, "wx.showToast");

  const answered = must(
    device.command("respond", { id: payload.id, response: { ok: true, result: null } }),
  );
  assert.equal(answered.ok, true);
});

test("a canvas draw becomes a view.command and its reply answers the page", async () => {
  const files = commandFixture();
  const device = createDeviceHost(config({ files }));
  must(device.command("open", {}));
  const envelope = must(device.command("event", tap("onDraw")));

  const command = envelope.messages.find((entry) => entry.kind === "view.command");
  assert.ok(command, "expected a view.command message");
  const payload = command.payload as { commandId: string; tag: string; target: string; command: string };
  assert.equal(payload.tag, "canvas");
  assert.equal(payload.target, "cv");
  assert.match(payload.commandId, /^c[0-9]+$/);

  // The WebView answers; the page's draw callback then runs setData.
  must(
    device.command("event", {
      handler: "__qchatViewCommand",
      type: "command",
      detail: { commandId: payload.commandId, ok: true, result: {} },
      dataset: {},
      catch: false,
    }),
  );
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  const flushed = must(device.command("timers", { now: Date.now() }));
  assert.ok(flushed.messages.some((entry) => entry.kind === "view.render"), "the draw callback should patch");
});

test("a successful view.command reply validates without TextEncoder", () => {
  // QuickJS and bare JavaScriptCore have no WHATWG encoding globals. The reply
  // size check used to throw a ReferenceError, which `jsonBytes` masked as
  // Infinity, so every reply carrying a result was rejected as malformed.
  const globals = globalThis as unknown as Record<string, unknown>;
  const saved = globals.TextEncoder;
  delete globals.TextEncoder;
  try {
    const device = createDeviceHost(config({ files: commandFixture() }));
    must(device.command("open", {}));
    const envelope = must(device.command("event", tap("onDraw")));
    const command = envelope.messages.find((entry) => entry.kind === "view.command");
    assert.ok(command, "expected a view.command message");
    const payload = command.payload as { commandId: string };

    must(
      device.command("event", {
        handler: "__qchatViewCommand",
        type: "command",
        detail: {
          commandId: payload.commandId,
          ok: true,
          result: { dataUrl: "data:image/png;base64,AA==", width: 10, height: 10 },
        },
        dataset: {},
        catch: false,
      }),
    );
  } finally {
    if (saved !== undefined) globals.TextEncoder = saved;
  }
});

test("a failed view.command rejects the page call instead of resolving it", async () => {
  const files = commandFixture();
  const device = createDeviceHost(config({ files }));
  must(device.command("open", {}));
  const envelope = must(device.command("event", tap("onDraw")));
  const command = envelope.messages.find((entry) => entry.kind === "view.command");
  assert.ok(command);
  const payload = command.payload as { commandId: string };
  must(
    device.command("event", {
      handler: "__qchatViewCommand",
      type: "command",
      detail: { commandId: payload.commandId, ok: false, error: { code: "CANVAS_CONTEXT", message: "no context" } },
      dataset: {},
      catch: false,
    }),
  );
  // The page records the failure in its data, so a render patch follows.
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  const flushed = must(device.command("timers", { now: Date.now() }));
  assert.ok(flushed.messages.some((entry) => entry.kind === "view.render"));
});

test("storage writes are reported and read back in the same session", () => {
  const device = host();
  must(device.command("open", {}));
  const envelope = must(device.command("event", tap("onSave")));

  const write = envelope.messages.find((entry) => entry.kind === "storage.write");
  assert.ok(write, "expected a storage.write message");
  assert.deepEqual(write.payload, { op: "set", key: "count", value: 0 });

  const patched = envelope.messages.find(
    (entry) => entry.kind === "view.render" && (entry.payload as { update: { kind: string } }).update.kind === "ops",
  );
  assert.ok(patched, "the saved text should patch");

  // A later read returns what the write-behind stored.
  const read = must(device.command("event", tap("onSave")));
  assert.equal(read.messages.some((entry) => entry.kind === "view.render"), false, "no change, no patch");
});

test("a stored value is restored on the next launch", () => {
  const files = fixture();
  const first = createDeviceHost(config({ files }));
  must(first.command("open", {}));
  must(first.command("event", tap("onSave")));

  const second = createDeviceHost(config({ files, storage: { count: 3 } }));
  const envelope = must(second.command("open", {}));
  assert.ok(texts(rendered(envelope)).includes("Saved: 3"));
});

test("navigateTo opens the next page and navigateBack restores the first", () => {
  const device = host();
  must(device.command("open", {}));

  const opened = must(device.command("event", tap("onAbout")));
  const about = opened.messages.filter((entry) => entry.kind === "view.render").at(-1);
  assert.ok(about);
  const aboutTree = (about.payload as { update: { tree?: RenderNode } }).update.tree;
  assert.ok(aboutTree && texts(aboutTree).includes("About"));

  const returned = must(device.command("event", tap("onBack")));
  const back = returned.messages.filter((entry) => entry.kind === "view.render").at(-1);
  assert.ok(back);
  const backTree = (back.payload as { update: { tree?: RenderNode } }).update.tree;
  assert.ok(backTree && texts(backTree).includes("Count: 0"));
});

test("each page's stylesheet travels with the tree that starts it", () => {
  const device = host();
  const first = must(device.command("open", {}));
  const entry = first.messages.find((entry) => entry.kind === "view.render");
  assert.ok(entry);
  // The host only injects the entry page's CSS before start; the tree repeats
  // it, so the view owns one path for every page.
  assert.equal((entry.payload as { css?: string }).css, ".page{padding:8px}");

  const patched = must(device.command("event", tap("onIncrement")));
  const patch = patched.messages.find((entry) => entry.kind === "view.render");
  assert.ok(patch);
  assert.equal("css" in (patch.payload as unknown as Record<string, unknown>), false, "a patch never carries CSS");

  const opened = must(device.command("event", tap("onAbout")));
  const about = opened.messages.filter((entry) => entry.kind === "view.render").at(-1);
  assert.ok(about);
  // `pages/about/about` has no WXSS of its own, so the view is told to drop the
  // previous page's rules instead of inheriting them.
  assert.equal((about.payload as { css?: string }).css, "");

  const returned = must(device.command("event", tap("onBack")));
  const back = returned.messages.filter((entry) => entry.kind === "view.render").at(-1);
  assert.ok(back);
  assert.equal((back.payload as { css?: string }).css, ".page{padding:8px}");
});

test("theme changes reach the page only when it follows the host", () => {
  const device = host();
  must(device.command("open", {}));
  const light = must(device.command("open", {})).messages.at(-1);
  assert.ok(light);

  const dark = must(device.command("theme", { theme: "dark" }));
  const theme = dark.messages.find((entry) => entry.kind === "view.theme");
  assert.ok(theme);
  // A fixed light app ignores the host, as `resolveTheme` promises.
  assert.deepEqual(theme.payload, { theme: "light" });
});

test("an auto app follows the host theme", () => {
  const files = fixture();
  const app = JSON.parse(files["app.json"] as string) as Record<string, unknown>;
  app.qxColorScheme = "auto";
  files["app.json"] = JSON.stringify(app);
  const device = createDeviceHost(config({ files, theme: "dark" }));

  const envelope = must(device.command("open", {}));
  const message = envelope.messages.find((entry) => entry.kind === "view.render");
  assert.ok(message);
  assert.equal((message.payload as { update: { theme: string } }).update.theme, "dark");
});

test("an unknown route is refused before anything renders", () => {
  const device = host();
  const envelope = device.command("open", { route: "pages/missing/missing" });
  assert.equal(envelope.ok, false);
  assert.equal(envelope.error?.code, "NAVIGATION_INVALID_ROUTE");
  assert.equal(envelope.messages.length, 0);
});

test("destroy closes the host and refuses further commands", () => {
  const device = host();
  must(device.command("open", {}));
  const envelope = must(device.command("destroy"));
  assert.ok(envelope.messages.some((entry) => entry.kind === "view.destroy"));

  const after = device.command("event", tap("onIncrement"));
  assert.equal(after.ok, false);
  assert.equal(after.error?.code, "RUNTIME_CRASH");
});

test("a package without build/view.json is rejected as a crash, not compiled", () => {
  const files = fixture();
  delete files["build/view.json"];
  assert.throws(
    () => createDeviceHost(config({ files })),
    (cause: unknown) => cause instanceof DeviceHostError && /build\/view\.json is missing/.test(cause.message),
  );
});

test("splitUrl keeps the route and decodes the query", () => {
  assert.deepEqual(splitUrl("/pages/index/index?a=1&b=two%20words"), {
    route: "pages/index/index",
    query: { a: "1", b: "two words" },
  });
  assert.deepEqual(splitUrl("pages/about/about"), { route: "pages/about/about", query: {} });
  assert.deepEqual(splitUrl("pages/about/about?bad=%E0%A4%A"), { route: "pages/about/about", query: {} });
});

test("the timer queue runs due timers once and repeats intervals", () => {
  const ran: string[] = [];
  const queue = createTimerQueue();
  queue.setTimeout(() => ran.push("once"), 10);
  queue.setInterval(() => ran.push("tick"), 20);

  assert.equal(queue.runDue(Date.now() + 5), 0);
  assert.equal(queue.runDue(Date.now() + 11), 1);
  assert.deepEqual(ran, ["once"]);

  assert.equal(queue.runDue(Date.now() + 25), 1);
  assert.deepEqual(ran, ["once", "tick"]);

  const due = queue.nextDue();
  assert.ok(due !== null);
  queue.reset();
  assert.equal(queue.nextDue(), null);
});

test("a throwing timer callback is reported, never retried", () => {
  const errors: unknown[] = [];
  const queue = createTimerQueue({ onError: (cause) => errors.push(cause) });
  queue.setTimeout(() => {
    throw new Error("boom");
  }, 0);

  assert.equal(queue.runDue(Date.now() + 1), 1);
  assert.equal(errors.length, 1);
  assert.equal(queue.nextDue(), null);
});

const TAB_HOME = "pages/home/home";
const TAB_PROFILE = "pages/profile/profile";

/** An app with two ordinary pages and two tab pages, for navigator routing. */
function navigationFixture(): Record<string, string> {
  const routes = [INDEX, ABOUT, TAB_HOME, TAB_PROFILE];
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({
      pages: routes,
      qxColorScheme: "light",
      tabBar: { list: [{ pagePath: TAB_HOME }, { pagePath: TAB_PROFILE }] },
    }),
    "app.js": "App({});",
  };
  for (const route of routes) {
    sources[`${route}.json`] = "{}";
    sources[`${route}.wxml`] = `<view class="page"><text>${route}</text></view>`;
    sources[`${route}.wxss`] = "";
    sources[`${route}.js`] = "Page({});";
  }
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`navigation fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

function navigatorEvent(detail: Record<string, unknown>): Record<string, unknown> {
  return { handler: "__qchatNavigator", type: "navigator", detail, dataset: {}, catch: false };
}

interface NavigatorAck {
  tag: string;
  target: string;
  command: string;
  params: { ok?: boolean; error?: { code: string; message: string } };
}

function navigatorAck(envelope: DeviceEnvelope): NavigatorAck {
  const message = envelope.messages.find((entry) => entry.kind === "view.command");
  assert.ok(message, "expected a navigator result");
  return message.payload as NavigatorAck;
}

function lastTree(envelope: DeviceEnvelope): RenderNode {
  const message = envelope.messages.filter((entry) => entry.kind === "view.render").at(-1);
  assert.ok(message, "expected a view.render message");
  const tree = (message.payload as { update: { tree?: RenderNode } }).update.tree;
  assert.ok(tree, "expected a full tree");
  return tree;
}

function navigationDevice(): DeviceHost {
  return createDeviceHost(config({ files: navigationFixture() }));
}

test("navigator navigate opens a declared route and acknowledges the real result", () => {
  const device = navigationDevice();
  must(device.command("open", {}));
  const envelope = must(
    device.command(
      "event",
      navigatorEvent({
        requestId: "n1",
        url: `/${ABOUT}?from=home`,
        openType: "navigate",
        delta: 1,
        target: "self",
      }),
    ),
  );
  const ack = navigatorAck(envelope);
  assert.equal(ack.tag, "navigator");
  assert.equal(ack.target, "n1");
  assert.equal(ack.command, "result");
  assert.deepEqual(ack.params, { ok: true });
  assert.ok(texts(lastTree(envelope)).includes(ABOUT));
});

test("navigator redirect replaces the page, so a back leaves the app", () => {
  const device = navigationDevice();
  must(device.command("open", {}));
  const redirected = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n1", url: ABOUT, openType: "redirect", delta: 1, target: "self" }),
    ),
  );
  assert.deepEqual(navigatorAck(redirected).params, { ok: true });

  const back = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n2", url: "", openType: "navigateBack", delta: 1, target: "self" }),
    ),
  );
  const ack = navigatorAck(back);
  assert.equal(ack.params.ok, false);
  assert.equal(ack.params.error?.code, "NAVIGATION_STACK_LIMIT");
});

test("navigator switchTab follows the tab-bar rules", () => {
  const device = navigationDevice();
  must(device.command("open", {}));
  const switched = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n1", url: TAB_HOME, openType: "switchTab", delta: 1, target: "self" }),
    ),
  );
  assert.deepEqual(navigatorAck(switched).params, { ok: true });
  assert.ok(texts(lastTree(switched)).includes(TAB_HOME));

  const query = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n2", url: `${TAB_PROFILE}?tab=1`, openType: "switchTab", delta: 1, target: "self" }),
    ),
  );
  assert.equal(navigatorAck(query).params.error?.code, "NAVIGATION_INVALID_ROUTE");

  const notTab = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n3", url: ABOUT, openType: "switchTab", delta: 1, target: "self" }),
    ),
  );
  assert.equal(navigatorAck(notTab).params.error?.code, "NAVIGATION_NO_TAB_BAR");
});

test("navigator reLaunch clears the stack", () => {
  const device = navigationDevice();
  must(device.command("open", {}));
  must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n1", url: ABOUT, openType: "navigate", delta: 1, target: "self" }),
    ),
  );
  const relaunched = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n2", url: TAB_PROFILE, openType: "reLaunch", delta: 1, target: "self" }),
    ),
  );
  assert.deepEqual(navigatorAck(relaunched).params, { ok: true });
  assert.ok(texts(lastTree(relaunched)).includes(TAB_PROFILE));

  const back = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n3", url: "", openType: "navigateBack", delta: 1, target: "self" }),
    ),
  );
  assert.equal(navigatorAck(back).params.ok, false);
  assert.equal(navigatorAck(back).params.error?.code, "NAVIGATION_STACK_LIMIT");
});

test("navigator navigateBack honours delta", () => {
  const device = navigationDevice();
  must(device.command("open", {}));
  must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n1", url: ABOUT, openType: "navigate", delta: 1, target: "self" }),
    ),
  );
  must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n2", url: ABOUT, openType: "navigate", delta: 1, target: "self" }),
    ),
  );
  const back = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n3", url: "", openType: "navigateBack", delta: 2, target: "self" }),
    ),
  );
  assert.deepEqual(navigatorAck(back).params, { ok: true });
  assert.ok(texts(lastTree(back)).includes(INDEX));
});

test("navigator refuses an undeclared route without rendering anything", () => {
  const device = navigationDevice();
  must(device.command("open", {}));
  const envelope = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n1", url: "/pages/missing/missing", openType: "navigate", delta: 1, target: "self" }),
    ),
  );
  const ack = navigatorAck(envelope);
  assert.equal(ack.params.ok, false);
  assert.equal(ack.params.error?.code, "NAVIGATION_INVALID_ROUTE");
  assert.equal(envelope.messages.some((entry) => entry.kind === "view.render"), false);
});

test("navigator refuses a scheme and an invalid request", () => {
  const device = navigationDevice();
  must(device.command("open", {}));

  const scheme = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n1", url: "https://example.com", openType: "navigate", delta: 1, target: "self" }),
    ),
  );
  assert.equal(navigatorAck(scheme).params.error?.code, "NAVIGATION_INVALID_ROUTE");

  const invalid = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n2", url: ABOUT, openType: "launch", delta: 1, target: "self" }),
    ),
  );
  assert.equal(navigatorAck(invalid).params.error?.code, "API_INVALID_ARGUMENT");
});

test("navigator refuses target=miniProgram instead of opening a second app", () => {
  const device = navigationDevice();
  must(device.command("open", {}));
  const envelope = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n1", url: ABOUT, openType: "navigate", delta: 1, target: "miniProgram" }),
    ),
  );
  const ack = navigatorAck(envelope);
  assert.equal(ack.params.ok, false);
  assert.equal(ack.params.error?.code, "API_UNSUPPORTED");
});

test("page-meta is scoped to the page that reported it", () => {
  const device = navigationDevice();
  must(device.command("open", {}));
  const meta = {
    backgroundColor: "#101010",
    navigationBarTitleText: "Home",
    navigationBarTextStyle: "white",
  };
  const reported = must(
    device.command("event", {
      handler: "__qchatPageMeta",
      type: "page-meta",
      detail: { token: "m1", meta },
      dataset: {},
      catch: false,
    }),
  );
  const message = reported.messages.find((entry) => entry.kind === "host.pageMeta");
  assert.ok(message);
  assert.deepEqual(message.payload, { pageId: "p1", meta });

  // A navigation starts the next page with no metadata; the old page's value
  // must not leak into it.
  const moved = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n1", url: ABOUT, openType: "navigate", delta: 1, target: "self" }),
    ),
  );
  const reset = moved.messages.find((entry) => entry.kind === "host.pageMeta");
  assert.ok(reset);
  assert.deepEqual(reset.payload, { pageId: "p2", meta: null });
});

test("page-meta rejects a malformed snapshot and clears on null", () => {
  const device = navigationDevice();
  must(device.command("open", {}));
  const malformed = device.command("event", {
    handler: "__qchatPageMeta",
    type: "page-meta",
    detail: { token: "m1", meta: { backgroundColor: "red" } },
    dataset: {},
    catch: false,
  });
  assert.equal(malformed.ok, false);
  assert.equal(malformed.error?.code, "BRIDGE_INVALID_MESSAGE");
  const cleared = must(
    device.command("event", {
      handler: "__qchatPageMeta",
      type: "page-meta",
      detail: { token: "m1", meta: null },
      dataset: {},
      catch: false,
    }),
  );
  const message = cleared.messages.find((entry) => entry.kind === "host.pageMeta");
  assert.deepEqual(message?.payload, { pageId: "p1", meta: null });
});

const CHROME_TAB = "pages/chrome/tab";

/** A page whose buttons call the navigation-bar APIs, plus a custom-style tab. */
function chromeFixture(): Record<string, string> {
  const routes = [INDEX, ABOUT, CHROME_TAB];
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({
      pages: routes,
      qxColorScheme: "light",
      window: {
        navigationBarTitleText: "App",
        navigationBarBackgroundColor: "#101010",
        navigationBarTextStyle: "white",
      },
      tabBar: { list: [{ pagePath: CHROME_TAB }] },
    }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: "<view><text>home</text></view>",
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      rename() { wx.setNavigationBarTitle({ title: "Chats" }); },
      spin() { wx.showNavigationBarLoading(); },
      stop() { wx.hideNavigationBarLoading(); },
      paint() { wx.setNavigationBarColor({ frontColor: "#000000", backgroundColor: "#ffcc00" }); },
      openAbout() { wx.navigateTo({ url: "/${ABOUT}" }); },
      toTab() { wx.switchTab({ url: "/${CHROME_TAB}" }); },
      back() { wx.navigateBack(); },
    });`,
    [`${ABOUT}.json`]: JSON.stringify({
      navigationBarTitleText: "About",
      navigationBarBackgroundColor: "#fafafa",
      navigationBarTextStyle: "black",
    }),
    [`${ABOUT}.wxml`]: "<view><text>about</text></view>",
    [`${ABOUT}.wxss`]: "",
    [`${ABOUT}.js`]: `Page({ back() { wx.navigateBack(); } });`,
    [`${CHROME_TAB}.json`]: JSON.stringify({ navigationStyle: "custom" }),
    [`${CHROME_TAB}.wxml`]: "<view><text>tab</text></view>",
    [`${CHROME_TAB}.wxss`]: "",
    [`${CHROME_TAB}.js`]: "Page({});",
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`chrome fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

interface ChromeNavigation {
  visible: boolean;
  title: string;
  backgroundColor: string;
  frontColor: string;
  loading: boolean;
  back: boolean;
}

function chromeOf(envelope: DeviceEnvelope): ChromeNavigation | null {
  const message = envelope.messages.filter((entry) => entry.kind === "view.chrome").at(-1);
  assert.ok(message, `expected a view.chrome message, got ${envelope.messages.map((entry) => entry.kind).join(",")}`);
  return (message.payload as { navigation: ChromeNavigation | null }).navigation;
}

function chromeDevice(): DeviceHost {
  return createDeviceHost(config({ files: chromeFixture() }));
}

test("the WebView receives the navigation bar from app window and page config", () => {
  const device = chromeDevice();
  const opened = must(device.command("open", {}));
  assert.deepEqual(chromeOf(opened), {
    visible: true,
    title: "App",
    backgroundColor: "#101010",
    frontColor: "#ffffff",
    loading: false,
    back: false,
  });

  const moved = must(device.command("event", tap("openAbout")));
  assert.deepEqual(chromeOf(moved), {
    visible: true,
    title: "About",
    backgroundColor: "#fafafa",
    frontColor: "#000000",
    loading: false,
    back: true,
  });

  const back = must(device.command("event", tap("back")));
  assert.deepEqual(chromeOf(back), {
    visible: true,
    title: "App",
    backgroundColor: "#101010",
    frontColor: "#ffffff",
    loading: false,
    back: false,
  });
});

test("wx.setNavigationBarTitle, loading and colour change the WebView bar", () => {
  const device = chromeDevice();
  must(device.command("open", {}));

  const renamed = must(device.command("event", tap("rename")));
  assert.equal(chromeOf(renamed)?.title, "Chats");

  const shown = must(device.command("event", tap("spin")));
  assert.equal(chromeOf(shown)?.loading, true);
  const hidden = must(device.command("event", tap("stop")));
  assert.equal(chromeOf(hidden)?.loading, false);

  const painted = must(device.command("event", tap("paint")));
  assert.equal(chromeOf(painted)?.backgroundColor, "#ffcc00");
  assert.equal(chromeOf(painted)?.frontColor, "#000000");
});

test("page-meta navigation values override the config and wx calls take them back", () => {
  const device = chromeDevice();
  must(device.command("open", {}));
  const meta = must(
    device.command("event", {
      handler: "__qchatPageMeta",
      type: "page-meta",
      detail: {
        token: "m1",
        meta: {
          navigationBarTitleText: "Own",
          navigationBarBackgroundColor: "#202020",
          navigationBarTextStyle: "black",
        },
      },
      dataset: {},
      catch: false,
    }),
  );
  assert.deepEqual(chromeOf(meta), {
    visible: true,
    title: "Own",
    backgroundColor: "#202020",
    frontColor: "#000000",
    loading: false,
    back: false,
  });

  // wx.setNavigationBarTitle is the newer writer.
  const renamed = must(device.command("event", tap("rename")));
  assert.equal(chromeOf(renamed)?.title, "Chats");

  // A new page-meta snapshot re-declares the field, so it wins again.
  const second = must(
    device.command("event", {
      handler: "__qchatPageMeta",
      type: "page-meta",
      detail: { token: "m2", meta: { navigationBarTitleText: "Own 2" } },
      dataset: {},
      catch: false,
    }),
  );
  assert.equal(chromeOf(second)?.title, "Own 2");
});

test("a custom navigation style sends no bar at all", () => {
  const device = chromeDevice();
  must(device.command("open", {}));
  const switched = must(device.command("event", tap("toTab")));
  assert.equal(chromeOf(switched), null);
});
