import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

/**
 * The view document's stylesheet.
 *
 * Both native hosts embed the same `<style>` in `view.html`; Android owns it in
 * Kotlin, iOS in Swift. Reading it back from the shipped sources keeps the test
 * on the bytes that actually run, and the cross-platform comparison catches a
 * fix applied to one host only.
 */
const ANDROID =
  "android/src/main/kotlin/com/qchat/miniapp/wechat/WechatViewHost.kt";
const IOS = "ios/Sources/qchat_miniapp_wechat_runtime/WechatViewHost.swift";

function source(file: string): string {
  return fs
    .readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
}

function styleBlock(file: string): string {
  const match = /<style>([\s\S]*?)<\/style>/.exec(source(file));
  assert.ok(match, `${file}: view.html must carry an inline <style> block`);
  return match[1]!;
}

/**
 * Normalise the template so the two languages compare equal: strip the
 * per-line indentation left by the raw string, the `/* … *\/` comments and the
 * host's background interpolation (`${…}` vs. `\(…)`).
 */
function normalize(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\$\{[^}]*\}/g, "BACKGROUND")
    .replace(/\\\([^)]*\)/g, "BACKGROUND")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/\s*([{};:,<>])\s*/g, "$1")
    .trim();
}

/**
 * A horizontal `scroll-view` must not stretch its shadow content.
 *
 * `WAWebview.js` (2.25.3) measures a scroll-view by writing a random `#wrap`
 * height, reading `#content.offsetHeight`, then locking `#wrap` to the result
 * (`_checkIsAutoHeight` / `_pageRerender`). `enable-flex` inherits `display:
 * flex` and `align-items: stretch` down the shadow tree, so `#content` stretches
 * to the probe and the probe reads its own random value back: the wrapper locks
 * to that random height and every card stretches with it. NOVAX's mover strip
 * reproduced it at 490px on device and 8700px in a browser, instead of the
 * cards' own ~92px.
 */
test("both view hosts keep horizontal scroll-view content out of the height probe", () => {
  for (const file of [ANDROID, IOS]) {
    const css = normalize(styleBlock(file));
    assert.match(
      css,
      /wx-scroll-view\[scroll-x\]>div>div>div\{align-self:flex-start!important\}/,
      `${file}: the scroll-x height-probe guard is missing`,
    );
  }
});

test("Android and iOS ship the same view stylesheet", () => {
  assert.equal(normalize(styleBlock(IOS)), normalize(styleBlock(ANDROID)));
});

test("the scroll-view guard is emitted inside the same document as the page reset", () => {
  for (const file of [ANDROID, IOS]) {
    const css = normalize(styleBlock(file));
    assert.ok(
      css.startsWith("html,body{margin:0;padding:0;"),
      `${file}: the page reset must stay first in the view stylesheet`,
    );
    assert.ok(
      css.indexOf("wx-scroll-view[scroll-x]") > css.indexOf("scrollbar-width"),
      `${file}: the guard must follow the page reset`,
    );
  }
});
