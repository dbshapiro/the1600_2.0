-- CreateEnum
CREATE TYPE "FlagKind" AS ENUM ('MISSING_TEXT', 'UNPLACED_TEXT', 'OTHER');

-- CreateTable
CREATE TABLE "ContentFlag" (
    "id" TEXT NOT NULL,
    "kind" "FlagKind" NOT NULL DEFAULT 'MISSING_TEXT',
    "field" TEXT NOT NULL DEFAULT 'body',
    "message" TEXT NOT NULL,
    "anchorText" TEXT NOT NULL DEFAULT '',
    "importItemId" TEXT,
    "importJobId" TEXT,
    "articleId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentFlag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentFlag_articleId_resolvedAt_idx" ON "ContentFlag"("articleId", "resolvedAt");

-- CreateIndex
CREATE INDEX "ContentFlag_importItemId_idx" ON "ContentFlag"("importItemId");

-- CreateIndex
CREATE INDEX "ContentFlag_importJobId_idx" ON "ContentFlag"("importJobId");

-- AddForeignKey
ALTER TABLE "ContentFlag" ADD CONSTRAINT "ContentFlag_importItemId_fkey" FOREIGN KEY ("importItemId") REFERENCES "ImportItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentFlag" ADD CONSTRAINT "ContentFlag_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE CASCADE ON UPDATE CASCADE;
