# ADR 030 — Versions are published automatically; channels release them

- **Status:** ACCEPTED (implemented in M9 task 8)
- **Date:** 2026-11-29
- **Milestone:** M9 (versions and releases)
- **Implements:** ADR 024 (apps), ADR 026 (builds), ADR 028 (packages) and the
  specification's versions/releases requirement.

## Context

A `.qxpkg` is immutable: its bytes, digest and signature never change (ADR
028). What changes is whether users may run it, and which version a channel
points at. The specification asks for that publication state, channels, a
percentage rollout, a rollback and no manual review.

The legacy `.japp` path already had `MiniAppVersion` and `MiniAppRelease` rows
with a review workflow and an `UPLOADED`/`PUBLISHED` status. Reusing them would
have meant teaching an old table about a new package format and leaving a review
step the platform no longer has. They stayed read-only and no `.qxpkg` code
reads or writes them; M11 task 10 removed the legacy review tables and columns.

## Decision

### 1. A version is the mutable state of an immutable package

`MiniAppVersionState` names one package and holds only what can change:

| Field | Meaning |
|---|---|
| `packageId` | unique; the package it publishes |
| `version` | copied from the package; unique per app |
| `status` | `PUBLISHED` or `REVOKED` |
| `releaseNotes` | developer text, editable |
| `publishedAt` | when the build succeeded |
| `revokedAt`, `revokeReason` | set once, when revoked |

The worker writes the row in the same transaction that writes the package and
marks the build `SUCCEEDED` (`prismaWorkerStore.succeed`), so a package can
never exist without a publication state. A retry re-uses the existing row.

The first release also moves the app itself from `DRAFT` to `PUBLISHED`
(ADR 024): publishing is automatic, and a store listing has no other path to
become visible. Suspension, restore and revocation stay operator actions. The
app update is guarded on `DRAFT`; a concurrent operator change is
`APP_STATUS_CONFLICT` rather than a silent overwrite.

There is no `POST /versions` and no `DRAFT`: a successful build is public. There
is also no review record — the specification removes manual review, and writing
an auto-approved `MiniAppReview` would preserve a step that does not exist.

### 2. Revocation is one-way and cannot orphan a release

`PATCH /api/v1/versions/:id` with `status: "REVOKED"` and a non-empty `reason`
sets `REVOKED`, `revokedAt` and `revokeReason` once. A second revocation returns
the same row unchanged. `PUBLISHED` is never accepted as a patch value.

A version that a channel currently serves, or keeps as the previous cohort of a
partial rollout, cannot be revoked: `409 VERSION_IN_RELEASE`. The release row is
the authority on what users run, and revoking underneath it would make the
resolver hand out a version the store refuses to serve. Revoke or roll back the
release first.

The package and its bytes stay on disk. Revocation is a publication decision,
not a deletion; an installed copy is dropped by the host trust store, which is
device work (ADR 008/016).

### 3. One release per app and channel

`MiniAppChannelRelease` has `@@unique([miniAppId, channel])`. Channels are
`stable`, `beta`, `canary` and `dev`; a channel that has never been published
has no row and therefore no download.

`dev` is the device-preview channel added by M10 task 8: the IDE publishes the
build a developer wants to try, and the phone opens
`qchat://miniapp/<appId>?channel=dev`. It is scoped to the app like any other
channel and is never served by the store projection, which only reads `stable`
(ADR 031).

A release points at a version and optionally at a `previousVersion`:

- `rolloutPercent` is 1–100 (default 100).
- At 100 the previous version is not served; it is kept only as the rollback
  target.
- Below 100 the previous version must exist and must still be `PUBLISHED`;
  otherwise `ROLLOUT_REQUIRES_PREVIOUS` or `VERSION_REVOKED`.

Publishing a different version makes the old current the previous one.
Re-publishing the same version changes only the rollout (action `ROLLOUT`) and
keeps the previous version it already had. An identical publish is
`409 RELEASE_UNCHANGED` rather than a silent no-op with a misleading event.

### 4. The rollout bucket is deterministic

`rolloutBucket(appId, channel, userId)` is
`sha256(appId:channel:userId) mod 100`. Buckets below `rolloutPercent` get the
new version; the rest stay on the previous one. The bucket is stable across
instances and restarts, needs no per-user state, and cannot be steered by a user
id alone without the app id.

`resolveReleaseCohort` clamps a percentage to 1–100 and always serves the
current version when the rollout is full or no previous version exists. Task 9
(distribution) and the host read the same function.

### 5. Publish and rollback are guarded

