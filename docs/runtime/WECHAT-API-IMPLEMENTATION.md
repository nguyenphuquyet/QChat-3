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
  `net.ts`, `mdns.ts`, `media.ts`, `device.ts`, `clipboard.ts`, `login.ts`,
  `bridge-client.ts`.
- **View**: `packages/miniapp-view-runtime` và `packages/miniapp-view-web`
  (DOM thật trong WebView).
- **Host**: `apps/mobile` (Flutter/Android) và `packages/miniapp-device-host`.

## Trạng thái theo planPhase

Số liệu lấy từ `wechat-runtime-implementation-inventory.json`, không ước lượng.
Xem bảng đầy đủ trong `docs/compatibility/PROGRESS.md` phần A.

| planPhase | Tổng | VERIFIED | IMPLEMENTED | PARTIAL | MISSING | BLOCKED | UNSUPPORTED | DEFERRED | NOT_APPLICABLE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PHASE 1 | 59 | 49 | 0 | 0 | 5 | 2 | 0 | 2 | 1 |
| PHASE 2 | 117 | 76 | 6 | 21 | 0 | 5 | 6 | 3 | 0 |
| PHASE 3 | 147 | 71 | 0 | 0 | 0 | 38 | 13 | 25 | 0 |
| PHASE 4 | 165 | 36 | 61 | 1 | 58 | 9 | 0 | 0 | 0 |
| PHASE 5 | 87 | 86 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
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
  lỗi `STORAGE_CORRUPT`, không fallback in-memory. Batch storage
  (`wx.batchSetStorageSync`/`wx.batchSetStorage`,
  `wx.batchGetStorageSync`/`wx.batchGetStorage`) chạy trên đúng các host call
  một-key, theo thứ tự `kvList`/`keyList`, dừng ở lỗi đầu tiên.
- **Network**: `request` qua transport host với domain allowlist, timeout, giới
  hạn kích thước; upload/download có task, progress và `on`/`offHeadersReceived`
  (adapter báo header trước khi đọc body), `offProgressUpdate` gỡ listener và
  gọi không tham số gỡ hết; WebSocket có lifecycle.
  Trên thiết bị, Dart sở hữu HTTP/WebSocket (`dart:io`) chứ không dùng `fetch()`
  của WebView; RequestTask có `abort`, `onHeadersReceived`/`offHeadersReceived`,
  `onChunkReceived`/`offChunkReceived` (chunk chỉ khi `enableChunked`), và sáu API
  socket toàn cục cũ dùng `SocketTask` gần nhất. TCP/UDP chạy thật:
  `wx.createTCPSocket`/`wx.createUDPSocket` trả task, `Socket`/`RawDatagramSocket`
  của Dart sở hữu kết nối, message nhị phân qua bridge là base64 rồi đổi thành
  `ArrayBuffer`; `UDPSocket.bind` xin cổng 0 trả 0 và cổng thật đến qua
  `onListening` nên là `PARTIAL`, `bindWifi` (Android) vẫn thiếu. mDNS chạy thật:
  `wx.startLocalServiceDiscovery`/`wx.stopLocalServiceDiscovery` và bốn cặp
  `on`/`offLocalService*` dùng `MdnsAdapter`; host Node và Dart cùng phân giải
  PTR/SRV/A qua multicast, trả `found`/`lost`/`resolveFail`/`stop`, chỉ một phiên
  tìm kiếm, tự dừng sau 30 giây, trùng start trả `scan task already exist.` và
  stop khi rảnh trả `task not found.`. Các đường này là `IMPLEMENTED` vì mới chạy
  bằng loopback/fake test, chưa chạy trên máy thật. CacheManager
  (`wx.createCacheManager`) chạy hoàn toàn trong engine vì toàn bộ method trả về
  đồng bộ: rule chuỗi (method + path, `:param`, query), RegExp, object kèm
  `dataSchema`, cache id theo method + origin + path + query/dataSchema mà rule
  khai báo, `request` event với `match`/`evt.request({needUpdateCache})`,
  `fromCache`, add/delete/clear rule và cache, `start`/`stop` cho mode `none`, và
  cache kết quả `wx.login`/`wx.checkSession`/`wx.getSetting` theo `extra.apiList`.
  Weak network lấy từ một lần gọi `wx.getNetworkType` lúc tạo manager nên host
  không đẩy thay đổi mạng giữa phiên; trên thiết bị Dart chưa trả
  `wx.getNetworkType`, vì vậy mode `weakNetwork` chỉ chạy như online còn `always`
  và `none` vẫn đúng. Cache chỉ nằm trong bộ nhớ phiên, không ghi storage.
  Các entry này là `IMPLEMENTED`, chưa chạy trên máy thật.
- **UI**: toast/modal/loading/action sheet là host event có kết quả; navigation bar
  color và tab bar style là host event.
