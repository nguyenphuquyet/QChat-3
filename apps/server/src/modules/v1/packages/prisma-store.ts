/**
 * Prisma implementation of `PackageStore` (M9 task 6).
 *
 * Every read is scoped through `miniApp.developerId`, so another account's
 * package is a 404, never a "forbidden" that confirms it exists. The store has
 * no write method: the worker creates the row, and nothing edits it.
 */

import { Prisma } from "@prisma/client";

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import type {
  PackageCaller,
  PackageRecord,
  PackageStore,
} from "./store";

const SELECT = {
  id: true,
  buildId: true,
  version: true,
  storageKey: true,
  sha256: true,
  bytes: true,
  keyId: true,
  manifest: true,
  createdAt: true,
  miniApp: { select: { appId: true } },
} as const;

type Row = {
  id: string;
  buildId: string;
  version: string;
  storageKey: string;
  sha256: string;
  bytes: number;
  keyId: string;
  manifest: Prisma.JsonValue;
  createdAt: Date;
  miniApp: { appId: string };
};

function record(row: Row): PackageRecord {
  return {
    id: row.id,
    appId: row.miniApp.appId,
    buildId: row.buildId,
    version: row.version,
    storageKey: row.storageKey,
    sha256: row.sha256,
    bytes: row.bytes,
    keyId: row.keyId,
    manifest: row.manifest,
    createdAt: row.createdAt.toISOString(),
  };
}

export function prismaPackageStore(): PackageStore {
  return {
    async byBuild(caller: PackageCaller, buildId: string) {
      const row = await db.miniAppPackage.findFirst({
        where: { buildId, miniApp: { developerId: caller.developerId } },
        select: SELECT,
      });
      return row ? record(row) : null;
    },

    async get(caller: PackageCaller, packageId: string) {
      const row = await db.miniAppPackage.findFirst({
        where: { id: packageId, miniApp: { developerId: caller.developerId } },
        select: SELECT,
      });
      if (!row) throw new ApiError(404, "NOT_FOUND");
      return record(row);
    },
  };
}
