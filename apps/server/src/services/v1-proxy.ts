/**
 * The shared server-side proxy behind the `/api/developer/v1` and
 * `/api/admin/v1` browser routes (M9 task 13, reused by task 14).
 *
 * A console page never holds an access token. The httpOnly refresh cookie is
 * exchanged here for a ten-minute access token on every request, so a stolen
 * browser storage entry is not a credential and a revoked session stops
 * working immediately (ADR 022, ADR 035).
 *
 * The forwarded request keeps the public origin: the package and store routes
 * build short-lived download URLs from `ctx.url.origin`, and an internal
 * origin would produce links the browser cannot resolve.
 */

import { cookies } from "next/headers";

import { handleV1 } from "../modules/v1";
import { accessToken, digest } from "../security/auth";
import { isManager, normalizePermissions } from "../security/permissions";
import { db } from "./db";

export type V1ProxySession = {
  token: string;
  userId: string;
  role: string;
  permissions: string[];
};

/// Resolve a live refresh cookie to a session, or `null` when the cookie is
/// missing, revoked, expired, disabled or unknown.
export async function v1Session(
  cookieName: string,
): Promise<V1ProxySession | null> {
  const store = await cookies();
  const token = store.get(cookieName)?.value;
  if (!token) return null;
  const record = await db.userSession.findUnique({
    where: { refreshHash: digest(token) },
    include: {
      user: {
        select: {
          id: true,
          role: true,
          disabled: true,
          adminPermissions: true,
        },
      },
    },
  });
  if (
    !record ||
    record.revokedAt ||
    record.user.disabled ||
    (record.expiresAt !== null && record.expiresAt <= new Date())
  )
    return null;
  return {
    token: await accessToken(record.userId, record.id),
    userId: record.userId,
    role: record.user.role,
    permissions: normalizePermissions(record.user.adminPermissions),
  };
}

export type V1ProxyOptions = {
  cookieName: string;
  /// The operator consoles only accept a manager; a plain user is refused
  /// before the request reaches a route.
  manager?: boolean;
};

export async function proxyV1(
  request: Request,
  path: string[],
  options: V1ProxyOptions,
): Promise<Response> {
  const session = await v1Session(options.cookieName);
  if (!session)
    return Response.json(
      { error: { code: "UNAUTHORIZED" } },
      { status: 401 },
    );
  if (
    options.manager &&
    !isManager({ role: session.role, permissions: session.permissions })
  )
    return Response.json({ error: { code: "FORBIDDEN" } }, { status: 403 });

  const method = request.method;
  if (
    !["GET", "HEAD"].includes(method) &&
    request.headers.get("x-qchat-csrf") !== "1"
  )
    return Response.json({ error: { code: "CSRF_REQUIRED" } }, { status: 403 });

  const url = new URL(request.url);
  const internal = new URL(
    `/api/v1/${path.join("/")}${url.search}`,
    url.origin,
  );

  const headers = new Headers({ Authorization: `Bearer ${session.token}` });
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("Content-Type", contentType);
  if (process.env.WEB_ORIGIN) headers.set("Origin", process.env.WEB_ORIGIN);

  const body = ["GET", "HEAD"].includes(method)
    ? undefined
    : await request.arrayBuffer();

  const response = await handleV1(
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
