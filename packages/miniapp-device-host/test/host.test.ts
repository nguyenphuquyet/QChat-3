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
  <text class="toast-result">{{toastResult}}</text>
  <text class="modal-result">{{modalResult}}</text>
  <text class="sheet-result">{{sheetResult}}</text>
  <button class="inc" bindtap="onIncrement">+</button>
  <button class="about" bindtap="onAbout">About</button>
  <button class="toast" bindtap="onToast">Toast</button>
  <button class="modal" bindtap="onModal">Modal</button>
  <button class="sheet" bindtap="onSheet">Sheet</button>
  <button class="host" bindtap="onHost">Host</button>
  <button class="save" bindtap="onSave">Save</button>
  <text wx:if="{{saved}}" class="saved">Saved: {{saved}}</text>
</view>`,
    [`${INDEX}.wxss`]: ".page{padding:8px}",
    [`${INDEX}.js`]: `Page({
      data: { count: 0, saved: "", scroll: 0, width: 0, bottom: 0, toastResult: "", modalResult: "", sheetResult: "" },
      onLoad() {
        const saved = wx.getStorageSync("count");
        if (typeof saved === "number" && saved > 0) this.setData({ saved: String(saved) });
      },
      onIncrement() { this.setData({ count: this.data.count + 1 }); },
      onAbout() { wx.navigateTo({ url: "/${ABOUT}" }); },
      onToast() {
        wx.showToast({
          title: "Saved",
          icon: "success",
          success: () => this.setData({ toastResult: "toast:ok" }),
          fail: () => this.setData({ toastResult: "toast:fail" }),
        });
      },
      onStopToast() {
        wx.hideToast({ success: () => this.setData({ toastResult: "hide:ok" }) });
      },
      onLoading() {
        wx.showLoading({
          title: "Loading",
          mask: true,
          success: () => this.setData({ toastResult: "loading:ok" }),
        });
      },
      onStopLoading() {
        wx.hideLoading({ success: () => this.setData({ toastResult: "loading:off" }) });
      },
      onModal() {
        wx.showModal({
          title: "Delete?",
          content: "This cannot be undone.",
          confirmText: "Delete",
          cancelText: "Keep",
          success: (result) => this.setData({
            modalResult: result.confirm ? "confirm" : "cancel",
          }),
          fail: (error) => this.setData({ modalResult: "fail:" + error.code }),
        });
      },
      onSheet() {
        wx.showActionSheet({
          itemList: ["Copy", "Share"],
          itemColor: "#ff0000",
          alertText: "Choose one",
          success: (result) => this.setData({ sheetResult: "tap:" + result.tapIndex }),
          fail: (error) => this.setData({ sheetResult: "fail:" + error.code }),
        });
      },
      onBadSheet() {
        wx.showActionSheet({
          itemList: [],
          success: () => this.setData({ sheetResult: "bad:ok" }),
          fail: (error) => this.setData({ sheetResult: "bad:" + error.code }),
        });
      },
      onHost() { wx.setClipboardData({ data: "copied" }); },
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
        ctx.beginPath();
        ctx.arcTo(10, 5, 20, 15, 4);
        ctx.transform(2, 0, 0, 2, 1, 1);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const pattern = ctx.createPattern("./assets/tex.png", "repeat-x");
        ctx.setFillStyle(pattern);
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

/** A page that writes and reads several storage keys in one batch call. */
function batchFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><button bindtap="onBatch">Batch</button><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "" },
      onBatch() {
        wx.batchSetStorageSync([{ key: "a", value: 1 }, { key: "b", value: "two" }]);
        const values = wx.batchGetStorageSync(["a", "b", "missing"]);
        wx.batchSetStorage({
          kvList: [{ key: "c", value: 3 }],
          success: () => {
            wx.batchGetStorage({
              keyList: ["a", "c"],
              success: (res) => this.setData({
                note: values.join(",") + "|" + res.dataList.join(","),
              }),
              fail: (error) => this.setData({ note: "get:" + error.code }),
            });
          },
          fail: (error) => this.setData({ note: "set:" + error.code }),
        });
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`batch fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** A page that asks the WebView for its UserAgent. */
function userAgentFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><button bindtap="onAgent">Agent</button><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "" },
      onAgent() {
        wx.getRendererUserAgent({
          success: (res) => this.setData({ note: "ua:" + res.userAgent }),
          fail: (error) => this.setData({ note: "fail:" + error.code }),
        });
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`user agent fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** A page that reads and writes canvas pixels through the legacy pixel API. */
function pixelFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><canvas canvas-id="cv" id="cv"></canvas><button bindtap="onRead">Read</button><button bindtap="onWrite">Write</button><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "" },
      onRead() {
        wx.canvasGetImageData({
          canvasId: "cv", x: 0, y: 0, width: 2, height: 1,
          success: (res) => this.setData({ note: "read:" + Array.prototype.slice.call(res.data).join(",") }),
          fail: (error) => this.setData({ note: "fail:" + error.code }),
        });
      },
      onWrite() {
        wx.canvasPutImageData({
          canvasId: "cv", x: 0, y: 0, width: 2, height: 1,
          data: new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]),
          success: () => this.setData({ note: "written" }),
          fail: (error) => this.setData({ note: "fail:" + error.code }),
        });
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`pixel fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** A page that loads a canvas image through Canvas.createImage. */
function imageFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><canvas canvas-id="cv" id="cv"></canvas><button bindtap="onImage">Image</button><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "" },
      onImage() {
        wx.createSelectorQuery().select("#cv").node((res) => {
          if (!res || !res.node) { this.setData({ note: "no-node" }); return; }
          const image = res.node.createImage();
          image.onload = (info) => this.setData({ note: "image:" + info.width + "x" + info.height });
          image.onerror = (error) => this.setData({ note: "fail:" + error.code });
          image.src = "./assets/logo.png";
        }).exec();
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`image fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** A page that draws a Canvas.createImageData buffer through putImageData. */
function imageDataFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><canvas canvas-id="cv" id="cv"></canvas><button bindtap="onData">Data</button><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({\n      data: { note: "" },\n      onData() {\n        wx.createSelectorQuery().select("#cv").node((res) => {\n          if (!res || !res.node) { this.setData({ note: "no-node" }); return; }\n          const ctx = res.node.getContext("2d");\n          const image = res.node.createImageData(2, 1);\n          image.data[0] = 5;\n          image.data[3] = 255;\n          ctx.putImageData(image, 1, 2);\n          this.setData({ note: "put" });\n        }).exec();\n      }\n    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`image data fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** A page that draws on an offscreen canvas created at runtime. */
function offscreenFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><button bindtap="onDraw">Draw</button><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({\n      data: { note: "" },\n      onDraw() {\n        const canvas = wx.createOffscreenCanvas({ type: "2d", width: 2, height: 1 });\n        const ctx = canvas.getContext("2d");\n        ctx.fillRect(0, 0, 2, 1);\n        this.setData({ note: "offscreen" });\n      }\n    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`offscreen fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** A page that measures a text range through a TextNode handle. */
function textRangeFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text id="t1">hello</text><button bindtap="onRange">Range</button><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({\n      data: { note: "" },\n      onRange() {\n        wx.createSelectorQuery().select("#t1").node((res) => {\n          if (!res || !res.node) { this.setData({ note: "no-node" }); return; }\n          res.node.getBoxesForRange(0, 3, (boxes) => {\n            this.setData({ note: boxes.length + ":" + boxes[0].width });\n          });\n        }).exec();\n      }\n    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`text range fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** A page that reads the device benchmark through the callback form. */
function benchmarkFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><button bindtap="onBench">Bench</button><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({\n      data: { note: "" },\n      onBench() {\n        wx.getDeviceBenchmarkInfo({\n          success: (res) => this.setData({ note: res.benchmarkLevel + ":" + res.modelLevel }),\n          fail: (error) => this.setData({ note: "fail:" + error.code }),\n        });\n      }\n    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`benchmark fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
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

interface OverlayCommand {
  commandId: string;
  tag: string;
  target: string;
  command: string;
  params: Record<string, unknown>;
  offscreen?: boolean;
  width?: number;
  height?: number;
}

/** The single `overlay` view.command in an envelope. */
function overlayOf(envelope: DeviceEnvelope): OverlayCommand {
  const message = envelope.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "overlay",
  );
  assert.ok(message, "expected an overlay view.command");
  return message.payload as OverlayCommand;
}

/** The reserved event a WebView sends to answer a `view.command`. */
function commandReply(
  commandId: string,
  reply: { ok: true; result?: Record<string, unknown> } | { ok: false; error: { code: string; message: string } },
): Record<string, unknown> {
  return {
    handler: "__qchatViewCommand",
    type: "command",
    detail: { commandId, ...reply },
    dataset: {},
    catch: false,
  };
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

test("an unhandled API becomes a host request the Dart side answers", () => {
  const device = host();
  must(device.command("open", {}));

  const envelope = must(device.command("event", tap("onHost")));
  const request = envelope.messages.find((entry) => entry.kind === "host.request");
  assert.ok(request, "wx.setClipboardData should need the host");
  const payload = request.payload as { id: string; method: string };
  assert.match(payload.id, /^s[0-9]+$/);
  assert.equal(payload.method, "wx.setClipboardData");

  const answered = must(
    device.command("respond", { id: payload.id, response: { ok: true, result: null } }),
  );
  assert.equal(answered.ok, true);
});

test("wx.createCacheManager serves a request listener result without a host call", async () => {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text class="status">{{status}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { status: "pending" },
      onLoad() {
        var cm = wx.createCacheManager({ origin: "https://api.test", mode: "always" });
        cm.addRule("/feed");
        cm.on("request", function () {
          return Promise.resolve({ statusCode: 200, data: { cached: true }, header: {} });
        });
        wx.request({
          url: "https://api.test/feed",
          success: (res) => this.setData({ status: "status:" + res.statusCode }),
          fail: (error) => this.setData({ status: "fail:" + error.errMsg })
        });
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) throw new Error(JSON.stringify(built.diagnostics));
  const device = host({ files: { ...sources, "build/view.json": JSON.stringify(built.value.bundle) } });
  must(device.command("open", {}));
  await settle();

  // The listener resolved inside the engine: the page sees a success result
  // and the device host never receives a wx.request bridge call.
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["status:200"]);
});

test("wx.showToast, wx.hideToast and wx.showLoading draw in the WebView", async () => {
  const device = host();
  must(device.command("open", {}));

  const toast = must(device.command("event", tap("onToast")));
  assert.equal(toast.messages.some((entry) => entry.kind === "host.request"), false);
  const show = overlayOf(toast);
  assert.match(show.commandId, /^c[0-9]+$/);
  assert.equal(show.tag, "overlay");
  assert.equal(show.target, "");
  assert.equal(show.command, "showToast");
  assert.deepEqual(show.params, { title: "Saved", icon: "success", duration: 1500 });

  // The SDK resolved immediately; the success callback patches the page
  // without a host.request round trip.
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["toast:ok"]);

  const stop = overlayOf(must(device.command("event", tap("onStopToast"))));
  assert.equal(stop.command, "hideToast");
  assert.deepEqual(stop.params, {});

  const loading = overlayOf(must(device.command("event", tap("onLoading"))));
  assert.equal(loading.command, "showLoading");
  assert.deepEqual(loading.params, { title: "Loading", mask: true });

  const stopLoading = overlayOf(must(device.command("event", tap("onStopLoading"))));
  assert.equal(stopLoading.command, "hideLoading");
  assert.deepEqual(stopLoading.params, {});
});

test("wx.showModal and wx.showActionSheet draw in the WebView and settle from its reply", async () => {
  const device = host();
  must(device.command("open", {}));

  const modalEnvelope = must(device.command("event", tap("onModal")));
  assert.equal(modalEnvelope.messages.some((entry) => entry.kind === "host.request"), false);
  const modal = overlayOf(modalEnvelope);
  assert.equal(modal.command, "showModal");
  assert.deepEqual(modal.params, {
    title: "Delete?",
    content: "This cannot be undone.",
    showCancel: true,
    confirmText: "Delete",
    cancelText: "Keep",
  });

  // A modal stays pending until the user answers it.
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), []);

  must(device.command("event", commandReply(modal.commandId, { ok: true, result: { confirm: true, cancel: false } })));
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["confirm"]);

  const sheetEnvelope = must(device.command("event", tap("onSheet")));
  assert.equal(sheetEnvelope.messages.some((entry) => entry.kind === "host.request"), false);
  const sheet = overlayOf(sheetEnvelope);
  assert.equal(sheet.command, "showActionSheet");
  assert.deepEqual(sheet.params, { itemList: ["Copy", "Share"], itemColor: "#ff0000", alertText: "Choose one" });

  must(device.command("event", commandReply(sheet.commandId, { ok: true, result: { tapIndex: 1 } })));
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["tap:1"]);

  // A dismissed sheet fails the page call with API_CANCELLED.
  const dismissed = overlayOf(must(device.command("event", tap("onSheet"))));
  must(
    device.command(
      "event",
      commandReply(dismissed.commandId, {
        ok: false,
        error: { code: "API_CANCELLED", message: "The action sheet was dismissed." },
      }),
    ),
  );
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["fail:API_CANCELLED"]);

  // Invalid params are refused in the host without a WebView command.
  const bad = must(device.command("event", tap("onBadSheet")));
  assert.equal(bad.messages.some((entry) => entry.kind === "view.command"), false);
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["bad:API_INVALID_ARGUMENT"]);
});

