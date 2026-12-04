import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createNodeEngine, SDK_SOURCE } from "../src/index.js";

interface SdkMessage {
  kind: string;
  payload: Record<string, unknown>;
}

interface Harness {
  engine: ReturnType<typeof createNodeEngine>;
  messages: SdkMessage[];
  logs: Array<{ level: string; values: unknown[] }>;
  store: Map<string, string>;
  fileSystem: Record<string, unknown>;
  fsOps: Array<Record<string, unknown>>;
  host: Record<string, unknown>;
  evaluate(source: string): void;
  read<T>(expression: string): T;
  respond(id: string, response: Record<string, unknown>): void;
}

function createHarness(): Harness {
  const logs: Array<{ level: string; values: unknown[] }> = [];
  const engine = createNodeEngine({
    onConsole: (level, values) => logs.push({ level, values }),
  });
  const messages: SdkMessage[] = [];
  const store = new Map<string, string>();
  const fileSystem: Record<string, unknown> = {};
  const fsOps: Array<Record<string, unknown>> = [];
  const host: Record<string, unknown> = {
    currentRoute: "",
    maxPageStack: 3,
    tabPages: ["pages/tab/a", "pages/tab/b"],
    emit(json: string) {
      messages.push(JSON.parse(String(json)) as SdkMessage);
    },
    sync(method: string, paramsJson: string) {
      const params = JSON.parse(String(paramsJson)) as Record<string, unknown>;
      if (method === "wx.setStorageSync") {
        store.set(String(params.key), JSON.stringify(params.data));
        return JSON.stringify({ ok: true, result: {} });
      }
      if (method === "qchat.fs.load") {
        return JSON.stringify({ ok: true, result: fileSystem });
      }
      if (method === "qchat.fs.save") {
        const ops = Array.isArray(params.ops) ? params.ops : [];
        for (const raw of ops as Array<Record<string, unknown>>) {
          const path = typeof raw.path === "string" ? raw.path : "";
          if (!path.startsWith("/")) continue;
          if (raw.op === "remove") {
            for (const key of Object.keys(fileSystem)) {
              if (key === path || key.startsWith(`${path}/`)) delete fileSystem[key];
            }
          } else if (raw.op === "set" && raw.entry && typeof raw.entry === "object") {
            fileSystem[path] = raw.entry;
          }
          fsOps.push(raw);
        }
        return JSON.stringify({ ok: true, result: {} });
      }
      if (method === "wx.getStorageSync") {
        const raw = store.get(String(params.key));
        return JSON.stringify({ ok: true, result: raw === undefined ? "" : (JSON.parse(raw) as unknown) });
      }
      if (method === "wx.batchSetStorageSync") {
        const list = Array.isArray(params.kvList) ? params.kvList : [];
        for (const item of list as Array<{ key: string; value: unknown }>) {
          store.set(item.key, JSON.stringify(item.value));
        }
        return JSON.stringify({ ok: true, result: {} });
      }
      if (method === "wx.batchGetStorageSync") {
        const keys = Array.isArray(params.keyList) ? params.keyList : [];
        const values = (keys as string[]).map((key) => {
          const raw = store.get(key);
          return raw === undefined ? "" : (JSON.parse(raw) as unknown);
        });
        return JSON.stringify({ ok: true, result: values });
      }
      if (method === "wx.getSystemInfoSync") {
        return JSON.stringify({ ok: true, result: { theme: "dark", SDKVersion: "3.18.1", windowWidth: 390 } });
      }
      if (method === "wx.getDeviceInfo") {
        return JSON.stringify({ ok: true, result: { platform: "android", model: "Phone" } });
      }
      if (method === "wx.getAppBaseInfo") {
        return JSON.stringify({ ok: true, result: { SDKVersion: "3.18.1", language: "vi" } });
      }
      if (method === "wx.getStorageInfoSync") {
        return JSON.stringify({
          ok: true,
          result: { keys: Array.from(store.keys()), currentSize: 1, limitSize: 10240 },
        });
      }
      if (method === "wx.getBatteryInfoSync") {
        return JSON.stringify({ ok: true, result: { level: 55, isCharging: true } });
      }
      if (method === "wx.getWindowInfo") {
        return JSON.stringify({ ok: true, result: { windowWidth: 200, windowHeight: 200 } });
      }
      if (method === "wx.getAccountInfoSync") {
        return JSON.stringify({ ok: true, result: { miniProgram: { appId: "qchat.test" } } });
      }
      if (method === "wx.getAppAuthorizeSetting") {
        return JSON.stringify({ ok: true, result: { cameraAuthorized: "authorized" } });
      }
      if (method === "wx.getSystemSetting") {
        return JSON.stringify({ ok: true, result: { wifiEnabled: true } });
      }
      if (method === "wx.getMenuButtonBoundingClientRect") {
        return JSON.stringify({ ok: true, result: { width: 87, height: 32, top: 26, right: 368, bottom: 58, left: 281 } });
      }
      if (method === "wx.getEnv") {
        return JSON.stringify({ ok: true, result: { USER_DATA_PATH: "qchat://usr" } });
      }
      if (method === "wx.getSkylineInfoSync") {
        return JSON.stringify({ ok: true, result: { isSupported: false, version: "", reason: "WebView" } });
      }
      return JSON.stringify({ ok: false, error: { code: "API_UNSUPPORTED", message: "no" } });
    },
  };
  engine.defineGlobal("__qchatHost", host);
  const installed = engine.evaluate(SDK_SOURCE, "qchat-sdk.js");
  assert.equal(installed.ok, true, installed.error?.message);

  function evaluate(source: string): void {
    const result = engine.evaluate(source, "test.js");
    assert.equal(result.ok, true, result.error?.message);
  }

  return {
    engine,
    messages,
    logs,
    store,
    fileSystem,
    fsOps,
    host,
    evaluate,
    read<T>(expression: string): T {
      const result = engine.evaluate(expression, "read.js");
      assert.equal(result.ok, true, result.error?.message);
      return result.value as T;
    },
    respond(id, response) {
      const result = engine.call("__qchatResponse", [JSON.stringify({ id, ...response })]);
      assert.equal(result.ok, true, result.error?.message);
    },
  };
}

function definePage(h: Harness, route: string, body: string): void {
  h.host.currentRoute = route;
  h.evaluate(`Page(${body});`);
  h.host.currentRoute = "";
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Values from the engine belong to another realm; compare their data only. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

test("wx exists and the synchronous APIs answer inside the engine", () => {
  const h = createHarness();

  assert.equal(h.read<boolean>("typeof wx === 'object' && typeof wx.navigateTo === 'function'"), true);
  h.evaluate(`wx.setStorageSync("profile", { name: "Ada", n: 2 });`);
  assert.deepEqual(h.store.get("profile"), '{"name":"Ada","n":2}');
  assert.deepEqual(plain(h.read(`wx.getStorageSync("profile")`)), { name: "Ada", n: 2 });
  assert.equal(h.read(`wx.getStorageSync("missing")`), "");

  const info = h.read<Record<string, unknown>>("wx.getSystemInfoSync()");
  assert.equal(info.theme, "dark");
  assert.equal(info.SDKVersion, "3.18.1");
  assert.equal(info.windowWidth, 390);
});

test("wx.batchSetStorageSync and wx.batchGetStorageSync round-trip values", () => {
  const h = createHarness();

  h.evaluate(`wx.batchSetStorageSync([{ key: "a", value: 1 }, { key: "b", value: { x: true } }]);`);
  assert.equal(h.store.get("a"), "1");
  assert.equal(h.store.get("b"), '{"x":true}');
  assert.deepEqual(plain(h.read(`wx.batchGetStorageSync(["a", "missing", "b"])`)), [1, "", { x: true }]);

  h.evaluate(`
    globalThis.__badList = null;
    try { wx.batchSetStorageSync([{ key: "", value: 1 }]); } catch (error) { globalThis.__badList = error; }
    globalThis.__badKeys = null;
    try { wx.batchGetStorageSync(["ok", 2]); } catch (error) { globalThis.__badKeys = error; }
  `);
  assert.equal(plain(h.read<{ code: string }>(`globalThis.__badList`)).code, "API_INVALID_ARGUMENT");
  assert.equal(plain(h.read<{ code: string }>(`globalThis.__badKeys`)).code, "API_INVALID_ARGUMENT");
});

test("wx.batchSetStorage and wx.batchGetStorage settle through callbacks and Promise", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__saved = "pending";
    wx.batchSetStorage({
      kvList: [{ key: "k", value: 7 }],
      success: function () { globalThis.__saved = "ok"; },
    });
  `);
  const setRequest = h.messages.at(-1);
  assert.equal(setRequest?.payload.method, "wx.batchSetStorage");
  assert.deepEqual(setRequest?.payload.params, { kvList: [{ key: "k", value: 7 }] });
  h.respond(String(setRequest?.payload.id), { ok: true });
  await settle();
  assert.equal(h.read(`globalThis.__saved`), "ok");

  h.evaluate(`
    globalThis.__out = "pending";
    wx.batchGetStorage({ keyList: ["k"] }).then(function (result) {
      globalThis.__out = result;
    }, function (error) {
      globalThis.__out = { ok: false, error: error };
    });
  `);
  const getRequest = h.messages.at(-1);
  assert.equal(getRequest?.payload.method, "wx.batchGetStorage");
  assert.deepEqual(getRequest?.payload.params, { keyList: ["k"] });
  h.respond(String(getRequest?.payload.id), { ok: true, result: { data: [7] } });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__out`)), { data: [7] });
});

test("wx.navigateTo posts a typed request and resolves through success and Promise", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__out = "pending";
    globalThis.__success = null;
    wx.navigateTo({
      url: "/pages/about/about?x=1",
      success: function (result) { globalThis.__success = result; },
    }).then(function (result) { globalThis.__out = { ok: true, result: result }; }, function (error) {
      globalThis.__out = { ok: false, error: error };
    });
  `);

  const request = h.messages.at(-1);
  assert.equal(request?.kind, "bridge.request");
  assert.equal(request?.payload.method, "wx.navigateTo");
  assert.deepEqual(request?.payload.params, { url: "/pages/about/about?x=1" });

  h.respond(String(request?.payload.id), { ok: true, result: { errMsg: "wx.navigateTo:ok" } });
  await settle();

  assert.deepEqual(plain(h.read(`globalThis.__out`)), {
    ok: true,
    result: { errMsg: "wx.navigateTo:ok", eventChannel: {} },
  });
  assert.deepEqual(plain(h.read(`globalThis.__success`)), { errMsg: "wx.navigateTo:ok", eventChannel: {} });
  assert.equal(h.read(`typeof globalThis.__success.eventChannel.emit`), "function");
  assert.equal(h.read(`typeof globalThis.__success.eventChannel.on`), "function");
});

test("wx.navigateTo rejects the Promise and calls fail", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__out = "pending";
    globalThis.__fail = null;
    wx.navigateTo({ url: "/pages/missing/missing", fail: function (error) { globalThis.__fail = error; } })
      .then(function () { globalThis.__out = "resolved"; }, function (error) { globalThis.__out = { ok: false, error: error }; });
  `);

  const request = h.messages.at(-1);
  h.respond(String(request?.payload.id), { ok: false, error: { code: "NAVIGATION_INVALID_ROUTE", message: "No such route." } });
  await settle();

  assert.deepEqual(plain(h.read(`globalThis.__out`)), {
    ok: false,
    error: { code: "NAVIGATION_INVALID_ROUTE", message: "No such route." },
  });
  assert.deepEqual(plain(h.read(`globalThis.__fail`)), { code: "NAVIGATION_INVALID_ROUTE", message: "No such route." });
});

