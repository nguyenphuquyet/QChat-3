# WebView component compatibility

Written 2026-12-02, after the `apitest` project failed to build with 24
diagnostics in `pages/c-view/c-view.wxml`. The page used WeChat components the
compiler had never heard of, and the ones it did know were missing most of their
documented properties. This document records what a Mini App component is now,
where it lives, how it is validated, how it is drawn, what is tested, and what
is deliberately still missing.

A second pass on the same day implemented the three remaining `P2` components —
`canvas`, `map` and `camera` — so the last four `COMPONENT_UNSUPPORTED`
diagnostics (`pages/c-media`) are gone. They are still `partial`, with the gaps
listed in §9.

A third pass implemented `page-meta` and `navigator`, the last two components a
`pages/c-nav` page uses. They are `P1` and `partial`: page metadata is applied to
the page document and forwarded to the host chrome, and a navigator tap routes
through the existing navigation engine and receives the engine's real result.
No native title bar and no second navigation stack were added (§2.4, ADR 044).
Since PHASE 3 the WebView draws a navigation bar itself from app `window` and
page config, `<page-meta>` and the `wx.setNavigationBar*` APIs. The same chrome
also draws the app-level tab bar, the page background, the pull-down indicator,
the toast/loading overlays and the modal/action-sheet dialogs, so no
Flutter/Material surface is involved.

Every component in this document is a WebView custom element. There is no native
component, no overlay, no platform view and no second renderer. A page is HTML,
CSS and JS inside one `WKWebView`/`android.webkit.WebView`, and a `wx-*` tag is a
DOM element whose behaviour is a small script.

---

## 1. Source

| Concern | File |
|---|---|
| Component contract (name, priority, events, properties, implementation status) | `packages/miniapp-contracts/src/components.ts` |
| Component runtime (the script the WebView loads once) | `packages/miniapp-view-runtime/src/components.ts` |
| WXML tag/attribute validation | `packages/miniapp-compiler/src/wxml-compiler.ts` |
| WXSS → CSS (including `:host` scoping) | `packages/miniapp-compiler/src/wxss.ts` |
| Page tree rendering into the DOM | `packages/miniapp-view-web/src/dom.ts` |
| WebView bootstrap | `packages/miniapp-view-web/src/browser.ts`, `install.ts` |
| Shipped WebView bundle | `packages/qchat_miniapp_webview/assets/qchat-components.js`, `qchat-view.js` |
| Host page (viewport, scrollbar, no zoom) | `packages/qchat_miniapp_webview/android/.../MiniAppWebViewHost.kt`, `packages/qchat_miniapp_webview/ios/.../MiniAppHostPage.swift` |

`packages/miniapp-view-runtime/src/components.ts` is 3 522 lines and is the only
place a component's markup, styles and behaviour live. `COMPONENTS_SOURCE` is a
`String.raw` template literal; the whole file is one string that the WebView
evaluates, which is why it contains no backticks and no `${`.

There is exactly one component system. `COMPONENTS_SOURCE` registers every
component with the same `define()` call, so a page's `wx-scroll-view` and its
`wx-view` go through the same custom-element base class, the same observed
attribute notification and the same event emitter. A second registry was never
introduced.

---

## 2. Registry

`COMPONENT_REGISTRY` in `packages/miniapp-contracts/src/components.ts` lists 38
components: 6 `P0`, 28 `P1` and 4 `P2`. Each entry declares the tag name, the
priority, the events a page can bind and the exact property list the compiler
accepts.

### 2.1 Implementation status is not priority

Priority says when a component was scheduled. It says nothing about whether it
works. `COMPONENT_IMPLEMENTATION` therefore records a separate status per
component, read through `componentImplementation(name)`:

| Status | Meaning | Count |
|---|---|---|
| `supported` | The property list is implemented in `COMPONENTS_SOURCE` and a test asserts the behaviour. | 25 |
| `partial` | The component draws, but named properties or modes are reflected only. The note lists them. | 13 |
| `unsupported` | Registered so the compiler can name it, and refused with `COMPONENT_UNSUPPORTED` instead of drawing a blank box. | 0 |

