/**
 * Reproduction of the owner's "tab shows a blank page" report against a shipped
 * bundle (1.0.3 at the time) and the real `WAService.js`.
 *
 * Usage:
 *   npx tsx scripts/switchtab-probe.mts <app-source-dir> <published-bundle-dir>
 *
 * `<app-source-dir>` holds `app.json` and the page sources; the bundle dir holds
 * `app-service.js` and `app.wxml.js` from the ZIP that was uploaded.
 *
 * Sequence (as on device):
 *  1. service boots; native fakes `custom_event_jsbridge:SYNC {id:1}`
 *  2. entry page: view `vdSync`, native `onAppRoute` for webview 1
 *  3. `wx.switchTab` -> service calls native `switchTab`
 *  4. native closes view 1, opens view 2, delivers `onAppRoute` for webview 2
 *  5. view 2's WAWebview publishes `jsbridge:SYNC`
 *     - the bridge must forward it to the service as
 *       `custom_event_jsbridge:SYNC` with the source id stamped in, then ACK
 *     - without that forward the service never calls `addClient(2)`, so every
 *       publish targeted at webview 2 stays queued in `pending` and the page
 *       stays blank
 *  6. view 2 publishes `GenerateFuncReady`
 */
import { createServiceHost, findBaseLibrary } from "../src/index.js";

const SOURCE = process.argv[2] ?? process.env.QCHAT_PROBE_SOURCE;
const BUNDLE = process.argv[3] ?? process.env.QCHAT_PROBE_BUNDLE;
if (!SOURCE || !BUNDLE) {
  console.error(
    "usage: tsx scripts/switchtab-probe.mts <app-source-dir> <published-bundle-dir>",
  );
  process.exit(2);
}

const ROUTES = [
  "pages/home/index",
  "pages/category/index",
  "pages/shelf/index",
  "pages/mine/index",
  "pages/detail/index",
  "pages/reader/index",
];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function routePayload(route: string, webviewId: number, openType: string) {
  return {
    path: route,
    webviewId,
    viewId: `p${webviewId}`,
    query: {},
    openType,
    renderer: "webview",
    resizing: false,
    page: { window: {} },
  };
}

const baseLibrary = findBaseLibrary();
if (!baseLibrary) throw new Error("Base Library missing");

const host = createServiceHost({
  baseLibrary,
  appRoot: SOURCE,
  appServiceFile: `${BUNDLE}/app-service.js`,
  wxmlFile: `${BUNDLE}/app.wxml.js`,
  routes: ROUTES,
  entryRoute: ROUTES[0],
});

const publishes: string[] = [];
host.onPublish((entry) => {
  const ids = Array.isArray(entry.webviewIds)
    ? entry.webviewIds
    : entry.webviewIds === undefined
      ? []
      : [entry.webviewIds];
  publishes.push(`${entry.event} ids=[${ids.join(",")}]`);
});

host.boot();
await wait(150);

// Native does this once, for the service handshake (WechatRuntimeBridge.onReady).
host.deliver("custom_event_jsbridge:SYNC", { id: 1, enableNTrans: false }, 1);
host.deliverViewPublish("vdSync", { data: [51] }, 1);
host.deliver("onAppRoute", routePayload(ROUTES[0], 1, "appLaunch"), 1);
await wait(400);

console.log("== after entry ==");
console.log("pages:", host.getPageStack().map((p) => `${p.route}#${p.webviewId}`));
console.log(
  "publishes:",
  publishes.filter((line) => line.includes("invokeWebviewMethod") || line.includes("appDataChange")).slice(-4),
);

publishes.length = 0;
host.evaluate("wx.switchTab({ url: '/pages/category/index' })");
await wait(400);

console.log("\n== after switchTab (before view 2 SYNC) ==");
const switchEntry = host.navigation.find((n) => n.type === "switchTab");
const newId = switchEntry?.webviewId ?? -1;
console.log("new webviewId:", newId);
console.log("pages:", host.getPageStack().map((p) => `${p.route}#${p.webviewId}`));
console.log("publishes:", publishes);

// View 2's WAWebview publishes jsbridge:SYNC (payload id is undefined because
// native transport is off). The native bridge must forward it to the service.
publishes.length = 0;
host.deliver(
  "custom_event_jsbridge:SYNC",
  { enableNTrans: false, extra: { ua: "qchat" } },
  newId,
);
await wait(200);

console.log("\n== after forwarding view 2 SYNC ==");
console.log("publishes:", publishes);
console.log(
  "for new id:",
  publishes.filter((line) => line.includes(`ids=[${newId}]`)),
);

// The view publishes GenerateFuncReady once its document ran WAWebview.
publishes.length = 0;
host.deliverViewPublish("GenerateFuncReady", {}, newId);
await wait(400);

console.log("\n== after GenerateFuncReady ==");
console.log("publishes:", publishes);
console.log(
  "for new id:",
  publishes.filter((line) => line.includes(`ids=[${newId}]`)),
);
console.log("last logs:", host.getLogs().slice(-6));
host.dispose();
process.exit(0);
