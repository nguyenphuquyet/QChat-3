/**
 * Crash reports for `/api/v1` (M9 task 11).
 *
 * A crash is the same package-identity report as an analytics event, with a
 * message and a stack. The server computes a fingerprint from the platform,
 * the message and the first stack frame so the same defect groups together
 * even when line numbers move; a client-supplied fingerprint is never trusted.
 *
 * Ingestion is a QChat session; the read side is developer-scoped (every
 * member may read the app, another account's app is `APP_NOT_FOUND`). The
 * reporting user id is stored but not returned, so a crash list does not leak
 * a user identity to the whole team.
 *
 * Retention: `pnpm telemetry:prune` deletes rows older than
 * `CRASH_RETENTION_DAYS`; the read window is 1–90 days.
 */

import { createHash } from "node:crypto";

export const CRASH_RETENTION_DAYS = 180;

/** Groups per page; the newest 50 fingerprints. */
export const CRASH_GROUP_LIMIT = 50;

/** The QChat session that reports a crash. */
export type CrashReporter = {
  userId: string;
};

/** The developer account that reads an app's crashes. */
export type CrashCaller = {
  userId: string;
  developerId: string;
  role: string;
};

export type CrashCallerResolver = (userId: string) => Promise<CrashCaller>;

export type CrashIngest = {
  appId: string;
  version: string;
  sha256: string;
  platform: string;
  message: string;
  stack: string;
};

export type CrashReport = {
  id: string;
  appId: string;
  version: string;
  platform: string;
  message: string;
  stack: string;
  fingerprint: string;
  createdAt: string;
};

export type CrashGroup = {
  fingerprint: string;
  message: string;
  latestVersion: string;
  platform: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  latestId: string;
};

export type CrashList = {
  appId: string;
  since: string;
  days: number;
  total: number;
  groups: CrashGroup[];
};

export interface CrashStore {
  ingest(
    caller: CrashReporter,
    input: CrashIngest,
  ): Promise<{ id: string; fingerprint: string }>;
  list(caller: CrashCaller, appId: string, days: number): Promise<CrashList>;
  get(caller: CrashCaller, crashId: string): Promise<CrashReport>;
  /** Delete rows created before `before`; returns the number removed. */
  prune(before: Date): Promise<number>;
}

/**
 * Stable grouping key. The first `at ...` frame wins; a trailing `:line:col`
 * is dropped so a moved line does not create a new group.
 */
export function crashFingerprint(
  platform: string,
  message: string,
  stack: string,
): string {
  const lines = stack
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const frame = lines.find((line) => line.startsWith("at ")) ?? lines[0] ?? "";
  // Drop `:line:col` at the end, including when it sits before `)`.
  const normalized = frame.replace(/(:\d+){1,2}(\)?)$/, "$2");
  return createHash("sha256")
    .update(`${platform.trim()}\n${message.trim()}\n${normalized}`)
    .digest("hex");
}
