/**
 * The on-device Service Runtime host.
 *
 * It is the JavaScript half of ADR 039: the SDK, the module loader, the WXML
 * renderer and the render diff run inside the isolated engine, and a single
 * JSON command surface (`__qchatDeviceHost.command`) lets the Dart host drive
 * them without ever exposing a host object to a Mini App module.
 *
 * Each command returns the same envelope:
 *
 *   { ok, messages, nextTimer, error? }
 *
 * - `messages` are `view.render` / `view.theme` / `view.destroy` events for the
 *   WebView, `host.request` calls the Dart host must answer, `storage.write`
 *   write-behind operations and bounded console lines.
 * - `nextTimer` is how long the Dart side waits before sending the `timers`
 *   command. QuickJS has no timer queue; the host owns the clock.
 *
 * The rendering logic mirrors the Node harness (`createSampleHost`), which is
 * the tested reference for launch, render, patch and event routing. The
 * difference is the engine: this host runs inside it, so nothing is awaited and
 * a thrown script is an error envelope, not a process crash.
 */

import {
  ERROR_CODES,
  NAVIGATOR_EVENT_HANDLER,
  PAGE_META_EVENT_HANDLER,
  TAB_BAR_EVENT_HANDLER,
  VIEW_COMMAND_EVENT,
  VIEW_COMMAND_REPLY_HANDLER,
  VIEW_CHROME_EVENT,
  VIEW_DESTROY_EVENT,
  VIEW_RENDER_EVENT,
  VIEW_THEME_EVENT,
  bridgeMethodAllowlist,
  diffRenderTree,
  isPageViewLifecycle,
  isResolvedTheme,
  miniAppError,
  resolveTheme,
  utf8Length,
  validateNavigatorRequest,
  validatePageMeta,
  validateRenderNode,
  validateViewCommand,
  validateViewCommandReply,
  type MiniAppError,
  type ErrorCode,
  type NavigatorRequest,
  type PageMeta,
  type RenderNode,
  type RenderPayload,
  type ResolvedTheme,
  type ViewChrome,
  type ViewBackground,
  type ViewCommand,
  type ViewCommandReply,
  type ViewEvent,
  type ViewEventTarget,
  type ViewTabBar,
  type ViewTabBarItem,
  type ViewTouch,
} from "@qchat/miniapp-contracts";
import { formatDiagnostic } from "@qchat/miniapp-compiler/diagnostics";
import { renderWxml, type ComponentRenderRequest } from "@qchat/miniapp-compiler/wxml-compiler";
import {
  ROUTE_OPEN_TYPES,
  createSdkRuntime,
  resolveBeforeAppRoute,
  routeEventRoute,
  type RouteEventContext,
  type SdkBridgeRequest,
  type SdkMessage,
  type SdkRuntime,
  type SyncApiResult,
  type TaskEventName,
} from "@qchat/miniapp-service-runtime/sdk-runtime";
import type { EngineEvaluation } from "@qchat/miniapp-service-runtime/engine";
import { invokeWxsEvent, wxsEventDetail } from "@qchat/miniapp-service-runtime/wxs-event";
import { createWxsRuntime, type WxsRuntime } from "@qchat/miniapp-view-runtime";
import { createDeviceEngine } from "./engine.js";
import { loadDevicePackage, type DevicePackage, type DevicePage } from "./package.js";
import {
  installTimers,
  nextTimerDue,
  resetTimers,
  runDueTimers,
} from "./timers.js";

/** One back attempt: the real result, or the reason it did not happen. */
type BackStep = { ok: true } | { ok: false; error: { code: ErrorCode; message: string } };

export interface DeviceHostConfig {
  appId: string;
  appVersion: string;
  runtimeVersion: string;
  baseLibraryVersion: string;
  sessionId: string;
  route: string;
  pageId: string;
  query?: Record<string, string>;
  theme: ResolvedTheme;
  files: Record<string, string>;
  storage?: Record<string, unknown>;
  systemInfo?: Record<string, unknown>;
  /** Device switches measured by the Dart host. */
  systemSetting?: Record<string, unknown>;
  /** Battery state measured by the Dart host. */
  batteryInfo?: Record<string, unknown>;
  /**
   * The state a previous exit saved for `route`, restored as `this.exitState`
   * on the first page of this launch.
   */
  exitState?: { route: string; data: unknown };
}

export interface DeviceRequestMessage {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

export interface DeviceStorageMessage {
  op: "set" | "remove" | "clear";
  key?: string;
  value?: unknown;
}

/** The value `onSaveExitState` returned for the page that was open. */
export interface DeviceExitStateMessage {
  route: string;
  /** `null` when the page has no callback or saved nothing. */
  state: { data: unknown; expireTimeStamp: number } | null;
}

export type DeviceMessage =
  | { kind: typeof VIEW_RENDER_EVENT; payload: RenderPayload }
  | { kind: typeof VIEW_THEME_EVENT; payload: { theme: ResolvedTheme } }
  | { kind: typeof VIEW_CHROME_EVENT; payload: ViewChrome }
  | { kind: typeof VIEW_COMMAND_EVENT; payload: ViewCommand }
  | { kind: typeof VIEW_DESTROY_EVENT; payload: Record<string, never> }
  | { kind: "host.request"; payload: DeviceRequestMessage }
  | { kind: "host.pageMeta"; payload: { pageId: string; meta: PageMeta | null } }
  | { kind: "host.exitState"; payload: DeviceExitStateMessage }
  | { kind: "storage.write"; payload: DeviceStorageMessage }
  | { kind: "console"; payload: { level: "log" | "warn" | "error"; message: string } }
  | {
      kind: "realtimeLog";
      payload: {
        level: "info" | "warn" | "error";
        message: string;
        tag: string | null;
        page: string | null;
        filterMsg: string[];
      };
    };

export interface DeviceEnvelope {
  ok: boolean;
  messages: DeviceMessage[];
  /** Milliseconds until the next timer, or `null` when none is pending. */
  nextTimer: number | null;
  error?: MiniAppError;
}

export interface DeviceHost {
  readonly appId: string;
  readonly version: string;
  readonly sessionId: string;
  /** Handle one command. Never throws: a failure is an error envelope. */
  command(name: string, payload?: unknown): DeviceEnvelope;
}

export class DeviceHostError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DeviceHostError";
  }
}

const MESSAGE_KINDS = new Set<string>([
  "page.open",
  "page.setData",
  "page.close",
  "page.show",
  "bridge.request",
  "component.setData",
  "component.event",
]);

const PAGE_ID = /^p[0-9]{1,6}$/;
const CALL_ID = /^s[0-9]{1,9}$/;
const MAX_MESSAGES = 256;

interface OpenPage {
  page: DevicePage;
  data: Record<string, unknown>;
}

/** The navigation-bar state `wx.setNavigationBar*` changed for one page. */
interface NavigationState {
  title?: string;
  backgroundColor?: string;
  frontColor?: string;
  loading: boolean;
}

/** The page-background state `wx.setBackground*` changed for one page. */
interface BackgroundState {
  color?: string;
  top?: string | null;
  bottom?: string | null;
  textStyle?: "dark" | "light";
}

/** One tab item's mutable state, changed by the `wx.*TabBar*` APIs. */
interface TabBarItemState {
  text?: string;
  iconPath?: string;
  selectedIconPath?: string;
  badge: string | null;
  redDot: boolean;
}

/** App-level tab bar state; unlike navigation it is not per page. */
interface TabBarState {
  visible: boolean;
  color?: string;
  selectedColor?: string;
  backgroundColor?: string;
  borderStyle?: "black" | "white";
  position?: "bottom" | "top";
  items: Map<number, TabBarItemState>;
}

interface TabBarConfigItem {
  route: string;
  text: string;
  iconPath: string;
  selectedIconPath: string;
}

interface TabBarConfig {
  items: TabBarConfigItem[];
  color: string;
  selectedColor: string;
  backgroundColor: string;
  borderStyle: "black" | "white";
  position: "bottom" | "top";
}

const DEFAULT_TAB_COLOR = "#7a7e83";
const DEFAULT_TAB_SELECTED_COLOR = "#3cc51f";
const DEFAULT_TAB_BACKGROUND = "#ffffff";
const DEFAULT_BACKGROUND = "#ffffff";
const TAB_ASSET_PATH = /^[A-Za-z0-9_][A-Za-z0-9_./~-]*$/;

function tabAssetPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return "";
  if (value.includes("..") || /[\u0000-\u001f\u007f]/.test(value)) return "";
  return TAB_ASSET_PATH.test(value) ? value : "";
}

interface ComponentInstance {
  pageId: string;
  events: Record<string, { handler: string; catch?: boolean }>;
  /** The caller tag's dataset; the page handler sees it as currentTarget.dataset. */
  dataset: Record<string, string>;
  id: string;
  tag: string;
}

interface PendingComponentEvent {
  key: string;
  name: string;
  detail: Record<string, unknown>;
}

function ensure(step: EngineEvaluation, what: string): void {
  if (step.ok) return;
  const error = step.error;
  throw new DeviceHostError(
    error?.code ?? "RUNTIME_SCRIPT_ERROR",
    `${what}: ${error?.message ?? "unknown engine error"}`,
  );
}

function clone<T>(value: T): T {
  // QuickJS has no structuredClone; the engine's own JSON round trip is fine for
  // page data, which the SDK already clones the same way.
  return JSON.parse(JSON.stringify(value)) as T;
}

function asObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", `${what} must be an object.`);
  }
  return value as Record<string, unknown>;
}

/** Dataset strings as the compiler produces them: every value is a string. */
function stringDataset(value: unknown, what: string): Record<string, string> {
  const source = value === undefined || value === null ? {} : asObject(value, what);
  const dataset: Record<string, string> = {};
  for (const [key, entry] of Object.entries(source)) {
    if (typeof entry === "string") dataset[key] = entry;
    else if (typeof entry === "number" || typeof entry === "boolean") dataset[key] = String(entry);
  }
  return dataset;
}

function eventTarget(value: unknown, fallback: Record<string, string>, what: string): ViewEventTarget {
  const source = value === undefined || value === null ? {} : asObject(value, what);
  const id = typeof source.id === "string" ? source.id : "";
  const tagName = typeof source.tagName === "string" ? source.tagName : undefined;
  const offsetLeft = typeof source.offsetLeft === "number" ? source.offsetLeft : undefined;
  const offsetTop = typeof source.offsetTop === "number" ? source.offsetTop : undefined;
  return {
    id,
    dataset: source.dataset === undefined ? fallback : stringDataset(source.dataset, `${what} dataset`),
    ...(tagName ? { tagName } : {}),
    ...(typeof offsetLeft === "number" ? { offsetLeft } : {}),
    ...(typeof offsetTop === "number" ? { offsetTop } : {}),
  };
}

function viewTouches(value: unknown, what: string): ViewTouch[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", `${what} must be an array.`);
  return value.map((entry, index) => {
    const touch = asObject(entry, what);
    return {
      identifier: typeof touch.identifier === "number" ? touch.identifier : index,
      pageX: typeof touch.pageX === "number" ? touch.pageX : 0,
      pageY: typeof touch.pageY === "number" ? touch.pageY : 0,
      clientX: typeof touch.clientX === "number" ? touch.clientX : 0,
      clientY: typeof touch.clientY === "number" ? touch.clientY : 0,
      ...(typeof touch.force === "number" ? { force: touch.force } : {}),
    };
  });
}

function stringField(value: unknown, what: string, fallback?: string): string {
  if (typeof value === "string") return value;
  if (fallback !== undefined) return fallback;
  throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", `${what} must be a string.`);
}

