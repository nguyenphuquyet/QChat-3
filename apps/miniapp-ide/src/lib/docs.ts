// In-app developer documentation for QChat Mini App Studio.
//
// The "studio" group is authored here in Vietnamese and tracks the current
// source. The "platform" group is the real repository documentation, imported
// as raw strings so the IDE and the repo can never drift apart. This module is
// deliberately free of React imports: it is plain data.
import architectureRaw from "../../../../docs/ARCHITECTURE.md?raw";
import compatibilityRaw from "../../../../docs/compatibility.md?raw";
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

const STUDIO_OVERVIEW = `QChat Mini App Studio (\`apps/miniapp-ide\`, gói \`@qchat/miniapp-ide\`) là IDE desktop để viết, build và phát hành mini program WXML của QChat. Một dự án là thư mục đúng chuẩn WeChat (\`app.json\`, \`app.js\`, \`app.wxss\`, \`pages/…\`); Studio build bằng **toolchain chính thức của WeChat** (\`wcc\`/\`wcsc\`) và gói bằng \`@qchat/miniapp-wechat-runtime\`, rồi tải bundle ZIP lên \`/api/v1\`. Không có compiler viết lại nào trong Studio.

## Kiến trúc

| Lớp | Công nghệ | Nhiệm vụ |
| --- | --- | --- |
| Vỏ desktop | Tauri 2 (Rust) | Cửa sổ không viền, lệnh filesystem, chạy sidecar build, timeout và huỷ, gọi \`/api/v1\` |
| Giao diện | React 19 + Vite 8 + TypeScript | Explorer, tab Monaco, panel build, panel Cloud, hộp thoại |
| Trình soạn thảo | Monaco Editor 0.57 | WXML, WXSS, WXS, JS/TS/JSON; danh mục ngôn ngữ sinh từ contracts |
| Trạng thái | Zustand 5 | \`useStudio\` — một store duy nhất, persist vào \`localStorage\` |
| Build | \`@qchat/miniapp-wechat-runtime\` trong sidecar Node (\`sidecar/build.ts\`) | Chạy \`wcc\`/\`wcsc\` của WeChat DevTools, ghép Base Library, ghi thư mục bundle và \`<appId>-<version>.zip\` |

Luồng dữ liệu một chiều: React gọi \`lib/api.ts\` → \`invoke\` lệnh Rust → Rust chạy \`node build.mjs ...\` → sidecar in **một dòng JSON** → store cập nhật panel, chẩn đoán thành marker Monaco. Lệnh publish đi qua \`lib/v1.ts\` → Rust \`v1_upload_bundle\` → \`PUT /projects/:id/bundle\`; WebView không bao giờ thấy token.

## Cây thư mục source

\`\`\`text
apps/miniapp-ide/
  sidecar/build.ts          entry sidecar: wcc/wcsc → bundle/ + <appId>-<version>.zip
  src/
    App.tsx                 khung ứng dụng, phím tắt, vòng poll đồng bộ
    components/             ActivityBar, Sidebar, EditorArea, BottomPanel, CloudSidebar, hộp thoại
    lib/
      api.ts                cầu nối Tauri (invoke, chọn tệp, mở URL)
      v1.ts                 client /api/v1 (đăng nhập, dự án, upload bundle, build, phát hành)
      store.ts              store Zustand: dự án, tab, log, build, artifact, cloud
      project-scaffold.ts   sinh dự án/trang mới theo đúng layout WeChat
      miniapp-project.ts    đọc/ghi app.json và project.config.json (appId, projectId)
      diagnostics.ts        kiểm tra cú pháp nhanh cho WXML/WXSS/WXS
      language-data.ts      tag/thuộc tính/sự kiện/directive lấy từ contracts
      monaco.ts             đăng ký WXML/WXSS/WXS, completion, marker chẩn đoán
      i18n.ts, useI18n.ts   đa ngôn ngữ, tiếng Việt mặc định
      utils.ts
  src-tauri/
    src/lib.rs              lệnh Rust: filesystem, build sidecar, vòng poll
    src/v1.rs               HTTP client /api/v1 và OS credential store
    tauri.conf.json         cấu hình cửa sổ, bundle và NSIS
    icons/                  icon.ico, icon.icns và các PNG
  scripts/prepare-sidecar.mjs    đóng gói build.mjs bằng esbuild (+ Node tuỳ chọn)
  scripts/generate-icons.py      tạo icon.ico/icns/png từ một ảnh PNG gốc
\`\`\`

## Store chính (\`src/lib/store.ts\`)

- Vòng đời dự án: \`bootstrap\`, \`detect\`, \`openProject\`, \`closeProject\`, \`refreshTree\`, \`refreshArtifacts\`.
- Tệp và tab: \`openFile\`, \`setActive\`, \`updateTab\`, \`saveFile\`, \`saveActive\`, \`closeTab\`, \`createEntry\`, \`renameEntry\`, \`deleteEntry\`.
- Build: \`buildProject(version?)\` trả về đường dẫn ZIP đã build; \`cancelBuild\` dừng sidecar.
- Phát hành: \`cloudBuild(version)\` build cục bộ rồi upload bundle; các action \`cloudLoad*\` nạp lại dữ liệu Cloud.
- Giao diện: \`setSidebarTab\`, \`setSidebarOpen\`, \`setBottomTab\`, \`setBottomOpen\`, \`setCursor\`, \`updateSettings\`, \`appendLog\`, \`clearLogs\`.

## Luồng build

\`\`\`text
Ctrl+B → buildProject()
  → saveAllDirty() nếu bật autoSave
  → api.buildProject({ project, appId, version, node, timeoutSecs: 120 })
  → Rust build_project → node sidecar/build.mjs --project … --app-id … --version …
  → @qchat/miniapp-wechat-runtime: findToolchain + resolveBaseLibrary + packageBundle + writeBundleArchive
  → .qchat/build/bundle/, manifest.json, <appId>-<version>.zip
  → chẩn đoán → marker Monaco + tab Problems
  → listArtifacts() → panel Packages
\`\`\`

\`appId\` lấy từ \`project.config.json\` (do Studio ghi, không nằm trong gói). Gói **không có chữ ký** (ADR 042): host verifier kiểm tra cấu trúc ZIP, manifest cùng SHA-256 của từng tệp. Bản phát hành cho cửa hàng chính là bundle \`PUT\` lên máy chủ; server kiểm tra manifest và SHA-256 rồi lưu vào kho.

Build chạy tối đa **120 giây**; nút **Huỷ build** trong BottomPanel gọi \`cancel_build\`, giết cả cây tiến trình, và lần build sau bắt đầu sạch. Sidecar in đúng một dòng JSON (\`ok\`, \`diagnostics\`, \`outputs\`, \`error\`) trên stdout; exit code 0 khi thành công, 1 khi build lỗi, 2 khi tham số sai.

\`Ctrl+B\` và \`F5\` đều gọi đúng \`buildProject()\`; không có bước typecheck hay watcher riêng.

> Nếu sidecar chưa có, chạy \`corepack pnpm --filter @qchat/miniapp-ide prepare:sidecar\`; \`tauri dev\`/\`tauri build\` tự chạy bước này. Sidecar cần WeChat DevTools (đặt \`QCHAT_WECHAT_DEVTOOLS\` tới thư mục cài) và Base Library đã đóng gói trong \`packages/miniapp-wechat-runtime/runtime\`.`;