test("wx.navigateBack defaults delta and sends the given value", () => {
  const h = createHarness();

  h.evaluate(`wx.navigateBack();`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, {});
  h.evaluate(`wx.navigateBack({ delta: 2 });`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, { delta: 2 });
});

test("wx.request sends method, data and headers", () => {
  const h = createHarness();

  h.evaluate(`
    wx.request({ url: "https://api.example.com/x", method: "POST", data: { a: 1 }, header: { "x-token": "t" }, timeout: 500 });
  `);
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "wx.request");
  assert.deepEqual(request?.payload.params, {
    url: "https://api.example.com/x",
    method: "POST",
    data: { a: 1 },
    header: { "x-token": "t" },
    timeout: 500,
  });
});

test("wx.showToast and wx.showModal carry their options", () => {
  const h = createHarness();

  h.evaluate(`wx.showToast({ title: "Saved", icon: "success" });`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, { title: "Saved", icon: "success" });

  h.evaluate(`wx.showModal({ title: "Delete?", content: "Sure?", showCancel: false });`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, { title: "Delete?", content: "Sure?", showCancel: false });
});

test("navigation primitive: open, redirect, reLaunch and switchTab with lifecycle", () => {
  const h = createHarness();
  h.evaluate(`globalThis.__log = [];`);
  definePage(h, "pages/a/a", `{ onLoad: function (q) { __log.push("load a:" + (q.x || "")); }, onShow: function () { __log.push("show a"); }, onHide: function () { __log.push("hide a"); }, onUnload: function () { __log.push("unload a"); } }`);
  definePage(h, "pages/b/b", `{ onLoad: function () { __log.push("load b"); }, onHide: function () { __log.push("hide b"); }, onUnload: function () { __log.push("unload b"); } }`);
  definePage(h, "pages/c/c", `{ onLoad: function () { __log.push("load c"); }, onUnload: function () { __log.push("unload c"); } }`);
  definePage(h, "pages/tab/a", `{ onLoad: function () { __log.push("load tab"); }, onShow: function () { __log.push("show tab"); }, onUnload: function () { __log.push("unload tab"); } }`);

  const open = h.engine.call("__qchatOpenPage", ["pages/a/a", { x: "1" }, "p1"]);
  assert.equal(open.ok, true);
  assert.deepEqual(plain(h.read("__log")), ["load a:1", "show a"]);
  assert.equal(h.messages.at(-1)?.kind, "page.open");

  const redirect = h.engine.call("__qchatNavigate", ["redirect", "pages/b/b", {}, "p2"]);
  assert.equal(redirect.ok, true);
  assert.deepEqual(plain(h.read("__log")), ["load a:1", "show a", "hide a", "unload a", "load b"]);
  assert.deepEqual(h.messages.slice(-2).map((m) => m.kind), ["page.close", "page.open"]);

  const relaunch = h.engine.call("__qchatNavigate", ["reLaunch", "pages/c/c", {}, "p3"]);
  assert.equal(relaunch.ok, true);
  assert.deepEqual(plain(h.read<string[]>("__log").slice(-3)), ["hide b", "unload b", "load c"]);

  const tab = h.engine.call("__qchatNavigate", ["switchTab", "pages/tab/a", {}, "p4"]);
  assert.equal(tab.ok, true);
  assert.equal((tab.value as { pageId: string }).pageId, "p4");
  assert.equal(h.messages.at(-1)?.kind, "page.open");

  const backToTab = h.engine.call("__qchatNavigate", ["switchTab", "pages/tab/a", {}, "p5"]);
  assert.equal(backToTab.ok, true);
  assert.equal((backToTab.value as { pageId: string }).pageId, "p4", "the tab page is reused");
  assert.equal(h.messages.at(-1)?.kind, "page.show");

  const pages = h.read<Array<{ route: string }>>("getCurrentPages().map(function (p) { return { route: p.route }; })");
  assert.deepEqual(plain(pages), [{ route: "pages/tab/a" }]);
});

test("navigation primitive: stack limit and unknown routes", () => {
  const h = createHarness();
  definePage(h, "pages/a/a", `{}`);
  definePage(h, "pages/b/b", `{}`);

  assert.equal(h.engine.call("__qchatOpenPage", ["pages/a/a", {}, "p1"]).ok, true);
  assert.equal(h.engine.call("__qchatNavigate", ["open", "pages/b/b", {}, "p2"]).ok, true);
  assert.equal(h.engine.call("__qchatNavigate", ["open", "pages/a/a", {}, "p3"]).ok, true);
  const fourth = h.engine.call("__qchatNavigate", ["open", "pages/b/b", {}, "p4"]);
  assert.equal(fourth.ok, true);
  assert.equal((fourth.value as { ok: boolean; code?: string }).ok, false);
  assert.equal((fourth.value as { code?: string }).code, "NAVIGATION_STACK_LIMIT");

  const unknown = h.engine.call("__qchatNavigate", ["open", "pages/none/none", {}, "p5"]);
  assert.equal((unknown.value as { code?: string }).code, "NAVIGATION_INVALID_ROUTE");

  const notTab = h.engine.call("__qchatNavigate", ["switchTab", "pages/a/a", {}, "p6"]);
  assert.equal((notTab.value as { code?: string }).code, "NAVIGATION_NO_TAB_BAR");
});

test("back: unloads the top page and shows the previous one", () => {
  const h = createHarness();
  h.evaluate(`globalThis.__log = [];`);
  definePage(h, "pages/a/a", `{ onShow: function () { __log.push("show a"); } }`);
  definePage(h, "pages/b/b", `{ onUnload: function () { __log.push("unload b"); } }`);

  h.engine.call("__qchatOpenPage", ["pages/a/a", {}, "p1"]);
  h.engine.call("__qchatNavigate", ["open", "pages/b/b", {}, "p2"]);
  const back = h.engine.call("__qchatBack", [1]);
  assert.equal(back.ok, true);
  assert.deepEqual(plain(h.read("__log")), ["show a", "unload b", "show a"]);
  assert.deepEqual(h.messages.slice(-2).map((m) => m.kind), ["page.close", "page.show"]);
  assert.equal(h.messages.at(-1)?.payload.pageId, "p1");

  const tooFar = h.engine.call("__qchatBack", [1]);
  assert.equal((tooFar.value as { code?: string }).code, "NAVIGATION_STACK_LIMIT");
});

test("theme listeners stay inside the engine and offThemeChange removes them", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__themes = [];
    globalThis.__second = [];
    globalThis.__first = function (event) { __themes.push(event.theme); };
    globalThis.__other = function (event) { __second.push(event.theme); };
    wx.onThemeChange(__first);
    wx.onThemeChange(__other);
    wx.onThemeChange(__first);
  `);

  assert.equal(h.engine.call("__qchatTheme", ["dark"]).ok, true);
  assert.deepEqual(plain(h.read("__themes")), ["dark"], "a duplicate listener is registered once");
  assert.deepEqual(plain(h.read("__second")), ["dark"]);
  assert.equal(h.messages.length, 0, "no theme listener crosses the bridge");

  h.evaluate(`wx.offThemeChange(__first);`);
  h.engine.call("__qchatTheme", ["light"]);
  assert.deepEqual(plain(h.read("__themes")), ["dark"]);
  assert.deepEqual(plain(h.read("__second")), ["dark", "light"]);

  h.evaluate(`wx.offThemeChange();`);
  h.engine.call("__qchatTheme", ["dark"]);
  assert.deepEqual(plain(h.read("__second")), ["dark", "light"]);

  assert.equal((h.engine.call("__qchatTheme", ["sepia"]).value as { code?: string }).code, "THEME_INVALID_VALUE");
});

test("network status listeners receive the platform snapshot and off removes them", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__network = [];
    globalThis.__netSecond = [];
    globalThis.__netFirst = function (event) { __network.push([event.isConnected, event.networkType]); };
    globalThis.__netOther = function (event) { __netSecond.push(event.networkType); };
    wx.onNetworkStatusChange(__netFirst);
    wx.onNetworkStatusChange(__netOther);
    wx.onNetworkStatusChange(__netFirst);
  `);

  assert.equal(
    h.engine.call("__qchatNetworkStatusChange", [JSON.stringify({ isConnected: true, networkType: "wifi" })]).ok,
    true,
  );
  assert.deepEqual(plain(h.read("__network")), [[true, "wifi"]], "a duplicate listener is registered once");
  assert.deepEqual(plain(h.read("__netSecond")), ["wifi"]);
  assert.equal(h.messages.length, 0, "no network listener crosses the bridge");

  // A listener mutating its event must not leak into the next listener.
  h.evaluate(`
    globalThis.__mutating = function (event) { event.networkType = "mutated"; };
    wx.offNetworkStatusChange(__netFirst);
    wx.onNetworkStatusChange(__mutating);
  `);
  h.engine.call("__qchatNetworkStatusChange", [JSON.stringify({ isConnected: false, networkType: "none" })]);
  assert.deepEqual(plain(h.read("__network")), [[true, "wifi"]]);
  assert.deepEqual(plain(h.read("__netSecond")), ["wifi", "none"]);

  h.evaluate(`wx.offNetworkStatusChange();`);
  h.engine.call("__qchatNetworkStatusChange", [JSON.stringify({ isConnected: true, networkType: "4g" })]);
  assert.deepEqual(plain(h.read("__netSecond")), ["wifi", "none"]);

  assert.equal(
    h.read(
      `(function () {
        try { wx.onNetworkStatusChange("nope"); return "no-error"; }
        catch (error) { return error.code === "API_INVALID_ARGUMENT"; }
      })()`,
    ),
    true,
  );
});

