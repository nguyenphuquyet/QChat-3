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

## 6. Known host gaps (next integration items)

These are observed failures, recorded so they are not mistaken for working:

- **API result shape.** `hostBridge.invoke` currently answers every API with
  `{ errMsg }`. Base Library APIs that destructure `{ data }` from the native
  result throw
  `MiniProgramError: Cannot destructure property 'data' of 'r' as it is undefined`
  (`WAService.js:1:1153924`). Fixing this means the native host must return
  API-shaped payloads, not just an `errMsg`.
- **Native capabilities.** No real network, storage or media implementations are
  wired yet; only the framework bootstrap probes are answered.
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
