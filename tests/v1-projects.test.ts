import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { projectRoutes } from "../apps/server/src/modules/v1/projects/routes";
import {
  PROJECT_SLUG,
  sourceStorageKey,
  type ProjectCaller,
  type ProjectCallerResolver,
  type ProjectStore,
  type ProjectView,
} from "../apps/server/src/modules/v1/projects/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type {
  V1AuditEntry,
  V1Auth,
  V1Deps,
} from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";
import {
  deleteSource,
  putArtifact,
  putSource,
  readSource,
} from "../apps/server/src/services/miniapp-storage";
import { inspectSource, SourceError } from "../apps/server/src/services/miniapp-source";

process.env.WEB_ORIGIN = "https://qchat.example";

const NOW = "2026-11-29T00:00:00.000Z";
const pid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/* ------------------------------------------------------------------ ZIP ---- */

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++)
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[i] = value >>> 0;
  }
  return table;
})();

function crc(bytes: Buffer) {
  let value = 0xffffffff;
  for (const byte of bytes)
    value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

/** Stored (uncompressed) ZIP writer; the reader is what is under test. */
function zip(files: { name: string; data: string | Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data);
    const name = Buffer.from(file.name, "utf8");
    const checksum = crc(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const appJson = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ pages: ["pages/index/index"], ...extra });

const sourceZip = (prefix = "") =>
  zip([
    { name: `${prefix}app.json`, data: appJson() },
    { name: `${prefix}pages/index/index.wxml`, data: "<view>hi</view>" },
    { name: `${prefix}pages/index/index.ts`, data: "Page({})" },
  ]);

/* ------------------------------------------------------------- memory store */

type Row = ProjectView & { developerId: string; bytes: Buffer | null };

function memoryProjects() {
  const apps = new Map<string, string>(); // appId -> developerId
  const callers = new Map<string, ProjectCaller>();
  const rows = new Map<string, Row>();
  const buildCounts = new Map<string, number>();
  let sequence = 0;

  const resolve: ProjectCallerResolver = async (userId) =>
    callers.get(userId) ?? {
      userId,
      developerId: `dev-${userId}`,
      role: "OWNER",
    };

  const owned = (caller: ProjectCaller, projectId: string) => {
    const row = rows.get(projectId);
    if (!row || row.developerId !== caller.developerId)
      throw new ApiError(404, "NOT_FOUND");
    return row;
  };

  const store: ProjectStore = {
    async list(caller, appId) {
      if (apps.get(appId) !== caller.developerId) throw new ApiError(404, "NOT_FOUND");
      return [...rows.values()]
        .filter((row) => row.appId === appId)
        .map(({ developerId, bytes, ...view }) => ({ ...view }));
    },
    async create(caller, appId, input) {
      if (caller.role === "VIEWER") throw new ApiError(403, "FORBIDDEN");
      if (apps.get(appId) !== caller.developerId) throw new ApiError(404, "NOT_FOUND");
      if (
        [...rows.values()].some(
          (row) => row.appId === appId && row.slug === input.slug,
        )
      )
        throw new ApiError(409, "ALREADY_EXISTS");
      const row: Row = {
        id: pid(++sequence),
        appId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        source: null,
        createdBy: caller.userId,
        createdAt: NOW,
        updatedAt: NOW,
        developerId: caller.developerId,
        bytes: null,
      };
      rows.set(row.id, row);
      const { developerId, bytes, ...view } = row;
      return { ...view };
    },
    async get(caller, projectId) {
      const { developerId, bytes, ...view } = owned(caller, projectId);
      return { ...view };
    },
    async update(caller, projectId, patch) {
      if (caller.role === "VIEWER") throw new ApiError(403, "FORBIDDEN");
      const row = owned(caller, projectId);
      Object.assign(row, patch, { updatedAt: NOW });
      const { developerId, bytes, ...view } = row;
      return { ...view };
    },
    async remove(caller, projectId) {
      if (caller.role === "VIEWER") throw new ApiError(403, "FORBIDDEN");
      owned(caller, projectId);
      if ((buildCounts.get(projectId) ?? 0) > 0)
        throw new ApiError(409, "PROJECT_HAS_BUILDS");
      rows.delete(projectId);
    },
    async putSource(caller, projectId, upload) {
      if (caller.role === "VIEWER") throw new ApiError(403, "FORBIDDEN");
      const row = owned(caller, projectId);
      row.source = {
        revision: (row.source?.revision ?? 0) + 1,
        sha256: upload.sha256,
        bytes: upload.bytes.length,
      };
      row.bytes = upload.bytes;
      row.updatedAt = NOW;
      const { developerId, bytes, ...view } = row;
      return { ...view };
    },
    async putBundle(caller, projectId, upload) {
      if (caller.role === "VIEWER") throw new ApiError(403, "FORBIDDEN");
      const row = owned(caller, projectId);
      const id = pid(++sequence);
      return {
        buildId: id,
        packageId: id,
        versionId: id,
        appId: row.appId,
        version: upload.version,
        sha256: upload.sha256,
        bytes: upload.bytes.length,
        format: "qchat-miniapp-bundle",
        baseLibVersion: upload.baseLibVersion,
      };
    },
  };

  return {
    store,
    resolve,
    rows,
    setApp: (appId: string, developerId: string) => apps.set(appId, developerId),
    setCaller: (userId: string, caller: ProjectCaller) => callers.set(userId, caller),
    setBuilds: (projectId: string, count: number) =>
      buildCounts.set(projectId, count),
  };
}

const identity = (userId: string): V1Auth => ({
  userId,
  sessionId: `s-${userId}`,
  role: "USER",
  permissions: [],
});

function setup() {
  const memory = memoryProjects();
  memory.setApp("acme.notes", "dev-u1");
  memory.setApp("other.app", "dev-u2");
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
    route: createV1Router(projectRoutes(memory.store, memory.resolve), deps),
  };
}

