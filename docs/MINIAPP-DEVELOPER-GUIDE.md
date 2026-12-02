# QChat Mini App developer guide

This guide is for authors writing a Mini App for QChat. A QChat Mini App uses
the native WeChat source format: `app.json`, `app.js`, `app.wxss`, one set of
`.wxml` / `.wxss` / `.js` / `.json` files per page, and JavaScript that calls
`wx.*` APIs. There is no TSX, no React, no `.japp` and no second UI framework.

The authoritative definitions are the TypeScript contracts in
`packages/miniapp-contracts/src` and the measured list in
[`docs/compatibility.md`](compatibility.md). Where this guide and the contracts
disagree, the contracts win and the guide has a bug.

**Status:** the format, compiler, runtimes and build pipeline are implemented
and tested in Node. App execution on a real phone, the OS permission prompts and
the device network stack are `UNVERIFIED`; see the last section.

## 1. Quick start

### Studio (recommended)

1. Open `apps/miniapp-ide` (`pnpm --filter @qchat/miniapp-ide tauri dev`) or
   install the CI build for your OS.
2. Create a project. Application id: lowercase dot or dash segments, starting
   with a letter (for example `com.example.counter`). The id is immutable.
3. Studio writes a minimal project (below) and opens it in Monaco.
4. Press **Ctrl+B** (or **F5**) to build. The bundled sidecar runs the real
   compiler and writes `.qchat/build/view.json`, `manifest.json` and a
   `.qxpkg`.
5. Open the Simulator. It runs the Service Runtime in Node and the View Runtime
   in a same-origin iframe over the real bridge.
6. Sign in through the Cloud panel to upload the source, queue a server build,
   download the built package and publish a release.

### Command line (CI or scripted)

The compiler is a library, not a global CLI. The Studio ships a stable sidecar
entry point; the same command works from a checkout:

```sh
node apps/miniapp-ide/src-tauri/resources/sidecar/build.mjs \
  --project path/to/app --app-id com.example.counter --version 1.0.0
```

Options: `--out <dir>`, `--version <semver>`, `--name <name>`,
`--min-runtime <semver>`, `--permissions camera,photoLibrary`. The command
prints one JSON result and exits `0` when it built, `1` for diagnostics and `2`
for a usage error. `--help` prints the usage block.

A local build produces the same `.qxpkg` the server worker produces: packages
are unsigned (ADR 042), and the verifier checks the archive structure, the
manifest and every file hash rather than a key. A package built in Studio can be
installed on a device without a server round trip.

### Minimal project

```
app.json
app.js
app.wxss
pages/index/index.wxml
pages/index/index.wxss
pages/index/index.js
pages/index/index.json
```

```json
{
  "pages": ["pages/index/index"],
  "window": { "navigationBarTitleText": "Counter" },
  "qxColorScheme": "light"
}
```

```js
// app.js
App({});
```

```js
// pages/index/index.js
Page({
  data: { count: 0 },
  onTap() {
    this.setData({ count: this.data.count + 1 });
  },
});
```

```xml
<!-- pages/index/index.wxml -->
<view class="page">
  <text class="count">{{count}}</text>
  <button type="primary" bindtap="onTap">Add one</button>
</view>
```

```css
/* app.wxss */
.page { display: flex; flex-direction: column; gap: 24rpx; padding: 32rpx; }
.count { font-size: 48rpx; font-weight: 600; }
```

## 2. Project layout

- A project **is** the package directory. Studio adds only `.qchat/`, which is
  local build output and simulator state, not part of the package.
- `project.config.json` stores `appId`, `projectId` and the permission
  declarations used by the next build, inside its `qchat` object. The file is
  the one WeChat tooling already uses, so a project folder also opens in WeChat
  DevTools; Studio preserves every key it does not own, and the compiler never
  ships the file in a package.
- A page route is a package-relative path without an extension, for example
  `pages/index/index`. It must be listed in `app.json` `pages`.
- Files are referenced by package-relative paths with `/` separators. Absolute
  paths, drive letters, backslashes and `..` are rejected.