test("keyboard height listeners dispatch and keyboard calls reach the view", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__heights = [];
    globalThis.__heightsSecond = [];
    globalThis.__heightFirst = function (event) { __heights.push(event.height); };
    globalThis.__heightOther = function (event) { __heightsSecond.push(event.height); };
    wx.onKeyboardHeightChange(__heightFirst);
    wx.onKeyboardHeightChange(__heightOther);
    wx.onKeyboardHeightChange(__heightFirst);
  `);

  assert.equal(h.engine.call("__qchatKeyboardHeightChange", [JSON.stringify({ height: 320 })]).ok, true);
  assert.deepEqual(plain(h.read("__heights")), [320], "a duplicate listener is registered once");
  assert.deepEqual(plain(h.read("__heightsSecond")), [320]);
  assert.equal(h.messages.length, 0, "no keyboard listener crosses the bridge");

  h.evaluate(`wx.offKeyboardHeightChange(__heightFirst);`);
  h.engine.call("__qchatKeyboardHeightChange", [JSON.stringify({ height: 0 })]);
  assert.deepEqual(plain(h.read("__heights")), [320]);
  assert.deepEqual(plain(h.read("__heightsSecond")), [320, 0]);

  h.evaluate(`wx.offKeyboardHeightChange();`);
  h.engine.call("__qchatKeyboardHeightChange", [JSON.stringify({ height: 180 })]);
  assert.deepEqual(plain(h.read("__heightsSecond")), [320, 0]);

  assert.equal(
    (h.engine.call("__qchatKeyboardHeightChange", [JSON.stringify({ height: -1 })]).value as { code?: string }).code,
    "BRIDGE_INVALID_MESSAGE",
  );

  // hide: the SDK posts the driver request and settles with the view's reply.
  h.evaluate(`globalThis.__hidden = "pending"; wx.hideKeyboard().then(function () { __hidden = "done"; });`);
  const hide = h.messages.at(-1);
  assert.equal(hide?.payload.method, "qchat.keyboard");
  assert.deepEqual(hide?.payload.params, { command: "hide" });
  h.respond(String(hide?.payload.id), { ok: true, result: {} });
  await settle();
  assert.equal(h.read("__hidden"), "done");

  // selection: the view's start/end reaches the caller unchanged.
  h.evaluate(`globalThis.__range = "pending"; wx.getSelectedTextRange().then(function (r) { __range = r; });`);
  const selection = h.messages.at(-1);
  assert.equal(selection?.payload.method, "qchat.keyboard");
  assert.deepEqual(selection?.payload.params, { command: "selection" });
  h.respond(String(selection?.payload.id), { ok: true, result: { start: 2, end: 6 } });
  await settle();
  assert.deepEqual(plain(h.read("__range")), { start: 2, end: 6 });

  assert.equal(
    h.read(
      `(function () {
        try { wx.onKeyboardHeightChange("nope"); return "no-error"; }
        catch (error) { return error.code === "API_INVALID_ARGUMENT"; }
      })()`,
    ),
    true,
  );
});

test("qchat.setColorScheme crosses the bridge and keeps its name", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__out = "pending";
    qchat.setColorScheme({ colorScheme: "dark" }).then(function (result) { globalThis.__out = result; });
  `);
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "qchat.setColorScheme");
  assert.deepEqual(request?.payload.params, { colorScheme: "dark" });
  h.respond(String(request?.payload.id), { ok: true, result: { theme: "dark" } });
  await settle();
  assert.deepEqual(plain(h.read("__out")), { theme: "dark" });

  assert.throws(() => h.evaluate(`qchat.setColorScheme({});`));
});

test("menu button rectangle is read synchronously", () => {
  const h = createHarness();
  assert.deepEqual(plain(h.read("wx.getMenuButtonBoundingClientRect()")), {
    width: 87,
    height: 32,
    top: 26,
    right: 368,
    bottom: 58,
    left: 281,
  });
});

test("navigation chrome APIs validate their options and post one request each", async () => {
  const h = createHarness();
  h.evaluate(`
    wx.setNavigationBarTitle({ title: "Details" });
    wx.showNavigationBarLoading();
    wx.hideNavigationBarLoading();
    wx.setBackgroundColor({ backgroundColor: "#ffffff", backgroundColorTop: "#000000" });
    wx.setBackgroundTextStyle({ textStyle: "dark" });
    wx.setNavigationBarColor({ frontColor: "#ffffff", backgroundColor: "#000000" });
  `);

  const sent = h.messages.slice(-6).map((message) => message.payload);
  assert.deepEqual(sent.map((payload) => payload.method), [
    "wx.setNavigationBarTitle",
    "wx.showNavigationBarLoading",
    "wx.hideNavigationBarLoading",
    "wx.setBackgroundColor",
    "wx.setBackgroundTextStyle",
    "wx.setNavigationBarColor",
  ]);
  assert.deepEqual(sent[0]?.params, { title: "Details" });
  assert.deepEqual(sent[1]?.params, {});
  assert.deepEqual(sent[3]?.params, {
    backgroundColor: "#ffffff",
    backgroundColorTop: "#000000",
  });
  assert.deepEqual(sent[4]?.params, { textStyle: "dark" });

  const invalid = h.read<string>(`(function () {
    var codes = [];
    function capture(run) {
      try { run(); codes.push("none"); } catch (error) { codes.push(error.code); }
    }
    capture(function () { wx.setNavigationBarTitle({ title: 5 }); });
    capture(function () { wx.setBackgroundColor({ backgroundColor: "white" }); });
    capture(function () { wx.setBackgroundTextStyle({ textStyle: "grey" }); });
    capture(function () { wx.setNavigationBarColor({ frontColor: "white", backgroundColor: "#000000" }); });
    return codes.join(",");
  })()`);
  assert.equal(
    invalid,
    [
      "API_INVALID_ARGUMENT",
      "API_INVALID_ARGUMENT",
      "API_INVALID_ARGUMENT",
      "API_INVALID_ARGUMENT",
    ].join(","),
  );
});

test("tab bar APIs reject with API_UNSUPPORTED instead of doing nothing", async () => {
  const h = createHarness();
  const before = h.messages.length;
  h.evaluate(`
    globalThis.__tab = [];
    wx.showTabBar({
      fail: function (error) { globalThis.__tab.push(error.code); },
      complete: function () { globalThis.__tab.push("complete"); },
    });
    wx.setTabBarBadge({ index: 0, text: "1" }).then(
      function () { globalThis.__tab.push("resolved"); },
      function (error) { globalThis.__tab.push("promise:" + error.code); },
    );
  `);
  await settle();

  assert.equal(h.messages.length, before);
  const events = plain(h.read<string[]>("__tab"));
  assert.ok(events.includes("API_UNSUPPORTED"));
  assert.ok(events.includes("complete"));
  assert.ok(events.includes("promise:API_UNSUPPORTED"));
  assert.ok(!events.includes("resolved"));
});

test("audio fails loudly while the file manager returns a real sandbox manager", () => {
  const h = createHarness();
  assert.equal(
    h.read<string>(
      `(function () { try { wx.createInnerAudioContext(); return "returned"; } catch (error) { return error.code; } })()`,
    ),
    "API_UNSUPPORTED",
  );
  h.evaluate(`
    globalThis.__fs = wx.getFileSystemManager();
    globalThis.__fsAgain = wx.getFileSystemManager();
    globalThis.__surface = [
      typeof __fs.access, typeof __fs.readFile, typeof __fs.readFileSync,
      typeof __fs.writeFile, typeof __fs.writeFileSync, typeof __fs.mkdir,
      typeof __fs.statSync, typeof __fs.rename, typeof __fs.rmdir,
    ];
  `);
  assert.deepEqual(plain(h.read("__surface")), Array(9).fill("function"));
  assert.equal(h.read("__fs === __fsAgain"), true);
});

test("FileSystemManager reads, writes, appends and stats inside its sandbox", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__fs = wx.getFileSystemManager();
    __fs.writeFileSync("/notes.txt", "h\\u00e9llo");
    globalThis.__text = __fs.readFileSync("/notes.txt", "utf8");
    __fs.appendFileSync("/notes.txt", "!", "utf8");
    globalThis.__appended = __fs.readFileSync("/notes.txt", "utf8");
    globalThis.__size = __fs.statSync("/notes.txt").size;
    globalThis.__isFile = __fs.statSync("/notes.txt").isFile();
    __fs.writeFileSync("/bytes.bin", new Uint8Array([1, 2, 3]));
    globalThis.__bytes = Array.prototype.slice.call(new Uint8Array(__fs.readFileSync("/bytes.bin")));
    globalThis.__base64 = __fs.readFileSync("/notes.txt", "base64");
    globalThis.__missing = (function () {
      try { __fs.accessSync("/missing"); return "returned"; } catch (error) { return error.code; }
    })();
    globalThis.__escape = (function () {
      try { __fs.readFileSync("/../secret", "utf8"); return "returned"; } catch (error) { return error.code; }
    })();
  `);

  assert.equal(h.read("__text"), "héllo");
  assert.equal(h.read("__appended"), "héllo!");
  assert.equal(h.read("__size"), 7);
  assert.equal(h.read("__isFile"), true);
  assert.deepEqual(plain(h.read("__bytes")), [1, 2, 3]);
  assert.equal(h.read("__base64"), "aMOpbGxvIQ==");
  assert.equal(h.read("__missing"), "ENOENT");
  assert.equal(h.read("__escape"), "EINVAL");

  const stored = h.fileSystem["/notes.txt"] as { type: string; data: string; size: number };
  assert.equal(stored.type, "file");
  assert.equal(stored.size, 7);
  assert.equal(Buffer.from(stored.data, "base64").toString("utf8"), "héllo!");
  assert.ok(h.fsOps.some((op) => op.op === "set" && op.path === "/notes.txt"));
});

test("FileSystemManager loads a persisted tree handed in by the host", () => {
  const h = createHarness();
  h.fileSystem["/"] = { type: "dir", mtime: 1, atime: 1 };
  h.fileSystem["/seed.txt"] = {
    type: "file",
    data: Buffer.from("seed", "utf8").toString("base64"),
    size: 4,
    mtime: 11,
    atime: 12,
  };
  h.evaluate(`
    globalThis.__fs = wx.getFileSystemManager();
    globalThis.__seed = __fs.readFileSync("/seed.txt", "utf8");
    globalThis.__mtime = __fs.statSync("/seed.txt").mtime;
  `);
  assert.equal(h.read("__seed"), "seed");
  assert.equal(h.read("__mtime"), 11);
});

test("FileSystemManager async calls settle through callbacks and Promises", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__fs = wx.getFileSystemManager();
    globalThis.__log = [];
    globalThis.__promise = "pending";
    __fs.mkdir({
      dirPath: "/notes",
      success: function () { __log.push("mkdir"); },
      fail: function (error) { __log.push("mkdir:" + error.code); },
    });
    __fs.writeFile({
      filePath: "/notes/a.txt",
      data: "one",
      success: function () { __log.push("write"); },
      fail: function (error) { __log.push("write:" + error.code); },
    });
    __fs.readFile({ filePath: "/notes/missing.txt", fail: function (error) { __log.push("read:" + error.code); } });
    __fs.readFile({ filePath: "/notes/missing.txt" }).then(
      function () { __promise = "resolved"; },
      function (error) { __promise = error.code; }
    );
  `);
  await settle();

  assert.deepEqual(plain(h.read("__log")), ["mkdir", "write", "read:ENOENT"]);
  assert.equal(h.read("__promise"), "ENOENT");
});

