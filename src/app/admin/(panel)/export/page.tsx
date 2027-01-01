import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { existsSync, statSync } from "fs";
import { PageHeader, card } from "@/components/admin/ui";
import { ExportForm, type ExportOption } from "@/components/admin/ExportForm";
import { categoryOptions } from "@/lib/articles/options";
import { db } from "@/lib/db";
import { uploadUrlsIn } from "@/lib/export/uploads";
import { localPathForUrl } from "@/lib/storage";

export const metadata = { title: "Export & backup" };

type Search = { edition?: string; category?: string; articles?: string };

export default async function ExportPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const sp = await searchParams;
  const [articles, editions, categories, media, importFiles] = await Promise.all([
    db.article.findMany({ select: {
        id: true,
        title: true,
        status: true,
        editionId: true,
        edition: { select: { label: true } },
        writers: { select: { writer: { select: { name: true } } }, orderBy: { position: "asc" } },
        categories: { select: { categoryId: true } },
      },
      orderBy: [{ edition: { sortOrder: "desc" } }, { title: "asc" }],
    }),
    db.edition.findMany({ orderBy: [{ sortOrder: "desc" }, { createdAt: "desc" }] }),
    categoryOptions(),
    db.media.findMany({ select: { url: true } }),
    db.importFile.findMany({ select: { url: true, images: true, pages: true } }),
  ]);

  const count = (list: typeof articles) => ({
    published: list.filter((a) => a.status === "PUBLISHED").length,
    drafts: list.filter((a) => a.status === "DRAFT").length,
  });
  const selectedIds = new Set((sp.articles ?? "").split(",").filter(Boolean));
  const selected = articles.filter((a) => selectedIds.has(a.id));

  const editionOpts: ExportOption[] = editions.map((e) => ({ id: e.id, label: e.label, ...count(articles.filter((a) => a.editionId === e.id)) }));
  const categoryOpts: ExportOption[] = categories.map((c) => {
    // A section includes its subsections, the same as its page on the website.
    const ids = new Set([c.id, ...categories.filter((x) => x.parentId === c.id).map((x) => x.id)]);
    return { id: c.id, label: c.path, ...count(articles.filter((a) => a.categories.some((x) => ids.has(x.categoryId)))) };
  });

  // Only checks files on this server's disk; cloud storage is checked during the export.
  const missing = media.filter((m) => m.url.startsWith("/uploads/") && !onDisk(m.url)).length;
  let importBytes = 0;
  for (const url of uploadUrlsIn(importFiles)) importBytes += sizeOf(url);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Export & backup" />
      <p className="mb-6 text-sm text-neutral-600">
        Save articles to your computer to print, share or keep. Any zip you download here can be turned back into a website later, even without this software.
      </p>
      {missing > 0 && (
        <p role="alert" className="mb-6 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {missing} photo{missing === 1 ? " is" : "s are"} missing from the server and can&apos;t be exported. The zip will list {missing === 1 ? "it" : "them"} in PROBLEMS.txt.
        </p>
      )}
      <ExportForm
        // A new key resets the form when arriving from a different "Export" link.
        key={`${sp.edition}|${sp.category}|${sp.articles}`}
        all={count(articles)}
        editions={editionOpts}
        categories={categoryOpts}
        articles={articles.map((a) => ({
          id: a.id,
          title: a.title,
          detail: [a.edition?.label ?? "No edition", a.writers.map((w) => w.writer.name).join(", "), a.status === "DRAFT" && "Draft"].filter(Boolean).join(" · "),
        }))}
        selected={selected.length ? { ids: selected.map((a) => a.id), ...count(selected) } : null}
        start={{ edition: sp.edition, category: sp.category }}
        importMb={Math.round(importBytes / 1024 / 1024)}
      />
      <details className={`${card} mt-6 p-4 text-sm`}>
        <summary className="cursor-pointer font-medium">How do I use a backup later?</summary>
        <div className="mt-3 space-y-3 text-neutral-700">
          <p>
            <b>To get a website without this software:</b> unzip the file and follow READ ME FIRST.txt inside. It takes one command and makes a complete website, a database and
            spreadsheets.
          </p>
          <p>
            <b>To load it into this software</b> (for example after moving to a new server), go to{" "}
            <Link href="/admin/import" className="underline">
              Import
            </Link>{" "}
            and choose the file under Backup. It adds what&apos;s missing and never deletes or replaces anything.
          </p>
          <p>Admin logins, passwords and AI keys are never exported.</p>
        </div>
      </details>
    </div>
  );
}

function onDisk(url: string) {
  const p = localPathForUrl(url);
  return !!p && existsSync(p);
}

function sizeOf(url: string) {
  const p = localPathForUrl(url);
  return (p && statSync(p, { throwIfNoEntry: false })?.size) || 0;
}
