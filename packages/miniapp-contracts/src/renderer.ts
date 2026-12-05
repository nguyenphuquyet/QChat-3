/**
 * Renderer interface contract (specification sections 4.2 and 5).
 *
 * The Service Runtime owns page data; the View Runtime owns the DOM. They only
 * exchange a render tree and typed operations. The tree is data, never HTML or
 * script: the renderer sets text and attributes through the DOM adapter, so a
 * value can never become markup.
 */

import { isResolvedTheme, type ResolvedTheme } from "./theme.js";
import { hasOnlyKeys, utf8Length } from "./validate.js";

export const RENDERER_VERSION = 1 as const;

export type RenderPropValue = string | number | boolean;

export interface ElementNode {
  type: "element";
  /** Lower-case web component tag, e.g. `wx-view`. */
  tag: string;
  /** Stable identity for keyed diffing. */
  key?: string;
  props: Record<string, RenderPropValue>;
  /** Dataset values, exposed as `event.currentTarget.dataset`. */
  dataset?: Record<string, string>;
  /** Event bindings, keyed by WeChat event type (`tap`, `input`, ...). */
  events?: Record<string, EventBinding>;
  children: RenderNode[];
}

export interface EventBinding {
  /** Handler name from WXML, without `bind`/`catch`. */
  handler: string;
  /** `catch` stops propagation; `bind` lets it bubble. */
  catch?: boolean;
  /** `capture-bind`/`capture-catch`: the listener runs in the capture phase. */
  capture?: boolean;
}

export interface TextNode {
  type: "text";
  text: string;
}

export type RenderNode = ElementNode | TextNode;

/** A typed tree update. `setData` produces these; the renderer applies them. */
export type RenderOp =
  | { op: "replace"; path: number[]; node: RenderNode }
  | { op: "setText"; path: number[]; text: string }
  | { op: "setProp"; path: number[]; name: string; value: RenderPropValue }
  | { op: "removeProp"; path: number[]; name: string }
  | { op: "setDataset"; path: number[]; dataset: Record<string, string> }
  | { op: "setEvents"; path: number[]; events: Record<string, EventBinding> }
  | { op: "insert"; path: number[]; index: number; node: RenderNode }
  | { op: "remove"; path: number[]; index: number };

/**
 * One page update. The first render of a visible page carries the whole tree;
 * every later `setData` carries only the operations that changed it.
 */
export type RenderUpdate =
  | { kind: "tree"; tree: RenderNode; theme: ResolvedTheme }
  | { kind: "ops"; ops: readonly RenderOp[]; theme: ResolvedTheme };

/** Longest page stylesheet a render payload may carry. */
export const MAX_PAGE_CSS_CHARS = 512 * 1024;

/**
 * The `view.render` payload. `seq` is monotonic per service runtime: a view
 * applies a payload only when its `seq` is greater than the last applied one.
 *
 * `css` is the page's compiled stylesheet (app WXSS, then the page WXSS and its
 * components). One WebView draws the whole page stack, so the `tree` that
 * starts a page also carries that page's CSS and the view swaps the stylesheet
 * before the tree paints; `ops` never carry it.
 */
export interface RenderPayload {
  pageId: string;
  seq: number;
  update: RenderUpdate;
  css?: string;
}

/**
 * Bridge event names used by the two runtimes. They are not `wx.*` APIs and are
 * therefore not in the API allowlist; the host routes them internally.
 */
export const VIEW_RENDER_EVENT = "view.render" as const;
export const VIEW_THEME_EVENT = "view.theme" as const;
export const VIEW_DESTROY_EVENT = "view.destroy" as const;
/** View Runtime to Service Runtime. */
export const VIEW_INPUT_EVENT = "view.event" as const;
/** View Runtime to host: the page is ready for its first tree. */
export const VIEW_READY_EVENT = "view.ready" as const;
/** View Runtime to host: a message was rejected before it touched the DOM. */
export const VIEW_ERROR_EVENT = "view.error" as const;

/**
 * Host to View Runtime: the chrome the WebView draws around the page tree.
 * WeChat's navigation bar is part of the page, not QChat's Flutter shell, so a
 * page config or `wx.setNavigationBar*` call becomes this snapshot.
 */
export const VIEW_CHROME_EVENT = "view.chrome" as const;

/**
 * Host to View Runtime: run one command against a live component or the
 * document. Canvas drawing, camera capture and map navigation happen inside the
 * WebView, so a page API call is forwarded here instead of being answered by
 * the service runtime.
 */
export const VIEW_COMMAND_EVENT = "view.command" as const;
/**
 * Reserved `view.event` handler a component uses to answer a command. The host
 * consumes it before routing, so it can never collide with a page handler.
 */
