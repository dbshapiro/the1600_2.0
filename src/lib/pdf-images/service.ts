import "server-only";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { saveImage, storeFile } from "@/lib/storage";
import { deleteStoredFile, readStoredFile, PDF_MIME } from "@/lib/import/files";
import { setImportItemImage } from "@/lib/import/item-image";
import { deleteImportJob } from "@/lib/import/jobs";
import type { ParsedArticle } from "@/lib/import/types";
import type { Prisma } from "@/generated/prisma/client";
import { extractEmbeddedImages, getPdfInfo, renderPagePreview, renderRegion, type PdfInfo } from "./extract";
import { appendImages, bodyHasImage, mergeEmbeddedPage, removeImagesBySrc, type FoundImage } from "./merge";
import { isToolEntry, PREVIEW_SCALE, TOOL_ONLY_JOB_MARKER, type BBox, type PdfImageEntry, type SentRecord } from "./types";

/**
 * Database + storage side of the PDF image tool. Everything about an
 * extraction lives in ImportFile.images (this tool owns that JSON array);
 * files go to storage under "pdf-images/<jobId>".
 */

// ---------- small caches ----------
// A full edition is ~15 MB; the region tool asks for several pages and
// captures in a row, so keep the last couple of PDFs (and rendered previews)
// in memory instead of re-reading/re-downloading them every request.
const pdfCache = new Map<string, Uint8Array>();
const previewCache = new Map<string, { data: Uint8Array; width: number; height: number }>();
const infoCache = new Map<string, PdfInfo>();

function remember<K, V>(map: Map<K, V>, key: K, value: V, max: number) {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value as K);
  return value;
}

export async function getPdfFile(fileId: string) {
  const file = await db.importFile.findUnique({ where: { id: fileId } });
  if (!file) throw new Error("File not found");
  if (file.mime !== PDF_MIME) throw new Error("Only PDF files have images to extract");
  return file;
}

async function readPdf(url: string) {
  const hit = pdfCache.get(url);
  if (hit) return remember(pdfCache, url, hit, 2);
  return remember(pdfCache, url, await readStoredFile(url), 2);
}

const folderFor = (jobId: string) => `pdf-images/${jobId}`;

/**
 * Read-modify-write ImportFile.images under a row lock (SELECT … FOR UPDATE),
 * so two requests finishing at once can't overwrite each other's entries.
 * Keep slow work (rendering, uploads) outside `fn`.
 */
async function updateImages<T>(fileId: string, fn: (images: unknown[]) => { images: unknown[]; result: T }): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ImportFile" WHERE id = ${fileId} FOR UPDATE`;
    const file = await tx.importFile.findUniqueOrThrow({ where: { id: fileId }, select: { images: true } });
    const current = Array.isArray(file.images) ? (file.images as unknown[]) : [];
    const { images, result } = fn(current);
    await tx.importFile.update({ where: { id: fileId }, data: { images: images as Prisma.InputJsonValue } });
    return result;
  });
}

export function toolEntries(images: unknown): PdfImageEntry[] {
  return Array.isArray(images) ? images.filter(isToolEntry) : [];
}

// ---------- reading the PDF ----------

// A file's stored PDF URL never changes, so the preview/info routes (which
// the page fires alongside its own render) can skip the database after the
// first lookup. The local `prisma dev` server copes badly with overlapping
// queries, so fewer of them matters.
const urlCache = new Map<string, string>();
async function pdfUrl(fileId: string) {
  const hit = urlCache.get(fileId);
  if (hit) return hit;
  return remember(urlCache, fileId, (await getPdfFile(fileId)).url, 100);
}

export async function pdfInfo(fileId: string): Promise<PdfInfo> {
  const cached = infoCache.get(fileId);
  if (cached) return cached;
  return remember(infoCache, fileId, await getPdfInfo(await readPdf(await pdfUrl(fileId))), 20);
}

export async function pagePreview(fileId: string, page: number) {
  const key = `${fileId}:${page}`;
  const hit = previewCache.get(key);
  if (hit) return hit;
  return remember(previewCache, key, await renderPagePreview(await readPdf(await pdfUrl(fileId)), page, PREVIEW_SCALE), 16);
}

// ---------- extraction ----------

/**
 * Extract the embedded images on one page and fold them into
 * ImportFile.images. Idempotent (entries are keyed by pixel hash; an image
 * that's already stored isn't uploaded again). The client calls this page by
 * page so it can show progress and each request stays short.
 */
