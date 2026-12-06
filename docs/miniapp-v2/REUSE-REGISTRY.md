# Mini Program V2 — Reuse Registry

This registry is the ledger of what was reused from WeChat, how, and with what
evidence. It follows the required reuse hierarchy:

1. **Actual WeChat implementation** (official artifact executes).
2. **Adapter** (a documented shim around the official artifact).
3. **Derived compatible implementation** (rebuilt from the official contract).
4. **Independent implementation** (original, no official code).

Nothing below is labelled tier 1 unless the unmodified artifact produced the
cited result in a captured run.

---

## 1. Reused official artifacts

| ID   | Artifact                                        | Version                         | Tier | Reused how                                                                                          | Evidence                                               |
| ---- | ----------------------------------------------- | ------------------------------- | ---- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| R-01 | `wcc.exe`                                       | `v0.5vv_20211229_syb_scopedata` | 1    | Invoked directly to compile WXML                                                                    | `render-proof.json` → `toolchain.wcc`; 39,806 B output |
| R-02 | `wcsc.exe`                                      | `v0.4me_20200724_db`            | 1    | Invoked directly to compile WXSS                                                                    | `render-proof.json` → `toolchain.wcsc`; 3,896 B stdout |
| R-03 | `WAWebview.js`                                  | 2.25.3 / 2022.8.17              | 1    | Booted unmodified in Chromium; builds real DOM                                                      | `render-proof.json` → `view`                           |
| R-04 | `WAService.js`                                  | 2.25.3 / 2022.8.17              | 1    | Booted unmodified in Node `vm`; runs lifecycle + `setData`                                          | `render-proof.json` → `service`                        |
| R-05 | `.wxvpkg` extraction                            | 2.25.3                          | 1    | Base Library unpacked from installed `js\vendor\2.25.3.wxvpkg`                                      | 43 files; sizes in log §1                              |
| R-06 | DevTools compiler contract                      | installed `asar`                | 1    | Read real `compileUtils.js` / `pageframeCompile` / `pageInitSourceCompile` to reproduce invocations | log §1, §2                                             |
| R-07 | `tools.js:wrapCodeByEval` / WXML `ToStringCode` | installed `asar`                | 1    | Source of the unescape table reproduced at build time                                               | log §2.2                                               |
| R-08 | `WAVersion.json`                                | 2.25.3                          | 1    | Base Library `version`/`updateTime` read for the bundle manifest                                    | `version:2.25.3`, `updateTime:2022.8.17 12:46:00`      |
| R-09 | `WAService.js` (vendored)                       | 2.25.3                          | 1    | Copied unmodified to `runtime/2.25.3/`; resolved automatically by `resolveBaseLibrary()`            | 3,154,103 B; SHA-256 `b9c070…d600`; repo tests pass with env unset |
| R-10 | `WAWebview.js` (vendored)                       | 2.25.3                          | 1    | Copied unmodified to `runtime/2.25.3/`                                                               | 2,407,284 B; SHA-256 `0d6b77…f3eb`                     |
| R-11 | `WAVersion.json` (vendored)                     | 2.25.3                          | 1    | Copied unmodified to `runtime/2.25.3/`; version/updateTime checks                                        | 1,561 B; SHA-256 `f79ffa…bb77`                         |
| R-12 | 2.25.3 runtime (iOS SwiftPM copies)             | 2.25.3                          | 1    | Byte-identical copies in `ios/Sources/…/Resources/WechatRuntime/2.25.3/` for SwiftPM packaging          | `test/ios-runtime.test.ts` (4 tests) hashes all four files against R-09–R-11 |

## 2. Adapters (tier 2)

Each adapter is a thin shim whose behaviour is dictated by an observed official
contract. None alters Mini Program source or payload contents.

