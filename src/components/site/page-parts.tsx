import "server-only";
import Link from "next/link";
import type { Edition, Media, Writer } from "@/generated/prisma/client";
import { dayOf } from "@/lib/articles/dates";
import { db } from "@/lib/db";
import { getFieldDefinitions, type ArticleWithRelations } from "@/lib/queries";
import { renderRichText } from "@/lib/richtext-server";
import { ArticleList } from "./ArticleListItem";
import { editionTitle, formatDate, listArticles } from "./articles";
import { Byline } from "./Byline";
import { CategoryLabel } from "./CategoryLabel";
import { CustomFieldValue, isEmptyCustomValue, isEmptyHtml } from "./CustomFieldValue";
import { GameGrid } from "./GameCard";
import { GameEmbed } from "./GameEmbed";
import { MediaImage } from "./MediaImage";
import { partKey, type PageParts } from "./PageBlockContent";
import { editionArticles, sectionArticles, type EditionGroup, type SectionWithFamily } from "./page-data";
import { Pagination } from "./Pagination";

/**
 * The parts of each kind of page, filled in, for pages made in the site
 * editor. Alignment and the size of titles come from the block around each
 * part (PageBlockContent), so they're left unset here.
 */

const kicker = "font-ui text-xs font-semibold tracking-[0.14em] text-accent uppercase";
const small = "font-ui text-xs tracking-[0.1em] text-muted uppercase";
const title = (text: string) => <h1 className="font-heading leading-tight font-bold text-primary">{text}</h1>;
const summary = (text: string) => text.trim() && <p className="font-body leading-snug whitespace-pre-line text-muted">{text}</p>;
const count = (n: number) => (
  <p className={small}>
    {n} {n === 1 ? "article" : "articles"}
  </p>
);

/** Anything switched off in Article fields stays hidden, even if a design has a place for it. */
export async function articleParts(article: ArticleWithRelations): Promise<PageParts> {
  const fields = await getFieldDefinitions();
  const shows = (key: string) => fields.find((f) => f.key === key)?.showOnArticlePage ?? true;
  const date = article.showDate ? dayOf(article.publishedAt) : null;
  const caption = shows("imageCaption") ? article.imageCaption.trim() : "";
  const credit = shows("imageAttribution") ? article.imageAttribution.trim() : "";
  const body = renderRichText(article.body);
  const citations = renderRichText(article.citations);

  const custom = (article.customValues ?? {}) as Record<string, unknown>;
  const customFields = fields.filter((f) => !f.builtIn && f.showOnArticlePage);
  const mediaIds = customFields.flatMap((f) => (f.type === "IMAGE" && typeof custom[f.key] === "string" ? [custom[f.key] as string] : []));
  const media = new Map<string, Media>(
    (mediaIds.length ? await db.media.findMany({ where: { id: { in: mediaIds } } }) : []).map((m) => [m.id, m]),
  );

  const parts: PageParts = {
    pageKicker: shows("categories") && article.categories.length > 0 && (
      <p className="space-x-3">
        {article.categories.map(({ category }, i) => (
          <CategoryLabel key={category.id} category={category} size={i ? "sm" : "md"} className={i ? "opacity-80" : ""} />
        ))}
      </p>
    ),
    pageTitle: shows("title") && title(article.title),
    pageSummary: shows("subtitle") && summary(article.subtitle),
    pageByline: shows("writers") && (article.writers.length > 0 || date) && (
      <p className="font-ui text-sm text-muted">
        <Byline writers={article.writers} />
        {article.writers.length > 0 && date && <span aria-hidden> · </span>}
        {date && <time dateTime={date}>{formatDate(date)}</time>}
      </p>
    ),
    pageEdition: shows("edition") && article.edition && (
      <p className={small}>
        <Link href={`/edition/${article.edition.slug}`} className="hover:text-accent hover:underline">
          {editionTitle(article.edition.label)}
        </Link>
      </p>
    ),
    pagePicture: shows("image") && article.image && (
      <figure>
        <MediaImage media={article.image} priority className="h-auto w-full" />
        {(caption || credit) && (
          <figcaption className="mt-2 font-ui text-sm leading-snug text-muted">
            {caption && <span className="whitespace-pre-line text-ink/80">{caption}</span>}
            {caption && credit && " "}
            {credit && <span className="text-xs tracking-wide text-muted">{credit}</span>}
          </figcaption>
        )}
      </figure>
    ),
    pageBody: shows("body") && !isEmptyHtml(body) && <div className="prose-article" dangerouslySetInnerHTML={{ __html: body }} />,
    pageCitations: shows("citations") && !isEmptyHtml(citations) && (
      <section className="border-t border-rule pt-6">
        <h2 className="mb-3 font-ui text-xs font-semibold tracking-[0.14em] text-primary uppercase">Citations</h2>
        <div className="prose-article prose-citations" dangerouslySetInnerHTML={{ __html: citations }} />
      </section>
    ),
    pageEmbed: shows("embedHtml") && article.embedHtml.trim() && <GameEmbed html={article.embedHtml} title={article.title} />,
  };
  for (const f of customFields) {
    if (isEmptyCustomValue(f, custom[f.key], media)) continue;
    parts[partKey({ type: "pageField", field: f.key })] = <CustomFieldValue field={f} value={custom[f.key]} media={media} />;
  }
  return parts;
}