test("FileSystemManager copies, renames, truncates and removes trees", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__fs = wx.getFileSystemManager();
    __fs.mkdirSync("/docs", true);
    __fs.writeFileSync("/docs/a.txt", "one");
    __fs.copyFileSync("/docs/a.txt", "/docs/b.txt");
    __fs.renameSync("/docs/b.txt", "/docs/c.txt");
    __fs.truncateSync("/docs/c.txt", 2);
    globalThis.__list = __fs.readdirSync("/docs");
    globalThis.__truncated = __fs.readFileSync("/docs/c.txt", "utf8");
    __fs.unlinkSync("/docs/a.txt");
    globalThis.__empty = (function () {
      try { __fs.rmdirSync("/docs"); return "returned"; } catch (error) { return error.code; }
    })();
    __fs.rmdirSync("/docs", true);
    globalThis.__gone = (function () {
      try { __fs.statSync("/docs"); return "returned"; } catch (error) { return error.code; }
    })();
  `);

  assert.deepEqual(plain(h.read("__list")), ["a.txt", "c.txt"]);
  assert.equal(h.read("__truncated"), "on");
  assert.equal(h.read("__empty"), "ENOTEMPTY");
  assert.equal(h.read("__gone"), "ENOENT");
  assert.equal(h.fileSystem["/docs"], undefined);
  assert.equal(h.fileSystem["/docs/c.txt"], undefined);

  h.evaluate(`
    __fs.mkdirSync("/deep/a/b", true);
    __fs.writeFileSync("/deep/a/b/data.txt", "x");
    globalThis.__walk = __fs.statSync("/deep", true).map(function (stats) { return stats.path; }).sort();
    globalThis.__dirFlag = __fs.statSync("/deep").isDirectory();
  `);
  assert.deepEqual(plain(h.read("__walk")), [
    "/deep",
    "/deep/a",
    "/deep/a/b",
    "/deep/a/b/data.txt",
  ]);
  assert.equal(h.read("__dirFlag"), true);
  assert.ok(h.fsOps.some((op) => op.op === "remove" && op.path === "/docs"));

  h.evaluate(`
    __fs.mkdirSync("/top/sub", true);
    __fs.writeFileSync("/top/sub/f.txt", "x");
    globalThis.__ancestor = (function () {
      try { __fs.renameSync("/top/sub", "/top"); return "returned"; } catch (error) { return error.code; }
    })();
    globalThis.__still = __fs.readFileSync("/top/sub/f.txt", "utf8");
  `);
  assert.equal(h.read("__ancestor"), "EINVAL");
  assert.equal(h.read("__still"), "x");
});

test("FileSystemManager descriptors read, write, stat and truncate", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__fs = wx.getFileSystemManager();
    globalThis.__fd = __fs.openSync("/log.txt", "w+");
    globalThis.__wrote = __fs.writeSync(__fd, "hello", 0, 5);
    globalThis.__initial = __fs.readFileSync("/log.txt", "utf8");
    globalThis.__buf = new ArrayBuffer(5);
    globalThis.__read = __fs.readSync(__fd, __buf, 0, 5, 0);
    globalThis.__bytes = Array.prototype.slice.call(new Uint8Array(__buf));
    globalThis.__stat = { size: __fs.fstatSync(__fd).size, isFile: __fs.fstatSync(__fd).isFile() };
    __fs.ftruncateSync(__fd, 2);
    globalThis.__truncated = __fs.readFileSync("/log.txt", "utf8");
    globalThis.__closed = (function () {
      try { __fs.closeSync(__fd); return "ok"; } catch (error) { return error.code; }
    })();
    globalThis.__afterClose = (function () {
      try { __fs.readSync(__fd, new ArrayBuffer(1)); return "returned"; } catch (error) { return error.code; }
    })();
  `);

  assert.equal(h.read<{ bytesWritten: number }>("__wrote").bytesWritten, 5);
  assert.equal(h.read("__initial"), "hello");
  assert.equal(h.read<{ bytesRead: number }>("__read").bytesRead, 5);
  assert.deepEqual(plain(h.read("__bytes")), [104, 101, 108, 108, 111]);
  assert.deepEqual(plain(h.read("__stat")), { size: 5, isFile: true });
  assert.equal(h.read("__truncated"), "he");
  assert.equal(h.read("__closed"), "ok");
  assert.equal(h.read("__afterClose"), "EBADF");

  h.evaluate(`
    globalThis.__fdAppend = __fs.openSync("/log.txt", "a");
    globalThis.__appended = __fs.writeSync(__fdAppend, "!!", 0, 2).bytesWritten;
    __fs.closeSync(__fdAppend);
    globalThis.__appendText = __fs.readFileSync("/log.txt", "utf8");
    globalThis.__ro = __fs.openSync("/log.txt", "r");
    globalThis.__writeDenied = (function () {
      try { __fs.writeSync(__ro, "x", 0, 1); return "returned"; } catch (error) { return error.code; }
    })();
    __fs.closeSync(__ro);
    globalThis.__missingOpen = (function () {
      try { __fs.openSync("/nope", "r"); return "returned"; } catch (error) { return error.code; }
    })();
    globalThis.__exclusive = (function () {
      try { __fs.openSync("/log.txt", "wx"); return "returned"; } catch (error) { return error.code; }
    })();
  `);

  assert.equal(h.read("__appended"), 2);
  assert.equal(h.read("__appendText"), "he!!");
  assert.equal(h.read("__writeDenied"), "EACCES");
  assert.equal(h.read("__missingOpen"), "ENOENT");
  assert.equal(h.read("__exclusive"), "EEXIST");
});

test("FileSystemManager async descriptors settle through callbacks", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__fs = wx.getFileSystemManager();
    globalThis.__log = [];
    globalThis.__readback = [];
    __fs.open({
      filePath: "/async.txt",
      flag: "w+",
      success: function (opened) {
        var fd = opened.fd;
        __fs.write({
          fd: fd,
          data: "abcd",
          success: function (written) {
            __fs.fstat({
              fd: fd,
              success: function (stats) {
                __fs.ftruncate({
                  fd: fd,
                  length: 1,
                  success: function () {
                    __fs.close({
                      fd: fd,
                      success: function () {
                        __log.push("done", written.bytesWritten, stats.size, __fs.readFileSync("/async.txt", "utf8"));
                      },
                    });
                  },
                });
              },
            });
          },
        });
      },
      fail: function (error) { __log.push("open:" + error.code); },
    });
    __fs.open({
      filePath: "/async.txt",
      flag: "r",
      success: function (opened) {
        __fs.read({
          fd: opened.fd,
          arrayBuffer: new ArrayBuffer(4),
          offset: 0,
          length: 4,
          position: 0,
          success: function (result) {
            __readback.push(result.bytesRead, new Uint8Array(result.arrayBuffer)[0]);
            __fs.closeSync(opened.fd);
          },
          fail: function (error) { __readback.push(error.code); },
        });
      },
    });
  `);
  await settle();

  assert.deepEqual(plain(h.read("__log")), ["done", 4, 4, "a"]);
  assert.deepEqual(plain(h.read("__readback")), [4, 97]);
});

test("FileSystemManager saves, lists, inspects and removes saved files", async () => {
  const h = createHarness();
  const content = "hello saved files";
  h.evaluate(`
    globalThis.__fs = wx.getFileSystemManager();
    __fs.mkdirSync("qchat://usr/tmp", true);
    __fs.writeFileSync("qchat://usr/tmp/report.txt", ${JSON.stringify(content)});
    globalThis.__savedPath = __fs.saveFileSync("qchat://usr/tmp/report.txt");
  `);
  const savedPath = h.read<string>("__savedPath");
  assert.match(savedPath, /^qchat:\/\/usr\/saved\/saved_[0-9]+_[0-9]+\.txt$/);
  assert.equal(
    h.read(
      `(function () {
        try { wx.getFileSystemManager().accessSync("qchat://usr/tmp/report.txt"); return "found"; }
        catch (error) { return error.code; }
      })()`,
    ),
    "ENOENT",
    "saveFileSync moves the temp file instead of copying it",
  );

  h.evaluate(`
    globalThis.__list = "pending";
    __fs.getSavedFileList({ success: function (result) { globalThis.__list = result.fileList; } });
  `);
  await settle();
  const list = plain(h.read<Array<{ filePath: string; size: number; createTime: number }>>("__list"));
  assert.equal(list.length, 1);
  assert.equal(list[0].filePath, savedPath);
  assert.equal(list[0].size, content.length);
  assert.ok(list[0].createTime > 0);

  const md5 = createHash("md5").update(content).digest("hex");
  const sha1 = createHash("sha1").update(content).digest("hex");
  h.evaluate(`
    globalThis.__md5 = "pending";
    globalThis.__sha1 = "pending";
    __fs.getFileInfo({ filePath: globalThis.__savedPath, success: function (result) { globalThis.__md5 = result; } });
    __fs.getFileInfo({
      filePath: globalThis.__savedPath,
      digestAlgorithm: "sha1",
      success: function (result) { globalThis.__sha1 = result; },
    });
  `);
  await settle();
  const md5Info = plain(h.read<{ size: number; digest: string }>("__md5"));
  assert.equal(md5Info.size, content.length);
  assert.equal(md5Info.digest, md5);
  assert.equal(plain(h.read<{ digest: string }>("__sha1")).digest, sha1);

  h.evaluate(`
    globalThis.__removed = "pending";
    __fs.removeSavedFile({ filePath: globalThis.__savedPath, complete: function () { globalThis.__removed = "done"; } });
  `);
  await settle();
  assert.equal(h.read("__removed"), "done");
  h.evaluate(`
    globalThis.__after = "pending";
    __fs.getSavedFileList({ success: function (result) { globalThis.__after = result.fileList.length; } });
  `);
  await settle();
  assert.equal(h.read<number>("__after"), 0);
});

test("wx.saveFile, getSavedFileInfo and removeSavedFile match the manager", async () => {
  const h = createHarness();
  const content = "abcdefghij".repeat(20);
  h.evaluate(`
    globalThis.__fs = wx.getFileSystemManager();
    __fs.mkdirSync("qchat://usr/tmp", true);
    __fs.writeFileSync("qchat://usr/tmp/long.bin", ${JSON.stringify(content)});
    globalThis.__saved = "pending";
    wx.saveFile({
      tempFilePath: "qchat://usr/tmp/long.bin",
      success: function (result) { globalThis.__saved = result; },
      fail: function (error) { globalThis.__saved = { code: error.code }; },
    });
  `);
  await settle();
  const saved = plain(h.read<{ savedFilePath: string }>("__saved"));
  assert.match(saved.savedFilePath, /\/saved\/saved_[0-9]+_[0-9]+\.bin$/);

  h.evaluate(`
    globalThis.__info = "pending";
    wx.getSavedFileInfo({
      filePath: ${JSON.stringify(saved.savedFilePath)},
      success: function (result) { globalThis.__info = result; },
      fail: function (error) { globalThis.__info = { code: error.code }; },
    });
  `);
  await settle();
  const info = plain(h.read<{ size: number; createTime: number }>("__info"));
  assert.equal(info.size, content.length);
  assert.ok(info.createTime > 0);

  const sha1 = createHash("sha1").update(content).digest("hex");
  h.evaluate(`
    globalThis.__digest = "pending";
    wx.getFileInfo({
      filePath: ${JSON.stringify(saved.savedFilePath)},
      digestAlgorithm: "sha1",
      success: function (result) { globalThis.__digest = result.digest; },
      fail: function (error) { globalThis.__digest = error.code; },
    });
  `);
  await settle();
  assert.equal(h.read("__digest"), sha1);

  // A file outside /saved is not a saved file, even when it exists.
  h.evaluate(`
    globalThis.__bad = "pending";
    wx.removeSavedFile({
      filePath: "qchat://usr/tmp/long.bin",
      fail: function (error) { globalThis.__bad = error.code; },
    });
  `);
  await settle();
  assert.equal(h.read("__bad"), "EINVAL");

  h.evaluate(`
    globalThis.__removed = "pending";
    wx.removeSavedFile({
      filePath: ${JSON.stringify(saved.savedFilePath)},
      complete: function () { globalThis.__removed = "done"; },
    });
  `);
  await settle();
  assert.equal(h.read("__removed"), "done");
});

test("uploadFile returns a task, carries the taskId and delivers progress", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__progress = [];
    globalThis.__upload = null;
    globalThis.__task = wx.uploadFile({
      url: "https://api.example.com/upload",
      filePath: "assets/a.png",
      name: "file",
      formData: { kind: "avatar" },
      success: function (result) { globalThis.__upload = result; },
    });
    __task.onProgressUpdate(function (event) { __progress.push(event); });
  `);
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "wx.uploadFile");
  const params = request?.payload.params as Record<string, unknown>;
  assert.equal(params.filePath, "assets/a.png");
  assert.equal(params.name, "file");
  assert.deepEqual(params.formData, { kind: "avatar" });
  const taskId = params.taskId as string;
  assert.match(taskId, /^u[0-9]+$/);
  assert.equal(h.read<string>("__task.taskId"), taskId);

  h.engine.call("__qchatTaskEvent", [taskId, "progress", JSON.stringify({ progress: 25, totalBytesSent: 2, totalBytesExpectedToSend: 8 })]);
  assert.deepEqual(plain(h.read("__progress")), [{ progress: 25, totalBytesSent: 2, totalBytesExpectedToSend: 8 }]);

  h.respond(String(request?.payload.id), { ok: true, result: { data: "ok", statusCode: 200 } });
  await settle();
  assert.deepEqual(plain(h.read("__upload")), { data: "ok", statusCode: 200 });
});

