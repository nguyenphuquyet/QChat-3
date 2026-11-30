# ADR 024 — App identity, ownership and lifecycle

- **Status:** ACCEPTED (implemented in M9 task 4, apps half)
- **Date:** 2026-11-29
- **Milestone:** M9 (apps and projects)
- **Implements:** the app routes in the `/api/v1` route map (`STATUS.md` §20)
  on the existing `MiniApp` table.

## Context

The app is the identity that a package, a store listing, analytics and a crash
report point at. The legacy `MiniApp` table already has that row, a unique
`appId`, an owner (`developerId`), a status and the store metadata. Creating a
second table would split installs, versions and analytics between two ids.

Four rules were missing: who may see or edit an app, which status changes are
legal, what a transfer means, and whether `appId` can change. The review step
is gone (ADR 007), so status can no longer be "waiting for review".

## Decision

### 1. Adapt `MiniApp`, do not duplicate it

`appId` stays the primary public identity: unique, lowercase, immutable. The
server validates it with `isAppId` from the contracts package, the same rule
the manifest parser uses, so an app cannot be created with an id the installer
would reject. A rename changes `name`, never `appId`; changing the id would
orphan installed packages, analytics and store links.

### 2. Visibility follows the developer account

| Action | Who |
|---|---|
| List and read apps | every member of the owning developer account |
| Create, edit metadata | every role except `VIEWER` |
| Transfer to another account | `OWNER` only |

A caller never sees another account's app: a scoped query returns 404, not 403,
so the route does not confirm that an app id exists. The handler and the store
both check the role, like the developer routes.

`MiniApp.developerId` therefore stores a `Developer.id`. The column originally
referenced `User`, so a developer-account id could not be written (`POST /apps`
failed the foreign key) and every scoped read came back empty. Found on
production on 2026-11-30; migration `202611300002_miniapp_owner_developer`
rewrites the column and moves the foreign key to `Developer`. The owner of an
app is the account, not the person behind it — a membership change inside the
account does not touch the app's ownership.

### 3. The status machine

```
DRAFT ──publish──▶ PUBLISHED ──suspend──▶ SUSPENDED
  │                    │                    │
  │                    └────restore─────────┘
  └────────────revoke──┴────────────────────▶ REVOKED
```

| From | Allowed |
|---|---|
| `DRAFT` | `PUBLISHED`, `REVOKED` |
| `PUBLISHED` | `SUSPENDED`, `REVOKED` |
| `SUSPENDED` | `PUBLISHED`, `REVOKED` |
| `REVOKED` | none |

Publication is automatic when a release passes its checks (task 8); suspension,
restore and revocation are operator actions (task 14). A developer cannot send
`status` in `PATCH` — the schema is strict, so the attempt is a validation
error. `canTransitionAppStatus` is the single implementation and is tested now,
so the release and admin routes cannot invent a second table later.

### 4. Transfer moves ownership, not history

`POST /apps/:appId/transfer` takes the email of an existing QChat user. The
target's developer account is resolved through the same lazy `ensure` path as a
login, so an account is created if the person has never opened the Developer
Center. The app's `developerId` moves; projects, versions, releases and
analytics are keyed by the app and therefore move with it.

Guards:

- only the `OWNER` may transfer; an `ADMIN` gets 403;
- transferring to the same account is `CANNOT_TRANSFER_TO_SELF` (400);
- a `REVOKED` app is `APP_REVOKED` (409);
- the write is `updateMany` scoped to the old owner and checks the count, so two
  concurrent transfers cannot both succeed.

`MiniAppMember` rows are left in place. They are dormant in `/api/v1` and task
10 (permissions) decides whether app-level collaborators survive a transfer;
until then the new owner's account is the only access path.

### 5. Fields and validation

`POST /apps` requires `appId` and `name`; `description`, `iconUrl`, `category`
and `requestedPermissions` are optional. URLs must be absolute or empty;
`category` is a lowercase slug; permissions are checked by
`validateDeclaredPermissions` from the contracts package, so an unknown
permission is `UNKNOWN_PERMISSION` (400) rather than a stored string the host
cannot honour. `PATCH` covers the store metadata and `supportUrl`,
`privacyUrl`, `contactEmail`; an empty patch is `NOTHING_TO_UPDATE`.

`developerName` and `contactEmail` are a snapshot taken at creation or
transfer. Editing the developer profile does not rewrite every app; the
Developer Center can show the live profile from `/developers/me`.

## Consequences

- One identity for packages, store, analytics and crashes.
- A revoked app is final; a new app id is required to publish again, which is
  what the store contract expects.
- Transfers cannot silently create a second owner or lose projects.
- The contracts package is now a runtime dependency of the server for the app
  id rule and the permission list. Only its dependency-free modules
  (`validate.ts`, `permissions.ts`) are imported directly, because the Next
  Turbopack build cannot resolve the package's ESM `.js` specifiers through
  `index.ts`; this is recorded in the task report.
- The Prisma store is written but not run against PostgreSQL; that evidence is
  `BLOCKED` on production access. The 11 route tests use the in-memory store.

## Tests

`tests/v1-apps.test.ts` — 11 tests: create and audit, invalid id and unknown
permission, duplicate id, per-developer scoping, viewer read-only, developer
edit, empty/immutable/status patch rejection, owner transfer with old-owner
loss, admin and self transfer refusal, revoked transfer, session requirement
and every status transition.
