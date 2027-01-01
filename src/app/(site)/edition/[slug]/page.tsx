import { PAGE_WORDS } from "@/lib/homepage/wording";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { publishedPage } from "@/lib/homepage/server";
import { editionTitle } from "@/components/site/articles";
import { editionArticles } from "@/components/site/page-data";
import { EditionList, editionParts } from "@/components/site/page-parts";
import { PageDesign } from "@/components/site/PageDesign";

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

export default async function EditionPage({ params }: Props) {
  const { slug } = await params;
  const edition = await getEdition(slug);
  if (!edition) notFound();

  const design = await publishedPage("edition");
  if (design) return <PageDesign design={design} parts={await editionParts(edition)} />;
  const { groups, total } = await editionArticles(edition.id);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-10 pb-12">
      <header className="mb-10 border-b-2 border-primary pb-6 text-center">
        <p className="font-ui text-xs font-semibold tracking-[0.16em] text-accent uppercase">{PAGE_WORDS.edition.pageKicker}</p>
        <h1 className="mt-2 font-heading text-4xl font-bold text-primary sm:text-6xl">{editionTitle(edition.label)}</h1>
        <p className="mt-3 font-ui text-xs tracking-[0.1em] text-muted uppercase">
          {total} {total === 1 ? "article" : "articles"}
        </p>
      </header>

      <EditionList groups={groups} />
    </div>
  );
}
