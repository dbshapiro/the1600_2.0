import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { ArticleList } from "@/components/site/ArticleListItem";
import { MediaImage } from "@/components/site/MediaImage";
import { Pagination } from "@/components/site/Pagination";
import { listArticles, parsePage } from "@/components/site/articles";
import { PageDesign } from "@/components/site/PageDesign";
import { writerParts } from "@/components/site/page-parts";
import { publishedPage } from "@/lib/homepage/server";

export const revalidate = 300;

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
};

const getWriter = cache((slug: string) => db.writer.findUnique({ where: { slug }, include: { photo: true } }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const w = await getWriter(slug);
  if (!w) return {};
  return {
    title: w.name,
    description: w.bio.slice(0, 200) || undefined,
    openGraph: w.photo ? { images: [{ url: w.photo.url }] } : undefined,
  };
}

export default async function WriterPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const writer = await getWriter(slug);
  if (!writer) notFound();

  const page = parsePage((await searchParams).page);
  const blocks = await publishedPage("writer");
  if (blocks) return <PageDesign blocks={blocks} parts={await writerParts(writer, page)} />;
  const { articles, pageCount, total } = await listArticles({ writers: { some: { writerId: writer.id } } }, page);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-10 pb-12">
      <header className="mb-10 flex flex-col items-center gap-6 border-b-2 border-primary pb-8 text-center sm:flex-row sm:items-start sm:text-left">
        {writer.photo && (
          <MediaImage
            media={writer.photo}
            alt={writer.name}
            priority
            className="h-32 w-32 shrink-0 rounded-full object-cover sm:h-36 sm:w-36"
          />
        )}
        <div>
          <h1 className="font-heading text-4xl font-bold text-primary sm:text-5xl">{writer.name}</h1>
          {writer.bio && <p className="mt-3 max-w-2xl font-body text-lg leading-relaxed whitespace-pre-line text-ink">{writer.bio}</p>}
          <p className="mt-3 font-ui text-xs tracking-[0.1em] text-muted uppercase">
            {total} {total === 1 ? "article" : "articles"}
          </p>
        </div>
      </header>

      <ArticleList articles={articles} empty="No published articles yet." />
      <Pagination basePath={`/writer/${writer.slug}`} page={page} pageCount={pageCount} />
    </div>
  );
}
