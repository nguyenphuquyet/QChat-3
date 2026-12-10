# Self-hosting

## Bật/tắt QChat trên VPS

Sau khi SSH vào VPS, chạy `cd /opt/qchat` trước các lệnh dưới đây.
Các lệnh chỉ quản lý stack QChat, không tắt Nginx Proxy Manager hoặc các app khác.

```sh
cd /opt/qchat

# Bật QChat bằng image đã build
docker compose --env-file .env -f infra/compose.vps.yaml up -d --no-build

# Tắt QChat, giữ nguyên container và dữ liệu
docker compose --env-file .env -f infra/compose.vps.yaml stop

# Khởi động lại riêng API và realtime
docker compose --env-file .env -f infra/compose.vps.yaml restart server realtime

# Xem trạng thái
docker compose --env-file .env -f infra/compose.vps.yaml ps -a

# Xem log trực tiếp; Ctrl+C chỉ thoát xem log, không tắt server
docker compose --env-file .env -f infra/compose.vps.yaml logs --tail=100 -f server realtime

# Kiểm tra API qua HTTPS
curl --fail https://chat.nguyenphuquyet.online/api/health
```

`server`, `realtime`, `postgres`, `redis`, `storage`, `gateway` là các dịch vụ
chạy thường trực. `migrate` và `storage-init` hiện `Exited (0)` sau khi hoàn thành
là bình thường. Khi tắt QChat, domain có thể trả lỗi 502 qua proxy.

Build trên VPS dùng chung ổ đĩa 48 GB với dữ liệu Docker, và cache build của
BuildKit từng chiếm tới ~16 GB. Nếu `docker compose … build` dừng với
`no space left on device`, giải phóng cache rồi build lại (image đang chạy không
bị ảnh hưởng):

```sh
docker builder prune -af
df -h /
```

Không dùng `down -v`: tùy chọn `-v` xóa các volume chứa database và file.
`restart` không nạp lại thay đổi trong `.env`. Sau khi sửa biến môi trường của
API/realtime, dùng:

```sh
docker compose --env-file .env -f infra/compose.vps.yaml up -d --no-build --no-deps --force-recreate server realtime
```

Lệnh trên không đổi mật khẩu PostgreSQL hay thông tin kho file đã khởi tạo;
việc đổi các thông tin đó cần quy trình riêng. Thay đổi mã nguồn cần build image
mới theo hướng dẫn cập nhật bên dưới.

## VPS behind Nginx Proxy Manager

The VPS deployment uses `/opt/qchat`, `infra/compose.vps.yaml` and a private
`.env` (mode 600) generated on the server. It does not require another TLS proxy.
Nginx Proxy Manager forwards `chat.nguyenphuquyet.online` to HTTP
`172.17.0.1:3210`, with WebSocket support and the existing certificate enabled.
Port 3210 binds only to the Docker bridge address. PostgreSQL, Redis and S3 ports
are not published. The existing MySQL and other applications are independent.

The VPS configuration uses RustFS 1.0.3 for private S3 storage, because the legacy
MinIO image in the original example is no longer downloadable. The storage-init
job creates the private `qchat-private` bucket and its CORS configuration. Keep
`S3_ENDPOINT=https://chat.nguyenphuquyet.online`; the gateway forwards bucket paths
without rewriting their signed Host or URI. The storage console is disabled.

```sh
cd /opt/qchat
docker compose --env-file .env -f infra/compose.vps.yaml build server
docker compose --env-file .env -f infra/compose.vps.yaml up -d --no-build
# The gateway resolves upstreams through Docker's embedded DNS on every request
# (`resolver 127.0.0.11` + variable `proxy_pass` in `infra/nginx/vps.conf`), so a
# recreated container is picked up within 10 s and no gateway restart is needed.
docker compose --env-file .env -f infra/compose.vps.yaml ps -a
curl --fail https://chat.nguyenphuquyet.online/api/health
# Real end-to-end verification; creates and removes its own temporary records:
docker compose --env-file .env -f infra/compose.vps.yaml exec -T server node --input-type=module < infra/smoke-test.mjs
```

`migrate` runs `prisma migrate deploy` before `server` and `realtime` start, so a
new `apps/server/prisma/migrations` folder is applied by `up -d` alone.

Push needs the Firebase service account, which cannot be committed (GitHub push
protection rejects Google Cloud credentials). Copy it once to
`apps/server/secrets/firebase-service-account.json` before the first build, or
set `FIREBASE_SERVICE_ACCOUNT_FILE` in `.env` to another path inside the image.
Without it the server sends no push; everything else works.

