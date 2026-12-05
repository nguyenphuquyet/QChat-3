import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type {
  Permission,
  PermissionState,
  RuntimeIdentity,
  ViewCommand,
  ViewCommandReply,
} from "@qchat/miniapp-contracts";
import {
  ApiAdapterError,
  HOST_ACTION_SHEET_EVENT,
  HOST_ACTION_SHEET_RESULT_EVENT,
  HOST_BACKGROUND_EVENT,
  HOST_LOADING_EVENT,
  HOST_MODAL_EVENT,
  HOST_MODAL_RESULT_EVENT,
  HOST_NAVIGATION_BAR_EVENT,
  HOST_NAVIGATION_BAR_TITLE_EVENT,
  HOST_NAVIGATION_LOADING_EVENT,
  HOST_TAB_BAR_EVENT,
  HOST_TOAST_EVENT,
  MemoryClipboardAdapter,
  MemoryStorageAdapter,
  createApiHost,
  type ApiHost,
  type AudioAdapter,
  type AudioPlayRequest,
  type ClipboardAdapter,
  type LocationAdapter,
  type LoginAdapter,
  type MediaAdapter,
  type MdnsAdapter,
  type LocalServiceEvent,
  type NetworkAdapter,
  type NetworkRequest,
  type NetworkResponse,
  type NavigationController,
  type NavigationResult,
  type ScannerAdapter,
  type SettingsAdapter,
  type SocketAdapter,
  type SocketEvent,
  type SyncApiResult,
  type TcpAdapter,
  type TcpEvent,
  type ThemeControl,
  type TransferAdapter,
  type UdpAdapter,
  type FileSystemAdapter,
  type FileSystemSyncAdapter,
  type FileStat,
  type ReadResult,
  type ZipEntryTable,
} from "../src/index.js";

const identity: RuntimeIdentity = {
  appId: "qchat.test",
  appVersion: "1.0.0",
  sessionId: "s-api",
  runtimeVersion: "0.1.0",
  baseLibraryVersion: "3.18.1",
};

const ROUTES = ["pages/index/index", "pages/about/about", "pages/tab/home", "pages/tab/settings"];
const TABS = ["pages/tab/home", "pages/tab/settings"];

interface RecordedCall {
  kind: string;
  route: string;
  query: Record<string, string>;
  delta?: number;
}

interface Harness {
  host: ApiHost;
  calls: RecordedCall[];
  events: Array<{ event: string; payload: Record<string, unknown> }>;
  requests: NetworkRequest[];
  storage: MemoryStorageAdapter;
  taskEvents: Array<{ taskId: string; event: string; data: Record<string, unknown> }>;
  localServiceEvents: Array<{ event: string; data: Record<string, unknown> }>;
  call(method: string, params?: Record<string, unknown>): Promise<SyncApiResult>;
  sync(method: string, params?: Record<string, unknown>): SyncApiResult;
}

function createHarness(options: {
  storage?: MemoryStorageAdapter | null;
  networkResponse?: Partial<NetworkResponse> | (() => Promise<NetworkResponse>);
  domains?: string[];
  quota?: number;
  maxResponse?: number;
  requestTimeout?: number;
  systemInfo?: Record<string, unknown>;
  systemSetting?: Record<string, unknown>;
  batteryInfo?: Record<string, unknown>;
  networkType?: () => string;
  launchOptions?: Record<string, unknown>;
  menuButton?: Record<string, number>;
  permission?: (permission: Permission) => PermissionState;
  themeControl?: ThemeControl;
  clipboard?: ClipboardAdapter;
  audio?: AudioAdapter;
  media?: MediaAdapter;
  scanner?: ScannerAdapter;
  location?: LocationAdapter;
  transfer?: TransferAdapter;
  sockets?: SocketAdapter;
  tcp?: TcpAdapter;
  udp?: UdpAdapter;
  mdns?: MdnsAdapter;
  files?: FileSystemAdapter;
  filesSync?: FileSystemSyncAdapter;
  login?: LoginAdapter;
  settings?: SettingsAdapter;
  onViewCommand?: (command: ViewCommand) => Promise<ViewCommandReply>;
  noEmit?: boolean;
} = {}): Harness {
  const calls: RecordedCall[] = [];
  const events: Array<{ event: string; payload: Record<string, unknown> }> = [];
  const requests: NetworkRequest[] = [];
  const responses: Array<{ id: string; response: SyncApiResult }> = [];
  const waiters = new Map<string, (response: SyncApiResult) => void>();
  let seq = 0;

  const navigation: NavigationController = {
    to(kind, route, query = {}): NavigationResult {
      calls.push({ kind, route, query });
      return { ok: true, pageId: "p2" };
    },
    back(delta = 1): NavigationResult {
      calls.push({ kind: "back", route: "", query: {}, delta });
      return { ok: true, pageId: "p1" };
    },
  };

  const storage = options.storage === null ? undefined : options.storage ?? new MemoryStorageAdapter();

  const network: NetworkAdapter = {
    async request(request) {
      requests.push(request);
      const response =
        typeof options.networkResponse === "function"
          ? await options.networkResponse()
          : options.networkResponse
            ? {
                statusCode: options.networkResponse.statusCode ?? 200,
                header: options.networkResponse.header ?? { "content-type": "application/json" },
                body: options.networkResponse.body ?? "{}",
              }
            : { statusCode: 200, header: { "content-type": "application/json" }, body: '{"ok":true}' };
      request.onHeaders?.(response.header);
      if (request.onChunk && response.body.length > 0) {
        request.onChunk(new TextEncoder().encode(response.body));
      }
      return response;
    },
  };

  const taskEvents: Array<{ taskId: string; event: string; data: Record<string, unknown> }> = [];
  const localServiceEvents: Array<{ event: string; data: Record<string, unknown> }> = [];

  const host = createApiHost({
    identity,
    navigation,
    routes: ROUTES,
    tabPages: TABS,
    respond(id, response) {
      responses.push({ id, response });
      waiters.get(id)?.(response);
      waiters.delete(id);
    },
    storage,
    network,
    domains: options.domains ?? ["api.example.com", "*.cdn.example.com"],
    storageQuotaBytes: options.quota,
    maxResponseBytes: options.maxResponse,
    requestTimeoutMs: options.requestTimeout ?? 1000,
    systemInfo: options.systemInfo ?? { platform: "android", windowWidth: 390 },
    systemSetting: options.systemSetting,
    batteryInfo: options.batteryInfo,
    networkType: options.networkType,
    launchOptions: options.launchOptions,
    menuButton: options.menuButton,
    permission: options.permission,
    themeControl: options.themeControl,
    clipboard: options.clipboard,
    audio: options.audio,
    media: options.media,
    scanner: options.scanner,
    location: options.location,
    transfer: options.transfer,
    sockets: options.sockets,
    tcp: options.tcp,
    udp: options.udp,
    mdns: options.mdns,
    files: options.files,
    filesSync: options.filesSync,
    login: options.login,
    settings: options.settings,
    onViewCommand: options.onViewCommand,
    notifyTask(taskId, event, data) {
      taskEvents.push({ taskId, event, data });
    },
    notifyLocalService(event, data) {
      localServiceEvents.push({ event, data });
    },
    theme: () => "light",
    emit: options.noEmit
      ? undefined
      : (event, payload) => {
          events.push({ event, payload });
        },
  });

  function call(method: string, params: Record<string, unknown> = {}): Promise<SyncApiResult> {
    seq += 1;
    const id = `s${seq}`;
    host.handle({ id, method, params });
    const settled = responses.find((entry) => entry.id === id);
    if (settled) return Promise.resolve(settled.response);
    return new Promise((resolve) => waiters.set(id, resolve));
  }

  return {
    host,
    calls,
    events,
    requests,
    storage: storage as MemoryStorageAdapter,
    taskEvents,
    localServiceEvents,
    call,
    sync(method, params = {}) {
      return host.handleSync(method, params);
    },
  };
}

test("navigation: declared routes, query, tab rules and back", async () => {
  const h = createHarness();

  const opened = await h.call("wx.navigateTo", { url: "/pages/about/about?from=home&n=2" });
  assert.equal(opened.ok, true);
  assert.deepEqual(h.calls[0], { kind: "open", route: "pages/about/about", query: { from: "home", n: "2" } });
  assert.equal((opened.ok && (opened.result as { errMsg: string }).errMsg), "wx.navigateTo:ok");

  await h.call("wx.redirectTo", { url: "pages/about/about" });
  assert.equal(h.calls[1].kind, "redirect");
  assert.deepEqual(h.calls[1].query, {});

  await h.call("wx.reLaunch", { url: "/pages/index/index" });
  assert.equal(h.calls[2].kind, "reLaunch");

  const tab = await h.call("wx.switchTab", { url: "/pages/tab/home" });
  assert.equal(tab.ok, true);
  assert.equal(h.calls[3].kind, "switchTab");

  const withQuery = await h.call("wx.switchTab", { url: "/pages/tab/home?x=1" });
  assert.equal(withQuery.ok, false);
  assert.equal(!withQuery.ok && withQuery.error.code, "NAVIGATION_INVALID_ROUTE");

  const notTab = await h.call("wx.switchTab", { url: "/pages/about/about" });
  assert.equal(!notTab.ok && notTab.error.code, "NAVIGATION_NO_TAB_BAR");

  const back = await h.call("wx.navigateBack", { delta: 2 });
  assert.equal(back.ok, true);
  assert.equal(h.calls.at(-1)?.delta, 2);

  const badBack = await h.call("wx.navigateBack", { delta: 0 });
  assert.equal(!badBack.ok && badBack.error.code, "API_INVALID_ARGUMENT");
});

test("navigation: a scheme, a fragment, `..` and an undeclared route are rejected", async () => {
  const h = createHarness();
  for (const url of [
    "https://evil.example/pages/about/about",
    "/pages/about/about#x",
    "/pages/../about/about",
    "/pages/unknown/unknown",
    "pages\\about\\about",
    "",
  ]) {
    const result = await h.call("wx.navigateTo", { url });
    assert.equal(result.ok, false, url);
    assert.equal(!result.ok && result.error.code, "NAVIGATION_INVALID_ROUTE", url);
  }
  assert.equal(h.calls.length, 0);
});

test("storage: synchronous round trip, missing key, remove and clear", () => {
  const h = createHarness();

  assert.deepEqual(h.sync("wx.setStorageSync", { key: "profile", data: { name: "Ada", tags: ["a"] } }), { ok: true, result: {} });
  assert.deepEqual(h.sync("wx.getStorageSync", { key: "profile" }), { ok: true, result: { name: "Ada", tags: ["a"] } });
  assert.deepEqual(h.sync("wx.getStorageSync", { key: "missing" }), { ok: true, result: "" });
  assert.deepEqual(h.sync("wx.removeStorageSync", { key: "profile" }), { ok: true, result: {} });
  assert.equal(h.sync("wx.getStorageSync", { key: "profile" }).ok, true);
  assert.deepEqual(h.sync("wx.setStorageSync", { key: "a", data: 1 }), { ok: true, result: {} });
  assert.deepEqual(h.sync("wx.clearStorageSync"), { ok: true, result: {} });
  assert.equal(h.storage.entries().length, 0);
});

test("storage: key rules, quota and corrupt data", () => {
  const h = createHarness({ quota: 32 });

  const badKey = h.sync("wx.setStorageSync", { key: "", data: 1 });
  assert.equal(!badKey.ok && badKey.error.code, "STORAGE_KEY_INVALID");
  const control = h.sync("wx.setStorageSync", { key: "a\u0000b", data: 1 });
  assert.equal(!control.ok && control.error.code, "STORAGE_KEY_INVALID");

  const tooBig = h.sync("wx.setStorageSync", { key: "k", data: "x".repeat(40) });
  assert.equal(!tooBig.ok && tooBig.error.code, "STORAGE_QUOTA_EXCEEDED");

  h.storage.write("broken", "{not json");
  const corrupt = h.sync("wx.getStorageSync", { key: "broken" });
  assert.equal(!corrupt.ok && corrupt.error.code, "STORAGE_CORRUPT");
});

