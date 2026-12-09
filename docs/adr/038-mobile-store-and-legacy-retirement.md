# ADR 038 — The mobile store reads `/api/v1` and the legacy QApp runtime is retired with proof

- **Status:** ACCEPTED (M11 task 1); implemented through task 10. Task 11 adds
  the mechanical `check:legacy` proof and task 12 the deployment notes.
- **Date:** 2026-11-30
- **Milestone:** M11 (QChat integration and production)
- **Implements:** the "QChat integration and production" row of the V8.7
  milestone plan, `docs/qapp-removal.md` rows 1–4, 11–12, 15, 17–20, 23–25,
  30, 33, 36–41 and 50–53.
- **Supersedes:** the legacy `features/miniapps` tree (qapp renderer, QuickJS
  host, store screen and legacy API client) for every user-facing path.

## Context

M10 closed the desktop IDE. The mobile app still ships two Mini App products at
once:

- `apps/mobile/lib/features/miniapps/` — the retired QApp runtime: the Flutter
  `qapp_renderer`, the QuickJS `app.js` host, the TDesign control island, the
  store screen, `MiniAppApi` over `/api/miniapps/*`, and the legacy install
  cache. Its tests are the ten `qapp_*` files.
- `apps/mobile/lib/features/miniapps_host/` — the V8.7 host written in M5/M6:
  package verification, the atomic installer, and the WebView screen wired to
  the real view/service runtimes.

The store screen still lists apps through the legacy endpoints, so the new host
is reachable only through the M6 spike. `apps/mobile/lib/main.dart` routes
`/miniApps/:appId` to the legacy runtime and imports the legacy `models.dart`.

M9 shipped the `/api/v1` store as a read-only projection of apps, versions and
releases (`GET /store/apps`, `GET /store/apps/:appId`,
`GET /store/apps/:appId/download`), a QChat-session surface, plus the
`POST /analytics/events` ingest. The mobile app already has one authenticated
`QChatClient` with the session bearer and a refresh path; that client is the
right transport for the store.

The V8.7 plan says M11 starts only after M8 passes. M8 is `PASS` on code, builds
and the signing decision (report §19); its iPhone run stays `BLOCKED`. The
phase-order exception therefore applies: M11 proceeds on code, and every device
claim is carried as `BLOCKED`.

## Decision

### 1. One mobile store client over `/api/v1`

A new `StoreApi` wraps the existing `QChatClient.dio` (the same bearer
interceptor, no second login) and calls only:

- `GET /api/v1/store/apps` → `{data: {items}}`;
- `GET /api/v1/store/apps/:appId` → detail with `release`, `cohort`,
  `package.permissions`, `package.minRuntimeVersion`, `downloadPath`;
- `GET /api/v1/store/apps/:appId/download` → `sha256`, `bytes`, `package` and a
  short-lived signed `download.url`;
- `POST /api/v1/analytics/events` for telemetry.

The client unwraps the `{data, requestId}` envelope, maps
`error.code`/`error.details` to a typed `StoreFailure`, and never caches a
store response through `QChatClient.get()` (the store is a live projection).

The signed download URL is fetched with a **bare** HTTP client: the bearer token
belongs to QChat and must not travel to the storage host.

### 2. The folder tree separates the store from the host

- `features/miniapps_store/` — `StoreApi`, models, the library index and the
  store/detail/library screens.
- `features/miniapps_host/` — package verification, installer and WebView host
  (already present).
- `features/miniapps/` — deleted whole. The folder name retires, as the removal
  register (row 17) already states; its note is updated to name both new trees.

`main.dart` imports neither `features/miniapps/` nor `models.dart` after the
switch.

### 3. Installed state is the installer's, not a second cache

The installer layout under the app support directory stays the only writer of
package bytes. A single `miniapps/library.json` file records the user-facing
index:

- per app: `appId`, name, icon, category, developer, latest known store version,
  installed version, installed-at, last-opened-at, favorite flag;
- per version: the verified package fingerprint (`sha256`), size and version
  directory.

