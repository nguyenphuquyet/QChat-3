# ADR 045 — The compat project drives parity fixes, not a second runtime

- **Status:** ACCEPTED
- **Date:** 2026-12-03
- **Related:** ADR 013 (WXS), ADR 015 (API host and registry), ADR 020 (P2
  components), ADR 044 (`page-meta` and `navigator`), `STATUS.md` §22.40

## Context

The external `wx-compat-test` project is the acceptance input: 14 pages that
exercise WXML/WXSS/WXS, the JavaScript language surface, components, navigation
and the `wx.*` APIs against the pinned base library. Running it found defects the
unit suites had not covered:

- a `require()` captured by a callback resolved from whichever module ran last,
  not from the module that defined the callback;
- selector-query nodes did not chain, so `wx.createSelectorQuery().select(...)
  .boundingClientRect().exec(...)` threw before `exec`;
- WXS rejected ordinary automatic semicolon insertion and the documented
  `getDate`/`Number`/`String`/`Boolean` surface;
- WXSS rejected `@media (prefers-color-scheme: ...)`, which the theme contract
  already expresses as `[data-theme]`;
- capture-phase events, `Behavior()`, a page's `.json` config and several
  system/runtime APIs were absent or stale in the registry;
- the Node engine lacked `structuredClone`/`queueMicrotask`;
- the async conformance probe stopped at the build and never waited for a page's
  own asynchronous cases.

None of these need a second renderer, a native view, a second navigation stack
or a relaxed compiler. They are parity gaps inside the existing WebView-first
architecture.

## Decision

1. Keep one runtime and one validation surface. A defect is fixed where WeChat
   defines the behaviour, not special-cased for the compat project; test pages
   are never modified and their failures are not re-labelled `EXPECTED_FAIL`.
2. Module loading binds `require` to its defining module. A callback keeps the
   `require` of the module that created it, so resolving `./dep` never depends
   on a global "current module".
3. `NodesRef` methods return the query, as in WeChat. `select`, `selectAll` and
   `selectViewport` plus `fields`, `boundingClientRect`, `scrollOffset` and
   `node` all chain into one `exec()`. A failed node query resolves `null` for
   that node and still runs the other callbacks.
4. WXS follows the WeChat grammar for automatic semicolon insertion and the
   restricted `return` newline, and exposes `getDate` with the documented
   getters/setters plus `Number`/`String`/`Boolean` conversions. It still has no
   `eval`, bridge, DOM, timers or host globals.
5. `@media (prefers-color-scheme: dark|light)` compiles to
   `[data-theme="dark|light"]`. A block without a value stays a
   `WXSS_UNSUPPORTED_FEATURE` error. The theme still belongs to the host
   (ADR 006).
6. `capture-bind`/`capture-catch` are stored as `capture:<type>` bindings and
   dispatched in the capture phase before the bubble binding on the same
   element. `wx:for` accepts a string as WeChat does.
7. `Behavior()` composes into `Component()`: data, properties and methods merge
   with the component winning over later behaviors and later behaviors winning
   over earlier ones; lifetimes and observers compose. Nested behavior lists are
   merged once per chain.
