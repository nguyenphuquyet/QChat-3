# PHASE 5 REPORT — WXML QUERY, CANVAS VÀ RENDERING APIs

Trạng thái: **đóng**.

Số liệu lấy từ `docs/compatibility/wechat-runtime-implementation-inventory.json`
sau khi chạy `pnpm docs:compat` (commit nền `9456b93`, slice đóng phase ở
`createMediaQueryObserver`).

## 1. Phạm vi đã xử lý

- **Canvas (section 7, 67 entry)**: `Canvas` và lifecycle, `CanvasContext`
  legacy, `Path2D`, drawing state, path/shape/text/image/gradient/pattern,
  transform, clip, pixel data, save/restore, export PNG/JPEG, device pixel
  ratio, resize và offscreen canvas.
- **WXML (section 12, 20 entry)**: `SelectorQuery` (`select`, `selectAll`,
  `selectViewport`, `selectNode`, `in`, `exec`), `NodesRef`
  (`boundingClientRect`, `scrollOffset`, `fields`, `context`, `node`, `ref`),
  `IntersectionObserver`, `MediaQueryObserver`, `TextNode.getBoxesForRange`.
- Tất cả đo đạc dùng DOM/Canvas thật của WebView; không thêm rendering engine
  thứ hai. Nav bar, tab bar và overlay vẫn do View Runtime vẽ trong WebView.

Slice đóng phase cuối cùng là `wx.createMediaQueryObserver` (MP-0898) và
instance method `createMediaQueryObserver` (MP-0054):

- Bỏ nhánh `window.matchMedia` không tồn tại trong service engine.
- Đọc kích thước thật từ `wx.getWindowInfo`, fallback `wx.getSystemInfoSync`.
- Hỗ trợ đầy đủ `minWidth`, `maxWidth`, `minHeight`, `maxHeight`, `width`,
  `height`, `orientation`.
- Nhận `onResize` từ View Runtime (kích thước WebView thật) và chỉ phát callback
  khi `matches` đổi; `disconnect()` gỡ observer khỏi danh sách.

## 2. API inventory thuộc phase

Theo `planPhase = "PHASE 5"`: **87 entry**.

| Nhóm | Entry |
| --- | --- |
| 7 / Canvas | 15 |
| 7 / CanvasContext (legacy) | 42 |
| 7 / Path2D | 10 |
| 12 / WXML | 20 |
| **Tổng** | **87** |

## 3. Số lượng theo trạng thái

| Trạng thái | Số lượng |
| --- | --- |
| VERIFIED | 86 |
| IMPLEMENTED | 0 |
| PARTIAL | 0 |
| MISSING | 0 |
| BLOCKED | 1 |
| UNSUPPORTED | 0 |
| VERSION_DEPENDENT | 0 |
| DEFERRED | 0 |
| NOT_APPLICABLE | 0 |
| **Tổng** | **87** |

Entry `BLOCKED` duy nhất: `NodesRef.ref` (MP-0903), `PLATFORM_LIMITATION` —
chỉ có nghĩa trong worklet Skyline, WebView-first không có route builder Skyline
để trả `Ref`.

## 4. File đã thay đổi

Runtime và host:

- `packages/miniapp-service-runtime/src/sdk.ts`
- `packages/miniapp-service-runtime/src/api-host.ts`
- `packages/miniapp-contracts/src/renderer.ts`
- `packages/miniapp-view-runtime/src/components.ts`
- `packages/miniapp-view-web/src/client.ts`
- `packages/miniapp-view-web/src/dom.ts`
- `packages/miniapp-device-host/src/host.ts`

Dữ liệu và tài liệu:

- `docs/compatibility/wechat-inventory-overrides.json`
- `docs/compatibility/wechat-runtime-implementation-inventory.json`
- `docs/compatibility/WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md`
- `docs/compatibility/PROGRESS.md`
- `docs/compatibility/phases/PHASE-5-REPORT.md`
- `apps/mobile/assets/miniapp/service-host.js` (build lại)

