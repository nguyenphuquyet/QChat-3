# WECHAT HOST CAPABILITY IMPLEMENTATION

Tài liệu này mô tả những gì **host** (QChat) thực sự cung cấp cho Mini Program,
đối chiếu với chuỗi bắt buộc:

`SDK Declaration → Compiler → Runtime Facade → Registry → Dispatcher → Adapter → Host Bridge → Actual Operation`

Một API chỉ đi hết chuỗi khi tầng cuối (host) thực hiện operation thật. Thiếu
khả năng host **không** phải blocker; nó là `MISSING` và phải được ghi ở đây.

Nguồn số liệu: `docs/compatibility/wechat-runtime-implementation-inventory.json`
(928 entry), `docs/compatibility/PROGRESS.md` phần A và D.

## 1. Các tầng host

| Tầng | Vị trí | Vai trò |
| --- | --- | --- |
| Flutter host | `apps/mobile/lib/features/miniapps_host/` | Vòng đời Mini App, storage file-backed, engine QuickJS/WebView, cổng `host.request` |
| Android WebView | `packages/qchat_miniapp_webview/` | Nạp bundle, origin, cầu view/page event, asset paths |
| QuickJS | `packages/qchat_miniapp_quickjs/` | Engine JS trên Android |
| Device host (JS) | `packages/miniapp-device-host/` | Ghép Service Runtime với View Runtime trong một bundle (`service-host.js`) |
| Test harness | `packages/miniapp-test-harness/` | Host giả lập cho behavioral test; không thay thế thiết bị |

`apps/mobile/assets/miniapp/service-host.js` là bản build của device host và
được kiểm tra bởi `scripts/build-miniapp-device-host.mjs` (chạy lại sau mọi sửa
`packages/miniapp-service-runtime/src/sdk.ts`).

## 2. Năng lực host đã có

| Nhóm | Operation thật | Bằng chứng |
| --- | --- | --- |
| Storage | File `storage.json` trong thư mục Mini App, ghi tuần tự, quota và lỗi `STORAGE_CORRUPT` | `miniapp_app_storage.dart`, `packages/miniapp-device-host/test` |
| Timer | Timer của engine, có `clearTimers` khi đóng trang; `wx.requestIdleCallback`/`wx.cancelIdleCallback` dùng timer 1 ms có theo dõi với deadline 50 ms | `packages/miniapp-device-host/src/timers.ts`, `packages/miniapp-service-runtime/src/sdk.ts` |
| Console | Engine tự cài `console.log`/`info`/`debug`/`warn`/`error`/`group`/`groupEnd`; mỗi dòng cắt 500 ký tự/8 tham số thành message `console` cho Dart host ghi log | `packages/miniapp-device-host/src/engine.ts`, `src/host.ts` |
| Realtime log | `wx.getRealtimeLogManager` giữ bộ đệm 5 KiB/200 dòng, `getCurrentState`, `in`, filter và `tag`; mỗi dòng thành message `realtimeLog` (level, message, tag, page, filterMsg) cho Dart host ghi qua `onLog`; không có backend realtime của WeChat | `packages/miniapp-service-runtime/src/sdk.ts`, `packages/miniapp-device-host/src/host.ts`, `apps/mobile/lib/features/miniapps_host/miniapp_service_host.dart` |
| UI cơ bản | Device host trả lời `wx.showToast`/`wx.hideToast`/`wx.showLoading`/`wx.hideLoading` và WebView vẽ overlay; `wx.showModal`/`wx.showActionSheet` chờ câu trả lời của WebView qua `__qchatViewCommand`; `wx.enableAlertBeforeUnload`/`wx.disableAlertBeforeUnload` giữ câu hỏi theo trang và mọi lần back (nav bar, cử chỉ, `wx.navigateBack`, navigator `navigateBack`) hỏi qua modal WebView trước khi rời trang; `wx.hideHomeButton` tắt nút home mà WebView vẽ trên trang không phải trang đầu; `wx.exitMiniProgram` chỉ nhận trong handler tap, đẩy `host.request` và Dart đóng màn hình Mini App trước khi trả success; `miniapp_service_host.dart` chỉ còn là fallback | `packages/miniapp-device-host/src/host.ts` (`overlayRequest`, `unloadAlertRequest`, `homeButtonRequest`, `exitRequest`, `answerViewCommand`, `requestBack`), `packages/miniapp-view-web/src/chrome.ts`, `apps/mobile/lib/features/miniapps_host/miniapp_service_host.dart` |
| View | Cây WXML render trong WebView thật; `page.setData`, `component.setData`, canvas/map/camera command | `packages/miniapp-view-web`, device host |
| Font | `wx.loadFontFace` kiểm tra tham số ở device host rồi đẩy `view.command` tag `font`; WebView nạp bằng `FontFace` + `document.fonts.add` và chỉ trả lời khi file đã nạp thật (`API_FAILED`/`API_UNSUPPORTED` khi không được); chỉ nhận scope `webview` | `packages/miniapp-device-host/src/host.ts` (`fontRequest`), `packages/miniapp-view-web/src/client.ts` (`runFontCommand`) |
| Exit state | Device host gọi `onSaveExitState` trên trang trên cùng trước `destroy` và đẩy `host.exitState`; Dart ghi `exit-state.json` riêng của app (atomic, quarantine file hỏng, trần đọc 2 MiB), khôi phục thành `this.exitState` khi lần mở kế tiếp vào đúng route rồi xoá state | `packages/miniapp-device-host/src/host.ts` (`saveExitState`), `apps/mobile/lib/features/miniapps_host/miniapp_exit_state.dart`, `miniapp_launcher.dart` |
| Navigation | Stack trang, tab rule, URL query, giới hạn stack; `onBeforeAppRoute` phát trước khi nạp module/đổi stack nên `wx.rewriteRoute` đổi đích thật, `onAppRoute`/`onAppRouteDone` và cặp page load/unload dùng chung `routeEventId` | `packages/miniapp-device-host/src/host.ts`, `packages/miniapp-service-runtime/src/navigation.ts` |
| Đóng gói | Đọc bundle đã xác minh, chặn path thoát package | `miniapp_package.dart`, `module-loader.ts` |
| System info | `getSystemInfo`, `getDeviceInfo`, `getAppBaseInfo`, `getWindowInfo`, `getSystemSetting`, `getAppAuthorizeSetting`, `getAccountInfoSync` | device host `syncApi` + test |
| Theme | `onThemeChange`, `qchat.setColorScheme` | service runtime + view runtime |

