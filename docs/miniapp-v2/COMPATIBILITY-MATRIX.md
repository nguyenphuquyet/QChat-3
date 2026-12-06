# Mini Program V2 — Compatibility Matrix

Each capability is labelled with how it was actually established. The labels are
deliberately narrow:

| Label                   | Meaning                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| `VERIFIED_STANDALONE`   | Proven with the real WeChat artifact alone, outside QChat, in the lab.                         |
| `VERIFIED_WITH_ADAPTER` | Proven with a real WeChat artifact plus a small, documented host shim (transport/ID stamping). |
| `VERIFIED_IN_QCHAT`     | Proven running through the QChat package boundary.                                             |
| `ADAPTED`               | Real artifact runs, but a contract had to be translated (documented below).                    |
| `VERIFIED_IN_CI`        | Built and executed on a GitHub-hosted runner; the run log is cited.                             |
| `WRITTEN_NOT_RUN`       | Source exists, but it was not built or executed in an environment with the required SDK.       |
| `NOT_STARTED`           | No working evidence yet.                                                                       |

The matrix describes the **official-runtime tier**
(`packages/miniapp-wechat-runtime`), not the pre-existing independent runtime.

---

## 1. Compilation

| Capability                                       | Status                | Evidence / notes                                                                               |
| ------------------------------------------------ | --------------------- | ---------------------------------------------------------------------------------------------- |
| WXML → JS with installed `wcc.exe`               | `VERIFIED_STANDALONE` | `./`-prefixed path; 39,806 B output; entry key `./pages/index/index.wxml`.                     |
| WXSS → JS with installed `wcsc.exe`              | `VERIFIED_STANDALONE` | `-db -pc 1`; `key=value` stdout parsed; BOM stripped.                                          |
| WXSS string-literal unescape (no `eval`)         | `VERIFIED_STANDALONE` | Identical semantics to DevTools `eval(\`<value>\`)`; inspectable output.                       |
| `$gwx` entry-key ABI (`./` form)                 | `VERIFIED_STANDALONE` | Only `./pages/index/index.wxml` returns a function; other forms return `undefined`.            |
| Page stylesheet rewritor (`setCssToHead` result) | `VERIFIED_STANDALONE` | Calling it installs compiled CSS in a `<style>`.                                               |
| Multi-page compile (one `wcc`/`wcsc` pass)       | `VERIFIED_STANDALONE` | Two-page fixture: both `./<route>.wxml` entries resolve; both per-page WXSS artifacts emitted. |
| Subpackage compile (`--subpackage`/`-ll`)        | `NOT_STARTED`         | `readAppRoutes` understands `subPackages`; split compile not exercised.                        |
| Custom components (`usingComponents`, `-cc`)     | `VERIFIED_STANDALONE` | Component JSON/WXML compiled in one pass; `-cc` map + component WXSS emitted (log §8.5).       |
| WXS (`-ds` + WXS paths alongside WXML)           | `VERIFIED_STANDALONE` | `u.add(1,2)→3` and `u.greet("wxs")` evaluate at render time (log §8.6).                        |
| Component generics                               | `NOT_STARTED`         | `componentGenerics` keys are passed to `-cc`, but no generic fixture yet.                      |

## 2. App-service runtime

| Capability                                                  | Status                  | Evidence / notes                                                                |
| ----------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------- |
| Boot official `WAService.js` unmodified                     | `VERIFIED_WITH_ADAPTER` | Node `vm` + DOM stub; `APP_ONLAUNCH`/`APP_ONSHOW`/`Register`.                   |
| Transport `WeixinJSCore.invokeHandler`/`publishHandler`     | `VERIFIED_WITH_ADAPTER` | Real endpoints driven by the relay.                                             |
| `jsbridge:SYNC {id, enableNTrans:false}` unblocks publishes | `VERIFIED_WITH_ADAPTER` | Without it every publish is queued.                                             |
| Webview id ≥ 1 required                                     | `VERIFIED_WITH_ADAPTER` | `id: 0` throws `e.forEach is not a function`.                                   |
| Route → `COMPONENT_DEF` / `vdSyncBatch`                     | `VERIFIED_WITH_ADAPTER` | Op 21 plus create-node ops observed.                                            |
| `PAGE_ONLOAD` / `PAGE_ONSHOW`                               | `VERIFIED_WITH_ADAPTER` | Emitted after `onAppRoute`.                                                     |
| Multi-page `navigateTo` / `navigateBack`                     | `VERIFIED_WITH_ADAPTER` | Real page stack: forward pushes, back unloads + reshows (log §8.4).            |
| Per-route/component `require` at boot                       | `VERIFIED_WITH_ADAPTER` | DevTools boot order; without it page 2 methods never register (log §8.2).      |
| Real API result shapes (`{data:…}`, `{errMsg:…}`)           | `VERIFIED_WITH_ADAPTER` | System/network/AB/storage/`operateWXData`/`stat` payloads (log §8.3).          |
| In-memory storage (`set/get/remove/clear/Info`)             | `VERIFIED_WITH_ADAPTER` | `dataType` round-trip; missing key → `data not found`/`""` (log §8.3).         |
| Network probe (`getNetworkType`)                            | `VERIFIED_WITH_ADAPTER` | Returns `{networkType:"wifi", data:{networkType}}`.                            |
| Real network / media / socket / file natives               | `NOT_STARTED`           | Answered generically only; not claimed to work (log §8.8).                      |
| NTrans compressed stream                                    | `NOT_STARTED`           | Disabled (`enableNTrans:false`) in the lab.                                     |

