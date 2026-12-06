/**
 * Build history for `/api/v1` (M9 task 5, Slice 6 cutover).
 *
 * The IDE no longer asks the server to compile: it uploads a finished WeChat
 * bundle through `PUT /projects/:id/bundle`, and that route writes the
 * `SUCCEEDED` build row in the same transaction as its package and version
 * state. These routes are the read side of those rows; there is no create,
 * cancel or retry endpoint, and no worker.
 */

import { z } from "zod";

import type { V1Context, V1Route } from "../shared/types";
import type { BuildCallerResolver, BuildStore } from "./store";

const buildId = z.uuid();
const projectId = z.uuid();

export function buildRoutes(
  store: BuildStore,
  resolve: BuildCallerResolver,
): V1Route[] {
  const caller = (ctx: V1Context) => resolve(ctx.auth!.userId);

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
      method: "GET",
      pattern: "builds/:id",
      access: "user",
      handler: async (ctx) =>
        store.get(await caller(ctx), buildId.parse(ctx.params.id)),
    },
  ];
}
