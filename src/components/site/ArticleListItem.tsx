import Link from "next/link";
import type { ArticleWithRelations } from "@/lib/queries";
import { Byline } from "./Byline";
import { CategoryLabel } from "./CategoryLabel";
import { MediaImage } from "./MediaImage";
import { editionTitle } from "./articles";
import { articlePathFor } from "@/lib/urls";

/** NYT-style list row: text on the left, thumbnail on the right, thin rule below. */
export function ArticleListItem({
  article,
  showCategory = true,
}: {
  article: ArticleWithRelations;
  showCategory?: boolean;
}) {
  const href = articlePathFor(article);
  const primary = article.categories[0]?.category;
  return (
    <article className="flex gap-4 border-b border-rule py-6 sm:gap-6">
      <div className="min-w-0 flex-1">
        {showCategory && primary && <CategoryLabel category={primary} size="sm" className="mb-1 inline-block" />}
        <h3 className="font-heading text-xl leading-snug font-bold text-primary sm:text-2xl">
          <Link href={href} className="hover:underline">
            {article.title}
          </Link>
        </h3>
        {article.subtitle && <p className="mt-1.5 font-body text-base leading-relaxed text-muted">{article.subtitle}</p>}
        <p className="mt-2 font-ui text-xs text-muted">
          <Byline writers={article.writers} />
          {article.writers.length > 0 && article.edition && <span aria-hidden> · </span>}
          {article.edition && (
            <Link href={`/edition/${article.edition.slug}`} className="hover:text-accent hover:underline">
              {editionTitle(article.edition.label)}
            </Link>
          )}
        </p>
      </div>
      {article.image && (
        <Link href={href} className="shrink-0" tabIndex={-1} aria-hidden>
          <MediaImage
            media={article.image}
            alt=""
            className="aspect-[3/2] w-28 object-cover sm:w-48 md:w-56"
          />
        </Link>
      )}
    </article>
  );
}

export function ArticleList({
  articles,
  showCategory = true,
  empty = "No articles yet.",
}: {
  articles: ArticleWithRelations[];
  showCategory?: boolean;
  empty?: string;
}) {
  if (articles.length === 0) return <p className="py-10 font-ui text-sm text-muted">{empty}</p>;
  return (
    <div className="border-t border-rule">
      {articles.map((a) => (
        <ArticleListItem key={a.id} article={a} showCategory={showCategory} />
      ))}
    </div>
  );
}
