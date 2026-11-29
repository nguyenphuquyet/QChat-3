/**
 * The `/api/v1` router (ADR 007).
 *
 * It is deliberately engine-free: matching, body parsing, authentication,
 * rate limiting, the audit seam and the response envelope live here, and the
 * PostgreSQL/Redis/key implementations are injected by `index.ts`. That keeps
 * the rules testable without a database and stops a domain module from
 * inventing its own error shape.
 *
 * Envelope:
 *
 *   success: { "data": <value>, "requestId": "<id>" }
 *   failure: { "error": { "code": "<CODE>", "details": [...] }, "requestId": "<id>" }
 *
 * `X-Request-Id` is echoed on every response. A caller-supplied id is kept only
 * when it matches `[A-Za-z0-9_-]{8,64}`, so a header cannot inject anything
 * into a log line.
 */

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { ApiError } from "../../security/errors";
import type {
  V1Access,
  V1Auth,
  V1Context,
  V1Deps,
  V1Method,
  V1Route,
} from "./shared/types";

const MAX_BODY_BYTES = 128_000;
const DEFAULT_RATE_LIMIT = 180;
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const METHODS: readonly V1Method[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
];
const BODY_METHODS: readonly V1Method[] = ["POST", "PUT", "PATCH"];

type Match = { route: V1Route; params: Record<string, string> };

export function createV1Router(routes: readonly V1Route[], deps: V1Deps) {
  // A duplicate method+pattern would silently shadow a handler; refuse it when
  // the router is built rather than at request time.
  const declared = new Set<string>();
  for (const route of routes) {
    const key = `${route.method} ${route.pattern}`;
    if (declared.has(key))
      throw new Error(`Duplicate /api/v1 route: ${route.method} /${route.pattern}`);
    declared.add(key);
  }

  return async function route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const requestId = requestIdFrom(request.headers.get("x-request-id"));
    const origin = request.headers.get("origin");
    const cors = corsHeaders(origin);
    if (!cors)
      return failure("ORIGIN_NOT_ALLOWED", 403, requestId, null, origin);
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers: cors });

    const method = request.method as V1Method;
    if (!METHODS.includes(method))
      return failure("METHOD_NOT_ALLOWED", 405, requestId, cors, origin);

    try {
      const path = pathSegments(url.pathname);
      if (!path) throw new ApiError(404, "NOT_FOUND");
      const matches = routes
        .map((candidate) => match(candidate, path))
        .filter((value): value is Match => value !== null);
      if (matches.length === 0) throw new ApiError(404, "NOT_FOUND");
      const selected = matches.find((value) => value.route.method === method);
      if (!selected)
        return failure(
          "METHOD_NOT_ALLOWED",
          405,
          requestId,
          cors,
          origin,
          { Allow: allowHeader(matches) },
        );

      const body = await readBody(request, method, selected.route);
      const auth = await authenticate(request, selected.route.access, deps);
      await deps.rateLimit(
        rateKey(auth, request),
        selected.route.limit ?? DEFAULT_RATE_LIMIT,
      );

      const ctx: V1Context = {
        method,
        path,
        params: selected.params,
        url,
        headers: request.headers,
        body,
        auth,
        requestId,
      };
      const result = await selected.route.handler(ctx);
      if (selected.route.audit && auth) {
        try {
          await deps.audit(
            {
              actorId: auth.userId,
              action: selected.route.audit.action,
              targetId: selected.route.audit.target(ctx),
            },
            {
              role: auth.role,
              requestId,
              method,
              path: url.pathname,
            },
          );
        } catch (error) {
          // The mutation committed before the write failed. The audit row and
          // the mutation are not one transaction (ADR 034): a build mutation
          // also touches Redis, and wrapping every handler would put a queue
          // write inside a database transaction. The caller still gets a hard
          // failure, and the gap is recorded rather than hidden.
          console.error("Mini App audit write failed", {
            type: error instanceof Error ? error.name : "Unknown",
          });
          throw new ApiError(500, "AUDIT_FAILED");
        }
      }
      if (result instanceof Response) return result;
      return success(result ?? null, requestId, cors);
    } catch (error) {
      return mapError(error, requestId, cors, origin);
    }
  };
}

/** `/api/v1` -> `[]`, `/api/v1/apps` -> `["apps"]`, other -> null. */
function pathSegments(pathname: string): string[] | null {
  const prefix = "/api/v1";
  if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return null;
  const raw = pathname.slice(prefix.length).split("/").filter(Boolean);
  return raw.map((segment) => {
    try {
      const decoded = decodeURIComponent(segment);
      // A decoded slash would make one segment look like two; refuse instead of
      // guessing which path the caller meant.
      if (decoded.includes("/")) throw new ApiError(400, "INVALID_PATH");
      return decoded;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(400, "INVALID_PATH");
    }
  });
}

