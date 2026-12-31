import { describe, expect, it } from "vitest";
import { estimateRows, fitByEstimate, fitsText, heightWithPhoto } from "./fit";
import { DEFAULT_SHOW, type ArticleBlock, type CardArticle } from "./types";

const card = (id: string, image = false): CardArticle => ({
  id,
  slug: id,
  href: `/${id}`,
  title: "School board votes to move the start of the day to nine",
  subtitle: "Students say the extra hour will help, but buses are still a question",
  image: image ? { url: "/x.jpg", alt: "", width: 3, height: 2 } : null,
  writers: [{ name: "Ana Reyes", slug: "ana" }],
  category: { name: "News", slug: "news" },
  edition: null,
  publishedAt: null,
});
const story = (id: string, y: number, h: number, more: Partial<ArticleBlock> = {}): ArticleBlock => ({
  id,
  type: "article",
  articleId: id,
  show: { ...DEFAULT_SHOW },
  size: "md",
  x: 0,
  y,
  w: 4,
  h,
  ...more,
});
const cards = { text: card("text"), photo: card("photo", true) };

describe("fitting stories", () => {
  it("fits to text only when no photo shows", () => {
    expect(fitsText(story("text", 0, 9), cards)).toBe(true);
    expect(fitsText(story("photo", 0, 9), cards)).toBe(false);
    expect(fitsText(story("photo", 0, 9, { show: { ...DEFAULT_SHOW, image: false } }), cards)).toBe(true);
    expect(fitsText(story("unpublished", 0, 9), cards)).toBe(false);
  });

  it("makes room for a photo above the text, or beside it", () => {
    expect(heightWithPhoto(story("photo", 0, 4))).toBe(10);
    expect(heightWithPhoto(story("photo", 0, 4, { w: 12 }))).toBe(14);
    expect(heightWithPhoto(story("photo", 0, 4, { w: 8, imagePosition: "left" }))).toBe(6);
  });

  it("estimates more rows for narrower or bigger text", () => {
    const rows = (more: Partial<ArticleBlock>) => estimateRows(story("text", 0, 1, more), cards.text);
    expect(rows({ w: 2 })).toBeGreaterThan(rows({ w: 4 }));
    expect(rows({ size: "xl" })).toBeGreaterThan(rows({ size: "sm" }));
  });

  it("shrinks stories that lost their photo and leaves fitted ones alone", () => {
    const rows = estimateRows(story("text", 0, 1), cards.text);
    const out = fitByEstimate([story("text", 0, 12), story("photo", 12, 9)], cards, { onlyLoose: true });
    expect(out.map((b) => [b.y, b.h])).toEqual([[0, rows], [rows, 9]]);
    const fitted = [story("text", 0, rows + 1)];
    expect(fitByEstimate(fitted, cards, { onlyLoose: true })).toEqual(fitted);
  });
});
