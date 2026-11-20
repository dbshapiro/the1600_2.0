import { describe, expect, it, beforeAll } from "vitest";
import { existsSync, readFileSync } from "fs";
import path from "path";
import {
  extractEmbeddedImages,
  getPdfInfo,
  loadMupdf,
  orientPixels,
  orientationOf,
  placementBox,
  regionPixelRect,
  renderPagePreview,
  renderRegion,
  type EmbeddedImage,
} from "./extract";

/**
 * The example editions aren't committed (they're large). Point
 * IMPORT_FIXTURES_DIR at them, or keep them in "Example pdf uploads/" at the
 * repo root (or the main checkout, when running from a worktree). Missing
 * files skip those suites instead of failing.
 */
function findFixture(name: string): string | null {
  const dirs = [
    process.env.IMPORT_FIXTURES_DIR,
    path.resolve(process.cwd(), "Example pdf uploads"),
    path.resolve(process.cwd(), "../../../Example pdf uploads"),
  ].filter(Boolean) as string[];
  for (const d of dirs) {
    const p = path.join(d, name);
    if (existsSync(p)) return p;
  }
  return null;
}
const WINTER = findFixture("The 1600 Winter 25_full edition.pdf");
const SPRING = findFixture("The 1600 Spring 25_full edition.pdf");

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50;

/** Photos (not icons) should carry more pixels than 1 px per point of their placed size. */
function expectNativeResolution(images: EmbeddedImage[]) {
  const photos = images.filter((im) => !im.small);
  expect(photos.length).toBeGreaterThan(0);
  for (const im of photos) {
    expect(im.width).toBeGreaterThan(im.bbox.w);
    expect(im.height).toBeGreaterThan(im.bbox.h);
  }
}

describe.skipIf(!WINTER)("extractEmbeddedImages — Winter 2025", () => {
  let images: EmbeddedImage[];
  let pageCount = 0;
  beforeAll(async () => {
    const res = await extractEmbeddedImages(new Uint8Array(readFileSync(WINTER!)));
    images = res.images;
    pageCount = res.pageCount;
  });

  it("finds the photos at their native pixel size", () => {
    expect(pageCount).toBe(4);
    expect(images.length).toBe(7);
    expectNativeResolution(images);
    for (const im of images) {
      expect(im.mime).toBe("image/jpeg");
      expect(isJpeg(im.data)).toBe(true);
    }
  });

  it("includes the front-page inauguration photo (1268×634 placed at ~374×187 pt)", () => {
    const front = images.find((im) => im.page === 1 && im.width === 1268 && im.height === 634);
    expect(front).toBeTruthy();
    expect(front!.bbox.x).toBeCloseTo(219.4, 0);
    expect(front!.bbox.y).toBeCloseTo(160.4, 0);
    expect(front!.bbox.w).toBeCloseTo(374.2, 0);
    expect(front!.bbox.h).toBeCloseTo(186.8, 0);
    // Canva frames the photo slightly smaller than the image itself.
    expect(front!.cropped).toBe(true);
    expect(front!.visibleBbox.w).toBeLessThan(front!.bbox.w);
  });

  it("can extract a single page", async () => {
    const res = await extractEmbeddedImages(new Uint8Array(readFileSync(WINTER!)), { pages: [3] });
    expect(res.images.map((im) => `${im.width}x${im.height}`).sort()).toEqual(["1116x744", "760x507"]);
  });

  it("captures a region at 300 DPI with the expected pixel size", async () => {
    const data = new Uint8Array(readFileSync(WINTER!));
    const r = await renderRegion(data, 1, { x: 72, y: 144, w: 144, h: 72 }, 300);
    expect([r.width, r.height]).toEqual([600, 300]);
    expect(isJpeg(r.data)).toBe(true);

    // The front photo's placed area at 300 DPI: 374.2pt × 300/72 ≈ 1559 px.
    const box = images.find((im) => im.width === 1268)!.bbox;
    const big = await renderRegion(data, 1, box, 300);
    const [x0, y0, x1, y1] = regionPixelRect(box, 300);
    expect([big.width, big.height]).toEqual([x1 - x0, y1 - y0]);
    expect(Math.abs(big.width - (box.w * 300) / 72)).toBeLessThanOrEqual(1);
    expect(Math.abs(big.height - (box.h * 300) / 72)).toBeLessThanOrEqual(1);
  });

  it("clamps regions to the page and rejects areas off the page", async () => {
    const data = new Uint8Array(readFileSync(WINTER!));
    const r = await renderRegion(data, 1, { x: 800, y: 1200, w: 100, h: 100 }, 72);
    expect(r.bbox.w).toBeCloseTo(18.88, 1);
    await expect(renderRegion(data, 1, { x: 2000, y: 0, w: 10, h: 10 })).rejects.toThrow(/outside/);
  });

  it("renders page info and previews", async () => {
    const data = new Uint8Array(readFileSync(WINTER!));
    const info = await getPdfInfo(data);
    expect(info.pages[0]).toEqual({ page: 1, x: 0, y: 0, width: 818.88, height: 1260 });
    const prev = await renderPagePreview(data, 1, 2);
    expect(prev.width).toBe(1638);
    expect(isJpeg(prev.data)).toBe(true);
  });
});

