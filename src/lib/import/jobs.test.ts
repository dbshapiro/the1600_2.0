/**
 * Deleting imports, against a tiny in-memory stand-in for the database. Like
 * the real one, a failed transaction puts everything back.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({ t: {} as Record<string, Row[]>, deletedFiles: [] as string[], failOn: "" }));

vi.mock("@/lib/db", () => {
  const matches = (row: Row, where: Row = {}) =>
    Object.entries(where).every(([k, want]) => {
      const v = row[k] ?? null;
      if (want === null || typeof want !== "object") return v === want;
      const w = want as { in?: unknown[]; not?: unknown };
      return (!w.in || w.in.includes(v)) && (!("not" in w) || v !== w.not);
    });
  const model = (name: string) => ({
    findMany: async ({ where }: { where?: Row }) => h.t[name].filter((r) => matches(r, where)),
    findUnique: async ({ where }: { where: Row }) => {
      const r = h.t[name].find((x) => matches(x, where));
      return r ? { ...r, files: h.t.importFile.filter((f) => f.jobId === r.id), items: h.t.importItem.filter((i) => i.jobId === r.id) } : null;
    },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const r = h.t[name].find((x) => matches(x, where));
      if (!r) throw new Error("No record was found for an update");
      return Object.assign(r, data);
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const hits = h.t[name].filter((r) => matches(r, where));
      hits.forEach((r) => Object.assign(r, data));
      return { count: hits.length };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      if (h.failOn === name) throw new Error("database went away");
      const gone = h.t[name].filter((r) => matches(r, where));
      h.t[name] = h.t[name].filter((r) => !gone.includes(r));
      const ids = gone.map((r) => r.id);
      // what the schema's onDelete rules do
      if (name === "importJob") for (const c of ["importFile", "importItem"]) h.t[c] = h.t[c].filter((r) => !ids.includes(r.jobId));
      if (name === "article") h.t.contentFlag = h.t.contentFlag.filter((r) => !ids.includes(r.articleId));
      return { count: gone.length };
    },
  });
  const db: Record<string, unknown> = Object.fromEntries(
    ["importJob", "importFile", "importItem", "contentFlag", "article", "media", "category", "writer", "edition"].map((n) => [n, model(n)]),
  );
  db.importJob = { ...model("importJob"), findUniqueOrThrow: model("importJob").findUnique };
  db.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => {
    const before = structuredClone(h.t);
    try {
      return await fn(db);
    } catch (e) {
      h.t = before;
      throw e;
    }
  };
  return { db };
});
vi.mock("./files", () => ({
  PDF_MIME: "application/pdf",
  DOCX_MIME: "docx",
  readStoredFile: async () => new Uint8Array(),
  deleteStoredFile: async (u: string) => void h.deletedFiles.push(u),
}));
vi.mock("@/lib/storage", () => ({ storeFile: async (_d: unknown, name: string) => `/uploads/imports/new-${name}` }));
vi.mock("./pdf", () => ({
  extractPdf: async () => ({ pageCount: 1, layouts: [], previews: [{ page: 1, png: new Uint8Array(), width: 1, height: 1 }] }),
}));
// The import is deleted while its file is still being read.
vi.mock("./ocr", () => ({
  MIN_TEXT_CHARS: 0,
  ocrImageOnlyPages: async () => {
    const { deleteImportJob } = await import("./jobs");
    await deleteImportJob("j1");
    return { layouts: [], ocrPages: [], confidence: null };
  },
}));
vi.mock("@/lib/ai", () => ({ getActiveAi: async () => null }));

const { deleteImportJob, importContents } = await import("./jobs");
const { processJob } = await import("./process");

const ids = (table: string) => h.t[table].map((r) => r.id);

beforeEach(() => {
  h.deletedFiles = [];
  h.failOn = "";
  h.t = {
    category: [],
    writer: [],
    edition: [],
    importJob: [{ id: "j1" }, { id: "j2" }],
    importFile: [
      {
        id: "f1",
        jobId: "j1",
        filename: "fall.pdf",
        mime: "application/pdf",
        status: "READY",
        url: "/uploads/imports/fall.pdf",
        pages: [{ page: 1, url: "/uploads/imports/p1.png" }],
        images: [{ id: "a", url: "/uploads/imports/used.jpg" }, { id: "b", url: "/uploads/imports/unused.jpg" }],
      },
      { id: "f2", jobId: "j2", filename: "x.pdf", url: "/uploads/imports/x.pdf", pages: [], images: [] },
    ],
    importItem: [
      { id: "i1", jobId: "j1", articleId: "draft", data: {} },
      { id: "i2", jobId: "j1", articleId: "live", data: {} },
      { id: "i3", jobId: "j1", articleId: "deleted-earlier", data: {} },
      { id: "i4", jobId: "j1", articleId: null, data: {} },
      { id: "i5", jobId: "j1", articleId: null, data: { skip: true } },
      { id: "i6", jobId: "j2", articleId: "other", data: {} },
    ],
    article: [
      { id: "draft", status: "DRAFT" },
      { id: "live", status: "PUBLISHED" },
      { id: "other", status: "PUBLISHED" },
    ],
    contentFlag: [
      { id: "on-article", importJobId: "j1", articleId: "draft" },
      { id: "on-item", importJobId: "j1", importItemId: "i4", articleId: null },
      { id: "on-job", importJobId: "j1", articleId: null },
      { id: "other-job", importJobId: "j2", articleId: null },
    ],
    media: [{ id: "m", url: "/uploads/imports/used.jpg" }],
  };
});

describe("importContents", () => {
  it("counts only articles that still exist, and not items left out in review", async () => {
    expect(await importContents("j1")).toEqual({ filename: "fall.pdf", fileCount: 1, notMade: 1, drafts: 1, published: 1 });
    expect(await importContents("gone")).toBeNull();
  });
});

describe("deleteImportJob", () => {
  it("keeps every article and its flags unless asked, and files a photo still uses", async () => {
    await deleteImportJob("j1");
    expect(ids("importJob")).toEqual(["j2"]);
    expect(ids("article")).toEqual(["draft", "live", "other"]);
    expect(ids("contentFlag")).toEqual(["on-article", "other-job"]);
    expect(h.deletedFiles).toEqual(["/uploads/imports/fall.pdf", "/uploads/imports/p1.png", "/uploads/imports/unused.jpg"]);
  });

  it("deletes only this import's articles when asked", async () => {
    await deleteImportJob("j1", { articles: 2 });
    expect(ids("article")).toEqual(["other"]);
    expect(ids("contentFlag")).toEqual(["other-job"]);
  });

  it("keeps an article another import also points to", async () => {
    h.t.importItem.push({ id: "i7", jobId: "j2", articleId: "live", data: {} });
    expect(await importContents("j1")).toMatchObject({ drafts: 1, published: 0 });
    await deleteImportJob("j1", { articles: 1 });
    expect(ids("article")).toEqual(["live", "other"]);
  });

  it("deletes nothing if the number of articles isn't what the person agreed to", async () => {
    await expect(deleteImportJob("j1", { articles: 1 })).rejects.toThrow("have changed");
    expect(ids("importJob")).toEqual(["j1", "j2"]);
    expect(ids("article")).toHaveLength(3);
    expect(h.deletedFiles).toEqual([]);
  });

  it("leaves everything in place, files included, if it fails partway", async () => {
    const before = structuredClone(h.t);
    h.failOn = "importJob"; // the last step, after articles and flags
    await expect(deleteImportJob("j1", { articles: 2 })).rejects.toThrow("database went away");
    expect(h.t).toEqual(before);
    expect(h.deletedFiles).toEqual([]);
  });

  it("does nothing for an import that's already gone", async () => {
    await expect(deleteImportJob("gone")).resolves.toBeUndefined();
    expect(ids("importJob")).toEqual(["j1", "j2"]);
  });
});

describe("processJob", () => {
  it("stops cleanly and leaves no files behind when the import is deleted meanwhile", async () => {
    h.t.importFile[0].status = "PENDING";
    await expect(processJob("j1")).rejects.toThrow("This import was deleted.");
    expect(h.deletedFiles).toContain("/uploads/imports/new-page-1.png");
    expect(ids("importItem")).toEqual(["i6"]);
    expect(ids("contentFlag")).toEqual(["on-article", "other-job"]);
  });
});
