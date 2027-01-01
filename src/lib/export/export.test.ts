import { mkdtemp, mkdir, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} })); // these tests never touch a database

import type { PrismaClient } from "@/generated/prisma/client";
import type { ArticleWithRelations } from "@/lib/queries";
import { textToDoc } from "@/lib/richtext";
import { archivePathFor, uploadUrlsIn } from "./uploads";
import { articleToPdf } from "./pdf";
import { richText, toRecord } from "./record";
import { inside, openArchive, restoreArchive } from "./restore";
import { articleToRtf, rtfEscape } from "./rtf";
import { articleToText, docToPlainText } from "./text";
import type { RenderContext } from "./types";
import { jpegOrientation } from "./upright";

const when = new Date("2026-03-04T12:00:00Z");
const article = {
  id: "a1", slug: "cafe", title: "Café {news}", subtitle: "", status: "DRAFT", publishedAt: null, createdAt: when, updatedAt: when,
  editionId: null, edition: null, imageId: null, image: null, imageCaption: "", imageAttribution: "",
  body: textToDoc("First.\n\nSecond."), citations: null, embedHtml: "", customValues: { custom_note: "private" },
  writers: ["Ana", "Bo", "Cy"].map((name) => ({ writer: { id: name, slug: name, name } })), categories: [],
} as unknown as ArticleWithRelations;
const fields = [{ key: "custom_note", label: "Note", type: "TEXT", builtIn: false }] as never;
const record = toRecord(article, fields, new Map(), () => null);
const ctx: RenderContext = { siteName: "The 1600", hidden: new Set(["custom_note"]), readUpload: async () => null };

describe("readable formats", () => {
  it("marks drafts, joins bylines, and leaves hidden fields out", async () => {
    const text = articleToText(record, ctx);
    expect(text).toContain("DRAFT (not published)");
    expect(text).toContain("By Ana, Bo and Cy");
    expect(text).toContain("First.\n\nSecond.");
    expect(text).not.toContain("private");
    expect(await articleToRtf(record, ctx)).not.toContain("private");
    expect(record.customFields[0].value).toBe("private"); // still in the JSON
  });

  it("prints the date only when the article shows it", async () => {
    const mupdf = await import("mupdf");
    for (const showDate of [true, false]) {
      const r = toRecord({ ...article, status: "PUBLISHED", publishedAt: when, showDate }, fields, new Map(), () => null);
      expect([r.publishedAt, r.showDate]).toEqual([when.toISOString(), showDate]); // the JSON always says both
      const pdf = mupdf.Document.openDocument(await articleToPdf(r, ctx), "application/pdf");
      for (const text of [articleToText(r, ctx), await articleToRtf(r, ctx), pdf.loadPage(0).toStructuredText("").asText()]) {
        expect(text.includes("Published March 4, 2026")).toBe(showDate);
      }
    }
  });

  it("keeps lists, quotes and links readable as plain text", () => {
    const li = (t: string) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: t }] }] });
    const link = [{ type: "link", attrs: { href: "https://x.org" } }];
    const doc = { type: "doc", content: [
      { type: "orderedList", attrs: { start: 3 }, content: [li("c"), li("d")] },
      { type: "paragraph", content: [{ type: "text", text: "a ", marks: link }, { type: "text", text: "link", marks: [...link, { type: "bold" }] }] },
    ] };
    expect(docToPlainText(doc)).toBe("3. c\n4. d\n\na link (https://x.org)");
  });

  it("escapes RTF control characters and non-English letters", () => {
    expect(rtfEscape("a{b}\\é中")).toBe("a\\{b\\}\\\\\\u233?\\u20013?");
  });

  it("makes a real PDF with accents in it", async () => {
    const mupdf = await import("mupdf");
    const doc = mupdf.Document.openDocument(await articleToPdf(record, ctx), "application/pdf");
    const words = doc.loadPage(0).toStructuredText("").asText();
    expect(words).toContain("Café {news}");
    expect(words).toContain("Page 1 of 1");
  });

  it("never drops words from a block it doesn't recognise", () => {
    const { html } = richText({ type: "doc", content: [{ type: "fromTheFuture", content: [{ type: "paragraph", content: [{ type: "text", text: "Kept <words>" }] }] }] });
    expect(html).toBe("<p>Kept &lt;words&gt;</p>");
  });
});

