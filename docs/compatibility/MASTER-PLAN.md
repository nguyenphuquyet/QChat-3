# QCHAT — MASTER WECHAT MINI PROGRAM RUNTIME IMPLEMENTATION
## PHASE-BASED EXECUTION PLAN — PHIÊN BẢN 2

Lưu file này vào repo tại `docs/compatibility/MASTER-PLAN.md` và coi đây là kế hoạch gốc duy nhất. Khi cần biết một entry thuộc phase nào, đọc file này và `docs/compatibility/PLAN-PHASE-MAP.json`, không suy ra từ thứ tự section.

## 0. TRẠNG THÁI HIỆN TẠI VÀ CÁCH TIẾP TỤC

Công việc đã chạy theo từng slice. Nhiều slice thuộc các phase khác nhau đã được làm xen kẽ. Không làm lại những gì đã có. Tiếp tục từ trạng thái hiện tại theo các quy tắc sau:

1. Tiến trình được theo dõi trong `docs/compatibility/PROGRESS.md` (xem mục 8). Đọc file này trước khi bắt đầu mỗi phiên.
2. Mỗi entry có trường `planPhase` lấy từ kế hoạch gốc (mục 5), không lấy từ tên phase tạm thời trong các báo cáo cũ.
3. Được phép làm một slice thuộc phase sau nếu nó độc lập về dependency, nhưng slice phải ghi đúng `planPhase` của nó, và việc đó không được dùng để tuyên bố phase nào đã xong.
4. Một phase chỉ được coi là đóng khi mọi entry có `planPhase` của phase đó đã có trạng thái cuối (mục 3).
5. Làm liên tục, không dừng phiên để hỏi. Quyết định chưa có câu trả lời của chủ dự án thì áp dụng mặc định ở mục 9 và ghi vào `PROGRESS.md`.

## 1. MỤC TIÊU

Triển khai toàn bộ các API, hàm, lớp, sự kiện, manager và chức năng trong inventory:

`wechat_miniprogram_runtime_functions_full.md`

Đây là nguồn đầu vào chính thức của nhiệm vụ. Inventory hiện có 928 entry. Base library được ghim ở v3.18.1 (ADR 005).

Mục tiêu là đưa QChat đến mức tương thích WeChat Mini Program thực tế: API không chỉ tồn tại mà phải thực hiện đúng hành vi, có kết quả, callback, Promise, event, quyền truy cập, xử lý lỗi và tích hợp với hệ thống thật.

Không được:
- Chỉ tạo khai báo TypeScript.
- Chỉ đăng ký API vào registry.
- Tạo hàm rỗng hoặc mock.
- Trả về thành công giả.
- Bỏ qua API khó.
- Tự ý xóa hoặc rút gọn inventory.
- Chỉnh sửa Mini App mẫu để che giấu lỗi runtime.
- Tạo hệ thống runtime, navigation hoặc bridge thứ hai.

## 2. KIẾN TRÚC BẮT BUỘC

Trước khi sửa code, kiểm tra kiến trúc thực tế trong repository.

Giữ nguyên nguyên tắc WebView-first:

`WXML → DOM → WXSS → CSS → System WebView`

- Android: sử dụng Android WebView hiện có.
- iOS: sử dụng WKWebView hiện có.
- QChat dùng full WebView cho màn hình Mini App. Native chỉ đảm nhiệm host, quyền truy cập thiết bị, dịch vụ hệ thống và bridge.
- Không chuyển việc render Mini App sang Flutter, Compose hoặc SwiftUI.
- Không tạo engine render thứ hai.
- Không tạo navigation stack thứ hai.
- Không tạo API registry hoặc bridge trùng lặp.

**Giao diện bao quanh trang.** WeChat Mini Program không full màn hình: có thanh điều hướng ở trên và thanh tab ở dưới (nếu `app.json` khai báo `tabBar`). Trong QChat:
- Nav bar và tab bar được vẽ bằng DOM/CSS trong WebView, thuộc View Runtime, không dùng widget Flutter.
- Cấu hình lấy từ `app.json` (`window`, `tabBar`) và config từng trang (`navigationStyle`, `navigationBarTitleText`, `enablePullDownRefresh`...).
- `navigationStyle: "custom"` ẩn nav bar, giống WeChat.
- Trạng thái tab và nút back đọc từ page stack của engine hiện có.
- Giữ capsule ở vị trí hiện có, nav bar không được đè lên capsule.
- Toast, Modal, Loading và ActionSheet cũng ưu tiên vẽ trong WebView. Host native chỉ dùng cho phần thực sự cần hệ thống.