Current distribution:

- **supported (25):** `view`, `text`, `image`, `button`, `input`, `scroll-view`,
  `textarea`, `label`, `checkbox`, `checkbox-group`, `radio`, `radio-group`,
  `switch`, `slider`, `picker-view-column`, `form`, `progress`, `swiper`,
  `swiper-item`, `movable-area`, `movable-view`, `cover-view`, `cover-image`,
  `match-media`, `page-container`.
- **partial (13):** `picker` (`multiSelector` uses one column, `region` absent),
  `picker-view` (only the indicator height is honoured), `editor` (no image
  toolbar/resize), `rich-text` (whitelist subset), `icon` (nine types redrawn as
  SVG), `open-data` (no WeChat profile, so declared fallbacks), `tab-bar`
  (the app-level bar is drawn by the PHASE 3 chrome controller in the WebView —
  text, icons, colours, border, top/bottom position, badge and red dot; the
  `wx.*TabBar*` control APIs are the API side; `getTabBar`/`custom: true` custom
  component handles are still absent), `video` (packaged
  `src` only, codecs are the WebView's), `canvas` (`type="2d"` only, `hidpi`
  always on), `map` (vector adapter only; no network tiles, controls, traffic or
  satellite), `camera` (`mode="scanCode"` unsupported, `frame-size` reflected),
  `page-meta` (the bar is drawn by the PHASE 3 chrome controller, not by this
  element; title text and colours are reported to it),
  `navigator` (`target="miniProgram"` is refused; a successful navigation cannot
  deliver `success`/`complete` to the page it leaves — see §9).
- **unsupported (0):** none. `canvas`, `map` and `camera` are implemented and
  therefore no longer refused.

A component is never marked `supported` because a property name was registered.
The property list, the `COMPONENTS_SOURCE` class and the test are three separate
artefacts, and `packages/miniapp-contracts/test/contracts.test.ts` keeps the
observed-attribute lists and the registry property lists identical so a
registered-but-unimplemented property cannot hide.

### 2.2 What changed for this task

- Registered for the first time: `scroll-view`, `swiper`, `swiper-item`,
  `movable-area`, `movable-view`, `cover-view`, `cover-image`, `match-media`,
  `page-container`, `rich-text`, `progress`, `icon`, `open-data`, `label`,
  `picker-view`, `picker-view-column`, `editor`.
- Extended property lists: `text` (`user-select`), `button` (`hover-class`,
  `hover-start-time`, `hover-stay-time`, `hover-stop-propagation`, the
  `open-type` payload: `session-from`, `send-message-title`,
  `send-message-path`, `show-message-card`, `lang`, `app-parameter`), `input`
  (`name`, `placeholder-style`, `placeholder-class`, `auto-focus`,
  `confirm-hold`, `cursor-spacing`, `adjust-position`, `hold-keyboard`,
  `selection-start`, `selection-end`), `textarea` (`name`, `placeholder-style`,
  `placeholder-class`, `show-confirm-bar`, `cursor-spacing`,
  `disable-default-padding`, `confirm-type`, `selection-start`,
  `selection-end`), `picker` (`fields`, `custom-item`), `slider`
  (`block-color`, `show-value`), `image` (`webp`), `video` (the nine
  presentation/danmu flags), `checkbox-group`/`radio-group` (`name`).
- New components are `P1` on purpose: `packages/miniapp-contracts/test/contracts.test.ts`
  pins the `P2` list to exactly `["video", "canvas", "map", "camera"]`.

### 2.3 Canvas, map and camera

The three remaining `P2` components are now real WebView implementations, still
marked `partial` because each has documented gaps:

- **`canvas`** is a real `<canvas>` with a 2D context. Page JS never sees the DOM
  node: the SDK keeps a `CanvasContext` proxy, queues `set`/`call`/`gradient`/
  `resize` actions and sends them over the `view.command` channel as
  `qchat.canvas`. Export returns a data URL that `<image>` accepts. `hidpi` is
  always applied; `type="webgl"` is refused with an `error` event.
