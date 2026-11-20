/**
 * Getting photos out of a PDF at full quality, with MuPDF (WebAssembly).
 *
 * Two ways:
 *  1. extractEmbeddedImages — the original pixels of every raster image the
 *     PDF contains, at their native resolution (not a re-render). We run each
 *     page through a custom MuPDF "Device": MuPDF interprets the page's drawing
 *     commands and calls our fillImage() for every image it paints, handing us
 *     the image object and the matrix that places it on the page. Clips are
 *     tracked too, so we know when the layout only shows part of an image.
 *  2. renderRegion — render any rectangle of a page at a chosen DPI (300 by
 *     default). For photos Canva flattened, split or turned into vectors.
 *
 * Pure: no database, no storage. mupdf is an ES module that loads its .wasm
 * with top-level await, so it is imported lazily with `await import()`.
 */
import { createHash } from "crypto";
import type { Image, Matrix, Pixmap } from "mupdf";
import { MIN_PHOTO_PX, type BBox, type Placement } from "./types";

type Mupdf = typeof import("mupdf");
let mupdfPromise: Promise<Mupdf> | null = null;
export function loadMupdf() {
  mupdfPromise ??= import("mupdf");
  return mupdfPromise;
}

/** Page sizes in points; x/y is the page box origin (almost always 0,0). */
export type PdfInfo = { pageCount: number; pages: { page: number; x: number; y: number; width: number; height: number }[] };

export type EmbeddedImage = {
  /** First page it appears on, and the first placement's boxes. */
  page: number;
  bbox: BBox;
  visibleBbox: BBox;
  /** All placements of this exact image (same pixels), in page order. */
  placements: Placement[];
  /** True when some placement shows noticeably less than the whole image. */
  cropped: boolean;
  width: number;
  height: number;
  small: boolean;
  hash: string;
  mime: "image/jpeg" | "image/png";
  data: Uint8Array;
};

export type ExtractOptions = {
  /** 1-based pages to scan (default: all). */
  pages?: number[];
  /** Images smaller than this on either side are flagged `small` (default 100). */
  minPx?: number;
  /** Drop small images entirely instead of flagging them (default false). */
  skipSmall?: boolean;
  jpegQuality?: number;
};

// ---------- geometry (pure) ----------

const INF: BBox = { x: -1e9, y: -1e9, w: 2e9, h: 2e9 };

