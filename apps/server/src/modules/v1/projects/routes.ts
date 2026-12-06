/**
 * Project routes for `/api/v1` (M9 task 4).
 *
 * A project belongs to an app and holds its private source. Every member of
 * the owning developer account may read; creating, editing, deleting and
 * uploading source need a non-VIEWER role, and the store repeats the check
 * before a write.
 *
 * `PUT /projects/:id/source` is the only binary route: one `application/zip`
 * body, at most 8 MB, validated structurally before it is stored. The full
 * manifest contract is checked by the compiler in task 5, where the contracts
 * package is importable outside the Next build.
 */

import { z } from "zod";

import { isSemver } from "../../../../../../packages/miniapp-contracts/src/validate";
import { ApiError } from "../../../security/errors";
import {
  BundleError,
  inspectBundle,
  MAX_BUNDLE_BYTES,
} from "../../../services/miniapp-bundle";
import { inspectSource, SourceError } from "../../../services/miniapp-source";
import type { V1Context, V1Route } from "../shared/types";
import {
  PROJECT_SLUG,
  type ProjectCallerResolver,
  type ProjectStore,
} from "./store";

const MAX_SOURCE_BYTES = 8 * 1024 * 1024;

const projectId = z.uuid();
const slug = z.string().trim().regex(PROJECT_SLUG, "slug is invalid");

const createBody = z
  .object({
    name: z.string().trim().min(1).max(64),
    slug,
    description: z.string().trim().max(512).default(""),
  })
  .strict();

const patchBody = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    description: z.string().trim().max(512).optional(),
  })
  .strict();

export function projectRoutes(
  store: ProjectStore,
  resolve: ProjectCallerResolver,
): V1Route[] {
  const caller = async (ctx: V1Context) => resolve(ctx.auth!.userId);

  return [
    {
      method: "GET",
      pattern: "apps/:appId/projects",
      access: "user",
      handler: async (ctx) => ({
        items: await store.list(await caller(ctx), ctx.params.appId),
      }),
    },
    {
      method: "POST",
      pattern: "apps/:appId/projects",
      access: "user",
      audit: {
        action: "project.create",
        target: (ctx) => ctx.params.appId,
      },
      handler: async (ctx) => {
        const body = createBody.parse(ctx.body);
        return store.create(await caller(ctx), ctx.params.appId, body);
      },
    },
    {
      method: "GET",
      pattern: "projects/:id",
      access: "user",
      handler: async (ctx) =>
        store.get(await caller(ctx), projectId.parse(ctx.params.id)),
    },
    {
      method: "PATCH",
      pattern: "projects/:id",
      access: "user",
      audit: {
        action: "project.update",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        const id = projectId.parse(ctx.params.id);
        const body = patchBody.parse(ctx.body);
        if (Object.keys(body).length === 0)
          throw new ApiError(400, "NOTHING_TO_UPDATE");
        return store.update(await caller(ctx), id, body);
      },
    },
    {
      method: "DELETE",
      pattern: "projects/:id",
      access: "user",
      audit: {
        action: "project.delete",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        await store.remove(await caller(ctx), projectId.parse(ctx.params.id));
        return { deleted: true };
      },
    },
    {
      method: "PUT",
      pattern: "projects/:id/source",
      access: "user",
      // An upload is a few MB; keep it well under the default request budget.
      limit: 30,
      body: {
        kind: "binary",
        mediaType: "application/zip",
        maxBytes: MAX_SOURCE_BYTES,
      },
      audit: {
        action: "project.source",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        const id = projectId.parse(ctx.params.id);
        const bytes = ctx.body;
        if (!Buffer.isBuffer(bytes)) throw new ApiError(400, "BODY_REQUIRED");
        let sha256: string;
        try {
          sha256 = inspectSource(bytes).sha256;
        } catch (error) {
          if (error instanceof SourceError) throw new ApiError(400, error.code);
          throw error;
        }
        return store.putSource(await caller(ctx), id, { bytes, sha256 });
      },
    },
    {
      method: "PUT",
      pattern: "projects/:id/bundle",
      access: "user",
      // A compiled bundle is larger than source but still bounded.
      limit: 30,
      body: {
        kind: "binary",
        mediaType: "application/zip",
        maxBytes: MAX_BUNDLE_BYTES,
      },
      audit: {
        action: "project.bundle",
        target: (ctx) => ctx.params.id,
      },
      handler: async (ctx) => {
        const id = projectId.parse(ctx.params.id);
        const bytes = ctx.body;
        if (!Buffer.isBuffer(bytes)) throw new ApiError(400, "BODY_REQUIRED");
        let bundle;
        try {
          bundle = inspectBundle(bytes);
        } catch (error) {
          if (error instanceof BundleError) throw new ApiError(400, error.code);
          throw error;
        }
        // The IDE embeds the version it is publishing. Requiring it here keeps
        // the package/version rows meaningful: an untagged upload has nothing
        // to publish.
        if (!isSemver(bundle.version))
          throw new ApiError(400, "BUNDLE_VERSION_REQUIRED");
        return store.putBundle(await caller(ctx), id, {
          bytes,
          sha256: bundle.sha256,
          version: bundle.version,
          manifest: bundle.manifest,
          appId: bundle.appId ?? "",
          name: bundle.name ?? "",
          baseLibVersion: bundle.baseLibVersion,
        });
      },
    },
  ];
}
