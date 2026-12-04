# ADR 044 — `<page-meta>` and `<navigator>` use the page document and the one navigation engine

- **Status:** ACCEPTED
- **Date:** 2026-12-02
- **Related:** ADR 006 (theme ownership), ADR 015 (tab bar and navigation API),
  ADR 020 (P2 components), ADR 039 (device service host), ADR 041 (no title bar)

## Context

`pages/c-nav` was the last reported page that still failed to build: one
`<page-meta>` and six `<navigator>` tags produced `WXML_UNKNOWN_COMPONENT`. Both
are ordinary WeChat components, but both touch concerns the WebView runtime had
kept out of components:

- `<page-meta>` changes values outside its own subtree — the page background,
  the root font size, the document style and the host's system bars.
- `<navigator>` is a declarative navigation control. It must not grow a second
  navigation stack, a second transition engine or native navigation UI; the
  navigation engine already owns stack depth, tab rules, route validation and
  lifecycle ordering (ADR 015).

QChat also has no in-page title bar: the session chrome is the capsule and each
page draws its own header (ADR 041). A component that only records a title must
not pretend to draw one.

## Decision

1. Both components stay WebView custom elements in `COMPONENTS_SOURCE`. There is
   no native view, platform overlay or second renderer. They are registered
   `P1` and `Partial`, with their gaps listed in `COMPONENT_IMPLEMENTATION`.
2. `<page-meta>` accepts exactly the documented properties and validates them
   before applying anything: `background-color`, `background-text-style`,
   `navigation-bar-background-color`, `navigation-bar-title-text`,
   `navigation-bar-text-style`, `navigation-style`, `page-style` and
   `root-font-size`.
   - `background-color` and `root-font-size` are written on
     `document.documentElement`.
   - `page-style` is the inline `style` attribute of `#qchat-root`.
   - `background-text-style` and `navigation-style` are reflected as `data-*`
     attributes.
   - `navigation-bar-*` is reported to the host, which maps it to the status-bar
     colour and glyph brightness and records the title. Nothing draws a title bar.
3. Metadata belongs to one page. The client tracks the token of the connected
   `<page-meta>`; only that token may update or clear the current snapshot. A
   full tree, `clearPage`, `destroy` and a page transition reset it, so the next
   page never inherits the previous page's values.
4. `<navigator>` keeps its children in the light DOM, so page WXSS and child
   events behave as they do under a `wx-view`. `hover-class`,
   `hover-start-time`, `hover-stay-time` and `hover-stop-propagation` are DOM
   and CSS work.
5. A tap emits the reserved `__qchatNavigator` view event rather than a page
   handler. The host validates the URL and the request, routes it through the
   existing navigation engine (`navigate`, `redirect`, `switchTab`, `reLaunch`,
   `navigateBack` with `delta`) and acknowledges it with a `view.command` whose
   `tag` is `navigator`. `success`, `fail` and `complete` therefore carry the
   engine's real result, never an optimistic one. A pending request is
   de-duplicated, so a double tap cannot push two pages.
6. `target="miniProgram"` is refused with `API_UNSUPPORTED`. There is no second
   Mini App host to open, and opening one would be a new process, not a
   navigation.
7. The device host, the Studio simulator, the Node test harness and the Dart
   service host share this path. The Dart side only carries the host-drawn
   values (`backgroundColor`, `navigationBarBackgroundColor`,
   `navigationBarTextStyle`, `navigationBarTitleText`).

## Consequences

- `pages/c-nav` compiles without weakening validation: every attribute is still
  checked against the registry, and an unknown property still fails with
  `WXML_INVALID_ATTRIBUTE`.
- Navigation remains one stack and one transition engine. A navigator tap and
  `wx.navigateTo` produce the same lifecycle order.
- `navigation-bar-title-text` reaches the host but is not drawn. This is the same
  product decision as ADR 041, not a missing feature that a later component can
  quietly add.
- After a successful navigation the tapping page is no longer on top, so its
  own `success`/`complete` DOM events cannot reach its handler; `fail` and
  `complete` do fire when the navigation is refused. The destination page's
  lifecycle is the reliable signal.
- `page-style` is one inline style attribute, so a new snapshot replaces the
  previous declaration instead of merging it. The host validates the colour
  syntax before painting anything.
- Device verification of navigator taps and the system-bar colours stays
  `UNVERIFIED` until the APK is rebuilt and installed.

## Amendment — PHASE 3 draws a navigation bar inside the WebView

Accepted 2026-12-04. `MASTER-PLAN.md` PHASE 3 requires the navigation bar to be
drawn inside the WebView, never by Flutter. This supersedes the parts of decision
2 and the consequences above that say nothing draws a title bar:

- The chrome controller in `packages/miniapp-view-web/src/chrome.ts` draws the
  bar from app `window` and page config, `<page-meta>` and the
  `wx.setNavigationBarTitle`/`show|hideNavigationBarLoading`/
  `setNavigationBarColor` APIs. It is DOM and CSS inside the page document; no
  native or Material bar is added.
- The host sends one validated `view.chrome` snapshot. `<page-meta>` still
  applies its values locally first, and the host snapshot wins once it arrives.
  A new snapshot re-establishes the config value, so a later `wx` call is again
  the newest writer.
- The back button follows `pageDepth` and sends the same reserved
  `__qchatNavigator` request as `<navigator>`, so there is still one navigation
  engine and one stack.
- `navigationStyle: "custom"` sends `navigation: null`; no bar is drawn and the
  page keeps its own header.
- `page-meta` itself remains a reporter; it does not draw chrome.

## Amendment — PHASE 3 draws the app-level tab bar inside the WebView

Accepted 2026-12-04. The same PHASE 3 requirement covers the tab bar: it is an
app-level surface, so it is drawn inside the WebView, never by Flutter/Material.

- The chrome controller draws the `tabBar.list` items declared in `app.json`
  (text, icon, selected icon, colours, border style, top/bottom position, badge
  and red dot) only on the declared tab pages; ordinary pages send `tabBar: null`.
- A tab tap sends one reserved `__qchatTabBar` `view.event`; the host runs the tap
  through the one navigation engine (`switchTab`) and then fires `onTabItemTap`
  with `{ index, pagePath, text }`, including when the tapped tab is already
  open. The item text honours a prior `wx.setTabBarItem` override.
- `wx.showTabBar`/`hideTabBar`/`setTabBarItem`/`setTabBarBadge`/
  `removeTabBarBadge`/`showTabBarRedDot`/`hideTabBarRedDot` emit one validated
  `host.tabBar` event. Badge and red dot are mutually exclusive; icon paths must
  be package-relative.
- `tabBar.custom: true` means an app component owns the bar: the host draws none
  and the control APIs answer `NAVIGATION_NO_TAB_BAR`. `getTabBar` (the custom
  component handle) remains `MISSING`.
