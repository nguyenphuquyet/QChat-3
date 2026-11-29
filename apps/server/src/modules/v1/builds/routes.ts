/**
 * Build routes for `/api/v1` (M9 task 5).
 *
 * The API never compiles. It writes a job, enqueues its id, and reports what
 * the worker did. `POST /projects/:id/builds` pins the project's current source
 * revision; a retry re-uses the row so `attempts` stays honest. If Redis is
 * unavailable the build is recorded as `QUEUE_UNAVAILABLE` and the request
 * fails with 503 — never a `QUEUED` row that nothing will pick up.
 */

import { z } from "zod";

import { isSemver } from "../../../../../../packages/miniapp-contracts/src/validate";
import { ApiError } from "../../../security/errors";
import type { V1Context, V1Route } from "../shared/types";
import type { BuildCaller, BuildCallerResolver, BuildStore } from "./store";
import type { BuildQueue } from "./queue";

const buildId = z.uuid();
const projectId = z.uuid();
const version = z
  .string()
  .trim()
  .refine((value) => isSemver(value), "version is invalid");

const createBody = z.object({ version }).strict();

export function buildRoutes(
  store: BuildStore,
  queue: BuildQueue,
  resolve: BuildCallerResolver,
): V1Route[] {
  const caller = (ctx: V1Context) => resolve(ctx.auth!.userId);

  const enqueue = async (id: string, who: BuildCaller) => {
    try {
      await queue.enqueue(id);
    } catch (error) {
      console.error("Mini App build enqueue failed", {
        type: error instanceof Error ? error.name : "Unknown",
      });
      await store.queueFailed(who, id).catch(() => {});
      throw new ApiError(503, "QUEUE_UNAVAILABLE");
    }
  };

  return [
    {
      method: "GET",
      pattern: "projects/:id/builds",
      access: "user",
      handler: async (ctx) => ({
        items: await store.list(
          await caller(ctx),
          projectId.parse(ctx.params.id),
        ),
      }),
    },
    {
      method: "POST",
      pattern: "projects/:id/builds",
      access: "user",
      // A build compiles a whole source tree; keep the budget small.
      limit: 20,
      audit: {
        action: "build.create",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        const id = projectId.parse(ctx.params.id);
        const body = createBody.parse(ctx.body);
        const who = await caller(ctx);
        const build = await store.create(who, id, { version: body.version });
        await enqueue(build.id, who);
        return build;
      },
    },
    {
      method: "GET",
      pattern: "builds/:id",
      access: "user",
      handler: async (ctx) =>
        store.get(await caller(ctx), buildId.parse(ctx.params.id)),
    },
    {
      method: "POST",
      pattern: "builds/:id/cancel",
      access: "user",
      audit: {
        action: "build.cancel",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) =>
        store.cancel(await caller(ctx), buildId.parse(ctx.params.id)),
    },
    {
      method: "POST",
      pattern: "builds/:id/retry",
      access: "user",
      limit: 20,
      audit: {
        action: "build.retry",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        const id = buildId.parse(ctx.params.id);
        const who = await caller(ctx);
        const build = await store.retry(who, id);
        await enqueue(build.id, who);
        return build;
      },
    },
  ];
}
