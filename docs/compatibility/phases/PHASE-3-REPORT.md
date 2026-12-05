# PHASE 3 REPORT — ROUTE, NAVIGATION, UI VÀ TABBAR

Trạng thái: **đóng**.

Số liệu lấy từ `docs/compatibility/wechat-runtime-implementation-inventory.json`
sau khi chạy `pnpm docs:compat` (nền commit `cef48e5`, slice đóng phase là
`wx.restartMiniProgram`).

## 1. Phạm vi đã xử lý

- **Route**: `navigateTo`, `redirectTo`, `switchTab`, `reLaunch`,
  `navigateBack`, query, page stack, lifecycle khi chuyển trang, EventChannel,
  `wx.rewriteRoute` và bảy cặp route event.
- **UI trong WebView**: navigation bar (title, back, home, loading, màu),
  background trang, tab bar cấp app (item, icon, badge, red dot, ẩn/hiện, vị trí
  top/bottom), pull-down refresh, toast/loading/modal/action sheet.
- **Khác**: `wx.createAnimation` (2D/3D, offset), font do WebView nạp,
  `wx.enableAlertBeforeUnload`, `wx.exitMiniProgram`, `onSaveExitState`,
  window/system information phục vụ layout, và các API share/route chỉ có nghĩa
  trong client WeChat.
- Không tạo navigation stack thứ hai và không vẽ nav bar/tab bar bằng Flutter;
  mọi thứ nằm trong DOM của WebView.

Slice đóng phase:

- `wx.restartMiniProgram` (MP-0191) được phân loại **`BLOCKED`
  `PLATFORM_LIMITATION`**, không thêm handler giả.
- Lý do: API này khởi động lại cả service context và WebView của Mini App.
  Host hiện tại chạy đúng một phiên (`MiniAppServiceHost.start` chỉ chạy một
  lần, `dispose` đóng engine, `MiniAppHostScreen` giữ một
  `MiniAppWebViewController` cho vòng đời màn hình). Không có đường dispose rồi
  dựng lại phiên với bundle/config/route mới, nên `reLaunch` hay gọi lại `open`
  sẽ chỉ là fake restart.
- Điều kiện gỡ: host bổ sung đường rebuild phiên (dispose service engine +
  WebView, tạo `MiniAppServiceHost` mới, mở lại route đích), sau đó nối
  `wx.restartMiniProgram` qua bridge và kiểm thử hành vi.

## 2. API inventory thuộc phase

Theo `planPhase = "PHASE 3"`: **147 entry**.

| Nhóm | Entry |
| --- | --- |
| 2 / Route | 10 |
| 2 / Custom route | 4 |
| 2 / Nhảy sang ứng dụng khác | 14 |
| 2 / Chat tool | 10 |
| 2 / Chia sẻ | 11 |
| 3 / Tương tác | 8 |
| 3 / Navigation bar | 5 |
| 3 / Nền | 2 |
| 3 / TabBar | 8 |
| 3 / Font / Refresh / Scroll | 11 |
| 3 / Animation | 31 |
| 3 / Khác | 9 |
| 3 / Cửa sổ | 8 |
| 3 / Worklet | 16 |
| **Tổng** | **147** |

## 3. Số lượng theo trạng thái

| Trạng thái | Số lượng |
| --- | --- |
| VERIFIED | 71 |
| IMPLEMENTED | 0 |
| PARTIAL | 0 |
| MISSING | 0 |
| BLOCKED | 38 |
| UNSUPPORTED | 13 |
| VERSION_DEPENDENT | 0 |
| DEFERRED | 25 |
| NOT_APPLICABLE | 0 |
| **Tổng** | **147** |

Cả 38 entry `BLOCKED` đều có `blockerReason = PLATFORM_LIMITATION` và
`unblockCondition`:

- Worklet/Skyline, `ScrollViewContext` và custom route builder: **26 entry**
  (16 worklet + 6 `ScrollViewContext` + 4 `wx.router`/route builder) — cần
  renderer Skyline, không nằm trong kiến trúc WebView-first.
- Cửa sổ/PiP PC và sự kiện capsule đổi vị trí: **10 entry** — cần cửa sổ đa
  nhiệm/PiP và capsule do client WeChat sở hữu.
- `wx.loadBuiltInFontFace`: **1 entry** — cần bộ font dựng sẵn do WeChat cấp.
- `wx.restartMiniProgram`: **1 entry** — cần host rebuild phiên Mini App.

`UNSUPPORTED` (13) là các API share/capsule/chat chỉ có nghĩa trong client
WeChat; `DEFERRED` (25) là nhóm WeChat-exclusive đã có lộ trình ở MASTER-PLAN
mục 6/9.

## 4. File đã thay đổi

Runtime, view và host:

- `packages/miniapp-contracts/src/apis.ts`
- `packages/miniapp-contracts/src/lifecycle.ts`
- `packages/miniapp-contracts/src/renderer.ts`
- `packages/miniapp-service-runtime/src/sdk.ts`
- `packages/miniapp-service-runtime/src/sdk-runtime.ts`
- `packages/miniapp-service-runtime/src/api-host.ts`
- `packages/miniapp-service-runtime/src/navigation.ts`
- `packages/miniapp-device-host/src/host.ts`
- `packages/miniapp-view-runtime/src/components.ts`
- `packages/miniapp-view-web/src/chrome.ts`
- `packages/miniapp-view-web/src/client.ts`
- `packages/miniapp-test-harness/src/host.ts`
- `apps/mobile/lib/features/miniapps_host/miniapp_service_host.dart`
- `apps/mobile/lib/features/miniapps_host/miniapp_host_screen.dart`

