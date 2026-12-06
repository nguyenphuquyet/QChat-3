# Mini Program V2 — Implementation Log

This log records the WeChat-native platform work: what was investigated, what was
proven, and with which exact artifacts. It is evidence-first. A claim only
appears here if it was observed in a run, not inferred from a design.

All paths under `D:\WX DEV TOOL\wechat-devtools-win` refer to the **installed
WeChat DevTools** on this machine. No online repository, documentation mirror or
reconstructed source was used as a substitute for the installed toolchain.

---

## 1. Toolchain inventory (installed DevTools)

Located inside the installed application, not downloaded:

| Component            | Installed path                                 | Version string                    |
| -------------------- | ---------------------------------------------- | --------------------------------- |
| WXML compiler        | `tmp\asar-full\node_modules\wcc-exec\wcc.exe`  | `v0.5vv_20211229_syb_scopedata`   |
| WXSS compiler        | `tmp\asar-full\node_modules\wcc-exec\wcsc.exe` | `v0.4me_20200724_db`              |
| Base Library package | `js\vendor\2.25.3.wxvpkg` → extracted          | `2.25.3`, update time `2022.8.17` |

Extracted Base Library: 43 files. The two runtimes used by the platform:

| File           | Size (bytes) | Role                                      |
| -------------- | ------------ | ----------------------------------------- |
| `WAService.js` | 3,154,103    | App-service runtime (logic thread)        |
| `WAWebview.js` | 2,407,284    | View runtime (render thread / page frame) |

The DevTools internals that define the real compile and boot contracts were read
from the installed `asar`:

- `...\miniprogram-builder\services\compilewxml\node\compileUtils.js` — real `wcc` spawn.
- `...\miniprogram-builder\services\compilewxss\node\compileUtils.js` — real `wcsc` spawn (`-db -pc N`).
- `...\miniprogram-builder\build-server\tasks\pageframeCompile\index.js` — page-frame assembly.
- `...\miniprogram-builder\build-server\tasks\pageInitSourceCompile\index.js` — page-init snippet.
- `...\miniprogram-builder\utils\tools.js` — `wrapCodeByEval`, `escapeScript`.
- ` 2284d089bdc8a13a71ccd7d868ed4f83.js` — WXML `ToStringCode` escaping rules.

---

## 2. Compiler contract (verified)

### 2.1 WXML

The real DevTools invocation is reproduced exactly:

```
wcc.exe -d --split >_<N -cc {} ./<route>.wxml -gn $gwx
```

- The path **must** be `./`-prefixed. `wcc` keys `__WXML_GLOBAL__.entrys` by the
  literal argument it receives. DevTools passes `files.map(f => './' + f)`, and
  the page-init snippet later calls `$gwx('./<route>.wxml')`.
- `--split` and `-cc {}` match the DevTools `compileWxml` call; `-gn $gwx` names
  the generated entry function.
- Observed on the probe page: 39,806 bytes of output, single entry key
  `./pages/index/index.wxml`.

Standalone ABI check (`tools/probe-gwx.js`, running only the compiled file in a
bare `vm`):

```
"./pages/index/index.wxml"   -> function
"pages/index/index.wxml"     -> undefined
"/pages/index/index.wxml"    -> undefined
```

This confirms `$gwx` returns a render function only for the exact `./`-prefixed
key it was compiled with.

### 2.2 WXSS

The real DevTools invocation:

```
wcsc.exe -db -pc 1 <route>.wxss      (page count = 1)
```

- `wcsc` writes `key=value` pairs to stdout:
  `version=...=comm=<js>=pages/index/index.wxss=<js>=./app.wxss=<js>=`
  (observed 3,896 bytes for the probe page).
- Each value is JS source escaped for embedding in a string/template literal.
  DevTools unwraps it with `eval(\`<value>\`)` (`tools.js:wrapCodeByEval`,
`pageframeCompile/index.js`).
- The platform performs the **identical string-literal unescape at compile time**
  and emits plain, inspectable JS files instead of `eval`-wrapped blobs.
  Escapes handled: `\n \r \\ \x22 \x26 \x27 \x3c \x3d \x3e \x5c`.
  A backslash followed by anything else is kept verbatim because it belongs to
  the emitted code.
