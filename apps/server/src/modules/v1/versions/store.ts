/**
 * Versions for `/api/v1` (M9 task 8).
 *
 * A version is the mutable publication state of an immutable package. The
 * worker writes it as `PUBLISHED` in the same transaction as the package
 * (ADR 030), so a successful build is public immediately and there is no review
 * record and no `DRAFT` state. `REVOKED` is the only transition, and it is
 * one-way: a revoked version can never be published again, but its package and
 * signature stay on disk for audit.
 *
 * Every member of the owning developer account may read a version. Revoking or
 * editing the release notes needs a non-VIEWER role. A version that a channel
 * currently serves, or would serve after a partial rollout, cannot be revoked:
 * that would hand users a version the release points at and the store refused
 * to serve (`VERSION_IN_RELEASE`).
 *
 * The legacy `MiniAppVersion` row (an old `.japp` upload) is deliberately not
 * this model. It stays read-only until M11.
 */

import { ApiError } from "../../../security/errors";
import { canWriteApps } from "../shared/roles";

export const VERSION_STATUSES = ["PUBLISHED", "REVOKED"] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

export const isVersionStatus = (value: string): value is VersionStatus =>
  (VERSION_STATUSES as readonly string[]).includes(value);

/** The caller's developer account, role and user id (for the audit actor). */
export type VersionCaller = {
  userId: string;
  developerId: string;
  role: string;
};

export type VersionCallerResolver = (userId: string) => Promise<VersionCaller>;

export type VersionView = {
  id: string;
  appId: string;
  packageId: string;
  version: string;
  status: VersionStatus;
  releaseNotes: string;
  sha256: string;
  bytes: number;
  keyId: string;
  /** Channels whose current release serves this version. */
  channels: string[];
  publishedAt: string;
  createdAt: string;
  revokedAt: string | null;
  revokeReason: string;
};

/** The signed manifest is only returned for one version, not for a list. */
export type VersionDetailView = VersionView & { manifest: unknown };

/**
 * `status` is the only publication field a client may change, and `REVOKED` is
 * the only value it may change it to. `reason` is required with a revocation by
 * the route, and ignored otherwise.
 */
export type VersionPatch = {
  releaseNotes?: string;
  status?: "REVOKED";
  reason?: string;
};

export interface VersionStore {
  list(caller: VersionCaller, appId: string): Promise<VersionView[]>;
  get(caller: VersionCaller, versionId: string): Promise<VersionDetailView>;
  update(
    caller: VersionCaller,
    versionId: string,
    patch: VersionPatch,
  ): Promise<VersionDetailView>;
}

export function requireVersionWriter(caller: VersionCaller) {
  if (!canWriteApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
}
