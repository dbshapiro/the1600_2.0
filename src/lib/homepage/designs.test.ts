import { expect, it } from "vitest";
import { newArticleBlock } from "./arrange";
import { DESIGNS, isDesignId, mayHold, newPageBlock, newSiteBlock, ownerOf, PAGE_BLOCKS, pageKindOf, roleForDesign, SITE_BLOCK_TYPES, starterBlocks, type PageKind } from "./designs";
import { overlaps } from "./grid";
import { checkLayout, sanitizeLayout } from "./schema";

it("starts each design with blocks that can be saved and don't overlap", () => {
  for (const { id } of DESIGNS) {
    const blocks = starterBlocks(id, { hasTagline: true });
    expect(checkLayout({ blocks }, id)).toEqual({ ok: true, layout: { blocks } });
    for (const a of blocks) for (const b of blocks) if (a !== b) expect(overlaps(a, b)).toBe(false);
  }
  expect(starterBlocks("home", { hasTagline: true })).toEqual([]);
  expect(starterBlocks("header", { hasTagline: false }).map((b) => b.type)).toEqual(["edition", "logo", "menu"]);
});

it("knows every kind of site block when saving and loading", () => {
  const blocks = SITE_BLOCK_TYPES.map((t, i) => newSiteBlock(t, i * 5));
  expect(checkLayout({ blocks }, "footer").ok).toBe(true);
  expect(sanitizeLayout({ blocks }).blocks).toEqual(blocks);
});

it("keeps stories out of the header and site blocks out of the homepage", () => {
  const story = newArticleBlock({ articleId: "a", hasImage: false }, 0);
  const menu = newSiteBlock("menu", 0);
  expect([mayHold("home", story), mayHold("header", story)]).toEqual([true, false]);
  expect([mayHold("home", menu), mayHold("header", menu)]).toEqual([false, true]);
  expect(checkLayout({ blocks: [story] }, "header").ok).toBe(false);
  expect(checkLayout({ blocks: [menu] }).ok).toBe(false);
});

it("lets article editors design only the homepage", () => {
  expect(roleForDesign("home")).toBe("EDIT");
  for (const id of ["header", "footer", "nope", undefined, { id: "home" }]) expect(roleForDesign(id)).toBe("SITE_EDIT");
});

it("gives one article or section a design of its own", () => {
  expect(ownerOf("article-abc123")).toEqual({ kind: "article", itemId: "abc123" });
  expect([pageKindOf("article-abc123"), pageKindOf("section"), pageKindOf("home")]).toEqual(["article", "section", null]);
  // Article editors may design one article's page, but not every article's, nor a section's.
  expect(["article-abc123", "article", "section-abc123"].map(roleForDesign)).toEqual(["EDIT", "SITE_EDIT", "SITE_EDIT"]);
  for (const id of ["article-", "writer-abc", "article-a b", "article-a/b", "constructor", "article-" + "a".repeat(60)]) expect(isDesignId(id)).toBe(false);
});

it("keeps each page's parts on that kind of page", () => {
  for (const kind of Object.keys(PAGE_BLOCKS) as PageKind[])
    for (const [type] of PAGE_BLOCKS[kind]) expect(checkLayout({ blocks: [newPageBlock(type, 0)] }, kind).ok).toBe(true);
  const body = newPageBlock("pageBody", 0);
  expect([mayHold("game", body), mayHold("writer", body), mayHold("home", body), mayHold("header", body)]).toEqual([true, false, false, false]);
  const field = newPageBlock("pageField", 0, { field: "mood" });
  expect([mayHold("article", field), mayHold("article", newPageBlock("pageField", 0)), mayHold("section", field)]).toEqual([true, false, false]);
  expect(mayHold("article", newSiteBlock("menu", 0))).toBe(false);
});

it("starts an article design from the order set in Article fields", () => {
  const blocks = starterBlocks("article", { hasTagline: false, fields: ["categories", "title", "image", "imageCaption", "mood", "body"] });
  expect(blocks.map((b) => ("field" in b && b.field) || b.type)).toEqual(["pageKicker", "pageTitle", "pagePicture", "mood", "pageBody", "pageMoreFields"]);
  expect(checkLayout({ blocks }, "article").ok).toBe(true);
});
