import { readingOrder } from "./arrange";
import type { GridPos } from "./types";

/**
 * Turns a page design into rows and columns that stretch with their content.
 *
 * The homepage can sit on a fixed grid, because its editor shows the very
 * stories visitors will see. An article design is used for every article, and
 * one may be ten times as long as another. On a fixed grid, a long text would
 * pull apart whatever is beside it. So the page is cut straight across
 * wherever no block is in the way, each of those bands is cut into columns the
 * same way, and so on inside each column. Every block then takes the height of
 * what's in it, and what's below follows.
 *
 * Blank rows left on purpose stay, as `gap` and `top` (in grid rows).
 */
export type Band<T> = { gap: number; columns: Column<T>[] };
export type Column<T> = { x: number; w: number; top: number } & (
  | { block: T }
  | { bands: Band<T>[] }
  /** Blocks interlocked like a pinwheel, which can't be cut apart: these do go on a fixed grid. */
  | { tangled: T[] }
);

export function flow<T extends GridPos>(blocks: readonly T[], origin = 0): Band<T>[] {
  let bottom = origin;
  return cut(blocks, "y", "h").map((band) => {
    const top = Math.min(...band.map((b) => b.y));
    const gap = top - bottom;
    bottom = Math.max(...band.map((b) => b.y + b.h));
    return { gap, columns: cut(band, "x", "w").map((column) => toColumn(column, top, column.length === blocks.length)) };
  });
}

function toColumn<T extends GridPos>(blocks: T[], bandTop: number, uncut: boolean): Column<T> {
  const x = Math.min(...blocks.map((b) => b.x));
  const w = Math.max(...blocks.map((b) => b.x + b.w)) - x;
  const y = Math.min(...blocks.map((b) => b.y));
  const place = { x, w, top: y - bandTop };
  if (blocks.length === 1) return { ...place, block: blocks[0] };
  return uncut ? { ...place, tangled: readingOrder(blocks) } : { ...place, bands: flow(blocks, y) };
}

/** Groups blocks that overlap along one direction. */
function cut<T extends GridPos>(blocks: readonly T[], at: "x" | "y", size: "w" | "h"): T[][] {
  const groups: T[][] = [];
  let end = -1;
  for (const b of [...blocks].sort((a, c) => a[at] - c[at])) {
    if (b[at] >= end) groups.push([]);
    groups.at(-1)!.push(b);
    end = Math.max(end, b[at] + b[size]);
  }
  return groups;
}
