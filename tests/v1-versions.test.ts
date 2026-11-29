import assert from "node:assert/strict";
import test from "node:test";

import { versionRoutes } from "../apps/server/src/modules/v1/versions/routes";
import type {
  VersionCaller,
  VersionCallerResolver,
  VersionDetailView,
  VersionPatch,
  VersionStatus,
  VersionStore,
  VersionView,
} from "../apps/server/src/modules/v1/versions/store";
import { requireVersionWriter } from "../apps/server/src/modules/v1/versions/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type {
  V1AuditEntry,
  V1Auth,
  V1Deps,
} from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

const NOW = "2026-11-29T00:00:00.000Z";
const pid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const MANIFEST = {
  format: "qxpkg",
  formatVersion: 1,
  appId: "acme.notes",
  version: "1.0.0",
  files: [],
};

type Row = VersionDetailView & { developerId: string };

function memoryVersions() {
  const rows = new Map<string, Row>();
  const apps = new Map<string, string>([["acme.notes", "dev-u1"]]);
  const inRelease = new Set<string>();
  const callers = new Map<string, VersionCaller>();
  let sequence = 0;

  const resolve: VersionCallerResolver = async (userId) =>
    callers.get(userId) ?? {
      userId,
      developerId: `dev-${userId}`,
      role: "OWNER",
    };

  const view = (row: Row): VersionView => {
    const { manifest: _manifest, developerId: _developerId, ...rest } = row;
    return rest;
  };

  const store: VersionStore = {
    async list(caller, appId) {
      if (apps.get(appId) !== caller.developerId)
        throw new ApiError(404, "NOT_FOUND");
      return [...rows.values()]
        .filter(
          (row) =>
            row.developerId === caller.developerId && row.appId === appId,
        )
        .map(view);
    },
    async get(caller, versionId) {
      const row = rows.get(versionId);
      if (!row || row.developerId !== caller.developerId)
        throw new ApiError(404, "VERSION_NOT_FOUND");
      return { ...row };
    },
    async update(caller, versionId, patch: VersionPatch) {
      requireVersionWriter(caller);
      const row = rows.get(versionId);
      if (!row || row.developerId !== caller.developerId)
        throw new ApiError(404, "VERSION_NOT_FOUND");

      if (patch.status === "REVOKED" && row.status !== "REVOKED") {
        if (inRelease.has(row.id)) throw new ApiError(409, "VERSION_IN_RELEASE");
        row.status = "REVOKED";
        row.revokedAt = NOW;
        row.revokeReason = patch.reason ?? "";
      }
      if (patch.releaseNotes !== undefined) row.releaseNotes = patch.releaseNotes;
      return { ...row };
    },
  };

  return {
    store,
    resolve,
    inRelease,
    rows,
    setCaller: (userId: string, caller: VersionCaller) =>
      callers.set(userId, caller),
    add: (options: {
      developerId?: string;
      version?: string;
      status?: VersionStatus;
      channels?: string[];
      releaseNotes?: string;
    } = {}) => {
      const id = pid(++sequence);
      const row: Row = {
        id,
        appId: "acme.notes",
        packageId: pid(100 + sequence),
        version: options.version ?? "1.0.0",
        status: options.status ?? "PUBLISHED",
        releaseNotes: options.releaseNotes ?? "",
        sha256: "a".repeat(64),
        bytes: 4096,
        keyId: "prod-1",
        channels: options.channels ?? [],
        publishedAt: NOW,
        createdAt: NOW,
        revokedAt: options.status === "REVOKED" ? NOW : null,
        revokeReason: "",
        manifest: MANIFEST,
        developerId: options.developerId ?? "dev-u1",
      };
      rows.set(id, row);
      return row;
    },
  };
}

const identity = (userId: string): V1Auth => ({
  userId,
  sessionId: `s-${userId}`,
  role: "USER",
  permissions: [],
});

function setup() {
  const memory = memoryVersions();
  const audits: V1AuditEntry[] = [];
  const sessions: Record<string, V1Auth> = {
    good: identity("u1"),
    u2: identity("u2"),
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
    route: createV1Router(
      versionRoutes(memory.store, memory.resolve),
      deps,
    ),
  };
}

