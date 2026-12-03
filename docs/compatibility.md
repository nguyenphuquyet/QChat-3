# Compatibility matrix

- **Pinned reference:** WeChat base library **v3.18.1 (2026-11-17)**, retrieved
  2026-11-27 (ADR 005).
- **Statuses:** `Not started`, `Supported`, `Partial`, `Unsupported`,
  `Experimental`. `Supported` and `Partial` require a linked test; without one
  the entry stays `Not started`. Entries whose name or behaviour has not been
  checked against the official documentation carry `UNVERIFIED`.
- **Rule:** lifecycle callbacks (`onLoad`, `onShow`, `onReady`, `onHide`,
  `onUnload`, …) are `App`/`Page` options, not `wx.*` functions. WXSS entries are
  WXSS, not utility-framework directives.
- **No percentage is published** without a defined denominator. The matrix is
  the denominator.

## Part 1 — New runtime matrix

### 1.0 Contracts, M1 spike and M2 service runtime

M1 delivered the shared contracts and a Node spike; M2 delivered the engine
contract, the Node engine adapter, the in-engine SDK, the module loader and the
bridge client. These entries describe the QChat runtime itself, not a WeChat
feature, so they are `Experimental` and are not counted in the WeChat
denominator. No `wx.*` API and no component changes status in M1/M2: the
implementation is M4/M3.

