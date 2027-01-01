import Link from "next/link";
import { PageDesign } from "@/components/site/PageDesign";
import { notFoundParts } from "@/components/site/page-parts";
import { PAGE_WORDS } from "@/lib/homepage/wording";
import { publishedPage } from "@/lib/homepage/server";

export default async function NotFound() {
  const design = await publishedPage("notFound");
  if (design) return <PageDesign design={design} parts={notFoundParts()} />;
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <p className="font-ui text-xs font-semibold tracking-[0.16em] text-accent uppercase">{PAGE_WORDS.notFound.pageKicker}</p>
      <h1 className="mt-3 font-heading text-4xl font-bold text-primary">{PAGE_WORDS.notFound.pageTitle}</h1>
      <p className="mt-4 font-body text-lg text-muted">
        {PAGE_WORDS.notFound.pageSummary}
      </p>
      <Link
        href="/"
        className="mt-8 inline-block border border-rule px-5 py-2 font-ui text-sm text-primary hover:border-accent hover:text-accent"
      >
        {PAGE_WORDS.notFound.pageHomeLink}
      </Link>
    </div>
  );
}
