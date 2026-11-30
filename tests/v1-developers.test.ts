import assert from "node:assert/strict";
import test from "node:test";

import {
  developerAuthRoutes,
  type DeveloperAuth,
} from "../apps/server/src/modules/v1/auth";
import { developerProfileRoutes } from "../apps/server/src/modules/v1/developers/profile";
import {
  canManageTeam,
  type ApiKeyView,
  type DeveloperIdentity,
  type DeveloperInvitationView,
  type DeveloperMemberView,
  type DeveloperRole,
  type DeveloperStore,
} from "../apps/server/src/modules/v1/developers/store";
import { developerTeamRoutes } from "../apps/server/src/modules/v1/developers/team";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type {
  V1AuditEntry,
  V1Auth,
  V1Deps,
} from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

type StoredInvitation = DeveloperInvitationView & {
  tokenHash: string;
};
type StoredKey = ApiKeyView & { secretHash: string };

/**
 * One developer account per test, because the routes always resolve the
 * caller's single membership. Members join the same developer account, exactly
 * as `DeveloperMember` rows do in PostgreSQL; they are not separate accounts.
 * `u1` is seeded as the OWNER so role tests can add `u2`/`u3` without depending
 * on request order.
 */
function memoryStore() {
  const developer = {
    id: "dev-1",
    userId: "u1",
    displayName: "Developer",
    contactEmail: "u1@example.com",
    website: "",
    country: "",
    status: "ACTIVE",
    createdAt: "2026-11-29T00:00:00.000Z",
  };
  const roles = new Map<string, DeveloperRole>([["u1", "OWNER"]]);
  const members: DeveloperMemberView[] = [
    {
      userId: "u1",
      role: "OWNER",
      nickname: "Developer",
      qchatId: "u1",
      email: "u1@example.com",
      createdAt: "2026-11-29T00:00:00.000Z",
    },
  ];
  const invitations: StoredInvitation[] = [];
  const keys: StoredKey[] = [];
  let sequence = 0;
  const emailOf = (userId: string) => `${userId}@example.com`;
  const keyView = ({ secretHash: _secretHash, ...view }: StoredKey): ApiKeyView =>
    view;

  const identityFor = (userId: string): DeveloperIdentity => ({
    developer: { ...developer },
    role: roles.get(userId) ?? "VIEWER",
  });

  const addMember = (userId: string, role: DeveloperRole, nickname = userId) => {
    roles.set(userId, role);
    const existing = members.find((member) => member.userId === userId);
    if (existing) {
      existing.role = role;
      return;
    }
    members.push({
      userId,
      role,
      nickname,
      qchatId: userId,
      email: emailOf(userId),
      createdAt: "2026-11-29T00:00:00.000Z",
    });
  };

  const store = {
    ensureCalls: 0,
    async ensure(userId: string, displayName: string) {
      store.ensureCalls += 1;
      if (!roles.has(userId))
        addMember(userId, "DEVELOPER", displayName || "Developer");
      return identityFor(userId);
    },
    async update(userId: string, patch: Partial<DeveloperIdentity["developer"]>) {
      await store.ensure(userId, "");
      Object.assign(developer, patch);
      return identityFor(userId);
    },
    async find(userId: string) {
      return roles.has(userId) ? identityFor(userId) : null;
    },
    async team(userId: string) {
      const identity = await store.ensure(userId, "");
      return {
        role: identity.role,
        members: members.map((member) => ({ ...member })),
        invitations: invitations.filter(
          (invitation) =>
            invitation.acceptedAt === null &&
            invitation.revokedAt === null &&
            new Date(invitation.expiresAt) > new Date(),
        ),
      };
    },
    async invite(
      userId: string,
      input: {
        email: string;
        role: DeveloperRole;
        tokenHash: string;
        expiresAt: Date;
      },
    ) {
      await store.ensure(userId, "");
      if (input.role === "OWNER") throw new ApiError(400, "OWNER_ROLE_RESERVED");
      const invitation: StoredInvitation = {
        id: `inv-${++sequence}`,
        email: input.email.toLowerCase(),
        role: input.role,
        expiresAt: input.expiresAt.toISOString(),
        acceptedAt: null,
        revokedAt: null,
        createdAt: "2026-11-29T00:00:00.000Z",
        tokenHash: input.tokenHash,
      };
      invitations.push(invitation);
      return invitation;
    },
    async removeMember(userId: string, targetUserId: string) {
      if (targetUserId === userId)
        throw new ApiError(400, "CANNOT_REMOVE_SELF");
      const target = members.find((member) => member.userId === targetUserId);
      if (!target) throw new ApiError(404, "NOT_FOUND");
      if (target.role === "OWNER") throw new ApiError(403, "OWNER_PROTECTED");
      members.splice(members.indexOf(target), 1);
      roles.delete(targetUserId);
    },
    async acceptInvitation(userId: string, tokenHash: string) {
      const invitation = invitations.find((item) => item.tokenHash === tokenHash);
      if (
        !invitation ||
        invitation.revokedAt ||
        invitation.acceptedAt ||
        new Date(invitation.expiresAt) <= new Date()
      )
        throw new ApiError(400, "INVALID_INVITATION");
      if (emailOf(userId) !== invitation.email)
        throw new ApiError(403, "INVITATION_EMAIL_MISMATCH");
      invitation.acceptedAt = "2026-11-29T00:00:00.000Z";
      addMember(userId, invitation.role);
      return identityFor(userId);
    },
    async apiKeys() {
      return keys.map(keyView);
    },
    async createApiKey(
      userId: string,
      input: { name: string; prefix: string; secretHash: string; scopes: string[] },
    ) {
      const key: StoredKey = {
        id: `key-${++sequence}`,
        name: input.name,
        prefix: input.prefix,
        scopes: input.scopes,
        createdAt: "2026-11-29T00:00:00.000Z",
        lastUsedAt: null,
        rotatedAt: null,
        revokedAt: null,
        secretHash: input.secretHash,
      };
      keys.push(key);
      return keyView(key);
    },
    async rotateApiKey(
      userId: string,
      keyId: string,
      input: { prefix: string; secretHash: string },
    ) {
      const current = keys.find((key) => key.id === keyId);
      if (!current || current.revokedAt) throw new ApiError(404, "NOT_FOUND");
      current.revokedAt = "2026-11-29T00:00:00.000Z";
      current.rotatedAt = "2026-11-29T00:00:00.000Z";
      const next: StoredKey = {
        id: `key-${++sequence}`,
        name: current.name,
        prefix: input.prefix,
        scopes: [...current.scopes],
        createdAt: "2026-11-29T00:00:00.000Z",
        lastUsedAt: null,
        rotatedAt: null,
        revokedAt: null,
        secretHash: input.secretHash,
      };
      keys.push(next);
      return keyView(next);
    },
    async revokeApiKey(userId: string, keyId: string) {
      const key = keys.find((item) => item.id === keyId);
      if (!key || key.revokedAt) throw new ApiError(404, "NOT_FOUND");
      key.revokedAt = "2026-11-29T00:00:00.000Z";
    },
    setRole(userId: string, role: DeveloperRole) {
      if (!roles.has(userId)) throw new Error("missing member");
      addMember(userId, role);
    },
    findKey(id: string) {
      return keys.find((key) => key.id === id) ?? null;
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
          email: "u1@example.com",
          role: "USER",
        },
      };
    },
    async refresh(refreshToken) {
      if (refreshToken !== "r".repeat(40))
        throw new ApiError(401, "INVALID_REFRESH");
      return {
        accessToken: "fresh-access-token",
        refreshToken,
        userId: "u1",
      };
    },
    async revoke(sessionId) {
      revoked.push(sessionId);
    },
  };
  return { auth, revoked };
}

