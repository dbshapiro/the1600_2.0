import { requireAdmin } from "@/lib/auth";
import { atLeast } from "@/lib/roles";
import Link from "next/link";
import { db } from "@/lib/db";
import { aiStatusForImport } from "@/lib/ai";
import { TrashIcon } from "@/components/admin/icons";
import { BackupImport } from "./BackupImport";
import { DeleteImport } from "./DeleteImport";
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

const fileLabel = (files: { filename: string }[]) => (files.length === 1 ? files[0].filename : `${files.length} files`);

export default async function ImportPage() {
  const me = await requireAdmin();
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
          {atLeast(me.role, "EDIT_SHARE") ? (
            <Link href="/admin/settings/ai" className="underline hover:text-neutral-800">
              AI settings
            </Link>
          ) : (
            "Someone with the “Edit and sharing” role can change this."
          )}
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
              // The row is as wide as the page allows, not the screen, so its layout goes by its own width (@container).
              <li key={j.id} className="group @container relative hover:bg-neutral-50">
                <Link href={`/admin/import/${j.id}`} className="flex flex-col gap-y-1 px-4 py-3 @3xl:flex-row @3xl:items-center @3xl:gap-x-4 @3xl:pr-12">
                  {/* pr-10 keeps a long filename clear of the trash can */}
                  <span className="flex min-w-0 items-center gap-x-4 pr-10 @3xl:pr-0">
                    <span className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[j.status]}`}>{STATUS_LABEL[j.status]}</span>
                    <span className="font-medium truncate max-w-md">{fileLabel(j.files)}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-4 @3xl:flex-1 @3xl:shrink-0 @3xl:flex-nowrap @3xl:whitespace-nowrap">
                    <span className="text-sm text-neutral-500">
                      {j.kind === "FULL_EDITION" ? "Full edition" : "Single articles"}
                      {j.editionId && editionLabel.get(j.editionId) ? ` · ${editionLabel.get(j.editionId)}` : ""}
                      {` · ${j._count.items} item${j._count.items === 1 ? "" : "s"}`}
                    </span>
                    <span className="ml-auto text-xs text-neutral-400">{j.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
                  </span>
                </Link>
                {/* Beside the link, not inside it, so clicking it doesn't open the import. Touch screens can't hover, so there it always shows. */}
                <DeleteImport
                  jobId={j.id}
                  label={`Delete import ${fileLabel(j.files)}`}
                  className="absolute right-2 top-2 rounded p-2 text-neutral-500 opacity-0 hover:bg-red-50 hover:text-red-700 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                >
                  <TrashIcon />
                </DeleteImport>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