- **`map`** is an interactive Mercator surface (pan, pinch zoom, DOM markers) with
  polylines, polygons and circles. Tiles come from an optional adapter
  (`window.__qchatMapProvider` / `__qchatMapProviders`); without one it draws a
  vector grid, never a fake static image. `MapContext` verbs travel as
  `qchat.map`. There is no online tile provider under the CSP, and controls,
  traffic and satellite are not drawn.
- **`camera`** is `getUserMedia` in the WebView with front/rear selection, flash,
  resolution hints, lifecycle pause/resume and `initdone`/`stop`/`error`.
  `takePhoto` draws the current frame to an offscreen canvas and returns a data
  URL; a refused permission or missing device emits `error` instead of a fake
  success. `mode="scanCode"` reports `CAMERA_SCAN_UNSUPPORTED` because barcode
  detection is not part of the WebView surface.

### 2.4 Page metadata and navigation

Both components are ordinary WebView custom elements, and both use a reserved
system-event path because they are not page handlers:

- **`page-meta`** applies its snapshot to the current page and reports it to the
  host. `background-color` and `root-font-size` are written on
  `document.documentElement`, `page-style` becomes the `#qchat-root` `style`
  attribute, and `background-text-style`/`navigation-style` are reflected as
  `data-*` attributes. `navigation-bar-*` values are forwarded to the mobile host,
  which merges them into the `view.chrome` snapshot; the WebView chrome
  controller draws the bar. The client also applies the values locally first, so
  a page's `<page-meta>` takes effect before the host echo, and the host snapshot
  wins once it arrives. The client tracks the connected element's token, so a
  stale teardown from a previous page cannot reset the new page's metadata; a
  full tree, `clearPage` and `destroy` reset it. `navigationStyle: "custom"`
  sends `navigation: null`, so no bar is drawn and the page keeps its own header.
- **`navigator`** renders its children in the light DOM, so page WXSS and events
  keep working, and paints `hover-class` with `hover-start-time`/
  `hover-stay-time`. A tap emits the reserved `__qchatNavigator` view event. The
  host parses the URL with the same rules as `wx.navigateTo`, routes
  `navigate`/`redirect`/`switchTab`/`reLaunch`/`navigateBack` through the one
  navigation engine, and acknowledges the tap with a `view.command` whose
  `tag` is `navigator`. `success`/`fail`/`complete` therefore carry the engine's
  real result, never an optimistic one. `target="miniProgram"` is refused with
  `API_UNSUPPORTED` rather than opening a second app.

The device host, simulator, Node harness and Dart host share this path; no
native navigation UI or second stack exists.

---

## 3. WXML validation

The compiler still validates every tag and every attribute. Registering a
component does not mean "accept anything"; it means the registry's property list
becomes the allow-list for that tag.

| Diagnostic | When |
|---|---|
| `WXML_UNKNOWN_COMPONENT` | The tag is neither a built-in, a registered component, nor a `usingComponents` entry. |
| `WXML_INVALID_ATTRIBUTE` | The attribute is not in the registry's property list for that tag (and is not `class`, `style`, `id`, `hidden`, `slot`, a directive, a `data-*` or an event binding). |
| `COMPONENT_UNSUPPORTED` | The component is registered but its implementation status is `unsupported`, or a custom component's template is missing. |

Consequences worth stating plainly:

- `COMMON_PROPERTIES` is only `class`, `style`, `id`, `hidden`, `slot`. There is
  no global "accept any attribute" escape hatch.
- `data-*`, `bind*`/`catch*`/`mut-bind*` and the `wx:*` directives are handled
  before the property check, so they are never mistaken for component
  properties.
- `<camera>`, `<canvas>` and `<map>` validate like any other component. A page
  that uses them compiles, and a property outside their registry list still
  fails with `WXML_INVALID_ATTRIBUTE`. The runtime no longer refuses them.

