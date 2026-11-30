-- `MiniApp.developerId` names a developer account (`Developer`), not the user
-- that owns it.
--
-- Every `/api/v1` module scopes a Mini App through `MiniApp.developerId` and
-- writes the id of the caller's `Developer` row into it (ADR 024, ADR 025,
-- ADR 030). The column still referenced `User`, so:
--
--   * `POST /api/v1/apps` failed the foreign key and answered 404,
--   * an owner's `GET /api/v1/apps` was empty because it filtered by a
--     `Developer` id that no app row carried,
--   * every project, build, version, release and crash read answered 404.
--
-- M9's in-memory stores could not see this: only PostgreSQL enforces it.

-- 1. A developer account for every existing app owner that has none yet. The
--    row mirrors what signing in to the Developer Center creates.
INSERT INTO "Developer" (
  "id",
  "userId",
  "displayName",
  "contactEmail",
  "website",
  "country",
  "status",
  "createdAt",
  "updatedAt"
)
SELECT
  gen_random_uuid(),
  u."id",
  COALESCE(NULLIF(u."nickname", ''), u."qchatId"),
  COALESCE(u."email", ''),
  '',
  '',
  'ACTIVE',
  now(),
  now()
FROM "User" u
WHERE u."id" IN (SELECT DISTINCT "developerId" FROM "MiniApp")
  AND NOT EXISTS (SELECT 1 FROM "Developer" d WHERE d."userId" = u."id");

-- 2. That account needs its OWNER membership, or no one can manage the app.
INSERT INTO "DeveloperMember" ("id", "developerId", "userId", "role", "createdAt")
SELECT gen_random_uuid(), d."id", d."userId", 'OWNER', now()
FROM "Developer" d
WHERE d."userId" IN (SELECT DISTINCT "developerId" FROM "MiniApp")
  AND NOT EXISTS (
    SELECT 1
    FROM "DeveloperMember" m
    WHERE m."developerId" = d."id" AND m."userId" = d."userId"
  );

-- 3. Point every app at its owner's developer account.
UPDATE "MiniApp" m
SET "developerId" = d."id"
FROM "Developer" d
WHERE d."userId" = m."developerId";

-- 4. Replace the foreign key. A row left pointing at a user id fails here
--    instead of silently staying unreachable.
ALTER TABLE "MiniApp" DROP CONSTRAINT "MiniApp_developerId_fkey";
ALTER TABLE "MiniApp"
  ADD CONSTRAINT "MiniApp_developerId_fkey"
  FOREIGN KEY ("developerId") REFERENCES "Developer"("id")
  ON UPDATE CASCADE ON DELETE CASCADE;