- **System/Basic**: `getSystemInfo(Sync/Async)`, `getDeviceInfo`,
  `getAppBaseInfo`, `getWindowInfo`, `getSystemSetting`, `getAccountInfoSync`,
  `getAppAuthorizeSetting`, `getLaunchOptionsSync`, `getEnterOptionsSync`,
  `canIUse`, base64 helpers; `createBufferURL` trả data URL thật với MIME dò từ
  magic bytes và `revokeBufferURL` kiểm tra tham số (data URL không giữ tài
  nguyên host); `getRendererUserAgent` trả UserAgent do WebView báo
  qua `system` view command (promise trả chuỗi, invoke trả `{ userAgent }`);
  `getDeviceBenchmarkInfo` trả mức benchmark/hạng máy host đo hoặc giá trị
  "không rõ" -1/0 khi QChat không có dữ liệu; `preloadAssets` nạp ảnh/font trong
  WebView qua `system` view command, dừng ở tài nguyên lỗi đầu tiên (cầu nối
  giới hạn 1-50 mục, mỗi `src` tối đa 65536 ký tự, tổng 400 KiB);
  `getUserCryptoManager().getRandomValues` lấy byte thật từ
  `crypto.getRandomValues` của WebView qua `qchat.cryptoRandom` → `system`
  `randomValues` và trả `ArrayBuffer`, còn `getLatestUserKey` fail
  `API_UNSUPPORTED` vì cần dịch vụ user encryptkey của WeChat;
  `getApiCategory` trả `"default"` và on/off change lưu listener thật nhưng
  QChat không có context khác để đổi category; `wx.env.USER_DATA_PATH` trả
  `wxfile://usr` (file system manager vẫn chưa hỗ trợ);
  `wx.updateWeChatApp`/`wx.getPluginUpdateManager`/`wx.postMessageToReferrerPage`
  fail `API_UNSUPPORTED` vì QChat không phải client WeChat và không có plugin
  marketplace hay referrer page.
- **Console**: `console.log`/`info`/`debug`/`warn`/`error`/`group`/`groupEnd` do
  engine device host cài; mỗi dòng thành message `console` đến host, có giới hạn
  kích thước và level.
- **Idle**: `wx.requestIdleCallback`/`wx.cancelIdleCallback` chạy trên timer có
  theo dõi với deadline 50 ms, `options.timeout` đã qua thì `didTimeout`.
- **Realtime log**: `wx.getRealtimeLogManager` trả singleton có
  `info`/`warn`/`error`, `setFilterMsg`/`addFilterMsg`, `in`, `getCurrentState` và
  `tag`; bộ đệm 5 KiB/200 dòng mỗi manager, dòng vượt bị bỏ; mỗi dòng đi thành
  message `realtimeLog` (level, tag, route trang, filter) tới device host rồi
  Dart `onLog`; `RealtimeTagLogManager` nối cặp `key=value`. Không có backend
  realtime của WeChat.
- **Performance**: `wx.getPerformance` trả một object có `now`, `timeOrigin`,
  `getEntries`, `getEntriesByName`, `getEntriesByType`, `setBufferSize` và
  `createObserver`; chỉ ghi entry QChat đo thật — `appLaunch`/`route`/`firstRender`
  trong SDK và `evaluateScript` từ thời gian module loader chạy app/page; không
  bịa entry paint/package/resource; `PerformanceObserver` giao một batch bất đồng
  bộ mỗi timer tick, nhận `type` hoặc `entryTypes` (không cả hai), có
  `supportedEntryTypes` và `disconnect`; buffer mặc định 30 entry.
  `wx.reportPerformance` là `BLOCKED` `EXTERNAL_SERVICE_REQUIRED` vì cần backend
  phân tích của WeChat.
- **WXML/Canvas**: `createSelectorQuery` + `NodesRef` + `SelectorQuery`,
  `createIntersectionObserver`, canvas context legacy (gồm `arcTo`, `transform`,
  `setTransform`, `createPattern`), canvas node `getContext` và `toDataURL`,
  map/camera command qua view bridge; `NodesRef.context` trả canvas/map context,
  `null` cho loại node QChat không có; `Canvas.requestAnimationFrame`/
  `cancelAnimationFrame` chạy trên timer 16 ms của runtime; `Canvas.createPath2D`
  và `Path2D` ghi lệnh path ở service và phát lại trong WebView khi
  `fill`/`stroke`/`clip` nhận path; `SelectorQuery.selectNode` là bí danh cũ của
  `select`; `wx.canvasGetImageData`/`wx.canvasPutImageData` truyền pixel base64
  qua view command `read`/`write` và trả `Uint8ClampedArray`; `Canvas.createImage`
  giữ handle ở service còn WebView nạp ảnh thật và trả kích thước, `drawImage`
  nhận handle; `Canvas.createImageData` dựng buffer ở service và `putImageData`
  gửi buffer base64 để WebView dựng lại `ImageData`; `wx.createOffscreenCanvas`
  tạo canvas tách rời trong WebView và `OffscreenCanvas.getContext`/`createImage`
  dùng chung bridge canvas; `TextNode.getBoxesForRange` đo layout thật của
  WebView bằng DOM `Range` và trả hộp theo dòng; `createMediaQueryObserver` đọc
  cửa sổ thật từ `wx.getWindowInfo` (fallback `wx.getSystemInfoSync`), so khớp
  `min/maxWidth`, `min/maxHeight`, `width`, `height`, `orientation`, và đánh giá
  lại khi View Runtime báo `onResize`, chỉ phát callback khi `matches` đổi.
