# ADR 033 — Analytics and crash reporting

- **Status:** ACCEPTED (implemented in M9 task 11)
- **Date:** 2026-11-29
- **Milestone:** M9 (analytics and crashes)
- **Implements:** the analytics and crash routes in the `/api/v1` route map
  (`STATUS.md` §20), the telemetry contract
  (`packages/miniapp-contracts/src/telemetry.ts`) and the retention policy in
  `docs/DEPLOYMENT.md`.

## Context

The host knows what happened to a package on a device: it opened, it launched,
it failed to launch, it failed to download, it failed to update, it threw a
runtime error, it crashed. The platform needs that signal per app and per
version, without turning the API into a log sink.

Four things have to be decided:

1. what a host may report, and in what shape;
2. how the server knows the report is about a package it built;
3. what a developer sees, and who may see it;
4. how long the data is kept and how it is deleted.

The legacy `MiniAppAnalyticsEvent` table already exists and the legacy host
already sends these six event names. The new runtime replaces the host, not the
vocabulary, so the contract keeps the names.

The route map's "public routes" paragraph (`STATUS.md` §20.1) says analytics and
crash ingestion "authenticate the Mini App by its package identity and the user
by the QChat session, never by a developer session". That is the reading used
here: ingestion needs a **QChat session** (`access: "user"`), and "public" means
"no developer session", not "anonymous". A host always has a signed-in user
when it runs a Mini App, and an anonymous ingest endpoint would accept unbounded
writes with no one to attribute them to.

## Decision

### 1. A fixed six-event contract

`packages/miniapp-contracts/src/telemetry.ts` exports `TELEMETRY_VERSION = 1`
and `TELEMETRY_EVENTS`:

| Event | When the host sends it |
|---|---|
| `open` | the user opened the Mini App |
| `launch_success` | the service runtime and the first page started |
| `launch_failure` | the package did not start |
| `download_failure` | the package download failed |
| `update_failure` | an update check or update install failed |
| `runtime_error` | a page threw an uncaught error |

The server validates `event` against that list and never accepts an arbitrary
string. A new event is a contract change: bump `TELEMETRY_VERSION`, add the
tests and supersede this ADR. The caps live in the same file so the host and the
server cannot disagree: version 32 characters, error code 80, one event at most
600,000 ms of claimed duration, crash message 500 characters, crash stack
16 KB, platform 32 characters.

### 2. Package identity, not a developer session

`POST /api/v1/analytics/events` and `POST /api/v1/crashes` take
`(appId, version, sha256)` plus the payload. `checkPackageIdentity` (in
`shared/package-identity.ts`) resolves the app, finds the package for that
version and compares the digest:

| Case | Answer |
|---|---|
| no app | `404 APP_NOT_FOUND` |
| app, no package at that version | `404 PACKAGE_NOT_FOUND` |
| package, different digest | `400 PACKAGE_IDENTITY_MISMATCH` |
| package, same digest | accepted |

This is an integrity check, not an authorization boundary. The digest is public:
the store returns it with every download (ADR 031), and a package is immutable
(ADR 028), so the value a host reports is the value the server signed. The check
keeps a stale, mistyped or replayed report out of the wrong app's dashboard; the
developer scoping on the read side is what protects the data.

### 3. Ingestion is not audited

Task 12 audits developer and operator mutations: app, project, build, release,
key, permission and operator actions. Telemetry is not a mutation of platform
state and its volume would bury the audit log, so ingestion writes no audit
record. The row itself carries the reporting user id, which is the support
trail.

### 4. What a developer reads

`GET /api/v1/apps/:appId/analytics?days=N` returns aggregates, never rows:

| Field | Meaning |
|---|---|
| `events` | count per event name, descending |
| `versions` | `open` count per version, descending (`unknown` for an empty version) |
| `errors` | `runtime_error` count per `errorCode` with `lastSeenAt`, descending |
| `daily` | per-day `opens` and `events` for the window |
| `days`, `since` | the window actually applied |

