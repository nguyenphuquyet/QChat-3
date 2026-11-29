-- CreateTable
CREATE TABLE "MiniAppAuditEvent" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "actorId" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT '',
    "action" TEXT NOT NULL,
    "targetId" TEXT NOT NULL DEFAULT '',
    "requestId" TEXT NOT NULL DEFAULT '',
    "method" TEXT NOT NULL DEFAULT '',
    "path" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "prevHash" TEXT NOT NULL DEFAULT '',
    "hash" TEXT NOT NULL,

    CONSTRAINT "MiniAppAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MiniAppAuditEvent_seq_key" ON "MiniAppAuditEvent"("seq");

-- CreateIndex
CREATE INDEX "MiniAppAuditEvent_createdAt_seq_idx" ON "MiniAppAuditEvent"("createdAt", "seq");

-- CreateIndex
CREATE INDEX "MiniAppAuditEvent_action_createdAt_idx" ON "MiniAppAuditEvent"("action", "createdAt");

-- CreateIndex
CREATE INDEX "MiniAppAuditEvent_actorId_createdAt_idx" ON "MiniAppAuditEvent"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "MiniAppAuditEvent_targetId_createdAt_idx" ON "MiniAppAuditEvent"("targetId", "createdAt");

-- Append-only guard (ADR 034). The API has no update/delete route; this trigger
-- also stops a direct SQL edit or truncation from rewriting history. A row edit
-- would in any case break the prevHash/hash chain checked by `GET /api/v1/audit`.
CREATE OR REPLACE FUNCTION "MiniAppAuditEvent_append_only"()
RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'MiniAppAuditEvent is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MiniAppAuditEvent_no_update_delete"
BEFORE UPDATE OR DELETE ON "MiniAppAuditEvent"
FOR EACH ROW EXECUTE FUNCTION "MiniAppAuditEvent_append_only"();

CREATE TRIGGER "MiniAppAuditEvent_no_truncate"
BEFORE TRUNCATE ON "MiniAppAuditEvent"
FOR EACH STATEMENT EXECUTE FUNCTION "MiniAppAuditEvent_append_only"();
