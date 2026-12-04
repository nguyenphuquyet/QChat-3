# WECHAT RUNTIME CONFORMANCE REPORT

Báo cáo này ghi lại **mức tương thích đã được chứng minh bằng test**, không phải
mục tiêu hay ước lượng. Nguồn số liệu:

- `docs/compatibility/wechat-runtime-implementation-inventory.json` (928 entry)
- `docs/compatibility/PROGRESS.md` phần A (sinh tự động)
- Log test của `pnpm test:miniapp` (2026-12-04, tất cả pass)

Trạng thái `VERIFIED` nghĩa là có behavioral test chứng minh hành vi qua chuỗi
runtime. `IMPLEMENTED` dành cho phần chỉ kiểm chứng được trên thiết bị thật.
Thiếu khả năng host là `MISSING`, không phải blocker.

## 1. Kết quả test

| Suite | Số test | Kết quả |
| --- | --- | --- |
| `@qchat/miniapp-contracts` | 73 | pass |
| `@qchat/miniapp-compiler` | 152 | pass |
| `@qchat/miniapp-service-runtime` | 143 | pass |
| `@qchat/miniapp-view-runtime` | 113 | pass |
| `@qchat/miniapp-view-web` | 53 | pass |
| `@qchat/miniapp-device-host` | 33 | pass |
| `@qchat/miniapp-test-harness` | 61 | pass |
| **Tổng** | **628** | **fail 0** |

Test hành vi mới trong lượt này:

- `require.async` nạp module ở lượt timer kế tiếp, callback nhận exports, đường
  dẫn thoát package bị từ chối đồng bộ.
- `groupSetData` trên Page gộp nhiều `setData` thành một `page.setData`, callback
  chạy sau khi flush, dữ liệu cuối đúng.
- `groupSetData` trên Component phát đúng một `component.setData`.
- Page view lifecycles: scroll/resize trong DOM gửi `onPageScroll`/`onResize`;
  offset trùng bị bỏ, `onReachBottom` chỉ bắn khi vượt ngưỡng 50 px và re-arm khi
  scroll lên; destroy gỡ cả listener scroll lẫn resize.
- `sdk.pageLifecycle` chỉ nhận bốn lifecycle của view, từ chối `onLoad` và
  `onTabItemTap` khi handler chưa tồn tại.
- Nhóm tab bar (`wx.removeTabBarBadge` và các API cùng nhóm) là regression case:
  API phải vắng mặt hoặc chạm host, không được là stub "thành công" rỗng.
- Navigation bar PHASE 3: `view.chrome` mang snapshot từ app `window` + page
  config; WebView vẽ bar, nút back chỉ hiện khi stack sâu hơn 1 và đi qua đúng
  `__qchatNavigator`; `<page-meta>` thắng config cục bộ cho tới khi host echo
  snapshot mới; `wx.setNavigationBarTitle`, `show|hideNavigationBarLoading` và
  `setNavigationBarColor` là writer mới nhất; `navigationStyle: "custom"` trả
  `navigation: null` và bỏ padding đầu trang.

## 2. Tương thích theo section

Số liệu lấy từ inventory JSON tại thời điểm viết.

| Section | Tổng | VERIFIED | PARTIAL | MISSING | BLOCKED | UNSUPPORTED | DEFERRED | NOT_APPLICABLE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0. Hàm toàn cục / framework | 59 | 46 | 1 | 7 | 2 | 0 | 2 | 1 |
| 1. Cơ bản | 117 | 25 | 18 | 70 | 3 | 0 | 1 | 0 |
| 2. Route | 49 | 9 | 0 | 18 | 4 | 3 | 15 | 0 |
| 3. Giao diện | 98 | 35 | 0 | 41 | 22 | 0 | 0 | 0 |
| 4. Mạng | 71 | 14 | 0 | 57 | 0 | 0 | 0 | 0 |
| 5. Thanh toán | 14 | 0 | 0 | 0 | 0 | 0 | 14 | 0 |
| 6. Storage & Analytics | 39 | 10 | 0 | 29 | 0 | 0 | 0 | 0 |
| 7. Canvas | 67 | 43 | 0 | 24 | 0 | 0 | 0 | 0 |
| 8. Media | 139 | 14 | 0 | 125 | 0 | 0 | 0 | 0 |
| 9. Vị trí & File | 67 | 1 | 0 | 66 | 0 | 0 | 0 | 0 |
| 10. Open API | 47 | 4 | 0 | 5 | 0 | 20 | 17 | 1 |
| 11. Thiết bị | 128 | 6 | 0 | 122 | 0 | 0 | 0 | 0 |
| 12. WXML & Third-party | 33 | 15 | 1 | 12 | 0 | 2 | 2 | 1 |
| **Tổng** | **928** | **222** | **20** | **576** | **31** | **25** | **51** | **3** |

