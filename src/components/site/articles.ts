import "server-only";
import { db } from "@/lib/db";
import { cache } from "react";
import { articleInclude, getNavCategories } from "@/lib/queries";
import type { Prisma } from "@/generated/prisma/client";

/** Nav categories, deduped per request (header and footer both need them). */
export const navCategories = cache(getNavCategories);

/** Articles per page on category / writer listings. */
export const PAGE_SIZE = 20;

/** Newest first: by edition (higher sortOrder = newer), then publish date. */
export const newestFirst = [
  { edition: { sortOrder: "desc" } },
  { publishedAt: "desc" },
  { createdAt: "desc" },
] satisfies Prisma.ArticleOrderByWithRelationInput[];

/** Only published articles are ever shown on the public site. */
export function published(where: Prisma.ArticleWhereInput = {}): Prisma.ArticleWhereInput {
  return { ...where, status: "PUBLISHED" };
}

/** Parse `?page=N` (1-based), clamped to >= 1. */
export function parsePage(raw: string | string[] | undefined): number {
  const n = Number.parseInt(Array.isArray(raw) ? raw[0] : (raw ?? "1"), 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** One page of published articles matching `where`, plus the total count. */
export async function listArticles(where: Prisma.ArticleWhereInput, page: number) {
  const filter = published(where);
  const [articles, total] = await Promise.all([
    db.article.findMany({
      where: filter,
      include: articleInclude,
      orderBy: newestFirst,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.article.count({ where: filter }),
  ]);
  return { articles, total, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

/** "Winter 2025" -> "Winter 2025 Edition" (unless the label already says so). */
export function editionTitle(label: string) {
  return /edition$/i.test(label.trim()) ? label : `${label} Edition`;
}

export function formatDate(d: Date | string | null | undefined) {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