test("uploadFile abort sends qchat.task and rejects the original call", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__failure = null;
    globalThis.__task = wx.uploadFile({
      url: "https://api.example.com/upload",
      filePath: "a.png",
      name: "file",
      fail: function (error) { globalThis.__failure = error; },
    });
  `);
  const upload = h.messages.at(-1);
  const taskId = (upload?.payload.params as Record<string, unknown>).taskId as string;

  h.evaluate(`__task.abort();`);
  const abort = h.messages.at(-1);
  assert.equal(abort?.payload.method, "qchat.task");
  assert.deepEqual(abort?.payload.params, { taskId, op: "abort" });

  h.respond(String(upload?.payload.id), { ok: false, error: { code: "API_CANCELLED", message: "The task was aborted." } });
  await settle();
  assert.deepEqual(plain(h.read("__failure")), { code: "API_CANCELLED", message: "The task was aborted." });
});

test("connectSocket returns a socket task with events, send and close", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__events = [];
    globalThis.__socket = wx.connectSocket({
      url: "wss://api.example.com/ws",
      header: { "x-token": "t" },
      protocols: ["qchat"],
      success: function () { __events.push("success"); },
    });
    __socket.onOpen(function () { __events.push("open"); });
    __socket.onMessage(function (event) { __events.push({ message: event.data }); });
    __socket.onClose(function (event) { __events.push({ close: event.code }); });
    __socket.onError(function (event) { __events.push({ error: event.message }); });
  `);
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "wx.connectSocket");
  const params = request?.payload.params as Record<string, unknown>;
  assert.equal(params.url, "wss://api.example.com/ws");
  assert.deepEqual(params.protocols, ["qchat"]);
  const taskId = params.taskId as string;
  assert.match(taskId, /^w[0-9]+$/);

  h.engine.call("__qchatTaskEvent", [taskId, "open", "{}"]);
  h.engine.call("__qchatTaskEvent", [taskId, "message", JSON.stringify({ data: "hi", isBinary: false })]);
  assert.deepEqual(plain(h.read("__events")), ["open", { message: "hi" }]);

  h.evaluate(`__socket.send({ data: "ping" });`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, { taskId, op: "send", data: "ping" });

  h.evaluate(`__socket.close({ code: 1001, reason: "bye" });`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, { taskId, op: "close", code: 1001, reason: "bye" });

  const late = h.engine.call("__qchatTaskEvent", [taskId, "message", JSON.stringify({ data: "late", isBinary: false })]);
  assert.equal((late.value as { code?: string }).code, "BRIDGE_PAGE_CLOSED");
});

test("a task event for an unknown id is rejected, never guessed", () => {
  const h = createHarness();
  const result = h.engine.call("__qchatTaskEvent", ["u99", "progress", "{}"]);
  assert.equal((result.value as { code?: string }).code, "BRIDGE_PAGE_CLOSED");
});

test("wx.canIUse answers from the real surface and the component registry", () => {
  const h = createHarness();

  assert.equal(h.read(`wx.canIUse("getDeviceInfo")`), true);
  assert.equal(h.read(`wx.canIUse("wx.getDeviceInfo")`), true);
  assert.equal(h.read(`wx.canIUse("openBluetoothAdapter")`), false);
  assert.equal(h.read(`wx.canIUse("button")`), true);
  assert.equal(h.read(`wx.canIUse("view.animation")`), true);
  assert.equal(h.read(`wx.canIUse("button.size.mini")`), true);
  assert.equal(h.read(`wx.canIUse("button.open-type.chooseAvatar")`), false);
  assert.equal(h.read(`wx.canIUse("picker.mode.region")`), false);
  assert.equal(h.read(`wx.canIUse("")`), false);
});

test("base64 helpers round-trip bytes and the engine has atob/btoa", () => {
  const h = createHarness();

  assert.equal(h.read(`wx.arrayBufferToBase64(new Uint8Array([81,67,104,97,116]))`), "UUNoYXQ=");
  const bytes = h.read<number[]>(`Array.from(new Uint8Array(wx.base64ToArrayBuffer("UUNoYXQ=")))`);
  assert.deepEqual(plain(bytes), [81, 67, 104, 97, 116]);
  assert.equal(h.read(`btoa("QChat")`), "UUNoYXQ=");
  assert.equal(h.read(`atob("UUNoYXQ=")`), "QChat");
});

