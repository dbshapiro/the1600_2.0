import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publishedPage } from "@/lib/homepage/server";
import { ArticleList } from "@/components/site/ArticleListItem";
import { GameGrid } from "@/components/site/GameCard";
import { Pagination } from "@/components/site/Pagination";
import { parsePage } from "@/components/site/articles";
import { getCategory, sectionArticles } from "@/components/site/page-data";
import { PageDesign } from "@/components/site/PageDesign";
import { sectionParts } from "@/components/site/page-parts";

export const revalidate = 300;

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const c = await getCategory(slug);
  if (!c) return {};
  return { title: c.name, description: c.description || undefined };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const category = await getCategory(slug);
  if (!category) notFound();

  const page = parsePage((await searchParams).page);
  const blocks = await publishedPage("section", { kind: "section", itemId: category.id });
  if (blocks) return <PageDesign blocks={blocks} parts={await sectionParts(category, page)} />;
  const { articles, pageCount } = await sectionArticles(category.id, page);
  const isGames = category.type === "GAMES";

  return (
    <div className="mx-auto max-w-5xl px-4 pt-10 pb-12">
      <header className="mb-8 border-b-2 border-primary pb-6">
        {category.parent && (
          <Link
            href={`/category/${category.parent.slug}`}
            className="font-ui text-xs font-semibold tracking-[0.14em] text-accent uppercase hover:underline"
          >
            {category.parent.name}
          </Link>
        )}
        <h1 className="font-heading text-4xl font-bold text-primary sm:text-6xl">{category.name}</h1>
        {category.description && (
          <p className="mt-3 max-w-2xl font-body text-lg whitespace-pre-line text-muted">{category.description}</p>
        )}
        {category.children.length > 0 && (
          <ul className="mt-5 flex flex-wrap gap-2" aria-label={`${category.name} subsections`}>
            {category.children.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/category/${c.slug}`}
                  className="inline-block rounded-full border border-rule px-3 py-1 font-ui text-xs font-semibold tracking-[0.08em] text-primary uppercase hover:border-accent hover:text-accent"
                >
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </header>

      {isGames ? (
        <GameGrid articles={articles} />
      ) : (
        <ArticleList articles={articles} showCategory={category.children.length > 0} empty="No articles in this section yet." />
      )}
      <Pagination basePath={`/category/${category.slug}`} page={page} pageCount={pageCount} />
    </div>
  );
}