describe.skipIf(!SPRING)("extractEmbeddedImages — Spring 2025 (CMYK, 14.7 MB)", () => {
  let images: EmbeddedImage[];
  beforeAll(async () => {
    images = (await extractEmbeddedImages(new Uint8Array(readFileSync(SPRING!)))).images;
  });

  it("finds the photos at native size, converted from CMYK to JPEG", () => {
    expect(images.length).toBe(11);
    expectNativeResolution(images);
    expect(images.some((im) => im.width === 2922 && im.height === 1948)).toBe(true);
    for (const im of images) expect(isJpeg(im.data)).toBe(true);
  });

  it("flags the page-3 photo whose frame shows only a small part of it as cropped", () => {
    const im = images.find((i) => i.width === 2922)!;
    expect(im.page).toBe(3);
    expect(im.cropped).toBe(true);
    expect(im.bbox.y).toBeLessThan(0); // the full image runs off the top of the page
    expect(im.visibleBbox.y).toBeGreaterThan(0);
    expect(im.visibleBbox.w * im.visibleBbox.h).toBeLessThan(im.bbox.w * im.bbox.h * 0.25);
  });

  it("flags small images", async () => {
    const all = (await extractEmbeddedImages(new Uint8Array(readFileSync(SPRING!)), { minPx: 300 })).images;
    expect(all.find((i) => i.width === 252)?.small).toBe(true);
    const none = (await extractEmbeddedImages(new Uint8Array(readFileSync(SPRING!)), { minPx: 300, skipSmall: true })).images;
    expect(none.find((i) => i.width === 252)).toBeUndefined();
  });
});

// ---------- synthetic PDFs (always run) ----------

type Mupdf = Awaited<ReturnType<typeof loadMupdf>>;

/** Build a PDF whose pages draw XObjects with the given content streams. */
async function makePdf(build: (mupdf: Mupdf, doc: InstanceType<Mupdf["PDFDocument"]>) => { xobjects: Record<string, unknown>; pages: string[] }) {
  const mupdf = await loadMupdf();
  const doc = new mupdf.PDFDocument();
  const { xobjects, pages } = build(mupdf, doc);
  for (const content of pages) {
    const res = doc.addObject({ XObject: xobjects });
    doc.insertPage(-1, doc.addPage([0, 0, 300, 200], 0, res, content));
  }
  return new Uint8Array(doc.saveToBuffer("").asUint8Array());
}

function solidImage(mupdf: Mupdf, w: number, h: number, rgb: [number, number, number], mask?: (x: number, y: number) => number) {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  for (let i = 0; i < w * h; i++) px.set(rgb, i * 3);
  if (!mask) return new mupdf.Image(pix);
  const m = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, w, h], false);
  const mp = m.getPixels();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mp[y * w + x] = mask(x, y);
  return new mupdf.Image(pix, new mupdf.Image(m));
}

