/**
 * Package routes for `/api/v1` (M9 task 6).
 *
 *   GET /api/v1/builds/:id/package   the package a build produced
 *   GET /api/v1/packages/:id         one package by id
 *
 * Both return metadata and a short-lived signed download. A build that has not
 * succeeded (or belongs to another account) is `PACKAGE_NOT_FOUND`: the response
 * does not reveal whether the build exists.
 */

import { z } from "zod";

import { ApiError } from "../../../security/errors";
import type { V1Context, V1Route } from "../shared/types";
import type {
  PackageCallerResolver,
  PackageLocationResolver,
  PackageRecord,
  PackageStore,
} from "./store";

const id = z.uuid();

export function packageRoutes(
  store: PackageStore,
  resolve: PackageCallerResolver,
  location: PackageLocationResolver,
): V1Route[] {
  const caller = (ctx: V1Context) => resolve(ctx.auth!.userId);

  const present = async (record: PackageRecord, ctx: V1Context) => {
    const { storageKey, ...view } = record;
    const download = await location(storageKey, ctx.url.origin);
    return { ...view, download };
  };

  return [
    {
      method: "GET",
      pattern: "builds/:id/package",
      access: "user",
      handler: async (ctx) => {
        const record = await store.byBuild(
          await caller(ctx),
          id.parse(ctx.params.id),
        );
        if (!record) throw new ApiError(404, "PACKAGE_NOT_FOUND");
        return present(record, ctx);
      },
    },
    {
      method: "GET",
      pattern: "packages/:id",
      access: "user",
      handler: async (ctx) =>
        present(await store.get(await caller(ctx), id.parse(ctx.params.id)), ctx),
    },
  ];
}
