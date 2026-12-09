/**
 * Browser-facing proxy for the legacy admin endpoints (admin console).
 *
 * The legacy API authenticates with a Bearer access token, but the browser only
 * holds the httpOnly `qchat_admin` refresh cookie. `/api/admin/v1/*` already
 * exchanges that cookie through `proxyV1`; this module does the same for the
 * older business routes that still live in `src/services/api.ts`:
 *
 *   GET  /api/admin/legacy/stats
 *   GET  /api/admin/legacy/users?page=&q=
 *   ...
 *
 * The request keeps its public origin (the proxy rewrites only the path), so
 * the origin check in `handle` sees the same value the browser sent and a
 * request from a foreign origin is refused before the session is read.
 *
 * The proxy refuses a non-manager and requires `x-qchat-csrf: 1` on every
 * mutation, exactly like `/api/admin/v1`.
 */

import { isManager } from "../security/permissions";
import { handle } from "./api";
import { v1Session } from "./v1-proxy";

const cookieName = "qchat_admin";

function failure(code: string, status: number) {
  return Response.json({ error: code }, { status });
}

export async function proxyLegacyAdmin(
  request: Request,
  path: string[],
): Promise<Response> {
  const session = await v1Session(cookieName);
  if (!session) return failure("UNAUTHORIZED", 401);
  if (
    !isManager({ role: session.role, permissions: session.permissions })
  )
    return failure("FORBIDDEN", 403);

  const method = request.method;
  if (
    !["GET", "HEAD"].includes(method) &&
    request.headers.get("x-qchat-csrf") !== "1"
  )
    return failure("CSRF_REQUIRED", 403);

  const url = new URL(request.url);
  if (
    path.some(
      (segment) =>
        segment === "" ||
        segment === "." ||
        segment === ".." ||
        segment.includes("/") ||
        segment.includes("\\"),
    )
  )
    return failure("NOT_FOUND", 404);
  const internal = new URL(
    `/api/admin/${path.join("/")}${url.search}`,
    url.origin,
  );
  // A decoded `%2e%2e` segment must never escape the legacy admin prefix.
  if (!internal.pathname.startsWith("/api/admin/"))
    return failure("NOT_FOUND", 404);

  const headers = new Headers();
  headers.set("Authorization", `Bearer ${session.token}`);
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("Content-Type", contentType);
  if (process.env.WEB_ORIGIN) headers.set("Origin", process.env.WEB_ORIGIN);

  const body = ["GET", "HEAD"].includes(method)
    ? undefined
    : await request.arrayBuffer();

  const response = await handle(
    new Request(internal, {
      method,
      headers,
      body: body && body.byteLength > 0 ? body : undefined,
    }),
  );
  const result = new Response(response.body, response);
  result.headers.set("Cache-Control", "no-store");
  return result;
}