- Images, fonts and other assets are shipped verbatim. They are only referenceable
  from the package; a network image must be fetched as data or rendered by the
  host, not referenced as an `<image src>` URL.

The compiler requires `app.js`, `app.json`, each declared page's `.js` and
`.wxml`, and generates `build/view.json`. `app.wxss` and a page's `.wxss` /
`.json` are optional.

## 3. `app.json`

Supported keys:

| Key | Meaning |
|---|---|
| `pages` | Non-empty array of routes. The first entry is the launch page. |
| `window.navigationBarTitleText` | Default package name and display title; an explicit `--name` wins. |
| `tabBar.list` | Tab pages. Each entry needs `pagePath`; `wx.switchTab` only accepts these routes. |
| `usingComponents` | App-wide custom component map, `{ "my-tag": "/components/card/card" }`. |
| `subPackages` (or `subpackages`) | Subpackage roots and their pages. Use one spelling, not both. |
| `qxColorScheme` | `light`, `dark` or `auto`. Default `light`. |

Only these keys are read. Other WeChat configuration keys are not implemented,
so the build does not invent behaviour for them; a config key that changes the
meaning of a page is either supported or absent. The WeChat theme keys
`darkmode`, `themeLocation` and `theme.json` are not part of this format; use
`qxColorScheme` instead.

`app.js` must call `App({...})`. A page module must call `Page({...})`; a
component module must call `Component({...})`.

## 4. App and page JavaScript

### `App(options)`

The runtime calls `onLaunch` and `onShow` at launch, `onHide` when the app is
hidden and `onError` when a runtime error occurs. `onUnhandledRejection` is part
of the contract but is not delivered in this runtime version. `getApp()` returns
the app instance; application state lives on that object.

### `Page(options)`

`data` is the initial page data. `Page` receives one argument on load: the query
object from the route (`/pages/item/item?id=7` gives `{ id: "7" }`), always
strings.

```js
Page({
  data: { id: "" },
  onLoad(query) {
    this.setData({ id: query.id || "" });
  },
});
```

The runtime delivers `onLoad`, `onShow`, `onHide` and `onUnload`. `onReady`,
`onPullDownRefresh`, `onReachBottom`, `onPageScroll`, `onResize`,
`onShareAppMessage` and `onTabItemTap` are declared in the lifecycle contract but
are not delivered in this runtime version; a page that relies on them must not
ship until they are. The status is tracked in `docs/compatibility.md`.

Every method on the `Page` object is copied onto the page instance, so `onLoad`
can call `this.refresh()` and a handler can call another method, exactly as on
WeChat. The lifecycle callbacks themselves are still read from the page
definition, so replacing a method on the instance does not change the definition.

### `setData`

`setData(patch)` merges into `this.data` using dot paths:

```js
this.setData({ "user.name": "An", count: this.data.count + 1 });
```

Values are cloned into the page data. A path segment named `__proto__`,
`prototype` or `constructor` throws. Once a page is open, `setData` posts the
update for the host to render; the first update after navigation carries the
whole tree and later updates carry only the changed operations.

### Navigation

`wx.navigateTo`, `wx.redirectTo`, `wx.reLaunch`, `wx.switchTab` and
`wx.navigateBack` operate on the declared page stack. `navigateTo` and
`redirectTo` accept a query string; `switchTab` does not and requires a
`tabBar.list` page. The stack holds at most 10 pages. An undeclared route is
`NAVIGATION_INVALID_ROUTE`, never a blank page.

`getCurrentPages()` returns the stack, bottom first; `getApp()` and
`getCurrentPages()` exist only inside the engine.

`<navigator>` is the declarative form and uses the same stack and rules:

```xml
<navigator url="/pages/about/about?from=home" open-type="navigate"
           hover-class="nav-hover">
  <text>About</text>
</navigator>
```

`open-type` is `navigate` (the default), `redirect`, `switchTab`, `reLaunch` or
`navigateBack` (with `delta`). `success`, `fail` and `complete` report the
navigation engine's real result. `target="miniProgram"` is not available, and a
tap that successfully leaves the page cannot deliver its own `success`/`complete`
to that page — use the destination page's lifecycle instead. See §1.3 of
[`docs/compatibility.md`](compatibility.md).

