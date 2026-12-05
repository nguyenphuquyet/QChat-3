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
| `@qchat/miniapp-contracts` | 76 | pass |
| `@qchat/miniapp-compiler` | 152 | pass |
| `@qchat/miniapp-service-runtime` | 193 | pass |
| `@qchat/miniapp-view-runtime` | 123 | pass |
| `@qchat/miniapp-view-web` | 75 | pass |
| `@qchat/miniapp-device-host` | 71 | pass |
| `@qchat/miniapp-test-harness` | 63 | pass |
| **Tổng** | **753** | **fail 0** |

Hai file test Flutter chạy riêng bằng `flutter test`, không nằm trong tổng trên:
`apps/mobile/test/miniapp_service_host_test.dart` (34 test cho
`MiniAppServiceHost`, gồm bốn test cho `onSaveExitState`, một test cho
`realtimeLog` và bốn test cho cầu nối mạng/socket) và
`apps/mobile/test/miniapp_exit_state_test.dart` (5 test cho store).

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
- Tab bar PHASE 3: `view.chrome` mang `tabBar` cấp app chỉ trên trang đã khai
  báo; WebView vẽ text/icon/selectedIcon, màu, viền, vị trí top/bottom, badge và
  red dot; chạm tab gửi `__qchatTabBar`, host `switchTab` rồi phát
  `onTabItemTap` (kể cả khi chạm tab đang mở); `wx.showTabBar`/`hideTabBar`/
  `setTabBarItem`/`setTabBarBadge`/`removeTabBarBadge`/`showTabBarRedDot`/
  `hideTabBarRedDot` là `host.tabBar` event có kiểm tra index/màu/path; badge và
  red dot loại trừ nhau; `tabBar.custom: true` không vẽ tab bar host và API trả
  `NAVIGATION_NO_TAB_BAR`.
- `wx.createAnimation` 2D/3D: `translate3d`, `rotate3d`, `scale3d`, `scaleZ`,
  `skew`, `matrix`, `matrix3d` và offset `top`/`right`/`bottom`/`left` được SDK
  ghi lại và View Runtime dựng thành keyframe Web Animations; `matrix`/`matrix3d`
  thay thế transform tổng hợp; khi không có Web Animations, frame cuối được ghi
  thẳng vào `transform`/`opacity`/`left`/`right`/`top`/`bottom`.
- Page background PHASE 3: `view.chrome` mang `background` (màu nền, text style,
  `backgroundColorTop`/`backgroundColorBottom`) tính từ `wx.setBackgroundColor`/
  `wx.setBackgroundTextStyle` theo trang, rồi tới `<page-meta>`, page config và
  `window`; WebView ghi `background-color`, biến overscroll và
  `data-background-text-style` lên `<html>`; `<page-meta>` khai báo lại nền là
  writer mới hơn state `wx`.
- Pull-down refresh PHASE 3: `view.chrome` mang `pullDown` từ
  `enablePullDownRefresh` (nền và text style lấy từ nền trang); WebView dựng
  indicator dưới nav bar, kéo theo gesture (giảm tốc 0.5, ngưỡng 50 px) và phát
  `onPullDownRefresh`; `wx.startPullDownRefresh`/`wx.stopPullDownRefresh` mở/đóng
  indicator; device-host route `qchat.page` thành `view.command` thay vì đẩy
  sang Dart.
- Modal/action sheet PHASE 3: `wx.showModal`/`wx.showActionSheet` đẩy `overlay`
  `view.command` và giữ page call chờ tới khi WebView trả lời qua
  `__qchatViewCommand`. WebView vẽ dialog trên mặt theo theme (`#ffffff` sáng,
  `#2c2c2c` tối), tiêu đề/nội dung và nút xác nhận/huỷ (mặc định `OK`/`Cancel`,
  tôn trọng `showCancel`), sheet 1–6 item, `itemColor`, `alertText` và hàng huỷ;
  chạm mask hoặc huỷ để đóng. Modal xác nhận trả `{confirm:true,cancel:false}`,
  huỷ trả `{confirm:false,cancel:true}`; sheet trả `tapIndex`, đóng thì page call
  fail `API_CANCELLED`; page transition fail dialog đang chờ với
  `VIEW_COMMAND_FAILED`; tham số sai bị host từ chối trước khi gửi command.
- Route event PHASE 3: `wx.onBeforeAppRoute` chạy trước khi module trang được nạp
  và trước mọi thay đổi page stack; `wx.rewriteRoute` chỉ hợp lệ khi gọi đồng bộ
  trong callback đó, mỗi event một lần, từ chối `navigateBack`, từ chối
  `switchTab` sang trang không phải tab và từ chối tuyến chưa khai báo;
  `preserveQuery: true` giữ query gốc. `wx.onAppRoute` phát ngay sau khi trang
  mở, `wx.onAppRouteDone` phát ở timer 0; `wx.onBeforePageLoad`/
  `onAfterPageLoad` bọc `onLoad`, `wx.onBeforePageUnload`/`onAfterPageUnload`
  bọc `onUnload`; bốn sự kiện trang và ba sự kiện app dùng chung
  `routeEventId`. Rewrite đổi đích thật (module nạp và trang render là trang
  mới), được kiểm bằng test device-host với DOM thật.
