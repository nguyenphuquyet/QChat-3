/**
 * Deterministic rollout cohorts (M9 task 8).
 *
 * A partial release must send the same user to the same version on every
 * request, on every server instance, without storing per-user state. The
 * bucket is `sha256(appId:channel:userId) mod 100`: stable for a user and a
 * channel, and impossible to game from a user id alone without also knowing the
 * app id. Buckets below `rolloutPercent` get the new version; the rest stay on
 * the previous one.
 *
 * This is the resolver task 9 (distribution) and the host use; it lives in
 * `shared/` because it is a pure rule two domain modules read, not one module's
 * store.
 */

import { createHash } from "node:crypto";

export type ReleaseCohortInput = {
  versionId: string;
  previousVersionId: string | null;
  rolloutPercent: number;
};

export type ReleaseCohort = {
  /** The version this user should run. */
  versionId: string;
  cohort: "current" | "previous";
  /** 0–99; useful for logs and support without exposing the user id. */
  bucket: number;
};

/** 0–99. The modulo bias of 2^32 over 100 is below 1e-7. */
export function rolloutBucket(
  appId: string,
  channel: string,
  userId: string,
): number {
  const digest = createHash("sha256")
    .update(`${appId}:${channel}:${userId}`)
    .digest();
  return digest.readUInt32BE(0) % 100;
}

/**
 * A missing previous version or a full rollout always serves the current
 * version. A percentage outside 1–100 is clamped rather than trusted: a bad
 * row must not route 0% or 101% of users.
 */
export function resolveReleaseCohort(
  release: ReleaseCohortInput,
  appId: string,
  channel: string,
  userId: string,
): ReleaseCohort {
  const bucket = rolloutBucket(appId, channel, userId);
  const percent = Math.min(100, Math.max(1, Math.trunc(release.rolloutPercent)));
  if (
    percent < 100 &&
    release.previousVersionId !== null &&
    bucket >= percent
  ) {
    return {
      versionId: release.previousVersionId,
      cohort: "previous",
      bucket,
    };
  }
  return { versionId: release.versionId, cohort: "current", bucket };
}
