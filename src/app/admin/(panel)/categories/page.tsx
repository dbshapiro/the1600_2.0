import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/admin/ui";
import { CategoryTree, type CategoryNode } from "@/components/admin/CategoryTree";

export const metadata = { title: "Categories" };

export default async function CategoriesPage() {
  await requireAdmin();
  const cats = await db.category.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { _count: { select: { articles: true } } },
  });
  const nodes: CategoryNode[] = cats.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    type: c.type,
    showInNav: c.showInNav,
    parentId: c.parentId,
    count: c._count.articles,
  }));
  return (
    <div className="max-w-4xl">
      <PageHeader title="Categories" />
      <p className="mb-6 text-sm text-neutral-600">
        Top-level categories appear in the site menu; subcategories appear in their dropdown. Drag ⋮⋮ to reorder. Renaming a
        category updates every article and menu automatically.
      </p>
      <CategoryTree initial={nodes} />
    </div>
  );
}