`GET /api/v1/apps/:appId/crashes?days=N` groups by fingerprint and returns at
most 50 groups ordered by `lastSeenAt desc`: `fingerprint`, `message`,
`latestVersion`, `platform`, `count`, `firstSeenAt`, `lastSeenAt`, `latestId`.
`total` is the number of reports in the window, not the number of groups.

`GET /api/v1/crashes/:id` returns one report with its stack. `id` must be a
UUID; anything else is `400 VALIDATION_ERROR`.

Every member of the account may read (the analytics and crash pages are part of
the Developer Center, task 13). The app is scoped to the caller's developer
account, so another account's app is `404 APP_NOT_FOUND` and another account's
crash is `404 CRASH_NOT_FOUND` — the same answer as a missing one. The
reporting user id is stored but not returned, so a crash list does not disclose
a user identity to the whole team.

### 5. The fingerprint is computed by the server

A crash report carries `platform`, `message` and `stack`. The server computes
`crashFingerprint` as the SHA-256 of `platform`, `message` and the first stack
frame that starts with `at ` (or the first non-empty line). A trailing
`:line:col` is dropped, including when it sits before a closing `)`, so moving a
line does not create a new group. A client-supplied fingerprint is not part of
the body: the route schema is strict and rejects it.

### 6. Windows, limits and retention

`days` is 1–90, 30 by default, and is the same rule for analytics and crashes
(`shared/query.ts`). A value outside the range or a non-integer is
`400 VALIDATION_ERROR`; the read never silently widens.

Ingestion limits: 120 requests/minute for analytics, 60 for crashes; the JSON
body stays under the `/api/v1` 128 KB cap (ADR 022) and the field caps keep a
report far below it.

Retention is a server policy, not a request:

| Data | Kept | Deleted by |
|---|---|---|
| analytics events | 90 days | `pnpm --filter @qchat/server telemetry:prune` |
| crash reports | 180 days | the same job |

`telemetry-prune.ts` is a cron entry point, not an HTTP route. It computes both
cutoffs from `shared/retention.ts` and prints a JSON line with the counts.
Reads apply the same window, so an endpoint is correct even if the job has not
run; the job exists so the tables do not grow without bound.

### 7. Codes

`APP_NOT_FOUND` (404), `PACKAGE_NOT_FOUND` (404),
`PACKAGE_IDENTITY_MISMATCH` (400), `CRASH_NOT_FOUND` (404),
`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403),
`RATE_LIMITED` (429).

## Consequences

- A host reports against the exact package it installed; a report cannot be
  attributed to a version the server did not build.
- The dashboard is an aggregate, so its cost does not grow with traffic.
- A crash group survives a code edit that moves lines, which is what makes
  triage useful.
- Telemetry cannot be used as an audit record, and the audit log stays readable.
- Deleting old rows is an operator cron job; forgetting it costs disk, not
  correctness.
- The `userId` column is deliberately write-only from the API's point of view.
  Support can query it; the Developer Center cannot.

## Tests

`tests/v1-analytics.test.ts` — 8 tests: the session and contract body, the
package identity cases, a stored event, the aggregate summary, developer
scoping (viewer allowed, stranger 404), the 1–90 window, the pure `clampDays`
and identity rules, and the prune cutoff.

`tests/v1-crashes.test.ts` — 8 tests: the fingerprint rule, the session and body
caps, the identity cases, a stored crash, grouping and ordering, scoping of the
list and the detail, the window and retention, and the shared identity rule.

`packages/miniapp-contracts/test/telemetry.test.ts` — 2 tests: the six events
and the caps.

The Prisma stores need PostgreSQL; the route tests use an in-memory store that
applies the same rules. The database check and the cron run remain `BLOCKED` on
production access.

Evidence: `pnpm typecheck` clean, `pnpm test:v1` 192/192, `pnpm test` 224/224,
`pnpm build` succeeds.
