# PROGRESS — WeChat runtime compatibility

Pinned base library: **v3.18.1** (ADR 005).
Source list: `wechat_miniprogram_runtime_functions_full.md` (928 entries).
Inventory: `docs/compatibility/wechat-runtime-implementation-inventory.json`.

Quy ước:

- **Phần A** do `node scripts/build-progress.mjs` sinh từ JSON inventory. Không sửa tay.
- **Phần B** là nhật ký slice, mới nhất ở trên. Mỗi slice một dòng.
- **Phần C** là quyết định đang chờ chủ dự án, kèm mặc định tạm thời. Công việc
  tiếp tục theo mặc định, không dừng chờ trả lời.
- **Phần D** là blocker còn lại. Chỉ ghi blocker thật, không dùng `UNSUPPORTED`
  thay cho blocker.
- Sau mỗi slice, trước khi commit: chạy `node scripts/build-wechat-inventory.mjs`
  rồi `node scripts/build-progress.mjs`, và thêm một dòng vào phần B.
  `PHASE-N-REPORT.md` chỉ viết khi đóng phase.

<!-- PROGRESS:BEGIN -->

## A. Tổng quan (tự sinh)

Phần này do `node scripts/build-progress.mjs` sinh từ
`docs/compatibility/wechat-runtime-implementation-inventory.json`.
Không sửa tay.

| Mục | Giá trị |
| --- | --- |
| Ngày sinh inventory | 2026-12-04 |
| Commit | `1d4a925` |
| Base library | v3.18.1 |
| Nguồn | `wechat_miniprogram_runtime_functions_full.md` (928 entry) |
| Tổng entry | 928 |

### Theo trạng thái

| Trạng thái | Số lượng |
| --- | ---: |
| VERIFIED | 198 |
| IMPLEMENTED | 167 |
| PARTIAL | 8 |
| MISSING | 437 |
| BLOCKED | 45 |
| UNSUPPORTED | 20 |
| VERSION_DEPENDENT | 0 |
| NOT_APPLICABLE | 2 |
| DEFERRED | 51 |
| **Tổng** | **928** |

### Theo phase của kế hoạch gốc

| planPhase | Section nguồn | Tổng | VERIFIED | IMPLEMENTED | PARTIAL | MISSING | BLOCKED | DEFERRED | UNSUPPORTED | Khác |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| PHASE 0 | 0. | 59 | 38 | 16 | 0 | 1 | 2 | 2 | 0 | 0 |
| PHASE 1 | 1. 6. 7. 8. 11. 12. | 523 | 84 | 118 | 6 | 306 | 3 | 3 | 2 | 1 |
| PHASE 2 | 2. | 49 | 7 | 4 | 0 | 15 | 4 | 15 | 4 | 0 |
| PHASE 3 | 3. | 98 | 11 | 29 | 2 | 20 | 36 | 0 | 0 | 0 |
| PHASE 4 | 4. | 71 | 4 | 0 | 0 | 67 | 0 | 0 | 0 | 0 |
| PHASE 5 | 5. | 14 | 0 | 0 | 0 | 0 | 0 | 14 | 0 | 0 |
| PHASE 6 | 9. 10. | 114 | 54 | 0 | 0 | 28 | 0 | 17 | 14 | 1 |

Phase được suy ra từ section nguồn. Kế hoạch gốc không có trong repo,
nên bảng ánh xạ ở trên là bản tái dựng từ thứ tự trong các PHASE report:
PHASE 0 = section 0; PHASE 1 = section 1, 6, 7, 8, 11, 12; PHASE 2 = section 2;
PHASE 3 = section 3; PHASE 4 = section 4; PHASE 5 = section 5; PHASE 6 = section 9, 10.
Entry không khớp section nào ghi `không rõ`.

### Theo section

