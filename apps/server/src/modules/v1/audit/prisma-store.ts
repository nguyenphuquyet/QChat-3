/**
 * Prisma implementation of `AuditStore` (M9 task 12).
 *
 * `append` runs in one transaction: it takes a transaction-scoped advisory
 * lock, reads the newest hash, computes the next link and inserts. The lock
 * serializes audit writes, which is what keeps one chain instead of two forks
 * when two mutations commit at the same moment. Audit volume is small compared
 * with request volume, so the serialization is not a bottleneck.
 *
 * `verify` reads the newest window plus one anchor row, reverses it and
 * recomputes the chain. A deleted row inside the window breaks the link of the
 * row after it; a row edited in place fails its own hash.
 */

import type { Prisma } from "@prisma/client";

import { ApiError } from "../../../security/errors";
import { db } from "../../../services/db";
import {
  AUDIT_GENESIS_HASH,
  auditEntry,
  auditHash,
  verifyChain,
  type AuditDetail,
  type AuditFilter,
  type AuditPage,
  type AuditRecord,
  type AuditStore,
  type AuditVerification,
  type AuditWrite,
} from "./store";

const CHAIN_LOCK = "qchat:miniapp:audit";

function whereFrom(filter: AuditFilter): Prisma.MiniAppAuditEventWhereInput {
  const where: Prisma.MiniAppAuditEventWhereInput = {};
  if (filter.actorId) where.actorId = filter.actorId;
  if (filter.action) where.action = filter.action;
  if (filter.targetId) where.targetId = filter.targetId;
  if (filter.from || filter.to) {
    where.createdAt = {
      ...(filter.from ? { gte: filter.from } : {}),
      ...(filter.to ? { lte: filter.to } : {}),
    };
  }
  return where;
}

export function prismaAuditStore(): AuditStore {
  return {
    async append(input: AuditWrite): Promise<AuditRecord> {
      const entry = auditEntry(input);
      return db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${CHAIN_LOCK}))`;
        const last = await tx.miniAppAuditEvent.findFirst({
          orderBy: { seq: "desc" },
          select: { hash: true },
        });
        const prevHash = last?.hash ?? AUDIT_GENESIS_HASH;
        return tx.miniAppAuditEvent.create({
          data: { ...entry, prevHash, hash: auditHash(entry, prevHash) },
        });
      });
    },

    async list(
      query: AuditFilter & { limit: number; afterSeq?: number },
    ): Promise<AuditPage> {
      const where = whereFrom(query);
      if (query.afterSeq !== undefined) where.seq = { lt: query.afterSeq };
      const rows = await db.miniAppAuditEvent.findMany({
        where,
        orderBy: { seq: "desc" },
        take: query.limit + 1,
      });
      const items = rows.slice(0, query.limit);
      return {
        items,
        nextCursor:
          rows.length > query.limit
            ? String(items[items.length - 1].seq)
            : null,
      };
    },

    async get(id: string): Promise<AuditDetail> {
      const record = await db.miniAppAuditEvent.findUnique({ where: { id } });
      if (!record) throw new ApiError(404, "AUDIT_NOT_FOUND");
      const previous = await db.miniAppAuditEvent.findFirst({
        where: { seq: { lt: record.seq } },
        orderBy: { seq: "desc" },
      });
      return { record, previous };
    },

    async verify(limit: number): Promise<AuditVerification> {
      const newest = await db.miniAppAuditEvent.findMany({
        orderBy: { seq: "desc" },
        take: limit + 1,
      });
      const rows = newest.reverse();
      const result = verifyChain(rows);
      return {
        checked: rows.length,
        intact: result.intact,
        firstBrokenSeq: result.firstBrokenSeq,
        headSeq: rows.length > 0 ? rows[rows.length - 1].seq : null,
      };
    },

    async export(query: AuditFilter & { limit: number }): Promise<AuditRecord[]> {
      return db.miniAppAuditEvent.findMany({
        where: whereFrom(query),
        orderBy: { seq: "asc" },
        take: query.limit,
      });
    },
  };
}
