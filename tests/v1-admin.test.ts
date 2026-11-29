import assert from "node:assert/strict";
import test from "node:test";

import { adminRoutes } from "../apps/server/src/modules/v1/admin/routes";
import type {
  AdminAppView,
  AdminCrashList,
  AdminCrashReport,
  AdminKeyView,
  AdminStore,
} from "../apps/server/src/modules/v1/admin/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type { V1Auth, V1Deps } from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

const DAY = 86_400_000;

type AppSeed = Partial<AdminAppView> & Pick<AdminAppView, "appId">;
type KeySeed = Partial<AdminKeyView> & Pick<AdminKeyView, "id">;
type CrashSeed = Partial<AdminCrashReport> &
  Pick<AdminCrashReport, "id" | "appId" | "fingerprint">;

function app(seed: AppSeed): AdminAppView {
  const now = new Date().toISOString();
  const base: AdminAppView = {
    id: `id-${seed.appId}`,
    appId: seed.appId,
    name: seed.name ?? seed.appId,
    description: "",
    category: "utilities",
    developerId: "dev-1",
    developerName: "Acme",
    status: "PUBLISHED",
    statusReason: "",
    statusChangedAt: null,
    currentVersion: "1.0.0",
    createdAt: now,
    updatedAt: now,
  };
  return { ...base, ...seed };
}

function key(seed: KeySeed): AdminKeyView {
  const now = new Date().toISOString();
  const base: AdminKeyView = {
    id: seed.id,
    name: "CI",
    prefix: `qck_${seed.id.slice(0, 12)}`,
    scopes: ["builds:write"],
    developerId: "developer-1",
    developerName: "Acme",
    ownerName: "owner",
    createdAt: now,
    lastUsedAt: null,
    rotatedAt: null,
    revokedAt: null,
    revokeReason: "",
  };
  return { ...base, ...seed };
}