const request = (path: string, init: RequestInit = {}) =>
  new Request(`https://api.qchat.example${path}`, init);

const json = (body: unknown, token = "good", method = "POST") => ({
  method,
  headers: {
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(body),
});

const auth = (token = "good") => ({ authorization: `Bearer ${token}` });

const upload = (bytes: Buffer, token = "good", type = "application/zip") => ({
  method: "PUT",
  headers: { "content-type": type, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: new Uint8Array(bytes),
});

/* ------------------------------------------------------------------- tests */

test("creating a project returns it under the app and is audited", async () => {
  const { route, audits } = setup();
  const response = await route(
    request(
      "/api/v1/apps/acme.notes/projects",
      json({ name: "Notes", slug: "notes", description: "The notes app" }),
    ),
  );
  assert.equal(response.status, 200);
  const data = (await response.json()).data;
  assert.equal(data.appId, "acme.notes");
  assert.equal(data.slug, "notes");
  assert.equal(data.description, "The notes app");
  assert.equal(data.source, null);
  assert.equal(data.createdBy, "u1");
  assert.deepEqual(audits, [
    { actorId: "u1", action: "project.create", targetId: "acme.notes" },
  ]);
});

test("a project slug must be a lowercase slug", async () => {
  const { route } = setup();
  const response = await route(
    request(
      "/api/v1/apps/acme.notes/projects",
      json({ name: "Notes", slug: "Notes App" }),
    ),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
  assert.equal(PROJECT_SLUG.test("notes-2"), true);
  assert.equal(PROJECT_SLUG.test("2notes"), false);
});

test("a duplicate slug in the same app is ALREADY_EXISTS", async () => {
  const { route } = setup();
  const body = { name: "Notes", slug: "notes" };
  await route(request("/api/v1/apps/acme.notes/projects", json(body)));
  const again = await route(request("/api/v1/apps/acme.notes/projects", json(body)));
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error.code, "ALREADY_EXISTS");
});

test("projects are scoped to the app's developer account", async () => {
  const { route } = setup();
  await route(
    request("/api/v1/apps/acme.notes/projects", json({ name: "Notes", slug: "notes" })),
  );

  const own = await route(
    request("/api/v1/apps/acme.notes/projects", { headers: auth() }),
  );
  assert.equal((await own.json()).data.items.length, 1);

  const foreign = await route(
    request("/api/v1/apps/acme.notes/projects", { headers: auth("u2") }),
  );
  assert.equal(foreign.status, 404);

  const created = await route(
    request("/api/v1/apps/acme.notes/projects", json({ name: "N", slug: "n" }, "u2")),
  );
  assert.equal(created.status, 404);
});

test("a viewer can read a project but cannot write", async () => {
  const { route, setCaller } = setup();
  const created = await route(
    request("/api/v1/apps/acme.notes/projects", json({ name: "Notes", slug: "notes" })),
  );
  const id = (await created.json()).data.id;
  setCaller("u3", { userId: "u3", developerId: "dev-u1", role: "VIEWER" });

  const read = await route(request(`/api/v1/projects/${id}`, { headers: auth("u3") }));
  assert.equal(read.status, 200);

  const edited = await route(
    request(`/api/v1/projects/${id}`, json({ name: "Nope" }, "u3", "PATCH")),
  );
  assert.equal(edited.status, 403);
  assert.equal((await edited.json()).error.code, "FORBIDDEN");

  const removed = await route(
    request(`/api/v1/projects/${id}`, { method: "DELETE", headers: auth("u3") }),
  );
  assert.equal(removed.status, 403);

  const uploaded = await route(
    request(`/api/v1/projects/${id}/source`, upload(sourceZip(), "u3")),
  );
  assert.equal(uploaded.status, 403);
});

test("a developer role may edit, and an empty patch is refused", async () => {
  const { route, setCaller } = setup();
  const created = await route(
    request("/api/v1/apps/acme.notes/projects", json({ name: "Notes", slug: "notes" })),
  );
  const id = (await created.json()).data.id;
  setCaller("u3", { userId: "u3", developerId: "dev-u1", role: "DEVELOPER" });

  const edited = await route(
    request(`/api/v1/projects/${id}`, json({ name: "Notes 2" }, "u3", "PATCH")),
  );
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).data.name, "Notes 2");

  const empty = await route(
    request(`/api/v1/projects/${id}`, json({}, "good", "PATCH")),
  );
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error.code, "NOTHING_TO_UPDATE");

  const slug = await route(
    request(`/api/v1/projects/${id}`, json({ slug: "other" }, "good", "PATCH")),
  );
  assert.equal(slug.status, 400);
  assert.equal((await slug.json()).error.code, "VALIDATION_ERROR");
});

