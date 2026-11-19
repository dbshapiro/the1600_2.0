import Link from "next/link";
import { db } from "@/lib/db";

export default async function AdminDashboard() {
  const [published, drafts, writers, categories, editions] = await Promise.all([
    db.article.count({ where: { status: "PUBLISHED" } }),
    db.article.count({ where: { status: "DRAFT" } }),
    db.writer.count(),
    db.category.count(),
    db.edition.count(),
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
      <div className="flex flex-wrap gap-3">
        <Link href="/admin/articles/new" className="rounded bg-neutral-900 px-4 py-2 text-white">New article</Link>
        <Link href="/admin/import" className="rounded border bg-white px-4 py-2">Import PDF / Word</Link>
        <Link href="/admin/homepage" className="rounded border bg-white px-4 py-2">Edit homepage</Link>
      </div>
    </div>
  );
}
