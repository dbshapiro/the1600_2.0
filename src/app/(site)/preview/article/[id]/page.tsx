import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArticleView } from "@/components/site/ArticlePage";
import { getAdminOrNull } from "@/lib/auth";
import { db } from "@/lib/db";
import { articleInclude } from "@/lib/queries";
import { articlePathFor } from "@/lib/urls";

export const dynamic = "force-dynamic";
// The title stays generic: this is also drawn for people who turn out not to be signed in.
export const metadata: Metadata = { title: "Draft", robots: { index: false, follow: false } };

/** A draft as it will look on the site, to read only. Everyone who isn't signed in gets a 404. */
export default async function DraftPreview({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getAdminOrNull("VIEW_DRAFTS"))) notFound();
  const article = await db.article.findUnique({ where: { id: (await params).id }, include: articleInclude });
  if (!article) notFound();
  if (article.status === "PUBLISHED") redirect(articlePathFor(article));
  return (
    <>
      <div className="sticky top-0 z-50 bg-amber-100 px-4 py-2 text-center font-sans text-sm text-amber-900 shadow-sm">
        <strong>Draft</strong> · not visible to the public.{" "}
        <Link href="/admin/drafts" className="underline">
          Back to drafts
        </Link>
      </div>
      <ArticleView article={article} />
    </>
  );
}