- Alert-before-unload PHASE 3: `wx.enableAlertBeforeUnload` lưu câu hỏi theo
  trang (1–128 ký tự, trang đóng thì xoá), `wx.disableAlertBeforeUnload` xoá nó.
  Mọi lần rời trang bằng back — nút back trên nav bar, cử chỉ back hệ thống,
  `wx.navigateBack` và `<navigator open-type="navigateBack">` — đẩy `showModal`
  của WebView với đúng câu hỏi; huỷ thì page call/nav-bar ack fail
  `API_CANCELLED` và trang ở lại, xác nhận thì back thật chạy; đang mở dialog mà
  back lần nữa thì `API_FAILED`. Điều hướng tiến (`navigateTo`/`redirectTo`/
  `switchTab`/`reLaunch`) không bao giờ hỏi.
- Home button PHASE 3: `view.chrome` mang thêm `home`/`homeRoute`; WebView vẽ nút
  home bên trái nav bar (cạnh nút back khi có) trên mọi trang không phải trang
  đầu `app.json`; chạm nút gửi `__qchatNavigator` `reLaunch` tới route đó nên đi
  qua đúng navigation engine và phát route event; `wx.hideHomeButton` tắt nút cho
  trang đã gọi (cờ theo trang, xoá khi trang đóng) và đẩy `view.chrome` mới ngay.
- Font PHASE 3: `wx.loadFontFace` đi qua `view.command` tag `font`; WebView nạp
  bằng `FontFace` + `document.fonts.add` và chỉ trả lời khi file đã nạp thật, nên
  page call settle đúng kết quả; WebView không có `FontFace` trả `API_UNSUPPORTED`,
  file lỗi trả `API_FAILED`. Host chỉ nhận `scopes` chứa `webview` (`native` cần
  cache font của WeChat nên `API_UNSUPPORTED`), `desc` chỉ nhận các khoá
  `style/weight/stretch/unicodeRange/display/featureSettings/variationSettings`.
- Exit PHASE 3: `wx.exitMiniProgram` chỉ chạy trong handler tap; device host đẩy
  `host.request` và giữ page call chờ, Dart trả success sau khi đóng màn hình Mini
  App rồi mới pop (một lần, dù page gọi lặp), host không có màn hình để đóng trả
  `API_UNSUPPORTED`; gọi từ `onLoad`/timer trả `API_FAILED`.
- Exit state PHASE 1: `onSaveExitState` chạy trên trang trên cùng trước `destroy`;
  callback trả `{ data, expireTimeStamp }` (mặc định hết hạn sau một ngày), trả
  không có `data` thì xoá state cũ, `expireTimeStamp` không phải số trả
  `API_INVALID_ARGUMENT`. Device host đẩy `host.exitState`; Dart ghi
  `exit-state.json` riêng của app (atomic, quarantine file hỏng, trần đọc 2 MiB)
  và khôi phục thành `this.exitState` chỉ khi lần mở kế tiếp vào đúng route đã
  lưu, rồi xoá state đó. Khôi phục đúng route, route khác bị bỏ, không callback
  thì state bị xoá, và lưu lỗi vẫn destroy engine.
- Console PHASE 2: device engine cài `console.log`/`info`/`debug`/`warn`/`error`/
  `group`/`groupEnd`; mỗi dòng thành message `console` có level, cắt 500 ký tự
  và tối đa 8 tham số; `group` in nhãn rồi thụt lề các dòng sau, `groupEnd` trả
  mức cũ, `group` không nhãn không phát dòng nào.
- Idle callback PHASE 2: `wx.requestIdleCallback` chạy callback trên timer 1 ms
  có theo dõi và trả `deadline` với ngân sách 50 ms; `options.timeout` đã qua
  thì `didTimeout` đúng và `timeRemaining()` bằng 0; `wx.cancelIdleCallback` huỷ
  callback còn chờ, id lạ bị bỏ qua.
- Realtime log PHASE 2: `wx.getRealtimeLogManager` trả một singleton có
  `info`/`warn`/`error`, `setFilterMsg`/`addFilterMsg`, `in`, `getCurrentState`
  và `tag`; mỗi manager giữ bộ đệm 5 KiB/200 dòng, dòng vượt hạn mức bị bỏ;
  `getCurrentState` trả `{size,maxSize,logCount,maxLogCount}`; mỗi dòng thành
  message `realtimeLog` với level, message, tag, route trang và filter, Dart in
  lại qua `onLog` với tiền tố `[tag]`; `RealtimeTagLogManager` nối cặp
  `key=value` và trả `API_INVALID_ARGUMENT` khi key không phải chuỗi.