| ID   | Adapter                                                                  | Official contract it satisfies     | Root cause it fixes                                                  |
| ---- | ------------------------------------------------------------------------ | ---------------------------------- | -------------------------------------------------------------------- |
| A-01 | `jsbridge:SYNC {id, enableNTrans:false}`                                 | Service `F.ready`/NTrans handshake | Service queues all publishes until SYNC                              |
| A-02 | Webview id stamping on view→service publish                              | Native page-frame stamps source id | Service drops events with empty `webviewIds`                         |
| A-03 | Page-init sequence (wxss → `$gwx` → `generateFuncReady`)                 | `pageInitSourceCompile` snippet    | Nothing renders until `generateFuncReady`                            |
| A-04 | `./`-prefixed WXML compile path                                          | DevTools `files.map(f => './'+f)`  | `$gwx` resolves only the exact `./` key                              |
| A-05 | WXSS compile-time unescape                                               | DevTools `eval(\`<value>\`)`       | Replace runtime `eval` with inspectable output (identical semantics) |
| A-06 | `__wxConfig` (`clientDebug`, `wmpfDirectInvokeJs`, `renderer:"webview"`) | Service config boot                | Needed for the webview-renderer lifecycle                            |
| A-07 | Transport relay (publish routing)                                        | `WeixinJSCore` ↔ `WeixinJSBridge`  | Connects the two official runtimes                                   |
| A-08 | Native invoke dispatcher (API result shapes)                             | `WeixinJSCore.invokeHandler` return | `{data:…}` destructure failures; storage/navigations shapes         |
| A-09 | Per-route/component `require` at boot                                    | DevTools `getwxappcode.js` order   | Second page's methods never registered without it                   |
| A-10 | `wcc -cc` component map (`<n><sep>./f.wxml<sep><k><sep>tags`)            | DevTools `getWxmlCompileConfig`    | Component tag resolution + per-component WXSS                       |
| A-11 | `wcc -ds` + WXS paths alongside WXML                                     | DevTools WXS compile call          | WXS modules dropped without `-ds`                                   |
| A-12 | Host-owned page stack + `onAppRoute`/`onAppRouteDone`                    | Native navigation + `navigatorLock`| `navigateTo`/`Back` stuck without route delivery / lock clear       |
| A-13 | Android `WeixinJSCore` wrapper over `@JavascriptInterface`              | `WeixinJSCore.invokeHandler/publishHandler` | Interface methods return strings; the base library expects values |
| A-14 | Android `WeixinJSBridge` wrapper + inbound buffer                        | View `jsbridge:SYNC`/`ACK`         | Events sent before ACK are dropped by the base library              |
| A-15 | Android host page stack (push/pop + route events)                       | Same navigation contract as A-12   | A native page frame is required; `onAppRouteDone` clears the lock   |
| A-16 | Android asset loading through `WebViewAssetLoader`                      | Page-frame file origin             | No `file://`; runtime and bundle served from one https origin      |
| A-17 | iOS `WeixinJSCore` wrapper over `JSExport` (`qchatWechatService`)       | `WeixinJSCore.invokeHandler/publishHandler` | `JSExport` methods return JS values; JSON-string payload contract mirrors A-13 |
| A-18 | iOS `WeixinJSBridge` wrapper over `WKScriptMessageHandler`              | View `jsbridge:SYNC`/`ACK`         | Messages cross as `{kind, …}`; inbound buffer until ACK mirrors A-14 |
| A-19 | iOS DOM/timer shim for JavaScriptCore (`window`/`document`/timers)      | `WAService.js` assumes a WebView   | Supplying WebView globals on a bare `JSContext`; **unproven** against real 2.25.3 |
| A-20 | iOS `WKURLSchemeHandler` (`qchat-wechat://`)                            | Page-frame file origin             | No `file://`; runtime/bundle/host served from one scheme, path canonicalised under the version dir |

## 3. Derived / independent (tier 3–4)

