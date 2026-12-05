/**
 * View client for the system WebView.
 *
 * It composes the shared render session and renderer with a browser DOM
 * adapter and the runtime bridge:
 *
 * - the host starts it with the app/session/page binding it issued;
 * - every later message is a bridge event bound to that same triple;
 * - `view.render` applies the first full tree, then path operations; the tree
 *   that starts a page also carries that page's stylesheet;
 * - `view.theme` changes the page root only, never the tree;
 * - `view.destroy` removes the drawn tree and keeps the view open, because the
 *   next page of the same session is drawn by the same WebView;
 * - page events travel back as `view.event`, rejections as `view.error`.
 *
 * The client never compiles WXML, never fetches, and never writes HTML.
 */

import {
  BRIDGE_VERSION,
  MAX_BRIDGE_MESSAGE_BYTES,
  NAVIGATOR_EVENT_HANDLER,
  PAGE_META_EVENT_HANDLER,
  TAB_BAR_EVENT_HANDLER,
  VIEW_COMMAND_EVENT,
  VIEW_COMMAND_REPLY_HANDLER,
  VIEW_CHROME_EVENT,
  VIEW_DESTROY_EVENT,
  VIEW_ERROR_EVENT,
  VIEW_INPUT_EVENT,
  VIEW_READY_EVENT,
  VIEW_RENDER_EVENT,
  VIEW_THEME_EVENT,
  hasOnlyKeys,
  isNonEmptyString,
  isRecord,
  isResolvedTheme,
  miniAppError,
  parseBridgeMessage,
  utf8Length,
  validateNavigatorRequest,
  validatePageMeta,
  validateRenderPayload,
  validateViewChrome,
  validateViewCommand,
  validateViewCommandReply,
  type BridgeBinding,
  type BridgeEvent,
  type MiniAppError,
  type NavigatorRequest,
  type PageMeta,
  type ViewCommand,
  type ViewCommandReply,
  type ViewBackground,
  type ViewEvent,
} from "@qchat/miniapp-contracts";
import { createRenderSession, createViewRenderer, type RenderSession } from "@qchat/miniapp-view-runtime";
import {
  createBrowserDomAdapter,
  packageUrl,
  VIEW_STYLE_ID,
  type BrowserDomAdapter,
  type DomDocumentLike,
  type DomElementLike,
  type DomEventLike,
  type DomNodeLike,
  type DomTextLike,
} from "./dom.js";
import { PULL_DOWN_THRESHOLD, createViewChrome, type ViewChromeController, type ViewToastIcon } from "./chrome.js";

export type ViewClientStatus =
  | "ready"
  | "tree"
  | "ops"
  | "ignored"
  | "theme"
  | "destroyed"
  | "command"
  | "meta"
  | "navigator"
  | "chrome";

export type ViewClientResult =
  | { ok: true; status: ViewClientStatus }
  | { ok: false; error: MiniAppError };

export interface ViewClientOptions {
  document: DomDocumentLike;
  root: DomElementLike;
  binding: BridgeBinding;
  /** The host channel. It must be the origin-bound message listener. */
  send(message: BridgeEvent): void;
  /** The scroll owner; absent falls back to the page root element. */
  window?: {
    scrollTo?: (x: number, y: number) => void;
    scrollX?: number;
    scrollY?: number;
    pageYOffset?: number;
    innerWidth?: number;
    innerHeight?: number;
    /** The browser window emits `scroll`, `resize` and touch gestures; a test fake may omit it. */
    addEventListener?: (type: string, listener: (event: DomEventLike) => void) => void;
    removeEventListener?: (type: string, listener: (event: DomEventLike) => void) => void;
    /** Defined by the components bundle; it builds a detached offscreen canvas. */
    __qchatOffscreenCanvas?: (key: string, width: number, height: number) => unknown;
  };
  now?: () => number;
  maxNodes?: number;
  /**
   * The UserAgent `wx.getRendererUserAgent` reports. Absent reads
   * `globalThis.navigator.userAgent`, which is what a real WebView has.
   */
  userAgent?: string;
}

export interface ViewClient {
  readonly binding: BridgeBinding;
  /** Announce that the page is ready for its first tree. */
  ready(): ViewClientResult;
  /** Apply one host message, as an object or a JSON string. */
  receive(value: unknown): ViewClientResult;
  /**
   * The `<page-meta>` / `<navigator>` hook the components call. Page metadata
   * is applied and forwarded; a navigator tap returns a promise the host
   * resolves with its real result.
   */
  systemEvent(name: string, payload: unknown): unknown;
  /** Remove the tree and close the page. Idempotent. */
  destroy(): ViewClientResult;
  seq(): number;
  pageId(): string | null;
}

const PAGE_ID = /^p[0-9]{1,9}$/;
const BINDING_KEYS = ["appId", "sessionId", "pageId"] as const;

/** A host-issued binding. The page id is the host's `p<n>` allocation. */
export function isViewBinding(value: unknown): value is BridgeBinding {
  if (!isRecord(value)) return false;
  if (!hasOnlyKeys(value, BINDING_KEYS)) return false;
  return (
    isNonEmptyString(value.appId, 128) &&
    isNonEmptyString(value.sessionId, 128) &&
    isNonEmptyString(value.pageId, 128) &&
    PAGE_ID.test(value.pageId)
  );
}