- Performance PHASE 2: `wx.getPerformance` trả một object dùng chung với `now`,
  `timeOrigin`, `getEntries`/`getEntriesByName`/`getEntriesByType`,
  `setBufferSize` và `createObserver`; entry thật chỉ gồm `appLaunch`, `route`,
  `firstRender` (SDK đo) và `evaluateScript` (module loader đo), không có entry
  paint/package/resource; `PerformanceObserver` giao một batch bất đồng bộ mỗi
  timer tick, nhận `type` hoặc `entryTypes` (không cả hai), có
  `supportedEntryTypes` và `disconnect`; buffer mặc định 30 entry, giảm thì bỏ
  entry cũ nhất; `wx.reportPerformance` là `BLOCKED` `EXTERNAL_SERVICE_REQUIRED`
  (cần backend giám sát hiệu năng của WeChat).
- Crypto PHASE 2: `wx.getUserCryptoManager` trả một singleton; `getRandomValues`
  kiểm tra `length` 1-262144, gửi `qchat.cryptoRandom` tới device host, host phát
  `system` view command `randomValues`, view-web điền byte bằng
  `crypto.getRandomValues` thật và trả base64, service giải mã thành `ArrayBuffer`
  đúng số byte. WebView thiếu `crypto` trả `API_UNSUPPORTED`; `getLatestUserKey`
  fail `API_UNSUPPORTED` vì cần dịch vụ user encryptkey của WeChat (BLOCKED
  `EXTERNAL_SERVICE_REQUIRED`).
- API category PHASE 2: `wx.getApiCategory` trả `"default"` vì QChat chỉ có một
  context standalone; `wx.onApiCategoryChange`/`wx.offApiCategoryChange` lưu và
  gỡ listener thật (bỏ trùng, `off()` xoá hết) nhưng không có context
  browse-only/embedded/native-functionalized/chat-tool nên sự kiện đổi category
  không bao giờ phát.
- Environment PHASE 2: `wx.env.USER_DATA_PATH` trả đúng `wxfile://usr`; đường
  dẫn dùng được để ghép chuỗi, nhưng `wx.getFileSystemManager` vẫn
  `API_UNSUPPORTED` nên chưa đọc/ghi được thư mục.
- WeChat-client boundaries PHASE 2: `wx.updateWeChatApp` reject
  `API_UNSUPPORTED` và gọi `fail`/`complete` thật; `wx.getPluginUpdateManager`
  ném `API_UNSUPPORTED` vì QChat không có plugin marketplace nên ba sự kiện
  `PluginUpdateManager.*` không có nguồn; `wx.postMessageToReferrerPage` ném
  `API_UNSUPPORTED` vì QChat không có referrer page. Không có success giả và
  không có bridge call nào được tạo.
- Preload assets PHASE 2: `wx.preloadAssets` gửi danh sách `{ type, src }` qua
  device host; host từ chối mục sai kiểu, danh sách rỗng/quá 50 mục hoặc dữ
  liệu quá 400 KiB trước khi tới WebView; view-web nạp ảnh bằng `<img>` không
  gắn cây trang (đường dẫn `/x` thành `./x`), nạp font bằng `FontFace.load()`
  với family nội bộ và không thêm vào `document.fonts`, dừng ở tài nguyên lỗi
  đầu tiên; WebView thiếu `FontFace` trả `API_UNSUPPORTED`.

## 2. Tương thích theo section

Số liệu lấy từ inventory JSON tại thời điểm viết.

| Section | Tổng | VERIFIED | IMPLEMENTED | PARTIAL | MISSING | BLOCKED | UNSUPPORTED | DEFERRED | NOT_APPLICABLE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0. Hàm toàn cục / framework | 59 | 49 | 0 | 0 | 5 | 2 | 0 | 2 | 1 |
| 1. Cơ bản | 117 | 76 | 6 | 21 | 0 | 5 | 6 | 3 | 0 |
| 2. Route | 49 | 11 | 0 | 0 | 0 | 5 | 8 | 25 | 0 |
| 3. Giao diện | 98 | 60 | 0 | 0 | 0 | 33 | 5 | 0 | 0 |
| 4. Mạng | 71 | 14 | 11 | 0 | 46 | 0 | 0 | 0 | 0 |
| 5. Thanh toán | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 14 | 0 |
| 6. Storage & Analytics | 39 | 16 | 0 | 0 | 14 | 9 | 0 | 0 | 0 |
| 7. Canvas | 67 | 67 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 8. Media | 139 | 14 | 0 | 0 | 125 | 0 | 0 | 0 | 0 |
| 9. Vị trí & File | 67 | 1 | 0 | 0 | 66 | 0 | 0 | 0 | 0 |
| 10. Open API | 47 | 4 | 0 | 0 | 5 | 0 | 20 | 17 | 1 |
| 11. Thiết bị | 128 | 6 | 0 | 0 | 122 | 0 | 0 | 0 | 0 |
| 12. WXML & Third-party | 33 | 19 | 0 | 0 | 8 | 1 | 2 | 2 | 1 |
| **Tổng** | **928** | **337** | **17** | **21** | **391** | **55** | **41** | **63** | **3** |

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
  NavigationController, query, tab rule, stack limit, lifecycle, `EventChannel`;
  bộ ba `onBeforeAppRoute`/`onAppRoute`/`onAppRouteDone`, cặp page load/unload và
  `wx.rewriteRoute` (đổi đích trước khi nạp module) dùng chung `routeEventId`.
