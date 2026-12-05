-- Reverts 20261205130000_drop_legacy_blob_columns: re-adds the legacy key columns
-- and refills them from Asset, so code from before the Asset table works again.
ALTER TABLE "Folder" ADD COLUMN "coverKey" TEXT;
UPDATE "Folder" f SET "coverKey" = a."storageKey" FROM "Asset" a WHERE a."id" = f."coverAssetId";

ALTER TABLE "Drawing" ADD COLUMN "thumbnailKey" TEXT;
UPDATE "Drawing" d SET "thumbnailKey" = a."storageKey" FROM "Asset" a WHERE a."id" = d."thumbnailAssetId";

ALTER TABLE "DrawingFile" ALTER COLUMN "assetId" DROP NOT NULL,
ADD COLUMN "mimeType" TEXT,
ADD COLUMN "size" INTEGER,
ADD COLUMN "storageKey" TEXT;
UPDATE "DrawingFile" df SET "mimeType" = a."mime", "size" = a."bytes", "storageKey" = a."storageKey"
  FROM "Asset" a WHERE a."id" = df."assetId";
ALTER TABLE "DrawingFile" ALTER COLUMN "mimeType" SET NOT NULL,
ALTER COLUMN "size" SET NOT NULL,
ALTER COLUMN "storageKey" SET NOT NULL;
