import assert from "node:assert/strict";
import { test } from "node:test";
import { createNodeEngine, SDK_SOURCE } from "../src/index.js";

interface SdkMessage {
  kind: string;
  payload: Record<string, unknown>;
}

interface Harness {
  engine: ReturnType<typeof createNodeEngine>;
  messages: SdkMessage[];
  store: Map<string, string>;
  host: Record<string, unknown>;
  evaluate(source: string): void;
  read<T>(expression: string): T;
  respond(id: string, response: Record<string, unknown>): void;
}

function createHarness(): Harness {
  const engine = createNodeEngine();
  const messages: SdkMessage[] = [];
  const store = new Map<string, string>();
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
      if (method === "wx.getStorageSync") {
        const raw = store.get(String(params.key));
        return JSON.stringify({ ok: true, result: raw === undefined ? "" : (JSON.parse(raw) as unknown) });
      }
      if (method === "wx.getSystemInfoSync") {
        return JSON.stringify({ ok: true, result: { theme: "dark", SDKVersion: "3.18.1", windowWidth: 390, windowHeight: 844 } });
      }
      if (method === "wx.getWindowInfo") {
        return JSON.stringify({ ok: true, result: { windowWidth: 390, windowHeight: 844 } });
      }
      if (method === "wx.getDeviceInfo") {
        return JSON.stringify({ ok: true, result: { platform: "android", model: "Phone" } });
      }
      if (method === "wx.getDeviceBenchmarkInfo") {
        return JSON.stringify({ ok: true, result: { benchmarkLevel: 30, modelLevel: 2 } });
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
      if (method === "qchat.fs") {
        const op = params.op;
        const filePath = String(params.path ?? params.filePath ?? params.dirPath ?? params.tempFilePath ?? "");
        if (op === "writeFileSync" || op === "appendFileSync") {
          const bytes = Buffer.from(String(params.dataBase64 ?? ""), "base64");
          const previous = op === "appendFileSync" ? Buffer.from(store.get(`fs:${filePath}`) ?? "", "base64") : Buffer.alloc(0);
          store.set(`fs:${filePath}`, Buffer.concat([previous, bytes]).toString("base64"));
          return JSON.stringify({ ok: true, result: {} });
        }
        if (op === "readFileSync") {
          const raw = store.get(`fs:${filePath}`);
          if (raw === undefined) return JSON.stringify({ ok: false, error: { code: "API_FAILED", message: "missing" } });
          return JSON.stringify({ ok: true, result: { dataBase64: raw } });
        }
        if (op === "readdirSync") {
          return JSON.stringify({ ok: true, result: { files: ["a.txt", "b.txt"] } });
        }
        if (op === "statSync" || op === "fstatSync") {
          return JSON.stringify({ ok: true, result: { stat: { mode: 0o100644, size: 3, lastAccessedTime: 1, lastModifiedTime: 2 } } });
        }
        if (op === "unlinkSync") {
          store.delete(`fs:${filePath}`);
          return JSON.stringify({ ok: true, result: {} });
        }
        return JSON.stringify({ ok: false, error: { code: "API_UNSUPPORTED", message: "no" } });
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
    store,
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

interface BridgeRequest {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

/** Bridge requests the page posted, in order. */
function bridgeRequests(h: Harness): BridgeRequest[] {
  const out: BridgeRequest[] = [];
  for (const message of h.messages) {
    if (message.kind !== "bridge.request") continue;
    const id = message.payload.id;
    const method = message.payload.method;
    if (typeof id !== "string" || typeof method !== "string") continue;
    const params = message.payload.params;
    out.push({ id, method, params: params && typeof params === "object" ? (params as Record<string, unknown>) : {} });
  }
  return out;
}

/** Answer the newest request for one method; returns false when none is left. */
function answer(h: Harness, method: string, result: unknown): boolean {
  const requests = bridgeRequests(h).filter((entry) => entry.method === method);
  const request = requests[requests.length - 1];
  if (!request) return false;
  h.respond(request.id, { ok: true, result });
  return true;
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
  const params = request?.payload.params as Record<string, unknown>;
  const { taskId, ...rest } = params;
  assert.match(taskId as string, /^r[0-9]+$/);
  assert.deepEqual(rest, {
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

  h.evaluate(`wx.hideToast();`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, {});

  h.evaluate(`wx.showModal({ title: "Delete?", content: "Sure?", showCancel: false });`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, { title: "Delete?", content: "Sure?", showCancel: false });

  h.evaluate(`wx.showModal({ content: "Body", confirmText: "Delete", cancelText: "Keep" });`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, { content: "Body", confirmText: "Delete", cancelText: "Keep" });

  h.evaluate(`wx.showActionSheet({ itemList: ["Copy", "Share"], itemColor: "#ff0000", alertText: "Pick one" });`);
  assert.deepEqual(h.messages.at(-1)?.payload.params, {
    itemList: ["Copy", "Share"],
    itemColor: "#ff0000",
    alertText: "Pick one",
  });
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

test("wx.getApiCategory reports the single default context and the change listeners accept functions", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__category = wx.getApiCategory();
    globalThis.__categoryCalls = 0;
    globalThis.__categoryListener = function () { __categoryCalls += 1; };
    wx.onApiCategoryChange(__categoryListener);
    wx.onApiCategoryChange(__categoryListener);
    wx.offApiCategoryChange(__categoryListener);
    wx.offApiCategoryChange(__categoryListener);
    wx.offApiCategoryChange();
    globalThis.__categoryBadOn = "pending";
    globalThis.__categoryBadOff = "pending";
    try { wx.onApiCategoryChange("nope"); } catch (error) { __categoryBadOn = error.code; }
    try { wx.offApiCategoryChange("nope"); } catch (error) { __categoryBadOff = error.code; }
    wx.offApiCategoryChange();
  `);
  assert.equal(h.read("__category"), "default");
  // QChat has one context and never delivers a category change.
  assert.equal(h.read("__categoryCalls"), 0);
  assert.equal(h.read("__categoryBadOn"), "API_INVALID_ARGUMENT");
  assert.equal(h.read("__categoryBadOff"), "API_INVALID_ARGUMENT");
  assert.equal(h.messages.length, 0, "the API category stays inside the engine");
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

test("the audio surface is a real context over the host player", () => {
  const h = createHarness();
  assert.equal(
    h.read<string>(
      `(function () {
        var context = wx.createInnerAudioContext();
        var names = ["play", "pause", "stop", "seek", "destroy", "onCanplay", "onPlay", "onPause", "onStop", "onEnded", "onTimeUpdate", "onError", "onSeeking", "onSeeked", "onWaiting"];
        for (var index = 0; index < names.length; index += 1) {
          if (typeof context[names[index]] !== "function") return "missing " + names[index];
        }
        var manager = wx.getBackgroundAudioManager();
        if (typeof manager.play !== "function") return "missing background play";
        if (manager !== wx.getBackgroundAudioManager()) return "background manager is not stable";
        return "ok";
      })()`,
    ),
    "ok",
  );
  assert.equal(
    h.read<string>(
      `(function () {
        var manager = wx.getFileSystemManager();
        var names = ["readFile", "writeFile", "writeFileSync", "open", "stat", "readdir", "unzip", "readZipEntry", "getSavedFileList", "saveFile"];
        for (var index = 0; index < names.length; index += 1) {
          if (typeof manager[names[index]] !== "function") return "missing " + names[index];
        }
        return "ok";
      })()`,
    ),
    "ok",
  );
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

test("the legacy global socket APIs operate on the last socket task", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__events = [];
    globalThis.__sent = null;
    globalThis.__socket = wx.connectSocket({ url: "wss://api.example.com/ws" });
    wx.onSocketOpen(function () { __events.push("open"); });
    wx.onSocketMessage(function (event) { __events.push({ message: event.data }); });
    wx.onSocketClose(function (event) { __events.push({ close: event.code }); });
    wx.onSocketError(function (event) { __events.push({ error: event.message }); });
  `);
  const connect = h.messages.at(-1);
  assert.equal(connect?.payload.method, "wx.connectSocket");
  const taskId = (connect?.payload.params as Record<string, unknown>).taskId as string;

  h.engine.call("__qchatTaskEvent", [taskId, "open", "{}"]);
  h.engine.call("__qchatTaskEvent", [taskId, "message", JSON.stringify({ data: "hi", isBinary: false })]);
  assert.deepEqual(plain(h.read("__events")), ["open", { message: "hi" }]);

  h.evaluate(`wx.sendSocketMessage({
    data: "ping",
    success: function () { __events.push("sent"); },
  });`);
  const send = h.messages.at(-1);
  assert.equal(send?.payload.method, "qchat.task");
  assert.deepEqual(send?.payload.params, { taskId, op: "send", data: "ping" });
  h.respond(String(send?.payload.id), { ok: true, result: null });
  await settle();
  assert.equal(h.read<unknown[]>("__events").at(-1), "sent");

  h.evaluate(`wx.closeSocket({ code: 1001, reason: "bye" });`);
  const close = h.messages.at(-1);
  assert.deepEqual(close?.payload.params, { taskId, op: "close", code: 1001, reason: "bye" });
  h.respond(String(close?.payload.id), { ok: true, result: null });
  await settle();

  // The last task is cleared, so a send after close fails honestly.
  const before = h.messages.length;
  h.evaluate(`
    globalThis.__failure = null;
    globalThis.__late = wx.sendSocketMessage({
      data: "late",
      fail: function (error) { __failure = error; },
    });
  `);
  await settle();
  assert.deepEqual(plain(h.read("__failure")), { code: "API_FAILED", message: "No socket is open." });
  assert.equal(h.messages.length, before);
});

test("a global socket call without an open socket rejects instead of posting", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__failure = null;
    globalThis.__done = false;
    wx.sendSocketMessage({
      data: "x",
      fail: function (error) { __failure = error; },
      complete: function () { __done = true; },
    });
  `);
  await settle();
  assert.deepEqual(plain(h.read("__failure")), { code: "API_FAILED", message: "No socket is open." });
  assert.equal(h.read("__done"), true);
  // A local rejection never reaches the host.
  assert.equal(h.messages.length, 0);

  h.evaluate(`
    globalThis.__closeFailure = null;
    wx.closeSocket({ fail: function (error) { __closeFailure = error; } });
  `);
  await settle();
  assert.deepEqual(plain(h.read("__closeFailure")), { code: "API_FAILED", message: "No socket is open." });
});

test("request returns a RequestTask with headers, chunks and abort", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__headers = null;
    globalThis.__chunk = null;
    globalThis.__request = wx.request({
      url: "https://api.example.com/data",
      enableChunked: true,
      success: function () { __chunk = "success"; },
    });
    __request.onHeadersReceived(function (event) { __headers = event.header; });
    __request.onChunkReceived(function (event) {
      var view = new Uint8Array(event.data);
      globalThis.__bytes = [view[0], view[1]];
    });
  `);
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "wx.request");
  const params = request?.payload.params as Record<string, unknown>;
  const taskId = params.taskId as string;
  assert.match(taskId, /^r[0-9]+$/);
  assert.equal(params.enableChunked, true);

  h.engine.call("__qchatTaskEvent", [taskId, "headersReceived", JSON.stringify({ header: { "x-trace": "t" } })]);
  assert.deepEqual(plain(h.read("__headers")), { "x-trace": "t" });

  h.engine.call("__qchatTaskEvent", [taskId, "chunkReceived", JSON.stringify({ data: "aGk=" })]);
  assert.deepEqual(plain(h.read("__bytes")), [104, 105]);

  // Header listeners are a list: a second subscriber is added, and off removes
  // only the callback it names.
  h.evaluate(`
    globalThis.__removed = 0;
    globalThis.__other = function () { __removed += 1; };
    __request.onHeadersReceived(__other);
  `);
  h.engine.call("__qchatTaskEvent", [taskId, "headersReceived", JSON.stringify({ header: {} })]);
  assert.equal(h.read("__removed"), 1);
  h.evaluate(`__request.offHeadersReceived(__other);`);
  h.engine.call("__qchatTaskEvent", [taskId, "headersReceived", JSON.stringify({ header: {} })]);
  assert.equal(h.read("__removed"), 1);

  h.evaluate(`__request.abort();`);
  const abort = h.messages.at(-1);
  assert.equal(abort?.payload.method, "qchat.task");
  assert.deepEqual(abort?.payload.params, { taskId, op: "abort" });

  // Aborting ends the task locally, so a late event is refused.
  const late = h.engine.call("__qchatTaskEvent", [taskId, "message", "{}"]);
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

test("createBufferURL turns bytes into a typed data URL and revoke validates", () => {
  const h = createHarness();

  // A GIF89a signature is enough to pick the image type.
  const url = h.read<string>(
    `wx.createBufferURL(new Uint8Array([71, 73, 70, 56, 57, 97, 1, 0]).buffer)`,
  );
  assert.match(url, /^data:image\/gif;base64,/);
  const encoded = url.slice("data:image/gif;base64,".length);
  const roundTrip = h.read<number[]>(
    `Array.from(new Uint8Array(wx.base64ToArrayBuffer(${JSON.stringify(encoded)})))`,
  );
  assert.deepEqual(plain(roundTrip), [71, 73, 70, 56, 57, 97, 1, 0]);

  // Unknown bytes are still a real URL, just a generic binary type.
  assert.match(
    h.read<string>(`wx.createBufferURL(new Uint8Array([1, 2, 3]).buffer)`),
    /^data:application\/octet-stream;base64,/,
  );

  h.evaluate(`wx.revokeBufferURL("data:image/gif;base64,AA==");`);
  // An invalid argument throws the typed error a page catches, like the other
  // sync APIs; the engine must not swallow it into a generic script error.
  h.evaluate(`
    globalThis.__revokeError = null;
    try { wx.revokeBufferURL(""); } catch (error) { globalThis.__revokeError = error; }
  `);
  const caught = h.read<{ code: string; message: string } | null>("__revokeError");
  assert.equal(caught?.code, "API_INVALID_ARGUMENT");
  assert.match(caught?.message ?? "", /url must be a non-empty string/);
});

test("wx.env exposes the documented user data path", () => {
  const h = createHarness();
  assert.equal(h.read("wx.env.USER_DATA_PATH"), "wxfile://usr");
  // The value is a plain path string a page can join to a file name.
  assert.equal(h.read(`wx.env.USER_DATA_PATH + "/hello.txt"`), "wxfile://usr/hello.txt");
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

test("createAnimation records the 2D/3D transform and offset methods", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__anim = wx.createAnimation()
      .translate3d(1, 2, 3)
      .rotate3d(1, 0, 0, 45)
      .scale3d(2, 2, 2)
      .scaleZ(3)
      .skew(10, 20)
      .matrix(1, 0, 0, 1, 5, 6)
      .matrix3d(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1)
      .left(4).right(5).top(6).bottom(7)
      .step()
      .export();
  `);
  await settle();
  const anim = h.read<{ actions: Array<{ animates: Array<{ type: string; args: number[] }> }> }>("__anim");
  const types = plain(anim.actions[0].animates.map((entry) => entry.type));
  assert.deepEqual(types, [
    "translate3d", "rotate3d", "scale3d", "scaleZ", "skew",
    "matrix", "matrix3d", "left", "right", "top", "bottom",
  ]);
  assert.deepEqual(plain(anim.actions[0].animates[1].args), [1, 0, 0, 45]);
  assert.deepEqual(plain(anim.actions[0].animates[5].args), [1, 0, 0, 1, 5, 6]);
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
  // The observer reads the host window (390x844), not the DOM.
  assert.equal(h.read("__media"), true);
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

test("createMediaQueryObserver evaluates descriptors and follows view resizes", async () => {
  const h = createHarness();
  definePage(
    h,
    "pages/media/media",
    `{
      onLoad: function () {
        globalThis.__mediaEvents = [];
        var events = globalThis.__mediaEvents;
        function listener(name) {
          return function (result) { events.push(name + ":" + result.matches); };
        }
        var observer = this.createMediaQueryObserver();
        globalThis.__mediaObserver = observer;
        observer.observe(
          { minWidth: 380, maxWidth: 400, minHeight: 800, maxHeight: 900, orientation: "portrait" },
          listener("box")
        );
        observer.observe({ orientation: "landscape" }, listener("landscape"));
        observer.observe({ width: 390, height: 844 }, listener("exact"));
      },
      onResize: function () {}
    }`,
  );
  assert.equal(h.engine.call("__qchatOpenPage", ["pages/media/media", {}, "p1", {}]).ok, true);
  // The window starts at 390x844 as measured by the host.
  assert.deepEqual(plain(h.read("__mediaEvents")), ["box:true", "landscape:false", "exact:true"]);

  // The view reports the rotated size; every live observer re-evaluates.
  assert.equal(
    h.engine.call("__qchatPageLifecycle", ["onResize", { size: { windowWidth: 900, windowHeight: 400 } }]).ok,
    true,
  );
  assert.deepEqual(plain(h.read("__mediaEvents")), [
    "box:true", "landscape:false", "exact:true",
    "box:false", "landscape:true", "exact:false",
  ]);

  // A size that produces the same matches does not repeat the callback.
  h.engine.call("__qchatPageLifecycle", ["onResize", { size: { windowWidth: 900, windowHeight: 400 } }]);
  assert.equal(plain(h.read<string[]>("__mediaEvents")).length, 6);

  // disconnect removes the observer from resize handling.
  h.evaluate("__mediaObserver.disconnect();");
  h.engine.call("__qchatPageLifecycle", ["onResize", { size: { windowWidth: 390, windowHeight: 844 } }]);
  assert.equal(plain(h.read<string[]>("__mediaEvents")).length, 6);
});

test("WeChat client, plugin and referrer APIs refuse instead of faking", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__wechatOnly = {};
    try { wx.getPluginUpdateManager({ pluginId: "wx123" }); } catch (error) { __wechatOnly.plugin = error.code; }
    try { wx.postMessageToReferrerPage({ extraData: { ok: 1 } }); } catch (error) { __wechatOnly.referrer = error.code; }
    globalThis.__updateWeChatApp = { phase: "pending" };
    wx.updateWeChatApp({
      success: function () { __updateWeChatApp.phase = "success"; },
      fail: function (error) { __updateWeChatApp.phase = "fail"; __updateWeChatApp.code = error.code; },
      complete: function (error) { __updateWeChatApp.complete = error && error.code; }
    });
    globalThis.__updatePromise = "pending";
    wx.updateWeChatApp().then(
      function () { __updatePromise = "resolved"; },
      function (error) { __updatePromise = error.code; }
    );
  `);
  await settle();
  assert.deepEqual(plain(h.read("__wechatOnly")), { plugin: "API_UNSUPPORTED", referrer: "API_UNSUPPORTED" });
  assert.deepEqual(plain(h.read("__updateWeChatApp")), {
    phase: "fail",
    code: "API_UNSUPPORTED",
    complete: "API_UNSUPPORTED",
  });
  assert.equal(h.read("__updatePromise"), "API_UNSUPPORTED");
  assert.equal(h.messages.length, 0, "an unsupported API must not invent a bridge call");
});

test("requestAnimationFrame runs once and cancelAnimationFrame stops the frame", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__frames = [];
    var keep = requestAnimationFrame(function (timestamp) {
      globalThis.__frames.push(typeof timestamp);
    });
    var drop = requestAnimationFrame(function () {
      globalThis.__frames.push("cancelled frame ran");
    });
    cancelAnimationFrame(drop);
  `);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(plain(h.read("__frames")), ["number"]);
});

test("page and component instances expose getPageId and a media query observer", () => {
  const h = createHarness();
  definePage(
    h,
    "pages/a/a",
    `{ onLoad: function () {
        globalThis.__pageId = this.getPageId();
        globalThis.__pageMedia = typeof this.createMediaQueryObserver;
      } }`,
  );
  const opened = h.engine.call("__qchatOpenPage", ["pages/a/a", {}, "p1", {}]);
  assert.equal(opened.ok, true);
  assert.equal(h.read("__pageId"), "p1");
  assert.equal(h.read("__pageMedia"), "function");
});

test("a component answers hasBehavior, selectOwnerComponent and error", () => {
  const h = createHarness();
  h.host.currentRoute = "comp-parent";
  h.evaluate(`
    globalThis.__shared = Behavior({ data: { shared: true } });
    Component({
      behaviors: [__shared],
      methods: {
        describe: function () {
          globalThis.__hasBehavior = this.hasBehavior(__shared);
          globalThis.__componentPage = this.getPageId();
          var owner = this.selectOwnerComponent();
          globalThis.__ownerPath = owner ? owner.path : null;
        },
        boom: function () { throw new Error("method failed"); },
      },
      error: function (error) { globalThis.__componentError = error.message; },
    });
  `);
  h.host.currentRoute = "comp-child";
  h.evaluate(`
    Component({
      methods: {
        describe: function () {
          var owner = this.selectOwnerComponent();
          globalThis.__childOwner = owner ? owner.path : null;
        },
      },
    });
  `);
  h.host.currentRoute = "";

  assert.equal(
    h.engine.call("__qchatComponentMount", [JSON.stringify({ key: "p1:0.1#c.1", path: "comp-parent", props: {} })]).ok,
    true,
  );
  assert.equal(
    h.engine.call("__qchatComponentMount", [JSON.stringify({ key: "p1:0.1#c.1#c.2", path: "comp-child", props: {} })]).ok,
    true,
  );
  assert.equal(
    h.engine.call("__qchatComponentDeliver", [JSON.stringify({ key: "p1:0.1#c.1", handler: "describe", event: {} })]).ok,
    true,
  );
  assert.equal(
    h.engine.call("__qchatComponentDeliver", [JSON.stringify({ key: "p1:0.1#c.1#c.2", handler: "describe", event: {} })]).ok,
    true,
  );
  assert.equal(h.read("__hasBehavior"), true);
  assert.equal(h.read("__componentPage"), "p1");
  assert.equal(h.read("__ownerPath"), null);
  assert.equal(h.read("__childOwner"), "comp-parent");

  const failed = h.engine.call("__qchatComponentDeliver", [JSON.stringify({ key: "p1:0.1#c.1", handler: "boom", event: {} })]);
  assert.equal(failed.ok, false);
  assert.equal(h.read("__componentError"), "method failed");
});

test("groupSetData coalesces page setData calls into one render update", () => {
  const h = createHarness();
  definePage(
    h,
    "pages/group/group",
    `{
      data: { a: 0, b: 0 },
      onTap: function () {
        var self = this;
        this.groupSetData(function () {
          self.setData({ a: 1 });
          self.setData({ b: 2 }, function () { globalThis.__groupCallbacks.push("first"); });
        });
        this.groupSetData(function () {
          self.setData({ a: 3 }, function () { globalThis.__groupCallbacks.push("second"); });
        });
      }
    }`,
  );
  assert.equal(h.engine.call("__qchatOpenPage", ["pages/group/group", {}, "p1"]).ok, true);
  h.evaluate("globalThis.__groupCallbacks = [];");
  assert.equal(h.messages.filter((message) => message.kind === "page.setData").length, 0);

  assert.equal(h.engine.call("__qchatDeliver", [JSON.stringify({ handler: "onTap" })]).ok, true);
  const updates = h.messages.filter((message) => message.kind === "page.setData");
  assert.equal(updates.length, 2, "one render update per group");
  assert.deepEqual(plain(updates[0]?.payload.patch), { a: 1, b: 2 });
  assert.deepEqual(plain(updates[1]?.payload.patch), { a: 3 });
  assert.deepEqual(plain(h.read("getCurrentPages()[0].data")), { a: 3, b: 2 });
  assert.deepEqual(plain(h.read("globalThis.__groupCallbacks")), ["first", "second"]);

  const failed = h.engine.evaluate(
    `(function () {
      try { getCurrentPages()[0].groupSetData(); return "returned"; }
      catch (error) { return error.message; }
    })()`,
    "group.js",
  );
  assert.equal(failed.value, "groupSetData needs a callback");
});

test("component groupSetData posts a single component update", () => {
  const h = createHarness();
  definePage(h, "pages/a/a", `{}`);
  assert.equal(h.engine.call("__qchatOpenPage", ["pages/a/a", {}, "p1"]).ok, true);

  h.host.currentRoute = "comp-group";
  h.evaluate(`
    Component({
      data: { x: 0, y: 0 },
      methods: {
        bump: function () {
          var self = this;
          this.groupSetData(function () {
            self.setData({ x: 1 });
            self.setData({ y: 2 });
          });
        },
      },
    });
  `);
  h.host.currentRoute = "";
  assert.equal(
    h.engine.call("__qchatComponentMount", [JSON.stringify({ key: "p1:0.1#c.9", path: "comp-group", props: {} })]).ok,
    true,
  );
  assert.equal(h.messages.filter((message) => message.kind === "component.setData").length, 0);

  assert.equal(
    h.engine.call("__qchatComponentDeliver", [JSON.stringify({ key: "p1:0.1#c.9", handler: "bump", event: {} })]).ok,
    true,
  );
  const updates = h.messages.filter((message) => message.kind === "component.setData");
  assert.equal(updates.length, 1);
  assert.deepEqual(plain(updates[0]?.payload.data), { x: 1, y: 2 });
});

test("tab bar APIs are either absent or reach the host, never a silent stub", () => {
  const h = createHarness();
  // wx.removeTabBarBadge is the documented regression case: a stub that
  // "succeeds" without touching the host is a fake success. Every API in the
  // same family must either be absent or post a real host request.
  const family = [
    "wx.removeTabBarBadge",
    "wx.setTabBarBadge",
    "wx.showTabBarRedDot",
    "wx.hideTabBarRedDot",
    "wx.showTabBar",
    "wx.hideTabBar",
    "wx.setTabBarItem",
    "wx.setTabBarStyle",
  ];
  for (const name of family) {
    const kind = h.read<string>(`typeof wx[${JSON.stringify(name)}]`);
    if (kind === "undefined") continue;
    assert.equal(kind, "function", `${name} is not callable`);
    const before = h.messages.length;
    try {
      h.evaluate(`wx[${JSON.stringify(name)}]({})`);
    } catch {
      // Argument validation may reject the empty options; the call must still
      // not be a no-op that reports success.
    }
    assert.ok(
      h.messages.length > before,
      `${name} returned without reaching the host (fake success)`,
    );
  }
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

test("wx.getDeviceBenchmarkInfo answers with the host level and reports a failed read", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__bench = { phase: "sync" };
    wx.getDeviceBenchmarkInfo({
      success: function (res) { __bench.success = res; __bench.phase = "success"; },
      complete: function (res) { __bench.complete = res; },
    });
  `);
  // The callback form is asynchronous, like WeChat; nothing lands synchronously.
  assert.equal(h.read<string>("__bench.phase"), "sync");
  await settle();
  assert.deepEqual(plain(h.read("__bench.success")), { benchmarkLevel: 30, modelLevel: 2 });
  assert.deepEqual(plain(h.read("__bench.complete")), { benchmarkLevel: 30, modelLevel: 2 });

  // A host that cannot read the value reaches `fail`, not a fake success.
  const original = h.host.sync as (method: string, paramsJson: string) => string;
  h.host.sync = (method: string, paramsJson: string) =>
    method === "wx.getDeviceBenchmarkInfo"
      ? JSON.stringify({ ok: false, error: { code: "API_FAILED", message: "no benchmark" } })
      : original(method, paramsJson);
  h.evaluate(`
    globalThis.__benchError = {};
    wx.getDeviceBenchmarkInfo({
      success: function (res) { __benchError.success = res; },
      fail: function (error) { __benchError.fail = error; },
      complete: function (res) { __benchError.complete = res; },
    });
  `);
  await settle();
  assert.equal(h.read("__benchError.success"), undefined);
  assert.deepEqual(plain(h.read("__benchError.fail")), { code: "API_FAILED", message: "no benchmark" });
  assert.deepEqual(plain(h.read("__benchError.complete")), { code: "API_FAILED", message: "no benchmark" });
});

test("wx.preloadAssets forwards the asset list and settles on the WebView result", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__preload = { phase: "sync" };
    wx.preloadAssets({
      data: [
        { type: "image", src: "/assets/logo.png" },
        { type: "font", src: "https://example.test/my.woff2" },
      ],
      success: function (res) { __preload.success = res; __preload.phase = "success"; },
      fail: function (error) { __preload.fail = error; },
      complete: function (res) { __preload.complete = res; },
    });
  `);
  // Like WeChat, the callback form is asynchronous.
  assert.equal(h.read("__preload.phase"), "sync");
  await settle();
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "wx.preloadAssets");
  assert.deepEqual(plain(request?.payload.params), {
    data: [
      { type: "image", src: "/assets/logo.png" },
      { type: "font", src: "https://example.test/my.woff2" },
    ],
  });
  h.respond(String(request?.payload.id), { ok: true, result: {} });
  await settle();
  await settle();
  assert.deepEqual(plain(h.read("__preload.success")), {});
  assert.deepEqual(plain(h.read("__preload.complete")), {});
  assert.equal(h.read("__preload.phase"), "success");

  // The first asset the WebView cannot load reaches `fail`, not a fake success.
  h.evaluate(`
    globalThis.__preloadError = {};
    wx.preloadAssets({
      data: [{ type: "image", src: "/assets/missing.png" }],
      success: function (res) { __preloadError.success = res; },
      fail: function (error) { __preloadError.fail = error; },
      complete: function (res) { __preloadError.complete = res; },
    });
  `);
  await settle();
  const failed = h.messages.at(-1);
  h.respond(String(failed?.payload.id), {
    ok: false,
    error: { code: "API_FAILED", message: "The image failed to preload." },
  });
  await settle();
  await settle();
  assert.equal(h.read("__preloadError.success"), undefined);
  assert.deepEqual(plain(h.read("__preloadError.fail")), {
    code: "API_FAILED",
    message: "The image failed to preload.",
  });
  assert.deepEqual(plain(h.read("__preloadError.complete")), {
    code: "API_FAILED",
    message: "The image failed to preload.",
  });

  // A missing or empty list is refused before a bridge request is sent.
  h.evaluate(`
    globalThis.__preloadInvalid = "pending";
    try {
      wx.preloadAssets({});
    } catch (error) {
      __preloadInvalid = error.code;
    }
  `);
  assert.equal(h.read("__preloadInvalid"), "API_INVALID_ARGUMENT");
  assert.equal(h.messages.filter((message) => message.payload.method === "wx.preloadAssets").length, 2);
});

test("wx.getUserCryptoManager fills random bytes from the WebView and refuses the missing key service", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__cryptoSame = wx.getUserCryptoManager() === wx.getUserCryptoManager();
    globalThis.__crypto = { phase: "sync" };
    wx.getUserCryptoManager().getRandomValues({
      length: 6,
      success: function (res) { __crypto.success = wx.arrayBufferToBase64(res.randomValues); __crypto.phase = "success"; },
      fail: function (error) { __crypto.fail = error; },
      complete: function (res) { __crypto.complete = typeof res.randomValues === "object"; },
    });
  `);
  assert.equal(h.read("__cryptoSame"), true);
  // Like WeChat, the callback form is asynchronous.
  assert.equal(h.read("__crypto.phase"), "sync");
  await settle();
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "qchat.cryptoRandom");
  assert.deepEqual(plain(request?.payload.params), { length: 6 });
  h.respond(String(request?.payload.id), { ok: true, result: { randomValues: "AQIDBAUG" } });
  await settle();
  await settle();
  assert.equal(h.read("__crypto.success"), "AQIDBAUG");
  assert.equal(h.read("__crypto.phase"), "success");
  assert.equal(h.read("__crypto.complete"), true);

  // A WebView reply with the wrong byte count fails instead of returning it.
  h.evaluate(`
    globalThis.__cryptoShort = {};
    wx.getUserCryptoManager().getRandomValues({
      length: 6,
      success: function (res) { __cryptoShort.success = wx.arrayBufferToBase64(res.randomValues); },
      fail: function (error) { __cryptoShort.fail = error; },
      complete: function (error) { __cryptoShort.complete = error; },
    });
  `);
  await settle();
  const short = h.messages.at(-1);
  h.respond(String(short?.payload.id), { ok: true, result: { randomValues: "AQID" } });
  await settle();
  await settle();
  assert.equal(h.read("__cryptoShort.success"), undefined);
  assert.deepEqual(plain(h.read("__cryptoShort.fail")), {
    code: "API_FAILED",
    message: "The WebView returned the wrong number of random bytes.",
  });
  assert.deepEqual(plain(h.read("__cryptoShort.complete")), {
    code: "API_FAILED",
    message: "The WebView returned the wrong number of random bytes.",
  });

  // A length outside 1-262144 is refused before the bridge is asked.
  h.evaluate(`
    globalThis.__cryptoInvalid = "pending";
    try {
      wx.getUserCryptoManager().getRandomValues({ length: 0 });
    } catch (error) {
      __cryptoInvalid = error.code;
    }
  `);
  assert.equal(h.read("__cryptoInvalid"), "API_INVALID_ARGUMENT");
  assert.equal(h.messages.filter((message) => message.payload.method === "qchat.cryptoRandom").length, 2);

  // The user encryption key needs WeChat's service, so it fails honestly.
  h.evaluate(`
    globalThis.__cryptoKey = { phase: "sync" };
    wx.getUserCryptoManager().getLatestUserKey({
      success: function () { __cryptoKey.success = true; },
      fail: function (error) { __cryptoKey.fail = error; __cryptoKey.phase = "fail"; },
      complete: function (error) { __cryptoKey.complete = error; },
    });
  `);
  assert.equal(h.read("__cryptoKey.phase"), "sync");
  await settle();
  assert.equal(h.read("__cryptoKey.success"), undefined);
  assert.deepEqual(plain(h.read("__cryptoKey.fail")), {
    code: "API_UNSUPPORTED",
    message: "getLatestUserKey needs WeChat's user encryption key service, which QChat does not have.",
  });
  assert.deepEqual(plain(h.read("__cryptoKey.complete")), {
    code: "API_UNSUPPORTED",
    message: "getLatestUserKey needs WeChat's user encryption key service, which QChat does not have.",
  });
  assert.equal(h.messages.filter((message) => message.payload.method === "qchat.cryptoRandom").length, 2);
});

