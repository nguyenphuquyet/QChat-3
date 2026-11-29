import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { createV1Router } from "../apps/server/src/modules/v1/router";
import type {
  V1AuditEntry,
  V1Deps,
  V1Route,
} from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

const origin = "https://qchat.example";
process.env.WEB_ORIGIN = origin;

const user = {
  userId: "u1",
  sessionId: "s1",
  role: "USER",
  permissions: [] as string[],
};
const admin = {
  userId: "a1",
  sessionId: "s2",
  role: "ADMIN",
  permissions: [] as string[],
};

const routes: readonly V1Route[] = [
  {
    method: "GET",
    pattern: "",
    access: "public",
    handler: async () => ({ ok: true }),
  },
  {
    method: "GET",
    pattern: "items/:id",
    access: "public",
    handler: async (ctx) => ({ id: ctx.params.id }),
  },
  {
    method: "GET",
    pattern: "me",
    access: "user",
    handler: async (ctx) => ({ userId: ctx.auth?.userId }),
  },
  {
    method: "POST",
    pattern: "admin/items",
    access: "operator",
    audit: {
      action: "item.create",
      target: (ctx) => (ctx.body as { id: string }).id,
    },
    handler: async () => ({ created: true }),
  },
  {
    method: "POST",
    pattern: "conflict",
    access: "public",
    handler: async () => {
      throw new ApiError(409, "ALREADY_EXISTS");
    },
  },
  {
    method: "POST",
    pattern: "invalid",
    access: "public",
    handler: async () => {
      z.object({ name: z.string() }).parse({});
    },
  },
  {
    method: "POST",
    pattern: "crash",
    access: "public",
    handler: async () => {
      throw new Error("secret detail");
    },
  },
  {
    method: "GET",
    pattern: "limited",
    access: "public",
    limit: 2,
    handler: async () => ({ ok: true }),
  },
  {
    method: "PUT",
    pattern: "upload",
    access: "public",
    body: { kind: "binary", mediaType: "application/zip", maxBytes: 16 },
    handler: async (ctx) => ({
      isBuffer: Buffer.isBuffer(ctx.body),
      length: Buffer.isBuffer(ctx.body) ? ctx.body.length : -1,
    }),
  },
];

function setup(overrides: Partial<V1Deps> = {}) {
  const audits: V1AuditEntry[] = [];
  const counts = new Map<string, number>();
  const deps: V1Deps = {
    authenticate: async (token) => {
      if (token === "admin") return admin;
      if (token === "good") return user;
      throw new ApiError(401, "UNAUTHORIZED");
    },
    rateLimit: async (key, limit) => {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      if (next > limit) throw new ApiError(429, "RATE_LIMITED");
    },
    isManager: (auth) => auth.role === "ADMIN" || auth.permissions.length > 0,
    audit: async (entry) => {
      audits.push(entry);
    },
    ...overrides,
  };
  return { route: createV1Router(routes, deps), audits };
}

function request(
  path: string,
  init: RequestInit = {},
  base = "https://api.qchat.example",
) {
  return new Request(`${base}${path}`, init);
}

const json = (body: string) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body,
});

test("success uses the data/requestId envelope", async () => {
  const { route } = setup();
  const response = await route(request("/api/v1"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(response.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/);
  const body = await response.json();
  assert.deepEqual(body.data, { ok: true });
  assert.equal(body.requestId, response.headers.get("x-request-id"));
});

test("a valid caller request id is echoed", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1", { headers: { "x-request-id": "abcdefgh" } }),
  );
  assert.equal(response.headers.get("x-request-id"), "abcdefgh");
  assert.equal((await response.json()).requestId, "abcdefgh");
});

test("an invalid request id is replaced", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1", { headers: { "x-request-id": "bad id!" } }),
  );
  assert.notEqual(response.headers.get("x-request-id"), "bad id!");
});

test("unknown paths are 404 NOT_FOUND", async () => {
  const { route } = setup();
  const response = await route(request("/api/v1/nope"));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "NOT_FOUND");
});

test("a known path with another method is 405 and lists Allow", async () => {
  const { route } = setup();
  const response = await route(request("/api/v1", { method: "POST" }));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET");
  assert.equal((await response.json()).error.code, "METHOD_NOT_ALLOWED");
});

test("path parameters are captured", async () => {
  const { route } = setup();
  const response = await route(request("/api/v1/items/app-1"));
  assert.deepEqual((await response.json()).data, { id: "app-1" });
});

test("an encoded slash is refused", async () => {
  const { route } = setup();
  const response = await route(request("/api/v1/items/a%2Fb"));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "INVALID_PATH");
});

test("a user route without a token is 401", async () => {
  const { route } = setup();
  const response = await route(request("/api/v1/me"));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "UNAUTHORIZED");
});

test("a user route with a bad token is 401", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/me", { headers: { authorization: "Bearer bad" } }),
  );
  assert.equal(response.status, 401);
});

test("a user route receives the authenticated identity", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/me", { headers: { authorization: "Bearer good" } }),
  );
  assert.deepEqual((await response.json()).data, { userId: "u1" });
});

test("a public route with a bad token is still 401", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1", { headers: { authorization: "Bearer bad" } }),
  );
  assert.equal(response.status, 401);
});