Việc host QChat đang không vẽ nav/tab bar là chưa làm, không phải giới hạn nền tảng. Không dùng `PLATFORM_LIMITATION` cho việc này.

Duy trì ranh giới:

**Service Runtime**
- App/Page/Component JavaScript.
- Runtime globals.
- Module loader.
- SDK API facade.
- API dispatch.
- Lifecycle và business logic.

**View Runtime**
- WXML/WXSS.
- DOM và sự kiện.
- WXS.
- Cập nhật giao diện, bao gồm nav bar và tab bar.
- Hành vi component trên WebView.

**Host Runtime**
- Android/iOS lifecycle.
- WebView và native bridge.
- Device capabilities.
- Permission.
- Platform services.

Phải tái sử dụng manager, registry, dispatcher, adapter và bridge hiện có nếu chúng đã đảm nhiệm đúng trách nhiệm.

## 3. QUẢN LÝ INVENTORY VÀ TRẠNG THÁI

Tạo và duy trì:

- `docs/compatibility/wechat-runtime-implementation-inventory.json`
- `docs/compatibility/WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md` (sinh tự động, không sửa tay)
- `docs/compatibility/PLAN-PHASE-MAP.json` (ánh xạ entry/subsection sang `planPhase`)
- `docs/compatibility/PROGRESS.md`

Mỗi mục trong file nguồn phải có một bản ghi riêng, giữ nguyên:
- Tên ban đầu.
- Category và subsection.
- Mô tả.
- Version nếu có.
- Loại entry.
- `planPhase`.
- Trạng thái.
- File triển khai.
- Test liên quan.
- Giới hạn, `blockerReason` và `unblockCondition` nếu có.

Phân loại nguồn:
- `OFFICIAL_VERIFIED`
- `OFFICIAL_VERSION_DEPENDENT`
- `SUPPLEMENTAL_VERIFIED`
- `INTERNAL_RUNTIME_MECHANISM`
- `UNVERIFIED`
- `NOT_APPLICABLE`

Trạng thái triển khai và ý nghĩa:

- `VERIFIED`: có behavioral test chứng minh hành vi.
- `IMPLEMENTED`: có implementation thật đi hết chuỗi, nhưng phần cần thiết bị thật chưa được kiểm chứng (ví dụ native chỉ compile trong CI).
- `PARTIAL`: làm được một phần, ghi rõ phần thiếu.
- `MISSING`: chưa làm và chưa phân loại. **Không phải trạng thái cuối.**
- `BLOCKED`: thiếu điều kiện nằm ngoài tầm của dự án: cần thiết bị thật để xác minh (`HARDWARE_REQUIRED`), cần credential hoặc dịch vụ bên thứ ba (`EXTERNAL_SERVICE_REQUIRED`), hoặc tính năng chỉ tồn tại ở runtime khác như Skyline (`PLATFORM_LIMITATION`). Bắt buộc có `blockerReason` và `unblockCondition`. Không dùng `BLOCKED` cho việc chưa làm, cho lựa chọn thiết kế, hay vì host chưa có khả năng cần thiết: trường hợp đó agent phải tự viết phần host (xem "Quy tắc khoảng trống host" bên dưới). Lý do `HOST_CAPABILITY_MISSING` không hợp lệ.
- `UNSUPPORTED`: ranh giới năng lực: phụ thuộc dịch vụ WeChat mà QChat không có, hoặc quyết định sản phẩm đã ghi. Device host trả `API_UNSUPPORTED`, không trả thành công giả.
- `DEFERRED`: hoãn có lộ trình theo quyết định của chủ dự án.
- `VERSION_DEPENDENT`: phụ thuộc phiên bản base library.
- `NOT_APPLICABLE`: không áp dụng (ví dụ API chỉ có trên PC, entry nguồn bị trùng tên).

Không được gộp các entry thành một bản ghi khiến mất khả năng truy vết.

Nếu nhiều API dùng chung implementation, có thể dùng chung code nhưng mỗi API vẫn phải có record và test phù hợp.

Các entry supplemental hoặc chưa xác minh phải được kiểm tra riêng, không tự động coi là API chính thức của WeChat.

**Kiểm tra phân loại trung thực.** Trước khi gán `BLOCKED` hoặc `UNSUPPORTED`, tự hỏi: lý do có nằm ngoài tầm kiểm soát của dự án không? Nếu chỉ vì kiến trúc hiện tại chưa làm, đó là `MISSING` và phải được làm.

