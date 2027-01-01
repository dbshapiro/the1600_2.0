import type { Role } from "@/generated/prisma/enums";
import { newBlockId } from "./arrange";
import type { HomepageBlock, SiteBlock, SiteBlockType } from "./types";

/**
 * What the site editor can design. Each is one row of HomepageLayout, under
 * this id. Until the header or footer has been published, visitors get the
 * original one, which is written in code (SiteHeaderView, SiteFooterView).
 *
 * Used by the server and the browser, so no server-only imports.
 */
export const DESIGNS = [
  { id: "home", label: "Homepage", noun: "homepage", needs: "EDIT" },
  { id: "header", label: "Header", noun: "header", needs: "SITE_EDIT" },
  { id: "footer", label: "Footer", noun: "footer", needs: "SITE_EDIT" },
] as const satisfies readonly { id: string; label: string; noun: string; needs: Role }[];

export type DesignId = (typeof DESIGNS)[number]["id"];

export const isDesignId = (id: unknown): id is DesignId => DESIGNS.some((d) => d.id === id);
export const designInfo = (id: DesignId) => DESIGNS.find((d) => d.id === id)!;
/** The role needed to edit a design. Anything unknown needs the higher one. */
export const roleForDesign = (id: unknown): Role => (isDesignId(id) ? designInfo(id).needs : "SITE_EDIT");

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

export function newSiteBlock(type: SiteBlockType, y: number, makeId = newBlockId): SiteBlock {
  const { h, size } = SITE_BLOCKS[type];
  return { id: makeId(), type, align: "center", ...(size && { size }), x: 0, y, w: 12, h };
}

/** Stories belong on the homepage, and the site's own parts in the header and footer. */
export const mayHold = (design: DesignId, b: HomepageBlock) => (design === "home" ? !isSiteBlock(b) : b.type !== "article");

/** Where designing starts: the original header or footer, as blocks. The homepage starts empty. */
export function starterBlocks(design: DesignId, { hasTagline }: { hasTagline: boolean }): HomepageBlock[] {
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
