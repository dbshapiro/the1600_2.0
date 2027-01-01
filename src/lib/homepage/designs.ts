import type { Role } from "@/generated/prisma/enums";
import { newBlockId } from "./arrange";
import type { HomepageBlock, PageBlock, PageBlockType, SiteBlock, SiteBlockType } from "./types";

/**
 * What the site editor can design. Each is one row of HomepageLayout, under
 * this id. Until a design has been published, visitors get the original page,
 * which is written in code (SiteHeaderView, SiteFooterView, ArticlePage…).
 *
 * The pages are templates: one design for every article, one for every section…
 * A single article or section can also have its own, under the id
 * "article-<article id>" or "section-<section id>", used instead of the shared one.
 *
 * Used by the server and the browser, so no server-only imports.
 */
export const DESIGNS = [
  { id: "home", label: "Homepage", noun: "homepage", needs: "EDIT" },
  { id: "header", label: "Header", noun: "header", needs: "SITE_EDIT" },
  { id: "footer", label: "Footer", noun: "footer", needs: "SITE_EDIT" },
  { id: "article", label: "Articles", noun: "article page", needs: "SITE_EDIT" },
  { id: "game", label: "Games", noun: "game page", needs: "SITE_EDIT" },
  { id: "section", label: "Sections", noun: "section page", needs: "SITE_EDIT" },
  { id: "edition", label: "Editions", noun: "edition page", needs: "SITE_EDIT" },
  { id: "writer", label: "Writers", noun: "writer page", needs: "SITE_EDIT" },
  { id: "notFound", label: "Not found", noun: "“page not found” page", needs: "SITE_EDIT" },
] as const satisfies readonly { id: string; label: string; noun: string; needs: Role }[];

type SharedId = (typeof DESIGNS)[number]["id"];
export type PageKind = Exclude<SharedId, "home" | "header" | "footer">;
/** What can have a design of its own. A game's is filed under "article", as games are articles. */
export type OwnKind = "article" | "section";
export type DesignId = SharedId | `${OwnKind}-${string}`;

const OWN = /^(article|section)-([A-Za-z0-9_]{1,50})$/;
export const ownDesignId = (kind: OwnKind, itemId: string) => `${kind}-${itemId}` as const;
/** For a design that's only for one article or section, which one. */
export function ownerOf(id: string): { kind: OwnKind; itemId: string } | null {
  const m = OWN.exec(id);
  return m && { kind: m[1] as OwnKind, itemId: m[2] };
}

export const isDesignId = (id: unknown): id is DesignId =>
  typeof id === "string" && (DESIGNS.some((d) => d.id === id) || OWN.test(id));

export function designInfo(id: DesignId): { label: string; noun: string; needs: Role } {
  const owner = ownerOf(id);
  if (!owner) return DESIGNS.find((d) => d.id === id)!;
  // One article's page is part of editing that article. A section's page is part of the site.
  return owner.kind === "article"
    ? { label: "One article", noun: "page", needs: "EDIT" }
    : { label: "One section", noun: "page", needs: "SITE_EDIT" };
}
/** The role needed to edit a design. Anything unknown needs the higher one. */
export const roleForDesign = (id: unknown): Role => (isDesignId(id) ? designInfo(id).needs : "SITE_EDIT");

/** Which kind of page a design is for, or null for the homepage, header and footer. */
export function pageKindOf(id: DesignId): PageKind | null {
  const kind = ownerOf(id)?.kind ?? id;
  return kind in PAGE_BLOCKS ? (kind as PageKind) : null;
}

/** Blocks that show something from the rest of the site, and how they start out. */
export const SITE_BLOCKS: Record<SiteBlockType, { label: string; h: number; size?: SiteBlock["size"] }> = {
  logo: { label: "Logo", h: 3, size: "lg" },
  name: { label: "Site name", h: 1, size: "sm" },
  tagline: { label: "Tagline", h: 1 },
  edition: { label: "Newest edition", h: 1 },
  menu: { label: "Section menu", h: 2 },
  sections: { label: "List of sections", h: 1 },
  footerText: { label: "Footer text", h: 1 },
  adminLink: { label: "Admin link", h: 1 },
};
export const SITE_BLOCK_TYPES = Object.keys(SITE_BLOCKS) as SiteBlockType[];
export const isSiteBlock = (b: HomepageBlock): b is SiteBlock => b.type in SITE_BLOCKS;

