import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { crashRoutes } from "../apps/server/src/modules/v1/crashes/routes";
import {
  CRASH_GROUP_LIMIT,
  crashFingerprint,
  type CrashCaller,
  type CrashGroup,
  type CrashIngest,
  type CrashReporter,
  type CrashReport,
  type CrashStore,
} from "../apps/server/src/modules/v1/crashes/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import { checkPackageIdentity } from "../apps/server/src/modules/v1/shared/package-identity";
import { clampDays } from "../apps/server/src/modules/v1/shared/query";
import type { V1Auth, V1Deps } from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

const DAY = 86_400_000;
const SHA = "a".repeat(64);

type App = {
  appId: string;
  developerId: string;
  packages: Map<string, string>;
};

type Crash = {
  id: string;
  appId: string;
  version: string;
  platform: string;
  message: string;
  stack: string;
  fingerprint: string;
  userId: string;
  createdAt: Date;
};

function memoryStore() {
  const apps = new Map<string, App>();
  const crashes: Crash[] = [];

  const store: CrashStore = {
    async ingest(caller: CrashReporter, input: CrashIngest) {
      const app = apps.get(input.appId);
      checkPackageIdentity(
        app
          ? {
              id: app.appId,
              package: app.packages.has(input.version)
                ? { sha256: app.packages.get(input.version)! }
                : null,
            }
          : null,
        input.sha256,
      );
      const fingerprint = crashFingerprint(
        input.platform,
        input.message,
        input.stack,
      );
      const row: Crash = {
        id: randomUUID(),
        appId: input.appId,
        version: input.version,
        platform: input.platform,
        message: input.message,
        stack: input.stack,
        fingerprint,
        userId: caller.userId,
        createdAt: new Date(),
      };
      crashes.push(row);
      return { id: row.id, fingerprint };
    },

    async list(caller: CrashCaller, appId, days) {
      const app = apps.get(appId);
      if (!app || app.developerId !== caller.developerId)
        throw new ApiError(404, "APP_NOT_FOUND");
      const window = clampDays(days);
      const since = new Date(Date.now() - window * DAY);
      const rows = crashes.filter(
        (row) => row.appId === appId && row.createdAt >= since,
      );
      const grouped = new Map<string, Crash[]>();
      for (const row of rows) {
        const list = grouped.get(row.fingerprint) ?? [];
        list.push(row);
        grouped.set(row.fingerprint, list);
      }
      const groups: CrashGroup[] = [...grouped]
        .map(([fingerprint, list]) => {
          list.sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
          const latest = list[list.length - 1];
          return {
            fingerprint,
            message: latest.message,
            latestVersion: latest.version,
            platform: latest.platform,
            count: list.length,
            firstSeenAt: list[0].createdAt.toISOString(),
            lastSeenAt: latest.createdAt.toISOString(),
            latestId: latest.id,
          };
        })
        .sort((left, right) => right.lastSeenAt.localeCompare(left.lastSeenAt))
        .slice(0, CRASH_GROUP_LIMIT);
      return {
        appId,
        since: since.toISOString(),
        days: window,
        total: rows.length,
        groups,
      };
    },

    async get(caller: CrashCaller, crashId): Promise<CrashReport> {
      const row = crashes.find((value) => value.id === crashId);
      const app = row ? apps.get(row.appId) : null;
      if (!row || !app || app.developerId !== caller.developerId)
        throw new ApiError(404, "CRASH_NOT_FOUND");
      return {
        id: row.id,
        appId: row.appId,
        version: row.version,
        platform: row.platform,
        message: row.message,
        stack: row.stack,
        fingerprint: row.fingerprint,
        createdAt: row.createdAt.toISOString(),
      };
    },

    async prune(before: Date) {
      const keep = crashes.filter((row) => row.createdAt >= before);
      const removed = crashes.length - keep.length;
      crashes.length = 0;
      crashes.push(...keep);
      return removed;
    },
  };

  return {
    store,
    apps,
    crashes,
    add: (options: Partial<App> = {}) => {
      const value: App = {
        appId: "acme.notes",
        developerId: "dev-1",
        packages: new Map([["1.2.0", SHA]]),
        ...options,
      };
      apps.set(value.appId, value);
      return value;
    },
    seed: (options: Partial<Crash> & Pick<Crash, "message">) => {
      const row: Crash = {
        id: randomUUID(),
        appId: "acme.notes",
        version: "1.2.0",
        platform: "android",
        stack: "at page (app.js:1:2)",
        fingerprint: crashFingerprint(
          options.platform ?? "android",
          options.message,
          options.stack ?? "at page (app.js:1:2)",
        ),
        userId: "u1",
        createdAt: new Date(),
        ...options,
      };
      crashes.push(row);
      return row;
    },
  };
}