- **Storage**: sync + async, remove, clear, info, quota, lỗi corrupt; batch
  `wx.batchSetStorageSync`/`wx.batchSetStorage` và
  `wx.batchGetStorageSync`/`wx.batchGetStorage` chạy trên đúng các host call
  một-key, theo thứ tự `kvList`/`keyList`.
- **Network/Transfer**: request/upload/download/socket ở tầng runtime và task
  progress; WebSocket lifecycle; `RequestTask` có abort/header/chunk; trên thiết
  bị Dart sở hữu HTTP/WebSocket qua `dart:io` với chính sách riêng, không dùng
  `fetch()` của WebView; sáu API socket toàn cục cũ dùng `SocketTask` gần nhất.
  TCP/UDP và mDNS chạy thật: `wx.createTCPSocket`/`wx.createUDPSocket` mở
  `Socket`/`RawDatagramSocket` của Dart, còn `wx.startLocalServiceDiscovery` cùng
  bốn cặp `on`/`offLocalService*` phân giải PTR/SRV/A qua `multicast_dns`, chỉ
  một phiên tìm kiếm và tự dừng sau 30 giây; mọi sự kiện đi qua `taskEvent` hoặc
  `localServiceEvent`, không qua WebView. CacheManager chạy trong engine:
  `wx.createCacheManager` giữ rule chuỗi/RegExp/object với `dataSchema`, cache id
  theo method + origin + path + query/dataSchema mà rule khai báo,
  `request` event với `match` và `evt.request({needUpdateCache})`, `fromCache`,
  add/delete/clear rule và cache, `start`/`stop` cho mode `none`, và cache kết quả
  `wx.login`/`wx.checkSession`/`wx.getSetting` theo `extra.apiList`.
- **UI**: toast/hideToast/loading/hideLoading được device host trả lời ngay và
  WebView vẽ trong chrome qua `view.command` tag `overlay`; modal/action sheet
  cũng do WebView vẽ và page call chờ câu trả lời của người dùng; nav bar color
  và tab bar style là host event có kết quả. Navigation bar và tab bar cấp
  app được WebView vẽ từ `view.chrome`; QChat không thêm native bar/Material
  surface. Tab bar vẽ text, icon, badge/red dot, vị trí và chạm tab phát
  `onTabItemTap`. Nền trang
  (`wx.setBackgroundColor`/`wx.setBackgroundTextStyle`) cũng do WebView vẽ;
  pull-down refresh (indicator và gesture) cũng nằm trong WebView.
- **System**: system/device/app/window info, setting, authorize setting,
  account info, launch/enter options, `canIUse`, base64; `wx.getRendererUserAgent`
  trả đúng UserAgent do WebView báo qua `system` view command;
  `wx.getDeviceBenchmarkInfo` trả mức benchmark và hạng máy do host đo, hoặc
  đúng giá trị "không rõ" (`-1`/`0`) khi QChat không có dữ liệu;
  `wx.preloadAssets` nạp ảnh/font thật trong WebView qua `system` view command
  và trả lỗi thật khi tài nguyên không tải được;
  `getUserCryptoManager().getRandomValues` lấy byte thật từ WebView và
  `getLatestUserKey` fail `API_UNSUPPORTED` thay vì trả khóa giả.
- **Console**: `log`/`info`/`debug`/`warn`/`error` và `group`/`groupEnd` do
  engine cài, mỗi dòng đi tới host thành message `console` có level.
- **Idle**: `wx.requestIdleCallback`/`wx.cancelIdleCallback` chạy trên timer có
  theo dõi, trả deadline 50 ms và tôn trọng `options.timeout`.
- **Realtime log**: `wx.getRealtimeLogManager` giữ bộ đệm 5 KiB/200 dòng, trả
  `getCurrentState`, gắn route qua `in`, nhận filter và `tag`; mỗi dòng đi tới
  device host thành message `realtimeLog` (không có backend WeChat).
