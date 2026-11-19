"use server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidateSite } from "@/lib/revalidate";
import { slugify, uniqueSlug } from "@/lib/slug";
import { attempt, zodMessage, type ActionResult } from "@/lib/articles/result";

export type CategoryOption = { id: string; name: string; parentId: string | null; type: "STANDARD" | "GAMES" };

const fields = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  slug: z.string().trim().max(100).optional(),
  description: z.string().max(2000).optional(),
  type: z.enum(["STANDARD", "GAMES"]).optional(),
  showInNav: z.boolean().optional(),
  parentId: z.string().min(1).nullable().optional(),
});

function slugTaken(selfId?: string) {
  return async (s: string) => {
    const hit = await db.category.findUnique({ where: { slug: s }, select: { id: true } });
    return !!hit && hit.id !== selfId;
  };
}

/** Only two levels: a parent must itself be top-level, and a category with children can't be nested. */
async function checkParent(selfId: string | undefined, parentId: string | null | undefined) {
  if (!parentId) return null;
  if (parentId === selfId) return "A category can't be its own parent.";
  const parent = await db.category.findUnique({ where: { id: parentId } });
  if (!parent) return "Parent category not found.";
  if (parent.parentId) return "Only two levels are supported: pick a top-level parent.";
  if (selfId && (await db.category.count({ where: { parentId: selfId } })) > 0) {
    return "This category has subcategories, so it must stay top-level.";
  }
  return null;
}

export async function createCategoryAction(input: z.input<typeof fields>): Promise<ActionResult<CategoryOption>> {
  await requireAdmin();
  const parsed = fields.safeParse(input);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  const d = parsed.data;
  return attempt(async () => {
    const err = await checkParent(undefined, d.parentId);
    if (err) return { ok: false, message: err };
    const slug = await uniqueSlug(d.slug || d.name, slugTaken());
    const last = await db.category.aggregate({ where: { parentId: d.parentId ?? null }, _max: { sortOrder: true } });
    const c = await db.category.create({
      data: {
        name: d.name,
        slug,
        description: d.description ?? "",
        type: d.type ?? "STANDARD",
        showInNav: d.showInNav ?? true,
        parentId: d.parentId ?? null,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    revalidateSite();
    return {
      ok: true,
      message: `Created “${c.name}”.`,
      data: { id: c.id, name: c.name, parentId: c.parentId, type: c.type },
    };
  });
}

export async function updateCategoryAction(id: string, input: z.input<typeof fields>): Promise<ActionResult> {
  await requireAdmin();
  const parsed = fields.safeParse(input);
  if (!parsed.success || !id) return { ok: false, message: parsed.success ? "Missing id" : zodMessage(parsed.error) };
  const d = parsed.data;
  return attempt(async () => {
    const current = await db.category.findUnique({ where: { id } });
    if (!current) return { ok: false, message: "Category not found." };
    const parentId = d.parentId === undefined ? current.parentId : d.parentId;
    const err = await checkParent(id, parentId);
    if (err) return { ok: false, message: err };
    const slug = await uniqueSlug(slugify(d.slug || d.name), slugTaken(id));
    let sortOrder = current.sortOrder;
    if (parentId !== current.parentId) {
      const last = await db.category.aggregate({ where: { parentId }, _max: { sortOrder: true } });
      sortOrder = (last._max.sortOrder ?? -1) + 1;
    }
    await db.category.update({
      where: { id },
      data: {
        name: d.name,
        slug,
        description: d.description ?? current.description,
        type: d.type ?? current.type,
        showInNav: d.showInNav ?? current.showInNav,
        parentId,
        sortOrder,
      },
    });
    revalidateSite();
    return { ok: true, message: "Saved." };
  });
}

const reorderSchema = z.array(z.object({ id: z.string().min(1), parentId: z.string().min(1).nullable() })).max(1000);

/**
 * Persist the whole tree as shown in the editor: `items` is the flattened
 * list in display order with each item's parent. sortOrder = index within its parent.
 */
export async function saveCategoryTreeAction(items: z.input<typeof reorderSchema>): Promise<ActionResult> {
  await requireAdmin();
  const parsed = reorderSchema.safeParse(items);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  const list = parsed.data;
  const parents = new Set(list.filter((i) => i.parentId).map((i) => i.parentId));
  const byId = new Map(list.map((i) => [i.id, i]));
  for (const i of list) {
    if (i.parentId && (byId.get(i.parentId)?.parentId || i.parentId === i.id)) {
      return { ok: false, message: "Only two levels are supported." };
    }
    if (i.parentId && parents.has(i.id)) return { ok: false, message: "A category with subcategories can't be nested." };
  }
  return attempt(async () => {
    const counters = new Map<string, number>();
    await db.$transaction(
      list.map((i) => {
        const k = i.parentId ?? "";
        const n = counters.get(k) ?? 0;
        counters.set(k, n + 1);
        return db.category.update({ where: { id: i.id }, data: { parentId: i.parentId, sortOrder: n } });
      }),
    );
    revalidateSite();
    return { ok: true, message: "Order saved." };
  });
}

export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.string().min(1).safeParse(id).success) return { ok: false, message: "Missing id" };
  return attempt(async () => {
    await db.$transaction(async (tx) => {
      // Move children to the end of the top level (the FK would null parentId anyway, but keep order sane).
      const last = await tx.category.aggregate({ where: { parentId: null }, _max: { sortOrder: true } });
      const kids = await tx.category.findMany({ where: { parentId: id }, orderBy: { sortOrder: "asc" } });
      let n = (last._max.sortOrder ?? 0) + 1;
      for (const k of kids) await tx.category.update({ where: { id: k.id }, data: { parentId: null, sortOrder: n++ } });
      // ArticleCategory rows cascade-delete, so articles just lose this category.
      await tx.category.delete({ where: { id } });
    });
    revalidateSite();
    return { ok: true, message: "Category deleted." };
  });
}

/** Move all of A's article links (and subcategories) to B, then delete A. */
export async function mergeCategoriesAction(fromId: string, intoId: string): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.object({ fromId: z.string().min(1), intoId: z.string().min(1) }).safeParse({ fromId, intoId });
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  if (fromId === intoId) return { ok: false, message: "Pick two different categories." };
  return attempt(async () => {
    const moved = await db.$transaction(async (tx) => {
      const [from, into] = await Promise.all([
        tx.category.findUnique({ where: { id: fromId }, include: { articles: true } }),
        tx.category.findUnique({ where: { id: intoId } }),
      ]);
      if (!from || !into) throw new Error("Category not found");
      for (const link of from.articles) {
        const key = { articleId_categoryId: { articleId: link.articleId, categoryId: intoId } };
        const clash = await tx.articleCategory.findUnique({ where: key });
        if (!clash) {
          await tx.articleCategory.create({ data: { articleId: link.articleId, categoryId: intoId, position: link.position } });
        } else if (link.position < clash.position) {
          await tx.articleCategory.update({ where: key, data: { position: link.position } });
        }
      }
      // Subcategories of A go under B if B is top-level, otherwise to the top level.
      await tx.category.updateMany({ where: { parentId: fromId }, data: { parentId: into.parentId ? null : intoId } });
      await tx.category.delete({ where: { id: fromId } });
      return from.articles.length;
    });
    revalidateSite();
    return { ok: true, message: `Merged. ${moved} article link${moved === 1 ? "" : "s"} moved.` };
  });
}
