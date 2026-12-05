-- Reverts 20261205110000_share_grants.
-- Grants and the link role are dropped. Postgres cannot drop an enum value, so the
-- enum is recreated without COMMENTER; any COMMENTER member becomes a VIEWER first.
DROP TABLE "ShareGrant";

ALTER TABLE "Drawing" DROP COLUMN "shareRole";

UPDATE "DrawingMember" SET "role" = 'VIEWER' WHERE "role" = 'COMMENTER';
ALTER TYPE "CollaboratorRole" RENAME TO "CollaboratorRole_old";
CREATE TYPE "CollaboratorRole" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');
ALTER TABLE "DrawingMember" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "DrawingMember" ALTER COLUMN "role" TYPE "CollaboratorRole" USING ("role"::text::"CollaboratorRole");
ALTER TABLE "DrawingMember" ALTER COLUMN "role" SET DEFAULT 'VIEWER';
DROP TYPE "CollaboratorRole_old";
