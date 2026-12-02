# ADR 020 — P2 components: video, canvas, map and camera

- **Status:** ACCEPTED (implemented in M7 task 6 on Node; every device claim is
  `UNVERIFIED`). Amended 2026-12-02: `canvas`, `map` and `camera` are now
  implemented and `Partial`; see the amendment at the end.
- **Date:** 2026-11-29 (amended 2026-12-02)
- **Milestone:** M7 (task 6)
- **Implements:** section 7 of the specification. Extends ADR 011 (installed
  layout and Android host), ADR 012 (view client), ADR 018 (iOS host) and
  ADR 019 (iOS service runtime).

## Context

Section 7 closes with four P2 components: `video`, `canvas`, `map` and `camera`.
They are not variations of the P0/P1 controls. Each one asks the WebView for a
capability the runtime cannot fake:

1. **`video`** plays media. The WebView can decode and draw it with `<video>`,
   but the view origin only serves the installed package: the CSP is
   `media-src 'self'` and the native host answers every non-package request with
   403. A network `src` is therefore impossible, not merely unimplemented.
2. **`canvas`** is a drawing surface. In WeChat the page obtains a live
   `Canvas` node (`createSelectorQuery().node()`) or a `CanvasContext`
   (`wx.createCanvasContext`) and draws from page JavaScript. In QChat the page
   JavaScript runs in the Service Runtime (QuickJS on Android, JavaScriptCore on
   iOS), a separate process/context from the WebView. A `CanvasRenderingContext2D`
   is a live DOM object; it cannot cross the typed, JSON-only bridge, and no
   drawing API is registered.
3. **`map`** is a tile renderer. Every implementation is a licensed web map
   provider that fetches tiles and scripts from its own origin. `connect-src
   'none'`, `img-src 'self' data:`, `script-src 'self'` and the native request
   gate all refuse that traffic, and QChat has no provider licence or key.
4. **`camera`** is `getUserMedia`. It needs four things at once: a secure
   context, a WebView media-capture grant, the OS runtime permission and the
   package's declared `camera` permission carried into the view. Android's
   `https://appassets.androidplatform.net` origin is secure, but the default
   `WebChromeClient` denies `onPermissionRequest`; iOS's `qchat-app:` custom
   scheme is not a secure context and the host has no `WKUIDelegate` capture
   grant. A component written now would always fail.

Drawing a placeholder box for any of these would be a silent fallback, which the
specification and `AGENTS.md` forbid.

## Decision

### 1. `video` is `Partial` and is a real `<video>`

`wx-video` wraps a single `<video part="video" playsinline preload="metadata">`:

- properties: `src`, `controls` (default `true`), `autoplay`, `loop`, `muted`,
  `poster`, `object-fit` (`contain` default, `fill`, `cover`);
- events: `play`, `pause`, `ended`, `timeupdate` (`{currentTime, duration}`),
  `error` (`{errMsg}`), `fullscreenchange` (`{fullScreen}`);
- `src` and `poster` are package-relative. A root-absolute WXML URL is already
  rewritten to a relative URL by the view DOM adapter, so `/assets/a.mp4` stays
  inside the installed version;
- iOS enables inline media playback (ADR 018 §6, amended in M8 task 1) so the
  `playsinline` attribute is honoured instead of forcing fullscreen;
- a network or `data:` `src` is refused before it reaches the element and emits
  `error` with `errMsg: "network video src is not supported; use a package
  asset"`. The same value is not reported twice. A network `poster` is dropped
  without an error because it is decoration.

What stays different from WeChat, and why the status is `Partial`:

- codecs are whatever the system WebView decodes (typically H.264/VP8/VP9 and
  AAC/Opus); there is no bundled decoder and no HLS guarantee;
- `wx.createVideoContext` is not registered, so `play()`/`pause()`/`seek()` from
  page JavaScript and `bindtimeupdate` throttling are absent;
