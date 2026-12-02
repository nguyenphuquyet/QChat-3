# ADR 039 — The installed Mini App boots a real on-device Service Runtime

- **Status:** ACCEPTED (M11 task 4b). Amended 2026-12-01: §7 also records the
  inbound `view.event` route, which the first device run was missing
  (`STATUS.md` §22.31).
- **Date:** 2026-11-30
- **Milestone:** M11 (QChat integration and production)
- **Implements:** the launch half of `docs/qapp-removal.md` rows 1–4 and 17–20;
  ADR 038 §2 (`features/miniapps_host`) and §3 (installer-owned bytes).
- **Related:** ADR 011/018 (system WebView page host), ADR 017/019 (QuickJS and
  JavaScriptCore engines), ADR 033 (telemetry), ADR 038 (store and retirement).

## Context

The V8.7 architecture is two processes:

- one system WebView draws a page from a `view.render` bridge event and sends
  `view.event` back;
- a Service Runtime owns the Mini App's JavaScript, the SDK, the module loader,
  the WXML compiler output and the render diff.

The page host shipped in M5/M6. The service runtime was written as TypeScript
packages for Node and the desktop IDE, but **no shipped mobile artifact ever
booted it**. `MiniAppHostScreen` accepted a controller, the M6 spike built a
fixed tree by hand and sent it, and the store's detail screen had no working
launcher. Task 4 stopped at the Open seam and recorded this as task 4b instead of
shipping a button that opens a blank page.

Two hard constraints shape the fix:

1. A Mini App's JavaScript must not run in the renderer process. The WebView
   serves the page tree only; the service code stays in the isolated engine.
2. The engine is QuickJS on Android and JavaScriptCore on iOS. It has no Node
   built-ins, no `setTimeout` in QuickJS, no `structuredClone`, and no host
   object other than the one Dart evaluates into it.

## Decision

### 1. One generated bundle, one JSON global

`packages/miniapp-device-host` is a new workspace package. `entry.ts` installs a
single global:

```js
globalThis.__qchatDeviceHost = {
  version: 1,
  command(json) { /* -> envelope */ }
};
```

`scripts/build-miniapp-device-host.mjs` bundles it with esbuild as an IIFE
(`platform: neutral`, `target: es2020`, no Node built-ins) into
`apps/mobile/assets/miniapp/service-host.js`. The asset is committed; CI runs
`scripts/check-miniapp-device-host.mjs`, which rebuilds into an ignored scratch
directory and compares bytes, so a source edit without a rebuild fails.

The bundle is pure TypeScript output: no `node:*`, `Buffer`, `process`,
`structuredClone`, `URL` or `TextEncoder`. The compiler and service-runtime
packages therefore expose pure subpaths (`./view-bundle`, `./components`,
`./wxml-compiler`, `./engine`, `./sdk-runtime`, `./wxs-event`) and mark
themselves side-effect free, instead of dragging their Node adapters into the
bundle.

### 2. The command protocol

Every interaction is one JSON string in and one object out:

```
{ "name": "boot" | "open" | "event" | "respond" | "theme" | "timers"
         | "storage" | "destroy", "payload": ... }

{ "ok": true|false, "messages": [...], "nextTimer": milliseconds|null,
  "error": { "code": ..., "message": ... }? }
```

`messages` is the only channel back to Dart:

| kind | meaning |
| --- | --- |
| `view.render` | `{pageId, seq, update}` for the WebView; a `tree` may also carry the page's `css` |
| `view.theme` | the page's resolved `light`/`dark` |
| `view.destroy` | the page must remove its tree; the view stays open for the page below |
| `host.request` | `{id, method, params}` the Dart host must answer |
| `storage.write` | `{op: set|remove|clear, key?, value?}` write-behind |
| `console` | a bounded `{level, message}` line |

The protocol is versioned (`DEVICE_HOST_PROTOCOL = 1`). Dart refuses a bundle
that reports another version with `RUNTIME_CRASH`; it never guesses at a newer
surface.

### 3. The engine is the app's own context

`createDeviceEngine` implements the shared `ServiceEngine` contract inside the
evaluated bundle: indirect `eval` is a global script, exactly like Android's
`JS_Eval(..., JS_EVAL_TYPE_GLOBAL)` and iOS's `evaluateScript`, and
`defineGlobal` is a plain assignment. The SDK, module loader, `renderWxml`,
`diffRenderTree`, custom components and WXS runtime all run there.

`loadDevicePackage` reads only the verified installed text: `app.json`,
`build/view.json`, and every `.js` module. It never compiles WXML or WXSS on the
device. The compiled pages must match `app.json`, and every file path is checked
again; a disagreement is `RUNTIME_CRASH`, not a fallback to sources.

### 4. Timers are the host's clock

QuickJS has no timer queue. The bundle installs a queue, and every envelope
reports `nextTimer` (milliseconds until the next due timer, or `null`). The Dart
host schedules one `Timer`, sends the `timers` command with `now`, and the
bundle runs everything due. Intervals re-arm from the same clock; a throwing
callback is reported once and is not retried.

### 5. Storage is answered synchronously and written behind the page

`wx.getStorageSync` and friends run inside the engine, so they must not await a
platform channel. The bundle keeps the values in memory, answers immediately,
and pushes a `storage.write` message. The Dart host applies it to
`<app>/storage.json` one write at a time. A corrupt file is moved aside as
`storage.json.corrupt-<millis>` and the app starts empty, so support can still
inspect the bytes.