test("the realtime log manager posts tagged lines with page and filter metadata", () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__rt = wx.getRealtimeLogManager();
    globalThis.__rtSame = __rt === wx.getRealtimeLogManager();
    __rt.info("hello", { n: 1 });
    __rt.warn("w");
    __rt.error("e");
    __rt.in({ route: "pages/home/index" });
    __rt.setFilterMsg("page-home");
    __rt.addFilterMsg("extra");
    __rt.info("with page");
    globalThis.__tag = __rt.tag("order");
    __tag.setFilterMsg("tag-filter");
    __tag.info("id", 7, "state", "paid");
    __tag.error("id", 8);
  `);

  assert.equal(h.read("__rtSame"), true);
  const lines = h.messages.filter((message) => message.kind === "realtimeLog");
  assert.equal(lines.length, 6);
  assert.deepEqual(plain(lines[0]?.payload), {
    level: "info",
    message: 'hello {"n":1}',
    tag: null,
    page: "",
    filterMsg: [],
  });
  assert.equal(lines[1]?.payload.level, "warn");
  assert.equal(lines[2]?.payload.level, "error");
  assert.deepEqual(plain(lines[3]?.payload), {
    level: "info",
    message: "with page",
    tag: null,
    page: "pages/home/index",
    filterMsg: ["page-home", "extra"],
  });
  assert.deepEqual(plain(lines[4]?.payload), {
    level: "info",
    message: "id=7 state=paid",
    tag: "order",
    page: "pages/home/index",
    filterMsg: ["page-home", "extra", "tag-filter"],
  });
  assert.equal(lines[5]?.payload.message, "id=8");

  assert.deepEqual(plain(h.read("__rt.getCurrentState()")), {
    size: 43,
    maxSize: 5120,
    logCount: 6,
    maxLogCount: 200,
  });
});

test("the realtime log manager drops lines past its caps and rejects bad tags", () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__rt = wx.getRealtimeLogManager();
    __rt.info(new Array(6001).join("x"));
    globalThis.__afterBig = __rt.getCurrentState();
    for (var index = 0; index < 300; index += 1) __rt.info("line " + index);
    globalThis.__afterMany = __rt.getCurrentState();
    globalThis.__tagError = null;
    try { __rt.tag(""); } catch (error) { globalThis.__tagError = error; }
    globalThis.__keyError = null;
    try { __rt.tag("ok").info(1, 2); } catch (error) { globalThis.__keyError = error; }
  `);

  assert.equal(plain(h.read<{ logCount: number }>("__afterBig")).logCount, 0);
  assert.equal(plain(h.read<{ logCount: number }>("__afterMany")).logCount, 200);
  assert.equal(h.messages.filter((message) => message.kind === "realtimeLog").length, 200);
  assert.equal(h.read<{ code: string }>("__tagError").code, "API_INVALID_ARGUMENT");
  assert.equal(h.read<{ code: string }>("__keyError").code, "API_INVALID_ARGUMENT");
});