| Section | planPhase | Tổng | VERIFIED | IMPLEMENTED | PARTIAL | MISSING | BLOCKED | DEFERRED | UNSUPPORTED | Khác |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0. Hàm toàn cục / framework | PHASE 0 | 59 | 38 | 16 | 0 | 1 | 2 | 2 | 0 | 0 |
| 1. Cơ bản | PHASE 1 | 117 | 56 | 49 | 0 | 7 | 3 | 1 | 0 | 1 |
| 2. Route | PHASE 2 | 49 | 7 | 4 | 0 | 15 | 4 | 15 | 4 | 0 |
| 3. Giao diện | PHASE 3 | 98 | 11 | 29 | 2 | 20 | 36 | 0 | 0 | 0 |
| 4. Mạng | PHASE 4 | 71 | 4 | 0 | 0 | 67 | 0 | 0 | 0 | 0 |
| 5. Thanh toán | PHASE 5 | 14 | 0 | 0 | 0 | 0 | 0 | 14 | 0 | 0 |
| 6. Storage & Analytics | PHASE 1 | 39 | 14 | 0 | 0 | 25 | 0 | 0 | 0 | 0 |
| 7. Canvas | PHASE 1 | 67 | 2 | 40 | 5 | 20 | 0 | 0 | 0 | 0 |
| 8. Media | PHASE 1 | 139 | 3 | 2 | 1 | 133 | 0 | 0 | 0 | 0 |
| 9. Vị trí & File | PHASE 6 | 67 | 50 | 0 | 0 | 16 | 0 | 0 | 0 | 1 |
| 10. Open API | PHASE 6 | 47 | 4 | 0 | 0 | 12 | 0 | 17 | 14 | 0 |
| 11. Thiết bị | PHASE 1 | 128 | 6 | 13 | 0 | 109 | 0 | 0 | 0 | 0 |
| 12. WXML & Third-party | PHASE 1 | 33 | 3 | 14 | 0 | 12 | 0 | 2 | 2 | 0 |

<!-- PROGRESS:END -->

## B. Nhật ký slice

Mới nhất ở trên. Cột "test đã chạy" ghi đúng thứ đã chạy; slice cũ không có dữ
liệu trong repo ghi `không rõ` thay vì suy đoán.