export const VIEW_COMMAND_REPLY_HANDLER = "__qchatViewCommand" as const;
/**
 * Reserved `view.event` handlers the `<page-meta>` and `<navigator>` elements
 * use. They are consumed by the host before page routing, so they can never
 * collide with a page handler.
 */
export const PAGE_META_EVENT_HANDLER = "__qchatPageMeta" as const;
export const NAVIGATOR_EVENT_HANDLER = "__qchatNavigator" as const;
/** Reserved `view.event` handler the WebView-drawn tab bar uses for a tap. */
export const TAB_BAR_EVENT_HANDLER = "__qchatTabBar" as const;

/**
 * Components and surfaces a command can address. `query` is the document,
 * `overlay` is the WebView-drawn toast/loading chrome, `font` is the WebView's
 * font set (`wx.loadFontFace`), `system` is a renderer fact only the WebView
 * knows (`wx.getRendererUserAgent`), and `text` measures a `<text>` layout
 * range for `TextNode.getBoxesForRange`.
 */
export const VIEW_COMMAND_TAGS = [
  "canvas",
  "camera",
  "font",
  "map",
  "navigator",
  "overlay",
  "page",
  "query",
  "system",
  "text",
] as const;
export type ViewCommandTag = (typeof VIEW_COMMAND_TAGS)[number];

/** One host-to-view command. `target` is a `canvas-id`, `id` or selector. */
export interface ViewCommand {
  /** Monotonic per host session, e.g. `c1`. */
  commandId: string;
  tag: ViewCommandTag;
  target: string;
  /** Component-defined verb, e.g. `draw`, `takePhoto`, `getCenterLocation`. */
  command: string;
  params: Record<string, unknown>;
  /**
   * An offscreen canvas target created by `wx.createOffscreenCanvas`. The view
   * keeps it outside the page tree at the given pixel size.
   */
  offscreen?: boolean;
  width?: number;
  height?: number;
}

/** The view's answer to a [ViewCommand], sent as a `view.event`. */
export interface ViewCommandReply {
  commandId: string;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { code: string; message: string };
}

/** Largest JSON value a command or its reply may carry. */
export const MAX_VIEW_COMMAND_BYTES = 512 * 1024;

const COMMAND_ID = /^c[0-9]{1,9}$/;
const COMMAND_NAME = /^[a-zA-Z][a-zA-Z0-9]{0,31}$/;

