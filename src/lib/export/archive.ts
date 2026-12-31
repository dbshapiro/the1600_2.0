import "server-only";
import { createHash } from "crypto";
import { readFile } from "fs/promises";
import path from "path";
import { PassThrough, Readable } from "stream";
import yazl from "yazl";
import { db } from "@/lib/db";
import { isBlobUrl, readStoredFile } from "@/lib/import/files";
import { fontRows } from "@/lib/fonts/backup";
import { articleInclude } from "@/lib/queries";
import { slugify } from "@/lib/slug";
import { loadSupporting, loadWholeSiteExtras, scopeLabel, scopeWhere, type Supporting } from "./load";
import { articleToPdf } from "./pdf";
import { readMe } from "./readme";
import { toRecord } from "./record";
import { articleToRtf } from "./rtf";
import { articleToText } from "./text";
import { upright } from "./upright";
import { ARCHIVE_FORMAT, ARTICLE_FORMAT, FORMAT_VERSION, without, type ArticleRecord, type ReadableFormat, type RenderContext, type Scope } from "./types";

/** Where an uploaded file goes inside an archive; null for addresses that aren't our uploads. */
export function archivePathFor(url: string): string | null {
  let rel: string;
  if (url.startsWith("/uploads/")) rel = url.slice(1).split("?")[0];
  else if (isBlobUrl(url)) rel = "uploads/blob" + new URL(url).pathname;
  else return null;
  try {
    rel = decodeURIComponent(rel);
  } catch {
    return null;
  }
  return rel.split("/").some((p) => p === ".." || p === "." || p === "") || rel.includes("\\") ? null : rel;
}

/** Find every uploaded file mentioned anywhere inside a JSON value. */
export function uploadUrlsIn(value: unknown, found = new Set<string>()): Set<string> {
  if (typeof value === "string") {
    if (archivePathFor(value)) found.add(value);
  } else if (value && typeof value === "object") Object.values(value).forEach((v) => uploadUrlsIn(v, found));
  return found;
}

async function readUpload(url: string): Promise<Uint8Array | null> {
  if (!archivePathFor(url)) return null;
  try {
    return await readStoredFile(url);
  } catch {
    return null;
  }
}

/** Photos as readable formats need them: turned the right way up. */
async function readPhoto(url: string) {
  const data = await readUpload(url);
  return data && upright(data).catch(() => data);
}

function renderContext({ settings, fields }: Supporting): RenderContext {
  return {
    siteName: settings?.siteName ?? "The 1600",
    hidden: new Set(fields.filter((f) => !f.showOnArticlePage).map((f) => f.key)),
    readUpload: readPhoto,
  };
}

async function loadRecord(id: string, { fields, images }: Supporting, fileFor: (url: string) => string | null) {
  const a = await db.article.findUnique({ where: { id }, include: articleInclude });
  return a && toRecord(a, fields, new Map(images.map((m) => [m.id, m])), fileFor);
}

async function render(a: ArticleRecord, format: ReadableFormat, ctx: RenderContext): Promise<Uint8Array | string> {
  if (format === "pdf") return articleToPdf(a, ctx);
  if (format === "rtf") return articleToRtf(a, ctx);
  return articleToText(a, ctx);
}

const today = () => new Date().toLocaleDateString("en-CA"); // the en-CA date style is YYYY-MM-DD
const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const imageRows = (s: Supporting, fileFor: (url: string) => string | null) =>
  s.images.map((m) => ({ id: m.id, url: m.url, file: fileFor(m.url), mime: m.mime, width: m.width, height: m.height, alt: m.alt, createdAt: m.createdAt }));
const siteRow = (s: Supporting) => {
  return s.settings ? without(s.settings, "id") : {};
};

// ---------- One article → one file ----------

const MIME = { pdf: "application/pdf", rtf: "application/rtf", txt: "text/plain; charset=utf-8", json: "application/json; charset=utf-8" };

export async function exportArticle(id: string, format: ReadableFormat | "json") {
  const scope: Scope = { type: "articles", ids: [id] };
  const s = await loadSupporting(scope, { id });
  const a = await loadRecord(id, s, archivePathFor);
  if (!a) return null;
  const filename = `${a.slug}${a.edition ? `-${a.edition.slug}` : ""}.${format}`;
  if (format !== "json") return { filename, mime: MIME[format], data: await render(a, format, renderContext(s)) };

  const files = [];
  for (const url of uploadUrlsIn([a, s.images, s.settings])) {
    const data = await readUpload(url);
    if (data) files.push({ url, file: archivePathFor(url), dataBase64: Buffer.from(data).toString("base64") });
  }
  const have = new Set(files.map((f) => f.url));
  const fileFor = (url: string) => (have.has(url) ? archivePathFor(url) : null);
  if (a.image) a.image.file = fileFor(a.image.url);
  const data = json({
    format: ARTICLE_FORMAT,
    formatVersion: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    article: a,
    editions: s.editions,
    categories: s.categories,
    writers: s.writers,
    images: imageRows(s, fileFor),
    fields: s.fields,
    site: siteRow(s),
    files,
  });
  return { filename, mime: MIME.json, data };
}

// ---------- Many articles → a zip ----------

export type ArchiveOptions = { scope: Scope; formats: ReadableFormat[]; includeDrafts: boolean; includeImports: boolean };

/**
 * Start building a zip and return a stream of it right away. Files are made
 * one at a time, each only once the browser has taken the previous one, so a
 * large archive never has to fit in the server's memory.
 */
