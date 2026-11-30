import assert from "node:assert/strict";
import test from "node:test";

import { releaseRoutes } from "../apps/server/src/modules/v1/releases/routes";
import {
  planPublish,
  requireReleaseWriter,
  type PublishInput,
  type ReleaseCaller,
  type ReleaseCallerResolver,
  type ReleaseChannel,
  type ReleaseEventView,
  type ReleaseHistory,
  type ReleaseStore,
  type ReleaseView,
} from "../apps/server/src/modules/v1/releases/store";
import {
  resolveReleaseCohort,
  rolloutBucket,
} from "../apps/server/src/modules/v1/shared/rollout";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type {
  V1AuditEntry,
  V1Auth,
  V1Deps,
} from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

const NOW = "2026-11-29T00:00:00.000Z";
const BASE = Date.parse(NOW);
const pid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type VersionRow = {
  id: string;
  appId: string;
  version: string;
  status: "PUBLISHED" | "REVOKED";
};

type ReleaseRow = {
  id: string;
  developerId: string;
  appId: string;
  channel: ReleaseChannel;
  versionId: string;
  previousVersionId: string | null;
  rolloutPercent: number;
  createdAt: Date;
  updatedAt: Date;
};

type EventRow = ReleaseEventView & { developerId: string; appId: string };

type AppRow = { developerId: string; status: string };

