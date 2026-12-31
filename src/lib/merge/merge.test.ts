/**
 * Merging writers and categories, against a tiny in-memory stand-in for the
 * database. Like the real one, a failed transaction puts everything back.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({ t: {} as Record<string, Row[]>, inTx: false, failOn: "" }));

vi.mock("@/generated/prisma/client", () => ({ Prisma: { PrismaClientKnownRequestError: class extends Error {} } }));
vi.mock("@/lib/db", () => {
  const idsIn = (w: Row | undefined, key: string) => (w?.[key] as { in: string[] }).in;
  const count = (table: string, key: string, id: unknown) => ({ _count: { articles: h.t[table].filter((l) => l[key] === id).length } });

  const thing = (name: string, table: string, key: string) => ({
    findMany: async ({ where }: { where?: Row }) =>
      h.t[name].filter((r) => !where || idsIn(where, "id").includes(r.id as string)).map((r) => ({ ...r, photo: null, ...count(table, key, r.id) })),
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const r = h.t[name].find((x) => x.id === where.id);
      if (!r) throw new Error("No record was found for an update");
      Object.assign(r, data);
    },
    deleteMany: async ({ where }: { where: Row }) => {
      if (h.failOn === name) throw new Error("database went away");
      const gone = idsIn(where, "id");
      h.t[name] = h.t[name].filter((r) => !gone.includes(r.id as string));
      // what the schema's onDelete rules do
      h.t[table] = h.t[table].filter((l) => !gone.includes(l[key] as string));
      for (const r of h.t[name]) if (gone.includes(r.parentId as string)) r.parentId = null;
    },
  });
  // where: { writerId: { in } }, or { article: { writers: { some: { writerId: { in } } } } }
  const links = (table: string, key: string, plural: string) => {
    const matching = (where: Row) => {
      if (where[key]) return h.t[table].filter((l) => idsIn(where, key).includes(l[key] as string));
      const some = ((where.article as Row)[plural] as { some: Row }).some;
      const articles = new Set(h.t[table].filter((l) => idsIn(some, key).includes(l[key] as string)).map((l) => l.articleId));
      return h.t[table].filter((l) => articles.has(l.articleId));
    };
    return {
      findMany: async ({ where }: { where: Row }) => matching(where).map((l) => ({ ...l })),
      deleteMany: async ({ where }: { where: Row }) => {
        const gone = matching(where);
        h.t[table] = h.t[table].filter((l) => !gone.includes(l));
      },
      createMany: async ({ data }: { data: Row[] }) => {
        for (const d of data) {
          if (h.t[table].some((l) => l.articleId === d.articleId && l[key] === d[key])) throw new Error("Unique constraint failed");
          h.t[table].push({ ...d });
        }
      },
    };
  };
  const tx = {
    writer: thing("writer", "articleWriter", "writerId"),
    category: thing("category", "articleCategory", "categoryId"),
    articleWriter: links("articleWriter", "writerId", "writers"),
    articleCategory: links("articleCategory", "categoryId", "categories"),
    importItem: {
      findMany: async ({ where }: { where: { OR: { data: { array_contains: string[] } }[] } }) =>
        h.t.importItem.filter((i) => where.OR.some((o) => (i.data as { categoryIds: string[] }).categoryIds.includes(o.data.array_contains[0]))),
      update: async ({ where, data }: { where: Row; data: Row }) => Object.assign(h.t.importItem.find((i) => i.id === where.id)!, data),
    },
  };
  // Using `db` inside a transaction hangs forever on the local database, so here it fails.
  const outside = Object.fromEntries(
    Object.entries(tx).map(([name, model]) => [
      name,
      Object.fromEntries(
        Object.entries(model).map(([fn, run]) => [
          fn,
          async (a: never) => {
            if (h.inTx) throw new Error(`used db.${name}.${fn} inside a transaction`);
            return run(a);
          },
        ]),
      ),
    ]),
  );
  const $transaction = async (work: (t: unknown) => Promise<unknown>) => {
    const before = structuredClone(h.t);
    h.inTx = true;
    try {
      return await work(tx);
    } catch (e) {
      h.t = before;
      throw e;
    } finally {
      h.inTx = false;
    }
  };
  return { db: { ...outside, $transaction } };
});

import { mergeCategories, previewCategoryMerge } from "./categories";
import { countArticles, mergeLinks, mergeOrder, MIXED_TYPES } from "./plan";
import { mergeWriters, previewWriterMerge } from "./writers";

const writer = (id: string, more: Row = {}) => ({ id, name: id.toUpperCase(), slug: id, bio: "", photoId: null, ...more });
const cat = (id: string, parentId: string | null, sortOrder: number, more: Row = {}) => ({
  id, name: id, slug: id, description: "", type: "STANDARD", showInNav: true, parentId, sortOrder, ...more,
});
const linkRows = (key: string, lists: Record<string, string[]>) =>
  Object.entries(lists).flatMap(([articleId, ids]) => ids.map((id, position) => ({ articleId, [key]: id, position })));
/** { a1: ["x@0", "y@1"] }: each article's links with their stored positions. */
const stored = (table: string, key: string) => {
  const out: Record<string, string[]> = {};
  for (const l of [...h.t[table]].sort((a, b) => Number(a.position) - Number(b.position))) (out[l.articleId as string] ??= []).push(`${l[key]}@${l.position}`);
  return out;
};
const bylines = () => stored("articleWriter", "writerId");
const sections = () => stored("articleCategory", "categoryId");
/** "news(campus,politics) opinion" */
const tree = () => {
  const under = (p: string | null) => h.t.category.filter((c) => c.parentId === p).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  for (const p of [null, ...h.t.category.map((c) => c.id as string)]) expect(under(p).map((c) => c.sortOrder)).toEqual(under(p).map((_, i) => i));
  return under(null).map((c) => { const k = under(c.id as string); return k.length ? `${c.id}(${k.map((x) => x.id)})` : c.id; }).join(" ");
};
const find = (table: string, id: string) => h.t[table].find((r) => r.id === id)!;