Configure SMTP in `/opt/qchat/.env` and recreate the backend services to enable
verification and password-reset email. No SMTP credentials are included in Git.
For updates, back up PostgreSQL and the `qchat_media` volume first, pull the reviewed
commit, set a new `QCHAT_VERSION` image tag in `.env`, then build and run the commands
above. Never use `down -v` on this deployment. If a migration is incompatible with
the old application, rollback requires a matching database backup as well as the
previous image.

## Mini Apps

A Mini App package is an immutable `.qxpkg` object: its bytes and SHA-256 never
change. Packages are unsigned (ADR 042). They are not reproducible from Git
alone, so back up both the database and the package objects. Two storage modes exist and the
server picks one automatically:

- **S3** — when `S3_ENDPOINT`, `S3_ACCESS_KEY` and `S3_SECRET_KEY` are set,
  artifacts are written to the private bucket (`S3_BUCKET`, default
  `qchat-private`) under `artifacts/<appId>/<buildId>/<sha256>.qxpkg` and source
  archives under `sources/<appId>/<projectId>/r<revision>-<nonce>.zip`. Downloads
  are short-lived presigned URLs.
- **Filesystem** — without S3 credentials, objects are written under
  `MINIAPP_STORAGE_DIR` and served through the HMAC-signed `/api/v1/blob`
  endpoint. `MINIAPP_SIGNING_SECRET` must be a long random value; rotating it
  invalidates outstanding download links only.

The VPS compose file mounts the named volume `miniapps` at
`/var/lib/qchat/miniapps` and sets `MINIAPP_STORAGE_DIR` accordingly, so the
fallback survives container recreation even when S3 is unavailable. Do not use
`down -v`.

```sh
cd /opt/qchat

# Required once: add both values to the private .env (never commit them).
#   MINIAPP_STORAGE_DIR=/var/lib/qchat/miniapps
#   MINIAPP_SIGNING_SECRET=<long random secret>

# Confirm the migration folder is current. `migrate` applies it on every `up`.
docker compose --env-file .env -f infra/compose.vps.yaml run --rm migrate \
  npx prisma migrate status --schema apps/server/prisma/schema.prisma

docker compose --env-file .env -f infra/compose.vps.yaml build server
docker compose --env-file .env -f infra/compose.vps.yaml up -d --no-build
docker compose --env-file .env -f infra/compose.vps.yaml ps -a
curl --fail https://chat.nguyenphuquyet.online/api/health
```

The Mini App schema is applied by these migrations, in order:
`202610240002_mini_apps`, `202611290001_developer_accounts`,
`202611290002_mini_app_projects`, `202611290003_mini_app_builds`,
`202611290004_mini_app_packages`, `202611290005_mini_app_versions`,
`202611290006_mini_app_crashes`, `202611290007_mini_app_audit`,
`202611290008_admin_controls`, `202611300001_retire_legacy_miniapp_review` and
`202611300002_miniapp_owner_developer`. They are additive except the last two:
`001` only drops the retired review tables and the two obsolete version columns,
and `002` rewrites `MiniApp.developerId` from user ids to the owning `Developer`
ids and moves the foreign key with it (it creates the missing developer
accounts and `OWNER` memberships first). Neither touches chat, wallet or media
rows. Back up before `002`: it is the only migration that rewrites existing
`MiniApp` rows.

After deployment, verify the flow with a Developer Center login at `/developer`
(upload a source ZIP, queue a build, download the built package, publish a
release, install from the store) and with the `tests/v1-*.test.ts` suites
against the running image. The legacy Mini App smoke script was removed with the
legacy surface, so a smoke run against a deployed server stays a `BLOCKED`
deployment item until production access exists.

Back up packages with the database:

```sh
# PostgreSQL (apps, projects, builds, packages, versions, releases, events)
docker compose --env-file .env -f infra/compose.vps.yaml exec -T postgres \
  pg_dump -U qchat -Fc qchat > qchat.dump

# Filesystem adapter, when used
docker run --rm -v qchat_miniapps:/data -v "$PWD":/backup alpine \
  tar czf /backup/miniapps.tgz -C /data .

# S3 adapter: sync the private prefix with the credentials the server uses
# aws --endpoint-url "$S3_ENDPOINT" s3 sync s3://qchat-private ./miniapps
```

