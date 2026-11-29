/**
 * Wires the `/api/v1` router to the server's real services (ADR 007).
 *
 * This is the only file that knows PostgreSQL, Redis and the session key; the
 * router and every domain module receive them through `V1Deps`, which is what
 * makes the routing rules testable without infrastructure.
 */

import { authenticate } from "../../security/auth";
import { isManager } from "../../security/permissions";
import { rateLimit } from "../../security/rate-limit";
import { prismaAuditStore } from "./audit/prisma-store";
import { createV1Router } from "./router";
import { v1Routes } from "./routes";

const auditStore = prismaAuditStore();

const route = createV1Router(v1Routes, {
  authenticate,
  rateLimit,
  isManager: (auth) =>
    isManager({ role: auth.role, permissions: auth.permissions }),
  audit: async (entry, context) => {
    await auditStore.append({ ...entry, ...context });
  },
});

/** Entry point called from `src/services/api.ts` for `/api/v1/*`. */
export function handleV1(request: Request): Promise<Response> {
  return route(request);
}
