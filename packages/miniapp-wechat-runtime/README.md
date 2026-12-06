# @qchat/miniapp-wechat-runtime

The WeChat-native tier of the QChat Mini Program platform.

It does not reimplement WeChat. It drives the **installed WeChat DevTools**
compiler binaries and boots the **official Base Library** runtimes, then supplies
only the host surfaces a device would supply (transport, webview id, page-init).

This package is deliberately separate from the independent V8.7 runtime packages
(`@qchat/miniapp-compiler`, `@qchat/miniapp-service-runtime`, …). The two coexist;
the official tier never inherits assumptions from the reimplementation.

## Requirements

- The WeChat DevTools install with `wcc.exe` / `wcsc.exe` (build time only).
  Discovery order: explicit path → `QCHAT_WECHAT_DEVTOOLS` → the default install
  root.
- The Base Library is **vendored** at `runtime/2.25.3/` with
  `runtime-manifest.json`. `resolveBaseLibrary()` uses it automatically; set
  `QCHAT_WECHAT_BASE_LIBRARY` only to point at a different extracted Base
  Library.

When the compiler binaries are missing, compile-dependent tests skip instead of
failing. A corrupt vendored runtime fails loudly instead of booting different
bytes.

## Modules

```ts
import {
  findToolchain,
  findBaseLibrary,
  resolveBaseLibrary,
  repoRuntimeDir,
  readRuntimeManifest,
  verifyRuntimeManifest,
  sha256File,
  compileApp,
  packageBundle,
  readBundleManifest,
  createServiceHost,
  createViewShellConfig,
  buildPageInitScript,
  stampViewPublish,
} from "@qchat/miniapp-wechat-runtime";
```

### Runtime assets (2.25.3)

```ts
import { repoRuntimeDir, verifyRuntimeManifest } from "@qchat/miniapp-wechat-runtime";

const dir = repoRuntimeDir();          // packages/.../runtime/2.25.3
const check = verifyRuntimeManifest(dir);
if (!check.ok) throw new Error(check.message); // presence + bytes + SHA-256
```

The vendored files are the unmodified `WAService.js`, `WAWebview.js` and
`WAVersion.json` extracted from the installed DevTools' `2.25.3.wxvpkg`.
`runtime-manifest.json` records their byte sizes and SHA-256.

### Compile

```ts
const toolchain = findToolchain();
if (!toolchain) throw new Error("install WeChat DevTools first");

const compiled = compileApp({ toolchain, appRoot: "./my-miniprogram" });
// compiled.wxml.file   -> app.wxml.js   (one $gwx bundle, all ./<route>.wxml entries)
// compiled.wxss.commFile -> wxss.comm.js (defines setCssToHead)
// compiled.wxss.pageFiles[route] -> <route>.wxss.js
// compiled.components  -> local custom components discovered via usingComponents
// compiled.wxs         -> .wxs modules referenced by pages/components
```

`compileApp` reproduces the DevTools invocations exactly, strips UTF-8 BOMs that
`wcsc` rejects, compiles components (`-cc`) and WXS (`-ds`) in the same pass, and
performs the same string-literal unescape DevTools does with `eval`, emitting
inspectable JavaScript instead.

### Bundle (IDE ↔ server)

```ts
const bundle = packageBundle({ toolchain, baseLibrary, appRoot });
// bundle.outDir/manifest.json    -> Base Library + toolchain + artifact digests
// bundle.outDir/app-config.json  -> entryPagePath, pages, components, window
// bundle.appServiceFile          -> app-service.js (official boot sequence)

const manifest = readBundleManifest(bundle.outDir); // validates format + version

// The server can evaluate a packaged bundle directly:
const host = createServiceHost({
  baseLibrary: baseLibrary!,
  appRoot,
  appServiceFile: bundle.appServiceFile,
});
```

The bundle is plain files, not a serialized runtime, so the IDE and the server
evaluate the same artifacts. `manifest.json` records SHA-256 for `WAService.js`,
`WAWebview.js`, `wcc.exe`, `wcsc.exe` and every emitted file.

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

