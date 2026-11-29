import assert from "node:assert/strict";
import test from "node:test";

import { analyticsRoutes } from "../apps/server/src/modules/v1/analytics/routes";
import type {
  AnalyticsCaller,
  AnalyticsIngest,
  AnalyticsStore,
  AnalyticsSummary,
  TelemetryCaller,
} from "../apps/server/src/modules/v1/analytics/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import { checkPackageIdentity } from "../apps/server/src/modules/v1/shared/package-identity";
import { clampDays } from "../apps/server/src/modules/v1/shared/query";
import type { V1Auth, V1Deps } from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";
import type { TelemetryEvent } from "../packages/miniapp-contracts/src/telemetry";

process.env.WEB_ORIGIN = "https://qchat.example";

const DAY = 86_400_000;
const SHA = "a".repeat(64);

type App = {
  appId: string;
  developerId: string;
  packages: Map<string, string>;
};

type Event = {
  appId: string;
  version: string;
  event: TelemetryEvent;
  errorCode: string;
  durationMs: number;
  userId: string;
  createdAt: Date;
};

function memoryStore() {
  const apps = new Map<string, App>();
  const events: Event[] = [];

  const app = (appId: string) => apps.get(appId) ?? null;

  const store: AnalyticsStore = {
    async ingest(caller: TelemetryCaller, input: AnalyticsIngest) {
      const found = app(input.appId);
      checkPackageIdentity(
        found
          ? {
              id: found.appId,
              package: found.packages.has(input.version)
                ? { sha256: found.packages.get(input.version)! }
                : null,
            }
          : null,
        input.sha256,
      );
      events.push({
        appId: input.appId,
        version: input.version,
        event: input.event,
        errorCode: input.errorCode,
        durationMs: input.durationMs,
        userId: caller.userId,
        createdAt: new Date(),
      });
    },

    async summary(caller: AnalyticsCaller, appId, days): Promise<AnalyticsSummary> {
      const found = app(appId);
      if (!found || found.developerId !== caller.developerId)
        throw new ApiError(404, "APP_NOT_FOUND");
      const window = clampDays(days);
      const since = new Date(Date.now() - window * DAY);
      const rows = events.filter(
        (row) => row.appId === appId && row.createdAt >= since,
      );

      const counts = new Map<string, number>();
      const versions = new Map<string, number>();
      const errors = new Map<string, { count: number; lastSeen: Date }>();
      const daily = new Map<string, { opens: number; events: number }>();
      for (const row of rows) {
        counts.set(row.event, (counts.get(row.event) ?? 0) + 1);
        if (row.event === "open")
          versions.set(row.version || "unknown", (versions.get(row.version || "unknown") ?? 0) + 1);
        if (row.event === "runtime_error" && row.errorCode) {
          const current = errors.get(row.errorCode);
          errors.set(row.errorCode, {
            count: (current?.count ?? 0) + 1,
            lastSeen:
              current && current.lastSeen > row.createdAt
                ? current.lastSeen
                : row.createdAt,
          });
        }
        const date = row.createdAt.toISOString().slice(0, 10);
        const bucket = daily.get(date) ?? { opens: 0, events: 0 };
        bucket.events += 1;
        if (row.event === "open") bucket.opens += 1;
        daily.set(date, bucket);
      }

      return {
        appId,
        since: since.toISOString(),
        days: window,
        events: [...counts]
          .map(([event, count]) => ({ event, count }))
          .sort((left, right) => right.count - left.count || left.event.localeCompare(right.event)),
        versions: [...versions]
          .map(([version, opens]) => ({ version, opens }))
          .sort((left, right) => right.opens - left.opens),
        errors: [...errors]
          .map(([errorCode, value]) => ({
            errorCode,
            count: value.count,
            lastSeenAt: value.lastSeen.toISOString(),
          }))
          .sort((left, right) => right.count - left.count),
        daily: [...daily]
          .map(([date, value]) => ({ date, ...value }))
          .sort((left, right) => left.date.localeCompare(right.date)),
      };
    },

    async prune(before: Date) {
      const keep = events.filter((row) => row.createdAt >= before);
      const removed = events.length - keep.length;
      events.length = 0;
      events.push(...keep);
      return removed;
    },
  };

  return {
    store,
    apps,
    events,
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
    seed: (event: Partial<Event> & Pick<Event, "event">) => {
      events.push({
        appId: "acme.notes",
        version: "1.2.0",
        errorCode: "",
        durationMs: 0,
        userId: "u1",
        createdAt: new Date(),
        ...event,
      });
    },
  };
}