export async function extractPage(fileId: string, page: number) {
  const file = await getPdfFile(fileId);
  const data = await readPdf(file.url);
  const { pageCount, images } = await extractEmbeddedImages(data, { pages: [page] });
  if (page < 1 || page > pageCount) throw new Error(`Page ${page} doesn't exist`);

  const known = new Map(toolEntries(file.images).filter((e) => e.kind === "embedded").map((e) => [e.sourceHash, e.url]));
  const found: FoundImage[] = [];
  const uploaded: string[] = [];
  for (const im of images) {
    let url = known.get(im.hash);
    if (!url) {
      const ext = im.mime === "image/png" ? "png" : "jpg";
      url = await storeFile(im.data, `page${page}-${im.width}x${im.height}.${ext}`, im.mime, folderFor(file.jobId));
      uploaded.push(url);
    }
    found.push({
      hash: im.hash,
      url,
      width: im.width,
      height: im.height,
      mime: im.mime,
      bytes: im.data.byteLength,
      small: im.small,
      cropped: im.cropped,
      placements: im.placements,
    });
  }

  const { removedUrls, kept } = await updateImages(fileId, (current) => {
    const res = mergeEmbeddedPage(current, page, found);
    const kept = new Set(toolEntries(res.images).map((e) => e.url));
    return { images: res.images, result: { removedUrls: res.removedUrls, kept } };
  });
  // Files that aren't referenced any more: images gone from the page, or
  // uploads that lost a race with a concurrent run of the same page.
  for (const u of [...removedUrls, ...uploaded.filter((u) => !kept.has(u))]) await deleteStoredFile(u);
  if (file.pageCount == null) await db.importFile.update({ where: { id: fileId }, data: { pageCount } });
  return { pageCount, page, found: images.length };
}

/** Render a page region at `dpi` and add it to the list as a "region" image. */
export async function captureRegion(fileId: string, page: number, bbox: BBox, dpi: number, sourceImageId?: string) {
  const file = await getPdfFile(fileId);
  const r = await renderRegion(await readPdf(file.url), page, bbox, dpi);
  const url = await storeFile(r.data, `page${page}-region-${r.width}x${r.height}.jpg`, "image/jpeg", folderFor(file.jobId));
  const entry: PdfImageEntry = {
    id: `reg_${randomUUID().slice(0, 12)}`,
    kind: "region",
    page,
    url,
    width: r.width,
    height: r.height,
    bbox: r.bbox,
    sourceHash: r.hash,
    mime: "image/jpeg",
    bytes: r.data.byteLength,
    dpi,
    ...(sourceImageId ? { sourceImageId } : {}),
    createdAt: new Date().toISOString(),
  };
  await updateImages(fileId, (current) => ({ images: [...current, entry], result: null }));
  return entry;
}

/** Delete a region capture (embedded images come from the PDF and can't be deleted). */
export async function deleteRegion(fileId: string, imageId: string) {
  const removed = await updateImages(fileId, (current) => {
    const hit = toolEntries(current).find((e) => e.id === imageId && e.kind === "region");
    if (!hit) throw new Error("Only captured regions can be deleted");
    return { images: current.filter((e) => e !== hit), result: hit };
  });
  await deleteStoredFile(removed.url);
}

// ---------- sending to articles ----------

export type SendTarget = { type: "item" | "article"; id: string };

async function findEntry(fileId: string, imageId: string) {
  const file = await getPdfFile(fileId);
  const entry = toolEntries(file.images).find((e) => e.id === imageId);
  if (!entry) throw new Error("Image not found — reload the page");
  return { file, entry };
}

/**
 * The Media row for an extracted image. Made once (a copy of the file under
 * media/) and remembered on the entry, so sending the same image to several
 * places doesn't create duplicate Media rows.
 */
async function ensureMedia(fileId: string, imageId: string, alt: string) {
  const { file, entry } = await findEntry(fileId, imageId);
  if (entry.mediaId) {
    const m = await db.media.findUnique({ where: { id: entry.mediaId } });
    if (m) return m;
  }
  const bytes = await readStoredFile(entry.url);
  const media = await saveImage(bytes, `${file.filename.replace(/\.pdf$/i, "")}-p${entry.page}.${entry.mime === "image/png" ? "png" : "jpg"}`, alt);
  await updateImages(fileId, (current) => ({
    images: current.map((e) => (isToolEntry(e) && e.id === imageId ? { ...e, mediaId: media.id, mediaUrl: media.url } : e)),
    result: null,
  }));
  return media;
}

