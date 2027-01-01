import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { unresolvedCounts } from "@/lib/import/flags";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { PageHeader, card, inputCls, btnSecondary } from "@/components/admin/ui";
import { ArticlesTable, type ArticleRow } from "@/components/admin/ArticlesTable";
import { categoryOptions } from "@/lib/articles/options";

export const metadata = { title: "Articles" };
const PAGE_SIZE = 25;

type Search = { q?: string; edition?: string; category?: string; writer?: string; status?: string; page?: string };

export default async function ArticlesPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);

  // Each filter maps straight onto a Prisma `where` clause.
  const where: Prisma.ArticleWhereInput = {};
  if (sp.q) where.title = { contains: sp.q, mode: "insensitive" };
  if (sp.edition === "none") where.editionId = null;
  else if (sp.edition) where.editionId = sp.edition;
  if (sp.category) where.categories = { some: { categoryId: sp.category } };
  if (sp.writer) where.writers = { some: { writerId: sp.writer } };
  if (sp.status === "DRAFT" || sp.status === "PUBLISHED") where.status = sp.status;

  const [total, articles, editions, categories, writers] = await Promise.all([
    db.article.count({ where }),
    db.article.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      omit: { body: true, citations: true, embedHtml: true, customValues: true }, // long, and not shown here
      include: {
        edition: true,
        writers: { include: { writer: true }, orderBy: { position: "asc" } },
        categories: { include: { category: true }, orderBy: { position: "asc" } },
      },
    }),
    db.edition.findMany({ orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }] }),
    categoryOptions(),
    db.writer.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const flagCounts = await unresolvedCounts(articles.map((a) => a.id));

  const rows: ArticleRow[] = articles.map((a) => ({
    id: a.id,
    title: a.title,
    slug: a.slug,
    status: a.status,
    updatedAt: a.updatedAt.toISOString(),
    edition: a.edition?.label ?? null,
    writers: a.writers.map((w) => w.writer.name),
    categories: a.categories.map((c) => c.category.name),
    openFlags: flagCounts.get(a.id) ?? 0,
  }));

  const qs = (p: number) => {
    const u = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]);
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return s ? `?${s}` : "";
  };
  const filtered = !!(sp.q || sp.edition || sp.category || sp.writer || sp.status);

  return (
    <div className="max-w-7xl">
      <PageHeader title="Articles">
        <Link href="/admin/articles/new" className="rounded bg-neutral-900 px-4 py-2 text-sm text-white hover:bg-neutral-700">
          New article
        </Link>
      </PageHeader>

      {/* A plain GET form: submitting it just changes the URL's query string, and
          this server component re-renders with the new filters. */}
      <form className={`${card} mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6`}>
        <input name="q" defaultValue={sp.q} placeholder="Search titles…" className={`${inputCls} lg:col-span-2`} />
        <select name="edition" defaultValue={sp.edition ?? ""} className={inputCls}>
          <option value="">All editions</option>
          <option value="none">No edition</option>
          {editions.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
        <select name="category" defaultValue={sp.category ?? ""} className={inputCls}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.path}
            </option>
          ))}
        </select>
        <select name="writer" defaultValue={sp.writer ?? ""} className={inputCls}>
          <option value="">All writers</option>
          {writers.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <select name="status" defaultValue={sp.status ?? ""} className={inputCls}>
          <option value="">Any status</option>
          <option value="PUBLISHED">Published</option>
          <option value="DRAFT">Draft</option>
        </select>
        <div className="flex gap-2 lg:col-span-6">
          <button className={btnSecondary}>Apply filters</button>
          {filtered && (
            <Link href="/admin/articles" className="px-2 py-2 text-sm text-neutral-600 hover:underline">
              Clear
            </Link>
          )}
        </div>
      </form>

      <ArticlesTable
        rows={rows}
        editions={editions.map((e) => ({ id: e.id, label: e.label }))}
        categories={categories.map((c) => ({ id: c.id, label: c.path }))}
      />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-600">
        <span>
          {total} article{total === 1 ? "" : "s"}
          {pages > 1 && ` · page ${page} of ${pages}`}
        </span>
        {pages > 1 && (
          <div className="flex gap-2">
            {page > 1 ? (
              <Link href={`/admin/articles${qs(page - 1)}`} className={btnSecondary}>
                ← Previous
              </Link>
            ) : null}
            {page < pages ? (
              <Link href={`/admin/articles${qs(page + 1)}`} className={btnSecondary}>
                Next →
              </Link>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
