import { expect, it } from "vitest";
import { flow, type Band } from "./flow";

const b = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });
/** "a / b | c": "/" goes down the page and "|" across it. */
const draw = (bands: Band<{ id: string }>[]): string =>
  bands
    .map((r) => r.columns.map((c) => ("block" in c ? c.block.id : "bands" in c ? `(${draw(c.bands)})` : `{${c.tangled.map((t) => t.id).join("")}}`)).join(" | "))
    .join(" / ");

it("stacks blocks, keeping blank rows left between them", () => {
  const bands = flow([b("b", 0, 5, 12, 1), b("a", 2, 1, 8, 2)]);
  expect(draw(bands)).toBe("a / b");
  expect(bands.map((r) => r.gap)).toEqual([1, 2]);
  expect(flow([])).toEqual([]);
});

it("keeps a sidebar together beside a long text", () => {
  const bands = flow([b("title", 0, 0, 12, 2), b("text", 0, 2, 8, 12), b("photo", 8, 3, 4, 4), b("note", 8, 8, 4, 1), b("end", 0, 14, 12, 1)]);
  expect(draw(bands)).toBe("title / text | (photo / note) / end");
  const side = bands[1].columns[1];
  expect(side).toMatchObject({ x: 8, w: 4, top: 1 });
  expect("bands" in side && side.bands.map((r) => r.gap)).toEqual([0, 1]);
});

it("gives up cutting only where blocks interlock", () => {
  const pinwheel = [b("a", 0, 1, 8, 2), b("b", 8, 1, 4, 4), b("c", 4, 5, 8, 2), b("d", 0, 3, 4, 4), b("e", 4, 3, 4, 2)];
  expect(draw(flow([b("top", 0, 0, 12, 1), ...pinwheel]))).toBe("top / ({abdec})");
  expect(draw(flow(pinwheel))).toBe("{abdec}");
});
