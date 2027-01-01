import { expect, it } from "vitest";
import { newPageBlock, newSiteBlock, PAGE_BLOCKS, type DesignId, type PageKind } from "./designs";
import { checkLayout, sanitizeLayout } from "./schema";
import type { HomepageBlock } from "./types";
import { canReword, PAGE_WORDS, usualWords } from "./wording";

const settings = { siteName: "The 1600", tagline: "", footerText: "", logo: null };
const said = <T extends HomepageBlock>(b: T) => ({ ...b, text: "New words" });

it("lets the site's own words be changed, and keeps them when saved", () => {
  const ok: [DesignId, HomepageBlock][] = [
    ["header", newSiteBlock("tagline", 0)],
    ["footer", newSiteBlock("footerText", 0)],
    ["notFound", newPageBlock("pageTitle", 0)],
    ["edition", newPageBlock("pageKicker", 0)],
    ["section-abc", newPageBlock("pageSummary", 0)],
  ];
  for (const [design, block] of ok) {
    const layout = { blocks: [said(block)] };
    expect(checkLayout(layout, design)).toEqual({ ok: true, layout });
    expect(sanitizeLayout(layout)).toEqual(layout);
  }
});

it("never lets an article's words be changed from a design", () => {
  for (const design of ["article", "game", "article-abc"] as const)
    for (const [type] of PAGE_BLOCKS.article) {
      const block = newPageBlock(type, 0);
      expect(usualWords(design, block, { settings })).toBeNull();
      expect(checkLayout({ blocks: [said(block)] }, design).ok).toBe(false);
    }
  // One design for every section or writer can't rename them all.
  for (const design of ["section", "writer", "edition"] as const) expect(canReword(design, newPageBlock("pageTitle", 0))).toBe(false);
  expect(checkLayout({ blocks: [said(newSiteBlock("menu", 0))] }, "header").ok).toBe(false);
});

it("knows the usual words", () => {
  expect(usualWords("header", newSiteBlock("logo", 0), { settings })).toBe("The 1600");
  expect(usualWords("header", newSiteBlock("logo", 0), { settings: { ...settings, logo: {} } })).toBeNull();
  expect(usualWords("header", newSiteBlock("tagline", 0), { settings })).toBe("");
  expect(usualWords("footer", newSiteBlock("footerText", 0), { settings })).toMatch(/^© \d{4} The 1600$/);
  expect(usualWords("section-abc", newPageBlock("pageTitle", 0), { settings, words: { pageTitle: "News" } })).toBe("News");
  // Every part with words in the code belongs to that page.
  for (const [kind, words] of Object.entries(PAGE_WORDS))
    for (const type of Object.keys(words)) expect(PAGE_BLOCKS[kind as PageKind].map(([t]) => t)).toContain(type);
});