- `wcsc` rejects a UTF-8 BOM (`unexpected \uFEFF at pos 1`); the BOM is stripped
  before compilation.

Emitted artifacts:

| Artifact          | Content                                                                                                                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.wxml.js`     | compiled WXML for all routes in one `$gwx` bundle (the lab's first proof used a single-route file; the repo compiler passes every page to one `wcc` call so one `$gwx` resolves every `./<route>.wxml` key) |
| `wxss.comm.js`    | shared WXSS runtime (`setCssToHead`, per compile)                                                                                                                                                           |
| `<route>.wxss.js` | `__wxAppCode__["<route>.wxss"] = <setCssToHead(..) result>`                                                                                                                                                 |
| `app.wxss.js`     | `app.wxss` rewritor expression (audit copy)                                                                                                                                                                 |

The page value is a `setCssToHead(...)` expression whose **return value** is the
rewritor function the page-init snippet calls. Verified:
`isFunctionExpr: true`, and calling it installs a `<style>` with the compiled CSS.

---

## 3. Service runtime (verified)

### 3.1 Boot

The official `WAService.js` runs unmodified inside a Node `vm` realm with a DOM
stub. With `__wxConfig.clientDebug: true`, `wmpfDirectInvokeJs: true` and
renderer `"webview"`, the observed lifecycle is:

```
App: onLaunch have been invoked      APP_ONLAUNCH
App: onShow have been invoked        APP_ONSHOW
Register: pages/index/index          APPSERVICE_OK
pages/index/index: onLoad            PAGE_ONLOAD
pages/index/index: onShow            PAGE_ONSHOW
```

### 3.2 Transport

The real transport contracts are used, not a re-invention:

- Service side: `WeixinJSCore.invokeHandler` / `publishHandler`.
- View side: `WeixinJSBridge` with `invoke` / `publish` / `subscribe` / `on`.

Handshake finding (**root cause of a silent stall**): service publishes are
queued until the native host delivers

```
custom_event_jsbridge:SYNC  { id: 1, enableNTrans: false }
```

The first webview id must be ≥ 1 (`id: 0` throws `e.forEach is not a function`).
After the SYNC the service publishes, in order:

```
custom_event_jsbridge:ACK
custom_event_pingWebView
custom_event_onAppRoute
custom_event_vdSync
custom_event_vdSyncBatch      (ids [1])
```

Page delivery event:

```
onAppRoute { path, webviewId, viewId, query, openType:"appLaunch",
             renderer:"webview", page:{ window:{ navigationBarTitleText } } }
