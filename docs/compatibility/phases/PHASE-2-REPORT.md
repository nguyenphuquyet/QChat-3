# PHASE 2 REPORT — SDK FACADE, BASIC, SYSTEM, UPDATE, LOG, PERFORMANCE VÀ SUBPACKAGE

Trạng thái: **đóng**.

Số liệu lấy từ `docs/compatibility/wechat-runtime-implementation-inventory.json`
sau khi chạy `pnpm docs:compat` (nền commit `fb802e6`, slice đóng phase là cầu
nối settings/audio và phân loại các API còn lại).

## 1. Phạm vi đã xử lý

- **SDK facade và hạ tầng**: một `wx` object duy nhất, `__qchatCall`/
  `__qchatResponse`, callback/Promise/`complete`, Task object, event
  subscription, `canIUse`, `wx.env`.
- **Basic API**: `wx.getSystemInfo(Sync)`, `getDeviceInfo`, `getAppBaseInfo`,
  `getWindowInfo`, `getSystemSetting`, `getAppAuthorizeSetting`,
  `getLaunchOptionsSync`, `getEnterOptionsSync`, `getAccountInfoSync`, các helper
  base64, `wx.getRendererUserAgent`, `wx.getApiCategory` và `wx.env`.
- **System API**: mở màn hình quyền của app và màn hình Bluetooth của hệ điều
  hành qua cầu nối host mới.
- **Update API**: `wx.getUpdateManager` và bốn sự kiện `UpdateManager.*` (chưa có
  luồng tải bản cập nhật thật, nên `PARTIAL`).
- **Application lifecycle event**: `onShow`/`onHide`, `onError`, `onPageNotFound`,
  `onUnhandledRejection`, `onThemeChange`, `onApiCategoryChange`,
  `onLazyLoadError`, bốn sự kiện ngắt âm thanh.
- **Route event**: bảy cặp `on*AppRoute`/`on*PageLoad`/`on*PageUnload` cùng
  `wx.rewriteRoute`, đã mô tả ở báo cáo PHASE 3.
- **Debug/Log**: `console` của engine, `wx.setEnableDebug`, `wx.getLogManager` và
  `wx.getRealtimeLogManager`.
- **Performance**: `wx.getPerformance`, `PerformanceObserver`, buffer, và phân
  loại `wx.reportPerformance`.
- **Subpackage / Mã hóa**: `wx.preloadAssets`, `wx.preDownloadSubpackage`,
  `PreDownloadSubpackageTask.onProgressUpdate`, `wx.getUserCryptoManager`,
  `UserCryptoManager.getRandomValues`, `UserCryptoManager.getLatestUserKey`.

Slice đóng phase bổ sung hai nhóm host và phân loại phần còn lại:

- **Settings**: `wx.openAppAuthorizeSetting` và
  `wx.openSystemBluetoothSetting` đi qua `MethodChannel('qchat/miniapp/system')`.
  Android mở `Settings.ACTION_APPLICATION_DETAILS_SETTINGS` và
  `Settings.ACTION_BLUETOOTH_SETTINGS`; iOS mở
  `UIApplication.openSettingsURLString` và trả `API_UNSUPPORTED` cho Bluetooth vì
  iOS không có URL công khai cho màn hình đó. Thiếu cầu nối trả
  `API_UNSUPPORTED`, hệ thống từ chối trả `API_FAILED`; không có success giả.
- **Audio interruption**: bốn listener `wx.on/offAudioInterruptionBegin/End` nhận
  luồng `AudioSession.interruptionEventStream` của `audio_session` ở
  `miniapp_launcher.dart`; Dart chuyển `begin` qua
  `MiniAppServiceHost.audioInterruption`, device host gọi
  `SdkRuntime.audioInterruption` và engine phát `__qchatAudioInterruption`.
- **Lazy load**: `wx.onLazyLoadError`/`offLazyLoadError` giữ listener và hook
  `__qchatLazyLoadError` thật; QChat cài toàn bộ subpackage trong một bundle nên
  chưa có loader nào phát sự kiện.
- **Preload**: `wx.preloadWebview` xác nhận trạng thái một WebView dùng chung của
  phiên, không tạo WebView thứ hai.
