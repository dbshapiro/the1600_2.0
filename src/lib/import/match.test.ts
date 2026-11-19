import { describe, expect, it } from "vitest";
import {
  cleanWriterName,
  levenshtein,
  looksLikeByline,
  matchCategories,
  matchEdition,
  matchWriter,
  normalizeWriterName,
  splitCaption,
  splitWriters,
} from "./match";
import { parseEdition, editionSortKey } from "@/lib/editions";
import { assignImages, titlesMatch } from "./images";
import { emptyParsedArticle } from "./types";
import { parseSingleArticleText } from "./docx";

describe("bylines", () => {
  it("splits writers on 'and' / '&' / class-year commas, but not on titles", () => {
    expect(splitWriters("Katie Liang ‘27 and Leslie Rosoff ‘27")).toEqual(["Katie Liang ‘27", "Leslie Rosoff ‘27"]);
    expect(splitWriters("Leslie Rosoff ‘27 & Katie Liang ‘27")).toEqual(["Leslie Rosoff ‘27", "Katie Liang ‘27"]);
    expect(splitWriters("A Person ‘27, B Person ‘28 and C Person ‘26")).toEqual(["A Person ‘27", "B Person ‘28", "C Person ‘26"]);
    expect(splitWriters("Jason LaBau, MA History Teacher")).toEqual(["Jason LaBau, MA History Teacher"]);
    expect(splitWriters("By Jane Doe")).toEqual(["Jane Doe"]);
    expect(splitWriters("Serena Payne and Tillie Solomon")).toEqual(["Serena Payne", "Tillie Solomon"]);
  });

  it("recognises bylines but not headlines that mention editors", () => {
    expect(looksLikeByline("Tillie Solomon ‘27")).toBe(true);
    expect(looksLikeByline("Jason LaBau, MA History Teacher")).toBe(true);
    expect(looksLikeByline("By Jane Doe")).toBe(true);
    expect(looksLikeByline("A Note from the Editors")).toBe(false);
    expect(looksLikeByline("“If MA is eager to give their students some help ‘27”")).toBe(false);
  });
});

describe("writer names", () => {
  it("drops class years and titles for display", () => {
    expect(cleanWriterName("Katie Liang ‘27")).toEqual({ name: "Katie Liang", title: "" });
    expect(cleanWriterName("Katie Liang '27")).toEqual({ name: "Katie Liang", title: "" });
    expect(cleanWriterName("Oscar  Stowell ’28")).toEqual({ name: "Oscar Stowell", title: "" });
    expect(cleanWriterName("Jason LaBau, MA History Teacher")).toEqual({ name: "Jason LaBau", title: "MA History Teacher" });
  });

  it("normalizes for matching", () => {
    expect(normalizeWriterName("Katie Liang ‘27")).toBe("katie liang");
    expect(normalizeWriterName("KATIE  LIANG")).toBe("katie liang");
    expect(normalizeWriterName("José Núñez '26")).toBe("jose nunez");
  });

  it("matches exactly, then fuzzily (Levenshtein ≤ 2), else reports new", () => {
    const writers = [
      { id: "w1", name: "Katie Liang" },
      { id: "w2", name: "Jason LaBau" },
      { id: "w3", name: "Tillie Solomon" },
    ];
    expect(matchWriter("Katie Liang ‘27", writers)).toMatchObject({ writer: { id: "w1" }, how: "exact" });
    expect(matchWriter("Jason LaBau, MA History Teacher", writers)).toMatchObject({ writer: { id: "w2" }, how: "exact", title: "MA History Teacher" });
    expect(matchWriter("Tilly Solomon ‘27", writers)).toMatchObject({ writer: { id: "w3" }, how: "fuzzy" });
    expect(matchWriter("Leslie Rosoff ‘27", writers)).toMatchObject({ writer: null, how: null, name: "Leslie Rosoff" });
  });

  it("computes edit distance", () => {
    expect(levenshtein("kitten", "sitting")).toBe(3);
    expect(levenshtein("", "abc")).toBe(3);
    expect(levenshtein("same", "same")).toBe(0);
  });
});

describe("categories", () => {
  const cats = [
    { id: "c1", name: "Opinion", slug: "opinion" },
    { id: "c2", name: "Arts & Culture", slug: "arts-culture" },
    { id: "c3", name: "Sports", slug: "sports" },
  ];
  it("matches case/plural/& variants and reports the rest", () => {
    expect(matchCategories(["opinions", "Arts and Culture", "Sport", "Science"], cats)).toEqual({
      ids: ["c1", "c2", "c3"],
      unmatched: ["Science"],
    });
  });
});