test("wx.nextTick runs after the current turn and createAnimation exports steps", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__tick = "waiting";
    wx.nextTick(function () { globalThis.__tick = "done"; });
    globalThis.__anim = wx.createAnimation({ duration: 200 })
      .translateX(10).opacity(0.5).step({ delay: 20 })
      .export();
  `);
  await settle();
  assert.equal(h.read(`__tick`), "done");
  const anim = h.read<{ actions: Array<Record<string, unknown>> }>("__anim");
  assert.equal(anim.actions.length, 1);
  assert.deepEqual(
    plain((anim.actions[0] as { animates: unknown }).animates),
    [
      { type: "translateX", args: [10] },
      { type: "opacity", args: [0.5] },
    ],
  );
  assert.deepEqual(plain((anim.actions[0] as { option: unknown }).option), {
    transition: { duration: 200, delay: 20, timingFunction: "linear" },
  });
});

test("every documented animation method exists and exports its step", () => {
  const h = createHarness();
  const methods = [
    "matrix", "matrix3d", "rotate", "rotate3d", "rotateX", "rotateY", "rotateZ",
    "scale", "scale3d", "scaleX", "scaleY", "scaleZ", "skew", "skewX", "skewY",
    "translate", "translate3d", "translateX", "translateY", "translateZ",
    "opacity", "backgroundColor", "width", "height",
  ];
  h.evaluate(`
    globalThis.__animMissing = ${JSON.stringify(methods)}.filter(function (name) {
      return typeof wx.createAnimation()[name] !== "function";
    });
    globalThis.__anim3d = wx.createAnimation()
      .translate3d(1, 2, 3)
      .rotate3d(0, 0, 1, 45)
      .scale3d(2, 2, 2)
      .scaleZ(3)
      .skew(10, 20)
      .matrix(1, 0, 0, 1, 5, 6)
      .matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 7, 8, 9, 1)
      .step()
      .export();
  `);
  assert.deepEqual(plain(h.read("__animMissing")), [], "no documented method is missing");
  const anim = plain(h.read<{ actions: Array<{ animates: Array<{ type: string; args: unknown[] }> }> }>("__anim3d"));
  assert.deepEqual(
    anim.actions[0].animates.map((entry) => entry.type),
    ["translate3d", "rotate3d", "scale3d", "scaleZ", "skew", "matrix", "matrix3d"],
  );
  assert.deepEqual(anim.actions[0].animates[0].args, [1, 2, 3]);
  assert.deepEqual(anim.actions[0].animates[3].args, [3]);
});

test("the canvas context exposes every documented drawing method", async () => {
  const h = createHarness();
  const names = [
    "arc", "arcTo", "beginPath", "bezierCurveTo", "clearRect", "clip", "closePath",
    "createCircularGradient", "createLinearGradient", "drawImage", "fill", "fillRect",
    "fillText", "lineTo", "measureText", "moveTo", "quadraticCurveTo", "rect",
    "restore", "save", "setFillStyle", "setFontSize", "setGlobalAlpha", "setLineCap",
    "setLineDash", "setLineJoin", "setLineWidth", "setMiterLimit", "setShadow",
    "setStrokeStyle", "setTextAlign", "setTextBaseline", "setTransform", "strokeRect",
    "strokeText", "translate",
  ];
  h.evaluate(`
    globalThis.__canvasMissing = ${JSON.stringify(names)}.filter(function (name) {
      return typeof wx.createCanvasContext("cv")[name] !== "function";
    });
    var ctx = wx.createCanvasContext("cv");
    ctx.beginPath().moveTo(1, 2).lineTo(3, 4).arcTo(5, 6, 7, 8, 9)
      .bezierCurveTo(1, 2, 3, 4, 5, 6).quadraticCurveTo(1, 2, 3, 4).arc(5, 6, 7, 0, 1)
      .rect(0, 0, 10, 10).closePath().save().clip().restore().translate(1, 2)
      .setTransform(1, 0, 0, 1, 0, 0).setLineDash([2, 2], 0).fill().stroke();
    var gradient = ctx.createLinearGradient(0, 0, 10, 0);
    gradient.addColorStop(0, "#fff");
    ctx.setFillStyle(gradient).setStrokeStyle("#000").setLineWidth(2)
      .setFontSize(12).setGlobalAlpha(0.5).setLineCap("round").setLineJoin("round")
      .setMiterLimit(3).setShadow(1, 1, 2, "#000").setTextAlign("center")
      .setTextBaseline("middle").strokeRect(0, 0, 5, 5).clearRect(1, 1, 2, 2)
      .fillText("hi", 0, 0).strokeText("hi", 0, 0).drawImage("img.png", 0, 0);
    globalThis.__measure = ctx.measureText("hello").width;
    ctx.draw();
  `);
  await settle();
  assert.deepEqual(plain(h.read("__canvasMissing")), [], "no documented method is missing");
  assert.ok((plain(h.read<number>("__measure")) ?? 0) > 0);

  const request = h.messages.filter((message) => message.payload.method === "qchat.canvas").at(-1);
  assert.ok(request, "draw() should post a qchat.canvas request");
  const params = request?.payload.params as { target: string; actions: Array<Record<string, unknown>> };
  assert.equal(params.target, "cv");
  const methods = params.actions.filter((action) => action.op === "call").map((action) => action.method);
  for (const name of ["arcTo", "setTransform", "bezierCurveTo", "quadraticCurveTo", "clip", "drawImage"]) {
    assert.ok(methods.includes(name), `${name} should travel to the view`);
  }
  assert.ok(
    params.actions.some((action) => action.op === "gradient" && action.kind === "linear"),
    "createLinearGradient should create a view gradient",
  );
  assert.ok(
    params.actions.some((action) => action.op === "colorStop" && action.color === "#fff"),
    "addColorStop should travel with the gradient",
  );
  assert.ok(
    params.actions.some((action) => action.op === "setGradient" && action.key === "fillStyle"),
    "setFillStyle(gradient) should select the gradient",
  );
});

test("managers, observers and page scroll expose the documented surface", async () => {
  const h = createHarness();
  h.evaluate(`
    var manager = wx.getUpdateManager();
    globalThis.__manager = [typeof manager.onCheckForUpdate, typeof manager.onUpdateReady, typeof manager.applyUpdate].join("|");
    globalThis.__performance = typeof wx.getPerformance().now();
    var log = wx.getLogManager({ level: 0 });
    globalThis.__log = [typeof log.log, typeof log.warn, typeof log.setFilterMsg].join("|");
    globalThis.__media = "waiting";
    wx.createMediaQueryObserver().observe({ minWidth: 100 }, function (result) {
      globalThis.__media = result.matches;
    });
    globalThis.__intersection = typeof wx.createIntersectionObserver().observe;
    wx.pageScrollTo({ scrollTop: 12, duration: 0, selector: "#top" });
    wx.startPullDownRefresh();
    wx.stopPullDownRefresh();
  `);
  await settle();

  assert.equal(h.read("__manager"), "function|function|function");
  assert.equal(h.read("__performance"), "number");
  assert.equal(h.read("__log"), "function|function|function");
  // The Node engine has no window, so the media query reports no match.
  assert.equal(h.read("__media"), false);
  assert.equal(h.read("__intersection"), "function");

  const pageMessages = h.messages.filter(
    (message) => message.kind === "bridge.request" && message.payload.method === "qchat.page",
  );
  const commands = pageMessages.map(
    (message) => (message.payload.params as Record<string, unknown>).command,
  );
  assert.deepEqual(commands, ["scrollTo", "startPullDownRefresh", "stopPullDownRefresh"]);
  const scroll = pageMessages[0];
  assert.deepEqual(
    plain((scroll?.payload.params as Record<string, unknown>).params),
    { scrollTop: 12, duration: 0, selector: "#top" },
  );
});

test("page instance exposes route, options, config, selectors and array setData paths", () => {
  const h = createHarness();
  definePage(
    h,
    "pages/a/a",
    `{ onLoad: function () {
        this.setData({ "deep.a.b": 1, "arr[1]": "x" });
      } }`,
  );

  const opened = h.engine.call("__qchatOpenPage", ["pages/a/a", { x: "1" }, "p1", { navigationBarTitleText: "A" }]);
  assert.equal(opened.ok, true);

  const page = h.read<{
    route: string;
    options: Record<string, string>;
    config: Record<string, unknown>;
    data: Record<string, unknown>;
  }>("getCurrentPages()[0]");
  assert.equal(page.route, "pages/a/a");
  assert.deepEqual(plain(page.options), { x: "1" });
  assert.deepEqual(plain(page.config), { navigationBarTitleText: "A" });
  assert.equal((page.data.deep as { a: { b: number } }).a.b, 1);
  assert.equal((page.data.arr as unknown[])[1], "x");
  assert.equal(Array.isArray(page.data.arr), true);
});

test("selector query nodes chain into exec like WeChat", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__rect = "pending";
    globalThis.__item = null;
    globalThis.__chained = wx.createSelectorQuery()
      .select("#probe")
      .fields({ rect: true, size: true }, function (item) { globalThis.__item = item; })
      .exec(function (result) { globalThis.__rect = result; });
  `);

  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "qchat.query");
  const params = request?.payload.params as Record<string, unknown>;
  assert.equal(params.selector, "#probe");
  assert.equal(params.viewport, false);
  assert.deepEqual(params.fields, { rect: true, size: true });

  h.respond(String(request?.payload.id), {
    ok: true,
    result: { items: [{ left: 1, top: 2, right: 31, bottom: 42, width: 30, height: 40 }] },
  });
  await settle();

  assert.deepEqual(plain(h.read("__rect")), [{ left: 1, top: 2, right: 31, bottom: 42, width: 30, height: 40 }]);
  assert.deepEqual(plain(h.read("__item")), { left: 1, top: 2, right: 31, bottom: 42, width: 30, height: 40 });
});

test("boundingClientRect and selectViewport chain into exec", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__rect = "pending";
    globalThis.__viewport = "pending";
    globalThis.__rectQuery = wx.createSelectorQuery().select(".probe").boundingClientRect();
    globalThis.__viewportQuery = wx.createSelectorQuery().selectViewport().scrollOffset();
    globalThis.__rectQuery.exec(function (result) { globalThis.__rect = result; });
    globalThis.__viewportQuery.exec(function (result) { globalThis.__viewport = result; });
  `);

  const viewport = h.messages.at(-1);
  const rect = h.messages.at(-2);
  assert.equal(viewport?.payload.method, "qchat.query");
  assert.equal(rect?.payload.method, "qchat.query");
  assert.deepEqual((rect?.payload.params as Record<string, unknown>).fields, { rect: true, size: true });
  assert.equal((viewport?.payload.params as Record<string, unknown>).viewport, true);
  assert.equal((viewport?.payload.params as Record<string, unknown>).selector, "");

  h.respond(String(rect?.payload.id), { ok: true, result: { items: [{ left: 0, top: 0, width: 10, height: 20 }] } });
  h.respond(String(viewport?.payload.id), { ok: true, result: { items: [{ scrollLeft: 0, scrollTop: 24 }] } });
  await settle();

  assert.deepEqual(plain(h.read("__rect")), [{ left: 0, top: 0, width: 10, height: 20 }]);
  assert.deepEqual(plain(h.read("__viewport")), [{ scrollLeft: 0, scrollTop: 24 }]);
});

test("createIntersectionObserver measures against the expanded viewport", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__detail = null;
    wx.createIntersectionObserver(null, {})
      .relativeToViewport({ bottom: 100 })
      .observe("#target", function (detail) { globalThis.__detail = detail; });
  `);
  await settle();

  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "qchat.query");
  assert.equal((request?.payload.params as Record<string, unknown>).selector, "#target");
  h.respond(String(request?.payload.id), {
    ok: true,
    result: { items: [{ left: 0, top: 190, right: 100, bottom: 290, width: 100, height: 100 }] },
  });
  await settle();

  const detail = plain(h.read<Record<string, unknown>>("globalThis.__detail"));
  assert.ok(detail, "observe should have reported a measurement");
  // The harness reports a 200x200 window; the bottom margin extends it to 300,
  // so a node from 190 to 290 is fully visible instead of only 10px tall.
  assert.deepEqual(detail.relativeRect, { left: 0, top: 0, right: 200, bottom: 300 });
  assert.deepEqual(detail.intersectionRect, {
    left: 0,
    top: 190,
    right: 100,
    bottom: 290,
    width: 100,
    height: 100,
  });
  assert.equal(detail.intersectionRatio, 1);
});

test("createIntersectionObserver relativeTo uses the node rect and disconnect stops callbacks", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__detail = null;
    globalThis.__observer = wx.createIntersectionObserver(null, {})
      .relativeTo("#box", {})
      .observe("#target", function (detail) { globalThis.__detail = detail; });
  `);
  await settle();

  const relative = h.messages.at(-1);
  assert.equal(relative?.payload.method, "qchat.query");
  assert.equal((relative?.payload.params as Record<string, unknown>).selector, "#box");
  h.respond(String(relative?.payload.id), {
    ok: true,
    result: { items: [{ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 }] },
  });
  await settle();

  const target = h.messages.at(-1);
  assert.equal(target?.payload.method, "qchat.query");
  assert.equal((target?.payload.params as Record<string, unknown>).selector, "#target");
  h.respond(String(target?.payload.id), {
    ok: true,
    result: { items: [{ left: 0, top: 50, right: 100, bottom: 150, width: 100, height: 100 }] },
  });
  await settle();

  const detail = plain(h.read<Record<string, unknown>>("globalThis.__detail"));
  assert.ok(detail, "observe should have reported a measurement");
  assert.deepEqual(detail.relativeRect, { left: 0, top: 0, right: 200, bottom: 100 });
  assert.equal(detail.intersectionRatio, 0.5);

  const before = h.messages.length;
  h.evaluate(`
    globalThis.__observer.disconnect();
    globalThis.__observer.observe("#again", function () { globalThis.__again = true; });
    globalThis.__observer.disconnect();
  `);
  await settle();
  assert.equal(h.messages.length, before, "disconnect cancels the pending measurement");
  assert.equal(h.read("globalThis.__again"), undefined);
});

test("getSystemInfo and storage info resolve from the synchronous twin", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__info = null;
    globalThis.__storage = null;
    wx.getSystemInfo({ success: function (info) { globalThis.__info = info; } });
    wx.getStorageInfo().then(function (info) { globalThis.__storage = info; });
  `);
  await settle();
  assert.equal(h.read<{ windowWidth: number }>("__info").windowWidth, 390);
  assert.equal(h.read<{ limitSize: number }>("__storage").limitSize, 10240);
});

