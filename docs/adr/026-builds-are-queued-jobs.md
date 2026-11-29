# ADR 026 — Builds are queued jobs, never request work

- **Status:** ACCEPTED (implemented in M9 task 5; the worker is ADR 027)
- **Date:** 2026-11-29
- **Milestone:** M9 (builds and the isolated worker)
- **Implements:** the build routes in the `/api/v1` route map (`STATUS.md` §20).

## Context

Compiling a Mini App means reading an untrusted source tree, parsing WXML and
WXSS, bundling npm modules, signing a manifest and assembling a ZIP. That is
CPU-heavy, memory-hungry and can fail in a hundred ways. Doing it inside a
request handler would let one developer's project slow down every other request
on the instance, and would put a signing key in the API process — which ADR 007
forbids.

The platform therefore needs a job record, a queue and a worker that is a
different process. This ADR covers the job and its API; the worker is ADR 027.

## Decision

### 1. The row is the job; Redis holds only ids

`MiniAppBuild` pins everything the compile needs:

| Field | Meaning |
|---|---|
| `projectId`, `miniAppId` | What is built, and the app whose id signs the manifest |
| `version` | The version this build produces; unique per app |
| `sourceRevision` | The immutable source object the worker will read |
| `status`, `attempts` | Lifecycle and how many claims have been spent |
| `requestedBy`, `createdAt`, `startedAt`, `finishedAt` | Who and when |
| `errorCode`, `errorMessage`, `diagnostics`, `logText` | What happened |
| `artifactKey`, `artifactSha256`, `artifactBytes` | The `.qxpkg` the worker produced |

Redis stores only build ids in `miniapp:builds:queue`. A Redis flush loses
scheduling, not history: every `QUEUED` row can be re-enqueued by the worker's
sweeper, and a developer can retry explicitly.

`(miniAppId, version)` is unique. Two artifacts for one version would make the
store and the installer disagree about what `1.0.0` is. A second request is
`VERSION_EXISTS` (409); a failed attempt is retried on the same row, so
`attempts` and the log stay attached to the version.

### 2. The status machine

```
QUEUED ──claim──▶ RUNNING ──▶ SUCCEEDED
   │                 │
   │                 └──▶ FAILED
   └──cancel──▶ CANCELLED
```

| From | Allowed |
|---|---|
| `QUEUED` | `RUNNING`, `CANCELLED` |
| `RUNNING` | `SUCCEEDED`, `FAILED`, `CANCELLED` |
| `FAILED`, `CANCELLED` | `QUEUED` (retry) |
| `SUCCEEDED` | none |

Only the worker moves `QUEUED → RUNNING` and `RUNNING → SUCCEEDED|FAILED`; the
API only creates, cancels and retries. `canTransitionBuildStatus` is the single
table and is tested now.

`attempts` increments on every claim. A build may be retried while
`attempts < 3`; past that it is `BUILD_ATTEMPTS_EXHAUSTED` (409), which stops a
poisoned source tree from looping forever. `SUCCEEDED` is final.

### 3. Cancel is honest about where the work is

- `QUEUED`: the row becomes `CANCELLED` immediately. The queue entry stays; the
  worker skips an id whose row is no longer `QUEUED`, so no dequeue is needed.
- `RUNNING`: the row keeps `RUNNING` and gains `cancelRequestedAt`. The worker
  checks it between phases, stops, and marks `CANCELLED` itself. Reporting
  `CANCELLED` before the worker has stopped would be a lie.
- `SUCCEEDED`/`FAILED`/`CANCELLED`: `BUILD_FINISHED` (409).

### 4. A queue failure is a failure, not a queued build

If Redis refuses the id, the route records `FAILED` with `QUEUE_UNAVAILABLE` and
returns 503. Returning 200 with a `QUEUED` row nothing will ever claim is the
kind of silent fallback this project forbids. The developer can retry once the
queue is back, or the worker's sweeper re-enqueues `QUEUED` rows that were
committed but never delivered.

Duplicate ids are harmless: the worker re-reads the row and skips anything not
`QUEUED`, so a duplicate delivery costs one Redis round trip, not a second
artifact.

### 5. Scope

Creating, cancelling and retrying need a non-VIEWER role of the app's developer
account; reading is open to every member. Every query is scoped through
`project.miniApp.developerId`, so another account's build is a 404. A revoked
app refuses new builds (`APP_REVOKED`), and a project with no source refuses
them with `SOURCE_REQUIRED`.

Deleting a project that has builds is `PROJECT_HAS_BUILDS` (409). The cascade
in the schema exists for account deletion, not as a way to lose history.

## Consequences

- The API process holds no compiler, no key and no long-running work.
- A build's version, source revision and result are one auditable row.
- Redis is scheduling only; losing it delays work, it does not lose it.
- A retry is the same version, so the unique constraint keeps artifacts
  unambiguous.
- The worker must be deployed and supervised separately; that is a deployment
  requirement, recorded as `BLOCKED` until production access exists.

## Tests

`tests/v1-builds.test.ts` — 11 tests: create with revision pinning and audit,
semver/source/revoked refusals, one build per version, per-developer scoping,
viewer read-only, cancel queued vs running vs finished, retry and exhausted
attempts, queue failure recorded as `FAILED`/503, uuid and session checks, and
every status/retry transition.
