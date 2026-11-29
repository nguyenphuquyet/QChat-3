import assert from "node:assert/strict";
import test from "node:test";

import { developerAuthRoutes, type DeveloperAuth } from "../apps/server/src/modules/v1/auth";
import { developerProfileRoutes } from "../apps/server/src/modules/v1/developers/profile";
import type {
  DeveloperIdentity,
  DeveloperStore,
} from "../apps/server/src/modules/v1/developers/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type {
  V1AuditEntry,
  V1Deps,
} from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

const user = {
  userId: "u1",
  sessionId: "s1",
  role: "USER",
  permissions: [] as string[],
};

function memoryStore() {
  const byUser = new Map<string, DeveloperIdentity>();
  let sequence = 0;
  const store = {
    ensureCalls: 0,
    async ensure(userId: string, displayName: string) {
      store.ensureCalls += 1;
      const existing = byUser.get(userId);
      if (existing) return existing;
      const identity: DeveloperIdentity = {
        developer: {
          id: `dev-${++sequence}`,
          userId,
          displayName: displayName || "Developer",
          contactEmail: "",
          website: "",
          country: "",
          status: "ACTIVE",
          createdAt: "2026-11-29T00:00:00.000Z",
        },
        role: "OWNER",
      };
      byUser.set(userId, identity);
      return identity;
    },
    async update(
      userId: string,
      patch: Partial<DeveloperIdentity["developer"]>,
    ) {
      const existing = await store.ensure(userId, "");
      const next = {
        developer: { ...existing.developer, ...patch },
        role: existing.role,
      };
      byUser.set(userId, next);
      return next;
    },
    async find(userId: string) {
      return byUser.get(userId) ?? null;
    },
  };
  return store;
}

function fakeAuth() {
  const revoked: string[] = [];
  const auth: DeveloperAuth = {
    async login(identifier, password, deviceName) {
      if (identifier !== "dev" || password !== "secret")
        throw new ApiError(401, "INVALID_CREDENTIALS");
      assert.equal(deviceName, "QChat IDE");
      return {
        userId: "u1",
        accessToken: "access-token",
        refreshToken: "refresh-token",
        user: {
          nickname: "Dev",
          qchatId: "dev",
          email: "dev@example.com",
          role: "USER",
        },
      };
    },
    async revoke(sessionId) {
      revoked.push(sessionId);
    },
  };
  return { auth, revoked };
}

function setup() {
  const store = memoryStore();
  const { auth, revoked } = fakeAuth();
  const audits: V1AuditEntry[] = [];
  const deps: V1Deps = {
    authenticate: async (token) => {
      if (token === "good") return user;
      throw new ApiError(401, "UNAUTHORIZED");
    },
    rateLimit: async () => {},
    isManager: () => false,
    audit: async (entry) => {
      audits.push(entry);
    },
  };
  const routes = [
    ...developerAuthRoutes(auth, store),
    ...developerProfileRoutes(store),
  ];
  return { route: createV1Router(routes, deps), store, revoked, audits };
}

const request = (path: string, init: RequestInit = {}) =>
  new Request(`https://api.qchat.example${path}`, init);

const json = (body: unknown, token?: string) => ({
  method: "POST",
  headers: {
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(body),
});

test("developer login returns the token pair and the owner account", async () => {
  const { route } = setup();
  const response = await route(
    request(
      "/api/v1/auth/developer/session",
      json({ identifier: "dev", password: "secret", deviceName: "QChat IDE" }),
    ),
  );
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.accessToken, "access-token");
  assert.equal(data.refreshToken, "refresh-token");
  assert.equal(data.developer.userId, "u1");
  assert.equal(data.role, "OWNER");
});

test("a wrong password is INVALID_CREDENTIALS", async () => {
  const { route } = setup();
  const response = await route(
    request(
      "/api/v1/auth/developer/session",
      json({ identifier: "dev", password: "wrong" }),
    ),
  );
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "INVALID_CREDENTIALS");
});

test("a login without a password is a validation error", async () => {
  const { route } = setup();
  const response = await route(
    request(
      "/api/v1/auth/developer/session",
      json({ identifier: "dev" }),
    ),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
});

test("the developer me route needs a session", async () => {
  const { route } = setup();
  const response = await route(request("/api/v1/auth/developer/me"));
  assert.equal(response.status, 401);
});

test("the developer me route returns the account and role", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/auth/developer/me", {
      headers: { authorization: "Bearer good" },
    }),
  );
  const data = (await response.json()).data;
  assert.equal(data.userId, "u1");
  assert.equal(data.sessionId, "s1");
  assert.equal(data.developerRole, "OWNER");
  assert.equal(data.developer.userId, "u1");
});

test("reading the profile creates the account once", async () => {
  const { route, store } = setup();
  const first = await route(
    request("/api/v1/developers/me", {
      headers: { authorization: "Bearer good" },
    }),
  );
  const second = await route(
    request("/api/v1/developers/me", {
      headers: { authorization: "Bearer good" },
    }),
  );
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const a = (await first.json()).data;
  const b = (await second.json()).data;
  assert.equal(a.developer.id, b.developer.id);
  assert.equal(store.ensureCalls, 2);
});

test("the profile patch updates and audits", async () => {
  const { route, audits } = setup();
  const response = await route(
    request("/api/v1/developers/me", {
      method: "PATCH",
      headers: {
        authorization: "Bearer good",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        displayName: "Acme Mini Apps",
        contactEmail: "team@example.com",
        country: "vn",
      }),
    }),
  );
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.developer.displayName, "Acme Mini Apps");
  assert.equal(data.developer.contactEmail, "team@example.com");
  assert.equal(data.developer.country, "VN");
  assert.deepEqual(audits, [
    { actorId: "u1", action: "developer.profile.update", targetId: "u1" },
  ]);
});

test("the profile patch validates the email and the URL", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/developers/me", {
      method: "PATCH",
      headers: {
        authorization: "Bearer good",
        "content-type": "application/json",
      },
      body: JSON.stringify({ contactEmail: "not-an-email" }),
    }),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
});

test("the profile patch refuses an empty or unknown body", async () => {
  const { route } = setup();
  const empty = await route(
    request("/api/v1/developers/me", {
      method: "PATCH",
      headers: {
        authorization: "Bearer good",
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error.code, "NOTHING_TO_UPDATE");

  const unknown = await route(
    request("/api/v1/developers/me", {
      method: "PATCH",
      headers: {
        authorization: "Bearer good",
        "content-type": "application/json",
      },
      body: JSON.stringify({ role: "OWNER" }),
    }),
  );
  assert.equal(unknown.status, 400);
});

test("the profile patch needs a session", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/developers/me", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: "Nope" }),
    }),
  );
  assert.equal(response.status, 401);
});

test("signing out revokes the session and audits it", async () => {
  const { route, revoked, audits } = setup();
  const response = await route(
    request("/api/v1/auth/developer/session", {
      method: "DELETE",
      headers: { authorization: "Bearer good" },
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(revoked, ["s1"]);
  assert.deepEqual(audits, [
    { actorId: "u1", action: "developer.session.revoke", targetId: "s1" },
  ]);
});