function jsonBytes(value: unknown): number {
  try {
    const text = JSON.stringify(value);
    return text === undefined ? 0 : utf8Length(text);
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/** Validate an untrusted `view.command` payload before it reaches the DOM. */
export function validateViewCommand(value: unknown): value is ViewCommand {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const command = value as Record<string, unknown>;
  if (typeof command.commandId !== "string" || !COMMAND_ID.test(command.commandId)) return false;
  if (!(VIEW_COMMAND_TAGS as readonly string[]).includes(command.tag as string)) return false;
  if (typeof command.target !== "string" || command.target.length > 128) return false;
  if (/[\u0000-\u001f\u007f]/.test(command.target)) return false;
  if (typeof command.command !== "string" || !COMMAND_NAME.test(command.command)) return false;
  if (typeof command.params !== "object" || command.params === null || Array.isArray(command.params)) return false;
  return jsonBytes(command.params) <= MAX_VIEW_COMMAND_BYTES;
}

/** Validate the untrusted reply a component sends back to the host. */
export function validateViewCommandReply(value: unknown): value is ViewCommandReply {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const reply = value as Record<string, unknown>;
  if (typeof reply.commandId !== "string" || !COMMAND_ID.test(reply.commandId)) return false;
  if (typeof reply.ok !== "boolean") return false;
  if (reply.result !== undefined) {
    if (typeof reply.result !== "object" || reply.result === null || Array.isArray(reply.result)) return false;
    if (jsonBytes(reply.result) > MAX_VIEW_COMMAND_BYTES) return false;
  }
  if (reply.error !== undefined) {
    if (typeof reply.error !== "object" || reply.error === null || Array.isArray(reply.error)) return false;
    const error = reply.error as Record<string, unknown>;
    if (typeof error.code !== "string" || error.code.length === 0 || error.code.length > 64) return false;
    if (typeof error.message !== "string" || error.message.length > 2048) return false;
  }
  return true;
}

/**
 * `<page-meta>` metadata. Every field is optional; an absent field means "leave
 * the page default alone". The view applies the document fields itself and
 * forwards the navigation-bar fields to the host. The WebView also owns the
 * in-page navigation bar chrome (PHASE 3), so a snapshot can update it locally
 * before the host sees it.
 */
export interface PageMeta {
  backgroundColor?: string;
  backgroundTextStyle?: "dark" | "light";
  navigationBarBackgroundColor?: string;
  navigationBarTitleText?: string;
  navigationBarTextStyle?: "black" | "white";
  navigationStyle?: "default" | "custom";
  pageStyle?: string;
  rootFontSize?: string;
}

const PAGE_META_KEYS = [
  "backgroundColor",
  "backgroundTextStyle",
  "navigationBarBackgroundColor",
  "navigationBarTitleText",
  "navigationBarTextStyle",
  "navigationStyle",
  "pageStyle",
  "rootFontSize",
] as const;

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const ROOT_FONT_SIZE = /^[0-9]{1,4}(?:\.[0-9]{1,2})?(?:px|rpx|em|rem|%)$/;

/** Validate an untrusted `<page-meta>` snapshot before it reaches the host. */
export function validatePageMeta(value: unknown): value is PageMeta {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const meta = value as Record<string, unknown>;
  if (!hasOnlyKeys(meta, PAGE_META_KEYS)) return false;
  if (meta.backgroundColor !== undefined && (typeof meta.backgroundColor !== "string" || !HEX_COLOR.test(meta.backgroundColor))) return false;
  if (meta.navigationBarBackgroundColor !== undefined) {
    if (typeof meta.navigationBarBackgroundColor !== "string" || !HEX_COLOR.test(meta.navigationBarBackgroundColor)) return false;
  }
  if (meta.backgroundTextStyle !== undefined && meta.backgroundTextStyle !== "dark" && meta.backgroundTextStyle !== "light") return false;
  if (meta.navigationBarTextStyle !== undefined && meta.navigationBarTextStyle !== "black" && meta.navigationBarTextStyle !== "white") return false;
  if (meta.navigationStyle !== undefined && meta.navigationStyle !== "default" && meta.navigationStyle !== "custom") return false;
  if (meta.navigationBarTitleText !== undefined) {
    if (typeof meta.navigationBarTitleText !== "string" || meta.navigationBarTitleText.length > 256) return false;
    if (/[\u0000-\u001f\u007f]/.test(meta.navigationBarTitleText)) return false;
  }
  if (meta.pageStyle !== undefined) {
    if (typeof meta.pageStyle !== "string" || meta.pageStyle.length > 4096) return false;
    if (/[\u0000-\u001f\u007f]/.test(meta.pageStyle)) return false;
  }
  if (meta.rootFontSize !== undefined && (typeof meta.rootFontSize !== "string" || !ROOT_FONT_SIZE.test(meta.rootFontSize))) return false;
  return true;
}

/** The navigation bar the WebView draws above the page tree. */
export interface ViewNavigationBarChrome {
  /** False when the page asks for `navigationStyle: custom`. */
  visible: boolean;
  title: string;
  /** `#RRGGBB`, from page config, `wx.setNavigationBarColor` or `<page-meta>`. */
  backgroundColor: string;
  /** `#RRGGBB`; WeChat's config only carries black or white text. */
  frontColor: string;
  /** `wx.showNavigationBarLoading` state. */
  loading: boolean;
  /** True when the navigation stack has a page below this one. */
  back: boolean;
  /**
   * True when the page is not the Mini Program's entry page, so the WebView
   * offers WeChat's "return home" affordance. `wx.hideHomeButton` turns it off
   * for the page that called it.
   */
  home: boolean;
  /** The entry route the home button reLaunches to; empty when `home` is false. */
  homeRoute: string;
}

/**
 * One chrome snapshot. It is idempotent: the view applies the whole object and
 * keeps drawing it until the next snapshot or `view.destroy`.
 */
export interface ViewTabBarItem {  /** Route declared in `app.json`, without a leading slash. */
  pagePath: string;
  text: string;
  /** Package-relative icon path, or an empty string when the item has none. */
  iconPath: string;
  /** Package-relative icon path shown while selected, or an empty string. */
  selectedIconPath: string;
  /** `wx.setTabBarBadge` text, at most four characters, or `null`. */
  badge: string | null;
  /** `wx.showTabBarRedDot` state. Mutually exclusive with `badge` in the host. */
  redDot: boolean;
}

/** The app-level tab bar WeChat draws on tab pages. */
export interface ViewTabBar {
  /** `wx.hideTabBar` sets this false; the item list stays for the next show. */
  visible: boolean;
  /** Index into `items`. */
  selected: number;
  color: string;
  selectedColor: string;
  backgroundColor: string;
  borderStyle: "black" | "white";
  position: "bottom" | "top";
  items: ViewTabBarItem[];
}

/** The page background behind the render tree. */
export interface ViewBackground {
  /** Page background, `#RRGGBB`. */
  color: string;
  /** iOS top overscroll colour, or `null` when unset. */
  top: string | null;
  /** iOS bottom overscroll colour, or `null` when unset. */
  bottom: string | null;
  /** The pull-down indicator drawn on this background. */
  textStyle: "dark" | "light";
}

/** The page's pull-down refresh gesture and the indicator it draws. */
export interface ViewPullDownRefresh {
  /** `enablePullDownRefresh` from the page config. A disabled page never pulls. */
  enabled: boolean;
  /** Background behind the indicator, `#RRGGBB`. */
  backgroundColor: string;
  /** Indicator colour: `dark` on light backgrounds, `light` on dark ones. */
  textStyle: "dark" | "light";
}

export interface ViewChrome {
  navigation: ViewNavigationBarChrome | null;
  /** Absent on hosts that predate PHASE 3 tab bars, and `null` off tab pages. */
  tabBar?: ViewTabBar | null;
  /** Absent on hosts that predate PHASE 3 page background control. */
  background?: ViewBackground | null;
  /** Absent on hosts that predate the PHASE 3 pull-down indicator. */
  pullDown?: ViewPullDownRefresh | null;
}

const CHROME_KEYS = ["navigation", "tabBar", "background", "pullDown"] as const;
const BACKGROUND_KEYS = ["color", "top", "bottom", "textStyle"] as const;
const PULL_DOWN_KEYS = ["enabled", "backgroundColor", "textStyle"] as const;
const NAVIGATION_KEYS = ["visible", "title", "backgroundColor", "frontColor", "loading", "back", "home", "homeRoute"] as const;
const TAB_BAR_KEYS = [
  "visible",
  "selected",
  "color",
  "selectedColor",
  "backgroundColor",
  "borderStyle",
  "position",
  "items",
] as const;
const TAB_BAR_ITEM_KEYS = ["pagePath", "text", "iconPath", "selectedIconPath", "badge", "redDot"] as const;
const CHROME_HEX_COLOR = /^#(?:[0-9a-fA-F]{6})$/;/** A package-relative path, never a URL, absolute path or parent traversal. */
const PACKAGE_ASSET_PATH = /^[A-Za-z0-9_][A-Za-z0-9_./~-]*$/;
const PAGE_ROUTE = /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/;

function isPackageAssetPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.includes("..")) return false;
  return PACKAGE_ASSET_PATH.test(value);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validTabBarItem(value: unknown): value is ViewTabBarItem {
  if (!isPlainRecord(value)) return false;
  if (!hasOnlyKeys(value, TAB_BAR_ITEM_KEYS)) return false;
  if (typeof value.pagePath !== "string" || value.pagePath.length === 0 || value.pagePath.length > 256) return false;
  if (!PAGE_ROUTE.test(value.pagePath) || value.pagePath.includes("..")) return false;
  if (typeof value.text !== "string" || value.text.length > 128) return false;
  if (/[\u0000-\u001f\u007f]/.test(value.text)) return false;
  if (value.iconPath !== "" && !isPackageAssetPath(value.iconPath)) return false;
  if (value.selectedIconPath !== "" && !isPackageAssetPath(value.selectedIconPath)) return false;
  if (value.badge !== null) {
    if (typeof value.badge !== "string" || value.badge.length === 0 || value.badge.length > 4) return false;
    if (/[\u0000-\u001f\u007f]/.test(value.badge)) return false;
  }
  if (typeof value.redDot !== "boolean") return false;
  return !(value.badge !== null && value.redDot);
}

function validTabBar(value: unknown): value is ViewTabBar {
  if (!isPlainRecord(value)) return false;
  if (!hasOnlyKeys(value, TAB_BAR_KEYS)) return false;
  if (typeof value.visible !== "boolean") return false;
  if (!Array.isArray(value.items) || value.items.length === 0 || value.items.length > 16) return false;
  if (!value.items.every(validTabBarItem)) return false;
  if (
    typeof value.selected !== "number" ||
    !Number.isSafeInteger(value.selected) ||
    value.selected < 0 ||
    value.selected >= value.items.length
  ) {
    return false;
  }
  for (const name of ["color", "selectedColor", "backgroundColor"] as const) {
    if (typeof value[name] !== "string" || !CHROME_HEX_COLOR.test(value[name])) return false;
  }
  if (value.borderStyle !== "black" && value.borderStyle !== "white") return false;
  if (value.position !== "bottom" && value.position !== "top") return false;
  return true;
}

function validBackground(value: unknown): value is ViewBackground {
  if (!isPlainRecord(value)) return false;
  if (!hasOnlyKeys(value, BACKGROUND_KEYS)) return false;
  if (typeof value.color !== "string" || !CHROME_HEX_COLOR.test(value.color)) return false;
  for (const name of ["top", "bottom"] as const) {
    if (value[name] !== null && (typeof value[name] !== "string" || !CHROME_HEX_COLOR.test(value[name]))) return false;
  }
  if (value.textStyle !== "dark" && value.textStyle !== "light") return false;
  return true;
}

function validPullDown(value: unknown): value is ViewPullDownRefresh {
  if (!isPlainRecord(value)) return false;
  if (!hasOnlyKeys(value, PULL_DOWN_KEYS)) return false;
  if (typeof value.enabled !== "boolean") return false;
  if (typeof value.backgroundColor !== "string" || !CHROME_HEX_COLOR.test(value.backgroundColor)) return false;
  return value.textStyle === "dark" || value.textStyle === "light";
}

/** Validate an untrusted chrome snapshot before it reaches the DOM. */
export function validateViewChrome(value: unknown): value is ViewChrome {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const chrome = value as Record<string, unknown>;
  if (!hasOnlyKeys(chrome, CHROME_KEYS)) return false;
  if (chrome.tabBar !== undefined && chrome.tabBar !== null && !validTabBar(chrome.tabBar)) return false;
  if (chrome.background !== undefined && chrome.background !== null && !validBackground(chrome.background)) return false;
  if (chrome.pullDown !== undefined && chrome.pullDown !== null && !validPullDown(chrome.pullDown)) return false;
  if (chrome.navigation === null) return true;
  if (typeof chrome.navigation !== "object" || Array.isArray(chrome.navigation)) return false;
  const navigation = chrome.navigation as Record<string, unknown>;
  if (!hasOnlyKeys(navigation, NAVIGATION_KEYS)) return false;
  if (typeof navigation.visible !== "boolean") return false;
  if (typeof navigation.title !== "string" || navigation.title.length > 256) return false;
  if (/[\u0000-\u001f\u007f]/.test(navigation.title)) return false;
  if (typeof navigation.backgroundColor !== "string" || !CHROME_HEX_COLOR.test(navigation.backgroundColor)) return false;
  if (typeof navigation.frontColor !== "string" || !CHROME_HEX_COLOR.test(navigation.frontColor)) return false;
  if (typeof navigation.loading !== "boolean") return false;
  if (typeof navigation.back !== "boolean") return false;
  if (typeof navigation.home !== "boolean") return false;
  if (typeof navigation.homeRoute !== "string" || navigation.homeRoute.length > 256) return false;
  if (navigation.homeRoute !== "" && (!PAGE_ROUTE.test(navigation.homeRoute) || navigation.homeRoute.includes(".."))) {
    return false;
  }
  return true;
}

/** The `<navigator>` open types this runtime understands. */
export const NAVIGATOR_OPEN_TYPES = ["navigate", "redirect", "switchTab", "reLaunch", "navigateBack"] as const;
export type NavigatorOpenType = (typeof NAVIGATOR_OPEN_TYPES)[number];

export const NAVIGATOR_TARGETS = ["self", "miniProgram"] as const;
export type NavigatorTarget = (typeof NAVIGATOR_TARGETS)[number];

/** One `<navigator>` tap, forwarded by the view as a reserved event. */
export interface NavigatorRequest {
  /** Navigation URL; empty for `navigateBack`. */
  url: string;
  openType: NavigatorOpenType;
  /** Pages to close for `navigateBack`; 1 otherwise. */
  delta: number;
  target: NavigatorTarget;
}

/** Validate an untrusted `<navigator>` request before the host acts on it. */
export function validateNavigatorRequest(value: unknown): value is NavigatorRequest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const request = value as Record<string, unknown>;
  if (typeof request.url !== "string" || request.url.length > 2048) return false;
  if (/[\u0000-\u001f\u007f]/.test(request.url)) return false;
  if (!(NAVIGATOR_OPEN_TYPES as readonly string[]).includes(request.openType as string)) return false;
  if (typeof request.delta !== "number" || !Number.isSafeInteger(request.delta) || request.delta < 1 || request.delta > 10) return false;
  if (!(NAVIGATOR_TARGETS as readonly string[]).includes(request.target as string)) return false;
  if (request.openType !== "navigateBack" && request.url.length === 0) return false;
  return true;
}

