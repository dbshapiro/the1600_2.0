import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache, Fragment, type ReactNode } from "react";
import { db } from "@/lib/db";
import { articleInclude, getFieldDefinitions, type ArticleWithRelations } from "@/lib/queries";
import { renderRichText } from "@/lib/richtext-server";
import { Byline } from "@/components/site/Byline";
import { CategoryLabel } from "@/components/site/CategoryLabel";
import { CustomFieldValue, isEmptyCustomValue, isEmptyHtml } from "@/components/site/CustomFieldValue";
import { GameEmbed } from "@/components/site/GameEmbed";
import { MediaImage } from "@/components/site/MediaImage";
import { dayOf } from "@/lib/articles/dates";
import { editionTitle, formatDate } from "@/components/site/articles";
import { articlePathFor } from "@/lib/urls";
import { publishedPage } from "@/lib/homepage/server";
import { articleParts } from "@/components/site/page-parts";
import { PageDesign } from "@/components/site/PageDesign";

/**
 * The article page, shared by every article URL:
 *   /[edition]/article/[slug], /[edition]/game/[slug], /article/[slug], /game/[slug]
 * Whichever URL was requested, if it isn't the article's current canonical
 * URL (see src/lib/urls.ts) we permanently redirect, so old links keep working
 * after an article moves edition or category.
 */
/**
 * Slugs are unique per edition, so look up by (edition, slug) first: the
 * edition from the URL, or "no edition" for /article/<slug> and /game/<slug>.
 * If that misses (an old link, or the article moved to another edition), fall
 * back to the newest published article with that slug; the canonical check
 * below then redirects to its real URL.
 * `cache` lets generateMetadata and the page share these queries per request.
 */
const getArticle = cache(async (slug: string, editionSlug: string | null) => {
  const exact = await db.article.findFirst({
    where: { slug, status: "PUBLISHED", ...(editionSlug ? { edition: { slug: editionSlug } } : { editionId: null }) },
    include: articleInclude,
  });
  if (exact) return exact;
  return db.article.findFirst({
    where: { slug, status: "PUBLISHED" },
    orderBy: [{ edition: { sortOrder: "desc" } }, { publishedAt: "desc" }],
    include: articleInclude,
  });
});

export async function articleMetadata(slug: string, editionSlug: string | null): Promise<Metadata> {
  const a = await getArticle(slug, editionSlug);
  if (!a) return {};
  const description = a.subtitle || undefined;
  const images = a.image ? [{ url: a.image.url, width: a.image.width ?? undefined, height: a.image.height ?? undefined }] : undefined;
  return {
    title: a.title,
    description,
    openGraph: {
      type: "article",
      title: a.title,
      description,
      images,
      publishedTime: (a.showDate && dayOf(a.publishedAt)) || undefined,
      authors: a.writers.map((w) => w.writer.name),
    },
    twitter: { card: a.image ? "summary_large_image" : "summary", title: a.title, description },
    alternates: { canonical: articlePathFor(a) },
  };
}

const IMAGE_GROUP = new Set(["image", "imageCaption", "imageAttribution"]);

export async function ArticlePage({ slug, editionSlug, requestedPath }: { slug: string; editionSlug: string | null; requestedPath: string }) {
  const article = await getArticle(slug, editionSlug);
  if (!article) notFound();
  const canonical = articlePathFor(article);
  if (canonical !== requestedPath) permanentRedirect(canonical);
  return <ArticleView article={article} />;
}

