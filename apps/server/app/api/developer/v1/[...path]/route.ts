import { cookies } from "next/headers";
import { handleV1 } from "../../../../../src/modules/v1";
import { accessToken, digest } from "../../../../../src/security/auth";
import { db } from "../../../../../src/services/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cookieName = "qchat_developer";

/// The v1 Developer Center never sees an access token. The httpOnly refresh
/// cookie is exchanged here for a short-lived access token, exactly like the
/// legacy proxy, so the browser only holds the refresh secret (ADR 022).
async function session() {
  const store = await cookies();
  const token = store.get(cookieName)?.value;
  if (!token) return null;
  const record = await db.userSession.findUnique({
    where: { refreshHash: digest(token) },
    include: { user: { select: { id: true, role: true, disabled: true } } },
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
    role: record.user.role,
  };
}

async function proxy(request: Request, path: string[]) {
  const user = await session();
  if (!user) return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const method = request.method;
  if (
    !["GET", "HEAD"].includes(method) &&
    request.headers.get("x-qchat-csrf") !== "1"
  )
    return Response.json({ error: "CSRF_REQUIRED" }, { status: 403 });

  const url = new URL(request.url);
  // The public origin, not a fake internal one: the package and store routes
  // build short-lived download URLs from `ctx.url.origin`.
  const internal = new URL(
    `/api/v1/${path.join("/")}${url.search}`,
    url.origin,
  );

  const headers = new Headers({ Authorization: `Bearer ${user.token}` });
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

type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, context: Context) {
  return proxy(request, (await context.params).path);
}
export async function POST(request: Request, context: Context) {
  return proxy(request, (await context.params).path);
}
export async function PUT(request: Request, context: Context) {
  return proxy(request, (await context.params).path);
}
export async function PATCH(request: Request, context: Context) {
  return proxy(request, (await context.params).path);
}
export async function DELETE(request: Request, context: Context) {
  return proxy(request, (await context.params).path);
}
