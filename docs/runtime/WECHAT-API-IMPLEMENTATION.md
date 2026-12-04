# WECHAT API IMPLEMENTATION

## Chuỗi thực thi

Mỗi API phải đi hết chuỗi:

`SDK Declaration → Compiler → Runtime Facade → Registry → Dispatcher → Adapter → Host Bridge → Actual Operation`

- **Declaration/Registry**: `packages/miniapp-contracts/src/apis.ts` (`API_REGISTRY`).
  Bridge allowlist được suy ra từ registry.
- **Runtime Facade**: `packages/miniapp-service-runtime/src/sdk.ts` (`SDK_SOURCE`).
- **Dispatcher**: `packages/miniapp-service-runtime/src/api-host.ts` và
  `packages/miniapp-service-runtime/src/sdk-runtime.ts`.
- **Adapter/Bridge**: `network.ts`, `storage.ts`, `transfer.ts`, `socket.ts`,
  `media.ts`, `device.ts`, `clipboard.ts`, `login.ts`, `bridge-client.ts`.
- **View**: `packages/miniapp-view-runtime` và `packages/miniapp-view-web`
  (DOM thật trong WebView).
- **Host**: `apps/mobile` (Flutter/Android) và `packages/miniapp-device-host`.

## Trạng thái theo planPhase

Số liệu lấy từ `wechat-runtime-implementation-inventory.json`, không ước lượng.
Xem bảng đầy đủ trong `docs/compatibility/PROGRESS.md` phần A.

| planPhase | Tổng | VERIFIED | IMPLEMENTED | PARTIAL | MISSING | BLOCKED | UNSUPPORTED | DEFERRED | NOT_APPLICABLE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PHASE 1 | 59 | 41 | 0 | 1 | 12 | 2 | 0 | 2 | 1 |
| PHASE 2 | 117 | 25 | 0 | 18 | 70 | 3 | 0 | 1 | 0 |
| PHASE 3 | 147 | 41 | 0 | 0 | 62 | 26 | 3 | 15 | 0 |
| PHASE 4 | 165 | 24 | 0 | 0 | 141 | 0 | 0 | 0 | 0 |
| PHASE 5 | 87 | 58 | 0 | 1 | 28 | 0 | 0 | 0 | 0 |
| PHASE 6 | 151 | 15 | 0 | 0 | 136 | 0 | 0 | 0 | 0 |
| PHASE 7 | 128 | 6 | 0 | 0 | 122 | 0 | 0 | 0 | 0 |
| PHASE 8 | 60 | 4 | 0 | 0 | 13 | 0 | 22 | 19 | 2 |
| PAYMENT | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 14 | 0 |

> Bảng trên là ảnh chụp tại thời điểm viết. Nguồn chuẩn là file JSON và PROGRESS
> phần A; `pnpm check:miniapp` fail nếu PROGRESS lệch JSON.

## Những gì đã đi hết chuỗi (VERIFIED)

- **Route**: `navigateTo`, `redirectTo`, `switchTab`, `reLaunch`, `navigateBack`
  đi qua NavigationController hiện có; URL query, tab rule, stack limit, lifecycle
  và `EventChannel` có test.
- **Storage**: sync + async, remove, clear, storage info; adapter thật, quota,
  lỗi `STORAGE_CORRUPT`, không fallback in-memory.
- **Network**: `request` qua transport host với domain allowlist, timeout, giới
  hạn kích thước; upload/download có task và progress; WebSocket có lifecycle.
- **UI**: toast/modal/loading/action sheet là host event có kết quả; navigation bar
  color và tab bar style là host event.
- **System/Basic**: `getSystemInfo(Sync/Async)`, `getDeviceInfo`,
  `getAppBaseInfo`, `getWindowInfo`, `getSystemSetting`, `getAccountInfoSync`,
  `getAppAuthorizeSetting`, `getLaunchOptionsSync`, `getEnterOptionsSync`,
  `canIUse`, base64 helpers.
- **WXML/Canvas**: `createSelectorQuery` + `NodesRef` + `SelectorQuery`,
  `createIntersectionObserver`, canvas context legacy, canvas node `getContext`
  và `toDataURL`, map/camera command qua view bridge.
- **Media picker**: `chooseImage`, `chooseMedia`, `scanCode`, `getLocation` qua
  adapter; thiết bị thật vẫn `UNVERIFIED` ở tầng xác minh.

## Những gì chưa đi hết chuỗi

- `getUpdateManager`/`applyUpdate`, `getPerformance`, log managers: có bề mặt
  nhưng thiếu luồng thật, nên `PARTIAL`.
- `createInnerAudioContext`, `getFileSystemManager`: hiện ném
  `API_UNSUPPORTED`; theo quy tắc khoảng trống host phải được viết, nên là
  `MISSING` (không phải `BLOCKED`).
- Nav bar/tab bar/pull-down: View Runtime có custom element `wx-navigation-bar`
  và `wx-tab-bar` nhưng render session chưa compose chúng quanh cây trang; đây là
  việc PHASE 3, không phải giới hạn nền tảng.
- RequestTask/DownloadTask/UploadTask mới có `abort` và `onProgressUpdate`; các
  `onHeadersReceived`, `onChunkReceived`, `off*` còn thiếu.
- Bluetooth, Beacon, NFC, Wi-Fi, calendar/contacts, sensors, HCE: chưa có adapter
  host; đây là MISSING, không được gắn BLOCKED.

## Quy tắc ghi trạng thái

- `VERIFIED` chỉ khi behavioral test chứng minh hành vi.
- `IMPLEMENTED` khi code đi hết chuỗi nhưng phần xác minh cần thiết bị thật.
- Không có empty function, fake success hay handler no-op được tính là hoàn thành.
- `wx.removeTabBarBadge` và các API cùng nhóm là regression case bắt buộc.