`<page-meta>` sets values for the current page only:

```xml
<page-meta background-color="#101010" root-font-size="16px"
           navigation-bar-background-color="#101010"
           navigation-bar-text-style="white" />
```

The page itself applies `background-color`, `page-style` and `root-font-size`;
`navigation-bar-background-color` and `navigation-bar-text-style` tint the system
status bar. QChat has no in-page title bar, so `navigation-bar-title-text` is
recorded but not drawn. A new page starts with no metadata; a stale update from
the page you left is ignored.

## 5. WXML

### Data binding

`{{ expression }}` may appear in text and in attribute values. The expression
language is not JavaScript and is never evaluated with `eval`. It supports:

- literals, identifiers, property and index access (`a.b`, `list[0]`);
- `!`, `-`, `+`, arithmetic, comparison, equality, `&&`, `||`, `?:`;
- array and object literals, including object spread;
- a call to a declared page WXS export only (`{{ m.format(x) }}`).

Assignment, `new`, function expressions, optional chaining and prototype access
are compile errors. A data value is always rendered as text or an attribute; it
cannot become markup or a handler.

### Directives

| Directive | Behaviour |
|---|---|
| `wx:if` / `wx:elif` / `wx:else` | Sibling chain; whitespace between branches is allowed. |
| `wx:for`, `wx:for-item`, `wx:for-index`, `wx:key` | Arrays and objects; `wx:key="*this"` or a property name. |
| `block` | Transparent wrapper; accepts control attributes, not style or events. |
| `template name` + `<template is="..." data="{{...}}"/>` | Page-local templates; `data` accepts object and spread form. |
| `<import src>` / `<include src>` | Package-confined; `import` is not recursive. |
| `<slot>` / `<slot name>` | Default and named slots in components. |
| `bind*` / `catch*` | Event binding; `catch` stops propagation. Capture-phase bindings are rejected. |

Two-way binding (`model:value`) is rejected with
`COMPILER_UNSUPPORTED_DIRECTIVE`, never ignored.

### Events

```xml
<button data-id="{{item.id}}" bindtap="onSelect">Open</button>
```

The handler name is resolved on the page; `data-*` values arrive lower-cased,
and the payload as `event.detail`. `input`, `textarea` and `picker` details
carry the value the control produced; `scroll-view` carries scroll offsets;
`image` carries `width`/`height` or an error.

The safe way to read `data-*` in this runtime is to accept both shapes:

```js
function datasetOf(event) {
  if (event && event.dataset) return event.dataset;
  if (event && event.currentTarget && event.currentTarget.dataset) {
    return event.currentTarget.dataset;
  }
  return {};
}
```

WeChat documents `event.currentTarget.dataset`, while the QChat service bridge
delivers the same map at the top level as `event.dataset`. Reading only
`currentTarget` works on WeChat but breaks here, so the samples use the helper
above.

Event handlers run in the Service Runtime, so a handler that reads the DOM or
expects a native event object will not work. Use `detail` and `dataset`.

### Components

P0 components: `view`, `text`, `image`, `button`, `input`, `scroll-view` and
the host-owned navigation bar. P1: `textarea`, `checkbox`, `checkbox-group`,
`radio`, `radio-group`, `switch`, `slider`, `picker`, `form`, `swiper`,
`swiper-item`, `navigator`, `page-meta`, tab bar and custom components. P2:
`video`, `canvas`, `map` and
`camera` are partial and draw in the WebView; each one lists its gaps in §1.3 of
the compatibility matrix. A component the runtime does not implement is still
rejected with `COMPONENT_UNSUPPORTED` rather than drawn as a blank element.

The full per-component property and event list, with status and linked tests,
is §1.3 of [`docs/compatibility.md`](compatibility.md).

## 6. WXSS

WXSS is CSS with three rules:

- `rpx` is resolved against the page width: `750rpx` equals the measured page
  width. It compiles to `calc(n * var(--qchat-rpx, calc(100vw / 750)))`.
- `@import "file.wxss";` is inlined at build time, confined to the package, with
  cycle detection.
