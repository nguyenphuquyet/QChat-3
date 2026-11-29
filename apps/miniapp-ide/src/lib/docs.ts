// In-app developer documentation for QChat Mini App Studio.
//
// The "studio" group is authored here in Vietnamese and tracks the current
// source. The "miniapp" group is the real repository documentation, imported as
// raw strings so the IDE and the repo can never drift apart. This module is
// deliberately free of React imports: it is plain data.
import miniappsRaw from "../../../../docs/MINIAPPS.md?raw";
import guideRaw from "../../../../docs/MINIAPP-DEVELOPER-GUIDE.md?raw";
import architectureRaw from "../../../../docs/ARCHITECTURE.md?raw";
import deploymentRaw from "../../../../docs/DEPLOYMENT.md?raw";

export interface DocSection {
  id: string;
  title: string;
  summary: string;
  content: string;
}

export interface DocGroup {
  id: "studio" | "miniapp";
  titleKey: string;
  sections: DocSection[];
}

const STUDIO_OVERVIEW = `QChat Mini App Studio (\`apps/miniapp-ide\`, gói \`@qchat/miniapp-ide\`) là IDE desktop để viết, build và kiểm tra mini app WXML của QChat. Một dự án là thư mục đúng chuẩn gói (\`app.json\`, \`app.js\`, \`app.wxss\`, \`pages/…\`); Studio build bằng chính compiler của nền tảng (\`@qchat/miniapp-compiler\`), không có pipeline riêng và không có bước biên dịch lại nào khác.

## Kiến trúc

| Lớp | Công nghệ | Nhiệm vụ |
| --- | --- | --- |
| Vỏ desktop | Tauri 2 (Rust) | Cửa sổ không viền, lệnh filesystem, chạy sidecar build, timeout và huỷ |
| Giao diện | React 19 + Vite 8 + TypeScript | Explorer, tab Monaco, panel build, hộp thoại |
| Trình soạn thảo | Monaco Editor 0.57 | WXML, WXSS, WXS, JS/TS/JSON; danh mục ngôn ngữ sinh từ contracts |
| Trạng thái | Zustand 5 | \`useStudio\` — một store duy nhất, persist vào \`localStorage\` |
| Build | \`@qchat/miniapp-compiler\` trong sidecar Node (\`sidecar/build.ts\`) | Phân tích WXML/WXSS/WXS/JS, ghi \`view.json\`, \`manifest.json\`, \`.qxpkg\` chưa ký |
| Simulator | \`@qchat/miniapp-service-runtime\` + \`@qchat/miniapp-view-web\` (\`sidecar/simulate.ts\`) | Chạy Service Runtime trong Node và View Runtime trong iframe cùng origin, nối bằng đúng bridge envelope của thiết bị |

Luồng dữ liệu một chiều: React gọi \`lib/api.ts\` → \`invoke\` lệnh Rust → Rust chạy \`node build.mjs ...\` → sidecar in **một dòng JSON** → store cập nhật panel, chẩn đoán thành marker Monaco. Simulator dùng kênh thứ hai: Rust giữ tiến trình \`simulate.mjs\`, chuyển từng dòng JSON giữa nó và React, còn React chuyển tiếp message giữa sidecar và iframe.

## Cây thư mục source

\`\`\`text
apps/miniapp-ide/
  sidecar/build.ts          entry sidecar: compiler → view.json, manifest.json, .qxpkg
  sidecar/simulate.ts       entry sidecar: Service Runtime + WXML compiler, JSON-line stdin/stdout
  src/
    App.tsx                 khung ứng dụng, phím tắt, vòng poll đồng bộ
    components/             ActivityBar, Sidebar, EditorArea, BottomPanel, SimulatorPanel, hộp thoại
    lib/
      api.ts                cầu nối Tauri (invoke, chọn tệp, mở URL)
      store.ts              store Zustand: dự án, tab, log, build, artifact, quyền
      miniapp-project.ts    đọc/ghi app.json và .qchat/project.json (appId, projectId, permissions)
      language-data.ts      tag/thuộc tính/sự kiện/directive lấy từ contracts
      monaco.ts             đăng ký WXML/WXSS/WXS, completion, marker chẩn đoán
      i18n.ts, useI18n.ts   đa ngôn ngữ, tiếng Việt mặc định
      utils.ts
  src-tauri/
    src/lib.rs              lệnh Rust, sidecar build, simulator, vòng đời qapp dev (legacy)
    tauri.conf.json         cấu hình cửa sổ, bundle và NSIS
    icons/                  icon.ico, icon.icns và các PNG
  public/simulator/         qchat-view.js + qchat-components.js + index.html (sinh khi build)
  scripts/prepare-sidecar.mjs    đóng gói build.mjs và simulate.mjs bằng esbuild (+ Node tuỳ chọn)
  scripts/prepare-simulator.mjs  chép view bundle và viết tài liệu iframe của Simulator
  scripts/prepare-cli.mjs        legacy: CLI qapp cho dự án TSX cũ
  scripts/generate-icons.py      tạo icon.ico/icns/png từ một ảnh PNG gốc
\`\`\`

## Store chính (\`src/lib/store.ts\`)

- Vòng đời dự án: \`bootstrap\`, \`detect\`, \`openProject\`, \`closeProject\`, \`refreshTree\`, \`refreshArtifacts\`.
- Tệp và tab: \`openFile\`, \`setActive\`, \`updateTab\`, \`saveFile\`, \`saveActive\`, \`closeTab\`, \`createEntry\`, \`renameEntry\`, \`deleteEntry\`.
- Build và kiểm tra: \`buildProject\`, \`cancelBuild\`, \`runTests\`, \`validateArtifact\`, \`inspectArtifact\`, \`startDev\`, \`stopDev\`, \`runTerminal\`.
- Dự án WXML: \`saveProjectPermissions\` ghi \`permissions\` vào \`.qchat/project.json\`; lần build kế tiếp đưa danh sách đó vào manifest.
- Giao diện: \`setSidebarTab\`, \`setSidebarOpen\`, \`setBottomTab\`, \`setBottomOpen\`, \`setPreviewOpen\`, \`setCursor\`, \`updateSettings\`, \`appendLog\`, \`clearLogs\`.

## Luồng build

\`\`\`text
Ctrl+B → buildProject()
  → saveAllDirty() nếu bật autoSave
  → api.buildProject({ project, appId, node, timeoutSecs: 120, permissions })
  → Rust build_project → node sidecar/build.mjs --project … --app-id … --permissions …
  → @qchat/miniapp-compiler: đọc app.json + phân tích từng trang
  → .qchat/build/view.json, manifest.json, <appId>-<version>.unsigned.qxpkg
  → chẩn đoán → marker Monaco + tab Problems
  → listArtifacts() → panel Packages
\`\`\`

\`permissions\` lấy từ hộp thoại **Cài đặt dự án** và được ghi vào \`.qchat/project.json\`, không phải \`app.json\`. Chúng chỉ trở thành một phần gói ở lần build kế tiếp; sửa danh sách mà không build lại thì manifest cũ vẫn nguyên.

\`appId\` lấy từ \`.qchat/project.json\` (do Studio ghi, không nằm trong gói). Gói cục bộ **không có chữ ký**: \`writeUnsignedPackage\` bỏ hẳn khối \`signature.ed25519\` và host verifier từ chối nó theo thiết kế; muốn cài lên máy thật phải qua signing service. Panel Packages chỉ hiện gói và ghi rõ "chưa ký", không giả vờ inspect được.

Build chạy tối đa **120 giây**; nút **Huỷ build** trong BottomPanel gọi \`cancel_build\`, giết cả cây tiến trình, và lần build sau bắt đầu sạch. Sidecar in đúng một dòng JSON (\`ok\`, \`diagnostics\`, \`outputs\`, \`error\`) trên stdout; exit code 0 khi thành công, 1 khi dự án có lỗi, 2 khi tham số sai.

\`Ctrl+Shift+B\` và \`Ctrl+T\`/\`F5\` vẫn thuộc pipeline qapp cũ cho dự án TSX và sẽ bị gỡ ở task 9; dự án WXML không đi qua chúng.

> Nếu sidecar chưa có, chạy \`corepack pnpm --filter @qchat/miniapp-ide prepare:sidecar\`; \`tauri dev\`/\`tauri build\` tự chạy bước này.`;

