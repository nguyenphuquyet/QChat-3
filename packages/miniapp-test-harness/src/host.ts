/**
 * Sample host: the Node stand-in for the Android/iOS container.
 *
 * It wires the real pieces together in the same order the device will:
 * the isolated engine runs the sample's JavaScript, the SDK turns `Page`,
 * `setData`, `wx.*` and events into messages, the compiler turns WXML into a
 * typed render tree, the View Runtime draws it through a DOM adapter, and the
 * API host answers navigation, storage, network, UI and system information.
 * A tap is delivered to the engine, `setData` returns as a full data snapshot,
 * and only the changed paths are patched into the view.
 */

import {
  PERMISSIONS,
  NAVIGATOR_EVENT_HANDLER,
  PAGE_META_EVENT_HANDLER,
  TAB_BAR_EVENT_HANDLER,
  bridgeMethodAllowlist,
  diffRenderTree,
  isPageViewLifecycle,
  type DomAdapter,
  type EventBinding,
  type NavigatorRequest,
  type PageMeta,
  type Permission,
  type PermissionState,
  type RenderNode,
  type RenderOp,
  type ResolvedTheme,
  type RuntimeIdentity,
  type ViewCommand,
  type ViewCommandReply,
  type ViewEvent,
  validateNavigatorRequest,
  validatePageMeta,
} from "@qchat/miniapp-contracts";
import {
  formatDiagnostic,
  renderWxml,
  type ComponentRenderRequest,
} from "@qchat/miniapp-compiler";
import {
  MemoryStorageAdapter,
  createApiHost,
  createNavigationController,
  createNodeEngine,
  createSdkRuntime,
  invokeWxsEvent,
  parseRouteUrl,
  wxsEventDetail,
  type ApiHost,
  type ClipboardAdapter,
  type EngineEvaluation,
  type LocationAdapter,
  type LoginAdapter,
  type MdnsAdapter,
  type MediaAdapter,
  type NetworkAdapter,
  type ScannerAdapter,
  type SocketAdapter,
  type StorageAdapter,
  type TaskEventName,
  type ThemeControl,
  type TransferAdapter,
  type FileSystemAdapter,
  type FileSystemSyncAdapter,
} from "@qchat/miniapp-service-runtime";
import {
  MemoryDomAdapter,
  createViewRenderer,
  createWxsRuntime,
  type WxsRuntime,
} from "@qchat/miniapp-view-runtime";
import { SampleError, type CompiledPage, type SamplePackage } from "./sample.js";

/** One API call as the inspector sees it: method, arguments, result, timing. */
export interface ApiCallSample {
  id: string;
  /** `wx.*` method, or `host.<event>` for a host event result. */
  method: string;
  params: Record<string, unknown>;
  /** Milliseconds between the request and its response (sync calls are ~0). */
  durationMs: number;
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  /** The permission that refused the call, when the failure was a permission. */
  permission?: Permission;
  at: number;
}

/** One render or patch, with its cost and size. */
export interface RenderSample {
  pageId: string;
  route: string;
  kind: "render" | "patch";
  durationMs: number;
  /** Nodes in the produced tree. */
  nodes: number;
  /** Patch operations (0 for a full render). */
  ops: number;
  at: number;
}

/** Running totals the inspector shows above the render log. */
export interface RenderStats {
  renders: number;
  patches: number;
  lastRenderMs: number;
  totalRenderMs: number;
  lastPatchMs: number;
  totalPatchMs: number;
  lastNodes: number;
  lastOps: number;
}

export interface SampleHostOptions {
  /** Defaults to an in-memory adapter; a device supplies the WebView adapter. */
  dom?: DomAdapter;
  /**
   * Draws the tree somewhere other than `dom`. The desktop simulator supplies a
   * view that forwards each render to its iframe; the device supplies nothing
   * and the local renderer draws through `dom`.
   */
  view?: HostView;
  /** The host appearance, used only when the sample declares `auto`. */
  hostTheme?: ResolvedTheme;
  /** Defaults to in-memory storage; a device supplies durable storage. */
  storage?: StorageAdapter;
  /** No default: `wx.request` is unsupported until the host provides one. */
  network?: NetworkAdapter;
  domains?: readonly string[];
  systemInfo?: Readonly<Record<string, unknown>>;
  identity?: RuntimeIdentity;
  storageQuotaBytes?: number;
  requestTimeoutMs?: number;
  /** Capsule rectangle, as the device host measured it. */
  menuButton?: Readonly<Record<string, number>>;
  /** Battery state the host measured; absent means the API is unsupported. */
  batteryInfo?: Readonly<Record<string, unknown>>;
  /** Permission state of this app; prompted permissions are denied when absent. */
  permission?: (permission: Permission) => PermissionState;
  clipboard?: ClipboardAdapter;
  media?: MediaAdapter;
  scanner?: ScannerAdapter;
  location?: LocationAdapter;
  transfer?: TransferAdapter;
  sockets?: SocketAdapter;
  mdns?: MdnsAdapter;
  files?: FileSystemAdapter;
  filesSync?: FileSystemSyncAdapter;
  login?: LoginAdapter;
  /** Console sink for the package's `console.*`; the simulator shows it. */
  onConsole?: (level: "log" | "warn" | "error", args: unknown[]) => void;
  /** Observation hook: fires for every view event, before it is routed. */
  onEvent?: (event: ViewEvent) => void;
  /** Observation hook: the API host emitted a typed UI event (toast, modal). */
  onHostEvent?: (event: HostEvent) => void;
  /** Observation hook: one API call finished (inspector log). */
  onApi?: (sample: ApiCallSample) => void;
  /** Observation hook: one full render or one patch finished (inspector log). */
  onRender?: (sample: RenderSample) => void;
}

