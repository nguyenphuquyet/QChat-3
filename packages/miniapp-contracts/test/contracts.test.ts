import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validateRenderNode,
  countNodes,
  VIEW_RENDER_EVENT,
  APP_LIFECYCLE,
  PAGE_LIFECYCLE,
  COMPONENT_LIFECYCLE,
  isLifecycleName,
  canTransitionApp,
  canTransitionPage,
  isPermission,
  validateDeclaredPermissions,
  SYSTEM_PERMISSION_FOR,
  IMPLICIT_PERMISSIONS,
  COMPONENT_REGISTRY,
  componentsForPriority,
  componentByName,
  API_REGISTRY,
  apiByName,
  bridgeMethodAllowlist,
  isErrorCode,
  ERROR_CODES,
  miniAppError,
  isSafePackagePath,
  isSafeRoute,
  isSemver,
  isSha256,
  METRICS,
  median,
  judgeMetric,
  formatMetricResult,
  validateViewCommand,
  validateViewCommandReply,
  VIEW_COMMAND_TAGS,
  VIEW_COMMAND_REPLY_HANDLER,
  PAGE_META_EVENT_HANDLER,
  NAVIGATOR_EVENT_HANDLER,
  NAVIGATOR_OPEN_TYPES,
  NAVIGATOR_TARGETS,
  validatePageMeta,
  validateNavigatorRequest,
  validateViewChrome,
  VIEW_CHROME_EVENT,
  MAX_VIEW_COMMAND_BYTES,
  utf8Length,
} from "../src/index.js";

test("lifecycle names are recognised and not treated as wx APIs", () => {
  for (const name of [...APP_LIFECYCLE, ...PAGE_LIFECYCLE, ...COMPONENT_LIFECYCLE]) {
    assert.equal(isLifecycleName(name), true, name);
  }
  assert.equal(isLifecycleName("showToast"), false);
});

test("app and page state machines reject invalid transitions", () => {
  assert.equal(canTransitionApp("created", "launching"), true);
  assert.equal(canTransitionApp("closed", "running"), false);
  assert.equal(canTransitionPage("ready", "hidden"), true);
  assert.equal(canTransitionPage("unloaded", "ready"), false);
});

test("permissions: known names, unknown rejected, duplicates removed", () => {
  assert.equal(isPermission("camera"), true);
  assert.equal(isPermission("telepathy"), false);
  assert.deepEqual(validateDeclaredPermissions(["storage", "storage", "network"]), {
    ok: true,
    permissions: ["storage", "network"],
  });
  const bad = validateDeclaredPermissions(["storage", "telepathy"]);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.deepEqual(bad.unknown, ["telepathy"]);
});

test("implicit permissions need no prompt", () => {
  assert.deepEqual([...IMPLICIT_PERMISSIONS].sort(), ["network", "storage"]);
  assert.equal(SYSTEM_PERMISSION_FOR.camera, "android.permission.CAMERA");
  assert.equal(SYSTEM_PERMISSION_FOR.storage, undefined);
});

test("component registry has the P0 set from the specification", () => {
  const p0 = componentsForPriority("P0").map((component) => component.name);
  assert.deepEqual(p0.sort(), ["button", "image", "input", "scroll-view", "text", "view"]);
  assert.equal(componentByName("navigationBar"), undefined);
  assert.equal(COMPONENT_REGISTRY.every((component) => component.inPage), true);
});

test("P2 components carry an honest status", () => {
  const p2 = componentsForPriority("P2").map((component) => component.name);
  assert.deepEqual(p2, ["video", "canvas", "map", "camera"]);
  for (const name of ["video", "canvas", "map", "camera"]) {
    assert.equal(componentByName(name)?.status, "Partial", `${name} must be drawn as a partial component`);
  }
});

test("navigator and page-meta are P1 components with honest status", () => {
  for (const name of ["navigator", "page-meta"]) {
    const definition = componentByName(name);
    assert.ok(definition, `${name} is in the registry`);
    assert.equal(definition?.priority, "P1");
    assert.equal(definition?.status, "Partial");
  }
  assert.deepEqual(componentByName("navigator")?.properties, [
    "url",
    "open-type",
    "delta",
    "target",
    "app-id",
    "path",
    "extra-data",
    "version",
    "hover-class",
    "hover-stop-propagation",
    "hover-start-time",
    "hover-stay-time",
  ]);
  assert.deepEqual(componentByName("navigator")?.events, ["success", "fail", "complete"]);
  assert.equal(componentByName("page-meta")?.properties.includes("navigation-bar-title-text"), true);
});