## 3. View runtime

| Capability                                               | Status                  | Evidence / notes                                                  |
| -------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------- |
| Boot official `WAWebview.js` unmodified                  | `VERIFIED_STANDALONE`   | Identical results with and without diagnostic hooks.              |
| `WeixinJSBridge` subscribe/on handshake                  | `VERIFIED_WITH_ADAPTER` | `jsbridge:ACK`, `jsbridge:RESET`, `on*` subscriptions registered. |
| Page-init sequence (wxss → `$gwx` → `generateFuncReady`) | `VERIFIED_WITH_ADAPTER` | Mandatory; without it `COMPONENT_DEF` is never flushed.           |
| Render real DOM from `COMPONENT_DEF`/`vdSync`            | `VERIFIED_WITH_ADAPTER` | `<wx-view>` + `<wx-button>` built by the base library.            |
| Computed page style (`color:red`, `12px`)                | `VERIFIED_WITH_ADAPTER` | Confirms compiled WXSS is applied.                                |
| Tap → `vdSync[11,…]` publish                             | `VERIFIED_WITH_ADAPTER` | `touchstart`/`touchend` on `<wx-button>`.                         |
| View→service id stamping required                        | `VERIFIED_WITH_ADAPTER` | Empty `webviewIds` are dropped by the service.                    |
| `setData` patch back into DOM                            | `VERIFIED_WITH_ADAPTER` | `count=0` → `count=1` via `custom_event_vdSync`.                  |
| Scroll, animation, canvas, map, video components         | `NOT_STARTED`           | Not exercised.                                                    |
| Custom component instantiation in view                   | `NOT_STARTED`           | Service emits the definition; browser view shell not yet extended (log §8.8). |

## 4. Host / native boundary

