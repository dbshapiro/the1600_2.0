import { isDesignId, ownDesignId, ownerOf } from "@/lib/homepage/designs";
import { createHash } from "crypto";
import { createWriteStream } from "fs";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { pipeline } from "stream/promises";
import { promisify } from "util";
import yauzl from "yauzl";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { slugTakenInEdition } from "@/lib/articles/slugs";
import { checkFonts, restoreFonts, withKnownFonts, type CheckedFont } from "@/lib/fonts/backup";
import { knownFonts, takeTurn } from "@/lib/fonts/library";
import { uniqueSlug } from "@/lib/slug";
import { themeNameKey, themeShape } from "@/lib/themes";
import { planThemes } from "./restore-themes";
import { ARCHIVE_FORMAT, ARTICLE_FORMAT, FORMAT_VERSION, without, type ArticleRecord } from "./types";

/**
 * Load an exported archive back into the CMS (`npm run restore`).
 * It only ever ADDS: things already on the site are matched and left alone,
 * so running it twice, or on a site that's in use, can't lose work.
 */

// ---------- Opening an archive ----------

export type Archive = { temp: string | null; dir: string; label: string; exportedAt: string; damaged: string[] };

/** Accepts a .zip, an unpacked folder, or a single-article .json. */
export async function openArchive(input: string): Promise<Archive> {
  const info = await stat(input).catch(() => null);
  if (!info) throw new Error(`Can't find ${input}`);
  if (!info.isFile()) return readArchive(input, null);
  const temp = await mkdtemp(path.join(os.tmpdir(), "the1600-restore-"));
  try {
    if (/\.json$/i.test(input)) await unpackArticleJson(input, temp);
    else await unzip(input, temp);
    return await readArchive(temp, temp);
  } catch (e) {
    await rm(temp, { recursive: true, force: true });
    throw e;
  }
}

/** Delete the unpacked copy. (An unzipped folder someone pointed us at is theirs, and stays.) */
export async function closeArchive(a: Archive) {
  if (a.temp) await rm(a.temp, { recursive: true, force: true });
}

async function readArchive(dir: string, temp: string | null): Promise<Archive> {
  // The zip holds one top-level folder; step into it.
  if (!(await exists(path.join(dir, "manifest.json")))) {
    const inner = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && e.name !== "__MACOSX");
    if (inner.length === 1) dir = path.join(dir, inner[0].name);
  }
  const manifest = await readJson<Manifest | null>(dir, "manifest.json", null);
  if (manifest?.format !== ARCHIVE_FORMAT) throw new Error("This isn't an export made by The 1600 (no valid manifest.json inside).");
  checkVersion(manifest.formatVersion);

  const damaged: string[] = [];
  for (const f of manifest.files ?? []) {
    const data = await readFile(inside(dir, f.path)).catch(() => null);
    if (!data || sha256(data) !== f.sha256) damaged.push(f.path);
  }
  return { temp, dir, label: manifest.scope?.label ?? "", exportedAt: manifest.exportedAt, damaged };
}

type Manifest = { format: string; formatVersion: number; exportedAt: string; scope?: { label: string }; files?: { path: string; sha256: string }[] };

const sha256 = (d: Uint8Array) => createHash("sha256").update(d).digest("hex");
const exists = (p: string) => stat(p).then(() => true, () => false);

function checkVersion(v: unknown) {
  if (typeof v !== "number" || v > FORMAT_VERSION) throw new Error("This export was made by a newer version of the software. Update this copy, then try again.");
}

/** Join a path from an archive to a folder, refusing any that would escape it ("../../etc"). */
export function inside(dir: string, rel: string): string {
  const root = path.resolve(dir);
  const full = path.resolve(root, rel);
  if (!full.startsWith(root + path.sep)) throw new Error(`Unsafe file path in the archive: ${rel}`);
  return full;
}

async function readJson<T>(dir: string, rel: string, fallback: T): Promise<T> {
  const text = await readFile(inside(dir, rel), "utf8").catch(() => null);
  if (text === null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${rel} in the archive is damaged and can't be read.`);
  }
}

