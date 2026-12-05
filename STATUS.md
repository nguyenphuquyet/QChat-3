# STATUS

- **Specification:** QChat Mini App Platform — Engineering Specification **V8.7**
  (`QChat_MiniApp_Spec_V8_7.md`, supplied 2026-11-27).
- **Current milestone:** **M11 - QChat integration and production**, tasks 1-12
  done. The store, detail, install/update, library, launcher, telemetry, the
  legacy removal with its mechanical proof and the deployment notes are
  implemented; the exit check is section 22.15.
  **M10 — Desktop Developer IDE** is closed on code, tests and build (report
  §21.12).
  **M9 — Backend platform** is done on code, tests and build
  (report §20.18); deployment evidence stays `BLOCKED`. **M8 — iOS host** is
  closed on code, builds and the signing decision, with its device items
  `BLOCKED` (report §19). **M7 — Full runtime compatibility** is done on Node
  (report §17). The Android host and the iOS host are written in small modules
  (modules 1–6 pushed and green in CI, including the macOS simulator and
  unsigned-IPA builds). Only device evidence is `BLOCKED`.
- **M0 exit check:** `PASS` (commit `6cd467e`, pushed to `origin/feat/miniapp-v7`)
- **M1 exit check:** `PASS`; the real-device item is `BLOCKED` (no phone)
- **M2 exit check:** `PASS` (Node); the Android QuickJS build is host module 4 (CI green on `0772a75`) and the device run is `BLOCKED`
- **M3 exit check:** `PASS` (Node); device rendering and theme matrix are `BLOCKED`
- **M4 exit check:** `PASS` (Node); device API/network evidence is `BLOCKED`
- **M5 exit check:** `PASS` (Node); the Android host code was not written in M5, it is host module 1 now
- **M6 exit check:** `PASS` (Node-verifiable items); the Android host, Dart installer and metrics are now scheduled host work; the device run is `BLOCKED`
- **M7 exit check:** `PASS` (Node-verifiable items, report §17); every device item is `BLOCKED`, never passed
- **M8 exit check:** `PASS` (code, builds, decision; report §19); the iPhone run, signing and the device adapters are `BLOCKED`
- **M9 exit check:** `PASS` (code, tests, build; report §20.18); PostgreSQL/Redis/S3, the deployed worker/signer and the browser flows are `BLOCKED`
- **M10 exit check:** `PASS` (code, tests, build; report §21.12); the desktop click-through and installer launch are `UNVERIFIED`, and the phone preview, live cloud session and deployment are `BLOCKED`
- **PLAN:** `DONE`
- **M0:** `DONE`
- **M1:** `DONE` (device evidence `BLOCKED`)
- **M2:** `DONE` (Android engine build is host module 4)
- **M3:** `DONE` (device view/theme evidence `BLOCKED`)
- **M4:** `DONE` (device API evidence `BLOCKED`)
- **M5:** `DONE` (package/installer/storage; Android host is host module 1)
- **M6:** `DONE` (view client, threat model, adversarial tests; device run `BLOCKED`)
- **M7:** `DONE` (Node; report §17; device evidence `BLOCKED`)
- **M8:** `DONE` (code, builds, decision; report §19; device evidence and signing `BLOCKED`)
- **M9:** `DONE` (code, tests, build; report §20.18; deployment evidence `BLOCKED`)
- **M10:** `DONE` (code, tests, build; report §21.12; device preview/desktop click-through `UNVERIFIED`, deployment and device evidence `BLOCKED`)
- **M11:** `DONE` (code, tests, build; report section 22.15) and **deployed** to the
  VPS on 2026-11-30 (`d97c058`, image `qchat-backend:20261130-d97c058`, gateway
  fix `bb7db65`; section 22.16); device, store and crash-delivery evidence stays
  `BLOCKED`
- **WeChat runtime compatibility plan:** `IN PROGRESS` — see section 23 and
  `docs/compatibility/MASTER-PLAN.md`. Inventory: 928 entries, 337 `VERIFIED`,
  17 `IMPLEMENTED`, 21 `PARTIAL`, 400 `MISSING`, 46 `BLOCKED`, 41 `UNSUPPORTED`,
  63 `DEFERRED`, 3 `NOT_APPLICABLE`; PHASE 5, PHASE 3 and PHASE 2 are closed,
  and PHASE 4 is in progress (network/storage/file).
- **Last updated:** 2026-12-05

## 1. Where the work stands

### Done

- Re-read rule applied: the whole V8.7 specification, `AGENTS.md`,
  `apps/mobile/AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/MINIAPPS.md`,
  `docs/DEPLOYMENT.md`, `docs/MINIAPP-DEVELOPER-GUIDE.md`, `README.md`.
- Repository, git history and environment audited; audit report written:
  `docs/audit/M0-AUDIT.md`.
- All 80 public repositories of `wechat-miniprogram` listed with license, last
  push, archive state and size: `docs/audit/wechat-miniprogram-repos.md`.
- Reuse-versus-build decision: `docs/adr/001-reuse-versus-build.md`.
- Container integration decision: `docs/adr/002-container-integration.md`.
- Module layout decision: `docs/adr/003-module-layout.md`.
- Minimum Android decision: `docs/adr/004-minimum-android.md`.
- Pinned WeChat base library: `docs/adr/005-pinned-base-library.md`.
- Theme ownership: `docs/adr/006-theme-ownership.md`.
- Backend shape: `docs/adr/007-backend-modular-monolith.md`.
- Package format and signing: `docs/adr/008-package-format-signing.md`.
- Removal register: `docs/qapp-removal.md` (54 items).
- Compatibility matrix: `docs/compatibility.md` (all `Not started`).
- Store policy analysis: `docs/store-policy.md`.
- Baseline checks: `pnpm typecheck` pass; `pnpm test` 32 pass; `flutter analyze`
  "No issues found!".
- M1 contracts in `packages/miniapp-contracts` (bridge, lifecycle, permissions,
  components, APIs, manifest, renderer, theme, performance, errors) with 41
  tests.
- M1 spike: `packages/miniapp-service-runtime` (11 tests) and
  `packages/miniapp-view-runtime` (9 tests, including the round trip).
- Engine ADR 009; isolation guard `scripts/check-miniapp-isolation.mjs` wired
  into CI; `pnpm test:miniapp` added.
- M2 slice 1: `ServiceEngine` contract, a real Node `vm` adapter with no host
  globals, string code generation disabled and a wall-clock limit (8 tests), and
  the host bridge client with allowlist, ids, timeout, cancellation, close and
  binding checks (9 tests).
- M2 slice 2: the in-engine JavaScript SDK (`App`, `Page`, `Component`,
  `getApp`, `getCurrentPages`, `setData`, tracked timers) and a confined
  relative module loader; 7 tests, including a nested `require`, a cache hit and
  a path that escapes the package.
- M3: WXML parser and compiler (directives, templates, events, dataset, typed
  render tree), safe expression evaluator, WXSS compiler (`rpx`, `@import`,
  scoping, theme selectors), seven P0 custom elements with a dependency-free
  bootstrap, path-based `setData` ops with a `seq`-ordered render session, and
  diagnostics with file/line/column/code — 63 compiler and 36 view tests.
- M3 sample: `packages/miniapp-examples-v2/qchat-hello` in native source format,
  compiled and run end to end by `packages/miniapp-test-harness` (engine → SDK →
  compiler → view → DOM tap → patch); 7 tests.
- M4: the `wx` facade (navigation, storage, `request`, interaction and
  system-info calls) with callback and Promise forms, the engine navigation
  primitive (open/redirect/reLaunch/switchTab, tab reuse, stack limit, lifecycle)
  and the host API dispatcher (route/URL policy, quota, key rules, corruption,
  modal ids, request allowlist and limits) — 66 service tests.
- M4 sample: `qchat-hello` gains an about page (navigateTo/navigateBack) and a
  durable storage demo; the harness renders a page stack and answers the
  synchronous channel, and a fixture covers async storage, `wx.request` and the
  toast event — 13 harness tests.
- M4 ADR 010 (synchronous API channel and network transport seam) amends ADR 009;
  compatibility §1.1 rows are `Experimental`/`Partial` with linked tests.
- M5: `.qxpkg` builder and verifier (ZIP, per-file SHA-256, Ed25519 manifest
  signature, limits, path/extension rules, runtime gate), the compiler's
  `build/view.json` artifact, the installer (`PackageStore`: staging, atomic
  rename, two versions, rollback, revocation, downgrade) and per-app storage
  (`FileStorageAdapter`: key hashing, quota, corruption) — 74 compiler tests.
- M5 proof: an installed `qchat-hello` package runs from `build/view.json` with
  no compiler on the path (`loadInstalledPackage`), including a refused bundle
  mismatch and a refused source-only package — 16 harness tests.
- M5 ADR 011 fixes the installed layout, the bundle format and the Android host
  seam. The Kotlin host is host module 1 (see below); the device run stays
  `BLOCKED` until the owner installs the CI debug APK.
- Environment report below; Appendix A assumptions below.

### In progress

- **Host implementation (owner correction, 2026-11-28).** `BLOCKED` applies to
  real-device evidence, production access and owner inputs only, never to writing
  code. The Android host was written first, in small modules, then iOS. Modules
  1–6 are written: the Kotlin WebView host, the M1
  spike screen plus the Flutter host screen, the Dart verifier and installer
  (ADR 016), the QuickJS service runtime (ADR 017), the iOS WKWebView host
  (ADR 018) and the iOS JavaScriptCore service runtime (ADR 019). Modules 1–6
  are pushed and green in CI, including the macOS simulator and unsigned-IPA
  jobs (module 5: push run `46148973449`, PR run `46149239157`; module 6: push
  run `46158915594`, PR run `46158920413`). Every device claim stays
  `UNVERIFIED`/`BLOCKED`.
- M8 task 1 (iOS host parity audit) is done. The two hosts agree on binding
  validation, origin and navigation, the asset allowlist, the CSP, the bridge
  envelope/limits/codes, the per-view and installer channels and the bundle
  read. One drift was fixed: iOS disabled inline media playback, which would
  force fullscreen and ignore the `playsinline` of the `wx-video` component;
  `MiniAppWebView.swift` now allows inline playback while PiP stays off and
  autoplay stays gated. ADR 018 §6 and ADR 020 are amended; the macOS jobs
  compile the change, and iPhone behaviour stays `BLOCKED`.
- M8 task 2 (signing and distribution decision) is done. ADR 021 separates the
  development track (CI simulator app and unsigned IPA, build evidence only)
  from the distribution track (owner-signed device build, TestFlight, App
  Store), puts every Apple credential in the owner's hands and forbids a
  side channel. `docs/store/apple-4.7.2-request.md` drafts the permission
  request: every native capability, the web alternative that falls short, the
  consent model and the `Unsupported` fallback. Submitting the request and
  signing are `BLOCKED` on owner question 5.
- M9 task 1 (task plan and ADR 007 confirmation) is done. The plan in §20 fixes
  the `/api/v1` route map, one module folder per domain under
  `src/modules/v1/`, reuse of the existing session/auth/rate-limit/Prisma/S3/
  audit services, the isolated build worker and signing service, the automatic
  publication rule (no manual review; `suspended`/`revoked` stay operator
  controls) and the label split: CI green is `VERIFIED` for builds and tests,
  while database, storage, worker and deployment evidence is `BLOCKED` on
  production access.
- M9 task 2 (`/api/v1` foundation) is done. `src/services/api.ts` sends
  `/api/v1/*` to `src/modules/v1/` before the legacy switch, so
  `/api/miniapps/*` is untouched. The router owns the `{data, requestId}` /
  `{error:{code,details}, requestId}` envelope, the `X-Request-Id` echo, the
  three access levels (`public`, `user`, `operator`), the 128 KB JSON body
  limit, the Redis rate limit, the `WEB_ORIGIN` CORS rule, the error mapping
  and the audit seam; ADR 022 records it. Two real routes exist (the service
  descriptor and `/api/v1/health`); no stub route is registered. 24 new tests
  and the existing 32 pass locally, and `pnpm typecheck` is clean.
- M9 task 3 (auth and developers) is done. `Developer`, `DeveloperMember`,
  `DeveloperInvitation` and `DeveloperApiKey` are added to the Prisma schema
  with one migration; `GET /developers/me` creates the account and its OWNER
  membership on first access, `PATCH /developers/me` edits it, and
  `POST/DELETE/GET /auth/developer/*` reuse the existing QChat session and
  password check instead of a second login system. Team routes cover members,
  email-bound single-use invitations, and API keys that are hashed, scoped,
  listed without their secret and rotated or revoked; OWNER and ADMIN manage
  the team, VIEWER cannot, and the OWNER member is protected. The routes take
  an injected store/auth port, so 26 role and validation tests run without
  PostgreSQL. ADR 023 records the identity, role and key rules, including the
  deliberate split from the legacy `MiniAppApiKey` until M11. Key verification
  and email delivery arrive with their consumers (tasks 5 and 13).
- M9 task 4a (apps) is written. `GET/POST /apps`, `GET/PATCH /apps/:appId` and
  `POST /apps/:appId/transfer` adapt the existing `MiniApp` row: the list is
  scoped to the caller's developer account, every member may read, every role
  except VIEWER may create or edit, and only the OWNER may transfer. `appId`
  is immutable and validated by the contracts package; `requestedPermissions`
  goes through `validateDeclaredPermissions`; `status` is never accepted from a
  developer and the DRAFT/PUBLISHED/SUSPENDED/REVOKED transitions live in one
  tested function. A transfer moves the app and its projects to an existing
  QChat user, refuses self-transfer and revoked apps, and guards the race with
  a scoped `updateMany`. ADR 024 records the rules; 11 tests pass.
- M9 task 4b (projects) is written. `GET/POST /apps/:appId/projects`,
  `GET/PATCH/DELETE /projects/:id` and `PUT /projects/:id/source` add the
  `MiniAppProject` table: a private source tree per app, a unique immutable
  slug, and one revisioned ZIP per upload. The source lives under
  `sources/<appId>/<projectId>/r<revision>-<nonce>.zip`, with a key validator
  separate from the build prefix, so a package can never read or overwrite
  source. Upload is the router's only binary route (`application/zip`, 8 MB);
  it is checked structurally (safe ZIP, one `app.json`, safe pages and
  subpackages) before anything is stored, and a concurrent upload loses with
  `SOURCE_CONFLICT` instead of overwriting a revision a build may be reading.
  ADR 025 records the rules; 14 project tests and 5 router tests pass.
- M9 task 5a (build jobs) is written. `MiniAppBuild` pins a project, its
  `sourceRevision` and a version unique per app; `GET/POST
  /projects/:id/builds`, `GET /builds/:id`, `POST /builds/:id/cancel` and
  `POST /builds/:id/retry` write and read jobs but never compile. Redis holds
  only ids; the row is the job. Cancel is honest: a queued build is cancelled,
  a running one only records `cancelRequestedAt` until the worker stops. A
  queue failure is recorded as `FAILED`/`QUEUE_UNAVAILABLE` and returns 503
  instead of claiming a build is queued. A project with builds cannot be
  deleted (`PROJECT_HAS_BUILDS`). ADR 026 records the rules; 11 tests pass.
- M9 task 5b (the worker) is written. `apps/server/worker/` is a separate
  process (`pnpm --filter @qchat/server worker`) that claims an id, re-reads the
  row and the pinned revision, compiles in a forked child process that is killed
  on timeout or cancel, stores the `.qxpkg` at
  `artifacts/<appId>/<buildId>/<sha256>.qxpkg` and records
  `SUCCEEDED`/`FAILED`/`CANCELLED` with a capped log and diagnostics. A missing
  key fails builds with `SIGNING_KEY_MISSING` instead of hanging; a sweeper
  re-enqueues undelivered `QUEUED` rows and fails `RUNNING` rows with no worker
  (`WORKER_LOST`). The worker is excluded from the Next type check and is the
  only server code that imports the full compiler. ADR 027 records the rules;
  14 new tests pass, including a real fork-and-verify round trip.
- M9 task 6 (packages) is written. `MiniAppPackage` is the immutable record of a
  successful build: it stores the artifact key, SHA-256, size, signing key id and
  the signed manifest, and it is created by the worker in the same transaction
  that marks the build `SUCCEEDED`, so a succeeded build always has exactly one
  package and a package is never rewritten. `GET /builds/:id/package` and
  `GET /packages/:id` return metadata plus a 120-second signed download; the
  storage key never reaches the client and there is no write route. Another
  account's package is a 404, and a build without one is `PACKAGE_NOT_FOUND`.
  ADR 028 records the rules; 6 new tests pass.
- M9 task 7 (signing service) is written. `apps/server/signer/` is a separate
  process that owns every Ed25519 key in a JSON registry (mode 0600) with
  `ACTIVE`/`RETIRED`/`REVOKED` states, atomic persistence, rotation and one-way
  revocation over an internal bearer-token HTTP channel
  (`POST /internal/sign`, `POST /internal/keys/:id/rotate`,
  `POST /internal/keys/:id/revoke`, `GET /internal/keys`, public `/health`). The
  compiler gained `preparePackage`/`finalizePackage`, so the worker sends the
  canonical manifest to the signer and never holds a key; the worker now fails
  with `SIGNING_UNAVAILABLE` (or the signer's own code) instead of
  `SIGNING_KEY_MISSING`. ADR 029 records the rules; 13 new signer tests and a
  real signer in the worker tests pass, and a manual process check rotated,
  revoked and restarted with the change persisted.
- M9 task 8 (versions and releases) is written. A successful build publishes its
  version automatically: the worker writes `MiniAppVersionState` in the same
  transaction as the package, so there is no review record and no `DRAFT`.
  Revocation is one-way, needs a reason and is refused while a release serves
  the version (`VERSION_IN_RELEASE`). The channels `stable`, `beta` and `canary`
  each hold one release with an optional previous version and a 1–100% rollout;
  the cohort is `sha256(appId:channel:userId) mod 100`, and a publish or rollback
  is guarded by the release's `updatedAt` so a concurrent write is
  `RELEASE_CONFLICT`. Every change appends an event. A first release also moves
  a `DRAFT` app to `PUBLISHED`; suspension and revocation stay operator-only.
  ADR 030 records the rules; 26 new tests pass.
- M9 task 9 (distribution) is written. The store is a read-only projection:
  `GET /store/apps` lists up to 50 `PUBLISHED` apps with a `stable` release,
  `GET /store/apps/:appId` discloses the app metadata, the current release, the
  caller's cohort and the manifest's `minRuntimeVersion`, `entry`, `pages` and
  `permissions`, and `GET /store/apps/:appId/download` resolves the rollout and
  returns a 120-second signed URL with `sha256`, `bytes` and `keyId`. Suspended
  and revoked apps are `APP_NOT_FOUND`; the storage key never leaves the server.
  ADR 031 records the rules; 7 new tests pass.
- M9 task 10 (permissions and compatibility) is written. The catalog is the
  contracts catalog (public, no second list); `GET /apps/:appId/permissions`
  reports the next build's declaration, the stable release's signed
  permissions and the pending difference, and `POST` replaces the declaration
  for a non-VIEWER, rejecting unknown ids and unchanged sets. `GET
  /compatibility` is a runtime-version matrix derived from the contracts, and
  `GET /compatibility/:runtimeVersion` answers current/older/newer/unknown
  without restating the measured feature matrix. ADR 032 records the rules and
  the "operator revoke" conflict; 17 new tests pass.
- M9 task 11 (analytics and crashes) is written. A host reports one of six
  contract events or a crash against `(appId, version, sha256)`; the server
  checks the package identity, then stores the row for the QChat session user.
  Developers read an aggregate summary (event counts, opens per version,
  runtime errors per code, a daily series) and crashes grouped by a
  server-computed fingerprint, scoped to their account; the reporting user id
  is stored but never returned. `pnpm --filter @qchat/server telemetry:prune`
  enforces 90-day analytics and 180-day crash retention. ADR 033 records the
  contract, the "public means no developer session" reading and the retention
  rule; 16 new server tests and 2 contract tests pass.
- M9 task 12 (audit) is written. Every audited mutation writes one
  `MiniAppAuditEvent` row with the actor, role, action, target, request id,
  method, path and time; `GET /audit` is operator-only (the `audit` section),
  filters by actor/action/target/time, pages by `seq`, adds a chain check with
  `verify=1` and exports CSV on the same route; `GET /audit/:id` reports the
  row's hash and its link. Rows are append-only through the API, a database
  trigger and a SHA-256 `prevHash`/`hash` chain serialized by an advisory lock.
  ADR 034 records the rules, the truncation limit and the accepted
  non-atomicity gap; 14 new tests pass.
- M9 task 13 (Developer Center) is written. `/developer` is a compact v1 client
  over the new surface: apps, projects and source upload, builds with logs and
  package download, versions and release notes/revocation, channel releases with
  rollout and rollback, permission declarations, analytics and crashes. It
  talks to `/api/developer/v1/*`, a proxy that exchanges the httpOnly session
  cookie for a short-lived access token server-side, so no token reaches
  JavaScript, and requires `x-qchat-csrf: 1` on every mutation. The legacy
  dashboard is preserved at `/developer/legacy` until M11. ADR 035 records the
  proxy, the origin rule, the role gating and the retirement plan.
- M9 task 14 (Admin Console) is written. `/admin` is a four-section operator
  console over `/api/admin/v1/*`, gated by the `miniapps`/`audit` management
  sections and a manager-only `qchat_admin` httpOnly session. Apps can be
  suspended (only from `PUBLISHED`) or revoked (final) with a required reason
  stored on the row; developer API keys can be revoked with a reason; crashes
  are grouped across apps for triage; audit search, chain verification and CSV
  export stay on `GET /audit`. The shared `v1-proxy.ts` serves both consoles.
  The legacy dashboard is preserved at `/admin/legacy` until M11. ADR 036
  records the four added reads, the lifecycle rules and the section split.
- M9 exit check (task 15) is `PASS` for code, tests and build (§20.18): all
  fifteen tasks are done, 220 v1 tests prove authorization, the audit chain and
  the no-review rule, and `pnpm build` lists every surface. PostgreSQL/Redis/S3,
  the deployed worker/signer and the browser flows remain `BLOCKED`.
- Module 3 evidence: `apps/mobile/test/fixtures/miniapp/` holds four `.qxpkg`
  fixtures generated by `pnpm --filter @qchat/miniapp-compiler fixture:miniapp`
  from a fixed Ed25519 seed; `miniapp_package_test.dart` (11 tests) and
  `miniapp_installer_test.dart` (8 tests) pass locally, and `flutter analyze` is
  clean. CI is the build authority; the last green `Analyze and test` job is for
  `46cffaa`.
- Module 4 evidence: `packages/qchat_miniapp_quickjs` vendors QuickJS 2026-06-04
  (MIT, SHA-256 recorded in `VENDORED.md`) and builds `libqchat_quickjs.so` with
  CMake for `arm64-v8a`, `armeabi-v7a` and `x86_64`. The JNI bridge and the
  `qchat/miniapp/service` channel are written; the Dart wrapper parses the JSON
  envelope (6 tests pass locally). CI on `0772a75` compiled the native library
  for all three ABIs in both the debug and the release APK job (push run
  `46138664495`, PR run `46138669727`); that is `VERIFIED` for "the three ABIs
  compile and package" only. Evaluation on a phone is `UNVERIFIED`. The M1 spike
  screen (`/miniApps/spike`) now has a service check: create, `1 + 1`, a Unicode
  string, a thrown error, a 300 ms timeout on a bounded five-second loop, then
  close, printing each envelope. It is the on-device evidence path for this
  module and has not run yet.
- Module 5 evidence: `packages/qchat_miniapp_webview/ios/qchat_miniapp_webview/`
  is a Swift package (`Package.swift`, iOS 15) with `MiniAppOrigin` (scheme
  `qchat-app`, host `app`, the same `/qchat/<appId>/<version>/` layout and id
  rules), `MiniAppSchemeHandler` (`WKURLSchemeHandler`, extension allowlist,
  symlink/traversal checks, host page and host scripts), `MiniAppWebView`
  (`WKWebView`, `WKScriptMessageHandler`, main-frame/URL checks, navigation
  policy, error queue, start/CSS injection), the view factory, the installer
  channel and the plugin. `MiniAppHostPage` serves `qchat-bridge.js`, which maps
  `window.qchatViewBridge.postMessage` onto
  `window.webkit.messageHandlers.qchatViewBridge`, so `qchat-view.js` is
  unchanged. The Dart widget now returns `UiKitView` on iOS and `AndroidView` on
  Android. ADR 018 records the custom scheme, the `qchat-app:` CSP (an opaque
  origin makes `'self'` match nothing) and the lifecycle. CI on `5bfac17` and
  `d265ab0` built the simulator app and the unsigned IPA (push run
  `46148973449`, PR run `46149239157`); that is `VERIFIED` for "the Swift
  package compiles and links" only. Nothing has run on a device or simulator.
- macOS minutes used: about **115** — module 5 cost ~44 (push run
  `46148973449`: 10.5 + 10.5; PR run `46149239157`: 10.0 + 10.3; cancelled PR
  run `46148977119`: ~1.2 + 1.2). Module 6 cost ~26 (push run `46158915594`:
  Simulator 5.2, IPA 5.4; PR run `46158920413`: 8.3 + 7.4). M7 task 4 cost ~28
  (failed PR run `46211495366`: Simulator 10.0, IPA 1.7; green PR run
  `46214133231`: 7.3 + 8.6). M7 task 5 cost ~17 (PR run `46217572609`:
  Simulator 8.7, IPA 8.4; push run `46217568031` skipped both). The two macOS
  jobs run in parallel; a warm-cache module costs about 10–16 minutes per run
  pair.
- Module 6 evidence: `packages/qchat_miniapp_quickjs/ios/qchat_miniapp_quickjs/`
  is a Swift package (`Package.swift`, iOS 15, links `JavaScriptCore`) with
  `MiniAppServiceEnvelope` (the same `{"ok":...}` envelope, defaults and
  `TimeoutError` message as the Android JNI), `MiniAppJSRuntime` (one
  `JSContext`, the serial `qchat-jsc` queue, `JSON.stringify` captured before
  any Mini App script, timeout with runtime poisoning), `MiniAppServiceHost`
  (`create`/`eval`/`destroy` on `qchat/miniapp/service`, the same
  `SERVICE_INVALID_REQUEST`) and `QchatQuickjsPlugin` (registration and
  `detachFromEngine`). ADR 019 records the capability differences: JavaScriptCore
  has no public heap/stack ceiling, so the limits are accepted but not enforced,
  and a timed-out runtime is discarded instead of reused. The spike is now
  enabled on iOS debug builds and its timeout script is a bounded loop so the
  abandoned iOS thread exits. CI on `05fcbdb` built the simulator app and the
  unsigned IPA in both runs (push run `46158915594`, PR run `46158920413`); that
  is `VERIFIED` for "the Swift package compiles and links" only. Evaluation,
  timeout and poisoning on a phone stay `UNVERIFIED`.
- M7 task 3 (WXS) is done on Node. `packages/miniapp-compiler/src/wxs.ts` parses
  `.wxs` and inline `<wxs>` into the typed AST in
  `packages/miniapp-contracts/src/wxs.ts`; `packages/miniapp-view-runtime/src/wxs.ts`
  runs it in a tree-walking interpreter with cloned values, per-type member
  allowlists, `__proto__`/`prototype`/`constructor` rejected, a 1,000,000-step
  budget and a depth-64 call limit. The WXML compiler accepts `{{ m.fn(x) }}`
  and `wxs:m.fn` events, resolves literal `require` at build time and refuses
  WXS in components. The service dispatches `wxs:` events through
  `invokeWxsEvent`, including `ownerInstance.callMethod`; the harness shares one
  page runtime between rendering and events. ADR 013 records the subset, the
  isolation rules, the limits and the service-side latency difference. Tests:
  compiler 102 (including 17 WXS), service 80 (4 WXS), harness 21, contracts 51,
  view-runtime 49, view-web 26; `pnpm typecheck`, `pnpm test:miniapp` and
  `pnpm check:miniapp` pass locally. CI on `0f2e2d4` is green (push run
  `46166322775`: Detect iOS changes, Analyze and test, Build web, Build debug APK
  and test the WebView host, Build apk; the two macOS jobs were skipped because
  no iOS code changed, so this task used no macOS minutes). That is `VERIFIED`
  for the Linux build and tests only; device behaviour is `UNVERIFIED`.
- M7 task 4 (source targets) is done on Node and Dart. Subpackages are validated
  once in `packages/miniapp-contracts/src/subpackages.ts` and merged into the
  signed manifest `pages` table, the view bundle marks each page's owner and an
  independent page loses `app.wxss`, app-level `usingComponents` and every file
  or literal `require` outside its root. `packages/miniapp-compiler/src/npm.ts`
  copies compatible CommonJS packages under `npm/` and rewrites the call, so the
  Service Runtime resolver is unchanged. `source-target.ts` detects native,
  UniApp and Taro output. The Dart installer parses the same field. ADR 014.
  Tests: contracts 60, compiler 127, service 80, harness 21, Dart parser 17;
  CI is green on `5f94db7` (push run `46214126540`, PR run `46214133231`). That
  is `VERIFIED` for the builds only; a device run stays `UNVERIFIED`.
- M7 task 5 (remaining APIs) is done on Node. The API registry gains 18 M7
  entries (the WeChat APIs plus `qchat.setColorScheme` and the internal
  `qchat.task`), and the bridge allowlist is still derived from it. The API host
  gained one permission gate for both channels (implicit `network`/`storage`
  granted, every prompted permission denied unless the host grants it), typed
  bar and action-sheet events, the host-measured capsule rectangle, and one
  narrow adapter seam per device capability: clipboard, media picker, scanner,
  location, upload/download, WebSocket, login and the runtime theme control. An
  absent adapter is `API_UNSUPPORTED`; an adapter failure keeps its code through
  `ApiAdapterError`/`errorFromAdapter`. `wx.uploadFile`, `wx.downloadFile` and
  `wx.connectSocket` return task objects whose ids the SDK generates
  (`u`/`d`/`w`), and progress/socket events arrive through
  `notifyTask` → `SdkRuntime.taskEvent` → `__qchatTaskEvent`. The theme switch
  keeps ADR 006's single owner: the host stores the declaration, re-themes the
  view and pushes `wx.onThemeChange`; the Node sample host does exactly that.
  `wx.login` is a seam only (the server exchange is M9/M10), and
  `wx.createInnerAudioContext`/`wx.getFileSystemManager` fail loudly as
  `API_UNSUPPORTED`. ADR 015. Tests: contracts 60, service 106 (18 API host, 8
  SDK), harness 22; `pnpm typecheck`, `pnpm test:miniapp` and
  `pnpm check:miniapp` pass locally. Device work stays `BLOCKED`; every device
  claim is `UNVERIFIED`.
- M7 task 6 (P2 components) is done on Node. `video` is `Partial`: `wx-video`
  wraps one HTML `<video>`, reflects seven props, emits six events, and serves
  only packaged `src`/`poster` — a network or `data:` source is refused with
  `error`. `canvas`, `map` and `camera` were `Unsupported` at the time; the
  compiler turned that registry status into `COMPONENT_UNSUPPORTED` at the
  source location instead of shipping a blank element. `p2ComponentsAccountedFor()`
  keeps every P2 either drawn or explicitly unsupported. ADR 020. Tests:
  contracts 61, compiler 128, view-runtime 55; `pnpm typecheck`,
  `pnpm test:miniapp` and `pnpm check:miniapp` pass locally; the view bundle and
  WebView assets were regenerated. Device playback, codecs and the capture paths
  stay `BLOCKED`.
- Follow-up: `canvas`, `map` and `camera` are now implemented in the WebView and
  are `Partial`, not `Unsupported`. The runtime keeps one component system and
  adds no native view: `<canvas>` is a real `<canvas>` 2D context with DPR
  sizing and PNG/JPEG export; `<map>` is a Mercator canvas with DOM markers and a
  provider adapter (`window.__qchatMapProvider`), falling back to a vector grid
  when no provider is installed; `<camera>` is `getUserMedia` with front/rear,
  flash, lifecycle pause/resume, `initdone`/`stop`/`error` and `takePhoto`. Page
  JS stays in the Service Runtime, so drawing, capture and map navigation travel
  over a new `view.command` channel and answer through the reserved
  `__qchatViewCommand` handler; the device host, simulator, test harness, Dart
  service host and both native WebViews route it without a new bridge kind.
  `wx.createCanvasContext`, `wx.canvasToTempFilePath`, `wx.createCameraContext`,
  `wx.createMapContext`, `wx.createSelectorQuery` and `wx.getWindowInfo` are
  registered. Android `onPermissionRequest` and iOS `WKUIDelegate` grant camera
  capture (`UNVERIFIED` until CI). Gaps: no online tiles under the CSP, iOS
  `qchat-app:` is not a secure context, `mode="scanCode"` is unsupported,
  `hidpi` is always applied, `type="webgl"` is refused. Tests: contracts 67,
  compiler 143, service 116, view-runtime 102, view-web 36, device-host 17,
  harness 32; `pnpm typecheck` and `pnpm check:miniapp` pass. Device camera, map
  tiles and canvas pixels stay `UNVERIFIED`.
- Follow-up: `page-meta` and `navigator` are implemented and `Partial`, so
  `pages/c-nav` no longer reports `WXML_UNKNOWN_COMPONENT` (one `page-meta`, six
  `navigator`). `page-meta` writes `background-color`/`root-font-size` on the
  page root, `page-style` on `#qchat-root`, and forwards the navigation-bar
  values to the mobile host for the status bar; the client scopes the snapshot
  to a connected-element token, so a stale teardown cannot reset the next page.
  `navigator` keeps its children and WXSS in the light DOM, paints hover with
  DOM/CSS, de-duplicates rapid taps, and sends a tap through the one navigation
  engine (`navigate`/`redirect`/`switchTab`/`reLaunch`/`navigateBack`) as the
  reserved `__qchatNavigator` event. The host acks with `view.command`
  (`tag: "navigator"`), so `success`/`fail`/`complete` are the engine's real
  result; `target="miniProgram"` is refused with `API_UNSUPPORTED`. QChat has no
  title bar (ADR 041), so `navigation-bar-title-text` is recorded, not drawn,
  and a successful navigation cannot deliver `success`/`complete` back to the
  page it leaves. No native view, second stack or second transition engine was
  added. ADR 044. Tests: contracts 71, compiler 144, service 116, view-runtime
  110, view-web 45, device-host 27, harness 41; `pnpm typecheck`,
  `pnpm test:miniapp` and `pnpm check:miniapp` pass. Device taps and the system
  bar stay `UNVERIFIED`.
- M7 task 7 (report and exit check) is done on Node. `docs/compatibility.md` has
  no stale "is M7" note left: the permission gate, component rendering, API
  implementation, npm/subpackages, the tab bar, custom components and
  `qxColorScheme` now point at their section or ADR. §17 records the task
  results, the checks and the exit check: `PASS` for the Node-verifiable items,
  `BLOCKED` for every device item, `VERIFIED` only for the CI builds.
- M7 task 1 (P1 components) and task 2 (custom components) are done on Node.

### Done (M6)

- M6 MVP validation: task plan (§14), the threat model
  (`docs/security/threat-model.md`), ADR 012 and the View WebView client are
  written. `packages/miniapp-view-web` applies tree/ops to a browser DOM, writes
  `data-theme` and `color-scheme` on the page root, forwards `bind`/`catch`
  events and ships a 50.6 KB dependency-free bundle that a `vm` test evaluates.
  The package adversarial tests cover ZIP64, encryption, symlinks and tampering.
  The Android host, the Dart installer and the measurements were not written in
  M6; they are host work now, and only the device run is `BLOCKED`.

### Blocked

| Item | Needs | Effect |
|---|---|---|
| Android device evidence (M1 spike, M6 MVP, host modules 1–4, M7 adapters, task lifecycle, theme switch, video playback) | A real phone that can install the CI debug APK | Device items stay `BLOCKED`, never passed; code is written without the phone |
| iOS device evidence (M8, host modules 5–6) | A real iPhone + signing; the macOS simulator and unsigned-IPA builds are green in CI | iOS device items `BLOCKED` |
| Performance targets (section 9.1) | The reference low-end device | All values `BLOCKED` |
| Production app migration (section 12.5) | Owner-supplied export (name, owner, users, features, size) | Per-app decisions `BLOCKED`; apps stay on legacy |
| Production access (M11) | Owner-provided, least-privilege credentials | Production items `BLOCKED` |

### Next task

M9 task 5 is done: `MiniAppBuild`, the queue, the create/list/read/cancel/retry
routes, ADR 026 and the worker process (ADR 027) are written, and `pnpm test:v1`
is 106/106 (14 new worker tests). The worker claims an id, compiles the pinned
revision in a killable child process, stores the artifact and records the
result. Continue with **task 6 (packages)**: turn a successful build into a
`MiniAppVersion`-compatible package row — immutable `.qxpkg`, SHA-256, storage,
signed download — without a review step. The plan and route map are in §20.

### Host modules (Android first)

| # | Module | State | Evidence |
|---|---|---|---|
| 1 | `packages/qchat_miniapp_webview`: Kotlin WebView + `WebViewAssetLoader` + `WebMessageListener`, Dart `AndroidView` API, JVM tests | Written and pushed (`46cffaa` fixed the two Kotlin compile errors); CI builds the debug APK and runs the JVM tests | Kotlin host + 3 JVM test classes; `flutter analyze` clean; device `UNVERIFIED` |
| 2 | M1 spike screen + Flutter host screen (`apps/mobile/lib/features/miniapps_host`, route `/miniApps/spike`) | Written and pushed (`830fc7d`) | `flutter analyze` clean; the spike renders the fixture bundle; device `UNVERIFIED` |
| 3 | Dart verifier + installer and Ed25519 choice (ADR 016) | Written; local tests green; pushed with this task | 4 committed `.qxpkg` fixtures, 19 Dart tests, `cryptography` 2.9.0; device `UNVERIFIED` |
| 4 | QuickJS JNI + Gradle/CMake for three ABIs (`packages/qchat_miniapp_quickjs`, ADR 017) | Written and pushed (`0772a75`); CI green on both runs | Vendored QuickJS 2026-06-04, `libqchat_quickjs.so` for 3 ABIs in the debug and release APKs, `qchat/miniapp/service`, 6 Dart envelope tests, spike check wired; device `UNVERIFIED` |
| 5 | iOS host: `WKWebView` + `WKURLSchemeHandler` + `WKScriptMessageHandler` (`packages/qchat_miniapp_webview/ios`, ADR 018) | Written and pushed (`5bfac17`); macOS simulator and unsigned-IPA jobs green on push run `46148973449` and PR run `46149239157` | Swift package + 12 sources, Dart `UiKitView` branch, ADR 018; `VERIFIED` for builds only; device `UNVERIFIED`; macOS minutes used: ~44 |
| 6 | iOS service runtime: JavaScriptCore behind `qchat/miniapp/service` (`packages/qchat_miniapp_quickjs/ios`, ADR 019) | Written and pushed (`05fcbdb`); macOS simulator and unsigned-IPA jobs green on push run `46158915594` and PR run `46158920413` | Swift package + 4 sources, same envelope and channel, timeout poisoning, ADR 019, iOS spike enablement; `VERIFIED` for builds only; device `UNVERIFIED` |

CI: `.github/workflows/flutter.yml` now has a Linux-only debug-APK job that also
runs the plugin's JVM tests, and the two macOS jobs run only when
`apps/mobile/ios/**` or `packages/*/ios/**` changed (or on manual dispatch).
Because the app depends on `packages/qchat_miniapp_quickjs`, the APK jobs now
compile the vendored QuickJS for the three ABIs as well. A successful CI build
is `VERIFIED` for "builds" only, never device evidence.

### How to verify M0

```powershell
Get-Content STATUS.md
Get-Content docs/audit/M0-AUDIT.md
Get-Content docs/qapp-removal.md
Get-Content docs/compatibility.md
Get-Content docs/store-policy.md
Get-ChildItem docs/adr
pnpm typecheck
pnpm test
cd apps/mobile; E:\flutter\bin\flutter.bat analyze --no-pub
```

## 2. PLAN

### 2.1 Scope

Build the QChat Mini App Platform that runs Mini Apps written with WeChat Mini
Program conventions (WXML, WXSS, JavaScript, `wx.*`) inside QChat, using the
system WebView for page content and a separate Service Runtime for logic, and
**completely remove the legacy QApp system** (section 12). Compatibility is
incremental and measured against the pinned base library; no claim of full
WeChat compatibility is made.

Fixed architecture (section 0.1): system WebView (Android WebView, iOS
WKWebView); no same-layer rendering, custom Chromium, third-party kernels, hole
punching or Flutter-drawn Mini App content; native code only for the host, logic
runtime, bridge, APIs and full-screen native screens; service and view runtimes
separate (WXS is the only view-layer script, isolated); performance targets or a
measured deviation; theme owned by `qxColorScheme`.

### 2.2 Milestones and task lists (section 11)

| Milestone | Tasks | Done when |
|---|---|---|
| **M0 — Audit and plan** (no production code) | Audit repository, stack, legacy QApp, reusable parts, data, users, risks; git history of the earlier WebView runtime; environment report; reuse-vs-build ADR with the repository/license review; container integration and module locations; store policy; sample apps; `docs/qapp-removal.md`; `docs/compatibility.md`; migration options; Appendix A assumptions | Audit, plan, register, compatibility, STATUS exist; exit check passes |
| **M1 — Contracts and technical spike** | Short contracts (theme boundaries, bridge transport); ADRs; spike in the new modules; service sends data to view and a tap returns; real Android phone evidence | Spike verified on a real phone (or `BLOCKED`); spike report; exit check |
| **M2 — Service Runtime and bridge** | Engine, module loading, lifecycle, bridge, timers, tests | Contracts and tests pass; engine ADR |
| **M3 — View Runtime and build tool** | WXML/WXSS compilation, P0 components, `setData`, events, theme handling, diagnostics | P0 renders; diagnostics with file/line/column/code; tests |
| **M4 — APIs and navigation** | MVP APIs and page stack | All MVP APIs with tests |
| **M5 — Package and Android host** | Packaging, signing, verification, installation, rollback, storage isolation | `.qxpkg` verified; tamper tests; atomic install/rollback |
| **M6 — MVP validation** | Sample app end to end on real Android, more than one WebView version where available; section 9.1 metrics; bridge/package threat model | MVP report, measured performance, real-device evidence |
| **M7 — Full runtime compatibility** | P1/P2 components, remaining APIs, WXS, npm/subpackages/UniApp/Taro, menu/audio/file/device/QChat APIs; per-API ADRs | Matrix entries with linked tests; ADRs |
| **M8 — iOS host** | WKWebView renderer, JavaScriptCore evaluation, bridge, APIs, permissions, package install, same contracts; signing/distribution decision; real iPhone | iOS device evidence or `BLOCKED` |
| **M9 — Backend platform** | Modular monolith `/api/v1/`: auth, developers, apps, projects, builds, packages, signing, versions, releases, distribution, permissions, analytics, crashes, compatibility, audit; isolated workers; Developer Center; Admin Console | Backend tests, no manual review, authorization and audit |
| **M10 — Desktop Developer IDE** | Technology ADR; project create/import/settings/templates/source control; Monaco for JS/TS/JSON/WXML/WXSS/WXS; explorers; simulator; debugger/inspectors; developer login/build/release/device preview | IDE builds on each desktop target; simulator marked as such |
| **M11 — QChat integration and production** | Store/discovery/details/recent/installed/updates/cache/settings/permissions; migration of production apps; complete legacy removal with proof; monitoring/crash reporting; deployment/rollback; final reports | Section 12.4 proof passes; project definition of done |

Phase order exception: if M8 is `BLOCKED`, close it with the blocked items,
continue M9/M10, revisit M8; M11 starts only after M8 passes.

### 2.3 Appendix A — owner inputs

All 9 fields were blank in the supplied specification. Assumptions recorded:

| Field | Assumption used | Reason |
|---|---|---|
| QChat tech stack | Flutter mobile; Next.js/TypeScript server with Prisma/PostgreSQL; Tauri v2 desktop IDE | Confirmed in M0 (`docs/audit/M0-AUDIT.md` §3) |
| Minimum Android version | **API 26 (Android 8.0)**, WebView feature check | ADR 004; owner confirmation requested |
| Reference low-end Android device | **None supplied** | Performance items `BLOCKED` until named |
| Real Android test phones | **None available to the agent** | Device items `BLOCKED`; owner can install a debug APK |
| Real iPhone / Mac | **None**; GitHub Actions `macos-latest` can build unsigned artifacts | iOS device items `BLOCKED` |
| Target Mini Apps / samples | **`qchat-hello`** (M6 MVP) and **`qchat-notes`** (M7) | Chosen in M0; effort 1 and 3 days |
| Distribution | **Direct debug APK** for development; no store claim | Appendix A default |
| Cost ceiling | **Zero**; no paid service enabled | Appendix A default |
| Default `qxColorScheme` | **`light`** | Appendix A default |

**Additional questions** (separate from Appendix A, asked once):

1. Can you supply the production Mini App export (name, owner, users, features,
   size)? It is required before any per-app migration decision (section 12.5).
2. What is the GitHub Actions plan and monthly minutes, and are macOS minutes
   acceptable for the iOS builds? (Estimated below.)
3. Is raising `minSdk` to 26 acceptable, and which Android versions must the app
   still support?
4. Which real Android phone(s) can be used, and can you install a CI-built debug
   APK and run a short checklist?
5. Is an Apple Developer account available, and who owns the 4.7.2 permission
   request and iOS signing?
6. Which package name / app ID and signing-key owner should the new platform
   use?
7. Are there legal or brand constraints on the "QChat Mini App" name and store
   listing?

Do not wait for the answers; work continues on the assumptions above.

### 2.4 Reuse versus build

Decision: **build custom** (ADR 001). Evidence and the full 80-repository list:
`docs/audit/wechat-miniprogram-repos.md`. Key evidence: `glass-easel` is MIT and
active but its miniprogram adapter runs `App`/`Page` logic in the view context
(conflicts with section 0.1 item 4); `dimina` is Apache-2.0 but a complete
container with its own native hosts, not a renderer behind QChat's Flutter
chrome; the official pipeline was already tried on an unmerged branch and never
device-verified. Reuse is limited to standard libraries and WeChat documentation
as a behaviour reference.

### 2.5 Module locations and container integration

New modules (ADR 003): `packages/miniapp-contracts`, `miniapp-compiler`,
`miniapp-view-runtime`, `miniapp-service-runtime`,
`packages/qchat_miniapp_webview` (Flutter plugin),
`packages/miniapp-examples-v2`, `packages/miniapp-test-harness`,
`apps/mobile/lib/features/miniapps_host`, `apps/server/src/modules/v1`.
Shared code is adapted, never forked.

Container integration (ADR 002): Kotlin `WebView` + `WebViewAssetLoader` +
`WebViewCompat.addWebMessageListener` on Android; `WKWebView` +
`WKURLSchemeHandler` + `WKScriptMessageHandler` on iOS (M8). No
`webview_flutter` (its `JavaScriptChannel` is `addJavascriptInterface`), no
loopback HTTP server, no `file://`.

### 2.6 ADRs written in M0

1. ADR 001 — build the runtime custom; WeChat repositories are references only.
2. ADR 002 — Flutter plugin with `WebViewAssetLoader` + `addWebMessageListener`;
   WKWebView on iOS.
3. ADR 003 — new module layout; no new code in legacy modules.
4. ADR 004 — minimum Android 8.0 (API 26), WebView feature check, documented
   error.
5. ADR 005 — pin WeChat base library v3.18.1 (2026-11-17).
6. ADR 006 — `qxColorScheme` ownership; `data-theme` + `color-scheme`; host
   theme events only for `auto`; no reload.
7. ADR 007 — modular monolith on the existing Next.js server, `/api/v1/`,
   isolated workers, separate signing service, no manual review.
8. ADR 008 — `.qxpkg` ZIP, SHA-256 per file, Ed25519 manifest signature, atomic
   install, rollback, revoked/downgrade blocks.

### 2.7 Sample apps (new source format)

| App | Pages | Exercises | Effort |
|---|---|---|---|
| `qchat-hello` | 1 | P0 components, `{{}}`, `wx:if`, `wx:for`, `setData`, `showToast`, light theme | 1 day |
| `qchat-notes` | 2 | navigation stack, sync + async storage, list, form, `auto` theme, `onThemeChange`, `request` | 3 days |

Both are written in WXML/WXSS/JS. No TSX is valid input (section 6).

### 2.8 Why the earlier WebView runtime was abandoned

Full analysis: `docs/audit/M0-AUDIT.md` §8. Summary:

- **First runtime (before 2026-10-26):** a WebView + `127.0.0.1` loopback server
  + `QChatNative` JavaScript channel; replaced by `204bd81` (2026-10-26). The
  docs at `204bd81^` state it was never exercised on a device; the commit gives
  no further rationale (`UNVERIFIED` inference: thin web wrapper, no component
  or compiler pipeline).
- **Second attempt (2026-11-25/26, unmerged):** `b0e5e78` → `1e88215` on
  `backup/miniapp-webview-1e88215`, using `glass-easel` and the official WXML
  pipeline. It fixed a token-path white screen (`1e88215`) and an installer
  rejection (`ac0a03e`), was never run on a device, and was not merged; `HEAD`
  is the native TSX runtime.
- **How V8.7 avoids them:** platform asset loader instead of a loopback server;
  origin-scoped message listener instead of a JS interface; separate service
  runtime instead of logic in the view; device gates in M1/M6; a fixed `.qxpkg`
  path/manifest contract; new modules instead of whole-package churn.

### 2.9 Performance targets (confirmed)

Reference low-end device: **not supplied**. The section 9.1 values are confirmed
as the targets; every measurement is `BLOCKED` until a device is named.

| Metric | Target |
|---|---|
| Cold start | ≤ 2.5 s |
| Warm start | ≤ 1.0 s |
| `setData` → painted, ≤ 20 KB | ≤ 100 ms median |
| Scroll 500 simple items | ≥ 50 fps median, no stall > 200 ms |
| Memory above host idle baseline | ≤ 200 MB peak |
| Install 2 MB package incl. verification | ≤ 3 s |

### 2.10 Store policy

`docs/store-policy.md`. Conclusion: Google Play permits interpreted JavaScript
in a WebView but requires the host to prevent policy violations and forbids an
added JS interface over untrusted content; Apple 4.7 permits HTML5/JS mini apps
but 4.7.2 requires **prior permission** to expose native platform APIs, 4.7.4
requires an index with universal links, and 4.7.5 requires age gating. Apple
4.7.2 is the largest risk and a release gate for M8.

### 2.11 Theme plan

ADR 006. Implementation: M1 contract (`qxColorScheme`, page root attributes,
bridge event, error codes); M3 view root and `[data-theme]` CSS; M4 system info
`theme`; M6 device matrix (four fixed combinations, two `auto`, live change,
no-event bridge test); M7 `wx.onThemeChange`/`offThemeChange` and the
QChat-namespaced switch; M8 iOS `overrideUserInterfaceStyle`; M10 simulator with
its own host theme switch.

### 2.12 Migration options for the existing production apps

Per section 12.5, three options for each app:

1. **Rewrite** in WXML/WXSS/JS (default).
2. **One-way offline conversion tool** TSX → new source format. Separate tool,
   never part of the runtime, never calls legacy QApp at run time, retired when
   migration ends.
3. **Retirement**, only when the owner export shows no active users or the app
   depends on an unsupported feature (e.g. payment).

Effort assumption (to be replaced by real figures): small app 3–5 days, medium
1–2 weeks, large 3–4 weeks. Per-app decision: `BLOCKED` until the export exists.
No migration is implemented before the decision is recorded.

### 2.13 Removal register summary

`docs/qapp-removal.md`: 54 items — 23 `REMOVE`, 15 `ADAPT`, 15 `REPLACE`, 1
`BLOCKED` (production apps). Targets: M1 1, M2 2, M5 7, M6 1, M7 1, M9 16,
M10 4, M11 22. Nothing is past its target at M0.

### 2.14 Environment report

| Item | Value |
|---|---|
| OS | Windows 11 Pro 10.0.26100, 64-bit |
| CPU | Intel Xeon E3-1220 v2, 4 cores / 4 threads @ 3.10 GHz |
| RAM | 8.0 GB |
| Free disk | C: 6.3 GB, D: 29.5 GB, E: 7.5 GB |
| Flutter | 3.47.6 stable (engine 692136cb65), Dart 3.13.5, DevTools 2.60.0 |
| Node / pnpm | Node 26.13.1 / pnpm 10.11.0 (corepack not installed) |
| Java | Temurin 25.0.5.1 LTS; `JAVA_HOME` set |
| Rust / Cargo | **not installed** (Tauri IDE cannot build locally) |
| Android SDK | **not found**; no `adb`; no emulator; no device |
| Visual Studio C++ | **not installed** (Windows desktop build unavailable) |
| Chrome | **not found** (web run unavailable) |
| macOS / iPhone | **none locally**; GitHub Actions has `macos-latest` jobs in `.github/workflows/flutter.yml` (simulator + unsigned IPA) |
| Emulator works? | No (not installed) |
| Real devices connected | None |
| Rules that change | Builds go through CI; device items `BLOCKED`; local Android/Tauri/Windows builds unavailable; keep builds light (8 GB RAM, low disk) |

### 2.15 Estimated cost

- Ceiling: **zero** (Appendix A). No paid service, cloud device farm, Mac rental
  or store account is enabled.
- GitHub Actions estimate (`UNVERIFIED` plan): one full Flutter CI run is about
  45 Linux minutes (analyze/test + two APK builds) plus about 40 macOS minutes
  (iOS simulator + unsigned IPA). macOS minutes are billed at 10×, so about
  445 minute-equivalents per run. A 2,000-minute private-repo allowance allows
  roughly four full runs per month; the plan must be confirmed. Until then,
  avoid unnecessary CI runs and run `flutter analyze` locally.
- No Codespaces or remote environment is used.

### 2.16 Risks and assumptions

| Risk | Impact | Mitigation |
|---|---|---|
| No Android SDK/device | M1/M6 device evidence `BLOCKED` | CI debug APK + owner checklist; install SDK when disk allows |
| No Mac/iPhone | M8 `BLOCKED` | macOS CI for unsigned builds; revisit when hardware exists |
| Low disk/RAM | Builds fail or thrash | CI builds; no Android SDK locally for now |
| Custom compiler effort | M3/M7 slip | P0 first, matrix-driven; glass-easel evidence kept for a future ADR |
| Apple 4.7.2 | iOS release blocked | minimise native APIs, request permission in M8 |
| Signing key handling | Security blocker | separate signing service, no key in repo/app |
| Legacy spread (246 files) | removal slips | register + per-phase progress + CI guard from M1 |
| Production export missing | migration `BLOCKED` | ask once; apps stay on legacy |

### 2.17 Conflicts between repository rules and the specification

| Conflict | Resolution |
|---|---|
| `apps/mobile/AGENTS.md` §7: Mini App frames draw controls with TDesign (`tdesign_flutter`) | The V8.7 architecture renders Mini App content in the WebView (section 0.1 items 2–3), so §7 applies only to the legacy runtime. Spec wins on architecture. §7 is removed with legacy QApp at M11; until then the legacy file stays. |
| `apps/mobile/AGENTS.md`: ask before long builds/tests; `flutter analyze` is cheap | Repo rule wins on tooling. The full Flutter suite runs in CI; locally only `flutter analyze`, `pnpm typecheck` and the Node tests. |
| `docs/MINIAPPS.md` states "Only the native qapp runtime exists" | Stale legacy documentation, not a rule. Replaced in M9 (register row 50). |

### 2.18 Minor decisions

- Audit helper `scripts/m0-wechat-repos.mjs` is a one-off tool, not runtime.
- Audit documents live under `docs/audit/`.
- The sample names are `qchat-hello` and `qchat-notes`.
- The store policy analysis is a separate document (`docs/store-policy.md`).
- The compatibility matrix lists post-MVP APIs now as `Not started`.
- The unmerged branch `backup/miniapp-webview-1e88215` is kept until M11 as
  evidence; its deletion is register row 52.
- M0 wrote no production code.

## 3. Phase reports

### M0 — Audit and plan

**Exit check:** `PASS` — all deliverables exist, baseline verified, committed and
pushed as `6cd467e` to `origin/feat/miniapp-v7`. Device items are not part of M0.

| Checklist item | Evidence |
|---|---|
| Audit report | `docs/audit/M0-AUDIT.md` |
| Plan (`PLAN`) | This file, §2 |
| Removal register | `docs/qapp-removal.md` (54 items) |
| Compatibility matrix | `docs/compatibility.md` |
| Environment report | This file, §2.14 |
| Reuse-vs-build ADR + full repo list | ADR 001; `docs/audit/wechat-miniprogram-repos.md` |
| Container integration ADR | ADR 002 |
| Module locations ADR | ADR 003 |
| Store policy analysis | `docs/store-policy.md` |
| Sample apps and effort | This file, §2.7 |
| Migration options | This file, §2.12 |
| Theme plan | ADR 006; this file, §2.11 |
| Appendix A assumptions | This file, §2.3 |
| Baseline checks | `pnpm typecheck` pass; `pnpm test` 32 pass; `flutter analyze` clean |
| Commit and push | `6cd467e` on `origin/feat/miniapp-v7` |

**ADRs written:** 001 reuse-versus-build; 002 container integration; 003 module
layout; 004 minimum Android; 005 pinned base library; 006 theme ownership; 007
backend modular monolith; 008 package format and signing.

**Removal progress (section 12.2B):**

| Decision | Total | Done | Remaining |
|---|---|---|---|
| REMOVE | 23 | 0 | 23 |
| ADAPT | 15 | 0 | 15 |
| REPLACE | 15 | 0 | 15 |
| BLOCKED | 1 | 0 | 1 |
| **Total** | **54** | **0** | **54** |

Past target milestone: 0. Blocked by access/input: 1 (production apps).

**Compatibility matrix:** created; every new-runtime entry `Not started`; legacy
inventory is informational only.

**Open risks / blocked:** see §1 and §2.16.

**How to verify:** the commands in §1 "How to verify M0".

## 4. M1 task plan

| # | Task | Output | Verification |
|---|---|---|---|
| 1 | Contracts package | `packages/miniapp-contracts`: versions, bridge envelope, manifest, permissions, error codes, renderer/component/API registries, theme contract, performance method | `pnpm --filter @qchat/miniapp-contracts test`, typecheck |
| 2 | Contract tests | Validation tests for envelope, manifest, permissions, theme values, error codes | Node test output |
| 3 | Spike: service runtime | `packages/miniapp-service-runtime` minimal `App`/`Page`, `setData`, event dispatch, render messages | Node test with a fake bridge |
| 4 | Spike: view runtime | `packages/miniapp-view-runtime` minimal renderer (text + button) behind a DOM adapter | Node test with a fake DOM adapter |
| 5 | Spike: bridge round trip | Service → view render → tap → service handler → new render | Node test, same payloads as the device bridge |
| 6 | Engine ADR | ADR 009 (QuickJS on Android, JavaScriptCore on iOS; evidence, alternatives) | ADR exists |
| 7 | Device proof | Real Android phone: logic outside the WebView sends data, tap returns | `BLOCKED`: no SDK/device; CI APK + owner checklist prepared |
| 8 | Spike report + exit check | `STATUS.md` M1 report, ADRs, removal progress, compatibility update | Exit check |

M1 does not start M2 production code before the exit check has passed.

## 5. M1 phase report

### 5.1 Exit check

**Result:** `PASS`. The one item that cannot be produced here — execution on a
real Android phone — is recorded as `BLOCKED`, with the reason and the checklist
below. Section 11.1 allows a blocked device item; the phase is not reported as
device-verified.

| Checklist item | Evidence |
|---|---|
| Contracts exist and are versioned | `packages/miniapp-contracts/src/`: `version.ts`, `errors.ts`, `validate.ts`, `bridge.ts`, `lifecycle.ts`, `permissions.ts`, `components.ts`, `apis.ts`, `manifest.ts`, `renderer.ts`, `theme.ts`, `performance.ts`, `index.ts` |
| Contract tests | `pnpm --filter @qchat/miniapp-contracts test` → **41 pass, 0 fail** |
| Service runtime spike | `packages/miniapp-service-runtime`; `App`/`Page`, lifecycle, stack, `setData`, path validation, theme, message validation |
| Service tests | `pnpm --filter @qchat/miniapp-service-runtime test` → **11 pass, 0 fail** |
| View runtime spike | `packages/miniapp-view-runtime`; typed tree, diffing without reload, event binding, theme root, typed ops |
| View + round-trip tests | `pnpm --filter @qchat/miniapp-view-runtime test` → **9 pass, 0 fail** (includes the round trip) |
| Round trip | `packages/miniapp-view-runtime/test/roundtrip.test.ts`: service render → view paint → tap → service handler → new render; state kept across a theme change |
| Engine ADR | `docs/adr/009-service-engine.md` (QuickJS Android, JavaScriptCore iOS, one SDK) |
| Type check | `pnpm typecheck` → pass |
| No legacy import | `pnpm check:miniapp` → pass (9 module roots); CI runs it |
| Device proof | `BLOCKED`: no Android SDK, emulator or phone; the Flutter host screen does not exist yet (M5/M6) |
| Removal progress | 1/54 (row 26, `REPLACE`, done) |
| Compatibility update | §1.0 contracts/spike table; device theme cases stay `Not started` |
| Commit and push | `f68904c` on `origin/feat/miniapp-v7` |

### 5.2 What the spike proves

- Page logic lives in the service module; the view module never imports it and
  receives only a typed tree. The two modules meet at `BridgeMessage`.
- A tap travels view → host transport → service handler → `setData` → render,
  and the view diffs the tree instead of rebuilding the page (`createdTags`
  stays constant in the test).
- A theme change updates the root theme only and keeps page data.
- A fixed-theme page receives no host theme event; an `auto` page receives one.
- Untrusted input is rejected: wrong app/session/page binding, unknown message
  kinds/keys, unknown error codes, oversized messages, unsafe paths, prototype
  paths, non-`wx-*` tags.
- The same contract types are used by the contracts, service and view packages.

### 5.3 What the spike does not prove

- It does not run on Android or iOS, and it does not use QuickJS or
  JavaScriptCore. It runs on Node.
- It does not compile WXML/WXSS. `render(data)` is a hand-written stand-in for
  the M3 compiler output.
- It implements no `wx.*` API, no web component, no package install and no
  permission prompt.
- It measures no performance value.

### 5.4 Device checklist (for when a phone and the host exist)

1. Build the CI debug APK and install it on the Android phone.
2. Open the M1 spike screen (added with the Flutter host in M5): the service
   sends a render tree, the view paints `count:0`.
3. Tap the button: the service handler runs and the view shows `count:1`; the
   page is not reloaded and the log shows no second `onLoad`.
4. Switch the host theme with an `auto` page open: root `data-theme` changes,
   state stays, no reload.
5. Repeat with a `light` page: no theme event reaches the page.
6. Call `qchat.setColorScheme("dark")` on an `auto` page: the view root and the
   `wx.onThemeChange` listener both report `dark`, state stays.
7. Pick an image (`wx.chooseImage`), deny the permission once (`API_PERMISSION_DENIED`),
   then grant it and pick; the file path is readable by `<image>`.
8. Scan a QR code (`wx.scanCode`) and read one location fix (`wx.getLocation`).
9. Upload and download a file and abort one of them mid-transfer; the task
   reports progress and the abort rejects the original call with `API_CANCELLED`.
10. Open a WSS socket, send and receive a text frame, then close it; the task
    events match.
11. Play a packaged video (`<video src="/assets/clip.mp4">`): `play`, `pause`,
    `timeupdate`, `ended` and fullscreen change; then give a network `src` and
    confirm it emits `error` and never loads. Note the codecs the WebView
    actually decodes.
12. Build a page that uses `<canvas>`, `<map>` and `<camera>`: it compiles, draws
    a canvas and exports it to an `<image>`, pans/zooms the map and taps a
    marker, and starts the camera with `initdone` then `takePhoto`. Deny the
    camera once and confirm `error` plus `CAMERA_NOT_READY`, never a fake
    capture. Confirm `mode="scanCode"` reports `CAMERA_SCAN_UNSUPPORTED` and that
    `wx.chooseMedia`, `wx.chooseImage` and `wx.scanCode` still pass the
    permission gate.
13. Record device, OS and WebView versions next to the result.

### 5.5 ADRs written in M1

- **ADR 009** — Service Runtime engine: QuickJS on Android, system
  JavaScriptCore on iOS, one JavaScript SDK and one bridge contract. Device
  measurement `BLOCKED`.

### 5.6 Removal progress (section 12.2B)

| Decision | Total | Done | Remaining |
|---|---|---|---|
| REMOVE | 23 | 0 | 23 |
| ADAPT | 15 | 0 | 15 |
| REPLACE | 15 | 1 | 14 |
| BLOCKED | 1 | 0 | 1 |
| **Total** | **54** | **1** | **53** |

Past target milestone: 0. Blocked by access/input: 1 (production apps). The two
M2 items are rows 6 (legacy bridge) and 13 (`flutter_js`).

### 5.7 Compatibility matrix

Added §1.0 “Contracts and M1 spike” (10 entries, `Experimental`, linked tests).
`qxColorScheme` moved from `Not started` to `Experimental` (contract only). Every
WeChat API, component, syntax and device theme entry stays `Not started` or
`Blocked`; no compatibility claim is made.

### 5.8 Open risks / blocked

- Real-device proof for M1 and the M6 MVP: no Android SDK/device, and the
  Flutter host screen arrives in M5. Owner can install a CI APK later.
- Engine size and performance: documented in ADR 009 as `BLOCKED` until M2
  builds the engine and M6 measures it.
- The iOS half of ADR 009 is untested until M8.

### 5.9 How to verify M1

```powershell
pnpm typecheck
pnpm check:miniapp
pnpm test:miniapp
pnpm --filter @qchat/miniapp-contracts test
pnpm --filter @qchat/miniapp-service-runtime test
pnpm --filter @qchat/miniapp-view-runtime test
Get-Content docs/adr/009-service-engine.md
```

## 6. M2 task plan

| # | Task | Output | Verification |
|---|---|---|---|
| 1 | Engine interface | `ServiceEngine` contract: evaluate, post message, memory/stack/time limits, terminate; Node and QuickJS/JSC adapters behind it | Type check; Node adapter test |
| 2 | JavaScript SDK bootstrap | `App`, `Page`, `Component`, `getApp`, `getCurrentPages`, `setData`, module loading (CommonJS subset), timers | Node tests on the SDK, no legacy import |
| 3 | Host bridge | Request/response ids, allowlist, timeouts, cancellation on page/app close, ordering, origin/session/page binding, bounded queue | Unit tests for timeout, cancel, closed page, foreign binding |
| 4 | Android engine build | QuickJS vendored by commit, NDK build for the three ABIs, JNI surface limited to the contract; CI build job | CI artifact + size report; local build `BLOCKED` (no NDK) |
| 5 | Legacy rows 6 and 13 | Remove `miniapp_bridge.dart` usage and `flutter_js`; register status updated | `pnpm check:miniapp`; `flutter analyze` |
| 6 | M2 report + exit check | `STATUS.md` report, ADR updates, removal progress, compatibility note | Exit check |

M2 does not start M3 view/compiler work before its exit check. Device execution
remains `BLOCKED`; the engine build is verified by CI, and the phone checklist
is reused from §5.4 when hardware exists.

### 6.1 M2 progress

| # | Task | State | Evidence |
|---|---|---|---|
| 1 | Engine interface | Done | `packages/miniapp-service-runtime/src/engine.ts`: evaluate/call, limits, memory report, terminate |
| 1a | Node engine adapter | Done | `src/node-engine.ts`; `test/engine.test.ts` — **8 pass**: isolation, no `process`/`require`/`Buffer`, no `eval`/`Function`, timeout, call, terminate |
| 3 | Host bridge client | Done | `src/bridge-client.ts`; `test/bridge-client.test.ts` — **9 pass**: allowlist, response matching, timeout, foreign binding, typed error, close, abort/cancel, events, malformed input |
| 2 | JavaScript SDK bootstrap | Done | `src/sdk.ts`, `src/sdk-runtime.ts`, `src/module-loader.ts`; `test/sdk-runtime.test.ts` — **7 pass**: App/Page registration, nested `require`, cache, open/setData/close, unknown handler, escape rejection, forbidden path |
| 2a | Timers | Done (basic) | SDK wraps `setTimeout`/`setInterval`, tracks handles and clears them on `clearTimers`; a long-running-timer test is M3 |
| 4 | Android QuickJS build | `BLOCKED` locally | No Android SDK/NDK; vendored source and the JNI/Gradle module land with the M5 host. ADR 009 records the decision; M2 does not claim a device build |
| 5 | Legacy rows 6 and 13 | Done | Rows 6 and 13 marked done in `docs/qapp-removal.md`; the legacy files stay until row 1/M11 because the legacy runtime still uses them |
| 6 | M2 report + exit check | Done | §7 |

`pnpm test:miniapp` now runs **89 tests** (41 contracts + 39 service + 9 view),
all passing; `pnpm typecheck` and `pnpm check:miniapp` pass.

## 7. M2 phase report

### 7.1 Exit check

**Result:** `PASS` for the M2 done-when condition — “contracts and tests pass;
engine ADR”. The Android QuickJS adapter build and any device execution are
`BLOCKED` (no Android SDK/NDK, no phone) and are carried into M5, where the
Flutter host and the Android module are built. This is recorded, not hidden.

| Checklist item | Evidence |
|---|---|
| Engine contract | `packages/miniapp-service-runtime/src/engine.ts`: evaluate, call, limits, memory report, terminate |
| Node engine adapter | `src/node-engine.ts`: separate V8 context, no `process`/`require`/`Buffer`, no `eval`/`Function`, timeout; **8 tests** |
| JavaScript SDK | `src/sdk.ts`: `App`, `Page`, `Component`, `getApp`, `getCurrentPages`, `setData`, tracked timers |
| Module loading | `src/module-loader.ts`: relative `require`, cache, package-root confinement, nested modules; **4 tests** |
| SDK host wiring | `src/sdk-runtime.ts`: install, app/page load, open, deliver, setData, close, back, respond, reject; **7 more tests** |
| Host bridge | `src/bridge-client.ts`: allowlist, ids, timeout, cancel, close, binding; **9 tests** |
| Service call path | SDK `__qchatCall` → host `onRequest` → `respond` → promise settles; unknown method answered with `BRIDGE_UNKNOWN_METHOD` |
| Engine ADR | `docs/adr/009-service-engine.md` |
| Type check | `pnpm typecheck` pass |
| Isolation guard | `pnpm check:miniapp` pass (9 roots) |
| Tests | `pnpm test:miniapp` → **89 pass, 0 fail** |
| Android QuickJS build | `BLOCKED`: no SDK/NDK; M5 |
| Device run | `BLOCKED`: no phone; checklist in §5.4 |
| Removal progress | 3/54 (rows 6, 13, 26) |
| Compatibility update | §1.0 M2 rows (engine, SDK, modules, bridge, calls, timers) |
| Commit and push | `42b3929` on `origin/feat/miniapp-v7` |

### 7.2 What M2 proves

- Page code runs in an isolated context that has no host object, no file access,
  no `require` from Node and no dynamic code generation. A runaway loop is
  stopped by the wall-clock limit.
- `App`/`Page`/`Component` register inside the engine; `setData` updates page
  data and emits a validated message; relative modules load once and are cached.
- A page can call a host API and receive a typed response; a method outside the
  allowlist is rejected by the host without reaching the transport.
- The host bridge matches responses by id, rejects a foreign app/session/page,
  times out, cancels and rejects everything on close.

### 7.3 What M2 does not prove

- No Android or iOS engine has been built or run. The Node adapter is real but
  it is not QuickJS or JavaScriptCore.
- No `wx.*` API is implemented; the call path is exercised with `wx.showToast`
  as a transport probe.
- No WXML/WXSS compiler, no web component and no visual render.
- No performance number.

### 7.4 Removal progress (section 12.2B)

| Decision | Total | Done | Remaining |
|---|---|---|---|
| REMOVE | 23 | 0 | 23 |
| ADAPT | 15 | 1 | 14 |
| REPLACE | 15 | 2 | 13 |
| BLOCKED | 1 | 0 | 1 |
| **Total** | **54** | **3** | **51** |

Past target milestone: 0. Blocked by access/input: 1 (production apps).

### 7.5 Compatibility matrix

Added engine, SDK, module loader, bridge client, service-call and timer entries
to §1.0 (`Experimental`, linked tests). Every WeChat API, component, syntax and
device theme entry is unchanged; no compatibility claim is made.

### 7.6 Open risks / blocked

- Android QuickJS build and JNI: no local NDK; must be verified by CI/M5.
- iOS JavaScriptCore adapter: M8.
- Engine memory enforcement is not measured; the Node adapter reports `null`
  rather than a host-wide number.
- `flutter_js` remains in `pubspec.yaml` only because the legacy runtime still
  uses it; row 1/M11 removes it with the legacy runtime.

### 7.7 How to verify M2

```powershell
pnpm typecheck
pnpm check:miniapp
pnpm test:miniapp
pnpm --filter @qchat/miniapp-service-runtime test
Get-Content docs/adr/009-service-engine.md
```

## 8. M3 task plan

| # | Task | Output | Verification |
|---|---|---|---|
| 1 | WXML parser | Tokenizer + AST for elements, attributes, text, comments; file/line/column on every node | Parser tests, malformed-input tests |
| 2 | WXML compiler | `{{}}` binding, `wx:if`/`wx:elif`/`wx:else`, `wx:for` + `wx:key`, `block`, `template`/`import`/`include`, `slot` | Compiler tests with fixtures |
| 3 | Event compiler | `bind*`/`catch*`, dataset, handler names; reject unknown syntax | Tests; event round trip with the view runtime |
| 4 | WXSS compiler | `rpx`, `@import`, page/component scoping, `[data-theme]`; `prefers-color-scheme` rejected | Tests; compiled CSS snapshots |
| 5 | P0 components | `view`, `text`, `image`, `button`, `input`, `scroll-view`, navigation bar as web components | Renderer tests per component |
| 6 | `setData` path ops | Batched, path-based operations from the service to the view; ordering defined | Unit tests; no page reload |
| 7 | Diagnostics | File, line, column, error code, explanation for every unsupported item | Diagnostic fixture tests |
| 8 | Sample | `qchat-hello` source (WXML/WXSS/JS) compiled and rendered in the Node harness | End-to-end test |
| 9 | M3 report + exit check | `STATUS.md` report, compatibility rows, removal progress | Exit check |

M3 does not start M4 API work before its exit check. The Android host remains
M5; M3 is verified in Node with the DOM adapter.

### 8.1 M3 progress

| # | Task | State | Evidence |
|---|---|---|---|
| 1 | WXML parser | Done | `packages/miniapp-compiler/src/wxml.ts`: elements, attributes (quoted, single-quoted, empty, boolean), text, mustache blocks (including `<` inside `{{ }}`), comments, self-closing tags, 1-based file/line/column on every node; `test/wxml.test.ts` — **15 pass**, including every parse error code |
| 2 | WXML compiler | Done | `src/wxml-compiler.ts`: `{{ }}` in text/attributes with typed whole-value results, `wx:if`/`wx:elif`/`wx:else` chains, `wx:for`/`wx:for-item`/`wx:for-index`/`wx:key` (`*this` and property paths), transparent `block`, `template`/`is`/`data` (object and spread form), `import`, `include`, `slot`; `test/wxml-compiler.test.ts` — **21 pass** |
| 2a | Expression evaluator | Done | `src/expression.ts`: literals, member/index access, unary/binary/ternary, array/object/spread; function calls, `new`, `this`, optional chaining and prototype keys are rejected at parse time; `test/expression.test.ts` — **9 pass** |
| 3 | Event compiler | Done | `bind*`, `bind:*`, `catch*`, `catch:*`, `mut-bind*`, static and `{{ }}` handler names, `data-*` → camelCase dataset; capture-phase bindings are rejected with a diagnostic |
| 4 | WXSS compiler | Done | `src/wxss.ts`: rules, declarations, comments, `rpx` → `--qchat-rpx` (750 rpx = page width), inlined `@import` with package confinement and cycle detection, `@media`/`@keyframes`/`@font-face`, component scoping with `:host`, `[data-theme]` preserved, `prefers-color-scheme` rejected; `test/wxss.test.ts` — **18 pass** |
| 5 | P0 components | Done | `packages/miniapp-view-runtime/src/components.ts`: `wx-view`, `wx-text`, `wx-image`, `wx-button`, `wx-input`, `wx-scroll-view`, `wx-navigation-bar` as real custom elements with shadow DOM, attribute reflection, hover, text decode/space, image modes and load/error, tap/input/confirm, scroll thresholds, navback; `COMPONENTS_SOURCE` is the dependency-free WebView bootstrap. `test/components.test.ts` — **18 pass** against a minimal DOM shim, plus a renderer pass over every P0 tag |
| 6 | `setData` path ops | Done | `diffRenderTree` in `packages/miniapp-contracts/src/renderer.ts` (text, props, dataset, events, children; removes descending, inserts ascending); the service sends a full tree once per visible page and path ops after that, with a monotonic `seq`; `createRenderSession` in `packages/miniapp-view-runtime/src/session.ts` applies payloads in order and ignores stale ones. Tests: `renderer-diff.test.ts` — **9 pass**, `session.test.ts` — **9 pass**, plus service and round-trip updates |
| 7 | Diagnostics | Done | `src/diagnostics.ts`; every parser, compiler and WXSS error carries file, 1-based line/column, registry code and an explanation |
| 8 | Sample | Done | `packages/miniapp-examples-v2/qchat-hello`: native `app.json`/`app.js`/`app.wxss` + one page with `{{ }}`, `wx:if`, `wx:for`/`wx:key`, `bindtap` and `setData`; `app.wxss` imports `styles/base.wxss`, page WXSS uses `rpx` and `[data-theme="dark"]`. `packages/miniapp-test-harness` loads it from disk, compiles WXML/WXSS, runs the page JS in the Node engine through `createSdkRuntime`, renders through the View Runtime over `MemoryDomAdapter`, and delivers a real DOM tap back to the handler. `test/sample.test.ts` — **7 pass**: compiled CSS (inlined import, rpx `calc()`, theme selector, no `prefers-color-scheme`/`rpx`), initial DOM, first/second tap patch only changed paths (same text handle, status branch created once, no reload), fixed-light vs dark host, snapshot isolation, closed-host and unknown-route errors |
| 9 | M3 report + exit check | Done | §9 |

`pnpm test:miniapp` now runs **200 tests** (50 contracts + 63 compiler + 44
service + 36 view + 7 harness), all passing; `pnpm typecheck` and
`pnpm check:miniapp` pass. The new packages are in `pnpm-workspace.yaml` and in
the isolation guard roots (9 module roots).

## 9. M3 phase report

### 9.1 Exit check

**Result:** `PASS` for the M3 done-when condition — "P0 renders; diagnostics with
file/line/column/code; tests". Rendering is proven in Node through the real
renderer and a DOM adapter, not in a WebView on a phone. Device rendering and
the theme matrix stay `BLOCKED` (no Android host until M5, no phone) and are
carried to M5/M6.

| Checklist item | Evidence |
|---|---|
| WXML parser | `packages/miniapp-compiler/src/wxml.ts`; 15 tests, every parse error code |
| WXML compiler | `src/wxml-compiler.ts`: `{{ }}`, `wx:if`/`elif`/`else`, `wx:for`/`wx:key`, `block`, `template`/`import`/`include`, `slot`; 21 tests |
| Expressions | `src/expression.ts`: typed safe subset; calls, `new`, `this`, optional chaining, prototype keys rejected; 9 tests |
| Events | `bind*`, `bind:*`, `catch*`, `catch:*`, `mut-bind*`, dataset; capture phase rejected with a diagnostic |
| WXSS compiler | `src/wxss.ts`: `rpx` → `calc()` over `--qchat-rpx`, inlined `@import`, scoping, `[data-theme]` kept, `prefers-color-scheme` rejected; 18 tests |
| P0 components | `packages/miniapp-view-runtime/src/components.ts`: `view`, `text`, `image`, `button`, `input`, `scroll-view`, navigation bar; 18 tests over a DOM shim + renderer pass |
| `setData` path ops | `diffRenderTree` + `validateRenderOp(s)`; service sends one tree, then ordered ops with `seq`; session ignores stale/duplicate payloads; 9 + 9 tests |
| Diagnostics | Every parser/compiler/WXSS error: file, 1-based line/column, registry code, explanation |
| Sample | `packages/miniapp-examples-v2/qchat-hello` + `packages/miniapp-test-harness`; 7 end-to-end tests (compile, launch, tap, patch, theme, close) |
| Type check | `pnpm typecheck` pass (2 GB heap; 512 MB is not enough for the whole repo) |
| Isolation guard | `pnpm check:miniapp` pass (9 roots) |
| Tests | `pnpm test:miniapp` → **200 pass, 0 fail** |
| Device render/theme | `BLOCKED`: WebView adapter and phone are M5/M6 |
| Removal progress | 3/54 (rows 6, 13, 26); no new row closes in M3, see §9.4 |
| Compatibility update | §1.0 rows for the sample; §1.3 P0 rows; §1.4 syntax rows |
| Commit and push | `494b555` (sample) and the M3 report commit on `origin/feat/miniapp-v7` |

### 9.2 What M3 proves

- A native-format Mini App source tree compiles without a bundler: WXML becomes a
  typed render tree, WXSS becomes plain CSS, and the JavaScript runs unchanged in
  the isolated engine.
- Directives behave as specified for the P0 surface: `wx:if`/`wx:elif`/`wx:else`
  chains, `wx:for` with `*this`/property keys, `block`, templates, imports and
  slots; events carry handler names and camelCase datasets.
- `{{ }}` is evaluated by a purpose-built evaluator, never `eval`. Anything that
  could reach the prototype or call a function is a compile error with a code,
  a file and a line/column.
- `rpx` resolves against the page width, `@import` is inlined inside the package,
  and theme rules are ordinary `[data-theme="dark"]` selectors, so a theme change
  is a root attribute change, not a reload.
- A tap travels DOM → view renderer → service handler → `setData` → path ops →
  patched DOM. The count text node keeps its identity, the button is not
  recreated, the `wx:if` branch is inserted once, and the page never reloads.

### 9.3 What M3 does not prove

- No WebView has run the components or the compiled CSS. The DOM shim implements
  only what the components use; real layout, custom-element upgrade order and
  shadow-DOM styling are M5/M6.
- No `data-theme` attribute is written by M3: the adapter receives the resolved
  theme and the CSS contract is tested, but the WebView root write is M5.
- No `wx.*` API, no navigation and no package installation; the sample uses only
  `Page`, `setData` and `bindtap`.
- No performance number, no WXS, no P1/P2 component.
- The legacy QApp renderer is untouched and still serves production; M3 builds
  the replacement, it does not remove the old path.

### 9.4 Removal progress (section 12.2B)

| Decision | Total | Done | Remaining |
|---|---|---|---|
| REMOVE | 23 | 0 | 23 |
| ADAPT | 15 | 1 | 14 |
| REPLACE | 15 | 2 | 13 |
| BLOCKED | 1 | 0 | 1 |
| **Total** | **54** | **3** | **51** |

Past target milestone: 0. Blocked by access/input: 1 (production apps).

M3 does not close a register row. The view-runtime rows (1, 2, 4) target M11 and
need the legacy renderer deleted only after the new screen is verified on a
device; deleting them now would break production Mini Apps, which section 12.2
forbids. The compiler and components are the replacement evidence those rows
will cite at M11.

### 9.5 Compatibility matrix

Added the sample end-to-end row to §1.0 and the `qxColorScheme` resolution note
to §1.4. The P0 component rows (§1.3) and the syntax rows (§1.4) were updated as
each task landed. No WeChat API row changes; the §1.5 theme rows stay
`Not started` because every one of them is a device/WebView case (M5/M6), and no
device or performance claim is made.

### 9.6 Open risks / blocked

- Real WebView behaviour (layout, shadow DOM, font metrics, custom-element
  upgrade) is unverified until M5/M6.
- The DOM shim is not a browser; a component test can pass while the browser
  behaves differently.
- `wx:key` reuse is index-based in the renderer; a keyed reorder test with a real
  list is M7.
- Long-running timers and the render budget under load are unmeasured.
- Android QuickJS build remains `BLOCKED` from M2.

### 9.7 How to verify M3

```powershell
$env:NODE_OPTIONS="--max-old-space-size=2048"
pnpm typecheck
pnpm check:miniapp
pnpm test:miniapp
pnpm --filter @qchat/miniapp-compiler test
pnpm --filter @qchat/miniapp-view-runtime test
pnpm --filter @qchat/miniapp-test-harness test
Get-Content docs/compatibility.md
```

### 9.8 ADRs written in M3

None. M3 implements decisions already recorded: ADR 001/003 (custom view runtime
and module layout), ADR 006 (theme ownership: `data-theme` + `color-scheme`,
no reload) and ADR 009 (engine split). The compiler's no-`eval` rule and the
`rpx`/theme-selector output follow ADR 006 and the specification, and are
recorded in `docs/compatibility.md` §1.4 rather than in a new ADR.

## 10. M4 task plan

| # | Task | Output | Verification |
|---|---|---|---|
| 1 | SDK `wx` facade | `wx.*` inside the engine: callback and Promise forms, sync storage and system info over the synchronous host channel, navigation calls over `__qchatCall` | SDK tests in the Node engine |
| 2 | Navigation primitives | SDK `__qchatNavigate` for open/redirect/reLaunch/switchTab, tab-page reuse, stack limit, lifecycle and `page.*` messages | Engine + harness tests |
| 3 | API host | Route/URL parsing, allowlist dispatch, navigation adapter, storage (quota, key rules, corruption), UI events, system info with the resolved theme | Unit tests per API |
| 4 | `wx.request` | HTTPS + domain allowlist, methods, headers, body, timeout, response-size limit, JSON parsing; transport injected by the host | Policy tests with a recording adapter |
| 5 | Sample + harness | `qchat-hello` gains a second page (navigateTo/navigateBack) and a storage demo; the harness renders page stacks and answers sync calls | End-to-end tests |
| 6 | M4 report + exit check | `STATUS.md` report, compatibility rows, ADR 010, removal progress | Exit check |

M4 does not start M5 packaging or the Android host before its exit check.
Device evidence stays `BLOCKED`; the Node harness is the verification.

### 10.1 M4 progress

| # | Task | State | Evidence |
|---|---|---|---|
| 1 | SDK `wx` facade | Done | `sdk.ts`: navigation, storage sync/async, `request`, UI, system info; callback + Promise; `test/wx-sdk.test.ts` (9) |
| 2 | Navigation primitives | Done | `__qchatNavigate`/`__qchatBack`, tab reuse, stack limit, lifecycle; `test/wx-sdk.test.ts` (4 navigation tests) |
| 3 | API host | Done | `api-host.ts`: route/URL rules, quota, key/corruption, modal ids, system info; `test/api-host.test.ts` (13) |
| 4 | `wx.request` | Done | HTTPS + allowlist, methods, headers, body, timeout, size, JSON; recording adapter in `test/api-host.test.ts` |
| 5 | Sample + harness | Done | `qchat-hello` about page + storage; harness page stack/sync channel; `test/sample.test.ts` (9), `test/host-api.test.ts` (4) |
| 6 | M4 report + exit check | Done | §11; ADR 010; §1.1 rows; 3/54 removal unchanged |

**Totals:** `pnpm test:miniapp` → **228 pass, 0 fail** (contracts 50, compiler 63,
service 66, view 36, harness 13); `pnpm typecheck` pass; `pnpm check:miniapp` pass.
Device API/network evidence remains `BLOCKED` (no Android host, phone or iOS).

## 11. M4 phase report

### 11.1 Exit check

**Result:** `PASS` for the M4 done-when condition — "All MVP APIs with tests".
The APIs are implemented in the Service Runtime and verified in Node through the
real engine, API host and DOM adapter. No device, WebView, TLS stack or native
storage adapter has run them; those items are `BLOCKED` and carried to M5/M6/M8.

| Checklist item | Evidence |
|---|---|
| `wx` facade | `packages/miniapp-service-runtime/src/sdk.ts`: 5 navigation, 8 storage, `request`, 4 interaction, `getSystemInfoSync`; callback + Promise |
| Navigation | `__qchatNavigate`/`__qchatBack`: open, redirect, reLaunch, switchTab, tab reuse, stack limit, `onLoad`/`onShow`/`onHide`/`onUnload`; `test/wx-sdk.test.ts` |
| API host | `src/api-host.ts`: declared routes, tabs, query, storage quota/key/corruption, UI events, modal result ids, system-info field filter; `test/api-host.test.ts` (13) |
| `wx.request` policy | HTTPS only, exact/`*.domain` allowlist, no credentials/ports/`cookie`/`host`, method allowlist, timeout, response cap, JSON parse; recording adapter tests |
| Sync channel | `__qchatHost.sync` with method/argument validation and `SyncApiResult`; ADR 010 |
| Adapters | `StorageAdapter` + memory, `NetworkAdapter` + Node `fetch`; missing adapter is `API_UNSUPPORTED` |
| Sample | `qchat-hello`: about page, `navigateTo`/`navigateBack`, save/restore count, toast; harness renders a page stack |
| Async end to end | Fixture page: async `setStorage` callback, `wx.request` through a recording adapter, missing adapter fails honestly, toast event |
| Type check | `pnpm typecheck` pass (2 GB heap) |
| Isolation guard | `pnpm check:miniapp` pass (9 roots) |
| Tests | `pnpm test:miniapp` → **228 pass, 0 fail** |
| Device API/network | `BLOCKED`: no Android host/phone; iOS is M8 |
| Removal progress | 3/54 (rows 6, 13, 26); no row closes in M4, see §11.4 |
| Compatibility update | §1.1 MVP rows `Experimental`/`Partial` with linked tests; §1.0 host/sync rows |
| Commit and push | M4 commit on `origin/feat/miniapp-v7` |

### 11.2 What M4 proves

- Page code can call the MVP `wx.*` surface in both WeChat forms: a callback
  object and a returned `Promise`. The same SDK source runs in the Node engine
  and is the source the QuickJS/JSC adapters will install.
- Navigation is one engine primitive with host-owned module loading and page
  ids. The stack, tab reuse and lifecycle are the engine's; the route and tab
  allowlists are the host's. `navigateTo` then `navigateBack` restores the same
  page instance and its state.
- Synchronous storage and system info return inside the call through one
  validated host function; asynchronous storage, `request` and UI travel as
  id-scoped bridge messages. A missing adapter is an honest `API_UNSUPPORTED`,
  never an in-memory fallback.
- `wx.request` is policy-first: the engine cannot open a socket, the host checks
  HTTPS, host allowlist, credentials, ports, headers, method, timeout and size,
  and only then calls the injected adapter.
- The harness proves the whole path in one process: page tap → SDK → bridge →
  API host → storage/network/UI → `setData` → path ops → patched DOM, including
  a second page and a relaunch with durable storage.

### 11.3 What M4 does not prove

- No Android or iOS host has installed the engine or answered `sync`; JNI,
  `JSContext`, WebView asset loading and the durable storage adapter are M5/M8.
- No real TLS, proxy, captive portal, DNS or certificate behaviour; the Node
  adapter is a recording stub and the policy tests do not exercise a network.
- No device quota, disk corruption, process death or multi-process storage
  consistency.
- `wx.getSystemInfo` (async), the split system APIs and the M7 APIs remain
  unimplemented. `wx.getSystemInfoSync` is `Partial`, not `Supported`.
- No performance number for the synchronous call, request overhead or page
  navigation.

### 11.4 Removal progress (section 12.2B)

| Decision | Total | Done | Remaining |
|---|---|---|---|
| REMOVE | 23 | 0 | 23 |
| ADAPT | 15 | 1 | 14 |
| REPLACE | 15 | 2 | 13 |
| BLOCKED | 1 | 0 | 1 |
| **Total** | **54** | **3** | **51** |

Past target milestone: 0. Blocked by access/input: 1 (production apps).

M4 does not close a register row. The legacy runtime and bridge rows (1, 3, 5,
15) are removed only after the new host serves a real Mini App; deleting them
now would break production. The new API host is the replacement evidence those
rows will cite.

### 11.5 Compatibility matrix

§1.1 changed from `Not started` to `Experimental` for the 18 implemented MVP
API rows; the combined `wx.getSystemInfo` row is `Partial` because only the sync
form exists; the three split system APIs stay `Not started`. §1.0 gained rows for
the `wx` SDK, the API host, the page-stack end-to-end test, the async end-to-end
fixture and the synchronous channel. Every `Experimental`/`Partial` row links a
test. Device-dependent rows (§1.5 theme) are unchanged and remain `Not started`.

### 11.6 Open risks / blocked

- The synchronous channel is only as safe as the host implementation; a host
  that does disk or network work inside `sync` freezes the engine. ADR 010 makes
  this a review rule; the engine timeout is the backstop.
- The Node `fetch` adapter is not the Android/iOS stack; TLS and redirect
  behaviour are unverified.
- Modal results are id-scoped, but a host that drops an id leaves the call
  pending until close; M5 must answer or fail every modal.
- Storage corruption is detected on read (`STORAGE_CORRUPT`), but no repair or
  migration policy exists yet.
- Android QuickJS build remains `BLOCKED` from M2.

### 11.7 How to verify M4

```powershell
$env:NODE_OPTIONS="--max-old-space-size=2048"
pnpm typecheck
pnpm check:miniapp
pnpm test:miniapp
pnpm --filter @qchat/miniapp-service-runtime test
pnpm --filter @qchat/miniapp-test-harness test
Get-Content docs/compatibility.md
Get-Content docs/adr/010-synchronous-api-channel.md
```

### 11.8 ADRs written in M4

- **ADR 010 — Synchronous API channel and network transport seam.** One
  synchronous host binding for the APIs that must return immediately, with the
  storage cache kept in the host and no I/O in the call; `wx.request` transport
  injected by the host. It amends ADR 009's "the engine never blocks on the
  host" to "never blocks on host I/O".

## 12. M5 task plan

| # | Task | Done when | Evidence |
|---|---|---|---|
| 1 | `.qxpkg` builder and verifier | ZIP with `manifest.json`, `signature.ed25519` and files; every file hashed; Ed25519 over canonical manifest; limits and safe paths; runtime gate | `packages/miniapp-compiler/src/package.ts`; `test/package.test.ts` |
| 2 | Compiled view bundle | `build/view.json` produced by the compiler and required by the manifest; host reads it without compiling | `src/build.ts`; `packages/miniapp-contracts/src/manifest.ts` |
| 3 | Installer | Verify → staging → atomic rename → `state.json`; two versions; rollback; revoked and downgrade refused | `src/install.ts` (`PackageStore`) |
| 4 | Storage isolation | Per-app directory, hashed key file names, quota, corruption error | `src/install.ts` (`FileStorageAdapter`) |
| 5 | Installed run | An installed package runs from its bundle; a missing or mismatched bundle is refused | `packages/miniapp-test-harness/src/sample.ts` (`loadInstalledPackage`); `test/installed.test.ts` |
| 6 | Android host seam | Layout, origin, bridge, engine and teardown fixed in an ADR; build/device honestly `BLOCKED` | ADR 011 |
| 7 | M5 report + exit check | `STATUS.md` report, compatibility rows, removal progress, ADR 011 | This section and §13 |

## 13. M5 phase report

### 13.1 Exit check

**Result:** `PASS` for the M5 done-when condition — "`.qxpkg` verified; tamper
tests; atomic install/rollback". The package format, installer and storage are
implemented and verified in Node. The Android host build and device run are
`BLOCKED` (no SDK/NDK/emulator/phone) and are carried to M6; M5 does not claim
them.

| Checklist item | Evidence |
|---|---|
| `.qxpkg` builder | `src/package.ts`: ZIP writer (stored/deflate), CRC32, canonical manifest, Ed25519 signature, `signature.ed25519` |
| Verifier order | size → ZIP limits → path/extension → manifest schema → signature → per-file size/SHA-256 → runtime gate |
| Tamper tests | `test/package.test.ts`: wrong key, flipped archive byte, oversized archive, unsafe path, executable, missing page source |
| Compiled bundle | `src/build.ts`: `build/view.json` for every page; manifest requires it; `loadInstalledPackage` reads it |
| Atomic install | `PackageStore.install`: verify, staging directory, one rename, then `state.json`; a failure leaves the previous version |
| Rollback | `PackageStore.rollback` swaps `current`/`previous` without extraction; two versions retained |
| Revocation / downgrade | `PACKAGE_REVOKED`, `PACKAGE_DOWNGRADE_BLOCKED` tests |
| Storage isolation | `FileStorageAdapter`: per-app directory, SHA-256 key names, quota, `STORAGE_CORRUPT` |
| Installed run | `packages/miniapp-test-harness/test/installed.test.ts`: install `qchat-hello`, launch, tap, patch |
| Type check | `pnpm typecheck` pass (2 GB heap) |
| Isolation guard | `pnpm check:miniapp` pass (9 roots) |
| Tests | `pnpm test:miniapp` → **243 pass, 0 fail** (contracts 51, compiler 74, service 66, view 36, harness 16) |
| Android host | `BLOCKED`: no SDK/NDK/phone; seam and layout fixed in ADR 011 |
| Removal progress | 8/54 (rows 6, 7, 8, 13, 16, 26, 31, 34); rows 5 and 14 carried to M6 |
| Compatibility update | §1.0 package/bundle/install/storage rows with linked tests |
| Commit and push | M5 commit on `origin/feat/miniapp-v7` |

### 13.2 What M5 proves

- A package cannot be built without a manifest-consistent file list: every file
  is hashed before the manifest is signed, so a caller cannot sign bytes that do
  not match what ships.
- Verification is ordered and fails closed: a wrong key, a flipped byte, an
  oversized archive, an unsafe path or an executable is refused before anything
  is written.
- Installation is atomic and reversible: a failed install leaves the previous
  version untouched, a rollback needs no re-extraction, and a revoked or
  downgraded version is refused.
- Storage cannot escape an app: the file name is the SHA-256 of the key, the
  quota is checked before a write, and a corrupt record is an error, not a
  silent reset.
- The device path needs no compiler: `build/view.json` carries every compiled
  template and stylesheet, and an installed package renders and handles a tap in
  the Node host from that bundle alone.

### 13.3 What M5 does not prove

- No Android WebView loaded a package, no QuickJS build ran, no JNI call was
  made, and no phone installed anything. The host seam is fixed, not built.
- The device Ed25519 verifier is still `UNVERIFIED`; the Dart `archive`/`crypto`
  reuse and the Ed25519 package choice are carried to M6 (ADR 008).
- No process death, disk-full, concurrent install, multi-process storage or
  device quota behaviour.
- No server upload route, signing service, key rotation or revocation feed; the
  server adapter is M9.
- No measurement of install time, bundle size, verification time or storage
  throughput.

### 13.4 Removal progress (section 12.2B)

| Decision | Total | Done | Remaining |
|---|---|---|---|
| REMOVE | 23 | 0 | 23 |
| ADAPT | 15 | 2 | 13 |
| REPLACE | 15 | 6 | 9 |
| BLOCKED | 1 | 0 | 1 |
| **Total** | **54** | **8** | **46** |

Past target milestone: 2 (rows 5 and 14, carried to M6). Blocked by
access/input: 1 (production apps).

Rows 7, 8, 16, 31 and 34 close with the new installer, storage, package tests,
validator and ZIP limits. The legacy files stay until row 1 at M11, so no
production app breaks in M5.

### 13.5 Compatibility matrix

§1.0 gained rows for the package builder, verifier, installer, storage isolation
and the compiled-bundle installed run, each with a linked test. The manifest row
now names `build/view.json`. No WeChat feature row changes status in M5; the
Android host rows stay `Not started` until M6 has a device.

### 13.6 Open risks / blocked

- The Android host is the largest unverified piece: WebView origin, message
  listener, QuickJS thread, sync binding and teardown must be built and tested on
  a device before any of it is claimed.
- A device Ed25519 verifier below Android API 33 needs a bundled implementation;
  the choice and license must be recorded before the first install.
- `build/view.json` is a new format surface: its version gate must be tested on
  the device host, not only in Node.
- Staging directories left by a crash are not swept on startup yet; M6 must add
  a startup cleanup with a test.
- The server upload/signing path is M9; M5 signs with a caller-supplied key in
  tests only.

### 13.7 How to verify M5

```powershell
$env:NODE_OPTIONS="--max-old-space-size=2048"
pnpm typecheck
pnpm check:miniapp
pnpm test:miniapp
pnpm --filter @qchat/miniapp-compiler test
pnpm --filter @qchat/miniapp-test-harness test
Get-Content docs/adr/008-package-format-signing.md
Get-Content docs/adr/011-installed-layout-and-android-host.md
```

### 13.8 ADRs written in M5

- **ADR 011 — Installed layout, compiled view bundle and the Android host
  seam.** `build/view.json`, the on-disk layout, atomic install/rollback, the
  asset-loader origin, the message listener, the engine thread and teardown.
  ADR 008 is amended for the bundle requirement, optional page JSON/WXSS and the
  registry error-code names.
- **ADR 012 — View WebView client, message transport and event semantics.**
  `window.__qchatView`, the `qchatViewBridge` channel, `view.ready`/`view.error`,
  the page-root theme, `bind`/`catch` bubbling and the dependency-free bundle.

## 14. M6 task plan

| # | Task | Done when | State |
|---|---|---|---|
| 1 | Android host | `packages/qchat_miniapp_webview` builds; `WebViewAssetLoader` serves the installed directory at the fixed origin; `addWebMessageListener` accepts only that origin; QuickJS runs on its own thread with the SDK and the ADR 010 sync binding | WebView host written in M7 host module 1 (CI build pending); QuickJS is host module 4; device `BLOCKED` |
| 2 | View WebView bundle | A dependency-free JS client applies `tree`/`ops` to the DOM, sets `data-theme` and `color-scheme` on the page root, and forwards events; tested against a fake DOM | Done (Node): `packages/miniapp-view-web`, 26 tests, 50.9 KB bundle; device WebView `BLOCKED` |
| 3 | Dart installer and runtime screen | Verify/install a `.qxpkg` from Dart (`archive` + an Ed25519 package), rollback, per-app storage; the QChat-drawn screen launches a verified package and reports errors honestly | Host module 3 (pending); Ed25519 choice still open |
| 4 | Device run | `qchat-hello` installs and runs on a real Android phone; a second Android/WebView version where available | `BLOCKED` (no phone) |
| 5 | Metrics | Section 9.1 cold start, install, first render, `setData` latency and memory, measured on the reference device | `BLOCKED` (no device) |
| 6 | Threat model and tests | `docs/security/threat-model.md`; adversarial bridge and package tests | Done for the Node-verifiable part; device threats stay `BLOCKED` |
| 7 | MVP report and exit check | Evidence table, `PASS`/`BLOCKED` per item, no device claim without a device | Done: §15; Node items `PASS`, device items `BLOCKED` |

M6 is the MVP checkpoint. Tasks 1 and 3 were not written in M6; they are host
modules 1 and 3 now. Tasks 4 and 5 need a real phone and stay `BLOCKED`; they are
reported as such, never as passed.

## 15. M6 report and exit check

### 15.1 Evidence

| Item | Evidence | State |
|---|---|---|
| View client applies a full tree, then path ops | `packages/miniapp-view-web/src/client.ts`; `test/client.test.ts` (18) | `PASS` (Node) |
| Page-root theme `data-theme` + `color-scheme`; theme event never reloads | `src/dom.ts`; `test/client.test.ts` | `PASS` (Node) |
| `bind` bubbles, `catch` stops at the element | `src/dom.ts`; `test/client.test.ts` | `PASS` (Node) |
| Foreign binding, ops before a tree, wrong page, stale `seq` rejected/ignored | `src/client.ts`; `test/client.test.ts` | `PASS` (Node) |
| `window.__qchatView.start/receive/destroy`; one start; missing root/channel refused | `src/install.ts`; `test/browser.test.ts` (5) | `PASS` (Node) |
| Dependency-free bundle: no import/require/eval/Function/innerHTML/fetch/XHR/WebSocket; runs in `vm` | `dist/qchat-view.js`; `test/bundle.test.ts` (2) | `PASS` (Node) |
| No `structuredClone` dependency (Chrome 61) | `packages/miniapp-view-runtime/test/view.test.ts` | `PASS` (Node) |
| Threat model with test map and residual risks | `docs/security/threat-model.md` | `PASS` |
| Adversarial package tests (ZIP64, encryption, symlink, tamper, oversized) | `packages/miniapp-compiler/test/package.test.ts` | `PASS` (Node) |
| Type check | `pnpm typecheck` | `PASS` |
| Isolation guard | `pnpm check:miniapp` (10 roots) | `PASS` |
| Tests | `pnpm test:miniapp` → **269 pass, 0 fail** (contracts 51, compiler 74, service 66, view 37, view-web 25, harness 16) | `PASS` |
| Android host build (asset loader, message listener, QuickJS thread, sync binding) | Not built in M6; the WebView host is written in M7 host module 1, QuickJS is module 4 | Device `BLOCKED` |
| Dart installer/runtime screen and device Ed25519 | Host module 3 (pending); Ed25519 package choice open | Device `BLOCKED` |
| `qchat-hello` on a real Android phone, second WebView version | No phone | `BLOCKED` |
| Section 9.1 cold start, install, first render, `setData` latency, memory | No reference device | `BLOCKED` |
| Foreign origin/frame and closed-page bridge tests on a real WebView | No device | `BLOCKED` |

### 15.2 What M6 proves

- One renderer and one render session drive the Node harness and the WebView
  client; there is no second renderer to drift.
- Page data reaches the DOM as text and attributes only. The bundle test proves
  the shipped client has no HTML sink, dynamic code or network primitive.
- The render protocol is enforced at the view edge: binding, page id, monotonic
  `seq`, tree-before-ops, and a theme event that changes the root only.
- `catch` stops native propagation and `bind` lets it bubble, so WeChat event
  semantics survive the DOM mapping.
- The package path refuses forged, oversized, ZIP64, encrypted, symlinked and
  tampered archives before anything is written.

### 15.3 What M6 does not prove

- No WebView origin check, message listener, QuickJS JNI, Ed25519 verifier, TLS
  stack, storage durability or theme matrix has run on a phone. Those items are
  `BLOCKED`; the MVP is not complete.
- The `setData` cost is a tree clone plus a diff per batch. It is unmeasured on
  the reference device; a missed target needs a direct DOM patch (threat model
  residual risk 9).
- `view.ready`/`view.error` are new internal names; the Android and iOS hosts
  both route them, and a real device run is still pending.

### 15.4 Exit check

`PASS` for the Node-verifiable M6 items, with tasks 1, 3, 4, 5 and the device
parts of 2 and 6 `BLOCKED`. This is the spec's `BLOCKED` rule: the phase closes,
M7 may start, and every device claim stays `UNVERIFIED` until the first real
device run. The MVP is **not** declared complete.

## 16. M7 task plan

M7 delivers section 7 P1/P2 components, section 6 source targets (WXS, npm,
subpackages, UniApp/Taro `mp-weixin`), and the section 8 post-MVP APIs. It was
paused after task 2 by the owner's 2026-11-28 correction: the Android host is
written first, in modules (§1), then iOS. Tasks 3–7 are done on Node (report
§17). Device measurements stay `BLOCKED`; every device claim is `UNVERIFIED`.

| # | Task | Done when | State |
|---|---|---|---|
| 1 | P1 components | `textarea`, `checkbox`/`checkbox-group`, `radio`/`radio-group`, `switch`, `slider`, `picker`, `form`, `swiper`/`swiper-item` and the tab bar are real web components in `COMPONENTS_SOURCE`; the registry carries `Experimental` with a linked test; the renderer accepts every P1 tag | Done (Node): 12 P1 web components, 12 new tests; `picker` is `Partial` |
| 2 | Custom components | `usingComponents` resolves a package-local component; its properties, `slot` and events compile to `wx-<name>`; `Component()` registers it in the SDK; a missing component is a compiler diagnostic, never a silent plain tag | Done (Node): compiler 85, service 76, harness 21; app/page/nested `usingComponents`, properties/defaults/observers/lifetimes, `setData`/`triggerEvent`, default and named slots, scoped component WXSS; `qchat-components` runs from source and from an installed bundle. `behaviors` and full style isolation are not done |
| 3 | WXS | `.wxs` compiles at build time to a typed AST and runs in an isolated interpreter inside the View Runtime (`getRegExp`, `console`, `module.exports`/`require`); no bridge, DOM, timers or host globals; event handlers and template calls; ADR 013 | Done (Node): compiler 102 (17 WXS), service 80 (4 WXS), harness 21; `var`/functions/control flow, literal `require`, template calls and `wxs:` events, `ownerInstance.callMethod`, page-only, limits and `WXS_*` codes; ADR 013; CI green on `0f2e2d4` (push run `46166322775`). Component WXS, computed callees and the rest of the `ownerInstance` API are not done |
| 4 | Source targets | Subpackages (main and independent) in `app.json`, manifest, compiler and installer; npm dependencies bundled at build time under a documented rule; UniApp/Taro `mp-weixin` output detected and adapted; ADR 014 | Done (Node): contracts 60 (9 subpackage), compiler 127 (10 subpackage, 7 npm, 6 source-target), service 80, harness 21; `subPackages` signed and merged into `pages`, independent boundary on files/WXSS/requires, npm copied under `npm/` with literal `require` rewritten, native/builtin/JSON/dynamic/two-version rejected, `miniprogramRoot` and UniApp/Taro generated roots detected; Dart parser and `fixture-subpackages.qxpkg` (17 tests); ADR 014. A real-device run stays `UNVERIFIED` |
| 5 | Remaining APIs | `chooseImage`, `chooseMedia`, `scanCode`, `getLocation`, `uploadFile`, `downloadFile`, `connectSocket`, clipboard, `login` (QChat code exchange), `menu`, audio, file and device APIs, `setNavigationBarColor`, `setTabBarStyle`, `onThemeChange`/`offThemeChange` and the QChat runtime theme switch; registry, API host, adapters, ADR 015 | Done (Node): registry 18 M7 entries, one permission gate, typed bar/action-sheet/menu events, eight adapter seams (absent ⇒ `API_UNSUPPORTED`), task objects with progress/abort/send/close, theme switch through the host, honest `API_UNSUPPORTED` for audio/file manager; contracts 60, service 106, harness 22; ADR 015. Device adapters and the login server exchange stay `BLOCKED` |
| 6 | P2 components | `video` (`<video>`), `canvas`, `map`, `camera` behind the documented web technology and permission rules; each status is `Partial`/`Experimental`/`Unsupported` with a linked test and the documented difference | Done (Node): `video` is `Partial` (`wx-video` over HTML `<video>`, six events, packaged `src`/`poster`, a network/`data:` source is refused with `error`). `canvas` (real 2D canvas + `CanvasContext` over `qchat.canvas`), `map` (Mercator canvas, markers, `MapContext` over `qchat.map`) and `camera` (`getUserMedia`, `takePhoto` over `qchat.camera`) are `Partial`; the `view.command` channel, reserved reply handler, device host/simulator/Dart/native routing and `wx.createCanvasContext`/`canvasToTempFilePath`/`createCameraContext`/`createMapContext`/`createSelectorQuery`/`getWindowInfo` are in place. contracts 67, compiler 143, service 116, view-runtime 102, view-web 36, device-host 17, harness 32; ADR 020. Device camera/map/canvas `UNVERIFIED` |
| 7 | M7 report and exit check | Compatibility rows updated, tests pass, `PASS`/`BLOCKED` per item, no device claim without a device | Done (Node): report §17; every M7 row has a status and a linked test; Node checks pass; device items `BLOCKED` |

Order: 1 and 2 (view surface), 3 (WXS), 4 (source targets), 5 (APIs), 6 (P2),
7 (report). Each task ends with `pnpm test:miniapp`, `pnpm typecheck`,
`pnpm check:miniapp`, and a commit.

Decisions that M7 must record in an ADR:

- WXS sandbox: what the interpreter may touch, how a `.wxs` module is resolved,
  and why the WXML expression evaluator is not reused for arbitrary statements.
- npm: which packages are compatible (no native addons, no Node built-ins, no
  dynamic `require`), and how the build fails loudly on the rest.
- Subpackages: how the manifest names a package, how an independent subpackage
  loads without the main package, and the install layout.
- UniApp/Taro: what is adapted (`miniprogramRoot`, generated `app.json`, the
  component/style output) and what is `Unsupported`.
- Each API group: permission, allowlist, adapter seam, errors, and the device
  work that stays `BLOCKED`.

### 16.1 Assumptions carried into M7

- P1 components are drawn in the View Runtime; the tab bar is drawn by the View
  Runtime from `app.json` and `wx.setTabBarStyle`, not by Flutter.
- `picker` `region` mode is `UNVERIFIED` against the pinned base library and
  stays `Partial` until checked; the other modes are implemented.
- `login` never returns a QChat session credential. It returns a short-lived
  code that the QChat server exchanges for a per-app user identifier; the
  exchange endpoint is M9/M10 backend work and is `BLOCKED` until the server
  contract exists.
- `map` needs a web map provider to show real tiles; the runtime ships a
  provider adapter and a vector fallback, so a page without a provider draws a
  grid rather than a fake static map. Network tiles stay blocked by the CSP.
- `camera` uses `getUserMedia` in the WebView. The follow-up added the Android
  `onPermissionRequest` and iOS `WKUIDelegate` grants and the capture path, but
  the iOS `qchat-app:` origin is not a secure context, so `camera` is `Partial`
  and the alternative capture paths stay `wx.chooseMedia`, `wx.chooseImage` and
  `wx.scanCode` (ADR 020).

### 16.2 Host module 1 — Android WebView host

Written 2026-11-28 in `packages/qchat_miniapp_webview`:

- `android/src/main/kotlin/com/qchat/miniapp/webview/MiniAppOrigin.kt` — app id,
  semver, session, page and route validation; the exact origin
  `https://appassets.androidplatform.net/qchat/<appId>/<version>/`.
- `MiniAppAssetPathHandler` / `MiniAppAssetPaths` — `WebViewAssetLoader` serves
  the installed version and the host page; traversal, encoded traversal,
  backslash, colon and dot segments are refused; only view assets (images,
  fonts, audio, video) are served, never `app.js`, page `.js`, `.wxml`, `.wxss`,
  `build/view.json` or `manifest.json`.
- `MiniAppWebViewHost` — `WebSettings` hardening, CSP, `addWebMessageListener`
  bound to the exact origin, main-frame and current-URL checks, binding and size
  checks, `__qchatView.start/receive/destroy`, teardown.
- `MiniAppBundle` — reads the page CSS from `build/view.json` and checks
  `formatVersion`; unknown versions are refused.
- `MiniAppWebView` / `MiniAppWebViewController` (Dart) — `AndroidView` and one
  `qchat/miniapp/<viewId>` channel per page.
- JVM tests: `MiniAppOriginTest`, `MiniAppAssetPathsTest`, `MiniAppBundleTest`.

Evidence in this push: `flutter analyze` (plugin and app) clean; root
`pnpm typecheck` clean; `pnpm check:miniapp` passes including the new
`check-miniapp-webview-assets.mjs`; view-web 26 tests pass. The CI build and the
JVM tests are `PENDING` on the push that adds this section. Device: `UNVERIFIED`.

Also fixed in this module: the view DOM adapter now rewrites a WXML
package-root URL (`/assets/logo.png`) to a relative URL, so it stays inside the
installed version instead of hitting the origin root. `src`/`poster` only;
protocol-relative URLs are untouched.

### 16.3 M7 task 4 — source targets

Written 2026-11-29 on Node and Dart, no device run:

- `packages/miniapp-contracts/src/subpackages.ts` — `parseSubPackages`,
  `isInsidePackage`, `subPackageForRoute`; 16 packages, 64 pages each, no nested
  or reserved roots, unique full routes. `manifest.ts` adds the signed
  `subPackages` field; `pages` is the merged table and `entry` stays in the main
  package. A manifest without the field is unchanged.
- `packages/miniapp-compiler/src/build.ts` — compiles every route, marks
  `ViewBundlePage.package`, omits `app.wxss` and app-level `usingComponents` for
  independent pages, and enforces the independent root on page, component, WXS
  and WXSS `@import` files and on the literal `require` graph.
- `packages/miniapp-compiler/src/require-scan.ts` — `RequireCall` spans,
  `scanRequires` and `rewriteRequires`; comments, strings and template literals
  are skipped.
- `packages/miniapp-compiler/src/npm.ts` — copies compatible CommonJS packages
  under `npm/<name>/...` and rewrites `require("pkg")` to
  `require("npm/pkg/entry.js")`, so the runtime resolver is unchanged. Rejects
  Node built-ins, native addons, JSON and dynamic requires, unresolved packages
  and two versions of one specifier.
- `packages/miniapp-compiler/src/source-target.ts` — detects native, UniApp and
  Taro from `project.config.json` `miniprogramRoot` and `package.json`, builds
  the generated `mp-weixin` tree, and fails on missing output or unsupported
  `plugins`/`workers`/`functionalPages`.
- `packages/miniapp-compiler/src/package.ts` — `parseAppJson` merges subpackage
  routes into the signable manifest; the `.qxpkg` bytes are unchanged when
  `app.json` declares no subpackage.
- `apps/mobile/lib/features/miniapps_host/miniapp_package.dart` —
  `MiniAppSubPackage`, `parseMiniAppManifest` and the same subpackage rules;
  `fixture-subpackages.qxpkg` is signed by the fixed fixture key.

Tests: contracts 60 (9 subpackage), compiler 127 (10 subpackage, 7 npm, 6
source-target, 2 package), service 80, harness 21; `pnpm typecheck` and
`pnpm check:miniapp` pass; `apps/mobile/test/miniapp_package_test.dart` 17 tests
pass locally. ADR 014. A real subpackage, npm package and UniApp/Taro output on
a phone stay `UNVERIFIED`; no device claim is made.

CI: push run `46214126540` and pull request run `46214133231` on `5f94db7` are
green — Detect iOS changes, Analyze and test, Build web, Build apk, the
debug-APK host tests and, on the pull request, the simulator app and the
unsigned IPA. The first pull request run on the task-4 commit
(`46211495366`) failed in `Build apk` (39 s) and `Build unsigned iOS IPA`
(100 s) while the same commit passed push run `46211490650`; both failures
finished far faster than the 9-10 minutes a green release build takes and no
log was readable, so they were treated as transient runner failures and the
re-run was green. The workflow now tees the release APK/web build and the
unsigned IPA build and re-raises their errors as public check annotations (the
same pattern the debug-APK job already used), so a repeat is diagnosable
without admin access. macOS minutes for task 4: about 28 (run `46211495366`
12, run `46214133231` 16).

### 16.4 M7 task 5 — remaining APIs

Written 2026-11-29 on Node, no device run:

- `packages/miniapp-contracts/src/apis.ts` — 18 M7 registry entries:
  `wx.setNavigationBarColor`, `wx.setTabBarStyle`, `wx.showActionSheet`,
  `wx.getMenuButtonBoundingClientRect`, `wx.setClipboardData`,
  `wx.getClipboardData`, `wx.chooseImage`, `wx.chooseMedia`, `wx.scanCode`,
  `wx.getLocation`, `wx.uploadFile`, `wx.downloadFile`, `wx.connectSocket`,
  `wx.login`, `wx.createInnerAudioContext`, `wx.getFileSystemManager`,
  `qchat.setColorScheme` and `qchat.task`. `wx.onThemeChange`/
  `wx.offThemeChange` are already registered. The registry still drives the
  bridge allowlist, and the contract test asserts exactly two QChat-namespaced
  names.
- `packages/miniapp-service-runtime/src/api-host.ts` — one permission gate on
  the asynchronous and synchronous paths (`IMPLICIT_PERMISSIONS` granted;
  prompted permissions denied unless `options.permission` grants them), typed
  `host.navigationBar`, `host.tabBar`, `host.actionSheet` and
  `host.actionSheetResult` events, the `wx.getMenuButtonBoundingClientRect`
  synchronous read, and the upload/download/socket task table with
  `pending()`/`close()` covering sheets and tasks. `close()` aborts every
  transfer, closes every socket with code 1000 and `"page closed"`, and answers
  the original request with `BRIDGE_PAGE_CLOSED`.
- `packages/miniapp-service-runtime/src/{adapter-error,clipboard,media,device,transfer,socket,login,theme-control}.ts`
  — `ApiAdapterError`/`errorFromAdapter` and the eight adapter seams. An absent
  adapter is `API_UNSUPPORTED`; `MemoryClipboardAdapter` is test/simulator only.
- `packages/miniapp-service-runtime/src/sdk.ts` — `wx.*` wrappers for every new
  API, `wx.onThemeChange`/`offThemeChange` listeners that stay inside the
  engine, `__qchatTheme`, `__qchatTaskEvent`, the task objects
  (`onProgressUpdate`/`abort` and `onOpen`/`onMessage`/`onClose`/`onError`/
  `send`/`close`) and `qchat.setColorScheme`. `wx.createInnerAudioContext` and
  `wx.getFileSystemManager` throw `API_UNSUPPORTED`.
- `packages/miniapp-service-runtime/src/sdk-runtime.ts` — `setTheme` and
  `taskEvent`; task ids are validated (`^[udw][0-9]{1,6}$`) before the engine
  call.
- `packages/miniapp-test-harness/src/host.ts` — adapter options, `notifyTask`
  wired to `sdk.taskEvent`, and a sample `ThemeControl` that stores the
  declaration, re-themes the open page and pushes the resolved theme.
- `docs/adr/015-remaining-apis.md` — the API groups, the permission gate, the
  adapter rule, the task lifecycle, the theme owner, the login seam and the two
  honest stubs.
- `docs/compatibility.md` §1.2 — every row updated with its status, linked test
  and the device caveat; `wx.login` is `Partial` (seam only), audio and file
  manager are `Unsupported`.

Tests: contracts 60, service 106 (18 new API-host tests: permission gate, bars,
action sheet, clipboard, media, scan, location, upload/download, socket, login,
theme, menu button; 8 new SDK tests: theme listeners, `qchat.setColorScheme`,
menu button, task objects, audio/file stubs), harness 22 (the runtime theme
switch re-themes the open page). `pnpm typecheck`, `pnpm test:miniapp` and
`pnpm check:miniapp` pass locally; the view bundle was regenerated with
`node scripts/sync-miniapp-webview-assets.mjs` because the registry is embedded
in it. Device work stays `BLOCKED`: no picker, scanner, location fix, clipboard,
upload, download, socket or runtime theme switch has run on a phone, and the
`wx.login` server exchange is M9/M10. Nothing here is `PASS`.

CI: push run `46217568031` and pull request run `46217572609` on `e18e00b` are
green — Detect iOS changes, Analyze and test, Build web, Build apk and the
debug-APK WebView host tests on both, and the simulator app and unsigned IPA on
the pull request (a pull request compares the whole branch, so the iOS jobs run
even when the new commit touches no iOS code). That is `VERIFIED` for the builds
only; every device item remains `BLOCKED`/`UNVERIFIED`. macOS minutes for task 5:
about 17 (pull request run: Simulator 8.7, IPA 8.4; the push run skipped both).

### 16.5 M7 task 6 — P2 components

Written 2026-11-29 on Node, no device run:

- `packages/miniapp-contracts/src/components.ts` — `video` is `Partial`;
  `canvas`, `map` and `camera` are `Unsupported`. The registry stays the single
  source for the compiler gate, `WEB_COMPONENTS` and the compatibility matrix.
- `packages/miniapp-view-runtime/src/components.ts` — `wx-video` wraps one
  `<video part="video" playsinline preload="metadata">`. Props `src`, `controls`
  (default `true`), `autoplay`, `loop`, `muted`, `poster`, `object-fit`
  (`contain` default, `fill`, `cover`). Events `play`, `pause`, `ended`,
  `timeupdate` (`{currentTime, duration}`), `error` (`{errMsg}`) and
  `fullscreenchange` (`{fullScreen}`). `src` and `poster` are package-relative;
  a network or `data:` `src` is refused before it reaches the element and emits
  `error` once, a network `poster` is dropped without an error. `P2_SUPPORTED`,
  `P2_UNSUPPORTED` and `p2ComponentsAccountedFor()` assert that every P2 is
  either drawn or explicitly `Unsupported`, so a silent blank element cannot
  reappear.
- `packages/miniapp-compiler/src/wxml-compiler.ts` — `COMPONENT_BY_NAME` plus a
  registry status check: a registered `Unsupported` component fails the build
  with `COMPONENT_UNSUPPORTED` at its file, line and column, exactly like an
  unknown tag. `<video>` compiles normally.
- `docs/adr/020-p2-components.md` — why `video` is `Partial` (codecs are the
  WebView's, no `VideoContext`/danmu/gesture/presentation props, packaged media
  only), why `canvas` cannot cross the Service Runtime bridge, why `map` needs a
  licensed provider and network traffic the CSP refuses, and why `camera`
  (`getUserMedia`) needs a secure context, a WebView capture grant and the
  manifest `camera` permission in the view request — none of which exists.
  `camera` supersedes the §16.1 assumption that it would ship in this
  milestone; the supported capture paths stay `wx.chooseMedia`,
  `wx.chooseImage` and `wx.scanCode`.
- `docs/compatibility.md` §1.3 — the four P2 rows now carry their status, the
  linked test and the documented difference.

Tests: contracts 61 (P2 statuses), compiler 128 (`<canvas>`, `<map>`,
`<camera>` fail; `<video>` compiles), view-runtime 55 (P2 accounting and four
video tests: props/events, package-relative `src`, network refusal, poster
drop). `pnpm typecheck`, `pnpm test:miniapp` and `pnpm check:miniapp` pass
locally; `qchat-view.js` and `qchat-components.js` were regenerated and the
WebView assets re-synced because the registry is embedded in the bundle.

Device work stays `BLOCKED`: playback, codecs, fullscreen, the network-refusal
message on a real WebView, and the capture paths have not run on a phone.
`VERIFIED` covers only "the scripts and tests run"; every device claim is
`UNVERIFIED`.

CI: push run `46219990493` (Flutter app `#277`) and pull request run
`46219994628` (Flutter app `#278`) on `b072971` are green — Detect iOS changes,
Analyze and test, Build web, Build apk and the debug-APK WebView host tests on
both, and the simulator app and unsigned IPA on the pull request. The Server and
Mini App Studio workflows are green on the same commit. That is `VERIFIED` for
the builds only. macOS minutes for task 6: about 20 (pull request run:
Simulator 9.0, IPA 11.0; the push run skipped both because no iOS file
changed).

### 16.6 M7 follow-up — canvas, map and camera

Written 2026-12-02 on Node, no device run. The three `Unsupported` P2 components
are implemented, so `pages/c-media` no longer produces `COMPONENT_UNSUPPORTED`.

- **One new channel, no new bridge kind.** A page API that needs the DOM travels
  as a host→view `view.command` (`VIEW_COMMAND_EVENT`) with
  `{commandId, tag, target, command, params}`; the WebView answers through a
  `view.event` whose handler is the reserved `VIEW_COMMAND_REPLY_HANDLER`
  (`__qchatViewCommand`). The device host, the Studio simulator, the test harness
  and the Dart service host consume that reply before page routing, so a page
  handler can never see it. `MAX_VIEW_COMMAND_BYTES` is 512 KiB.
- **`canvas`** — `wx-canvas` owns a real `<canvas>`. Drawing arrives as
  `qchat.canvas` `draw` actions (`set`/`call`/`gradient`/`resize`), sizing applies
  the device pixel ratio, and `export` returns a `data:` URL that `<image>`
  accepts. The SDK exposes `wx.createCanvasContext` (a queued `CanvasContext`
  proxy) and `wx.canvasToTempFilePath`; the page never receives a DOM node.
  `type="webgl"` is refused with `error`.
- **`map`** — `wx-map` draws an interactive Mercator surface with pan, pinch
  zoom and DOM markers, plus polylines, polygons and circles. Tiles come from an
  optional `window.__qchatMapProvider`/`__qchatMapProviders` adapter; with none,
  it draws a vector grid. `wx.createMapContext` covers `getCenterLocation`,
  `moveToLocation`, `getScale`, `getRegion`, `includePoints`, `translateMarker`,
  `setCenterOffset`, `getRotate` and `getSkew` over `qchat.map`; `markertap`,
  `regionchange` and `updated` are emitted.
- **`camera`** — `wx-camera` calls `getUserMedia`, honours `device-position` and
  `flash`, pauses on page hide, emits `initdone`/`stop`/`error`, and captures the
  live frame for `takePhoto` over `qchat.camera`. A denied permission or missing
  device emits `error`; `takePhoto` then fails with `CAMERA_NOT_READY`.
  `mode="scanCode"` emits `CAMERA_SCAN_UNSUPPORTED`. Android's
  `onPermissionRequest` grants `RESOURCE_VIDEO_CAPTURE` only and iOS's
  `WKUIDelegate` grants `.camera` only; both are `UNVERIFIED` until CI compiles
  them.
- **New APIs** — `wx.getWindowInfo` (sync), `wx.createSelectorQuery`
  (`qchat.query`, one per selected node, returns `{items}`),
  `wx.createCanvasContext`, `wx.canvasToTempFilePath`, `wx.createCameraContext`
  and `wx.createMapContext`. Every request is validated before it reaches the
  WebView; a malformed one answers `API_INVALID_ARGUMENT` locally.
- **Tests** — contracts 67, compiler 143, service 116, view-runtime 102,
  view-web 36, device-host 17, harness 32; `pnpm typecheck` and
  `pnpm check:miniapp` pass. `qchat-view.js` (52 149 bytes),
  `qchat-components.js` (149 513 bytes) and `service-host.js` (219 121 bytes)
  were rebuilt and re-synced.
- **Gaps** — no online tiles under the CSP, so satellite/traffic/provider layers
  are absent; `controls` are parsed but not drawn; `hidpi` is always on and
  `type="webgl"` is refused; iOS `qchat-app:` is not a secure context;
  `frame-size` is reflected and `resolution` is a hint. Device camera, map tiles
  and canvas pixels stay `UNVERIFIED`.

## 17. M7 report and exit check

M7 is done on Node. Every task below has a result, a linked test and an honest
device label. No device item is `PASS`; the device run is `BLOCKED` because
there is no phone.

### 17.1 Task results

| Task | Result | Evidence | Device |
|---|---|---|---|
| 1 — P1 components | `PASS` (Node) | 12 P1 web components; view-runtime 55; `docs/compatibility.md` §1.3; registry is the single source | `BLOCKED` |
| 2 — Custom components | `PASS` (Node) | compiler 128, service 106, harness 22; app/page/nested `usingComponents`, props/defaults/observers, lifetimes, `setData`/`triggerEvent`, default and named slots, scoped component WXSS; `behaviors` and full style isolation stay `Partial` | `BLOCKED` |
| 3 — WXS | `PASS` (Node) | compiler 128 (17 WXS), service 106 (4 WXS); typed AST, isolated interpreter, limits and `WXS_*` codes; page-only; ADR 013 | `BLOCKED` |
| 4 — Source targets | `PASS` (Node) | contracts 61, compiler 128, service 106, harness 22, Dart parser 17; subpackages, npm copy, UniApp/Taro detection; ADR 014 | `BLOCKED` |
| 5 — Remaining APIs | `PASS` (Node) | 18 registry entries, one permission gate, eight adapter seams, task lifecycle, theme switch; contracts 61, service 106, harness 22; ADR 015. `wx.login` seam only; audio/file manager `Unsupported` | `BLOCKED` |
| 6 — P2 components | `PASS` (Node) | `video` `Partial`; `canvas`/`map`/`camera` implemented and `Partial` (follow-up §16.6); `view.command` channel; contracts 67, compiler 143, service 116, view-runtime 102, view-web 36, device-host 17, harness 32; ADR 020 | `BLOCKED` |
| 7 — Report and exit check | `PASS` (Node) | this section; matrix rows with linked tests; ADRs 013–020 | `BLOCKED` |

### 17.2 Compatibility matrix

`docs/compatibility.md` is the denominator. Every M7 row has a status
(`Supported`, `Partial`, `Experimental` or `Unsupported`) and a linked test, or
is explicitly `Not started` with no claim:

- §1.0 — the QChat runtime contracts, the WebView client and both hosts.
- §1.1 — the MVP APIs; unchanged in M7 except the theme switch link.
- §1.2 — the 18 M7 APIs plus `wx.onThemeChange`/`offThemeChange`, the QChat
  theme switch, `qchat.task`, and the two honest `Unsupported` stubs.
- §1.3 — P0, P1 and P2 components; `canvas`, `map` and `camera` are `Partial`
  after the follow-up (§16.6), with the documented gaps.
- §1.4 — WXS, subpackages, npm and UniApp/Taro.
- §1.5 and §1.6 — the theme matrix and the performance values, still
  `Not started`/`BLOCKED` until a device exists.

No row is marked `Supported` on the strength of a device that was never run.
`Experimental` means "implemented and tested on Node", not "verified on a
phone".

### 17.3 Checks run

| Check | Result |
|---|---|
| `pnpm typecheck` | pass locally (`NODE_OPTIONS=--max-old-space-size=4096`) |
| `pnpm test:miniapp` | contracts 61, compiler 128, service 106, view-runtime 55, view-web 26, harness 22 |
| `pnpm check:miniapp` | isolation and WebView-asset checks pass |
| Dart `apps/mobile/test/miniapp_package_test.dart` | 17 pass locally |
| CI (push and pull request) | green on `b072971` (Flutter app push run `46219990493`, pull request run `46219994628`); Linux jobs on both, macOS simulator and unsigned IPA on the pull request; Server and Mini App Studio also green |
| Real Android device | `BLOCKED` (no phone) |
| Real iOS device | `BLOCKED` (no iPhone, no signing) |

The task-7 commit `33ae590` is documentation only. Its pull request run
`46221268260` (Flutter app) is green, as are Server `46221268231` and Mini App
Studio `46221268234`. No push run exists for that commit, which is correct: the
Flutter workflow's path filter covers only `apps/mobile/**`,
`packages/qchat_miniapp_webview/**`, `packages/qchat_miniapp_quickjs/**`,
`packages/miniapp-view-web/**` and its own file, and the commit touches none of
them.

### 17.4 Exit check

- **Matrix and ADRs:** `PASS` — every M7 row has a status and a linked test;
  ADRs 013 (WXS), 014 (source targets), 015 (remaining APIs), 016 (signing),
  017 (QuickJS), 018 (iOS host), 019 (iOS service runtime) and 020 (P2
  components) exist.
- **Node-verifiable behaviour:** `PASS` — the scripts and tests above run and
  pass.
- **Device behaviour:** `BLOCKED` — no QuickJS/JSC evaluation, timeout,
  memory or poisoning run; no per-ABI size; no WebView render; no
  subpackage/npm/UniApp/Taro run; no picker, scanner, location, clipboard,
  transfer, socket, login, task, theme-switch or video playback run; no camera
  permission run.
- **Host builds:** `VERIFIED` for "the builds succeed" only — the CI debug APK
  and the macOS simulator/unsigned-IPA jobs; every runtime claim on a device is
  `UNVERIFIED`.

### 17.5 What M7 does not prove

- Nothing about a real WebView: CSP enforcement, `media-src`, the network
  refusal, video codecs or fullscreen.
- Nothing about QuickJS or JavaScriptCore: timing, memory ceilings, stack
  limits, timeout poisoning, `eval`/`Function` parity.
- Nothing about the device adapters behind the new APIs, the OS permission
  prompts, or the `wx.login` server exchange (M9/M10).
- Nothing about subpackage load order, npm resolution or UniApp/Taro output on
  a phone.
- No performance value; §1.6 stays `BLOCKED` until the reference device is
  named.

The next milestone is **M8 — iOS host** (§18): the code is host modules 5–6,
pushed and built in CI; the device run is `BLOCKED` until an iPhone and signing
exist.

## 18. M8 task plan

M8 is the iOS host. Modules 5–6 already deliver the `WKWebView` view host, the
JavaScriptCore service runtime, the bridge and the install path, and both macOS
jobs build them. M8 closes the remaining gap between the two hosts and records
what a device would have to prove.

| # | Task | Done when | State |
|---|---|---|---|
| 1 | iOS host parity audit | Android and iOS agree on origin rules, the asset allowlist, the CSP, the bridge envelope/limits/codes, the channels and the install paths; any drift is fixed with a build-verified change | Done: audit found one drift (inline media), fixed in `MiniAppWebView.swift`; ADR 018 §6 amended; CI owns the Swift build |
| 2 | Signing and distribution decision | ADR 021 records the development/distribution path, the Apple Developer Program requirement, the 4.7.2 ownership question and the fact that signing is `BLOCKED` on owner input | Done: ADR 021 and `docs/store/apple-4.7.2-request.md`; signing/submission `BLOCKED` on owner question 5 |
| 3 | M8 report and exit check | Per-item `PASS`/`BLOCKED`; no device claim without a device | Done: report §19; code/build/decision `PASS`, iPhone/signing/adapters `BLOCKED` |

### 18.1 M8 task 1 — iOS host parity audit

Compared on 2026-11-29, file by file, against the Android host and ADR 018:

| Area | Result |
|---|---|
| Binding validation (app id, semver, session, page, route; dot/empty segments) | identical regular expressions and error code |
| Origin and navigation gate | `qchat-app://app`; only the version base path and `/qchat-host/`; `about:blank` during teardown |
| Asset allowlist | same extensions; service code and `manifest.json` never served; symlink/canonical-path escape refused |
| CSP | same directives, with the scheme instead of `'self'` (ADR 018 §4) |
| Bridge | same name, `v == 1`, four kinds, 1 MiB limit, main-frame and document checks, same `BRIDGE_*` codes |
| Per-view channel | `qchat/miniapp/<viewId>` with `ready`/`send`/`destroy`, `onMessage`/`onError`; errors queued until `ready` |
| Installer channel | `qchat/miniapp/installer`, method `versionDir`, same validation and error code |
| Bundle read | `qchat-view-bundle`, `formatVersion` 1, 8 MiB limit, page CSS from `build/view.json` |
| Service runtime | same `qchat/miniapp/service` channel and envelope (ADR 019) |

One drift was found and fixed: iOS set `allowsInlineMediaPlayback = false`, so
WebKit on iPhone would force fullscreen and ignore the `playsinline` attribute
of the `wx-video` component added in M7 task 6. Android plays the same
`<video>` inline. The host now sets `allowsInlineMediaPlayback = true`; picture
in picture stays off and autoplay is still gated by
`mediaTypesRequiringUserActionForPlayback = .all`. ADR 018 §6 and ADR 020 record
the amendment.

Evidence: the Swift change is compiled by the macOS simulator and unsigned-IPA
jobs. Push run `46223457576` on `a3ecb1d` is green — Analyze and test 2.4 min,
Build web 2.0, Build apk 8.4, debug-APK WebView host tests 8.7, iOS Simulator
7.9 and unsigned IPA 7.8. macOS minutes for task 1: about 16. The pull request
run `46223463162` was cancelled by the docs push (the workflow's
`cancel-in-progress` concurrency group); pull request run `#283` on `1d1270c`
is green. No Swift compiler exists locally, so the build result is the only
proof. WebView behaviour, the scheme handler, the CSP and inline playback on a
real iPhone stay `UNVERIFIED`/`BLOCKED`.

### 18.2 M8 task 2 — signing and distribution decision

Written 2026-11-29; nothing is signed and no Apple account exists:

- `docs/adr/021-ios-signing-and-distribution.md` — two tracks, never mixed:
  development uses the CI simulator app and the unsigned IPA (proof that the
  code compiles and links), distribution uses a build signed by the owner's
  Apple Developer Program team. The owner owns the team, certificates,
  profiles, App Store Connect record, bundle id and the 4.7.2 request; signing
  secrets never enter the repository and, if CI ever signs, live only in
  encrypted GitHub Actions secrets scoped to the macOS job. No enterprise,
  self-signed, jailbreak or sideloading path is a product path. Android follows
  the same rule with an owner-supplied release keystore.
- `docs/store/apple-4.7.2-request.md` — the draft request: what a Mini App is,
  every native capability exposed (`chooseImage`/`chooseMedia`, `scanCode`,
  `getLocation`, clipboard, network/transfer/socket, `login`, host UI), why the
  web API is not enough (no `BarcodeDetector` on iOS, custom-scheme documents
  are not secure contexts, CSP `connect-src 'none'`), the consent model
  (manifest declaration → QChat prompt → OS prompt, per-app, no inheritance),
  the 4.7.1/4.7.4/4.7.5 duties, and the fallback: a refused API is
  `Unsupported` with a typed error, never silently disabled.
- `docs/store-policy.md` §3–4 — the open M8 items now point at the draft and
  ADR 021.

Exit state: the decision is `PASS`; submitting the 4.7.2 request and signing a
device build are `BLOCKED` on `STATUS.md` §2.3 question 5 (Apple Developer
account and who owns the request). No device item moves; the unsigned IPA is
still not installable and is not treated as evidence.

## 19. M8 report and exit check

M8 is closed on the code, the builds and the decision. The iPhone run is
`BLOCKED` because there is no Apple account, no signed build and no device.

### 19.1 Task results

| Task | Result | Evidence | Device |
|---|---|---|---|
| 1 — iOS host parity audit | `PASS` (builds) | host modules 5–6; parity table §18.1; one drift fixed (`allowsInlineMediaPlayback`); push run `46223457576` green including both macOS jobs | `BLOCKED` |
| 2 — Signing and distribution decision | `PASS` (decision) | ADR 021; `docs/store/apple-4.7.2-request.md`; store-policy §3–4 | signing `BLOCKED` on owner |
| 3 — M8 report and exit check | `PASS` (Node/docs) | this section | `BLOCKED` |

### 19.2 What M8 proves

- The iOS view host exists: `WKWebView` platform view, `qchat-app://` scheme
  handler, host page and bridge bootstrap, CSP, navigation gate, error queue,
  installer channel and bundle read (ADR 018).
- The iOS service runtime exists: JavaScriptCore behind the same
  `qchat/miniapp/service` channel and JSON envelope as QuickJS, with the
  documented timeout poisoning (ADR 019).
- The two hosts agree on the contract: binding validation, origin, asset
  allowlist, CSP, bridge envelope/limits/codes, per-view and installer channels,
  install layout (parity table §18.1).
- CI builds both macOS artifacts on the Apple toolchain: the simulator app and
  the unsigned IPA, plus the Linux jobs on every push.
- The distribution path is decided and the Apple 4.7.2 request is drafted with
  every exposed native capability, its web alternative and its consent UI.

### 19.3 What M8 does not prove

- Nothing on a real iPhone: no install, no launch, no WebView render, no
  scheme-handler request, no bridge round trip, no CSP enforcement, no inline
  video, no JSC evaluation, timeout or memory behaviour.
- No signed build exists. The unsigned IPA is not installable and is not
  evidence of anything beyond "the build succeeds".
- **The device API adapters are not written on either platform.** The M7 seams
  (picker, scanner, location, clipboard, upload/download, socket, login, theme
  control) are Node interfaces; no Kotlin, Swift or Dart adapter implements them
  yet, so every device API item stays `BLOCKED` even with a phone.
- The 4.7.2 request is a draft; Apple has not seen it. TestFlight, the App Store
  listing and the 4.7.1/4.7.4/4.7.5 product work are not started.
- No performance value; §1.6 stays `BLOCKED`.

### 19.4 Exit check

- **iOS host code:** `PASS` — modules 5–6 written; parity audit done.
- **Builds:** `VERIFIED` — macOS simulator and unsigned IPA green on
  `a3ecb1d` (push run `46223457576`) and on the branch (pull request `#283`).
- **Signing/distribution decision:** `PASS` — ADR 021 and the 4.7.2 draft.
- **Device evidence:** `BLOCKED` — no iPhone, no signing, no adapters.
- **Labels:** nothing on a device is `PASS`; the device items are `BLOCKED` and
  every device claim is `UNVERIFIED`.

### 19.5 Next milestone

The phase-order exception in §2.2 applies: M8 is `BLOCKED` on owner input, so
work continues with **M9 — Backend platform** and **M10 — Desktop Developer
IDE**, and M8 is revisited when the owner supplies the Apple account and a
signed build. **M11 starts only after M8 passes.**

M9 scope (section 11): the modular monolith `/api/v1/` — auth, developers,
apps, projects, builds, packages, signing, versions, releases, distribution,
permissions, analytics, crashes, compatibility, audit — with isolated workers,
the Developer Center and the Admin Console. The plan is §20.

## 20. M9 task plan

M9 is the backend platform: the modular monolith at `/api/v1/` on the existing
Next.js server (ADR 007), the isolated build worker and signing service, and the
two operator surfaces. It is built in small modules like the hosts: one module,
its tests, a push, and CI.

### 20.1 Boundaries, reuse and the route map (task 1)

Confirmed against the code on 2026-11-29:

| Area | Decision |
|---|---|
| Runtime | Keep `apps/server` (Next.js App Router, Prisma/PostgreSQL, Redis, S3-compatible storage). No second backend, no second auth integration. |
| Dispatch | `src/services/api.ts` sends `/api/v1/*` to `src/modules/v1/` before the legacy switch. The legacy `/api/miniapps/*` handlers and the `app/api/[...path]` proxy stay untouched until M11, so existing clients keep working. |
| Module layout | One folder per domain under `src/modules/v1/`, each exporting a `route(ctx)`. Modules never import each other directly; shared helpers live in `src/modules/v1/shared/` (ids, pagination, envelopes, errors). |
| Reuse | `db`, `redis`/`rateLimit`, `authenticate`, `ApiError`/`requireCondition`, `AuditLog`, `Outbox`, `miniapp-storage` (S3 adapter), `zip`, `push` and `security/permissions`. Nothing is forked. |
| Contracts | `packages/miniapp-contracts` is the only source for the manifest schema, the permission catalog, compatibility entries and error codes. The server never re-declares them. |
| Review | No manual review. A version publishes when every automated check passes; `suspended` and `revoked` are operator controls. `MiniAppReview` is legacy and read-only from M9; it is dropped in M11. |
| Build worker | Separate process (`apps/server/src/worker/`), own entry point, resource limits, timeout, cancellation, retries, logs, no signing key and no developer network. |
| Signing | Separate process (`apps/server/src/signing/`) behind an internal authenticated channel; the API process never holds a private key. |
| Storage | Private source prefix and artifact prefix in the same S3 adapter; artifact keys immutable, source keys per project revision. |
| Tests | `pnpm test:v1` runs `tests/v1-*.test.ts` (unit, injected ports, no database) and `pnpm test` includes them; `pnpm typecheck` covers the server. Integration tests under `tests/integration/v1/` run only when `DATABASE_URL`, S3 and Redis are supplied, otherwise they are `BLOCKED`. |
| Labels | CI green is `VERIFIED` for the build and tests; database, storage, worker fleet, signing service and deployment stay `BLOCKED` (production access). |

One register conflict is resolved here: `docs/qapp-removal.md` rows 30, 33, 36
and 37 previously targeted M9 for dropping `MiniAppReview`,
`MiniAppPermissionRequest` and the reviewer preview. Dropping them in M9 would
break the legacy `/api/miniapps/*` review route that ADR 007 keeps until M11, so
the new path stops writing them in M9 and the drop moves to M11 with the legacy
surface. The register now records that split.

The request contract (envelope, access levels, body limits, rate limit, CORS,
error mapping, audit rule) is ADR 022, written with task 2. A domain module
consumes it; it never invents a second error shape.

Route map (the surface M9 must implement):

| Module | Routes |
|---|---|
| auth | `POST /api/v1/auth/developer/session`, `DELETE /api/v1/auth/developer/session`, `GET /api/v1/auth/developer/me` |
| developers | `GET/PATCH /api/v1/developers/me`, `GET/POST/DELETE /api/v1/developers/me/members`, `GET/POST/DELETE /api/v1/developers/me/api-keys` |
| apps | `GET/POST /api/v1/apps`, `GET/PATCH /api/v1/apps/:appId`, `POST /api/v1/apps/:appId/transfer` |
| projects | `GET/POST /api/v1/apps/:appId/projects`, `GET/PATCH/DELETE /api/v1/projects/:id`, `PUT /api/v1/projects/:id/source` |
| builds | `GET/POST /api/v1/apps/:appId/builds`, `GET /api/v1/builds/:id`, `POST /api/v1/builds/:id/cancel`, `GET /api/v1/builds/:id/logs` |
| packages | `GET /api/v1/builds/:id/package`, `GET /api/v1/packages/:id` |
| signing | internal only: `POST /internal/sign`, `POST /internal/keys/:id/rotate`, `POST /internal/keys/:id/revoke` |
| versions | `GET /api/v1/apps/:appId/versions`, `GET/PATCH /api/v1/versions/:id` |
| releases | `GET/POST /api/v1/apps/:appId/releases`, `POST /api/v1/releases/:id/rollback` |
| distribution | `GET /api/v1/store/apps`, `GET /api/v1/store/apps/:appId`, `GET /api/v1/store/apps/:appId/download` |
| permissions | `GET /api/v1/permissions/catalog`, `GET/POST /api/v1/apps/:appId/permissions` |
| compatibility | `GET /api/v1/compatibility`, `GET /api/v1/compatibility/:runtimeVersion` |
| analytics | `POST /api/v1/analytics/events`, `GET /api/v1/apps/:appId/analytics` |
| crashes | `POST /api/v1/crashes`, `GET /api/v1/apps/:appId/crashes`, `GET /api/v1/crashes/:id` |
| audit | `GET /api/v1/audit`, `GET /api/v1/audit/:id` (operator only) |
| admin | `POST /api/v1/admin/apps/:appId/suspend`, `POST /api/v1/admin/apps/:appId/revoke`, `POST /api/v1/admin/keys/:id/revoke` |

Public routes (`store`, `compatibility`, analytics and crash ingestion)
authenticate the Mini App by its package identity and the user by the QChat
session, never by a developer session. Every developer route requires a
developer session plus a membership check on the app; every operator route
requires the existing `security/permissions` section check.

One route-map conflict is recorded here: the task table (row 10) says
"operator revoke", but the route map has no per-permission revoke route. ADR 032
resolves it without adding an unmapped route: an operator revokes the app
(task 14) or a developer revokes a version (task 8), and a user's runtime grant
is revoked on the device and enforced by the host (ADR 015). The legacy
`MiniAppPermissionRequest` approval queue is never written and is dropped in
M11.

### 20.2 M9 tasks

| # | Task | Done when | State |
|---|---|---|---|
| 1 | Task plan and ADR 007 confirmation | Boundaries, route map, reuse list, worker/signing split, no-review rule and label rules are recorded; ADR 007 carries the implementation map | Done (this section) |
| 2 | `/api/v1` foundation | Router, JSON envelope, validation errors, auth/rate-limit/audit seams, 404/405, CORS; unit tests; legacy `/api/miniapps/*` still works | Done: `src/modules/v1/` + ADR 022; 24 tests, typecheck clean; CI owns the build |
| 3 | Auth and developers | Developer session, scoped API keys with rotation, members and invitations; authorization tests per role | Done: session, account, profile, team, invitations and keys + ADR 023; 26 tests, typecheck clean |
| 4 | Apps and projects | App CRUD, status machine, ownership transfer, project CRUD, private source upload; manifest validated by the contracts package | Done: apps (11 tests, ADR 024) and projects (14 tests, ADR 025, 5 router tests); full manifest contract validated by the compiler in task 5 |
| 5 | Builds and the worker | Job model, queue, isolated worker process, timeout/cancel/retry, logs, artifact handoff; the worker never runs in the API process | Done: job model, routes, Redis queue and ADR 026 (11 tests); worker process and ADR 027 (14 tests); the compile runs in a killable child process, artifacts are content addressed, and the sweeper recovers lost rows |
| 6 | Packages | `.qxpkg` assembly from build output, immutability, SHA-256, storage, signed download | Done: `MiniAppPackage` is written in the build's success transaction (immutable, unique per build and per app version), holds the digest, size, key id and signed manifest, and is read through two routes that return a short-lived signed download; ADR 028 (6 tests) |
| 7 | Signing service | Separate process, key registry, rotation and revocation, internal auth; the API process holds no key | Done: `apps/server/signer/` owns the keys (ACTIVE/RETIRED/REVOKED, atomic file persistence), rotation and one-way revocation over an internal bearer-token channel; the compiler gained prepare/finalize so the worker signs through the service and holds no key; ADR 029 (13 tests + a real signer in the worker tests) |
| 8 | Versions and releases | Version states, automatic publication, channels, rollout, rollback; no review record is written | Done: a build publishes its version in the same transaction as the package; channels `stable`/`beta`/`canary` hold one release each with an optional percentage rollout and a deterministic `sha256(appId:channel:userId) mod 100` cohort; publish and rollback are guarded and append-only events; ADR 030 (25 tests) |
| 9 | Distribution | Store listing, detail and download; compatibility fields, exact URL and permission disclosure | Done: `GET /store/apps`, `GET /store/apps/:appId` and `GET /store/apps/:appId/download`; only `PUBLISHED` apps with a `stable` release, manifest-derived compatibility and permissions, a cohort resolved by the shared rollout rule and a 120-second signed URL with digest, size and key id; ADR 031 (7 tests) |
| 10 | Permissions and compatibility | Catalog and per-app declarations from the contracts, operator revoke, matrix endpoint | Done: the contracts catalog (public); declared vs stable-release permissions with a pending diff; a non-VIEWER write with `UNKNOWN_PERMISSION`/`NOTHING_TO_UPDATE`/`APP_REVOKED`; a runtime-version matrix and an exact-version check that does not duplicate the measured feature matrix; the "operator revoke" conflict resolved in ADR 032; 17 tests |
| 11 | Analytics and crashes | Ingest with size/rate limits, aggregation, retention, per-app authorization | Done: six-event telemetry contract; ingest is a QChat session plus a `(appId, version, sha256)` package identity check; developer-scoped aggregate analytics and fingerprint-grouped crashes; a cron prune job for 90/180-day retention; ADR 033 (16 tests + 2 contract tests) |
| 12 | Audit | Append-only records for every mutation and operator action, query and export, tamper checks | Done: `MiniAppAuditEvent` with actor, role, action, target, request id, route and a SHA-256 chain; operator-only `GET /audit` (filters, cursor, `verify=1`, CSV export on the same route) and `GET /audit/:id`; append-only by API, trigger and chain; ADR 034 (14 tests) |
| 13 | Developer Center | Next.js pages on `/api/v1`: sign-in, apps, projects, builds and logs, versions and releases, permissions, analytics | Done: `/developer` on `/api/developer/v1/*` (cookie→access-token proxy, CSRF header, public origin for signed downloads); apps, projects/source upload, builds/logs/package, versions, releases/rollback, permissions, analytics and crashes; legacy dashboard at `/developer/legacy`; ADR 035 |
| 14 | Admin Console | Operator pages: suspend/revoke, key revocation, audit search, crash triage | Done: `/admin` on `/api/admin/v1/*` with a manager-gated `qchat_admin` session and the shared cookie→access-token proxy; four operator reads (apps, keys, crashes, crash detail) added to the route map; suspend only from `PUBLISHED`, revoke final, reasons stored on the row, key revocation with a reason; audit search stays on `GET /audit`; legacy dashboard at `/admin/legacy`; ADR 036 (14 tests) |
| 15 | M9 report and exit check | Per-item `PASS`/`BLOCKED`; authorization and audit proven by tests; no manual review anywhere | Done: §20.18; 220 v1 tests (252 total), typecheck and build green; authorization, audit and the no-review rule proven; deployment/device items `BLOCKED` |

M9 does not depend on M8 device evidence. It does carry the server half of
`wx.login` (task 3): a Mini App exchanges its signed package identity and the
user's QChat session for a short-lived per-app code, never a password or a
third-party token. The device adapter that calls it remains M8 work and stays
`BLOCKED`.

### 20.3 Task 2 report — `/api/v1` foundation

Written 2026-11-29:

- `apps/server/src/modules/v1/router.ts` — matching, body parsing,
  authentication, per-route rate limit, CORS, envelope, error mapping and the
  audit seam. The dependencies (`authenticate`, `rateLimit`, `isManager`,
  `audit`) are injected, so the rules run without PostgreSQL, Redis or a key.
- `apps/server/src/modules/v1/shared/types.ts` — `V1Route`, `V1Context`,
  `V1Auth`, `V1Deps`.
- `apps/server/src/modules/v1/routes.ts` — the only two real routes: the
  service descriptor at `GET /api/v1` and the versioned health probe at
  `GET /api/v1/health`. No domain route is registered before its handler
  exists.
- `apps/server/src/modules/v1/index.ts` — production wiring: the existing
  `authenticate`, `rateLimit`, `isManager` and `db.auditLog.create`.
- `apps/server/src/services/api.ts` — `/api/v1/*` returns `handleV1(request)`
  before the legacy switch; `/api/miniapps/*` is unchanged.
- `docs/adr/022-api-v1-contract.md` — the contract.
- `tests/v1-router.test.ts` — 24 tests; `pnpm test:v1` runs them and
  `pnpm test` includes them.
- `package.json` — the `test:v1` script.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 24/24; `pnpm test` is
56/56 (the existing 32 plus the new 24). These are local Node results; CI is the
build authority and runs both commands on the push that adds this section.

What it does not prove: the health route against a live PostgreSQL and Redis
(`BLOCKED`, no production or local service contract), any domain behaviour, and
the deployed Next.js process. The audit seam is a post-write best effort until
task 12 moves it into the mutation's transaction; a failed write is a loud
`AUDIT_FAILED`, never a silent success.

Labels: code and tests `VERIFIED` when CI is green; database, Redis and
deployment `BLOCKED`.

### 20.4 Task 3 report — auth and developers

Written 2026-11-29:

- `apps/server/src/modules/v1/auth.ts` — `POST/DELETE/GET
  /auth/developer/*`. Login reuses `authRoute("login")`; the returned pair is
  the existing QChat session pair. The routes take a `DeveloperAuth` port.
- `apps/server/src/modules/v1/auth-store.ts` — the Prisma `DeveloperAuth`:
  login through `authRoute`, user summary lookup, session revocation.
- `apps/server/src/modules/v1/developers/store.ts` — `DeveloperStore`,
  profile/member/invitation/key views, `canManageTeam`, `canWriteApps`.
- `apps/server/src/modules/v1/developers/prisma-store.ts` — lazy account and
  OWNER membership creation in one transaction with the `P2002` re-read,
  profile update, team read, invite, accept, remove, key list/create/rotate/
  revoke. Every write repeats the manager check before touching a row.
- `apps/server/src/modules/v1/developers/profile.ts` — `GET/PATCH
  /developers/me` with strict Zod validation (email, URL, two-letter country).
- `apps/server/src/modules/v1/developers/team.ts` — members, invitations and
  API-key routes; the invitation token is hashed with `digest()` at the route
  boundary, so the store only ever sees the hash.
- `apps/server/src/modules/v1/developers/keys.ts` — `qck_` prefix plus secret,
  SHA-256 hashing, the scope list and the 7-day invitation TTL.
- `apps/server/src/modules/v1/routes.ts` — the new route groups are composed
  after the descriptor and health routes; no stub is registered.
- `apps/server/prisma/schema.prisma` + migration
  `202611290001_developer_accounts` — `Developer` (unique `userId`),
  `DeveloperMember` (unique developer+user), `DeveloperInvitation` (unique
  token hash) and `DeveloperApiKey` (unique prefix), with cascade from the
  developer and the user.
- `docs/adr/023-developer-identity-and-keys.md` — identity, role, invitation
  and key rules, the legacy-key split and the open consumer work.
- `tests/v1-developers.test.ts` — 26 tests with an in-memory store and a fake
  `DeveloperAuth`: login success/failure/validation, session read and revoke,
  lazy account creation, profile update/validation, team read, viewer/admin/
  owner invite rules, email mismatch, single-use accept, owner and self
  removal, manager removal, developer-role refusal, key creation/listing/
  rotation/revocation, scope validation and the capability matrix.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 50/50 (24 router plus
26 developer); `pnpm test` is 82/82. These are local Node results. The Server
workflow ran on the push that adds this section and is green: PR run **#159**,
success in 2m 37s for `cb71352` (2026-11-29). CI remains the build authority.

What it does not prove: the Prisma store against a live PostgreSQL (the
migration and the queries are written but `BLOCKED` on production access), key
verification (no request is authenticated by a key until task 5), invitation
email delivery (the token is returned to the inviter; `nodemailer` is wired in
task 13) and the deployed Developer Center. The in-memory store mirrors the
Prisma rules, but it is not a substitute for the database run.

Register conflict recorded: `docs/qapp-removal.md` row 29 says the legacy
"API keys" adapt in M9, while row 35 keeps `MiniAppApiKey` under ADAPT and row
40 removes the legacy routes in M11. The split is explicit — `DeveloperApiKey`
is account-scoped and new, `MiniAppApiKey` stays the per-app key of the legacy
surface, and task 4 decides whether an app restriction is a scope or a join
before the legacy table drops in M11. ADR 023 §6 records it.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, Redis, email
delivery and deployment `BLOCKED`.

### 20.5 Task 4a report — apps

Written 2026-11-29:

- `apps/server/src/modules/v1/shared/roles.ts` — the role names and the
  `canManageTeam`/`canWriteApps`/`canTransferApps` capabilities moved out of the
  developer module, so the app routes apply the same rule without importing
  another domain module. `developers/store.ts` re-exports them.
- `apps/server/src/modules/v1/apps/store.ts` — `AppStore`, `AppView`, the four
  statuses and the single `canTransitionAppStatus` table.
- `apps/server/src/modules/v1/apps/prisma-store.ts` — adapts `MiniApp`:
  per-developer list and scoped reads (404, never 403, for another account),
  writer and owner checks before every write, and a transfer that resolves the
  target user, refuses self-transfer and a revoked app, and uses a scoped
  `updateMany` count so two transfers cannot both win.
- `apps/server/src/modules/v1/apps/routes.ts` — `GET/POST /apps`,
  `GET/PATCH /apps/:appId`, `POST /apps/:appId/transfer`; strict Zod schemas
  (immutable `appId`, no `status`, empty patch is `NOTHING_TO_UPDATE`), app id
  and permission validation from the contracts package.
- `apps/server/src/modules/v1/routes.ts` — composition: the app store receives a
  resolver built from `prismaDeveloperStore.ensure`, so the app module never
  imports the developer module and the account is still created lazily.
- `packages/miniapp-contracts/src/validate.ts` — `APP_ID_PATTERN` and `isAppId`
  moved into the dependency-free module; `manifest.ts` uses the same function.
- `packages/miniapp-contracts/test/manifest.test.ts` — one new test for the
  shared app id rule.
- `docs/adr/024-app-identity-and-lifecycle.md` — identity, visibility, status
  machine, transfer guards and the snapshot rule.
- `tests/v1-apps.test.ts` — 11 tests: create and audit, invalid id, unknown
  permission, duplicate id, per-developer scoping, viewer read-only, developer
  edit, empty/immutable/status patch rejection, owner transfer with old-owner
  loss, admin and self refusal, revoked refusal, session requirement and every
  status transition.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 61/61 (50 plus 11);
`pnpm test` is 93/93; the contracts package typecheck is clean and its tests are
62/62; `pnpm build` (Next 16, Turbopack) succeeds, which is also what the Docker
image runs.

Build note: importing the contracts `index.ts` directly fails under Turbopack
because its re-exports use ESM `.js` specifiers and the module is reported as
having no exports. The app route therefore imports only `validate.ts` and
`permissions.ts`, which have no imports of their own, and the build passes. A
future server use of the manifest parser needs a compiled package entry or a
`transpilePackages` setup; a deeper relative import is not a fix.

What it does not prove: the Prisma store against a live PostgreSQL (`BLOCKED`),
transfer with real user emails and a concurrent second transfer, project
ownership (task 4b), and the Developer Center UI (task 13). The status machine
is tested as a function; its publication and operator callers arrive in tasks 8
and 14.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, concurrent
transfer and deployment `BLOCKED`.

### 20.6 Task 4b report — projects and private source

Written 2026-11-29:

- `apps/server/prisma/schema.prisma` + migration
  `202611290002_mini_app_projects` — `MiniAppProject` with a cascading
  `miniAppId`, `@@unique([miniAppId, slug])`, and the current source metadata
  (`storageKey`, `sourceSha256`, `sourceBytes`, `sourceRevision`). `MiniApp`
  gains `projects`.
- `apps/server/src/modules/v1/projects/store.ts` — `ProjectStore`,
  `ProjectView`, the slug rule, the writer check and `sourceStorageKey`, the one
  place that knows the source key shape.
- `apps/server/src/modules/v1/projects/prisma-store.ts` — scoped reads through
  `MiniApp.developerId` (another account is a 404), create/update/delete, and
  the upload flow: write the new immutable object, move the row with an
  `updateMany` on the old `sourceRevision`, delete the loser or the previous
  object best-effort. The object port is injected (`put`/`remove`).
- `apps/server/src/modules/v1/projects/routes.ts` — `GET/POST
  /apps/:appId/projects`, `GET/PATCH/DELETE /projects/:id`, `PUT
  /projects/:id/source`; strict Zod schemas, uuid ids, immutable slug, empty
  patch is `NOTHING_TO_UPDATE`, and `inspectSource` failures become 400 with
  their own code.
- `apps/server/src/modules/v1/router.ts` + `shared/types.ts` — a route may
  declare a `binary` body (`mediaType`, `maxBytes`); `PUT .../source` accepts
  one `application/zip` up to 8 MB, other routes keep the 128 KB JSON parser.
  415/413/400 (`BODY_REQUIRED`) are decided before the handler runs.
- `apps/server/src/services/miniapp-source.ts` — structural source validation:
  safe ZIP with source extensions, exactly one `app.json` at the root or in one
  top-level folder, every file under that folder, safe unique `pages`, and safe
  `subPackages` roots/routes. Shared path rules come from the contracts
  dependency-free `validate.ts`.
- `apps/server/src/services/zip.ts` — `readZip` takes an optional extension
  allow-list; the build reader keeps its own default unchanged.
- `apps/server/src/services/miniapp-storage.ts` — key validation moved ahead of
  the S3/fs branch, a separate `SOURCE_KEY` shape, and `putSource`/`readSource`/
  `deleteSource` sharing the adapter with builds.
- `apps/server/src/modules/v1/routes.ts` — composition: the project store gets
  the same developer resolver plus `userId` (for `createdBy`) and the storage
  functions.
- `docs/adr/025-projects-and-private-source.md` — project identity, visibility,
  the immutable revisioned object, the validation boundary and delete rules.
- `tests/v1-projects.test.ts` — 14 tests (CRUD, scoping, roles, source upload
  and rejection, `inspectSource`, storage round-trip and key separation).
- `tests/v1-router.test.ts` — 5 binary-body tests.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 80/80 (61 plus 19);
`pnpm test` is 112/112; `pnpm build` (Next 16, Turbopack) succeeds, which is
what the Docker image runs; `pnpm db:generate` accepts the schema. Server PR run
`#162` is green on `9cb1ac6` (2m 8s), so the build label is `VERIFIED` for
"builds" only.

What it does not prove: the Prisma store and the migration against a live
PostgreSQL (`BLOCKED`), a concurrent pair of uploads against a real database,
the S3 branch of the adapter (`BLOCKED` on bucket access), and the Developer
Center upload UI (task 13). The full manifest contract is not checked at upload;
the compiler does that in task 5, where the contracts package is importable
outside the Next build.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, S3 and the
device-side build run `BLOCKED`.

### 20.7 Task 5a report — build jobs

Written 2026-11-29:

- `apps/server/prisma/schema.prisma` + migration `202611290003_mini_app_builds`
  — `MiniAppBuild` (project, pinned `sourceRevision`, version unique per app,
  status, attempts, cancel request, timestamps, error/diagnostics/log, artifact
  metadata). `MiniApp` and `MiniAppProject` gain `builds`.
- `apps/server/src/modules/v1/builds/store.ts` — `BuildStore`, `BuildView`,
  `BuildDetailView`, the status table, `MAX_BUILD_ATTEMPTS` and
  `canRetryBuild`.
- `apps/server/src/modules/v1/builds/prisma-store.ts` — create (source and
  revoked-app guards, `VERSION_EXISTS` on the unique version), list/get scoped
  through `project.miniApp.developerId`, cancel (queued vs running vs
  finished), retry with the attempt cap, and `queueFailed`.
- `apps/server/src/modules/v1/builds/queue.ts` — the `BuildQueue` port and the
  Redis adapter (LPUSH/BRPOP/RPUSH, one key, ids only).
- `apps/server/src/modules/v1/builds/routes.ts` — `GET/POST
  /projects/:id/builds`, `GET /builds/:id`, `POST /builds/:id/cancel`,
  `POST /builds/:id/retry`; semver version, uuid ids, 20 builds/min, and a
  queue failure that returns 503 after recording `QUEUE_UNAVAILABLE`.
- `apps/server/src/modules/v1/projects/prisma-store.ts` — deleting a project
  with builds is `PROJECT_HAS_BUILDS` (409).
- `apps/server/src/modules/v1/routes.ts` — composition: one account resolver
  shared by projects and builds, `prismaBuildStore()` and
  `redisBuildQueue(redis)`.
- `docs/adr/026-builds-are-queued-jobs.md` — the row/queue split, status
  machine, cancel semantics, queue-failure rule and scope.
- `tests/v1-builds.test.ts` — 11 tests (create/pin/audit, semver/source/revoked
  refusals, one build per version, scoping, viewer read-only, cancel in three
  states, retry and exhausted attempts, queue failure, uuid and session, status
  and retry tables).
- `tests/v1-projects.test.ts` — one new test for `PROJECT_HAS_BUILDS`.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 92/92 (80 plus 12);
`pnpm test` is 124/124; `pnpm build` (Next 16, Turbopack) succeeds;
`pnpm db:generate` accepts the schema.

What it does not prove: the Prisma store and the migration against PostgreSQL
(`BLOCKED`), the Redis adapter against a real Redis (`BLOCKED`), and any compile
— the worker does not exist yet. The API tests use in-memory stores and an
in-memory queue.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, Redis and the
worker run `BLOCKED`.

### 20.8 Task 5b report — the isolated build worker

Written 2026-11-29:

- `apps/server/worker/compile.ts` — `compileSource` (extract, write a temp tree,
  `createAppPackageFromDirectory`, SHA-256), `signingKeyFromEnv`
  (`MINIAPP_BUILD_KEY_ID`, `MINIAPP_BUILD_PRIVATE_KEY`, literal `\n` accepted)
  and `artifactKey`.
- `apps/server/worker/compile-child.ts` — the child entry: one archive in, one
  `{ok, bytes, sha256, diagnostics}` out over IPC.
- `apps/server/worker/compile-runner.ts` — the `CompileRunner` port, the fork
  adapter, and `loaderExecArgv`, which copies only the tsx loader flags to the
  child.
- `apps/server/worker/store.ts` — `WorkerBuildStore`: guarded claim (QUEUED →
  RUNNING, attempts + 1), load with app/source, `cancelRequested`, guarded
  succeed/fail/cancel, `staleQueued` (touch + return ids) and `staleRunning`
  (`WORKER_LOST`).
- `apps/server/worker/run-build.ts` — claim, guards (`APP_REVOKED`,
  `SOURCE_REQUIRED`, `SIGNING_KEY_MISSING`), source read, compile under a
  timeout and a cancel poll, artifact store, result; capped log.
- `apps/server/worker/build-worker.ts` — the process: env, Redis queue, one
  build at a time, 60 s sweeper, SIGINT/SIGTERM, queue retry, fatal handling.
- `apps/server/src/services/miniapp-source.ts` — `readSourceArchive` shared by
  `inspectSource` and the new `extractSource` (strips the shared top-level
  folder).
- `apps/server/src/services/miniapp-storage.ts` — the artifact key validator and
  `putArtifact`/`readArtifact`/`deleteArtifact`.
- `apps/server/package.json` — `"worker": "tsx worker/build-worker.ts"`;
  `apps/server/tsconfig.json` excludes `worker`; the root workspace depends on
  `@qchat/miniapp-compiler`.
- `docs/adr/027-isolated-build-worker.md` — the process split, the killable
  child, timeout/cancel semantics, artifact addressing, failure codes, sweeper.
- `tests/v1-build-worker.test.ts` — 14 tests (see ADR 027).

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 106/106; `pnpm test` is
138/138; `pnpm build` (Next 16, Turbopack) succeeds and does not include the
worker. A manual start with no database and a dead Redis logs the startup line,
the missing-key line, a failed sweep and queue errors, and keeps running instead
of crashing. CI: Server PR run #165 (`46235819471`) is green in 2m39s for
`3020193`.

What it does not prove: the Prisma worker store and the migration against
PostgreSQL (`BLOCKED`), the queue and the sweeper against a real Redis
(`BLOCKED`), artifact storage against S3 (`BLOCKED`), and a real deployment of
the worker process (`BLOCKED`). The tests use an in-memory store, an injected
storage adapter and a real child process.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, Redis, S3 and the
deployed worker `BLOCKED`.

### 20.9 Task 6 report — immutable packages

Written 2026-11-29:

- `apps/server/prisma/schema.prisma` — `MiniAppPackage`: `miniAppId`, unique
  `buildId`, `version`, `storageKey`, `sha256`, `bytes`, `keyId`, `manifest`,
  `createdAt`; unique `(miniAppId, version)` and an index for listing. Both
  relations cascade; `MiniApp.packages` and `MiniAppBuild.package` are the
  inverse sides.
- `apps/server/prisma/migrations/202611290004_mini_app_packages/migration.sql` —
  the table, two unique indexes, one index and two foreign keys. No backfill:
  no package existed before.
- `apps/server/worker/compile.ts`, `compile-child.ts`, `compile-runner.ts` — the
  compile result now carries `manifest` across the process boundary.
- `apps/server/worker/store.ts` — `WorkerJob.miniAppId`; `BuildSuccess` carries
  `miniAppId`, `version`, `keyId` and `manifest`; `succeed` is one
  `db.$transaction` that guards the `RUNNING → SUCCEEDED` update and creates the
  package if the build has none.
- `apps/server/worker/run-build.ts` — passes the app id, version, key id and
  manifest into the success result.
- `apps/server/src/modules/v1/packages/{store,prisma-store,routes}.ts` — the
  read-only store (scoped by `developerId`), `GET builds/:id/package` and
  `GET packages/:id`, `PACKAGE_NOT_FOUND` for a build with no package, and the
  injected location resolver.
- `apps/server/src/services/miniapp-storage.ts` — `signedLocation` shared by
  `buildLocation` and the new `artifactLocation`.
- `apps/server/app/api/[...path]/route.ts` — the signed blob route reads
  `artifacts/` keys with `readArtifact` and names the download `miniapp.qxpkg`.
- `apps/server/src/modules/v1/routes.ts` — composes the package routes.
- `docs/adr/028-immutable-packages.md` — the row, the transaction invariant,
  content addressing, the read-only surface, the signed download.
- `tests/v1-packages.test.ts` — 6 tests; `tests/v1-build-worker.test.ts` extended
  for the manifest and app id.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 112/112; `pnpm test` is
144/144; `pnpm build` (Next 16, Turbopack) succeeds. CI: Server PR run #166
(`c8e20bb`) is green in 2m8s.

What it does not prove: the migration and the transaction against PostgreSQL
(`BLOCKED`), the signed download against S3 (`BLOCKED`), and a real worker
deployment (`BLOCKED`). The tests use an in-memory store and an injected
location resolver.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, S3 and the
deployed worker `BLOCKED`.

### 20.10 Task 7 report — the signing service

Written 2026-11-29:

- `apps/server/signer/registry.ts` — the key registry: `ACTIVE`/`RETIRED`/
  `REVOKED`, strict load validation (unique ids, one active key, Ed25519 only,
  consistent timestamps), `sign` (active key or an explicit active id, 1 MB
  payload cap), `rotate` (retire the previous active key, persist, idempotent),
  `revoke` (one-way, idempotent), copy-on-write commit so a failed persist
  leaves the old state, and constant-time bearer comparison.
- `apps/server/signer/server.ts` — the internal HTTP surface: `POST
  /internal/sign`, `POST /internal/keys/:id/rotate`, `POST
  /internal/keys/:id/revoke`, `GET /internal/keys`, public `GET /health`; JSON
  errors, 2 MB body cap, media-type and base64 validation.
- `apps/server/signer/main.ts` — the process: required token (≥16 chars) and key
  file, atomic 0600 persistence, default bind `127.0.0.1:4310`, startup line
  naming the active key, SIGINT/SIGTERM, exit 1 on an unusable registry.
- `apps/server/signer/keygen.ts` — `signer:keygen <id>` writes one `RETIRED`
  Ed25519 record and prints the SPKI public key for a host trust store.
- `apps/server/src/services/miniapp-signer.ts` — the worker client: `signerFromEnv`
  (both variables or neither), `httpSigner` with a 5 s deadline, code-preserving
  `SignerError`, 64-byte signature check.
- `packages/miniapp-compiler/src/package.ts` — `preparePackage` (validate, sort,
  build the unsigned manifest and canonical bytes) and `finalizePackage`
  (64-byte check, signature, manifest re-validation, ZIP); `createPackage` is the
  unchanged local-key wrapper.
- `packages/miniapp-compiler/src/build.ts` — `prepareAppPackage` and
  `prepareAppPackageFromDirectory` return the prepared package for an external
  signer.
- `apps/server/worker/compile.ts`, `compile-child.ts`, `compile-runner.ts`,
  `run-build.ts`, `build-worker.ts` — the compile prepares, signs through the
  service and finalizes; the worker holds `MINIAPP_SIGNER_URL` and
  `MINIAPP_SIGNER_TOKEN`, not a key; `SIGNING_KEY_MISSING` became
  `SIGNING_UNAVAILABLE` plus the signer's codes.
- `apps/server/package.json` — `signer` and `signer:keygen`; `tsconfig.json`
  excludes `signer` from the Next build.
- `docs/adr/029-signing-service.md` — the registry, rotation/revocation rules,
  the internal channel and the compiler split; ADR 027 updated.
- `docs/DEPLOYMENT.md` — worker and signer environment, key file handling and
  rotation, artifact location.
- `tests/v1-signer.test.ts` — 13 tests; `tests/v1-build-worker.test.ts` now runs
  a real signer on an ephemeral port (15 tests).

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 125/125; `pnpm test` is
158/158; `pnpm build` (Next 16, Turbopack) succeeds and does not include the
worker or the signer. A manual process check (`signer:keygen` twice, a real
`signer/main.ts`, real HTTP) signed a manifest that verifies, refused an
anonymous `/internal/keys` with 401, rotated `prod-2` in, revoked `prod-1`, wrote
`prod-1=REVOKED, prod-2=ACTIVE` to the key file and reported `prod-2` after a
restart.

What it does not prove: a deployed signer or worker (`BLOCKED` on production
access), key storage on the target host (`BLOCKED`), and a host trust store
dropping a revoked key (device work, `BLOCKED`). The tests use an ephemeral
loopback server and in-memory persistence plus a real file in the manual check.

CI: Server PR run #168 (`041843d`) is green in 2m18s.

Labels: code and tests `VERIFIED` when CI is green; deployment and the device
trust store `BLOCKED`.

### 20.11 Task 8 report — versions and releases

Written 2026-11-29:

- `apps/server/prisma/schema.prisma` — `MiniAppVersionState` (the mutable
  publication state of an immutable package, unique `packageId` and
  `(miniAppId, version)`, `PUBLISHED`/`REVOKED`, notes, revocation reason),
  `MiniAppChannelRelease` (one current release per app and channel, optional
  previous version, `rolloutPercent` 1–100, guarded by `updatedAt`) and
  `MiniAppReleaseEvent` (append-only `PUBLISH`/`ROLLOUT`/`ROLLBACK`). The legacy
  `MiniAppVersion`, `MiniAppRelease` and `MiniAppReview` models are untouched.
- `apps/server/prisma/migrations/202611290005_mini_app_versions/migration.sql` —
  the three tables, unique and lookup indexes and foreign keys.
- `apps/server/worker/store.ts` — `succeed` writes the `MiniAppVersionState` in
  the same transaction as the package, so a build publishes automatically and a
  package can never exist without its state.
- `apps/server/src/modules/v1/versions/` — store, Prisma store and routes for
  `GET /apps/:appId/versions`, `GET /versions/:id` and `PATCH /versions/:id`
  (notes, or one-way `REVOKED` with a reason; `VERSION_IN_RELEASE` while a
  release serves it).
- `apps/server/src/modules/v1/releases/` — store, Prisma store and routes for
  `GET/POST /apps/:appId/releases` and `POST /releases/:id/rollback`;
  `planPublish` is the pure publish decision, and a first release moves a
  `DRAFT` app to `PUBLISHED` (guarded; a concurrent change is
  `APP_STATUS_CONFLICT`). The deterministic `sha256(appId:channel:userId) mod
  100` resolver lives in `apps/server/src/modules/v1/shared/rollout.ts`, because
  task 9 reads the same pure rule.
- `apps/server/src/modules/v1/routes.ts` — both modules composed; no route is
  registered before its handler is real.
- `docs/adr/030-versions-and-releases.md` — automatic publication (version and
  app), the one-way revocation rule, channels, rollout, optimistic concurrency,
  rollback and the legacy split.
- `tests/v1-versions.test.ts` — 9 tests; `tests/v1-releases.test.ts` — 17 tests,
  including `planPublish`, app publication and the bucket boundaries.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 152/152; `pnpm test` is
184/184; `pnpm build` (Next 16, Turbopack) succeeds.

What it does not prove: the Prisma stores and the migration against PostgreSQL
(`BLOCKED` on production access), and a host resolving a release on a device
(`BLOCKED`). The route tests use in-memory stores; the pure rules (`planPublish`,
`resolveReleaseCohort`) are tested directly.

CI: Server PR run #170 (`72fbbb2`) is green in 3m7s; the Flutter app (#299) and
Mini App Studio (#111) runs for the same push are green too. The follow-up fix
(`215e4c0`) is green on Server #172 in 2m53s.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, deployment and
device resolution `BLOCKED`.

### 20.12 Task 9 report — distribution

Written 2026-11-29:

- `apps/server/src/modules/v1/distribution/store.ts` — the read-only store
  contract: listing, detail, download, the exact download path and the
  `APP_NOT_FOUND` rule.
- `apps/server/src/modules/v1/distribution/prisma-store.ts` — listing of
  `PUBLISHED` apps with a `stable` release (50, newest first), detail and
  download resolved through the shared rollout; the manifest's
  `minRuntimeVersion`, `entry`, `pages` and `permissions` are re-read with the
  contracts package's dependency-free validators; a bad field is
  `PACKAGE_MANIFEST_INVALID`, not a skipped app.
- `apps/server/src/modules/v1/distribution/routes.ts` — the three `user` routes;
  the store never accepts a developer session as a substitute and has no write
  route.
- `apps/server/src/modules/v1/routes.ts` — the module composed with
  `artifactLocation` as the signed-URL resolver.
- `docs/adr/031-store-projection.md` — visibility, the manifest disclosure, the
  signed download, the stable-only channel and the error codes.
- `tests/v1-store.test.ts` — 7 tests: listing shape, detail with permissions and
  compatibility, the signed URL and its storage key, both rollout cohorts,
  hidden/unknown apps, a corrupt manifest and session/app-id validation.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 159/159; `pnpm test` is
191/191; `pnpm build` (Next 16, Turbopack) succeeds.

CI: Server #174 (`74aa33f`) is green in 2m11s.

What it does not prove: the Prisma store against PostgreSQL (`BLOCKED` on
production access), a real S3/filesystem download, and a device installing the
resolved package (`BLOCKED`). The listing is not paginated or cached; M11 owns
store discovery and the cache.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, storage and
device installation `BLOCKED`.

### 20.13 Task 10 report — permissions and compatibility

Written 2026-11-29:

- `apps/server/src/modules/v1/permissions/store.ts` — the catalog built from
  `packages/miniapp-contracts/src/permissions.ts`; `releasedPermissions` (the
  stable manifest's list, `PACKAGE_MANIFEST_INVALID` when corrupt),
  `samePermissions`, and `appPermissionsView` with `declared`, `released`,
  `pending` and `affects: "next-build"`.
- `apps/server/src/modules/v1/permissions/prisma-store.ts` — the app is scoped
  to the caller's developer account; reads are open to every member, writes
  need a non-VIEWER and are refused on a `REVOKED` app; a write only touches
  `MiniApp.requestedPermissions`, never a published package.
- `apps/server/src/modules/v1/permissions/routes.ts` — `GET
  /permissions/catalog` (public), `GET/POST /apps/:appId/permissions` (session
  plus membership); unknown ids are `UNKNOWN_PERMISSION`, an unchanged set is
  `NOTHING_TO_UPDATE`, and a write is audited as `app.permissions.update`.
- `apps/server/src/modules/v1/compatibility/{store,routes}.ts` — a
  runtime-version matrix from the contracts (`current`, `minimum`, contract and
  bridge versions, package format, page/bridge limits) and an exact-version
  check returning `current`/`older`/`newer`/`unknown`; both routes are public.
  The measured WeChat feature matrix stays in `docs/compatibility.md`; the
  endpoint points at it instead of duplicating it.
- `apps/server/src/modules/v1/routes.ts` — both modules composed with the
  existing account resolver.
- `docs/adr/032-permissions-and-compatibility.md` — the catalog rule, the
  next-build declaration, the write rules, the "operator revoke" resolution and
  the compatibility endpoint's boundary.
- `tests/v1-permissions.test.ts` (12 tests) and
  `tests/v1-compatibility.test.ts` (5 tests).

Conflict recorded: the task table says "operator revoke", but the route map has
no per-permission revoke route. No unmapped route was added; app/version
revocation and the host's runtime grant state cover the intent (ADR 032). The
legacy `MiniAppPermissionRequest` queue is never written and is dropped in M11.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 176/176; `pnpm test` is
208/208; `pnpm build` (Next 16, Turbopack) succeeds.

CI: Server #175 (`b8ca809`) is green in 2m30s.

What it does not prove: the Prisma permission store against PostgreSQL
(`BLOCKED` on production access) and a device prompting, granting or revoking a
permission (`BLOCKED`). The catalog carries ids and OS mappings, not localized
labels.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL and device
permission behaviour `BLOCKED`.

### 20.14 Task 11 report — analytics and crashes

Written 2026-11-29:

- `packages/miniapp-contracts/src/telemetry.ts` — `TELEMETRY_VERSION`,
  `TELEMETRY_EVENTS` (`open`, `launch_success`, `launch_failure`,
  `download_failure`, `update_failure`, `runtime_error`), `isTelemetryEvent`
  and the caps for version, error code, duration, crash message, stack and
  platform. The host and the server validate against this one list.
- `apps/server/src/modules/v1/shared/package-identity.ts` —
  `checkPackageIdentity`: the app exists, the `(appId, version)` package exists
  and its `sha256` matches; otherwise `APP_NOT_FOUND`, `PACKAGE_NOT_FOUND` or
  `PACKAGE_IDENTITY_MISMATCH`. The digest is the value the store returns with a
  download, so this is an integrity check, not a second authorization system.
- `apps/server/src/modules/v1/analytics/{store,prisma-store,routes}.ts` —
  `POST /analytics/events` (QChat session, 120/min) and
  `GET /apps/:appId/analytics?days=` (1–90, default 30). The summary is
  aggregated in the database: counts per event, opens per version, runtime
  errors per code with `lastSeenAt`, and a `date_trunc('day')` series.
  `pruneAnalytics` deletes rows older than 90 days.
- `apps/server/src/modules/v1/crashes/{store,prisma-store,routes}.ts` —
  `POST /crashes` (QChat session, 60/min), `GET /apps/:appId/crashes?days=`
  (fingerprint groups, newest 50) and `GET /crashes/:id` (UUID, stack).
  `crashFingerprint` hashes the platform, the message and the first `at ` frame
  with `:line:col` removed, so a moved line stays in the same group. The list
  groups with `groupBy` and picks the newest row per fingerprint with
  `distinct`; the detail scopes through `miniApp.developerId`. The reporting
  user id is stored and not returned. `pruneCrashes` deletes rows older than
  180 days.
- `apps/server/src/modules/v1/shared/{query,retention}.ts` — the shared 1–90
  day window and the pure retention cutoff used by the job and its tests.
- `apps/server/telemetry-prune.ts` and
  `pnpm --filter @qchat/server telemetry:prune` — the cron entry point; it
  prints one JSON line with both cutoffs and counts.
- `apps/server/prisma/schema.prisma` and migration
  `202611290006_mini_app_crashes` — `MiniAppCrash` (version, platform, message,
  stack, fingerprint, `userId`, `createdAt`) with indexes on
  `(miniAppId, createdAt)`, `(miniAppId, fingerprint)` and `fingerprint`.
- `apps/server/src/modules/v1/routes.ts` — both modules composed with the
  existing account resolver; ingest uses `access: "user"`.
- `docs/adr/033-analytics-and-crashes.md` — the six-event contract, the
  identity check, aggregation, fingerprint rule, developer scoping, the
  no-audit rule for ingest, retention and the route-map reading.
- `docs/DEPLOYMENT.md` — the daily `telemetry:prune` cron and what it deletes.
- `tests/v1-analytics.test.ts` (8 tests), `tests/v1-crashes.test.ts` (8 tests)
  and `packages/miniapp-contracts/test/telemetry.test.ts` (2 tests).

Conflict recorded: the route map's "public routes" paragraph lists analytics
and crash ingestion, but it also says those routes authenticate the user by the
QChat session. They are implemented as `access: "user"`: "public" there means
"no developer session", and an anonymous ingest would accept unattributed
writes. The reading is written down in ADR 033 rather than left implicit.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 192/192; `pnpm test` is
224/224; the contracts package is 64/64; `pnpm build` (Next 16, Turbopack)
succeeds.

CI: Server #176 (2m08s) and #177 (2m43s) on PR #5 for `cf31e13` are green.

What it does not prove: the Prisma analytics and crash stores against
PostgreSQL and the prune job against a real database (`BLOCKED` on production
access), and a host actually reporting these events on a device (`BLOCKED`).
Aggregation SQL (`date_trunc`, `FILTER`) is PostgreSQL-specific and is not
exercised by the in-memory tests.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, the cron run and
device telemetry `BLOCKED`.

### 20.15 Task 12 report — audit

Written 2026-11-29:

- `apps/server/src/modules/v1/audit/store.ts` — `AuditWrite`, `AuditEntry`,
  `AuditRecord`, the filters, the page/detail/verification shapes,
  `auditHash` (SHA-256 over `prevHash`, actor, role, action, target, request id,
  method, path and time), `auditEntry`, `verifyChain` and `auditCsv` (RFC 4180,
  oldest first). The page is 50 by default and 100 at most; the export is
  capped at 5,000 rows; the tamper check recomputes 1,000.
- `apps/server/src/modules/v1/audit/prisma-store.ts` — `append` runs one
  transaction: `pg_advisory_xact_lock(hashtext('qchat:miniapp:audit'))`, read
  the newest hash, insert the next link. `list` pages by `seq` descending,
  `get` also returns the predecessor, `verify` reverses the newest window and
  recomputes the chain, `export` is ascending.
- `apps/server/src/modules/v1/audit/routes.ts` — `GET /audit` (filters,
  `limit`, `after`, `verify=1`, `format=csv`) and `GET /audit/:id` (UUID,
  `hashValid`, `prevHashValid`); both are `operator` routes and the handler
  requires `canManage(auth, "audit")`. The CSV response sets its own
  content type, disposition and CORS answer.
- `apps/server/src/modules/v1/shared/types.ts` and `router.ts` — the audit
  entry carries the role, request id, method and path; the context exposes the
  request headers for a raw download.
- `apps/server/src/modules/v1/index.ts` — the audit seam now writes
  `MiniAppAuditEvent` through the Prisma store instead of the legacy
  `AuditLog`.
- `apps/server/prisma/schema.prisma` and migration
  `202611290007_mini_app_audit` — the table, four indexes, the `seq` chain
  order and a trigger that raises on `UPDATE`, `DELETE` and `TRUNCATE`.
- `docs/adr/034-audit-log.md` — the table split, the fields, the three
  append-only layers, the chain and its truncation limit, the query/export
  rules, the authorization rule and the accepted non-atomicity gap.
- `tests/v1-audit.test.ts` (14 tests).

Limitation recorded: the audit row is written after the handler, not in the
same transaction as the mutation (ADR 034 §3). A mutation can commit and the
audit write still fail; the caller then gets `500 AUDIT_FAILED` and the server
logs it, so success is never reported without the row, but the row is not
atomic with the change. Closing that needs a per-store transaction or an
outbox and a PostgreSQL instance to prove it; it is a follow-up, not a silent
assumption.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 206/206; `pnpm test` is
238/238; the contracts package is 64/64; `pnpm build` (Next 16, Turbopack)
succeeds.

CI: Server #178 (2m15s) and #179 (1m55s) on PR #5 for `74b653a` are green.

What it does not prove: the Prisma store, the advisory lock and the migration
trigger against PostgreSQL (`BLOCKED` on production access). The chain's
truncation limit is stated, not solved; the export is the off-host anchor.

Labels: code and tests `VERIFIED` when CI is green; PostgreSQL, the trigger and
the advisory lock `BLOCKED`.

### 20.16 Task 13 report — Developer Center

Written 2026-11-29:

- `apps/server/app/api/developer/v1/[...path]/route.ts` — the v1 proxy.
  `GET`/`POST`/`PUT`/`PATCH`/`DELETE`; reads the `qchat_developer` httpOnly
  cookie, resolves the session and mints a short-lived access token with
  `accessToken(userId, sessionId)`, then calls `handleV1` with
  `/api/v1/<path>?<search>` on the **public** request origin (package and store
  routes build signed download URLs from `ctx.url.origin`). It forwards the
  content type and bytes (so `application/zip` reaches the source upload),
  sends `Origin: WEB_ORIGIN` only when configured, requires
  `x-qchat-csrf: 1` on mutations (`403 CSRF_REQUIRED`) and marks every answer
  `Cache-Control: no-store`.
- `apps/developer/v1/center.tsx` — the compact client. Sign-in against the
  existing `/api/developer/session` route; sidebar app list and eight tabs:
  Overview (edit the `PATCH /apps/:appId` fields), Projects (create, upload a
  ≤8 MB zip, delete), Builds (start a semver build, cancel/retry, five-second
  polling while `QUEUED`/`RUNNING`, log and diagnostics, signed package
  download), Versions (release notes, one-way revoke with a reason), Releases
  (publish to stable/beta/canary with rollout and `expectedUpdatedAt`, rollback,
  history), Permissions (catalog and declared vs stable-release diff),
  Analytics and Crashes (1–90 days, grouped crashes with a stack).
  Write controls are hidden for `VIEWER`, and the API/store still enforces the
  same rule.
- `apps/server/app/developer/page.tsx` now exports the v1 center;
  `apps/server/app/developer/legacy/page.tsx` re-exports the 139 KB legacy
  dashboard unchanged until M11 removes `/api/miniapps/*`.
- `docs/adr/035-developer-center.md` — the proxy and token rule, the CSRF
  header, the tab contract, the public-origin requirement, role gating and the
  dated legacy exception.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 206/206; `pnpm test` is
238/238; `pnpm build` (Next 16, Turbopack) succeeds and lists `/developer`,
`/developer/legacy` and the dynamic `/api/developer/v1/[...path]`. A dev-server
smoke check rendered `/developer` with the sign-in form and returned
`401 UNAUTHORIZED` from the proxy without a session; the browser console showed
only those expected 401s.

CI: Server #180 (2m15s) and #181 (1m54s) on PR #5 for `40642fd` are green.

What it does not prove: a live sign-in, a real source upload/build and a signed
download need PostgreSQL, Redis and the worker/signer running. The UI has no
automated browser test; it is type-checked and built, and a real session run is
`UNVERIFIED`/`BLOCKED` on production access.

Labels: code and build `VERIFIED` when CI is green; the live browser flow and
the deployed stack `BLOCKED`.

### 20.17 Task 14 report — Admin Console

Written 2026-11-29:

- `src/modules/v1/admin/store.ts`, `prisma-store.ts`, `routes.ts` — the operator
  module. It reads the tables through its own interface (ADR 007) and adds the
  four reads the console needs to find its target: `GET /admin/apps`,
  `GET /admin/keys`, `GET /admin/crashes` and `GET /admin/crashes/:id`. The
  route map's three mutations are unchanged. Every route requires
  `canManage(auth, "miniapps")`; audit search stays on `GET /audit` with
  `canManage(auth, "audit")`.
- App lifecycle: `suspend` accepts only `PUBLISHED`; `revoke` accepts anything
  not already `REVOKED` and is final. Both require a 3–500-character reason,
  stored as `MiniApp.statusReason` with `statusChangedAt`, and the router writes
  `admin.app.suspend` / `admin.app.revoke`. The conditional `updateMany` turns a
  race into `APP_ALREADY_SUSPENDED`/`APP_NOT_PUBLISHED`/`APP_ALREADY_REVOKED`
  instead of an overwrite.
- Key revocation sets `DeveloperApiKey.revokedAt` and `revokeReason` only while
  the key is active (`409 KEY_ALREADY_REVOKED` otherwise); the list returns the
  prefix and never the secret or hash; the audit action is `admin.key.revoke`.
- Crash triage groups by `(app, fingerprint)` across all apps for a 1–90-day
  window, optionally narrowed to one exact `appId`; the detail route returns
  the stack. An unknown app is `404 APP_NOT_FOUND`.
- `src/services/v1-proxy.ts` — the developer proxy extracted into a shared
  function. `/api/admin/v1/[...path]` uses it with `qchat_admin` and
  `manager: true`; the CSRF header, public-origin forwarding and
  `no-store` rule are unchanged.
- `app/api/admin/session/route.ts` — `POST`/`GET`/`DELETE` on the httpOnly
  `qchat_admin` cookie. Sign-in refuses a non-manager and revokes the session
  row it just created; `GET` re-checks the sections and ends a cookie whose
  permissions were taken away.
- `apps/admin/v1/console.tsx` — Apps (search/status, suspend/revoke with a
  reason dialog, stored reason shown), API keys (search/state, revoke with a
  reason), Crashes (window, app filter, grouped list, stack panel) and Audit
  (action/target filters, newest-first paging, `verify=1`, CSV via
  `window.open`). Sections are gated by `miniapps`/`audit`.
- `apps/server/app/admin/page.tsx` now exports the v1 console;
  `apps/server/app/admin/legacy/page.tsx` re-exports the 125 KB legacy
  dashboard unchanged until M11 removes `/api/miniapps/*`.
- The developer `AppView` now carries `statusReason`/`statusChangedAt` (read-only
  and additive), so the Developer Center can show why an app stopped; the
  workspace header renders it.
- Migration `202611290008_admin_controls` adds the three columns; the schema and
  generated client are updated.
- `docs/adr/036-admin-console.md` — the four reads and the route-map extension,
  the lifecycle rules, reasons, key revocation, crash triage, the section split,
  the shared proxy, the session gate and the dated legacy exception.

Evidence: `pnpm typecheck` is clean; `pnpm test:v1` is 220/220 (14 new admin
tests); `pnpm test` is 252/252; `pnpm build` (Next 16, Turbopack) succeeds and
lists `/admin`, `/admin/legacy`, the dynamic `/api/admin/session` and
`/api/admin/v1/[...path]`. A dev-server smoke check rendered `/admin` (200),
`/admin/legacy` (200) and `/developer` (200), and both
`/api/admin/v1/admin/apps` and `/api/developer/v1/apps` returned
`401 {"error":{"code":"UNAUTHORIZED"}}` without a cookie; the only console
errors were the expected `DATABASE_URL` sweep warnings.

CI: Server #182 (2m32s) and #183 (2m12s) on PR #5 for `1b9f76c` and `c8e3fd1`
are green. No iOS file changed, so the macOS simulator/unsigned-IPA jobs did
not run and no macOS minutes were spent.

What it does not prove: sign-in, a suspend/revoke against a live row, the crash
group query and the audit CSV need PostgreSQL and Redis. The console has no
automated browser test; it is type-checked and built. Those flows are
`UNVERIFIED` and `BLOCKED` on production access.

Labels: code, unit tests and build `VERIFIED` when CI is green; the live browser
flow, the migration on PostgreSQL and the deployed stack `BLOCKED`.

### 20.18 Task 15 report — M9 report and exit check

Written 2026-11-29.

**M9 exit check: PASS for code, tests and build.** Every item that needs a
running PostgreSQL, Redis, S3, the worker/signer fleet, a deployed server or a
device is `BLOCKED`, never `PASS`. The milestone is closed on the repository and
CI; deployment evidence stays open.

| # | Task | Result | Evidence |
|---|---|---|---|
| 1 | Task plan and ADR 007 | PASS | §20.1: boundaries, route map, reuse list, worker/signing split, no-review rule and labels; ADR 007 implementation map |
| 2 | `/api/v1` foundation | PASS | Router/envelope/validation/auth/rate-limit/audit/CORS; `v1-router.test.ts` (29); ADR 022 |
| 3 | Auth and developers | PASS | Session, profile, team, invitations, scoped keys and rotation; `v1-developers.test.ts` (26); ADR 023 |
| 4 | Apps and projects | PASS | App CRUD, transfer, status machine, project CRUD and private source; `v1-apps.test.ts` (11) + `v1-projects.test.ts` (15); ADR 024/025 |
| 5 | Builds and the worker | PASS | Job model, routes, Redis queue, isolated worker, timeout/cancel/retry, logs and artifacts; `v1-builds.test.ts` (11) + `v1-build-worker.test.ts` (15); ADR 026/027 |
| 6 | Packages | PASS | Immutable `.qxpkg`, digest, size, signed manifest and short-lived download; `v1-packages.test.ts` (6); ADR 028 |
| 7 | Signing service | PASS | Separate process, ACTIVE/RETIRED/REVOKED keys, rotation, one-way revocation, internal auth; `v1-signer.test.ts` (13); ADR 029 |
| 8 | Versions and releases | PASS | Automatic publication in the build transaction, channels, rollout, rollback and events; `v1-versions.test.ts` (9) + `v1-releases.test.ts` (17); ADR 030 |
| 9 | Distribution | PASS | Store list/detail/download, stable release only, cohort, compatibility and permissions, signed URL; `v1-store.test.ts` (7); ADR 031 |
| 10 | Permissions and compatibility | PASS | Contracts catalog, declared vs stable diff, matrix and exact-version check; `v1-permissions.test.ts` (12) + `v1-compatibility.test.ts` (5); ADR 032 |
| 11 | Analytics and crashes | PASS | Six-event ingest with package identity, developer-scoped aggregates, fingerprint grouping, retention prune; `v1-analytics.test.ts` (8) + `v1-crashes.test.ts` (8); ADR 033 |
| 12 | Audit | PASS | Append-only chain, filters, cursor, `verify=1`, CSV and detail; `v1-audit.test.ts` (14); ADR 034 |
| 13 | Developer Center | PASS (code/build) | `/developer` over `/api/developer/v1/*`; typecheck/build green; live browser `BLOCKED`; ADR 035 |
| 14 | Admin Console | PASS (code/build) | `/admin` over `/api/admin/v1/*`; section gating, reasons and four reads; `v1-admin.test.ts` (14); live browser `BLOCKED`; ADR 036 |

Cross-cutting checks:

| Check | Result | Evidence |
|---|---|---|
| Authorization | PASS | Every developer route resolves a session plus the caller's membership/role; `VIEWER` is read-only in apps, projects, builds, versions, releases and permissions; operator routes require `isManager` and the exact section (`miniapps` for admin, `audit` for the log); `v1-developers` (26), `v1-admin` (14), `v1-releases`/`v1-versions` and `v1-router` (29) cover the denials |
| Audit | PASS | Every mutation declares an `audit` block; 18 action names (`app.*`, `project.*`, `build.*`, `version.update`, `release.*`, `developer.session.revoke`, `admin.*`); append-only by API, DB trigger and SHA-256 chain; `v1-audit` (14) proves filters, paging, verification, CSV and detail |
| No manual review | PASS | No file under `src/modules/v1/` writes `MiniAppReview` (only two comments explain its absence); a successful build publishes its version in the same transaction; the legacy review queue is untouched until M11 |
| Legacy surface intact | PASS | `/api/miniapps/*` and `app/api/[...path]` are unchanged; `pnpm test` (252) includes the legacy suites |
| Database, storage, worker fleet, signer, deployment | BLOCKED | No production PostgreSQL/Redis/S3, no deployed worker/signer, no device; the Prisma stores, migration, advisory lock, trigger and CSV-over-DB are unverified against a live database |

Route-map deviations, all recorded:

- Builds are created at `POST /projects/:id/builds`, not
  `POST /apps/:appId/builds`: a build pins a project's source revision, and the
  app is derived from it. The app-scoped list is `GET /apps/:appId/builds`
  through the projects module.
- The build log is part of `GET /builds/:id` (`log`, `diagnostics`), so no
  separate `/builds/:id/logs` route exists. The Developer Center reads the same
  response.
- Task 14 adds four operator reads to the admin row of the route map
  (`GET /admin/apps`, `/admin/keys`, `/admin/crashes`, `/admin/crashes/:id`);
  ADR 036 records why mutations alone were unusable.

Evidence run: `pnpm typecheck` clean; `pnpm test:v1` 220/220 across 17 files;
`pnpm test` 252/252; `pnpm check:miniapp` and `pnpm test:miniapp` green;
`pnpm build` (Next 16, Turbopack) lists every page and dynamic `/api/v1`,
`/api/developer/*` and `/api/admin/*` route. CI: Server #184 (2m33s) on PR #5
for `99ffa48` is green; no iOS file changed, so no macOS minutes were spent.

**M9 is done on code, tests and build.** What remains is deployment and
real-device evidence: PostgreSQL-backed stores and migrations, the worker,
signer and prune jobs, the two consoles against a live database, and every
device run. Those stay `BLOCKED` and are carried into the M9/M10 boundary, not
silently marked `PASS`.

## 21. M10 task plan — Desktop Developer IDE

- **Goal:** replace the retired TSX/QuickJS Studio with an IDE for the real
  V8.7 product: a WXML project on disk, compiled by
  `@qchat/miniapp-compiler`, simulated with the real view/service runtimes, and
  connected to `/api/v1` for sign-in, source upload, builds and releases.
- **Spec rows:** the Desktop IDE milestone, `docs/qapp-removal.md` rows 46–49.
- **Technology ADR:** `docs/adr/037-desktop-developer-ide.md`.

### 21.1 Boundaries and reuse

| Area | Decision |
|---|---|
| Shell | Keep Tauri 2, React 19, Vite and Monaco. Keep the window, resizers, file dialogs, tree and watcher commands. Change the product copy from TSX/`.japp` to WXML/`.qxpkg`; keep the bundle identifier so an install upgrades in place. |
| Project model | The folder is the package. `app.json`, `app.js`, `app.wxss` and one `.wxml`/`.wxss`/`.js`/`.json` set per route. No import step, no sidecar document store. |
| Compiler | `packages/miniapp-compiler` is the only build path: `buildViewBundle`, `createAppPackageFromDirectory`. The IDE never re-implements WXML, WXSS or WXS. |
| Scaffold | New in task 1: `packages/miniapp-compiler/src/project.ts` owns the layout, the new-project files and the new-page patch, so the IDE and the compiler tests share one definition. |
| Build execution | A bundled Node sidecar runs the compiler out of process with a timeout and an output cap. A local build is unsigned and labelled as such; the signed artifact is the server worker's (ADR 027/029). |
| Language services | Monaco's JS/TS/JSON workers; a custom WXML grammar and WXSS/WXS markers; completion from `COMPONENT_REGISTRY`, `apis.ts`, `permissions.ts` and the project's own routes. Compiler diagnostics become Monaco markers. |
| Simulator | The real `@qchat/miniapp-view-runtime` + `@qchat/miniapp-service-runtime` behind the host bridge, in a same-origin frame, labelled **Simulator**. Device parity is out of scope. |
| Credentials | Access token in memory; refresh token in the OS credential store through a Tauri command. No token in `localStorage` or a file. |
| Server | `/api/v1` only (`/auth/*`, `/developers/me`, `/apps`, `/projects`, `/builds`, `/packages`, `/versions`, `/releases`, `/permissions`, `/compatibility`). Never `/api/miniapps/*`. |
| Removal | Task 9 deletes `src/lib/qapp/*`, `qchat-sdk.generated.ts`, the TSX templates, `PreviewPanel.tsx`, `scripts/prepare-cli.mjs` and `src-tauri/resources/qapp/`, and rewrites `miniapp-ide.yml`. |
| Labels | A green CI build is `VERIFIED` for "builds" only. A local compile in the IDE is `VERIFIED` for "the compiler ran"; a simulated interaction is `UNVERIFIED` for device behaviour. A phone install, deep link and device run are `BLOCKED`. |

### 21.2 M10 tasks

| # | Task | Done when | State |
|---|---|---|---|
| 1 | Technology ADR, task plan and project scaffold | ADR 037 accepted; this section; `project.ts` with the layout, new-project files, new-page patch and tests that compile the scaffold | Done: ADR 037; §21; `packages/miniapp-compiler/src/project.ts` + `test/project.test.ts` (8 tests, compiler 136/136); IDE unchanged |
| 2 | Workspace and project model | Open/create a folder, real tree, dirty buffers, save, new page via the scaffold patch, recent projects, settings; TSX/qapp templates gone | Done: `miniapp-project.ts` + `workspace.ts`; open/create/page/settings wired; `templates.ts` deleted; WXML build/test/dev refuse until tasks 4–5 |
| 3 | Language services | WXML/WXSS/WXS grammars and markers; JS/TS/JSON workers; registry-driven completion; compiler diagnostics as markers; manifest schema for `app.json` | Done: `language-data.ts` + `monaco.ts`; contract-driven tags/attributes/events/`wx.*`; app/page JSON schemas; live compiler markers; qapp SDK types and `permissions.ts` deleted |
| 4 | Build sidecar | Bundled Node + compiler; local unsigned `.qxpkg` and `view.json`; JSON diagnostics; timeout/cancel; no qapp CLI | Done: `sidecar/build.ts` + `prepare-sidecar.mjs`; Rust `build_project`/`cancel_build` (120 s, process-tree kill); `writeUnsignedPackage`; JSON diagnostics to Monaco markers; WXML build no longer touches the qapp CLI |
| 5 | Simulator | Real view/service runtimes in a frame; routes, events, storage, theme, declared permissions; header and status label "Simulator" | Done: `sidecar/simulate.ts` (Service Runtime + compiler in Node), `SimulatorPanel.tsx` (View Runtime in a same-origin iframe), Rust `start_simulator`/`send_simulator`/`stop_simulator`; routes, theme, permissions, console and host modal/toast/loading; labelled **Simulator** |
| 6 | Inspectors | WXML tree, page data, storage, API/bridge log, permission prompts, render counts and timings; no second runtime | Done: harness `tree()`/`renderStats()`/`onApi`/`onRender`/`hostEvent`; sidecar `event`/`api`/`render`/`inspect`; panel **Inspector** with WXML, Data, Storage, API and Render tabs, permission denial + Grant, render counts and timings; reads the same host the view draws |
| 7 | Sign-in and app binding | `/api/v1` login with the refresh secret in the OS store; app list; bind a folder to a project; source upload; build and download | Done: Rust `v1.rs` (`v1_login`/`v1_restore`/`v1_logout`/`v1_request`/`v1_upload_source`/`v1_download`, `reqwest` + `keyring`); compiler `createSourceArchive` and `sidecar/source.ts`; IDE `v1.ts`, store actions, **Cloud** panel, save dialog and `cloud.*` i18n; report §21.9 |
| 8 | Releases and device preview | Version from a build, channel publish with rollout, rollback, dev-channel deep link and QR; the phone step is `BLOCKED` | Done: server channel set gains `dev` (ADR 030); IDE `v1.ts` version/release endpoints + `devChannelLink`; store actions; **Cloud** release form, channel/rollout, rollback, release history and dev-preview link/QR (`qrcode`); `release.*`/`device.*` i18n; report §21.10 |
| 9 | Legacy qapp removal | `docs/qapp-removal.md` rows 46–49 closed; qapp lib/templates/resources/CLI script deleted; workflow rewritten; installer shrinks | Done: qapp lib (6 files), `PreviewPanel.tsx`, `prepare-cli.mjs`, `resources/qapp` + `resources/types` deleted; Rust drops the CLI/dev commands for `detect_node`; the project finder reads `app.json` and artifacts are `.qxpkg`; TSX build/test/validate/inspect/terminal paths and `.japp` scanning gone; i18n 698→527 keys ×3; workflow guard fails on a reappearance; report §21.11 |
| 10 | M10 report and exit check | Per-item `PASS`/`BLOCKED`; build, typecheck, compiler and IDE checks recorded; device items `BLOCKED` | Done: report §21.12; per-task and cross-cutting tables; `typecheck`, `build:web`, `test:miniapp` 415, `check:miniapp`, `test:v1` 224/224; Studio #142 green on 4 jobs; desktop/device items `UNVERIFIED`/`BLOCKED` |

### 21.3 Task 1 report — technology ADR, plan and project scaffold

Written 2026-11-29:

- `docs/adr/037-desktop-developer-ide.md` records the shell/product split, the
  folder-is-the-package model, the single compiler and the Node sidecar, the
  language-service map, the simulator's honesty rule, OS credential storage, the
  `/api/v1` client surface, releases/device preview and the CI change.
- `packages/miniapp-compiler/src/project.ts` is the shared scaffold:
  `MINIAPP_PROJECT_FILES`, `scaffoldProject`, `pageScaffold`,
  `projectFilesFor`/`readProject` helpers and the route validation the IDE will
  call. It exports from `src/index.ts`.
- `packages/miniapp-compiler/test/project.test.ts` compiles the scaffold with
  `buildViewBundle`, checks the route is declared exactly once, checks the
  new-page patch and rejects an unsafe route.
- No IDE code changed in this task; task 2 starts the workspace model.

Evidence: compiler `typecheck` clean and `test` 136/136 (8 new project tests,
128 existing); root `pnpm typecheck` clean; `pnpm check:miniapp` and
`pnpm test:miniapp` green. The check exposed that the committed
`packages/miniapp-view-web/dist` and the Android plugin's copied assets were
not byte-identical (the M9 telemetry constant was missing from the copy), so
this task rebuilt `dist` and ran
`node scripts/sync-miniapp-webview-assets.mjs`; both files now match and the
check is idempotent. That is a consistency fix, not an M10 feature.

The IDE typecheck and web build are unchanged and stay green in CI. Labels:
scaffold code and tests `VERIFIED` when CI is green; the IDE workflow itself is
`UNVERIFIED` until task 4 rewrites it; every device item `BLOCKED`.

### 21.4 Task 2 report — workspace and project model

Written 2026-11-29:

- `apps/miniapp-ide/src/lib/miniapp-project.ts` is the pure project model. It
  reads `app.json` (`readProjectMeta`), patches only the fields the IDE owns
  (`applyProjectSettings`: title and `qxColorScheme`), builds a new page's four
  files plus the `app.json` route patch through the compiler
  (`newPage` → `pageScaffold` + `declareRoute`), and reads/writes the IDE-only
  `.qchat/project.json` binding. It never re-implements the compiler.
- `apps/miniapp-ide/src/lib/workspace.ts` is the Tauri I/O layer:
  `openWorkspace` refuses a folder without `app.json`, `createWorkspace` writes
  the compiler scaffold, `createPage` writes page files first and `app.json`
  last, `saveProjectSettings` rewrites `app.json`, and `saveBinding` persists
  the app/project link.
- `store.ts` now opens a folder through `openWorkspace`, keeps `project.mini`
  in sync with `app.json` on open, refresh, disk poll, reload and save, creates
  a project without the qapp CLI, adds `createPage`, and replaces
  `saveManifest` with `saveProjectSettings`. `buildProject`, `runTests` and
  `startDev` refuse a WXML project with an explicit message instead of running
  the retired qapp CLI; the sidecar and simulator are tasks 4 and 5.
- The UI follows the WXML model: `NewProjectDialog` takes name, app id, colour
  scheme and location; `ProjectSettingsDialog` edits `app.json` title/scheme
  and lists routes; `ProjectTree` uses WXML/WXSS/WXS/JS icons, expands `pages`
  and adds a **New page** action; `TitleBar` shows the route count;
  `EditorArea` opens `app.json`/the entry page.
- Removed `src/lib/templates.ts` (the TSX starter templates). Added
  `@qchat/miniapp-compiler` and `@qchat/miniapp-contracts` as explicit
  workspace dependencies, and added `.qchat` to the Rust tree's ignored
  directories so the IDE binding never appears in the explorer.
- `tests/miniapp-ide-project.test.ts` adds 7 tests for the pure model:
  metadata/routes, rejection of a page-less `app.json`, title/scheme patching
  that preserves `tabBar`, the four-file new-page patch, refusal to overwrite an
  existing route, unsafe-route rejection and the `.qchat/project.json`
  round-trip.

Evidence: IDE `typecheck` clean; `build:web` green (44.46 s, Monaco chunk
warnings only); root `pnpm typecheck` clean; the new model tests 7/7; compiler
`typecheck` clean and `test` 136/136; `pnpm test:miniapp` 22/22;
`pnpm check:miniapp` passed (11 isolation roots, 2 WebView assets). Labels:
workspace/model code and builds are `VERIFIED` for "builds" when CI is green;
opening/creating a real folder in the Tauri shell is `UNVERIFIED` until a
desktop run; WXML build/simulator and every device item stay
`BLOCKED`/`UNVERIFIED`. No iOS file changed, so this task adds no macOS CI
minutes.

### 21.5 Task 3 report — language services

Written 2026-11-29:

- `apps/miniapp-ide/src/lib/language-data.ts` (new, no Monaco import) derives
  everything from the shared contracts: `COMPONENT_REGISTRY` gives the WXML tag
  completions with priority/status, and each tag's properties and `bind*`
  events; `API_REGISTRY` gives the `wx.*` completion list and the ambient `wx`
  declaration; `PERMISSIONS` gives the permission names. The directives
  (`wx:if`, `wx:elif`, `wx:else`, `wx:for`, `wx:for-item`, `wx:for-index`,
  `wx:key`, `class`, `style`, `id`, `hidden`, `data-*`, `aria-label`) are the
  only list the IDE owns.
- Monarch tokenizers and language configurations for WXML (`<!-- -->`, tags,
  attributes, `{{ }}`), WXSS (`@` at-rules, selectors, `rpx` numbers) and WXS
  (JS keywords, strings, comments).
- `APP_JSON_SCHEMA` requires `pages` (1–64 unique routes with the safe-route
  pattern) and describes `subPackages`, `window`, `tabBar` (2–5 items),
  `usingComponents` and `qxColorScheme` (`light|dark|auto`); `PAGE_JSON_SCHEMA`
  describes `navigationBarTitleText`, `usingComponents` and `disableScroll`.
  Both allow unknown keys, so a newer compiler field is never flagged.
- `monaco.ts` registers the three languages, adds the WXML tag/attribute/event
  provider, the `wx.` and page-global (`Page`, `Component`, `App`, `getApp`,
  `getCurrentPages`) provider for JS/TS/WXS, and attaches the JSON schemas to
  `app.json` and `pages/**/*.json`.
- Live markers run the real compiler, not a second parser: WXML through
  `compileWxml`, WXSS through `compileWxss`, WXS through `parseWxs`, debounced
  300 ms and replaced on every edit. The WXML pass collects every tag in the
  buffer and passes them as `components`, so a custom component that is not in
  the registry is not reported as an error; `usingComponents` resolution stays
  in the build (task 4). `applyCompilerDiagnostics`/`clearCompilerDiagnostics`
  expose the same marker channel for the sidecar's JSON diagnostics.
- Removed `src/lib/qchat-sdk.generated.ts` (the TSX qapp SDK types) and
  `src/lib/permissions.ts` (the old `toast`/`user.profile`/`media.choose`
  list), plus `PermissionInfo` in `types.ts`. `utils.ts` now maps
  `wxml`/`wxss`/`wxs` to their languages, and the editor bundle no longer ships
  the qapp SDK typings.
- `packages/miniapp-compiler/package.json` adds the `./diagnostics`,
  `./wxml-compiler`, `./wxss` and `./wxs` subpath exports so the IDE imports the
  compiler entry points directly instead of the whole barrel.
- `tests/miniapp-ide-language.test.ts` adds 9 tests: registry tags, per-tag
  attributes/events, directives, `wx.*` names, permission names, `app.json`
  requirements, page JSON keys, page globals and the three
  tokenizers/configurations.

Evidence: IDE `typecheck` clean; `build:web` green (4,920.61 kB main chunk,
Monaco chunk warnings only); root `pnpm typecheck` clean; the language tests
9/9; compiler `typecheck` clean and `test` 136/136. Labels: language-service
code and builds are `VERIFIED` for "builds" when CI is green; completion and
marker behaviour inside the running Tauri editor is `UNVERIFIED` until a
desktop run; `usingComponents` resolution and the sidecar's JSON diagnostics are
task 4. No iOS file changed in this task.

CI: on PR #5, Server #187 (2m55s) and Studio #128 (4m15s) for `d1ffea8`, then
Server #188 (2m39s), Studio #129 (5m11s) and Flutter #318 (12m25s) for the docs
commit `cbde607`; every job green. The Flutter macOS jobs ran because the PR
diff still contains `apps/mobile/ios/`, not because this task changed iOS code;
macOS minutes for the task 3 runs were not separately measured.

### 21.6 Task 4 report — build sidecar

Written 2026-11-29:

- `apps/miniapp-ide/sidecar/build.ts` is the build entry: `runBuild` calls
  `buildViewBundle` from `@qchat/miniapp-compiler`, writes `view.json` and
  `manifest.json` into the output folder (default `<project>/.qchat/build`),
  and then `writeUnsignedPackage` writes `<appId>-<version>.unsigned.qxpkg`.
  The CLI is `--project/--app-id/--out/--version/--name/--min-runtime/--help`;
  it prints exactly one JSON line on stdout (`ok`, `diagnostics`, `outputs`,
  `error`, `durationMs`) and exits 0 (built), 1 (project errors) or 2 (bad
  arguments). An invalid app id is rejected before anything is written.
- `packages/miniapp-compiler/src/package.ts` gains `writeUnsignedPackage`: the
  same archive layout as `createAppPackageFromDirectory` without
  `signature.ed25519`, so the host verifier refuses it by design. The signed
  artifact stays the server worker's (ADR 027/029). `test/package.test.ts`
  asserts the archive carries the manifest and no signature.
- `apps/miniapp-ide/scripts/prepare-sidecar.mjs` bundles the sidecar with
  esbuild into `src-tauri/resources/sidecar/build.mjs` (172 KB) and copies the
  Node runtime only when `SIDECAR_BUNDLE_NODE=1` or `--with-node` is passed.
  `tauri.conf.json` runs `prepare:sidecar` in `beforeDevCommand`/
  `beforeBuildCommand` and ships `resources/sidecar/**` + `resources/node/**`.
  `apps/miniapp-ide/tsconfig.sidecar.json` is the second project in
  `typecheck`.
- Rust (`src-tauri/src/lib.rs`): `BuildState` (child + cancelled flag),
  `find_sidecar` (`QCHAT_SIDECAR`, resource dir, then the checkout),
  `build_project`/`build_project_blocking` and `cancel_build`. The build runs in
  `spawn_blocking`, defaults to a 120 s timeout (clamped 5–600), streams stdout
  and stderr on reader threads, and on timeout or cancel kills the whole process
  tree with the same `kill_tree` helper as `stop_dev`. `list_artifacts` now also
  collects `.qchat/build/*.qxpkg` beside legacy `dist/*.japp`.
- Frontend: `api.buildProject`/`api.cancelBuild`; `Project.binding` carries the
  `.qchat/project.json` app id; the WXML branch of `buildProject` parses the
  sidecar JSON, applies diagnostics through `applyCompilerDiagnostics`, refreshes
  artifacts and reports success/error; `cancelBuild` is a store action and the
  BottomPanel shows **Cancel build** while a WXML build runs. `.qxpkg` artifacts
  short-circuit inspection with "local package is unsigned" instead of running
  the qapp inspector. In-app docs (`docs.ts`) and i18n describe the sidecar,
  `prepare:sidecar`, `SIDECAR_BUNDLE_NODE`, `resources/sidecar` and keep the
  legacy qapp CLI section marked as legacy.
- CI (`.github/workflows/miniapp-ide.yml`): path filters now watch
  `miniapp-compiler`, `miniapp-contracts`, `miniapp-view-runtime`; the
  bundled-CLI probe is replaced by a WXML sidecar probe (help, a real probe
  project, `"ok":true`, `view.json`, unsigned `.qxpkg`); the installer matrix
  bundles the sidecar and Node with `SIDECAR_BUNDLE_NODE=1`.

Evidence: compiler `typecheck` clean and `test` 137/137; sidecar, language and
project tests 19/19; root `pnpm typecheck` clean; IDE `typecheck` clean
(app + sidecar projects); `build:web` green; `pnpm test:miniapp` green
(contracts 64, compiler 137, service-runtime 106, view-runtime 55, view-web 26,
harness 22); `pnpm check:miniapp` green. Rust has no local toolchain, so the
Tauri commands were checked only by the Studio CI matrix; run #130 below
compiled them green. A local build producing `view.json` and an unsigned package
is `VERIFIED` for "the compiler ran"; installing that package on a device is
`BLOCKED` (it is unsigned on purpose) and device preview stays `BLOCKED`.

CI: on PR #5, Server #189 (2m46s), Studio #130 (4m57s) and Flutter #319
(13m13s) for `6ba23a9` + `1240b65`; every job green, including the Studio
Windows, macOS and Linux installers that compile the new Rust commands and the
bundled sidecar. The Studio run is the first `VERIFIED` build of the Tauri
commands, so the Rust items move from `UNVERIFIED` to `VERIFIED` for "builds";
a desktop click-through of build/cancel is still `UNVERIFIED`. macOS minutes:
Studio macOS installer 2m49s, Flutter iOS Simulator 11m8s and unsigned IPA
8m19s (22m16s total; the Flutter macOS jobs run on every PR synchronise because
the PR diff still contains `apps/mobile/ios/`).

### 21.7 Task 5 report — simulator

Written 2026-11-29:

- `apps/miniapp-ide/sidecar/simulate.ts` is the simulator sidecar. It loads the
  built package through the harness (`loadInstalledPackage`), reads
  `.qchat/build/manifest.json` for the app id, version and declared
  permissions, and starts the real `@qchat/miniapp-service-runtime` through
  `createSampleHost`. It never recompiles sources: a missing or stale build is
  an explicit error, not a silent fallback. Storage is a per-project
  `.qchat/simulator/storage.json` adapter that survives restarts. The process
  speaks one JSON object per line: stdout `ready`, `page`, `view`, `log`,
  `host-event`, `state`, `permissions`, `error`, `exit`; stdin `view`,
  `host-event`, `navigate`, `theme`, `permission`, `stop`.
- The split matches the device. The Node side runs the Service Runtime and the
  compiler; the iframe runs `@qchat/miniapp-view-web` and draws a real DOM.
  `prepare-simulator.mjs` copies `qchat-components.js` and `qchat-view.js` from
  `packages/miniapp-view-web/dist` into `public/simulator`, writes
  `index.html` (root `qchat-root`, `qchatViewBridge`, page-style injection,
  light/dark document colours), and builds the view bundle first when `dist`
  is absent. `prepare-sidecar.mjs` now bundles both `build.mjs` and
  `simulate.mjs` (250 KB).
- The bridge is the device bridge. The sidecar emits `view.render`/`view.theme`/
  `view.destroy` envelopes bound to the page id; the panel forwards iframe
  `qchat:view` messages back as `{kind:"view"}` and validates them in the
  sidecar with `parseBridgeMessage`. A new `pageId` remounts the iframe and
  queues messages until `qchat:iframe-ready`. `host-event` results (modal,
  action sheet) go through the same `ApiHost.handleHostEvent` the host uses.
- Harness (`packages/miniapp-test-harness`): `HostView` (render/patch/setTheme/
  destroy), `onConsole`, `onEvent`, `onHostEvent`, `navigate(route, query)` and
  `setHostTheme(theme)`; `loadInstalledPackage(root, bundlePath?)` lets the
  simulator point at `.qchat/build/view.json` without a second loader. The
  local renderer remains the default, so existing tests are unchanged.
- Rust (`src-tauri/src/lib.rs`): `SimulatorState` (child + stdin),
  `find_sidecar(app, name)` (a directory, a sibling of `QCHAT_SIDECAR`, the
  resource dir, then the checkout), `start_simulator`, `send_simulator` and
  `stop_simulator`. stdout/stderr are streamed as `simulator-message`/
  `simulator-stderr`; a waiter thread emits `simulator-exit`. Stopping drops
  stdin first, then kills the process tree.
- Frontend: `SimulatorPanel.tsx` replaces `PreviewPanel` for WXML projects
  (`App.tsx` keeps the legacy panel for TSX until task 9). It is labelled
  **Simulator**, shows status/route/theme, auto-restarts after a successful
  build, exposes the console, renders toast/loading/modal/action sheet inside
  the phone frame, and lets each declared permission switch between
  `granted`/`denied`/`prompt`/`revoked`. `ProjectSettingsDialog` gains the
  permission checklist; `saveProjectPermissions` writes `.qchat/project.json`
  and the next build passes `--permissions` to the sidecar, so the manifest is
  the only source the simulator trusts. `lastBuildAt` resets on open/close so a
  stale build never starts a session by accident.
- CI (`.github/workflows/miniapp-ide.yml`): path filters now watch
  `miniapp-service-runtime`, `miniapp-test-harness` and `miniapp-view-web`; the
  sidecar probe also runs `simulate.mjs --help`. Installers bundle both sidecar
  entries and the optional Node runtime.

Evidence: IDE `typecheck` clean (app + sidecar projects); `build:web` green with
the simulator assets copied; root `pnpm typecheck` clean; `pnpm test:miniapp`
green (contracts 64, compiler 137, service-runtime 106, view-runtime 55,
view-web 26, harness 22 = 410); `pnpm check:miniapp` green after syncing the
rebuilt WebView assets. A local end-to-end sidecar run on the harness fixture
(`qchat.simprobe`, permissions `network,storage,camera`) produced `ready` with
`camera:prompt`, `page`/`view` with `pageId p1`, `permissions` after a grant,
`view.theme` after a theme change, a new `pageId p2` after `navigate`, a typed
`error` for an unknown modal id, and `exit 0` on `stop`. Labels: simulator code,
the harness seam and the sidecar build are `VERIFIED` for "builds" once the
Studio CI run is green; clicking through the panel on a desktop is
`UNVERIFIED`; device preview and any "runs on a phone" claim stay `BLOCKED`.

CI: Studio run #132 on PR #5 is green (all 12 checks, commit `0d162d2`):
typecheck/web build, Windows, macOS and Linux installers, server, Flutter
analyze/web/APK/debug-APK/WebView, iOS Simulator and unsigned IPA. macOS
minutes: Studio installer 3m6s, Flutter iOS Simulator 4m26s, unsigned IPA
7m22s (14m54s total). The Rust simulator commands, both sidecar bundles and the
iframe document are `VERIFIED` for "builds"; a desktop click-through of the
panel stays `UNVERIFIED`.

### 21.8 Task 6 report — inspectors

Written 2026-11-29:

- The inspector reads the runtime that draws the screen. There is no second
  host, no re-render and no shadow compiler: `SampleHost` gains `tree()` (the
  exact tree handed to the view), `renderStats()` (render/patch counts, node
  and op counts, last and total milliseconds) and three observation hooks.
  `onApi` fires when a request is answered (async) or returned (sync) with the
  method, params, duration, result and, for `API_PERMISSION_DENIED`, the
  permission parsed from the typed error; `onRender` fires per full render and
  per patch with its cost and size; `hostEvent(value)` routes a modal/action
  sheet result through the same `ApiHost.handleHostEvent` and logs it as a
  `host.*` call. `dispatch` keeps its `onEvent` hook for the bridge log.
- The sidecar (`sidecar/simulate.ts`) forwards those observations as four new
  stdout lines — `event`, `api`, `render`, `inspect` — and answers a new stdin
  `{kind:"inspect"}` with one snapshot: current route and page stack, the WXML
  tree, page data, render stats, resolved theme and every key/value pair in
  `.qchat/simulator/storage.json`. The snapshot is also emitted on launch and
  after a permission change. It never serialises a second tree: `host.tree()`
  is the tree the view already received.
- `SimulatorPanel.tsx` gains the **Inspector** block with five tabs. **WXML**
  shows the render tree as JSON, **Data** the page data, **Storage** each key
  with pretty-printed JSON, **API** every call with `ok`/`err`, duration and
  the error code/message, and **Render** the render/patch counters plus a
  rolling list of renders (nodes) and patches (ops). A call denied by a
  permission shows the permission and a **Grant** button that flips it through
  the existing permission channel, so the next call succeeds without leaving
  the panel. The bridge log (tap events) sits under Render. Logs are bounded
  (100 API calls, 100 renders, 60 events) and cleared on restart.
- Snapshots are requested, not pushed: after `state`/`event`/`api`/`render`
  lines the panel sends `{kind:"inspect"}` through a 120 ms coalescing timer, so
  one tap produces one snapshot rather than one per internal step.
- Tests: `packages/miniapp-test-harness/test/inspectors.test.ts` with a new
  `test/fixtures/m10-inspectors` package. It asserts the launched tree, the
  first render count/size, a `wx.setClipboardData` call denied at
  `clipboardWrite` with the permission attached, the resulting patch count/ops
  and page data, and that a rejected `host.modalResult` is observed through the
  same API seam. Harness suite is now 24 tests (was 22).

Evidence: IDE `typecheck` clean (app + sidecar); harness `typecheck` clean; root
`pnpm typecheck` clean; `pnpm test:miniapp` green (contracts 64, compiler 137,
service-runtime 106, view-runtime 55, view-web 26, harness 24 = 412);
`build:web` green and `pnpm check:miniapp` green after syncing the WebView
assets. A local sidecar run on `m10-inspectors` (`qchat.inspectprobe`,
permissions `network,storage,clipboardWrite`) printed `render` (5 nodes), an
`inspect` snapshot with a tree, `stats.renders=1` and an empty storage list, and
a second snapshot after a permission change; a run on the `m4-api` fixture
logged `wx.getSystemInfoSync` through `api`. Labels: the harness seam, the
sidecar protocol and the panel build are `VERIFIED` for "builds" once the Studio
CI run is green; clicking through the tabs on a desktop is `UNVERIFIED`; any
device claim stays `BLOCKED`.

CI: Studio run #133 on PR #5 is green (all 4 Studio jobs, commit `ea978b9`):
typecheck/web build, Windows, macOS and Linux installers. macOS installer took
2m14s. The harness seam, the sidecar protocol and the panel build are `VERIFIED`
for "builds"; clicking through the tabs on a desktop stays `UNVERIFIED`.

### 21.9 Task 7 report — sign-in, app binding and the cloud loop

Written 2026-11-30:

- **Session.** The server gained `POST /api/v1/auth/developer/refresh`
  (`apps/server/src/modules/v1/auth.ts`, `auth-store.ts`): the refresh secret
  rotates on every use, an unknown/expired/revoked secret is `INVALID_REFRESH`,
  and the route is public because the secret is the credential. `pnpm test:v1`
  is 223/223.
- **Credentials.** Rust owns every `/api/v1` call (`src-tauri/src/v1.rs`):
  `v1_login`, `v1_restore`, `v1_logout`, `v1_request`, `v1_upload_source` and
  `v1_download`, on `reqwest` with `keyring`. The access token lives in this
  process only; the refresh secret is one OS credential-store entry per server
  (`qchat-miniapp-studio` / `refresh:<server>`). A 401 triggers exactly one
  refresh and one retry; `INVALID_REFRESH` clears the entry; a network error
  keeps it. Signed download URLs never receive the bearer token.
- **Source upload.** `packages/miniapp-compiler/src/source-archive.ts` writes the
  archive: sorted paths, stored (method 0) entries, zero timestamps, VCS/
  dependency/build noise skipped, symlinks and unsafe paths refused, 4000 files
  and 8 MB limits, root `app.json` required. `sidecar/source.ts` exposes it as
  `source.mjs` and `prepare-sidecar.mjs` bundles it next to `build.mjs` and
  `simulate.mjs`; Rust runs it and uploads the file, so the renderer never builds
  a ZIP. Two runs on `qchat-hello` produced identical bytes
  (`sha256 e4a0f26a…`, 5281 bytes, 13 files).
- **IDE.** `src/lib/v1.ts` is the typed client (envelope unwrap, `V1Error`
  normalisation, apps/projects/builds/package endpoints). `store.ts` gains the
  account/server/app/project/build state and the restore, sign-in, sign-out,
  load, bind, create-project, upload, build (poll to a terminal status), refresh
  and download actions. `CloudSidebar.tsx` renders the panel; the ActivityBar
  gains a **Cloud** rail and the sidebar a `cloud` tab. `api.pickSaveFile` uses
  the native save dialog. `cloud.*` exists in vi/zh/en. Only `cloudServer`,
  `cloudAccount` (label) and `cloudAppId` are persisted; the password is never
  stored and the refresh secret stays in the OS store.
- **Binding.** `cloudBind` writes `appId`/`projectId` into `.qchat/project.json`
  through the existing `saveBinding`, so the folder keeps its identity across
  checkouts. `cloudCreateProject` sanitises the folder slug to the server's
  `[a-z][a-z0-9-]{0,31}` rule before creating, then binds the result.

Evidence: compiler `test` 140/140 (3 new archive tests); IDE sidecar tests 4/4
(1 new archive test); `pnpm test:miniapp` green (contracts 64, compiler 140,
service-runtime 106, view-runtime 55, view-web 26, harness 24 = 415); IDE
`typecheck` (app + sidecar), root `pnpm typecheck`, `build:web` and
`pnpm check:miniapp` green after syncing the WebView assets; `pnpm test:v1`
223/223.

Labels: the refresh route, the Rust client, the deterministic archive and the
panel build are `VERIFIED` for "builds"; the Studio CI runs below are green.
A desktop click-through of sign-in, bind, upload, build and download is
`UNVERIFIED` (no Rust toolchain or Tauri window here). Every live-session step
needs a deployed server, database and S3, so those stay `BLOCKED`; the phone
install is task 8 and stays `BLOCKED` on a device.

CI: Studio run #135 (commit `c297427`, Rust client) is green on all 4 jobs;
macOS installer 3m35s. Run #136 (commit `1d9d31b`, source archive) is green on
all 4 jobs; macOS installer 2m41s. Run #137 (commit `214764d`, IDE panel) is
green on all 4 jobs; macOS installer 2m19s. Run #138 (commit `8ede7ad`, this
report and the ADR 037 corrections) is green on all 4 jobs; macOS installer
2m35s. Task 7 used 11m10s of macOS minutes. That closes task 7 on code, tests
and build.

### 21.10 Task 8 report — releases, rollback and the dev preview

Written 2026-11-30:

- **Contract conflict, resolved.** ADR 037 §8 names a dev-channel release and
  `qchat://miniapp/<appId>?channel=dev`, while ADR 030 §3 listed only `stable`,
  `beta` and `canary`. Shipping the link against a channel the server rejects
  would have been a dead preview, so `dev` is now a real fourth channel:
  `RELEASE_CHANNELS` in `apps/server/src/modules/v1/releases/store.ts`, the
  publish zod enum, ADR 030 and ADR 037. It is app-scoped like the others, and
  the store projection still reads only `stable` (ADR 031). The v1 Developer
  Center's channel picker offers `dev` too, so the two clients cannot disagree.
- **Client.** `src/lib/v1.ts` gains `DeveloperVersion`, `DeveloperRelease`,
  `ReleaseVersionRef`, `ReleaseEvent`, `ReleaseHistory`, `PublishReleaseInput`,
  `listVersions`, `listReleases`, `publishRelease`, `rollbackRelease` and
  `devChannelLink`. Versions stay read-only: a successful build writes the row.
- **Store.** `store.ts` keeps the app's versions, releases and last 50 events,
  selects the newest published version by default, and clears them when the
  account or app changes. `cloudPublishRelease` sends the release `updatedAt`
  it saw, so a concurrent publish is `RELEASE_CONFLICT` rather than a silent
  overwrite; `cloudRollbackRelease` promotes the release's own previous
  version; `cloudPublishDevPreview` moves the selected version to `dev` at 100%
  and produces the link (an already-current dev release is not republished,
  which would be `RELEASE_UNCHANGED`). A successful build reloads the version
  list and selects the new version.
- **Panel.** The **Cloud** panel adds a release card (version picker, channel,
  1–100 rollout, note, publish, current releases with rollback, recent events)
  and a device-preview card (deep link, copy, inline QR). The QR is generated
  by `qrcode` 1.5.4 (`toString(..., {type:"svg"})`) from the browser entry; the
  SVG contains only path geometry. The card states that installing on a phone
  and opening the link stay `BLOCKED`.
- **Honesty.** There is no phone handler in this milestone; the IDE only
  produces the link and records that it was not opened (ADR 037). No route is
  invented: the server accepts `dev` and the link resolves to a real release.

Evidence: `pnpm test:v1` 224/224 (the releases file is 18 tests, including a
dev-channel publish); IDE `typecheck` (app + sidecar), root `pnpm typecheck`,
`build:web` and `pnpm check:miniapp` green; `pnpm test:miniapp` green
(contracts 64, compiler 140, service-runtime 106, view-runtime 55, view-web 26,
harness 24 = 415).

Labels: the channel rule, the typed client, the store actions and the panel
build are `VERIFIED` for "builds" once the Studio CI run below is green. A
desktop click-through of publish, rollback and the QR is `UNVERIFIED` (no Rust
toolchain or Tauri window here). Every live publish needs a deployed server,
database and S3, so those stay `BLOCKED`; the phone install, the deep link
opening and the QR scan stay `BLOCKED` on a device.

CI: Studio run #139 (commit `28015b0`, server `dev` channel and the IDE
release/rollback/QR work) is green on all 4 jobs; macOS installer 1m38s. Run
#140 (commit `3fa6bb5`, Developer Center channel picker) is green on all 4 jobs;
macOS installer 3m26s. Task 8 used 5m4s of macOS minutes. Server run #198
(commit `28015b0`) is green in 2m15s and run #199 (commit `3fa6bb5`) in 2m50s,
so the `dev` channel passes the v1 suite on CI as well. That closes task 8 on
code, tests and build.

### 21.11 Task 9 report — legacy qapp removal

Written 2026-11-30:

- **Register.** `docs/qapp-removal.md` rows 46–49 are closed. Row 50 (the old
  `docs/MINIAPPS.md` and `docs/MINIAPP-DEVELOPER-GUIDE.md` files) stays `Open`
  for M11 and is the only IDE-adjacent legacy item left.
- **Removed from the Studio.** `src/lib/qapp/` (icons, preview, render, runtime,
  style, types), `PreviewPanel.tsx`, `scripts/prepare-cli.mjs`,
  `src-tauri/resources/qapp` and `src-tauri/resources/types`. `package.json`
  loses `prepare:cli`, `.gitignore` and the README lose the resource paths, and
  the README is rewritten for WXML projects.
- **Rust.** `DevState`, `CliInfo`, `CliOutput`, `DevLog`, `DevExit`,
  `detect_cli`, `run_cli`, `start_dev`, `stop_dev`, the `qapp-dev-log` /
  `qapp-dev-exit` events, `find_cli`, `find_workspace` and `read_binary_file`
  are gone. `detect_node` returns `NodeInfo {ready, path, version, platform,
  arch, error}`; `lib.rs` now exposes only the compiler, Simulator, `/api/v1`,
  tree/file, artifact and watcher commands.
- **Project and artifacts.** `Project` drops `manifest` and `isQapp`. The project
  finder accepts a folder when `app.json` has a `pages` array; the name comes
  from `window.navigationBarTitleText` (folder name otherwise); a WXML package
  has no version file. `list_artifacts` reads only `.qchat/build/*.qxpkg`, and
  `.japp` icon/branch handling is removed.
- **Store and UI.** The store's `cli` state becomes `node` (fed by
  `detect_node`), `buildProject()` has no `noTypecheck`, and the
  `runTests`/`validateArtifact`/`inspectArtifact`/`startDev`/`stopDev`/
  `runTerminal` actions and the `inspection`/`inspecting`/`validation`/`devPid`/
  `devRunning`/`terminalHistory`/`previewRevision`/`bumpPreview` state are
  deleted. `BottomTab` is `output|problems`; `previewOpen`/`setPreviewOpen`
  remain as the Simulator panel toggle, and `setActiveArtifact` replaces the old
  preview revision. The title bar, status bar, bottom panel, sidebar, settings,
  palette, about, editor, activity bar, docs panel, tree and utils now speak
  Node/WXML/`.qxpkg`.
- **Docs and i18n.** `src/lib/docs.ts` imports `docs/compatibility.md`,
  `docs/ARCHITECTURE.md` and `docs/DEPLOYMENT.md`; the legacy `MINIAPPS`/
  `MINIAPP-DEVELOPER-GUIDE` raw imports and the `studio-live-preview`/
  `miniapps` groups are gone. i18n is pruned from 698 to 527 keys in vi, zh and
  en (218 dead keys removed, parity checked), `activity.cli*` becomes
  `activity.node*`, and TSX/`.japp`/CLI copy is rewritten as WXML/Node/qxpkg. The
  dynamic prefixes (`new.scheme.*`, `perms.*`, `sim.permission.*`,
  `sim.inspect.*`, `sim.status.*`, `release.action.*`) and
  `preview.needsDesktop`/`preview.close` stay.
- **CI guard.** `.github/workflows/miniapp-ide.yml` gains a step that fails when
  `prepare:cli`, `detect_cli`, `run_cli`, `start_dev`, `stop_dev`, `CliInfo`,
  `CliOutput`, `DevState`, `DevLog`, `DevExit`, `.japp`, `qapp`, `TSX`, or the
  removed files/directories reappear. The Windows/macOS/Linux installer matrix
  and the `SIDECAR_BUNDLE_NODE=1` sidecar packaging are unchanged.

Evidence: IDE `typecheck` (app + sidecar) and `build:web` green; root
`pnpm typecheck` green; `pnpm test:miniapp` green (contracts 64, compiler 140,
service-runtime 106, view-runtime 55, view-web 26, harness 24 = 415); the WebView
assets were re-synced and `pnpm check:miniapp` passes (11 module roots, 2 assets).
The Rust/Tauri compile and the installers are built only by CI.

Labels: the deletion, the Rust/TS changes and the workflow guard are `VERIFIED`
for "builds" by the run below. A desktop click-through of the rewritten Studio is
`UNVERIFIED` (no Rust toolchain or Tauri window here). The installer size
reduction is `UNVERIFIED` because the CI artifacts are not downloaded and no Tauri
build ran locally; the removed resources are the only change to what ships.

CI: Studio run #142 (commit `9de2895`) is green on all 4 jobs — Typecheck and web
build (including the new guard), Build windows installer 3m44s, Build macos
installer 2m48s, Build linux installer 3m42s; run total 4m19s. Task 9 used 2m48s
of macOS minutes. M10 has used 11m10s (task 7) + 5m4s (task 8) + 2m48s (task 9)
= 19m2s so far. That closes task 9 on code, tests and build.

### 21.12 Task 10 report — M10 report and exit check

Written 2026-11-30.

**M10 exit check: PASS for code, tests and build.** Every item that needs a
phone, a live server with PostgreSQL/S3, or a Tauri window on this host is
`BLOCKED` or `UNVERIFIED`, never `PASS`. M10 is closed on the repository and CI;
device and deployment evidence stay open.

| # | Task | Result | Evidence |
|---|---|---|---|
| 1 | Technology ADR, plan and scaffold | PASS | ADR 037; §21.1–21.2; compiler `project.ts` (layout, new-project files, new-page patch) with 8 tests |
| 2 | Workspace and project model | PASS | `miniapp-project.ts` and `workspace.ts`; open/create/page/settings wired; TSX templates and qapp SDK types removed |
| 3 | Language services | PASS | WXML/WXSS/WXS grammar and markers; JS/TS/JSON workers; registry completion; compiler diagnostics as markers; `app.json` schemas |
| 4 | Build sidecar | PASS | Bundled Node runs `@qchat/miniapp-compiler`; `.qxpkg` + `view.json` + `manifest.json`; JSON diagnostics; 120 s timeout and cancel |
| 5 | Simulator | PASS (code) | Real `miniapp-view-runtime` in an iframe and `miniapp-service-runtime` in Node; routes, theme, permissions, console, host modal/toast; labelled **Simulator** |
| 6 | Inspectors | PASS (code) | Harness `tree()`/`renderStats()`/`onApi`/`onRender`/`hostEvent`; sidecar `event`/`api`/`render`/`inspect`; WXML/Data/Storage/API/Render tabs |
| 7 | Sign-in, binding and the cloud loop | PASS (code) | Rust `v1_*` commands over `reqwest` + `keyring`; deterministic source ZIP; Cloud panel; report §21.9 |
| 8 | Releases and device preview | PASS (code) | Real `dev` channel; publish/rollout/rollback/history; deep link + QR; report §21.10 |
| 9 | Legacy qapp removal | PASS | qapp lib, PreviewPanel, `prepare-cli.mjs`, bundled resources, CLI/dev Rust commands and TSX paths deleted; CI guard; report §21.11 |
| 10 | M10 report and exit check | PASS | This section |

Cross-cutting checks:

| Check | Result | Evidence |
|---|---|---|
| One build path | PASS | `sidecar/build.ts` calls `prepareAppPackageFromDirectory`/`writeUnsignedPackage` from `@qchat/miniapp-compiler`; the IDE contains no second WXML/WXSS/WXS parser |
| `/api/v1` only | PASS | No `api/miniapps` reference in `apps/miniapp-ide`; every Rust cloud command targets `/api/v1` |
| Credentials | PASS | Access token lives in Rust memory only; the refresh secret goes to the OS credential store (`keyring`, service `qchat-miniapp-studio`); persisted state holds settings plus the non-secret account label/server, never a token |
| Simulator honesty | PASS | The panel and README say **Simulator**, name the desktop runtimes and state that it is not device evidence; `sim.title` is `Simulator` in vi/zh/en |
| Legacy surface | PASS | `docs/qapp-removal.md` rows 46–49 closed; the workflow fails when a legacy path or CLI identifier returns; row 50 stays `Open` for M11 |
| Desktop click-through | UNVERIFIED | No Rust toolchain or Tauri window on this host; only CI compiles the shell |
| Installer install/launch | UNVERIFIED | CI builds the Windows/macOS/Linux installers; none was installed or launched here |
| Installer size reduction | UNVERIFIED | CI artifacts were not downloaded; the removed resources are the only packaging change |
| Phone install and deep link | BLOCKED | No Android/iOS device; the IDE produces the link and QR but cannot open them |
| Live cloud session, DB and S3 | BLOCKED | No deployed server, PostgreSQL, S3 or signer; the Rust client and panels only build |

Deviations and conflicts, all recorded:

- Task 8 found ADR 037's `dev` channel missing on the server; `dev` became a real
  fourth channel in ADR 030/037, the publish enum and both clients.
- Task 7 corrected ADR 037 to the real developer-session routes, the signed
  package download and the fact that only the account label is persisted; there
  is no `GET /developers/me` row and API-key sign-in is not offered in M10.
- Task 9 kept the legacy documentation files for M11 (row 50); the IDE docs
  panel now reads `compatibility.md`, `ARCHITECTURE.md` and `DEPLOYMENT.md`.
- ADR 037 promised an installer shrink; the code change is real, but the byte
  difference is `UNVERIFIED` without downloading a CI artifact.

Evidence run at `4c7e9d1`: IDE `typecheck` (app + sidecar) and `build:web`
green; root `pnpm typecheck` green; `pnpm test:miniapp` 415 (contracts 64,
compiler 140, service-runtime 106, view-runtime 55, view-web 26, harness 24);
`pnpm check:miniapp` green after the WebView asset sync; `pnpm test:v1` 224/224.
CI: Studio #135–#138 (task 7), #139–#140 (task 8) and #142 (task 9) all green on
4 jobs each; Server #198/#199 green for the `dev` channel. M10 used 19m2s of
macOS minutes in total.

**M10 is done on code, tests and build.** What remains is the M11 work the
specification assigns there plus every blocked evidence item: completing the
legacy removal (row 1 and row 50), migrating production apps, store/discovery
surfaces, monitoring, deployment and rollback, and all device runs. The desktop
preview link is produced; a phone opening it, a real cloud session and any
installed app remain `BLOCKED`.

## 22. M11 task plan — QChat integration and production

- **Goal:** make the mobile app the real V8.7 client. The store, detail,
  install/update, recents and cache read `/api/v1`; Mini Apps open in the new
  WebView host; telemetry and crashes use the ADR 033 ingest; and every legacy
  QApp surface — mobile, packages, server, scripts, docs and rules — is removed
  with a mechanical proof.
- **Spec rows:** the M11 milestone row (section 11) and `docs/qapp-removal.md`
  rows 1–4, 11–12, 15, 17–20, 23–25, 30, 33, 36–41, 50–53; row 54 stays
  `BLOCKED`.
- **Technology ADR:** `docs/adr/038-mobile-store-and-legacy-retirement.md`.

### 22.1 Boundaries and reuse

| Area | Decision |
|---|---|
| Mobile transport | The existing `QChatClient` session bearer is the only auth. `StoreApi` calls `/api/v1/store/*` through `QChatClient.dio`, unwraps `{data, requestId}`, maps `error.code` and never caches a store response as a message. |
| Store client | `features/miniapps_store/` owns the client, the models and the library index. The store is read-only (ADR 031); no write route is invented. |
| Installed state | The M5/M6 `MiniAppInstaller` layout stays the only writer of package bytes. `miniapps/library.json` records recents, favorites, installed/latest versions and cache metadata, written atomically. |
| Screens | `/miniApps` = discover + Installed + Updates; `/miniApps/:appId` = detail, permission disclosure, compatibility and Install/Update/Open; a library/settings surface holds cache, auto-update and uninstall. |
| Launch | Always `MiniAppHostScreen` with the installed version directory. The legacy `MiniAppRuntimeScreen` and its `MiniAppSummary` route argument are removed. |
| Permissions | Disclosed from the signed manifest (`package.permissions`); the ADR 015/032 gate stays at call time. Installation grants the declared set; no approval UI is invented. |
| Telemetry | The six ADR 033 events go to `POST /api/v1/analytics/events` with `(appId, version, sha256)`, bounded error code and duration; buffered, flushed on start/close/background, dropped on failure. Crash hooks add no stack or content. |
| Legacy mobile | `features/miniapps/` (renderer, QuickJS host, TDesign island, legacy store, API, bridge, cache, models) and the ten `qapp_*` tests are deleted; `tdesign_flutter` leaves the app. |
| Legacy packages | `packages/miniapp-framework`, the ten TSX examples, tracked `.japp` files, the legacy UI contract and its generator are deleted (task 9). |
| Server surface | `/api/miniapps/*`, the miniapp branch of `app/api/[...path]`, the review queue, the reviewer preview, `MiniAppReview`, `MiniAppPermissionRequest` and the `format`/`sdkVersion` columns go in one migration after the code stops reading them. `/api/v1` is untouched. |
| Proof | `scripts/check-legacy-removal.mjs` greps every tracked file with an explicit, reasoned allowlist and fails on anything else; `pnpm check:legacy` and `.github/workflows/legacy.yml` run it on every push and pull request; the final `git grep` is recorded in the M11 exit report (§22.15). |
| Deployment | `docs/DEPLOYMENT.md` documents the server/worker/signer/prune set, env names, migration and rollback order. Nothing is deployed; production access stays `BLOCKED`. |
| Labels | CI green is `VERIFIED` for "builds" only. A Node/Dart test is `VERIFIED` for what it runs. Device installs, store downloads, deep links and crash reports are `BLOCKED`. |

Conflicts and decisions recorded for this milestone:

- **M8 gate.** The plan said "M11 starts only after M8 passes". M8 is `PASS` on
  code, builds and the signing decision, with the iPhone run `BLOCKED`
  (report §19), so M11 starts under the phase-order exception. No device claim
  is promoted.
- **No favorites/recent route.** The legacy store had both; the `/api/v1`
  store is read-only and the spec does not add a write route. They live in the
  local index, and the UI says they are per-device.
- **Breaking legacy removal.** Deleting `/api/miniapps/*` stops an old mobile
  build. The app is the only consumer and is updated in this milestone; a shim
  would ship the retired runtime, which the specification forbids. Old
  installed QApps become unavailable rather than half-working.
- **Production apps.** Row 54 (names, owners, users, features, size) is still
  `BLOCKED` on the owner export. No migration is implemented before the
  per-app decision; the removal of the legacy tables is independent because
  `/api/v1` never wrote them.
- **Material exceptions.** `tdesign_flutter` was removed with the qapp island
  in task 8, so `apps/mobile/AGENTS.md` §7 and the root AGENTS section are gone;
  the remaining mobile sections are renumbered, and the photo picker is §7.
  `tdesign_flutter_icons` stays only as the glyph source in
  `qchat_icons.dart`, and `uses-material-design` stays only for the photo
  picker. The Material scan must stay clean.

### 22.2 M11 tasks

| # | Task | Done when | State |
|---|---|---|---|
| 1 | M11 boundaries, ADR 038 and the task plan | ADR 038 accepted; this section; register row 17 points at both new trees | Done: `docs/adr/038-mobile-store-and-legacy-retirement.md`; §22; register note updated |
| 2 | Mobile store client and models | `StoreApi` over `/api/v1/store/*` with envelope/error mapping, typed list/detail/download models and unit tests | Done: `features/miniapps_store/store_api.dart` (`StoreApi`, `StoreApp`, `StoreAppDetail`, `StoreRelease`, `StorePackage`, `StoreDownload`, `StoreLocation`, `StoreFailure`); 7 unit tests; report §22.4 |
| 3 | Store discovery screen | `MiniAppsStoreScreen` lists, searches and filters the stable store through `StoreApi`; QChat shell and design system; no legacy API call. It is built and tested but not routed yet: the `/miniApps` switch is task 6, so the app keeps the legacy screen until then | Done: `features/miniapps_store/miniapps_store_screen.dart`; 6 widget tests; report §22.5 |
| 4 | Detail, permissions and install/update | Detail screen with permission disclosure and compatibility; download → verify → install; a failure leaves the previous version installed. Launch is split into task 4b because the on-device service runtime is not wired yet | Done: `miniapps_detail_screen.dart`, `miniapp_install_service.dart`; 6 service + 7 widget tests; report §22.6 |
| 4b | On-device service host and launch | Boot the real Service Runtime for an installed version and send `view.render` through `MiniAppHostScreen`; the detail screen's Open action is wired; ADR 039. Added during task 4: the M6/M7 host modules never shipped the JS bootstrap, so a launch would render a blank page | Done: `packages/miniapp-device-host`, `assets/miniapp/service-host.js`, `miniapp_service_host.dart`, `miniapp_launcher.dart`; 14 device-host + 12 Dart host + 8 launcher tests; report §22.7 |
| 5 | Library: recent, installed, updates, cache, settings | `miniapps/library.json` index; Installed/Updates segments; uninstall, clear cache, auto-update and per-device recent/favorites copy | Done: `features/miniapps_store/miniapp_library.dart`, `miniapps_library_screen.dart`; store segments and detail/launcher wiring; 12 index + 6 library-screen + 3 store-segment tests; report §22.8 |
| 6 | Router, arguments and deep links | `/miniApps` and `/miniApps/:appId` use the new screens; `MiniAppRuntimeScreen` and the legacy route extra are gone; back stack and cold start tested | Done: `features/miniapps_store/miniapps_routes.dart`, `store_providers.dart`; `main.dart` routes `/miniApps`, `/miniApps/library`, `/miniApps/:appId`; 6 route tests; report §22.9 |
| 7 | Telemetry and crash reporting | Six events with package identity; bounded buffer/flush; `FlutterError`/zone/host crash hooks; unit tests for the payload and the drop path | Done: `miniapp_telemetry.dart`, `miniapp_crash_reporter.dart`, `miniapp_reporting.dart`; installer marker `packageSha256`; install/launch/host wiring; 14 telemetry + 8 install-service + 10 host + 8 launcher + 12 library tests; report §22.10 |
| 8 | Legacy mobile removal | `features/miniapps/` and the ten `qapp_*` tests deleted; TDesign island and `tdesign_flutter` removed; AGENTS §7 retired; Material scan clean | Done: 24 legacy files and 12 tests deleted; `tdesign_flutter` + `flutter_js` and the flutter_js Gradle workaround removed; AGENTS §7 retired and sections renumbered; `flutter analyze` clean; report §22.11 |
| 9 | Legacy packages and artifacts removal | `miniapp-framework`, ten TSX examples, `.japp` files, legacy UI contract and generator deleted; workspace and lockfile clean | Done: `packages/miniapp-framework` and `packages/miniapp-examples` deleted with ten tracked `.japp` files; UI contract + generator and four root scripts removed; workspace, lockfile and `tsconfig` excludes clean; Studio resolves its own `esbuild`; `pnpm typecheck` and `check:miniapp` pass; report §22.12 |
| 10 | Server legacy removal and migration | Legacy routes, review queue, preview, two tables and two columns removed; migration applied on code; `/api/v1` suites still green | Done: `modules/miniapps.ts`, package/preview services, legacy cookie proxy, both legacy dashboards and `/legacy` pages deleted; review/permission tables and `format`/`sdkVersion` columns dropped by `202611300001_retire_legacy_miniapp_review`; filesystem download moved to `/api/v1/blob`; `pnpm typecheck`, `pnpm test` (267) and the Next route build green; report §22.13 |
| 11 | Root cleanup and proof | Root scripts/env/docs, legacy docs, backup branch and the root AGENTS section removed; `check:legacy` green; register rows closed | Done: `scripts/check-legacy-removal.mjs` greps every tracked file (989) and allows 70 reasoned references in 46 file/token pairs; `pnpm check:legacy` and `.github/workflows/legacy.yml` run it on every push/PR; both platform guides rewritten, `docs/miniapp-ui-reference.md` deleted, ADRs 007/022/023/030/032/034/035/036/038 updated, the `docs/DEPLOYMENT.md` legacy section replaced and `README.md` refreshed; remote `backup/miniapp-webview-1e88215` deleted; register 53/54; report section 22.14 |
| 12 | Deployment notes and M11 exit check | New-runtime deployment notes (`/api/v1` worker, signer keys, `/api/v1/blob` storage, migration list); per-item `PASS`/`BLOCKED`; section 12.4 proof recorded | Done: `docs/DEPLOYMENT.md` lists server/worker/signer/prune, key rotation, the ordered migrations and the M11 upgrade/rollback path; `test:miniapp` 429/429 after a 1 s host-only `vm` bootstrap timeout; final `git grep` recorded in section 22.15 |

### 22.3 Task 1 report — boundaries, ADR 038 and the task plan

Written 2026-11-30. ADR 038 fixes the client, the folder split, the local index,
the removal order and the proof script. No code changed in this task; the
register row 17 note now names `features/miniapps_host` and
`features/miniapps_store` so the removal target is unambiguous.

The plan keeps the M9/M10 rule: a task is done when the code, tests and build it
touches are green, a device or deployment claim is never inferred, and every
session ends with a push.

### 22.4 Task 2 report — mobile store client and models

Written 2026-11-30:

- **Client.** `features/miniapps_store/store_api.dart` adds `StoreApi` over the
  authenticated `QChatClient.dio`. It calls only `GET /api/v1/store/apps`,
  `GET /api/v1/store/apps/:appId` and `GET …/download`; it unwraps the
  `{data, requestId}` envelope, encodes the app id in the path and never caches
  a response (the legacy `client.get()` cache is not used).
- **Models.** `StoreApp`, `StoreRelease`, `StorePackage`, `StoreAppDetail`,
  `StoreLocation` and `StoreDownload` mirror the server projection exactly,
  including the rollout `cohort` and the fact that `detail.version` may differ
  from `release.version`.
- **Errors.** `StoreFailure` keeps the server `error.code` and status, and maps
  Dio transport failures to `NETWORK`, `CANCELLED`, `HTTP_ERROR` or `TLS_ERROR`.
  A missing envelope or a malformed field is `INVALID_RESPONSE`, never an empty
  row: corrupt data must be visible while it is developed.
- **Download.** The signed URL is returned untouched. Fetching it is the
  caller's job with a bare client; the QChat bearer must not reach the storage
  host.

Evidence: `flutter analyze` clean for the whole app; the new
`test/miniapps_store_api_test.dart` passes 7/7 (list, detail/cohort, signed
download, `APP_NOT_FOUND`, missing envelope, malformed item, encoded app id).
The full mobile suite was not run in this task.

Labels: the parser and transport mapping are `VERIFIED` by the tests. A live
listing, a real signed download and any device rendering are `BLOCKED` on a
deployed server and a phone.

### 22.5 Task 3 report — store discovery screen

Written 2026-11-30:

- **Screen.** `features/miniapps_store/miniapps_store_screen.dart` adds
  `MiniAppsStoreScreen`, a `ConsumerStatefulWidget` that loads
  `StoreApi.list()` once and filters the result locally by search text (name,
  description, developer) and by a category chip built from the loaded apps. It
  reuses `QChatPage`, `QChatTextInput`, `QChatButton`, `QChatLoading`,
  `QChatEmptyState`, `QChatRefresh`, `QChatDots`, `QChatIcon` and the
  `miniApps*` localization keys; the card is plain `Container`/`GestureDetector`
  with the same press tint as the legacy list, so no Material widget enters the
  tree. The store search endpoint does not exist (ADR 031 keeps the store
  read-only), so filtering is local by design.
- **Injection.** `api` is optional: the route builder (task 6) leaves it null
  and the screen reads `clientProvider`; tests pass a `StoreApi` over a fake
  `HttpClientAdapter`. `onOpen` hands the `StoreApp` to the caller instead of
  pushing a route, so the screen does not own navigation yet.
- **Errors.** A `StoreFailure` renders the localized message plus the raw code
  and a Retry that re-requests; the screen never shows an empty store on a
  failed call. Pull-to-refresh re-requests and shows `QChatDots` while it runs.
- **Route.** Deliberately not routed in this task: `main.dart` still builds the
  legacy `MiniAppsScreen` for `/miniApps` until task 6 flips the router, so the
  app never shows a half-wired screen and the legacy tree stays deletable in
  one commit.

Evidence: `flutter analyze --no-pub` clean for the whole app; the Material scan
on `features/miniapps_store` is empty; `test/miniapps_store_screen_test.dart`
passes 6/6 — listing over `/api/v1/store/apps`, local search without a second
request, category chip narrow/clear, failure + code + Retry, `onOpen`, and the
empty state. Every recorded request path is asserted to stay under
`/api/v1/store/` and to contain no `miniapps` segment, which pins the "no legacy
API call" requirement to a check rather than a comment. The full mobile suite
was not run in this task.

Labels: the rendering, filtering and error paths are `VERIFIED` by widget tests
on the in-process harness. A live store on a phone, real icons over the network
and a signed-in session are `BLOCKED` on a deployed server and a device.

### 22.6 Task 4 report — detail, permission disclosure and install/update

Written 2026-11-30:

- **Detail screen.** `features/miniapps_store/miniapps_detail_screen.dart` reads
  `GET /api/v1/store/apps/:appId` and shows the icon, name, developer, category,
  description, release version, `minRuntimeVersion`, support/privacy URLs and
  every declared permission with its catalog label (an unknown id is shown
  as-is, never hidden). The action is derived from state: **Install** when no
  version is installed, **Update** when the installed version is older,
  **Installed** (plus **Open** when a launcher is supplied) when it is current,
  and **Unavailable** when the package needs a newer runtime. The compatibility
  check compares the signed manifest's `minRuntimeVersion` with
  `miniAppHostRuntimeVersion`, the same constant the installer gates on, so the
  screen cannot offer an install the installer would refuse.
- **Install pipeline.** `features/miniapps_store/miniapp_install_service.dart`
  asks the store for the signed download, fetches that URL with a **bare** Dio
  client (no interceptor, so the QChat bearer never reaches the storage host),
  enforces the 32 MB contract ceiling while streaming, compares the declared
  length and `sha256`, then calls `MiniAppInstaller.install`, which re-verifies
  the Ed25519 signature, every file hash and the runtime gate and writes the
  version atomically. The response and the signed manifest must agree on app id
  and version; a disagreement is `DOWNLOAD_MISMATCH`, not a silent install. A
  failure at any stage leaves the previous version untouched.
- **Observable stages.** `MiniAppInstallerFlow` exposes downloading → verifying
  → installing, so the screen says what is happening and the widget tests can
  assert the sequence without touching the filesystem.
- **Launch is split out as task 4b.** Reading the host modules for this task
  showed that the device host is not complete: the WebView host owns the
  document and the bridge, but nothing boots the Service Runtime — the M6 spike
  sends a fixed tree by hand, `packages/miniapp-service-runtime` is TypeScript
  for Node and the IDE, and the app ships no runtime bundle asset. Pushing
  `MiniAppHostScreen` today would show a page that never receives `view.render`,
  which is exactly the half-working frame the specification forbids. So this
  task does not ship an Open button that lies: `onOpen` is a seam, the router
  wires it in task 4b once the JS bootstrap exists (ADR 039), and the missing
  piece is recorded as task 4b instead of being hidden in a PASS.

Evidence: `flutter analyze --no-pub` clean for the whole app; the Material scan
on `features/miniapps_store` is empty; 51 scoped tests pass — the 6 new
`miniapp_install_service_test.dart` cases (install, wrong hash, short body,
wrong app id, unsigned package, failed update keeps the old version), the 7 new
`miniapps_detail_screen_test.dart` cases (facts and permission labels, stage
sequence to Installed, Update, Installed + Open, Unavailable, package failure,
download failure) and the store/API/installer/package suites they build on. The
full mobile suite was not run in this task.

Labels: the screen states, the store-hash gate and the failure paths are
`VERIFIED` by tests. A real signed download from S3, a device install, a real
`minRuntimeVersion` rejection on a phone and any launch are `BLOCKED` until the
server is deployed, a device exists and task 4b ships.

### 22.7 Task 4b report — on-device service host and launch

Written 2026-11-30. ADR 039 records the design; this section records what
shipped.

- **The missing bootstrap.** Task 4 found that the M6/M7 host modules owned the
  WebView, the bridge and the package/installer, but nothing ever evaluated the
  Service Runtime on a device. The M6 spike built a fixed tree by hand, so its
  `view.render` proved the bridge, not a Mini App.
- **The bundle.** `packages/miniapp-device-host` now packages the existing
  renderer, SDK, module loader and WXS runtime into one IIFE bundle,
  `apps/mobile/assets/miniapp/service-host.js` (185,445 bytes). It installs
  `globalThis.__qchatDeviceHost.command(json)` at protocol 1 and returns
  `{ok, messages, nextTimer, error?}`. Timers are a queue the Dart host pumps,
  storage is answered synchronously and written behind the page, and every API
  the device does not implement becomes `API_UNSUPPORTED`. The compiler and
  service-runtime packages gained pure subpath exports, so the bundle contains
  no Node adapter; `scripts/build-miniapp-device-host.mjs` generates it and
  `scripts/check-miniapp-device-host.mjs` fails CI when it is stale.
- **The Dart host.** `miniapp_service_host.dart` serializes commands, checks the
  bundle protocol, sends `boot`/`open`, forwards `view.render`, `view.theme` and
  `view.destroy` as full bridge events, applies `storage.write`, answers
  `wx.showToast` and reports the first failure with its real code. Its engine
  seam is `MiniAppJsEngine`, so the 12 new tests use a fake and never touch
  QuickJS. Android's `nativeEval` now drains `JS_ExecutePendingJob` inside the
  same deadline, so SDK promise callbacks finish before Dart reads the envelope.
- **The launch.** `miniapp_launcher.dart` resolves the installer's version
  directory, checks `install.json`, reads only `app.json`, `build/view.json` and
  `.js` files with per-file/total ceilings, loads `storage.json`, and pushes
  `MiniAppHostScreen`. The host boots on `view.ready` and disposes with the
  route. `install.json` now records the manifest `entry`, and the detail screen
  shows **Open** for an installed version (or when a caller injects `onOpen`),
  passing the installed version rather than the store's latest. Non-mobile builds
  show an explicit message instead of a view that cannot exist.
- **The host screen seam.** `onReady` now hands over a `MiniAppHostBridge`
  (send / report error / toast) and `onDispose` closes the engine before the
  platform view is torn down. The bridge is only created after `view.ready`, so
  the native host never drops an early render.

Evidence: `flutter analyze --no-pub` clean; 20 scoped Dart tests pass (12
`miniapp_service_host_test.dart`, 8 `miniapp_launcher_test.dart`) plus the
detail, installer and install-service suites (21 tests). The device-host package
typechecks and passes 14/14 tests; the bundle freshness check passes. The full
mobile suite was not run in this task.

Labels: the protocol, Dart host, file reading, storage write-behind, toast and
error paths are `VERIFIED` by tests. Real QuickJS/JavaScriptCore execution on a
phone, a real signed package install, WebView rendering, theme changes on a
device and any launch are `BLOCKED` until a phone and a deployed server exist.

### 22.8 Task 5 report — library, cache and settings

Written 2026-11-30:

- **The index.** `features/miniapps_store/miniapp_library.dart` owns
  `<support>/miniapps/library.json`, the same root the native host derives from
  `filesDir`/Application Support (ADR 011). It records per app the name, icon,
  category, developer, latest known store version, installed version,
  installed-at, last-opened-at and favorite flag, and per kept version the
  installer fingerprint, the measured directory size and the directory. The
  write is a temp file + rename, with delete + rename on Windows; a corrupt or
  missing index is rebuilt by scanning `<root>/apps/<appId>/versions/<version>/
  install.json`, and a marker whose directory names disagree is not trusted. The
  installer marker now also stores `name`, so a rescan keeps the real app name
  instead of falling back to the app id.
- **No second copy of a package.** `recordInstall` reads the installer's marker
  and measures the version directory; it never writes package bytes. Opening,
  favoriting and installing update the index at most, and `_save` serializes
  writes through a nullable chain so the first write starts in the caller's zone
  (a future created at construction inside `testWidgets` would otherwise keep
  the write in the fake-async zone).
- **Library screen.** `miniapps_library_screen.dart` shows updates, installed,
  favorites and recent rows, a per-row sheet (Open, Favorite, Uninstall), cache
  size and clear-cache, and the global auto-update switch. Every list carries
  the per-device note; an empty library offers the store. Uninstall confirms,
  deletes `<root>/apps/<appId>` and drops the entry. Clear-cache reports the
  bytes freed and keeps only the installed version, while the installer may keep
  a second one.
- **Store segments and deep wiring.** `MiniAppsStoreScreen` gained optional
  `library`, `onOpenInstalled` and `onLibrary`: with a library it shows
  Store/Installed/Updates and the app bar offers the library. The list-only test
  tree is unchanged because the segments appear only when a library is supplied.
  `MiniAppsDetailScreen` merges its detail response into the index, records an
  install and records an open through the launcher's new `onOpened` callback,
  awaited after the files load and before the route is pushed.
- **Auto-update.** It is one global setting. Enabling it or opening the library
  runs one pass bounded to ten apps, only for versions the runtime satisfies; a
  failure is recorded by code and leaves the current version installed. The
  screen reports the pass, never a silent success.
- **Widget-test seam.** `test/fake_miniapp_library.dart` is an in-memory
  `MiniAppLibrary` for `testWidgets`: the real index is plain-`test` behaviour
  (`miniapp_library_test.dart`), so the screen tests never open `library.json`
  inside the fake-async zone.

Evidence: `flutter analyze --no-pub` clean for the whole app; 33 scoped tests
pass — 12 `miniapp_library_test.dart` (atomic index, rescan/mismatch/staging,
corrupt repair, recent/favorites, merge, uninstall, clear-cache, settings,
auto-update success/skip/failure, unsafe path, byte formatting), 6
`miniapps_library_screen_test.dart`, 3 new `miniapps_store_screen_test.dart`
segments plus the 6 existing, and the detail/installer suites (15). The full
mobile suite was not run in this task.

CI for `d645d06` and `a4e8839` failed `pnpm check:miniapp` (and the Flutter
job's WebView asset step): task 4b rebuilt `packages/miniapp-view-web/dist/
qchat-view.js` but the copy shipped by `packages/qchat_miniapp_webview/assets`
was never synced. `259cd58` runs `scripts/sync-miniapp-webview-assets.mjs` and
commits the copy; the isolation, WebView-asset and device-host checks pass
locally and the Server/Studio runs for `259cd58` are green. No Dart or iOS code
changed in that fix, so it spent no macOS minutes.

Labels: the index, rescan, deletion, auto-update and screen states are
`VERIFIED` by tests. Real directory sizes on a phone, a store-backed update
download, and a launch recorded as recent are `BLOCKED` on a device and a
deployed server.

### 22.9 Task 6 report — router, arguments and deep links

Written 2026-11-30:

- **One index per process.** `features/miniapps_store/store_providers.dart`
  exposes `storeApiProvider` (the authenticated client) and
  `miniAppLibraryProvider` (a single `MiniAppLibrary`). The store, detail and
  library routes share both, so an install or favorite on one screen is visible
  on the next without two instances caching `library.json` separately.
- **Route widgets.** `features/miniapps_store/miniapps_routes.dart` holds
  `MiniAppsStoreRoute`, `MiniAppsDetailRoute` and `MiniAppsLibraryRoute`. They
  supply the callbacks the screens deliberately do not own: the store pushes
  `/miniApps/:appId` for a store or installed row and `/miniApps/library` for
  the library button; the library's Browse action pops to the store (or `go`es
  there on a cold start, where there is nothing to pop).
- **The router.** `main.dart` now maps `/miniApps` to the store, `/miniApps/
  library` to the library and `/miniApps/:appId` to the detail. Static routes
  stay before `:appId`, so `spike` and `library` are never read as app ids. The
  legacy imports (`miniapps_screen.dart`, `miniapp_runtime_screen.dart`,
  `models.dart`) left `main.dart`; the `MiniAppSummary` route extra and the
  bottom-slide `CustomTransitionPage` that wrapped the runtime are gone. The
  legacy files stay on disk only until task 8 deletes their folder.
- **Installed state on a cold start.** `MiniAppsDetailScreen._load` now reads
  the shared index before the store response, so a deep link to an app already
  installed shows **Open** instead of **Install**. The install path still
  records the result and the library, so the next detail visit agrees.
- **Opening an app.** Store rows go to the detail; the library row and the
  detail's Open action call the launcher, which reads the installed version
  directory and pushes `MiniAppHostScreen` (task 4b). No route builds a host
  page from a store model any more.

Evidence: `flutter analyze --no-pub` clean; 6 new route tests pass — cold start
on `/miniApps`, store → detail → back, cold start on `/miniApps/:appId`,
`/miniApps/library` not read as an app id, store → library → Browse back, and
an Installed/Updates row opening the detail. The full mobile suite was not run
in this task.

Labels: routing, arguments, the back stack and cold-start states are `VERIFIED`
by widget tests. Real deep links from a notification or an external intent,
and any launch on a device, are `BLOCKED` until a phone and a deployed server
exist.

### 22.10 Task 7 report — telemetry and crash reporting

Written 2026-11-30:

- **One contract, resolved conflict.** `packages/miniapp-contracts/src/
  telemetry.ts` and ADR 033 are the wire contract: `open`, `launch_success`,
  `launch_failure`, `download_failure`, `update_failure`, `runtime_error`. An
  earlier draft of ADR 038 §5 listed `app_open`, `app_close`, `page_view`,
  `api_error`, `js_error` and `crash`. Those names never reached the server;
  ADR 038 §5 now names the ADR 033 set and points at this conflict. No server
  route, contract or test was changed to match the draft.
- **Payload and buffer.** `features/miniapps_host/miniapp_telemetry.dart` maps
  one event to the strict ingest body `{appId, version, sha256, event,
  errorCode, durationMs}`, with the contract caps (32-char version, 80-char
  code, ten-minute duration). An identity is complete only when `sha256` is 64
  hex characters, so an incomplete package is never queued and cannot poison a
  batch. The buffer holds 20 events, drops the oldest, flushes in order, drops
  the remainder of a batch on the first send failure and is never persisted.
- **Sender.** `miniapp_reporting.dart` builds the buffer over the authenticated
  `QChatClient.dio` (`POST /api/v1/analytics/events`) and the crash reporter
  over `POST /api/v1/crashes`. The client owns the bearer; no token is read by
  a screen.
- **Package identity.** The installer now writes `packageSha256` (the digest of
  the exact `.qxpkg` bytes, the same value the store returns) into
  `install.json` and `MiniAppInstallResult`. `MiniAppLibraryVersion` and the
  marker rescan carry it, so an app installed before this task (no field) sends
  no telemetry until it is reinstalled; that is deliberate, because a guessed
  digest would be rejected by the server.
- **Event sites.** `MiniAppInstallService` records `download_failure` or
  `update_failure` only after `/download` named a package; the detail screen
  passes `update:` when a version is already installed and auto-update passes
  `update: true`. The launcher records `open` after the marker is read, then
  `launch_success` or `launch_failure` with the host's code. A failed launch
  before an identity exists (missing marker, unreadable files) is not reported.
- **Runtime and crash hooks.** `MiniAppServiceHost` gained `failed`,
  `failureCode` and a one-shot `onFailure`; a failure after a successful launch
  becomes `runtime_error`, and `view.error` events do too. `MiniAppCrashReporter`
  chains `FlutterError.onError` and reports zone errors with the fixed codes
  `FLUTTER_ERROR` and `ZONE_ERROR`, an empty `stack` and no exception text,
  user id or content. It is inert unless a session set an active package, and
  the launcher/session clears it on close and on dispose.
- **Process wiring.** `main()` now runs inside `runZonedGuarded` with an
  explicit `ProviderContainer` and `UncontrolledProviderScope`; the crash
  reporter is installed before `runApp`. `_QChatAppState` flushes on start, on
  `paused`/`detached` and on dispose, so a backgrounded app does not wait for a
  graceful exit.
- **Teardown.** `MiniAppServiceHost.dispose` marks itself closed first, so a
  teardown-time `_fail` cannot report a second failure; a new test pins the
  one-shot notification and the failure code.

Evidence: `flutter analyze --no-pub` clean. Tests run in this task:
`miniapp_telemetry_test.dart` (14), `miniapp_install_service_test.dart` (8),
`miniapp_service_host_test.dart` + `miniapp_installer_test.dart` (21),
`miniapp_launcher_test.dart` (8), `miniapp_library_test.dart` (12),
`miniapps_detail_screen_test.dart` (7), `miniapps_library_screen_test.dart` (6)
and `miniapps_routes_test.dart` (6). The full mobile suite was not run.

Labels: the payload, caps, buffer, drop path, crash body, install/update and
launch event sites are `VERIFIED` by unit and widget tests. Delivery to a
deployed `/api/v1` server, the crash ingest on a phone, and any real crash or
runtime-error report are `BLOCKED` on a deployed server and a real device. CI on
`b1eea5c` is green: Flutter app #349 succeeded in 11m34s (analyze, tests, debug
APK and web), Server #212 and Mini App Studio #153 succeeded on the pull
request. No iOS code changed and the iOS jobs were skipped, so this task spends
no macOS minutes. A green build is `VERIFIED` for "builds" only, not for any
device behaviour.

### 22.11 Task 8 report — legacy mobile removal

Written 2026-11-30:

- **Deleted tree.** `apps/mobile/lib/features/miniapps/` is gone: the legacy
  store (`miniapps_screen.dart`, `miniapp_api.dart`, `models.dart`), the legacy
  runtime (`miniapp_runtime_screen.dart`, `miniapp_bridge.dart`,
  `miniapp_storage.dart`, `miniapp_cache.dart`) and the whole `qapp/` renderer,
  QuickJS backend and generated contract. That is 24 files removed.
- **Deleted tests.** The ten `qapp_*` tests and the two legacy container tests
  (`miniapps_test.dart`, `miniapp_bridge_test.dart`) are gone. The new surface
  keeps its own tests: store/detail/library/routes, the installer, the service
  host, the launcher, telemetry and the library index.
- **Dependencies.** `tdesign_flutter` 1.1.0 and `flutter_js` 0.8.7 left
  `pubspec.yaml`; `flutter pub get` also dropped their now-unused transitive
  packages (`easy_refresh`, `path_drawing`, `path_parsing`). The
  `android/build.gradle.kts` workaround that pinned `flutter_js`'s Kotlin
  target is removed. `tdesign_flutter_icons` stays only as the glyph source in
  `qchat_icons.dart`, and `uses-material-design` stays only for the photo
  picker.
- **Rules.** `apps/mobile/AGENTS.md` §7 (the TDesign island) is retired; the
  photo picker becomes §7 and sticker removal §8, with every internal reference
  updated. The root `AGENTS.md` section that permitted TDesign controls is
  removed for the same reason, so both files now name exactly one Material
  exception, the photo picker.
- **Material scan.** The AGENTS scan over `apps/mobile/lib` now returns only
  comments/documentation and `lib/core/media/media_picker_native.dart`; the
  `qxColorScheme` and `colors` matches are case-insensitive false positives, not
  Material APIs.
- **Register.** `docs/qapp-removal.md` rows 1–17, 26, 31, 34 and 53 are done,
  which is 21/54. The legacy mobile surface is fully removed; rows 18–25,
  27–30, 32–33, 35–52 and 54 stay for tasks 9–12.

Evidence: `flutter analyze --no-pub` clean after the deletions and the
dependency change; `miniapps_store_screen_test.dart` + `miniapps_routes_test.dart`
(15 tests) pass, so the routed store still builds and navigates without the
deleted tree. The full mobile suite was not run.

Labels: deletion, dependency removal, rules and the routed store are `VERIFIED`
by analyze and the store/route tests. The Android Gradle build with the removed
`flutter_js` workaround is checked by CI: Flutter app #351 on `a1d198f`
succeeded in 11m36s (analyze, tests, debug APK and web), so removing the
workaround did not break the Android build. A green build is `VERIFIED` for
"builds" only; a device run remains `BLOCKED`, and no iOS code changed, so this
task spent no macOS minutes.

### 22.12 Task 9 report — legacy packages and artifacts removal

Written 2026-11-30:

- **Legacy SDK, compiler and CLI.** `packages/miniapp-framework/` is deleted:
  the TSX SDK, JSX runtime, env polyfills, protocol, compiler, CLI, tester, zip
  helper, its checked-in `dist/` and its 16 test files. It was `@mna/qchat`,
  the generator of `.japp` builds. The replacement chain is
  `miniapp-compiler` (build), `miniapp-service-runtime` (engine) and
  `miniapp-view-runtime` / `miniapp-view-web` (view).
- **Legacy examples.** `packages/miniapp-examples/` is deleted: the eight TSX
  samples plus `counter` and `shell`, with the ten tracked `dist/*.japp`
  artifacts and their assets. The samples have no production users; the new
  samples are `miniapp-examples-v2/qchat-hello` and `qchat-notes`. The register
  rows 21 and 22 (`counter`, `shell`) were already replaced at M6/M7 and close
  here with the folder.
- **Legacy UI contract.** `packages/contracts/miniapp-ui.contract.json`,
  `generate-miniapp-ui.mjs` and its `.d.mts` types are deleted. The component
  registry now lives in `miniapp-contracts`; nothing generates the Dart, TS and
  Monaco files from the old JSON.
- **Root scripts.** `qapp`, `test:qapp`, `contract:generate` and
  `contract:check` left `package.json`. `check:miniapp`, `test:miniapp` and
  `build:miniapp-host` stay, because they cover the new packages.
- **Workspace and typecheck.** `packages/miniapp-framework` left
  `pnpm-workspace.yaml`; the two `exclude` entries that only silenced the
  deleted package and examples left `tsconfig.json`; `pnpm install
  --lockfile-only` rewrote `pnpm-lock.yaml` without either importer and the
  lockfile no longer contains `miniapp-framework`, `miniapp-examples` or any
  transitive of the old SDK.
- **Studio sidecar.** `apps/miniapp-ide/scripts/prepare-sidecar.mjs` used the
  legacy framework folder to resolve `esbuild`. It now declares its own
  `esbuild: 0.27.7` devDependency and resolves from the IDE folder, the
  device-host and view-web packages, then the repo root.
- **Kept for task 10.** `packages/contracts/index.ts` and
  `packages/contracts/miniapps.ts` stay because the legacy server module and
  `tests/miniapps.test.ts` still import them; task 10 removes both sides
  together. `apps/developer/dashboard.tsx` still advertises `@mna/qchat` and is
  cleaned in task 11.

Evidence: `pnpm typecheck` (`tsc --noEmit`) passes with no framework importer
left; `pnpm check:miniapp` passes the isolation, WebView-asset and service-host
checks; `pnpm --filter @qchat/miniapp-ide prepare:sidecar` bundles
`build.mjs` (153 KB), `simulate.mjs` (253 KB) and `source.mjs` (11 KB) with no
framework path. `pnpm install --lockfile-only` is clean and the lockfile has no
legacy importer.

Labels: the deletions, the workspace/lockfile/`tsconfig` cleanup, the root
script removal and the sidecar resolution are `VERIFIED` by the lockfile, the
typecheck, `check:miniapp` and a real sidecar bundle. CI on `2fc73b3` is green:
Server #214 succeeded in 2m44s, Mini App Studio #155 in 5m45s and Flutter app
#353 in 12m26s, so every package builds against the new lockfile. A green build
is `VERIFIED` for "builds" only; a device run and a real Studio packaging flow
are `BLOCKED` on a device and a deployed server. No iOS code changed, so this
task spent no macOS minutes.

### 22.13 Task 10 report — server legacy removal and migration

Written 2026-11-30:

- **Module and routes.** `apps/server/src/modules/miniapps.ts` (the store,
  developer, review, release and upload surface) is deleted. The
  `case "miniapps"` arm left `src/services/api.ts`, the admin
  `miniapps/review`/`miniapps`/`versions/:id/decision`/`apps/:id/:action`/
  `permissions/:id` branches are gone, and the two dashboard counters that read
  the review tables were removed. The catch-all
  `app/api/[...path]/route.ts` is now only the legacy chat CORS wrapper: the
  upload, blob and preview branches and the `X-QChat-Key` header are gone. A
  request to `/api/miniapps/*` now returns `404`.
- **Services.** `miniapp-package.ts` (the `.japp` inspector) and
  `miniapp-preview.ts` (the reviewer token and raw preview) are deleted with
  their test. `miniapp-storage.ts` keeps the shared S3/filesystem adapter,
  `deleteBuild` (so deleting a developer account still clears legacy objects)
  and the HMAC helpers; `putBuild`, `readBuild`, `buildSize` and
  `buildLocation` are gone. The filesystem download URL is now
  `/api/v1/blob`, served by `app/api/v1/blob/route.ts`, which reads only
  `artifacts/…qxpkg` keys.
- **Dashboards and proxy.** `apps/developer/dashboard.tsx`,
  `apps/admin/dashboard.tsx`, `app/developer/legacy/page.tsx`,
  `app/admin/legacy/page.tsx` and the legacy
  `app/api/developer/[...path]/route.ts` cookie proxy are deleted. The v1
  centers at `/developer` and `/admin` and their `app/api/*/v1/[...path]`
  proxies are the only dashboards; the old screens had no other consumer.
- **Schema.** `MiniAppReview` and `MiniAppPermissionRequest` models and their
  relations are removed, along with `MiniAppVersion.format` and
  `MiniAppVersion.sdkVersion`. The migration is
  `apps/server/prisma/migrations/202611300001_retire_legacy_miniapp_review/`,
  and the two historical qapp-format migrations stay untouched as the section
  12.3 exception. `MiniApp` stays the shared registry (`/api/v1` reads and
  writes it) and `MiniAppAnalyticsEvent` stays the ingest table; the other
  legacy rows keep historical data and no code writes them.
- **Contracts and tests.** `packages/contracts/miniapps.ts`,
  `tests/miniapps.test.ts` and `scripts/miniapps-smoke.mjs` are deleted. The
  generic ZIP hardening tests moved to `tests/zip.test.ts` (traversal,
  duplicates, encryption, symlinks, file types, CRC, size caps and the inflate
  bomb) so the `/api/v1` source upload keeps that coverage. A signed-link test
  at `/api/v1/blob` was added to `tests/v1-packages.test.ts`, and the source
  isolation test now asserts artefacts cannot be written under a source key.
- **Docs.** `docs/adr/028-immutable-packages.md` now names `/api/v1/blob`.
  `docs/qapp-removal.md` closes rows 27–45; the remaining open rows are 50
  (legacy docs), 51 (root env/deployment copy), 52 (backup branch) and 54
  (production apps, `BLOCKED`). `docs/DEPLOYMENT.md`, the legacy docs and the
  ADR "until M11" notes are task 11/12 work.

Evidence: `pnpm db:generate` clean; `pnpm typecheck` clean; `pnpm test` 267
tests pass, 0 fail (the v1 suites plus the new `tests/zip.test.ts`); `pnpm
check:miniapp` green; `pnpm build` compiled every route including
`/api/v1/blob` and only stopped at Next's security-vulnerability nudge (the
security upgrade was declined earlier, so it was not run).

Labels: the deletion, the schema/migration, the storage move and the test
movement are `VERIFIED` by the typecheck, the 267-test run and the compiled
Next route table. Applying the migration to a live PostgreSQL, the deployed
server and the removed legacy routes' 404 behaviour on a deployed host are
`BLOCKED` on production access. A real file download through
`/api/v1/blob` on a filesystem host is `UNVERIFIED` until a deployed run; S3
presigning is unchanged. CI on `486cc5a` is green: Server #215 succeeded in
2m40s, Mini App Studio #156 in 5m30s and Flutter app #354 in 21m15s (analyze,
tests, debug APK and web). No iOS code changed, so this task expects no macOS
minutes.






### 22.14 Task 11 report - root cleanup and mechanical proof

Written 2026-11-30.

- **Check script.** `scripts/check-legacy-removal.mjs` greps every tracked file
  for the identifiers in `docs/qapp-removal.md`: `qapp`, `.japp`,
  `@mna/qchat`, `FlutterJsQappRuntime`, `__qchatNative`,
  `MiniAppRuntimeScreen`, `features/miniapps/`, `/api/miniapps`,
  `miniapp-framework`, `miniapp-examples` (excluding the current
  `-v2` package), `miniapp-ui.contract.json`, `miniapp-ui-reference`,
  `generate-miniapp-ui`, `MiniAppReview`, `MiniAppPermissionRequest`,
  `miniapps-smoke`, `prepare-cli.mjs`, `qchat-sdk.generated.ts` and
  `miniapp-preview`.
- **Allowlist.** The script exits non-zero with the file, line, matched token
  and a reason. ADRs, the audit, the register, `docs/compatibility.md`,
  `STATUS.md` and applied migrations are excluded as historical records. A
  current file that must name a removed item is listed in `ALLOW` with the
  exact tokens it may contain and why; a token not listed for that file still
  fails, and an entry whose file no longer matches fails too. Current result:
  989 tracked files scanned, 70 allowlisted references in 46 file/token pairs.
- **CI.** `package.json` has `check:legacy`; `.github/workflows/legacy.yml`
  runs `node scripts/check-legacy-removal.mjs` on every push and pull request
  with no path filter, so a mobile-only, Studio-only or docs-only change cannot
  skip the guard. The job needs only the preinstalled Node and the checkout.
- **Branch.** `git push origin --delete backup/miniapp-webview-1e88215`
  deleted the earlier WebView branch; `git ls-remote --heads origin` now shows
  only `feat/miniapp-webview`, which is left untouched because it may hold
  user work.
- **Docs and root files.** `docs/MINIAPPS.md` and
  `docs/MINIAPP-DEVELOPER-GUIDE.md` are rewritten in English for the
  WXML/`.qxpkg` platform and defer to `docs/compatibility.md` and
  `packages/miniapp-contracts` for exact status. `docs/miniapp-ui-reference.md`
  is deleted; `docs/compatibility.md` Part 2 is a short "no longer exists"
  note; ADRs 007, 022, 023, 030, 032, 034, 035, 036 and 038 now describe the
  removal in the past tense. The `docs/DEPLOYMENT.md` Mini App section now
  documents `.qxpkg` artifacts, `/api/v1/blob`, the migration list and the
  backup rule, and `README.md` names the QChat design system and the current
  Studio. `.env.example` has only the two live variables and both AGENTS files
  keep only the photo-picker exception.
- **Register.** Rows 50 (legacy documentation), 51 (root scripts and env) and
  52 (earlier WebView branch) are `Done`; the total is 53/54 with row 54
  `Blocked` on the owner-supplied production export.

Evidence: the negative probe (adding `features/miniapps/` to a tracked file)
failed with the file and line, and removing it returned the green result above;
`pnpm check:legacy` and `node scripts/check-legacy-removal.mjs` agree;
`git diff --check` is clean. No iOS code changed, so this task expects no macOS
minutes.

Labels: the script, allowlist, workflow file and documentation are
`VERIFIED` for the tracked files they scan and the commands that ran. CI on
`6715d52`: Legacy guard #1 (push) and #2 (pull request) succeeded in about 10 s
each, Server #216 in 3m14s and Mini App Studio #157 in 5m13s; Flutter app #355
was still running when this report was written. The guard run is `VERIFIED` for
"the guard ran", never device evidence. Legacy rows or objects that may still
exist in the production database and object store are `BLOCKED` on the owner
export (row 54).

### 22.15 Task 12 report - deployment notes and the M11 exit check

Written 2026-11-30.

- **Deployment notes.** `docs/DEPLOYMENT.md` now lists the four processes
  (server, worker, signer, prune) with their commands, the worker and signer
  environments, the `artifacts/<appId>/<buildId>/<sha256>.qxpkg` and
  `sources/` key layout, the HMAC-signed `/api/v1/blob` fallback, the ordered
  migration list and an "Upgrade to the M11 shape" section: back up PostgreSQL
  and storage, apply `202611300001_retire_legacy_miniapp_review`, deploy, keep
  the worker, signer and prune job running, and roll back image and database
  together. The old `.japp` section is gone; objects under the older
  `miniapps/<appId>/<uuid>` prefix are kept for the owner export (row 54).
- **Test reliability.** The first full `test:miniapp` run flaked once: the Node
  engine's global-pruning bootstrap used a 100 ms `vm` timeout, and a cold,
  loaded run exceeded it. `packages/miniapp-service-runtime/src/node-engine.ts`
  now allows 1 s for that host-only script; Mini App code keeps its own limits.
  The rerun is 429/429 with no failure.
- **Final proof.** `pnpm check:legacy` scans 989 tracked files and reports 70
  references, all inside 14 allowlisted files. A plain `git grep` with the
  register identifiers and the documented exclusions (`docs/adr/**`,
  `docs/audit/**`, the register, `docs/compatibility.md`, `STATUS.md` and
  applied migrations) returns the same set:
  - guards: `.github/workflows/legacy.yml`,
    `.github/workflows/miniapp-ide.yml`,
    `scripts/check-miniapp-isolation.mjs`, `scripts/check-legacy-removal.mjs`;
  - comments that record the removal: `apps/server/prisma/schema.prisma`,
    `apps/server/src/modules/v1/versions/store.ts`,
    `apps/server/src/modules/v1/permissions/store.ts`,
    `apps/server/src/services/miniapp-storage.ts`,
    `packages/miniapp-service-runtime/src/index.ts`,
    `docs/security/threat-model.md`;
  - "removed / not supported" statements in `docs/MINIAPPS.md` and
    `docs/MINIAPP-DEVELOPER-GUIDE.md`;
  - tests that assert a removed path is rejected: `tests/v1-projects.test.ts`
    and `tests/zip.test.ts`.

  No route, import, dependency, script name or package name matches. The
  negative probe (adding `features/miniapps/` to a tracked file) fails the
  script with the file and line.

### M11 exit check

| Task | Result | Evidence |
|---|---|---|
| 1 | PASS | ADR 038, the boundary table and the task plan in section 22 |
| 2 | PASS | `StoreApi` over `/api/v1/store/*`; 7 unit tests; report 22.4 |
| 3 | PASS | Store screen over `StoreApi`; 6 widget tests; report 22.5 |
| 4 | PASS | Detail, permissions, download/verify/install; 6 service + 7 widget tests; report 22.6 |
| 4b | PASS | On-device service host and launch; 14 device-host + 12 Dart + 8 launcher tests; report 22.7 |
| 5 | PASS | `library.json` index, Installed/Updates, cache, uninstall; 12 + 6 + 3 tests; report 22.8 |
| 6 | PASS | `/miniApps`, `/miniApps/library`, `/miniApps/:appId`; 6 route tests; report 22.9 |
| 7 | PASS | Six telemetry events, bounded buffer, crash hooks; 14 + 8 + 10 + 8 + 12 tests; report 22.10 |
| 8 | PASS | Legacy mobile tree, tests, TDesign island and dependency deleted; `flutter analyze` clean; report 22.11 |
| 9 | PASS | Legacy SDK, ten examples, `.japp` files, UI contract and generator deleted; report 22.12 |
| 10 | PASS | Legacy server surface, review tables/columns and dashboards deleted; migration on code; report 22.13 |
| 11 | PASS | `check:legacy` plus `legacy.yml`; register 53/54; report 22.14 |
| 12 | PASS | This report and `docs/DEPLOYMENT.md` |

Cross-cutting checks:

| Check | Result | Evidence |
|---|---|---|
| One client for the store | PASS | `StoreApi` uses `QChatClient.dio`; `check:legacy` finds no legacy API call |
| Store is read-only | PASS | No write route is invented; the five routes are list, detail, download, permissions and analytics |
| Install atomicity | PASS | The installer verifies signature, hashes and runtime gate before replacing bytes; interrupted install leaves the previous version |
| Download provenance | PASS | Signed URL fetched with a bare client; response and manifest must agree (`DOWNLOAD_MISMATCH`) |
| `qxColorScheme` ownership | PASS (code) | Theme contracts and host tests; a fixed-theme page rejects a host theme event; device rendering `BLOCKED` |
| Telemetry and crash body | PASS | Six events, bounded buffer, fixed codes, empty stack, no user content; delivery `BLOCKED` |
| Material rule | PASS (analyze) | `flutter analyze` clean; the only Material import is the photo picker wrapper; device rendering `BLOCKED` |
| Legacy removal | PASS | Register 53/54; `check:legacy` green; row 54 `BLOCKED` |
| Builds | PASS | Server #215/#216, Studio #156/#157, Flutter #354; Legacy guard #1/#2 |
| Store live calls and installs on a phone | BLOCKED | No device and no deployed server |
| Deep link and cold start on a phone | BLOCKED | No device |
| Device APIs beyond `wx.showToast` | BLOCKED | Device adapters not shipped (ADR 039) |
| Telemetry/crash delivery on a phone | BLOCKED | No device and no deployed ingest |
| PostgreSQL, Redis, S3, worker, signer and migration application | BLOCKED | No production access |
| Production Mini App migration (row 54) | BLOCKED | Owner export not supplied |

Deviations and conflicts, all recorded:

- Task 4b was added during the milestone: the earlier host modules never shipped
  the JS bootstrap, so a launch would have rendered a blank page.
- Removing `/api/miniapps/*` is an accepted breaking change with no shim
  (ADR 007/022, task 10). `miniapps` stays an `ADMIN_SECTIONS` name because the
  `/api/v1/admin/*` routes gate on it.
- `MiniAppVersion`, `MiniAppRelease` and the legacy analytics rows keep
  historical data that no current code writes; only the review tables and the
  two obsolete columns were dropped.
- The Node engine's host-only bootstrap timeout was raised from 100 ms to 1 s
  after one flake; Mini App script limits are unchanged.

Evidence at this commit: `pnpm typecheck` clean; `pnpm test` 267 pass, 0 fail;
`pnpm test:miniapp` 429 pass (contracts 64, compiler 140, service runtime 106,
view runtime 55, view web 26, device host 14, harness 24); `pnpm check:miniapp`
green (isolation 11 roots, WebView assets 2 files, service-host 185445 bytes);
`pnpm check:legacy` green (989 files, 70 references, 46 file/token pairs);
`flutter analyze` finds no issues. The server image build is covered by CI
(Server #215/#216 green) and was last run locally in task 10, which compiled
every route and stopped only at Next's security-vulnerability nudge. No iOS
code changed in M11, so the milestone spends no macOS minutes.

**M11 is done on code, tests and build.** The project definition of done is
therefore complete for everything that can be built here. Every real-device
item, the production database/object-store migration and the owner-supplied
export remain `BLOCKED`; a green CI build is `VERIFIED` for "builds" only, not
for a phone.

### 22.16 Production deployment - 2026-11-30

Written 2026-11-30.

The owner supplied SSH access to the VPS (`ubuntu@18.138.228.21`, `/opt/qchat`)
and asked for the server to be updated. It was running `d12d80b`
(`qchat-backend:20261126-d12d80b`) on branch `main`; it now runs the M11 code.

**What was deployed**

- Commit `dd118c1` (the M11 tree), then `f06d03e` (worker, signer and prune in
  `infra/compose.vps.yaml`) and `d97c058` (the image install layer). The running
  image is `qchat-backend:20261130-d97c058` and `QCHAT_VERSION=20261130-d97c058`.
  The checkout is then advanced to `353a97c` (docs) and `bb7db65` (gateway
  resolver); neither changes the image.
- Nine migrations were applied in order, ending with
  `202611300001_retire_legacy_miniapp_review`. `prisma migrate status` reports
  "Database schema is up to date".
- The destructive part of that migration ran on production: `MiniAppReview` and
  `MiniAppPermissionRequest` are dropped and `MiniAppVersion` no longer has
  `format` or `sdkVersion`. Every row that existed is inside the dump below.

**Backups taken before the migration**

- `/opt/qchat/backups/qchat-20261130-222003-pre-dd118c1.dump` (273 KB,
  `pg_restore --list` reads 261 entries) and a copy at
  `%TEMP%\\opencode\\vps-backups\\qchat-20261130-222003-pre-dd118c1.dump` on the
  operator machine.
- `qchat_media-20261130-222003.tgz` (110 MB), `qchat_miniapps-20261130-222003.tgz`
  (the volume is empty because artifacts go to S3).
- `.env.bak-20261130-222003-before-dd118c1`; the previous image
  `qchat-backend:20261126-d12d80b` was kept for an image rollback.

**New processes**

- `signer` and `worker` are now compose services; `prune` is a `tools`-profile
  one-shot job run by the host crontab at 03:15 daily.
- The signer holds `prod-1` as its active key on the `signerkeys` volume
  (`/var/lib/qchat/signer/keys.json`, mode 0600, uid 1000). Public key:
  `MCowBQYDK2VwAyEA6qn4H6D5HfPE2LnkdhkQUFnrf6AwLBCDxloTWSDOkC0=`. This is the key a
  host trust store must pin; `MINIAPP_SIGNER_TOKEN` was generated on the server
  and lives only in `/opt/qchat/.env`.
- `/tmp/opencode` note: the token is not in git, not in this file and not in the
  agent log.

**Evidence from the running server**

| Check | Result |
|---|---|
| `GET /api/health` | 200 `{"ok":true}` |
| `GET /developer`, `GET /admin` | 200 |
| `GET /api/miniapps` | 401 `UNAUTHORIZED`, byte-identical to an unknown `/api/*` path, so no legacy handler exists |
| `GET /api/v1/store/apps` without a session | 401 with `{'error':{'code':'UNAUTHORIZED'},'requestId':...}` |
| `infra/smoke-test.mjs` in the server container | PASS on HTTPS/DB/Redis, registration and login, friendship and chat plus WebSocket delivery, private media upload and access denial, avatars/unread/history clearing/forwarding/dissolution, moments visibility, admin authorization and session revocation; temporary rows removed |
| `prisma migrate status` | up to date |
| signer `GET /health` | `{"ok":true,"activeKeyId":"prod-1"}` |
| signer `GET /internal/keys` | one `ACTIVE` key `prod-1` with its public key |
| signer `POST /internal/sign` | `{'status':200,'keyId':'prod-1','algorithm':'Ed25519','signatureVerified':true}` (signature checked with `crypto.verify`) |
| worker log | `signing through http://signer:4310`, `started (timeout 120000 ms, queue redis://redis:6379)` |
| prune run | `{"analytics":0,"crashes":0}` with the 90/180 day cutoffs |
| containers | `server` healthy, `realtime`, `signer` and `worker` up, `postgres` and `redis` healthy, `storage` up |

**Defect found and fixed in this deployment**

The image installed only `apps/server` and `apps/realtime` manifests before
`pnpm install`, so the workspace links for `@qchat/miniapp-compiler`,
`@qchat/miniapp-contracts` and `@qchat/miniapp-view-runtime` never existed. The
API does not import them, so `next build` and every earlier deploy passed, but
the new worker died with `MODULE_NOT_FOUND` on `packages/miniapp-compiler/src/package.ts`.
`infra/docker/Dockerfile` now copies those three manifests into the install
layer (`d97c058`), and the worker starts.

**502 on the public site after the redeploy**

`https://chat.nguyenphuquyet.online/` and `/api/health` returned 502 while
`server` was healthy and answered 200 inside its own container. Cause: classic
nginx behaviour. `proxy_pass http://server:3000` resolves the name once at
startup and caches that address. The retag recreate (`d97c058`) gave the
`server` container a new address on the compose network, the gateway kept
pointing at the old one, and the host's Nginx Proxy Manager could not reach the
gateway for those routes. `docker compose restart gateway` restored 200
immediately, which confirmed the diagnosis but was only a workaround: every
future `up -d` recreate would hit it again.

The permanent fix is `bb7db65` in `infra/nginx/vps.conf`:

```nginx
resolver 127.0.0.11 valid=10s ipv6=off;

location / {
  set $qchat_api http://server:3000;
  proxy_pass $qchat_api;
  ...
}
```

`127.0.0.11` is Docker's embedded DNS. A variable `proxy_pass` with a
`resolver` makes nginx resolve at request time and re-resolve after the 10 s
TTL, so a recreated container is picked up without touching the gateway. The
`socket.io` and `qchat-private` (S3) locations got the same treatment, and both
keep their original `Host` header and upgrade/buffering settings.

Validation on the VPS: `nginx -t` in a throwaway `nginx:1.28-alpine` container
passed, the gateway was force-recreated (bind-mounted config is not reloaded by
`up -d`), and then:

| Check | Result |
|---|---|
| `GET /` and `GET /api/health` | 200, body `{"ok":true}` |
| `GET /socket.io/?EIO=4&transport=polling` | 400 `{"code":0,"message":"Transport unknown"}` from the realtime app, so the upgrade path reaches it |
| `GET /qchat-private/` | 403 `AccessDenied` XML from RustFS, so signed S3 routing still works |
| `infra/smoke-test.mjs` | PASS on all six groups again after the gateway change |
| server container force-recreated without touching the gateway | 200 on `/` and `/api/health` |

A container that keeps the same address does not even exercise the resolver;
the last row is the evidence that the workaround is gone. `docs/DEPLOYMENT.md`
no longer tells an operator to restart the gateway.

**Labels**

- `VERIFIED`: the migration list and the applied schema, the public endpoints
  above, the smoke test, the signer key and a verified signature, the worker
  process starting and connecting to Redis and the signer, and the prune run.
- `VERIFIED` for "the platform runs": the API, realtime and the Mini App build
  and signing processes are live on the VPS.
- `UNVERIFIED`: nothing exercised the Mini App *user* flow on production. There
  are zero `Developer`, `MiniAppProject` and `MiniAppBuild` rows, and the
  Developer Center has no self-signup route, so the first developer account, the
  first uploaded project, the first build, the first release and a mobile
  install from the store all require an owner upload. They were not run.
- `BLOCKED`: the mobile app is not rebuilt against this server, no phone ran it,
  and the iOS/Android device evidence is unchanged.
- Historical `MiniApp`, `MiniAppVersion` (4 rows), `MiniAppRelease` (4 rows),
  `MiniAppApiKey`, `MiniAppMember`, `UserFavoriteMiniApp`,
  `UserRecentMiniApp` and `MiniAppAnalyticsEvent` rows are untouched, and the
  `miniapps/mp_*/<uuid>.japp` objects are still in the `qchat-private` bucket
  (register row 54 stays `Blocked`).

**Rollback**

`git push origin d12d80b:main` only reverts the code. A real rollback restores
the dump above and runs `QCHAT_VERSION=20261126-d12d80b` again, because the
migration dropped two tables.

**CI on `main` for `dd118c1`**

Legacy guard #9 (9 s), Server #220 (3m44s) and Flutter app #359 (13m30s) passed.
Mini App Studio #161 failed after 19m22s without a code error: Linux and Windows
installers were produced and uploaded, then the macOS job was never acquired by
a runner ("The job was not acquired by Runner of type hosted even after multiple
attempts", with GitHub's own notice about macOS arm64 capacity) and the workflow
page also shows an Actions "Internal server error" with a correlation ID. That
is runner provisioning, not this tree; the same workflow passed on this branch
(Studio #156-#159) and produced the two artifacts above.

### 22.17 Production Mini App store - four defects and a published test app

Written 2026-11-30, after the M11 deployment in §22.16.

The owner reported that Mini Apps on the iOS app showed `HTTP_ERROR` against the
production server and asked for a real app to be published. Nothing was wrong
with the store data itself: the production database had no `Developer` row, no
project and no build, because four separate defects stood between a developer
and a working store. Each one is proven below with the request that failed.

**Defect 1 - the mobile client asked for `/api/api/v1/...`**

`QChatClient.dio.baseUrl` already ends in `/api`, and `StoreApi.prefix` was
`/api/v1`, so every store request went to `/api/api/v1/store/apps`. That path
matches no route, falls through to the legacy catch-all, and the gateway
answered `401 {"error":"UNAUTHORIZED"}`; `store_api.dart` turns any
`badResponse` into the string `HTTP_ERROR`, which is what the screen showed. The
same mistake hid in telemetry and crash reporting. `138f42d` keeps every path
relative to the client's base (`/v1`, `/v1/analytics/events`, `/v1/crashes`) and
the tests now build their Dio with a base URL that ends in `/api`, so the test
assertion is the real join. `b1651a1` did the same for the installer fixture,
whose expectation had been written against a base URL without `/api`.

**Defect 2 - `MiniApp.developerId` referenced `User`, not `Developer`**

`POST /api/v1/apps` answered `404 {"error":{"code":"NOT_FOUND"}}` on production
and `GET /api/v1/apps` answered `200 {"items":[]}`. Every `/api/v1` module
scopes an app by `MiniApp.developerId` and writes the id of the caller's
`Developer` account (`resolveAppCaller` -> `identity.developer.id`, ADR 024),
but the column had a foreign key to `User`, so Prisma raised `P2003`, which the
router maps to 404. Reads filtered by a `Developer` id that no row carried, which
is why the list was empty instead of failing. The M9 in-memory stores could not
see this: only PostgreSQL enforces it.

`8f40adf` points the relation at `Developer` (`Developer.apps MiniApp[]`, no
`User.miniApps`) and adds `202611300002_miniapp_owner_developer`. The migration
creates the missing developer account and its `OWNER` membership for every
existing app owner, rewrites `developerId`, and moves the foreign key. The
admin queries that counted a user's apps moved to `developer: { userId }`.

The first dry-run failed, and that was the point of running it: the `UPDATE`
wrote a `Developer` id while the old `User` key was still attached, so the
statement was rejected. `0b61674` drops the key before the rewrite and re-adds
it afterwards. The second dry-run, inside `BEGIN ... ROLLBACK`, reported
`UPDATE 2`, both apps on `b5a8f165-...`, and zero rows left pointing at a user id.

**Defect 3 - the public Next route never exported `PUT`**

With defect 2 fixed, `PUT /api/v1/projects/:id/source` still answered an empty
`405`. `apps/server/app/api/[...path]/route.ts` exported `GET`, `POST`, `PATCH`,
`DELETE` and `OPTIONS` only, and Next answers a method that a route file does
not export before the handler runs. Every unit test passed because they call the
router directly. `6b8fdcf` exports `PUT` and adds `PUT` to the CORS
allow-methods; `tests/v1-route-methods.test.ts` reads the `/api/v1` modules,
collects every `method: "X"` they declare, and fails unless the public,
Developer Center and admin route files each export it. The guard was checked
against the previous file (`0b61674` did not export `PUT`) and passes on the fix.

Note that the Developer Center proxy already exported `PUT`, so an upload from
the console worked while the public API could not: the owner published
`qchat.hello` from a browser session during this deployment (audit seq 3-6,
`project.source`, `build.create`, `release.publish`, 16:23-16:26 UTC).

**Defect 4 - the mobile trust store was empty**

`miniAppTrustedPackageKeys` was `{}` with the comment "empty until the signing
service issues the production key", so a downloaded package would have failed
with `PACKAGE_SIGNATURE_INVALID` on any device even after the three fixes. The
signer has held `prod-1` since §22.16, so the key is now pinned:

```dart
const miniAppTrustedPackageKeys = <String, String>{
  'prod-1': 'MCowBQYDK2VwAyEA6qn4H6D5HfPE2LnkdhkQUFnrf6AwLBCDxloTWSDOkC0=',
};
```

`miniapp_package_test.dart` asserts the store pins exactly that key and still
refuses a package signed with an unknown `keyId`.

**Deployed**

Backup first: `/opt/qchat/backups/qchat-20261130T161701Z.sql.gz` (187 KB,
`pg_dump` plain SQL) and a copy in `%TEMP%\opencode\vps-backups\`. The checkout
was moved to `6b8fdcf` and the image rebuilt as `qchat-backend:20261130-6b8fdcf`
(`QCHAT_VERSION=20261130-6b8fdcf`). The `migrate` service applied
`202611300002_miniapp_owner_developer`; `prisma migrate status` reports 31
migrations and "Database schema is up to date". The VPS checkout fetches from
the `github` remote: its `origin` still points at the retired `QChat-1`
repository, so `git merge --ff-only origin/main` fails there.

**Published test app**

| Field | Value |
|---|---|
| app | `qchat.hello`, "QChat Hello", category `tools` |
| owner | `quyetguic@gmail.com` through developer account `b5a8f165-970b-4c83-9519-0d3fc3be9e79` |
| project | slug `hello`, source revision 3 (5,229-byte archive) |
| builds | `1.0.0` (owner's console) and `1.0.1` (deployment check), both `SUCCEEDED` on attempt 1 |
| release | channel `stable`, `1.0.1`, rollout 100%, `1.0.0` kept as `previousVersion` |
| package | 6,500 bytes, signed `prod-1`, entry `pages/index/index`, 2 pages, 11 declared permissions |

**Evidence from the running server**

| Check | Result |
|---|---|
| `GET /api/v1/apps` as the owner | 200 with `qchat.hello` and the two legacy `mp_*` apps |
| `POST /api/v1/apps` | 200 (was 404) |
| `PUT /api/v1/projects/:id/source` | 200, revision 3 (was an empty 405) |
| `POST /api/v1/projects/:id/builds` | 200, `QUEUED` -> `SUCCEEDED`, `attempts: 1` |
| `POST /api/v1/apps/qchat.hello/releases` | 200, stable `1.0.1`, rollout 100 |
| `GET /api/v1/store/apps` | 200, lists `QChat Hello 1.0.1 [tools]` |
| `GET /api/v1/store/apps/qchat.hello` | 200, `channel=stable`, entry `pages/index/index`, 2 pages, 11 permissions |
| `GET /api/v1/store/apps/qchat.hello/download` | 200, `1.0.1`, 6,500 bytes, `prod-1` |
| fetching the signed URL and hashing it | 200, 6,500 bytes, sha256 matches the download record |
| `GET /api/v1/store/apps` anonymously | 401, so the store still needs a session |
| `GET /api/health` | 200 |
| `prisma migrate status` | up to date (31 migrations) |
| containers | `server` healthy, `realtime`, `signer`, `worker` up, `gateway`, `postgres`, `redis`, `storage` up |

**Labels**

- `VERIFIED`: the three server defects are fixed and the whole publish path
  (create app, upload source, build, sign, release, list, detail, download,
  byte-level sha256) ran on production.
- `VERIFIED`: `138f42d`, `b1651a1`, `8f40adf`, `0b61674` and `6b8fdcf` pass
  `pnpm typecheck`, `pnpm test` (270/270) and `check:legacy`, and
  `flutter analyze` plus the targeted mobile suites pass.
- `UNVERIFIED`: no phone ran any of this. The installed iOS binary is older than
  `138f42d` and still asks for `/api/api/v1/store/apps`, so the owner will keep
  seeing `HTTP_ERROR` until the app is rebuilt and installed; the pinned key is
  in the same tree. Android is untested by the owner.
- `BLOCKED`: real-device evidence for iOS and Android, and the 4.7.2 submission,
  for the reasons in §22.16.
- The two legacy `mp_*` apps are still `PUBLISHED` with no channel release, so
  the store lists only `qchat.hello`. Their `.japp` artifacts stay in the
  `qchat-private` bucket (register row 54 stays `Blocked`); re-publishing them
  needs a source upload, not a data migration.

**CI gate for iOS**

`flutter.yml` used to start its two macOS jobs only when the diff touched
`apps/mobile/ios/**` or `packages/*/ios/**`, so the Dart-only store fix
(`138f42d`) and the pinned key (`4bdcbca`) were never compiled for iOS: the runs
for `b1651a1` and `3544da5` show `Build iOS Simulator app` and
`Build unsigned iOS IPA` as `skipped` while the APK and web jobs passed. A Dart
change alters the binary a phone installs, so the gate now also counts
`apps/mobile/lib/**`, `assets/`, `tool/`, `pubspec.yaml`/`pubspec.lock`, the
three local packages the app embeds (`qchat_miniapp_webview`,
`qchat_miniapp_quickjs`, `miniapp-view-web`) and this workflow file. `android/`
and `test/` still skip the macOS jobs, and `workflow_dispatch` still forces
them. Checked against real diffs: `6b8fdcf..3544da5` (Dart) now sets
`ios=true`, while `8f40adf..0b61674` (server migration), `b1651a1..6b8fdcf`
(server plus tests) and an `android/`-only edit stay `false`.

The `ios` job builds an **unsigned** IPA (`--no-codesign`), so an artifact is
still not installable on the owner's phone without their signing identity or
TestFlight; CI has no signing step, and that stays `BLOCKED`.

### 22.18 WeChat-style Mini App hub and the warn-only signature policy

Written 2026-12-01. The owner asked for the Mini App panel to look and behave
like WeChat ("ấn là mở luôn") and for signature verification to stop blocking an
install ("bỏ xác thực ký"). Asked to choose the exact level, the owner picked
**signature = warning** and **tap = open now, auto-download when missing**.

**Screen (`miniapps_store_screen.dart`)**

The old store listing (Store / Installed / Updates tabs, category chips and one
card per app) is gone. The screen is the WeChat panel:

- search field on top; typing filters the listing locally, no extra request;
- 最近使用 (`miniAppsRecent`) — up to six tiles, newest first, `library.recent`;
- my apps (`miniAppsMyApps`) — favorites then other installed apps, update dot
  on the icon, and a manage tile (`miniAppsManage`) that opens the library;
- discover (`miniAppsDiscover`) — the store listing grouped by translated
  category, each row showing name, description, category, version and developer.

A tap on a tile or a row calls the route and opens the app. The detail screen,
with the permission disclosure, moved behind the row's "more" button and a long
press; it is no longer the only way to start an app. A tile whose open is in
flight shows a spinner and ignores a second tap. Pull-to-refresh keeps working.

New strings in `strings.dart` (en / vi / zh): `miniAppsMyApps`,
`miniAppsDiscover`, `miniAppsManage`, `miniAppsSignatureWarning`.

**Route (`miniapps_routes.dart`)**

`MiniAppsStoreRoute` implements the callbacks:

- installed app → `openInstalledMiniApp` with the installed version at once, no
  network request;
- not installed → `MiniAppInstallService.install`, `library.recordInstall`, then
  open the version that was just installed;
- a tolerated signature warning is shown once, at install time, with its code;
- a failed install or launch shows `miniAppsOpenFailed` plus the real code.

**Signature policy (ADR 040)**

`verifyMiniAppPackage` gained `MiniAppSignaturePolicy` (`required` remains its
default); `MiniAppInstaller` defaults to `warn` because the store path is its
only production caller. Under `warn` a missing `signature.ed25519`, an unknown
`keyId` or an invalid signature produces `signatureWarning`
(`PACKAGE_SIGNATURE_MISSING` / `PACKAGE_SIGNATURE_INVALID`) instead of a
refusal. The warning is copied to `MiniAppInstallResult` and to `install.json`.

Still hard failures under `warn`: archive size and ZIP limits, manifest schema,
paths and extensions, every file's size and SHA-256, `minRuntimeVersion`, the
downgrade and revocation rules, and a same-version package with a different
fingerprint. The pinned `prod-1` key still verifies a good signature, and
`MiniAppInstaller(signaturePolicy: required)` keeps the ADR 008 gate for callers
that want it. ADR 008 now points at ADR 040 for the amendment, and
`docs/compatibility.md` records the same note.

**Tests**

- `miniapps_store_screen_test.dart` rewritten for the hub: store listing and
  category grouping, local search, failure + Retry, tap opens, long press opens
  the detail, recents tile opens, my apps + manage, library button.
- `miniapps_routes_test.dart`: the more action opens the detail and back returns
  to the hub; an installed app gets a tile and a long press opens its detail.
- `miniapp_package_test.dart`: `warn` returns the code and the files, still
  refuses a bad file hash, and reports a missing signature file; `required`
  still refuses.
- `miniapp_installer_test.dart`: the store policy installs an untrusted package
  and records the warning in `install.json`; the hard-refusal test opts into
  `required`.
- `miniapp_install_service_test.dart`: the service keeps the package error under
  `required`, and installs with the warning under the store policy.

`flutter analyze --no-pub`: no issues. The seven targeted files (store screen,
routes, detail, library screen, library, package, installer, install service)
pass.

**CI**

Flutter app #368 on `b5c390d` is green on every job: `Detect iOS changes`,
`Analyze and test`, `Build debug APK and test the WebView host`, `Build apk`,
`Build iOS Simulator app`, `Build unsigned iOS IPA` and `Build web`. Both macOS
jobs ran because the Dart change hit the widened gate in §22.17, so this is the
first build that contains the store fix, the pinned key and the hub. Legacy
guard #30 (`check:legacy`) also passed.

**Labels**

- `VERIFIED`: the hub, the open-now route and the warn policy build and pass
  `flutter analyze` and the targeted tests above.
- `UNVERIFIED`: no phone has run the new panel. The installed iOS binary still
  predates `138f42d`; Android is untested by the owner.
- `BLOCKED`: real-device evidence, the iOS rebuild/install, and the 4.7.2
  submission, for the reasons in §22.16.
- The owner accepted the risk recorded in ADR 040: a compromised store/CDN can
  deliver JS with the WebView bridge's permissions, and the hash check does not
  detect it because the attacker also controls the manifest.

### 22.19 The iOS view never loaded: a scheme response without `Content-Type`

Written 2026-12-01, after the owner installed a build with the store fix and
tapped `QChat Hello`. The hub opened, the install ran, the page screen appeared
and then showed `Máy chủ Mini App đã dừng` / `RUNTIME_CRASH` /
`The view document failed to load: Tải khung bị gián đoạn`.

**Reading the message**

That sentence is the `didFail` / `didFailProvisionalNavigation` text in
`MiniAppWebView.swift`. "Tải khung bị gián đoạn" is WebKit's Vietnamese for
*Frame load interrupted*, `WebKitErrorDomain` code 102
(`WebKitErrorFrameLoadInterruptedByPolicyChange`). It is not a missing file, a
failed script or a bridge rejection: WebKit declined to display the main
document, so the load stopped before `didFinish` and before any page script ran.
Everything before that step was already proven: the binding validated, the
installed version directory existed under Application Support, and
`build/view.json` parsed with the requested route.

**Root cause**

`MiniAppSchemeHandler` computed a MIME type for every reply and passed it into
`MiniAppResponses.response`, which used it for one thing only: deciding whether
to attach the CSP. It never wrote a `Content-Type` header. The response headers
were `X-Content-Type-Options`, `Referrer-Policy`, `Cache-Control` and, for HTML,
`Content-Security-Policy`.

`HTTPURLResponse` has no MIME type of its own; WebKit parses
`URLResponse.mimeType` out of `Content-Type`. So every document, host script,
image, font and media file arrived untyped, and with `X-Content-Type-Options:
nosniff` on top:

- the host document was not HTML as far as WebKit was concerned. iOS coerces a
  typeless response to `application/octet-stream` (WebKit bug 239591 records the
  same coercion for local files) and a main-frame response WebKit cannot show is
  interrupted with 102 — the owner's screenshot;
- even a document that had been displayed would have run nothing: a `nosniff`
  script without a JavaScript MIME type is refused, so `qchat-view.js` would
  have been dead code and `window.__qchatView.start` would have failed next.

Android cannot have this defect: `WebResourceResponse(mime, "utf-8", …)` takes
the type as a constructor argument, so the Android host has been sending it since
M7. The iOS host had never served a document on a device before this build,
which is why the gap survived its unit tests and the simulator build.

**Fix (`bc5bef2`)**

- `MiniAppResponses.response` now always sends `Content-Type` and
  `Content-Length`, with `charset=utf-8` for `text/html`, `text/javascript`,
  `text/css`, `text/plain`, `application/json` and `image/svg+xml`. The charset
  matters on its own: the header overrides the document's `<meta charset>`, so an
  unlabelled response would decode the Vietnamese and Chinese strings as
  Latin-1.
- `MiniAppSchemeHandler` passes `body.count` as the length; the 404 path is
  typed `text/plain` like the rest.
- `MiniAppWebView` appends the underlying domain and code to the load-failure
  message. On a release build `localizedDescription` alone ("Frame load
  interrupted" in the device's language) named neither the layer nor the cause;
  the screen now carries `(WebKitErrorDomain 102)` to the next support request.
- ADR 018 §2 records the rule and the reason.

**CI**

Flutter app #370 on `bc5bef2` is green on every job, including both macOS ones
(`Build iOS Simulator app`, `Build unsigned iOS IPA`) — the Swift change compiles
because `packages/*/ios/` is in the iOS gate. `Legacy guard #36` and the server
build also passed. https://github.com/nguyenphuquyet/QChat-3/actions/runs/46588124949

**Labels**

- `VERIFIED`: the response now carries a type on every path (host document, host
  scripts, view assets, 404s) and the change compiles in both iOS jobs above.
- `UNVERIFIED`: the fix has not run on a phone. It is the only way to confirm it:
  the iOS host has no runnable test target (the Swift package needs the Flutter
  iOS toolchain), and a simulator run cannot be started from this machine.
- `BLOCKED`: installing the new build on the owner's iPhone and the 4.7.2
  submission, for the reasons in §22.16.

### 22.20 The panel is WeChat's, and a Mini App opens as a full-screen session

Written 2026-12-01, from three WeChat screenshots the owner sent: the Mini
Program panel, the starting screen and a running session. §22.18 had made the hub
a WeChat-*ish* store (tabs, category chips, one card per app, a "more" button per
row); the owner asked for the real panel and for the WeChat way of opening an
app. ADR 041 records the rules.

**Hub (`miniapps_store_screen.dart`)**

The screen is the panel now, not a store page:

- grey `QChatColors.background` page, white cards with margin 12 and radius 12;
- the search field is a white pill with the magnifier and hint centred as one
  group while empty (`miniAppsSearchHint`, key `miniAppsSearchField`), and a
  clear button once there is text; typing filters locally, no extra request;
- 最近使用 (`miniAppsRecent`): up to eight `library.recent` entries, four tiles
  per row, icon 56 with the name under it; the card title row carries the chevron
  and opens the library;
- 我的常用 (`miniAppsFrequent`, new string): favorites then other installed apps,
  the title row carries the grey `miniAppsMyApps` label plus the chevron and opens
  the library; an empty library shows `miniAppsLibraryEmpty` inside the card;
- 发现小程序 (`miniAppsDiscover`): a grey label over one card per translated
  category. A card shows the category title row and the first **two** apps (icon,
  name, description, update dot, installed tick). The title row opens a
  `showQChatSheet` listing the whole category, because the hub has no second
  route.
- The header's trailing control is the person icon (`me`) → library.
- The per-row "more" button is gone (WeChat has none). The detail screen, with
  the permission disclosure, is reached by a **long press** on a row and from the
  session's capsule menu; a sheet row also closes the sheet before opening.

Tiles and rows keep the in-flight spinner (`QChatDots` over the icon) and ignore
a second tap; pull-to-refresh still reloads the listing and the local index.

**Session (`miniapp_host_screen.dart`, `miniapp_launcher.dart`)**

`openInstalledMiniApp` now pushes a full-screen cover instead of a
`CupertinoPageRoute`:

- `PageRouteBuilder`, `fullscreenDialog: true`, `miniAppSessionRouteName`,
  320 ms in / 260 ms out, `Offset(0, 1)` → zero with `easeOutCubic`;
- no `QChatPage`, no `QChatAppBar`, no title bar: a `Stack` of `MiniAppWebView`,
  the error/starting overlay and the capsule;
- `QChatCapsule` at `top: padding.top + 6, right: 12` — `···` opens a `qchatSheet`
  with *About this mini program* (`miniAppsAbout`, only when `onAbout` was
  supplied) and *Close mini program*; `◎` pops the route;
- an `AnnotatedRegion` sets transparent status/navigation bars and icon contrast
  from the resolved background;
- while the page has not sent `view.ready`, `_StartingView` draws WeChat's
  starting screen: the app icon in a 108 pt ring (`qchatFill`, hairline border), a
  breathing green dot at the ring's lower left, the name at 21 px w600, the block
  at `Alignment(0, -.2)` so it sits above the centre line as in the screenshot.
  The store tile (`StoreAppIcon`, 68 pt) is threaded from the hub as `icon`, so
  both surfaces show the same icon.

**Route (`miniapps_routes.dart`)**

`iconUrl` and `onAbout` are threaded from the hub, the library and the detail
screen into the launcher. `onAbout` pushes `/miniApps/:appId?from=session`, and
`MiniAppsDetailRoute` reads `from` and passes
`onOpen: () => context.pop()`: the detail page's Open button then returns to the
session already running underneath instead of starting a second WebView over it.

**Strings**

`miniAppsFrequent` (Frequently used / Dùng thường xuyên / 我的常用) and
`miniAppsAbout` (About this mini program) are new; `miniAppsMyApps` and
`miniAppsClose` are reused. en / vi / zh all present.

**Tests**

- `miniapps_store_screen_test.dart`: the panel (search key, category cards,
  description rows, `me` icon), plus a new test that a category card shows two
  apps and its title row's sheet lists the third.
- `miniapps_routes_test.dart`: the more button is replaced by a long press; the
  library is reached through the `me` icon.
- `miniapp_host_screen_test.dart` (new): a starting session is full screen, has
  no `QChatAppBar`, shows the icon and the name, and the capsule's left half opens
  the menu whose About action fires. It mocks `SystemChannels.platform_views` and
  sets `debugDefaultTargetPlatformOverride` to Android, resetting it inside the
  test body.
- `qchat_header_test.dart` and the rest of the target list still pass.

`flutter analyze --no-pub`: no issues. Both surfaces were also rendered to
temporary goldens and compared by eye with the screenshots (the goldens and their
throwaway test files were deleted before committing; no new golden ships).

**Desktop and CI**

Only Dart under `apps/mobile` plus documentation changed, so the root typecheck
and the server tests are unaffected. The iOS gate widened in §22.17 still counts
`apps/mobile/**` as an iOS change, so both macOS jobs run again; that is desirable
here because the new session chrome is compiled into the iOS build too.

**CI**

Flutter app #372 on `14c4c7c` is green on every job: `Detect iOS changes`,
`Analyze and test`, `Build debug APK and test the WebView host`, `Build apk`,
`Build iOS Simulator app`, `Build unsigned iOS IPA` and `Build web`. Legacy
guard #44 also passed; the server workflow does not run for a mobile-only change.
https://github.com/nguyenphuquyet/QChat-3/actions/runs/46593839363

**Labels**

- `VERIFIED`: the panel, the slide-up session, the capsule menu, the
  `from=session` rule and the starting screen build, pass `flutter analyze`, and
  pass the targeted test files above.
- `UNVERIFIED`: no phone has shown the new panel or the new session. The layout
  was matched against the owner's screenshots on a rendered test surface, which is
  not the same as the device's type metrics and safe areas.
- `BLOCKED`: installing the build on the owner's iPhone/Android and the 4.7.2
  submission, for the reasons in §22.16 and §22.19.

### 22.21 The hub paints from the device, and its loading state is the panel's

Written 2026-12-01, after the owner tried the first panel build on his phone:
"load danh sách thôi mà lâu với lại cứ lỗi" and "cái loading cũng lỗi giao diện".
Two defects, one cause each: the hub blocked the whole panel behind one network
request and used the dark *opening* HUD as its loading state, and that HUD had a
fixed 164 x 160 box that clipped a translated label.

**Fast: the listing is cached, and nothing gates the request
(`store_cache.dart`, `store_providers.dart`)**

- `StoreCatalogCache` keeps the last successful listing at
  `miniApps/store-cache.json` (`{version: 1, savedAt, items}`), read once per
  process into memory, written through a `.tmp` file and rename. A missing,
  corrupt or unreadable file is "no cache", never a `StoreFailure`; one malformed
  row invalidates the whole file.
- `storeCatalogCacheProvider` is the process-wide instance; the route passes it
  to `MiniAppsStoreScreen(cache:)`, and the screen keeps `cache == null` as "no
  cache" so older tests still build.
- `_load` now starts the request immediately and runs the local index read and
  the cache read beside it (`unawaited`), instead of awaiting each disk read
  before the network. A slow disk or a slow provider no longer adds its latency
  to the call, which is what made the panel feel slow. A late cache read cannot
  overwrite rows the store already delivered.
- A successful listing writes the cache; the write is fire-and-forget, and the
  cache's own failures are swallowed.
- A transport failure is retried twice inside `StoreApi` (0.4 s and 1 s apart,
  `retryDelays`), because the first request after a cold start races the
  session restore and a phone switching between Wi-Fi and mobile data drops the
  occasional connection. A connection that dies mid-handshake — `unknown` with
  an `IOException`, the common case on a phone that switches network — counts
  as transport as well; a decoding fault does not. A server answer is never
  retried. The owner's report
  ("load danh sách app thôi mà load đi load lại mấy lần mới được") is this
  budget: the panel now heals itself instead of asking for taps.
- `miniAppsFrequent` is "Thường dùng" in Vietnamese: the longer
  "Dùng thường xuyên" ran out of the card title row next to
  `miniAppsMyApps` and was drawn as "Dùng thường xuy…" on the owner's phone.

**Correct: the panel never blanks, and the loading UI is inline
(`miniapps_store_screen.dart`)**

- 最近使用 and 我的常用 are painted first and stay on screen whatever the
  listing does.
- 发现小程序 has four states, all inside the panel: cached or fresh category
  cards; a bare `QChatLoading()` spinner on a first-ever load; a compact white
  card with the message, the real code and a Retry link when the first load
  fails; `miniAppsEmpty` when the store really has nothing.
- Cached rows that a failed refresh could not replace stay visible with a quiet
  `miniAppsStale` line (message, code, Retry) above the cards — no error screen,
  no blank panel.
- The dark "Opening mini program…" HUD no longer appears on the hub. It belongs
  to the install path; `miniAppsLoading` is reworded to "Loading mini programs…"
  and still used by the detail and library screens.
- `QChatLoading(label:)` grows to fit its label: `minWidth 160`,
  `maxWidth 232`, `minHeight 150`, padding 16/18, label centred over up to three
  lines with an ellipsis, so a long Vietnamese or Chinese label no longer runs
  out of the dark tile. A short label still looks like the 150 pt square.

**The starting screen and the icons, from the owner's screenshot**

- The ring is 66 pt (was 108), the icon 50 pt (was 68), the gap to the name 16 pt.
- The dot orbits the ring instead of pulsing: 4.5 pt, one turn per 1500 ms,
  starting at the lower left (`_startTurns = .625`), frozen when
  `MediaQuery.disableAnimationsOf`. Key `miniAppsStartingDot`.
- Every app icon is a circle — `StoreAppIcon` uses `BoxShape.circle` with
  `Clip.antiAlias`, and the hub's busy scrims are circles too. The launcher passes
  `StoreAppIcon(size: 50)`.

**Tests**

- `miniapps_store_screen_test.dart`: a failed listing keeps the local cards and
  reports inline; cached rows paint before the store answers (a `_DelayedAdapter`
  holds the request open) and survive a failure with the stale line; a dropped
  connection is retried without the user; a successful listing is written to the
  cache (`_FakeCache`).
- `miniapps_store_api_test.dart`: the retry budget (a dropped connection
  succeeds on the second attempt, two failures end in `NETWORK` after three
  requests, an `unknown`/`HttpException` mid-handshake is retried, an
  `unknown`/`FormatException` is not) and a 503 is never retried.
- `store_cache_test.dart` (new): round-trip through the file, `savedAt`, no file,
  corrupt JSON, one malformed row, `clear`, and a write that cannot create its
  directory.
- `miniapp_host_screen_test.dart`: the starting dot travels around the icon ring
  and stays 26–32 pt from the centre.
- `flutter analyze --no-pub`: no issues. Targeted files pass:
  `miniapps_store_screen_test`, `miniapps_store_api_test`, `miniapps_routes_test`,
  `miniapp_host_screen_test`, `miniapps_library_screen_test`,
  `miniapps_detail_screen_test`, `qchat_header_test`, `store_cache_test`,
  `reference_ui_test`.

**CI**

The first push (`49f2df7`) ran the Flutter app workflow twice. Run
`46600193182` is green on every job. Run `46600202727` failed only in
`Build iOS Simulator app` and `Build unsigned iOS IPA`, both with
`builtin-RegisterExecutionPolicyException … .bundle` on the plugin resource
bundles and no other error; the same commit built both on the other runner, and
GitHub does not serve job logs to an unauthenticated caller, so the failure is
recorded as a transient macOS runner/toolchain fault, not a code change.
The retry commit `9c97a8a` repeated the pattern: run `46604397737` is green on
every job, run `46604388001` failed only in `Build unsigned iOS IPA`
(`RegisterExecutionPolicyException` on the plugin bundles) and cancelled the
simulator job behind it.

**Labels**

- `VERIFIED`: the cache, the staged loading states, the inline error and stale
  cards, the growing `QChatLoading`, the 66/50 starting geometry, the orbiting
  dot, the circular icons, the new strings in en/vi/zh — build, analyse and pass
  the targeted tests.
- `UNVERIFIED`: how fast the panel feels on the owner's phone, and how the
  circled icons and the orbit look on a real display.
- `BLOCKED`: the owner's rebuild/install for that judgement, plus the 22.16 and
  22.19 items.

### 22.22 Android: the view never loaded because the asset handlers wanted the full path

Written 2026-12-01, after the owner tapped `QChat Hello` on Android and got
`Máy chủ Mini App đã dừng` / `RUNTIME_CRASH` / `The view did not answer start.`
The hub and the install were fine; the page never ran a line of script.

**Root cause**

`WebViewAssetLoader.PathHandler.handle(path)` receives the path **with the
registered prefix removed** (`WebViewAssetLoader` calls it with
`PathMatcher.getSuffixPath`). Both Android handlers were written as if they got
the full URL path:

- `HostAssetPathHandler` required `path.startsWith("/qchat-host/")`, so the
  request for `qchat-view.js` arrived as `qchat-view.js` and was answered 404;
- `MiniAppAssetPathHandler` called `relativePath(path, binding.basePath)`, so
  `__qchat_view.html` and every `assets/…` request were answered 404 too.

A 404 from `shouldInterceptRequest` is a normal HTTP response, not a frame
error, so `onReceivedError` stayed silent. The document was a plain `Not Found`
body, `qchat-view.js` never defined `window.__qchatView`, and the start call
`window.__qchatView.start(...)` evaluated to `undefined` — `evaluateJavascript`
answers `null` and the host reported "The view did not answer start."

Android could not have the iOS defect of §22.19 (`WebResourceResponse` takes the
MIME type in its constructor), but it had this one since the host was written.
No WebView test ever exercised a handler: the JVM tests covered the path rules,
which encoded the same wrong assumption.

**Fix**

- `MiniAppAssetPaths.relativePath(path)` no longer takes or strips a prefix; it
  is the suffix from `PathHandler` and still refuses a leading slash, `..`, an
  encoded traversal, a backslash, a colon and a NUL.
- `MiniAppAssetPathHandler` is registered on `/qchat/` instead of the versioned
  path and strips the literal `<appId>/<version>/` segment with
  `relativeToVersion`; `urlPrefix` is gone from its constructor. Registering on
  the versioned path would have left a second trap: the loader strips with a
  regular-expression `replaceFirst`, and a semver build suffix (`1.0.0+build`)
  is not a regex literal.
- `MiniAppAssetPathHandler` matches the host document as `__qchat_view.html`
  and treats everything else as a suffix under the installed directory.
- `HostAssetPathHandler` takes `qchat-view.js` and `qchat-components.js` as they
  arrive, without a second `removePrefix`.
- The start call is wrapped: a missing bundle becomes
  `RUNTIME_CRASH: The view bundle is not loaded.`, and a thrown `start` becomes
  `RUNTIME_CRASH: The view start threw: <message>` instead of a silent `null`.
  A future failure of this kind names its layer on the card.

**Tests and docs**

- `MiniAppAssetPathsTest` now encodes the suffix contract (a full URL path is
  refused), covers the literal `+build` version, and keeps the traversal, plus,
  extension and resolution cases.
- ADR 011 §3 records the suffix rule and the symptom of getting it wrong.

**CI**

`ad20deb` ran the Flutter app workflow twice (main and `feat/miniapp-v7`):

- run `46609688437`: `Analyze and test`, `Build apk`, `Build web`,
  `Build unsigned iOS IPA` and `Build debug APK and test the WebView host` are
  green; `Build iOS Simulator app` failed in its `Build simulator app` step.
- run `46609697300`: the same, except `Build apk` also failed with
  `Building native assets failed` / `:app:compileFlutterBuildRelease`, and the
  simulator step failed as above.

The Kotlin compile and JVM-test evidence is `Build debug APK and test the
WebView host` on both runs, which runs
`:qchat_miniapp_webview:testDebugUnitTest` including the new case. Both failures
are outside this change: the release APK built on the sister run, and the iOS
inputs are identical to `9c97a8a`, whose run `46604397737` built both macOS
jobs. They are recorded as the recurring macOS runner fault, not as this fix.

**Labels**

- `VERIFIED`: the Kotlin compiles and `MiniAppAssetPathsTest` passes in the
  `Build debug APK and test the WebView host` job on both runs above.
- `UNVERIFIED`: that the page now paints on the owner's Android phone. Only a
  device build can show it; `STATUS.md` §5.4 stays the checklist.
- `BLOCKED`: the owner's rebuild/install, plus the 22.16 and 22.19 items.

### 22.23 The demo Mini App, and the three runtime gaps it exposed

Written 2026-12-01, after the owner asked for "full 1 mini app demo có đầy đủ
tính năng, có header, tabbar". The answer is a package, not a mock-up:
`packages/miniapp-examples-v2/qchat-demo` (app id `qchat.demo`), in the native
WeChat source format, with a README, a Node harness suite and an About screen
that states the API matrix for the reader holding the phone.

**What ships**

- `pages/home/home` is the shell: a greeting with the live clock, a progress
  card, quick add with a tag picker, six one-tap suggestions, the newest four
  tasks and a rotating tip, switched between Home / Tasks / Me by `setData` +
  `wx:if`. Tasks has All/Active/Done filters, clear-done and reset with an
  in-page confirm sheet; Me has a profile, a goal stepper, two switches and the
  About entry.
- `pages/detail/detail` opens through `wx.navigateTo("pages/detail/detail?id=…")`
  and edits the same task object the list renders: tick/reopen, note, a focus
  timer, metadata, delete-then-pop.
- `components/task-row` takes only primitive properties (`taskid`, `title`,
  `tag`, `time`, `minutes`, `done`) and emits `open` / `toggle` / `remove` with
  the task id, because the bridge stringifies object and array properties.
- `app.js` owns every task and setting and writes through `wx.setStorageSync`;
  pages read `getApp()` and keep no second copy. The seed runs once: an empty
  stored array is a real empty list, not a missing one.
- `app.json` declares `qxColorScheme: "auto"`; the palette is CSS
  `[data-theme]` tokens with a dark block, no `wx.onThemeChange` and no
  `qchat.setColorScheme`.

**Why it looks the way it does**

- The host capsule floats over the top-right corner and there is no authorable
  `navigation-bar` tag (`<navigation-bar>` is `WXML_UNKNOWN_COMPONENT`; the
  host-drawn `wx-navigation-bar` is not a page element). Each page therefore
  draws its own header, pads by `wx.getSystemInfoSync().statusBarHeight` and
  reserves `padding-right: 104px` for the capsule.
- WeChat's tab bar is a route-level feature the host does not expose to a page,
  so the shell draws a fixed bar and keeps `navigateTo` free for the real second
  page.
- `wx.showModal`, `wx.request`, `wx.showLoading` and `qchat.setColorScheme` are
  `API_UNSUPPORTED` on the device host; the demo replaces the first with an
  in-page sheet and simply does not use the others. It never fakes success.
- The page helpers read both `event.dataset` (what this host sends) and
  `event.currentTarget.dataset` (what the developer guide documents), so the
  same source runs on either shape.

**Three runtime gaps the demo found**

Writing a real app exercised paths the samples had not:

1. Page instances carried only `setData`, so `this.refresh()` from `onLoad`
   threw `TypeError: this.refresh is not a function`. `openPage` now copies every
   function member of the `Page` definition onto the instance; lifecycles are
   still read from the definition. Covered by
   `sdk-runtime.test.ts` → "a page method lives on the instance".
2. Component methods were reachable through `componentDeliver` but not on the
   instance, so one method could not call another. `mountComponent` now copies
   `def.methods`. Covered by `components.test.ts` → "a method can call another
   method on its own instance".
3. The Node engine's sandbox had `setTimeout`/`clearTimeout` but no
   `setInterval`/`clearInterval`, so any page with an interval threw
   `nativeSetInterval is not a function` in the harness. Both are now in
   `ALLOWED_GLOBALS` and on the sandbox, bounded to 60 s like the one-shot
   timer. The device QuickJS/JSC hosts already provided both, which is why a
   device-only test would not have caught it.

**Tests**

- `packages/miniapp-test-harness/test/demo.test.ts`: 8 tests — compile and WXSS
  scoping; launch + seed + storage; empty stored list stays empty; tabs and
  filters; quick add + component toggle/remove + storage; detail edit/note/
  focus/back; delete-then-back; auto dark theme + About matrix. 8/8 pass and
  the suite exits cleanly (`t.after(() => host.close())`).
- `@qchat/miniapp-test-harness`: 32/32. `@qchat/miniapp-service-runtime`:
  108/108. `pnpm check:miniapp`: isolation, WebView assets and the regenerated
  `service-host.js` all match. Root `pnpm typecheck` is clean.
- `docs/MINIAPP-DEVELOPER-GUIDE.md` now shows the dual dataset read and states
  that page methods live on the instance; `docs/compatibility.md` gains a Demo
  Mini App row and updates the SDK, timers and custom-component rows.
- The package ships `.qchat/project.json` (`"appId": "qchat.demo"`), so Mini App
  Studio can build it without a cloud binding. Without that file the Build button
  reports `Both --project and --app-id are required.`, because the Studio passes
  an empty app id straight to the sidecar. The sidecar build of the demo returns
  `ok: true` with no diagnostics.
- A Studio run needs freshly bundled sidecars after an SDK change:
  `pnpm --filter @qchat/miniapp-ide prepare:sidecar`. The bundles under
  `src-tauri/resources/sidecar` are gitignored, so a stale `simulate.mjs` keeps
  running the old SDK and reports `this.refresh is not a function` even when the
  tests pass. After the rebuild the simulator opened `pages/home/home`, rendered
  195 nodes and patched the clock with no error line.

**Labels**

- `VERIFIED`: the demo compiles and runs end to end in Node, and the three
  runtime fixes are covered by tests.
- `UNVERIFIED`: the demo on a phone. Source does not appear in the store; it
  must be registered, built and released in the Developer Center first.
- `BLOCKED`: that publish step needs the owner's Developer Center session.

### 22.24 Developer Center: Vietnamese UI, app icons and delete

`apps/developer/v1/center.tsx` was English-only and listed apps as text rows.

- `apps/developer/v1/i18n.ts` adds the `vi`/`en` dictionaries. The English
  source string is the key, so a string without a translation still renders
  instead of showing a raw key. `LangContext` + `useI18n()` provide `t()`,
  `fill()` for `{name}` placeholders and `dateLocale()` for `Intl`.
- Vietnamese is the default; the EN/VI switch sits in the sidebar (and on the
  sign-in card) and the choice is stored in `localStorage` under
  `qchat.developer.lang`. The stored value is read after mount, so the server
  and client render the same first paint.
- `AppIcon` shows `iconUrl` in the sidebar and the workspace header, falling
  back to a tinted initial tile when the URL is empty or fails to load.
  `OverviewTab` now edits `iconUrl`, which `PATCH apps/:appId` already accepted.
- `DeleteAppCard` (OWNER only) requires typing the app id, then calls the new
  `DELETE /api/v1/apps/:appId`. The route is audited as `app.delete`;
  `AppStore.remove` relies on the `onDelete: Cascade` relations, so projects,
  builds, packages, versions, releases, memberships and telemetry go with the
  app. `tests/v1-apps.test.ts` covers a forbidden ADMIN, the 404 afterwards and
  the app leaving every list.

**Tests** - `npx tsx --test tests/v1-apps.test.ts`: 12/12. Root `pnpm typecheck`
is clean; `center.tsx` and `i18n.ts` were formatted with Prettier.


### 22.25 Package signing is removed end to end

ADR 042 supersedes ADR 008 §3, 016, 029 and 040: a `.qxpkg` carries no
signature, and the device verifies integrity against the manifest instead of a
key. The per-file SHA-256, ZIP/archive-bomb limits, path and extension rules,
the `minRuntimeVersion` gate, the downgrade/revocation rules and the atomic
install are unchanged.

**Format and contracts**

- `packages/miniapp-contracts/src/manifest.ts` no longer defines a `signature`
  object and `performance.ts` drops the signer timings. `parseManifest` still
  accepts a legacy `signature` key and discards it, and
  `PACKAGE_SIGNATURE_INVALID` stays in the error catalog for old clients and
  stored logs even though nothing emits it.
- `packages/miniapp-compiler/src/package.ts` was rewritten unsigned:
  `createPackage` writes the archive, `verifyPackage({ runtimeVersion, limits })`
  ignores a legacy `signature.ed25519` entry, and the sign/prepare/finalize
  helpers and the crypto import are gone. `install.ts` drops `publicKeys` and
  `build.ts` only exposes `createAppPackageFromDirectory`.
- The local build and the server worker both write `<appId>-<version>.qxpkg`;
  the `.unsigned` suffix is gone because there is no signed variant left.

**Server**

- `apps/server/signer/`, `src/services/miniapp-signer.ts`, the `signer` and
  `signer:keygen` scripts and `tests/v1-signer.test.ts` are deleted.
- The worker (`compile.ts`, `run-build.ts`, `compile-runner.ts`,
  `compile-child.ts`, `store.ts`, `build-worker.ts`) compiles and stores the
  archive directly; no signer call and no key.
- `MiniAppPackage.keyId` is dropped by the migration
  `202612010001_unsigned_packages`; the package, version and distribution
  stores and their API projections no longer return a key id.
- `infra/compose.vps.yaml` loses the `signer` service, the `MINIAPP_SIGNER_*`
  environment and the `signerkeys` volume; the worker no longer depends on it.

**Mobile**

- `miniapp_package.dart` drops `cryptography`, the trust store and the
  signature policy; `miniAppLegacySignatureName` names the ignored legacy
  entry and `canonicalJson` stays for `packageFingerprint`.
- `miniapp_installer.dart`, `miniapps_routes.dart`, `store_api.dart` and
  `strings.dart` lose `trustedKeys`, `signaturePolicy`, `signatureWarning`,
  `keyId` and the warning toast. The `cryptography` dependency is removed from
  `apps/mobile/pubspec.yaml`.
- The five committed fixtures were regenerated unsigned and
  `test/fixtures/miniapp/fixture-key.json` is deleted.

**Old packages keep installing.** Both parsers accept and discard a legacy
`signature` key, and `signature.ed25519` remains an allowed archive entry that
the verifier skips, so archives built before ADR 042 still install; the device
simply no longer checks provenance.

**Tests**

- `@qchat/miniapp-compiler`: 141/141. `@qchat/miniapp-contracts`: 28/28.
  `@qchat/miniapp-test-harness`: 32/32.
- Root `pnpm typecheck` is clean. `tests/v1-build-worker.test.ts` 13/13;
  `v1-packages`/`v1-store`/`v1-versions` 36/36 together.
- `apps/mobile`: `flutter analyze` clean; the seven targeted Mini App test
  files pass (69/69), including a legacy-signature archive that still
  verifies and a tampered archive that still fails `PACKAGE_HASH_MISMATCH`.
- `apps/miniapp-ide`: `tsc --noEmit` and the sidecar tsconfig are clean; the
  sidecars were regenerated with `prepare-sidecar.mjs`.

**Labels**

- `VERIFIED`: the unsigned format, the worker path, the store and installer
  checks, and the legacy-archive compatibility are covered by tests.
- `UNVERIFIED`: installing a regenerated package on a real phone; the device
  verifier is exercised by Dart tests, not by a phone run.
- `BLOCKED`: the running VPS image still contains the retired signer until the
  next deploy; stopping it and deleting the `signerkeys` volume needs the
  owner's server access.

### 22.26 The store listing cannot hold the panel for a minute

Written 2026-12-01, after the owner reported that the Mini App list could take
over a minute to load. The request was `GET /api/v1/store/apps`: the server
answers an unauthenticated or invalid-token call in about 0.2 s from this
machine, so the wait was not the query. It was the client's retry budget:
three attempts with the client's 20 s receive timeout and two short delays add
up to about 61 s, and the panel had no other way out.

**The request is bounded, and a stalled attempt gets a fresh socket
(`store_api.dart`, `connection_reset_native.dart`)**

- `StoreApi` gains `attemptTimeout` (8 s, applied to connect, send and
  receive) and `totalTimeout` (20 s for the whole call, retries included). A
  `CancelToken` plus a timer enforces the total, so a transport that ignores
  its own timeout still ends. The last retry is only started when its delay
  fits in the remaining budget.
- A transport failure now calls `onTransportFailure` before the retry. The
  app wires it to `resetIdleConnections`, which replaces Dio's IO adapter and
  closes the old one with `force: false`: the retry opens a new socket while
  a request already in flight finishes on the old one. A phone that kept a
  half-open connection after switching Wi-Fi/mobile data no longer reuses it
  until it times out again. Web is a no-op (`connection_reset_web.dart`).
- A deadline that expires is reported as `NETWORK`; the panel's existing
  error card (message, code, Retry) replaces the spinner instead of waiting
  for a fourth attempt. Cached rows stay on screen.

**The request path no longer waits for maintenance
(`services/api.ts`, `services/money-expiry.ts`)**

- `maybeExpireMoneyTransfers()` was awaited before every request, including
  `/api/v1/*` and `/api/health`. A backlog of expired transfers therefore
  added its refund transactions to whichever request arrived first. It is now
  fire-and-forget; the function already catches its own errors.
- `startMoneyExpirySweep` now runs through the same throttle as the request
  path (`lastSweep = 0; void maybeExpireMoneyTransfers();`) instead of calling
  `expireMoneyTransfers` directly. The timer and a request can no longer run
  two sweeps beside each other, and a request right after a timer tick finds
  the work already done.

**The server says when the query is the slow part
(`distribution/prisma-store.ts`)**

- `list()` measures its `findMany` and logs
  `[store] listing query took <n>ms` when it reaches 500 ms. The client only
  sees its own timeout, so this line is what distinguishes a slow database
  from a slow network in the container log.

**Tests**

- `apps/mobile/test/miniapps_store_api_test.dart`: 16/16. New cases cover the
  per-attempt timeouts on the request, a hanging adapter bounded by the total
  budget (one request, under 2 s), a receive timeout that retries once and
  calls the reset hook, and a retry that is skipped because its delay cannot
  fit in the remaining budget.
- `miniapps_store_screen_test`, `miniapps_routes_test`,
  `miniapps_library_screen_test`, `store_cache_test`: 32/32.
- Root `pnpm typecheck` is clean. `tests/money-expiry.test.ts`,
  `tests/v1-store.test.ts` and `tests/v1-router.test.ts`: 37/37.
- `flutter analyze --no-pub`: no issues.

**Labels**

- `VERIFIED`: the bounded client budget, the connection reset, the
  fire-and-forget sweep and the query timing log are covered by unit tests and
  typecheck.
- `UNVERIFIED`: the actual wait on the owner's phone. The server was never the
  measured bottleneck from this machine; if the phone still stalls, the new
  `[store] listing query took ...` line says whether the database or the
  network is responsible.
- `BLOCKED`: reproducing the owner's mobile network and the APK that carries
  this change; the phone still needs a rebuild/install.

### 22.27 Production runs ab03cdc and the signer container is gone

Written 2026-12-01, after the owner asked for the server to be updated.

**What was deployed**

- `/opt/qchat` was a shallow clone at `3544da5` running
  `qchat-backend:20261130-6b8fdcf` (`QCHAT_VERSION=20261130-6b8fdcf`). It
  fetched `qchat3` unshallowed, fast-forwarded to `ab03cdc`, set
  `QCHAT_VERSION=20261201-ab03cdc`, rebuilt the backend image and ran
  `up -d --no-build --remove-orphans`.
- `migrate` applied `202612010001_unsigned_packages` (32 migrations,
  `Exited (0)`), which drops `MiniAppPackage.keyId`. `server`, `realtime` and
  `worker` run the new image; `server` is healthy and `storage-init` exited 0.
- `--remove-orphans` removed `qchat-signer-1`, because
  `infra/compose.vps.yaml` no longer defines `signer`. The `qchat_signerkeys`
  volume is the only signing remnant left (see below).

**Backup taken before the migration**

- `/opt/qchat/backups/qchat-db-20261201-203041-pre-ab03cdc.sql.gz` (195 KB,
  gzip valid, contains the `PostgreSQL database dump complete` marker and
  6,575 SQL lines) plus a copy at `%TEMP%\opencode\vps-backups\` on the
  operator machine.
- `.env.bak-20261201-203041-before-ab03cdc`. The previous image
  `qchat-backend:20261130-6b8fdcf` was kept for rollback; four older images
  were removed, leaving 13 GB free.

**Verification**

- `GET /api/health`: 200 in 33 ms on the Docker bridge and 325 ms through the
  public URL.
- `GET /api/v1/store/apps` without a token: 401 in 58 ms.
- `infra/smoke-test.mjs` inside `server`: every PASS (HTTPS, database, Redis,
  registration and login, friendship, chat history, WebSocket delivery and
  deduplication, private media, avatars, pin/unread, moments, admin,
  refresh/logout revocation). "Temporary test data removed".
- A temporary QChat user listed the store: 2 apps (`qchat.demo` v1.0.0 and
  `qchat.hello` v1.0.1) in 70 ms, detail in 17 ms; the user was deleted
  afterwards. No `[store] listing query took` line was logged.

**Rollback and leftovers**

- Rollback: set `QCHAT_VERSION=20261130-6b8fdcf` in `.env` and run
  `up -d --no-build --remove-orphans`; that image is still present. Restore
  the dump if the dropped `keyId` column matters.
- `qchat_signerkeys` holds the retired Ed25519 key. Only the rollback image
  still reads it; delete it with `docker volume rm qchat_signerkeys` once
  `6b8fdcf` leaves rotation.

**Labels**

- `VERIFIED`: the deployed image, the migration, the removed signer
  container, health, the smoke test and the authenticated store listing.
- `UNVERIFIED`: the owner's phone. The 61 s wait was the client's retry
  budget, and the APK built from `ab03cdc` still has to be installed.

### 22.28 A Mini App never pinch-zooms

Written 2026-12-01, after the owner asked for the two-finger zoom to be
blocked inside the Mini App WebView.

**The host document pins the scale**

- Android (`MiniAppWebViewHost.hostPage()`) and iOS (`MiniAppHostPage.html`)
  now declare `width=device-width, initial-scale=1, maximum-scale=1,
  user-scalable=no, viewport-fit=cover` and add
  `html,body{touch-action:pan-x pan-y}`. Panning still works; pinch and
  double-tap zoom do not, and a page cannot re-enable zoom through its own
  markup.
- Android already called `setSupportZoom(false)` and disabled the built-in
  zoom controls. The document rule also covers a WebView whose accessibility
  "force enable zoom" preference overrides that setting, because the
  preference ignores the viewport but not `touch-action`.
- iOS has no `setSupportZoom`: `MiniAppWebView` now disables
  `scrollView.pinchGestureRecognizer` and pins `minimumZoomScale` and
  `maximumZoomScale` to 1, so neither the gesture nor a programmatic zoom can
  scale the page.

**Recorded in**

- `docs/MINIAPPS.md`, On the phone → View: the page is a fixed canvas.
- ADR 018's amendment note (the iOS half).

**Labels**

- `VERIFIED`: the host-page markup and the WKWebView settings are in the two
  sources every platform build reads; no Dart changed, so `flutter analyze`
  and the Dart tests are unaffected.
- `UNVERIFIED`: the gesture on a device. This machine has no Gradle cache and
  no macOS toolchain, so the Android module and the iOS target are compiled
  by CI, and the owner needs the APK built from this commit. Two fingers
  should pan the page and leave it at 100%.

### 22.29 The Mini App page draws no scrollbar

Written 2026-12-01, same request as §22.28: the scrollbar is gone too.

- Android (`MiniAppWebViewHost.configure`): `isVerticalScrollBarEnabled` and
  `isHorizontalScrollBarEnabled` are false, so the native WebView scrollbar
  never paints over the page.
- iOS (`MiniAppWebView`): `scrollView.showsVerticalScrollIndicator` and
  `showsHorizontalScrollIndicator` are false.
- The host document hides the CSS scrollbar as well, but only the document's:
  `html,body{scrollbar-width:none}` and
  `html::-webkit-scrollbar,body::-webkit-scrollbar{width:0;height:0;display:none}`.
  WebKit on iOS does not style `::-webkit-scrollbar`; there the page indicator
  is the native one disabled above, and an inner overlay indicator stays a
  system detail.
- **Amended 2026-12-02 (§22.38):** the earlier rule was
  `*::-webkit-scrollbar`, which also hid the scrollbar of every inner scroller.
  A `scroll-view` then had no bar even when the app wanted one. The rule is now
  scoped to `html`/`body`, so the document bar stays gone and a component's bar
  belongs to the app: `scroll-view` shows its own unless the app passes
  `show-scrollbar="{{false}}"`.
- `docs/MINIAPPS.md`, On the phone → View, records the rule.

**Labels**

- `VERIFIED`: the settings and the host-page style are in the sources every
  platform build reads; no Dart changed.
- `UNVERIFIED`: the screen on a device until the APK built from this commit
  is installed. CI compiles the Kotlin and the Swift.

### 22.30 The IDE workflow expected the old package name

Written 2026-12-01, after the `Mini App IDE` run failed at
"Verify the bundled build sidecar".

- ADR 042 renamed the local artifact from `<appId>-<version>.unsigned.qxpkg`
  to `<appId>-<version>.qxpkg`, but two checks still named the old file:
  `.github/workflows/miniapp-ide.yml` (`test -f
  "$out/qchat.probe-0.0.0-local.unsigned.qxpkg"`) and
  `tests/miniapp-ide-sidecar.test.ts` (the `assert.match` on
  `result.outputs.package`). The probe build itself succeeded and printed
  `"ok":true`; only the `test -f` failed, which is why the log showed a
  successful build followed by exit code 1.
- Both now expect `qchat.probe-0.0.0-local.qxpkg` and
  `qchat.hello-1.2.3.qxpkg`. `tests/miniapp-ide-sidecar.test.ts`: 4/4.

**Labels**

- `VERIFIED`: the sidecar test locally, and a repo-wide search finds no other
  `.unsigned.qxpkg` reference.
- `UNVERIFIED`: the green workflow run, which starts from the next push.

### 22.31 The page received no events at all

Written 2026-12-01, after the owner opened `qchat.demo` on the phone and nothing
responded to a tap.

- The WebView half was fine: the page drew, the bridge delivered `view.event`
  for every tap, and `MiniAppHostScreen` forwarded each event to the launcher's
  `onEvent`. The launcher only recorded telemetry for `view.error` and dropped
  everything else, so `MiniAppServiceHost.event` — the method that turns one
  event into the engine's `event` command and runs the page handler — was never
  called. The demo therefore looked painted but dead: no tab switch, no add, no
  toggle, no navigation.
- `_MiniAppSessionScreen` now routes every page event through
  `routeSessionEvent` (`miniapp_launcher.dart`): `view.event` goes to the
  service host, `view.error` still only feeds telemetry.
- `apps/mobile/test/miniapp_session_event_test.dart` proves the route with the
  same fake engine the service host tests use: a `view.event` becomes an
  `event` command carrying its handler, detail and dataset; a `view.error`
  reports its code; an event with no session is dropped instead of throwing.

**Labels**

- `VERIFIED`: `flutter analyze` clean, and the three Mini App host test files
  pass (19 tests, 3 of them new).
- `UNVERIFIED`: the phone. The APK must be rebuilt from this commit; the server
  does not change.

### 22.32 Every web component threw away its own stylesheet

Written 2026-12-01, after the owner sent a screenshot of `qchat.demo` on the
phone: the page was painted but the layout was wrong. No left padding, the
greeting sat under the status-bar clock, cards ran to the screen edge and the
two-column grid drew one tile per row.

- The compiled WXSS was correct (`.pane{padding:8rpx 28rpx}`, `.tile{width:48.5%}`)
  and the render tree was correct (`wx-view.app > wx-view.top`, `wx-view.pane >
  wx-view.card`), with `padding-top: 47px` on `.top` from `statusBarHeight`.
- The bug was in the component bootstrap, `base()` in
  `packages/miniapp-view-runtime/src/components.ts`: it appended the shadow
  `<style>` and then called `build`, and every `build` replaces the shadow
  content with `root.innerHTML = ...`. The stylesheet was deleted a moment
  after it was created, so no `:host` rule ever applied.
- Without `:host{display:block}` every `wx-*` element fell back to the
  unknown-element default, `display: inline`. `.pane` and `.top` became inline
  boxes, so their padding no longer contained anything: block children
  (`.card`) sized against `body` and reached the screen edge, `padding-top` on
  an inline box painted nothing, and `.tile { width: 48.5% }` lost
  `box-sizing: border-box` from the same stylesheet, so 48.5% + 22rpx padding
  per tile was wider than half the row and every tile wrapped.
- `base()` now builds first and attaches the stylesheet afterwards, and
  re-attaches it if a later update replaces the shadow content.
- Reproduced and fixed in a desktop Chromium with the real compiled page CSS,
  the real `qchat-components.js` and the real render tree: before the fix
  `getComputedStyle($('.pane')).display` was `inline` and the tiles measured
  544px in a 1000px grid; after it `.pane` is `block`, the avatar sits at the
  status-bar offset and six tiles draw as three rows of two.

**Labels**

- `VERIFIED`: two new tests in `packages/miniapp-view-runtime/test/components.test.ts`
  fail on the old bootstrap and pass now (57/57 in the package);
  `pnpm --filter @qchat/miniapp-view-web build` + `scripts/sync-miniapp-webview-assets.mjs`
  + `scripts/check-miniapp-webview-assets.mjs` are clean.
- `UNVERIFIED`: the phone. The fix is a WebView asset, so the APK must be
  rebuilt and the demo republished; the server does not change.

### 22.33 The demo header is pinned, and its palette is a page token

Written 2026-12-01, on the owner's request: the demo's header scrolled away
with the page.

- Home pins `.top` with `position: sticky; top: 0; z-index: 20`, the page
  background and a hairline. The status-bar offset stays an inline
  `padding-top: {{statusBar}}px`, so the pinned bar keeps the height the
  system status bar needs.
- Detail and About pin their `.nav` the same way. Their status-bar offset moved
  from the page container onto the bar itself, otherwise the sticky bar would
  have pinned at `top: 0` and slid under the clock once the page scrolled.
- The palette was keyed on `.app`, which only the home page uses, so Detail and
  About read `var(--card)`, `var(--line)` and friends as unset. The tokens now
  live on `html` (dark overrides on the `[data-theme="dark"]` element, which
  the view client sets on the document element), and `.app` keeps only the page
  shell. `packages/miniapp-test-harness/test/demo.test.ts` asserts both shapes
  plus `position:sticky` on all three pages.

**Labels**

- `VERIFIED`: the demo builds with no diagnostics
  (`apps/miniapp-ide/src-tauri/resources/sidecar/build.mjs`), the harness suite
  passes 32/32, and a desktop Chromium replay of the compiled page at
  `scrollY = 600` keeps `.top` at `y = 0` while the first card reaches
  `y = -447`; the header background resolves from the `html` token.
- `UNVERIFIED`: the phone, until the APK from this commit and a republished
  demo are installed.

### 22.34 The red iOS job was the report step, not the build

Written 2026-12-01, after run `46677461800` (`dea8673`) failed only in
`Build unsigned iOS IPA` and every annotation was
`builtin-RegisterExecutionPolicyException`.

- The job's steps show it: `Build iOS device app without signing` succeeded and
  `Report the iOS device build failure` failed. The job died while explaining
  itself, so the visible "failure" was a diagnostic step, not the compiler.
- The same commit built the same IPA green on a sibling runner (check run
  `142750486549` for `dea8673`); the macOS 15 / Xcode 16 image is known to fail
  this unsigned build intermittently (`actions/runner-images` #12861, #12960).
- The step then became its own bug. GitHub runs every `run:` block through
  `bash -e {0}`, and the report steps added `set -uo pipefail`. With `-e` and
  `pipefail` on, `grep -nE "$PATTERN" "$LOG" | head -n 40` inside the
  `{ ... } >> "$GITHUB_STEP_SUMMARY"` group dies of SIGPIPE once the log holds
  more matching lines than `head` reads (`grep: stdout: Broken pipe`, exit 2),
  and the shell aborts before the final `exit 1`. That is the `exit code 2`
  GitHub reported.
- Reproduced locally with Git Bash and the pre-fix step from `HEAD` against a
  16 000-line log: the step ends at the first `grep ... | head` with the
  runner's status, and all ten annotations it manages to emit are
  `RegisterExecutionPolicyException` noise; the real `error:` line never
  surfaces. The runner-signing lines match the error pattern themselves
  (`Error:` and `Exception`), which is why they flood the ten slots.
- All five report steps (release build, Gradle, host tests, simulator, device
  IPA) now run with `set -u` only: no `-e`, no `pipefail`, `|| true` on every
  `grep`/`sed`, so a report can neither abort nor be killed by a closed pipe.
  The two iOS ones filter `RegisterExecutionPolicyException` out of the
  error list, print the runner, Xcode and Flutter versions, and add the
  `The following build commands failed` block before the raw tail. The same
  pre-fix step with the new body exits 1 with one packed annotation whose
  first line is the real `error: ... cannot find 'QChatMiniAppHost' in scope`.
- Both macOS jobs now retry their build once (`for attempt in 1 2`, with
  `::group::` and `::warning::`), because the flake is documented upstream and
  a retry of a 10x-minute macOS runner costs less than a red pipeline. The
  simulator job also gained `id: build`, so its report step's
  `steps.build.outcome` condition can actually match.
- Verified with a fake `flutter`: one failure then success exits 0 after two
  attempts with one warning; two failures exit 1 so the report step runs.

**Labels**

- `VERIFIED`: `flutter.yml` parses (PyYAML), and every rewritten block was run
  under `bash -e` with synthetic logs (noise flood, one real error, no match at
  all) and a fake `flutter`.
- `VERIFIED`: the first push after the fix (`9a529b3`) is green on both runs the
  double push created (`46815933732`, `46815925892`), including `Build unsigned
  iOS IPA` and `Build iOS Simulator app`; both built on the first attempt, so
  the retry stayed untested on the runner and the report steps stayed unused.

### 22.35 Navigation killed the Mini App: one view, one page id

Written 2026-12-02, after the owner sent a phone screenshot: `qchat.demo` stopped
with `BRIDGE_PAGE_MISMATCH` and "The render payload is bound to another page."

- The screenshot is the fatal overlay the host shows for a bridge error, and the
  error came from the view client, not from the app: `applyRender` in
  `packages/miniapp-view-web/src/client.ts` required every `view.render` payload
  to name the same `pageId` as the binding the WebView was started with. The
  binding is `p1` (the entry page, hard-coded by the launcher), while the
  Service Runtime names each page it opens `p2`, `p3`, ... So the first
  `wx.navigateTo` produced a tree for `p2`, the client rejected it, and the
  screen was replaced by the diagnostic.
- The same path had a second bug behind it: `wx.navigateBack` emits
  `view.destroy` for the popped page, and the client treated that event as the
  host closing the view (`renderer.destroy()` plus a dead client), so the page
  below could never repaint. ADR 039 already defines `view.destroy` as "the page
  must remove its tree", which is what the Service Runtime assumes when it
  follows the pop with a whole tree for the visible page.
- The binding keeps its meaning: it is the page the session opened. A `tree`
  payload may name another page of the same session, because one WebView draws
  the whole stack; a path `ops` payload must still name the page on screen, so a
  late update for a popped page cannot patch the wrong tree. `view.destroy` now
  clears the drawn tree through a new `ViewRenderer.clear()` /
  `RenderSession.clear()` and keeps the client alive; only the host's
  `__qchatView.destroy()` closes the page for good.
- No native or Dart change was needed. `miniapp_service_host.dart` already
  stamps every outgoing envelope with the session binding, so the native
  listeners keep rejecting a foreign app/session/page envelope, and the payload
  page id - not the envelope - is what moves.
- Replayed the demo in Node through the real Service Runtime, the harness view
  seam and the real view client, with the Dart host's envelope stamping:
  home `p1` tree, `onOpenAbout` -> about `p2` tree, `onBack` (destroy + home
  `p1` tree), `onOpenTask` -> detail `p3` tree, and zero `view.error`. Before
  the fix the second render was the `BRIDGE_PAGE_MISMATCH` the phone showed.

**Labels**

- `VERIFIED`: `@qchat/miniapp-view-web` 29/29 (page switch, `ops` for a page that
  is not drawn, `view.destroy` keeps the view, and the same sequence through the
  committed bundle), `@qchat/miniapp-view-runtime` 59/59 (`clear` on the
  renderer and the session), the demo replay above, and
  `pnpm check:miniapp` clean after rebuilding `dist/qchat-view.js` and syncing
  the WebView asset.
- `VERIFIED`: CI on `b56736a` is green on every job of the double push: `Analyze
  and test`, `check:legacy`, `Build apk`, `Build debug APK and test the WebView
  host`, `Build iOS Simulator app`, `Build unsigned iOS IPA`, `Build web`,
  `Typecheck and web build`, `Test and build backend image`, and the three
  installer builds.
- `UNVERIFIED`: the phone. The client ships inside the APK, so it needs a rebuild
  from this commit; the demo package itself does not change.

### 22.36 A second page drew with the first page's stylesheet

Written 2026-12-02, after the owner sent a phone screenshot of `pages/detail`:
the page rendered, but the nav had no background, no back chevron and no
padding, `Tag`/`Health` and `Estimate`/`20 minutes` ran together, and the title
and its meta shared one line. `pages/home`, the entry page, looked right.

- The compile is per page: `css` is the app WXSS followed by **that** page's
  WXSS and its components (ADR 011 A1), so two pages' sheets are not
  interchangeable - `pages/detail/detail` has `.nav { position: sticky;
  background: var(--bg) }` and `.meta-row { display: flex }`, `pages/home/home`
  has neither. The WebView host read `build/view.json` once, for
  `binding.route`, and injected that one `<style>` before `start`. Since
  `wx.navigateTo` draws the next page in the same WebView, the detail page kept
  the home page's sheet: every `app.wxss` rule (cards, buttons, eyebrows) still
  matched, while every page-only rule was gone. That is exactly what the
  screenshot shows.
- The device host also dropped the CSS when it loaded the package
  (`DevicePage` kept `wxml` and `config` only), so nothing downstream could fix
  it.
- `RenderPayload` now has an optional `css`, bounded at 512 Ki characters and
  validated with the rest of the payload. The device host keeps the page's
  compiled CSS in `DevicePage` and attaches it to the `tree` that starts a page,
  once per change (`ops` never carry it). The view client keeps one
  `<style id="qchat-page-style">` element - the one the host injected - and
  rewrites its text from that tree, in the same frame as the tree write.
- No Dart, Kotlin or Swift change: `miniapp_service_host.dart` already forwards
  the `view.render` payload untouched, and both native listeners hand the whole
  message to `__qchatView.receive`.

**Labels**

- `VERIFIED`: `@qchat/miniapp-contracts` 65/65 (a tree may carry a bounded CSS
  string, an `ops` payload cannot), `@qchat/miniapp-device-host` 15/15 (the
  entry tree carries `.page{padding:8px}`, a patch carries none, the about tree
  carries `""` so the previous page's rules are dropped, and going back carries
  the first page's sheet again), `@qchat/miniapp-view-web` 32/32 (the sheet is
  created when the host injected none, the injected element is reused, a page
  switch rewrites it, an `ops` payload leaves it alone, an oversized sheet is
  rejected before it touches the page), `@qchat/miniapp-view-runtime` 59/59 and
  `@qchat/miniapp-test-harness` 32/32 unchanged, `pnpm check:miniapp` clean
  after rebuilding both assets, root typecheck clean, `check:legacy` OK.
- `VERIFIED`: replay of the real demo through the real device host and the real
  view client, with the Dart host's envelope stamping: home `p1` tree + 23,907
  bytes of home CSS, `onOpenTask` -> detail `p2` tree + 11,354 bytes whose sheet
  matches `.meta-row{...display:flex}` and `.nav{...position:sticky}`,
  `onBack` -> home `p1` tree + the same 23,907 bytes, zero `view.error`.
- `UNVERIFIED`: the phone. The client and the device host both ship inside the
  APK, so this needs a rebuild from this commit; the demo package does not
  change (its `view.json` already carries the per-page CSS).

### 22.37 Project metadata moved into project.config.json

Written 2026-12-02, after the owner asked why a project needs a hidden `.qchat/`
folder when a WeChat project is a folder plus `project.config.json` and
`sitemap.json` (ADR 043).

- `.qchat/project.json` held three fields the Studio owns: `appId`,
  `projectId` and the `permissions` the next build declares. Everything else in
  `.qchat/` is output: `build/view.json`, `manifest.json`, the `.qxpkg`, the
  simulator's `storage.json` and `source.zip`.
- The binding now lives in the `qchat` object of `project.config.json`. The file
  is merged, not replaced: WeChat DevTools writes the same document, so
  `appid`, `projectname`, `setting` and every other key survive a Studio save,
  and only `qchat` is rewritten. Only `qchat` is read, so WeChat's lowercase
  `appid` (`touristappid`) can never be mistaken for a QChat app id.
- A new project writes one `project.config.json` (`compileType`, `libVersion`,
  `qchat`) and no `.qchat/` folder. An older project still opens: the binding is
  read from `project.config.json` first and the legacy file second, and the
  first save writes the values across and deletes `.qchat/project.json`.
- `sitemap.json` is deliberately not created. It is a WeChat search-index file
  with a fixed shape, the compiler never reads it, and the package builder would
  ship it verbatim (it is not in `SKIP_ROOT_FILES`). `project.config.json` is in
  that list, so the new metadata can never reach a `.qxpkg`.
- `.qchat/` is now only a cache. The build, simulator and source commands are
  unchanged, so the Packages panel, the build directory reveal and the
  simulator's persistent storage keep working.

**Labels**

- `VERIFIED`: `tests/miniapp-ide-project.test.ts` 10/10 (WeChat keys survive a
  save, only `qchat` changes, an empty binding removes the object, the new
  project template, `readBinding` ignores `appid`, the legacy file still
  parses), root `pnpm typecheck` clean, `pnpm check:miniapp` clean (isolation,
  WebView assets, `service-host.js`), `check:legacy` OK.
- `VERIFIED`: the demo builds with its new `project.config.json`
  (`ok: true`, no diagnostics) and the `.qxpkg` lists no `project.config.json`
  or `sitemap.json`; `@qchat/miniapp-test-harness` 32/32 and
  `@qchat/miniapp-compiler` 141/141 unchanged.
- `UNVERIFIED`: the Studio window itself. Opening a project, the settings
  dialog and the migration path are covered by the pure functions and the
  typecheck, but the desktop app was not launched.

### 22.38 Every WeChat component the pages used was missing

Written 2026-12-02, after the `apitest` project refused to build: 24 diagnostics
in `pages/c-view/c-view.wxml` alone, plus unknown tags and properties on the
form and media pages.

- The registry knew 22 components and stopped at the MVP list. `scroll-view`
  had six of its twenty properties, `swiper` could not drag, and `rich-text`,
  `progress`, `icon`, `open-data`, `label`, `picker-view`, `editor`,
  `movable-*`, `cover-*`, `match-media` and `page-container` did not exist.
  Every one of them is now a real WebView custom element in
  `COMPONENTS_SOURCE` (`packages/miniapp-view-runtime/src/components.ts`).
- The registry is 36 components. Each one now carries an implementation status
  separate from its priority (`supported` 25, `partial` 8, `unsupported` 3),
  because "the property name is registered" never meant "the property works".
  `componentImplementation()` is the only reader.
- `scroll-view` is the largest: both axes, controlled `scroll-top`/`scroll-left`
  that are re-applied only when the attribute value changes (so it never fights
  the user), `scroll-into-view`, thresholds, `enable-flex`,
  `scroll-with-animation`, `bounces`, `scroll-anchoring`, `fast-deceleration`,
  `enable-back-to-top` via `scrollToTop()`, and the `refresher-*`
  pull-to-refresh with non-passive touch events.
- `swiper` gained drag, `previous-margin`/`next-margin`,
  `display-multiple-items`, `easing-function`, `skip-hidden-unit-nodes` and the
  `change`/`transition`/`animationfinish` order. `movable-view` gained pointer
  drag with a touch fallback, out-of-bounds rubber band, inertia and pinch.
- `rich-text` sanitises to WeChat's tag/attribute whitelist and renders the
  result into the **light DOM**, so page WXSS reaches the nodes; script, style,
  iframe, `on*` handlers and `javascript:`/`vbscript:`/`data:text/html` URLs are
  dropped and an unknown tag keeps its text.
- `button` moved its visual styling from the inner `<button>` to `:host`, so a
  page `hover-class` in the document stylesheet can override it. The default is
  `button-hover`; `hover-class="none"` disables it. The `open-type` contact
  payload is reflected on the inner element for the host bridge.
- `label` activates a control by `for` through `__qchatActivate`
  (checkbox/radio/switch) or by focusing the inner input.
- The compiler still validates per component. `WXML_UNKNOWN_COMPONENT`,
  `WXML_INVALID_ATTRIBUTE` and `COMPONENT_UNSUPPORTED` are unchanged and there
  is no global "accept any attribute" list; `COMMON_PROPERTIES` is still only
  `class`, `style`, `id`, `hidden`, `slot`.
- `canvas`, `map` and `camera` stay `unsupported` and are refused by the
  compiler, so `pages/c-media/c-media.wxml` still reports exactly four
  `COMPONENT_UNSUPPORTED` diagnostics. That is the documented P2 decision
  (ADR 020), not a regression.
- §22.29 is amended: the host document now hides only the `html`/`body`
  scrollbar, so the app controls a component's scrollbar. `scroll-view` keeps
  WeChat's default `show-scrollbar = true`.
- The full matrix, the DOM adapters, the stylesheet rule and the remaining gaps
  are in `docs/compatibility/webview-component-compatibility.md`.

**Labels**

- `VERIFIED`: `@qchat/miniapp-view-runtime` 94/94,
  `@qchat/miniapp-compiler` 143/143, `@qchat/miniapp-contracts` 65/65,
  `@qchat/miniapp-view-web` 32/32, root `pnpm typecheck` clean with
  `NODE_OPTIONS=--max-old-space-size=4096`.
- `VERIFIED`: the `apitest` build. Before: `ok: false`, 24 diagnostics in
  `c-view`. After: `ok: false`, 4 diagnostics, all `COMPONENT_UNSUPPORTED` in
  `c-media`. Every other page, `c-view`, `c-basic` and `c-form` included,
  compiles with zero diagnostics.
- `VERIFIED`: the shipped bundle. `qchat-view.js` 44 112 bytes and
  `qchat-components.js` 109 392 bytes, synced into
  `packages/qchat_miniapp_webview/assets/` and byte-compared by
  `check-miniapp-webview-assets.mjs`; the IDE sidecar was regenerated.
- `UNVERIFIED`: the phone. The APK must be rebuilt from this commit before the
  rendering, the pinned header and the app-controlled scrollbar are seen on a
  device.

### 22.39 The three refused P2 components are now drawn

Written 2026-12-02, the follow-up to §22.38. `canvas`, `map` and `camera` are
implemented in the WebView, so the last four `COMPONENT_UNSUPPORTED`
diagnostics (`pages/c-media/c-media.wxml`) are gone without relaxing validation.

- One channel carries every DOM-bound call. A page API sends `view.command`
  (`VIEW_COMMAND_EVENT`) with `{commandId, tag, target, command, params}`; the
  WebView answers through a `view.event` whose handler is the reserved
  `__qchatViewCommand`. The device host, the Studio simulator, the test harness,
  the Dart service host and both native WebViews route it; no new bridge kind,
  no Kotlin/Swift change for routing. `MAX_VIEW_COMMAND_BYTES` is 512 KiB and a
  malformed command answers `API_INVALID_ARGUMENT` before the DOM.
- `canvas` is a real `<canvas>` 2D context with DPR sizing and PNG/JPEG export.
  `wx.createCanvasContext` returns a queued `CanvasContext` proxy; drawing
  flushes as `qchat.canvas` `draw` actions and `wx.canvasToTempFilePath` exports
  a `data:` URL `<image>` accepts. `type="webgl"` emits `error`.
- `map` is an interactive Mercator surface: pan, pinch zoom, DOM markers,
  polylines, polygons, circles, `regionchange`, `markertap`, `updated` and the
  `wx.createMapContext` verbs over `qchat.map`. Tiles come from
  `window.__qchatMapProvider`/`__qchatMapProviders`; without one it draws a
  vector grid, never a static image.
- `camera` is `getUserMedia` with `device-position`, `flash`, resolution hints,
  lifecycle pause/resume, `initdone`/`stop`/`error` and `takePhoto` over
  `qchat.camera`. A denied permission or missing device emits `error` and
  `takePhoto` fails with `CAMERA_NOT_READY`; `mode="scanCode"` emits
  `CAMERA_SCAN_UNSUPPORTED`. Android `onPermissionRequest` grants
  `RESOURCE_VIDEO_CAPTURE` only, iOS `WKUIDelegate` grants `.camera` only.
- `wx.getWindowInfo` is a sync read of the host-measured window fields and
  `wx.createSelectorQuery` sends one `qchat.query` per selected node.
- Statuses in `COMPONENT_IMPLEMENTATION`: `supported` 25, `partial` 11,
  `unsupported` 0. The three new entries list their gaps
  (`type`/`hidpi`, provider layers/controls, `scanCode`/`frame-size`).
- `docs/compatibility.md` §1.2/§1.3 and
  `docs/compatibility/webview-component-compatibility.md` carry the new rows,
  test counts, build sizes and gaps; ADR 020 is amended.

**Labels**

- `VERIFIED`: `@qchat/miniapp-view-runtime` 102/102,
  `@qchat/miniapp-compiler` 143/143, `@qchat/miniapp-contracts` 67/67,
  `@qchat/miniapp-service-runtime` 116/116, `@qchat/miniapp-view-web` 36/36,
  `@qchat/miniapp-device-host` 17/17, `@qchat/miniapp-test-harness` 32/32;
  root `pnpm typecheck` clean with `NODE_OPTIONS=--max-old-space-size=4096`.
- `VERIFIED`: the shipped bundles. `qchat-view.js` 52 149 bytes,
  `qchat-components.js` 149 513 bytes, `service-host.js` 219 121 bytes, synced
  and byte-compared by `check:miniapp`; the IDE sidecar was regenerated.
- `UNVERIFIED`: the phone. Camera capture, map tiles and canvas pixels need the
  APK rebuilt from this commit; the Android/iOS capture grants compile only in
  CI.

### 22.40 The compat project exposed runtime parity gaps, not missing features

Written 2026-12-03, after `wx-compat-test` (14 pages) was run against the pinned
3.18.1 surface. The build already passed �22.38/�22.39; this pass fixed what the
pages did at runtime.

- `require` was resolved from a global "current module", so a callback created
  in `js-test` loaded `./dep` from whichever module ran last. The module loader
  now binds `require` per module (`__qchatRequireHost(path, request)`), and the
  callback keeps its defining module.
- `NodesRef` methods returned `undefined`, so
  `createSelectorQuery().select(...).boundingClientRect().exec(...)` threw before
  `exec`. `fields`, `boundingClientRect`, `scrollOffset` and `node` now return
  the query; `selectViewport()` is implemented; `exec()` treats a failed node as
  `null` and still runs the other callbacks.
- WXS rejected ordinary automatic semicolon insertion and a newline after
  `return`, and lacked `getDate`, `Number`, `String` and `Boolean`. The grammar
  and conversions now match the WeChat WXS reference; the isolated interpreter
  still has no `eval`, bridge, DOM, timers or host globals.
- WXSS rejected `@media (prefers-color-scheme: dark|light)`. It now compiles to
  `[data-theme="dark|light"]`; a block without a value remains an error.
- Capture-phase events (`capture-bind`/`capture-catch`) were rejected. They are
  now `capture:<type>` bindings dispatched before the bubble binding; a capture
  and a bubble binding on one element both fire.
- `Behavior()` was absent. It now composes data, properties, methods, lifetimes
  and observers into `Component()`, including nested behavior lists; the
  component wins over later behaviors and later behaviors win over earlier ones.
- A page `.json` was ignored. It is parsed, carried as `page.config` and its
  `usingComponents` is honoured at build time; window keys are recorded but not
  drawn (no title bar, ADR 044).
- The Node engine and SDK added `structuredClone`/`queueMicrotask`,
  `getSystemInfoAsync`, `getDeviceInfo`, `getAppBaseInfo`, launch/enter/account
  info, `getStorageInfo(Sync)`, battery/network/settings, `canIUse`, `nextTick`,
  `createAnimation`, base64 helpers, intersection/media-query observers, page
  scroll/pull-down and the update/performance/log managers. Values come from the
  host; an unavailable measurement stays `API_UNSUPPORTED`.
- Conformance now has an asynchronous probe. `runRuntimeConformance` launches
  and settles every page and extracts its own `results` and `PASS:`/`FAIL:`
  fields; `runConformance` remains the build gate. The CLI's `--run` uses it and
  supplies a simulated 390x844 capsule, battery and system info.

**Labels**

- `VERIFIED`: `wx-compat-test` runtime probe. 92 PASS, 2 FAIL, 0 MISSING,
  0 TIMEOUT, 0 SKIP across 14 pages. The two FAILs are the expected honest
  `API_UNSUPPORTED` for `createInnerAudioContext` and
  `getFileSystemManager`; they are not re-labelled `EXPECTED_FAIL`.
- `VERIFIED`: per-page observations: `api-run` 32 PASS / 2 FAIL / 0 MISSING /
  0 TIMEOUT; `c-media` `st2d` and `stOld` PASS; `js-test` 14/14; `js-modern`
  15/15. No FAIL, MISSING or TIMEOUT on the other pages.
- `VERIFIED`: `@qchat/miniapp-contracts` 71/71,
  `@qchat/miniapp-compiler` 152/152, `@qchat/miniapp-service-runtime` 135/135,
  `@qchat/miniapp-view-runtime` 113/113, `@qchat/miniapp-view-web` 48/48,
  `@qchat/miniapp-device-host` 27/27, `@qchat/miniapp-test-harness` 47/47;
  root `pnpm typecheck` clean with `NODE_OPTIONS=--max-old-space-size=4096`.
- `VERIFIED`: `pnpm check:miniapp`; the WebView bundles, `service-host.js` and
  the IDE sidecar were regenerated and byte-compared.
- `VERIFIED`: the VPS deployment on 2026-12-03. `/opt/qchat` is at `aa4da82`,
  `QCHAT_VERSION=20261203-aa4da82`, and `server`/`realtime`/`worker` run the new
  image. PostgreSQL, `qchat_media` and `qchat_miniapps` were backed up first;
  `/api/health` answered `{"ok":true}` and `infra/smoke-test.mjs` passed HTTPS,
  database, Redis, registration/login, messaging/WebSocket, private media,
  profile/moments and admin/refresh/logout. The legacy deployment record in M11
  remains the 2026-11-30 entry.
- `UNVERIFIED`: the phone. Navigator taps, `page-meta` system bars, camera/map/
  canvas pixels and the Dart service host need the APK rebuilt and installed;
  the Android/iOS changes compile only in CI. `createInnerAudioContext` and
  `getFileSystemManager` stay unsupported by product scope.

### 22.41 A successful view command failed because the engine has no TextEncoder

Written 2026-12-03, after an iOS launch reported `BRIDGE_INVALID_MESSAGE` /
`"A view command reply is malformed."` on a canvas command.

The reply was well formed. `validateViewCommandReply` sizes `reply.result` with
`jsonBytes`, which called `utf8Length`, which used `new TextEncoder()`. QuickJS
(bellard 2026-06-04) and bare JavaScriptCore do not provide the WHATWG encoding
globals, so the call threw a `ReferenceError`; `jsonBytes` caught it and returned
`Infinity`, and `Infinity > MAX_VIEW_COMMAND_BYTES` rejected every successful
reply. Error replies carry no `result`, which is why only successful commands
failed and why the page only showed the generic bridge error. The view WebView
does have `TextEncoder`, so it sent a valid reply the device host then refused.

- `utf8Length` in `@qchat/miniapp-contracts` is now a pure-JS UTF-8 byte counter.
  It matches `TextEncoder` for ASCII, multibyte text and lone surrogates (3-byte
  U+FFFD), and has no host dependency. `utf8Bytes` in
  `@qchat/miniapp-service-runtime` delegates to it, so storage quota accounting
  no longer relies on a global either.
- `client.ts` now catches a synchronous throw from `runQuery`/`describeNode`/
  `runPageCommand` and answers `{commandId, ok:false, error}`, so a page call can
  never wait forever for a reply the view failed to produce.
- iOS `injectCSSAndStart` uses the same wrapper as Android: a missing
  `window.__qchatView` or a throwing `start` becomes a coded JSON reply instead
  of `nil`. `receive`/`destroy` were already identical on both platforms.

**Labels**

- `VERIFIED`: a probe that deleted `globalThis.TextEncoder` reproduced the exact
  `BRIDGE_INVALID_MESSAGE` envelope before the fix and returned `{ok:true}` after
  it.
- `VERIFIED`: new regression cases: `utf8Length` without `TextEncoder`
  (`@qchat/miniapp-contracts`) and a successful canvas reply on a device host
  with `TextEncoder` removed (`@qchat/miniapp-device-host`).
- `VERIFIED`: `pnpm typecheck` clean; contracts 72/72, compiler 152/152,
  service runtime 135/135, view runtime 113/113, view web 48/48, device host
  28/28, test harness 61/61; `pnpm check:miniapp` matched the regenerated
  `service-host.js`, `qchat-view.js` and `qchat-components.js`.
- `UNVERIFIED`: the phone. The Swift wrapper and the rebuilt bundles need the
  APK/IPA rebuilt in CI before they can be exercised on a device.

## 23. WeChat Mini Program runtime compatibility plan

Written 2026-12-04. The authoritative plan is
`docs/compatibility/MASTER-PLAN.md`; the machine-readable inventory is
`docs/compatibility/wechat-runtime-implementation-inventory.json`; the generated
status page is `docs/compatibility/PROGRESS.md`.

### 23.1 Scope and artifacts

- 928 source entries from the WeChat Mini Program runtime function list (870
  bullets, 15 globals, 7 App, 14 Page and 6 Component lifecycles, 16 instance
  methods), one record per entry, each with a `planPhase`.
- `PLAN-PHASE-MAP.json` assigns sections to PHASE 1-8/PAYMENT; no temporary
  phase names are used.
- `WECHAT-RUNTIME-IMPLEMENTATION-MATRIX.md` and PROGRESS part A/D are generated
  by `scripts/build-wechat-inventory.mjs` and `scripts/build-progress.mjs`.
  `pnpm check:miniapp` fails when PROGRESS drifts from the JSON.
- `docs/compatibility/phases/PHASE-0-REPORT.md` closes the baseline phase.
  Later phase reports are written only when a phase closes.
- Host capability and conformance evidence live in
  `docs/runtime/WECHAT-HOST-CAPABILITY-IMPLEMENTATION.md` and
  `docs/runtime/WECHAT-RUNTIME-CONFORMANCE-REPORT.md`.

### 23.2 Current position

| Status | Count |
| --- | --- |
| VERIFIED | 335 |
| IMPLEMENTED | 6 |
| PARTIAL | 21 |
| MISSING | 413 |
| BLOCKED | 46 |
| UNSUPPORTED | 41 |
| DEFERRED | 63 |
| NOT_APPLICABLE | 3 |
| **Total** | **928** |

PHASE 0, PHASE 2, PHASE 3 and PHASE 5 are closed. PHASE 1 is in progress. PHASE 1 delivered the
page view lifecycles `onPageScroll`, `onReachBottom` and `onResize` end to end
(WebView scroll/resize → `view.event` → device host/harness → `sdk.pageLifecycle`,
plain arguments, dedupe and 50 px bottom threshold), on top of `require.async`,
page and component `groupSetData`, and the tab-bar regression guard. PHASE 3
delivered the navigation bar: the WebView draws it from app `window` plus page
config, `<page-meta>` and `wx.setNavigationBarTitle`/
`wx.showNavigationBarLoading`/`wx.hideNavigationBarLoading`/
`wx.setNavigationBarColor`, with the back button following `pageDepth`; the host
sends one validated `view.chrome` snapshot and the Dart host forwards it to the
WebView. PHASE 3 also delivered the app-level tab bar: the WebView draws the
declared `tabBar.list` items (text, icon, selected icon, colours, border,
top/bottom position, badge and red dot), taps route through the one navigation
engine and fire `onTabItemTap` (including a tap on the already-open tab), and
`wx.showTabBar`/`hideTabBar`/`setTabBarItem`/`setTabBarBadge`/
`removeTabBarBadge`/`showTabBarRedDot`/`hideTabBarRedDot` update it through
validated `host.tabBar` events. PHASE 3 also completed `wx.createAnimation`'s
transform surface: `translate3d`, `rotate3d`, `scale3d`, `scaleZ`, `skew`,
`matrix`, `matrix3d` and the `top`/`right`/`bottom`/`left` offsets, all composed
into Web Animations frames by the View Runtime. PHASE 3 also delivered the page
background: the WebView paints `window`/page background plus `backgroundColorTop`/
`backgroundColorBottom` from the same `view.chrome` snapshot, and
`wx.setBackgroundColor`/`wx.setBackgroundTextStyle` update it per page, with a
new `<page-meta>` background declaration treated as the newer writer. PHASE 3
also delivered the page pull-down refresh: the WebView draws the indicator under
the navigation bar from `enablePullDownRefresh`, follows the touch gesture at
half speed and fires `onPullDownRefresh` past 50 px, while
`wx.startPullDownRefresh`/`wx.stopPullDownRefresh` open and close the same
indicator; `qchat.page` is now routed to the WebView as a `view.command`. PHASE 3
also delivered the toast and loading overlays: `wx.showToast`, the new
`wx.hideToast`, `wx.showLoading` and `wx.hideLoading` are answered by the device
host in the same turn and drawn by the WebView as `overlay` `view.command`s
(success/error/loading/none icons, duration with `0` meaning "until hidden", and
`mask` blocking page taps); a page transition clears them. PHASE 3 also
delivered the modal and action-sheet overlays: `wx.showModal` and
`wx.showActionSheet` push an `overlay` `view.command` and the page call stays
pending until the WebView answers through `__qchatViewCommand`; the WebView draws
the dialog on the theme surface with title/content and confirm/cancel buttons,
and the sheet's items, `itemColor`, `alertText` and cancel row. A modal confirms
`{confirm:true,cancel:false}` or cancels `{confirm:false,cancel:true}`; a sheet
returns `tapIndex`, dismissal fails the page call with `API_CANCELLED`, and a
page transition fails a pending dialog with `VIEW_COMMAND_FAILED`. PHASE 3 also
delivered the route event pipeline: `wx.onBeforeAppRoute` runs before the target
page module loads and before the stack changes, `wx.rewriteRoute` works only
synchronously inside that callback once per event (refusing `navigateBack`, a
`switchTab` target outside the tab list, and undeclared routes;
`preserveQuery` keeps the original query), and the engine fires `wx.onAppRoute`
as the page opens and `wx.onAppRouteDone` on a zero-delay timer.
`wx.onBeforePageLoad`/`onAfterPageLoad` wrap `onLoad` and
`wx.onBeforePageUnload`/`onAfterPageUnload` wrap `onUnload`; all seven event
families share one `routeEventId`. PHASE 3 also delivered the confirm-before-
leaving guard: `wx.enableAlertBeforeUnload` stores a 1–128 character question on
the open page and `wx.disableAlertBeforeUnload` clears it, and every back — the
nav-bar arrow, the system back gesture, `wx.navigateBack` and
`<navigator open-type="navigateBack">` — uses the WebView modal to ask, cancelling
with `API_CANCELLED` and keeping the page, confirming to run the real back; a
second back while the dialog is open fails `API_FAILED`, and forward navigation
never asks. PHASE 3 also delivered the WebView-drawn home affordance:
`view.chrome` carries `home`/`homeRoute`, the bar draws a home button on any page
that is not `app.json`'s first page, and a tap reLaunches through the same
navigator channel to the entry route; `wx.hideHomeButton` turns it off for the
page that called it. PHASE 3 also delivered WebView fonts: `wx.loadFontFace`
validates its arguments in the host, pushes a `font` `view.command`, and the
WebView loads the file with `FontFace` and answers only when it is ready (or
`API_FAILED` / `API_UNSUPPORTED` when it is not), with only the `webview` scope
accepted. PHASE 3 also delivered exit: `wx.exitMiniProgram` works from a tap
handler only, asks the Dart host to close the Mini App screen, and resolves
after the screen is gone; a call from `onLoad`/a timer fails `API_FAILED`, and a
host without a screen answers `API_UNSUPPORTED`. PHASE 3 then classified the
remaining 31 `MISSING` entries instead of leaving them open: the PC-only window
APIs and PiP, the client capsule layout events and `wx.loadBuiltInFontFace` are
`BLOCKED` `PLATFORM_LIMITATION`; the WeChat share/capsule menu APIs and the
automatic-repayment signing are `DEFERRED`; the sticker-topic, inquiries, real
name, half-screen Mini Program, top-bar text and translation-menu APIs are
`UNSUPPORTED` `EXTERNAL_SERVICE_REQUIRED`. `wx.restartMiniProgram` stays
`MISSING` because it needs a host-level engine rebuild that has not been built
yet. PHASE 1 also delivered the page exit state: `onSaveExitState` runs on the
top page right before the engine is destroyed, returns
`{ data, expireTimeStamp }` (expiry defaults to one day) and the device host
forwards it as `host.exitState`; the Dart host writes it to an app-private
`exit-state.json` (atomic write, corrupt file quarantined, 2 MiB read cap,
separate from `wx.setStorage`), restores it as `this.exitState` only when the
next launch opens the same route, then consumes it; a callback that saves
nothing clears the old state, and teardown still destroys the engine when the
save fails. PHASE 2 gained the Mini Program `console`: the device engine owns
`log`/`info`/`debug`/`warn`/`error`/`group`/`groupEnd`, hands each line to the
host as a bounded `console` message and indents grouped lines, because QuickJS
and JavaScriptCore have no console of their own. PHASE 2 also delivered
`wx.requestIdleCallback`/`wx.cancelIdleCallback`: the Service Runtime is a script
context, not a page, so a callback runs on a tracked 1 ms timer with a 50 ms
deadline budget, an elapsed `options.timeout` sets `didTimeout` and
`timeRemaining()` never goes below zero, and cancelling drops only a waiting
callback. PHASE 2 also delivered the Mini Program realtime log:
`wx.getRealtimeLogManager` returns one manager with
`info`/`warn`/`error`, `setFilterMsg`/`addFilterMsg`, `in`, `getCurrentState` and
`tag`; every manager keeps a 5 KiB/200-line cache and drops lines past either
cap, `getCurrentState` reports `{size,maxSize,logCount,maxLogCount}`, `in` pins
the page route, filters travel as metadata, and `tag` joins `key=value` pairs
(a non-string key fails `API_INVALID_ARGUMENT`); each line becomes a
`realtimeLog` message carrying level, tag, page and filters, and Dart prints it
through `onLog` with a `[tag]` prefix because QChat has no WeChat realtime-log
backend. PHASE 2 also delivered the performance buffer: `wx.getPerformance`
returns one object (`now`, `timeOrigin`, `getEntries`, `getEntriesByName`,
`getEntriesByType`, `setBufferSize`, `createObserver`) and records only entries
QChat actually measures — `appLaunch`, `route` and `firstRender` in the SDK, and
`evaluateScript` from the module loader's real evaluation time; paint, package
download and resource entries are not invented, and `pageId`/`referrerPageId`
are omitted because QChat page ids are strings. `PerformanceObserver` delivers
one asynchronous batch per timer tick, supports `type` or `entryTypes` (never
both), reports `supportedEntryTypes`, and stops on `disconnect`; the default
buffer is 30 entries and `setBufferSize` trims the oldest. `wx.reportPerformance`
stays `MISSING` because it needs the WeChat analytics backend. PHASE 5 gained the
rest of the legacy canvas path API: `CanvasContext.arcTo`, `transform`,
`setTransform` and `createPattern` travel as `qchat.canvas` actions, a pattern
returns a `__qchatPattern` handle that `setFillStyle`/`setStrokeStyle` turn into a
`setPattern` action, and the View Runtime loads the pattern image through
`window.Image` and assigns the real `ctx.createPattern` result; the same change
fixes `canvasPreload`, which had been constructing a wx-image instead of the DOM
image and left `drawImage` (and any image-backed action) pending forever. PHASE 4
gained batch storage: `wx.batchSetStorageSync`/`wx.batchSetStorage` write every
`kvList` entry and `wx.batchGetStorageSync`/`wx.batchGetStorage` read every
`keyList` entry through the existing single-key host calls, in order, failing the
whole batch on the first error; the async get answers
`{ errMsg: "batchGetStorage:ok", dataList }` because WeChat does not publish that
payload. PHASE 2 gained the renderer UserAgent: `wx.getRendererUserAgent` sends
one `system` view command, the WebView answers with its own
`navigator.userAgent` (or `API_UNSUPPORTED` when it has none), the Promise
resolves to the string while the invoke form receives `{ userAgent }`, and a
reply without a string fails `API_FAILED` instead of returning `""`. PHASE 5 gained
`NodesRef.context`: the query reports the node's tag and id, the SDK returns the
legacy canvas context for a canvas node and the map context for a map node, and
answers `context: null` for a node type QChat does not render (video,
live-player, editor, selection) or a canvas with no id. PHASE 5 also classified
`NodesRef.ref` as `BLOCKED` `PLATFORM_LIMITATION`: WeChat defines it only for the
Skyline renderer and worklet, and the WebView renderer has neither, so no
handler was added. PHASE 5 is now closed: `wx.createMediaQueryObserver` (and the
page/component instance method) reads the real window from `wx.getWindowInfo`
with a `wx.getSystemInfoSync` fallback, evaluates `minWidth`, `maxWidth`,
`minHeight`, `maxHeight`, `width`, `height` and `orientation`, re-evaluates on
the View Runtime's `onResize`, publishes only when `matches` changes, and
`disconnect` removes the observer; the old `window.matchMedia` branch never ran
in the service engine and always reported `false`. `Canvas.requestAnimationFrame`/`cancelAnimationFrame` now
run on the runtime's 16 ms animation timer with per-node ids, the callback
receives a timestamp, and cancelling only drops an id that node scheduled.
`Canvas.createPath2D` and the `Path2D` path methods are now available too: the
path records its commands on the service, `fill`/`stroke`/`clip` send those
commands with the action, and the WebView replays them into a real `Path2D`.
`SelectorQuery.selectNode` is kept as the legacy alias of `select` so pages
written against the old name still reach the same `NodesRef`.
`wx.canvasGetImageData`/`wx.canvasPutImageData` move pixels as base64 through
the view bridge, decode into a real `Uint8ClampedArray`, and validate the
`width * height * 4` byte count on both sides.
`Canvas.createImage` now returns a handle the service keeps: setting `src` asks
the WebView to load the real image, `onload` fires asynchronously with the
measured size, `onerror` gets the host error code, and `drawImage` accepts the
handle by sending its `src`.
`Canvas.createImageData` builds a real `Uint8ClampedArray` in the service, and
`putImageData` sends that buffer through the action queue as base64 so the
WebView can rebuild a real `ImageData` before drawing it.
`wx.createOffscreenCanvas` creates a real detached canvas in the WebView at the
requested pixel size, and `OffscreenCanvas.getContext`/`createImage` drive it
with the same canvas bridge and image loading as a page canvas.
`TextNode.getBoxesForRange` is answered from the WebView's own text layout: a
`<text>` node reaches `NodesRef.node()` with its id, the character range is
measured with a DOM `Range`, the per-line rects are merged into one box per line,
and a range outside the text fails instead of returning invented geometry.
`wx.getDeviceBenchmarkInfo` answers the callback form with the level and model
tier the host measured; when QChat has no benchmark for the device it returns
WeChat's documented unknown sentinels (`-1` and `0`) instead of inventing a score.
`wx.preloadAssets` hands each image and font to the WebView: images load through
an unattached `<img>`, fonts through `FontFace.load()` with an internal family
that is never added to `document.fonts`, and the first failed asset fails the
page call.
`wx.getUserCryptoManager` returns one stable manager: `getRandomValues` asks the
WebView's `crypto.getRandomValues` through a `system` view command and returns
the real `ArrayBuffer`, while `getLatestUserKey` fails with `API_UNSUPPORTED`
because QChat has no WeChat user-encryption key service.
`wx.getApiCategory` reports `"default"` for QChat's single standalone context;
`onApiCategoryChange`/`offApiCategoryChange` register and remove listeners
without duplicates, but no category change is ever delivered.
`wx.env.USER_DATA_PATH` returns WeChat's documented `wxfile://usr` path; the file
system manager is still unsupported, so the path cannot be read or written yet.
The WeChat-client-only surfaces fail loudly instead of pretending:
`wx.updateWeChatApp` rejects with `API_UNSUPPORTED` (QChat is not the WeChat
client), `wx.getPluginUpdateManager` throws because QChat has no plugin
marketplace, and `wx.postMessageToReferrerPage` throws because QChat has no
Mini Program referrer page.
PHASE 2 is now closed with no `MISSING` entry left. `wx.openAppAuthorizeSetting`
and `wx.openSystemBluetoothSetting` cross a new `qchat/miniapp/system`
`MethodChannel`: Android opens the app-details page and
`Settings.ACTION_BLUETOOTH_SETTINGS`, iOS opens
`UIApplication.openSettingsURLString` and answers `API_UNSUPPORTED` for Bluetooth
because iOS has no public URL; a missing bridge is `API_UNSUPPORTED` and a
platform refusal is `API_FAILED`. `wx.onAudioInterruptionBegin`/`End` and their
`off` pairs receive the host's `audio_session` interruption stream through a new
`audioInterruption` device-host command, so the two WeChat events fire on the real
platform signal instead of a timer. `wx.onLazyLoadError`/`offLazyLoadError` keep
real listeners and a `__qchatLazyLoadError` hook, but QChat installs every
subpackage in one bundle so no lazy loader emits the event yet.
`wx.preloadWebview` acknowledges the real single-WebView session state instead of
creating a second view. `wx.reportPerformance` is `BLOCKED`
`EXTERNAL_SERVICE_REQUIRED` because it needs a QChat performance-monitoring
backend, and `wx.preDownloadSubpackage`/`PreDownloadSubpackageTask.onProgressUpdate`
are `DEFERRED` until a bundle-splitting download pipeline exists. The settings and
audio host bridges are written in Kotlin/Swift/Dart but have not run on a device,
so that host side is `IMPLEMENTED`, not `VERIFIED`.
PHASE 1
still misses
`requirePlugin`, `requirePlugin.async`, `onShareAppMessage`,
`moved` and `getTabBar`; `getTabBar` needs the custom tab bar component and stays
`MISSING`.

### 23.3 Honest limits

- No entry is reported as done without a behavioral test or an implemented host
  operation. `MISSING` is never rewritten as `BLOCKED` just because a host
  adapter does not exist yet.
- The device host answers `wx.showToast`, `wx.hideToast`, `wx.showLoading` and
  `wx.hideLoading` itself, and the WebView draws them; the Dart host's
  `wx.showToast` branch remains a fallback and it closes the screen for
  `wx.exitMiniProgram`. Network, media, location and socket operations on a real
  device still need adapters. Those APIs stay `MISSING`/runtime-verified only,
  never device-verified. The app-authorization and Bluetooth settings screens
  and the audio-interruption stream have Kotlin/Swift/Dart host code but no device
  run yet, so those entries are `IMPLEMENTED`; iOS answers
  `wx.openSystemBluetoothSetting` with `API_UNSUPPORTED` because iOS exposes no
  public Bluetooth settings URL.
- The navigation bar, the app-level tab bar, the page background, the pull-down
  indicator, the toast/loading overlays, the modal/action-sheet dialogs, the
  confirm-before-leaving dialog, the return-home button and Mini App fonts are
  drawn or loaded by the WebView itself
  (not a Flutter/Material surface). `tabBar.custom: true` means the app component
  owns the bar, so the host draws none and the tab-bar APIs answer
  `NAVIGATION_NO_TAB_BAR`; `getTabBar` (the custom component handle) is still
  `MISSING`.
- Skyline (including `NodesRef.ref`), cross–Mini Program navigation, WeChat
  account/privacy services and
  real advertisements stay `BLOCKED`/`UNSUPPORTED` with the reasons and unblock
  conditions recorded in PROGRESS part D. So do the PC-only window/PiP APIs, the
  client capsule layout events, `wx.loadBuiltInFontFace`, the WeChat
  share/capsule menu and the client-only sticker-topic, inquiries, real-name,
  half-screen, top-bar-text and translation-menu features; classifying them
  changed statuses only — no handler, no fake success path was added.
- `onSaveExitState` keeps WeChat's data shape, but `restartStrategy`
  (`homePageAndLatestPage`) is not implemented: QChat always opens the entry
  route, so a saved state is restored only when that route matches and is
  dropped otherwise. The state lives beside `storage.json`, not inside
  `wx.setStorage`, so `wx.clearStorage` does not erase it. No device check yet.
- `console.*` belongs to the device engine, not the WebView: each line is cut at
  500 characters and 8 arguments, an object prints as `[object Object]`, and
  `group` only indents later lines (no collapsible devtools group). No device
  check yet.
- `wx.requestIdleCallback` cannot observe a real idle period: it is a tracked
  1 ms timer with a fixed 50 ms budget, so `timeRemaining()` is an estimate and
  not the browser's idle clock. No device check yet.
- The realtime log has no WeChat backend: every line goes to the device host
  and then to Dart's `onLog`, filters are only metadata (nothing filters on a
  server), and the 5 KiB/200-line cache is a local copy of WeChat's per-page
  limit that silently drops the rest. No device check yet.
- Performance entries cover only what the runtime measures: `appLaunch`, `route`
  and `firstRender` are timestamped in the service engine, `evaluateScript` uses
  the module loader's evaluation time. There is no paint timing, no package
  download and no resource timing because the WebView does not report them;
  `PerformanceObserver` fires on a timer tick, not in the same turn as the
  entry; `wx.reportPerformance` still needs WeChat's analytics backend. No
  device check yet.
- The legacy canvas pattern support accepts only a string image source (a
  package path loaded by the WebView); a canvas or `ImageData` source and tiled
  repeats are limited by the browser's `createPattern`, and a WebView without
  `createPattern` fails the action with `CANVAS_UNSUPPORTED_METHOD`. No device
  check yet.
- Batch storage reuses the single-key host calls, so it is atomic only per key:
  a batch that fails midway leaves the keys written before the failure. WeChat
  does not document the async `wx.batchGetStorage` success payload, so QChat
  returns `{ errMsg: "batchGetStorage:ok", dataList }` with values in `keyList`
  order (matching `batchGetStorageSync`) and an empty string for a missing key.
  No device check yet.
- `wx.getRendererUserAgent` reports the WebView's own `navigator.userAgent`
  verbatim; QChat does not append or normalise anything, and a WebView that
  reports no UserAgent fails `API_UNSUPPORTED` instead of returning an empty
  string. No device check yet.
- `NodesRef.context` answers only the contexts QChat really has: the legacy
  canvas context (`setFillStyle`/draw commands) and the map context. It returns
  `context: null` for video, live-player, editor and selection nodes (those
  components do not exist here) and for a canvas without `canvas-id`/`id`; it
  never returns a stand-in object. No device check yet.
- `NodesRef.ref` is `BLOCKED` by the platform, not by a missing adapter: WeChat
  defines the Ref object only inside Skyline worklets, and the WebView renderer
  has no worklet runtime or Skyline node tree. It is not stubbed.
- `Canvas.requestAnimationFrame` is the runtime's 16 ms animation timer, not a
  canvas repaint or vsync callback; the timestamp is `Date.now()` when the timer
  fires, and `cancelAnimationFrame` on a node only cancels ids that node
  requested. No device check yet.
- `Path2D`/`Canvas.createPath2D` record path commands on the service and replay
  them in the WebView's own `Path2D`; no SVG path data is accepted, `addPath`
  copies the commands but takes no transform argument, and a WebView without
  `Path2D` rejects the draw with `CANVAS_UNSUPPORTED_METHOD`. No device check
  yet.
- `SelectorQuery.selectNode` is the pre-1.4 name for `select`, not a second
  query path: it builds the same `NodesRef` and the same `qchat.query` message.
  Current WeChat docs only list `select`.
- The legacy pixel APIs (`wx.canvasGetImageData`/`wx.canvasPutImageData`) only
  work on a canvas the host can address by `canvasId` (or a canvas node) and
  require an exact `width * height * 4` buffer; pixels cross the bridge as
  base64, and a WebView without `getImageData`/`putImageData` fails with
  `CANVAS_UNSUPPORTED_METHOD`. No device check yet.
- `Canvas.createImage` never decodes the image on the service: the WebView loads
  it, so the service only knows the reported width/height, `onload` is
  asynchronous, and `drawImage` sends the `src` string rather than pixels. A
  WebView without `Image` fails with `CANVAS_UNSUPPORTED_METHOD`. No device
  check yet.
- `Canvas.createImageData` keeps the buffer in the service and `putImageData`
  serialises it as base64; an image already wider than the bridge message limit
  cannot be sent in one action batch, and `getImageData` stays unsupported
  because it is synchronous and the bitmap lives in the WebView. No device
  check yet.
- `wx.createOffscreenCanvas` only supports `type: "2d"` (WebGL is refused with
  `API_UNSUPPORTED`), sizes are bounded at 16384, and the detached canvas lives
  in the view client's memory for the page session; it is not a native
  off-main-thread canvas. No device check yet.
- `TextNode.getBoxesForRange` is a Skyline-only API, but QChat measures the
  WebView's own layout: the node must be a `<text>` with an id, offsets count
  UTF-16 units across the element's text nodes in document order, boxes are in
  viewport coordinates, and a WebView without DOM `Range` fails with
  `VIEW_TARGET_UNSUPPORTED`. No device check yet.
- `wx.getDeviceBenchmarkInfo` keeps WeChat's callback contract, but QChat has no
  WeChat device benchmark database: it returns only values the host measured
  (`benchmarkLevel` 1-50, `modelLevel` 1/2/3) and otherwise the documented
  unknown sentinels `-1`/`0`; it never invents a score. No device check yet.
- `wx.preloadAssets` asks the WebView to fetch the resources, but QChat cannot
  prove the browser keeps them cached. The bridge accepts 1-50 entries, each
  `src` up to 65536 characters and the serialized list up to 400 KiB; a WebView
  without `FontFace` fails a font preload with `API_UNSUPPORTED`. No device check
  yet.
- `wx.getUserCryptoManager().getRandomValues` uses the WebView's
  `crypto.getRandomValues`; WeChat accepts up to 1 MiB but a view command reply
  is capped at 512 KiB and base64 expands the bytes, so QChat accepts 1-262144
  bytes and refuses a larger request. `getLatestUserKey` is `BLOCKED` on WeChat's
  user-encryption key service and fails with `API_UNSUPPORTED`; no device check
  yet.
- `wx.getApiCategory` returns `"default"` because QChat has one API context; the
  change listeners are stored but never fire, since no browse-only, embedded,
  native-functionalized or chat-tool context exists to switch to.
- `wx.env.USER_DATA_PATH` is the documented `wxfile://usr` string, but
  `wx.getFileSystemManager` still throws `API_UNSUPPORTED`, so nothing can read
  or write that directory yet.
- `wx.updateWeChatApp`, `wx.getPluginUpdateManager`, the three
  `PluginUpdateManager` events and `wx.postMessageToReferrerPage` are
  `UNSUPPORTED`: QChat is not the WeChat client, has no plugin marketplace and
  has no Mini Program referrer page. They fail with `API_UNSUPPORTED` instead of
  emitting a false success.
- PHASE 3 is closed. `wx.restartMiniProgram` is `BLOCKED`
  `PLATFORM_LIMITATION`: a real restart must dispose and rebuild both the
  service engine and the WebView, while the host runs one session and closes the
  engine on dispose, so no handler was added and `reLaunch` is not used as a
  fake restart. The remaining 37 blockers are Skyline/worklet/custom route,
  window/PiP/capsule and built-in font limits.
- Payment is `DEFERRED`; no scope was invented.
- Device evidence remains `BLOCKED` (no phone available in this environment).

### 23.4 Checks run

`pnpm test:miniapp` (740 tests, 0 fail), `flutter test
test/miniapp_service_host_test.dart test/miniapp_exit_state_test.dart` (24 + 5
tests), `flutter analyze --no-pub`,
`pnpm typecheck`, and `pnpm check:miniapp` after rebuilding
`apps/mobile/assets/miniapp/service-host.js` and the view-web/device-host
bundles. The mobile Material scan is unchanged; no Flutter widget was added. The
PHASE 3 status triage changed documentation only; `pnpm docs:compat` and
`pnpm check:miniapp` were re-run and the inventory matches the generated
PROGRESS/MATRIX.
