import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import type { WechatBaseLibrary } from "./toolchain.js";
import { readAppRoutes } from "./compiler.js";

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
 * It does not fake Mini Program API success for the app; the framework's own
 * bootstrap probes are answered with benign values and the real base library
 * drives the app.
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
}

export interface ServiceHostOptions {
  baseLibrary: WechatBaseLibrary;
  /** Mini Program root (contains app.json, app.js, pages/...). */
  appRoot: string;
  /** Compiled combined WXML bundle. Defaults to `<appRoot>/app.wxml.js`. */
  wxmlFile?: string;
  /** Routes to register. Defaults to the pages declared in app.json. */
  routes?: string[];
  /** Route the service opens first. Defaults to the first route. */
  entryRoute?: string;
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
  readonly nativeCore: {
    invokeHandler(
      api: string,
      args: unknown,
      callbackId?: unknown,
      opts?: unknown,
    ): void;
    publishHandler(
      event: string,
      payload: unknown,
      webviewIds?: WebviewIds,
    ): void;
    setTimerHandler: () => void;
    clearTimerHandler: () => void;
  };
  boot(): void;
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

function wrapModule(name: string, code: string): string {
  return `define(${JSON.stringify(name)}, function(require, module, exports){ ${code}\n});`;
}

export function createServiceHost(options: ServiceHostOptions): ServiceHost {
  const appRoot = path.resolve(options.appRoot);
  const routes = options.routes ?? readAppRoutes(appRoot);
  if (routes.length === 0) throw new Error(`no pages declared for ${appRoot}`);
  const entryRoute = options.entryRoute ?? routes[0]!;
  const wxmlFile = options.wxmlFile ?? path.join(appRoot, "app.wxml.js");
  const platform = options.platform ?? "ios";

  const logs: string[] = [];
  const systemLogs: string[] = [];
  const publishSink: PublishEntry[] = [];
  const bridgeCalls: BridgeCall[] = [];
  const publishListeners: Array<(entry: PublishEntry) => void> = [];
  const logListeners: Array<(line: string) => void> = [];
  let sandboxRef: Record<string, unknown> | null = null;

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

  const nativeCore: ServiceHost["nativeCore"] = {
    invokeHandler(api, args, callbackId) {
      bridgeCalls.push({ api, args, callbackId });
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

      const result: Record<string, unknown> = { errMsg: `${api}:ok` };
      if (api === "getSystemInfo" || api === "getSystemInfoSync") {
        Object.assign(result, {
          model: "iPhone",
          pixelRatio: 3,
          windowWidth: 390,
          windowHeight: 844,
          screenWidth: 390,
          screenHeight: 844,
          language: "zh_CN",
          version: "8.0.0",
          system: "iOS 16.0",
          platform,
          SDKVersion: "2.25.3",
          fontSizeSetting: 16,
          statusBarHeight: 47,
          safeArea: { top: 47, bottom: 810 },
        });
      }
      if (api === "getNetworkType") {
        Object.assign(result, { networkType: "wifi" });
      }

      if (callbackId != null && sandboxRef) {
        const bridge = sandboxRef.WeixinJSBridge as
          | { invokeCallbackHandler?: (id: unknown, res: unknown) => void }
          | undefined;
        if (bridge && typeof bridge.invokeCallbackHandler === "function") {
          setImmediate(() => {
            try {
              bridge.invokeCallbackHandler!(callbackId, result);
            } catch (error) {
              record(
                `invokeCallbackHandler failed for ${api}: ${String(error)}`,
              );
            }
          });
        }
      }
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

  const storage = new Map<string, string>();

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
    tabBar: null,
    subPackages: [],
    plugins: {},
    accountInfo: { appId: "wx0000000000000000", envVersion: "develop" },
    appLaunchInfo: { path: entryRoute, scene: 1001, query: {} },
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
    Symbol,
    Reflect,
    Proxy,
    ArrayBuffer,
    Uint8Array,
    Int8Array,
    Uint16Array,
    Int16Array,
    Uint32Array,
    Int32Array,
    Float32Array,
    Float64Array,
    DataView,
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
      getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
      setItem: (key: string, value: string) => storage.set(key, String(value)),
      removeItem: (key: string) => storage.delete(key),
      clear: () => storage.clear(),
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

  function buildAppServiceSource(): string {
    const wxmlSource = fs.readFileSync(wxmlFile, "utf8");
    const appSource = fs.readFileSync(path.join(appRoot, "app.js"), "utf8");

    const parts: string[] = [
      "var __wxAppData = __wxAppData || {};",
      "var __wxRoute = __wxRoute || '';",
      "var __wxRouteBegin = __wxRouteBegin || '';",
      "var __wxAppCode__ = __wxAppCode__ || {};",
      "var global = global || {};",
      "var __WXML_GLOBAL__ = __WXML_GLOBAL__ || {};",
      "var __wxAppCurrentFile__ = __wxAppCurrentFile__ || '';",
      wxmlSource,
      wrapModule("app.js", appSource),
    ];

    for (const route of routes) {
      const pageJs = path.join(appRoot, `${route}.js`);
      if (fs.existsSync(pageJs)) {
        parts.push(wrapModule(`${route}.js`, fs.readFileSync(pageJs, "utf8")));
      }
    }

    parts.push('require("app.js");');

    for (const route of routes) {
      const jsonPath = path.join(appRoot, `${route}.json`);
      const json = fs.existsSync(jsonPath)
        ? (JSON.parse(fs.readFileSync(jsonPath, "utf8")) as Record<
            string,
            unknown
          >)
        : { usingComponents: {} };
      parts.push(
        `__wxAppCode__[${JSON.stringify(`${route}.json`)}] = ${JSON.stringify(json)};`,
      );
    }

    for (const route of routes) {
      parts.push(
        `__wxAppCode__[${JSON.stringify(`${route}.wxml`)}] = $gwx(${JSON.stringify(`./${route}.wxml`)});`,
      );
    }

    parts.push(`__wxRoute = ${JSON.stringify(entryRoute)};`);
    parts.push("__wxRouteBegin = true;");
    parts.push(`__wxAppCurrentFile__ = ${JSON.stringify(`${entryRoute}.js`)};`);
    parts.push(`require(${JSON.stringify(`${entryRoute}.js`)});`);

    return parts.join("\n");
  }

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
    vm.runInContext(buildAppServiceSource(), context, {
      filename: "app-service.js",
      timeout: 30_000,
    });
    record("APPSERVICE_OK");
  }

  function deliver(
    eventName: string,
    payload: unknown,
    webviewIds?: WebviewIds,
  ): boolean {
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
    nativeCore,
    boot,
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