async function addRecords(fileId: string, recs: { imageId: string; rec: SentRecord }[]) {
  await updateImages(fileId, (current) => ({
    images: current.map((e) => {
      if (!isToolEntry(e)) return e;
      const mine = recs.filter((r) => r.imageId === e.id).map((r) => r.rec);
      if (!mine.length) return e;
      // a new main photo of the same target replaces the old record
      const keep = (e.sentTo ?? []).filter(
        (old) => !mine.some((n) => n.mode === "main" && old.mode === "main" && old.target === n.target && (old.itemId ?? old.articleId) === (n.itemId ?? n.articleId)),
      );
      return { ...e, sentTo: [...keep, ...mine] };
    }),
    result: null,
  }));
}

/** Resolve a target to the Article it affects (if any) and a display title. */
async function resolveTarget(t: SendTarget) {
  if (t.type === "item") {
    const item = await db.importItem.findUnique({ where: { id: t.id } });
    if (!item) throw new Error("Import item not found");
    const title = (item.data as unknown as ParsedArticle).title || "Untitled";
    return { item, articleId: item.articleId, title };
  }
  const article = await db.article.findUnique({ where: { id: t.id }, select: { id: true, title: true } });
  if (!article) throw new Error("Article not found");
  return { item: null, articleId: article.id, title: article.title || "Untitled" };
}

/** Make `imageId` the main photo of an import item (before or after drafts) or an article. */
export async function sendMainPhoto(fileId: string, imageId: string, target: SendTarget) {
  const t = await resolveTarget(target);
  const media = await ensureMedia(fileId, imageId, "");
  if (t.item) await setImportItemImage(t.item.id, { id: media.id, url: media.url });
  else await db.article.update({ where: { id: t.articleId! }, data: { imageId: media.id } });
  await addRecords(fileId, [
    {
      imageId,
      rec: {
        target: target.type,
        mode: "main",
        ...(t.item ? { itemId: t.item.id } : {}),
        ...(t.articleId ? { articleId: t.articleId } : {}),
        title: t.title,
        mediaId: media.id,
        mediaUrl: media.url,
        at: new Date().toISOString(),
      },
    },
  ]);
  return { articleChanged: !!t.articleId, title: t.title };
}

/** Append the images to the end of a real article's body (keeps existing content). */
export async function insertIntoBody(fileId: string, imageIds: string[], target: SendTarget) {
  const t = await resolveTarget(target);
  if (!t.articleId) throw new Error("Create drafts first — only real articles have a body to insert into");
  const medias = [];
  for (const id of imageIds) medias.push({ imageId: id, media: await ensureMedia(fileId, id, "") });
  const article = await db.article.findUniqueOrThrow({ where: { id: t.articleId }, select: { body: true } });
  const body = appendImages(article.body, medias.map((m) => m.media.url));
  await db.article.update({ where: { id: t.articleId }, data: { body: body as Prisma.InputJsonValue } });
  const at = new Date().toISOString();
  await addRecords(
    fileId,
    medias.map(({ imageId, media }) => ({
      imageId,
      rec: { target: "article", mode: "inline", articleId: t.articleId!, ...(t.item ? { itemId: t.item.id } : {}), title: t.title, mediaId: media.id, mediaUrl: media.url, at },
    })),
  );
  return { title: t.title };
}

/**
 * Undo one "sent to" record. Only clears things that still point at this
 * image: if the item/article has since been given a different photo, that
 * photo is left alone and just the record is dropped.
 */
export async function removeSend(fileId: string, imageId: string, rec: Pick<SentRecord, "mode" | "target" | "itemId" | "articleId">) {
  const { entry } = await findEntry(fileId, imageId);
  const match = (r: SentRecord) => r.mode === rec.mode && r.target === rec.target && (r.itemId ?? null) === (rec.itemId ?? null) && (r.articleId ?? null) === (rec.articleId ?? null);
  const hit = (entry.sentTo ?? []).find(match);
  if (!hit) throw new Error("Already removed — reload the page");
  let articleChanged = false;

  if (hit.mode === "main" && hit.target === "item" && hit.itemId) {
    const item = await db.importItem.findUnique({ where: { id: hit.itemId } });
    if (item && (item.data as unknown as ParsedArticle).mediaId === hit.mediaId) {
      await setImportItemImage(item.id, null);
      articleChanged = !!item.articleId;
    }
  } else if (hit.mode === "main" && hit.articleId) {
    const res = await db.article.updateMany({ where: { id: hit.articleId, imageId: hit.mediaId }, data: { imageId: null } });
    articleChanged = res.count > 0;
  } else if (hit.mode === "inline" && hit.articleId) {
    const article = await db.article.findUnique({ where: { id: hit.articleId }, select: { body: true } });
    if (article) {
      const { doc, removed } = removeImagesBySrc(article.body, hit.mediaUrl);
      if (removed && doc) {
        await db.article.update({ where: { id: hit.articleId }, data: { body: doc as Prisma.InputJsonValue } });
        articleChanged = true;
      }
    }
  }

  await updateImages(fileId, (current) => ({
    images: current.map((e) => (isToolEntry(e) && e.id === imageId ? { ...e, sentTo: (e.sentTo ?? []).filter((r) => !match(r)) } : e)),
    result: null,
  }));
  return { articleChanged };
}

