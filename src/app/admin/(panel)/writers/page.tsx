import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/admin/ui";
import { WritersList } from "@/components/admin/WritersList";

export const metadata = { title: "Writers" };

/** ?q= starts with a search; ?tick=<id> starts with that writer ticked for merging. */
export default async function WritersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; tick?: string | string[] }> }) {
  await requireAdmin();
  const { q, tick } = await searchParams;
  const writers = await db.writer.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, slug: true, photo: { select: { url: true } }, _count: { select: { articles: true } } },
  });
  return (
    <div className="max-w-5xl">
      <PageHeader title="Writers" />
      <WritersList
        writers={writers.map((w) => ({ id: w.id, name: w.name, slug: w.slug, photoUrl: w.photo?.url ?? null, count: w._count.articles }))}
        initialQuery={typeof q === "string" ? q : ""}
        initialTicked={typeof tick === "string" ? [tick] : []}
      />
    </div>
  );
}