test("getPerformance is one object with a stable origin and a copy-returning buffer", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__perf = wx.getPerformance();
    globalThis.__perfSame = __perf === wx.getPerformance();
    globalThis.__origin = __perf.timeOrigin;
    globalThis.__firstNow = __perf.now();
    globalThis.__secondNow = __perf.now();
    globalThis.__empty = __perf.getEntries();
    __empty.push({ name: "fake" });
    globalThis.__afterPush = __perf.getEntries().length;
  `);

  assert.equal(h.read("__perfSame"), true, "getPerformance keeps one instance");
  assert.ok(Math.abs(Date.now() - h.read<number>("__origin")) < 60000);
  assert.ok(h.read<number>("__firstNow") >= 0);
  assert.ok(h.read<number>("__secondNow") >= h.read<number>("__firstNow"));
  assert.deepEqual(plain(h.read<unknown[]>("__empty")), [{ name: "fake" }]);
  assert.equal(h.read("__afterPush"), 0, "getEntries returns a copy");
});

test("appLaunch, route and firstRender entries carry real navigation timings", async () => {
  const h = createHarness();
  h.evaluate(`globalThis.__log = [];`);
  definePage(h, "pages/a/a", `{ onReady: function () { __log.push("ready"); } }`);
  definePage(h, "pages/b/b", `{}`);

  assert.equal(h.engine.call("__qchatAppLaunch", [{ path: "pages/a/a", query: {}, scene: 1001 }]).ok, true);
  assert.equal(h.engine.call("__qchatOpenPage", ["pages/a/a", {}, "p1"]).ok, true);
  await settle();
  await settle();
  assert.deepEqual(plain(h.read<string[]>("__log")), ["ready"]);

  assert.equal(h.engine.call("__qchatNavigate", ["open", "pages/b/b", {}, "p2"]).ok, true);
  assert.equal(h.engine.call("__qchatBack", [1]).ok, true);

  const entries = plain(h.read<Array<Record<string, unknown>>>("wx.getPerformance().getEntries()"));
  assert.deepEqual(
    entries.map((entry) => `${String(entry.entryType)}:${String(entry.name)}`),
    ["navigation:appLaunch", "render:firstRender", "navigation:route", "navigation:route"],
  );

  const launch = entries[0] ?? {};
  assert.equal(launch.path, "/pages/a/a");
  assert.equal(launch.navigationType, "appLaunch");
  assert.equal(launch.navigationStart, 0);
  assert.equal(launch.startTime, 0);
  assert.ok((launch.duration as number) >= 0);

  const render = entries[1] ?? {};
  assert.equal(render.path, "/pages/a/a");
  assert.ok((render.startTime as number) >= 0);
  assert.ok((render.duration as number) >= 0);

  const opened = entries[2] ?? {};
  assert.equal(opened.path, "/pages/b/b");
  assert.equal(opened.referrerPath, "/pages/a/a");
  assert.equal(opened.navigationType, "navigateTo");
  assert.equal(typeof opened.navigationStart, "number");

  const back = entries[3] ?? {};
  assert.equal(back.path, "/pages/a/a");
  assert.equal(back.referrerPath, "/pages/b/b");
  assert.equal(back.navigationType, "navigateBack");

  assert.deepEqual(
    plain(h.read<Array<Record<string, unknown>>>(
      `wx.getPerformance().getEntriesByType("navigation").map(function (entry) { return entry.name; })`,
    )),
    ["appLaunch", "route", "route"],
  );
  assert.equal(h.read<number>(`wx.getPerformance().getEntriesByName("route").length`), 2);
  assert.equal(h.read<number>(`wx.getPerformance().getEntriesByName("route", "render").length`), 0);
  assert.equal(h.read<number>(`wx.getPerformance().getEntriesByType("render").length`), 1);
  assert.equal(h.read<number>(`wx.getPerformance().getEntriesByType("script").length`), 0);
});

test("evaluateScript entries keep the module and file list the host reports", () => {
  const h = createHarness();

  assert.equal(
    h.engine.call("__qchatRecordScript", [
      JSON.stringify({ moduleName: "APP", fileList: ["app.js"], duration: 4 }),
    ]).ok,
    true,
  );
  assert.equal(
    h.engine.call("__qchatRecordScript", [
      JSON.stringify({ moduleName: "PAGE", fileList: ["pages/a/a.js"], duration: 2 }),
    ]).ok,
    true,
  );
  const invalid = h.engine.call("__qchatRecordScript", ["not-json"]);
  assert.equal((invalid.value as { code?: string }).code, "API_INVALID_ARGUMENT");

  const entries = plain(h.read<Array<Record<string, unknown>>>(
    `wx.getPerformance().getEntriesByName("evaluateScript", "script")`,
  ));
  assert.equal(entries.length, 2);
  assert.equal(entries[0]?.name, "evaluateScript");
  assert.equal(entries[0]?.entryType, "script");
  assert.equal(entries[0]?.moduleName, "APP");
  assert.deepEqual(entries[0]?.fileList, ["app.js"]);
  assert.equal(entries[0]?.duration, 4);
  assert.equal(typeof entries[0]?.startTime, "number");
  assert.equal(entries[1]?.moduleName, "PAGE");
  assert.deepEqual(entries[1]?.fileList, ["pages/a/a.js"]);
  assert.equal(entries[1]?.duration, 2);

  assert.equal(
    h.read<number>(`wx.getPerformance().getEntriesByName("evaluateScript", "render").length`),
    0,
    "an invalid script record adds nothing",
  );
  assert.equal(h.read<number>(`wx.getPerformance().getEntriesByName("missing").length`), 0);
});

test("setBufferSize keeps the newest entries and rejects bad sizes", () => {
  const h = createHarness();
  h.evaluate(`globalThis.__perf = wx.getPerformance();`);
  for (let index = 0; index < 35; index += 1) {
    h.engine.call("__qchatRecordScript", [
      JSON.stringify({ moduleName: "APP", fileList: [], duration: index }),
    ]);
  }

  const durations = (): number[] => plain(
    h.read<number[]>(`__perf.getEntries().map(function (entry) { return entry.duration; })`),
  );

  assert.deepEqual(durations(), Array.from({ length: 30 }, (_, index) => index + 5));
  h.evaluate(`__perf.setBufferSize(2);`);
  assert.deepEqual(durations(), [33, 34]);

  h.evaluate(`__perf.setBufferSize(0);`);
  assert.deepEqual(durations(), []);
  h.evaluate(`__perf.setBufferSize(1);`);
  h.engine.call("__qchatRecordScript", [
    JSON.stringify({ moduleName: "APP", fileList: [], duration: 99 }),
  ]);
  assert.deepEqual(durations(), [99]);

  h.evaluate(`
    globalThis.__sizeErrors = [];
    [-1, "3", NaN].forEach(function (value) {
      try { __perf.setBufferSize(value); __sizeErrors.push(null); }
      catch (error) { __sizeErrors.push(error.code); }
    });
  `);
  assert.deepEqual(plain(h.read<Array<string | null>>("__sizeErrors")), [
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
  ]);
});

test("PerformanceObserver delivers one async batch per type and disconnects", async () => {
  const h = createHarness();
  definePage(h, "pages/a/a", `{}`);
  h.evaluate(`
    globalThis.__batches = [];
    globalThis.__observer = wx.getPerformance().createObserver(function (list) {
      __batches.push({
        entries: list.getEntries().map(function (entry) { return entry.entryType + ":" + entry.name; }),
        byType: list.getEntriesByType("script").length,
        byName: list.getEntriesByName("evaluateScript").length
      });
    });
    globalThis.__supported = __observer.supportedEntryTypes;
    __observer.observe({ type: "script" });
    globalThis.__perf = wx.getPerformance();
  `);

  h.engine.call("__qchatRecordScript", [
    JSON.stringify({ moduleName: "APP", fileList: ["app.js"], duration: 1 }),
  ]);
  h.engine.call("__qchatRecordScript", [
    JSON.stringify({ moduleName: "PAGE", fileList: ["pages/a/a.js"], duration: 1 }),
  ]);
  await settle();
  await settle();

  const batches = plain(h.read<Array<{ entries: string[]; byType: number; byName: number }>>("__batches"));
  assert.equal(batches.length, 1, "two records before the timer are one batch");
  assert.deepEqual(batches[0]?.entries, ["script:evaluateScript", "script:evaluateScript"]);
  assert.equal(batches[0]?.byType, 2);
  assert.equal(batches[0]?.byName, 2);

  h.evaluate(`__observer.observe({ entryTypes: ["navigation", "render"] });`);
  assert.equal(h.engine.call("__qchatOpenPage", ["pages/a/a", {}, "p1"]).ok, true);
  await settle();
  await settle();
  const second = plain(h.read<Array<{ entries: string[] }>>("__batches"))[1];
  assert.deepEqual(second?.entries, ["navigation:appLaunch", "render:firstRender"]);

  h.evaluate(`__observer.disconnect();`);
  h.engine.call("__qchatRecordScript", [
    JSON.stringify({ moduleName: "APP", fileList: ["app.js"], duration: 1 }),
  ]);
  await settle();
  await settle();
  assert.equal(h.read<number>("__batches.length"), 2, "disconnect stops delivery");

  assert.deepEqual(
    plain(h.read<string[]>("__supported")).sort(),
    ["navigation", "render", "script"],
  );

  h.evaluate(`
    globalThis.__observeErrors = [];
    function capture(fn) {
      try { fn(); __observeErrors.push(null); } catch (error) { __observeErrors.push(error.code); }
    }
    capture(function () { __observer.observe({ type: "script", entryTypes: ["script"] }); });
    capture(function () { __observer.observe({ type: "paint" }); });
    capture(function () { __observer.observe({}); });
    capture(function () { __observer.observe(); });
    capture(function () { __perf.createObserver(); });
  `);
  assert.deepEqual(plain(h.read<Array<string | null>>("__observeErrors")), [
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
  ]);
});
test("the legacy canvas context carries the added path, matrix and pattern actions", async () => {
  const h = createHarness();

  h.evaluate(`
    const ctx = wx.createCanvasContext("cvlegacy");
    ctx.beginPath();
    ctx.arcTo(10, 5, 20, 15, 4);
    ctx.transform(2, 0, 0, 2, 1, 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const pattern = ctx.createPattern("./assets/tex.png", "repeat-x");
    ctx.setFillStyle(pattern);
    ctx.fillRect(0, 0, 8, 8);
    ctx.draw();
  `);

  const request = h.messages.at(-1);
  assert.equal(request?.kind, "bridge.request");
  assert.equal(request?.payload.method, "qchat.canvas");
  const params = plain(request?.payload.params) as {
    target: string;
    actions: Array<Record<string, unknown>>;
  };
  assert.equal(params.target, "cvlegacy");
  // draw() defaults to reserve=false, which prepends a clear action.
  assert.deepEqual(params.actions[0], { op: "clear" });
  assert.deepEqual(params.actions.slice(1, 5), [
    { op: "call", method: "beginPath", args: [] },
    { op: "call", method: "arcTo", args: [10, 5, 20, 15, 4] },
    { op: "call", method: "transform", args: [2, 0, 0, 2, 1, 1] },
    { op: "call", method: "setTransform", args: [1, 0, 0, 1, 0, 0] },
  ]);
  assert.deepEqual(params.actions[5], {
    op: "pattern", id: "p1", image: "./assets/tex.png", repetition: "repeat-x",
  });
  assert.deepEqual(params.actions[6], { op: "setPattern", key: "fillStyle", id: "p1" });
  assert.deepEqual(params.actions[7], { op: "call", method: "fillRect", args: [0, 0, 8, 8] });

  h.respond(String(request?.payload.id), { ok: true, result: { applied: 7 } });
  await settle();
});
test("batch storage writes and reads keys through the single-key host calls", async () => {
  const h = createHarness();

  h.evaluate(`wx.batchSetStorageSync([{ key: "a", value: 1 }, { key: "b", value: { n: 2 } }]);`);
  assert.equal(h.store.get("a"), "1");
  assert.deepEqual(
    plain(h.read<unknown[]>(`wx.batchGetStorageSync(["a", "b", "missing"])`)),
    [1, { n: 2 }, ""],
  );

  h.evaluate(`
    globalThis.__batch = "pending";
    wx.batchSetStorage({
      kvList: [{ key: "c", value: "three" }],
      success: function (setRes) {
        globalThis.__batchSetRes = setRes;
        wx.batchGetStorage({
          keyList: ["a", "c"],
          success: function (res) { globalThis.__batch = { set: true, res: res }; },
          fail: function (error) { globalThis.__batch = { stage: "get", error: error }; },
        });
      },
      fail: function (error) { globalThis.__batch = { stage: "set", error: error }; },
    });
  `);
  await settle();
  const setRequest = h.messages.at(-1);
  assert.equal(setRequest?.payload.method, "wx.setStorage");
  assert.deepEqual(setRequest?.payload.params, { key: "c", data: "three" });
  h.respond(String(setRequest?.payload.id), { ok: true, result: {} });

  await settle();
  const firstGet = h.messages.at(-1);
  assert.equal(firstGet?.payload.method, "wx.getStorage");
  assert.deepEqual(firstGet?.payload.params, { key: "a" });
  h.respond(String(firstGet?.payload.id), { ok: true, result: { data: 1 } });

  await settle();
  const secondGet = h.messages.at(-1);
  assert.deepEqual(secondGet?.payload.params, { key: "c" });
  h.respond(String(secondGet?.payload.id), { ok: true, result: { data: "three" } });

  await settle();
  await settle();
  assert.deepEqual(plain(h.read(`globalThis.__batch`)), {
    set: true,
    res: { errMsg: "batchGetStorage:ok", dataList: [1, "three"] },
  });
  assert.deepEqual(plain(h.read(`globalThis.__batchSetRes`)), { errMsg: "batchSetStorage:ok" });
});

test("batch storage rejects a malformed list and fails the async call", async () => {
  const h = createHarness();

  h.evaluate(`
    globalThis.__batchErrors = [];
    function captureBatch(fn) {
      try { fn(); __batchErrors.push(null); } catch (error) { __batchErrors.push(error.code); }
    }
    captureBatch(function () { wx.batchSetStorageSync("nope"); });
    captureBatch(function () { wx.batchSetStorageSync([{ key: "" }]); });
    captureBatch(function () { wx.batchGetStorageSync([1]); });
    captureBatch(function () { wx.batchGetStorageSync(); });
  `);
  assert.deepEqual(plain(h.read<Array<string | null>>("__batchErrors")), [
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
  ]);

  h.evaluate(`
    globalThis.__batchFail = "pending";
    globalThis.__batchComplete = 0;
    wx.batchSetStorage({
      kvList: "nope",
      fail: function (error) { globalThis.__batchFail = error.code; },
      complete: function () { globalThis.__batchComplete += 1; },
    }).then(function () { globalThis.__batchFail = "resolved"; }, function () {});
  `);
  await settle();
  await settle();
  assert.equal(h.read("__batchFail"), "API_INVALID_ARGUMENT");
  assert.equal(h.read("__batchComplete"), 1);
});

test("getRendererUserAgent resolves the string the WebView reports", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__ua = "pending";
    globalThis.__uaCallbacks = [];
    wx.getRendererUserAgent({
      success: function (res) { __uaCallbacks.push(["success", res]); },
      fail: function (error) { __uaCallbacks.push(["fail", error.code]); },
      complete: function (res) { __uaCallbacks.push(["complete", res]); },
    }).then(function (userAgent) { globalThis.__ua = userAgent; }, function () { globalThis.__ua = "rejected"; });
  `);
  await settle();
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "wx.getRendererUserAgent");
  h.respond(String(request?.payload.id), { ok: true, result: { userAgent: "Mozilla/5.0 (Test WebView)" } });
  await settle();
  await settle();
  assert.equal(h.read("__ua"), "Mozilla/5.0 (Test WebView)");
  assert.deepEqual(plain(h.read("__uaCallbacks")), [
    ["success", { userAgent: "Mozilla/5.0 (Test WebView)" }],
    ["complete", { userAgent: "Mozilla/5.0 (Test WebView)" }],
  ]);

  // A reply without a UserAgent fails instead of returning an empty string.
  h.evaluate(`
    globalThis.__uaError = "pending";
    wx.getRendererUserAgent().then(function () { globalThis.__uaError = "resolved"; }, function (error) { globalThis.__uaError = error.code; });
  `);
  await settle();
  const empty = h.messages.at(-1);
  h.respond(String(empty?.payload.id), { ok: true, result: {} });
  await settle();
  await settle();
  assert.equal(h.read("__uaError"), "API_FAILED");
});