test("a canvas draw becomes a view.command and its reply answers the page", async () => {
  const files = commandFixture();
  const device = createDeviceHost(config({ files }));
  must(device.command("open", {}));
  const envelope = must(device.command("event", tap("onDraw")));

  const command = envelope.messages.find((entry) => entry.kind === "view.command");
  assert.ok(command, "expected a view.command message");
  const payload = command.payload as {
    commandId: string;
    tag: string;
    target: string;
    command: string;
    params: { actions: Array<Record<string, unknown>> };
  };
  assert.equal(payload.tag, "canvas");
  assert.equal(payload.target, "cv");
  assert.equal(payload.command, "draw");
  assert.match(payload.commandId, /^c[0-9]+$/);
  const actions = payload.params.actions;
  assert.deepEqual(actions[0], { op: "clear" });
  assert.deepEqual(actions[2], { op: "call", method: "beginPath", args: [] });
  assert.deepEqual(actions[3], { op: "call", method: "arcTo", args: [10, 5, 20, 15, 4] });
  assert.deepEqual(actions[4], { op: "call", method: "transform", args: [2, 0, 0, 2, 1, 1] });
  assert.deepEqual(actions[5], { op: "call", method: "setTransform", args: [1, 0, 0, 1, 0, 0] });
  assert.deepEqual(actions[6], {
    op: "pattern", id: "p1", image: "./assets/tex.png", repetition: "repeat-x",
  });
  assert.deepEqual(actions[7], { op: "setPattern", key: "fillStyle", id: "p1" });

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

test("batch storage writes and reads several keys in one call", async () => {
  const device = createDeviceHost(config({ files: batchFixture() }));
  must(device.command("open", {}));
  const envelope = must(device.command("event", tap("onBatch")));

  const writes = envelope.messages.filter((entry) => entry.kind === "storage.write");
  assert.deepEqual(
    writes.map((entry) => entry.payload),
    [
      { op: "set", key: "a", value: 1 },
      { op: "set", key: "b", value: "two" },
    ],
    "the sync batch writes each key through the single-key channel",
  );

  for (let index = 0; index < 6; index += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  const flushed = must(device.command("timers", { now: Date.now() }));
  assert.ok(
    patchedText(flushed).includes("1,two,|1,3"),
    `expected the batch round trip, got ${JSON.stringify(patchedText(flushed))}`,
  );
  const asyncWrite = flushed.messages.find((entry) => entry.kind === "storage.write");
  assert.deepEqual(asyncWrite?.payload, { op: "set", key: "c", value: 3 });
});

test("wx.getRendererUserAgent waits for the WebView UserAgent", async () => {
  const device = createDeviceHost(config({ files: userAgentFixture() }));
  must(device.command("open", {}));

  // The page call stays pending until the renderer answers.
  const pending = must(device.command("event", tap("onAgent")));
  const command = pending.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "system",
  );
  assert.ok(command, "expected a system view.command");
  const payload = command.payload as OverlayCommand;
  assert.equal(payload.command, "userAgent");
  assert.deepEqual(payload.params, {});
  assert.equal(pending.messages.some((entry) => entry.kind === "view.render"), false);

  // The WebView is the owner of the string; the page gets exactly that value.
  must(
    device.command(
      "event",
      commandReply(payload.commandId, { ok: true, result: { userAgent: "Mozilla/5.0 (QChat)" } }),
    ),
  );
  await settle();
  assert.deepEqual(
    patchedText(must(device.command("timers", { now: Date.now() }))),
    ["ua:Mozilla/5.0 (QChat)"],
  );

  // A WebView with no UserAgent fails the page call instead of returning "".
  const second = must(device.command("event", tap("onAgent")));
  const secondCommand = second.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "system",
  );
  assert.ok(secondCommand);
  must(
    device.command(
      "event",
      commandReply((secondCommand.payload as OverlayCommand).commandId, {
        ok: false,
        error: { code: "API_UNSUPPORTED", message: "This WebView reports no UserAgent." },
      }),
    ),
  );
  await settle();
  assert.deepEqual(
    patchedText(must(device.command("timers", { now: Date.now() }))),
    ["fail:API_UNSUPPORTED"],
  );
});

test("canvas image data reads and writes through the view bridge", async () => {
  const device = createDeviceHost(config({ files: pixelFixture() }));
  must(device.command("open", {}));

  must(device.command("event", tap("onRead")));
  await settle();
  const readEnvelope = must(device.command("timers", { now: Date.now() }));
  const readCommand = readEnvelope.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as OverlayCommand).command === "read",
  );
  assert.ok(readCommand, "expected a canvas read command");
  const readPayload = readCommand.payload as OverlayCommand;
  assert.equal(readPayload.tag, "canvas");
  assert.equal(readPayload.target, "cv");
  assert.deepEqual(readPayload.params, { x: 0, y: 0, width: 2, height: 1 });

  const pixels = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  must(
    device.command(
      "event",
      commandReply(readPayload.commandId, {
        ok: true,
        result: { width: 2, height: 1, data: pixels.toString("base64") },
      }),
    ),
  );
  await settle();
  assert.deepEqual(
    patchedText(must(device.command("timers", { now: Date.now() }))),
    ["read:1,2,3,4,5,6,7,8"],
  );

  must(device.command("event", tap("onWrite")));
  await settle();
  const writeEnvelope = must(device.command("timers", { now: Date.now() }));
  const writeCommand = writeEnvelope.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as OverlayCommand).command === "write",
  );
  assert.ok(writeCommand, "expected a canvas write command");
  const writePayload = writeCommand.payload as OverlayCommand;
  assert.equal(writePayload.tag, "canvas");
  assert.equal(writePayload.target, "cv");
  const written = writePayload.params as {
    x: number;
    y: number;
    width: number;
    height: number;
    data: string;
  };
  assert.deepEqual(
    { x: written.x, y: written.y, width: written.width, height: written.height },
    { x: 0, y: 0, width: 2, height: 1 },
  );
  assert.equal(Buffer.from(written.data, "base64").toString("hex"), "0102030405060708");
  must(
    device.command(
      "event",
      commandReply(writePayload.commandId, { ok: true, result: { width: 2, height: 1 } }),
    ),
  );
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["written"]);
});