/**
 * Is each "sent to" record still true (the item/article still uses that
 * photo)? Lets the grid grey out records that were replaced elsewhere.
 * Keys are `${imageId}|${index}`.
 */
export async function sentStatus(entries: PdfImageEntry[]): Promise<Record<string, boolean>> {
  const itemIds = new Set<string>();
  const articleIds = new Set<string>();
  for (const e of entries)
    for (const r of e.sentTo ?? []) {
      if (r.mode === "main" && r.target === "item" && r.itemId) itemIds.add(r.itemId);
      else if (r.articleId) articleIds.add(r.articleId);
    }
  const items = itemIds.size ? await db.importItem.findMany({ where: { id: { in: [...itemIds] } }, select: { id: true, data: true } }) : [];
  const articles = articleIds.size
    ? await db.article.findMany({ where: { id: { in: [...articleIds] } }, select: { id: true, imageId: true, body: true } })
    : [];
  const itemMedia = new Map(items.map((i) => [i.id, (i.data as unknown as ParsedArticle).mediaId ?? null]));
  const byArticle = new Map(articles.map((a) => [a.id, a]));
  const out: Record<string, boolean> = {};
  for (const e of entries)
    (e.sentTo ?? []).forEach((r, i) => {
      let ok = false;
      if (r.mode === "main" && r.target === "item" && r.itemId) ok = itemMedia.get(r.itemId) === r.mediaId;
      else if (r.mode === "main" && r.articleId) ok = byArticle.get(r.articleId)?.imageId === r.mediaId;
      else if (r.articleId) ok = bodyHasImage(byArticle.get(r.articleId)?.body, r.mediaUrl);
      out[`${e.id}|${i}`] = ok;
    });
  return out;
}

export async function searchArticles(q: string) {
  const rows = await db.article.findMany({
    where: q.trim() ? { title: { contains: q.trim(), mode: "insensitive" } } : {},
    orderBy: { updatedAt: "desc" },
    take: 25,
    select: { id: true, title: true, status: true, image: { select: { url: true } } },
  });
  return rows.map((a) => ({ id: a.id, title: a.title || "Untitled", status: a.status, imageUrl: a.image?.url ?? null }));
}

// ---------- standalone uploads (/admin/media/pdf-images) ----------

/**
 * Standalone uploads are stored as a "tool-only" ImportJob so no schema
 * change is needed: kind SINGLE, status DONE, error = TOOL_ONLY_JOB_MARKER,
 * one ImportFile (the PDF) and no ImportItems.
 */
export async function createToolUpload(file: { url: string; filename: string }) {
  const job = await db.importJob.create({ data: { kind: "SINGLE", status: "DONE", error: TOOL_ONLY_JOB_MARKER } });
  const f = await db.importFile.create({
    data: { jobId: job.id, filename: file.filename.slice(0, 200), mime: PDF_MIME, url: file.url, status: "DONE" },
  });
  return { jobId: job.id, fileId: f.id };
}

export async function listToolUploads() {
  return db.importJob.findMany({
    where: { error: TOOL_ONLY_JOB_MARKER },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { files: { select: { id: true, filename: true, images: true, pageCount: true } } },
  });
}

export async function deleteToolUpload(jobId: string) {
  const job = await db.importJob.findUnique({ where: { id: jobId } });
  if (!job || job.error !== TOOL_ONLY_JOB_MARKER) throw new Error("Not a standalone PDF upload");
  // deleteImportJob removes the job, its files and extracted images; Media
  // rows already sent to articles are separate copies and stay.
  await deleteImportJob(jobId);
}
