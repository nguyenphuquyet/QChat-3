-- CreateTable
CREATE TABLE "MiniAppCrash" (
    "id" UUID NOT NULL,
    "miniAppId" UUID NOT NULL,
    "version" TEXT NOT NULL DEFAULT '',
    "platform" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL,
    "stack" TEXT NOT NULL DEFAULT '',
    "fingerprint" TEXT NOT NULL,
    "userId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MiniAppCrash_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MiniAppCrash_miniAppId_createdAt_idx" ON "MiniAppCrash"("miniAppId", "createdAt");

-- CreateIndex
CREATE INDEX "MiniAppCrash_miniAppId_fingerprint_idx" ON "MiniAppCrash"("miniAppId", "fingerprint");

-- CreateIndex
CREATE INDEX "MiniAppCrash_fingerprint_idx" ON "MiniAppCrash"("fingerprint");

-- AddForeignKey
ALTER TABLE "MiniAppCrash" ADD CONSTRAINT "MiniAppCrash_miniAppId_fkey" FOREIGN KEY ("miniAppId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;