```

---

## 4. View runtime (verified)

### 4.1 Page-init injection

The official DevTools page-init sequence is reproduced exactly, in this order:

1. `__wxAppCode__['<route>.wxss']()` — install the compiled stylesheet.
2. `__wxAppCode__['<route>.wxml'] = $gwx('./<route>.wxml')` — resolve render fn.
3. `generateFuncReady` — unblocks the base library.

**Root cause of the blank page:** the view never renders unless the page-init
snippet fires `generateFuncReady`. Without it the base library holds every
`appDataChange` in `setDataQueue` and never calls `startInitRender`, so the
queued `COMPONENT_DEF` is never flushed.

### 4.2 Rendering

With the official `WAWebview.js` (unmodified) the service's `COMPONENT_DEF` /
`vdSyncBatch` stream builds a real DOM through the base library's own component
system. Observed DOM for the probe page:

```html
<wx-view class="hi">hello-from-official-runtime</wx-view>
<wx-button role="button" aria-disabled="false">count=0</wx-button>
```

Observed computed style: `wx-view.hi` → `color: rgb(255, 0, 0)`,
`font-size: 12px`, `display: block`. `window.__DOMTree__` is a non-null object.

A screenshot of this state is stored alongside this log in the lab as
`evidence/render-proof.png`.

### 4.3 Interaction

Synthetic `touchstart`/`touchend` on `<wx-button>` produce a view publish:

```
vdSync [11, "<nodeId>", "tap", { type:"tap", ... }]
```

**Root cause of lost events:** the service drops view events whose publish
carries empty `webviewIds`. Inside the webview `webviewIds` is always empty, so
the native shell must stamp the source webview id. After stamping
`[window.__webviewId__]`:

- the service resolves the node id and invokes the bound handler
  (`nodeFound: true`, `handler: "tap"`), and
- `setData` flows back as `custom_event_vdSync`, patching the DOM.

Result: button text `count=0` → `count=1`.

### 4.4 Hooks are not load-bearing

An instrumented copy of `WAWebview.js` (log hooks only) and the untouched
`WAWebview.js` produce **identical** DOM, computed style and tap behaviour, with
no instrumentation globals present. The official runtime therefore needs no
patches to render and interact; the lab hooks were diagnostic only and have been
removed from the shipped view path.

---

## 5. Evidence index

The lab lives outside the repository at
`%TEMP%\opencode\qchat-miniapp-lab` (on this machine:
`C:\Users\QuyetGuic\AppData\Local\Temp\opencode\qchat-miniapp-lab`). It is kept
separate on purpose: feasibility was proven there before any repo integration.

| Evidence                     | Meaning                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `evidence/render-proof.json` | Toolchain versions, args, service publishes, DOM, computed style, tap result |
| `evidence/render-proof.png`  | Screenshot: red 12px text and `count=1` after the tap                        |
| `tools/compile.js`           | Real `wcc`/`wcsc` drive + WXSS unescaper (basis of the repo compiler)        |
| `tools/service-runtime.js`   | Official `WAService.js` host (`deliver`, `deliverViewPublish`, `onPublish`)  |
| `tools/bridge-server.js`     | Relay implementing the native publish contracts + `LAB_TRACE` probe          |
| `view/bridged.html`          | View shell: webview-id stamping + page-init injection                        |
| `tools/probe-gwx.js`         | Standalone `$gwx` ABI check                                                  |
| `tools/probe-tap.js`         | Deterministic service-side op-stream + tap probe                             |

---

## 6. Known host gaps (Slice 1 snapshot)

These were the observed failures after Vertical Slice 1, recorded so they were
not mistaken for working. The native API result shape and in-memory storage were
resolved in Slice 2 (§8); the remaining items are still open.

- **API result shape.** `hostBridge.invoke` answered every API with
  `{ errMsg }`. Base Library APIs that destructure `{ data }` from the native
  result throw
  `MiniProgramError: Cannot destructure property 'data' of 'r' as it is undefined`
  (`WAService.js:1:1153924`). **Resolved in §8.3** with API-shaped payloads.
- **Native capabilities.** No real network, storage or media implementations are
  wired yet; Slice 2 adds an in-memory storage implementation and the
  `getNetworkType` probe, but no real network or media (§8.8).
- **Wire compression.** `enableNTrans` is set to `false` to keep the lab stream
  inspectable. Enabling NTrans needs the matching native codec.

---

## 7. Repo integration so far

- `docs/miniapp-v2/` — this documentation set.
- `packages/miniapp-wechat-runtime` — the new tier that wraps the real
  toolchain and runtimes behind typed hosts. It is a **new package**, deliberately
  separate from the existing independent V8.7 runtime packages, so the official
  path never inherits assumptions from the re-implementation.

### 7.1 Package modules

| Module                      | Responsibility                                                                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/toolchain.ts`          | Locate the installed `wcc.exe`/`wcsc.exe` and an extracted Base Library; returns `null` so tests skip cleanly.                                  |
| `src/compiler.ts`           | `compileApp()` drives the real binaries, strips BOMs, parses `wcsc` `key=value` output and unescapes it into inspectable JS.                    |
| `src/service-host.ts`       | `createServiceHost()` boots the official `WAService.js` in a `vm` realm and exposes `deliver` / `deliverViewPublish` / `onPublish` / `dispose`. |
| `src/view-host-protocol.ts` | `createViewShellConfig()`, `buildPageInitScript()`, `stampViewPublish()` — the bootstrap contract a view shell must satisfy.                    |