| Contract | Entry | Status | Linked test | Notes |
|---|---|---|---|---|
| Bridge | Envelope, binding, size limit, unknown keys | Experimental | `packages/miniapp-contracts/test/bridge.test.ts` | Foreign app/session/page rejected |
| Manifest | `.qxpkg` manifest, pages, files | Experimental | `packages/miniapp-contracts/test/manifest.test.ts` | Required `build/view.json`; per-file hashes verified at install; packages are unsigned (ADR 042) |
| Permissions | Declared permissions, unknown rejected | Experimental | `packages/miniapp-contracts/test/contracts.test.ts` | One permission gate in the API host (ADR 015); the OS prompt and device adapters stay `BLOCKED`; the server catalog and per-app declarations are ADR 032 |
| Compatibility endpoint | runtime version, contract versions, package/bridge limits; no feature claims | Experimental | `tests/v1-compatibility.test.ts` | The server reports the runtime-version matrix only; this document remains the measured feature matrix |
| Components | Registry (P0/P1/P2) | Experimental | `packages/miniapp-contracts/test/contracts.test.ts` | P0/P1 drawn by the View Runtime; P2 statuses in §1.3 and ADR 020 |
| APIs | Registry + bridge allowlist | Experimental | `packages/miniapp-contracts/test/contracts.test.ts` | Implemented in M4/M7; registry drives the allowlist (ADR 015) |
| Renderer | Typed tree, ops, event binding | Experimental | `packages/miniapp-view-runtime/test/view.test.ts` | Only `wx-*` tags render |
| Tree diff | `diffRenderTree`, deterministic op order, no full reload | Experimental | `packages/miniapp-contracts/test/renderer-diff.test.ts` | Removes descending, inserts ascending |
| Render session | `seq` ordering, tree then ops, stale payload ignored | Experimental | `packages/miniapp-view-runtime/test/session.test.ts` | Ops before a tree are rejected |
| View WebView client | `window.__qchatView` start/receive/destroy; tree/ops; page-root theme; `bind`/`catch` bubbling | Experimental | `packages/miniapp-view-web/test/client.test.ts`, `test/browser.test.ts`, `test/bundle.test.ts` | Dependency-free 51 KB bundle; package-root URLs stay inside the version; device WebView `UNVERIFIED` |
| Android WebView host | `WebViewAssetLoader` origin, CSP, origin-bound `addWebMessageListener`, page CSS injection and per-page swap on navigation, teardown | Experimental | `packages/qchat_miniapp_webview/android/src/test/kotlin/...` (JVM) | Code written in host module 1; handlers take the loader's suffix path (§22.22); CI debug-APK and JVM tests green; the per-page stylesheet is proven in Node through the real device host (§22.36); device `UNVERIFIED` |
| Service | `App`/`Page`, lifecycle, stack, path-based `setData` | Experimental | `packages/miniapp-service-runtime/test/service.test.ts` | First visible render is a tree; later updates are ops |
| Round trip | Service render → view paint → tap → service | Experimental | `packages/miniapp-view-runtime/test/roundtrip.test.ts` | Node bridge, not a device |
| Sample end to end | `qchat-hello` source → compiler → engine → view → tap → patch | Experimental | `packages/miniapp-test-harness/test/sample.test.ts` | Node harness; device screen is host module 2 |
| `wx` SDK | Callback + Promise forms, navigation primitives, sync channel | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | One source on Node/QuickJS/JSC |
| API host | Navigation, storage, request, UI and system-info dispatch | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Policy and adapters; device adapters are host modules 2–6 |
| Page stack end to end | `navigateTo`/`navigateBack`, query, state restore | Experimental | `packages/miniapp-test-harness/test/sample.test.ts` | Node harness |
| Async APIs end to end | Storage callback, `wx.request`, toast event | Experimental | `packages/miniapp-test-harness/test/host-api.test.ts` | Recording adapters; no network |
| Sync API channel | `__qchatHost.sync`, storage and system info | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | ADR 010; device timing `BLOCKED` |
| Theme contract | Fixed/`auto` resolution, no event to fixed | Experimental | `packages/miniapp-service-runtime/test/service.test.ts` | Device matrix in 1.5 stays `Not started` |
| Device service host | Bundle protocol 1, `boot`/`open`/`event`/`theme`/`timers`/`destroy`, storage write-behind, `API_UNSUPPORTED` | Experimental | `packages/miniapp-device-host/test/host.test.ts`, `apps/mobile/test/miniapp_service_host_test.dart` | ADR 039; the bundle is generated by `scripts/build-miniapp-device-host.mjs`; QuickJS/JSC execution on a phone `BLOCKED` |
| Installed launch | Marker check, bounded text read, declared entry, per-app storage, system info | Experimental | `apps/mobile/test/miniapp_launcher_test.dart` | Android/iOS only; the first iOS run reached the host page and was interrupted by a missing `Content-Type` on the scheme response (ADR 018 §2, `STATUS.md` §22.19); the session is a full-screen cover with the WeChat capsule and no title bar, and the detail page opened from it returns to the running session (ADR 041); a successful render on a device `BLOCKED` |
| Performance | Metric definitions and judge rule | Experimental | `packages/miniapp-contracts/test/contracts.test.ts` | Values stay `Blocked` |
| Engine | Isolated context, no host globals, time limit | Experimental | `packages/miniapp-service-runtime/test/engine.test.ts` | Node `vm`; QuickJS on Android is host module 4 (CI build green), JavaScriptCore on iOS is module 6. `eval`/`Function` still exist in both native engines (ADR 019 §7), so the Node "no dynamic code" assertion is not parity; device `Blocked` |
| SDK | `App`, `Page`, `Component`, `getApp`, `getCurrentPages`, `setData` | Experimental | `packages/miniapp-service-runtime/test/sdk-runtime.test.ts`, `packages/miniapp-service-runtime/test/components.test.ts` | Runs inside the engine; page and component methods live on the instance, so `onLoad` can call `this.refresh()` and a method can call another |
| Modules | Relative `require`, cache, escape rejection | Experimental | `packages/miniapp-service-runtime/test/sdk-runtime.test.ts` | npm and subpackages are §1.4 |
| Bridge client | Allowlist, ids, timeout, cancel, close, binding | Experimental | `packages/miniapp-service-runtime/test/bridge-client.test.ts` | Host side |
| Service calls | `__qchatCall`/`__qchatResponse`, unknown method rejected | Experimental | `packages/miniapp-service-runtime/test/sdk-runtime.test.ts` | `wx.*` wrappers in `sdk.ts` |
| Timers | Tracked `setTimeout`/`setInterval`, cleared on close | Experimental | `packages/miniapp-service-runtime/test/sdk-runtime.test.ts`, `packages/miniapp-test-harness/test/demo.test.ts` | The Node engine now exposes `setInterval`/`clearInterval` (it had only one-shot timers); device QuickJS/JSC already provided both. Long-running timing test is M3 |
| Demo Mini App | `qchat-demo`: three tabs on one page, a custom component, `navigateTo`, sync storage, focus timer, `[data-theme]` palette | Experimental | `packages/miniapp-test-harness/test/demo.test.ts` | Node harness 8/8; a device run needs the app published through the Developer Center first (`STATUS.md` §22.23) |
| WXML parser | Elements, attributes, text, mustache, comments, locations | Experimental | `packages/miniapp-compiler/test/wxml.test.ts` | Syntax tree only |
| WXML compiler | Directives, templates, events, dataset, typed render tree | Experimental | `packages/miniapp-compiler/test/wxml-compiler.test.ts` | Node only; no device |
| Expressions | Safe `{{ }}` subset; calls only to declared page WXS exports; no prototype access | Experimental | `packages/miniapp-compiler/test/expression.test.ts`, `packages/miniapp-compiler/test/wxs.test.ts` | Never `eval` |
| WXSS compiler | `rpx`, `@import`, scoping, theme selectors | Experimental | `packages/miniapp-compiler/test/wxss.test.ts` | `@media (prefers-color-scheme: dark|light)` compiles to `[data-theme="dark|light"]`; a block without a value is rejected; Node only |
| Package builder | `.qxpkg` ZIP, manifest, per-file SHA-256 | Experimental | `packages/miniapp-compiler/test/package.test.ts` | Deterministic ZIP; packages are unsigned (ADR 042) |
| Package verifier | Size, ZIP limits, path/extension, hashes, runtime gate | Experimental | `packages/miniapp-compiler/test/package.test.ts` | Tamper and oversize tests; no signature check (ADR 042); a legacy `signature.ed25519` entry is ignored |
| Installer | Staging, atomic rename, `state.json`, two versions, rollback | Experimental | `packages/miniapp-compiler/test/package.test.ts` | Revoked and downgrade refused |
| Storage isolation | Per-app directory, key hashing, quota, corruption | Experimental | `packages/miniapp-compiler/test/package.test.ts` | Device storage adapter is host module 3 |
| Compiled bundle | `build/view.json` read and rendered from an installed package | Experimental | `packages/miniapp-compiler/test/package.test.ts`, `packages/miniapp-test-harness/test/installed.test.ts` | No compiler on the device path |

