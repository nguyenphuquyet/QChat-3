# QChat Mini App Studio

Desktop IDE for native QChat mini apps. A project is a WXML folder (`app.json`,
`app.js`, `app.wxss`, pages under `pages/*`) built by
`@qchat/miniapp-compiler`; the IDE never runs an external CLI. The Simulator
runs the real platform runtimes: the Service Runtime in Node and the View
Runtime in an iframe, connected by the same bridge envelope a device uses.

Stack: Tauri 2, React 19, Vite 8, Tailwind CSS 4, Monaco Editor 0.57, Zustand,
`@qchat/miniapp-compiler`, `@qchat/miniapp-service-runtime` and
`@qchat/miniapp-view-web`.

## Requirements

- Node.js 20 or newer (24 recommended)
- pnpm 10 through Corepack
- Rust stable and the [Tauri 2 system dependencies](https://v2.tauri.app/start/prerequisites/)
  for desktop builds (`tauri dev` / `tauri build`)
- WebView2 on Windows, WKWebView on macOS, WebKitGTK 4.1 on Linux

The web frontend can be developed without Rust; anything that touches the
filesystem, a build or the Simulator requires the Tauri shell.

## Quick start

```sh
pnpm install
pnpm --filter @qchat/miniapp-ide dev            # UI in a browser, localhost:1420
pnpm --filter @qchat/miniapp-ide tauri dev      # full desktop app
```

`tauri dev` and `tauri build` run `prepare:sidecar`, which bundles `build.mjs`,
`simulate.mjs` and `source.mjs` into `src-tauri/resources/sidecar`. `dev`,
`build` and `build:web` run `prepare:simulator`, which copies the view bundle
from `packages/miniapp-view-web/dist` into `public/simulator` and writes the
iframe page. Neither step needs the framework to be built separately.

```sh
pnpm --filter @qchat/miniapp-ide prepare:sidecar
node apps/miniapp-ide/src-tauri/resources/sidecar/build.mjs --help
node apps/miniapp-ide/src-tauri/resources/sidecar/simulate.mjs --help
node apps/miniapp-ide/src-tauri/resources/sidecar/source.mjs --help
```

In a browser, filesystem, build and Simulator actions are disabled with a
"desktop runtime required" message.

## Projects

A project is the WXML package folder itself. `app.json` declares `pages` and
`window`; Studio keeps its own metadata in the `qchat` object of
`project.config.json`, the project file WeChat tooling also uses:

- `appId` and `projectId` link the folder to a server app.
- `permissions` is the declaration used by the next build; it becomes part of
  the package manifest, not `app.json`.

Every other key of `project.config.json` is preserved, so a project can also be
opened in WeChat DevTools, and the compiler never ships the file in a package.
Build output stays in `.qchat/`, which is a cache: `build/view.json`,
`manifest.json`, the `.qxpkg`, and the Simulator's storage.

The project finder recognises a folder when `app.json` has a `pages` array. The
display name comes from `window.navigationBarTitleText`, otherwise the folder
name. A WXML package has no version file: each build takes the version and the
server records it.

## Features

- Explorer with create, rename and delete, plus Monaco tabs, unsaved-change
  tracking, auto-save and per-project cursor state.
- Monaco languages for WXML, WXSS, WXS, JS, TS and JSON, driven by the
  contracts catalog. Diagnostics from the compiler become markers.
- Auto-save is on by default: a dirty tab is written after a short idle, when
  the window loses focus and before every build, so the compiler always reads
  what is on screen.
- External-edit sync: a 1.5 s stat-based watcher (`file_stamps` +
  `tree_signature` in Rust) keeps tabs, the explorer, artifacts and `app.json`
  in step with edits made by other editors or git.
- Build (`Ctrl+B` or `F5`): the bundled sidecar runs the real compiler and
  writes `.qchat/build/view.json`, `manifest.json` and a `.qxpkg`.
  Builds time out after 120 seconds and can be cancelled.
- Simulator: the Service Runtime runs in Node, the View Runtime in a same-origin
  iframe. It navigates declared routes, switches host theme, toggles declared
  permissions and shows console output. The Inspector has WXML, Data, Storage,
  API and Render tabs over the live `SampleHost`.
- Packages panel lists `.qchat/build/*.qxpkg`. Packages are unsigned (ADR 042);
  the store serves archives built by the server's build worker.
- Cloud panel signs in to `/api/v1` through Rust, uploads a deterministic source
  ZIP, queues builds, downloads built packages, publishes releases to
  `stable|beta|canary|dev`, rolls back, and shows a dev-channel deep link with a
  QR code. Refresh secrets stay in the OS credential store; access tokens never
  reach the WebView.
- Command palette (`Ctrl+K`), resizable panes, output/problems tabs, settings
  and project settings dialogs.
- Frameless window with a studio-themed title bar, custom window controls and
  edge resizing.
- Vietnamese (default), Chinese and English interfaces, dark/light themes, and
  bundled Be Vietnam Pro fonts for offline Vietnamese typography.
- In-app developer documentation (**Help → Developer docs**, the book icon in
  the activity bar, or `Ctrl+K → docs`): a built-in studio guide plus the
  repository documents (`docs/compatibility.md`, `docs/ARCHITECTURE.md`,
  `docs/DEPLOYMENT.md`) compiled straight from the repo, searchable and offline.

## Simulator boundaries

The Simulator is **not** device evidence. It runs a desktop WebView and Node,
not Android/iOS WebView, Flutter, the OS keyboard, safe areas or device network
policy. Its results are `UNVERIFIED` for any "runs on a device" claim; device
preview requires the dev channel and a real phone.

## Settings

**Settings → Node.js** holds the Node path (leave empty to auto-detect) and the
default projects folder. **Tools → Re-detect Node.js** retries after a change.
The status bar shows the detected Node version and path.

## Icons and the Windows installer

Every icon — the app icon, the title-bar/taskbar icon and the NSIS setup icon —
is generated from one square PNG by `scripts/generate-icons.py`:

```sh
python scripts/generate-icons.py "C:/path/to/qchat-icon.png"
```

It writes `src-tauri/icons/icon.ico` (16/24/32/48/64/128/256, used by Explorer
and NSIS), `icon.icns`, `icon.png`, the `32x32`/`64x64`/`128x128`/`128x128@2x`
PNGs, the Windows Store `Square*Logo.png`/`StoreLogo.png` set, and keeps the
1024 px artwork at `src-tauri/icons/source/qchat-app-icon.png`. Pillow is the
only requirement.

`src-tauri/tauri.conf.json` points NSIS at that icon and localises the setup
wizard:

```json
"windows": {
  "nsis": {
    "installMode": "currentUser",
    "languages": ["Vietnamese", "English"],
    "displayLanguageSelector": true,
    "installerIcon": "icons/icon.ico",
    "uninstallerIcon": "icons/icon.ico"
  }
}
```

Paths are relative to `src-tauri/`. NSIS ships `Vietnamese.nlf` and Tauri ships
its own Vietnamese strings, so the wizard, the maintenance page and the WebView2
prompts are all in Vietnamese; the selector appears because two languages are
listed. `headerImage` (150x57) and `sidebarImage` (164x314) BMPs can be added the
same way if a branded header is wanted.

## Commands

| Command                                            | Purpose                                                |
| -------------------------------------------------- | ------------------------------------------------------ |
| `pnpm --filter @qchat/miniapp-ide dev`             | Vite frontend in a browser                             |
| `pnpm --filter @qchat/miniapp-ide tauri dev`       | Full desktop app with hot reload                       |
| `pnpm --filter @qchat/miniapp-ide typecheck`       | TypeScript checks (app + sidecar)                      |
| `pnpm --filter @qchat/miniapp-ide build`           | Typecheck and build the web bundle                     |
| `pnpm --filter @qchat/miniapp-ide tauri build`     | Native installers in `src-tauri/target/release/bundle` |
| `pnpm --filter @qchat/miniapp-ide bundle:windows`  | NSIS `.exe` + MSI installers (Windows only)            |
| `pnpm --filter @qchat/miniapp-ide prepare:sidecar` | Bundle the build/simulator/source sidecars             |
| `python scripts/generate-icons.py <png>`           | Regenerate every app/installer icon from one PNG       |

Windows builds produce both an NSIS `setup.exe` and an MSI package. macOS builds
a `.dmg` and Linux builds `.deb`/AppImage. macOS builds need Xcode command-line
tools.

## CI

`.github/workflows/miniapp-ide.yml` typechecks and builds the frontend, verifies
the bundled sidecars, runs the source-archive probe, and builds installers on
Windows, macOS and Ubuntu. It bundles Node, so the runners do not need a
preinstalled Node for the packaged app. Artifacts are named
`qchat-miniapp-studio-<os>-<sha>` and kept for 14 days. The Windows artifact
contains both the NSIS installer and the MSI package. Unsigned macOS and Windows
builds trigger the usual Gatekeeper/SmartScreen warnings; signing is not
configured.

## Layout

```
apps/miniapp-ide/
  sidecar/build.ts      compiler sidecar: view.json, manifest.json, .qxpkg
  sidecar/simulate.ts   Service Runtime + WXML compiler, JSON-line stdio
  sidecar/source.ts     deterministic source ZIP for /api/v1 uploads
  src/                  React UI, store, Rust bridge, i18n and Monaco setup
  src/assets/fonts/     Bundled Be Vietnam Pro woff2 subsets
  src-tauri/            Rust commands, capabilities, icons and config
  scripts/prepare-sidecar.mjs
  scripts/prepare-simulator.mjs
  scripts/generate-icons.py
```

`src-tauri/src/lib.rs` exposes `detect_node`, `build_project`,
`create_source_archive`, the Simulator commands, the `/api/v1` commands, tree and
file CRUD, artifact listing, and `file_stamps` / `tree_signature` for the disk
watcher. Only the dialog, opener, core path and core window permissions are
granted.

## Verification status

- `pnpm --filter @qchat/miniapp-ide typecheck`, `build:web` and the sidecar
  probes run in the workflow above.
- `cargo check`, `tauri dev` and installer builds are **unverified on machines
  without a Rust toolchain**; they run only in the workflow or on a
  Rust-equipped host.
- Desktop click-through of the Simulator, cloud releases, rollback and QR is
  unverified without a running desktop shell.
- A live backend upload/review/release run and mobile device execution of a
  packaged app remain unverified; device evidence is `BLOCKED` until a phone is
  available.
