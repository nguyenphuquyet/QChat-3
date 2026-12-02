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
import type { RenderNode } from "@qchat/miniapp-contracts";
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
  <button class="inc" bindtap="onIncrement">+</button>
  <button class="about" bindtap="onAbout">About</button>
  <button class="toast" bindtap="onToast">Toast</button>
  <button class="save" bindtap="onSave">Save</button>
  <text wx:if="{{saved}}" class="saved">Saved: {{saved}}</text>
</view>`,
    [`${INDEX}.wxss`]: ".page{padding:8px}",
    [`${INDEX}.js`]: `Page({
      data: { count: 0, saved: "" },
      onLoad() {
        const saved = wx.getStorageSync("count");
        if (typeof saved === "number" && saved > 0) this.setData({ saved: String(saved) });
      },
      onIncrement() { this.setData({ count: this.data.count + 1 }); },
      onAbout() { wx.navigateTo({ url: "/${ABOUT}" }); },
      onToast() { wx.showToast({ title: "Saved", icon: "success" }); },
      onSave() { wx.setStorageSync("count", this.data.count); this.setData({ saved: String(this.data.count) }); },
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