### 1.1 APIs — MVP (M4/M6)

| Feature | Reference | Status | Linked test | Notes |
|---|---|---|---|---|
| `wx.navigateTo` | `/miniprogram/dev/api/route/wx.navigateTo.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-test-harness/test/sample.test.ts` | Declared routes only; query preserved; stack limit |
| `wx.redirectTo` | `/miniprogram/dev/api/route/wx.redirectTo.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Replaces the top page |
| `wx.switchTab` | `/miniprogram/dev/api/route/wx.switchTab.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Requires a declared tab page; no query; reuses the page |
| `wx.navigateBack` | `/miniprogram/dev/api/route/wx.navigateBack.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | `delta` 1–100; the bottom page cannot be popped |
| `wx.reLaunch` | `/miniprogram/dev/api/route/wx.reLaunch.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Clears the stack |
| `wx.setStorage` | `/miniprogram/dev/api/storage/wx.setStorage.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-test-harness/test/host-api.test.ts` | Async; per-app quota; host adapter required |
| `wx.setStorageSync` | `/miniprogram/dev/api/storage/wx.setStorageSync.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Synchronous host channel (ADR 010) |
| `wx.getStorage` | `/miniprogram/dev/api/storage/wx.getStorage.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Missing key is `API_FAILED` |
| `wx.getStorageSync` | `/miniprogram/dev/api/storage/wx.getStorageSync.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Missing key returns `""` |
| `wx.removeStorage` | `/miniprogram/dev/api/storage/wx.removeStorage.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | |
| `wx.removeStorageSync` | `/miniprogram/dev/api/storage/wx.removeStorageSync.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | |
| `wx.clearStorage` | `/miniprogram/dev/api/storage/wx.clearStorage.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | App-scoped only |
| `wx.clearStorageSync` | `/miniprogram/dev/api/storage/wx.clearStorageSync.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | |
| `wx.request` | `/miniprogram/dev/api/network/request/wx.request.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-test-harness/test/host-api.test.ts` | HTTPS + domain allowlist; adapter injected; no fallback |
| `wx.showToast` | `/miniprogram/dev/api/ui/interaction/wx.showToast.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-test-harness/test/host-api.test.ts` | Host-drawn; typed event |
| `wx.showModal` | `/miniprogram/dev/api/ui/interaction/wx.showModal.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Host-drawn; id-scoped result |
| `wx.showLoading` | `/miniprogram/dev/api/ui/interaction/wx.showLoading.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Host-drawn; `hideLoading` pairs |
| `wx.hideLoading` | `/miniprogram/dev/api/ui/interaction/wx.hideLoading.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | |
| `wx.getSystemInfo` / `wx.getSystemInfoSync` / `wx.getSystemInfoAsync` | `/miniprogram/dev/api/base/system/wx.getSystemInfo.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts`, `packages/miniapp-test-harness/test/host-api.test.ts` | Only documented fields; `theme` is the resolved theme; the deprecated async alias resolves from the same snapshot |
| `wx.getWindowInfo` | `/miniprogram/dev/api/base/system/wx.getWindowInfo.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Synchronous split API; returns pixelRatio, screen/window size, statusBarHeight, screenTop and safeArea from the host's measured system info |
| `wx.getDeviceInfo` | `/miniprogram/dev/api/base/system/wx.getDeviceInfo.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts`, `packages/miniapp-service-runtime/test/api-host.test.ts` | Split API; device-only fields from the host's measured system info |
| `wx.getAppBaseInfo` | `/miniprogram/dev/api/base/system/wx.getAppBaseInfo.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts`, `packages/miniapp-service-runtime/test/api-host.test.ts` | Split API; SDK version, app version, language and resolved theme from the runtime identity |
| `wx.getLaunchOptionsSync` / `wx.getEnterOptionsSync` | `/miniprogram/dev/api/base/app/app-event/wx.getLaunchOptionsSync.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Path, query and scene the host passed to `App.onLaunch`; the enter options keep the last entry |
| `wx.getAccountInfoSync` | `/miniprogram/dev/api/open-api/account-info/wx.getAccountInfoSync.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts`, `packages/miniapp-service-runtime/test/api-host.test.ts` | QChat app id and environment version; never WeChat credentials |
| `wx.getSystemSetting` / `wx.getAppAuthorizeSetting` | `/miniprogram/dev/api/base/system/wx.getSystemSetting.html` | Partial | `packages/miniapp-service-runtime/test/api-host.test.ts` | The host reports the switches and authorization states it knows; a missing host value stays absent |

### 1.2 APIs — after the MVP (M7)

