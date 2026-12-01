# ADR 027 — The build worker is a separate process with a killable compile

- **Status:** ACCEPTED (implemented in M9 task 5). Amended 2026-12-01: the
  worker no longer signs; packages are unsigned (ADR 042) and the worker stores
  the archive the compiler produced.
- **Date:** 2026-11-29
- **Milestone:** M9 (builds and the isolated worker)
- **Implements:** the worker half of the build plan in `STATUS.md` §20, on top
  of the job model in ADR 026.

## Context

ADR 026 makes a build a queued row. Something has to claim that row, read the
pinned source revision, compile it, sign it, store the `.qxpkg` and report the
result. Doing that in the API process would break ADR 007 (the signing key
belongs to a separate service), would put an untrusted source tree in the same
process as every request, and would let one project's compile stall the
instance.

The compile itself is worse than "slow": `prepareAppPackageFromDirectory` is
synchronous CPU work. An `AbortSignal`, a timer or a status flag cannot
interrupt it. A timeout that only records `FAILED` while the CPU keeps burning
would be exactly the kind of fake this project forbids.

## Decision

### 1. A process of its own, never imported by Next

`apps/server/worker/` holds the worker. It is started with

```
pnpm --filter @qchat/server worker      # tsx worker/build-worker.ts
```

and `apps/server/tsconfig.json` excludes `worker` so the Next build never type
checks or bundles it. The root `pnpm typecheck` still checks every worker file.
This keeps the compiler (and its ESM `.js` specifiers, which Turbopack cannot
resolve from the contracts index) out of the Next graph entirely; the API keeps
importing only the dependency-free contract modules.

The worker depends on `@qchat/miniapp-compiler` as a workspace package. That is
the one place in the server tree allowed to import the full compiler.

### 2. Claim, then load, then work

`claim` is one guarded write:

```sql
UPDATE "MiniAppBuild" SET status = 'RUNNING', attempts = attempts + 1, ...
WHERE id = ? AND status = 'QUEUED'
```

A count of 0 means another worker won, the build was cancelled while queued, or
a duplicate id was delivered. The worker skips it. The claim is what makes a
duplicate queue entry harmless and what makes a cancelled queued build
unstartable, without removing anything from Redis.

The row is re-read after the claim; the compile uses only the pinned
`sourceRevision`'s object, never "the latest".

### 3. Every compile runs in a child process

`runBuild` drives a `CompileRunner` port. Production uses
`childCompileRunner`, which forks `worker/compile-child.ts` for one archive and
kills it when the signal fires.

Why a process and not a worker thread: the child gets a fresh heap (a source
tree that exhausts memory kills the build, not the worker), a hard kill is a
real stop for synchronous code, and the compiler cannot keep a handle on the
worker's database or Redis client. The cost — process start per build — is
noise next to a compile that takes seconds to minutes.

The child has no storage and no database. It receives `{source, appId, name,
version, permissions, signer}` over advanced-serialization IPC and returns
`{ok, bytes, sha256, keyId, manifest, diagnostics}` or `{ok:false, code,
message, diagnostics}`. The manifest is the signed document the compiler wrote;
the parent stores it verbatim on the package (ADR 028). The `signer` is a URL
and a token, not a key: the child calls the signing service (ADR 029). Only the
tsx loader flags (`--require .../preflight.cjs`, `--import .../loader.mjs`) are
copied to the child's `execArgv`; the test runner's own options would make the
child behave as a test process.

The signed manifest takes `appId` from the app row, `name` from the app row
(falling back to `app.json`), `version` from the build, `minRuntimeVersion` as
`1.0.0` (the platform floor for new builds), `permissions` from the app's
validated declarations, and `qxColorScheme`, `entry` and `subPackages` from
`app.json`. `parseManifest` re-validates the finished document, so a value that
does not fit the contract fails the build instead of shipping.

### 4. Timeout and cancel are real

- **Timeout:** `MINIAPP_BUILD_TIMEOUT_MS` (default 120 000). On expiry the child
  is killed and the row becomes `FAILED` with `BUILD_TIMEOUT`. The clock covers
  the compile; reading the archive from storage is bounded by the storage client.
- **Cancel:** a running build keeps `RUNNING` and gains `cancelRequestedAt` (ADR
  026). The worker polls it every two seconds, kills the child and marks the row
  `CANCELLED`. A cancel that arrives after the compile but before the artifact
  is stored discards the result: an artifact the user asked to stop must not
  become downloadable.
- A failed poll never kills a healthy build; the timeout still applies.

### 5. The artifact is content addressed

The worker stores the package at

```
artifacts/<appId>/<buildId>/<sha256>.qxpkg
```

