# QChat for Windows

Ứng dụng desktop Flutter dựng lại giao diện WeChat 4.0 trên Windows: rail icon bên
trái, sidebar hội thoại, vùng nội dung, cửa sổ Đăng nhập và Cài đặt riêng.

Đây là app độc lập trong monorepo (`apps/desktop`), không dùng chung code với
`apps/mobile`, nhưng **dùng chung server và tài khoản**: đăng nhập bằng QChat ID
hoặc email + mật khẩu, sau đó hội thoại, liên hệ và tin nhắn được tải từ API thật
(`https://chat.nguyenphuquyet.online/api`).

Toàn bộ UI do QChat tự vẽ: không `MaterialApp`, không widget Material, không
Google Fonts. `uses-material-design: false` trong `pubspec.yaml`.

## Chạy

Yêu cầu: Flutter 3.47.x và Visual Studio 2022 với workload **Desktop development
with C++** (Flutter Windows bắt buộc để biên dịch runner).

```powershell
cd apps/desktop
flutter pub get
flutter run -d windows
```

Nếu máy chưa có Visual Studio, dùng workflow
`.github/workflows/desktop.yml`: GitHub Actions build bản release, chạy test và
xuất artifact `qchat-desktop-windows-<sha>` cùng ảnh chụp giao diện.

## Kết nối server

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `QCHAT_API_URL` | `https://chat.nguyenphuquyet.online/api` | Base URL của API (dart-define hoặc biến môi trường) |
| `QCHAT_GLASS` | tắt | Đặt `on` để thử Mica/acrylic sau shell |

```powershell
flutter run -d windows --dart-define=QCHAT_API_URL=http://localhost:3000/api
# Bản release cũng đọc biến môi trường cùng tên:
$env:QCHAT_API_URL="http://localhost:3000/api"; .\qchat_desktop.exe
```

- `lib/data/qchat_api.dart` là client `dart:io HttpClient`: `POST /auth/login`,
  `POST /auth/refresh`, `POST /auth/logout`, `GET /users/me`, `GET /friends`,
  `GET /conversations`, `GET/POST /conversations/:id/messages`,
  `POST /conversations/:id/read`, `DELETE /conversations/:id/history`.
- Access token + refresh token + userId lưu bằng `shared_preferences`. Khi khởi
  động, `QChatApi.restore()` đổi refresh token lấy access token mới; request nào
  bị 401 sẽ refresh một lần rồi gửi lại. Token bị thu hồi thì app hiện banner
  *session expired* và quay về cửa sổ đăng nhập.
- `AppModel` poll mỗi 5 giây: danh sách hội thoại + tin nhắn mới của hội thoại
  đang mở; profile và danh sách bạn bè làm mới mỗi phút. Gửi tin nhắn là optimistic
  rồi đối chiếu với bản ghi server (idempotency bằng `clientId` UUID v4).
- QR trên màn hình đăng nhập chỉ là hình minh hoạ: server chưa có luồng phê duyệt
  bằng điện thoại, nên desktop đăng nhập bằng tài khoản/mật khẩu.

Nền cửa sổ mặc định **đục** để không nhìn xuyên qua desktop. Mica chỉ bật khi có
`QCHAT_GLASS=on`; nếu driver GPU không composite được backdrop, cửa sổ sẽ trong
suốt nên đừng bật mặc định.

## Kiểm tra

```powershell
flutter analyze
flutter test
```

`test/widget_test.dart` dựng shell ở 1200×760, đi qua cả bốn mục (Chats,
Contacts, Favorites, Discover), dựng cửa sổ Settings và Login, kiểm tra form đăng
nhập gửi đúng tài khoản/mật khẩu và hiện lỗi khi server từ chối.

`test/qchat_api_test.dart` chạy một HTTP server loopback và kiểm tra toàn bộ lớp
mạng: đăng nhập, lưu token, refresh khi 401, `/users/me`, `/friends`,
`/conversations`, tải và gửi tin nhắn, cùng mã lỗi `INVALID_CREDENTIALS`.

`test/screenshot_test.dart` render giao diện ra PNG (dùng font Segoe UI và
Microsoft YaHei của Windows):

```powershell
flutter test test/screenshot_test.dart --update-goldens
```

Ảnh nằm trong `test/goldens/`:

| Tệp | Nội dung |
| --- | --- |
| `shell_light.png` | cửa sổ chính, theme sáng |
| `shell_dark.png` | cửa sổ chính, theme tối |
| `settings_light.png` | cửa sổ Cài đặt |
| `login_light.png` | cửa sổ đăng nhập tài khoản/mật khẩu |

