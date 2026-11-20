import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { anchorBefore, assemble, buildFromPlan, formatUnits, isRoleOnly, localChecks, splitCredit, parsePlan, unitsFromLayouts, unitsFromParagraphs, type Plan, type PlanArticle, type Unit } from "./organize";
import { extractPdf } from "./pdf";

// Small fake "page": lines as our extractor would number them.
function units(lines: [string, number?][]): Unit[] {
  return lines.map(([text, size = 10], i) => ({ id: `L${i + 1}`, n: i + 1, page: 1, text, size, x: 40, y: 100 + i * 12, bold: false }));
}

const article = (p: Partial<PlanArticle>): PlanArticle => ({
  title: [],
  subtitle: [],
  byline: [],
  body: [],
  paragraphStarts: [],
  caption: [],
  attribution: "",
  citations: [],
  suggestedCategories: [],
  possibleGaps: [],
  ...p,
});

const U = units([
  ["2025 Winter Edition", 15], // L1
  ["A Digital Oligarchy", 26], // L2
  ["Katie Liang ‘27 and Leslie Rosoff ‘27", 15], // L3
  ["The presidential inauguration has"], // L4
  ["always been a monumental event."], // L5
  ["Meta stepped back from fact-"], // L6
  ["checking systems this year."], // L7
  ["Scaling Up", 26], // L8   (another article interleaved)
  ["MA’s Rounding Policy", 20], // L9
  ["It’s no secret that the students of"], // L10
  ["Normally, it is attended by important"], // L11  (back to article 1, next column)
  ["politicians and regular people alike."], // L12
  ["Left to right: Mark Zuckerberg and Elon Musk, The Intercept", 9], // L13
  ["Marin Academy are all too familiar with the"], // L14 (article 2, ends mid-sentence)
  ["Advertise in The 1600! Email the editors to find out how to place an ad."], // L15 unplaced
]);

const plan: Plan = {
  editionLine: "L1",
  articles: [
    article({
      title: ["L2"],
      byline: ["L3"],
      body: [
        { from: "L4", to: "L7" },
        { from: "L11", to: "L12" },
      ],
      paragraphStarts: ["L6", "L11"],
      caption: ["L13"],
      attribution: "The Intercept",
      suggestedCategories: ["Opinion"],
    }),
    article({
      title: ["L8"],
      subtitle: ["L9"],
      byline: [],
      body: [
        { from: "L10", to: "L10" },
        { from: "L14", to: "L14" },
      ],
      possibleGaps: [{ afterLine: "L14", field: "body", reason: "Column ends mid-sentence; no continuation found." }],
    }),
  ],
};