test("storage: asynchronous API returns data and fails for a missing key", async () => {
  const h = createHarness();

  const set = await h.call("wx.setStorage", { key: "k", data: [1, 2] });
  assert.equal(set.ok, true);
  const get = await h.call("wx.getStorage", { key: "k" });
  assert.deepEqual(get, { ok: true, result: { data: [1, 2], errMsg: "wx.getStorage:ok" } });

  const missing = await h.call("wx.getStorage", { key: "none" });
  assert.equal(!missing.ok && missing.error.code, "API_FAILED");

  await h.call("wx.removeStorage", { key: "k" });
  await h.call("wx.clearStorage");
});

test("storage: no adapter is API_UNSUPPORTED, never an in-memory fallback", async () => {
  const h = createHarness({ storage: null });
  const sync = h.sync("wx.setStorageSync", { key: "k", data: 1 });
  assert.equal(!sync.ok && sync.error.code, "API_UNSUPPORTED");
  const asyncResult = await h.call("wx.setStorage", { key: "k", data: 1 });
  assert.equal(!asyncResult.ok && asyncResult.error.code, "API_UNSUPPORTED");
});

test("request: HTTPS, domain allowlist, methods, headers and body", async () => {
  const h = createHarness();

  const plain = await h.call("wx.request", { url: "http://api.example.com/x" });
  assert.equal(!plain.ok && plain.error.code, "NETWORK_HTTPS_REQUIRED");

  const foreign = await h.call("wx.request", { url: "https://evil.example/x" });
  assert.equal(!foreign.ok && foreign.error.code, "NETWORK_DOMAIN_REJECTED");

  const credentials = await h.call("wx.request", { url: "https://user:pw@api.example.com/x" });
  assert.equal(!credentials.ok && credentials.error.code, "NETWORK_DOMAIN_REJECTED");

  const badMethod = await h.call("wx.request", { url: "https://api.example.com/x", method: "TRACE" });
  assert.equal(!badMethod.ok && badMethod.error.code, "API_INVALID_ARGUMENT");

  const cookie = await h.call("wx.request", { url: "https://api.example.com/x", header: { Cookie: "a=1" } });
  assert.equal(!cookie.ok && cookie.error.code, "API_INVALID_ARGUMENT");

  const get = await h.call("wx.request", { url: "https://api.example.com/list", data: { page: 2, tags: ["a"] } });
  assert.equal(get.ok, true);
  const getRequest = h.requests.at(-1);
  assert.equal(getRequest?.method, "GET");
  assert.match(getRequest?.url ?? "", /page=2/);
  assert.match(getRequest?.url ?? "", /tags=%5B%22a%22%5D/);
  assert.equal(getRequest?.body, undefined);

  const post = await h.call("wx.request", { url: "https://api.example.com/save", method: "post", data: { ok: true } });
  assert.equal(post.ok, true);
  const postRequest = h.requests.at(-1);
  assert.equal(postRequest?.method, "POST");
  assert.equal(postRequest?.body, '{"ok":true}');
  assert.equal(postRequest?.header["content-type"], "application/json");

  const subdomain = await h.call("wx.request", { url: "https://img.cdn.example.com/a.png" });
  assert.equal(subdomain.ok, true);
});

test("request: timeout, size limit and JSON parsing", async () => {
  const slow = createHarness({ requestTimeout: 20, networkResponse: () => new Promise(() => {}) });
  const timedOut = await slow.call("wx.request", { url: "https://api.example.com/slow" });
  assert.equal(!timedOut.ok && timedOut.error.code, "NETWORK_TIMEOUT");

  const small = createHarness({ maxResponse: 8, networkResponse: { body: "0123456789" } });
  const tooLarge = await small.call("wx.request", { url: "https://api.example.com/big" });
  assert.equal(!tooLarge.ok && tooLarge.error.code, "NETWORK_RESPONSE_TOO_LARGE");

  const json = createHarness({ networkResponse: { body: '{"value":7}', header: { "content-type": "application/json; charset=utf-8" } } });
  const parsed = await json.call("wx.request", { url: "https://api.example.com/json" });
  assert.deepEqual(parsed.ok && (parsed.result as { data: unknown }).data, { value: 7 });

  const text = createHarness({ networkResponse: { body: "plain", header: { "content-type": "text/plain" } } });
  const raw = await text.call("wx.request", { url: "https://api.example.com/text" });
  assert.equal(raw.ok && (raw.result as { data: unknown }).data, "plain");
});

