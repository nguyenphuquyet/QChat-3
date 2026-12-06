# Mini Program V2 — Runtime Dependency Map

This map records, for each runtime stage, **exactly which artifact it depends on**
and **what the host must supply** for that artifact to run. It exists so that
"official reuse" is auditable: every arrow points at a file that came out of the
installed DevTools, and every host obligation is named.

All references resolve under the installed DevTools:

```
D:\WX DEV TOOL\wechat-devtools-win\
  tmp\asar-full\node_modules\wcc-exec\wcc.exe
  tmp\asar-full\node_modules\wcc-exec\wcsc.exe
  js\vendor\2.25.3.wxvpkg  →  extracted Base Library 2.25.3
```

---

## 1. Stage graph

```
   Mini Program source
   (app.json, page .wxml/.wxss/.js)
            │
            ▼
   ┌────────────────────────┐        ┌────────────────────────┐
   │ wcc.exe   (WXML→JS)     │        │ wcsc.exe  (WXSS→JS)     │
   │ v0.5vv_20211229_…       │        │ v0.4me_20200724_db      │
   └───────────┬────────────┘        └───────────┬────────────┘
               │ app.wxml.js  (one bundle,       │ wxss.comm.js
               │  all `./<route>.wxml` entries)  │ <route>.wxss.js
               ▼                                 ▼
   ┌────────────────────────────────────────────────────────────┐
   │  View host (Chromium / page-frame webview)                  │
   │  boots official WAWebview.js  (2.25.3)                      │
   │    • page-init: wxss rewritor → $gwx('./<route>.wxml')      │
   │                 → generateFuncReady                         │
   │    • applies COMPONENT_DEF / vdSyncBatch → real DOM         │
   └───────────────▲──────────────────────────────┬─────────────┘
                   │ custom_event_vdSync*          │ WeixinJSBridge
                   │ (ids [webviewId])             │ .publish (stamped id)
                   │                               ▼
   ┌───────────────┴────────────────────────────────────────────┐
   │  Transport relay (native host role)                         │
   │    service→view : publishHandler → subscribeHandler         │
   │    view→service : publish → subscribeHandler(custom_event_*)│
   └───────────────▲──────────────────────────────┬─────────────┘
                   │ custom_event_*  (ids [1])     │ vdSync / vdSyncBatch
                   │                               ▼
   ┌────────────────────────────────────────────────────────────┐
   │  App-service host (Node vm / logic thread)                  │
   │  boots official WAService.js (2.25.3)                       │
   │    • WeixinJSCore.invokeHandler / publishHandler            │
   │    • owns setData → vdSync diffs                            │
   └────────────────────────────────────────────────────────────┘
```

---

## 2. Stage 1 — Compilation

| Output            | Producer (official)             | Inputs                           | Host obligations                                                                                                                         |
| ----------------- | ------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `app.wxml.js`     | `wcc.exe`                       | `./<route>.wxml` + component WXML + `.wxs` | Pass `./`-prefixed paths; `-ds` when WXS present; `-cc` component map; keep `-gn $gwx`. One bundle holds all entries. |
| `wxss.comm.js`    | `wcsc.exe` (key `comm`)         | all page/component `.wxss`       | Strip UTF-8 BOM first; unescape string-literal; load once per compile. `-pc N` must equal the stylesheet count.                          |
| `<route>.wxss.js` | `wcsc.exe` (key `<route>.wxss`) | `<route>.wxss`                   | Assign to `__wxAppCode__["<route>.wxss"]`; call **before** `$gwx`.                                                                       |
| `app.wxss.js`     | `wcsc.exe` (key `./app.wxss`)   | `app.wxss`                       | Execute through the shared runtime (`setCssToHead([],…)()`).                                                                             |
| `app-service.js`  | `app-service.ts` (assembles official source) | compiled WXML + every user `.js` | Evaluate **after** `WAService.js`: globals → `$gwx` bundle → `define` all modules → `require("app.js")` → per page/component JSON+WXML+`require`. |
| `manifest.json`   | `bundle.ts`                     | Base Library + toolchain + artifacts | Records Base Library/toolchain/artifact SHA-256 + bytes so a server detects a runtime mismatch.                                       |
| `app-config.json` | `bundle.ts`                     | `app.json` + scan               | `entryPagePath`, pages, components, app `usingComponents`, `window`, subpackages, Base Library version.                                  |

Nothing in this stage is reimplemented. The only transformation is the
string-literal unescape that replaces DevTools' runtime `eval`. The bundle is
plain files (not a serialized runtime), so the IDE and the server evaluate the
same artifacts.

---

## 3. Stage 2 — View runtime

