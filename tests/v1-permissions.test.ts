import assert from "node:assert/strict";
import test from "node:test";

import { permissionRoutes } from "../apps/server/src/modules/v1/permissions/routes";
import {
  appPermissionsView,
  permissionCatalog,
  releasedPermissions,
  requirePermissionWriter,
  samePermissions,
  type AppPermissionsView,
  type PermissionCaller,
  type PermissionStore,
} from "../apps/server/src/modules/v1/permissions/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type { V1Auth, V1Deps } from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

type App = {
  appId: string;
  developerId: string;
  status: "DRAFT" | "PUBLISHED" | "REVOKED";
  declared: string[];
  /** The stable release's signed manifest, or null before the first release. */
  manifest: unknown | null;
};

function memoryStore() {
  const apps = new Map<string, App>();

  const scoped = (caller: PermissionCaller, appId: string) => {
    const app = apps.get(appId);
    if (!app || app.developerId !== caller.developerId)
      throw new ApiError(404, "APP_NOT_FOUND");
    return app;
  };

  const view = (app: App, declared: readonly string[]): AppPermissionsView =>
    appPermissionsView({
      appId: app.appId,
      declared,
      released:
        app.manifest === null ? null : releasedPermissions(app.manifest),
    });

  const store: PermissionStore = {
    catalog: permissionCatalog,

    async get(caller, appId) {
      const app = scoped(caller, appId);
      return view(app, app.declared);
    },

    async replace(caller, appId, permissions) {
      requirePermissionWriter(caller);
      const app = scoped(caller, appId);
      if (app.status === "REVOKED") throw new ApiError(409, "APP_REVOKED");
      if (samePermissions(app.declared, permissions))
        throw new ApiError(400, "NOTHING_TO_UPDATE");
      app.declared = [...permissions];
      return view(app, app.declared);
    },
  };

  return {
    store,
    apps,
    add: (options: Partial<App> = {}) => {
      const app: App = {
        appId: "acme.notes",
        developerId: "dev-1",
        status: "PUBLISHED",
        declared: ["network", "storage"],
        manifest: { permissions: ["network", "storage"] },
        ...options,
      };
      apps.set(app.appId, app);
      return app;
    },
  };
}

const CALLERS: Record<string, PermissionCaller> = {
  u1: { userId: "u1", developerId: "dev-1", role: "OWNER" },
  u2: { userId: "u2", developerId: "dev-1", role: "VIEWER" },
  u3: { userId: "u3", developerId: "dev-2", role: "OWNER" },
};

const SESSIONS: Record<string, V1Auth> = {
  owner: { userId: "u1", sessionId: "s1", role: "USER", permissions: [] },
  viewer: { userId: "u2", sessionId: "s2", role: "USER", permissions: [] },
  stranger: { userId: "u3", sessionId: "s3", role: "USER", permissions: [] },
};

function setup() {
  const memory = memoryStore();
  const audits: { actorId: string; action: string; targetId: string }[] = [];
  const deps: V1Deps = {
    authenticate: async (token) => {
      const session = SESSIONS[token];
      if (!session) throw new ApiError(401, "UNAUTHORIZED");
      return session;
    },
    rateLimit: async () => {},
    isManager: () => false,
    audit: async (entry) => {
      audits.push(entry);
    },
  };
  const resolve = async (userId: string) => {
    const caller = CALLERS[userId];
    if (!caller) throw new ApiError(403, "FORBIDDEN");
    return caller;
  };
  return {
    ...memory,
    audits,
    route: createV1Router(permissionRoutes(memory.store, resolve), deps),
  };
}

const get = (path: string, token?: string) =>
  new Request(`https://api.qchat.example${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

const post = (path: string, token: string, body: unknown) =>
  new Request(`https://api.qchat.example${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

test("the catalog is the contracts catalog and is public", async () => {
  const { route } = setup();

  const response = await route(get("/api/v1/permissions/catalog"));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.version, 1);
  assert.equal(body.permissions.length, 11);
  assert.deepEqual(
    body.permissions.find((entry: { id: string }) => entry.id === "camera"),
    {
      id: "camera",
      implicit: false,
      prompted: true,
      systemPermission: "android.permission.CAMERA",
    },
  );
  assert.deepEqual(
    body.permissions.find((entry: { id: string }) => entry.id === "network"),
    {
      id: "network",
      implicit: true,
      prompted: false,
      systemPermission: null,
    },
  );
  assert.deepEqual(body.implicit, ["network", "storage"]);
  assert.deepEqual(body.prompted, [
    "camera",
    "photoLibrary",
    "microphone",
    "location",
    "clipboardRead",
    "clipboardWrite",
    "scanCode",
    "fileRead",
    "fileWrite",
  ]);
  assert.deepEqual(body.states, [
    "granted",
    "denied",
    "prompt",
    "revoked",
    "unsupported",
  ]);
});

