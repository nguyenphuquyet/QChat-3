# ADR 022 — `/api/v1` request contract

- **Status:** ACCEPTED (implemented in M9 task 2)
- **Date:** 2026-11-29
- **Milestone:** M9 (foundation)
- **Implements:** the API half of ADR 007 and the `/api/v1` route map in
  `STATUS.md` §20.

## Context

The legacy API answers with a bare JSON body and an `{ error: "CODE" }` object.
It has no request id, no per-route access declaration and no audit seam; each
module repeats its own checks. Four clients will call `/api/v1`: the mobile
store, the Developer Center, the desktop IDE and CI. They need one predictable
shape before the first domain module exists, because changing it later means
touching every client.

The router must also stay testable without PostgreSQL, Redis or a session key:
the server's integration environment is `BLOCKED` (production access), so the
contract is proven by unit tests with injected ports.

## Decision

### 1. One envelope

```
200 { "data": <value>, "requestId": "<id>" }
4xx { "error": { "code": "<CODE>", "details": [...] }, "requestId": "<id>" }
```

`details` is present only for `VALIDATION_ERROR`. The HTTP status carries the
class; the code is stable and machine-readable. `X-Request-Id` is echoed on
every response and in the body. A caller-supplied `X-Request-Id` is kept only
when it matches `[A-Za-z0-9_-]{8,64}`; otherwise the router generates a UUID, so
a header cannot inject text into a log line.

### 2. Three access levels

| Access | Requires | Checked by |
|---|---|---|
| `public` | nothing; a token, if present, is still verified | router |
| `user` | a valid QChat bearer session | router (`authenticate`) |
| `operator` | a session with at least one management section | router (`isManager`), then the handler checks the exact section |

A Mini App's package identity is not a fourth router level: distribution and
telemetry routes check the package in their own module. An invalid token on a
`public` route is still `401`; the router never ignores bad credentials.

### 3. Request body

Only `POST`, `PUT` and `PATCH` read a body. A non-empty body must be
`application/json`, at most 128 KB; otherwise `415 UNSUPPORTED_MEDIA_TYPE`,
`413 BODY_TOO_LARGE` or `400 INVALID_JSON`. `GET` and `DELETE` ignore the body.

### 4. Rate limit

One fixed-window counter per caller (`user:<id>` or `ip:<x-real-ip>`) through
the existing Redis `rateLimit`. Default 180 requests per minute; a route may
lower it. Exceeding it is `429 RATE_LIMITED`.

### 5. CORS

Same rule as the legacy API: a request with an `Origin` must match
`WEB_ORIGIN`; a request without one (IDE, CI, server-to-server) is allowed.
`OPTIONS` answers `204` with the allow headers, and a foreign origin is
`403 ORIGIN_NOT_ALLOWED` before routing.

### 6. Errors

- `ZodError` → `400 VALIDATION_ERROR`, `details` carries `path` and `code` only.
  Issue messages are never returned, so a schema cannot leak a value.
- `ApiError` → its own status and code.
- Prisma `P2002` → `409 ALREADY_EXISTS`; `P2025`/`P2003` → `404 NOT_FOUND`.
- Anything else → `500 SERVICE_ERROR`; the log records the error type only, and
  the response never contains the message.

### 7. Audit

A mutating route declares `audit: { action, target(ctx) }`. The router records
it only after the handler succeeds and only for an authenticated caller. If the
write fails the response is `500 AUDIT_FAILED`: the mutation may already have
committed, and pretending it was recorded would be worse than a loud failure.
M9 task 12 moves the audit write into the handler's own transaction so the two
commit together.

### 8. Dispatch

`src/services/api.ts` returns `handleV1(request)` for `path[0] === "v1"` before
the legacy switch. The router strips `/api/v1`, matches a declared pattern, and
answers `404 NOT_FOUND` or `405 METHOD_NOT_ALLOWED` with `Allow`. A route is
registered only when its handler is real; there are no stubs.

## Consequences

- A new route is one table entry plus its handler and tests; matching, auth,
  body limits, rate limiting, CORS and the envelope are not re-implemented.
- Clients branch on HTTP status and `error.code`, never on prose.
- The legacy `/api/miniapps/*` surface kept its bare-JSON responses through
  M9-M10; M11 task 10 removed it, so `/api/v1` is the only Mini App API and an
  old URL is a 404.
- The router's unit tests need no database: `V1Deps` injects `authenticate`,
  `rateLimit`, `isManager` and `audit`.

## Evidence

- `apps/server/src/modules/v1/router.ts` — the implementation.
- `apps/server/src/modules/v1/routes.ts` — the two real routes (descriptor,
  versioned health).
- `apps/server/src/modules/v1/index.ts` — the production wiring.
- `tests/v1-router.test.ts` — 24 tests: envelope, request id, 404/405, params,
  encoded slash, the three access levels, audit success/failure, error mapping,
  body limits, rate limit, CORS and duplicate-route detection.
- `pnpm typecheck` and `pnpm test` pass locally; CI runs both.