Restore the database first, then the objects with their original keys:
`MiniAppPackage.storageKey` points at `artifacts/...` and
`MiniAppProject.storageKey` at `sources/...`, so renaming or flattening the
prefix breaks downloads. Validate one released app end-to-end before switching
traffic back.

Objects under the older `miniapps/<appId>/<uuid>` prefix belong to builds of
the retired system. The current platform does not read them; keep them until the
production Mini App export (register row 54) is resolved, because the owner's
decision may still need the original bytes.

### Bundle upload (`/api/v1`)

`PUT /api/v1/projects/:id/bundle` is the only publish path. Studio builds the
ZIP locally with the WeChat toolchain, uploads it, and the server validates the
`qchat-miniapp-bundle` manifest and SHA-256 digests before writing the build,
package and version rows in the same request. There is no compile worker, no
Redis build queue and no signing service; packages are unsigned (ADR 042).

| Process | Command | Purpose |
|---|---|---|
| Server | `pnpm --filter @qchat/server start` | `/api/v1` routes, store, upload ingestion, analytics ingest, package and source downloads |
| Prune | `pnpm --filter @qchat/server telemetry:prune` | daily cron that deletes analytics and crash rows past their window |

`infra/compose.vps.yaml` runs `server` and `realtime`; `up -d` starts them and a
redeploy restarts them. `prune` is a one-shot service under the `tools` profile:
`up -d` never starts it, and the host crontab runs it once a day. The server
image installs `@qchat/miniapp-contracts` and `@qchat/miniapp-wechat-runtime`;
without those workspace manifests in the install layer the image fails with
`MODULE_NOT_FOUND`.

Artifacts live under `artifacts/<appId>/<buildId>/<sha256>.zip` in the same
bucket or `MINIAPP_STORAGE_DIR` as media, so the existing backup steps cover
them.

### Upgrade to the M11 shape

M11 removes the legacy Mini App API and the review workflow. The upgrade is one
migration and one client change, and it is not reversible by image rollback
alone:

1. Back up PostgreSQL and the storage volume or bucket first.
2. Apply `202611300001_retire_legacy_miniapp_review`. It drops the two retired
   review tables and the `format`/`sdkVersion` columns; it does not touch chat,
   wallet or media rows. Historical `miniapps/<appId>/<uuid>` objects are left
   in place for the owner export (register row 54); nothing reads them.
3. Deploy the new image. The legacy Mini App API now answers `404`; any old
   client, cron or script that still calls it must be removed. The mobile store,
   the Developer Center at `/developer` and the console at `/admin` use
   `/api/v1` only.
4. Keep the prune job running: analytics/crash rows grow without it. `prune`
   runs from the host crontab.
5. Rollback: restore the pre-upgrade database backup and the previous image
   together. An image-only rollback would run code that expects the dropped
   columns.

### Telemetry retention (`/api/v1`)

Analytics and crash rows are pruned by a cron entry point, not by a request
(ADR 033). Run it once a day from the host or a scheduler:

```
# crontab -e on the VPS host
15 3 * * * cd /opt/qchat && docker compose --env-file .env -f infra/compose.vps.yaml run --rm --no-deps -T prune >> /home/ubuntu/qchat-prune.log 2>&1
```

It deletes analytics rows older than 90 days and crash rows older than 180 days,
then prints one JSON line with both cutoffs and the counts. The read routes
apply the same window, so a late or missing run does not make an endpoint wrong;
it only lets the tables grow. The job needs the same `DATABASE_URL` as the API
and nothing else.

### Audit log (`/api/v1`)

Every audited mutation writes one `MiniAppAuditEvent` row, and migration
`202611290007_mini_app_audit` installs a trigger that refuses `UPDATE`, `DELETE`
and `TRUNCATE` on that table (ADR 034). The API role needs `INSERT` and
`SELECT` only; the trigger is the guard if a role has more.

The rows carry a SHA-256 chain. `GET /api/v1/audit?verify=1` recomputes the
newest 1,000 rows and reports the first broken `seq`; a tail truncation cannot
be detected by the chain, so take an off-host copy regularly:

```
# with an operator session token that has the `audit` section
curl -fsS -H "Authorization: Bearer $TOKEN" \
  "https://chat.example.com/api/v1/audit?format=csv" \
  > /var/backups/qchat/audit-$(date -u +%Y%m%dT%H%M%SZ).csv
```

The export is oldest first and capped at 5,000 rows per request; use the
`after` cursor on the JSON route for older history. Audit rows are kept
indefinitely and are not part of the telemetry prune.

