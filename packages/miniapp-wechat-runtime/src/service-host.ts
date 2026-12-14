import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import type { WechatBaseLibrary } from "./toolchain.js";
import { readAppRoutes, scanProject, normalizeTabBar } from "./compiler.js";
import { buildAppServiceSource } from "./app-service.js";

/**
 * Host for the official WeChat app-service runtime (`WAService.js`).
 *
 * The base library runs *unmodified* inside a bare V8 realm. This host supplies
 * exactly the surfaces the native logic thread supplies on a device:
 *
 * - `WeixinJSCore.invokeHandler` / `publishHandler`
 * - the `__wxConfig` boot object
 * - the `App` / `Page` / `Component` module environment (through the base
 *   library's own `define`/`require`)
 *
 * It does not fake Mini Program API success for the app: the framework's own
 * bootstrap probes are answered with the same payload shapes the native layer
 * returns, and the real base library drives the app.
 */

export type WebviewIds = number | number[];

export interface PublishEntry {
  event: string;
  payload: unknown;
  webviewIds: WebviewIds | undefined;
}

export interface BridgeCall {
  api: string;
  args: unknown;
  callbackId: unknown;
  /** Value returned to the base library (the native sync/async result). */
  result?: unknown;
}

export interface PageStackEntry {
  route: string;
  webviewId: number;
  query: Record<string, string>;
}

export interface NavigationEntry {
  type: "navigateTo" | "navigateBack" | "redirectTo" | "reLaunch" | "switchTab";
  route?: string;
  url?: string;
  query?: Record<string, string>;
  delta?: number;
  webviewId?: number;
  ok: boolean;
}

/** `#RGB` / `#RRGGBB`: the literals WeChat accepts for window colours. */
function readCssColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const color = value.trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : null;
}

/**
 * One `wx.setBackgroundColor` call: the colour WeChat paints behind the page,
 * visible while it bounces or while a theme switch repaints it.
 */
export interface WindowAppearanceEntry {
  backgroundColor: string;
  backgroundColorTop: string;
  backgroundColorBottom: string;
}

/**
 * One `wx.showToast` / `wx.showLoading` / `wx.showModal` call.
 *
 * The native hosts draw these inside the page (`#qchat-ui`). The Node host has
 * no document, so it records what the Mini Program asked for and answers, which
 * keeps the page logic - and a co-simulation test - running.
 */
export interface OverlayEntry {
  api: string;
  title?: string;
  content?: string;
  icon?: string;
  duration?: number;
  mask?: boolean;
  showCancel?: boolean;
}

export interface ServiceHostOptions {
  baseLibrary: WechatBaseLibrary;
  /** Mini Program root (contains app.json, app.js, pages/...). */
  appRoot: string;
  /** Compiled combined WXML bundle. Defaults to `<appRoot>/app.wxml.js`. */
  wxmlFile?: string;
  /**
   * Prebuilt app-service source (from `packageBundle`). When set, the host
   * evaluates this file instead of assembling one from the source tree.
   */
  appServiceFile?: string;
  /** Routes to register. Defaults to the pages declared in app.json. */
  routes?: string[];
  /** Components to register. Defaults to the scan of `usingComponents`. */
  components?: string[];
  /** Route the service opens first. Defaults to the first route. */
  entryRoute?: string;
  /** First webview id. Defaults to 1 (`0` is dropped by the service). */
  webviewId?: number;
  /** Overrides merged into the generated `__wxConfig`. */
  wxConfig?: Record<string, unknown>;
  platform?: "ios" | "android";
  /** Optional source transform for diagnostics (e.g. tracing hooks). */
  transformSource?: (source: string) => string;
}