const STUDIO_PUBLISH = `Phát hành là một đường duy nhất: build bundle cục bộ bằng toolchain WeChat rồi tải lên máy chủ. Không còn upload source, không còn compile queue, không còn worker biên dịch.

## Luồng publish

\`\`\`text
Panel Cloud → cloudBuild(version)
  → buildProject(version)                       # sidecar WeChat, tạo <appId>-<version>.zip
  → v1.uploadBundle(server, projectId, zip)     # Rust v1_upload_bundle
  → PUT /api/v1/projects/:id/bundle
      → inspectBundle(): ZIP + manifest + SHA-256 từng tệp
      → một transaction: SUCCEEDED build + package + version
  → cloudLoadBuilds() → chọn build/package/version vừa tạo
\`\`\`

## Định dạng bundle

Một bundle là các tệp chứ không phải runtime đã serialize:

| Tệp | Nội dung |
| --- | --- |
| \`manifest.json\` | Phiên bản Base Library, checksum artifact, \`appId\`/\`name\`/\`version\` tuỳ chọn |
| \`app-config.json\` | \`app.json\` cộng danh sách trang/component đã biên dịch |
| \`app-service.js\` | app-service chính thức: globals, \`$gwx\`, mọi module người dùng |
| \`app.wxml.js\` | bundle WXML đã biên dịch (\`$gwx\`) |
| \`wxss.comm.js\`, \`<file>.wxss.js\` | WXSS runtime dùng chung và stylesheet từng trang/component |

## Ràng buộc máy chủ

- \`format\` phải là \`qchat-miniapp-bundle\`; \`baseLibVersion\` phải là phiên bản runtime báo được.
- \`version\` là semver bắt buộc (\`BUNDLE_VERSION_REQUIRED\`); \`appId\` trong manifest phải khớp app của dự án (\`BUNDLE_APP_MISMATCH\`).
- Giới hạn 48 MiB cho một lần tải; vượt là \`BUNDLE_TOO_LARGE\` (IDE cũng chặn trước).
- \`permissions\` của bản phát hành lấy từ \`MiniApp.requestedPermissions\` của app, không lấy từ manifest.

## Trên thiết bị

Điện thoại tải bundle qua URL có chữ ký, giải nén vào \`<Application Support>/miniapps\`, rồi chạy bằng \`WechatRuntimeHost\` (Android WebView và iOS WKWebView). Studio không giả lập runtime: muốn thấy một mini program chạy, hãy phát hành lên kênh \`dev\` rồi mở deep link trên máy.`;