**Quy tắc khoảng trống host.** Nếu một API cần khả năng host/native mà repo chưa có (ví dụ share sheet hệ điều hành, picker ảnh, mở tài liệu, transport mạng, xin quyền thiết bị) và khả năng đó làm được bằng API công khai của Android hoặc iOS, agent PHẢI tự viết phần host. Không được gắn `BLOCKED` hay `UNSUPPORTED` chỉ vì host chưa có.

Phần phải viết: code Kotlin/Swift, cầu nối Dart, dispatcher mapping, luồng xin quyền, xử lý lỗi và cleanup, cùng test cho từng lớp. Phần code host đã viết nhưng chưa chạy trên máy thật thì ghi `IMPLEMENTED`, không `VERIFIED`; chỉ phần xác minh trên máy thật mới là `BLOCKED` (`HARDWARE_REQUIRED`).

Ví dụ:
- `wx.shareFileMessage`, `wx.showShareMenu`: viết host share qua Android `Intent.ACTION_SEND` và iOS `UIActivityViewController`. Các đích riêng của WeChat (nhóm, timeline) vẫn `DEFERRED`.
- `wx.openDocument`: viết viewer Android `ACTION_VIEW`, iOS `UIDocumentInteractionController`.
- `wx.chooseImage`, `wx.chooseMedia`: viết picker native và trả về đường dẫn trong sandbox.
- `wx.request`, download, upload, socket: viết transport host và domain allowlist.
- Bluetooth, NFC, Wi-Fi: viết adapter và bridge Android/iOS; chỉ phần xác minh bằng thiết bị thật là `BLOCKED`.

Mọi entry hiện ghi `BLOCKED` với lý do `HOST_CAPABILITY_MISSING` (hoặc tương đương) phải được rà lại: đổi về `MISSING` và làm, trừ khi có lý do thuộc ba loại hợp lệ ở định nghĩa `BLOCKED`.

## 4. QUY TẮC THỰC THI

Mỗi slice (một nhóm API liên quan) phải:
1. Kiểm tra code hiện tại trước khi sửa.
2. Đối chiếu inventory với implementation.
3. Xác định dependency và file thực tế.
4. Triển khai vào đúng kiến trúc hiện có.
5. Viết behavioral tests.
6. Chạy test và regression liên quan.
7. Chạy lại inventory và `PROGRESS.md`, thêm một dòng vào phần B.
8. Kiểm tra không làm hỏng chức năng đã có.
9. Commit.

Một phase đóng khi:
- Mọi entry có `planPhase` của phase đó có trạng thái cuối.
- Build liên quan xanh và không còn regression chưa xử lý.
- Không có API đánh dấu hoàn thành mà thiếu implementation thật.
- Callback và Promise có kiểm thử.
- Blocker còn lại được ghi rõ kèm điều kiện gỡ.
- `PHASE-N-REPORT.md` được viết (xem mục 7).

Nếu một API phụ thuộc phần cứng, credential hoặc dịch vụ bên ngoài không có trong môi trường:
- Triển khai phần nội bộ có thể làm được.
- Viết test cho phần có thể kiểm chứng.
- Đánh dấu phần xác minh bên ngoài là `BLOCKED` kèm điều kiện gỡ.
- Không giả lập thành công để vượt qua test.

Nếu API chỉ thiếu khả năng host/native mà dự án tự viết được, đó không phải blocker: viết phần host theo "Quy tắc khoảng trống host" ở mục 3, rồi mới ghi phần xác minh máy thật là `BLOCKED`.

## 5. CÁC GIAI ĐOẠN VÀ ÁNH XẠ planPhase

Ánh xạ section nguồn sang phase (mức mặc định; ghi chi tiết theo subsection trong `PLAN-PHASE-MAP.json`):

| Section nguồn | planPhase |
| --- | --- |
| 0. Hàm toàn cục / framework | PHASE 1 |
| 1. Cơ bản | PHASE 2 |
| 2. Route | PHASE 3 |
| 3. Giao diện | PHASE 3 |
| 4. Mạng | PHASE 4 |
| 5. Thanh toán | PAYMENT (DEFERRED, không thuộc phase nào) |
| 6. Storage & Analytics | PHASE 4 |
| 7. Canvas | PHASE 5 |
| 8. Media | PHASE 6 |
| 9. Vị trí & File | Vị trí: PHASE 6; File: PHASE 4 |
| 10. Open API | PHASE 8 |
| 11. Thiết bị | PHASE 7 |
| 12. WXML & Third-party | WXML: PHASE 5; worker, plugin, ads, third-party: PHASE 8 |

