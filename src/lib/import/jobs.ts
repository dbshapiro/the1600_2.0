import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { deleteStoredFile } from "./files";
import { emptyParsedArticle, type ExtractedImage, type PagePreview } from "./types";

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

/**
 * Delete a job and the files it stored. Extracted photos that became Media
 * rows (used by created drafts) are kept.
 */
export async function deleteImportJob(jobId: string) {
  const files = await db.importFile.findMany({ where: { jobId } });
  const urls: string[] = [];
  for (const f of files) {
    urls.push(f.url);
    for (const p of (f.pages as PagePreview[]) ?? []) urls.push(p.url);
    for (const im of (f.images as ExtractedImage[]) ?? []) urls.push(im.url);
  }
  const used = new Set((await db.media.findMany({ where: { url: { in: urls } }, select: { url: true } })).map((m) => m.url));
  // Flags that never made it onto a draft go with the import; flags already
  // attached to an article stay with that article.
  await db.contentFlag.deleteMany({ where: { importJobId: jobId, articleId: null } });
  await db.importJob.delete({ where: { id: jobId } });
  for (const u of urls) if (!used.has(u)) await deleteStoredFile(u);
}
