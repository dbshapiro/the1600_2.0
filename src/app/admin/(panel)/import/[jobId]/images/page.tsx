import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import type { ExtractedImage, ParsedArticle } from "@/lib/import/types";
import { toolFiles } from "@/lib/pdf-images/load";
import { isToolOnlyJob } from "@/lib/pdf-images/types";
import { PdfImageTool } from "@/components/admin/pdf-images/PdfImageTool";
import type { ItemTarget } from "@/components/admin/pdf-images/SendMenu";

export const dynamic = "force-dynamic";
export const metadata = { title: "Import images" };

/** /admin/import/[jobId]/images — pull the photos out of an import's PDF(s) and send them to its articles. */
export default async function ImportImagesPage({ params }: { params: Promise<{ jobId: string }> }) {
  await requireAdmin();
  const { jobId } = await params;
  const job = await db.importJob.findUnique({
    where: { id: jobId },
    include: { files: { orderBy: { createdAt: "asc" } }, items: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } },
  });
  if (!job) notFound();
  if (isToolOnlyJob(job)) redirect(`/admin/media/pdf-images/${job.id}`);

  const files = await toolFiles(job.files);

  // Import items as send targets, with their current photo for the picker.
  const imageUrl = new Map<string, string>();
  for (const f of job.files) for (const im of (Array.isArray(f.images) ? (f.images as ExtractedImage[]) : [])) imageUrl.set(im.id, im.url);
  const items: ItemTarget[] = job.items.map((i) => {
    const d = i.data as unknown as ParsedArticle;
    const photoUrl = d.mediaUrl ?? (d.imageId ? imageUrl.get(d.imageId) ?? null : null);
    return { id: i.id, title: d.title || "Untitled", hasPhoto: !!(d.mediaId || d.imageId), photoUrl, articleId: i.articleId };
  });

  const title = job.kind === "FULL_EDITION" ? job.files[0]?.filename ?? "Full edition" : `${job.files.length} article file${job.files.length === 1 ? "" : "s"}`;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline gap-3">
          <Link href={`/admin/import/${job.id}`} className="text-sm text-neutral-500 hover:underline">
            ← Back to review
          </Link>
          <h1 className="text-2xl font-semibold">Images · {title}</h1>
        </div>
        <p className="text-sm text-neutral-600">
          Every photo embedded in the PDF at its original resolution. Select images and send them to an article as its main photo or into its body.
        </p>
      </div>
      {files.length ? <PdfImageTool files={files} items={items} /> : <p className="text-sm text-neutral-500">This import has no PDF files (Word files keep their images in the review screen).</p>}
    </div>
  );
}
