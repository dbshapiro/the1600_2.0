/**
 * Homepage layout JSON (stored in HomepageLayout.draft / .published and
 * HomepageSnapshot.layout). Positions use a 12-column grid: x/w in columns, y/h in row units (ROW_HEIGHT px each).
 *
 * This file is imported by both server and client code, so keep it free of
 * server-only imports.
 */
import type { Colors } from "./colors";
import type { Mark } from "./rich";
import type { TextStyle } from "./text-style";

export const GRID_COLUMNS = 12;
export const ROW_HEIGHT = 40; // px per grid row unit
/** Tallest a single block may be, in rows. */
export const MAX_BLOCK_ROWS = 200;
/** Most blocks one layout can hold; a bigger one can't be saved. */
export const MAX_BLOCKS = 500;
/** Longest a built-in part's own words can be, such as the tagline's. */
export const MAX_WORDS = 1000;
/** Longest a heading and a text block can be. */
export const MAX_HEADING = 200;
export const MAX_TEXT = 5000;

/**
 * Gap between grid items in px: [horizontal, vertical]. Vertical is 0 because
 * stacked cards get their spacing from their own padding plus a thin rule,
 * like a printed front page. The builder and the
 * public renderer (CSS grid `column-gap`/`row-gap`) both use these numbers, so
 * the two stay pixel-identical.
 */
export const GRID_GAP_X = 24;
export const GRID_GAP_Y = 0;

/**
 * Width in px of the homepage content area on a desktop screen (max-w-[1152px]
 * minus 16px padding on each side). The builder draws its canvas at exactly
 * this width (scaled down to fit the admin screen) so headlines wrap the same
 * way they will on the live site.
 */
export const CANVAS_WIDTH = 1120;

export type GridPos = { x: number; y: number; w: number; h: number };
/** What every block has. */
type BlockBase = GridPos & { colors?: Colors; textStyle?: TextStyle };

export type ArticleCardShow = {
  title: boolean;
  subtitle: boolean;
  byline: boolean;
  image: boolean;
  /** Small category label above the headline. Optional for older layouts (treated as true). */
  kicker?: boolean;
};

export type CardSize = "sm" | "md" | "lg" | "xl";
export type Align = "left" | "center" | "right";
export type ImagePosition = "top" | "left" | "right";

export type ArticleBlock = {
  id: string;
  type: "article";
  articleId: string;
  show: ArticleCardShow;
  /** Visual emphasis of the headline. */
  size?: CardSize;
  /** Where the image sits relative to the text. */
  imagePosition?: ImagePosition;
} & BlockBase;

export type HeadingBlock = {
  id: string;
  type: "heading";
  text: string;
  /** Optional link, e.g. to a category page. */
  href?: string;
  align?: Align;
} & BlockBase;

export type DividerStyle = "thin" | "thick" | "double";

export type DividerBlock = { id: string; type: "divider"; style?: DividerStyle } & BlockBase;

export type TextBlock = {
  id: string;
  type: "text";
  text: string;
  /** Which of its words are bold, links… */
  marks?: Mark[];
  align?: Align;
} & BlockBase;

/** Parts of the site itself, for the header and footer. What each shows is in SiteBlockContent. */
export type SiteBlockType = "logo" | "name" | "tagline" | "edition" | "menu" | "sections" | "footerText" | "adminLink";
export type SiteBlock = {
  id: string;
  type: SiteBlockType;
  align?: Align;
  /** For the logo and the site name. */
  size?: CardSize;
  /** Words to show instead of the usual ones (see wording.ts). */
  text?: string;
} & BlockBase;

/** Parts of an article, game, section, edition, writer or "not found" page. Which page has which is in designs.ts. */
export type PageBlockType =
  | "pageKicker"
  | "pageTitle"
  | "pageSummary"
  | "pagePicture"
  | "pageByline"
  | "pageEdition"
  | "pageBody"
  | "pageCitations"
  | "pageEmbed"
  | "pageField"
  | "pageMoreFields"
  | "pageSubsections"
  | "pageCount"
  | "pageList"
  | "pageHomeLink";
export type PageBlock = {
  id: string;
  type: PageBlockType;
  align?: Align;
  /** For the title and the summary. */
  size?: CardSize;
  /** For "pageField": the key of the custom article field it shows. */
  field?: string;
  /** Words to show instead of the usual ones (see wording.ts). */
  text?: string;
} & BlockBase;

export type HomepageBlock = ArticleBlock | HeadingBlock | DividerBlock | TextBlock | SiteBlock | PageBlock;

/** `colors` are for the whole page, header or footer. */
export type HomepageLayoutData = { blocks: HomepageBlock[]; colors?: Colors };

export const DEFAULT_SHOW: ArticleCardShow = { title: true, subtitle: true, byline: true, image: true, kicker: true };

export function parseLayout(json: unknown): HomepageLayoutData {
  if (json && typeof json === "object" && Array.isArray((json as HomepageLayoutData).blocks)) {
    return json as HomepageLayoutData;
  }
  return { blocks: [] };
}

/**
 * The slice of an article a homepage card needs. Plain JSON (dates as ISO
 * strings) so it can be passed from server components to client components.
 */
export type CardArticle = {
  id: string;
  slug: string;
  /** Public URL, e.g. /winter-2025/article/scaling-up (built by src/lib/urls.ts). */
  href: string;
  title: string;
  subtitle: string;
  image: { url: string; alt: string; width: number | null; height: number | null } | null;
  writers: { name: string; slug: string }[];
  category: { name: string; slug: string } | null;
  edition: { id: string; label: string } | null;
  publishedAt: string | null;
};

export type CardMap = Record<string, CardArticle>;
