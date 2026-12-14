import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createServiceHost } from "../src/index.js";
import { createProbeApp } from "./fixtures.js";
import { baseLibrary, skip } from "./helpers.js";

/**
 * The host's own `wx.showToast` / `wx.showLoading` / `wx.showModal` surface.
 *
 * WeChat draws those natively above the page. A QChat Mini Program runs in a
 * WebView with no native layer above it, so each host ships an in-page overlay
 * (`#qchat-ui`, driven by `window.__qchatUI`) and the dispatchers answer the
 * five APIs. Before this existed the dispatchers fell through to
 * `fail not supported`, so an order rejected for an insufficient balance looked
 * like a dead button: the page said nothing and the user saw nothing.
 *
 * Android owns the overlay in Kotlin, iOS in Swift. Reading the shipped sources
 * keeps this test on the bytes that actually run and catches a fix applied to
 * one host only.
 */
const ANDROID =
  "android/src/main/kotlin/com/qchat/miniapp/wechat/WechatViewHost.kt";
const IOS = "ios/Sources/qchat_miniapp_wechat_runtime/WechatViewHost.swift";
const ANDROID_BRIDGE =
  "android/src/main/kotlin/com/qchat/miniapp/wechat/WechatRuntimeBridge.kt";
const IOS_BRIDGE =
  "ios/Sources/qchat_miniapp_wechat_runtime/WechatRuntimeBridge.swift";

function source(file: string): string {
  return fs
    .readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
}

/** The inline `<script>` that carries `__qchatUI`, without its indentation. */
function uiScript(file: string): string {
  const blocks = /<script>([\s\S]*?)<\/script>/g;
  const text = source(file);
  for (const match of text.matchAll(blocks)) {
    if (match[1]!.includes("__qchatUI")) return match[1]!;
  }
  assert.fail(`${file}: view.html must carry the __qchatUI <script>`);
}

function normalize(script: string): string {
  return script
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("//"))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

test("Android and iOS draw the same in-page overlay", () => {
  assert.equal(normalize(uiScript(IOS)), normalize(uiScript(ANDROID)));
});