host.getPageStack(); // host-owned stack, kept in sync with navigateTo/navigateBack
host.dispose(); // clear the base library's timers
```

`invokeHandler` answers the framework with WeChat-shaped payloads
(`getSystemInfo`, `getNetworkType`, storage, `operateWXData`, `stat`, …), and the
host owns the page stack, delivering `onAppRoute`/`onAppRouteDone` for
`navigateTo`/`navigateBack`/`redirectTo`/`reLaunch`/`switchTab`.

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

### Android host (written, not yet built)

`android/` is a self-contained Gradle library (`com.qchat.miniapp.wechat`) that
boots the same vendored runtime on Android:

- `WechatServiceHost` — headless WebView, `WeixinJSCore` over
  `@JavascriptInterface`;
- `WechatViewHost` — visible WebView, `WeixinJSBridge`, id stamping, page-init;
- `WechatRuntimeBridge` — SYNC/ACK, publish relay, native API dispatcher and
  host-owned page stack;
- `WechatBundle` / `WechatRuntimeAssets` / `WechatRuntimeManifest` — runtime-type
  detection, `WebViewAssetLoader` serving, SHA-256 verification.

Gradle stages only `WAService.js`, `WAWebview.js`, `WAVersion.json` and
`runtime-manifest.json` into assets; `wcc.exe`/`wcsc.exe` are never packaged.

> **Verification status:** this machine has no Android SDK, NDK, Gradle wrapper
> JAR or device, so the module has not been compiled or run. See
> `docs/miniapp-v2/IMPLEMENTATION-LOG.md` §9.6. Do not treat the Kotlin host as
> proven until a real build and device run are recorded.

### iOS host (written, not yet built)

`ios/` is a Swift package (`qchat-miniapp-wechat-runtime`, iOS 15) that boots the
same vendored runtime on iOS, mirroring the Android contracts:

- `WechatServiceHost` — `JSContext` on one serial queue, `WeixinJSCore` over
  `JSExport`, native timer/DOM shim (JavaScriptCore has no DOM);
- `WechatViewHost` — `WKWebView`, `WeixinJSBridge` over `WKScriptMessageHandler`,
  id stamping, page-init;
- `WechatRuntimeBridge` — SYNC/ACK, publish relay, native API dispatcher and
  host-owned page stack;
- `WechatRuntimeSchemeHandler` / `WechatRuntimeAssets` / `WechatRuntimeManifest` /
  `WechatBundle` — `qchat-wechat://` serving, SHA-256 verification, runtime-type
  detection.

SwiftPM cannot reference resources outside the target directory, so the target
carries byte-identical copies of the four files under
`Sources/qchat_miniapp_wechat_runtime/Resources/WechatRuntime/2.25.3/`. Keep them
in sync with:

```powershell
pnpm --filter @qchat/miniapp-wechat-runtime sync:ios-runtime
```

`test/ios-runtime.test.ts` hashes every copied file against `runtime/2.25.3` and
fails if the copy is stale; `wcc.exe`/`wcsc.exe` are never copied. The app links
the package through a local `XCLocalSwiftPackageReference` in
`apps/mobile/ios/Runner.xcodeproj` (there is no `ios/Podfile`; the app is
SPM-only). A secondary podspec exists for CocoaPods consumers and is not used by
the app.

> **Verification status:** this machine is Windows with no macOS, Xcode or Swift
> toolchain, so the Swift sources have not been compiled, the XCTest suite has
> not run, and the Xcode project has not been built. See
> `docs/miniapp-v2/IMPLEMENTATION-LOG.md` §10.6. Only the resource parity is
> verified. Do not treat the Swift host as proven until a macOS build and device
> run are recorded.

## Continuous integration

Two GitHub Actions workflows build and test the native hosts:

- `.github/workflows/miniapp-wechat-android.yml` (`ubuntu-latest`): TypeScript
  typecheck/tests (compiler tests skip on Linux), Kotlin unit tests and library
  assembly, debug APK, APK asset bytes/SHA-256 and no `wcc.exe`/`wcsc.exe`.
- `.github/workflows/miniapp-wechat-ios.yml` (`macos-latest`): Swift package
  build + XCTest via `xcodebuild`, `pod lib lint`, Flutter simulator app,
  `Runner.app` runtime bytes/SHA-256 and no `wcc.exe`/`wcsc.exe`.

They are documented in
[`docs/miniapp-v2/IMPLEMENTATION-LOG.md`](../../docs/miniapp-v2/IMPLEMENTATION-LOG.md)
section 11. Do not treat either host as proven until a run URL and job result are
recorded there. GitHub registers `workflow_dispatch` only for workflows present
on the default branch, so until this work is merged a run is started by pushing
a `feat/**` branch (the push trigger) rather than by `gh workflow run --ref`.

## Known gaps

- Real network / media / socket / file natives are not wired; they are answered
  generically and not claimed to work.
- View-side custom-component DOM instantiation is not yet in the browser view
  shell (the service emits the definition).
- Subpackage split compile (`--subpackage`/`-ll`) is not exercised.
- `enableNTrans` is off; the compressed stream needs its native codec.
- Only Base Library 2.25.3 is exercised.
- Android/iOS device execution is not verified; the Android host is written but
  unbuilt, and the iOS Swift host is written but unbuilt. The Flutter launcher is
  not wired to either yet.

See `docs/miniapp-v2/` for the evidence, compatibility matrix, dependency map
and reuse registry.
