/**
 * Contract the QChat view shell must satisfy so the official `WAWebview.js`
 * renders. These helpers produce the same bootstrap data the WeChat page-frame
 * webview receives from the native layer.
 *
 * The view shell itself is thin: it owns a browser DOM, a `WeixinJSBridge`
 * object, a numeric `__webviewId__`, and forwards publishes. It never renders a
 * component tree — `WAWebview.js` does that from the service's virtual-DOM
 * stream.
 */

export interface ViewShellConfigOptions {
  routes: string[];
  entryRoute: string;
  /** Numeric webview id. Must be >= 1; the service drops id 0. */
  webviewId: number;
  appId?: string;
  platform?: "ios" | "android";
  sdkVersion?: string;
  navigationBarTitleText?: string;
  /** `app.json.tabBar`; `custom: true` makes the runtime mount the tab bar. */
  tabBar?: unknown;
}

export interface ViewShellGlobals {
  __webviewId__: number;
  __pageFrameStartTime__: number;
  __wxAppCode__: Record<string, unknown>;
}

export interface ViewShellConfig {
  config: Record<string, unknown>;
  globals: ViewShellGlobals;
}

export interface PageInitOptions {
  route: string;
  /** `$gwx` entry key. Defaults to `./<route>.wxml`. */
  wxmlKey?: string;
  /** Whether to call the compiled page stylesheet before `$gwx`. */
  hasWxss?: boolean;
}

export interface StampPublishOptions {
  webviewId: number;
  eventName: string;
  data: unknown;
  /** Explicit ids win over the webview id (mirrors the native transport). */
  webviewIds?: number[];
}

export interface StampedPublish {
  eventName: string;
  data: unknown;
  webviewIds: number[];
}

/** Build the `__wxConfig` and globals the view runtime reads at boot. */
export function createViewShellConfig(
  options: ViewShellConfigOptions,
): ViewShellConfig {
  if (!Number.isInteger(options.webviewId) || options.webviewId < 1) {
    throw new Error(
      "webviewId must be an integer >= 1; the service drops id 0",
    );
  }
  const platform = options.platform ?? "ios";
  const title = options.navigationBarTitleText ?? "Mini Program";
  const windowConfig = {
    navigationBarTitleText: title,
    navigationStyle: "default",
  };
  const pageConfig: Record<string, unknown> = {};
  for (const route of options.routes) {
    pageConfig[`${route}.html`] = { window: windowConfig };
  }

  const config: Record<string, unknown> = {
    isIsolateContext: false,
    platform,
    renderer: "webview",
    pages: options.routes,
    page: pageConfig,
    global: { window: windowConfig },
    tabBar: options.tabBar ?? null,
    subPackages: [],
    plugins: {},
    accountInfo: {
      appId: options.appId ?? "wx0000000000000000",
      envVersion: "develop",
    },
    appLaunchInfo: {
      path: options.entryRoute,
      scene: 1001,
      query: {},
      mode: "default",
    },
    debug: true,
    clientDebug: true,
    isFirstPage: true,
    isLazyLoad: false,
    version: 2,
    SDKVersion: options.sdkVersion ?? "2.25.3",
    clientVersion: 402653184,
    envVersion: "develop",
    host: { env: "WeChat" },
    system: {
      model: "iPhone",
      pixelRatio: 3,
      windowWidth: 390,
      windowHeight: 844,
      platform,
    },
    theme: { theme: "light" },
    window: windowConfig,
  };

  return {
    config,
    globals: {
      __webviewId__: options.webviewId,
      __pageFrameStartTime__: Date.now(),
      __wxAppCode__: {},
    },
  };
}

/**
 * Render the page-init snippet the DevTools page frame injects after the page's
 * WXML and WXSS:
 *
 * 1. call `__wxAppCode__["<route>.wxss"]()` to install the stylesheet,
 * 2. evaluate `$gwx("./<route>.wxml")`,
 * 3. fire `generateFuncReady` (or `__wxAppCodeReadyCallback__`).
 *
 * Step 3 is mandatory: without it the base library never flushes queued
 * `COMPONENT_DEF` / `appDataChange` work and the page stays blank.
 */
export function buildPageInitScript(options: PageInitOptions): string {
  const route = options.route.replace(/^\.?\//, "");
  const wxmlKey = options.wxmlKey ?? `./${route}.wxml`;
  const wxssKey = `${route}.wxss`;

  const lines: string[] = ["(function pageInit() {"];
  if (options.hasWxss !== false) {
    lines.push(
      "  try {",
      `    var wxss = window.__wxAppCode__ && window.__wxAppCode__[${JSON.stringify(wxssKey)}];`,
      '    if (typeof wxss === "function") wxss();',
      "  } catch (error) {",
      '    console.error("page init: wxss rewritor failed", error);',
      "  }",
    );
  }
  lines.push(
    "  var generateFunc;",
    "  try {",
    `    generateFunc = window.$gwx(${JSON.stringify(wxmlKey)});`,
    "  } catch (error) {",
    '    console.error("page init: $gwx failed", error);',
    "    return;",
    "  }",
    '  if (typeof window.__wxAppCodeReadyCallback__ === "function") {',
    "    window.__wxAppCodeReadyCallback__(generateFunc);",
    "  } else {",
    '    document.dispatchEvent(new CustomEvent("generateFuncReady", {',
    "      detail: { generateFunc: generateFunc, pageId: 0 },",
    "    }));",
    "  }",
    "})();",
  );
  return lines.join("\n");
}

/**
 * Stamp the source webview id on a view→service publish. Inside the webview
 * `webviewIds` is empty; the native page-frame layer supplies it, and the
 * service drops events without it.
 */
export function stampViewPublish(options: StampPublishOptions): StampedPublish {
  const ids =
    options.webviewIds && options.webviewIds.length > 0
      ? [...options.webviewIds]
      : [options.webviewId];
  return { eventName: options.eventName, data: options.data, webviewIds: ids };
}
