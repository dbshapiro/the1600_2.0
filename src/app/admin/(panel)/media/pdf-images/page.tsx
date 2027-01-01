import { requireAdmin } from "@/lib/auth";
import { listToolUploads, toolEntries } from "@/lib/pdf-images/service";
import { PdfUploadForm } from "@/components/admin/pdf-images/PdfUploadForm";
import { ToolUploadList } from "@/components/admin/pdf-images/ToolUploadList";

export const dynamic = "force-dynamic";
export const metadata = { title: "PDF images" };

/** /admin/media/pdf-images — upload any PDF and pull its images out, outside of an import. */
export default async function PdfImagesPage() {
  await requireAdmin();
  const jobs = await listToolUploads();
  const rows = jobs.map((j) => ({
    jobId: j.id,
    filename: j.files[0]?.filename ?? "PDF",
    images: toolEntries(j.files[0]?.images).filter((e) => !e.small).length,
    createdAt: j.createdAt.toISOString(),
  }));
  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold">PDF images</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Extract photos from a PDF at full resolution and send them to any article. To import articles from an edition, use Import instead.
        </p>
      </div>
      <PdfUploadForm blobUpload={Boolean(process.env.BLOB_READ_WRITE_TOKEN)} />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Uploaded PDFs</h2>
        <ToolUploadList rows={rows} />
      </section>
    </div>
  );
}