export async function exportArchive(opts: ArchiveOptions) {
  const label = await scopeLabel(opts.scope);
  if (label === null) return null;
  const where = await scopeWhere(opts.scope, opts.includeDrafts);
  const s = await loadSupporting(opts.scope, where);
  const siteName = s.settings?.siteName ?? "The 1600";
  const name = `${slugify(siteName)}-${slugify(label)}-${today()}`;

  const zip = new yazl.ZipFile();
  const out = new PassThrough();
  zip.outputStream.pipe(out);
  zip.on("error", (e) => out.destroy(e as Error));
  // An error breaks the download on purpose: a visibly failed backup is
  // better than a zip that looks fine but is missing things.
  writeArchive(zip, name, label, siteName, where, s, opts).catch((e) => {
    console.error("Export failed:", e);
    out.destroy(e instanceof Error ? e : new Error(String(e)));
  });
  return { filename: `${name}.zip`, stream: out };
}

async function writeArchive(
  zip: yazl.ZipFile,
  folder: string,
  label: string,
  siteName: string,
  where: Awaited<ReturnType<typeof scopeWhere>>,
  s: Supporting,
  opts: ArchiveOptions,
) {
  const listing: { path: string; bytes: number; sha256: string }[] = [];
  const problems: string[] = [];

  /** Add one file, and wait until it has been sent. */
  async function add(file: string, content: Uint8Array | string, list = true) {
    const data = Buffer.from(content as Uint8Array);
    if (list) listing.push({ path: file, bytes: data.length, sha256: createHash("sha256").update(data).digest("hex") });
    const compress = !/\.(jpe?g|png|pdf|docx|woff2)$/i.test(file); // these are already compressed
    await new Promise<void>((done, fail) => {
      zip.addReadStreamLazy(`${folder}/${file}`, { compress }, (cb) => {
        const stream = Readable.from([data], { objectMode: false });
        stream.on("close", done).on("error", fail);
        cb(null, stream);
      });
    });
  }

  // Uploaded files first, so everything after knows which ones really exist.
  const files: { url: string; file: string }[] = [];
  const stored = new Map<string, string | null>();
  async function addUploads(urls: Iterable<string>) {
    for (const url of urls) {
      const file = archivePathFor(url);
      if (!file || stored.has(url)) continue;
      const data = await readUpload(url);
      stored.set(url, data ? file : null);
      if (!data) {
        problems.push(`File missing on the server: ${url}`);
        continue;
      }
      files.push({ url, file });
      await add(file, data);
    }
  }
  const fileFor = (url: string) => stored.get(url) ?? null;

  const extras = opts.scope.type === "all" ? await loadWholeSiteExtras(opts.includeImports) : null;
  const ids = (await db.article.findMany({ where, select: { id: true }, orderBy: [{ edition: { sortOrder: "desc" } }, { createdAt: "asc" }] })).map((a) => a.id);

  // Goes in first so it's the first thing someone sees when listing the zip.
  await add("READ ME FIRST.txt", readMe({ siteName, label, articles: ids.length, date: new Date(), formats: opts.formats, whole: !!extras, imports: !!extras?.imports }));
  await add("rebuild_website.py", await readFile(path.join(process.cwd(), "scripts", "rebuild_website.py")));
  await add("ARCHIVE-FORMAT.md", await readFile(path.join(process.cwd(), "docs", "ARCHIVE-FORMAT.md")));

  await addUploads(s.images.map((m) => m.url));
  if (extras) await addUploads(uploadUrlsIn(extras.fonts));
  if (extras?.imports) await addUploads(uploadUrlsIn(extras.imports));

  const ctx = renderContext(s);
  let written = 0;
  for (const id of ids) {
    let a = await loadRecord(id, s, fileFor);
    if (!a) continue; // deleted while the export was running
    await addUploads(uploadUrlsIn(a)); // photos placed inside the text
    if (a.image && !a.image.file) a = { ...a, image: { ...a.image, file: fileFor(a.image.url) } };
    const at = `${a.edition?.slug ?? "no-edition"}/${a.slug}`;
    await add(`data/articles/${at}.json`, json(a));
    for (const f of opts.formats) await add(`${f === "txt" ? "text" : f}/${at}.${f}`, await render(a, f, ctx));
    written++;
  }

  const images = imageRows(s, fileFor);
  await add("data/editions.json", json(s.editions));
  await add("data/categories.json", json(s.categories));
  await add("data/writers.json", json(s.writers));
  await add("data/fields.json", json(s.fields));
  await add("data/images.json", json(images));
  await add("data/site.json", json(siteRow(s)));
  if (extras) {
    await add("data/homepage.json", json(extras.homepage));
    await add("data/themes.json", json(extras.themes));
    await add("data/fonts.json", json(fontRows(extras.fonts, fileFor)));
    await add("data/flags.json", json(extras.flags));
    if (extras.imports) await add("data/imports.json", json(extras.imports));
  }
  await add("data/files.json", json(files));
  if (problems.length) await add("PROBLEMS.txt", `These could not be included in this export:\n\n${problems.join("\n")}\n`);

  await add(
    "manifest.json",
    json({
      format: ARCHIVE_FORMAT,
      formatVersion: FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      siteName,
      scope: { type: opts.scope.type, label },
      includesDrafts: opts.includeDrafts,
      counts: { articles: written, editions: s.editions.length, categories: s.categories.length, writers: s.writers.length, images: images.length },
      problems,
      files: listing,
    }),
    false,
  );
  zip.end();
}