test("Canvas.createImage loads its source through the view", async () => {
  const device = createDeviceHost(config({ files: imageFixture() }));
  must(device.command("open", {}));
  const initial = must(device.command("event", tap("onImage")));
  await settle();
  const first = must(device.command("timers", { now: Date.now() }));
  const queryCommand = [...initial.messages, ...first.messages].find(
    (entry) => entry.kind === "view.command" && (entry.payload as OverlayCommand).tag === "query",
  );
  assert.ok(queryCommand, "expected the canvas node query");
  const queryPayload = queryCommand.payload as OverlayCommand;
  assert.equal(queryPayload.command, "select");
  assert.deepEqual(queryPayload.params, {
    selector: "#cv",
    all: false,
    fields: { node: true, id: true },
  });
  must(
    device.command(
      "event",
      commandReply(queryPayload.commandId, {
        ok: true,
        result: { items: [{ tag: "canvas", id: "cv", canvasId: "cv" }] },
      }),
    ),
  );

  await settle();
  const second = must(device.command("timers", { now: Date.now() }));
  const imageCommand = second.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as OverlayCommand).tag === "canvas",
  );
  assert.ok(imageCommand, "expected the image load command");
  const imagePayload = imageCommand.payload as OverlayCommand;
  assert.equal(imagePayload.command, "image");
  assert.equal(imagePayload.target, "cv");
  assert.deepEqual(imagePayload.params, { src: "./assets/logo.png" });
  must(
    device.command(
      "event",
      commandReply(imagePayload.commandId, {
        ok: true,
        result: { width: 12, height: 34, src: "./assets/logo.png" },
      }),
    ),
  );
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["image:12x34"]);
});

test("Canvas.createImageData draws through a putImageData action", async () => {
  const device = createDeviceHost(config({ files: imageDataFixture() }));
  must(device.command("open", {}));
  const initial = must(device.command("event", tap("onData")));
  await settle();
  const first = must(device.command("timers", { now: Date.now() }));
  const queryCommand = [...initial.messages, ...first.messages].find(
    (entry) => entry.kind === "view.command" && (entry.payload as OverlayCommand).tag === "query",
  );
  assert.ok(queryCommand, "expected the canvas node query");
  const queryPayload = queryCommand.payload as OverlayCommand;
  must(
    device.command(
      "event",
      commandReply(queryPayload.commandId, {
        ok: true,
        result: { items: [{ tag: "canvas", id: "cv", canvasId: "cv" }] },
      }),
    ),
  );

  await settle();
  const second = must(device.command("timers", { now: Date.now() }));
  const drawCommand = second.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as OverlayCommand).tag === "canvas",
  );
  assert.ok(drawCommand, "expected a canvas draw command");
  const drawPayload = drawCommand.payload as OverlayCommand;
  assert.equal(drawPayload.command, "draw");
  assert.equal(drawPayload.target, "cv");
  const actions = (drawPayload.params as { actions: Array<Record<string, unknown>> }).actions;
  assert.equal(actions.length, 1);
  assert.equal(actions[0].op, "putImageData");
  assert.deepEqual(actions[0].args, [1, 2]);
  const image = actions[0].image as { width: number; height: number; data: string };
  assert.equal(image.width, 2);
  assert.equal(image.height, 1);
  assert.equal(Buffer.from(image.data, "base64").toString("hex"), "050000ff00000000");
  must(
    device.command(
      "event",
      commandReply(drawPayload.commandId, { ok: true, result: { applied: 1, width: 300, height: 150 } }),
    ),
  );
  await settle();
  const text = [...patchedText(second), ...patchedText(must(device.command("timers", { now: Date.now() })))];
  assert.deepEqual(text, ["put"]);
});

test("wx.createOffscreenCanvas draws on a target outside the page tree", async () => {
  const device = createDeviceHost(config({ files: offscreenFixture() }));
  must(device.command("open", {}));
  const envelope = must(device.command("event", tap("onDraw")));
  await settle();
  const first = must(device.command("timers", { now: Date.now() }));
  const drawCommand = [...envelope.messages, ...first.messages].find(
    (entry) => entry.kind === "view.command" && (entry.payload as OverlayCommand).tag === "canvas",
  );
  assert.ok(drawCommand, "expected an offscreen canvas draw command");
  const payload = drawCommand.payload as OverlayCommand;
  assert.equal(payload.command, "draw");
  assert.equal(payload.target, "__qchatOffscreen1");
  assert.equal(payload.offscreen, true);
  assert.equal(payload.width, 2);
  assert.equal(payload.height, 1);
  const actions = (payload.params as { actions: Array<Record<string, unknown>> }).actions;
  assert.deepEqual(actions[0], { op: "call", method: "fillRect", args: [0, 0, 2, 1] });
  must(
    device.command(
      "event",
      commandReply(payload.commandId, { ok: true, result: { applied: 1, width: 2, height: 1 } }),
    ),
  );
  await settle();
  const text = [...patchedText(envelope), ...patchedText(first), ...patchedText(must(device.command("timers", { now: Date.now() })))];
  assert.deepEqual(text, ["offscreen"]);
});

test("TextNode.getBoxesForRange measures the text and sets the note", async () => {
  const device = createDeviceHost(config({ files: textRangeFixture() }));
  must(device.command("open", {}));
  const envelope = must(device.command("event", tap("onRange")));
  await settle();
  const first = must(device.command("timers", { now: Date.now() }));
  const queryCommand = [...envelope.messages, ...first.messages].find(
    (entry) => entry.kind === "view.command" && (entry.payload as OverlayCommand).tag === "query",
  );
  assert.ok(queryCommand, "expected the text node query");
  const queryPayload = queryCommand.payload as OverlayCommand;
  assert.deepEqual(queryPayload.params, {
    selector: "#t1",
    all: false,
    fields: { node: true, id: true },
  });
  must(
    device.command(
      "event",
      commandReply(queryPayload.commandId, {
        ok: true,
        result: { items: [{ tag: "wx-text", id: "t1" }] },
      }),
    ),
  );

  await settle();
  const second = must(device.command("timers", { now: Date.now() }));
  const rangeCommand = [...first.messages, ...second.messages].find(
    (entry) => entry.kind === "view.command" && (entry.payload as OverlayCommand).tag === "text",
  );
  assert.ok(rangeCommand, "expected a text range command");
  const rangePayload = rangeCommand.payload as OverlayCommand;
  assert.equal(rangePayload.command, "getBoxesForRange");
  assert.equal(rangePayload.target, "t1");
  assert.deepEqual(rangePayload.params, { start: 0, end: 3 });
  must(
    device.command(
      "event",
      commandReply(rangePayload.commandId, {
        ok: true,
        result: { boxes: [{ left: 1, top: 2, width: 3, height: 4 }] },
      }),
    ),
  );
  await settle();
  const text = [
    ...patchedText(envelope),
    ...patchedText(first),
    ...patchedText(second),
    ...patchedText(must(device.command("timers", { now: Date.now() }))),
  ];
  assert.deepEqual(text, ["1:3"]);
});