export function transformPoint(m: Matrix | number[], x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Bounding box of the points after transforming them by m. */
export function boundsOf(points: [number, number][], m: Matrix | number[] = [1, 0, 0, 1, 0, 0]): BBox | null {
  if (!points.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [px, py] of points) {
    const [x, y] = transformPoint(m, px, py);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** An image is drawn into the unit square; its matrix maps that square onto the page. */
export function placementBox(ctm: Matrix | number[]): BBox {
  return boundsOf([[0, 0], [1, 0], [0, 1], [1, 1]], ctm)!;
}

export function intersect(a: BBox, b: BBox): BBox {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

const area = (b: BBox) => Math.max(0, b.w) * Math.max(0, b.h);
const round2 = (b: BBox): BBox => ({ x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.w.toFixed(2), h: +b.h.toFixed(2) });

/**
 * How the image is turned on the page, for axis-aligned placements:
 * swap = rotated 90°/270° (image columns run down the page), flipX/flipY =
 * mirrored. Returns null for skewed/arbitrary rotations (left as stored).
 */
export function orientationOf(ctm: Matrix | number[]): { swap: boolean; flipX: boolean; flipY: boolean } | null {
  const [a, b, c, d] = ctm;
  const eps = 1e-3 * Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  if (Math.abs(b) <= eps && Math.abs(c) <= eps) return { swap: false, flipX: a < 0, flipY: d < 0 };
  if (Math.abs(a) <= eps && Math.abs(d) <= eps) return { swap: true, flipX: c < 0, flipY: b < 0 };
  return null;
}

/**
 * Re-lay pixels (n bytes each, rows `stride` bytes apart) so the output looks
 * the way the image appears on the page. Pure.
 */
export function orientPixels(
  src: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  n: number,
  stride: number,
  o: { swap: boolean; flipX: boolean; flipY: boolean },
): { data: Uint8Array; width: number; height: number } {
  const ow = o.swap ? h : w;
  const oh = o.swap ? w : h;
  const out = new Uint8Array(ow * oh * n);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      // page x follows image columns (or rows when swapped), page y the other axis
      let ox = o.swap ? j : i;
      let oy = o.swap ? i : j;
      if (o.flipX) ox = ow - 1 - ox;
      if (o.flipY) oy = oh - 1 - oy;
      const s = j * stride + i * n;
      const d = (oy * ow + ox) * n;
      for (let k = 0; k < n; k++) out[d + k] = src[s + k];
    }
  }
  return { data: out, width: ow, height: oh };
}

// ---------- mupdf helpers ----------

/** Copy raw pixels into a fresh Pixmap (handles row padding). */
function pixmapFrom(mupdf: Mupdf, cs: InstanceType<Mupdf["ColorSpace"]> | null, w: number, h: number, alpha: boolean, data: Uint8Array) {
  const pix = new mupdf.Pixmap(cs ?? mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], alpha);
  const dst = pix.getPixels();
  const stride = pix.getStride();
  const row = w * pix.getNumberOfComponents();
  if (stride === row) dst.set(data);
  else for (let y = 0; y < h; y++) dst.set(data.subarray(y * row, (y + 1) * row), y * stride);
  return pix;
}

/**
 * Decode an image to a web-ready pixmap: RGB or gray, with its soft mask
 * (SMask) applied as real alpha when it has one, turned to match the page.
 * MuPDF's Image.toPixmap() returns the colour samples only; the mask is a
 * separate image (getMask) that the renderer normally applies, so we merge
 * them ourselves. Pixmaps with alpha are premultiplied in MuPDF (colour
 * values already scaled by alpha), which asPNG() undoes when writing.
 */
function decodeImage(mupdf: Mupdf, image: Image, ctm: Matrix): Pixmap {
  let pix = image.toPixmap();
  const cs = pix.getColorSpace();
  if (!cs || (!cs.isRGB() && !cs.isGray())) {
    // CMYK (print PDFs), Lab, indexed, spot colours → RGB for the web.
    const conv = pix.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, true);
    pix.destroy();
    pix = conv;
  }

  const mask = image.getImageMask() ? null : image.getMask();
  if (mask && !pix.getAlpha()) {
    const mpix = mask.toPixmap();
    const mw = mpix.getWidth(), mh = mpix.getHeight(), mn = mpix.getNumberOfComponents(), ms = mpix.getStride();
    const mp = mpix.getPixels();
    const w = pix.getWidth(), h = pix.getHeight(), n = pix.getNumberOfComponents(), stride = pix.getStride();
    const sp = pix.getPixels();
    const out = new Uint8Array(w * h * (n + 1));
    let opaque = true;
    for (let y = 0; y < h; y++) {
      const my = Math.min(mh - 1, Math.floor((y * mh) / h));
      for (let x = 0; x < w; x++) {
        const mx = Math.min(mw - 1, Math.floor((x * mw) / w));
        const a = mp[my * ms + mx * mn];
        if (a !== 255) opaque = false;
        const s = y * stride + x * n;
        const d = (y * w + x) * (n + 1);
        for (let k = 0; k < n; k++) out[d + k] = Math.round((sp[s + k] * a) / 255);
        out[d + n] = a;
      }
    }
    mpix.destroy();
    if (!opaque) {
      const withAlpha = pixmapFrom(mupdf, pix.getColorSpace(), w, h, true, out);
      pix.destroy();
      pix = withAlpha;
    }
  }

  const o = orientationOf(ctm);
  if (o && (o.swap || o.flipX || o.flipY)) {
    const r = orientPixels(pix.getPixels(), pix.getWidth(), pix.getHeight(), pix.getNumberOfComponents(), pix.getStride(), o);
    const turned = pixmapFrom(mupdf, pix.getColorSpace(), r.width, r.height, pix.getAlpha() > 0, r.data);
    pix.destroy();
    pix = turned;
  }
  return pix;
}

function hashPixmap(pix: Pixmap) {
  return createHash("sha1")
    .update(`${pix.getWidth()}x${pix.getHeight()}x${pix.getNumberOfComponents()}:`)
    .update(pix.getPixels())
    .digest("hex");
}