describe("rebuilding articles from Gemini's line plan", () => {
  const res = buildFromPlan(U, plan, { bodySize: 10 });
  const [a, b] = res.articles;

  it("copies text verbatim from the referenced lines, in the plan's order", () => {
    expect(a.article.title).toBe("A Digital Oligarchy");
    expect(a.article.body).toBe(
      "The presidential inauguration has always been a monumental event.\n\n" +
        "Meta stepped back from fact-checking systems this year.\n\n" +
        "Normally, it is attended by important politicians and regular people alike.",
    );
    expect(b.article.subtitle).toBe("MA’s Rounding Policy");
    expect(b.article.body).toBe("It’s no secret that the students of Marin Academy are all too familiar with the");
  });

  it("splits writers from the byline and the credit from the caption", () => {
    expect(a.article.writers).toEqual(["Katie Liang ‘27", "Leslie Rosoff ‘27"]);
    expect(a.article.imageCaption).toBe("Left to right: Mark Zuckerberg and Elon Musk");
    expect(a.article.imageAttribution).toBe("The Intercept");
  });

  it("finds the edition line", () => {
    expect(res.editionText).toBe("2025 Winter Edition");
  });

  it("turns Gemini's gap into a flag anchored on the text before it, without filling anything in", () => {
    const gap = b.flags.find((f) => f.message.startsWith("Column ends"));
    expect(gap).toBeDefined();
    expect(gap!.kind).toBe("MISSING_TEXT");
    expect(gap!.anchorText.endsWith("all too familiar with the")).toBe(true);
    expect(b.article.body).not.toMatch(/grading/); // nothing invented
  });

  it("flags text that no article used", () => {
    expect(res.unplaced).toHaveLength(1);
    expect(res.unplaced[0].kind).toBe("UNPLACED_TEXT");
    expect(res.unplaced[0].anchorText).toMatch(/^Advertise in The 1600!/);
  });

  it("doesn't flag an article that ends cleanly", () => {
    expect(a.flags).toHaveLength(0);
  });

  it("ignores unknown line ids instead of crashing, and flags the possible loss", () => {
    const weird = buildFromPlan(U, { editionLine: "L999", articles: [article({ title: ["L2", "L404"], body: [{ from: "L4", to: "L4000" }] })] });
    expect(weird.articles[0].article.title).toBe("A Digital Oligarchy");
    expect(weird.articles[0].article.body).toBe("");
    expect(weird.articles[0].flags.some((f) => /doesn't exist/.test(f.message))).toBe(true);
  });

  it("flags lines claimed by two articles", () => {
    const dup = buildFromPlan(U, {
      editionLine: "",
      articles: [article({ title: ["L2"], body: [{ from: "L4", to: "L5" }] }), article({ title: ["L8"], body: [{ from: "L5", to: "L5" }] })],
    });
    expect(dup.articles[1].flags.some((f) => /two different articles/.test(f.message))).toBe(true);
  });
});

describe("helpers", () => {
  it("assemble joins wrapped lines and records where each line ends", () => {
    const { text, endOf } = assemble(units([["One two"], ["three."], ["Four"]]), new Set(["L3"]));
    expect(text).toBe("One two three.\n\nFour");
    expect(text.slice(0, endOf.get("L2"))).toBe("One two three.");
  });

  it("anchorBefore cuts at a word boundary", () => {
    const s = "word ".repeat(40) + "the end";
    const anchor = anchorBefore(s, s.length);
    expect(anchor.endsWith("the end")).toBe(true);
    expect(anchor.startsWith("word")).toBe(true);
    expect(anchor.length).toBeLessThanOrEqual(90);
  });

  it("localChecks spots missing titles, empty bodies and mid-sentence endings", () => {
    expect(localChecks("", "Title")[0].message).toMatch(/No body/);
    expect(localChecks("Done.", "")[0].message).toMatch(/No headline/);
    expect(localChecks("It ended with the", "T")[0].message).toMatch(/mid-sentence/);
    expect(localChecks("“Quote.”", "T")).toHaveLength(0);
  });

  it("only cuts the photo credit off the END of a caption", () => {
    expect(splitCredit("Left to right: Mark Zuckerberg and Elon Musk, The Intercept", "The Intercept")).toEqual({
      caption: "Left to right: Mark Zuckerberg and Elon Musk",
      attribution: "The Intercept",
    });
    // Real Spring 2025 caption: the credit word also appears mid-sentence.
    expect(splitCredit("A message Donald Trump posted to Instagram this past Easter, Instagram", "Instagram")).toEqual({
      caption: "A message Donald Trump posted to Instagram this past Easter",
      attribution: "Instagram",
    });
    expect(splitCredit("Students at lunch. Photo by Reese Hanna ‘27", "Reese Hanna ‘27").caption).toBe("Students at lunch.");
    expect(splitCredit("Taken by NBC News staff at the shelter", "NBC News")).toEqual({ caption: "Taken by NBC News staff at the shelter", attribution: "NBC News" });
    expect(splitCredit("A caption", "Made Up Source")).toEqual({ caption: "A caption", attribution: "" });
  });

  it("drops role-only byline lines so they aren't glued onto a name", () => {
    const u = units([["A Note from the Editors", 18], ["Welcome back."], ["Serena Payne and Tillie Solomon"], ["Editors-in-Chief"]]);
    const r = buildFromPlan(u, { editionLine: "", articles: [article({ title: ["L1"], body: [{ from: "L2", to: "L2" }], byline: ["L3", "L4"] })] });
    expect(r.articles[0].article.writers).toEqual(["Serena Payne", "Tillie Solomon"]);
    expect(isRoleOnly("Editors-in-Chief")).toBe(true);
    expect(isRoleOnly("MA History Teacher")).toBe(true);
    expect(isRoleOnly("Staff Writer")).toBe(true);
    expect(isRoleOnly("Tillie Solomon ‘27")).toBe(false);
    expect(isRoleOnly("Katie Liang")).toBe(false);
  });

  it("parsePlan fills in missing fields and rejects junk", () => {
    const p = parsePlan(JSON.stringify({ articles: [{ title: ["L1"] }] }));
    expect(p.articles[0].body).toEqual([]);
    expect(p.editionLine).toBe("");
    expect(() => parsePlan('{"nope":1}')).toThrow();
  });

  it("formats numbered lines with page markers and positions", () => {
    const out = formatUnits(U.slice(0, 2));
    expect(out.split("\n")[0]).toBe("=== PAGE 1 ===");
    expect(out).toMatch(/^L2 x40 y112 26pt: A Digital Oligarchy$/m);
  });

  it("numbers Word paragraphs", () => {
    const w = unitsFromParagraphs(["Title", "", "Body text."], new Set([0]));
    expect(w.map((u) => u.id)).toEqual(["L1", "L2"]);
    expect(w[0].size).toBeGreaterThan(w[1].size);
  });
});

// Real edition (skipped if the PDFs aren't on this machine).
const WINTER = [process.env.IMPORT_FIXTURES_DIR, path.resolve(process.cwd(), "Example pdf uploads")]
  .filter(Boolean)
  .map((d) => path.join(d!, "The 1600 Winter 25_full edition.pdf"))
  .find((f) => existsSync(f));

describe.skipIf(!WINTER)("scraping the Winter 2025 PDF", () => {
  it("numbers every line and keeps the original wording", async () => {
    const ex = await extractPdf(readFileSync(WINTER!), { previews: false, images: false });
    const u = unitsFromLayouts(ex.layouts);
    expect(u.length).toBeGreaterThan(1000);
    expect(u.every((x, i) => x.id === `L${i + 1}`)).toBe(true);
    expect(u.some((x) => x.text === "The presidential inauguration has")).toBe(true);
    expect(u.find((x) => x.text === "A Digital Oligarchy")?.size).toBeGreaterThan(20);
  });
});
