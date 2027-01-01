import { describe, expect, it } from "vitest";
import { articleFilterSchema, articleFilterWhere } from "./article-filter";

const all = { query: "", editionId: "", writerId: "", categoryId: "" };

describe("articleFilterWhere", () => {
  it("only ever finds published articles", () => {
    expect(articleFilterWhere(all)).toEqual({ status: "PUBLISHED" });
  });

  it("puts the search and every filter together, so an article must match all of them", () => {
    const where = articleFilterWhere({ query: "goats", editionId: "e1", writerId: "w1", categoryId: "c1" });
    expect(where).toMatchObject({ status: "PUBLISHED", editionId: "e1", writers: { some: { writerId: "w1" } } });
    expect(where.OR).toHaveLength(3); // title, subtitle or writer's name
  });

  it("counts a category's subcategories as part of it", () => {
    expect(articleFilterWhere({ ...all, categoryId: "c1" }).categories).toEqual({
      some: { OR: [{ categoryId: "c1" }, { category: { parentId: "c1" } }] },
    });
  });

  it("can find articles that have no edition", () => {
    expect(articleFilterWhere({ ...all, editionId: "none" }).editionId).toBeNull();
  });
});

describe("articleFilterSchema", () => {
  it("treats a search of only spaces as no search", () => {
    expect(articleFilterSchema.parse({ ...all, query: "   " })).toEqual(all);
  });

  it("refuses anything that isn't plain text, like a database condition", () => {
    expect(articleFilterSchema.safeParse({ ...all, writerId: { not: "" } }).success).toBe(false);
    expect(articleFilterSchema.safeParse({ ...all, query: "x".repeat(201) }).success).toBe(false);
    expect(articleFilterSchema.safeParse(undefined).success).toBe(false);
  });
});
