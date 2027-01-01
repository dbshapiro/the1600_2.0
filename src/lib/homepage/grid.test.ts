import { describe, expect, it } from "vitest";
import { closeGaps, drop, fitHeights, overlaps, place, removeBlock, roomAt, snapMove, snapResize } from "./grid";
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

  it("swaps stories that fit their text even when their heights differ", () => {
    const uneven = [b("a", 0, 0, 4, 4), b("b", 4, 0, 4, 6), b("d", 0, 6, 12, 3)];
    const across = drop(uneven, "a", b("a", 5, 1, 4, 4), new Set(["a", "b"]));
    expect(["a", "b", "d"].map((id) => at(across, id))).toEqual([[4, 0, 4, 4], [0, 0, 4, 6], [0, 6, 12, 3]]);
    const stack = [b("a", 0, 0, 4, 4), b("b", 0, 4, 4, 6), b("d", 0, 10, 4, 3)];
    const down = drop(stack, "a", b("a", 0, 5, 4, 4), new Set(["a", "b"]));
    expect(["a", "b", "d"].map((id) => at(down, id))).toEqual([[0, 6, 4, 4], [0, 0, 4, 6], [0, 10, 4, 3]]);
    // Without that, a different height means it pushes.
    expect(at(drop(uneven, "a", b("a", 5, 1, 4, 4)), "a")).toEqual([5, 1, 4, 4]);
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
  it("removing a block closes only the rows it alone was using", () => {
    expect(at(removeBlock(page, "a"), "d")).toEqual([0, 9, 4, 6]);
    expect(at(removeBlock([b("h", 0, 0, 12, 1), ...page.map((p) => ({ ...p, y: p.y + 3 }))], "h"), "a")).toEqual([0, 2, 4, 9]);
  });

  it("closeGaps floats blocks up", () => {
    expect(at(closeGaps([b("a", 0, 3, 6, 2), b("b", 6, 9, 6, 2), b("c", 0, 8, 12, 1)]), "c")).toEqual([0, 2, 12, 1]);
  });
});

describe("fitting heights", () => {
  // A lead with two stories stacked beside it, then a row of three.
  const front = [b("lead", 0, 0, 8, 14), b("s1", 8, 0, 4, 5), b("s2", 8, 5, 4, 9), b("a", 0, 14, 4, 6), b("b", 4, 14, 4, 6), b("c", 8, 14, 4, 6)];

  it("closes up below, keeping rows lined up", () => {
    const out = fitHeights(front, { lead: 5, s1: 4, s2: 3, a: 4 });
    expect(front.map((f) => at(out, f.id))).toEqual([[0, 0, 8, 5], [8, 0, 4, 4], [8, 4, 4, 3], [0, 7, 4, 4], [4, 7, 4, 6], [8, 7, 4, 6]]);
  });

  it("lets a later change close up further, even where the row isn't touching", () => {
    const fitted = fitHeights(front, { lead: 5, s1: 4, s2: 3 });
    expect(at(fitHeights(fitted, { s2: 2 }), "a")).toEqual([0, 6, 4, 6]);
    // The lead has room to spare, so growing into it moves nothing.
    expect(at(fitHeights(fitted, { lead: 7 }), "a")).toEqual([0, 7, 4, 6]);
  });

  it("moves the rows below down together when a story grows", () => {
    const out = fitHeights(page, { a: 11, b: 10 });
    expect(at(out, "d")).toEqual([0, 11, 4, 6]);
    expect(at(out, "e")).toEqual([4, 11, 8, 6]);
  });

  it("keeps blank space left on purpose, above and between", () => {
    const gappy = [b("a", 0, 2, 12, 9), b("b", 0, 14, 12, 6)];
    expect(at(fitHeights(gappy, { a: 4 }), "a")).toEqual([0, 2, 12, 4]);
    expect(at(fitHeights(gappy, { a: 4 }), "b")).toEqual([0, 9, 12, 6]);
    expect(fitHeights(fitHeights(gappy, { a: 4 }), { a: 9 })).toEqual(gappy);
  });

  it("isn't held back by a block in the row with nothing above it", () => {
    const out = fitHeights([b("a", 0, 0, 4, 9), b("b", 0, 9, 4, 6), b("c", 8, 9, 4, 6)], { a: 4 });
    expect(at(out, "b")).toEqual([0, 4, 4, 6]);
    expect(at(out, "c")).toEqual([8, 4, 4, 6]);
  });

  it("only pushes on contact when a block was already made taller", () => {
    const below = (h: number) => at(fitHeights([b("a", 0, 0, 4, h), b("b", 0, 6, 4, 4)], {}), "b");
    expect(below(4)).toEqual([0, 6, 4, 4]);
    expect(below(9)).toEqual([0, 9, 4, 4]);
  });

  it("returns the same blocks when nothing changes", () => {
    expect(fitHeights(front, { lead: 14 }).every((o, i) => o === front[i])).toBe(true);
  });

  it("never overlaps, whatever the layout and heights", () => {
    let seed = 1;
    const rand = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let run = 0; run < 300; run++) {
      let blocks: ReturnType<typeof b>[] = [];
      for (let i = 0; i < 12; i++) {
        const w = 1 + rand(12);
        const next = b(`${i}`, rand(13 - w), rand(30), w, 1 + rand(9));
        blocks = place([...blocks, next], next.id, next);
      }
      const out = fitHeights(blocks, Object.fromEntries(blocks.map((o) => [o.id, 1 + rand(12)])));
      expect(out.some((p, i) => out.some((q, j) => i < j && overlaps(p, q)))).toBe(false);
    }
  });
});

it("finds room for new text around an empty cell", () => {
  const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
  expect(roomAt([], 2, 5, 4)).toEqual(at(2, 5, 4, 1));
  expect(roomAt([], 11, 0, 4)).toEqual(at(8, 0, 4, 1)); // the right edge: grows left
  expect(roomAt([at(4, 0, 4, 2), at(0, 0, 2, 2)], 3, 1, 4)).toEqual(at(2, 1, 2, 1)); // only the gap between two blocks
  expect(roomAt([at(4, 0, 4, 2)], 5, 1, 4)).toBeNull();
});