- **Phân loại**: `wx.reportPerformance` → `BLOCKED`
  `EXTERNAL_SERVICE_REQUIRED`; `wx.preDownloadSubpackage` và
  `PreDownloadSubpackageTask.onProgressUpdate` → `DEFERRED` tới khi có pipeline
  tách gói.

## 2. API inventory thuộc phase

Theo `planPhase = "PHASE 2"`: **117 entry**.

| Nhóm | Entry |
| --- | --- |
| 1 / Cơ bản | 4 |
| 1 / Hệ thống | 14 |
| 1 / Cập nhật | 10 |
| 1 / Vòng đời | 5 |
| 1 / Sự kiện cấp ứng dụng | 20 |
| 1 / Sự kiện route | 14 |
| 1 / Debug / Log | 27 |
| 1 / Hiệu năng | 18 |
| 1 / Subpackage / Mã hóa | 5 |
| **Tổng** | **117** |

## 3. Số lượng theo trạng thái

| Trạng thái | Số lượng |
| --- | --- |
| VERIFIED | 76 |
| IMPLEMENTED | 6 |
| PARTIAL | 21 |
| MISSING | 0 |
| BLOCKED | 5 |
| UNSUPPORTED | 6 |
| VERSION_DEPENDENT | 0 |
| DEFERRED | 3 |
| NOT_APPLICABLE | 0 |
| **Tổng** | **117** |

`IMPLEMENTED` (6) là phần đã đi hết chuỗi nhưng chỉ xác minh được trên máy thật:
hai API settings và bốn sự kiện ngắt âm thanh.

Năm entry `BLOCKED`:

- `wx.getSkylineInfoSync`, `wx.getSkylineInfo`, `wx.preloadSkylineView` —
  `PLATFORM_LIMITATION`: cần renderer Skyline, không có trong kiến trúc
  WebView-first.
- `wx.reportPerformance` — `EXTERNAL_SERVICE_REQUIRED`: cần backend giám sát hiệu
  năng của QChat để nhận số liệu.
- `UserCryptoManager.getLatestUserKey` — `EXTERNAL_SERVICE_REQUIRED`: cần dịch vụ
  khóa mã hóa người dùng của WeChat.

`UNSUPPORTED` (6) là các API chỉ có nghĩa với client WeChat: `wx.updateWeChatApp`,
`wx.getPluginUpdateManager` cùng ba sự kiện `PluginUpdateManager.*`, và
`wx.postMessageToReferrerPage`; chúng fail `API_UNSUPPORTED`, không fake success.

`DEFERRED` (3): `wx.postMessageToReferrerMiniProgram` (nhóm Mini Program khác),
`wx.preDownloadSubpackage` và `PreDownloadSubpackageTask.onProgressUpdate`.

`PARTIAL` (21) giữ đúng giới hạn thật: môi trường (`wx.env`), benchmark
(`wx.getDeviceBenchmarkInfo`), update (`wx.getUpdateManager` + bốn sự kiện), API
category (hai listener), lazy load (hai listener), debug/log (`setEnableDebug`,
`getLogManager` + bốn method), preload (`preloadAssets`, `preloadWebview`) và
crypto (`getUserCryptoManager`, `getRandomValues`).

## 4. File đã thay đổi

Runtime và contract:

- `packages/miniapp-contracts/src/apis.ts`
- `packages/miniapp-service-runtime/src/sdk.ts`
- `packages/miniapp-service-runtime/src/sdk-runtime.ts`
- `packages/miniapp-service-runtime/src/api-host.ts`
- `packages/miniapp-device-host/src/host.ts`

Host ứng dụng:

- `apps/mobile/lib/features/miniapps_host/miniapp_system_settings.dart` (mới)
- `apps/mobile/lib/features/miniapps_host/miniapp_service_host.dart`
- `apps/mobile/lib/features/miniapps_host/miniapp_launcher.dart`
- `apps/mobile/android/app/src/main/kotlin/com/nguyenphuquyet/chat/MainActivity.kt`
- `apps/mobile/ios/Runner/AppDelegate.swift`
- `apps/mobile/pubspec.yaml` và `apps/mobile/pubspec.lock` (`audio_session`)

Dữ liệu và tài liệu:

