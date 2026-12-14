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
- `repoSearchRoots()`, the ancestor scan that lets a bundled sidecar find the
  monorepo checkout during `tauri dev`;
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

`repoRuntimeDir()` looks for `runtime/<version>` next to the module, then
`wechat-runtime/<version>` in the same folder, then
`packages/miniapp-wechat-runtime/runtime/<version>` in every ancestor and in
`QCHAT_REPO_ROOT`. `prepare-sidecar.mjs` copies the pinned folder into
`src-tauri/resources/wechat-runtime`, and `tauri.conf.json` ships it as a
resource, so a packaged Studio no longer fails with
`WECHAT_BASE_LIBRARY_MISSING` when the repo checkout is absent.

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

## 10. Slice 4 - iOS Swift host for the official runtime

Slice 4 adds the iOS half of the official-runtime tier. It mirrors the Android
Kotlin host contract-for-contract, but it is a **separate module** from the
existing independent iOS Mini App runtime (`packages/qchat_miniapp_webview`),
which is untouched.

**Status: written, not compiled and not run.** This machine is Windows 10.0.26100
with no macOS, Xcode or Swift toolchain; see 10.6.

### 10.1 Module layout

```
packages/miniapp-wechat-runtime/ios/
  Package.swift                            Swift package, iOS 15
  qchat_miniapp_wechat_runtime.podspec     CocoaPods manifest (secondary)
  Sources/qchat_miniapp_wechat_runtime/
    WechatJson.swift                       JSON encode/decode, webviewIds normalisation
    WechatRuntimeManifest.swift            runtime-manifest.json + SHA-256/size verification
    WechatRuntimeAssets.swift              packaged-runtime lookup, qchat-wechat:// URLs, path allowlist
    WechatRuntimeSchemeHandler.swift       WKURLSchemeHandler for host/runtime/bundle hosts
    WechatBundle.swift                     qchat-miniapp-bundle reader + __wxConfig
    WechatStorage.swift                    per-app wx.setStorage* (namespaced UserDefaults)
    WechatServiceHost.swift                JSContext + WeixinJSCore + native timers
    WechatViewHost.swift                   WKWebView + WeixinJSBridge + page-init
    WechatNativeDispatcher.swift           native API dispatcher
    WechatRuntimeBridge.swift              SYNC/ACK, publish relay, page stack
    WechatRuntimeHost.swift                public entry point + runtime-type probe
    Resources/WechatRuntime/2.25.3/        byte-identical copies of runtime/2.25.3
  Tests/qchat_miniapp_wechat_runtimeTests/
    WechatRuntimeTests.swift               XCTest (written, not run)
```

`Package.swift` is at `ios/` (not `ios/<plugin>/`) because the package is not a
Flutter plugin yet; the app links it as a local Swift package.

### 10.2 Runtime resources and parity test

SwiftPM only bundles resources that live inside the target directory, and the
canonical 2.25.3 runtime lives at `packages/miniapp-wechat-runtime/runtime/2.25.3`.
The iOS target therefore carries a copy:

```
packages/miniapp-wechat-runtime/scripts/sync-ios-runtime.mjs
  runtime/2.25.3/{WAService.js,WAWebview.js,WAVersion.json,runtime-manifest.json}
        -> ios/Sources/qchat_miniapp_wechat_runtime/Resources/WechatRuntime/2.25.3/...
```

- The script copies bytes with `copyFileSync`; it never recompresses or rewrites.
- `.gitattributes` pins both trees with `-text`, so a fresh checkout cannot
  line-ending-convert the artifacts (same rule as Slice 3).
- `test/ios-runtime.test.ts` hashes every packaged file and compares it to
  `runtime/2.25.3`; it fails if the copy is stale.
- `wcc.exe` / `wcsc.exe` are never copied. A test asserts their absence.

The podspec points at the same copied files inside the pod directory, so a
CocoaPods consumer gets the same four resources without reaching outside the pod.

### 10.3 iOS architecture (mirrors Android)

| Android (Slice 3)            | iOS (Slice 4)                     | Contract |
| --------------------------- | --------------------------------- | -------- |
| Headless service `WebView`   | `JSContext` on one serial queue   | `WAService.js` + `app-service.js`, `__wxConfig`, `WeixinJSCore.invokeHandler`/`publishHandler` |
| Visible page `WebView`       | `WKWebView` per `webviewId >= 1`  | `useGlobalJSBridge`, `WeixinJSBridge`, `__webviewId__`, WXML -> WXSS -> `WAWebview.js` -> page-init |
| `WebViewAssetLoader` on `https://appassets.androidplatform.net` | `WKURLSchemeHandler` on `qchat-wechat://` | Runtime, bundle and host shells never use `file://`; the bundle path is decoded once and canonicalised under the version directory |
| `@JavascriptInterface` service bridge | `JSExport` object (`qchatWechatService`) | Values cross as JSON strings; the JS wrapper parses the result back |
| `@JavascriptInterface` view bridge | `WKScriptMessageHandler` (`qchatWechatView`) | Messages are `{kind:invoke|publish|log, ...}` with JSON-string payloads |
| `Handler`/`Looper` main thread | `DispatchQueue.main` + `runOnMain` | UIKit/WebKit work stays on main |
| Java `Timer`-style bridge? (none; WebView `setTimeout`) | Native timer shims (`setTimeout`/`setInterval`/`clear*`) | JavaScriptCore has no timer host, so `WechatServiceHost` owns them |

Everything else is a direct translation of the Android contracts:

- Service handshake: native sends `custom_event_jsbridge:SYNC
  {id:1, enableNTrans:false}`; the service answers `custom_event_jsbridge:ACK`;
  the bridge then opens the entry page.
- View handshake: `WAWebview.js` publishes `jsbridge:SYNC`; the host delays the
  `jsbridge:ACK {enableNTrans:false}` by 10 ms, and inbound events are buffered
  in the page until the ACK.
- View -> service publishes are prefixed with `custom_event_` when needed and
  stamped with the source `webviewId`; empty id lists default to the source id.
- Service -> view publishes are routed to the payload ids, or to every open view
  when the ids are empty.
- `navigateTo` / `navigateBack` / `redirectTo` / `reLaunch` / `switchTab` are
  host-owned. The bridge pushes/pops its own stack, creates/disposes page views,
  and delivers `onAppRoute` + `onAppRouteDone`. At the first page, `navigateBack`
  returns WeChat's exact `navigateBack:fail cannot navigate back at first page.`
- The dispatcher answers the same probes as Android: `getSystemInfo*`,
  `getNetworkType` (`"wifi"`), `getABTestConfig` (`testConfig:"0"`),
  storage (`{data,dataType}`, `getStorageInfo` sizing), `getAppConfig`,
  `operateWXData`, `stat`, `access`, `getPermissionBytes` and navigation.

The `WeixinJSCore` and `WeixinJSBridge` wrappers are the same adapters (A-01,
A-02, A-07, A-08, A-13, A-14) expressed for JavaScriptCore/WebKit.

### 10.4 What is different, and why it is not claimed

`WAService.js` normally runs inside a WebView, so JavaScriptCore has to supply
the globals the base library assumes: `window`, `self`, `global`, `document`,
`navigator`, `location`, `screen`, `localStorage`, `console`, `performance`,
`btoa`/`atob`, `XMLHttpRequest`/`WebSocket` stubs and timers. The shim is
deliberately small and is **not proven** to satisfy the real 2.25.3 base library;
that is exactly what a macOS build and a device run must decide. No claim is
made here that a Mini Program renders on iOS yet.

Likewise, `WKURLSchemeHandler`, `WKScriptMessageHandler` and `JSContext` are
source-only in this slice. The XCTest file covers the pure contracts (bundle
runtime-type probe, manifest verification, webview-id normalisation, path
allowlist); it does not boot either base library.

### 10.5 App wiring

`apps/mobile/ios` is an **SPM-only** Flutter project: there is no `Podfile`, and
`Runner.xcodeproj` references
`Flutter/ephemeral/Packages/FlutterGeneratedPluginSwiftPackage`. Creating a
Podfile purely to add this module would switch the app to CocoaPods, so the
module is linked as a local Swift package instead:

```
XCLocalSwiftPackageReference
  relativePath = ../../../packages/miniapp-wechat-runtime/ios
product      = qchat-miniapp-wechat-runtime
target       = Runner
```

That is three pbxproj additions: the local package reference in
`packageReferences`, a product dependency in the Runner target, and one
`PBXBuildFile` in the Runner frameworks phase. The project still builds only
through the generated Flutter SPM package; no Flutter UI code calls
`WechatRuntimeHost` yet, so the live launcher keeps opening the existing
independent runtime.

The podspec remains available for CocoaPods consumers. It is not used by this
app and has not been linted (`pod` is not installed).

### 10.6 iOS build evidence - BLOCKED, not claimed

```
OS: Microsoft Windows NT 10.0.26100.0

Get-Command swift      -> (not found)
Get-Command swiftc     -> (not found)
Get-Command xcodebuild -> (not found)
Get-Command xcrun      -> (not found)
Get-Command pod        -> (not found)
```

No macOS host, Xcode, `swift build`, `swift test`, `xcodebuild` or `pod lib
lint` exists here, so the Swift sources were **not compiled**, the XCTest suite
was **not run**, and the Xcode project was **not built**. The only executable
evidence in this slice is the Node parity test and the TypeScript suite:

```
pnpm --filter @qchat/miniapp-wechat-runtime typecheck
  (no output, clean)

pnpm --filter @qchat/miniapp-wechat-runtime test
  tests 27
  pass 27
  fail 0
  skipped 0
```

Four of the 27 are new: the iOS resource parity test, the "exactly the runtime
and no compiler binary" test, the Swift-package/podspec wiring test, and the sync
script test. Structural checks on the Swift sources were limited to delimiter
balance (a lexer that ignores comments and strings); that is not a substitute for
a compiler.

The pbxproj edit was loaded back with the `pbxproj` Python library and its
object graph inspected (two `XCLocalSwiftPackageReference` entries, two product
dependencies, and both products in the Runner frameworks phase); the project has
not been opened by Xcode.

### 10.7 Remaining gaps after Slice 4

- **macOS build.** No Swift compile, no XCTest, no Xcode project build, no
  `pod lib lint`.
- **Device run.** Neither base library has been booted on iOS. The JavaScriptCore
  DOM/timer shim is unproven against real `WAService.js`, and the `WKWebView`
  page shell is unproven against real `WAWebview.js`.
- **Flutter wiring.** `WechatRuntimeHost` is not a platform view; the launcher
  still opens the existing runtime, and the runtime-type probe `detects` is not
  called from Dart.
- **Navigation title / lifecycle.** The Swift host reports `onNavigation` but the
  Flutter shell does not display it yet.
- **Real native APIs.** Same scope as Android: only the probes the framework
  needs; no network/media/file/socket natives, no NTrans.

## 11. Slice 5 - GitHub Actions CI for both native hosts

Slice 5 adds two workflows that build and test the official-runtime tier on
GitHub-hosted runners. The vendored Base Library, the Android Kotlin host, the
iOS Swift host and the existing independent runtime are unchanged.

**Status: written, not run.** These workflows have never executed on GitHub
Actions, so they are not evidence that the Kotlin or Swift host builds, that the
APK contains the runtime, or that the simulator app links the Swift package. The
compatibility matrix keeps both CI rows `WRITTEN_NOT_RUN` until a real run URL
exists.

### 11.1 Files

| File                                                   | Runner  | What it does                                                              |
| ------------------------------------------------------ | ------- | ------------------------------------------------------------------------- |
| `.github/workflows/miniapp-wechat-android.yml`         | Linux   | TypeScript checks/tests, Kotlin unit tests, release APK + APK asset checks |
| `.github/workflows/miniapp-wechat-ios.yml`             | macOS   | Swift package build + XCTest, podspec lint, unsigned release app + bundle checks |

Triggers (both workflows): `workflow_dispatch`, `push` to `main` or `feat/**`,
and `pull_request`, when the changed paths match the workflow itself or the code
it builds:

