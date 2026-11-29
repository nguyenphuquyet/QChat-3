/**
 * Prisma implementation of `CrashStore` (M9 task 11).
 *
 * The list groups by fingerprint in the database and takes the newest row per
 * fingerprint with `distinct`, so the query does not depend on how many rows a
 * single defect produced. `get` joins the app and scopes it to the caller's
 * developer account, so another account's crash is `CRASH_NOT_FOUND`.
 *
 * `pruneCrashes` is exported for the cron entry point; it is not reachable
 * over HTTP.
 */

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import { checkPackageIdentity } from "../shared/package-identity";
import { clampDays } from "../shared/query";
import {
  CRASH_GROUP_LIMIT,
  crashFingerprint,
  type CrashCaller,
  type CrashIngest,
  type CrashList,
  type CrashReporter,
  type CrashReport,
  type CrashStore,
} from "./store";

export async function pruneCrashes(before: Date): Promise<number> {
  const result = await db.miniAppCrash.deleteMany({
    where: { createdAt: { lt: before } },
  });
  return result.count;
}

async function scoped(caller: CrashCaller, appId: string) {
  const app = await db.miniApp.findFirst({
    where: { appId, developerId: caller.developerId },
    select: { id: true, appId: true },
  });
  if (!app) throw new ApiError(404, "APP_NOT_FOUND");
  return app;
}

export function prismaCrashStore(): CrashStore {
  return {
    async ingest(caller: CrashReporter, input: CrashIngest) {
      const app = await db.miniApp.findUnique({
        where: { appId: input.appId },
        select: {
          id: true,
          packages: {
            where: { version: input.version },
            select: { sha256: true },
            take: 1,
          },
        },
      });
      const miniAppId = checkPackageIdentity(
        app ? { id: app.id, package: app.packages[0] ?? null } : null,
        input.sha256,
      );
      const fingerprint = crashFingerprint(
        input.platform,
        input.message,
        input.stack,
      );

      const row = await db.miniAppCrash.create({
        data: {
          miniAppId,
          version: input.version,
          platform: input.platform,
          message: input.message,
          stack: input.stack,
          fingerprint,
          userId: caller.userId,
        },
        select: { id: true, fingerprint: true },
      });
      return row;
    },

    async list(
      caller: CrashCaller,
      appId: string,
      days: number,
    ): Promise<CrashList> {
      const app = await scoped(caller, appId);
      const window = clampDays(days);
      const since = new Date(Date.now() - window * 86_400_000);

      const groups = await db.miniAppCrash.groupBy({
        by: ["fingerprint"],
        where: { miniAppId: app.id, createdAt: { gte: since } },
        _count: { _all: true },
        _min: { createdAt: true },
        _max: { createdAt: true },
      });

      const fingerprints = groups.map((group) => group.fingerprint);
      const latest =
        fingerprints.length === 0
          ? []
          : await db.miniAppCrash.findMany({
              where: {
                miniAppId: app.id,
                fingerprint: { in: fingerprints },
              },
              orderBy: { createdAt: "desc" },
              distinct: ["fingerprint"],
              select: {
                id: true,
                fingerprint: true,
                version: true,
                platform: true,
                message: true,
                createdAt: true,
              },
            });
      const latestBy = new Map(latest.map((row) => [row.fingerprint, row]));

      const views = groups
        .map((group) => {
          const row = latestBy.get(group.fingerprint);
          return {
            fingerprint: group.fingerprint,
            message: row?.message ?? "",
            latestVersion: row?.version ?? "",
            platform: row?.platform ?? "",
            count: group._count._all,
            firstSeenAt: (group._min.createdAt ?? since).toISOString(),
            lastSeenAt: (group._max.createdAt ?? since).toISOString(),
            latestId: row?.id ?? "",
          };
        })
        .sort(
          (left, right) =>
            right.lastSeenAt.localeCompare(left.lastSeenAt) ||
            right.count - left.count,
        )
        .slice(0, CRASH_GROUP_LIMIT);

      return {
        appId: app.appId,
        since: since.toISOString(),
        days: window,
        total: groups.reduce((sum, group) => sum + group._count._all, 0),
        groups: views,
      };
    },

    async get(caller: CrashCaller, crashId: string): Promise<CrashReport> {
      const row = await db.miniAppCrash.findFirst({
        where: {
          id: crashId,
          miniApp: { developerId: caller.developerId },
        },
        select: {
          id: true,
          version: true,
          platform: true,
          message: true,
          stack: true,
          fingerprint: true,
          createdAt: true,
          miniApp: { select: { appId: true } },
        },
      });
      if (!row) throw new ApiError(404, "CRASH_NOT_FOUND");

      return {
        id: row.id,
        appId: row.miniApp.appId,
        version: row.version,
        platform: row.platform,
        message: row.message,
        stack: row.stack,
        fingerprint: row.fingerprint,
        createdAt: row.createdAt.toISOString(),
      };
    },

    prune: pruneCrashes,
  };
}