test("NodesRef.context returns the canvas and map contexts the query finds", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__ctx = {};
    wx.createSelectorQuery().select("#cv").context(function (res) {
      globalThis.__ctx.canvas = res.context === null ? null : typeof res.context.setFillStyle;
    }).exec();
  `);
  await settle();
  const canvasQuery = h.messages.at(-1);
  assert.equal(canvasQuery?.payload.method, "qchat.query");
  const canvasParams = canvasQuery?.payload.params as Record<string, unknown>;
  assert.equal(canvasParams.selector, "#cv");
  assert.deepEqual(canvasParams.fields, { node: true, id: true });
  h.respond(String(canvasQuery?.payload.id), {
    ok: true,
    result: { items: [{ tag: "canvas", id: "cv", canvasId: "cv" }] },
  });
  await settle();
  await settle();
  assert.equal(h.read("__ctx.canvas"), "function");

  // A map node becomes the map context, keyed by the node's id.
  h.evaluate(`
    wx.createSelectorQuery().select("#mp").context(function (res) {
      globalThis.__ctx.map = res.context === null ? null : typeof res.context.getCenterLocation;
    }).exec();
  `);
  await settle();
  const mapQuery = h.messages.at(-1);
  assert.equal((mapQuery?.payload.params as Record<string, unknown>).selector, "#mp");
  h.respond(String(mapQuery?.payload.id), {
    ok: true,
    result: { items: [{ tag: "map", id: "mp" }] },
  });
  await settle();
  await settle();
  assert.equal(h.read("__ctx.map"), "function");

  // A node type QChat does not render answers null, not a fake context.
  h.evaluate(`
    wx.createSelectorQuery().select("#vid").context(function (res) {
      globalThis.__ctx.other = res.context;
    }).exec();
  `);
  await settle();
  const otherQuery = h.messages.at(-1);
  h.respond(String(otherQuery?.payload.id), {
    ok: true,
    result: { items: [{ tag: "video", id: "vid" }] },
  });
  await settle();
  await settle();
  assert.equal(h.read("__ctx.other"), null);
});

test("Canvas.requestAnimationFrame runs one frame and cancelAnimationFrame drops the next", async () => {
  const h = createHarness();
  h.evaluate(`
    wx.createSelectorQuery().select("#cv").node(function (res) {
      globalThis.__canvasNode = res.node;
    }).exec();
  `);
  await settle();
  const query = h.messages.at(-1);
  h.respond(String(query?.payload.id), {
    ok: true,
    result: { items: [{ tag: "canvas", id: "cv", canvasId: "cv" }] },
  });
  await settle();
  await settle();

  h.evaluate(`
    globalThis.__canvasFrames = [];
    globalThis.__badFrame = null;
    try { __canvasNode.requestAnimationFrame(1); } catch (error) { globalThis.__badFrame = error.code; }
    var keep = __canvasNode.requestAnimationFrame(function (timestamp) {
      globalThis.__canvasFrames.push(typeof timestamp);
    });
    var drop = __canvasNode.requestAnimationFrame(function () {
      globalThis.__canvasFrames.push("dropped frame ran");
    });
    __canvasNode.cancelAnimationFrame(drop);
  `);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(h.read("__badFrame"), "API_INVALID_ARGUMENT");
  assert.deepEqual(plain(h.read("__canvasFrames")), ["number"]);
});

test("Path2D records commands and fill, stroke, clip send them to the view", async () => {
  const h = createHarness();
  h.evaluate(`
    wx.createSelectorQuery().select("#cv").node(function (res) {
      globalThis.__pathNode = res.node;
    }).exec();
  `);
  await settle();
  const query = h.messages.at(-1);
  h.respond(String(query?.payload.id), {
    ok: true,
    result: { items: [{ tag: "canvas", id: "cv", canvasId: "cv" }] },
  });
  await settle();
  await settle();

  h.evaluate(`
    const ctx = __pathNode.getContext("2d");
    const path = __pathNode.createPath2D();
    path.moveTo(1, 2);
    path.lineTo(30, 40);
    path.arc(5, 6, 7, 0, 3.14);
    path.arcTo(1, 2, 3, 4, 5);
    path.rect(1, 2, 3, 4);
    path.ellipse(1, 2, 3, 4, 5, 6, 7);
    path.bezierCurveTo(1, 2, 3, 4, 5, 6);
    path.quadraticCurveTo(1, 2, 3, 4);
    path.closePath();
    const copy = __pathNode.createPath2D(path);
    const extra = new Path2D();
    extra.addPath(path);
    ctx.fill(copy, "evenodd");
    ctx.stroke(extra);
    ctx.clip(path);
    __pathNode.__qchatFlush();
  `);
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "qchat.canvas");
  const params = plain(request?.payload.params) as {
    target: string;
    actions: Array<{ op: string; ops?: Array<{ op: string; args: unknown[] }>; args?: unknown[] }>;
  };
  assert.equal(params.target, "cv");
  const pathOps = [
    { op: "moveTo", args: [1, 2] },
    { op: "lineTo", args: [30, 40] },
    { op: "arc", args: [5, 6, 7, 0, 3.14] },
    { op: "arcTo", args: [1, 2, 3, 4, 5] },
    { op: "rect", args: [1, 2, 3, 4] },
    { op: "ellipse", args: [1, 2, 3, 4, 5, 6, 7] },
    { op: "bezierCurveTo", args: [1, 2, 3, 4, 5, 6] },
    { op: "quadraticCurveTo", args: [1, 2, 3, 4] },
    { op: "closePath", args: [] },
  ];
  assert.deepEqual(params.actions, [
    { op: "fillPath", ops: pathOps, args: ["evenodd"] },
    { op: "strokePath", ops: pathOps, args: [] },
    { op: "clipPath", ops: pathOps, args: [] },
  ]);

  // SVG path data and a foreign path are rejected instead of silently ignored.
  h.evaluate(`
    globalThis.__pathErrors = [];
    try { new Path2D("M0 0 L10 10"); } catch (error) { globalThis.__pathErrors.push(error.code); }
    try { __pathNode.createPath2D({}); } catch (error) { globalThis.__pathErrors.push(error.code); }
    try { new Path2D().addPath({}); } catch (error) { globalThis.__pathErrors.push(error.code); }
  `);
  assert.deepEqual(plain(h.read("__pathErrors")), [
    "API_UNSUPPORTED",
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
  ]);
});

test("SelectorQuery.selectNode behaves like the select it was renamed to", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__oldNode = "pending";
    wx.createSelectorQuery().selectNode("#old-node").boundingClientRect(function (rect) {
      globalThis.__oldNode = rect;
    }).exec();
  `);
  await settle();
  const request = h.messages.at(-1);
  assert.equal(request?.payload.method, "qchat.query");
  const params = plain(request?.payload.params) as Record<string, unknown>;
  assert.equal(params.selector, "#old-node");
  assert.equal(params.all, false);
  assert.equal(params.viewport, false);
  assert.deepEqual(params.fields, { rect: true, size: true });
  h.respond(String(request?.payload.id), {
    ok: true,
    result: { items: [{ tag: "wx-view", left: 1, top: 2, width: 3, height: 4 }] },
  });
  await settle();
  await settle();
  assert.deepEqual(plain(h.read("__oldNode")), {
    tag: "wx-view", left: 1, top: 2, width: 3, height: 4,
  });
});

