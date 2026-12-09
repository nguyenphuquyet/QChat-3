# ADR 041 — The Mini App panel and the full-screen session

- **Status:** ACCEPTED
- **Date:** 2026-12-01
- **Amended:** 2026-12-01 — §7 (ring 66 pt, 50 pt circular icons, orbiting dot),
  §9 (catalog cache) and §10 (inline loading/error states) after the owner
  reviewed the first build. Amended again 2026-12-01: §9 gets a bounded request
  budget (8 s per attempt, 20 s in total, fresh sockets between attempts) after
  the owner reported that the listing could take over a minute.
- **Related:** ADR 038 (mobile store), ADR 039 (device service host), ADR 040
  (warn-only signature and open-now), ADR 011/012/018 (page host)

## Context

ADR 038 and ADR 040 made the Mini App hub a store page with tabs and one card
per app, and a tap installs then opens. That is correct plumbing but it is not
what the owner asked for: WeChat's Mini Program panel is a different product
surface, and a Mini Program is not a page inside the app — it is a full-screen
cover that slides up from the bottom, has no QChat title bar, and is dismissed
through a capsule in the top-right corner. The owner supplied screenshots of
WeChat itself (panel, starting screen, session) and asked QChat to match them.

Matching them is a UI decision with a few structural consequences — what the
panel lists, what a tap opens, where the permission detail lives, and how a
running session relates to the hub underneath it — so the rules are recorded
here instead of being inferred from the widget file.

## Decision

1. **The hub is the panel, not a store page.** `/miniApps` is the grey
   `QChatColors.background` page with white rounded cards (margin 12, radius 12):
   - a search field on top, as a white pill with the magnifier and hint centred
     while it is empty (`miniAppsSearchHint`, key `miniAppsSearchField`);
   - 最近使用 (`miniAppsRecent`) — `library.recent`, four tiles per row, its card
     title row carries the chevron and opens the library;
   - 我的常用 (`miniAppsFrequent`) — favorites then other installed apps, its
     title row carries the grey `miniAppsMyApps` label plus the chevron and opens
     the library; an empty library shows `miniAppsLibraryEmpty` in the card
     instead of a tile grid;
   - 发现小程序 (`miniAppsDiscover`) — one grey label plus the listing grouped by
     translated category, each category its own card with a title row and up to
     six app rows (icon, name, description; amended 2026-12-09, was two).
   The mood is Apple/WeChat: `QChatPage` keeps the app's 19 px title standard, and
   the header's person icon (`me`) is the library entry point.
2. **A category card's title row opens a dedicated category page.** WeChat's
   category title row is a link to a category page; QChat now does the same:
   `/miniApps/category?category=<rawKey>` renders `MiniAppsStoreScreen` in its
   category mode, listing every app in that category with the same rows, search,
   pull-to-refresh and tap behaviour as the hub, and a back button. The empty key
   is the uncategorised group. This replaces the `showQChatSheet` list the
   original decision used (amended 2026-12-09): a modal list was the smaller
   surface, but the owner asked for a real page.
3. **Tap opens the store's latest version.** A tap on a tile or a row calls the
   route, which compares the store listing's `version` with the installed one. A
   current install launches immediately; an outdated one is downloaded, verified
   and installed first, then launched (amended 2026-12-09; the route used to open
   the installed bytes without looking at the store). A failed update still opens
   the version on the device and shows the real code, so a tap is never a dead
   end. The detail screen — description, compatibility, permission disclosure,
   install/update — stays behind a long press, and behind the session's capsule
   menu. There is no per-row "more" button; WeChat does not have one.
4. **A session is a full-screen slide-up route.** `openInstalledMiniApp` pushes a
   `PageRouteBuilder` (`fullscreenDialog: true`, `miniAppSessionRouteName`,
   320 ms in / 260 ms out, `Offset(0, 1)` → zero, `easeOutCubic`). It covers the
   status bar and the hub, and there is no title bar: the only host control is
   `QChatCapsule` at `top: padding.top + 6, right: 8`, 87×32 pt, the size and
   margin the reference WeChat screenshot shows.
5. **The capsule is the whole session menu.** `···` opens a `qchatSheet` with
   *About this mini program* (`miniAppsAbout`, only when the caller supplied
   `onAbout`) and *Close mini program* (`miniAppsClose`); `◎` closes the route.
   This is the one place a session can be left, so both halves are real targets
   and the pill sits above every page surface.
6. **The about page knows it was opened from a session.**
   `onAbout` pushes `/miniApps/:appId?from=session`; `MiniAppsDetailRoute` then
   passes `onOpen: () => context.pop()`, so the detail page's Open button returns
   to the running session instead of starting a second WebView on top of it.