test("wx.getDeviceBenchmarkInfo returns the host level or the documented unknown", async () => {
  const cases: Array<{ systemInfo?: Record<string, unknown>; expected: string }> = [
    { systemInfo: { benchmarkLevel: 30, modelLevel: 2 }, expected: "30:2" },
    { systemInfo: { benchmarkLevel: 80.7, modelLevel: 3 }, expected: "50:3" },
    { systemInfo: { benchmarkLevel: 0, modelLevel: 9 }, expected: "-1:0" },
    { expected: "-1:0" },
  ];
  for (const entry of cases) {
    const device = createDeviceHost(
      config({
        files: benchmarkFixture(),
        ...(entry.systemInfo === undefined ? {} : { systemInfo: entry.systemInfo }),
      }),
    );
    must(device.command("open", {}));
    const envelope = must(device.command("event", tap("onBench")));
    await settle();
    const text = [
      ...patchedText(envelope),
      ...patchedText(must(device.command("timers", { now: Date.now() }))),
    ];
    assert.deepEqual(text, [entry.expected], JSON.stringify(entry.systemInfo ?? null));
  }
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

const ROUTE_START = "pages/start/start";
const ROUTE_ONE = "pages/one/one";
const ROUTE_TWO = "pages/two/two";

/** An app that records every route event and rewrites `one` to `two`. */
function routeFixture(): Record<string, string> {
  function page(title: string, body: string): Record<string, string> {
    const route = title.toLowerCase();
    return {
      [`pages/${route}/${route}.json`]: "{}",
      [`pages/${route}/${route}.wxml`]: `<view class="page">
  <text class="title">${title}</text>
  <text class="events">{{events}}</text>
  <button class="go" bindtap="onGo">Go</button>
  <button class="dump" bindtap="onDump">Dump</button>
  <button class="back" bindtap="onBack">Back</button>
</view>`,
      [`pages/${route}/${route}.js`]: `Page({
        data: { events: "" },
        ${body}
        onGo() { wx.navigateTo({ url: "/${ROUTE_ONE}" }); },
        onDump() { this.setData({ events: globalThis.__route.join("|") }); },
        onBack() { wx.navigateBack(); },
      });`,
    };
  }
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [ROUTE_START, ROUTE_ONE, ROUTE_TWO], qxColorScheme: "light" }),
    "app.js": `
      globalThis.__route = [];
      function note(value) { globalThis.__route.push(value); }
      wx.onBeforeAppRoute(function (res) {
        note("before:" + res.openType + ":" + res.path);
        if (res.path === "/${ROUTE_ONE}") {
          wx.rewriteRoute({
            url: "/${ROUTE_TWO}?from=rewrite",
            success: function () { note("rewrite:ok"); },
            fail: function (error) { note("rewrite:fail:" + error.errMsg); }
          });
        }
      });
      wx.onAppRoute(function (res) { note("route:" + res.path + ":" + res.openType); });
      wx.onAppRouteDone(function (res) { note("done:" + res.path); });
      wx.onBeforePageLoad(function (res) { note("load:" + res.path); });
      wx.onAfterPageLoad(function (res) { note("loaded:" + res.path); });
      wx.onBeforePageUnload(function (res) { note("unload:" + res.path); });
      wx.onAfterPageUnload(function (res) { note("unloaded:" + res.path); });
      App({ onLaunch: function () { note("launch"); } });
    `,
    ...page("Start", ""),
    ...page("One", ""),
    ...page("Two", ""),
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`route fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  delete sources[`${ROUTE_START}.wsx`];
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** The text a `setData` patch wrote, joined. */
function eventsText(envelope: DeviceEnvelope): string {
  return patchedText(envelope).join("");
}

async function settle(): Promise<void> {
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test("route listeners and wx.rewriteRoute move a real navigation", async () => {
  const device = createDeviceHost(config({ files: routeFixture(), route: ROUTE_START }));
  must(device.command("boot"));
  must(device.command("open", { route: ROUTE_START, pageId: "p1" }));
  await settle();
  must(device.command("timers", { now: Date.now() }));

  // The launch route event also fires, before the first page renders.
  const launch = must(device.command("event", tap("onDump")));
  const launchEvents = eventsText(launch);
  assert.match(launchEvents, new RegExp(`before:appLaunch:/${ROUTE_START}`));
  assert.match(launchEvents, new RegExp(`load:/${ROUTE_START}`));
  assert.match(launchEvents, new RegExp(`route:/${ROUTE_START}:appLaunch`));
  assert.match(launchEvents, /done:\/pages\/start\/start/);

  // `wx.navigateTo` targets `one`; the listener rewrites it to `two` before
  // the module is loaded, so the rendered page is the rewritten one.
  const opened = must(device.command("event", tap("onGo")));
  const tree = rendered(opened);
  assert.ok(texts(tree).includes("Two"), texts(tree).join("|"));
  await settle();
  must(device.command("timers", { now: Date.now() }));

  const dump = must(device.command("event", tap("onDump")));
  const events = eventsText(dump);
  const order = [
    `before:navigateTo:/${ROUTE_ONE}`,
    `load:/${ROUTE_TWO}`,
    `route:/${ROUTE_TWO}:navigateTo`,
    "rewrite:ok",
    `done:/${ROUTE_TWO}`,
  ];
  const at = order.map((entry) => events.indexOf(entry));
  assert.ok(
    at.every((index, position) => index !== -1 && (position === 0 || index > at[position - 1])),
    `${JSON.stringify(order)} in ${events}`,
  );
  assert.equal(events.includes("rewrite:fail"), false);

  // A back unloads the rewritten page and reports the target page.
  const returned = must(device.command("event", tap("onBack")));
  assert.ok(texts(rendered(returned)).includes("Start"));
  await settle();
  must(device.command("timers", { now: Date.now() }));
  const backDump = eventsText(must(device.command("event", tap("onDump"))));
  assert.match(backDump, new RegExp(`before:navigateBack:/${ROUTE_START}`));
  assert.match(backDump, new RegExp(`unload:/${ROUTE_TWO}`));
  assert.match(backDump, new RegExp(`unloaded:/${ROUTE_TWO}`));
  assert.match(backDump, new RegExp(`route:/${ROUTE_START}:navigateBack`));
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

test("audio interruptions reach the page listeners and reject a bad payload", () => {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text class="audio">{{audio}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { audio: "none" },
      onLoad() {
        wx.onAudioInterruptionBegin(() => this.setData({ audio: "begin" }));
        wx.onAudioInterruptionEnd(() => this.setData({ audio: "end" }));
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) throw new Error(JSON.stringify(built.diagnostics));
  const device = host({ files: { ...sources, "build/view.json": JSON.stringify(built.value.bundle) } });
  must(device.command("open", {}));

  assert.deepEqual(patchedText(must(device.command("audioInterruption", { begin: true }))), ["begin"]);
  assert.deepEqual(patchedText(must(device.command("audioInterruption", { begin: false }))), ["end"]);

  const bad = device.command("audioInterruption", { begin: "yes" });
  assert.equal(bad.ok, false);
  assert.equal(bad.error?.code, "BRIDGE_INVALID_MESSAGE");
});

test("local service events reach the page listeners and reject a bad payload", () => {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text class="status">{{status}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { status: "none" },
      onLoad() {
        wx.onLocalServiceFound((res) => this.setData({ status: "found:" + res.serviceName + ":" + res.ip + ":" + res.port }));
        wx.onLocalServiceLost((res) => this.setData({ status: "lost:" + res.serviceName }));
        wx.onLocalServiceResolveFail((res) => this.setData({ status: "fail:" + res.serviceName }));
        wx.onLocalServiceDiscoveryStop(() => this.setData({ status: "stop" }));
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) throw new Error(JSON.stringify(built.diagnostics));
  const device = host({ files: { ...sources, "build/view.json": JSON.stringify(built.value.bundle) } });
  must(device.command("open", {}));

  assert.deepEqual(
    patchedText(must(device.command("localServiceEvent", {
      event: "found",
      data: { serviceType: "_http._tcp", serviceName: "Printer", ip: "192.168.1.8", port: 631 },
    }))),
    ["found:Printer:192.168.1.8:631"],
  );
  assert.deepEqual(
    patchedText(must(device.command("localServiceEvent", {
      event: "lost",
      data: { serviceType: "_http._tcp", serviceName: "Printer" },
    }))),
    ["lost:Printer"],
  );
  assert.deepEqual(
    patchedText(must(device.command("localServiceEvent", {
      event: "resolveFail",
      data: { serviceType: "_http._tcp", serviceName: "Broken" },
    }))),
    ["fail:Broken"],
  );
  assert.deepEqual(
    patchedText(must(device.command("localServiceEvent", { event: "stop", data: {} }))),
    ["stop"],
  );

  const bad = device.command("localServiceEvent", { event: "bogus", data: {} });
  assert.equal(bad.ok, false);
  assert.equal(bad.error?.code, "BRIDGE_INVALID_MESSAGE");
});

test("TCP task events accept a raw socket id and connect event", () => {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text class="status">{{status}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { status: "none" },
      onLoad() {
        var task = wx.createTCPSocket();
        task.onConnect(() => this.setData({ status: "connect" }));
        task.connect({ address: "127.0.0.1", port: 7 });
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) throw new Error(JSON.stringify(built.diagnostics));
  const device = host({ files: { ...sources, "build/view.json": JSON.stringify(built.value.bundle) } });
  must(device.command("open", {}));

  assert.deepEqual(
    patchedText(must(device.command("taskEvent", { taskId: "t1", event: "connect", data: {} }))),
    ["connect"],
  );
});

test("socket task events reach the page listeners inside the engine", () => {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text class="status">{{status}}</text><text class="message">{{message}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { status: "none", message: "" },
      onLoad() {
        var task = wx.connectSocket({ url: "wss://api.example.com/ws" });
        task.onOpen(() => this.setData({ status: "open" }));
        task.onMessage((res) => this.setData({ message: res.data }));
        task.onClose((res) => this.setData({ status: "close:" + res.code }));
        task.onError(() => this.setData({ status: "error" }));
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) throw new Error(JSON.stringify(built.diagnostics));
  const device = host({ files: { ...sources, "build/view.json": JSON.stringify(built.value.bundle) } });

  const opened = must(device.command("open", {}));
  const request = opened.messages.find(
    (entry) => entry.kind === "host.request" && (entry.payload as { method?: string }).method === "wx.connectSocket",
  );
  assert.ok(request, "expected a connectSocket host.request");
  const taskId = (request.payload as unknown as { params: { taskId: string } }).params.taskId;

  assert.deepEqual(patchedText(must(device.command("taskEvent", { taskId, event: "open", data: {} }))), ["open"]);
  assert.deepEqual(
    patchedText(must(device.command("taskEvent", { taskId, event: "message", data: { data: "hello", isBinary: false } }))),
    ["hello"],
  );
  assert.deepEqual(
    patchedText(must(device.command("taskEvent", { taskId, event: "close", data: { code: 1001, reason: "bye" } }))),
    ["close:1001"],
  );

  const bad = device.command("taskEvent", { taskId, event: "bogus", data: {} });
  assert.equal(bad.ok, false);
  assert.equal(bad.error?.code, "BRIDGE_INVALID_MESSAGE");
});

test("an auto app follows the host theme", () => {
  const files = fixture();  const app = JSON.parse(files["app.json"] as string) as Record<string, unknown>;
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
    [`${ABOUT}.js`]: `Page({ back() { wx.navigateBack(); }, hideHome() { wx.hideHomeButton({}); } });`,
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
  home: boolean;
  homeRoute: string;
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
    home: false,
    homeRoute: "",
  });

  const moved = must(device.command("event", tap("openAbout")));
  assert.deepEqual(chromeOf(moved), {
    visible: true,
    title: "About",
    backgroundColor: "#fafafa",
    frontColor: "#000000",
    loading: false,
    back: true,
    home: true,
    homeRoute: INDEX,
  });

  const back = must(device.command("event", tap("back")));
  assert.deepEqual(chromeOf(back), {
    visible: true,
    title: "App",
    backgroundColor: "#101010",
    frontColor: "#ffffff",
    loading: false,
    back: false,
    home: false,
    homeRoute: "",
  });
});

test("wx.hideHomeButton hides the return-home affordance and a home tap reLaunches", () => {
  const device = chromeDevice();
  must(device.command("open", {}));
  const moved = must(device.command("event", tap("openAbout")));
  assert.equal(chromeOf(moved)?.home, true);
  assert.equal(chromeOf(moved)?.homeRoute, INDEX);

  // The page hides it for itself; the entry page never offers one.
  const hidden = must(device.command("event", tap("hideHome")));
  assert.equal(chromeOf(hidden)?.home, false);
  assert.equal(chromeOf(hidden)?.homeRoute, "");

  // Leaving the page drops the flag, so the next visit offers home again.
  must(device.command("event", tap("back")));
  const again = must(device.command("event", tap("openAbout")));
  assert.equal(chromeOf(again)?.home, true);

  // The affordance uses the normal navigator channel: a reLaunch to the entry
  // route lands on the entry page and clears the affordance.
  const home = must(
    device.command(
      "event",
      navigatorEvent({ requestId: "n2", url: INDEX, openType: "reLaunch", delta: 1, target: "self" }),
    ),
  );
  assert.equal(chromeOf(home)?.title, "App");
  assert.equal(chromeOf(home)?.home, false);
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
    home: false,
    homeRoute: "",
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

const TAB_ME = "pages/me/me";

/** Two tab pages, one ordinary page, and handlers for every tab-bar API. */
function tabBarFixture(tabBar: Record<string, unknown> = {}): Record<string, string> {
  const routes = [INDEX, ABOUT, TAB_ME];
  const pageScript = `Page({
    data: { tap: "none" },
    onTabItemTap(detail) { this.setData({ tap: detail.index + ":" + detail.pagePath + ":" + detail.text }); },
    hide() { wx.hideTabBar(); },
    show() { wx.showTabBar(); },
    paint() { wx.setTabBarStyle({ color: "#111111", selectedColor: "#222222", backgroundColor: "#333333", borderStyle: "white" }); },
    item() { wx.setTabBarItem({ index: 1, text: "Profile", iconPath: "assets/profile.png" }); },
    badge() { wx.setTabBarBadge({ index: 1, text: "9" }); },
    removeBadge() { wx.removeTabBarBadge({ index: 1 }); },
    redDot() { wx.showTabBarRedDot({ index: 1 }); },
    hideRedDot() { wx.hideTabBarRedDot({ index: 1 }); },
    background() { wx.setBackgroundColor({ backgroundColor: "#101010", backgroundColorTop: "#202020", backgroundColorBottom: "#303030" }); },
    backgroundStyle() { wx.setBackgroundTextStyle({ textStyle: "light" }); },
    openAbout() { wx.navigateTo({ url: "/${ABOUT}" }); },
  });`;
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({
      pages: routes,
      qxColorScheme: "light",
      tabBar: {
        color: "#7a7e83",
        selectedColor: "#3cc51f",
        backgroundColor: "#ffffff",
        borderStyle: "black",
        position: "bottom",
        list: [
          { pagePath: INDEX, text: "Home", iconPath: "assets/home.png", selectedIconPath: "assets/home-active.png" },
          { pagePath: TAB_ME, text: "Me", iconPath: "assets/me.png" },
        ],
        ...tabBar,
      },
    }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: "<view><text>{{tap}}</text></view>",
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: pageScript,
    [`${ABOUT}.json`]: "{}",
    [`${ABOUT}.wxml`]: "<view><text>about</text></view>",
    [`${ABOUT}.wxss`]: "",
    [`${ABOUT}.js`]: "Page({});",
    [`${TAB_ME}.json`]: "{}",
    [`${TAB_ME}.wxml`]: "<view><text>{{tap}}</text></view>",
    [`${TAB_ME}.wxss`]: "",
    [`${TAB_ME}.js`]: pageScript,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`tab bar fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

interface ChromeTabItem {
  pagePath: string;
  text: string;
  iconPath: string;
  selectedIconPath: string;
  badge: string | null;
  redDot: boolean;
}

interface ChromeTabBar {
  visible: boolean;
  selected: number;
  color: string;
  selectedColor: string;
  backgroundColor: string;
  borderStyle: "black" | "white";
  position: "bottom" | "top";
  items: ChromeTabItem[];
}

function chromeTabOf(envelope: DeviceEnvelope): ChromeTabBar | null {
  const message = envelope.messages.filter((entry) => entry.kind === "view.chrome").at(-1);
  assert.ok(message, `expected a view.chrome message, got ${envelope.messages.map((entry) => entry.kind).join(",")}`);
  return (message.payload as { tabBar?: ChromeTabBar | null }).tabBar ?? null;
}

interface ChromeBackground {
  color: string;
  top: string | null;
  bottom: string | null;
  textStyle: "dark" | "light";
}

function chromeBackgroundOf(envelope: DeviceEnvelope): ChromeBackground | null {
  const message = envelope.messages.filter((entry) => entry.kind === "view.chrome").at(-1);
  assert.ok(message, `expected a view.chrome message, got ${envelope.messages.map((entry) => entry.kind).join(",")}`);
  return (message.payload as { background?: ChromeBackground | null }).background ?? null;
}

function tabDevice(tabBar: Record<string, unknown> = {}): DeviceHost {
  return createDeviceHost(config({ files: tabBarFixture(tabBar) }));
}

function tabEvent(index: number): Record<string, unknown> {
  return { handler: "__qchatTabBar", type: "tab", detail: { index }, dataset: {}, catch: false };
}

test("the WebView receives the tab bar only on declared tab pages", () => {
  const device = tabDevice();
  const opened = must(device.command("open", {}));
  const home = chromeTabOf(opened);
  assert.deepEqual(home, {
    visible: true,
    selected: 0,
    color: "#7a7e83",
    selectedColor: "#3cc51f",
    backgroundColor: "#ffffff",
    borderStyle: "black",
    position: "bottom",
    items: [
      {
        pagePath: INDEX,
        text: "Home",
        iconPath: "assets/home.png",
        selectedIconPath: "assets/home-active.png",
        badge: null,
        redDot: false,
      },
      { pagePath: TAB_ME, text: "Me", iconPath: "assets/me.png", selectedIconPath: "", badge: null, redDot: false },
    ],
  });

  // An ordinary page has no tab bar, even though the app declares one.
  const about = must(device.command("event", tap("openAbout")));
  assert.equal(chromeTabOf(about), null);

  // switchTab back to the other declared tab selects it.
  const switched = must(device.command("event", tabEvent(1)));
  assert.equal(chromeTabOf(switched)?.selected, 1);
  assert.ok(JSON.stringify(switched).includes("1:pages/me/me:Me"));
});

test("wx.showTabBar, hideTabBar and setTabBarStyle change the WebView tab bar", () => {
  const device = tabDevice();
  must(device.command("open", {}));

  const hidden = must(device.command("event", tap("hide")));
  assert.equal(chromeTabOf(hidden)?.visible, false);
  const shown = must(device.command("event", tap("show")));
  assert.equal(chromeTabOf(shown)?.visible, true);

  const painted = must(device.command("event", tap("paint")));
  const style = chromeTabOf(painted);
  assert.equal(style?.color, "#111111");
  assert.equal(style?.selectedColor, "#222222");
  assert.equal(style?.backgroundColor, "#333333");
  assert.equal(style?.borderStyle, "white");
});

test("wx.setTabBarItem, badge and red dot update one tab item", () => {
  const device = tabDevice();
  must(device.command("open", {}));

  const renamed = must(device.command("event", tap("item")));
  assert.equal(chromeTabOf(renamed)?.items[1]?.text, "Profile");
  assert.equal(chromeTabOf(renamed)?.items[1]?.iconPath, "assets/profile.png");

  const badged = must(device.command("event", tap("badge")));
  assert.equal(chromeTabOf(badged)?.items[1]?.badge, "9");
  assert.equal(chromeTabOf(badged)?.items[1]?.redDot, false);

  // The red dot and the badge are mutually exclusive, in both directions.
  const dotted = must(device.command("event", tap("redDot")));
  assert.equal(chromeTabOf(dotted)?.items[1]?.badge, null);
  assert.equal(chromeTabOf(dotted)?.items[1]?.redDot, true);

  const cleared = must(device.command("event", tap("hideRedDot")));
  assert.equal(chromeTabOf(cleared)?.items[1]?.redDot, false);
});

test("a tab tap switches through the engine and fires onTabItemTap with the item", () => {
  const device = tabDevice();
  must(device.command("open", {}));

  // Tapping the already-open tab does not switch, but still fires the lifecycle.
  const same = must(device.command("event", tabEvent(0)));
  assert.equal(same.messages.some((entry) => entry.kind === "view.chrome"), false);
  assert.ok(JSON.stringify(same).includes("0:pages/index/index:Home"));

  const switched = must(device.command("event", tabEvent(1)));
  assert.equal(chromeTabOf(switched)?.selected, 1);
  assert.ok(JSON.stringify(switched).includes("1:pages/me/me:Me"));

  // The tab item's configured text reaches the handler, not the page route.
  const updated = must(device.command("event", tap("item")));
  assert.equal(chromeTabOf(updated)?.items[1]?.text, "Profile");
  const back = must(device.command("event", tabEvent(0)));
  assert.ok(JSON.stringify(back).includes("0:pages/index/index:Home"));
  const again = must(device.command("event", tabEvent(1)));
  assert.ok(JSON.stringify(again).includes("1:pages/me/me:Profile"));
});

test("an out-of-range tab tap is refused", () => {
  const device = tabDevice();
  must(device.command("open", {}));
  const refused = device.command("event", tabEvent(7));
  assert.equal(refused.ok, false);
  assert.equal(refused.error?.code, "BRIDGE_INVALID_MESSAGE");
});

test("custom: true means the app component owns the tab bar", () => {
  const device = tabDevice({ custom: true });
  const opened = must(device.command("open", {}));
  assert.equal(chromeTabOf(opened), null);

  // There is no host tab bar to control, so the API is refused, not faked.
  const hidden = device.command("event", tap("hide"));
  assert.equal(hidden.ok, true, "a refused API is the page's fail callback, not a host crash");
  assert.equal(hidden.messages.some((entry) => entry.kind === "view.chrome"), false);

  const tapped = device.command("event", tabEvent(0));
  assert.equal(tapped.ok, false);
  assert.equal(tapped.error?.code, "NAVIGATION_NO_TAB_BAR");
});

test("a top tab bar keeps its position in the snapshot", () => {
  const device = tabDevice({ position: "top" });
  const opened = must(device.command("open", {}));
  assert.equal(chromeTabOf(opened)?.position, "top");
});

test("the page background starts from config and wx.setBackground* updates it", () => {
  const device = tabDevice();
  const opened = must(device.command("open", {}));
  assert.deepEqual(chromeBackgroundOf(opened), {
    color: "#ffffff",
    top: null,
    bottom: null,
    textStyle: "dark",
  });

  const painted = must(device.command("event", tap("background")));
  assert.deepEqual(chromeBackgroundOf(painted), {
    color: "#101010",
    top: "#202020",
    bottom: "#303030",
    textStyle: "dark",
  });

  const styled = must(device.command("event", tap("backgroundStyle")));
  assert.deepEqual(chromeBackgroundOf(styled), {
    color: "#101010",
    top: "#202020",
    bottom: "#303030",
    textStyle: "light",
  });
});

test("a page-meta that re-declares the background becomes the newer writer", () => {
  const device = tabDevice();
  must(device.command("open", {}));
  must(device.command("event", tap("background")));

  // The page declares its own background; the earlier wx values no longer apply.
  const meta = must(
    device.command("event", {
      handler: "__qchatPageMeta",
      type: "page-meta",
      detail: { token: "m1", meta: { backgroundColor: "#123456", backgroundTextStyle: "dark" } },
      dataset: {},
      catch: false,
    }),
  );
  assert.equal(chromeBackgroundOf(meta)?.color, "#123456");
  assert.equal(chromeBackgroundOf(meta)?.textStyle, "dark");

  // A later wx.setBackgroundColor is again the newest writer.
  const painted = must(device.command("event", tap("background")));
  assert.equal(chromeBackgroundOf(painted)?.color, "#101010");
});

interface ChromePullDown {
  enabled: boolean;
  backgroundColor: string;
  textStyle: "dark" | "light";
}

function chromePullDownOf(envelope: DeviceEnvelope): ChromePullDown {
  const message = envelope.messages.filter((entry) => entry.kind === "view.chrome").at(-1);
  assert.ok(message, `expected a view.chrome message, got ${envelope.messages.map((entry) => entry.kind).join(",")}`);
  const pullDown = (message.payload as { pullDown?: ChromePullDown | null }).pullDown;
  assert.ok(pullDown, "expected a pull-down configuration");
  return pullDown;
}

/** One page that enables pull-down refresh and one that does not. */
function pullDownFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX, ABOUT], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: JSON.stringify({
      enablePullDownRefresh: true,
      backgroundColor: "#eeeeee",
      backgroundTextStyle: "dark",
    }),
    [`${INDEX}.wxml`]: '<view><text class="pulls">{{pulls}}</text></view>',
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { pulls: 0 },
      onPullDownRefresh() { this.setData({ pulls: this.data.pulls + 1 }); },
      background() { wx.setBackgroundColor({ backgroundColor: "#101010" }); },
      backgroundStyle() { wx.setBackgroundTextStyle({ textStyle: "light" }); },
      start() { wx.startPullDownRefresh(); },
      openAbout() { wx.navigateTo({ url: "/${ABOUT}" }); },
    });`,
    [`${ABOUT}.json`]: "{}",
    [`${ABOUT}.wxml`]: "<view><text>about</text></view>",
    [`${ABOUT}.wxss`]: "",
    [`${ABOUT}.js`]: "Page({});",
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`pull-down fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