- `@media (prefers-color-scheme: ...)` is rejected with
  `WXSS_UNSUPPORTED_FEATURE`, because it would follow the device theme rather
  than the app's `qxColorScheme`. Use `[data-theme="dark"]` instead.

The View Runtime writes `data-theme` and `color-scheme` on the page root:

```css
.card { background: #ffffff; color: #111111; }
[data-theme="dark"] .card { background: #111111; color: #f5f5f5; }
```

`var(--qchat-primary, #3b82f6)` is available for the host accent. A component's
own WXSS is scoped to its element, and `:host` targets that element.

## 7. WXS

WXS is a small script language for the view layer. It is compiled at build time
into a typed AST and interpreted in an isolated runtime; it has no access to the
bridge, the DOM, timers, host globals, `eval` or `Function`.

Supported: `var`, named functions, `if`, `for` / `for-in` / `while` /
`do-while`, `return`, `break`, `continue`, the usual operators, object/array
functions and literals, `getRegExp`, `console.log`, `module.exports` and a
literal `require`.

Rejected: `let`, `const`, `switch`, `try`/`catch`, `throw`, `new`, `this`,
`delete`, `void`, optional chaining, arrow functions, template literals,
regular-expression literals, classes, async/await, generators and spread.

WXS is page-only; a custom component may not declare it. Because page JavaScript
runs in the Service Runtime, a WXS event handler round-trips over `view.event`,
so its latency differs from WeChat. `ownerInstance.callMethod` is the only
component interaction.

## 8. Custom components

Declare the tag in `usingComponents`, either app-wide or in a page's `.json`:

```json
{ "usingComponents": { "my-card": "/components/card/card" } }
```

The component folder needs `card.wxml`, `card.js` and `card.json`, and the JSON
must set `"component": true`. Nested components are followed; a cycle is a
build error; a missing file is a build error.

```js
Component({
  properties: {
    title: { type: String, value: "" },
    count: { type: Number, value: 0, observer(next, previous) {} },
  },
  data: { open: false },
  observers: { "count, title"(count, title) {} },
  lifetimes: {
    created() {},
    attached() {},
    ready() {},
    detached() {},
  },
  methods: {
    toggle() {
      this.setData({ open: !this.data.open });
      this.triggerEvent("change", { open: this.data.open });
    },
  },
});
```

Supported: property types and defaults, property `observer`, the `observers`
map (including `**`), `methods`, `created`/`attached`/`ready`/`detached`,
`setData`, `triggerEvent`, default and named slots, and component-scoped WXSS.

Limitations: `ready` runs during mount (there is no separate layout phase);
`behaviors` are not implemented; `selectComponent`, `selectAllComponents` and
`createSelectorQuery` return null/empty/throw `API_UNSUPPORTED`; page-to-
component style isolation is not complete; `moved` and `error` lifetimes are
declared but not delivered.

## 9. Subpackages and npm

`app.json` may split pages into subpackages:

```json
{
  "pages": ["pages/index/index"],
  "subPackages": [
    { "root": "packages/account", "pages": ["pages/login/login"] }
  ]
}
```

Limits: 16 subpackages, 64 pages each, no nested roots, unique routes across the
app. The manifest's `pages` is the merged route table and `subPackages` is listed in
the manifest. An `independent` subpackage may not use `app.wxss`, app-level
`usingComponents`, files or literal `require`s outside its root; npm modules are
outside it.

Bare `require("pkg")` of a compatible CommonJS package is resolved at build time:
the compiler copies it under `npm/` and rewrites the require, so the runtime
needs no resolver. Node built-ins, native addons, JSON requires, dynamic requires
and two versions of one specifier are rejected. There are no Node globals on a
phone.

UniApp and Taro `mp-weixin` output is detected from `project.config.json`
(`miniprogramRoot`) and `package.json`, and the generated tree is built. Missing
output or `plugins` / `workers` / `functionalPages` is a build error.

## 10. Theme (`qxColorScheme`)

The Mini App decides its theme; the host never restyles a page. Declare it in
`app.json`:

```json
{ "qxColorScheme": "auto" }
```

- `light` and `dark` are fixed. The page never changes, even when QChat does,
  and it never receives a host theme event.