| Dependency                                | Official artifact | Provided by host                                                         |
| ----------------------------------------- | ----------------- | ------------------------------------------------------------------------ |
| Component system, DOM creation            | `WAWebview.js`    | Browser DOM (`document`, `window`).                                      |
| Framework bootstrap probes                | `WAWebview.js`    | `WeixinJSBridge` object with `invoke/publish/subscribe/on`.              |
| Handshake (`jsbridge:SYNC`/`ACK`/`RESET`) | `WAWebview.js`    | Host answers SYNC; forwards ACK/RESET.                                   |
| Render trigger                            | `WAWebview.js`    | Page-init snippet calling `generateFuncReady`.                           |
| Compiled WXML fn                          | `wcc` output      | `$gwx('./<route>.wxml')` registered in `__wxAppCode__`.                  |
| Page CSS                                  | `wcsc` output     | `__wxAppCode__["<route>.wxss"]()` before `$gwx`.                         |
| Webview identity                          | `WAWebview.js`    | `window.__webviewId__` (numeric ≥ 1) set by native shell.                |
| Event source id                           | `WAWebview.js`    | Shell stamps `webviewIds:[__webviewId__]` on every view→service publish. |

The view never reimplements rendering. It executes the official runtime and
supplies the browser + transport surfaces the native layer would supply.

---

## 4. Stage 3 — App-service runtime

| Dependency                         | Official artifact               | Provided by host                                                                                             |
| ---------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Logic thread, lifecycle, `setData` | `WAService.js`                  | Bare JS realm (`vm`) + minimal DOM stub.                                                                     |
| `__wxConfig` bootstrapping         | `WAService.js`                  | Host writes `__wxConfig` (`clientDebug:true`, `wmpfDirectInvokeJs:true`, `renderer:"webview"`, pages/entry). |
| Transport                          | `WAService.js` (`WeixinJSCore`) | `invokeHandler`/`publishHandler` wired to the relay.                                                         |
| First SYNC                         | `WAService.js`                  | Host delivers `custom_event_jsbridge:SYNC {id:1, enableNTrans:false}`.                                       |
| Route / page open                  | `WAService.js`                  | Host delivers `onAppRoute { path, webviewId, viewId, … }`.                                                   |
| App/page JS modules                | App's own `.js`                 | Host `define()`s every module, then `require`s `app.js` **and every page/component** (per-route registration). |
| API results                        | `WAService.js`                  | Host answers with API-shaped payloads (`{data:…}`, `{errMsg:…}`, storage `{data,dataType}`, `operateWXData` `data.err_no`). |
| Navigation / page stack            | `WAService.js`                  | Host owns the stack and delivers `onAppRoute` + `onAppRouteDone` for navigate/back/redirect/reLaunch/switchTab.          |

---

## 5. Stage 4 — Transport relay

| Direction      | Event family                                                                                                                                                              | Encoding                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| service → view | `custom_event_jsbridge:ACK`, `custom_event_pingWebView`, `custom_event_onAppRoute`, `custom_event_vdSync`, `custom_event_vdSyncBatch`, `custom_event_invokeWebviewMethod` | Payload `{data, options}`, `ids:[webviewId]`.                            |
| view → service | `vdSync`, `vdSyncBatch`, `tapAnyWhere`, `getEnterAppInfo`, `updatePerfTimeline`                                                                                           | Payload `{data, options}`, `webviewIds:[webviewId]` **stamped by host**. |

The relay is the only adapter code. It changes no payload contents; it only
routes and stamps ids, mirroring what the native page-frame layer does.

---

## 6. Dependency summary

| Runtime   | Depends on official artifact         | Depends on host shim                                               |
| --------- | ------------------------------------ | ------------------------------------------------------------------ |
| Compiler  | `wcc.exe`, `wcsc.exe`                | BOM strip, path form, unescape                                     |
| View      | `WAWebview.js`                       | DOM, `WeixinJSBridge`, id stamping, page-init, `generateFuncReady` |
| Service   | `WAService.js`                       | realm + DOM stub, `__wxConfig`, SYNC, route, API results           |
| Transport | — (contract defined by base library) | relay + id stamping                                                |

Host shims are intentionally minimal and each maps to a root cause recorded in
`IMPLEMENTATION-LOG.md`. No shim modifies Mini Program source or substitutes a
fake runtime.

---

## 7. Android host mapping (Slice 3; CI-built in Slice 5)

The runtime dependency moves from the DevTools install to the repository:

```
packages/miniapp-wechat-runtime/runtime/2.25.3/
  WAService.js  (3,154,103 B)   ← runtime dependency
  WAWebview.js  (2,407,284 B)   ← runtime dependency
  WAVersion.json (1,561 B)      ← metadata
  runtime-manifest.json         ← bytes + SHA-256
        │
        │  Gradle Sync task
        ▼
assets/qchat-wechat-runtime/2.25.3/…
        │
        ▼
WebViewAssetLoader  https://appassets.androidplatform.net/wechat-runtime/…
```

`wcc.exe` / `wcsc.exe` stay build-time-only; they are never packaged into the
APK.

