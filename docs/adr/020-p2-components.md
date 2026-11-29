# ADR 020 — P2 components: video, canvas, map and camera

- **Status:** ACCEPTED (implemented in M7 task 6 on Node; every device claim is
  `UNVERIFIED`)
- **Date:** 2026-11-29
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

## Evidence

| Check | Result |
|---|---|
| `packages/miniapp-contracts/test/contracts.test.ts` — P2 statuses | pass |
| `packages/miniapp-view-runtime/test/components.test.ts` — video props/events, network refusal, P2 accounting | pass |
| `packages/miniapp-compiler/test/wxml-compiler.test.ts` — `<canvas>`, `<map>`, `<camera>` fail; `<video>` compiles | pass |
| `pnpm typecheck`, `pnpm test:miniapp`, `pnpm check:miniapp` | pass locally |
| Real device playback, camera permission, map/canvas behaviour | `BLOCKED` (no device) |

The build is `VERIFIED` for "the scripts and tests run". Playback, codecs,
fullscreen, camera permission and every device difference are `UNVERIFIED` and
must be measured on a phone before the statuses can move.

## Consequences

- A package can ship a video with native controls today; anything that needs a
  network stream, a video context or a camera must wait for the host media
  module and a new ADR.
- A package that uses `canvas`, `map` or `camera` fails at build time with a
  clear diagnostic instead of showing a blank region at runtime.
- The compatibility matrix is the single place an app author can see the
  difference; `Partial` and `Unsupported` are honest labels, not placeholders
  for "not looked at".
