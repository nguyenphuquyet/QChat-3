/**
 * Prisma implementation of `AppStore`.
 *
 * `MiniApp` already carries the app row and its unique `appId`, so it is
 * adapted rather than duplicated. The caller resolver is injected: the app
 * module never imports the developer module, and the composition root maps a
 * session to the developer account and role.
 */

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import {
  canTransferApps,
  canWriteApps,
} from "../shared/roles";
import {
  type AppCaller,
  type AppInput,
  type AppPatch,
  type AppStatus,
  type AppStore,
  type AppView,
  type CallerResolver,
} from "./store";

type AppRow = {
  id: string;
  appId: string;
  name: string;
  description: string;
  iconUrl: string;
  category: string;
  developerId: string;
  developerName: string;
  contactEmail: string;
  supportUrl: string;
  privacyUrl: string;
  status: string;
  statusReason: string;
  statusChangedAt: Date | null;
  currentVersion: string | null;
  requestedPermissions: string[];
  createdAt: Date;
  updatedAt: Date;
};

function view(row: AppRow): AppView {
  return {
    id: row.id,
    appId: row.appId,
    name: row.name,
    description: row.description,
    iconUrl: row.iconUrl,
    category: row.category,
    developerId: row.developerId,
    developerName: row.developerName,
    contactEmail: row.contactEmail,
    supportUrl: row.supportUrl,
    privacyUrl: row.privacyUrl,
    status: row.status as AppStatus,
    statusReason: row.statusReason,
    statusChangedAt: row.statusChangedAt?.toISOString() ?? null,
    currentVersion: row.currentVersion,
    requestedPermissions: row.requestedPermissions,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function requireWriter(caller: AppCaller) {
  if (!canWriteApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
}

function requireOwner(caller: AppCaller) {
  if (!canTransferApps(caller.role)) throw new ApiError(403, "FORBIDDEN");
}

async function scoped(appId: string, developerId: string) {
  const row = await db.miniApp.findFirst({ where: { appId, developerId } });
  if (!row) throw new ApiError(404, "NOT_FOUND");
  return row;
}

export function prismaAppStore(resolve: CallerResolver): AppStore {
  return {
    async list(caller) {
      const rows = await db.miniApp.findMany({
        where: { developerId: caller.developerId },
        orderBy: { updatedAt: "desc" },
      });
      return rows.map(view);
    },

    async create(caller, input: AppInput) {
      requireWriter(caller);
      const row = await db.miniApp.create({
        data: {
          appId: input.appId,
          name: input.name,
          description: input.description,
          iconUrl: input.iconUrl,
          category: input.category,
          requestedPermissions: input.requestedPermissions,
          developerId: caller.developerId,
          developerName: caller.displayName,
          contactEmail: caller.contactEmail,
        },
      });
      return view(row);
    },

    async get(caller, appId) {
      return view(await scoped(appId, caller.developerId));
    },

    async update(caller, appId, patch: AppPatch) {
      requireWriter(caller);
      await scoped(appId, caller.developerId);
      const row = await db.miniApp.update({
        where: { appId },
        data: patch,
      });
      return view(row);
    },

    async transfer(caller, appId, email) {
      requireOwner(caller);
      const row = await scoped(appId, caller.developerId);
      if (row.status === "REVOKED") throw new ApiError(409, "APP_REVOKED");

      const target = await db.user.findFirst({
        where: { email: { equals: email.trim(), mode: "insensitive" } },
        select: { id: true },
      });
      if (!target) throw new ApiError(404, "NOT_FOUND");
      const next = await resolve(target.id);
      if (next.developerId === caller.developerId)
        throw new ApiError(400, "CANNOT_TRANSFER_TO_SELF");

      const result = await db.miniApp.updateMany({
        where: { id: row.id, developerId: caller.developerId },
        data: {
          developerId: next.developerId,
          developerName: next.displayName,
          contactEmail: next.contactEmail,
        },
      });
      if (result.count === 0) throw new ApiError(409, "TRANSFER_CONFLICT");

      return view(
        await db.miniApp.findUniqueOrThrow({ where: { id: row.id } }),
      );
    },

    async remove(caller, appId) {
      requireOwner(caller);
      const row = await scoped(appId, caller.developerId);
      // Every child table references MiniApp with `onDelete: Cascade`, so one
      // delete removes projects, builds, packages, versions, releases, the
      // store memberships and the telemetry that belongs to this app. The
      // package and source bytes stay in the object store: they are addressed
      // by key, and a later build cannot collide with a deleted id.
      await db.miniApp.delete({ where: { id: row.id } });
    },
  };
}