test("the overlay exposes the APIs the base library calls", () => {
  const script = uiScript(ANDROID);
  assert.match(script, /layer\.id === 'qchat-ui'|layer\.id = 'qchat-ui'/);
  assert.match(script, /window\.__qchatUI = \{/);
  for (const method of ["toast", "hideToast", "loading", "hideLoading", "modal"]) {
    assert.match(
      script,
      new RegExp(`\\b${method}: function`),
      `__qchatUI.${method} is missing`,
    );
  }
  // A dialog's answer has to come back through the page's normal bridge so the
  // host can resolve the `wx.showModal` callback.
  assert.match(script, /window\.WeixinJSBridge\.invoke\('__qchatDialog'/);
  // The app's own theme drives the card, not a hard-coded light sheet.
  assert.match(script, /data-theme/);
});

test("a dialog ignores the base library's own labels and colours", () => {
  // `_showModal` fills the optional fields before the host sees the call:
  // confirmText "确定", cancelText "取消", confirmColor "#576B95",
  // cancelColor "#000000" (dark: "#7D90A9" / "#AAAAAA"). Answering those with
  // QChat's labels and CSS colours is what keeps a Vietnamese app from
  // showing WeChat's Chinese buttons.
  for (const file of [ANDROID, IOS]) {
    const script = uiScript(file);
    assert.match(
      script,
      /own\(options\.cancelText, \['取消', 'cancel', 'huỷ'\]\)/,
      `${file}: the library's cancel label must fall through to QChat's`,
    );
    assert.match(
      script,
      /own\(options\.confirmText, \['确定', 'ok', 'done', 'đồng ý'\]\)/,
      `${file}: the library's confirm label must fall through to QChat's`,
    );
    assert.match(script, /own\(options\.cancelColor, \['#000000', '#aaaaaa'\]\)/);
    assert.match(script, /own\(options\.confirmColor, \['#576b95', '#7d90a9'\]\)/);
  }
});

test("the dialog card paints above its mask", () => {
  for (const file of [ANDROID, IOS]) {
    const text = source(file);
    const mask = text.match(/#qchat-ui \.mask\{([^}]*)\}/);
    const card = text.match(/#qchat-ui \.modal\{([^}]*)\}/);
    assert.ok(mask, `${file}: no mask rule`);
    assert.ok(card, `${file}: no modal rule`);
    // Two absolutely positioned siblings with no z-index can invert on an
    // engine that paints positioned boxes in a different order; a dimmed card
    // over its own mask is what that looks like to the user.
    assert.match(mask[1]!, /z-index:1;/);
    assert.match(card[1]!, /z-index:2;/);
  }
});

test("the dark card keeps the accent on its confirm button", () => {
  // The dark rule that dims every card button also matched `.ok`, so the
  // dialog's primary action lost its accent and read as disabled. Measured in
  // Chromium: `rgb(154, 164, 178)` instead of the blue.
  for (const file of [ANDROID, IOS]) {
    assert.match(
      source(file),
      /#qchat-ui\[data-theme="dark"\] \.modal \.b button\.ok\{color:#5b8cff\}/,
      `${file}: the dark card must restore the confirm accent`,
    );
  }
});

test("both dispatchers answer the five UI APIs and the dialog answer", () => {
  const android = source(ANDROID_BRIDGE);
  const ios = source(IOS_BRIDGE);
  for (const api of ["showToast", "hideToast", "showLoading", "hideLoading"]) {
    assert.ok(
      android.includes(`"${api}"`),
      `Android dispatch is missing ${api}`,
    );
    assert.ok(ios.includes(`"${api}"`), `iOS dispatch is missing ${api}`);
  }
  assert.ok(android.includes('"showModal"'));
  assert.ok(ios.includes('"showModal"'));
  assert.ok(android.includes('"__qchatDialog"'));
  assert.ok(ios.includes('"__qchatDialog"'));
  // The answer belongs to the service callback table, not the view's, because
  // `wx.showModal` was called by the page logic in the service realm.
  assert.match(android, /service\?\.invokeCallback\(callback, result\)/);
  assert.match(ios, /service\?\.invokeCallback\(callbackId: callback, result: result\)/);
});

test("both view hosts can drive the overlay", () => {
  for (const file of [ANDROID, IOS]) {
    const text = source(file);
    assert.match(
      text,
      file === ANDROID ? /fun ui\(method: String, options: JSONObject\)/ : /func ui\(_ method: String, options: \[String: Any\]\)/,
      `${file}: the view host must expose ui(method, options)`,
    );
    assert.match(text, /__qchatUI/);
  }
});

test("the Node host records UI calls instead of failing them", { skip }, () => {
  const app = createProbeApp();
  const host = createServiceHost({
    baseLibrary: baseLibrary!,
    appRoot: app.root,
    routes: app.routes,
  });
  try {
    const toast = host.nativeCore.invokeHandler("showToast", {
      title: "Đã đặt lệnh",
      duration: 2000,
    });
    assert.deepEqual(toast, { errMsg: "showToast:ok" });

    const loading = host.nativeCore.invokeHandler("showLoading", { title: "Đang gửi" });
    assert.deepEqual(loading, { errMsg: "showLoading:ok" });

    // Nobody can tap in a headless realm, so a dialog resolves as cancelled
    // rather than leaving the page's callback pending forever.
    const modal = host.nativeCore.invokeHandler("showModal", {
      title: "Đặt lại dữ liệu",
      content: "Xoá toàn bộ?",
    });
    assert.deepEqual(modal, { errMsg: "showModal:ok", confirm: false, cancel: true });

    assert.deepEqual(
      host.overlays.map((entry) => entry.api),
      ["showToast", "showLoading", "showModal"],
    );
    assert.equal(host.overlays[0]!.title, "Đã đặt lệnh");
  } finally {
    host.dispose();
    app.cleanup();
  }
});