function openPdf(mupdf: Mupdf, data: Uint8Array) {
  return mupdf.Document.openDocument(data, "application/pdf");
}

function pageBox(page: { getBounds(): number[] }): BBox {
  const [x0, y0, x1, y1] = page.getBounds();
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ---------- public API ----------

export async function getPdfInfo(data: Uint8Array): Promise<PdfInfo> {
  const mupdf = await loadMupdf();
  const doc = openPdf(mupdf, data);
  try {
    const pageCount = doc.countPages();
    const pages: PdfInfo["pages"] = [];
    for (let i = 0; i < pageCount; i++) {
      const b = pageBox(doc.loadPage(i));
      pages.push({ page: i + 1, x: +b.x.toFixed(2), y: +b.y.toFixed(2), width: +b.w.toFixed(2), height: +b.h.toFixed(2) });
    }
    return { pageCount, pages };
  } finally {
    doc.destroy();
  }
}

/**
 * Every embedded raster image, deduplicated by pixel hash (the same photo
 * placed twice — teaser + article — comes back once with two placements).
 */
export async function extractEmbeddedImages(data: Uint8Array, opts: ExtractOptions = {}): Promise<{ pageCount: number; images: EmbeddedImage[] }> {
  const mupdf = await loadMupdf();
  const { minPx = MIN_PHOTO_PX, skipSmall = false, jpegQuality = 92 } = opts;
  const doc = openPdf(mupdf, data);
  const byHash = new Map<string, EmbeddedImage>();
  const errors: unknown[] = [];
  try {
    const pageCount = doc.countPages();
    const pages = opts.pages?.length ? opts.pages.filter((p) => p >= 1 && p <= pageCount) : Array.from({ length: pageCount }, (_, i) => i + 1);

    for (const pageNum of pages) {
      const page = doc.loadPage(pageNum - 1);
      const pageBounds = pageBox(page);
      // Clip stack: each clip narrows what's visible until its popClip.
      // Soft masks (beginMask…endMask) draw their mask content through the
      // same callbacks; those draws aren't photos, so they're ignored.
      const clips: BBox[] = [];
      let maskDepth = 0;
      const pushPath = (path: { walk(w: object): void }, ctm: Matrix) => {
        const pts: [number, number][] = [];
        path.walk({
          moveTo: (x: number, y: number) => pts.push([x, y]),
          lineTo: (x: number, y: number) => pts.push([x, y]),
          curveTo: (a: number, b: number, c: number, d: number, e: number, f: number) => pts.push([a, b], [c, d], [e, f]),
        });
        clips.push(boundsOf(pts, ctm) ?? INF);
      };

      const onImage = (image: Image, ctm: Matrix) => {
        if (maskDepth > 0) return;
        const bbox = placementBox(ctm);
        if (bbox.w < 0.5 || bbox.h < 0.5) return;
        const visible = clips.reduce(intersect, intersect(bbox, pageBounds));
        if (area(visible) < 1) return; // fully clipped away / off the page
        const w = image.getWidth(), h = image.getHeight();
        const small = w < minPx || h < minPx;
        if (small && skipSmall) return;

        const pix = decodeImage(mupdf, image, ctm);
        try {
          const hash = hashPixmap(pix);
          const placement: Placement = { page: pageNum, bbox: round2(bbox), visibleBbox: round2(visible) };
          const croppedHere = area(visible) < area(bbox) * 0.97;
          const seen = byHash.get(hash);
          if (seen) {
            seen.placements.push(placement);
            seen.cropped ||= croppedHere;
            return;
          }
          const hasAlpha = pix.getAlpha() > 0;
          const out = hasAlpha ? pix.asPNG() : pix.asJPEG(jpegQuality, false);
          byHash.set(hash, {
            page: pageNum,
            bbox: placement.bbox,
            visibleBbox: placement.visibleBbox,
            placements: [placement],
            cropped: croppedHere,
            width: pix.getWidth(),
            height: pix.getHeight(),
            small,
            hash,
            mime: hasAlpha ? "image/png" : "image/jpeg",
            data: new Uint8Array(out),
          });
        } finally {
          pix.destroy();
        }
      };

      const guard =
        <A extends unknown[]>(fn: (...a: A) => void) =>
        (...a: A) => {
          try {
            fn(...a);
          } catch (e) {
            errors.push(e);
          }
        };

      const dev = new mupdf.Device({
        fillImage: guard((image: Image, ctm: Matrix) => onImage(image, ctm)),
        clipPath: guard((path, _eo, ctm) => pushPath(path, ctm)),
        clipStrokePath: guard((path, _s, ctm) => pushPath(path, ctm)),
        clipText: () => clips.push(INF),
        clipStrokeText: () => clips.push(INF),
        clipImageMask: guard((_img, ctm) => clips.push(placementBox(ctm))),
        beginMask: (area) => {
          maskDepth++;
          clips.push({ x: area[0], y: area[1], w: area[2] - area[0], h: area[3] - area[1] });
        },
        endMask: () => {
          maskDepth = Math.max(0, maskDepth - 1);
        },
        popClip: () => {
          clips.pop();
        },
      });
      try {
        page.run(dev, mupdf.Matrix.identity);
        dev.close();
      } finally {
        dev.destroy();
        page.destroy();
      }
    }
    if (errors.length && !byHash.size) throw errors[0];
    return { pageCount, images: [...byHash.values()] };
  } finally {
    doc.destroy();
  }
}

/** Pixel size of a region rendered at `dpi` — the same rounding renderRegion uses. */
export function regionPixelRect(bbox: BBox, dpi: number): [number, number, number, number] {
  const s = dpi / 72;
  return [Math.round(bbox.x * s), Math.round(bbox.y * s), Math.round((bbox.x + bbox.w) * s), Math.round((bbox.y + bbox.h) * s)];
}

export const MAX_REGION_PIXELS = 50_000_000;

/**
 * Render part of a page (bbox in points) at `dpi`, like a high-quality
 * screenshot. Only the requested rectangle is rasterised, so even 600 DPI
 * stays cheap. Returns a JPEG (white background) and its pixel size.
 */
export async function renderRegion(
  data: Uint8Array,
  pageNum: number,
  bbox: BBox,
  dpi = 300,
  jpegQuality = 92,
): Promise<{ data: Uint8Array; width: number; height: number; bbox: BBox; hash: string }> {
  const mupdf = await loadMupdf();
  const doc = openPdf(mupdf, data);
  try {
    if (pageNum < 1 || pageNum > doc.countPages()) throw new Error(`Page ${pageNum} doesn't exist`);
    const page = doc.loadPage(pageNum - 1);
    const clipped = intersect(bbox, pageBox(page));
    if (clipped.w < 1 || clipped.h < 1) throw new Error("The selected area is outside the page");
    const rect = regionPixelRect(clipped, dpi);
    const w = rect[2] - rect[0], h = rect[3] - rect[1];
    if (w * h > MAX_REGION_PIXELS) throw new Error("That area is too large at this DPI — select less or lower the DPI");
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, rect, false);
    try {
      pix.clear(255);
      const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
      page.run(dev, mupdf.Matrix.scale(dpi / 72, dpi / 72));
      dev.close();
      dev.destroy();
      const hash = hashPixmap(pix);
      return { data: new Uint8Array(pix.asJPEG(jpegQuality, false)), width: pix.getWidth(), height: pix.getHeight(), bbox: round2(clipped), hash };
    } finally {
      pix.destroy();
      page.destroy();
    }
  } finally {
    doc.destroy();
  }
}

/** A page preview (JPEG) at `scale` pixels per point, for the region picker. */
export async function renderPagePreview(data: Uint8Array, pageNum: number, scale: number, quality = 82) {
  const mupdf = await loadMupdf();
  const doc = openPdf(mupdf, data);
  try {
    if (pageNum < 1 || pageNum > doc.countPages()) throw new Error(`Page ${pageNum} doesn't exist`);
    const page = doc.loadPage(pageNum - 1);
    const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
    try {
      return { data: new Uint8Array(pix.asJPEG(quality, false)), width: pix.getWidth(), height: pix.getHeight() };
    } finally {
      pix.destroy();
      page.destroy();
    }
  } finally {
    doc.destroy();
  }
}
