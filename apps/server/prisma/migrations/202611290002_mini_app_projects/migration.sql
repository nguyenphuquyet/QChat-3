-- CreateTable
CREATE TABLE "MiniAppProject" (
    "id" UUID NOT NULL,
    "miniAppId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "storageKey" TEXT NOT NULL DEFAULT '',
    "sourceSha256" TEXT NOT NULL DEFAULT '',
    "sourceBytes" INTEGER NOT NULL DEFAULT 0,
    "sourceRevision" INTEGER NOT NULL DEFAULT 0,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MiniAppProject_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MiniAppProject_miniAppId_updatedAt_idx" ON "MiniAppProject"("miniAppId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MiniAppProject_miniAppId_slug_key" ON "MiniAppProject"("miniAppId", "slug");

-- AddForeignKey
ALTER TABLE "MiniAppProject" ADD CONSTRAINT "MiniAppProject_miniAppId_fkey" FOREIGN KEY ("miniAppId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;