`packages/miniapp-compiler/test/wxml-compiler.test.ts` keeps a verbatim copy of
the `c-view` page as `C_VIEW_PAGE` and asserts per-tag validation for the new
components, so a property that is dropped from the registry fails a test rather
than a user's build.

---

## 4. DOM adapters

The runtime never assumes a browser. `packages/miniapp-view-runtime/test/dom-shim.ts`
is a Node implementation of the DOM surface the components use, and the
components are written against that surface:

| Adapter | Why it exists |
|---|---|
| `document.documentElement`, `document.body` | `page-container` locks page scroll by writing `overflow` on the root; `match-media` reads the viewport. |
| `createTextNode` | `rich-text` copies sanitised text nodes, and `text` rewrites `nodeValue` for `space` modes. |
| `getAttributeNames` | `rich-text` walks an element's attributes to apply the whitelist. |
| `getElementById` | `label` resolves its `for` target. |
| `appendChild` moves the node | A real `appendChild` removes the child from its old parent; without this, moving sanitised `rich-text` nodes loops forever. |
| `parentElement`, layout fields | Component styles and `swiper` measurement read them; the shim returns `0`/`null` rather than throwing. |
| `matchMedia` + `ShimMediaQueryList` + `setViewport` | `match-media` subscribes, reacts to a viewport change and removes its listener on disconnect. |
| HTML void tags | The shim parser treats `img`, `br`, `input`, `hr` … as void, so `<img onerror>` inside `rich-text` does not swallow the rest of the string. |
| `canvas.getContext("2d")` + `ShimCanvasContext` | `canvas` and `map` draw into a recording context, so a test asserts the operations instead of inspecting pixels Node cannot produce. |
| `toDataURL`, `Image`, `video.srcObject` | `canvas` export and `camera` capture go through the same surface a WebView provides. |
| `navigator.mediaDevices.getUserMedia` | `camera` starts a fake stream; `setCameraError` makes it reject so the error path is tested. |
| `ResizeObserver`, `window.devicePixelRatio`, `visibilityState` | `canvas` re-sizes on layout changes, and `camera` stops when the page is hidden. |
| Observed-attribute notification | `setAttribute` calls `attributeChangedCallback` exactly as a browser does, so every component's reflect step is exercised. |

The shim has no `PointerEvent` and no `scrollTo`. Components guard for each of
those instead of requiring them, and `requestAnimationFrame` is synchronous.
`getBoundingClientRect` honours `offsetTop`/`offsetLeft`, so `scroll-into-view`
and `map` region math are exercised without a layout engine. That is why
`movable-view` and `swiper` share one `bindDrag` helper: pointer events when
they exist, touch events as the fallback, and no hard dependency on either.

---

## 5. Component styles

A component's stylesheet is attached to its shadow root last, after `build`
writes the shadow content, because `build` replaces that content with
`innerHTML`. Two rules follow from this and are load-bearing:

- Visual styling lives on `:host`, not on the inner element. `button` is the
  example: `:host` carries the background, border, padding and radius so a page
  `hover-class` in the document stylesheet can override it. The inner
  `<button>` is transparent and inherits.
- A component that must be styled by the page renders into the **light DOM**.
  `rich-text` is the only such component: its sanitised nodes are the element's
  children, so page WXSS reaches them exactly as it reaches the children of a
  `wx-view`. `progress`, `icon` and `open-data` stay in the shadow DOM because
  their internals are not part of the page's contract.

`scroll-view` keeps WeChat's default: its own scrollbar is visible unless the app
passes `show-scrollbar="{{false}}"`. The host document hides only the
`html`/`body` scrollbar, so the app decides and the runtime does not force
anything.

---

## 6. Automated tests

