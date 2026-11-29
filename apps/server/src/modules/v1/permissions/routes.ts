/**
 * Permission routes for `/api/v1` (M9 task 10).
 *
 *   GET  /api/v1/permissions/catalog        the contract catalog (public)
 *   GET  /api/v1/apps/:appId/permissions    declared vs released permissions
 *   POST /api/v1/apps/:appId/permissions    replace the next build's declaration
 *
 * The catalog is static contract data with no app or user state, so it is
 * public. The app routes need a QChat session and a membership check on the
 * app; a VIEWER may read but not write. A declaration change affects the next
 * build only — a published package is immutable (ADR 028).
 */

import { z } from "zod";

import { isAppId } from "../../../../../../packages/miniapp-contracts/src/validate";
import { validateDeclaredPermissions } from "../../../../../../packages/miniapp-contracts/src/permissions";
import { ApiError } from "../../../security/errors";
import type { V1Route } from "../shared/types";
import type { PermissionCallerResolver, PermissionStore } from "./store";

const appId = z
  .string()
  .trim()
  .refine((value) => isAppId(value), "appId is invalid");

/** The same 20-permission ceiling the app create route applies. */
const replaceBody = z
  .object({ permissions: z.array(z.string()).max(20) })
  .strict();

export function permissionRoutes(
  store: PermissionStore,
  resolve: PermissionCallerResolver,
): V1Route[] {
  const caller = (userId: string) => resolve(userId);

  return [
    {
      method: "GET",
      pattern: "permissions/catalog",
      access: "public",
      limit: 60,
      handler: async () => store.catalog(),
    },
    {
      method: "GET",
      pattern: "apps/:appId/permissions",
      access: "user",
      handler: async (ctx) =>
        store.get(
          await caller(ctx.auth!.userId),
          appId.parse(ctx.params.appId),
        ),
    },
    {
      method: "POST",
      pattern: "apps/:appId/permissions",
      access: "user",
      audit: {
        action: "app.permissions.update",
        target: (ctx) => ctx.params.appId,
      },
      handler: async (ctx) => {
        const body = replaceBody.parse(ctx.body);
        const declared = validateDeclaredPermissions(body.permissions);
        if (!declared.ok) throw new ApiError(400, "UNKNOWN_PERMISSION");
        return store.replace(
          await caller(ctx.auth!.userId),
          appId.parse(ctx.params.appId),
          declared.permissions,
        );
      },
    },
  ];
}