8. A page's `.json` is parsed, carried as `page.config` and its
   `usingComponents` is honoured at build time. Window keys are recorded and,
   since PHASE 3, drive the WebView-drawn navigation bar; the app-level tab bar
   from `app.json` is likewise drawn inside the WebView by the chrome controller
   (text/icons/colours/badge/red dot, `onTabItemTap`, and the `wx.*TabBar*`
   control APIs). The page background (`window`/page colours, overscroll colours
   and text style, `wx.setBackgroundColor`/`wx.setBackgroundTextStyle`) is part
   of the same WebView-drawn chrome, together with the pull-down refresh
   indicator (`enablePullDownRefresh`, the touch gesture and
   `wx.startPullDownRefresh`/`wx.stopPullDownRefresh`). The toast and loading
   overlays (`wx.showToast`/`wx.hideToast`/`wx.showLoading`/`wx.hideLoading`)
   are the same kind of chrome: the device host answers the API in the same turn
   and pushes an `overlay` `view.command`, the WebView draws it above the page
   tree, and a page transition clears it. The modal and action-sheet dialogs
   (`wx.showModal`/`wx.showActionSheet`) are chrome with a tracked answer: the
   host pushes the `overlay` command and keeps the page call pending until the
   WebView replies through `__qchatViewCommand`; a dismissed sheet fails with
   `API_CANCELLED` and a page transition fails a pending dialog with
   `VIEW_COMMAND_FAILED`. Route events are engine state, not chrome: the host
   fires `wx.onBeforeAppRoute` before it loads the target module or touches the
   stack, so `wx.rewriteRoute` can replace the path/query synchronously (once per
   event, never for `navigateBack`, `switchTab` only to a tab page, undeclared
   routes refused); the engine then fires the page load/unload pairs around the
   page lifecycles and `wx.onAppRoute`/`wx.onAppRouteDone` after the change, all
   carrying one `routeEventId`. The confirm-before-leaving dialog is the same
   chrome with a tracked answer: `wx.enableAlertBeforeUnload` stores the question
   per page, and every back (nav-bar arrow, system gesture, `wx.navigateBack`, the
   `navigateBack` navigator) asks through the WebView modal before the back runs,
   while forward navigation never asks. The return-home affordance lives in the
   same bar: `view.chrome` carries `home`/`homeRoute`, a tap reLaunches through
   the navigator channel to the entry route, and `wx.hideHomeButton` hides it for
   the calling page. Fonts are the WebView's too: `wx.loadFontFace` forwards a
   `font` command, the WebView loads the file with `FontFace`, adds it to
   `document.fonts` and answers only once it is ready (or says `API_FAILED` /
   `API_UNSUPPORTED`), and only the `webview` scope is accepted. Exiting is the
   Dart host's close: `wx.exitMiniProgram` is accepted from a tap only and the
   page call resolves after the Mini App screen is popped. There is still no
   Flutter/Material title, tab bar, background, pull-down, toast, loading, modal,
   action-sheet, back-confirm, home-button or font surface (ADR 041/044 and the
   ADR 044 amendments).
9. The system/runtime surface is implemented against host-measured values:
   `getSystemInfo(Async)`, `getDeviceInfo`, `getAppBaseInfo`, launch/enter/account
   info, storage info, battery/network/settings, `canIUse`, `nextTick`,
   `createAnimation`, base64 helpers, intersection/media-query observers, page
   scroll/pull-down and `updateManager`/`performance`/log managers. A host that
   cannot measure a value leaves it unsupported rather than guessing.
10. Conformance gets an asynchronous probe. `runRuntimeConformance` builds,
    launches and settles every declared page, then extracts the page's own
    `results` array and `PASS:`/`FAIL:` state strings. The synchronous
    `runConformance` remains for a build-only gate. The CLI's `--run` flag uses
    the async probe; the Node host supplies a simulated 390x844 capsule, battery
    and system info, and says so in the report.
11. Status triage follows the schema, not the count. A WeChat-client-only API
    (`showShareMenu`/`updateShareMenu`, the copy-link listeners,
    `onUserTriggerTranslation` and friends, the sticker/inquiries/real-name and
    half-screen journeys, `setTopBarText`) is `UNSUPPORTED`; a PC-only surface or
    a client-owned resource (window APIs/PiP, capsule layout events,
    `loadBuiltInFontFace`) is `BLOCKED` `PLATFORM_LIMITATION`; share-to-chat and
    the payment-adjacent automatic-repayment signing stay `DEFERRED`.
    `wx.restartMiniProgram` is not triaged away: it stays `MISSING` until the Dart
    host can rebuild the engine.

## Consequences

- `wx-compat-test` builds and runs: 92 PASS, 2 FAIL, 0 MISSING, 0 TIMEOUT,
  0 SKIP. The two FAILs are the honestly unsupported `createInnerAudioContext`
  and `getFileSystemManager`, which throw `API_UNSUPPORTED` instead of returning
  a stub.
- Component and language coverage is measured by the pages that use it, not by
  a percentage. Rows in `docs/compatibility.md` link the unit test that pins the
  behaviour; the conformance report is an additional observation.
- APIs outside the registry remain product scope, not runtime defects. The
  probe reports them as `MISSING`, never as a pass.
- The Node host has no layout and no real components, so intersection ratios and
  media queries are zero/false there. The WebView remains the geometry authority
  and device verification stays `UNVERIFIED` until the APK is rebuilt.
- `wx-compat-test` is an external, untracked input. It is never edited to make a
  run green.
