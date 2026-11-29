/**
 * The worker's view of a build row (ADR 027).
 *
 * The API store can create, cancel and retry. This store can only claim,
 * finish and sweep, and every write is guarded by the status it expects, so a
 * late worker can never overwrite a row another worker (or a cancel) already
 * moved.
 */

import { Prisma } from "@prisma/client";

import { db } from "../src/services/db";

export type WorkerJob = {
  id: string;
  /** The app's database id, for the package row. */
  miniAppId: string;
  appId: string;
  name: string;
  version: string;
  /** Where the pinned revision's archive lives; `""` when none was uploaded. */
  sourceKey: string;
  permissions: string[];
  attempts: number;
  appRevoked: boolean;
};

export type BuildSuccess = {
  miniAppId: string;
  version: string;
  artifactKey: string;
  sha256: string;
  bytes: number;
  keyId: string;
  /** The signed manifest, stored verbatim on the package. */
  manifest: unknown;
  log: string;
  diagnostics: unknown[];
};

export type BuildFailure = {
  code: string;
  message: string;
  log: string;
  diagnostics: unknown[];
};

export interface WorkerBuildStore {
  /** QUEUED → RUNNING and one attempt spent. False when another claim won. */
  claim(buildId: string): Promise<boolean>;
  load(buildId: string): Promise<WorkerJob | null>;
  cancelRequested(buildId: string): Promise<boolean>;
  succeed(buildId: string, result: BuildSuccess): Promise<boolean>;
  fail(buildId: string, result: BuildFailure): Promise<boolean>;
  cancel(buildId: string, log: string): Promise<boolean>;
  /** Ids that are still QUEUED but have not been touched since `before`; the
   * caller re-enqueues them. */
  staleQueued(before: Date): Promise<string[]>;
  /** RUNNING rows whose worker is gone; marked FAILED so they can be retried. */
  staleRunning(before: Date): Promise<number>;
}

function diagnostics(value: unknown[]): Prisma.InputJsonValue {
  return value.slice(0, 200) as Prisma.InputJsonValue;
}

export function prismaWorkerStore(): WorkerBuildStore {
  return {
    async claim(buildId) {
      const claimed = await db.miniAppBuild.updateMany({
        where: { id: buildId, status: "QUEUED" },
        data: {
          status: "RUNNING",
          attempts: { increment: 1 },
          startedAt: new Date(),
          finishedAt: null,
        },
      });
      return claimed.count === 1;
    },

    async load(buildId) {
      const row = await db.miniAppBuild.findUnique({
        where: { id: buildId },
        include: {
          project: {
            select: {
              storageKey: true,
              miniApp: {
                select: {
                  appId: true,
                  name: true,
                  status: true,
                  requestedPermissions: true,
                },
              },
            },
          },
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        miniAppId: row.miniAppId,
        appId: row.project.miniApp.appId,
        name: row.project.miniApp.name,
        version: row.version,
        sourceKey: row.project.storageKey,
        permissions: row.project.miniApp.requestedPermissions,
        attempts: row.attempts,
        appRevoked: row.project.miniApp.status === "REVOKED",
      };
    },

    async cancelRequested(buildId) {
      const row = await db.miniAppBuild.findUnique({
        where: { id: buildId },
        select: { cancelRequestedAt: true },
      });
      return row?.cancelRequestedAt != null;
    },

    async succeed(buildId, result) {
      return db.$transaction(async (tx) => {
        const done = await tx.miniAppBuild.updateMany({
          where: { id: buildId, status: "RUNNING" },
          data: {
            status: "SUCCEEDED",
            finishedAt: new Date(),
            artifactKey: result.artifactKey,
            artifactSha256: result.sha256,
            artifactBytes: result.bytes,
            logText: result.log,
            diagnostics: diagnostics(result.diagnostics),
            errorCode: "",
            errorMessage: "",
          },
        });
        if (done.count !== 1) return false;
        // The package is written in the same transaction as the success, so a
        // build can never be SUCCEEDED without its immutable record. A package
        // that already exists is left untouched: it is immutable.
        const existing = await tx.miniAppPackage.findUnique({
          where: { buildId },
          select: { id: true },
        });
        const packageId =
          existing?.id ??
          (
            await tx.miniAppPackage.create({
              data: {
                miniAppId: result.miniAppId,
                buildId,
                version: result.version,
                storageKey: result.artifactKey,
                sha256: result.sha256,
                bytes: result.bytes,
                keyId: result.keyId,
                manifest: result.manifest as Prisma.InputJsonValue,
              },
            })
          ).id;
        // A successful build publishes its version immediately (ADR 030): there
        // is no review record and no DRAFT state. The state row is written in
        // the same transaction as the package, so a package can never exist
        // without one. A retry re-uses the row; `REVOKED` is never undone.
        await tx.miniAppVersionState.upsert({
          where: { packageId },
          create: {
            packageId,
            miniAppId: result.miniAppId,
            version: result.version,
          },
          update: {},
        });
        return true;
      });
    },

    async fail(buildId, result) {
      const done = await db.miniAppBuild.updateMany({
        where: { id: buildId, status: "RUNNING" },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          errorCode: result.code,
          errorMessage: result.message,
          logText: result.log,
          diagnostics: diagnostics(result.diagnostics),
        },
      });
      return done.count === 1;
    },

    async cancel(buildId, log) {
      const done = await db.miniAppBuild.updateMany({
        where: { id: buildId, status: "RUNNING" },
        data: { status: "CANCELLED", finishedAt: new Date(), logText: log },
      });
      return done.count === 1;
    },

    async staleQueued(before) {
      const rows = await db.miniAppBuild.findMany({
        where: { status: "QUEUED", updatedAt: { lt: before } },
        select: { id: true },
        take: 100,
      });
      const ids: string[] = [];
      for (const row of rows) {
        // Touch the row only if nobody else moved it, so two sweepers cannot
        // both re-enqueue the same id on every pass.
        const touched = await db.miniAppBuild.updateMany({
          where: { id: row.id, status: "QUEUED", updatedAt: { lt: before } },
          data: { updatedAt: new Date() },
        });
        if (touched.count === 1) ids.push(row.id);
      }
      return ids;
    },

    async staleRunning(before) {
      const lost = await db.miniAppBuild.updateMany({
        where: { status: "RUNNING", startedAt: { lt: before } },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          errorCode: "WORKER_LOST",
          errorMessage: "The worker running this build stopped responding.",
        },
      });
      return lost.count;
    },
  };
}