const CALLERS: Record<string, CrashCaller> = {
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
  const deps: V1Deps = {
    authenticate: async (token) => {
      const session = SESSIONS[token];
      if (!session) throw new ApiError(401, "UNAUTHORIZED");
      return session;
    },
    rateLimit: async () => {},
    isManager: () => false,
    audit: async () => {},
  };
  const resolve = async (userId: string) => {
    const caller = CALLERS[userId];
    if (!caller) throw new ApiError(403, "FORBIDDEN");
    return caller;
  };
  return {
    ...memory,
    route: createV1Router(crashRoutes(memory.store, resolve), deps),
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

const validCrash = (overrides: Record<string, unknown> = {}) => ({
  appId: "acme.notes",
  version: "1.2.0",
  sha256: SHA,
  platform: "android",
  message: "TypeError: x is undefined",
  stack: "TypeError: x is undefined\n    at render (app.js:12:5)",
  ...overrides,
});

test("the fingerprint ignores line numbers and prefers the first frame", () => {
  const one = crashFingerprint(
    "android",
    "TypeError: x is undefined",
    "TypeError: x is undefined\n    at render (app.js:12:5)",
  );
  const two = crashFingerprint(
    "android",
    "TypeError: x is undefined",
    "TypeError: x is undefined\n    at render (app.js:99:7)",
  );
  assert.equal(one, two);

  assert.notEqual(
    one,
    crashFingerprint("ios", "TypeError: x is undefined", "at render (app.js:12:5)"),
  );
  assert.notEqual(
    one,
    crashFingerprint("android", "RangeError: y", "at render (app.js:12:5)"),
  );
  assert.equal(
    crashFingerprint("android", "boom", "at a (x:1:2)\nat b (y:3:4)"),
    crashFingerprint("android", "boom", "at a (x:9:9)\nat b (y:3:4)"),
  );
});

test("ingestion needs a session and a bounded body", async () => {
  const { route } = setup();

  assert.equal(
    (await route(post("/api/v1/crashes", "missing", validCrash()))).status,
    401,
  );

  const noMessage = await route(
    post("/api/v1/crashes", "owner", validCrash({ message: "" })),
  );
  assert.equal(noMessage.status, 400);

  const bigStack = await route(
    post("/api/v1/crashes", "owner", validCrash({ stack: "x".repeat(16 * 1024 + 1) })),
  );
  assert.equal(bigStack.status, 400);

  const unknownField = await route(
    post("/api/v1/crashes", "owner", validCrash({ fingerprint: "trust-me" })),
  );
  assert.equal(unknownField.status, 400);
});

test("the package identity is checked before a crash is stored", async () => {
  const { route, add, crashes } = setup();
  add();

  const missingApp = await route(
    post("/api/v1/crashes", "owner", validCrash({ appId: "acme.missing" })),
  );
  assert.equal(missingApp.status, 404);
  assert.equal((await missingApp.json()).error.code, "APP_NOT_FOUND");

  const wrongDigest = await route(
    post("/api/v1/crashes", "owner", validCrash({ sha256: "b".repeat(64) })),
  );
  assert.equal(wrongDigest.status, 400);
  assert.equal(
    (await wrongDigest.json()).error.code,
    "PACKAGE_IDENTITY_MISMATCH",
  );
  assert.equal(crashes.length, 0);
});

test("a valid crash is stored with a server fingerprint", async () => {
  const { route, add, crashes } = setup();
  add();

  const response = await route(
    post("/api/v1/crashes", "owner", validCrash()),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(crashes.length, 1);
  assert.equal(body.id, crashes[0].id);
  assert.equal(body.fingerprint, crashes[0].fingerprint);
  assert.equal(crashes[0].userId, "u1");
});

test("the list groups one defect and orders by the newest report", async () => {
  const { route, add, seed } = setup();
  add();
  seed({
    message: "TypeError: x is undefined",
    stack: "at render (app.js:1:2)",
    version: "1.1.0",
    createdAt: new Date(Date.now() - 2 * DAY),
  });
  seed({
    message: "TypeError: x is undefined",
    stack: "at render (app.js:8:9)",
    version: "1.2.0",
    createdAt: new Date(Date.now() - 1 * DAY),
  });
  seed({
    message: "RangeError: y",
    stack: "at other (app.js:3:4)",
    createdAt: new Date(),
  });

  const response = await route(
    get("/api/v1/apps/acme.notes/crashes?days=7", "viewer"),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.total, 3);
  assert.equal(body.days, 7);
  assert.equal(body.groups.length, 2);
  assert.equal(body.groups[0].message, "RangeError: y");
  assert.equal(body.groups[0].count, 1);
  assert.equal(body.groups[1].message, "TypeError: x is undefined");
  assert.equal(body.groups[1].count, 2);
  assert.equal(body.groups[1].latestVersion, "1.2.0");
});

test("the list and the detail are scoped to the developer account", async () => {
  const { route, add, seed } = setup();
  add();
  const crash = seed({ message: "TypeError: x is undefined" });

  assert.equal(
    (await route(get("/api/v1/apps/acme.notes/crashes", "stranger"))).status,
    404,
  );

  const detail = await route(get(`/api/v1/crashes/${crash.id}`, "owner"));
  assert.equal(detail.status, 200);
  const body = (await detail.json()).data;
  assert.equal(body.appId, "acme.notes");
  assert.equal(body.stack, crash.stack);
  assert.equal(body.fingerprint, crash.fingerprint);

  const foreign = await route(get(`/api/v1/crashes/${crash.id}`, "stranger"));
  assert.equal(foreign.status, 404);
  assert.equal((await foreign.json()).error.code, "CRASH_NOT_FOUND");

  const invalid = await route(get("/api/v1/crashes/not-a-uuid", "owner"));
  assert.equal(invalid.status, 400);
});

test("the window and the retention cutoff are bounded", async () => {
  const { route, add, store, seed, crashes } = setup();
  add();

  for (const days of ["0", "91", "abc"]) {
    const response = await route(
      get(`/api/v1/apps/acme.notes/crashes?days=${days}`, "owner"),
    );
    assert.equal(response.status, 400);
  }
  assert.equal(clampDays(1000), 90);

  seed({ message: "old", createdAt: new Date(Date.now() - 200 * DAY) });
  seed({ message: "new", createdAt: new Date(Date.now() - 1 * DAY) });
  assert.equal(await store.prune(new Date(Date.now() - 180 * DAY)), 1);
  assert.equal(crashes.length, 1);
});

test("checkPackageIdentity is the shared identity rule", () => {
  assert.throws(
    () => checkPackageIdentity(null, SHA),
    (error: unknown) =>
      error instanceof ApiError && error.code === "APP_NOT_FOUND",
  );
  assert.equal(
    checkPackageIdentity({ id: "a", package: { sha256: SHA } }, SHA),
    "a",
  );
});