Đây là công cụ soát giao diện, không phải golden test so sánh pixel trong CI:
workflow luôn render lại và upload ảnh.

## Cấu trúc

```
lib/
  main.dart                     đọc tham số cửa sổ, khôi phục phiên, bootstrap AppModel
  app/qchat_app.dart            gốc một cửa sổ native, scope AppModel
  core/design/                  design system QChat (widget, icon, mark)
  core/theme/                   bảng màu và QChatTheme
  core/window/                  Mica/acrylic, tạo cửa sổ, kênh settings
  data/qchat_api.dart           client REST + token
  data/app_model.dart           trạng thái UI, đồng bộ server, poll
  data/demo_data.dart           dữ liệu demo cho favorites/discover
  features/shell/               rail + sidebar + nội dung, title bar
  features/chats|contacts|
           favorites|discover/  các màn hình
  features/settings/            cửa sổ Cài đặt riêng
  features/login/               cửa sổ đăng nhập tài khoản/mật khẩu
```

### Cửa sổ và đồng bộ

- `desktop_multi_window` tạo cửa sổ Settings/Login; mỗi cửa sổ có Flutter engine
  và `AppModel` riêng.
- `QChatWindowService` lo kích thước, Mica→acrylic→nền đặc, kéo/thu nhỏ/phóng to.
- Cài đặt trong cửa sổ Settings gửi JSON qua `QChatSettingsChannel`; cửa sổ chính
  áp dụng ngay (theme, cỡ chữ, ngôn ngữ) và lưu bằng `shared_preferences`.
- Đăng xuất từ Settings gọi ngược về cửa sổ chính, xoá token và đưa cửa sổ về
  layout đăng nhập; đăng nhập khi khởi động ở chế độ cửa sổ Login sẽ nâng cấp
  chính cửa sổ đó thành cửa sổ chính.

### Dữ liệu

Chat, liên hệ, tin nhắn, Moments, Favorites, tìm kiếm và gian Mini App
(`/v1/store/apps`) đều lấy từ server. `data/demo_data.dart` chỉ còn dùng cho
Channels/Games, danh sách Mini Program mẫu khi không có `api`, và làm fixture
trong test; `AppModel` tạo với `api` sẽ bắt đầu với danh sách rỗng thay vì hộp
thư demo.

### Kênh Settings ↔ cửa sổ chính

`QChatSettingsChannel` có hai chiều:

- `apply` (JSON cài đặt), `logout`, `clearChats`: một chiều từ Settings về cửa sổ
  chính.
- `call(action, args)`: Settings hỏi cửa sổ chính (`profile`, `profile.update`,
  `avatar`, `password`, `sessions`, `session.revoke`, `blocks`, `unblock`) và
  nhận `Map` trả về. Cửa sổ Settings không giữ token, nên mọi thao tác cần tài
  khoản đều đi qua phiên của cửa sổ chính.

### Socket.io và phương tiện

- `data/qchat_socket.dart` nối socket.io tới origin của API (bỏ hậu tố `/api`),
  nghe tin nhắn, biên nhận, thu hồi, sự kiện hội thoại và cuộc gọi; polling 5
  giây vẫn chạy như lưới an toàn khi socket rơi.
- `data/qchat_api.dart` phủ toàn bộ REST: auth, hồ sơ/avatar/mật khẩu/phiên,
  bạn bè và lời mời, chặn, hội thoại/thành viên/hình nền, tin nhắn (gửi, thu hồi,
  chuyển tiếp, yêu thích, tìm kiếm), media upload-intent + PUT + complete,
  Moments, Favorites, `/search`, store Mini App và stickers (`/stickers`,
  `/stickers/used`, `/stickers/packs/:id/add`).

## Quy ước giao diện

- Không import `package:flutter/material.dart` trong `lib/`.
- Dùng `QChat*` trong `core/design/qchat_widgets.dart`; nếu thiếu control thì bổ
  sung widget vào design system, không rơi về Material.
- Chỉ phần tử bấm được mới có hover (`QChatPressable` tự bỏ hover khi không có
  callback). Nền hover lúc rảnh là chính màu hover ở alpha 0
  (`hover.withValues(alpha: 0)`), không dùng `QChatColors.transparent`, để
  `AnimatedContainer` không mờ xuyên qua đen — tránh nháy tối khi chuột vào/ra.
- Ảnh động/emoji lấy từ `assets/emoji/` (bộ WeChat), avatar demo trong
  `assets/avatars/`, logo ở `assets/branding.png`.