test("API registry entries are complete and unique", () => {
  const names = API_REGISTRY.map((api) => api.name);
  assert.equal(new Set(names).size, names.length);
  for (const api of API_REGISTRY) {
    // `wx.*` is the WeChat surface; a `qchat.*` entry is QChat-namespaced by
    // design (ADR 006 item 2, ADR 015) and must not pretend to be WeChat.
    assert.match(api.name, /^(wx\.[a-zA-Z0-9]+|qchat\.[a-zA-Z0-9]+)$/);
    assert.ok(api.summary.length > 0);
    assert.ok(api.platforms.length > 0);
    if (api.permission) assert.equal(isPermission(api.permission), true);
    for (const code of api.errors) assert.equal(isErrorCode(code), true, `${api.name}: ${code}`);
  }
});

test("the bridge allowlist is derived from the registry", () => {
  const allowlist = bridgeMethodAllowlist();
  assert.ok(allowlist.includes("wx.navigateTo"));
  assert.ok(allowlist.includes("wx.request"));
  assert.ok(allowlist.includes("qchat.setColorScheme"));
  assert.equal(allowlist.includes("wx.notAnApi"), false);
  for (const method of ["wx.setNavigationBarTitle", "wx.showNavigationBarLoading", "wx.hideNavigationBarLoading"]) {
    assert.ok(allowlist.includes(method), method);
  }
  assert.equal(apiByName("wx.showToast")?.milestone, "M4");
  assert.equal(apiByName("wx.hideToast")?.milestone, "M4");
  assert.equal(apiByName("wx.onThemeChange")?.milestone, "M7");
  // QChat-namespaced entries are the runtime theme switch, the internal task
  // driver behind uploadFile/downloadFile/connectSocket, the raw TCP and UDP
  // drivers, the file-system driver behind getFileSystemManager, the audio
  // player driver behind the inner and background audio managers, and the view
  // command drivers behind canvas/camera/map, selector queries and text
  // measurement. WeChat APIs are never renamed into the QChat namespace and
  // QChat APIs never pretend to be `wx.*`.
  assert.deepEqual(
    API_REGISTRY.filter((api) => !api.name.startsWith("wx.")).map((api) => api.name),
    ["qchat.setColorScheme", "qchat.task", "qchat.tcp", "qchat.udp", "qchat.fs", "qchat.audio", "qchat.query", "qchat.text", "qchat.canvas", "qchat.camera", "qchat.map", "qchat.cryptoRandom", "qchat.page"],
  );
});

test("MVP APIs cover navigation, storage, network, UI and system info", () => {
  const mvp = API_REGISTRY.filter((api) => api.milestone === "M4").map((api) => api.name);
  for (const required of [
    "wx.navigateTo", "wx.redirectTo", "wx.switchTab", "wx.navigateBack", "wx.reLaunch",
    "wx.setStorage", "wx.getStorage", "wx.removeStorage", "wx.clearStorage",
    "wx.setStorageSync", "wx.getStorageSync", "wx.removeStorageSync", "wx.clearStorageSync",
    "wx.request", "wx.showToast", "wx.showModal", "wx.showLoading", "wx.hideLoading",
    "wx.getSystemInfoSync",
  ]) {
    assert.ok(mvp.includes(required), required);
  }
});

test("error codes are unique, documented and typed", () => {
  assert.equal(isErrorCode("API_FAILED"), true);
  assert.equal(isErrorCode("api_failed"), false);
  for (const [code, entry] of Object.entries(ERROR_CODES)) {
    assert.match(code, /^[A-Z][A-Z0-9_]+$/);
    assert.equal(typeof entry.retryable, "boolean");
    assert.ok(entry.message.length > 0);
  }
  const error = miniAppError("API_FAILED");
  assert.equal(error.message, ERROR_CODES.API_FAILED.message);
});

test("path, route, semver and hash validators", () => {
  assert.equal(isSafePackagePath("pages/index/index.js"), true);
  assert.equal(isSafePackagePath("../escape.js"), false);
  assert.equal(isSafePackagePath("/abs.js"), false);
  assert.equal(isSafePackagePath("C:/x.js"), false);
  assert.equal(isSafePackagePath("a\\b.js"), false);
  assert.equal(isSafePackagePath("a//b.js"), false);
  assert.equal(isSafeRoute("pages/index/index"), true);
  assert.equal(isSafeRoute("pages/index/index.json"), false);
  assert.equal(isSafeRoute("pages/index/index?x=1"), false);
  assert.equal(isSemver("1.2.3"), true);
  assert.equal(isSemver("1.2"), false);
  assert.equal(isSha256("a".repeat(64)), true);
  assert.equal(isSha256("A".repeat(64)), false);
});

