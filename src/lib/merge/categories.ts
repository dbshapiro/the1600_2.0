import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import type { ParsedArticle } from "@/lib/import/types";
import { countArticles, mergeLinks, mergeOrder, mergeSchema, MIXED_TYPES, mixesTypes, planCategories, type MergeCategory, type MergeInput } from "./plan";
import { runMerge } from "./run";

const GONE = "Someone else has already deleted or merged one of these categories. Nothing was changed; close this and choose again.";

/** The chosen categories, plus the whole tree (a small table) to work out where subcategories go. */
async function loadCategories(tx: Prisma.TransactionClient, ids: string[]) {
  const rows = await tx.category.findMany({ include: { _count: { select: { articles: true } } } });
  const all: MergeCategory[] = rows.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    type: c.type,
    showInNav: c.showInNav,
    parentId: c.parentId,
    sortOrder: c.sortOrder,
    count: c._count.articles,
  }));
  const chosen = all.filter((c) => ids.includes(c.id));
  if (chosen.length !== ids.length) throw new Error(GONE);
  return { all, chosen };
}

/** What the confirmation dialog shows. Changes nothing. */
export async function previewCategoryMerge(ids: string[]) {
  const { all, chosen } = await loadCategories(db, ids);
  const links = await db.articleCategory.findMany({ where: { categoryId: { in: ids } }, select: { articleId: true, categoryId: true } });
  return {
    chosen,
    all: all.map(({ id, name, parentId, sortOrder }) => ({ id, name, parentId, sortOrder })),
    counts: countArticles(links.map((l) => ({ articleId: l.articleId, id: l.categoryId })), ids),
  };
}

/**
 * Merge several categories into one of them (`keepId`). Only links change:
 * articles are never created, copied or deleted.
 */
export async function mergeCategories(input: MergeInput) {
  const { ids, keepId } = mergeSchema.parse(input);
  const merged = new Set(ids);
  const removed = ids.filter((id) => id !== keepId);
  return runMerge(async (tx) => {
    const { all, chosen } = await loadCategories(tx, ids);
    if (mixesTypes(chosen)) throw new Error(MIXED_TYPES);

    // Rewrite the category list of each article that is in a removed category.
    const where = { article: { categories: { some: { categoryId: { in: removed } } } } };
    const links = await tx.articleCategory.findMany({ where });
    const next = mergeLinks(links.map((l) => ({ articleId: l.articleId, id: l.categoryId, position: l.position })), merged, keepId);
    await tx.articleCategory.deleteMany({ where });
    await tx.articleCategory.createMany({ data: next.map((l) => ({ articleId: l.articleId, categoryId: l.id, position: l.position })) });

    // Imported articles still in review keep their category ids inside JSON,
    // which the database can't update by itself the way it does real links.
    const items = await tx.importItem.findMany({
      where: { OR: removed.map((id) => ({ data: { path: ["categoryIds"], array_contains: [id] } })) },
      select: { id: true, data: true },
    });
    for (const item of items) {
      const data = item.data as unknown as ParsedArticle;
      const categoryIds = mergeOrder(data.categoryIds, merged, keepId);
      await tx.importItem.update({ where: { id: item.id }, data: { data: { ...data, categoryIds } as unknown as Prisma.InputJsonValue } });
    }

    // Move subcategories before deleting, and renumber so no two share a place.
    const { tree, description } = planCategories(chosen, all, keepId);
    const before = new Map(all.map((c) => [c.id, c]));
    for (const { id, parentId, sortOrder } of tree) {
      const was = before.get(id)!;
      if (was.parentId !== parentId || was.sortOrder !== sortOrder) await tx.category.update({ where: { id }, data: { parentId, sortOrder } });
    }
    await tx.category.update({ where: { id: keepId }, data: { description: description.final } });

    await tx.category.deleteMany({ where: { id: { in: removed } } });
    return { name: chosen.find((c) => c.id === keepId)!.name, removed: removed.length, articles: new Set(links.map((l) => l.articleId)).size };
  });
}