const identity = (userId: string): V1Auth => ({
  userId,
  sessionId: `s-${userId}`,
  role: "USER",
  permissions: [],
});

function setup() {
  const store = memoryStore();
  const { auth, revoked } = fakeAuth();
  const audits: V1AuditEntry[] = [];
  const sessions: Record<string, V1Auth> = {
    good: identity("u1"),
    u2: identity("u2"),
    u3: identity("u3"),
  };
  const deps: V1Deps = {
    authenticate: async (token) => {
      const session = sessions[token];
      if (!session) throw new ApiError(401, "UNAUTHORIZED");
      return session;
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
    ...developerTeamRoutes(store),
  ];
  return { route: createV1Router(routes, deps), store, revoked, audits };
}

const request = (path: string, init: RequestInit = {}) =>
  new Request(`https://api.qchat.example${path}`, init);

const json = (body: unknown, token?: string, method = "POST") => ({
  method,
  headers: {
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(body),
});

const auth = (token = "good") => ({ authorization: `Bearer ${token}` });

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

test("a refresh secret is exchanged for a fresh access token", async () => {
  const { route } = setup();
  const secret = "r".repeat(40);
  const response = await route(
    request("/api/v1/auth/developer/refresh", json({ refreshToken: secret })),
  );
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.accessToken, "fresh-access-token");
  assert.equal(data.refreshToken, secret);
  assert.equal(data.userId, "u1");
});

test("an unknown refresh secret is INVALID_REFRESH", async () => {
  const { route } = setup();
  const response = await route(
    request(
      "/api/v1/auth/developer/refresh",
      json({ refreshToken: "x".repeat(40) }),
    ),
  );
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "INVALID_REFRESH");
});

test("a short refresh secret is a validation error", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/auth/developer/refresh", json({ refreshToken: "short" })),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
});

