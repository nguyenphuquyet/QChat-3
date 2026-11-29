# ADR 015 — Remaining APIs, the permission gate and adapter seams

- **Status:** ACCEPTED (implemented in M7 task 5; Node tests pass, every device
  claim is `UNVERIFIED`)
- **Date:** 2026-11-29
- **Milestone:** M7 (task 5)
- **Implements:** section 8 of the specification. Extends ADR 006 (theme
  ownership), ADR 010 (synchronous channel), ADR 011 (installed layout),
  ADR 012 (view bundle), ADR 017 (QuickJS) and ADR 019 (JavaScriptCore).

## Context

The MVP closed the navigation, storage, network, toast/modal/loading and system
information surface. Section 8 also lists the APIs a real Mini Program uses:
the picker, the scanner, location, clipboard, upload/download, WebSocket,
login, the action sheet, the capsule rectangle, the bars and the runtime theme
switch. Those APIs differ from the MVP set in three ways:

1. **They need a device surface.** A gallery, a camera, a scanner screen, a
   location provider, the system clipboard, a byte transport and a socket live
   outside the Service Runtime and outside the WebView. The runtime can validate
   and route, but it cannot open any of them.
2. **They are permission-bearing.** The specification distinguishes implicit
   permissions (part of install consent) from prompted ones. A missing prompt
   must not turn into a silent grant, and a denied prompt must not become a
   fallback.
3. **They return task objects.** `wx.uploadFile`, `wx.downloadFile` and
   `wx.connectSocket` hand back an object with progress, abort, send and close,
   while their result still arrives through `success`/`fail`. The engine must be
   able to address that object after the call returns.

Doing any of this inside the WebView or inside the engine would either leak a
native handle into script or force the runtime to fake a device. Both are
forbidden by the specification (section 3) and by the "no silent fallback" rule.

## Decision

### 1. Every new API is registered before the SDK can call it

`API_REGISTRY` in `packages/miniapp-contracts/src/apis.ts` gains one entry per
API. The bridge allowlist is derived from the registry
(`bridgeMethodAllowlist`), so an API that is not registered is answered with
`BRIDGE_UNKNOWN_METHOD` and never reaches a handler.

Two entries use the QChat namespace and only two:

| Name | Why it is not `wx.*` |
|---|---|
| `qchat.setColorScheme` | QChat owns the theme declaration (ADR 006 item 2); WeChat has no runtime switch |
| `qchat.task` | internal driver for the task object; not a WeChat API and not documented for app authors |

A WeChat API is never renamed into the QChat namespace, and a QChat API never
pretends to be `wx.*`. The registry test asserts the exact list.

Three entries document the calling shape:

- `wx.uploadFile`, `wx.downloadFile` and `wx.connectSocket` are
  `calling: "callback"` with `promise: false`. The SDK still sends one
  `bridge.request` and the host answers the same id, but the API returns a task,
  not a Promise. The rejection of the internal promise is marked handled so a
  task API cannot raise an unhandled rejection.
- `wx.onThemeChange`, `wx.offThemeChange` and `wx.getMenuButtonBoundingClientRect`
  are synchronous. The theme listeners stay inside the engine and never cross
  the bridge; the capsule rectangle is a host-measured value returned on the
  synchronous channel (ADR 010).

### 2. One permission gate, in the API host

`packages/miniapp-service-runtime/src/api-host.ts` checks
`apiByName(method)?.permission` before dispatch, on both the asynchronous and
the synchronous path:

- `network` and `storage` are implicit (`IMPLICIT_PERMISSIONS`) and count as
  granted once the package is installed.
- Every prompted permission (`camera`, `photoLibrary`, `microphone`,
  `location`, `clipboardRead`, `clipboardWrite`, `scanCode`, `fileRead`,
  `fileWrite`) is denied unless the host supplies
  `options.permission(permission)` and it returns `granted`.
- `prompt` and `denied` both answer `API_PERMISSION_DENIED`; the message names
  the permission and its state. The runtime never shows a prompt itself and
  never treats "unknown" as granted.

A camera-only pick (`sourceType: ["camera"]`) needs `camera` in addition to the
`photoLibrary` permission that `wx.chooseImage` already carries. The host grants
or denies each permission separately.

### 3. Device work is an adapter, and an absent adapter is unsupported

Each device capability is one narrow interface in
`packages/miniapp-service-runtime/src/`:

| Adapter | File | Used by |
|---|---|---|
| `ClipboardAdapter` | `clipboard.ts` | `wx.setClipboardData`, `wx.getClipboardData` |
| `MediaAdapter` | `media.ts` | `wx.chooseImage`, `wx.chooseMedia` |
| `ScannerAdapter` | `device.ts` | `wx.scanCode` |
| `LocationAdapter` | `device.ts` | `wx.getLocation` |
| `TransferAdapter` | `transfer.ts` | `wx.uploadFile`, `wx.downloadFile` |
| `SocketAdapter` | `socket.ts` | `wx.connectSocket` |
| `LoginAdapter` | `login.ts` | `wx.login` |
| `ThemeControl` | `theme-control.ts` | `qchat.setColorScheme` |