- `danmu-list`, `enable-danmu`, `show-center-play-btn`, `enable-play-gesture`,
  `show-progress`, `initial-time` and the other presentation props are not
  implemented;
- a package can only ship media it contains. Picked or downloaded media lives in
  the app sandbox and has no host-served URL yet; serving it is M8 work, not a
  reason to open the view to the network.

### 2. `canvas`, `map` and `camera` are `Unsupported`

> **Superseded 2026-12-02.** This section records the original decision. The
> three components are now implemented as `Partial`; see the amendment below.
> The compiler still refuses a component whose status is `Unsupported`, but none
> is left.

The registry marks all three `Unsupported`. The compiler turns that status into
a build error, never an empty element:

```
<canvas> is registered but not implemented in this runtime version.
COMPONENT_UNSUPPORTED
```

The same check covers `map` and `camera`. A page that uses one fails at build
time with a file, line and column, exactly like an unknown component.

The alternatives were rejected:

- **`canvas` via a host bitmap.** Drawing from the Service Runtime would need a
  new imperative drawing API (`canvas.drawRect`, `canvas.fillText`, ...) and a
  snapshot round trip. That is a new API surface with its own ADR, not a
  component.
- **`map` via a static image.** A static map is still a licensed provider and
  still a network fetch. It would also be a different product from a map.
- **`camera` with the permission gate skipped.** Granting `RESOURCE_VIDEO_CAPTURE`
  to every page would bypass the manifest `camera` permission and the QChat
  prompt. Granting it only when the app already holds the OS permission is not
  enough: the package declaration is not in the view request yet.

`camera` supersedes the §16.1 assumption that it would use `getUserMedia` in
this milestone. The assumption was written before the host seams existed; the
secure-context and grant requirements make it a host module, not a component.
The supported capture paths stay `wx.chooseMedia`, `wx.chooseImage` and
`wx.scanCode`, which go through the permission gate and a host adapter (device
`BLOCKED`).

### 3. One rule decides whether a P2 is drawn

`packages/miniapp-view-runtime/src/components.ts` derives the web-component list
from the registry:

- P0 and P1 are always drawn;
- a P2 is drawn when its status is not `Unsupported`;
- `p2ComponentsAccountedFor()` asserts that every P2 is either drawn or
  explicitly `Unsupported`. A component that is neither fails the test, so a
  silent blank element cannot reappear.

The renderer still accepts any `wx-<tag>` because custom components compile to
that shape. The compiler is the gate: it knows the registry, the status and the
source location. A hand-built render tree can at worst create an inert unknown
element; it cannot create script, HTML or a second renderer.

## Amendment (2026-12-02) — canvas, map and camera are `Partial`

The four `c-media` diagnostics that §2 relied on are gone. The three components
are drawn by the same `COMPONENTS_SOURCE` as every other component; no native
view, overlay or second renderer was added.

### The bridge gap is closed by a command channel

Page JavaScript still runs in the Service Runtime, so it cannot hold a DOM
object. The fix is a narrow request/response channel, not a new API surface on
the bridge:

- host → view: `view.command` (`VIEW_COMMAND_EVENT`) with
  `{commandId, tag, target, command, params}`;
- view → host: a `view.event` whose handler is the reserved
  `VIEW_COMMAND_REPLY_HANDLER` (`__qchatViewCommand`), carrying
  `{commandId, ok, result | error}`.

The device host, the Studio simulator, the test harness, the Dart service host
and both native WebViews route it; the reply is consumed before page routing, so
a page handler can never see it. `MAX_VIEW_COMMAND_BYTES` is 512 KiB; a malformed
request answers `API_INVALID_ARGUMENT` without reaching the DOM.

### `canvas`

`wx-canvas` owns a real `<canvas>` with a 2D context, DPR sizing and PNG/JPEG
export. The SDK keeps the Mini Program `CanvasContext` surface
(`wx.createCanvasContext`) as a proxy: `set*`/`call`/gradient/resize actions are
queued and flushed as `qchat.canvas` `draw` actions.
`wx.canvasToTempFilePath` exports a `data:` URL that `<image>` accepts.
`type="webgl"` is refused with an `error` event.