test("canvas image data crosses the bridge as base64", async () => {
  const h = createHarness();
  const pixels = Buffer.from([255, 0, 0, 255, 0, 255, 0, 255]);
  h.evaluate(`
    globalThis.__pixels = "pending";
    globalThis.__pixelCallbacks = [];
    wx.canvasGetImageData({
      canvasId: "cv",
      x: 1, y: 2, width: 2, height: 1,
      success: function (res) {
        globalThis.__pixels = {
          width: res.width,
          height: res.height,
          data: Array.prototype.slice.call(res.data),
        };
      },
      complete: function () { __pixelCallbacks.push("complete"); },
    });
  `);
  await settle();
  const read = h.messages.at(-1);
  assert.equal(read?.payload.method, "qchat.canvas");
  const readParams = plain(read?.payload.params) as Record<string, unknown>;
  assert.equal(readParams.target, "cv");
  assert.deepEqual(readParams.read, { x: 1, y: 2, width: 2, height: 1 });
  h.respond(String(read?.payload.id), {
    ok: true,
    result: { width: 2, height: 1, data: pixels.toString("base64") },
  });
  await settle();
  await settle();
  assert.deepEqual(plain(h.read("__pixels")), {
    width: 2, height: 1, data: [255, 0, 0, 255, 0, 255, 0, 255],
  });
  assert.deepEqual(plain(h.read("__pixelCallbacks")), ["complete"]);

  h.evaluate(`
    globalThis.__write = "pending";
    wx.canvasPutImageData({
      canvasId: "cv",
      x: 1, y: 2, width: 2, height: 1,
      data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]),
      success: function () { globalThis.__write = "done"; },
    });
  `);
  await settle();
  const write = h.messages.at(-1);
  const writeParams = plain(write?.payload.params) as Record<string, unknown>;
  assert.equal(writeParams.target, "cv");
  const box = writeParams.write as Record<string, unknown>;
  assert.deepEqual(
    { x: box.x, y: box.y, width: box.width, height: box.height },
    { x: 1, y: 2, width: 2, height: 1 },
  );
  assert.equal(Buffer.from(String(box.data), "base64").toString("hex"), pixels.toString("hex"));
  h.respond(String(write?.payload.id), { ok: true, result: { width: 2, height: 1 } });
  await settle();
  await settle();
  assert.equal(h.read("__write"), "done");

  // An empty rectangle and a mismatched pixel buffer are invalid arguments.
  h.evaluate(`
    globalThis.__pixelErrors = [];
    try { wx.canvasGetImageData({ canvasId: "cv", x: 0, y: 0, width: 0, height: 1 }); } catch (error) { __pixelErrors.push(error.code); }
    try { wx.canvasPutImageData({ canvasId: "cv", x: 0, y: 0, width: 2, height: 1, data: [1, 2, 3] }); } catch (error) { __pixelErrors.push(error.code); }
  `);
  assert.deepEqual(plain(h.read("__pixelErrors")), ["API_INVALID_ARGUMENT", "API_INVALID_ARGUMENT"]);
});

test("Canvas.createImage loads through the view and drawImage sends its src", async () => {
  const h = createHarness();
  h.evaluate(`
    wx.createSelectorQuery().select("#cv").node(function (res) {
      globalThis.__imgNode = res.node;
    }).exec();
  `);
  await settle();
  const query = h.messages.at(-1);
  h.respond(String(query?.payload.id), {
    ok: true,
    result: { items: [{ tag: "canvas", id: "cv", canvasId: "cv" }] },
  });
  await settle();
  await settle();

  h.evaluate(`
    globalThis.__imageState = "pending";
    globalThis.__image = __imgNode.createImage();
    __image.onload = function (res) {
      globalThis.__imageState = { width: res.width, height: res.height, src: __image.src };
    };
    __image.onerror = function (error) { globalThis.__imageState = { error: error.code }; };
    __image.src = "./assets/logo.png";
  `);
  await settle();
  const load = h.messages.at(-1);
  assert.equal(load?.payload.method, "qchat.canvas");
  const loadParams = plain(load?.payload.params) as Record<string, unknown>;
  assert.equal(loadParams.target, "cv");
  assert.deepEqual(loadParams.image, { src: "./assets/logo.png" });
  h.respond(String(load?.payload.id), {
    ok: true,
    result: { width: 12, height: 34, src: "./assets/logo.png" },
  });
  await settle();
  await settle();
  assert.deepEqual(plain(h.read("__imageState")), {
    width: 12, height: 34, src: "./assets/logo.png",
  });

  // drawImage receives the src string, which the view loads before drawing.
  h.evaluate(`
    const ctx = __imgNode.getContext("2d");
    ctx.drawImage(__image, 0, 0, 12, 34);
    __imgNode.__qchatFlush();
  `);
  const draw = h.messages.at(-1);
  const drawParams = plain(draw?.payload.params) as { actions: Array<Record<string, unknown>> };
  assert.deepEqual(drawParams.actions[0], {
    op: "call", method: "drawImage", args: ["./assets/logo.png", 0, 0, 12, 34],
  });

  // A refused load calls onerror with the host code instead of onload.
  h.evaluate(`
    globalThis.__imageError = "pending";
    var failed = __imgNode.createImage();
    failed.onload = function () { globalThis.__imageError = "loaded"; };
    failed.onerror = function (error) { globalThis.__imageError = error.code; };
    failed.src = "./assets/missing.png";
  `);
  await settle();
  const failedLoad = h.messages.at(-1);
  h.respond(String(failedLoad?.payload.id), {
    ok: false,
    error: { code: "CANVAS_IMAGE_LOAD_FAILED", message: "missing" },
  });
  await settle();
  await settle();
  assert.equal(h.read("__imageError"), "CANVAS_IMAGE_LOAD_FAILED");
});

test("Canvas.createImageData builds a real buffer that putImageData sends to the view", async () => {
  const h = createHarness();
  h.evaluate(`
    wx.createSelectorQuery().select("#cv").node(function (res) {
      globalThis.__dataNode = res.node;
    }).exec();
  `);
  await settle();
  const query = h.messages.at(-1);
  h.respond(String(query?.payload.id), {
    ok: true,
    result: { items: [{ tag: "canvas", id: "cv", canvasId: "cv" }] },
  });
  await settle();
  await settle();

  h.evaluate(`
    globalThis.__imageData = __dataNode.createImageData(2, 1);
    __imageData.data[0] = 9;
    __imageData.data[3] = 255;
    globalThis.__dataInfo = {
      width: __imageData.width,
      height: __imageData.height,
      length: __imageData.data.length,
    };
    __dataNode.getContext("2d").putImageData(__imageData, 3, 4);
    __dataNode.__qchatFlush();
  `);
  const draw = h.messages.at(-1);
  assert.equal(draw?.payload.method, "qchat.canvas");
  const drawParams = plain(draw?.payload.params) as {
    target: string;
    actions: Array<Record<string, unknown>>;
  };
  assert.equal(drawParams.target, "cv");
  assert.deepEqual(plain(h.read("__dataInfo")), { width: 2, height: 1, length: 8 });
  const action = drawParams.actions[0];
  assert.equal(action.op, "putImageData");
  assert.deepEqual(action.args, [3, 4]);
  const image = action.image as { width: number; height: number; data: string };
  assert.equal(image.width, 2);
  assert.equal(image.height, 1);
  assert.equal(Buffer.from(image.data, "base64").toString("hex"), "090000ff00000000");

  // The (data, width, height) shape copies the source bytes.
  h.evaluate(`
    var source = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]);
    var copied = __dataNode.createImageData(source, 1, 2);
    source[0] = 99;
    globalThis.__copy = {
      width: copied.width,
      height: copied.height,
      bytes: Array.prototype.slice.call(copied.data),
    };
  `);
  await settle();
  assert.deepEqual(plain(h.read("__copy")), {
    width: 1,
    height: 2,
    bytes: [1, 2, 3, 4, 5, 6, 7, 8],
  });

  // Bad sizes and foreign buffers fail instead of fabricating pixels.
  h.evaluate(`
    globalThis.__dataErrors = [];
    try { __dataNode.createImageData(0, 1); } catch (error) { __dataErrors.push(error.code); }
    try { __dataNode.createImageData(new Uint8ClampedArray(3), 1, 1); } catch (error) { __dataErrors.push(error.code); }
    try { __dataNode.getContext("2d").putImageData({ width: 1, height: 1, data: new Uint8ClampedArray(4) }, 0, 0); } catch (error) { __dataErrors.push(error.code); }
  `);
  await settle();
  assert.deepEqual(plain(h.read("__dataErrors")), [
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
  ]);
});

