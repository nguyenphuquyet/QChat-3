# ADR 007 — Backend shape for the new platform

- **Status:** ACCEPTED (implementation map confirmed in M9 task 1)
- **Date:** 2026-11-27 (implementation map added 2026-11-29)
- **Milestone:** M0 (implemented in M9)

## Context

Section 14 requires a modular monolith with clear domain boundaries, API prefix
`/api/v1/`, isolated build workers, a separate signing service, private source
storage, immutable artifacts, no manual review, and states for versions and
jobs. The existing server is a Next.js App Router service with Prisma/PostgreSQL,
S3-compatible storage, Redis and an audit log. It already carries the legacy QApp
domain.

## Decision

1. **Keep the existing Next.js server as the host of a modular monolith.** Do not
   add a second backend runtime.
2. **New domain modules under `apps/server/src/modules/v1/`** with the routes
   exposed under `/api/v1/`: `auth`, `developers`, `apps`, `projects`,
   `builds`, `packages`, `signing`, `versions`, `releases`, `distribution`,
   `permissions`, `analytics`, `crashes`, `compatibility`, `audit`.
3. **Reuse the shared infrastructure** (session verification, authorization,
   rate limiting, Prisma client, S3 client, audit log, push) through the existing
   services; do not fork them.
4. **Build workers are separate processes** (M9), with resource limits, timeouts,
   no signing keys, restricted network, cancellation, retries and logs. Developer
   scripts never run in the API process.
5. **Signing is a separate restricted service** (M9/M5 contract) with protected
   keys, rotation and revocation. The API process never holds the private key.
6. **No manual review.** Automated validation decides; `suspended` and `revoked`
   are operator controls. The legacy review workflow is `REMOVE` in the register.
7. The legacy `/api/miniapps/*` endpoints stayed through M9-M10 for production
   continuity and were removed with the legacy system in M11 task 10.

## Implementation map (M9 task 1, 2026-11-29)

Confirmed against `apps/server` before the first M9 module is written:

- **Dispatch.** `src/services/api.ts` strips `/api/`, so the new branch is
  `path[0] === "v1"` and runs before the legacy switch. A `/api/v1` request
  never reaches `miniAppsRoute`. The legacy `/api/miniapps/*` proxy in
  `app/api/[...path]/route.ts` was not edited in M9; M11 task 10 deleted the
  mini-app branches and the route now only wraps the legacy chat CORS.
- **Modules.** `src/modules/v1/<domain>/index.ts`, one folder per domain, each
  exporting a `route(ctx)`; shared helpers (`ids`, `page`, `envelope`, `audit`)
  live in `src/modules/v1/shared/`. No module imports another module's file
  directly.
- **Ownership.** Every developer route resolves the caller's session, then
  checks `MiniAppMember` (or `developerId`) for the app; every operator route
  uses the existing `security/permissions` sections. Public store, compatibility
  and telemetry routes use the QChat session and the package identity, never a
  developer session.
- **Contracts.** `packages/miniapp-contracts` supplies the manifest schema, the
  permission catalog, the compatibility matrix and the error codes. A change to
  an API name or a permission is a contracts change plus a server consumer,
  never a second list in the server.
- **Review.** The `/api/v1` code path never creates `MiniAppReview`. Automated
  checks publish a version; `suspended` and `revoked` are operator-only. The
  legacy table stayed read-only and was dropped in M11 task 10.
- **Processes.** The build worker is `apps/server/src/worker/` with its own
  entry point and no signing key. The signing service is
  `apps/server/src/signing/`, reachable only through an internal authenticated
  channel. Both are deployment units, not Next.js routes.
- **Tests.** `pnpm test:v1` runs unit tests with injected ports (no database);
  `pnpm typecheck` covers the server. Integration tests under
  `tests/integration/v1/` run only with a supplied `DATABASE_URL`, S3 and
  Redis, and are `BLOCKED` otherwise.
- **Labels.** CI green is `VERIFIED` for the build and tests only. Database,
  storage, worker fleet, signing service and deployment evidence is `BLOCKED`
  until production access exists.

The full route map and task order are in `STATUS.md` §20.

## Alternatives considered

1. **A new standalone service (e.g. NestJS/Fastify).** Cleaner boundaries, but a
   second deployment, second auth integration and second database client. The
   specification asks for a modular monolith, not a microservice fleet.
2. **Extend the legacy `miniapps.ts` module.** Forbidden by section 12.2.
3. **Serverless build workers.** Rejected for M9: no long-running build control,
   harder cancellation/timeout guarantees, and possible cost beyond the ceiling.

## Consequences and risks

- The Next.js process must not run builds; the worker is a separate entry point
  in M9.
- Route coexistence (`/api/miniapps` legacy, `/api/v1` new) is deliberate and
  must be documented so no client calls the wrong one.
- The signing service is a new deployment unit; its key handling is the highest
  security risk in M9.

## Cost and effort to reverse

Medium: the domain modules are separate files; moving them to another process is
possible. Changing the URL prefix later would break clients, so it is fixed now.
