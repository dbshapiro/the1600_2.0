import Link from "next/link";
import { db } from "@/lib/db";
import { aiStatusForImport } from "@/lib/ai";
import { BackupImport } from "./BackupImport";
import { ImportForms } from "./ImportForms";
import { TOOL_ONLY_JOB_MARKER } from "@/lib/pdf-images/types";

export const metadata = { title: "Import" };
export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = {
  PENDING: "bg-neutral-100 text-neutral-700",
  PROCESSING: "bg-amber-100 text-amber-800",
  READY: "bg-blue-100 text-blue-800",
  DONE: "bg-green-100 text-green-800",
  FAILED: "bg-red-100 text-red-800",
};
const STATUS_LABEL: Record<string, string> = {
  PENDING: "Waiting",
  PROCESSING: "Parsing…",
  READY: "Ready for review",
  DONE: "Drafts created",
  FAILED: "Failed",
};

export default async function ImportPage() {
  const [editions, categories, jobs] = await Promise.all([
    db.edition.findMany({ orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }], select: { id: true, label: true } }),
    db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.importJob.findMany({
      // Uploads made only to pull images out (PDF image tool) aren't imports.
      where: { error: { not: TOOL_ONLY_JOB_MARKER } },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { files: { select: { filename: true } }, _count: { select: { items: true } } },
    }),
  ]);
  const aiStatus = await aiStatusForImport();
  const editionLabel = new Map(editions.map((e) => [e.id, e.label]));

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold">Import</h1>
        <p className="text-sm text-neutral-600 mt-1">
          Upload a whole edition or individual articles. Everything is parsed into drafts you can review before anything is created. You can also put back a backup.
        </p>
        <p className={`text-xs mt-2 ${aiStatus.active ? "text-neutral-500" : "text-amber-800"}`}>
          {aiStatus.text}{" "}
          <Link href="/admin/settings/ai" className="underline hover:text-neutral-800">
            AI settings
          </Link>
        </p>
      </div>

      <ImportForms editions={editions} categories={categories} blobUpload={Boolean(process.env.BLOB_READ_WRITE_TOKEN)} />
      <BackupImport />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Past imports</h2>
        {jobs.length === 0 ? (
          <p className="text-sm text-neutral-500">Nothing imported yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-white">
            {jobs.map((j) => (
              <li key={j.id}>
                <Link href={`/admin/import/${j.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-neutral-50">
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[j.status]}`}>{STATUS_LABEL[j.status]}</span>
                  <span className="font-medium truncate max-w-md">
                    {j.files.length === 1 ? j.files[0].filename : `${j.files.length} files`}
                  </span>
                  <span className="text-sm text-neutral-500">
                    {j.kind === "FULL_EDITION" ? "Full edition" : "Single articles"}
                    {j.editionId && editionLabel.get(j.editionId) ? ` · ${editionLabel.get(j.editionId)}` : ""}
                    {` · ${j._count.items} item${j._count.items === 1 ? "" : "s"}`}
                  </span>
                  <span className="ml-auto text-xs text-neutral-400">{j.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