test("TextNode.getBoxesForRange measures through the view and validates offsets", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__text = {};
    wx.createSelectorQuery().select("#t1").node(function (res) {
      globalThis.__text.tag = res.tag;
      globalThis.__text.id = res.id;
      globalThis.__text.kind = typeof res.node.getBoxesForRange;
    }).exec();
  `);
  await settle();
  const query = h.messages.at(-1);
  assert.equal(query?.payload.method, "qchat.query");
  const queryParams = plain(query?.payload.params) as Record<string, unknown>;
  assert.deepEqual(queryParams.fields, { node: true, id: true });
  h.respond(String(query?.payload.id), {
    ok: true,
    result: { items: [{ tag: "wx-text", id: "t1" }] },
  });
  await settle();
  await settle();
  assert.deepEqual(plain(h.read("__text")), { tag: "wx-text", id: "t1", kind: "function" });

  h.evaluate(`
    globalThis.__boxes = "pending";
    wx.createSelectorQuery().select("#t1").node(function (res) {
      res.node.getBoxesForRange(1, 4, function (boxes) {
        globalThis.__boxes = boxes;
      });
    }).exec();
  `);
  await settle();
  let message = h.messages.at(-1);
  assert.equal(message?.payload.method, "qchat.query");
  h.respond(String(message?.payload.id), {
    ok: true,
    result: { items: [{ tag: "wx-text", id: "t1" }] },
  });
  await settle();
  await settle();
  message = h.messages.at(-1);
  assert.equal(message?.payload.method, "qchat.text");
  assert.deepEqual(plain(message?.payload.params), { target: "t1", start: 1, end: 4 });
  h.respond(String(message?.payload.id), {
    ok: true,
    result: { boxes: [{ left: 1, top: 2, width: 3, height: 4 }] },
  });
  await settle();
  await settle();
  assert.deepEqual(plain(h.read("__boxes")), [{ left: 1, top: 2, width: 3, height: 4 }]);

  // Invalid offsets fail before a message is sent.
  h.evaluate(`
    globalThis.__rangeErrors = [];
    wx.createSelectorQuery().select("#t1").node(function (res) {
      try { res.node.getBoxesForRange(-1, 1, function () {}); } catch (error) { __rangeErrors.push(error.code); }
      try { res.node.getBoxesForRange(3, 2, function () {}); } catch (error) { __rangeErrors.push(error.code); }
      try { res.node.getBoxesForRange(0.5, 1, function () {}); } catch (error) { __rangeErrors.push(error.code); }
    }).exec();
  `);
  await settle();
  h.respond(String(h.messages.at(-1)?.payload.id), {
    ok: true,
    result: { items: [{ tag: "wx-text", id: "t1" }] },
  });
  await settle();
  await settle();
  assert.deepEqual(plain(h.read("__rangeErrors")), [
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
    "API_INVALID_ARGUMENT",
  ]);
});

test("wx.createOffscreenCanvas draws through a detached canvas target", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__offscreenErrors = [];
    globalThis.__offscreenCanvas = wx.createOffscreenCanvas({ type: "2d", width: 2, height: 1 });
    globalThis.__offscreen = {
      width: __offscreenCanvas.width,
      height: __offscreenCanvas.height,
      target: __offscreenCanvas.__qchatTarget,
    };
    var ctx = __offscreenCanvas.getContext("2d");
    ctx.fillStyle = "#123456";
    ctx.fillRect(0, 0, 2, 1);
  `);
  await settle();
  const draw = h.messages.at(-1);
  assert.equal(draw?.payload.method, "qchat.canvas");
  const params = plain(draw?.payload.params) as Record<string, unknown>;
  assert.equal(params.target, "__qchatOffscreen1");
  assert.equal(params.offscreen, true);
  assert.equal(params.width, 2);
  assert.equal(params.height, 1);
  const actions = params.actions as Array<Record<string, unknown>>;
  assert.deepEqual(actions[0], { op: "set", key: "fillStyle", value: "#123456" });
  assert.deepEqual(actions[1], { op: "call", method: "fillRect", args: [0, 0, 2, 1] });
  assert.deepEqual(plain(h.read("__offscreen")), {
    width: 2,
    height: 1,
    target: "__qchatOffscreen1",
  });

  // canvasToTempFilePath carries the offscreen size too.
  h.respond(String(draw?.payload.id), { ok: true, result: { applied: 2 } });
  await settle();
  h.evaluate(`
    globalThis.__exportResult = "pending";
    wx.canvasToTempFilePath({ canvas: __offscreenCanvas }).then(function (result) {
      globalThis.__exportResult = result.tempFilePath;
    }, function (error) {
      globalThis.__exportResult = error.code;
    });
  `);
  await settle();
  const exported = h.messages.at(-1);
  const exportParams = plain(exported?.payload.params) as Record<string, unknown>;
  assert.equal(exported?.payload.method, "qchat.canvas");
  assert.equal(exportParams.target, "__qchatOffscreen1");
  assert.equal(exportParams.offscreen, true);
  assert.equal(exportParams.width, 2);
  assert.equal(exportParams.height, 1);
  assert.deepEqual(exportParams.export, {});
  h.respond(String(exported?.payload.id), {
    ok: true,
    result: { dataUrl: "data:image/png;base64,AA==" },
  });
  await settle();
  await settle();
  assert.equal(h.read("__exportResult"), "data:image/png;base64,AA==");

  // OffscreenCanvas.createImage loads through the same image command.
  h.evaluate(`
    globalThis.__offImage = "pending";
    var off = wx.createOffscreenCanvas({ width: 4, height: 4 });
    var image = off.createImage();
    image.onload = function (res) { globalThis.__offImage = res.width + "x" + res.height; };
    image.src = "./assets/tile.png";
  `);
  await settle();
  const image = h.messages.at(-1);
  const imageParams = plain(image?.payload.params) as Record<string, unknown>;
  assert.equal(image?.payload.method, "qchat.canvas");
  assert.equal(imageParams.target, "__qchatOffscreen2");
  assert.equal(imageParams.offscreen, true);
  assert.deepEqual(imageParams.image, { src: "./assets/tile.png" });
  h.respond(String(image?.payload.id), {
    ok: true,
    result: { width: 5, height: 6, src: "./assets/tile.png" },
  });
  await settle();
  await settle();
  assert.equal(h.read("__offImage"), "5x6");

  // WebGL and bad sizes are refused instead of creating a fake canvas.
  h.evaluate(`
    try { wx.createOffscreenCanvas({ type: "webgl", width: 1, height: 1 }); } catch (error) { __offscreenErrors.push(error.code); }
    try { wx.createOffscreenCanvas({ width: 0, height: 1 }); } catch (error) { __offscreenErrors.push(error.code); }
  `);
  await settle();
  assert.deepEqual(plain(h.read("__offscreenErrors")), ["API_UNSUPPORTED", "API_INVALID_ARGUMENT"]);
});

test("settings APIs post a bridge request and honour success, fail and complete", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__settings = [];
    wx.openAppAuthorizeSetting({
      success: function () { __settings.push("app:success"); },
      complete: function () { __settings.push("app:complete"); }
    });
  `);
  await settle();
  const app = h.messages.at(-1);
  assert.equal(app?.kind, "bridge.request");
  assert.equal(app?.payload.method, "wx.openAppAuthorizeSetting");
  h.respond(String(app?.payload.id), { ok: true, result: null });
  await settle();
  assert.deepEqual(plain(h.read("__settings")), ["app:success", "app:complete"]);

  h.evaluate(`
    globalThis.__bluetooth = [];
    wx.openSystemBluetoothSetting({
      fail: function (error) { __bluetooth.push(error.code); },
      complete: function () { __bluetooth.push("complete"); }
    }).catch(function (error) { __bluetooth.push("promise:" + error.code); });
  `);
  await settle();
  const bluetooth = h.messages.at(-1);
  assert.equal(bluetooth?.kind, "bridge.request");
  assert.equal(bluetooth?.payload.method, "wx.openSystemBluetoothSetting");
  h.respond(String(bluetooth?.payload.id), {
    ok: false,
    error: { code: "API_UNSUPPORTED", message: "no Bluetooth screen" },
  });
  await settle();
  await settle();
  assert.deepEqual(plain(h.read("__bluetooth")), [
    "API_UNSUPPORTED",
    "complete",
    "promise:API_UNSUPPORTED",
  ]);
});

test("preloadWebview resolves through the host and its success callback", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__preloaded = [];
    wx.preloadWebview({
      success: function () { __preloaded.push("success"); },
      complete: function () { __preloaded.push("complete"); }
    });
  `);
  await settle();
  const request = h.messages.at(-1);
  assert.equal(request?.kind, "bridge.request");
  assert.equal(request?.payload.method, "wx.preloadWebview");
  h.respond(String(request?.payload.id), { ok: true, result: null });
  await settle();
  assert.deepEqual(plain(h.read("__preloaded")), ["success", "complete"]);
});

test("lazy-load-error listeners deliver and can be removed", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__lazy = [];
    function first(error) { __lazy.push("first:" + error.subpackage); }
    function second(error) { __lazy.push("second:" + error.errMsg); }
    wx.onLazyLoadError(first);
    wx.onLazyLoadError(first);
    wx.onLazyLoadError(second);
    __qchatLazyLoadError(JSON.stringify({ subpackage: "packageA", errMsg: "boom" }));
    wx.offLazyLoadError(first);
    __qchatLazyLoadError(JSON.stringify({ subpackage: "packageB", errMsg: "again" }));
    wx.offLazyLoadError();
    __qchatLazyLoadError(JSON.stringify({ subpackage: "packageC", errMsg: "gone" }));
  `);
  assert.deepEqual(plain(h.read("__lazy")), ["first:packageA", "second:boom", "second:again"]);
});

test("audio interruption listeners receive begin and end and can be removed", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__audio = [];
    function begin() { __audio.push("begin"); }
    function end() { __audio.push("end"); }
    wx.onAudioInterruptionBegin(begin);
    wx.onAudioInterruptionBegin(begin);
    wx.onAudioInterruptionEnd(end);
    __qchatAudioInterruption(true);
    __qchatAudioInterruption(false);
    wx.offAudioInterruptionBegin(begin);
    __qchatAudioInterruption(true);
    wx.offAudioInterruptionEnd();
    __qchatAudioInterruption(false);
  `);
  assert.deepEqual(plain(h.read("__audio")), ["begin", "end"]);
});