| Capability                          | Status                  | Evidence / notes                                     |
| ----------------------------------- | ----------------------- | ---------------------------------------------------- |
| Service↔view publish relay          | `VERIFIED_WITH_ADAPTER` | `tools/bridge-server.js` implements both directions. |
| Webview id ownership by native host | `VERIFIED_WITH_ADAPTER` | Host supplies numeric id; service→view ids `[1]`.    |
| API-shaped native invoke results    | `VERIFIED_WITH_ADAPTER` | System/network/storage/`operateWXData`/`stat` shapes (log §8.3). |
| Host-owned page stack + route events| `VERIFIED_WITH_ADAPTER` | `navigateTo`/`Back`/`redirect`/`reLaunch`/`switchTab` deliver `onAppRoute`/`onAppRouteDone` (log §8.4). |
| Shared bundle manifest (Base Library + digests) | `VERIFIED_STANDALONE` | `manifest.json`/`app-config.json`/`app-service.js` with SHA-256 (log §8.1). |
| Vendored 2.25.3 runtime + checksum verification | `VERIFIED_IN_QCHAT`     | `runtime/2.25.3/`; bytes/SHA-256 verified by 4 new tests with the env override unset (log §9.1–9.3). |
| Android service host (`WechatServiceHost.kt`)   | `VERIFIED_IN_CI`        | Compiled and exercised by `:miniapp_wechat_runtime:testDebugUnitTest` on the Android runner (run 47619850083). |
| Android view host (`WechatViewHost.kt`)         | `VERIFIED_IN_CI`        | Visible WebView, `WeixinJSBridge`, id stamping and page-init compiled into the release APK (run 47619850083). |
| Android relay / dispatcher / page stack         | `VERIFIED_IN_CI`        | SYNC/ACK, publish routing, native APIs and route events pass the Kotlin unit suite (run 47619850083). |
| Gradle runtime asset packaging                  | `VERIFIED_IN_CI`        | The release APK contains the four runtime assets and the installed bundle prefix; the CI step asserts bytes/SHA-256 (run 47619850083). |
| Device host (Android) execution                 | `NOT_STARTED`           | The host builds and passes JVM tests, but no physical Android device has run a Mini Program yet. |
| iOS packaged runtime parity (SwiftPM resources) | `VERIFIED_IN_QCHAT`     | `test/ios-runtime.test.ts` hashes every file in `ios/…/Resources/WechatRuntime/2.25.3` against `runtime/2.25.3`; bytes/SHA-256 match, no `wcc.exe`/`wcsc.exe` copied (log §10.2). |
| iOS service host (`WechatServiceHost.swift`)    | `VERIFIED_IN_CI`        | `JSContext` + `JSExport` + native timer/DOM shim compiled by `xcodebuild build` on the macOS runner (run 47619850097). |
| iOS view host (`WechatViewHost.swift`)          | `VERIFIED_IN_CI`        | `WKWebView` + `WKScriptMessageHandler` + page-init compiled into `Runner.app` (run 47619850097). |
| iOS scheme handler / relay / dispatcher         | `VERIFIED_IN_CI`        | `WKURLSchemeHandler`, SYNC/ACK, publish routing, native APIs and page stack pass the Swift test target (run 47619850097). |
| iOS storage (`WechatStorage.swift`)             | `VERIFIED_IN_CI`        | Namespaced `UserDefaults` JSON round-trip passes XCTest on the macOS runner (run 47619850097). |
| Swift Package Manager resource packaging        | `VERIFIED_IN_CI`        | `Package.swift` declares `.copy("Resources/WechatRuntime")`; the CI step hashes the resources inside the built app (run 47619850097). |
| Xcode app wiring (local Swift package)          | `VERIFIED_IN_CI`        | `XCLocalSwiftPackageReference` + product dependency + frameworks build file resolve in `xcodebuild` (run 47619850097). |
| XCTest suite (`WechatRuntimeTests.swift`)       | `VERIFIED_IN_CI`        | Pure contracts run through `xcodebuild test` on the macOS runner (run 47619850097). |
| Device host (iOS) execution                     | `NOT_STARTED`           | The host builds and passes XCTest, but no physical iPhone has run a Mini Program yet. |
| Android CI workflow (`miniapp-wechat-android.yml`) | `VERIFIED_IN_CI`      | Release APK run: https://github.com/Quyet-Guic/QChat/actions/runs/47619850083 (commit `96f305d`). |
| iOS CI workflow (`miniapp-wechat-ios.yml`)         | `VERIFIED_IN_CI`      | Release app run: https://github.com/Quyet-Guic/QChat/actions/runs/47619850097; unsigned IPA run: https://github.com/Quyet-Guic/QChat/actions/runs/47620628519 (commit `96f305d`). |

---

## 5. Deliberate non-claims

- The Base Library is **2.25.3** (`2022.8.17`); newer APIs are out of scope until
  a newer `.wxvpkg` is used.
- No claim is made that the current architecture can host the official runtime
  without the adapter shims. The shims (id stamping, SYNC, page-init) are the
  documented minimum, and each has a root cause recorded in the implementation
  log.
- "Official reuse" is claimed only where an unmodified WeChat artifact executed
  and produced the cited result.
- The Android host is **built and tested in CI**, not device-proven. The release
  APK compile, the Kotlin unit suite and the APK asset assertions pass on
  `ubuntu-latest`; no physical Android device has booted a Mini Program yet, so
  device execution stays `NOT_STARTED`.
- The iOS host is likewise **built and tested in CI**, not device-proven. The
  Swift package build, XCTest, `pod lib lint`, the device-only release app and the
  unsigned IPA assembly pass on `macos-latest`; no physical iPhone has booted a
  Mini Program yet, so device execution stays `NOT_STARTED`.
- The CI workflows have runner logs and artifacts:
  Android https://github.com/Quyet-Guic/QChat/actions/runs/47619850083,
  iOS https://github.com/Quyet-Guic/QChat/actions/runs/47619850097 and the
  unsigned IPA https://github.com/Quyet-Guic/QChat/actions/runs/47620628519
  (commit `96f305d`).