function memoryReleases() {
  const apps = new Map<string, AppRow>([
    ["acme.notes", { developerId: "dev-u1", status: "PUBLISHED" }],
  ]);
  const versions = new Map<string, VersionRow>();
  const releases = new Map<string, ReleaseRow>();
  const events: EventRow[] = [];
  const callers = new Map<string, ReleaseCaller>();
  let sequence = 0;
  let ticks = 0;

  const resolve: ReleaseCallerResolver = async (userId) =>
    callers.get(userId) ?? {
      userId,
      developerId: `dev-${userId}`,
      role: "OWNER",
    };

  const ownedApp = (appId: string, developerId: string) => {
    const app = apps.get(appId);
    if (!app || app.developerId !== developerId)
      throw new ApiError(404, "NOT_FOUND");
    return app;
  };

  const ref = (id: string | null) => {
    if (!id) return null;
    const version = versions.get(id);
    if (!version) return null;
    return {
      id: version.id,
      version: version.version,
      status: version.status,
    };
  };

  const view = (row: ReleaseRow): ReleaseView => ({
    id: row.id,
    appId: row.appId,
    channel: row.channel,
    version: ref(row.versionId)!,
    previousVersion: ref(row.previousVersionId),
    rolloutPercent: row.rolloutPercent,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });

  const eventView = (row: EventRow): ReleaseEventView => ({
    id: row.id,
    channel: row.channel,
    action: row.action,
    versionId: row.versionId,
    fromVersionId: row.fromVersionId,
    rolloutPercent: row.rolloutPercent,
    actorId: row.actorId,
    note: row.note,
    createdAt: row.createdAt,
  });

  const store: ReleaseStore = {
    async list(caller, appId) {
      ownedApp(appId, caller.developerId);
      return {
        items: [...releases.values()]
          .filter(
            (row) =>
              row.developerId === caller.developerId && row.appId === appId,
          )
          .map(view),
        events: events
          .filter(
            (row) =>
              row.developerId === caller.developerId && row.appId === appId,
          )
          .reverse()
          .slice(0, 50)
          .map(eventView),
      } satisfies ReleaseHistory;
    },

    async publish(caller: ReleaseCaller, appId, input: PublishInput) {
      requireReleaseWriter(caller);
      const app = ownedApp(appId, caller.developerId);
      if (app.status === "REVOKED") throw new ApiError(409, "APP_REVOKED");
      if (app.status === "SUSPENDED") throw new ApiError(409, "APP_SUSPENDED");

      const target = versions.get(input.versionId);
      if (!target || target.appId !== appId)
        throw new ApiError(404, "VERSION_NOT_FOUND");
      if (target.status !== "PUBLISHED")
        throw new ApiError(409, "VERSION_REVOKED");

      const current = [...releases.values()].find(
        (row) =>
          row.developerId === caller.developerId &&
          row.appId === appId &&
          row.channel === input.channel,
      );
      const fromVersionId = current?.versionId ?? null;

      if (
        input.expectedUpdatedAt !== undefined &&
        current?.updatedAt.toISOString() !== input.expectedUpdatedAt
      )
        throw new ApiError(409, "RELEASE_CONFLICT");

      const plan = planPublish({
        current: current
          ? {
              versionId: current.versionId,
              previousVersionId: current.previousVersionId,
              rolloutPercent: current.rolloutPercent,
            }
          : null,
        targetVersionId: target.id,
        rolloutPercent: input.rolloutPercent ?? 100,
      });
      if (!plan.ok) throw new ApiError(409, plan.code);

      if (plan.rolloutPercent < 100 && plan.previousVersionId) {
        const previous = versions.get(plan.previousVersionId);
        if (!previous || previous.status !== "PUBLISHED")
          throw new ApiError(409, "VERSION_REVOKED");
      }

      const at = new Date(BASE + ++ticks * 1000);
      let row: ReleaseRow;
      if (current) {
        current.versionId = target.id;
        current.previousVersionId = plan.previousVersionId;
        current.rolloutPercent = plan.rolloutPercent;
        current.updatedAt = at;
        row = current;
      } else {
        row = {
          id: pid(++sequence),
          developerId: caller.developerId,
          appId,
          channel: input.channel,
          versionId: target.id,
          previousVersionId: plan.previousVersionId,
          rolloutPercent: plan.rolloutPercent,
          createdAt: at,
          updatedAt: at,
        };
        releases.set(row.id, row);
      }

      events.push({
        id: pid(1000 + ++sequence),
        developerId: caller.developerId,
        appId,
        channel: row.channel,
        action: plan.action,
        versionId: target.id,
        fromVersionId,
        rolloutPercent: plan.rolloutPercent,
        actorId: caller.userId,
        note: input.note ?? "",
        createdAt: at.toISOString(),
      });

      if (app.status === "DRAFT") app.status = "PUBLISHED";

      return view(row);
    },

    async rollback(caller: ReleaseCaller, releaseId, note) {
      requireReleaseWriter(caller);
      const row = releases.get(releaseId);
      if (!row || row.developerId !== caller.developerId)
        throw new ApiError(404, "RELEASE_NOT_FOUND");
      const app = ownedApp(row.appId, caller.developerId);
      if (app.status === "REVOKED") throw new ApiError(409, "APP_REVOKED");
      if (app.status === "SUSPENDED") throw new ApiError(409, "APP_SUSPENDED");
      if (!row.previousVersionId) throw new ApiError(409, "NO_ROLLBACK_TARGET");

      const previous = versions.get(row.previousVersionId);
      if (!previous) throw new ApiError(409, "NO_ROLLBACK_TARGET");
      if (previous.status !== "PUBLISHED")
        throw new ApiError(409, "VERSION_REVOKED");

      const from = row.versionId;
      row.versionId = previous.id;
      row.previousVersionId = from;
      row.rolloutPercent = 100;
      row.updatedAt = new Date(BASE + ++ticks * 1000);

      events.push({
        id: pid(1000 + ++sequence),
        developerId: caller.developerId,
        appId: row.appId,
        channel: row.channel,
        action: "ROLLBACK",
        versionId: previous.id,
        fromVersionId: from,
        rolloutPercent: 100,
        actorId: caller.userId,
        note,
        createdAt: row.updatedAt.toISOString(),
      });

      return view(row);
    },
  };

  return {
    store,
    resolve,
    apps,
    versions,
    releases,
    events,
    setCaller: (userId: string, caller: ReleaseCaller) =>
      callers.set(userId, caller),
    addVersion: (options: {
      version?: string;
      status?: "PUBLISHED" | "REVOKED";
      appId?: string;
    } = {}) => {
      const id = pid(++sequence);
      const row: VersionRow = {
        id,
        appId: options.appId ?? "acme.notes",
        version: options.version ?? "1.0.0",
        status: options.status ?? "PUBLISHED",
      };
      versions.set(id, row);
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
  const memory = memoryReleases();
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
      releaseRoutes(memory.store, memory.resolve),
      deps,
    ),
  };
}

