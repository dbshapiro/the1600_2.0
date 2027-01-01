/** Where a pop-out is. No width or height means it fits its contents. */
export type Box = { left: number; top: number; width?: number; height?: number };
type Size = { width: number; height: number };

export const MIN: Size = { width: 320, height: 220 };
const between = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));

/** Keep a box of this size inside the browser window, so its title bar can always be reached. */
export const keepInside = (box: Box, size: Size, view: Size): Box => ({
  ...box,
  left: between(box.left, 0, Math.max(0, view.width - size.width)),
  top: between(box.top, 0, Math.max(0, view.height - size.height)),
});

/** What's being dragged: the whole window, or some of its edges. */
export type Grab = "move" | { x?: "left" | "right"; y?: "bottom" };

/** The box after dragging by (dx, dy). `from` is where it was when the drag began, and `sized` is whether it already had a set size. */
export function dragBox(from: Required<Box>, grab: Grab, dx: number, dy: number, view: Size, sized: Pick<Box, "width" | "height">): Box {
  if (grab === "move") return keepInside({ left: from.left + dx, top: from.top + dy, ...sized }, from, view);
  const box: Box = { left: from.left, top: from.top, ...sized };
  const right = from.left + from.width;
  if (grab.x === "right") box.width = between(from.width + dx, MIN.width, view.width - from.left);
  if (grab.x === "left") {
    box.left = between(from.left + dx, 0, right - MIN.width);
    box.width = right - box.left; // the right edge stays where it is
  }
  if (grab.y) box.height = between(from.height + dy, MIN.height, view.height - from.top);
  return box;
}
