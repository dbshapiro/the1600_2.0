import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { deleteStoredFile } from "./files";
import { emptyParsedArticle, type ExtractedImage, type PagePreview, type ParsedArticle } from "./types";

export type NewImportFile = { url: string; filename: string; mime: string };

/**
 * Create an ImportJob with its files. For single-article imports, one
 * placeholder ImportItem per file is created right away; it carries the
 * default edition/category until parsing fills in the rest.
 */
export async function createImportJob(input: {
  kind: "FULL_EDITION" | "SINGLE";
  editionId: string | null;
  categoryId: string | null;
  files: NewImportFile[];
}) {
  const editionId = input.editionId && (await db.edition.findUnique({ where: { id: input.editionId } })) ? input.editionId : null;
  const categoryId = input.categoryId && (await db.category.findUnique({ where: { id: input.categoryId } })) ? input.categoryId : null;
  const job = await db.importJob.create({ data: { kind: input.kind, editionId } });
  let order = 0;
  for (const f of input.files) {
    const file = await db.importFile.create({ data: { jobId: job.id, filename: f.filename.slice(0, 200), mime: f.mime, url: f.url } });
    if (input.kind === "SINGLE") {
      const data = emptyParsedArticle({
        title: f.filename.replace(/\.[a-z0-9]+$/i, ""),
        categoryIds: categoryId ? [categoryId] : [],
        editionId,
        warnings: ["Waiting to be parsed…"],
      });
      await db.importItem.create({
        data: { jobId: job.id, fileId: file.id, sortOrder: order++, source: "pending", data: data as unknown as Prisma.InputJsonValue },
      });
    }
  }
  return job;
}

/** What deleting an import would touch, for the "Delete this import?" dialog. */
export type ImportContents = { filename: string; fileCount: number; notMade: number; drafts: number; published: number };

/**
 * Articles made from this import that still exist. An article that another
 * import also points to isn't counted as this import's to delete. (The app
 * never creates that situation, but nothing in the database forbids it.)
 */
async function madeArticles(tx: Prisma.TransactionClient, jobId: string) {
  const items = await tx.importItem.findMany({ where: { jobId, articleId: { not: null } }, select: { articleId: true } });
  const ids = [...new Set(items.map((i) => i.articleId!))];
  if (!ids.length) return [];
  const shared = await tx.importItem.findMany({ where: { jobId: { not: jobId }, articleId: { in: ids } }, select: { articleId: true } });
  const elsewhere = new Set(shared.map((i) => i.articleId));
  return tx.article.findMany({ where: { id: { in: ids.filter((id) => !elsewhere.has(id)) } }, select: { id: true, status: true } });
}

/** Null when the import is already gone. */
export async function importContents(jobId: string): Promise<ImportContents | null> {
  const job = await db.importJob.findUnique({
    where: { id: jobId },
    select: { files: { select: { filename: true } }, items: { select: { articleId: true, data: true } } },
  });
  if (!job) return null;
  const made = await madeArticles(db, jobId);
  const published = made.filter((a) => a.status === "PUBLISHED").length;
  return {
    filename: job.files.length === 1 ? job.files[0].filename : `${job.files.length} files`,
    fileCount: job.files.length,
    notMade: job.items.filter((i) => !i.articleId && !(i.data as unknown as ParsedArticle).skip).length,
    drafts: made.length - published,
    published,
  };
}

/**
 * Delete a job and the files it stored. Extracted photos that became Media
 * rows (used by created drafts) are kept. Deleting an import that's already
 * gone does nothing.
 *
 * Articles made from the import are kept unless `articles` is given: the
 * number of articles the person agreed to delete. If that no longer matches
 * (say, more drafts were created in another tab), nothing is deleted.
 */
export async function deleteImportJob(jobId: string, opts: { articles?: number } = {}) {
  const urls: string[] = [];
  const used = new Set<string>();
  // All or nothing: if any step fails, the database is left as it was. Files
  // can't be rolled back, so they go last, once the database part is final.
  await db.$transaction(async (tx) => {
    const files = await tx.importFile.findMany({ where: { jobId } });
    for (const f of files) {
      urls.push(f.url);
      for (const p of (f.pages as PagePreview[]) ?? []) urls.push(p.url);
      for (const im of (f.images as ExtractedImage[]) ?? []) urls.push(im.url);
    }
    for (const m of await tx.media.findMany({ where: { url: { in: urls } }, select: { url: true } })) used.add(m.url);
    if (opts.articles !== undefined) {
      const made = await madeArticles(tx, jobId);
      if (made.length !== opts.articles) throw new Error("The articles in this import have changed. Close this and try again.");
      await tx.article.deleteMany({ where: { id: { in: made.map((a) => a.id) } } });
    }
    // Flags that never made it onto a draft go with the import; flags already
    // attached to an article stay with that article.
    await tx.contentFlag.deleteMany({ where: { importJobId: jobId, articleId: null } });
    await tx.importJob.deleteMany({ where: { id: jobId } });
  });
  for (const u of urls) if (!used.has(u)) await deleteStoredFile(u);
}