export async function sectionParts(section: SectionWithFamily, page: number): Promise<PageParts> {
  const { articles, pageCount, total } = await sectionArticles(section.id, page);
  return {
    pageKicker: section.parent && (
      <Link href={`/category/${section.parent.slug}`} className={`${kicker} hover:underline`}>
        {section.parent.name}
      </Link>
    ),
    pageTitle: title(section.name),
    pageSummary: summary(section.description),
    pageSubsections: section.children.length > 0 && (
      <ul className="space-y-2 space-x-2" aria-label={`${section.name} subsections`}>
        {section.children.map((c) => (
          <li key={c.id} className="inline-block">
            <Link
              href={`/category/${c.slug}`}
              className="inline-block rounded-full border border-rule px-3 py-1 font-ui text-xs font-semibold tracking-[0.08em] text-primary uppercase hover:border-accent hover:text-accent"
            >
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    ),
    pageCount: count(total),
    pageList: (
      <div className="text-left">
        {section.type === "GAMES" ? (
          <GameGrid articles={articles} />
        ) : (
          <ArticleList articles={articles} showCategory={section.children.length > 0} empty="No articles in this section yet." />
        )}
        <Pagination basePath={`/category/${section.slug}`} page={page} pageCount={pageCount} />
      </div>
    ),
  };
}

export async function editionParts(edition: Edition): Promise<PageParts> {
  const { groups, total } = await editionArticles(edition.id);
  return {
    pageKicker: <p className={kicker}>The Print Edition</p>,
    pageTitle: title(editionTitle(edition.label)),
    pageCount: count(total),
    pageList: (
      <div className="text-left">
        <EditionList groups={groups} />
      </div>
    ),
  };
}

export async function writerParts(writer: Writer & { photo: Media | null }, page: number): Promise<PageParts> {
  const { articles, pageCount, total } = await listArticles({ writers: { some: { writerId: writer.id } } }, page);
  return {
    pagePicture: writer.photo && (
      <MediaImage media={writer.photo} alt={writer.name} priority className="inline-block aspect-square w-full max-w-60 rounded-full object-cover" />
    ),
    pageTitle: title(writer.name),
    pageSummary: summary(writer.bio),
    pageCount: count(total),
    pageList: (
      <div className="text-left">
        <ArticleList articles={articles} empty="No published articles yet." />
        <Pagination basePath={`/writer/${writer.slug}`} page={page} pageCount={pageCount} />
      </div>
    ),
  };
}

export function notFoundParts(): PageParts {
  return {
    pageKicker: <p className={kicker}>404</p>,
    pageTitle: title("Page not found"),
    pageSummary: summary("The story you’re looking for may have moved or hasn’t been published yet."),
    pageHomeLink: (
      <Link href="/" className="inline-block border border-rule px-5 py-2 font-ui text-sm text-primary hover:border-accent hover:text-accent">
        Back to the front page
      </Link>
    ),
  };
}

/** An edition's articles under their sections' names. */
export function EditionList({ groups }: { groups: EditionGroup[] }) {
  return (
    <>
      {groups.length === 0 && <p className="py-10 text-center font-ui text-sm text-muted">No articles published in this edition yet.</p>}

      {groups.map((g) => (
        <section key={g.key} className="mb-12" aria-labelledby={`sec-${g.key}`}>
          <h2 id={`sec-${g.key}`} className="mb-2 font-ui text-sm font-bold tracking-[0.14em] text-primary uppercase">
            {g.slug ? (
              <Link href={`/category/${g.slug}`} className="hover:text-accent">
                {g.name}
              </Link>
            ) : (
              g.name
            )}
          </h2>
          <ArticleList articles={g.articles} showCategory={false} />
        </section>
      ))}
    </>
  );
}
