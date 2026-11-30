# ADR 023 — Developer identity, team roles and API keys

- **Status:** ACCEPTED (implemented in M9 task 3)
- **Date:** 2026-11-29
- **Milestone:** M9 (auth and developers)
- **Implements:** the developer half of ADR 007's implementation map and the
  `/api/v1` route map in `STATUS.md` §20.

## Context

Four clients need a developer identity: the Developer Center, the desktop IDE,
CI and the mobile store's operator views. The legacy Developer Center already
has a cookie session, and every QChat user already has a password, a
`UserSession` and a JWT. Adding a second password store, a second token format
or a separate "developer login" table would create two identities for one person
and two places to revoke.

The same clients need team access (an owner, admins, developers, viewers) and
long-lived credentials for CI and the IDE. A key that is stored in plaintext, or
that cannot be rotated without breaking every pipeline, is not acceptable.

The database, Redis and S3 integration environment is `BLOCKED` (production
access), so the rules must be provable with an injected store and no PostgreSQL.

## Decision

### 1. One developer account per QChat user

`Developer.userId` is unique. The account is created lazily on the first
authenticated access (`GET /developers/me`, a developer login, or any team
route) together with an `OWNER` `DeveloperMember` row, in one transaction. A
concurrent first request can lose the unique race; the loser re-reads the
winner, so the route is idempotent. A user is never a member of two developer
accounts through this table; teams are memberships inside one account, not
separate accounts.

### 2. A developer session is a QChat session

`POST /auth/developer/session` checks the same identifier and password through
the existing `authRoute("login")` path, including the disabled-account check and
argon2 verification. It returns the same access/refresh pair as the mobile app,
plus the developer account and role. `DELETE` revokes the current `UserSession`;
`GET /auth/developer/me` returns the session, the account and the role.

There is no second password store and no second token format. The Developer
Center keeps its httpOnly cookie proxy until it moves to `/api/v1` in task 13;
the IDE and CI receive the tokens in JSON.

### 3. Four roles, two capabilities

| Role | Read team | Manage team and keys | Write apps (from task 4) |
|---|---|---|---|
| `OWNER` | yes | yes | yes |
| `ADMIN` | yes | yes | yes |
| `DEVELOPER` | yes | no | yes |
| `VIEWER` | yes | no | no |

`canManageTeam` is `OWNER` or `ADMIN`; `canWriteApps` is every role except
`VIEWER`. The `OWNER` role cannot be invited and its member cannot be removed,
so an account always has an owner. A manager cannot remove themselves. The
handler checks the role before the write and the store checks it again, so a
future caller cannot bypass the rule by calling the store directly.

### 4. Invitations are email-bound, hashed and single-use

An invitation stores only the SHA-256 hash of a 48-byte token, the invited
email, the role and a 7-day expiry. The token is returned once to the inviter.
Accepting requires the signed-in user's email to match the invitation; the
member is added and the invitation is marked accepted in one transaction. A
second accept, an expired token or a revoked invitation is `INVALID_INVITATION`.

The inviter delivers the token out of band for now: the mailer is not wired to
`/api/v1` in this task, and the response says so by returning the token to the
caller rather than claiming an email was sent. Wiring `nodemailer` to this route
is task 13 work.

### 5. API keys are shown once and rotated, never edited

A key is `qck_<12 hex>.<48-byte secret>`. Only `SHA-256(secret)` is stored; the
public prefix is unique so verification is one indexed lookup and no row scan.
The secret is returned exactly once at creation or rotation. Scopes are drawn
from `apps:read`, `apps:write`, `builds:write`, `releases:write` and
`analytics:read`; an empty or unknown scope list is a validation error.

Rotation revokes the old row (`revokedAt`, `rotatedAt`) and creates a new row
with the same name and scopes in one transaction. There is no grace period: a
pipeline either uses the new secret or fails, which is visible. Revocation is a
soft delete so the audit trail keeps the prefix. `lastUsedAt` exists for the
consumer to stamp on a successful verification.

Key *verification* is not part of this task: the build worker and the CI
endpoints that present a key arrive in task 5. Until then the key routes only
create, list, rotate and revoke; no request is authenticated by a key.

### 6. Relationship to the legacy `MiniAppApiKey`

`DeveloperApiKey` is account-scoped. The legacy `MiniAppApiKey` was the per-app
key of `/api/miniapps/*` while that surface existed (register rows 29 and 40).
Task 4 decided that an app restriction is not a scope on the developer key; it
did not duplicate the legacy table. The legacy route stopped reading the table
when M11 task 10 removed the surface, so it keeps only its historical rows and
no code writes a new key.

This is the one register conflict in task 3: row 29 says "API keys" adapt in
M9, while row 35 keeps `MiniAppApiKey` under ADAPT. The split above resolved it:
account keys are new, the legacy per-app table was left untouched and its
surface was removed with row 40.

## Consequences

- One identity, one revocation path: signing a developer out revokes the same
  session the mobile app uses.
- Owner protection and the double role check make an ownerless account and a
  privilege bypass impossible through the new routes.
- The two key tables had different scopes and different routes until M11, when
  the legacy surface (and the route that read `MiniAppApiKey`) was removed; the
  register records both, so the coexistence was a deliberate transition rather
  than an accidental duplicate.
- The PostgreSQL implementation of these rules is written but not executed
  here; integration evidence is `BLOCKED` on production access. The 26 route
  tests run against the in-memory store, which implements the same interface.

## Tests

`tests/v1-developers.test.ts` — 26 tests: login success/failure/validation,
session read and revoke, lazy account creation, profile update and validation,
team read, viewer/admin/owner invite rules, email mismatch, single-use accept,
owner and self removal, member removal by a manager, developer-role refusal,
key creation/listing/rotation/revocation, scope validation and the capability
matrix. `pnpm test:v1` runs them; `pnpm test` includes them.