## 5. Test đã thêm và test đã chạy

Test mới trong slice đóng phase:

- `packages/miniapp-service-runtime/test/wx-sdk.test.ts` —
  `createMediaQueryObserver evaluates descriptors and follows view resizes`:
  kiểm tra match ban đầu theo cửa sổ host 390×844, đổi orientation khi view báo
  900×400, không lặp callback khi `matches` không đổi, và `disconnect()` ngừng
  nhận resize.

Test nền của phase (đã có và vẫn chạy):

- `packages/miniapp-service-runtime/test/wx-sdk.test.ts` — selector query,
  boundingClientRect, canvas 2D/offscreen, image data, `TextNode`,
  `IntersectionObserver`.
- `packages/miniapp-service-runtime/test/api-host.test.ts` — view command và
  host reply.
- `packages/miniapp-view-web/test/client.test.ts` — DOM thật, canvas thật,
  query/selectViewport.
- `packages/miniapp-view-runtime/test/components.test.ts` — web component,
  canvas action, Path2D, resize.
- `packages/miniapp-device-host/test/host.test.ts` — canvas/text command qua
  bridge.

Đã chạy:

- `pnpm test:miniapp`: **740 pass, 0 fail**
  (contracts 76, compiler 152, service 182, view-runtime 123, view-web 75,
  device-host 69, harness 63).
- `pnpm typecheck`: pass.

## 6. Kết quả build

- `node scripts/sync-miniapp-webview-assets.mjs`: đồng bộ
  `qchat-view.js` và `qchat-components.js`.
- `pnpm build:miniapp-host`: ghi `apps/mobile/assets/miniapp/service-host.js`
  (**431923 bytes**).
- `pnpm check:miniapp`: pass (isolation, WebView assets, service-host asset,
  inventory `--check`, PROGRESS `--check`).

## 7. Regression phát hiện

- Test cũ khẳng định media query luôn `false` vì "Node engine không có window".
  Đó là hành vi sai của implementation cũ, không phải contract của WeChat; test
  đã được sửa thành `true` theo cửa sổ host 390×844 và bổ sung test resize.
  Không có test lỗi nào bị xóa để CI xanh.
- `wx.getWindowInfo` được thêm vào harness test với kích thước thật; các test
  hiện có không đổi kết quả.
- Không phát hiện regression ở canvas, selector query, IntersectionObserver
  hay device host.

## 8. Blocker còn lại kèm điều kiện gỡ

- `NodesRef.ref` — `PLATFORM_LIMITATION`.
  - Điều kiện gỡ: QChat bổ sung renderer Skyline và worklet; WebView-first
    không có route builder Skyline để trả `Ref`.
- Bằng chứng thiết bị thật (GPU/pixel màu, cảm ứng đa điểm, DPR vật lý) vẫn là
  `HARDWARE_REQUIRED` ở PROGRESS phần D. Đây là giới hạn môi trường kiểm thử,
  không phải entry `BLOCKED` của phase: hành vi đã được chứng minh bằng DOM và
  canvas thật trong WebView giả lập/test harness.

## 9. Việc cần làm trước phase tiếp theo

1. Đóng PHASE 3: xử lý `wx.restartMiniProgram` trung thực (host/engine rebuild),
   viết `PHASE-3-REPORT.md`, đánh dấu PHASE 3 = CLOSED.
2. Kiểm tra bridge native của host cho P2-25 (`wx.openSystemBluetoothSetting`,
   `wx.openAppAuthorizeSetting`) và P2-26 (audio interruption) trước khi làm
   các slice PHASE 2 còn lại.
3. Hoàn tất 12 entry `MISSING` của PHASE 2, bắt đầu từ các API TS độc lập
   (`onLazyLoadError`/`offLazyLoadError`, `reportPerformance`,
   `preloadWebview`, `preDownloadSubpackage`/`onProgressUpdate`).
4. Trước khi chạm PHASE 4, xác minh P0-3: host đã có bridge native cho
   network/socket/file chưa; không wrap `fetch()` của WebView.
