# ADR 036 — The v1 Admin Console and operator controls

- **Status:** ACCEPTED (implemented in M9 task 14)
- **Date:** 2026-11-29
- **Milestone:** M9 (Admin Console)
- **Implements:** the Admin Console row in the M9 plan (`STATUS.md` §20.2),
  the operator mutations from the `/api/v1` route map and the browser surface
  at `apps/admin/v1/console.tsx`.

## Context

M9 tasks 3–13 built the developer side of `/api/v1`: apps, projects, builds,
packages, versions, releases, permissions, analytics, crashes and the audit
log. The operator side existed only as three mutations in the route map:

```
POST /admin/apps/:appId/suspend
POST /admin/apps/:appId/revoke
POST /admin/keys/:id/revoke
```

The legacy console (`apps/admin/dashboard.tsx`, 125 KB) still talks to
`/api/admin/*`, which proxied the legacy `/api/miniapps/*` surface and kept an
access token in `sessionStorage`. That surface was removed in M11, and the
legacy console had no path to the v1 crash data or the v1 audit chain.

Three constraints shape this task:

1. **The operator must find the row it acts on.** Developer reads are scoped to
   the caller's own developer account, so an operator cannot use them to look
   up another account's app, key or crash. Mutations without reads are
   unusable from a browser.
2. **An operator action needs a durable explanation.** "Suspended" without a
   reason is indistinguishable from a bug, and the developer has no way to
   learn why a release stopped serving.
3. **No access token in JavaScript.** The v1 Developer Center already keeps the
   refresh secret in an httpOnly cookie and exchanges it server-side
   (ADR 035). The admin console must use the same rule, not the legacy
   `sessionStorage` token.

## Decision

### 1. A separate admin module, and four read routes

`apps/server/src/modules/v1/admin/` owns an `AdminStore` interface and its
Prisma implementation. It does not import the apps, developers, crashes or
audit modules (ADR 007); it reads the same tables through its own queries, and
the composition root injects it like every other module.

The route map is extended with the minimum reads an operator page needs:

```
GET  /admin/apps                 search all apps by id/name/developer + status
GET  /admin/keys                 search all developer keys by name/prefix/developer
GET  /admin/crashes              grouped crashes across apps
GET  /admin/crashes/:id          one report with its stack
```

Audit search is **not** duplicated: it stays on `GET /audit` (task 12), which
already supports filters, paging, `verify=1` and the CSV export.

### 2. App lifecycle: suspend is conditional, revoke is final

`suspend` only accepts a `PUBLISHED` app and moves it to `SUSPENDED`. `revoke`
accepts any app that is not already `REVOKED` and moves it to `REVOKED`, after
which no transition exists (the table lives in
`src/modules/v1/shared/app-status.ts`, shared by the apps and admin modules).

Both mutations require a reason of 3–500 characters. It is stored on the app
row as `statusReason` with `statusChangedAt`, so the next operator sees the
history and the developer can read it from `GET /apps` (the developer
`AppView` now carries both fields). The router writes
`admin.app.suspend` / `admin.app.revoke` to the audit chain (ADR 034).

Concurrency is handled with a conditional `updateMany`: the `where` includes
the expected current status, and a loser sees `APP_ALREADY_SUSPENDED`,
`APP_NOT_PUBLISHED`, `APP_REVOKED` or `APP_ALREADY_REVOKED` instead of
overwriting a newer decision.

### 3. Key revocation records why

`POST /admin/keys/:id/revoke` sets `revokedAt` and `revokeReason` only while
`revokedAt` is null. A second attempt is `409 KEY_ALREADY_REVOKED`. The key
list returns the prefix, scopes, owner and dates; the secret and its hash are
never selected. The audit action is `admin.key.revoke`.

### 4. Crash triage across apps

