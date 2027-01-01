CREATE TYPE "UserAccess" AS ENUM ('GROUP', 'INVITE');

ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL,
ADD COLUMN     "access" "UserAccess",
ADD COLUMN     "googleSub" TEXT,
ADD COLUMN     "invitedById" TEXT,
ADD COLUMN     "lastSignInAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_googleSub_key" ON "User"("googleSub");

ALTER TABLE "User" ADD CONSTRAINT "User_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