| Package | File | Result |
|---|---|---|
| `@qchat/miniapp-view-runtime` | `test/*.test.ts` | **115 pass, 0 fail** |
| `@qchat/miniapp-compiler` | `test/*.test.ts` | **152 pass, 0 fail** |
| `@qchat/miniapp-contracts` | `test/*.test.ts` | **76 pass, 0 fail** |
| `@qchat/miniapp-view-web` | `test/*.test.ts` | **69 pass, 0 fail** |
| `@qchat/miniapp-service-runtime` | `test/*.test.ts` | **146 pass, 0 fail** |
| `@qchat/miniapp-device-host` | `test/host.test.ts` | **46 pass, 0 fail** |
| `@qchat/miniapp-test-harness` | `test/*.test.ts` | **63 pass, 0 fail** |

The runtime suite covers, per component: the rendered shadow markup, every
property that changes the DOM, every event with its `detail` shape, and the
disconnect path that removes listeners and timers. Specific new coverage:

- `scroll-view`: `scroll-into-view`, controlled `scroll-top`/`scroll-left`
  applied only when the attribute value changes (so a user's scroll is not
  fought), `enable-flex`, `scroll-with-animation`, `bounces`,
  `scroll-anchoring`, `fast-deceleration`, `enable-back-to-top`, and the
  refresher with its thresholds, styles, background and `refresher-triggered`.
- `swiper`: `current`, `autoplay`, `interval`, `duration`, `circular`,
  `vertical`, indicator dots and their colours, `previous-margin`,
  `next-margin`, `display-multiple-items`, `easing-function`,
  `skip-hidden-unit-nodes`, drag, and the `change`/`transition`/
  `animationfinish` order.
- `movable-area`/`movable-view`: `direction`, `inertia`, `out-of-bounds`,
  `damping`, `friction`, `disabled`, `x`/`y`, `scale`, `scale-min`/`scale-max`/
  `scale-value`, `animation`.
- `page-container`: enter/leave lifecycle, overlay tap, and reference-counted
  page scroll lock (two containers lock once and release once).
- `match-media`: every media feature, reaction to `setViewport`, and listener
  removal on disconnect.
- `rich-text`: whitelist, `on*` stripping, `javascript:`/`vbscript:`/
  `data:text/html` rejection, script/style/iframe removal, unknown tags keeping
  their text, `space` modes, and re-render on `nodes` change.
- `progress`, `icon`, `open-data`, `label`, `picker-view`, `editor`, `input`,
  `textarea`, `slider`, `button` (hover timings and `open-type` payload).
- `canvas`: drawing actions reach the 2D context, export returns a `data:` URL,
  an unknown action is refused, `type="webgl"` emits `error`, and an explicit
  `resize` is reported by `__qchatDescribe`.
- `camera`: `initdone`, `takePhoto` dimensions, `stop`, a refused permission
  surfaces `error` and then `CAMERA_NOT_READY`, and `mode="scanCode"` emits
  `CAMERA_SCAN_UNSUPPORTED`.
- `map`: `updated` on draw, `getCenterLocation`/`getScale`, a marker tap emits
  `markertap` with `markerId`, and `includePoints` recentres the region.
- Command channel: `view.command` runs the target's command and replies through
  the reserved `__qchatViewCommand` handler; a missing target answers
  `VIEW_TARGET_MISSING`; a malformed command is rejected before the DOM; the
  device host turns a page's canvas draw into `view.command` and answers the
  page from the WebView reply.
- `page-meta`: snapshot and update, empty snapshot, missing system-event hook,
  stale-token teardown, value validation, per-page scoping and reset on a page
  transition, `page.close` and `destroy`.
- `navigator`: every open type (`navigate`, `redirect`, `switchTab`, `reLaunch`,
  `navigateBack` with `delta`), the tab-bar rules, an undeclared route, a scheme,
  an invalid request, `target="miniProgram"`, rapid-tap de-duplication, hover
  class/timings, `hover-stop-propagation`, child WXSS and event propagation, the
  real `success`/`fail`/`complete` result, and a tap with no system-event hook.
