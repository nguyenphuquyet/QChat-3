import assert from "node:assert/strict";
import test from "node:test";

import { appRoutes } from "../apps/server/src/modules/v1/apps/routes";
import {
  canTransitionAppStatus,
  type AppCaller,
  type AppStore,
  type AppView,
  type CallerResolver,
} from "../apps/server/src/modules/v1/apps/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type {
  V1AuditEntry,
  V1Auth,
  V1Deps,
} from "../apps/server/src/modules/v1/shared/types";
import { canTransferApps, canWriteApps } from "../apps/server/src/modules/v1/shared/roles";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

const NOW = "2026-11-29T00:00:00.000Z";

function memoryApps() {
  const apps = new Map<string, AppView>();
  const callers = new Map<string, AppCaller>();
  const emails = new Map<string, string>();
  let sequence = 0;

  const resolve: CallerResolver = async (userId) =>
    callers.get(userId) ?? {
      developerId: `dev-${userId}`,
      displayName: userId,
      contactEmail: `${userId}@example.com`,
      role: "OWNER",
    };

  const store: AppStore = {
    async list(caller) {
      return [...apps.values()]
        .filter((app) => app.developerId === caller.developerId)
        .map((app) => ({ ...app }));
    },
    async create(caller, input) {
      if (!canWriteApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
      if (apps.has(input.appId)) throw new ApiError(409, "ALREADY_EXISTS");
      const app: AppView = {
        id: `app-${++sequence}`,
        appId: input.appId,
        name: input.name,
        description: input.description,
        iconUrl: input.iconUrl,
        category: input.category,
        developerId: caller.developerId,
        developerName: caller.displayName,
        contactEmail: caller.contactEmail,
        supportUrl: "",
        privacyUrl: "",
        status: "DRAFT",
        statusReason: "",
        statusChangedAt: null,
        currentVersion: null,
        requestedPermissions: [...input.requestedPermissions],
        createdAt: NOW,
        updatedAt: NOW,
      };
      apps.set(app.appId, app);
      return { ...app };
    },
    async get(caller, appId) {
      const app = apps.get(appId);
      if (!app || app.developerId !== caller.developerId)
        throw new ApiError(404, "NOT_FOUND");
      return { ...app };
    },
    async update(caller, appId, patch) {
      if (!canWriteApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
      const app = await store.get(caller, appId);
      const next = { ...app, ...patch, updatedAt: NOW };
      apps.set(appId, next);
      return { ...next };
    },
    async transfer(caller, appId, email) {
      if (!canTransferApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
      const app = await store.get(caller, appId);
      if (app.status === "REVOKED") throw new ApiError(409, "APP_REVOKED");
      const targetUserId = emails.get(email.toLowerCase());
      if (!targetUserId) throw new ApiError(404, "NOT_FOUND");
      const target = await resolve(targetUserId);
      if (target.developerId === caller.developerId)
        throw new ApiError(400, "CANNOT_TRANSFER_TO_SELF");
      const next = {
        ...app,
        developerId: target.developerId,
        developerName: target.displayName,
        contactEmail: target.contactEmail,
        updatedAt: NOW,
      };
      apps.set(appId, next);
      return { ...next };
    },
    async remove(caller, appId) {
      if (!canTransferApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
      const app = await store.get(caller, appId);
      apps.delete(app.appId);
    },
  };

  return {
    store,
    resolve,
    apps,
    setCaller: (userId: string, caller: AppCaller) => callers.set(userId, caller),
    setEmail: (email: string, userId: string) =>
      emails.set(email.toLowerCase(), userId),
  };
}

const identity = (userId: string): V1Auth => ({
  userId,
  sessionId: `s-${userId}`,
  role: "USER",
  permissions: [],
});

function setup() {
  const memory = memoryApps();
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
  return {
    ...memory,
    audits,
    route: createV1Router(appRoutes(memory.store, memory.resolve), deps),
  };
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

test("creating an app returns a draft owned by the caller", async () => {
  const { route, audits } = setup();
  const response = await route(
    request(
      "/api/v1/apps",
      json(
        {
          appId: "acme.notes",
          name: "Acme Notes",
          description: "Notes",
          requestedPermissions: ["camera"],
        },
        "good",
      ),
    ),
  );
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.appId, "acme.notes");
  assert.equal(data.name, "Acme Notes");
  assert.equal(data.status, "DRAFT");
  assert.equal(data.developerId, "dev-u1");
  assert.equal(data.developerName, "u1");
  assert.deepEqual(data.requestedPermissions, ["camera"]);
  assert.deepEqual(audits, [
    { actorId: "u1", action: "app.create", targetId: "acme.notes" },
  ]);
});

test("an invalid app id or an unknown permission is refused", async () => {
  const { route } = setup();
  const badId = await route(
    request("/api/v1/apps", json({ appId: "Not Valid", name: "N" }, "good")),
  );
  assert.equal(badId.status, 400);
  assert.equal((await badId.json()).error.code, "VALIDATION_ERROR");

  const badPermission = await route(
    request(
      "/api/v1/apps",
      json(
        { appId: "acme.notes", name: "N", requestedPermissions: ["root"] },
        "good",
      ),
    ),
  );
  assert.equal(badPermission.status, 400);
  assert.equal((await badPermission.json()).error.code, "UNKNOWN_PERMISSION");
});

test("a duplicate app id is ALREADY_EXISTS", async () => {
  const { route } = setup();
  const body = { appId: "acme.notes", name: "Notes" };
  await route(request("/api/v1/apps", json(body, "good")));
  const again = await route(request("/api/v1/apps", json(body, "good")));
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error.code, "ALREADY_EXISTS");
});

test("the list and the detail are scoped to the caller's developer", async () => {
  const { route } = setup();
  await route(
    request("/api/v1/apps", json({ appId: "acme.notes", name: "Notes" }, "good")),
  );

  const own = await route(request("/api/v1/apps", { headers: auth() }));
  assert.equal((await own.json()).data.items.length, 1);

  const other = await route(request("/api/v1/apps", { headers: auth("u2") }));
  assert.equal((await other.json()).data.items.length, 0);

  const hidden = await route(
    request("/api/v1/apps/acme.notes", { headers: auth("u2") }),
  );
  assert.equal(hidden.status, 404);
});

test("a viewer can read but cannot create or edit", async () => {
  const { route, setCaller } = setup();
  await route(
    request("/api/v1/apps", json({ appId: "acme.notes", name: "Notes" }, "good")),
  );
  setCaller("u3", {
    developerId: "dev-u1",
    displayName: "u3",
    contactEmail: "u3@example.com",
    role: "VIEWER",
  });

  const read = await route(
    request("/api/v1/apps/acme.notes", { headers: auth("u3") }),
  );
  assert.equal(read.status, 200);

  const created = await route(
    request("/api/v1/apps", json({ appId: "acme.other", name: "O" }, "u3")),
  );
  assert.equal(created.status, 403);
  assert.equal((await created.json()).error.code, "FORBIDDEN");

  const edited = await route(
    request("/api/v1/apps/acme.notes", json({ name: "Nope" }, "u3", "PATCH")),
  );
  assert.equal(edited.status, 403);
});

test("a developer role may edit and the patch is validated", async () => {
  const { route, setCaller, audits } = setup();
  await route(
    request("/api/v1/apps", json({ appId: "acme.notes", name: "Notes" }, "good")),
  );
  setCaller("u3", {
    developerId: "dev-u1",
    displayName: "u3",
    contactEmail: "u3@example.com",
    role: "DEVELOPER",
  });

  const edited = await route(
    request(
      "/api/v1/apps/acme.notes",
      json({ name: "Notes 2", category: "productivity" }, "u3", "PATCH"),
    ),
  );
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).data.name, "Notes 2");
  assert.equal(audits.at(-1)?.action, "app.update");

  const empty = await route(
    request("/api/v1/apps/acme.notes", json({}, "good", "PATCH")),
  );
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error.code, "NOTHING_TO_UPDATE");

  const status = await route(
    request(
      "/api/v1/apps/acme.notes",
      json({ status: "PUBLISHED" }, "good", "PATCH"),
    ),
  );
  assert.equal(status.status, 400);
  assert.equal((await status.json()).error.code, "VALIDATION_ERROR");

  const immutable = await route(
    request(
      "/api/v1/apps/acme.notes",
      json({ appId: "acme.other" }, "good", "PATCH"),
    ),
  );
  assert.equal(immutable.status, 400);
});

