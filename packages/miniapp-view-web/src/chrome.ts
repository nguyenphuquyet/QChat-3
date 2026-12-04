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

export interface ViewChromeOptions {
  /** The back affordance routes through the real navigation stack. */
  onBack(): unknown;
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
  let style: DomElementLike | null = null;
  let styleHost: DomElementLike | null = null;
  let pendingBack = false;
  let pendingTab = false;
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
        loading = null;
      }
      return;
    }
    if (!bar) build();
    if (!bar || !title || !back || !loading) return;
    set(bar, "background", navigation.backgroundColor);
    set(bar, "color", navigation.frontColor);
    title.textContent = navigation.title;
    set(back, "display", navigation.back ? "flex" : "none");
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

    clear(): void {
      base = { navigation: null, tabBar: null };
      meta = null;
      clearAll();
    },

    destroy(): void {
      destroyed = true;
      clearAll();
      if (style) {
        styleHost?.removeChild(style);
        style = null;
        styleHost = null;
      }
    },
  };
}