test("request: a task receives headers, chunks and a real abort", async () => {
  const events = createHarness({
    networkResponse: { statusCode: 201, header: { "content-type": "text/plain" }, body: "hi" },
  });
  const result = await events.call("wx.request", {
    url: "https://api.example.com/x",
    taskId: "r1",
    enableChunked: true,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(
    events.taskEvents.map((entry) => entry.event),
    ["headersReceived", "chunkReceived"],
  );
  assert.equal(events.taskEvents[1]?.taskId, "r1");
  assert.equal(events.taskEvents[1]?.data.data, "aGk=");

  // Header events fire even without chunked mode; only chunks stay off.
  const headersOnly = createHarness();
  const headersResult = await headersOnly.call("wx.request", {
    url: "https://api.example.com/x",
    taskId: "r2",
  });
  assert.equal(headersResult.ok, true);
  assert.deepEqual(
    headersOnly.taskEvents.map((entry) => entry.event),
    ["headersReceived"],
  );

  const pending = createHarness({ requestTimeout: 5000, networkResponse: () => new Promise(() => {}) });
  const inflight = pending.call("wx.request", { url: "https://api.example.com/slow", taskId: "r3" });
  const aborted = await pending.call("qchat.task", { taskId: "r3", op: "abort" });
  assert.equal(aborted.ok, true);
  const cancelled = await inflight;
  assert.equal(!cancelled.ok && cancelled.error.code, "API_CANCELLED");

  const unknown = await pending.call("qchat.task", { taskId: "r9", op: "abort" });
  assert.equal(!unknown.ok && unknown.error.code, "API_INVALID_ARGUMENT");
});

test("request: no adapter is API_UNSUPPORTED", () => {
  const captured: { value: SyncApiResult | null } = { value: null };
  const host = createApiHost({
    identity,
    navigation: { to: () => ({ ok: true }), back: () => ({ ok: true }) },
    routes: ROUTES,
    respond: (_id, response) => {
      captured.value = response;
    },
    storage: new MemoryStorageAdapter(),
    domains: ["api.example.com"],
    theme: () => "light",
  });
  host.handle({ id: "s1", method: "wx.request", params: { url: "https://api.example.com/x" } });
  const response = captured.value as SyncApiResult;
  assert.equal(response.ok, false);
  assert.equal(!response.ok && response.error.code, "API_UNSUPPORTED");
});

test("UI: toast, loading and modal events", async () => {
  const h = createHarness();

  const toast = await h.call("wx.showToast", { title: "Saved", icon: "success", duration: 2000 });
  assert.equal(toast.ok, true);
  assert.deepEqual(h.events.at(-1), { event: HOST_TOAST_EVENT, payload: { title: "Saved", icon: "success", duration: 2000 } });

  await h.call("wx.hideToast");
  assert.deepEqual(h.events.at(-1), { event: HOST_TOAST_EVENT, payload: { visible: false } });

  await h.call("wx.showLoading", { title: "Loading", mask: true });
  assert.deepEqual(h.events.at(-1), { event: HOST_LOADING_EVENT, payload: { visible: true, title: "Loading", mask: true } });
  await h.call("wx.hideLoading");
  assert.deepEqual(h.events.at(-1), { event: HOST_LOADING_EVENT, payload: { visible: false } });

  const modalPromise = h.call("wx.showModal", { title: "Delete?", content: "This cannot be undone.", showCancel: true });
  assert.equal(h.host.pending(), 1);
  const modal = h.events.at(-1);
  assert.equal(modal?.event, HOST_MODAL_EVENT);
  const modalId = modal?.payload.id as string;

  assert.equal(h.host.handleHostEvent({ event: HOST_MODAL_RESULT_EVENT, payload: { id: "m999", confirm: true } })?.code, "BRIDGE_INVALID_MESSAGE");
  assert.equal(h.host.handleHostEvent({ event: HOST_MODAL_RESULT_EVENT, payload: { id: modalId, confirm: true } }), null);

  const result = await modalPromise;
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok && (result.result as Record<string, unknown>), {
    confirm: true,
    cancel: false,
    errMsg: "wx.showModal:ok",
  });
  assert.equal(h.host.pending(), 0);
});

test("UI: closing the host fails a waiting modal", async () => {
  const h = createHarness();
  const modalPromise = h.call("wx.showModal", { title: "Wait" });
  assert.equal(h.host.pending(), 1);
  h.host.close();
  const result = await modalPromise;
  assert.equal(!result.ok && result.error.code, "BRIDGE_PAGE_CLOSED");
});

test("system info: host fields plus the resolved theme and SDK version", () => {
  const h = createHarness({ systemInfo: { platform: "android", windowWidth: 390, theme: "dark", secret: "no" } });
  const result = h.sync("wx.getSystemInfoSync");
  assert.equal(result.ok, true);
  const info = result.ok ? (result.result as Record<string, unknown>) : {};
  assert.equal(info.platform, "android");
  assert.equal(info.windowWidth, 390);
  assert.equal(info.theme, "light", "the resolved theme always wins");
  assert.equal(info.SDKVersion, "3.18.1");
  assert.equal("secret" in info, false, "only documented fields are returned");
});

test("dispatch: an unregistered method is rejected; a registered M7 method is unsupported", async () => {
  const h = createHarness();

  const unknown = await h.call("wx.notReal", {});
  assert.equal(!unknown.ok && unknown.error.code, "BRIDGE_UNKNOWN_METHOD");

  const later = await h.call("wx.onThemeChange", {});
  assert.equal(!later.ok && later.error.code, "API_UNSUPPORTED");

  const audio = await h.call("wx.createInnerAudioContext", {});
  assert.equal(!audio.ok && audio.error.code, "API_UNSUPPORTED");
});

test("permissions: prompted APIs are denied until the host grants them", async () => {
  const clipboard = new MemoryClipboardAdapter("seed");
  const denied = createHarness({ clipboard });
  const write = await denied.call("wx.setClipboardData", { data: "hello" });
  assert.equal(!write.ok && write.error.code, "API_PERMISSION_DENIED");
  assert.equal(clipboard.read(), "seed", "a denied call never reaches the adapter");

  const granted = createHarness({
    clipboard,
    permission: (permission) => (permission === "clipboardWrite" || permission === "clipboardRead" ? "granted" : "denied"),
  });
  const wrote = await granted.call("wx.setClipboardData", { data: "hello" });
  assert.equal(wrote.ok, true);
  assert.equal(clipboard.read(), "hello");
  const read = await granted.call("wx.getClipboardData");
  assert.deepEqual(read, { ok: true, result: { data: "hello", errMsg: "wx.getClipboardData:ok" } });
});

test("clipboard: an adapter error keeps its code and an empty read is an empty string", async () => {
  const failing: ClipboardAdapter = {
    read: () => "",
    write: () => Promise.reject(new ApiAdapterError("API_PERMISSION_DENIED", "The system clipboard is locked.")),
  };
  const h = createHarness({ clipboard: failing, permission: () => "granted" });
  const write = await h.call("wx.setClipboardData", { data: "x" });
  assert.equal(!write.ok && write.error.code, "API_PERMISSION_DENIED");
  assert.match(!write.ok ? write.error.message : "", /clipboard is locked/);
  const read = await h.call("wx.getClipboardData");
  assert.equal(read.ok && (read.result as { data: string }).data, "");
});

test("bars: navigation bar and tab bar style are host events, not page CSS", async () => {
  const h = createHarness();
  const nav = await h.call("wx.setNavigationBarColor", {
    frontColor: "#FFFFFF",
    backgroundColor: "#101010",
    animation: { duration: 200, timingFunction: "easeIn" },
  });
  assert.equal(nav.ok, true);
  assert.deepEqual(h.events.at(-1), {
    event: HOST_NAVIGATION_BAR_EVENT,
    payload: { frontColor: "#ffffff", backgroundColor: "#101010", duration: 200, timingFunction: "easeIn" },
  });

  const bad = await h.call("wx.setNavigationBarColor", { frontColor: "white", backgroundColor: "#000000" });
  assert.equal(!bad.ok && bad.error.code, "API_INVALID_ARGUMENT");
  const badTiming = await h.call("wx.setNavigationBarColor", {
    frontColor: "#000000",
    backgroundColor: "#ffffff",
    animation: { timingFunction: "bounce" },
  });
  assert.equal(!badTiming.ok && badTiming.error.code, "API_INVALID_ARGUMENT");

  const tab = await h.call("wx.setTabBarStyle", { color: "#333333", borderStyle: "black" });
  assert.equal(tab.ok, true);
  assert.deepEqual(h.events.at(-1), { event: HOST_TAB_BAR_EVENT, payload: { color: "#333333", borderStyle: "black" } });

  const title = await h.call("wx.setNavigationBarTitle", { title: "Chat" });
  assert.equal(title.ok, true);
  assert.deepEqual(h.events.at(-1), { event: HOST_NAVIGATION_BAR_TITLE_EVENT, payload: { title: "Chat" } });
  const emptyTitle = await h.call("wx.setNavigationBarTitle", { title: "" });
  assert.equal(!emptyTitle.ok && emptyTitle.error.code, "API_INVALID_ARGUMENT");

  const shown = await h.call("wx.showNavigationBarLoading");
  assert.equal(shown.ok, true);
  assert.deepEqual(h.events.at(-1), { event: HOST_NAVIGATION_LOADING_EVENT, payload: { visible: true } });
  const hidden = await h.call("wx.hideNavigationBarLoading");
  assert.equal(hidden.ok, true);
  assert.deepEqual(h.events.at(-1), { event: HOST_NAVIGATION_LOADING_EVENT, payload: { visible: false } });

  const empty = await h.call("wx.setTabBarStyle", {});
  assert.equal(!empty.ok && empty.error.code, "API_INVALID_ARGUMENT");
  const border = await h.call("wx.setTabBarStyle", { borderStyle: "grey" });
  assert.equal(!border.ok && border.error.code, "API_INVALID_ARGUMENT");

  const noSurface = createHarness({ noEmit: true });
  const unsupported = await noSurface.call("wx.setNavigationBarColor", { frontColor: "#000000", backgroundColor: "#ffffff" });
  assert.equal(!unsupported.ok && unsupported.error.code, "API_UNSUPPORTED");
  const noTitle = await noSurface.call("wx.setNavigationBarTitle", { title: "Chat" });
  assert.equal(!noTitle.ok && noTitle.error.code, "API_UNSUPPORTED");
  const noLoading = await noSurface.call("wx.showNavigationBarLoading");
  assert.equal(!noLoading.ok && noLoading.error.code, "API_UNSUPPORTED");
});

test("tab bar: a package without a tab bar rejects the style call", async () => {
  const captured: { value: SyncApiResult | null } = { value: null };
  const host = createApiHost({
    identity,
    navigation: { to: () => ({ ok: true }), back: () => ({ ok: true }) },
    routes: ROUTES,
    respond: (_id, response) => {
      captured.value = response;
    },
    storage: new MemoryStorageAdapter(),
    theme: () => "light",
    emit: () => {},
  });
  host.handle({ id: "s1", method: "wx.setTabBarStyle", params: { color: "#000000" } });
  const response = captured.value as SyncApiResult;
  assert.equal(!response.ok && response.error.code, "NAVIGATION_NO_TAB_BAR");
});

test("tab bar: visibility, item, badge and red dot are host events", async () => {
  const h = createHarness();

  const shown = await h.call("wx.showTabBar", { animation: false });
  assert.equal(shown.ok, true);
  assert.deepEqual(h.events.at(-1), { event: HOST_TAB_BAR_EVENT, payload: { visible: true, animation: false } });
  const hidden = await h.call("wx.hideTabBar");
  assert.deepEqual(h.events.at(-1), { event: HOST_TAB_BAR_EVENT, payload: { visible: false, animation: true } });

  const item = await h.call("wx.setTabBarItem", { index: 1, text: "Me", iconPath: "assets/me.png" });
  assert.equal(item.ok, true);
  assert.deepEqual(h.events.at(-1), {
    event: HOST_TAB_BAR_EVENT,
    payload: { index: 1, text: "Me", iconPath: "assets/me.png" },
  });
  const emptyItem = await h.call("wx.setTabBarItem", { index: 0 });
  assert.equal(!emptyItem.ok && emptyItem.error.code, "API_INVALID_ARGUMENT");
  const scheme = await h.call("wx.setTabBarItem", { index: 0, iconPath: "https://example.com/icon.png" });
  assert.equal(!scheme.ok && scheme.error.code, "API_INVALID_ARGUMENT");
  const badIndex = await h.call("wx.setTabBarItem", { index: 99, text: "x" });
  assert.equal(!badIndex.ok && badIndex.error.code, "API_INVALID_ARGUMENT");

  const badge = await h.call("wx.setTabBarBadge", { index: 2, text: "9" });
  assert.equal(badge.ok, true);
  assert.deepEqual(h.events.at(-1), { event: HOST_TAB_BAR_EVENT, payload: { index: 2, badge: "9" } });
  for (const text of ["", "12345"]) {
    const bad = await h.call("wx.setTabBarBadge", { index: 0, text });
    assert.equal(!bad.ok && bad.error.code, "API_INVALID_ARGUMENT", text);
  }
  const removed = await h.call("wx.removeTabBarBadge", { index: 2 });
  assert.deepEqual(h.events.at(-1), { event: HOST_TAB_BAR_EVENT, payload: { index: 2, badge: null } });

  const dot = await h.call("wx.showTabBarRedDot", { index: 0 });
  assert.deepEqual(h.events.at(-1), {
    event: HOST_TAB_BAR_EVENT,
    payload: { index: 0, redDot: true, badge: null },
  });
  const noDot = await h.call("wx.hideTabBarRedDot", { index: 0 });
  assert.deepEqual(h.events.at(-1), { event: HOST_TAB_BAR_EVENT, payload: { index: 0, redDot: false } });

  const noSurface = createHarness({ noEmit: true });
  const unsupported = await noSurface.call("wx.hideTabBar");
  assert.equal(!unsupported.ok && unsupported.error.code, "API_UNSUPPORTED");
});

test("background: color and text style are host events with validation", async () => {
  const h = createHarness();

  const color = await h.call("wx.setBackgroundColor", {
    backgroundColor: "#101010",
    backgroundColorTop: "#202020",
    backgroundColorBottom: "#303030",
  });
  assert.equal(color.ok, true);
  assert.deepEqual(h.events.at(-1), {
    event: HOST_BACKGROUND_EVENT,
    payload: { backgroundColor: "#101010", backgroundColorTop: "#202020", backgroundColorBottom: "#303030" },
  });

  const badColor = await h.call("wx.setBackgroundColor", { backgroundColor: "black" });
  assert.equal(!badColor.ok && badColor.error.code, "API_INVALID_ARGUMENT");
  const badTop = await h.call("wx.setBackgroundColor", { backgroundColor: "#101010", backgroundColorTop: "x" });
  assert.equal(!badTop.ok && badTop.error.code, "API_INVALID_ARGUMENT");

  const style = await h.call("wx.setBackgroundTextStyle", { textStyle: "light" });
  assert.equal(style.ok, true);
  assert.deepEqual(h.events.at(-1), { event: HOST_BACKGROUND_EVENT, payload: { textStyle: "light" } });
  const badStyle = await h.call("wx.setBackgroundTextStyle", { textStyle: "auto" });
  assert.equal(!badStyle.ok && badStyle.error.code, "API_INVALID_ARGUMENT");

  const noSurface = createHarness({ noEmit: true });
  const unsupported = await noSurface.call("wx.setBackgroundColor", { backgroundColor: "#101010" });
  assert.equal(!unsupported.ok && unsupported.error.code, "API_UNSUPPORTED");
});

test("action sheet: an item tap resolves, a dismissal cancels, and close fails it", async () => {
  const h = createHarness();
  const pending = h.call("wx.showActionSheet", { itemList: ["Open", "Share"], alertText: "Choose", itemColor: "#FF0000" });
  assert.equal(h.host.pending(), 1);
  const emitted = h.events.at(-1);
  assert.equal(emitted?.event, HOST_ACTION_SHEET_EVENT);
  assert.deepEqual(emitted?.payload, { id: emitted?.payload.id, itemList: ["Open", "Share"], itemColor: "#ff0000", alertText: "Choose" });
  const id = emitted?.payload.id as string;

  assert.equal(
    h.host.handleHostEvent({ event: HOST_ACTION_SHEET_RESULT_EVENT, payload: { id: "a999", tapIndex: 0 } })?.code,
    "BRIDGE_INVALID_MESSAGE",
  );
  assert.equal(h.host.handleHostEvent({ event: HOST_ACTION_SHEET_RESULT_EVENT, payload: { id, tapIndex: 1 } }), null);
  const tapped = await pending;
  assert.deepEqual(tapped, { ok: true, result: { tapIndex: 1, errMsg: "wx.showActionSheet:ok" } });

  const cancel = h.call("wx.showActionSheet", { itemList: ["Only"] });
  const cancelId = h.events.at(-1)?.payload.id as string;
  assert.equal(h.host.handleHostEvent({ event: HOST_ACTION_SHEET_RESULT_EVENT, payload: { id: cancelId, tapIndex: -1 } }), null);
  const dismissed = await cancel;
  assert.equal(!dismissed.ok && dismissed.error.code, "API_CANCELLED");

  const waiting = h.call("wx.showActionSheet", { itemList: ["Only"] });
  assert.equal(h.host.pending(), 1);
  h.host.close();
  const closed = await waiting;
  assert.equal(!closed.ok && closed.error.code, "BRIDGE_PAGE_CLOSED");

  const bad = await h.call("wx.showActionSheet", { itemList: [] });
  assert.equal(!bad.ok && bad.error.code, "API_INVALID_ARGUMENT");
});

test("media: chooseImage and chooseMedia map the picker result", async () => {
  const requests: string[] = [];
  const media: MediaAdapter = {
    async choose(request) {
      requests.push(request.api);
      if (request.api === "wx.chooseImage") {
        return [{ path: "tmp/a.png", size: 12, kind: "image", width: 10, height: 20 }];
      }
      return [{ path: "tmp/b.mp4", size: 99, kind: "video", duration: 3 }];
    },
  };
  const h = createHarness({ media, permission: () => "granted" });

  const image = await h.call("wx.chooseImage", { count: 1, sizeType: ["compressed"], sourceType: ["album"] });
  assert.equal(image.ok, true);
  assert.deepEqual(image.ok && (image.result as Record<string, unknown>), {
    tempFilePaths: ["tmp/a.png"],
    tempFiles: [{ path: "tmp/a.png", size: 12, type: "image", width: 10, height: 20 }],
    errMsg: "wx.chooseImage:ok",
  });

  const video = await h.call("wx.chooseMedia", { mediaType: ["video"], maxDuration: 30, camera: "front" });
  assert.equal(video.ok, true);
  const payload = video.ok ? (video.result as Record<string, unknown>) : {};
  assert.equal(payload.type, "video");
  assert.deepEqual(payload.tempFiles, [{ path: "tmp/b.mp4", size: 99, type: "video", duration: 3 }]);
  assert.deepEqual(requests, ["wx.chooseImage", "wx.chooseMedia"]);

  const tooMany = await h.call("wx.chooseImage", { count: 10 });
  assert.equal(!tooMany.ok && tooMany.error.code, "API_INVALID_ARGUMENT");
  const badKind = await h.call("wx.chooseMedia", { mediaType: ["audio"] });
  assert.equal(!badKind.ok && badKind.error.code, "API_INVALID_ARGUMENT");
});

test("media: a cancelled picker and an empty result are API_CANCELLED", async () => {
  const cancelled: MediaAdapter = { choose: () => Promise.reject(new ApiAdapterError("API_CANCELLED")) };
  const h = createHarness({ media: cancelled, permission: () => "granted" });
  const result = await h.call("wx.chooseImage", {});
  assert.equal(!result.ok && result.error.code, "API_CANCELLED");

  const empty = createHarness({ media: { choose: async () => [] }, permission: () => "granted" });
  const none = await empty.call("wx.chooseImage", {});
  assert.equal(!none.ok && none.error.code, "API_CANCELLED");
});

test("media: a camera-only pick needs the camera permission, not only the album one", async () => {
  let asked: string[] = [];
  const media: MediaAdapter = { choose: async () => [{ path: "tmp/a.png", size: 1, kind: "image" }] };
  const h = createHarness({
    media,
    permission: (permission) => {
      asked.push(permission);
      return permission === "photoLibrary" ? "granted" : "denied";
    },
  });
  const result = await h.call("wx.chooseImage", { sourceType: ["camera"] });
  assert.equal(!result.ok && result.error.code, "API_PERMISSION_DENIED");
  assert.ok(asked.includes("camera"));
});

test("scan and location: validated results, failures and unsupported adapters", async () => {
  const h = createHarness({
    scanner: { scan: async () => ({ result: "https://qchat.app", scanType: "QR_CODE", charSet: "UTF-8" }) },
    location: { get: async () => ({ latitude: 10.5, longitude: 106.25, accuracy: 5, speed: 0 }) },
    permission: () => "granted",
  });

  const scan = await h.call("wx.scanCode", { onlyFromCamera: true, scanType: ["qrCode"] });
  assert.deepEqual(scan, {
    ok: true,
    result: { result: "https://qchat.app", scanType: "QR_CODE", charSet: "UTF-8", errMsg: "wx.scanCode:ok" },
  });
  const badScan = await h.call("wx.scanCode", { scanType: ["nfc"] });
  assert.equal(!badScan.ok && badScan.error.code, "API_INVALID_ARGUMENT");

  const fix = await h.call("wx.getLocation", { type: "gcj02", isHighAccuracy: true, highAccuracyExpireTime: 5000 });
  assert.equal(fix.ok, true);
  assert.deepEqual(fix.ok && (fix.result as Record<string, unknown>), {
    latitude: 10.5,
    longitude: 106.25,
    accuracy: 5,
    speed: 0,
    errMsg: "wx.getLocation:ok",
  });
  const badType = await h.call("wx.getLocation", { type: "mars" });
  assert.equal(!badType.ok && badType.error.code, "API_INVALID_ARGUMENT");

  const brokenFix = createHarness({
    location: { get: async () => ({ latitude: Number.NaN, longitude: 0 }) },
    permission: () => "granted",
  });
  const invalid = await brokenFix.call("wx.getLocation", {});
  assert.equal(!invalid.ok && invalid.error.code, "API_FAILED");

  const absent = createHarness({ permission: () => "granted" });
  assert.equal((await absent.call("wx.scanCode", {})).ok, false);
  const unsupported = await absent.call("wx.getLocation", {});
  assert.equal(!unsupported.ok && unsupported.error.code, "API_UNSUPPORTED");
});

test("upload: progress reaches the task, the result carries the body, and abort cancels", async () => {
  const progress = { current: 0 };
  const transfer: TransferAdapter = {
    async upload(_request, hooks) {
      hooks.onHeaders?.({ "content-type": "application/json" });
      hooks.onProgress?.({ progress: 40, totalBytesSent: 4, totalBytesExpectedToSend: 10 });
      progress.current = 40;
      return { statusCode: 201, data: '{"id":7}' };
    },
    async download() {
      throw new Error("not used");
    },
  };
  const h = createHarness({ transfer });
  const result = await h.call("wx.uploadFile", {
    url: "https://api.example.com/upload",
    filePath: "assets/a.png",
    name: "file",
    taskId: "u1",
  });
  assert.equal(progress.current, 40);
  assert.deepEqual(result, { ok: true, result: { data: '{"id":7}', statusCode: 201, errMsg: "wx.uploadFile:ok" } });
  assert.deepEqual(h.taskEvents, [
    { taskId: "u1", event: "headersReceived", data: { header: { "content-type": "application/json" } } },
    { taskId: "u1", event: "progress", data: { progress: 40, totalBytesSent: 4, totalBytesExpectedToSend: 10 } },
  ]);

  const badPath = await h.call("wx.uploadFile", {
    url: "https://api.example.com/upload",
    filePath: "../secret",
    name: "file",
    taskId: "u2",
  });
  assert.equal(!badPath.ok && badPath.error.code, "API_INVALID_ARGUMENT");
  const badDomain = await h.call("wx.uploadFile", {
    url: "https://evil.example/upload",
    filePath: "a.png",
    name: "file",
    taskId: "u3",
  });
  assert.equal(!badDomain.ok && badDomain.error.code, "NETWORK_DOMAIN_REJECTED");
});

test("upload: abort rejects the original call and leaves no task", async () => {
  let aborted = false;
  const transfer: TransferAdapter = {
    upload(_request, hooks) {
      return new Promise((_resolve, reject) => {
        hooks.signal.addEventListener("abort", () => {
          aborted = true;
          reject(new ApiAdapterError("API_CANCELLED"));
        });
      });
    },
    download: async () => ({ statusCode: 200, tempFilePath: "tmp/x", bytes: 1 }),
  };
  const h = createHarness({ transfer });
  const upload = h.call("wx.uploadFile", {
    url: "https://api.example.com/upload",
    filePath: "a.png",
    name: "file",
    taskId: "u1",
  });
  assert.equal(h.host.pending(), 1);
  const abort = await h.call("qchat.task", { taskId: "u1", op: "abort" });
  assert.equal(abort.ok, true);
  const cancelled = await upload;
  assert.equal(aborted, true);
  assert.equal(!cancelled.ok && cancelled.error.code, "API_CANCELLED");
  assert.equal(h.host.pending(), 0);

  const missing = await h.call("qchat.task", { taskId: "u9", op: "abort" });
  assert.equal(!missing.ok && missing.error.code, "API_INVALID_ARGUMENT");
});

test("download: progress uses the download field names and the path comes back", async () => {
  const transfer: TransferAdapter = {
    upload: async () => ({ statusCode: 200, data: "" }),
    async download(_request, hooks) {
      hooks.onHeaders?.({ "content-type": "application/octet-stream" });
      hooks.onProgress?.({ progress: 100, totalBytesSent: 64, totalBytesExpectedToSend: 64 });
      return { statusCode: 200, tempFilePath: "tmp/file.bin", bytes: 64 };
    },
  };
  const h = createHarness({ transfer });
  const result = await h.call("wx.downloadFile", { url: "https://api.example.com/file.bin", taskId: "d1" });
  assert.deepEqual(result, {
    ok: true,
    result: { tempFilePath: "tmp/file.bin", statusCode: 200, errMsg: "wx.downloadFile:ok" },
  });
  assert.deepEqual(h.taskEvents, [
    {
      taskId: "d1",
      event: "headersReceived",
      data: { header: { "content-type": "application/octet-stream" } },
    },
    {
      taskId: "d1",
      event: "progress",
      data: { progress: 100, totalBytesWritten: 64, totalBytesExpectedToWrite: 64 },
    },
  ]);
});

test("socket: open, message, send and close go through the task", async () => {
  const sent: string[] = [];
  const closed: Array<{ code?: number; reason?: string }> = [];
  const listeners: Array<(event: SocketEvent) => void> = [];
  const sockets: SocketAdapter = {
    async open(_request, onEvent) {
      listeners.push(onEvent);
      onEvent({ type: "open" });
      return {
        send(data: string) {
          sent.push(data);
        },
        close(code?: number, reason?: string) {
          closed.push({ code, reason });
        },
      };
    },
  };
  const h = createHarness({ sockets });
  const result = await h.call("wx.connectSocket", {
    url: "wss://api.example.com/ws",
    protocols: ["qchat"],
    taskId: "w1",
  });
  assert.equal(result.ok, true);
  assert.deepEqual(h.taskEvents, [{ taskId: "w1", event: "open", data: {} }]);

  listeners[0]({ type: "message", data: "hi", isBinary: false });
  assert.deepEqual(h.taskEvents.at(-1), { taskId: "w1", event: "message", data: { data: "hi", isBinary: false } });

  const send = await h.call("qchat.task", { taskId: "w1", op: "send", data: "ping" });
  assert.equal(send.ok, true);
  assert.deepEqual(sent, ["ping"]);

  const badSend = await h.call("qchat.task", { taskId: "w1", op: "send", data: 42 });
  assert.equal(!badSend.ok && badSend.error.code, "API_INVALID_ARGUMENT");

  const close = await h.call("qchat.task", { taskId: "w1", op: "close", code: 1001, reason: "bye" });
  assert.equal(close.ok, true);
  assert.deepEqual(closed, [{ code: 1001, reason: "bye" }]);
  assert.equal(h.host.pending(), 0);

  const again = await h.call("qchat.task", { taskId: "w1", op: "close" });
  assert.equal(!again.ok && again.error.code, "API_INVALID_ARGUMENT");
});

test("socket: a refused URL and a failed connection answer honestly", async () => {
  const sockets: SocketAdapter = {
    open: () => Promise.reject(new ApiAdapterError("API_FAILED", "The handshake was refused.")),
  };
  const h = createHarness({ sockets });
  const plain = await h.call("wx.connectSocket", { url: "https://api.example.com/ws", taskId: "w1" });
  assert.equal(!plain.ok && plain.error.code, "NETWORK_HTTPS_REQUIRED");
  const refused = await h.call("wx.connectSocket", { url: "wss://api.example.com/ws", taskId: "w2" });
  assert.equal(!refused.ok && refused.error.code, "API_FAILED");
  assert.match(!refused.ok ? refused.error.message : "", /handshake was refused/);
});

test("socket: closing the host closes the live connection", async () => {
  const closed: Array<{ code?: number; reason?: string }> = [];
  const sockets: SocketAdapter = {
    async open() {
      return {
        send() {},
        close(code?: number, reason?: string) {
          closed.push({ code, reason });
        },
      };
    },
  };
  const h = createHarness({ sockets });
  await h.call("wx.connectSocket", { url: "wss://api.example.com/ws", taskId: "w1" });
  assert.equal(h.host.pending(), 1);
  h.host.close();
  assert.deepEqual(closed, [{ code: 1000, reason: "page closed" }]);
  assert.equal(h.host.pending(), 0);
});

test("login: the QChat code exchange is a seam, never a session token", async () => {
  const h = createHarness({ login: { code: async () => ({ code: "one-time-code" }) } });
  const result = await h.call("wx.login", {});
  assert.deepEqual(result, { ok: true, result: { code: "one-time-code", errMsg: "wx.login:ok" } });

  const absent = createHarness();
  const unsupported = await absent.call("wx.login", {});
  assert.equal(!unsupported.ok && unsupported.error.code, "API_UNSUPPORTED");

  const empty = createHarness({ login: { code: async () => ({ code: "" }) } });
  const invalid = await empty.call("wx.login", {});
  assert.equal(!invalid.ok && invalid.error.code, "API_FAILED");
});

test("theme: qchat.setColorScheme validates, forwards and reports the resolved theme", async () => {
  const seen: string[] = [];
  const themeControl: ThemeControl = {
    setColorScheme(scheme) {
      seen.push(scheme);
      return { ok: true, theme: scheme === "dark" ? "dark" : "light" };
    },
  };
  const h = createHarness({ themeControl });
  const dark = await h.call("qchat.setColorScheme", { colorScheme: "dark" });
  assert.deepEqual(dark, { ok: true, result: { theme: "dark", errMsg: "qchat.setColorScheme:ok" } });
  const auto = await h.call("qchat.setColorScheme", { colorScheme: "auto" });
  assert.equal(auto.ok, true);
  assert.deepEqual(seen, ["dark", "auto"]);

  const bad = await h.call("qchat.setColorScheme", { colorScheme: "sepia" });
  assert.equal(!bad.ok && bad.error.code, "THEME_INVALID_VALUE");

  const absent = createHarness();
  const unsupported = await absent.call("qchat.setColorScheme", { colorScheme: "dark" });
  assert.equal(!unsupported.ok && unsupported.error.code, "API_UNSUPPORTED");
});

test("menu button: the host-measured rectangle is a synchronous read", () => {
  const h = createHarness({ menuButton: { width: 87, height: 32, top: 26, right: 368, bottom: 58, left: 281 } });
  assert.deepEqual(h.sync("wx.getMenuButtonBoundingClientRect"), {
    ok: true,
    result: { width: 87, height: 32, top: 26, right: 368, bottom: 58, left: 281 },
  });

  const absent = createHarness();
  const result = absent.sync("wx.getMenuButtonBoundingClientRect");
  assert.equal(!result.ok && result.error.code, "API_UNSUPPORTED");
});

test("window info: the sync read returns the documented window fields only", () => {
  const h = createHarness({
    systemInfo: {
      platform: "ios",
      pixelRatio: 3,
      screenWidth: 390,
      screenHeight: 844,
      windowWidth: 390,
      windowHeight: 760,
      statusBarHeight: 47,
      screenTop: 0,
      safeArea: { top: 47, bottom: 810, left: 0, right: 390, width: 390, height: 763 },
      language: "vi",
    },
  });
  assert.deepEqual(h.sync("wx.getWindowInfo"), {
    ok: true,
    result: {
      pixelRatio: 3,
      screenWidth: 390,
      screenHeight: 844,
      windowWidth: 390,
      windowHeight: 760,
      statusBarHeight: 47,
      screenTop: 0,
      safeArea: { top: 47, bottom: 810, left: 0, right: 390, width: 390, height: 763 },
    },
  });
});

test("view command: a canvas draw and export travel as qchat.canvas", async () => {
  const commands: ViewCommand[] = [];
  const h = createHarness({
    onViewCommand(command) {
      commands.push(command);
      return Promise.resolve({ commandId: command.commandId, ok: true, result: { applied: 2 } });
    },
  });

  const drawn = await h.call("qchat.canvas", {
    target: "cv",
    actions: [{ op: "call", method: "fillRect", args: [0, 0, 10, 10] }],
  });
  assert.equal(drawn.ok, true);
  assert.equal(drawn.ok && (drawn.result as { applied: number }).applied, 2);
  assert.equal(commands.length, 1);
  assert.equal(commands[0].tag, "canvas");
  assert.equal(commands[0].target, "cv");
  assert.equal(commands[0].command, "draw");
  assert.deepEqual((commands[0].params as { actions: unknown[] }).actions, [
    { op: "call", method: "fillRect", args: [0, 0, 10, 10] },
  ]);

  const exported = await h.call("qchat.canvas", {
    canvasId: "cv",
    export: { fileType: "png", destWidth: 100 },
  });
  assert.equal(exported.ok, true);
  assert.equal(commands[1].command, "export");
  assert.equal(commands[1].target, "cv");
  assert.deepEqual(commands[1].params, { fileType: "png", destWidth: 100 });
});

test("view command: a canvas request without a target or actions is rejected locally", async () => {
  let called = 0;
  const h = createHarness({
    onViewCommand(command) {
      called += 1;
      return Promise.resolve({ commandId: command.commandId, ok: true, result: {} });
    },
  });

  const noTarget = await h.call("qchat.canvas", { actions: [] });
  assert.equal(!noTarget.ok && noTarget.error.code, "API_INVALID_ARGUMENT");
  const noActions = await h.call("qchat.canvas", { target: "cv" });
  assert.equal(!noActions.ok && noActions.error.code, "API_INVALID_ARGUMENT");
  const badExport = await h.call("qchat.canvas", { target: "cv", export: "png" });
  assert.equal(!badExport.ok && badExport.error.code, "API_INVALID_ARGUMENT");
  assert.equal(called, 0, "a malformed request never reaches the view");
});

test("view command: query, camera and map keep their tag, target and verb", async () => {
  const commands: ViewCommand[] = [];
  const h = createHarness({
    permission: () => "granted",
    onViewCommand(command) {
      commands.push(command);
      if (command.tag === "query") {
        return Promise.resolve({
          commandId: command.commandId,
          ok: true,
          result: { items: [{ id: "cv", width: 300, height: 150 }] },
        });
      }
      if (command.tag === "camera") {
        return Promise.resolve({
          commandId: command.commandId,
          ok: true,
          result: { tempImagePath: "qchat://tmp/a.jpg", width: 640, height: 480 },
        });
      }
      return Promise.resolve({ commandId: command.commandId, ok: true, result: { latitude: 39.9, longitude: 116.4 } });
    },
  });

  const queried = await h.call("qchat.query", { selector: "#cv", fields: { size: true } });
  assert.equal(queried.ok, true);
  assert.deepEqual(queried.ok && (queried.result as { items: unknown }).items, [
    { id: "cv", width: 300, height: 150 },
  ]);
  assert.equal(commands[0].tag, "query");
  assert.equal(commands[0].target, "");
  assert.equal(commands[0].command, "select");

  const photo = await h.call("qchat.camera", { cameraId: "cam", quality: "high" });
  assert.equal(photo.ok, true);
  assert.equal(commands[1].tag, "camera");
  assert.equal(commands[1].target, "cam");
  assert.equal(commands[1].command, "takePhoto");
  assert.deepEqual(commands[1].params, { quality: "high" });

  const center = await h.call("qchat.map", { mapId: "m1", command: "getCenterLocation" });
  assert.equal(center.ok, true);
  assert.equal(commands[2].tag, "map");
  assert.equal(commands[2].target, "m1");
  assert.equal(commands[2].command, "getCenterLocation");
  assert.deepEqual(commands[2].params, {});
});

test("view command: a malformed query or map request is rejected before the view", async () => {
  let called = 0;
  const h = createHarness({
    onViewCommand(command) {
      called += 1;
      return Promise.resolve({ commandId: command.commandId, ok: true, result: {} });
    },
  });

  const emptySelector = await h.call("qchat.query", { selector: "" });
  assert.equal(!emptySelector.ok && emptySelector.error.code, "API_INVALID_ARGUMENT");
  const noMap = await h.call("qchat.map", { command: "getScale" });
  assert.equal(!noMap.ok && noMap.error.code, "API_INVALID_ARGUMENT");
  const noVerb = await h.call("qchat.map", { mapId: "m1" });
  assert.equal(!noVerb.ok && noVerb.error.code, "API_INVALID_ARGUMENT");
  assert.equal(called, 0);
});

test("view command: a failed reply keeps a known code and folds an unknown one into API_FAILED", async () => {
  const h = createHarness({
    permission: () => "granted",
    onViewCommand(command) {
      const known = command.target === "known";
      return Promise.resolve({
        commandId: command.commandId,
        ok: false,
        error: known
          ? { code: "API_INVALID_ARGUMENT", message: "bad arguments" }
          : { code: "CAMERA_NOT_READY", message: "the camera is not running" },
      });
    },
  });

  const known = await h.call("qchat.canvas", { target: "known", actions: [] });
  assert.equal(!known.ok && known.error.code, "API_INVALID_ARGUMENT");

  const unknown = await h.call("qchat.camera", { cameraId: "cam" });
  assert.equal(!unknown.ok && unknown.error.code, "API_FAILED");
  assert.match(!unknown.ok ? unknown.error.message : "", /camera is not running/);
});

test("view command: without a channel the call is API_UNSUPPORTED, never a fake success", async () => {
  const h = createHarness();
  const result = await h.call("qchat.canvas", { target: "cv", actions: [] });
  assert.equal(!result.ok && result.error.code, "API_UNSUPPORTED");
});

test("view command: a channel that times out fails the page call", async () => {
  const h = createHarness({
    requestTimeout: 10,
    onViewCommand() {
      return new Promise<ViewCommandReply>(() => undefined);
    },
  });
  const result = await h.call("qchat.query", { selector: "#cv" });
  assert.equal(!result.ok && result.error.code, "BRIDGE_TIMEOUT");
});

test("system APIs: device, app, account and authorization read real host data", async () => {
  const h = createHarness({
    systemInfo: {
      platform: "android",
      brand: "QChat",
      model: "Phone",
      system: "Android 15",
      language: "vi",
      windowWidth: 390,
    },
    systemSetting: { wifiEnabled: true, bluetoothEnabled: false, deviceOrientation: "portrait" },
    batteryInfo: { level: 87, isCharging: true },
    permission: (permission) => (permission === "camera" ? "granted" : "denied"),
  });

  const asyncInfo = await h.call("wx.getSystemInfo");
  assert.equal(asyncInfo.ok && (asyncInfo.result as Record<string, unknown>).windowWidth, 390);

  const device = h.sync("wx.getDeviceInfo");
  assert.deepEqual(device.ok ? device.result : null, {
    brand: "QChat",
    model: "Phone",
    system: "Android 15",
    platform: "android",
  });

  const app = h.sync("wx.getAppBaseInfo");
  assert.equal(app.ok && (app.result as Record<string, unknown>).language, "vi");
  assert.equal(app.ok && (app.result as Record<string, unknown>).SDKVersion, identity.baseLibraryVersion);

  const account = h.sync("wx.getAccountInfoSync");
  assert.deepEqual(account.ok ? account.result : null, {
    miniProgram: { appId: identity.appId, envVersion: "release", version: identity.appVersion },
  });

  const authorize = h.sync("wx.getAppAuthorizeSetting");
  assert.equal(authorize.ok && (authorize.result as Record<string, unknown>).cameraAuthorized, "authorized");
  assert.equal(authorize.ok && (authorize.result as Record<string, unknown>).locationAuthorized, "denied");

  const setting = h.sync("wx.getSystemSetting");
  assert.deepEqual(setting.ok ? setting.result : null, {
    wifiEnabled: true,
    bluetoothEnabled: false,
    deviceOrientation: "portrait",
  });
});

test("settings screens open only when the host has a bridge", async () => {
  const opened: string[] = [];
  const h = createHarness({
    settings: {
      open(target) {
        opened.push(target);
      },
    },
  });

  const app = await h.call("wx.openAppAuthorizeSetting");
  assert.equal(app.ok, true);
  const bluetooth = await h.call("wx.openSystemBluetoothSetting");
  assert.equal(bluetooth.ok, true);
  assert.deepEqual(opened, ["appAuthorize", "systemBluetooth"]);

  const failing = createHarness({
    settings: {
      open() {
        throw new ApiAdapterError("API_FAILED", "no settings screen");
      },
    },
  });
  const failed = await failing.call("wx.openAppAuthorizeSetting");
  assert.equal(!failed.ok && failed.error.code, "API_FAILED");

  const missing = await createHarness().call("wx.openSystemBluetoothSetting");
  assert.equal(!missing.ok && missing.error.code, "API_UNSUPPORTED");
});

test("preloadWebview answers with the real single-WebView state", async () => {
  const h = createHarness();
  const result = await h.call("wx.preloadWebview");
  assert.equal(result.ok, true);
});

test("storage info, battery, network and settings report what the host measured", async () => {
  const storage = new MemoryStorageAdapter();
  storage.write("a", JSON.stringify({ value: "hello" }));
  const h = createHarness({
    storage,
    batteryInfo: { level: 42, isCharging: false },
    networkType: () => "wifi",
    permission: (permission) => (permission === "photoLibrary" ? "granted" : "prompt"),
  });

  const syncInfo = h.sync("wx.getStorageInfoSync");
  assert.deepEqual(syncInfo.ok ? syncInfo.result : null, {
    keys: ["a"],
    currentSize: 1,
    limitSize: 10 * 1024,
  });
  const asyncInfo = await h.call("wx.getStorageInfo");
  const asyncResult = asyncInfo.ok ? (asyncInfo.result as Record<string, unknown>) : {};
  assert.deepEqual(
    { keys: asyncResult.keys, currentSize: asyncResult.currentSize, limitSize: asyncResult.limitSize },
    { keys: ["a"], currentSize: 1, limitSize: 10 * 1024 },
  );

  const battery = await h.call("wx.getBatteryInfo");
  const batteryResult = battery.ok ? (battery.result as Record<string, unknown>) : {};
  assert.deepEqual({ level: batteryResult.level, isCharging: batteryResult.isCharging }, { level: 42, isCharging: false });
  const batterySync = h.sync("wx.getBatteryInfoSync");
  assert.deepEqual(batterySync.ok ? batterySync.result : null, { level: 42, isCharging: false });

  const network = await h.call("wx.getNetworkType");
  assert.equal(network.ok && (network.result as Record<string, unknown>).networkType, "wifi");

  const setting = await h.call("wx.getSetting");
  assert.deepEqual(setting.ok ? (setting.result as Record<string, unknown>).authSetting : null, {
    "scope.album": true,
  });
  assert.equal((await h.call("wx.checkSession")).ok, true);
});

test("battery and storage info are unsupported, never guessed", async () => {
  const h = createHarness({ storage: null });
  assert.equal(h.sync("wx.getStorageInfoSync").ok, false);
  assert.equal(h.sync("wx.getBatteryInfoSync").ok, false);
  const battery = await h.call("wx.getBatteryInfo");
  assert.equal(!battery.ok && battery.error.code, "API_UNSUPPORTED");
});

test("qchat.page sends scroll and pull-down commands through the view channel", async () => {
  const seen: ViewCommand[] = [];
  const h = createHarness({
    onViewCommand(command) {
      seen.push(command);
      return Promise.resolve({ commandId: command.commandId, ok: true, result: {} });
    },
  });

  await h.call("qchat.page", { command: "scrollTo", params: { scrollTop: 120, duration: 0 } });
  await h.call("qchat.page", { command: "startPullDownRefresh" });
  assert.deepEqual(
    seen.map((command) => [command.tag, command.command, command.params]),
    [
      ["page", "scrollTo", { scrollTop: 120, duration: 0 }],
      ["page", "startPullDownRefresh", {}],
    ],
  );

  const invalid = await h.call("qchat.page", { command: "" });
  assert.equal(!invalid.ok && invalid.error.code, "API_INVALID_ARGUMENT");
});

test("raw TCP create, connect, write, message and close", async () => {
  let notify: ((event: TcpEvent) => void) | null = null;
  const writes: number[][] = [];
  let closed = false;
  let boundToWifi = 0;
  const tcp: TcpAdapter = {
    async connect(request, onEvent) {
      assert.equal(request.address, "example.com");
      assert.equal(request.port, 9000);
      assert.equal(request.timeoutMs, 1000);
      notify = onEvent;
      onEvent({ type: "connect" });
      return {
        write(data) {
          writes.push(Array.from(data));
        },
        close() {
          closed = true;
          onEvent({ type: "close" });
        },
        bindWifi() {
          boundToWifi += 1;
        },
      };
    },
  };
  const h = createHarness({ tcp });

  const unsupported = await createHarness().call("wx.createTCPSocket", { socketId: "t1" });
  assert.equal(!unsupported.ok && unsupported.error.code, "API_UNSUPPORTED");

  const created = await h.call("wx.createTCPSocket", { socketId: "t1" });
  assert.equal(created.ok, true);
  const connected = await h.call("qchat.tcp", {
    socketId: "t1",
    op: "connect",
    address: "example.com",
    port: 9000,
  });
  assert.equal(connected.ok, true);
  const connectEvent = h.taskEvents[h.taskEvents.length - 1];
  assert.deepEqual(connectEvent, { taskId: "t1", event: "connect", data: {} });

  notify!({ type: "message", message: new Uint8Array([104, 105]) });
  const messageEvent = h.taskEvents[h.taskEvents.length - 1];
  assert.deepEqual(messageEvent, { taskId: "t1", event: "message", data: { message: "aGk=" } });

  const written = await h.call("qchat.tcp", { socketId: "t1", op: "write", data: "cGluZw==" });
  assert.equal(written.ok, true);
  assert.deepEqual(writes, [[112, 105, 110, 103]]);

  const badWrite = await h.call("qchat.tcp", { socketId: "t1", op: "write", data: "" });
  assert.equal(!badWrite.ok && badWrite.error.code, "API_INVALID_ARGUMENT");

  const bound = await h.call("qchat.tcp", { socketId: "t1", op: "bindWifi" });
  assert.equal(bound.ok, true);
  assert.equal(boundToWifi, 1);
  assert.deepEqual(h.taskEvents[h.taskEvents.length - 1], { taskId: "t1", event: "bindWifi", data: {} });

  const closedCall = await h.call("qchat.tcp", { socketId: "t1", op: "close" });
  assert.equal(closedCall.ok, true);
  assert.equal(closed, true);
  const afterClose = await h.call("qchat.tcp", { socketId: "t1", op: "write", data: "eA==" });
  assert.equal(!afterClose.ok && afterClose.error.code, "API_INVALID_ARGUMENT");
});

test("raw UDP bind, listening, send, TTL and close", async () => {
  const sent: Array<{ bytes: number[]; address: string; port: number; broadcast: boolean }> = [];
  const ttls: number[] = [];
  let closed = false;
  const udp: UdpAdapter = {
    async bind(request, onEvent) {
      assert.equal(request.port, 0);
      onEvent({
        type: "listening",
        local: { address: "0.0.0.0", port: 40_404, family: "IPv4" },
      });
      return {
        send(message, address, port, setBroadcast) {
          sent.push({ bytes: Array.from(message), address, port, broadcast: setBroadcast });
        },
        connect() {},
        setTTL(ttl) {
          ttls.push(ttl);
        },
        close() {
          closed = true;
          onEvent({ type: "close" });
        },
      };
    },
  };
  const h = createHarness({ udp });

  const created = await h.call("wx.createUDPSocket", { socketId: "p1" });
  assert.equal(created.ok, true);
  const bound = await h.call("qchat.udp", { socketId: "p1", op: "bind", port: 0 });
  assert.equal(bound.ok, true);
  const listening = h.taskEvents.find((entry) => entry.event === "listening");
  assert.deepEqual(listening?.data, { address: "0.0.0.0", port: 40_404, family: "IPv4" });

  const invalidPort = await h.call("qchat.udp", { socketId: "p1", op: "send", message: "aGk=", port: 70_000 });
  assert.equal(!invalidPort.ok && invalidPort.error.code, "API_INVALID_ARGUMENT");

  const sentCall = await h.call("qchat.udp", {
    socketId: "p1",
    op: "send",
    message: "aGk=",
    address: "239.255.255.250",
    port: 1900,
    setBroadcast: true,
  });
  assert.equal(sentCall.ok, true);
  assert.deepEqual(sent, [
    { bytes: [104, 105], address: "239.255.255.250", port: 1900, broadcast: true },
  ]);

  const ttlCall = await h.call("qchat.udp", { socketId: "p1", op: "setTTL", ttl: 32 });
  assert.equal(ttlCall.ok, true);
  assert.deepEqual(ttls, [32]);

  const closedCall = await h.call("qchat.udp", { socketId: "p1", op: "close" });
  assert.equal(closedCall.ok, true);
  assert.equal(closed, true);
});

test("mDNS discovery starts one search, forwards events and stops", async () => {
  const started: string[] = [];
  const discovery: { sink: ((event: LocalServiceEvent) => void) | null } = { sink: null };
  let stops = 0;
  const mdns: MdnsAdapter = {
    async start(serviceType, onEvent) {
      started.push(serviceType);
      discovery.sink = onEvent;
    },
    async stop() {
      stops += 1;
    },
  };
  const h = createHarness({ mdns });

  const first = await h.call("wx.startLocalServiceDiscovery", { serviceType: "_http._tcp" });
  assert.equal(first.ok, true);
  assert.deepEqual(started, ["_http._tcp"]);

  const duplicate = await h.call("wx.startLocalServiceDiscovery", { serviceType: "_http._tcp" });
  assert.equal(!duplicate.ok && duplicate.error.code, "API_INVALID_ARGUMENT");
  assert.equal(!duplicate.ok && duplicate.error.message, "scan task already exist.");

  assert.ok(discovery.sink);
  discovery.sink!({ type: "found", serviceType: "_http._tcp", serviceName: "Desk Printer", ip: "192.168.1.8", port: 631 });
  discovery.sink!({ type: "resolveFail", serviceType: "_http._tcp", serviceName: "Broken" });
  discovery.sink!({ type: "lost", serviceType: "_http._tcp", serviceName: "Gone" });
  assert.deepEqual(h.localServiceEvents, [
    {
      event: "found",
      data: { serviceType: "_http._tcp", serviceName: "Desk Printer", ip: "192.168.1.8", port: 631 },
    },
    { event: "resolveFail", data: { serviceType: "_http._tcp", serviceName: "Broken" } },
    { event: "lost", data: { serviceType: "_http._tcp", serviceName: "Gone" } },
  ]);

  const stopped = await h.call("wx.stopLocalServiceDiscovery", {});
  assert.equal(stopped.ok, true);
  assert.equal(stops, 1);
  assert.deepEqual(h.localServiceEvents.at(-1), { event: "stop", data: {} });

  const secondStop = await h.call("wx.stopLocalServiceDiscovery", {});
  assert.equal(!secondStop.ok && secondStop.error.message, "task not found.");

  const restarted = await h.call("wx.startLocalServiceDiscovery", { serviceType: "_ipp._tcp" });
  assert.equal(restarted.ok, true);
  discovery.sink!({ type: "stop" });
  assert.deepEqual(h.localServiceEvents.at(-1), { event: "stop", data: {} });
  const afterAutoStop = await h.call("wx.stopLocalServiceDiscovery", {});
  assert.equal(!afterAutoStop.ok && afterAutoStop.error.message, "task not found.");
});

test("mDNS discovery is unsupported without an adapter", async () => {
  const h = createHarness();
  const start = await h.call("wx.startLocalServiceDiscovery", { serviceType: "_http._tcp" });
  assert.equal(!start.ok && start.error.code, "API_UNSUPPORTED");
  const stop = await h.call("wx.stopLocalServiceDiscovery", {});
  assert.equal(!stop.ok && stop.error.code, "API_UNSUPPORTED");
});

/**
 * In-memory file system used by the `qchat.fs` tests. Paths are sandbox
 * relative, exactly like the ones the API host forwards; binary payloads stay
 * `Uint8Array` at this interface.
 */
class MemoryFileSystem implements FileSystemAdapter, FileSystemSyncAdapter {
  private readonly files = new Map<string, Uint8Array>();
  private readonly dirs = new Set<string>(["/"]);
  private readonly handles = new Map<number, { path: string; position: number }>();
  private nextFd = 1;
  private readonly saved = new Map<string, { data: Uint8Array; createTime: number }>();
  private savedSeq = 0;

  /** Every operation the host forwarded, in order. */
  readonly ops: string[] = [];

  private key(path: string): string {
    return "/" + path.replace(/^\/+/, "").replace(/\/+$/, "");
  }

  private missing(path: string): never {
    throw Object.assign(new Error(`ENOENT: ${path}`), { code: "API_FAILED" });
  }

  private readAll(path: string): Uint8Array {
    const data = this.files.get(this.key(path));
    if (data === undefined) this.missing(path);
    return data;
  }

  private writeAll(path: string, data: Uint8Array): void {
    const key = this.key(path);
    const parent = key.slice(0, key.lastIndexOf("/")) || "/";
    if (!this.dirs.has(parent)) this.missing(parent);
    this.files.set(key, data);
  }

  private statOf(path: string): FileStat {
    const key = this.key(path);
    if (this.dirs.has(key)) return { mode: 0o040755, size: 0, lastAccessedTime: 1, lastModifiedTime: 2 };
    const data = this.files.get(key);
    if (data === undefined) this.missing(path);
    return { mode: 0o100644, size: data.length, lastAccessedTime: 1, lastModifiedTime: 2 };
  }

  private descriptor(fd: number): { path: string; position: number } {
    const entry = this.handles.get(fd);
    if (!entry) throw Object.assign(new Error("EBADF"), { code: "API_INVALID_ARGUMENT" });
    return entry;
  }

  access(path: string): Promise<void> { this.ops.push("access"); this.statOf(path); return Promise.resolve(); }
  accessSync(path: string): void { this.ops.push("accessSync"); this.statOf(path); }

  appendFile(path: string, data: Uint8Array): Promise<void> {
    this.ops.push("appendFile");
    const previous = this.files.get(this.key(path)) ?? new Uint8Array(0);
    this.writeAll(path, Buffer.concat([previous, data]));
    return Promise.resolve();
  }
  appendFileSync(path: string, data: Uint8Array): void {
    this.ops.push("appendFileSync");
    const previous = this.files.get(this.key(path)) ?? new Uint8Array(0);
    this.writeAll(path, Buffer.concat([previous, data]));
  }

  close(fd: number): Promise<void> { this.ops.push("close"); this.handles.delete(fd); return Promise.resolve(); }
  closeSync(fd: number): void { this.ops.push("closeSync"); this.handles.delete(fd); }

  copyFile(srcPath: string, destPath: string): Promise<void> {
    this.ops.push("copyFile");
    this.writeAll(destPath, Uint8Array.from(this.readAll(srcPath)));
    return Promise.resolve();
  }
  copyFileSync(srcPath: string, destPath: string): void {
    this.ops.push("copyFileSync");
    this.writeAll(destPath, Uint8Array.from(this.readAll(srcPath)));
  }

  fstat(fd: number): Promise<FileStat> { this.ops.push("fstat"); return Promise.resolve(this.statOf(this.descriptor(fd).path)); }
  fstatSync(fd: number): FileStat { this.ops.push("fstatSync"); return this.statOf(this.descriptor(fd).path); }

  ftruncate(fd: number, length: number): Promise<void> {
    this.ops.push("ftruncate");
    this.truncatePath(this.descriptor(fd).path, length);
    return Promise.resolve();
  }
  ftruncateSync(fd: number, length: number): void { this.ops.push("ftruncateSync"); this.truncatePath(this.descriptor(fd).path, length); }

  private truncatePath(path: string, length: number): void {
    const data = this.readAll(path);
    const next = new Uint8Array(length);
    next.set(data.subarray(0, Math.min(length, data.length)));
    this.files.set(this.key(path), next);
  }

  getFileInfo(filePath: string, digestAlgorithm = "md5"): Promise<{ size: number; digest?: string }> {
    this.ops.push("getFileInfo");
    return Promise.resolve(this.fileDigest(filePath, digestAlgorithm));
  }
  private fileDigest(filePath: string, digestAlgorithm: string): { size: number; digest?: string } {
    const data = this.readAll(filePath);
    const digest = createHash(digestAlgorithm === "sha256" ? "sha256" : digestAlgorithm === "sha1" ? "sha1" : "md5").update(data).digest("hex");
    return { size: data.length, digest };
  }

  getSavedFileList(): Promise<Array<{ filePath: string; size: number; createTime: number }>> {
    this.ops.push("getSavedFileList");
    return Promise.resolve(this.savedList());
  }
  private savedList(): Array<{ filePath: string; size: number; createTime: number }> {
    return [...this.saved.entries()].map(([filePath, value]) => ({ filePath, size: value.data.length, createTime: value.createTime }));
  }

  getSavedFileInfo(filePath: string): Promise<{ filePath: string; size: number; createTime: number } | null> {
    this.ops.push("getSavedFileInfo");
    const value = this.saved.get(this.key(filePath));
    return Promise.resolve(value ? { filePath: this.key(filePath), size: value.data.length, createTime: value.createTime } : null);
  }

  mkdir(dirPath: string, recursive: boolean): Promise<void> { this.ops.push("mkdir"); this.makeDir(dirPath, recursive); return Promise.resolve(); }
  mkdirSync(dirPath: string, recursive: boolean): void { this.ops.push("mkdirSync"); this.makeDir(dirPath, recursive); }
  private makeDir(dirPath: string, recursive: boolean): void {
    const key = this.key(dirPath);
    const parent = key.slice(0, key.lastIndexOf("/")) || "/";
    if (!this.dirs.has(parent)) {
      if (!recursive) this.missing(parent);
      this.makeDir(parent, true);
    }
    this.dirs.add(key);
  }

  open(filePath: string, flag: string): Promise<number> { this.ops.push("open"); return Promise.resolve(this.openHandle(filePath, flag)); }
  openSync(filePath: string, flag: string): number { this.ops.push("openSync"); return this.openHandle(filePath, flag); }
  private openHandle(filePath: string, flag: string): number {
    if (flag.startsWith("w") || flag.startsWith("a")) {
      if (!this.files.has(this.key(filePath))) this.writeAll(filePath, new Uint8Array(0));
    } else {
      this.readAll(filePath);
    }
    const fd = this.nextFd + 1;
    this.nextFd = fd;
    this.handles.set(fd, { path: this.key(filePath), position: flag.startsWith("a") ? this.readAll(filePath).length : 0 });
    return fd;
  }

  read(fd: number, buffer: Uint8Array, offset: number, length: number, position?: number): Promise<ReadResult> {
    this.ops.push("read");
    return Promise.resolve(this.readInto(fd, buffer, offset, length, position));
  }
  readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position?: number): ReadResult {
    this.ops.push("readSync");
    return this.readInto(fd, buffer, offset, length, position);
  }
  private readInto(fd: number, buffer: Uint8Array, offset: number, length: number, position?: number): ReadResult {
    const entry = this.descriptor(fd);
    if (position !== undefined) entry.position = position;
    const data = this.readAll(entry.path);
    const slice = data.subarray(entry.position, entry.position + length);
    buffer.set(slice, offset);
    entry.position += slice.length;
    return { bytesRead: slice.length, buffer };
  }

  readCompressedFile(filePath: string): Promise<Uint8Array> {
    this.ops.push("readCompressedFile");
    return Promise.resolve(this.readAll(filePath));
  }
  readCompressedFileSync(filePath: string): Uint8Array { this.ops.push("readCompressedFileSync"); return this.readAll(filePath); }

  readFile(filePath: string, position = 0, length?: number): Promise<Uint8Array> {
    this.ops.push("readFile");
    const data = this.readAll(filePath);
    return Promise.resolve(data.subarray(position, length === undefined ? data.length : position + length));
  }
  readFileSync(filePath: string, position = 0, length?: number): Uint8Array {
    this.ops.push("readFileSync");
    const data = this.readAll(filePath);
    return data.subarray(position, length === undefined ? data.length : position + length);
  }

  readZipEntry(): Promise<ZipEntryTable> {
    this.ops.push("readZipEntry");
    return Promise.reject(Object.assign(new Error("not used"), { code: "API_UNSUPPORTED" }));
  }

  readdir(dirPath: string): Promise<string[]> { this.ops.push("readdir"); return Promise.resolve(this.listDir(dirPath)); }
  readdirSync(dirPath: string): string[] { this.ops.push("readdirSync"); return this.listDir(dirPath); }
  private listDir(dirPath: string): string[] {
    const prefix = this.key(dirPath) + "/";
    const names = new Set<string>();
    for (const key of [...this.files.keys(), ...this.dirs]) {
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      if (rest.length > 0) names.add(rest.split("/")[0]);
    }
    return [...names].sort();
  }

  removeSavedFile(filePath: string): Promise<void> {
    this.ops.push("removeSavedFile");
    if (!this.saved.delete(this.key(filePath))) this.missing(filePath);
    return Promise.resolve();
  }

  rename(oldPath: string, newPath: string): Promise<void> {
    this.ops.push("rename");
    const data = this.readAll(oldPath);
    this.files.delete(this.key(oldPath));
    this.writeAll(newPath, data);
    return Promise.resolve();
  }
  renameSync(oldPath: string, newPath: string): void {
    this.ops.push("renameSync");
    const data = this.readAll(oldPath);
    this.files.delete(this.key(oldPath));
    this.writeAll(newPath, data);
  }

  rmdir(dirPath: string, recursive: boolean): Promise<void> { this.ops.push("rmdir"); this.removeDir(dirPath, recursive); return Promise.resolve(); }
  rmdirSync(dirPath: string, recursive: boolean): void { this.ops.push("rmdirSync"); this.removeDir(dirPath, recursive); }
  private removeDir(dirPath: string, recursive: boolean): void {
    const key = this.key(dirPath);
    const children = [...this.dirs, ...this.files.keys()].filter((candidate) => candidate.startsWith(key + "/"));
    if (children.length > 0 && !recursive) throw Object.assign(new Error("ENOTEMPTY"), { code: "API_FAILED" });
    for (const child of children) {
      this.dirs.delete(child);
      this.files.delete(child);
    }
    this.dirs.delete(key);
  }

  saveFile(tempFilePath: string): Promise<{ savedFilePath: string }> {
    this.ops.push("saveFile");
    return Promise.resolve(this.saveFileValue(tempFilePath));
  }
  saveFileSync(tempFilePath: string): { savedFilePath: string } { this.ops.push("saveFileSync"); return this.saveFileValue(tempFilePath); }
  private saveFileValue(tempFilePath: string): { savedFilePath: string } {
    const data = this.readAll(tempFilePath);
    this.savedSeq += 1;
    const savedFilePath = this.key(`usr/store_${this.savedSeq}`);
    this.saved.set(savedFilePath, { data, createTime: 1_700_000_000 + this.savedSeq });
    return { savedFilePath };
  }

  stat(path: string, _recursive: boolean): Promise<FileStat> { this.ops.push("stat"); return Promise.resolve(this.statOf(path)); }
  statSync(path: string, _recursive: boolean): FileStat { this.ops.push("statSync"); return this.statOf(path); }

  truncate(filePath: string, length: number): Promise<void> { this.ops.push("truncate"); this.truncatePath(filePath, length); return Promise.resolve(); }
  truncateSync(filePath: string, length: number): void { this.ops.push("truncateSync"); this.truncatePath(filePath, length); }

  unlink(filePath: string): Promise<void> {
    this.ops.push("unlink");
    if (!this.files.delete(this.key(filePath))) this.missing(filePath);
    return Promise.resolve();
  }
  unlinkSync(filePath: string): void { this.ops.push("unlinkSync"); if (!this.files.delete(this.key(filePath))) this.missing(filePath); }

  unzip(): Promise<void> {
    this.ops.push("unzip");
    return Promise.reject(Object.assign(new Error("not used"), { code: "API_UNSUPPORTED" }));
  }

  write(fd: number, data: Uint8Array, offset: number, length: number, position?: number): Promise<{ bytesWritten: number }> {
    this.ops.push("write");
    return Promise.resolve(this.writeInto(fd, data, offset, length, position));
  }
  writeSync(fd: number, data: Uint8Array, offset: number, length: number, position?: number): { bytesWritten: number } {
    this.ops.push("writeSync");
    return this.writeInto(fd, data, offset, length, position);
  }
  private writeInto(fd: number, data: Uint8Array, offset: number, length: number, position?: number): { bytesWritten: number } {
    const entry = this.descriptor(fd);
    if (position !== undefined) entry.position = position;
    const current = this.files.get(entry.path) ?? new Uint8Array(0);
    const size = Math.max(current.length, entry.position + length);
    const next = new Uint8Array(size);
    next.set(current);
    next.set(data.subarray(offset, offset + length), entry.position);
    this.files.set(entry.path, next);
    entry.position += length;
    return { bytesWritten: length };
  }

  writeFile(filePath: string, data: Uint8Array): Promise<void> {
    this.ops.push("writeFile");
    this.writeAll(filePath, Uint8Array.from(data));
    return Promise.resolve();
  }
  writeFileSync(filePath: string, data: Uint8Array): void {
    this.ops.push("writeFileSync");
    this.writeAll(filePath, Uint8Array.from(data));
  }
}