export interface ViewErrorPayload {
  code: string;
  message: string;
}

/**
 * One element an event passed through. WeChat exposes `event.target` (the
 * element that first received the gesture) and `event.currentTarget` (the
 * element whose `bind*`/`catch*` handler is running). Both carry their own
 * `dataset`, so a parent handler must not read the child's `data-*` values.
 */
export interface ViewEventTarget {
  /** The element's `id`, or an empty string. */
  id: string;
  /** Dataset of this element, compiled from its `data-*` attributes. */
  dataset: Record<string, string>;
  /** Lower-case web component tag, e.g. `wx-button`. */
  tagName?: string;
  offsetLeft?: number;
  offsetTop?: number;
}

/** One touch in `event.touches` / `event.changedTouches`. */
export interface ViewTouch {
  identifier: number;
  pageX: number;
  pageY: number;
  clientX: number;
  clientY: number;
  force?: number;
}

/** An event the View Runtime sends back to the Service Runtime. */
export interface ViewEvent {
  /** Handler name declared in WXML, without `bind`/`catch`. */
  handler: string;
  /** WeChat event type, e.g. `tap`, `input`, `change`. */
  type: string;
  detail: Record<string, unknown>;
  /**
   * Alias of `currentTarget.dataset`. Older QChat page code reads
   * `event.dataset`; WeChat page code reads `event.currentTarget.dataset`.
   * Both are populated with the same compiled dataset.
   */
  dataset: Record<string, string>;
  /** The element that first received the event. */
  target?: ViewEventTarget;
  /** The element whose handler is running. */
  currentTarget?: ViewEventTarget;
  /** `mark:` data attached to the current target, when the compiler supplied it. */
  mark?: Record<string, unknown>;
  /** `bind` bubbles, `catch` stops propagation. */
  catch: boolean;
  timeStamp: number;
  touches?: ViewTouch[];
  changedTouches?: ViewTouch[];
  /**
   * WeChat's `preventDefault()`. The view has already dispatched the event, so
   * this records the request instead of travelling back to the DOM.
   */
  preventDefault?(): void;
  /** WeChat's `stopPropagation()`. Propagation already happened in the view. */
  stopPropagation?(): void;
  /** Set by `preventDefault()`. */
  defaultPrevented?: boolean;
}

