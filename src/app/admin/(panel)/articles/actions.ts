"use server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidateSite } from "@/lib/revalidate";
import { saveArticle, type SaveArticleResult } from "@/lib/articles/save";
import { slugTakenInEdition } from "@/lib/articles/slugs";
import { uniqueSlug } from "@/lib/slug";
import { attempt, zodMessage, type ActionResult } from "@/lib/articles/result";

/** Editor save. `input` is validated inside saveArticle (zod). */
export async function saveArticleAction(input: unknown): Promise<SaveArticleResult> {
  await requireAdmin();
  const result = await saveArticle(input);
  if (result.ok) revalidateSite();
  return result;
}

export async function deleteArticleAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.string().min(1).safeParse(id).success) return { ok: false, message: "Missing id" };
  return attempt(async () => {
    await db.article.delete({ where: { id } });
    revalidateSite();
    return { ok: true, message: "Article deleted." };
  });
}

const bulkSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("addCategory"), ids: z.array(z.string().min(1)).min(1), categoryId: z.string().min(1) }),
  z.object({ op: z.literal("removeCategory"), ids: z.array(z.string().min(1)).min(1), categoryId: z.string().min(1) }),
  z.object({ op: z.literal("setEdition"), ids: z.array(z.string().min(1)).min(1), editionId: z.string().min(1).nullable() }),
  z.object({ op: z.literal("publish"), ids: z.array(z.string().min(1)).min(1) }),
  z.object({ op: z.literal("unpublish"), ids: z.array(z.string().min(1)).min(1) }),
  z.object({ op: z.literal("delete"), ids: z.array(z.string().min(1)).min(1) }),
]);
export type BulkInput = z.input<typeof bulkSchema>;

export async function bulkArticlesAction(input: BulkInput): Promise<ActionResult> {
  await requireAdmin();
  const parsed = bulkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  const b = parsed.data;
  const n = b.ids.length;
  const s = (k: number) => `${k} article${k === 1 ? "" : "s"}`;

  return attempt(async () => {
    let message = "";
    switch (b.op) {
      case "addCategory": {
        // Append after the article's existing categories (so its primary doesn't change).
        const maxes = await db.articleCategory.groupBy({
          by: ["articleId"],
          where: { articleId: { in: b.ids } },
          _max: { position: true },
        });
        const max = new Map(maxes.map((m) => [m.articleId, m._max.position ?? -1]));
        const r = await db.articleCategory.createMany({
          data: b.ids.map((articleId) => ({ articleId, categoryId: b.categoryId, position: (max.get(articleId) ?? -1) + 1 })),
          skipDuplicates: true,
        });
        message = `Added category to ${s(r.count)}.`;
        break;
      }
      case "removeCategory": {
        const r = await db.articleCategory.deleteMany({ where: { articleId: { in: b.ids }, categoryId: b.categoryId } });
        message = `Removed category from ${s(r.count)}.`;
        break;
      }
      case "setEdition": {
        // One at a time: slugs are unique per edition, so an article whose slug
        // is already used in the target edition gets a "-2" suffix.
        const rows = await db.article.findMany({ where: { id: { in: b.ids } }, select: { id: true, slug: true } });
        const renamed: string[] = [];
        for (const a of rows) {
          const slug = await uniqueSlug(a.slug, slugTakenInEdition(db, b.editionId, a.id));
          await db.article.update({ where: { id: a.id }, data: { editionId: b.editionId, slug } });
          if (slug !== a.slug) renamed.push(`${a.slug} → ${slug}`);
        }
        message = (b.editionId ? `Set edition on ${s(rows.length)}.` : `Cleared edition on ${s(rows.length)}.`) +
          (renamed.length ? ` Renamed to avoid duplicate URLs: ${renamed.join(", ")}.` : "");
        break;
      }
      case "publish": {
        // Go through saveArticle so required fields and publishedAt are handled consistently.
        const rows = await db.article.findMany({ where: { id: { in: b.ids } }, select: { id: true, title: true } });
        const failed: string[] = [];
        for (const a of rows) {
          const r = await saveArticle({ id: a.id, title: a.title, status: "PUBLISHED" });
          if (!r.ok) failed.push(`“${a.title}” (${Object.values(r.errors)[0] ?? r.message})`);
        }
        message = `Published ${s(rows.length - failed.length)}.`;
        if (failed.length) message += ` Skipped ${failed.length}: ${failed.slice(0, 5).join("; ")}${failed.length > 5 ? "…" : ""}`;
        break;
      }
      case "unpublish": {
        const r = await db.article.updateMany({ where: { id: { in: b.ids } }, data: { status: "DRAFT" } });
        message = `Unpublished ${s(r.count)}.`;
        break;
      }
      case "delete": {
        const r = await db.article.deleteMany({ where: { id: { in: b.ids } } });
        message = `Deleted ${s(r.count)}.`;
        break;
      }
    }
    revalidateSite();
    return { ok: true, message: message || `Updated ${s(n)}.` };
  });
}
