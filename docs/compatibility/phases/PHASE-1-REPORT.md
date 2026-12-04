# PHASE 1 — basic APIs and route surface

Date: 2026-12-03
Pinned base library: **v3.18.1** (ADR 005)
Source list: `wechat_miniprogram_runtime_functions_full.md` (928 entries)

## Scope

PHASE 1 extends the existing WebView-first runtime with the basic `wx.*`
surface, the route observers, and the first host-drawn device surfaces. Nothing
in this phase adds a second renderer, navigation stack, API registry or bridge:
`WXML → DOM → WXSS → CSS → System WebView` is unchanged, and every API still
leaves the engine as `bridge.request`, `host.sync` or `host.request`.

## Implemented

### Runtime (`packages/miniapp-service-runtime/src/sdk.ts`)

- Route observers: `wx.onBeforePageLoad`, `onAfterPageLoad`,
  `onBeforePageUnload`, `onAfterPageUnload`, `onBeforeAppRoute`, `onAppRoute`,
  `onAppRouteDone` and their `off*` twins. They fire from `openPage`/`unload`
  with `{ path, query, pageId }`.
- `wx.onLazyLoadError` / `offLazyLoadError`, `wx.onAudioInterruptionBegin` /
  `End` / `off*`, `wx.getApiCategory`, `wx.onApiCategoryChange` / `off*`. The
  host drives them through `__qchatLazyLoadError`, `__qchatAudioInterruption`
  and `__qchatApiCategory`.
- `wx.requestIdleCallback` / `cancelIdleCallback` with a real deadline
  (`didTimeout`, `timeRemaining`).
- `wx.env` and `wx.getSkylineInfoSync` / `getSkylineInfo` (Skyline is honestly
  reported as unsupported because QChat renders with the System WebView).
- `wx.getRendererUserAgent` returns the System WebView's real user agent:
  Android reads `settings.userAgentString`, iOS evaluates `navigator.userAgent`
  inside the page, and the Dart host answers with `{ userAgent }`. A platform
  that cannot read it answers `API_UNSUPPORTED` instead of inventing a string.
- `wx.getDeviceBenchmarkInfo`,
  `wx.getPluginUpdateManager` (fails with `API_UNSUPPORTED`: no plugin runtime),
  `wx.updateWeChatApp`.
- `wx.postMessageToReferrerPage` / `MiniProgram`, `wx.preloadWebview`,
  `wx.preloadSkylineView`, `wx.preloadAssets`, `wx.preDownloadSubpackage`
  (task with `onProgressUpdate`).
- `wx.getUserCryptoManager` (`getRandomValues`, `getLatestUserKey`) and
  `fillRandom`.
- `PerformanceEntry`, the full `wx.getPerformance()` surface (`now`,
  `timeOrigin`, `mark`, `measure`, `clearMarks`, `clearMeasures`, `addEntries`,
  `getEntries*`, `createObserver`, `setBufferSize`), `wx.reportPerformance`,
  plus navigation/render entries recorded by `openPage`.
- `LogManager` / `RealtimeLogManager` with `tag`, `setFilterMsg` /
  `addFilterMsg`, `getCurrentState`, and console-backed output.
- `wx.showModal` forwards `editable` / `placeholderText`; `wx.vibrateShort` /
  `vibrateLong` were added.
- Navigation and window chrome: `wx.setNavigationBarTitle`,
  `wx.showNavigationBarLoading`, `wx.hideNavigationBarLoading`,
  `wx.setBackgroundColor`, `wx.setBackgroundTextStyle` and the colour validator
  behind `wx.setNavigationBarColor`. They validate their options in the engine
  (a named colour such as `"white"` is rejected, as WeChat does) and then settle
  through the bridge.
- Tab bar: `wx.showTabBar`, `wx.hideTabBar`, `wx.showTabBarRedDot`,
  `wx.hideTabBarRedDot`, `wx.setTabBarItem`, `wx.setTabBarBadge`,
  `wx.removeTabBarBadge` are declared and reject with a real
  `API_UNSUPPORTED` through `unsupportedCall`, so `fail` / `complete` run and the
  returned Promise rejects — never a silent no-op or a fake success.