describe("file paths", () => {
  it("only accepts this site's uploads", () => {
    expect(archivePathFor("/uploads/media/a.jpg")).toBe("uploads/media/a.jpg");
    expect(archivePathFor("/uploads/%2e%2e/.env")).toBeNull();
    expect(archivePathFor("https://elsewhere.com/a.jpg")).toBeNull();
    expect([...uploadUrlsIn({ a: [{ src: "/uploads/x.png" }], b: "text /uploads/no.png" })]).toEqual(["/uploads/x.png"]);
  });

  it("refuses to write outside the folder being restored into", () => {
    expect(() => inside("/tmp/x", "../y")).toThrow(/Unsafe/);
  });
});

describe("opening an archive", () => {
  const make = async (manifest: object) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "export-test-"));
    await mkdir(path.join(dir, "top"));
    await writeFile(path.join(dir, "top", "manifest.json"), JSON.stringify(manifest));
    await writeFile(path.join(dir, "top", "a.txt"), "changed");
    return dir;
  };
  it("reports damaged files", async () => {
    const dir = await make({ format: "the-1600-archive", formatVersion: 1, files: [{ path: "a.txt", sha256: "0" }] });
    expect((await openArchive(dir)).damaged).toEqual(["a.txt"]);
  });
  it("refuses unknown folders and newer versions", async () => {
    await expect(openArchive(await make({ format: "other" }))).rejects.toThrow(/isn't an export/);
    await expect(openArchive(await make({ format: "the-1600-archive", formatVersion: 99 }))).rejects.toThrow(/newer version/);
  });
});

describe("restoring an article", () => {
  /** Restores one article into a pretend empty database; returns the row it would create. */
  async function restored(changes: object) {
    const file = path.join(await mkdtemp(path.join(os.tmpdir(), "export-test-")), "a.json");
    const lists = { editions: [], categories: [], writers: [], images: [], fields: [], files: [] };
    await writeFile(file, JSON.stringify({ format: "the-1600-article", formatVersion: 1, exportedAt: when, ...lists, site: null, article: { ...record, writers: [], ...changes } }));
    const create = vi.fn();
    const empty = { count: async () => 0, findMany: async () => [], findUnique: async () => null, findFirst: async () => null };
    const tx = { article: { ...empty, create }, writer: empty, media: empty, theme: empty, font: empty, $executeRaw: async () => 0, $queryRaw: async () => [] };
    const db = { ...tx, $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } as unknown as PrismaClient;
    await restoreArchive(await openArchive(file), db, async (p) => p);
    return create.mock.calls[0][0].data;
  }

  it("brings back the date and whether it's shown", async () => {
    expect(await restored({ publishedAt: "2026-03-04T12:00:00.000Z", showDate: true })).toMatchObject({ publishedAt: "2026-03-04T12:00:00.000Z", showDate: true });
  });
  it("hides the date for exports made before the setting existed", async () => {
    expect(await restored({ publishedAt: "2026-03-04T12:00:00.000Z", showDate: undefined })).toMatchObject({ publishedAt: "2026-03-04T12:00:00.000Z", showDate: false });
  });
});

it("reads which way up a phone photo is", () => {
  const exif = Buffer.from("ffd8ffe1002245786966000049492a0008000000010012010300010000000600000000000000ffda", "hex");
  expect(jpegOrientation(exif)).toBe(6);
  expect(jpegOrientation(Buffer.from("ffd8ffda", "hex"))).toBe(1);
});

describe("backup uploads", () => {
  it("joins pieces in order and refuses gaps, repeats and made-up ids", async () => {
    const { addPiece, discardUpload, startUpload, uploadPath } = await import("./upload");
    const { readFile } = await import("fs/promises");
    const id = await startUpload("My backup.ZIP");
    await addPiece(id, 0, Buffer.from("abc"));
    await addPiece(id, 3, Buffer.from("de"));
    await expect(addPiece(id, 3, Buffer.from("de"))).rejects.toThrow(/start again/);
    expect(await readFile(uploadPath(id)!, "utf8")).toBe("abcde");
    await discardUpload(id);
    await expect(addPiece(id, 5, Buffer.from("f"))).rejects.toThrow(/expired/);
    expect(uploadPath("../../etc/passwd")).toBeNull();
  });

  it("cleans up after a file that isn't a backup", async () => {
    const file = path.join(await mkdtemp(path.join(os.tmpdir(), "export-test-")), "x.zip");
    await writeFile(file, "not a zip");
    await expect(openArchive(file)).rejects.toThrow(/readable zip/);
  });
});
