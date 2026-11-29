/**
 * Analytics for `/api/v1` (M9 task 11).
 *
 * Ingestion is a QChat user reporting what a package did: the app is
 * identified by the signed package's `(appId, version, sha256)` (never by a
 * developer session), and the user is the session's user. The read side is a
 * developer route: every member of the account may read the app's summary,
 * and the app is scoped to that account.
 *
 * The summary is aggregated, not a dump of rows: event counts, opens per
 * version, runtime errors per code and a daily series. The window is 1–90
 * days, 30 by default.
 *
 * Retention is a server policy: rows older than `ANALYTICS_RETENTION_DAYS` are
 * deleted by `pnpm telemetry:prune` (a cron job), not by a request. Reads use
 * the same window, so the endpoint never depends on the prune having run.
 */

import type { TelemetryEvent } from "../../../../../../packages/miniapp-contracts/src/telemetry";

export const ANALYTICS_RETENTION_DAYS = 90;

/** The QChat session that reports an event. */
export type TelemetryCaller = {
  userId: string;
};

/** The developer account that reads an app's summary. */
export type AnalyticsCaller = {
  userId: string;
  developerId: string;
  role: string;
};

export type AnalyticsCallerResolver = (
  userId: string,
) => Promise<AnalyticsCaller>;

export type AnalyticsIngest = {
  appId: string;
  version: string;
  /** The package digest the host installed; the identity check. */
  sha256: string;
  event: TelemetryEvent;
  errorCode: string;
  durationMs: number;
};

export type AnalyticsSummary = {
  appId: string;
  since: string;
  days: number;
  events: { event: string; count: number }[];
  /** Opens per version; `unknown` groups an empty version string. */
  versions: { version: string; opens: number }[];
  errors: { errorCode: string; count: number; lastSeenAt: string }[];
  daily: { date: string; opens: number; events: number }[];
};

export interface AnalyticsStore {
  ingest(caller: TelemetryCaller, input: AnalyticsIngest): Promise<void>;
  summary(
    caller: AnalyticsCaller,
    appId: string,
    days: number,
  ): Promise<AnalyticsSummary>;
  /** Delete rows created before `before`; returns the number removed. */
  prune(before: Date): Promise<number>;
}
