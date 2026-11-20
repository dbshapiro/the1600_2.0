-- DropIndex
DROP INDEX "Article_editionId_idx";

-- DropIndex
DROP INDEX "Article_slug_key";

-- CreateIndex
CREATE INDEX "Article_slug_idx" ON "Article"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Article_editionId_slug_key" ON "Article"("editionId", "slug");