The VPS has run this shape since 2026-11-30 (`/opt/qchat`, image
`qchat-backend:20261130-d97c058` built from `d97c058`): `worker` and the daily
`prune` cron are live beside `server` and `realtime`. On 2026-12-01 the checkout
moved to `ab03cdc` and the stack to `qchat-backend:20261201-ab03cdc`, the first
image built after ADR 042 removed signing: `up -d --remove-orphans` removed the
`qchat-signer-1` container and the migration
`202612010001_unsigned_packages` dropped `MiniAppPackage.keyId`. The
`qchat_signerkeys` volume is the only signing remnant; keep it until
`qchat-backend:20261130-6b8fdcf` (the rollback image, which still signs) leaves
rotation, then `docker volume rm qchat_signerkeys`. The developer account for
the Developer Center and the first end-to-end build still need a real upload
from the owner; no automated check covers that.

On 2026-12-06 the checkout moved to `b000731` and the stack to
`qchat-backend:20261206-b000731`. This is the first image after the Slice 6
cutover: `PUT /api/v1/projects/:id/bundle` ingests the Studio ZIP synchronously,
so the compile worker and its Redis queue are gone. `up -d --remove-orphans`
removed `qchat-worker-1`. `prisma migrate status` reports up to date, and
`infra/smoke-test.mjs` passes on HTTPS, database, Redis, chat, media and admin.
Backups taken first: `/opt/qchat/backups/qchat-20261206-102935-pre-b000731.dump`,
`qchat_media-20261206-102935.tgz`, `qchat_miniapps-20261206-102935.tgz` and
`.env.bak-20261206-102935-before-b000731`; the rollback image is
`qchat-backend:20261203-aa4da82`. The bundle route answers `BODY_REQUIRED`
without a body; a real upload still needs a developer session and a Studio
build.

Later on 2026-12-06 the checkout moved to `88acb32` and the stack to
`qchat-backend:20261206-88acb32`. This is the store hotfix: a `stable` release
whose package is still `qxpkg` is hidden instead of making
`GET /api/v1/store/apps` answer `PACKAGE_MANIFEST_INVALID` for every user. The
image was built on the VPS from `88acb32`; `.env` pins that tag and
`qchat-backend:20261206-b000731` is the rollback. No migration ran. `curl
http://172.17.0.1:3210/api/health` returns `{"ok":true}`, the server container is
healthy, and the store route answers `401 UNAUTHORIZED` without a session. A
read-only `prismaStoreStore.list()` inside the container returns only
`novel.quyet` 1.0.1; the legacy `apitest.quyet`, `coffeego.quyet` and
`qchat.demo` releases are `APP_NOT_FOUND`.

On 2026-12-09 the checkout moved to `8ce06e4` and the stack to
`qchat-backend:20261209-8ce06e4`. This is the Ant Design rewrite of the two
operator surfaces: `/admin` and `/developer` keep their routes but render the
default antd theme, and the console gains a generic Prisma-model browser
(`/api/v1/admin/data`, proxied at `/api/admin/v1`) plus a cookie-aware
`/api/admin/legacy/*` bridge for the older user, report, payment, link and
device routes. No migration ran and the Prisma schema did not change, so an
image-only rollback is enough: `qchat-backend:20261206-88acb32` remains the
previous image. Backups taken first:
`backups/qchat-20261209-083744-pre-8ce06e4.dump`,
`qchat_media-20261209-083744.tgz`, `qchat_miniapps-20261209-083744.tgz` and
`.env.bak-20261209-083744-before-8ce06e4`. `curl https://chat.nguyenphuquyet.online/api/health`
returns `{"ok":true}`, `/admin` and `/developer` answer `200` with the
server-rendered `antd-cssinjs` style tag, `/api/admin/session`,
`/api/admin/legacy/stats`, `/api/admin/v1/admin/data` and `/api/v1/store/apps`
answer `401` without a session, and `infra/smoke-test.mjs` passes on HTTPS,
database, Redis, registration, chat, WebSocket delivery, media, moments and
admin authorization. The data browser itself still needs an operator sign-in to
exercise, so the live check covers its `401` path only.

