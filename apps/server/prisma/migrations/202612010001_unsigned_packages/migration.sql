-- Packages are unsigned (ADR 042).
--
-- `MiniAppPackage.keyId` named the Ed25519 key that signed the manifest. The
-- build worker no longer signs, the installers no longer verify a signature,
-- and nothing reads the column, so it goes away.
--
-- Existing rows need no rewrite: the manifest column already holds the whole
-- manifest and older archives may still contain `signature.ed25519`, which the
-- verifier accepts and ignores. A deployment that keeps the old signing service
-- around can drop it after this migration.

ALTER TABLE "MiniAppPackage" DROP COLUMN "keyId";
