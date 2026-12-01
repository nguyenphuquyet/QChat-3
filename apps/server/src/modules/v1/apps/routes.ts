import { z } from "zod";

import { isAppId } from "../../../../../../packages/miniapp-contracts/src/validate";
import { validateDeclaredPermissions } from "../../../../../../packages/miniapp-contracts/src/permissions";
import { ApiError } from "../../../security/errors";
import type { V1Route } from "../shared/types";
import type { AppStore, CallerResolver } from "./store";

const appId = z
  .string()
  .trim()
  .refine((value) => isAppId(value), "appId is invalid");

const url = z.union([z.url(), z.literal("")]);
const category = z
  .string()
  .trim()
  .regex(/^[a-z0-9-]{1,32}$/);

const createBody = z
  .object({
    appId,
    name: z.string().trim().min(1).max(64),
    description: z.string().trim().max(512).default(""),
    iconUrl: url.default(""),
    category: category.default("utilities"),
    requestedPermissions: z.array(z.string()).max(20).default([]),
  })
  .strict();

const patchBody = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    description: z.string().trim().max(512).optional(),
    iconUrl: url.optional(),
    category: category.optional(),
    supportUrl: url.optional(),
    privacyUrl: url.optional(),
    contactEmail: z.union([z.email(), z.literal("")]).optional(),
  })
  .strict();

const transferBody = z.object({ email: z.email() }).strict();

/**
 * App routes for `/api/v1` (M9 task 4).
 *
 * Every member of the developer account may read its apps. Creating and
 * editing require a non-VIEWER role; transferring requires the OWNER. `appId`
 * is immutable and `status` is never accepted from a developer: publication,
 * suspension and revocation have their own tasks. The store repeats the role
 * check before a write.
 */
export function appRoutes(
  store: AppStore,
  resolve: CallerResolver,
): V1Route[] {
  const caller = (userId: string) => resolve(userId);

  return [
    {
      method: "GET",
      pattern: "apps",
      access: "user",
      handler: async (ctx) => ({
        items: await store.list(await caller(ctx.auth!.userId)),
      }),
    },
    {
      method: "POST",
      pattern: "apps",
      access: "user",
      audit: {
        action: "app.create",
        target: (ctx) => String((ctx.body as { appId?: string }).appId ?? ""),
      },
      handler: async (ctx) => {
        const body = createBody.parse(ctx.body);
        const permissions = validateDeclaredPermissions(body.requestedPermissions);
        if (!permissions.ok) throw new ApiError(400, "UNKNOWN_PERMISSION");
        return store.create(await caller(ctx.auth!.userId), {
          appId: body.appId,
          name: body.name,
          description: body.description,
          iconUrl: body.iconUrl,
          category: body.category,
          requestedPermissions: permissions.permissions,
        });
      },
    },
    {
      method: "GET",
      pattern: "apps/:appId",
      access: "user",
      handler: async (ctx) =>
        store.get(await caller(ctx.auth!.userId), ctx.params.appId),
    },
    {
      method: "PATCH",
      pattern: "apps/:appId",
      access: "user",
      audit: {
        action: "app.update",
        target: (ctx) => ctx.params.appId,
      },
      handler: async (ctx) => {
        const body = patchBody.parse(ctx.body);
        if (Object.keys(body).length === 0)
          throw new ApiError(400, "NOTHING_TO_UPDATE");
        return store.update(
          await caller(ctx.auth!.userId),
          ctx.params.appId,
          body,
        );
      },
    },
    {
      method: "DELETE",
      pattern: "apps/:appId",
      access: "user",
      audit: {
        action: "app.delete",
        target: (ctx) => ctx.params.appId,
      },
      handler: async (ctx) =>
        store.remove(await caller(ctx.auth!.userId), ctx.params.appId),
    },
    {
      method: "POST",
      pattern: "apps/:appId/transfer",
      access: "user",
      audit: {
        action: "app.transfer",
        target: (ctx) => ctx.params.appId,
      },
      handler: async (ctx) => {
        const body = transferBody.parse(ctx.body);
        return store.transfer(
          await caller(ctx.auth!.userId),
          ctx.params.appId,
          body.email,
        );
      },
    },
  ];
}