function memoryStore() {
  const apps: AdminAppView[] = [
    app({ appId: "acme.notes", name: "Notes", updatedAt: new Date(Date.now() - 3000).toISOString() }),
    app({ appId: "acme.tasks", name: "Tasks", status: "DRAFT", updatedAt: new Date(Date.now() - 2000).toISOString() }),
    app({
      appId: "acme.chat",
      name: "Chat",
      status: "SUSPENDED",
      statusReason: "old",
      updatedAt: new Date(Date.now() - 1000).toISOString(),
    }),
  ];
  const keys: AdminKeyView[] = [
    key({ id: "11111111-1111-4111-8111-111111111111", name: "CI" }),
    key({
      id: "22222222-2222-4222-8222-222222222222",
      name: "Old",
      prefix: "qck_222222222222",
      revokedAt: new Date().toISOString(),
      revokeReason: "leaked",
    }),
  ];
  const crashes: AdminCrashReport[] = [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      appId: "acme.notes",
      version: "1.0.0",
      platform: "android",
      message: "boom",
      stack: "at notes.js:1:1",
      fingerprint: "f1",
      createdAt: new Date(Date.now() - 2 * DAY).toISOString(),
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      appId: "acme.notes",
      version: "1.0.1",
      platform: "android",
      message: "boom again",
      stack: "at notes.js:2:1",
      fingerprint: "f1",
      createdAt: new Date(Date.now() - 1 * DAY).toISOString(),
    },
    {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      appId: "acme.chat",
      version: "2.0.0",
      platform: "ios",
      message: "boom",
      stack: "at chat.js:1:1",
      fingerprint: "f1",
      createdAt: new Date(Date.now() - 1 * DAY).toISOString(),
    },
  ];

  const store: AdminStore = {
    async listApps(filter) {
      const q = filter.query?.toLowerCase();
      const filtered = apps
        .filter((row) => !filter.status || row.status === filter.status)
        .filter(
          (row) =>
            !q ||
            [row.appId, row.name, row.developerName].some((value) =>
              value.toLowerCase().includes(q),
            ),
        )
        .sort(
          (left, right) =>
            right.updatedAt.localeCompare(left.updatedAt) ||
            right.id.localeCompare(left.id),
        );
      return {
        items: filtered.slice(filter.offset, filter.offset + filter.limit),
        total: filtered.length,
        limit: filter.limit,
        offset: filter.offset,
      };
    },

    async suspendApp(appId, reason) {
      const row = apps.find((entry) => entry.appId === appId);
      if (!row) throw new ApiError(404, "APP_NOT_FOUND");
      if (row.status === "SUSPENDED")
        throw new ApiError(409, "APP_ALREADY_SUSPENDED");
      if (row.status === "REVOKED") throw new ApiError(409, "APP_REVOKED");
      if (row.status !== "PUBLISHED")
        throw new ApiError(409, "APP_NOT_PUBLISHED");
      row.status = "SUSPENDED";
      row.statusReason = reason;
      row.statusChangedAt = new Date().toISOString();
      return row;
    },

    async revokeApp(appId, reason) {
      const row = apps.find((entry) => entry.appId === appId);
      if (!row) throw new ApiError(404, "APP_NOT_FOUND");
      if (row.status === "REVOKED")
        throw new ApiError(409, "APP_ALREADY_REVOKED");
      row.status = "REVOKED";
      row.statusReason = reason;
      row.statusChangedAt = new Date().toISOString();
      return row;
    },

    async listKeys(filter) {
      const q = filter.query?.toLowerCase();
      const filtered = keys
        .filter(
          (row) =>
            !filter.status ||
            (filter.status === "ACTIVE" ? row.revokedAt === null : row.revokedAt !== null),
        )
        .filter(
          (row) =>
            !q ||
            [row.name, row.prefix, row.developerName, row.ownerName].some((value) =>
              value.toLowerCase().includes(q),
            ),
        );
      return {
        items: filtered.slice(filter.offset, filter.offset + filter.limit),
        total: filtered.length,
        limit: filter.limit,
        offset: filter.offset,
      };
    },

    async revokeKey(keyId, reason) {
      const row = keys.find((entry) => entry.id === keyId);
      if (!row) throw new ApiError(404, "KEY_NOT_FOUND");
      if (row.revokedAt) throw new ApiError(409, "KEY_ALREADY_REVOKED");
      row.revokedAt = new Date().toISOString();
      row.revokeReason = reason;
      return row;
    },

    async listCrashes(filter): Promise<AdminCrashList> {
      if (filter.appId && !apps.some((entry) => entry.appId === filter.appId))
        throw new ApiError(404, "APP_NOT_FOUND");
      const since = Date.now() - filter.days * DAY;
      const rows = crashes.filter(
        (row) =>
          new Date(row.createdAt).getTime() >= since &&
          (!filter.appId || row.appId === filter.appId),
      );
      const groups = new Map<
        string,
        { row: AdminCrashReport; count: number; first: string; last: string }
      >();
      for (const row of rows) {
        const id = `${row.appId}:${row.fingerprint}`;
        const current = groups.get(id);
        if (!current) {
          groups.set(id, { row, count: 1, first: row.createdAt, last: row.createdAt });
          continue;
        }
        current.count += 1;
        if (row.createdAt > current.last) {
          current.row = row;
          current.last = row.createdAt;
        }
        if (row.createdAt < current.first) current.first = row.createdAt;
      }
      return {
        since: new Date(since).toISOString(),
        days: filter.days,
        total: rows.length,
        groups: [...groups.values()]
          .map((group) => ({
            appId: group.row.appId,
            fingerprint: group.row.fingerprint,
            message: group.row.message,
            latestVersion: group.row.version,
            platform: group.row.platform,
            count: group.count,
            firstSeenAt: group.first,
            lastSeenAt: group.last,
            latestId: group.row.id,
          }))
          .sort(
            (left, right) =>
              right.lastSeenAt.localeCompare(left.lastSeenAt) ||
              right.count - left.count,
          )
          .slice(0, filter.limit),
      };
    },

    async getCrash(crashId) {
      const row = crashes.find((entry) => entry.id === crashId);
      if (!row) throw new ApiError(404, "CRASH_NOT_FOUND");
      return row;
    },
  };

  return { store, apps, keys, crashes };
}

