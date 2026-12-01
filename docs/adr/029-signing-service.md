# ADR 029 — The signing service holds every private key

- **Status:** SUPERSEDED by ADR 042. Packages are unsigned and the signing
  service, its keys and its volume are removed.
- **Date:** 2026-11-29
- **Milestone:** M9 (signing service)
- **Implements:** the signing half of ADR 008 (package format), ADR 026 (builds)
  and ADR 027 (worker); extends the split recorded in ADR 007.

## Context

ADR 027 had the build worker read `MINIAPP_BUILD_KEY_ID` and
`MINIAPP_BUILD_PRIVATE_KEY` from its environment and sign inside the compile
child. That kept the API free of the key, but it still put the private key in a
process that unpacks untrusted archives, and it made rotation a redeploy.

The specification wants the signing key in a separate service. Two properties
matter:

- **The key is not in the worker.** A compromised or buggy compiler must not be
  able to read the key from its own environment, its child's environment or its
  heap.
- **Rotation and revocation are real operations.** Activating another key or
  refusing a key must not mean editing an environment file and restarting every
  process.

## Decision

### 1. A process of its own, next to the worker

`apps/server/signer/` holds the signing service:

```
pnpm --filter @qchat/server signer      # tsx signer/main.ts
```

`apps/server/tsconfig.json` excludes `signer`, so Next never type checks or
bundles it; the root `pnpm typecheck` still checks it. The service is a plain
`node:http` server with no framework and no database. It never imports the
compiler, never reads a source archive and never stores a package.

### 2. The registry is a file, not an environment variable

`MINIAPP_SIGNER_KEYS_FILE` points at a JSON document (mode 0600):

```json
{
  "keys": [
    {
      "id": "prod-2",
      "privateKey": "-----BEGIN PRIVATE KEY-----\n...",
      "status": "ACTIVE",
      "createdAt": "2026-11-29T00:00:00.000Z",
      "rotatedAt": null,
      "revokedAt": null
    }
  ]
}
```

A key is `ACTIVE`, `RETIRED` or `REVOKED`:

| Status | Signs new packages | Meaning |
|---|---|---|
| `ACTIVE` | yes | the one current key |
| `RETIRED` | no | was active; old packages still verify |
| `REVOKED` | no | must not be trusted; one-way |

The loader refuses a document that cannot be trusted: duplicate ids, more than
one `ACTIVE` key, an invalid id, a non-Ed25519 key, a missing `createdAt`, a
revoked key without `revokedAt`, or a non-revoked key with one. The process
exits on a bad file instead of starting with a key it cannot explain.

`pnpm --filter @qchat/server signer:keygen <id>` generates one record with
status `RETIRED`, so adding a key does not silently change which key signs.

### 3. Rotation and revocation

- `POST /internal/keys/:id/rotate` makes `id` the active key and retires the
  previous one. Rotating the active key is a no-op; rotating a revoked key is
  `409 SIGNING_KEY_REVOKED`; an unknown id is `404 SIGNING_KEY_UNKNOWN`.
- `POST /internal/keys/:id/revoke` marks a key `REVOKED` forever. Revoking the
  active key leaves **no** active key: every build then fails with
  `NO_ACTIVE_KEY` until a key is rotated in. That is deliberate — a revocation
  that silently promotes another key would hide the operation.
- Both mutations write the whole document atomically (temp file + rename) before
  they take effect in memory. A failed write is `503 SIGNER_STORE_FAILED` and
  the old state stays in force.
- Revocation is the server half. A host trust store drops the id separately
  (ADR 008/016); until it does, an already-installed package signed by that key
  still verifies. The signer cannot rewrite installed packages.

### 4. The worker holds a token, never a key

The compile child prepares the package (`preparePackage`), sends
`canonicalJson(manifest-without-signature)` to the signer, receives
`{keyId, signature}` and calls `finalizePackage`. The private key never enters
the worker, the child or the API.

`MINIAPP_SIGNER_URL` and `MINIAPP_SIGNER_TOKEN` are read together: a
half-configured worker fails at startup. With neither set, every build fails
with `SIGNING_UNAVAILABLE` instead of hanging or shipping an unsigned package.

The signer decides which key is active, so a rotation needs no worker restart
and no redeploy.

### 5. The internal channel