const STUDIO_LIVE_PREVIEW = `> **Di sản qapp.** Mục này mô tả bảng xem trước của dự án TSX cũ, chạy bằng \`qchat bundle\`. Dự án WXML dùng **Simulator** — xem mục “Simulator (WXML)” ngay sau đây; khi task 9 gỡ qapp, phần này sẽ được thay hoàn toàn.

Panel thiết bị (**Ctrl+Shift+P** bật/tắt) chạy mini app thật ngay trong IDE. Mỗi lần lưu tệp hoặc build thành công, store tăng \`previewRevision\` và panel build lại.

## Luồng một lần xem trước

\`\`\`text
previewRevision đổi
  → saveAllDirty() (nếu bật autoSave)
  → qchat bundle --dir <project> --no-typecheck
  → đọc dist/app.js + assets/** (base64, data URL)
  → iframe sandbox="allow-scripts" nạp bootstrap + app.js
  → app gọi host bridge → render frame → React vẽ cây thành DOM
\`\`\`

## Ranh giới

- **Cùng bundle**: \`qchat bundle\` dùng đúng pipeline esbuild của \`qchat build\`, chỉ dừng trước bước zip. Cái bạn thấy là cái sẽ chạy.
- **Không cùng công cụ vẽ**: runtime thật vẽ bằng Flutter/TDesign. Bản xem trước vẽ bằng DOM/CSS nên vẫn lệch vài pixel, vài hiệu ứng cuộn, vài chi tiết glyph.
- **Sandbox**: \`sandbox="allow-scripts"\` \`iframe\` không có \`allow-same-origin\`, nên app không chạm được DOM của Studio. Mọi host method đi qua \`postMessage\` có token.
- **Quyền**: manifest quyết định. Gọi API chưa xin quyền sẽ nhận lỗi \`PERMISSION_DENIED\` giống trên máy thật.
- **Giới hạn**: 60 lời gọi/10 giây và 30 lời gọi/phương thức (5 với \`chooseImage\`), body request 32 KB, response 1 MB, ảnh 5 MB, storage 64 KB/giá trị và 512 KB/app, tối đa 128 khoá.
- **Storage**: dùng \`localStorage\` của Studio với tiền tố \`qapp-preview:<appId>:\`, nên dữ liệu xem trước không lẫn với app khác.
- **Timer**: SDK thay \`setTimeout\`/\`clearTimeout\` bằng hàng đợi của nó; host giữ bản native trước khi SDK cài đặt để đồng hồ không tự gọi lại chính nó.
- **Mạng**: \`request\` trả \`NOT_SUPPORTED\`; \`fetch\` HTTPS đi qua Studio. Nếu máy không có mạng, app thấy lỗi mạng như trên thiết bị.

## Khi bản xem trước không chạy

| Hiện tượng | Nguyên nhân thường gặp |
| --- | --- |
| "Live preview needs the desktop Studio" | Đang chạy \`pnpm dev\` trong trình duyệt; CLI chỉ có trong shell Tauri |
| Lỗi đỏ ngay khi mở | \`app.js\` ném lỗi lúc khởi động; xem tab Console trong panel |
| Trắng màn hình, không lỗi | App gọi \`close()\` hoặc không render gì; Console ghi lại sự kiện đó |
| Ảnh hiện khung xám | Đường dẫn không phải \`assets/…\`, hoặc tệp quá 4 MB / tổng quá 12 MB |

> Bản xem trước dùng theme sáng/tối của Studio và thông báo cùng theme đó qua \`getSystemInfo\`, nên hãy kiểm tra cả hai chế độ trước khi gửi duyệt.`;

