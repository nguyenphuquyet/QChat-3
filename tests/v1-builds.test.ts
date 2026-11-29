import assert from "node:assert/strict";
import test from "node:test";

import { buildRoutes } from "../apps/server/src/modules/v1/builds/routes";
import {
  canRetryBuild,
  canTransitionBuildStatus,
  MAX_BUILD_ATTEMPTS,
  type BuildCaller,
  type BuildCallerResolver,
  type BuildDetailView,
  type BuildStore,
} from "../apps/server/src/modules/v1/builds/store";
import type { BuildQueue } from "../apps/server/src/modules/v1/builds/queue";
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

type Row = BuildDetailView & { developerId: string };
type Project = {
  developerId: string;
  appId: string;
  sourceRevision: number;
  revoked: boolean;
};

function memoryBuilds() {
  const projects = new Map<string, Project>();
  const rows = new Map<string, Row>();
  const callers = new Map<string, BuildCaller>();
  let sequence = 0;

  const resolve: BuildCallerResolver = async (userId) =>
    callers.get(userId) ?? {
      userId,
      developerId: `dev-${userId}`,
      role: "OWNER",
    };

  const project = (caller: BuildCaller, projectId: string) => {
    const value = projects.get(projectId);
    if (!value || value.developerId !== caller.developerId)
      throw new ApiError(404, "NOT_FOUND");
    return value;
  };

  const owned = (caller: BuildCaller, buildId: string) => {
    const row = rows.get(buildId);
    if (!row || row.developerId !== caller.developerId)
      throw new ApiError(404, "NOT_FOUND");
    return row;
  };

  const store: BuildStore = {
    async list(caller, projectId) {
      const value = project(caller, projectId);
      return [...rows.values()]
        .filter((row) => row.projectId === projectId && row.developerId === value.developerId)
        .map(({ developerId, ...view }) => ({ ...view }));
    },
    async create(caller, projectId, input) {
      if (caller.role === "VIEWER") throw new ApiError(403, "FORBIDDEN");
      const value = project(caller, projectId);
      if (value.revoked) throw new ApiError(409, "APP_REVOKED");
      if (value.sourceRevision === 0) throw new ApiError(409, "SOURCE_REQUIRED");
      if (
        [...rows.values()].some(
          (row) => row.appId === value.appId && row.version === input.version,
        )
      )
        throw new ApiError(409, "VERSION_EXISTS");
      const row: Row = {
        id: pid(++sequence),
        appId: value.appId,
        projectId,
        version: input.version,
        sourceRevision: value.sourceRevision,
        status: "QUEUED",
        attempts: 0,
        cancelRequested: false,
        requestedBy: caller.userId,
        createdAt: NOW,
        startedAt: null,
        finishedAt: null,
        error: null,
        artifact: null,
        diagnostics: [],
        log: "",
        developerId: caller.developerId,
      };
      rows.set(row.id, row);
      const { developerId, ...view } = row;
      return { ...view };
    },
    async get(caller, buildId) {
      const { developerId, ...view } = owned(caller, buildId);
      return { ...view };
    },
    async cancel(caller, buildId) {
      if (caller.role === "VIEWER") throw new ApiError(403, "FORBIDDEN");
      const row = owned(caller, buildId);
      if (row.status === "QUEUED") {
        row.status = "CANCELLED";
        row.finishedAt = NOW;
      } else if (row.status === "RUNNING") {
        row.cancelRequested = true;
      } else {
        throw new ApiError(409, "BUILD_FINISHED");
      }
      const { developerId, ...view } = row;
      return { ...view };
    },
    async retry(caller, buildId) {
      if (caller.role === "VIEWER") throw new ApiError(403, "FORBIDDEN");
      const row = owned(caller, buildId);
      if (!canRetryBuild(row.status, row.attempts)) {
        if (row.attempts >= MAX_BUILD_ATTEMPTS)
          throw new ApiError(409, "BUILD_ATTEMPTS_EXHAUSTED");
        throw new ApiError(409, "BUILD_NOT_RETRYABLE");
      }
      row.status = "QUEUED";
      row.error = null;
      row.diagnostics = [];
      row.finishedAt = null;
      row.cancelRequested = false;
      const { developerId, ...view } = row;
      return { ...view };
    },
    async queueFailed(caller, buildId) {
      const row = rows.get(buildId);
      if (!row || row.developerId !== caller.developerId) return;
      if (row.status !== "QUEUED") return;
      row.status = "FAILED";
      row.error = { code: "QUEUE_UNAVAILABLE", message: "" };
      row.finishedAt = NOW;
    },
  };

  return {
    store,
    resolve,
    rows,
    setProject: (id: string, value: Project) => projects.set(id, value),
    setCaller: (userId: string, caller: BuildCaller) => callers.set(userId, caller),
  };
}