const post = (path: string, body: unknown, token = "good") =>
  new Request(`https://api.qchat.example${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

const get = (path: string, token = "good") =>
  new Request(`https://api.qchat.example${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });

const publish = async (
  route: ReturnType<typeof setup>["route"],
  body: Record<string, unknown>,
  token = "good",
) => route(post("/api/v1/apps/acme.notes/releases", body, token));

test("publishing a version moves the channel and records the event", async () => {
  const { route, addVersion, events, audits } = setup();
  const one = addVersion({ version: "1.0.0" });

  const response = await publish(route, {
    channel: "stable",
    versionId: one.id,
    note: "first release",
  });
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.channel, "stable");
  assert.deepEqual(body.version, {
    id: one.id,
    version: "1.0.0",
    status: "PUBLISHED",
  });
  assert.equal(body.previousVersion, null);
  assert.equal(body.rolloutPercent, 100);

  assert.equal(events.length, 1);
  assert.equal(events[0].action, "PUBLISH");
  assert.equal(events[0].fromVersionId, null);
  assert.equal(events[0].note, "first release");
  assert.deepEqual(audits, [
    { actorId: "u1", action: "release.publish", targetId: "acme.notes" },
  ]);
});

test("a first release publishes a draft app", async () => {
  const { route, addVersion, apps } = setup();
  const one = addVersion({ version: "1.0.0" });
  apps.set("acme.notes", { developerId: "dev-u1", status: "DRAFT" });

  const response = await publish(route, {
    channel: "stable",
    versionId: one.id,
  });
  assert.equal(response.status, 200);
  assert.equal(apps.get("acme.notes")!.status, "PUBLISHED");
});

test("the dev channel takes a device-preview release", async () => {
  const { route, addVersion, events } = setup();
  const one = addVersion({ version: "1.0.0" });

  const response = await publish(route, {
    channel: "dev",
    versionId: one.id,
    note: "device preview",
  });
  assert.equal(response.status, 200);
  const body = (await response.json()).data;
  assert.equal(body.channel, "dev");
  assert.equal(body.rolloutPercent, 100);
  assert.equal(events.at(-1)!.channel, "dev");
});

test("a partial rollout keeps the previous version serving the rest", async () => {
  const { route, addVersion } = setup();
  const one = addVersion({ version: "1.0.0" });
  const two = addVersion({ version: "1.1.0" });

  await publish(route, { channel: "stable", versionId: one.id });
  const response = await publish(route, {
    channel: "stable",
    versionId: two.id,
    rolloutPercent: 25,
  });
  assert.equal(response.status, 200);
  const body = (await response.json()).data;

  assert.equal(body.version.version, "1.1.0");
  assert.equal(body.previousVersion.version, "1.0.0");
  assert.equal(body.rolloutPercent, 25);
});

test("re-publishing the same version only changes the rollout", async () => {
  const { route, addVersion, events } = setup();
  const one = addVersion({ version: "1.0.0" });
  const two = addVersion({ version: "1.1.0" });

  await publish(route, { channel: "stable", versionId: one.id });
  await publish(route, {
    channel: "stable",
    versionId: two.id,
    rolloutPercent: 10,
  });
  const response = await publish(route, {
    channel: "stable",
    versionId: two.id,
    rolloutPercent: 50,
  });

  assert.equal(response.status, 200);
  const body = (await response.json()).data;
  assert.equal(body.rolloutPercent, 50);
  assert.equal(body.previousVersion.version, "1.0.0");
  assert.equal(events.at(-1)!.action, "ROLLOUT");
});

test("an unchanged publish is RELEASE_UNCHANGED", async () => {
  const { route, addVersion } = setup();
  const one = addVersion({ version: "1.0.0" });
  await publish(route, { channel: "stable", versionId: one.id });

  const response = await publish(route, {
    channel: "stable",
    versionId: one.id,
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "RELEASE_UNCHANGED");
});

test("a first partial rollout needs a previous version", async () => {
  const { route, addVersion } = setup();
  const one = addVersion({ version: "1.0.0" });

  const response = await publish(route, {
    channel: "beta",
    versionId: one.id,
    rolloutPercent: 50,
  });
  assert.equal(response.status, 409);
  assert.equal(
    (await response.json()).error.code,
    "ROLLOUT_REQUIRES_PREVIOUS",
  );
});

test("a stale expectedUpdatedAt is RELEASE_CONFLICT", async () => {
  const { route, addVersion } = setup();
  const one = addVersion({ version: "1.0.0" });
  const two = addVersion({ version: "1.1.0" });
  await publish(route, { channel: "stable", versionId: one.id });

  const stale = await publish(route, {
    channel: "stable",
    versionId: two.id,
    expectedUpdatedAt: NOW,
  });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error.code, "RELEASE_CONFLICT");

  const fresh = await route(get("/api/v1/apps/acme.notes/releases"));
  const updatedAt = (await fresh.json()).data.items[0].updatedAt;
  const accepted = await publish(route, {
    channel: "stable",
    versionId: two.id,
    expectedUpdatedAt: updatedAt,
  });
  assert.equal(accepted.status, 200);
});

