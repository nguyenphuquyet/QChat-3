# ADR 035 — The v1 Developer Center

- **Status:** ACCEPTED (implemented in M9 task 13)
- **Date:** 2026-11-29
- **Milestone:** M9 (Developer Center)
- **Implements:** the Developer Center row in the M9 plan (`STATUS.md` §20.2),
  the `/api/v1` routes from tasks 3–11 and the browser surface at
  `apps/developer/v1/center.tsx`.

## Context

The legacy Developer Center (`apps/developer/dashboard.tsx`, 139 KB) talks to
`/api/developer/*`, which proxies the legacy `/api/miniapps/*` surface. That
surface is read-only from M9 and is removed in M11. Everything task 13 needs —
apps, projects, source uploads, builds, packages, versions, releases,
permissions, analytics and crashes — now exists only under `/api/v1`.

Two constraints shape the browser side:

1. **No access token in JavaScript.** The existing session route keeps a
   refresh secret in an httpOnly cookie and exchanges it server-side for a
   short-lived access token on every proxied request (ADR 022). The v1 surface
   must keep that property; a `localStorage` token would be a regression.
2. **Same-origin, no second deployment.** The server already serves the pages
   and the API from one Next.js process. A separate SPA origin would need a new
   CORS policy and a second build for no gain.

## Decision

### 1. One proxy route, no token in the browser

`app/api/developer/v1/[...path]/route.ts` accepts `GET`, `POST`, `PUT`, `PATCH`
and `DELETE`, reads the `qchat_developer` cookie, resolves the session row,
mints an access token with `accessToken(userId, sessionId)` and calls
`handleV1` with an internal `Request` built as
`new URL("/api/v1/<path>?<search>", request.url)`.

The origin is the **public** request origin, not a fabricated internal host:
the package and store routes turn `ctx.url.origin` into short-lived download
URLs, and a fake origin would produce links the browser cannot follow.

The proxy forwards the request content type (so `application/zip` reaches the
binary upload route), the body as bytes, and `Origin: WEB_ORIGIN` only when
`WEB_ORIGIN` is configured. It adds `Cache-Control: no-store` to every answer.

### 2. CSRF is a header check, not a token

Every mutation must carry `x-qchat-csrf: 1`; a missing header is
`403 CSRF_REQUIRED`. `SameSite=Lax` on the session cookie already blocks a
cross-site `POST` from a form, and the header check closes the simple-request
case a cross-origin `fetch` could still make. A per-session token would add a
second secret to rotate without changing the threat model; the header is the
same rule the legacy proxy uses.

### 3. A compact client, not a port of the legacy dashboard

`apps/developer/v1/center.tsx` is one client component with a sidebar app list
and eight tabs: Overview, Projects, Builds, Versions, Releases, Permissions,
Analytics, Crashes. It renders only data the API returns; there is no demo
data, no optimistic row, and no local fallback.

- **Overview** edits the fields `PATCH /apps/:appId` accepts and shows the
  immutable app id.
- **Projects** creates a project, uploads one `application/zip` (8 MB cap,
  checked in the browser and again by the route) and deletes a project.
- **Builds** lists a project's builds, starts one with a semver, cancels or
  retries, polls every five seconds while a build is `QUEUED`/`RUNNING`, and
  shows the log and diagnostics from `GET /builds/:id`. The package button
  follows the signed download from `GET /builds/:id/package`.
- **Versions** edits release notes and revokes with a required reason; a
  version that a channel serves is refused by the store, and the code is shown.
- **Releases** publishes a version to `stable`/`beta`/`canary` with a rollout
  percentage and sends the `updatedAt` it last saw, so a concurrent publish is
  `RELEASE_CONFLICT` instead of a silent overwrite. Rollback is per release.
- **Permissions** reads the public contracts catalog and the app's declared vs
  stable-release list, and saves the next build's declaration.
- **Analytics** and **Crashes** read the 1–90-day windows from task 11; a crash
  group opens the report with its stack. Crash triage for operators stays in
  task 14.

Every mutation is audited by the router (ADR 034) because it goes through the
same `/api/v1` handlers; the proxy adds no action of its own.

### 4. Role gating is a courtesy, the store is the rule

The UI hides write controls when the account role is `VIEWER`, but every route
still resolves the caller and the store repeats `canWriteApps`. A hand-crafted
request from a VIEWER gets `403 FORBIDDEN`, not a hidden button.

### 5. The legacy dashboard moves to `/developer/legacy`

`/developer` now renders the v1 center. `apps/server/app/developer/legacy/page.tsx`
re-exports the old dashboard unchanged, so the legacy review flow stays
reachable until M11 removes `/api/miniapps/*`. It is not linked from the v1
navigation: it is a compatibility door, not a second product.

## Consequences

- The Developer Center uses the same authorization, validation, audit and rate
  limits as an API client; there is no second set of rules to keep in sync.
- The browser holds one httpOnly cookie and no token. A stolen page cannot read
  the session secret.
- `RELEASE_CONFLICT` is visible and recoverable: the form sends the timestamp it
  read, and the user refreshes.
- The legacy dashboard stays deployed and unmaintained until M11. That is a
  deliberate, dated exception, not a permanent dual surface.
- The UI is untested by the Node suite; it is type-checked and built by
  `pnpm build`. Browser evidence is `UNVERIFIED` until a real session runs
  against a deployed server with PostgreSQL, Redis and the worker.

## Tests

`pnpm typecheck` covers the component and the proxy. `pnpm build` proves the
route and both pages compile and prerender (`/developer` is static; the API
routes are dynamic). `pnpm test:v1` (206) and `pnpm test` (238) cover the API
the UI calls; they do not exercise the browser.

Not verified here: a live sign-in, a real upload and build, and a signed
download against a deployed stack — `BLOCKED` on production access and on the
worker/signer deployment.