test("qchat.fs runs the async file operations and returns base64 bytes", async () => {
  const files = new MemoryFileSystem();
  const h = createHarness({ files });

  const made = await h.call("qchat.fs", { op: "mkdir", dirPath: "usr/docs", recursive: true });
  assert.equal(made.ok, true);
  assert.deepEqual(made.ok && made.result, { errMsg: "qchat.fs:ok" });

  const written = await h.call("qchat.fs", {
    op: "writeFile",
    filePath: "usr/docs/a.txt",
    dataBase64: Buffer.from("hello", "utf8").toString("base64"),
  });
  assert.equal(written.ok, true);

  const stat = await h.call("qchat.fs", { op: "stat", path: "usr/docs/a.txt", recursive: false });
  assert.equal(stat.ok, true);
  assert.deepEqual(stat.ok && stat.result, {
    stat: { mode: 0o100644, size: 5, lastAccessedTime: 1, lastModifiedTime: 2 },
    errMsg: "qchat.fs:ok",
  });

  const read = await h.call("qchat.fs", { op: "readFile", filePath: "usr/docs/a.txt" });
  assert.equal(read.ok, true);
  assert.deepEqual(read.ok && read.result, { dataBase64: Buffer.from("hello").toString("base64"), errMsg: "qchat.fs:ok" });

  const part = await h.call("qchat.fs", { op: "readFile", filePath: "usr/docs/a.txt", position: 1, length: 3 });
  assert.deepEqual(part.ok && part.result, { dataBase64: Buffer.from("ell").toString("base64"), errMsg: "qchat.fs:ok" });

  const listed = await h.call("qchat.fs", { op: "readdir", dirPath: "usr/docs" });
  assert.deepEqual(listed.ok && listed.result, { files: ["a.txt"], errMsg: "qchat.fs:ok" });

  const removed = await h.call("qchat.fs", { op: "unlink", filePath: "usr/docs/a.txt" });
  assert.equal(removed.ok, true);
  const missing = await h.call("qchat.fs", { op: "readFile", filePath: "usr/docs/a.txt" });
  assert.equal(!missing.ok && missing.error.code, "API_FAILED");
});

