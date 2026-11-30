import assert from "node:assert/strict";
import test from "node:test";

import { packageRoutes } from "../apps/server/src/modules/v1/packages/routes";
import type {
  PackageCaller,
  PackageCallerResolver,
  PackageLocation,
  PackageRecord,
  PackageStore,
} from "../apps/server/src/modules/v1/packages/store";
import {
  artifactLocation,
  verifyBlobToken,
} from "../apps/server/src/services/miniapp-storage";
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

type Row = PackageRecord & { developerId: string };

function memoryPackages() {
  const rows = new Map<string, Row>();
  const builds = new Map<string, string>(); // buildId -> packageId
  const callers = new Map<string, PackageCaller>();
  const locations: { key: string; origin: string }[] = [];
  let sequence = 0;

  const resolve: PackageCallerResolver = async (userId) =>
    callers.get(userId) ?? {
      userId,
      developerId: `dev-${userId}`,
      role: "OWNER",
    };

  const store: PackageStore = {
    async byBuild(caller, buildId) {
      const packageId = builds.get(buildId);
      if (!packageId) return null;
      const row = rows.get(packageId);
      if (!row || row.developerId !== caller.developerId) return null;
      return { ...row };
    },
    async get(caller, packageId) {
      const row = rows.get(packageId);
      if (!row || row.developerId !== caller.developerId)
        throw new ApiError(404, "NOT_FOUND");
      return { ...row };
    },
  };

  const location = async (
    storageKey: string,
    origin: string,
  ): Promise<PackageLocation> => {
    locations.push({ key: storageKey, origin });
    return {
      url: `https://download.example/${storageKey.split("/").at(-1)}`,
      expiresAt: "2026-11-29T00:02:00.000Z",
    };
  };

  return {
    store,
    resolve,
    location,
    locations,
    rows,
    builds,
    setCaller: (userId: string, caller: PackageCaller) =>
      callers.set(userId, caller),
    add: (options: { developerId?: string; buildId?: string } = {}) => {
      const id = pid(++sequence);
      const row: Row = {
        id,
        appId: "acme.notes",
        buildId: options.buildId ?? pid(100 + sequence),
        version: "1.0.0",
        storageKey: `artifacts/acme.notes/${pid(100 + sequence)}/${"a".repeat(64)}.qxpkg`,
        sha256: "a".repeat(64),
        bytes: 4096,
        keyId: "prod-1",
        manifest: MANIFEST,
        createdAt: NOW,
        developerId: options.developerId ?? "dev-u1",
      };
      rows.set(id, row);
      builds.set(row.buildId, id);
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
  const memory = memoryPackages();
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
      packageRoutes(memory.store, memory.resolve, memory.location),
      deps,
    ),
  };
}

const request = (path: string, token = "good") =>
  new Request(`https://api.qchat.example${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });

test("a build's package is returned with a signed download", async () => {
  const { route, add, locations } = setup();
  const row = add();

  const response = await route(request(`/api/v1/builds/${row.buildId}/package`));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.id, row.id);
  assert.equal(body.appId, "acme.notes");
  assert.equal(body.buildId, row.buildId);
  assert.equal(body.version, "1.0.0");
  assert.equal(body.sha256, row.sha256);
  assert.equal(body.bytes, row.bytes);
  assert.equal(body.keyId, "prod-1");
  assert.deepEqual(body.manifest, MANIFEST);
  assert.equal(body.createdAt, NOW);
  assert.equal(body.storageKey, undefined);
  assert.deepEqual(body.download, {
    url: `https://download.example/${row.sha256}.qxpkg`,
    expiresAt: "2026-11-29T00:02:00.000Z",
  });
  assert.deepEqual(locations, [
    { key: row.storageKey, origin: "https://api.qchat.example" },
  ]);
});

test("a build without a package is PACKAGE_NOT_FOUND", async () => {
  const { route } = setup();
  const response = await route(request(`/api/v1/builds/${pid(999)}/package`));
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "PACKAGE_NOT_FOUND");
});

test("a package can be fetched by id", async () => {
  const { route, add } = setup();
  const row = add();
  const response = await route(request(`/api/v1/packages/${row.id}`));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.id, row.id);
});

test("packages are scoped to the developer account", async () => {
  const { route, add } = setup();
  const row = add();

  const foreignByBuild = await route(
    request(`/api/v1/builds/${row.buildId}/package`, "u2"),
  );
  assert.equal(foreignByBuild.status, 404);
  assert.equal((await foreignByBuild.json()).error.code, "PACKAGE_NOT_FOUND");

  const foreignById = await route(request(`/api/v1/packages/${row.id}`, "u2"));
  assert.equal(foreignById.status, 404);
  assert.equal((await foreignById.json()).error.code, "NOT_FOUND");

  const foreignBuild = await route(
    request(`/api/v1/builds/${row.buildId}/package`, "u2"),
  );
  assert.equal(foreignBuild.status, 404);
});

test("a teammate with any role can read a package", async () => {
  const { route, add, setCaller } = setup();
  const row = add();
  setCaller("u2", { userId: "u2", developerId: "dev-u1", role: "VIEWER" });
  const response = await route(request(`/api/v1/packages/${row.id}`, "u2"));
  assert.equal(response.status, 200);
});

test("package ids must be uuids and a session is required", async () => {
  const { route } = setup();
  const bad = await route(request("/api/v1/packages/not-a-uuid"));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "VALIDATION_ERROR");

  const anonymous = await route(
    new Request(`https://api.qchat.example/api/v1/packages/${pid(1)}`),
  );
  assert.equal(anonymous.status, 401);
});

test("filesystem artifact links are signed at the v1 blob route and expire", async () => {
  const previous = {
    endpoint: process.env.S3_ENDPOINT,
    access: process.env.S3_ACCESS_KEY,
    secret: process.env.S3_SECRET_KEY,
    signing: process.env.MINIAPP_SIGNING_SECRET,
  };
  delete process.env.S3_ENDPOINT;
  delete process.env.S3_ACCESS_KEY;
  delete process.env.S3_SECRET_KEY;
  process.env.MINIAPP_SIGNING_SECRET = "test-secret-with-enough-entropy";
  try {
    const key = `artifacts/acme.notes/${pid(1)}/${"a".repeat(64)}.qxpkg`;
    const location = await artifactLocation(key, "https://chat.example.com", 60);
    const url = new URL(location.url);
    assert.equal(url.pathname, "/api/v1/blob");
    assert.equal(url.searchParams.get("key"), key);
    const exp = url.searchParams.get("exp")!;
    const sig = url.searchParams.get("sig")!;
    assert.equal(verifyBlobToken(key, exp, sig), true);
    assert.equal(
      verifyBlobToken(
        key,
        exp,
        sig.replace(/^./, (c) => (c === "a" ? "b" : "a")),
      ),
      false,
    );
    assert.equal(verifyBlobToken(key, String(Number(exp) - 3600), sig), false);
    assert.equal(verifyBlobToken(`${key}x`, exp, sig), false);
    assert.equal(verifyBlobToken(key, "not-a-number", sig), false);
  } finally {
    for (const [name, value] of Object.entries({
      S3_ENDPOINT: previous.endpoint,
      S3_ACCESS_KEY: previous.access,
      S3_SECRET_KEY: previous.secret,
      MINIAPP_SIGNING_SECRET: previous.signing,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
