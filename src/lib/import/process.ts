import "server-only";
import { db } from "@/lib/db";
import { storeFile } from "@/lib/storage";
import type { Prisma } from "@/generated/prisma/client";
import { extractPdf } from "./pdf";
import { MIN_TEXT_CHARS, ocrImageOnlyPages } from "./ocr";
import { bodyFontSize, combineAsSingle, layoutToParagraphs, parseLayout, type HeuristicResult } from "./heuristic";
import { extractDocx, parseSingleArticleText } from "./docx";
import { getActiveAi } from "@/lib/ai";
import { organizeWithAi, type ParseContext } from "@/lib/ai/organize";
import { PROVIDERS } from "@/lib/ai/providers";
import { buildFromPlan, localChecks, unitsFromLayouts, unitsFromParagraphs, type FlagDraft } from "./organize";
import { replaceFlagsForFile } from "./flags";
import { matchCategories, matchEdition } from "./match";
import { DOCX_MIME, PDF_MIME, deleteStoredFile, readStoredFile } from "./files";
import { emptyParsedArticle, type PagePreview, type ParsedArticle } from "./types";

type Parsed = { article: ParsedArticle; flags: FlagDraft[] };
type JobWithFiles = Prisma.ImportJobGetPayload<{ include: { files: true } }>;
type FileRow = JobWithFiles["files"][number];

const asJson = (v: unknown) => v as Prisma.InputJsonValue;

/**
 * Files this server process is working on right now. A file marked
 * PROCESSING in the database but missing here was left behind by a restart.
 * (Assumes one server process, as on a school server or in Docker.)
 */
// Kept on globalThis so dev-mode hot reloads (which re-run this module) don't
// forget files that are still being processed.
const g = globalThis as unknown as { __importInFlight?: Set<string> };
const inFlight = (g.__importInFlight ??= new Set<string>());
/** Don't take over a PROCESSING file whose job was touched less than this long ago. */
const ORPHAN_AFTER_MS = 60_000;
const DELETED = "This import was deleted.";

/**
 * Process pending files of a job until done or the time budget runs out.
 * Files are claimed one at a time with a conditional update, so two
 * overlapping requests never process the same file. Returns how many files
 * are still waiting, so the caller (the review page) can call again.
 */
export async function processJob(jobId: string, budgetMs = 120_000) {
  const started = Date.now();
  let job = await db.importJob.findUnique({ where: { id: jobId }, include: { files: true } });
  if (!job) throw new Error("Import not found");
  if (job.status === "PENDING") await db.importJob.update({ where: { id: jobId }, data: { status: "PROCESSING", error: "" } });

  // Recover files orphaned by a server restart or crash: they're marked
  // PROCESSING, but no running request is working on them, so nothing would
  // ever finish them and the review page would wait forever.
  const orphans = job.files.filter((f) => f.status === "PROCESSING" && !inFlight.has(f.id));
  if (orphans.length && Date.now() - job.updatedAt.getTime() > ORPHAN_AFTER_MS) {
    console.warn(`[import] resuming ${orphans.length} file(s) interrupted by a restart:`, orphans.map((f) => f.filename).join(", "));
    await db.importFile.updateMany({ where: { id: { in: orphans.map((f) => f.id) }, status: "PROCESSING" }, data: { status: "PENDING" } });
    job = await db.importJob.findUniqueOrThrow({ where: { id: jobId }, include: { files: true } });
  }

  const ctx = await loadContext();
  for (const file of job.files) {
    if (Date.now() - started > budgetMs) break;
    if (file.status !== "PENDING") continue;
    const claim = await db.importFile.updateMany({ where: { id: file.id, status: "PENDING" }, data: { status: "PROCESSING" } });
    if (claim.count !== 1) continue;
    inFlight.add(file.id);
    try {
      // Touch the job so its updatedAt says "someone is working on this now".
      await db.importJob.update({ where: { id: jobId }, data: { status: "PROCESSING" } });
      const fresh = await db.importJob.findUniqueOrThrow({ where: { id: jobId }, include: { files: true } });
      await processFile(fresh, file, ctx);
      await db.importFile.update({ where: { id: file.id }, data: { status: "READY", error: "" } });
    } catch (e) {
      const { count } = await db.importFile.updateMany({ where: { id: file.id }, data: { status: "FAILED", error: (e as Error).message.slice(0, 500) } });
      if (!count) throw new Error(DELETED); // someone deleted the import while it was being read
      console.error("[import] file failed", file.filename, e);
    } finally {
      inFlight.delete(file.id);
    }
  }

  const files = await db.importFile.findMany({ where: { jobId }, select: { status: true, filename: true, error: true } });
  if (!files.length) throw new Error(DELETED);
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
  // Read after the queries above, not alongside them (the local DB dislikes parallel connections).
  const ai = await getActiveAi();
  return { categories, writers, editions, ai, prompt: { categories: categories.map((c) => c.name), writers: writers.map((w) => w.name) } as ParseContext };
}
type Ctx = Awaited<ReturnType<typeof loadContext>>;

