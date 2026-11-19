import { describe, expect, it } from "vitest";
import { checkLayout, sanitizeLayout } from "./schema";

const article = {
  id: "b1",
  type: "article",
  articleId: "art1",
  show: { title: true, subtitle: false, byline: true, image: true },
  size: "lg",
  imagePosition: "left",
  x: 0,
  y: 0,
  w: 8,
  h: 10,
};

describe("checkLayout", () => {
  it("accepts a valid layout with every block type", () => {
    const r = checkLayout({
      blocks: [
        article,
        { id: "b2", type: "heading", text: "Sports", href: "/category/sports", x: 0, y: 10, w: 12, h: 1 },
        { id: "b3", type: "divider", style: "double", x: 0, y: 11, w: 12, h: 1 },
        { id: "b4", type: "text", text: "Hello", x: 8, y: 0, w: 4, h: 3 },
      ],
    });
    expect(r.ok).toBe(true);
  });

  it("accepts an empty layout", () => {
    expect(checkLayout({ blocks: [] }).ok).toBe(true);
  });

  it("strips unknown keys", () => {
    const r = checkLayout({ blocks: [{ ...article, evil: "<script>" }], extra: 1 });
    expect(r.ok && r.layout.blocks[0]).not.toHaveProperty("evil");
  });

  it.each([
    ["not an object", null],
    ["missing blocks", {}],
    ["unknown type", { blocks: [{ ...article, type: "video" }] }],
    ["past the right edge", { blocks: [{ ...article, x: 6, w: 8 }] }],
    ["negative y", { blocks: [{ ...article, y: -1 }] }],
    ["fractional width", { blocks: [{ ...article, w: 2.5 }] }],
    ["zero height", { blocks: [{ ...article, h: 0 }] }],
    ["bad size", { blocks: [{ ...article, size: "huge" }] }],
    ["missing show flag", { blocks: [{ ...article, show: { title: true } }] }],
    ["javascript: link", { blocks: [{ id: "h", type: "heading", text: "x", href: "javascript:alert(1)", x: 0, y: 0, w: 1, h: 1 }] }],
    ["protocol-relative link", { blocks: [{ id: "h", type: "heading", text: "x", href: "//evil.com", x: 0, y: 0, w: 1, h: 1 }] }],
    ["bad block id", { blocks: [{ ...article, id: "a b" }] }],
    ["duplicate ids", { blocks: [article, { ...article, y: 10 }] }],
  ])("rejects %s", (_name, input) => {
    const r = checkLayout(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^Invalid layout/);
  });
});

describe("sanitizeLayout", () => {
  it("keeps valid blocks and drops invalid or duplicate ones", () => {
    const out = sanitizeLayout({
      blocks: [article, { ...article, id: "b2", w: 99 }, { foo: 1 }, article, { id: "t", type: "text", text: "ok", x: 0, y: 0, w: 1, h: 1 }],
    });
    expect(out.blocks.map((b) => b.id)).toEqual(["b1", "t"]);
  });

  it("returns an empty layout for garbage", () => {
    expect(sanitizeLayout("nope")).toEqual({ blocks: [] });
    expect(sanitizeLayout(undefined)).toEqual({ blocks: [] });
  });
});
