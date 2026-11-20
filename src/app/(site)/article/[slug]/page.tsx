import type { Metadata } from "next";
import { ArticlePage, articleMetadata } from "@/components/site/ArticlePage";

// Thin route: all rendering + redirect-to-canonical logic lives in ArticlePage.
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await params;
  return articleMetadata(p.slug, null);
}

export default async function Page({ params }: Props) {
  const p = await params;
  // Old-style and no-edition URLs; redirects to /[edition]/article/... when the article has an edition.
  return <ArticlePage slug={p.slug} editionSlug={null} requestedPath={`/article/${p.slug}`} />;
}