- Batch storage: `wx.batchSetStorageSync(kvList)`,
  `wx.batchSetStorage({ kvList })`, `wx.batchGetStorageSync(keyList)` and
  `wx.batchGetStorage({ keyList })`. The setter accepts `[{ key, value }]` (the
  WeChat shape, not `data`), the sync getter returns values in `keyList` order
  with `""` for a missing key, and the async getter resolves `{ data: values }`.
  Both validate every key in the engine before the host persists anything.
- Settings openers: `wx.openAppAuthorizeSetting` and
  `wx.openSystemBluetoothSetting` post an empty request and settle through
  `success` / `fail` / `complete` and the returned Promise. They take no
  parameters, matching the official signatures.
- Earlier batch retained: `selectOwnerComponent`, `hasBehavior`, `getPageId`,
  `clearAnimation`, `groupSetData`, `__qchatBehaviors`, page `getTabBar`.

### Contracts (`packages/miniapp-contracts/src/apis.ts`)

Every method above has an `API_REGISTRY` entry, so `__qchatCall` no longer
rejects it with `BRIDGE_UNKNOWN_METHOD`. `wx.getLatestUserKey` is a flat method
name because the registry validates `wx.<identifier>`.

### Device host (`packages/miniapp-device-host`)

- `syncApi` answers `wx.getEnv` (`USER_DATA_PATH: "qchat://usr"`) and
  `wx.getSkylineInfoSync` (`isSupported: false`).
- `console.group` / `groupCollapsed` / `groupEnd` indent output by two spaces in
  both the device engine and the Node engine.

### Dart host (`apps/mobile`)

- `MiniAppHostActions` and `MiniAppServiceHost._answerRequest` now answer
  `wx.showToast`, `wx.hideToast`, `wx.showLoading` / `wx.hideLoading` (host
  HUD with optional mask), `wx.showModal` (including `editable`),
  `wx.showActionSheet` (cancel → `API_CANCELLED`), `wx.setClipboardData`,
  `wx.getClipboardData`, `wx.vibrateShort` / `vibrateLong` and
  `wx.reportPerformance`.
- `miniapp_launcher.dart` provides those actions with the QChat design system
  (`showQChatDialog`, `showQChatSheet` + `QChatOverlayAction`, `QChatTextInput`),
  the platform clipboard and `HapticFeedback`.
- `miniapp_host_screen.dart` draws `wx.showLoading` as the WeChat HUD above the
  WebView; `mask: true` blocks the page, `mask: false` keeps it interactive.
  An error clears the HUD so a failed page never sits behind a spinner.
- Any action the build cannot provide stays `null`, so the page receives
  `API_UNSUPPORTED` rather than a fake success.
- Navigation and background chrome: the device host answers
  `wx.setNavigationBarColor`, `wx.setNavigationBarTitle`,
  `wx.showNavigationBarLoading`, `wx.hideNavigationBarLoading`,
  `wx.setBackgroundColor` and `wx.setBackgroundTextStyle` with
  `API_UNSUPPORTED` and the message "…without a navigation bar". QChat draws
  every Mini App page full screen with only the capsule, so there is no
  navigation bar, tab bar or pull-down surface to repaint; `<page-meta>` still
  tints the status bar.
- `wx.getRendererUserAgent` is answered from the attached WebView controller
  (`MiniAppWebViewController.userAgent()`), not from a hard-coded string. The
  controller asks the native platform view over `qchat/miniapp/<viewId>`.
- `wx.getWindowInfo` is answered by the device host, not only by the Node
  harness: the synchronous API derives the viewport from the Dart `systemInfo`
  snapshot (window and screen size, pixel ratio, status bar, safe-area insets)
  and falls back to the window size when a field is missing. `screenTop` is 0
  because QChat draws the page from the top of the screen.
- `wx.openAppAuthorizeSetting` and `wx.openSystemBluetoothSetting` open the
  system pages through the native view:
  - Android: `ACTION_APPLICATION_DETAILS_SETTINGS` with the QChat package URI and
    `ACTION_BLUETOOTH_SETTINGS`, both started with `FLAG_ACTIVITY_NEW_TASK`.
  - iOS: `UIApplication.openSettingsURLString` for the app's own settings; iOS
    exposes no public URL for the Bluetooth screen, so
    `wx.openSystemBluetoothSetting` answers false and the runtime rejects with
    `API_UNSUPPORTED`.
  - A missing action, a torn-down view or a platform that refuses the intent
    answers `API_UNSUPPORTED`, never a fake success.