test("an app's view reports declared, released and the pending change", async () => {
  const { route, add } = setup();
  add({
    declared: ["camera", "network", "storage"],
    manifest: { permissions: ["network", "storage"] },
  });

  const response = await route(
    get("/api/v1/apps/acme.notes/permissions", "owner"),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.appId, "acme.notes");
  assert.deepEqual(body.declared, ["camera", "network", "storage"]);
  assert.deepEqual(body.released, ["network", "storage"]);
  assert.deepEqual(body.pending, { added: ["camera"], removed: [] });
  assert.equal(body.affects, "next-build");
  assert.equal(body.catalogVersion, 1);
});

test("a removal shows up as pending until the next build", async () => {
  const { route, add } = setup();
  add({
    declared: ["network"],
    manifest: { permissions: ["network", "camera"] },
  });

  const response = await route(
    get("/api/v1/apps/acme.notes/permissions", "owner"),
  );
  const body = (await response.json()).data;
  assert.deepEqual(body.pending, { added: [], removed: ["camera"] });
});

test("before the first release there is nothing to compare", async () => {
  const { route, add } = setup();
  add({ manifest: null });

  const response = await route(
    get("/api/v1/apps/acme.notes/permissions", "owner"),
  );
  const body = (await response.json()).data;
  assert.equal(body.released, null);
  assert.deepEqual(body.pending, { added: [], removed: [] });
});

test("a writer replaces the declaration and the change is audited", async () => {
  const { route, add, apps, audits } = setup();
  add();

  const response = await route(
    post("/api/v1/apps/acme.notes/permissions", "owner", {
      permissions: ["camera", "camera", "location"],
    }),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.deepEqual(body.declared, ["camera", "location"]);
  assert.deepEqual(body.pending, {
    added: ["camera", "location"],
    removed: ["network", "storage"],
  });
  assert.deepEqual(apps.get("acme.notes")!.declared, ["camera", "location"]);
  assert.deepEqual(audits, [
    { actorId: "u1", action: "app.permissions.update", targetId: "acme.notes" },
  ]);
});

test("an unknown permission is rejected without a write", async () => {
  const { route, add, apps, audits } = setup();
  add();

  const response = await route(
    post("/api/v1/apps/acme.notes/permissions", "owner", {
      permissions: ["camera", "telepathy"],
    }),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "UNKNOWN_PERMISSION");
  assert.deepEqual(apps.get("acme.notes")!.declared, ["network", "storage"]);
  assert.deepEqual(audits, []);
});

test("an unchanged declaration is NOTHING_TO_UPDATE in any order", async () => {
  const { route, add, audits } = setup();
  add();

  const response = await route(
    post("/api/v1/apps/acme.notes/permissions", "owner", {
      permissions: ["storage", "network"],
    }),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "NOTHING_TO_UPDATE");
  assert.deepEqual(audits, []);
});

test("a viewer may read but not write", async () => {
  const { route, add, apps } = setup();
  add();

  const read = await route(
    get("/api/v1/apps/acme.notes/permissions", "viewer"),
  );
  assert.equal(read.status, 200);

  const write = await route(
    post("/api/v1/apps/acme.notes/permissions", "viewer", {
      permissions: ["camera"],
    }),
  );
  assert.equal(write.status, 403);
  assert.equal((await write.json()).error.code, "FORBIDDEN");
  assert.deepEqual(apps.get("acme.notes")!.declared, ["network", "storage"]);
});

test("another account's app and an unknown app are both APP_NOT_FOUND", async () => {
  const { route, add } = setup();
  add();

  for (const path of [
    "/api/v1/apps/acme.notes/permissions",
    "/api/v1/apps/acme.missing/permissions",
  ]) {
    const response = await route(get(path, "stranger"));
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, "APP_NOT_FOUND");
  }
});

test("a revoked app's declaration is read-only", async () => {
  const { route, add, apps } = setup();
  add({ status: "REVOKED" });

  const response = await route(
    post("/api/v1/apps/acme.notes/permissions", "owner", {
      permissions: ["camera"],
    }),
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "APP_REVOKED");
  assert.deepEqual(apps.get("acme.notes")!.declared, ["network", "storage"]);
});

test("a corrupt released manifest fails loudly", async () => {
  const { route, add } = setup();
  add({ manifest: { permissions: "not-an-array" } });

  const response = await route(
    get("/api/v1/apps/acme.notes/permissions", "owner"),
  );
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error.code, "PACKAGE_MANIFEST_INVALID");
});

test("app routes need a session and the app id is validated", async () => {
  const { route } = setup();

  const anonymous = await route(get("/api/v1/apps/acme.notes/permissions"));
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).error.code, "UNAUTHORIZED");

  const invalid = await route(
    get("/api/v1/apps/Not%20An%20App/permissions", "owner"),
  );
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, "VALIDATION_ERROR");
});