const get = (path: string, token = "good") =>
  new Request(`https://api.qchat.example${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });

const patch = (path: string, body: unknown, token = "good") =>
  new Request(`https://api.qchat.example${path}`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

test("versions are listed with their package identity", async () => {
  const { route, add } = setup();
  const one = add({ version: "1.0.0", channels: ["stable"] });
  const two = add({ version: "1.1.0" });

  const response = await route(get("/api/v1/apps/acme.notes/versions"));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.items.length, 2);
  const first = body.items.find((item: { id: string }) => item.id === one.id);
  assert.equal(first.version, "1.0.0");
  assert.equal(first.packageId, one.packageId);
  assert.equal(first.sha256, one.sha256);
  assert.equal(first.keyId, "prod-1");
  assert.deepEqual(first.channels, ["stable"]);
  assert.equal(first.manifest, undefined);
  assert.equal(
    body.items.some((item: { id: string }) => item.id === two.id),
    true,
  );
});

test("a version detail includes the signed manifest", async () => {
  const { route, add } = setup();
  const row = add();
  const response = await route(get(`/api/v1/versions/${row.id}`));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;
  assert.equal(body.id, row.id);
  assert.deepEqual(body.manifest, MANIFEST);
});

test("versions are scoped to the developer account", async () => {
  const { route, add } = setup();
  const row = add();

  const foreign = await route(get(`/api/v1/versions/${row.id}`, "u2"));
  assert.equal(foreign.status, 404);
  assert.equal((await foreign.json()).error.code, "VERSION_NOT_FOUND");

  const list = await route(get("/api/v1/apps/acme.notes/versions", "u2"));
  assert.equal(list.status, 404);
  assert.equal((await list.json()).error.code, "NOT_FOUND");
});

test("a writer edits release notes and the change is audited", async () => {
  const { route, add, audits } = setup();
  const row = add();

  const response = await route(
    patch(`/api/v1/versions/${row.id}`, { releaseNotes: "First public build" }),
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.releaseNotes, "First public build");
  assert.deepEqual(audits, [
    { actorId: "u1", action: "version.update", targetId: row.id },
  ]);
});

test("a viewer may read but not edit a version", async () => {
  const { route, add, setCaller, audits } = setup();
  const row = add();
  setCaller("u2", { userId: "u2", developerId: "dev-u1", role: "VIEWER" });

  const read = await route(get(`/api/v1/versions/${row.id}`, "u2"));
  assert.equal(read.status, 200);

  const write = await route(
    patch(`/api/v1/versions/${row.id}`, { releaseNotes: "x" }, "u2"),
  );
  assert.equal(write.status, 403);
  assert.equal((await write.json()).error.code, "FORBIDDEN");
  assert.equal(audits.length, 0);
});

test("a revocation needs a reason and is one-way", async () => {
  const { route, add } = setup();
  const row = add();

  const missing = await route(
    patch(`/api/v1/versions/${row.id}`, { status: "REVOKED" }),
  );
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error.code, "VALIDATION_ERROR");

  const revoked = await route(
    patch(`/api/v1/versions/${row.id}`, {
      status: "REVOKED",
      reason: "signing key compromised",
    }),
  );
  assert.equal(revoked.status, 200);
  const body = (await revoked.json()).data;
  assert.equal(body.status, "REVOKED");
  assert.equal(body.revokedAt, NOW);
  assert.equal(body.revokeReason, "signing key compromised");

  const again = await route(
    patch(`/api/v1/versions/${row.id}`, {
      status: "REVOKED",
      reason: "second attempt",
    }),
  );
  assert.equal(again.status, 200);
  assert.equal((await again.json()).data.revokeReason, "signing key compromised");
});

test("a version in a release cannot be revoked", async () => {
  const { route, add, inRelease } = setup();
  const row = add({ channels: ["stable"] });
  inRelease.add(row.id);

  const response = await route(
    patch(`/api/v1/versions/${row.id}`, {
      status: "REVOKED",
      reason: "bad build",
    }),
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "VERSION_IN_RELEASE");
});

test("PATCH rejects unknown fields and a status other than REVOKED", async () => {
  const { route, add } = setup();
  const row = add();

  const unknown = await route(
    patch(`/api/v1/versions/${row.id}`, { packageId: pid(9) }),
  );
  assert.equal(unknown.status, 400);

  const published = await route(
    patch(`/api/v1/versions/${row.id}`, { status: "PUBLISHED" }),
  );
  assert.equal(published.status, 400);

  const reasonOnly = await route(
    patch(`/api/v1/versions/${row.id}`, { reason: "why not" }),
  );
  assert.equal(reasonOnly.status, 400);

  const empty = await route(patch(`/api/v1/versions/${row.id}`, {}));
  assert.equal(empty.status, 400);
});

test("a version id must be a uuid and a session is required", async () => {
  const { route } = setup();
  const bad = await route(get("/api/v1/versions/not-a-uuid"));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "VALIDATION_ERROR");

  const anonymous = await route(
    new Request(`https://api.qchat.example/api/v1/versions/${pid(1)}`),
  );
  assert.equal(anonymous.status, 401);
});