function memoryQueue(failing = false) {
  const items: string[] = [];
  const queue: BuildQueue = {
    async enqueue(id) {
      if (failing) throw new Error("redis is down");
      items.push(id);
    },
    async claim() {
      return items.shift() ?? null;
    },
    async release(id) {
      items.unshift(id);
    },
  };
  return { queue, items };
}

const identity = (userId: string): V1Auth => ({
  userId,
  sessionId: `s-${userId}`,
  role: "USER",
  permissions: [],
});

function setup(options: { queueFails?: boolean } = {}) {
  const memory = memoryBuilds();
  memory.setProject(pid(1), {
    developerId: "dev-u1",
    appId: "acme.notes",
    sourceRevision: 2,
    revoked: false,
  });
  const { queue, items } = memoryQueue(options.queueFails);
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
    queue,
    items,
    audits,
    route: createV1Router(buildRoutes(memory.store, queue, memory.resolve), deps),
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

test("creating a build pins the source revision and enqueues it", async () => {
  const { route, items, audits } = setup();
  const response = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.0" })),
  );
  assert.equal(response.status, 200);
  const build = (await response.json()).data;
  assert.equal(build.status, "QUEUED");
  assert.equal(build.sourceRevision, 2);
  assert.equal(build.version, "1.0.0");
  assert.equal(build.requestedBy, "u1");
  assert.deepEqual(items, [build.id]);
  assert.deepEqual(audits, [
    { actorId: "u1", action: "build.create", targetId: pid(1) },
  ]);
});

test("a build needs source, an unrevoked app and a semver version", async () => {
  const { route, setProject } = setup();
  const path = `/api/v1/projects/${pid(1)}/builds`;

  const bad = await route(request(path, json({ version: "1.0" })));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "VALIDATION_ERROR");

  setProject(pid(1), {
    developerId: "dev-u1",
    appId: "acme.notes",
    sourceRevision: 0,
    revoked: false,
  });
  const noSource = await route(request(path, json({ version: "1.0.0" })));
  assert.equal(noSource.status, 409);
  assert.equal((await noSource.json()).error.code, "SOURCE_REQUIRED");

  setProject(pid(1), {
    developerId: "dev-u1",
    appId: "acme.notes",
    sourceRevision: 1,
    revoked: true,
  });
  const revoked = await route(request(path, json({ version: "1.0.0" })));
  assert.equal(revoked.status, 409);
  assert.equal((await revoked.json()).error.code, "APP_REVOKED");
});

test("a version can only be built once per app", async () => {
  const { route } = setup();
  const path = `/api/v1/projects/${pid(1)}/builds`;
  await route(request(path, json({ version: "1.0.0" })));
  const again = await route(request(path, json({ version: "1.0.0" })));
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error.code, "VERSION_EXISTS");
});

test("builds are scoped to the project's developer account", async () => {
  const { route } = setup();
  const created = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.0" })),
  );
  const id = (await created.json()).data.id;

  const own = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, { headers: auth() }),
  );
  assert.equal((await own.json()).data.items.length, 1);

  const foreign = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, { headers: auth("u2") }),
  );
  assert.equal(foreign.status, 404);

  const hidden = await route(
    request(`/api/v1/builds/${id}`, { headers: auth("u2") }),
  );
  assert.equal(hidden.status, 404);

  const foreignCreate = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.1" }, "u2")),
  );
  assert.equal(foreignCreate.status, 404);
});

test("a viewer cannot create, cancel or retry a build", async () => {
  const { route, setCaller } = setup();
  const created = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.0" })),
  );
  const id = (await created.json()).data.id;
  setCaller("u3", { userId: "u3", developerId: "dev-u1", role: "VIEWER" });

  const read = await route(request(`/api/v1/builds/${id}`, { headers: auth("u3") }));
  assert.equal(read.status, 200);

  const create = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.1" }, "u3")),
  );
  assert.equal(create.status, 403);

  const cancel = await route(
    request(`/api/v1/builds/${id}/cancel`, { method: "POST", headers: auth("u3") }),
  );
  assert.equal(cancel.status, 403);

  const retry = await route(
    request(`/api/v1/builds/${id}/retry`, { method: "POST", headers: auth("u3") }),
  );
  assert.equal(retry.status, 403);
});

