/**
 * Store routes for `/api/v1` (M9 task 9).
 *
 *   GET /api/v1/store/apps                    published apps with a stable release
 *   GET /api/v1/store/apps/:appId             detail, permissions, compatibility
 *   GET /api/v1/store/apps/:appId/download    signed package for this user's cohort
 *
 * A QChat session is required, not a developer session. There is no write route:
 * the store is a projection of apps, versions and releases.
 */

import { z } from "zod";

import { isAppId } from "../../../../../../packages/miniapp-contracts/src/validate";
import type { V1Context, V1Route } from "../shared/types";
import type { StoreStore } from "./store";

const appId = z.string().refine(isAppId, "appId is invalid");

export function storeRoutes(store: StoreStore): V1Route[] {
  return [
    {
      method: "GET",
      pattern: "store/apps",
      access: "user",
      handler: async () => ({ items: await store.list() }),
    },
    {
      method: "GET",
      pattern: "store/apps/:appId",
      access: "user",
      handler: async (ctx: V1Context) =>
        store.detail(appId.parse(ctx.params.appId), ctx.auth!.userId),
    },
    {
      method: "GET",
      pattern: "store/apps/:appId/download",
      access: "user",
      // A download hands out a signed URL; keep the budget modest.
      limit: 60,
      handler: async (ctx: V1Context) =>
        store.download(
          appId.parse(ctx.params.appId),
          ctx.auth!.userId,
          ctx.url.origin,
        ),
    },
  ];
}