describe("extractEmbeddedImages — synthetic PDFs", () => {
  it("dedupes the same picture placed several times (even as separate PDF objects)", async () => {
    const pdf = await makePdf((mupdf, doc) => {
      const a = doc.addImage(solidImage(mupdf, 200, 100, [200, 30, 30]));
      const b = doc.addImage(solidImage(mupdf, 200, 100, [200, 30, 30])); // same pixels, different object
      const c = doc.addImage(solidImage(mupdf, 200, 100, [30, 30, 200]));
      return {
        xobjects: { A: a, B: b, C: c },
        pages: ["q 100 0 0 50 10 10 cm /A Do Q q 100 0 0 50 150 10 cm /C Do Q", "q 100 0 0 50 10 100 cm /B Do Q q 50 0 0 25 10 10 cm /A Do Q"],
      };
    });
    const { images } = await extractEmbeddedImages(pdf);
    expect(images).toHaveLength(2);
    const red = images.find((im) => im.placements.length === 3)!;
    expect(red.placements.map((p) => p.page)).toEqual([1, 2, 2]);
    expect(red.width).toBe(200);
    expect(images.find((im) => im !== red)!.placements).toHaveLength(1);
  });

  it("applies a soft mask (SMask) as alpha and outputs PNG", async () => {
    const pdf = await makePdf((mupdf, doc) => ({
      xobjects: { M: doc.addImage(solidImage(mupdf, 120, 120, [10, 120, 10], (x) => (x < 60 ? 0 : 255))) },
      pages: ["q 120 0 0 120 10 10 cm /M Do Q"],
    }));
    const { images } = await extractEmbeddedImages(pdf);
    expect(images).toHaveLength(1);
    expect(images[0].mime).toBe("image/png");
    expect(isPng(images[0].data)).toBe(true);
    const mupdf = await loadMupdf();
    const back = new mupdf.Image(images[0].data).toPixmap();
    expect(back.getAlpha()).toBe(1);
    const px = back.getPixels();
    const n = back.getNumberOfComponents();
    expect(px[n - 1]).toBe(0); // left half transparent
    expect(px[119 * n + n - 1]).toBe(255); // right half opaque
    expect(px[119 * n + 1]).toBe(120); // colour survives the premultiply round trip
  });

  it("an all-opaque mask stays a JPEG", async () => {
    const pdf = await makePdf((mupdf, doc) => ({
      xobjects: { M: doc.addImage(solidImage(mupdf, 120, 120, [10, 120, 10], () => 255)) },
      pages: ["q 120 0 0 120 10 10 cm /M Do Q"],
    }));
    expect((await extractEmbeddedImages(pdf)).images[0].mime).toBe("image/jpeg");
  });

  it("detects images cropped by a clip path", async () => {
    const pdf = await makePdf((mupdf, doc) => ({
      xobjects: { A: doc.addImage(solidImage(mupdf, 400, 200, [1, 2, 3])) },
      // 200×100 pt image, clipped to its left 50×100 pt
      pages: ["q 0 0 50 100 re W n 200 0 0 100 0 0 cm /A Do Q"],
    }));
    const [im] = (await extractEmbeddedImages(pdf)).images;
    expect(im.cropped).toBe(true);
    expect(im.bbox.w).toBe(200);
    expect(im.visibleBbox.w).toBe(50);
    expect(im.visibleBbox.h).toBe(100);
    // still the full original pixels
    expect([im.width, im.height]).toEqual([400, 200]);
  });

  it("skips images that are fully clipped away", async () => {
    const pdf = await makePdf((mupdf, doc) => ({
      xobjects: { A: doc.addImage(solidImage(mupdf, 400, 200, [1, 2, 3])) },
      pages: ["q 250 150 10 10 re W n 200 0 0 100 0 0 cm /A Do Q"],
    }));
    expect((await extractEmbeddedImages(pdf)).images).toHaveLength(0);
  });
});

describe("geometry helpers", () => {
  it("placementBox maps the unit square", () => {
    const b = placementBox([374.2, 0, 0, 186.8, 219.4, 160.4]);
    expect([b.x, b.y, b.w, b.h].map((v) => +v.toFixed(3))).toEqual([219.4, 160.4, 374.2, 186.8]);
    const flipped = placementBox([-100, 0, 0, -50, 100, 60]);
    expect([flipped.x, flipped.y, flipped.w, flipped.h]).toEqual([0, 10, 100, 50]);
  });

  it("orientationOf / orientPixels turn mirrored and rotated placements upright", () => {
    expect(orientationOf([10, 0, 0, 5, 0, 0])).toEqual({ swap: false, flipX: false, flipY: false });
    expect(orientationOf([-10, 0, 0, 5, 0, 0])).toEqual({ swap: false, flipX: true, flipY: false });
    expect(orientationOf([0, 10, 5, 0, 0, 0])).toEqual({ swap: true, flipX: false, flipY: false });
    expect(orientationOf([7, 7, -7, 7, 0, 0])).toBeNull();

    // 3×2 single-channel image: rows [1 2 3] [4 5 6]
    const src = new Uint8Array([1, 2, 3, 4, 5, 6]);
    expect(Array.from(orientPixels(src, 3, 2, 1, 3, { swap: false, flipX: true, flipY: false }).data)).toEqual([3, 2, 1, 6, 5, 4]);
    const rot = orientPixels(src, 3, 2, 1, 3, { swap: true, flipX: false, flipY: false });
    expect([rot.width, rot.height]).toEqual([2, 3]);
    expect(Array.from(rot.data)).toEqual([1, 4, 2, 5, 3, 6]);
  });
});