test("qchat.fs reads and writes through a descriptor", async () => {
  const files = new MemoryFileSystem();
  const h = createHarness({ files });
  await h.call("qchat.fs", { op: "mkdir", dirPath: "usr", recursive: true });

  const opened = await h.call("qchat.fs", { op: "open", filePath: "usr/a.bin", flag: "w+" });
  assert.equal(opened.ok, true);
  const fd = opened.ok ? (opened.result as { fd: number }).fd : -1;
  assert.ok(fd > 0);

  const payload = Uint8Array.from([1, 2, 3, 4]);
  const written = await h.call("qchat.fs", {
    op: "write",
    fd,
    dataBase64: Buffer.from(payload).toString("base64"),
    offset: 1,
    length: 2,
  });
  assert.deepEqual(written.ok && written.result, { bytesWritten: 2, errMsg: "qchat.fs:ok" });

  const read = await h.call("qchat.fs", { op: "read", fd, offset: 0, length: 2, position: 0 });
  assert.equal(read.ok, true);
  assert.equal(read.ok && (read.result as { bytesRead: number }).bytesRead, 2);
  assert.deepEqual(
    read.ok ? Buffer.from((read.result as { dataBase64: string }).dataBase64, "base64") : null,
    Buffer.from([2, 3]),
  );

  const fstat = await h.call("qchat.fs", { op: "fstat", fd });
  assert.equal(fstat.ok && (fstat.result as { stat: { size: number } }).stat.size, 2);

  const closed = await h.call("qchat.fs", { op: "close", fd });
  assert.equal(closed.ok, true);
  const reused = await h.call("qchat.fs", { op: "read", fd, offset: 0, length: 1 });
  assert.equal(!reused.ok && reused.error.code, "API_INVALID_ARGUMENT");
});

