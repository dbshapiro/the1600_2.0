import type { Metadata } from "next";
import { ArticlePage, articleMetadata } from "@/components/site/ArticlePage";
import { notFound } from "next/navigation";
import { ARTICLE_KINDS, type ArticleKind } from "@/lib/urls";
// Thin route: all rendering + redirect-to-canonical logic lives in ArticlePage.
type Props = { params: Promise<{ edition: string; kind: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await params;
  return articleMetadata(p.slug, p.edition);
}

export default async function Page({ params }: Props) {
  const p = await params;
  // /fall-2026/article/slug or /fall-2026/game/slug. Anything else under a
  // top-level segment (e.g. /foo/bar/baz) is not an article URL.
  if (!ARTICLE_KINDS.includes(p.kind as ArticleKind)) notFound();
  return <ArticlePage slug={p.slug} editionSlug={p.edition} requestedPath={`/${p.edition}/${p.kind}/${p.slug}`} />;
}