test("only a page with enablePullDownRefresh offers the pull-down gesture", () => {
  const device = createDeviceHost(config({ files: pullDownFixture() }));
  const opened = must(device.command("open", {}));
  assert.deepEqual(chromePullDownOf(opened), {
    enabled: true,
    backgroundColor: "#eeeeee",
    textStyle: "dark",
  });

  // The page background is the indicator background, so wx.setBackground* moves both.
  const painted = must(device.command("event", tap("background")));
  assert.deepEqual(chromePullDownOf(painted), {
    enabled: true,
    backgroundColor: "#101010",
    textStyle: "dark",
  });
  const styled = must(device.command("event", tap("backgroundStyle")));
  assert.equal(chromePullDownOf(styled).textStyle, "light");

  // A page without the switch still gets a snapshot, but the gesture is off.
  const about = must(device.command("event", tap("openAbout")));
  assert.deepEqual(chromePullDownOf(about), {
    enabled: false,
    backgroundColor: "#ffffff",
    textStyle: "dark",
  });
});

test("wx.startPullDownRefresh reaches the page handler and the WebView", () => {
  const device = createDeviceHost(config({ files: pullDownFixture() }));
  must(device.command("open", {}));

  const started = must(device.command("event", tap("start")));
  assert.ok(
    started.messages.some(
      (entry) =>
        entry.kind === "view.command" &&
        (entry.payload as { command?: string }).command === "startPullDownRefresh",
    ),
  );
});


