-- CreateTable
CREATE TABLE "Theme" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "colorPrimary" TEXT NOT NULL,
    "colorAccent" TEXT NOT NULL,
    "colorBg" TEXT NOT NULL,
    "colorText" TEXT NOT NULL,
    "colorMuted" TEXT NOT NULL,
    "colorBorder" TEXT NOT NULL,
    "headingFont" TEXT NOT NULL,
    "bodyFont" TEXT NOT NULL,
    "uiFont" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Theme_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Theme_nameKey_key" ON "Theme"("nameKey");


-- The starter themes. They're added here rather than in the seed because a
-- migration runs only once, so a restart never brings back a deleted one.
-- The dates only set their order in the list.
INSERT INTO "Theme" ("id", "name", "nameKey", "colorPrimary", "colorAccent", "colorBg", "colorText", "colorMuted", "colorBorder", "headingFont", "bodyFont", "uiFont", "createdAt") VALUES
    ('theme-classic-nyt', 'Classic NYT', 'classic nyt', '#121212', '#326891', '#ffffff', '#222222', '#5a5a5a', '#dfdfdf', 'Old Standard TT', 'Libre Baskerville', 'Libre Franklin', '2026-01-01 00:00:00'),
    ('theme-crimson', 'Crimson', 'crimson', '#1a1a1a', '#8c1515', '#ffffff', '#2e2d29', '#6b6b6b', '#e0dcd5', 'Source Serif 4', 'Source Serif 4', 'Source Sans 3', '2026-01-01 00:00:01'),
    ('theme-navy', 'Navy', 'navy', '#0b2545', '#c9a227', '#fbfaf7', '#1f2933', '#5f6b7a', '#d9dde3', 'Playfair Display', 'Merriweather', 'IBM Plex Sans', '2026-01-01 00:00:02'),
    ('theme-modern-sans', 'Modern sans', 'modern sans', '#111827', '#2563eb', '#ffffff', '#1f2937', '#6b7280', '#e5e7eb', 'Archivo', 'Inter', 'Inter', '2026-01-01 00:00:03'),
    ('theme-default', 'Default', 'default', '#111111', '#8b1a1a', '#ffffff', '#222222', '#666666', '#dddddd', 'Playfair Display', 'Source Serif 4', 'Inter', '2026-01-01 00:00:04');
