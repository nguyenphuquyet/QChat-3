-- CreateTable
CREATE TABLE "MiniAppPackage" (
    "id" UUID NOT NULL,
    "miniAppId" UUID NOT NULL,
    "buildId" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "keyId" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MiniAppPackage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MiniAppPackage_buildId_key" ON "MiniAppPackage"("buildId");

-- CreateIndex
CREATE UNIQUE INDEX "MiniAppPackage_miniAppId_version_key" ON "MiniAppPackage"("miniAppId", "version");

-- CreateIndex
CREATE INDEX "MiniAppPackage_miniAppId_createdAt_idx" ON "MiniAppPackage"("miniAppId", "createdAt");

-- AddForeignKey
ALTER TABLE "MiniAppPackage" ADD CONSTRAINT "MiniAppPackage_miniAppId_fkey" FOREIGN KEY ("miniAppId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MiniAppPackage" ADD CONSTRAINT "MiniAppPackage_buildId_fkey" FOREIGN KEY ("buildId") REFERENCES "MiniAppBuild"("id") ON DELETE CASCADE ON UPDATE CASCADE;
