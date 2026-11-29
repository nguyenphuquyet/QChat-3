/**
 * Analytics routes for `/api/v1` (M9 task 11).
 *
 *   POST /api/v1/analytics/events          ingest one event
 *   GET  /api/v1/apps/:appId/analytics     aggregated summary for an app
 *
 * Ingestion is a QChat session reporting a package identity; it is not a
 * developer route and it is not audited (the volume would bury the audit log,
 * and task 12 audits developer and operator mutations). The read route is
 * developer-scoped: every member may read, and another account's app is
 * `APP_NOT_FOUND`.
 */

import { z } from "zod";

import {
  MAX_TELEMETRY_DURATION_MS,
  MAX_TELEMETRY_ERROR_CODE,
  MAX_TELEMETRY_VERSION_LENGTH,
  TELEMETRY_EVENTS,
} from "../../../../../../packages/miniapp-contracts/src/telemetry";
import { isAppId, isSha256 } from "../../../../../../packages/miniapp-contracts/src/validate";
import type { V1Route } from "../shared/types";
import { daysFrom } from "../shared/query";
import type { AnalyticsCallerResolver, AnalyticsStore } from "./store";

const appId = z
  .string()
  .trim()
  .refine((value) => isAppId(value), "appId is invalid");

const ingestBody = z
  .object({
    appId,
    version: z.string().trim().min(1).max(MAX_TELEMETRY_VERSION_LENGTH),
    sha256: z.string().refine((value) => isSha256(value), "sha256 is invalid"),
    event: z.enum(TELEMETRY_EVENTS),
    errorCode: z.string().trim().max(MAX_TELEMETRY_ERROR_CODE).default(""),
    durationMs: z
      .number()
      .int()
      .min(0)
      .max(MAX_TELEMETRY_DURATION_MS)
      .default(0),
  })
  .strict();

export function analyticsRoutes(
  store: AnalyticsStore,
  resolve: AnalyticsCallerResolver,
): V1Route[] {
  const caller = (userId: string) => resolve(userId);

  return [
    {
      method: "POST",
      pattern: "analytics/events",
      access: "user",
      limit: 120,
      handler: async (ctx) => {
        const body = ingestBody.parse(ctx.body);
        await store.ingest({ userId: ctx.auth!.userId }, body);
        return { ok: true };
      },
    },
    {
      method: "GET",
      pattern: "apps/:appId/analytics",
      access: "user",
      limit: 60,
      handler: async (ctx) =>
        store.summary(
          await caller(ctx.auth!.userId),
          appId.parse(ctx.params.appId),
          daysFrom(ctx.url),
        ),
    },
  ];
}
