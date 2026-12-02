# QChat Mini Apps

QChat Mini Apps are third-party apps written in the native WeChat source format
(WXML, WXSS, WXS and JavaScript), built into a `.qxpkg` package and run
inside QChat on Android and iOS. A Mini App never runs as a Flutter widget and
never shares QChat's process: its logic runs in an isolated JavaScript engine,
its UI is drawn by the system WebView, and the two talk over a typed bridge.

This document describes the platform as implemented. The exact feature status
of every WeChat API, component and syntax form is measured in
[`docs/compatibility.md`](compatibility.md); there is no second, optimistic list
here.

**Status:** the platform is implemented and its build, contract and Node tests
are green. A real-device run of a third-party app, the OS permission prompts and
the production release App Store build are not verified; see
[Verification status](#verification-status).

## Pieces

| Piece | Location | Role |
|---|---|---|
| Contracts | `packages/miniapp-contracts` | Manifest, APIs, components, lifecycle, theme, permissions, errors, WXS and renderer types. One source for the compiler, the runtimes and this document. |
| Compiler | `packages/miniapp-compiler` | Compiles WXML, WXSS and WXS once at build time, produces `build/view.json` and writes the `.qxpkg`. |
| Service Runtime | `packages/miniapp-service-runtime` | Runs `app.js` and page/component scripts in an isolated engine, owns page data, `setData`, navigation and the `wx.*` policy. |
| View Runtime | `packages/miniapp-view-runtime`, `packages/miniapp-view-web` | Draws the typed render tree as `wx-*` web components in the WebView; sends input events back. |
| Device host | `packages/miniapp-device-host` | The on-device bundle: one script that boots the Service Runtime, answers host requests and drives timers. |
| Native WebView | `packages/qchat_miniapp_webview` | Android/iOS WebView origin, CSP, channel and teardown for the page. |
| JS engine | `packages/qchat_miniapp_quickjs` | QuickJS on Android and JavaScriptCore on iOS behind one Dart interface. |
| Mobile host | `apps/mobile/lib/features/miniapps_host` | Launch, install, verify, per-app storage, telemetry, crash reporting and the Flutter screen that hosts the WebView. |
| Mobile store | `apps/mobile/lib/features/miniapps_store` | Store, detail, install/update, library, favorites, recents and cache over `/api/v1`. |
| Server | `apps/server/src/modules/v1` | Apps, projects, builds, packages, versions, releases, store, permissions, compatibility, analytics, crashes, audit and admin. |
| Studio | `apps/miniapp-ide` | Desktop IDE: WXML project editing, real compiler, simulator, cloud builds and releases. |

A full source-to-screen path is:

```
source ZIP -> server project -> Redis build queue -> build worker
  -> compiler (WXML/WXSS/WXS -> build/view.json, manifest.json, .qxpkg)
  -> immutable artifact
  -> release on a channel -> store download -> phone install -> launch
  -> Service Runtime (JavaScript) <-> bridge <-> View Runtime (WebView)
```

## Execution model

- **Service Runtime.** Mini App JavaScript evaluates in an isolated engine with
  no host globals. It provides `App`, `Page`, `Component`, `getApp`,
  `getCurrentPages`, `setData` and the `wx.*` wrappers. The engine is Node `vm`
  in Studio and tests, QuickJS on Android and JavaScriptCore on iOS.
- **View Runtime.** Every tag in WXML is compiled to a typed render node and
  drawn as a `wx-*` custom element. A data value is set as text or an
  attribute; it can never become HTML, an element name or a handler. Only
  `wx-*` tags are renderable, and only registered components compile.
- **Bridge.** One versioned envelope (`qchat.miniapp.bridge/1`) carries
  requests and responses between the two runtimes. Every message is bound to an
  app id, session and page id, limited to 1 MiB, and only allowlisted methods
  are dispatchable. A foreign or stale message is rejected, not retried.
- **First paint and updates.** The first render of a visible page is a whole
  tree; every later `setData` sends only the operations that changed. A
  monotonic `seq` makes a stale payload ignorable.
- **Host.** The Flutter app owns installation, storage directories, telemetry,
  crash reporting and the lifecycle transitions. It renders no page content
  itself; it hosts the WebView and the engine.

The trust boundary is the package. Nothing in a package is executed before the
manifest is parsed, every file hash checked and the `minRuntimeVersion` gate
passed. Packages are unsigned (ADR 042); provenance rests on the store and the
build worker, not on a per-package key.

## Package format `.qxpkg`

A `.qxpkg` is a ZIP with a `manifest.json` at the root:

```
app.json            page list, window/tabBar, qxColorScheme
app.js              App({...})
app.wxss            global styles (optional)
pages/index/index.wxml|.wxss|.js|.json
components/...      custom components (optional)
build/view.json     compiled WXML/WXSS bundle read by the device
manifest.json       metadata and file hashes
assets/ or any packaged image/font/media file
```

The manifest names `appId`, `version`, `name`, `minRuntimeVersion`, the entry
route, all pages (including subpackages), declared permissions, `qxColorScheme`
and one SHA-256 plus size for every other file. Packages are unsigned (ADR 042):
there is no signature object and no `keyId`. A legacy `signature` key in an old
manifest and a legacy `signature.ed25519` entry are accepted and ignored, so
archives built before ADR 042 still install.

Limits enforced by the contracts and verifier:

| Limit | Value |
|---|---|
| Package size | 32 MiB |
| Files per package | 4096 |
| Pages per app | 64 |
| Page stack depth | 10 |
| Bridge message | 1 MiB |

The device reads `build/view.json`, never WXML or WXSS source. Source files stay
in the package for traceability and rebuilds; the compiler is never shipped to
a phone.

The build worker compiles the archive and stores it directly; there is no
separate signing step and no key material anywhere in the pipeline (ADR 042).

## Lifecycle

The host moves an app through `created -> launching -> running -> hidden ->
closing -> closed`; an unexpected stop is `crashed`, from which only `closing`
and `closed` are valid. Each page moves through `created -> loading -> ready ->
hidden -> unloaded`. `App`, `Page` and `Component` register lifecycle callbacks
as options, never as `wx.*` functions:

- `App`: `onLaunch`, `onShow`, `onHide`, `onError`, `onUnhandledRejection`.
- `Page`: `onLoad`, `onShow`, `onReady`, `onHide`, `onUnload`,
  `onPullDownRefresh`, `onReachBottom`, `onPageScroll`, `onResize`,
  `onShareAppMessage`, `onTabItemTap`.
- `Component`: `created`, `attached`, `ready`, `moved`, `detached`, `error`.

A callback the runtime does not implement is reported, not silently dropped.

## Server surface

Every Mini App route lives under `/api/v1` and answers a
`{data, requestId}` / `{error: {code, message, details}, requestId}` envelope.
Authentication is a normal QChat session. The legacy `/api/miniapps/*` surface
was removed in M11; an old URL is a 404.

| Area | Routes |
|---|---|
| Developer session | `POST auth/developer/session`, `POST auth/developer/refresh` |
| Profile and team | `GET/PATCH developers/me`, team member and invitation routes |
| Apps | `GET/POST apps`, `GET/PATCH apps/:appId`, `POST apps/:appId/transfer` |
| Projects | `GET/POST apps/:appId/projects`, `GET/PATCH/DELETE projects/:id`, `PUT projects/:id/source` |
| Builds | `GET/POST projects/:id/builds`, `GET builds/:id`, `POST builds/:id/cancel`, `POST builds/:id/retry` |
| Packages | `GET builds/:id/package`, `GET packages/:id` |
| Versions | `GET apps/:appId/versions`, `GET/PATCH versions/:id` |
| Releases | `GET/POST apps/:appId/releases`, `POST releases/:id/rollback` |
| Store | `GET store/apps`, `GET store/apps/:appId`, `GET store/apps/:appId/download` |
| Permissions | `GET permissions/catalog`, `GET/PUT apps/:appId/permissions` |
| Analytics and crashes | `POST analytics/events`, `GET apps/:appId/analytics`, `GET apps/:appId/crashes`, `GET crashes/:id` |
| Compatibility | `GET compatibility`, `GET compatibility/:runtimeVersion` |
| Audit and admin | `GET audit`, `GET audit/:id`, operator `admin/*` routes |

A source upload is one `application/zip` body of at most 8 MiB, validated
structurally before it is stored. A build pins the source revision, writes a
job and enqueues its id; with Redis unavailable the request fails `503
QUEUE_UNAVAILABLE` instead of leaving a `QUEUED` row nothing will pick up. The
API never compiles.

A version is created by a successful build, never by a route. `PATCH
/versions/:id` edits release notes or revokes the version once, and a
revocation requires a reason.

### Channels and the store

A release is the pointer a host resolves per `(app, channel)`. Channels are
`stable`, `beta`, `canary` and `dev`. `dev` is the device-preview channel: the
phone opens `qchat://miniapp/<appId>?channel=dev`. The public store projection
serves only `stable`; a dev release cannot leak into the listing.

`rolloutPercent` is 1 to 100. Below 100 the previous version keeps serving the
rest of the users, and the rollout requires a previous `PUBLISHED` version. A
rollback takes no version: it promotes the release's own previous version to
full rollout. Publishing is optimistic: an `expectedUpdatedAt` mismatch is
`RELEASE_CONFLICT`, never a silent overwrite. Every change appends
`MiniAppReleaseEvent` (`PUBLISH`, `ROLLOUT`, `ROLLBACK`).

`GET store/apps/:appId/download` returns the package view from the manifest,
the exact `sha256` and size, and a short-lived signed URL.
A suspended or revoked app is `APP_NOT_FOUND`; the store never confirms that a
hidden app exists.

## On the phone

- **Store.** The Mini Apps route lists published apps with a stable release,
  opens a detail with the permission disclosure, compatibility fields and
  release channel state, and separates Installed, Updates and the local library.
- **Install and update.** The detail screen downloads through the signed URL
  with a bare HTTP client, because the QChat bearer must never travel to the
  storage host. It checks the declared size and `sha256`, then
  `MiniAppInstaller` re-verifies every file hash, the paths and the runtime gate
  and writes the version atomically. A failure at any stage leaves
  the previous version in place. A download/manifest disagreement is
  `DOWNLOAD_MISMATCH`.
- **Library.** The installer owns the package bytes. One atomically written
  `miniapps/library.json` index records the visible state (version,
  fingerprint, size, last opened, favorite, last advertised version). When it
  is missing or corrupt, the library rescans the installer directories and
  rebuilds every entry its `install.json` marker proves. Favorites and recents
  are local to the device; no server route stores them.
- **Telemetry.** Six events are sent: `open`, `launch_success`,
  `launch_failure`, `download_failure`, `update_failure`, `runtime_error`.
  Package identity is `(appId, version, sha256)`, where `sha256` is the
  installed package digest. Events are buffered (at most 20), flushed on start,
  close and to the background, and the batch is dropped on the first failure
  instead of retrying forever. No user content is sent.
- **Crashes.** `FlutterError.onError` is chained and restored on uninstall, and
  `main()` guards the zone. A report carries fixed codes (`FLUTTER_ERROR`,
  `ZONE_ERROR`), an empty stack and no user content.
- **View.** A Mini App is a fixed canvas. The host document declares
  `maximum-scale=1, user-scalable=no` and `touch-action: pan-x pan-y`, Android
  sets `setSupportZoom(false)`, and iOS disables the WKWebView pinch recognizer
  and pins both zoom scales to 1. Two fingers pan the page; they never zoom it.
  The document scrollbar belongs to the app, not to a page: Android disables the
  WebView's scrollbars, iOS hides the scroll indicators, and the host document
  hides the `html`/`body` CSS scrollbar (`scrollbar-width` and
  `::-webkit-scrollbar`). A component keeps its own: `scroll-view` follows
  WeChat and shows its bar unless the app passes `show-scrollbar="{{false}}"`,
  and `swiper`/`picker-view` hide theirs on their own.
- **Components.** Each `wx-*` component builds its shadow content first and
  attaches its stylesheet last, because a component's own `build` replaces that
  content with `innerHTML`. The `:host` rules in that sheet are what make
  `wx-view` a block box with `border-box` sizing and `wx-text` an inline box, so
  a component without it lays out as an unknown inline element and ignores the
  page's padding (`STATUS.md` §22.32).
- **Navigation.** One WebView draws the whole page stack. `wx.navigateTo`
  renders the new page as a full tree bound to its own page id, and
  `wx.navigateBack` first removes the popped tree and then repaints the page
  that becomes visible; a page change never reloads or closes the view
  (`STATUS.md` §22.35).
- **Stylesheet.** Each compiled page's `css` is the app WXSS followed by that
  page's WXSS and its components, so it is not interchangeable between pages.
  The host injects the entry page's sheet before the view starts, and every tree
  that starts a page carries that page's sheet; the view rewrites the single
  `<style id="qchat-page-style">` element before the tree paints. Without this a
  second page drew with the entry page's rules, which on the phone lost the
  detail page's sticky `.nav` and its `display:flex` rows (`STATUS.md` §22.36).

The on-device Service Runtime answers `wx.showToast`; every other host API is
`API_UNSUPPORTED` until its device adapter ships (ADR 039). A phone shows a real
page only when the WebView, engine and adapter path for that app exists; the
Studio simulator is not device evidence.

## Studio

`apps/miniapp-ide` is the desktop IDE. A project *is* the WXML package folder
(`app.json`, `app.js`, `app.wxss`, pages under `pages/*`); Studio keeps its own
metadata in the `qchat` object of `project.config.json` (`appId`, `projectId`,
permission declarations) and writes `.qchat/build/` artifacts. Build runs the
real compiler through a bundled sidecar and writes `build/view.json`,
`manifest.json` and a `.qxpkg`.
The simulator runs the Service Runtime in Node and the View Runtime in an
iframe over the same bridge a device uses. The Cloud panel signs in to
`/api/v1`, uploads a source ZIP, queues builds, downloads the built package,
publishes releases and shows the dev-channel deep link.

See [`apps/miniapp-ide/README.md`](../apps/miniapp-ide/README.md) for the
project and simulator contract.

## Developer documentation

The API surface, WXML/WXSS/WXS subset, component reference and build/publish
workflow for app authors are in
[`docs/MINIAPP-DEVELOPER-GUIDE.md`](MINIAPP-DEVELOPER-GUIDE.md). Start there to
write an app; come back here for the platform boundary.

## Compatibility and verification

`docs/compatibility.md` is the measured matrix. Each entry is `Not started`,
`Supported`, `Partial`, `Unsupported` or `Experimental`, and `Supported` or
`Partial` requires a linked test. It also records the device-dependent items:
Theme behaviour, performance targets and the OS permission prompts are
`BLOCKED` until a real device run.

## Verification status

- The contracts, compiler, service runtime, view runtime, device-host bundle and
  test harness are covered by `pnpm test:miniapp`; `pnpm check:miniapp` checks
  module isolation, the WebView assets and the service-host bundle.
- The server suites `tests/v1-*.test.ts` exercise the `/api/v1` handlers in
  process; a deployed server, PostgreSQL, Redis and S3 are `BLOCKED` on
  production access.
- A green CI build is `VERIFIED` for "builds" only. `pnpm typecheck` and the
  tests are `VERIFIED` for the code paths they run. Any "runs on a phone" claim
  is `UNVERIFIED` until a real device run, and it is `BLOCKED` when no device is
  available. The production release, TestFlight/App Store submission and a real
  `/api/v1` download are `BLOCKED` on owner access.

The legacy QApp system (TSX, `.japp`, QuickJS-in-Flutter, `/api/miniapps/*`) is
removed. [`docs/qapp-removal.md`](qapp-removal.md) records every removed item
and the proof for it.