- Android: `packages/miniapp-wechat-runtime/**`, `apps/mobile/android/**`,
  `apps/mobile/pubspec.yaml`, `apps/mobile/pubspec.lock`, `package.json`,
  `pnpm-lock.yaml`, `pnpm-workspace.yaml`.
- iOS: `packages/miniapp-wechat-runtime/**`, `apps/mobile/ios/**`,
  `apps/mobile/pubspec.yaml`, `apps/mobile/pubspec.lock`, `package.json`,
  `pnpm-lock.yaml`.

Both use `permissions: contents: read` and a `concurrency` group keyed by
`github.ref`, matching `flutter.yml` and `server.yml`. Release branches
(`release/v1.0.6` included) are verified with `workflow_dispatch`; the push
filter deliberately excludes them so that pushing these workflow files does not
start a run whose result this log cannot cite.

### 11.2 Android workflow

Two jobs on `ubuntu-latest`:

1. `node` - pnpm 10.11.0 and Node 24 (same versions as `server.yml`), then
   `pnpm install --frozen-lockfile`,
   `pnpm --filter @qchat/miniapp-wechat-runtime typecheck` and
   `pnpm --filter @qchat/miniapp-wechat-runtime test`.
   On Linux, `findToolchain()` finds no DevTools `wcc.exe`/`wcsc.exe`, so the
   compile-dependent tests register as skipped (`test(..., { skip }, ...)`),
   not as failures. The rest still run: `runtime/2.25.3` bytes and SHA-256,
   repo runtime resolution, the iOS resource parity test and the view-host
   protocol contract.
2. `android` - JDK 17 (temurin), `android-actions/setup-android` with
   `platform-tools platforms;android-36 build-tools;36.0.0 ndk;28.2.13676358
   cmake;3.22.1` (matching Flutter 3.47.7's `compileSdkVersion`/`ndkVersion`),
   Flutter 3.47.7, and Gradle caching.

   The package list must stay on **one line**: `setup-android` splits its
   `packages` input on spaces and calls `sdkmanager` once per entry, so a YAML
   block scalar hands the whole list over as a single invalid package id and the
   step fails in seconds (this happened on run 47618223692; see 11.6).

   Steps, in order:

   - `flutter pub get --enforce-lockfile`.
   - `flutter build apk --release` with the same `API_URL`/`REALTIME_URL`
     `--dart-define` defaults as `flutter.yml`. Release rather than debug, so the
     job exercises R8, the AOT snapshot and the release variant of every module;
     the app's release `signingConfig` is the debug key (see
     `apps/mobile/android/app/build.gradle.kts`), so no keystore is needed.
   - A Python check of `build/app/outputs/flutter-apk/app-release.apk`: the four
     files (`WAService.js`, `WAWebview.js`, `WAVersion.json`,
     `runtime-manifest.json`) must exist at
     `assets/qchat-wechat-runtime/2.25.3/`, each byte-identical (SHA-256) to
     `packages/miniapp-wechat-runtime/runtime/2.25.3/`, and no entry may be
     named `wcc.exe` or `wcsc.exe` (case-insensitive).
   - `./gradlew :miniapp_wechat_runtime:testDebugUnitTest
     :miniapp_wechat_runtime:assembleRelease --no-daemon --stacktrace`.
   - Upload the APK and the Gradle test reports (both `if: always()`).

   The APK build deliberately runs first. `apps/mobile/android` does not track
   `gradlew`, `gradlew.bat` or `gradle/wrapper/gradle-wrapper.jar` (they are in
   its `.gitignore`), and `settings.gradle.kts` reads `flutter.sdk` from
   `local.properties`. `flutter build apk` calls
   `GradleUtils.injectGradleWrapperIfNeeded` and `updateLocalProperties`, so the
   wrapper and `local.properties` exist before the explicit `./gradlew` call.
   Running `./gradlew` first would fail on a fresh checkout.

### 11.3 iOS workflow

Two jobs on `macos-latest`, both selecting the latest stable Xcode with
`maxim-lobanov/setup-xcode@v1`:

1. `swift-package` (working directory `packages/miniapp-wechat-runtime/ios`):
   - `xcodebuild -list -json` detects the available schemes. The workflow uses
     the `qchat-miniapp-wechat-runtime` product scheme for both build and test:
     SwiftPM generates one scheme per product, and for this single-product
     package it includes the test target (the `swift test` equivalent). A
     `*Tests` scheme is only a fallback when the product scheme is absent.
   - `xcrun simctl list devices available --json` picks the first available
     iPhone simulator; the UDID is passed to `xcodebuild test` as a concrete
     destination.
   - `xcodebuild build -scheme <build> -destination 'generic/platform=iOS
     Simulator'`.
   - `xcodebuild test -scheme <test> -destination 'platform=iOS
     Simulator,id=<udid>'`.
     The package is built with `xcodebuild` rather than `swift build`/`swift
     test` because the sources import `UIKit` and `WebKit`; a plain SwiftPM build
     compiles for the macOS host, where those modules do not exist.
   - `pod lib lint qchat_miniapp_wechat_runtime.podspec --allow-warnings
     --platforms=ios`, installing CocoaPods first only if `pod` is missing.
     `pod lib lint` rather than `pod install` because the app is SwiftPM-only and
     has no `ios/Podfile`. The lint validates the spec, compiles the Swift
     sources and checks the four resource files exist. The podspec's
     `swift_version` is `5.0` (the language mode used for the CocoaPods build);
     `Package.swift` keeps `swift-tools-version: 5.9`.
   - Upload the build, test, lint logs and the scheme list (`if: always()`).

2. `ios-app` (working directory `apps/mobile`):
   - Flutter 3.47.7, `flutter pub get --enforce-lockfile`, and
     `bash tool/patch_onnxruntime_spm.sh` (the same ONNX Runtime Extensions URL
     patch `flutter.yml` needs).
   - `flutter build ios --release --no-codesign`, with the same one-retry policy
     as `flutter.yml` for the intermittent
     `builtin-RegisterExecutionPolicyException` failure. Release mode is
     device-only on iOS (Flutter supports no release build for the simulator),
     so this is an arm64 `iphoneos` build; `--no-codesign` keeps the runner free
     of certificates and provisioning profiles. The job proves the release build
     compiles, links and bundles — not that an App Store signature exists.
   - A Python check of `build/ios/iphoneos/Runner.app`: it searches the
     whole bundle for `WechatRuntime/2.25.3/<name>` (the SwiftPM resource bundle
     name is not assumed), requires one copy of each of the four files, verifies
     every copy's SHA-256 against `runtime/2.25.3`, and fails on any
     `wcc.exe`/`wcsc.exe`.
   - The bundle is packed into an **unsigned IPA**: `Runner.app` is copied into
     `Payload/` and that directory is zipped with `ditto` into
     `build/ios/ipa/qchat-wechat-ios-release-unsigned.ipa`. `flutter build ipa`
     is not used because it archives and exports with a signing identity and an
     export method; this job has neither. The upload is the IPA plus the build
     log (`if: always()`).

The podspec lint does not exercise the pod's runtime resource lookup. The pod is
a secondary packaging path for CocoaPods consumers; the QChat app links the
local Swift package and never loads the pod. Passing lint is not evidence that a
pod consumer can boot the runtime.

### 11.4 What a passing run would prove

Android: the TypeScript package passes on Linux; the Kotlin host compiles and
its JVM tests pass under AGP 9.1.0/Kotlin 2.4.0/Gradle 9.3.1; the **release**
APK builds (R8 + AOT) with the vendored 2.25.3 runtime staged under
`assets/qchat-wechat-runtime` and ships no desktop compiler. It would **not**
prove the runtime boots on a device.

iOS: the Swift host compiles for the iOS Simulator SDK, the XCTest contract
suite passes, the CocoaPods spec lints, the Flutter app links the local Swift
package, and an **unsigned arm64 release** `Runner.app` carries byte-identical
runtime resources with no desktop compiler. It would **not** prove either base
library boots in `JSContext`/`WKWebView`; that needs a device or simulator run of
the host itself, which no slice has done yet.

### 11.5 Local validation performed

No runner was available, so only the workflow files themselves were checked:

```
python -c "yaml.safe_load(...)" on both workflows        -> parsed
bash -n on every `run:` block (Git Bash)                  -> no syntax errors
python -m py_compile on every embedded Python heredoc     -> no syntax errors
```

The two bundle verifiers were also executed against synthetic layouts built from
the real `runtime/2.25.3` bytes:

- a fake APK with the four assets at the expected prefix passed; adding a
  `wcc.exe` asset failed with `desktop compiler packaged`;
- a fake `Runner.app` with `.../WechatRuntime/2.25.3/<name>` passed; adding a
  `wcsc.exe` anywhere in the bundle failed.

The package checks still pass with the environment override removed:

```
pnpm --filter @qchat/miniapp-wechat-runtime typecheck   (clean)
pnpm --filter @qchat/miniapp-wechat-runtime test        tests 27 / pass 27 /
                                                        fail 0 / skipped 0
```

### 11.6 Not run, and why

> **Superseded for both native workflows.** Slice 6 ran them on GitHub-hosted
> runners at commit `2822c2d`: Android
> https://github.com/nguyenphuquyet/QChat-3/actions/runs/47633202413, iOS
> https://github.com/nguyenphuquyet/QChat-3/actions/runs/47632137140. The first
> attempts did surface a real Swift compile error (`createArgsCodec` optionality
> under Flutter 3.47), which was fixed; see §12.6.

- As of this commit there is no GitHub Actions run, so there is no run URL, no
  artifact and no runner log. `WRITTEN_NOT_RUN` is the honest label. The push
  filter excludes `release/v1.0.6`, so pushing these files does not start one;
  use `workflow_dispatch` when a run is wanted.
- This machine is Windows: no Android SDK, no Gradle wrapper, no macOS, Xcode,
  `xcodebuild` or `pod`. The Kotlin compile, the APK, the Swift compile, the
  XCTest suite, `pod lib lint` and the simulator app were not executed here.
- Workflow correctness against real runners is therefore unproven. The first
  run may surface a Kotlin/Swift compile error or a runner toolchain difference;
  that would be a finding, not a surprise, and the workflow is the tool that
  reports it.

### 11.7 How to trigger and inspect

- Automatic: push to `main`/`feat/**` or open a pull request touching the paths
  in 11.1.
- Manual: Actions -> "Mini App WeChat runtime (Android)" or "Mini App WeChat
  runtime (iOS)" -> Run workflow -> branch `release/v1.0.6`.
- CLI:
  `gh workflow run miniapp-wechat-android.yml --ref release/v1.0.6`,
  `gh workflow run miniapp-wechat-ios.yml --ref release/v1.0.6`,
  `gh run list --workflow=miniapp-wechat-android.yml`.
- Artifacts: `qchat-wechat-android-release-<sha>`,
  `qchat-wechat-android-reports-<sha>`, `qchat-wechat-ios-swift-<sha>`,
  `qchat-wechat-ios-release-unsigned-<sha>` (the unsigned IPA),
  `qchat-wechat-ios-app-logs-<sha>`.

Only after such a run can the matrix rows move from `WRITTEN_NOT_RUN` to a
proven label, and the log must cite the run URL and the job result.

## 12. Slice 6 — final cutover

Slice 6 deletes the independent Mini App runtime and makes the official WeChat
path the only one end to end.

### 12.1 One publish path: a WeChat bundle ZIP

- `@qchat/miniapp-wechat-runtime` gained the bundle contract
  (`src/bundle-format.ts`, `src/bundle-archive.ts`, `src/bundle.ts`). A bundle is
  a directory of compiled files, not a serialized runtime:
  `manifest.json` (Base Library version, artifact checksum, optional
  `appId`/`name`/`version`), `app-config.json`, `app-service.js`, `app.wxml.js`,
  `wxss.comm.js` and the per-page/component `.wxss.js` files.
- Validation is dependency-free: only `node:crypto` is imported, so the server
  can validate an upload without pulling `wcc.exe` into the request runtime.
