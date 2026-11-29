# ADR 021 — iOS signing and distribution

- **Status:** ACCEPTED (the decision is recorded; the signing itself is
  `BLOCKED` on owner input)
- **Date:** 2026-11-29
- **Milestone:** M8 (task 2)
- **Implements:** the "signing/distribution decision" item of section 11 M8 and
  the M8 release gate in `docs/store-policy.md` §3–4.

## Context

The iOS host is written and CI builds it. Two artifacts exist today:

1. a simulator app built on `macos-latest` — no signing needed, runs only in
   the simulator;
2. an **unsigned** IPA — proves that the archive, Swift packages and Flutter
   framework link, and cannot be installed on an iPhone as-is.

Nothing in the repository can sign for a device:

- Apple requires every installable app to be signed with a certificate issued
  to an Apple Developer Program team, and a provisioning profile that lists the
  device (development/ad hoc) or the distribution method (App Store/TestFlight).
- The agent has no Mac, no iPhone and no Apple account. The owner has not
  answered question 5 in `STATUS.md` §2.3 ("Is an Apple Developer account
  available, and who owns the 4.7.2 permission request and iOS signing?").
- Guideline 4.7.2 makes the native API surface a **review gate**: the host may
  not expose native platform APIs to Mini Apps without prior Apple permission.
  A signed build that exposes them before permission exists would be rejected,
  and building one would be a fake form of progress.

Android has the same shape: CI builds a debug APK, the production keystore does
not exist, and Play distribution is M11 work.

## Decision

### 1. Two tracks, never mixed

| Track | Artifact | Purpose | Signed |
|---|---|---|---|
| Development | simulator app + unsigned IPA from CI | prove the code compiles and links on Apple's toolchain | no |
| Distribution | device build signed by the owner's team | install on an iPhone, TestFlight, App Store | yes, owner-held |

The unsigned IPA is evidence for **"the build succeeds"** only. It is never
described as installable, and no checklist item counts as passed from it.

### 2. The owner owns the Apple side

The Apple Developer Program membership, the team, the certificates, the
provisioning profiles, the App Store Connect record, the bundle identifier and
the 4.7.2 permission request belong to the owner. The repository records the
decision and the requirements; it does not invent an account, a team id or a
certificate.

The 4.7.2 request text and the API list are prepared in
`docs/store/apple-4.7.2-request.md`, ready to submit once the owner confirms the
account.

### 3. Secrets never enter the repository

If CI ever signs, the certificate (`.p12`), its password, the profile and the
App Store Connect key are GitHub Actions encrypted secrets scoped to the macOS
job, with the least privilege that still archives the app. They are never
committed, printed, cached in an artifact or placed in a log. The current
workflow does not sign, so it holds no Apple secret.

### 4. No side channel

There is no enterprise-program, self-signed, jailbreak, sideloading-service or
"trust this profile" path in the product. If the owner cannot provide an Apple
account, iOS distribution stops at the simulator and the device items stay
`BLOCKED`; the product does not pretend otherwise.

### 5. Android follows the same rule

The release keystore is owner-supplied and stored the same way. The debug APK
is development evidence; Play signing and the Play listing are M11.

### 6. Release gate

- **iOS device evidence:** needs a signed development build and a registered
  iPhone. Until then every iOS device item is `BLOCKED`.
- **TestFlight/App Store:** needs the owner's account, the 4.7.2 permission and
  the 4.7.1/4.7.4/4.7.5 product work (report/block, index links, age rating).
- **M11 production:** needs signed Android and iOS artifacts; the final report
  names who holds each key.

## Consequences

- M8 can close with `PASS` for the code and builds and `BLOCKED` for the
  device run, without pretending the IPA is installable.
- The first real-device checklist (§5.4) cannot start until the owner supplies
  a signed build; the CI artifacts are not a substitute.
- The 4.7.2 request becomes an explicit deliverable with a date and an owner,
  not a sentence in a risk table.
- Cost: the Apple Developer Program fee is the owner's; macOS CI minutes are
  already recorded per task in `STATUS.md`.

## Evidence

- `.github/workflows/flutter.yml` — the macOS jobs build the simulator app and
  the unsigned IPA; no signing step and no Apple secret.
- `docs/store-policy.md` §2.2–2.4 — the 4.7 rules and the permission risk.
- `docs/store/apple-4.7.2-request.md` — the API list, the web alternative for
  each one and the consent UI.
- `STATUS.md` §2.3 question 5 and §18 — the owner input and the M8 state.