- **Media picker**: `chooseImage`, `chooseMedia`, `scanCode`, `getLocation` qua
  adapter; thiết bị thật vẫn `UNVERIFIED` ở tầng xác minh.
- **Page exit state**: `onSaveExitState` chạy trên trang trên cùng trước khi
  engine bị destroy, trả `{ data, expireTimeStamp }`; device host đẩy
  `host.exitState`, Dart lưu `exit-state.json` riêng của app và khôi phục thành
  `this.exitState` ở lần mở kế tiếp nếu route trùng. Chưa có `restartStrategy`
  (`homePageAndLatestPage`), nên QChat luôn mở trang entry.

## Những gì chưa đi hết chuỗi

- `getUpdateManager`/`applyUpdate`, log managers: có bề mặt nhưng thiếu luồng
  thật, nên `PARTIAL`.
- `createInnerAudioContext`, `getFileSystemManager`: hiện ném
  `API_UNSUPPORTED`; theo quy tắc khoảng trống host phải được viết, nên là
  `MISSING` (không phải `BLOCKED`).
- `getTabBar` (custom tab bar component) còn `MISSING`; các surface PHASE 3 khác
  (nav bar, tab bar cấp app, nền trang, pull-down, toast/loading, modal/action
  sheet, hộp thoại xác nhận rời trang, nút home, font) đã do WebView vẽ hoặc nạp.
- PHASE 2 đã đóng: `wx.openAppAuthorizeSetting`/`wx.openSystemBluetoothSetting`
  mở màn hình settings thật qua `MethodChannel('qchat/miniapp/system')` (Android
  mở app details và Bluetooth settings; iOS mở `openSettingsURLString` và trả
  `API_UNSUPPORTED` cho Bluetooth), còn `wx.onAudioInterruptionBegin`/`End` nhận
  luồng `audio_session` từ host qua lệnh `audioInterruption`. Cả hai là
  `IMPLEMENTED` vì code Kotlin/Swift/Dart chưa chạy trên máy thật.
  `wx.onLazyLoadError`/`offLazyLoadError` và `wx.preloadWebview` là `PARTIAL`;
  `wx.reportPerformance` là `BLOCKED` `EXTERNAL_SERVICE_REQUIRED` vì cần backend
  giám sát hiệu năng của QChat; `wx.preDownloadSubpackage`/
  `PreDownloadSubpackageTask.onProgressUpdate` là `DEFERRED` cho tới khi có
  pipeline tách gói.
- PHASE 3 đã đóng: cửa sổ/PiP PC, sự kiện capsule đổi vị trí,
  `wx.loadBuiltInFontFace` và `wx.restartMiniProgram` là `BLOCKED`
  `PLATFORM_LIMITATION` (restart cần host dispose rồi dựng lại cả service engine
  và WebView; `reLaunch` không phải restart nên không dùng thay thế); menu
  share/capsule, chat WeChat, share ticket và thanh toán định kỳ là `DEFERRED`;
  chủ đề sticker, kênh hỏi đáp, thực danh, nửa màn hình, thanh ghim và menu dịch
  của client WeChat là `UNSUPPORTED` `EXTERNAL_SERVICE_REQUIRED`.
- RequestTask đã có `abort`, `onHeadersReceived`/`onChunkReceived` và các `off*`;
  DownloadTask/UploadTask mới có `abort` và `onProgressUpdate`, còn
  `onHeadersReceived`/`off*` của chúng vẫn thiếu.
- `NodesRef.ref` là `BLOCKED` `PLATFORM_LIMITATION`: WeChat chỉ định nghĩa Ref
  trong worklet Skyline, WebView-first không có worklet hay node tree Skyline.
- Bluetooth, Beacon, NFC, Wi-Fi, calendar/contacts, sensors, HCE: chưa có adapter
  host; đây là MISSING, không được gắn BLOCKED.

## Quy tắc ghi trạng thái

- `VERIFIED` chỉ khi behavioral test chứng minh hành vi.
- `IMPLEMENTED` khi code đi hết chuỗi nhưng phần xác minh cần thiết bị thật.
- Không có empty function, fake success hay handler no-op được tính là hoàn thành.
- `wx.removeTabBarBadge` và các API cùng nhóm là regression case bắt buộc.