export interface ServiceHost {
  readonly sandbox: Record<string, unknown>;
  readonly logs: string[];
  readonly bridgeCalls: BridgeCall[];
  readonly publishSink: PublishEntry[];
  readonly navigation: NavigationEntry[];
  /** `wx.setBackgroundColor` calls the page made, newest last. */
  readonly appearance: WindowAppearanceEntry[];
  /** `wx.showToast` / `wx.showLoading` / `wx.showModal` calls, newest last. */
  readonly overlays: OverlayEntry[];
  readonly nativeCore: {
    invokeHandler(
      api: string,
      args: unknown,
      callbackId?: unknown,
      opts?: unknown,
    ): unknown;
    publishHandler(
      event: string,
      payload: unknown,
      webviewIds?: WebviewIds,
    ): void;
    setTimerHandler: () => void;
    clearTimerHandler: () => void;
  };
  boot(): void;
  /** Evaluate a script in the service realm (used by tests and diagnostics). */
  evaluate(script: string, filename?: string): unknown;
  /** The page stack the native layer is currently showing. */
  getPageStack(): PageStackEntry[];
  deliver(
    eventName: string,
    payload: unknown,
    webviewIds?: WebviewIds,
  ): boolean;
  deliverViewPublish(
    eventName: string,
    payload: unknown,
    webviewIds?: WebviewIds,
  ): boolean;
  onPublish(callback: (entry: PublishEntry) => void): void;
  onLog(callback: (line: string) => void): void;
  getLogs(): string[];
  /** Clear timers the base library scheduled so a host process can exit. */
  dispose(): void;
}

const noop = (): void => {};

interface StubElement {
  style: Record<string, unknown>;
  setAttribute(): void;
  getAttribute(): string | null;
  appendChild(): void;
  removeChild(): void;
  addEventListener(): void;
  removeEventListener(): void;
  insertBefore(): void;
  cloneNode(): StubElement;
  childNodes: unknown[];
  children: unknown[];
  parentNode: null;
  nodeType: number;
  tagName: string;
}

function createElement(): StubElement {
  return {
    style: {},
    setAttribute: noop,
    getAttribute: () => null,
    appendChild: noop,
    removeChild: noop,
    addEventListener: noop,
    removeEventListener: noop,
    insertBefore: noop,
    cloneNode: () => createElement(),
    childNodes: [],
    children: [],
    parentNode: null,
    nodeType: 1,
    tagName: "DIV",
  };
}