test("qchat.fs validates operations, flags and paths", async () => {
  const files = new MemoryFileSystem();
  const h = createHarness({ files });

  const unknown = await h.call("qchat.fs", { op: "explode" });
  assert.equal(!unknown.ok && unknown.error.code, "API_INVALID_ARGUMENT");

  const noOp = await h.call("qchat.fs", {});
  assert.equal(!noOp.ok && noOp.error.code, "API_INVALID_ARGUMENT");

  const badFlag = await h.call("qchat.fs", { op: "open", filePath: "usr/a", flag: "rw" });
  assert.equal(!badFlag.ok && badFlag.error.code, "API_INVALID_ARGUMENT");

  const noPath = await h.call("qchat.fs", { op: "writeFile", dataBase64: "" });
  assert.equal(!noPath.ok && noPath.error.code, "API_INVALID_ARGUMENT");

  const badBase64 = await h.call("qchat.fs", { op: "writeFile", filePath: "usr/a", dataBase64: "***" });
  assert.equal(!badBase64.ok && badBase64.error.code, "API_INVALID_ARGUMENT");
});

test("qchat.fs is unsupported without an adapter and for document viewers", async () => {
  const bare = createHarness();
  const read = await bare.call("qchat.fs", { op: "readFile", filePath: "usr/a" });
  assert.equal(!read.ok && read.error.code, "API_UNSUPPORTED");
  const open = await bare.call("qchat.fs", { op: "openDocument", filePath: "usr/a.pdf" });
  assert.equal(!open.ok && open.error.code, "API_UNSUPPORTED");

  const files = new MemoryFileSystem();
  files.mkdirSync("usr", true);
  files.writeFileSync("usr/a.pdf", new Uint8Array(0));
  const h = createHarness({ files });
  const noViewer = await h.call("qchat.fs", { op: "openDocument", filePath: "usr/a.pdf" });
  assert.equal(!noViewer.ok && noViewer.error.code, "API_UNSUPPORTED");
  const noSaver = await h.call("qchat.fs", { op: "saveFileToDisk", filePath: "usr/a.pdf" });
  assert.equal(!noSaver.ok && noSaver.error.code, "API_UNSUPPORTED");
});

