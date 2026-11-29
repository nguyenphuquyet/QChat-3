import { z } from "zod";

import { ApiError } from "../../../security/errors";
import type { V1Route } from "../shared/types";
import type { DeveloperStore } from "./store";

const profilePatch = z
  .object({
    displayName: z.string().trim().min(1).max(60).optional(),
    contactEmail: z.union([z.email(), z.literal("")]).optional(),
    website: z.union([z.url(), z.literal("")]).optional(),
    country: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/)
      .transform((value) => value.toUpperCase())
      .optional(),
  })
  .strict();

/**
 * `GET/PATCH /developers/me`.
 *
 * Reading creates the account on first access, so a new developer has an
 * identity before creating an app. Only OWNER and ADMIN may edit it; the store
 * enforces that rule for every caller, including the web app.
 */
export function developerProfileRoutes(store: DeveloperStore): V1Route[] {
  return [
    {
      method: "GET",
      pattern: "developers/me",
      access: "user",
      handler: async (ctx) => store.ensure(ctx.auth!.userId, ""),
    },
    {
      method: "PATCH",
      pattern: "developers/me",
      access: "user",
      audit: {
        action: "developer.profile.update",
        target: (ctx) => ctx.auth!.userId,
      },
      handler: async (ctx) => {
        const body = profilePatch.parse(ctx.body);
        if (Object.keys(body).length === 0)
          throw new ApiError(400, "NOTHING_TO_UPDATE");
        return store.update(ctx.auth!.userId, body);
      },
    },
  ];
}
