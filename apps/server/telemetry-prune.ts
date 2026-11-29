/**
 * Telemetry retention job (M9 task 11, ADR 033).
 *
 * Deletes analytics rows older than `ANALYTICS_RETENTION_DAYS` and crash rows
 * older than `CRASH_RETENTION_DAYS`. It is a cron entry point, not an HTTP
 * route:
 *
 *   pnpm --filter @qchat/server telemetry:prune
 *
 * The read routes apply the same window, so the endpoint is correct even if
 * the job has not run yet.
 */

import { db } from "./src/services/db";
import { ANALYTICS_RETENTION_DAYS } from "./src/modules/v1/analytics/store";
import { pruneAnalytics } from "./src/modules/v1/analytics/prisma-store";
import { CRASH_RETENTION_DAYS } from "./src/modules/v1/crashes/store";
import { pruneCrashes } from "./src/modules/v1/crashes/prisma-store";
import { retentionCutoff } from "./src/modules/v1/shared/retention";

async function main() {
  const now = new Date();
  const analyticsBefore = retentionCutoff(now, ANALYTICS_RETENTION_DAYS);
  const crashBefore = retentionCutoff(now, CRASH_RETENTION_DAYS);

  const [analytics, crashes] = await Promise.all([
    pruneAnalytics(analyticsBefore),
    pruneCrashes(crashBefore),
  ]);

  console.log(
    JSON.stringify({
      analyticsBefore: analyticsBefore.toISOString(),
      crashBefore: crashBefore.toISOString(),
      analytics,
      crashes,
    }),
  );
}

main()
  .catch((error) => {
    console.error("telemetry prune: fatal", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect().catch(() => {}));
