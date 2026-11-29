/**
 * Compatibility routes for `/api/v1` (M9 task 10).
 *
 *   GET /api/v1/compatibility                  the runtime-version matrix
 *   GET /api/v1/compatibility/:runtimeVersion  does this host version match?
 *
 * Both are public: a host checks compatibility before it has a user session,
 * and the answer carries no user or app data. A version that exists but is not
 * the current one is a successful answer with `supported: false`; only a
 * malformed version is a validation error.
 */

import { z } from "zod";

import { isSemver } from "../../../../../../packages/miniapp-contracts/src/validate";
import type { V1Route } from "../shared/types";
import type { CompatibilityStore } from "./store";

const runtimeVersion = z
  .string()
  .trim()
  .refine(isSemver, "runtimeVersion must be semver");

export function compatibilityRoutes(store: CompatibilityStore): V1Route[] {
  return [
    {
      method: "GET",
      pattern: "compatibility",
      access: "public",
      limit: 60,
      handler: async () => store.matrix(),
    },
    {
      method: "GET",
      pattern: "compatibility/:runtimeVersion",
      access: "public",
      limit: 60,
      handler: async (ctx) =>
        store.resolve(runtimeVersion.parse(ctx.params.runtimeVersion)),
    },
  ];
}
