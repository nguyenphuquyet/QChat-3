/**
 * SDK runtime wiring: installs the SDK bootstrap and the module loader into one
 * engine, then exposes the calls the host needs. This is the layer the Android
 * QuickJS adapter and the iOS JavaScriptCore adapter both use; only the engine
 * implementation changes.
 */

import { miniAppError, type PageViewLifecycle, type ResolvedTheme } from "@qchat/miniapp-contracts";
import type { EngineEvaluation, ServiceEngine } from "./engine.js";
import { createModuleLoader, type ModuleLoader, type ModuleSource } from "./module-loader.js";
import { SDK_SOURCE } from "./sdk.js";

export const SDK_RUNTIME_VERSION = 1 as const;

export type SdkMessageKind =
  | "page.open"
  | "page.setData"
  | "page.close"
  | "page.show"
  | "bridge.request"
  | "component.setData"
  | "component.event"
  | "realtimeLog";

export interface SdkMessage {
  kind: SdkMessageKind;
  payload: Record<string, unknown>;
}

export interface SdkBridgeRequest {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

export type SyncApiResult =
  | { ok: true; result?: unknown }
  | { ok: false; error: { code: string; message: string; errMsg?: string } };

export type NavigationKind = "open" | "redirect" | "reLaunch" | "switchTab";

/** Route event listeners the engine exposes; `rewriteRoute` only works in `beforeAppRoute`. */
export type RouteEventName =
  | "beforeAppRoute"
  | "appRoute"
  | "appRouteDone"
  | "beforePageLoad"
  | "afterPageLoad"
  | "beforePageUnload"
  | "afterPageUnload";

export const ROUTE_EVENT_NAMES: readonly RouteEventName[] = [
  "beforeAppRoute",
  "appRoute",
  "appRouteDone",
  "beforePageLoad",
  "afterPageLoad",
  "beforePageUnload",
  "afterPageUnload",
];

/** One route event, shared by the host and the engine so ids correlate. */
export interface RouteEventContext {
  path: string;
  query: Record<string, string>;
  openType: string;
  routeEventId: string;
  timeStamp?: number;
  renderer?: string;
}

/** Task events the host may push into an engine-side task object. */
export type TaskEventName =
  | "progress"
  | "headersReceived"
  | "chunkReceived"
  | "open"
  | "message"
  | "connect"
  | "listening"
  | "close"
  | "error";

/** mDNS events the host may push into the engine's local-service listeners. */
export type LocalServiceEventName = "found" | "lost" | "resolveFail" | "stop";

export interface SdkRuntimeOptions {
  engine: ServiceEngine;
  source: ModuleSource;
  /** Receives the SDK's outbound events after validation. */
  onMessage?: (message: SdkMessage) => void;
  /** Receives a validated host-API request from the page. */
  onRequest?: (request: SdkBridgeRequest) => void;
  /** Answers a synchronous API inside the engine call, without a Promise. */
  onSync?: (method: string, params: Record<string, unknown>) => SyncApiResult;
  /** Methods the host may answer; a request outside it is rejected. */
  allowlist?: readonly string[];
  /** Tab pages, for `wx.switchTab` and tab-page reuse. */
  tabPages?: readonly string[];
  /** Declared routes, so `wx.rewriteRoute` refuses an undeclared target. */
  routes?: readonly string[];
  /** Engine-side page stack limit. */
  maxPageStack?: number;
}

export interface SdkRuntime {
  readonly loader: ModuleLoader;
  /** Evaluate the SDK bootstrap once. */
  install(): EngineEvaluation;
  /** Load `app.js` (or a custom entry) and call `App`. */
  loadApp(entry?: string): EngineEvaluation;
  /** Load one page module so its `Page()` call registers the definition. */
  loadPage(route: string): EngineEvaluation;
  appLaunch(options: { path: string; query?: Record<string, string>; exitState?: { route: string; data: unknown } }): EngineEvaluation;
  open(route: string, query: Record<string, string>, pageId: string, config?: Record<string, unknown>, routeEvent?: RouteEventContext): EngineEvaluation;
  /** Open, replace, relaunch or switch a tab; the host loads the module first. */
  navigate(
    kind: NavigationKind,
    route: string,
    query: Record<string, string>,
    pageId: string,
    config?: Record<string, unknown>,
    routeEvent?: RouteEventContext,
  ): EngineEvaluation;
  /** Fire one route event inside the engine; only the host calls `beforeAppRoute`. */
  routeEvent(name: RouteEventName, event: RouteEventContext): EngineEvaluation;
  deliver(event: Record<string, unknown>): EngineEvaluation;
  /** Run a view-driven page lifecycle (`onPageScroll`, `onReachBottom`, `onResize`, `onTabItemTap`). */
  pageLifecycle(handler: PageViewLifecycle, arg: Record<string, unknown>): EngineEvaluation;
  /** Ask the page for its exit state; the host runs this before `destroy`. */
  saveExitState(): EngineEvaluation;
  setData(patch: Record<string, unknown>): EngineEvaluation;
  closePage(pageId: string): EngineEvaluation;
  back(delta?: number, routeEventId?: string): EngineEvaluation;
  clearTimers(): EngineEvaluation;
  /** Create or update a component instance; the result carries its data. */
  componentMount(input: { key: string; path: string; props: Record<string, unknown>; id?: string; className?: string }): EngineEvaluation;
  /** Run one component method for an event that happened in its template. */
  componentDeliver(input: { key: string; handler: string; event: Record<string, unknown> }): EngineEvaluation;
  componentUnmount(key: string): EngineEvaluation;
  /** Drop every component instance that belongs to a page. */
  unmountPageComponents(pageId: string): EngineEvaluation;
  /** Answer a `bridge.request`; the id is the one the SDK generated. */
  respond(id: string, response: { ok: true; result?: unknown } | { ok: false; error: { code: string; message: string } }): EngineEvaluation;
  /** Push the resolved theme to `wx.onThemeChange` listeners inside the engine. */
  setTheme(theme: ResolvedTheme): EngineEvaluation;
  /** Push one host audio interruption to the `wx.onAudioInterruption*` listeners. */
  audioInterruption(begin: boolean): EngineEvaluation;
  /** Push one mDNS discovery event to the `wx.onLocalService*` listeners. */
  localServiceEvent(event: LocalServiceEventName, data: Record<string, unknown>): EngineEvaluation;
  /** Deliver one task event (progress, socket open/message/close/error) to the engine. */
  taskEvent(taskId: string, event: TaskEventName, data: Record<string, unknown>): EngineEvaluation;
  /** Reject every pending call, used on page/app close. */
  rejectCalls(): EngineEvaluation;
}

const MESSAGE_KINDS: readonly SdkMessageKind[] = [
  "page.open",
  "page.setData",
  "page.close",
  "page.show",
  "bridge.request",
  "component.setData",
  "component.event",
  "realtimeLog",
];

const COMPONENT_KEY = /^[A-Za-z0-9_.:#[\]-]{1,200}$/;
const COMPONENT_PATH = /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,255}$/;
const COMPONENT_HANDLER = /^[A-Za-z_$][A-Za-z0-9_$]{0,127}$/;
const PAGE_ID = /^p[0-9]{1,6}$/;

export function createSdkRuntime(options: SdkRuntimeOptions): SdkRuntime {
  const { engine, source, onMessage, onRequest, onSync, allowlist, tabPages, routes, maxPageStack } = options;
  let installed = false;

  const host = {
    currentRoute: "",
    maxPageStack: maxPageStack ?? 10,
    tabPages: tabPages ? [...tabPages] : [],
    routes: routes ? [...routes] : [],
    sync(method: string, paramsJson: string): string {
      if (!onSync) {
        return JSON.stringify({ ok: false, error: { code: "API_UNSUPPORTED", message: "This host has no synchronous API channel." } });
      }
      if (typeof method !== "string" || method.length === 0 || method.length > 128) {
        return JSON.stringify({ ok: false, error: { code: "API_INVALID_ARGUMENT", message: "Invalid synchronous API name." } });
      }
      let params: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(String(paramsJson));
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("params");
        params = parsed as Record<string, unknown>;
      } catch {
        return JSON.stringify({ ok: false, error: { code: "API_INVALID_ARGUMENT", message: "Invalid synchronous API arguments." } });
      }
      try {
        return JSON.stringify(onSync(method, params));
      } catch (cause) {
        return JSON.stringify({ ok: false, error: { code: "API_FAILED", message: String(cause).slice(0, 2048) } });
      }
    },
    emit(json: string): void {
      if (!onMessage) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(json));
      } catch {
        return;
      }
      if (typeof parsed !== "object" || parsed === null) return;
      const record = parsed as Record<string, unknown>;
      if (typeof record.kind !== "string" || !MESSAGE_KINDS.includes(record.kind as SdkMessageKind)) return;
      if (typeof record.payload !== "object" || record.payload === null || Array.isArray(record.payload)) return;
      const payload = record.payload as Record<string, unknown>;
      onMessage?.({ kind: record.kind as SdkMessageKind, payload });

