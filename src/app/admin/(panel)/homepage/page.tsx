import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { atLeast } from "@/lib/roles";
import { SiteFonts } from "@/components/site/SiteFonts";
import { getSiteSettings, themeCss } from "@/lib/settings";
import { sanitizeLayout } from "@/lib/homepage/schema";
import { categoryOptions } from "@/lib/articles/options";
import { articleIdsOf, getLayoutRow, loadCards } from "@/lib/homepage/server";
import { listSnapshots } from "./snapshots";
import { HomepageBuilder } from "./HomepageBuilder";

export const metadata = { title: "Homepage" };
export const dynamic = "force-dynamic";

export default async function HomepageBuilderPage() {
  const me = await requireAdmin();
  const [row, settings, snapshots, editions, categories] = await Promise.all([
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
    categoryOptions(),
  ]);
  const draft = sanitizeLayout(row.draft);
  const cards = await loadCards(articleIdsOf(draft.blocks));
  const draftIsLive = JSON.stringify(sanitizeLayout(row.published)) === JSON.stringify(draft);

  return (
    <>
      {/* The builder canvas uses the public site's fonts and colors, scoped to
          .hp-theme so the rest of the admin keeps its neutral look. */}
      <SiteFonts settings={settings} />
      <style href="hp-builder-theme" precedence="high">
        {themeCss(settings).replace(":root", ".hp-theme")}
      </style>
      <HomepageBuilder
        initialLayout={draft}
        initialCards={cards}
        initialSnapshots={snapshots}
        editions={editions.map((e) => ({ id: e.id, label: e.label, count: e._count.articles }))}
        categories={categories.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId }))}
        publishedAt={row.publishedAt?.toISOString() ?? null}
        canEditTheme={atLeast(me.role, "SITE_EDIT")}
        draftIsLive={draftIsLive}
      />
    </>
  );
}
