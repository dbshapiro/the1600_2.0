"use server";
// "use server" marks every exported function here as a server action: the
// client can call it like a normal async function, but it runs on the server.
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidateSite } from "@/lib/revalidate";
import { slugify, uniqueSlug } from "@/lib/slug";
import { createWriter } from "@/lib/articles/writers";
import { mergeSchema, type MergeInput } from "@/lib/merge/plan";
import { mergeWriters, previewWriterMerge } from "@/lib/merge/writers";
import { attempt, zodMessage, type ActionResult } from "@/lib/articles/result";

export type WriterOption = { id: string; name: string; slug: string };

export async function createWriterAction(name: string): Promise<ActionResult<WriterOption>> {
  await requireAdmin();
  const parsed = z.string().trim().min(1, "Name is required").max(200).safeParse(name);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  return attempt(async () => {
    const w = await createWriter(parsed.data);
    revalidateSite();
    return { ok: true, message: `Created writer “${w.name}”`, data: { id: w.id, name: w.name, slug: w.slug } };
  });
}

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").max(200),
  slug: z.string().trim().max(120),
  bio: z.string().max(10_000),
  photoId: z.string().min(1).nullable(),
});

export async function updateWriterAction(input: z.input<typeof updateSchema>): Promise<ActionResult<{ slug: string }>> {
  await requireAdmin();
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  const { id, name, bio, photoId } = parsed.data;
  return attempt(async () => {
    const slug = await uniqueSlug(slugify(parsed.data.slug || name), async (s) => {
      const hit = await db.writer.findUnique({ where: { slug: s }, select: { id: true } });
      return !!hit && hit.id !== id;
    });
    await db.writer.update({ where: { id }, data: { name, slug, bio, photoId } });
    revalidateSite();
    return { ok: true, message: "Saved. Every byline now shows the new details.", data: { slug } };
  });
}

/** Fresh facts for the merge dialog. Changes nothing. */
export async function previewWriterMergeAction(ids: string[]): Promise<ActionResult<Awaited<ReturnType<typeof previewWriterMerge>>>> {
  await requireAdmin();
  const parsed = mergeSchema.safeParse({ ids, keepId: ids?.[0] });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  return attempt(async () => ({ ok: true, data: await previewWriterMerge(parsed.data.ids) }));
}

/** Merge writers: `ids` is everything ticked, including `keepId`, the one to keep. */
export async function mergeWritersAction(input: MergeInput): Promise<ActionResult> {
  await requireAdmin();
  const parsed = mergeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  return attempt(async () => {
    const r = await mergeWriters(parsed.data);
    revalidateSite();
    return {
      ok: true,
      message: `Merged ${r.removed + 1} writers into “${r.name}”. ${r.articles} article${r.articles === 1 ? "" : "s"} updated.`,
    };
  });
}

export async function deleteWriterAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.string().min(1).safeParse(id);
  if (!parsed.success) return { ok: false, message: "Missing writer id" };
  return attempt(async () => {
    await db.writer.delete({ where: { id: parsed.data } });
    revalidateSite();
    return { ok: true, message: "Writer deleted." };
  });
}
