import { requireAdmin } from "@/lib/auth";
import { notFound, redirect } from "next/navigation";
import { isToolOnlyJob } from "@/lib/pdf-images/types";
import Link from "next/link";
import { db } from "@/lib/db";
import { getActiveAi } from "@/lib/ai";
import { PROVIDERS } from "@/lib/ai/providers";
import { emptyParsedArticle, type PagePreview, type ParsedArticle } from "@/lib/import/types";
import { listJobFlags } from "@/lib/import/flags";
import { ReviewClient } from "./ReviewClient";
import { ProcessingPanel } from "./ProcessingPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review import" };

export default async function ReviewPage({ params }: { params: Promise<{ jobId: string }> }) {
  await requireAdmin();
  const { jobId } = await params;
  const job = await db.importJob.findUnique({
    where: { id: jobId },
    include: { files: { orderBy: { createdAt: "asc" } }, items: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } },
  });
  if (!job) notFound();
  if (isToolOnlyJob(job)) redirect(`/admin/media/pdf-images/${job.id}`);
  const ai = await getActiveAi();
  const aiName = ai ? PROVIDERS[ai.id].label : null;

  const files = job.files.map((f) => ({
    id: f.id,
    filename: f.filename,
    status: f.status,
    error: f.error,
    pages: (f.pages as PagePreview[]) ?? [],
  }));

  const header = (
    <div className="flex flex-wrap items-baseline gap-3">
      <Link href="/admin/import" className="text-sm text-neutral-500 hover:underline">
        ← Imports
      </Link>
      <h1 className="text-2xl font-semibold">
        {job.kind === "FULL_EDITION" ? files[0]?.filename ?? "Full edition" : `${files.length} article file${files.length === 1 ? "" : "s"}`}
      </h1>
    </div>
  );

  if (job.status === "PENDING" || job.status === "PROCESSING") {
    return (
      <div className="space-y-6">
        {header}
        <ProcessingPanel jobId={job.id} files={files.map((f) => ({ id: f.id, filename: f.filename, status: f.status, error: f.error }))} aiName={aiName} />
      </div>
    );
  }

  const [editions, categories, writers, customFields, flags] = await Promise.all([
    db.edition.findMany({ orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }], select: { id: true, label: true } }),
    db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.writer.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.fieldDefinition.findMany({ where: { builtIn: false }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    listJobFlags(job.id),
  ]);

  const items = job.items.map((i) => ({
    id: i.id,
    fileId: i.fileId,
    sortOrder: i.sortOrder,
    source: i.source,
    articleId: i.articleId,
    data: { ...emptyParsedArticle(), ...(i.data as object) } as ParsedArticle,
  }));

  return (
    <div className="space-y-6">
      {header}
      <ReviewClient
        job={{ id: job.id, kind: job.kind, status: job.status, error: job.error, editionId: job.editionId }}
        files={files}
        initialItems={items}
        editions={editions}
        initialCategories={categories}
        writers={writers}
        customFields={customFields.map((f) => ({ key: f.key, label: f.label, type: f.type, helpText: f.helpText }))}
        flags={flags}
        aiName={aiName}
      />
    </div>
  );
}
