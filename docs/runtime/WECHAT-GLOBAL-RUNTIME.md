# WECHAT GLOBAL RUNTIME

Trạng thái của phần framework/global JavaScript trong QChat. Nguồn số liệu:
`docs/compatibility/wechat-runtime-implementation-inventory.json` (928 entry) và
`docs/compatibility/PROGRESS.md` (phần A).

## Kiến trúc

`App`, `Page`, `Component`, `Behavior`, `getApp`, `getCurrentPages`, timers và
`require` do `packages/miniapp-service-runtime/src/sdk.ts` cài vào engine.
Engine là Node `vm` (test/desktop), QuickJS (Android) hoặc JavaScriptCore (iOS);
`SDK_SOURCE` chỉ chạm vào `globalThis.__qchatHost` với `emit`, `sync` và
`currentRoute`. Module loader ở `module-loader.ts` giữ cache, resolve tương đối
và gắn `require` vào module đã định nghĩa callback (ADR 045).

## Đã có (VERIFIED)

- `App`, `Page`, `Component`, `Behavior`, `getApp`, `getCurrentPages`, `require`,
  `require.async` (resolve đồng bộ, nạp ở lượt timer kế tiếp, callback nhận
  exports; đường dẫn thoát package bị từ chối ngay).
- `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`.
- `requestAnimationFrame` / `cancelAnimationFrame`: timer 16 ms có theo dõi, bị
  dọn cùng `__qchatClearTimers`.
- Lifecycle App: `onLaunch`, `onShow`, `onHide`, `onError`, `onPageNotFound`,
  `onUnhandledRejection`, `onThemeChange`.
- Lifecycle Page: `onLoad`, `onShow`, `onReady`, `onHide`, `onUnload`,
  `onPullDownRefresh`.
- Lifecycle Component: `created`, `attached`, `ready`, `detached`, `error`
  (`error` nhận lỗi từ method component, sau đó lỗi gốc vẫn được báo lại).
- Instance Page/Component: `setData`, `groupSetData` (gộp các `setData` trong một
  callback thành một lần render, Page và Component), `selectComponent`,
  `selectAllComponents`, `getRelationNodes`, `triggerEvent`,
  `createSelectorQuery`, `createIntersectionObserver`, `getOpenerEventChannel`,
  `getPageId`, `hasBehavior`, `selectOwnerComponent`.
- `createMediaQueryObserver` trên instance: `VERIFIED`; observer đọc
  `wx.getWindowInfo` (fallback `wx.getSystemInfoSync`), so khớp
  `min/maxWidth`, `min/maxHeight`, `width`, `height`, `orientation`, và View
  Runtime báo `onResize` thì đánh giá lại, chỉ phát khi `matches` đổi.
- Page view lifecycles `onPageScroll`, `onReachBottom`, `onResize`: View Web theo
  dõi scroll/resize, gửi `view.event`, device host/harness route qua
  `isPageViewLifecycle` tới `sdk.pageLifecycle`, và handler nhận đúng argument
  phẳng (`{scrollTop}`, `{}`, `{size:{windowWidth,windowHeight}}`) chứ không phải
  event wrapper của tap. `onPageScroll` chỉ gửi sau khi trang đã vẽ và bỏ qua
  offset trùng; `onReachBottom` bắn một lần mỗi lần chạm đáy (ngưỡng 50 px) và
  re-arm khi scroll lên.

## Còn MISSING (PHASE 1)

| Entry | Ghi chú |
| --- | --- |
| `requirePlugin`, `requirePlugin.async` | Chưa có plugin registry (thuộc PHASE 8). |
| `onTabItemTap` | Cần tab bar thật trong WebView (PHASE 3). |
| `onShareAppMessage` | Cần luồng share thật ở PHASE 3/8; không được giả lập. |
| `onSaveExitState` | Cần lưu/khôi phục trạng thái trang ở host. |
| `moved` (Component) | Chưa có sự kiện di chuyển node từ View Runtime. |
| `getTabBar` | Chưa có custom tab bar instance. |
| `animate`, `clearAnimation` | Chỉ có ý nghĩa với Skyline; là `BLOCKED` `PLATFORM_LIMITATION` theo mặc định mục 9. |

`onShareTimeline` và `onAddToFavorites` là `DEFERRED` theo mục 6 của kế hoạch.

## Quy tắc

- Không thêm Material, không thêm runtime thứ hai, không thêm navigation stack.
- Một entry chỉ chuyển sang `VERIFIED` khi có behavioral test chứng minh hành vi.
- `BLOCKED` chỉ dùng cho `HARDWARE_REQUIRED`, `EXTERNAL_SERVICE_REQUIRED` hoặc
  `PLATFORM_LIMITATION`; thiếu khả năng host không phải blocker.
