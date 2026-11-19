import { ArticleEditor } from "@/components/admin/ArticleEditor";
import { emptyEditorArticle, loadEditorData } from "@/lib/articles/editor-data";

export const metadata = { title: "New article" };

export default async function NewArticlePage() {
  const data = await loadEditorData();
  return <ArticleEditor initial={emptyEditorArticle} {...data} />;
}
