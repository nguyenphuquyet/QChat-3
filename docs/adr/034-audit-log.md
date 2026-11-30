# ADR 034 — The audit log

- **Status:** ACCEPTED (implemented in M9 task 12)
- **Date:** 2026-11-29
- **Milestone:** M9 (audit)
- **Implements:** the audit routes in the `/api/v1` route map (`STATUS.md` §20),
  the audit seam in `src/modules/v1/router.ts` and the append-only record in
  `apps/server/prisma/schema.prisma`.

## Context

Since task 2 the router has written one audit row after every audited mutation
through `V1Deps.audit`, and a failed write is a hard `500 AUDIT_FAILED`. That
seam was deliberately minimal: the legacy `AuditLog` row is
`(actorId, action, targetId, createdAt)`, has no request id, and the legacy
chat/admin API still writes it.

Task 12 needs four things the legacy row cannot give:

1. an **append-only** record, not a table any code can edit;
2. the **request context** an operator needs to investigate (which request,
   which route, which role);
3. **query and export** over the whole log;
4. a **tamper check** that detects a direct database edit.

The route map lists exactly two audit routes, `GET /api/v1/audit` and
`GET /api/v1/audit/:id`, both operator-only.

## Decision

### 1. A new table, not the legacy one

`MiniAppAuditEvent` is the v1 audit record. The legacy `AuditLog` remains the
chat/admin audit row and is not folded into the new one; M11 removed the
Mini App surface that also wrote it, but the two records have different shapes
and lifetimes. Reading only the new table is honest: the v1 audit view does not
claim to show legacy actions it never recorded.

A row has no foreign key to the actor. An audit record must outlive the account
it names; a cascading delete would erase the history of the account's own
deletion.

### 2. Fields

| Field | Meaning |
|---|---|
| `seq` | chain order, database-generated, unique |
| `actorId` | the QChat user who made the request |
| `role` | the caller's QChat role at the time (`USER`, `ADMIN`) |
| `action` | the audited action name (`app.create`, …) |
| `targetId` | the app id, project id, member id or key id the action touched |
| `requestId` | the `X-Request-Id` echoed to the caller |
| `method`, `path` | the route that ran |
| `createdAt` | server time |
| `prevHash`, `hash` | the chain |

The action names are the ones the route descriptors already use:
`app.create|update|transfer`, `project.create|update|delete|source`,
`build.create|cancel|retry`, `developer.profile.update`,
`developer.session.revoke`, `developer.member.invite|remove`,
`developer.invitation.accept`, `developer.api-key.create|rotate|revoke`,
`app.permissions.update`, `version.update`, `release.publish|rollback`.
Operator actions (`admin.app.suspend|revoke`, `admin.key.revoke`) are added by
task 14 with the same descriptor, so they land in the same log.

### 3. The write stays after the handler, and the gap is recorded

The router writes the row after the handler returns, in its own transaction. It
is **not** atomic with the mutation. The reasons:

- a build mutation also writes Redis (the queue), and wrapping every handler in
  a database transaction would put a queue write inside it; a rolled-back
  transaction could leave a queued id with no row;
- the PostgreSQL path cannot be exercised in this environment
  (`BLOCKED` on production access), and a blanket transactional refactor of
  every store would be unverifiable code touching every module;
- the failure mode is already loud: the caller gets `500 AUDIT_FAILED`, and the
  server logs the failure. A mutation is never reported as successful without
  its audit row.

The residual gap — a committed mutation whose audit write failed — is real and
is recorded in `STATUS.md` §20 as a limitation, not hidden. Closing it needs a
per-store transaction (or an outbox) and a database to prove it; that is a
follow-up, not something this task can verify.

### 4. Append-only in three layers

1. **API**: there is no update or delete route for an audit row.
2. **Database**: migration `202611290007_mini_app_audit` installs a trigger that
   raises on `UPDATE`, `DELETE` and `TRUNCATE`. Prisma never updates the table.
