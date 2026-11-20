import "server-only";
import { db } from "@/lib/db";
import type { ParsedArticle } from "./types";

/**
 * The one place that sets (or clears) the photo of an imported article.
 * Used by the review screen's upload button AND the PDF image tool, so the
 * two can't overwrite each other: the review screen's autosave deliberately
 * never writes mediaId/mediaUrl (see saveItem in the review actions).
 *
 * If drafts were already created from this item, the draft's main image is
 * updated too, so "send to article" works before and after "Create drafts".
 */
export async function setImportItemImage(itemId: string, media: { id: string; url: string } | null) {
  return db.$transaction(async (tx) => {
    const item = await tx.importItem.findUniqueOrThrow({ where: { id: itemId } });
    const data = item.data as unknown as ParsedArticle;
    const next: ParsedArticle = { ...data, imageId: null, mediaId: media?.id ?? null, mediaUrl: media?.url ?? null };
    await tx.importItem.update({ where: { id: itemId }, data: { data: next as object } });
    if (item.articleId) {
      await tx.article.update({ where: { id: item.articleId }, data: { imageId: media?.id ?? null } });
    }
    return next;
  });
}
