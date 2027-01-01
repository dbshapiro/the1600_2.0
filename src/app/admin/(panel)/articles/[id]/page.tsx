import { requireAdmin } from "@/lib/auth";
import { notFound } from "next/navigation";
import { ArticleEditor } from "@/components/admin/ArticleEditor";
import { ArticleFlags } from "@/components/admin/flags/ArticleFlags";
import { loadEditorArticle, loadEditorData } from "@/lib/articles/editor-data";
import { listArticleFlags } from "@/lib/import/flags";

export const metadata = { title: "Edit article" };

export default async function EditArticlePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const [article, data, flags] = await Promise.all([loadEditorArticle(id), loadEditorData(), listArticleFlags(id)]);
  if (!article) notFound();
  return (
    <div className="space-y-4">
      {/* Review flags carried over from the import (admin-only, never on the public site). */}
      {flags.length > 0 && <ArticleFlags flags={flags} />}
      {/* key: remount the editor (fresh state) when navigating between articles */}
      <ArticleEditor key={article.id} initial={article} {...data} />
    </div>
  );
}