beforeEach(() => {
  h.failOn = "";
  h.t = {
    writer: ["a", "b", "c", "x", "y"].map((id) => writer(id)),
    category: [cat("news", null, 0), cat("campus", "news", 0), cat("politics", "news", 1), cat("opinion", null, 1), cat("letters", "opinion", 0), cat("sports", null, 2), cat("games", null, 3, { type: "GAMES" })],
    articleWriter: [],
    articleCategory: [],
    importItem: [],
  };
});

describe("order and counts", () => {
  it("gives the kept one the earliest place, once", () => {
    expect(mergeOrder(["x", "b", "a", "y", "c"], new Set(["a", "b", "c"]), "a")).toEqual(["x", "a", "y"]);
  });
  it("renumbers positions that had gaps", () => {
    const links = [{ articleId: "1", id: "y", position: 7 }, { articleId: "1", id: "b", position: 3 }];
    expect(mergeLinks(links, new Set(["a", "b"]), "a")).toEqual([{ articleId: "1", id: "a", position: 0 }, { articleId: "1", id: "y", position: 1 }]);
  });
  it("counts an article shared by several only once", () => {
    const links = [["1", "a"], ["1", "b"], ["2", "b"], ["3", "a"]].map(([articleId, id]) => ({ articleId, id }));
    expect(countArticles(links, ["a", "b"])).toEqual({ total: 3, shared: 1, changed: { a: 2, b: 2 } });
  });
});

describe("merging writers", () => {
  it("merges three at once, keeping other writers and byline order", async () => {
    h.t.articleWriter = linkRows("writerId", { shared: ["x", "b", "a", "y"], all: ["c", "b", "a"], moved: ["y", "c"], own: ["a"], other: ["y", "x"] });
    expect(await mergeWriters({ ids: ["a", "b", "c"], keepId: "a" })).toEqual({ name: "A", removed: 2, articles: 3 });
    expect(bylines()).toEqual({ shared: ["x@0", "a@1", "y@2"], all: ["a@0"], moved: ["y@0", "a@1"], own: ["a@0"], other: ["y@0", "x@1"] });
    expect(h.t.writer.map((w) => w.id)).toEqual(["a", "x", "y"]);
  });

  it("fills in a missing bio and photo, from the one with most articles", async () => {
    h.t.writer = [writer("a"), writer("b", { bio: "B's bio" }), writer("c", { bio: "C's bio", photoId: "pc" })];
    h.t.articleWriter = linkRows("writerId", { 1: ["c"] });
    await mergeWriters({ ids: ["a", "b", "c"], keepId: "a" });
    expect(find("writer", "a")).toMatchObject({ bio: "C's bio", photoId: "pc" });
  });

  it("never replaces the kept writer's bio or photo", async () => {
    h.t.writer = [writer("a", { bio: "Mine", photoId: "pa" }), writer("b", { bio: "Other", photoId: "pb" })];
    await mergeWriters({ ids: ["a", "b"], keepId: "a" });
    expect(find("writer", "a")).toMatchObject({ bio: "Mine", photoId: "pa" });
  });

  it("changes nothing if any step fails", async () => {
    h.t.articleWriter = linkRows("writerId", { 1: ["b", "a"] });
    const before = structuredClone(h.t);
    h.failOn = "writer";
    await expect(mergeWriters({ ids: ["a", "b"], keepId: "a" })).rejects.toThrow();
    expect(h.t).toEqual(before);
  });

  it("refuses bad input and writers that are gone", async () => {
    const before = structuredClone(h.t);
    const bad: [string[], string, RegExp][] = [
      [["a"], "a", /at least two/],
      [["a", "a"], "a", /twice/],
      [["a", "b"], "c", /which one to keep/],
      [Array.from({ length: 21 }, (_, i) => `w${i}`), "w0", /at most 20/],
      [["a", "deleted"], "a", /already deleted or merged/],
      [["a", "deleted"], "deleted", /already deleted or merged/],
    ];
    for (const [ids, keepId, message] of bad) await expect(mergeWriters({ ids, keepId })).rejects.toThrow(message);
    await expect(previewWriterMerge(["a", "deleted"])).rejects.toThrow(/already deleted or merged/);
    expect(h.t).toEqual(before);
  });
});

