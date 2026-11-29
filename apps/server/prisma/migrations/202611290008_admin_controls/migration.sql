-- Operator controls for apps and developer API keys (M9 task 14).
-- A status/revocation reason is stored so the developer (and the next operator)
-- can see why it happened; the audit row records who did it.

ALTER TABLE "MiniApp"
  ADD COLUMN "statusReason" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "statusChangedAt" TIMESTAMP(3);

ALTER TABLE "DeveloperApiKey"
  ADD COLUMN "revokeReason" TEXT NOT NULL DEFAULT '';
