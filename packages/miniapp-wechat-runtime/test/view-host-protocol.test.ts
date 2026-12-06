import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildPageInitScript,
  createViewShellConfig,
  stampViewPublish,
} from "../src/index.js";

const ROUTE = "pages/index/index";

test("view shell config carries the renderer and webview identity", () => {
  const { config, globals } = createViewShellConfig({
    routes: [ROUTE],
    entryRoute: ROUTE,
    webviewId: 1,
  });

  assert.equal(config.renderer, "webview");
  assert.equal(config.clientDebug, true);
  assert.equal(config.platform, "ios");
  assert.deepEqual(config.pages, [ROUTE]);
  assert.deepEqual((config.appLaunchInfo as { path: string }).path, ROUTE);
  assert.equal(globals.__webviewId__, 1);
  assert.equal(typeof globals.__pageFrameStartTime__, "number");
  assert.deepEqual(globals.__wxAppCode__, {});
});

test("view shell rejects webview id 0", () => {
  assert.throws(
    () =>
      createViewShellConfig({
        routes: [ROUTE],
        entryRoute: ROUTE,
        webviewId: 0,
      }),
    /webviewId must be an integer >= 1/,
  );
});

test("page-init script applies wxss, resolves $gwx and fires generateFuncReady", () => {
  const script = buildPageInitScript({ route: ROUTE });

  // 1. the compiled stylesheet is installed first
  assert.match(script, /__wxAppCode__\["pages\/index\/index\.wxss"\]/);
  assert.match(script, /typeof wxss === "function"/);
  assert.ok(
    script.indexOf("wxss") < script.indexOf("$gwx"),
    "wxss rewritor must run before $gwx",
  );

  // 2. the $gwx entry key is the ./ form and is JSON-escaped
  assert.match(script, /\$gwx\("\.\/pages\/index\/index\.wxml"\)/);

  // 3. render is unblocked through generateFuncReady
  assert.match(script, /generateFuncReady/);
  assert.match(script, /generateFunc: generateFunc/);
});

test("page-init script can skip the stylesheet step", () => {
  const script = buildPageInitScript({ route: ROUTE, hasWxss: false });
  assert.doesNotMatch(script, /__wxAppCode__\["pages\/index\/index\.wxss"\]/);
  assert.match(script, /generateFuncReady/);
});

test("view publishes are stamped with the source webview id", () => {
  const stamped = stampViewPublish({
    webviewId: 1,
    eventName: "vdSync",
    data: { data: [11, "node", "tap", {}] },
  });
  assert.equal(stamped.eventName, "vdSync");
  assert.deepEqual(stamped.webviewIds, [1]);
});

test("explicit webview ids win over the shell id", () => {
  const stamped = stampViewPublish({
    webviewId: 1,
    eventName: "vdSync",
    data: {},
    webviewIds: [7, 8],
  });
  assert.deepEqual(stamped.webviewIds, [7, 8]);
});