- The archive writer produces the `<appId>-<version>.zip` the IDE uploads; the
  reader verifies ZIP structure, manifest membership and the SHA-256 of every
  entry before the bytes are accepted.

### 12.2 Server: bundle upload replaces the compile queue

- `PUT /api/v1/projects/:id/bundle` accepts the ZIP (48 MiB budget), validates
  it with `inspectBundle()` and writes, in one transaction, a `SUCCEEDED` build,
  a `MiniAppPackage` and a `MiniAppVersionState`. There is no `QUEUED`/`RUNNING`
  row and no compile worker any more; `apps/server/src/modules/v1/builds/store.ts`
  is read-only history.
- Upload rules: `format` must be `qchat-miniapp-bundle`, `baseLibVersion` must be
  one the runtime reports, `version` must be semver (`BUNDLE_VERSION_REQUIRED`)
  and a manifest `appId` must match the project app (`BUNDLE_APP_MISMATCH`).
- Distribution serves `format: "qchat-miniapp-bundle"`,
  `baseLibVersion: "2.25.3"` and the signed download URL. Release permissions
  come from `MiniApp.requestedPermissions`, not from the ZIP manifest.

### 12.3 Mobile: native WeChat hosts only

- Android and iOS keep `WechatRuntimeHost`, exposed as the platform view
  `qchat/miniapp/wechat`. Dart starts it with `start` and tears it down with
  `dispose`; native reports `onReady`, `onError`, `onLog`, `onNavigation`,
  `onLoading` and `onPainted`.
  `onReady` now means "the entry page document finished loading", not "start()
  returned": the host queues service publishes that arrive while the page is
  loading and flushes them in order at `didFinish` / `onPageFinished`. A
  25-second Dart watchdog turns a page that never announces itself into
  `LAUNCH_TIMEOUT` with the last host log lines, instead of a white screen.
- The installer downloads the bundle, verifies the archive and writes it under
  `<Application Support>/miniapps`; Dart computes the version directory itself.
- The view host publishes `__wxAppCode__` from `$gwx`, never from the
  filesystem. The compiler fuses every template into one `app.wxml.js` and
  writes no per-route `.wxml`, so a `hasWxml(route)` gate was always false and
  suppressed both the WXML and the JSON registration. `WAWebview.js` reads
  `__wxAppCode__["<route>.json"].usingComponents` before instantiating a
  component, so `nav-bar`, `book-cover`, `book-row` and `custom-tab-bar`
  degraded to raw inline markup on both platforms. Both hosts now emit
  `var g=$gwx("./<id>.wxml"); if (typeof g==='function') __wxAppCode__["<id>.wxml"]=g;`
  and always publish the real `<id>.json`; `registrationScript` is a pure
  function covered by XCTest and the Kotlin JVM tests. `app-service.ts` applies
  the same rule so source trees and packaged bundles agree.
- Every view's `jsbridge:SYNC` now reaches the service. `WAService.js` keeps a
  client set plus a per-id pending queue: publishes to an unregistered id are
  queued and flushed only by `addClient`, which runs from the service's
  `jsbridge:SYNC` subscription. `WAWebview.js` publishes that SYNC with
  `id: undefined` (native transport off), so both bridges stamp the source
  webview id into the payload (`syncPayload`) and deliver
  `custom_event_jsbridge:SYNC` before answering `jsbridge:ACK`. Without the
  forward, `switchTab`/`navigateTo`/`redirectTo`/`reLaunch` pages were new
  unregistered clients and stayed blank; the entry page only worked because the
  native `onReady` handshake had registered webview 1. `syncPayload` has XCTest
  and Kotlin JVM coverage, and `navigation.test.ts` pins "no publish before the
  SYNC, then the ACK/onAppRoute/vdSync/vdSyncBatch flush".
- Each page paints `window.backgroundColor` from its first frame. Both hosts
  normalise `#RGB`/`#RRGGBB` (white when absent or malformed) and apply it to
  the WebView, to the platform container and to the generated document's
  `html,body`. Without it a `switchTab`/`redirectTo`/`reLaunch` page flashed the
  WebView's default white for one document load before the target content
  appeared.