const STUDIO_REALTIME = `Studio không khóa dự án của bạn: bạn có thể sửa tệp bằng trình soạn thảo bên ngoài (VS Code, \`git checkout\`, script sinh mã) và IDE sẽ tự phát hiện thay đổi.

## Lệnh Rust

| Lệnh | Tham số | Nhiệm vụ |
| --- | --- | --- |
| \`file_stamps\` | danh sách đường dẫn tuyệt đối | trả về mốc sửa đổi và kích thước hiện tại của từng tệp để so với trạng thái IDE đang giữ |
| \`tree_signature\` | thư mục gốc dự án | trả về chữ ký rẻ của cả cây thư mục; chữ ký chỉ đổi khi có tệp được thêm, xóa, đổi tên hoặc ghi nội dung |

Vòng poll gọi \`tree_signature\` trước; chỉ khi chữ ký thay đổi mới gọi \`file_stamps\` và \`refreshTree\`, nên IDE không đọc lại toàn bộ cây mỗi nhịp. Cả hai lệnh chạy qua \`spawn_blocking\` giống \`detect_node\`/\`build_project\` để không chặn luồng giao diện.

## Vòng poll trong \`App.tsx\`

Khi cửa sổ đang mở và có dự án, \`App.tsx\` chạy \`setInterval\` khoảng **1.5 giây**:

1. Gọi \`tree_signature(project.path)\`. Nếu chữ ký không đổi thì dừng — không đọc tệp nào.
2. Nếu chữ ký đổi, gọi \`file_stamps\` cho các tab đang mở (và cả \`app.json\`, kể cả khi tệp này chưa mở trong tab) rồi \`refreshTree()\` để cập nhật Explorer cùng panel Packages.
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

Phần giao diện chạy được trong trình duyệt mà không cần Rust; mọi thao tác với tệp và build đều cần shell Tauri.

## Cài đặt và chạy

\`\`\`sh
corepack pnpm install                                    # tại gốc monorepo
corepack pnpm --filter @qchat/miniapp-ide dev            # UI trong trình duyệt (localhost:1420)
corepack pnpm --filter @qchat/miniapp-ide tauri dev      # ứng dụng desktop đầy đủ
corepack pnpm --filter @qchat/miniapp-ide typecheck      # tsc --noEmit + sidecar tsconfig
corepack pnpm --filter @qchat/miniapp-ide build          # typecheck + vite build
\`\`\`

\`beforeDevCommand\` và \`beforeBuildCommand\` tự chạy \`prepare:sidecar\` để esbuild đóng gói \`sidecar/build.ts\` thành \`src-tauri/resources/sidecar/build.mjs\`. Bước này không cần build framework trước. Thêm \`-- --with-node\` (hoặc đặt \`SIDECAR_BUNDLE_NODE=1\`) nếu muốn đóng gói kèm Node để máy đích không cần cài Node.

Khi chỉ chạy trong trình duyệt, các thao tác tệp và build bị vô hiệu hóa với thông báo "desktop runtime required".

## Biến môi trường

| Biến | Tác dụng |
| --- | --- |
| \`TAURI_DEV_HOST\` | Host để phát triển trên máy khác, ví dụ \`TAURI_DEV_HOST=192.168.1.10 corepack pnpm --filter @qchat/miniapp-ide tauri dev\`; Vite lắng nghe host này và HMR chuyển sang cổng 1421 |
| \`QCHAT_NODE\` | Đường dẫn \`node\` mà shell Tauri sẽ dùng |
| \`QCHAT_SIDECAR\` | Đường dẫn \`build.mjs\` (hoặc thư mục chứa nó) thay cho sidecar đi kèm |
| \`QCHAT_WECHAT_DEVTOOLS\` | Thư mục cài WeChat DevTools; bỏ trống thì sidecar dò đường dẫn quen thuộc |
| \`SIDECAR_BUNDLE_NODE\` | Tương đương \`prepare:sidecar --with-node\` |

## Chạy sidecar build trực tiếp

Sau khi đóng gói, sidecar là một tệp JavaScript chạy bằng Node và không cần cài thêm gì:

\`\`\`sh
corepack pnpm --filter @qchat/miniapp-ide prepare:sidecar
node apps/miniapp-ide/src-tauri/resources/sidecar/build.mjs --help
node apps/miniapp-ide/src-tauri/resources/sidecar/build.mjs \\
  --project my-app --app-id qchat.my-app --version 1.0.0 --out my-app/.qchat/build
\`\`\`

\`build.mjs\` in một dòng JSON: \`ok\`, \`diagnostics\` (mã, tệp, dòng, cột), \`outputs\` (\`bundle\`, \`manifest\`, \`package\`), \`error\` và \`durationMs\`. Tệp \`package\` là ZIP để \`PUT /projects/:id/bundle\`.`;


export const DOC_GROUPS: DocGroup[] = [
  {
    id: "studio",
    titleKey: "docs.groupStudio",
    sections: [
      {
        id: "studio-overview",
        title: "Tổng quan QChat Mini App Studio",
        summary:
          "Kiến trúc Tauri 2 + React 19, cây thư mục source, store Zustand và luồng build bằng toolchain WeChat.",
        content: STUDIO_OVERVIEW,
      },
      {
        id: "studio-publish",
        title: "Build bundle & phát hành",
        summary:
          "Build cục bộ bằng wcc/wcsc, định dạng bundle, lệnh PUT /projects/:id/bundle, ràng buộc máy chủ và đường chạy trên thiết bị.",
        content: STUDIO_PUBLISH,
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
          "Node 20+, pnpm 10, Rust, các lệnh pnpm của IDE, WeChat DevTools và sidecar build.",
        content: STUDIO_DEV_SETUP,
      },
    ],
  },
  {
    id: "miniapp",
    titleKey: "docs.groupMiniapp",
    sections: [
      {
        id: "compatibility",
        title: "Tương thích runtime Mini App",
        summary:
          "Ma trận phiên bản runtime, API host và tính năng theo từng bản QChat.",
        content: compatibilityRaw,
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
