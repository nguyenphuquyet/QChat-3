# ADR 031 — The store is a read-only projection of releases

- **Status:** ACCEPTED (implemented in M9 task 9)
- **Date:** 2026-11-29
- **Milestone:** M9 (distribution)
- **Implements:** ADR 024 (apps), ADR 028 (packages) and ADR 030 (versions and
  releases) for the store routes in the `/api/v1` route map.

## Context

A user needs three reads: what exists, what one app is, and the bytes to
install. Each answer already exists in the database — the app row, the `stable`
release, the version state and the signed package — but exposing them directly
would leak a storage key, serve a suspended app, or hand two users different
bytes without saying so during a partial rollout.

The store must also disclose what the app will ask for **before** it is
installed: the minimum runtime version, the entry page, and the declared
permissions. Those are properties of the signed manifest, not of the developer's
store metadata.

## Decision

### 1. A QChat session, not a developer session

The three routes are `access: "user"`. A user does not need a developer account
to browse or install. There is no write route: publishing is a release
operation (ADR 030), and the store is a projection of it.

| Method | Path | Returns |
|---|---|---|
| `GET` | `/api/v1/store/apps` | up to 50 published apps with a `stable` release |
| `GET` | `/api/v1/store/apps/:appId` | detail, compatibility, permissions, this caller's cohort |
| `GET` | `/api/v1/store/apps/:appId/download` | signed package URL for this caller's cohort |

The listing is ordered by the app's `updatedAt`, newest first, and capped at 50.
Pagination is deliberately absent until M11 (store discovery); a cap that is
smaller than the catalogue is better than an unbounded read.

### 2. Visibility is the app status plus a stable release

Only `status = PUBLISHED` apps with a `stable` release appear. `SUSPENDED` and
`REVOKED` apps are hidden, and the detail and download routes answer
`404 APP_NOT_FOUND` for them — the same code as an app that never existed, so
the store never confirms a hidden app.

`beta` and `canary` are developer channels: they are not selectable from the
store. The store always resolves `stable`, which is why a canary-only app is not
listed even though its app status is `PUBLISHED`.

### 3. Detail discloses the manifest, not developer input

The detail response carries:

- the app's store metadata (`name`, `description`, `iconUrl`, `category`,
  `developerName`, `supportUrl`, `privacyUrl`);
- the current `stable` release (`version`, `previousVersion`,
  `rolloutPercent`, `updatedAt`);
- the version and cohort this caller receives;
- the manifest fields that affect installation: `minRuntimeVersion`, `entry`,
  `pages`, `permissions`;
- `downloadPath`, the exact route to call for the signed URL.

`version` is the caller's cohort version, so the detail and the download cannot
disagree. `release.version` stays the rollout target, which is what the
Developer Center shows.

### 4. Download is a signed URL, never a key

The download resolves the release's cohort with
`resolveReleaseCohort` (ADR 030) and asks the storage adapter for a 120-second
signed location, the same mechanism the package module uses (ADR 028). The
response also carries `sha256`, `bytes` and `keyId`, so the installer can verify
the bytes and resolve the signing key without trusting the URL. The storage key
never reaches the client.

A missing package object is the storage adapter's error; the store does not
invent a URL.

### 5. The manifest is re-read with the dependency-free validators

`apps/server/src/modules/v1/distribution/prisma-store.ts` reads
`minRuntimeVersion`, `entry`, `pages` and `permissions` from the stored
manifest with `validate.ts` and `permissions.ts` — not with `manifest.ts`, whose
relative `.js` specifiers the Next Turbopack build cannot resolve (the same
constraint ADR 024 records). The full manifest was validated by the compiler
before the package was written; this is a defensive re-read of the fields being
disclosed.

A field that does not validate is `500 PACKAGE_MANIFEST_INVALID`, including in
the listing. Skipping the app would hide corrupt data, and the bytes are
immutable, so corruption must be visible.

The single exception is a release that predates the Slice 6 cutover: a `stable`
row whose package is still `qxpkg` / `qchat-view-bundle`. No shipped client can
install those bytes, so the store projects the app as hidden — omitted from the
listing, `APP_NOT_FOUND` on detail and download — the same way it treats a
suspended app. The alternative, failing the whole catalogue because one old row
survived the migration, was a production outage: the Mini Programs hub answered
`PACKAGE_MANIFEST_INVALID` for every user. A current `qchat-miniapp-bundle` with
a bad field still fails loudly; only the retired format is hidden.

### 6. Codes

`APP_NOT_FOUND` (404, hidden or unknown), `PACKAGE_MANIFEST_INVALID` (500),
`UNAUTHORIZED` (401), `VALIDATION_ERROR` (400, invalid `appId`).

## Consequences

- The store cannot publish, hide or revoke an app; a release or an operator
  action is the only switch, and the store reads the result.
- Permissions are disclosed as ids. Task 10 adds the catalog and the
  per-app declaration check; the store response shape already carries the list.
- The listing is not cached. M11 owns the store cache, recents, installed and
  update checks.
- A partial rollout is visible to the user as `cohort` and `version`; support
  can ask for the version string instead of guessing from the bucket.

## Tests

`tests/v1-store.test.ts` — 8 tests: listing shape, detail with compatibility
and permissions, signed download and location call, both rollout cohorts,
hidden/unknown apps as `APP_NOT_FOUND`, a corrupt manifest as
`PACKAGE_MANIFEST_INVALID`, a legacy pre-cutover release hidden without breaking
the listing, and session/app-id validation.

The Prisma store needs PostgreSQL; the tests use an in-memory store that applies
the same cohort rule. The database check remains `BLOCKED` on production access.

Evidence: `pnpm typecheck` clean, `pnpm test:v1` 159/159, `pnpm test` 191/191,
`pnpm build` succeeds.
