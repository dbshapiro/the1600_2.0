"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidateSite } from "@/lib/revalidate";
import { uniqueSlug } from "@/lib/slug";
import { editionLabel, editionSlug, editionSortKey, parseEdition } from "@/lib/editions";
import type { Prisma } from "@/generated/prisma/client";
import { schoolNow } from "@/lib/articles/dates";
import { attempt, type ActionResult } from "@/lib/articles/result";
import { commitJob } from "@/lib/import/commit";
import { deleteImportJob, importContents } from "@/lib/import/jobs";
import { emptyParsedArticle, type ParsedArticle } from "@/lib/import/types";
import { setImportItemImage } from "@/lib/import/item-image";
import { deleteItemFlags, moveItemFlags } from "@/lib/import/flags";

// Server actions are callable directly over HTTP, so every one checks the
// session and validates its input, even though the UI is admin-only.

const parsedArticle = z.object({
  title: z.string().max(500),
  subtitle: z.string().max(1000),
  writers: z.array(z.string().max(200)).max(20),
  body: z.string().max(500_000),
  citations: z.string().max(200_000),
  imageCaption: z.string().max(5000),
  imageAttribution: z.string().max(500),
  pages: z.array(z.number().int()).max(500),
  imageId: z.string().nullable(),
  imageDescription: z.string().max(5000),
  suggestedCategories: z.array(z.string().max(200)).max(20),
  categoryIds: z.array(z.string()).max(50),
  customValues: z.record(z.string(), z.unknown()),
  warnings: z.array(z.string()).max(50),
  skip: z.boolean(),
  editionId: z.string().nullable().optional(),
  mediaId: z.string().nullable().optional(),
  mediaUrl: z.string().nullable().optional(),
});

const json = (d: ParsedArticle) => d as unknown as Prisma.InputJsonValue;

export type ReviewItem = { id: string; fileId: string | null; sortOrder: number; source: string; articleId: string | null; data: ParsedArticle };