- `wx.makePhoneCall` and `wx.sendSms` open the OS composer instead of a WeChat
  service:
  - Android: `ACTION_DIAL` with `tel:<number>` (prefill only, so no
    `CALL_PHONE` permission) and `ACTION_SENDTO` with `smsto:<number>` plus the
    `sms_body` extra when the page supplied `content`.
  - iOS: `tel:` through `UIApplication.open`, and
    `MFMessageComposeViewController` for SMS so `content` can be prefilled. A
    device that cannot send text (`canSendText()` false) answers
    `API_UNSUPPORTED` instead of opening a composer that would drop the body.
  - The call settles once the platform accepted the intent. Neither call reports
    whether the user dialled or sent anything, which matches WeChat; a missing
    action, a torn-down view or a refused intent answers `API_UNSUPPORTED`.
- `wx.getBatteryInfo` and `wx.getBatteryInfoSync` read the platform battery at
  launch, so the device answers with the real level and charging state instead
  of the harness-only value:
  - Android reads the sticky `ACTION_BATTERY_CHANGED` broadcast
    (`EXTRA_LEVEL` / `EXTRA_SCALE` / `EXTRA_STATUS`).
  - iOS enables `UIDevice.isBatteryMonitoringEnabled` and reads `batteryLevel` /
    `batteryState`; a device that still reports no level leaves the value out.
  - When the platform cannot read it, the host omits `batteryInfo` and both APIs
    fail with `API_UNSUPPORTED` instead of inventing a percentage.
- `wx.getNetworkType` is answered live by the platform, not from a launch-time
  snapshot, so a Wi-Fi toggle or a dropped link is reflected in the next call:
  - Android reads the active `ConnectivityManager` transport
    (Wi-Fi / Ethernet / cellular) and maps the telephony radio technology to
    `2g` / `3g` / `4g` / `5g`; no active network answers `none`.
  - iOS reads the `SCNetworkReachability` flags for Wi-Fi versus cellular and
    maps the CoreTelephony radio technology to the same generation names.
  - A platform that cannot measure the connection, or a torn-down view, answers
    `API_UNSUPPORTED` instead of guessing a network.
- The screen controls drive the host window, not a WeChat service:
  - `wx.setKeepScreenOn` sets `WebView.keepScreenOn` on Android and
    `UIApplication.isIdleTimerDisabled` on iOS.
  - `wx.getScreenBrightness` reads the Activity window override (falling back
    to the 0-255 system level) on Android and `UIScreen.main.brightness` on iOS.
  - `wx.setScreenBrightness` changes the app window's `screenBrightness` on
    Android, so the user's global brightness is untouched and no `WRITE_SETTINGS`
    permission is needed; iOS uses `UIScreen.main.brightness`.
  - A platform that refuses the request answers `API_UNSUPPORTED`; an
    out-of-range `value` is `API_INVALID_ARGUMENT` before it reaches the host.
- `wx.onNetworkStatusChange` / `wx.offNetworkStatusChange` receive live
  connectivity changes instead of polling `wx.getNetworkType`:
  - Android registers a `ConnectivityManager.NetworkCallback` (available, lost,
    capabilities changed) and reads the same transport/radio mapping as
    `wx.getNetworkType`; iOS runs an `NWPathMonitor` and maps the path.
  - The native monitor starts only after Dart sends `ready`, deduplicates an
    unchanged snapshot and publishes `{ isConnected, networkType }` on the main
    thread.
  - The Dart host forwards the event to the device host as a `networkStatus`
    command, and the SDK delivers one fresh event object per listener; `off`
    without a callback removes them all.
- `wx.createAnimation` exposes every documented step, including the 3D and
  matrix ones that were missing from the first list (`translate3d`, `rotate3d`,
  `scale3d`, `scaleZ`, `skew`, `matrix`, `matrix3d`). The view runtime turns each
  step into a Web Animations keyframe in the system WebView, so `bindanimationstart`
  / `bindanimationend` keep firing and no second renderer is involved.
- The legacy `wx.createCanvasContext` surface is complete: every documented
  drawing call, including `arcTo` and `setTransform`, is forwarded over the
  validated `qchat.canvas` channel and applied to the real 2D context in the
  system WebView. Gradients keep their `addColorStop` steps. `createPattern`
  stays `MISSING` because a cross-bridge image pattern is not implemented yet.