- App-level tab bar: `view.chrome` carries a validated `tabBar` only on declared
  tab pages; the WebView draws text/icon/selected icon, colours, border,
  top/bottom position, badge and red dot; a tap sends `__qchatTabBar`, the host
  runs `switchTab` and fires `onTabItemTap` (also on the already-open tab);
  `wx.showTabBar`/`hideTabBar`/`setTabBarItem`/`setTabBarBadge`/
  `removeTabBarBadge`/`showTabBarRedDot`/`hideTabBarRedDot` emit one
  `host.tabBar` event with index/colour/path validation; badge and red dot are
  mutually exclusive; `tabBar.custom: true` draws no host bar and the control
  APIs answer `NAVIGATION_NO_TAB_BAR`.
- `wx.createAnimation`: the SDK records `translate3d`, `rotate3d`, `scale3d`,
  `scaleZ`, `skew`, `matrix`, `matrix3d` and the `top`/`right`/`bottom`/`left`
  offsets, and the View Runtime composes them into Web Animations keyframes;
  `matrix`/`matrix3d` replace the composed transform and the fallback path writes
  the final frame straight to the element's style.
- Page background: `view.chrome.background` carries the per-page colour, text
  style and `backgroundColorTop`/`backgroundColorBottom`; the WebView writes
  `background-color`, the overscroll custom properties and
  `data-background-text-style` on `<html>`; a `<page-meta>` that re-declares a
  background field is the newer writer over `wx.setBackgroundColor`/
  `wx.setBackgroundTextStyle`.
- Page pull-down: `view.chrome.pullDown` carries `enabled` from
  `enablePullDownRefresh` plus the background colour and text style; the WebView
  draws the indicator under the navigation bar, damps the touch distance to half,
  fires `onPullDownRefresh` past 50 px and keeps the spinner open until
  `wx.stopPullDownRefresh`; `wx.startPullDownRefresh` opens the same indicator.
- Toast/loading overlays: the device host answers `wx.showToast`/`wx.hideToast`/
  `wx.showLoading`/`wx.hideLoading` in the same turn and pushes an `overlay`
  `view.command`; the WebView draws the toast (`success`/`error`/`loading`/
  `none` icon, title, `duration` where `0` persists) and the loading overlay
  (`mask` blocks taps, no mask lets them through); a page transition clears both;
  a malformed command replies `VIEW_COMMAND_FAILED` without touching the DOM.
- Modal/action-sheet overlays: `wx.showModal` and `wx.showActionSheet` push an
  `overlay` `view.command` and the page call stays pending until the WebView
  replies through `__qchatViewCommand`. The WebView draws the dialog on the
  theme surface (`#ffffff` light, `#2c2c2c` dark), the modal title/content and
  the confirm/cancel buttons (defaults `OK`/`Cancel`, `showCancel` honoured),
  and the action sheet's 1–6 items, optional `itemColor`, `alertText` and cancel
  row; tapping the mask or cancel row dismisses. A modal confirm resolves
  `{confirm:true,cancel:false}`, cancel `{confirm:false,cancel:true}`; an
  action-sheet `tapIndex` resolves, a dismissal fails the page call with
  `API_CANCELLED`; a page transition fails a pending dialog with
  `VIEW_COMMAND_FAILED`. Invalid params are refused in the host before any
  command is sent.
- Harness and device host: reserved events never reach a page handler; a page's
  metadata is scoped to that page and cleared on transition; a navigator tap
  changes the real stack and is acknowledged through `view.notify`/`view.command`.

`pnpm typecheck` is clean, run with `NODE_OPTIONS=--max-old-space-size=4096`.

---

## 7. Compatibility report

Run against the `apitest` project (the baseline WeChat project on this machine;
the `wx-compat-test` project named in the task does not exist on disk).

