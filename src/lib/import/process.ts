import "server-only";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { storeFile } from "@/lib/storage";
import type { Prisma } from "@/generated/prisma/client";
import { extractPdf } from "./pdf";
import { combineAsSingle, layoutToParagraphs, parseLayout, type HeuristicResult } from "./heuristic";
import { extractDocx, parseSingleArticleText } from "./docx";
import { geminiConfigured, parsePdfWithGemini, parseTextWithGemini, type ParseContext } from "./gemini";
import { assignImages, splitGluedSubtitles } from "./images";
import { matchCategories, matchEdition } from "./match";
import { DOCX_MIME, PDF_MIME, readStoredFile } from "./files";
import { emptyParsedArticle, type ExtractedImage, type PagePreview, type ParsedArticle } from "./types";

type Parsed = ParsedArticle & { hasImage?: boolean };
type JobWithFiles = Prisma.ImportJobGetPayload<{ include: { files: true } }>;
type FileRow = JobWithFiles["files"][number];

const asJson = (v: unknown) => v as Prisma.InputJsonValue;

/**
 * Process pending files of a job until done or the time budget runs out.
 * Files are claimed one at a time with a conditional update, so two
 * overlapping requests never process the same file. Returns how many files
 * are still waiting, so the caller (the review page) can call again.
 */
export async function processJob(jobId: string, budgetMs = 120_000) {
  const started = Date.now();
  const job = await db.importJob.findUnique({ where: { id: jobId }, include: { files: true } });
  if (!job) throw new Error("Import not found");
  if (job.status === "PENDING") await db.importJob.update({ where: { id: jobId }, data: { status: "PROCESSING", error: "" } });

  const ctx = await loadContext();
  for (const file of job.files) {
    if (Date.now() - started > budgetMs) break;
    if (file.status !== "PENDING") continue;
    const claim = await db.importFile.updateMany({ where: { id: file.id, status: "PENDING" }, data: { status: "PROCESSING" } });
    if (claim.count !== 1) continue;
    try {
      const fresh = await db.importJob.findUniqueOrThrow({ where: { id: jobId }, include: { files: true } });
      await processFile(fresh, file, ctx);
      await db.importFile.update({ where: { id: file.id }, data: { status: "READY", error: "" } });
    } catch (e) {
      console.error("[import] file failed", file.filename, e);
      await db.importFile.update({ where: { id: file.id }, data: { status: "FAILED", error: (e as Error).message.slice(0, 500) } });
    }
  }

  const files = await db.importFile.findMany({ where: { jobId }, select: { status: true, filename: true, error: true } });
  const remaining = files.filter((f) => f.status === "PENDING" || f.status === "PROCESSING").length;
  if (remaining === 0) {
    const failed = files.filter((f) => f.status === "FAILED");
    const error = failed.map((f) => `${f.filename}: ${f.error}`).join("\n");
    await db.importJob.update({
      where: { id: jobId },
      data: { status: failed.length === files.length ? "FAILED" : "READY", error },
    });
  }
  const after = await db.importJob.findUniqueOrThrow({ where: { id: jobId }, select: { status: true, error: true } });
  return { ...after, remaining };
}

async function loadContext() {
  const [categories, writers, editions] = await Promise.all([
    db.category.findMany({ select: { id: true, name: true, slug: true } }),
    db.writer.findMany({ select: { id: true, name: true } }),
    db.edition.findMany({ select: { id: true, season: true, year: true, label: true } }),
  ]);
  return { categories, writers, editions, gemini: { categories: categories.map((c) => c.name), writers: writers.map((w) => w.name) } as ParseContext };
}
type Ctx = Awaited<ReturnType<typeof loadContext>>;