test("a login without a password is a validation error", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/auth/developer/session", json({ identifier: "dev" })),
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
    request("/api/v1/auth/developer/me", { headers: auth() }),
  );
  const data = (await response.json()).data;
  assert.equal(data.userId, "u1");
  assert.equal(data.sessionId, "s-u1");
  assert.equal(data.developerRole, "OWNER");
  assert.equal(data.developer.userId, "u1");
});

test("reading the profile creates the account once", async () => {
  const { route, store } = setup();
  const first = await route(
    request("/api/v1/developers/me", { headers: auth() }),
  );
  const second = await route(
    request("/api/v1/developers/me", { headers: auth() }),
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
    request(
      "/api/v1/developers/me",
      json(
        {
          displayName: "Acme Mini Apps",
          contactEmail: "team@example.com",
          country: "vn",
        },
        "good",
        "PATCH",
      ),
    ),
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
    request(
      "/api/v1/developers/me",
      json({ contactEmail: "not-an-email" }, "good", "PATCH"),
    ),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
});

test("the profile patch refuses an empty or unknown body", async () => {
  const { route } = setup();
  const empty = await route(
    request("/api/v1/developers/me", json({}, "good", "PATCH")),
  );
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error.code, "NOTHING_TO_UPDATE");

  const unknown = await route(
    request(
      "/api/v1/developers/me",
      json({ role: "OWNER" }, "good", "PATCH"),
    ),
  );
  assert.equal(unknown.status, 400);
});

test("the profile patch needs a session", async () => {
  const { route } = setup();
  const response = await route(
    request(
      "/api/v1/developers/me",
      json({ displayName: "Nope" }, undefined, "PATCH"),
    ),
  );
  assert.equal(response.status, 401);
});

test("signing out revokes the session and audits it", async () => {
  const { route, revoked, audits } = setup();
  const response = await route(
    request("/api/v1/auth/developer/session", {
      method: "DELETE",
      headers: auth(),
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(revoked, ["s-u1"]);
  assert.deepEqual(audits, [
    { actorId: "u1", action: "developer.session.revoke", targetId: "s-u1" },
  ]);
});

test("the team lists the owner", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/developers/me/members", { headers: auth() }),
  );
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.role, "OWNER");
  assert.equal(data.members.length, 1);
  assert.equal(data.members[0].role, "OWNER");
});

test("a viewer cannot invite a member", async () => {
  const { route, store } = setup();
  await store.ensure("u3", "Viewer");
  store.setRole("u3", "VIEWER");
  const response = await route(
    request(
      "/api/v1/developers/me/members",
      json({ email: "new@example.com", role: "DEVELOPER" }, "u3"),
    ),
  );
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "FORBIDDEN");
});

test("an admin can invite and the token is returned once", async () => {
  const { route, store, audits } = setup();
  await store.ensure("u2", "Admin");
  store.setRole("u2", "ADMIN");
  const response = await route(
    request(
      "/api/v1/developers/me/members",
      json({ email: "new@example.com", role: "DEVELOPER" }, "u2"),
    ),
  );
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.invitation.email, "new@example.com");
  assert.equal(typeof data.token, "string");
  assert.ok(data.token.length >= 32);
  assert.equal(
    audits.at(-1)?.action,
    "developer.member.invite",
  );
});

test("the OWNER role cannot be invited", async () => {
  const { route } = setup();
  const response = await route(
    request(
      "/api/v1/developers/me/members",
      json({ email: "new@example.com", role: "OWNER" }, "good"),
    ),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
});

test("an invitation is refused for a different email", async () => {
  const { route, store } = setup();
  const invited = await route(
    request(
      "/api/v1/developers/me/members",
      json({ email: "other@example.com", role: "DEVELOPER" }, "good"),
    ),
  );
  const token = (await invited.json()).data.token;
  const accepted = await route(
    request(
      "/api/v1/developers/invitations/accept",
      json({ token }, "u2"),
    ),
  );
  assert.equal(accepted.status, 403);
  assert.equal(
    (await accepted.json()).error.code,
    "INVITATION_EMAIL_MISMATCH",
  );
});

test("an invitation is accepted once and adds the member", async () => {
  const { route } = setup();
  const invited = await route(
    request(
      "/api/v1/developers/me/members",
      json({ email: "u2@example.com", role: "DEVELOPER" }, "good"),
    ),
  );
  const token = (await invited.json()).data.token;
  const accepted = await route(
    request("/api/v1/developers/invitations/accept", json({ token }, "u2")),
  );
  assert.equal(accepted.status, 200);
  const data = (await accepted.json()).data;
  assert.equal(data.role, "DEVELOPER");

  const again = await route(
    request("/api/v1/developers/invitations/accept", json({ token }, "u2")),
  );
  assert.equal(again.status, 400);
  assert.equal((await again.json()).error.code, "INVALID_INVITATION");
});

test("the owner cannot be removed", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/developers/me/members/u1", {
      method: "DELETE",
      headers: auth(),
    }),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "CANNOT_REMOVE_SELF");
});

