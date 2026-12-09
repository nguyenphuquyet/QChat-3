# QChat

Flutter messaging application drawn by the QChat design system, with a Next.js REST backend, PostgreSQL/Prisma, Redis, a standalone Socket.IO gateway, and private S3/MinIO media. It also hosts the QChat Mini App platform: WeChat-style WXML/WXSS/JavaScript apps packaged as signed `.qxpkg` files, run in an isolated JavaScript engine and a system WebView. Source is implemented in this workspace; no fake chat API or seeded user conversations are used.

**Status: incomplete, not production-ready.** Read [implementation and verification status](STATUS.md) before deployment.

## Requirements

- Node.js 24 and pnpm 10.11.0
- Flutter 3.47.7 / Dart 3.13.5 (resolved package versions in `apps/mobile/pubspec.lock`)
- PostgreSQL 17, Redis 7, private S3-compatible storage
- Android SDK/JDK for APK builds; macOS/Xcode for iOS
- Rust stable and the Tauri v2 system dependencies for `apps/miniapp-ide` desktop builds (optional)

## Backend

```sh
pnpm install --frozen-lockfile
pnpm db:generate
# Set DATABASE_URL, REDIS_URL, JWT_SECRET and WEB_ORIGIN in the process environment.
pnpm db:migrate
pnpm --filter @qchat/server dev
pnpm --filter @qchat/realtime dev
```

For local Flutter web, use `WEB_ORIGIN=http://localhost:8080`. The REST base is `http://localhost:3000/api` and realtime is `http://localhost:3001`. Production requires HTTPS/WSS. See [deployment](docs/DEPLOYMENT.md) for Docker Compose and backups.

## Flutter on Chrome

```sh
cd apps/mobile
flutter pub get --enforce-lockfile
flutter run -d chrome --web-port 8080 --dart-define=API_URL=http://localhost:3000/api --dart-define=REALTIME_URL=http://localhost:3001
```

Or build and serve the release bundle:

```sh
cd apps/mobile
flutter build web --release
cd ../..
node scripts/serve-web.mjs
```

Open `http://localhost:8080` in Chrome. Dependencies and SDK are installed locally under `.tools/flutter` in this workspace. The Windows SDK path contains spaces, which currently triggers a native-hook tool error; a temporary `subst Q: "E:\Qchat APP"` alias allows invoking `Q:\.tools\flutter\bin\flutter.bat` from a path without spaces. The alias does not move files.

Register two real accounts, send and accept a friend request, then open the friend from Contacts. Verify text delivery with two browser profiles or separate devices; browsers sharing one origin/profile also share secure storage and should not be used as independent accounts.

## Automatic builds (GitHub Actions)

The server root opens the admin console at `/admin`. It uses Tailwind CSS,
self-hosted Manrope and Lucide icons. An existing account with the `ADMIN` role
can view real metrics, search users, lock/unlock accounts, resolve reports and
review the audit trail. Private message bodies are not exposed.

Mobile sessions now remain valid until logout or administrative/security
revocation. Access tokens still expire after 10 minutes and renew with the
session's stable, server-hashed refresh secret. Valid existing sessions migrate
to non-expiring sessions; already expired/revoked sessions require one new login.
Retrying a refresh after a dropped response no longer revokes the session.

Chat attachments cache their bytes and geometry in the account's local cache.
Videos reuse those bytes for the thumbnail and full-screen player; native players
use a temporary file that is removed on disposal. Clear storage in app settings
to remove the persistent media cache. The in-memory media cache is capped at 64 MB.

Three independent workflows run on pushes to `main`, pull requests that change
their respective paths, or manually from **Actions → Run workflow**:

- **Flutter app** (`.github/workflows/flutter.yml`): Flutter 3.47.7, dependency lock
  verification, analysis and tests, then separate Android APK, web and unsigned iOS builds.
  Download `qchat-android-<commit>`, `qchat-web-<commit>` and
  `qchat-ios-unsigned-<commit>` from the run's Artifacts.
  The macOS job builds with `flutter build ios --release --no-codesign` and packages
  `Payload/Runner.app` as `qchat-unsigned.ipa`. No Apple certificate or provisioning
  profile is required to build; the IPA must be signed before installation on an iPhone.
  Emulator builds are also available as `qchat-android-emulator-<commit>` (debug APK
  for x64/ARM64) and `qchat-ios-simulator-<commit>` (`qchat-ios-simulator.zip`
  containing `Runner.app`, for iOS Simulator/Appetize). Use the simulator ZIP,
  not the device IPA, when uploading an iOS build to Appetize.
  The two iOS jobs run on every trigger of this workflow, including Android-only
  commits; there is no change detection that skips them.
  Linux runs the UI rendering tests; pixel golden comparisons currently run only on Windows.