### 7.2 Repo test evidence

Run with the local toolchain and an extracted Base Library
(`QCHAT_WECHAT_BASE_LIBRARY`), the package suite passes:

```
unescapes the JS string-literal escapes wcsc emits
keeps a backslash that is not part of an escape
parses wcsc key=value stdout
compiles WXML/WXSS with the installed toolchain
strips a UTF-8 BOM that wcsc rejects
compiles multiple pages in one wcc/wcsc pass
official service boots and drives the page through COMPONENT_DEF/vdSync
service host rejects a missing app.json
view shell config carries the renderer and webview identity
view shell rejects webview id 0
page-init script applies wxss, resolves $gwx and fires generateFuncReady
page-init script can skip the stylesheet step
view publishes are stamped with the source webview id
explicit webview ids win over the shell id
```

The service test asserts the real lifecycle (`BASE_OK`, `PAGE_ONLOAD`,
`PAGE_ONSHOW`) and a `vdSyncBatch` containing op `21` whose component `is`
equals the entry route. When the toolchain or Base Library is absent the tests
skip instead of failing.

---

## 8. Vertical Slice 2 — bundle, dispatcher, multi-page / components / WXS

Slice 1 proved one page could compile, boot and render. Slice 2 turns that into
something an IDE and a server can share: a compiled **bundle**, a native
**dispatcher** with WeChat-shaped payloads, and real multi-page / custom
component / WXS execution driven by the official runtime.

Every claim below was produced by the package test suite (19 tests) against the
installed `wcc.exe` / `wcsc.exe` and the unmodified Base Library **2.25.3**
(`WAVersion.json`: `version: "2.25.3"`, `updateTime: "2022.8.17 12:46:00"`).

### 8.1 Bundle packager (`src/bundle.ts`)

`packageBundle()` compiles the project with the real binaries and writes a
directory a server can evaluate without the source tree:

| File               | Content                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| `manifest.json`    | Format id/version, entry page, pages, components, WXS, Base Library + toolchain digests.         |
| `app-config.json`  | `entryPagePath`, pages, components, app-level `usingComponents`, `window`, subpackages, BL version. |
| `app-service.js`   | The official app-service source (§8.2): globals, `$gwx`, all user modules, app.js, per-route require. |
| `app.wxml.js`      | One compiled WXML bundle (`$gwx`) holding every page and component.                              |
| `wxss.comm.js`     | Shared WXSS runtime (`setCssToHead`, …).                                                         |
| `<file>.wxss.js`   | Per-page/component compiled stylesheet, assigned to `__wxAppCode__["<file>.wxss"]`.              |

`manifest.json` records SHA-256 + byte length for `WAService.js`,
`WAWebview.js`, `wcc.exe`, `wcsc.exe` and every emitted artifact, so a server can
detect a Base Library or toolchain mismatch instead of running a different
runtime than the IDE. `readBundleManifest()` validates the format id/version.

Default output is `<appRoot>/.qchat-bundle`; that directory is excluded from the
module scan so re-packaging never folds generated JS back into the bundle.

### 8.2 App-service boot (`src/app-service.ts`)

The boot source follows the installed DevTools contract (read from
`getappservice.js` / `getwxappcode.js`):

1. initialise `__wxAppData`, `__wxRoute`, `__wxRouteBegin`, `__wxAppCode__`,
   `__WXML_GLOBAL__`, `__wxAppCurrentFile__`, `Component`/`Behavior`/`definePlugin`
   placeholders;
2. evaluate the compiled WXML bundle (defines `$gwx`);
3. `define()` **every** user `.js` module;
4. `require("app.js")`;
5. for every page **and** component: assign its JSON and `$gwx` render entry,
   then set `__wxRoute` / `__wxRouteBegin` / `__wxAppCurrentFile__` and
   `require` its `.js`.

