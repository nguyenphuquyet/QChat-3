/**
 * The `/api/v1` routes that exist today.
 *
 * M9 task 2 adds only the service descriptor and the versioned health probe;
 * every domain route is added by its own task. A route is never registered
 * before its handler is real, so an unimplemented path is a 404, not a stub.
 */

import { redis } from "../../security/rate-limit";
import { db } from "../../services/db";
import {
  artifactLocation,
  deleteBundle,
  deleteSource,
  putBundle,
  putSource,
} from "../../services/miniapp-storage";
import { developerAuthRoutes } from "./auth";
import { prismaDeveloperAuth } from "./auth-store";
import { adminRoutes } from "./admin/routes";
import { adminDataRoutes } from "./admin/data";
import { prismaAdminStore } from "./admin/prisma-store";
import { analyticsRoutes } from "./analytics/routes";
import { prismaAnalyticsStore } from "./analytics/prisma-store";
import type { AnalyticsCallerResolver } from "./analytics/store";
import { appRoutes } from "./apps/routes";
import { prismaAppStore } from "./apps/prisma-store";
import type { CallerResolver } from "./apps/store";
import { auditRoutes } from "./audit/routes";
import { prismaAuditStore } from "./audit/prisma-store";
import { buildRoutes } from "./builds/routes";
import { prismaBuildStore } from "./builds/prisma-store";
import type { BuildCallerResolver } from "./builds/store";
import { compatibilityRoutes } from "./compatibility/routes";
import { contractCompatibilityStore } from "./compatibility/store";
import { crashRoutes } from "./crashes/routes";
import { prismaCrashStore } from "./crashes/prisma-store";
import type { CrashCallerResolver } from "./crashes/store";
import { developerProfileRoutes } from "./developers/profile";
import { prismaDeveloperStore } from "./developers/prisma-store";
import { developerTeamRoutes } from "./developers/team";
import { storeRoutes } from "./distribution/routes";
import { prismaStoreStore } from "./distribution/prisma-store";
import { packageRoutes } from "./packages/routes";
import { prismaPackageStore } from "./packages/prisma-store";
import type { PackageCallerResolver } from "./packages/store";
import { permissionRoutes } from "./permissions/routes";
import { prismaPermissionStore } from "./permissions/prisma-store";
import type { PermissionCallerResolver } from "./permissions/store";
import { projectRoutes } from "./projects/routes";
import { prismaProjectStore } from "./projects/prisma-store";
import type { ProjectCallerResolver } from "./projects/store";
import { releaseRoutes } from "./releases/routes";
import { prismaReleaseStore } from "./releases/prisma-store";
import type { ReleaseCallerResolver } from "./releases/store";
import type { V1Route } from "./shared/types";
import { versionRoutes } from "./versions/routes";
import { prismaVersionStore } from "./versions/prisma-store";
import type { VersionCallerResolver } from "./versions/store";

/**
 * The app module resolves a session to a developer account through the
 * developer module's public store, at composition time. Neither module imports
 * the other.
 */
const resolveAppCaller: CallerResolver = async (userId) => {
  const identity = await prismaDeveloperStore.ensure(userId, "");
  return {
    developerId: identity.developer.id,
    displayName: identity.developer.displayName,
    contactEmail: identity.developer.contactEmail,
    role: identity.role,
  };
};
const appStore = prismaAppStore(resolveAppCaller);

/** A project and a build both need the account, the role and the user id. */
const resolveAccountCaller = async (userId: string) => {
  const caller = await resolveAppCaller(userId);
  return { userId, developerId: caller.developerId, role: caller.role };
};
const resolveProjectCaller: ProjectCallerResolver = resolveAccountCaller;
const resolveBuildCaller: BuildCallerResolver = resolveAccountCaller;
const resolvePackageCaller: PackageCallerResolver = resolveAccountCaller;
const resolveVersionCaller: VersionCallerResolver = resolveAccountCaller;
const resolveReleaseCaller: ReleaseCallerResolver = resolveAccountCaller;
const resolvePermissionCaller: PermissionCallerResolver = resolveAccountCaller;
const resolveAnalyticsCaller: AnalyticsCallerResolver = resolveAccountCaller;
const resolveCrashCaller: CrashCallerResolver = resolveAccountCaller;
const projectStore = prismaProjectStore({
  put: async (key, bytes) =>
    key.startsWith("bundles/") ? putBundle(key, bytes) : putSource(key, bytes),
  remove: async (key) =>
    key.startsWith("bundles/") ? deleteBundle(key) : deleteSource(key),
});
const buildStore = prismaBuildStore();
const packageStore = prismaPackageStore();
const versionStore = prismaVersionStore();
const releaseStore = prismaReleaseStore();
const storeStore = prismaStoreStore(artifactLocation);
const permissionStore = prismaPermissionStore(resolvePermissionCaller);
const compatibilityStore = contractCompatibilityStore();
const analyticsStore = prismaAnalyticsStore();
const crashStore = prismaCrashStore();
const auditStore = prismaAuditStore();
const adminStore = prismaAdminStore();

export const v1Routes: readonly V1Route[] = [
  {
    method: "GET",
    pattern: "",
    access: "public",
    handler: async () => ({
      name: "qchat-miniapp-platform",
      api: "v1",
      runtime: "nodejs",
      specification: "QChat Mini App Platform V8.7",
    }),
  },
  {
    method: "GET",
    pattern: "health",
    access: "public",
    limit: 60,
    handler: async () => {
      await db.$queryRaw`SELECT 1`;
      await redis.ping();
      return { ok: true };
    },
  },
  ...developerAuthRoutes(prismaDeveloperAuth, prismaDeveloperStore),
  ...developerProfileRoutes(prismaDeveloperStore),
  ...developerTeamRoutes(prismaDeveloperStore),
  ...appRoutes(appStore, resolveAppCaller),
  ...projectRoutes(projectStore, resolveProjectCaller),
  ...buildRoutes(buildStore, resolveBuildCaller),
  ...packageRoutes(packageStore, resolvePackageCaller, artifactLocation),
  ...versionRoutes(versionStore, resolveVersionCaller),
  ...releaseRoutes(releaseStore, resolveReleaseCaller),
  ...storeRoutes(storeStore),
  ...permissionRoutes(permissionStore, resolvePermissionCaller),
  ...compatibilityRoutes(compatibilityStore),
  ...analyticsRoutes(analyticsStore, resolveAnalyticsCaller),
  ...crashRoutes(crashStore, resolveCrashCaller),
  ...auditRoutes(auditStore),
  ...adminRoutes(adminStore),
  ...adminDataRoutes(),
];
