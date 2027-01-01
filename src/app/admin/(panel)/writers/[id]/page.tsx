import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/admin/ui";
import { WriterForm } from "@/components/admin/WriterForm";

export const metadata = { title: "Edit writer" };

export default async function WriterPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const w = await db.writer.findUnique({ where: { id }, include: { photo: true, _count: { select: { articles: true } } } });
  if (!w) notFound();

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
      />
    </div>
  );
}