      if (record.kind === "bridge.request") {
        if (typeof payload.id !== "string" || !/^s[0-9]{1,9}$/.test(payload.id)) return;
        if (typeof payload.method !== "string") return;
        if (allowlist && !allowlist.includes(payload.method)) {
          engine.call("__qchatResponse", [
            JSON.stringify({ id: payload.id, ok: false, error: { code: "BRIDGE_UNKNOWN_METHOD", message: "The bridge method is not allowlisted." } }),
          ]);
          return;
        }
        if (typeof payload.params !== "object" || payload.params === null || Array.isArray(payload.params)) return;
        onRequest?.({ id: payload.id, method: payload.method, params: payload.params as Record<string, unknown> });
      }
    },
  };

  const routeStack: string[] = [];
  const loader = createModuleLoader({
    engine,
    source,
    beforeEvaluate(path) {
      // `Page()`/`Component()` read this; a module that is not a page module
      // simply never calls them. A nested require restores the outer route.
      routeStack.push(host.currentRoute);
      host.currentRoute = path.endsWith(".js") ? path.slice(0, -3) : path;
    },
    afterEvaluate() {
      host.currentRoute = routeStack.pop() ?? "";
    },
  });

  function ensureInstalled(): EngineEvaluation | null {
    if (installed) return null;
    engine.defineGlobal("__qchatHost", host);
    const result = engine.evaluate(SDK_SOURCE, "qchat-sdk.js");
    if (result.ok) installed = true;
    return result;
  }

  function after<T>(call: () => EngineEvaluation): EngineEvaluation {
    const setup = ensureInstalled();
    if (setup && !setup.ok) return setup;
    return call();
  }

  /** Report a real module evaluation to the SDK performance buffer. */
  function recordScriptEvaluation(file: string, evaluation: EngineEvaluation): void {
    if (!evaluation.ok) return;
    engine.call("__qchatRecordScript", [
      JSON.stringify({ moduleName: "APP", fileList: [file], duration: evaluation.durationMs }),
    ]);
  }

  return {
    loader,

    install() {
      return ensureInstalled() ?? { ok: true, durationMs: 0 };
    },

    loadApp(entry = "app.js") {
      return after(() => {
        const result = loader.load(entry);
        recordScriptEvaluation(entry, result);
        return result;
      });
    },

    loadPage(route) {
      return after(() => {
        const file = route.endsWith(".js") ? route : `${route}.js`;
        const result = loader.load(file);
        recordScriptEvaluation(file, result);
        return result;
      });
    },

    appLaunch(input) {
      const launch: Record<string, unknown> = { path: input.path, query: input.query ?? {} };
      if (input.exitState !== undefined) {
        launch.exitState = { route: input.exitState.route, data: input.exitState.data };
      }
      return after(() => engine.call("__qchatAppLaunch", [launch]));
    },

    open(route, query, pageId, config, routeEvent) {
      if (!/^p[0-9]{1,6}$/.test(pageId)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid page id."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatOpenPage", [
        route,
        query,
        pageId,
        config ?? {},
        routeEvent ? { ...routeEvent, query: { ...routeEvent.query } } : {},
      ]));
    },

    navigate(kind, route, query, pageId, config, routeEvent) {
      if (!/^p[0-9]{1,6}$/.test(pageId)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid page id."), durationMs: 0 };
      }
      if (kind !== "open" && kind !== "redirect" && kind !== "reLaunch" && kind !== "switchTab") {
        return { ok: false, error: miniAppError("NAVIGATION_INVALID_ROUTE", "Unknown navigation kind."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatNavigate", [
        kind,
        route,
        query,
        pageId,
        config ?? {},
        routeEvent ? { ...routeEvent, query: { ...routeEvent.query } } : {},
      ]));
    },

    routeEvent(name, event) {
      if (!ROUTE_EVENT_NAMES.includes(name)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Unknown route event."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatRouteEvent", [name, JSON.stringify(event)]));
    },

    deliver(event) {
      return after(() => engine.call("__qchatDeliver", [JSON.stringify(event)]));
    },

    pageLifecycle(handler, arg) {
      return after(() => engine.call("__qchatPageLifecycle", [handler, arg ?? {}]));
    },

    saveExitState() {
      return after(() => engine.call("__qchatSaveExitState", []));
    },

    setData(patch) {
      return after(() => engine.call("__qchatSetData", [patch]));
    },

    closePage(pageId) {
      return after(() => engine.call("__qchatClosePage", [pageId]));
    },

    back(delta = 1, routeEventId = "") {
      if (!Number.isSafeInteger(delta) || delta < 1) {
        return { ok: false, error: miniAppError("NAVIGATION_INVALID_ROUTE", "delta must be a positive integer."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatBack", [delta, typeof routeEventId === "string" ? routeEventId : ""]));
    },

    clearTimers() {
      return after(() => engine.call("__qchatClearTimers", []));
    },

    componentMount(input) {
      if (typeof input.key !== "string" || !COMPONENT_KEY.test(input.key)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid component instance key."), durationMs: 0 };
      }
      if (typeof input.path !== "string" || !COMPONENT_PATH.test(input.path) || input.path.includes("..")) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid component path."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatComponentMount", [
        JSON.stringify({
          key: input.key,
          path: input.path,
          props: input.props ?? {},
          ...(typeof input.id === "string" ? { id: input.id } : {}),
          ...(typeof input.className === "string" ? { className: input.className } : {}),
        }),
      ]));
    },

    componentDeliver(input) {
      if (typeof input.key !== "string" || !COMPONENT_KEY.test(input.key)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid component instance key."), durationMs: 0 };
      }
      if (typeof input.handler !== "string" || !COMPONENT_HANDLER.test(input.handler)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid component handler."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatComponentDeliver", [
        JSON.stringify({ key: input.key, handler: input.handler, event: input.event ?? {} }),
      ]));
    },

    componentUnmount(key) {
      if (typeof key !== "string" || !COMPONENT_KEY.test(key)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid component instance key."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatComponentUnmount", [key]));
    },

    unmountPageComponents(pageId) {
      if (typeof pageId !== "string" || !PAGE_ID.test(pageId)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid page id."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatComponentUnmountPage", [pageId]));
    },

    respond(id, response) {
      if (typeof id !== "string" || !/^s[0-9]{1,9}$/.test(id)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid call id."), durationMs: 0 };
      }
      const payload = response.ok
        ? { id, ok: true, result: response.result ?? null }
        : { id, ok: false, error: response.error };
      return after(() => engine.call("__qchatResponse", [JSON.stringify(payload)]));
    },

    rejectCalls() {
      return after(() => engine.call("__qchatRejectCalls", []));
    },

    setTheme(theme) {
      if (theme !== "light" && theme !== "dark") {
        return { ok: false, error: miniAppError("THEME_INVALID_VALUE"), durationMs: 0 };
      }
      return after(() => engine.call("__qchatTheme", [theme]));
    },

    audioInterruption(begin) {
      if (typeof begin !== "boolean") {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "begin must be a boolean."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatAudioInterruption", [begin]));
    },

    localServiceEvent(event, data) {
      if (event !== "found" && event !== "lost" && event !== "resolveFail" && event !== "stop") {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid local service event."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatLocalService", [event, JSON.stringify(data ?? {})]));
    },

    taskEvent(taskId, event, data) {
      if (typeof taskId !== "string" || !/^[udwtp][0-9]{1,6}$/.test(taskId)) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid task id."), durationMs: 0 };
      }
      if (
        event !== "progress" &&
        event !== "headersReceived" &&
        event !== "chunkReceived" &&
        event !== "open" &&
        event !== "message" &&
        event !== "connect" &&
        event !== "listening" &&
        event !== "close" &&
        event !== "error"
      ) {
        return { ok: false, error: miniAppError("BRIDGE_INVALID_MESSAGE", "Invalid task event."), durationMs: 0 };
      }
      return after(() => engine.call("__qchatTaskEvent", [taskId, event, JSON.stringify(data ?? {})]));
    },
  };
}