- `wx.getLogManager` and `wx.getRealtimeLogManager` write real tagged, filtered
  lines to the page console (`tag()` returns a manager that prefixes every line),
  and `getCurrentState()` reports the start time, runtime version and route. No
  WeChat remote log service is involved, so the lines stay on the device.
- `wx.getAppAuthorizeSetting` reports the app's real privacy state. Android reads
  `checkSelfPermission` for media, camera, microphone, location and Bluetooth,
  the notification switch, and whether only coarse location was granted; iOS
  reads AVFoundation, Photos, CoreLocation, CoreBluetooth and
  `UNUserNotificationCenter`. A device that cannot read it fails the call with
  `API_UNSUPPORTED` instead of returning a made-up `not determined`.
- `wx.getSystemSetting` reports the real device switches: Android reads the
  Wi-Fi adapter, the Bluetooth adapter, the location switch and the current
  orientation; iOS reads location, orientation and Bluetooth. A switch the
  platform refuses to expose (for example iOS has no public Wi-Fi switch) is
  absent instead of being guessed.

## Navigation bar and tab bar are honestly unsupported

QChat renders each Mini App full screen behind the capsule: no navigation bar,
no tab bar, no pull-down refresh surface. The spec allows a host to lack these
surfaces, so the APIs are declared and validated but never faked:

- the Node harness still exercises the validation/event path where a surface
  exists;
- the device host rejects the call with `API_UNSUPPORTED` and a reason;
- `docs/compatibility/wechat-runtime-overrides.json` records the 14 entries as
  `BLOCKED` / `PLATFORM_LIMITATION` so the generated matrix cannot claim they
  work on a device.

`<page-meta>`'s `navigationBarBackgroundColor` and `navigationBarTextStyle`
stay real: they tint the status bar area drawn by `miniapp_host_screen.dart`.

## Evidence

| Check | Result |
| --- | --- |
| `pnpm --filter @qchat/miniapp-contracts exec tsc --noEmit` | pass |
| `pnpm --filter @qchat/miniapp-service-runtime exec tsc --noEmit` | pass |
| `pnpm --filter @qchat/miniapp-device-host exec tsc --noEmit` | pass |
| `pnpm --filter @qchat/miniapp-test-harness exec tsc --noEmit` | pass |
| `pnpm test:miniapp` | pass (all packages) |
| `wx-sdk.test.ts` | 45 pass |
| `api-host.test.ts` | 44 pass |
| `host.test.ts` | 33 pass |
| `miniapp_service_host_test.dart` | 40 pass |
| `miniapp_host_screen_test.dart` + service host | 34 pass combined |
| `flutter analyze --no-pub` | No issues found |
| `pnpm check:miniapp` | pass (isolation, assets, service-host) |
| `node scripts/build-miniapp-device-host.mjs` | `service-host.js` rebuilt |
| `node scripts/sync-miniapp-webview-assets.mjs` | 2 assets synced |

No physical device was used. Every device-only claim below stays `BLOCKED`.

## Inventory after this phase

Generated by `node scripts/build-wechat-inventory.mjs`:

| Status | Entries |
| --- | ---: |
| VERIFIED | 198 |
| IMPLEMENTED | 167 |
| PARTIAL | 8 |
| MISSING | 437 |
| NOT_APPLICABLE | 2 |
| BLOCKED | 45 |
| UNSUPPORTED | 20 |
| DEFERRED | 51 |
| **Total** | **928** |

