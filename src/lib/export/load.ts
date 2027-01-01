import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { without, type Scope } from "./types";

/** A category plus everything nested under it, matching what its public page shows. */
async function withSubcategories(id: string): Promise<string[]> {
  const all = await db.category.findMany({ select: { id: true, parentId: true } });
  const ids = [id];
  for (const i of ids) ids.push(...all.filter((c) => c.parentId === i && !ids.includes(c.id)).map((c) => c.id));
  return ids;
}

export async function scopeWhere(scope: Scope, includeDrafts: boolean): Promise<Prisma.ArticleWhereInput> {
  const where: Prisma.ArticleWhereInput = includeDrafts ? {} : { status: "PUBLISHED" };
  if (scope.type === "edition") where.editionId = scope.id;
  if (scope.type === "category") where.categories = { some: { categoryId: { in: await withSubcategories(scope.id) } } };
  if (scope.type === "articles") where.id = { in: scope.ids };
  return where;
}

/** Human name of a scope, for the file name and READ ME. Null if the edition or section no longer exists. */
export async function scopeLabel(scope: Scope): Promise<string | null> {
  if (scope.type === "all") return "Whole website";
  if (scope.type === "edition") return (await db.edition.findUnique({ where: { id: scope.id } }))?.label ?? null;
  if (scope.type === "category") return (await db.category.findUnique({ where: { id: scope.id } }))?.name ?? null;
  return "Selected articles";
}

/** The rows other than articles that an archive needs. For partial exports, only what its articles use. */
export async function loadSupporting(scope: Scope, where: Prisma.ArticleWhereInput) {
  const all = scope.type === "all";
  const some = { articles: { some: where } };
  const [editions, writers, allCategories, fields, settings] = await Promise.all([
    db.edition.findMany({ where: all ? {} : some, orderBy: { sortOrder: "desc" } }),
    db.writer.findMany({ where: all ? {} : { articles: { some: { article: where } } }, orderBy: { name: "asc" } }),
    db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { articles: { where: { article: where } } } } } }),
    db.fieldDefinition.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    db.siteSettings.findUnique({ where: { id: "site" } }),
  ]);
  const keep = new Set(allCategories.filter((c) => all || c._count.articles > 0).map((c) => c.id));
  // Subsections need their parents, or they'd come back as top-level sections.
  for (const id of keep) {
    const parent = allCategories.find((c) => c.id === id)?.parentId;
    if (parent) keep.add(parent);
  }
  const categories = allCategories.filter((c) => keep.has(c.id)).map((c) => without(c, "_count"));

  const imageFields = fields.filter((f) => !f.builtIn && f.type === "IMAGE").map((f) => f.key);
  const customImageIds = imageFields.length && !all
    ? (await db.article.findMany({ where, select: { customValues: true } })).flatMap((a) =>
        imageFields.map((k) => (a.customValues as Record<string, unknown>)?.[k]).filter((v): v is string => typeof v === "string"),
      )
    : [];
  const images = await db.media.findMany({
    where: all
      ? {}
      : { OR: [{ articles: { some: where } }, { writers: { some: { id: { in: writers.map((w) => w.id) } } } }, { logoSettings: { some: {} } }, { id: { in: customImageIds } }] },
    orderBy: { createdAt: "asc" },
  });
  return { editions, writers, categories, fields, settings, images };
}
export type Supporting = Awaited<ReturnType<typeof loadSupporting>>;

/** Only a whole-site export carries these. */
export async function loadWholeSiteExtras(includeImports: boolean) {
  const [layouts, snapshots, themes, fonts, flags] = await Promise.all([
    db.homepageLayout.findMany({ orderBy: { id: "asc" } }),
    db.homepageSnapshot.findMany({ orderBy: { createdAt: "asc" } }),
    db.theme.findMany({ omit: { nameKey: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    db.font.findMany({ orderBy: { family: "asc" } }),
    db.contentFlag.findMany({ orderBy: { createdAt: "asc" } }),
  ]);
  const imports = includeImports
    ? {
        jobs: await db.importJob.findMany({ orderBy: { createdAt: "asc" } }),
        files: await db.importFile.findMany({ orderBy: { createdAt: "asc" } }),
        items: await db.importItem.findMany({ orderBy: [{ jobId: "asc" }, { sortOrder: "asc" }] }),
      }
    : null;
  return { homepage: { layout: layouts.find((l) => l.id === "home") ?? null, designs: layouts.filter((l) => l.id !== "home"), snapshots }, themes, fonts, flags, imports };
}
