/**
 * Prisma implementation of `StoreStore` (M9 task 9).
 *
 * Reads only: the store has no mutation route. An app is visible only when its
 * status is `PUBLISHED` and it has a `stable` release, so a suspended or
 * revoked app is indistinguishable from one that does not exist.
 *
 * The manifest was validated by the compiler before the package was written.
 * This module re-reads only the fields it discloses, with the contracts
 * package's dependency-free validators: the Next Turbopack build cannot resolve
 * the `.js` specifiers inside `manifest.ts` (the same constraint ADR 024
 * records), and trusting the stored JSON without a check would let corrupt data
 * reach a permission prompt. A bad field in a current `qchat-miniapp-bundle` is
 * `PACKAGE_MANIFEST_INVALID`, never a silently skipped app.
 *
 * The one exception is a stable release that still points at a package for the
 * pre-Slice-6 runtime (`qxpkg` / `qchat-view-bundle`). Those bytes cannot be
 * installed by any shipped client, so the app is projected as hidden — omitted
 * from the listing, `APP_NOT_FOUND` on detail and download — instead of taking
 * the whole catalogue down with it.
 */

import { validateDeclaredPermissions } from "../../../../../../packages/miniapp-contracts/src/permissions";
import {
  isRecord,
  isSafeRoute,
  isSemver,
} from "../../../../../../packages/miniapp-contracts/src/validate";
import { BUNDLE_FORMAT } from "../../../../../../packages/miniapp-wechat-runtime/src/bundle-format";
import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import { resolveReleaseCohort } from "../shared/rollout";
import {
  notFound,
  storeDownloadPath,
  STORE_CHANNEL,
  type StoreAppDetail,
  type StoreAppView,
  type StoreDownload,
  type StoreLocationResolver,
  type StorePackageView,
  type StoreStore,
} from "./store";

const PACKAGE_SELECT = {
  sha256: true,
  bytes: true,
  storageKey: true,
  manifest: true,
} as const;

type PackageRow = {
  sha256: string;
  bytes: number;
  storageKey: string;
  manifest: unknown;
};

type VersionRow = {
  version: string;
  package: PackageRow;
};

type ReleaseRow = {
  rolloutPercent: number;
  updatedAt: Date;
  version: VersionRow;
  previousVersion: VersionRow | null;
};

type DetailRow = {
  appId: string;
  name: string;
  description: string;
  iconUrl: string;
  category: string;
  developerName: string;
  supportUrl: string;
  privacyUrl: string;
  requestedPermissions: unknown;
  updatedAt: Date;
  channelReleases: ReleaseRow[];
};

const DETAIL_SELECT = {
  appId: true,
  name: true,
  description: true,
  iconUrl: true,
  category: true,
  developerName: true,
  supportUrl: true,
  privacyUrl: true,
  requestedPermissions: true,
  updatedAt: true,
  channelReleases: {
    where: { channel: STORE_CHANNEL },
    select: {
      rolloutPercent: true,
      updatedAt: true,
      version: {
        select: { version: true, package: { select: PACKAGE_SELECT } },
      },
      previousVersion: {
        select: { version: true, package: { select: PACKAGE_SELECT } },
      },
    },
  },
} as const;

function invalid(): never {
  throw new ApiError(500, "PACKAGE_MANIFEST_INVALID");
}

/**
 * A stable release published before the Slice 6 cutover still points at a
 * package for the retired runtime (`qxpkg` / `qchat-view-bundle`). No shipped
 * client can install those bytes, so the store treats the app as hidden — the
 * same projection as a suspended app — instead of advertising a download that
 * cannot launch. A current `qchat-miniapp-bundle` with a bad field still fails
 * loudly in {@link packageView}.
 */
function isLegacyManifest(manifest: unknown): boolean {
  return isRecord(manifest) && manifest.format !== BUNDLE_FORMAT;
}

function packageView(
  manifest: unknown,
  requestedPermissions: unknown,
): StorePackageView {
  if (!isRecord(manifest)) invalid();
  // After the Slice 6 cutover every package is a WeChat-native bundle. A row
  // that still holds an old Vite manifest is corrupt, not a second format.
  if (manifest.format !== BUNDLE_FORMAT) invalid();
  const base = manifest.baseLibrary;
  if (!isRecord(base) || !isSemver(base.version)) invalid();
  const { entryPage, pages } = manifest;
  if (!isSafeRoute(entryPage)) invalid();
  if (!Array.isArray(pages) || pages.length === 0) invalid();
  const routes = pages.filter((page): page is string => isSafeRoute(page));
  if (routes.length !== pages.length) invalid();
  if (!routes.includes(entryPage)) invalid();
  const declared = validateDeclaredPermissions(requestedPermissions);
  if (!declared.ok) invalid();
  return {
    format: BUNDLE_FORMAT,
    baseLibVersion: base.version,
    minRuntimeVersion: base.version,
    entry: entryPage,
    pages: routes,
    permissions: declared.permissions,
  };
}

