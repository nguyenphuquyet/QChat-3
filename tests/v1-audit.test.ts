import assert from "node:assert/strict";
import test from "node:test";

import { auditRoutes } from "../apps/server/src/modules/v1/audit/routes";
import {
  AUDIT_EXPORT_LIMIT,
  AUDIT_GENESIS_HASH,
  auditHash,
  verifyChain,
  type AuditDetail,
  type AuditEntry,
  type AuditFilter,
  type AuditPage,
  type AuditRecord,
  type AuditStore,
  type AuditVerification,
  type AuditWrite,
} from "../apps/server/src/modules/v1/audit/store";
import { createV1Router } from "../apps/server/src/modules/v1/router";
import type { V1Auth, V1Deps } from "../apps/server/src/modules/v1/shared/types";
import { ApiError } from "../apps/server/src/security/errors";

process.env.WEB_ORIGIN = "https://qchat.example";

const DAY = 86_400_000;

type Stored = AuditRecord;

function memoryStore() {
  const rows: Stored[] = [];
  let seq = 0;

  const store: AuditStore = {
    async append(input: AuditWrite) {
      const entry: AuditEntry = {
        actorId: input.actorId,
        role: input.role ?? "",
        action: input.action,
        targetId: input.targetId,
        requestId: input.requestId ?? "",
        method: input.method ?? "",
        path: input.path ?? "",
        createdAt: input.createdAt ?? new Date(),
      };
      const prevHash = rows.length === 0 ? AUDIT_GENESIS_HASH : rows[rows.length - 1].hash;
      const row: Stored = {
        ...entry,
        id: crypto.randomUUID(),
        seq: ++seq,
        prevHash,
        hash: auditHash(entry, prevHash),
      };
      rows.push(row);
      return row;
    },

    async list(query: AuditFilter & { limit: number; afterSeq?: number }): Promise<AuditPage> {
      const filtered = rows
        .filter((row) => matches(row, query))
        .filter((row) => query.afterSeq === undefined || row.seq < query.afterSeq)
        .sort((left, right) => right.seq - left.seq);
      const items = filtered.slice(0, query.limit);
      return {
        items,
        nextCursor:
          filtered.length > query.limit ? String(items[items.length - 1].seq) : null,
      };
    },

    async get(id: string): Promise<AuditDetail> {
      const record = rows.find((row) => row.id === id);
      if (!record) throw new ApiError(404, "AUDIT_NOT_FOUND");
      const previous =
        rows
          .filter((row) => row.seq < record.seq)
          .sort((left, right) => right.seq - left.seq)[0] ?? null;
      return { record, previous };
    },

    async verify(limit: number): Promise<AuditVerification> {
      const window = rows.slice(-(limit + 1));
      const result = verifyChain(window);
      return {
        checked: window.length,
        intact: result.intact,
        firstBrokenSeq: result.firstBrokenSeq,
        headSeq: window.length > 0 ? window[window.length - 1].seq : null,
      };
    },

    async export(query: AuditFilter & { limit: number }) {
      return rows
        .filter((row) => matches(row, query))
        .sort((left, right) => left.seq - right.seq)
        .slice(0, query.limit);
    },
  };

  return {
    store,
    rows,
    seed: async (options: Partial<AuditWrite> & Pick<AuditWrite, "action">) =>
      store.append({
        actorId: "11111111-1111-4111-8111-111111111111",
        targetId: "app-1",
        role: "USER",
        ...options,
      }),
    remove: (seqToRemove: number) => {
      const index = rows.findIndex((row) => row.seq === seqToRemove);
      if (index >= 0) rows.splice(index, 1);
    },
  };
}

function matches(row: AuditRecord, filter: AuditFilter): boolean {
  if (filter.actorId && row.actorId !== filter.actorId) return false;
  if (filter.action && row.action !== filter.action) return false;
  if (filter.targetId && row.targetId !== filter.targetId) return false;
  if (filter.from && row.createdAt < filter.from) return false;
  if (filter.to && row.createdAt > filter.to) return false;
  return true;
}

