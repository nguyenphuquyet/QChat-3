import assert from "node:assert/strict";
import { test } from "node:test";
import { compileApp, createServiceHost } from "../src/index.js";
import { createProbeApp } from "./fixtures.js";
import { baseLibrary, openEntryPage, skip, toolchain, waitFor } from "./helpers.js";

const ROUTE = "pages/index/index";

test(
  "native invoke dispatcher returns WeChat-shaped payloads and storage",
  { skip },
  async () => {
    const app = createProbeApp();
    const host = createServiceHost({
      baseLibrary: baseLibrary!,
      appRoot: app.root,
      routes: app.routes,
      entryRoute: ROUTE,
    });

    const invoke = (api: string, args: unknown = {}) =>
      host.nativeCore.invokeHandler(api, args, undefined) as Record<
        string,
        any
      >;

    try {
      const compiled = compileApp({ toolchain: toolchain!, appRoot: app.root });
      host.boot();
      openEntryPage(host, ROUTE, 1);
      await waitFor(() =>
        host.publishSink.find((entry) => /vdSyncBatch$/.test(entry.event)),
      );
      assert.equal(host.evaluate("typeof wx"), "object");

      const ab = invoke("getABTestConfig", { experimentId: "x" });
      assert.equal(ab.errMsg, "getABTestConfig:ok");
      assert.equal(ab.testConfig, "0");
      assert.equal(ab.data.testConfig, "0");

      const system = invoke("getSystemInfo", {});
      assert.equal(system.errMsg, "getSystemInfo:ok");
      assert.equal(system.model, "iPhone");
      assert.equal(system.platform, "ios");
      assert.equal(system.SDKVersion, "2.25.3");
      assert.equal(system.screenWidth, 390);
      assert.ok(system.safeArea);

      const network = invoke("getNetworkType", {});
      assert.equal(network.errMsg, "getNetworkType:ok");
      assert.equal(network.networkType, "wifi");
      assert.equal(network.data.networkType, "wifi");

      const missing = invoke("getStorage", { key: "absent" });
      assert.match(missing.errMsg, /data not found/);

      const set = invoke("setStorage", {
        key: "token",
        data: "abc",
        dataType: "String",
      });
      assert.equal(set.errMsg, "setStorage:ok");

      const got = invoke("getStorage", { key: "token" });
      assert.equal(got.errMsg, "getStorage:ok");
      assert.equal(got.data, "abc");
      assert.equal(got.dataType, "String");

      const info = invoke("getStorageInfo", {});
      assert.deepEqual(info.keys, ["token"]);
      assert.ok(info.currentSize > 0);
      assert.equal(info.limitSize, 10240);

      invoke("removeStorage", { key: "token" });
      assert.match(invoke("getStorage", { key: "token" }).errMsg, /data not found/);

      const stat = invoke("statSync", { path: "wxfile://usr/a" });
      assert.equal(stat.errMsg, "statSync:ok");
      assert.equal(stat.stats.isFile, true);

      const wxData = invoke("operateWXData", { data: { api_name: "x" } });
      assert.equal(wxData.data.err_no, 0);
      assert.equal(wxData.data.data, "{}");

      // Unimplemented APIs must fail instead of pretending to succeed: a
      // `wx.connectSocket` / `wx.unzip` caller has to see its `fail` callback.
      const unsupported = invoke("unzip", {
        zipFilePath: "wxfile://tmp/a.zip",
        targetPath: "wxfile://usr",
      });
      assert.equal(unsupported.errMsg, "unzip:fail not supported");

      // `wx.setBackgroundColor` paints the window behind the page, which is
      // what a page shows while it bounces and what a light/dark switch
      // repaints (NOVAX calls it on every `onShow`). It must succeed and reach
      // the embedder instead of failing as unimplemented.
      const painted = invoke("setBackgroundColor", {
        backgroundColor: "#0B0E11",
        backgroundColorTop: "#0B0E11",
        backgroundColorBottom: "#0B0E11",
      });
      assert.equal(painted.errMsg, "setBackgroundColor:ok");
      assert.deepEqual(host.appearance.at(-1), {
        backgroundColor: "#0B0E11",
        backgroundColorTop: "#0B0E11",
        backgroundColorBottom: "#0B0E11",
      });
      assert.equal(
        invoke("setBackgroundColor", { backgroundColor: "red" }).errMsg,
        "setBackgroundColor:fail invalid color",
      );
      // Top/bottom default to `backgroundColor`, like WeChat.
      assert.equal(
        invoke("setBackgroundColor", { backgroundColor: "#fff" }).errMsg,
        "setBackgroundColor:ok",
      );
      assert.deepEqual(host.appearance.at(-1), {
        backgroundColor: "#fff",
        backgroundColorTop: "#fff",
        backgroundColorBottom: "#fff",
      });

      // Through the real base library: sync storage and system info.
      host.evaluate('wx.setStorageSync("num", 42)');
      assert.equal(host.evaluate('wx.getStorageSync("num")'), 42);
      assert.equal(host.evaluate('wx.getStorageSync("missing")'), "");
      const syncInfo = host.evaluate("wx.getStorageInfoSync()") as {
        keys: string[];
      };
      assert.ok(syncInfo.keys.includes("num"));
      const syncSystem = host.evaluate("wx.getSystemInfoSync()") as {
        model: string;
        SDKVersion: string;
      };
      assert.equal(syncSystem.model, "iPhone");
      assert.equal(syncSystem.SDKVersion, "2.25.3");

      // `getDeviceInfo` / `getWindowInfo` / `getAppBaseInfo` read a flat reply
      // from `getSystemInfo({type})`, while `getSystemSetting` reads
      // `reply[type]`.
      const deviceInfo = host.evaluate("wx.getDeviceInfo()") as {
        brand: string;
      };
      assert.equal(deviceInfo.brand, "iPhone");
      const systemSetting = host.evaluate("wx.getSystemSetting()") as {
        wifiEnabled: boolean;
      };
      assert.equal(systemSetting.wifiEnabled, true);
      const windowInfo = host.evaluate("wx.getWindowInfo()") as {
        screenWidth: number;
      };
      assert.equal(windowInfo.screenWidth, 390);

      host.evaluate(
        'globalThis.__net = null; wx.getNetworkType({ success(res) { globalThis.__net = res; } });',
      );
      assert.equal(host.evaluate("globalThis.__net.networkType"), "wifi");

      // The packaged compiler artifacts are still in place after boot.
      assert.ok(compiled.wxml.file);
      // Every native call is recorded with the value returned to the library.
      assert.ok(
        host.bridgeCalls.some(
          (call) =>
            call.api === "getSystemInfo" &&
            (call.result as { model?: string }).model === "iPhone",
        ),
      );
    } finally {
      host.dispose();
      app.cleanup();
    }
  },
);
