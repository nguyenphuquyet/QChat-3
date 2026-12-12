# QChat for Windows

Ứng dụng desktop Flutter dựng lại giao diện WeChat 4.0 trên Windows: rail icon bên
trái, sidebar hội thoại, vùng nội dung, cửa sổ Đăng nhập và Cài đặt riêng, hiệu ứng
Mica của Windows 11 (acrylic/fallback cho Windows 10).

Đây là app độc lập trong monorepo (`apps/desktop`), không dùng chung code với
`apps/mobile`. Toàn bộ UI do QChat tự vẽ: không `MaterialApp`, không widget
Material, không Google Fonts. `uses-material-design: false` trong `pubspec.yaml`.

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

## Kiểm tra

```powershell
flutter analyze
flutter test
```

`test/widget_test.dart` dựng shell ở 1200×760, đi qua cả bốn mục (Chats,
Contacts, Favorites, Discover), rồi dựng cửa sổ Settings và Login để bắt lỗi
layout/assertion.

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
| `login_light.png` | cửa sổ đăng nhập QR |

Đây là công cụ soát giao diện, không phải golden test so sánh pixel trong CI:
workflow luôn render lại và upload ảnh.

## Cấu trúc

```
lib/
  main.dart                     đọc tham số cửa sổ, bootstrap AppModel
  app/qchat_app.dart            gốc một cửa sổ native, scope AppModel
  core/design/                  design system QChat (widget, icon, mark)
  core/theme/                   bảng màu và QChatTheme
  core/window/                  Mica/acrylic, tạo cửa sổ, kênh settings
  data/                         AppModel + dữ liệu demo
  features/shell/               rail + sidebar + nội dung, title bar
  features/chats|contacts|
           favorites|discover/  các màn hình
  features/settings/            cửa sổ Cài đặt riêng
  features/login/               cửa sổ đăng nhập QR riêng
```

### Cửa sổ và đồng bộ

- `desktop_multi_window` tạo cửa sổ Settings/Login; mỗi cửa sổ có Flutter engine
  và `AppModel` riêng.
- `QChatWindowService` lo kích thước, Mica→acrylic→nền đặc, kéo/thu nhỏ/phóng to.
- Cài đặt trong cửa sổ Settings gửi JSON qua `QChatSettingsChannel`; cửa sổ chính
  áp dụng ngay (theme, cỡ chữ, ngôn ngữ) và lưu bằng `shared_preferences`.
- Đăng xuất từ Settings gọi ngược về cửa sổ chính; đăng nhập khi khởi động ở chế
  độ cửa sổ Login sẽ nâng cấp chính cửa sổ đó thành cửa sổ chính.

### Dữ liệu demo

`data/demo_data.dart` chứa hội thoại, liên hệ, favorites, mini program, moments,
channels. Thay lớp này bằng repository thật là đủ để nối backend; UI chỉ đọc
`AppModel`.

## Quy ước giao diện

- Không import `package:flutter/material.dart` trong `lib/`.
- Dùng `QChat*` trong `core/design/qchat_widgets.dart`; nếu thiếu control thì bổ
  sung widget vào design system, không rơi về Material.
- Ảnh động/emoji lấy từ `assets/emoji/` (bộ WeChat), avatar demo trong
  `assets/avatars/`, logo ở `assets/branding.png`.
