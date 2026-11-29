/**
 * Prisma implementation of `ProjectStore`.
 *
 * Every read is scoped through `MiniApp.developerId`, so another account's
 * project is a 404 and its existence is never confirmed. The object port is
 * injected: the module does not know whether the archive lands on S3 or on the
 * filesystem, and the route tests use an in-memory store instead.
 */

import { randomUUID } from "node:crypto";

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import {
  requireProjectWriter,
  sourceStorageKey,
  type ProjectCaller,
  type ProjectInput,
  type ProjectPatch,
  type ProjectStore,
  type ProjectView,
  type SourceUpload,
} from "./store";

export type ProjectObjects = {
  put(key: string, bytes: Buffer): Promise<void>;
  remove(key: string): Promise<void>;
};

type ProjectRow = {
  id: string;
  miniAppId: string;
  name: string;
  slug: string;
  description: string;
  storageKey: string;
  sourceSha256: string;
  sourceBytes: number;
  sourceRevision: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
};

function view(row: ProjectRow, appId: string): ProjectView {
  return {
    id: row.id,
    appId,
    name: row.name,
    slug: row.slug,
    description: row.description,
    source:
      row.sourceRevision > 0
        ? {
            revision: row.sourceRevision,
            sha256: row.sourceSha256,
            bytes: row.sourceBytes,
          }
        : null,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function scoped(projectId: string, developerId: string) {
  const row = await db.miniAppProject.findFirst({
    where: { id: projectId, miniApp: { developerId } },
    include: { miniApp: { select: { appId: true } } },
  });
  if (!row) throw new ApiError(404, "NOT_FOUND");
  return { row, appId: row.miniApp.appId };
}

async function ownedAppId(appId: string, developerId: string) {
  const app = await db.miniApp.findFirst({
    where: { appId, developerId },
    select: { id: true },
  });
  if (!app) throw new ApiError(404, "NOT_FOUND");
  return app.id;
}

export function prismaProjectStore(objects: ProjectObjects): ProjectStore {
  const discard = async (key: string) => {
    if (!key) return;
    try {
      await objects.remove(key);
    } catch (error) {
      // The row is already the authority; an orphaned object is cleaned up by
      // the storage sweep, not by failing a request that already committed.
      console.error("Mini App source cleanup failed", {
        type: error instanceof Error ? error.name : "Unknown",
      });
    }
  };

  return {
    async list(caller, appId) {
      const miniAppId = await ownedAppId(appId, caller.developerId);
      const rows = await db.miniAppProject.findMany({
        where: { miniAppId },
        orderBy: { updatedAt: "desc" },
      });
      return rows.map((row) => view(row, appId));
    },

    async create(caller: ProjectCaller, appId, input: ProjectInput) {
      requireProjectWriter(caller);
      const miniAppId = await ownedAppId(appId, caller.developerId);
      const row = await db.miniAppProject.create({
        data: {
          miniAppId,
          name: input.name,
          slug: input.slug,
          description: input.description,
          createdBy: caller.userId,
        },
      });
      return view(row, appId);
    },

    async get(caller, projectId) {
      const { row, appId } = await scoped(projectId, caller.developerId);
      return view(row, appId);
    },

    async update(caller, projectId, patch: ProjectPatch) {
      requireProjectWriter(caller);
      await scoped(projectId, caller.developerId);
      const row = await db.miniAppProject.update({
        where: { id: projectId },
        data: patch,
        include: { miniApp: { select: { appId: true } } },
      });
      return view(row, row.miniApp.appId);
    },

    async remove(caller, projectId) {
      requireProjectWriter(caller);
      const { row } = await scoped(projectId, caller.developerId);
      const builds = await db.miniAppBuild.count({ where: { projectId: row.id } });
      if (builds > 0) throw new ApiError(409, "PROJECT_HAS_BUILDS");
      await db.miniAppProject.delete({ where: { id: row.id } });
      await discard(row.storageKey);
    },

    async putSource(caller, projectId, upload: SourceUpload) {
      requireProjectWriter(caller);
      const { row, appId } = await scoped(projectId, caller.developerId);
      const revision = row.sourceRevision + 1;
      const key = sourceStorageKey(
        appId,
        row.id,
        revision,
        randomUUID().replaceAll("-", "").slice(0, 8),
      );

      // Write the new object before the row so a crash leaves an orphan, never
      // a row that points at a missing archive.
      await objects.put(key, upload.bytes);
      const updated = await db.miniAppProject.updateMany({
        where: { id: row.id, sourceRevision: row.sourceRevision },
        data: {
          storageKey: key,
          sourceSha256: upload.sha256,
          sourceBytes: upload.bytes.length,
          sourceRevision: revision,
        },
      });
      if (updated.count === 0) {
        await discard(key);
        throw new ApiError(409, "SOURCE_CONFLICT");
      }
      if (row.storageKey && row.storageKey !== key) await discard(row.storageKey);

      const next = await db.miniAppProject.findUniqueOrThrow({
        where: { id: row.id },
      });
      return view(next, appId);
    },
  };
}