Entry nào chưa chắc thì ghi `unknown` và liệt kê trong `PROGRESS.md`, không đoán.

### PHASE 0 — AUDIT, INVENTORY VÀ BASELINE (đã xong)

Giữ nguyên kết quả: inventory JSON, matrix, báo cáo kiến trúc và baseline. Chỉ cập nhật khi phát hiện sai sót.

### PHASE 1 — CORE JAVASCRIPT RUNTIME

Phạm vi:
- App, Page, Component, Behavior.
- getApp, getCurrentPages.
- require, require.async, requirePlugin và requirePlugin.async khi phù hợp.
- Timer APIs, requestAnimationFrame.
- Module loader, module cache, circular dependencies, module resolution, subpackage loading.
- Lifecycle, instance methods, component relations, observers.
- Runtime errors, context cleanup.

Kiểm thử: App launch, page registration, lifecycle ordering, component lifecycle, behavior composition, observer, module resolution, circular dependencies, module cache, subpackage loading, timer cleanup, runtime error propagation.

Điều kiện hoàn thành: có behavioral tests, lifecycle đúng thứ tự, không rò rỉ context hoặc timer, không có module chỉ khai báo mà không chạy.

### PHASE 2 — SDK FACADE, REGISTRY VÀ BASIC/SYSTEM API

Phạm vi: SDK facade, registry, dispatcher, callback và Promise infrastructure, Task objects, event subscriptions, Basic APIs, System APIs, Update APIs, application lifecycle events, route events, debug và logging, performance, subpackage APIs, cryptography.

Kiểm tra chuỗi: `SDK Declaration → Compiler → Runtime Facade → Registry → Dispatcher → Adapter → Host Bridge → Actual Operation`.

Kiểm thử: API exposure, validation tham số, giá trị mặc định, thứ tự callback, Promise resolve/reject, task event, lan truyền lỗi, hành vi API không hỗ trợ, xử lý version, cô lập runtime context.

Điều kiện hoàn thành: không có API chỉ tồn tại ở declaration hoặc registry, không mất callback, không có Promise bị treo.

### PHASE 3 — ROUTE, NAVIGATION, UI VÀ TABBAR

Route: navigateTo, redirectTo, switchTab, reLaunch, navigateBack, rewriteRoute, custom route, route builders, route context, EventChannel, điều hướng sang ứng dụng ngoài, referrer communication, các chức năng share liên quan.

UI: Toast, Modal, Loading, ActionSheet, NavigationBar, Background, TabBar, badge và red dot, cập nhật tab item, ẩn hiện TabBar, font loading, pull-down refresh, scroll APIs, animation, window information.

Bắt buộc:
- Tích hợp Navigation Engine hiện có, không tạo navigation stack thứ hai.
- Nav bar, tab bar và các thao tác trực quan phải cập nhật giao diện WebView thực tế (DOM trong View Runtime).
- Thứ tự gợi ý: nav bar, tab bar (kể cả `wx.removeTabBarBadge`), pull-down refresh, rồi `getWindowInfo`/`getSystemInfo`. Chiều cao khả dụng (`windowHeight`, `safeArea`, `statusBarHeight`) phải trừ chiều cao nav bar và tab bar, và `wx.getMenuButtonBoundingClientRect` phải khớp vị trí capsule.
- Skyline-only (`wx.worklet`, `wx.router`, `ScrollViewContext.*`) có thể giữ `BLOCKED` vì lý do runtime khác, không phải vì lý do full screen.

Kiểm thử: navigation stack, URL query, chuyển tab, lifecycle khi chuyển trang, EventChannel, lỗi điều hướng, điều hướng nhanh, cập nhật TabBar, Toast/Modal/ActionSheet, scroll và refresh, animation, cleanup khi unload. Test phải kiểm tra DOM thật trong view-web (phần tử xuất hiện, nội dung, màu, ẩn/hiện, badge), không chỉ kiểm tra API tồn tại.

### PHASE 4 — NETWORK, STORAGE VÀ FILE SYSTEM

Network: Request, Download, Upload, WebSocket, mDNS, TCP, UDP.

Storage: sync và async storage, remove, clear, storage information, background fetch, CacheManager, Analytics.

File: file system manager, read/write, file information, save/remove, directory operations, temporary files, file transfer, path normalization, permission behavior.

Kiểm thử: request thực tế, header/status/timeout, tiến trình download/upload, hủy, WebSocket lifecycle, lỗi socket, persistence sau restart, serialization, truy cập đồng thời, quota, đọc/ghi file, binary, bảo mật đường dẫn, dọn file tạm.

