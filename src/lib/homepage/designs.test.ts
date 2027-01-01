import { expect, it } from "vitest";
import { newArticleBlock } from "./arrange";
import { DESIGNS, mayHold, newSiteBlock, roleForDesign, SITE_BLOCK_TYPES, starterBlocks } from "./designs";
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
