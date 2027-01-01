import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { toolFiles } from "@/lib/pdf-images/load";
import { isToolOnlyJob } from "@/lib/pdf-images/types";
import { PdfImageTool } from "@/components/admin/pdf-images/PdfImageTool";

export const dynamic = "force-dynamic";
export const metadata = { title: "PDF images" };

/** /admin/media/pdf-images/[jobId] — the image tool for one standalone upload. */
export default async function PdfImagesUploadPage({ params }: { params: Promise<{ jobId: string }> }) {
  await requireAdmin();
  const { jobId } = await params;
  const job = await db.importJob.findUnique({ where: { id: jobId }, include: { files: { orderBy: { createdAt: "asc" } } } });
  if (!job || !isToolOnlyJob(job)) notFound();
  const files = await toolFiles(job.files);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline gap-3">
        <Link href="/admin/media/pdf-images" className="text-sm text-neutral-500 hover:underline">
          ← PDF images
        </Link>
        <h1 className="text-2xl font-semibold">{job.files[0]?.filename ?? "PDF"}</h1>
      </div>
      <PdfImageTool files={files} items={[]} />
    </div>
  );
}
