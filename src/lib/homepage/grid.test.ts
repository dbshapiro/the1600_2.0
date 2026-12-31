import { describe, expect, it } from "vitest";
import { closeGaps, drop, growTo, overlaps, place, removeBlock, snapMove, snapResize } from "./grid";
import { CANVAS_WIDTH, GRID_COLUMNS } from "./types";

const b = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });
const at = (blocks: { id: string; x: number; y: number; w: number; h: number }[], id: string) => {
  const { x, y, w, h } = blocks.find((o) => o.id === id)!;
  return [x, y, w, h];
};
const row = [b("a", 0, 0, 4, 9), b("b", 4, 0, 4, 9), b("c", 8, 0, 4, 9)];
const page = [...row, b("d", 0, 9, 4, 6), b("e", 4, 9, 8, 6)];

describe("snapping", () => {
  it("snaps to the nearest cell and stays on the page", () => {
    expect(snapMove(b("a", 0, 0, 4, 2), 95 * 2 + 30, 50, CANVAS_WIDTH)).toMatchObject({ x: 2, y: 1 });
    expect(snapMove(b("a", 0, 0, 4, 2), 5000, -500, CANVAS_WIDTH)).toMatchObject({ x: 8, y: 0 });
  });

  it("resizes from any edge, keeping the opposite one still", () => {
    const start = b("a", 4, 4, 4, 4);
    expect(snapResize(start, "nw", -96, -40, CANVAS_WIDTH)).toEqual({ x: 3, y: 3, w: 5, h: 5 });
    expect(snapResize(start, "w", 5000, 0, CANVAS_WIDTH, 2)).toEqual({ x: 6, y: 4, w: 2, h: 4 });
    expect(snapResize(start, "se", 5000, -5000, CANVAS_WIDTH)).toEqual({ x: 4, y: 4, w: 8, h: 1 });
  });
});

describe("placing blocks", () => {
  it("leaves a block where it's dropped, blank space and all", () => {
    expect(at(place(page, "d", b("d", 0, 20, 4, 6)), "d")).toEqual([0, 20, 4, 6]);
  });

  it("pushes only what's in the way", () => {
    const out = place(page, "d", b("d", 0, 5, 4, 6));
    expect(at(out, "d")).toEqual([0, 5, 4, 6]);
    expect(at(out, "a")).toEqual([0, 11, 4, 9]);
    expect(at(out, "b")).toEqual([4, 0, 4, 9]);
    expect(at(out, "e")).toEqual([4, 9, 8, 6]);
  });

  it("swaps blocks of the same size", () => {
    const out = drop(page, "a", b("a", 7, 1, 4, 9));
    expect(at(out, "a")).toEqual([8, 0, 4, 9]);
    expect(at(out, "c")).toEqual([0, 0, 4, 9]);
  });

  it("never overlaps, wherever anything is dropped", () => {
    for (const { id, w, h } of page)
      for (let x = 0; x <= GRID_COLUMNS - w; x++)
        for (let y = 0; y < 20; y++) {
          const out = drop(page, id, { x, y, w, h });
          expect(out.some((p, i) => out.some((q, j) => i < j && overlaps(p, q)))).toBe(false);
          expect(out.map((o) => o.id)).toEqual(page.map((o) => o.id));
        }
  });
});

describe("keeping the page tidy", () => {
  it("growing a story moves the rows below together", () => {
    const out = growTo(growTo(page, "a", 11), "b", 10);
    expect(at(out, "a")).toEqual([0, 0, 4, 11]);
    expect(at(out, "d")).toEqual([0, 11, 4, 6]);
    expect(at(out, "e")).toEqual([4, 11, 8, 6]);
  });

  it("removing a block closes only the rows it alone was using", () => {
    expect(at(removeBlock(page, "a"), "d")).toEqual([0, 9, 4, 6]);
    expect(at(removeBlock([b("h", 0, 0, 12, 1), ...page.map((p) => ({ ...p, y: p.y + 3 }))], "h"), "a")).toEqual([0, 2, 4, 9]);
  });

  it("closeGaps floats blocks up", () => {
    expect(at(closeGaps([b("a", 0, 3, 6, 2), b("b", 6, 9, 6, 2), b("c", 0, 8, 12, 1)]), "c")).toEqual([0, 2, 12, 1]);
  });
});