const STUDIO_SIMULATOR = `Simulator là bảng bên phải của dự án WXML (\`Ctrl+Shift+P\`). Nó chạy **chính runtime của nền tảng**, không phải bản mô phỏng viết lại: Service Runtime chạy trong tiến trình Node, View Runtime chạy trong iframe cùng origin, và hai bên nói đúng envelope bridge mà Android/iOS dùng.

## Chia đôi như trên thiết bị

\`\`\`text
Studio (React) ──invoke──▶ Rust start_simulator
                              │
                              ▼
                   node sidecar/simulate.ts
                   ├─ @qchat/miniapp-service-runtime (Node vm)
                   ├─ @qchat/miniapp-compiler (WXML/WXSS/WXS)
                   └─ stdout JSON line ──▶ Rust "simulator-message" ──▶ React
                                                   │
                                                   ▼
                                      iframe /simulator/index.html
                                      └─ @qchat/miniapp-view-web
\`\`\`

- Sidecar đọc \`.qchat/build/manifest.json\` và \`view.json\`; thiếu build thì báo lỗi rõ ràng, không tự build ngầm.
- Mỗi trang có một \`pageId\`; khi trang đổi, iframe được tạo lại và các message đang chờ được xếp hàng đến khi iframe báo \`qchat:iframe-ready\`.
- Message từ iframe được React chuyển nguyên văn vào stdin của sidecar (\`{ kind: "view", message }\`); sidecar kiểm tra binding trước khi chạy handler.
- Theme, route và quyền cũng đi qua stdin: \`{ kind: "theme" }\`, \`{ kind: "navigate" }\`, \`{ kind: "permission" }\`.
- Kết quả modal/action sheet quay lại qua \`{ kind: "host-event" }\`; đây là cùng contract \`handleHostEvent\` mà host dùng.

## Điều khiển

| Nút | Việc |
| --- | --- |
| Build | Gọi đúng \`buildProject()\`; build xong Simulator tự khởi động lại |
| Chạy lại | Dừng tiến trình cũ, khởi động sidecar mới, xoá log |
| Dừng | Đóng stdin rồi giết cây tiến trình |
| Trang | \`navigate\` sang route đã khai báo trong \`app.json\` |
| Sáng/Tối | Đổi host theme; trang \`auto\` nhận \`view.theme\`, trang cố định bỏ qua |
| Quyền | Đổi trạng thái \`granted\`/\`denied\`/\`prompt\`/\`revoked\` cho từng quyền đã khai báo |

Console hiển thị \`console.*\` của gói, lỗi runtime và stderr của sidecar. Toast, loading, modal và action sheet do API host phát ra được vẽ ngay trong khung điện thoại, nên \`wx.showModal\`/\`wx.showActionSheet\` trả kết quả thật thay vì treo.

## Inspector — cùng một runtime, không chạy lại

Khối **Inspector** đọc thẳng \`SampleHost\` đang vẽ màn hình: không có runtime thứ hai, không render lại để “chụp” cây. Nó có năm tab:

| Tab | Dữ liệu | Nguồn |
| --- | --- | --- |
| WXML | Cây render hiện tại (JSON) | \`host.tree()\`, đúng cây View Runtime nhận |
| Dữ liệu | \`data\` của trang đang mở | \`host.data()\` |
| Lưu trữ | Từng khoá và JSON thô | adapter \`.qchat/simulator/storage.json\` |
| API | Mọi lời gọi \`wx.*\` và \`host.*\`, thời lượng, lỗi | hook \`onApi\` của harness |
| Render | Số lần render/patch, node, ops, thời lượng | hook \`onRender\` + \`renderStats()\` |

Lời gọi bị từ chối vì quyền hiện kèm nút **Cấp** ngay trong log API: bấm là đổi trạng thái quyền và gọi lại được. Log bridge (sự kiện chạm) nằm dưới tab Render. Bảng điều khiển giữ 100 lời gọi API, 100 lần render và 60 sự kiện gần nhất.

Sidecar in thêm các dòng \`event\`, \`api\`, \`render\` và \`inspect\`; panel xin ảnh chụp bằng \`{ kind: "inspect" }\` và gộp các yêu cầu trong 120 ms để một cú chạm không tạo ra hàng loạt ảnh chụp.

## Quyền

Quyền của Simulator là quyền trong manifest của **gói đã build**, không phải danh sách nháp trong hộp thoại. \`network\` và \`storage\` là quyền ngầm định nên bắt đầu ở \`granted\`; các quyền còn lại bắt đầu ở \`prompt\` và API tương ứng bị từ chối cho đến khi bạn bấm **Đã cấp**. Đổi quyền trong **Cài đặt dự án** chỉ có hiệu lực sau lần build kế tiếp.

## Giới hạn — đây không phải bằng chứng thiết bị

Simulator chạy WebView của hệ điều hành desktop và Node, không chạy WebView Android/iOS, Flutter, keyboard hệ điều hành, safe area hay chính sách mạng của thiết bị. Vì vậy:

- Kết quả Simulator là \`UNVERIFIED\` cho mọi tuyên bố “chạy trên máy thật”.
- Muốn kiểm tra thật, dùng kênh dev và deep link ở task 8, rồi cài lên máy — việc đó vẫn \`BLOCKED\` cho tới khi có thiết bị.
- Storage của Simulator nằm ở \`.qchat/simulator/storage.json\` và tồn tại qua các lần chạy lại; xoá tệp đó để bắt đầu sạch.

## Lệnh

\`\`\`text
corepack pnpm --filter @qchat/miniapp-ide prepare:simulator
corepack pnpm --filter @qchat/miniapp-ide prepare:sidecar
node apps/miniapp-ide/src-tauri/resources/sidecar/simulate.mjs --help
node apps/miniapp-ide/src-tauri/resources/sidecar/simulate.mjs --project my-app
\`\`\`

\`prepare:simulator\` chép \`qchat-components.js\` và \`qchat-view.js\` từ \`packages/miniapp-view-web/dist\` vào \`public/simulator\`, rồi viết \`index.html\`; nếu dist chưa có, nó build view-web trước. \`prepare:sidecar\` đóng gói cả \`build.mjs\` và \`simulate.mjs\`.`;