export const PAGE_BLOCK_TYPES = [
  "pageKicker", "pageTitle", "pageSummary", "pagePicture", "pageByline", "pageEdition", "pageBody", "pageCitations",
  "pageEmbed", "pageField", "pageMoreFields", "pageSubsections", "pageCount", "pageList", "pageHomeLink",
] as const satisfies readonly PageBlockType[];
export const isPageBlock = (b: HomepageBlock): b is PageBlock => (PAGE_BLOCK_TYPES as readonly string[]).includes(b.type);

type Part = [type: PageBlockType, label: string];
const ARTICLE_PARTS: Part[] = [
  ["pageKicker", "Section labels"],
  ["pageTitle", "Headline"],
  ["pageSummary", "Subtitle"],
  ["pageByline", "Writers and date"],
  ["pageEdition", "Edition"],
  ["pagePicture", "Photo and caption"],
  ["pageBody", "Article text"],
  ["pageEmbed", "Game or embed"],
  ["pageCitations", "Citations"],
  ["pageMoreFields", "All other fields"],
];
/** What each kind of page can show, in the order offered. Custom article fields are offered too ("pageField"). */
export const PAGE_BLOCKS: Record<PageKind, Part[]> = {
  article: ARTICLE_PARTS,
  game: ARTICLE_PARTS,
  section: [
    ["pageKicker", "Parent section"],
    ["pageTitle", "Section name"],
    ["pageSummary", "Description"],
    ["pageSubsections", "Subsections"],
    ["pageCount", "Number of articles"],
    ["pageList", "List of articles"],
  ],
  edition: [
    ["pageKicker", "“The Print Edition”"],
    ["pageTitle", "Edition name"],
    ["pageCount", "Number of articles"],
    ["pageList", "Articles by section"],
  ],
  writer: [
    ["pagePicture", "Photo"],
    ["pageTitle", "Name"],
    ["pageSummary", "Bio"],
    ["pageCount", "Number of articles"],
    ["pageList", "List of articles"],
  ],
  notFound: [
    ["pageKicker", "“404”"],
    ["pageTitle", "“Page not found”"],
    ["pageSummary", "Explanation"],
    ["pageHomeLink", "Link to the front page"],
  ],
};
/** Title and summary can be made bigger or smaller. */
export const hasSize = (b: HomepageBlock) => ["logo", "name", "pageTitle", "pageSummary"].includes(b.type);

/** A custom article field, as the editor needs it. */
export type FieldOption = { key: string; label: string };

export function pageBlockLabel(kind: PageKind | null, b: PageBlock, fields: readonly FieldOption[] = []) {
  if (b.type === "pageField") return fields.find((f) => f.key === b.field)?.label ?? "Deleted field";
  return (kind && PAGE_BLOCKS[kind].find(([type]) => type === b.type)?.[1]) ?? "Part of the page";
}

export function newSiteBlock(type: SiteBlockType, y: number, makeId = newBlockId): SiteBlock {
  const { h, size } = SITE_BLOCKS[type];
  return { id: makeId(), type, align: "center", ...(size && { size }), x: 0, y, w: 12, h };
}

/** Heights are only a start: the editor fits each part to what's in it. */
export function newPageBlock(type: PageBlockType, y: number, extra: Partial<PageBlock> = {}): PageBlock {
  return { id: newBlockId(), type, x: 2, y, w: 8, h: 1, ...extra };
}

/** Stories belong on the homepage, the site's own parts in the header and footer, and each page's parts on that page. */
export function mayHold(design: DesignId, b: HomepageBlock) {
  const kind = pageKindOf(design);
  if (isPageBlock(b)) {
    if (!kind) return false;
    if (b.type === "pageField") return !!b.field && (kind === "article" || kind === "game");
    return PAGE_BLOCKS[kind].some(([type]) => type === b.type);
  }
  if (kind) return b.type !== "article" && !isSiteBlock(b);
  return design === "home" ? !isSiteBlock(b) : b.type !== "article";
}

