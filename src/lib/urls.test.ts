import { describe, expect, it } from "vitest";
import { articlePath, articlePathFor } from "./urls";

describe("article URLs", () => {
  it("puts the edition first when there is one", () => {
    expect(articlePath({ slug: "scaling-up", editionSlug: "fall-2026" })).toBe("/fall-2026/article/scaling-up");
    expect(articlePath({ slug: "mini-crossword", editionSlug: "winter-2025", isGame: true })).toBe("/winter-2025/game/mini-crossword");
  });

  it("falls back to /article or /game without an edition", () => {
    expect(articlePath({ slug: "scaling-up" })).toBe("/article/scaling-up");
    expect(articlePath({ slug: "mini-crossword", editionSlug: null, isGame: true })).toBe("/game/mini-crossword");
  });

  it("uses the PRIMARY category to decide article vs game", () => {
    const base = { slug: "x", edition: { slug: "spring-2025" } };
    expect(articlePathFor({ ...base, categories: [{ category: { type: "GAMES" } }, { category: { type: "STANDARD" } }] })).toBe("/spring-2025/game/x");
    expect(articlePathFor({ ...base, categories: [{ category: { type: "STANDARD" } }, { category: { type: "GAMES" } }] })).toBe("/spring-2025/article/x");
    expect(articlePathFor({ slug: "x", edition: null, categories: [] })).toBe("/article/x");
  });
});