- **WXML/Canvas**: selector query, intersection observer, canvas legacy + node,
  `toDataURL`, map/camera command; legacy `CanvasContext` có `arcTo`, `transform`,
  `setTransform` và `createPattern` (pattern đi qua handle `__qchatPattern`);
  `NodesRef.context` trả canvas/map context và `null` cho loại node không có;
  `Canvas.requestAnimationFrame`/`cancelAnimationFrame` chạy trên timer 16 ms;
  `Canvas.createPath2D` và `Path2D` ghi lệnh ở service rồi phát lại bằng
  `Path2D` thật của WebView khi `fill`/`stroke`/`clip` nhận path;
  `SelectorQuery.selectNode` là bí danh cũ của `select`;
  `wx.canvasGetImageData`/`wx.canvasPutImageData` truyền pixel base64 qua bridge,
  trả `Uint8ClampedArray` và kiểm tra đúng `width*height*4` byte;
  `Canvas.createImage` giữ handle ở service, WebView nạp ảnh thật rồi trả
  `{ width, height, src }`, `onload` bất đồng bộ và `drawImage` nhận handle;
  `Canvas.createImageData` dựng buffer thật ở service, `putImageData` gửi buffer
  base64 trong action queue và WebView dựng lại `ImageData` trước khi vẽ.
  `wx.createOffscreenCanvas` giữ một canvas tách rời trong WebView,
  `OffscreenCanvas.getContext`/`createImage` dùng chung bridge canvas và đường
  nạp ảnh của canvas trang;
  `TextNode.getBoxesForRange` đo layout thật của WebView bằng DOM `Range`, gộp
  các mảnh cùng dòng thành một hộp mỗi dòng và từ chối range ngoài văn bản.
- **Media**: `chooseImage`, `chooseMedia`, `scanCode`, `getLocation` ở tầng
  adapter (thiết bị thật vẫn chưa xác minh).

## 4. Sai lệch đã biết (không tô hồng)

