# iOS — official WeChat runtime host

The iOS half of `@qchat/miniapp-wechat-runtime`. It boots the unmodified WeChat
Base Library **2.25.3** in a `JSContext` (logic layer) and a `WKWebView` per page
(view layer), mirrors the Android host's handshake, relay, dispatcher and page
stack, and is deliberately separate from the existing independent iOS Mini App
runtime (`packages/qchat_miniapp_webview`).

> Status: **written, not built or run.** This machine is Windows with no Xcode or
> macOS runner, so nothing here is compiled or executed. See
> [`docs/miniapp-v2/`](../../../docs/miniapp-v2/) for the honest labels.

## Layout

```
ios/
  Package.swift                         Swift package (iOS 15)
  qchat_miniapp_wechat_runtime.podspec  CocoaPods manifest (secondary)
  Sources/qchat_miniapp_wechat_runtime/
    WechatJson.swift                    JSON / id helpers
    WechatRuntimeManifest.swift         manifest + SHA-256 verification
    WechatRuntimeAssets.swift           bundled runtime lookup, URL scheme, path allowlist
    WechatRuntimeSchemeHandler.swift    WKURLSchemeHandler for the page host
    WechatBundle.swift                  qchat-miniapp-bundle reader + __wxConfig
    WechatStorage.swift                 per-app wx.setStorage*
    WechatServiceHost.swift             JSContext + WeixinJSCore + timers
    WechatViewHost.swift                WKWebView + WeixinJSBridge + page init
    WechatNativeDispatcher.swift        native API dispatcher
    WechatRuntimeBridge.swift           SYNC/ACK, relay, page stack
    WechatRuntimeHost.swift             public entry point
    Resources/WechatRuntime/2.25.3/     byte-identical copies of runtime/2.25.3
  Tests/qchat_miniapp_wechat_runtimeTests/
```

## Runtime resources

SwiftPM only bundles resources that live inside the target directory, and the
canonical Base Library lives at `packages/miniapp-wechat-runtime/runtime/2.25.3`.
The `Resources/WechatRuntime/2.25.3` folder is therefore a copy produced by:

```powershell
node packages/miniapp-wechat-runtime/scripts/sync-ios-runtime.mjs
```

The copy is never edited by hand. `test/ios-runtime.test.ts` compares every byte
and SHA-256 against the canonical runtime and fails if the two diverge. The
podspec lists the same four copied files, so a CocoaPods consumer gets the same
resources without reaching outside the pod.

`wcc.exe` and `wcsc.exe` are desktop build tools and are never copied into the
package or the app bundle.

## Contracts

The host mirrors `packages/miniapp-wechat-runtime/android/`:

| Piece | iOS |
| --- | --- |
| Service realm | `JSContext` on one serial queue, `__wxConfig`, `WeixinJSCore.invokeHandler`/`publishHandler`, timer shims |
| View realm | `WKWebView`, `useGlobalJSBridge`, `WeixinJSBridge`, `__webviewId__`, page-init |
| Transport | `custom_event_jsbridge:SYNC` → ACK, `jsbridge:SYNC` → ACK, id stamping |
| Dispatcher | system/network/AB test/storage + host-owned navigation |
| Route events | `onAppRoute` then `onAppRouteDone`; `navigateBack` at the first page fails with WeChat's message |

The service realm has no DOM, so `WechatServiceHost` installs a minimal shim
(`window`, `document`, `navigator`, `localStorage`, `console`, timers, base64).
Whether the real `WAService.js` is happy with that shim is exactly what a macOS
build has to prove; no claim is made here.

## Wiring

`apps/mobile/ios` uses Swift Package Manager, not CocoaPods: there is no
`Podfile`, and the Xcode project references
`Flutter/ephemeral/Packages/FlutterGeneratedPluginSwiftPackage`. The module is
therefore linked as a local Swift package:

```
XCLocalSwiftPackageReference  ../../../packages/miniapp-wechat-runtime/ios
product                      qchat-miniapp-wechat-runtime
target                       Runner
```

Nothing calls `WechatRuntimeHost` yet; the live launcher stays on the existing
independent runtime until the Flutter platform-view slice. The podspec is
provided for CocoaPods consumers but is not used by this app.
