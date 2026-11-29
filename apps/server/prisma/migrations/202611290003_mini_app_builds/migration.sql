-- CreateTable
CREATE TABLE "MiniAppBuild" (
    "id" UUID NOT NULL,
    "miniAppId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "sourceRevision" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "requestedBy" UUID NOT NULL,
    "cancelRequestedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "errorCode" TEXT NOT NULL DEFAULT '',
    "errorMessage" TEXT NOT NULL DEFAULT '',
    "diagnostics" JSONB,
    "logText" TEXT NOT NULL DEFAULT '',
    "artifactKey" TEXT NOT NULL DEFAULT '',
    "artifactSha256" TEXT NOT NULL DEFAULT '',
    "artifactBytes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MiniAppBuild_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MiniAppBuild_miniAppId_version_key" ON "MiniAppBuild"("miniAppId", "version");

-- CreateIndex
CREATE INDEX "MiniAppBuild_projectId_createdAt_idx" ON "MiniAppBuild"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "MiniAppBuild_miniAppId_createdAt_idx" ON "MiniAppBuild"("miniAppId", "createdAt");

-- CreateIndex
CREATE INDEX "MiniAppBuild_status_createdAt_idx" ON "MiniAppBuild"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "MiniAppBuild" ADD CONSTRAINT "MiniAppBuild_miniAppId_fkey" FOREIGN KEY ("miniAppId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MiniAppBuild" ADD CONSTRAINT "MiniAppBuild_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "MiniAppProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