- Tab pages stay alive, the way WeChat's do. Both bridges remember the webview id
  of every `tabBar.list[].pagePath` and reuse it on `switchTab`; the service then
  runs `onHide`/`onShow` for the existing page instance instead of `onLoad`, so
  returning to a tab keeps its DOM, scroll position and data and is a z-order
  change. `navigateTo` pages are still disposed when `switchTab` closes them, and
  `redirectTo`/`reLaunch` clear the cache because they replace the document. The
  first visit to a tab still loads a document: the pages it replaces keep their
  last frame on screen while the host draws its own loading (`QChatLoading`, the
  design system's WeChat-HUD tile) over the native view, and they are parked or
  disposed once the new page reports its first painted content frame (body
  children plus two `requestAnimationFrame`s after a
  `vdSync`/`vdSyncBatch`/`appDataChange`, with a 2.5 s fallback). There is no
  cross-fade.
  `tabRoutes(tabBar)` is a pure function with XCTest and Kotlin JVM coverage.
- The old QuickJS/WebView host packages and their assets, fixtures and tests are
  deleted. `pubspec.yaml` no longer references them.

### 12.4 IDE: build with the official toolchain, publish the ZIP

- `apps/miniapp-ide/sidecar/build.ts` calls `findToolchain`, `resolveBaseLibrary`,
  `packageBundle` and `writeBundleArchive`; it emits `BundleOutputs`
  (`bundle`, `manifest`, `package`).
- `cloudBuild(version)` builds locally, uploads through Rust `v1_upload_bundle`
  and reloads the Cloud build/package/version lists. `cloudUploadSource`, the
  source sidecar and the source commands are gone.
- The simulator UI, `sidecar/simulate.ts`, `scripts/prepare-simulator.mjs` and
  the Rust simulator commands are removed. Diagnostics are local again
  (`src/lib/diagnostics.ts`), and project scaffolding lives in
  `src/lib/project-scaffold.ts`.

### 12.5 Legacy packages deleted

`packages/qchat_miniapp_quickjs`, `packages/qchat_miniapp_webview`,
`miniapp-compiler`, `miniapp-service-runtime`, `miniapp-view-runtime`,
`miniapp-view-web`, `miniapp-device-host` and `miniapp-test-harness` are deleted.
`miniapp-contracts` (the language/SDK contract) and `miniapp-examples-v2`
(the fixtures) stay. `pnpm-workspace.yaml`, the root `package.json`,
`tsconfig.json`, the Flutter app, Gradle, Xcode and the workflows reference only
`packages/miniapp-wechat-runtime`.

### 12.6 Verification

```
node scripts/check-legacy-removal.mjs     1125 files, 67 allowlisted refs -> OK
node scripts/check-miniapp-isolation.mjs  5 roots -> OK
pnpm --filter @qchat/miniapp-wechat-runtime test   34/34 pass
pnpm test:miniapp                         contracts + wechat-runtime -> OK
npx tsc --noEmit                          clean
pnpm --filter @qchat/miniapp-ide typecheck clean
flutter analyze / flutter test            see the mobile section of the PR
```

CI for the cutover at commit `2822c2d` is green:

- Android release APK: https://github.com/nguyenphuquyet/QChat-3/actions/runs/47633202413
- iOS release app + XCTest + unsigned IPA: https://github.com/nguyenphuquyet/QChat-3/actions/runs/47632137140
- Flutter app (analyze, tests, release + debug APK, WebView host): https://github.com/nguyenphuquyet/QChat-3/actions/runs/47632137077
- Server tests + Docker image: https://github.com/nguyenphuquyet/QChat-3/actions/runs/47632184147
- Mini App Studio installers: https://github.com/nguyenphuquyet/QChat-3/actions/runs/47632187996

The packaged-runtime fix at `2e88d9b` re-ran Studio (all three installers green)
and logs `wechat runtime 2.25.3` from `src-tauri/resources/wechat-runtime`:
https://github.com/nguyenphuquyet/QChat-3/actions/runs/47636282404

### 12.7 Remaining gap

No physical Android or iPhone has booted a Mini Program through
`WechatRuntimeHost`. The CI proves compilation, unit tests, APK/IPA packaging and
asset bytes; it does not prove runtime behaviour on a device or the host bridge
under a real keyboard, safe area or network policy. The matrix keeps the two
device-execution rows at `NOT_STARTED`.

Both earlier 2026-12-06 native fixes are in the device build: component
registration from `$gwx` (`cb866f9`, redesigned in `04cc130`) and the
view→service SYNC forward (`ba7aeff`). Tab pages now stay alive
(`9007c6f`): `switchTab` reuses a visited tab's webview and only changes
z-order, a first visit shows the host's loading until the new page paints, and
`navigateBack` re-shows an open view. The owner's retest of tab switching,
detail and reader on both platforms is the outstanding evidence; bundle 1.0.3
needs no republication.

## 13. Tab transitions: the host loading replaces the cross-fade

The owner asked for the tab transition's fade to be replaced by the host's own
loading, then sent WeChat's own screenshot of it: a dark rounded tile with the
spinner and `加载中` over the page the user was on.

- Both bridges retire the pages a transition replaces (`retireOutgoing`), but not
  by hiding them at once: each one keeps its last frame on screen, above the
  view that replaced it and with touches blocked, until that view paints. The
  page under the loading is therefore real content, exactly like the
  screenshot. Then a cached tab is parked (`hide`, DOM and state intact) and
  every other page is disposed. `switchTab` on a cached tab is still a z-order
  change plus `onHide`/`onShow`, with nothing to show.
- A fresh document (`switchTab` first visit, `redirectTo`, `reLaunch`) raises
  the host loading: `onPageLoading` travels up the new
  `WechatRuntimeHost.Listener` and the platform-view channel (`onLoading`), and
  the page's first painted frame settles the frames and clears it
  (`onPagePainted` / `onPainted`). A 2.5 s fallback does the same if the page
  never reports a frame.
- A page that comes back from the stack (a cached tab, `navigateBack`) clears a
  loading that was still in flight, so a fast double-tap never leaves the
  spinner over a page that is already rendered.
- A page pushed by `navigateTo` shows no loading: it slides in from the right
  edge over 300 ms (ease-out), and the page underneath steps 30% to the left as
  it arrives, the way a Cupertino push reads. `navigateBack` reverses the same
  pair: the target comes back from the left 30% to rest while the popped page is
  raised above it and slides off to the right, then is disposed. The same pair
  is interactive: a horizontal drag that starts in the 24 dp left edge follows
  the finger (`WechatPageContainer` on Android, a
  `UIScreenEdgePanGestureRecognizer` on iOS), and on release the pop completes
  past 35% of the width or a 1.5-widths/second fling, otherwise both pages
  settle back. Completing the drag runs the same stack pop and route delivery as
  `wx.navigateBack`, so `onUnload`/`onShow` still fire. The motion lives in the
  native view hosts (`slideIn`, `parallax`, `slideBack`, `dragTo`, `settleTo`,
  `slideOut`, `raise`), so the loading is reserved for the pages that replace
  the document. `show` resets the transform, so a page that was left shifted
  comes back at rest.
- The entry page raises nothing: `MiniAppHostScreen` keeps its starting card
  (icon, name, orbit dot) until the host reports ready, and only draws the
  loading for pages opened after launch.
- Dart draws `QChatLoading(label: …)`, the design system's WeChat HUD: a 135 pt
  tile at `#4c4c4c`, radius 8, a 40 pt spinner and the label at 16 pt, measured
  against the owner's screenshot. `AbsorbPointer` makes it swallow taps while
  the page loads. No new loading widget and no custom animation: the condition
  was that the loading must not be a bespoke one.
- Both view hosts drop `fadeOut`, `fadeOutAndDispose` and the frame token;
  `hold` comes back without an animation (visible, touches blocked, raised),
  and `show`/`hide` keep parking a cached tab. The paint probe and its JS hooks
  stay — they are now the signal that settles the loading. No change to the
  vendored `WAService.js` / `WAWebview.js` / `WAVersion.json`.

## 14. Motion input: the page's real `<input>`/`<textarea>` (no native overlay)

The owner reported two symptoms on Android: `<input>` showed no placeholder
until it was tapped, and typing did nothing. Both came from the split
`WAWebview.js` 2.25.3 makes. The page frame owns the idle text only: it draws
the value or placeholder into the wrapper's text nodes. A tap runs
`showKeyboard`, and from then on a host editing surface is expected to hold the
caret, paint the text and report every change. A WebView page has no such
surface, so the DOM text was all there was.

The overlay was removed. The view realm now runs the base library's **web
target** (`__wxConfig.platform = "devtools"`, while `system.platform` stays the
real `android`/`ios`), which renders `<input>`, `<textarea>` and `<camera>` as
real DOM/WebRTC elements inside the page. WeChat on a phone uses the native
components, but the web target is the only branch in the unmodified Base
Library that draws these controls with the page's own DOM and `getUserMedia`.

- No native editing surface exists any more: `WechatInputOverlay`,
  `WechatInputStyle`, `WechatInputStyleTest` and the input APIs they served were
  deleted. The page owns the field, its placeholder, focus, caret, selection
  and composing text, so tapping and typing behave like any web page.
- The service realm stays on the real platform (`platform = "android"/"ios"`),
  so `W.gm`-dependent service behaviour and the native `operateCamera` branch
  are unchanged.
- Android uses the normal WebView text input and the platform keyboard; iOS uses
  the `WKWebView` input and the system keyboard. The host no longer injects a
  field, moves a caret or relays `showKeyboard`/`onKeyboardValueChange`.
- Device verification of the keyboard, IME composition and textarea height is
  still outstanding: CI proves the module compiles and its tests pass, not how a
  real keyboard behaves.

## 15. Media APIs: a proxy activity, a temp dir and a pending callback

`chooseImage`, `chooseMedia`, `chooseVideo` and `chooseMessageFile` cannot answer
inside the bridge call: the user first leaves the Mini Program for a system
picker. The Android dispatcher therefore answers `null`, which the base library
reads as "pending" and keeps the caller's callback. The answer arrives later:

- `WechatMediaPicker` is a process-wide registry. A request launcher stores the
  callback and starts `WechatMediaProxyActivity`, a transparent, non-exported
  host-owned activity. On create it *takes* the request (a second take and a
  recreated process both answer `cancel`), shows WeChat's
  `拍摄`/`从相册选择` sheet when both sources are allowed, runs the picker and
  finishes.
- Only system surfaces are used, so no storage or camera permission is declared.
  API 33+ images use `MediaStore.ACTION_PICK_IMAGES` with
  `EXTRA_PICK_IMAGES_MAX` (falling back to `ACTION_OPEN_DOCUMENT`), video and
  mixed/media-file picks use `ACTION_OPEN_DOCUMENT` with
  `EXTRA_ALLOW_MULTIPLE`, and the camera uses `ACTION_IMAGE_CAPTURE` /
  `ACTION_VIDEO_CAPTURE` with `EXTRA_OUTPUT` pointing at a `FileProvider` URI.
  `resolveActivity` is not used (package visibility); a failed
  `startActivityForResult` is caught and answered as `fail`.
- Picked items are streamed into `cacheDir/wechat-tmp/` under generated names
  plus the original extension. The result paths are ordinary https URLs on the
  page's origin, `https://appassets.androidplatform.net/wechat-tmp/<name>`, so
  `<image>`, `<video>` and the page's own fetches load them through the same
  `WebViewAssetLoader` as the bundle. `WechatTempPathHandler` canonicalises the
  path under the temp root before reading.
- The result shapes follow the base library's expectations.
  `chooseImage` returns `tempFilePaths` and `tempFiles[{path,size}]` (the SDK
  filters on a numeric `size`); `chooseMedia` returns `type` plus
  `tempFiles[{tempFilePath,size,fileType,duration,width,height}]`;
  `chooseVideo` returns `tempFilePath`, `duration`, `size`, `width`, `height`;
  `chooseMessageFile` returns `tempFiles[{path,name,size,type,time}]`.
  Failures use `api:fail ...`, which the service routes to `fail`, and
  `api:fail cancel` matches the runtime's cancel regex.
- Limits mirror WeChat: 9 images, one video per `chooseMedia` call, 100
  `chooseMessageFile` items, 1–60 s `maxDuration`, and a requested `extension`
  list filters the returned files. A second pick while one is open is answered
  with `cancel` instead of stacking a second activity; a picker that outlives
  its runtime answers nobody because dispose clears the registry. A mixed
  `chooseMedia` camera takes a photo: the system camera intent has no
  photo/video switch, so video comes from the album.
- iOS uses the same pending-callback plumbing plus `PHPickerViewController`,
  `UIImagePickerController` and `UIDocumentPickerViewController`; section 16
  describes that half. Device testing of both platforms is still the missing
  evidence.

## 16. Media APIs on iOS: out-of-process pickers and a streamed temp prefix

The same four APIs are now wired on iOS. `WechatNativeDispatcher` no longer
answers them synchronously: it returns `nil` (pending), and the bridge passes a
`complete` closure that resolves the callback through the service or view host,
exactly like Android.

- `WechatMediaPicker` is a single main-thread coordinator. It uses
  `PHPickerViewController` for the library (images, videos or both), with
  `selectionLimit` set to the request's count and no photo-library permission;
  `UIImagePickerController` for the camera (`videoMaximumDuration` for a video
  request); and `UIDocumentPickerViewController(forOpeningContentTypes:asCopy:)`
  for `chooseMessageFile`. `Info.plist` already carries the camera, microphone
  and photo-library strings.
- WeChat's source sheet (`拍摄` / `从相册选择`) is drawn with `UIAlertController`
  when `sourceType` carries both values, anchored for iPad. A mixed
  `chooseMedia` camera takes a photo; only a video-only request records video.
- Every answer is copied into `caches/wechat-tmp/<uuid>.<ext>` and returned as
  `qchat-wechat://host/wechat-tmp/<name>`. That host is the page's own origin,
  so `<image>`, `<video>` and page fetches treat it like the Android
  `https://appassets.androidplatform.net/wechat-tmp/` paths.
  `WechatRuntimeAssets.decodeTempName` accepts only a flat file name (no
  separator, leading dot, colon or traversal), and `resolveTemp` canonicalises
  the file under the cache directory first.
- The scheme handler streams the file instead of reading one `Data`: it honours
  `Range` (`bytes=start-end`, `bytes=start-`, `bytes=-n`), answers `206` with
  `Content-Range`, sends 256 KiB chunks from a serial queue with the main-thread
  hop as backpressure, and drops every chunk once WebKit has stopped the task.
  This is what lets a picked video seek without loading the whole recording.
- Result shapes and limits match Android and the base library:
  `chooseImage` returns `tempFilePaths` plus `tempFiles[{path,size}]`;
  `chooseMedia` returns `type` and
  `tempFiles[{tempFilePath,size,fileType,duration,width,height}]`;
  `chooseVideo` returns `tempFilePath`, `duration`, `size`, `width`, `height`;
  `chooseMessageFile` returns `tempFiles[{path,name,size,type,time}]` filtered by
  `type` and the requested `extension` list. Metadata comes from ImageIO and
  AVFoundation, and MIME types now cover HEIC/HEIF/AVIF, FLAC, M4V/3GP/MKV and
  common documents.
- One pick runs at a time; a second API call answers `${api}:fail cancel`, and
  `WechatRuntimeBridge.dispose()` calls `cancelAll()` so a picker that outlives
  its runtime answers nobody. The unit tests pin the argument defaults, clamps,
  errMsg strings, temp-name decoding and the new MIME table.
- iOS device verification of the pickers, camera, video range requests and the
  Flutter hand-off is still outstanding. CI proves the package compiles for the
  simulator and its tests pass, not how a real photo library or camera behaves.

## 17. Real page controls, live camera and permission sheets

The runtime no longer simulates inputs or answers camera APIs with a hollow
`ok`. Both platforms now boot the view realm as the Base Library's web target,
so the page itself owns the DOM control and the WebRTC stream:

- `__wxConfig.platform` is `devtools` in the page realm while
  `system.platform` stays the real `android`/`ios`. The service realm keeps the
  real platform. This selects `insertCamera4Tools()` in `WAWebview.js` — a real
  `<video>` fed by `navigator.getUserMedia` — without changing service-side
  `W.gm` branches.
- `<input>`, `<textarea>` and `<camera>` are page elements. Android's native
  input overlay and its tests were deleted; iOS never had one. The page shell
  installs a `getUserMedia` alias because `WAWebview.js` calls the callback-style
  `navigator.getUserMedia` while WebKit only exposes
  `navigator.mediaDevices.getUserMedia`.
- Android grants WebRTC through `WebChromeClient.onPermissionRequest`; iOS
  grants it through `WKUIDelegate.webView(_:requestMediaCapturePermissionFor:…)`.
  Both request every resource the page asked for (camera and/or microphone)
  before answering, and both use an embedder permission handler.
- The embedder prompt runs first, as WeChat's does: Dart draws a QChat allow
  sheet on the per-view channel (`requestPermission`), then the platform asks
  for the OS permission (Android runtime permission, iOS `AVCaptureDevice` /
  `AVAudioSession`). A per-runtime grant cache avoids re-asking the QChat sheet;
  the OS status is re-checked every time because Settings can revoke it.
- `wx.authorize` for `scope.camera` / `scope.record` goes through the same
  handler and answers `authorize:ok` or `authorize:fail auth deny`.
  `wx.getSetting` returns `{authSetting:{}}`, so a runtime never trusts a stale
  grant. Other scopes still answer `ok` so unrelated APIs keep working.
- `createCameraContext()` operations are forwarded to the page that published
  `cameraInserted`, queued per `cameraId` (the real-device runtime allocates no
  `cid`), and answered from `onOperateCameraCallback`. `takePhoto` writes a JPEG
  temp file and reports `tempImagePath`/`width`/`height`; `stopRecord` writes the
  recorded video (WebM on Chromium, MP4 on WebKit, sniffed by EBML magic) plus a
  JPEG thumb and reports `tempVideoPath`/`tempThumbPath`. `startRecord` answers
  `operateCamera:ok`.
- The answers use the `operateCamera:ok` / `operateCamera:fail` prefix, not
  `takePhoto:ok`: `WAService.js` routes the invoke's callback through
  `Z(result, "operateCamera", …)`, which only reads that prefix. The
  `takePhoto:ok` shape belongs to the DevTools path and never reaches that funnel.
- `listenFrameChange` / `closeFrameChange` answer
  `operateCamera:fail not supported` instead of a fake `ok`: the web target
  streams an `ImageBitmap` inside the page and cannot put it across the JSON
  bridge.
- `base64ToTempFilePath` is implemented on both hosts and writes under the same
  page-origin temp prefix (`wechat-tmp/`). The scheme/asset loader already
  serves images and range-requested videos from there.
- Known limit: the web target's recorder is created with `audio:false`, so
  `stopRecord` video is silent. Capturing audio would need a native camera
  component, which is the code path this change deliberately removes.

Device verification is still required: Android `MediaRecorder`/WebRTC and text
input on a Flutter platform view, iOS `getUserMedia` on the custom scheme,
`MediaRecorder` support, and both permission flows. CI proves compilation and the
pure unit tests, not how a real camera or keyboard behaves.

## 18. Real network: `wx.request`, `wx.downloadFile`, `wx.uploadFile`

`wx.request` used to be a hole. The service realm has no DOM and no XHR, so the
Base Library cannot perform a request itself: `wx.request` calls
`createRequestTask` and waits for an `onRequestTaskStateChange` publish carrying
the id it was given. The dispatcher's generic fallback answered
`createRequestTask:ok` with no id, so the call resolved with an undefined task
and never produced a result — the app appeared to hang rather than fail.

Both hosts now own the tasks:

- `WechatNetwork.kt` / `WechatNetwork.swift` answer
  `createRequestTask` / `createRequestTaskAsync` /
  `createCellularNetworkRequestTaskAsync`, `createDownloadTask(Async)` and
  `createUploadTask(Async)` with `{errMsg:"create…Task:ok", …TaskId}` and then
  run a real `HttpURLConnection` / `URLSession` task on a worker.
- Completion publishes `onRequestTaskStateChange` /
  `onDownloadTaskStateChange` / `onUploadTaskStateChange` to the service realm
  with `state:"success" | "fail"`. The id key is `requestTaskId`,
  `downloadTaskId` or `uploadTaskId`, exactly what `F()` in `WAService.js` reads.
- The create reply's `errMsg` must start with `<api>:ok`: the runtime routes an
  invoke answer through `Z(result, api, …)` and only then calls the caller's
  `success`, which is where the base library stores the task id.
- `data` arrives already serialised by the base library (`dataStr`); a GET has
  its query string appended to the URL before native sees it. Headers arrive
  normalised, with a `content-type` default. `timeout` is applied to the
  connection (Android connect + read, iOS request interval).
- `responseType:"arraybuffer"` is carried across the JSON bridge as
  `__nativeBuffers__:[{key:"data",base64:"…"}]`. `WAService.js`'s `unpack`
  restores the `ArrayBuffer` before the success handler runs, so nothing else
  needs to know the transport is JSON.
- Downloads stream to the per-app temp directory and report `tempFilePath`,
  `dataLength`, `statusCode` and `header`. Uploads build a multipart body in a
  temp file (never in the service heap), send `name`/`formData`, and report the
  response body as `data`.
- Progress publishes `state:"progressUpdate"` with `progress` plus
  `totalBytesWritten`/`totalBytesExpectedToWrite` (download) or
  `totalBytesSent`/`totalBytesExpectedToSend` (upload), throttled to ~150 ms.
- `operate…Task` with `operationType:"abort"` disconnects/cancels and publishes
  `state:"fail"` with `…:fail abort`; the operation itself still answers `ok`.
- Any completed HTTP exchange is `success`, including 4xx/5xx — that is
  WeChat's contract, and the app reads `statusCode`. Only transport errors,
  timeouts and aborts become `fail`.

Temp URLs stay page-origin
(`https://appassets.androidplatform.net/wechat-tmp/<name>` on Android,
`qchat-wechat://host/wechat-tmp/<name>` on iOS) rather than `wxfile://`, so a
downloaded file can be shown by `<image>`/`<video>` and re-uploaded with no
mapping layer. The file-system slice will add `wxfile://` and accept both forms
in `uploadFile`.

Cleartext HTTP is enabled for the whole app: `usesCleartextTraffic="true"` on
Android and `NSAllowsArbitraryLoads` on iOS. WeChat permits it for Mini
Programs, Mini Programs still ship HTTP backends and LAN dev servers, and the
requests originate in native code, so there is no per-WebView switch to scope it
to the runtime. This is a deliberate tradeoff, not an oversight; tightening it
would need a per-host allowlist derived from the app's declared domains, which
the runtime does not yet collect.

Known limits:

- No `enableChunked` / `onChunkReceived`: responses are buffered (requests) or
  streamed to a file (downloads); `headersReceived` fires only at completion.
- `downloadFile` ignores the caller's `filePath` and always writes a temp file.
- Android's `HttpURLConnection` rejects `PATCH` (and `CONNECT`): such a request
  fails with the platform's "invalid method" message instead of a fake `ok`.
  iOS sends every `URLRequest` method unchanged.
- The runtime's declared domain list (`__skipDomainCheck__`) is not enforced:
  every host is reachable, like WeChat with "不校验合法域名" permanently on.
- `ip`/`host` (httpDNS pinning), `enableHttp2`/`enableQuic` and `enableProfile`
  timings are ignored; the platform stack decides the protocol.
- `wx.connectSocket` is still absent from the native dispatcher and will answer
  `fail not supported` in the "no fake ok" pass, not pretend to connect.

CI compiles both hosts; the request/upload/download flows themselves still need
a device run against a local server.

## 19. Real file system: `wx.getFileSystemManager()` and `wx.saveFile`

The file system used to be fake: `stat`/`access` answered `ok` with an empty
`stats`, every other manager call fell through to the generic `"$api:ok"`
fallback, and no path existed on disk. Apps that wrote a config file, cached an
asset or listed a directory either crashed on the missing answer or silently
lost the data.

Both hosts now own a real per-app sandbox:

```
Android:  <filesDir>/wechat-fs/<appId>/usr/       -> wxfile://usr  (USER_DATA_PATH)
          <filesDir>/wechat-fs/<appId>/usr/saved/  -> wx.saveFile destinations
          <cacheDir>/wechat-tmp/                   -> wxfile://tmp  (shared with media)
iOS:      <Application Support>/wechat-fs/<appId>/usr/  -> wxfile://usr
          <Application Support>/wechat-fs/<appId>/usr/saved/
          <caches>/wechat-tmp/                     -> wxfile://tmp
```

`__wxConfig.env.USER_DATA_PATH` is `wxfile://usr` on both hosts, so the Base
Library's own `miniprogramLog/` and `__plugins__/` directories resolve through
the same manager it hands to the app.

The Base Library keeps the whole API surface, the parameter validation and the
permission rules in JavaScript; it calls one native invoke per operation, and
`Z()` reads the `errMsg` prefix to decide success. `WechatFileSystem.kt` /
`WechatFileSystem.swift` therefore answer exactly those invokes:

- `readFile(Sync)`, `writeFile(Sync)`, `appendFile` / `fs_appendFile(Sync)`,
  `mkdir(Sync)`, `rmdir(Sync)`, `readdir(Sync)`, `access(Sync)`,
  `unlink(Sync)`, `stat(Sync)`, `copyFile` / `fs_copyFile(Sync)`, `rename` /
  `fs_rename(Sync)`, `getFileInfo`.
- `saveFile(Sync)`, `getSavedFileList`, `getSavedFileInfo`, `removeSavedFile`
  (only files inside `usr/saved/` can be listed or removed).
- Descriptors: `open(Sync)`, `close(Sync)`, `fstat(Sync)`, `truncate(Sync)`,
  `ftruncate(Sync)`, `read(Sync)`, `write(Sync)`. Open flags `r r+ w w+ a a+
  wx wx+ ax ax+ as as+` are parsed; `w` truncates, `a` seeks to the end and `x`
  fails on an existing file.

Reply shapes match what `WAService.js` reads:

- `openSync` returns the descriptor as a **string** (`fd`), and every descriptor
  call accepts that same string.
- `stat`/`fstat` put `mode`, `size`, `lastAccessedTime`, `lastModifiedTime`,
  `isDirectory`, `isFile` at the top level of the reply.
- `readdirSync` uses the `files` key; `saveFile*` uses `savedFilePath`;
  `getSavedFileList` uses `fileList` (`filePath`, `createTime`, `size`).
- Every failure starts with `<api>:fail` (missing file, directory, invalid fd,
  invalid flag, permission denied), so the app gets a real error instead of a
  fake success.

`read`/`readSync` were the one call the JSON bridge could not express. The Base
Library hands the caller's `ArrayBuffer` to native code and assumes native wrote
into it through shared memory: the success handler for `readSync` returns
`{bytesRead, arrayBuffer}` without copying anything. A JSON reply cannot write
into a JS `ArrayBuffer`, so the service host installs a tiny shim between
`WAService.js` and `app-service.js`: it calls a private native method,
`qchatFsRead`, which answers `{bytesRead, base64}`; the shim decodes the bytes
(JavaScriptCore has no `atob`, so it carries a small decoder) and copies them
into the typed array the caller already owns. Both the async and the sync
wrappers are replaced; a call without an `arrayBuffer` falls through to the
stock implementation.

Paths:

- `wxfile://usr/...` and `wxfile://tmp/...` are mapped into the sandbox.
- Page-origin temp URLs (`https://appassets.androidplatform.net/wechat-tmp/...`,
  `qchat-wechat://host/wechat-tmp/...`) are accepted as temp paths, so a picked
  or downloaded file can be saved/read with no translation call.
- `http://wxfile.open.weixin.qq.com/usr|tmp/...`, the alias `WAWebview.js`
  rewrites local image sources to, resolves to the same files.
- Every path is percent-decoded and canonicalised, and `..`, absolute paths,
  backslashes and NUL are rejected after resolving symlinks, so no call can
  leave the app's sandbox.

Serving files to the page:

- Android: `shouldInterceptRequest` answers `wxfile://` and the
  `wxfile.open.weixin.qq.com` alias from
  `WechatFileSystem.resolveForServing`; `https://…/wechat-user/` and
  `https://…/wechat-tmp/` go through the asset loader's path handlers.
- iOS: the view `WKWebView` registers the `wxfile` scheme on the same
  `WechatRuntimeSchemeHandler` that serves the runtime, and the page script
  rewrites the http alias to `qchat-wechat://host/wechat-user/…` (or
  `…/wechat-tmp/…`) because WebKit cannot intercept the http host. The `src`
  setter, `HTMLSourceElement` and `Element.setAttribute` are wrapped so a
  detached `new Image()` is rewritten too.

`dispose()` closes every descriptor the app left open, on both hosts.

Known limits of this pass:

- `readCompressedFile(Sync)` (`deflate`/`br`), `unzip` and `openDocument` are
  not implemented yet; they will answer `fail not supported` in the "no fake
  ok" pass instead of pretending.
- `getFileInfo` computes MD5/SHA-1 in streaming form; other (`sha256`, `br`)
  digest/compression names fail.
- Saved-file `createTime` comes from the file system (modification time on
  Android, creation/modification on iOS), not from an app-level index.

## 20. Device APIs: vibration, clipboard, screen, battery, network and the
##     `getSystemSetting()` probes

The client-owned APIs used to answer `ok` without doing anything:
`vibrateShort`, `setClipboardData` and the rest fell through the generic
`"$api:ok"` fallback, `getNetworkType` was hard-coded to `"wifi"`, and the Base
Library's `wx.getSystemSetting()` / `wx.getAppAuthorizeSetting()` getters (which
issue `getSystemInfo({type: name})` and read `reply[name]`) received no key at
all. A Mini Program that checked the camera grant, copied a share code or asked
for the battery level got a lie.