- **Server** (`.github/workflows/server.yml`): Node 24 / pnpm 10.11.0, Prisma generation,
  TypeScript checks (including realtime), unit tests, and a Docker build that runs
  the Next.js production build. Download `qchat-server-<commit>` and load its image
  with `docker load -i qchat-server.tar`. The image includes the REST server and
  realtime gateway; its default command starts REST. To start the gateway instead,
  pass `pnpm --filter @qchat/realtime start` as the container command. Supply the
  backend environment and service connections at runtime as with local deployment.
- **Mini App Studio** (`.github/workflows/miniapp-ide.yml`): Node 24 / pnpm 10.11.0,
  IDE typecheck, web build, bundled build-sidecar verification and a legacy-surface
  guard, then Tauri installers on Windows (NSIS + MSI), macOS (DMG) and Ubuntu
  (DEB/AppImage). Download `qchat-miniapp-studio-<os>-<commit>`. Installers bundle the
  compiler sidecar and, when the build passes `--with-node`, a Node runtime; they
  are unsigned.
- **Legacy guard** (`.github/workflows/legacy.yml`): runs
  `node scripts/check-legacy-removal.mjs` on every push and pull request. It greps
  all tracked files for the retired Mini App runtime identifiers and fails on any
  reference outside the reasoned allowlist in the script.

In **Settings → Secrets and variables → Actions → Variables**, set `API_URL`
(including `/api`) and `REALTIME_URL` to your reachable backend URLs before building
the Flutter app for devices. If unset, the app and CI builds use
`https://chat.nguyenphuquyet.online/api` for REST and
`https://chat.nguyenphuquyet.online` for Socket.IO. The reverse proxy must route
`/api` to the REST server and `/socket.io/` to the realtime gateway.
These URLs are compiled into the app; they are not secrets. The Android APK uses
the existing debug signing configuration and is for testing, not Play Store release.
APK/web/IPA artifacts are kept for 14 days; server images for 7 days. No automatic
deployment or live-service integration tests are performed by these workflows.

### Local checks

```sh
pnpm typecheck
pnpm test
pnpm build
# Desktop IDE frontend (Rust required only for tauri dev/build):
cd apps/miniapp-ide && corepack pnpm typecheck && corepack pnpm build
# Requires running real backend/gateway/database/Redis:
TEST_API_URL=http://localhost:3000/api TEST_REALTIME_URL=http://localhost:3001 pnpm test:integration
cd apps/mobile
flutter analyze
flutter test
flutter build web --release
```

Integration tests skip explicitly when TEST_API_URL is unset. A skipped test is not a pass.

## Structure

### Offline behavior

After signing in once, the saved account opens immediately on restart. Cached API
responses (including chats, contacts and profile) render first while fresh data is
requested in the background. Saved chat history renders before synchronization.
Connection failures show a non-blocking banner with Retry; the app retries session
recovery every 15 seconds. Home navigation remains available even without cached
data. Cache stays scoped to each account and is cleared on successful logout.
Only content already downloaded is available offline; this does not cache remote
media files or guarantee a first-ever browser page load without internet.

### Directories

- `apps/mobile`: Flutter QChat design system, authentication, chats, contacts, groups, Moments, profile, settings and initial WebRTC client.
- `apps/server`: Next.js API, domain modules, Prisma schema and SQL migration.
- `apps/realtime`: authenticated gateway and transactional outbox delivery.
- `apps/admin`: admin interface served through Next.js `/admin`.
- `apps/miniapp-ide`: Tauri desktop Studio for WXML Mini App projects; see `apps/miniapp-ide/README.md`.
- `packages/miniapp-*`: Mini App contracts, compiler, service and view runtimes, device host and test harness. See `docs/MINIAPPS.md` and `docs/MINIAPP-DEVELOPER-GUIDE.md`.
- `packages/contracts`: strict shared Zod schemas.
- `infra`: Dockerfiles, Compose, HTTPS/WSS reverse proxy.
- `tests`: contract/security unit tests and real-service integration scenario.

No end-to-end encryption is claimed. Private message content is stored server-side. Full push/background-call support and several advanced UI flows remain unfinished.
"# Trigger CI" 