async function processFile(job: JobWithFiles, file: FileRow, ctx: Ctx) {
  const data = await readStoredFile(file.url);
  const single = job.kind === "SINGLE";
  let parsed: Parsed[] = [];
  let unplaced: FlagDraft[] = [];
  let editionText = "";
  let source = "heuristic";
  let aiError = "";
  const ai = ctx.ai;
  const aiName = ai ? PROVIDERS[ai.id].label : "";
  const pages: PagePreview[] = [];
  let pageCount: number | null = null;
  let ocrWarning = "";

  if (file.mime === PDF_MIME) {
    // Step 1: scrape the text (and page previews) ourselves. Images are left
    // to the manager / the PDF image tool.
    const ex = await extractPdf(data, { images: false });
    pageCount = ex.pageCount;
    // Pages that are pictures (photos/scans combined into a PDF) have no text
    // layer: read them with OCR. Everything below works the same either way.
    const ocr = await ocrImageOnlyPages(data, ex.layouts);
    const layouts = ocr.layouts;
    const textChars = layouts.reduce((n, l) => n + l.lines.reduce((m, x) => m + x.text.length, 0), 0);
    if (textChars < MIN_TEXT_CHARS) {
      throw new Error("No text could be found in this PDF, even with OCR. Is it blank, or are the pages very low resolution?");
    }
    if (ocr.ocrPages.length) {
      const pagesList = ocr.ocrPages.length === ex.pageCount ? "every page" : `page${ocr.ocrPages.length > 1 ? "s" : ""} ${ocr.ocrPages.join(", ")}`;
      ocrWarning = `This PDF has no text layer on ${pagesList}, so the text was read from the images (OCR, ~${ocr.confidence ?? "?"}% confidence). Check spelling and word order against the page preview.`;
    }
    for (const p of ex.previews) {
      const url = await storeFile(p.png, `page-${p.page}.png`, "image/png", "imports");
      pages.push({ page: p.page, url, width: p.width, height: p.height });
    }
    const heur: HeuristicResult = parseLayout(layouts);

    // Step 2: the configured AI (Gemini, Claude, OpenAI or a local model) organizes the numbered lines into articles.
    if (ai) {
      try {
        const units = unitsFromLayouts(layouts);
        const plan = await organizeWithAi(ai, units, ctx.prompt, single ? "single" : "full");
        const built = buildFromPlan(units, plan, { single, bodySize: bodyFontSize(layouts) });
        if (!built.articles.length) throw new Error(`${aiName} found no articles`);
        parsed = built.articles;
        unplaced = built.unplaced;
        editionText = built.editionText || heur.editionText;
        source = ai.id;
      } catch (e) {
        aiError = (e as Error).message;
        console.error(`[import] ${aiName} failed, falling back to layout rules:`, aiError);
      }
    }
    // Fallback: the font-size/position rules, no AI.
    if (source === "heuristic") {
      editionText = heur.editionText;
      const fromHeuristic: ParsedArticle[] = single
        ? [
            (() => {
              const one = combineAsSingle(heur);
              if (one) {
                const { imageIndex, ...rest } = one;
                void imageIndex;
                return rest;
              }
              return parseSingleArticleText(layoutToParagraphs(layouts), { fallbackTitle: stripExt(file.filename) });
            })(),
          ]
        : heur.articles.map(({ imageIndex, ...a }) => {
            void imageIndex;
            return a;
          });
      parsed = fromHeuristic.map((a) => ({ article: { ...a, imageId: null }, flags: localChecks(a.body, a.title) }));
    }
  } else if (file.mime === DOCX_MIME) {
    const ex = await extractDocx(data);
    pageCount = 1;
    if (ai && ex.paragraphs.length) {
      try {
        const units = unitsFromParagraphs(ex.paragraphs, ex.headingIdx);
        const plan = await organizeWithAi(ai, units, ctx.prompt, "single", { withPosition: false });
        const built = buildFromPlan(units, plan, { single: true, bodySize: 11 });
        if (!built.articles.length) throw new Error(`${aiName} found no article`);
        parsed = built.articles;
        unplaced = built.unplaced;
        editionText = built.editionText;
        source = ai.id;
      } catch (e) {
        aiError = (e as Error).message;
        console.error(`[import] ${aiName} failed on docx, using simple rules:`, aiError);
      }
    }
    if (source === "heuristic") {
      const a = parseSingleArticleText(ex.paragraphs, { headingIdx: ex.headingIdx, fallbackTitle: stripExt(file.filename) });
      parsed = [{ article: a, flags: localChecks(a.body, a.title) }];
    }
  } else {
    throw new Error("Unsupported file type");
  }

  if (ocrWarning) for (const p of parsed) p.article.warnings.unshift(ocrWarning);
  if (aiError) {
    for (const p of parsed) p.article.warnings.unshift(`AI organizing via ${aiName} failed (${aiError}); used the no-AI rules instead. You can retry with AI from the toolbar.`);
  }

  // ImportFile.images belongs to the PDF image tool, so only touch pages here.
  const saved = await db.importFile.updateMany({ where: { id: file.id }, data: { pageCount, pages: asJson(pages) } });
  if (!saved.count) {
    // The import was deleted while the AI was working, so nothing points at these previews.
    for (const p of pages) await deleteStoredFile(p.url);
    throw new Error(DELETED);
  }

  // Edition: the job's choice wins, else whatever the cover/document says.
  const editionFromText = editionText ? matchEdition(editionText, ctx.editions).edition?.id ?? null : null;
  if (!single && !job.editionId && editionFromText) {
    await db.importJob.update({ where: { id: job.id }, data: { editionId: editionFromText } });
  }
  const finalize = (a: ParsedArticle, defaults?: Partial<ParsedArticle>): ParsedArticle => {
    const cats = matchCategories(a.suggestedCategories, ctx.categories);
    const categoryIds = [...new Set([...(defaults?.categoryIds ?? []), ...cats.ids])];
    const warnings = [...a.warnings];
    if (editionText && !editionFromText) warnings.push(`Edition “${editionText}” doesn't exist yet — create it or pick another.`);
    return {
      ...emptyParsedArticle(),
      ...a,
      categoryIds,
      editionId: defaults?.editionId ?? job.editionId ?? editionFromText,
      warnings: [...new Set(warnings)],
    };
  };

  const created: { itemId: string; flags: FlagDraft[] }[] = [];
  if (single) {
    // The item was created at upload time (holding the default edition/category).
    const existing = await db.importItem.findFirst({ where: { jobId: job.id, fileId: file.id } });
    const prev = (existing?.data ?? {}) as Partial<ParsedArticle>;
    const first = parsed[0] ?? { article: emptyParsedArticle({ title: stripExt(file.filename) }), flags: [] };
    const data = finalize(first.article, { categoryIds: prev.categoryIds ?? [], editionId: prev.editionId ?? null });
    const item = existing
      ? await db.importItem.update({ where: { id: existing.id }, data: { data: asJson(data), source } })
      : await db.importItem.create({ data: { jobId: job.id, fileId: file.id, source, data: asJson(data) } });
    // In a one-article file, leftover text belongs to that article's review.
    created.push({ itemId: item.id, flags: [...first.flags, ...unplaced] });
    unplaced = [];
  } else {
    // Full edition: replace whatever a previous attempt left behind (items
    // already turned into drafts are kept).
    await replaceFlagsForFile(job.id, file.id, [], []); // clear old flags first
    await db.importItem.deleteMany({ where: { jobId: job.id, fileId: file.id, articleId: null } });
    let order = 0;
    for (const p of parsed) {
      const item = await db.importItem.create({
        data: { jobId: job.id, fileId: file.id, sortOrder: order++, source, data: asJson(finalize(p.article)) },
      });
      created.push({ itemId: item.id, flags: p.flags });
    }
  }
  await replaceFlagsForFile(job.id, file.id, created, unplaced);
}

function stripExt(name: string) {
  return name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim();
}