`GET /admin/crashes?days=1..90&appId=<appId>&limit=1..100` groups by
`(miniAppId, fingerprint)` in the database, then takes the newest row per
group for the message, version and the id the console opens. `total` is the
number of reports in the window, not the number of groups. An unknown `appId`
is `404 APP_NOT_FOUND`. `GET /admin/crashes/:id` returns one report with its
stack; a malformed id is `VALIDATION_ERROR`.

### 5. Authorization: `miniapps` for actions, `audit` for the log

Every admin route is `access: "operator"`, which proves the caller manages at
least one section. Each handler then requires the exact section:

- apps, keys and crashes: `canManage(auth, "miniapps")`;
- audit: `canManage(auth, "audit")` (unchanged, task 12).

A manager holding only `audit` therefore cannot suspend an app or read crash
data, and a manager holding only `miniapps` cannot read the audit chain. A full
`ADMIN` passes both.

### 6. `qchat_admin`, a manager gate and one shared proxy

`app/api/admin/session/route.ts` mirrors the developer session route with the
cookie name `qchat_admin`:

- `POST` signs in with `authRoute("login")`, loads the user, and refuses
  (`403 FORBIDDEN`) a signed-in account that is not a manager. The session row
  created by that attempt is revoked, so a non-manager cannot accumulate admin
  sessions.
- `GET` re-checks the cookie on every page load; a user whose sections were
  taken away while the cookie was alive has the session revoked and the cookie
  deleted.
- `DELETE` revokes the session and clears the cookie.

`src/services/v1-proxy.ts` now holds the proxy that task 13 wrote inside the
developer route. Both `/api/developer/v1/*` and `/api/admin/v1/*` call it with
a cookie name; the admin call adds `manager: true`, so a non-manager is
refused before a route runs. The CSRF header, public-origin forwarding and
`Cache-Control: no-store` rules are unchanged (ADR 035).

### 7. The console at `/admin` replaced the legacy one

`apps/admin/v1/console.tsx` is one client component with four sections:

- **Apps** — search and status filter, suspend (only `PUBLISHED`) and revoke
  (not `REVOKED`), each through a reason dialog that shows the stored reason on
  the row afterwards.
- **API keys** — search and state filter, revoke with a reason, revoked reason
  shown on the row.
- **Crashes** — 1/7/30/90-day window and optional exact app id, grouped list,
  and the newest stack in a detail panel.
- **Audit log** — action and target filters, newest-first paging with
  `after`, `verify=1` chain check, and the CSV export opened as a download.

Sections are hidden when the account lacks `miniapps` or `audit`; the API and
the store still enforce the rule. `/admin` renders the console. M11 task 10
removed `apps/admin/dashboard.tsx` and the `/admin/legacy` page together with
`/api/miniapps/*`; `miniapps` remains an `ADMIN_SECTIONS` name because the v1
admin routes gate on it.

## Consequences

- An operator can find an app, a key or a crash without a developer session,
  and every action carries a stored reason plus an audit row.
- The browser holds one httpOnly cookie and no token, and a non-manager cannot
  use the console even if the UI is bypassed.
- `statusReason` is now part of the developer `AppView`; it is additive and
  read-only.
- The two consoles coexisted through M10 as a dated exception; M11 task 10
  deleted the legacy one, so there is one console.
- The UI has no automated browser test. It is type-checked and built; a live
  sign-in, suspend/revoke and crash detail against PostgreSQL are `UNVERIFIED`
  and `BLOCKED` on production access.

## Tests

`tests/v1-admin.test.ts` (14) covers the section split (`miniapps` vs `audit`
vs no manager), list filters and paging, the suspend/revoke state machine,
required reasons and unknown fields, key revocation and secret omission, crash
grouping, app narrowing and crash detail.

`pnpm typecheck` covers the module, both proxies, the session route and the
console. `pnpm build` proves `/admin`, `/api/admin/session` and
`/api/admin/v1/[...path]` compile and prerender or stay dynamic as expected.