test("local service listeners receive found, lost, resolveFail and stop", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__mdns = [];
    function found(res) { __mdns.push(["found", res.serviceType, res.serviceName, res.ip, res.port]); }
    function lost(res) { __mdns.push(["lost", res.serviceType, res.serviceName]); }
    function fail(res) { __mdns.push(["fail", res.serviceType, res.serviceName]); }
    function stop() { __mdns.push(["stop"]); }
    wx.onLocalServiceFound(found);
    wx.onLocalServiceFound(found);
    wx.onLocalServiceLost(lost);
    wx.onLocalServiceResolveFail(fail);
    wx.onLocalServiceDiscoveryStop(stop);
    __qchatLocalService("found", JSON.stringify({ serviceType: "_http._tcp", serviceName: "Printer", ip: "192.168.1.8", port: 631 }));
    __qchatLocalService("lost", JSON.stringify({ serviceType: "_http._tcp", serviceName: "Printer" }));
    __qchatLocalService("resolveFail", JSON.stringify({ serviceType: "_http._tcp", serviceName: "Broken" }));
    __qchatLocalService("stop", "{}");
    wx.offLocalServiceFound(found);
    __qchatLocalService("found", JSON.stringify({ serviceType: "_http._tcp", serviceName: "Late", ip: "192.168.1.9", port: 80 }));
    wx.offLocalServiceLost();
    wx.offLocalServiceResolveFail();
    wx.offLocalServiceDiscoveryStop();
    __qchatLocalService("lost", JSON.stringify({ serviceType: "_http._tcp", serviceName: "Printer" }));
  `);
  assert.deepEqual(plain<unknown[]>(h.read("__mdns")), [
    ["found", "_http._tcp", "Printer", "192.168.1.8", 631],
    ["lost", "_http._tcp", "Printer"],
    ["fail", "_http._tcp", "Broken"],
    ["stop"],
  ]);
});

test("local service discovery posts one bridge call per start and stop", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__mdnsStart = wx.startLocalServiceDiscovery({ serviceType: "_http._tcp" });
  `);
  await settle();
  const start = h.messages.at(-1)!;
  assert.equal(start.payload.method, "wx.startLocalServiceDiscovery");
  assert.deepEqual(start.payload.params, { serviceType: "_http._tcp" });
  h.respond(String(start.payload.id), { ok: true, result: null });
  await settle();

  h.evaluate(`globalThis.__mdnsStop = wx.stopLocalServiceDiscovery();`);
  await settle();
  const stop = h.messages.at(-1)!;
  assert.equal(stop.payload.method, "wx.stopLocalServiceDiscovery");
  assert.deepEqual(stop.payload.params, {});
});
test("raw TCP and UDP sockets post bridge calls and decode binary messages", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__net = { tcp: wx.createTCPSocket(), udp: wx.createUDPSocket(), messages: [] };
    __net.tcp.onMessage(function (res) { __net.messages.push(Array.from(new Uint8Array(res.message))); });
    __net.tcp.offMessage();
    __net.tcp.onMessage(function (res) { __net.messages.push(Array.from(new Uint8Array(res.message))); });
    __net.bound = false;
    __net.tcp.onBindWifi(function () { __net.bound = true; });
  `);

  const createTcp = h.messages[h.messages.length - 2]!;
  const createUdp = h.messages[h.messages.length - 1]!;
  assert.equal(createTcp.payload.method, "wx.createTCPSocket");
  assert.deepEqual(createTcp.payload.params, { socketId: "t1" });
  assert.equal(createUdp.payload.method, "wx.createUDPSocket");
  assert.deepEqual(createUdp.payload.params, { socketId: "p1" });
  h.respond(String(createTcp.payload.id), { ok: true, result: null });
  h.respond(String(createUdp.payload.id), { ok: true, result: null });
  await settle();

  h.evaluate(`__net.connect = __net.tcp.connect({ address: "example.com", port: 9000 });`);
  await settle();
  const connect = h.messages[h.messages.length - 1]!;
  assert.equal(connect.payload.method, "qchat.tcp");
  assert.deepEqual(connect.payload.params, {
    socketId: "t1",
    op: "connect",
    address: "example.com",
    port: 9000,
  });
  h.respond(String(connect.payload.id), { ok: true, result: null });
  await settle();

  h.engine.evaluate(
    `__qchatTaskEvent("t1", "message", ${JSON.stringify(JSON.stringify({ message: "aGk=" }))})`,
    "task.js",
  );
  assert.deepEqual(plain(h.read("__net.messages[0]")), [104, 105]);

  h.evaluate(`__net.tcp.write(new Uint8Array([112, 105, 110, 103]).buffer);`);
  await settle();
  const write = h.messages[h.messages.length - 1]!;
  assert.deepEqual(write.payload.params, { socketId: "t1", op: "write", data: "cGluZw==" });

  h.evaluate(`__net.tcp.bindWifi();`);
  await settle();
  const bindWifi = h.messages[h.messages.length - 1]!;
  assert.equal(bindWifi.payload.method, "qchat.tcp");
  assert.deepEqual(bindWifi.payload.params, { socketId: "t1", op: "bindWifi" });
  h.engine.evaluate(`__qchatTaskEvent("t1", "bindWifi", "{}")`, "task.js");
  assert.equal(h.read("__net.bound"), true);

  h.evaluate(`__net.bindPort = __net.udp.bind({ port: 0 });`);
  await settle();
  const bind = h.messages[h.messages.length - 1]!;
  assert.equal(bind.payload.method, "qchat.udp");
  assert.deepEqual(bind.payload.params, { socketId: "p1", op: "bind", port: 0 });
  assert.equal(h.read("__net.bindPort"), 0);

  h.evaluate(`__net.udp.write({ message: new Uint8Array([104, 105]).buffer, address: "239.255.255.250", port: 1900 });`);
  await settle();
  const send = h.messages[h.messages.length - 1]!;
  assert.deepEqual(send.payload.params, {
    socketId: "p1",
    op: "send",
    message: "aGk=",
    address: "239.255.255.250",
    port: 1900,
  });

  h.evaluate(`__net.tcp.close();`);
  await settle();
  const close = h.messages[h.messages.length - 1]!;
  assert.deepEqual(close.payload.params, { socketId: "t1", op: "close" });
});

test("upload and download tasks add and remove header and progress listeners", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__log = [];
    globalThis.__upload = wx.uploadFile({ url: "https://api.example.com/u", filePath: "a.png", name: "file" });
    globalThis.__first = function (event) { __log.push(["first", event.progress]); };
    globalThis.__second = function (event) { __log.push(["second", event.progress]); };
    globalThis.__headers = function (event) { __log.push(["headers", event.header["x-trace"]]); };
    __upload.onProgressUpdate(__first);
    __upload.onProgressUpdate(__second);
    __upload.onProgressUpdate(__second);
    __upload.onHeadersReceived(__headers);
  `);
  const uploadId = (h.messages.at(-1)?.payload.params as Record<string, unknown>).taskId as string;
  h.engine.call("__qchatTaskEvent", [uploadId, "headersReceived", JSON.stringify({ header: { "x-trace": "t" } })]);
  h.engine.call("__qchatTaskEvent", [uploadId, "progress", JSON.stringify({ progress: 10, totalBytesSent: 1, totalBytesExpectedToSend: 10 })]);
  h.evaluate(`__upload.offProgressUpdate(__first); __upload.offHeadersReceived();`);
  h.engine.call("__qchatTaskEvent", [uploadId, "progress", JSON.stringify({ progress: 20, totalBytesSent: 2, totalBytesExpectedToSend: 10 })]);
  h.engine.call("__qchatTaskEvent", [uploadId, "headersReceived", JSON.stringify({ header: { "x-trace": "late" } })]);
  assert.deepEqual(plain<unknown[]>(h.read("__log")), [
    ["headers", "t"],
    ["first", 10],
    ["second", 10],
    ["second", 20],
  ]);

  h.evaluate(`
    globalThis.__down = wx.downloadFile({ url: "https://api.example.com/d" });
    __down.onProgressUpdate(__second);
    __down.onHeadersReceived(__headers);
  `);
  const downloadId = (h.messages.at(-1)?.payload.params as Record<string, unknown>).taskId as string;
  h.engine.call("__qchatTaskEvent", [downloadId, "headersReceived", JSON.stringify({ header: { "x-trace": "d" } })]);
  h.engine.call("__qchatTaskEvent", [downloadId, "progress", JSON.stringify({ progress: 50, totalBytesWritten: 5, totalBytesExpectedToWrite: 10 })]);
  h.evaluate(`__down.offProgressUpdate(); __down.offHeadersReceived(__headers);`);
  h.engine.call("__qchatTaskEvent", [downloadId, "progress", JSON.stringify({ progress: 60, totalBytesWritten: 6, totalBytesExpectedToWrite: 10 })]);
  h.engine.call("__qchatTaskEvent", [downloadId, "headersReceived", JSON.stringify({ header: { "x-trace": "late" } })]);
  assert.deepEqual(plain<unknown[]>(h.read("__log")).slice(4), [
    ["headers", "d"],
    ["second", 50],
  ]);
});

test("wx.createCacheManager returns one manager with the documented surface", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__cm = wx.createCacheManager({ origin: "https://api.test/", mode: "always", maxAge: 1000 });
    globalThis.__cmAgain = wx.createCacheManager({ mode: "none" });
  `);
  const info = plain<Record<string, unknown>>(h.read(`({
    same: __cm === __cmAgain,
    mode: __cm.mode,
    origin: __cm.origin,
    maxAge: __cm.maxAge,
    state: __cm.state,
    methods: [
      "addRule", "addRules", "deleteRule", "deleteRules", "clearRules",
      "on", "off", "start", "stop", "match", "deleteCache", "deleteCaches",
      "clearCaches"
    ].every(function (name) { return typeof __cm[name] === "function"; })
  })`));
  assert.deepEqual(info, {
    same: true,
    mode: "always",
    origin: "https://api.test",
    maxAge: 1000,
    state: 1,
    methods: true,
  });
});

test("cache rules match method, path parameters, query, RegExp and dataSchema", () => {
  const h = createHarness();
  h.evaluate(`
    var cm = wx.createCacheManager({ origin: "https://api.test", mode: "always" });
    globalThis.__ids = {
      plain: cm.addRule("/plain"),
      post: cm.addRule("POST /post"),
      item: cm.addRule("/item/:id"),
      q: cm.addRule("/search?q"),
      qv: cm.addRule("/filter?kind=book"),
      re: cm.addRule(/\\/regexp\\/(a|b)$/ig),
      schema: cm.addRule({
        id: "schema-rule",
        method: "PUT",
        url: "/data",
        dataSchema: [
          { name: "a", schema: { type: "number" } },
          { name: "b", schema: { type: "string", value: "x" } }
        ]
      })
    };
    globalThis.__match = function (url, method, data) {
      return cm.match({ url: url, method: method, data: data });
    };
  `);
  const match = (url: string, method = "GET", data?: unknown) => plain<Record<string, unknown> | null>(
    h.read(`__match(${JSON.stringify(url)}, ${JSON.stringify(method)}, ${data === undefined ? "undefined" : JSON.stringify(data)})`),
  );
  const ids = plain<Record<string, string>>(h.read("__ids"));

  assert.equal(match("https://api.test/plain")?.ruleId, ids.plain);
  assert.equal(match("https://api.test/plain?extra=1")?.ruleId, ids.plain);
  assert.equal(match("https://api.test/post", "POST")?.ruleId, ids.post);
  assert.equal(match("https://api.test/post", "GET"), null);
  assert.equal(match("https://api.test/item/123")?.ruleId, ids.item);
  assert.equal(match("https://api.test/item/123/extra"), null);
  assert.equal(match("https://api.test/search?q=abc")?.ruleId, ids.q);
  assert.equal(match("https://api.test/search"), null);
  assert.equal(match("https://api.test/filter?kind=book&page=1")?.ruleId, ids.qv);
  assert.equal(match("https://api.test/filter?kind=film"), null);
  assert.equal(match("https://api.test/regexp/a")?.ruleId, ids.re);
  assert.equal(match("https://api.test/regexp/c"), null);
  assert.equal(match("https://api.test/data", "PUT", { a: 1, b: "x" })?.ruleId, ids.schema);
  assert.equal(match("https://api.test/data", "PUT", { a: "1", b: "x" }), null);
  assert.equal(match("https://api.test/data", "PUT", { a: 1, b: "y" }), null);
});

test("cache ids use the request path and only rule-declared query and data fields", () => {
  const h = createHarness();
  h.evaluate(`
    var cm = wx.createCacheManager({ origin: "https://api.test", mode: "always" });
    cm.addRule("/list?page");
    cm.addRule({ url: "/lookup", dataSchema: [{ name: "id", schema: { type: "number" } }] });
    globalThis.__match = function (url, data) {
      return cm.match({ url: url, method: "GET", data: data });
    };
  `);
  const id = (url: string, data?: unknown) => plain<Record<string, unknown>>(
    h.read(`__match(${JSON.stringify(url)}, ${data === undefined ? "undefined" : JSON.stringify(data)})`),
  ).cacheId;

  const first = id("https://api.test/list?page=1&token=a");
  const second = id("https://api.test/list?page=2&token=a");
  const third = id("https://api.test/list?page=1&token=b");
  assert.notEqual(first, second);
  assert.equal(first, third);

  assert.notEqual(
    id("https://api.test/lookup", { id: 1, token: "a" }),
    id("https://api.test/lookup", { id: 2, token: "a" }),
  );
  assert.equal(
    id("https://api.test/lookup", { id: 1, token: "a" }),
    id("https://api.test/lookup", { id: 1, token: "b" }),
  );
});

test("always mode caches a matching response and serves it with fromCache", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__cm = wx.createCacheManager({ origin: "https://api.test", mode: "always" });
    __cm.addRule("/feed");
    globalThis.__results = [];
    wx.request({
      url: "https://api.test/feed?token=1",
      success: function (res) { __results.push(res); }
    });
  `);
  await settle();
  const first = bridgeRequests(h).filter((entry) => entry.method === "wx.request");
  assert.equal(first.length, 1);
  h.respond(first[0].id, {
    ok: true,
    result: { statusCode: 200, data: { items: [1, 2] }, header: {} },
  });
  await settle();
  assert.deepEqual(plain<unknown[]>(h.read("__results")), [
    { statusCode: 200, data: { items: [1, 2] }, header: {} },
  ]);

  h.evaluate(`
    wx.request({
      url: "https://api.test/feed?token=999",
      success: function (res) { __results.push(res); }
    });
  `);
  await settle();
  assert.equal(
    bridgeRequests(h).filter((entry) => entry.method === "wx.request").length,
    1,
  );
  assert.deepEqual(plain<unknown[]>(h.read("__results"))[1], {
    statusCode: 200,
    data: { items: [1, 2] },
    header: {},
    fromCache: true,
  });
});

test("weakNetwork mode reports weak state and serves the request listener result", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__cm = wx.createCacheManager({ origin: "https://api.test", mode: "weakNetwork" });
    __cm.addRule("/status");
    globalThis.__events = [];
    globalThis.__results = [];
    __cm.on("enterWeakNetwork", function () { __events.push("enter"); });
    __cm.on("exitWeakNetwork", function () { __events.push("exit"); });
    __cm.on("request", function (evt) {
      return Promise.resolve({ statusCode: 200, data: { cached: evt.url }, header: {}, fromCache: true });
    });
  `);
  await settle();
  assert.equal(answer(h, "wx.getNetworkType", { networkType: "none" }), true);
  await settle();
  assert.deepEqual(plain<unknown[]>(h.read("__events")), ["enter"]);
  assert.equal(h.read("__cm.state"), 1);

  h.evaluate(`
    wx.request({
      url: "https://api.test/status",
      success: function (res) { __results.push(res); }
    });
  `);
  await settle();
  assert.equal(
    bridgeRequests(h).filter((entry) => entry.method === "wx.request").length,
    0,
  );
  assert.deepEqual(plain<unknown[]>(h.read("__results")), [
    { statusCode: 200, data: { cached: "https://api.test/status" }, header: {}, fromCache: true },
  ]);
});

test("the request event can match, call the network and write the cache", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__cm = wx.createCacheManager({ origin: "https://api.test", mode: "always" });
    __cm.addRule("/profile");
    globalThis.__results = [];
    __cm.on("request", function (evt) {
      var hit = __cm.match(evt);
      if (hit && hit.data) return Promise.resolve(hit.data);
      return evt.request({ needUpdateCache: true });
    });
    wx.request({
      url: "https://api.test/profile",
      success: function (res) { __results.push(res); }
    });
  `);
  await settle();
  const first = bridgeRequests(h).filter((entry) => entry.method === "wx.request");
  assert.equal(first.length, 1);
  h.respond(first[0].id, {
    ok: true,
    result: { statusCode: 200, data: { name: "Ada" }, header: {} },
  });
  await settle();
  assert.deepEqual(plain<unknown[]>(h.read("__results")), [
    { statusCode: 200, data: { name: "Ada" }, header: {} },
  ]);

  h.evaluate(`
    wx.request({
      url: "https://api.test/profile",
      success: function (res) { __results.push(res); }
    });
  `);
  await settle();
  assert.equal(
    bridgeRequests(h).filter((entry) => entry.method === "wx.request").length,
    1,
  );
  assert.deepEqual(plain<unknown[]>(h.read("__results"))[1], {
    statusCode: 200,
    data: { name: "Ada" },
    header: {},
    fromCache: true,
  });
});

