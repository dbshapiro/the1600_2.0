import { isPageBlock } from "./designs";
import { columnStep, fitHeights } from "./grid";
import { lineHeight } from "./text-style";
import {
  CANVAS_WIDTH,
  GRID_GAP_X,
  ROW_HEIGHT,
  type ArticleBlock,
  type CardArticle,
  type CardMap,
  type CardSize,
  type HomepageBlock,
} from "./types";

/**
 * How tall stories should be. The editor measures the real text in the browser;
 * the server can't, so it estimates (see fitByEstimate). No database or React
 * code here.
 */

/** Blocks that are always exactly as tall as what's in them: text, parts of a page, and stories showing no photo. */
export function fitsText(b: HomepageBlock, cards: CardMap): boolean {
  if (b.type !== "article") return b.type === "text" || isPageBlock(b);
  const card = cards[b.articleId];
  return !!card && !(b.show.image && card.image);
}

const px = (columns: number) => columns * columnStep(CANVAS_WIDTH) - GRID_GAP_X;

/** A starting height for a story whose photo was just switched on, given it was as tall as its text. */
export function heightWithPhoto(b: ArticleBlock): number {
  const side = (b.imagePosition ?? "top") !== "top";
  // About 3:2, but no taller than 10 rows so wide stories don't fill the screen.
  const photo = Math.min(10, Math.round(px(side ? b.w / 2 : b.w) / 1.5 / ROW_HEIGHT));
  return side ? Math.max(b.h, photo) : b.h + photo;
}

/** Font size and line height in px at desktop width, matching the classes in ArticleCard. */
const HEADLINE: Record<CardSize, [number, number]> = { sm: [18, 24.75], md: [24, 30], lg: [30, 37.5], xl: [44, 47.5] };
const DEK: Record<CardSize, [number, number]> = { sm: [14, 19.25], md: [15.2, 20.9], lg: [18, 24.75], xl: [20, 27.5] };
const SMALL: [number, number] = [11.2, 16.8];

/**
 * How many rows a text-only story probably needs, going by average letter
 * widths. Letters differ between fonts, so it can be a row out. Too low is
 * harmless (rows on the public page stretch to fit their text); too high leaves
 * a row of blank space, so the averages lean low.
 */
export function estimateRows(b: ArticleBlock, card: CardArticle): number {
  const size = b.size ?? "md";
  // `em` is the average letter width as a share of the font size.
  const height = (text: string, [font, line]: [number, number], em: number) =>
    Math.ceil((text.length * font * em) / px(b.w)) * line;
  const own = b.textStyle?.size;
  const headline: [number, number] = own ? [own, own * lineHeight(own)] : HEADLINE[size];
  const parts = [
    (b.show.kicker ?? true) && card.category ? height(card.category.name, SMALL, 0.7) : 0,
    b.show.title ? height(card.title, headline, 0.47) : 0,
    b.show.subtitle ? height(card.subtitle, DEK[size], 0.43) : 0,
    b.show.byline && card.writers.length ? height(`By ${card.writers.map((w) => w.name).join(", ")}`, SMALL, 0.7) : 0,
  ].filter(Boolean);
  const total = parts.reduce((sum, h) => sum + h, 0) + Math.max(0, parts.length - 1) * 6 + 24;
  return Math.ceil(total / ROW_HEIGHT);
}

/**
 * Shrink text-only stories without measuring them, for pages built on the
 * server. `onlyLoose` leaves alone any story whose height is believable for
 * its text, so a layout fitted in the editor keeps its exact cells. What's
 * left is stories sized for a photo they no longer have, or published before
 * the editor fitted stories to their text.
 */
export function fitByEstimate(blocks: HomepageBlock[], cards: CardMap, { onlyLoose = false } = {}): HomepageBlock[] {
  const heights: Record<string, number> = {};
  for (const b of blocks) {
    if (b.type !== "article" || !fitsText(b, cards)) continue;
    const rows = estimateRows(b, cards[b.articleId]);
    if (!onlyLoose || b.h > rows * 1.5 + 1) heights[b.id] = rows;
  }
  return fitHeights(blocks, heights);
}
