/**
 * OCR for PDFs whose pages are pictures (e.g. photos/scans combined into a
 * PDF): they have no text layer, so there's nothing to scrape. We render each
 * such page at 300 DPI with MuPDF and read it with Tesseract (tesseract.js,
 * WebAssembly — runs inside the app, offline, with the English data bundled
 * by @tesseract.js-data/eng). Text never leaves the server for this step.
 *
 * The result has the same shape as a normal PDF's text (PageLayout lines with
 * positions and sizes), so the rest of the import (Gemini organizing, the
 * no-AI rules, flags) works unchanged.
 *
 * Two problems to fix, because Tesseract's own lines can't be trusted on
 * newspaper pages:
 *  1. it splits one printed line into several when the baseline wobbles, so
 *     rowsFromWords() regroups all words into rows by baseline;
 *  2. it reads straight across neighbouring columns ("…put into place After
 *     talking with… In mid-September…"). Column gaps here can be narrower
 *     than the stretched spaces in justified text, so splitPageIntoColumns()
 *     looks at the page image instead: it cuts only where there's a strip of
 *     blank paper running down through the lines above and below.
 */
import "server-only";
import { createRequire } from "module";
import type { PageLayout, TextLine } from "./pdf";

const DPI = 300;
const SCALE = DPI / 72; // PDF points → pixels
/** A page with fewer characters than this is treated as image-only. */
export const MIN_TEXT_CHARS = 25;

/**
 * One recognized word. `h` is the text height of the line Tesseract found it
 * on (≈ font size); `baseline` is where the letters sit at this word. Rows are
 * grouped by baseline, not box centre: "of" and "Policy" share a baseline but
 * not a centre (no tall letters/descenders). Units: pixels.
 */
export type OcrWord = { text: string; confidence: number; x0: number; y0: number; x1: number; y1: number; h: number; baseline: number };
export type OcrLine = { words: OcrWord[]; rowHeight: number; confidence: number };

/** A run of words from one OCR line that belongs to one column. Units: pixels. */
export type Segment = { text: string; x0: number; y0: number; x1: number; y1: number; height: number; confidence: number };

/**
 * Regroup words into visual rows. Tesseract's own lines can't be trusted:
 * it splits one printed line into several when the baseline wobbles by a
 * point, and it also glues neighbouring columns together. A word joins a row
 * when it's at the same height, about the same text size, and doesn't overlap
 * a word already in the row.
 */
export function rowsFromWords(words: OcrWord[]): OcrLine[] {
  const rows: { words: OcrWord[]; yc: number; h: number }[] = [];
  const yc = (w: OcrWord) => w.baseline;
  for (const w of [...words].filter((w) => w.text.trim()).sort((a, b) => yc(a) - yc(b) || a.x0 - b.x0)) {
    const row = rows.find(
      (r) =>
        Math.abs(r.yc - yc(w)) <= 0.5 * Math.min(r.h, w.h) &&
        Math.abs(r.h - w.h) <= 0.45 * Math.max(r.h, w.h) &&
        !r.words.some((o) => o.x0 < w.x1 && w.x0 < o.x1),
    );
    if (row) {
      row.words.push(w);
      row.yc = row.words.reduce((s, x) => s + yc(x), 0) / row.words.length;
    } else rows.push({ words: [w], yc: yc(w), h: w.h });
  }
  return rows.map((r) => ({
    words: r.words.sort((a, b) => a.x0 - b.x0),
    rowHeight: r.words.map((x) => x.h).sort((a, b) => a - b)[Math.floor(r.words.length / 2)],
    confidence: r.words.reduce((s, x) => s + x.confidence, 0) / r.words.length,
  }));
}

/** "Is there a blank vertical strip at least minWidth wide between x0 and x1, from y0 to y1?" (pixels) */
export type ClearChannel = (x0: number, x1: number, y0: number, y1: number, minWidth: number) => boolean;

/**
 * Split rows into per-column segments by looking at the page image.
 *
 * In justified newspaper columns the gap between columns can be NARROWER than
 * the stretched spaces between words ("with   learning   profiles"), so gap
 * width can't tell them apart. What can: a column gap is blank paper all the
 * way down, while a wide word space has ink right above and below it. So we
 * cut between two words only if there's a blank strip between them running
 * from the line above to ~3 lines below, or from ~3 lines above to the line
 * below (see inkChannels()).
 */
