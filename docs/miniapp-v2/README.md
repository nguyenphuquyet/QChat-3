# Mini Program V2 — WeChat-native platform

This directory documents the tier that runs Mini Programs on the **real WeChat
runtime**, using the installed WeChat DevTools compiler and the official Base
Library, instead of a reimplementation.

## Documents

| Document                                                   | Purpose                                                                       |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [`IMPLEMENTATION-LOG.md`](./IMPLEMENTATION-LOG.md)         | What was investigated and proven, with exact artifacts and root causes.       |
| [`COMPATIBILITY-MATRIX.md`](./COMPATIBILITY-MATRIX.md)     | Capability-by-capability status with the label that proves it.                |
| [`RUNTIME-DEPENDENCY-MAP.md`](./RUNTIME-DEPENDENCY-MAP.md) | Which official artifact each stage depends on, and what the host must supply. |
| [`REUSE-REGISTRY.md`](./REUSE-REGISTRY.md)                 | Ledger of reused WeChat artifacts (tier 1–4) and rejected substitutes.        |

## Status snapshot

Proven with the installed toolchain and Base Library **2.25.3**:

- `wcc.exe` / `wcsc.exe` compile WXML and WXSS (single and multi-page, custom
  components via `-cc`, WXS via `-ds`).
- `packageBundle()` emits a shared `manifest.json` / `app-config.json` /
  `app-service.js` bundle with Base Library and toolchain SHA-256 digests.
- Official `WAService.js` boots, runs the lifecycle, drives a real multi-page
  `navigateTo`/`navigateBack` stack, and answers the framework with WeChat-shaped
  API payloads (system/network/storage/navigation).
- Official `WAWebview.js` renders real DOM, applies compiled WXSS, and handles a
  tap end to end (`count=0` → `count=1`).
- The 2.25.3 runtime is vendored in the repo with a byte/SHA-256 manifest, and
  the package tests pass **without** `QCHAT_WECHAT_BASE_LIBRARY` (27 tests).
- An Android Kotlin host (`WechatServiceHost` + `WechatViewHost` +
  `WechatRuntimeBridge`) and Gradle asset packaging are **written**, but there is
  no Android SDK on this machine, so they are not built or device-verified.
- An iOS Swift host (`JSContext` service + `WKWebView` page) and its SwiftPM
  resources are **written** and linked into the app as a local Swift package;
  there is no macOS/Xcode/Swift toolchain here, so it is not compiled or run.
  Only the iOS resource parity is verified (bytes/SHA-256 against
  `runtime/2.25.3`).
- Two GitHub Actions workflows are **written** to build and test both native
  hosts on cloud runners (Linux for Kotlin/APK, macOS for Swift/simulator), but
  they have **not run yet**; see [Continuous integration](#continuous-integration).

Not yet done: Android/iOS build and device execution, a first CI run, Flutter
launcher wiring, real network/media/file natives, view-side component
instantiation, subpackage split compile, and NTrans. See the matrix
(`WRITTEN_NOT_RUN` rows).

## Package

The code lives in [`packages/miniapp-wechat-runtime`](../../packages/miniapp-wechat-runtime/README.md).

## Reproduce

```powershell
# DevTools binaries are auto-discovered. The Base Library now comes from the
# repo: packages/miniapp-wechat-runtime/runtime/2.25.3.
pnpm --filter @qchat/miniapp-wechat-runtime typecheck
pnpm --filter @qchat/miniapp-wechat-runtime test
```

`QCHAT_WECHAT_BASE_LIBRARY` is optional and only needed to point at a different
extracted Base Library. If the DevTools compiler binaries are absent, the
compile-dependent tests skip rather than fail.

## Continuous integration

Two workflows cover the native hosts. They are **written, not run**: no GitHub
Actions run exists yet, so no green check, log or artifact is evidence.

| Workflow | Runner | Checks |
| --- | --- | --- |
| [`miniapp-wechat-android.yml`](../../.github/workflows/miniapp-wechat-android.yml) | `ubuntu-latest` | TypeScript typecheck/test (compiler tests skip on Linux), Kotlin unit tests + library assembly, debug APK, APK asset bytes/SHA-256 and no `wcc.exe`/`wcsc.exe` |
| [`miniapp-wechat-ios.yml`](../../.github/workflows/miniapp-wechat-ios.yml) | `macos-latest` | Swift package build + XCTest via `xcodebuild`, `pod lib lint`, Flutter simulator app, `Runner.app` runtime bytes/SHA-256 and no `wcc.exe`/`wcsc.exe` |

Both run on `workflow_dispatch`, and on pushes to `main`/`feat/**` or pull
requests that touch `packages/miniapp-wechat-runtime/**` plus the matching app
platform folder. Release branches are not in the push filter; run them on demand
with `workflow_dispatch`.

- Trigger: Actions -> workflow name -> **Run workflow** (branch
  `release/v1.0.6`), or
  `gh workflow run miniapp-wechat-android.yml --ref release/v1.0.6` /
  `gh workflow run miniapp-wechat-ios.yml --ref release/v1.0.6`.
- Inspect: the run page and the uploaded artifacts
  (`qchat-wechat-android-debug-*`, `qchat-wechat-android-reports-*`,
  `qchat-wechat-ios-swift-*`, `qchat-wechat-ios-simulator-*`).
- Prerequisites: the iOS app job needs
  `bash tool/patch_onnxruntime_spm.sh`, exactly like `flutter.yml`; the Android
  job builds the APK before `./gradlew` because Flutter injects the gitignored
  Gradle wrapper and writes `local.properties`.

Details, rationale and the local-only validation are in
[`IMPLEMENTATION-LOG.md` §11](./IMPLEMENTATION-LOG.md#11-slice-5---github-actions-ci-for-both-native-hosts).
