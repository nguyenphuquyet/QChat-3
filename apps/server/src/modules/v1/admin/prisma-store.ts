/**
 * Prisma implementation of `AdminStore` (M9 task 14).
 *
 * The mutations are `updateMany` with the expected status in the `where`, so
 * two operators acting at once cannot both "win": the loser sees the current
 * status and gets the matching 409 instead of overwriting a newer decision.
 */

import { Prisma } from "@prisma/client";

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import { clampDays } from "../shared/query";
import type {
  AdminAppView,
  AdminCrashList,
  AdminCrashReport,
  AdminKeyView,
  AdminStore,
} from "./store";

type AppRow = Prisma.MiniAppGetPayload<Record<string, never>>;

function appView(row: AppRow): AdminAppView {
  return {
    id: row.id,
    appId: row.appId,
    name: row.name,
    description: row.description,
    category: row.category,
    developerId: row.developerId,
    developerName: row.developerName,
    status: row.status as AdminAppView["status"],
    statusReason: row.statusReason,
    statusChangedAt: row.statusChangedAt?.toISOString() ?? null,
    currentVersion: row.currentVersion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type KeyRow = Prisma.DeveloperApiKeyGetPayload<{
  include: {
    developer: {
      select: {
        id: true;
        displayName: true;
        user: { select: { nickname: true; qchatId: true } };
      };
    };
  };
}>;

function keyView(row: KeyRow): AdminKeyView {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: row.scopes,
    developerId: row.developer.id,
    developerName:
      row.developer.displayName ||
      row.developer.user.nickname ||
      row.developer.user.qchatId,
    ownerName: row.developer.user.nickname,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    rotatedAt: row.rotatedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    revokeReason: row.revokeReason,
  };
}

const keyInclude = {
  developer: {
    select: {
      id: true,
      displayName: true,
      user: { select: { nickname: true, qchatId: true } },
    },
  },
} as const;

export function prismaAdminStore(): AdminStore {
  return {
    async listApps(filter) {
      const where: Prisma.MiniAppWhereInput = {};
      if (filter.status) where.status = filter.status;
      if (filter.query) {
        where.OR = [
          { appId: { contains: filter.query, mode: "insensitive" } },
          { name: { contains: filter.query, mode: "insensitive" } },
          { developerName: { contains: filter.query, mode: "insensitive" } },
        ];
      }
      const [rows, total] = await Promise.all([
        db.miniApp.findMany({
          where,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: filter.offset,
          take: filter.limit,
        }),
        db.miniApp.count({ where }),
      ]);
      return {
        items: rows.map(appView),
        total,
        limit: filter.limit,
        offset: filter.offset,
      };
    },

    async suspendApp(appId, reason) {
      const changed = await db.miniApp.updateMany({
        where: { appId, status: "PUBLISHED" },
        data: {
          status: "SUSPENDED",
          statusReason: reason,
          statusChangedAt: new Date(),
        },
      });
      if (changed.count === 0) {
        const row = await db.miniApp.findUnique({
          where: { appId },
          select: { status: true },
        });
        if (!row) throw new ApiError(404, "APP_NOT_FOUND");
        if (row.status === "SUSPENDED")
          throw new ApiError(409, "APP_ALREADY_SUSPENDED");
        if (row.status === "REVOKED") throw new ApiError(409, "APP_REVOKED");
        throw new ApiError(409, "APP_NOT_PUBLISHED");
      }
      return appView(await db.miniApp.findUniqueOrThrow({ where: { appId } }));
    },

    async revokeApp(appId, reason) {
      const changed = await db.miniApp.updateMany({
        where: { appId, status: { not: "REVOKED" } },
        data: {
          status: "REVOKED",
          statusReason: reason,
          statusChangedAt: new Date(),
        },
      });
      if (changed.count === 0) {
        const row = await db.miniApp.findUnique({
          where: { appId },
          select: { status: true },
        });
        if (!row) throw new ApiError(404, "APP_NOT_FOUND");
        throw new ApiError(409, "APP_ALREADY_REVOKED");
      }
      return appView(await db.miniApp.findUniqueOrThrow({ where: { appId } }));
    },

    async listKeys(filter) {
      const where: Prisma.DeveloperApiKeyWhereInput = {};
      if (filter.status === "ACTIVE") where.revokedAt = null;
      if (filter.status === "REVOKED") where.revokedAt = { not: null };
      if (filter.query) {
        where.OR = [
          { name: { contains: filter.query, mode: "insensitive" } },
          { prefix: { contains: filter.query, mode: "insensitive" } },
          {
            developer: {
              displayName: { contains: filter.query, mode: "insensitive" },
            },
          },
          {
            developer: {
              user: {
                nickname: { contains: filter.query, mode: "insensitive" },
              },
            },
          },
        ];
      }
      const [rows, total] = await Promise.all([
        db.developerApiKey.findMany({
          where,
          include: keyInclude,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: filter.offset,
          take: filter.limit,
        }),
        db.developerApiKey.count({ where }),
      ]);
      return {
        items: rows.map(keyView),
        total,
        limit: filter.limit,
        offset: filter.offset,
      };
    },

    async revokeKey(keyId, reason) {
      const changed = await db.developerApiKey.updateMany({
        where: { id: keyId, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: reason },
      });
      if (changed.count === 0) {
        const row = await db.developerApiKey.findUnique({
          where: { id: keyId },
          select: { id: true },
        });
        if (!row) throw new ApiError(404, "KEY_NOT_FOUND");
        throw new ApiError(409, "KEY_ALREADY_REVOKED");
      }
      const row = await db.developerApiKey.findUniqueOrThrow({
        where: { id: keyId },
        include: keyInclude,
      });
      return keyView(row);
    },

    async listCrashes(filter): Promise<AdminCrashList> {
      const window = clampDays(filter.days);
      const since = new Date(Date.now() - window * 86_400_000);
      let miniAppId: string | undefined;
      if (filter.appId) {
        const app = await db.miniApp.findUnique({
          where: { appId: filter.appId },
          select: { id: true },
        });
        if (!app) throw new ApiError(404, "APP_NOT_FOUND");
        miniAppId = app.id;
      }
      const where: Prisma.MiniAppCrashWhereInput = {
        createdAt: { gte: since },
        ...(miniAppId ? { miniAppId } : {}),
      };

      const groups = await db.miniAppCrash.groupBy({
        by: ["miniAppId", "fingerprint"],
        where,
        _count: { _all: true },
        _min: { createdAt: true },
        _max: { createdAt: true },
      });
      if (groups.length === 0) {
        return { since: since.toISOString(), days: window, total: 0, groups: [] };
      }

      // The newest row per (app, fingerprint) supplies the message, version and
      // the id the console opens.
      const latest = await db.miniAppCrash.findMany({
        where,
        orderBy: { createdAt: "desc" },
        distinct: ["miniAppId", "fingerprint"],
        select: {
          id: true,
          miniAppId: true,
          fingerprint: true,
          version: true,
          platform: true,
          message: true,
          createdAt: true,
          miniApp: { select: { appId: true } },
        },
      });
      const latestBy = new Map(
        latest.map((row) => [`${row.miniAppId}:${row.fingerprint}`, row]),
      );

      const views = groups
        .map((group) => {
          const row = latestBy.get(`${group.miniAppId}:${group.fingerprint}`);
          return {
            appId: row?.miniApp.appId ?? "",
            fingerprint: group.fingerprint,
            message: row?.message ?? "",
            latestVersion: row?.version ?? "",
            platform: row?.platform ?? "",
            count: group._count._all,
            firstSeenAt: (group._min.createdAt ?? since).toISOString(),
            lastSeenAt: (group._max.createdAt ?? since).toISOString(),
            latestId: row?.id ?? "",
          };
        })
        .sort(
          (left, right) =>
            right.lastSeenAt.localeCompare(left.lastSeenAt) ||
            right.count - left.count,
        )
        .slice(0, filter.limit);

      return {
        since: since.toISOString(),
        days: window,
        total: groups.reduce((sum, group) => sum + group._count._all, 0),
        groups: views,
      };
    },

    async getCrash(crashId): Promise<AdminCrashReport> {
      const row = await db.miniAppCrash.findUnique({
        where: { id: crashId },
        select: {
          id: true,
          version: true,
          platform: true,
          message: true,
          stack: true,
          fingerprint: true,
          createdAt: true,
          miniApp: { select: { appId: true } },
        },
      });
      if (!row) throw new ApiError(404, "CRASH_NOT_FOUND");
      return {
        id: row.id,
        appId: row.miniApp.appId,
        version: row.version,
        platform: row.platform,
        message: row.message,
        stack: row.stack,
        fingerprint: row.fingerprint,
        createdAt: row.createdAt.toISOString(),
      };
    },
  };
}
