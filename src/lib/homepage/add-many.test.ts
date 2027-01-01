import { expect, it } from "vitest";
import { planAdd } from "./add-many";
import { MAX_BLOCKS, type CardArticle } from "./types";

const cards = (...ids: string[]) => ids.map((id) => ({ id }) as CardArticle);
const many = (n: number) => cards(...Array.from({ length: n }, (_, i) => `n${i}`));
const ids = (list: CardArticle[]) => list.map((c) => c.id);
const page = { blockCount: 3, onPage: new Set(["a", "b"]) };

it("skips stories already on the page and keeps the order", () => {
  const plan = planAdd(cards("c", "a", "d"), page, { replace: false, skipExisting: true });
  expect(ids(plan.toAdd)).toEqual(["c", "d"]);
  expect(plan.skipped).toBe(1);
});

it("adds them again when asked to", () => {
  const plan = planAdd(cards("c", "a"), page, { replace: false, skipExisting: false });
  expect(ids(plan.toAdd)).toEqual(["c", "a"]);
  expect(plan.skipped).toBe(0);
});

it("skips nothing when replacing, because the page is emptied first", () => {
  const plan = planAdd(cards("a", "b"), page, { replace: true, skipExisting: true });
  expect(ids(plan.toAdd)).toEqual(["a", "b"]);
});

it("notices when the page would be too big to save", () => {
  const add = { replace: false, skipExisting: true };
  expect(planAdd(many(MAX_BLOCKS - 3), page, add).tooMany).toBe(false);
  expect(planAdd(many(MAX_BLOCKS - 2), page, add).tooMany).toBe(true);
  // The 3 blocks there now don't count when they're about to be replaced.
  expect(planAdd(many(MAX_BLOCKS), page, { ...add, replace: true }).tooMany).toBe(false);
});