const STUDIO_REALTIME = `Studio không khóa dự án của bạn: bạn có thể sửa tệp bằng trình soạn thảo bên ngoài (VS Code, \`git checkout\`, script sinh mã) và IDE sẽ tự phát hiện thay đổi.

## Lệnh Rust

| Lệnh | Tham số | Nhiệm vụ |
| --- | --- | --- |
| \`file_stamps\` | danh sách đường dẫn tuyệt đối | trả về mốc sửa đổi và kích thước hiện tại của từng tệp để so với trạng thái IDE đang giữ |
| \`tree_signature\` | thư mục gốc dự án | trả về chữ ký rẻ của cả cây thư mục; chữ ký chỉ đổi khi có tệp được thêm, xóa, đổi tên hoặc ghi nội dung |

Vòng poll gọi \`tree_signature\` trước; chỉ khi chữ ký thay đổi mới gọi \`file_stamps\` và \`refreshTree\`, nên IDE không đọc lại toàn bộ cây mỗi nhịp. Cả hai lệnh chạy qua \`spawn_blocking\` giống \`detect_cli\`/\`run_cli\` để không chặn luồng giao diện.

## Vòng poll trong \`App.tsx\`

Khi cửa sổ đang mở và có dự án, \`App.tsx\` chạy \`setInterval\` khoảng **1.5 giây**:

1. Gọi \`tree_signature(project.path)\`. Nếu chữ ký không đổi thì dừng — không đọc tệp nào.
2. Nếu chữ ký đổi, gọi \`file_stamps\` cho các tab đang mở (và cả \`manifest.json\`, kể cả khi tệp này chưa mở trong tab) rồi \`refreshTree()\` để cập nhật Explorer cùng panel Packages.
3. So sánh mốc sửa đổi/kích thước mới với giá trị IDE đã lưu cho từng tab.

Mỗi nhịp bị bỏ qua khi cửa sổ đang ẩn (\`document.visibilityState === "hidden"\`), và một cờ chống chồng lấn bảo đảm không có hai vòng poll chạy song song trên cây thư mục lớn.

## Quy tắc nạp lại tab

- **Tab không có thay đổi cục bộ** (\`content === saved\`): nội dung được nạp lại từ đĩa và cập nhật luôn cả bản \`saved\`.
- **Tab đang sửa dở** (\`content !== saved\`): IDE **không** ghi đè. Tab được đánh dấu xung đột để bạn tự quyết định giữa bản trên đĩa và bản đang sửa; thông báo có sẵn nút nạp lại từ đĩa.
- **Tệp bị xóa hoặc bị di chuyển** khỏi đĩa: tab được đánh dấu thiếu tệp và cũng không bị ghi đè.
- Tệp mới xuất hiện được thêm vào Explorer; tệp bị xóa khỏi đĩa cũng được phản ánh lại.

Khi một tab được nạp lại thành công, Studio hiển thị thông báo **"đã cập nhật từ đĩa"** để bạn biết nội dung vừa đổi không phải do mình gõ.

> Mẹo: bật \`autoSave\` trong **Cài đặt → Trình soạn thảo** để IDE ghi ngay mọi thay đổi; thao tác sửa từ bên ngoài vẫn được phát hiện như trên.`;

