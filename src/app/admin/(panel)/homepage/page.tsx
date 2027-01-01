import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { atLeast } from "@/lib/roles";
import { SiteFonts } from "@/components/site/SiteFonts";
import { getSiteSettings, themeCss } from "@/lib/settings";
import { sanitizeLayout } from "@/lib/homepage/schema";
import { categoryOptions } from "@/lib/articles/options";
import { DESIGNS, isDesignId, roleForDesign } from "@/lib/homepage/designs";
import { getHeaderData } from "@/components/site/SiteHeader";
import { articleIdsOf, getDraft, loadCards } from "@/lib/homepage/server";
import { listSnapshots } from "./snapshots";
import { HomepageBuilder } from "./HomepageBuilder";

export const metadata = { title: "Site editor" };
export const dynamic = "force-dynamic";

/** The site editor. ?design=header or ?design=footer designs those instead of the homepage. */
export default async function HomepageBuilderPage({ searchParams }: { searchParams: Promise<{ design?: string }> }) {
  const { design: asked } = await searchParams;
  const design = isDesignId(asked) ? asked : "home";
  const me = await requireAdmin(roleForDesign(design));
  const [row, draft, settings, siteData, snapshots, editions, categories] = await Promise.all([
    db.homepageLayout.findUnique({ where: { id: design } }),
    getDraft(design),
    getSiteSettings(),
    getHeaderData(),
    listSnapshots(design),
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
  const cards = await loadCards(articleIdsOf(draft.blocks));
  const draftIsLive = !!row && (design === "home" || !!row.publishedAt) && JSON.stringify(sanitizeLayout(row.published)) === JSON.stringify(draft);

  const { siteName, tagline, footerText, logo } = settings;

  return (
    <>
      {/* The builder canvas uses the public site's fonts and colors, scoped to
          .hp-theme so the rest of the admin keeps its neutral look. */}
      <SiteFonts settings={settings} />
      <style href="hp-builder-theme" precedence="high">
        {themeCss(settings).replace(":root", ".hp-theme")}
      </style>
      <HomepageBuilder
        design={design}
        designs={DESIGNS.filter((d) => atLeast(me.role, d.needs)).map((d) => d.id)}
        site={{ ...siteData, settings: { siteName, tagline, footerText, logo: logo && { url: logo.url, alt: logo.alt, width: logo.width, height: logo.height } } }}
        initialLayout={draft}
        initialCards={cards}
        initialSnapshots={snapshots}
        editions={editions.map((e) => ({ id: e.id, label: e.label, count: e._count.articles }))}
        categories={categories.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId }))}
        publishedAt={row?.publishedAt?.toISOString() ?? null}
        canEditTheme={atLeast(me.role, "SITE_EDIT")}
        draftIsLive={draftIsLive}
      />
    </>
  );
}
