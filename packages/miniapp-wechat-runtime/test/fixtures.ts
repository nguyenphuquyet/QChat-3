import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface ProbeApp {
  root: string;
  routes: string[];
  cleanup(): void;
}

/**
 * Create a throwaway Mini Program used by the compiler and service-host tests.
 * The page mirrors the probe app that proved the official runtime renders and
 * handles a tap: an interpolated view plus a `bindtap` button.
 */
export function createProbeApp(): ProbeApp {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-runtime-"));
  const route = "pages/index/index";
  const pageDir = path.join(root, "pages", "index");
  fs.mkdirSync(pageDir, { recursive: true });

  fs.writeFileSync(
    path.join(root, "app.json"),
    JSON.stringify(
      { pages: [route], window: { navigationBarTitleText: "Probe" } },
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(root, "app.js"),
    [
      "App({",
      '  onLaunch() { console.log("APP_ONLAUNCH"); },',
      '  onShow() { console.log("APP_ONSHOW"); },',
      "  globalData: { launched: false },",
      "});",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(path.join(root, "app.wxss"), ".app { display: block; }\n");
  fs.writeFileSync(
    path.join(pageDir, "index.wxml"),
    [
      '<view class="hi">{{ msg }}</view>',
      '<button bindtap="tap">count={{ count }}</button>',
      "",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(pageDir, "index.wxss"),
    ".hi { color: red; font-size: 12px; }\n",
  );
  fs.writeFileSync(
    path.join(pageDir, "index.json"),
    JSON.stringify({ usingComponents: {} }),
  );
  fs.writeFileSync(
    path.join(pageDir, "index.js"),
    [
      "Page({",
      '  data: { msg: "hello", count: 0 },',
      '  onLoad(query) { console.log("PAGE_ONLOAD", JSON.stringify(query)); },',
      '  onShow() { console.log("PAGE_ONSHOW"); },',
      "  tap() { this.setData({ count: this.data.count + 1 }); },",
      "});",
      "",
    ].join("\n"),
  );

  return {
    root,
    routes: [route],
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