| Sai lệch | Ảnh hưởng | Trạng thái |
| --- | --- | --- |
| Nav bar, tab bar cấp app và nền trang đã được WebView vẽ | `wx-navigation-bar`, `wx-tab-bar` và background dùng `view.chrome`; tab bar chỉ hiện trên trang khai báo | Đã xong; `getTabBar` (custom tab bar component) còn `MISSING` |
| `tabBar.custom: true` không vẽ tab bar host | App component phải tự vẽ; API tab bar trả `NAVIGATION_NO_TAB_BAR` | Cố ý, khớp WeChat |
| `wx.request` trả `RequestTask` thật | `abort`, `onHeadersReceived`/`offHeadersReceived`, `onChunkReceived`/`offChunkReceived` chạy ở Service Runtime và đi qua cầu nối HTTP của thiết bị (không `fetch()` của WebView); chunk chỉ khi `enableChunked` | `IMPLEMENTED`; cầu nối mới chạy loopback test, chưa chạy trên máy thật |
| Sáu API socket toàn cục cũ dùng `SocketTask` gần nhất | `wx.sendSocketMessage`, `wx.onSocketOpen`/`onSocketMessage`/`onSocketError`/`onSocketClose`, `wx.closeSocket`; gọi khi chưa có socket bị reject `API_INVALID_ARGUMENT` | `IMPLEMENTED`; chưa chạy trên máy thật |
| Download/Upload task thiếu `onHeadersReceived`, `off*` | Ứng dụng dựa vào header/progress nâng cao không chạy | Đã xong ở tầng runtime (header trước khi đọc body, `offProgressUpdate` gỡ listener); mới chạy loopback test |
| mDNS chỉ chạy trong mạng LAN thật | `lost` được suy ra sau hai vòng quét không thấy trả lời nên trễ vài giây; iOS cần quyền Local Network, Android cần multicast lock do hệ điều hành/plugin cấp | `IMPLEMENTED`; chưa chạy trên máy thật |
| CacheManager chỉ giữ cache trong bộ nhớ phiên | Weak network lấy từ một lần gọi `wx.getNetworkType` lúc tạo manager, host chưa đẩy thay đổi mạng giữa phiên; trên thiết bị Dart chưa trả `wx.getNetworkType` nên mode `weakNetwork` chạy như online, còn `always`/`none` vẫn đúng. Cache không ghi storage và không có giới hạn kích thước ngoài bộ nhớ engine | `IMPLEMENTED`; chưa chạy trên máy thật |
| `createInnerAudioContext`, `getFileSystemManager` ném `API_UNSUPPORTED` | Âm thanh và FS chưa dùng được | `MISSING` |
| Toast/loading đã được WebView vẽ | `wx.showToast`/`wx.hideToast`/`wx.showLoading`/`wx.hideLoading` đi qua `view.command` tag `overlay`; một page transition xoá overlay | Đã xong; chưa xác minh trên thiết bị |
| Modal/action sheet đã được WebView vẽ | `wx.showModal`/`wx.showActionSheet` chờ câu trả lời qua `__qchatViewCommand`; đóng sheet fail `API_CANCELLED`; page transition fail `VIEW_COMMAND_FAILED` | Đã xong; chưa xác minh trên thiết bị |
| Alert-before-unload chỉ chặn back, không chặn điều hướng tiến | `wx.enableAlertBeforeUnload` không hỏi khi `navigateTo`/`redirectTo`/`switchTab`/`reLaunch`; dialog dùng modal của WebView nên câu chữ nút là `OK`/`Cancel`, chưa khớp từng chữ với WeChat | Cố ý (WeChat cũng chỉ chặn rời trang); chưa xác minh trên thiết bị |
| Nút home nằm ở bên trái nav bar | WeChat vẽ "返回首页" trong capsule bên phải; QChat đặt cạnh nút back để nút back giữ nguyên chỗ, và chỉ hiện trên trang không phải trang đầu `app.json` | Cố ý về chỗ đặt; chưa xác minh trên thiết bị |
| Font chỉ nạp trong WebView | `wx.loadFontFace` chỉ nhận `scopes: ["webview"]` (native cần cache font của WeChat nên `API_UNSUPPORTED`), `global` được nhận nhưng font là toàn document, và nguồn remote phụ thuộc mạng của WebView | Cố ý cho phạm vi WebView-first; chưa xác minh trên thiết bị |
| `wx.exitMiniProgram` đóng màn hình Mini App của QChat | Trả về màn hình QChat đã mở app; chỉ nhận khi gọi trong tap handler như WeChat | Đã xong; chưa xác minh trên thiết bị |
| `onSaveExitState` chỉ khôi phục khi route trùng | `restartStrategy` (`homePageAndLatestPage`) chưa hỗ trợ nên QChat luôn mở trang entry; state lưu trong `exit-state.json` riêng nên `wx.clearStorage` không xoá, và chỉ giữ kết quả mới nhất | Cố ý cho phạm vi hiện tại; chưa xác minh trên thiết bị |
| `console` là console của engine, không phải devtools | Mỗi dòng cắt 500 ký tự/8 tham số, object in `[object Object]`, `group` chỉ thụt lề chứ không gấp lại được | Giới hạn của WebView-first; chưa xác minh trên thiết bị |
| `wx.requestIdleCallback` không phải idle thật | Service Runtime là script context nên callback chạy trên timer 1 ms với ngân sách cố định 50 ms; `timeRemaining()` là ước lượng, không phải đồng hồ rảnh của trình duyệt | Giới hạn của WebView-first; chưa xác minh trên thiết bị |
| Realtime log không có backend WeChat | Mỗi dòng tới device host rồi Dart `onLog`; filter là metadata gửi kèm chứ không lọc phía server; bộ đệm 5 KiB/200 dòng là bản sao giới hạn của WeChat, dòng vượt bị bỏ | Giới hạn của WebView-first; chưa xác minh trên thiết bị |
| Route event chỉ phát cho tuyến đã khai báo mà host thực thi | Một lần điều hướng bị host từ chối (sai URL, sai tab rule) không phát `onBeforeAppRoute`/`onAppRoute`; `openType` của lần mở đầu là `appLaunch`; `webviewId` lấy từ số của page id | Cố ý; ghi trong PROGRESS B |
| Dart host đã có cầu nối HTTP và WebSocket thật | Network đi qua `dart:io` với chính sách HTTPS/WSS, header cấm, timeout và trần 10 MiB; media/location vẫn là adapter Node hoặc `MISSING` trên thiết bị | `IMPLEMENTED`; mới chạy loopback test, chưa chạy trên máy thật |
| `createMediaQueryObserver` đọc cửa sổ thật của host | So khớp `min/maxWidth`, `min/maxHeight`, `width`, `height`, `orientation`; View Runtime báo `onResize` thì observer đánh giá lại và chỉ phát khi `matches` đổi | `VERIFIED`; chưa xác minh trên thiết bị |
| Canvas legacy pattern chỉ nhận nguồn ảnh dạng chuỗi | `createPattern` không nhận canvas/`ImageData`, và WebView không có `createPattern` thì action fail `CANVAS_UNSUPPORTED_METHOD` | Đã xong cho nguồn ảnh; chưa xác minh trên thiết bị |
| Batch storage chỉ atomic theo từng key | Lô lỗi giữa đường để lại các key đã ghi trước đó; async `wx.batchGetStorage` trả `{ errMsg: "batchGetStorage:ok", dataList }` vì WeChat không công bố payload, `dataList` theo thứ tự `keyList` và rỗng cho key thiếu | Cố ý; ghi trong PROGRESS B |
| `wx.getRendererUserAgent` trả nguyên văn UA của WebView | Không chuẩn hoá/không ghép thêm; WebView không có UserAgent thì `API_UNSUPPORTED`, reply thiếu chuỗi thì `API_FAILED`; promise trả chuỗi, invoke trả `{ userAgent }` | Đã ghi trong PROGRESS B |
| `NodesRef.context` chỉ có canvas legacy và map | Video/live-player/editor/selection không có component nên `context: null`; canvas thiếu `canvas-id`/`id` cũng null | Cố ý; ghi trong PROGRESS B |
| `Canvas.requestAnimationFrame` chạy trên timer 16 ms | Không đồng bộ vsync/repaint thật; timestamp là `Date.now()` lúc timer chạy, cancel của node chỉ huỷ id node đó đặt | Cố ý; ghi trong PROGRESS B |
| `Path2D` ghi lệnh ở service | Không nhận SVG path data, `addPath` sao chép lệnh chứ không nhận transform; WebView thiếu `Path2D` trả `CANVAS_UNSUPPORTED_METHOD` | Cố ý; ghi trong PROGRESS B |
| `wx.canvasGetImageData`/`wx.canvasPutImageData` truyền pixel base64 | Chỉ canvas legacy, buffer phải đúng `width*height*4`; WebView thiếu pixel API trả `CANVAS_UNSUPPORTED_METHOD` | Cố ý; ghi trong PROGRESS B |
| `Canvas.createImage` nạp ảnh ở WebView | Service không giải mã ảnh, chỉ biết width/height WebView báo; `onload` bất đồng bộ; `drawImage` gửi `src`; WebView thiếu `Image` trả `CANVAS_UNSUPPORTED_METHOD` | Cố ý; ghi trong PROGRESS B |
| `Canvas.createImageData` giữ buffer ở service | `putImageData` đi base64 trong action queue nên ảnh lớn hơn giới hạn message không gửi được một lần; `getImageData` vẫn không hỗ trợ vì là API đồng bộ và bitmap chỉ ở WebView | Cố ý; ghi trong PROGRESS B |
| `wx.createOffscreenCanvas` chỉ 2d | `type: "webgl"` trả `API_UNSUPPORTED`; canvas tách rời sống trong bộ nhớ view client của phiên trang, không phải canvas off-main-thread native; kích thước tối đa 16384 | Cố ý; ghi trong PROGRESS B |
| `TextNode.getBoxesForRange` đo bằng WebView | API Skyline-only nhưng QChat đo layout thật của WebView; node phải là `<text>` có id, offset tính theo UTF-16 trên các text node con, hộp theo toạ độ viewport; WebView thiếu `Range` trả `VIEW_TARGET_UNSUPPORTED` | Cố ý; ghi trong PROGRESS B |
| `wx.getDeviceBenchmarkInfo` không có cơ sở dữ liệu benchmark của WeChat | Chỉ trả số host đo trong `systemInfo` (`benchmarkLevel` 1-50, `modelLevel` 1/2/3); host không biết thì trả đúng giá trị "không rõ" -1/0, không bịa điểm | Cố ý; ghi trong PROGRESS B |
| `wx.preloadAssets` nạp tài nguyên ở WebView | Ảnh qua `<img>` không gắn cây trang, font qua `FontFace.load()` với family nội bộ và không thêm vào `document.fonts`; cầu nối giới hạn 1-50 mục, mỗi `src` tối đa 65536 ký tự, tổng 400 KiB; không chứng minh được cache được dùng lại; WebView thiếu `FontFace` trả `API_UNSUPPORTED` | Cố ý; ghi trong PROGRESS B |
| `wx.getUserCryptoManager().getRandomValues` chỉ nhận 262144 byte | WeChat cho tới 1048576 byte, nhưng reply view command giới hạn 512 KiB và base64 làm phình dữ liệu; QChat từ chối yêu cầu lớn hơn thay vì chia nhỏ hay trả thiếu byte. `getLatestUserKey` fail `API_UNSUPPORTED` vì cần dịch vụ user encryptkey của WeChat | Cố ý; ghi trong PROGRESS B |
| `wx.getApiCategory` luôn trả `"default"` | QChat chỉ có một context standalone; on/off change lưu listener nhưng không có browse-only/embedded/native-functionalized/chat-tool để chuyển sang, nên sự kiện không phát | Cố ý; ghi trong PROGRESS B |
| `wx.env.USER_DATA_PATH` là `wxfile://usr` nhưng chưa dùng được | Đường dẫn đúng hằng số WeChat, nhưng `wx.getFileSystemManager` chưa hỗ trợ nên chưa đọc/ghi được | Cố ý; ghi trong PROGRESS B |
| `wx.openAppAuthorizeSetting`/`wx.openSystemBluetoothSetting` | Cầu nối `MethodChannel('qchat/miniapp/system')` mở app details và Bluetooth settings trên Android; iOS mở `openSettingsURLString` và trả `API_UNSUPPORTED` cho Bluetooth vì iOS không có URL công khai. Kotlin/Swift/Dart đã viết nhưng chưa chạy trên máy thật | `IMPLEMENTED` (chờ thiết bị) |
| Ngắt âm thanh do host báo | Bốn listener `wx.on/offAudioInterruptionBegin/End` nhận luồng `audio_session` qua lệnh `audioInterruption`; chưa xác nhận trên Android/iOS thật | `IMPLEMENTED` (chờ thiết bị) |
| `wx.onLazyLoadError`/`offLazyLoadError` | Listener và hook `__qchatLazyLoadError` thật, nhưng QChat cài toàn bộ subpackage trong một bundle nên chưa có lazy loader phát sự kiện | `PARTIAL` |
| `wx.preloadWebview` | Phiên chỉ có một WebView đã tải trước, nên lời gọi xác nhận trạng thái thật thay vì tạo WebView thứ hai | `PARTIAL` |
| `wx.reportPerformance` cần backend giám sát | WeChat gửi số liệu hiệu năng tùy chỉnh tới backend của WeChat; QChat chưa có dịch vụ tương đương nên không triển khai và không trả success giả | `BLOCKED` `EXTERNAL_SERVICE_REQUIRED` |
| `wx.preDownloadSubpackage`/`onProgressUpdate` | Cả gói đã cài sẵn nên không có gì để tải trước và không thể báo tiến trình thật | `DEFERRED` (chờ pipeline tách gói) |
| `requestAnimationFrame` là timer 16 ms | Không đồng bộ theo vsync | Đã ghi trong PROGRESS B |
| Skyline (`wx.router`, `worklet`, `NodesRef.ref`, ...) | Không có renderer Skyline; `NodesRef.ref` chỉ có nghĩa trong worklet Skyline | `BLOCKED` `PLATFORM_LIMITATION` |
| API cửa sổ và PiP của WeChat PC | `setWindowSize`, window/parallel state và `checkIsPictureInPictureActive` chỉ có trên nền tảng desktop; QChat mobile không có cửa sổ để đổi kích thước hay đo PiP | `BLOCKED` `PLATFORM_LIMITATION` |
| Sự kiện capsule và font dựng sẵn của WeChat | Capsule đổi vị trí (Windows/HarmonyOS) và `loadBuiltInFontFace` cần tài nguyên do client WeChat cấp | `BLOCKED` `PLATFORM_LIMITATION` |
| `wx.restartMiniProgram` cần rebuild cả phiên | Host hiện chạy một `MiniAppServiceHost` và đóng engine khi dispose; restart thật phải dispose rồi dựng lại service engine và WebView với route đích, nên chưa có handler và không dùng `reLaunch` thay thế | `BLOCKED` `PLATFORM_LIMITATION` |
| Menu chia sẻ và chat WeChat | `showShareMenu`/`hideShareMenu`/`updateShareMenu`/`share*Message`/`onCopyUrl`/`getShareInfo` gắn với capsule, chat và share ticket của WeChat; QChat chưa có share sheet của hệ điều hành | `DEFERRED` (MASTER-PLAN 9.3/9.5) |
| Tính năng client WeChat không có dịch vụ tương đương | Chủ đề sticker, kênh hỏi đáp, thông tin thực danh, nửa màn hình, thanh ghim và menu dịch của client WeChat | `UNSUPPORTED` `EXTERNAL_SERVICE_REQUIRED` |
| Cập nhật client, plugin marketplace và referrer page | `wx.updateWeChatApp` cần client WeChat, `wx.getPluginUpdateManager` cần plugin marketplace của WeChat, `wx.postMessageToReferrerPage` cần một Mini Program khác mở QChat; cả ba fail `API_UNSUPPORTED` | `UNSUPPORTED` `EXTERNAL_SERVICE_REQUIRED` |

