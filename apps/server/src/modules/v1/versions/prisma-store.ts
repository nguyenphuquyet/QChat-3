/**
 * Prisma implementation of `VersionStore` (M9 task 8).
 *
 * Every read is scoped through `MiniApp.developerId`, so another account's
 * version is a 404 and its existence is never confirmed. The package fields are
 * copied into the view because a version is only meaningful together with the
 * bytes it names: the digest and the signing key id are what a host checks.
 */

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import {
  requireVersionWriter,
  type VersionCaller,
  type VersionDetailView,
  type VersionPatch,
  type VersionStatus,
  type VersionStore,
  type VersionView,
} from "./store";

const BASE_SELECT = {
  id: true,
  packageId: true,
  version: true,
  status: true,
  releaseNotes: true,
  publishedAt: true,
  createdAt: true,
  revokedAt: true,
  revokeReason: true,
  miniApp: { select: { appId: true } },
  package: { select: { sha256: true, bytes: true, keyId: true } },
  releases: { select: { channel: true } },
} as const;

const DETAIL_SELECT = {
  ...BASE_SELECT,
  package: {
    select: { sha256: true, bytes: true, keyId: true, manifest: true },
  },
} as const;

type Row = {
  id: string;
  packageId: string;
  version: string;
  status: string;
  releaseNotes: string;
  publishedAt: Date;
  createdAt: Date;
  revokedAt: Date | null;
  revokeReason: string;
  miniApp: { appId: string };
  package: { sha256: string; bytes: number; keyId: string };
  releases: { channel: string }[];
};

type DetailRow = Row & { package: Row["package"] & { manifest: unknown } };

function view(row: Row): VersionView {
  return {
    id: row.id,
    appId: row.miniApp.appId,
    packageId: row.packageId,
    version: row.version,
    status: row.status as VersionStatus,
    releaseNotes: row.releaseNotes,
    sha256: row.package.sha256,
    bytes: row.package.bytes,
    keyId: row.package.keyId,
    channels: row.releases.map((release) => release.channel),
    publishedAt: row.publishedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    revokeReason: row.revokeReason,
  };
}

function detail(row: DetailRow): VersionDetailView {
  return { ...view(row), manifest: row.package.manifest };
}

async function ownedAppId(appId: string, developerId: string) {
  const app = await db.miniApp.findFirst({
    where: { appId, developerId },
    select: { id: true },
  });
  if (!app) throw new ApiError(404, "NOT_FOUND");
  return app.id;
}

async function scoped(versionId: string, developerId: string) {
  const row = await db.miniAppVersionState.findFirst({
    where: { id: versionId, miniApp: { developerId } },
    select: DETAIL_SELECT,
  });
  if (!row) throw new ApiError(404, "VERSION_NOT_FOUND");
  return row as DetailRow;
}

export function prismaVersionStore(): VersionStore {
  return {
    async list(caller: VersionCaller, appId) {
      const miniAppId = await ownedAppId(appId, caller.developerId);
      const rows = await db.miniAppVersionState.findMany({
        where: { miniAppId },
        orderBy: { publishedAt: "desc" },
        select: BASE_SELECT,
      });
      return (rows as Row[]).map(view);
    },

    async get(caller, versionId) {
      return detail(await scoped(versionId, caller.developerId));
    },

    async update(caller, versionId, patch: VersionPatch) {
      requireVersionWriter(caller);
      const row = await scoped(versionId, caller.developerId);

      if (patch.status === "REVOKED" && row.status !== "REVOKED") {
        // A release that serves the version (as current or as the previous
        // cohort) is the authority on what users run. Revoking underneath it
        // would make the release resolver hand out a revoked version.
        const used = await db.miniAppChannelRelease.count({
          where: { OR: [{ versionId: row.id }, { previousVersionId: row.id }] },
        });
        if (used > 0) throw new ApiError(409, "VERSION_IN_RELEASE");

        const revoked = await db.miniAppVersionState.updateMany({
          where: { id: row.id, status: "PUBLISHED" },
          data: {
            status: "REVOKED",
            revokedAt: new Date(),
            revokeReason: patch.reason ?? "",
          },
        });
        // A concurrent revoke already did the work; the state is what the
        // client asked for either way.
        if (revoked.count === 0)
          return detail(await scoped(versionId, caller.developerId));
      }

      if (patch.releaseNotes !== undefined) {
        await db.miniAppVersionState.update({
          where: { id: row.id },
          data: { releaseNotes: patch.releaseNotes },
        });
      }

      return detail(await scoped(versionId, caller.developerId));
    },
  };
}