test("a revoked or unknown version cannot be published", async () => {
  const { route, addVersion } = setup();
  const revoked = addVersion({ version: "1.0.0", status: "REVOKED" });

  const bad = await publish(route, {
    channel: "stable",
    versionId: revoked.id,
  });
  assert.equal(bad.status, 409);
  assert.equal((await bad.json()).error.code, "VERSION_REVOKED");

  const missing = await publish(route, {
    channel: "stable",
    versionId: pid(999),
  });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, "VERSION_NOT_FOUND");
});

test("a partial rollout cannot use a revoked previous version", async () => {
  const { route, addVersion, versions } = setup();
  const one = addVersion({ version: "1.0.0" });
  const two = addVersion({ version: "1.1.0" });
  await publish(route, { channel: "stable", versionId: one.id });

  versions.get(one.id)!.status = "REVOKED";
  const response = await publish(route, {
    channel: "stable",
    versionId: two.id,
    rolloutPercent: 50,
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "VERSION_REVOKED");
});

test("a rollback promotes the previous version and can be reversed", async () => {
  const { route, addVersion, events, audits } = setup();
  const one = addVersion({ version: "1.0.0" });
  const two = addVersion({ version: "1.1.0" });
  const first = await publish(route, {
    channel: "stable",
    versionId: one.id,
  });
  await publish(route, {
    channel: "stable",
    versionId: two.id,
    rolloutPercent: 10,
  });
  const releaseId = (await first.json()).data.id;

  const rolled = await route(
    post(`/api/v1/releases/${releaseId}/rollback`, { note: "bad build" }),
  );
  assert.equal(rolled.status, 200);
  const body = (await rolled.json()).data;
  assert.equal(body.version.version, "1.0.0");
  assert.equal(body.previousVersion.version, "1.1.0");
  assert.equal(body.rolloutPercent, 100);
  assert.equal(events.at(-1)!.action, "ROLLBACK");
  assert.equal(events.at(-1)!.fromVersionId, two.id);
  assert.deepEqual(audits.at(-1), {
    actorId: "u1",
    action: "release.rollback",
    targetId: releaseId,
  });

  const again = await route(
    post(`/api/v1/releases/${releaseId}/rollback`, {}),
  );
  assert.equal(again.status, 200);
  assert.equal((await again.json()).data.version.version, "1.1.0");
});

test("a rollback without a previous version is NO_ROLLBACK_TARGET", async () => {
  const { route, addVersion } = setup();
  const one = addVersion({ version: "1.0.0" });
  const created = await publish(route, {
    channel: "stable",
    versionId: one.id,
  });
  const releaseId = (await created.json()).data.id;

  const response = await route(
    post(`/api/v1/releases/${releaseId}/rollback`, {}),
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "NO_ROLLBACK_TARGET");
});

test("release history is scoped to the developer account", async () => {
  const { route, addVersion } = setup();
  const one = addVersion({ version: "1.0.0" });
  await publish(route, { channel: "stable", versionId: one.id });

  const response = await route(get("/api/v1/apps/acme.notes/releases"));
  assert.equal(response.status, 200);
  const body = (await response.json()).data;
  assert.equal(body.items.length, 1);
  assert.equal(body.events.length, 1);

  const foreign = await route(get("/api/v1/apps/acme.notes/releases", "u2"));
  assert.equal(foreign.status, 404);
  assert.equal((await foreign.json()).error.code, "NOT_FOUND");
});

test("a viewer cannot publish and an unknown channel is rejected", async () => {
  const { route, addVersion, setCaller, audits } = setup();
  const one = addVersion({ version: "1.0.0" });
  setCaller("u2", { userId: "u2", developerId: "dev-u1", role: "VIEWER" });

  const forbidden = await publish(
    route,
    { channel: "stable", versionId: one.id },
    "u2",
  );
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).error.code, "FORBIDDEN");

  const channel = await publish(route, {
    channel: "nightly",
    versionId: one.id,
  });
  assert.equal(channel.status, 400);
  assert.equal((await channel.json()).error.code, "VALIDATION_ERROR");
  assert.equal(audits.length, 0);
});