3. **Chain**: `hash = SHA-256(prevHash, actorId, role, action, targetId,
   requestId, method, path, createdAt)`; the first row's `prevHash` is `""`.
   `append` takes a transaction-scoped advisory lock (`qchat:miniapp:audit`)
   before it reads the newest hash, so concurrent writes produce one chain, not
   a fork. Audit volume is far below request volume; the lock is not a
   bottleneck.

### 5. Query, export and verification

`GET /api/v1/audit`:

| Parameter | Meaning |
|---|---|
| `actorId` | exact UUID |
| `action` | exact action name |
| `targetId` | exact target |
| `from`, `to` | inclusive `createdAt` range (ISO 8601) |
| `limit` | 1–100, default 50 |
| `after` | `seq` cursor; returns older rows |
| `verify` | `1` adds a chain check of the newest 1,000 rows |
| `format` | `json` (default) or `csv` |

The page is newest first, with `nextCursor` set to the last returned `seq` when
more rows exist. `verify=1` returns `{checked, intact, firstBrokenSeq,
headSeq}` alongside the page: the check recomputes each row's hash and each
link, so an edited row fails its own hash and a deleted row breaks the link of
the row after it.

The chain cannot detect truncation of the newest rows — there is no later row
to disagree. That is why the export exists: an operator keeps a copy off-host
and can compare it later. The limitation is stated in the ADR rather than
papered over with a claim the mechanism cannot make.

`format=csv` is the export on the same route, because the route map has exactly
two audit routes and a third would be an unmapped surface. It is oldest first
so a reader can follow the chain, capped at 5,000 rows
(`AUDIT_EXPORT_LIMIT`), RFC 4180 quoted, and sent as
`text/csv` with a `Content-Disposition` filename. Paging and `verify` are
refused (`400 INVALID_EXPORT`) because an export is one range, not a page.

`GET /api/v1/audit/:id` returns `{record, hashValid, prevHashValid}`: the row's
own hash is recomputed and its `prevHash` is compared with the predecessor's
`hash`. A missing row is `404 AUDIT_NOT_FOUND`; a non-UUID id is `400`.

### 6. Authorization

Both routes are `access: "operator"`, which proves the caller manages at least
one admin section. The handler then requires `canManage(auth, "audit")`
(`403 FORBIDDEN` otherwise). A full `ADMIN` passes both checks; a manager with
`miniapps` only passes the router and fails the handler. The audit section can
be granted without the ability to change apps, which is the point of the split.

### 7. Codes

`FORBIDDEN` (403), `UNAUTHORIZED` (401), `VALIDATION_ERROR` (400),
`INVALID_RANGE` (400, `from` after `to`), `INVALID_EXPORT` (400, paging or
`verify` with `format=csv`), `AUDIT_NOT_FOUND` (404), `AUDIT_FAILED` (500),
`RATE_LIMITED` (429).

## Consequences

- An operator can answer "who changed this app, from which request" without a
  database console.
- A direct `UPDATE`/`DELETE` fails at the trigger; an edit made by disabling the
  trigger still breaks the chain and is reported.
- The audit view is `/api/v1` only; legacy `AuditLog` actions are not shown there.
- Audit rows are kept forever. They are small and the retention policy (ADR
  033) does not apply; an export is the off-host copy.
- The residual non-atomicity is a known limitation with a named follow-up, not
  a silent assumption.

## Tests

`tests/v1-audit.test.ts` — 14 tests: the section check, the chain on append,
newest-first paging, every filter, validation and the inverted range, a record's
hash and link, an edited row, a removed row, CSV order and quoting, the export
refusals, the export cap, the router filling request id/method/path, the hard
failure when the audit write fails, and the pure chain verifier.

The Prisma store, the advisory lock, the migration trigger and the CSV over a
real database are not exercised here; they are `BLOCKED` on production access.

Evidence: `pnpm typecheck` clean, `pnpm test:v1` 206/206, `pnpm test` 238/238,
`pnpm build` succeeds.
