# ADR 042 — Packages are unsigned

- **Status:** ACCEPTED
- **Date:** 2026-12-01
- **Supersedes:** ADR 008 §3 (the signature over the canonical manifest), ADR 016
  (Dart Ed25519 verifier), ADR 029 (signing service), ADR 040 (warn-only
  signature on the store install path). The `.qxpkg` container, the per-file
  SHA-256 manifest, the ZIP/archive-bomb limits, the path and extension rules,
  the runtime gate and the install marker are unchanged.
- **Related:** ADR 026 (builds), ADR 027 (build worker), ADR 031 (store
  projection), ADR 038 (mobile store), ADR 039 (device service host), ADR 041
  (panel and session)

## Context

ADR 008 made an Ed25519 signature over the canonical manifest the provenance
check for a package: the build worker signed with a key held by the signing
service (ADR 029), the server stored the archive and its `keyId`, and the Dart
installer verified the bytes against a pinned public key (ADR 016). ADR 040 had
already weakened the _store install path_ to a warning, because a signature
failure there was a support loop the owner could not close from the phone.

In practice the signature bought less than it cost:

- The store and CDN that deliver a package also deliver its manifest, so an
  attacker who controls them controls the bytes the signature covers. The check
  only protected against an accidental corruption, which the per-file SHA-256
  already catches.
- The key material, the signing service, the rotation procedure, the `keyId`
  column and the trust store were all maintenance surface for a channel the
  owner runs alone.
- The local Studio build could not produce a package the device would accept
  without going through the cloud signing service, which made "build and try it
  on my phone" a two-service operation.

On 2026-12-01 the owner chose to remove package signing entirely rather than
keep a check that only ADR 040's warning path still consulted.

## Decision

1. **The format keeps its shape, minus the signature.** A `.qxpkg` is still a
   deterministic ZIP with `manifest.json`, the source artifacts and
   `build/view.json`. The compiler no longer writes `signature.ed25519`, and the
   manifest no longer carries a `signature` object.
2. **Verification is structural and per-file.** `verifyPackage` (TypeScript) and
   `verifyMiniAppPackage` (Dart) keep every check that proves the bytes match
   the manifest: archive size, ZIP structure, archive-bomb ratios, manifest
   schema, safe paths, allowed extensions, executable rules, per-file size and
   SHA-256, `minRuntimeVersion`, downgrade and revocation. There is no
   `keyId`, no trust store and no `MiniAppSignaturePolicy`.
3. **The signing service is gone.** `apps/server/signer`, its `signer` and
   `signer:keygen` scripts, `miniapp-signer.ts`, the `MINIAPP_SIGNER_*`
   environment, the `signerkeys` volume and the compose service are removed.
   The worker compiles and stores the archive directly.
4. **The database drops the key.** `MiniAppPackage.keyId` is removed by the
   `202612010001_unsigned_packages` migration. Package, version and
   distribution stores and their API projections no longer return a key id.
5. **Old archives still install.** A legacy `signature` key in `manifest.json`
   is accepted and discarded by both parsers, and `signature.ed25519` stays an
   allowed archive entry that the verifier skips on read. Signed packages built
   before this ADR therefore keep installing; they simply carry provenance the
   device no longer checks.
6. **The output name loses "unsigned".** The local Studio build and the server
   worker both write `<appId>-<version>.qxpkg`; there is no signed/unsigned
   distinction left to encode in the file name.
7. **`PACKAGE_SIGNATURE_INVALID` stays in the error catalog.** Nothing emits it
   any more, but an old client or a stored log can still reference it, so the
   contract keeps the code.

## Why not the alternatives

- **Keep the verifier and only stop signing.** Every package would then fail a
  check the device still runs. Refused.
- **Keep the signing service for the cloud path only.** That is exactly the
  two-path split that made the local Studio build unusable on a device.
- **Replace Ed25519 with a store-side checksum.** The per-file SHA-256 manifest
  already does this and travels with the archive.

## Consequences and risks

- **Provenance is gone.** A compromised store, CDN or build worker can deliver
  different JS that the device will run inside the WebView with the bridge's
  camera, location, clipboard and storage access. This is the accepted risk and
  it is the same risk ADR 040 already accepted on the store install path.
- **Integrity is intact.** A corrupted archive, a file that does not match its
  hash, a path escape, an oversized archive or a downgraded version is still
  refused. The bytes the device executes are the bytes the manifest describes.
- **No key to rotate, leak or lose.** Deployment loses the signer service, its
  volume and its secrets.
- **Devices must still understand the old format.** Both parsers ignore a
  legacy `signature` key and skip `signature.ed25519`, and there is a test on
  each side for that.
- **A future provenance feature needs a new ADR.** If package provenance is
  wanted again, it should be a fresh design (for example transparency logging
  or a signed store index), not a revival of the per-package signature.

## Cost and effort to reverse

Medium. Restoring signing means re-adding the key management, the signer
service, the `keyId` column and migration, and re-pinning a public key in the
Dart installer. The archive format did not change, so old packages remain
readable either way.
