/**
 * The chrome the WebView draws around the page tree.
 *
 * PHASE 3 puts WeChat's navigation bar inside the page document, not in QChat's
 * Flutter shell: a Mini App looks the same on every host, and a page that paints
 * its own header can never hide the back affordance. The host sends one
 * `view.chrome` snapshot; this module owns the DOM.
 *
 * The bar is fixed to the top of the view and covers the status-bar inset, so
 * its background reaches the top edge exactly like WeChat's. The page root gets
 * a matching top padding through one CSS variable; the variable is written on
 * `<html>` rather than as an inline `style` on the root, so a `<page-meta>`
 * `page-style` attribute can never wipe it.
 *
 * `<page-meta>` overrides the host snapshot locally (title, colours, custom
 * style) without a roundtrip; the host echoes the same values in the next
 * chrome snapshot, which then becomes authoritative again.
 */

import { validateViewChrome, type PageMeta, type ViewChrome, type ViewNavigationBarChrome } from "@qchat/miniapp-contracts";
import { VIEW_ROOT_ID, type DomDocumentLike, type DomElementLike } from "./dom.js";

/** Height of the title row itself, excluding the status-bar inset. */
export const CHROME_BAR_HEIGHT = 44;
/** Android WebViews report no safe-area inset; 24px matches a common status bar. */
const SAFE_TOP = "env(safe-area-inset-top, 24px)";
const ROOT_PADDING = `calc(${SAFE_TOP} + ${CHROME_BAR_HEIGHT}px)`;
const TOP_VARIABLE = "--qchat-chrome-top";
const STYLE_ID = "qchat-chrome-style";
const STYLE_TEXT = `#${VIEW_ROOT_ID}{padding-top:var(${TOP_VARIABLE}, 0px);box-sizing:border-box}@keyframes qchat-chrome-spin{to{transform:rotate(360deg)}}`;

export interface ViewChromeOptions {
  /** The back affordance routes through the real navigation stack. */
  onBack(): unknown;
}

export interface ViewChromeController {
  /** Apply a validated host snapshot. It supersedes a local page-meta override. */
  apply(chrome: ViewChrome): void;
  /** Apply a `<page-meta>` override on top of the host snapshot. */
  applyPageMeta(meta: PageMeta): void;
  /** Drop a page-meta override (a page transition). */
  resetPageMeta(): void;
  /** Remove the bar (page closed) but keep the controller reusable. */
  clear(): void;
  /** Remove the bar and the style element. */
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

export function createViewChrome(
  document: DomDocumentLike,
  root: DomElementLike,
  options: ViewChromeOptions,
): ViewChromeController {
  let base: ViewChrome = { navigation: null };
  let meta: PageMeta | null = null;
  let bar: DomElementLike | null = null;
  let title: DomElementLike | null = null;
  let back: DomElementLike | null = null;
  let loading: DomElementLike | null = null;
  let style: DomElementLike | null = null;
  let styleHost: DomElementLike | null = null;
  let pending = false;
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

  function setPadding(visible: boolean): void {
    const page = document.documentElement;
    if (!page.style) return;
    if (visible) page.style.setProperty(TOP_VARIABLE, ROOT_PADDING);
    else page.style.setProperty(TOP_VARIABLE, "0px");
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
      if (pending) return;
      pending = true;
      // Send the navigation request in this turn: the WebView owns the tap, and
      // the host resolves it with the real stack result.
      let outcome: unknown;
      try {
        outcome = options.onBack();
      } catch {
        pending = false;
        return;
      }
      Promise.resolve(outcome)
        .catch(() => undefined)
        .finally(() => {
          pending = false;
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

  function render(): void {
    if (destroyed) return;
    const navigation = navigationFor(base, meta);
    if (navigation === null) {
      clearBar();
      return;
    }
    if (!bar) build();
    if (!bar || !title || !back || !loading) return;
    set(bar, "background", navigation.backgroundColor);
    set(bar, "color", navigation.frontColor);
    title.textContent = navigation.title;
    set(back, "display", navigation.back ? "flex" : "none");
    set(loading, "display", navigation.loading ? "block" : "none");
    setPadding(true);
  }

  function clearBar(): void {
    if (bar) {
      root.removeChild(bar);
      bar = null;
      title = null;
      back = null;
      loading = null;
    }
    setPadding(false);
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

    clear(): void {
      base = { navigation: null };
      meta = null;
      clearBar();
    },

    destroy(): void {
      destroyed = true;
      clearBar();
      if (style) {
        styleHost?.removeChild(style);
        style = null;
        styleHost = null;
      }
    },
  };
}
