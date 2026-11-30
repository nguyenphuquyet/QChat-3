-- Retire the legacy QApp review surface (M11 task 10).
-- `/api/v1` never writes a review record or a permission-approval request: a
-- package is verified by the compiler, permissions are declared in the signed
-- manifest and granted at install time (ADR 032). The two tables and the two
-- legacy-only version columns are dropped after the code stopped reading them.

ALTER TABLE "MiniAppVersion"
  DROP COLUMN "format",
  DROP COLUMN "sdkVersion";

DROP TABLE "MiniAppReview";
DROP TABLE "MiniAppPermissionRequest";