async function unzip(file: string, dir: string) {
  const open = promisify<string, yauzl.Options, yauzl.ZipFile>(yauzl.open);
  const zip = await open(file, { lazyEntries: true }).catch(() => {
    throw new Error("That file isn't a readable zip. If the download was cut off, download it again.");
  });
  const openEntry = promisify(zip.openReadStream.bind(zip)) as (e: yauzl.Entry) => Promise<NodeJS.ReadableStream>;
  await new Promise<void>((done, fail) => {
    zip.on("entry", async (e: yauzl.Entry) => {
      try {
        if (!e.fileName.endsWith("/")) {
          const dest = inside(dir, e.fileName);
          await mkdir(path.dirname(dest), { recursive: true });
          await pipeline(await openEntry(e), createWriteStream(dest));
        }
        zip.readEntry();
      } catch (err) {
        fail(err);
      }
    });
    zip.on("end", done).on("error", () => fail(new Error("That zip is damaged. If you have another copy, use that one.")));
    zip.readEntry();
  });
}

/** Lay a single-article file out as a normal archive folder, so the rest needs no special case. */
async function unpackArticleJson(file: string, dir: string) {
  const j = await readFile(file, "utf8").then(JSON.parse).catch(() => null);
  if (j?.format !== ARTICLE_FORMAT) throw new Error("This JSON file isn't an article exported from The 1600.");
  checkVersion(j.formatVersion);
  const put = async (rel: string, data: string | Uint8Array) => {
    const dest = inside(dir, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, data);
  };
  for (const f of j.files ?? []) await put(f.file, Buffer.from(f.dataBase64, "base64"));
  for (const k of ["editions", "categories", "writers", "images", "fields", "site"]) await put(`data/${k}.json`, JSON.stringify(j[k]));
  await put("data/files.json", JSON.stringify((j.files ?? []).map((f: { url: string; file: string }) => ({ url: f.url, file: f.file }))));
  await put("data/articles/article.json", JSON.stringify(j.article));
  await put("manifest.json", JSON.stringify({ format: ARCHIVE_FORMAT, formatVersion: j.formatVersion, exportedAt: j.exportedAt, scope: { label: j.article.title } }));
}

// ---------- Loading it ----------

/** Puts one file where the site can serve it; returns its web address. */
export type StoreUpload = (archivePath: string, data: Uint8Array) => Promise<string>;
type Row = Record<string, unknown> & { id: string };
export type RestoreResult = { fresh: boolean; added: Record<string, number>; alreadyThere: Record<string, number>; notes: string[] };

export async function restoreArchive(archive: Archive, db: PrismaClient, store: StoreUpload, opts: { dryRun?: boolean } = {}): Promise<RestoreResult> {
  const { dir } = archive;
  const rows = (name: string) => readJson<Row[]>(dir, `data/${name}.json`, []);
  // A brand-new site also takes on the archive's design, field order and front
  // page. A site that's in use keeps its own.
  const fresh = (await db.article.count()) + (await db.writer.count()) + (await db.media.count()) === 0;
  const result: RestoreResult = { fresh, added: {}, alreadyThere: {}, notes: [] };
  const tally = (kind: string, isNew: boolean) => {
    const side = isNew ? result.added : result.alreadyThere;
    side[kind] = (side[kind] ?? 0) + 1;
  };

  const fonts = await checkFonts(await readJson<unknown>(dir, "data/fonts.json", null), (file) => readFile(inside(dir, file)).catch(() => null));
  result.notes.push(...fonts.notes);

  // Files go first; old web addresses are then swapped for new ones everywhere.
  const moved = new Map<string, string>();
  for (const f of await readJson<{ url: string; file: string }[]>(dir, "data/files.json", [])) {
    if (/\.woff2$/i.test(f.file)) continue; // fonts have their own checks, above
    // Uploads are public, so a doctored backup mustn't be able to plant a web page among them.
    if (/\.(html?|xhtml|svg|xml|m?js)$/i.test(f.file)) {
      result.notes.push(`Left out, because it isn't a photo or document: ${f.file}`);
      continue;
    }
    const data = await readFile(inside(dir, f.file)).catch(() => null);
    if (!data) {
      result.notes.push(`Missing from the archive: ${f.file}`);
      continue;
    }
    if (!opts.dryRun) moved.set(f.url, await store(f.file, data));
  }
  const fontFiles = new Map<string, string>(); // file in the archive → its new web address
  if (!opts.dryRun) for (const font of fonts.good) for (const [file, data] of font.files) fontFiles.set(file, await store(file, data));
  const relocate = <T>(v: T) => swapStrings(v, moved);

  const articles = await readArticles(dir);
  const data = {
    images: relocate(await rows("images")),
    editions: await rows("editions"),
    categories: await rows("categories"),
    writers: await rows("writers"),
    fields: await rows("fields"),
    site: await readJson<Record<string, unknown> | null>(dir, "data/site.json", null),
    homepage: await readJson<{ layout: Row | null; designs?: Row[]; snapshots: Row[] } | null>(dir, "data/homepage.json", null),
    themes: await readJson<unknown>(dir, "data/themes.json", null),
    fonts: fonts.good,
    fontFiles,
    flags: await rows("flags"),
    imports: relocate(await readJson<{ jobs: Row[]; files: Row[]; items: Row[] } | null>(dir, "data/imports.json", null)),
    articles: relocate(articles),
  };

  class DryRun extends Error {}
  try {
    // One transaction: if anything fails, the database is left exactly as it was.
    await db.$transaction(async (tx) => {
      await loadRows(tx, data, { fresh, tally, notes: result.notes });
      if (opts.dryRun) throw new DryRun();
    }, { timeout: 30 * 60_000, maxWait: 60_000 });
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
  }
  return result;
}

