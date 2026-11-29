/**
 * Permission declarations for `/api/v1` (M9 task 10).
 *
 * Two things are exposed: the catalog (which permissions exist, which are
 * implicit, which need a user prompt, which need an OS grant) and one app's
 * declarations. The catalog is the contracts package's, never a second list.
 *
 * A declaration is what the **next build** will sign into the manifest. What
 * users currently install is the permission list of the `stable` release's
 * signed manifest, so the view reports both and the difference between them.
 * Editing a declaration never rewrites a published package.
 *
 * The module has no mutation route for the runtime grant state: a user grants
 * or revokes a permission on the device, and the host enforces it (ADR 015).
 * The legacy `MiniAppPermissionRequest` approval queue is not used and is
 * dropped with the legacy surface in M11.
 */

import {
  validateDeclaredPermissions,
  PERMISSIONS,
  PERMISSION_STATES,
  PERMISSIONS_VERSION,
  IMPLICIT_PERMISSIONS,
  PROMPTED_PERMISSIONS,
  SYSTEM_PERMISSION_FOR,
} from "../../../../../../packages/miniapp-contracts/src/permissions";
import { isRecord } from "../../../../../../packages/miniapp-contracts/src/validate";
import { ApiError } from "../../../security/errors";
import { canWriteApps } from "../shared/roles";

/** The caller's developer account and role, resolved once per request. */
export type PermissionCaller = {
  userId: string;
  developerId: string;
  role: string;
};

export type PermissionCallerResolver = (
  userId: string,
) => Promise<PermissionCaller>;

export type PermissionCatalogEntry = {
  id: string;
  implicit: boolean;
  prompted: boolean;
  /** The OS permission a host must also hold, or null when there is none. */
  systemPermission: string | null;
};

export type PermissionCatalog = {
  version: number;
  permissions: PermissionCatalogEntry[];
  implicit: string[];
  prompted: string[];
  states: string[];
};

export type PermissionChange = {
  /** Declared for the next build but not in the stable release. */
  added: string[];
  /** In the stable release but no longer declared. */
  removed: string[];
};

export type AppPermissionsView = {
  appId: string;
  /** `MiniApp.requestedPermissions`; signed by the next build. */
  declared: string[];
  /** The stable release's signed manifest, or null before the first release. */
  released: string[] | null;
  /** `declared - released` and `released - declared`. */
  pending: PermissionChange;
  /** A declaration change only reaches users through a new build. */
  affects: "next-build";
  catalogVersion: number;
};

export interface PermissionStore {
  catalog(): PermissionCatalog;
  get(caller: PermissionCaller, appId: string): Promise<AppPermissionsView>;
  replace(
    caller: PermissionCaller,
    appId: string,
    permissions: string[],
  ): Promise<AppPermissionsView>;
}

export function requirePermissionWriter(caller: PermissionCaller) {
  if (!canWriteApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
}

/** The catalog, built from the contracts package so it cannot drift. */
export function permissionCatalog(): PermissionCatalog {
  return {
    version: PERMISSIONS_VERSION,
    permissions: PERMISSIONS.map((id) => ({
      id,
      implicit: IMPLICIT_PERMISSIONS.includes(id),
      prompted: PROMPTED_PERMISSIONS.includes(id),
      systemPermission: SYSTEM_PERMISSION_FOR[id] ?? null,
    })),
    implicit: [...IMPLICIT_PERMISSIONS],
    prompted: [...PROMPTED_PERMISSIONS],
    states: [...PERMISSION_STATES],
  };
}

/**
 * The permissions a signed manifest declares. The compiler validated them
 * before the package was written; a missing or malformed list means the stored
 * row is corrupt, which must be visible rather than shown as "no permissions".
 */
export function releasedPermissions(manifest: unknown): string[] {
  if (!isRecord(manifest) || !Array.isArray(manifest.permissions))
    throw new ApiError(500, "PACKAGE_MANIFEST_INVALID");
  const declared = validateDeclaredPermissions(manifest.permissions);
  if (!declared.ok) throw new ApiError(500, "PACKAGE_MANIFEST_INVALID");
  return declared.permissions;
}

export function samePermissions(
  left: readonly string[],
  right: readonly string[],
): boolean {
  if (left.length !== right.length) return false;
  const set = new Set(left);
  return right.every((permission) => set.has(permission));
}

/**
 * Compose the view from the declared list and the stable release's manifest.
 * A release may declare fewer permissions than the next build; the difference
 * is what the developer is about to ask users for.
 */
export function appPermissionsView(input: {
  appId: string;
  declared: readonly string[];
  released: readonly string[] | null;
}): AppPermissionsView {
  const declared = [...input.declared];
  const released = input.released === null ? null : [...input.released];
  const pending: PermissionChange =
    released === null
      ? { added: [], removed: [] }
      : {
          added: declared.filter((permission) => !released.includes(permission)),
          removed: released.filter(
            (permission) => !declared.includes(permission),
          ),
        };
  return {
    appId: input.appId,
    declared,
    released,
    pending,
    affects: "next-build",
    catalogVersion: PERMISSIONS_VERSION,
  };
}