The file is written atomically (temp file + rename) and read once at start.
Recent, installed, updates and cache size are derived from it plus the store
list, never from a second copy of the package. On a corrupt or missing index the
app rescans the installer's version directories and rebuilds the entries it can
trust, and the missing entries are reported as not installed.

There is no server route for favorites or recent. The store stays read-only
(ADR 031), so those two lists live in the local index only; the UI must not
imply they sync across devices.

### 4. Screens, navigation and permissions

> Amended 2026-12-01 by ADR 040: `/miniApps` is now the WeChat-style hub —
> search, 最近使用, my apps and a discover list grouped by category. A tap
> installs the app when needed and opens it; the detail screen below is reached
> through the row's "more" action or a long press. The Installed and Updates
> segments moved into `/miniApps/library`.

- `/miniApps` becomes the store: search, categories, the stable listing, and
  segments for **Installed** and **Updates**.
- `/miniApps/:appId` becomes the detail: description, developer, version,
  cohort, `minRuntimeVersion`, the declared permission list with the catalog
  labels, and one primary action — Install, Update, Open, or Unavailable.
- The route widgets own navigation and one shared `miniAppLibraryProvider`;
  `/miniApps/library` is a static route registered before `:appId`, and the
  legacy `MiniAppSummary` route extra no longer exists.
- `/miniApps/library` (or the library segment) exposes cache size, clear-cache,
  uninstall and the recent list.
- **Cache and updates.** "Cache" means the extra verified versions the installer
  keeps (at most two per app): clear-cache deletes every version except the one
  the launcher opens. Uninstall removes `<root>/apps/<appId>` and the index
  entry. Auto-update is not a user setting: opening the library always runs one
  bounded pass (ten apps), skips a package whose `minRuntimeVersion` the host
  does not satisfy, and records a failure code without changing the installed
  version. An app the store no longer offers is uninstalled on refresh; the
  detail route is the proof, because the listing is capped and hides suspended
  apps, so a timeout or a server error never removes anything.
- Opening an app always goes through `MiniAppHostScreen` with the installed
  version directory. The legacy `MiniAppRuntimeScreen`, its route arguments and
  its `MiniAppSummary`-as-`extra` path are removed.
- Install = `GET …/download` → bare download → `MiniAppInstaller.installFile`
  (signature, hashes, runtime gate) → index write → optional launch. A failed
  verification installs nothing and leaves the previous version in place.
- Permissions are disclosed from `package.permissions`; the host still applies
  the ADR 032/015 gate at call time. The screen does not invent an approval
  screen: installation grants the declared set, and a denied call is a runtime
  error the host already renders.

### 5. Telemetry and crash reporting

The host emits the six ADR 033 events (`open`, `launch_success`,
`launch_failure`, `download_failure`, `update_failure`, `runtime_error`) to
`POST /api/v1/analytics/events` with the verified package identity
`(appId, version, sha256)`, a bounded error code and a duration. ADR 033 and
`packages/miniapp-contracts/src/telemetry.ts` are authoritative; an earlier
revision of this section listed a different six, which was never the wire
contract and has been corrected here (see `STATUS.md` §22.10). Events are buffered (at most 20) and flushed on start, on app close
and when the app goes to the background; a failed flush drops the batch rather
than retrying forever. Crashes add `FlutterError.onError`, a guarded zone and
the host's `RUNTIME_CRASH` path; no stack trace, message, user id or content is
sent — the contract caps the error code length for that reason.

The ingest is a QChat-session route and is not audited (ADR 033).

### 6. Removal order and proof

The milestone removes in dependency order, one commit per stop:

1. store client, models and tests;
2. store, detail and library screens;
3. router switch and the delete of the legacy mobile tree, its ten `qapp_*`
   tests, the TDesign island and the `tdesign_flutter` dependency;
4. `packages/miniapp-framework`, the ten legacy examples, tracked `.japp`
   files, the legacy UI contract and its generator;
5. the server legacy surface: `/api/miniapps/*`, the `app/api/[...path]`
   miniapp branch, the review queue, the reviewer preview, `MiniAppReview`,
   `MiniAppPermissionRequest`, the `format`/`sdkVersion` columns (new
   migration), and the legacy dashboard/admin trees;