async function processFile(job: JobWithFiles, file: FileRow, ctx: Ctx) {
  const data = await readStoredFile(file.url);
  const single = job.kind === "SINGLE";
  let parsed: Parsed[] = [];
  let editionText = "";
  let source = "heuristic";
  const images: ExtractedImage[] = [];
  const pages: PagePreview[] = [];
  let pageCount: number | null = null;

  if (file.mime === PDF_MIME) {
    const ex = await extractPdf(data);
    pageCount = ex.pageCount;
    // Sequential on purpose: the local dev Postgres/storage dislikes bursts.
    for (const p of ex.previews) {
      const url = await storeFile(p.png, `page-${p.page}.png`, "image/png", "imports");
      pages.push({ page: p.page, url, width: p.width, height: p.height });
    }
    for (const im of ex.images) {
      const url = await storeFile(im.data, `p${im.page}${im.mime === "image/png" ? ".png" : ".jpg"}`, im.mime, "imports");
      images.push({ id: randomUUID().slice(0, 12), page: im.page, url, width: im.width, height: im.height, bbox: im.bbox });
    }
    const heur: HeuristicResult = parseLayout(ex.layouts);
    const hints = heur.articles.map((a) => ({ title: a.title, imageId: a.imageIndex !== null ? images[a.imageIndex]?.id ?? null : null }));

    let geminiError = "";
    if (geminiConfigured()) {
      try {
        const res = await parsePdfWithGemini(data, file.filename, ctx.gemini, single ? "single" : "full", ex.pageCount);
        if (!res.articles.length) throw new Error("Gemini found no articles");
        parsed = splitGluedSubtitles(res.articles, heur.articles);
        editionText = res.editionText || heur.editionText;
        source = "gemini";
      } catch (e) {
        geminiError = (e as Error).message;
        console.error("[import] gemini failed, falling back to heuristic:", geminiError);
      }
    }
    if (source === "heuristic") {
      editionText = heur.editionText;
      if (single) {
        const one = combineAsSingle(heur);
        parsed = one
          ? [{ ...one, imageId: one.imageIndex !== null ? images[one.imageIndex]?.id ?? null : null }]
          : [parseSingleArticleText(layoutToParagraphs(ex.layouts), { fallbackTitle: stripExt(file.filename) })];
      } else {
        parsed = heur.articles.map(({ imageIndex, ...a }) => ({ ...a, imageId: imageIndex !== null ? images[imageIndex]?.id ?? null : null }));
      }
      if (geminiError) for (const p of parsed) p.warnings.unshift(`AI parsing failed (${geminiError}); used the layout fallback.`);
    }
    parsed = assignImages(parsed, images, hints);
  } else if (file.mime === DOCX_MIME) {
    const ex = await extractDocx(data);
    pageCount = 1;
    for (const im of ex.images) {
      const url = await storeFile(im.data, im.mime === "image/png" ? "img.png" : "img.jpg", im.mime, "imports");
      images.push({ id: randomUUID().slice(0, 12), page: 1, url, width: im.width, height: im.height });
    }
    let geminiError = "";
    if (geminiConfigured() && ex.paragraphs.length) {
      try {
        const res = await parseTextWithGemini(ex.paragraphs.join("\n\n"), ctx.gemini);
        if (!res.articles.length) throw new Error("Gemini found no article");
        parsed = res.articles.slice(0, 1);
        editionText = res.editionText;
        source = "gemini";
      } catch (e) {
        geminiError = (e as Error).message;
      }
    }
    if (source === "heuristic") {
      parsed = [parseSingleArticleText(ex.paragraphs, { headingIdx: ex.headingIdx, fallbackTitle: stripExt(file.filename) })];
      if (geminiError) parsed[0].warnings.unshift(`AI parsing failed (${geminiError}); used the simple fallback.`);
    }
    if (images.length === 1) parsed[0].imageId = images[0].id;
    else if (images.length > 1) parsed[0].warnings.push(`${images.length} images were in the document — pick one.`);
  } else {
    throw new Error("Unsupported file type");
  }

  await db.importFile.update({ where: { id: file.id }, data: { pageCount, pages: asJson(pages), images: asJson(images) } });

  // Edition: the job's choice wins, else whatever the cover/document says.
  const editionFromText = editionText ? matchEdition(editionText, ctx.editions).edition?.id ?? null : null;
  if (!single && !job.editionId && editionFromText) {
    await db.importJob.update({ where: { id: job.id }, data: { editionId: editionFromText } });
  }
  const finalize = (p: Parsed, defaults?: Partial<ParsedArticle>): ParsedArticle => {
    const { hasImage, ...rest } = p;
    void hasImage;
    const cats = matchCategories(rest.suggestedCategories, ctx.categories);
    const categoryIds = [...new Set([...(defaults?.categoryIds ?? []), ...cats.ids])];
    const warnings = [...rest.warnings];
    if (editionText && !editionFromText) warnings.push(`Edition “${editionText}” doesn't exist yet — create it or pick another.`);
    return {
      ...emptyParsedArticle(),
      ...rest,
      categoryIds,
      editionId: defaults?.editionId ?? job.editionId ?? editionFromText,
      warnings: [...new Set(warnings)],
    };
  };

  if (single) {
    // The item was created at upload time (holding the default edition/category).
    const existing = await db.importItem.findFirst({ where: { jobId: job.id, fileId: file.id } });
    const prev = (existing?.data ?? {}) as Partial<ParsedArticle>;
    const data = finalize(parsed[0] ?? emptyParsedArticle({ title: stripExt(file.filename) }), {
      categoryIds: prev.categoryIds ?? [],
      editionId: prev.editionId ?? null,
    });
    if (existing) await db.importItem.update({ where: { id: existing.id }, data: { data: asJson(data), source } });
    else await db.importItem.create({ data: { jobId: job.id, fileId: file.id, source, data: asJson(data) } });
  } else {
    // Full edition: replace whatever a previous (failed) attempt left behind.
    await db.importItem.deleteMany({ where: { jobId: job.id, fileId: file.id, articleId: null } });
    let order = 0;
    for (const p of parsed) {
      await db.importItem.create({
        data: { jobId: job.id, fileId: file.id, sortOrder: order++, source, data: asJson(finalize(p)) },
      });
    }
  }
}

function stripExt(name: string) {
  return name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim();
}