test("view commands validate their target, verb and payload size", () => {
  const command = { commandId: "c1", tag: "canvas", target: "cv2d", command: "draw", params: { actions: [] } };
  assert.equal(validateViewCommand(command), true);
  assert.equal(validateViewCommand({ ...command, tag: "script" }), false);
  assert.equal(validateViewCommand({ ...command, commandId: "x1" }), false);
  assert.equal(validateViewCommand({ ...command, target: "a\u0000b" }), false);
  assert.equal(validateViewCommand({ ...command, command: "1bad" }), false);
  assert.equal(validateViewCommand({ ...command, params: [] }), false);
  assert.deepEqual([...VIEW_COMMAND_TAGS], ["canvas", "camera", "font", "map", "navigator", "overlay", "page", "query", "system", "text"]);
  assert.equal(VIEW_COMMAND_REPLY_HANDLER, "__qchatViewCommand");
  assert.equal(MAX_VIEW_COMMAND_BYTES, 512 * 1024);
  const oversized = { ...command, params: { blob: "x".repeat(MAX_VIEW_COMMAND_BYTES + 1) } };
  assert.equal(validateViewCommand(oversized), false);
});

test("view command replies validate the command id and result shape", () => {
  assert.equal(validateViewCommandReply({ commandId: "c1", ok: true, result: { width: 1 } }), true);
  assert.equal(validateViewCommandReply({ commandId: "c1", ok: false, error: { code: "API_FAILED", message: "no" } }), true);
  assert.equal(validateViewCommandReply({ commandId: "nope", ok: true }), false);
  assert.equal(validateViewCommandReply({ commandId: "c1", ok: "yes" }), false);
  assert.equal(validateViewCommandReply({ commandId: "c1", ok: true, result: [] }), false);
  assert.equal(validateViewCommandReply({ commandId: "c1", ok: false, error: { code: "" } }), false);
});

test("render trees accept only QChat web components", () => {
  assert.equal(validateRenderNode({ type: "element", tag: "wx-view", props: {}, children: [] }), true);
  assert.equal(validateRenderNode({ type: "element", tag: "script", props: {}, children: [] }), false);
  assert.equal(validateRenderNode({ type: "element", tag: "iframe", props: {}, children: [] }), false);
  assert.equal(validateRenderNode({ type: "element", tag: "wx-view", props: { onclick: "x" }, children: [] }), true);
  assert.equal(validateRenderNode({ type: "element", tag: "wx-view", props: { "a b": "x" }, children: [] }), false);
  assert.equal(validateRenderNode({ type: "text", text: "ok" }), true);
  assert.equal(VIEW_RENDER_EVENT, "view.render");
  assert.equal(countNodes({ type: "element", tag: "wx-view", props: {}, children: [{ type: "text", text: "a" }] }), 2);
});

test("page-meta snapshots validate every field it accepts", () => {
  assert.equal(PAGE_META_EVENT_HANDLER, "__qchatPageMeta");
  assert.equal(NAVIGATOR_EVENT_HANDLER, "__qchatNavigator");
  assert.equal(validatePageMeta({}), true);
  assert.equal(
    validatePageMeta({
      backgroundColor: "#fff",
      backgroundTextStyle: "dark",
      navigationBarBackgroundColor: "#112233",
      navigationBarTitleText: "Chat",
      navigationBarTextStyle: "white",
      navigationStyle: "custom",
      pageStyle: "padding: 8px",
      rootFontSize: "16px",
    }),
    true,
  );
  assert.equal(validatePageMeta({ backgroundColor: "red" }), false);
  assert.equal(validatePageMeta({ backgroundColor: "#12345" }), false);
  assert.equal(validatePageMeta({ backgroundTextStyle: "grey" }), false);
  assert.equal(validatePageMeta({ navigationBarTextStyle: "black " }), false);
  assert.equal(validatePageMeta({ navigationStyle: "none" }), false);
  assert.equal(validatePageMeta({ rootFontSize: "big" }), false);
  assert.equal(validatePageMeta({ navigationBarTitleText: "a\nb" }), false);
  assert.equal(validatePageMeta({ pageStyle: "a\u0000b" }), false);
  assert.equal(validatePageMeta({ unknown: true }), false);
  assert.equal(validatePageMeta(null), false);
});

