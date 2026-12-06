/**
 * Builds for `/api/v1` (M9 task 5, read-only after the Slice 6 cutover).
 *
 * The IDE compiles a Mini Program locally with the official WeChat toolchain and
 * publishes the bundle through `PUT /projects/:id/bundle`. That upload writes a
 * `SUCCEEDED` build row in the same transaction as the package and version, so
 * there is no compile queue and no worker any more. This module only lists and
 * reads the historical rows the Studio shows.
 *
 * The status vocabulary is kept because the historical rows still carry it.
 *
 *   QUEUED ──claim──▶ RUNNING ──▶ SUCCEEDED
 *      │                 │
 *      │                 └──▶ FAILED
 *      └──cancel──▶ CANCELLED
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

/**
 * After the Slice 6 cutover the IDE publishes a compiled bundle through
 * `PUT /projects/:id/bundle`; there is no compile queue any more. The build
 * module is read-only: it lists the historical rows and shows one, and the
 * bundle upload creates the `SUCCEEDED` row it reads.
 */
export interface BuildStore {
  list(caller: BuildCaller, projectId: string): Promise<BuildView[]>;
  get(caller: BuildCaller, buildId: string): Promise<BuildDetailView>;
}
