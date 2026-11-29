/**
 * Channel release routes for `/api/v1` (M9 task 8).
 *
 *   GET  /api/v1/apps/:appId/releases
 *   POST /api/v1/apps/:appId/releases
 *   POST /api/v1/releases/:id/rollback
 *
 * Publishing names a version and a channel. `rolloutPercent` below 100 keeps
 * the channel's previous version serving the rest of the users, and
 * `expectedUpdatedAt` turns a concurrent publish into `RELEASE_CONFLICT`
 * instead of a silent overwrite. A rollback takes no version: it promotes the
 * release's own previous version to full rollout.
 */

import { z } from "zod";

import type { V1Context, V1Route } from "../shared/types";
import {
  RELEASE_CHANNELS,
  type ReleaseCallerResolver,
  type ReleaseStore,
} from "./store";

const releaseId = z.uuid();

const publishBody = z
  .object({
    channel: z.enum(RELEASE_CHANNELS),
    versionId: z.uuid(),
    rolloutPercent: z.number().int().min(1).max(100).optional(),
    /** The `updatedAt` the caller last saw, in canonical ISO form. */
    expectedUpdatedAt: z.iso.datetime().optional(),
    note: z.string().trim().max(500).default(""),
  })
  .strict();

const rollbackBody = z
  .object({ note: z.string().trim().max(500).default("") })
  .strict();

export function releaseRoutes(
  store: ReleaseStore,
  resolve: ReleaseCallerResolver,
): V1Route[] {
  const caller = (ctx: V1Context) => resolve(ctx.auth!.userId);

  return [
    {
      method: "GET",
      pattern: "apps/:appId/releases",
      access: "user",
      handler: async (ctx) => store.list(await caller(ctx), ctx.params.appId),
    },
    {
      method: "POST",
      pattern: "apps/:appId/releases",
      access: "user",
      // Publishing changes what users run; keep the budget small.
      limit: 60,
      audit: {
        action: "release.publish",
        target: (ctx) => ctx.params.appId,
      },
      handler: async (ctx) => {
        const body = publishBody.parse(ctx.body);
        return store.publish(await caller(ctx), ctx.params.appId, body);
      },
    },
    {
      method: "POST",
      pattern: "releases/:id/rollback",
      access: "user",
      limit: 60,
      audit: {
        action: "release.rollback",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        const id = releaseId.parse(ctx.params.id);
        const body = rollbackBody.parse(ctx.body ?? {});
        return store.rollback(await caller(ctx), id, body.note);
      },
    },
  ];
}