/**
 * Fill the WeChat event shape onto an event that crossed the bridge. Every
 * field is data-only: the non-serialisable methods are attached by the engine
 * that invokes the page handler, never before the event is cloned or sent.
 */
export function normalizeViewEvent(event: ViewEvent): ViewEvent {
  const dataset = event.dataset ?? {};
  const currentTarget: ViewEventTarget = {
    id: event.currentTarget?.id ?? "",
    dataset: event.currentTarget?.dataset ?? dataset,
    ...(event.currentTarget?.tagName ? { tagName: event.currentTarget.tagName } : {}),
    ...(typeof event.currentTarget?.offsetLeft === "number" ? { offsetLeft: event.currentTarget.offsetLeft } : {}),
    ...(typeof event.currentTarget?.offsetTop === "number" ? { offsetTop: event.currentTarget.offsetTop } : {}),
  };
  const target: ViewEventTarget = {
    id: event.target?.id ?? "",
    dataset: event.target?.dataset ?? dataset,
    ...(event.target?.tagName ? { tagName: event.target.tagName } : {}),
    ...(typeof event.target?.offsetLeft === "number" ? { offsetLeft: event.target.offsetLeft } : {}),
    ...(typeof event.target?.offsetTop === "number" ? { offsetTop: event.target.offsetTop } : {}),
  };
  return {
    ...event,
    detail: event.detail ?? {},
    dataset,
    target,
    currentTarget,
    mark: event.mark ?? {},
    touches: Array.isArray(event.touches) ? event.touches : [],
    changedTouches: Array.isArray(event.changedTouches) ? event.changedTouches : [],
    timeStamp: typeof event.timeStamp === "number" ? event.timeStamp : Date.now(),
  };
}

