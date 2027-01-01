import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { atLeast } from "@/lib/roles";
import { FONT_CHOICES } from "@/lib/fonts";
import { addedFontNames } from "@/lib/fonts/library";
import { SiteFonts } from "@/components/site/SiteFonts";
import { getSiteSettings, themeCss } from "@/lib/settings";
import { sanitizeLayout } from "@/lib/homepage/schema";
import { themeColors } from "@/lib/homepage/colors";
import { categoryOptions } from "@/lib/articles/options";
import { DESIGNS, isDesignId, ownDesignId, ownerOf, pageKindOf, roleForDesign, type DesignId } from "@/lib/homepage/designs";
import { getFieldDefinitions } from "@/lib/queries";
import { pageSample } from "@/components/site/page-sample";
import { notFound } from "next/navigation";
import { getHeaderData } from "@/components/site/SiteHeader";
import { articleIdsOf, getDraft, loadCards } from "@/lib/homepage/server";
import { listSnapshots } from "./snapshots";
import { HomepageBuilder } from "./HomepageBuilder";

export const metadata = { title: "Site editor" };
export const dynamic = "force-dynamic";

/** The site editor. ?design=header, ?design=article… designs those instead of the homepage. */
export default async function HomepageBuilderPage({ searchParams }: { searchParams: Promise<{ design?: string }> }) {
  const { design: asked } = await searchParams;
  const design = isDesignId(asked) ? asked : "home";
  const me = await requireAdmin(roleForDesign(design));
  const kind = pageKindOf(design);
  const [row, draft, settings, siteData, snapshots, editions, categories, sample, fields, scopes, addedFonts] = await Promise.all([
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
    pageSample(design),
    kind === "article" || kind === "game" ? getFieldDefinitions() : [],
    scopesFor(design),
    addedFontNames(),
  ]);
  if (kind && !sample) notFound(); // the article or section was deleted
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
        page={sample && { ...sample, fields: fields.filter((f) => !f.builtIn).map((f) => ({ key: f.key, label: f.label })) }}
        scopes={scopes}
        theme={themeColors(settings)}
        fonts={{ serif: [...FONT_CHOICES.serif], sans: [...FONT_CHOICES.sans], added: addedFonts }}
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

/** What an article or section design can apply to: all of them, or one that has (or could have) its own. */
async function scopesFor(design: DesignId): Promise<{ id: DesignId; label: string }[]> {
  const kind = ownerOf(design)?.kind ?? design;
  if (kind !== "article" && kind !== "section") return [];
  const own = await db.homepageLayout.findMany({ where: { id: { startsWith: `${kind}-` } }, select: { id: true } });
  const ids = new Set(own.map((r) => r.id));
  if (kind === "section") {
    const all = await categoryOptions();
    return [
      { id: "section", label: "Every section" },
      ...all.map((c) => ({ id: ownDesignId("section", c.id), label: `Only ${c.name}${ids.has(ownDesignId("section", c.id)) ? " (has its own)" : ""}` })),
    ];
  }
  ids.add(design);
  const articles = await db.article.findMany({
    where: { id: { in: [...ids].flatMap((id) => ownerOf(id)?.itemId ?? []) } },
    orderBy: { title: "asc" },
    select: { id: true, title: true },
  });
  return [{ id: "article", label: "Every article" }, ...articles.map((a) => ({ id: ownDesignId("article", a.id), label: `Only “${a.title}”` }))];
}