### 6. An unimplemented API is `API_UNSUPPORTED`

A `host.request` the device does not implement is answered with
`API_UNSUPPORTED`, which reaches the page's `fail` callback. Task 4b implements
only `wx.showToast` (through the QChat toast). It never returns a made-up
success, and a command envelope that is not an object is a crash, not a default.

### 7. The Dart host owns lifecycle and serialization

`apps/mobile/lib/features/miniapps_host/miniapp_service_host.dart`:

- evaluates the bundle once, checks the protocol, then sends `boot` with the
  config (identity, theme, files, query, storage, system info) and `open` for the
  entry route;
- serializes every command through one future chain, because the engine is
  single-threaded and QuickJS is not re-entrant across an `await`;
- forwards `view.render` / `view.theme` / `view.destroy` as full bridge events
  (`v`, `kind`, `appId`, `sessionId`, `pageId`, `event`, `payload`);
- routes every inbound `view.event` back into the engine as the `event`
  command (`handler`, `type`, `detail`, `dataset`, `catch`, `timeStamp`), which
  is what runs a page handler; the route is `routeSessionEvent` in
  `miniapp_launcher.dart`, so a test proves it without a WebView (`STATUS.md`
  §22.31);
- turns `storage.write` into the app store, `host.request` into a toast or an
  `API_UNSUPPORTED` response, and `console` into a bounded log callback;
- reports the first failure with its real `code` and stops the timer, so the
  screen shows a diagnostic instead of a page that never paints.

The engine seam is `miniapp_js_engine.dart` (`MiniAppJsEngine` /
`QjsMiniAppEngine`), so tests drive the host with a fake and never touch a
platform channel.

### 8. Launch is an explicit, bounded read

`miniapp_launcher.dart` opens one installed version:

1. `MiniAppInstallPaths.versionDir` gives the installer's own directory;
2. `readInstalledMiniApp` checks `install.json` (format, app id, version) and
   reads only `app.json`, `build/view.json` and `.js` files, with per-file and
   total byte ceilings;
3. `install.json` now records the manifest `entry`, so the launcher opens the
   declared page (falling back to the first page only when the marker has none);
4. `MiniAppAppStorage` loads the per-app values;
5. the screen boots the host on `view.ready` and disposes it with the route;
6. `_systemInfo` measures the documented fields from `MediaQuery` and the
   platform; `theme` and `SDKVersion` stay the engine's to resolve.

The launch is Android/iOS only. Another platform gets an explicit message, not a
platform view that cannot exist. The detail screen now shows **Open** when a
launcher is available (or when the caller injects one) and passes the installed
version, not the store's latest.

`MiniAppHostScreen.onReady` now receives a `MiniAppHostBridge` (send, report
error, toast) and `onDispose` closes the engine before the platform view is torn
down. The bridge cannot send before `view.ready`, because the native view drops
an early message.

### 9. Android drains promise jobs inside the eval

The SDK resolves bridge calls with promises. Android's `nativeEval` now drains
`JS_ExecutePendingJob` (at most 256 jobs, inside the same deadline) before
returning the envelope, so a `wx.*` success handler has finished by the time
Dart reads it. iOS's JavaScriptCore drains its own job queue. The timeout still
bounds both, and a timed-out iOS runtime is discarded as ADR 019 says.

## Consequences

- The mobile app ships one more generated asset (185,445 bytes) and one new
  workspace package; `pnpm check:miniapp` fails when the asset is stale.
- A Mini App can now boot, render, handle taps, navigate, keep per-app storage
  and follow the host theme end to end. Everything else is `API_UNSUPPORTED`
  until a later task implements it.
- The service runtime still runs on the platform engines, not in the WebView;
  the page never receives the app's modules.
- No production package can be installed yet (`miniAppTrustedPackageKeys` is
  empty until the signing service issues the key), so the launcher is exercised
  with fixture packages on a device.
- Real QuickJS/JavaScriptCore execution, a real installed package, WebView
  rendering and every device claim remain `BLOCKED` until a phone and a deployed
  server exist.

## Alternatives rejected

- **Run the service runtime in the WebView.** The specification forbids it and
  it would give the page direct access to the service code.
- **Rework the Node service runtime per command.** It imports Node adapters and
  the harness; bundling it whole is smaller, tested once, and keeps the Node
  and device hosts on the same renderer.
- **Keep the M6 spike tree as the launch.** A fixed tree is not a Mini App and
  would hide a missing runtime behind a convincing screen.
- **Answer unsupported APIs with success.** A silent success is the failure mode
  the validation rules forbid; `API_UNSUPPORTED` is visible to the page and to
  the reporter.

## Evidence

- `packages/miniapp-device-host`: typecheck clean, 14/14 tests (boot/open,
  patch, host request, storage, navigation, theme, route refusal, destroy,
  missing bundle, `splitUrl`, timers).
- `apps/mobile`: `flutter analyze --no-pub` clean; 12 new
  `miniapp_service_host_test.dart` cases and 8 new
  `miniapp_launcher_test.dart` cases; the store/detail/installer suites still
  pass. The full mobile suite was not run in this task.
- `node scripts/check-miniapp-device-host.mjs` reports the committed asset
  matches the build.
- Labels: the protocol, Dart host, file reading, storage write-behind, toast and
  error paths are `VERIFIED` by tests. QuickJS/JavaScriptCore execution, a real
  package install and every page on a phone are `BLOCKED`.