Later on 2026-12-09 the stack moved to `qchat-backend:20261209-25a6e23` for the
admin shell fix (`25a6e23`): the header keeps its 64 px height with a normal
line height and sticks to the top on scroll, the mobile layout replaces antd's
zero-width sider with a drawer opened from a menu button, the page background is
antd's `#f5f5f5`, and the list tables scroll inside their card instead of
widening the page. The database backup before the rebuild is
`backups/qchat-20261209-090338-pre-25a6e23.dump`; the rollback image is
`qchat-backend:20261209-8ce06e4`. No migration ran. `/api/health` still returns
`{"ok":true}` and the `991.98px` matchMedia string is present in the served
admin chunk, which confirms the container runs the new shell.

Later that day the stack moved again to `qchat-backend:20261209-43e039f` for the
Developer Center category picker (`43e039f`): the create and edit forms now
choose one of the twelve store categories (the `miniAppsCat*` list the mobile app
labels) by Vietnamese name instead of typing a slug, and the overview shows that
name. Backup `backups/qchat-20261209-093142-pre-43e039f.dump`, rollback image
`qchat-backend:20261209-25a6e23`, no migration. `/api/health` returns
`{"ok":true}`, `/developer` answers `200`, and the served chunk contains the new
form hint.

Later on 2026-12-09 the checkout moved to `f9f1751` and the stack to
`qchat-backend:20261209-f9f1751` for two-way voice/video calls (`f9f1751`). The
mobile app now keeps one call in a global `CallController` painted by a
`CallHost` overlay mounted in `WidgetsApp.router`'s builder, so an incoming call
rings on any screen, the caller can minimise and restore it, a video call can be
answered with voice only, and the active call can switch to voice or flip the
camera. The realtime worker's `call:offer` now carries `conversationId` so the
callee can resolve the caller, and it relays only between the two members of a
`DIRECT` conversation; end reasons (`REJECTED`, `BUSY`, `CANCELED`, `ENDED`,
`FAILED`, `TIMEOUT`) travel in `data`. Server and realtime share the same image,
so one build covers both. No Prisma migration ran and the schema did not change;
the rollback image is `qchat-backend:20261209-43e039f`. Backups taken first:
`backups/pre-call-20261209-180206.sql.gz` (plain SQL, gzip-tested) and
`.env` copy `backups/env-pre-call-20261209-180206`. `qchat-server-1` and
`qchat-realtime-1` are up on the new tag, `https://chat.nguyenphuquyet.online/api/health`
returns `{"ok":true}`, `/admin` and `/developer` answer `200`, `pnpm typecheck`
passes and the Flutter call-overlay tests pass 8/8. The follow-up `ff93958`
guards against a cancel that lands while the microphone or camera is still
opening; it is mobile-only, so the checkout was fast-forwarded to `ff93958`
without rebuilding the image. Real WebRTC media and the ringing flow still need
a device; calls to a backgrounded or killed app need push plus
CallKit/ConnectionService, which are not implemented.

Later on 2026-12-09 the checkout moved to `6f8fa96` and the stack to
`qchat-backend:20261209-6f8fa96` for call logs and the six-character password.
The realtime worker now writes a finished call as a normal `CALL` message
(`kind = "CALL"`, `text` holds `{callId, kind, status, duration}`, `clientId` is
the call id so a retried end or the ringing timeout cannot duplicate it) and
pushes it through the outbox as `message:new`; `call:end` and the timeout both
call `recordCallMessage`, and the mobile chat renders the log with
`CallMessageCard` while the conversation list and search show a readable
preview. The password minimum dropped from 12 to 6 in the register schema and
the change/reset routes. No Prisma migration ran and the schema did not change;
the rollback image is `qchat-backend:20261209-f9f1751`. Backups taken first:
`backups/pre-calllog-20261209-191346.sql.gz` (plain SQL, gzip-tested) and
`.env` copy `backups/env-pre-calllog-20261209-191346`. `qchat-server-1` and
`qchat-realtime-1` are up on the new tag, `https://chat.nguyenphuquyet.online/api/health`
returns `{"ok":true}`, `/admin` and `/developer` answer `200`, `pnpm typecheck`
and the 235 node tests pass, `flutter analyze` is clean and the call/chat tests
pass. The mobile half of this change (call log rendering, front-camera default,
`CameraLensType.normal` for the QR scanner, the 6-character label) ships in the
app build, not the VPS image.

