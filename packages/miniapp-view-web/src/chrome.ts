/**
 * The chrome the WebView draws around the page tree.
 *
 * PHASE 3 puts WeChat's navigation bar and tab bar inside the page document,
 * not in QChat's Flutter shell: a Mini App looks the same on every host, and a
 * page that paints its own header can never hide the back affordance. The host
 * sends one `view.chrome` snapshot; this module owns the DOM.
 *
 * The bars are fixed to the view and cover the status-bar inset, so their
 * backgrounds reach the edge exactly like WeChat's. The page root gets matching
 * insets through two CSS variables; they are written on `<html>` rather than as
 * an inline `style` on the root, so a `<page-meta>` `page-style` attribute can
 * never wipe them.
 *
 * `<page-meta>` overrides the navigation bar locally (title, colours, custom
 * style) without a roundtrip; the host echoes the same values in the next
 * chrome snapshot, which then becomes authoritative again.
 */

import {
  validateViewChrome,
  type PageMeta,
  type ViewChrome,
  type ViewNavigationBarChrome,
  type ViewPullDownRefresh,
  type ViewTabBar,
  type ViewTabBarItem,
} from "@qchat/miniapp-contracts";
import { VIEW_ROOT_ID, type DomDocumentLike, type DomElementLike } from "./dom.js";

/** Height of the title row itself, excluding the status-bar inset. */
export const CHROME_BAR_HEIGHT = 44;
/** Height of one tab-bar row. */
export const TAB_BAR_HEIGHT = 50;
/** How far the page must be pulled before releasing starts a refresh. */
export const PULL_DOWN_THRESHOLD = 50;
/** Android WebViews report no safe-area inset; 24px matches a common status bar. */
const SAFE_TOP = "env(safe-area-inset-top, 24px)";
const ROOT_PADDING = `calc(${SAFE_TOP} + ${CHROME_BAR_HEIGHT}px)`;
const TOP_VARIABLE = "--qchat-chrome-top";
const BOTTOM_VARIABLE = "--qchat-chrome-bottom";
const STYLE_ID = "qchat-chrome-style";
const STYLE_TEXT =
  `#${VIEW_ROOT_ID}{padding-top:var(${TOP_VARIABLE}, 0px);` +
  `padding-bottom:var(${BOTTOM_VARIABLE}, 0px);box-sizing:border-box}` +
  "html{overscroll-behavior-y:contain}" +
  "@keyframes qchat-chrome-spin{to{transform:rotate(360deg)}}";

/** Icons `wx.showToast` accepts. WeChat's `none` draws text only. */
export type ViewToastIcon = "success" | "error" | "loading" | "none";

export interface ViewToast {
  title: string;
  icon: ViewToastIcon;
  /** Milliseconds; `0` keeps the toast until `hideToast`. */
  duration: number;
}

export interface ViewLoading {
  title: string;
  /** A mask blocks page taps while the overlay is open. */
  mask: boolean;
}

/** `wx.showModal` options the WebView draws. */
export interface ViewModal {
  title: string;
  content: string;
  showCancel: boolean;
  confirmText: string;
  cancelText: string;
}

export interface ViewModalResult {
  confirm: boolean;
  cancel: boolean;
}

/** `wx.showActionSheet` options the WebView draws. */
export interface ViewActionSheet {
  itemList: string[];
  /** `#RRGGBB` applied to every label, or `null` for the theme colour. */
  itemColor: string | null;
  alertText: string;
}

export interface ViewActionSheetResult {
  tapIndex: number;
}

/**
 * Why a dialog closed without an answer. `API_CANCELLED` is the user
 * dismissing an action sheet; `VIEW_COMMAND_FAILED` means the page changed or
 * closed while the dialog was open.
 */
export interface ViewOverlayError {
  code: "API_CANCELLED" | "VIEW_COMMAND_FAILED";
  message: string;
}

interface PendingModal {
  resolve(result: ViewModalResult): void;
  reject(error: ViewOverlayError): void;
}

interface PendingSheet {
  resolve(result: ViewActionSheetResult): void;
  reject(error: ViewOverlayError): void;
}

export interface ViewChromeOptions {
  /** The back affordance routes through the real navigation stack. */
  onBack(): unknown;
  /** The home affordance reLaunches to the Mini Program's entry route. */
  onHome(route: string): unknown;
  /** A tab tap asks the host to switch tabs through the same navigation engine. */
  onTabTap(index: number): unknown;
}