/** Replace whole strings anywhere inside a JSON value (old web address → new, old id → new). */
function swapStrings<T>(v: T, map: Map<string, string>): T {
  if (typeof v === "string") return (map.get(v) ?? v) as T;
  if (Array.isArray(v)) return v.map((x) => swapStrings(x, map)) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swapStrings(x, map)])) as T;
  return v;
}

async function readArticles(dir: string): Promise<ArticleRecord[]> {
  const root = path.join(dir, "data", "articles");
  const names = await readdir(root, { recursive: true }).catch(() => [] as string[]);
  const out: ArticleRecord[] = [];
  for (const n of names.filter((n) => n.endsWith(".json")).sort()) out.push(await readJson(root, n, null as never));
  return out;
}

type Data = {
  images: Row[]; editions: Row[]; categories: Row[]; writers: Row[]; fields: Row[]; flags: Row[];
  site: Record<string, unknown> | null;
  homepage: { layout: Row | null; designs?: Row[]; snapshots: Row[] } | null;
  themes: unknown;
  fonts: CheckedFont[];
  fontFiles: Map<string, string>;
  imports: { jobs: Row[]; files: Row[]; items: Row[] } | null;
  articles: ArticleRecord[];
};

async function loadRows(tx: Prisma.TransactionClient, d: Data, ctx: { fresh: boolean; tally: (kind: string, isNew: boolean) => void; notes: string[] }) {
  const { fresh, tally, notes } = ctx;

  /**
   * Match each row to one already on the site (same id, or same slug/key), else
   * create it. Returns old id → id on this site.
   */
  async function merge(kind: string, rows: Row[], find: (r: Row) => Promise<{ id: string } | null>, create: (r: Row) => Promise<unknown>) {
    const ids = new Map<string, string>();
    for (const r of rows) {
      const found = await find(r);
      if (!found) await create(r);
      tally(kind, !found);
      ids.set(r.id, found?.id ?? r.id);
    }
    return ids;
  }
  const str = (v: unknown) => String(v ?? "");

  const imageIds = await merge("photo", d.images,
    (r) => tx.media.findUnique({ where: { id: r.id } }),
    (r) => tx.media.create({ data: without(r, "file") as unknown as Prisma.MediaUncheckedCreateInput }));
  const image = (id: unknown) => (typeof id === "string" ? imageIds.get(id) ?? null : null);

  const editionIds = await merge("edition", d.editions,
    (r) => tx.edition.findFirst({ where: { OR: [{ id: r.id }, { slug: str(r.slug) }, { season: r.season as "FALL", year: Number(r.year) }] } }),
    (r) => tx.edition.create({ data: r as unknown as Prisma.EditionUncheckedCreateInput }));

  // On a new site, a match is only a starter edition: give it the original's name.
  if (fresh) for (const r of d.editions) await tx.edition.update({ where: { id: editionIds.get(r.id)! }, data: without(r, "id") as Prisma.EditionUpdateInput });

  // Parents before children, so a subsection's parent already exists.
  const parentsFirst = [...d.categories].sort((a, b) => depth(a, d.categories) - depth(b, d.categories));
  const categoryIds = new Map<string, string>();
  for (const r of parentsFirst) {
    const parentId = r.parentId ? categoryIds.get(str(r.parentId)) ?? null : null;
    const found = await tx.category.findFirst({ where: { OR: [{ id: r.id }, { slug: str(r.slug) }] } });
    const values = without({ ...r, parentId }, "id");
    if (!found) await tx.category.create({ data: { ...values, id: r.id } as unknown as Prisma.CategoryUncheckedCreateInput });
    // On a new site the match is one of the starter sections: make it look like the original.
    else if (fresh) await tx.category.update({ where: { id: found.id }, data: values as unknown as Prisma.CategoryUncheckedUpdateInput });
    categoryIds.set(r.id, found?.id ?? r.id);
    tally("section", !found);
  }

  const writerIds = await merge("writer", d.writers,
    (r) => tx.writer.findFirst({ where: { OR: [{ id: r.id }, { slug: str(r.slug) }] } }),
    (r) => tx.writer.create({ data: { ...r, photoId: image(r.photoId) } as unknown as Prisma.WriterUncheckedCreateInput }));

  for (const { id, ...r } of d.fields) {
    const found = await tx.fieldDefinition.findUnique({ where: { key: str(r.key) } });
    if (!found) await tx.fieldDefinition.create({ data: { id, ...r } as unknown as Prisma.FieldDefinitionCreateInput });
    else if (fresh) await tx.fieldDefinition.update({ where: { key: str(r.key) }, data: r as Prisma.FieldDefinitionUpdateInput });
    tally("article field", !found);
  }

  const articleIds = new Map<string, string>();
  for (const a of d.articles) {
    const found = await tx.article.findUnique({ where: { id: a.id }, select: { id: true } });
    tally("article", !found);
    articleIds.set(a.id, a.id);
    if (found) continue;
    const editionId = a.edition ? editionIds.get(a.edition.id) ?? null : null;
    const slug = await uniqueSlug(a.slug, slugTakenInEdition(tx, editionId));
    if (slug !== a.slug) notes.push(`“${a.title}” was added as “${slug}”, because another article already uses the address “${a.slug}”.`);
    await tx.article.create({
      data: {
        id: a.id,
        slug,
        title: a.title,
        subtitle: a.subtitle,
        status: a.status,
        editionId,
        imageId: image(a.image?.id),
        imageCaption: a.imageCaption,
        imageAttribution: a.imageAttribution,
        body: (a.body.doc ?? undefined) as Prisma.InputJsonValue | undefined,
        citations: (a.citations.doc ?? undefined) as Prisma.InputJsonValue | undefined,
        embedHtml: a.embedHtml,
        customValues: Object.fromEntries(a.customFields.map((f) => [f.key, f.type === "IMAGE" ? image(f.value) : f.value])) as Prisma.InputJsonValue,
        publishedAt: a.publishedAt,
        showDate: a.showDate === true, // older exports don't have it
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
        writers: { create: a.writers.flatMap((w, position) => (writerIds.has(w.id) ? [{ writerId: writerIds.get(w.id)!, position }] : [])) },
        categories: { create: a.categories.flatMap((c, position) => (categoryIds.has(c.id) ? [{ categoryId: categoryIds.get(c.id)!, position }] : [])) },
      },
    });
  }

  if (d.imports) {
    const newJobs = new Set((await merge("import", d.imports.jobs,
      (r) => tx.importJob.findUnique({ where: { id: r.id } }),
      (r) => tx.importJob.create({ data: { ...r, editionId: r.editionId ? editionIds.get(str(r.editionId)) ?? null : null } as unknown as Prisma.ImportJobUncheckedCreateInput }))).values());
    for (const r of d.imports.files) {
      if (newJobs.has(str(r.jobId)) && !(await tx.importFile.findUnique({ where: { id: r.id } }))) await tx.importFile.create({ data: r as unknown as Prisma.ImportFileUncheckedCreateInput });
    }
    // Choices made while reviewing an import point at sections, editions and photos.
    const newIds = new Map([...categoryIds, ...editionIds, ...imageIds]);
    for (const r of swapStrings(d.imports.items, newIds)) {
      if (newJobs.has(str(r.jobId)) && !(await tx.importItem.findUnique({ where: { id: r.id } }))) await tx.importItem.create({ data: r as unknown as Prisma.ImportItemUncheckedCreateInput });
    }
  }

  for (const r of d.flags) {
    if (await tx.contentFlag.findUnique({ where: { id: r.id } })) continue;
    const articleId = r.articleId ? articleIds.get(str(r.articleId)) : null;
    const item = r.importItemId ? await tx.importItem.findUnique({ where: { id: str(r.importItemId) }, select: { id: true } }) : null;
    // Skip a note whose article or import isn't here (for example, drafts were left out).
    if (articleId === undefined || (!articleId && !item && !d.imports)) continue;
    await tx.contentFlag.create({ data: { ...r, articleId, importItemId: item?.id ?? null } as unknown as Prisma.ContentFlagUncheckedCreateInput });
    tally("review flag", true);
  }

  /** One section's own design is filed under the section's id, which can be different on this site. */
  const designId = (id: string) => {
    const owner = ownerOf(id);
    return owner?.kind === "section" ? ownDesignId("section", categoryIds.get(owner.itemId) ?? owner.itemId) : id;
  };

  if (d.homepage) {
    for (const r of d.homepage.snapshots) if (typeof r.design === "string") r.design = designId(r.design); // older exports don't have it
    await merge("homepage snapshot", d.homepage.snapshots,
      (r) => tx.homepageSnapshot.findUnique({ where: { id: r.id } }),
      (r) => tx.homepageSnapshot.create({ data: r as unknown as Prisma.HomepageSnapshotCreateInput }));
  }

  // Fonts before the designs that use them.
  await takeTurn(tx);
  await restoreFonts(tx, d.fonts, d.fontFiles, tally, notes);
  const known = await knownFonts(tx);
  const themeRows = Array.isArray(d.themes) ? d.themes.map((t) => withKnownFonts(t, known, notes)) : d.themes;
  const themes = planThemes(themeRows, await tx.theme.findMany({ omit: { nameKey: true } }), fresh);
  // Names must be unique at every moment, so park the old ones first: two themes may be swapping names.
  for (const { id } of themes.update) await tx.theme.update({ where: { id }, data: { nameKey: `\n${id}` } });
  for (const { id, ...t } of themes.update) await tx.theme.update({ where: { id }, data: { ...t, nameKey: themeNameKey(t.name) } });
  for (const t of themes.create) {
    await tx.theme.create({ data: { ...t, nameKey: themeNameKey(t.name) } });
    tally("theme", true);
  }
  for (let i = 0; i < themes.alreadyThere; i++) tally("theme", false);
  notes.push(...themes.notes);

  // homepage.json is only in whole-site exports; one edition shouldn't restyle a site.
  if (fresh && d.homepage) {
    if (d.site) {
      d.site = withKnownFonts(d.site, known, notes);
      // Colors and fonts end up in every page's <style>, so a doctored backup's are left out.
      const bad = Object.entries(themeShape).filter(([k, rule]) => k in d.site! && !rule.safeParse(d.site![k]).success).map(([k]) => k);
      const safe = Object.fromEntries(Object.entries(d.site).filter(([k]) => !bad.includes(k)));
      if (bad.length) notes.push(`Some of the backup's site colors or fonts aren't valid, so they were left out: ${bad.join(", ")}.`);
      const site = { ...safe, logoId: image(d.site.logoId) } as Prisma.SiteSettingsUncheckedUpdateInput;
      await tx.siteSettings.upsert({ where: { id: "site" }, update: site, create: { ...(site as object), id: "site" } });
    }
    // `designs` (everything but the homepage) isn't in backups made before 2027.
    const designs = (d.homepage.designs ?? []).filter((r) => isDesignId(r.id) && r.id !== "home");
    for (const row of [...(d.homepage.layout ? [{ ...d.homepage.layout, id: "home" }] : []), ...designs]) {
      const layout = without(row, "id");
      const id = designId(str(row.id));
      await tx.homepageLayout.upsert({
        where: { id },
        update: layout as unknown as Prisma.HomepageLayoutUpdateInput,
        create: { ...layout, id } as unknown as Prisma.HomepageLayoutCreateInput,
      });
    }
    notes.push("This site is new, so it also takes on the backup's name, colors, fonts, logo, header, footer, front page and page designs.");
    const extra = await tx.category.findMany({ where: { id: { notIn: [...categoryIds.values()] } }, select: { name: true } });
    if (extra.length) notes.push(`These starter sections weren't in the archive. Delete them in Admin → Categories if you don't want them: ${extra.map((c) => c.name).join(", ")}.`);
  } else if (d.homepage) {
    notes.push("This site already has content, so it keeps its own design and front page.");
  }
}

function depth(c: Row, all: Row[], seen = 0): number {
  const parent = seen < 20 && c.parentId ? all.find((x) => x.id === c.parentId) : null;
  return parent ? 1 + depth(parent, all, seen + 1) : 0;
}
