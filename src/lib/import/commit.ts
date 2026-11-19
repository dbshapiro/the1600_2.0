import "server-only";
import { db } from "@/lib/db";
import { textToDoc } from "@/lib/richtext";
import { uniqueSlug } from "@/lib/slug";
import type { Prisma } from "@/generated/prisma/client";
import { cleanWriterName, matchWriter, type WriterLike } from "./match";
import type { ExtractedImage, ParsedArticle } from "./types";

export type CommitResult = { itemId: string; articleId: string; title: string; created: boolean }[];

/**
 * Turn reviewed ImportItems into DRAFT articles.
 * Idempotent: items that already have an articleId are skipped, so pressing
 * "Create drafts" twice never duplicates. Each item is written in its own
 * transaction so one bad item doesn't block the rest.
 */
export async function commitJob(jobId: string): Promise<{ results: CommitResult; errors: string[] }> {
  const job = await db.importJob.findUnique({
    where: { id: jobId },
    include: { items: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }, files: true },
  });
  if (!job) throw new Error("Import not found");

  const writers: WriterLike[] = await db.writer.findMany({ select: { id: true, name: true } });
  const validCategoryIds = new Set((await db.category.findMany({ select: { id: true } })).map((c) => c.id));
  const validEditionIds = new Set((await db.edition.findMany({ select: { id: true } })).map((e) => e.id));
  const imagesById = new Map<string, ExtractedImage>();
  for (const f of job.files) for (const im of (f.images as ExtractedImage[]) ?? []) imagesById.set(im.id, im);
  const mediaForImage = new Map<string, string>();

  const results: CommitResult = [];
  const errors: string[] = [];

  for (const item of job.items) {
    const data = item.data as unknown as ParsedArticle;
    if (item.articleId) {
      results.push({ itemId: item.id, articleId: item.articleId, title: data.title, created: false });
      continue;
    }
    if (data.skip) continue;
    if (!data.title?.trim()) {
      errors.push(`An item without a title was skipped.`);
      continue;
    }
    try {
      const articleId = await db.$transaction(async (tx) => {
        // writers: reuse matches, create the rest (and remember them for later items)
        const writerIds: string[] = [];
        for (const raw of data.writers ?? []) {
          const m = matchWriter(raw, writers);
          let id = m.writer?.id;
          if (!id) {
            const { name, title } = cleanWriterName(raw);
            if (!name) continue;
            const slug = await uniqueSlug(name, async (s) => !!(await tx.writer.findUnique({ where: { slug: s }, select: { id: true } })));
            const w = await tx.writer.create({ data: { name, slug, bio: title } });
            writers.push({ id: w.id, name: w.name });
            id = w.id;
          }
          if (!writerIds.includes(id)) writerIds.push(id);
        }

        // image: an uploaded Media row, or an extracted image turned into one
        let imageId: string | null = null;
        if (data.mediaId) imageId = data.mediaId;
        else if (data.imageId && imagesById.has(data.imageId)) {
          imageId = mediaForImage.get(data.imageId) ?? null;
          if (!imageId) {
            const im = imagesById.get(data.imageId)!;
            const media = await tx.media.create({
              data: {
                url: im.url,
                mime: /\.png($|\?)/i.test(im.url) ? "image/png" : "image/jpeg",
                width: im.width,
                height: im.height,
                alt: (data.imageDescription || data.imageCaption || "").slice(0, 300),
              },
            });
            imageId = media.id;
            mediaForImage.set(data.imageId, media.id);
          }
        }

        const editionId = data.editionId === undefined ? job.editionId : data.editionId;
        const slug = await uniqueSlug(data.title, async (s) => !!(await tx.article.findUnique({ where: { slug: s }, select: { id: true } })));
        const article = await tx.article.create({
          data: {
            slug,
            title: data.title.trim(),
            subtitle: data.subtitle?.trim() ?? "",
            editionId: editionId && validEditionIds.has(editionId) ? editionId : null,
            imageId,
            imageCaption: data.imageCaption ?? "",
            imageAttribution: data.imageAttribution ?? "",
            body: textToDoc(data.body ?? "") as Prisma.InputJsonValue,
            citations: data.citations?.trim() ? (textToDoc(data.citations) as Prisma.InputJsonValue) : undefined,
            customValues: (data.customValues ?? {}) as Prisma.InputJsonValue,
            status: "DRAFT",
            writers: { create: writerIds.map((writerId, position) => ({ writerId, position })) },
            categories: {
              create: (data.categoryIds ?? []).filter((id) => validCategoryIds.has(id)).map((categoryId, position) => ({ categoryId, position })),
            },
          },
        });
        await tx.importItem.update({ where: { id: item.id }, data: { articleId: article.id } });
        return article.id;
      });
      results.push({ itemId: item.id, articleId, title: data.title, created: true });
    } catch (e) {
      errors.push(`“${data.title}”: ${(e as Error).message}`);
    }
  }

  const remaining = await db.importItem.findMany({ where: { jobId, articleId: null }, select: { data: true } });
  const allDone = remaining.every((r) => (r.data as unknown as ParsedArticle).skip);
  if (allDone && !errors.length) await db.importJob.update({ where: { id: jobId }, data: { status: "DONE" } });
  return { results, errors };
}
