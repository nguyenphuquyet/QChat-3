/**
 * Crash routes for `/api/v1` (M9 task 11).
 *
 *   POST /api/v1/crashes                    ingest one crash
 *   GET  /api/v1/apps/:appId/crashes        grouped crashes for an app
 *   GET  /api/v1/crashes/:id                one report with its stack
 *
 * Ingestion is a QChat session reporting a package identity, not a developer
 * route and not an audited mutation. The reads are developer-scoped; another
 * account's app or crash is the same not-found answer as a missing one.
 */

import { z } from "zod";

import {
  MAX_CRASH_MESSAGE,
  MAX_CRASH_PLATFORM,
  MAX_CRASH_STACK,
  MAX_TELEMETRY_VERSION_LENGTH,
} from "../../../../../../packages/miniapp-contracts/src/telemetry";
import { isAppId, isSha256 } from "../../../../../../packages/miniapp-contracts/src/validate";
import type { V1Route } from "../shared/types";
import { daysFrom } from "../shared/query";
import type { CrashCallerResolver, CrashStore } from "./store";

const appId = z
  .string()
  .trim()
  .refine((value) => isAppId(value), "appId is invalid");

const crashBody = z
  .object({
    appId,
    version: z.string().trim().min(1).max(MAX_TELEMETRY_VERSION_LENGTH),
    sha256: z.string().refine((value) => isSha256(value), "sha256 is invalid"),
    platform: z.string().trim().max(MAX_CRASH_PLATFORM).default(""),
    message: z.string().trim().min(1).max(MAX_CRASH_MESSAGE),
    stack: z.string().max(MAX_CRASH_STACK).default(""),
  })
  .strict();

const crashId = z.uuid();

export function crashRoutes(
  store: CrashStore,
  resolve: CrashCallerResolver,
): V1Route[] {
  const caller = (userId: string) => resolve(userId);

  return [
    {
      method: "POST",
      pattern: "crashes",
      access: "user",
      limit: 60,
      handler: async (ctx) => {
        const body = crashBody.parse(ctx.body);
        return store.ingest({ userId: ctx.auth!.userId }, body);
      },
    },
    {
      method: "GET",
      pattern: "apps/:appId/crashes",
      access: "user",
      limit: 60,
      handler: async (ctx) =>
        store.list(
          await caller(ctx.auth!.userId),
          appId.parse(ctx.params.appId),
          daysFrom(ctx.url),
        ),
    },
    {
      method: "GET",
      pattern: "crashes/:id",
      access: "user",
      limit: 60,
      handler: async (ctx) =>
        store.get(
          await caller(ctx.auth!.userId),
          crashId.parse(ctx.params.id),
        ),
    },
  ];
}