test("a project id must be a uuid, and another account's id is a 404", async () => {
  const { route } = setup();
  const created = await route(
    request("/api/v1/apps/acme.notes/projects", json({ name: "Notes", slug: "notes" })),
  );
  const id = (await created.json()).data.id;

  const bad = await route(request("/api/v1/projects/not-a-uuid", { headers: auth() }));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "VALIDATION_ERROR");

  const foreign = await route(request(`/api/v1/projects/${id}`, { headers: auth("u2") }));
  assert.equal(foreign.status, 404);
});

test("deleting a project removes it and is audited", async () => {
  const { route, audits } = setup();
  const created = await route(
    request("/api/v1/apps/acme.notes/projects", json({ name: "Notes", slug: "notes" })),
  );
  const id = (await created.json()).data.id;

  const removed = await route(
    request(`/api/v1/projects/${id}`, { method: "DELETE", headers: auth() }),
  );
  assert.equal(removed.status, 200);
  assert.deepEqual((await removed.json()).data, { deleted: true });
  assert.equal(audits.at(-1)?.action, "project.delete");

  const gone = await route(request(`/api/v1/projects/${id}`, { headers: auth() }));
  assert.equal(gone.status, 404);
});

test("a project with builds cannot be deleted", async () => {
  const { route, setBuilds } = setup();
  const created = await route(
    request("/api/v1/apps/acme.notes/projects", json({ name: "Notes", slug: "notes" })),
  );
  const id = (await created.json()).data.id;
  setBuilds(id, 1);

  const removed = await route(
    request(`/api/v1/projects/${id}`, { method: "DELETE", headers: auth() }),
  );
  assert.equal(removed.status, 409);
  assert.equal((await removed.json()).error.code, "PROJECT_HAS_BUILDS");

  const kept = await route(request(`/api/v1/projects/${id}`, { headers: auth() }));
  assert.equal(kept.status, 200);
});

test("a source upload stores the archive and bumps the revision", async () => {
  const { route, audits } = setup();
  const created = await route(
    request("/api/v1/apps/acme.notes/projects", json({ name: "Notes", slug: "notes" })),
  );
  const id = (await created.json()).data.id;
  const bytes = sourceZip();

  const first = await route(request(`/api/v1/projects/${id}/source`, upload(bytes)));
  assert.equal(first.status, 200);
  const one = (await first.json()).data;
  assert.deepEqual(one.source, {
    revision: 1,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
  });
  assert.equal(audits.at(-1)?.action, "project.source");

  const second = await route(request(`/api/v1/projects/${id}/source`, upload(bytes)));
  assert.equal(second.status, 200);
  assert.equal((await second.json()).data.source.revision, 2);
});

test("an upload must be a zip with a valid app.json", async () => {
  const { route } = setup();
  const created = await route(
    request("/api/v1/apps/acme.notes/projects", json({ name: "Notes", slug: "notes" })),
  );
  const id = (await created.json()).data.id;
  const path = `/api/v1/projects/${id}/source`;

  const wrongType = await route(request(path, upload(sourceZip(), "good", "text/plain")));
  assert.equal(wrongType.status, 415);
  assert.equal((await wrongType.json()).error.code, "UNSUPPORTED_MEDIA_TYPE");

  const empty = await route(request(path, upload(Buffer.alloc(0))));
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error.code, "BODY_REQUIRED");

  const notZip = await route(request(path, upload(Buffer.from("hello"))));
  assert.equal(notZip.status, 400);
  assert.equal((await notZip.json()).error.code, "SOURCE_ZIP_INVALID");

  const missing = await route(
    request(
      path,
      upload(zip([{ name: "pages/index/index.wxml", data: "<view/>" }])),
    ),
  );
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error.code, "SOURCE_MANIFEST_MISSING");

  const executable = await route(
    request(
      path,
      upload(
        zip([
          { name: "app.json", data: appJson() },
          { name: "run.exe", data: "MZ" },
        ]),
      ),
    ),
  );
  assert.equal(executable.status, 400);
  assert.equal((await executable.json()).error.code, "SOURCE_ZIP_FILE_TYPE");

  const badPages = await route(
    request(
      path,
      upload(
        zip([
          { name: "app.json", data: JSON.stringify({ pages: ["../escape"] }) },
        ]),
      ),
    ),
  );
  assert.equal(badPages.status, 400);
  assert.equal((await badPages.json()).error.code, "SOURCE_MANIFEST_INVALID");
});

