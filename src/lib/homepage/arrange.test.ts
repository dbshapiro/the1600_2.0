import { describe, expect, it } from "vitest";
import { autoArrange, computeRules, frontPageOrder, layoutBottom, readingOrder } from "./arrange";
import { GRID_COLUMNS, type HomepageBlock } from "./types";

const ids = () => {
  let n = 0;
  return () => `b${++n}`;
};
const items = (n: number, hasImage = true) =>
  Array.from({ length: n }, (_, i) => ({ articleId: `a${i + 1}`, hasImage }));

/** No two blocks may cover the same grid cell. */
function overlaps(blocks: { x: number; y: number; w: number; h: number }[]) {
  return blocks.some((a, i) =>
    blocks.some((b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h),
  );
}

describe("autoArrange", () => {
  it("returns nothing for no articles", () => {
    expect(autoArrange([])).toEqual([]);
  });

  it("makes a single article a full-width lead with the image beside it", () => {
    const [b] = autoArrange(items(1), 0, ids());
    expect(b).toMatchObject({ x: 0, y: 0, w: 12, size: "xl", imagePosition: "right", articleId: "a1" });
  });

  it("splits two articles 8 + 4 at equal height", () => {
    const [lead, side] = autoArrange(items(2), 0, ids());
    expect(lead).toMatchObject({ x: 0, w: 8, size: "xl" });
    expect(side).toMatchObject({ x: 8, w: 4, y: 0, h: lead.h });
  });

  it("uses the newspaper pattern: lead 8 wide, two stacked beside, then 3 across", () => {
    const blocks = autoArrange(items(8), 0, ids());
    const [lead, s1, s2, ...grid] = blocks;
    expect(lead).toMatchObject({ x: 0, y: 0, w: 8, size: "xl", imagePosition: "top" });
    expect(s1).toMatchObject({ x: 8, y: 0, w: 4 });
    expect(s2).toMatchObject({ x: 8, y: s1.h, w: 4 });
    // Side column lines up with the bottom of the lead.
    expect(s2.y + s2.h).toBe(lead.h);
    expect(grid.map((g) => g.x)).toEqual([0, 4, 8, 0, 4]);
    expect(grid.every((g) => g.w === 4 && g.y >= lead.h)).toBe(true);
    // Second grid row starts below the first.
    expect(grid[3].y).toBe(grid[0].y + grid[0].h);
    expect(overlaps(blocks)).toBe(false);
    expect(blocks.every((b) => b.x + b.w <= GRID_COLUMNS)).toBe(true);
  });

  it("keeps article order and shows everything by default", () => {
    const blocks = autoArrange(items(5), 0, ids());
    expect(blocks.map((b) => b.articleId)).toEqual(["a1", "a2", "a3", "a4", "a5"]);
    expect(blocks.every((b) => b.show.title && b.show.subtitle && b.show.byline && b.show.image)).toBe(true);
    expect(new Set(blocks.map((b) => b.id)).size).toBe(5);
  });

  it("gives text-only stories shorter rows", () => {
    const withImg = autoArrange(items(6, true), 0, ids());
    const noImg = autoArrange(items(6, false), 0, ids());
    expect(noImg[3].h).toBeLessThan(withImg[3].h);
  });

  it("offsets everything by startY for appending", () => {
    const blocks = autoArrange(items(4), 20, ids());
    expect(Math.min(...blocks.map((b) => b.y))).toBe(20);
  });
});

describe("frontPageOrder", () => {
  it("moves the first story with an image to the lead slot", () => {
    const list = [
      { id: "a", hasImage: false },
      { id: "b", hasImage: false },
      { id: "c", hasImage: true },
      { id: "d", hasImage: true },
    ];
    expect(frontPageOrder(list).map((i) => i.id)).toEqual(["c", "a", "b", "d"]);
  });
  it("leaves the order alone when none (or the first) has an image", () => {
    expect(frontPageOrder([{ id: 1, hasImage: false }, { id: 2, hasImage: false }]).map((i) => i.id)).toEqual([1, 2]);
    expect(frontPageOrder([{ id: 1, hasImage: true }, { id: 2, hasImage: true }]).map((i) => i.id)).toEqual([1, 2]);
  });
});

describe("layout helpers", () => {
  const text = (id: string, x: number, y: number, w: number, h: number): HomepageBlock => ({
    id,
    type: "text",
    text: "",
    x,
    y,
    w,
    h,
  });

  it("layoutBottom finds the first free row", () => {
    expect(layoutBottom([])).toBe(0);
    expect(layoutBottom([text("a", 0, 0, 4, 3), text("b", 4, 2, 4, 5)])).toBe(7);
  });

  it("readingOrder sorts top-to-bottom then left-to-right", () => {
    const order = readingOrder([text("c", 0, 5, 4, 1), text("b", 8, 0, 4, 1), text("a", 0, 0, 4, 1)]);
    expect(order.map((b) => b.id)).toEqual(["a", "b", "c"]);
  });

  it("computeRules draws column rules between neighbours only", () => {
    const rules = computeRules([
      text("left", 0, 0, 8, 4),
      text("right", 8, 0, 4, 2),
      text("below", 8, 2, 4, 2),
      { id: "h", type: "heading", text: "Sports", x: 0, y: 4, w: 12, h: 1 },
      text("under-heading", 0, 5, 4, 2),
    ]);
    expect(rules.left).toEqual({ left: false, top: false });
    expect(rules.right).toEqual({ left: true, top: false });
    expect(rules.below).toEqual({ left: true, top: true });
    expect(rules["under-heading"]).toEqual({ left: false, top: false });
  });

  it("computeRules keeps the line over a row whole when the stories above differ in height", () => {
    const rules = computeRules([text("short", 0, 0, 6, 3), text("tall", 6, 0, 6, 5), text("a", 0, 5, 6, 3), text("b", 6, 5, 6, 3)]);
    expect([rules.a.top, rules.b.top, rules.short.top]).toEqual([true, true, false]);
  });
});