/**
 * The host's view seam. The default implementation draws through a `DomAdapter`;
 * the desktop simulator forwards the same calls to a real `@qchat/miniapp-view-web`
 * instance in an iframe. A renderer never compiles WXML and never sees page data.
 */
export interface HostView {
  /** First full tree for a page, with the page's compiled CSS already applied. */
  render(pageId: string, route: string, tree: RenderNode, theme: ResolvedTheme): void;
  /** Path operations for the current page. */
  patch(pageId: string, route: string, ops: readonly RenderOp[], theme: ResolvedTheme): void;
  /** The host or package changed the resolved theme; the tree does not change. */
  setTheme(theme: ResolvedTheme): void;
  /** Run one command inside the live view (canvas, camera, map, selector query). */
  command?(command: ViewCommand): Promise<ViewCommandReply>;
  /**
   * Deliver a host command that needs no reply. The `<navigator>` result uses
   * this path so it never waits for a `view.command` reply that does not exist.
   */
  notify?(command: ViewCommand): void;
  destroy(): void;
}

export interface HostEvent {
  event: string;
  payload: Record<string, unknown>;
}

export interface SampleHost {
  readonly sample: SamplePackage;
  readonly dom: DomAdapter;
  readonly view: HostView;
  readonly api: ApiHost;
  /** Typed UI events the API host emitted (toast, loading, modal). */
  readonly events: readonly HostEvent[];
  /** Compile/launch the first page. Call once. */
  launch(route?: string, query?: Record<string, string>): void;
  /** Open another declared route (the simulator's route picker). */
  navigate(route: string, query?: Record<string, string>): void;
  /** Deliver one view event to the page handler in the engine. */
  dispatch(event: ViewEvent): void;
  /** Resolve a modal/action-sheet result through the same API host as the device. */
  hostEvent(value: unknown): { ok: boolean; message?: string };
  data(): Record<string, unknown>;
  /** The current render tree, exactly as the view received it. */
  tree(): RenderNode | null;
  /** Render and patch counts and timings since launch. */
  renderStats(): RenderStats;
  route(): string | null;
  /** Routes in the engine stack, bottom first. */
  pageStack(): string[];
  theme(): ResolvedTheme | null;
  /** Metadata the current page's `<page-meta>` reported, or null. */
  pageMeta(): PageMeta | null;
  /** Change the host appearance; a page that declares `auto` follows it. */
  setHostTheme(theme: ResolvedTheme): void;
  close(): void;
}

const DEFAULT_IDENTITY: RuntimeIdentity = {
  appId: "qchat.sample",
  appVersion: "1.0.0",
  sessionId: "sample",
  runtimeVersion: "0.1.0",
  baseLibraryVersion: "3.18.1",
};

interface OpenPage {
  page: CompiledPage;
  data: Record<string, unknown>;
}

interface ComponentInstanceRecord {
  pageId: string;
  events: Record<string, EventBinding>;
  dataset: Record<string, string>;
  id: string;
  tag: string;
}

interface PendingComponentEvent {
  key: string;
  name: string;
  detail: Record<string, unknown>;
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new SampleError(`${what}: expected an object`);
  }
  return structuredClone(value) as Record<string, unknown>;
}

function ensure(step: EngineEvaluation, what: string): void {
  if (!step.ok) throw new SampleError(`${what}: ${step.error?.message ?? "unknown engine error"}`);
}