const SESSIONS: Record<string, V1Auth> = {
  admin: {
    userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    sessionId: "s-admin",
    role: "ADMIN",
    permissions: [],
  },
  auditor: {
    userId: "11111111-1111-4111-8111-111111111111",
    sessionId: "s-auditor",
    role: "USER",
    permissions: ["audit"],
  },
  miniapps: {
    userId: "22222222-2222-4222-8222-222222222222",
    sessionId: "s-miniapps",
    role: "USER",
    permissions: ["miniapps"],
  },
  plain: {
    userId: "33333333-3333-4333-8333-333333333333",
    sessionId: "s-plain",
    role: "USER",
    permissions: [],
  },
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
    isManager: (auth) => auth.role === "ADMIN" || auth.permissions.length > 0,
    audit: async (entry, context) => {
      await memory.store.append({ ...entry, ...context });
    },
  };
  return {
    ...memory,
    route: createV1Router(auditRoutes(memory.store), deps),
  };
}

const get = (path: string, token?: string, headers: Record<string, string> = {}) =>
  new Request(`https://api.qchat.example${path}`, {
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
  });

const data = async (response: Response) => (await response.json()).data;

test("only the audit section opens the log", async () => {
  const { route } = setup();

  assert.equal((await route(get("/api/v1/audit"))).status, 401);
  assert.equal((await route(get("/api/v1/audit", "plain"))).status, 403);
  assert.equal((await route(get("/api/v1/audit", "miniapps"))).status, 403);

  const auditor = await route(get("/api/v1/audit", "auditor"));
  assert.equal(auditor.status, 200);
  assert.deepEqual(await data(auditor), {
    items: [],
    nextCursor: null,
    verification: null,
  });

  assert.equal((await route(get("/api/v1/audit", "admin"))).status, 200);
  assert.equal(
    (await route(get("/api/v1/audit/11111111-1111-4111-8111-111111111111", "miniapps"))).status,
    403,
  );
});

test("append chains every row", async () => {
  const { store, rows } = setup();
  const first = await store.append({
    actorId: SESSIONS.auditor.userId,
    action: "app.create",
    targetId: "acme.notes",
  });
  const second = await store.append({
    actorId: SESSIONS.auditor.userId,
    action: "app.update",
    targetId: "acme.notes",
  });

  assert.equal(first.seq, 1);
  assert.equal(first.prevHash, AUDIT_GENESIS_HASH);
  assert.equal(first.hash, auditHash(first, AUDIT_GENESIS_HASH));
  assert.equal(second.prevHash, first.hash);
  assert.equal(second.hash, auditHash(second, first.hash));
  assert.equal(rows.length, 2);
});

test("the list is newest first and pages by cursor", async () => {
  const { route, seed } = setup();
  for (let index = 0; index < 5; index += 1) await seed({ action: "app.update" });

  const page = await route(get("/api/v1/audit?limit=2", "auditor"));
  const body = await data(page);
  assert.deepEqual(
    body.items.map((row: AuditRecord) => row.seq),
    [5, 4],
  );
  assert.equal(body.nextCursor, "4");

  const next = await data(
    await route(get("/api/v1/audit?limit=2&after=4", "auditor")),
  );
  assert.deepEqual(
    next.items.map((row: AuditRecord) => row.seq),
    [3, 2],
  );
  assert.equal(next.nextCursor, "2");

  const last = await data(
    await route(get("/api/v1/audit?limit=2&after=2", "auditor")),
  );
  assert.deepEqual(
    last.items.map((row: AuditRecord) => row.seq),
    [1],
  );
  assert.equal(last.nextCursor, null);
});

test("filters narrow by actor, action, target and time", async () => {
  const { route, seed } = setup();
  const now = Date.now();
  await seed({ action: "app.create", targetId: "acme.one", createdAt: new Date(now - 3 * DAY) });
  await seed({ action: "app.update", targetId: "acme.one", createdAt: new Date(now - 2 * DAY) });
  await seed({
    action: "app.update",
    targetId: "acme.two",
    actorId: SESSIONS.admin.userId,
    createdAt: new Date(now - 1 * DAY),
  });

  const byAction = await data(
    await route(get("/api/v1/audit?action=app.update", "auditor")),
  );
  assert.equal(byAction.items.length, 2);

  const byTarget = await data(
    await route(get("/api/v1/audit?targetId=acme.one&action=app.update", "auditor")),
  );
  assert.equal(byTarget.items.length, 1);
  assert.equal(byTarget.items[0].targetId, "acme.one");

  const byActor = await data(
    await route(get(`/api/v1/audit?actorId=${SESSIONS.admin.userId}`, "auditor")),
  );
  assert.equal(byActor.items.length, 1);

  const from = new Date(now - 2.5 * DAY).toISOString();
  const byTime = await data(
    await route(get(`/api/v1/audit?from=${encodeURIComponent(from)}`, "auditor")),
  );
  assert.equal(byTime.items.length, 2);

  const to = new Date(now - 2.5 * DAY).toISOString();
  const before = await data(
    await route(get(`/api/v1/audit?to=${encodeURIComponent(to)}`, "auditor")),
  );
  assert.equal(before.items.length, 1);
});