test("the owner transfers an app and the old owner loses it", async () => {
  const { route, setEmail, audits } = setup();
  await route(
    request("/api/v1/apps", json({ appId: "acme.notes", name: "Notes" }, "good")),
  );
  setEmail("new@example.com", "u2");

  const moved = await route(
    request(
      "/api/v1/apps/acme.notes/transfer",
      json({ email: "new@example.com" }, "good"),
    ),
  );
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).data.developerId, "dev-u2");
  assert.equal(audits.at(-1)?.action, "app.transfer");

  const old = await route(
    request("/api/v1/apps/acme.notes", { headers: auth() }),
  );
  assert.equal(old.status, 404);
  const next = await route(
    request("/api/v1/apps/acme.notes", { headers: auth("u2") }),
  );
  assert.equal(next.status, 200);
});

test("an admin cannot transfer, and a transfer to self is refused", async () => {
  const { route, setCaller, setEmail } = setup();
  await route(
    request("/api/v1/apps", json({ appId: "acme.notes", name: "Notes" }, "good")),
  );
  setCaller("u2", {
    developerId: "dev-u1",
    displayName: "u2",
    contactEmail: "u2@example.com",
    role: "ADMIN",
  });
  const admin = await route(
    request(
      "/api/v1/apps/acme.notes/transfer",
      json({ email: "u1@example.com" }, "u2"),
    ),
  );
  assert.equal(admin.status, 403);

  setEmail("u1@example.com", "u1");
  const self = await route(
    request(
      "/api/v1/apps/acme.notes/transfer",
      json({ email: "u1@example.com" }, "good"),
    ),
  );
  assert.equal(self.status, 400);
  assert.equal((await self.json()).error.code, "CANNOT_TRANSFER_TO_SELF");
});