function match(route: V1Route, path: string[]): Match | null {
  const pattern = route.pattern ? route.pattern.split("/") : [];
  if (pattern.length !== path.length) return null;
  const params: Record<string, string> = {};
  for (let index = 0; index < pattern.length; index += 1) {
    const expected = pattern[index];
    const actual = path[index];
    if (expected.startsWith(":")) {
      const name = expected.slice(1);
      if (!name || !actual) return null;
      params[name] = actual;
      continue;
    }
    if (expected !== actual) return null;
  }
  return { route, params };
}

function allowHeader(matches: Match[]): string {
  return [...new Set(matches.map((value) => value.route.method))]
    .sort()
    .join(", ");
}

async function readBody(
  request: Request,
  method: V1Method,
  route: V1Route,
): Promise<unknown> {
  if (!BODY_METHODS.includes(method)) return {};
  const binary = route.body?.kind === "binary" ? route.body : null;
  if (binary) {
    const mediaType = (request.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (mediaType !== binary.mediaType)
      throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE");
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > binary.maxBytes) throw new ApiError(413, "BODY_TOO_LARGE");
    const bytes = Buffer.from(await request.arrayBuffer());
    if (bytes.length === 0) throw new ApiError(400, "BODY_REQUIRED");
    if (bytes.length > binary.maxBytes) throw new ApiError(413, "BODY_TOO_LARGE");
    return bytes;
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) throw new ApiError(413, "BODY_TOO_LARGE");
  const text = await request.text();
  if (text.length === 0) return {};
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "BODY_TOO_LARGE");
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE");
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "INVALID_JSON");
  }
}

async function authenticate(
  request: Request,
  access: V1Access,
  deps: V1Deps,
) {
  const header = request.headers.get("authorization");
  const token = /^Bearer (.+)$/i.exec(header ?? "")?.[1];
  if (!token) {
    if (access === "public") return null;
    throw new ApiError(401, "UNAUTHORIZED");
  }
  const auth = await deps.authenticate(token);
  if (access === "operator" && !deps.isManager(auth))
    throw new ApiError(403, "FORBIDDEN");
  return auth;
}

function rateKey(auth: V1Auth | null, request: Request): string {
  const identity = auth
    ? `user:${auth.userId}`
    : `ip:${request.headers.get("x-real-ip") ?? "unknown"}`;
  return `v1:${identity}`;
}

function requestIdFrom(value: string | null): string {
  const candidate = value?.trim() ?? "";
  return REQUEST_ID.test(candidate) ? candidate : randomUUID();
}

/**
 * CORS follows the legacy rule: an `Origin` must equal `WEB_ORIGIN`. A request
 * without an `Origin` (server-to-server, the IDE) is allowed; a foreign origin
 * is refused before routing.
 */
function corsHeaders(origin: string | null): Headers | null {
  const headers = new Headers();
  if (!origin) return headers;
  if (!process.env.WEB_ORIGIN || origin !== process.env.WEB_ORIGIN) return null;
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Vary", "Origin");
  headers.set(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, X-Request-Id, X-QChat-CSRF",
  );
  headers.set(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  );
  headers.set("Access-Control-Expose-Headers", "X-Request-Id");
  return headers;
}

function success(value: unknown, requestId: string, cors: Headers): Response {
  const headers = new Headers(cors);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Request-Id", requestId);
  return Response.json({ data: value, requestId }, { status: 200, headers });
}

function failure(
  code: string,
  status: number,
  requestId: string,
  cors: Headers | null,
  origin: string | null,
  extra: Record<string, string> = {},
  details?: unknown,
): Response {
  const headers = new Headers(cors ?? undefined);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Request-Id", requestId);
  for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  if (!cors && origin) headers.set("Vary", "Origin");
  return Response.json(
    { error: details === undefined ? { code } : { code, details }, requestId },
    { status, headers },
  );
}

function mapError(
  error: unknown,
  requestId: string,
  cors: Headers | null,
  origin: string | null,
): Response {
  if (error instanceof z.ZodError)
    return failure(
      "VALIDATION_ERROR",
      400,
      requestId,
      cors,
      origin,
      {},
      error.issues.map((issue) => ({ path: issue.path, code: issue.code })),
    );
  if (error instanceof ApiError)
    return failure(error.code, error.status, requestId, cors, origin);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002")
      return failure("ALREADY_EXISTS", 409, requestId, cors, origin);
    if (error.code === "P2025" || error.code === "P2003")
      return failure("NOT_FOUND", 404, requestId, cors, origin);
  }
  console.error("Mini App v1 request failed", {
    type: error instanceof Error ? error.name : "Unknown",
  });
  return failure("SERVICE_ERROR", 500, requestId, cors, origin);
}