7. **The starting screen is WeChat's, not a spinner.** Until `view.ready`
   arrives, the host covers the page with the app icon in a 66 pt ring
   (`qchatFill` + hairline), a 4.5 pt green dot travelling around the ring (one
   turn per 1500 ms, starting at the lower left as in the reference, frozen when
   `MediaQuery.disableAnimationsOf`), and the app name at 21 px w600, the block
   aligned at `Alignment(0, -.2)` to sit above the centre line as in the
   reference. The icon is 50 pt (`StoreAppIcon(size: 50)`) and every app icon is
   a circle — hub tiles, discover rows, detail page and starting screen — because
   WeChat never draws a rounded square. The dot animates forever: tests pump
   fixed durations and never `pumpAndSettle` on this screen.
8. **The launcher, not the screen, owns the motion.** `openInstalledMiniApp`
   gained `iconUrl` and `onAbout` and keeps every caller — hub, library, detail —
   on the same route, so no surface can open a Mini App with different chrome.
9. **The hub paints from the device, then from the network.** `StoreCatalogCache`
   (`miniApps/store-cache.json`, one process-wide instance behind
   `storeCatalogCacheProvider`) keeps the last successful listing. On open the
   hub paints its local index (最近使用 / 我的常用) and the cached listing
   immediately, with the request already in flight; the cache never gates the
   request, so a slow disk or a slow provider does not add its latency to the
   network call. A successful listing writes the cache; a failed one keeps the
   cached rows, marks them stale (`miniAppsStale` + the real code + Retry) and
   never blanks the panel. A corrupt or unreadable cache is simply "no cache".
   The request itself is bounded: `StoreApi` gives one attempt 8 s and the whole
   call 20 s, and drops the client's pooled sockets before a retry, so a
   half-open connection left by a network switch is not reused until it times
   out again. Three 20 s receive timeouts used to hold the panel for 61 s.
10. **The panel's loading and error states are part of the panel, not overlays.**
   A first-ever load shows a bare `QChatLoading()` spinner inside the discover
   area; a failed first load shows a compact card (message, code, Retry) in the
   same place, with the local cards still above it. The dark "opening" HUD is
   never shown on the hub — it belongs to the install path. `QChatLoading(label:)`
   grows to fit its label (`minWidth 160`/`maxWidth 232`/`minHeight 150`, label
   centred, `maxLines: 3`) so a translation cannot be clipped.

## Why not the alternatives

- **`CupertinoPageRoute` for the session.** It is the iOS push motion (slide from
  the trailing edge, with a back gesture and a nav bar). WeChat opens a Mini
  Program from the bottom as a modal cover; a `PageRouteBuilder` expresses that
  without inventing a Material route or a custom `Navigator` observer.
- **Keep the QChat title bar and put the capsule in it.** `QChatHeader` reserves a
  44 pt bar, which would push every Mini App page down and keep a QChat surface
  visible above the app's own artwork. WeChat shows nothing above the page.
- **A per-row "more" button in the discover card.** It was implemented in
  §22.18 and removed here: WeChat has no such control, and the detail screen is
  still reachable by long press and from the capsule menu.
- **A category page route.** It was rejected when a category card was four rows
  and the sheet was the smaller surface; the owner reversed that on 2026-12-09
  (six rows plus a real WeChat-style link), so the route exists. It reuses the
  hub screen instead of a second file.
- **Opening the detail screen before the app.** It inserts a disclosure on every
  cold start. The permissions are still disclosed in the detail screen and in
  the store listing's long press; the install warning from ADR 040 is shown as a
  toast at install time.

## Consequences and risks

- The hub no longer exposes install/update as its primary action; those live in
  the detail screen and the library. A user who wants to read about an app must
  long press — the discoverable path is the row itself, which opens.
- The session has no QChat back button and no swipe-back gesture
  (`fullscreenDialog` is a cover). The capsule is the only exit; it is always
  drawn above the page, including while a page paints its own header.
- `from=session` is a query marker, not a router branch: a deep link to
  `/miniApps/:appId?from=session` outside a session simply behaves like a normal
  detail page whose Open button pops.
- The starting screen is pure QChat drawing, so it is identical on Android and
  iOS; the page that follows it is the platform WebView and can still fail with
  a real code (ADR 018, §22.19).
- Golden and widget tests rely on the capsule geometry (`kQChatCapsuleWidth` /
  `kQChatCapsuleHeight`) and on the platform-view mock; the starting screen's
  orbiting dot rules out `pumpAndSettle`.
- The cached listing can be older than the store. It is a paint aid, not a
  source of truth: a successful request always replaces it, and a stale cache is
  labelled instead of silently served. The cache holds public catalog metadata
  only — no package, no permission, no user data.

## Cost and effort to reverse

Low for the hub (it is one screen file plus its tests). Medium for the session:
the route is a single helper in `miniapp_launcher.dart`, but the capsule is the
only chrome, so restoring a title bar means re-adding a `QChatHeader` to
`MiniAppHostScreen` and re-pointing the close action at it.