| Feature | Reference | Status | Linked test | Notes |
|---|---|---|---|---|
| `wx.chooseImage` | `/miniprogram/dev/api/media/image/wx.chooseImage.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Host picker adapter required; `photoLibrary`/`camera` permission; device picker `BLOCKED` |
| `wx.chooseMedia` | `/miniprogram/dev/api/media/video/wx.chooseMedia.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Same adapter; `image`/`video`; `maxDuration` 1–60 s; device `BLOCKED` |
| `wx.scanCode` | `/miniprogram/dev/api/device/scan/wx.scanCode.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Host scanner adapter; `scanCode` permission; full-screen screen `BLOCKED` |
| `wx.getLocation` | `/miniprogram/dev/api/location/wx.getLocation.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Host location adapter; `location` permission; `wgs84`/`gcj02`; device `BLOCKED` |
| `wx.uploadFile` | `/miniprogram/dev/api/network/upload/wx.uploadFile.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | HTTPS + domain allowlist; task object with progress/abort (`qchat.task`); device `BLOCKED` |
| `wx.downloadFile` | `/miniprogram/dev/api/network/download/wx.downloadFile.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | HTTPS + domain allowlist; task object; sandbox path from the host; device `BLOCKED` |
| `wx.connectSocket` | `/miniprogram/dev/api/network/websocket/wx.connectSocket.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | WSS + allowlist; socket task `onOpen`/`onMessage`/`onClose`/`onError`, `send`, `close`; device `BLOCKED` |
| `wx.setClipboardData` | `/miniprogram/dev/api/device/clipboard/wx.setClipboardData.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Host clipboard adapter; `clipboardWrite` permission; device `BLOCKED` |
| `wx.getClipboardData` | `/miniprogram/dev/api/device/clipboard/wx.getClipboardData.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Host clipboard adapter; `clipboardRead` permission; device `BLOCKED` |
| `wx.login` | WeChat login | Partial | `packages/miniapp-service-runtime/test/api-host.test.ts` | QChat-namespaced design: short-lived single-use code, per-app user id; the server exchange is M9/M10; WeChat credentials are never used |
| `wx.requestPayment` | WeChat Pay | Unsupported | — | Payment is outside this specification |
| `wx.onThemeChange` | `/miniprogram/dev/api/base/system/wx.onThemeChange.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Listener stays inside the engine; the host pushes the resolved theme; never crosses the bridge |
| `wx.offThemeChange` | `/miniprogram/dev/api/base/system/wx.offThemeChange.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Removes one listener, or all when omitted |
| `wx.setNavigationBarColor` | `/miniprogram/dev/api/ui/navigation-bar/wx.setNavigationBarColor.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Developer-owned `#RRGGBB` colors; typed host event; no page CSS |
| `wx.setTabBarStyle` | `/miniprogram/dev/api/ui/tab-bar/wx.setTabBarStyle.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Requires a declared tab bar; typed host event |
| `wx.showActionSheet` | `/miniprogram/dev/api/ui/interaction/wx.showActionSheet.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts` | Host-drawn; id-scoped `tapIndex` result; `-1` is a dismissal |
| `wx.getMenuButtonBoundingClientRect` | `/miniprogram/dev/api/ui/menu/wx.getMenuButtonBoundingClientRect.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Synchronous read of the rectangle the host measured; no guessed layout |
| `wx.createSelectorQuery` | `/miniprogram/dev/api/wxml/wx.createSelectorQuery.html` | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts`, `packages/miniapp-view-web/test/client.test.ts` | `select`/`selectAll`/`selectViewport` and `fields`/`boundingClientRect`/`scrollOffset`/`node` chain into one `exec()`; each node is a `qchat.query` in the WebView; a failed node resolves `null` and does not hang the other callbacks |
| `wx.createCanvasContext` | `/miniprogram/dev/api/canvas/wx.createCanvasContext.html` | Partial | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-view-runtime/test/components.test.ts` | Mini Program `CanvasContext` proxy; drawing actions flush as `qchat.canvas`; the 2D context lives in the WebView |
| `wx.canvasToTempFilePath` | `/miniprogram/dev/api/canvas/wx.canvasToTempFilePath.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts` | Export returns a `data:` URL the page's `<image>` accepts; no filesystem temp path |
| `wx.createCameraContext` | `/miniprogram/dev/api/media/camera/wx.createCameraContext.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts` | `takePhoto` captures the live `getUserMedia` frame; `mode="scanCode"` is unsupported |
| `wx.createMapContext` | `/miniprogram/dev/api/media/map/wx.createMapContext.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts` | `getCenterLocation`/`moveToLocation`/`getScale`/`getRegion`/`includePoints`/`translateMarker`/`setCenterOffset`/`getRotate`/`getSkew`; no online tiles |
| QChat runtime theme switch | section 4.4 item 2, ADR 006 | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts`, `packages/miniapp-test-harness/test/host-api.test.ts` | `qchat.setColorScheme` (`light`/`dark`/`auto`); the host owns the declaration and re-resolves the page; device `BLOCKED` |
| `qchat.task` | ADR 015 | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Internal task driver for upload/download/socket; not a WeChat API and not documented for app authors |
| `wx.canIUse` | `/miniprogram/dev/api/base/wx.canIUse.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Answers from the real `wx` surface and the component/property registry; a dotted property form is checked against the registry, not guessed |
| `wx.nextTick` | `/miniprogram/dev/api/ui/wx.nextTick.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Callback runs after the current render turn |
| `wx.createAnimation` | `/miniprogram/dev/api/ui/animation/wx.createAnimation.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Builds keyframe steps for the `view` component's `animation` property; no easing beyond the declared timing function |
| `wx.arrayBufferToBase64` / `wx.base64ToArrayBuffer` | `/miniprogram/dev/api/base/wx.arrayBufferToBase64.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Standard base64; accepts `ArrayBuffer` and typed arrays; the engine also exposes `atob`/`btoa` |
| `wx.createIntersectionObserver` | `/miniprogram/dev/api/wxml/wx.createIntersectionObserver.html` | Partial | `packages/miniapp-service-runtime/test/wx-sdk.test.ts`, `packages/miniapp-test-harness/test/conformance.test.ts` | `relativeToViewport`/`relativeTo` selector, `observe`/`disconnect`; geometry comes from the WebView, so the Node host reports zero rects and the compat page observes ratio 0 |
| `wx.createMediaQueryObserver` | `/miniprogram/dev/api/wxml/wx.createMediaQueryObserver.html` | Partial | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | `minWidth`/`maxWidth`/orientation are not all mapped; the service engine has no `window`, so it reports no match; the WebView side is the authority |
| `wx.pageScrollTo` / `wx.startPullDownRefresh` / `wx.stopPullDownRefresh` | `/miniprogram/dev/api/ui/scroll/wx.pageScrollTo.html` | Experimental | `packages/miniapp-service-runtime/test/wx-sdk.test.ts`, `packages/miniapp-service-runtime/test/api-host.test.ts` | Page commands travel as `qchat.page`; `startPullDownRefresh` also calls the page's `onPullDownRefresh` |
| `qchat.page` | ADR 015 | Experimental | `packages/miniapp-service-runtime/test/api-host.test.ts`, `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Internal driver for scroll and pull-down commands; not a WeChat API and not documented for app authors |
| `wx.createInnerAudioContext` | `/miniprogram/dev/api/media/audio/wx.createInnerAudioContext.html` | Unsupported | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Registered but no audio surface in this runtime version; throws `API_UNSUPPORTED`, never a stub object |
| `wx.getFileSystemManager` | `/miniprogram/dev/api/file/wx.getFileSystemManager.html` | Unsupported | `packages/miniapp-service-runtime/test/wx-sdk.test.ts` | Registered but no sandbox file manager in this runtime version; throws `API_UNSUPPORTED` |