Later on 2026-12-09 calls moved from peer-to-peer WebRTC to a LiveKit SFU,
because video still failed to connect on real mobile networks even with a TURN
relay. Socket.io keeps ringing, accept/reject, busy and the `CALL` log message;
only the media path changed. The server now mints a room-scoped LiveKit JWT at
`GET /api/calls/token?callId=`: it reads the `CallSession`, allows only its
caller or callee while the status is `RINGING`/`ACTIVE`, signs `video.room =
call-<callId>` with `LIVEKIT_API_SECRET` and returns the `LIVEKIT_URL`. The new
`livekit` service runs `livekit/livekit-server:v1.13.11` with
`infra/livekit/livekit.yaml`, gets one `key: secret` pair through
`LIVEKIT_KEYS`, publishes `7881/tcp` and `50000-50100/udp`, and uses
`use_external_ip: true` (the log confirms it discovered `18.138.228.21` via
STUN). The gateway proxies `wss://chat.nguyenphuquyet.online/livekit` to
`livekit:7880`, stripping the prefix so the SDK's `/livekit/rtc/v1` becomes
`/rtc/v1`; a bare `HEAD /livekit` returns 200 for the SDK's connectivity probe,
and the WebSocket upgrade header is only sent when the client asks for it. The
image is `qchat-backend:20261209-f66bc44` (commit `f66bc44`), with the nginx
follow-up `1215c86` applied from the checkout without a rebuild because the
gateway mounts `infra/nginx/vps.conf`; the rollback image is
`qchat-backend:20261209-6f8fa96`. Backups taken first:
`backups/pre-livekit-20261209-195729.sql.gz` (plain SQL, gzip-tested) and
`.env` copy `backups/env-pre-livekit-20261209-195729`. `qchat-livekit-1`,
`qchat-server-1` and `qchat-realtime-1` are up, `/api/health` returns
`{"ok":true}`, `/admin` answers 200, an unauthenticated `/api/calls/token`
returns 401, and `nginx -t` passes. A token signed with the same key/secret and
the same `video.room` claims as `calls.ts` was accepted by LiveKit (`OPEN`, room
`call-selftest`), and an HTTP/1.1 WebSocket probe to `/livekit/rtc` returns 401
from LiveKit (the path reaches it) instead of 404; HTTP/2 clients must use
RFC 8441, so a plain `curl` over HTTP/2 is not a valid probe. **The cloud
security group must still open TCP 7881 and UDP 50000-50100**: the ports listen
inside the VPS and Docker maps them, but `Test-NetConnection 18.138.228.21 -Port 7881`
from outside still fails, so voice and video cannot connect until those rules
exist. The mobile app now uses `livekit_client 2.15.0` with
`flutter_webrtc 1.7.0`; both voice and video join LiveKit, the front camera is
the default, and the call overlay renders `VideoTrackRenderer`. Media still
needs a real device test.

## App update notifications

The admin console has an **Cập nhật ứng dụng** section (`updates` permission)
backed by the `AppRelease` table. Each row is one build for `android` or `ios`:
version, build number, download URL, notes, `force` and `enabled`. The newest
enabled row is the release the app compares itself against.

On launch the mobile client calls the public
`GET /api/app/update?platform=android&version=1.1.0&build=6` (no Bearer token,
so the dialog also appears on the sign-in screen). The response is
`{updateAvailable, latest:{version,build,force,url,notes}}`. When an update
exists the app shows a QChat dialog with **Để sau** and **Cập nhật ngay**;
**Cập nhật ngay** opens `latest.url` with `url_launcher`. If the row has
`force` on, the dialog has no **Để sau**, cannot be dismissed by tapping the
barrier or pressing back, and stays open after the link opens.

Deploying the feature needs one migration (`202612090001_app_releases`) and a
server rebuild; no new environment variable is required. After deploying,
open the admin console and add the current version first, then add the next
build and mark it forced only when older clients must stop.

The feature was deployed on 2026-12-09 as image
`qchat-backend:20261209-4699ab8` (commit `4699ab8`) after taking
`backups/pre-updates-20261209.sql.gz`. The `migrate` job applied
`202612090001_app_releases`, `server`, `realtime` and `gateway` were recreated,
and `qchat-server-1` reports healthy. Verification: `/api/health` is 200,
`/admin` is 200, unauthenticated `/api/admin/legacy/updates` is 401, and a
temporary `android` row (version `1.1.1`, build 7) made
`GET /api/app/update?platform=android&version=1.1.0&build=6` answer
`{"updateAvailable":true,...}` while build 7 answered `false`; the probe row
was then deleted. A follow-up build (`4699ab8`) requires an enabled release to
carry a link, so the app can never receive a row it cannot open. The rollback
image is `qchat-backend:20261209-f66bc44`.

