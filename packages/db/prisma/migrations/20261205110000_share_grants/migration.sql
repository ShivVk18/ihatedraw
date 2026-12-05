-- AlterEnum
ALTER TYPE "CollaboratorRole" ADD VALUE 'COMMENTER';

-- AlterTable
ALTER TABLE "Drawing" ADD COLUMN     "shareRole" "CollaboratorRole" NOT NULL DEFAULT 'EDITOR';

-- CreateTable
CREATE TABLE "ShareGrant" (
    "drawingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "CollaboratorRole" NOT NULL,
    "shareToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastOpenedAt" TIMESTAMP(3),

    CONSTRAINT "ShareGrant_pkey" PRIMARY KEY ("drawingId","userId")
);

-- CreateIndex
CREATE INDEX "ShareGrant_userId_lastOpenedAt_idx" ON "ShareGrant"("userId", "lastOpenedAt");

-- AddForeignKey
ALTER TABLE "ShareGrant" ADD CONSTRAINT "ShareGrant_drawingId_fkey" FOREIGN KEY ("drawingId") REFERENCES "Drawing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShareGrant" ADD CONSTRAINT "ShareGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