| Ngày | Commit | Slice | planPhase | Số dòng chuyển trạng thái | Test đã chạy | Limitation |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-04 | `1d4a925` | FileSystemManager saved-file và file-info | PHASE 6 | 11 (MISSING→VERIFIED 10, MISSING→NOT_APPLICABLE 1) | `pnpm typecheck`; `pnpm check:miniapp`; service-runtime 169; contracts 72; device-host 42; view-web 51; test-harness 61; Dart targeted 60; `flutter analyze` | Saved files chỉ nằm trong `/saved` của sandbox; `wx.saveFileToDisk` là PC-only nên `NOT_APPLICABLE` |
| 2026-12-04 | `25e891f` | Keyboard height và selection | PHASE 1 | 4 (MISSING→IMPLEMENTED 4) | không rõ | Bàn phím vật lý là device-only nên giữ `IMPLEMENTED`, không `VERIFIED` |
| 2026-12-04 | `902289b` | FileSystemManager descriptor APIs | PHASE 6 | 12 (MISSING→VERIFIED 12) | không rõ | Descriptor dạng chuỗi `fdN`; không có POSIX unlink-after-open |
| 2026-12-04 | `7dd5899` | EntryList và PerformanceObserver | PHASE 1 | 5 (MISSING→VERIFIED 5) | không rõ | không rõ |
| 2026-12-04 | `206c2d0` | FileSystemManager sandbox tree | PHASE 6 | 26 (MISSING→VERIFIED 26) | không rõ | Store JSON 64 MiB; không có quota theo app ngoài giới hạn đó |
| 2026-12-04 | `cd42146` | IntersectionObserver viewport và node measurement | PHASE 1 | 4 (MISSING→IMPLEMENTED 4) | không rõ | Đo trong WebView; device-only nên giữ `IMPLEMENTED` |
| 2026-12-04 | `70254f9` | Phân loại Skyline, plugin và WeChat-social | PHASE 0, 1, 2, 3 | 33 (MISSING→BLOCKED 31, MISSING→DEFERRED 2) | không rõ | Skyline/plugin `BLOCKED`; social `DEFERRED` |
| 2026-12-04 | `52f34c7` | Navigation EventChannel on/once/off/emit | PHASE 0, 2 | 5 (IMPLEMENTED→VERIFIED 1, MISSING→IMPLEMENTED 4) | không rõ | `emit` đến page đang mở; không có kênh xuyên process |
| 2026-12-04 | `6a70770` | `wx.getSystemSetting` từ device switches | PHASE 1 | 1 (VERIFIED→IMPLEMENTED 1) | không rõ | Device-only |
| 2026-12-04 | `b47dbfe` | `wx.getAppAuthorizeSetting` từ platform permissions | PHASE 1 | 1 (VERIFIED→IMPLEMENTED 1) | không rõ | Device-only |
| 2026-12-04 | `50d7619` | Log managers write/tag/filter | PHASE 1 | 17 (MISSING→IMPLEMENTED 16, MISSING→NOT_APPLICABLE 1) | không rõ | Một dòng nguồn trùng tên nên `NOT_APPLICABLE` |
| 2026-12-04 | `c5f8258` | Legacy CanvasContext drawing | PHASE 1 | 37 (MISSING→IMPLEMENTED 37) | không rõ | Vẽ qua WebView canvas; pixel device-only |
| 2026-12-03 | `ed3c14f` | Animation step set | PHASE 3 | 19 (MISSING→IMPLEMENTED 19) | không rõ | Animation chạy trong WebView; device-only |
| 2026-12-03 | `abc4560` | `wx.onNetworkStatusChange` live | PHASE 1 | 2 (MISSING→IMPLEMENTED 2) | không rõ | Device-only |
| 2026-12-03 | `0639360` | Screen controls | PHASE 1 | 3 (MISSING→IMPLEMENTED 3) | không rõ | Device-only |
| 2026-12-03 | `22315ce` | `wx.getNetworkType` từ platform | PHASE 1 | 0 (inventory không đổi) | không rõ | Device-only |
| 2026-12-03 | `90d6111` | `wx.getBatteryInfo(Sync)` | PHASE 1 | 0 (inventory không đổi) | không rõ | Device-only |
| 2026-12-03 | `c2ec95a` | `wx.getWindowInfo` từ viewport | PHASE 1 | 0 (inventory không đổi) | không rõ | Device-only |
| 2026-12-03 | `399e791` | `makePhoneCall` và `sendSms` | PHASE 1 | 2 (MISSING→IMPLEMENTED 2) | không rõ | Mở OS composer; không có kết quả gửi |
| 2026-12-03 | `ca0b604` | Phân loại WeChat-exclusive | PHASE 1, 2, 6 | 55 (IMPLEMENTED→DEFERRED 1, MISSING→UNSUPPORTED 20, MISSING→DEFERRED 34) | không rõ | Chính sách, không phải fake success |
| 2026-12-03 | `7e406bd` | `wx.restartMiniProgram` | PHASE 2 | 1 (MISSING→VERIFIED 1) | không rõ | không rõ |
| 2026-12-03 | `5a955dc` | `wx.exitMiniProgram` | PHASE 2 | 1 (MISSING→VERIFIED 1) | không rõ | không rõ |
| 2026-12-03 | `da6c399` | App/Bluetooth settings openers | PHASE 1 | 2 (MISSING→VERIFIED 2) | không rõ | Bluetooth settings Android-only; iOS `API_UNSUPPORTED` |
| 2026-12-03 | `115c5c7` | Batch storage APIs | PHASE 1 | 4 (MISSING→VERIFIED 4) | không rõ | Dùng shape `kvList`/`keyList` của WeChat |
| 2026-12-03 | `37e4b23` | `wx.getRendererUserAgent` | PHASE 1 | 0 (inventory không đổi) | không rõ | Device-only |
| 2026-12-03 | `f6799bb` | Từ chối navigation-bar/tab-bar honestly | PHASE 3 | 15 (PARTIAL→IMPLEMENTED 1, MISSING→BLOCKED 12, VERIFIED→BLOCKED 2) | không rõ | Host vẽ full screen, không có nav/tab bar |
| 2026-12-03 | `72af1ae` | Baseline PHASE 0→1: basic APIs, route observers, device surfaces | PHASE 0, 1, 2, 3, 4, 5, 6 | 928 (baseline: VERIFIED 140, IMPLEMENTED 75, PARTIAL 9, MISSING 690, DEFERRED 14) | không rõ | Baseline là textual evidence, chưa phải behaviour |

## C. Quyết định đang chờ chủ dự án

Mặc định dưới đây đang được áp dụng ngay. Khi chủ dự án trả lời khác, sửa
override, chạy lại inventory/progress và ghi một dòng vào phần B.

### C.1 `wx.router`

- **Câu hỏi:** `wx.router` là `BLOCKED` hay là ứng viên triển khai?
- **Lựa chọn:** (a) `BLOCKED` vì QChat không có router native cùng contract;
  (b) mở một router QChat và map sang engine hiện có.
- **Mặc định:** `BLOCKED` (`HOST_CAPABILITY_MISSING`). Không thêm router thứ hai
  trái kiến trúc WebView-first. Chỉ mở lại khi có yêu cầu sản phẩm cụ thể và
  một API host ổn định.