- `auto` follows the host's effective light/dark appearance. A change updates
  the page root's `data-theme` and `color-scheme` without a reload, losing no
  page state and running no `onLoad`.
- `qchat.setColorScheme({ colorScheme: "light" | "dark" | "auto" })` switches at
  runtime. The host owns the declaration and re-resolves the page.

A fixed-theme page receiving a host theme event is `THEME_EVENT_FORBIDDEN`; the
host guards it before sending. A `dark` declaration is the only way to draw a
dark page on a light phone.

## 11. `wx.*` API reference

Every API is WeChat-named. Callback style and Promise style are both supported
where the API is asynchronous; a synchronous API returns its value.

### Navigation and storage

| API | Status | Notes |
|---|---|---|
| `wx.navigateTo({url, success, fail, complete})` | Experimental | Declared routes only; query preserved; stack limit 10. |
| `wx.redirectTo` | Experimental | Replaces the top page. |
| `wx.switchTab` | Experimental | Requires a declared `tabBar.list` page; no query. |
| `wx.navigateBack({delta})` | Experimental | `delta` 1-100; the bottom page cannot be popped. |
| `wx.reLaunch({url})` | Experimental | Clears the stack. |
| `wx.setStorage`, `wx.setStorageSync` | Experimental | Per-app storage; 10 MB quota, 1 MB per value. |
| `wx.getStorage`, `wx.getStorageSync` | Experimental | Async missing key fails `API_FAILED`; sync missing key returns `""`. |
| `wx.removeStorage`, `wx.removeStorageSync`, `wx.clearStorage`, `wx.clearStorageSync` | Experimental | `clearStorage` clears this app only. |

### Network

| API | Status | Notes |
|---|---|---|
| `wx.request({url, method, header, data, dataType, responseType, timeout})` | Experimental | HTTPS only, allowlisted hosts only, default port 443, no credentials in the URL. Text response only. Default timeout 10 s, max 60 s, max response 10 MiB. |
| `wx.uploadFile` | Experimental | HTTPS + allowlist; returns a task with `onProgressUpdate` and `abort`. |
| `wx.downloadFile` | Experimental | HTTPS + allowlist; task object; sandbox path from the host. |
| `wx.connectSocket` | Experimental | WSS + allowlist; task with `onOpen`/`onMessage`/`onClose`/`onError`, `send`, `close`. |

Headers controlled by the host (host, cookie, content-length and similar) are
rejected. A request to a non-allowlisted host is `NETWORK_DOMAIN_REJECTED`; a
plain-HTTP request is `NETWORK_HTTPS_REQUIRED`.

### UI and system

| API | Status | Notes |
|---|---|---|
| `wx.showToast`, `wx.showModal`, `wx.showLoading`, `wx.hideLoading` | Experimental | Host-drawn; results are id-scoped. |
| `wx.showActionSheet` | Experimental | Returns `tapIndex`; `-1` means dismissed. |
| `wx.setNavigationBarColor` | Experimental | Developer-owned `#RRGGBB` colours. |
| `wx.setTabBarStyle` | Experimental | Requires a declared tab bar. |
| `wx.getMenuButtonBoundingClientRect` | Experimental | Synchronous; the rectangle the host measured. |
| `wx.getSystemInfoSync` | Partial | Documented fields only; `theme` is the resolved theme; the async form is not registered. |
| `wx.getWindowInfo`, `wx.getDeviceInfo`, `wx.getAppBaseInfo` | Not started | Not available yet. |
| `wx.onThemeChange` / `wx.offThemeChange` | Experimental | Listener stays inside the engine; the host sends a change only to a page that resolves to `auto`. |

### Device and identity