| Method | Path | Body | Response |
|---|---|---|---|
| `POST` | `/internal/sign` | `{canonical: base64, keyId?}` | `{keyId, algorithm, signature}` |
| `POST` | `/internal/keys/:id/rotate` | — | `{key}` |
| `POST` | `/internal/keys/:id/revoke` | — | `{key}` |
| `GET` | `/internal/keys` | — | `{keys}` (public keys only) |
| `GET` | `/health` | — | `{ok, activeKeyId}` |

- Every `/internal/*` route requires `Authorization: Bearer
  <MINIAPP_SIGNER_TOKEN>`; the comparison hashes both sides and uses
  `timingSafeEqual`. `/health` is public for a supervisor probe.
- Bodies are JSON, capped at 2 MB; a manifest above 1 MB is
  `SIGNING_PAYLOAD_TOO_LARGE` (the format's own limit is 32 MB for files, but a
  manifest this large is already wrong).
- The process binds `127.0.0.1:4310` by default. A remote bind is a deployment
  decision; the bearer token is the only application-level control.
- Error codes: `UNAUTHORIZED`, `UNSUPPORTED_MEDIA_TYPE`, `INVALID_JSON`,
  `BODY_REQUIRED`, `BODY_TOO_LARGE`, `VALIDATION_ERROR`,
  `SIGNING_KEY_UNKNOWN`, `SIGNING_KEY_NOT_ACTIVE`, `SIGNING_KEY_REVOKED`,
  `NO_ACTIVE_KEY`, `SIGNING_PAYLOAD_REQUIRED`, `SIGNING_PAYLOAD_TOO_LARGE`,
  `SIGNER_STORE_FAILED`.

The worker maps a non-2xx signer answer to a build failure with the signer's
code (`SIGNING_UNAVAILABLE` when the service cannot be reached, 5 s timeout).

### 6. The compiler gains an unsigned half

`preparePackage` validates and sorts the inputs, builds the manifest without a
signature and returns the canonical bytes. `finalizePackage` checks the
signature is 64 bytes, attaches it, re-validates the manifest and writes the
ZIP. `createPackage` stays as the synchronous convenience that does both with a
local key, so the compiler's own tests, the fixture generator and the harness
are unchanged.

`prepareAppPackage` / `prepareAppPackageFromDirectory` are the unsigned build
entry points the worker uses.

## Consequences

- The API and the worker hold no private key; a stolen worker environment yields
  a token that can sign, not a key that can sign offline.
- Rotation is one HTTP call; revocation is one HTTP call and is persisted.
- The signer is a required process. Running the API and the worker without it
  leaves builds `FAILED` with `SIGNING_UNAVAILABLE`; the deployment must start
  it, which is `BLOCKED` until production access exists.
- The key file is a secret on disk. Its permissions, backup and rotation cadence
  are deployment concerns; the service refuses to start without it.
- `MINIAPP_BUILD_KEY_ID` / `MINIAPP_BUILD_PRIVATE_KEY` are gone from the worker;
  a deployment that still sets them is ignored.

## Tests

`tests/v1-signer.test.ts` — 13 tests:

- The registry lists public keys only; an invalid file is refused (duplicates,
  two active keys, bad id, bad status, revoked without timestamp, non-Ed25519).
- The active key signs and the signature verifies; only an active key signs; the
  payload is bounded.
- Rotation retires the previous key and persists; rotating the active key is a
  no-op; a revoked key cannot be rotated back; revocation is idempotent and
  leaves no active key.
- A failed write leaves the registry unchanged.
- Health is public; every internal route needs the token; a manifest signs over
  HTTP and verifies; bad requests get specific codes; rotation and revocation
  work over HTTP.
- The worker client signs through the service, reports `UNAUTHORIZED` and
  `NO_ACTIVE_KEY`, and reports `SIGNING_UNAVAILABLE` when the service is down.

`tests/v1-build-worker.test.ts` now runs a real signer on an ephemeral port: the
compile (including the forked child) signs through it and the package verifies
with the registry's public key; an unreachable signer fails the compile with
`SIGNING_UNAVAILABLE`.

A manual process check (not in CI): `signer:keygen` twice, a key file with one
active key, `signer/main.ts` started with the token, `POST /internal/sign`
verifies, anonymous `/internal/keys` is 401, rotation and revocation succeed,
the file records `prod-1=REVOKED, prod-2=ACTIVE`, and a restart reports the new
active key.

Evidence: `pnpm typecheck` clean, `pnpm test:v1` 125/125, `pnpm test` 158/158,
`pnpm build` succeeds.
