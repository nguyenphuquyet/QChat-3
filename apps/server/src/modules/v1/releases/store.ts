/**
 * Channel releases for `/api/v1` (M9 task 8).
 *
 * A release is the pointer a host resolves to decide which version a user
 * should run on a channel. There is one current release per
 * `(app, channel)`; publishing moves it, and a partial rollout keeps the
 * previous version serving the rest of the users. A rollback swaps the two and
 * returns to 100% on the older version.
 *
 *   stable, beta, canary, dev
 *
 * `dev` is the device-preview channel: a developer publishes the build they
 * want to try, and the phone opens `qchat://miniapp/<appId>?channel=dev`. The
 * store projection never serves it (ADR 031), so a dev release cannot leak
 * into the public listing.
 *
 * `rolloutPercent` is 1–100. At 100 the previous version is kept only as a
 * rollback target, so it is never served. Below 100 the previous version must
 * exist and must still be `PUBLISHED`; `ROLLOUT_REQUIRES_PREVIOUS` and
 * `VERSION_REVOKED` say which rule failed.
 *
 * Publishing is optimistic: the caller may send the `updatedAt` it saw, and a
 * concurrent publish between read and write is a `RELEASE_CONFLICT` instead of
 * a silent overwrite. Every change appends a `MiniAppReleaseEvent`
 * (`PUBLISH`, `ROLLOUT`, `ROLLBACK`); the table is append-only.
 *
 * Channels do not decide visibility. An app that is `SUSPENDED` or `REVOKED`
 * cannot take a new release (`APP_SUSPENDED`, `APP_REVOKED`), but existing
 * releases stay readable so the Developer Center can show what is live.
 */

import { ApiError } from "../../../security/errors";
import { canWriteApps } from "../shared/roles";

export const RELEASE_CHANNELS = ["stable", "beta", "canary", "dev"] as const;
export type ReleaseChannel = (typeof RELEASE_CHANNELS)[number];

export const RELEASE_ACTIONS = ["PUBLISH", "ROLLOUT", "ROLLBACK"] as const;
export type ReleaseAction = (typeof RELEASE_ACTIONS)[number];

/** The caller's developer account, role and user id (for the audit actor). */
export type ReleaseCaller = {
  userId: string;
  developerId: string;
  role: string;
};

export type ReleaseCallerResolver = (userId: string) => Promise<ReleaseCaller>;

export type ReleaseVersionRef = {
  id: string;
  version: string;
  status: string;
};

export type ReleaseView = {
  id: string;
  appId: string;
  channel: ReleaseChannel;
  version: ReleaseVersionRef;
  /** Serves `100 - rolloutPercent` of users, and is the rollback target. */
  previousVersion: ReleaseVersionRef | null;
  rolloutPercent: number;
  createdAt: string;
  updatedAt: string;
};

export type ReleaseEventView = {
  id: string;
  channel: string;
  action: ReleaseAction;
  versionId: string;
  fromVersionId: string | null;
  rolloutPercent: number;
  actorId: string;
  note: string;
  createdAt: string;
};

export type ReleaseHistory = {
  items: ReleaseView[];
  /** The last 50 events, newest first. */
  events: ReleaseEventView[];
};

export type PublishInput = {
  channel: ReleaseChannel;
  versionId: string;
  /** Defaults to 100. Below 100 requires a previous version. */
  rolloutPercent?: number;
  /** The `updatedAt` the caller last saw; a stale value is a conflict. */
  expectedUpdatedAt?: string;
  note?: string;
};

export interface ReleaseStore {
  list(caller: ReleaseCaller, appId: string): Promise<ReleaseHistory>;
  publish(
    caller: ReleaseCaller,
    appId: string,
    input: PublishInput,
  ): Promise<ReleaseView>;
  rollback(
    caller: ReleaseCaller,
    releaseId: string,
    note: string,
  ): Promise<ReleaseView>;
}

export function requireReleaseWriter(caller: ReleaseCaller) {
  if (!canWriteApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
}

/**
 * The pure part of a publish: which version becomes current, which one keeps
 * serving the rest of the users, and whether anything changed. The store adds
 * the database checks (app status, target status, previous status, optimistic
 * concurrency) around it.
 */
export type PublishPlan =
  | {
      ok: true;
      action: ReleaseAction;
      previousVersionId: string | null;
      rolloutPercent: number;
    }
  | { ok: false; code: string };

export function planPublish(input: {
  current: {
    versionId: string;
    previousVersionId: string | null;
    rolloutPercent: number;
  } | null;
  targetVersionId: string;
  rolloutPercent: number;
}): PublishPlan {
  const { current, targetVersionId, rolloutPercent } = input;
  const same = current?.versionId === targetVersionId;

  if (same && current.rolloutPercent === rolloutPercent)
    return { ok: false, code: "RELEASE_UNCHANGED" };

  // Publishing a different version makes the old current the previous one.
  // Re-publishing the same version only changes the rollout, so the previous
  // version it already had stays.
  let previousVersionId = same
    ? (current?.previousVersionId ?? null)
    : (current?.versionId ?? null);
  if (previousVersionId === targetVersionId) previousVersionId = null;

  if (rolloutPercent < 100 && previousVersionId === null)
    return { ok: false, code: "ROLLOUT_REQUIRES_PREVIOUS" };

  return {
    ok: true,
    action: same ? "ROLLOUT" : "PUBLISH",
    previousVersionId,
    rolloutPercent,
  };
}
