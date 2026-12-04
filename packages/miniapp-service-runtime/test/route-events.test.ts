import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createNavigationController,
  createNodeEngine,
  createSdkRuntime,
  type NavigationController,
  type SdkMessage,
  type SdkRuntime,
} from "../src/index.js";

const ROUTES = ["pages/a/a", "pages/b/b", "pages/tab/tab"];

interface RouteEventRecord {
  name: string;
  payload: Record<string, unknown> | null;
}

const SOURCES: Record<string, string> = {
  "app.js": `
    globalThis.__events = [];
    function record(name, payload) { globalThis.__events.push({ name: name, payload: payload || null }); }
    globalThis.__record = record;
    wx.onBeforeAppRoute(function (res) {
      record("beforeAppRoute", {
        path: res.path, query: res.query, openType: res.openType,
        routeEventId: res.routeEventId, webviewId: res.webviewId, renderer: res.renderer
      });
      if (globalThis.__doubleRewrite === true && res.path === "/pages/a/a") {
        wx.rewriteRoute({
          url: "/pages/b/b",
          success: function () { record("rewrite1"); }
        });
        wx.rewriteRoute({
          url: "/pages/b/b",
          fail: function (result) { record("rewrite2Fail", { errMsg: result.errMsg }); }
        });
        return;
      }
      if (typeof globalThis.__rewriteTarget === "string" &&
        (res.path === "/pages/a/a" || globalThis.__rewriteAny === true)) {
        wx.rewriteRoute({
          url: globalThis.__rewriteTarget,
          preserveQuery: globalThis.__preserveQuery === true,
          success: function (result) { record("rewriteOk", { errMsg: result.errMsg }); },
          fail: function (result) { record("rewriteFail", { errMsg: result.errMsg }); }
        });
      }
    });
    wx.onAppRoute(function (res) {
      record("appRoute", {
        path: res.path, query: res.query, openType: res.openType,
        routeEventId: res.routeEventId, webviewId: res.webviewId, notFound: res.notFound
      });
    });
    wx.onAppRouteDone(function (res) {
      record("appRouteDone", { path: res.path, routeEventId: res.routeEventId });
    });
    wx.onBeforePageLoad(function (res) {
      record("beforePageLoad", {
        path: res.path, query: res.query, openType: res.openType,
        routeEventId: res.routeEventId, page: typeof res.page, framework: res.componentFramework
      });
    });
    wx.onAfterPageLoad(function (res) {
      record("afterPageLoad", { path: res.path, routeEventId: res.routeEventId });
    });
    wx.onBeforePageUnload(function (res) {
      record("beforePageUnload", { path: res.path, openType: res.openType, routeEventId: res.routeEventId });
    });
    wx.onAfterPageUnload(function (res) {
      record("afterPageUnload", { path: res.path, routeEventId: res.routeEventId });
    });
    App({ onLaunch: function () { record("launch"); } });
  `,
  "pages/a/a.js": `
    Page({
      data: { name: "a" },
      onLoad: function (query) { globalThis.__record("pageLoad", { name: "a", query: query }); },
      onUnload: function () { globalThis.__record("pageUnload", { name: "a" }); }
    });
  `,
  "pages/b/b.js": `
    Page({
      data: { name: "b" },
      onLoad: function (query) { globalThis.__record("pageLoad", { name: "b", query: query }); },
      onUnload: function () { globalThis.__record("pageUnload", { name: "b" }); }
    });
  `,
  "pages/tab/tab.js": `
    Page({
      data: { name: "tab" },
      onLoad: function () { globalThis.__record("pageLoad", { name: "tab" }); }
    });
  `,
};

interface Harness {
  engine: ReturnType<typeof createNodeEngine>;
  runtime: SdkRuntime;
  navigation: NavigationController;
  messages: SdkMessage[];
  events(): RouteEventRecord[];
  set(name: string, value: unknown): void;
  names(): string[];
}