const SESSIONS: Record<string, V1Auth> = {
  admin: {
    userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    sessionId: "s-admin",
    role: "ADMIN",
    permissions: [],
  },
  mini: {
    userId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    sessionId: "s-mini",
    role: "USER",
    permissions: ["miniapps"],
  },
  auditor: {
    userId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    sessionId: "s-auditor",
    role: "USER",
    permissions: ["audit"],
  },
  plain: {
    userId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    sessionId: "s-plain",
    role: "USER",
    permissions: [],
  },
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
    isManager: (auth) => auth.role === "ADMIN" || auth.permissions.length > 0,
    audit: async (entry) => {
      audits.push(entry);
    },
  };
  return {
    ...memory,
    audits,
    route: createV1Router(adminRoutes(memory.store), deps),
  };
}

const call = (
  path: string,
  token?: string,
  init: { method?: string; body?: unknown } = {},
) =>
  new Request(`https://api.qchat.example${path}`, {
    method: init.method ?? "GET",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

const data = async (response: Response) => (await response.json()).data;
const error = async (response: Response) => (await response.json()).error.code;

test("only a manager with the miniapps section reaches the admin routes", async () => {
  const { route } = setup();

  assert.equal((await route(call("/api/v1/admin/apps"))).status, 401);
  assert.equal((await route(call("/api/v1/admin/apps", "plain"))).status, 403);
  assert.equal((await route(call("/api/v1/admin/apps", "auditor"))).status, 403);
  assert.equal((await route(call("/api/v1/admin/apps", "mini"))).status, 200);
  assert.equal((await route(call("/api/v1/admin/apps", "admin"))).status, 200);

  assert.equal(
    (
      await route(
        call("/api/v1/admin/apps/acme.notes/suspend", "auditor", {
          method: "POST",
          body: { reason: "policy" },
        }),
      )
    ).status,
    403,
  );
});

test("the app list filters by query and status and pages with a total", async () => {
  const { route } = setup();

  const all = await data(await route(call("/api/v1/admin/apps?limit=2", "mini")));
  assert.equal(all.total, 3);
  assert.equal(all.items.length, 2);
  assert.equal(all.limit, 2);

  const second = await data(
    await route(call("/api/v1/admin/apps?limit=2&offset=2", "mini")),
  );
  assert.equal(second.items.length, 1);

  const draft = await data(
    await route(call("/api/v1/admin/apps?status=DRAFT", "mini")),
  );
  assert.deepEqual(
    draft.items.map((row: AdminAppView) => row.appId),
    ["acme.tasks"],
  );

  const byName = await data(
    await route(call("/api/v1/admin/apps?query=chat", "mini")),
  );
  assert.deepEqual(
    byName.items.map((row: AdminAppView) => row.appId),
    ["acme.chat"],
  );

  const byDeveloper = await data(
    await route(call("/api/v1/admin/apps?query=acme", "mini")),
  );
  assert.equal(byDeveloper.total, 3);
});

test("suspending a published app records the reason and the audit row", async () => {
  const { route, audits } = setup();
  const response = await route(
    call("/api/v1/admin/apps/acme.notes/suspend", "mini", {
      method: "POST",
      body: { reason: "malware report" },
    }),
  );
  assert.equal(response.status, 200);
  const body = await data(response);
  assert.equal(body.status, "SUSPENDED");
  assert.equal(body.statusReason, "malware report");
  assert.ok(body.statusChangedAt);
  assert.deepEqual(audits, [
    { actorId: SESSIONS.mini.userId, action: "admin.app.suspend", targetId: "acme.notes" },
  ]);
});

test("suspending is refused for a draft, a suspended app and a missing app", async () => {
  const { route } = setup();
  const suspend = (appId: string) =>
    route(
      call(`/api/v1/admin/apps/${appId}/suspend`, "mini", {
        method: "POST",
        body: { reason: "policy" },
      }),
    );

  const draft = await suspend("acme.tasks");
  assert.equal(draft.status, 409);
  assert.equal(await error(draft), "APP_NOT_PUBLISHED");

  const suspended = await suspend("acme.chat");
  assert.equal(suspended.status, 409);
  assert.equal(await error(suspended), "APP_ALREADY_SUSPENDED");

  const missing = await suspend("acme.none");
  assert.equal(missing.status, 404);
  assert.equal(await error(missing), "APP_NOT_FOUND");
});

test("revoking is final and cannot be repeated", async () => {
  const { route, audits } = setup();
  const revoke = (appId: string) =>
    route(
      call(`/api/v1/admin/apps/${appId}/revoke`, "mini", {
        method: "POST",
        body: { reason: "court order" },
      }),
    );

  const first = await revoke("acme.notes");
  assert.equal(first.status, 200);
  assert.equal((await data(first)).status, "REVOKED");

  const again = await revoke("acme.notes");
  assert.equal(again.status, 409);
  assert.equal(await error(again), "APP_ALREADY_REVOKED");

  assert.equal((await revoke("acme.none")).status, 404);
  assert.deepEqual(audits.map((entry) => entry.action), ["admin.app.revoke"]);
});

test("a reason is required and unknown fields are refused", async () => {
  const { route } = setup();

  const missing = await route(
    call("/api/v1/admin/apps/acme.notes/suspend", "mini", {
      method: "POST",
      body: {},
    }),
  );
  assert.equal(missing.status, 400);
  assert.equal(await error(missing), "VALIDATION_ERROR");

  const short = await route(
    call("/api/v1/admin/apps/acme.notes/suspend", "mini", {
      method: "POST",
      body: { reason: "x" },
    }),
  );
  assert.equal(short.status, 400);

  const extra = await route(
    call("/api/v1/admin/apps/acme.notes/suspend", "mini", {
      method: "POST",
      body: { reason: "policy", status: "REVOKED" },
    }),
  );
  assert.equal(extra.status, 400);
});

test("the key list filters by status and query and never returns a secret", async () => {
  const { route } = setup();

  const active = await data(
    await route(call("/api/v1/admin/keys?status=ACTIVE", "mini")),
  );
  assert.equal(active.total, 1);
  assert.equal(active.items[0].name, "CI");
  assert.equal("secretHash" in active.items[0], false);
  assert.equal("secret" in active.items[0], false);

  const revoked = await data(
    await route(call("/api/v1/admin/keys?status=REVOKED", "mini")),
  );
  assert.equal(revoked.total, 1);
  assert.equal(revoked.items[0].revokeReason, "leaked");

  const found = await data(
    await route(call("/api/v1/admin/keys?query=qck_111", "mini")),
  );
  assert.equal(found.total, 1);
});

test("revoking a key records the reason and refuses a second attempt", async () => {
  const { route, audits } = setup();
  const id = "11111111-1111-4111-8111-111111111111";
  const revoke = () =>
    route(
      call(`/api/v1/admin/keys/${id}/revoke`, "mini", {
        method: "POST",
        body: { reason: "leaked in a gist" },
      }),
    );

  const first = await revoke();
  assert.equal(first.status, 200);
  const revoked = await data(first);
  assert.ok(revoked.revokedAt);
  assert.equal(revoked.revokeReason, "leaked in a gist");

  const again = await route(
    call(`/api/v1/admin/keys/${id}/revoke`, "mini", {
      method: "POST",
      body: { reason: "again" },
    }),
  );
  assert.equal(again.status, 409);
  assert.equal(await error(again), "KEY_ALREADY_REVOKED");

  assert.equal(
    (
      await route(
        call("/api/v1/admin/keys/99999999-9999-4999-8999-999999999999/revoke", "mini", {
          method: "POST",
          body: { reason: "missing" },
        }),
      )
    ).status,
    404,
  );
  assert.deepEqual(audits.map((entry) => entry.action), ["admin.key.revoke"]);
});

test("a key id must be a uuid", async () => {
  const { route } = setup();
  const response = await route(
    call("/api/v1/admin/keys/not-a-uuid/revoke", "mini", {
      method: "POST",
      body: { reason: "policy" },
    }),
  );
  assert.equal(response.status, 400);
  assert.equal(await error(response), "VALIDATION_ERROR");
});

test("crashes group per app and fingerprint and report the total", async () => {
  const { route } = setup();
  const body = await data(
    await route(call("/api/v1/admin/crashes?days=30", "mini")),
  );
  assert.equal(body.total, 3);
  assert.equal(body.groups.length, 2);
  const notes = body.groups.find((group: { appId: string }) => group.appId === "acme.notes");
  assert.equal(notes.count, 2);
  assert.equal(notes.latestVersion, "1.0.1");
  assert.equal(notes.message, "boom again");
  assert.equal(
    body.groups.find((group: { appId: string }) => group.appId === "acme.chat").count,
    1,
  );
});

test("the crash list narrows to one app and refuses an unknown app", async () => {
  const { route } = setup();
  const body = await data(
    await route(call("/api/v1/admin/crashes?days=30&appId=acme.chat", "mini")),
  );
  assert.equal(body.total, 1);
  assert.equal(body.groups[0].appId, "acme.chat");

  const missing = await route(
    call("/api/v1/admin/crashes?days=30&appId=acme.none", "mini"),
  );
  assert.equal(missing.status, 404);
  assert.equal(await error(missing), "APP_NOT_FOUND");
});

test("a crash report carries its stack and a bad id is a validation error", async () => {
  const { route } = setup();
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const body = await data(
    await route(call(`/api/v1/admin/crashes/${id}`, "mini")),
  );
  assert.equal(body.appId, "acme.notes");
  assert.equal(body.stack, "at notes.js:1:1");

  assert.equal(
    (await route(call("/api/v1/admin/crashes/not-a-uuid", "mini"))).status,
    400,
  );
  assert.equal(
    (
      await route(
        call("/api/v1/admin/crashes/99999999-9999-4999-8999-999999999999", "mini"),
      )
    ).status,
    404,
  );
});

test("bad list filters are validation errors", async () => {
  const { route } = setup();
  for (const query of [
    "status=UNKNOWN",
    "limit=0",
    "limit=101",
    "offset=-1",
    "unknown=1",
    "query=" + "x".repeat(65),
  ]) {
    const response = await route(call(`/api/v1/admin/apps?${query}`, "mini"));
    assert.equal(response.status, 400, query);
    assert.equal(await error(response), "VALIDATION_ERROR", query);
  }

  for (const query of ["status=PENDING", "limit=0", "unknown=1"]) {
    const response = await route(call(`/api/v1/admin/keys?${query}`, "mini"));
    assert.equal(response.status, 400, query);
  }

  for (const query of ["days=0", "days=91", "appId=Not%20Valid", "limit=101"]) {
    const response = await route(call(`/api/v1/admin/crashes?${query}`, "mini"));
    assert.equal(response.status, 400, query);
  }
});

test("a manager with only the audit section cannot read admin crash data", async () => {
  const { route } = setup();
  for (const path of ["/api/v1/admin/crashes", "/api/v1/admin/keys"]) {
    const response = await route(call(path, "auditor"));
    assert.equal(response.status, 403, path);
    assert.equal(await error(response), "FORBIDDEN", path);
  }
});