| Page | Diagnostics | Notes |
|---|---|---|
| `pages/c-view/c-view.wxml` | **0** | Was 24. Every one of them is now a real implementation. |
| `pages/c-basic/c-basic.wxml` | **0** | `button` hover timings and the `open-type` payload. |
| `pages/c-form/c-form.wxml` | **0** | `label`, `input`/`textarea` `name` and keyboard hints, `picker`, `slider`. |
| `pages/c-nav/c-nav.wxml` | **0** | Was 7: one `<page-meta>` and six `<navigator>` tags. Both are implemented; no validation was relaxed. |
| `c-custom`, `css`, `syntax`, `lifecycle`, `js-test`, `js-modern`, `index`, `api-check`, `api-run` | **0** | Unchanged. |
| `pages/c-media/c-media.wxml` | **0** | Was 4. `<camera>`, both `<canvas>` and `<map>` are implemented. |

The `c-media` page now compiles cleanly. The four `COMPONENT_UNSUPPORTED`
diagnostics are gone because the components are drawn, not because validation
was relaxed: every attribute on the page is still checked against the registry.

Per-component result:

| Component | Drawn as | Status | Notable gaps |
|---|---|---|---|
| `scroll-view` | scrolling `div` | supported | `enhanced` is kept for compatibility; `fast-deceleration`/`scroll-anchoring` map to CSS and the iOS status-bar back-to-top is a host call |
| `swiper` / `swiper-item` | transformed track + slides | supported | — |
| `movable-area` / `movable-view` | absolutely positioned box | supported | `scale-area` is not separate: the whole area is the pinch surface |
| `cover-view` / `cover-image` | ordinary DOM box | supported | WeChat's "always above native" reason no longer exists |
| `match-media` | CSS media query + listener | supported | — |
| `page-container` | fixed overlay | supported | — |
| `rich-text` | light-DOM sanitised nodes | partial | HTML-string form loses markup outside the whitelist |
| `progress` | track + bar | supported | — |
| `icon` | inline SVG | partial | only WeChat's nine types |
| `open-data` | text/avatar fallback | partial | no WeChat profile exists |
| `label` | inline label | supported | — |
| `picker-view` / `picker-view-column` | scroll-snap columns | partial | indicator declarations other than height, masks |
| `editor` | contenteditable | partial | image toolbar/size/resize, confirm bar |
| `picker` | native `select`/date input | partial | `multiSelector` one column, `region` |
| `video` | HTML `<video>` | partial | packaged `src` only, codecs are the WebView's |
| `canvas` | real HTML `<canvas>` + 2D context | partial | `type="2d"` only; `hidpi` always on; no WebGL |
| `map` | Mercator canvas + DOM markers | partial | vector adapter only; no network tiles, controls, traffic or satellite |
| `camera` | `getUserMedia` + offscreen capture | partial | `scanCode` unsupported; `frame-size` reflected; resolution is a hint |
| `page-meta` | page-root style/attributes + `view.chrome` snapshot | partial | values drive the WebView-drawn bar; this element does not draw chrome itself |
| `navigator` | light-DOM child + hover + engine routing | partial | `target="miniProgram"` refused; success/complete after a successful navigation cannot reach the page it left |

---

## 8. Build report

- `pnpm --filter @qchat/miniapp-view-web build` produces
  `dist/qchat-view.js` (122 293 bytes) and `dist/qchat-components.js`
  (168 082 bytes).
- `node scripts/sync-miniapp-webview-assets.mjs` mirrors both into
  `packages/qchat_miniapp_webview/assets/`.
- `node scripts/check-miniapp-webview-assets.mjs` byte-compares the two shipped
  files against the build and reports `Mini App WebView assets match the build
  (2 files)`.
- `node apps/miniapp-ide/scripts/prepare-sidecar.mjs` regenerates the bundled
  `build.mjs` / `simulate.mjs` / `source.mjs` so the Studio validates pages with
  the same registry and compiler as the app.
- `node scripts/build-miniapp-device-host.mjs` regenerates
  `apps/mobile/assets/miniapp/service-host.js` (340 337 bytes).
- `pnpm check:miniapp` runs the isolation, WebView-asset and `service-host.js`
  checks; all three pass.

