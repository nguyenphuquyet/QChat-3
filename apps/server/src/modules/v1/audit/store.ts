/**
 * Audit log for `/api/v1` (M9 task 12).
 *
 * Every audited mutation records one row: who, what, on which target, from
 * which request. The row is written by the router after the handler succeeds,
 * through `V1Deps.audit`; a failure is a hard `500 AUDIT_FAILED`, never a
 * silent success.
 *
 * Rows are append-only in three layers:
 *
 * 1. the API has no update or delete route for an audit row;
 * 2. the migration installs a trigger that refuses `UPDATE`, `DELETE` and
 *    `TRUNCATE` on the table;
 * 3. every row carries `prevHash` and `hash`, a SHA-256 chain over the fields,
 *    so an edit made directly in the database breaks the chain at the next
 *    row. `verify` recomputes a window and reports the first broken `seq`.
 *
 * The chain cannot detect a truncation of the newest rows (there is no later
 * row to disagree), which is why the export exists: an operator can anchor a
 * copy off-host. That limit is recorded in ADR 034.
 *
 * The table is `MiniAppAuditEvent`, not the legacy `AuditLog`: the legacy row
 * has no request id and no hash, and the legacy admin surface still writes it.
 * M11 drops the legacy surface and can fold the two tables together.
 */

import { createHash } from "node:crypto";

/** One page of the log; the export has its own, larger cap. */
export const AUDIT_PAGE = { default: 50, min: 1, max: 100 } as const;
/** Rows in one CSV export. A larger range needs a second request. */
export const AUDIT_EXPORT_LIMIT = 5000;
/** Rows the tamper check recomputes per call. */
export const AUDIT_VERIFY_LIMIT = 1000;
/** The hash before the first row. */
export const AUDIT_GENESIS_HASH = "";

/** What a caller may write; `createdAt` defaults to now. */
export type AuditWrite = {
  actorId: string;
  action: string;
  targetId: string;
  role?: string;
  requestId?: string;
  method?: string;
  path?: string;
  createdAt?: Date;
};

/** A row's content, before it is stored. */
export type AuditEntry = {
  actorId: string;
  role: string;
  action: string;
  targetId: string;
  requestId: string;
  method: string;
  path: string;
  createdAt: Date;
};

export type AuditRecord = AuditEntry & {
  id: string;
  seq: number;
  prevHash: string;
  hash: string;
};

export type AuditFilter = {
  actorId?: string;
  action?: string;
  targetId?: string;
  from?: Date;
  to?: Date;
};

export type AuditPage = {
  items: AuditRecord[];
  /** `seq` of the last returned row, or null at the end of the log. */
  nextCursor: string | null;
};

export type AuditDetail = {
  record: AuditRecord;
  previous: AuditRecord | null;
};

export type AuditVerification = {
  checked: number;
  intact: boolean;
  firstBrokenSeq: number | null;
  headSeq: number | null;
};

export interface AuditStore {
  append(input: AuditWrite): Promise<AuditRecord>;
  /** Newest first; `afterSeq` pages towards older rows. */
  list(
    query: AuditFilter & { limit: number; afterSeq?: number },
  ): Promise<AuditPage>;
  get(id: string): Promise<AuditDetail>;
  /** Recompute the newest `limit` rows. */
  verify(limit: number): Promise<AuditVerification>;
  /** Oldest first, for a readable CSV. */
  export(query: AuditFilter & { limit: number }): Promise<AuditRecord[]>;
}

/** The one canonical serialization the chain hashes. */
export function auditHash(entry: AuditEntry, prevHash: string): string {
  return createHash("sha256")
    .update(
      [
        prevHash,
        entry.actorId,
        entry.role,
        entry.action,
        entry.targetId,
        entry.requestId,
        entry.method,
        entry.path,
        entry.createdAt.toISOString(),
      ].join("\n"),
    )
    .digest("hex");
}

/** Fill the optional fields so every stored row has the same shape. */
export function auditEntry(input: AuditWrite): AuditEntry {
  return {
    actorId: input.actorId,
    role: input.role ?? "",
    action: input.action,
    targetId: input.targetId,
    requestId: input.requestId ?? "",
    method: input.method ?? "",
    path: input.path ?? "",
    createdAt: input.createdAt ?? new Date(),
  };
}

/**
 * `rows` ascending by `seq`. The first row's own hash is checked, its link is
 * not (its predecessor is outside the window); every later row must hash to its
 * stored value and point at the previous row's hash.
 */
export function verifyChain(rows: AuditRecord[]): {
  intact: boolean;
  firstBrokenSeq: number | null;
} {
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const selfOk = row.hash === auditHash(row, row.prevHash);
    const linkOk = index === 0 || row.prevHash === rows[index - 1].hash;
    if (!selfOk || !linkOk) return { intact: false, firstBrokenSeq: row.seq };
  }
  return { intact: true, firstBrokenSeq: null };
}

const CSV_COLUMNS = [
  "seq",
  "createdAt",
  "actorId",
  "role",
  "action",
  "targetId",
  "requestId",
  "method",
  "path",
  "hash",
  "prevHash",
] as const;

/** RFC 4180 quoting: a field with a comma, quote or newline is quoted. */
function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function auditCsv(rows: AuditRecord[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const row of rows) {
    lines.push(
      [
        String(row.seq),
        row.createdAt.toISOString(),
        row.actorId,
        row.role,
        row.action,
        row.targetId,
        row.requestId,
        row.method,
        row.path,
        row.hash,
        row.prevHash,
      ]
        .map(csvField)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}