test("cancelling a queued build cancels it, a running one only asks", async () => {
  const { route, rows } = setup();
  const created = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.0" })),
  );
  const id = (await created.json()).data.id;

  const cancelled = await route(
    request(`/api/v1/builds/${id}/cancel`, { method: "POST", headers: auth() }),
  );
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).data.status, "CANCELLED");

  const finished = await route(
    request(`/api/v1/builds/${id}/cancel`, { method: "POST", headers: auth() }),
  );
  assert.equal(finished.status, 409);
  assert.equal((await finished.json()).error.code, "BUILD_FINISHED");

  const running = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.1" })),
  );
  const runningId = (await running.json()).data.id;
  const row = rows.get(runningId);
  assert.ok(row);
  row.status = "RUNNING";

  const asked = await route(
    request(`/api/v1/builds/${runningId}/cancel`, { method: "POST", headers: auth() }),
  );
  assert.equal(asked.status, 200);
  const askedBody = (await asked.json()).data;
  assert.equal(askedBody.status, "RUNNING");
  assert.equal(askedBody.cancelRequested, true);
});

test("a failed build can be retried and is enqueued again", async () => {
  const { route, rows, items } = setup();
  const created = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.0" })),
  );
  const id = (await created.json()).data.id;
  const row = rows.get(id);
  assert.ok(row);
  row.status = "FAILED";
  row.attempts = 1;
  row.error = { code: "COMPILER_DIAGNOSTIC", message: "bad wxml" };
  items.length = 0;

  const retried = await route(
    request(`/api/v1/builds/${id}/retry`, { method: "POST", headers: auth() }),
  );
  assert.equal(retried.status, 200);
  const body = (await retried.json()).data;
  assert.equal(body.status, "QUEUED");
  assert.equal(body.error, null);
  assert.deepEqual(items, [id]);

  const queued = await route(
    request(`/api/v1/builds/${id}/retry`, { method: "POST", headers: auth() }),
  );
  assert.equal(queued.status, 409);
  assert.equal((await queued.json()).error.code, "BUILD_NOT_RETRYABLE");

  row.status = "FAILED";
  row.attempts = MAX_BUILD_ATTEMPTS;
  const exhausted = await route(
    request(`/api/v1/builds/${id}/retry`, { method: "POST", headers: auth() }),
  );
  assert.equal(exhausted.status, 409);
  assert.equal((await exhausted.json()).error.code, "BUILD_ATTEMPTS_EXHAUSTED");
});

test("a queue failure is recorded, not reported as queued", async () => {
  const { route, rows } = setup({ queueFails: true });
  const response = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.0" })),
  );
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "QUEUE_UNAVAILABLE");

  const row = [...rows.values()][0];
  assert.ok(row);
  assert.equal(row.status, "FAILED");
  assert.equal(row.error?.code, "QUEUE_UNAVAILABLE");
});

test("a build id must be a uuid", async () => {
  const { route } = setup();
  const response = await route(
    request("/api/v1/builds/not-a-uuid", { headers: auth() }),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
});

test("the build routes need a session", async () => {
  const { route } = setup();
  const response = await route(
    request(`/api/v1/projects/${pid(1)}/builds`, json({ version: "1.0.0" }, "")),
  );
  assert.equal(response.status, 401);
});

test("the build status machine only allows the platform transitions", () => {
  assert.equal(canTransitionBuildStatus("QUEUED", "RUNNING"), true);
  assert.equal(canTransitionBuildStatus("QUEUED", "CANCELLED"), true);
  assert.equal(canTransitionBuildStatus("RUNNING", "SUCCEEDED"), true);
  assert.equal(canTransitionBuildStatus("RUNNING", "FAILED"), true);
  assert.equal(canTransitionBuildStatus("FAILED", "QUEUED"), true);
  assert.equal(canTransitionBuildStatus("CANCELLED", "QUEUED"), true);
  assert.equal(canTransitionBuildStatus("SUCCEEDED", "QUEUED"), false);
  assert.equal(canTransitionBuildStatus("RUNNING", "QUEUED"), false);
  assert.equal(canTransitionBuildStatus("QUEUED", "QUEUED"), false);

  assert.equal(canRetryBuild("FAILED", 0), true);
  assert.equal(canRetryBuild("CANCELLED", 2), true);
  assert.equal(canRetryBuild("FAILED", MAX_BUILD_ATTEMPTS), false);
  assert.equal(canRetryBuild("SUCCEEDED", 0), false);
  assert.equal(canRetryBuild("RUNNING", 0), false);
});
