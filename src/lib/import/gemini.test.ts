import { describe, expect, it, vi } from "vitest";
import { mapGeminiResponse, retryDelayMs, tidyBody, withRetry, fullEditionPrompt, fullEditionSchema, thinkingFor } from "./gemini";

// Shaped like a real gemini-2.5-flash structured-output reply for the Winter edition (abridged).
const FIXTURE = JSON.stringify({
  editionText: "2025 Winter Edition",
  articles: [
    {
      title: "A Digital Oligarchy",
      subtitle: "",
      writers: ["Katie Liang ‘27", "Leslie Rosoff ‘27"],
      pages: [1],
      hasImage: true,
      imageDescription: "Tech CEOs seated in a row at the inauguration.",
      imageCaption: "Left to right: Mark Zuckerberg, Jeff Bezos, Sundar Pichai, and Elon Musk in the front row of Trump’s inauguration",
      imageAttribution: "The Intercept",
      suggestedCategories: ["Opinion", "Politics"],
      body: "The presidential inauguration has always been a monumental event.\nHeld outside to an audience of hundreds of thousands.\n\n\nNormally, it is attended by important politicians.",
      citations: "",
    },
    {
      title: "Scaling Up",
      subtitle: "MA’s Rounding Policy",
      writers: ["Tillie Solomon ‘27"],
      pages: [1, 0, 9, 1],
      hasImage: false,
      suggestedCategories: ["Campus"],
      body: "It’s no secret that the students of Marin Academy are all too familiar with the grading scale.",
    },
    { title: "", body: "", writers: [] },
    { title: "", body: "Orphan text with no headline.", pages: [4], writers: [] },
  ],
});

describe("mapGeminiResponse", () => {
  it("maps a full-edition response into ParsedArticles", () => {
    const { articles, editionText } = mapGeminiResponse(FIXTURE, { pageCount: 4 });
    expect(editionText).toBe("2025 Winter Edition");
    expect(articles).toHaveLength(3); // the completely empty one is dropped
    const [a, b, c] = articles;
    expect(a.title).toBe("A Digital Oligarchy");
    expect(a.writers).toEqual(["Katie Liang ‘27", "Leslie Rosoff ‘27"]);
    expect(a.body).toBe(
      "The presidential inauguration has always been a monumental event. Held outside to an audience of hundreds of thousands.\n\nNormally, it is attended by important politicians.",
    );
    expect(a.imageAttribution).toBe("The Intercept");
    expect(a.hasImage).toBe(true);
    expect(a.suggestedCategories).toEqual(["Opinion", "Politics"]);
    expect(a).toMatchObject({ imageId: null, categoryIds: [], customValues: {}, skip: false, warnings: [] });
    expect(b.pages).toEqual([1]); // invalid / out-of-range pages removed, deduped
    expect(b.subtitle).toBe("MA’s Rounding Policy");
    expect(b.citations).toBe("");
    expect(c.title).toBe("Untitled");
    expect(c.warnings).toEqual(expect.arrayContaining(["No headline was detected.", "No byline found."]));
  });

  it("accepts fenced JSON and bare arrays", () => {
    expect(mapGeminiResponse("```json\n" + FIXTURE + "\n```").articles.length).toBe(3);
    expect(mapGeminiResponse([{ title: "X", body: "Y", writers: ["Z ‘27"] }]).articles[0].title).toBe("X");
  });

  it("glues a single article that the model split in two", () => {
    const { articles } = mapGeminiResponse(
      { articles: [{ title: "One", body: "Part one.", writers: ["A ‘27"] }, { title: "Two", body: "Part two." }] },
      { single: true },
    );
    expect(articles).toHaveLength(1);
    expect(articles[0].body).toBe("Part one.\n\nPart two.");
  });

  it("throws on malformed JSON", () => {
    expect(() => mapGeminiResponse("{not json")).toThrow();
  });
});

describe("helpers", () => {
  it("tidies paragraph spacing", () => {
    expect(tidyBody("a\nb\r\n\r\nc  d\n\n\n")).toBe("a b\n\nc d");
  });

  it("reads Google's retry hint", () => {
    expect(retryDelayMs(new Error('{"error":{"code":429,"details":[{"retryDelay":"37s"}]}}'))).toBe(37000);
    expect(retryDelayMs(new Error("Please retry in 2.5s."))).toBe(2500);
    expect(retryDelayMs(new Error("nope"))).toBeNull();
  });

  it("retries 429s and then succeeds", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const p = withRetry(async () => {
      calls++;
      if (calls < 3) throw Object.assign(new Error("Please retry in 1s"), { status: 429 });
      return "ok";
    });
    await vi.runAllTimersAsync();
    await expect(p).resolves.toBe("ok");
    expect(calls).toBe(3);
    vi.useRealTimers();
  });

  it("gives a clear error when the rate limit persists, and doesn't retry other errors", async () => {
    vi.useFakeTimers();
    const p = withRetry(async () => {
      throw Object.assign(new Error("quota"), { status: 429 });
    }, { attempts: 2 });
    const assertion = expect(p).rejects.toThrow(/rate limit/i);
    await vi.runAllTimersAsync();
    await assertion;
    vi.useRealTimers();

    let calls = 0;
    await expect(
      withRetry(async () => {
        calls++;
        throw Object.assign(new Error("bad request"), { status: 400 });
      }),
    ).rejects.toThrow(/400/);
    expect(calls).toBe(1);
  });

  it("stops retrying when the time budget would run out", async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw Object.assign(new Error("high demand"), { status: 503 });
        },
        { deadline: Date.now() + 5_000 },
      ),
    ).rejects.toThrow(/overloaded/);
    expect(calls).toBe(1);
  });

  it("keeps thinking low so a full edition fits in the time limit", () => {
    expect(thinkingFor("gemini-2.5-flash")).toEqual({ thinkingBudget: 1024 });
    expect(thinkingFor("gemini-3.8-flash")).toEqual({ thinkingLevel: "LOW" });
    expect(thinkingFor("something-else")).toBeUndefined();
  });

  it("builds a prompt with existing categories and writers", () => {
    const p = fullEditionPrompt({ categories: ["Opinion", "Sports"], writers: ["Katie Liang"] });
    expect(p).toContain("Opinion, Sports");
    expect(p).toContain("Katie Liang");
    expect(fullEditionSchema.required).toContain("articles");
  });
});