test("a suspended or revoked app cannot take a release", async () => {
  const { route, addVersion, apps } = setup();
  const one = addVersion({ version: "1.0.0" });

  apps.set("acme.notes", { developerId: "dev-u1", status: "SUSPENDED" });
  const suspended = await publish(route, {
    channel: "stable",
    versionId: one.id,
  });
  assert.equal(suspended.status, 409);
  assert.equal((await suspended.json()).error.code, "APP_SUSPENDED");

  apps.set("acme.notes", { developerId: "dev-u1", status: "REVOKED" });
  const revoked = await publish(route, {
    channel: "stable",
    versionId: one.id,
  });
  assert.equal(revoked.status, 409);
  assert.equal((await revoked.json()).error.code, "APP_REVOKED");
});

test("planPublish is pure and decides the previous version", () => {
  assert.deepEqual(
    planPublish({
      current: null,
      targetVersionId: "v1",
      rolloutPercent: 100,
    }),
    {
      ok: true,
      action: "PUBLISH",
      previousVersionId: null,
      rolloutPercent: 100,
    },
  );

  assert.deepEqual(
    planPublish({
      current: { versionId: "v1", previousVersionId: null, rolloutPercent: 100 },
      targetVersionId: "v2",
      rolloutPercent: 50,
    }),
    {
      ok: true,
      action: "PUBLISH",
      previousVersionId: "v1",
      rolloutPercent: 50,
    },
  );

  assert.deepEqual(
    planPublish({
      current: {
        versionId: "v2",
        previousVersionId: "v1",
        rolloutPercent: 50,
      },
      targetVersionId: "v2",
      rolloutPercent: 75,
    }),
    {
      ok: true,
      action: "ROLLOUT",
      previousVersionId: "v1",
      rolloutPercent: 75,
    },
  );

  assert.deepEqual(
    planPublish({
      current: { versionId: "v2", previousVersionId: null, rolloutPercent: 100 },
      targetVersionId: "v2",
      rolloutPercent: 100,
    }),
    { ok: false, code: "RELEASE_UNCHANGED" },
  );

  assert.deepEqual(
    planPublish({
      current: { versionId: "v2", previousVersionId: null, rolloutPercent: 100 },
      targetVersionId: "v2",
      rolloutPercent: 50,
    }),
    { ok: false, code: "ROLLOUT_REQUIRES_PREVIOUS" },
  );
});

test("rollout buckets are stable, bounded and decide the cohort", () => {
  const appId = "acme.notes";
  const channel = "stable";

  const buckets = Array.from({ length: 100 }, (_, index) =>
    rolloutBucket(appId, channel, `user-${index}`),
  );
  for (const bucket of buckets) {
    assert.equal(Number.isInteger(bucket), true);
    assert.ok(bucket >= 0 && bucket < 100);
  }
  assert.equal(
    rolloutBucket(appId, channel, "user-1"),
    rolloutBucket(appId, channel, "user-1"),
  );

  const low = buckets.findIndex((bucket) => bucket < 50);
  const high = buckets.findIndex((bucket) => bucket >= 50);
  assert.ok(low >= 0 && high >= 0);

  const release = {
    versionId: "v2",
    previousVersionId: "v1",
    rolloutPercent: 50,
  };
  assert.deepEqual(
    resolveReleaseCohort(release, appId, channel, `user-${low}`),
    { versionId: "v2", cohort: "current", bucket: buckets[low] },
  );
  assert.deepEqual(
    resolveReleaseCohort(release, appId, channel, `user-${high}`),
    { versionId: "v1", cohort: "previous", bucket: buckets[high] },
  );
  assert.equal(
    resolveReleaseCohort(
      { ...release, rolloutPercent: 100 },
      appId,
      channel,
      `user-${high}`,
    ).versionId,
    "v2",
  );
  assert.equal(
    resolveReleaseCohort(
      { ...release, previousVersionId: null },
      appId,
      channel,
      `user-${high}`,
    ).versionId,
    "v2",
  );
});

test("release ids must be uuids and a session is required", async () => {
  const { route } = setup();
  const bad = await route(post("/api/v1/releases/not-a-uuid/rollback", {}));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "VALIDATION_ERROR");

  const anonymous = await route(
    new Request(
      `https://api.qchat.example/api/v1/apps/acme.notes/releases`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    ),
  );
  assert.equal(anonymous.status, 401);
});