describe("merging categories", () => {
  it("keeps each article's main category sensible", async () => {
    h.t.articleCategory = linkRows("categoryId", { both: ["sports", "opinion", "news"], moved: ["sports", "opinion"], own: ["news"] });
    await mergeCategories({ ids: ["news", "sports"], keepId: "news" });
    expect(sections()).toEqual({ both: ["news@0", "opinion@1"], moved: ["news@0", "opinion@1"], own: ["news@0"] });
    expect(tree()).toBe("news(campus,politics) opinion(letters) games");
  });

  it("moves subcategories under a top-level one, after its own", async () => {
    await mergeCategories({ ids: ["news", "opinion"], keepId: "opinion" });
    expect(tree()).toBe("opinion(letters,campus,politics) sports games");
  });

  it("moves subcategories to the top level when the kept one is a subcategory elsewhere", async () => {
    await mergeCategories({ ids: ["news", "letters"], keepId: "letters" });
    expect(tree()).toBe("opinion(letters) sports games campus politics");
  });

  it("merges a child into its parent", async () => {
    h.t.articleCategory = linkRows("categoryId", { 1: ["campus", "news"], 2: ["politics", "campus"] });
    await mergeCategories({ ids: ["news", "campus"], keepId: "news" });
    expect(tree()).toBe("news(politics) opinion(letters) sports games");
    expect(sections()).toEqual({ 1: ["news@0"], 2: ["politics@0", "news@1"] });
  });

  it("merges a parent into its child, which takes the parent's place", async () => {
    await mergeCategories({ ids: ["news", "campus"], keepId: "campus" });
    expect(tree()).toBe("campus(politics) opinion(letters) sports games");
  });

  it("merges a parent, its child and another parent into the child", async () => {
    await mergeCategories({ ids: ["sports", "opinion", "news", "politics"], keepId: "politics" });
    expect(tree()).toBe("politics(campus,letters) games");
  });

  it("fills in a missing description but never replaces one", async () => {
    find("category", "sports").description = "All about sports";
    await mergeCategories({ ids: ["news", "sports"], keepId: "news" });
    expect(find("category", "news").description).toBe("All about sports");
    find("category", "opinion").description = "Views";
    await mergeCategories({ ids: ["news", "opinion"], keepId: "news" });
    expect(find("category", "news").description).toBe("All about sports");
  });

  it("updates imported articles waiting for review, without repeats", async () => {
    h.t.importItem = [
      { id: "i1", data: { title: "One", categoryIds: ["sports", "opinion", "news"] } },
      { id: "i2", data: { title: "Two", categoryIds: ["opinion"] } },
    ];
    await mergeCategories({ ids: ["news", "sports"], keepId: "news" });
    expect(find("importItem", "i1").data).toEqual({ title: "One", categoryIds: ["news", "opinion"] });
    expect(find("importItem", "i2").data).toEqual({ title: "Two", categoryIds: ["opinion"] });
  });

  it("refuses to mix Games with standard categories, and categories that are gone", async () => {
    const before = structuredClone(h.t);
    await expect(mergeCategories({ ids: ["news", "games"], keepId: "news" })).rejects.toThrow(MIXED_TYPES);
    await expect(mergeCategories({ ids: ["news", "deleted"], keepId: "news" })).rejects.toThrow(/already deleted or merged/);
    await expect(previewCategoryMerge(["news", "deleted"])).rejects.toThrow(/already deleted or merged/);
    expect(h.t).toEqual(before);
  });
});