export function splitPageIntoColumns(rows: OcrLine[], clear: ClearChannel): Segment[] {
  const segments: Segment[] = [];
  for (const row of rows) {
    const words = [...row.words].sort((a, b) => a.x0 - b.x0);
    if (!words.length) continue;
    const h = row.rowHeight;
    const rowTop = Math.min(...words.map((w) => w.y0));
    const rowBottom = Math.max(...words.map((w) => w.y1));
    // Look mostly downward OR mostly upward: a headline often has a full-width
    // line above it (a dateline) but a clean column gap below, and a column's
    // last line has the gap above it but maybe a full-width rule below.
    const clearHere = (x0: number, x1: number, minWidth: number) =>
      clear(x0, x1, rowTop - h, rowBottom + h * 3, minWidth) || clear(x0, x1, rowTop - h * 3, rowBottom + h, minWidth);
    let cur: OcrWord[] = [words[0]];
    const flush = () => {
      const chars = cur.reduce((n, w) => n + w.text.length, 0);
      segments.push({
        text: cur.map((w) => w.text).join(" "),
        x0: Math.min(...cur.map((w) => w.x0)),
        y0: Math.min(...cur.map((w) => w.y0)),
        x1: Math.max(...cur.map((w) => w.x1)),
        y1: Math.max(...cur.map((w) => w.y1)),
        height: h,
        confidence: cur.reduce((n, w) => n + w.confidence * w.text.length, 0) / Math.max(1, chars),
      });
    };
    for (let i = 1; i < words.length; i++) {
      const a = words[i - 1];
      const b = words[i];
      // Word boxes are tight; ignore a couple of pixels at each side.
      // A column gap is blank paper at least ~1/3 of the text height wide; thin
      // blank slivers between letters exist everywhere and don't count.
      const minWidth = Math.max(4, h * 0.35);
      if (b.x0 - a.x1 > minWidth && clearHere(a.x1 + 1, b.x0 - 1, minWidth)) {
        flush();
        cur = [b];
      } else cur.push(b);
    }
    flush();
  }
  return segments;
}

/**
 * Build a fast "blank strip?" test for a grayscale page image. For every
 * pixel column we keep a running count of ink pixels from the top, so the ink
 * in any vertical stretch is one subtraction.
 */
export function inkChannels(gray: Uint8Array | Uint8ClampedArray, width: number, height: number, inkBelow = 150): ClearChannel {
  const prefix = new Uint16Array((height + 1) * width); // prefix[y * width + x] = ink pixels in column x above row y
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const next = (y + 1) * width;
    for (let x = 0; x < width; x++) prefix[next + x] = prefix[row + x] + (gray[row + x] < inkBelow ? 1 : 0);
  }
  return (x0, x1, y0, y1, minWidth) => {
    const ya = Math.max(0, Math.floor(y0));
    const yb = Math.min(height, Math.ceil(y1));
    let run = 0;
    for (let x = Math.max(0, Math.ceil(x0)); x <= Math.min(width - 1, Math.floor(x1)); x++) {
      if (prefix[yb * width + x] - prefix[ya * width + x] === 0) {
        if (++run >= minWidth) return true;
      } else run = 0;
    }
    return false;
  };
}

/**
 * Photos and graphics come out as junk like "J J. 4 [ | 2". Keep a segment
 * only if Tesseract was reasonably sure AND it looks like words.
 */
export function looksLikeText(seg: Segment): boolean {
  const t = seg.text.trim();
  const letters = (t.match(/[A-Za-z]/g) ?? []).length;
  if (letters < 2) return false;
  if (letters / t.replace(/\s/g, "").length < 0.6) return false;
  if (seg.confidence < 45) return false;
  // Short low-confidence scraps (e.g. "Sat i") are almost always photo noise.
  if (t.length < 12 && seg.confidence < 70) return false;
  return true;
}

