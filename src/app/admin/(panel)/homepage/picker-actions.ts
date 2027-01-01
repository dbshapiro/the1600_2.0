"use server";
// Server actions for the "Add article…" box. Like those in actions.ts, each
// one checks the admin session first and validates its input.

import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { categoryOptions } from "@/lib/articles/options";
import { db } from "@/lib/db";
import { NO_EDITION, articleFilterSchema, articleFilterWhere } from "@/lib/homepage/article-filter";
import { toCard } from "@/lib/homepage/server";
import type { CardArticle } from "@/lib/homepage/types";
import { articleSummary } from "@/lib/queries";

const PAGE_SIZE = 40;

export type FilterChoice = { id: string; label: string };
export type FilterChoices = { editions: FilterChoice[]; writers: FilterChoice[]; categories: FilterChoice[] };

/** What the three filters offer. Editions and writers with nothing published are left out: they'd find nothing. */
export async function getFilterChoices(): Promise<FilterChoices> {
  await requireAdmin();
  const [editions, writers, categories, withoutEdition] = await Promise.all([
    db.edition.findMany({
      where: { articles: { some: { status: "PUBLISHED" } } },
      orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }],
      select: { id: true, label: true },
    }),
    db.writer.findMany({
      where: { articles: { some: { article: { status: "PUBLISHED" } } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    categoryOptions(),
    db.article.count({ where: { status: "PUBLISHED", editionId: null } }),
  ]);
  return {
    editions: withoutEdition ? [...editions, { id: NO_EDITION, label: "No edition" }] : editions,
    writers: writers.map((w) => ({ id: w.id, label: w.name })),
    categories: categories.map((c) => {
      // Browsers strip ordinary spaces from the start of a menu choice, so indent with non-breaking ones.
      if (c.parentId) return { id: c.id, label: `\u00a0\u00a0\u00a0\u00a0${c.name}` };
      const isParent = categories.some((child) => child.parentId === c.id);
      return { id: c.id, label: isParent ? `${c.name} (with subcategories)` : c.name };
    }),
  };
}

/** One page of matching published articles, newest first, and how many match in all. `skip` is how many the box already shows. */
export async function findArticles(
  filter: unknown,
  skip: unknown,
): Promise<{ ok: true; cards: CardArticle[]; total: number } | { ok: false; error: string }> {
  await requireAdmin();
  const f = articleFilterSchema.safeParse(filter);
  const s = z.number().int().min(0).max(1_000_000).safeParse(skip);
  if (!f.success) return { ok: false, error: f.error.issues[0].message };
  if (!s.success) return { ok: false, error: "Couldn’t load more articles" };
  const where = articleFilterWhere(f.data);
  const [rows, total] = await Promise.all([
    db.article.findMany({
      where,
      ...articleSummary,
      // The id settles ties, so the next page never repeats or misses one.
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      skip: s.data,
      take: PAGE_SIZE,
    }),
    db.article.count({ where }),
  ]);
  return { ok: true, cards: rows.map(toCard), total };
}