const CALLERS: Record<string, AnalyticsCaller> = {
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
    route: createV1Router(analyticsRoutes(memory.store, resolve), deps),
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

const validEvent = (overrides: Record<string, unknown> = {}) => ({
  appId: "acme.notes",
  version: "1.2.0",
  sha256: SHA,
  event: "open",
  errorCode: "",
  durationMs: 0,
  ...overrides,
});

test("ingestion needs a session and a valid contract body", async () => {
  const { route } = setup();

  const anonymous = await route(
    post("/api/v1/analytics/events", "missing", validEvent()),
  );
  assert.equal(anonymous.status, 401);

  const badEvent = await route(
    post("/api/v1/analytics/events", "owner", validEvent({ event: "teleport" })),
  );
  assert.equal(badEvent.status, 400);
  assert.equal((await badEvent.json()).error.code, "VALIDATION_ERROR");

  const badDigest = await route(
    post("/api/v1/analytics/events", "owner", validEvent({ sha256: "nope" })),
  );
  assert.equal(badDigest.status, 400);

  const tooLong = await route(
    post(
      "/api/v1/analytics/events",
      "owner",
      validEvent({ durationMs: 600_001 }),
    ),
  );
  assert.equal(tooLong.status, 400);
});

test("the package identity is checked before an event is stored", async () => {
  const { route, add, events } = setup();
  add();

  const missingApp = await route(
    post("/api/v1/analytics/events", "owner", validEvent({ appId: "acme.missing" })),
  );
  assert.equal(missingApp.status, 404);
  assert.equal((await missingApp.json()).error.code, "APP_NOT_FOUND");

  const missingVersion = await route(
    post("/api/v1/analytics/events", "owner", validEvent({ version: "9.9.9" })),
  );
  assert.equal(missingVersion.status, 404);
  assert.equal((await missingVersion.json()).error.code, "PACKAGE_NOT_FOUND");

  const wrongDigest = await route(
    post(
      "/api/v1/analytics/events",
      "owner",
      validEvent({ sha256: "b".repeat(64) }),
    ),
  );
  assert.equal(wrongDigest.status, 400);
  assert.equal(
    (await wrongDigest.json()).error.code,
    "PACKAGE_IDENTITY_MISMATCH",
  );
  assert.equal(events.length, 0);
});

test("a valid event is stored for the session user", async () => {
  const { route, add, events } = setup();
  add();

  const response = await route(
    post(
      "/api/v1/analytics/events",
      "owner",
      validEvent({ event: "runtime_error", errorCode: "API_FAILED", durationMs: 12 }),
    ),
  );
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { ok: true });
  assert.equal(events.length, 1);
  assert.equal(events[0].userId, "u1");
  assert.equal(events[0].errorCode, "API_FAILED");
});

