-- CreateTable
CREATE TABLE "AppRelease" (
    "id" UUID NOT NULL,
    "platform" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "build" INTEGER NOT NULL DEFAULT 0,
    "url" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "force" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppRelease_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AppRelease_platform_version_key" ON "AppRelease"("platform", "version");

-- CreateIndex
CREATE INDEX "AppRelease_platform_enabled_idx" ON "AppRelease"("platform", "enabled");