function resolveTheme(declared: unknown, host: ResolvedTheme): ResolvedTheme {
  if (declared === "dark") return "dark";
  if (declared === "auto") return host;
  return "light";
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function countNodes(tree: RenderNode | null): number {
  if (tree === null) return 0;
  if (tree.type === "text") return 1;
  let total = 1;
  for (const child of tree.children) total += countNodes(child);
  return total;
}

/** The permission named by an `API_PERMISSION_DENIED` message, if any. */
function permissionFromError(error: { code: string; message: string }): Permission | undefined {
  if (error.code !== "API_PERMISSION_DENIED") return undefined;
  const match = /"([a-zA-Z]+)"/.exec(error.message);
  if (!match) return undefined;
  const name = match[1];
  return (PERMISSIONS as readonly string[]).includes(name) ? (name as Permission) : undefined;
}

/** The default view: draw through the supplied DOM adapter, as the device does. */
function elementClassList(node: RenderNode): string[] {
  if (node.type !== "element") return [];
  const value = node.props.class;
  return typeof value === "string" ? value.split(/\s+/).filter((part) => part.length > 0) : [];
}

/** True when one compound selector (`view.a#b`) matches the element itself. */
function matchesCompound(node: RenderNode, compound: string): boolean {
  if (node.type !== "element") return false;
  let rest = compound;
  const tagMatch = /^([A-Za-z][A-Za-z0-9-]*|\*)/.exec(rest);
  if (tagMatch) {
    const tag = tagMatch[1];
    rest = rest.slice(tag.length);
    if (tag !== "*" && node.tag !== tag) return false;
  }
  const id = /#([A-Za-z0-9_-]+)/.exec(rest);
  if (id) {
    if (node.props.id !== id[1]) return false;
    rest = rest.replace(id[0], "");
  }
  const classes = elementClassList(node);
  for (const match of rest.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
    if (!classes.includes(match[1])) return false;
  }
  return true;
}

/** Compare a descendant selector (`wx-view .probe`) with one node. */
function matchesSelector(node: RenderNode, selector: string, ancestors: RenderNode[]): boolean {
  for (const group of selector.split(",")) {
    const parts = group.trim().split(/\s+/).filter((part) => part.length > 0);
    if (parts.length > 0 && matchesSelectorGroup(node, parts, ancestors)) return true;
  }
  return false;
}

function matchesSelectorGroup(node: RenderNode, parts: string[], ancestors: RenderNode[]): boolean {
  if (!matchesCompound(node, parts[parts.length - 1])) return false;
  let ancestorIndex = ancestors.length - 1;
  for (let partIndex = parts.length - 2; partIndex >= 0; partIndex -= 1) {
    let found = false;
    while (ancestorIndex >= 0) {
      const ancestor = ancestors[ancestorIndex];
      ancestorIndex -= 1;
      if (matchesCompound(ancestor, parts[partIndex])) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

/**
 * Query the rendered tree. The real WebView asks the DOM; the headless harness
 * has no layout engine, so it walks the validated tree instead and reports the
 * logical fields (id, class, dataset, canvas node) with zero geometry.
 */
function queryRenderTree(node: RenderNode | null, selector: string, all: boolean, fields: Record<string, unknown>): Record<string, unknown>[] {
  if (node === null) return [];
  const matches: RenderNode[] = [];
  const visit = (current: RenderNode, ancestors: RenderNode[]): void => {
    if (current.type !== "element") return;
    if (matchesSelector(current, selector, ancestors)) matches.push(current);
    const next = [...ancestors, current];
    for (const child of current.children) visit(child, next);
  };
  visit(node, []);
  const selected = all ? matches : matches.slice(0, 1);
  return selected.map((item) => describeRenderNode(item, fields));
}

function describeRenderNode(node: RenderNode, fields: Record<string, unknown>): Record<string, unknown> {
  if (node.type !== "element") return {};
  const result: Record<string, unknown> = {};
  if (fields.id === true) result.id = typeof node.props.id === "string" ? node.props.id : "";
  if (fields.dataset === true) result.dataset = node.dataset ?? {};
  if (fields.rect === true || fields.size === true) {
    result.left = 0;
    result.top = 0;
    result.right = 0;
    result.bottom = 0;
    result.width = 0;
    result.height = 0;
  }
  if (fields.scrollOffset === true) {
    result.scrollLeft = 0;
    result.scrollTop = 0;
  }
  if (fields.node === true) {
    if (node.tag === "wx-canvas") {
      result.tag = "canvas";
      const canvasId = node.props["canvas-id"];
      if (typeof canvasId === "string") result.canvasId = canvasId;
    } else {
      result.tag = node.tag;
    }
  }
  return result;
}

function createLocalView(
  dom: DomAdapter,
  onEvent: (event: ViewEvent) => void,
  currentTree: () => RenderNode | null,
): HostView {
  const renderer = createViewRenderer(dom, { onEvent });
  return {
    render(_pageId, _route, tree, theme) {
      renderer.render(tree);
      renderer.setTheme(theme);
    },
    patch(_pageId, _route, ops) {
      if (ops.length > 0) renderer.patch(ops);
    },
    setTheme(theme) {
      renderer.setTheme(theme);
    },
    command(command) {
      if (command.tag === "query") {
        const params = command.params as Record<string, unknown>;
        if (params.viewport === true) {
          return Promise.resolve({
            commandId: command.commandId,
            ok: true,
            result: { items: [describeRenderNode({ type: "element", tag: "wx-view", props: {}, children: [] }, { rect: true, size: true, scrollOffset: true })] },
          });
        }
        const selector = typeof params.selector === "string" ? params.selector : "";
        const fields = typeof params.fields === "object" && params.fields !== null ? params.fields as Record<string, unknown> : {};
        return Promise.resolve({
          commandId: command.commandId,
          ok: true,
          result: { items: queryRenderTree(currentTree(), selector, params.all === true, fields) },
        });
      }
      return Promise.resolve({
        commandId: command.commandId,
        ok: false,
        error: { code: "VIEW_COMMAND_UNSUPPORTED", message: `The headless view has no ${command.tag} backend.` },
      });
    },
    destroy() {
      renderer.destroy();
    },
  };
}

export function createSampleHost(sample: SamplePackage, options: SampleHostOptions = {}): SampleHost {
  const dom = options.dom ?? new MemoryDomAdapter();
  let hostTheme = options.hostTheme ?? "light";
  /** `qchat.setColorScheme` override; `null` means the package declaration wins. */
  let declaredScheme: string | null = null;
  const identity = options.identity ?? DEFAULT_IDENTITY;
  const events: HostEvent[] = [];
  const engine = createNodeEngine({
    ...(options.onConsole ? { onConsole: options.onConsole } : {}),
  });
  const tabPages = readTabPages(sample.app);

  let deliverToService: ((event: ViewEvent) => void) | null = null;
  const view: HostView =
    options.view ??
    createLocalView(dom, (event) => {
      if (deliverToService === null) throw new SampleError("a view event arrived before the SDK was ready");
      deliverToService(event);
    }, () => tree);

  const openPages = new Map<string, OpenPage>();
  let currentPageId: string | null = null;
  let tree: RenderNode | null = null;
  /** Metadata the current page's `<page-meta>` reported. */
  let pageMetaValue: PageMeta | null = null;
  let navigatorAckSeq = 0;
  let started = false;
  let closed = false;
  let apiHost: ApiHost | null = null;
  const pendingCalls = new Map<string, { method: string; params: Record<string, unknown>; startedAt: number }>();
  const renderStats: RenderStats = {
    renders: 0,
    patches: 0,
    lastRenderMs: 0,
    totalRenderMs: 0,
    lastPatchMs: 0,
    totalPatchMs: 0,
    lastNodes: 0,
    lastOps: 0,
  };
  const componentInstances = new Map<string, ComponentInstanceRecord>();
  const loadedModules = new Set<string>();
  const pendingComponentEvents: PendingComponentEvent[] = [];
  const wxsRuntimes = new WeakMap<CompiledPage["wxml"], WxsRuntime>();
  let rendering = false;
  let pendingRerender = false;

  /** One WXS interpreter per compiled page, shared by templates and handlers. */
  function wxsFor(page: CompiledPage): WxsRuntime | null {
    if (!page.wxml.wxs) return null;
    const existing = wxsRuntimes.get(page.wxml);
    if (existing) return existing;
    const runtime = createWxsRuntime(page.wxml.wxs);
    wxsRuntimes.set(page.wxml, runtime);
    return runtime;
  }

  function pageTheme(page: CompiledPage): ResolvedTheme {
    const override = page.config.qxColorScheme;
    if (override === "light" || override === "dark" || override === "auto") {
      return resolveTheme(override, hostTheme);
    }
    return resolveTheme(declaredScheme ?? sample.app.qxColorScheme, hostTheme);
  }

  function currentTheme(): ResolvedTheme {
    const record = currentPageId === null ? undefined : openPages.get(currentPageId);
    return record ? pageTheme(record.page) : resolveTheme(declaredScheme ?? sample.app.qxColorScheme, hostTheme);
  }

  /**
   * `qchat.setColorScheme` (ADR 006 item 2). The host owns the declaration, so
   * the sample host stores the override, re-themes the open page and pushes the
   * resolved value to the engine's `wx.onThemeChange` listeners.
   */
  const themeControl: ThemeControl = {
    setColorScheme(scheme) {
      declaredScheme = scheme;
      const theme = currentTheme();
      const record = currentPageId === null ? undefined : openPages.get(currentPageId);
      if (record) view.setTheme(pageTheme(record.page));
      sdk.setTheme(theme);
      return { ok: true, theme };
    },
  };

  /**
   * Turn page data into a tree. Every custom component in the tree asks the
   * engine for its instance data; the page module never sees the component's
   * markup and the component never sees the page's data.
   */
  function renderPageTree(pageId: string, record: OpenPage): RenderNode {
    const seen = new Set<string>();
    const options = {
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
          const loaded = sdk.loadPage(request.path);
          if (!loaded.ok) {
            throw new SampleError(`component ${request.path}: ${loaded.error?.message ?? "load failed"}`);
          }
          loadedModules.add(request.path);
        }
        const mounted = sdk.componentMount({
          key,
          path: request.path,
          props: request.props,
          ...(typeof request.id === "string" ? { id: request.id } : {}),
          ...(typeof request.className === "string" ? { className: request.className } : {}),
        });
        if (!mounted.ok) {
          throw new SampleError(`component ${request.path}: ${mounted.error?.message ?? "mount failed"}`);
        }
        const value = mounted.value as { ok?: boolean; data?: unknown; message?: string } | undefined;
        if (!value || value.ok !== true || typeof value.data !== "object" || value.data === null) {
          throw new SampleError(`component ${request.path}: ${value?.message ?? "no instance data"}`);
        }
        return value.data as Record<string, unknown>;
      },
      componentHandler(request: { path: string; instanceKey: string; handler: string }): string {
        return `component:${pageId}:${request.instanceKey}:${request.handler}`;
      },
      ...(wxsFor(record.page) ? { wxs: wxsFor(record.page)! } : {}),
    };
    const result = renderWxml(record.page.wxml, record.data, options);
    if (!result.ok) {
      const first = result.diagnostics[0];
      throw new SampleError(`render: ${first ? formatDiagnostic(first) : "invalid render tree"}`);
    }
    // A component that the new tree no longer contains is unmounted, so a
    // stale instance cannot deliver an event into the page.
    for (const [key, entry] of componentInstances) {
      if (entry.pageId === pageId && !seen.has(key)) {
        sdk.componentUnmount(key);
        componentInstances.delete(key);
      }
    }
    return result.value;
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

  function renderFull(pageId: string): void {
    const record = openPages.get(pageId);
    if (!record) throw new SampleError(`render for an unopened page ${pageId}`);
    // A page transition starts with no metadata; the new page's <page-meta>
    // reports after it connects.
    if (currentPageId !== pageId) pageMetaValue = null;
    rendering = true;
    const startedAt = now();
    try {
      const next = renderPageTree(pageId, record);
      currentPageId = pageId;
      tree = next;
      view.render(pageId, record.page.route, tree, pageTheme(record.page));
      const durationMs = now() - startedAt;
      const nodes = countNodes(tree);
      renderStats.renders += 1;
      renderStats.lastRenderMs = durationMs;
      renderStats.totalRenderMs += durationMs;
      renderStats.lastNodes = nodes;
      renderStats.lastOps = 0;
      options.onRender?.({
        pageId,
        route: record.page.route,
        kind: "render",
        durationMs,
        nodes,
        ops: 0,
        at: Date.now(),
      });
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
    const startedAt = now();
    try {
      const next = renderPageTree(pageId, record);
      const ops = diffRenderTree(tree, next);
      tree = next;
      if (ops.length > 0) view.patch(pageId, record.page.route, ops, pageTheme(record.page));
      const durationMs = now() - startedAt;
      const nodes = countNodes(tree);
      renderStats.patches += 1;
      renderStats.lastPatchMs = durationMs;
      renderStats.totalPatchMs += durationMs;
      renderStats.lastNodes = nodes;
      renderStats.lastOps = ops.length;
      options.onRender?.({
        pageId,
        route: record.page.route,
        kind: "patch",
        durationMs,
        nodes,
        ops: ops.length,
        at: Date.now(),
      });
    } finally {
      rendering = false;
      flushPending();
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

  const sdk = createSdkRuntime({
    engine,
    source: { read: (path) => sample.read(path) },
    allowlist: bridgeMethodAllowlist(),
    tabPages,
    routes: sample.app.pages,
    maxPageStack: 10,
    onRequest(request) {
      if (apiHost === null) throw new SampleError("an API request arrived before the API host was ready");
      pendingCalls.set(request.id, {
        method: request.method,
        params: request.params,
        startedAt: now(),
      });
      apiHost.handle(request);
    },
    onSync(method, params) {
      if (apiHost === null) return { ok: false, error: { code: "API_UNSUPPORTED", message: "The API host is not ready." } };
      const startedAt = now();
      const response = apiHost.handleSync(method, params);
      const sample: ApiCallSample = {
        id: "",
        method,
        params: { ...params },
        durationMs: now() - startedAt,
        ok: response.ok,
        at: Date.now(),
      };
      if (!response.ok) {
        sample.errorCode = response.error.code;
        sample.errorMessage = response.error.message;
        const permission = permissionFromError(response.error);
        if (permission) sample.permission = permission;
      }
      options.onApi?.(sample);
      return response;
    },
    onMessage(message) {
      // A page may settle an old Promise after close (the conformance probe and
      // the Studio stop button both close while work is in flight). Late
      // messages must be ignored, not crash the process with "patch before
      // render" against a torn-down view.
      if (closed) return;
      if (message.kind === "page.open" || message.kind === "page.show") {
        const pageId = message.payload.pageId;
        const route = message.payload.route;
        if (typeof pageId !== "string" || typeof route !== "string") throw new SampleError(`${message.kind} without a page`);
        const compiled = sample.pages.get(route);
        if (!compiled) throw new SampleError(`${message.kind} for an uncompiled route ${route}`);
        openPages.set(pageId, { page: compiled, data: record(message.payload.data, `${message.kind} data`) });
        renderFull(pageId);
      } else if (message.kind === "page.setData") {
        const pageId = message.payload.pageId;
        if (typeof pageId !== "string") throw new SampleError("page.setData without a page");
        const existing = openPages.get(pageId);
        if (!existing) return;
        existing.data = record(message.payload.data, "page.setData data");
        renderPatch(pageId);
      } else if (message.kind === "page.close") {
        const pageId = message.payload.pageId;
        if (typeof pageId !== "string") throw new SampleError("page.close without a page");
        sdk.unmountPageComponents(pageId);
        for (const [key, entry] of componentInstances) {
          if (entry.pageId === pageId) componentInstances.delete(key);
        }
        openPages.delete(pageId);
        if (currentPageId === pageId) {
          currentPageId = null;
          tree = null;
          pageMetaValue = null;
        }
      } else if (message.kind === "component.setData") {
        const key = message.payload.key;
        if (typeof key !== "string") throw new SampleError("component.setData without a key");
        if (rendering) {
          pendingRerender = true;
        } else if (currentPageId !== null) {
          renderPatch(currentPageId);
        }
      } else if (message.kind === "component.event") {
        const key = message.payload.key;
        const name = message.payload.name;
        if (typeof key !== "string" || typeof name !== "string") {
          throw new SampleError("component.event is malformed");
        }
        const entry: PendingComponentEvent = {
          key,
          name,
          detail: record(message.payload.detail ?? {}, "component.event detail"),
        };
        if (rendering) pendingComponentEvents.push(entry);
        else deliverComponentEvent(entry);
      }
    },
  });

  const navigation = createNavigationController({
    sdk,
    routes: sample.app.pages,
    tabPages,
    pageConfig: (route) => sample.pages.get(route)?.config,
  });

  apiHost = createApiHost({
    identity,
    navigation,
    routes: sample.app.pages,
    tabPages,
    respond: (id, response) => {
      // An adapter may finish after the page closed (a request timeout, a
      // cancelled modal). The engine is gone, so the result has nowhere to go.
      if (closed) return;
      ensure(sdk.respond(id, response), "respond to an API call");
      const pending = pendingCalls.get(id);
      if (!pending) return;
      pendingCalls.delete(id);
      const sample: ApiCallSample = {
        id,
        method: pending.method,
        params: pending.params,
        durationMs: now() - pending.startedAt,
        ok: response.ok,
        at: Date.now(),
      };
      if (!response.ok) {
        sample.errorCode = response.error.code;
        sample.errorMessage = response.error.message;
        const permission = permissionFromError(response.error);
        if (permission) sample.permission = permission;
      }
      options.onApi?.(sample);
    },
    storage: options.storage ?? new MemoryStorageAdapter(),
    network: options.network,
    domains: options.domains,
    storageQuotaBytes: options.storageQuotaBytes,
    requestTimeoutMs: options.requestTimeoutMs,
    systemInfo: options.systemInfo,
    theme: currentTheme,
    menuButton: options.menuButton,
    batteryInfo: options.batteryInfo,
    permission: options.permission,
    themeControl,
    clipboard: options.clipboard,
    media: options.media,
    scanner: options.scanner,
    location: options.location,
    transfer: options.transfer,
    sockets: options.sockets,
    mdns: options.mdns,
    files: options.files,
    filesSync: options.filesSync,
    login: options.login,
    onViewCommand: view.command ? (command) => view.command!(command) : undefined,
    notifyTask(taskId, event, data) {
      ensure(sdk.taskEvent(taskId, event as TaskEventName, data), `task ${event}`);
    },
    notifyLocalService(event, data) {
      ensure(sdk.localServiceEvent(event as "found" | "lost" | "resolveFail" | "stop", data), `local service ${event}`);
    },
    emit(event, payload) {
      const entry: HostEvent = { event, payload: structuredClone(payload) };
      events.push(entry);
      options.onHostEvent?.(entry);
    },
  });

  /** `<page-meta>` reported a snapshot (or null when its page is gone). */
  function applyPageMetaEvent(detail: Record<string, unknown>): void {
    if (!("meta" in detail)) throw new SampleError("a page-meta event needs a snapshot");
    if (detail.meta === null) {
      pageMetaValue = null;
      return;
    }
    if (!validatePageMeta(detail.meta)) throw new SampleError("the page-meta snapshot is invalid");
    pageMetaValue = structuredClone(detail.meta);
  }

  /** `<navigator>` asked the host to route a tap; the result is the real one. */
  function applyNavigatorEvent(detail: Record<string, unknown>): void {
    const requestId = typeof detail.requestId === "string" ? detail.requestId : "";
    if (!/^n[0-9]{1,9}$/.test(requestId)) return;
    const request: NavigatorRequest = {
      url: typeof detail.url === "string" ? detail.url : "",
      openType: detail.openType as NavigatorRequest["openType"],
      delta: typeof detail.delta === "number" ? detail.delta : 1,
      target: (detail.target ?? "self") as NavigatorRequest["target"],
    };
    let result: { ok: true } | { ok: false; error: { code: string; message: string } };
    if (!validateNavigatorRequest(request)) {
      result = { ok: false, error: { code: "API_INVALID_ARGUMENT", message: "The navigator request is invalid." } };
    } else if (request.target !== "self") {
      result = { ok: false, error: { code: "API_UNSUPPORTED", message: 'target="miniProgram" is not available in QChat.' } };
    } else if (request.openType === "navigateBack") {
      const step = navigation.back(request.delta);
      result = step.ok
        ? { ok: true }
        : {
            ok: false,
            error: {
              code: step.error?.code ?? "NAVIGATION_INVALID_ROUTE",
              message: step.error?.message ?? "Cannot go back.",
            },
          };
    } else {
      const parsed = parseRouteUrl(request.url, new Set(sample.pages.keys()));
      if (!parsed.ok) {
        result = { ok: false, error: { code: parsed.error.code, message: parsed.error.message } };
      } else if (request.openType === "switchTab" && Object.keys(parsed.value.query).length > 0) {
        result = { ok: false, error: { code: "NAVIGATION_INVALID_ROUTE", message: "switchTab does not accept a query." } };
      } else {
        const kind =
          request.openType === "redirect"
            ? "redirect"
            : request.openType === "switchTab"
              ? "switchTab"
              : request.openType === "reLaunch"
                ? "reLaunch"
                : "open";
        const step = navigation.to(kind, parsed.value.route, parsed.value.query);
        result = step.ok
          ? { ok: true }
          : {
              ok: false,
              error: {
                code: step.error?.code ?? "NAVIGATION_INVALID_ROUTE",
                message: step.error?.message ?? "navigation failed",
              },
            };
      }
    }
    navigatorAckSeq += 1;
    view.notify?.({
      commandId: `c${navigatorAckSeq}`,
      tag: "navigator",
      target: requestId,
      command: "result",
      params: result.ok ? { ok: true } : { ok: false, error: result.error },
    });
  }

  /** The host-drawn tab bar's declared items, or none for a custom tab bar. */
  function tabBarItems(): { route: string; text: string }[] {
    const tabBar = sample.app.tabBar;
    if (typeof tabBar !== "object" || tabBar === null || Array.isArray(tabBar)) return [];
    const config = tabBar as Record<string, unknown>;
    if (config.custom === true) return [];
    const list = Array.isArray(config.list) ? config.list : [];
    const items: { route: string; text: string }[] = [];
    for (const entry of list.slice(0, 16)) {
      if (typeof entry !== "object" || entry === null) continue;
      const raw = entry as Record<string, unknown>;
      const route = typeof raw.pagePath === "string" ? raw.pagePath.replace(/^\/+/, "") : "";
      if (route === "" || route.includes("..")) continue;
      items.push({ route, text: typeof raw.text === "string" ? raw.text.slice(0, 128) : "" });
    }
    return items;
  }

  /** A tap on the tab bar switches through the one engine, then fires onTabItemTap. */
  function applyTabBarEvent(detail: Record<string, unknown>): void {
    const items = tabBarItems();
    if (items.length === 0) throw new SampleError("this app has no host tab bar");
    const index = typeof detail.index === "number" ? detail.index : -1;
    const item = Number.isSafeInteger(index) && index >= 0 ? items[index] : undefined;
    if (!item) throw new SampleError("the tab index is out of range");
    const current = currentPageId === null ? null : openPages.get(currentPageId)?.page.route ?? null;
    if (current !== item.route) {
      const step = navigation.to("switchTab", item.route, {});
      if (!step.ok) throw new SampleError(`switchTab ${item.route}: ${step.error?.message ?? "navigation failed"}`);
    }
    ensure(sdk.pageLifecycle("onTabItemTap", { index, pagePath: item.route, text: item.text }), "onTabItemTap");
  }

  /**
   * Route one view event. A handler inside a component template is namespaced
   * by the compiler (`component:<page>:<instance>:<method>`); it belongs to the
   * component instance, not to the page. Everything else is a page handler.
   */
  function routeEvent(event: ViewEvent): void {
    // <page-meta> and <navigator> are components, not page handlers. Their
    // reserved events never reach `sdk.deliver`.
    if (event.handler === PAGE_META_EVENT_HANDLER) {
      applyPageMetaEvent(event.detail);
      return;
    }
    if (event.handler === NAVIGATOR_EVENT_HANDLER) {
      applyNavigatorEvent(event.detail);
      return;
    }
    if (event.handler === TAB_BAR_EVENT_HANDLER) {
      applyTabBarEvent(event.detail);
      return;
    }
    if (isPageViewLifecycle(event.handler)) {
      ensure(sdk.pageLifecycle(event.handler, event.detail), `page lifecycle ${event.handler}`);
      return;
    }
    options.onEvent?.(structuredClone(event));
    if (event.handler.startsWith("wxs:")) {
      const page = currentPageId === null ? undefined : openPages.get(currentPageId);
      const runtime = page ? wxsFor(page.page) : null;
      if (!runtime) throw new SampleError(`no WXS runtime for ${event.handler}`);
      try {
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
      } catch (cause) {
        throw new SampleError(`WXS handler ${event.handler}: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
      return;
    }
    if (event.handler.startsWith("component:")) {
      const parts = event.handler.split(":");
      if (parts.length < 4) throw new SampleError(`malformed component handler ${event.handler}`);
      const pageId = parts[1];
      const instanceKey = parts[2];
      const handler = parts.slice(3).join(":");
      const delivered = sdk.componentDeliver({ key: `${pageId}:${instanceKey}`, handler, event: { ...event } });
      ensure(delivered, `component handler ${handler}`);
      const value = delivered.value as { ok?: boolean; code?: string; message?: string } | undefined;
      if (value && value.ok === false) {
        throw new SampleError(`component handler ${handler}: ${value.code ?? value.message ?? "failed"}`);
      }
      return;
    }
    ensure(sdk.deliver({ ...event }), `handler ${event.handler}`);
  }

  deliverToService = (event) => {
    routeEvent(event);
  };

  function start(): void {
    if (started) return;
    ensure(sdk.install(), "install the SDK");
    ensure(sdk.loadApp("app.js"), "load app.js");
    started = true;
  }

  return {
    sample,
    dom,
    view,
    api: apiHost,
    events,

    launch(routeName = sample.app.pages[0], query = {}) {
      if (closed) throw new SampleError("the sample host is closed");
      if (currentPageId !== null) throw new SampleError("the sample host is already launched");
      if (!sample.pages.has(routeName)) throw new SampleError(`unknown page ${routeName}`);
      start();
      ensure(sdk.appLaunch({ path: routeName, query }), "App.onLaunch");
      const result = navigation.to("open", routeName, query);
      if (!result.ok) throw new SampleError(`open ${routeName}: ${result.error?.message ?? "navigation failed"}`);
    },

    navigate(routeName, query = {}) {
      if (closed) throw new SampleError("the sample host is closed");
      if (!started) throw new SampleError("navigate before launch");
      if (!sample.pages.has(routeName)) throw new SampleError(`unknown page ${routeName}`);
      // Prefer replace; a tab page needs `switchTab`; a page with a navigation
      // guard may only accept `navigateTo`. The simulator's picker tries all.
      let lastError: string | undefined;
      for (const kind of ["redirect", "switchTab", "open"] as const) {
        const result = navigation.to(kind, routeName, query);
        if (result.ok) return;
        lastError = result.error?.message;
      }
      throw new SampleError(`navigate ${routeName}: ${lastError ?? "navigation failed"}`);
    },

    dispatch(event) {
      if (closed) throw new SampleError("the sample host is closed");
      if (deliverToService === null) throw new SampleError("dispatch before the SDK is ready");
      if (currentPageId === null) throw new SampleError("dispatch before launch");
      routeEvent(event);
    },

    hostEvent(value) {
      const error = apiHost === null ? null : apiHost.handleHostEvent(value);
      const source = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
      const event = typeof source.event === "string" ? source.event : "host.event";
      const payload = typeof source.payload === "object" && source.payload !== null
        ? (source.payload as Record<string, unknown>)
        : {};
      options.onApi?.({
        id: "",
        method: event,
        params: { ...payload },
        durationMs: 0,
        ok: error === null,
        ...(error ? { errorCode: error.code, errorMessage: error.message } : {}),
        at: Date.now(),
      });
      return error ? { ok: false, message: error.message } : { ok: true };
    },

    tree() {
      return tree === null ? null : structuredClone(tree);
    },

    renderStats() {
      return { ...renderStats };
    },

    data() {
      const record = currentPageId === null ? undefined : openPages.get(currentPageId);
      return structuredClone(record?.data ?? {});
    },

    route() {
      const record = currentPageId === null ? undefined : openPages.get(currentPageId);
      return record?.page.route ?? null;
    },

    pageStack() {
      const value = engine.call("getCurrentPages", []);
      if (!value.ok || !Array.isArray(value.value)) return [];
      const routes: string[] = [];
      for (const entry of value.value) {
        if (typeof entry === "object" && entry !== null) {
          const route = (entry as Record<string, unknown>).route;
          if (typeof route === "string") routes.push(route);
        }
      }
      return routes;
    },

    theme() {
      return currentPageId === null ? null : currentTheme();
    },

    pageMeta() {
      return pageMetaValue === null ? null : structuredClone(pageMetaValue);
    },

    setHostTheme(theme) {
      hostTheme = theme;
      const record = currentPageId === null ? undefined : openPages.get(currentPageId);
      if (record) view.setTheme(pageTheme(record.page));
      sdk.setTheme(currentTheme());
    },

    close() {
      if (closed) return;
      closed = true;
      apiHost?.close();
      sdk.clearTimers();
      sdk.rejectCalls();
      view.destroy();
      engine.terminate();
    },
  };
}

function readTabPages(app: SamplePackage["app"]): string[] {
  const tabBar = app.tabBar;
  if (typeof tabBar !== "object" || tabBar === null || Array.isArray(tabBar)) return [];
  const list = (tabBar as Record<string, unknown>).list;
  if (!Array.isArray(list)) return [];
  return list
    .map((entry) => {
      if (typeof entry !== "object" || entry === null) return undefined;
      const pagePath = (entry as Record<string, unknown>).pagePath;
      return typeof pagePath === "string" ? pagePath.replace(/^\/+/, "") : undefined;
    })
    .filter((path): path is string => typeof path === "string" && path.length > 0);
}
