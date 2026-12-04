# PHASE 0 REPORT — AUDIT, INVENTORY VÀ BASELINE

Trạng thái: **đóng** (theo `MASTER-PLAN.md`, PHASE 0 đã xong; báo cáo này ghi
lại bằng chứng, không thêm việc mới).

Số liệu lấy từ `docs/compatibility/wechat-runtime-implementation-inventory.json`
và `docs/compatibility/PROGRESS.md` phần A.

## 1. Phạm vi đã xử lý

- Kiểm kê **928 entry** từ nguồn
  `docs/compatibility/sources/wechat_miniprogram_runtime_functions_full.md`:
  - 870 bullet API/hàm trong 12 section,
  - 15 global/framework,
  - 7 lifecycle App,
  - 14 lifecycle Page,
  - 6 lifecycle Component,
  - 16 instance method.
- Gán `planPhase` cho từng entry bằng `PLAN-PHASE-MAP.json` (section → phase),
  không dùng tên phase tạm thời.
- Phân loại mặc định theo mục 9 của kế hoạch: Skyline `BLOCKED`
  `PLATFORM_LIMITATION`, cross–Mini Program `UNSUPPORTED`
  `EXTERNAL_SERVICE_REQUIRED`, nhóm account/privacy/subscription/card/invoice/
  identity/advertising `UNSUPPORTED`, share WeChat-exclusive `DEFERRED`,
  payment `DEFERRED`.
- Ghi entry nguồn trùng tên là `NOT_APPLICABLE` (bản ghi đầu giữ trạng thái).
- Tạo tooling sinh và kiểm tra tài liệu:
  - `scripts/build-wechat-inventory.mjs` (parse, validate 928, sinh inventory +
    MATRIX, hỗ trợ `--check`),
  - `scripts/build-progress.mjs` (sinh PROGRESS A/D, giữ B/C, hỗ trợ `--check`).
- Thêm `docs:compat` và mở rộng `check:miniapp` để fail khi PROGRESS lệch JSON.

## 2. API inventory thuộc phase

PHASE 0 không sở hữu entry runtime nào: `planPhase` của inventory bắt đầu từ
PHASE 1 (section 0). Inventory baseline phủ toàn bộ 928 entry để các phase sau
theo dõi.

## 3. Số lượng theo trạng thái

Tại thời điểm đóng PHASE 0 (baseline, trước các slice PHASE 1):

| Trạng thái | Số lượng |
| --- | --- |
| VERIFIED | 214 |
| IMPLEMENTED | 0 |
| PARTIAL | 20 |
| MISSING | 584 |
| BLOCKED | 31 |
| UNSUPPORTED | 25 |
| VERSION_DEPENDENT | 0 |
| DEFERRED | 51 |
| NOT_APPLICABLE | 3 |
| **Tổng** | **928** |

Sau các slice PHASE 1 đã có 219 VERIFIED / 579 MISSING; con số hiện hành luôn
nằm trong PROGRESS phần A.

## 4. File đã thay đổi

- `docs/compatibility/MASTER-PLAN.md`
- `docs/compatibility/PLAN-PHASE-MAP.json`
- `docs/compatibility/PROGRESS.md`
- `docs/compatibility/wechat-runtime-implementation-inventory.json`
- `docs/compatibility/WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md`
- `docs/compatibility/wechat-inventory-overrides.json`
- `docs/compatibility/sources/wechat_miniprogram_runtime_functions_full.md`
- `scripts/build-wechat-inventory.mjs`
- `scripts/build-progress.mjs`
- `package.json` (`docs:compat`, `check:miniapp`)

## 5. Test đã thêm và test đã chạy

- Chưa có behavioral test mới ở PHASE 0 (phase này chỉ kiểm kê và phân loại).
- Script tự kiểm tra:
  - `node scripts/build-wechat-inventory.mjs --check` — xác nhận 928 entry và
    JSON khớp nguồn,
  - `node scripts/build-progress.mjs --check` — xác nhận PROGRESS A/D khớp JSON.
- `pnpm check:miniapp` chạy cả hai check trên.

## 6. Kết quả build

- `pnpm check:miniapp`: pass sau khi build lại `service-host.js`.
- `pnpm typecheck`: pass.
- `pnpm test:miniapp`: 616 test pass, 0 fail (số hiện hành sau slice PHASE 1).

## 7. Regression phát hiện

- Nguồn có entry trùng: `getCurrentPages` (một bullet văn xuôi), `wx.getUserInfo`
  và `wx.createVideoDecoder`. Đã ghi `NOT_APPLICABLE` cho bản trùng, không xóa
  entry để giữ đủ 928.
- Lifecycle trùng tên giữa App và Page (`onShow`, `onHide`) là entry khác nhau,
  không bị gộp.
- Không có regression runtime ở PHASE 0.

## 8. Blocker còn lại kèm điều kiện gỡ

Không có blocker riêng của PHASE 0. Blocker toàn cục nằm ở PROGRESS phần D:

- Skyline `PLATFORM_LIMITATION`: gỡ khi QChat có renderer Skyline (không nằm
  trong kiến trúc WebView-first).
- Cross–Mini Program và nhóm account/privacy/… `EXTERNAL_SERVICE_REQUIRED`: gỡ
  khi có catalog/session stack và dịch vụ thay thế do host sở hữu.

## 9. Việc cần làm trước phase tiếp theo

- Bắt đầu PHASE 1 từ danh sách `MISSING` trong PROGRESS phần A:
  `requirePlugin`, `requirePlugin.async`, page event (`onPageScroll`,
  `onReachBottom`, `onResize`, `onTabItemTap`), `onShareAppMessage`,
  `onSaveExitState`, `moved`, `getTabBar`.
- Mỗi slice: sửa code → thêm behavioral test → chạy inventory/progress → thêm
  dòng PROGRESS B → build `service-host.js` → `pnpm check:miniapp`.