function errorOf(cause: unknown): MiniAppError {
  if (cause instanceof DeviceHostError) return miniAppError(cause.code, cause.message);
  if (cause instanceof Error) {
    return miniAppError("RUNTIME_SCRIPT_ERROR", cause.message.slice(0, 2048));
  }
  return miniAppError("RUNTIME_SCRIPT_ERROR", String(cause).slice(0, 2048));
}

/** Split `pages/index/index?tab=home` into a route and its query. */
export function splitUrl(url: string): { route: string; query: Record<string, string> } {
  const index = url.indexOf("?");
  const path = index === -1 ? url : url.slice(0, index);
  // WeChat URLs may start with `/`; the package declares routes without it.
  const route = path.startsWith("/") ? path.slice(1) : path;
  const query: Record<string, string> = {};
  if (index === -1) return { route, query };
  for (const part of url.slice(index + 1).split("&")) {
    if (part.length === 0) continue;
    const equals = part.indexOf("=");
    try {
      const key = decodeURIComponent(equals === -1 ? part : part.slice(0, equals));
      const value = equals === -1 ? "" : decodeURIComponent(part.slice(equals + 1));
      if (key.length > 0 && key.length <= 128) query[key] = value.slice(0, 1024);
    } catch {
      // A malformed escape sequence is dropped, never partly decoded.
    }
  }
  return { route, query };
}