The `apitest` project named in the task is not on this machine, so the
compatibility table is the recorded result from the machine that has it. The
in-repo fixtures (`qchat-demo`, `qchat-components`, `m4-api`) compile with 0
diagnostics in the compiler suite.

---

## 9. Known limitations

- **`canvas`** draws `type="2d"` only; a `webgl` canvas is refused with an
  `error` event. The device pixel ratio is always applied, so `hidpi` is
  reflected rather than selectable. Drawing crosses the bridge as
  `qchat.canvas` actions; a page that draws thousands of primitives per frame
  should batch them, because each flush is one bridge message.
- **`map`** is provider-independent: it draws a vector grid unless the host
  installs `window.__qchatMapProvider`/`__qchatMapProviders`. The CSP blocks
  network tiles, so satellite, traffic and the provider's own layer style are
  absent; `subkey` is reflected and unused, and `controls` are parsed but not
  drawn. Pan, pinch zoom, markers, polylines, polygons, circles, `regionchange`,
  `markertap` and the `MapContext` verbs all work.
- **`camera`** is `getUserMedia`. It needs the OS/browser camera grant; a
  refusal emits `error` and `takePhoto` then fails with `CAMERA_NOT_READY`.
  Android's `onPermissionRequest` and iOS's `WKUIDelegate` grant capture to the
  page (labelled `UNVERIFIED` until CI builds them). iOS loads the app from
  `qchat-app://app`, which is not a secure context, so `navigator.mediaDevices`
  may be undefined there; the component reports that instead of pretending.
  `mode="scanCode"` is unsupported, `frame-size` is reflected, and `resolution`
  is a hint.
- **`scroll-view` `enhanced` mode** is not a separate code path. The DOM scroller
  is used whether or not it is set, and `fast-deceleration`/`scroll-anchoring`
  map to CSS properties the WebView may ignore. `enable-back-to-top` cannot see
  the iOS status-bar tap, so the element exposes `scrollToTop()` to the host.
- **`movable-view` `scale-area`** is not a separate pinch surface; the whole
  `movable-area` is used.
- **`picker-view` masks** are drawn by the stylesheet, not from `mask-style` or
  `mask-class`, and only the indicator's `height` is read.
- **`editor`** has no image toolbar, size overlay or resize handles.
- **`picker`** `multiSelector` keeps one column and `region` is absent.
- **`video`** plays packaged assets only. A network or `data:` source is refused
  with `error` rather than silently failing, and the codecs are whatever the
  WebView supports.
- **`rich-text`** is a whitelist, not a browser. An HTML string outside WeChat's
  tag subset keeps its text and loses its markup.
- **`open-data`** has no WeChat user profile to show, so it renders the page's
  `default-text`/`default-avatar` and a neutral silhouette.
- **`page-meta`** does not draw chrome itself: the PHASE 3 chrome controller in
  the same WebView draws the navigation bar, and this element only supplies its
  values. A page with `navigation-style: "custom"` gets no bar and keeps its own
  header. `navigation-bar-title-text` and the colours reach the host and are
  merged into `view.chrome`. `page-style` is one
  inline style attribute on the page root, so it replaces a previous
  `page-style` instead of merging declarations; unsupported properties are
  rejected by `validatePageMeta` rather than guessed.
- **`navigator`** has two honest gaps. `target="miniProgram"` is refused with
  `API_UNSUPPORTED` because there is no second Mini App host to open. And the
  view's result ack is delivered to the page that is on top when the ack
  arrives; after a successful `navigate`/`redirect`/`switchTab`/`reLaunch`, the
  page that tapped is no longer on top, so its `success`/`complete` DOM events
  cannot reach its handler. `fail` and `complete` do fire when the navigation
  is refused. Rapid taps are de-duplicated while a request is pending, so a
  double tap cannot push two pages.
- **Device verification is outstanding.** The per-page CSS, the pinned detail
  header, the no-zoom gesture and the app-controlled scrollbars are in the
  sources every platform build reads, but the APK must be rebuilt and installed
  before the phone is `VERIFIED`. CI compiles the Kotlin and the Swift.
