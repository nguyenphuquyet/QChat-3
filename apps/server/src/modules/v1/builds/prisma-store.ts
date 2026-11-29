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
import {
  canRetryBuild,
  MAX_BUILD_ATTEMPTS,
  type BuildCaller,
  type BuildDetailView,
  type BuildInput,
  type BuildStatus,
  type BuildStore,
  type BuildView,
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

async function reread(buildId: string) {
  return db.miniAppBuild.findUniqueOrThrow({
    where: { id: buildId },
    include: {
      project: { select: { miniApp: { select: { appId: true } } } },
    },
  });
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

    async create(caller, projectId, input: BuildInput) {
      const project = await db.miniAppProject.findFirst({
        where: { id: projectId, miniApp: { developerId: caller.developerId } },
        include: { miniApp: { select: { appId: true, status: true } } },
      });
      if (!project) throw new ApiError(404, "NOT_FOUND");
      if (project.miniApp.status === "REVOKED")
        throw new ApiError(409, "APP_REVOKED");
      if (project.sourceRevision === 0)
        throw new ApiError(409, "SOURCE_REQUIRED");

      try {
        const row = await db.miniAppBuild.create({
          data: {
            miniAppId: project.miniAppId,
            projectId: project.id,
            version: input.version,
            sourceRevision: project.sourceRevision,
            requestedBy: caller.userId,
          },
        });
        return view(row, project.miniApp.appId);
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          throw new ApiError(409, "VERSION_EXISTS");
        throw error;
      }
    },

    async get(caller, buildId) {
      const { row, appId } = await scoped(buildId, caller.developerId);
      return detail(row, appId);
    },

    async cancel(caller, buildId) {
      const { row } = await scoped(buildId, caller.developerId);
      if (row.status === "QUEUED") {
        const cancelled = await db.miniAppBuild.updateMany({
          where: { id: row.id, status: "QUEUED" },
          data: { status: "CANCELLED", finishedAt: new Date() },
        });
        // The worker claimed it between the read and the write; fall through to
        // the running path instead of reporting a cancel that did not happen.
        if (cancelled.count === 0) {
          const next = await reread(buildId);
          if (next.status !== "RUNNING")
            throw new ApiError(409, "BUILD_STATE_CHANGED");
          await db.miniAppBuild.update({
            where: { id: row.id },
            data: { cancelRequestedAt: new Date() },
          });
        }
      } else if (row.status === "RUNNING") {
        await db.miniAppBuild.update({
          where: { id: row.id },
          data: { cancelRequestedAt: new Date() },
        });
      } else {
        throw new ApiError(409, "BUILD_FINISHED");
      }
      const next = await reread(buildId);
      return view(next, next.project.miniApp.appId);
    },

    async retry(caller, buildId) {
      const { row } = await scoped(buildId, caller.developerId);
      if (!canRetryBuild(row.status as BuildStatus, row.attempts)) {
        if (row.attempts >= MAX_BUILD_ATTEMPTS)
          throw new ApiError(409, "BUILD_ATTEMPTS_EXHAUSTED");
        throw new ApiError(409, "BUILD_NOT_RETRYABLE");
      }
      const requeued = await db.miniAppBuild.updateMany({
        where: { id: row.id, status: row.status, attempts: row.attempts },
        data: {
          status: "QUEUED",
          errorCode: "",
          errorMessage: "",
          diagnostics: Prisma.DbNull,
          finishedAt: null,
          cancelRequestedAt: null,
        },
      });
      if (requeued.count === 0) throw new ApiError(409, "BUILD_STATE_CHANGED");
      const next = await reread(buildId);
      return view(next, next.project.miniApp.appId);
    },

    async queueFailed(caller, buildId) {
      await db.miniAppBuild.updateMany({
        where: {
          id: buildId,
          status: "QUEUED",
          project: { miniApp: { developerId: caller.developerId } },
        },
        data: {
          status: "FAILED",
          errorCode: "QUEUE_UNAVAILABLE",
          finishedAt: new Date(),
        },
      });
    },
  };
}
