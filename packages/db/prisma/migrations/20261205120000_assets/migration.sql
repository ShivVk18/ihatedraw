-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('BOARD_FILE', 'THUMBNAIL', 'COVER');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('PENDING', 'READY');

-- AlterTable
ALTER TABLE "Drawing" ADD COLUMN     "thumbnailAssetId" TEXT;

-- AlterTable
ALTER TABLE "DrawingFile" ADD COLUMN     "assetId" TEXT;

-- AlterTable
ALTER TABLE "Folder" ADD COLUMN     "coverAssetId" TEXT;

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "drawingId" TEXT,
    "folderId" TEXT,
    "kind" "AssetKind" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "status" "AssetStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Asset_storageKey_key" ON "Asset"("storageKey");

-- CreateIndex
CREATE INDEX "Asset_drawingId_idx" ON "Asset"("drawingId");

-- CreateIndex
CREATE INDEX "Asset_folderId_idx" ON "Asset"("folderId");

-- CreateIndex
CREATE INDEX "Asset_status_createdAt_idx" ON "Asset"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Drawing_thumbnailAssetId_key" ON "Drawing"("thumbnailAssetId");

-- CreateIndex
CREATE INDEX "DrawingFile_assetId_idx" ON "DrawingFile"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "Folder_coverAssetId_key" ON "Folder"("coverAssetId");

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_coverAssetId_fkey" FOREIGN KEY ("coverAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Drawing" ADD CONSTRAINT "Drawing_thumbnailAssetId_fkey" FOREIGN KEY ("thumbnailAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DrawingFile" ADD CONSTRAINT "DrawingFile_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_drawingId_fkey" FOREIGN KEY ("drawingId") REFERENCES "Drawing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: one READY Asset per existing blob key. No blob moves; the keys stay the same.
INSERT INTO "Asset" ("id", "ownerId", "drawingId", "kind", "storageKey", "mime", "bytes", "status", "createdAt")
SELECT 'ast_' || md5(df."storageKey"), d."ownerId", df."drawingId", 'BOARD_FILE', df."storageKey", df."mimeType", df."size", 'READY', df."createdAt"
  FROM "DrawingFile" df JOIN "Drawing" d ON d."id" = df."drawingId"
ON CONFLICT ("storageKey") DO NOTHING;

UPDATE "DrawingFile" df SET "assetId" = a."id" FROM "Asset" a WHERE a."storageKey" = df."storageKey";

INSERT INTO "Asset" ("id", "ownerId", "drawingId", "kind", "storageKey", "mime", "bytes", "status", "createdAt")
SELECT 'ast_' || md5(d."thumbnailKey"), d."ownerId", d."id", 'THUMBNAIL', d."thumbnailKey", 'image/png', 0, 'READY', d."updatedAt"
  FROM "Drawing" d WHERE d."thumbnailKey" IS NOT NULL
ON CONFLICT ("storageKey") DO NOTHING;

UPDATE "Drawing" d SET "thumbnailAssetId" = a."id" FROM "Asset" a WHERE a."storageKey" = d."thumbnailKey";

INSERT INTO "Asset" ("id", "ownerId", "folderId", "kind", "storageKey", "mime", "bytes", "status", "createdAt")
SELECT 'ast_' || md5(f."coverKey"), f."ownerId", f."id", 'COVER', f."coverKey",
       CASE lower(substring(f."coverKey" from '\.([A-Za-z0-9]+)$'))
         WHEN 'png' THEN 'image/png' WHEN 'jpg' THEN 'image/jpeg' WHEN 'jpeg' THEN 'image/jpeg'
         WHEN 'webp' THEN 'image/webp' WHEN 'gif' THEN 'image/gif' ELSE 'application/octet-stream' END,
       0, 'READY', f."updatedAt"
  FROM "Folder" f WHERE f."coverKey" IS NOT NULL
ON CONFLICT ("storageKey") DO NOTHING;

UPDATE "Folder" f SET "coverAssetId" = a."id" FROM "Asset" a WHERE a."storageKey" = f."coverKey";