The rule is uniform: **no adapter means `API_UNSUPPORTED`**, never an in-memory
stand-in and never a partial result. `MemoryClipboardAdapter` exists for Node
tests and the desktop simulator only; a device host supplies the system
clipboard.

An adapter may reject with `ApiAdapterError(code, message)` to choose the code
the Mini App sees. `errorFromAdapter` passes that code and message through;
anything else becomes the API's documented fallback code (`API_FAILED`). This
keeps a cancelled picker, a denied system prompt and a device failure
distinguishable without inventing a code per device.

The host owns policy, the adapter owns the device:

- **Upload/download:** HTTPS only, domain allowlist, default port, no
  credentials in the URL, at most 50 headers, 8 KB of headers, the same
  forbidden headers as `wx.request`, a package-relative `filePath`, a multipart
  field name, at most 32 `formData` fields, and the request timeout. The
  adapter receives `signal` (abort) and may call `onProgress`; an adapter that
  cannot report progress simply never calls it.
- **Socket:** WSS only, allowlist, at most 8 subprotocols, a connect timeout and
  a 1 MB text message limit. Binary frames are reported as `isBinary: true`;
  the runtime version does not transport `ArrayBuffer` payloads.
- **Bars:** `#RRGGBB` only; animation duration 0–1000 ms and one of `linear`,
  `easeIn`, `easeOut`, `easeInOut`. The API emits a typed host event
  (`host.navigationBar`, `host.tabBar`) and never writes page CSS. A package
  without a declared tab bar gets `NAVIGATION_NO_TAB_BAR`.
- **Action sheet:** 1–6 labels of at most 64 characters, optional `itemColor`
  and `alertText`. The host draws it and answers `host.actionSheetResult` with
  `tapIndex`; `-1` is a dismissal and answers `API_CANCELLED`.
- **Media:** `count` 1–9, `sizeType` (`original`/`compressed`), `sourceType`
  (`album`/`camera`), `mediaType` (`image`/`video`), `maxDuration` 1–60 s and
  `camera` (`back`/`front`). An empty pick and an adapter rejection both stay
  distinguishable (`API_CANCELLED`).
- **Location:** `wgs84`/`gcj02`, `isHighAccuracy`, and
  `highAccuracyExpireTime` 3000–30000 ms. A non-finite fix is `API_FAILED`.
- **Menu button:** the six numeric fields (`width`, `height`, `top`, `right`,
  `bottom`, `left`) come from the host; a missing or non-numeric field is
  `API_UNSUPPORTED` rather than a guessed layout.

### 4. Task objects are addressed by an SDK-generated id

The SDK generates `u<n>`, `d<n>` and `w<n>` and registers the handlers inside
the engine. The id travels with the request (`taskId`); the host validates
`^[udw][0-9]{1,6}$`, keeps the `AbortController` (upload/download) or the
`SocketConnection` (socket) and answers `qchat.task` operations:

| `op` | Effect |
|---|---|
| `abort` | abort the controller, answer the original request with `API_CANCELLED`, drop the task |
| `send` | send one text frame; only a socket task accepts it |
| `close` | close the socket with code 1000–4999 and a reason of at most 123 characters, drop the task |

The host pushes events back through `notifyTask(taskId, event, data)`, which the
container wires to `SdkRuntime.taskEvent` → `__qchatTaskEvent` inside the
engine:

- upload/download: `progress`;
- socket: `open`, `message`, `close`, `error`.

`close` and `error` end the task; a later event for the same id is rejected with
`BRIDGE_PAGE_CLOSED`. A finished upload or download drops its entry as well, so
`abort` after completion is a no-op. Closing the page (`ApiHost.close()`) rejects
waiting modals and action sheets, aborts every transfer, closes every socket with
code 1000 and `"page closed"`, and answers the original request with
`BRIDGE_PAGE_CLOSED`. The SDK also drops its task table in
`__qchatRejectCalls`, so a stale id can never reach a listener.

### 5. The theme switch keeps one owner

`qchat.setColorScheme` validates `light`/`dark`/`auto` (`THEME_INVALID_VALUE`
otherwise) and forwards the value to `ThemeControl.setColorScheme`. The host
owns the declaration: it stores the override, re-resolves the current page,
re-themes the view root and pushes the resolved theme to `wx.onThemeChange`
listeners with `SdkRuntime.setTheme` → `__qchatTheme`. A page whose own
`qxColorScheme` is fixed keeps its declaration; the runtime never restyles it
(ADR 006). The Node sample host implements the control this way; a device host
does the same with its real theme source.

### 6. Login is a seam, not a WeChat credential