/**
 * The renderer the host drives. `render` replaces the tree, `patch` applies
 * operations, `setTheme` writes only the page root values.
 *
 * `clear` removes the page that is drawn and keeps the renderer ready for the
 * next one: a Mini App navigates between pages in one WebView, so the tree goes
 * away on `view.destroy` while the page itself stays open. `destroy` is the
 * host closing the view, after which nothing may render again.
 */
export interface ViewRenderer {
  render(tree: RenderNode): void;
  patch(ops: readonly RenderOp[]): void;
  setTheme(theme: ResolvedTheme): void;
  clear(): void;
  destroy(): void;
}

/**
 * The DOM surface the renderer needs. Android and iOS provide the same shape
 * over their WebView; tests provide an in-memory implementation.
 */
export interface DomAdapter {
  /** Handle of the page root the renderer draws into. */
  readonly root: string;
  createElement(tag: string): string;
  createText(text: string): string;
  setAttribute(handle: string, name: string, value: string): void;
  removeAttribute(handle: string, name: string): void;
  setText(handle: string, text: string): void;
  appendChild(parent: string, child: string): void;
  insertBefore(parent: string, child: string, index: number): void;
  removeChild(parent: string, child: string): void;
  /**
   * `stopPropagation` implements WXML `catch`: the DOM listener stops the
   * native event at this element before the handler runs. `capture` implements
   * `capture-bind`/`capture-catch`: the listener runs while the event travels
   * down to the target. The memory adapter has no bubbling tree, so it records
   * both flags without changing its behaviour.
   */
  addEventListener(
    handle: string,
    type: string,
    handler: (event: DomEvent) => void,
    options?: { stopPropagation?: boolean; capture?: boolean },
  ): void;
  removeEventListener(handle: string, type: string, handler: (event: DomEvent) => void): void;
  setRootTheme(theme: ResolvedTheme): void;
}

