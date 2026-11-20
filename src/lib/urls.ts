/**
 * The ONE place article URLs are built. Every link to an article must go
 * through articlePath(), so the scheme can change in one spot.
 *
 *   in an edition:  /fall-2026/article/rest-of-slug   (games: /fall-2026/game/...)
 *   no edition:     /article/rest-of-slug              (games: /game/...)
 *
 * The slug itself stays globally unique, so the article can always be found
 * from it alone; the edition and kind parts are for readers. If an article
 * moves to another edition, or into/out of Games, its old URLs permanently
 * redirect to the new one (see src/components/site/ArticlePage.tsx).
 *
 * Safe to import from client components (no server-only code).
 */

export type ArticleKind = "article" | "game";
export const ARTICLE_KINDS: ArticleKind[] = ["article", "game"];

export type ArticleUrlInput = {
  slug: string;
  editionSlug?: string | null;
  /** True when the article's primary category is a Games category. */
  isGame?: boolean;
};

export function articlePath({ slug, editionSlug, isGame }: ArticleUrlInput): string {
  const kind: ArticleKind = isGame ? "game" : "article";
  return editionSlug ? `/${editionSlug}/${kind}/${slug}` : `/${kind}/${slug}`;
}

/** Convenience for Prisma rows loaded with `articleInclude` (edition + ordered categories). */
export function articlePathFor(a: {
  slug: string;
  edition?: { slug: string } | null;
  categories?: { category: { type: string } }[];
}): string {
  return articlePath({ slug: a.slug, editionSlug: a.edition?.slug ?? null, isGame: a.categories?.[0]?.category.type === "GAMES" });
}
