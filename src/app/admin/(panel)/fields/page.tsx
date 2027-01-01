import { requireAdmin } from "@/lib/auth";
import { getFieldDefinitions } from "@/lib/queries";
import { PageHeader } from "@/components/admin/ui";
import { FieldsEditor } from "@/components/admin/FieldsEditor";

export const metadata = { title: "Article fields" };

export default async function FieldsPage() {
  await requireAdmin("SITE_EDIT");
  const defs = await getFieldDefinitions();
  return (
    <div className="max-w-4xl">
      <PageHeader title="Article fields" />
      <p className="mb-6 text-sm text-neutral-600">
        These fields make up the article form, in this order. Drag to reorder. Changes apply to every article right away.
      </p>
      <FieldsEditor
        initial={defs.map((d) => ({
          id: d.id,
          key: d.key,
          label: d.label,
          type: d.type,
          builtIn: d.builtIn,
          required: d.required,
          showOnArticlePage: d.showOnArticlePage,
          helpText: d.helpText,
        }))}
      />
    </div>
  );
}