test("a request listener rejection becomes the request failure", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__cm = wx.createCacheManager({ origin: "https://api.test", mode: "always" });
    __cm.addRule("/missing");
    globalThis.__error = null;
    __cm.on("request", function () {
      return Promise.reject({ errMsg: "no cache" });
    });
    wx.request({
      url: "https://api.test/missing",
      fail: function (error) { __error = error; }
    });
  `);
  await settle();
  assert.deepEqual(plain(h.read("__error")), { errMsg: "no cache" });
  assert.equal(
    bridgeRequests(h).filter((entry) => entry.method === "wx.request").length,
    0,
  );
});

test("deleteRule, deleteCache and clearCaches drop the cached data", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__cm = wx.createCacheManager({ origin: "https://api.test", mode: "always" });
    globalThis.__oneRule = __cm.addRule("/one");
    globalThis.__twoRule = __cm.addRule("/two");
    globalThis.__match = function (path) {
      return __cm.match({ url: "https://api.test" + path, method: "GET" });
    };
    globalThis.__done = [];
    wx.request({ url: "https://api.test/one", success: function (res) { __done.push(res); } });
    wx.request({ url: "https://api.test/two", success: function (res) { __done.push(res); } });
  `);
  await settle();
  const requests = bridgeRequests(h).filter((entry) => entry.method === "wx.request");
  assert.equal(requests.length, 2);
  for (const request of requests) {
    const path = String(request.params.url).endsWith("/one") ? "one" : "two";
    h.respond(request.id, {
      ok: true,
      result: { statusCode: 200, data: { path: path }, header: {} },
    });
  }
  await settle();
  const one = plain<Record<string, unknown>>(h.read("__match('/one')"));
  const two = plain<Record<string, unknown>>(h.read("__match('/two')"));
  assert.deepEqual(one.data, {
    statusCode: 200,
    data: { path: "one" },
    header: {},
    fromCache: true,
  });
  assert.deepEqual(two.data, {
    statusCode: 200,
    data: { path: "two" },
    header: {},
    fromCache: true,
  });

  h.evaluate(`__cm.deleteCache(${JSON.stringify(one.cacheId)});`);
  assert.equal(plain<Record<string, unknown>>(h.read("__match('/one')")).data, undefined);
  assert.deepEqual(plain<Record<string, unknown>>(h.read("__match('/two')")).data, {
    statusCode: 200,
    data: { path: "two" },
    header: {},
    fromCache: true,
  });

  h.evaluate(`__cm.clearCaches();`);
  assert.equal(plain<Record<string, unknown>>(h.read("__match('/two')")).data, undefined);

  h.evaluate(`__cm.deleteRule(__oneRule);`);
  assert.equal(plain(h.read("__match('/one')")), null);
  assert.notEqual(plain(h.read("__match('/two')")), null);

  h.evaluate(`__cm.deleteRules([__twoRule]);`);
  assert.equal(plain(h.read("__match('/two')")), null);
});

test("none mode starts and stops explicitly while always ignores start and stop", () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__cm = wx.createCacheManager({ origin: "https://api.test", mode: "none" });
    globalThis.__states = [__cm.state];
    __cm.start();
    __states.push(__cm.state);
    __cm.stop();
    __states.push(__cm.state);
    __cm.start();
    __states.push(__cm.state);
  `);
  assert.deepEqual(plain<number[]>(h.read("__states")), [0, 1, 0, 1]);

  const other = createHarness();
  other.evaluate(`
    globalThis.__cm = wx.createCacheManager({ mode: "always" });
    __cm.stop();
    globalThis.__state = __cm.state;
  `);
  assert.equal(other.read("__state"), 1);
});

test("extra.apiList caches a supported API result with fromCache", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__cm = wx.createCacheManager({
      mode: "always",
      extra: { apiList: ["wx.getSetting"] }
    });
    globalThis.__settings = [];
    wx.getSetting({ success: function (res) { __settings.push(res); } });
  `);
  await settle();
  const first = bridgeRequests(h).filter((entry) => entry.method === "wx.getSetting");
  assert.equal(first.length, 1);
  h.respond(first[0].id, {
    ok: true,
    result: { authSetting: { "scope.userLocation": true } },
  });
  await settle();
  assert.deepEqual(plain<unknown[]>(h.read("__settings")), [
    { authSetting: { "scope.userLocation": true } },
  ]);

  h.evaluate(`wx.getSetting({ success: function (res) { __settings.push(res); } });`);
  await settle();
  assert.equal(
    bridgeRequests(h).filter((entry) => entry.method === "wx.getSetting").length,
    1,
  );
  assert.deepEqual(plain<unknown[]>(h.read("__settings"))[1], {
    authSetting: { "scope.userLocation": true },
    fromCache: true,
  });
});

test("file manager writes, reads and encodes through qchat.fs", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__write = null;
    globalThis.__read = null;
    wx.getFileSystemManager().writeFile({
      filePath: "wxfile://usr/a.txt",
      data: "\u0041\u00e9",
      encoding: "utf8",
      success: function (res) { globalThis.__write = res; },
    });
  `);
  await settle();
  const write = bridgeRequests(h).find((entry) => entry.method === "qchat.fs");
  assert.ok(write);
  assert.equal(write.params.op, "writeFile");
  assert.equal(write.params.filePath, "wxfile://usr/a.txt");
  assert.equal(write.params.dataBase64, Buffer.from("\u0041\u00e9", "utf8").toString("base64"));
  h.respond(write.id, { ok: true, result: {} });
  await settle();
  assert.equal(h.read<boolean>("__write !== null"), true);

  h.evaluate(`
    wx.getFileSystemManager().readFile({
      filePath: "wxfile://usr/a.txt",
      encoding: "utf8",
      success: function (res) { globalThis.__read = res; },
    });
  `);
  await settle();
  const read = bridgeRequests(h).filter((entry) => entry.method === "qchat.fs").at(-1);
  assert.ok(read);
  assert.equal(read.params.op, "readFile");
  h.respond(read.id, { ok: true, result: { dataBase64: Buffer.from("\u0041\u00e9", "utf8").toString("base64") } });
  await settle();
  assert.equal(h.read<string>("__read.data"), "\u0041\u00e9");
});

test("file manager sync methods cross qchat.fs and build Stats", () => {
  const h = createHarness();
  h.evaluate(`wx.getFileSystemManager().writeFileSync("wxfile://usr/b.bin", "4869", "hex");`);
  assert.equal(h.store.get("fs:wxfile://usr/b.bin"), Buffer.from("Hi", "utf8").toString("base64"));

  h.evaluate(`globalThis.__hex = wx.getFileSystemManager().readFileSync("wxfile://usr/b.bin", "hex");`);
  assert.equal(h.read<string>("__hex"), "4869");

  const stats = plain<Record<string, unknown>>(h.read("wx.getFileSystemManager().statSync('wxfile://usr/b.bin')"));
  assert.equal((stats as { size: number }).size, 3);
  assert.deepEqual(plain<string[]>(h.read("wx.getFileSystemManager().readdirSync('wxfile://usr')")), ["a.txt", "b.txt"]);
});

test("file manager decodes zip entries and reports a missing one", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__zip = null;
    wx.getFileSystemManager().readZipEntry({
      filePath: "wxfile://usr/a.zip",
      entries: [{ path: "a.txt" }, { path: "missing.txt" }],
      encoding: "utf8",
      success: function (res) { globalThis.__zip = res; },
    });
  `);
  await settle();
  const request = bridgeRequests(h).filter((entry) => entry.method === "qchat.fs").at(-1);
  assert.ok(request);
  assert.deepEqual(request.params.entries, [{ path: "a.txt" }, { path: "missing.txt" }]);
  h.respond(request.id, {
    ok: true,
    result: {
      entries: {
        "a.txt": { dataBase64: Buffer.from("hello", "utf8").toString("base64") },
        "missing.txt": { dataBase64: "", errMsg: "the entry does not exist." },
      },
    },
  });
  await settle();
  assert.equal(h.read<string>("__zip.entries['a.txt'].data"), "hello");
  assert.equal(h.read<string>("__zip.entries['missing.txt'].errMsg"), "the entry does not exist.");
});

test("InnerAudioContext posts qchat.audio calls and mirrors player events", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__audioLog = [];
    globalThis.__audio = wx.createInnerAudioContext();
    __audio.onPlay(function () { __audioLog.push(["play"]); });
    __audio.onTimeUpdate(function () { __audioLog.push(["time", __audio.currentTime]); });
    __audio.onError(function (event) { __audioLog.push(["error", event.errMsg]); });
  `);
  const open = h.messages.at(-1)!;
  assert.equal(open.payload.method, "qchat.audio");
  assert.deepEqual(open.payload.params, { contextId: "a1", op: "open", background: false });
  h.respond(String(open.payload.id), { ok: true, result: {} });
  await settle();

  h.evaluate(`
    __audio.src = "wxfile://tmp_a.mp3";
    __audio.volume = 0.5;
    __audio.playbackRate = 1.5;
    __audio.loop = true;
    __audio.startTime = 2;
    __audio.play();
  `);
  await settle();
  const play = h.messages.at(-1)!;
  assert.equal(play.payload.method, "qchat.audio");
  assert.deepEqual(play.payload.params, {
    contextId: "a1",
    op: "play",
    src: "wxfile://tmp_a.mp3",
    startTime: 2,
    loop: true,
    volume: 0.5,
    playbackRate: 1.5,
    obeyMuteSwitch: true,
    background: false,
  });
  h.respond(String(play.payload.id), { ok: true, result: {} });
  await settle();

  h.engine.evaluate(`__qchatTaskEvent("a1", "play", "{}")`, "task.js");
  h.engine.evaluate(
    `__qchatTaskEvent("a1", "timeUpdate", ${JSON.stringify(JSON.stringify({ currentTime: 3.5, duration: 12 }))})`,
    "task.js",
  );
  assert.equal(h.read("__audio.paused"), false);
  assert.equal(h.read("__audio.currentTime"), 3.5);
  assert.equal(h.read("__audio.duration"), 12);

  h.evaluate(`__audio.pause();`);
  await settle();
  assert.deepEqual(h.messages.at(-1)!.payload.params, { contextId: "a1", op: "pause" });
  h.respond(String(h.messages.at(-1)!.payload.id), { ok: true, result: {} });
  await settle();

  h.evaluate(`__audio.seek(7);`);
  await settle();
  assert.deepEqual(h.messages.at(-1)!.payload.params, { contextId: "a1", op: "seek", position: 7 });
  h.respond(String(h.messages.at(-1)!.payload.id), { ok: true, result: {} });
  await settle();

  // A player error is informational: the context stays usable.
  h.engine.evaluate(`__qchatTaskEvent("a1", "error", ${JSON.stringify(JSON.stringify({ errMsg: "boom" }))})`, "task.js");
  assert.deepEqual(plain<unknown[]>(h.read("__audioLog")), [
    ["play"],
    ["time", 3.5],
    ["error", "boom"],
  ]);

  h.evaluate(`__audio.destroy();`);
  await settle();
  assert.deepEqual(h.messages.at(-1)!.payload.params, { contextId: "a1", op: "destroy" });
});

test("a rejected qchat.audio call reaches onError", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__audioErrors = [];
    globalThis.__failing = wx.createInnerAudioContext();
    __failing.onError(function (event) { __audioErrors.push(event.errMsg); });
  `);
  const open = h.messages.at(-1)!;
  h.respond(String(open.payload.id), { ok: true, result: {} });
  await settle();
  h.evaluate(`__failing.src = "missing.mp3"; __failing.play();`);
  await settle();
  const play = h.messages.at(-1)!;
  assert.equal(play.payload.method, "qchat.audio");
  h.respond(String(play.payload.id), { ok: false, error: { code: "API_FAILED", message: "no such file" } });
  await settle();
  assert.deepEqual(plain<unknown[]>(h.read("__audioErrors")), ["no such file"]);
});

test("the background audio manager starts when src is set", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__bg = wx.getBackgroundAudioManager();
    __bg.title = "Episode";
    __bg.epname = "One";
  `);
  const open = h.messages.at(-1)!;
  assert.deepEqual(open.payload.params, { contextId: "b1", op: "open", background: true });
  h.respond(String(open.payload.id), { ok: true, result: {} });
  await settle();
  assert.equal(h.read("__bg.title"), "Episode");
  assert.equal(h.read("__bg.epname"), "One");

  h.evaluate(`__bg.src = "https://cdn.example.com/a.mp3";`);
  await settle();
  const play = h.messages.at(-1)!;
  const params = play.payload.params as Record<string, unknown>;
  assert.equal(params.op, "play");
  assert.equal(params.contextId, "b1");
  assert.equal(params.background, true);
});

test("setInnerAudioOption and getAvailableAudioSources cross the bridge", async () => {
  const h = createHarness();
  h.evaluate(`
    globalThis.__audioOption = wx.setInnerAudioOption({ mixWithOther: true, obeyMuteSwitch: false });
    globalThis.__sources = wx.getAvailableAudioSources();
  `);
  await settle();
  const option = h.messages[h.messages.length - 2]!;
  const sources = h.messages[h.messages.length - 1]!;
  assert.equal(option.payload.method, "wx.setInnerAudioOption");
  assert.deepEqual(option.payload.params, { mixWithOther: true, obeyMuteSwitch: false });
  assert.equal(sources.payload.method, "wx.getAvailableAudioSources");
  assert.deepEqual(sources.payload.params, {});
});