const STUDIO_BUILD_RELEASE = `Bộ cài Windows do Tauri tạo qua NSIS (kèm MSI), dùng icon và ảnh thương hiệu sinh ra từ một ảnh gốc duy nhất.

## Pipeline icon

Ảnh gốc duy nhất là \`assets/icon-source.png\` (PNG vuông). Bước chuẩn bị icon dùng **Python + Pillow** (\`python -m pip install Pillow\`) qua script \`scripts/generate-icons.py\`:

\`\`\`sh
cd apps/miniapp-ide
python scripts/generate-icons.py assets/icon-source.png
\`\`\`

\`\`\`text
assets/icon-source.png
  → src-tauri/icons/icon.ico          16/24/32/48/64/128/256 px (NSIS + cửa sổ Windows)
             src-tauri/icons/icon.icns        16…1024 px (macOS)
             src-tauri/icons/icon.png         1024×1024
             src-tauri/icons/32x32.png, 64x64.png, 128x128.png, 128x128@2x.png
             src-tauri/icons/StoreLogo.png, Square*Logo.png  (Windows Store/MSI)
             src-tauri/icons/source/qchat-app-icon.png       bản 1024 giữ lại để tái tạo
\`\`\`

\`bundle.icon\` trong \`tauri.conf.json\` trỏ tới đúng các tệp trong \`src-tauri/icons/\`. Sau khi thay ảnh gốc, hãy chạy lại bước tạo icon rồi mới build, nếu không bộ cài vẫn dùng icon cũ.

## Cấu hình NSIS (\`bundle.windows.nsis\`)

| Khóa | Giá trị | Ý nghĩa |
| --- | --- | --- |
| \`installerIcon\` | \`icons/icon.ico\` | Icon của bộ cài |
| \`uninstallerIcon\` | \`icons/icon.ico\` | Icon của trình gỡ cài đặt |
| \`headerImage\` | ảnh 150×57 | Ảnh tiêu đề ở đầu trang chào của NSIS |
| \`sidebarImage\` | ảnh 164×314 | Ảnh dọc hiện trong lúc cài |
| \`languages\` | \`["Vietnamese", "English"]\` | Ngôn ngữ của bộ cài |
| \`displayLanguageSelector\` | \`true\` | Cho người dùng chọn ngôn ngữ khi cài |
| \`installMode\` | \`currentUser\` | Cài cho người dùng hiện tại, không cần quyền admin |

## Lệnh đóng gói

\`\`\`sh
cd apps/miniapp-ide
corepack pnpm bundle:windows     # tauri build --bundles nsis,msi
\`\`\`

\`beforeBuildCommand\` tự chạy \`prepare:sidecar\` rồi \`build:web\` trước khi Tauri đóng gói. Đầu ra nằm trong \`src-tauri/target/release/bundle/\`:

\`\`\`text
target/release/bundle/
  nsis/QChat Mini App Studio_1.0.0_x64-setup.exe
  msi/QChat Mini App Studio_1.0.0_x64_en-US.msi
\`\`\`

Bộ cài Windows chưa ký số nên SmartScreen có thể cảnh báo; macOS cần Xcode command-line tools cho \`.dmg\`, Linux tạo \`.deb\`/AppImage. CI \`.github/workflows/miniapp-ide.yml\` chạy các bước này trên cả ba hệ điều hành.`;

