# Legacy QApp removal register

- **Created:** 2026-11-27 (M0)
- **Owner:** the engineering agent
- **Format:** section 12.2A of the V8.7 specification.
- **Rule:** a legacy item is never `KEEP` and is never described as the new
  runtime. Decisions are `REMOVE`, `ADAPT`, `REPLACE`, or `BLOCKED` when an
  input is missing.

## Summary

| Decision | Items |
|---|---|
| REMOVE | 23 |
| ADAPT | 15 |
| REPLACE | 15 |
| BLOCKED | 1 (production apps, section 12.5) |
| **Total** | **54** |

| Milestone | Items targeted |
|---|---|
| M1 | 1 |
| M2 | 2 |
| M5 | 7 |
| M6 | 1 |
| M7 | 1 |
| M9 | 16 |
| M10 | 4 |
| M11 | 22 |

Removal progress is reported in every phase report (section 12.2B).

- **M0:** 0/54 done. Nothing past its target milestone.
- **M1:** 1/54 done (row 26). The one M1-targeted item is complete.
- **M2:** 3/54 done (rows 6, 13, 26). Both M2-targeted items are complete as
  replacements/decisions; their legacy files are deleted with row 1 at M11.
- **M4:** 3/54 done (rows 6, 13, 26); no new row closes. The API host is the
  replacement evidence for the legacy bridge/runtime rows at M11.
- **M5:** 8/54 done (rows 6, 7, 8, 13, 16, 26, 31, 34). The `.qxpkg` builder,
  verifier, installer, per-app storage and package tests replace the legacy
  installer, storage, validation and container tests. Rows 5 (runtime screen) and
  14 (`archive`/`crypto` dependencies) remain open: they need the Flutter host
  and are carried to M6. Legacy files stay until row 1 at M11.
- **M11 task 8:** 23/54 done (rows 1–17, 26, 31, 34, 44, 45, 53). The mobile
  tree `lib/features/miniapps/`, the ten `qapp_*` tests, `miniapps_test.dart`,
  `miniapp_bridge_test.dart`, the TDesign island, `tdesign_flutter` and
  `flutter_js` are gone; mobile AGENTS §7 is retired and the remaining sections
  renumbered. Rows 44 and 45 closed at M9 but were missed by the earlier count.
- **M11 task 9:** 31/54 done (rows 1–26, 31, 34, 44, 45, 53). The legacy SDK/CLI,
  ten TSX examples, ten tracked `.japp` files, the UI contract and its
  generator are deleted; the workspace and lockfile no longer mention them.
- **M11 task 10:** 50/54 done (rows 1–49, 53). The legacy server module, review
  queue, preview, cookie proxy, two tables and two columns are gone, the two
  legacy dashboards and their `/legacy` pages are deleted, and the filesystem
  download moved to `/api/v1/blob`. Rows 50-52 remained for tasks 11-12 and row 54 stays blocked.
- **M11 task 11:** 53/54 done (rows 1-53). The two platform guides are
  rewritten, the stale UI reference is deleted, the root README and deployment
  notes describe only the current platform, and the earlier WebView backup
  branch is deleted. `pnpm check:legacy` now greps every tracked file for the
  identifiers below and runs in CI. Row 54 stays `Blocked` on the
  owner-supplied production export.

## Register