/** The cohort is decided from the release, never from the caller's input. */
function pickVersion(release: ReleaseRow, appId: string, userId: string) {
  const cohort = resolveReleaseCohort(
    {
      versionId: "current",
      previousVersionId: release.previousVersion ? "previous" : null,
      rolloutPercent: release.rolloutPercent,
    },
    appId,
    STORE_CHANNEL,
    userId,
  );
  const target =
    cohort.cohort === "previous" && release.previousVersion
      ? release.previousVersion
      : release.version;
  return { cohort: cohort.cohort, target };
}

async function load(appId: string) {
  const row = await db.miniApp.findFirst({
    where: { appId, status: "PUBLISHED" },
    select: DETAIL_SELECT,
  });
  const detail = row as DetailRow | null;
  if (!detail || detail.channelReleases.length === 0) notFound();
  if (isLegacyManifest(detail.channelReleases[0].version.package.manifest)) {
    notFound();
  }
  return detail;
}

export function prismaStoreStore(location: StoreLocationResolver): StoreStore {
  return {
    async list() {
      const started = Date.now();
      const rows = await db.miniApp.findMany({
        where: {
          status: "PUBLISHED",
          channelReleases: { some: { channel: STORE_CHANNEL } },
        },
        orderBy: { updatedAt: "desc" },
        take: 50,
        select: {
          appId: true,
          name: true,
          description: true,
          iconUrl: true,
          category: true,
          developerName: true,
          requestedPermissions: true,
          updatedAt: true,
          channelReleases: {
            where: { channel: STORE_CHANNEL },
            select: {
              version: {
                select: {
                  version: true,
                  package: { select: { manifest: true } },
                },
              },
            },
          },
        },
      });
      // The listing is the first screen a user opens, and a slow database is
      // invisible from the phone: the client only sees its own timeout. A
      // one-line warning makes the difference between a slow query and a slow
      // network obvious in the container log.
      const elapsed = Date.now() - started;
      if (elapsed >= 500) {
        console.warn(`[store] listing query took ${elapsed}ms`);
      }

      const apps: StoreAppView[] = [];
      for (const row of rows) {
        const release = row.channelReleases[0];
        // A legacy row has no stable release the current runtime can install.
        // Hide it from the listing instead of failing every other app.
        if (!release || isLegacyManifest(release.version.package.manifest)) {
          continue;
        }
        const pkg = packageView(
          release.version.package.manifest,
          row.requestedPermissions,
        );
        apps.push({
          appId: row.appId,
          name: row.name,
          description: row.description,
          iconUrl: row.iconUrl,
          category: row.category,
          developerName: row.developerName,
          version: release.version.version,
          minRuntimeVersion: pkg.minRuntimeVersion,
          permissions: pkg.permissions,
          updatedAt: row.updatedAt.toISOString(),
        });
      }
      return apps;
    },

    async detail(appId, userId) {
      const row = await load(appId);
      const release = row.channelReleases[0];
      const { cohort, target } = pickVersion(release, appId, userId);
      const pkg = packageView(target.package.manifest, row.requestedPermissions);

      return {
        appId: row.appId,
        name: row.name,
        description: row.description,
        iconUrl: row.iconUrl,
        category: row.category,
        developerName: row.developerName,
        minRuntimeVersion: pkg.minRuntimeVersion,
        permissions: pkg.permissions,
        updatedAt: row.updatedAt.toISOString(),
        supportUrl: row.supportUrl,
        privacyUrl: row.privacyUrl,
        version: target.version,
        cohort,
        package: pkg,
        release: {
          channel: STORE_CHANNEL,
          version: release.version.version,
          previousVersion: release.previousVersion?.version ?? null,
          rolloutPercent: release.rolloutPercent,
          updatedAt: release.updatedAt.toISOString(),
        },
        downloadPath: storeDownloadPath(appId),
      };
    },

    async download(appId, userId, origin) {
      const row = await load(appId);
      const release = row.channelReleases[0];
      const { cohort, target } = pickVersion(release, appId, userId);
      const pkg = packageView(target.package.manifest, row.requestedPermissions);
      const download = await location(target.package.storageKey, origin);

      return {
        appId: row.appId,
        channel: STORE_CHANNEL,
        version: target.version,
        cohort,
        sha256: target.package.sha256,
        bytes: target.package.bytes,
        package: pkg,
        download,
      } satisfies StoreDownload;
    },
  };
}