Điều kiện hoàn thành: không có response mạng giả, storage lưu và đọc thật, file API tuân thủ sandbox, callback/Promise/Task đúng contract.

### PHASE 5 — WXML QUERY, CANVAS VÀ RENDERING APIs

WXML: SelectorQuery, NodesRef, BoundingClientRect, ScrollOffset, node information, IntersectionObserver, MediaQueryObserver, các API WXML khác.

Canvas: Canvas, CanvasContext legacy, Path2D, drawing state, paths, shapes, text, images, gradients, patterns, transformations, clipping, pixel operations, save/restore, export PNG/JPEG, device pixel ratio, resize và lifecycle.

Bắt buộc: dùng DOM và Canvas của WebView, không tạo rendering engine thứ hai, không đánh dấu Canvas hoàn thành chỉ vì element xuất hiện.

Kiểm thử: selector trả node đúng, BoundingClientRect chính xác, ScrollOffset, intersection và media query observer, output vẽ thực tế, text/image/gradient, transform và clipping, export ảnh thật, resize và device pixel ratio.

### PHASE 6 — MEDIA, AUDIO, VIDEO, CAMERA, MAP VÀ LOCATION

Phạm vi: chọn, preview, thông tin, nén và lưu ảnh; chọn, preview và phát video; recording; audio playback, background audio, audio interruption; media contexts; map contexts, map events, markers, polylines, polygons, circles; location; camera; media lifecycle; permission handling.

Bắt buộc:
- Dùng WebView và host capabilities hiện có, xác định rõ phần nào WebView làm, phần nào cần native.
- Map provider phải có adapter architecture, không tuyên bố provider-backed nếu chỉ có fallback renderer.
- Phân biệt API chưa triển khai với tính năng thiết bị không hỗ trợ.

Điều kiện hoàn thành: kiểm tra được operation thực tế, thiết bị hoặc provider không có thì ghi `BLOCKED` rõ ràng, không trả dữ liệu thiết bị giả.

### PHASE 7 — DEVICE CAPABILITIES

Phạm vi: Bluetooth, Beacon, NFC, Wi-Fi, Calendar, Contacts, Battery, Clipboard, HCE, Network, Screen, Keyboard, Sensors và các device APIs khác.

Với từng API kiểm tra: SDK exposure, runtime registration, dispatcher mapping, adapter, host bridge, Android, iOS, permission flow, lifecycle, lan truyền kết quả và lỗi.

Kiểm thử: unit test adapter, host bridge integration, permission granted/denied, capability available/unavailable, lifecycle và cleanup, Android và iOS riêng.

Điều kiện hoàn thành: không đánh dấu hỗ trợ chỉ vì native compile, phân biệt rõ Android, iOS và thiết bị không hỗ trợ, không có fake capability result, thiếu thiết bị kiểm thử thì phần xác minh thực tế là `BLOCKED` (`HARDWARE_REQUIRED`) kèm điều kiện gỡ.

### PHASE 8 — OPEN API, WORKER, PLUGIN, ADS VÀ THIRD-PARTY

Phạm vi: Open API, account, authorization, sharing, user interaction, platform integration, worker lifecycle/messaging/error, third-party plugin resolution và API access, ads, các entry supplemental.

Với API phụ thuộc dịch vụ của WeChat: xác định đúng service dependency, kiểm tra có tương đương QChat không, triển khai hành vi tương thích nếu có thể, không giả vờ QChat có quyền vào hạ tầng tài khoản hoặc xã hội của WeChat, ghi rõ API nào cần dịch vụ ngoài.

Ads: chỉ tích hợp khi có provider thực tế, không tạo quảng cáo giả.

Kiểm thử: worker execution/message/termination/error, plugin resolution và dispatch, authorization, lỗi dịch vụ ngoài, ads provider nếu có.

### PHASE 9 — FINAL CONFORMANCE VÀ REAL MINI APP REGRESSION

Thực hiện: đối chiếu lại toàn bộ inventory, kiểm tra từng entry với implementation, nhất quán declaration và runtime, callback/Promise/Task/Event, API version, chạy toàn bộ unit/runtime integration/WebView integration/Android host/iOS host tests, chạy Mini App thật (có `tabBar` và `navigationStyle` khác nhau), regression chức năng cũ, log lỗi runtime, memory và resource cleanup, cập nhật báo cáo cuối.