`WechatDevice.kt` / `WechatDevice.swift` now answer those invokes from the live
platform state:

- `vibrateShort` / `vibrateLong`: the `Vibrator` (Android) and
  `AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)` (iOS).
- `setClipboardData` / `getClipboardData`: `ClipboardManager` /
  `UIPasteboard`.
- `setKeepScreenOn`: `View.keepScreenOn` on the page container (Android) and
  `UIApplication.shared.isIdleTimerDisabled` (iOS).
- `getScreenBrightness` / `setScreenBrightness`: the system brightness divided
  by 255, and the activity window's `screenBrightness` attribute, so no
  `WRITE_SETTINGS` grant is needed (Android); `UIScreen.main.brightness` (iOS).
- `getBatteryInfo` (the Base Library reuses the same invoke for
  `getBatteryInfoSync` and rewrites the `errMsg`): `BatteryManager` with the
  sticky `ACTION_BATTERY_CHANGED` broadcast as fallback (Android),
  `UIDevice.batteryLevel` / `batteryState` with monitoring enabled (iOS).
- `getNetworkType`: the active `ConnectivityManager` network (Wi-Fi, Ethernet,
  cellular mapped to 2g/3g/4g/5g when the telephony layer is readable, `none`
  when there is no network) and `NWPathMonitor` on iOS. The same monitors push
  `onNetworkStatusChange` (`{isConnected, networkType}`) into the service
  realm, which the Base Library routes to `wx.onNetworkStatusChange`.