/** Turn OCR words (pixels) into the PageLayout lines the importer uses (points). */
export function ocrToLayoutLines(words: OcrWord[], clear: ClearChannel): (TextLine & { confidence: number })[] {
  const lines = rowsFromWords(words);
  const out: (TextLine & { confidence: number })[] = [];
  let block = 0;
  {
    for (const seg of splitPageIntoColumns(lines, clear).filter(looksLikeText)) {
      out.push({
        text: seg.text.replace(/\s+/g, " ").trim(),
        // Row height ≈ font size; good enough to tell headlines from body text.
        size: Math.round((seg.height / SCALE) * 10) / 10,
        font: "OCR",
        bold: false,
        italic: false,
        block: block++,
        x0: seg.x0 / SCALE,
        y0: seg.y0 / SCALE,
        x1: seg.x1 / SCALE,
        y1: seg.y1 / SCALE,
        confidence: Math.round(seg.confidence),
      });
    }
  }
  // Top-to-bottom, then left-to-right — the same rough order a PDF text layer has.
  return out.sort((a, b) => Math.round(a.y0) - Math.round(b.y0) || a.x0 - b.x0);
}

type Worker = Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>>;

/**
 * OCR every page that has (almost) no text. Returns new layouts with those
 * pages filled in, and which pages were OCR'd.
 */
export async function ocrImageOnlyPages(
  data: Uint8Array,
  layouts: PageLayout[],
  opts: { onPage?: (page: number) => void } = {},
): Promise<{ layouts: PageLayout[]; ocrPages: number[]; confidence: number | null }> {
  const empty = layouts.filter((l) => l.lines.reduce((n, x) => n + x.text.trim().length, 0) < MIN_TEXT_CHARS);
  if (!empty.length) return { layouts, ocrPages: [], confidence: null };

  const mupdf = await import("mupdf");
  const { createWorker } = await import("tesseract.js");
  // The language data ships as an npm package, so no download is ever needed.
  const eng = createRequire(import.meta.url)("@tesseract.js-data/eng") as { langPath: string; gzip: boolean };
  const doc = mupdf.Document.openDocument(data, "application/pdf");
  let worker: Worker | null = null;
  const replaced = new Map<number, PageLayout>();
  const confidences: number[] = [];
  try {
    // errorHandler: without it, a worker failure (e.g. missing language data)
    // becomes an uncaught exception and the import hangs instead of failing.
    let workerError: unknown = null;
    worker = await withTimeout(
      createWorker("eng", 1, {
        langPath: eng.langPath,
        gzip: eng.gzip,
        cacheMethod: "none",
        errorHandler: (e: unknown) => {
          workerError = e;
        },
      }),
      60_000,
      "Starting the text recognizer (OCR) took too long",
    );
    if (workerError) throw new Error(`The text recognizer (OCR) failed to start: ${String(workerError)}`);
    for (const layout of empty) {
      opts.onPage?.(layout.page);
      const pix = doc.loadPage(layout.page - 1).toPixmap(mupdf.Matrix.scale(SCALE, SCALE), mupdf.ColorSpace.DeviceGray, false, true);
      const png = pix.asPNG();
      const clear = inkChannels(pix.getPixels(), pix.getWidth(), pix.getHeight());
      const res = await withTimeout(worker.recognize(Buffer.from(png), {}, { blocks: true }), 180_000, `Reading page ${layout.page} with OCR took too long`);
      const words: OcrWord[] = (res.data.blocks ?? []).flatMap((b) =>
        b.paragraphs.flatMap((p) =>
          p.lines.flatMap((l) => {
            const h = l.rowAttributes?.rowHeight || l.bbox.y1 - l.bbox.y0;
            // Baseline at the word's middle (the line's baseline can be slightly sloped).
            const b = l.baseline;
            const at = (x: number) => (b && b.x1 !== b.x0 ? b.y0 + ((b.y1 - b.y0) * (x - b.x0)) / (b.x1 - b.x0) : (b?.y0 ?? l.bbox.y1));
            return l.words.map((w) => ({ text: w.text, confidence: w.confidence, ...w.bbox, h, baseline: at((w.bbox.x0 + w.bbox.x1) / 2) }));
          }),
        ),
      );
      const lines = ocrToLayoutLines(words, clear);
      if (lines.length) confidences.push(lines.reduce((s, l) => s + l.confidence, 0) / lines.length);
      replaced.set(layout.page, { ...layout, lines });
    }
  } finally {
    await worker?.terminate();
  }
  return {
    layouts: layouts.map((l) => replaced.get(l.page) ?? l),
    ocrPages: [...replaced.keys()],
    confidence: confidences.length ? Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length) : null,
  };
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(message)), ms)))]).finally(() =>
    clearTimeout(timer),
  );
}