Lệnh tối thiểu: `pnpm test:miniapp`, `pnpm typecheck`, `pnpm check:miniapp`, cộng mọi test Android/iOS/WebView/host hiện có.

Không được tuyên bố đã kiểm thử thiết bị vật lý nếu chỉ có Node tests hoặc CI build.

## 6. CÁC NHÓM HOÃN CÓ LỘ TRÌNH (`DEFERRED`)

Các API dưới đây CHƯA làm ở giai đoạn hiện tại nhưng CHẮC CHẮN có kế hoạch làm trong tương lai (không đánh dấu `UNSUPPORTED` vĩnh viễn).

Quy tắc:
1. Giữ trong inventory ở trạng thái `DEFERRED`, ghi chú: "Chưa làm ở hiện tại, có lộ trình triển khai trong tương lai". Đây là phạm vi được chủ dự án chủ động hoãn, không phải API đã hoàn thành hay lỗi kỹ thuật.
2. Không ưu tiên triển khai ở giai đoạn hiện tại, không yêu cầu credential hay merchant account, tuyệt đối không trả fake success.
3. Giữ chuẩn tên API, tham số và contract để sau này nối thẳng vào Runtime / Bridge / Host.
4. Không xóa entry khỏi inventory.

### 6.1 Nhóm Thanh toán
- `wx.verifyHKPaymentPassword`
- `wx.requestVirtualPayment`
- `wx.requestPluginPayment`
- `wx.requestPayment`
- `wx.requestOrderPayment`
- `wx.requestMerchantTransfer`
- `wx.requestCommonPayment`
- `wx.requestAppleSubscribeSign`
- `wx.openHKOfflinePayView`
- `wx.jumpToOfflinePay`
- `wx.createGlobalPayment`
- `GlobalPayment.abort`
- `GlobalPayment.openMethodPicker`
- `GlobalPayment.requestGlobalPayment`

Payment sẽ là một dự án riêng sau này. Không tự ý mở rộng phạm vi.

### 6.2 Nhóm Official Account / Channels / Live / Store / Sticker / Emoticon / Customer Service
- `wx.openOfficialAccountProfile`
- `wx.openOfficialAccountChat`
- `wx.openOfficialAccountArticle`
- `wx.shareToOfficialAccount`
- `wx.openChannelsUserProfile`
- `wx.openChannelsActivity`
- `wx.openChannelsLive`
- `wx.openChannelsEvent`
- `wx.getChannelsLiveInfo`
- `wx.getChannelsLiveNoticeInfo`
- `wx.reserveChannelsLive`
- `wx.openStoreCouponDetail`
- `wx.openStoreOrderDetail`
- `wx.openBusinessView`
- `wx.openSingleStickerView`
- `wx.openStickerIPView`
- `wx.openStickerSetView`
- `wx.openEmoticon`
- `wx.openCustomerServiceChat`

### 6.3 Nhóm Chat Tool / WeChat Group / WeRun / Mini Program social & private message
- `wx.shareVideoToGroup`
- `wx.shareImageToGroup`
- `wx.shareFileToGroup`
- `wx.shareEmojiToGroup`
- `wx.shareAppMessageToGroup`
- `wx.selectGroupMembers`
- `wx.openChatTool`
- `wx.notifyGroupMembers`
- `wx.getChatToolInfo`
- `wx.enterChatToolMode`
- `wx.authPrivateMessage`
- `wx.shareToWeRun`
- `wx.getWeRunData`
- `wx.getGroupEnterInfo`
- `wx.getGameClubData`
- `wx.postMessageToReferrerMiniProgram`

## 7. QUY TẮC KIỂM THỬ, CHẤT LƯỢNG VÀ BÁO CÁO

Mỗi API được đánh giá theo chuỗi:

`SDK Declaration → Compiler → Runtime Facade → Registry → Dispatcher → Adapter → Host Bridge → Actual Operation`

Một API không được tính là `IMPLEMENTED` nếu: chỉ có declaration; chỉ có registry entry; handler không thực hiện operation; callback không chạy; Promise không settle; task/event không hoạt động; kết quả mất qua bridge; không xử lý permission; không có error handling; không cleanup khi cần.

Một API chỉ được `VERIFIED` khi có behavioral test đủ chứng minh hành vi. Phần chỉ kiểm chứng được trên máy thật (bàn phím, cảm biến, pixel thật...) giữ `IMPLEMENTED`.

Cấm: empty functions, fake success, no-op event handlers, empty manager objects, test chỉ kiểm tra `typeof api === "function"`, xóa test lỗi để CI xanh, hạ tiêu chuẩn test, bỏ qua regression.

