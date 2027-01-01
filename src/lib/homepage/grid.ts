import { GRID_COLUMNS, GRID_GAP_X, ROW_HEIGHT, type GridPos } from "./types";

/**
 * How blocks behave on the homepage editor's grid. Pure functions: each takes
 * the blocks and returns new ones, so the editor can show the result of a drag
 * before the mouse is released, and always work from where things started.
 *
 * The rules: a block stays exactly where it's dropped, blank space included.
 * Blocks never overlap; whatever is in the way moves down.
 */

type Placed = GridPos & { id: string };
/** Which edges are being dragged: "e" = right, "nw" = top and left… */
export type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Distance in px from the left of one column to the left of the next. */
export function columnStep(width: number) {
  return (width + GRID_GAP_X) / GRID_COLUMNS;
}

export function overlaps(a: GridPos, b: GridPos) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** The cell a dragged block snaps to, given how far the mouse has moved it in px. */
export function snapMove(start: GridPos, dx: number, dy: number, width: number): GridPos {
  return {
    ...start,
    x: clamp(start.x + Math.round(dx / columnStep(width)), 0, GRID_COLUMNS - start.w),
    y: Math.max(0, start.y + Math.round(dy / ROW_HEIGHT)),
  };
}

/** The same for dragging an edge or corner. The opposite edge stays put. */
export function snapResize(start: GridPos, edge: Edge, dx: number, dy: number, width: number, minW = 1): GridPos {
  const cols = Math.round(dx / columnStep(width));
  const rows = Math.round(dy / ROW_HEIGHT);
  let left = start.x;
  let right = start.x + start.w;
  let top = start.y;
  let bottom = start.y + start.h;
  if (edge.includes("w")) left = clamp(left + cols, 0, right - minW);
  if (edge.includes("e")) right = clamp(right + cols, left + minW, GRID_COLUMNS);
  if (edge.includes("n")) top = clamp(top + rows, 0, bottom - 1);
  if (edge.includes("s")) bottom = Math.max(top + 1, bottom + rows);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** The space around an empty cell for a new block up to `want` columns wide, or null if something is there. Grows to the right first. */
export function roomAt(blocks: readonly GridPos[], x: number, y: number, want: number): GridPos | null {
  const free = (pos: GridPos) => pos.x >= 0 && pos.x + pos.w <= GRID_COLUMNS && !blocks.some((b) => overlaps(b, pos));
  let room: GridPos = { x, y, w: 1, h: 1 };
  if (!free(room)) return null;
  while (room.w < want) {
    const wider = [{ ...room, w: room.w + 1 }, { ...room, x: room.x - 1, w: room.w + 1 }].find(free);
    if (!wider) break;
    room = wider;
  }
  return room;
}

/** Put a block somewhere, moving anything in the way down just far enough. */
export function place<T extends Placed>(blocks: readonly T[], id: string, pos: GridPos): T[] {
  const moved = blocks.find((b) => b.id === id);
  if (!moved) return [...blocks];
  const settled: T[] = [{ ...moved, x: pos.x, y: pos.y, w: pos.w, h: pos.h }];
  const rest = blocks.filter((b) => b.id !== id).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const b of rest) {
    let y = b.y;
    for (let hit; (hit = settled.find((s) => overlaps(s, { ...b, y }))); ) y = hit.y + hit.h;
    settled.push(y === b.y ? b : { ...b, y });
  }
  return inOrderOf(blocks, settled);
}

/**
 * Where a drag ends up. Dropping a block onto another of the same size swaps
 * the two; otherwise it's placed and pushes. Blocks in `fitted` are as tall as
 * their text, so between two of those only the width has to match.
 */
export function drop<T extends Placed>(blocks: readonly T[], id: string, pos: GridPos, fitted?: ReadonlySet<string>): T[] {
  const moved = blocks.find((b) => b.id === id);
  const cx = pos.x + pos.w / 2;
  const cy = pos.y + pos.h / 2;
  const under = blocks.find((b) => b.id !== id && cx > b.x && cx < b.x + b.w && cy > b.y && cy < b.y + b.h);
  if (moved && under && under.w === moved.w && (under.h === moved.h || (fitted?.has(id) && fitted.has(under.id)))) {
    // Trade places, height included, then give each its own height back.
    const traded = blocks.map((b) => {
      const to = b.id === id ? under : b.id === under.id ? moved : null;
      return to ? { ...b, x: to.x, y: to.y, h: to.h } : b;
    });
    return fitHeights(traded, { [id]: moved.h, [under.id]: under.h });
  }
  return place(blocks, id, pos);
}

/**
 * Give blocks new heights (in rows, by id) and close up or make room below.
 *
 * Works down the page one row of stories at a time, where a row is every block
 * starting on the same line. Each row keeps the distance it had from the lowest
 * block above it, so what was directly underneath follows, blank space left on
 * purpose stays the same size, and stories side by side stay lined up. Blocks
 * that already overlap are moved just clear of each other.
 */
export function fitHeights<T extends Placed>(blocks: readonly T[], heights: Readonly<Record<string, number>>): T[] {
  const settled: { was: T; now: T }[] = [];
  for (const top of [...new Set(blocks.map((b) => b.y))].sort((a, b) => a - b)) {
    const row = blocks.filter((b) => b.y === top);
    const above = settled.filter(({ was }) => row.some((b) => was.x < b.x + b.w && b.x < was.x + was.w));
    const lowest = (side: "was" | "now") => Math.max(...above.map((s) => s[side].y + s[side].h));
    const y = above.length ? lowest("now") + Math.max(0, top - lowest("was")) : top;
    for (const b of row) {
      const h = heights[b.id] ?? b.h;
      settled.push({ was: b, now: y === b.y && h === b.h ? b : { ...b, y, h } });
    }
  }
  return inOrderOf(blocks, settled.map((s) => s.now));
}

/** Remove a block, and any rows that only it was using. */
export function removeBlock<T extends Placed>(blocks: readonly T[], id: string): T[] {
  const gone = blocks.find((b) => b.id === id);
  const rest = blocks.filter((b) => b.id !== id);
  if (!gone) return rest;
  const empty: number[] = [];
  for (let y = gone.y; y < gone.y + gone.h; y++) if (!rest.some((b) => b.y <= y && y < b.y + b.h)) empty.push(y);
  return rest.map((b) => {
    const up = empty.filter((y) => y < b.y).length;
    return up ? { ...b, y: b.y - up } : b;
  });
}

/** Float every block up until it meets another, leaving no gaps above anything. */
export function closeGaps<T extends Placed>(blocks: readonly T[]): T[] {
  const settled: T[] = [];
  for (const b of [...blocks].sort((a, c) => a.y - c.y || a.x - c.x)) {
    const above = settled.filter((s) => s.x < b.x + b.w && b.x < s.x + s.w);
    const y = above.reduce((max, s) => Math.max(max, s.y + s.h), 0);
    settled.push(y === b.y ? b : { ...b, y });
  }
  return inOrderOf(blocks, settled);
}

function inOrderOf<T extends Placed>(order: readonly T[], blocks: readonly T[]): T[] {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  return order.map((b) => byId.get(b.id)!);
}
