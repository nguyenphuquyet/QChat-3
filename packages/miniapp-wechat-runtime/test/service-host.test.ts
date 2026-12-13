import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compileApp,
  createServiceHost,
  findBaseLibrary,
  findToolchain,
} from "../src/index.js";
import { createProbeApp } from "./fixtures.js";

const ROUTE = "pages/index/index";

const toolchain = findToolchain();
const baseLibrary = findBaseLibrary();
const skip =
  toolchain && baseLibrary
    ? false
    : [
        !toolchain ? "DevTools compiler binaries missing" : null,
        !baseLibrary
          ? "official Base Library missing (set QCHAT_WECHAT_BASE_LIBRARY)"
          : null,
      ]
        .filter(Boolean)
        .join("; ");

function waitFor<T>(probe: () => T | undefined, timeoutMs = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      const value = probe();
      if (value !== undefined) return resolve(value);
      if (Date.now() - started > timeoutMs) {
        return reject(new Error(`timed out after ${timeoutMs}ms`));
      }
      setTimeout(tick, 25);
    };
    tick();
  });
}

test(
  "official service boots and drives the page through COMPONENT_DEF/vdSync",
  { skip },
  async () => {
    const app = createProbeApp();
    let host: ReturnType<typeof createServiceHost> | undefined;
    try {
      const compiled = compileApp({ toolchain: toolchain!, appRoot: app.root });

      const service = createServiceHost({
        baseLibrary: baseLibrary!,
        appRoot: app.root,
        wxmlFile: compiled.wxml.file,
        routes: app.routes,
        entryRoute: ROUTE,
      });
      host = service;

      service.boot();

      // 1. The host answers the NTrans handshake. Without this every publish is
      //    queued and the page never initialises.
      assert.equal(
        service.deliver(
          "custom_event_jsbridge:SYNC",
          { id: 1, enableNTrans: false },
          1,
        ),
        true,
      );

      // 2. The view's initial publish, then the route that opens the page.
      service.deliverViewPublish(
        "vdSync",
        { data: [51], options: { timestamp: Date.now() } },
        1,
      );
      service.deliver("onAppRoute", {
        path: ROUTE,
        webviewId: 1,
        viewId: "p1",
        query: {},
        openType: "appLaunch",
        renderer: "webview",
        resizing: false,
        page: { window: {} },
      });

      // 3. The base library must register the route, load the page, and emit the
      //    initial virtual-DOM batch.
      const batch = await waitFor(() =>
        service.publishSink.find((entry) => /vdSyncBatch$/.test(entry.event)),
      );

      const ops = (batch.payload as { data: unknown[] }).data;
      assert.ok(
        Array.isArray(ops) && ops.length > 0,
        "vdSyncBatch carries ops",
      );

      const componentDef = ops.find(
        (op): op is [number, unknown, Array<{ is: string }>, string, unknown] =>
          Array.isArray(op) && op[0] === 21,
      );
      assert.ok(componentDef, "COMPONENT_DEF op present");
      assert.equal(componentDef![2][0]!.is, ROUTE);

      const logText = service.getLogs().join("\n");
      assert.match(logText, /BASE_OK/);
      assert.match(logText, /PAGE_ONLOAD/);
      assert.match(logText, /PAGE_ONSHOW/);
    } finally {
      host?.dispose();
      app.cleanup();
    }
  },
);

test("service host rejects a missing app.json", { skip }, () => {
  assert.throws(() =>
    createServiceHost({
      baseLibrary: baseLibrary!,
      appRoot: "Z:\\does-not-exist",
    }),
  );
});

/**
 * The base library's core-js probes `Symbol` with `Object(symbol) instanceof
 * Symbol`. The wrapper comes from the context's `Object`, so it can only be an
 * instance of a context-owned `Symbol`; handing the sandbox Node's `Symbol`
 * made the probe fail, core-js install its polyfill, and native arrays look
 * "not iterable" to `Promise.all` (`TypeError: Target is not iterable` on every
 * `emit`). A vm context already owns a `Symbol`, like a real device's runtime.
 */
test("the service realm keeps its own Symbol, so native arrays iterate", { skip }, () => {
  const app = createProbeApp();
  let host: ReturnType<typeof createServiceHost> | undefined;
  try {
    const compiled = compileApp({ toolchain: toolchain!, appRoot: app.root });
    const service = createServiceHost({
      baseLibrary: baseLibrary!,
      appRoot: app.root,
      wxmlFile: compiled.wxml.file,
      routes: app.routes,
      entryRoute: ROUTE,
    });
    host = service;
    service.boot();

    assert.equal(service.evaluate("typeof Symbol.iterator"), "symbol");
    assert.equal(
      service.evaluate("Object(Symbol()) instanceof Symbol"),
      true,
      "core-js' native-Symbol probe passes",
    );
    assert.equal(service.evaluate("typeof [][Symbol.iterator]"), "function");
  } finally {
    host?.dispose();
    app.cleanup();
  }
});
