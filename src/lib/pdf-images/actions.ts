"use server";
/**
 * Server actions for the PDF image tool (both the import-job page and the
 * standalone page use these). A "server action" is an async function the
 * browser can call directly; Next.js turns the call into a POST behind the
 * scenes. Because anyone can POST, each one re-checks the admin session and
 * validates its input with zod.
 */
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { revalidateSite } from "@/lib/revalidate";
import { deleteRegion, deleteToolUpload, insertIntoBody, removeSend, searchArticles, sendMainPhoto } from "./service";

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const id = z.string().min(1).max(100);
const target = z.object({ type: z.enum(["item", "article"]), id });

async function run<T extends object>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: "Invalid request" };
    // let Next's redirect (from requireAdmin) through
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    return { ok: false, error: (e as Error).message };
  }
}

const sendSchema = z.object({
  fileId: id,
  imageIds: z.array(id).min(1).max(50),
  target,
  mode: z.enum(["main", "inline"]),
});

/**
 * "Use as main photo": only the first image is used (an article has one main
 * photo); the response says which ids were left over so the UI can offer to
 * insert them into the body instead. "Insert into body": all of them.
 */
export async function sendImagesAction(input: z.input<typeof sendSchema>): Promise<ActionResult<{ title: string; rest: string[] }>> {
  await requireAdmin();
  return run(async () => {
    const { fileId, imageIds, target, mode } = sendSchema.parse(input);
    if (mode === "main") {
      const res = await sendMainPhoto(fileId, imageIds[0], target);
      if (res.articleChanged) revalidateSite();
      return { title: res.title, rest: imageIds.slice(1) };
    }
    const res = await insertIntoBody(fileId, imageIds, target);
    revalidateSite();
    return { title: res.title, rest: [] };
  });
}

const removeSchema = z.object({
  fileId: id,
  imageId: id,
  rec: z.object({ mode: z.enum(["main", "inline"]), target: z.enum(["item", "article"]), itemId: id.optional(), articleId: id.optional() }),
});

export async function removeSendAction(input: z.input<typeof removeSchema>): Promise<ActionResult> {
  await requireAdmin();
  return run(async () => {
    const { fileId, imageId, rec } = removeSchema.parse(input);
    const res = await removeSend(fileId, imageId, rec);
    if (res.articleChanged) revalidateSite();
    return {};
  });
}

export async function deleteRegionAction(input: { fileId: string; imageId: string }): Promise<ActionResult> {
  await requireAdmin();
  return run(async () => {
    const { fileId, imageId } = z.object({ fileId: id, imageId: id }).parse(input);
    await deleteRegion(fileId, imageId);
    return {};
  });
}

export async function searchArticlesAction(q: string): Promise<ActionResult<{ articles: Awaited<ReturnType<typeof searchArticles>> }>> {
  await requireAdmin();
  return run(async () => ({ articles: await searchArticles(z.string().max(200).parse(q)) }));
}

export async function deleteToolUploadAction(jobId: string): Promise<ActionResult> {
  await requireAdmin();
  return run(async () => {
    await deleteToolUpload(id.parse(jobId));
    return {};
  });
}