## 5. Regression

- `wx.removeTabBarBadge` và nhóm tab bar: test khẳng định API vắng mặt hoặc chạm
  host; một stub no-op sẽ làm test fail.
- Không có test nào bị xóa hay hạ tiêu chuẩn để CI xanh.
- `pnpm check:miniapp` fail nếu PROGRESS A/D lệch inventory JSON.

## 6. Kết luận

Runtime đã chứng minh 343/928 entry ở mức hành vi, 67 entry khác đã đi hết chuỗi
nhưng chờ xác minh thiết bị (`IMPLEMENTED`) và 22 entry `PARTIAL`. Phần lớn còn
lại là `MISSING` (334), tập trung ở Media, Thiết bị, Vị trí & File và Mạng —
những nhóm cần adapter host thật; 55 entry `BLOCKED` (Skyline, cửa sổ/PiP PC,
capsule, font dựng sẵn, restart phiên, backend hiệu năng, analytics/common config,
background fetch và dịch vụ user encryptkey của WeChat), 41 `UNSUPPORTED`
`EXTERNAL_SERVICE_REQUIRED` (dịch vụ client WeChat, cập nhật client, plugin
marketplace và referrer page) và 63 `DEFERRED` (thanh toán, share/chat WeChat,
preDownloadSubpackage, nhóm phase sau). PHASE 2, PHASE 3 và PHASE 5 đã đóng;
PHASE 4 đang mở: RequestTask, sáu API socket toàn cục cũ,
`createBufferURL`/`revokeBufferURL`, TCP/UDP, mDNS, CacheManager và
`on/offHeadersReceived` + `offProgressUpdate` của Upload/DownloadTask đã xong,
còn file system (background fetch và Analytics đã phân loại `BLOCKED` vì thiếu
dịch vụ nền tảng của QChat). `wx.reportPerformance` là `BLOCKED`
`EXTERNAL_SERVICE_REQUIRED` và `wx.restartMiniProgram` là `BLOCKED`
`PLATFORM_LIMITATION` vì host chưa có đường dispose rồi dựng lại cả service engine
và WebView. Báo cáo này không tuyên bố hoàn thành Phase 1–9; các phase chỉ đóng
khi không còn `MISSING` trong phạm vi của chúng.