test("the project routes need a session", async () => {
  const { route } = setup();
  const response = await route(
    request(
      "/api/v1/apps/acme.notes/projects",
      json({ name: "Notes", slug: "notes" }, ""),
    ),
  );
  assert.equal(response.status, 401);
});

/* ------------------------------------------------------- source inspection */

test("inspectSource accepts a flat archive and one top-level folder", () => {
  const flat = inspectSource(sourceZip());
  assert.equal(flat.root, "");
  assert.equal(flat.pages, 1);
  assert.equal(flat.subPackages, 0);
  assert.equal(flat.files, 3);

  const nested = inspectSource(sourceZip("myproject/"));
  assert.equal(nested.root, "myproject/");
});

test("inspectSource checks pages, subpackages and the archive root", () => {
  const subPackage = inspectSource(
    zip([
      {
        name: "app.json",
        data: appJson({
          subPackages: [{ root: "packageA", pages: ["pages/cat"] }],
        }),
      },
    ]),
  );
  assert.equal(subPackage.subPackages, 1);

  const badRoot = zip([
    { name: "myproject/app.json", data: appJson() },
    { name: "other/page.wxml", data: "<view/>" },
  ]);
  assert.throws(
    () => inspectSource(badRoot),
    (error) => error instanceof SourceError && error.code === "SOURCE_ROOT_MISMATCH",
  );

  const nestedRoot = zip([
    { name: "a/b/app.json", data: appJson() },
    { name: "a/b/page.wxml", data: "<view/>" },
  ]);
  assert.throws(
    () => inspectSource(nestedRoot),
    (error) => error instanceof SourceError && error.code === "SOURCE_ROOT_MISMATCH",
  );

  const ambiguous = zip([
    { name: "app.json", data: appJson() },
    { name: "other/app.json", data: appJson() },
  ]);
  assert.throws(
    () => inspectSource(ambiguous),
    (error) => error instanceof SourceError && error.code === "SOURCE_MANIFEST_AMBIGUOUS",
  );

  const badSubPackage = zip([
    {
      name: "app.json",
      data: appJson({ subPackages: [{ root: "node_modules", pages: ["x"] }] }),
    },
  ]);
  assert.throws(
    () => inspectSource(badSubPackage),
    (error) => error instanceof SourceError && error.code === "SOURCE_MANIFEST_INVALID",
  );

  const duplicatePage = zip([
    { name: "app.json", data: JSON.stringify({ pages: ["pages/a", "pages/a"] }) },
  ]);
  assert.throws(
    () => inspectSource(duplicatePage),
    (error) => error instanceof SourceError && error.code === "SOURCE_MANIFEST_INVALID",
  );
});

/* -------------------------------------------------------------- storage ---- */

test("source objects are private, immutable and separate from artifacts", async () => {
  const previous = process.env.MINIAPP_STORAGE_DIR;
  const directory = await mkdtemp(join(tmpdir(), "qchat-source-test-"));
  process.env.MINIAPP_STORAGE_DIR = directory;
  try {
    const key = sourceStorageKey("acme.notes", pid(7), 2, "abcdef12");
    const bytes = sourceZip();
    await putSource(key, bytes);
    assert.deepEqual(await readSource(key), bytes);

    await assert.rejects(
      () => putSource("miniapps/mp_abcdefgh1234/x.japp", bytes),
      /INVALID_STORAGE_KEY/,
    );
    await assert.rejects(
      () => putArtifact(key, bytes),
      /INVALID_STORAGE_KEY/,
    );
    await assert.rejects(
      () => readSource("sources/acme.notes/../../etc/passwd"),
      /INVALID_STORAGE_KEY/,
    );

    await deleteSource(key);
    await assert.rejects(() => readSource(key), /ENOENT/);
  } finally {
    if (previous === undefined) delete process.env.MINIAPP_STORAGE_DIR;
    else process.env.MINIAPP_STORAGE_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
