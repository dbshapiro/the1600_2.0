import { verticalCompactor } from "react-grid-layout/core";
import {
  DEFAULT_SHOW,
  GRID_COLUMNS,
  type ArticleBlock,
  type DividerBlock,
  type GridPos,
  type HeadingBlock,
  type HomepageBlock,
  type TextBlock,
} from "./types";

/**
 * Pure layout helpers shared by the builder (client) and the public renderer
 * (server). No database or React code here, so they're easy to unit test.
 */

export type ArrangeItem = { articleId: string; hasImage: boolean };

/** Short random id for a block. Not security-sensitive; just unique within a layout. */
export function newBlockId(): string {
  return `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** First empty row below every block (0 for an empty layout). */
export function layoutBottom(blocks: readonly GridPos[]): number {
  return blocks.reduce((max, b) => Math.max(max, b.y + b.h), 0);
}

/**
 * Put the best lead-story candidate first: the first article that has an
 * image (a front page lead without a photo looks bare). Everything else keeps
 * its original order.
 */
export function frontPageOrder<T extends { hasImage: boolean }>(items: readonly T[]): T[] {
  const lead = items.findIndex((i) => i.hasImage);
  if (lead <= 0) return [...items];
  return [items[lead], ...items.slice(0, lead), ...items.slice(lead + 1)];
}

/** Row heights (in grid units) chosen so typical cards fit without clipping. */
const SIDE_H = { image: 9, text: 5 };
const GRID_H = { image: 9, text: 6 };
const LEAD_MIN_H = 14;

/**
 * Arrange articles in a classic newspaper pattern, starting at row `startY`:
 *  - 1st article: lead story, 8 columns wide, extra-large headline with image
 *  - 2nd + 3rd:   stacked in the 4 columns beside the lead
 *  - the rest:    a 3-across grid (4 columns each), rows of equal height
 * One article alone spans the full width with the image beside the text;
 * two articles split 8 + 4.
 */
export function autoArrange(
  items: readonly ArrangeItem[],
  startY = 0,
  makeId: () => string = newBlockId,
): ArticleBlock[] {
  const card = (
    item: ArrangeItem,
    pos: GridPos,
    size: ArticleBlock["size"],
    imagePosition: ArticleBlock["imagePosition"] = "top",
  ): ArticleBlock => ({
    id: makeId(),
    type: "article",
    articleId: item.articleId,
    show: { ...DEFAULT_SHOW },
    size,
    imagePosition,
    ...pos,
  });

  if (items.length === 0) return [];
  if (items.length === 1) {
    return [card(items[0], { x: 0, y: startY, w: GRID_COLUMNS, h: 10 }, "xl", "right")];
  }

  const [lead, ...rest] = items;
  const side = rest.slice(0, 2);
  const grid = rest.slice(2);
  const blocks: ArticleBlock[] = [];

  if (side.length === 1) {
    const h = LEAD_MIN_H;
    blocks.push(card(lead, { x: 0, y: startY, w: 8, h }, "xl"));
    blocks.push(card(side[0], { x: 8, y: startY, w: 4, h }, "lg"));
  } else {
    const sideHeights = side.map((s) => (s.hasImage ? SIDE_H.image : SIDE_H.text));
    const sideTotal = sideHeights[0] + sideHeights[1];
    const leadH = Math.max(LEAD_MIN_H, sideTotal);
    // Stretch the bottom side card so the column lines up with the lead.
    sideHeights[1] += leadH - sideTotal;
    blocks.push(card(lead, { x: 0, y: startY, w: 8, h: leadH }, "xl"));
    blocks.push(card(side[0], { x: 8, y: startY, w: 4, h: sideHeights[0] }, "md"));
    blocks.push(card(side[1], { x: 8, y: startY + sideHeights[0], w: 4, h: sideHeights[1] }, "md"));
  }

  let y = layoutBottom(blocks);
  for (let i = 0; i < grid.length; i += 3) {
    const row = grid.slice(i, i + 3);
    const h = Math.max(...row.map((r) => (r.hasImage ? GRID_H.image : GRID_H.text)));
    row.forEach((item, col) => blocks.push(card(item, { x: col * 4, y, w: 4, h }, "md")));
    y += h;
  }
  return blocks;
}

export function newHeading(y: number, makeId = newBlockId): HeadingBlock {
  return { id: makeId(), type: "heading", text: "Section heading", x: 0, y, w: GRID_COLUMNS, h: 1 };
}

export function newDivider(y: number, makeId = newBlockId): DividerBlock {
  return { id: makeId(), type: "divider", style: "thin", x: 0, y, w: GRID_COLUMNS, h: 1 };
}

export function newText(y: number, makeId = newBlockId): TextBlock {
  return { id: makeId(), type: "text", text: "Write something here…", x: 0, y, w: 4, h: 3 };
}

export function newArticleBlock(item: ArrangeItem, y: number, makeId = newBlockId): ArticleBlock {
  return {
    id: makeId(),
    type: "article",
    articleId: item.articleId,
    show: { ...DEFAULT_SHOW },
    size: "md",
    imagePosition: "top",
    x: 0,
    y,
    w: 4,
    h: item.hasImage ? GRID_H.image : GRID_H.text,
  };
}

/**
 * Same vertical compaction react-grid-layout applies in the builder: every
 * block floats up until it hits another. Used by the public renderer after it
 * drops blocks whose article is no longer published, so no holes are left.
 */
export function compactBlocks<T extends HomepageBlock>(blocks: readonly T[]): T[] {
  const compacted = verticalCompactor.compact(
    blocks.map((b) => ({ i: b.id, x: b.x, y: b.y, w: b.w, h: b.h })),
    GRID_COLUMNS,
  );
  const pos = new Map(compacted.map((l) => [l.i, l]));
  return blocks.map((b) => {
    const p = pos.get(b.id);
    return p ? { ...b, x: p.x, y: p.y, w: p.w, h: p.h } : b;
  });
}

/** Reading order for the stacked mobile view: top to bottom, then left to right. */
export function readingOrder<T extends GridPos>(blocks: readonly T[]): T[] {
  return [...blocks].sort((a, b) => a.y - b.y || a.x - b.x);
}

export type BlockRules = { left: boolean; top: boolean };

/** Blocks that get newspaper-style hairline rules drawn around them. */
const ruled = (b: HomepageBlock) => b.type === "article" || b.type === "text";

/**
 * Decide where to draw thin column rules (like a printed paper):
 *  - a vertical rule on the left when a story sits directly to the left
 *  - a horizontal rule on top when a story sits directly above
 * Headings and dividers draw their own lines, so they don't trigger rules.
 */
export function computeRules(blocks: readonly HomepageBlock[]): Record<string, BlockRules> {
  const out: Record<string, BlockRules> = {};
  for (const b of blocks) {
    if (!ruled(b)) {
      out[b.id] = { left: false, top: false };
      continue;
    }
    const others = blocks.filter((o) => o.id !== b.id && ruled(o));
    const left = others.some((o) => o.x + o.w === b.x && o.y < b.y + b.h && b.y < o.y + o.h);
    const top = others.some((o) => o.y + o.h === b.y && o.x < b.x + b.w && b.x < o.x + o.w);
    out[b.id] = { left, top };
  }
  return out;
}
