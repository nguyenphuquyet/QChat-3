/**
 * Prisma implementation of `PermissionStore` (M9 task 10).
 *
 * `MiniApp.requestedPermissions` is the declaration that the next build signs
 * into its manifest; the stable release's manifest is what users have installed
 * today. Both are read here, and a write only touches the declaration.
 *
 * The caller resolver is injected so this module never imports the developer or
 * app module (ADR 007). The app is scoped to the caller's developer account, so
 * a member of another account sees `APP_NOT_FOUND`, not `FORBIDDEN`: the same
 * answer as an app that does not exist.
 */

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import {
  appPermissionsView,
  permissionCatalog,
  releasedPermissions,
  requirePermissionWriter,
  samePermissions,
  type PermissionCallerResolver,
  type PermissionStore,
} from "./store";

type PermissionRow = {
  id: string;
  appId: string;
  status: string;
  requestedPermissions: string[];
  channelReleases: {
    version: { package: { manifest: unknown } };
  }[];
};

const ROW_SELECT = {
  id: true,
  appId: true,
  status: true,
  requestedPermissions: true,
  channelReleases: {
    where: { channel: "stable" },
    take: 1,
    select: {
      version: { select: { package: { select: { manifest: true } } } },
    },
  },
} as const;

async function scoped(appId: string, developerId: string): Promise<PermissionRow> {
  const row = await db.miniApp.findFirst({
    where: { appId, developerId },
    select: ROW_SELECT,
  });
  if (!row) throw new ApiError(404, "APP_NOT_FOUND");
  return row as PermissionRow;
}

function view(row: PermissionRow, declared: readonly string[]) {
  const release = row.channelReleases[0];
  return appPermissionsView({
    appId: row.appId,
    declared,
    released: release ? releasedPermissions(release.version.package.manifest) : null,
  });
}

export function prismaPermissionStore(
  resolve: PermissionCallerResolver,
): PermissionStore {
  return {
    catalog: permissionCatalog,

    async get(caller, appId) {
      const row = await scoped(appId, caller.developerId);
      return view(row, row.requestedPermissions);
    },

    async replace(caller, appId, permissions) {
      requirePermissionWriter(caller);
      const row = await scoped(appId, caller.developerId);
      if (row.status === "REVOKED") throw new ApiError(409, "APP_REVOKED");
      if (samePermissions(row.requestedPermissions, permissions))
        throw new ApiError(400, "NOTHING_TO_UPDATE");

      await db.miniApp.update({
        where: { id: row.id },
        data: { requestedPermissions: permissions },
      });
      return view(row, permissions);
    },
  };
}
