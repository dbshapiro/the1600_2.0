import "server-only";
import { Prisma } from "../../generated/prisma/client";
import { db } from "../db";
import { slugify, uniqueSlug } from "../slug";
import { dayOf, schoolNow } from "./dates";
import { slugTakenInEdition } from "./slugs";
import {
  articleInputSchema,
  cleanCustomValues,
  dedupe,
  normalizeSlug,
  validateMerged,
  type ArticleInput,
  type FieldErrors,
  type MergedArticle,
} from "./validate";

export type { ArticleInput } from "./validate";

export type SaveArticleResult =
  | { ok: true; article: { id: string; slug: string; status: "DRAFT" | "PUBLISHED"; publishedAt: string | null }; created: boolean }
  | { ok: false; message: string; errors: FieldErrors };

/**
 * Create or update one article. This is the single write path for articles:
 * the admin editor, bulk tools and the importer should all go through it so
 * validation, slugs and publish dates behave the same everywhere.
 *
 * - `input` is validated with `articleInputSchema` (zod) — pass untrusted data.
 * - With `input.id` → update; fields left `undefined` keep their stored value.
 *   Without `input.id` → create (status defaults to DRAFT).
 * - Slug: blank → from title on create / unchanged on update. Always made
 *   unique (a "-2", "-3"… suffix is added on collision).
 * - `publishedAt` can be chosen ahead of time, even on a draft. If it's blank
 *   when the article is PUBLISHED, it becomes today. It's kept on
 *   unpublish/republish, so original publish dates survive.
 * - Required fields (FieldDefinition.required) are enforced only for
 *   PUBLISHED articles; title is always required.
 * - writerIds / categoryIds replace the article's links in the given order
 *   (categoryIds[0] = primary).
 *
 * Does NOT check auth or revalidate the cache — callers (server actions) do:
 *   await requireAdmin(); const r = await saveArticle(data); if (r.ok) revalidateSite();
 */