export interface DomEvent {
  type: string;
  detail: Record<string, unknown>;
  /** Always empty; the renderer reads datasets from the mounted records. */
  dataset: Record<string, string>;
  /**
   * Adapter handle of the node that first received the native event. The
   * renderer resolves it to that node's compiled dataset for `event.target`.
   */
  target?: string;
  /** Adapter handle of the node whose listener is running (`currentTarget`). */
  currentTarget?: string;
  /** `mark:` data, when the adapter or test supplies it. */
  mark?: Record<string, unknown>;
  touches?: ViewTouch[];
  changedTouches?: ViewTouch[];
}

/** Validate an untrusted tree before rendering it. Depth is bounded. */
export function validateRenderNode(value: unknown, depth = 0): value is RenderNode {
  if (depth > 64) return false;
  if (typeof value !== "object" || value === null) return false;
  const node = value as Record<string, unknown>;
  if (node.type === "text") return typeof node.text === "string" && node.text.length <= 100_000;
  if (node.type !== "element") return false;
  // Only QChat's own web components are renderable. This keeps a data value
  // from ever naming `script`, `iframe`, `object` or another active tag.
  if (typeof node.tag !== "string" || !/^wx-[a-z][a-z0-9-]{0,61}$/.test(node.tag)) return false;
  if (typeof node.props !== "object" || node.props === null || Array.isArray(node.props)) return false;
  for (const [name, prop] of Object.entries(node.props as Record<string, unknown>)) {
    if (!/^[a-zA-Z][a-zA-Z0-9:_-]{0,63}$/.test(name)) return false;
    if (!["string", "number", "boolean"].includes(typeof prop)) return false;
    if (typeof prop === "string" && prop.length > 100_000) return false;
  }
  if (node.dataset !== undefined && !validateDataset(node.dataset)) return false;
  if (node.events !== undefined && !validateEvents(node.events)) return false;
  if (!Array.isArray(node.children)) return false;
  return node.children.every((child) => validateRenderNode(child, depth + 1));
}

const PROP_NAME = /^[a-zA-Z][a-zA-Z0-9:_-]{0,63}$/;
const EVENT_TYPE = /^[a-z][a-zA-Z0-9:_-]{0,31}$/;
const DATASET_NAME = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
const MAX_PATH_DEPTH = 64;

function isRenderPropValue(value: unknown): value is RenderPropValue {
  if (typeof value === "string") return value.length <= 100_000;
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "boolean";
}

export function validateDataset(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  for (const [name, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!DATASET_NAME.test(name) || typeof entry !== "string" || entry.length > 4096) return false;
  }
  return true;
}

export function validateEvents(value: unknown): value is Record<string, EventBinding> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  for (const [type, binding] of Object.entries(value as Record<string, unknown>)) {
    if (!EVENT_TYPE.test(type)) return false;
    if (typeof binding !== "object" || binding === null) return false;
    const entry = binding as Record<string, unknown>;
    if (typeof entry.handler !== "string" || entry.handler.length === 0 || entry.handler.length > 128) return false;
    if (entry.catch !== undefined && typeof entry.catch !== "boolean") return false;
    if (entry.capture !== undefined && typeof entry.capture !== "boolean") return false;
  }
  return true;
}

function validatePath(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PATH_DEPTH &&
    value.every((index) => typeof index === "number" && Number.isSafeInteger(index) && index >= 0 && index <= 1_000_000)
  );
}

/** Validate one operation received from the service runtime. */
export function validateRenderOp(value: unknown): value is RenderOp {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const op = value as Record<string, unknown>;
  if (!validatePath(op.path)) return false;
  switch (op.op) {
    case "replace":
      return validateRenderNode(op.node);
    case "setText":
      return typeof op.text === "string" && op.text.length <= 100_000;
    case "setProp":
      return typeof op.name === "string" && PROP_NAME.test(op.name) && isRenderPropValue(op.value);
    case "removeProp":
      return typeof op.name === "string" && PROP_NAME.test(op.name);
    case "setDataset":
      return validateDataset(op.dataset);
    case "setEvents":
      return validateEvents(op.events);
    case "insert":
      return (
        typeof op.index === "number" &&
        Number.isSafeInteger(op.index) &&
        op.index >= 0 &&
        validateRenderNode(op.node)
      );
    case "remove":
      return typeof op.index === "number" && Number.isSafeInteger(op.index) && op.index >= 0;
    default:
      return false;
  }
}

