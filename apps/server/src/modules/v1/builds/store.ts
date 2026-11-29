/**
 * Builds for `/api/v1` (M9 task 5).
 *
 * A build is a compile job, not a compile: the API pins a project revision and
 * a version, writes a `QUEUED` row and enqueues its id. A separate worker
 * process claims it, compiles with `packages/miniapp-compiler`, stores the
 * `.qxpkg` and reports the result. The API process never compiles, so a hostile
 * source tree cannot exhaust the request workers.
 *
 * Statuses:
 *
 *   QUEUED ──claim──▶ RUNNING ──▶ SUCCEEDED
 *      │                 │
 *      │                 └──▶ FAILED
 *      └──cancel──▶ CANCELLED
 *
 * `FAILED` and `CANCELLED` may be retried (back to `QUEUED`) until
 * `MAX_BUILD_ATTEMPTS` claims have been spent. `SUCCEEDED` is final.
 */

export const BUILD_STATUSES = [
  "QUEUED",
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
] as const;
export type BuildStatus = (typeof BUILD_STATUSES)[number];

const BUILD_TRANSITIONS: Record<BuildStatus, readonly BuildStatus[]> = {
  QUEUED: ["RUNNING", "CANCELLED"],
  RUNNING: ["SUCCEEDED", "FAILED", "CANCELLED"],
  SUCCEEDED: [],
  FAILED: ["QUEUED"],
  CANCELLED: ["QUEUED"],
};

export const canTransitionBuildStatus = (from: BuildStatus, to: BuildStatus) =>
  from !== to && BUILD_TRANSITIONS[from].includes(to);

export const isBuildStatus = (value: string): value is BuildStatus =>
  (BUILD_STATUSES as readonly string[]).includes(value);

/** A claim is an attempt; three is enough for a transient failure and stops a
 * poisoned source tree from looping forever. */
export const MAX_BUILD_ATTEMPTS = 3;

export const canRetryBuild = (status: BuildStatus, attempts: number) =>
  (status === "FAILED" || status === "CANCELLED") &&
  attempts < MAX_BUILD_ATTEMPTS;

/** The caller's developer account, role and user id. Defined here, not
 * imported from the project module, so the two domain modules stay
 * independent (ADR 007). */
export type BuildCaller = {
  userId: string;
  developerId: string;
  role: string;
};

export type BuildCallerResolver = (userId: string) => Promise<BuildCaller>;

export type BuildView = {
  id: string;
  appId: string;
  projectId: string;
  version: string;
  sourceRevision: number;
  status: BuildStatus;
  attempts: number;
  /** Set while a running build has been asked to stop. */
  cancelRequested: boolean;
  requestedBy: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: { code: string; message: string } | null;
  artifact: { sha256: string; bytes: number } | null;
};

export type BuildDetailView = BuildView & {
  diagnostics: unknown[];
  log: string;
};

export type BuildInput = {
  version: string;
};

export interface BuildStore {
  list(caller: BuildCaller, projectId: string): Promise<BuildView[]>;
  create(
    caller: BuildCaller,
    projectId: string,
    input: BuildInput,
  ): Promise<BuildView>;
  get(caller: BuildCaller, buildId: string): Promise<BuildDetailView>;
  /** QUEUED becomes CANCELLED; RUNNING only records the request. */
  cancel(caller: BuildCaller, buildId: string): Promise<BuildView>;
  retry(caller: BuildCaller, buildId: string): Promise<BuildView>;
  /** The queue refused the id; record it instead of returning a lie. */
  queueFailed(caller: BuildCaller, buildId: string): Promise<void>;
}