6. root scripts and env, the legacy docs (row 50), the `backup/miniapp-webview`
   branch and the TDesign rule in `apps/mobile/AGENTS.md` §7 and the root
   `AGENTS.md`.

Proof is a script, not a claim: `scripts/check-legacy-removal.mjs` greps every
tracked file for the identifiers in `docs/qapp-removal.md` (`qapp`, `.japp`,
`@mna/qchat`, `FlutterJsQappRuntime`, `__qchatNative`, `MiniAppRuntimeScreen`,
`features/miniapps/`, `/api/miniapps`, `miniapp-framework`, the legacy examples,
the UI contract and generator, `MiniAppReview`, `MiniAppPermissionRequest`, the
removed smoke script and Studio resource names) and fails on a match outside an
explicit exception. The exceptions are historical records (this ADR, the audit,
the removal register, `docs/compatibility.md`, `STATUS.md`) and applied
migrations; a current file that must name a removed item is listed in `ALLOW`
with the exact tokens it may contain and a reason, and an entry that no longer
matches is itself a failure. `pnpm check:legacy` runs it and
`.github/workflows/legacy.yml` runs it on every push and pull request with no
path filter, so no change can skip it. The mobile Material/TDesign rule is
separate: it is enforced by `flutter analyze` and the mobile `AGENTS.md`, not by
this grep, because the photo picker imports a Material-based package. A final
`git grep` with the same patterns is recorded in the exit report.

### 7. Server data migration

Apps without a `stable` release stay invisible to the store; that is correct,
not a bug. Migrating a production QApp needs the owner export (names, owners,
users, features, size) and is `BLOCKED` by row 54. The migration tool is out of
scope until that export exists; the removal of the legacy tables is not, because
`/api/v1` never wrote them.

Dropping `format`/`sdkVersion` and the two review tables happens in one new
Prisma migration after the code stops reading them. Historical migration files
stay on disk as the section 12.3 exception and are not replayed.

### 8. Deployment, rollback and labels

`docs/DEPLOYMENT.md` gains the `/api/v1` service list (server, worker, signer,
prune), the migration/rollback order and the environment variables. No
deployment is executed in this milestone: production access, PostgreSQL, S3 and
Redis stay `BLOCKED`.

A green CI build is `VERIFIED` for "builds" only. A simulator or Node run is
`UNVERIFIED` for device behaviour. A store install, a launch, a crash report and
a deep link on a phone are `BLOCKED` until a device exists.

## Consequences

- The legacy runtime and its API disappear from the shipped mobile app; an old
  client stops working. This is the intended breaking change, and no shim is
  added: the specification forbids shipping the legacy runtime in parallel.
- Old installed QApp packages stop launching after the update; the store offers
  the WXML replacement once the owner migration exists. Until then, a user with
  an old install sees the app as unavailable rather than a half-working frame.
- The store has no favorites/recent backend; those lists are local. The UI copy
  must say so.
- The mobile tree loses a Material island: `tdesign_flutter` leaves the
  dependency list and `uses-material-design` remains only for the photo picker.
  `tdesign_flutter_icons` stays as a glyph source in `qchat_icons.dart`.
- The proof script is the guard against a legacy file quietly returning; the
  removal register can be closed against a mechanical check instead of a memory.
- The production-app migration and every device run remain `BLOCKED`, not
  silently passed.

## Amendment (M11 task 4): launch needs a service bootstrap

Writing the detail and install screen exposed a gap in the M6/M7 host modules:
the WebView host serves the document, the bridge and the renderer, and
`packages/miniapp-service-runtime` is a TypeScript runtime for Node and the IDE,
but nothing on the device boots that runtime for an installed version. The M6
spike sends a hand-built tree, and the app ships no service-runtime asset. Wiring
the store's Open action to `MiniAppHostScreen` today would show a page that never
receives `view.render`.

Task 4 therefore ships the detail screen with an `onOpen` seam and no Open button
unless a caller supplies a working launcher. Booting the Service Runtime on the
device (device JavaScript bundle plus the Dart glue over `QjsRuntime` and
`MiniAppWebViewController`) becomes **task 4b** with ADR 039. This keeps the
removal order unchanged: the router does not flip until that launch path exists.
