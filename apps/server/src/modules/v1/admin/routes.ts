/**
 * Operator routes for `/api/v1` (M9 task 14).
 *
 *   GET  /api/v1/admin/apps
 *   POST /api/v1/admin/apps/:appId/suspend
 *   POST /api/v1/admin/apps/:appId/revoke
 *   GET  /api/v1/admin/keys
 *   POST /api/v1/admin/keys/:id/revoke
 *   GET  /api/v1/admin/crashes
 *   GET  /api/v1/admin/crashes/:id
 *
 * All are `operator` routes, and every handler also requires the `miniapps`
 * section: a manager who only holds `audit` or `reports` must not be able to
 * suspend an app. Audit search stays on `GET /audit` with the `audit` section.
 *
 * The route map lists the three mutations; the four reads are the minimum an
 * operator page needs to find the app, key or crash it acts on, because the
 * developer reads are scoped to the caller's own account (ADR 036).
 *
 * A status change carries a required reason. It is stored on the row, so the
 * developer sees why the app stopped, and the router writes the matching audit
 * row (`admin.app.suspend`, `admin.app.revoke`, `admin.key.revoke`).
 */

import { z } from "zod";

import { canManage } from "../../../security/permissions";
import { ApiError } from "../../../security/errors";
import { isAppId } from "../../../../../../packages/miniapp-contracts/src/validate";
import { APP_STATUSES } from "../shared/app-status";
import { daysQuery, queryObject } from "../shared/query";
import type { V1Context, V1Route } from "../shared/types";
import type { AdminStore } from "./store";

const appId = z
  .string()
  .trim()
  .refine((value) => isAppId(value), "appId is invalid");

const reason = z.string().trim().min(3).max(500);

const suspendBody = z.object({ reason }).strict();
const revokeBody = z.object({ reason }).strict();

const appListQuery = z
  .object({
    query: z.string().trim().max(64).optional(),
    status: z.enum(APP_STATUSES).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();

const keyListQuery = z
  .object({
    query: z.string().trim().max(64).optional(),
    status: z.enum(["ACTIVE", "REVOKED"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();

const crashListQuery = z
  .object({
    appId: appId.optional(),
    days: daysQuery,
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const crashId = z.uuid();

function requireMiniApps(ctx: V1Context) {
  if (!canManage(ctx.auth!, "miniapps")) throw new ApiError(403, "FORBIDDEN");
}

export function adminRoutes(store: AdminStore): V1Route[] {
  return [
    {
      method: "GET",
      pattern: "admin/apps",
      access: "operator",
      limit: 120,
      handler: async (ctx) => {
        requireMiniApps(ctx);
        return store.listApps(appListQuery.parse(queryObject(ctx.url)));
      },
    },
    {
      method: "POST",
      pattern: "admin/apps/:appId/suspend",
      access: "operator",
      limit: 30,
      audit: {
        action: "admin.app.suspend",
        target: (ctx) => ctx.params.appId,
      },
      handler: async (ctx) => {
        requireMiniApps(ctx);
        const id = appId.parse(ctx.params.appId);
        const body = suspendBody.parse(ctx.body);
        return store.suspendApp(id, body.reason);
      },
    },
    {
      method: "POST",
      pattern: "admin/apps/:appId/revoke",
      access: "operator",
      limit: 30,
      audit: {
        action: "admin.app.revoke",
        target: (ctx) => ctx.params.appId,
      },
      handler: async (ctx) => {
        requireMiniApps(ctx);
        const id = appId.parse(ctx.params.appId);
        const body = revokeBody.parse(ctx.body);
        return store.revokeApp(id, body.reason);
      },
    },
    {
      method: "GET",
      pattern: "admin/keys",
      access: "operator",
      limit: 120,
      handler: async (ctx) => {
        requireMiniApps(ctx);
        return store.listKeys(keyListQuery.parse(queryObject(ctx.url)));
      },
    },
    {
      method: "POST",
      pattern: "admin/keys/:id/revoke",
      access: "operator",
      limit: 30,
      audit: {
        action: "admin.key.revoke",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        requireMiniApps(ctx);
        const id = z.uuid().parse(ctx.params.id);
        const body = revokeBody.parse(ctx.body);
        return store.revokeKey(id, body.reason);
      },
    },
    {
      method: "GET",
      pattern: "admin/crashes",
      access: "operator",
      limit: 60,
      handler: async (ctx) => {
        requireMiniApps(ctx);
        return store.listCrashes(crashListQuery.parse(queryObject(ctx.url)));
      },
    },
    {
      method: "GET",
      pattern: "admin/crashes/:id",
      access: "operator",
      limit: 60,
      handler: async (ctx) => {
        requireMiniApps(ctx);
        return store.getCrash(crashId.parse(ctx.params.id));
      },
    },
  ];
}
