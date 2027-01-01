import Link from "next/link";
import { PageHeader, card, inputCls, btnSecondary } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "Drafts" };
const PAGE_SIZE = 50;

/** Unpublished articles, to read only. This is the whole admin for people with the "View unpublished drafts only" role. */
export default async function DraftsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; page?: string | string[] }> }) {
  await requireAdmin("VIEW_DRAFTS");
  const sp = await searchParams;
  const q = String(sp.q ?? "").trim();
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const where = { status: "DRAFT" as const, ...(q && { title: { contains: q, mode: "insensitive" as const } }) };
  const [total, drafts] = await Promise.all([
    db.article.count({ where }),
    db.article.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        title: true,
        updatedAt: true,
        edition: { select: { label: true } },
        writers: { select: { writer: { select: { name: true } } }, orderBy: { position: "asc" } },
        categories: { select: { category: { select: { name: true } } }, orderBy: { position: "asc" }, take: 1 },
      },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (p: number) => `/admin/drafts?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`;

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Drafts" />
      <p className="text-sm text-neutral-600">Articles that aren’t published yet. Please don’t share them outside the newspaper.</p>
      <form className="flex gap-2">
        <input name="q" defaultValue={q} aria-label="Search draft titles" placeholder="Search titles…" className={inputCls} />
        <button className={btnSecondary}>Search</button>
      </form>
      {drafts.length === 0 && <p className={`${card} p-4 text-sm text-neutral-600`}>{q ? "No drafts match." : "There are no drafts right now."}</p>}
      {drafts.length > 0 && (
        <ul className={`${card} divide-y`}>
          {drafts.map((a) => (
            <li key={a.id}>
              <Link href={`/preview/article/${a.id}`} prefetch={false} className="block px-4 py-3 hover:bg-neutral-50">
                <span className="font-medium">{a.title}</span>
                <span className="block text-sm text-neutral-600">
                  {[
                    a.writers.map((w) => w.writer.name).join(", "),
                    a.categories[0]?.category.name,
                    a.edition?.label,
                    `changed ${a.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between text-sm text-neutral-600">
        <span>
          {total} draft{total === 1 ? "" : "s"}
          {pages > 1 && ` · page ${page} of ${pages}`}
        </span>
        <span className="flex gap-2">
          {page > 1 && <Link href={link(page - 1)} className={btnSecondary}>← Previous</Link>}
          {page < pages && <Link href={link(page + 1)} className={btnSecondary}>Next →</Link>}
        </span>
      </div>
    </div>
  );
}
