CREATE TABLE "FileAsset" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "uploaderId" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'S3',
    "storageKey" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "verifiedMimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "category" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'STAGED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "FileAsset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FileAsset_storageKey_key" ON "FileAsset"("storageKey");
CREATE INDEX "FileAsset_tenantId_category_status_idx" ON "FileAsset"("tenantId", "category", "status");
CREATE INDEX "FileAsset_uploaderId_status_idx" ON "FileAsset"("uploaderId", "status");
CREATE INDEX "FileAsset_entityType_entityId_idx" ON "FileAsset"("entityType", "entityId");
CREATE INDEX "FileAsset_status_createdAt_idx" ON "FileAsset"("status", "createdAt");

ALTER TABLE "FileAsset" ADD CONSTRAINT "FileAsset_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FileAsset" ADD CONSTRAINT "FileAsset_uploaderId_fkey"
  FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