**Root cause of the multi-page failure:** without step 5's per-route `require`,
only the first page's `Page()` ever runs. The second page compiles and registers
its WXML but its user methods do not exist, so a `navigateBack` handler on page 2
is silently missing. Replicating the DevTools per-route require fixed it; the
navigation test calls `getCurrentPages()[1].back()` and observes the real
`SECOND_ONUNLOAD` → `FIRST_ONSHOW` lifecycle.

### 8.3 Native invoke dispatcher (`src/service-host.ts`)

`invokeHandler` now returns WeChat-shaped result objects instead of `{errMsg}`.
The shapes were read from `WAService.js` (e.g. `getSystemInfo` needs
`model`/`platform`/`system`/`safeArea`; storage needs `{data, dataType}`;
`operateWXData` needs `data.err_no`/`data.data`; `getAppConfig` needs a JSON
string in `data`). Diary of what is answered:

| API family                    | Result shape                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------- |
| `getSystemInfo[Sync/Async]`   | `{errMsg, model, platform, SDKVersion, screen/window sizes, safeArea, …}`    |
| `getNetworkType`              | `{errMsg, networkType, data:{networkType}}`                                  |
| `getABTestConfig`             | `{errMsg, testConfig, data:{testConfig}}`                                    |
| `set/get/remove/clearStorage` | `{errMsg}` / `{errMsg, data, dataType}` / `{errMsg, keys, currentSize, limitSize}` |
| `getAppConfig`                | `{errMsg, data:"[]"}` (the library `JSON.parse`s `data`)                      |
| `operateWXData`               | `{errMsg, data:{data:"{}", err_no:0}}`                                        |
| `statSync` / `accessSync`     | `{errMsg, stats:{…}}` / `{errMsg}`                                            |
| `getPermissionBytes`          | `{errMsg, data:[]}`                                                           |

The base library's own `v(returnValue, callbackId)` resolves the user callbacks
from these returns, so no manual `invokeCallbackHandler` is needed. Storage is an
in-memory `Map` with a `dataType` tag; the sync wrappers (`wx.setStorageSync`,
`wx.getStorageSync`, `wx.getStorageInfoSync`, `wx.getSystemInfoSync`) all round-trip
through it in the dispatcher test. `wx.getStorageSync` of a missing key returns
`""`, matching WeChat, because the library maps the `data not found` result.

Every call is recorded in `host.bridgeCalls` with the exact value returned to the
library, which is what the tests assert on.

### 8.4 Navigation and the host page stack

The host owns the page stack and auto-delivers the route events the native layer
would, so app code never talks to the stack directly:

- `navigateTo({url})` — parses `?query`, allocates a new `webviewId`, pushes,
  returns `{errMsg:"navigateTo:ok"}`, then schedules
  `onAppRoute` + `onAppRouteDone` (`openType:"navigateTo"`).
- `navigateBack({delta})` — refuses at the first page with
  `navigateBack:fail cannot navigate back at first page.`; otherwise truncates
  and re-delivers the target route with `openType:"navigateBack"`.
- `redirectTo` / `reLaunch` / `switchTab` — replace the stack and re-deliver.

`onAppRouteDone` is what clears the library's `navigatorLock`, so the next
navigation is accepted. Observed bridge args match WeChat:
`{url:"pages/second/second.html?x=1", singlePageData:{}}` and
`{delta:1, singlePageData:{}}`.

### 8.5 Custom components (`usingComponents`)

`scanProject()` follows `usingComponents` from `app.json` and every page/component
JSON transitively, exactly like `getCustomComponentsConfig`. Components are
compiled in the same `wcc`/`wcsc` pass as pages:

- WXML: component files are passed to `wcc` alongside pages; the `-cc` config is
  built as `<count><sep>./<file>.wxml<sep><tagCount><sep><tags…>`, the format the
  installed DevTools use.