test("device and account sync APIs return the host values", () => {
  const h = createHarness();
  assert.deepEqual(plain(h.read("wx.getDeviceInfo()")), { platform: "android", model: "Phone" });
  assert.deepEqual(plain(h.read("wx.getAppBaseInfo()")), { SDKVersion: "3.18.1", language: "vi" });
  assert.equal(h.read<{ miniProgram: { appId: string } }>("wx.getAccountInfoSync()").miniProgram.appId, "qchat.test");
  assert.equal(h.read<{ cameraAuthorized: string }>("wx.getAppAuthorizeSetting()").cameraAuthorized, "authorized");
  assert.deepEqual(plain(h.read("wx.getSystemSetting()")), { wifiEnabled: true });
  assert.deepEqual(plain(h.read("wx.getBatteryInfoSync()")), { level: 55, isCharging: true });
});

test("settings-opening APIs post an empty request and settle through callbacks and Promise", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__appSetting = "pending";
    wx.openAppAuthorizeSetting({
      success: function (result) { globalThis.__appSetting = { ok: true, result: result }; },
      fail: function (error) { globalThis.__appSetting = { ok: false, error: error }; },
    });
  `);
  const appRequest = h.messages.at(-1);
  assert.equal(appRequest?.payload.method, "wx.openAppAuthorizeSetting");
  assert.deepEqual(appRequest?.payload.params, {});
  h.respond(String(appRequest?.payload.id), { ok: true, result: {} });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__appSetting`)), { ok: true, result: {} });

  h.evaluate(`
    globalThis.__bluetooth = "pending";
    wx.openSystemBluetoothSetting().then(function (result) {
      globalThis.__bluetooth = { ok: true, result: result };
    }, function (error) {
      globalThis.__bluetooth = { ok: false, error: error };
    });
  `);
  const bluetoothRequest = h.messages.at(-1);
  assert.equal(bluetoothRequest?.payload.method, "wx.openSystemBluetoothSetting");
  assert.deepEqual(bluetoothRequest?.payload.params, {});
  h.respond(String(bluetoothRequest?.payload.id), {
    ok: false,
    error: { code: "API_UNSUPPORTED", message: "This platform has no Bluetooth settings page." },
  });
  await settle();
  const failed = plain(h.read<{ ok: boolean; error: { code: string } }>(`globalThis.__bluetooth`));
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, "API_UNSUPPORTED");
});

test("wx.makePhoneCall and wx.sendSms post the OS composer request", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__dial = "pending";
    wx.makePhoneCall({
      phoneNumber: "+84 912 345 678",
      success: function (result) { globalThis.__dial = { ok: true, result: result }; },
      fail: function (error) { globalThis.__dial = { ok: false, error: error }; },
    });
  `);
  const dialRequest = h.messages.at(-1);
  assert.equal(dialRequest?.payload.method, "wx.makePhoneCall");
  assert.deepEqual(dialRequest?.payload.params, { phoneNumber: "+84 912 345 678" });
  h.respond(String(dialRequest?.payload.id), { ok: true, result: {} });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__dial`)), { ok: true, result: {} });

  h.evaluate(`
    globalThis.__sms = "pending";
    wx.sendSms({
      phoneNumber: "1000",
      content: "Hello",
      success: function (result) { globalThis.__sms = { ok: true, result: result }; },
      fail: function (error) { globalThis.__sms = { ok: false, error: error }; },
    });
  `);
  const smsRequest = h.messages.at(-1);
  assert.equal(smsRequest?.payload.method, "wx.sendSms");
  assert.deepEqual(smsRequest?.payload.params, { phoneNumber: "1000", content: "Hello" });
  h.respond(String(smsRequest?.payload.id), {
    ok: false,
    error: { code: "API_UNSUPPORTED", message: "This device has no SMS composer." },
  });
  await settle();
  const failed = plain(h.read<{ ok: boolean; error: { code: string } }>(`globalThis.__sms`));
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, "API_UNSUPPORTED");

  h.evaluate(`
    globalThis.__smsNoBody = "pending";
    wx.sendSms({ phoneNumber: "1000" }).then(function (result) {
      globalThis.__smsNoBody = { ok: true, result: result };
    }, function (error) {
      globalThis.__smsNoBody = { ok: false, error: error };
    });
  `);
  const bareRequest = h.messages.at(-1);
  assert.deepEqual(bareRequest?.payload.params, { phoneNumber: "1000" });
  h.respond(String(bareRequest?.payload.id), { ok: true, result: {} });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__smsNoBody`)), { ok: true, result: {} });

  assert.equal(
    h.read(
      `(function () {
        try { wx.makePhoneCall({}); return "no-error"; }
        catch (error) { return error.code === "API_INVALID_ARGUMENT"; }
      })()`,
    ),
    true,
  );
  assert.equal(
    h.read(
      `(function () {
        try { wx.sendSms({ phoneNumber: "1000", content: 5 }); return "no-error"; }
        catch (error) { return error.code === "API_INVALID_ARGUMENT"; }
      })()`,
    ),
    true,
  );
});

test("wx.getNetworkType posts an empty request and settles both ways", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__network = "pending";
    wx.getNetworkType({
      success: function (result) { globalThis.__network = { ok: true, result: result }; },
      fail: function (error) { globalThis.__network = { ok: false, error: error }; },
    });
  `);
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "wx.getNetworkType");
  assert.deepEqual(request?.payload.params, {});
  h.respond(String(request?.payload.id), { ok: true, result: { networkType: "wifi" } });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__network`)), {
    ok: true,
    result: { networkType: "wifi" },
  });

  h.evaluate(`
    globalThis.__networkFail = "pending";
    wx.getNetworkType().then(function (result) {
      globalThis.__networkFail = { ok: true, result: result };
    }, function (error) {
      globalThis.__networkFail = { ok: false, error: error };
    });
  `);
  const failed = h.messages.at(-1);
  h.respond(String(failed?.payload.id), {
    ok: false,
    error: { code: "API_UNSUPPORTED", message: "The host cannot read the connection." },
  });
  await settle();
  const answer = plain(h.read<{ ok: boolean; error: { code: string } }>(`globalThis.__networkFail`));
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, "API_UNSUPPORTED");
});

test("screen controls validate their arguments and settle", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__keep = "pending";
    wx.setKeepScreenOn({
      keepScreenOn: true,
      success: function (result) { globalThis.__keep = { ok: true, result: result }; },
      fail: function (error) { globalThis.__keep = { ok: false, error: error }; },
    });
  `);
  const keepRequest = h.messages.at(-1);
  assert.equal(keepRequest?.payload.method, "wx.setKeepScreenOn");
  assert.deepEqual(keepRequest?.payload.params, { keepScreenOn: true });
  h.respond(String(keepRequest?.payload.id), { ok: true, result: {} });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__keep`)), { ok: true, result: {} });

  h.evaluate(`
    globalThis.__bright = "pending";
    wx.getScreenBrightness().then(function (result) {
      globalThis.__bright = { ok: true, result: result };
    }, function (error) {
      globalThis.__bright = { ok: false, error: error };
    });
  `);
  const brightRequest = h.messages.at(-1);
  assert.equal(brightRequest?.payload.method, "wx.getScreenBrightness");
  assert.deepEqual(brightRequest?.payload.params, {});
  h.respond(String(brightRequest?.payload.id), { ok: true, result: { value: 0.42 } });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__bright`)), { ok: true, result: { value: 0.42 } });

  h.evaluate(`
    globalThis.__setBright = "pending";
    wx.setScreenBrightness({
      value: 0.25,
      success: function (result) { globalThis.__setBright = { ok: true, result: result }; },
      fail: function (error) { globalThis.__setBright = { ok: false, error: error }; },
    });
  `);
  const setBrightRequest = h.messages.at(-1);
  assert.equal(setBrightRequest?.payload.method, "wx.setScreenBrightness");
  assert.deepEqual(setBrightRequest?.payload.params, { value: 0.25 });
  h.respond(String(setBrightRequest?.payload.id), { ok: true, result: {} });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__setBright`)), { ok: true, result: {} });

  const invalid = (source: string) =>
    h.read(
      `(function () { try { ${source}; return "no-error"; } catch (error) { return error.code === "API_INVALID_ARGUMENT"; } })()`,
    );
  assert.equal(invalid(`wx.setKeepScreenOn({ keepScreenOn: "yes" })`), true);
  assert.equal(invalid(`wx.setScreenBrightness({ value: 2 })`), true);
  assert.equal(invalid(`wx.setScreenBrightness({ value: "0.5" })`), true);
});

test("wx.exitMiniProgram settles through callbacks and Promise", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__exited = "pending";
    wx.exitMiniProgram({
      success: function (result) { globalThis.__exited = { ok: true, result: result }; },
      fail: function (error) { globalThis.__exited = { ok: false, error: error }; },
    });
  `);
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "wx.exitMiniProgram");
  assert.deepEqual(request?.payload.params, {});
  h.respond(String(request?.payload.id), { ok: true, result: {} });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__exited`)), { ok: true, result: {} });
});

test("wx.restartMiniProgram posts the path and settles through callbacks", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__restarted = "pending";
    wx.restartMiniProgram({
      path: "/pages/about/about?x=1",
      success: function (result) { globalThis.__restarted = { ok: true, result: result }; },
      fail: function (error) { globalThis.__restarted = { ok: false, error: error }; },
    });
  `);
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "wx.restartMiniProgram");
  assert.deepEqual(request?.payload.params, { path: "/pages/about/about?x=1" });
  h.respond(String(request?.payload.id), { ok: true, result: {} });
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__restarted`)), { ok: true, result: {} });

  const missing = h.engine.evaluate(`wx.restartMiniProgram({})`, "bad.js");
  assert.equal(missing.ok, false);

  h.evaluate(`
    globalThis.__badRestart = null;
    try { wx.restartMiniProgram({}); } catch (error) { globalThis.__badRestart = error; }
  `);
  assert.equal(
    plain(h.read<{ code: string }>(`globalThis.__badRestart`)).code,
    "API_INVALID_ARGUMENT",
  );
});

test("route listeners observe load and unload with the page query", async () => {
  const h = createHarness();
  definePage(h, "pages/index/index", `{ data: {} }`);
  h.evaluate(`
    globalThis.__routes = [];
    function record(tag) {
      return function (event) {
        globalThis.__routes.push({ tag: tag, path: event.path, x: event.query.x, pageId: event.pageId });
      };
    }
    globalThis.__onBeforePageLoad = record("beforePageLoad");
    globalThis.__onAfterPageLoad = record("afterPageLoad");
    globalThis.__onAppRoute = record("appRoute");
    globalThis.__onAppRouteDone = record("appRouteDone");
    globalThis.__onBeforePageUnload = record("beforePageUnload");
    globalThis.__onAfterPageUnload = record("afterPageUnload");
    wx.onBeforePageLoad(__onBeforePageLoad);
    wx.onAfterPageLoad(__onAfterPageLoad);
    wx.onAppRoute(__onAppRoute);
    wx.onAppRouteDone(__onAppRouteDone);
    wx.onBeforePageUnload(__onBeforePageUnload);
    wx.onAfterPageUnload(__onAfterPageUnload);
  `);

  const opened = h.read<{ ok: boolean }>(`__qchatNavigate("open", "pages/index/index", { x: "1" }, "p1", {})`);
  assert.equal(opened.ok, true);
  await settle();

  const loaded = plain(h.read<Array<Record<string, unknown>>>("__routes"));
  assert.deepEqual(loaded.map((entry) => entry.tag), ["beforePageLoad", "afterPageLoad", "appRoute", "appRouteDone"]);
  assert.equal(loaded[0]?.path, "pages/index/index");
  assert.equal(loaded[0]?.x, "1");

  h.read(`__qchatClosePage("p1")`);
  const all = plain(h.read<Array<Record<string, unknown>>>("__routes"));
  assert.deepEqual(all.map((entry) => entry.tag).slice(-2), ["beforePageUnload", "afterPageUnload"]);
  assert.equal(all.at(-1)?.pageId, "p1");

  h.evaluate(`
    globalThis.__routes = [];
    wx.offBeforePageLoad(__onBeforePageLoad);
    wx.offAfterPageLoad(__onAfterPageLoad);
    wx.offAppRoute(__onAppRoute);
    wx.offAppRouteDone(__onAppRouteDone);
    wx.offBeforePageUnload(__onBeforePageUnload);
    wx.offAfterPageUnload(__onAfterPageUnload);
  `);
  h.read(`__qchatNavigate("open", "pages/index/index", {}, "p2", {})`);
  await settle();
  assert.deepEqual(plain(h.read<Array<Record<string, unknown>>>("__routes")), []);
});

test("lazy-load, audio-interruption and API-category listeners settle", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__lazy = [];
    globalThis.__audio = [];
    globalThis.__categories = [];
    wx.onLazyLoadError(function (event) { globalThis.__lazy.push(event); });
    wx.onAudioInterruptionBegin(function () { globalThis.__audio.push("begin"); });
    wx.onAudioInterruptionEnd(function () { globalThis.__audio.push("end"); });
    wx.onApiCategoryChange(function (event) { globalThis.__categories.push(event.apiCategory); });
  `);

  h.read(`__qchatLazyLoadError({ packageName: "sub", message: "download failed" })`);
  h.read(`__qchatAudioInterruption("begin")`);
  h.read(`__qchatAudioInterruption("end")`);
  h.read(`__qchatApiCategory("nativeFunctionalPage")`);

  assert.deepEqual(plain(h.read("__lazy")), [{ packageName: "sub", message: "download failed" }]);
  assert.deepEqual(plain(h.read("__audio")), ["begin", "end"]);
  assert.deepEqual(plain(h.read("__categories")), ["nativeFunctionalPage"]);
  assert.equal(h.read<string>("wx.getApiCategory()"), "nativeFunctionalPage");

  h.evaluate(`
    wx.offLazyLoadError();
    wx.offAudioInterruptionBegin();
    wx.offAudioInterruptionEnd();
    wx.offApiCategoryChange();
  `);
  h.read(`__qchatApiCategory("default")`);
  assert.deepEqual(plain(h.read("__categories")), ["nativeFunctionalPage"]);
});

