import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { articleInclude, type ArticleWithRelations } from "@/lib/queries";
import { ArticleList } from "@/components/site/ArticleListItem";
import { editionTitle, newestFirst, published } from "@/components/site/articles";

export const revalidate = 300;

// Cache each edition page on first request (ISR); see article/[slug]/page.tsx.
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string }> };

const getEdition = cache((slug: string) => db.edition.findUnique({ where: { slug } }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const e = await getEdition(slug);
  return e ? { title: editionTitle(e.label) } : {};
}

type Group = { key: string; name: string; slug: string | null; order: number[]; articles: ArticleWithRelations[] };

export default async function EditionPage({ params }: Props) {
  const { slug } = await params;
  const edition = await getEdition(slug);
  if (!edition) notFound();

  const articles = await db.article.findMany({
    where: published({ editionId: edition.id }),
    include: articleInclude,
    orderBy: newestFirst,
  });

  // Category sort keys so groups follow the nav order (parent first, then child).
  const cats = await db.category.findMany({ select: { id: true, sortOrder: true, parentId: true } });
  const byId = new Map(cats.map((c) => [c.id, c]));
  const orderOf = (id: string): number[] => {
    const c = byId.get(id);
    if (!c) return [Infinity];
    return c.parentId ? [...orderOf(c.parentId), c.sortOrder] : [c.sortOrder];
  };

  // Group by primary category (position 0).
  const groups = new Map<string, Group>();
  for (const a of articles) {
    const primary = a.categories[0]?.category;
    const key = primary?.id ?? "_none";
    let g = groups.get(key);
    if (!g) {
      g = primary
        ? { key, name: primary.name, slug: primary.slug, order: orderOf(primary.id), articles: [] }
        : { key, name: "More", slug: null, order: [Infinity], articles: [] };
      groups.set(key, g);
    }
    g.articles.push(a);
  }
  const sorted = [...groups.values()].sort((a, b) => {
    for (let i = 0; i < Math.max(a.order.length, b.order.length); i++) {
      const d = (a.order[i] ?? -1) - (b.order[i] ?? -1);
      if (d !== 0 && !Number.isNaN(d)) return d;
    }
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="mx-auto max-w-5xl px-4 pt-10 pb-12">
      <header className="mb-10 border-b-2 border-primary pb-6 text-center">
        <p className="font-ui text-xs font-semibold tracking-[0.16em] text-accent uppercase">The Print Edition</p>
        <h1 className="mt-2 font-heading text-4xl font-bold text-primary sm:text-6xl">{editionTitle(edition.label)}</h1>
        <p className="mt-3 font-ui text-xs tracking-[0.1em] text-muted uppercase">
          {articles.length} {articles.length === 1 ? "article" : "articles"}
        </p>
      </header>

      {sorted.length === 0 && <p className="py-10 text-center font-ui text-sm text-muted">No articles published in this edition yet.</p>}

      {sorted.map((g) => (
        <section key={g.key} className="mb-12" aria-labelledby={`sec-${g.key}`}>
          <h2 id={`sec-${g.key}`} className="mb-2 font-ui text-sm font-bold tracking-[0.14em] text-primary uppercase">
            {g.slug ? (
              <Link href={`/category/${g.slug}`} className="hover:text-accent">
                {g.name}
              </Link>
            ) : (
              g.name
            )}
          </h2>
          <ArticleList articles={g.articles} showCategory={false} />
        </section>
      ))}
    </div>
  );
}
