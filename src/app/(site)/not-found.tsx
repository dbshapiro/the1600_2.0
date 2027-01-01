import Link from "next/link";
import { PageDesign } from "@/components/site/PageDesign";
import { notFoundParts } from "@/components/site/page-parts";
import { publishedPage } from "@/lib/homepage/server";

export default async function NotFound() {
  const blocks = await publishedPage("notFound");
  if (blocks) return <PageDesign blocks={blocks} parts={notFoundParts()} />;
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <p className="font-ui text-xs font-semibold tracking-[0.16em] text-accent uppercase">404</p>
      <h1 className="mt-3 font-heading text-4xl font-bold text-primary">Page not found</h1>
      <p className="mt-4 font-body text-lg text-muted">
        The story you’re looking for may have moved or hasn’t been published yet.
      </p>
      <Link
        href="/"
        className="mt-8 inline-block border border-rule px-5 py-2 font-ui text-sm text-primary hover:border-accent hover:text-accent"
      >
        Back to the front page
      </Link>
    </div>
  );
}
