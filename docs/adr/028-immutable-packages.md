# ADR 028 — A package is immutable and written with the build's success

- **Status:** ACCEPTED (implemented in M9 task 6)
- **Date:** 2026-11-29
- **Milestone:** M9 (packages)
- **Implements:** the package half of ADR 026 (builds) and ADR 027 (worker); the
  format itself stays ADR 008.

## Context

A successful build already produces the `.qxpkg` bytes, its SHA-256, the key id
that signed the manifest, and the signed manifest. ADR 027 stores the object at
`artifacts/<appId>/<buildId>/<sha256>.qxpkg` and records the key, digest and size
on `MiniAppBuild`.

That is enough to download the bytes, but not enough to be the package the rest
of the platform refers to. Versions (task 8), releases (task 9) and the store
(task 10) need a stable package identity with the manifest, the digest and the
signing key in one row, and they need the guarantee that the row and the bytes
agree. Deriving the package from the build row every time would mean every
consumer re-reads three nullable artifact columns and re-decides what "a
successful build" means.

The tempting alternative — a mutable package row with an upload route — would let
the bytes change under a version that already points at it, which breaks
ADR 008's signature and makes revocation meaningless.

## Decision

### 1. A package is a row, not a view

`MiniAppPackage` holds `miniAppId`, `buildId` (unique), `version`, `storageKey`,
`sha256`, `bytes`, `keyId`, `manifest` and `createdAt`. `version` is unique per
app, so two successful builds cannot both claim `1.0.0`.

The row is created by the worker, in the **same transaction** that moves the
build `RUNNING → SUCCEEDED`:

```sql
UPDATE "MiniAppBuild" SET status = 'SUCCEEDED', artifactKey = ?, ... WHERE id = ? AND status = 'RUNNING';
INSERT INTO "MiniAppPackage" (...) SELECT ... WHERE NOT EXISTS (SELECT 1 FROM "MiniAppPackage" WHERE buildId = ?);
```

The guarded update must affect exactly one row. If it does not (another worker
won, or the build was cancelled), the transaction commits nothing and no package
exists. If the build already has a package, the insert is skipped: a package is
never rewritten.

The consequence is the invariant the rest of M9 relies on: **a `SUCCEEDED` build
has exactly one package, and a package always belongs to a `SUCCEEDED` build.**
The API cannot produce a package, and a retry of an already-succeeded build
cannot fork a second one.

### 2. The bytes are content addressed

`storageKey` is the artifact key from ADR 027: the SHA-256 is part of the path.
The stored `sha256` is the digest of the bytes that were written, and the same
digest is inside the ZIP's signed manifest. A reader can therefore check the
object against both the row and the signature without trusting either alone.

`manifest` is the signed document exactly as the compiler wrote it, parsed back
by the worker and stored verbatim. Consumers do not re-parse the ZIP to learn
what the package contains; they read the row and can still verify the bytes.

### 3. No write route

`/api/v1` exposes exactly two reads:

| Method | Path | Meaning |
|---|---|---|
| `GET` | `/builds/:id/package` | the package a build produced |
| `GET` | `/packages/:id` | one package by id |

There is no `POST`, `PATCH` or `DELETE`. A package cannot be re-uploaded,
re-signed in place, or edited. Revocation is an app-level state (ADR 024), not a
package edit; a new package is a new build and a new version.

Both reads are scoped through `miniApp.developerId`, so another account's
package is a 404. Every role in the developer account may read; writing packages
is not a permission at all.

A build without a package (queued, running, failed, or another account's) is
`PACKAGE_NOT_FOUND`, not `NOT_FOUND`, so the response never confirms that a
build exists to someone who cannot see it.

### 4. The download is a signed, short-lived location

The route returns metadata plus `download: {url, expiresAt}`. The storage key
never reaches the client. The location is produced by the same `signedLocation`
used for source archives:

- S3: a presigned `GetObject` valid for 120 seconds.
- Filesystem: an HMAC-signed `/api/v1/blob` URL valid for 120 seconds. The
  route reads only compiled artifacts and names the file `miniapp.qxpkg`; the
  signature covers the whole key, so the URL cannot be rewritten into another
  object.

`artifacts/` keeps its own key validator, separate from `miniapps/` (the legacy
prefix an account deletion still cleans) and `sources/`.

### 5. Failure and storage rules

- Storage failure still fails the build (`ARTIFACT_STORE_FAILED`, ADR 027). A
  package row is only written after the object is stored, because the row is
  inside the success transaction.
- A missing signing key fails the build (`SIGNING_KEY_MISSING`) before compile,
  so no unsigned package can be created.
- `bytes` is the stored object's length, used by the store and the download UI;
  it is not recomputed at read time.

## Consequences

- Versions, releases and distribution can reference `MiniAppPackage.id` and
  trust the manifest, digest and key without re-reading storage.
- The package and the build cannot disagree: both are written once, together.
- There is no recovery path that edits a package. A bad package is superseded by
  a new build and a new version; the old row remains for audit.
- The migration creates one table with two foreign keys (both cascade) and two
  unique indexes; no backfill is needed because no package existed before.
- PostgreSQL, S3 and a deployed worker remain `BLOCKED`; the rules above are
  tested with an in-memory store and an injected location resolver.

## Tests

`tests/v1-packages.test.ts` — 6 tests:

- A build's package is returned with its metadata and a signed download, and the
  storage key is not in the response.
- A build without a package is `PACKAGE_NOT_FOUND`.
- A package can be fetched by id.
- Both routes are scoped to the developer account (foreign build and foreign id
  are 404).
- A `VIEWER` teammate can read a package.
- A non-UUID id is `VALIDATION_ERROR` and a missing session is 401.

`tests/v1-build-worker.test.ts` additionally asserts that the worker passes the
signed manifest, version, key id and app id into the success result, and that the
compiled package's manifest is the one returned by the compiler.

Evidence: `pnpm typecheck` clean, `pnpm test:v1` 112/112, `pnpm test` 144/144,
`pnpm build` succeeds.
