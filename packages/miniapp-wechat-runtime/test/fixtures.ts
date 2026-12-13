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
  fs.writeFileSync(
    path.join(root, "app.wxss"),
    ".app { display: block; }\npage { background: #fafafa; }\n",
  );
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

function write(root: string, file: string, content: string): void {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

/** Two pages that navigate forward and back, with lifecycle logging. */
export function createMultiPageApp(): ProbeApp {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-multi-"));
  const first = "pages/index/index";
  const second = "pages/second/second";

  write(
    root,
    "app.json",
    JSON.stringify(
      {
        pages: [first, second],
        window: { navigationBarTitleText: "Multi" },
      },
      null,
      2,
    ),
  );
  write(
    root,
    "app.js",
    [
      "App({",
      '  onLaunch() { console.log("APP_ONLAUNCH"); },',
      "});",
      "",
    ].join("\n"),
  );
  write(root, "app.wxss", ".app { display: block; }\n");

  write(
    root,
    `${first}.wxml`,
    [
      '<view class="first">{{ msg }}</view>',
      '<button bindtap="go">go</button>',
      "",
    ].join("\n"),
  );
  write(root, `${first}.wxss`, ".first { color: red; }\n");
  write(root, `${first}.json`, JSON.stringify({ usingComponents: {} }));
  write(
    root,
    `${first}.js`,
    [
      "Page({",
      '  data: { msg: "first" },',
      '  onLoad(query) { console.log("FIRST_ONLOAD", JSON.stringify(query)); },',
      '  onShow() { console.log("FIRST_ONSHOW"); },',
      '  onHide() { console.log("FIRST_ONHIDE"); },',
      "  go() {",
      `    wx.navigateTo({ url: "/${second}?x=1" });`,
      "  },",
      "});",
      "",
    ].join("\n"),
  );

  write(
    root,
    `${second}.wxml`,
    [
      '<view class="second">{{ msg }}</view>',
      '<button bindtap="back">back</button>',
      "",
    ].join("\n"),
  );
  write(root, `${second}.wxss`, ".second { color: blue; }\n");
  write(root, `${second}.json`, JSON.stringify({ usingComponents: {} }));
  write(
    root,
    `${second}.js`,
    [
      "Page({",
      '  data: { msg: "second" },',
      '  onLoad(query) { console.log("SECOND_ONLOAD", JSON.stringify(query)); },',
      '  onShow() { console.log("SECOND_ONSHOW"); },',
      '  onUnload() { console.log("SECOND_ONUNLOAD"); },',
      "  back() {",
      "    wx.navigateBack({ delta: 1 });",
      "  },",
      "});",
      "",
    ].join("\n"),
  );

  return {
    root,
    routes: [first, second],
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/** A page that uses a local custom component with a property binding. */
export function createComponentApp(): ProbeApp {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-comp-"));
  const page = "pages/index/index";
  const component = "components/my-comp/my-comp";

  write(
    root,
    "app.json",
    JSON.stringify({ pages: [page], window: { navigationBarTitleText: "Comp" } }),
  );
  write(root, "app.js", "App({});");
  write(root, "app.wxss", "");
  write(
    root,
    `${page}.json`,
    JSON.stringify({ usingComponents: { "my-comp": `/${component}` } }),
  );
  write(
    root,
    `${page}.js`,
    'Page({ data: { msg: "page", n: 7 } });',
  );
  write(
    root,
    `${page}.wxml`,
    '<view class="page">{{ msg }}</view><my-comp n="{{ n }}" />',
  );
  write(root, `${page}.wxss`, ".page { color: red; }\n");

  write(root, `${component}.json`, JSON.stringify({ component: true }));
  write(
    root,
    `${component}.js`,
    [
      "Component({",
      "  properties: { n: Number },",
      '  data: { prefix: "comp" },',
      "});",
      "",
    ].join("\n"),
  );
  write(
    root,
    `${component}.wxml`,
    '<view class="comp">{{ prefix }} n={{ n }}</view>',
  );
  write(root, `${component}.wxss`, ".comp { color: blue; }\n");

  return {
    root,
    routes: [page],
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/**
 * A page whose custom component is declared only in `app.json`, the way NOVAX
 * declares `<nav-bar>` and `<x-icon>`. The page JSON stays empty, so the
 * component reaches the service only when the app-level `usingComponents` map
 * is inherited by the page.
 */
export function createGlobalComponentApp(): ProbeApp {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-global-"));
  const page = "pages/index/index";
  const component = "components/my-comp/my-comp";

  write(
    root,
    "app.json",
    JSON.stringify({
      pages: [page],
      window: { navigationBarTitleText: "Global" },
      usingComponents: { "my-comp": `/${component}` },
    }),
  );
  write(root, "app.js", "App({});");
  write(root, "app.wxss", "");
  write(root, `${page}.json`, "{}");
  write(root, `${page}.js`, 'Page({ data: { n: 7 } });');
  write(root, `${page}.wxml`, '<my-comp n="{{ n }}" />');
  write(root, `${page}.wxss`, ".page { color: red; }\n");

  write(root, `${component}.json`, JSON.stringify({ component: true }));
  write(
    root,
    `${component}.js`,
    [
      "Component({",
      "  properties: { n: Number },",
      '  data: { prefix: "comp" },',
      "});",
      "",
    ].join("\n"),
  );
  write(
    root,
    `${component}.wxml`,
    '<view class="comp">{{ prefix }} n={{ n }}</view>',
  );
  write(root, `${component}.wxss`, ".comp { color: blue; }\n");

  return {
    root,
    routes: [page],
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/** A `tabBar.custom: true` app with an image asset, like `hoa-novel`. */
export function createTabBarApp(): ProbeApp {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-tabbar-"));
  const page = "pages/home/index";
  const tabBar = "custom-tab-bar/index";

  write(
    root,
    "app.json",
    JSON.stringify({
      pages: [page],
      window: { navigationStyle: "custom" },
      tabBar: {
        custom: true,
        color: "#C4A3B3",
        selectedColor: "#FF4D88",
        list: [{ pagePath: page, text: "Home" }],
      },
    }),
  );
  write(root, "app.js", "App({});");
  write(root, "app.wxss", "page { background: #fff5f9; }\n");
  write(root, `${page}.json`, JSON.stringify({ usingComponents: {} }));
  write(root, `${page}.js`, "Page({});");
  write(root, `${page}.wxml`, '<view class="home">home</view>');
  write(root, `${page}.wxss`, ".home { color: red; }\n");

  write(
    root,
    `${tabBar}.json`,
    JSON.stringify({ component: true }),
  );
  write(
    root,
    `${tabBar}.js`,
    "Component({ data: { selected: 0 } });",
  );
  write(
    root,
    `${tabBar}.wxml`,
    '<view class="bar"><image src="/images/tab-home.svg" /></view>',
  );
  write(root, `${tabBar}.wxss`, ".bar { display: flex; }\n");
  write(root, "images/tab-home.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>');

  return {
    root,
    routes: [page],
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/** A page that calls into a `.wxs` module from its template. */
export function createWxsApp(): ProbeApp {  const root = fs.mkdtempSync(path.join(os.tmpdir(), "qchat-wechat-wxs-"));
  const page = "pages/index/index";

  write(
    root,
    "app.json",
    JSON.stringify({ pages: [page], window: { navigationBarTitleText: "WXS" } }),
  );
  write(root, "app.js", "App({});");
  write(root, "app.wxss", "");
  write(
    root,
    "utils.wxs",
    [
      "module.exports = {",
      "  add: function (a, b) { return a + b; },",
      '  greet: function (name) { return "hi " + name; },',
      "};",
      "",
    ].join("\n"),
  );
  write(
    root,
    `${page}.js`,
    'Page({ data: { a: 1, b: 2, name: "wxs" } });',
  );
  write(
    root,
    `${page}.wxml`,
    [
      '<wxs module="u" src="../../utils.wxs" />',
      '<view class="sum">{{ u.add(a, b) }}</view>',
      '<view class="greet">{{ u.greet(name) }}</view>',
      "",
    ].join("\n"),
  );
  write(root, `${page}.wxss`, ".sum { color: red; }\n");
  write(root, `${page}.json`, JSON.stringify({ usingComponents: {} }));

  return {
    root,
    routes: [page],
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

