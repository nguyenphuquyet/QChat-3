-- CreateTable
CREATE TABLE "MiniAppVersionState" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "miniAppId" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
    "releaseNotes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "MiniAppVersionState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MiniAppChannelRelease" (
    "id" UUID NOT NULL,
    "miniAppId" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "versionId" UUID NOT NULL,
    "previousVersionId" UUID,
    "rolloutPercent" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MiniAppChannelRelease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MiniAppReleaseEvent" (
    "id" UUID NOT NULL,
    "miniAppId" UUID NOT NULL,
    "releaseId" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "versionId" UUID NOT NULL,
    "fromVersionId" UUID,
    "rolloutPercent" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MiniAppReleaseEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MiniAppVersionState_packageId_key" ON "MiniAppVersionState"("packageId");

-- CreateIndex
CREATE UNIQUE INDEX "MiniAppVersionState_miniAppId_version_key" ON "MiniAppVersionState"("miniAppId", "version");

-- CreateIndex
CREATE INDEX "MiniAppVersionState_miniAppId_publishedAt_idx" ON "MiniAppVersionState"("miniAppId", "publishedAt");

-- CreateIndex
CREATE INDEX "MiniAppVersionState_status_idx" ON "MiniAppVersionState"("status");

-- CreateIndex
CREATE UNIQUE INDEX "MiniAppChannelRelease_miniAppId_channel_key" ON "MiniAppChannelRelease"("miniAppId", "channel");

-- CreateIndex
CREATE INDEX "MiniAppChannelRelease_miniAppId_updatedAt_idx" ON "MiniAppChannelRelease"("miniAppId", "updatedAt");

-- CreateIndex
CREATE INDEX "MiniAppReleaseEvent_miniAppId_createdAt_idx" ON "MiniAppReleaseEvent"("miniAppId", "createdAt");

-- AddForeignKey
ALTER TABLE "MiniAppVersionState" ADD CONSTRAINT "MiniAppVersionState_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "MiniAppPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MiniAppVersionState" ADD CONSTRAINT "MiniAppVersionState_miniAppId_fkey" FOREIGN KEY ("miniAppId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MiniAppChannelRelease" ADD CONSTRAINT "MiniAppChannelRelease_miniAppId_fkey" FOREIGN KEY ("miniAppId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MiniAppChannelRelease" ADD CONSTRAINT "MiniAppChannelRelease_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "MiniAppVersionState"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MiniAppChannelRelease" ADD CONSTRAINT "MiniAppChannelRelease_previousVersionId_fkey" FOREIGN KEY ("previousVersionId") REFERENCES "MiniAppVersionState"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MiniAppReleaseEvent" ADD CONSTRAINT "MiniAppReleaseEvent_miniAppId_fkey" FOREIGN KEY ("miniAppId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MiniAppReleaseEvent" ADD CONSTRAINT "MiniAppReleaseEvent_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "MiniAppChannelRelease"("id") ON DELETE CASCADE ON UPDATE CASCADE;
