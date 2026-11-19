/**
 * Homepage layout JSON (stored in HomepageLayout.draft / .published and
 * HomepageSnapshot.layout). Positions use a 12-column grid compatible with
 * react-grid-layout: x/w in columns, y/h in row units (ROW_HEIGHT px each).
 */
export const GRID_COLUMNS = 12;
export const ROW_HEIGHT = 40; // px per grid row unit

export type GridPos = { x: number; y: number; w: number; h: number };

export type ArticleCardShow = {
  title: boolean;
  subtitle: boolean;
  byline: boolean;
  image: boolean;
};

export type ArticleBlock = {
  id: string;
  type: "article";
  articleId: string;
  show: ArticleCardShow;
  /** Visual emphasis of the headline. */
  size?: "sm" | "md" | "lg" | "xl";
  /** Where the image sits relative to the text. */
  imagePosition?: "top" | "left" | "right";
} & GridPos;

export type HeadingBlock = {
  id: string;
  type: "heading";
  text: string;
  /** Optional link, e.g. to a category page. */
  href?: string;
} & GridPos;

export type DividerBlock = { id: string; type: "divider" } & GridPos;

export type TextBlock = { id: string; type: "text"; text: string } & GridPos;

export type HomepageBlock = ArticleBlock | HeadingBlock | DividerBlock | TextBlock;

export type HomepageLayoutData = { blocks: HomepageBlock[] };

export const DEFAULT_SHOW: ArticleCardShow = { title: true, subtitle: true, byline: true, image: true };

export function parseLayout(json: unknown): HomepageLayoutData {
  if (json && typeof json === "object" && Array.isArray((json as HomepageLayoutData).blocks)) {
    return json as HomepageLayoutData;
  }
  return { blocks: [] };
}
