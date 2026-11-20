import type { Prisma } from "../../generated/prisma/client";

/**
 * Article slugs are unique WITHIN an edition: /winter-2025/article/letter and
 * /spring-2025/article/letter can coexist. The database enforces this with a
 * unique (editionId, slug) index. Articles with no edition are a single group;
 * Postgres treats NULLs as all different, so for them only this check
 * prevents duplicates — always pick slugs through it.
 *
 * Returns a callback for uniqueSlug(): "is this slug already used by another
 * article in the same edition?"
 */
type ArticleFinder = Pick<Prisma.TransactionClient, "article">;

export function slugTakenInEdition(db: ArticleFinder, editionId: string | null, excludeArticleId?: string) {
  return async (slug: string) => {
    const hit = await db.article.findFirst({ where: { slug, editionId: editionId ?? null }, select: { id: true } });
    return !!hit && hit.id !== excludeArticleId;
  };
}