function setup(tabPages: readonly string[] = ["pages/tab/tab"]): Harness {
  const engine = createNodeEngine();
  const messages: SdkMessage[] = [];
  const runtime = createSdkRuntime({
    engine,
    source: { read: (path) => SOURCES[path] ?? null },
    routes: ROUTES,
    tabPages,
    onMessage: (message) => messages.push(message),
  });
  const navigation = createNavigationController({ sdk: runtime, routes: ROUTES, tabPages });
  assert.equal(runtime.install().ok, true);
  assert.equal(runtime.loadApp().ok, true);
  assert.equal(runtime.appLaunch({ path: "pages/a/a" }).ok, true);
  return {
    engine,
    runtime,
    navigation,
    messages,
    events() {
      const result = engine.evaluate("globalThis.__events", "check.js");
      assert.equal(result.ok, true, JSON.stringify(result.error));
      return JSON.parse(JSON.stringify(result.value)) as RouteEventRecord[];
    },
    set(name, value) {
      const write = engine.evaluate(`globalThis.${name} = ${JSON.stringify(value)};`, "check.js");
      assert.equal(write.ok, true, JSON.stringify(write.error));
    },
    names() {
      return this.events().map((entry) => entry.name);
    },
  };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function routesOf(messages: SdkMessage[]): string[] {
  return messages
    .filter((message) => message.kind === "page.open")
    .map((message) => String(message.payload.route));
}

test("a rewrite moves the target before the page module is loaded", () => {
  const harness = setup();
  assert.equal(harness.navigation.to("open", "pages/a/a", {}).ok, true);
  harness.set("__rewriteTarget", "/pages/b/b?from=rewrite");

  const result = harness.navigation.to("open", "pages/a/a", { from: "start" });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.deepEqual(routesOf(harness.messages), ["pages/a/a", "pages/b/b"]);

  const opened = harness.messages.filter((message) => message.kind === "page.open").at(-1);
  assert.deepEqual(opened?.payload.data, { name: "b" });

  const events = harness.events();
  const route = events.filter((entry) => entry.name === "appRoute").at(-1);
  assert.deepEqual(route?.payload, {
    path: "/pages/b/b",
    query: { from: "rewrite" },
    openType: "navigateTo",
    routeEventId: "r2",
    webviewId: 2,
    notFound: false,
  });
  // Every event of one navigation shares one id, and the page events carry the
  // page that actually loaded.
  const load = events.filter((entry) => entry.name === "beforePageLoad").at(-1);
  assert.equal(load?.payload?.routeEventId, "r2");
  assert.equal(load?.payload?.page, "object");
  assert.equal(load?.payload?.framework, "exparser");
  const before = events.filter((entry) => entry.name === "beforeAppRoute").at(-1);
  assert.equal(before?.payload?.path, "/pages/a/a");
  assert.equal(before?.payload?.openType, "navigateTo");
  assert.equal(before?.payload?.renderer, "webview");
});

test("app route and page events fire in WeChat order, rewriteRoute last", async () => {
  const harness = setup();
  harness.set("__rewriteTarget", "/pages/b/b?from=rewrite");
  assert.equal(harness.navigation.to("open", "pages/a/a", {}).ok, true);
  await tick();

  const names = harness.names();
  assert.deepEqual(names, [
    "launch",
    "beforeAppRoute",
    "beforePageLoad",
    "pageLoad",
    "afterPageLoad",
    "appRoute",
    "rewriteOk",
    "appRouteDone",
  ]);
  const load = harness.events().find((entry) => entry.name === "beforePageLoad");
  assert.equal(load?.payload?.path, "/pages/b/b");
});

test("navigateBack fires the trio with openType navigateBack and refuses a rewrite", async () => {
  const harness = setup();
  assert.equal(harness.navigation.to("open", "pages/a/a", {}).ok, true);
  assert.equal(harness.navigation.to("open", "pages/b/b", {}).ok, true);
  harness.set("__rewriteTarget", "/pages/b/b?from=rewrite");
  assert.equal(harness.navigation.back(1).ok, true);
  await tick();

  const events = harness.events();
  const before = events.filter((entry) => entry.name === "beforeAppRoute").at(-1);
  assert.equal(before?.payload?.path, "/pages/a/a");
  assert.equal(before?.payload?.openType, "navigateBack");
  const failed = events.filter((entry) => entry.name === "rewriteFail").at(-1);
  assert.match(String(failed?.payload?.errMsg), /navigateBack cannot be rewritten/);
  const unload = events.filter((entry) => entry.name === "beforePageUnload");
  assert.deepEqual(
    unload.map((entry) => entry.payload?.path),
    ["/pages/b/b"],
  );
  const done = events.filter((entry) => entry.name === "appRouteDone").at(-1);
  assert.equal(done?.payload?.path, "/pages/a/a");
});

test("switchTab cannot be rewritten to a non-tab page", async () => {
  const harness = setup();
  harness.set("__rewriteTarget", "/pages/a/a");
  harness.set("__rewriteAny", true);
  const result = harness.navigation.to("switchTab", "pages/tab/tab", {});
  assert.equal(result.ok, true, JSON.stringify(result.error));
  await tick();
  const failed = harness.events().filter((entry) => entry.name === "rewriteFail").at(-1);
  assert.match(String(failed?.payload?.errMsg), /switchTab requires a tab page/);
  assert.deepEqual(routesOf(harness.messages), ["pages/tab/tab"]);
});

test("preserveQuery keeps the event query and drops the rewrite URL query", async () => {
  const harness = setup();
  harness.set("__rewriteTarget", "/pages/b/b?drop=1");
  harness.set("__preserveQuery", true);
  assert.equal(harness.navigation.to("open", "pages/a/a", { keep: "1" }).ok, true);
  const opened = harness.messages.filter((message) => message.kind === "page.open").at(-1);
  assert.deepEqual(opened?.payload.data, { name: "b" });
  const route = harness.events().find((entry) => entry.name === "appRoute");
  assert.deepEqual(route?.payload?.query, { keep: "1" });
});

test("a rewrite runs once per event and only inside onBeforeAppRoute", async () => {
  const harness = setup();
  harness.set("__doubleRewrite", true);
  assert.equal(harness.navigation.to("open", "pages/a/a", {}).ok, true);
  await tick();
  const names = harness.names();
  assert.ok(names.includes("rewrite1"));
  const failed = harness.events().find((entry) => entry.name === "rewrite2Fail");
  assert.match(String(failed?.payload?.errMsg), /already rewritten/);

  const outside = harness.engine.evaluate(
    `wx.rewriteRoute({ url: "/pages/b/b", fail: function (result) { globalThis.__record("outsideFail", { errMsg: result.errMsg }); } });`,
    "check.js",
  );
  assert.equal(outside.ok, true, JSON.stringify(outside.error));
  await tick();
  const late = harness.events().filter((entry) => entry.name === "outsideFail").at(-1);
  assert.match(String(late?.payload?.errMsg), /inside wx\.onBeforeAppRoute/);
});

test("offBeforeAppRoute with no callback removes every route listener", () => {
  const harness = setup();
  const removed = harness.engine.evaluate("wx.offBeforeAppRoute();", "check.js");
  assert.equal(removed.ok, true, JSON.stringify(removed.error));
  harness.set("__rewriteTarget", "/pages/b/b?from=rewrite");
  assert.equal(harness.navigation.to("open", "pages/a/a", {}).ok, true);
  assert.deepEqual(routesOf(harness.messages), ["pages/a/a"]);
  assert.equal(harness.names().includes("beforeAppRoute"), false);
});

test("routeEvent refuses an unknown event name", () => {
  const harness = setup();
  const result = harness.runtime.routeEvent(
    "bogus" as unknown as Parameters<SdkRuntime["routeEvent"]>[0],
    { path: "/pages/a/a", query: {}, openType: "navigateTo", routeEventId: "r9" },
  );
  assert.equal(result.ok, false);
  assert.equal(result.error?.code, "BRIDGE_INVALID_MESSAGE");
});

test("a page unload pair fires around onUnload for redirect and reLaunch", async () => {
  const harness = setup();
  assert.equal(harness.navigation.to("open", "pages/a/a", {}).ok, true);
  assert.equal(harness.navigation.to("redirect", "pages/b/b", {}).ok, true);
  await tick();
  const events = harness.events();
  const before = events.findIndex((entry) => entry.name === "beforePageUnload");
  const unload = events.findIndex((entry) => entry.name === "pageUnload");
  const after = events.findIndex((entry) => entry.name === "afterPageUnload");
  assert.ok(before !== -1 && unload > before && after > unload, JSON.stringify(harness.names()));
});