function normalizeRoute(raw: string): string {
  return raw
    .trim()
    .replace(/^\.?\//, "")
    .replace(/\.html$/i, "");
}

function parseRouteUrl(raw: string): {
  route: string;
  query: Record<string, string>;
} {
  let url = raw.trim();
  if (url.startsWith("/")) url = url.slice(1);
  const qIndex = url.indexOf("?");
  const route = normalizeRoute(qIndex >= 0 ? url.slice(0, qIndex) : url);
  const query: Record<string, string> = {};
  if (qIndex >= 0) {
    for (const pair of url.slice(qIndex + 1).split("&")) {
      if (!pair) continue;
      const eq = pair.indexOf("=");
      const key = eq >= 0 ? pair.slice(0, eq) : pair;
      const value = eq >= 0 ? pair.slice(eq + 1) : "";
      try {
        query[decodeURIComponent(key)] = decodeURIComponent(value);
      } catch {
        query[key] = value;
      }
    }
  }
  return { route, query };
}

const DEFAULT_SYSTEM_INFO = {
  brand: "iPhone",
  model: "iPhone",
  pixelRatio: 3,
  screenWidth: 390,
  screenHeight: 844,
  windowWidth: 390,
  windowHeight: 844,
  statusBarHeight: 47,
  screenTop: 47,
  language: "zh_CN",
  version: "8.0.0",
  system: "iOS 16.0",
  platform: "ios",
  fontSizeSetting: 16,
  SDKVersion: "2.25.3",
  benchmarkLevel: 1,
  theme: "light",
  memorySize: 4096,
  deviceOrientation: "portrait",
  wifiEnabled: true,
  bluetoothEnabled: true,
  locationEnabled: true,
  albumAuthorized: true,
  bluetoothAuthorized: true,
  cameraAuthorized: true,
  locationAuthorized: true,
  locationReducedAccuracy: false,
  microphoneAuthorized: true,
  notificationAlertAuthorized: true,
  notificationAuthorized: true,
  notificationBadgeAuthorized: true,
  notificationSoundAuthorized: true,
  phoneCalendarAuthorized: false,
  safeArea: { top: 47, left: 0, right: 390, bottom: 810, width: 390, height: 763 },
};

export function createServiceHost(options: ServiceHostOptions): ServiceHost {
  const appRoot = path.resolve(options.appRoot);
  const routes = (options.routes ?? readAppRoutes(appRoot)).map((r) =>
    r.replace(/^\.?\//, ""),
  );
  if (routes.length === 0) throw new Error(`no pages declared for ${appRoot}`);
  const components =
    options.components ?? scanProject(appRoot, routes).components;
  const entryRoute = options.entryRoute ?? routes[0]!;
  const wxmlFile = options.wxmlFile ?? path.join(appRoot, "app.wxml.js");
  const platform = options.platform ?? "ios";
  const firstWebviewId = options.webviewId ?? 1;
  if (!Number.isInteger(firstWebviewId) || firstWebviewId < 1) {
    throw new Error("webviewId must be an integer >= 1");
  }

  const logs: string[] = [];
  const systemLogs: string[] = [];
  const publishSink: PublishEntry[] = [];
  const bridgeCalls: BridgeCall[] = [];
  const navigation: NavigationEntry[] = [];
  /** `wx.setBackgroundColor` calls, newest last. */
  const appearance: WindowAppearanceEntry[] = [];
  /** `wx.showToast` / `wx.showLoading` / `wx.showModal` calls, newest last. */
  const overlays: OverlayEntry[] = [];
  const publishListeners: Array<(entry: PublishEntry) => void> = [];
  const logListeners: Array<(line: string) => void> = [];
  let sandboxRef: Record<string, unknown> | null = null;

  const pageStack: PageStackEntry[] = [];
  let nextWebviewId = firstWebviewId + 1;

  const record = (...parts: unknown[]): void => {
    const line = parts
      .map((part) => (typeof part === "string" ? part : JSON.stringify(part)))
      .join(" ");
    logs.push(line);
    for (const cb of logListeners) {
      try {
        cb(line);
      } catch {
        /* a listener must not break the host */
      }
    }
  };

  const emitPublish = (entry: PublishEntry): void => {
    publishSink.push(entry);
    for (const cb of publishListeners) {
      try {
        cb(entry);
      } catch (error) {
        record("publishListener error: " + String(error));
      }
    }
  };

  const nativeStorage = new Map<
    string,
    { data: unknown; dataType?: string }
  >();
  const localStorageData = new Map<string, string>();

  function systemInfo(): Record<string, unknown> {
    return {
      ...DEFAULT_SYSTEM_INFO,
      platform,
      system: platform === "ios" ? "iOS 16.0" : "Android 13",
    };
  }

  function storageResult(api: string, key: string): Record<string, unknown> {
    const entry = nativeStorage.get(key);
    if (!entry) return { errMsg: `${api}:fail data not found` };
    return {
      errMsg: `${api}:ok`,
      data: entry.data,
      dataType: entry.dataType,
    };
  }

  function storageInfoResult(): Record<string, unknown> {
    let size = 0;
    for (const [key, entry] of nativeStorage) {
      size += Buffer.byteLength(key, "utf8");
      try {
        size += Buffer.byteLength(JSON.stringify(entry), "utf8");
      } catch {
        size += 1;
      }
    }
    return {
      errMsg: "getStorageInfo:ok",
      keys: [...nativeStorage.keys()],
      currentSize: size,
      limitSize: 10240,
    };
  }

  function routePayload(
    route: string,
    webviewId: number,
    query: Record<string, string>,
    openType: string,
  ): Record<string, unknown> {
    return {
      path: route,
      webviewId,
      viewId: `p${webviewId}`,
      query,
      openType,
      renderer: "webview",
      resizing: false,
      page: { window: windowConfig },
    };
  }

  function scheduleRoute(
    route: string,
    webviewId: number,
    query: Record<string, string>,
    openType: string,
  ): void {
    const payload = routePayload(route, webviewId, query, openType);
    sandboxSetImmediate(() => {
      deliver("onAppRoute", payload);
      deliver("onAppRouteDone", {
        ...payload,
        frameset: { webviewId },
      });
    });
  }

  function dispatchApi(api: string, args: unknown): Record<string, unknown> {
    const rawArgs =
      args && typeof args === "object"
        ? (args as Record<string, unknown>)
        : {};
    const key = typeof rawArgs.key === "string" ? rawArgs.key : String(rawArgs.key ?? "");

    switch (api) {
      case "getSystemInfo":
      case "getSystemInfoSync":
      case "getSystemInfoAsync": {
        const info = systemInfo();
        const type =
          typeof rawArgs.type === "string" ? rawArgs.type : "";
        const grouped =
          type === "" ||
          type === "deviceInfo" ||
          type === "windowInfo" ||
          type === "appBaseInfo";
        if (!grouped) {
          // A single `getSystemSetting` / `getAppAuthorizeSetting` probe; the
          // Base Library reads `reply[type]`.
          const value = type in info ? info[type] : false;
          return { errMsg: `${api}:ok`, [type]: value };
        }
        return { errMsg: `${api}:ok`, ...info };
      }

      case "getWindowInfo": {
        const info = systemInfo();
        const statusBar = Number(info.statusBarHeight ?? 0);
        return {
          errMsg: "getWindowInfo:ok",
          pixelRatio: info.pixelRatio,
          screenWidth: info.screenWidth,
          screenHeight: info.screenHeight,
          windowWidth: info.windowWidth,
          windowHeight: info.windowHeight,
          statusBarHeight: statusBar,
          screenTop: statusBar,
          safeArea: info.safeArea,
        };
      }

      case "getMenuButtonBoundingClientRect": {
        const info = systemInfo();
        const width = Number(info.windowWidth ?? 390);
        const statusBar = Number(info.statusBarHeight ?? 20);
        const capsuleWidth = 94;
        const capsuleHeight = 32;
        const top = statusBar + 6;
        const right = width - 7;
        return {
          errMsg: "getMenuButtonBoundingClientRect:ok",
          width: capsuleWidth,
          height: capsuleHeight,
          top,
          right,
          bottom: top + capsuleHeight,
          left: right - capsuleWidth,
        };
      }

      case "getNetworkType":
        return {
          errMsg: "getNetworkType:ok",
          networkType: "wifi",
          data: { networkType: "wifi" },
        };

      case "getABTestConfig":
        return {
          errMsg: "getABTestConfig:ok",
          testConfig: "0",
          data: { testConfig: "0" },
        };

      case "setStorage":
      case "setStorageAsync":
      case "setStorageSync":
        nativeStorage.set(key, {
          data: rawArgs.data,
          dataType:
            typeof rawArgs.dataType === "string" ? rawArgs.dataType : undefined,
        });
        return { errMsg: `${api}:ok` };

      case "getStorage":
      case "getStorageAsync":
      case "getStorageSync":
        return storageResult(api, key);

      case "getStorageInfo":
      case "getStorageInfoSync":
        return storageInfoResult();

      case "removeStorage":
      case "removeStorageSync":
        nativeStorage.delete(key);
        return { errMsg: `${api}:ok` };

      case "clearStorage":
      case "clearStorageSync":
        nativeStorage.clear();
        return { errMsg: `${api}:ok` };

      case "getAppConfig":
        // The library parses `data` as JSON (see `onAppConfig`).
        return { errMsg: "getAppConfig:ok", data: "[]" };

      case "operateWXData":
        return {
          errMsg: "operateWXData:ok",
          data: { data: "{}", err_no: 0 },
        };

      case "stat":
      case "statSync":
        return {
          errMsg: `${api}:ok`,
          stats: {
            mode: 0,
            size: 0,
            lastAccessedTime: 0,
            lastModifiedTime: 0,
            isDirectory: false,
            isFile: true,
          },
        };

      case "access":
      case "accessSync":
        return { errMsg: `${api}:ok` };

      case "getPermissionBytes":
        return { errMsg: "getPermissionBytes:ok", data: [] };

      case "setBackgroundColor": {
        // The window background is what shows through while the page bounces
        // and, more visibly, during a theme switch: NOVAX calls this on every
        // `onShow` with the light or dark colour. The top/bottom variants
        // default to `backgroundColor`, like WeChat.
        const color = readCssColor(rawArgs.backgroundColor);
        const top =
          rawArgs.backgroundColorTop === undefined
            ? color
            : readCssColor(rawArgs.backgroundColorTop);
        const bottom =
          rawArgs.backgroundColorBottom === undefined
            ? color
            : readCssColor(rawArgs.backgroundColorBottom);
        if (!color || !top || !bottom) {
          return { errMsg: "setBackgroundColor:fail invalid color" };
        }
        appearance.push({
          backgroundColor: color,
          backgroundColorTop: top,
          backgroundColorBottom: bottom,
        });
        return { errMsg: "setBackgroundColor:ok" };
      }

      // The native hosts draw `wx.showToast`, `wx.showLoading` and
      // `wx.showModal` inside the page (`#qchat-ui` in `WechatViewHost`).
      // There is no document here, so record what was asked for and answer the
      // way a user who has not tapped yet would: a dialog is cancelled.
      case "showToast":
      case "showLoading":
      case "showModal": {
        const entry: OverlayEntry = { api };
        for (const field of ["title", "content", "icon"] as const) {
          const value = rawArgs[field];
          if (typeof value === "string") entry[field] = value;
        }
        if (typeof rawArgs.duration === "number") entry.duration = rawArgs.duration;
        if (typeof rawArgs.mask === "boolean") entry.mask = rawArgs.mask;
        if (typeof rawArgs.showCancel === "boolean") {
          entry.showCancel = rawArgs.showCancel;
        }
        overlays.push(entry);
        return api === "showModal"
          ? { errMsg: "showModal:ok", confirm: false, cancel: true }
          : { errMsg: `${api}:ok` };
      }

      case "hideToast":
      case "hideLoading":
        overlays.push({ api });
        return { errMsg: `${api}:ok` };

      case "navigateTo":
        return navigateTo(String(rawArgs.url ?? ""));

      case "navigateBack":
        return navigateBack(rawArgs.delta);

      case "redirectTo":
        return routeReplace(String(rawArgs.url ?? ""), "redirectTo");

      case "reLaunch":
        return routeReplace(String(rawArgs.url ?? ""), "reLaunch");

      case "switchTab":
        return routeReplace(String(rawArgs.url ?? ""), "switchTab");

      default:
        // Nothing else is implemented natively. Answering `ok` here used to
        // make an unimplemented API look successful (`wx.connectSocket`,
        // `wx.openDocument`, `wx.unzip`, ...), so the Mini Program believed it
        // had opened a socket or unzipped a file when nothing happened. WeChat's
        // own failure shape is `fail <reason>`, which the Base Library turns
        // into the `fail` callback.
        return { errMsg: `${api}:fail not supported` };
    }
  }

  function navigateTo(url: string): Record<string, unknown> {
    const { route, query } = parseRouteUrl(url);
    if (!routes.includes(route)) {
      navigation.push({ type: "navigateTo", route, url, ok: false });
      return { errMsg: `navigateTo:fail page "${route}" is not found` };
    }
    const webviewId = nextWebviewId++;
    pageStack.push({ route, webviewId, query });
    navigation.push({ type: "navigateTo", route, url, query, webviewId, ok: true });
    scheduleRoute(route, webviewId, query, "navigateTo");
    return { errMsg: "navigateTo:ok" };
  }

  function navigateBack(rawDelta: unknown): Record<string, unknown> {
    const delta = Math.max(
      1,
      Number.isFinite(Number(rawDelta)) ? Math.trunc(Number(rawDelta)) : 1,
    );
    if (pageStack.length <= 1) {
      navigation.push({ type: "navigateBack", delta, ok: false });
      return { errMsg: "navigateBack:fail cannot navigate back at first page." };
    }
    const targetIndex = Math.max(0, pageStack.length - 1 - delta);
    const target = pageStack[targetIndex]!;
    pageStack.length = targetIndex + 1;
    navigation.push({
      type: "navigateBack",
      route: target.route,
      query: target.query,
      delta,
      webviewId: target.webviewId,
      ok: true,
    });
    scheduleRoute(target.route, target.webviewId, target.query, "navigateBack");
    return { errMsg: "navigateBack:ok" };
  }

  function routeReplace(
    url: string,
    type: "redirectTo" | "reLaunch" | "switchTab",
  ): Record<string, unknown> {
    const { route, query } = parseRouteUrl(url);
    if (!routes.includes(route)) {
      navigation.push({ type, route, url, ok: false });
      return { errMsg: `${type}:fail page "${route}" is not found` };
    }
    const webviewId = nextWebviewId++;
    pageStack.length = 0;
    pageStack.push({ route, webviewId, query });
    navigation.push({ type, route, url, query, webviewId, ok: true });
    scheduleRoute(route, webviewId, query, type);
    return { errMsg: `${type}:ok` };
  }

  function trackRoute(payload: unknown): void {
    if (!payload || typeof payload !== "object") return;
    const entry = payload as Record<string, unknown>;
    const route = normalizeRoute(String(entry.path ?? ""));
    if (!route) return;
    const webviewId =
      typeof entry.webviewId === "number" && entry.webviewId >= 1
        ? entry.webviewId
        : firstWebviewId;
    nextWebviewId = Math.max(nextWebviewId, webviewId + 1);
    const query =
      entry.query && typeof entry.query === "object"
        ? (entry.query as Record<string, string>)
        : {};
    const openType =
      typeof entry.openType === "string" ? entry.openType : "appLaunch";

    if (openType === "navigateBack") {
      let index = -1;
      for (let i = pageStack.length - 1; i >= 0; i--) {
        if (pageStack[i]!.route === route) {
          index = i;
          break;
        }
      }
      if (index >= 0) {
        pageStack.length = index + 1;
        pageStack[index] = { route, webviewId, query };
      } else if (pageStack.length > 1) {
        pageStack.pop();
        pageStack[pageStack.length - 1] = { route, webviewId, query };
      } else {
        pageStack[0] = { route, webviewId, query };
      }
      return;
    }

    if (openType === "navigateTo") {
      if (!pageStack.some((page) => page.webviewId === webviewId)) {
        pageStack.push({ route, webviewId, query });
      }
      return;
    }

    pageStack.length = 0;
    pageStack.push({ route, webviewId, query });
  }

  const nativeCore: ServiceHost["nativeCore"] = {
    invokeHandler(api, args, callbackId) {
      if (api === "systemLog") {
        systemLogs.push("RAW " + JSON.stringify(args).slice(0, 500));
        const dataArray =
          args && typeof args === "object"
            ? ((args as { dataArray?: unknown }).dataArray as
                | unknown[]
                | undefined)
            : undefined;
        if (Array.isArray(dataArray)) {
          for (const item of dataArray) {
            const message =
              item && typeof item === "object"
                ? (item as { message?: unknown }).message
                : item;
            if (message) systemLogs.push(String(message).trim());
          }
        }
      }

      const result = dispatchApi(api, args);
      bridgeCalls.push({ api, args, callbackId, result });
      return result;
    },
    publishHandler(event, payload, webviewIds) {
      record("PUBLISH " + event + " ids=" + JSON.stringify(webviewIds));
      emitPublish({ event, payload, webviewIds });
    },
    setTimerHandler: noop,
    clearTimerHandler: noop,
  };

  const documentStub = {
    head: createElement(),
    body: createElement(),
    documentElement: createElement(),
    createElement,
    createElementNS: createElement,
    createTextNode: (text: string) => ({ nodeValue: text, textContent: text }),
    getElementById: () => null,
    getElementsByTagName: () => [],
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: noop,
    removeEventListener: noop,
    cookie: "",
    readyState: "complete",
    createEvent: () => ({ initEvent: noop }),
    execCommand: () => true,
    location: { href: "https://servicewechat.com/" },
  };

  const navigatorStub = {
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 " +
      "(KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.0",
    platform: "iPhone",
    language: "zh-CN",
    languages: ["zh-CN"],
    onLine: true,
    connection: { effectiveType: "4g" },
  };

  // Track every timer the base library schedules so `dispose()` can stop the
  // host process from being kept alive after a test or an unload.
  type TimerHandle =
    | ReturnType<typeof setTimeout>
    | ReturnType<typeof setInterval>
    | NodeJS.Immediate;
  const timers = new Set<TimerHandle>();
  let disposed = false;
  const NO_TIMER = 0 as unknown as TimerHandle;

  const clearTracked = (handle?: TimerHandle) => {
    if (handle === undefined || handle === NO_TIMER) return;
    timers.delete(handle);
    clearTimeout(handle as ReturnType<typeof setTimeout>);
    clearInterval(handle as ReturnType<typeof setInterval>);
    clearImmediate(handle as NodeJS.Immediate);
  };
  const sandboxSetTimeout = (
    callback: (...args: unknown[]) => void,
    delay?: number,
    ...args: unknown[]
  ) => {
    if (disposed) return NO_TIMER;
    const handle = setTimeout(() => {
      timers.delete(handle);
      if (!disposed) callback(...args);
    }, delay);
    timers.add(handle);
    return handle;
  };
  const sandboxSetInterval = (
    callback: (...args: unknown[]) => void,
    delay?: number,
    ...args: unknown[]
  ) => {
    if (disposed) return NO_TIMER;
    const handle = setInterval(() => {
      if (disposed) {
        clearTracked(handle);
        return;
      }
      callback(...args);
    }, delay);
    timers.add(handle);
    return handle;
  };
  const sandboxSetImmediate = (
    callback: (...args: unknown[]) => void,
    ...args: unknown[]
  ) => {
    if (disposed) return NO_TIMER;
    let handle: NodeJS.Immediate;
    handle = setImmediate(() => {
      timers.delete(handle);
      if (!disposed) callback(...args);
    });
    timers.add(handle);
    return handle;
  };

  const appJsonPath = path.join(appRoot, "app.json");
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, "utf8")) as {
    window?: Record<string, unknown>;
    tabBar?: Record<string, unknown>;
  };
  const windowConfig = appJson.window ?? {
    navigationBarTitleText: "Mini Program",
  };
  const pageConfig: Record<string, unknown> = {};
  for (const route of routes) {
    pageConfig[`${route}.html`] = { window: windowConfig };
  }

  const wxConfig: Record<string, unknown> = {
    isIsolateContext: false,
    platform,
    pages: routes,
    page: pageConfig,
    global: { window: windowConfig },
    tabBar: normalizeTabBar(appJson.tabBar),
    subPackages: [],
    plugins: {},
    accountInfo: { appId: "wx0000000000000000", envVersion: "develop" },
    appLaunchInfo: { path: entryRoute, scene: 1001, query: {} },
    entryPagePath: entryRoute,
    debug: true,
    clientDebug: true,
    wmpfDirectInvokeJs: true,
    version: 2,
    system: {
      model: "iPhone",
      pixelRatio: 3,
      windowWidth: 390,
      windowHeight: 844,
      platform,
    },
    envVersion: "develop",
    env: { USER_DATA_PATH: "wxfile://usr" },
    ...options.wxConfig,
  };

  const sandbox: Record<string, unknown> = {
    __wxConfig: wxConfig,
    console: {
      log: record,
      info: record,
      warn: record,
      error: record,
      debug: record,
      group: record,
      groupEnd: noop,
    },
    setTimeout: sandboxSetTimeout,
    clearTimeout: clearTracked,
    setInterval: sandboxSetInterval,
    clearInterval: clearTracked,
    setImmediate: sandboxSetImmediate,
    clearImmediate: clearTracked,
    queueMicrotask,
    Date,
    Math,
    JSON,
    Promise,
    // `Symbol` is deliberately absent too. A vm context already has one, and
    // core-js probes it with `Object(symbol) instanceof Symbol`: `Object`
    // belongs to the context, so the wrapper it returns is not an instance of
    // the *host* realm's `Symbol`. The probe fails, core-js installs its
    // polyfill, and its `Symbol.iterator` is a uid string symbol that no native
    // array carries. `Promise.all(nativeArray)` then threw
    // `TypeError: Target is not iterable` on every `emit`.
    Reflect,
    Proxy,
    // `ArrayBuffer`, the typed arrays and `DataView` are deliberately absent:
    // a vm context already has its own, and the base library's core-js bundle
    // patches them in place (`TypedArray.prototype.constructor`,
    // `BYTES_PER_ELEMENT`, the typed-array tag). Handing it the host realm's
    // constructors made those patches land on Node's own intrinsics, so the
    // second service host in one process threw
    // `TypeError: Cannot redefine property: constructor` while still booting
    // `WAService.js` — a real device always sees the context's own intrinsics.
    TextEncoder,
    TextDecoder,
    URL,
    URLSearchParams,
    atob: (value: string) => Buffer.from(value, "base64").toString("binary"),
    btoa: (value: string) => Buffer.from(value, "binary").toString("base64"),
    performance: { now: () => Number(process.hrtime.bigint()) / 1e6 },
    document: documentStub,
    navigator: navigatorStub,
    location: {
      href: "https://servicewechat.com/",
      protocol: "https:",
      host: "servicewechat.com",
    },
    localStorage: {
      getItem: (key: string) =>
        localStorageData.has(key) ? localStorageData.get(key)! : null,
      setItem: (key: string, value: string) =>
        localStorageData.set(key, String(value)),
      removeItem: (key: string) => localStorageData.delete(key),
      clear: () => localStorageData.clear(),
    },
    screen: {
      width: 390,
      height: 844,
      orientation: { type: "portrait-primary" },
      availWidth: 390,
      availHeight: 844,
    },
    devicePixelRatio: 3,
    innerWidth: 390,
    innerHeight: 844,
    addEventListener: noop,
    removeEventListener: noop,
    dispatchEvent: () => true,
    XMLHttpRequest: function XMLHttpRequest() {
      throw new Error("XMLHttpRequest unavailable in the service host");
    },
    WebSocket: function WebSocket() {
      throw new Error("WebSocket unavailable in the service host");
    },
    Image: function Image() {
      return createElement();
    },
    CustomEvent: function CustomEvent(
      type: string,
      init?: { detail?: unknown },
    ) {
      return { type, detail: init?.detail };
    },
    Event: function Event(type: string, init?: unknown) {
      return { type, ...(init as object) };
    },
    nativeCore,
    WeixinJSCore: nativeCore,
  };

  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  sandbox.parent = sandbox;
  sandbox.frames = sandbox;
  sandbox.globalThis = sandbox;

  const context = vm.createContext(sandbox);
  sandboxRef = sandbox;

  function boot(): void {
    let baseSource = fs.readFileSync(options.baseLibrary.service, "utf8");
    if (options.transformSource)
      baseSource = options.transformSource(baseSource);
    vm.runInContext(baseSource, context, {
      filename: "WAService.js",
      timeout: 30_000,
    });
    record(
      `BASE_OK typeof App=${typeof sandbox.App} typeof Page=${typeof sandbox.Page}`,
    );
    const source = options.appServiceFile
      ? fs.readFileSync(options.appServiceFile, "utf8")
      : buildAppServiceSource({
          appRoot,
          wxmlFile,
          routes,
          components,
        });
    vm.runInContext(source, context, {
      filename: "app-service.js",
      timeout: 30_000,
    });
    record("APPSERVICE_OK");
  }

  function evaluate(script: string, filename?: string): unknown {
    return vm.runInContext(script, context, {
      filename: filename ?? "evaluate.js",
      timeout: 30_000,
    });
  }

  function deliver(
    eventName: string,
    payload: unknown,
    webviewIds?: WebviewIds,
  ): boolean {
    if (eventName === "onAppRoute") trackRoute(payload);
    const bridge = sandbox.WeixinJSBridge as
      | {
          subscribeHandler?: (
            event: string,
            data: unknown,
            ids?: WebviewIds,
          ) => void;
        }
      | undefined;
    if (!bridge || typeof bridge.subscribeHandler !== "function") {
      record(`deliver failed: no bridge for ${eventName}`);
      return false;
    }
    try {
      bridge.subscribeHandler(eventName, payload, webviewIds);
      return true;
    } catch (error) {
      record(`deliver ${eventName} threw: ${String(error)}`);
      return false;
    }
  }

  function deliverViewPublish(
    eventName: string,
    payload: unknown,
    webviewIds?: WebviewIds,
  ): boolean {
    const name = /^custom_event_/.test(eventName)
      ? eventName
      : `custom_event_${eventName}`;
    return deliver(name, payload, webviewIds);
  }

  return {
    sandbox,
    logs,
    bridgeCalls,
    publishSink,
    navigation,
    appearance,
    overlays,
    nativeCore,
    boot,
    evaluate,
    getPageStack() {
      return pageStack.map((entry) => ({ ...entry, query: { ...entry.query } }));
    },
    deliver,
    deliverViewPublish,
    onPublish(callback) {
      publishListeners.push(callback);
    },
    onLog(callback) {
      logListeners.push(callback);
    },
    getLogs() {
      return logs.slice();
    },
    dispose() {
      disposed = true;
      for (const handle of timers) clearTracked(handle);
      timers.clear();
    },
  };
}