## Deep links

QChat answers two link forms that lead to the same screens:

| Link | Opens |
| --- | --- |
| `qchat://user/<qchatId>` / `https://chat.nguyenphuquyet.online/u/<qchatId>` | profile lookup (`/user?q=…&from=qr`) |
| `qchat://chat/<id>` / `https://…/chat/<id>` | conversation |
| `qchat://group/<id>` / `https://…/group/<id>` (also `/g/<id>`) | conversation |
| `qchat://miniapp/<appId>` / `https://…/miniapp/<appId>` | Mini App store detail; `?channel=dev` is preserved |
| `qchat://pay/<qchatId>` / `https://…/pay/<qchatId>` | transfer screen with that recipient |
| `qchat://moments[?authorId=…]` / `https://…/moments[?authorId=…]` | moments feed |
| `qchat://scan` / `https://…/scan` | QR scanner |
| `qchat://settings[/<kind>]` / `https://…/settings[/<kind>]` | settings |
| `qchat://profile` / `https://…/profile` | own profile |
| `qchat://friends` / `https://…/friends` | friends |
| `qchat://stickers[/<id>]` / `https://…/stickers[/<id>]` | sticker store |
| `qchat://media/<id>` / `https://…/media/<id>` | media viewer |

The app half lives in `apps/mobile/lib/core/links/deep_link.dart`; a link is
gated on the session like a push tap, so a cold start restores the account
first. `qchat://` is the **only** scheme the builds register — Android
`MainActivity` has a single `VIEW`/`BROWSABLE` filter for it, iOS lists it in
`CFBundleURLTypes` — and it is the form the QR codes carry. It needs no server
support and no signing identity, so it works on every build.

The https pages are ordinary web pages, served by the Next app at
`app/[...rest]/page.tsx`: each shared path renders a landing page with
**Mở trong QChat** (the matching `qchat://…` URL), the download links from the
admin console, and a 404 for anything that is not a QChat destination. A browser
stays in the browser; it is the user who taps the button that opens the app.

That is deliberate: Android App Links and iOS Universal Links would need
`/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association`
matching a *stable* release certificate, and the GitHub workflow signs release
APKs with a per-runner debug keystore and produces an unsigned IPA. Claiming the
domain without that would fail verification and hide the useful web page, so no
`autoVerify` filter and no `associated-domains` entitlement ship. If a fixed
release keystore and an Apple team are ever configured, this is the place to add
them back.

Verification after deploying:

```sh
curl -fsS https://chat.nguyenphuquyet.online/u/<qchatId> | grep -o 'qchat://[^"<]*'
curl -fsS https://chat.nguyenphuquyet.online/miniapp/<appId>?channel=dev | grep -o 'qchat://[^"<]*'
# Anything that is not a QChat destination answers 404.
curl -o /dev/null -s -w '%{http_code}\n' https://chat.nguyenphuquyet.online/not-a-link
```

A `channel=dev` Mini App link opens the store detail with the channel in the
URL; installing from the dev channel is not implemented yet.

The feature was deployed on 2026-12-10 as image
`qchat-backend:20261210-4ff39f2` (commit `4ff39f2`) after taking
`backups/pre-deeplink-20261210-183556.sql.gz` and a copy of the environment at
`backups/env-pre-deeplink-20261210-183556`. The deploy needed no migration;
`migrate` still ran (exit 0), `server` and `realtime` were recreated and report
healthy. Verification: `/api/health` is `{"ok":true}`, `/admin` and `/developer`
are 200, every shared path (`/u/`, `/chat/`, `/group/`, `/g/`,
`/miniapp/…?channel=dev`, `/pay/`, `/moments`, `/scan`, `/settings/…`,
`/profile`, `/friends`, `/stickers/…`, `/media/`) answers 200 with the matching
`qchat://` link, and an unknown path answers 404. The rollback image is
`qchat-backend:20261209-4699ab8`.

The same day, image `qchat-backend:20261210-e4e2c02` (commit `e4e2c02`) dropped
the OS-level half: the Android `autoVerify` filter, the iOS associated-domain
entitlement, `next.config.ts`, the `/.well-known/*` route handlers and the two
signing variables are gone, because the CI signing identity cannot verify them.
Deployed without a new migration (`migrate` exit 0, `server` healthy).
Verification: `/api/health` is `{"ok":true}`, every shared path still answers 200
with its `qchat://` link, `/.well-known/assetlinks.json` and
`/.well-known/apple-app-site-association` now answer 404, and an unknown path
still answers 404. The rollback image is `qchat-backend:20261210-4ff39f2`.