## 3. Điểm tương thích đã chứng minh

- **Framework**: `App`, `Page`, `Component`, `Behavior`, `getApp`,
  `getCurrentPages`, `require`, `require.async`, timers,
  `requestAnimationFrame`, toàn bộ lifecycle App/Page/Component đang có,
  `setData`, `groupSetData`, selector/observer, `getPageId`, `hasBehavior`,
  `selectOwnerComponent`, component `error`.
- **Page view lifecycle**: `onPageScroll`, `onReachBottom`, `onResize` chạy hết
  chuỗi WebView → host → SDK với argument phẳng, có test cho dedupe, ngưỡng đáy
  và teardown listener.
- **Route**: `navigateTo`/`redirectTo`/`switchTab`/`reLaunch`/`navigateBack` qua
  NavigationController, query, tab rule, stack limit, lifecycle, `EventChannel`.
- **Storage**: sync + async, remove, clear, info, quota, lỗi corrupt.
- **Network/Transfer**: request/upload/download/socket ở tầng runtime và task
  progress; WebSocket lifecycle.
- **UI**: toast/modal/loading/action sheet/nav bar color/tab bar style là host
  event có kết quả. Navigation bar được WebView vẽ từ `view.chrome` (title,
  loading, màu nền/chữ, nút back theo `pageDepth`); QChat không thêm native bar.
- **System**: system/device/app/window info, setting, authorize setting,
  account info, launch/enter options, `canIUse`, base64.
- **WXML/Canvas**: selector query, intersection observer, canvas legacy + node,
  `toDataURL`, map/camera command.
- **Media**: `chooseImage`, `chooseMedia`, `scanCode`, `getLocation` ở tầng
  adapter (thiết bị thật vẫn chưa xác minh).

## 4. Sai lệch đã biết (không tô hồng)

| Sai lệch | Ảnh hưởng | Trạng thái |
| --- | --- | --- |
| Nav bar đã được WebView vẽ, tab bar chưa được compose quanh cây trang | `wx-navigation-bar` dùng `view.chrome`; `wx-tab-bar` có element nhưng render session chưa dùng | Tab bar PHASE 3, `MISSING` cho API điều khiển |
| `onTabItemTap` chưa được phát | Handler có nhưng view chưa gửi vì tab bar chưa tồn tại | `MISSING` PHASE 1/3 |
| `wx.request` trả Promise; `RequestTask` chỉ có một phần | `onHeadersReceived`, `onChunkReceived`, `off*` chưa có | `MISSING` PHASE 4 |
| Download/Upload task thiếu `onHeadersReceived`, `off*` | Ứng dụng dựa vào header/progress nâng cao không chạy | `MISSING` PHASE 4 |
| `createInnerAudioContext`, `getFileSystemManager` ném `API_UNSUPPORTED` | Âm thanh và FS chưa dùng được | `MISSING` |
| Dart host chỉ trả lời `wx.showToast` | Network/media/location thật trên thiết bị chưa chạy | MISSING host capability |
| `createMediaQueryObserver` luôn `matches: false` trên engine không có `window` | UI responsive theo media query không đổi | `PARTIAL` |
| `requestAnimationFrame` là timer 16 ms | Không đồng bộ theo vsync | Đã ghi trong PROGRESS B |
| Skyline (`wx.router`, `worklet`, ...) | Không có renderer Skyline | `BLOCKED` `PLATFORM_LIMITATION` |

## 5. Regression

- `wx.removeTabBarBadge` và nhóm tab bar: test khẳng định API vắng mặt hoặc chạm
  host; một stub no-op sẽ làm test fail.
- Không có test nào bị xóa hay hạ tiêu chuẩn để CI xanh.
- `pnpm check:miniapp` fail nếu PROGRESS A/D lệch inventory JSON.

## 6. Kết luận

Runtime đã chứng minh 222/928 entry ở mức hành vi. Phần lớn còn lại là
`MISSING` (576), tập trung ở Media, Thiết bị, Vị trí & File và Mạng — những
nhóm cần adapter host thật. Báo cáo này không tuyên bố hoàn thành Phase 1–9;
các phase chỉ đóng khi không còn `MISSING` trong phạm vi của chúng.