test("an operator route refuses a non-manager", async () => {
  const { route, audits } = setup();
  const response = await route(
    request(
      "/api/v1/admin/items",
      {
        method: "POST",
        headers: {
          authorization: "Bearer good",
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: "app-1" }),
      },
    ),
  );
  assert.equal(response.status, 403);
  assert.equal(audits.length, 0);
});

test("an operator mutation is audited after success", async () => {
  const { route, audits } = setup();
  const response = await route(
    request("/api/v1/admin/items", {
      method: "POST",
      headers: {
        authorization: "Bearer admin",
        "content-type": "application/json",
      },
      body: JSON.stringify({ id: "app-1" }),
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(audits, [
    { actorId: "a1", action: "item.create", targetId: "app-1" },
  ]);
});

test("a read is never audited", async () => {
  const { route, audits } = setup();
  await route(request("/api/v1"));
  assert.equal(audits.length, 0);
});

test("an audit write failure is AUDIT_FAILED, not a silent success", async () => {
  const { route } = setup({
    audit: async () => {
      throw new Error("database is down");
    },
  });
  const response = await route(
    request("/api/v1/admin/items", {
      method: "POST",
      headers: {
        authorization: "Bearer admin",
        "content-type": "application/json",
      },
      body: JSON.stringify({ id: "app-1" }),
    }),
  );
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error.code, "AUDIT_FAILED");
});

test("an ApiError keeps its status and code", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/conflict", json(JSON.stringify({}))),
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "ALREADY_EXISTS");
});

test("a ZodError becomes VALIDATION_ERROR with paths only", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/invalid", json(JSON.stringify({}))),
  );
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.deepEqual(body.error.details, [{ path: ["name"], code: "invalid_type" }]);
});

test("an unexpected error is SERVICE_ERROR without the message", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/crash", json(JSON.stringify({}))),
  );
  assert.equal(response.status, 500);
  const text = await response.text();
  assert.equal(JSON.parse(text).error.code, "SERVICE_ERROR");
  assert.equal(text.includes("secret detail"), false);
});

test("malformed JSON is INVALID_JSON", async () => {
  const { route } = setup();
  const response = await route(request("/api/v1/conflict", json("{")));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "INVALID_JSON");
});

test("a non-JSON body is UNSUPPORTED_MEDIA_TYPE", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/conflict", { method: "POST", body: "x" }),
  );
  assert.equal(response.status, 415);
  assert.equal((await response.json()).error.code, "UNSUPPORTED_MEDIA_TYPE");
});

test("a body over 128 KB is BODY_TOO_LARGE", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/conflict", json(JSON.stringify({ x: "a".repeat(130_000) }))),
  );
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, "BODY_TOO_LARGE");
});

test("a binary route receives the raw bytes", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/upload", {
      method: "PUT",
      headers: { "content-type": "application/zip" },
      body: new Uint8Array([1, 2, 3]),
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { isBuffer: true, length: 3 });
});

test("a binary route refuses another media type", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/upload", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
  );
  assert.equal(response.status, 415);
  assert.equal((await response.json()).error.code, "UNSUPPORTED_MEDIA_TYPE");
});

test("a binary body over the route cap is BODY_TOO_LARGE", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/upload", {
      method: "PUT",
      headers: { "content-type": "application/zip" },
      body: new Uint8Array(17),
    }),
  );
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, "BODY_TOO_LARGE");
});

test("an empty binary body is BODY_REQUIRED", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/upload", {
      method: "PUT",
      headers: { "content-type": "application/zip" },
      body: new Uint8Array(0),
    }),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "BODY_REQUIRED");
});

test("a JSON route refuses a binary content type", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/conflict", {
      method: "POST",
      headers: { "content-type": "application/zip" },
      body: new Uint8Array([1]),
    }),
  );
  assert.equal(response.status, 415);
  assert.equal((await response.json()).error.code, "UNSUPPORTED_MEDIA_TYPE");
});

test("the per-route limit is enforced", async () => {
  const { route } = setup();
  assert.equal((await route(request("/api/v1/limited"))).status, 200);
  assert.equal((await route(request("/api/v1/limited"))).status, 200);
  const third = await route(request("/api/v1/limited"));
  assert.equal(third.status, 429);
  assert.equal((await third.json()).error.code, "RATE_LIMITED");
});

test("CORS allows WEB_ORIGIN and refuses a foreign origin", async () => {
  const { route } = setup();
  const allowed = await route(
    request("/api/v1", { method: "OPTIONS", headers: { origin } }),
  );
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("access-control-allow-origin"), origin);
  assert.equal(
    allowed.headers.get("access-control-allow-methods"),
    "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  );

  const refused = await route(
    request("/api/v1", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example" },
    }),
  );
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).error.code, "ORIGIN_NOT_ALLOWED");
});

test("a duplicate method and pattern is refused at construction", () => {
  const route: V1Route = {
    method: "GET",
    pattern: "dupe",
    access: "public",
    handler: async () => ({ ok: true }),
  };
  assert.throws(
    () =>
      createV1Router([route, route], {
        authenticate: async () => user,
        rateLimit: async () => {},
        isManager: () => false,
        audit: async () => {},
      }),
    /Duplicate \/api\/v1 route/,
  );
});
