import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/admin/ui";
import { EditionsManager } from "@/components/admin/EditionsManager";

export const metadata = { title: "Editions" };

export default async function EditionsPage() {
  await requireAdmin();
  const editions = await db.edition.findMany({
    orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }],
    include: { _count: { select: { articles: true } } },
  });
  return (
    <div className="max-w-4xl">
      <PageHeader title="Editions" />
      <p className="mb-6 text-sm text-neutral-600">Newest first. The newest edition is treated as the “current” issue on the site.</p>
      <EditionsManager
        initial={editions.map((e) => ({ id: e.id, season: e.season, year: e.year, label: e.label, slug: e.slug, count: e._count.articles }))}
      />
    </div>
  );
}