test("chrome snapshots describe the navigation bar the WebView draws", () => {
  assert.equal(VIEW_CHROME_EVENT, "view.chrome");
  const navigation = {
    visible: true,
    title: "Chat",
    backgroundColor: "#ffffff",
    frontColor: "#000000",
    loading: false,
    back: true,
    home: false,
    homeRoute: "",
  };
  assert.equal(validateViewChrome({ navigation }), true);
  assert.equal(validateViewChrome({ navigation: null }), true);
  assert.equal(validateViewChrome({}), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, visible: "yes" } }), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, title: "a\nb" } }), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, backgroundColor: "#fff" } }), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, frontColor: "white" } }), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, loading: 1 } }), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, back: "no" } }), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, home: "no" } }), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, home: true, homeRoute: "pages/next/next" } }), true);
  assert.equal(validateViewChrome({ navigation: { ...navigation, home: true, homeRoute: "/pages/next/next" } }), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, homeRoute: "pages/../next" } }), false);
  assert.equal(validateViewChrome({ navigation: { ...navigation, extra: 1 } }), false);
  assert.equal(validateViewChrome({ navigation, extra: 1 }), false);
  assert.equal(validateViewChrome([]), false);
});

test("chrome snapshots carry a validated tab bar", () => {
  const navigation = {
    visible: true,
    title: "Chat",
    backgroundColor: "#ffffff",
    frontColor: "#000000",
    loading: false,
    back: false,
    home: false,
    homeRoute: "",
  };
  const item = {
    pagePath: "pages/index/index",
    text: "Home",
    iconPath: "assets/home.png",
    selectedIconPath: "assets/home-active.png",
    badge: null,
    redDot: false,
  };
  const tabBar = {
    visible: true,
    selected: 0,
    color: "#7a7e83",
    selectedColor: "#3cc51f",
    backgroundColor: "#ffffff",
    borderStyle: "black",
    position: "bottom",
    items: [item, { ...item, pagePath: "pages/me/me", text: "Me", badge: "2" }],
  };
  assert.equal(validateViewChrome({ navigation, tabBar }), true);
  assert.equal(validateViewChrome({ navigation, tabBar: null }), true);
  assert.equal(validateViewChrome({ navigation, tabBar: { ...tabBar, selected: 2 } }), false);
  assert.equal(validateViewChrome({ navigation, tabBar: { ...tabBar, selected: -1 } }), false);
  assert.equal(validateViewChrome({ navigation, tabBar: { ...tabBar, items: [] } }), false);
  assert.equal(validateViewChrome({ navigation, tabBar: { ...tabBar, color: "green" } }), false);
  assert.equal(validateViewChrome({ navigation, tabBar: { ...tabBar, borderStyle: "grey" } }), false);
  assert.equal(validateViewChrome({ navigation, tabBar: { ...tabBar, position: "left" } }), false);
  assert.equal(validateViewChrome({ navigation, tabBar: { ...tabBar, extra: 1 } }), false);
  const badItem = (patch: Record<string, unknown>) => ({
    navigation,
    tabBar: { ...tabBar, items: [{ ...item, ...patch }] },
  });
  assert.equal(validateViewChrome(badItem({ pagePath: "/pages/index/index" })), false);
  assert.equal(validateViewChrome(badItem({ pagePath: "pages/../index/index" })), false);
  assert.equal(validateViewChrome(badItem({ text: "a\nb" })), false);
  assert.equal(validateViewChrome(badItem({ iconPath: "https://example.com/icon.png" })), false);
  assert.equal(validateViewChrome(badItem({ iconPath: "/assets/icon.png" })), false);
  assert.equal(validateViewChrome(badItem({ iconPath: "assets/../icon.png" })), false);
  assert.equal(validateViewChrome(badItem({ badge: "12345" })), false);
  assert.equal(validateViewChrome(badItem({ badge: "" })), false);
  assert.equal(validateViewChrome(badItem({ badge: "1", redDot: true })), false);
  assert.equal(validateViewChrome(badItem({ redDot: "yes" })), false);
  assert.equal(validateViewChrome(badItem({ extra: 1 })), false);
});

test("chrome snapshots carry a validated page background", () => {
  const navigation = {
    visible: true,
    title: "Chat",
    backgroundColor: "#ffffff",
    frontColor: "#000000",
    loading: false,
    back: false,
    home: false,
    homeRoute: "",
  };
  const background = { color: "#101010", top: "#202020", bottom: null, textStyle: "light" as const };
  assert.equal(validateViewChrome({ navigation, background }), true);
  assert.equal(validateViewChrome({ navigation, background: null }), true);
  assert.equal(validateViewChrome({ navigation, background: { ...background, color: "#fff" } }), false);
  assert.equal(validateViewChrome({ navigation, background: { ...background, top: "red" } }), false);
  assert.equal(validateViewChrome({ navigation, background: { ...background, textStyle: "auto" } }), false);
  assert.equal(validateViewChrome({ navigation, background: { ...background, extra: 1 } }), false);
});

