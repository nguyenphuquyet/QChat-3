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
   `usingComponents` is honoured at build time. Window keys are recorded but not
   drawn, because the session has no title bar (ADR 041/044).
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

## Amendment 2026-12-06: what "parity" means for `__wxAppCode__`

The view host must publish the same `__wxAppCode__` map the DevTools page frame
publishes before it loads `WAWebview.js`. That map is keyed by a route and it is
what `WAWebview.js` consults (`usingComponents`, component WXML, component
WXSS). A route's presence in that map is decided by `$gwx`, not by a file on
disk: the compiler fuses every template into one `app.wxml.js` and never writes
a per-route `.wxml`.

Gating registration on `<route>.wxml` therefore disabled the whole map on both
platforms, and a Mini Program that renders correctly in DevTools degraded to raw
inline markup on device: no custom components, no cover art, no tab bar. The
host now calls `$gwx("./<route>.wxml")` and registers the key only when it
returns a function, and always publishes the real `<route>.json`. This is the
parity rule: the map is derived from the compiled bundle, never from a source
tree layout. `registrationScript` is a pure function with XCTest and Kotlin JVM
coverage, and `app-service.ts` follows the same rule for the service realm.

## Amendment 2026-12-06 (2): the view→service SYNC is part of the handshake

Every webview is a client of `WAService.js`'s message channel. The service only
delivers to ids it has registered, and it registers one from the `jsbridge:SYNC`
subscription (`addClient`), which also flushes the publishes queued for that id
while it was unknown. `WAWebview.js` publishes that SYNC from the page itself
with `id: undefined` because native transport is off; the id therefore has to
come from the host.

Treating that publication as view-local bookkeeping (ACK and return) breaks
parity with DevTools for every view created after launch: `switchTab`,
`navigateTo`, `redirectTo` and `reLaunch` pages are new clients, receive
nothing, and render blank. The bridge must forward the view's SYNC to the
service, and it must stamp the source webview id into the payload, because both
native hosts pass an id array as `subscribeHandler`'s second argument while the
service reads that argument as a scalar client id.

So the handshake has two halves: the native `onReady` SYNC that the entry page
receives, and the view's own SYNC that registers each later webview. Neither may
be swallowed, and neither may be answered only locally. `syncPayload` is a pure
function with XCTest and Kotlin JVM coverage, and `navigation.test.ts` pins the
ordering: no publish may reach a new webview before its SYNC, and the
`jsbridge:ACK` / `onAppRoute` / `invokeWebviewMethod` / `vdSync` / `vdSyncBatch`
flush must follow it.

## Amendment 2026-12-06 (3): the first frame is part of parity

A route must show the Mini Program's own background from its first frame. The
platform default is not parity: an iOS `WKWebView` left transparent shows the
host view's white, and an Android `WebView` is white until the document paints.
Because `switchTab`/`redirectTo`/`reLaunch` replace the webview, that default was
a full-screen white layer for one document load on every tab change.

`window.backgroundColor` (default `#FFFFFF`) is the colour WeChat paints behind
a page before its WXSS runs; the compiled `app.wxss` then sets the same colour on
the page element. Both hosts normalise the value (`#RGB`/`#RRGGBB`) and apply it
to the webview, to the platform container that shows between two views, and to
the generated document's `html,body`. The normalisation is a pure function with
XCTest and Kotlin JVM coverage.

## Amendment 2026-12-06 (4): tab pages are documents that stay alive

WeChat's tab bar is not a navigation that rebuilds a page. `switchTab` to a tab
that was already visited keeps its webview: the framework runs the page
instance's `onHide` and then `onShow`, and the document, the DOM, the scroll
position and the data survive. The pinned 2.25.3 `WAService.js` does exactly that
when it receives a second `onAppRoute` for a webview id it already knows; a probe
against the 1.0.3 bundle logs `pages/home/index: onHide have been invoked` then
`onShow have been invoked`, with no `onLoad`. A host that allocates a new webview
id per `switchTab` forces a full document reload on every tap, which is not
parity and reads on a device as "the app reloads the WebView".

So the native host owns a tab cache: `tabBar.list[].pagePath` (normalised; the
compiled `app-config.json` stores `<route>.html`) maps to the webview id that
first rendered it. A `switchTab` to a cached route reuses that id and only
changes z-order (`show`/`hide`); the service runs `onHide`/`onShow`. Pages opened
with `navigateTo` are not cached: `switchTab` closes them, as WeChat does, and
`navigateBack` still disposes the pages it pops. `redirectTo` and `reLaunch`
replace the document, so they clear the cache.

The first visit to a tab cannot avoid a document load. There is no transition
effect, by owner decision: the page is attached at once, and the Mini Program's
own `window.backgroundColor` (amendment 3) covers the load, so a tab switch
never shows the platform surface and never replays the previous tab. The tab
cache only needs `show`/`hide`: parked tabs keep their document, and no frame is
held, faded or probed while a page builds.

## Amendment 2026-12-07 (5): the under-page colour is the page background too

Amendment 3 gave the `WKWebView` the Mini Program's background, but iOS still
painted a pure white layer over it while a new page loaded: `WKWebView` paints
`underPageBackgroundColor` (white by default in light mode) until the incoming
document commits a frame, and `backgroundColor` does not replace it. Both the
`navigateTo` detail page and the first `switchTab` of a tab therefore flashed
white on a pink Mini Program. The host now sets `underPageBackgroundColor` to
the same normalised `window.backgroundColor`.

The WebView's own first draw was the second white layer: a hardware-accelerated
Android `WebView` clears to white before any paint, and the iOS under-page layer
could still show through until a frame committed. Both hosts therefore create a
page at `alpha 0` and reveal it at `onPageFinished` / `didFinish`, a plain alpha
change with a 5-second fallback for a load that never finishes. The platform
container behind it is what the user sees meanwhile, and that container must
also be the page background: Dart reads `window.backgroundColor` from the
installed `app-config.json`, sends it in the platform-view creation params, and
both factories paint the container before the first frame instead of white. The
runtime bridge keeps repainting the container on `start`.

The Flutter starting card had the mirror problem: until the native host reported
the entry page it drew the QChat theme surface, white in light mode. The launcher
reads `window.backgroundColor` from the installed `app-config.json` and hands it
to `MiniAppHostScreen`, so the tap shows the Mini Program's own background on
both the native views and the card. Reading a config value is not runtime work;
the normalisation is the same `#RGB`/`#RRGGBB` rule as the native hosts, with a
widget test for the installed-bundle read.

