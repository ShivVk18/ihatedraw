-- Contract step for 20261205120000_assets. Deploy this only after the code that reads
-- Asset (not the legacy key columns) is live.

-- Catch rows written by old code between the two deploys.
INSERT INTO "Asset" ("id", "ownerId", "drawingId", "kind", "storageKey", "mime", "bytes", "status", "createdAt")
SELECT 'ast_' || md5(df."storageKey"), d."ownerId", df."drawingId", 'BOARD_FILE', df."storageKey", df."mimeType", df."size", 'READY', df."createdAt"
  FROM "DrawingFile" df JOIN "Drawing" d ON d."id" = df."drawingId"
 WHERE df."assetId" IS NULL
ON CONFLICT ("storageKey") DO NOTHING;
UPDATE "DrawingFile" df SET "assetId" = a."id" FROM "Asset" a WHERE df."assetId" IS NULL AND a."storageKey" = df."storageKey";

INSERT INTO "Asset" ("id", "ownerId", "drawingId", "kind", "storageKey", "mime", "bytes", "status", "createdAt")
SELECT 'ast_' || md5(d."thumbnailKey"), d."ownerId", d."id", 'THUMBNAIL', d."thumbnailKey", 'image/png', 0, 'READY', d."updatedAt"
  FROM "Drawing" d WHERE d."thumbnailKey" IS NOT NULL AND d."thumbnailAssetId" IS NULL
ON CONFLICT ("storageKey") DO NOTHING;
UPDATE "Drawing" d SET "thumbnailAssetId" = a."id" FROM "Asset" a WHERE d."thumbnailAssetId" IS NULL AND a."storageKey" = d."thumbnailKey";

-- AlterTable
ALTER TABLE "Drawing" DROP COLUMN "thumbnailKey";

-- AlterTable
ALTER TABLE "DrawingFile" DROP COLUMN "mimeType",
DROP COLUMN "size",
DROP COLUMN "storageKey",
ALTER COLUMN "assetId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Folder" DROP COLUMN "coverKey";
