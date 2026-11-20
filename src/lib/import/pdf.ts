/**
 * PDF reading with MuPDF (compiled to WebAssembly, so no native binaries are
 * needed on Vercel). Three jobs:
 *  1. page layout: every text line with its position and font size, which the
 *     heuristic parser uses to tell headlines from bylines from body text;
 *  2. embedded photos, pulled out at full resolution;
 *  3. page previews (PNG) for the review screen.
 *
 * Pure: nothing here touches the database or storage, so it's unit-testable.
 * mupdf is an ES module that loads its .wasm with top-level await, so it is
 * imported lazily with `await import()` instead of a static import.
 */
import { createHash } from "crypto";

export type Box = { x0: number; y0: number; x1: number; y1: number };

export type TextLine = Box & {
  text: string;
  size: number;
  font: string;
  bold: boolean;
  italic: boolean;
  /** MuPDF block index on the page (lines of one text box share a block). */
  block: number;
  /** Only for text read by OCR: Tesseract's confidence 0–100. */
  confidence?: number;
};

export type PageLayout = {
  page: number; // 1-based
  width: number;
  height: number;
  lines: TextLine[];
  /** Placed photos (after filtering out tiny ones like QR codes), in page order. */
  images: (Box & { imageIndex: number })[];
};

export type RawImage = {
  page: number;
  bbox: { x: number; y: number; w: number; h: number };
  data: Uint8Array;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
};

export type PdfExtraction = {
  pageCount: number;
  layouts: PageLayout[];
  images: RawImage[];
  previews: { page: number; png: Uint8Array; width: number; height: number }[];
};

/** Images smaller than this (in pixels, either side) are icons/QR codes, not photos. */
const MIN_IMAGE_PX = 150;
/** …and images printed smaller than this (in points) are too. */
const MIN_IMAGE_PT = 72;

type MupdfModule = typeof import("mupdf");
let mupdfPromise: Promise<MupdfModule> | null = null;
function loadMupdf() {
  mupdfPromise ??= import("mupdf");
  return mupdfPromise;
}

type StextJson = {
  blocks: {
    type: "text" | "image";
    bbox: { x: number; y: number; w: number; h: number };
    lines?: {
      bbox: { x: number; y: number; w: number; h: number };
      font: { name: string; weight: string; style: string; size: number };
      text: string;
    }[];
  }[];
};

export async function extractPdf(
  data: Uint8Array,
  opts: { previews?: boolean; images?: boolean; previewWidth?: number } = {},
): Promise<PdfExtraction> {
  const mupdf = await loadMupdf();
  const { previews = true, images = true, previewWidth = 1200 } = opts;
  const doc = mupdf.Document.openDocument(data, "application/pdf");
  const pageCount = doc.countPages();
  const layouts: PageLayout[] = [];
  const rawImages: RawImage[] = [];
  const previewOut: PdfExtraction["previews"] = [];
  const seen = new Set<string>();

  for (let i = 0; i < pageCount; i++) {
    const page = doc.loadPage(i);
    const [px0, py0, px1, py1] = page.getBounds();
    const width = px1 - px0;
    const height = py1 - py0;

    // --- text ---
    const stext = page.toStructuredText("preserve-whitespace");
    const json = JSON.parse(stext.asJSON()) as StextJson;
    const lines: TextLine[] = [];
    json.blocks.forEach((b, blockIndex) => {
      if (b.type !== "text" || !b.lines) return;
      for (const l of b.lines) {
        const text = l.text.replace(/ /g, " ");
        if (!text.trim()) continue;
        const line: TextLine = {
          text,
          size: Math.round(l.font.size * 10) / 10,
          font: l.font.name.replace(/^[A-Z]{6}\+/, ""),
          bold: l.font.weight === "bold" || /bold/i.test(l.font.name),
          italic: l.font.style === "italic" || /italic/i.test(l.font.name),
          block: blockIndex,
          x0: l.bbox.x,
          y0: l.bbox.y,
          x1: l.bbox.x + l.bbox.w,
          y1: l.bbox.y + l.bbox.h,
        };
        // Justified text is often split into one "line" per word; glue words on
        // the same baseline (same block) back together.
        const prev = lines[lines.length - 1];
        if (
          prev &&
          prev.block === blockIndex &&
          Math.abs(prev.y0 - line.y0) < 1.5 &&
          Math.abs(prev.size - line.size) < 0.6 &&
          line.x0 >= prev.x1 - 2
        ) {
          prev.text = /\s$/.test(prev.text) ? prev.text + line.text : `${prev.text} ${line.text}`;
          prev.x1 = Math.max(prev.x1, line.x1);
          prev.y1 = Math.max(prev.y1, line.y1);
          continue;
        }
        lines.push(line);
      }
    });
    for (const l of lines) l.text = l.text.replace(/[ \t]+/g, " ").trimEnd();

    // --- images ---
    const pageImages: PageLayout["images"] = [];
    if (images) {
      const imgText = page.toStructuredText("preserve-images");
      imgText.walk({
        onImageBlock(bbox, _transform, image) {
          const [x0, y0, x1, y1] = bbox;
          const w = image.getWidth();
          const h = image.getHeight();
          if (w < MIN_IMAGE_PX || h < MIN_IMAGE_PX) return;
          if (x1 - x0 < MIN_IMAGE_PT || y1 - y0 < MIN_IMAGE_PT) return;
          let pix = image.toPixmap();
          const cs = pix.getColorSpace();
          // CMYK (common in print PDFs) and other spaces → RGB for the web.
          if (cs && !cs.isRGB() && !cs.isGray()) pix = pix.convertToColorSpace(mupdf.ColorSpace.DeviceRGB);
          const hasAlpha = pix.getAlpha() > 0;
          const out = hasAlpha ? pix.asPNG() : pix.asJPEG(88);
          const hash = createHash("sha1").update(pix.getPixels()).digest("hex");
          const box = { x0, y0, x1, y1 };
          if (seen.has(hash)) return; // same photo placed twice (e.g. teaser + article)
          seen.add(hash);
          rawImages.push({
            page: i + 1,
            bbox: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
            data: new Uint8Array(out),
            mime: hasAlpha ? "image/png" : "image/jpeg",
            width: w,
            height: h,
          });
          pageImages.push({ ...box, imageIndex: rawImages.length - 1 });
        },
      });
    }

    // --- preview ---
    if (previews) {
      const scale = previewWidth / width;
      const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
      previewOut.push({ page: i + 1, png: new Uint8Array(pix.asPNG()), width: pix.getWidth(), height: pix.getHeight() });
    }

    layouts.push({ page: i + 1, width, height, lines, images: pageImages });
  }

  return { pageCount, layouts, images: rawImages, previews: previewOut };
}