| API | Status | Notes |
|---|---|---|
| `wx.setClipboardData` / `wx.getClipboardData` | Experimental | `clipboardWrite` / `clipboardRead` permission; host adapter required. |
| `wx.chooseImage` / `wx.chooseMedia` | Experimental | `photoLibrary`/`camera`; `maxDuration` 1-60 s for video. |
| `wx.scanCode` | Experimental | `scanCode` permission; host scanner. |
| `wx.getLocation` | Experimental | `location` permission; `wgs84` / `gcj02`. |
| `wx.login` | Partial | Returns a short-lived, single-use QChat code and a per-app user id. QChat credentials are used, never WeChat's. The server-side code exchange is not part of this milestone. |
| `wx.createInnerAudioContext` | Unsupported | Registered but throws `API_UNSUPPORTED`; no audio surface yet. |
| `wx.getFileSystemManager` | Unsupported | Throws `API_UNSUPPORTED`. |
| `wx.requestPayment` | Unsupported | Payment is outside this platform. |

`qchat.setColorScheme` and the internal `qchat.task` driver are QChat-namespaced.
`qchat.task` is not an author API.

A host that does not implement an adapter answers `API_UNSUPPORTED`; there is no
silent success and no stub object. On the current Android/iOS host the device
bundle answers navigation and storage and the Dart shell answers `wx.showToast`;
the remaining device adapters are not implemented yet (ADR 039) and answer
`API_UNSUPPORTED`, so a real phone run of those APIs is `BLOCKED`, not
"working".

## 12. Limits and errors

| Limit | Value |
|---|---|
| Package | 32 MiB, 4096 files |
| Pages | 64 per app, 10 in the page stack |
| Source upload | 8 MiB ZIP |
| Bridge message | 1 MiB |
| Storage | 10 MB per app, 1 MB per value |
| `wx.request` timeout | 10 s default, 60 s maximum |
| `wx.request` response | 10 MiB |

Errors are codes from one registry (`packages/miniapp-contracts/src/errors.ts`).
The ones authors see most:

| Code | Meaning |
|---|---|
| `MANIFEST_INVALID`, `MANIFEST_VERSION_UNSUPPORTED` | The package manifest is malformed or from a newer format. |
| `PACKAGE_HASH_MISMATCH`, `PACKAGE_UNSAFE_PATH` | The package failed verification; nothing is installed. |
| `PACKAGE_TOO_LARGE`, `PACKAGE_FORMAT_UNSUPPORTED` | Size or format is outside the contract. |
| `THEME_INVALID_VALUE`, `THEME_EVENT_FORBIDDEN` | `qxColorScheme` is not `light`/`dark`/`auto`, or a fixed page received a host theme event. |
| `WXML_PARSE_ERROR`, `WXML_INVALID_DIRECTIVE`, `WXML_UNKNOWN_COMPONENT` | Build-time WXML diagnostics. |
| `WXSS_PARSE_ERROR`, `WXSS_UNSUPPORTED_FEATURE` | Build-time WXSS diagnostics. |
| `COMPONENT_UNSUPPORTED` | A registered component whose runtime status is `Unsupported` (none today), or a custom component with no template. |
| `NAVIGATION_INVALID_ROUTE`, `NAVIGATION_STACK_LIMIT` | A route is not declared, or the stack is full. |
| `API_UNSUPPORTED`, `API_PERMISSION_DENIED`, `API_INVALID_ARGUMENT`, `API_FAILED` | The call cannot run, the permission is not granted, the argument is wrong, or the adapter failed. |
| `NETWORK_HTTPS_REQUIRED`, `NETWORK_DOMAIN_REJECTED`, `NETWORK_TIMEOUT`, `NETWORK_RESPONSE_TOO_LARGE` | Network policy results. |
| `RUNTIME_SCRIPT_ERROR`, `RUNTIME_CRASH` | The app's script threw, or the engine stopped. |

`docs/MINIAPPS.md` describes the host-side consequences (telemetry, crash
reporting, install atomicity).

## 13. Build and publish

The server never compiles; the worker does. The path is:

1. `PUT /api/v1/projects/:id/source` with one `application/zip` body (at most
   8 MiB). It is inspected structurally before it is stored; the response
   carries the source `sha256`.
2. `POST /api/v1/projects/:id/builds` with `{ "version": "1.2.3" }`. The build
   pins the current source revision and is enqueued in Redis.
3. The worker compiles, verifies and stores the archive. `GET
   /api/v1/builds/:id` reports the state and any diagnostics; `POST
   /api/v1/builds/:id/retry` retries the same row.