export function createDeviceHost(config: DeviceHostConfig): DeviceHost {
  const query = config.query ?? {};
  const storage: Record<string, unknown> = { ...(config.storage ?? {}) };
  const systemInfo = config.systemInfo ?? {};

  const pkg: DevicePackage = (() => {
    try {
      return loadDevicePackage(config.files);
    } catch (cause) {
      throw new DeviceHostError(
        "RUNTIME_CRASH",
        cause instanceof Error ? cause.message.slice(0, 2048) : String(cause).slice(0, 2048),
      );
    }
  })();
  if (!pkg.pages.has(config.route)) {
    throw new DeviceHostError("NAVIGATION_INVALID_ROUTE", `${config.route} is not declared by the package.`);
  }
  if (!PAGE_ID.test(config.pageId)) {
    throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", `Invalid page id ${config.pageId}.`);
  }

  const outbox: DeviceMessage[] = [];
  const openPages = new Map<string, OpenPage>();
  const componentInstances = new Map<string, ComponentInstance>();
  const loadedModules = new Set<string>();
  const pendingComponentEvents: PendingComponentEvent[] = [];
  const wxsRuntimes = new WeakMap<object, WxsRuntime>();
  let currentPageId: string | null = null;
  let tree: RenderNode | null = null;
  let sequence = 0;
  /** The stylesheet the view currently holds, so it is sent once per page. */
  let lastCss: string | null = null;
  // The Dart host opens the first page itself, so the allocator continues from
  // that id instead of handing out `p1` a second time.
  let pageSequence = Number(config.pageId.slice(1)) || 0;
  let hostTheme: ResolvedTheme = isResolvedTheme(config.theme) ? config.theme : "light";
  let rendering = false;
  let pendingRerender = false;
  let booted = false;
  let closed = false;
  /** Commands waiting for the WebView to answer, keyed by `commandId`. */
  const pendingCommands = new Map<string, { requestId: string; method: string }>();
  /**
   * Commands whose reply runs host logic instead of settling one page call.
   * `wx.enableAlertBeforeUnload` needs this: the answer decides whether the
   * back that asked for it happens at all.
   */
  const pendingViewActions = new Map<string, (reply: ViewCommandReply) => void>();
  /** The confirm-before-leaving message each open page set, keyed by page. */
  const unloadAlertByPage = new Map<string, string>();
  /** Pages where `wx.hideHomeButton` turned the return-home affordance off. */
  const homeHiddenByPage = new Set<string>();
  /** The confirm command that is still on screen, if any. */
  let pendingUnloadAsk: string | null = null;
  /**
   * The DOM event type whose handler is running. WeChat only allows
   * `wx.exitMiniProgram` from a click, so the host checks this rather than
   * accepting a close from onLoad or a timer.
   */
  let activeEventType: string | null = null;
  let commandSeq = 0;
  /** Metadata the active `<page-meta>` reported, per open page. */
  const pageMetaByPage = new Map<string, PageMeta>();
  /** Navigation-bar values `wx.*` set, per open page; they win over config. */
  const navigationByPage = new Map<string, NavigationState>();
  /** Page-background values `wx.*` set, per open page; they win over config. */
  const backgroundByPage = new Map<string, BackgroundState>();
  /** App-level tab bar state (visibility, style, badges); not per page. */
  const tabBarState: TabBarState = { visible: true, items: new Map() };
  /** Pages below the current one; a back affordance exists when this is > 1. */
  let pageDepth = 0;
  /** Monotonic route event id; the engine and the host share it verbatim. */
  let routeEventSeq = 0;

  function nextRouteEventId(): string {
    routeEventSeq += 1;
    return `r${routeEventSeq}`;
  }

  /** Fire `wx.onBeforeAppRoute`; the engine returns the effective target. */
  function beforeAppRoute(
    route: string,
    query: Record<string, string>,
    openType: string,
  ): RouteEventContext {
    return resolveBeforeAppRoute(sdk, route, query, openType, nextRouteEventId());
  }

  function push(message: DeviceMessage): void {
    if (outbox.length >= MAX_MESSAGES) return;
    outbox.push(message);
  }

  const engine = createDeviceEngine({
    onConsole(level, args) {
      push({ kind: "console", payload: { level, message: args.join(" ").slice(0, 1000) } });
    },
  });

  installTimers(globalThis, {
    onError(cause) {
      push({ kind: "console", payload: { level: "error", message: `timer: ${errorOf(cause).message.slice(0, 500)}` } });
    },
  });

  const tabPages = readTabPages(pkg);

  const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

  function readHexColor(value: unknown): string | null {
    if (typeof value !== "string") return null;
    if (/^#[0-9a-fA-F]{3}$/.test(value)) {
      return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`.toLowerCase();
    }
    return HEX_COLOR.test(value) ? value.toLowerCase() : null;
  }

  function navigationTextColor(value: unknown): string {
    return value === "white" ? "#ffffff" : "#000000";
  }

  function navigationState(pageId: string): NavigationState {
    let state = navigationByPage.get(pageId);
    if (!state) {
      state = { loading: false };
      navigationByPage.set(pageId, state);
    }
    return state;
  }

  function backgroundState(pageId: string): BackgroundState {
    let state = backgroundByPage.get(pageId);
    if (!state) {
      state = {};
      backgroundByPage.set(pageId, state);
    }
    return state;
  }

  /**
   * The page background behind the tree. `wx.setBackground*` wins on this page;
   * otherwise the `<page-meta>`, page config and app `window` supply it.
   */
  function backgroundFor(pageId: string | null): ViewBackground | null {
    if (pageId === null) return null;
    const record = openPages.get(pageId);
    if (!record) return null;
    const page = record.page.config;
    const appWindow = isRecord(pkg.app.window) ? pkg.app.window : {};
    const meta = pageMetaByPage.get(pageId) ?? null;
    const state = backgroundByPage.get(pageId);
    const color =
      state?.color ??
      readHexColor(meta?.backgroundColor ?? page.backgroundColor ?? appWindow.backgroundColor) ??
      DEFAULT_BACKGROUND;
    const textStyle =
      state?.textStyle ??
      ((meta?.backgroundTextStyle ?? page.backgroundTextStyle ?? appWindow.backgroundTextStyle) === "light"
        ? "light"
        : "dark");
    return {
      color,
      top: state?.top ?? null,
      bottom: state?.bottom ?? null,
      textStyle,
    };
  }

  /**
   * The pull-down gesture state for one page. `enablePullDownRefresh` is the
   * page config switch; the indicator sits on the page background, so it
   * inherits that background's colour and text style.
   */
  function pullDownFor(pageId: string | null): ViewChrome["pullDown"] {
    const record = pageId === null ? undefined : openPages.get(pageId);
    if (!record) return null;
    const background = backgroundFor(pageId);
    return {
      enabled: record.page.config.enablePullDownRefresh === true,
      backgroundColor: background?.color ?? DEFAULT_BACKGROUND,
      textStyle: background?.textStyle ?? "dark",
    };
  }

  /**
   * The app-level tab bar config. A `custom: true` tab bar is drawn by the app's
   * own component, so this host draws nothing and the control APIs report that
   * there is no host tab bar.
   */
  function readTabBarConfig(): TabBarConfig | null {
    const raw = pkg.app.tabBar;
    if (!isRecord(raw) || raw.custom === true) return null;
    const list = Array.isArray(raw.list) ? raw.list : [];
    const items: TabBarConfigItem[] = [];
    for (const entry of list.slice(0, 16)) {
      if (!isRecord(entry)) continue;
      const route = typeof entry.pagePath === "string" ? entry.pagePath.replace(/^\/+/, "") : "";
      if (!route || route.includes("..") || !pkg.pages.has(route)) continue;
      items.push({
        route,
        text: typeof entry.text === "string" ? entry.text.slice(0, 128) : "",
        iconPath: tabAssetPath(entry.iconPath),
        selectedIconPath: tabAssetPath(entry.selectedIconPath),
      });
    }
    if (items.length === 0) return null;
    return {
      items,
      color: readHexColor(raw.color) ?? DEFAULT_TAB_COLOR,
      selectedColor: readHexColor(raw.selectedColor) ?? DEFAULT_TAB_SELECTED_COLOR,
      backgroundColor: readHexColor(raw.backgroundColor) ?? DEFAULT_TAB_BACKGROUND,
      borderStyle: raw.borderStyle === "white" ? "white" : "black",
      position: raw.position === "top" ? "top" : "bottom",
    };
  }

  /** The tab bar for one page, or `null` when the page is not a tab page. */
  function tabBarFor(pageId: string | null): ViewTabBar | null {
    if (pageId === null) return null;
    const record = openPages.get(pageId);
    if (!record) return null;
    const config = readTabBarConfig();
    if (!config) return null;
    const selected = config.items.findIndex((item) => item.route === record.page.route);
    if (selected === -1) return null;
    const items: ViewTabBarItem[] = config.items.map((item, index) => {
      const override = tabBarState.items.get(index);
      const redDot = override?.redDot ?? false;
      return {
        pagePath: item.route,
        text: (override?.text ?? item.text).slice(0, 128),
        iconPath: override?.iconPath ?? item.iconPath,
        selectedIconPath: override?.selectedIconPath ?? item.selectedIconPath,
        badge: redDot ? null : (override?.badge ?? null),
        redDot,
      };
    });
    return {
      visible: tabBarState.visible,
      selected,
      color: tabBarState.color ?? config.color,
      selectedColor: tabBarState.selectedColor ?? config.selectedColor,
      backgroundColor: tabBarState.backgroundColor ?? config.backgroundColor,
      borderStyle: tabBarState.borderStyle ?? config.borderStyle,
      position: tabBarState.position ?? config.position,
      items,
    };
  }

  /**
   * The chrome the WebView should draw for one page. The app `window` block is
   * the default, the page config overrides it, `<page-meta>` overrides both and
   * `wx.setNavigationBar*` (the last writer) wins on top.
   */
  function chromeFor(pageId: string | null): ViewChrome {
    const tabBar = tabBarFor(pageId);
    const background = backgroundFor(pageId);
    const pullDown = pullDownFor(pageId);
    if (pageId === null) return { navigation: null, tabBar, background, pullDown };
    const record = openPages.get(pageId);
    if (!record) return { navigation: null, tabBar, background, pullDown };
    const page = record.page.config;
    const appWindow = isRecord(pkg.app.window) ? pkg.app.window : {};
    const meta = pageMetaByPage.get(pageId) ?? null;
    const style = meta?.navigationStyle ?? page.navigationStyle ?? appWindow.navigationStyle;
    if (style === "custom") return { navigation: null, tabBar, background, pullDown };
    // WeChat's "return home" affordance belongs to any page that is not the
    // Mini Program's entry page, until `wx.hideHomeButton` hides it there.
    const entryRoute = pkg.app.pages[0] ?? "";
    const home = entryRoute !== "" && record.page.route !== entryRoute && !homeHiddenByPage.has(pageId);
    const state = navigationState(pageId);
    const configTitle =
      typeof page.navigationBarTitleText === "string"
        ? page.navigationBarTitleText
        : typeof appWindow.navigationBarTitleText === "string"
          ? appWindow.navigationBarTitleText
          : "";
    const title =
      state.title ??
      (meta?.navigationBarTitleText !== undefined ? meta.navigationBarTitleText : configTitle);
    const navBackground =
      state.backgroundColor ??
      readHexColor(
        meta?.navigationBarBackgroundColor ??
          page.navigationBarBackgroundColor ??
          appWindow.navigationBarBackgroundColor,
      ) ??
      "#ffffff";
    const frontColor =
      state.frontColor ??
      navigationTextColor(
        meta?.navigationBarTextStyle ?? page.navigationBarTextStyle ?? appWindow.navigationBarTextStyle,
      );
    return {
      navigation: {
        visible: true,
        title: title.slice(0, 256),
        backgroundColor: navBackground,
        frontColor,
        loading: state.loading,
        back: pageDepth > 1,
        home,
        homeRoute: home ? entryRoute : "",
      },
      tabBar,
      background,
      pullDown,
    };
  }

  function pushChrome(): void {
    push({ kind: VIEW_CHROME_EVENT, payload: chromeFor(currentPageId) });
  }

  function wxsFor(page: DevicePage): WxsRuntime | null {
    if (!page.wxml.wxs) return null;
    let runtime = wxsRuntimes.get(page.wxml as unknown as object);
    if (!runtime) {
      runtime = createWxsRuntime(page.wxml.wxs);
      wxsRuntimes.set(page.wxml as unknown as object, runtime);
    }
    return runtime;
  }

  function pageTheme(page: DevicePage): ResolvedTheme {
    const override = page.config.qxColorScheme;
    const pageScheme =
      override === "light" || override === "dark" || override === "auto" ? override : pkg.app.qxColorScheme;
    return resolveTheme({ app: pkg.app.qxColorScheme, page: pageScheme }, hostTheme);
  }

  function currentTheme(): ResolvedTheme {
    const record = currentPageId === null ? undefined : openPages.get(currentPageId);
    return record ? pageTheme(record.page) : resolveTheme({ app: pkg.app.qxColorScheme }, hostTheme);
  }

  function renderPageTree(pageId: string, record: OpenPage): RenderNode {
    const seen = new Set<string>();
    const result = renderWxml(record.page.wxml, record.data, {
      componentData(request: ComponentRenderRequest): Record<string, unknown> | null {
        const key = `${pageId}:${request.instanceKey}`;
        seen.add(key);
        componentInstances.set(key, {
          pageId,
          events: request.events,
          dataset: request.dataset ?? {},
          id: request.id ?? "",
          tag: request.tag,
        });
        if (!loadedModules.has(request.path)) {
          ensure(sdk.loadPage(request.path), `load component ${request.path}`);
          loadedModules.add(request.path);
        }
        const mounted = sdk.componentMount({
          key,
          path: request.path,
          props: request.props,
          ...(typeof request.id === "string" ? { id: request.id } : {}),
          ...(typeof request.className === "string" ? { className: request.className } : {}),
        });
        ensure(mounted, `mount component ${request.path}`);
        const value = mounted.value as { ok?: boolean; data?: unknown; message?: string } | undefined;
        if (!value || value.ok !== true || typeof value.data !== "object" || value.data === null) {
          throw new DeviceHostError("RUNTIME_SCRIPT_ERROR", `component ${request.path}: ${value?.message ?? "no instance data"}`);
        }
        return value.data as Record<string, unknown>;
      },
      componentHandler(request: { path: string; instanceKey: string; handler: string }): string {
        return `component:${pageId}:${request.instanceKey}:${request.handler}`;
      },
      ...(wxsFor(record.page) ? { wxs: wxsFor(record.page)! } : {}),
    });
    if (!result.ok) {
      const first = result.diagnostics[0];
      throw new DeviceHostError("RUNTIME_SCRIPT_ERROR", `render: ${first ? formatDiagnostic(first) : "invalid render tree"}`);
    }
    if (!validateRenderNode(result.value)) {
      throw new DeviceHostError("RUNTIME_SCRIPT_ERROR", "render: the compiler produced an invalid tree");
    }
    for (const [key, entry] of componentInstances) {
      if (entry.pageId === pageId && !seen.has(key)) {
        sdk.componentUnmount(key);
        componentInstances.delete(key);
      }
    }
    return result.value;
  }

  function renderFull(pageId: string): void {
    const record = openPages.get(pageId);
    if (!record) throw new DeviceHostError("RUNTIME_SCRIPT_ERROR", `render for an unopened page ${pageId}`);
    if (currentPageId !== pageId) {
      // A page transition starts with no page metadata; the new page's own
      // <page-meta> reports after it connects. This keeps the previous page's
      // background and navigation-bar values from leaking into the new one.
      push({ kind: "host.pageMeta", payload: { pageId, meta: null } });
    }
    rendering = true;
    try {
      const next = renderPageTree(pageId, record);
      currentPageId = pageId;
      tree = next;
      sequence += 1;
      // The WebView draws every page of the session, but the host only injects
      // the entry page's stylesheet before start. A tree for another page
      // carries that page's CSS so the view can swap it in the same frame.
      const css = record.page.css;
      const withCss = css !== lastCss;
      if (withCss) lastCss = css;
      push({
        kind: VIEW_RENDER_EVENT,
        payload: {
          pageId,
          seq: sequence,
          update: { kind: "tree", tree: next, theme: pageTheme(record.page) },
          ...(withCss ? { css } : {}),
        },
      });
      pushChrome();
    } finally {
      rendering = false;
      flushPending();
    }
  }

  function renderPatch(pageId: string): void {
    if (currentPageId !== pageId) return;
    if (tree === null) {
      renderFull(pageId);
      return;
    }
    const record = openPages.get(pageId);
    if (!record) return;
    rendering = true;
    try {
      const next = renderPageTree(pageId, record);
      const ops = diffRenderTree(tree, next);
      tree = next;
      if (ops.length > 0) {
        sequence += 1;
        push({
          kind: VIEW_RENDER_EVENT,
          payload: { pageId, seq: sequence, update: { kind: "ops", ops, theme: pageTheme(record.page) } },
        });
      }
    } finally {
      rendering = false;
      flushPending();
    }
  }

  function flushPending(): void {
    while (pendingComponentEvents.length > 0) {
      const entry = pendingComponentEvents.shift();
      if (entry) deliverComponentEvent(entry);
    }
    if (pendingRerender) {
      pendingRerender = false;
      if (currentPageId !== null) renderPatch(currentPageId);
    }
  }

  function deliverComponentEvent(entry: PendingComponentEvent): void {
    const record = componentInstances.get(entry.key);
    if (!record || record.pageId !== currentPageId) return;
    const binding = record.events[entry.name];
    if (!binding) return;
    const event: ViewEvent = {
      handler: binding.handler,
      type: entry.name,
      detail: entry.detail,
      dataset: record.dataset,
      target: { id: record.id, dataset: record.dataset, tagName: record.tag },
      currentTarget: { id: record.id, dataset: record.dataset, tagName: record.tag },
      catch: binding.catch ?? false,
      timeStamp: Date.now(),
    };
    ensure(sdk.deliver({ ...event }), `component event ${entry.name}`);
  }

  function onMessage(message: SdkMessage): void {
    if (message.kind === "page.open" || message.kind === "page.show") {
      const pageId = message.payload.pageId;
      const route = message.payload.route;
      if (typeof pageId !== "string" || typeof route !== "string") {
        throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", `${message.kind} without a page.`);
      }
      const page = pkg.pages.get(route);
      if (!page) throw new DeviceHostError("NAVIGATION_INVALID_ROUTE", `${message.kind} for an uncompiled route ${route}.`);
      openPages.set(pageId, { page, data: clone(asObject(message.payload.data, `${message.kind} data`)) });
      renderFull(pageId);
    } else if (message.kind === "page.setData") {
      const pageId = message.payload.pageId;
      if (typeof pageId !== "string") throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "page.setData without a page.");
      const existing = openPages.get(pageId);
      if (!existing) return;
      existing.data = clone(asObject(message.payload.data, "page.setData data"));
      renderPatch(pageId);
    } else if (message.kind === "page.close") {
      const pageId = message.payload.pageId;
      if (typeof pageId !== "string") throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "page.close without a page.");
      sdk.unmountPageComponents(pageId);
      for (const [key, entry] of componentInstances) {
        if (entry.pageId === pageId) componentInstances.delete(key);
      }
      pageMetaByPage.delete(pageId);
      navigationByPage.delete(pageId);
      backgroundByPage.delete(pageId);
      unloadAlertByPage.delete(pageId);
      homeHiddenByPage.delete(pageId);
      openPages.delete(pageId);
      if (currentPageId === pageId) {
        currentPageId = null;
        tree = null;
      }
    } else if (message.kind === "component.setData") {
      const key = message.payload.key;
      if (typeof key !== "string") throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "component.setData without a key.");
      if (rendering) pendingRerender = true;
      else if (currentPageId !== null) renderPatch(currentPageId);
    } else if (message.kind === "component.event") {
      const key = message.payload.key;
      const name = message.payload.name;
      if (typeof key !== "string" || typeof name !== "string") {
        throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "component.event is malformed.");
      }
      const entry: PendingComponentEvent = {
        key,
        name,
        detail: clone(asObject(message.payload.detail ?? {}, "component.event detail")),
      };
      if (rendering) pendingComponentEvents.push(entry);
      else deliverComponentEvent(entry);
    } else if (message.kind === "realtimeLog") {
      const level = message.payload.level;
      if (level !== "info" && level !== "warn" && level !== "error") {
        throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "realtimeLog has an unknown level.");
      }
      const text = message.payload.message;
      if (typeof text !== "string") {
        throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "realtimeLog without a message.");
      }
      const filterMsg: string[] = [];
      if (Array.isArray(message.payload.filterMsg)) {
        // One primary filter plus 32 extras on the manager and 32 more on a
        // tag, plus the tag's own filter: the SDK cannot send more than this.
        for (const filter of message.payload.filterMsg) {
          if (typeof filter === "string" && filterMsg.length < 66) filterMsg.push(filter);
        }
      }
      push({
        kind: "realtimeLog",
        payload: {
          level,
          message: text,
          tag: typeof message.payload.tag === "string" ? message.payload.tag : null,
          page: typeof message.payload.page === "string" ? message.payload.page : null,
          filterMsg,
        },
      });
    }
  }

  function respond(id: string, response: { ok: true; result?: unknown } | { ok: false; error: { code: string; message: string } }): void {
    ensure(sdk.respond(id, response), `respond ${id}`);
  }

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  /**
   * Map one `qchat.*` bridge request to a `view.command`, or `null` when the
   * method is not a view command. A malformed request answers immediately
   * instead of reaching the WebView.
   */
  function planViewCommand(
    method: string,
    params: Record<string, unknown>,
  ): { command: ViewCommand } | { error: { code: ErrorCode; message: string } } | null {
    const commandId = `c${commandSeq + 1}`;
    if (method === "qchat.page") {
      const command = params.command;
      if (typeof command !== "string" || command.length === 0 || command.length > 32) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "command must be a non-empty string." } };
      }
      const args = isRecord(params.params) ? params.params : {};
      return { command: { commandId, tag: "page", target: "", command, params: args } };
    }
    if (method === "qchat.query") {
      const selector = params.selector;
      if (typeof selector !== "string" || selector.length === 0 || selector.length > 512) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "selector must be a non-empty string." } };
      }
      const fields = isRecord(params.fields) ? params.fields : {};
      return { command: { commandId, tag: "query", target: "", command: "select", params: { selector, all: params.all === true, fields } } };
    }
    if (method === "qchat.text") {
      const target = params.target;
      if (typeof target !== "string" || target.length === 0 || target.length > 128) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "target must be a non-empty id." } };
      }
      const start = params.start;
      const end = params.end;
      if (!Number.isInteger(start) || !Number.isInteger(end) || (start as number) < 0 || (end as number) < (start as number)) {
        return {
          error: {
            code: "API_INVALID_ARGUMENT",
            message: "start and end must be integers with end >= start >= 0.",
          },
        };
      }
      return {
        command: {
          commandId,
          tag: "text",
          target,
          command: "getBoxesForRange",
          params: { start, end },
        },
      };
    }
    if (method === "qchat.canvas") {
      const target =
        typeof params.target === "string"
          ? params.target
          : typeof params.canvasId === "string"
            ? params.canvasId
            : "";
      if (target.length === 0) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "target or canvasId is required." } };
      }
      let frame: { offscreen?: boolean; width?: number; height?: number } = {};
      if (params.offscreen === true) {
        const width = params.width;
        const height = params.height;
        if (typeof width !== "number" || typeof height !== "number" ||
            !Number.isInteger(width) || !Number.isInteger(height) ||
            width <= 0 || height <= 0 || width > 16384 || height > 16384) {
          return {
            error: {
              code: "API_INVALID_ARGUMENT",
              message: "An offscreen canvas needs positive integer width and height.",
            },
          };
        }
        frame = { offscreen: true, width, height };
      } else if (params.offscreen !== undefined && params.offscreen !== false) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "offscreen must be a boolean." } };
      }
      if (params.export !== undefined) {
        if (!isRecord(params.export)) {
          return { error: { code: "API_INVALID_ARGUMENT", message: "export must be an object." } };
        }
        return { command: { commandId, tag: "canvas", target, command: "export", params: params.export, ...frame } };
      }
      if (params.read !== undefined) {
        if (!isRecord(params.read)) {
          return { error: { code: "API_INVALID_ARGUMENT", message: "read must be an object." } };
        }
        return { command: { commandId, tag: "canvas", target, command: "read", params: params.read, ...frame } };
      }
      if (params.image !== undefined) {
        if (!isRecord(params.image) || typeof params.image.src !== "string" || params.image.src.length === 0) {
          return { error: { code: "API_INVALID_ARGUMENT", message: "image.src must be a non-empty string." } };
        }
        return { command: { commandId, tag: "canvas", target, command: "image", params: { src: params.image.src }, ...frame } };
      }
      if (params.write !== undefined) {
        if (!isRecord(params.write)) {
          return { error: { code: "API_INVALID_ARGUMENT", message: "write must be an object." } };
        }
        return { command: { commandId, tag: "canvas", target, command: "write", params: params.write, ...frame } };
      }
      if (!Array.isArray(params.actions)) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "actions must be an array." } };
      }
      if (params.actions.length > 4096) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "too many canvas actions." } };
      }
      return { command: { commandId, tag: "canvas", target, command: "draw", params: { actions: params.actions }, ...frame } };
    }
    if (method === "qchat.camera") {
      const target = typeof params.cameraId === "string" ? params.cameraId : "";
      const quality = typeof params.quality === "string" ? params.quality : "normal";
      return { command: { commandId, tag: "camera", target, command: "takePhoto", params: { quality } } };
    }
    if (method === "qchat.map") {
      const target = params.mapId;
      const verb = params.command;
      if (typeof target !== "string" || target.length === 0 || target.length > 128) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "mapId is required." } };
      }
      if (typeof verb !== "string" || verb.length === 0 || verb.length > 32) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "command is required." } };
      }
      const args = isRecord(params.params) ? params.params : {};
      return { command: { commandId, tag: "map", target, command: verb, params: args } };
    }
    // The WebView owns the renderer, so the UserAgent can only come from it.
    if (method === "wx.getRendererUserAgent") {
      return { command: { commandId, tag: "system", target: "", command: "userAgent", params: {} } };
    }
    // The WebView is the only cryptographic random source. The reply carries
    // base64, so the request is capped to keep the encoded reply under the
    // 512 KiB view command limit.
    if (method === "qchat.cryptoRandom") {
      const length = params.length;
      if (!Number.isInteger(length) || (length as number) < 1 || (length as number) > 262_144) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "length must be an integer between 1 and 262144." } };
      }
      return {
        command: { commandId, tag: "system", target: "", command: "randomValues", params: { length } },
      };
    }
    if (method === "wx.preloadAssets") {
      const data = params.data;
      if (!Array.isArray(data) || data.length === 0 || data.length > 50) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "data must contain 1-50 assets." } };
      }
      const assets: Array<{ type: "font" | "image"; src: string }> = [];
      for (const item of data) {
        if (!isRecord(item)) {
          return { error: { code: "API_INVALID_ARGUMENT", message: "each asset must be an object." } };
        }
        const type = item.type;
        const src = item.src;
        if (type !== "font" && type !== "image") {
          return { error: { code: "API_INVALID_ARGUMENT", message: 'asset type must be "font" or "image".' } };
        }
        if (typeof src !== "string" || src.length === 0 || src.length > 65_536) {
          return { error: { code: "API_INVALID_ARGUMENT", message: "asset src must be a non-empty string of at most 65536 characters." } };
        }
        assets.push({ type, src });
      }
      if (utf8Length(JSON.stringify(assets)) > 400 * 1024) {
        return { error: { code: "API_INVALID_ARGUMENT", message: "preloadAssets data is larger than 400 KiB." } };
      }
      return {
        command: { commandId, tag: "system", target: "", command: "preloadAssets", params: { data: assets } },
      };
    }
    return null;
  }

  const OVERLAY_ICONS = new Set(["success", "error", "loading", "none"]);
  /** The FontFace descriptors a Mini App may forward to the WebView. */
  const FONT_DESC_KEYS = [
    "style",
    "weight",
    "stretch",
    "unicodeRange",
    "display",
    "featureSettings",
    "variationSettings",
  ] as const;

  /**
   * Push one `overlay` command. `track` registers the command so its reply
   * settles the page call; toast/loading answer immediately instead.
   */
  function pushOverlayCommand(
    command: string,
    params: Record<string, unknown>,
    track?: { requestId: string; method: string },
  ): void {
    commandSeq += 1;
    const commandId = `c${commandSeq}`;
    if (track) pendingCommands.set(commandId, track);
    push({
      kind: VIEW_COMMAND_EVENT,
      payload: { commandId, tag: "overlay", target: "", command, params },
    });
  }

  function overlayText(value: unknown, max: number, fallback: string): string | null {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || value.length > max) return null;
    return value;
  }

  /**
   * `wx.showToast`, `wx.hideToast`, `wx.showLoading`, `wx.hideLoading`,
   * `wx.showModal` and `wx.showActionSheet` are answered here: the WebView
   * draws them, like WeChat's own chrome. Toast/loading never wait for a
   * result; a modal or action sheet settles when the user answers it.
   */
  function overlayRequest(request: SdkBridgeRequest): boolean {
    const method = request.method;
    if (
      method !== "wx.showToast" &&
      method !== "wx.hideToast" &&
      method !== "wx.showLoading" &&
      method !== "wx.hideLoading" &&
      method !== "wx.showModal" &&
      method !== "wx.showActionSheet"
    ) {
      return false;
    }
    if (method === "wx.hideToast" || method === "wx.hideLoading") {
      pushOverlayCommand(method === "wx.hideToast" ? "hideToast" : "hideLoading", {});
      respond(request.id, { ok: true, result: null });
      return true;
    }
    if (method === "wx.showModal") {
      const title = overlayText(request.params.title, 64, "");
      const content = overlayText(request.params.content, 512, "");
      const confirmText = overlayText(request.params.confirmText, 8, "OK");
      const cancelText = overlayText(request.params.cancelText, 8, "Cancel");
      if (title === null || content === null || confirmText === null || cancelText === null) {
        respond(request.id, {
          ok: false,
          error: { code: "API_INVALID_ARGUMENT", message: "title/content/confirmText/cancelText are invalid." },
        });
        return true;
      }
      pushOverlayCommand(
        "showModal",
        { title, content, showCancel: request.params.showCancel !== false, confirmText, cancelText },
        { requestId: request.id, method },
      );
      return true;
    }
    if (method === "wx.showActionSheet") {
      const rawItems = request.params.itemList;
      if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 6) {
        respond(request.id, {
          ok: false,
          error: { code: "API_INVALID_ARGUMENT", message: "itemList must contain 1-6 labels." },
        });
        return true;
      }
      const itemList: string[] = [];
      for (const item of rawItems) {
        if (typeof item !== "string" || item.length === 0 || item.length > 64) {
          respond(request.id, {
            ok: false,
            error: { code: "API_INVALID_ARGUMENT", message: "Every itemList label must be 1-64 characters." },
          });
          return true;
        }
        itemList.push(item);
      }
      const rawColor = request.params.itemColor;
      const itemColor = rawColor === undefined ? null : readHexColor(rawColor);
      if (rawColor !== undefined && itemColor === null) {
        respond(request.id, {
          ok: false,
          error: { code: "API_INVALID_ARGUMENT", message: "itemColor must be a hex colour." },
        });
        return true;
      }
      const alertText = overlayText(request.params.alertText, 128, "");
      if (alertText === null) {
        respond(request.id, {
          ok: false,
          error: { code: "API_INVALID_ARGUMENT", message: "alertText is too long." },
        });
        return true;
      }
      pushOverlayCommand(
        "showActionSheet",
        { itemList, itemColor, alertText },
        { requestId: request.id, method },
      );
      return true;
    }
    const title = request.params.title;
    const maxTitle = method === "wx.showToast" ? 128 : 64;
    if (typeof title !== "string" || title.length === 0 || title.length > maxTitle) {
      respond(request.id, {
        ok: false,
        error: { code: "API_INVALID_ARGUMENT", message: "title is required." },
      });
      return true;
    }
    if (method === "wx.showToast") {
      const rawIcon = request.params.icon;
      const icon = typeof rawIcon === "string" && OVERLAY_ICONS.has(rawIcon) ? rawIcon : "success";
      const rawDuration = request.params.duration;
      const duration = rawDuration === undefined ? 1500 : rawDuration;
      if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 0 || duration > 10_000) {
        respond(request.id, {
          ok: false,
          error: { code: "API_INVALID_ARGUMENT", message: "duration must be 0-10000 ms." },
        });
        return true;
      }
      pushOverlayCommand("showToast", { title, icon, duration });
    } else {
      pushOverlayCommand("showLoading", { title, mask: request.params.mask === true });
    }
    respond(request.id, { ok: true, result: null });
    return true;
  }

  /**
   * `wx.enableAlertBeforeUnload` / `wx.disableAlertBeforeUnload`. The message
   * belongs to the page that set it, so it is stored per page and dropped when
   * that page closes; the dialog itself is the WebView modal, never a
   * Flutter/Material surface.
   */
  function unloadAlertRequest(request: SdkBridgeRequest): boolean {
    if (
      request.method !== "wx.enableAlertBeforeUnload" &&
      request.method !== "wx.disableAlertBeforeUnload"
    ) {
      return false;
    }
    if (currentPageId === null) {
      respond(request.id, { ok: false, error: { code: "BRIDGE_PAGE_CLOSED", message: "No page is open." } });
      return true;
    }
    if (request.method === "wx.disableAlertBeforeUnload") {
      unloadAlertByPage.delete(currentPageId);
      respond(request.id, { ok: true, result: null });
      return true;
    }
    const message = request.params.message;
    if (typeof message !== "string" || message.length === 0 || message.length > 128) {
      respond(request.id, {
        ok: false,
        error: { code: "API_INVALID_ARGUMENT", message: "message must be 1-128 characters." },
      });
      return true;
    }
    unloadAlertByPage.set(currentPageId, message);
    respond(request.id, { ok: true, result: null });
    return true;
  }

  function viewCommandRequest(request: SdkBridgeRequest): boolean {
    const plan = planViewCommand(request.method, request.params);
    if (plan === null) return false;
    if ("error" in plan) {
      respond(request.id, { ok: false, error: plan.error });
      return true;
    }
    commandSeq += 1;
    pendingCommands.set(plan.command.commandId, { requestId: request.id, method: request.method });
    push({ kind: VIEW_COMMAND_EVENT, payload: plan.command });
    return true;
  }

  function answerViewCommand(detail: unknown): void {
    if (!validateViewCommandReply(detail)) {
      throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "A view command reply is malformed.");
    }
    const reply: ViewCommandReply = detail;
    const action = pendingViewActions.get(reply.commandId);
    if (action) {
      pendingViewActions.delete(reply.commandId);
      action(reply);
      return;
    }
    const pending = pendingCommands.get(reply.commandId);
    if (!pending) return;
    pendingCommands.delete(reply.commandId);
    if (reply.ok) {
      respond(pending.requestId, { ok: true, result: reply.result ?? {} });
      return;
    }
    const raw = reply.error?.code;
    const code: ErrorCode = raw && Object.prototype.hasOwnProperty.call(ERROR_CODES, raw) ? (raw as ErrorCode) : "API_FAILED";
    respond(pending.requestId, {
      ok: false,
      error: { code, message: reply.error?.message ?? "The view rejected the command." },
    });
  }

  /** `<page-meta>` reported a snapshot (or null when its page is gone). */
  function applyPageMetaEvent(detail: unknown): void {
    if (!isRecord(detail)) {
      throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "A page-meta event needs a snapshot.");
    }
    if (detail.meta === null) {
      if (currentPageId === null) return;
      pageMetaByPage.delete(currentPageId);
      push({ kind: "host.pageMeta", payload: { pageId: currentPageId, meta: null } });
      pushChrome();
      return;
    }
    if (!validatePageMeta(detail.meta)) {
      throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "The page-meta snapshot is invalid.");
    }
    if (currentPageId === null) return;
    pageMetaByPage.set(currentPageId, detail.meta);
    // A page-meta that re-declares a navigation-bar field is the newer writer;
    // the `wx.*` value it replaces no longer applies to this page.
    const state = navigationState(currentPageId);
    if (detail.meta.navigationBarTitleText !== undefined) delete state.title;
    if (detail.meta.navigationBarBackgroundColor !== undefined) delete state.backgroundColor;
    if (detail.meta.navigationBarTextStyle !== undefined) delete state.frontColor;
    // The same last-writer rule applies to the page background.
    const background = backgroundByPage.get(currentPageId);
    if (background) {
      if (detail.meta.backgroundColor !== undefined) delete background.color;
      if (detail.meta.backgroundTextStyle !== undefined) delete background.textStyle;
    }
    push({ kind: "host.pageMeta", payload: { pageId: currentPageId, meta: detail.meta } });
    pushChrome();
  }

  function ackNavigator(
    requestId: string,
    result: { ok: true } | { ok: false; error: { code: ErrorCode; message: string } },
  ): void {
    commandSeq += 1;
    push({
      kind: VIEW_COMMAND_EVENT,
      payload: {
        commandId: `c${commandSeq}`,
        tag: "navigator",
        target: requestId,
        command: "result",
        params: result.ok
          ? { ok: true }
          : { ok: false, error: { code: result.error.code, message: result.error.message } },
      },
    });
  }

  /**
   * `<navigator>` asked the host to route a tap. The real result travels back as
   * a `view.command` with tag `navigator`, so success/fail/complete are never
   * optimistic: the element only emits them once the engine has answered.
   */
  function applyNavigatorEvent(detail: unknown): void {
    if (!isRecord(detail) || typeof detail.requestId !== "string" || !/^n[0-9]{1,9}$/.test(detail.requestId)) {
      return;
    }
    const requestId = detail.requestId;
    const fail = (code: ErrorCode, message: string): void => {
      ackNavigator(requestId, { ok: false, error: { code, message } });
    };
    if (currentPageId === null) {
      fail("NAVIGATION_INVALID_ROUTE", "No page is open.");
      return;
    }
    const request: NavigatorRequest = {
      url: typeof detail.url === "string" ? detail.url : "",
      openType: detail.openType as NavigatorRequest["openType"],
      delta: typeof detail.delta === "number" ? detail.delta : 1,
      target: (detail.target ?? "self") as NavigatorRequest["target"],
    };
    if (!validateNavigatorRequest(request)) {
      fail("API_INVALID_ARGUMENT", "The navigator request is invalid.");
      return;
    }
    if (request.target !== "self") {
      fail("API_UNSUPPORTED", 'target="miniProgram" is not available in QChat.');
      return;
    }
    if (request.openType === "navigateBack") {
      requestBack(request.delta, (step) => ackNavigator(requestId, step));
      return;
    }
    const kind =
      request.openType === "redirect"
        ? "redirect"
        : request.openType === "switchTab"
          ? "switchTab"
          : request.openType === "reLaunch"
            ? "reLaunch"
            : "open";
    ackNavigator(requestId, navigateToRoute(kind, request.url));
  }

  /**
   * A tap on the WebView-drawn tab bar. It routes through the one navigation
   * engine, then fires `onTabItemTap` on the page that owns the tab — including
   * when the tap re-selects the tab that is already open, as WeChat does.
   */
  function applyTabBarEvent(detail: unknown): void {
    if (!isRecord(detail)) {
      throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "A tab tap needs an index.");
    }
    const config = readTabBarConfig();
    if (!config) throw new DeviceHostError("NAVIGATION_NO_TAB_BAR", "This app has no host tab bar.");
    const index = detail.index;
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || index >= config.items.length) {
      throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "The tab index is out of range.");
    }
    const item = config.items[index];
    const current = currentPageId === null ? null : openPages.get(currentPageId)?.page.route ?? null;
    if (current !== item.route) {
      const step = navigateToRoute("switchTab", item.route);
      if (!step.ok) throw new DeviceHostError(step.error.code, step.error.message);
    }
    const text = (tabBarState.items.get(index)?.text ?? item.text).slice(0, 128);
    ensure(
      sdk.pageLifecycle("onTabItemTap", { index, pagePath: item.route, text }),
      "onTabItemTap",
    );
    flushPending();
  }

  function syncApi(method: string, params: Record<string, unknown>): SyncApiResult {
    switch (method) {
      case "wx.getStorageSync": {
        const key = String(params.key ?? "");
        return { ok: true, result: Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : "" };
      }
      case "wx.setStorageSync": {
        const key = String(params.key ?? "");
        storage[key] = params.data;
        push({ kind: "storage.write", payload: { op: "set", key, value: params.data } });
        return { ok: true };
      }
      case "wx.removeStorageSync": {
        const key = String(params.key ?? "");
        delete storage[key];
        push({ kind: "storage.write", payload: { op: "remove", key } });
        return { ok: true };
      }
      case "wx.clearStorageSync": {
        for (const key of Object.keys(storage)) delete storage[key];
        push({ kind: "storage.write", payload: { op: "clear" } });
        return { ok: true };
      }
      case "wx.getSystemInfoSync":
        return { ok: true, result: systemInfo };
      case "wx.getDeviceInfo": {
        const result: Record<string, unknown> = {};
        for (const field of ["brand", "model", "system", "platform", "pixelRatio", "abi", "benchmarkLevel", "cpuType", "deviceAbi", "memorySize"]) {
          if (Object.prototype.hasOwnProperty.call(systemInfo, field)) result[field] = systemInfo[field];
        }
        return { ok: true, result };
      }
      case "wx.getDeviceBenchmarkInfo": {
        // WeChat computes these from its own device database. QChat has no such
        // database, so it reports the host-measured values when the host knows
        // them and otherwise the documented "unknown" sentinels: -1 for the
        // benchmark level and 0 for the model tier.
        const level = systemInfo.benchmarkLevel;
        const tier = systemInfo.modelLevel;
        const benchmarkLevel =
          typeof level === "number" && Number.isFinite(level) && level >= 1
            ? Math.min(Math.floor(level), 50)
            : -1;
        const modelLevel = tier === 1 || tier === 2 || tier === 3 ? tier : 0;
        return { ok: true, result: { benchmarkLevel, modelLevel } };
      }
      case "wx.getAppBaseInfo": {
        const result: Record<string, unknown> = {
          SDKVersion: config.baseLibraryVersion,
          version: config.appVersion,
          theme: hostTheme,
          enableDebug: false,
          host: "QChat",
        };
        if (Object.prototype.hasOwnProperty.call(systemInfo, "language")) result.language = systemInfo.language;
        return { ok: true, result };
      }
      case "wx.getAccountInfoSync":
        return {
          ok: true,
          result: {
            miniProgram: {
              appId: config.appId,
              envVersion: "release",
              version: config.appVersion,
            },
          },
        };
      case "wx.getAppAuthorizeSetting":
        return {
          ok: true,
          result: {
            albumAuthorized: "not determined",
            cameraAuthorized: "not determined",
            locationAuthorized: "not determined",
            microphoneAuthorized: "not determined",
            notificationAuthorized: "not determined",
            locationReducedAccuracy: false,
            locationAccuracy: "full",
          },
        };
      case "wx.getSystemSetting": {
        const result: Record<string, unknown> = {};
        const setting = config.systemSetting ?? {};
        for (const field of ["bluetoothEnabled", "locationEnabled", "wifiEnabled", "deviceOrientation"]) {
          if (Object.prototype.hasOwnProperty.call(setting, field)) result[field] = setting[field];
        }
        return { ok: true, result };
      }
      case "wx.getStorageInfoSync": {
        let bytes = 0;
        for (const entry of Object.entries(storage)) {
          bytes += utf8Length(entry[0]) + utf8Length(JSON.stringify(entry[1]) ?? "");
        }
        return {
          ok: true,
          result: {
            keys: Object.keys(storage),
            currentSize: Math.ceil(bytes / 1024),
            limitSize: Math.floor((10 * 1024 * 1024) / 1024),
          },
        };
      }
      case "wx.getBatteryInfoSync": {
        const info = config.batteryInfo;
        if (!info || typeof info.level !== "number" || typeof info.isCharging !== "boolean") {
          return { ok: false, error: { code: "API_UNSUPPORTED", message: "The host has no battery information." } };
        }
        return { ok: true, result: { level: info.level, isCharging: info.isCharging } };
      }
      default:
        return {
          ok: false,
          error: { code: "API_UNSUPPORTED", message: `${method} has no synchronous device implementation.` },
        };
    }
  }

  function applyStorageWrite(payload: DeviceStorageMessage): void {
    if (payload.op === "set" && typeof payload.key === "string") storage[payload.key] = payload.value;
    else if (payload.op === "remove" && typeof payload.key === "string") delete storage[payload.key];
    else if (payload.op === "clear") for (const key of Object.keys(storage)) delete storage[key];
  }

  /**
   * Parse a package route without `URLSearchParams`: this file runs inside
   * QuickJS, which does not provide it. The rules mirror `parseRouteUrl` in the
   * Service Runtime: a scheme, a fragment, `..`, a backslash, an undeclared
   * route, a repeated query key or an over-long value is refused.
   */
  function parseNavigationUrl(
    raw: string,
    declared: ReadonlySet<string>,
  ): { ok: true; route: string; query: Record<string, string> } | { ok: false; message: string } {
    const invalid = (message: string): { ok: false; message: string } => ({ ok: false, message });
    if (raw.length === 0 || raw.length > 2048) return invalid("The URL is empty or too long.");
    if (/[\u0000-\u001f\u007f\\#]/.test(raw) || raw.includes("..")) {
      return invalid("The URL contains a forbidden character.");
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) return invalid("The URL must be a package route, not a scheme.");
    const withoutSlash = raw.startsWith("/") ? raw.slice(1) : raw;
    const mark = withoutSlash.indexOf("?");
    const route = mark === -1 ? withoutSlash : withoutSlash.slice(0, mark);
    if (!/^[A-Za-z0-9_][A-Za-z0-9_./-]{0,255}$/.test(route)) return invalid("The route is invalid.");
    if (!declared.has(route)) return invalid(`${route} is not declared by the package.`);
    const query: Record<string, string> = {};
    if (mark !== -1) {
      let count = 0;
      for (const part of withoutSlash.slice(mark + 1).split("&")) {
        if (part.length === 0) continue;
        count += 1;
        if (count > 32) return invalid("The query has too many parameters.");
        const equals = part.indexOf("=");
        try {
          // URLSearchParams treats `+` as a space; keep the same meaning here.
          const key = decodeURIComponent((equals === -1 ? part : part.slice(0, equals)).replace(/\+/g, "%20"));
          const value = equals === -1 ? "" : decodeURIComponent(part.slice(equals + 1).replace(/\+/g, "%20"));
          if (key.length === 0 || key.length > 128 || value.length > 512) return invalid("A query parameter is invalid.");
          if (Object.prototype.hasOwnProperty.call(query, key)) return invalid("The query repeats a key.");
          query[key] = value;
        } catch {
          return invalid("The query is not valid percent-encoding.");
        }
      }
    }
    return { ok: true, route, query };
  }

  /**
   * Read a navigation result. `EngineEvaluation.ok` only says the script ran;
   * the SDK reports its own refusal as `{ok:false, code}` in `value`, so both
   * layers are checked before a navigator tap is acknowledged.
   */
  function engineRefusal(
    step: { ok: boolean; value?: unknown; error?: { code: string; message: string } },
    fallback: ErrorCode,
  ): { code: ErrorCode; message: string } | null {
    if (!step.ok) {
      const raw = step.error?.code;
      return {
        code: raw && Object.prototype.hasOwnProperty.call(ERROR_CODES, raw) ? (raw as ErrorCode) : "RUNTIME_SCRIPT_ERROR",
        message: step.error?.message ?? "The engine refused the call.",
      };
    }
    if (typeof step.value !== "object" || step.value === null) return null;
    const value = step.value as Record<string, unknown>;
    if (value.ok !== false) return null;
    const raw = value.code;
    return {
      code: raw && typeof raw === "string" && Object.prototype.hasOwnProperty.call(ERROR_CODES, raw) ? (raw as ErrorCode) : fallback,
      message: typeof value.message === "string" ? value.message : "The navigation engine refused the page.",
    };
  }

  function navigateToRoute(
    kind: "open" | "redirect" | "reLaunch" | "switchTab",
    url: string,
  ): { ok: true } | { ok: false; error: { code: ErrorCode; message: string } } {
    const parsed = parseNavigationUrl(url, new Set(pkg.pages.keys()));
    if (!parsed.ok) {
      return { ok: false, error: { code: "NAVIGATION_INVALID_ROUTE", message: parsed.message } };
    }
    if (kind === "switchTab" && Object.keys(parsed.query).length > 0) {
      return { ok: false, error: { code: "NAVIGATION_INVALID_ROUTE", message: "switchTab does not accept a query." } };
    }
    if (kind === "switchTab" && !tabPages.includes(parsed.route)) {
      return { ok: false, error: { code: "NAVIGATION_NO_TAB_BAR", message: `${parsed.route} is not a tab page.` } };
    }
    // The route listeners run once the event is accepted but before it has any
    // effect, so `wx.rewriteRoute` can still replace the target.
    const context = beforeAppRoute(parsed.route, parsed.query, ROUTE_OPEN_TYPES[kind]);
    const route = routeEventRoute(context);
    if (!pkg.pages.has(route)) {
      return { ok: false, error: { code: "NAVIGATION_INVALID_ROUTE", message: `${route} is not declared.` } };
    }
    if (kind === "switchTab" && !tabPages.includes(route)) {
      return { ok: false, error: { code: "NAVIGATION_NO_TAB_BAR", message: `${route} is not a tab page.` } };
    }
    if (kind === "switchTab" && Object.keys(context.query).length > 0) {
      return { ok: false, error: { code: "NAVIGATION_INVALID_ROUTE", message: "switchTab does not accept a query." } };
    }
    if (!loadedModules.has(`${route}.js`)) {
      const loaded = sdk.loadPage(route);
      if (!loaded.ok) {
        return {
          ok: false,
          error: {
            code: loaded.error?.code ?? "RUNTIME_SCRIPT_ERROR",
            message: loaded.error?.message ?? "module load failed",
          },
        };
      }
      loadedModules.add(`${route}.js`);
    }
    pageSequence += 1;
    const step = sdk.navigate(
      kind,
      route,
      context.query,
      `p${pageSequence}`,
      pkg.pages.get(route)?.config,
      context,
    );
    const refusal = engineRefusal(step, "NAVIGATION_INVALID_ROUTE");
    if (refusal) return { ok: false, error: refusal };
    if (kind === "open") pageDepth += 1;
    else if (kind === "reLaunch" || kind === "switchTab") pageDepth = 1;
    else if (pageDepth < 1) pageDepth = 1;
    pushChrome();
    return { ok: true };
  }

  /** `wx.navigateBack` and `<navigator open-type="navigateBack">` share this. */
  function navigateBackTo(delta: number): BackStep {
    const step = sdk.back(delta, nextRouteEventId());
    const refusal = engineRefusal(step, "NAVIGATION_STACK_LIMIT");
    if (refusal) return { ok: false, error: refusal };
    pageDepth = Math.max(1, pageDepth - delta);
    pushChrome();
    return { ok: true };
  }

  /**
   * A back that first honours `wx.enableAlertBeforeUnload`: the WebView asks the
   * user, and only a confirm runs the back. `settle` receives the real result
   * (or the refusal), so a nav-bar tap and a `wx.navigateBack` call both answer
   * honestly. Redirect, reLaunch, switchTab and navigateTo never ask — WeChat
   * guards leaving the page, not forward navigation.
   */
  function requestBack(delta: number, settle: (step: BackStep) => void): void {
    const message = currentPageId === null ? undefined : unloadAlertByPage.get(currentPageId);
    if (message === undefined) {
      settle(navigateBackTo(delta));
      return;
    }
    if (pendingUnloadAsk !== null) {
      settle({ ok: false, error: { code: "API_FAILED", message: "A confirm dialog is already open." } });
      return;
    }
    commandSeq += 1;
    const commandId = `c${commandSeq}`;
    pendingUnloadAsk = commandId;
    pendingViewActions.set(commandId, (reply) => {
      pendingUnloadAsk = null;
      if (!reply.ok) {
        const raw = reply.error?.code;
        settle({
          ok: false,
          error: {
            code:
              raw && Object.prototype.hasOwnProperty.call(ERROR_CODES, raw)
                ? (raw as ErrorCode)
                : "API_FAILED",
            message: reply.error?.message ?? "The confirm dialog could not be answered.",
          },
        });
        return;
      }
      const result = isRecord(reply.result) ? reply.result : {};
      if (result.confirm !== true) {
        settle({ ok: false, error: { code: "API_CANCELLED", message: "The user stayed on the page." } });
        return;
      }
      settle(navigateBackTo(delta));
    });
    push({
      kind: VIEW_COMMAND_EVENT,
      payload: {
        commandId,
        tag: "overlay",
        target: "",
        command: "showModal",
        params: { title: "", content: message, showCancel: true, confirmText: "OK", cancelText: "Cancel" },
      },
    });
  }

  function navigate(request: SdkBridgeRequest): boolean {
    const method = request.method;
    if (method === "wx.navigateBack") {
      const delta = typeof request.params.delta === "number" ? request.params.delta : 1;
      requestBack(delta, (step) => respond(request.id, step.ok ? { ok: true } : { ok: false, error: step.error }));
      return true;
    }
    const url = typeof request.params.url === "string" ? request.params.url : "";
    const kind = method === "wx.redirectTo" ? "redirect" : method === "wx.reLaunch" ? "reLaunch" : method === "wx.switchTab" ? "switchTab" : "open";
    const step = navigateToRoute(kind, url);
    respond(request.id, step.ok ? { ok: true } : { ok: false, error: step.error });
    return true;
  }

  function storageRequest(request: SdkBridgeRequest): boolean {
    const key = typeof request.params.key === "string" ? request.params.key : "";
    switch (request.method) {
      case "wx.setStorage":
        storage[key] = request.params.data;
        push({ kind: "storage.write", payload: { op: "set", key, value: request.params.data } });
        respond(request.id, { ok: true });
        return true;
      case "wx.getStorage":
        respond(request.id, { ok: true, result: { data: Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : "" } });
        return true;
      case "wx.removeStorage":
        delete storage[key];
        push({ kind: "storage.write", payload: { op: "remove", key } });
        respond(request.id, { ok: true });
        return true;
      case "wx.clearStorage":
        for (const entry of Object.keys(storage)) delete storage[entry];
        push({ kind: "storage.write", payload: { op: "clear" } });
        respond(request.id, { ok: true });
        return true;
      default:
        return false;
    }
  }

  /**
   * `wx.setNavigationBarTitle`, `show|hideNavigationBarLoading` and
   * `setNavigationBarColor` change the WebView-drawn bar, not a Flutter widget.
   * They are answered here and the new snapshot is pushed to the view.
   */
  function navigationBarRequest(request: SdkBridgeRequest): boolean {
    const pageId = currentPageId;
    if (request.method === "wx.setNavigationBarTitle") {
      if (pageId === null) {
        respond(request.id, { ok: false, error: { code: "API_FAILED", message: "No page is open." } });
        return true;
      }
      const title = request.params.title;
      if (typeof title !== "string" || title.length === 0 || title.length > 256) {
        respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "title must be a non-empty string." } });
        return true;
      }
      navigationState(pageId).title = title;
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    if (request.method === "wx.showNavigationBarLoading" || request.method === "wx.hideNavigationBarLoading") {
      if (pageId === null) {
        respond(request.id, { ok: false, error: { code: "API_FAILED", message: "No page is open." } });
        return true;
      }
      navigationState(pageId).loading = request.method === "wx.showNavigationBarLoading";
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    if (request.method === "wx.setNavigationBarColor") {
      if (pageId === null) {
        respond(request.id, { ok: false, error: { code: "API_FAILED", message: "No page is open." } });
        return true;
      }
      const frontColor = readHexColor(request.params.frontColor);
      const backgroundColor = readHexColor(request.params.backgroundColor);
      if (frontColor === null || backgroundColor === null) {
        respond(request.id, {
          ok: false,
          error: { code: "API_INVALID_ARGUMENT", message: "frontColor and backgroundColor must be #RRGGBB." },
        });
        return true;
      }
      const state = navigationState(pageId);
      state.frontColor = frontColor;
      state.backgroundColor = backgroundColor;
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    return false;
  }

  /**
   * `wx.setBackgroundColor` and `wx.setBackgroundTextStyle`. The page
   * background is part of the WebView chrome, so the state is per page and a
   * `<page-meta>` that re-declares a field becomes the newer writer.
   */
  /**
   * `wx.hideHomeButton`. The flag belongs to the page that called it: leaving
   * the page drops it, exactly like the rest of the page chrome state.
   */
  function homeButtonRequest(request: SdkBridgeRequest): boolean {
    if (request.method !== "wx.hideHomeButton") return false;
    if (currentPageId === null) {
      respond(request.id, { ok: false, error: { code: "BRIDGE_PAGE_CLOSED", message: "No page is open." } });
      return true;
    }
    homeHiddenByPage.add(currentPageId);
    pushChrome();
    respond(request.id, { ok: true, result: null });
    return true;
  }

  /**
   * `wx.exitMiniProgram`. Closing the host screen is the Dart host's job, so the
   * call becomes a `host.request` that only answers after the screen is gone.
   * WeChat allows it from a click only; a call from onLoad or a timer fails
   * instead of silently closing the app.
   */
  function exitRequest(request: SdkBridgeRequest): boolean {
    if (request.method !== "wx.exitMiniProgram") return false;
    if (activeEventType !== "tap") {
      respond(request.id, {
        ok: false,
        error: { code: "API_FAILED", message: "wx.exitMiniProgram must be called from a tap handler." },
      });
      return true;
    }
    push({ kind: "host.request", payload: { id: request.id, method: request.method, params: request.params } });
    return true;
  }

  /**
   * `onSaveExitState`. WeChat asks the page for its exit state right before the
   * Mini Program may be destroyed; the SDK runs the callback and this forwards
   * the result to the Dart host, which owns the persisted file. A session that
   * never opened a page has nothing to save, so the command is a no-op.
   */
  function saveExitState(): void {
    if (!booted) return;
    const step = sdk.saveExitState();
    ensure(step, "onSaveExitState");
    const value = step.value;
    if (!isRecord(value)) {
      throw new DeviceHostError("RUNTIME_CRASH", "onSaveExitState returned an invalid result.");
    }
    if (value.ok !== true) {
      const code = value.code === "BRIDGE_PAGE_CLOSED" || value.code === "API_INVALID_ARGUMENT"
        ? value.code
        : "API_FAILED";
      throw new DeviceHostError(
        code,
        typeof value.message === "string" ? value.message : "onSaveExitState failed.",
      );
    }
    const route = typeof value.route === "string" ? value.route : "";
    const state = value.state;
    if (state === null || state === undefined) {
      push({ kind: "host.exitState", payload: { route, state: null } });
      return;
    }
    if (!isRecord(state) || typeof state.expireTimeStamp !== "number" || !Number.isFinite(state.expireTimeStamp)) {
      throw new DeviceHostError("RUNTIME_CRASH", "onSaveExitState returned an invalid state.");
    }
    const serialized = JSON.stringify(state.data);
    if (serialized === undefined) {
      throw new DeviceHostError("RUNTIME_CRASH", "onSaveExitState returned data that is not JSON-serialisable.");
    }
    if (utf8Length(serialized) > 1_048_576) {
      throw new DeviceHostError("BRIDGE_TOO_LARGE", "exitState data is larger than 1 MiB.");
    }
    push({
      kind: "host.exitState",
      payload: {
        route,
        state: { data: state.data, expireTimeStamp: state.expireTimeStamp },
      },
    });
  }

  /**
   * `wx.loadFontFace`. The font belongs to the WebView, so the host forwards a
   * `font` command and keeps the page call pending until the view reports
   * whether the file actually loaded. Only the `webview` scope exists here;
   * `native` would need WeChat's own font cache.
   */
  function fontRequest(request: SdkBridgeRequest): boolean {
    if (request.method !== "wx.loadFontFace") return false;
    const family = request.params.family;
    const source = request.params.source;
    if (typeof family !== "string" || family.length === 0 || family.length > 128) {
      respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "family must be 1-128 characters." } });
      return true;
    }
    if (typeof source !== "string" || source.length === 0 || source.length > 1_048_576) {
      respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "source must be a non-empty string." } });
      return true;
    }
    let desc: Record<string, string> | null = null;
    if (request.params.desc !== undefined) {
      if (!isRecord(request.params.desc)) {
        respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "desc must be an object." } });
        return true;
      }
      desc = {};
      for (const key of FONT_DESC_KEYS) {
        const value = request.params.desc[key];
        if (value === undefined) continue;
        if (typeof value !== "string") {
          respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: `desc.${key} must be a string.` } });
          return true;
        }
        desc[key] = value;
      }
    }
    if (request.params.global !== undefined && typeof request.params.global !== "boolean") {
      respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "global must be a boolean." } });
      return true;
    }
    if (request.params.scopes !== undefined) {
      const scopes = request.params.scopes;
      if (!Array.isArray(scopes) || scopes.some((scope) => scope !== "webview")) {
        respond(request.id, {
          ok: false,
          error: { code: "API_UNSUPPORTED", message: 'Only the "webview" font scope is available.' },
        });
        return true;
      }
    }
    commandSeq += 1;
    const commandId = `c${commandSeq}`;
    pendingCommands.set(commandId, { requestId: request.id, method: request.method });
    const params: Record<string, unknown> = { family, source };
    if (desc !== null) params.desc = desc;
    push({
      kind: VIEW_COMMAND_EVENT,
      payload: { commandId, tag: "font", target: "", command: "loadFontFace", params },
    });
    return true;
  }

  function backgroundRequest(request: SdkBridgeRequest): boolean {
    if (request.method === "wx.setBackgroundColor") {
      if (currentPageId === null) {
        respond(request.id, { ok: false, error: { code: "API_FAILED", message: "No page is open." } });
        return true;
      }
      const color = readHexColor(request.params.backgroundColor);
      if (color === null) {
        respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "backgroundColor must be #RRGGBB." } });
        return true;
      }
      let top: string | null = null;
      let bottom: string | null = null;
      if (request.params.backgroundColorTop !== undefined) {
        top = readHexColor(request.params.backgroundColorTop);
        if (top === null) {
          respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "backgroundColorTop must be #RRGGBB." } });
          return true;
        }
      }
      if (request.params.backgroundColorBottom !== undefined) {
        bottom = readHexColor(request.params.backgroundColorBottom);
        if (bottom === null) {
          respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "backgroundColorBottom must be #RRGGBB." } });
          return true;
        }
      }
      const state = backgroundState(currentPageId);
      state.color = color;
      state.top = top;
      state.bottom = bottom;
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    if (request.method === "wx.setBackgroundTextStyle") {
      if (currentPageId === null) {
        respond(request.id, { ok: false, error: { code: "API_FAILED", message: "No page is open." } });
        return true;
      }
      const textStyle = request.params.textStyle;
      if (textStyle !== "dark" && textStyle !== "light") {
        respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "textStyle must be dark or light." } });
        return true;
      }
      backgroundState(currentPageId).textStyle = textStyle;
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    return false;
  }

  const TAB_BAR_METHODS = new Set([
    "wx.showTabBar",
    "wx.hideTabBar",
    "wx.setTabBarStyle",
    "wx.setTabBarItem",
    "wx.setTabBarBadge",
    "wx.removeTabBarBadge",
    "wx.showTabBarRedDot",
    "wx.hideTabBarRedDot",
  ]);

  function tabBarIndex(params: Record<string, unknown>, count: number): number | null {
    const index = params.index;
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) return null;
    return index < count ? index : null;
  }

  function tabItemState(index: number): TabBarItemState {
    let state = tabBarState.items.get(index);
    if (!state) {
      state = { badge: null, redDot: false };
      tabBarState.items.set(index, state);
    }
    return state;
  }

  function failInvalidTab(request: SdkBridgeRequest, message: string): void {
    respond(request.id, { ok: false, error: { code: "API_INVALID_ARGUMENT", message } });
  }

  /**
   * `wx.show|hideTabBar`, `wx.setTabBarStyle`, `wx.setTabBarItem`, the badge and
   * red-dot calls. They change the tab bar the WebView draws; no Flutter widget
   * and no silent success.
   */
  function tabBarRequest(request: SdkBridgeRequest): boolean {
    const method = request.method;
    if (!TAB_BAR_METHODS.has(method)) return false;
    const config = readTabBarConfig();
    if (!config) {
      respond(request.id, {
        ok: false,
        error: { code: "NAVIGATION_NO_TAB_BAR", message: "This app has no host tab bar." },
      });
      return true;
    }
    const params = request.params;
    if (method === "wx.showTabBar" || method === "wx.hideTabBar") {
      tabBarState.visible = method === "wx.showTabBar";
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    if (method === "wx.setTabBarStyle") {
      const style: Partial<TabBarState> = {};
      for (const name of ["color", "selectedColor", "backgroundColor"] as const) {
        if (params[name] === undefined) continue;
        const color = readHexColor(params[name]);
        if (color === null) return failInvalidTab(request, `${name} must be #RRGGBB.`), true;
        style[name] = color;
      }
      if (params.borderStyle !== undefined) {
        if (params.borderStyle !== "black" && params.borderStyle !== "white") {
          return failInvalidTab(request, "borderStyle must be black or white."), true;
        }
        style.borderStyle = params.borderStyle;
      }
      if (Object.keys(style).length === 0) return failInvalidTab(request, "At least one tab bar style field is required."), true;
      if (style.color !== undefined) tabBarState.color = style.color;
      if (style.selectedColor !== undefined) tabBarState.selectedColor = style.selectedColor;
      if (style.backgroundColor !== undefined) tabBarState.backgroundColor = style.backgroundColor;
      if (style.borderStyle !== undefined) tabBarState.borderStyle = style.borderStyle;
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    const index = tabBarIndex(params, config.items.length);
    if (index === null) return failInvalidTab(request, "index must address a declared tab item."), true;
    const state = tabItemState(index);
    if (method === "wx.setTabBarItem") {
      let changed = false;
      if (params.text !== undefined) {
        if (typeof params.text !== "string" || params.text.length === 0 || params.text.length > 128) {
          return failInvalidTab(request, "text must be a non-empty string of at most 128 characters."), true;
        }
        state.text = params.text;
        changed = true;
      }
      for (const name of ["iconPath", "selectedIconPath"] as const) {
        if (params[name] === undefined) continue;
        const path = tabAssetPath(params[name]);
        if (path === "" && params[name] !== "") {
          return failInvalidTab(request, `${name} must be a package-relative path.`), true;
        }
        state[name] = path;
        changed = true;
      }
      if (!changed) return failInvalidTab(request, "At least one tab item field is required."), true;
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    if (method === "wx.setTabBarBadge") {
      const text = params.text;
      if (typeof text !== "string" || text.length === 0 || text.length > 4 || /[\u0000-\u001f\u007f]/.test(text)) {
        return failInvalidTab(request, "text must be 1-4 characters."), true;
      }
      state.badge = text;
      state.redDot = false;
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    if (method === "wx.removeTabBarBadge") {
      state.badge = null;
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    if (method === "wx.showTabBarRedDot") {
      state.redDot = true;
      state.badge = null;
      pushChrome();
      respond(request.id, { ok: true });
      return true;
    }
    state.redDot = false;
    pushChrome();
    respond(request.id, { ok: true });
    return true;
  }

  function onRequest(request: SdkBridgeRequest): void {
    try {
      if (request.method.startsWith("wx.navigate") || request.method === "wx.redirectTo" || request.method === "wx.reLaunch" || request.method === "wx.switchTab") {
        if (navigate(request)) return;
      }
      if (navigationBarRequest(request)) return;
      if (backgroundRequest(request)) return;
      if (tabBarRequest(request)) return;
      if (storageRequest(request)) return;
      if (unloadAlertRequest(request)) return;
      if (homeButtonRequest(request)) return;
      if (exitRequest(request)) return;
      if (fontRequest(request)) return;
      if (overlayRequest(request)) return;
      if (viewCommandRequest(request)) return;
      // Everything else needs the Dart host: UI, network, device APIs.
      push({ kind: "host.request", payload: { id: request.id, method: request.method, params: request.params } });
    } catch (cause) {
      const error = errorOf(cause);
      try {
        respond(request.id, { ok: false, error: { code: error.code, message: error.message } });
      } catch {
        // The runtime is already gone; the error envelope reports the cause.
      }
    }
  }

  const sdk: SdkRuntime = createSdkRuntime({
    engine,
    source: { read: (path) => pkg.read(path) },
    allowlist: bridgeMethodAllowlist(),
    tabPages,
    routes: [...pkg.pages.keys()],
    maxPageStack: 10,
    onMessage,
    onRequest,
    onSync: syncApi,
  });

  function routeEvent(event: ViewEvent): void {
    if (event.handler.startsWith("wxs:")) {
      const page = currentPageId === null ? undefined : openPages.get(currentPageId);
      const runtime = page ? wxsFor(page.page) : null;
      if (!runtime) throw new DeviceHostError("WXS_RUNTIME_ERROR", `no WXS runtime for ${event.handler}`);
      invokeWxsEvent(runtime, event.handler.slice("wxs:".length), event, (name, data) => {
        ensure(
          sdk.deliver({
            handler: name,
            type: event.type,
            detail: wxsEventDetail(data),
            dataset: event.dataset,
            catch: false,
            timeStamp: Date.now(),
          }),
          `WXS callMethod ${name}`,
        );
      });
      return;
    }
    if (event.handler.startsWith("component:")) {
      const parts = event.handler.split(":");
      if (parts.length < 4) throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", `malformed component handler ${event.handler}`);
      const pageId = parts[1];
      const instanceKey = parts[2];
      const handler = parts.slice(3).join(":");
      ensure(sdk.componentDeliver({ key: `${pageId}:${instanceKey}`, handler, event: { ...event } }), `component handler ${handler}`);
      return;
    }
    ensure(sdk.deliver({ ...event }), `handler ${event.handler}`);
  }

  function boot(): void {
    if (booted) return;
    ensure(sdk.install(), "install the SDK");
    ensure(sdk.loadApp("app.js"), "load app.js");
    ensure(
      sdk.appLaunch({
        path: config.route,
        query,
        ...(config.exitState === undefined ? {} : { exitState: config.exitState }),
      }),
      "App.onLaunch",
    );
    booted = true;
  }

  function open(payload: Record<string, unknown>): void {
    const requested = stringField(payload.route, "route", config.route);
    const pageId = stringField(payload.pageId, "pageId", config.pageId);
    if (!pkg.pages.has(requested)) throw new DeviceHostError("NAVIGATION_INVALID_ROUTE", `${requested} is not declared by the package.`);
    if (!PAGE_ID.test(pageId)) throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", `Invalid page id ${pageId}.`);
    boot();
    // The launch is a route event too, so it fires the same listeners before
    // the first page module is loaded.
    const requestedQuery = payload.query === undefined ? query : asObject(payload.query, "query") as Record<string, string>;
    const context = beforeAppRoute(requested, requestedQuery, "appLaunch");
    const route = routeEventRoute(context);
    if (!pkg.pages.has(route)) throw new DeviceHostError("NAVIGATION_INVALID_ROUTE", `${route} is not declared by the package.`);
    if (!loadedModules.has(`${route}.js`)) {
      ensure(sdk.loadPage(route), `load ${route}`);
      loadedModules.add(`${route}.js`);
    }
    ensure(sdk.open(route, context.query, pageId, pkg.pages.get(route)?.config, context), `open ${route}`);
    pageDepth = 1;
    pushChrome();
  }

  function event(payload: Record<string, unknown>): void {
    const handler = stringField(payload.handler, "handler");
    // A component's answer to a `view.command` is a reserved event; it is
    // consumed here and never routed to a page handler.
    if (handler === VIEW_COMMAND_REPLY_HANDLER) {
      answerViewCommand(payload.detail);
      return;
    }
    // <page-meta> and <navigator> are components, not page handlers. Their
    // events are consumed here and never routed to a page.
    if (handler === PAGE_META_EVENT_HANDLER) {
      applyPageMetaEvent(payload.detail);
      return;
    }
    if (handler === NAVIGATOR_EVENT_HANDLER) {
      applyNavigatorEvent(payload.detail);
      return;
    }
    if (handler === TAB_BAR_EVENT_HANDLER) {
      applyTabBarEvent(payload.detail);
      return;
    }
    const type = stringField(payload.type, "type");
    const detail = payload.detail === undefined ? {} : asObject(payload.detail, "detail");
    // View-driven page lifecycles receive their argument object, not an event
    // wrapper. Route them before the tap-event path so the shapes never mix.
    if (isPageViewLifecycle(handler)) {
      ensure(sdk.pageLifecycle(handler, detail), `page lifecycle ${handler}`);
      flushPending();
      return;
    }
    const dataset = stringDataset(payload.dataset, "dataset");
    const target = eventTarget(payload.target, dataset, "target");
    const currentTarget = eventTarget(payload.currentTarget, dataset, "currentTarget");
    const mark = payload.mark === undefined ? undefined : asObject(payload.mark, "mark");
    const touches = viewTouches(payload.touches, "touches");
    const changedTouches = viewTouches(payload.changedTouches, "changedTouches");
    const caught = payload.catch === true;
    const timeStamp = typeof payload.timeStamp === "number" ? payload.timeStamp : Date.now();
    if (currentPageId === null) throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "an event arrived before a page opened.");
    activeEventType = type;
    try {
      routeEvent({
        handler,
        type,
        detail: detail as Record<string, unknown>,
        dataset,
        target,
        currentTarget,
        ...(mark ? { mark } : {}),
        catch: caught,
        timeStamp,
        ...(touches ? { touches } : {}),
        ...(changedTouches ? { changedTouches } : {}),
      });
    } finally {
      activeEventType = null;
    }
    flushPending();
  }

  function envelope(ok: boolean, error?: MiniAppError): DeviceEnvelope {
    const messages = outbox.splice(0, outbox.length);
    const due = nextTimerDue();
    const result: DeviceEnvelope = { ok, messages, nextTimer: due === null ? null : Math.max(0, due - Date.now()) };
    if (error) result.error = error;
    return result;
  }

  return {
    appId: config.appId,
    version: config.appVersion,
    sessionId: config.sessionId,

    command(name: string, raw?: unknown): DeviceEnvelope {
      if (closed) {
        return envelope(false, miniAppError("RUNTIME_CRASH", "The Mini App runtime is closed."));
      }
      try {
        const payload = raw === undefined || raw === null ? {} : asObject(raw, "payload");
        switch (name) {
          case "boot":
            boot();
            break;
          case "open":
            open(payload);
            break;
          case "event":
            event(payload);
            break;
          case "respond": {
            const id = stringField(payload.id, "id");
            if (!CALL_ID.test(id)) throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "Invalid call id.");
            const response = asObject(payload.response, "response");
            if (response.ok === true) {
              respond(id, { ok: true, result: response.result ?? null });
            } else {
              const error = asObject(response.error, "response.error");
              respond(id, {
                ok: false,
                error: {
                  code: stringField(error.code, "error.code", "API_FAILED"),
                  message: stringField(error.message, "error.message", "The API call failed."),
                },
              });
            }
            break;
          }
          case "theme": {
            const theme = payload.theme;
            if (!isResolvedTheme(theme)) throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "theme must be light or dark.");
            hostTheme = theme;
            const resolved = currentTheme();
            push({ kind: VIEW_THEME_EVENT, payload: { theme: resolved } });
            ensure(sdk.setTheme(resolved), "set the engine theme");
            break;
          }
          case "audioInterruption": {
            if (typeof payload.begin !== "boolean") {
              throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "begin must be a boolean.");
            }
            ensure(sdk.audioInterruption(payload.begin), "audio interruption");
            flushPending();
            break;
          }
          case "localServiceEvent": {
            const event = payload.event;
            if (event !== "found" && event !== "lost" && event !== "resolveFail" && event !== "stop") {
              throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "Invalid local service event.");
            }
            const data = isRecord(payload.data) ? payload.data : {};
            ensure(sdk.localServiceEvent(event, data), "local service event");
            flushPending();
            break;
          }
          case "taskEvent": {
            const taskId = payload.taskId;
            const event = payload.event;
            if (typeof taskId !== "string" || typeof event !== "string") {
              throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", "taskEvent needs a taskId and an event.");
            }
            const data = isRecord(payload.data) ? payload.data : {};
            ensure(sdk.taskEvent(taskId, event as TaskEventName, data), "task event");
            flushPending();
            break;
          }
          case "timers": {
            const now = typeof payload.now === "number" ? payload.now : Date.now();
            runDueTimers(now);
            flushPending();
            break;
          }
          case "storage": {
            applyStorageWrite(payload as unknown as DeviceStorageMessage);
            break;
          }
          case "saveExitState":
            saveExitState();
            break;
          case "destroy": {
            sdk.rejectCalls();
            sdk.clearTimers();
            resetTimers();
            pendingCommands.clear();
            pendingViewActions.clear();
            pendingUnloadAsk = null;
            homeHiddenByPage.clear();
            push({ kind: VIEW_DESTROY_EVENT, payload: {} });
            closed = true;
            engine.terminate();
            break;
          }
          default:
            throw new DeviceHostError("BRIDGE_INVALID_MESSAGE", `Unknown command ${JSON.stringify(name)}.`);
        }
        return envelope(true);
      } catch (cause) {
        return envelope(false, errorOf(cause));
      }
    },
  };
}

function readTabPages(pkg: DevicePackage): string[] {
  const tabBar = pkg.app.tabBar;
  if (typeof tabBar !== "object" || tabBar === null || Array.isArray(tabBar)) return [];
  const list = (tabBar as Record<string, unknown>).list;
  if (!Array.isArray(list)) return [];
  const routes: string[] = [];
  for (const entry of list) {
    if (typeof entry !== "object" || entry === null) continue;
    const pagePath = (entry as Record<string, unknown>).pagePath;
    if (typeof pagePath !== "string") continue;
    const route = pagePath.replace(/^\/+/, "");
    if (route.length > 0) routes.push(route);
  }
  return routes.slice(0, 16);
}
