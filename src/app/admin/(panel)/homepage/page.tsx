import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSiteSettings, googleFontsUrl, themeCss } from "@/lib/settings";
import { sanitizeLayout } from "@/lib/homepage/schema";
import { articleIdsOf, getLayoutRow, loadCards } from "@/lib/homepage/server";
import { listSnapshots } from "./snapshots";
import { HomepageBuilder } from "./HomepageBuilder";

export const metadata = { title: "Homepage" };
export const dynamic = "force-dynamic";

export default async function HomepageBuilderPage() {
  await requireAdmin();
  const [row, settings, snapshots, editions] = await Promise.all([
    getLayoutRow(),
    getSiteSettings(),
    listSnapshots(),
    db.edition.findMany({
      orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        label: true,
        _count: { select: { articles: { where: { status: "PUBLISHED" } } } },
      },
    }),
  ]);
  const draft = sanitizeLayout(row.draft);
  const cards = await loadCards(articleIdsOf(draft.blocks));
  const draftIsLive = JSON.stringify(sanitizeLayout(row.published)) === JSON.stringify(draft);

  return (
    <>
      {/* The builder canvas uses the public site's fonts and colors, scoped to
          .hp-theme so the rest of the admin keeps its neutral look. */}
      <link
        rel="stylesheet"
        href={googleFontsUrl([settings.headingFont, settings.bodyFont, settings.uiFont])}
        precedence="default"
      />
      <style href="hp-builder-theme" precedence="high">
        {themeCss(settings).replace(":root", ".hp-theme")}
      </style>
      <HomepageBuilder
        initialLayout={draft}
        initialCards={cards}
        initialSnapshots={snapshots}
        editions={editions.map((e) => ({ id: e.id, label: e.label, count: e._count.articles }))}
        publishedAt={row.publishedAt?.toISOString() ?? null}
        draftIsLive={draftIsLive}
      />
    </>
  );
}