Dữ liệu và tài liệu:

- `docs/compatibility/wechat-inventory-overrides.json`
- `docs/compatibility/wechat-runtime-implementation-inventory.json`
- `docs/compatibility/WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md`
- `docs/compatibility/PROGRESS.md`
- `docs/compatibility/phases/PHASE-3-REPORT.md`
- `apps/mobile/assets/miniapp/service-host.js` (build lại)

## 5. Test đã thêm và test đã chạy

Test hành vi của phase:

- `packages/miniapp-service-runtime/test/wx-sdk.test.ts` — navigation primitive,
  theme, tab bar API, modal/toast options, exit request.
- `packages/miniapp-service-runtime/test/route-events.test.ts` — bảy cặp route
  event, `wx.rewriteRoute`, `preserveQuery`, unload pair.
- `packages/miniapp-service-runtime/test/api-host.test.ts` — bar/background/
  action-sheet host events, permission, modal close.
- `packages/miniapp-view-web/test/client.test.ts` — nav bar, tab bar, home,
  toast/loading/modal/action sheet, pull-down, background, font, scroll thật
  trong DOM.
- `packages/miniapp-view-runtime/test/components.test.ts` — animation,
  navigation-bar, page-meta, navigator.
- `packages/miniapp-device-host/test/host.test.ts` — chrome snapshot, tab tap,
  `wx.removeTabBarBadge` regression, alert-before-unload, `wx.exitMiniProgram`,
  `onSaveExitState`.
- `packages/miniapp-test-harness/test/navigation.test.ts` — navigator và tab tap
  qua harness.
- `apps/mobile/test/miniapp_service_host_test.dart` — host bridge close,
  exit-state, realtime log.

Đã chạy:

- `pnpm test:miniapp`: **740 pass, 0 fail**
  (contracts 76, compiler 152, service 182, view-runtime 123, view-web 75,
  device-host 69, harness 63).
- `pnpm typecheck`: pass.

## 6. Kết quả build

- `node scripts/sync-miniapp-webview-assets.mjs`: đồng bộ `qchat-view.js` và
  `qchat-components.js`.
- `pnpm build:miniapp-host`: ghi `apps/mobile/assets/miniapp/service-host.js`
  (**431923 bytes**).
- `pnpm check:miniapp`: pass (isolation, WebView assets, service-host asset,
  inventory `--check`, PROGRESS `--check`).

## 7. Regression phát hiện

- `wx.removeTabBarBadge` được giữ làm regression case; các API tab bar còn lại
  được kiểm tra cùng kiểu lỗi (không silent stub).
- Không phát hiện regression mới trong slice đóng phase; `wx.restartMiniProgram`
  chỉ đổi phân loại, không thêm handler và không đụng route engine.
- Các test nav bar/tab bar/overlay vẫn chạy trên DOM thật, không chỉ kiểm tra
  `typeof` hay sự tồn tại của API.

## 8. Blocker còn lại kèm điều kiện gỡ

- **Skyline/worklet/`ScrollViewContext`/custom route (26 entry)** —
  `PLATFORM_LIMITATION`.
  Gỡ khi QChat có renderer Skyline và worklet; WebView-first không có đường
  tương đương.
- **Cửa sổ/PiP PC và capsule đổi vị trí (10 entry)** —
  `PLATFORM_LIMITATION`. Gỡ khi host có cửa sổ đa nhiệm/PiP và capsule do chính
  QChat đo được.
- **`wx.loadBuiltInFontFace` (1 entry)** — `PLATFORM_LIMITATION`.
  Gỡ khi có bộ font dựng sẵn do WeChat cấp hoặc bộ font tương đương do QChat
  cấp.
- **`wx.restartMiniProgram` (1 entry)** — `PLATFORM_LIMITATION`.
  Gỡ khi host có đường dispose và dựng lại phiên Mini App như mục 1.
- Bằng chứng thiết bị thật (cảm ứng, safe area, capsule, pixel) vẫn
  `HARDWARE_REQUIRED` ở PROGRESS phần D; đây là giới hạn môi trường, không phải
  entry `BLOCKED` của phase.

## 9. Việc cần làm trước phase tiếp theo

1. Kiểm tra bridge native của host cho P2-25 (`wx.openSystemBluetoothSetting`,
   `wx.openAppAuthorizeSetting`) và P2-26 (audio interruption).
2. Làm 12 entry `MISSING` còn lại của PHASE 2, ưu tiên các API TS độc lập:
   `onLazyLoadError`/`offLazyLoadError`, `reportPerformance`,
   `preloadWebview`, `preDownloadSubpackage`/`onProgressUpdate`.
3. Trước khi chạm PHASE 4, xác minh P0-3: host đã có bridge native cho
   network/socket/file chưa; không wrap `fetch()` của WebView.
4. Không mở lại PHASE 3 trừ khi một trong các `unblockCondition` ở mục 8 được
   đáp ứng.