- WXSS: `wcsc -pc N` uses `N` = number of page **and** component stylesheets.
  Getting `N` wrong silently drops component CSS, so the count is derived from the
  same discovered file list.
- Boot: each component's JSON/WXML are assigned and its `.js` required (§8.2).

The component test asserts the `-cc` string, that the component stylesheet is
emitted with its CSS, that `$gwx('./components/my-comp/my-comp.wxml')` returns a
render function producing `<wx-my-comp n=7>`, that the component JSON is
registered as `component:true`, and that its definition appears in the
`vdSyncBatch` as op-`21` `is:"wx-my-comp"`.

### 8.6 WXS

WXS modules are discovered from `<wxs src="…">` attributes and from transitive
`require("./x.wxs")`. They are compiled by passing `-ds` to `wcc` and the WXS
paths alongside the WXML paths. The WXS test asserts `-ds` is present, the entry
is `./utils.wxs`, and the compiled template evaluates `u.add(1,2) → 3` and
`u.greet("wxs") → "hi wxs"` at render time in a bare `vm`.

### 8.7 Repo test evidence (19 tests)

`pnpm --filter @qchat/miniapp-wechat-runtime test` with the local toolchain and
Base Library:

```
unescapes the JS string-literal escapes wcsc emits
keeps a backslash that is not part of an escape
parses wcsc key=value stdout
compiles WXML/WXSS with the installed toolchain
strips a UTF-8 BOM that wcsc rejects
compiles multiple pages in one wcc/wcsc pass
official service boots and drives the page through COMPONENT_DEF/vdSync
service host rejects a missing app.json
view shell config carries the renderer and webview identity
view shell rejects webview id 0
page-init script applies wxss, resolves $gwx and fires generateFuncReady
page-init script can skip the stylesheet step
view publishes are stamped with the source webview id
explicit webview ids win over the shell id
navigateTo/navigateBack drives the real multi-page stack
compiles a custom component and registers it in the app-service
compiles WXS with -ds and evaluates it from the WXML template
native invoke dispatcher returns WeChat-shaped payloads and storage
packages a runnable bundle with a Base Library manifest
```

### 8.8 Remaining gaps after Slice 2

- **Real network / media / file natives.** Storage, system/network probes and
  navigation are wired; `request`/`downloadFile`/media/socket are still answered
  generically and are not claimed to work.
- **View-side component instantiation.** The service emits the component
  definition; the shipped view shell has not yet been extended to instantiate a
  nested component's DOM in a browser. The component is proven at compile +
  service level here, not in a rendered Chromium view.
- **Subpackages.** `readAppRoutes()` understands `subPackages`, but
  `wcc --subpackage`/`-ll` split mode is not exercised.
- **NTrans.** Still `enableNTrans:false`; needs the native codec.
- **Device hosts.** Still Node `vm` + Chromium, not Android/iOS.

---

## 9. Slice 3 — vendored Base Library and the Android host

Slice 3 moves the 2.25.3 artifacts into the repository and adds the Kotlin host
that boots them on Android. The existing QuickJS/WebView tier is untouched: the
new host is selected only when a bundle's `manifest.json` declares
`format: "qchat-miniapp-bundle"`.

### 9.1 Vendored runtime artifacts (unmodified)

Source: the Base Library extracted from the installed DevTools
(`js\vendor\2.25.3.wxvpkg`). The three files were copied byte-for-byte into:

```
packages/miniapp-wechat-runtime/runtime/2.25.3/
  WAService.js
  WAWebview.js
  WAVersion.json
  runtime-manifest.json
```

| File             | Bytes     | SHA-256                                                            |
| ---------------- | --------- | ------------------------------------------------------------------ |
| `WAService.js`   | 3,154,103 | `b9c07069004b5556663beea304383e1d257177ef7a8a60b7d92d4200b4add600` |
| `WAWebview.js`   | 2,407,284 | `0d6b77eb94e4c5e955eec8fa7dcb15d773b786d24ef1a3016a99359086b0f3eb` |
| `WAVersion.json` | 1,561     | `f79ffaf26eac084ba760cbf55b164e2a3931b25e72ad75b9227f9de97a0cbb77` |

