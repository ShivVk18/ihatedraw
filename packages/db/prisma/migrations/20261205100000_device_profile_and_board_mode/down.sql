-- Reverts 20261205100000_device_profile_and_board_mode.
-- Only drops columns this migration added; no pre-existing data is touched.
ALTER TABLE "Drawing" DROP COLUMN "field",
DROP COLUMN "language",
DROP COLUMN "mode";

ALTER TABLE "User" DROP COLUMN "displayName",
DROP COLUMN "field",
DROP COLUMN "language",
DROP COLUMN "level",
DROP COLUMN "liteMode",
DROP COLUMN "onboardedAt",
DROP COLUMN "technicalWords",
DROP COLUMN "updatedAt",
DROP COLUMN "useCase";