- `getSystemInfo({type: "wifiEnabled" | "bluetoothEnabled" | "locationEnabled" |
  "deviceOrientation" | "cameraAuthorized" | "microphoneAuthorized" |
  "albumAuthorized" | "locationAuthorized" | "locationReducedAccuracy" |
  "bluetoothAuthorized" | "notificationAuthorized" |
  "notificationAlertAuthorized" | "notificationBadgeAuthorized" |
  "notificationSoundAuthorized" | "phoneCalendarAuthorized"})`: the value under
  that type key, read from the permission APIs (`checkSelfPermission`,
  `AVCaptureDevice.authorizationStatus`, `PHPhotoLibrary`,
  `CLLocationManager`, `UNUserNotificationCenter`) and the radio managers.
  `getDeviceInfo`, `getWindowInfo` and `getAppBaseInfo` keep receiving the flat
  system-info object with the group's fields; the reply now also carries
  `abi`/`deviceAbi`/`cpuType`/`memorySize`/`theme`/`screenTop` so those getters
  have something to return.

iOS cannot read the Wi-Fi or Bluetooth *radio switch* without entitlements or a
system prompt, so `wifiEnabled` reports the current Wi-Fi path and
`bluetoothEnabled` reports `false` until the host already holds the Bluetooth
grant; the authorization status itself is always real.

The Android library manifest now declares `VIBRATE`, `ACCESS_NETWORK_STATE`,
`ACCESS_WIFI_STATE`, the legacy `BLUETOOTH` (maxSdk 30) and
`BLUETOOTH_CONNECT`. The iOS package links `AudioToolbox`, `CoreBluetooth`,
`CoreLocation`, `Network` and `UserNotifications` in both `Package.swift` and the
podspec.

`dispose()` unregisters the Android network callback and cancels the iOS
`NWPathMonitor`, so a closed Mini Program never wakes the service host.
## 21. Unimplemented APIs fail instead of pretending to succeed

Every dispatcher used to end with a catch-all that answered
`{errMsg: "<api>:ok"}`. A Mini Program that called `wx.connectSocket`,
`wx.openDocument`, `wx.unzip`, `wx.readCompressedFile` or any other API the
runtime does not implement got a success callback and then waited forever for a
result that would never arrive. Serving `ok` for a no-op is the same kind of lie
as the fake file system and fake network this log already removed.

The three dispatchers now answer `"<api>:fail not supported"`:

- Android `WechatRuntimeBridge.dispatch` `else` branch;
- iOS `WechatNativeDispatcher.dispatch` `default` case;
- the Node `dispatchApi` `default` (tests and tooling).

This is WeChat's own failure shape, so the Base Library routes it to the
caller's `fail` callback, the promise rejects and `complete` still runs. The
known gaps are now visible to the app instead of silent:

- `wx.connectSocket` / `SocketTask` (no WebSocket transport yet);
- `wx.openDocument`;
- `wx.unzip` / `wx.unzipSync`, `wx.readCompressedFile` /
  `wx.readCompressedFileSync`;
- toasts, modals, action sheets and loading that reach the native dispatcher
  instead of being drawn by the Base Library's own UI layer;
- BLE, NFC, iBeacon, Wi-Fi and other hardware APIs outside the current scope.

The implementation log will name each one when its real implementation lands.
The dispatcher test asserts the shape with `invoke("unzip")`.

## 22. Real location: `wx.getLocation`, the update stream and `wx.openLocation`

Location was the next client-owned block still answered by a no-op. The Base
Library serialises `getLocation`, `getFuzzyLocation`,
`enableLocationUpdate` / `disableLocationUpdate` and `openLocation`, then waits
for the native client to read the device; nothing in the page WebView can.
`WechatLocation.kt` / `WechatLocation.swift` now do it with the platform
location services:

- `getLocation({type, altitude, isHighAccuracy, highAccuracyExpireTime})` takes
  one fresh fix. It honours `highAccuracyExpireTime` as the request budget
  (clamped to 3–30 seconds, 15 seconds otherwise) and reports `latitude`,
  `longitude`, `speed`, `accuracy`, `altitude`, `verticalAccuracy` and
  `horizontalAccuracy`. Android reads `LocationManager` (GPS when the precise
  grant is held, the network provider otherwise) through
  `LocationManagerCompat.getCurrentLocation`; iOS uses `CLLocationManager` and
  `requestLocation()` with the matching `desiredAccuracy`.
- `getFuzzyLocation` takes a network / kilometre-level fix and reports the
  city-level `latitude` / `longitude` pair, which is all the Base Library's
  schema reads.
- `enableLocationUpdate` starts a one-second update stream published as
  `onLocationChange` with the same seven fields; provider loss and refused
  permission publish `onLocationChangeError({errCode})`. `disableLocationUpdate`
  stops the stream. `dispose()` stops it too.
- `openLocation({latitude, longitude, name, address})` opens the coordinates in
  the installed map application (a `geo:` intent on Android, `MKMapItem` /
  Apple Maps on iOS), falling back to the web map when no Android map app can
  take the URI. The Base Library invokes this one fire-and-forget, so no
  callback is expected.

`type:"gcj02"` and `getFuzzyLocation` apply the standard WGS84 → GCJ02 shift
(`WechatCoordinates`), because Android and iOS report WGS84 while WeChat's maps
speak GCJ02; outside mainland China the datum is left untouched.

Every call asks the embedder for `scope.userLocation` before touching the
device. `WechatRuntimePermissionBridge` (Android) and
`WechatRuntimePermissionBridge` (iOS) now map `"location"` to the QChat allow
sheet and then the system prompt: Android requests `ACCESS_FINE_LOCATION` and
`ACCESS_COARSE_LOCATION` together and accepts either grant, iOS asks
`requestWhenInUseAuthorization`. `wx.authorize({scope:"scope.userLocation"})`
uses the same path. A refusal answers `fail auth deny`, which is WeChat's own
shape, and never a silent `ok`.

The Android library manifest declares `ACCESS_FINE_LOCATION` and
`ACCESS_COARSE_LOCATION`; the iOS package links `MapKit` next to
`CoreLocation`. `wx.choosePoi` is still `fail not supported`; `wx.chooseLocation`
got its own map screen in §24.

## 23. Real audio: `InnerAudioContext`, the background player and the recorder

Audio was the last client-owned block that still answered with a no-op. The Base
Library serialises the player and recorder calls and waits for the native client
to drive the platform media stack; the page WebView cannot. `WechatAudio.kt` /
`WechatAudio.swift` now answer them with the real platform players and
recorders:

- **Inner audio.** `createAudioInstance` allocates one real player
  (`MediaPlayer` on Android, `AVPlayer` on iOS) and returns its `audioId`.
  `setAudioState` applies `src`, `startTime`, `volume`, `autoplay`, `loop`,
  `playbackRate` and `paused`; `getAudioState` reads the live position,
  duration and buffered range from the player; `operateAudio` performs
  `play` / `pause` / `stop` / `seek`; `destroyAudioInstance` releases it. State
  transitions are published as `onAudioStateChange` with `audioId`, `state`
  (`waiting`, `canplay`, `play`, `pause`, `stop`, `seeking`, `seeked`, `ended`,
  `error`), `currentTime`, `duration` and `buffered`. A broken `src` reports
  `error` through the same event and answers the invoke normally; only a real
  transport/decoder failure becomes `errCode`.
- **Background audio.** `setBackgroundAudioState`, `getBackgroundAudioState`
  and `operateBackgroundAudio` drive a second player; the legacy
  `playBackgroundAudio` pair (`operateMusicPlayer`, `getMusicPlayerState`) uses
  the same one and reports the legacy `status` (`0` idle, `1` paused, `2`
  playing) with seconds. State transitions publish
  `onBackgroundAudioStateChange`. On iOS the background player switches the
  `AVAudioSession` to the `playback` category, and `UIBackgroundModes` now
  declares `audio`, so playback continues while the app is backgrounded. On
  Android the players take a `PARTIAL_WAKE_LOCK` (the manifest declares
  `WAKE_LOCK`).
- **Recorder.** `operateRecorder` records real files: AAC (`.m4a`) and AMR
  (`.amr`) through `MediaRecorder` on Android and AAC (`.m4a`) through
  `AVAudioRecorder` on iOS; WAV and PCM through a 16-bit `AudioRecord` capture
  with a patched WAV header on Android, and WAV through `AVAudioRecorder` on
  iOS. Formats a platform cannot encode answer `fail format not supported`
  instead of producing an empty file. `start` / `pause` / `resume` / `stop`
  publish `onRecorderStateChange`, and `stop` answers the invoke with the real
  `tempFilePath` (under `wxfile://tmp`), `duration` and `fileSize`.
- **Legacy voice.** `wx.startRecord` / `wx.stopRecord` use the same recorder;
  `startRecord` answers only when the recording stops, with the `tempFilePath`,
  `duration` and `fileSize`, which is WeChat's shape. `wx.playVoice`,
  `wx.pauseVoice` and `wx.stopVoice` drive a dedicated voice player and publish
  `onVoicePlayEnd` when a clip finishes.

Recording asks the embedder for the microphone before it opens the device, so
QChat's allow sheet and then the operating-system prompt run first; a refusal
answers `fail auth deny`. The iOS inner player uses the `ambient` category so
`obeyMuteSwitch` keeps the ring switch meaningful, while recording uses
`playAndRecord`.