Dùng `wx.removeTabBarBadge` làm regression case và kiểm tra các API liên quan có cùng kiểu lỗi.

**Báo cáo phase.** `docs/compatibility/phases/PHASE-N-REPORT.md` chỉ viết khi đóng phase N. Slice trong lúc làm chỉ ghi vào `PROGRESS.md`, không chèn thêm vào báo cáo phase. Mỗi báo cáo gồm:

1. Phạm vi đã xử lý.
2. API inventory thuộc phase (theo `planPhase`).
3. Số lượng theo từng trạng thái: VERIFIED, IMPLEMENTED, PARTIAL, MISSING, BLOCKED, UNSUPPORTED, VERSION_DEPENDENT, DEFERRED, NOT_APPLICABLE.
4. File đã thay đổi.
5. Test đã thêm và test đã chạy.
6. Kết quả build.
7. Regression phát hiện.
8. Blocker còn lại kèm điều kiện gỡ.
9. Việc cần làm trước phase tiếp theo.

Số liệu lấy từ JSON bằng script, không ước lượng.

## 8. THEO DÕI TIẾN TRÌNH

`docs/compatibility/PROGRESS.md` gồm 4 phần:

- **A. Tổng quan** do `scripts/build-progress.mjs` sinh từ JSON: tổng theo trạng thái, theo section, theo `planPhase`, kèm ngày và commit hash. Không sửa tay.
- **B. Nhật ký slice**, mới nhất ở trên, mỗi slice một dòng: ngày, commit, slice, `planPhase`, số dòng chuyển trạng thái (từ → sang), test đã chạy, limitation. Thiếu dữ liệu thì ghi "không rõ", không bịa.
- **C. Quyết định đang chờ chủ dự án**, mỗi quyết định có câu hỏi, lựa chọn và mặc định đang áp dụng (mục 9).
- **D. Blocker còn lại**, sinh từ JSON: API, trạng thái, `blockerReason`, `unblockCondition`. Không viết tay.

Quy tắc:
- Sau mỗi slice, trước khi commit: chạy `scripts/build-wechat-inventory.mjs` rồi `scripts/build-progress.mjs`, thêm một dòng vào phần B.
- `pnpm check:miniapp` phải fail nếu phần A hoặc D lệch JSON.
- Đang làm dở thì ghi trạng thái "in progress" và việc tiếp theo vào phần B để phiên sau biết bắt đầu từ đâu.
- Danh sách "chưa có trạng thái cuối" (entry còn `MISSING`) được liệt kê riêng theo `planPhase`.

## 9. QUYẾT ĐỊNH MẶC ĐỊNH (chủ dự án có thể đổi sau)

Áp dụng ngay, không dừng chờ trả lời. Đổi bằng cách sửa override, chạy lại inventory/progress và ghi một dòng ở phần B.

1. `wx.router` và các Skyline-only: `BLOCKED` với lý do `PLATFORM_LIMITATION` (route builder Skyline không tồn tại trong WebView-first). Không dùng `HOST_CAPABILITY_MISSING`. Không thêm router thứ hai.
2. `wx.navigateToMiniProgram`, `wx.navigateBackMiniProgram`, `wx.openEmbeddedMiniProgram`: `UNSUPPORTED` với `EXTERNAL_SERVICE_REQUIRED` (cần catalog Mini Program và session stack do host sở hữu). Host trả `API_UNSUPPORTED`.
3. Các API share còn lại (`wx.showShareMenu`, `wx.updateShareMenu`, `wx.onCopyUrl`...): giữ phân loại hiện tại. Share sheet do hệ điều hành làm được thì triển khai.
4. Nhóm account, privacy, subscription, card, invoice, identity, advertising (`UNSUPPORTED`, `EXTERNAL_SERVICE_REQUIRED`): giữ nguyên cho đến khi có dịch vụ thay thế ghi trong phần D, không đổi sang `DEFERRED` nếu chưa có roadmap.
5. `onShareTimeline`, `onAddToFavorites`: `DEFERRED` cùng nhóm WeChat-exclusive.
6. Nav bar, tab bar, pull-down: không `BLOCKED`. Triển khai trong WebView ở PHASE 3 (mục 2).
7. Đánh số phase: dùng `planPhase` của kế hoạch này, không dùng tên phase tạm thời trong báo cáo cũ.
8. `wx-compat-test/` và file đánh giá Markdown chưa được theo dõi trong repo: không đụng, không commit.