## 3. Năng lực host còn thiếu (MISSING, không BLOCKED)

Đây là các operation mà **QChat có thể tự viết**, nên không được gắn
`BLOCKED`. Inventory giữ `MISSING` cho tới khi có adapter thật và test hành vi.

| Nhóm | Trạng thái thực tế | Việc cần làm |
| --- | --- | --- |
| Network | `wx.request` đi hết runtime tới `host.request`; Dart host hiện trả `API_UNSUPPORTED`, chỉ `wx.showToast` cũ là nhánh còn lại | Viết adapter HTTP ở Dart host: allowlist domain, timeout, giới hạn body, header |
| Upload/Download | Task + progress có trong runtime; chưa có operation file ở Dart host | Adapter file + progress event |
| WebSocket | Lifecycle có trong runtime; chưa có socket thật ở Dart host | Adapter socket, đóng/mở, reconnect policy |
| Media picker / scan / location | Runtime gọi `wx.chooseImage`/`chooseMedia`/`scanCode`/`getLocation`; chưa có adapter Dart | Adapter permission + plugin hệ điều hành |
| InnerAudioContext | `wx.createInnerAudioContext` ném `API_UNSUPPORTED` | Viết audio context thật hoặc ghi rõ giới hạn trong tài liệu API |
| FileSystemManager | `wx.getFileSystemManager` ném `API_UNSUPPORTED` | Viết FS trong sandbox của Mini App |
| Bluetooth / BLE / Beacon / NFC / Wi-Fi | Không có adapter | Viết adapter và xử lý permission |
| Calendar / Contacts / Sensors / HCE | Không có adapter | Viết adapter và xử lý permission |
| Nav bar / tab bar do WXML vẽ | View Runtime có `wx-navigation-bar`, `wx-tab-bar`; render session chưa compose | PHASE 3: compose trong WebView, không dùng Flutter/Material |
| Page event (`onTabItemTap`) | Cần tab bar thật để phát tap | PHASE 3 cùng tab bar |
| Page event (`onPageScroll`, `onReachBottom`, `onResize`) | Đã phát từ view-web (scroll/resize), route qua device host/harness | Đã đóng ở PHASE 1 slice 3 |
| `moved` (Component) | Chưa có sự kiện di chuyển node | View Runtime phát khi node đổi chỗ |
| Custom tab bar (`getTabBar`) | Chưa có instance `custom-tab-bar` | PHASE 3 cùng tab bar |
| Plugin (`requirePlugin`) | Chưa có plugin registry | PHASE 8 |

## 4. Blocker thật (theo JSON)

Chỉ ba loại được phép: `HARDWARE_REQUIRED`, `EXTERNAL_SERVICE_REQUIRED`,
`PLATFORM_LIMITATION`. Danh sách đầy đủ do `scripts/build-progress.mjs` sinh ở
`PROGRESS.md` phần D. Tóm tắt:

- **PLATFORM_LIMITATION**: Skyline (`wx.router`, `worklet.*`, `ScrollViewContext.*`,
  `getSkylineInfo*`, `preloadSkylineView`, instance `animate`/`clearAnimation`).
  WebView-first không có route builder Skyline; không thêm runtime thứ hai.
- **EXTERNAL_SERVICE_REQUIRED**: cross–Mini Program (`navigateToMiniProgram`,
  `navigateBackMiniProgram`, `openEmbeddedMiniProgram`), account/privacy/
  subscription/card/invoice/identity/advertising, quảng cáo thật.

Không có entry nào bị chặn chỉ vì "host chưa có khả năng".

## 5. Quy tắc

- Host thiếu năng lực → `MISSING`, ghi vào mục 3 và mở việc, không `BLOCKED`.
- Host trả `API_UNSUPPORTED` là failure thật: `fail` callback và Promise rejection
  phải nhận được, không có success giả.
- Không dùng Material; nav bar và tab bar phải nằm trong WebView.
- Mọi thay đổi `sdk.ts` phải build lại `service-host.js` trước khi commit.