test("the summary aggregates events, versions, errors and days", async () => {
  const { route, add, seed } = setup();
  add();
  const now = Date.now();
  seed({ event: "open", version: "1.2.0", createdAt: new Date(now - DAY) });
  seed({ event: "open", version: "1.2.0", createdAt: new Date(now - DAY) });
  seed({ event: "open", version: "1.1.0", createdAt: new Date(now - 2 * DAY) });
  seed({ event: "runtime_error", errorCode: "API_FAILED", createdAt: new Date(now - DAY) });
  seed({ event: "runtime_error", errorCode: "API_FAILED", createdAt: new Date(now - 2 * DAY) });
  seed({ event: "runtime_error", errorCode: "BRIDGE_TIMEOUT", createdAt: new Date(now - 3 * DAY) });
  seed({ event: "launch_success", createdAt: new Date(now - 3 * DAY) });
  // Outside the 7-day window.
  seed({ event: "open", version: "1.0.0", createdAt: new Date(now - 10 * DAY) });

  const response = await route(
    get("/api/v1/apps/acme.notes/analytics?days=7", "owner"),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.appId, "acme.notes");
  assert.equal(body.days, 7);
  assert.deepEqual(body.events, [
    { event: "open", count: 3 },
    { event: "runtime_error", count: 3 },
    { event: "launch_success", count: 1 },
  ]);
  assert.deepEqual(body.versions, [
    { version: "1.2.0", opens: 2 },
    { version: "1.1.0", opens: 1 },
  ]);
  assert.equal(body.errors.length, 2);
  assert.deepEqual(
    body.errors.map((row: { errorCode: string; count: number }) => ({
      errorCode: row.errorCode,
      count: row.count,
    })),
    [
      { errorCode: "API_FAILED", count: 2 },
      { errorCode: "BRIDGE_TIMEOUT", count: 1 },
    ],
  );
  assert.equal(body.daily.reduce((sum: number, row: { events: number }) => sum + row.events, 0), 7);
  assert.equal(body.daily.reduce((sum: number, row: { opens: number }) => sum + row.opens, 0), 3);
});

test("the summary is scoped to the developer account", async () => {
  const { route, add } = setup();
  add();

  assert.equal(
    (await route(get("/api/v1/apps/acme.notes/analytics", "viewer"))).status,
    200,
  );

  const stranger = await route(
    get("/api/v1/apps/acme.notes/analytics", "stranger"),
  );
  assert.equal(stranger.status, 404);
  assert.equal((await stranger.json()).error.code, "APP_NOT_FOUND");

  const missing = await route(
    get("/api/v1/apps/acme.missing/analytics", "owner"),
  );
  assert.equal(missing.status, 404);
});

test("the window is 1–90 days and defaults to 30", async () => {
  const { route, add } = setup();
  add();

  const fallback = await route(get("/api/v1/apps/acme.notes/analytics", "owner"));
  assert.equal((await fallback.json()).data.days, 30);

  const ninety = await route(
    get("/api/v1/apps/acme.notes/analytics?days=90", "owner"),
  );
  assert.equal((await ninety.json()).data.days, 90);

  for (const days of ["0", "91", "1.5", "abc"]) {
    const response = await route(
      get(`/api/v1/apps/acme.notes/analytics?days=${days}`, "owner"),
    );
    assert.equal(response.status, 400, days);
    assert.equal((await response.json()).error.code, "VALIDATION_ERROR");
  }
});

test("clampDays and the identity rule are pure and explicit", () => {
  assert.equal(clampDays(Number.NaN), 30);
  assert.equal(clampDays(0), 1);
  assert.equal(clampDays(500), 90);
  assert.equal(clampDays(7.9), 7);

  assert.throws(
    () => checkPackageIdentity(null, SHA),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 404 &&
      error.code === "APP_NOT_FOUND",
  );
  assert.throws(
    () => checkPackageIdentity({ id: "a", package: null }, SHA),
    (error: unknown) =>
      error instanceof ApiError && error.code === "PACKAGE_NOT_FOUND",
  );
  assert.throws(
    () =>
      checkPackageIdentity(
        { id: "a", package: { sha256: "b".repeat(64) } },
        SHA,
      ),
    (error: unknown) =>
      error instanceof ApiError && error.code === "PACKAGE_IDENTITY_MISMATCH",
  );
  assert.equal(
    checkPackageIdentity({ id: "a", package: { sha256: SHA } }, SHA),
    "a",
  );
});

test("prune deletes only rows older than the cutoff", async () => {
  const { store, seed, events } = setup();
  seed({ event: "open", createdAt: new Date(Date.now() - 100 * DAY) });
  seed({ event: "open", createdAt: new Date(Date.now() - 1 * DAY) });

  const removed = await store.prune(new Date(Date.now() - 90 * DAY));
  assert.equal(removed, 1);
  assert.equal(events.length, 1);
});