### 1.3 Components

| Priority | Feature | Reference | Status | Linked test | Notes |
|---|---|---|---|---|---|
| P0 | `view` | `/miniprogram/dev/component/view.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `wx-view` custom element; `hover-class` with `hover-start-time`/`hover-stay-time`, `hover-stop-propagation` |
| P0 | `text` | `/miniprogram/dev/component/text.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | Text only, never HTML; `decode`, `space`, `selectable`, `user-select` |
| P0 | `image` | `/miniprogram/dev/component/image.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `scaleToFill`, `aspectFit`, `aspectFill`, `widthFix`; `lazy-load`; `webp` reflected; load/error |
| P0 | `button` | `/miniprogram/dev/component/button.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `size`, `type`, `plain`, `disabled`, `loading`; `hover-class` timings; the `open-type` contact payload is reflected for the host bridge |
| P0 | `input` | `/miniprogram/dev/component/input.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `bindinput`, `bindconfirm`, `password`, `maxlength`, `name`; `placeholder-style` and the keyboard hints are reflected; keyboard height is host-side |
| P0 | `scroll-view` | `/miniprogram/dev/component/scroll-view.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `scroll-x`/`scroll-y`, `scroll-top`/`scroll-left`, `enable-flex`, `scroll-with-animation`, `bounces`, `enable-back-to-top`, `scroll-anchoring`, `fast-deceleration`, `scroll-into-view`, `show-scrollbar` (default true, the app decides), refresher pull with thresholds/style/background/`refresher-triggered` |
| P0 | Navigation bar | `app.json` `window` + `wx.setNavigationBarColor` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `wx-navigation-bar` drawn by the View Runtime; host may override |
| P1 | `textarea` | `/miniprogram/dev/component/textarea.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `bindinput`, `bindconfirm`, `maxlength`, `auto-height`, `name`, `confirm-type`; `fixed`, `show-confirm-bar`, `disable-default-padding` and `cursor-spacing` are reflected no-ops |
| P1 | `label` | `/miniprogram/dev/component/label.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | Tapping activates the control named by `for` (input focus, checkbox/radio/switch toggle) |
| P1 | `checkbox` / `checkbox-group` | `/miniprogram/dev/component/checkbox.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `wx-checkbox-group` aggregates checked values; `change` detail `{value: string[]}`; `name` feeds the form |
| P1 | `radio` / `radio-group` | `/miniprogram/dev/component/radio.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | One selection per group; `change` detail `{value: string}`; `name` feeds the form |
| P1 | `switch` | `/miniprogram/dev/component/switch.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `checked`, `disabled`, `color`; `change` detail `{value: boolean}` |
| P1 | `slider` | `/miniprogram/dev/component/slider.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `changing` on drag, `change` on release; `show-value`, `block-color` |
| P1 | `picker` | `/miniprogram/dev/component/picker.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts` | `selector`, `date`, `time`, `datetime`; `multiSelector` uses the first column only; `region` is `UNVERIFIED`; `fields`/`custom-item` are reflected |
| P1 | `picker-view` / `picker-view-column` | `/miniprogram/dev/component/picker-view.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts` | Scroll-snap columns with an indicator band; `value`, `indicator-style` height, `immediate-change`, `change`/`pickstart`/`pickend`; masks and arbitrary indicator declarations are not drawn |
| P1 | `form` | `/miniprogram/dev/component/form.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `bindsubmit` collects named controls; `bindreset`; `report-submit` is a no-op |
| P1 | `rich-text` | `/miniprogram/dev/component/rich-text.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts` | `nodes` array or HTML string through a tag/attribute whitelist; script, iframe, style, event handlers and `javascript:` URLs are dropped; unknown tags keep their text |
| P1 | `progress` | `/miniprogram/dev/component/progress.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | Track/bar with `percent`, `stroke-width`, `border-radius`, `show-info`, `font-size`, `color`, `activeColor`, `backgroundColor`, `active`, `active-mode`, `duration`, `activeend` |
| P1 | `icon` | `/miniprogram/dev/component/icon.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts` | Nine WeChat types redrawn as inline SVG; `size`/`color`; an unknown type draws nothing |
| P1 | `open-data` | `/miniprogram/dev/component/open-data.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts` | No WeChat user profile exists, so `userNickName`/`userAvatarUrl` render `default-text`/`default-avatar` (with a neutral silhouette) |
| P1 | `swiper` / `swiper-item` | `/miniprogram/dev/component/swiper.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `current`, `autoplay`, `interval`, `duration`, `circular`, `vertical`, `indicator-*`, `previous-margin`, `next-margin`, `display-multiple-items`, `easing-function`, `skip-hidden-unit-nodes`, `item-id`; touch drag, `change`/`transition`/`animationfinish` |
| P1 | `movable-area` / `movable-view` | `/miniprogram/dev/component/movable-view.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `direction`, `inertia`, `out-of-bounds`, `damping`, `friction`, `disabled`, `x`/`y`, `scale`, `scale-min`/`scale-max`/`scale-value`, `animation`; pointer drag with a touch fallback |
| P1 | `cover-view` / `cover-image` | `/miniprogram/dev/component/cover-view.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | Ordinary DOM boxes because every component is already DOM; `scroll-top`, `src`, load/error |
| P1 | `match-media` | `/miniprogram/dev/component/match-media.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `min/max-width`, `min/max-height`, `width`, `height`, `orientation`; reacts to viewport changes and removes its listener |
| P1 | `page-container` | `/miniprogram/dev/component/page-container.html` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `show`, `duration`, `position`, `round`, `overlay`, `overlay-style`, `z-index`; enter/leave lifecycle, overlay tap, page scroll lock (reference counted) |
| P1 | Tab bar | `app.json` `tabBar` | Experimental | `packages/miniapp-view-runtime/test/components.test.ts` | `wx-tab-bar` drawn by the View Runtime from `items`; `wx.setTabBarStyle` is §1.2 (ADR 015) |
| P1 | Custom components | `/miniprogram/dev/framework/custom-component/` | Partial | `packages/miniapp-compiler/test/components.test.ts`, `packages/miniapp-service-runtime/test/components.test.ts`, `packages/miniapp-test-harness/test/components.test.ts` | `usingComponents` at app/page/component level, property types and defaults, observers, `created`/`attached`/`ready`/`detached`, `setData`, `triggerEvent`, default and named slots, component WXSS scoped by `data-qchat-component`; `behaviors` (including nested lists) merge data/properties/methods and compose lifetimes/observers, with the component winning; full page-to-component style isolation is not implemented; `ready` runs during mount |
| P1 | `page-meta` | `/miniprogram/dev/component/page-meta.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts`, `packages/miniapp-view-web/test/client.test.ts`, `packages/miniapp-device-host/test/host.test.ts` | `background-color`, `background-text-style`, `navigation-bar-background-color`, `navigation-bar-title-text`, `navigation-bar-text-style`, `navigation-style`, `page-style`, `root-font-size`; scoped to the page, reset on transition, validated; no title bar exists, so the title is recorded and not drawn; ADR 044 |
| P1 | `navigator` | `/miniprogram/dev/component/navigator.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts`, `packages/miniapp-view-web/test/client.test.ts`, `packages/miniapp-device-host/test/host.test.ts` | `url`, `open-type` (`navigate`/`redirect`/`switchTab`/`reLaunch`/`navigateBack`), `delta`, `target`, `hover-class`, `hover-stop-propagation`, `hover-start-time`, `hover-stay-time`; real success/fail/complete through the navigation engine; `target="miniProgram"` refused; a successful navigation cannot deliver success/complete to the page it leaves; ADR 044 |
| P2 | `video` | `/miniprogram/dev/component/video.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts`, `packages/miniapp-compiler/test/wxml-compiler.test.ts` | `wx-video` over HTML `<video>`; `play`/`pause`/`ended`/`timeupdate`/`error`/`fullscreenchange`; packaged `src`/`poster` only, a network or `data:` source is refused with `error`; the presentation/danmu flags are reflected; codecs are the WebView's; device `UNVERIFIED`; ADR 020 |
| P2 | `canvas` | `/miniprogram/dev/component/canvas.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts`, `packages/miniapp-compiler/test/wxml-compiler.test.ts` | Real HTML `<canvas>` with a 2D context, DPR sizing, the Mini Program `CanvasContext` adapter and PNG/JPEG export over `qchat.canvas`; `type="2d"` only (WebGL refused with `error`), `hidpi` always applied; `touchstart`/`touchmove`/`touchend`/`touchcancel`/`longtap`/`error`; device `UNVERIFIED`; ADR 020 |
| P2 | `map` | `/miniprogram/dev/component/map.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts`, `packages/miniapp-compiler/test/wxml-compiler.test.ts` | Interactive Mercator surface with pan, pinch zoom, DOM markers, polylines, polygons, circles, `regionchange`/`markertap` and `MapContext` over `qchat.map`; provider adapter via `window.__qchatMapProvider`; the CSP blocks network tiles, so the built-in adapter draws vectors only and controls/traffic/satellite are absent; device `UNVERIFIED`; ADR 020 |
| P2 | `camera` | `/miniprogram/dev/component/camera.html` | Partial | `packages/miniapp-view-runtime/test/components.test.ts`, `packages/miniapp-compiler/test/wxml-compiler.test.ts` | `getUserMedia` preview with front/rear, flash, resolution hints, lifecycle pause/resume, `initdone`/`stop`/`error` and `takePhoto` over `qchat.camera`; Android `onPermissionRequest` and iOS `WKUIDelegate` grant capture (`UNVERIFIED`); iOS `qchat-app:` is not a secure context; `mode="scanCode"` unsupported; device `UNVERIFIED`; ADR 020 |

