"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { setFlagResolved, type FlagView } from "@/lib/import/flags";

/** Mark a review flag resolved (or reopen it). Saved immediately, so it sticks across tabs/sessions. */
export async function resolveFlag(flagId: string, resolved: boolean): Promise<FlagView> {
  const session = await requireAdmin();
  const id = z.string().min(1).max(64).parse(flagId);
  const flag = await setFlagResolved(id, z.boolean().parse(resolved), session.email);
  if (flag.articleId) revalidatePath(`/admin/articles/${flag.articleId}`);
  revalidatePath("/admin");
  return flag;
}