Before the settings slice the matrix was `VERIFIED 142`, `IMPLEMENTED 76`,
`PARTIAL 8`, `MISSING 674`, `BLOCKED 14`, `DEFERRED 14`. The batch-storage
slice moved four APIs from `MISSING` to `VERIFIED`; the settings slice moved
`wx.openAppAuthorizeSetting` and `wx.openSystemBluetoothSetting` the same way.
The phone/SMS slice moved `wx.makePhoneCall` and `wx.sendSms` from `MISSING` to
`IMPLEMENTED` (native compiles in CI, not device-verified). The screen slice
moved `wx.setKeepScreenOn`, `wx.getScreenBrightness` and
`wx.setScreenBrightness` the same way. The connectivity-event slice moved
`wx.onNetworkStatusChange` and `wx.offNetworkStatusChange` from `MISSING` to
`IMPLEMENTED` (native compiles in CI, not device-verified), and the animation
slice moved all 19 `Animation.*` steps to `IMPLEMENTED`. The canvas slice moved
the 37 implemented `CanvasContext.*` / `CanvasGradient.*` rows the same way;
`CanvasContext.createPattern` stays `MISSING`. The log-manager slice moved the
16 `LogManager.*` / `RealtimeLogManager.*` / `RealtimeTagLogManager.*` rows to
`IMPLEMENTED`, and the truncated `RealtimeLogManager.in` row to
`NOT_APPLICABLE`. The authorization slice moved `wx.getAppAuthorizeSetting` from
`VERIFIED` (Node harness only) to `IMPLEMENTED`, because the device path now
reads the real permission state and its native code compiles in CI but has not
run on a physical device. The device-switch slice did the same for
`wx.getSystemSetting`: Android reads the Wi-Fi, Bluetooth and location switches
and the orientation, and iOS reads the ones it exposes, leaving out a switch the
platform cannot measure. The EventChannel slice proved the navigation channel
end to end: `emit`, `on`, `once` and `off` travel from the opener's success
callback to the opened page's `getOpenerEventChannel()`. The
`IntersectionObserver` slice gave `observe`, `relativeTo`, `relativeToViewport`
and `disconnect` real measurements: a viewport margin expands the reference
rect, `relativeTo` measures against the named node, and `disconnect` cancels a
pending measurement before it queries the page. The `FileSystemManager` slice
gave the path-based family a real sandbox: the engine normalizes only absolute
paths under `qchat://usr`, seeds its tree from `qchat.fs.load`, and mirrors every
mutation through `qchat.fs.save` into `<app>/files.json`. Read, write, append,
copy, rename, mkdir, readdir, stat, truncate, unlink and rmdir have both their
callback/Promise and Sync forms; the descriptor family (`open`/`close`/`read`/
`write`/`fstat`/`ftruncate` and their `Sync` twins) reads and writes the same
tree through an in-engine descriptor table, while the zip, savedFile and
getFileInfo families stay `MISSING`. The keyboard slice added
`wx.onKeyboardHeightChange`/`wx.offKeyboardHeightChange`,
`wx.hideKeyboard` and `wx.getSelectedTextRange`: the height is the Flutter
window's bottom view inset pushed through the device host, and hide/selection
travel as a `view.command` with the `keyboard` tag so the WebView blurs or
inspects the focused field. They stay `IMPLEMENTED` because the physical
keyboard is device-only. The saved-file slice added `saveFile`/`saveFileSync`,
`getSavedFileList`, `removeSavedFile`, `getFileInfo` and the deprecated `wx.*`
aliases over the same sandbox: files under `/saved` persist, `saveFile` moves the
temp file, `getFileInfo` computes an in-engine md5/sha1 digest, and
`wx.saveFileToDisk` is `NOT_APPLICABLE` as a PC-only API.

The 45 `BLOCKED` rows are curated in
`docs/compatibility/wechat-runtime-overrides.json`. The navigation-bar /
background / tab-bar APIs use `PLATFORM_LIMITATION` because QChat draws no
navigation chrome. The `wx.worklet`, `wx.router` and `ScrollViewContext` families
are `PLATFORM_LIMITATION` too: they exist only on the Skyline renderer, and
`wx.getSkylineInfoSync` reports `isSupported: false` because WXML is drawn by the
system WebView. `requirePlugin` and `PluginUpdateManager.*` use
`RUNTIME_MISSING` because no WeChat plugin registry exists. `wx.getRendererUserAgent`,
`wx.makePhoneCall` and `wx.sendSms` are curated as `IMPLEMENTED` because their
native code compiles in CI but has not run on a physical device.

## Remaining PHASE 1 items

- No unhandled regression remains. The `MISSING` rows are the hardware,
  WeChat-service and not-yet-built API groups tracked in the generated matrix;
  PHASE 2 (route) continues from here.

## Blockers

- `HARDWARE_REQUIRED` / `BLOCKED`: Bluetooth, NFC, Wi-Fi, sensors, HCE,
  camera/microphone capture need real devices and native adapters. Node tests
  cannot close them.
- `EXTERNAL_SERVICE_REQUIRED`: WeChat-owned services (official accounts,
  Channels, social share, ads) need credentials and a live service.
- `DEFERRED`: payment stays out of scope by policy; its inventory entries are
  kept.
- `RUNTIME_MISSING`: no plugin runtime, so `wx.getPluginUpdateManager` honestly
  fails and `requirePlugin` stays reserved for a future plugin loader.