`WAVersion.json` reports `version: "2.25.3"` and
`updateTime: "2022.8.17 12:46:00"`. `runtime-manifest.json` records the same
bytes and digests, plus `format: "qchat-wechat-runtime"`, so the files can be
verified after a checkout, not just trusted.

**ADR 005 note.** ADR 005 pins **3.18.1** as the *behaviour reference* for the
independent runtime; it is not the artifact that ships. The official tier boots
the only Base Library `.wxvpkg` that is actually installed here, **2.25.3**.
Changing the vendored artifact is a new ADR because it changes what is executed,
not merely what is compared against.

### 9.2 Resolution and checksum verification

`src/toolchain.ts` now exports:

- `repoRuntimeDir(version?)` and `PINNED_BASE_LIBRARY_VERSION` (`"2.25.3"`);
- `readRuntimeManifest(dir)` / `parseRuntimeManifest(value)`;
- `sha256File(file)`;
- `verifyRuntimeManifest(dir, manifest?)`, which checks presence, byte size and
  SHA-256 for every manifest entry and returns a typed result instead of a
  boolean;
- `resolveBaseLibrary(explicitDir?)`, whose order is **explicit → 
  `QCHAT_WECHAT_BASE_LIBRARY` → repo `runtime/2.25.3` → legacy
  `vendor/wechat-base`**. Only the repo runtime is checksum-verified; a mismatch
  throws instead of silently booting different bytes.

`findBaseLibrary()` delegates to `resolveBaseLibrary()`, so existing callers did
not change.

### 9.3 Repo test evidence (23 tests, no environment variable)

Run from the repository root with `QCHAT_WECHAT_BASE_LIBRARY` **unset**:

```powershell
Remove-Item Env:QCHAT_WECHAT_BASE_LIBRARY -ErrorAction SilentlyContinue
pnpm --filter @qchat/miniapp-wechat-runtime typecheck
pnpm --filter @qchat/miniapp-wechat-runtime test
```

`tsc -p tsconfig.json --noEmit` completed with no output (clean). The test run
reported:

```
tests 23
pass 23
fail 0
skipped 0
duration_ms 3502.4147
```

The four new tests are:

```
repo-packaged Base Library 2.25.3 declares every artifact
verifyRuntimeManifest accepts the vendored runtime
verifyRuntimeManifest rejects a size mismatch
resolveBaseLibrary finds the repo runtime without an env override
```

The other 19 tests are the Slice 1–2 suite; they now resolve the repo runtime
automatically instead of skipping without the env override.

### 9.4 Android host architecture

The module is a plain Android library at
`packages/miniapp-wechat-runtime/android/`, namespace
`com.qchat.miniapp.wechat`. It is included from
`apps/mobile/android/settings.gradle.kts` and depended on by `:app`.

| File                        | Role                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WechatRuntimeHost.kt`      | Public entry point; runtime-type probe (`detects`), verifies assets and bundle, owns the bridge.                                                    |
| `WechatServiceHost.kt`      | Headless `WebView`; loads `WAService.js` + `app-service.js`; supplies `__wxConfig` and a `WeixinJSCore` wrapper over `@JavascriptInterface`.       |
| `WechatViewHost.kt`         | Visible `WebView` per page; supplies `useGlobalJSBridge`, `WeixinJSBridge`, `__webviewId__`, `__wxAppCode__`, WXML/WXSS order and the page-init snippet. |
| `WechatRuntimeBridge.kt`    | Handshake, service↔view relay, id stamping, native dispatcher (`getABTestConfig`, `getSystemInfo`, `getNetworkType`, storage) and the page stack.  |
| `WechatStorage.kt`          | Per-app `SharedPreferences` storage with `{data, dataType}` values and `getStorageInfo` sizing.                                                    |
| `WechatBundle.kt`           | Reads `qchat-miniapp-bundle` manifests, validates routes, builds `__wxConfig`; `detects()` distinguishes it from `qchat-view-bundle`.              |
| `WechatRuntimeAssets.kt`    | Serves the runtime and installed bundle from `https://appassets.androidplatform.net/...` through `WebViewAssetLoader`; no `file://`.               |
| `WechatRuntimeManifest.kt`  | SHA-256/size verification of the packaged runtime before boot.                                                                                     |
| `WechatJson.kt`             | JSON encode/decode at the `@JavascriptInterface` boundary; `webviewIds` normalisation.                                                             |