4. `GET /api/v1/builds/:id/package` returns the metadata and a short-lived
   signed URL. `GET /api/v1/packages/:id` reads one package by id.
5. `POST /api/v1/apps/:appId/releases` publishes a version on a channel:

```json
{
  "channel": "stable",
  "versionId": "…",
  "rolloutPercent": 100,
  "note": "First release"
}
```

6. Roll back with `POST /api/v1/releases/:id/rollback`.

Channels: `stable`, `beta`, `canary`, `dev`. Only `stable` is served by the
public store. A `dev` release is the device-preview channel; open
`qchat://miniapp/<appId>?channel=dev` on the phone.

A partial rollout (`rolloutPercent` below 100) keeps the previous version
serving part of the users and requires a previous `PUBLISHED` version. Publishing
accepts `expectedUpdatedAt`; a mismatch is `RELEASE_CONFLICT`. A rollout change
and a rollback are audited like every other mutation.

Packages are unsigned (ADR 042). There is no signing service, no key file and no
rotation procedure: the worker stores the archive the compiler produced and the
device verifies the archive structure, the manifest and every file hash. The
build no longer has a signing failure mode.

## 14. Testing and debugging

- **Studio simulator.** Build (`Ctrl+B`), open the Simulator, navigate the
  declared routes, switch the host theme, toggle declared permissions and read
  the WXML/Data/Storage/API/Render inspector. It runs the real Service Runtime
  and View Runtime, but in a desktop WebView; it is **not** device evidence.
- **Compiler diagnostics.** Every diagnostic carries a code, a message and a
  file/line/column. Studio turns them into markers; the sidecar prints them as
  JSON. A diagnostic is never downgraded to a warning that ships.
- **Repository tests.** `pnpm test:miniapp` runs the contracts, compiler, runtime,
  view-web, device-host and test-harness suites. `pnpm check:miniapp` checks
  isolation and the generated assets. The examples in
  `packages/miniapp-examples-v2` are compiled and exercised by
  `@qchat/miniapp-test-harness`.
- **Engine differences.** Studio uses Node `vm`; Android uses QuickJS and iOS
  uses JavaScriptCore. `eval`/`Function` still exist in the native engines
  (ADR 019 §7), so "no dynamic code" is a Node property, not a device guarantee.
  Test on a device before depending on engine behaviour.

A test that needs a device, a deployed server or an OS prompt is not a pass until
it runs there. The repository records those as `UNVERIFIED` or `BLOCKED`.

## 15. What is not supported

- TSX/React, hooks, `@mna/qchat`, `.japp`, QuickJS inside the Flutter process,
  `__qchatNative`, and the legacy `/api/miniapps/*` surface. They were removed;
  see [`docs/qapp-removal.md`](qapp-removal.md).
- `canvas`, `map`, `camera`, `wx.requestPayment`, `wx.createInnerAudioContext`,
  `wx.getFileSystemManager`, `behaviors`, `model:value`, capture-phase events,
  `prefers-color-scheme`, `darkmode`/`themeLocation`/`theme.json`.
- Selector queries, component `moved`/`error` lifetimes, and full page-to-
  component style isolation.
- Calling the DOM, host globals, Node modules or the network without the
  allowlist from page JavaScript.

If you need a missing control, use a `wx-*` component that exists or draw it
with `view`/`text`/`image`. Do not add a second UI framework.

## 16. Examples

- `packages/miniapp-examples-v2/qchat-hello` - pages, navigation, storage,
  `wx:for`, `wx:if`, events and a toast.
- `packages/miniapp-examples-v2/qchat-components` - a custom component with
  properties, observers, slots, events and component WXSS.

The repository test harness compiles both and runs them through the real service
and view runtimes, which is the fastest way to see the expected behaviour of a
feature before a device run.

## Verification status

The format and Node runtimes are `VERIFIED` by `pnpm test:miniapp` and the
compiler tests. A green CI build is `VERIFIED` for "builds" only. Running this
guide's app on Android or iOS, the OS permission prompts, the real WebView
rendering and the device network stack are `UNVERIFIED`, and `BLOCKED` when no
device is available. The App Store release is `BLOCKED` on owner access.