export function validateRenderOps(value: unknown): value is RenderOp[] {
  return Array.isArray(value) && value.length <= 10_000 && value.every((entry) => validateRenderOp(entry));
}

export function validateRenderPayload(value: unknown): value is RenderPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  if (typeof payload.pageId !== "string" || !/^p[0-9]{1,9}$/.test(payload.pageId)) return false;
  if (typeof payload.seq !== "number" || !Number.isSafeInteger(payload.seq) || payload.seq < 1) return false;
  if (
    payload.css !== undefined &&
    (typeof payload.css !== "string" || payload.css.length > MAX_PAGE_CSS_CHARS)
  ) {
    return false;
  }
  const update = payload.update;
  if (typeof update !== "object" || update === null || Array.isArray(update)) return false;
  const entry = update as Record<string, unknown>;
  if (!isResolvedTheme(entry.theme)) return false;
  if (entry.kind === "tree") return validateRenderNode(entry.tree);
  if (entry.kind === "ops") return validateRenderOps(entry.ops);
  return false;
}

/** True when the renderer can update `previous` into `next` in place. */
export function canReuseRenderNode(previous: RenderNode, next: RenderNode): boolean {
  if (previous.type !== next.type) return false;
  if (next.type === "text") return true;
  return (previous as ElementNode).tag === (next as ElementNode).tag &&
    (previous as ElementNode).key === (next as ElementNode).key;
}

function sameStringRecord(
  previous: Record<string, string> | undefined,
  next: Record<string, string> | undefined,
): boolean {
  const before = previous ?? {};
  const after = next ?? {};
  const names = Object.keys(before);
  if (names.length !== Object.keys(after).length) return false;
  return names.every((name) => after[name] === before[name]);
}

function sameEventBindings(
  previous: Record<string, EventBinding> | undefined,
  next: Record<string, EventBinding> | undefined,
): boolean {
  const before = previous ?? {};
  const after = next ?? {};
  const types = Object.keys(before);
  if (types.length !== Object.keys(after).length) return false;
  return types.every((type) => {
    const first = before[type];
    const second = after[type];
    return (
      second !== undefined &&
      first.handler === second.handler &&
      (first.catch ?? false) === (second.catch ?? false)
    );
  });
}

/**
 * Compute the operations that turn `previous` into `next`.
 *
 * Ordering is defined and deterministic:
 * - a node update emits its property, dataset and event operations first, then
 *   its children, in ascending index order;
 * - a node that cannot be reused is replaced as a whole and its children are
 *   not visited;
 * - inserts run in ascending index order after the updates;
 * - removes run in descending index order, so every earlier index stays valid.
 *
 * The view applies a batch in exactly this order.
 */
export function diffRenderTree(previous: RenderNode, next: RenderNode): RenderOp[] {
  const ops: RenderOp[] = [];
  diffRenderNode(previous, next, [], ops);
  return ops;
}

function diffRenderNode(previous: RenderNode, next: RenderNode, path: number[], ops: RenderOp[]): void {
  if (!canReuseRenderNode(previous, next)) {
    ops.push({ op: "replace", path, node: next });
    return;
  }
  if (next.type === "text") {
    if ((previous as TextNode).text !== next.text) ops.push({ op: "setText", path, text: next.text });
    return;
  }
  const before = previous as ElementNode;
  for (const name of Object.keys(before.props)) {
    if (!(name in next.props) || next.props[name] === false) {
      if (before.props[name] !== false) ops.push({ op: "removeProp", path, name });
    }
  }
  for (const [name, value] of Object.entries(next.props)) {
    if (value === false) continue;
    if (before.props[name] !== value) ops.push({ op: "setProp", path, name, value });
  }
  if (!sameStringRecord(before.dataset, next.dataset)) {
    ops.push({ op: "setDataset", path, dataset: { ...(next.dataset ?? {}) } });
  }
  if (!sameEventBindings(before.events, next.events)) {
    ops.push({ op: "setEvents", path, events: { ...(next.events ?? {}) } });
  }
  const common = Math.min(before.children.length, next.children.length);
  for (let index = 0; index < common; index += 1) {
    diffRenderNode(before.children[index], next.children[index], [...path, index], ops);
  }
  for (let index = common; index < next.children.length; index += 1) {
    ops.push({ op: "insert", path, index, node: next.children[index] });
  }
  for (let index = before.children.length - 1; index >= next.children.length; index -= 1) {
    ops.push({ op: "remove", path, index });
  }
}

/** Count nodes; used to bound a single render. */
export function countNodes(node: RenderNode): number {
  if (node.type === "text") return 1;
  return 1 + node.children.reduce((total, child) => total + countNodes(child), 0);
}
