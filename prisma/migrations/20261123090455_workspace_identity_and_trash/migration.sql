-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityType" ADD VALUE 'FOLDER_TRASHED';
ALTER TYPE "ActivityType" ADD VALUE 'FOLDER_RESTORED';
ALTER TYPE "ActivityType" ADD VALUE 'DRAWING_TRASHED';
ALTER TYPE "ActivityType" ADD VALUE 'DRAWING_RESTORED';

-- AlterTable
ALTER TABLE "Drawing" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Folder" ADD COLUMN     "color" TEXT NOT NULL DEFAULT 'stone',
ADD COLUMN     "coverKey" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "icon" TEXT NOT NULL DEFAULT 'folder',
ADD COLUMN     "isPinned" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "workspaceName" TEXT NOT NULL DEFAULT 'My Workspace';
