import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { writerNameKey } from "@/lib/articles/names";
import { PageHeader } from "@/components/admin/ui";
import { WriterForm } from "@/components/admin/WriterForm";

export const metadata = { title: "Edit writer" };

export default async function WriterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [w, all] = await Promise.all([
    db.writer.findUnique({ where: { id }, include: { photo: true, _count: { select: { articles: true } } } }),
    db.writer.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!w) notFound();
  const key = writerNameKey(w.name);
  // Likely duplicates (same name ignoring class year) are starred and listed first.
  const others = all
    .filter((o) => o.id !== w.id)
    .map((o) => ({ ...o, suggested: writerNameKey(o.name) === key }))
    .sort((a, b) => Number(b.suggested) - Number(a.suggested));

  return (
    <div className="max-w-3xl">
      <Link href="/admin/writers" className="text-sm text-neutral-500 hover:underline">
        ← Writers
      </Link>
      <PageHeader title={w.name} />
      <WriterForm
        key={`${w.id}-${w.slug}`}
        writer={{
          id: w.id,
          name: w.name,
          slug: w.slug,
          bio: w.bio,
          photo: w.photo ? { id: w.photo.id, url: w.photo.url, width: w.photo.width, height: w.photo.height } : null,
          count: w._count.articles,
        }}
        others={others}
      />
    </div>
  );
}