## Next.js upgrades

`next build` refuses to run when the installed Next.js is affected by a published
security advisory; the message points at `next upgrade --agent=security`. The
repository pins an exact version in `package.json`, so the fix is an explicit
bump:

```sh
pnpm add -w next@<version>   # from the workspace root
pnpm install --frozen-lockfile
pnpm db:generate && pnpm typecheck && pnpm test
pnpm build
```

`apps/server/next.config.ts` sets `experimental.agentUpgrade = "security"` so the
check keeps running on every build instead of silently accepting an old release.
CI and Docker builds are not blocked by the advisory (only an interactive local
`next build` is), which is why a version bump can ship separately from a feature.

Deployed on 2026-12-10 as image `qchat-backend:20261210-b314212` (merge commit
`b314212`, Next.js 16.4.2 → 16.5.1). No migration. `server` boots with
`▲ Next.js 16.5.1`, `/api/health` is `{"ok":true}`, `/admin`, `/developer` and the
shared landing pages are 200, `/.well-known/*` and unknown paths are 404. The
rollback image is `qchat-backend:20261210-e4e2c02`.

The first attempt on this VPS failed at image export with `no space left on
device`: BuildKit's cache had grown to 16 GB on a 48 GB disk. `docker builder
prune -af` freed it (see the note at the top) and the rebuild succeeded.

## Original standalone TLS example

1. Install Docker Engine and Compose on a Linux VPS. Configure DNS names for API/realtime and private media. Restrict database, Redis, MinIO console and service ports to the Docker network.
2. Copy `.env.example` to `.env`. Generate independent random database, storage and JWT secrets. Set the real API web origin and S3 endpoint. Never commit `.env`.
3. Put a certificate covering both names and its private key at `infra/certs/fullchain.pem` and `infra/certs/privkey.pem`. Update the two nginx server names. Configure certificate renewal outside the container.
4. Run `docker compose --env-file .env -f infra/compose.yaml up --build -d`. The migration job must complete before server/gateway start.
5. Create `qchat-private` in MinIO using an administrative client on the private network. Keep the bucket private. Configure bucket CORS for the exact Flutter web origin, with PUT/GET/HEAD and Content-Type allowed. The same S3 endpoint must be reachable from browsers and containers so signatures match.
6. Configure SMTP credentials for verification/reset. The server returns EMAIL_NOT_CONFIGURED when no provider exists; it never fakes delivery.
7. Build Flutter with `--dart-define=API_URL=https://chat.example.com/api --dart-define=REALTIME_URL=https://chat.example.com`. Web media and camera require HTTPS except localhost.
8. The admin console is at `/admin` on the Next.js service. Promote a specific existing user to ADMIN through an audited operational database procedure; there is no default admin or shared password.

The current Compose deployment has not been executed in this Windows environment. The admin UI is served by the main Next.js application to share authorization and avoid an additional public origin. Calls use the LiveKit service described above; background calling and media scanning still require further implementation/configuration before production. Push notifications are implemented end to end; the Android client config is committed, while the Firebase service account must be copied to `apps/server/secrets/` on the VPS because GitHub rejects Google credentials in a push. See [PUSH-NOTIFICATIONS.md](PUSH-NOTIFICATIONS.md).

## Backup and restore

Take encrypted PostgreSQL dumps with `docker compose -f infra/compose.yaml exec -T postgres pg_dump -U qchat -Fc qchat > qchat.dump`. Back up the private MinIO bucket with an S3-compatible backup client and retain its encryption/access configuration. Mini App builds live in the same bucket (`miniapps/` prefix) or in the `miniapps` volume when S3 is not configured; back them up with the database, because `MiniAppVersion.storageKey` is meaningless without the objects. Store backups off-host with restricted access. Redis holds transient coordination; its loss must not delete messages.

Restore to an isolated environment first using `pg_restore --clean --if-exists --no-owner`, restore media objects with unchanged keys, and validate counts and account/message access before switching DNS. Revoke sessions and rotate secrets if the backup was exposed. Practice restore drills; backups are not verified until restored.

## Retention

The current account-delete endpoint disables the account and revokes sessions; it does not purge all personal data. Export currently caps each collection at 1,000 records. A complete retention/export/purge job and legal policy are release blockers. No production retention promise is made by this baseline.