/** The built-in article fields, and the part of the page each one is. */
const FIELD_PARTS: Record<string, PageBlockType> = {
  title: "pageTitle", subtitle: "pageSummary", writers: "pageByline", edition: "pageEdition", image: "pagePicture",
  body: "pageBody", citations: "pageCitations", embedHtml: "pageEmbed",
};

export type StarterInfo = {
  hasTagline: boolean;
  /** Keys of the fields that show on article pages, in order. */
  fields?: readonly string[];
};

/** Where designing starts: the original page, as blocks. The homepage starts empty. */
export function starterBlocks(design: DesignId, { hasTagline, fields = Object.keys(FIELD_PARTS) }: StarterInfo): HomepageBlock[] {
  const kind = pageKindOf(design);
  if (kind) return starterPage(kind, fields);
  const types: SiteBlockType[] =
    design === "header"
      ? ["edition", "logo", ...(hasTagline ? (["tagline"] as const) : []), "menu"]
      : design === "footer"
        ? ["name", "sections", "footerText", "adminLink"]
        : [];
  let y = 0;
  return types.map((type) => {
    // Fixed ids, so the same starting point always compares as equal.
    const block = newSiteBlock(type, y, () => `${design}-${type}`);
    y += block.h;
    return block;
  });
}

function starterPage(kind: PageKind, fields: readonly string[]): HomepageBlock[] {
  const blocks: HomepageBlock[] = [];
  let y = 0;
  const add = (type: PageBlockType, { gap = 0, ...extra }: Partial<PageBlock> & { gap?: number } = {}) => {
    y += gap;
    const block = newPageBlock(type, y, { id: `${kind}-${type}${extra.field ? `-${blocks.length}` : ""}`, ...extra });
    blocks.push(block);
    y += block.h;
  };
  const line = () => blocks.push({ id: `${kind}-line`, type: "divider", style: "thick", x: 1, y: y++, w: 10, h: 1 });
  const wide = { x: 1, w: 10 };

  switch (kind) {
    case "article":
    case "game":
      add("pageKicker");
      for (const key of fields) {
        const type = FIELD_PARTS[key];
        if (!type) {
          // The caption and credit are part of the photo, and the section labels are at the top.
          if (!["imageCaption", "imageAttribution", "categories"].includes(key)) add("pageField", { field: key });
        } else if (type === "pageTitle") add(type, { size: "lg", h: 3 });
        else if (type === "pageSummary") add(type, { size: "lg" });
        else if (type === "pagePicture") add(type, { ...wide, h: 12 });
        else if (type === "pageEmbed") add(type, { ...wide, h: 12 });
        else if (type === "pageBody") add(type, { h: 12 });
        else add(type);
      }
      add("pageMoreFields");
      break;
    case "section":
      add("pageKicker", wide);
      add("pageTitle", { ...wide, size: "xl", h: 2 });
      add("pageSummary", { ...wide, size: "md" });
      add("pageSubsections", wide);
      line();
      add("pageList", { ...wide, h: 12 });
      break;
    case "edition":
      add("pageKicker", { ...wide, align: "center" });
      add("pageTitle", { ...wide, align: "center", size: "xl", h: 2 });
      add("pageCount", { ...wide, align: "center" });
      line();
      add("pageList", { ...wide, h: 12 });
      break;
    case "writer":
      blocks.push(newPageBlock("pagePicture", 0, { id: "writer-pagePicture", x: 1, w: 2, h: 4 }));
      add("pageTitle", { x: 3, w: 8, size: "lg", h: 2 });
      add("pageSummary", { x: 3, w: 8, size: "md" });
      add("pageCount", { x: 3, w: 8 });
      line();
      add("pageList", { ...wide, h: 12 });
      break;
    case "notFound":
      add("pageKicker", { align: "center", gap: 1 });
      add("pageTitle", { align: "center", size: "md", h: 2 });
      add("pageSummary", { align: "center", size: "md" });
      add("pageHomeLink", { align: "center", h: 2 });
  }
  return blocks;
}
