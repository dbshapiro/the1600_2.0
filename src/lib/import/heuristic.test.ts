import { describe, expect, it, beforeAll } from "vitest";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { extractPdf } from "./pdf";
import { parseLayout, HEURISTIC_WARNING } from "./heuristic";
import type { HeuristicResult } from "./heuristic";
import { mapGeminiResponse } from "./gemini";
import { assignImages, splitGluedSubtitles } from "./images";

/**
 * The example editions aren't committed (they're large). Point
 * IMPORT_FIXTURES_DIR at them, or keep them in "Example pdf uploads/" at the
 * repo root (or the main checkout, when running from a worktree). Missing
 * files skip these tests instead of failing.
 */
function findFixture(name: string): string | null {
  const dirs = [
    process.env.IMPORT_FIXTURES_DIR,
    path.resolve(process.cwd(), "Example pdf uploads"),
    path.resolve(process.cwd(), "../../../Example pdf uploads"),
  ].filter(Boolean) as string[];
  for (const d of dirs) {
    const p = path.join(d, name);
    if (existsSync(p)) return p;
  }
  return null;
}

const WINTER = findFixture("The 1600 Winter 25_full edition.pdf");
const SPRING = findFixture("The 1600 Spring 25_full edition.pdf");

async function parse(file: string) {
  const ex = await extractPdf(new Uint8Array(readFileSync(file)), { previews: false });
  return { ex, res: parseLayout(ex.layouts) };
}
const find = (res: HeuristicResult, title: string) => res.articles.find((a) => a.title.toLowerCase().includes(title.toLowerCase()));

describe.skipIf(!WINTER)("heuristic parser — Winter 2025", () => {
  let res: HeuristicResult;
  let imageCount = 0;
  beforeAll(async () => {
    const out = await parse(WINTER!);
    res = out.res;
    imageCount = out.ex.images.length;
  });

  it("reads the edition from the cover", () => {
    expect(res.editionText).toMatch(/2025 Winter Edition/);
  });

  it("finds A Digital Oligarchy with both writers, photo and caption", () => {
    const a = find(res, "A Digital Oligarchy")!;
    expect(a).toBeTruthy();
    expect(a.writers.join(" ")).toContain("Katie Liang");
    expect(a.writers.join(" ")).toContain("Leslie Rosoff");
    expect(a.writers).toHaveLength(2);
    expect(a.body.startsWith("The presidential inauguration")).toBe(true);
    // the second column continues the first
    expect(a.body).toContain("were made to be shared by the people");
    expect(a.body.indexOf("carried us from George Washington")).toBeLessThan(a.body.indexOf("were made to be shared"));
    expect(a.body.trim().endsWith("remain true to itself?")).toBe(true);
    expect(a.imageIndex).not.toBeNull();
    expect(a.imageCaption).toMatch(/^Left to right: Mark Zuckerberg/);
    expect(a.imageAttribution).toBe("The Intercept");
    expect(a.pages).toEqual([1]);
    expect(a.warnings).toContain(HEURISTIC_WARNING);
  });

  it("finds Scaling Up with its subtitle and writer, without the pull quote", () => {
    const a = find(res, "Scaling Up")!;
    expect(a.subtitle).toContain("Rounding Policy");
    expect(a.writers.join(" ")).toContain("Tillie Solomon");
    expect(a.body.startsWith("It’s no secret")).toBe(true);
    expect(a.body).toContain("While this may sound like the words");
    expect(a.body).not.toContain("“If MA is eager");
  });

  it("keeps a teacher's title in the raw byline", () => {
    const a = find(res, "Forcing Conformity")!;
    expect(a.writers).toEqual(["Jason LaBau, MA History Teacher"]);
    expect(a.body).toContain("Leaping to that conclusion");
    expect(a.body).not.toContain("Welcome back!");
  });

  it("finds the editors' note and its signers", () => {
    const a = find(res, "A Note from the Editors")!;
    expect(a.body.startsWith("Welcome back!")).toBe(true);
    expect(a.writers).toEqual(["Serena Payne", "Tillie Solomon"]);
  });

  it("splits page 3 into its three articles", () => {
    const titles = res.articles.filter((a) => a.pages.includes(3)).map((a) => a.title);
    expect(titles).toEqual(expect.arrayContaining(["Inequity Ignited", "The Hunger Divide", "Assisted Suicide and the Last Supper"]));
    const hunger = find(res, "The Hunger Divide")!;
    expect(hunger.subtitle).toBe("Food Insecurity in the Bay Area");
    expect(hunger.body).toContain("people served doubled");
    expect(hunger.imageAttribution).toBe("Eater SF");
    const inequity = find(res, "Inequity Ignited")!;
    expect(inequity.body).toContain("mandatory evacuation had not reached");
    expect(inequity.body).not.toContain("people served doubled");
  });

  it("puts the Sources box into citations", () => {
    const a = find(res, "A Double-Edged Sword")!;
    expect(a.subtitle).toBe("Social Media and Adolescents");
    expect(a.citations).toMatch(/Mark Zuckerberg Drops Bombshell/);
    expect(a.body).not.toMatch(/^Sources/m);
  });

  it("uses the layout to fix up a real Gemini reply (glued subtitles, photo choice)", async () => {
    // Real gemini-3.8-flash output for this PDF, saved as a fixture.
    const raw = JSON.parse(readFileSync(path.join(__dirname, "__tests__/fixtures/gemini-winter-2025.json"), "utf8"));
    const { articles } = mapGeminiResponse(raw, { pageCount: 4 });
    const { ex } = await parse(WINTER!);
    const images = ex.images.map((im, i) => ({ id: `img${i}`, page: im.page, url: "", width: im.width, height: im.height }));
    splitGluedSubtitles(articles, res.articles);
    assignImages(
      articles,
      images,
      res.articles.map((a) => ({ title: a.title, imageId: a.imageIndex === null ? null : `img${a.imageIndex}` })),
    );
    const scaling = articles.find((a) => a.title.startsWith("Scaling Up"))!;
    expect(scaling.title).toBe("Scaling Up");
    expect(scaling.subtitle).toBe("MA’s Rounding Policy");
    const byTitle = (t: string) => articles.find((a) => a.title === t)!;
    expect(byTitle("A Digital Oligarchy").imageId).toBe(`img${find(res, "A Digital Oligarchy")!.imageIndex}`);
    expect(byTitle("The Hunger Divide").imageId).toBe(`img${find(res, "The Hunger Divide")!.imageIndex}`);
    expect(byTitle("Inequity Ignited").imageId).not.toBe(byTitle("The Hunger Divide").imageId);
    expect(byTitle("Scaling Up").imageId).toBeNull();
  });

  it("skips mastheads and running headers, and filters out the QR code", () => {
    expect(res.articles.some((a) => /^The 1600$/i.test(a.title))).toBe(false);
    expect(res.articles.some((a) => /Winter Edition/.test(a.title))).toBe(false);
    expect(imageCount).toBe(6);
    expect(res.articles.filter((a) => !a.skip).length).toBeGreaterThanOrEqual(15);
  });
});