| # | Item | Location | How found | Callers | Data / users affected | Decision | Target | Status | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Legacy Flutter renderer and view model | `apps/mobile/lib/features/miniapps/qapp/qapp_renderer.dart`, `qapp_view.dart`, `qapp_style.dart`, `qapp_tree.dart`, `qapp_custom_paint.dart`, `qapp_screen_transition.dart` | directory audit | `miniapp_runtime_screen.dart`, `qapp` tests | Rendered every legacy Mini App frame | REMOVE | M11 | Done (M11 task 8) | Replaced by `packages/miniapp-view-runtime` (ADR 001/003); `features/miniapps/` deleted |
| 2 | TDesign Mini App control island | `apps/mobile/lib/features/miniapps/qapp/qapp_tdesign.dart` | grep `tdesign_flutter` | `qapp_renderer.dart` | Leaf controls of legacy frames | REMOVE | M11 | Done (M11 task 8) | The new view renders web components; the island, the `tdesign_flutter` dependency and mobile AGENTS §7 are gone. `tdesign_flutter_icons` stays only as a glyph source |
| 3 | QuickJS host and qapp backend | `qapp_js_runtime.dart`, `qapp_js_runtime_native.dart`, `qapp_js_runtime_stub.dart`, `qapp_backend*.dart`, `qapp_js_types.dart` | grep `flutter_js` | `miniapp_runtime_screen.dart` | Executed legacy `app.js` | REMOVE | M11 | Done (M11 task 8) | Replaced by `packages/miniapp-service-runtime` + new engine ADR (M1); `features/miniapps/qapp/` deleted |
| 4 | Generated qapp contract whitelist | `qapp_contract.generated.dart` | grep `generated` | renderer, tests | Validated legacy node types | REMOVE | M11 | Done (M11 task 8) | Replaced by generated contracts in `packages/miniapp-contracts`; the generated Dart file is deleted with the tree |
| 5 | Legacy runtime screen | `apps/mobile/lib/features/miniapps/miniapp_runtime_screen.dart` | directory audit | route `/miniApps/:appId` | Whole legacy Mini App screen | REPLACE | M5 | Done (M11 task 4b) | `features/miniapps_host/miniapp_host_screen.dart` plus `miniapp_launcher.dart` boot the real Service Runtime and send `view.render` (ADR 039); the legacy screen is deleted in M11 task 8 |
| 6 | Legacy bridge | `apps/mobile/lib/features/miniapps/miniapp_bridge.dart` | directory audit | runtime screen | Permissions and host APIs | REPLACE | M2 | Done (M2) | Replaced by `packages/miniapp-service-runtime/src/bridge-client.ts` + the SDK call path (`__qchatCall`/`__qchatResponse`); tests: `bridge-client.test.ts`, `sdk-runtime.test.ts`. The legacy file itself is removed with row 1 at M11 |
| 7 | Legacy cache/installer | `miniapp_cache.dart` | directory audit | runtime screen | `.japp` download, SHA-256, unzip | REPLACE | M5 | Done (M5) | Replaced by `packages/miniapp-compiler/src/install.ts` (`PackageStore`: verify → staging → atomic rename → state → rollback) and `src/package.ts` (ZIP + SHA-256 + Ed25519); tests: `test/package.test.ts`. Legacy file removed with row 1 at M11 |
| 8 | Legacy per-app storage | `miniapp_storage.dart` | directory audit | bridge | Legacy storage keys | REPLACE | M5 | Done (M5) | Replaced by `FileStorageAdapter` in `packages/miniapp-compiler/src/install.ts`: per-app directory, SHA-256 key file names, quota, `STORAGE_CORRUPT`; test: `test/package.test.ts`. Device adapter is M6 |
| 9 | Legacy store client | `miniapp_api.dart` | directory audit | store/runtime screens | Store, build, telemetry calls | REPLACE | M9 | Done (M11 task 8) | New `/api/v1` client is `features/miniapps_store/store_api.dart`; the legacy client is deleted with the tree |
| 10 | Legacy models | `models.dart` | directory audit | store/runtime screens | App/version/permission models | REPLACE | M9 | Done (M11 task 8) | New contracts types drive the store; `models.dart` is deleted with the tree |
| 11 | Store/discovery screen | `miniapps_screen.dart` | directory audit | route `/miniApps` | Discovery, recent, favorites | ADAPT | M11 | Done (M11 task 8) | QChat UI shell kept; `features/miniapps_store/miniapps_store_screen.dart` replaced the data layer and models at the router switch (task 6), and the legacy screen is now deleted |
| 12 | Mini App routes | `apps/mobile/lib/main.dart` (`/miniApps`, `/miniApps/:appId`) | grep | app router | Navigation | ADAPT | M11 | Done (M11 task 6) | Routes stay; `/miniApps` is the store, `/miniApps/library` the library and `/miniApps/:appId` the detail, all over the shared `storeApiProvider`/`miniAppLibraryProvider`. The legacy screen, `MiniAppRuntimeScreen` and the `MiniAppSummary` extra left `main.dart`; the folder is deleted in task 8 |
| 13 | `flutter_js` dependency | `apps/mobile/pubspec.yaml` | pubspec audit | legacy QuickJS host | Engine | ADAPT | M2 | Done (M11 task 8) | ADR 009: QuickJS on Android, JavaScriptCore on iOS, one SDK. The new runtime has no `flutter_js` import; the dependency and its Gradle target workaround are removed with the legacy host |
| 14 | `archive`, `crypto` dependencies | `apps/mobile/pubspec.yaml` | pubspec audit | legacy installer | ZIP, SHA-256 | ADAPT | M5 | Done (M11 task 4b) | Reused by the Dart `.qxpkg` verifier and installer in `features/miniapps_host/miniapp_package.dart` and `miniapp_installer.dart`; Ed25519 uses `cryptography` (ADR 008/016). They stay because the new installer uses them |
| 15 | qapp widget/runtime tests | `apps/mobile/test/qapp_*.dart` (10 files) | test directory | CI | Regression only | REMOVE | M11 | Done (M11 task 8) | All ten deleted; `miniapp_telemetry_test.dart` and the store/host suites cover the new surface |
| 16 | Mini App container tests | `miniapps_test.dart`, `miniapp_bridge_test.dart` | test directory | CI | Regression only | REPLACE | M5 | Done (M11 task 8) | Replaced by `packages/miniapp-compiler/test/package.test.ts` and `packages/miniapp-test-harness/test/installed.test.ts`; the two legacy files are deleted |
| 17 | `features/miniapps` legacy tree | `apps/mobile/lib/features/miniapps/` | directory audit | routes | Legacy runtime | ADAPT | M11 | Done (M11 task 8) | `features/miniapps/` is deleted; the runtime tree is `features/miniapps_host` and the store is `features/miniapps_store` (ADR 038) |
| 18 | Legacy SDK, compiler and CLI | `packages/miniapp-framework/` | workspace audit | IDE, server tests, examples | `@mna/qchat`, `.japp` builds | REMOVE | M11 | Done (M11 task 9) | Replaced by `miniapp-compiler`, `miniapp-service-runtime`, `miniapp-view-runtime`; the package, its workspace entry and its root scripts are deleted |
| 19 | Legacy env polyfills and protocol | `packages/miniapp-framework/src/env/*`, `src/protocol.ts` | package audit | legacy bundles | Runtime only | REMOVE | M11 | Done (M11 task 9) | Not reused; the new engine contract is in `miniapp-contracts`; the folder is deleted |
| 20 | Legacy example apps (8) | `packages/miniapp-examples/{hello-world,demo-kit,custom-kit,env-demo,cafe,rap-pho,so-viec,vi-nho}` | workspace audit | none (developer samples) | No production users | REMOVE | M11 | Done (M11 task 9) | Samples, not published apps; deleted with the folder. The new samples are `miniapp-examples-v2/qchat-hello` and `qchat-notes` |
| 21 | `counter` example | `packages/miniapp-examples/counter` | workspace audit | developer sample | No production users | REPLACE | M6 | Done (M11 task 9) | Rewritten in WXML/WXSS as `qchat-hello`; the TSX sample is deleted with the folder |
| 22 | `shell` example | `packages/miniapp-examples/shell` | workspace audit | developer sample | No production users | REPLACE | M7 | Done (M11 task 9) | Rewritten in WXML/WXSS as `qchat-notes`; the TSX sample is deleted with the folder |
| 23 | Tracked `.japp` artifacts | `packages/miniapp-examples/*/dist/*.japp` | `git ls-files` | none | None | REMOVE | M11 | Done (M11 task 9) | Ten tracked `.japp` files deleted; the new format is `.qxpkg` |
| 24 | Legacy UI contract | `packages/contracts/miniapp-ui.contract.json` | package audit | generator, renderer, IDE | Legacy component/props contract | REMOVE | M11 | Done (M11 task 9) | Deleted; replaced by the `miniapp-contracts` component registry |
| 25 | Legacy contract generator | `packages/contracts/generate-miniapp-ui.mjs`, `.d.mts` | package audit | root scripts, CI | Generated Dart/TS/Monaco files | REMOVE | M11 | Done (M11 task 9) | Deleted with its root scripts; the new generator lives in `miniapp-contracts` |
| 26 | Legacy permission/category/manifest schema | `packages/contracts/miniapps.ts` | package audit | server, clients | Permission catalog | REPLACE | M1 | Done (M1) | `packages/miniapp-contracts/src/manifest.ts`, `permissions.ts`, `apis.ts`; tests in `packages/miniapp-contracts/test/` |
| 27 | Shared package exports | `packages/contracts/index.ts` | package audit | server, clients | Shared types | ADAPT | M9 | Done (M11 task 10) | The shared schemas stay; the qapp-only export (`packages/contracts/miniapps.ts`) is deleted with its last server consumer |
| 28 | Legacy store/favorites/recents/telemetry endpoints | `apps/server/src/modules/miniapps.ts` (store part) | module audit | mobile store | Users' recents/favorites/telemetry | ADAPT | M9 | Done (M11 task 10) | `/api/v1/store/*`, `/api/v1/analytics/events` and the local library index replace them; the module is deleted |
| 29 | Legacy developer app/version/build/permission/key endpoints | `apps/server/src/modules/miniapps.ts` (developer part) | module audit | Developer Center, CI keys | Developer data, builds, keys | ADAPT | M9 | Done (M11 task 10) | Replaced by `/api/v1/apps`, `projects`, `builds`, `packages`, `versions`, `releases`, `permissions` and the account-scoped `DeveloperApiKey`; the legacy module and its per-app key are deleted |
| 30 | Legacy review queue and decisions | `apps/server/src/modules/miniapps.ts` (review part) | module audit | Developer Center, admin | Review records | REMOVE | M11 | Done (M11 task 10) | The review route and `MiniAppReview` are gone; `/api/v1` never created a review record, and the operator suspend/revoke path lives in `/api/v1/admin/*` |
| 31 | Legacy package validation | `apps/server/src/services/miniapp-package.ts` | service audit | upload endpoint | `.japp` validation | REPLACE | M5 | Done (M5, deleted in M11 task 10) | Replaced by `verifyPackage` in `packages/miniapp-compiler/src/package.ts` (manifest, signature, hashes, limits, runtime gate); the legacy inspector is deleted |
| 32 | Legacy build storage | `apps/server/src/services/miniapp-storage.ts` | service audit | upload/download | Stored `.japp` files | ADAPT | M9 | Done (M11 task 10) | The S3/filesystem adapter is reused for private sources and immutable `artifacts/<appId>/<buildId>/<sha256>.qxpkg` objects; the filesystem download moved to `/api/v1/blob`. Legacy write/read helpers are deleted, and `deleteBuild` remains only so an account deletion clears old objects |
| 33 | Reviewer preview | `apps/server/src/services/miniapp-preview.ts` | service audit | admin review | Raw file preview | REMOVE | M11 | Done (M11 task 10) | No review stage exists in `/api/v1`; the preview service and its token route are deleted and the IDE simulator is the preview |
| 34 | Hardened ZIP reader | `apps/server/src/services/zip.ts` | service audit | package validation | Upload safety | ADAPT | M5 | Done (M5) | The limits, CRC check, traversal/extension rules and inflate cap are implemented for `.qxpkg` in `packages/miniapp-compiler/src/package.ts`; the server reader now serves the `/api/v1` source upload and its hardening tests moved to `tests/zip.test.ts` in M11 task 10 |
| 35 | Legacy Mini App data models | Prisma `MiniApp`, `MiniAppVersion`, `MiniAppRelease`, `MiniAppMember`, `MiniAppApiKey`, `UserRecentMiniApp`, `UserFavoriteMiniApp`, `MiniAppAnalyticsEvent` | schema audit | server | Apps, versions, releases, users | ADAPT | M9 | Done (M11 task 10) | `MiniApp` is the shared app registry read and written by `/api/v1`, and `MiniAppAnalyticsEvent` is the ingest table; the remaining legacy rows are no longer written by any code and keep their historical data (the specification's adaptation was implemented as new project/build/package/version tables, not new columns) |
| 36 | `MiniAppReview` model | Prisma `MiniAppReview` | schema audit | review module | Review history | REMOVE | M11 | Done (M11 task 10) | Dropped by `202611300001_retire_legacy_miniapp_review`; no code read or wrote it after M9 |
| 37 | `MiniAppPermissionRequest` model | Prisma `MiniAppPermissionRequest` | schema audit | review module | Permission approvals | REMOVE | M11 | Done (M11 task 10) | Dropped by the same migration; permissions are declared in the signed manifest and granted at install time (ADR 032) |
| 38 | `format` and `sdkVersion` columns | `MiniAppVersion.format`, `MiniAppVersion.sdkVersion` | schema audit | server, clients | Version metadata | REMOVE | M11 | Done (M11 task 10) | Both columns are dropped in `202611300001_retire_legacy_miniapp_review`; the package format now lives in the signed `.qxpkg` manifest |
| 39 | qapp format migrations | `apps/server/prisma/migrations/202610260001_qapp_format`, `202610260002_qapp_only_default` | migration audit | DB | Historical only | REMOVE | M11 | Done (M11 task 10) | The active columns and tables are dropped; the two historical migration files stay as the section 12.3 exception because a migration is never rewritten |
| 40 | Legacy API routes | `apps/server/app/api/[...path]/route.ts` miniapp paths, `/api/miniapps/*` | route audit | mobile, Developer Center | Live endpoints | REMOVE | M11 | Done (M11 task 10) | The catch-all route keeps only the legacy chat CORS wrapper; the upload, preview and blob branches and the whole `modules/miniapps.ts` switch arm are gone. `/api/v1/blob` serves compiled artifacts |
| 41 | Developer cookie proxy | `apps/server/app/api/developer/[...path]/route.ts` | route audit | Developer Center | Session forwarding | ADAPT | M11 | Done (M11 task 10) | The legacy proxy is deleted; `app/api/developer/v1/[...path]` forwards the session to `/api/v1` and is what both the Developer Center and the console use |
| 42 | Legacy backend smoke test | `scripts/miniapps-smoke.mjs` | script audit | CI/local | None | REPLACE | M9 | Done (M11 task 10) | The legacy smoke script is deleted; `tests/v1-*.test.ts` exercise the `/api/v1` handlers and `pnpm test` is the CI gate. A smoke run against a deployed server stays `BLOCKED` on deployment |
| 43 | Legacy server tests | `tests/miniapps.test.ts` | test audit | CI | None | REPLACE | M9 | Done (M11 task 10) | The legacy suite is deleted; the ZIP hardening tests it held moved to `tests/zip.test.ts`, and the package, source, store and admin rules live in the `tests/v1-*.test.ts` suites |
| 44 | Developer Center Mini App panels | `apps/developer/dashboard.tsx` | UI audit | developers | Developer workflows | ADAPT | M9 | Done (M9 task 13; legacy deleted M11 task 10) | `apps/developer/v1/center.tsx` at `/developer` is the only Developer Center; the legacy dashboard and its `/developer/legacy` page are deleted with the legacy API |
| 45 | Admin review console | `apps/admin/dashboard.tsx` | UI audit | admins | Review/suspend actions | REMOVE | M9 | Done (M9 task 14; legacy deleted M11 task 10) | `apps/admin/v1/console.tsx` at `/admin` (suspend/revoke with reasons, key revocation, crash triage, audit search) is the only console; the legacy dashboard and its `/admin/legacy` page are deleted with the legacy API |
| 46 | Desktop IDE shell | `apps/miniapp-ide` (Tauri, window, updater, installers) | workspace audit | developers | Developer tooling | ADAPT | M10 | Done (M10 task 9) | Keep Tauri + Monaco shell; bundled resources and product copy moved to the WXML sidecar; the simulator commands, panel and iframe document remain; task 9 removed the qapp dev runner, CLI detection, terminal and device preview; installer identity unchanged |
| 47 | IDE TSX tooling | `apps/miniapp-ide/src/lib/qapp/*`, `qchat-sdk.generated.ts`, `templates.ts`, `PreviewPanel.tsx` | IDE audit | Studio users | TSX projects | REPLACE | M10 | Done (M10 task 9) | `qapp/*`, `PreviewPanel.tsx`, `qchat-sdk.generated.ts` and `templates.ts` removed; the WXML/WXSS/WXS language service, JSON schemas, `SimulatorPanel.tsx` and the WXML simulator remain; task 9 also dropped `Project.manifest`, `isQapp`, inspection, validation, dev and terminal state |
| 48 | IDE bundled qapp resources | `apps/miniapp-ide/src-tauri/resources/qapp/*`, `prepare-cli.mjs` | IDE audit | Studio build | Bundled legacy SDK | REMOVE | M10 | Done (M10 task 9) | `resources/qapp`, `resources/types` and `prepare-cli.mjs` deleted; `resources/sidecar` (`build.mjs`, `simulate.mjs`, `source.mjs`) is the only bundled runtime; `.gitignore` and `package.json` no longer mention the legacy resources |
| 49 | IDE CI | `.github/workflows/miniapp-ide.yml` | CI audit | CI | Installer builds | ADAPT | M10 | Done (M10 task 9) | Path filters and the WXML sidecar build/source probes stay; task 9 added a guard that fails when `prepare-cli.mjs`, `resources/qapp`, `resources/types`, `src/lib/qapp`, `PreviewPanel.tsx` or legacy CLI identifiers reappear; the installer matrix still bundles the sidecar (`SIDECAR_BUNDLE_NODE=1`) |
| 50 | Legacy documentation | `docs/MINIAPPS.md`, `docs/MINIAPP-DEVELOPER-GUIDE.md`, `docs/miniapp-ui-reference.md` | docs audit | developers, agents | None | REPLACE | M9 | Done (M11 task 11) | Both guides are rewritten in English for the WXML/`.qxpkg` platform and point to `docs/compatibility.md` and `packages/miniapp-contracts` as the authority; `miniapp-ui-reference.md` is deleted; `README.md` and the ADRs describe the current platform only |
| 51 | Legacy root scripts and env | `package.json` (`qapp`, `test:qapp`, `contract:*`), `.env.example` miniapp vars, `docs/DEPLOYMENT.md` miniapp section, `README.md` mentions | root audit | CI, developers | None | REMOVE | M11 | Done (M11 task 11) | `qapp`, `test:qapp`, `contract:generate` and `contract:check` were removed in task 9; `.env.example` has only `MINIAPP_STORAGE_DIR` and `MINIAPP_SIGNING_SECRET`; the deployment section now documents `.qxpkg`, `/api/v1/blob` and the `20261129*` migrations; README copy is current; `pnpm check:legacy` is the proof |
| 52 | Earlier WebView branch | `backup/miniapp-webview-1e88215` | `git branch -a` | none | None | REMOVE | M11 | Done (M11 task 11) | Deleted on the remote with `git push origin --delete`; `feat/miniapp-webview` is left untouched because it may hold user work |
| 53 | Mini App TDesign repo rule | `apps/mobile/AGENTS.md` §7 | rule audit | contributors | None | REMOVE | M11 | Done (M11 task 8) | The new view is web content; §7 is gone, the remaining sections are renumbered and both AGENTS files keep only the photo picker exception |
| 54 | Production Mini Apps (names/users unknown) | production database and storage | section 12.5 | users | Unknown | BLOCKED | M11 | Blocked | Needs the owner-supplied export (name, owner, users, features, size) |

## Items `BLOCKED` by missing input

| Item | What is missing |
|---|---|
| Production Mini Apps (row 54) | The owner-supplied production export (section 2.1). Without it every per-app decision stays `BLOCKED` and the apps stay on legacy QApp. |

## Search identifiers for the CI check

The final check (section 12.4) runs case-insensitive over source, configuration,
file names, dependencies, package manifests, CI and the database schema. It must
find none of the following outside the allowed exceptions.

```
qapp
.japp
@mna/qchat
FlutterJsQappRuntime
miniapp-framework
miniapp-examples
miniapp-ui.contract.json
generate-miniapp-ui
qapp_tdesign
qapp_renderer
qapp_view
qapp_style
qapp_tree
qapp_contract.generated
qapp_js_runtime
MiniAppReview
MiniAppPermissionRequest
miniapp-preview
qchat-sdk.generated.ts
qapp-dev-log
qapp-dev-exit
202610260001_qapp_format
202610260002_qapp_only_default
schemaVersion": 2
"format": "qapp"
```

**Allowed exceptions (section 12.3):** already-applied migration files,
changelogs, ADRs, this register, backups under the approved retention period,
and the phase reports that quote them. The CI check excludes
`docs/adr/**`, `docs/qapp-removal.md`, `docs/compatibility.md`, `STATUS.md`,
`docs/audit/**`, `apps/server/prisma/migrations/**` and `.git/**`.

This section contains only legacy identifiers. It deliberately does not contain
new-runtime identifiers (`WebViewAssetLoader`, `addWebMessageListener`,
`WKScriptMessageHandler`, `qxpkg`) or host UI-rule identifiers (Material,
TDesign, photo picker packages).

## Automatic check

`pnpm check:legacy` runs `scripts/check-legacy-removal.mjs`, and
`.github/workflows/legacy.yml` runs the same command on every push and pull
request (it has no path filter, so a mobile-only or docs-only change cannot skip
it). The script greps every tracked file for the identifiers above, case
insensitively where the name is a word, and fails on a match outside an explicit
exception.

- The exclusions are the list above: ADRs, the audit, this register,
  `docs/compatibility.md`, `STATUS.md` and applied migrations.
- A current file that must name a removed item (a guard, a comment that records
  the removal, a test that asserts rejection) is listed in `ALLOW` with the
  exact tokens it may contain and a reason. Listing one token does not allow a
  different one in the same file.
- An allowlist entry whose file no longer matches is a failure too, so the list
  cannot quietly grow into a blanket exclusion.

The check proves that no code, route, package or CI file references the legacy
system. It cannot prove that a production database or object store holds no
legacy rows or objects; that is row 54, `Blocked` on the owner export.