test("qchat.fs reports file digests and saved files", async () => {
  const files = new MemoryFileSystem();
  files.mkdirSync("usr", true);
  files.writeFileSync("usr/a.txt", new Uint8Array(Buffer.from("hello")));
  const h = createHarness({ files });

  const info = await h.call("qchat.fs", { op: "getFileInfo", filePath: "usr/a.txt", digestAlgorithm: "sha256" });
  assert.equal(info.ok, true);
  assert.deepEqual(info.ok && info.result, {
    size: 5,
    digest: createHash("sha256").update("hello").digest("hex"),
    errMsg: "qchat.fs:ok",
  });

  const saved = await h.call("qchat.fs", { op: "saveFile", tempFilePath: "usr/a.txt" });
  assert.equal(saved.ok, true);
  const savedPath = saved.ok ? (saved.result as { savedFilePath: string }).savedFilePath : "";
  assert.ok(savedPath.length > 0);

  const list = await h.call("qchat.fs", { op: "getSavedFileList" });
  assert.equal(list.ok, true);
  const fileList = list.ok ? (list.result as { fileList: Array<{ filePath: string; size: number }> }).fileList : [];
  assert.deepEqual(fileList.map((entry) => ({ filePath: entry.filePath, size: entry.size })), [{ filePath: savedPath, size: 5 }]);

  const one = await h.call("qchat.fs", { op: "getSavedFileInfo", filePath: savedPath });
  assert.equal(one.ok && (one.result as { size: number }).size, 5);

  const gone = await h.call("qchat.fs", { op: "removeSavedFile", filePath: savedPath });
  assert.equal(gone.ok, true);
  const after = await h.call("qchat.fs", { op: "getSavedFileInfo", filePath: savedPath });
  assert.equal(!after.ok && after.error.code, "API_FAILED");
});