export async function saveArticle(rawInput: unknown): Promise<SaveArticleResult> {
  const parsed = articleInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const errors: FieldErrors = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      errors[key] ??= issue.message;
    }
    return { ok: false, message: "Some fields are invalid.", errors };
  }
  const input: ArticleInput = parsed.data;

  return db.$transaction(async (tx) => {
    const defs = await tx.fieldDefinition.findMany();
    const existing = input.id
      ? await tx.article.findUnique({
          where: { id: input.id },
          include: {
            writers: { orderBy: { position: "asc" } },
            categories: { orderBy: { position: "asc" } },
          },
        })
      : null;
    if (input.id && !existing) return fail("This article no longer exists.");

    const storedCustom = (existing?.customValues ?? {}) as Record<string, unknown>;
    const definedKeys = new Set(defs.map((d) => d.key));
    const customValues =
      input.customValues === undefined
        ? storedCustom
        : {
            // keep data for keys with no field definition (e.g. imported extras)
            ...Object.fromEntries(Object.entries(storedCustom).filter(([k]) => !definedKeys.has(k))),
            ...cleanCustomValues(defs, input.customValues),
          };

    const merged: MergedArticle = {
      title: input.title,
      subtitle: input.subtitle ?? existing?.subtitle ?? "",
      status: input.status ?? existing?.status ?? "DRAFT",
      editionId: input.editionId !== undefined ? input.editionId : (existing?.editionId ?? null),
      imageId: input.imageId !== undefined ? input.imageId : (existing?.imageId ?? null),
      imageCaption: input.imageCaption ?? existing?.imageCaption ?? "",
      imageAttribution: input.imageAttribution ?? existing?.imageAttribution ?? "",
      body: input.body !== undefined ? input.body : (existing?.body ?? null),
      citations: input.citations !== undefined ? input.citations : (existing?.citations ?? null),
      embedHtml: input.embedHtml ?? existing?.embedHtml ?? "",
      writerIds: dedupe(input.writerIds ?? existing?.writers.map((w) => w.writerId) ?? []),
      categoryIds: dedupe(input.categoryIds ?? existing?.categories.map((c) => c.categoryId) ?? []),
      customValues,
    };

    const errors = validateMerged(defs, merged);
    if (Object.keys(errors).length) {
      return fail(
        merged.status === "PUBLISHED" ? "Fill in the required fields before publishing." : "Please fix the errors below.",
        errors,
      );
    }

    // Referenced rows must exist (a writer/category could have been deleted in another tab).
    const [writerCount, categoryCount, edition, image] = await Promise.all([
      tx.writer.count({ where: { id: { in: merged.writerIds } } }),
      tx.category.count({ where: { id: { in: merged.categoryIds } } }),
      merged.editionId ? tx.edition.findUnique({ where: { id: merged.editionId } }) : null,
      merged.imageId ? tx.media.findUnique({ where: { id: merged.imageId } }) : null,
    ]);
    if (writerCount !== merged.writerIds.length) return fail("A selected writer no longer exists.", { writers: "Reload and try again" });
    if (categoryCount !== merged.categoryIds.length)
      return fail("A selected category no longer exists.", { categories: "Reload and try again" });
    if (merged.editionId && !edition) return fail("The selected edition no longer exists.", { edition: "Reload and try again" });
    if (merged.imageId && !image) return fail("The selected image no longer exists.", { image: "Upload it again" });

    const wantedSlug = normalizeSlug(input.slug) ?? existing?.slug ?? slugify(merged.title);
    // Unique within the article's (new) edition; moving to an edition that
    // already uses this slug gets a "-2" suffix.
    const slug = await uniqueSlug(wantedSlug, slugTakenInEdition(tx, merged.editionId, existing?.id));

    let publishedAt = existing?.publishedAt ?? null;
    // Only a different day replaces the stored date, so an ordinary save keeps its time of day.
    if (input.publishedAt !== undefined && input.publishedAt !== dayOf(publishedAt)) {
      publishedAt = input.publishedAt ? new Date(input.publishedAt) : null;
    }
    if (merged.status === "PUBLISHED") publishedAt ??= schoolNow();

    const data = {
      slug,
      title: merged.title,
      subtitle: merged.subtitle,
      status: merged.status,
      publishedAt,
      showDate: input.showDate ?? existing?.showDate ?? false,
      editionId: merged.editionId,
      imageId: merged.imageId,
      imageCaption: merged.imageCaption,
      imageAttribution: merged.imageAttribution,
      body: jsonOrNull(merged.body),
      citations: jsonOrNull(merged.citations),
      embedHtml: merged.embedHtml,
      customValues: merged.customValues as Prisma.InputJsonValue,
    };

    const article = existing
      ? await tx.article.update({ where: { id: existing.id }, data })
      : await tx.article.create({ data });

    if (!existing || input.writerIds !== undefined) {
      await tx.articleWriter.deleteMany({ where: { articleId: article.id } });
      if (merged.writerIds.length) {
        await tx.articleWriter.createMany({
          data: merged.writerIds.map((writerId, position) => ({ articleId: article.id, writerId, position })),
        });
      }
    }
    if (!existing || input.categoryIds !== undefined) {
      await tx.articleCategory.deleteMany({ where: { articleId: article.id } });
      if (merged.categoryIds.length) {
        await tx.articleCategory.createMany({
          data: merged.categoryIds.map((categoryId, position) => ({ articleId: article.id, categoryId, position })),
        });
      }
    }

    return {
      ok: true as const,
      created: !existing,
      article: { id: article.id, slug: article.slug, status: article.status, publishedAt: dayOf(article.publishedAt) },
    };
  });
}

function fail(message: string, errors: FieldErrors = {}): SaveArticleResult {
  return { ok: false, message, errors };
}

/** Prisma needs the special DbNull marker (not plain null) to store SQL NULL in a Json? column. */
function jsonOrNull(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue);
}

