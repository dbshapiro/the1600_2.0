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
  return <ArticlePage slug={p.slug} editionSlug={null} requestedPath={`/game/${p.slug}`} />;
}
