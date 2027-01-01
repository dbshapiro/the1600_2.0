-- HomepageLayout now also holds the header's and footer's designs, as rows with their own id.
-- Snapshots say which design they're of; every existing one is of the homepage.
ALTER TABLE "HomepageSnapshot" ADD COLUMN "design" TEXT NOT NULL DEFAULT 'home';