`POST /api/v1/apps/:appId/releases` takes `{channel, versionId,
rolloutPercent?, expectedUpdatedAt?, note?}`. The app must belong to the caller's
account and be neither `SUSPENDED` nor `REVOKED` (`APP_SUSPENDED`,
`APP_REVOKED`); the version must belong to the app and be `PUBLISHED`
(`VERSION_NOT_FOUND`, `VERSION_REVOKED`).

The release row is updated with `updateMany` on the `updatedAt` that was read,
inside the transaction. A concurrent publish between the read and the write is
`409 RELEASE_CONFLICT`; a client that sends a stale `expectedUpdatedAt` gets the
same code. The release row and its event are committed together.

`POST /api/v1/releases/:id/rollback` promotes the release's own
`previousVersionId` to current at 100%, makes the old current the new previous
and appends a `ROLLBACK` event. A release without a previous version is
`NO_ROLLBACK_TARGET`; rolling back twice returns to the version that was rolled
back from. The rollback takes no version id, so it cannot be used to publish an
arbitrary version.

`MiniAppReleaseEvent` is append-only: `PUBLISH`, `ROLLOUT`, `ROLLBACK`, with the
target version, the version it replaced, the rollout, the actor and the note.
There is no update or delete route. The list endpoint returns the current
releases and the last 50 events.

### 6. Routes and codes

| Method | Path | Who |
|---|---|---|
| `GET` | `/api/v1/apps/:appId/versions` | any member |
| `GET` | `/api/v1/versions/:id` | any member |
| `PATCH` | `/api/v1/versions/:id` | non-VIEWER |
| `GET` | `/api/v1/apps/:appId/releases` | any member |
| `POST` | `/api/v1/apps/:appId/releases` | non-VIEWER |
| `POST` | `/api/v1/releases/:id/rollback` | non-VIEWER |

`channel` is one of `stable`, `beta`, `canary` and `dev`. Audit actions:
`version.update`, `release.publish`, `release.rollback`.

Codes: `VERSION_NOT_FOUND`, `VERSION_REVOKED`, `VERSION_IN_RELEASE`,
`RELEASE_NOT_FOUND`, `RELEASE_CONFLICT`, `RELEASE_UNCHANGED`,
`ROLLOUT_REQUIRES_PREVIOUS`, `NO_ROLLBACK_TARGET`, `APP_SUSPENDED`,
`APP_REVOKED`, `APP_STATUS_CONFLICT`, `FORBIDDEN`, `VALIDATION_ERROR`.

Every read is scoped through `MiniApp.developerId`: another account's version or
release is a 404, never a confirmation that it exists.

### 7. The legacy rows stayed separate

`MiniAppVersion`, `MiniAppRelease` and `MiniAppReview` kept their existing data
and routes through M10. No M9 code read or wrote them. The new tables are the
only source of truth for a `.qxpkg` version; M11 task 10 removed the legacy
routes and dropped `MiniAppReview`, while the old version/release rows keep
historical data that no code writes.

## Consequences

- A successful build is public without an operator step; the Developer Center
  can edit notes, revoke, publish and roll back. The first release also makes a
  `DRAFT` app visible; suspension, restore and revocation remain operator
  actions.
- Publication state is separate from bytes: revoking never deletes a package,
  and a package is never rewritten to change its status.
- A partial rollout needs a previous version, so the first release on a channel
  is always 100%. That is intentional: there is no older version to serve.
- The resolver is deterministic but not sticky to a session: the same user on
  the same app and channel always sees the same cohort, which is what support
  needs.
- `expectedUpdatedAt` is optional. Without it, the guarded `updateMany` still
  prevents a lost update between two concurrent requests; it only cannot detect
  a stale read made before the request.

## Tests

`tests/v1-versions.test.ts` — 9 tests: listing, detail with the manifest,
account scoping, notes edit with audit, viewer read-only, revocation needs a
reason and is idempotent, `VERSION_IN_RELEASE`, strict body validation, and
uuid/session checks.

`tests/v1-releases.test.ts` — 18 tests: first publish, a dev-channel
device-preview publish, first publish of a
`DRAFT` app, partial rollout with a previous version, same-version rollout
change, `RELEASE_UNCHANGED`, `ROLLOUT_REQUIRES_PREVIOUS`, stale
`expectedUpdatedAt`, unknown/revoked version, revoked previous version, rollback
and rollback-back, `NO_ROLLBACK_TARGET`, history scoping, viewer and channel
validation, suspended/revoked app, `planPublish` as a pure function, and bucket
determinism/cohort boundaries.

The Prisma stores themselves need PostgreSQL; they are part of the deferred
database check (`BLOCKED` on production access), as in tasks 4–6.

Evidence: `pnpm typecheck` clean, `pnpm test:v1` 152/152, `pnpm test` 184/184,
`pnpm build` succeeds.
