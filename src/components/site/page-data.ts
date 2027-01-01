import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { articleSummary, type ArticleSummary } from "@/lib/queries";
import { listArticles, newestFirst, published } from "./articles";

/** What section and edition pages show, for the original pages and for ones made in the site editor. */

export const getCategory = cache((slug: string) =>
  db.category.findUnique({
    where: { slug },
    include: {
      parent: true,
      children: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] },
    },
  }),
);

export type SectionWithFamily = NonNullable<Awaited<ReturnType<typeof getCategory>>>;

/** The category's id plus every descendant's id (handles nesting of any depth). */
async function descendantIds(rootId: string) {
  const all = await db.category.findMany({ select: { id: true, parentId: true } });
  const ids = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of all) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id);
        grew = true;
      }
    }
  }
  return [...ids];
}

/** One page of the articles in a section and everything under it. */
export async function sectionArticles(categoryId: string, page: number) {
  return listArticles({ categories: { some: { categoryId: { in: await descendantIds(categoryId) } } } }, page);
}

export type EditionGroup = { key: string; name: string; slug: string | null; order: number[]; articles: ArticleSummary[] };

/** An edition's articles, grouped by main section in the menu's order. */
export async function editionArticles(editionId: string): Promise<{ groups: EditionGroup[]; total: number }> {
  const articles = await db.article.findMany({
    where: published({ editionId: editionId }),
    ...articleSummary,
    orderBy: newestFirst,
  });

  // Category sort keys so groups follow the nav order (parent first, then child).
  const cats = await db.category.findMany({ select: { id: true, sortOrder: true, parentId: true } });
  const byId = new Map(cats.map((c) => [c.id, c]));
  const orderOf = (id: string): number[] => {
    const c = byId.get(id);
    if (!c) return [Infinity];
    return c.parentId ? [...orderOf(c.parentId), c.sortOrder] : [c.sortOrder];
  };

  // Group by primary category (position 0).
  const groups = new Map<string, EditionGroup>();
  for (const a of articles) {
    const primary = a.categories[0]?.category;
    const key = primary?.id ?? "_none";
    let g = groups.get(key);
    if (!g) {
      g = primary
        ? { key, name: primary.name, slug: primary.slug, order: orderOf(primary.id), articles: [] }
        : { key, name: "More", slug: null, order: [Infinity], articles: [] };
      groups.set(key, g);
    }
    g.articles.push(a);
  }
  const sorted = [...groups.values()].sort((a, b) => {
    for (let i = 0; i < Math.max(a.order.length, b.order.length); i++) {
      const d = (a.order[i] ?? -1) - (b.order[i] ?? -1);
      if (d !== 0 && !Number.isNaN(d)) return d;
    }
    return a.name.localeCompare(b.name);
  });
  return { groups: sorted, total: articles.length };
}
