CREATE TYPE "Role" AS ENUM ('QUETTAADMIN', 'EDIT_SHARE', 'EDIT', 'VIEW_DRAFTS');

-- Until now everyone could edit and invite, so that's what people keep.
ALTER TABLE "User" ADD COLUMN "role" "Role" NOT NULL DEFAULT 'EDIT_SHARE';
-- The password login is whoever set the site up.
UPDATE "User" SET "role" = 'QUETTAADMIN' WHERE "passwordHash" IS NOT NULL;
-- No default from here on: new accounts must always be given a role on purpose.
ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