test("qchat.fs answers the synchronous operations through handleSync", () => {
  const files = new MemoryFileSystem();
  const h = createHarness({ files, filesSync: files });

  assert.equal(h.sync("qchat.fs", { op: "mkdirSync", dirPath: "usr", recursive: true }).ok, true);
  const written = h.sync("qchat.fs", {
    op: "writeFileSync",
    filePath: "usr/a.txt",
    dataBase64: Buffer.from("sync").toString("base64"),
  });
  assert.equal(written.ok, true);

  const read = h.sync("qchat.fs", { op: "readFileSync", filePath: "usr/a.txt" });
  assert.equal(read.ok, true);
  assert.deepEqual(read.ok && read.result, { dataBase64: Buffer.from("sync").toString("base64") });

  const stat = h.sync("qchat.fs", { op: "statSync", path: "usr/a.txt", recursive: false });
  assert.equal(stat.ok && (stat.result as { stat: { size: number } }).stat.size, 4);

  const listed = h.sync("qchat.fs", { op: "readdirSync", dirPath: "usr" });
  assert.deepEqual(listed.ok && listed.result, { files: ["a.txt"] });

  const missing = h.sync("qchat.fs", { op: "readFileSync", filePath: "usr/none.txt" });
  assert.equal(!missing.ok && missing.error.code, "API_FAILED");
});

test("qchat.fs sync is unsupported when the host has no sync adapter", () => {
  const h = createHarness({ files: new MemoryFileSystem() });
  const result = h.sync("qchat.fs", { op: "readFileSync", filePath: "usr/a" });
  assert.equal(!result.ok && result.error.code, "API_UNSUPPORTED");
});

test("qchat.audio validates, plays and reports events through the task channel", async () => {
  const opened: Array<{ contextId: string; background: boolean }> = [];
  const plays: AudioPlayRequest[] = [];
  const calls: string[] = [];
  const options: Array<Record<string, unknown>> = [];
  const audio: AudioAdapter = {
    open(contextId, background, emit) {
      opened.push({ contextId, background });
      return {
        play(request) {
          plays.push(request);
          emit("canplay", { duration: 12 });
          emit("play", {});
        },
        pause() {
          calls.push("pause");
        },
        stop() {
          calls.push("stop");
        },
        seek(position) {
          calls.push(`seek:${position}`);
        },
        destroy() {
          calls.push("destroy");
        },
      };
    },
    setOption(value) {
      options.push(value as Record<string, unknown>);
    },
    sources() {
      return ["auto", "mic"];
    },
  };
  const h = createHarness({ audio });

  const unsupported = await createHarness().call("qchat.audio", { contextId: "a1", op: "open" });
  assert.equal(!unsupported.ok && unsupported.error.code, "API_UNSUPPORTED");

  assert.equal((await h.call("qchat.audio", { contextId: "a1", op: "open" })).ok, true);
  assert.deepEqual(opened, [{ contextId: "a1", background: false }]);
  assert.equal((await h.call("qchat.audio", { contextId: "a1", op: "open" })).ok, true);
  assert.equal(opened.length, 1);

  const badContext = await h.call("qchat.audio", { contextId: "x1", op: "play" });
  assert.equal(!badContext.ok && badContext.error.code, "API_INVALID_ARGUMENT");

  const played = await h.call("qchat.audio", {
    contextId: "a1",
    op: "play",
    src: "wxfile://tmp_a.mp3",
    startTime: 2,
    loop: true,
    volume: 0.5,
    playbackRate: 1.5,
    obeyMuteSwitch: false,
  });
  assert.equal(played.ok, true);
  assert.deepEqual(plays, [
    {
      src: "wxfile://tmp_a.mp3",
      startTime: 2,
      loop: true,
      volume: 0.5,
      playbackRate: 1.5,
      obeyMuteSwitch: false,
      background: false,
    },
  ]);
  assert.deepEqual(
    h.taskEvents.map((entry) => [entry.taskId, entry.event]),
    [
      ["a1", "canplay"],
      ["a1", "play"],
    ],
  );

  const badVolume = await h.call("qchat.audio", { contextId: "a1", op: "play", src: "a.mp3", volume: 2 });
  assert.equal(!badVolume.ok && badVolume.error.code, "API_INVALID_ARGUMENT");
  const badRate = await h.call("qchat.audio", { contextId: "a1", op: "play", src: "a.mp3", playbackRate: 3 });
  assert.equal(!badRate.ok && badRate.error.code, "API_INVALID_ARGUMENT");
  const noSource = await h.call("qchat.audio", { contextId: "a1", op: "play" });
  assert.equal(!noSource.ok && noSource.error.code, "API_INVALID_ARGUMENT");

  assert.equal((await h.call("qchat.audio", { contextId: "a1", op: "pause" })).ok, true);
  assert.equal((await h.call("qchat.audio", { contextId: "a1", op: "stop" })).ok, true);
  assert.equal((await h.call("qchat.audio", { contextId: "a1", op: "seek", position: 4 })).ok, true);
  const badSeek = await h.call("qchat.audio", { contextId: "a1", op: "seek", position: -1 });
  assert.equal(!badSeek.ok && badSeek.error.code, "API_INVALID_ARGUMENT");
  assert.deepEqual(calls, ["pause", "stop", "seek:4"]);

  assert.equal((await h.call("qchat.audio", { contextId: "a1", op: "destroy" })).ok, true);
  assert.deepEqual(calls, ["pause", "stop", "seek:4", "destroy"]);
  const gone = await h.call("qchat.audio", { contextId: "a1", op: "pause" });
  assert.equal(!gone.ok && gone.error.code, "API_INVALID_ARGUMENT");

  assert.equal((await h.call("wx.setInnerAudioOption", { mixWithOther: true, obeyMuteSwitch: false })).ok, true);
  assert.deepEqual(options, [{ mixWithOther: true, obeyMuteSwitch: false }]);
  const badOption = await h.call("wx.setInnerAudioOption", { speakerOn: "yes" });
  assert.equal(!badOption.ok && badOption.error.code, "API_INVALID_ARGUMENT");

  const sources = await h.call("wx.getAvailableAudioSources");
  assert.equal(sources.ok, true);
  assert.deepEqual(sources.ok && (sources.result as { audioSources: string[] }).audioSources, ["auto", "mic"]);
});

test("a background audio context keeps playing after the host opens it", async () => {
  const opened: Array<{ contextId: string; background: boolean }> = [];
  const audio: AudioAdapter = {
    open(contextId, background) {
      opened.push({ contextId, background });
      return { play() {}, pause() {}, stop() {}, seek() {}, destroy() {} };
    },
  };
  const h = createHarness({ audio });
  assert.equal((await h.call("qchat.audio", { contextId: "b1", op: "open", background: true })).ok, true);
  assert.deepEqual(opened, [{ contextId: "b1", background: true }]);
});