### `map`

`wx-map` draws an interactive Mercator surface with pan, pinch zoom and DOM
markers, plus polylines, polygons, circles, `regionchange`, `markertap` and
`updated`. Tiles come from an optional adapter
(`window.__qchatMapProvider` / `window.__qchatMapProviders`); with none installed
it draws a vector grid, never a fake static map. `wx.createMapContext` covers
`getCenterLocation`, `moveToLocation`, `getScale`, `getRegion`, `includePoints`,
`translateMarker`, `setCenterOffset`, `getRotate` and `getSkew` over `qchat.map`.
The CSP still blocks network tiles, so satellite, traffic, provider layers and
`controls` are absent; `subkey` is reflected and unused.

### `camera`

`wx-camera` calls `getUserMedia`, honours `device-position`, `flash` and the
resolution hint, pauses on page hide, and emits `initdone`/`stop`/`error`.
`wx.createCameraContext().takePhoto` draws the live frame to an offscreen canvas
and returns a `data:` URL over `qchat.camera`. A denied permission or missing
device emits `error`, and `takePhoto` then fails with `CAMERA_NOT_READY`; a
capture is never reported as a success it did not produce. `mode="scanCode"`
emits `CAMERA_SCAN_UNSUPPORTED` because barcode detection is not part of the
WebView surface.

The host seam that §2 said was missing now exists: Android's
`WebChromeClient.onPermissionRequest` grants `RESOURCE_VIDEO_CAPTURE` only, and
iOS's `WKUIDelegate.requestMediaCapturePermissionFor` grants `.camera` only. Both
are `UNVERIFIED` until CI compiles them. iOS still loads `qchat-app://app`,
which is not a secure context, so `navigator.mediaDevices` may be undefined
there; the component reports that instead of pretending.

### Statuses

`supported` 25, `partial` 11, `unsupported` 0. The three new `Partial` entries
list their gaps in `COMPONENT_IMPLEMENTATION`.

## Evidence

| Check | Result |
|---|---|
| `packages/miniapp-contracts/test/contracts.test.ts` — P2 statuses and view-command validation | pass |
| `packages/miniapp-view-runtime/test/components.test.ts` — video, canvas, map and camera behaviour; P2 accounting | pass |
| `packages/miniapp-compiler/test/wxml-compiler.test.ts` — `<canvas>`, `<map>` and `<camera>` compile; an unknown attribute still fails | pass |
| `packages/miniapp-service-runtime/test/api-host.test.ts` — `qchat.canvas`/`query`/`camera`/`map`, `wx.getWindowInfo` | pass |
| `packages/miniapp-view-web/test/client.test.ts` — `view.command` routing and the reserved reply | pass |
| `packages/miniapp-device-host/test/host.test.ts` — a page draw becomes `view.command` and its reply answers the page | pass |
| `pnpm typecheck`, `pnpm test:miniapp`, `pnpm check:miniapp` | pass locally |
| Real device playback, camera permission, map/canvas behaviour | `BLOCKED` (no device) |

The build is `VERIFIED` for "the scripts and tests run". Playback, codecs,
fullscreen, camera permission, map tiles and canvas pixels are `UNVERIFIED` and
must be measured on a phone before the statuses can move.

## Consequences

- A package can ship a video with native controls today; anything that needs a
  network stream or a video context must wait for the host media module and a new
  ADR.
- `canvas`, `map` and `camera` now compile and draw. Their differences from
  WeChat are listed in `COMPONENT_IMPLEMENTATION` and the compatibility matrix;
  none is a blank region or a fake result.
- The command channel is deliberately generic (`tag` + `command` + `params`) so a
  future DOM-bound component reuses it instead of adding a bridge kind.
- The compatibility matrix is the single place an app author can see the
  difference; `Partial` is an honest label, not a placeholder for "not looked
  at".