const ALERT_START = "pages/start/start";
const ALERT_NEXT = "pages/next/next";

/** Two pages; the second page asks before it is left. */
function alertFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [ALERT_START, ALERT_NEXT], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${ALERT_START}.json`]: "{}",
    [`${ALERT_START}.wxml`]: `<view class="start">
  <text class="title">Start</text>
  <button class="next" bindtap="onNext">Next</button>
</view>`,
    [`${ALERT_START}.wxss`]: "",
    [`${ALERT_START}.js`]: `Page({ onNext() { wx.navigateTo({ url: "/${ALERT_NEXT}" }); } });`,
    [`${ALERT_NEXT}.json`]: "{}",
    [`${ALERT_NEXT}.wxml`]: `<view class="next">
  <text class="title">Next</text>
  <text class="note">{{note}}</text>
  <button class="enable" bindtap="onEnable">Enable</button>
  <button class="disable" bindtap="onDisable">Disable</button>
  <button class="back" bindtap="onBack">Back</button>
  <button class="redirect" bindtap="onRedirect">Redirect</button>
</view>`,
    [`${ALERT_NEXT}.wxss`]: "",
    [`${ALERT_NEXT}.js`]: `Page({
      data: { note: "" },
      onEnable() {
        wx.enableAlertBeforeUnload({
          message: "Leave this page?",
          success: () => this.setData({ note: "enabled" }),
          fail: (error) => this.setData({ note: "enable:" + error.code }),
        });
      },
      onDisable() {
        wx.disableAlertBeforeUnload({
          success: () => this.setData({ note: "disabled" }),
          fail: (error) => this.setData({ note: "disable:" + error.code }),
        });
      },
      onBack() {
        wx.navigateBack({
          success: () => this.setData({ note: "back:ok" }),
          fail: (error) => this.setData({ note: "back:" + error.code }),
        });
      },
      onRedirect() {
        wx.redirectTo({
          url: "/${ALERT_START}",
          success: () => this.setData({ note: "redirect:ok" }),
        });
      },
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`alert fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  delete sources[`${ALERT_START}.wsx`];
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

/** The overlay command an envelope pushed, or null. */
function overlayCommandOf(envelope: DeviceEnvelope): { commandId: string; command: string; params: Record<string, unknown> } | null {
  const message = envelope.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "overlay",
  );
  return message ? (message.payload as { commandId: string; command: string; params: Record<string, unknown> }) : null;
}

/** The text of the last whole tree an envelope rendered. */
function lastTreeTexts(envelope: DeviceEnvelope): string[] {
  let found: string[] = [];
  for (const message of envelope.messages) {
    if (message.kind !== "view.render") continue;
    const tree = (message.payload as { update: { tree?: RenderNode } }).update.tree;
    if (tree) found = texts(tree);
  }
  assert.ok(found.length > 0, "expected a whole tree");
  return found;
}

test("wx.enableAlertBeforeUnload asks before a back and never before a forward navigation", async () => {
  const device = createDeviceHost(config({ files: alertFixture(), route: ALERT_START }));
  must(device.command("boot"));
  must(device.command("open", { route: ALERT_START, pageId: "p1" }));

  const opened = must(device.command("event", tap("onNext")));
  assert.ok(lastTreeTexts(opened).includes("Next"));

  // The page enables the confirm; the API itself answers immediately.
  const enabled = must(device.command("event", tap("onEnable")));
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["enabled"]);

  // A back from that page hands the question to the WebView modal, with the
  // page's own message, and nothing moves until it answers.
  const back = must(device.command("event", tap("onBack")));
  const ask = overlayCommandOf(back);
  assert.ok(ask, "expected the confirm dialog");
  assert.equal(ask.command, "showModal");
  assert.deepEqual(ask.params, {
    title: "",
    content: "Leave this page?",
    showCancel: true,
    confirmText: "OK",
    cancelText: "Cancel",
  });
  // Nothing else happens until the user decides: only the dialog was pushed.
  assert.deepEqual(
    back.messages.map((entry) => entry.kind),
    ["view.command"],
  );

  // Cancelling keeps the page and fails the pending page call honestly.
  must(device.command("event", commandReply(ask.commandId, { ok: true, result: { confirm: false, cancel: true } })));
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["back:API_CANCELLED"]);

  // Confirming runs the same back the nav-bar arrow would run.
  const second = must(device.command("event", tap("onBack")));
  const secondAsk = overlayCommandOf(second);
  assert.ok(secondAsk);
  const confirmed = must(
    device.command("event", commandReply(secondAsk.commandId, { ok: true, result: { confirm: true, cancel: false } })),
  );
  assert.ok(lastTreeTexts(confirmed).includes("Start"));

  // Forward navigation never asks: a redirect leaves the guarded page at once.
  must(device.command("event", tap("onNext")));
  must(device.command("event", tap("onEnable")));
  await settle();
  const redirected = must(device.command("event", tap("onRedirect")));
  assert.equal(overlayCommandOf(redirected), null);
  assert.ok(lastTreeTexts(redirected).includes("Start"));

  // The message belongs to the page that set it, so the new page has none, and
  // disabling on the page that owns it removes the question again.
  must(device.command("event", tap("onNext")));
  const noAsk = must(device.command("event", tap("onBack")));
  assert.equal(overlayCommandOf(noAsk), null);
  assert.ok(lastTreeTexts(noAsk).includes("Start"));
  must(device.command("event", tap("onNext")));
  must(device.command("event", tap("onEnable")));
  must(device.command("event", tap("onDisable")));
  await settle();
  const disabledBack = must(device.command("event", tap("onBack")));
  assert.equal(overlayCommandOf(disabledBack), null);
  assert.ok(lastTreeTexts(disabledBack).includes("Start"));
});

test("the nav-bar back asks the same question and acknowledges the real result", async () => {
  const device = createDeviceHost(config({ files: alertFixture(), route: ALERT_START }));
  must(device.command("boot"));
  must(device.command("open", { route: ALERT_START, pageId: "p1" }));
  must(device.command("event", tap("onNext")));
  must(device.command("event", tap("onEnable")));
  await settle();

  const asked = must(
    device.command("event", navigatorEvent({ requestId: "n1", url: "", openType: "navigateBack", delta: 1, target: "self" })),
  );
  const ask = overlayCommandOf(asked);
  assert.ok(ask, "expected the confirm dialog");
  // No answer yet: the arrow stays pending until the user decides.
  assert.equal(
    asked.messages.some((entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "navigator"),
    false,
  );

  const answered = must(
    device.command("event", commandReply(ask.commandId, { ok: true, result: { confirm: true, cancel: false } })),
  );
  const ack = answered.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "navigator",
  );
  assert.ok(ack, "expected the navigator acknowledgement");
  assert.deepEqual((ack.payload as NavigatorAck).params, { ok: true });
  assert.ok(lastTreeTexts(answered).includes("Start"));
});

/** A page that loads a font through the WebView and records the real result. */
function fontFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text>{{note}}</text><button bindtap="onLoad">Load</button><button bindtap="onBadScope">Scope</button><button bindtap="onBadDesc">Desc</button></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "" },
      onLoad() {
        wx.loadFontFace({
          family: "MyFont",
          source: "url(https://example.test/my.woff2)",
          desc: { style: "normal", weight: "700" },
          global: false,
          scopes: ["webview"],
          success: () => this.setData({ note: "font:ok" }),
          fail: (error) => this.setData({ note: "font:" + error.code }),
        });
      },
      onBadScope() {
        wx.loadFontFace({
          family: "MyFont",
          source: "url(https://example.test/my.woff2)",
          scopes: ["native"],
          fail: (error) => this.setData({ note: "scope:" + error.code }),
        });
      },
      onBadDesc() {
        wx.loadFontFace({
          family: "MyFont",
          source: "url(https://example.test/my.woff2)",
          desc: { style: 5 },
          fail: (error) => this.setData({ note: "desc:" + error.code }),
        });
      },
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`font fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  delete sources[`${INDEX}.wsx`];
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

test("wx.loadFontFace waits for the WebView font and only accepts the webview scope", async () => {
  const device = createDeviceHost(config({ files: fontFixture() }));
  must(device.command("open", {}));

  // The page call stays pending while the WebView loads the file.
  const loading = must(device.command("event", tap("onLoad")));
  const command = loading.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "font",
  );
  assert.ok(command, "expected a font view.command");
  const payload = command.payload as OverlayCommand;
  assert.equal(payload.target, "");
  assert.equal(payload.command, "loadFontFace");
  assert.deepEqual(payload.params, {
    family: "MyFont",
    source: "url(https://example.test/my.woff2)",
    desc: { style: "normal", weight: "700" },
  });
  assert.equal(loading.messages.some((entry) => entry.kind === "view.render"), false);

  // The WebView answers after the file loaded; the same page call settles.
  must(device.command("event", commandReply(payload.commandId, { ok: true, result: {} })));
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["font:ok"]);

  // A font the WebView cannot load fails the page call honestly.
  const second = must(device.command("event", tap("onLoad")));
  const secondCommand = second.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "font",
  );
  assert.ok(secondCommand);
  must(
    device.command(
      "event",
      commandReply((secondCommand.payload as OverlayCommand).commandId, {
        ok: false,
        error: { code: "API_FAILED", message: "The font failed to load." },
      }),
    ),
  );
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["font:API_FAILED"]);

  // Only the webview scope exists here; native would need WeChat's font cache.
  const badScope = must(device.command("event", tap("onBadScope")));
  assert.equal(
    badScope.messages.some((entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "font"),
    false,
  );
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["scope:API_UNSUPPORTED"]);

  // A non-string descriptor is refused before it reaches the WebView.
  const badDesc = must(device.command("event", tap("onBadDesc")));
  assert.equal(
    badDesc.messages.some((entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "font"),
    false,
  );
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["desc:API_INVALID_ARGUMENT"]);
});

