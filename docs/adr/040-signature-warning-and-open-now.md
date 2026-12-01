# ADR 040 — Signature verification is a warning on the store install path

- **Status:** SUPERSEDED by ADR 042. There is no signature left to warn about;
  the store install path keeps the hash, structure and runtime checks.
- **Date:** 2026-11-30
- **Supersedes:** the *enforcement* half of ADR 008 §3 on the store install path
  (the format, the check and its error codes are unchanged)
- **Related:** ADR 008 (package format), ADR 016 (Ed25519 verifier), ADR 021
  (iOS signing), ADR 031 (store projection), ADR 038 (mobile store)

## Context

ADR 008 makes the Ed25519 signature over the canonical manifest a gate: a
package whose signature is missing, signed by an unknown `keyId`, or invalid is
refused with `PACKAGE_SIGNATURE_INVALID` and nothing is written. That is the
right default for a distribution channel that owns its signing service.

The owner asked for the Mini App panel to behave like WeChat: tapping an app
opens it, downloading it first when needed. In practice a refusal on this path
is a support loop the owner cannot close from the phone — the store lists a
release, the package is present and its bytes hash correctly, and the app still
does not start because of a signature problem nobody can see or act on. The
owner chose the weaker check on 2026-11-30 ("Chữ ký chỉ cảnh báo") while keeping
the structural and hash checks.

## Decision

1. **Policy is explicit on the verifier and the installer.** `MiniAppSignaturePolicy`
   has `required` (ADR 008 behaviour, the default of `verifyMiniAppPackage`) and
   `warn`. `MiniAppInstaller` defaults to `warn`, because its only production
   caller is the store install path; a caller that needs the old gate passes
   `signaturePolicy: MiniAppSignaturePolicy.required`.
2. **What still fails hard under `warn`:**
   - the archive size limit, ZIP structure and archive-bomb limits,
   - the manifest schema, paths, extensions and executable checks,
   - every file's size and SHA-256 against the manifest,
   - the `minRuntimeVersion` gate, the downgrade and revocation rules,
   - a same-version package whose fingerprint differs.
   The bytes the device executes are still the bytes the manifest describes.
3. **What a warning tolerates:** a missing `signature.ed25519`, an unknown
   `keyId`, or a signature that does not verify. The verifier returns the code
   on `VerifiedMiniAppPackage.signatureWarning`; the installer copies it to
   `MiniAppInstallResult.signatureWarning` and to `install.json`. The hub shows
   it once, at install time, with the code.
4. **No silent downgrade.** The warning codes are the existing
   `PACKAGE_SIGNATURE_INVALID` and `PACKAGE_FORMAT_UNSUPPORTED` (missing
   signature file) plus `PACKAGE_SIGNATURE_MISSING`, recorded in the marker and
   in telemetry through the install failure path only when the install fails.
   `signaturePolicy` is never inferred from the environment.
5. **The production key stays pinned.** `prod-1` remains in
   `miniAppTrustedPackageKeys`; a valid signature still verifies and produces an
   empty `signatureWarning`. `warn` is not "skip the check".

## Why not the alternatives

- **Remove the verifier entirely.** The installer also enforces file hashes,
  paths and the runtime gate, so removing verification would drop far more than
  the signature. Refused.
- **Keep `required` and add a "trust this package" prompt.** The owner asked for
  a tap to open, and a prompt on a phone is a second gate with no new
  information for the user.
- **Signature only when the store says so.** A server-controlled policy flag is
  a remote switch for a local security decision; the app would then trust the
  same server twice.

## Consequences and risks

- A compromised store or CDN can deliver JS that runs in the WebView with the
  bridge's camera, location, clipboard and storage access. Per-file hashes do
  not help: the attacker controls the manifest too. This is the accepted risk.
- An integrity bug in a release is still caught by the hash check, and a
  malformed or oversized archive is still refused; only provenance is weaker.
- The marker keeps the warning, so a future build can report how many installs
  ran unsigned and raise the policy back to `required` without a data migration.
- Tests that assert refusal pass `signaturePolicy: required` explicitly; tests
  for the store path assert the warning and the successful install.

## Cost and effort to reverse

Low: flip `MiniAppInstaller.signaturePolicy` back to `required` (or change the
default) and keep the existing tests. No package format or stored data changes.
