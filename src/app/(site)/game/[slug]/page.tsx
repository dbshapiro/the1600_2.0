import type { Metadata } from "next";
import { ArticlePage, articleMetadata } from "@/components/site/ArticlePage";

// Thin route: all rendering + redirect-to-canonical logic lives in ArticlePage.
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return articleMetadata((await params).slug);
}

export default async function Page({ params }: Props) {
  const p = await params;
  return <ArticlePage slug={p.slug} requestedPath={`/game/${p.slug}`} />;
}
