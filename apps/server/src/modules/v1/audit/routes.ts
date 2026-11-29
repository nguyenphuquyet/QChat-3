/**
 * Audit routes for `/api/v1` (M9 task 12).
 *
 *   GET /api/v1/audit       query the append-only log, or export it as CSV
 *   GET /api/v1/audit/:id   one record with its chain checks
 *
 * Both routes are operator routes: a session with the `audit` management
 * section (`canManage(auth, "audit")`). The router's `operator` access only
 * proves the caller manages *some* section, so the handler checks the exact
 * one and answers `403 FORBIDDEN` otherwise.
 *
 * `format=csv` is the export. It is the same route, not a new one: the route
 * map lists exactly two audit routes, and adding a third would be an unmapped
 * surface. The export is capped at `AUDIT_EXPORT_LIMIT` rows and ordered
 * oldest first so a reader can follow the chain.
 *
 * `verify=1` adds a chain check to the page: the newest 1,000 rows are
 * recomputed and the first broken `seq` is reported. A single record's
 * `hashValid` and `prevHashValid` are always returned.
 */

import { z } from "zod";

import { canManage } from "../../../security/permissions";
import { ApiError } from "../../../security/errors";
import type { V1Context, V1Route } from "../shared/types";
import { queryObject } from "../shared/query";
import {
  AUDIT_EXPORT_LIMIT,
  AUDIT_GENESIS_HASH,
  AUDIT_PAGE,
  AUDIT_VERIFY_LIMIT,
  auditCsv,
  auditHash,
  type AuditStore,
} from "./store";

const actionName = /^[a-z][a-z0-9.-]{2,63}$/;

const listQuery = z
  .object({
    actorId: z.uuid().optional(),
    action: z.string().trim().regex(actionName).optional(),
    targetId: z.string().trim().min(1).max(128).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    limit: z.coerce
      .number()
      .int()
      .min(AUDIT_PAGE.min)
      .max(AUDIT_PAGE.max)
      .default(AUDIT_PAGE.default),
    /** `seq` of the last row of the previous page. */
    after: z.coerce.number().int().positive().optional(),
    format: z.enum(["json", "csv"]).default("json"),
    verify: z.enum(["0", "1"]).default("0"),
  })
  .strict();

const recordId = z.uuid();

function requireAuditSection(ctx: V1Context): void {
  const auth = ctx.auth!;
  if (!canManage({ role: auth.role, permissions: auth.permissions }, "audit"))
    throw new ApiError(403, "FORBIDDEN");
}

function csvResponse(ctx: V1Context, body: string): Response {
  const headers = new Headers({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="qchat-audit-${new Date()
      .toISOString()
      .replace(/[:.]/g, "-")}.csv"`,
    "Cache-Control": "no-store",
    "X-Request-Id": ctx.requestId,
  });
  const origin = ctx.headers.get("origin");
  if (origin && process.env.WEB_ORIGIN === origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Expose-Headers", "Content-Disposition, X-Request-Id");
  }
  return new Response(body, { status: 200, headers });
}

export function auditRoutes(store: AuditStore): V1Route[] {
  return [
    {
      method: "GET",
      pattern: "audit",
      access: "operator",
      limit: 60,
      handler: async (ctx) => {
        requireAuditSection(ctx);
        const query = listQuery.parse(queryObject(ctx.url));
        if (query.from && query.to && query.from > query.to)
          throw new ApiError(400, "INVALID_RANGE");

        const filter = {
          actorId: query.actorId,
          action: query.action,
          targetId: query.targetId,
          from: query.from,
          to: query.to,
        };

        if (query.format === "csv") {
          if (query.after !== undefined || query.verify === "1")
            throw new ApiError(400, "INVALID_EXPORT");
          const rows = await store.export({
            ...filter,
            limit: AUDIT_EXPORT_LIMIT,
          });
          return csvResponse(ctx, auditCsv(rows));
        }

        const page = await store.list({
          ...filter,
          limit: query.limit,
          afterSeq: query.after,
        });
        return {
          items: page.items,
          nextCursor: page.nextCursor,
          verification:
            query.verify === "1"
              ? await store.verify(AUDIT_VERIFY_LIMIT)
              : null,
        };
      },
    },
    {
      method: "GET",
      pattern: "audit/:id",
      access: "operator",
      limit: 60,
      handler: async (ctx) => {
        requireAuditSection(ctx);
        const detail = await store.get(recordId.parse(ctx.params.id));
        const { record, previous } = detail;
        return {
          record,
          hashValid: record.hash === auditHash(record, record.prevHash),
          prevHashValid:
            record.prevHash === (previous?.hash ?? AUDIT_GENESIS_HASH),
        };
      },
    },
  ];
}
