/**
 * Version routes for `/api/v1` (M9 task 8).
 *
 *   GET   /api/v1/apps/:appId/versions
 *   GET   /api/v1/versions/:id
 *   PATCH /api/v1/versions/:id
 *
 * A version is created by a successful build, never by a route: there is no
 * `POST /versions` and no review step. `PATCH` may change the release notes or
 * revoke the version, once. A revocation needs a reason, because it is the only
 * record of why users lost that version.
 */

import { z } from "zod";

import type { V1Context, V1Route } from "../shared/types";
import type { VersionCallerResolver, VersionStore } from "./store";

const versionId = z.uuid();

const patchBody = z
  .object({
    releaseNotes: z.string().trim().max(2000).optional(),
    status: z.literal("REVOKED").optional(),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .refine(
    (value) => value.releaseNotes !== undefined || value.status !== undefined,
    "nothing to update",
  )
  .refine(
    (value) => value.reason === undefined || value.status === "REVOKED",
    "reason requires a revocation",
  )
  .refine(
    (value) => value.status !== "REVOKED" || value.reason !== undefined,
    "a revocation needs a reason",
  );

export function versionRoutes(
  store: VersionStore,
  resolve: VersionCallerResolver,
): V1Route[] {
  const caller = (ctx: V1Context) => resolve(ctx.auth!.userId);

  return [
    {
      method: "GET",
      pattern: "apps/:appId/versions",
      access: "user",
      handler: async (ctx) => ({
        items: await store.list(await caller(ctx), ctx.params.appId),
      }),
    },
    {
      method: "GET",
      pattern: "versions/:id",
      access: "user",
      handler: async (ctx) =>
        store.get(await caller(ctx), versionId.parse(ctx.params.id)),
    },
    {
      method: "PATCH",
      pattern: "versions/:id",
      access: "user",
      audit: {
        action: "version.update",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        const id = versionId.parse(ctx.params.id);
        const body = patchBody.parse(ctx.body);
        return store.update(await caller(ctx), id, {
          releaseNotes: body.releaseNotes,
          status: body.status,
          reason: body.reason,
        });
      },
    },
  ];
}