Known gaps, recorded on purpose: there is no Android foreground service, so a
background player can still be reclaimed by the system under memory pressure;
there is no frame callback (the Base Library's `.onFrame` is best-effort); and
`mp3` recording is not produced on any platform (it is a decoder-only format for
both platform stacks).

## 24. Real map: `<map>`, `MapContext` and `wx.chooseLocation`

The map was the last block that looked native-only. It is not: the bundled Base
Library's `<map>` component already draws itself with Tencent's GL JS SDK inside
the page WebView. `WAWebview.js` creates a `TMap.Map`, and
`wx.createMapContext()` publishes `operateMap`; `WAWebview` subscribes to it and
calls `expat.triggerEvent(document, "operateMap", …)`, which the component
listens for. The bridge already forwards view publishes generically, so
`getCenterLocation`, `moveToLocation`, `getRegion`, `getScale`, markers,
`includePoints` and the rest were real without a native overlay. Adding one
would have drawn a second map on top of the first.

What was still missing was `wx.chooseLocation`, which needs a place picker. It
now uses one host-owned page on both platforms, not a native map per OS:

- **The page.** `WechatLocationPicker.kt` / `WechatLocationPicker.swift` embed
  the same full-screen page: the Tencent GL JS map (the SDK and key the `<map>`
  component already loads), a centre pin, a search box with a result list, a
  locate button and a bottom card with the name and address. The page is
  loaded from an `https` origin, so the SDK, its tiles and its WebGL context
  behave exactly as they do inside `<map>`; no Maps API key or manifest entry
  is added to the app.
- **Geocoding and search.** Native, on a worker thread: Android
  `android.location.Geocoder` (reverse geocode plus a bounded
  `getFromLocationName` around the current centre), iOS `CLGeocoder` plus
  `MKLocalSearch` with a 60 km region. The page debounces moves and ignores
  stale replies by sequence number; a searched POI keeps the name the user
  picked instead of being overwritten by a reverse geocode of the same spot.
- **Locate.** The button calls the bridge's real `getLocation` with
  `type:"gcj02"`, so it reuses the QChat permission sheet, the OS prompt and the
  real device fix. The sheet is asked for *before* the map opens: it is a
  Flutter overlay in the host activity, so it would be invisible behind the
  full-screen picker. When the caller passed no coordinates the page also
  centres on that fix, like WeChat; if the permission is still missing, locate
  shows the page's toast instead of opening an invisible dialog or faking a
  position.
- **Coordinates.** The picker works in GCJ-02, the Tencent map's own space and
  the space WeChat's `chooseLocation` documents for its arguments and result.
  It does not convert to WGS84. The result is
  `{errMsg:"chooseLocation:ok", name, address, latitude, longitude}`; cancel is
  `{errMsg:"chooseLocation:fail cancel"}`.
- **Hosts.** Android loads the page in `WechatLocationPickerActivity` (a
  library-declared, non-exported, `adjustResize` activity) with a
  `qchatLocationPicker` JavaScript interface and answers the pending callback
  through `invokeCallback`. iOS presents `WechatLocationPickerController` (a
  full-screen `WKWebView` with a `WKScriptMessageHandler`) over the top-most
  controller. Both registries allow one picker at a time and are cleared from
  the bridge's `dispose()`.
- **Labels.** The page is host-owned, so it does not read the Mini Program's
  translations; the native side injects the system language (`vi`, `zh`, else
  English) before the page's script runs.

`wx.choosePoi` is still `fail not supported`: it is a plain POI list with no
map, and pretending to choose a place would be worse than the honest failure.


## 25. App-level `usingComponents`: components declared once in `app.json`

A Mini Program may declare a component once, in `app.json`, instead of
repeating it in every page. NOVAX does exactly that: `<nav-bar>`, `<x-icon>`,
`<coin-logo>` and `<coin-row>` are in `app.json`, and every
`pages/*/index.json` is `{}`. WeChat's compiler spreads the app-level map
into each page while it builds (`spreadUsingComponent` in the DevTools'
`getPageJSON.js`, and `wxappcodejson.js` for the service's copy). Our
packager copied the raw file instead, so the entry the runtime reads,
`__wxAppCode__["<id>.json"].usingComponents`, stayed empty.

That entry is the only source both realms trust: `WAService.js` resolves a
route's components with `(__wxAppCode__[e + ".json"] || {}).usingComponents`
and `WAWebview.js` does the same while it recurses component dependencies.
With an empty map the service reported no components, so:

- `<nav-bar>` rendered as an unknown tag. Its slot children (the title, the
  balance) were laid out inline at the top of the page, above the status bar,
  with no `.nb` stylesheet and no `top`/`bar`/`total` data.
- `<x-icon>` was invisible: its `.ic` mask lives in the component WXSS that
  never applied, so the action grid showed empty grey squares.
- `<coin-logo>` and `<coin-row>` stayed empty, so price cards and the coin
  list collapsed to blank boxes.
- `custom-tab-bar` kept working, which pinned the blame on the map rather than
  on the bundle: the framework instantiates that one itself.

`src/code-json.ts` now produces the document a route publishes: the
app-level `usingComponents` and `componentPlaceholder` first, the route's
own entries second, and a relative app-level path rewritten from the project
root to the declaring file, exactly like the DevTools spread. `app-service.ts`
writes it into `__wxAppCode__` and `bundle.ts` emits the same document as
`<route>.json`, so the view realm and the service realm agree.

Bundles that were published before this change stay on the store, so the
Android and iOS service hosts also spread the app-level map into the code JSON
(`appComponentsSeedScript` in `WechatServiceHost.kt` / `.swift`). It has to run
*before* `app-service.js`: the base library reads `__wxAppCode__["<id>.json"]`
while that file evaluates, so a patch applied afterwards never reaches the
route (section 28). The seed creates `__wxAppCode__` when the host has not, and
each route's key is an accessor whose setter merges the spread map, so the
file's own `__wxAppCode__[key] = {}` lands as a merged document. The merge is
idempotent — a route's own entry wins — so a new bundle is untouched and an
old one is repaired at boot. The script mirrors `code-json.ts`; both were
checked against the same inputs, including the relative-path rewrite
(`components/nav-bar/index` reached from `pages/home/index` becomes
`../../components/nav-bar/index`).

Two packaging bugs surfaced while proving this against NOVAX:

- `collectAppServiceModules` scanned the Studio's `.qchat` build cache and
  inlined the previous `app-service.js` into the next one, nesting a whole
  bundle inside itself. Generated artifacts are now recognised by name wherever
  they live, and `.qchat` / `.qchat-bundle` are never scanned.
- The Node service host handed the base library Node's own typed arrays. The
  bundled core-js patches them in place (`TypedArray.prototype.constructor`),
  so a second service host in the same process threw "Cannot redefine property:
  constructor" while still booting `WAService.js`. A vm context owns its own
  intrinsics, as a page does on a device; the host no longer overrides them.

The proof is the compiled bundle, not a screenshot: booting the official
`WAService.js` against NOVAX's real sources (DevTools `wcc`/`wcsc`,
Base Library 2.25.3) reports component definitions for `nav-bar`, `x-icon`,
`coin-logo`, `coin-row` and the page. The old store bundle reports only the
page until the seed of section 28 runs, and then the same set.

## 26. The service realm's `Symbol`: why every `emit` threw "Target is not iterable"

Booting NOVAX under the Node service host logged
`Unhandled promise rejection <TypeError: Target is not iterable>` on every
`emit`. The trace ended in core-js' iterator helper, called from
`Promise.all`, with an array argument — an array that clearly *was* iterable
in the same realm. Instrumenting `getIteratorMethod` showed why: core-js'
`wellKnownSymbol("iterator")` was a polyfilled uid symbol
(`Symbol(Symbol.iterator)_2.ck2cp5451g`) while `Symbol.iterator` was
native, so no native array carried the key the helper looked up.

Core-js decides whether the runtime's `Symbol` is usable with
`Object(symbol) instanceof Symbol` (`is-symbol` in 3.15). The sandbox was
handing the base library **Node's** `Symbol`; `Object` belongs to the vm
context, so the wrapper it returned had the context's `Symbol.prototype` and
the check failed in the other direction too. Core-js installed its polyfill,
and every `Promise.all(nativeArray)` threw. This is the same class of bug as
the typed arrays in section 25: a host-realm intrinsic crossing into the
context. `Symbol` is no longer injected; the context owns it, as a device's
runtime does. A regression test asserts `Object(Symbol()) instanceof Symbol`
and that `[][Symbol.iterator]` exists, and it fails with `Symbol`
re-introduced.

## 27. `wx.setBackgroundColor`: the window behind the page

NOVAX calls `wx.setBackgroundColor` on every `onShow` with the light or
dark colour, wrapped in `try`/`catch`. The Base Library promisifies the
call, so a `fail not supported` answer becomes an unhandled rejection that no
`catch` can see, and WeChat really does paint the window behind the page with
it — visible on a bounce and, more importantly, during a theme switch, where
the previous theme's colour would otherwise flash through.

The API is now answered by the host instead of the generic failure branch:

- the Node host validates the literals (`#RGB` / `#RRGGBB`, with the
  top/bottom variants defaulting to `backgroundColor`), records the request
  in `host.appearance` and answers `setBackgroundColor:ok`;
- the Android bridge repaints the container and every live page
  (`WechatViewHost.setWindowBackground`), as does the iOS bridge
  (`backgroundColor` + `scrollView.backgroundColor`).

Booting NOVAX now produces no error logs at all: the service reports
`nav-bar`, `x-icon`, `coin-logo`, `coin-row` and the page, and
`appearance` holds `#F5F6F8` (the light theme's window colour).
## 28. The app-level `usingComponents` seed must run before `app-service.js`

Section 25's boot patch was in the wrong place. The Node harness never had that
patch — it boots `app-service.js` from source, where `src/code-json.ts` had
already merged the map — so nothing exercised the host snippet against a real
old bundle. Booting the *published* NOVAX bundle (`.qchat/build/bundle`, raw
`{}` page JSON) and then evaluating the exact Kotlin script produced the same
result as no patch at all: the service reported `pages/home/index` and nothing
else.

Instrumenting `va()` in `WAService.js` — `var n = (t[e + ".json"] ||
{}).usingComponents` — showed the call for `pages/home/index` happening while
`Script.runInContext(app-service.js)` was still on the stack, with
`t === window.__wxAppCode__` and the page's entry still `{}` even after the
patch had run. The base library reads a route's code JSON during the service
script's own evaluation, so anything that runs after `app-service.js` is too
late.

Seeding before `app-service.js` is not enough on its own. That file's preamble
starts with `var __wxAppCode__ = __wxAppCode__ || {}` — so an object created
earlier survives — but it then assigns `__wxAppCode__["<id>.json"] = {}` from
`src/app-service.ts`, which would overwrite the seed. The seed therefore
defines each route's key as an accessor whose setter merges the app-level map
into whatever is assigned: the preamble's assignment lands as a merged
document, and the base library's read sees the components. The merge stays
idempotent, so a bundle built with `src/code-json.ts` is untouched.

Both hosts now inject it before the Mini Program's service runs: a `<script>`
before `<script src="appServiceUrl">` on Android, and an `evaluate` before
`evaluate(appServiceSource, …)` on iOS. Two tests guard the timing without a
device. `test/app-components-seed.test.ts` reads the script out of both host
sources, boots a legacy bundle (its page JSON replaced by `{}`) and asserts
that only the page is reported without the seed and every component with it;
a second test fails if either host moves the seed after `app-service.js`. The
same script, extracted from the Kotlin host, repairs the real published NOVAX
v1.0.0 bundle: `nav-bar`, `x-icon`, `coin-logo`, `coin-row` and
`pages/home/index`, with no error logs.
## 29. A horizontal `scroll-view` locks to the base library's random height probe

With custom components rendering, the real NOVAX home page still laid out
wrong: the horizontal mover strip was one tall block (about 490 CSS px on the
device, the cards' content sitting in the top ~200 px) and pushed the list
below the fold. The card row is a `scroll-view scroll-x enable-flex` whose cards
have no height of their own, so nothing in the page's WXSS explained it.

Reproducing it needed the real view runtime, not a guess. A browser harness
(Brave over CDP, 390x844 @ DPR 3) mounts the same document `WechatViewHost`
serves - base stylesheet, compiled `app.wxml.js`/`*.wxss.js`, the registration
seed, `WAWebview.js`, then the page-init snippet - and replays the service ->
view publish stream recorded from a Node `createServiceHost` boot of the
published NOVAX bundle. Two harness bugs had to die first: the page-init
snippet was built with `.replace()` bound to the last string fragment (so
`$wxss` was never substituted, and the base library reported
`Unexpected identifier 'generateFunc'`), and the replay had to go through
`__qchatDeliver` rather than `WeixinJSBridge.subscribeHandler`.

Once the page mounted, the harness showed the culprit as an inline style:

```
<wx-scroll-view class="movers" scroll-x enable-flex>
  <div class="wx-scroll-view wx-scroll-view-flex" style="height: 7222px; overflow-y: hidden;">
```

`WAWebview.js` sizes a scroll-view by probing it. `_checkIsAutoHeight()` writes
`#wrap.style.height = 0`, compares the host's `offsetHeight` with its
border+padding, then writes `#wrap.style.height = (1e4 * Math.random() | 0) +
"px"` and checks whether the host followed. `_pageRerender()` then locks the
result: `wrap.height = content.offsetHeight + "px"`. `enable-flex` copies the
host's `display`/`align-items` onto `.wx-scroll-view`, `#main` and `#content`
(`align-items: inherit; display: inherit`), so `#content` - a flex item of
`#main` - stretches to the probed wrapper height, and the probe reads its own
random value back. The strip therefore locks to a random 0-10000 px, and every
card stretches with it (`align-items: stretch` inside the content row). The
device's 490 px and the harness's 7222/8700 px are the same bug with different
random draws.

A/B against the live base library, four 92 px cards injected into the content:

| view CSS | `#wrap` inline height | strip height |
| --- | --- | --- |
| none | `height: 8700px` | 8700 |
| guard | `height: 92px` | 92 |

The fix is one rule in the view document both hosts serve:

```css
wx-scroll-view[scroll-x] > div > div > div { align-self: flex-start !important }
```

`align-self` opts the shadow `#content` out of the stretch without touching the
`align-items` users set on the `scroll-view` (cards keep their own alignment),
so the wrapper always measures the cards. `test/view-host-layout.test.ts` reads
the `<style>` block out of `WechatViewHost.kt` and `WechatViewHost.swift`,
asserts both carry the guard, and fails if the two stylesheets drift apart.

## 30. A `type="2d"` `<canvas>` has no surface in a two-WebView host

With the scroll-view fixed, the NOVAX trade page laid out correctly and its
`<canvas type="2d" id="kline">` stayed blank. The page is ordinary 2d code:

```js
wx.createSelectorQuery().select('#kline').fields({ node: true, size: true }).exec(res => {
  const node = res[0].node
  node.width = res[0].width * dpr; node.height = res[0].height * dpr
  const ctx = node.getContext('2d'); ctx.scale(dpr, dpr); /* grid, candles, text */
})
```

The node is built by the base library (`Av()` in `WAService.js`) and the choice
is platform driven, so measuring the real service realm found the cause without
guessing. Booted as `android`/`ios`, the resolved node is the internal `wA`
class and `getContext('2d')` returns the **legacy `CanvasContext` (`dA`)** - the
2d calls queue `{method, data}` actions that only a native canvas would draw.
`Og` (MagicBrush) and `Vg` (Skia) need `NativeGlobal`, which does not exist in
the presence of a WebView. Booted as `devtools`, `Av()` returns `ov`, which
draws into a `<canvas>` in the **service** document - visible only where the
service and the view share one document, as in the WeChat IDE. Booted as
`windows`, `gv` needs `es.Z.getOffScreenCanvas` and no node is produced at all.

QChat always runs the service and the page in two WebViews, so neither path can
put a pixel on screen. What the view does support is the legacy action stream:
`wx-canvas` listens for `canvasActionsChanged` and replays `{method, data}`
actions onto its own `<canvas>` (`setWidth`/`setHeight`, `setFillStyle`,
`fillPath`, `setFont`, transforms, shadows), then answers
`wx.publish("onDrawCanvas", {errMsg, cid, canvasNumber})`. The base library
publishes exactly that stream from `Fs()` when the platform is
`devtools|windows|mac|mina` - that is how the IDE and desktop clients draw.

So `src/canvas-bridge.ts` teaches `type="2d"` canvases to speak the stream the
view already understands. It is service-side only, injected by
`buildAppServiceSource()` ahead of every user module, so every host (Android,
iOS, desktop, the Node probe) gets it with no host or view change:

1. `wx.createSelectorQuery` gets its prototypes instrumented - the base library
   returns a new object per call and puts `exec` on each prototype, so patching
   one real query is what sticks (assigning `wx.createSelectorQuery` is
   silently ignored: `wx` exposes its APIs through getters).
2. `exec(callback)` runs the page's results through `mapResults()`, which
   replaces `entry.node` with a shim that keeps `id`/`width`/`height`,
   `createImage`, `createPath2D`, `requestAnimationFrame` and implements
   `getContext('2d')` over the base library's own legacy encoder
   (`wx.createCanvasContext`). Sizing the node emits `setWidth`/`setHeight`.
3. Each task's recorded actions are published once as
   `canvasActionsChanged` with `reserve: true` (the page clears and scales the
   surface itself), addressed to the page's `__wxWebviewId__`, in the
   `{data, options}` envelope the base library's own publish helper sends - a
   view subscriber receives the inner `data`, and a bare object arrives as
   `undefined`.

Verification, end to end, on the real NOVAX bundle:

- Node `createServiceHost` (official 2.25.3 `WAService.js`, bundle app-service
  built by `buildAppServiceSource`) resolves the page's query to the shim and
  publishes 3 batches / 858 actions for one chart paint:
  `setWidth 1170`, `setHeight 1485`, `scale [3,3]`, `clearRect`, 198
  `strokePath`, 183 `fillPath`, 27 `fillText`, 6 `setLineDash`.
- The browser view harness replays that exact capture into the stock
  `wx-canvas`: the canvas becomes 1170x1485, 89,939 pixels are painted in 422
  colours (candle red `246,70,93`, green `14,203,129`, grid `234,236,239`), and
  the view answers all three `onDrawCanvas` publishes with an empty `errMsg`.

`test/canvas-bridge.test.ts` pins both halves: the assembled app-service
installs the bridge before the first user module, and a VM world with the base
library's query shape asserts the shimmed node, the sizing actions, the
per-task batching, the envelope and the webview addressing. The packaged
bundle test also asserts the shipped `app-service.js` carries the bridge.

The fix reaches a phone after the Mini Program is re-packaged (the Studio build
regenerates `app-service.js`) and reinstalled; the base library itself is
untouched.

## 31. Enter in the Market search: the base library fires `confirm`, the WXML never bound it

Report: on the NOVAX Market page the search box filters while typing, but the
keyboard's Enter / Search key did nothing.

Measured before touching anything. The page was rebuilt from the current source
with the installed DevTools `wcc` (`compileApp` in `src/compiler.ts`, the same
`wcc -d --split ... -gn $gwx` call the Studio uses), turned into the regular
browser harness for `pages/market/index`, and driven in Brave over CDP with
**trusted** key input (`Input.insertText`, then `Input.dispatchKeyEvent` with
`keyCode 13`). The view publishes:

- typing `btc` -> `SPECIAL_PAGE_EVENT { eventName: "onSearch", data: { type:
  "input", detail: { value: "btc" } } }`;
- Enter -> `vdSyncBatch { data: [[11, "<node>", "onSearch", { type:
  "confirm", detail: { value: "btc" } }]] }`.

So the base library does produce a `confirm` event: `_inputKeyUp` in
`WAWebview.js` fires it on `keyup` with `keyCode === 13`, with the same
`detail.value` the `input` event carries, on the same page-root node. Against
the bundled template (no `bindconfirm`) **no publish appears at all** - the base
library only publishes an event a node actually has a handler for, which is why
a missing binding is completely silent, on a real client too.

The service half was then measured in Node on the official 2.25.3 realm:
`getCurrentPages()[0].onSearch({ detail: { value: "btc" } })` sets
`kw: "btc"` and the rendered list goes from 12 rows to 1 (`BTC`). Handler,
transport and node id were never the problem - only the binding was missing.

The fix is in the Mini Program, not in the host. `pages/market/index.wxml`:

```xml
<input class="s-in" placeholder="Tìm coin (BTC, Ethereum...)" placeholder-class="ph"
       confirm-type="search" value="{{kw}}"
       bindinput="onSearch" bindconfirm="onSearch" />
```

`onSearch` already reads `e.detail.value`, so no JS changed, and
`confirm-type="search"` makes the IME show a search key instead of a plain
return. Deliberately **no** host-side key shim: pressing that key with no
`bindconfirm` does nothing on real WeChat either, so the host must not invent a
behaviour the platform does not have.

The fix reaches a phone after the Studio re-packages the Mini Program (which
regenerates `app.wxml.js` from the edited WXML) and it is reinstalled; the
runtime, the base library and the compiler are untouched.

## 32. `wx.showToast` / `wx.showLoading` / `wx.showModal` inside the page

With Enter searching, the next report was that placing an order still looked
dead: tap Buy, nothing happens, no message. The order really was rejected -
the account had no USDT - but the reason travelled through `wx.showToast`,
which neither host implemented. The dispatcher fell through to
`fail not supported`, the base library turned that into the `fail` callback,
and NOVAX only listens to `success`. Every result the app reports was
invisible for the same reason: orders placed, orders rejected, copy results,
the reset confirmation.

WeChat draws toasts and dialogs in native views **above** the page. A QChat
Mini Program is a WebView inside the Flutter app; there is no native layer
between the page and the host that the runtime owns, and adding one would
mean a second platform view whose lifetime has to track every page. So the
overlay is part of the page document: a fixed `#qchat-ui` element appended to
`document.body`, styled in plain CSS with QChat colours, driven by
`window.__qchatUI` (`toast`, `hideToast`, `loading`, `hideLoading`, `modal`).
The stylesheet lives in the same `<style>` block as the page reset and is
byte-identical between Android and iOS; `test/ui-layer.test.ts` pins that,
next to the existing style-parity test.

`wx.showModal` is the only one that needs an answer. The native host resolves
it in two steps:

1. `showModal` returns `null` to the base library, which keeps the caller's
   `success` callback pending - the same trick the camera and media APIs use.
2. The drawn card's buttons call `window.WeixinJSBridge.invoke('__qchatDialog',
   {callback, confirm, cancel})`, a private API on the existing bridge, so no
   new `@JavascriptInterface` / `WKScriptMessageHandler` case and no `Listener`
   change is needed. The dispatcher answers that id with
   `{errMsg:'showModal:ok', confirm, cancel}` in the **service** realm - the
   dialog was opened by page logic, so the id belongs to the service callback
   table, not the view's.

The overlay follows the app's theme: `wx.setBackgroundColor` stores the
luminance of the colour NOVAX reports on every `onShow`, and `data-theme` on
`#qchat-ui` picks the light or dark card. A modal always gets a dim mask that
swallows taps, like WeChat's; a toast and a loading tile stay non-blocking. Defaults are Vietnamese (Huỷ / Đồng ý), and `confirmColor` / `cancelColor` from the caller win when present.

The Node co-simulation host has no document, so it records the calls on
`host.overlays` and answers `showModal` as cancelled (`confirm: false,
cancel: true`) - nobody can tap in a headless realm, and leaving the callback
pending would hang the page logic a test is driving.

Also in this change: every remaining NOVAX input (Trade price and amount,
Funds amount and address, Transfer, Convert, wallet edit) now binds
`bindconfirm` next to `bindinput` with `confirm-type="done"`, so the keyboard's
done key commits the value and closes the keyboard instead of doing nothing -
the same missing binding §31 found on the Market search.

Verification: `pnpm --filter @qchat/miniapp-wechat-runtime test` (57 tests) and
`typecheck`; the NOVAX WXML recompiles with the installed `wcc`. The Kotlin
and Swift cannot be compiled in this workspace (no Android SDK, no macOS
toolchain), so the two hosts are kept honest by the source-level parity test.
Toasts reach a phone only in a new QChat APK; the input bindings reach it
after the Studio re-packages NOVAX.

## 33. The host dialog speaks the app's language, and paints above its mask

The first on-device screenshot of the new dialog showed two things the
Chromium probe had not: the buttons read WeChat's "取消" / "确定" instead of
Vietnamese, and the whole card looked washed out. Both were measured, not
guessed.

The labels are not ours to choose: the base library's `_showModal` fills the
optional fields before the call reaches the host, with `confirmText:"确定"`,
`cancelText:"取消"`, `confirmColor:"#576B95"`, `cancelColor:"#000000"` (dark:
`#7D90A9` / `#AAAAAA`), so `options.cancelText ? … : 'Huỷ'` never had a chance
to run and the blue confirm colour was overridden inline by WeChat's palette.
The overlay now compares each value with the library's own defaults
(`own(value, defaults)`) and ignores exactly those, so the card falls back to
Huỷ / Đồng ý and QChat's CSS colours. A dialog that passes its own text or
colour still wins, and both hosts carry the same character-for-character
mapping.

The washed card was a stacking and a colour bug, both visible in the probe
once it was fed the library's real option set: the card and its mask were two
absolutely positioned siblings with no `z-index`, and the dark rule that
dims every card button also matched `.ok`, so the primary action inherited
`#9aa4b2` and read as disabled. The CSS now pins `isolation:isolate` on
`#qchat-ui`, `z-index:1` on `.mask`, `z-index:2` and `opacity:1` on `.modal`,
and restores the accent in dark mode (`#5b8cff`).

Probe, with the base library's defaults injected (`ui-overlay2.html`, built
from the shipped Kotlin bytes): light card `rgb(255, 255, 255)`, buttons
"Huỷ" `rgb(90, 100, 114)` / "Đồng ý" `rgb(43, 108, 246)`; dark card
`rgb(35, 38, 47)`, confirm `rgb(91, 140, 255)`; a click posts
`__qchatDialog {callback:"cb7", confirm:true, cancel:false}`; `showCancel:false`
leaves one button. `test/ui-layer.test.ts` now pins the label mapping, the
`z-index` pair and the dark accent on both hosts.

Verification: `pnpm --filter @qchat/miniapp-wechat-runtime test` (60 tests)
and `typecheck`. Kotlin and Swift still cannot be compiled here; the phone
needs a new QChat APK for the overlay itself.
