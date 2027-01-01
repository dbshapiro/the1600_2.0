/**
 * saveArticle() tests against a tiny in-memory stand-in for the Prisma client,
 * so they run without a database. vi.mock swaps the real modules for fakes
 * before save.ts imports them.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { id: string };
const state = {
  articles: [] as Row[],
  writers: [] as Row[],
  categories: [] as Row[],
  editions: [] as Row[],
  links: { writers: [] as Row[], categories: [] as Row[] },
  defs: [] as Row[],
};

const DbNull = Symbol("DbNull");
vi.mock("server-only", () => ({}));
vi.mock("../../generated/prisma/client", () => ({ Prisma: { DbNull } }));
vi.mock("../db", () => {
  let n = 0;
  const tx = {
    fieldDefinition: { findMany: async () => state.defs },
    article: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) => {
        const a = state.articles.find((r) => (where.id ? r.id === where.id : r.slug === where.slug));
        if (!a) return null;
        return {
          ...a,
          writers: state.links.writers.filter((l) => l.articleId === a.id),
          categories: state.links.categories.filter((l) => l.articleId === a.id),
        };
      },
      // Slug checks are scoped to an edition (null = articles with no edition).
      findFirst: async ({ where }: { where: { slug: string; editionId: string | null } }) => {
        const a = state.articles.find((r) => r.slug === where.slug && (r.editionId ?? null) === where.editionId);
        return a ? { id: a.id } : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `a${++n}`, ...data };
        state.articles.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.articles.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
    },
    writer: { count: async ({ where }: { where: { id: { in: string[] } } }) => state.writers.filter((w) => where.id.in.includes(w.id)).length },
    category: {
      count: async ({ where }: { where: { id: { in: string[] } } }) => state.categories.filter((w) => where.id.in.includes(w.id)).length,
    },
    edition: { findUnique: async ({ where }: { where: { id: string } }) => state.editions.find((e) => e.id === where.id) ?? null },
    media: { findUnique: async () => null },
    articleWriter: linkModel("writers"),
    articleCategory: linkModel("categories"),
  };
  function linkModel(k: "writers" | "categories") {
    return {
      deleteMany: async ({ where }: { where: { articleId: string } }) => {
        state.links[k] = state.links[k].filter((l) => l.articleId !== where.articleId);
      },
      createMany: async ({ data }: { data: Row[] }) => {
        state.links[k].push(...data.map((d) => ({ ...d, id: `${d.articleId}-${k}-${d.position}` })));
      },
    };
  }
  return { db: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } };
});

const { saveArticle } = await import("./save");

const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] };

beforeEach(() => {
  state.articles = [{ id: "existing", slug: "big-news", title: "Big News", status: "DRAFT", publishedAt: null, customValues: {} }];
  state.writers = [{ id: "w1" }, { id: "w2" }];
  state.categories = [{ id: "c1" }];
  state.editions = [{ id: "winter" }, { id: "spring" }];
  state.links = { writers: [], categories: [] };
  state.defs = [
    { id: "d1", key: "title", label: "Title", type: "TEXT", builtIn: true, required: true },
    { id: "d2", key: "body", label: "Body", type: "RICHTEXT", builtIn: true, required: true },
    { id: "d3", key: "custom_rating", label: "Rating", type: "NUMBER", builtIn: false, required: false },
  ];
});

describe("saveArticle", () => {
  it("rejects invalid payloads with field errors", async () => {
    const r = await saveArticle({ title: "" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toHaveProperty("title");
  });

  it("creates a draft with a unique slug from the title", async () => {
    const r = await saveArticle({ title: "Big News!" });
    expect(r.ok && r.article.slug).toBe("big-news-2");
    expect(r.ok && r.created).toBe(true);
  });

  it("allows the same slug in a different edition, but not twice in one edition", async () => {
    state.articles.push({ id: "w", slug: "letter-from-the-editors", title: "x", editionId: "winter", status: "DRAFT", publishedAt: null, customValues: {} });
    const spring = await saveArticle({ title: "Letter from the Editors", editionId: "spring" });
    expect(spring.ok && spring.article.slug).toBe("letter-from-the-editors");
    const winter = await saveArticle({ title: "Letter from the Editors", editionId: "winter" });
    expect(winter.ok && winter.article.slug).toBe("letter-from-the-editors-2");
  });

  it("gets a -2 suffix when moved into an edition that already uses its slug", async () => {
    state.articles.push({ id: "w", slug: "big-news", title: "x", editionId: "winter", status: "DRAFT", publishedAt: null, customValues: {} });
    const r = await saveArticle({ id: "existing", title: "Big News", editionId: "winter" });
    expect(r.ok && r.article.slug).toBe("big-news-2");
  });

  it("keeps its own slug on update (no -2 suffix against itself)", async () => {
    const r = await saveArticle({ id: "existing", title: "Big News", slug: "big-news" });
    expect(r.ok && r.article.slug).toBe("big-news");
  });

  it("refuses to publish without required fields", async () => {
    const r = await saveArticle({ id: "existing", title: "Big News", status: "PUBLISHED" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toHaveProperty("body");
  });

  it("sets publishedAt on first publish and keeps it after unpublish", async () => {
    const r1 = await saveArticle({ id: "existing", title: "Big News", body: doc, status: "PUBLISHED" });
    expect(r1.ok).toBe(true);
    const first = state.articles[0].publishedAt as Date;
    expect(first).toBeInstanceOf(Date);
    await saveArticle({ id: "existing", title: "Big News", status: "DRAFT" });
    expect(state.articles[0].publishedAt).toBe(first);
    expect(state.articles[0].status).toBe("DRAFT");
  });

  describe("publication date", () => {
    const save = (input: object) => saveArticle({ id: "existing", title: "Big News", body: doc, ...input });
    const stored = () => state.articles[0].publishedAt as Date | null;

    it("hides the date unless it's turned on, and then remembers that", async () => {
      await save({});
      expect(state.articles[0].showDate).toBe(false);
      await save({ showDate: true });
      await save({});
      expect(state.articles[0].showDate).toBe(true);
    });

    it("keeps a date chosen on a draft when it's published", async () => {
      await save({ publishedAt: "2026-09-15" });
      const r = await save({ status: "PUBLISHED" }); // as the bulk "Publish" does
      expect(stored()).toEqual(new Date("2026-09-15T00:00:00.000Z"));
      expect(r.ok && r.article.publishedAt).toBe("2026-09-15");
    });

    it("keeps the stored time when the day is the same, and replaces it when it isn't", async () => {
      const exact = new Date("2026-10-01T23:45:12.345Z");
      state.articles[0].publishedAt = exact;
      await save({ status: "PUBLISHED", publishedAt: "2026-10-01" });
      expect(stored()).toBe(exact);
      await save({ status: "PUBLISHED", publishedAt: "2026-10-02" });
      expect(stored()).toEqual(new Date("2026-10-02T00:00:00.000Z"));
    });

    it("can be cleared on a draft; a published article with no date gets today", async () => {
      state.articles[0].publishedAt = new Date("2020-01-01T00:00:00.000Z");
      await save({ publishedAt: null });
      expect(stored()).toBeNull();
      await save({ status: "PUBLISHED", publishedAt: null });
      const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Los_Angeles" });
      expect(stored()!.toISOString().slice(0, 10)).toBe(today);
    });

    it("refuses days that don't exist, with a message for the field", async () => {
      const r = await save({ publishedAt: "2026-02-31" });
      expect(!r.ok && r.errors.publishedAt).toMatch(/real date/);
      expect(stored()).toBeNull();
    });
  });

  it("stores ordered, de-duplicated writer links and coerced custom values", async () => {
    const r = await saveArticle({ title: "New", writerIds: ["w2", "w1", "w2"], customValues: { custom_rating: "4", bogus: 1 } });
    expect(r.ok).toBe(true);
    const id = r.ok ? r.article.id : "";
    const links = state.links.writers.filter((l) => l.articleId === id);
    expect(links.map((l) => [l.writerId, l.position])).toEqual([
      ["w2", 0],
      ["w1", 1],
    ]);
    expect(state.articles.find((a) => a.id === id)!.customValues).toEqual({ custom_rating: 4 });
    expect(state.articles.find((a) => a.id === id)!.body).toBe(DbNull);
  });

  it("fails when a referenced writer is gone", async () => {
    const r = await saveArticle({ title: "New", writerIds: ["nope"] });
    expect(r.ok).toBe(false);
  });
});