describe("editions", () => {
  it("parses cover text", () => {
    expect(parseEdition("2025 Winter Edition")).toEqual({ season: "WINTER", year: 2025 });
    expect(parseEdition("The 1600 Spring 25")).toEqual({ season: "SPRING", year: 2025 });
    expect(parseEdition("Fall ’24")).toEqual({ season: "FALL", year: 2024 });
    expect(parseEdition("autumn 2023")).toEqual({ season: "FALL", year: 2023 });
    expect(parseEdition("Marin Academy’s One and Only Student Newspaper")).toBeNull();
  });
  it("orders Fall < Winter < Spring within a school year", () => {
    expect(editionSortKey("FALL", 2024)).toBeLessThan(editionSortKey("WINTER", 2025));
    expect(editionSortKey("WINTER", 2025)).toBeLessThan(editionSortKey("SPRING", 2025));
  });
  it("matches existing editions", () => {
    const eds = [{ id: "e1", season: "WINTER", year: 2025 }];
    expect(matchEdition("2025 Winter Edition", eds).edition?.id).toBe("e1");
    expect(matchEdition("2025 Spring Edition", eds)).toMatchObject({ edition: null, parsed: { season: "SPRING", year: 2025 } });
  });
});

describe("captions", () => {
  it("splits the trailing credit", () => {
    expect(splitCaption("Left to right: Mark Zuckerberg, Jeff Bezos, Sundar Pichai, and Elon Musk in the front row of Trump’s inauguration,  The Intercept")).toEqual({
      caption: "Left to right: Mark Zuckerberg, Jeff Bezos, Sundar Pichai, and Elon Musk in the front row of Trump’s inauguration",
      attribution: "The Intercept",
    });
    expect(splitCaption("The poster for the Spring play If/Then, Ellie Rosenberg ‘25")).toEqual({
      caption: "The poster for the Spring play If/Then",
      attribution: "Ellie Rosenberg ‘25",
    });
    expect(splitCaption("Students at lunch")).toEqual({ caption: "Students at lunch", attribution: "" });
    expect(splitCaption("Students cheered, and the team ran onto the field.").attribution).toBe("");
  });
});

describe("image assignment", () => {
  const images = [
    { id: "i1", page: 1, url: "/a.jpg", width: 800, height: 600 },
    { id: "i2", page: 2, url: "/b.jpg", width: 800, height: 600 },
    { id: "i3", page: 2, url: "/c.jpg", width: 800, height: 600 },
  ];
  it("uses layout hints, then the only photo on the page, else warns", () => {
    const arts = [
      { ...emptyParsedArticle({ title: "Alpha", pages: [1] }), hasImage: true },
      { ...emptyParsedArticle({ title: "Beta Story", pages: [2] }), hasImage: true },
      { ...emptyParsedArticle({ title: "Gamma", pages: [2] }), hasImage: true },
    ];
    assignImages(arts, images, [{ title: "Beta story", imageId: "i3" }]);
    expect(arts[0].imageId).toBe("i1");
    expect(arts[1].imageId).toBe("i3");
    expect(arts[2].imageId).toBeNull();
    expect(arts[2].warnings.join()).toMatch(/Several photos/);
  });
  it("fuzzy-matches titles", () => {
    expect(titlesMatch("Is It Fair Game? (cont.)", "Is It Fair Game?")).toBe(true);
    expect(titlesMatch("MA’s Phone Policy", "MA's Phone Policy")).toBe(true);
    expect(titlesMatch("Scaling Up", "Inequity Ignited")).toBe(false);
  });
});

describe("single article text (Word fallback)", () => {
  it("finds title, subtitle, byline, body and citations", () => {
    const a = parseSingleArticleText([
      "The Hunger Divide",
      "Food Insecurity in the Bay Area",
      "Jai Moorthy ‘27",
      "At Marin Academy, most students move from meal to meal.",
      "The first question we must answer is why.",
      "Works Cited",
      "Smith, J. Food. 2024.",
    ]);
    expect(a).toMatchObject({
      title: "The Hunger Divide",
      subtitle: "Food Insecurity in the Bay Area",
      writers: ["Jai Moorthy ‘27"],
      body: "At Marin Academy, most students move from meal to meal.\n\nThe first question we must answer is why.",
      citations: "Smith, J. Food. 2024.",
    });
  });
});