/** `openType` a route listener sees for each host navigation kind. */
export const ROUTE_OPEN_TYPES: Readonly<Record<NavigationKind, string>> = {
  open: "navigateTo",
  redirect: "redirectTo",
  reLaunch: "reLaunch",
  switchTab: "switchTab",
};

function readRouteQuery(value: unknown): Record<string, string> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const query: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (key.length === 0 || key.length > 128) return null;
    if (typeof raw !== "string" || raw.length > 512) return null;
    query[key] = raw;
  }
  return query;
}

/**
 * Fire `wx.onBeforeAppRoute` for a navigation the host is about to perform and
 * return the effective target. The engine has already validated a rewrite; a
 * failed dispatch leaves the original target in place, so a thrown listener can
 * never block navigation.
 */
export function resolveBeforeAppRoute(
  sdk: SdkRuntime,
  route: string,
  query: Record<string, string>,
  openType: string,
  routeEventId: string,
): RouteEventContext {
  const context: RouteEventContext = {
    path: `/${route.replace(/^\/+/, "")}`,
    query: { ...query },
    openType,
    routeEventId,
  };
  const result = sdk.routeEvent("beforeAppRoute", context);
  if (!result.ok || typeof result.value !== "object" || result.value === null) return context;
  const value = result.value as Record<string, unknown>;
  const path = typeof value.path === "string" && value.path.length > 0 ? value.path : context.path;
  const rewritten = readRouteQuery(value.query);
  return {
    ...context,
    path: path.startsWith("/") ? path : `/${path}`,
    query: rewritten ?? context.query,
  };
}

/** A route event path (`/pages/A/A`) as the package route (`pages/A/A`). */
export function routeEventRoute(context: RouteEventContext): string {
  return context.path.replace(/^\/+/, "");
}