### C.2 `navigateToMiniProgram` / `navigateBackMiniProgram` / `openEmbeddedMiniProgram`

- **Câu hỏi:** `DEFERRED` hay `UNSUPPORTED`?
- **Lựa chọn:** (a) `DEFERRED` chờ liên thông Mini App; (b) `UNSUPPORTED` vì
  cần dịch vụ ngoài và danh tính Mini App khác.
- **Mặc định:** `UNSUPPORTED` với blocker `EXTERNAL_SERVICE_REQUIRED`. Không giả
  lập mở app khác khi QChat chưa có registry liên thông.

### C.3 Các API share còn lại

- **Câu hỏi:** `UNSUPPORTED` hay `DEFERRED`?
- **Lựa chọn:** (a) giữ nguyên phân loại hiện tại; (b) chuyển hết sang
  `UNSUPPORTED`; (c) chuyển hết sang `DEFERRED`.
- **Mặc định:** giữ nguyên hiện tại. `shareTimeline` và favorites là
  `BLOCKED`/`DEFERRED` vì phụ thuộc timeline/favorites của WeChat; share sheet
  OS-backed vẫn là `IMPLEMENTED`/`VERIFIED` theo nền tảng.

### C.4 Nhóm `UNSUPPORTED` có giữ vĩnh viễn không?

- **Câu hỏi:** các API tài khoản/privacy/subscription/card/invoice/identity/ads
  có bao giờ được mở lại?
- **Lựa chọn:** (a) vĩnh viễn `UNSUPPORTED`; (b) mở lại khi có dịch vụ QChat
  tương ứng.
- **Mặc định:** giữ `UNSUPPORTED` cho đến khi có dịch vụ thay thế được ghi
  trong phần D. Không đổi thành `DEFERRED` nếu chưa có roadmap.

### C.5 Cách đánh số phase

- **Câu hỏi:** giữ cách đánh số hiện tại hay quay về kế hoạch gốc?
- **Lựa chọn:** (a) giữ PHASE 0–2 đã có và tiếp tục PHASE 3; (b) đánh số lại
  toàn bộ theo kế hoạch gốc.
- **Mặc định:** giữ cách đánh số hiện tại. Kế hoạch gốc không có trong repo nên
  `planPhase` là bản tái dựng từ section nguồn; đổi số sẽ làm gãy lịch sử commit
  và báo cáo.

### C.6 `wx-compat-test/` và file đánh giá Markdown đang untracked

- **Câu hỏi:** có đưa vào repo không?
- **Mặc định:** **không đụng**. Không thêm, không sửa, không xoá, không commit.

## D. Blocker còn lại

| API / nhóm | Trạng thái | Điều kiện gỡ |
| --- | --- | --- |
| Bluetooth, NFC, Wi-Fi, sensors, HCE, camera/mic | `BLOCKED` / `HARDWARE_REQUIRED` | Có thiết bị thật và quyền hệ điều hành; chạy checklist trên máy |
| Native Kotlin/Swift compile | `IMPLEMENTED` (không `VERIFIED`) | CI macOS/Android build xanh; không thay thế bằng Node test |
| `requirePlugin`, `PluginUpdateManager.*` | `BLOCKED` / `RUNTIME_MISSING` | Có plugin host và registry plugin trong QChat |
| `wx.request`, transfer, socket trên device | `BLOCKED` / `HOST_CAPABILITY_MISSING` | Có domain allowlist khai báo và transport host thật |
| `wx.chooseImage` / `wx.chooseMedia` trên device | `BLOCKED` | Có device path từ picker native |
| `wx.getUpdateManager`, `UpdateManager.*` | `BLOCKED` / `RUNTIME_MISSING` | Có update manager thật; stub hiện tại không đủ |
| Zip family (`unzip`, `readZipEntry`, `readCompressedFile(Sync)`) | `MISSING` | Có DEFLATE decompressor trong engine |
| `wx.openDocument` | `MISSING` | Có native viewer Android `ACTION_VIEW` / iOS `UIDocumentInteractionController` |
| Navigation bar / tab bar / pull-down | `BLOCKED` / `PLATFORM_LIMITATION` | QChat đổi kiến trúc full-screen hoặc có surface tương ứng |
| `wx.router` | `BLOCKED` / `HOST_CAPABILITY_MISSING` | Quyết định C.1 được chủ dự án đổi |
| Mini Program liên thông | `UNSUPPORTED` / `EXTERNAL_SERVICE_REQUIRED` | Quyết định C.2 được đổi và có registry liên thông |
