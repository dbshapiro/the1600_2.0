import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { db } from "@/lib/db";

export default async function AdminDashboard() {
  await requireAdmin();
  const [published, drafts, writers, categories, editions, flagged] = await Promise.all([
    db.article.count({ where: { status: "PUBLISHED" } }),
    db.article.count({ where: { status: "DRAFT" } }),
    db.writer.count(),
    db.category.count(),
    db.edition.count(),
    // Articles with unresolved review flags, most recently edited first.
    db.article.findMany({
      where: { flags: { some: { resolvedAt: null } } },
      select: { id: true, title: true, status: true, _count: { select: { flags: { where: { resolvedAt: null } } } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
  ]);
  const stats = [
    ["Published articles", published],
    ["Drafts", drafts],
    ["Writers", writers],
    ["Categories", categories],
    ["Editions", editions],
  ] as const;
  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {stats.map(([label, n]) => (
          <div key={label} className="rounded-lg border bg-white p-4">
            <div className="text-2xl font-semibold">{n}</div>
            <div className="text-sm text-neutral-500">{label}</div>
          </div>
        ))}
      </div>
      {flagged.length > 0 && (
        <section className="rounded-lg border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-medium">⚑ Articles with text to check</h2>
          <p className="text-sm text-amber-900">Flags raised during import (possible missing text). They stay until marked resolved.</p>
          <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
            {flagged.map((a) => (
              <li key={a.id}>
                <Link href={`/admin/articles/${a.id}`} className="underline">
                  {a.title}
                </Link>{" "}
                <span className="text-amber-900">· {a._count.flags} open{a.status === "DRAFT" ? " · draft" : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap gap-3">
        <Link href="/admin/articles/new" className="rounded bg-neutral-900 px-4 py-2 text-white">New article</Link>
        <Link href="/admin/import" className="rounded border bg-white px-4 py-2">Import PDF / Word</Link>
        <Link href="/admin/homepage" className="rounded border bg-white px-4 py-2">Edit homepage</Link>
        <Link href="/admin/export" className="rounded border bg-white px-4 py-2">Export & back up</Link>
      </div>
    </div>
  );
}