## 10. DELIVERABLES CUỐI CÙNG

Tạo hoặc cập nhật:

- `docs/compatibility/MASTER-PLAN.md`
- `docs/compatibility/PLAN-PHASE-MAP.json`
- `docs/compatibility/PROGRESS.md`
- `docs/compatibility/wechat-runtime-implementation-inventory.json`
- `docs/compatibility/WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md`
- `docs/compatibility/phases/PHASE-0-REPORT.md` đến `PHASE-9-REPORT.md`
- `docs/runtime/WECHAT-GLOBAL-RUNTIME.md`
- `docs/runtime/WECHAT-API-IMPLEMENTATION.md`
- `docs/runtime/WECHAT-HOST-CAPABILITY-IMPLEMENTATION.md`
- `docs/runtime/WECHAT-RUNTIME-CONFORMANCE-REPORT.md`
- `STATUS.md`

Không ghi đè tài liệu hiện có một cách thiếu kiểm soát. Kiểm tra trước khi cập nhật và giữ lại thông tin lịch sử còn giá trị.

## 11. FINAL ACCEPTANCE

Nhiệm vụ chỉ hoàn thành khi:

- Mọi entry trong inventory có record và `planPhase`.
- Không còn entry `MISSING`. Mọi entry có trạng thái cuối rõ ràng.
- Mọi `BLOCKED` có `blockerReason` và `unblockCondition` thuộc ba loại hợp lệ (`HARDWARE_REQUIRED`, `EXTERNAL_SERVICE_REQUIRED`, `PLATFORM_LIMITATION`). Không còn entry nào bị chặn chỉ vì host chưa có khả năng mà dự án tự viết được.
- Payment và các nhóm ở mục 6 là `DEFERRED`.
- API có thể triển khai đã có implementation thực tế và behavioral tests.
- Callback, Promise, Task và Event hoạt động đúng.
- WebView rendering vẫn là kiến trúc chính, nav bar và tab bar nằm trong WebView.
- Android/iOS bridge được kiểm chứng trong phạm vi môi trường có thể kiểm thử.
- Không có fake success và không có regression chưa xử lý.
- Báo cáo và `PROGRESS.md` khớp với inventory.
- Các blocker còn lại được trình bày trung thực.

## 12. EXECUTION RULE

Tiếp tục từ trạng thái hiện tại trong `PROGRESS.md`, theo thứ tự `planPhase`. Việc đầu tiên của lượt này:

1. Lưu file này vào repo, tạo `PLAN-PHASE-MAP.json` và sửa `planPhase` trong inventory và `PROGRESS.md`.
2. Áp dụng các mặc định ở mục 9 vào JSON kèm test hành vi (host trả `API_UNSUPPORTED`, không fake success).
3. Hoàn tác phân loại `BLOCKED` sai của nhóm Giao diện (nav bar, tab bar, pull-down) về `MISSING` và làm ở PHASE 3.
4. Rà lại mọi entry `BLOCKED` hoặc `MISSING` có lý do `HOST_CAPABILITY_MISSING` (ví dụ `wx.request`/socket, `wx.chooseImage`/`wx.chooseMedia`, `wx.openDocument`, các API thiết bị): đổi về `MISSING` và viết phần host theo "Quy tắc khoảng trống host", trừ khi có lý do hợp lệ.
5. Làm `wx.rewriteRoute`, rồi đóng các phase theo thứ tự.

Không nhảy cóc giai đoạn chỉ để tăng số lượng API được đánh dấu hoàn thành. Làm slice độc lập ở phase sau chỉ khi đúng điều kiện mục 0.

Không dừng lại sau khi hoàn thành core runtime hoặc common APIs. Tiếp tục toàn bộ phạm vi được giao. Chỉ dừng khi gặp lỗi build hoặc regression không tự xử lý được, hoặc cần credential hay thiết bị mà môi trường không có. Khi đó ghi vào phần D và chuyển sang phần độc lập tiếp theo, không dừng cả phiên.

Khi kết thúc mỗi phase: chạy test, cập nhật inventory, viết báo cáo phase, kiểm tra điều kiện đóng phase. Commit theo quy trình hiện có của repository; không tạo commit nếu quy trình dự án không cho phép.

**FINAL OBJECTIVE:** QChat phải triển khai đầy đủ các API WeChat Mini Program có thể áp dụng trong phạm vi đã giao, theo từng giai đoạn có kiểm chứng, giữ kiến trúc WebView-first, có behavioral tests, và báo cáo chính xác mọi giới hạn còn lại.