export interface ViewChromeController {
  /** Apply a validated host snapshot. It supersedes a local page-meta override. */
  apply(chrome: ViewChrome): void;
  /** Apply a `<page-meta>` override on top of the host snapshot. */
  applyPageMeta(meta: PageMeta): void;
  /** Drop a page-meta override (a page transition). */
  resetPageMeta(): void;
  /**
   * Move the page pull-down indicator. `distance` is the dragged height in
   * pixels; `refreshing` pins it open at the refresh threshold. A page without
   * `enablePullDownRefresh` ignores the call.
   */
  setPullDown(distance: number, refreshing: boolean): void;
  /** Draw `wx.showToast` in the WebView. Replaces an open toast. */
  showToast(toast: ViewToast): void;
  /** Remove the toast (a timer, `wx.hideToast` or a page transition). */
  hideToast(): void;
  /** Draw `wx.showLoading` in the WebView. Replaces an open loading overlay. */
  showLoading(loading: ViewLoading): void;
  /** Remove the loading overlay (`wx.hideLoading` or a page transition). */
  hideLoading(): void;
  /** Draw a modal and resolve with the user's choice. */
  showModal(modal: ViewModal): Promise<ViewModalResult>;
  /** Draw an action sheet; the promise rejects when the user dismisses it. */
  showActionSheet(sheet: ViewActionSheet): Promise<ViewActionSheetResult>;
  /** Close an open modal/sheet because its page is gone; pending calls reject. */
  dismissOverlays(): void;
  /** Remove the chrome (page closed) but keep the controller reusable. */
  clear(): void;
  /** Remove the chrome and the style element. */
  destroy(): void;
}

function navigationFor(base: ViewChrome, meta: PageMeta | null): ViewNavigationBarChrome | null {
  let navigation = base.navigation;
  if (meta?.navigationStyle === "custom") return null;
  if (navigation === null) {
    // A page-meta asking for the default style can bring the bar back even
    // before the host has answered, exactly like WeChat's default chrome.
    if (meta?.navigationStyle !== "default") return null;
    navigation = {
      visible: true,
      title: "",
      backgroundColor: "#ffffff",
      frontColor: "#000000",
      loading: false,
      back: false,
      home: false,
      homeRoute: "",
    };
  }
  if (navigation.visible !== true) return null;
  if (!meta) return navigation;
  return {
    ...navigation,
    ...(meta.navigationBarTitleText !== undefined ? { title: meta.navigationBarTitleText } : {}),
    ...(meta.navigationBarBackgroundColor !== undefined ? { backgroundColor: meta.navigationBarBackgroundColor } : {}),
    ...(meta.navigationBarTextStyle !== undefined
      ? { frontColor: meta.navigationBarTextStyle === "white" ? "#ffffff" : "#000000" }
      : {}),
  };
}

/** Invalid app configs are dropped by validation; the controller stays defensive. */
function visibleTabBar(base: ViewChrome): ViewTabBar | null {
  const tabBar = base.tabBar;
  if (!tabBar || tabBar.visible !== true || tabBar.items.length === 0) return null;
  return tabBar;
}

function visiblePullDown(base: ViewChrome): ViewPullDownRefresh | null {
  return base.pullDown ?? null;
}

