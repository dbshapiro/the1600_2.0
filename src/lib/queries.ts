import "server-only";
import { db } from "./db";
import type { Prisma } from "@/generated/prisma/client";

/** Standard include for showing an article card or page (writers + categories in order). */
export const articleInclude = {
  image: true,
  edition: true,
  writers: { include: { writer: true }, orderBy: { position: "asc" } },
  categories: { include: { category: true }, orderBy: { position: "asc" } },
} satisfies Prisma.ArticleInclude;

/**
 * For lists and cards: everything but the article's text, which can be very
 * long and which lists never show. Use as `findMany({ where, ...articleSummary })`.
 */
export const articleSummary = {
  include: articleInclude,
  omit: { body: true, citations: true, embedHtml: true, customValues: true },
} satisfies Prisma.ArticleDefaultArgs;

export type ArticleSummary = Prisma.ArticleGetPayload<typeof articleSummary>;

export type ArticleWithRelations = Prisma.ArticleGetPayload<{ include: typeof articleInclude }>;

/** The newest edition by sortOrder (higher = newer). */
export function getLatestEdition() {
  return db.edition.findFirst({ orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }] });
}

/** Category tree for navigation: top-level categories with their children. */
export function getNavCategories() {
  return db.category.findMany({
    where: { parentId: null, showInNav: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      children: { where: { showInNav: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] },
    },
  });
}

/** Field definitions in display order. */
export function getFieldDefinitions() {
  return db.fieldDefinition.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
}

/** Articles in a category or any of its subcategories. Use it as, or inside, a `where` for articles. */
export function inCategory(categoryId: string) {
  return {
    categories: { some: { OR: [{ categoryId }, { category: { parentId: categoryId } }] } },
  } satisfies Prisma.ArticleWhereInput;
}
