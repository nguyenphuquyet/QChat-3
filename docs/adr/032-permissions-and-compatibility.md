# ADR 032 — Permission declarations, the catalog and runtime compatibility

- **Status:** ACCEPTED (implemented in M9 task 10)
- **Date:** 2026-11-29
- **Milestone:** M9 (permissions and compatibility)
- **Implements:** the permission and compatibility routes in the `/api/v1`
  route map (`STATUS.md` §20), the manifest permission contract (ADR 005) and
  the runtime compatibility matrix (`docs/compatibility.md`).

## Context

A Mini App declares permissions in its manifest, and the host prompts the user
the first time each permission is used (ADR 015). The platform therefore needs
three answers:

1. which permissions exist, which are implicit, and which need an OS grant;
2. what one app declares for its next build, and what its current release
   actually asks for;
3. whether a host runtime version is one the platform serves.

The legacy system answered (1) and (2) with a manual `MiniAppPermissionRequest`
approval queue. ADR 007 removed manual review; the queue was read-only from M9
and was dropped in M11 task 10.

The task table also says "operator revoke", but the authoritative route map has
no per-permission revoke route. The only revocation controls it lists are the
operator app suspend/revoke (`POST /admin/apps/:appId/...`, task 14), the
operator key revoke (task 14) and the developer version revoke (task 8). Runtime
grant state is a device concern: the user grants or revokes a permission and
the host enforces it immediately (ADR 015).

## Decision

### 1. The catalog is the contracts package, exposed publicly

`GET /api/v1/permissions/catalog` returns `PERMISSIONS`, the implicit and
prompted split, `SYSTEM_PERMISSION_FOR`, `PERMISSION_STATES` and
`PERMISSIONS_VERSION` from `packages/miniapp-contracts/src/permissions.ts`. The
server adds no descriptions and no second list; localized labels belong to the
client.

The route is `public`: it is static contract data with no user, app or account
state. The route map's "public routes" paragraph lists the routes that need a
Mini App identity; the catalog needs none, and a host may read it before a
session exists.

### 2. A declaration is for the next build, never for a published package

`MiniApp.requestedPermissions` is the declaration the compiler signs into the
next build's manifest (task 5). A published package is immutable (ADR 028), so
editing the declaration cannot change what users have installed.

`GET /api/v1/apps/:appId/permissions` therefore returns:

| Field | Meaning |
|---|---|
| `declared` | `MiniApp.requestedPermissions`, what the next build will ask for |
| `released` | the `stable` release manifest's permissions, or `null` before the first release |
| `pending.added` | declared but not released |
| `pending.removed` | released but no longer declared |
| `affects` | always `next-build` |
| `catalogVersion` | the catalog version the ids belong to |

The released list comes from the stable release, not from `currentVersion` or
the developer's input. The manifest was validated before the package was
written; a missing or malformed `permissions` array is
`500 PACKAGE_MANIFEST_INVALID`, not "no permissions".

### 3. Writing a declaration

`POST /api/v1/apps/:appId/permissions` takes `{ "permissions": string[] }`
(strict, at most 20, deduplicated). Every member may read; every role except
`VIEWER` may write. The app is scoped to the caller's developer account, so
another account's app and a missing app are both `404 APP_NOT_FOUND`.

- an unknown permission id is `400 UNKNOWN_PERMISSION` and writes nothing;
- an unchanged set (in any order) is `400 NOTHING_TO_UPDATE`;
- a `REVOKED` app is `409 APP_REVOKED`;
- a successful write is audited as `app.permissions.update`.

### 4. "Operator revoke" is the app/version revoke, not a new route

There is no per-permission operator revoke route in the V8.7 route map, and
this ADR does not invent one. An operator revokes an app
(`POST /admin/apps/:appId/revoke`, task 14), which hides it from the store and
stops new installs; a developer revokes a version (task 8), which stops new
downloads of that version. A user's runtime grant state is revoked on the
device and enforced by the host, not stored as a server mutation. The legacy
`MiniAppPermissionRequest` queue was never written and was dropped with the
legacy surface in M11 task 10.

This resolves the task-table wording without adding an unmapped route; the
conflict is recorded in `STATUS.md` §20.

### 5. Compatibility is a runtime-version matrix, not a second feature matrix

`GET /api/v1/compatibility` returns:

- `current` and `minimum` runtime versions;
- `pinnedReference` (the WeChat base library version from ADR 005) and the path
  of the measured matrix (`docs/compatibility.md`);
- one entry per runtime version with the contract versions (`contract`,
  `bridge`, `packageFormat`, `permissions`), the package format, the bridge
  protocol and the bridge/page limits.

`GET /api/v1/compatibility/:runtimeVersion` checks an exact version:

| Result | Meaning |
|---|---|
| `supported: true`, `reason: "current"` | the requested version is the current runtime |
| `supported: false`, `reason: "older"` | older than the minimum served version |
| `supported: false`, `reason: "newer"` | newer than the current runtime |
| `supported: false`, `reason: "unknown"` | same numeric triple but a different string (a prerelease) |

A valid but unsupported version is `200` with `supported: false`: the check
succeeded. A malformed version is `400 VALIDATION_ERROR`. Both routes are
`public`; a host checks compatibility before it has a user session.

The endpoint does **not** publish the WeChat feature matrix. That matrix is
measured evidence with linked tests, and `STATUS.md` §20.1 forbids the server
from re-declaring contract data; copying it into a route would create a second
source that drifts from the tests. The response points at the matrix instead of
paraphrasing it.

### 6. Codes

`UNKNOWN_PERMISSION` (400), `NOTHING_TO_UPDATE` (400), `APP_NOT_FOUND` (404),
`FORBIDDEN` (403), `APP_REVOKED` (409), `PACKAGE_MANIFEST_INVALID` (500),
`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401).

## Consequences

- A permission change is visible to developers before users see it, as
  `pending`, and only a new build changes the signed manifest.
- The catalog cannot drift from the manifest validator: both read the same
  contracts file.
- The compatibility endpoint is honest about what it knows. Feature support
  remains the matrix and its linked tests; the endpoint reports versions and
  limits only.
- The store's permission disclosure (ADR 031) and the developer view now use
  the same released-manifest rule.
- No operator per-permission route exists; adding one later is a new ADR and a
  new route-map row, not a hidden extension.

## Tests

`tests/v1-permissions.test.ts` — 12 tests: the catalog shape and public access,
declared/released/pending, a removal, no release, a deduplicated write and its
audit, an unknown permission, an unchanged set, a viewer, another account and a
missing app, a revoked app, a corrupt released manifest, and session/app-id
validation.

`tests/v1-compatibility.test.ts` — 5 tests: the matrix and contract versions,
the current version, older/newer/prerelease answers, a malformed version, and
public access.

The Prisma permission store needs PostgreSQL; the route tests use an in-memory
store that applies the same pure view and rules. The database check remains
`BLOCKED` on production access.

Evidence: `pnpm typecheck` clean, `pnpm test:v1` 176/176, `pnpm test` 208/208,
`pnpm build` succeeds.