const STUDIO_DEV_SETUP = `## Yêu cầu

- Node.js 20 trở lên (khuyến nghị 24)
- pnpm 10 qua Corepack (\`corepack enable\`)
- Rust stable và phụ thuộc hệ thống của Tauri 2 nếu muốn mở shell desktop
- WebView2 (Windows), WKWebView (macOS) hoặc WebKitGTK 4.1 (Linux)

Phần giao diện chạy được trong trình duyệt mà không cần Rust; mọi thao tác với tệp, CLI và watcher đều cần shell Tauri.

## Cài đặt và chạy

\`\`\`sh
corepack pnpm install                                    # tại gốc monorepo
corepack pnpm --filter @qchat/miniapp-ide dev            # UI trong trình duyệt (localhost:1420)
corepack pnpm --filter @qchat/miniapp-ide tauri dev      # ứng dụng desktop đầy đủ
corepack pnpm --filter @qchat/miniapp-ide typecheck      # tsc --noEmit + sidecar tsconfig
corepack pnpm --filter @qchat/miniapp-ide build          # typecheck + vite build
\`\`\`

\`beforeDevCommand\` và \`beforeBuildCommand\` tự chạy \`prepare:sidecar\` để esbuild đóng gói \`sidecar/build.ts\` và \`sidecar/simulate.ts\` thành \`src-tauri/resources/sidecar/build.mjs\` và \`simulate.mjs\`. \`dev\`/\`build:web\` chạy thêm \`prepare:simulator\` để chép view bundle vào \`public/simulator\`. Bước này không cần build framework trước. Thêm \`-- --with-node\` (hoặc đặt \`SIDECAR_BUNDLE_NODE=1\`) nếu muốn đóng gói kèm Node để máy đích không cần cài Node.

Khi chỉ chạy trong trình duyệt, các thao tác tệp và build bị vô hiệu hóa với thông báo "desktop runtime required".

## Biến môi trường

| Biến | Tác dụng |
| --- | --- |
| \`TAURI_DEV_HOST\` | Host để phát triển trên máy khác, ví dụ \`TAURI_DEV_HOST=192.168.1.10 corepack pnpm --filter @qchat/miniapp-ide tauri dev\`; Vite lắng nghe host này và HMR chuyển sang cổng 1421 |
| \`QCHAT_NODE\` | Đường dẫn \`node\` mà shell Tauri sẽ dùng |
| \`QCHAT_SIDECAR\` | Đường dẫn \`build.mjs\` (hoặc thư mục chứa nó) thay cho sidecar đi kèm; \`simulate.mjs\` được tìm cùng thư mục |
| \`SIDECAR_BUNDLE_NODE\` | Tương đương \`prepare:sidecar --with-node\` |

## Chạy sidecar build trực tiếp

Sau khi đóng gói, sidecar là một tệp JavaScript chạy bằng Node và không cần cài thêm gì:

\`\`\`sh
corepack pnpm --filter @qchat/miniapp-ide prepare:sidecar
node apps/miniapp-ide/src-tauri/resources/sidecar/build.mjs --help
node apps/miniapp-ide/src-tauri/resources/sidecar/build.mjs \\
  --project my-app --app-id qchat.my-app --out my-app/.qchat/build
node apps/miniapp-ide/src-tauri/resources/sidecar/simulate.mjs --help
node apps/miniapp-ide/src-tauri/resources/sidecar/simulate.mjs --project my-app
\`\`\`

\`build.mjs\` in một dòng JSON: \`ok\`, \`diagnostics\` (mã, tệp, dòng, cột), \`outputs\` (\`view\`, \`manifest\`, \`package\`), \`error\` và \`durationMs\`. \`simulate.mjs\` đọc một lệnh JSON mỗi dòng trên stdin và in một message JSON mỗi dòng trên stdout (xem mục **Simulator**).

## Legacy: \`qapp\` CLI trong repo

Phần này chỉ còn dùng cho dự án TSX cũ và sẽ bị gỡ ở task 9. Build framework trước, sau đó gọi trực tiếp CLI đã biên dịch:

\`\`\`sh
corepack pnpm --filter @mna/qchat build
node packages/miniapp-framework/dist/cli.js version
node packages/miniapp-framework/dist/cli.js create my-app
node packages/miniapp-framework/dist/cli.js build --dir my-app
node packages/miniapp-framework/dist/cli.js inspect my-app/dist/my-app-1.0.0.japp
\`\`\`

Từ gốc repo cũng có thể dùng script \`qapp\` (\`corepack pnpm qapp <lệnh>\`). IDE dò CLI theo thứ tự: đường dẫn trong **Cài đặt → CLI & Studio** → biến \`QCHAT_NODE\`/\`QCHAT_CLI\` → tài nguyên đi kèm (\`resources/qapp/cli.js\`) → checkout repo (\`packages/miniapp-framework/dist/cli.js\`) → \`node\` trong \`PATH\`.`;

