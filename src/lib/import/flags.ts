import "server-only";
import { db } from "@/lib/db";
import type { FlagDraft } from "./organize";

/**
 * Review flags ("text may be missing here"). They live in the ContentFlag
 * table, so they survive closed tabs, reloads and restarts, and stay until a
 * manager marks them resolved. Admin-only: the public site never reads them.
 *
 * Lifecycle: created on an ImportItem → linked to the Article when a draft is
 * created from that item → visible in the article editor until resolved.
 */

export type FlagView = {
  id: string;
  kind: "MISSING_TEXT" | "UNPLACED_TEXT" | "OTHER";
  field: string;
  message: string;
  anchorText: string;
  importItemId: string | null;
  articleId: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  createdAt: string;
};

type Row = Awaited<ReturnType<typeof db.contentFlag.findFirstOrThrow>>;
export function toView(f: Row): FlagView {
  return {
    id: f.id,
    kind: f.kind,
    field: f.field,
    message: f.message,
    anchorText: f.anchorText,
    importItemId: f.importItemId,
    articleId: f.articleId,
    resolvedAt: f.resolvedAt?.toISOString() ?? null,
    resolvedBy: f.resolvedBy,
    createdAt: f.createdAt.toISOString(),
  };
}

/**
 * Re-processing a file replaces its not-yet-created items, so their flags go
 * too. Flags already attached to a created draft are never touched here.
 */
export async function replaceFlagsForFile(
  jobId: string,
  fileId: string,
  items: { itemId: string; flags: FlagDraft[] }[],
  jobLevel: FlagDraft[],
) {
  const stale = await db.importItem.findMany({ where: { jobId, fileId, articleId: null }, select: { id: true } });
  await db.contentFlag.deleteMany({ where: { importItemId: { in: stale.map((s) => s.id) }, articleId: null } });
  const job = await db.importJob.findUnique({ where: { id: jobId }, select: { kind: true } });
  if (!job) return; // deleted meanwhile: don't leave flags behind that belong to nothing
  // A full edition has exactly one file, so its job-level flags belong to it.
  if (job.kind === "FULL_EDITION") await db.contentFlag.deleteMany({ where: { importJobId: jobId, importItemId: null, articleId: null } });

  const rows = [
    ...items.flatMap(({ itemId, flags }) => flags.map((f) => ({ ...clip(f), importItemId: itemId, importJobId: jobId }))),
    ...jobLevel.map((f) => ({ ...clip(f), importJobId: jobId })),
  ];
  if (rows.length) await db.contentFlag.createMany({ data: rows });
}

const clip = (f: FlagDraft) => ({
  kind: f.kind,
  field: f.field.slice(0, 40),
  message: f.message.slice(0, 1000),
  anchorText: f.anchorText.slice(0, 1000),
});

export async function listJobFlags(jobId: string): Promise<FlagView[]> {
  const rows = await db.contentFlag.findMany({ where: { importJobId: jobId }, orderBy: { createdAt: "asc" } });
  return rows.map(toView);
}

export async function listArticleFlags(articleId: string): Promise<FlagView[]> {
  const rows = await db.contentFlag.findMany({ where: { articleId }, orderBy: { createdAt: "asc" } });
  return rows.map(toView);
}

export async function setFlagResolved(id: string, resolved: boolean, by: string) {
  const f = await db.contentFlag.update({
    where: { id },
    data: resolved ? { resolvedAt: new Date(), resolvedBy: by } : { resolvedAt: null, resolvedBy: null },
  });
  return toView(f);
}

/** When "Create drafts" turns an item into an Article, its flags follow. */
export async function linkItemFlagsToArticle(itemId: string, articleId: string) {
  await db.contentFlag.updateMany({ where: { importItemId: itemId }, data: { articleId } });
}

/** Merge in review: the merged-away item's flags move to the surviving one. */
export async function moveItemFlags(fromItemId: string, toItemId: string) {
  await db.contentFlag.updateMany({ where: { importItemId: fromItemId }, data: { importItemId: toItemId } });
}

/** Deleting an item in review (before a draft exists) deletes its flags. */
export async function deleteItemFlags(itemId: string) {
  await db.contentFlag.deleteMany({ where: { importItemId: itemId, articleId: null } });
}

/** Unresolved-flag counts for a set of articles (for list badges). */
export async function unresolvedCounts(articleIds: string[]): Promise<Map<string, number>> {
  if (!articleIds.length) return new Map();
  const rows = await db.contentFlag.groupBy({
    by: ["articleId"],
    where: { articleId: { in: articleIds }, resolvedAt: null },
    _count: { _all: true },
  });
  return new Map(rows.filter((r) => r.articleId).map((r) => [r.articleId!, r._count._all]));
}