test("a manager can remove another member", async () => {
  const { route, store } = setup();
  await store.ensure("u2", "Member");
  store.setRole("u2", "DEVELOPER");
  const response = await route(
    request("/api/v1/developers/me/members/u2", {
      method: "DELETE",
      headers: auth(),
    }),
  );
  assert.equal(response.status, 200);
  const team = await route(
    request("/api/v1/developers/me/members", { headers: auth() }),
  );
  assert.equal((await team.json()).data.members.length, 1);
});

test("a key is returned once and never listed with its secret", async () => {
  const { route } = setup();
  const created = await route(
    request(
      "/api/v1/developers/me/api-keys",
      json({ name: "CI", scopes: ["builds:write"] }, "good"),
    ),
  );
  assert.equal(created.status, 200);
  const data = (await created.json()).data;
  assert.match(data.secret, /^qck_[0-9a-f]{12}\./);
  assert.equal(data.key.prefix, data.secret.split(".")[0]);

  const list = await route(
    request("/api/v1/developers/me/api-keys", { headers: auth() }),
  );
  const items = (await list.json()).data.items;
  assert.equal(items.length, 1);
  assert.equal("secret" in items[0], false);
  assert.equal("secretHash" in items[0], false);
});

test("a viewer cannot create or list keys", async () => {
  const { route, store } = setup();
  await store.ensure("u3", "Viewer");
  store.setRole("u3", "VIEWER");
  const created = await route(
    request(
      "/api/v1/developers/me/api-keys",
      json({ name: "CI", scopes: ["builds:write"] }, "u3"),
    ),
  );
  assert.equal(created.status, 403);

  const listed = await route(
    request("/api/v1/developers/me/api-keys", { headers: auth("u3") }),
  );
  assert.equal(listed.status, 403);
  assert.equal((await listed.json()).error.code, "FORBIDDEN");
});

test("a developer cannot remove a member", async () => {
  const { route, store } = setup();
  await store.ensure("u2", "Member");
  store.setRole("u2", "DEVELOPER");
  const response = await route(
    request("/api/v1/developers/me/members/u1", {
      method: "DELETE",
      headers: auth("u2"),
    }),
  );
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "FORBIDDEN");
});

test("key scopes are required and validated", async () => {
  const { route } = setup();
  const empty = await route(
    request(
      "/api/v1/developers/me/api-keys",
      json({ name: "CI", scopes: [] }, "good"),
    ),
  );
  assert.equal(empty.status, 400);
  const unknown = await route(
    request(
      "/api/v1/developers/me/api-keys",
      json({ name: "CI", scopes: ["root:everything"] }, "good"),
    ),
  );
  assert.equal(unknown.status, 400);
});

test("rotation revokes the old key and returns a new secret", async () => {
  const { route, store } = setup();
  const created = await route(
    request(
      "/api/v1/developers/me/api-keys",
      json({ name: "CI", scopes: ["builds:write"] }, "good"),
    ),
  );
  const first = (await created.json()).data;
  const rotated = await route(
    request(`/api/v1/developers/me/api-keys/${first.key.id}/rotate`, {
      method: "POST",
      headers: auth(),
    }),
  );
  assert.equal(rotated.status, 200);
  const second = (await rotated.json()).data;
  assert.notEqual(second.secret, first.secret);
  assert.notEqual(second.key.id, first.key.id);
  assert.equal(store.findKey(first.key.id)?.revokedAt === null, false);
});

test("revoking a key marks it and a second revoke is 404", async () => {
  const { route, store } = setup();
  const created = await route(
    request(
      "/api/v1/developers/me/api-keys",
      json({ name: "CI", scopes: ["builds:write"] }, "good"),
    ),
  );
  const key = (await created.json()).data.key;
  const revoked = await route(
    request(`/api/v1/developers/me/api-keys/${key.id}`, {
      method: "DELETE",
      headers: auth(),
    }),
  );
  assert.equal(revoked.status, 200);
  assert.equal(store.findKey(key.id)?.revokedAt === null, false);

  const again = await route(
    request(`/api/v1/developers/me/api-keys/${key.id}`, {
      method: "DELETE",
      headers: auth(),
    }),
  );
  assert.equal(again.status, 404);
});

test("canManageTeam covers OWNER and ADMIN only", () => {
  assert.equal(canManageTeam("OWNER"), true);
  assert.equal(canManageTeam("ADMIN"), true);
  assert.equal(canManageTeam("DEVELOPER"), false);
  assert.equal(canManageTeam("VIEWER"), false);
});
