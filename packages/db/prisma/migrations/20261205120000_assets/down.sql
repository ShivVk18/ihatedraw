-- Reverts 20261205120000_assets.
-- The legacy key columns (thumbnailKey, coverKey, DrawingFile.storageKey/mimeType/size)
-- still hold every key, so dropping the Asset table loses nothing the old code needs.
-- (Rolling back past 20261205130000 first runs its down.sql, which refills the legacy
-- columns from Asset, including blobs uploaded after this migration.)
ALTER TABLE "Folder" DROP CONSTRAINT "Folder_coverAssetId_fkey";
ALTER TABLE "Drawing" DROP CONSTRAINT "Drawing_thumbnailAssetId_fkey";
ALTER TABLE "DrawingFile" DROP CONSTRAINT "DrawingFile_assetId_fkey";

DROP INDEX "Folder_coverAssetId_key";
DROP INDEX "Drawing_thumbnailAssetId_key";
DROP INDEX "DrawingFile_assetId_idx";

ALTER TABLE "Folder" DROP COLUMN "coverAssetId";
ALTER TABLE "Drawing" DROP COLUMN "thumbnailAssetId";
ALTER TABLE "DrawingFile" DROP COLUMN "assetId";

DROP TABLE "Asset";
DROP TYPE "AssetStatus";
DROP TYPE "AssetKind";