export function createViewChrome(
  document: DomDocumentLike,
  root: DomElementLike,
  options: ViewChromeOptions,
): ViewChromeController {
  let base: ViewChrome = { navigation: null, tabBar: null };
  let meta: PageMeta | null = null;
  let bar: DomElementLike | null = null;
  let title: DomElementLike | null = null;
  let back: DomElementLike | null = null;
  let home: DomElementLike | null = null;
  let loading: DomElementLike | null = null;
  let tabBar: DomElementLike | null = null;
  let pullDown: DomElementLike | null = null;
  let pullSpinner: DomElementLike | null = null;
  let pullDistance = 0;
  let pullRefreshing = false;
  let toast: DomElementLike | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let loadingOverlay: DomElementLike | null = null;
  let loadingTitle: DomElementLike | null = null;
  let modal: DomElementLike | null = null;
  let pendingModal: PendingModal | null = null;
  let sheet: DomElementLike | null = null;
  let pendingSheet: PendingSheet | null = null;
  let style: DomElementLike | null = null;
  let styleHost: DomElementLike | null = null;
  let pendingBack = false;
  let pendingHome = false;
  let pendingTab = false;
  let homeRoute = "";
  let destroyed = false;

  function set(node: DomElementLike, name: string, value: string): void {
    node.style?.setProperty(name, value);
  }

  function ensureStyle(): void {
    if (style || !document.head) return;
    style = document.createElement("style");
    style.setAttribute("id", STYLE_ID);
    style.textContent = STYLE_TEXT;
    styleHost = document.head;
    styleHost.appendChild(style);
  }

  function setPageInsets(navigation: boolean, tabs: ViewTabBar | null): void {
    const page = document.documentElement;
    if (!page.style) return;
    const topTab = tabs?.position === "top";
    const bottomTab = tabs?.position === "bottom";
    let top = navigation ? ROOT_PADDING : "0px";
    if (topTab) top = `calc(${top} + ${TAB_BAR_HEIGHT}px)`;
    page.style.setProperty(TOP_VARIABLE, top);
    page.style.setProperty(BOTTOM_VARIABLE, bottomTab ? `${TAB_BAR_HEIGHT}px` : "0px");
  }

  function build(): void {
    const element = document.createElement("div");
    element.setAttribute("data-qchat-chrome", "navigation");
    element.setAttribute("role", "navigation");
    set(element, "position", "fixed");
    set(element, "top", "0");
    set(element, "left", "0");
    set(element, "right", "0");
    set(element, "height", `calc(${SAFE_TOP} + ${CHROME_BAR_HEIGHT}px)`);
    set(element, "padding-top", SAFE_TOP);
    set(element, "padding-left", "92px");
    set(element, "padding-right", "92px");
    set(element, "box-sizing", "border-box");
    set(element, "display", "flex");
    set(element, "align-items", "center");
    set(element, "justify-content", "center");
    set(element, "z-index", "2147483000");

    back = document.createElement("div");
    back.setAttribute("data-qchat-chrome-action", "back");
    back.setAttribute("role", "button");
    back.setAttribute("aria-label", "Back");
    back.textContent = "\u2190";
    set(back, "position", "absolute");
    set(back, "left", "8px");
    set(back, "bottom", "0");
    set(back, "width", "40px");
    set(back, "height", `${CHROME_BAR_HEIGHT}px`);
    set(back, "display", "flex");
    set(back, "align-items", "center");
    set(back, "justify-content", "center");
    set(back, "font-size", "24px");
    set(back, "line-height", "1");
    back.addEventListener("click", () => {
      if (pendingBack) return;
      pendingBack = true;
      // Send the navigation request in this turn: the WebView owns the tap, and
      // the host resolves it with the real stack result.
      let outcome: unknown;
      try {
        outcome = options.onBack();
      } catch {
        pendingBack = false;
        return;
      }
      Promise.resolve(outcome)
        .catch(() => undefined)
        .finally(() => {
          pendingBack = false;
        });
    });
    element.appendChild(back);

    home = document.createElement("div");
    home.setAttribute("data-qchat-chrome-action", "home");
    home.setAttribute("role", "button");
    home.setAttribute("aria-label", "Home");
    home.textContent = "\u2302";
    set(home, "position", "absolute");
    set(home, "left", "8px");
    set(home, "bottom", "0");
    set(home, "width", "40px");
    set(home, "height", `${CHROME_BAR_HEIGHT}px`);
    set(home, "display", "none");
    set(home, "align-items", "center");
    set(home, "justify-content", "center");
    set(home, "font-size", "22px");
    set(home, "line-height", "1");
    home.addEventListener("click", () => {
      if (pendingHome || homeRoute === "") return;
      pendingHome = true;
      // The home affordance reLaunches through the one navigation engine, so the
      // host fires the same route events a wx.reLaunch would.
      let outcome: unknown;
      try {
        outcome = options.onHome(homeRoute);
      } catch {
        pendingHome = false;
        return;
      }
      Promise.resolve(outcome)
        .catch(() => undefined)
        .finally(() => {
          pendingHome = false;
        });
    });
    element.appendChild(home);

    title = document.createElement("div");
    title.setAttribute("data-qchat-chrome-title", "");
    set(title, "max-width", "100%");
    set(title, "overflow", "hidden");
    set(title, "white-space", "nowrap");
    set(title, "text-overflow", "ellipsis");
    set(title, "font-size", "17px");
    set(title, "font-weight", "600");
    element.appendChild(title);

    loading = document.createElement("div");
    loading.setAttribute("data-qchat-chrome-loading", "");
    set(loading, "position", "absolute");
    set(loading, "right", "12px");
    set(loading, "bottom", `${(CHROME_BAR_HEIGHT - 16) / 2}px`);
    set(loading, "width", "16px");
    set(loading, "height", "16px");
    set(loading, "box-sizing", "border-box");
    set(loading, "border", "2px solid currentColor");
    set(loading, "border-top-color", "transparent");
    set(loading, "border-radius", "50%");
    set(loading, "animation", "qchat-chrome-spin 0.8s linear infinite");
    element.appendChild(loading);

    root.appendChild(element);
    bar = element;
    ensureStyle();
  }

  function renderNavigation(navigation: ViewNavigationBarChrome | null): void {
    if (navigation === null) {
      if (bar) {
        root.removeChild(bar);
        bar = null;
        title = null;
        back = null;
        home = null;
        homeRoute = "";
        loading = null;
      }
      return;
    }
    if (!bar) build();
    if (!bar || !title || !back || !home || !loading) return;
    set(bar, "background", navigation.backgroundColor);
    set(bar, "color", navigation.frontColor);
    title.textContent = navigation.title;
    set(back, "display", navigation.back ? "flex" : "none");
    homeRoute = navigation.homeRoute;
    set(home, "display", navigation.home ? "flex" : "none");
    // WeChat shows the home affordance beside the back arrow when the page can
    // go back; otherwise it takes the left slot on its own.
    set(home, "left", navigation.back ? "48px" : "8px");
    set(loading, "display", navigation.loading ? "block" : "none");
  }

  function buildTabItem(
    item: ViewTabBarItem,
    index: number,
    selected: boolean,
    tab: ViewTabBar,
  ): DomElementLike {
    const button = document.createElement("div");
    button.setAttribute("role", "tab");
    button.setAttribute("data-qchat-tab-index", String(index));
    button.setAttribute("data-selected", selected ? "true" : "false");
    button.setAttribute("aria-selected", selected ? "true" : "false");
    button.setAttribute("aria-label", item.text);
    set(button, "position", "relative");
    set(button, "flex", "1");
    set(button, "display", "flex");
    set(button, "flex-direction", "column");
    set(button, "align-items", "center");
    set(button, "justify-content", "center");
    set(button, "gap", "2px");
    set(button, "min-width", "0");
    set(button, "cursor", "pointer");
    set(button, "color", selected ? tab.selectedColor : tab.color);

    const iconPath = selected && item.selectedIconPath !== "" ? item.selectedIconPath : item.iconPath;
    if (iconPath !== "") {
      const image = document.createElement("img");
      image.setAttribute("src", iconPath);
      image.setAttribute("alt", "");
      set(image, "width", "24px");
      set(image, "height", "24px");
      set(image, "object-fit", "contain");
      set(image, "pointer-events", "none");
      button.appendChild(image);
    }

    const label = document.createElement("span");
    label.setAttribute("data-qchat-tab-text", "");
    label.textContent = item.text;
    set(label, "font-size", "10px");
    set(label, "line-height", "1.2");
    set(label, "max-width", "100%");
    set(label, "overflow", "hidden");
    set(label, "white-space", "nowrap");
    set(label, "text-overflow", "ellipsis");
    button.appendChild(label);

    if (item.redDot || item.badge !== null) {
      const badge = document.createElement("span");
      badge.setAttribute("data-qchat-tab-badge", item.badge !== null ? "text" : "dot");
      if (item.badge !== null) badge.textContent = item.badge;
      set(badge, "position", "absolute");
      set(badge, "top", iconPath !== "" ? "1px" : "3px");
      set(badge, "left", "50%");
      set(badge, "margin-left", iconPath !== "" ? "8px" : "18px");
      set(badge, "min-width", item.badge !== null ? "16px" : "8px");
      set(badge, "height", item.badge !== null ? "16px" : "8px");
      set(badge, "box-sizing", "border-box");
      set(badge, "padding", item.badge !== null ? "0 4px" : "0");
      set(badge, "border-radius", "8px");
      set(badge, "background", "#fa5151");
      set(badge, "color", "#ffffff");
      set(badge, "font-size", "10px");
      set(badge, "line-height", "16px");
      set(badge, "text-align", "center");
      set(badge, "pointer-events", "none");
      button.appendChild(badge);
    }

    button.addEventListener("click", () => {
      if (pendingTab) return;
      pendingTab = true;
      let outcome: unknown;
      try {
        outcome = options.onTabTap(index);
      } catch {
        pendingTab = false;
        return;
      }
      Promise.resolve(outcome)
        .catch(() => undefined)
        .finally(() => {
          pendingTab = false;
        });
    });
    return button;
  }

  function renderTabBar(tab: ViewTabBar | null, hasNavigation: boolean): void {
    if (tab === null) {
      if (tabBar) {
        root.removeChild(tabBar);
        tabBar = null;
      }
      return;
    }
    if (!tabBar) {
      tabBar = document.createElement("div");
      tabBar.setAttribute("data-qchat-tabbar", "");
      tabBar.setAttribute("role", "navigation");
      root.appendChild(tabBar);
      ensureStyle();
    }
    const position = tab.position === "top" ? "top" : "bottom";
    set(tabBar, "position", "fixed");
    set(tabBar, "left", "0");
    set(tabBar, "right", "0");
    set(tabBar, "height", `${TAB_BAR_HEIGHT}px`);
    set(tabBar, "box-sizing", "border-box");
    set(tabBar, "display", "flex");
    set(tabBar, "align-items", "stretch");
    set(tabBar, "background", tab.backgroundColor);
    set(tabBar, "z-index", "2147483000");
    if (position === "top") {
      set(tabBar, "top", hasNavigation ? ROOT_PADDING : "0px");
      set(tabBar, "bottom", "auto");
      set(tabBar, "border-bottom", `1px solid ${tab.borderStyle === "white" ? "rgba(255,255,255,.33)" : "rgba(0,0,0,.33)"}`);
      set(tabBar, "border-top", "0");
    } else {
      set(tabBar, "top", "auto");
      set(tabBar, "bottom", "0");
      set(tabBar, "border-top", `1px solid ${tab.borderStyle === "white" ? "rgba(255,255,255,.33)" : "rgba(0,0,0,.33)"}`);
      set(tabBar, "border-bottom", "0");
    }
    while (tabBar.childNodes.length > 0) {
      const child = tabBar.childNodes[0];
      if (!child) break;
      tabBar.removeChild(child);
    }
    for (let index = 0; index < tab.items.length; index += 1) {
      const item = tab.items[index];
      if (!item) continue;
      tabBar.appendChild(buildTabItem(item, index, index === tab.selected, tab));
    }
  }

  function applyPullDownGeometry(): void {
    if (!pullDown) return;
    const height = pullRefreshing ? Math.max(pullDistance, PULL_DOWN_THRESHOLD) : pullDistance;
    set(pullDown, "height", `${height}px`);
    pullDown.setAttribute(
      "data-qchat-pulldown-state",
      pullRefreshing ? "refreshing" : height > 0 ? "pulling" : "idle",
    );
  }

  function removePullDown(): void {
    if (pullDown) {
      root.removeChild(pullDown);
      pullDown = null;
    }
    pullDistance = 0;
    pullRefreshing = false;
  }

  /**
   * The page pull-down indicator sits under the navigation bar, on the page
   * background, and grows with the finger. It is part of the chrome so a page
   * transition cannot leave a stale spinner behind.
   */
  function renderPullDown(config: ViewPullDownRefresh | null, hasNavigation: boolean): void {
    if (config === null) {
      removePullDown();
      return;
    }
    if (!pullDown) {
      const element = document.createElement("div");
      element.setAttribute("data-qchat-pulldown", "");
      element.setAttribute("role", "progressbar");
      element.setAttribute("aria-label", "Refreshing");
      element.setAttribute("data-qchat-pulldown-state", "idle");
      set(element, "position", "fixed");
      set(element, "left", "0");
      set(element, "right", "0");
      set(element, "box-sizing", "border-box");
      set(element, "display", "flex");
      set(element, "align-items", "center");
      set(element, "justify-content", "center");
      set(element, "overflow", "hidden");
      set(element, "height", "0px");
      set(element, "z-index", "2147482999");
      const spinner = document.createElement("div");
      spinner.setAttribute("data-qchat-pulldown-spinner", "");
      set(spinner, "width", "20px");
      set(spinner, "height", "20px");
      set(spinner, "box-sizing", "border-box");
      set(spinner, "border", "2px solid currentColor");
      set(spinner, "border-top-color", "transparent");
      set(spinner, "border-radius", "50%");
      set(spinner, "animation", "qchat-chrome-spin 0.8s linear infinite");
      element.appendChild(spinner);
      root.appendChild(element);
      pullDown = element;
      ensureStyle();
    }
    set(pullDown, "top", hasNavigation ? ROOT_PADDING : SAFE_TOP);
    set(pullDown, "background", config.backgroundColor);
    set(pullDown, "color", config.textStyle === "light" ? "#ffffff" : "#000000");
    applyPullDownGeometry();
  }

  /**
   * `wx.showToast` and `wx.showLoading` are part of WeChat's chrome, not the
   * page tree: the WebView draws them, so they sit above the rendered page and
   * survive a `setData` patch. Both are removed by a page transition because a
   * stale toast must never follow a new page.
   */
  function removeToast(): void {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (toast) {
      root.removeChild(toast);
      toast = null;
    }
  }

  function showToastOverlay(options: ViewToast): void {
    if (destroyed) return;
    removeToast();
    const element = document.createElement("div");
    element.setAttribute("data-qchat-toast", options.icon);
    element.setAttribute("role", "status");
    element.setAttribute("aria-live", "polite");
    set(element, "position", "fixed");
    set(element, "top", "0");
    set(element, "left", "0");
    set(element, "right", "0");
    set(element, "bottom", "0");
    set(element, "display", "flex");
    set(element, "align-items", "center");
    set(element, "justify-content", "center");
    set(element, "pointer-events", "none");
    set(element, "z-index", "2147483002");

    const box = document.createElement("div");
    box.setAttribute("data-qchat-toast-box", "");
    set(box, "background", "rgba(0,0,0,0.7)");
    set(box, "color", "#ffffff");
    set(box, "border-radius", "10px");
    set(box, "padding", "16px 20px");
    set(box, "min-width", "96px");
    set(box, "max-width", "70%");
    set(box, "box-sizing", "border-box");
    set(box, "display", "flex");
    set(box, "flex-direction", "column");
    set(box, "align-items", "center");
    set(box, "gap", "8px");
    set(box, "text-align", "center");
    element.appendChild(box);

    const icon = document.createElement("div");
    icon.setAttribute("data-qchat-toast-icon", options.icon);
    set(icon, "display", options.icon === "none" ? "none" : "block");
    set(icon, "width", "36px");
    set(icon, "height", "36px");
    set(icon, "line-height", "36px");
    set(icon, "font-size", "34px");
    set(icon, "text-align", "center");
    if (options.icon === "loading") {
      set(icon, "box-sizing", "border-box");
      set(icon, "width", "28px");
      set(icon, "height", "28px");
      set(icon, "border", "2px solid #ffffff");
      set(icon, "border-top-color", "transparent");
      set(icon, "border-radius", "50%");
      set(icon, "animation", "qchat-chrome-spin 0.8s linear infinite");
    } else if (options.icon === "success") {
      icon.textContent = "\u2713";
    } else if (options.icon === "error") {
      icon.textContent = "\u2715";
    }
    box.appendChild(icon);

    const title = document.createElement("div");
    title.setAttribute("data-qchat-toast-title", "");
    title.textContent = options.title;
    set(title, "font-size", "16px");
    set(title, "line-height", "1.35");
    set(title, "word-break", "break-word");
    box.appendChild(title);

    root.appendChild(element);
    ensureStyle();
    toast = element;
    if (options.duration > 0) {
      toastTimer = setTimeout(() => {
        toastTimer = null;
        removeToast();
      }, options.duration);
    }
  }

  function hideToastOverlay(): void {
    removeToast();
  }

  function buildLoadingOverlay(): void {
    const element = document.createElement("div");
    element.setAttribute("data-qchat-loading", "");
    element.setAttribute("role", "status");
    element.setAttribute("aria-live", "polite");
    set(element, "position", "fixed");
    set(element, "top", "0");
    set(element, "left", "0");
    set(element, "right", "0");
    set(element, "bottom", "0");
    set(element, "display", "flex");
    set(element, "align-items", "center");
    set(element, "justify-content", "center");
    set(element, "z-index", "2147483002");

    const box = document.createElement("div");
    box.setAttribute("data-qchat-loading-box", "");
    set(box, "background", "rgba(0,0,0,0.7)");
    set(box, "color", "#ffffff");
    set(box, "border-radius", "10px");
    set(box, "padding", "16px 20px");
    set(box, "min-width", "104px");
    set(box, "max-width", "70%");
    set(box, "box-sizing", "border-box");
    set(box, "display", "flex");
    set(box, "flex-direction", "column");
    set(box, "align-items", "center");
    set(box, "gap", "10px");
    set(box, "text-align", "center");
    element.appendChild(box);

    const spinner = document.createElement("div");
    spinner.setAttribute("data-qchat-loading-spinner", "");
    set(spinner, "width", "24px");
    set(spinner, "height", "24px");
    set(spinner, "box-sizing", "border-box");
    set(spinner, "border", "2px solid #ffffff");
    set(spinner, "border-top-color", "transparent");
    set(spinner, "border-radius", "50%");
    set(spinner, "animation", "qchat-chrome-spin 0.8s linear infinite");
    box.appendChild(spinner);

    const title = document.createElement("div");
    title.setAttribute("data-qchat-loading-title", "");
    set(title, "font-size", "14px");
    set(title, "line-height", "1.35");
    set(title, "word-break", "break-word");
    box.appendChild(title);

    root.appendChild(element);
    ensureStyle();
    loadingOverlay = element;
    loadingTitle = title;
  }

  function showLoadingOverlay(options: ViewLoading): void {
    if (destroyed) return;
    if (!loadingOverlay) buildLoadingOverlay();
    if (!loadingOverlay || !loadingTitle) return;
    set(loadingOverlay, "display", "flex");
    set(loadingOverlay, "background", options.mask ? "rgba(0,0,0,0.15)" : "transparent");
    set(loadingOverlay, "pointer-events", options.mask ? "auto" : "none");
    loadingTitle.textContent = options.title;
    set(loadingTitle, "display", options.title.length > 0 ? "block" : "none");
  }

  function hideLoadingOverlay(): void {
    if (loadingOverlay) {
      root.removeChild(loadingOverlay);
      loadingOverlay = null;
      loadingTitle = null;
    }
  }

  /** WeChat follows the resolved theme; the host writes it on `<html>`. */
  function darkTheme(): boolean {
    return document.documentElement.getAttribute?.("data-theme") === "dark";
  }

  function closeModal(error?: ViewOverlayError): void {
    if (modal) {
      root.removeChild(modal);
      modal = null;
    }
    const pending = pendingModal;
    pendingModal = null;
    if (!pending) return;
    if (error) pending.reject(error);
    else pending.resolve({ confirm: false, cancel: true });
  }

  function createDialogButton(label: string, action: string, color: string, borderLeft: boolean, dark: boolean): DomElementLike {
    const button = document.createElement("div");
    button.setAttribute("data-qchat-modal-action", action);
    button.setAttribute("role", "button");
    button.textContent = label;
    set(button, "flex", "1");
    set(button, "padding", "14px 8px");
    set(button, "text-align", "center");
    set(button, "font-size", "17px");
    set(button, "line-height", "1.2");
    set(button, "color", color);
    set(button, "cursor", "pointer");
    if (borderLeft) set(button, "border-left", `0.5px solid ${dark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.12)"}`);
    return button;
  }

  /** `wx.showModal` is chrome: the WebView draws it above the page tree. */
  function showModalOverlay(options: ViewModal): Promise<ViewModalResult> {
    if (destroyed) {
      return Promise.reject<ViewModalResult>({ code: "VIEW_COMMAND_FAILED", message: "The view is closed." });
    }
    // A second modal replaces the first; the page gets an honest failure for
    // the call that can no longer be answered.
    closeModal({ code: "VIEW_COMMAND_FAILED", message: "The modal was replaced by another call." });
    const dark = darkTheme();
    const surface = dark ? "#2c2c2c" : "#ffffff";
    const text = dark ? "#e5e5e5" : "#191919";
    const secondary = dark ? "#b2b2b2" : "#888888";
    const line = dark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.12)";

    const overlay = document.createElement("div");
    overlay.setAttribute("data-qchat-modal", "");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    set(overlay, "position", "fixed");
    set(overlay, "top", "0");
    set(overlay, "left", "0");
    set(overlay, "right", "0");
    set(overlay, "bottom", "0");
    set(overlay, "display", "flex");
    set(overlay, "align-items", "center");
    set(overlay, "justify-content", "center");
    set(overlay, "background", "rgba(0,0,0,0.5)");
    set(overlay, "z-index", "2147483003");

    const box = document.createElement("div");
    box.setAttribute("data-qchat-modal-box", "");
    set(box, "width", "80%");
    set(box, "max-width", "320px");
    set(box, "background", surface);
    set(box, "color", text);
    set(box, "border-radius", "12px");
    set(box, "overflow", "hidden");
    set(box, "display", "flex");
    set(box, "flex-direction", "column");
    set(box, "box-shadow", "0 12px 32px rgba(0,0,0,0.28)");
    overlay.appendChild(box);

    if (options.title.length > 0) {
      const heading = document.createElement("div");
      heading.setAttribute("data-qchat-modal-title", "");
      heading.textContent = options.title;
      set(heading, "padding", "24px 24px 0");
      set(heading, "font-size", "17px");
      set(heading, "font-weight", "600");
      set(heading, "line-height", "1.35");
      set(heading, "text-align", "center");
      set(heading, "word-break", "break-word");
      box.appendChild(heading);
    }

    if (options.content.length > 0) {
      const body = document.createElement("div");
      body.setAttribute("data-qchat-modal-content", "");
      body.textContent = options.content;
      set(body, "padding", "8px 24px 24px");
      set(body, "font-size", "15px");
      set(body, "line-height", "1.5");
      set(body, "color", options.title.length > 0 ? secondary : text);
      set(body, "text-align", "center");
      set(body, "white-space", "pre-wrap");
      set(body, "word-break", "break-word");
      set(body, "max-height", "50vh");
      set(body, "overflow-y", "auto");
      box.appendChild(body);
    }

    const actions = document.createElement("div");
    actions.setAttribute("data-qchat-modal-actions", "");
    set(actions, "display", "flex");
    set(actions, "border-top", `0.5px solid ${line}`);
    box.appendChild(actions);

    if (options.showCancel) {
      const cancel = createDialogButton(options.cancelText, "cancel", secondary, false, dark);
      cancel.addEventListener("click", () => {
        const pending = pendingModal;
        if (modal) {
          root.removeChild(modal);
          modal = null;
        }
        pendingModal = null;
        pending?.resolve({ confirm: false, cancel: true });
      });
      actions.appendChild(cancel);
    }
    const confirm = createDialogButton(options.confirmText, "confirm", "#576B95", options.showCancel, dark);
    confirm.addEventListener("click", () => {
      const pending = pendingModal;
      if (modal) {
        root.removeChild(modal);
        modal = null;
      }
      pendingModal = null;
      pending?.resolve({ confirm: true, cancel: false });
    });
    actions.appendChild(confirm);

    root.appendChild(overlay);
    ensureStyle();
    modal = overlay;
    return new Promise<ViewModalResult>((resolve, reject) => {
      pendingModal = { resolve, reject };
    });
  }

  function closeSheet(error?: ViewOverlayError): void {
    if (sheet) {
      root.removeChild(sheet);
      sheet = null;
    }
    const pending = pendingSheet;
    pendingSheet = null;
    if (!pending) return;
    if (error) pending.reject(error);
  }

  /** `wx.showActionSheet` is chrome, anchored to the bottom edge. */
  function showActionSheetOverlay(options: ViewActionSheet): Promise<ViewActionSheetResult> {
    if (destroyed) {
      return Promise.reject<ViewActionSheetResult>({ code: "VIEW_COMMAND_FAILED", message: "The view is closed." });
    }
    closeSheet({ code: "VIEW_COMMAND_FAILED", message: "The action sheet was replaced by another call." });
    const dark = darkTheme();
    const surface = dark ? "#2c2c2c" : "#ffffff";
    const text = dark ? "#e5e5e5" : "#191919";
    const secondary = dark ? "#b2b2b2" : "#888888";
    const line = dark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.12)";

    const overlay = document.createElement("div");
    overlay.setAttribute("data-qchat-sheet", "");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    set(overlay, "position", "fixed");
    set(overlay, "top", "0");
    set(overlay, "left", "0");
    set(overlay, "right", "0");
    set(overlay, "bottom", "0");
    set(overlay, "display", "flex");
    set(overlay, "flex-direction", "column");
    set(overlay, "justify-content", "flex-end");
    set(overlay, "background", "rgba(0,0,0,0.5)");
    set(overlay, "z-index", "2147483003");
    overlay.addEventListener("click", () => closeSheet({ code: "API_CANCELLED", message: "The action sheet was dismissed." }));

    const panel = document.createElement("div");
    panel.setAttribute("data-qchat-sheet-panel", "");
    set(panel, "padding-bottom", "env(safe-area-inset-bottom, 0px)");
    set(panel, "background", surface);
    set(panel, "color", text);
    // A tap on the panel must not reach the dismissing mask behind it.
    panel.addEventListener("click", (event) => event.stopPropagation());
    overlay.appendChild(panel);

    if (options.alertText.length > 0) {
      const alert = document.createElement("div");
      alert.setAttribute("data-qchat-sheet-alert", "");
      alert.textContent = options.alertText;
      set(alert, "padding", "14px 20px");
      set(alert, "font-size", "13px");
      set(alert, "line-height", "1.4");
      set(alert, "color", secondary);
      set(alert, "text-align", "center");
      set(alert, "border-bottom", `0.5px solid ${line}`);
      set(alert, "word-break", "break-word");
      panel.appendChild(alert);
    }

    for (let index = 0; index < options.itemList.length; index += 1) {
      const item = document.createElement("div");
      item.setAttribute("data-qchat-sheet-item", "");
      item.setAttribute("data-index", String(index));
      item.setAttribute("role", "button");
      item.textContent = options.itemList[index];
      set(item, "padding", "15px 20px");
      set(item, "font-size", "17px");
      set(item, "line-height", "1.3");
      set(item, "text-align", "center");
      set(item, "color", options.itemColor ?? text);
      set(item, "cursor", "pointer");
      set(item, "border-bottom", `0.5px solid ${line}`);
      set(item, "word-break", "break-word");
      item.addEventListener("click", () => {
        const pending = pendingSheet;
        if (sheet) {
          root.removeChild(sheet);
          sheet = null;
        }
        pendingSheet = null;
        pending?.resolve({ tapIndex: index });
      });
      panel.appendChild(item);
    }

    const cancel = document.createElement("div");
    cancel.setAttribute("data-qchat-sheet-cancel", "");
    cancel.setAttribute("role", "button");
    cancel.textContent = "Cancel";
    set(cancel, "margin-top", "8px");
    set(cancel, "padding", "15px 20px");
    set(cancel, "font-size", "17px");
    set(cancel, "line-height", "1.3");
    set(cancel, "text-align", "center");
    set(cancel, "color", secondary);
    set(cancel, "cursor", "pointer");
    cancel.addEventListener("click", () => closeSheet({ code: "API_CANCELLED", message: "The action sheet was dismissed." }));
    panel.appendChild(cancel);

    root.appendChild(overlay);
    ensureStyle();
    sheet = overlay;
    return new Promise<ViewActionSheetResult>((resolve, reject) => {
      pendingSheet = { resolve, reject };
    });
  }

  function dismissOverlays(): void {
    closeModal({ code: "VIEW_COMMAND_FAILED", message: "The page changed before the modal was answered." });
    closeSheet({ code: "VIEW_COMMAND_FAILED", message: "The page changed before an item was chosen." });
  }

  function render(): void {
    if (destroyed) return;
    const navigation = navigationFor(base, meta);
    const tabs = visibleTabBar(base);
    renderNavigation(navigation);
    renderTabBar(tabs, navigation !== null);
    renderPullDown(visiblePullDown(base), navigation !== null);
    setPageInsets(navigation !== null, tabs);
  }

  function clearAll(): void {
    renderNavigation(null);
    renderTabBar(null, false);
    removePullDown();
    removeToast();
    hideLoadingOverlay();
    setPageInsets(false, null);
  }

  return {
    apply(chrome: ViewChrome): void {
      if (!validateViewChrome(chrome)) throw new Error("invalid view chrome");
      base = chrome;
      // The host snapshot is newer information than the page-meta snapshot the
      // host has already echoed, so it becomes authoritative.
      meta = null;
      render();
    },

    applyPageMeta(next: PageMeta): void {
      meta = next;
      render();
    },

    resetPageMeta(): void {
      meta = null;
      render();
    },

    setPullDown(distance: number, refreshing: boolean): void {
      if (destroyed) return;
      if ((base.pullDown ?? null) === null) return;
      pullDistance = Number.isFinite(distance) ? Math.max(0, Math.min(200, Math.round(distance))) : 0;
      pullRefreshing = refreshing;
      applyPullDownGeometry();
    },

    showToast(toast: ViewToast): void {
      showToastOverlay(toast);
    },

    hideToast(): void {
      hideToastOverlay();
    },

    showLoading(loading: ViewLoading): void {
      showLoadingOverlay(loading);
    },

    hideLoading(): void {
      hideLoadingOverlay();
    },

    showModal(modal: ViewModal): Promise<ViewModalResult> {
      return showModalOverlay(modal);
    },

    showActionSheet(sheet: ViewActionSheet): Promise<ViewActionSheetResult> {
      return showActionSheetOverlay(sheet);
    },

    dismissOverlays(): void {
      dismissOverlays();
    },

    clear(): void {
      base = { navigation: null, tabBar: null };
      meta = null;
      dismissOverlays();
      clearAll();
    },

    destroy(): void {
      destroyed = true;
      dismissOverlays();
      clearAll();
      if (style) {
        styleHost?.removeChild(style);
        style = null;
        styleHost = null;
      }
    },
  };
}
