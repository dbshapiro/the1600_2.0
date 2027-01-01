import { isPageBlock, isSiteBlock, ownerOf, pageKindOf, type DesignId, type PageKind } from "./designs";
import type { HomepageBlock, PageBlockType } from "./types";

/**
 * Words that can be changed in the site editor by typing over them. A block's
 * own words are in its `text`; without any, it shows the usual ones. (Headings
 * and text blocks are all their own words, so they aren't in here.)
 *
 * What belongs to an article, writer, edition… isn't changed here, because one
 * design is used for all of them. wordsFrom() says where that's done instead.
 *
 * Used by the server and the browser, so no server-only imports.
 */

/** The usual words that are written in the code, not stored anywhere. */
export const PAGE_WORDS = {
  edition: { pageKicker: "The Print Edition" },
  notFound: {
    pageKicker: "404",
    pageTitle: "Page not found",
    pageSummary: "The story you’re looking for may have moved or hasn’t been published yet.",
    pageHomeLink: "Back to the front page",
  },
} as const;
export const ADMIN_LINK = "Admin";

type Words = Partial<Record<PageBlockType, string>>;
/** What the editor knows about the site and the page it's showing. */
export type WordingInfo = {
  settings: { siteName: string; tagline: string; footerText: string; logo: unknown };
  /** One section's name and description, when designing a page for just that section. */
  words?: Words;
};

/** Whether a design may have its own words for this block. The server checks this on every save. */
export function canReword(design: DesignId, { type }: HomepageBlock): boolean {
  if (design === "header" || design === "footer") return ["logo", "name", "tagline", "footerText", "adminLink"].includes(type);
  if (ownerOf(design)?.kind === "section") return type === "pageTitle" || type === "pageSummary";
  return type in (PAGE_WORDS[design as keyof typeof PAGE_WORDS] ?? {});
}

export const usualFooter = (s: { siteName: string; footerText: string }) => s.footerText || `© ${new Date().getFullYear()} ${s.siteName}`;

/** What a block says without words of its own ("" if nothing), or null if its words can't be changed here. */
export function usualWords(design: DesignId, block: HomepageBlock, { settings, words }: WordingInfo): string | null {
  if (!canReword(design, block)) return null;
  switch (block.type) {
    case "logo":
      return settings.logo ? null : settings.siteName; // a picture has no words
    case "name":
      return settings.siteName;
    case "tagline":
      return settings.tagline;
    case "footerText":
      return usualFooter(settings);
    case "adminLink":
      return ADMIN_LINK;
  }
  const fixed: Words = PAGE_WORDS[design as keyof typeof PAGE_WORDS] ?? {};
  return (words ?? fixed)[block.type as PageBlockType] ?? "";
}

/** These can be more than one line. */
export const isMultiline = (b: HomepageBlock) => b.type === "footerText" || b.type === "pageSummary";

const BY_KIND: Partial<Record<PageKind, { types: PageBlockType[]; label: string; href: string }>> = {
  section: { types: ["pageKicker", "pageTitle", "pageSummary", "pageSubsections"], label: "Categories", href: "/admin/categories" },
  edition: { types: ["pageTitle"], label: "Editions", href: "/admin/editions" },
  writer: { types: ["pageTitle", "pageSummary", "pagePicture"], label: "Writers", href: "/admin/writers" },
};

/** Where to change what a block shows, for blocks that can't be typed in. */
export function wordsFrom(design: DesignId, block: HomepageBlock): { label: string; href?: string } | null {
  if (isSiteBlock(block)) {
    if (block.type === "menu" || block.type === "sections") return { label: "Edit in Categories", href: "/admin/categories" };
    if (block.type === "edition") return { label: "Edit in Editions", href: "/admin/editions" };
    return block.type === "logo" ? { label: "Edit in Appearance", href: "/admin/appearance" } : null;
  }
  const kind = pageKindOf(design);
  if (!kind || !isPageBlock(block)) return null;
  if (kind === "article" || kind === "game") return { label: ownerOf(design) ? "Edit in the article itself" : `Comes from each ${kind}` };
  const from = BY_KIND[kind];
  return from?.types.includes(block.type) ? { label: `Edit in ${from.label}`, href: from.href } : null;
}
