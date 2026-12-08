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
 * Newspaper pages need help, because Tesseract drops and mixes up words when
 * it reads several tight columns at once:
 *  1. findCells() finds the column gaps in the page image, and each column is
 *     read on its own. (Gap width can't be used on single lines: the spaces in
 *     justified text are often wider than the gap between columns.)
 *  2. rowsFromWords() regroups words into printed lines by baseline.
 *  3. groupIntoBlocks() puts lines in column order. The AI answers with line
 *     ranges, so lines numbered across the page would mix up articles.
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
export type Segment = { text: string; x0: number; y0: number; x1: number; y1: number; height: number; confidence: number; words: OcrWord[] };

function toSegment(ws: OcrWord[], height: number): Segment {
  const words = [...ws].sort((a, b) => a.x0 - b.x0);
  const chars = words.reduce((n, w) => n + w.text.length, 0);
  return {
    text: words.map((w) => w.text).join(" "),
    x0: Math.min(...words.map((w) => w.x0)),
    y0: Math.min(...words.map((w) => w.y0)),
    x1: Math.max(...words.map((w) => w.x1)),
    y1: Math.max(...words.map((w) => w.y1)),
    height,
    confidence: words.reduce((n, w) => n + w.confidence * w.text.length, 0) / Math.max(1, chars),
    words,
  };
}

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
  const bodyHeight = median(rows.flatMap((r) => r.words.map(() => r.rowHeight)));
  for (const row of rows) {
    const words = [...row.words].sort((a, b) => a.x0 - b.x0);
    if (!words.length) continue;
    const h = row.rowHeight;
    const rowTop = Math.min(...words.map((w) => w.y0));
    const rowBottom = Math.max(...words.map((w) => w.y1));
    // Look mostly downward OR mostly upward: a headline often has a full-width
    // line above it (a dateline) but a clean column gap below, and a column's
    // last line has the gap above it but maybe a full-width rule below.
    // Headlines can sit right under a horizontal rule, so barely look past them.
    const near = h > bodyHeight * 1.5 ? h * 0.2 : h;
    const clearHere = (x0: number, x1: number, minWidth: number) =>
      clear(x0, x1, rowTop - near, rowBottom + h * 3, minWidth) || clear(x0, x1, rowTop - h * 3, rowBottom + near, minWidth);
    let cur: OcrWord[] = [words[0]];
    const flush = () => segments.push(toSegment(cur, h));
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

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const baselineOf = (seg: Segment) => median(seg.words.map((w) => w.baseline));

type Block = { rows: Segment[]; x0: number; x1: number; h: number };
const makeBlock = (rows: Segment[]): Block => ({
  rows,
  x0: Math.min(...rows.map((r) => r.x0)),
  x1: Math.max(...rows.map((r) => r.x1)),
  h: median(rows.map((r) => r.height)),
});

/**
 * Rebuild the page's text boxes: each block is one column of one size of
 * text, top to bottom. This ORDER matters: the AI answers with line ranges
 * ("L100 to L160"), so if lines were numbered straight across the page, every
 * range would sweep in the columns next door.
 */
export function groupIntoBlocks(segments: Segment[]): Segment[][] {
  let blocks: Block[] = [];
  // 1. Chain each line onto the column directly above it.
  for (const seg of [...segments].sort((a, b) => baselineOf(a) - baselineOf(b) || a.x0 - b.x0)) {
    let best: Block | null = null;
    let bestOverlap = 0;
    for (const b of blocks) {
      const dy = baselineOf(seg) - baselineOf(b.rows[b.rows.length - 1]);
      if (dy < b.h * 0.5 || dy > b.h * 1.9) continue;
      if (Math.abs(seg.height - b.h) > 0.25 * Math.max(seg.height, b.h)) continue;
      // Once a column's width is known, a line sticking out of it isn't part of it.
      if (b.rows.length >= 3 && (seg.x0 < b.x0 - b.h * 1.5 || seg.x1 > b.x1 + b.h * 1.5)) continue;
      const overlap = Math.min(seg.x1, b.x1) - Math.max(seg.x0, b.x0);
      if (overlap < 0.6 * Math.min(seg.x1 - seg.x0, b.x1 - b.x0) || overlap <= bestOverlap) continue;
      best = b;
      bestOverlap = overlap;
    }
    if (best) Object.assign(best, makeBlock([...best.rows, seg]));
    else blocks.push(makeBlock([seg]));
  }
  // 2. Put stray words back into the line of the column they sit inside.
  for (const small of blocks.filter((b) => b.rows.length <= 2)) {
    const host = blocks.find(
      (b) =>
        b !== small &&
        b.rows.length >= 3 &&
        Math.abs(small.h - b.h) <= 0.35 * Math.max(small.h, b.h) &&
        small.x0 >= b.x0 - b.h * 0.5 &&
        small.x1 <= b.x1 + b.h * 0.5 &&
        small.rows.every((r) => b.rows.some((o) => Math.abs(baselineOf(o) - baselineOf(r)) <= b.h * 0.6)),
    );
    if (!host) continue;
    for (const r of small.rows) {
      const dist = (o: Segment) => Math.abs(baselineOf(o) - baselineOf(r));
      const i = host.rows.reduce((m, o, k) => (dist(o) < dist(host.rows[m]) ? k : m), 0);
      host.rows[i] = toSegment([...host.rows[i].words, ...r.words], host.rows[i].height);
    }
    blocks = blocks.filter((b) => b !== small);
  }
  // 3. Blocks starting at about the same height go left to right.
  const band = (b: Block) => Math.round(b.rows[0].y0 / (8 * SCALE));
  return blocks.sort((a, b) => band(a) - band(b) || a.x0 - b.x0).map((b) => b.rows);
}

/** Turn OCR words (pixels) into the PageLayout lines the importer uses (points), column by column. */
export function ocrToLayoutLines(words: OcrWord[], clear: ClearChannel): (TextLine & { confidence: number })[] {
  return groupIntoBlocks(splitPageIntoColumns(rowsFromWords(words), clear)).flatMap((rows, block) => {
    // Inside a real column, keep short lines ("150," or "voted.") that would
    // look like photo noise on their own.
    const good = rows.filter(looksLikeText).length;
    const isColumn = good >= 3 && good >= rows.length * 0.6;
    return rows
      .filter((seg) => looksLikeText(seg) || (isColumn && seg.confidence >= 45))
      .map((seg) => ({
        text: seg.text.replace(/\s+/g, " ").trim(),
        // Row height ≈ font size; good enough to tell headlines from body text.
        size: Math.round((seg.height / SCALE) * 10) / 10,
        font: "OCR",
        bold: false,
        italic: false,
        block,
        x0: seg.x0 / SCALE,
        y0: seg.y0 / SCALE,
        x1: seg.x1 / SCALE,
        y1: seg.y1 / SCALE,
        confidence: Math.round(seg.confidence),
      }));
  });
}

export type Cell = { x0: number; y0: number; x1: number; y1: number };

/**
 * Cut the page into single-column pieces using only the image, so Tesseract
 * can read one column at a time (it drops and garbles words when it reads
 * several tight columns at once).
 *
 * A separator is a blank strip at least ~0.9% of the page wide and ~6% of the
 * page tall: too tall to be a gap between words, which the next lines cover.
 * Between any two heights where separators start or stop, the active ones
 * divide the page into cells; cells with the same sides are joined vertically.
 */
export function findCells(gray: Uint8Array | Uint8ClampedArray, width: number, height: number, inkBelow = 150): Cell[] {
  const minW = Math.max(6, Math.round(width * 0.009));
  const minH = Math.round(height * 0.06);
  // blankFor[x] = how many rows the strip starting at x has been blank so far.
  const blankFor = new Int32Array(width);
  const found: { x: number; y0: number; y1: number }[] = [];
  const rowInk = new Int32Array(width + 1);
  for (let y = 0; y <= height; y++) {
    if (y < height) for (let x = 0; x < width; x++) rowInk[x + 1] = rowInk[x] + (gray[y * width + x] < inkBelow ? 1 : 0);
    for (let x = 0; x + minW <= width; x++) {
      if (y < height && rowInk[x + minW] === rowInk[x]) blankFor[x]++;
      else {
        if (blankFor[x] >= minH) found.push({ x: x + minW / 2, y0: y - blankFor[x], y1: y });
        blankFor[x] = 0;
      }
    }
  }
  // A column gap has text close by on BOTH sides over a good stretch; plain
  // white space (beside a headline, say) doesn't, so it isn't a column gap.
  const reach = Math.round(minW * 3);
  const inkIn = (y: number, from: number, to: number) => {
    for (let x = Math.max(0, from); x < Math.min(width, to); x++) if (gray[y * width + x] < inkBelow) return true;
    return false;
  };
  const gaps = found.filter((f) => {
    const x = Math.round(f.x);
    const rows: number[] = [];
    for (let y = f.y0; y < f.y1; y++) if (inkIn(y, x - reach, x) && inkIn(y, x, x + reach)) rows.push(y);
    const span = rows.length ? rows[rows.length - 1] - rows[0] : 0;
    return span >= minH * 0.8 && rows.length >= span * 0.2;
  });
  // Keep the tallest strip of each gap.
  const seps: typeof found = [];
  for (const f of gaps.sort((a, b) => b.y1 - b.y0 - (a.y1 - a.y0))) {
    const near = seps.some((k) => Math.abs(k.x - f.x) < minW * 2.5 && Math.min(k.y1, f.y1) - Math.max(k.y0, f.y0) > (f.y1 - f.y0) * 0.3);
    if (!near) seps.push(f);
  }
  const ys = [...new Set([0, height, ...seps.flatMap((k) => [k.y0, k.y1])])].sort((a, b) => a - b);
  const cells: Cell[] = [];
  let open = new Map<string, Cell>();
  for (let i = 0; i + 1 < ys.length; i++) {
    const active = seps.filter((k) => k.y0 <= ys[i] && k.y1 >= ys[i + 1]).map((k) => Math.round(k.x));
    const xs = [...new Set([0, width, ...active])].sort((a, b) => a - b);
    const next = new Map<string, Cell>();
    for (let j = 0; j + 1 < xs.length; j++) {
      const key = `${xs[j]}-${xs[j + 1]}`;
      const cell = open.get(key) ?? { x0: xs[j], x1: xs[j + 1], y0: ys[i], y1: ys[i + 1] };
      if (!open.has(key)) cells.push(cell);
      cell.y1 = ys[i + 1];
      next.set(key, cell);
    }
    open = next;
  }
  // Drop blank cells and slivers; trim the rest to their ink.
  return cells.flatMap((c) => {
    let [x0, x1, y0, y1] = [width, 0, height, 0];
    for (let y = c.y0; y < c.y1; y++)
      for (let x = c.x0; x < c.x1; x++)
        if (gray[y * width + x] < inkBelow) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    return x1 - x0 < minW || y1 - y0 < 8 ? [] : [{ x0, x1: x1 + 1, y0, y1: y1 + 1 }];
  });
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
      const [W, H] = [pix.getWidth(), pix.getHeight()];
      const pad = 12; // a little white border helps Tesseract
      const lines: (TextLine & { confidence: number })[] = [];
      const image = Buffer.from(png);
      for (const c of findCells(pix.getPixels(), W, H).sort((a, b) => Math.round(a.y0 / 33) - Math.round(b.y0 / 33) || a.x0 - b.x0)) {
        const left = Math.max(0, c.x0 - pad);
        const top = Math.max(0, c.y0 - pad);
        const rectangle = { left, top, width: Math.min(W, c.x1 + pad) - left, height: Math.min(H, c.y1 + pad) - top };
        const res = await withTimeout(worker.recognize(image, { rectangle }, { blocks: true }), 180_000, `Reading page ${layout.page} with OCR took too long`);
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
        )
          // The border can catch slices of neighbouring lines; leave those out.
          .filter((w) => {
            const [cx, cy] = [(w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2];
            return cx >= c.x0 && cx <= c.x1 && cy >= c.y0 && cy <= c.y1;
          });
        const offset = lines.length ? lines[lines.length - 1].block + 1 : 0;
        // A narrow cell is one column already: never split its (stretched) lines.
        const inCell: ClearChannel = c.x1 - c.x0 < W * 0.3 ? () => false : clear;
        lines.push(...ocrToLayoutLines(words, inCell).map((l) => ({ ...l, block: l.block + offset })));
      }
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