test("only the owner deletes an app, and it leaves every list", async () => {
  const { route, setCaller, audits } = setup();
  await route(
    request("/api/v1/apps", json({ appId: "acme.notes", name: "Notes" }, "good")),
  );
  await route(
    request("/api/v1/apps", json({ appId: "acme.other", name: "Other" }, "good")),
  );

  // An ADMIN is a writer but not the owner.
  setCaller("u2", {
    developerId: "dev-u1",
    displayName: "u2",
    contactEmail: "u2@example.com",
    role: "ADMIN",
  });
  const forbidden = await route(
    request("/api/v1/apps/acme.notes", { headers: auth("u2"), method: "DELETE" }),
  );
  assert.equal(forbidden.status, 403);

  const removed = await route(
    request("/api/v1/apps/acme.notes", { headers: auth(), method: "DELETE" }),
  );
  assert.equal(removed.status, 200);
  assert.equal(audits.at(-1)?.action, "app.delete");

  const gone = await route(
    request("/api/v1/apps/acme.notes", { headers: auth() }),
  );
  assert.equal(gone.status, 404);

  const list = await route(request("/api/v1/apps", { headers: auth() }));
  const items = (await list.json()).data.items as { appId: string }[];
  assert.deepEqual(
    items.map((item) => item.appId),
    ["acme.other"],
  );

  const again = await route(
    request("/api/v1/apps/acme.notes", { headers: auth(), method: "DELETE" }),
  );
  assert.equal(again.status, 404);
});

test("a revoked app cannot be transferred", async () => {
  const { route, apps, setEmail } = setup();
  await route(
    request("/api/v1/apps", json({ appId: "acme.notes", name: "Notes" }, "good")),
  );
  const app = apps.get("acme.notes");
  assert.ok(app);
  app.status = "REVOKED";
  setEmail("new@example.com", "u2");

  const moved = await route(
    request(
      "/api/v1/apps/acme.notes/transfer",
      json({ email: "new@example.com" }, "good"),
    ),
  );
  assert.equal(moved.status, 409);
  assert.equal((await moved.json()).error.code, "APP_REVOKED");
});

test("the app routes need a session", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/apps", json({ appId: "acme.notes", name: "Notes" })),
  );
  assert.equal(response.status, 401);
});

test("the app status machine only allows the platform transitions", () => {
  assert.equal(canTransitionAppStatus("DRAFT", "PUBLISHED"), true);
  assert.equal(canTransitionAppStatus("DRAFT", "REVOKED"), true);
  assert.equal(canTransitionAppStatus("PUBLISHED", "SUSPENDED"), true);
  assert.equal(canTransitionAppStatus("SUSPENDED", "PUBLISHED"), true);
  assert.equal(canTransitionAppStatus("PUBLISHED", "DRAFT"), false);
  assert.equal(canTransitionAppStatus("DRAFT", "DRAFT"), false);
  assert.equal(canTransitionAppStatus("REVOKED", "PUBLISHED"), false);
  assert.equal(canTransitionAppStatus("REVOKED", "REVOKED"), false);
});