export function createViewClient(options: ViewClientOptions): ViewClient {
  if (!isViewBinding(options.binding)) throw new Error("invalid view binding");

  const binding: BridgeBinding = {
    appId: options.binding.appId,
    sessionId: options.binding.sessionId,
    pageId: options.binding.pageId,
  };
  const adapter: BrowserDomAdapter = createBrowserDomAdapter(options.document, options.root);
  let destroyed = false;
  let transportLost = false;
  /** The `<style>` element that carries the page that is on screen. */
  let styleElement: DomElementLike | null = null;
  /** The `<page-meta>` element that owns the current page's metadata. */
  let activePageMetaToken: string | null = null;
  /** True while the root carries a `page-style` value we set. */
  let pageStyleApplied = false;
  /** Navigator taps waiting for the host's real result, keyed by request id. */
  const pendingNavigations = new Map<string, (outcome: NavigatorOutcome) => void>();
  let navigatorSeq = 0;

  interface NavigatorOutcome {
    ok: boolean;
    errMsg: string;
    error?: { code: string; message: string };
  }

  function send(message: BridgeEvent): boolean {
    if (destroyed || transportLost) return false;
    try {
      options.send(message);
      return true;
    } catch {
      // The host channel is gone (the WebView is closing). Stop sending and
      // reject later messages instead of throwing inside a DOM listener.
      transportLost = true;
      return false;
    }
  }

  function envelope(event: string, payload: Record<string, unknown>): BridgeEvent {
    return {
      v: BRIDGE_VERSION,
      kind: "event",
      appId: binding.appId,
      sessionId: binding.sessionId,
      pageId: binding.pageId,
      event,
      payload,
    };
  }

  function reject(error: MiniAppError): ViewClientResult {
    send(envelope(VIEW_ERROR_EVENT, { code: error.code, message: error.message }));
    return { ok: false, error };
  }

  function closed(message = "The page is closed."): ViewClientResult {
    return { ok: false, error: miniAppError("BRIDGE_PAGE_CLOSED", message) };
  }

  const renderer = createViewRenderer(adapter, {
    now: options.now,
    maxNodes: options.maxNodes,
    onEvent(event: ViewEvent): void {
      send(
        envelope(VIEW_INPUT_EVENT, {
          handler: event.handler,
          type: event.type,
          detail: event.detail,
          dataset: event.dataset,
          ...(event.target ? { target: event.target } : {}),
          ...(event.currentTarget ? { currentTarget: event.currentTarget } : {}),
          ...(event.mark ? { mark: event.mark } : {}),
          catch: event.catch,
          timeStamp: event.timeStamp,
          ...(event.touches ? { touches: event.touches } : {}),
          ...(event.changedTouches ? { changedTouches: event.changedTouches } : {}),
        }),
      );
    },
  });
  const session: RenderSession = createRenderSession(renderer);

  // PHASE 3: WeChat's navigation bar is drawn by this document, not by QChat's
  // Flutter shell. The back affordance routes through the same navigation stack
  // a `<navigator>` tap uses, so a page can never show a dead arrow.
  const chromeController: ViewChromeController = createViewChrome(options.document, options.root, {
    onBack: () =>
      handleNavigator({ url: "", openType: "navigateBack", delta: 1, target: "self" }),
    onHome: (route) =>
      handleNavigator({ url: route, openType: "reLaunch", delta: 1, target: "self" }),
    onTabTap: (index) =>
      send(
        envelope(VIEW_INPUT_EVENT, {
          handler: TAB_BAR_EVENT_HANDLER,
          type: "tab",
          detail: { index },
          dataset: {},
          catch: false,
          timeStamp: options.now ? options.now() : Date.now(),
        }),
      ),
  });

  // Page lifecycles are driven by the scroll owner and the window, not by a
  // WXML binding. The view sends them as `view.event`, and the host calls the
  // page callback with the plain argument (no DOM event wrapper).
  let lastPageScrollTop = 0;
  let reachedBottom = false;
  // Page pull-down. The gesture belongs to the WebView: it draws the indicator
  // and tells the host to call onPullDownRefresh; `wx.stopPullDownRefresh` is the
  // page closing it again.
  const PULL_DOWN_DAMPING = 0.5;
  const PULL_DOWN_MAX = 120;
  let pullDownEnabled = false;
  let pullStartY: number | null = null;
  let pullDistance = 0;
  let pullRefreshing = false;
  const scrollTargetIsWindow =
    options.window !== undefined && typeof options.window.addEventListener === "function";
  const scrollTarget = scrollTargetIsWindow && options.window ? options.window : options.root;

  function pageScrollTop(): number {
    return Math.max(
      0,
      Math.round(options.window?.scrollY ?? options.window?.pageYOffset ?? options.root.scrollTop ?? 0),
    );
  }

  function pageViewportHeight(): number {
    return options.window?.innerHeight ?? options.root.clientHeight ?? 0;
  }

  function pageContentHeight(): number {
    return options.root.scrollHeight ?? options.document.documentElement.scrollHeight ?? 0;
  }

  function sendPageLifecycle(
    handler: "onPageScroll" | "onReachBottom" | "onResize" | "onPullDownRefresh",
    arg: Record<string, unknown>,
  ): void {
    if (destroyed || transportLost || session.pageId() === null) return;
    send(
      envelope(VIEW_INPUT_EVENT, {
        handler,
        type:
          handler === "onReachBottom"
            ? "reachbottom"
            : handler === "onResize"
              ? "resize"
              : handler === "onPullDownRefresh"
                ? "pulldownrefresh"
                : "scroll",
        detail: arg,
        dataset: {},
        catch: false,
        timeStamp: options.now ? options.now() : Date.now(),
      }),
    );
  }

  function handlePageScroll(): void {
    const top = pageScrollTop();
    if (top !== lastPageScrollTop) {
      lastPageScrollTop = top;
      sendPageLifecycle("onPageScroll", { scrollTop: top });
    }
    const content = pageContentHeight();
    const atBottom = content > 0 && top + pageViewportHeight() >= content - 50;
    if (atBottom && !reachedBottom) {
      reachedBottom = true;
      sendPageLifecycle("onReachBottom", {});
    } else if (!atBottom) {
      reachedBottom = false;
    }
  }

  function handlePageResize(): void {
    sendPageLifecycle("onResize", {
      size: {
        windowWidth: options.window?.innerWidth ?? options.root.clientWidth ?? 0,
        windowHeight: options.window?.innerHeight ?? options.root.clientHeight ?? 0,
      },
    });
  }

  function pointY(event: DomEventLike): number | null {
    const touch = event.touches?.[0] ?? event.changedTouches?.[0];
    if (touch && typeof touch.clientY === "number") return touch.clientY;
    return typeof event.clientY === "number" ? event.clientY : null;
  }

  function setPullDown(distance: number, refreshing: boolean): void {
    pullDistance = distance;
    pullRefreshing = refreshing;
    chromeController.setPullDown(distance, refreshing);
  }

  function resetPullDown(): void {
    pullStartY = null;
    setPullDown(0, false);
  }

  function handlePullStart(event: DomEventLike): void {
    if (!pullDownEnabled || pullRefreshing) return;
    const y = pointY(event);
    if (y === null || pageScrollTop() > 0) return;
    pullStartY = y;
  }

  function handlePullMove(event: DomEventLike): void {
    if (!pullDownEnabled || pullRefreshing || pullStartY === null) return;
    if (pageScrollTop() > 0) {
      pullStartY = null;
      setPullDown(0, false);
      return;
    }
    const y = pointY(event);
    if (y === null) return;
    const delta = y - pullStartY;
    if (delta <= 0) {
      setPullDown(0, false);
      return;
    }
    // The indicator follows the finger at half speed, like WeChat's rubber band.
    setPullDown(Math.min(PULL_DOWN_MAX, Math.round(delta * PULL_DOWN_DAMPING)), false);
    event.preventDefault?.();
  }

  function handlePullEnd(): void {
    if (!pullDownEnabled || pullStartY === null) return;
    pullStartY = null;
    if (pullDistance < PULL_DOWN_THRESHOLD) {
      setPullDown(0, false);
      return;
    }
    setPullDown(PULL_DOWN_THRESHOLD, true);
    sendPageLifecycle("onPullDownRefresh", {});
  }

  scrollTarget.addEventListener?.("scroll", handlePageScroll);
  scrollTarget.addEventListener?.("touchstart", handlePullStart);
  scrollTarget.addEventListener?.("touchmove", handlePullMove);
  scrollTarget.addEventListener?.("touchend", handlePullEnd);
  scrollTarget.addEventListener?.("touchcancel", handlePullEnd);
  if (scrollTargetIsWindow) options.window?.addEventListener?.("resize", handlePageResize);

  function applyRender(payload: Record<string, unknown>): ViewClientResult {
    if (!validateRenderPayload(payload)) {
      return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The render payload is invalid."));
    }
    // One WebView draws the whole page stack. The binding names the page the
    // session opened; `wx.navigateTo` and `wx.navigateBack` move the drawn page
    // inside it, and a page transition always starts with a whole tree. Path
    // ops may only continue the page that is already drawn.
    const drawn = session.pageId() ?? binding.pageId;
    if (payload.pageId !== drawn && payload.update.kind !== "tree") {
      return reject(miniAppError("BRIDGE_PAGE_MISMATCH", "The render payload is bound to another page."));
    }
    // A full tree starts a page. Metadata belongs to the page that is drawn, so
    // it is cleared before the new tree connects its own <page-meta>.
    if (payload.update.kind === "tree" && payload.pageId !== session.pageId()) resetPageMeta(false);
    if (payload.update.kind === "tree") {
      lastPageScrollTop = 0;
      reachedBottom = false;
      resetPullDown();
      // Toasts, modals and loaders belong to the page that showed them; a page
      // transition always starts with a whole tree.
      chromeController.hideToast();
      chromeController.hideLoading();
      chromeController.dismissOverlays();
    }
    let status: ViewClientStatus;
    try {
      status = session.apply(payload);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The render payload was rejected.";
      return reject(miniAppError("BRIDGE_INVALID_MESSAGE", message));
    }
    // The stylesheet belongs to the page, and the host can only inject the entry
    // page's CSS before the view starts. A tree for another page carries that
    // page's CSS, so the same `<style>` element is rewritten here; the tree and
    // the stylesheet then paint together, in one frame.
    if (payload.css !== undefined && status !== "ignored") applyPageStyle(payload.css);
    return { ok: true, status };
  }

  function applyPageStyle(css: string): void {
    if (styleElement === null) {
      styleElement = options.document.getElementById(VIEW_STYLE_ID);
      if (styleElement === null) {
        styleElement = options.document.createElement("style");
        styleElement.setAttribute("id", VIEW_STYLE_ID);
        options.document.documentElement.appendChild(styleElement);
      }
    }
    styleElement.textContent = css;
  }

  /**
   * Reset every document value a `<page-meta>` owns. Called before a full tree
   * (a page transition) and when the active page-meta disconnects, so metadata
   * never leaks from the page that was drawn to the page that replaces it.
   */
  function resetPageMeta(notifyHost: boolean): void {
    activePageMetaToken = null;
    chromeController.resetPageMeta();
    const page = options.document.documentElement;
    page.removeAttribute("data-background-text-style");
    page.removeAttribute("data-navigation-style");
    page.style?.setProperty("background-color", "");
    page.style?.setProperty("font-size", "");
    if (pageStyleApplied) {
      options.root.removeAttribute("style");
      pageStyleApplied = false;
    }
    if (notifyHost) sendPageMeta(null);
  }

  function applyPageMeta(meta: PageMeta): void {
    const page = options.document.documentElement;
    if (meta.backgroundColor !== undefined) page.style?.setProperty("background-color", meta.backgroundColor);
    else page.style?.setProperty("background-color", "");
    if (meta.rootFontSize !== undefined) page.style?.setProperty("font-size", meta.rootFontSize);
    else page.style?.setProperty("font-size", "");
    if (meta.backgroundTextStyle !== undefined) page.setAttribute("data-background-text-style", meta.backgroundTextStyle);
    else page.removeAttribute("data-background-text-style");
    if (meta.navigationStyle !== undefined) page.setAttribute("data-navigation-style", meta.navigationStyle);
    else page.removeAttribute("data-navigation-style");
    // `page-style` is a CSS declaration list, exactly like WeChat's inline page
    // style; it is written as an attribute, never as markup.
    if (meta.pageStyle !== undefined) {
      options.root.setAttribute("style", meta.pageStyle);
      pageStyleApplied = true;
    } else if (pageStyleApplied) {
      options.root.removeAttribute("style");
      pageStyleApplied = false;
    }
    // `<page-meta>` overrides the navigation bar locally for one tick; the host
    // echoes the same values in the next `view.chrome` snapshot.
    chromeController.applyPageMeta(meta);
  }

  function sendPageMeta(meta: PageMeta | null): void {
    send(
      envelope(VIEW_INPUT_EVENT, {
        handler: PAGE_META_EVENT_HANDLER,
        type: "page-meta",
        detail: { meta },
        dataset: {},
        catch: false,
        timeStamp: options.now ? options.now() : Date.now(),
      }),
    );
  }

  function handlePageMeta(detail: unknown): ViewClientResult {
    if (!isRecord(detail)) {
      return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "A page-meta event needs a token and a snapshot."));
    }
    const token = detail.token;
    if (typeof token !== "string" || token.length === 0 || token.length > 64) {
      return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "A page-meta token is invalid."));
    }
    if (detail.meta === null) {
      // A stale element from the page that was just replaced must not clear the
      // metadata of the page that replaced it.
      if (token !== activePageMetaToken) return { ok: true, status: "ignored" };
      resetPageMeta(true);
      return { ok: true, status: "meta" };
    }
    if (!validatePageMeta(detail.meta)) {
      return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The page-meta snapshot is invalid."));
    }
    activePageMetaToken = token;
    applyPageMeta(detail.meta);
    sendPageMeta(detail.meta);
    return { ok: true, status: "meta" };
  }

  function handleNavigator(detail: unknown): Promise<NavigatorOutcome> {
    const source = isRecord(detail) ? detail : {};
    const request: NavigatorRequest = {
      url: typeof source.url === "string" ? source.url : "",
      openType: source.openType as NavigatorRequest["openType"],
      delta: typeof source.delta === "number" ? source.delta : 1,
      target: (source.target ?? "self") as NavigatorRequest["target"],
    };
    if (!validateNavigatorRequest(request)) {
      return Promise.resolve({
        ok: false,
        errMsg: "navigator:fail invalid request",
        error: { code: "API_INVALID_ARGUMENT", message: "The navigator request is invalid." },
      });
    }
    navigatorSeq += 1;
    const requestId = `n${navigatorSeq}`;
    return new Promise<NavigatorOutcome>((resolve) => {
      pendingNavigations.set(requestId, resolve);
      const sent = send(
        envelope(VIEW_INPUT_EVENT, {
          handler: NAVIGATOR_EVENT_HANDLER,
          type: "navigator",
          detail: { requestId, ...request },
          dataset: {},
          catch: false,
          timeStamp: options.now ? options.now() : Date.now(),
        }),
      );
      if (!sent) {
        pendingNavigations.delete(requestId);
        resolve({
          ok: false,
          errMsg: "navigator:fail bridge closed",
          error: { code: "BRIDGE_PAGE_CLOSED", message: "The host bridge is gone." },
        });
      }
    });
  }

  function failPendingNavigations(message: string): void {
    for (const [requestId, resolve] of pendingNavigations) {
      pendingNavigations.delete(requestId);
      resolve({
        ok: false,
        errMsg: `navigator:fail ${message}`,
        error: { code: "BRIDGE_PAGE_CLOSED", message },
      });
    }
  }

  const TARGET = /^[A-Za-z0-9_.:-]{1,128}$/;

  function findTarget(target: string): DomElementLike | null {
    const pageRoot = options.root;
    if (target.length === 0) {
      // A camera context without an id addresses the first camera on the page.
      return pageRoot.querySelector?.("wx-camera") ?? null;
    }
    if (!TARGET.test(target)) return null;
    const byId = options.document.getElementById(target);
    if (byId !== null) return byId;
    return pageRoot.querySelector?.(`#${target}`) ?? pageRoot.querySelector?.(`[canvas-id="${target}"]`) ?? null;
  }

  /**
   * An offscreen canvas has no page node: the components bundle builds a
   * detached canvas the first time its target is addressed, and later commands
   * reuse it.
   */
  const offscreenCanvases = new Map<string, DomElementLike>();

  function findOffscreenTarget(command: ViewCommand): DomElementLike | null {
    const existing = offscreenCanvases.get(command.target);
    if (existing !== undefined) return existing;
    const factory = options.window?.__qchatOffscreenCanvas;
    if (typeof factory !== "function") return null;
    const width = command.width;
    const height = command.height;
    if (typeof width !== "number" || typeof height !== "number") return null;
    const created = factory(command.target, width, height);
    if (typeof created !== "object" || created === null) return null;
    const element = created as DomElementLike;
    offscreenCanvases.set(command.target, element);
    return element;
  }

  function describeNode(node: DomElementLike, fields: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    const rect = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
    const width = rect ? rect.width : node.clientWidth ?? 0;
    const height = rect ? rect.height : node.clientHeight ?? 0;
    if (fields.id === true) result.id = node.getAttribute?.("id") ?? "";
    if (fields.dataset === true) result.dataset = node.dataset ?? {};
    if (fields.rect === true || fields.size === true) {
      result.left = rect ? rect.left : 0;
      result.top = rect ? rect.top : 0;
      result.right = rect ? rect.left + rect.width : width;
      result.bottom = rect ? rect.top + rect.height : height;
      result.width = width;
      result.height = height;
    }
    if (fields.scrollOffset === true) {
      result.scrollLeft = 0;
      result.scrollTop = 0;
    }
    if (fields.node === true) {
      result.tag = (node.tagName ?? "").toLowerCase();
      const canvasId = node.getAttribute?.("canvas-id");
      if (typeof canvasId === "string" && canvasId.length > 0) result.canvasId = canvasId;
      const describe = node.__qchatDescribe;
      if (typeof describe === "function") {
        const info = describe();
        result.nodeWidth = info.width;
        result.nodeHeight = info.height;
      }
    }
    return result;
  }

  function describeViewport(fields: Record<string, unknown>): Record<string, unknown> {
    const root = options.root;
    const width = options.window?.innerWidth ?? root.clientWidth ?? 0;
    const height = options.window?.innerHeight ?? root.clientHeight ?? 0;
    const scrollLeft = options.window?.scrollX ?? root.scrollLeft ?? 0;
    const scrollTop = options.window?.scrollY ?? options.window?.pageYOffset ?? root.scrollTop ?? 0;
    const result: Record<string, unknown> = {};
    if (fields.rect === true || fields.size === true) {
      result.left = 0;
      result.top = 0;
      result.right = width;
      result.bottom = height;
      result.width = width;
      result.height = height;
    }
    if (fields.scrollOffset === true) {
      result.scrollLeft = scrollLeft;
      result.scrollTop = scrollTop;
    }
    return result;
  }

  function runQuery(params: Record<string, unknown>): { ok: true; result: Record<string, unknown> } | { ok: false; error: { code: string; message: string } } {
    const fields = isRecord(params.fields) ? params.fields : {};
    if (params.viewport === true) {
      return { ok: true, result: { items: [describeViewport(fields)] } };
    }
    const selector = params.selector;
    if (typeof selector !== "string" || selector.length === 0 || selector.length > 512) {
      return { ok: false, error: { code: "VIEW_INVALID_QUERY", message: "A query needs a selector." } };
    }
    const all = params.all === true;
    const pageRoot = options.root;
    let nodes: DomElementLike[] = [];
    if (all) {
      const list = pageRoot.querySelectorAll?.(selector);
      nodes = list ? Array.from(list) : [];
    } else {
      const node = pageRoot.querySelector?.(selector) ?? null;
      if (node !== null) nodes = [node];
    }
    return { ok: true, result: { items: nodes.map((node) => describeNode(node, fields)) } };
  }

  function commandError(cause: unknown): { code: string; message: string } {
    if (isRecord(cause) && typeof cause.code === "string" && typeof cause.message === "string") {
      return { code: cause.code, message: cause.message };
    }
    if (cause instanceof Error) return { code: "VIEW_COMMAND_FAILED", message: cause.message.slice(0, 2048) };
    return { code: "VIEW_COMMAND_FAILED", message: String(cause).slice(0, 2048) };
  }

  /**
   * `TextNode.getBoxesForRange` is a Skyline API, but the WebView already owns a
   * real text layout. The client maps the character range onto the element's
   * text nodes and measures the browser's own line boxes with a DOM Range.
   */
  function collectTextNodes(node: DomNodeLike, output: DomTextLike[]): void {
    const children = (node as DomElementLike).childNodes;
    if (!children) return;
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      if (typeof (child as DomTextLike).data === "string") {
        output.push(child as DomTextLike);
        continue;
      }
      collectTextNodes(child, output);
    }
  }

  function runTextCommand(command: ViewCommand):
    | { ok: true; result: Record<string, unknown> }
    | { ok: false; error: { code: string; message: string } } {
    const params = command.params;
    const start = params.start;
    const end = params.end;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      (start as number) < 0 ||
      (end as number) < (start as number)
    ) {
      return {
        ok: false,
        error: {
          code: "VIEW_TEXT_RANGE_INVALID",
          message: "getBoxesForRange needs integers with end >= start >= 0.",
        },
      };
    }
    const from = start as number;
    const to = end as number;
    const element = findTarget(command.target);
    if (element === null) {
      return { ok: false, error: { code: "VIEW_TARGET_MISSING", message: `No text node matches ${command.target}.` } };
    }
    const texts: DomTextLike[] = [];
    collectTextNodes(element, texts);
    let length = 0;
    for (let index = 0; index < texts.length; index += 1) length += texts[index].data.length;
    if (from > length || to > length) {
      return {
        ok: false,
        error: { code: "VIEW_TEXT_RANGE_INVALID", message: "The range is outside the text content." },
      };
    }
    if (from === to || texts.length === 0) return { ok: true, result: { boxes: [] } };
    const range = options.document.createRange?.();
    if (!range || typeof range.getClientRects !== "function") {
      return {
        ok: false,
        error: { code: "VIEW_TARGET_UNSUPPORTED", message: "This WebView cannot measure text ranges." },
      };
    }
    const point = (offset: number): { node: DomTextLike; offset: number } => {
      let remaining = offset;
      for (let index = 0; index < texts.length; index += 1) {
        if (remaining <= texts[index].data.length) return { node: texts[index], offset: remaining };
        remaining -= texts[index].data.length;
      }
      throw new Error("text offset is outside the content");
    };
    try {
      const begin = point(from);
      const finish = point(to);
      range.setStart(begin.node, begin.offset);
      range.setEnd(finish.node, finish.offset);
    } catch {
      return {
        ok: false,
        error: { code: "VIEW_TEXT_RANGE_INVALID", message: "The range could not be applied to this text." },
      };
    }
    const rects = range.getClientRects();
    const lines: Array<{ left: number; top: number; right: number; bottom: number }> = [];
    for (let index = 0; index < rects.length; index += 1) {
      const rect = rects[index];
      if (
        !rect ||
        !Number.isFinite(rect.left) ||
        !Number.isFinite(rect.top) ||
        !Number.isFinite(rect.width) ||
        !Number.isFinite(rect.height)
      ) {
        continue;
      }
      if (rect.width <= 0 && rect.height <= 0) continue;
      const right = rect.right ?? rect.left + rect.width;
      const bottom = rect.bottom ?? rect.top + rect.height;
      // A Range returns one rect per line fragment; merge the fragments that
      // share a line so the answer is one box per line, like WeChat.
      const line = lines.find((box) => Math.abs(box.top - rect.top) <= 0.5);
      if (line === undefined) {
        lines.push({ left: rect.left, top: rect.top, right, bottom });
      } else {
        line.left = Math.min(line.left, rect.left);
        line.top = Math.min(line.top, rect.top);
        line.right = Math.max(line.right, right);
        line.bottom = Math.max(line.bottom, bottom);
      }
    }
    return {
      ok: true,
      result: {
        boxes: lines.map((box) => ({
          left: box.left,
          top: box.top,
          width: box.right - box.left,
          height: box.bottom - box.top,
        })),
      },
    };
  }

  function runPageCommand(command: ViewCommand):
    | { ok: true; result: Record<string, unknown> }
    | { ok: false; error: { code: string; message: string } } {
    if (command.command === "startPullDownRefresh") {
      // `wx.startPullDownRefresh` shows the same indicator as the gesture and
      // the SDK already invoked onPullDownRefresh; the page closes it with
      // `wx.stopPullDownRefresh`.
      setPullDown(PULL_DOWN_THRESHOLD, true);
      return { ok: true, result: {} };
    }
    if (command.command === "stopPullDownRefresh") {
      resetPullDown();
      return { ok: true, result: {} };
    }
    if (command.command !== "scrollTo") {
      return { ok: false, error: { code: "VIEW_TARGET_UNSUPPORTED", message: `page command ${command.command} is not supported.` } };
    }
    const params = command.params;
    let x = typeof params.scrollLeft === "number" && Number.isFinite(params.scrollLeft) ? params.scrollLeft : 0;
    let y = typeof params.scrollTop === "number" && Number.isFinite(params.scrollTop) ? params.scrollTop : 0;
    if (typeof params.selector === "string" && params.selector.length > 0) {
      const node = options.root.querySelector?.(params.selector) ?? null;
      if (node === null) {
        return { ok: false, error: { code: "VIEW_TARGET_MISSING", message: `No element matches ${params.selector}.` } };
      }
      const rect = node.getBoundingClientRect?.();
      const current = options.window?.scrollY ?? options.window?.pageYOffset ?? options.root.scrollTop ?? 0;
      y = (rect?.top ?? 0) + current;
      x = (rect?.left ?? 0) + (options.window?.scrollX ?? 0);
    }
    if (typeof options.window?.scrollTo === "function") {
      options.window.scrollTo(x, y);
      return { ok: true, result: {} };
    }
    try {
      if (options.root.scrollTop !== undefined) options.root.scrollTop = y;
      if (options.root.scrollLeft !== undefined) options.root.scrollLeft = x;
    } catch {
      return { ok: false, error: { code: "VIEW_TARGET_UNSUPPORTED", message: "The page cannot scroll." } };
    }
    return { ok: true, result: {} };
  }

  const OVERLAY_ICONS = new Set<ViewToastIcon>(["success", "error", "loading", "none"]);
  const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

  interface OverlayOutcome {
    ok: boolean;
    result?: Record<string, unknown>;
    error?: { code: string; message: string };
  }

  function overlayFailure(message: string): OverlayOutcome {
    return { ok: false, error: { code: "VIEW_COMMAND_FAILED", message } };
  }

  function optionalText(value: unknown, max: number): string | null {
    if (value === undefined) return "";
    if (typeof value !== "string" || value.length > max) return null;
    return value;
  }

  /** `wx.showToast`/`wx.showLoading`/modals draw in the chrome, not the page tree. */
  function runOverlayCommand(command: ViewCommand): Promise<OverlayOutcome> {
    if (command.command === "hideToast") {
      chromeController.hideToast();
      return Promise.resolve({ ok: true, result: {} });
    }
    if (command.command === "hideLoading") {
      chromeController.hideLoading();
      return Promise.resolve({ ok: true, result: {} });
    }
    if (command.command === "showToast") {
      const title = command.params.title;
      if (typeof title !== "string" || title.length === 0 || title.length > 128) {
        return Promise.resolve(overlayFailure("title must be 1-128 characters."));
      }
      const rawIcon = command.params.icon;
      const icon: ViewToastIcon =
        typeof rawIcon === "string" && OVERLAY_ICONS.has(rawIcon as ViewToastIcon)
          ? (rawIcon as ViewToastIcon)
          : "success";
      const rawDuration = command.params.duration;
      const duration =
        rawDuration === undefined
          ? 1500
          : typeof rawDuration === "number" && Number.isInteger(rawDuration) && rawDuration >= 0 && rawDuration <= 10_000
            ? rawDuration
            : null;
      if (duration === null) {
        return Promise.resolve(overlayFailure("duration must be 0-10000 ms."));
      }
      chromeController.showToast({ title, icon, duration });
      return Promise.resolve({ ok: true, result: {} });
    }
    if (command.command === "showLoading") {
      const title = command.params.title;
      if (typeof title !== "string" || title.length === 0 || title.length > 64) {
        return Promise.resolve(overlayFailure("title must be 1-64 characters."));
      }
      chromeController.showLoading({ title, mask: command.params.mask === true });
      return Promise.resolve({ ok: true, result: {} });
    }
    if (command.command === "showModal") {
      const title = optionalText(command.params.title, 64);
      const content = optionalText(command.params.content, 512);
      const confirmText = command.params.confirmText === undefined ? "OK" : optionalText(command.params.confirmText, 8);
      const cancelText = command.params.cancelText === undefined ? "Cancel" : optionalText(command.params.cancelText, 8);
      if (title === null || content === null || confirmText === null || cancelText === null) {
        return Promise.resolve(overlayFailure("title/content/confirmText/cancelText are invalid."));
      }
      const showCancel = command.params.showCancel !== false;
      return chromeController
        .showModal({ title, content, showCancel, confirmText, cancelText })
        .then(
          (result): OverlayOutcome => ({ ok: true, result: { confirm: result.confirm, cancel: result.cancel } }),
          (cause): OverlayOutcome => overlayFailure(errorMessageOf(cause, "The modal could not be answered.")),
        );
    }
    if (command.command === "showActionSheet") {
      const rawItems = command.params.itemList;
      if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 6) {
        return Promise.resolve(overlayFailure("itemList must contain 1-6 labels."));
      }
      const itemList: string[] = [];
      for (const item of rawItems) {
        if (typeof item !== "string" || item.length === 0 || item.length > 64) {
          return Promise.resolve(overlayFailure("every itemList label must be 1-64 characters."));
        }
        itemList.push(item);
      }
      const rawColor = command.params.itemColor;
      if (rawColor !== undefined && (typeof rawColor !== "string" || !HEX_COLOR.test(rawColor))) {
        return Promise.resolve(overlayFailure("itemColor must be #RRGGBB."));
      }
      const alertText = optionalText(command.params.alertText, 128);
      if (alertText === null) return Promise.resolve(overlayFailure("alertText is too long."));
      return chromeController.showActionSheet({ itemList, itemColor: rawColor ?? null, alertText }).then(
        (result): OverlayOutcome => ({ ok: true, result: { tapIndex: result.tapIndex } }),
        (cause): OverlayOutcome => {
          const code =
            typeof (cause as { code?: unknown }).code === "string" &&
            ((cause as { code: string }).code === "API_CANCELLED" ||
              (cause as { code: string }).code === "VIEW_COMMAND_FAILED")
              ? (cause as { code: string }).code
              : "VIEW_COMMAND_FAILED";
          return { ok: false, error: { code, message: errorMessageOf(cause, "The action sheet was dismissed.") } };
        },
      );
    }
    return Promise.resolve(overlayFailure(`unknown overlay command ${command.command}.`));
  }

  function errorMessageOf(cause: unknown, fallback: string): string {
    return isRecord(cause) && typeof cause.message === "string" ? cause.message : fallback;
  }

  /** The renderer UserAgent, from the option or the WebView's own navigator. */
  function readUserAgent(): string {
    if (typeof options.userAgent === "string") return options.userAgent;
    const nav = (globalThis as { navigator?: { userAgent?: unknown } }).navigator;
    return nav && typeof nav.userAgent === "string" ? nav.userAgent : "";
  }

  /** Base64 for a byte buffer; the bridge reply is JSON. */
  function base64OfBytes(bytes: Uint8Array): string {
    const table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let output = "";
    for (let index = 0; index < bytes.length; index += 3) {
      const first = bytes[index];
      const second = index + 1 < bytes.length ? bytes[index + 1] : 0;
      const third = index + 2 < bytes.length ? bytes[index + 2] : 0;
      const chunk = (first << 16) | (second << 8) | third;
      output +=
        table[(chunk >> 18) & 63] +
        table[(chunk >> 12) & 63] +
        (index + 1 < bytes.length ? table[(chunk >> 6) & 63] : "=") +
        (index + 2 < bytes.length ? table[chunk & 63] : "=");
    }
    return output;
  }

  /**
   * `UserCryptoManager.getRandomValues`: the WebView's `crypto` is the only
   * cryptographic source QChat has. Without it the call fails instead of
   * returning weak bytes.
   */
  async function runRandomValuesCommand(command: ViewCommand): Promise<OverlayOutcome> {
    if (command.command !== "randomValues") {
      return overlayFailure(`unknown system command ${command.command}.`);
    }
    const length = command.params.length;
    if (typeof length !== "number" || !Number.isInteger(length) || length < 1 || length > 262_144) {
      return overlayFailure("length must be an integer between 1 and 262144.");
    }
    const crypto = (globalThis as { crypto?: { getRandomValues?: unknown } }).crypto;
    if (!crypto || typeof crypto.getRandomValues !== "function") {
      return {
        ok: false,
        error: { code: "API_UNSUPPORTED", message: "This WebView has no cryptographic random source." },
      };
    }
    try {
      const bytes = new Uint8Array(length);
      (crypto.getRandomValues as (array: Uint8Array) => Uint8Array).call(crypto, bytes);
      return { ok: true, result: { randomValues: base64OfBytes(bytes) } };
    } catch (cause) {
      return {
        ok: false,
        error: { code: "API_FAILED", message: errorMessageOf(cause, "The WebView could not generate random values.") },
      };
    }
  }

  /**
   * `wx.loadFontFace`: the WebView owns the font, so this loads it with
   * FontFace and answers only once the file is ready. A WebView without
   * FontFace answers `API_UNSUPPORTED` instead of pretending the font loaded.
   */
  async function runFontCommand(command: ViewCommand): Promise<OverlayOutcome> {
    if (command.command !== "loadFontFace") {
      return overlayFailure(`unknown font command ${command.command}.`);
    }
    const family = command.params.family;
    if (typeof family !== "string" || family.length === 0 || family.length > 128) {
      return overlayFailure("family must be 1-128 characters.");
    }
    const source = command.params.source;
    if (typeof source !== "string" || source.length === 0 || source.length > 1_048_576) {
      return overlayFailure("source must be a non-empty string.");
    }
    let desc: Record<string, string> | undefined;
    if (command.params.desc !== undefined) {
      if (!isRecord(command.params.desc)) return overlayFailure("desc must be an object.");
      desc = {};
      for (const [key, value] of Object.entries(command.params.desc)) {
        if (typeof value !== "string") return overlayFailure(`desc.${key} must be a string.`);
        desc[key] = value;
      }
    }
    const fontFace = (globalThis as { FontFace?: unknown }).FontFace;
    // The DOM lib omits FontFaceSet.add, but every WebView that supports
    // FontFace has it; the runtime check is what matters here.
    const fonts = options.document.fonts as { add?: (face: unknown) => void } | undefined;
    if (typeof fontFace !== "function" || !fonts || typeof fonts.add !== "function") {
      return { ok: false, error: { code: "API_UNSUPPORTED", message: "This WebView cannot load fonts." } };
    }
    try {
      const Ctor = fontFace as new (
        family: string,
        source: string,
        descriptors?: Record<string, string>,
      ) => { load(): Promise<unknown> };
      const face = new Ctor(family, source, desc);
      await face.load();
      fonts.add(face);
      return { ok: true, result: {} };
    } catch (cause) {
      return { ok: false, error: { code: "API_FAILED", message: errorMessageOf(cause, "The font failed to load.") } };
    }
  }

  /**
   * `wx.preloadAssets`: the WebView is the only cache owner, so each entry is
   * fetched there. Images load through an unattached `<img>`, fonts through
   * `FontFace.load()` without registering a family: the file is fetched and
   * decoded, and the page decides later whether to use it.
   */
  async function runPreloadAssetsCommand(command: ViewCommand): Promise<OverlayOutcome> {
    if (command.command !== "preloadAssets") {
      return overlayFailure(`unknown system command ${command.command}.`);
    }
    const raw = command.params.data;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
      return overlayFailure("data must contain 1-50 assets.");
    }
    const assets: Array<{ type: "font" | "image"; src: string }> = [];
    for (const item of raw) {
      if (!isRecord(item)) return overlayFailure("each asset must be an object.");
      const type = item.type;
      const src = item.src;
      if (type !== "font" && type !== "image") {
        return overlayFailure('asset type must be "font" or "image".');
      }
      if (typeof src !== "string" || src.length === 0 || src.length > 65_536) {
        return overlayFailure("asset src must be a non-empty string.");
      }
      assets.push({ type, src });
    }
    for (const asset of assets) {
      const outcome = asset.type === "image" ? await preloadImage(asset.src) : await preloadFont(asset.src);
      if (!outcome.ok) return outcome;
    }
    return { ok: true, result: {} };
  }

  let preloadFontSeq = 0;

  function preloadImage(src: string): Promise<OverlayOutcome> {
    return new Promise((resolve) => {
      let settled = false;
      const element = options.document.createElement("img");
      const finish = (outcome: OverlayOutcome): void => {
        if (settled) return;
        settled = true;
        element.removeEventListener("load", onLoad);
        element.removeEventListener("error", onError);
        resolve(outcome);
      };
      const onLoad = (): void => finish({ ok: true, result: {} });
      const onError = (): void =>
        finish({ ok: false, error: { code: "API_FAILED", message: `The image ${src} failed to preload.` } });
      element.addEventListener("load", onLoad);
      element.addEventListener("error", onError);
      try {
        element.setAttribute("src", packageUrl("src", src));
      } catch (cause) {
        finish({ ok: false, error: { code: "API_FAILED", message: errorMessageOf(cause, "The image failed to preload.") } });
      }
    });
  }

  function preloadFont(src: string): Promise<OverlayOutcome> {
    const fontFace = (globalThis as { FontFace?: unknown }).FontFace;
    if (typeof fontFace !== "function") {
      return Promise.resolve({
        ok: false,
        error: { code: "API_UNSUPPORTED", message: "This WebView cannot preload fonts." },
      });
    }
    // WeChat's preload source is a plain path, while FontFace wants a CSS
    // source. A package path becomes a version-relative URL first.
    const source =
      /^(url|local)\(/i.test(src) || /^data:/i.test(src)
        ? src
        : `url("${packageUrl("src", src).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}")`;
    try {
      const Ctor = fontFace as new (
        family: string,
        source: string,
      ) => { load(): Promise<unknown> };
      preloadFontSeq += 1;
      const face = new Ctor(`qchat-preload-${preloadFontSeq}`, source);
      return face.load().then(
        (): OverlayOutcome => ({ ok: true, result: {} }),
        (cause): OverlayOutcome => ({
          ok: false,
          error: { code: "API_FAILED", message: errorMessageOf(cause, `The font ${src} failed to preload.`) },
        }),
      );
    } catch (cause) {
      return Promise.resolve({
        ok: false,
        error: { code: "API_FAILED", message: errorMessageOf(cause, "The font failed to preload.") },
      });
    }
  }

  /**
   * Runs one host command and always resolves to a reply.
   *
   * `runQuery`/`describeNode`/`runPageCommand` read the DOM directly, so a
   * synchronous throw would otherwise escape the message listener and leave the
   * page waiting for a reply that never comes.
   */
  function runCommand(command: ViewCommand): Promise<ViewCommandReply> {
    try {
      return runCommandUnchecked(command);
    } catch (cause) {
      return Promise.resolve({ commandId: command.commandId, ok: false, error: commandError(cause) });
    }
  }

  function runCommandUnchecked(command: ViewCommand): Promise<ViewCommandReply> {
    if (command.tag === "system") {
      if (command.command === "randomValues") {
        return runRandomValuesCommand(command).then((outcome) =>
          outcome.ok
            ? { commandId: command.commandId, ok: true, result: outcome.result }
            : { commandId: command.commandId, ok: false, error: outcome.error },
        );
      }
      if (command.command === "preloadAssets") {
        return runPreloadAssetsCommand(command).then((outcome) =>
          outcome.ok
            ? { commandId: command.commandId, ok: true, result: outcome.result }
            : { commandId: command.commandId, ok: false, error: outcome.error },
        );
      }
      // `wx.getRendererUserAgent`. The WebView is the only owner of the real
      // UserAgent, so this answers with it or fails; it never invents one.
      if (command.command !== "userAgent") {
        return Promise.resolve({
          commandId: command.commandId,
          ok: false,
          error: { code: "VIEW_COMMAND_FAILED", message: `unknown system command ${command.command}.` },
        });
      }
      const userAgent = readUserAgent();
      if (userAgent.length === 0) {
        return Promise.resolve({
          commandId: command.commandId,
          ok: false,
          error: { code: "API_UNSUPPORTED", message: "This WebView reports no UserAgent." },
        });
      }
      return Promise.resolve({ commandId: command.commandId, ok: true, result: { userAgent } });
    }
    if (command.tag === "overlay") {
      return runOverlayCommand(command).then((outcome) =>
        outcome.ok
          ? { commandId: command.commandId, ok: true, result: outcome.result }
          : { commandId: command.commandId, ok: false, error: outcome.error },
      );
    }
    if (command.tag === "font") {
      return runFontCommand(command).then((outcome) =>
        outcome.ok
          ? { commandId: command.commandId, ok: true, result: outcome.result }
          : { commandId: command.commandId, ok: false, error: outcome.error },
      );
    }
    if (command.tag === "page") {
      const outcome = runPageCommand(command);
      return Promise.resolve(
        outcome.ok
          ? { commandId: command.commandId, ok: true, result: outcome.result }
          : { commandId: command.commandId, ok: false, error: outcome.error },
      );
    }
    if (command.tag === "query") {
      const outcome = runQuery(command.params);
      return Promise.resolve(
        outcome.ok
          ? { commandId: command.commandId, ok: true, result: outcome.result }
          : { commandId: command.commandId, ok: false, error: outcome.error },
      );
    }
    if (command.tag === "text") {
      const outcome = runTextCommand(command);
      return Promise.resolve(
        outcome.ok
          ? { commandId: command.commandId, ok: true, result: outcome.result }
          : { commandId: command.commandId, ok: false, error: outcome.error },
      );
    }
    const element = command.offscreen === true
      ? findOffscreenTarget(command)
      : findTarget(command.target);
    if (element === null) {
      return Promise.resolve({
        commandId: command.commandId,
        ok: false,
        error: { code: "VIEW_TARGET_MISSING", message: `No component matches ${command.target || command.tag}.` },
      });
    }
    const handler = element.__qchatCommand;
    if (typeof handler !== "function") {
      return Promise.resolve({
        commandId: command.commandId,
        ok: false,
        error: { code: "VIEW_TARGET_UNSUPPORTED", message: "The component does not accept commands." },
      });
    }
    let pending: Promise<unknown>;
    try {
      pending = handler(command.command, command.params);
    } catch (cause) {
      return Promise.resolve({ commandId: command.commandId, ok: false, error: commandError(cause) });
    }
    return Promise.resolve(pending).then(
      (value) => ({ commandId: command.commandId, ok: true, result: isRecord(value) ? value : {} }),
      (cause) => ({ commandId: command.commandId, ok: false, error: commandError(cause) }),
    );
  }

  function applyCommand(payload: Record<string, unknown>): ViewClientResult {
    if (!validateViewCommand(payload)) {
      return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The view command is invalid."));
    }
    const command = payload;
    if (command.tag === "navigator") {
      // The host's answer to a <navigator> tap. It is a command so it shares the
      // validated host->view channel, but it is not a component command and it
      // has no reply.
      const resolve = pendingNavigations.get(command.target);
      if (resolve === undefined) return { ok: true, status: "ignored" };
      pendingNavigations.delete(command.target);
      const ok = command.params.ok === true;
      const rawError = command.params.error;
      const error =
        isRecord(rawError) && typeof rawError.code === "string" && typeof rawError.message === "string"
          ? { code: rawError.code, message: rawError.message }
          : undefined;
      resolve({
        ok,
        errMsg: ok ? "navigator:ok" : `navigator:fail ${error?.message ?? "navigation failed"}`,
        ...(error ? { error } : {}),
      });
      return { ok: true, status: "navigator" };
    }
    void runCommand(command).then((reply) => {
      if (!validateViewCommandReply(reply)) return;
      send(
        envelope(VIEW_INPUT_EVENT, {
          handler: VIEW_COMMAND_REPLY_HANDLER,
          type: "command",
          detail: reply as unknown as Record<string, unknown>,
          dataset: {},
          catch: false,
          timeStamp: options.now ? options.now() : Date.now(),
        }),
      );
    });
    return { ok: true, status: "command" };
  }

  function applyTheme(payload: Record<string, unknown>): ViewClientResult {
    if (!hasOnlyKeys(payload, ["theme"]) || !isResolvedTheme(payload.theme)) {
      return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "A theme event needs a resolved light or dark theme."));
    }
    renderer.setTheme(payload.theme);
    return { ok: true, status: "theme" };
  }

  function applyChrome(payload: Record<string, unknown>): ViewClientResult {
    if (!validateViewChrome(payload)) {
      return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The chrome snapshot is invalid."));
    }
    chromeController.apply(payload);
    pullDownEnabled = payload.pullDown?.enabled === true;
    if (!pullDownEnabled) {
      pullStartY = null;
      setPullDown(0, false);
    }
    applyBackground(payload.background ?? null);
    return { ok: true, status: "chrome" };
  }

  /**
   * The page background behind the render tree. It is document-level, so a
   * `<page-meta>` and a `wx.setBackgroundColor` are the two writers; whichever
   * ran last wins, exactly like the navigation bar.
   */
  function applyBackground(background: ViewBackground | null): void {
    const page = options.document.documentElement;
    if (!background) {
      page.style?.setProperty("background-color", "");
      page.style?.setProperty("--qchat-background-top", "");
      page.style?.setProperty("--qchat-background-bottom", "");
      page.removeAttribute("data-background-text-style");
      return;
    }
    page.style?.setProperty("background-color", background.color);
    page.style?.setProperty("--qchat-background-top", background.top ?? "");
    page.style?.setProperty("--qchat-background-bottom", background.bottom ?? "");
    page.setAttribute("data-background-text-style", background.textStyle);
  }

  function destroy(): ViewClientResult {
    if (destroyed) return { ok: true, status: "destroyed" };
    destroyed = true;
    scrollTarget.removeEventListener?.("scroll", handlePageScroll);
    scrollTarget.removeEventListener?.("touchstart", handlePullStart);
    scrollTarget.removeEventListener?.("touchmove", handlePullMove);
    scrollTarget.removeEventListener?.("touchend", handlePullEnd);
    scrollTarget.removeEventListener?.("touchcancel", handlePullEnd);
    if (scrollTargetIsWindow) options.window?.removeEventListener?.("resize", handlePageResize);
    failPendingNavigations("The page is closed.");
    resetPageMeta(false);
    chromeController.destroy();
    renderer.destroy();
    adapter.dispose();
    return { ok: true, status: "destroyed" };
  }

  /**
   * A page was popped. The WebView keeps running, so only the tree goes away;
   * the next `view.render` starts the page that becomes visible.
   */
  function clearPage(): ViewClientResult {
    failPendingNavigations("The page was closed.");
    resetPageMeta(false);
    resetPullDown();
    pullDownEnabled = false;
    chromeController.clear();
    session.clear();
    return { ok: true, status: "destroyed" };
  }

  return {
    binding,

    ready(): ViewClientResult {
      if (destroyed) return closed();
      if (transportLost) return closed("The host bridge is gone.");
      if (!send(envelope(VIEW_READY_EVENT, {}))) return closed("The host bridge is gone.");
      return { ok: true, status: "ready" };
    },

    receive(value: unknown): ViewClientResult {
      if (destroyed) return closed();
      if (transportLost) return closed("The host bridge is gone.");

      let raw: unknown = value;
      if (typeof value === "string") {
        if (utf8Length(value) > MAX_BRIDGE_MESSAGE_BYTES) {
          return reject(miniAppError("BRIDGE_TOO_LARGE"));
        }
        try {
          raw = JSON.parse(value);
        } catch {
          return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The message is not JSON."));
        }
      }

      const parsed = parseBridgeMessage(raw, binding);
      if (!parsed.ok) return reject(parsed.error);
      if (parsed.message.kind !== "event") {
        return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "The view accepts events only."));
      }

      const payload = parsed.message.payload;
      switch (parsed.message.event) {
        case VIEW_RENDER_EVENT:
          return applyRender(payload);
        case VIEW_THEME_EVENT:
          return applyTheme(payload);
        case VIEW_COMMAND_EVENT:
          return applyCommand(payload);
        case VIEW_CHROME_EVENT:
          return applyChrome(payload);
        case VIEW_DESTROY_EVENT:
          return clearPage();
        default:
          return reject(miniAppError("BRIDGE_INVALID_MESSAGE", "Unknown view event."));
      }
    },

    systemEvent(name: string, payload: unknown): unknown {
      if (destroyed || transportLost) {
        if (name === "navigator") {
          return Promise.resolve({
            ok: false,
            errMsg: "navigator:fail bridge closed",
            error: { code: "BRIDGE_PAGE_CLOSED", message: "The page is closed." },
          });
        }
        return undefined;
      }
      if (name === "page-meta") {
        handlePageMeta(payload);
        return undefined;
      }
      if (name === "navigator") return handleNavigator(payload);
      return undefined;
    },

    destroy,

    seq(): number {
      return session.seq();
    },

    pageId(): string | null {
      return session.pageId();
    },
  };
}
