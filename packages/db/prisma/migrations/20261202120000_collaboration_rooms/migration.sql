-- CreateEnum
CREATE TYPE "DocumentVisibility" AS ENUM ('PRIVATE', 'SHARED');

-- CreateEnum
CREATE TYPE "CollaboratorRole" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');

-- AlterTable
ALTER TABLE "Drawing" ADD COLUMN     "shareToken" TEXT,
ADD COLUMN     "visibility" "DocumentVisibility" NOT NULL DEFAULT 'PRIVATE';

-- CreateTable
CREATE TABLE "DrawingMember" (
    "id" TEXT NOT NULL,
    "drawingId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "CollaboratorRole" NOT NULL DEFAULT 'VIEWER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DrawingMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DrawingComment" (
    "id" TEXT NOT NULL,
    "drawingId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "y" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reaction" TEXT,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DrawingComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DrawingMember_drawingId_email_key" ON "DrawingMember"("drawingId", "email");

-- CreateIndex
CREATE INDEX "DrawingComment_drawingId_createdAt_idx" ON "DrawingComment"("drawingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Drawing_shareToken_key" ON "Drawing"("shareToken");

-- AddForeignKey
ALTER TABLE "DrawingMember" ADD CONSTRAINT "DrawingMember_drawingId_fkey" FOREIGN KEY ("drawingId") REFERENCES "Drawing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DrawingComment" ADD CONSTRAINT "DrawingComment_drawingId_fkey" FOREIGN KEY ("drawingId") REFERENCES "Drawing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