test("idle callbacks receive a deadline and can be cancelled", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__idle = [];
    globalThis.__idleId = wx.requestIdleCallback(function (deadline) {
      globalThis.__idle.push({ didTimeout: deadline.didTimeout, remaining: deadline.timeRemaining() >= 0 });
    }, { timeout: 20 });
    globalThis.__cancelled = [];
    var handle = wx.requestIdleCallback(function () { globalThis.__cancelled.push(true); });
    wx.cancelIdleCallback(handle);
  `);

  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(plain(h.read("__idle")), [{ didTimeout: false, remaining: true }]);
  assert.deepEqual(plain(h.read("__cancelled")), []);
});

test("performance marks, measures and observers stay inside the engine", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__seen = [];
    globalThis.__lists = [];
    globalThis.__perf = wx.getPerformance();
    globalThis.__observer = __perf.createObserver(function (list) {
      globalThis.__seen.push(list.getEntries()[0].name);
      globalThis.__lists.push({
        all: list.getEntries().length,
        byType: list.getEntriesByType("mark").length,
        byName: list.getEntriesByName("boot").length,
        byOtherType: list.getEntriesByName("boot", "measure").length,
      });
    });
    __observer.observe({ entryTypes: ["mark"] });
    __perf.mark("boot");
    __perf.measure("span", 2, 7);
  `);

  assert.equal(h.read<number>("__perf.getEntriesByType('mark').length"), 1);
  const span = h.read<{ startTime: number; duration: number; entryType: string }>("__perf.getEntriesByName('span')[0]");
  assert.equal(span.startTime, 2);
  assert.equal(span.duration, 5);
  assert.equal(span.entryType, "measure");
  assert.deepEqual(plain(h.read("__seen")), ["boot"]);
  assert.deepEqual(plain(h.read("__lists")), [
    { all: 1, byType: 1, byName: 1, byOtherType: 0 },
  ]);

  h.evaluate(`__observer.disconnect(); __perf.mark("after");`);
  assert.deepEqual(plain(h.read("__seen")), ["boot"]);

  h.evaluate(`__perf.clearMarks();`);
  assert.equal(h.read<number>("__perf.getEntriesByType('mark').length"), 0);
});

test("wx.reportPerformance records the measure and posts one request", async () => {
  const h = createHarness();
  h.evaluate(`wx.reportPerformance("fcp", 120, { page: "index" });`);

  const request = h.messages.at(-1);
  assert.equal(request?.kind, "bridge.request");
  assert.equal(request?.payload.method, "wx.reportPerformance");
  assert.deepEqual(request?.payload.params, { id: "fcp", value: 120, dimensions: { page: "index" } });

  const entry = h.read<{ entryType: string; name: string; duration: number }>(
    "wx.getPerformance().getEntriesByName('fcp')[0]",
  );
  assert.equal(entry.entryType, "measure");
  assert.equal(entry.duration, 120);

  h.respond(String(request?.payload.id), { ok: true, result: {} });
  await settle();
  assert.equal(
    h.read<boolean>(`(function () {
      try { wx.reportPerformance("", 1); return false; }
      catch (error) { return error.code === "API_INVALID_ARGUMENT"; }
    })()`),
    true,
  );
});

test("wx.env and the renderer probes come from the host", () => {
  const h = createHarness();
  assert.equal(h.read<{ USER_DATA_PATH: string }>("wx.env").USER_DATA_PATH, "qchat://usr");
  const skyline = h.read<{ isSupported: boolean; reason: string }>("wx.getSkylineInfoSync()");
  assert.equal(skyline.isSupported, false);
  assert.equal(typeof skyline.reason, "string");
});

test("wx.getRendererUserAgent settles with the host user agent", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__ua = null;
    wx.getRendererUserAgent({
      success: function (res) { globalThis.__ua = res.userAgent; },
    });
  `);
  const message = h.messages.at(-1);
  assert.equal(message?.payload.method, "wx.getRendererUserAgent");
  h.respond(String(message?.payload.id), {
    ok: true,
    result: { userAgent: "Mozilla/5.0 (Linux; Android 14) QChat" },
  });
  await settle();
  assert.equal(h.read("__ua"), "Mozilla/5.0 (Linux; Android 14) QChat");
});

test("referrer and preload APIs validate and post their request", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__posts = [];
    wx.postMessageToReferrerPage({ data: { hello: "world" } });
    wx.preloadWebview({ num: 2 });
    globalThis.__task = wx.preDownloadSubpackage({ packageType: "subpackage", name: "sub", fail: function (error) { globalThis.__taskFail = error; } });
  `);

  const referrer = h.messages.at(-3);
  assert.equal(referrer?.payload.method, "wx.postMessageToReferrerPage");
  assert.deepEqual(referrer?.payload.params, { data: { hello: "world" } });
  const preload = h.messages.at(-2);
  assert.equal(preload?.payload.method, "wx.preloadWebview");
  assert.deepEqual(preload?.payload.params, { num: 2 });
  const task = h.messages.at(-1);
  assert.equal(task?.payload.method, "wx.preDownloadSubpackage");
  assert.equal(h.read<string>("typeof __task.onProgressUpdate"), "function");

  h.respond(String(task?.payload.id), { ok: false, error: { code: "API_UNSUPPORTED", message: "not available" } });
  await settle();
  assert.equal(h.read<{ code: string }>("__taskFail").code, "API_UNSUPPORTED");
  assert.equal(
    h.read<boolean>(`(function () {
      try { wx.postMessageToReferrerPage({}); return false; }
      catch (error) { return error.code === "API_INVALID_ARGUMENT"; }
    })()`),
    true,
  );
});

test("log managers write tagged lines and apply their filters", () => {
  const h = createHarness();
  h.evaluate(`
    var manager = wx.getLogManager();
    manager.log("plain", { a: 1 });
    manager.info("info-line");
    manager.warn("warn-line");
    manager.debug("debug-line");
    var realtime = wx.getRealtimeLogManager();
    realtime.setFilterMsg("keep");
    realtime.info("dropped-by-filter");
    realtime.info("keep-me");
    var tagged = realtime.tag("network");
    tagged.error("boom");
    tagged.addFilterMsg("kept");
    tagged.warn("kept after add");
    tagged.warn("dropped again");
  `);
  assert.deepEqual(
    h.logs.map((entry) => `${entry.level}:${entry.values.join(" ")}`),
    [
      'log:plain {"a":1}',
      "log:info-line",
      "warn:warn-line",
      "log:debug-line",
      "log:keep-me",
      "error:[network] boom",
      "warn:[network] kept after add",
    ],
  );
  const state = h.read<{ startTime: number; runtimeVersion: string; pageRoute: string }>(
    "wx.getRealtimeLogManager().getCurrentState()",
  );
  assert.equal(typeof state.startTime, "number");
  assert.equal(state.runtimeVersion, "");
  assert.equal(state.pageRoute, "");
});