| Official dependency | Android host file | Host obligation |
| ------------------- | ----------------- | --------------- |
| `WAService.js` | `WechatServiceHost.kt` | Headless `WebView`; `__wxConfig` (`renderer:"webview"`, `clientDebug:true`, `wmpfDirectInvokeJs:true`); `WeixinJSCore.invokeHandler`/`publishHandler`. |
| `WAWebview.js` | `WechatViewHost.kt` | Visible `WebView`; `useGlobalJSBridge`; `WeixinJSBridge`; `__webviewId__`; WXML → comm WXSS → app/page WXSS → `WAWebview.js` → page-init. |
| `WAVersion.json` + manifest | `WechatRuntimeManifest.kt`, `WechatBundle.kt` | Verify SHA-256/size and `SDKVersion`; build `__wxConfig`. |
| `WeixinJSCore` transport | `WechatRuntimeBridge.kt` | `custom_event_jsbridge:SYNC` → ACK; service publish routing. |
| `WeixinJSBridge` transport | `WechatRuntimeBridge.kt` | `jsbridge:SYNC` → ACK; buffer inbound until ACK; stamp view→service ids. |
| Native API contract | `WechatRuntimeBridge.kt` | `getABTestConfig`, `getSystemInfo`, `getNetworkType`, storage, navigation. |
| Navigation contract | `WechatRuntimeBridge.kt` | Host page stack; `onAppRoute` + `onAppRouteDone`; `navigatorLock` clear. |

Status: the mapping compiles, passes the Kotlin unit suite and ships in the release
APK on `ubuntu-latest` (run 47619850083); no physical device run has happened,
so this section remains a dependency map, not a device-execution claim.

---

## 8. iOS host mapping (Slice 4; CI-built in Slice 5)

The same vendored runtime is served to a `JSContext` and a `WKWebView` instead of
two WebViews. SwiftPM cannot reference resources outside the target directory, so
the iOS target carries byte-identical copies of the four artifacts (kept in sync
by `scripts/sync-ios-runtime.mjs` and checked by `test/ios-runtime.test.ts`):

```
packages/miniapp-wechat-runtime/runtime/2.25.3/
  WAService.js  WAWebview.js  WAVersion.json  runtime-manifest.json
        │  scripts/sync-ios-runtime.mjs (byte copy, -text pinned)
        ▼
packages/miniapp-wechat-runtime/ios/Sources/
  qchat_miniapp_wechat_runtime/Resources/WechatRuntime/2.25.3/…
        │  SwiftPM .copy("Resources/WechatRuntime")
        ▼
Bundle resource → qchat-wechat://runtime/… → WKURLSchemeHandler
```

`wcc.exe` / `wcsc.exe` are still build-time-only; they are never copied into the
iOS resources (a test asserts their absence).

| Official dependency | iOS host file | Host obligation |
| ------------------- | ------------- | --------------- |
| `WAService.js` | `WechatServiceHost.swift` | `JSContext` on one serial queue; `__wxConfig` (`renderer:"webview"`, `clientDebug:true`, `wmpfDirectInvokeJs:true`); `WeixinJSCore.invokeHandler`/`publishHandler`; `window`/`document`/`navigator`/`localStorage`/timers shim (JavaScriptCore has no DOM). |
| `WAWebview.js` | `WechatViewHost.swift` | `WKWebView` per `webviewId`; `useGlobalJSBridge`; `WeixinJSBridge` over `WKScriptMessageHandler`; `__webviewId__`; WXML → comm WXSS → app/page WXSS → `WAWebview.js` → page-init. |
| `WAVersion.json` + manifest | `WechatRuntimeManifest.swift`, `WechatBundle.swift` | Verify SHA-256/size (`CryptoKit`) and `SDKVersion`; build `__wxConfig`. |
| `WeixinJSCore` transport | `WechatRuntimeBridge.swift` | `custom_event_jsbridge:SYNC` → ACK; service publish routing. |
| `WeixinJSBridge` transport | `WechatRuntimeBridge.swift` | `jsbridge:SYNC` → ACK; buffer inbound until ACK; stamp view→service ids. |
| Native API contract | `WechatNativeDispatcher.swift` | `getABTestConfig`, `getSystemInfo`, `getNetworkType`, per-app `UserDefaults` storage, navigation. |
| Navigation contract | `WechatRuntimeBridge.swift` | Host page stack; `onAppRoute` + `onAppRouteDone`; `navigatorLock` clear. |
| Bundle / runtime URL scheme | `WechatRuntimeSchemeHandler.swift`, `WechatRuntimeAssets.swift` | `qchat-wechat://host|runtime|bundle/…`; no `file://`; path canonicalised under the version dir. |

Status: the mapping compiles and passes XCTest in `xcodebuild` on `macos-latest`,
and the release app links the local Swift package (runs 47619850097 and
47620628519); no physical device run has happened, so this section remains a
dependency map, not a device-execution claim.