### 1.4 Syntax and configuration

| Feature | Reference | Status | Linked test | Notes |
|---|---|---|---|---|
| Data binding `{{ }}` | `/miniprogram/dev/reference/wxml/data.html` | Experimental | `packages/miniapp-compiler/test/wxml-compiler.test.ts` | Compiler + typed render tree; no device run |
| `wx:if` / `wx:elif` / `wx:else` | `/miniprogram/dev/reference/wxml/conditional.html` | Experimental | `packages/miniapp-compiler/test/wxml-compiler.test.ts` | Sibling chain, whitespace between branches allowed |
| `wx:for`, `wx:for-item`, `wx:for-index`, `wx:key` | `/miniprogram/dev/reference/wxml/list.html` | Experimental | `packages/miniapp-compiler/test/wxml-compiler.test.ts` | `*this` and property keys; arrays and objects |
| `block` | `/miniprogram/dev/reference/wxml/` | Experimental | `packages/miniapp-compiler/test/wxml-compiler.test.ts` | Transparent; attributes are rejected |
| `template` / `import` / `include` | `/miniprogram/dev/reference/wxml/template.html` | Experimental | `packages/miniapp-compiler/test/wxml-compiler.test.ts` | `data` supports object and spread form; `import` is not recursive |
| `slot` (single and multiple) | `/miniprogram/dev/framework/custom-component/wxml-wxss.html` | Experimental | `packages/miniapp-compiler/test/wxml-compiler.test.ts` | Compiles to `wx-slot`; custom components are §1.3 |
| `behaviors` | `/miniprogram/dev/framework/custom-component/behaviors.html` | Experimental | `packages/miniapp-service-runtime/test/components.test.ts` | `Behavior()` is identity; `Component({ behaviors })` merges the chain, supports nested behaviors once per chain, composes lifetimes/observers and lets the component override data, properties and methods |
| Event bind / catch | `/miniprogram/dev/framework/view/wxml/event.html` | Experimental | `packages/miniapp-compiler/test/wxml-compiler.test.ts`, `packages/miniapp-view-runtime/test/view.test.ts` | `bind*`/`catch*`, dynamic handler names and `capture-bind`/`capture-catch` phases; a capture and a bubble binding on one element both fire in order |
| Two-way binding `model:value` | `/miniprogram/dev/framework/view/two-way-bindings.html` | Unsupported | `packages/miniapp-compiler/test/wxml-compiler.test.ts` | Rejected with `COMPILER_UNSUPPORTED_DIRECTIVE`, never ignored |
| `rpx` | `/miniprogram/dev/framework/view/wxss.html` | Experimental | `packages/miniapp-compiler/test/wxss.test.ts` | Compiled to `--qchat-rpx` (750 rpx = page width); host sets the measured width |
| `@import` in WXSS | `/miniprogram/dev/framework/view/wxss.html` | Experimental | `packages/miniapp-compiler/test/wxss.test.ts` | Inlined, package-confined, cycle detected |
| Page and component styles | `/miniprogram/dev/framework/custom-component/wxml-wxss.html` | Experimental | `packages/miniapp-compiler/test/wxss.test.ts` | `scopeSelector` + `:host`; custom components are §1.3 |
| `app.json` (`pages`, `window`, `tabBar`, `usingComponents`) | `/miniprogram/dev/reference/configuration/app.html` | Partial | `packages/miniapp-compiler/test/components.test.ts` | `pages`, `window`, `tabBar` and `usingComponents` are read; other keys are ignored until their feature exists |
| `page.json` | `/miniprogram/dev/reference/configuration/page.html` | Partial | `packages/miniapp-compiler/test/components.test.ts`, `packages/miniapp-test-harness/test/sample.test.ts` | Parsed and carried as the page instance's `config`; `usingComponents` is honored at build time; window keys such as `navigationBarTitleText` are recorded but not drawn because the session has no title bar (ADR 044) |
| `qxColorScheme` (`light`, `dark`, `auto`) | section 4.4 | Experimental | `packages/miniapp-test-harness/test/sample.test.ts` | `app.json` value validated and resolved by the host (ADR 006); the View WebView client writes `data-theme` and `color-scheme` on the page root; the runtime switch is §1.2 |
| `darkmode`, `themeLocation`, `theme.json` | WeChat theme | Unsupported | — | Replaced by `qxColorScheme`; compiler error code |
| `@media (prefers-color-scheme: dark|light)` | WXSS | Experimental | `packages/miniapp-compiler/test/wxss.test.ts` | Compiled to `[data-theme="dark|light"]` selectors; a media query without a value is rejected with `WXSS_UNSUPPORTED_FEATURE` |
| WXS | `/miniprogram/dev/framework/view/wxs/` | Experimental | `packages/miniapp-compiler/test/wxs.test.ts`, `packages/miniapp-service-runtime/test/wxs.test.ts` | Build-time parse to a typed AST; isolated interpreter (no `eval`, bridge, DOM, timers or host globals); `var`, functions, control flow, `getRegExp`, `getDate` with the documented getters/setters, `Number`/`String`/`Boolean` conversions, `console`, `module.exports`/literal `require`; automatic semicolon insertion and restricted `return` newline follow the WeChat grammar; template calls and `wxs:` events; `ownerInstance.callMethod` only; page-only (components rejected); handlers run in the service and round-trip over `view.event`, so latency differs from WeChat; ADR 013 |
| Subpackages (including independent) | `/miniprogram/dev/framework/subpackages.html` | Experimental | `packages/miniapp-contracts/test/subpackages.test.ts`, `packages/miniapp-compiler/test/subpackages.test.ts`, `apps/mobile/test/miniapp_package_test.dart` | `app.json` `subPackages` validated (16 packages, 64 pages each, no nested roots, unique routes); the manifest `pages` is the merged route table and `subPackages` is listed in the manifest; the view bundle marks each page's owner. An independent page may not use `app.wxss`, app-level `usingComponents`, files or literal requires outside its root; npm modules are outside it. ADR 014 |
| npm dependencies (compatible) | WeChat npm support | Experimental | `packages/miniapp-compiler/test/npm.test.ts` | Build-time copy of CommonJS packages under `npm/`; literal `require("pkg")` rewritten to `require("npm/pkg/entry.js")`, so the runtime needs no new resolver. Rejects Node built-ins, native addons, JSON/dynamic requires and two versions of one specifier. One version per bare specifier; no Node globals. ADR 014 |
| UniApp / Taro `mp-weixin` output | section 6 | Experimental | `packages/miniapp-compiler/test/source-target.test.ts` | Detects native, UniApp and Taro from `project.config.json` `miniprogramRoot` and `package.json`; builds the generated `mp-weixin` tree (`dist/dev/mp-weixin`, `dist/build/mp-weixin`, `unpackage/...`, `dist`). Missing output or `plugins`/`workers`/`functionalPages` is a build error. ADR 014 |