`wx.login` forwards to `LoginAdapter.code()` and returns `{ code }`. That code is
a short-lived, single-use QChat code, never a QChat session token and never a
WeChat code. The server exchange that turns the code into a per-app user id is
M9/M10 backend work. Without an adapter `wx.login` answers `API_UNSUPPORTED`
instead of returning a credential; the backend contract is not invented here.

### 7. Two registered APIs are honestly unsupported

`wx.createInnerAudioContext` and `wx.getFileSystemManager` are registered so a
package can discover them and the bridge allowlist stays complete, but this
runtime version has no audio surface and no sandbox file manager. Their SDK
entry points throw `API_UNSUPPORTED` immediately; they never return a
half-working object. A later milestone adds the adapter and removes the throw.

## Errors

No new error code was added: the existing `API_*` and `NETWORK_*` codes cover
every answer. `parseBridgeMessage` rejects an unknown code, so reusing them is
also the safe choice.

| Code | When |
|---|---|
| `API_UNSUPPORTED` | the host has no adapter, no UI surface, no capsule, or the API is the audio/file-manager stub |
| `API_PERMISSION_DENIED` | a prompted permission is `prompt` or `denied` |
| `API_INVALID_ARGUMENT` | a validated argument is out of range or of the wrong type |
| `API_CANCELLED` | the picker was dismissed, the sheet was dismissed, or the task was aborted |
| `API_FAILED` | the adapter failed without choosing a code, or returned an invalid result |
| `NAVIGATION_NO_TAB_BAR` | `wx.setTabBarStyle` in a package without a tab bar |
| `THEME_INVALID_VALUE` | `qchat.setColorScheme` received something other than `light`/`dark`/`auto` |
| `NETWORK_HTTPS_REQUIRED` / `NETWORK_DOMAIN_REJECTED` / `NETWORK_TIMEOUT` / `NETWORK_RESPONSE_TOO_LARGE` | the upload/download/socket policy rejected the request |
| `BRIDGE_PAGE_CLOSED` | a task, modal or sheet was waiting when the page closed, or a stale task id arrived |

## Consequences

- The registry, the bridge allowlist, the API host and the SDK cannot disagree
  about which APIs exist; a new API is one registry entry plus a handler.
- A package that calls a device API on a host without that adapter gets a
  typed, documented failure. There is no silent mock, no empty picker result and
  no fake login code.
- The runtime carries no device code. The Flutter host can implement the
  picker, the scanner, the location provider, the clipboard, the transfer and
  the socket independently, and each adapter is replaceable in tests.
- Task ids are not host handles: the engine can only name a task the SDK
  created, and the host validates the shape before touching a connection.
- Progress and socket events are pushed through one narrow channel
  (`notifyTask`), so the QuickJS and JavaScriptCore adapters need no new native
  surface beyond an engine call.
- `wx.chooseImage` needs two permissions in the camera-only case; a host that
  only implements the album flow must still answer the camera permission
  honestly.
- Device work remains `BLOCKED`: no picker, scanner, location fix, clipboard,
  upload, download or socket has run on a phone. The Node tests prove the
  validation, the permission gate, the task lifecycle and the adapter seam, not
  the device behaviour.
- The backend login exchange and the file manager stay future work; the audio
  and file APIs fail loudly until then.

## Evidence

- `packages/miniapp-contracts/src/apis.ts` — the M7 registry entries and the
  QChat namespace.
- `packages/miniapp-contracts/test/contracts.test.ts` — the namespace list, the
  allowlist and the M7 milestones.
- `packages/miniapp-service-runtime/src/api-host.ts` — the permission gate, the
  handlers, `pending()`/`close()` and the task table.
- `packages/miniapp-service-runtime/src/{adapter-error,clipboard,media,device,transfer,socket,login,theme-control}.ts`
  — the adapter seams and `ApiAdapterError`/`errorFromAdapter`.
- `packages/miniapp-service-runtime/src/sdk.ts` — task objects,
  `__qchatTaskEvent`, `__qchatTheme`, `qchat.setColorScheme` and the `wx.*`
  wrappers.
- `packages/miniapp-service-runtime/src/sdk-runtime.ts` — `setTheme` and
  `taskEvent`.
- `packages/miniapp-service-runtime/test/api-host.test.ts` — permission gate,
  bars, action sheet, clipboard, media, scan, location, upload/download,
  socket, login, theme, menu button (18 new tests).
- `packages/miniapp-service-runtime/test/wx-sdk.test.ts` — theme listeners,
  `qchat.setColorScheme`, menu button, task objects and the audio/file stubs
  (8 new tests).
- `packages/miniapp-test-harness/src/host.ts` — adapter options, `notifyTask`
  and the sample `ThemeControl`.
- `packages/miniapp-test-harness/test/host-api.test.ts` — the runtime theme
  switch re-themes the open page.
- ADR 006, ADR 010, ADR 011, ADR 012, ADR 017, ADR 019, section 8 of the
  specification.
