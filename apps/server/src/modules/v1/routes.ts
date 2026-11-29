/**
 * The `/api/v1` routes that exist today.
 *
 * M9 task 2 adds only the service descriptor and the versioned health probe;
 * every domain route is added by its own task. A route is never registered
 * before its handler is real, so an unimplemented path is a 404, not a stub.
 */

import { redis } from "../../security/rate-limit";
import { db } from "../../services/db";
import { developerAuthRoutes } from "./auth";
import { prismaDeveloperAuth } from "./auth-store";
import { developerProfileRoutes } from "./developers/profile";
import { prismaDeveloperStore } from "./developers/prisma-store";
import { developerTeamRoutes } from "./developers/team";
import type { V1Route } from "./shared/types";

export const v1Routes: readonly V1Route[] = [
  {
    method: "GET",
    pattern: "",
    access: "public",
    handler: async () => ({
      name: "qchat-miniapp-platform",
      api: "v1",
      runtime: "nodejs",
      specification: "QChat Mini App Platform V8.7",
    }),
  },
  {
    method: "GET",
    pattern: "health",
    access: "public",
    limit: 60,
    handler: async () => {
      await db.$queryRaw`SELECT 1`;
      await redis.ping();
      return { ok: true };
    },
  },
  ...developerAuthRoutes(prismaDeveloperAuth, prismaDeveloperStore),
  ...developerProfileRoutes(prismaDeveloperStore),
  ...developerTeamRoutes(prismaDeveloperStore),
];
