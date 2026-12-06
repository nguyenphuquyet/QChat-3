/**
 * Prisma implementation of `BuildStore` (M9 task 5).
 *
 * The API side only creates, reads, cancels and retries jobs. Claiming and
 * finishing a job belongs to the worker, which has its own store; keeping them
 * apart means a request handler cannot accidentally mark a build successful.
 */

import { Prisma } from "@prisma/client";

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import type {
  BuildCaller,
  BuildDetailView,
  BuildStatus,
  BuildStore,
  BuildView,
} from "./store";

type BuildRow = {
  id: string;
  projectId: string;
  version: string;
  sourceRevision: number;
  status: string;
  attempts: number;
  requestedBy: string;
  cancelRequestedAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  errorCode: string;
  errorMessage: string;
  diagnostics: Prisma.JsonValue | null;
  logText: string;
  artifactKey: string;
  artifactSha256: string;
  artifactBytes: number;
  createdAt: Date;
};

function view(row: BuildRow, appId: string): BuildView {
  return {
    id: row.id,
    appId,
    projectId: row.projectId,
    version: row.version,
    sourceRevision: row.sourceRevision,
    status: row.status as BuildStatus,
    attempts: row.attempts,
    cancelRequested: row.cancelRequestedAt !== null,
    requestedBy: row.requestedBy,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    error: row.errorCode
      ? { code: row.errorCode, message: row.errorMessage }
      : null,
    artifact: row.artifactKey
      ? { sha256: row.artifactSha256, bytes: row.artifactBytes }
      : null,
  };
}

function detail(row: BuildRow, appId: string): BuildDetailView {
  return {
    ...view(row, appId),
    diagnostics: Array.isArray(row.diagnostics) ? row.diagnostics : [],
    log: row.logText,
  };
}

async function scoped(buildId: string, developerId: string) {
  const row = await db.miniAppBuild.findFirst({
    where: { id: buildId, project: { miniApp: { developerId } } },
    include: {
      project: { select: { miniApp: { select: { appId: true } } } },
    },
  });
  if (!row) throw new ApiError(404, "NOT_FOUND");
  return { row, appId: row.project.miniApp.appId };
}

export function prismaBuildStore(): BuildStore {
  return {
    async list(caller, projectId) {
      const project = await db.miniAppProject.findFirst({
        where: { id: projectId, miniApp: { developerId: caller.developerId } },
        select: { id: true, miniApp: { select: { appId: true } } },
      });
      if (!project) throw new ApiError(404, "NOT_FOUND");
      const rows = await db.miniAppBuild.findMany({
        where: { projectId: project.id },
        orderBy: { createdAt: "desc" },
      });
      return rows.map((row) => view(row, project.miniApp.appId));
    },

    async get(caller, buildId) {
      const { row, appId } = await scoped(buildId, caller.developerId);
      return detail(row, appId);
    },
  };
}
