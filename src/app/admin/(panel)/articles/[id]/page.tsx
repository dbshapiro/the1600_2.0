import { notFound } from "next/navigation";
import { ArticleEditor } from "@/components/admin/ArticleEditor";
import { loadEditorArticle, loadEditorData } from "@/lib/articles/editor-data";

export const metadata = { title: "Edit article" };

export default async function EditArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [article, data] = await Promise.all([loadEditorArticle(id), loadEditorData()]);
  if (!article) notFound();
  // key: remount the editor (fresh state) when navigating between articles
  return <ArticleEditor key={article.id} initial={article} {...data} />;
}