export const DOC_GROUPS: DocGroup[] = [
  {
    id: "studio",
    titleKey: "docs.groupStudio",
    sections: [
      {
        id: "studio-overview",
        title: "Tổng quan QChat Mini App Studio",
        summary:
          "Kiến trúc Tauri 2 + React 19, cây thư mục source, store Zustand và luồng build WXML bằng sidecar compiler.",
        content: STUDIO_OVERVIEW,
      },
      {
        id: "studio-simulator",
        title: "Simulator (WXML)",
        summary:
          "Service Runtime trong Node, View Runtime trong iframe, giao thức JSON line, quyền, inspector (cây WXML, dữ liệu, lưu trữ, API, render) và ranh giới với bằng chứng thiết bị.",
        content: STUDIO_SIMULATOR,
      },
      {
        id: "studio-live-preview",
        title: "Xem trước trực tiếp trong Studio (legacy)",
        summary:
          "Di sản qapp: bảng thiết bị chạy bundle TSX cũ trong iframe sandbox, kèm giới hạn và cách xử lý khi lỗi.",
        content: STUDIO_LIVE_PREVIEW,
      },
      {
        id: "studio-realtime",
        title: "Đồng bộ tệp theo thời gian thực",
        summary:
          "Phát hiện thay đổi từ đĩa qua file_stamps/tree_signature, vòng poll ~1.5 giây và xử lý xung đột.",
        content: STUDIO_REALTIME,
      },
      {
        id: "studio-build-release",
        title: "Đóng gói & phát hành (icon, NSIS, tiếng Việt)",
        summary:
          "Tạo icon từ PNG gốc bằng Pillow, cấu hình NSIS tiếng Việt và lệnh bundle:windows.",
        content: STUDIO_BUILD_RELEASE,
      },
      {
        id: "studio-dev-setup",
        title: "Môi trường phát triển",
        summary:
          "Node 20+, pnpm 10, Rust, các lệnh pnpm của IDE, sidecar build và CLI qapp legacy.",
        content: STUDIO_DEV_SETUP,
      },
    ],
  },
  {
    id: "miniapp",
    titleKey: "docs.groupMiniapp",
    sections: [
      {
        id: "miniapp-developer-guide",
        title: "Hướng dẫn phát triển Mini App",
        summary:
          "Hướng dẫn đầy đủ bằng tiếng Việt: kiến trúc, CLI, manifest, vòng đời, JSX, hooks, sự kiện, từng component, API host, đóng gói và kiểm thử.",
        content: guideRaw,
      },
      {
        id: "miniapps",
        title: "Mini App & nền tảng qapp",
        summary:
          "Vòng đời gói .japp, Store API, Developer API, định dạng gói và SDK @mna/qchat.",
        content: miniappsRaw,
      },
      {
        id: "architecture",
        title: "Kiến trúc hệ thống QChat",
        summary:
          "Flutter gọi Next.js REST, Socket.IO realtime, PostgreSQL/Redis/S3 và các ranh giới tin cậy.",
        content: architectureRaw,
      },
      {
        id: "deployment",
        title: "Triển khai & tự vận hành",
        summary:
          "Bật/tắt stack trên VPS bằng Docker Compose, Nginx Proxy Manager, lưu trữ Mini App, sao lưu và khôi phục.",
        content: deploymentRaw,
      },
    ],
  },
];

export function findDoc(id: string): DocSection | undefined {
  for (const group of DOC_GROUPS) {
    const section = group.sections.find((item) => item.id === id);
    if (section) return section;
  }
  return undefined;
}