async function listItems(jobId: string): Promise<ReviewItem[]> {
  const items = await db.importItem.findMany({ where: { jobId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  return items.map((i) => ({
    id: i.id,
    fileId: i.fileId,
    sortOrder: i.sortOrder,
    source: i.source,
    articleId: i.articleId,
    data: { ...emptyParsedArticle(), ...(i.data as object) } as ParsedArticle,
  }));
}

export async function saveItem(itemId: string, data: ParsedArticle) {
  await requireAdmin();
  const parsed = parsedArticle.parse(data) as ParsedArticle;
  // The photo is owned by setItemImage / the PDF image tool. Keep whatever is
  // stored so a stale autosave from an open tab can't wipe a newly sent photo.
  const current = await db.importItem.findUniqueOrThrow({ where: { id: itemId }, select: { data: true } });
  const stored = current.data as unknown as Partial<ParsedArticle>;
  const merged: ParsedArticle = { ...parsed, imageId: stored.imageId ?? null, mediaId: stored.mediaId ?? null, mediaUrl: stored.mediaUrl ?? null };
  await db.importItem.update({ where: { id: itemId }, data: { data: json(merged) } });
  return { ok: true };
}

/** Set or clear an imported article's photo (upload button in review). */
export async function setItemImage(itemId: string, media: { id: string; url: string } | null) {
  await requireAdmin();
  const m = z.object({ id: z.string().min(1), url: z.string().min(1) }).nullable().parse(media);
  if (m && !(await db.media.findUnique({ where: { id: m.id }, select: { id: true } }))) throw new Error("Unknown image");
  const data = await setImportItemImage(z.string().parse(itemId), m);
  return { mediaId: data.mediaId ?? null, mediaUrl: data.mediaUrl ?? null };
}

export async function addItem(jobId: string, afterItemId: string | null): Promise<ReviewItem[]> {
  await requireAdmin();
  const job = await db.importJob.findUniqueOrThrow({ where: { id: jobId }, include: { files: { take: 1 } } });
  const items = await listItems(jobId);
  const after = items.find((i) => i.id === afterItemId);
  const created = await db.importItem.create({
    data: {
      jobId,
      fileId: after?.fileId ?? job.files[0]?.id ?? null,
      source: "manual",
      data: json(emptyParsedArticle({ title: "New article", pages: after?.data.pages.slice(0, 1) ?? [], editionId: job.editionId })),
    },
  });
  await writeOrder(insertAfter(items.map((i) => i.id), created.id, afterItemId));
  return listItems(jobId);
}

/** Manual split: a copy right after the original; the manager trims both bodies. */
export async function duplicateItem(itemId: string): Promise<ReviewItem[]> {
  await requireAdmin();
  const item = await db.importItem.findUniqueOrThrow({ where: { id: itemId } });
  const data = item.data as unknown as ParsedArticle;
  const created = await db.importItem.create({
    data: {
      jobId: item.jobId,
      fileId: item.fileId,
      source: "manual",
      data: json({ ...data, title: `${data.title} (part 2)`, imageId: null, mediaId: null, mediaUrl: null, warnings: ["Split from another item — trim the body of both."] }),
    },
  });
  const items = await listItems(item.jobId);
  await writeOrder(insertAfter(items.map((i) => i.id).filter((id) => id !== created.id), created.id, itemId));
  return listItems(item.jobId);
}

/** For articles the parser cut in two: append this item to the one above it. */
export async function mergeIntoPrevious(itemId: string): Promise<ReviewItem[]> {
  await requireAdmin();
  const item = await db.importItem.findUniqueOrThrow({ where: { id: itemId } });
  const items = await listItems(item.jobId);
  const idx = items.findIndex((i) => i.id === itemId);
  if (idx <= 0) return items;
  const prev = items[idx - 1];
  const cur = items[idx];
  if (prev.articleId || cur.articleId) throw new Error("Drafts were already created for one of these items");
  const a = prev.data;
  const b = cur.data;
  const merged: ParsedArticle = {
    ...a,
    subtitle: a.subtitle || b.subtitle,
    writers: [...a.writers, ...b.writers.filter((w) => !a.writers.includes(w))],
    body: [a.body, b.body].filter(Boolean).join("\n\n"),
    citations: [a.citations, b.citations].filter(Boolean).join("\n\n"),
    pages: [...new Set([...a.pages, ...b.pages])].sort((x, y) => x - y),
    imageId: a.imageId ?? b.imageId,
    imageCaption: a.imageCaption || b.imageCaption,
    imageAttribution: a.imageAttribution || b.imageAttribution,
    categoryIds: [...new Set([...a.categoryIds, ...b.categoryIds])],
    skip: false,
    warnings: a.warnings.filter((w) => !w.startsWith("No body") && !w.startsWith("No byline")),
  };
  await db.importItem.update({ where: { id: prev.id }, data: { data: json(merged) } });
  await moveItemFlags(cur.id, prev.id);
  await db.importItem.delete({ where: { id: cur.id } });
  return listItems(item.jobId);
}

export async function deleteItem(itemId: string): Promise<ReviewItem[]> {
  await requireAdmin();
  const item = await db.importItem.findUniqueOrThrow({ where: { id: itemId } });
  if (item.articleId) throw new Error("A draft was already created from this item");
  await deleteItemFlags(itemId);
  await db.importItem.delete({ where: { id: itemId } });
  return listItems(item.jobId);
}

export async function moveItem(itemId: string, dir: -1 | 1): Promise<ReviewItem[]> {
  await requireAdmin();
  const item = await db.importItem.findUniqueOrThrow({ where: { id: itemId } });
  const ids = (await listItems(item.jobId)).map((i) => i.id);
  const i = ids.indexOf(itemId);
  const j = i + dir;
  if (j >= 0 && j < ids.length) [ids[i], ids[j]] = [ids[j], ids[i]];
  await writeOrder(ids);
  return listItems(item.jobId);
}

function insertAfter(ids: string[], id: string, afterId: string | null) {
  const rest = ids.filter((x) => x !== id);
  const at = afterId ? rest.indexOf(afterId) + 1 : rest.length;
  rest.splice(at <= 0 ? rest.length : at, 0, id);
  return rest;
}

async function writeOrder(ids: string[]) {
  // Sequential on purpose (see note about the local dev database).
  for (const [i, id] of ids.entries()) await db.importItem.update({ where: { id }, data: { sortOrder: i } });
}

export async function createCategory(name: string) {
  await requireAdmin();
  const clean = z.string().trim().min(1).max(80).parse(name);
  const existing = await db.category.findFirst({ where: { name: { equals: clean, mode: "insensitive" } } });
  if (existing) return { id: existing.id, name: existing.name };
  const slug = await uniqueSlug(clean, async (s) => !!(await db.category.findUnique({ where: { slug: s } })));
  const c = await db.category.create({ data: { name: clean, slug } });
  revalidateSite();
  return { id: c.id, name: c.name };
}

/** Create the edition named on the cover (e.g. "2025 Spring Edition"). */
export async function createEditionFromText(jobId: string, text: string) {
  await requireAdmin();
  const parsed = parseEdition(text);
  if (!parsed) throw new Error("Couldn't read a season and year from that text");
  const edition =
    (await db.edition.findUnique({ where: { season_year: parsed } })) ??
    (await db.edition.create({
      data: {
        ...parsed,
        slug: editionSlug(parsed.season, parsed.year),
        label: editionLabel(parsed.season, parsed.year),
        sortOrder: editionSortKey(parsed.season, parsed.year),
      },
    }));
  await setJobEdition(jobId, edition.id);
  return { id: edition.id, label: edition.label };
}

/** Set the job's edition and apply it to every not-yet-created item. */
export async function setJobEdition(jobId: string, editionId: string | null) {
  await requireAdmin();
  if (editionId && !(await db.edition.findUnique({ where: { id: editionId } }))) throw new Error("Unknown edition");
  await db.importJob.update({ where: { id: jobId }, data: { editionId } });
  for (const item of await listItems(jobId)) {
    if (item.articleId) continue;
    const warnings = item.data.warnings.filter((w) => !/^Edition “/.test(w));
    await db.importItem.update({ where: { id: item.id }, data: { data: json({ ...item.data, editionId, warnings }) } });
  }
  return listItems(jobId);
}

export async function createDrafts(jobId: string) {
  await requireAdmin();
  const res = await commitJob(jobId);
  revalidatePath(`/admin/import/${jobId}`);
  return res;
}

export async function publishAll(jobId: string) {
  await requireAdmin();
  const items = await db.importItem.findMany({ where: { jobId, articleId: { not: null } }, select: { articleId: true } });
  const drafts = { id: { in: items.map((i) => i.articleId!) }, status: "DRAFT" as const };
  const [, res] = await db.$transaction([
    // Keep any date already chosen on a draft; only blank ones become today.
    db.article.updateMany({ where: { ...drafts, publishedAt: null }, data: { publishedAt: schoolNow() } }),
    db.article.updateMany({ where: drafts, data: { status: "PUBLISHED" } }),
  ]);
  revalidateSite();
  return { published: res.count };
}

export async function retryJob(jobId: string) {
  await requireAdmin();
  await db.importFile.updateMany({ where: { jobId, status: { in: ["FAILED", "PROCESSING"] } }, data: { status: "PENDING", error: "" } });
  await db.importJob.update({ where: { id: jobId }, data: { status: "PENDING", error: "" } });
  revalidatePath(`/admin/import/${jobId}`);
}

/**
 * Run the AI organizing again (e.g. after the AI timed out and the no-AI rules
 * were used). Articles already turned into drafts are kept; everything else
 * from those files, including their unresolved flags, is replaced.
 */
export async function rerunJob(jobId: string) {
  await requireAdmin();
  const job = await db.importJob.findUniqueOrThrow({ where: { id: jobId }, include: { files: true, items: { select: { fileId: true, articleId: true } } } });
  const committedFiles = new Set(job.items.filter((i) => i.articleId && job.kind === "SINGLE").map((i) => i.fileId));
  const fileIds = job.files.filter((f) => !committedFiles.has(f.id)).map((f) => f.id);
  if (!fileIds.length) throw new Error("Every article from this import already has a draft — nothing to re-run.");
  await db.importFile.updateMany({ where: { id: { in: fileIds } }, data: { status: "PENDING", error: "" } });
  await db.importJob.update({ where: { id: jobId }, data: { status: "PENDING", error: "" } });
  revalidatePath(`/admin/import/${jobId}`);
}

/** Fresh counts for the delete dialog. Null when the import is already gone. */
export async function getImportContents(jobId: string) {
  await requireAdmin();
  return importContents(z.string().min(1).parse(jobId));
}

/**
 * Delete an import. `articles` is how many of its articles the person ticked
 * to delete too (left out = keep them); which ones is worked out on the server.
 */
export async function deleteJob(input: { jobId: string; articles?: number; leavePage: boolean }): Promise<ActionResult> {
  await requireAdmin();
  const { jobId, articles, leavePage } = z
    .object({ jobId: z.string().min(1), articles: z.number().int().positive().optional(), leavePage: z.boolean() })
    .parse(input);
  const result: ActionResult = await attempt<undefined>(async () => {
    await deleteImportJob(jobId, { articles });
    return { ok: true };
  });
  if (!result.ok) return result;
  if (articles) revalidateSite();
  revalidatePath("/admin/import");
  // The review page of a deleted import no longer exists, so leave it.
  if (leavePage) redirect("/admin/import");
  return result;
}