/** Draws an article. Also used to read drafts (src/app/(site)/preview/article), so check who's asking before loading one. */
export async function ArticleView({ article }: { article: ArticleWithRelations }) {
  const kind = article.categories[0]?.category.type === "GAMES" ? "game" : "article";
  const design = await publishedPage(kind, { kind: "article", itemId: article.id });
  if (design) return <PageDesign as="article" blocks={design} parts={await articleParts(article)} />;

  const fields = await getFieldDefinitions();
  const shown = new Map(fields.map((f) => [f.key, f.showOnArticlePage]));
  const isShown = (key: string) => shown.get(key) ?? true;
  const custom = (article.customValues ?? {}) as Record<string, unknown>;
  const date = article.showDate ? dayOf(article.publishedAt) : null;

  // Custom IMAGE fields store a Media id; load them all in one query.
  const mediaIds = fields
    .filter((f) => !f.builtIn && f.type === "IMAGE" && typeof custom[f.key] === "string")
    .map((f) => custom[f.key] as string);
  const media = new Map(
    (mediaIds.length ? await db.media.findMany({ where: { id: { in: mediaIds } } }) : []).map((m) => [m.id, m]),
  );

  const col = "mx-auto w-full max-w-[680px] px-4";
  const blocks: { key: string; node: ReactNode }[] = [];
  let imageGroupDone = false;

  for (const f of fields) {
    if (!f.showOnArticlePage) continue;
    if (f.key === "categories") continue; // always rendered first, below

    if (IMAGE_GROUP.has(f.key)) {
      // Keep image + caption + attribution together, at the first of them in the order.
      if (imageGroupDone) continue;
      imageGroupDone = true;
      if (!article.image || !isShown("image")) continue;
      const caption = isShown("imageCaption") ? article.imageCaption.trim() : "";
      const credit = isShown("imageAttribution") ? article.imageAttribution.trim() : "";
      blocks.push({
        key: "image",
        node: (
          <figure className="mx-auto my-8 w-full max-w-[1000px] sm:px-4">
            <MediaImage media={article.image} priority className="h-auto w-full" />
            {(caption || credit) && (
              <figcaption className="mx-auto mt-2 max-w-[680px] px-4 font-ui text-sm leading-snug text-muted sm:px-0">
                {caption && <span className="whitespace-pre-line text-ink/80">{caption}</span>}
                {caption && credit && " "}
                {credit && <span className="text-xs tracking-wide text-muted">{credit}</span>}
              </figcaption>
            )}
          </figure>
        ),
      });
      continue;
    }

    let node: ReactNode = null;
    switch (f.key) {
      case "title":
        node = (
          <h1 className={`${col} font-heading text-4xl leading-tight font-bold text-primary sm:text-5xl`}>{article.title}</h1>
        );
        break;
      case "subtitle":
        if (article.subtitle.trim())
          node = <p className={`${col} mt-4 font-body text-xl leading-snug text-muted sm:text-2xl`}>{article.subtitle}</p>;
        break;
      case "writers":
        if (article.writers.length || date)
          node = (
            <p className={`${col} mt-6 font-ui text-sm text-muted`}>
              <Byline writers={article.writers} />
              {article.writers.length > 0 && date && <span aria-hidden> · </span>}
              {date && <time dateTime={date}>{formatDate(date)}</time>}
            </p>
          );
        break;
      case "edition":
        if (article.edition)
          node = (
            <p className={`${col} mt-1 font-ui text-xs tracking-[0.1em] text-muted uppercase`}>
              <Link href={`/edition/${article.edition.slug}`} className="hover:text-accent hover:underline">
                {editionTitle(article.edition.label)}
              </Link>
            </p>
          );
        break;
      case "body": {
        const html = renderRichText(article.body);
        if (!isEmptyHtml(html))
          node = <div className={`${col} prose-article mt-8`} dangerouslySetInnerHTML={{ __html: html }} />;
        break;
      }
      case "citations": {
        const html = renderRichText(article.citations);
        if (!isEmptyHtml(html))
          node = (
            <section className={`${col} mt-12 border-t border-rule pt-6`}>
              <h2 className="mb-3 font-ui text-xs font-semibold tracking-[0.14em] text-primary uppercase">Citations</h2>
              <div className="prose-article prose-citations" dangerouslySetInnerHTML={{ __html: html }} />
            </section>
          );
        break;
      }
      case "embedHtml":
        if (article.embedHtml.trim())
          node = (
            <div className="mx-auto mt-10 w-full max-w-[1000px] px-4">
              <GameEmbed html={article.embedHtml} title={article.title} />
            </div>
          );
        break;
      default:
        if (!f.builtIn && !isEmptyCustomValue(f, custom[f.key], media))
          node = (
            <div className={`${col} mt-6`}>
              <CustomFieldValue field={f} value={custom[f.key]} media={media} />
            </div>
          );
    }
    if (node) blocks.push({ key: f.key, node });
  }

  const [primary, ...others] = article.categories.map((c) => c.category);

  return (
    <article className="pt-8 pb-12 sm:pt-12">
      {isShown("categories") && primary && (
        <div className={`${col} mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1`}>
          <CategoryLabel category={primary} />
          {others.map((c) => (
            <CategoryLabel key={c.id} category={c} size="sm" className="opacity-80" />
          ))}
        </div>
      )}
      {blocks.map((b) => (
        <Fragment key={b.key}>{b.node}</Fragment>
      ))}
    </article>
  );
}