test("bad filters are validation errors", async () => {
  const { route } = setup();

  for (const query of [
    "actorId=not-a-uuid",
    "action=Bad%20Action",
    "action=a",
    "limit=0",
    "limit=101",
    "after=0",
    "after=abc",
    "format=xml",
    "verify=2",
    "unknown=1",
  ]) {
    const response = await route(get(`/api/v1/audit?${query}`, "auditor"));
    assert.equal(response.status, 400, query);
    assert.equal((await response.json()).error.code, "VALIDATION_ERROR", query);
  }

  const inverted = await route(
    get(
      "/api/v1/audit?from=2026-11-29T00:00:00Z&to=2026-11-28T00:00:00Z",
      "auditor",
    ),
  );
  assert.equal(inverted.status, 400);
  assert.equal((await inverted.json()).error.code, "INVALID_RANGE");
});

test("one record reports its hash and its link", async () => {
  const { route, seed, rows } = setup();
  const first = await seed({ action: "app.create" });
  const second = await seed({ action: "app.update" });

  const firstBody = await data(
    await route(get(`/api/v1/audit/${first.id}`, "auditor")),
  );
  assert.equal(firstBody.hashValid, true);
  assert.equal(firstBody.prevHashValid, true);
  assert.equal(firstBody.record.hash, first.hash);

  const secondBody = await data(
    await route(get(`/api/v1/audit/${second.id}`, "auditor")),
  );
  assert.equal(secondBody.prevHashValid, true);
  assert.equal(secondBody.record.prevHash, rows[0].hash);

  const missing = await route(
    get("/api/v1/audit/99999999-9999-4999-8999-999999999999", "auditor"),
  );
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, "AUDIT_NOT_FOUND");

  assert.equal((await route(get("/api/v1/audit/not-a-uuid", "auditor"))).status, 400);
});

test("an edited row fails its own hash", async () => {
  const { route, seed, rows } = setup();
  const record = await seed({ action: "app.create", targetId: "acme.notes" });
  rows[0].targetId = "acme.other";

  const body = await data(await route(get(`/api/v1/audit/${record.id}`, "auditor")));
  assert.equal(body.hashValid, false);
  assert.equal(body.prevHashValid, true);
});

test("a removed row breaks the chain at the next row", async () => {
  const { route, seed, remove } = setup();
  await seed({ action: "app.create" });
  await seed({ action: "app.update" });
  await seed({ action: "app.transfer" });

  const intact = await data(await route(get("/api/v1/audit?verify=1", "auditor")));
  assert.equal(intact.verification.intact, true);
  assert.equal(intact.verification.checked, 3);
  assert.equal(intact.verification.headSeq, 3);

  remove(2);
  const broken = await data(await route(get("/api/v1/audit?verify=1", "auditor")));
  assert.equal(broken.verification.intact, false);
  assert.equal(broken.verification.firstBrokenSeq, 3);
});

test("the csv export is oldest first and quotes fields", async () => {
  const { route, seed } = setup();
  await seed({ action: "app.create", targetId: 'acme,"quoted"' });
  await seed({ action: "app.update", targetId: "acme.notes" });

  const response = await route(get("/api/v1/audit?format=csv", "auditor"));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/csv/);
  assert.match(
    response.headers.get("content-disposition") ?? "",
    /^attachment; filename="qchat-audit-.*\.csv"$/,
  );

  const text = await response.text();
  const lines = text.trimEnd().split("\r\n");
  assert.equal(
    lines[0],
    "seq,createdAt,actorId,role,action,targetId,requestId,method,path,hash,prevHash",
  );
  assert.equal(lines.length, 3);
  assert.match(lines[1], /,app\.create,"acme,""quoted""",/);
  assert.match(lines[2], /,app\.update,acme\.notes,/);
});

