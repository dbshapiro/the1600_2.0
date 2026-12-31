import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { countArticles, mergeLinks, mergeSchema, planWriters, type MergeInput, type MergeWriter } from "./plan";
import { runMerge } from "./run";

const GONE = "Someone else has already deleted or merged one of these writers. Nothing was changed; close this and choose again.";

async function loadWriters(tx: Prisma.TransactionClient, ids: string[]): Promise<MergeWriter[]> {
  const rows = await tx.writer.findMany({ where: { id: { in: ids } }, include: { photo: true, _count: { select: { articles: true } } } });
  if (rows.length !== ids.length) throw new Error(GONE);
  return rows.map((w) => ({ id: w.id, name: w.name, slug: w.slug, bio: w.bio, photoId: w.photoId, photoUrl: w.photo?.url ?? null, count: w._count.articles }));
}

/** What the confirmation dialog shows. Changes nothing. */
export async function previewWriterMerge(ids: string[]) {
  const writers = await loadWriters(db, ids);
  const links = await db.articleWriter.findMany({ where: { writerId: { in: ids } }, select: { articleId: true, writerId: true } });
  return { writers, counts: countArticles(links.map((l) => ({ articleId: l.articleId, id: l.writerId })), ids) };
}

/**
 * Merge several writers into one of them (`keepId`). Only bylines change:
 * articles are never created, copied or deleted.
 */
export async function mergeWriters(input: MergeInput) {
  const { ids, keepId } = mergeSchema.parse(input);
  const removed = ids.filter((id) => id !== keepId);
  return runMerge(async (tx) => {
    const writers = await loadWriters(tx, ids);

    // Rewrite the whole byline of each article that credits a removed writer.
    const where = { article: { writers: { some: { writerId: { in: removed } } } } };
    const links = await tx.articleWriter.findMany({ where });
    const next = mergeLinks(links.map((l) => ({ articleId: l.articleId, id: l.writerId, position: l.position })), new Set(ids), keepId);
    await tx.articleWriter.deleteMany({ where });
    await tx.articleWriter.createMany({ data: next.map((l) => ({ articleId: l.articleId, writerId: l.id, position: l.position })) });

    // Fill in a missing bio or photo; what the kept writer has is never replaced.
    const { bio, photo } = planWriters(writers, keepId);
    await tx.writer.update({ where: { id: keepId }, data: { bio: bio.final, photoId: photo.final || null } });

    await tx.writer.deleteMany({ where: { id: { in: removed } } });
    return { name: writers.find((w) => w.id === keepId)!.name, removed: removed.length, articles: new Set(links.map((l) => l.articleId)).size };
  });
}
