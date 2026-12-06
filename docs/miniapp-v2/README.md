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

- `wcc.exe` / `wcsc.exe` compile WXML and WXSS (single and multi-page).
- Official `WAService.js` boots, runs the lifecycle, and emits
  `COMPONENT_DEF` / `vdSyncBatch`.
- Official `WAWebview.js` renders real DOM, applies compiled WXSS, and handles a
  tap end to end (`count=0` → `count=1`).

Not yet done: API-shaped native results, NTrans, newer Base Library, and
Android/iOS device execution. See the matrix.

## Package

The code lives in [`packages/miniapp-wechat-runtime`](../../packages/miniapp-wechat-runtime/README.md).

## Reproduce

```powershell
# DevTools binaries are auto-discovered; point at an extracted Base Library:
$env:QCHAT_WECHAT_BASE_LIBRARY = "<path-to-extracted-2.25.3>"
pnpm --filter @qchat/miniapp-wechat-runtime test
```

If the toolchain or Base Library is absent, the tests skip rather than fail.