The handshake and routing mirror the verified lab contracts:

- Service: native delivers `custom_event_jsbridge:SYNC
  {id:1, enableNTrans:false}`; the service answers with
  `custom_event_jsbridge:ACK`.
- View: `WAWebview.js` publishes `jsbridge:SYNC`; the host answers
  `jsbridge:ACK {enableNTrans:false}`; inbound events are buffered until then.
- View→service publishes are prefixed with `custom_event_` when the base library
  did not already do so, and are stamped with the source `webviewId`.
- `navigateTo` / `navigateBack` / `redirectTo` / `reLaunch` / `switchTab` are
  host-owned: the host pushes or pops the stack, creates/disposes page WebViews,
  then delivers `onAppRoute` and `onAppRouteDone`. `navigateBack` at the first
  page returns `navigateBack:fail cannot navigate back at first page.`

`@JavascriptInterface` is used on purpose in this tier. ADR 011 forbids it for
the existing view host because that host parses untrusted package content with
the shipped WebView; here it is the mechanism the official runtime expects
(`WeixinJSCore`, `WeixinJSBridge`). The interface exposes only the four
handlers, never a file or reflection surface.

### 9.5 Gradle asset packaging

`android/build.gradle.kts` registers a `Sync` task:

```
runtime/2.25.3/WAService.js
runtime/2.25.3/WAWebview.js
runtime/2.25.3/WAVersion.json
runtime/2.25.3/runtime-manifest.json
        ↓  syncWechatRuntimeAssets
build/generated/wechatRuntimeAssets/qchat-wechat-runtime/2.25.3/...
        ↓  Android assets
assets/qchat-wechat-runtime/2.25.3/...
```

Only those four files are copied. `wcc.exe` and `wcsc.exe` remain desktop build
tools and are never packaged. `preBuild` depends on the sync task, and the task
fails with a clear message if a file is missing.

### 9.6 Android build evidence — BLOCKED, not claimed

The Kotlin module has **not been compiled** in this environment. The evidence is:

```
flutter doctor
  [X] Android toolchain - develop for Android devices
      X Unable to locate Android SDK.

$env:ANDROID_HOME      -> (empty)
$env:ANDROID_SDK_ROOT  -> (empty)

apps/mobile/android/gradlew              -> missing
apps/mobile/android/gradlew.bat          -> missing
apps/mobile/android/gradle/wrapper/gradle-wrapper.jar -> missing
apps/mobile/android/local.properties     -> missing
```

Java 25 and Flutter 3.47.6 are installed; the Android SDK, NDK, wrapper JAR and
device are not. `./gradlew assembleDebug` (or any module compile task) could not
be run, so no claim is made that the module compiles or that assets merge. The
JVM tests under `android/src/test/` are written but likewise unrun. This section
will be replaced with real command output once an SDK and device are available.

### 9.7 Remaining gaps after Slice 3

- **Flutter wiring.** `WechatRuntimeHost` is not a `PlatformView` yet; the
  launcher still opens the existing runtime. Selecting the runtime type from
  `manifest.json` and hosting the view container is the next slice.
- **Device verification.** No Android build, no asset-merge check, no device run.
- **Real native APIs.** Network/media/file/socket remain out of scope; only the
  probes the framework needs are answered.
- **Custom-component page JSON.** The view registers
  `__wxAppCode__["<route>.json"]` with empty `usingComponents`; nested component
  JSON is not yet packaged per page.
- **NTrans.** Still disabled (`enableNTrans:false`).
