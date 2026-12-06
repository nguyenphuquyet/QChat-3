# @qchat/miniapp-wechat-runtime

The WeChat-native tier of the QChat Mini Program platform.

It does not reimplement WeChat. It drives the **installed WeChat DevTools**
compiler binaries and boots the **official Base Library** runtimes, then supplies
only the host surfaces a device would supply (transport, webview id, page-init).

This package is deliberately separate from the independent V8.7 runtime packages
(`@qchat/miniapp-compiler`, `@qchat/miniapp-service-runtime`, …). The two coexist;
the official tier never inherits assumptions from the reimplementation.

## Requirements

- The WeChat DevTools install with `wcc.exe` / `wcsc.exe`. Discovery order:
  explicit path → `QCHAT_WECHAT_DEVTOOLS` → the default install root.
- An extracted Base Library containing `WAService.js` and `WAWebview.js`.
  Point at it with `QCHAT_WECHAT_BASE_LIBRARY` (or pass it explicitly).

When either is missing, tests skip instead of failing.

## Modules

```ts
import {
  findToolchain,
  findBaseLibrary,
  compileApp,
  createServiceHost,
  createViewShellConfig,
  buildPageInitScript,
  stampViewPublish,
} from "@qchat/miniapp-wechat-runtime";
```

### Compile

```ts
const toolchain = findToolchain();
if (!toolchain) throw new Error("install WeChat DevTools first");

const compiled = compileApp({ toolchain, appRoot: "./my-miniprogram" });
// compiled.wxml.file   -> app.wxml.js   (one $gwx bundle, all ./<route>.wxml entries)
// compiled.wxss.commFile -> wxss.comm.js (defines setCssToHead)
// compiled.wxss.pageFiles[route] -> <route>.wxss.js
```

`compileApp` reproduces the DevTools invocations exactly, strips UTF-8 BOMs that
`wcsc` rejects, and performs the same string-literal unescape DevTools does with
`eval`, emitting inspectable JavaScript instead.

### App service (logic thread)

```ts
const baseLibrary = findBaseLibrary();
const host = createServiceHost({ baseLibrary: baseLibrary!, appRoot, routes });
host.boot();

host.deliver("custom_event_jsbridge:SYNC", { id: 1, enableNTrans: false }, 1);
host.deliver("onAppRoute", {
  path: route,
  webviewId: 1,
  viewId: "p1",
  renderer: "webview",
});

host.onPublish((entry) => {
  // custom_event_vdSync / custom_event_vdSyncBatch / …
});

host.dispose(); // clear the base library's timers
```

### View shell contract

```ts
const { config, globals } = createViewShellConfig({
  routes: [route],
  entryRoute: route,
  webviewId: 1,
});

// After WAWebview.js boots and the compiled artifacts load:
document.body.append(
  Object.assign(document.createElement("script"), {
    textContent: buildPageInitScript({ route }),
  }),
);

// When the view publishes, stamp the source webview id:
const outbound = stampViewPublish({ webviewId: 1, eventName, data });
```

The page-init script is mandatory: it applies the compiled WXSS, resolves
`$gwx("./<route>.wxml")` and fires `generateFuncReady`. Without it the page
stays blank.

## Known gaps

- Native API results are `{ errMsg }` only; APIs that expect `{ data }` raise
  `MiniProgramError`. The host must return API-shaped payloads.
- `enableNTrans` is off; the compressed stream needs its native codec.
- Only Base Library 2.25.3 is exercised.
- Android/iOS device execution is not wired yet (lab is Node + Chromium).

See `docs/miniapp-v2/` for the evidence, compatibility matrix, dependency map
and reuse registry.
