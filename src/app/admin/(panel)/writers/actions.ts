"use server";
// "use server" marks every exported function here as a server action: the
// client can call it like a normal async function, but it runs on the server.
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { revalidateSite } from "@/lib/revalidate";
import { slugify, uniqueSlug } from "@/lib/slug";
import { createWriter, mergeWriters } from "@/lib/articles/writers";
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

export async function mergeWritersAction(fromId: string, intoId: string): Promise<ActionResult> {
  await requireAdmin();
  const parsed = z.object({ fromId: z.string().min(1), intoId: z.string().min(1) }).safeParse({ fromId, intoId });
  if (!parsed.success) return { ok: false, message: zodMessage(parsed.error) };
  return attempt(async () => {
    const { moved } = await mergeWriters(parsed.data.fromId, parsed.data.intoId);
    revalidateSite();
    return { ok: true, message: `Merged. ${moved} article${moved === 1 ? "" : "s"} moved.` };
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