/** A page that preloads assets through the WebView and records the real result. */
function preloadAssetsFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text>{{note}}</text><button bindtap="onPreload">Preload</button><button bindtap="onBadType">Bad</button><button bindtap="onMissingData">Missing</button></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "" },
      onPreload() {
        wx.preloadAssets({
          data: [
            { type: "image", src: "/assets/logo.png" },
            { type: "font", src: "/assets/my.woff2" },
          ],
          success: () => this.setData({ note: "preload:ok" }),
          fail: (error) => this.setData({ note: "preload:" + error.code }),
        });
      },
      onBadType() {
        wx.preloadAssets({
          data: [{ type: "video", src: "/assets/clip.mp4" }],
          fail: (error) => this.setData({ note: "bad:" + error.code }),
        });
      },
      onMissingData() {
        try {
          wx.preloadAssets({});
        } catch (error) {
          this.setData({ note: "missing:" + error.code });
        }
      },
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`preload assets fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

test("wx.preloadAssets asks the WebView to fetch each asset and reports the real result", async () => {
  const device = createDeviceHost(config({ files: preloadAssetsFixture() }));
  must(device.command("open", {}));

  // The page call stays pending while the WebView preloads the files.
  const loading = must(device.command("event", tap("onPreload")));
  const command = loading.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "system",
  );
  assert.ok(command, "expected a system view.command");
  const payload = command.payload as OverlayCommand;
  assert.equal(payload.target, "");
  assert.equal(payload.command, "preloadAssets");
  assert.deepEqual(payload.params, {
    data: [
      { type: "image", src: "/assets/logo.png" },
      { type: "font", src: "/assets/my.woff2" },
    ],
  });
  assert.equal(loading.messages.some((entry) => entry.kind === "view.render"), false);

  must(device.command("event", commandReply(payload.commandId, { ok: true, result: {} })));
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["preload:ok"]);

  // An asset the WebView cannot fetch fails the page call honestly.
  const second = must(device.command("event", tap("onPreload")));
  const secondCommand = second.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "system",
  );
  assert.ok(secondCommand);
  must(
    device.command(
      "event",
      commandReply((secondCommand.payload as OverlayCommand).commandId, {
        ok: false,
        error: { code: "API_FAILED", message: "The image /assets/logo.png failed to preload." },
      }),
    ),
  );
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["preload:API_FAILED"]);

  // An unknown asset type is refused before it reaches the WebView.
  const bad = must(device.command("event", tap("onBadType")));
  assert.equal(
    bad.messages.some((entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "system"),
    false,
  );
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["bad:API_INVALID_ARGUMENT"]);

  // A missing list is refused by the SDK itself; no request leaves the page.
  const missing = must(device.command("event", tap("onMissingData")));
  assert.equal(
    missing.messages.some((entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "system"),
    false,
  );
  await settle();
  assert.deepEqual(
    [...patchedText(missing), ...patchedText(must(device.command("timers", { now: Date.now() })))],
    ["missing:API_INVALID_ARGUMENT"],
  );
});

/** A page that asks the WebView for random bytes and the missing key service. */
function cryptoFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text>{{note}}</text><button bindtap="onRandom">Random</button><button bindtap="onBadLength">Bad</button><button bindtap="onKey">Key</button></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "" },
      onRandom() {
        wx.getUserCryptoManager().getRandomValues({
          length: 6,
          success: (res) => this.setData({ note: "random:" + wx.arrayBufferToBase64(res.randomValues) }),
          fail: (error) => this.setData({ note: "random:" + error.code }),
        });
      },
      onBadLength() {
        try {
          wx.getUserCryptoManager().getRandomValues({ length: 0 });
        } catch (error) {
          this.setData({ note: "bad:" + error.code });
        }
      },
      onKey() {
        wx.getUserCryptoManager().getLatestUserKey({
          success: () => this.setData({ note: "key:ok" }),
          fail: (error) => this.setData({ note: "key:" + error.code }),
        });
      },
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`crypto fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