describe.skipIf(!SPRING)("heuristic parser — Spring 2025", () => {
  let res: HeuristicResult;
  beforeAll(async () => {
    res = (await parse(SPRING!)).res;
  });

  it("reads the edition", () => {
    expect(res.editionText).toMatch(/2025 Spring Edition/);
  });

  it("joins a front-page teaser with its '(cont.)' on page 3", () => {
    const a = find(res, "Is It Fair Game?")!;
    expect(a.pages).toEqual([1, 3]);
    expect(a.writers).toEqual(["Sebastian Lema ‘25"]);
    expect(a.body).not.toMatch(/Read the rest of this article/);
    expect(res.articles.filter((x) => /Fair Game/.test(x.title))).toHaveLength(1);
  });

  it("finds subtitles and bylines across the edition", () => {
    expect(find(res, "The Swinging Pendulum")!.subtitle).toBe("How MA Made My Peers Conservative");
    expect(find(res, "Summer Break-ish")!.subtitle).toBe("What Teachers Really Do in the Off-Season");
    expect(find(res, "Life on 200 Dollars")!.subtitle).toBe("The Harsh Reality of a Broken Parole System");
    expect(find(res, "How do we talk about politics?")!.writers).toEqual(["Leslie Rosoff ‘27", "Katie Liang ‘27"]);
    expect(find(res, "Earning The 1600")!.writers).toEqual(["Cameron Ericksen ‘28"]);
  });

  it("matches photos to the right articles", () => {
    expect(find(res, "Everyone Watches Women’s Sports")!.imageAttribution).toBe("Reuters");
    expect(find(res, "Silence in the Eye of the Storm")!.imageAttribution).toBe("Slate");
    expect(find(res, "If/Then")!.imageAttribution).toBe("Ellie Rosenberg ‘25");
    expect(find(res, "Black Dandyism")!.imageCaption).toMatch(/Met Gala/);
  });
});
