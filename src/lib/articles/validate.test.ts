import { describe, expect, it } from "vitest";
import {
  articleInputSchema,
  cleanCustomValues,
  coerceCustomValue,
  normalizeSlug,
  validateMerged,
  type FieldDef,
  type MergedArticle,
} from "./validate";
import { findDuplicateGroups, stripClassYear, writerNameKey } from "./names";

const defs: FieldDef[] = [
  { key: "title", label: "Title", type: "TEXT", builtIn: true, required: true },
  { key: "body", label: "Article body", type: "RICHTEXT", builtIn: true, required: true },
  { key: "writers", label: "Byline", type: "WRITERS", builtIn: true, required: false },
  { key: "custom_pull_quote", label: "Pull quote", type: "TEXT", builtIn: false, required: true },
  { key: "custom_link", label: "Link", type: "URL", builtIn: false, required: false },
  { key: "custom_rating", label: "Rating", type: "NUMBER", builtIn: false, required: false },
];

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

function article(over: Partial<MergedArticle> = {}): MergedArticle {
  return {
    title: "Hello",
    subtitle: "",
    status: "DRAFT",
    editionId: null,
    imageId: null,
    imageCaption: "",
    imageAttribution: "",
    body: null,
    citations: null,
    embedHtml: "",
    writerIds: [],
    categoryIds: [],
    customValues: {},
    ...over,
  };
}

describe("articleInputSchema", () => {
  it("requires a non-blank title", () => {
    expect(articleInputSchema.safeParse({ title: "   " }).success).toBe(false);
    expect(articleInputSchema.safeParse({ title: "Ok" }).success).toBe(true);
  });
  it("trims the title and rejects bad status", () => {
    expect(articleInputSchema.parse({ title: "  Hi  " }).title).toBe("Hi");
    expect(articleInputSchema.safeParse({ title: "x", status: "LIVE" }).success).toBe(false);
  });
  it("only accepts Tiptap docs for rich text", () => {
    expect(articleInputSchema.safeParse({ title: "x", body: "<p>hi</p>" }).success).toBe(false);
    expect(articleInputSchema.safeParse({ title: "x", body: doc("hi") }).success).toBe(true);
    expect(articleInputSchema.safeParse({ title: "x", body: null }).success).toBe(true);
  });
});

describe("normalizeSlug", () => {
  it("returns null for blank (auto)", () => {
    expect(normalizeSlug("")).toBeNull();
    expect(normalizeSlug("   ")).toBeNull();
    expect(normalizeSlug(undefined)).toBeNull();
  });
  it("slugifies user input", () => {
    expect(normalizeSlug("Scaling Up: MA’s Rounding Policy")).toBe("scaling-up-mas-rounding-policy");
    expect(normalizeSlug("--Already-Slug--")).toBe("already-slug");
  });
});

describe("custom values", () => {
  it("coerces by type", () => {
    expect(coerceCustomValue("NUMBER", "4.5")).toBe(4.5);
    expect(coerceCustomValue("NUMBER", "abc")).toBeUndefined();
    expect(coerceCustomValue("NUMBER", "")).toBeUndefined();
    expect(coerceCustomValue("DATE", "2025-03-01")).toBe("2025-03-01");
    expect(coerceCustomValue("DATE", "March 1")).toBeUndefined();
    expect(coerceCustomValue("TEXT", "  ")).toBeUndefined();
    expect(coerceCustomValue("RICHTEXT", { type: "doc", content: [{ type: "paragraph" }] })).toBeUndefined();
    expect(coerceCustomValue("RICHTEXT", doc("x"))).toEqual(doc("x"));
  });
  it("drops unknown keys and built-in keys", () => {
    expect(cleanCustomValues(defs, { custom_rating: "3", title: "nope", random: 1 })).toEqual({ custom_rating: 3 });
  });
});

describe("validateMerged", () => {
  it("lets drafts skip required fields except title", () => {
    expect(validateMerged(defs, article())).toEqual({});
    expect(validateMerged(defs, article({ title: " " }))).toHaveProperty("title");
  });
  it("enforces required built-in and custom fields on publish", () => {
    const errors = validateMerged(defs, article({ status: "PUBLISHED" }));
    expect(Object.keys(errors).sort()).toEqual(["body", "custom_pull_quote"]);
  });
  it("passes publish when required fields are filled", () => {
    const ok = article({ status: "PUBLISHED", body: doc("Text"), customValues: { custom_pull_quote: "Q" } });
    expect(validateMerged(defs, ok)).toEqual({});
  });
  it("treats an empty Tiptap doc as missing", () => {
    const e = validateMerged(
      defs,
      article({ status: "PUBLISHED", body: { type: "doc", content: [{ type: "paragraph" }] }, customValues: { custom_pull_quote: "Q" } }),
    );
    expect(e).toHaveProperty("body");
  });
  it("validates URL fields even on drafts", () => {
    expect(validateMerged(defs, article({ customValues: { custom_link: "javascript:alert(1)" } }))).toHaveProperty("custom_link");
    expect(validateMerged(defs, article({ customValues: { custom_link: "https://x.org" } }))).toEqual({});
  });
});

describe("writer names", () => {
  it("strips class years", () => {
    expect(stripClassYear("Tillie Solomon ‘27")).toBe("Tillie Solomon");
    expect(stripClassYear("Tillie Solomon '27")).toBe("Tillie Solomon");
    expect(stripClassYear("Tillie Solomon (2027)")).toBe("Tillie Solomon");
    expect(stripClassYear("Tillie Solomon")).toBe("Tillie Solomon");
  });
  it("groups duplicates", () => {
    const groups = findDuplicateGroups([
      { name: "Tillie Solomon ‘27" },
      { name: "tillie  solomon" },
      { name: "Katie Liang" },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveLength(2);
    expect(writerNameKey("Zoë Park ’26")).toBe("zoe park");
  });
});