test("UserCryptoManager.getRandomValues asks the WebView and getLatestUserKey fails honestly", async () => {
  const device = createDeviceHost(config({ files: cryptoFixture() }));
  must(device.command("open", {}));

  // The page call stays pending while the WebView generates the bytes.
  const loading = must(device.command("event", tap("onRandom")));
  const command = loading.messages.find(
    (entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "system",
  );
  assert.ok(command, "expected a system view.command");
  const payload = command.payload as OverlayCommand;
  assert.equal(payload.target, "");
  assert.equal(payload.command, "randomValues");
  assert.deepEqual(payload.params, { length: 6 });
  assert.equal(loading.messages.some((entry) => entry.kind === "view.render"), false);

  must(device.command("event", commandReply(payload.commandId, { ok: true, result: { randomValues: "AQIDBAUG" } })));
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["random:AQIDBAUG"]);

  // A length the bridge cannot encode is refused before the WebView sees it.
  const bad = must(device.command("event", tap("onBadLength")));
  assert.equal(
    bad.messages.some((entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "system"),
    false,
  );
  await settle();
  assert.deepEqual(
    [...patchedText(bad), ...patchedText(must(device.command("timers", { now: Date.now() })))],
    ["bad:API_INVALID_ARGUMENT"],
  );

  // The user encryption key is WeChat's service, not a fake host value.
  const key = must(device.command("event", tap("onKey")));
  assert.equal(
    key.messages.some((entry) => entry.kind === "view.command" && (entry.payload as { tag?: string }).tag === "system"),
    false,
  );
  await settle();
  assert.deepEqual(
    [...patchedText(key), ...patchedText(must(device.command("timers", { now: Date.now() })))],
    ["key:API_UNSUPPORTED"],
  );
});

/** A page that can ask to exit from a tap and from onLoad. */
function exitFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text>{{note}}</text><button bindtap="onExit">Exit</button></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "" },
      onLoad() { this.ask("outside"); },
      onExit() { this.ask("tap"); },
      ask(kind) {
        wx.exitMiniProgram({
          success: () => this.setData({ note: kind + ":ok" }),
          fail: (error) => this.setData({ note: kind + ":" + error.code }),
        });
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`exit fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  delete sources[`${INDEX}.wsx`];
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

test("wx.exitMiniProgram is a host request only from a tap handler", async () => {
  const device = createDeviceHost(config({ files: exitFixture() }));
  const opened = must(device.command("open", {}));

  // onLoad is not a click: no request reaches the Dart host.
  assert.equal(opened.messages.some((entry) => entry.kind === "host.request"), false);
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["outside:API_FAILED"]);

  // A tap handler asks the host to close the screen and keeps the page call open.
  const asked = must(device.command("event", tap("onExit")));
  const request = asked.messages.find((entry) => entry.kind === "host.request");
  assert.ok(request, "expected a host.request for wx.exitMiniProgram");
  const payload = request.payload as { id: string; method: string; params: Record<string, unknown> };
  assert.equal(payload.method, "wx.exitMiniProgram");
  assert.match(payload.id, /^s[0-9]{1,9}$/);
  assert.deepEqual(payload.params, {});
  assert.equal(asked.messages.some((entry) => entry.kind === "view.render"), false);

  // The Dart host answers after the screen is gone; the page call settles once.
  must(device.command("respond", { id: payload.id, response: { ok: true, result: null } }));
  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), ["tap:ok"]);
});

/** A page that reads `this.exitState` on load and saves one before exit. */
function exitStateFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX, ABOUT], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text class="state">{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "none" },
      onLoad() {
        this.setData({
          note: this.exitState === undefined ? "state:none" : "state:" + this.exitState.draft,
        });
      },
      onSaveExitState() {
        return { data: { draft: this.data.note }, expireTimeStamp: Date.now() + 86400000 };
      }
    });`,
    [`${ABOUT}.json`]: "{}",
    [`${ABOUT}.wxml`]: `<view><text class="title">About</text></view>`,
    [`${ABOUT}.wxss`]: "",
    [`${ABOUT}.js`]: "Page({});",
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) {
    throw new Error(`exit state fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  }
  delete sources[`${INDEX}.wsx`];
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

test("onSaveExitState runs before destroy and restores on the same route", async () => {
  const device = createDeviceHost(config({ files: exitStateFixture() }));
  const opened = must(device.command("open", {}));
  assert.ok(texts(rendered(opened)).includes("state:none"));

  // The page's callback result reaches the Dart host with its expiry.
  const saved = must(device.command("saveExitState"));
  const message = saved.messages.find((entry) => entry.kind === "host.exitState");
  assert.ok(message, "expected a host.exitState message");
  const payload = message.payload as {
    route: string;
    state: { data: Record<string, unknown>; expireTimeStamp: number } | null;
  };
  assert.equal(payload.route, INDEX);
  assert.ok(payload.state, "expected saved state");
  assert.deepEqual(payload.state.data, { draft: "state:none" });
  assert.ok(payload.state.expireTimeStamp > Date.now());

  // The next launch with that state exposes it as `this.exitState`.
  const restored = createDeviceHost(
    config({
      files: exitStateFixture(),
      exitState: { route: INDEX, data: { draft: "hello" } },
    }),
  );
  assert.ok(texts(rendered(must(restored.command("open", {})))).includes("state:hello"));

  // State saved for another route is not handed to this page.
  const other = createDeviceHost(
    config({
      files: exitStateFixture(),
      exitState: { route: ABOUT, data: { draft: "wrong" } },
    }),
  );
  assert.ok(texts(rendered(must(other.command("open", {})))).includes("state:none"));
});

test("saveExitState clears the state when the page has no callback", () => {
  const device = createDeviceHost(config());
  must(device.command("open", {}));
  const saved = must(device.command("saveExitState"));
  const message = saved.messages.find((entry) => entry.kind === "host.exitState");
  assert.ok(message, "expected a host.exitState message");
  const payload = message.payload as { route: string; state: unknown };
  assert.equal(payload.route, INDEX);
  assert.equal(payload.state, null);

  // A session that never booted has nothing to ask, and saves nothing.
  const fresh = createDeviceHost(config());
  const idle = must(fresh.command("saveExitState"));
  assert.equal(idle.messages.some((entry) => entry.kind === "host.exitState"), false);
});

test("saveExitState rejects an invalid callback result instead of guessing", () => {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text>{{note}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { note: "none" },
      onSaveExitState() { return { data: { note: "x" }, expireTimeStamp: "later" }; }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) throw new Error("invalid exit state fixture did not compile");
  delete sources[`${INDEX}.wsx`];
  const device = createDeviceHost(
    config({ files: { ...sources, "build/view.json": JSON.stringify(built.value.bundle) } }),
  );
  must(device.command("open", {}));
  const saved = device.command("saveExitState");
  assert.equal(saved.ok, false);
  assert.equal(saved.error?.code, "API_INVALID_ARGUMENT");
  assert.equal(saved.messages.some((entry) => entry.kind === "host.exitState"), false);
});

test("console.* reports each line to the host and indents groups", () => {
  const files = {
    ...fixture(),
    "app.js": `App({
      onLaunch() {
        console.debug("d");
        console.info("i");
        console.log("l");
        console.warn("w");
        console.error("e");
        console.group("group");
        console.log("nested");
        console.groupEnd();
        console.log("after");
        console.group();
        console.groupEnd();
      }
    });`,
  };
  const opened = must(createDeviceHost(config({ files })).command("open", {}));
  const lines = opened.messages
    .filter((entry) => entry.kind === "console")
    .map((entry) => entry.payload as { level: string; message: string });

  assert.deepEqual(
    lines.map((line) => line.level),
    ["log", "log", "log", "warn", "error", "log", "log", "log"],
  );
  // `group` prints its label; later lines are indented, and a group with no
  // label prints nothing. `groupEnd` restores the previous depth.
  assert.deepEqual(
    lines.map((line) => line.message),
    ["d", "i", "l", "w", "e", "group", "  nested", "after"],
  );
});

test("wx.getRealtimeLogManager forwards tagged lines with page and filters", () => {
  const files = {
    ...fixture(),
    "app.js": `App({
      onLaunch() {
        var manager = wx.getRealtimeLogManager();
        manager.info("start", { step: 1 });
        manager.in({ route: "pages/index/index" });
        manager.setFilterMsg("boot");
        manager.addFilterMsg("auth");
        manager.tag("net").warn("status", 500);
      }
    });`,
  };
  const opened = must(createDeviceHost(config({ files })).command("open", {}));
  const lines = opened.messages
    .filter((entry) => entry.kind === "realtimeLog")
    .map((entry) => entry.payload as {
      level: string;
      message: string;
      tag: string | null;
      page: string | null;
      filterMsg: string[];
    });

  assert.deepEqual(lines, [
    {
      level: "info",
      message: 'start {"step":1}',
      tag: null,
      page: "",
      filterMsg: [],
    },
    {
      level: "warn",
      message: "status=500",
      tag: "net",
      page: "pages/index/index",
      filterMsg: ["boot", "auth"],
    },
  ]);
});

/** A page that keeps one idle callback and cancels a second one. */
function idleFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text class="idle">{{idle}}</text></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { idle: "waiting" },
      onLoad() {
        var self = this;
        wx.requestIdleCallback(function (deadline) {
          self.setData({
            idle: "ran:" + (deadline.didTimeout ? "timeout" : "idle") + ":" +
              (deadline.timeRemaining() >= 0 ? "deadline" : "bad"),
          });
        });
        var dropped = wx.requestIdleCallback(function () {
          self.setData({ idle: "cancelled" });
        });
        wx.cancelIdleCallback(dropped);
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) throw new Error(`idle fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  delete sources[`${INDEX}.wsx`];
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

test("wx.requestIdleCallback runs the kept callback and cancelIdleCallback drops the other", async () => {
  const device = createDeviceHost(config({ files: idleFixture() }));
  const opened = must(device.command("open", {}));
  assert.ok(texts(rendered(opened)).includes("waiting"));

  await settle();
  assert.deepEqual(patchedText(must(device.command("timers", { now: Date.now() }))), [
    "ran:idle:deadline",
  ]);
});

/** A page that lists its performance buffer when tapped. */
function performanceFixture(): Record<string, string> {
  const sources: Record<string, string> = {
    "app.json": JSON.stringify({ pages: [INDEX], qxColorScheme: "light" }),
    "app.js": "App({});",
    [`${INDEX}.json`]: "{}",
    [`${INDEX}.wxml`]: `<view><text class="perf">{{perf}}</text><button class="read" bindtap="onRead">Read</button></view>`,
    [`${INDEX}.wxss`]: "",
    [`${INDEX}.js`]: `Page({
      data: { perf: "" },
      onRead() {
        var entries = wx.getPerformance().getEntries();
        var labels = [];
        for (var index = 0; index < entries.length; index += 1) {
          labels.push(entries[index].entryType + ":" + entries[index].name);
        }
        this.setData({ perf: labels.join(",") });
      }
    });`,
  };
  const built = buildViewBundle((path) => sources[path] ?? null);
  if (!built.ok) throw new Error(`performance fixture did not compile: ${JSON.stringify(built.diagnostics)}`);
  delete sources[`${INDEX}.wsx`];
  return { ...sources, "build/view.json": JSON.stringify(built.value.bundle) };
}

test("wx.getPerformance keeps the real script, launch and render entries", async () => {
  const device = createDeviceHost(config({ files: performanceFixture() }));
  must(device.command("open", {}));
  await settle();
  must(device.command("timers", { now: Date.now() }));

  const read = must(device.command("event", tap("onRead")));
  assert.deepEqual(patchedText(read), [
    "script:evaluateScript,script:evaluateScript,navigation:appLaunch,render:firstRender",
  ]);
});