- `apps/mobile/assets/miniapp/service-host.js` (build lại)
- `docs/compatibility/wechat-inventory-overrides.json`
- `docs/compatibility/wechat-runtime-implementation-inventory.json`
- `docs/compatibility/WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md`
- `docs/compatibility/PROGRESS.md`
- `docs/compatibility/phases/PHASE-2-REPORT.md`
- `STATUS.md`, `docs/runtime/WECHAT-API-IMPLEMENTATION.md`,
  `docs/runtime/WECHAT-RUNTIME-CONFORMANCE-REPORT.md`

## 5. Test đã thêm và test đã chạy

Test hành vi của slice:

- `packages/miniapp-service-runtime/test/wx-sdk.test.ts` — settings callback/
  Promise/fail, `preloadWebview`, lazy-load listener (bỏ trùng, `off()` xoá hết),
  bốn listener ngắt âm thanh.
- `packages/miniapp-service-runtime/test/api-host.test.ts` — settings bridge
  thành công, adapter lỗi và thiếu cầu nối; `preloadWebview` trả success.
- `packages/miniapp-device-host/test/host.test.ts` — lệnh `audioInterruption`
  chạy `onLoad` listener thật và từ chối payload không phải boolean.
- `packages/miniapp-service-runtime/test/route-events.test.ts` và các test
  navigation/console/realtime-log/performance của phase vẫn chạy.

Đã chạy:

- `pnpm test:miniapp`: **747 pass, 0 fail**
  (contracts 76, compiler 152, service 188, view-runtime 123, view-web 75,
  device-host 70, harness 63).
- `pnpm typecheck`: pass.
- `flutter analyze --no-pub`: no issues.
- `flutter pub get`: thêm `audio_session` 0.2.4 là direct dependency.

## 6. Kết quả build

- `node scripts/sync-miniapp-webview-assets.mjs`: đồng bộ `qchat-view.js` và
  `qchat-components.js`.
- `pnpm build:miniapp-host`: ghi `apps/mobile/assets/miniapp/service-host.js`
  (**439019 bytes**).
- `pnpm check:miniapp`: pass (isolation, WebView assets, service-host asset,
  inventory `--check`, PROGRESS `--check`).

## 7. Regression phát hiện

- Không phát hiện regression mới. `audio_session` đã là transitive dependency của
  `just_audio`; thêm direct dependency chỉ đổi kiểu khai báo trong lockfile.
- Settings và audio chỉ thêm nhánh mới trong `_answerRequest`/`switch`; các API
  khác giữ nguyên hành vi và test cũ vẫn xanh.
- `wx.preloadWebview` trả success vì WebView đã tồn tại thật trước khi page code
  chạy; đây không phải success rỗng cho một thao tác chưa làm.

## 8. Blocker còn lại kèm điều kiện gỡ

- **Skyline info/preload (3 entry)** — `PLATFORM_LIMITATION`. Gỡ khi QChat có
  renderer Skyline.
- **`wx.reportPerformance` (1 entry)** — `EXTERNAL_SERVICE_REQUIRED`. Gỡ khi có
  endpoint giám sát hiệu năng của QChat.
- **`UserCryptoManager.getLatestUserKey` (1 entry)** —
  `EXTERNAL_SERVICE_REQUIRED`. Gỡ khi có dịch vụ user-encryption-key tương đương.
- **Settings và audio (6 entry `IMPLEMENTED`)** — cần chạy trên Android/iOS thật
  để chuyển `VERIFIED`; iOS vẫn sẽ trả `API_UNSUPPORTED` cho Bluetooth vì hệ
  điều hành không có URL công khai.
- Bằng chứng thiết bị thật cho PHASE 2 vẫn `HARDWARE_REQUIRED` ở PROGRESS phần D;
  đây là giới hạn môi trường, không phải entry `BLOCKED` của phase.

## 9. Việc cần làm trước phase tiếp theo

1. Xác minh P0-3: kiểm tra host đã có bridge native cho network/socket/file chưa
   trước khi bắt đầu PHASE 4; không wrap `fetch()` của WebView.
2. Không mở lại PHASE 2/3/5 trừ khi một `unblockCondition` tương ứng được đáp
   ứng hoặc có thiết bị thật để chuyển các entry `IMPLEMENTED` sang `VERIFIED`.
