import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { findCells, groupIntoBlocks, inkChannels, looksLikeText, rowsFromWords, splitPageIntoColumns, type OcrWord } from "./ocr";
import { lowConfidenceFlags, type Unit } from "./organize";

const w = (text: string, x0: number, x1: number, baseline: number, h = 20, confidence = 95): OcrWord => ({
  text,
  confidence,
  x0,
  x1,
  y0: baseline - h * 0.8,
  y1: baseline,
  h,
  baseline,
});

describe("rowsFromWords", () => {
  it("joins words whose baselines wobble slightly, but keeps separate lines apart", () => {
    const rows = rowsFromWords([w("feel", 0, 40, 100), w("more", 50, 90, 106), w("next", 0, 40, 127)]);
    expect(rows.map((r) => r.words.map((x) => x.text).join(" "))).toEqual(["feel more", "next"]);
  });

  it("doesn't merge a headline and body text that share a baseline", () => {
    const rows = rowsFromWords([w("Headline", 0, 200, 100, 60), w("body", 300, 340, 100, 20)]);
    expect(rows).toHaveLength(2);
  });
});

describe("splitPageIntoColumns (blank-paper test)", () => {
  // Fake page 400px wide: ink everywhere except a blank strip at x 190–210 (a column gutter).
  const W = 400;
  const H = 300;
  const gray = new Uint8Array(W * H).fill(0);
  for (let y = 0; y < H; y++) for (let x = 190; x <= 210; x++) gray[y * W + x] = 255;
  const clear = inkChannels(gray, W, H);

  it("cuts at a real column gutter even when it's narrower than word spaces", () => {
    const row = { words: [w("put", 120, 185, 150), w("After", 215, 260, 150)], rowHeight: 20, confidence: 95 };
    expect(splitPageIntoColumns([row], clear).map((s) => s.text)).toEqual(["put", "After"]);
  });

  it("does NOT cut a wide justified space that has ink above and below", () => {
    const row = { words: [w("with", 20, 60, 150), w("learning", 100, 170, 150)], rowHeight: 20, confidence: 95 };
    expect(splitPageIntoColumns([row], clear).map((s) => s.text)).toEqual(["with learning"]);
  });

  it("ignores blank slivers thinner than a third of the text height", () => {
    const g2 = new Uint8Array(W * H).fill(0);
    for (let y = 0; y < H; y++) g2[y * W + 80] = 255; // 1px sliver
    const row = { words: [w("ab", 20, 75, 150), w("cd", 85, 120, 150)], rowHeight: 20, confidence: 95 };
    expect(splitPageIntoColumns([row], inkChannels(g2, W, H)).map((s) => s.text)).toEqual(["ab cd"]);
  });
});

describe("findCells", () => {
  it("separates two columns under a shared headline", () => {
    const [W, H] = [1000, 1000];
    const gray = new Uint8Array(W * H).fill(255);
    const ink = (x0: number, x1: number, y0: number, y1: number) => {
      for (let y = y0; y < y1; y++) gray.fill(0, y * W + x0, y * W + x1);
    };
    ink(50, 950, 50, 90); // headline across both columns
    for (let y = 120; y < 900; y += 24) {
      ink(50, 490, y, y + 14);
      ink(510, 950, y, y + 14);
    }
    const cells = findCells(gray, W, H);
    expect(cells.map((c) => [c.x0, c.x1])).toEqual([[50, 950], [50, 490], [510, 950]]);
    expect(cells[0].y1).toBe(90);
  });
});

describe("groupIntoBlocks", () => {
  it("reads down each column instead of across the page", () => {
    const rows = [0, 1, 2, 3].flatMap((i) => [w(`left${i}`, 0, 200, 100 + i * 25), w(`right${i}`, 230, 430, 100 + i * 25)]);
    const gray = new Uint8Array(500 * 300).fill(255);
    const segs = splitPageIntoColumns(rowsFromWords(rows), inkChannels(gray, 500, 300));
    expect(groupIntoBlocks(segs).map((b) => b.map((r) => r.text))).toEqual([
      ["left0", "left1", "left2", "left3"],
      ["right0", "right1", "right2", "right3"],
    ]);
  });
});

describe("looksLikeText", () => {
  const seg = (text: string, confidence = 95) => ({ text, x0: 0, y0: 0, x1: 1, y1: 1, height: 20, confidence, words: [] });
  it("drops photo noise and keeps real words", () => {
    expect(looksLikeText(seg("J J. 4 [ | 2", 50))).toBe(false);
    expect(looksLikeText(seg("Sat i", 40))).toBe(false);
    expect(looksLikeText(seg("this year at Marin Academy, requiring"))).toBe(true);
  });
});

describe("low-confidence OCR flags", () => {
  const u = (n: number, confidence?: number): Unit => ({ id: `L${n}`, n, page: 1, text: `line ${n}`, size: 10, x: 0, y: n, bold: false, confidence });
  it("flags shaky lines, merging neighbours; ignores normal PDF text", () => {
    const flags = lowConfidenceFlags([u(1, 95), u(2, 50), u(3, 60), u(9, 40), u(10)]);
    expect(flags).toHaveLength(2);
    expect(flags[0].anchorText).toBe("line 2 line 3");
    expect(lowConfidenceFlags([u(1), u(2)])).toHaveLength(0);
  });
});

// The real image-only edition (skipped if it isn't on this machine).
const FALL = [process.env.IMPORT_FIXTURES_DIR, path.resolve(process.cwd(), "Example pdf uploads")]
  .filter(Boolean)
  .map((d) => path.join(d!, "1600 Fall 2026_example edition.pdf"))
  .find((f) => existsSync(f));

describe.skipIf(!FALL)("OCR on the Fall 2026 (image-only) PDF", () => {
  it("reads every page and keeps columns apart", async () => {
    const { extractPdf } = await import("./pdf");
    const { ocrImageOnlyPages } = await import("./ocr");
    const data = readFileSync(FALL!);
    const ex = await extractPdf(data, { previews: false, images: false });
    expect(ex.layouts.every((l) => l.lines.length === 0)).toBe(true); // no text layer at all
    const r = await ocrImageOnlyPages(data, ex.layouts);
    expect(r.ocrPages).toEqual([1, 2, 3, 4]);
    expect(r.confidence).toBeGreaterThan(80);
    const text = r.layouts.map((l) => l.lines.map((x) => x.text).join(" "));
    // Checked by eye against the printed pages: each runs over several lines of one column.
    expect(text[0]).toContain("requiring students to remain in class until the official end of the block");
    expect(text[0]).toContain("with learning profiles feel more noticeable when they are taking additional time.");
    // Two headlines side by side are separate lines.
    expect(r.layouts[0].lines.map((l) => l.text)).toContain("Reflections After");
    expect(text[1]).toContain("In my freshman year at Marin Academy, this newspaper published an article about");
    expect(text[1]).toContain("must consider what it means to protect");
    expect(text[2]).toContain("There have been many whispers, hopes, and questions echoing around the theater building.");
    expect(text[3]).toContain("The University of California is reconsidering standardized testing after thousands of UC STEM faculty");
  }, 180_000);
});
