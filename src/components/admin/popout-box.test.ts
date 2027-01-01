import { expect, it } from "vitest";
import { dragBox, keepInside, MIN } from "./popout-box";

const view = { width: 1000, height: 800 };
const from = { left: 300, top: 200, width: 400, height: 300 };

it("moves, keeps its size, and stays inside the browser window", () => {
  expect(dragBox(from, "move", 50, -20, view, {})).toEqual({ left: 350, top: 180 });
  expect(dragBox(from, "move", 5000, 5000, view, { width: 400 })).toEqual({ left: 600, top: 500, width: 400 });
  expect(dragBox(from, "move", -5000, -5000, view, {})).toEqual({ left: 0, top: 0 });
});

it("resizes only the edges being dragged", () => {
  expect(dragBox(from, { x: "right" }, 50, 99, view, {})).toEqual({ left: 300, top: 200, width: 450 });
  expect(dragBox(from, { y: "bottom" }, 99, 50, view, { width: 400 })).toEqual({ left: 300, top: 200, width: 400, height: 350 });
  expect(dragBox(from, { x: "left" }, -50, 0, view, {})).toEqual({ left: 250, top: 200, width: 450 });
});

it("stops at the smallest size and at the edges of the browser window", () => {
  expect(dragBox(from, { x: "right", y: "bottom" }, -999, -999, view, {})).toMatchObject(MIN);
  expect(dragBox(from, { x: "left" }, 999, 0, view, {})).toMatchObject({ left: 700 - MIN.width, width: MIN.width });
  expect(dragBox(from, { x: "right", y: "bottom" }, 9999, 9999, view, {})).toMatchObject({ width: 700, height: 600 });
  expect(dragBox(from, { x: "left" }, -9999, 0, view, {})).toMatchObject({ left: 0, width: 700 });
});

it("comes back into view when the browser window gets smaller", () => {
  expect(keepInside({ left: 600, top: 500 }, from, { width: 500, height: 250 })).toEqual({ left: 100, top: 0 });
});