test("chrome snapshots carry a validated pull-down configuration", () => {
  const navigation = {
    visible: true,
    title: "Chat",
    backgroundColor: "#ffffff",
    frontColor: "#000000",
    loading: false,
    back: false,
    home: false,
    homeRoute: "",
  };
  const pullDown = { enabled: true, backgroundColor: "#f5f5f5", textStyle: "dark" as const };
  assert.equal(validateViewChrome({ navigation, pullDown }), true);
  assert.equal(validateViewChrome({ navigation, pullDown: null }), true);
  assert.equal(validateViewChrome({ navigation, pullDown: { ...pullDown, enabled: false } }), true);
  assert.equal(validateViewChrome({ navigation, pullDown: { ...pullDown, enabled: "yes" } }), false);
  assert.equal(validateViewChrome({ navigation, pullDown: { ...pullDown, backgroundColor: "grey" } }), false);
  assert.equal(validateViewChrome({ navigation, pullDown: { ...pullDown, textStyle: "auto" } }), false);
  assert.equal(validateViewChrome({ navigation, pullDown: { ...pullDown, extra: 1 } }), false);
});

test("navigator requests accept only the documented open types and targets", () => {
  assert.deepEqual([...NAVIGATOR_OPEN_TYPES], ["navigate", "redirect", "switchTab", "reLaunch", "navigateBack"]);
  assert.deepEqual([...NAVIGATOR_TARGETS], ["self", "miniProgram"]);
  const base = { url: "pages/index/index", openType: "navigate" as const, delta: 1, target: "self" as const };
  assert.equal(validateNavigatorRequest(base), true);
  assert.equal(validateNavigatorRequest({ ...base, openType: "navigateBack", url: "" }), true);
  assert.equal(validateNavigatorRequest({ ...base, openType: "navigateBack" }), true);
  assert.equal(validateNavigatorRequest({ ...base, openType: "launch" }), false);
  assert.equal(validateNavigatorRequest({ ...base, target: "other" }), false);
  assert.equal(validateNavigatorRequest({ ...base, delta: 0 }), false);
  assert.equal(validateNavigatorRequest({ ...base, delta: 1.5 }), false);
  assert.equal(validateNavigatorRequest({ ...base, url: "" }), false);
  assert.equal(validateNavigatorRequest({ ...base, url: "pages/a\nb" }), false);
  assert.equal(validateNavigatorRequest(null), false);
});

test("navigator is an addressable view command tag", () => {
  assert.equal(VIEW_COMMAND_TAGS.includes("navigator"), true);
});

test("utf8Length counts UTF-8 bytes without TextEncoder", () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const saved = globals.TextEncoder;
  delete globals.TextEncoder;
  try {
    assert.equal(utf8Length(""), 0);
    assert.equal(utf8Length("abc"), 3);
    assert.equal(utf8Length("é"), 2);
    assert.equal(utf8Length("€"), 3);
    assert.equal(utf8Length("😀"), 4);
    // An unpaired surrogate encodes as the 3-byte U+FFFD, like TextEncoder.
    assert.equal(utf8Length("\ud800"), 3);
    assert.equal(utf8Length("\udc00"), 3);
    assert.equal(utf8Length("\ud800a"), 4);
  } finally {
    if (saved !== undefined) globals.TextEncoder = saved;
  }
});

test("performance contract: medians, targets and the two-attempt rule", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.throws(() => median([]));

  const sample = {
    metric: "setDataToPaint" as const,
    samples: [80, 90, 120],
    median: 90,
    device: { device: "unverified", os: "android", webview: "unverified", runtime: "0.1.0", packageVersion: "1.0.0" },
    measuredAt: "2026-11-27T00:00:00Z",
  };
  const pass = judgeMetric(sample, []);
  assert.equal(pass.pass, true);
  assert.match(formatMetricResult(pass), /PASS/);

  const miss = { ...sample, samples: [200, 250, 300], median: 250 };
  assert.throws(() => judgeMetric(miss, ["one attempt"]), /two documented optimization attempts/);
  const recorded = judgeMetric(miss, ["one", "two"], "still above target");
  assert.equal(recorded.pass, false);
  assert.equal(recorded.knownLimitation, "still above target");

  assert.equal(METRICS.length, 6);
  assert.equal(METRICS.find((metric) => metric.id === "scroll500")?.comparison, "min");
});