with its own key validator in `miniapp-storage.ts`. The digest is part of the
key, so a key can never point at bytes that do not match it, and a retry that
produces identical bytes reuses the name. The row records `artifactKey`,
`artifactSha256` and `artifactBytes`; the SHA-256 is also inside the ZIP's
signed manifest, so a downloader can check both.

The success transaction also writes the immutable package row (ADR 028), so a
`SUCCEEDED` build and its package are created together or not at all.

`artifacts/` is separate from the legacy `miniapps/` prefix and from `sources/`;
none of the three validators accepts another's key.

### 6. Logs and diagnostics are bounded

The log is capped at 32 KB and diagnostics at 200 entries before they reach the
row. A compiler that emits thousands of warnings must not fill PostgreSQL. The
log records claim, source size, compile duration, artifact key and the failure
code; it is not a copy of compiler output.

### 7. Failure codes are specific

| Code | Meaning |
|---|---|
| `SOURCE_REQUIRED` | The project has no source revision |
| `SOURCE_NOT_FOUND` | The pinned object could not be read |
| `APP_REVOKED` | The app was revoked after the build was queued |
| `SIGNING_UNAVAILABLE` | The worker has no signing service configured, or it did not answer |
| `BUILD_TIMEOUT` | The compile exceeded the timeout |
| `BUILD_CANCELLED` | A cancel request stopped the compile |
| `SOURCE_*` | The archive failed the same safe-ZIP rules as upload |
| `COMPILER_DIAGNOSTIC` | The compiler rejected the source (with diagnostics) |
| `COMPILER_UNAVAILABLE` | The child could not start or died without a result |
| `ARTIFACT_STORE_FAILED` | Storage refused the package |
| `WORKER_STORAGE_UNAVAILABLE` | The temp directory could not be created |
| `WORKER_LOST` | The sweeper found a `RUNNING` row with no live worker |

A missing signing service does not stop the process: it logs one line naming
`MINIAPP_SIGNER_URL` and `MINIAPP_SIGNER_TOKEN`, and every build fails with
`SIGNING_UNAVAILABLE`. A process that exits would leave queued rows unclaimed
with no per-build explanation. The signer's own codes (`NO_ACTIVE_KEY`,
`SIGNING_KEY_NOT_ACTIVE`, `SIGNING_KEY_REVOKED`) pass through to the row
(ADR 029).

### 8. The sweeper

Every 60 seconds:

- `QUEUED` rows untouched for 2 minutes are re-enqueued. The touch is a guarded
  `updatedAt` write, so two sweepers do not re-enqueue the same id on every
  pass, and a duplicate that still happens is harmless because of the claim.
- `RUNNING` rows older than `max(10 min, 3 × timeout)` are marked `FAILED` with
  `WORKER_LOST`. No build can legitimately outlive its timeout, so such a row
  has no worker; marking it lets the developer retry.

### 9. One build at a time per worker

The loop claims one id, runs it to completion, then claims the next. Parallelism
is another process. `MAX_BUILD_ATTEMPTS` (3, ADR 026) bounds a poisoned source
tree; a lost worker leaves an attempt spent.

## Consequences

- The API holds no compiler, no key and no long-running work.
- A hostile or broken source tree can burn one child process and one attempt; it
  cannot stall the API or the worker loop.
- A timeout and a cancel stop CPU work, not just report it.
- Builds need a supervised worker process; running `next start` alone leaves
  builds queued. That is a deployment requirement, `BLOCKED` until production
  access exists.
- The worker must be started with `tsx` (or an equivalent TypeScript loader);
  the child inherits those flags.

## Tests

`tests/v1-build-worker.test.ts` — 15 tests:

- `extractSource` strips the shared top-level folder.
- A real archive compiles to a package that `verifyPackage` accepts, with the
  expected manifest fields.
- An archive without `app.json` is refused as `SOURCE_MANIFEST_MISSING`.
- The child process produces the same verifiable package (real fork + IPC).
- Only the tsx loader flags survive into the child.
- The signing service address is read from the environment, or refused when
  half-configured.
- An unreachable signing service fails the compile with `SIGNING_UNAVAILABLE`.
- `runBuild`: success stores the artifact under the digest key and marks the
  row; a compile failure keeps its code and diagnostics; a cancel request stops
  the build; a timeout fails it; a claimed row is skipped without compiling;
  missing source, missing signer and a revoked app fail with their codes; a
  storage failure fails the build instead of claiming success.
- Artifact storage round trips through the filesystem adapter and rejects a
  foreign key.

Evidence: `pnpm typecheck` clean, `pnpm test:v1` 125/125, `pnpm test` 158/158,
`pnpm build` succeeds. A manual start with no database and a dead Redis logs the
startup line, the missing-signer line, a failed sweep and queue errors, and keeps
running — it does not crash. PostgreSQL, Redis, S3 and a real deployment remain
`BLOCKED`.