### 1.5 Theme behaviour (section 4.4)

| Case | Status | Linked test | Notes |
|---|---|---|---|
| Declared `light`, host light | Not started | — | Page never changes |
| Declared `light`, host dark | Not started | — | Page never changes |
| Declared `dark`, host light | Not started | — | Page never changes |
| Declared `dark`, host dark | Not started | — | Page never changes |
| Declared `auto`, host light | Not started | — | Page matches host |
| Declared `auto`, host dark | Not started | — | Page matches host |
| Theme change while open, fixed app | Not started | — | No change, no event |
| Theme change while open, `auto` app | Not started | — | Update without reload; `onThemeChange` once; delay measured |
| Bridge: fixed page receives no host theme event | Not started | — | Foreign/absent event test |
| `data-theme` + `color-scheme` on the page root | Not started | — | |
| No WebView force dark (Android) / explicit `overrideUserInterfaceStyle` (iOS) | Not started | — | |

### 1.6 Performance (section 9.1)

Reference device: **not supplied** (Appendix A blank) → every value `BLOCKED`
until a real low-end device is named. Targets are confirmed as the M0 baseline.

| Metric | Target | Measured | Status |
|---|---|---|---|
| Cold start (installed, runtime not loaded) | ≤ 2.5 s | — | Blocked (no device) |
| Warm start (runtime loaded) | ≤ 1.0 s | — | Blocked (no device) |
| `setData` → painted, payload ≤ 20 KB | ≤ 100 ms median | — | Blocked (no device) |
| Scroll 500 simple items | ≥ 50 fps median, no stall > 200 ms | — | Blocked (no device) |
| Memory above host idle baseline | ≤ 200 MB peak | — | Blocked (no device) |
| Install 2 MB package incl. verification | ≤ 3 s | — | Blocked (no device) |

## Part 2 — Legacy QApp system

The legacy QApp system no longer exists: the TSX SDK, `.japp` packages, the
QuickJS-in-Flutter runtime, the review queue and the `/api/miniapps/*` surface
were removed in M11. It is not a compatibility target. Every removed file and
the proof for it are recorded in [`docs/qapp-removal.md`](qapp-removal.md).
