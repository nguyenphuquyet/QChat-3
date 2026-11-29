/**
 * Prisma implementation of `AnalyticsStore` (M9 task 11).
 *
 * The identity check runs before the insert: a report whose package does not
 * exist, or whose digest differs from the stored package, is refused. The
 * summary is aggregated in the database (grouped counts plus a daily series)
 * rather than by loading every row.
 *
 * `pruneAnalytics` is exported for the cron entry point; it is not reachable
 * over HTTP.
 */

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import { checkPackageIdentity } from "../shared/package-identity";
import { clampDays } from "../shared/query";
import {
  type AnalyticsCaller,
  type AnalyticsIngest,
  type AnalyticsStore,
  type AnalyticsSummary,
  type TelemetryCaller,
} from "./store";

type DailyRow = { day: Date; opens: bigint; events: bigint };

export async function pruneAnalytics(before: Date): Promise<number> {
  const result = await db.miniAppAnalyticsEvent.deleteMany({
    where: { createdAt: { lt: before } },
  });
  return result.count;
}

export function prismaAnalyticsStore(): AnalyticsStore {
  return {
    async ingest(caller: TelemetryCaller, input: AnalyticsIngest) {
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

      await db.miniAppAnalyticsEvent.create({
        data: {
          miniAppId,
          version: input.version,
          event: input.event,
          errorCode: input.errorCode,
          durationMs: input.durationMs,
          userId: caller.userId,
        },
      });
    },

    async summary(
      caller: AnalyticsCaller,
      appId: string,
      days: number,
    ): Promise<AnalyticsSummary> {
      const app = await db.miniApp.findFirst({
        where: { appId, developerId: caller.developerId },
        select: { id: true, appId: true },
      });
      if (!app) throw new ApiError(404, "APP_NOT_FOUND");

      const window = clampDays(days);
      const since = new Date(Date.now() - window * 86_400_000);

      const [events, versions, errors, daily] = await Promise.all([
        db.miniAppAnalyticsEvent.groupBy({
          by: ["event"],
          where: { miniAppId: app.id, createdAt: { gte: since } },
          _count: { _all: true },
        }),
        db.miniAppAnalyticsEvent.groupBy({
          by: ["version"],
          where: {
            miniAppId: app.id,
            event: "open",
            createdAt: { gte: since },
          },
          _count: { _all: true },
        }),
        db.miniAppAnalyticsEvent.groupBy({
          by: ["errorCode"],
          where: {
            miniAppId: app.id,
            event: "runtime_error",
            errorCode: { not: "" },
            createdAt: { gte: since },
          },
          _count: { _all: true },
          _max: { createdAt: true },
        }),
        db.$queryRaw<DailyRow[]>`
          SELECT date_trunc('day', "createdAt") AS "day",
                 COUNT(*) FILTER (WHERE "event" = 'open') AS "opens",
                 COUNT(*) AS "events"
          FROM "MiniAppAnalyticsEvent"
          WHERE "miniAppId" = ${app.id}::uuid
            AND "createdAt" >= ${since}
          GROUP BY 1
          ORDER BY 1
        `,
      ]);

      return {
        appId: app.appId,
        since: since.toISOString(),
        days: window,
        events: events
          .map((row) => ({ event: row.event, count: row._count._all }))
          .sort((left, right) =>
            right.count === left.count
              ? left.event.localeCompare(right.event)
              : right.count - left.count,
          ),
        versions: versions
          .map((row) => ({
            version: row.version || "unknown",
            opens: row._count._all,
          }))
          .sort((left, right) => right.opens - left.opens),
        errors: errors
          .map((row) => ({
            errorCode: row.errorCode,
            count: row._count._all,
            lastSeenAt: (row._max.createdAt ?? since).toISOString(),
          }))
          .sort((left, right) => right.count - left.count),
        daily: daily.map((row) => ({
          date: row.day.toISOString().slice(0, 10),
          opens: Number(row.opens),
          events: Number(row.events),
        })),
      };
    },

    prune: pruneAnalytics,
  };
}