| ID   | Component                                                                | Tier | Notes                                                                                                                        |
| ---- | ------------------------------------------------------------------------ | ---- | ---------------------------------------------------------------------------------------------------------------------------- |
| D-01 | Repo compiler module (`packages/miniapp-wechat-runtime/src/compiler.ts`) | 2    | Wraps R-01/R-02 and reproduces R-07 unescape.                                                                                |
| D-02 | Service host (`src/service-host.ts`)                                     | 2    | Boots R-04 with A-01/A-06.                                                                                                   |
| D-03 | View-host protocol (`src/view-host-protocol.ts`)                         | 2    | Produces A-02/A-03 instructions for a view shell.                                                                            |
| D-04 | Bundle packager (`src/bundle.ts`)                                       | 2    | Emits manifest/`app-config`/artifacts with Base Library + toolchain SHA-256.                                                 |
| D-05 | App-service builder (`src/app-service.ts`)                              | 2    | Assembles the official boot sequence (A-09) shared by the host and the server bundle.                                        |
| D-06 | Android host (`packages/miniapp-wechat-runtime/android`)                  | 2    | Kotlin `WechatServiceHost`/`WechatViewHost`/`WechatRuntimeBridge`; compiled and unit-tested in CI (run 47633202413).        |
| D-07 | Runtime resolver + checksum verifier (`src/toolchain.ts`)                | 2    | Resolves the vendored 2.25.3 runtime and verifies the manifest before use.                                                  |
| D-08 | iOS host (`packages/miniapp-wechat-runtime/ios`)                         | 2    | Swift `JSContext`/`WKWebView` host mirroring D-06; compiled and XCTested in CI (run 47632137140).                           |
| I-01 | Pre-existing independent V8.7 runtime (`packages/miniapp-*`)             | 4    | Original reimplementation; **deleted in Slice 6**, not reused by this tier.                                                |

The official-runtime tier is a **new package**. The independent runtime it was
once compared against no longer exists: Slice 6 deleted its packages, so the
official tier is the only Mini Program runtime in the repository.

---

## 4. Reuse decisions and rejected substitutes

| Decision                                                        | Why                                                                                                                   |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Windows `wcc.exe`/`wcsc.exe` CLIs over Electron-ABI addons      | The addons are ABI-bound to the DevTools Electron version; the CLIs are standalone and versioned by their own banner. |
| Official `WAWebview.js`/`WAService.js` over rewritten renderers | Requirement: actual WeChat implementation first. Proven to render and interact unmodified.                            |
| Compile-time unescape over `eval`                               | Same string-literal semantics, auditable output, no `eval` in shipped artifacts.                                      |
| Node `vm` + Chromium lab before repo integration                | Prove feasibility with the real artifacts before committing to a host design.                                         |
| New package tier over extending V8.7 runtime                    | Avoids inheriting independent-runtime assumptions; keeps official reuse auditable.                                    |

## 5. Open reuse questions

- **Real native API layer.** Slice 2 supplies WeChat-shaped result objects for
  the framework's probes (system/network/storage/navigation). The real native
  network/media/file layer (and NTrans codec) is still the next tier-1 question.
- **View-side component instantiation.** The service emits the component
  definition; the browser view shell must still instantiate nested component DOM.
- **NTrans codec.** Enabling `enableNTrans` requires the matching native
  compress/expand implementation; currently disabled.
- **Newer Base Library.** Only 2.25.3 is installed. Newer APIs require a newer
  `.wxvpkg`.
- **Device hosts.** The Android Kotlin host (D-06) and the iOS Swift host (D-08)
  now compile and pass their unit/XCTest suites in CI, and the release APK/IPA
  package them. No physical device has run a Mini Program yet, so the reusable
  artifact is still the vendored 2.25.3 runtime, not device-proof host code.
- **iOS WebView assumptions.** `WAService.js` normally runs in a WebView; the
  Swift host supplies its globals through a hand-written `JSContext` shim (A-19).
  `xcodebuild test` exercises the pure contracts, but whether the shim satisfies
  the real 2.25.3 base library still needs an on-device run; no device evidence
  exists.
- **Artifact redistribution.** The vendored Base Library is WeChat-proprietary
  and is redistributed unmodified for compatibility testing, not as open source.