test("the csv export rejects paging and verify", async () => {
  const { route } = setup();

  for (const query of ["after=1", "verify=1"]) {
    const response = await route(get(`/api/v1/audit?format=csv&${query}`, "auditor"));
    assert.equal(response.status, 400, query);
    assert.equal((await response.json()).error.code, "INVALID_EXPORT");
  }
});

test("the export cap is the documented one", async () => {
  const { store } = setup();
  for (let index = 0; index < 3; index += 1)
    await store.append({ actorId: SESSIONS.auditor.userId, action: "app.update", targetId: "t" });

  const rows = await store.export({ limit: AUDIT_EXPORT_LIMIT });
  assert.equal(rows.length, 3);
  assert.equal(AUDIT_EXPORT_LIMIT, 5000);
});

test("the router fills the request id, method and path", async () => {
  const { store, rows } = setup();
  const route = createV1Router(
    [
      {
        method: "POST",
        pattern: "fake",
        access: "user",
        audit: { action: "app.create", target: () => "acme.notes" },
        handler: async () => ({ ok: true }),
      },
    ],
    {
      authenticate: async (token) => {
        const session = SESSIONS[token];
        if (!session) throw new ApiError(401, "UNAUTHORIZED");
        return session;
      },
      rateLimit: async () => {},
      isManager: () => false,
      audit: async (entry, context) => {
        await store.append({ ...entry, ...context });
      },
    },
  );

  const response = await route(
    new Request("https://api.qchat.example/api/v1/fake", {
      method: "POST",
      headers: {
        authorization: "Bearer auditor",
        "x-request-id": "request-12345",
      },
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-request-id"), "request-12345");

  assert.equal(rows.length, 1);
  assert.equal(rows[0].actorId, SESSIONS.auditor.userId);
  assert.equal(rows[0].role, "USER");
  assert.equal(rows[0].action, "app.create");
  assert.equal(rows[0].targetId, "acme.notes");
  assert.equal(rows[0].requestId, "request-12345");
  assert.equal(rows[0].method, "POST");
  assert.equal(rows[0].path, "/api/v1/fake");
});

test("a failed audit write is a hard failure", async () => {
  const route = createV1Router(
    [
      {
        method: "POST",
        pattern: "fake",
        access: "user",
        audit: { action: "app.create", target: () => "acme.notes" },
        handler: async () => ({ ok: true }),
      },
    ],
    {
      authenticate: async () => SESSIONS.auditor,
      rateLimit: async () => {},
      isManager: () => false,
      audit: async () => {
        throw new Error("database down");
      },
    },
  );

  const response = await route(
    new Request("https://api.qchat.example/api/v1/fake", {
      method: "POST",
      headers: { authorization: "Bearer auditor" },
    }),
  );
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error.code, "AUDIT_FAILED");
});

test("verifyChain reports a fork and an edited row", () => {
  const base = {
    actorId: SESSIONS.auditor.userId,
    role: "USER",
    action: "app.create",
    targetId: "t",
    requestId: "r",
    method: "POST",
    path: "/api/v1/x",
    createdAt: new Date("2026-11-29T00:00:00Z"),
  };
  const first: AuditRecord = {
    ...base,
    id: "a",
    seq: 1,
    prevHash: AUDIT_GENESIS_HASH,
    hash: auditHash(base, AUDIT_GENESIS_HASH),
  };
  const second: AuditRecord = {
    ...base,
    id: "b",
    seq: 2,
    prevHash: first.hash,
    hash: auditHash(base, first.hash),
  };

  assert.deepEqual(verifyChain([first, second]), {
    intact: true,
    firstBrokenSeq: null,
  });

  const edited = { ...second, targetId: "other" };
  assert.deepEqual(verifyChain([first, edited]), {
    intact: false,
    firstBrokenSeq: 2,
  });

  const forked = { ...second, prevHash: "f".repeat(64) };
  assert.equal(verifyChain([first, forked]).firstBrokenSeq, 2);
});
